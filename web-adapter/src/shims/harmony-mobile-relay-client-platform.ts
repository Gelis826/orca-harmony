import type { RelayClientPlatform } from '../../../orca-upstream/src/shared/remote-runtime/relay/client/relay-client-platform'
import { createMobileRelayClientPlatform as upstreamCreateMobileRelayClientPlatform } from '../../../orca-upstream/mobile/src/transport/encryption/mobile-relay-client-platform'
import {
  getHarmonyInitialState,
  invokeHarmonyAsync,
  isHarmonyWsMessagePortReady,
  isRunningInHarmonyOS,
  sendHarmonyWsBinaryFrame,
  sendHarmonyWsTextFrame,
  subscribeHarmonyEvent,
  subscribeHarmonyWsBinaryFrame
} from '../bridge/harmony-bridge-client'
import type { HarmonyWsEventPayload } from '../bridge/harmony-bridge-protocol'
import {
  decodeCanonicalBase64ToArrayBuffer,
  encodeArrayBufferToBase64
} from './paired-e2ee-web-bindings'

const MAX_WS_URL_LEN_DEFAULT = 2048
const WS_CONNECTING = 0
const WS_OPEN = 1
const WS_CLOSING = 2
const WS_CLOSED = 3

let nextSocketSeq = 1
let nativeWsUnavailable = false
let wsEventUnsub: (() => void) | null = null
let wsBinaryUnsub: (() => void) | null = null
const activeNativeSockets = new Map<string, HarmonyNativeRelayWebSocket>()

function ensureWsEventDispatcher(): void {
  if (!wsEventUnsub) {
    wsEventUnsub = subscribeHarmonyEvent('wsEvent', (payload: HarmonyWsEventPayload) => {
      const socket = activeNativeSockets.get(payload.socketId)
      if (!socket) {
        return
      }
      socket.handleNativeEvent(payload)
    })
  }
  if (!wsBinaryUnsub) {
    wsBinaryUnsub = subscribeHarmonyWsBinaryFrame((socketId: string, data: ArrayBuffer) => {
      const socket = activeNativeSockets.get(socketId)
      if (!socket) {
        return
      }
      socket.handleNativeBinaryFrame(data)
    })
  }
}

function maybeReleaseWsEventDispatcher(): void {
  if (activeNativeSockets.size === 0) {
    if (wsEventUnsub) {
      wsEventUnsub()
      wsEventUnsub = null
    }
    if (wsBinaryUnsub) {
      wsBinaryUnsub()
      wsBinaryUnsub = null
    }
  }
}

function isNativeWsUnsupportedError(message: string): boolean {
  return (
    message.includes('Unsupported OrcaHarmonyBridge method') ||
    message.includes('native bridge unavailable') ||
    message.includes('ws_unavailable')
  )
}

function toUint8ArrayView(data: ArrayBufferLike | ArrayBufferView): Uint8Array {
  if (data instanceof Uint8Array) {
    return data
  }
  if (ArrayBuffer.isView(data)) {
    return new Uint8Array(data.buffer, data.byteOffset, data.byteLength)
  }
  return new Uint8Array(data)
}

function toArrayBufferViewBytes(data: ArrayBufferLike | ArrayBufferView): ArrayBuffer {
  if (data instanceof ArrayBuffer) {
    return data
  }
  if (ArrayBuffer.isView(data)) {
    const view = new Uint8Array(data.buffer, data.byteOffset, data.byteLength)
    if (view.buffer instanceof ArrayBuffer && view.byteOffset === 0 && view.byteLength === view.buffer.byteLength) {
      return view.buffer
    }
    const copy = new Uint8Array(new ArrayBuffer(view.byteLength))
    copy.set(view)
    return copy.buffer
  }
  const copy = new Uint8Array(new ArrayBuffer(data.byteLength))
  copy.set(new Uint8Array(data))
  return copy.buffer
}

function estimateUtf8ByteLength(text: string): number {
  let bytes = 0
  for (let i = 0; i < text.length; i += 1) {
    const code = text.charCodeAt(i)
    if (code < 0x80) {
      bytes += 1
    } else if (code < 0x800) {
      bytes += 2
    } else if (code >= 0xd800 && code <= 0xdbff && i + 1 < text.length) {
      const next = text.charCodeAt(i + 1)
      if (next >= 0xdc00 && next <= 0xdfff) {
        bytes += 4
        i += 1
      } else {
        bytes += 3
      }
    } else {
      bytes += 3
    }
  }
  return bytes
}

/**
 * WebSocket-compatible wrapper backed by HarmonyOS `@kit.NetworkKit` (`ws.connect/send/close`).
 * Forwards HTTP Upgrade headers (`authorization`, `x-orca-e2ee-hello`, etc.) during the initial
 * WebSocket handshake so Relay saves 1-2 RTTs per connect/reconnect.
 */
class HarmonyNativeRelayWebSocket {
  static readonly CONNECTING = WS_CONNECTING
  static readonly OPEN = WS_OPEN
  static readonly CLOSING = WS_CLOSING
  static readonly CLOSED = WS_CLOSED

  readonly CONNECTING = WS_CONNECTING
  readonly OPEN = WS_OPEN
  readonly CLOSING = WS_CLOSING
  readonly CLOSED = WS_CLOSED

  readonly url: string
  readonly socketId: string
  binaryType: BinaryType = 'arraybuffer'
  readyState: number = WS_CONNECTING
  bufferedAmount: number = 0
  protocol = ''
  extensions = ''

  onopen: ((ev: Event) => void) | null = null
  onmessage: ((ev: MessageEvent) => void) | null = null
  onerror: ((ev: Event) => void) | null = null
  onclose: ((ev: CloseEvent) => void) | null = null

  private fallbackSocket: WebSocket | null = null
  private closedByCaller = false
  private closeEmitted = false
  private outboundTransport: 'unselected' | 'port' | 'bridge' = 'unselected'
  private pendingInboundBeforeOpen: Array<string | ArrayBuffer> = []
  private readonly upgradeHeaders: Record<string, string> | undefined

  constructor(url: string, headers?: Record<string, string>) {
    this.url = url
    this.upgradeHeaders = headers
    this.socketId = `ws_${Date.now().toString(36)}_${nextSocketSeq++}`
    ensureWsEventDispatcher()
    activeNativeSockets.set(this.socketId, this)
    this.startNativeConnect()
  }

  private startNativeConnect(): void {
    void invokeHarmonyAsync(
      'ws.connect',
      {
        socketId: this.socketId,
        url: this.url,
        headers: this.upgradeHeaders,
        pingIntervalSec: 25,
        pongTimeoutSec: 15
      },
      15_000
    ).then(
      (result) => {
        if (this.closedByCaller || this.fallbackSocket) {
          return
        }
        if (!result.ok) {
          const reason = result.error ?? 'native WebSocket connect failed'
          if (isNativeWsUnsupportedError(reason)) {
            this.switchToBrowserFallback()
            return
          }
          this.emitError(reason)
          this.emitClose(1006, reason)
        }
      },
      (err: unknown) => {
        if (this.closedByCaller || this.fallbackSocket) {
          return
        }
        const reason = err instanceof Error ? err.message : String(err)
        if (isNativeWsUnsupportedError(reason)) {
          this.switchToBrowserFallback()
          return
        }
        this.emitError(reason)
        this.emitClose(1006, reason)
      }
    )
  }

  private switchToBrowserFallback(): void {
    nativeWsUnavailable = true
    this.pendingInboundBeforeOpen = []
    activeNativeSockets.delete(this.socketId)
    maybeReleaseWsEventDispatcher()
    if (this.closedByCaller) {
      return
    }
    const browserSocket = createBrowserRelayWebSocket(this.url)
    this.fallbackSocket = browserSocket
    browserSocket.onopen = (ev) => {
      this.readyState = WS_OPEN
      this.onopen?.(ev)
    }
    browserSocket.onmessage = (ev) => {
      this.onmessage?.(ev)
    }
    browserSocket.onerror = (ev) => {
      this.onerror?.(ev)
    }
    browserSocket.onclose = (ev) => {
      this.readyState = WS_CLOSED
      if (!this.closeEmitted) {
        this.closeEmitted = true
        this.onclose?.(ev)
      }
    }
  }

  private deliverOrQueueInboundMessage(data: string | ArrayBuffer): void {
    if (this.closedByCaller || this.closeEmitted) {
      return
    }
    if (this.readyState === WS_CONNECTING) {
      this.pendingInboundBeforeOpen.push(data)
      return
    }
    this.onmessage?.({ data } as MessageEvent)
  }

  handleNativeBinaryFrame(data: ArrayBuffer): void {
    if (this.fallbackSocket) {
      return
    }
    this.deliverOrQueueInboundMessage(data)
  }

  handleNativeEvent(payload: HarmonyWsEventPayload): void {
    if (this.fallbackSocket) {
      return
    }
    if (payload.type === 'open') {
      if (this.closedByCaller || this.closeEmitted) {
        return
      }
      this.readyState = WS_OPEN
      this.onopen?.({ type: 'open' } as Event)
      if (this.pendingInboundBeforeOpen.length > 0) {
        const queued = this.pendingInboundBeforeOpen
        this.pendingInboundBeforeOpen = []
        for (const item of queued) {
          if (this.closedByCaller || this.closeEmitted) {
            break
          }
          this.onmessage?.({ data: item } as MessageEvent)
        }
      }
      return
    }
    if (payload.type === 'message') {
      if (this.closedByCaller || this.closeEmitted) {
        return
      }
      if (typeof payload.text === 'string') {
        this.deliverOrQueueInboundMessage(payload.text)
      } else if (typeof payload.binaryBase64 === 'string') {
        try {
          const buf = decodeCanonicalBase64ToArrayBuffer(payload.binaryBase64)
          this.deliverOrQueueInboundMessage(buf)
        } catch {
          this.emitError('Failed to decode native WebSocket binary frame')
        }
      }
      return
    }
    if (payload.type === 'error') {
      if (!this.closeEmitted) {
        this.emitError(payload.error ?? 'Native WebSocket error')
      }
      return
    }
    if (payload.type === 'close') {
      this.emitClose(payload.code ?? 1006, payload.reason ?? '')
    }
  }

  send(data: string | ArrayBufferLike | Blob | ArrayBufferView): void {
    if (this.fallbackSocket) {
      if (typeof data === 'string' || data instanceof Blob) {
        this.fallbackSocket.send(data)
      } else {
        this.fallbackSocket.send(toArrayBufferViewBytes(data))
      }
      return
    }
    if (this.readyState !== WS_OPEN || this.closedByCaller) {
      throw new Error('WebSocket is not open')
    }
    if (this.outboundTransport === 'unselected') {
      this.outboundTransport = isHarmonyWsMessagePortReady() ? 'port' : 'bridge'
    }
    if (typeof data === 'string') {
      if (this.outboundTransport === 'port') {
        if (sendHarmonyWsTextFrame(this.socketId, data)) {
          return
        }
        // Sticky downgrade keeps ordering deterministic after a port failure.
        this.outboundTransport = 'bridge'
      }
      const byteLen = estimateUtf8ByteLength(data)
      this.bufferedAmount += byteLen
      void invokeHarmonyAsync('ws.send', { socketId: this.socketId, text: data }, 15_000).finally(
        () => {
          this.bufferedAmount = Math.max(0, this.bufferedAmount - byteLen)
        }
      )
      return
    }
    if (data instanceof Blob) {
      throw new Error('HarmonyNativeRelayWebSocket does not support Blob sends')
    }
    if (this.outboundTransport === 'port') {
      if (sendHarmonyWsBinaryFrame(this.socketId, toUint8ArrayView(data))) {
        return
      }
      this.outboundTransport = 'bridge'
    }
    const buffer = toArrayBufferViewBytes(data)
    const byteLen = buffer.byteLength
    const binaryBase64 = encodeArrayBufferToBase64(buffer)
    this.bufferedAmount += byteLen
    void invokeHarmonyAsync(
      'ws.send',
      { socketId: this.socketId, binaryBase64 },
      15_000
    ).finally(() => {
      this.bufferedAmount = Math.max(0, this.bufferedAmount - byteLen)
    })
  }

  close(code?: number, reason?: string): void {
    if (this.closedByCaller) {
      return
    }
    this.closedByCaller = true
    if (this.fallbackSocket) {
      this.readyState = WS_CLOSING
      this.fallbackSocket.close(code, reason)
      return
    }
    if (this.closeEmitted) {
      return
    }
    this.readyState = WS_CLOSING
    void invokeHarmonyAsync('ws.close', { socketId: this.socketId, code, reason }, 5_000).then(
      () => {
        this.emitClose(code ?? 1000, reason ?? '')
      },
      () => {
        this.emitClose(code ?? 1000, reason ?? '')
      }
    )
  }

  private emitError(message: string): void {
    this.onerror?.({ type: 'error', message } as unknown as Event)
  }

  private emitClose(code: number, reason: string): void {
    if (this.closeEmitted) {
      return
    }
    this.closeEmitted = true
    this.readyState = WS_CLOSED
    this.bufferedAmount = 0
    this.pendingInboundBeforeOpen = []
    activeNativeSockets.delete(this.socketId)
    maybeReleaseWsEventDispatcher()
    this.onclose?.({ code, reason, wasClean: code === 1000 } as CloseEvent)
  }
}

function createBrowserRelayWebSocket(url: string): WebSocket {
  const socket = new WebSocket(url)
  socket.binaryType = 'arraybuffer'
  return socket
}

function canUseNativeRelayWebSocket(
  url: string,
  headers?: Record<string, string>
): boolean {
  if (
    nativeWsUnavailable ||
    !isRunningInHarmonyOS() ||
    !headers ||
    Object.keys(headers).length === 0 ||
    !url.startsWith('wss://')
  ) {
    return false
  }
  if (getHarmonyInitialState().bridgeVersion === 'web-fallback') {
    return false
  }
  return url.length <= MAX_WS_URL_LEN_DEFAULT
}

/**
 * HarmonyOS Relay WebSocket factory:
 * - When upgrade headers (`authorization`, `x-orca-e2ee-hello`, etc.) are present on a `wss://`
 *   Relay URL inside HarmonyOS NEXT, prefers `@kit.NetworkKit` native `webSocket` so auth and
 *   `e2ee_hello` complete in a single upgrade handshake (saving 1-2 RTTs).
 * - Automatically falls back to ArkWeb browser `WebSocket` with `binaryType = 'arraybuffer'`
 *   whenever the native bridge is unavailable, unsupported, or no upgrade headers are needed.
 */
function createHarmonyRelayWebSocket(
  url: string,
  headers?: Record<string, string>
): WebSocket {
  if (canUseNativeRelayWebSocket(url, headers)) {
    return new HarmonyNativeRelayWebSocket(url, headers) as unknown as WebSocket
  }
  return createBrowserRelayWebSocket(url)
}

export function createMobileRelayClientPlatform(
  createSocket?: (url: string, headers?: Record<string, string>) => WebSocket
): RelayClientPlatform {
  return upstreamCreateMobileRelayClientPlatform(createSocket ?? createHarmonyRelayWebSocket)
}

export const MOBILE_RELAY_CLIENT_PLATFORM: RelayClientPlatform =
  createMobileRelayClientPlatform()

/** Test-only helper to reset native WS availability latch and listener registry. */
export function __resetHarmonyRelayWsForTests(): void {
  nativeWsUnavailable = false
  activeNativeSockets.clear()
  maybeReleaseWsEventDispatcher()
}
