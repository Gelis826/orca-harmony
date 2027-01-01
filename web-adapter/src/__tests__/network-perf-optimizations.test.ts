import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { gzipSync } from 'fflate'
import {
  __resetHarmonyBridgeForTests,
  decodeHarmonyWsBinaryFrame,
  encodeHarmonyWsBinaryFrame,
  HARMONY_WS_PORT_INIT_MESSAGE,
  HARMONY_WS_PORT_READY_ACK,
  isHarmonyWsMessagePortReady,
  sendHarmonyWsBinaryFrame,
  sendHarmonyWsTextFrame
} from '../bridge/harmony-bridge-client'
import type { NativeOrcaHarmonyBridge } from '../bridge/harmony-bridge-protocol'
import { receiveBinaryAsBase64 } from '../shims/harmony-websocket-payload-bytes'
import {
  __resetMemFsForTests,
  Directory,
  File,
  FileMode,
  Paths
} from '../shims/expo-file-system'
import { createExpoGenerationFileSystem } from '../shims/harmony-generation-store-file-system'
import {
  __getCryptoKeyCacheSizeForTests,
  __resetCryptoKeyCacheForTests,
  AESEncryptionKey,
  AESKeySize,
  AESSealedData,
  aesDecryptAsync,
  aesEncryptAsync
} from '../shims/expo-crypto'
import {
  decodeCanonicalBase64ToArrayBuffer,
  encodeArrayBufferToBase64
} from '../shims/paired-e2ee-web-bindings'
import { OrcaGzipUtf8Codec } from '../shims/orca-gzip-utf8-codec'
import {
  RelayDirectorHttpError,
  RelayDirectorResolveTimeoutError,
  resolveRelayEndpoint
} from '../shims/harmony-relay-director-resolve'
import {
  __resetHarmonyRelayWsForTests,
  MOBILE_RELAY_CLIENT_PLATFORM
} from '../shims/harmony-mobile-relay-client-platform'

interface TestBridgeState {
  win: Window
  bridge: NativeOrcaHarmonyBridge
  setAsyncHandler: (fn: (callId: string, method: string, paramsJson: string) => void) => void
  statCalls: string[]
  writeCalls: Array<{ uri: string; b64: string }>
  mkdirCalls: string[]
}

function installTestBridge(): TestBridgeState {
  const statCalls: string[] = []
  const writeCalls: Array<{ uri: string; b64: string }> = []
  const mkdirCalls: string[] = []
  let asyncHandler: (callId: string, method: string, paramsJson: string) => void = (callId) => {
    win.__orcaHarmonyCallback?.(callId, true, JSON.stringify({ ok: true }))
  }

  const bridge: NativeOrcaHarmonyBridge = {
    isHarmonyOS: () => true,
    getBridgeVersion: () => '1.0.0',
    getInitialStateJson: () =>
      JSON.stringify({
        bridgeVersion: '1.0.0',
        appVersion: '0.0.82.1',
        buildNumber: '8201',
        deviceModel: 'HUAWEI Mate 70 Pro',
        osVersion: '6.0.2',
        colorScheme: 'dark',
        safeAreaInsets: { top: 44, right: 0, bottom: 28, left: 0 },
        keyboardHeight: 0,
        locales: [{ languageTag: 'zh-Hans-CN', languageCode: 'zh', regionCode: 'CN' }],
        initialDeepLink: null,
        networkState: {
          isConnected: true,
          isInternetReachable: true,
          type: 'CELLULAR',
          ipAddress: '0.0.0.0'
        },
        filesDir: 'file:///harmony/files',
        cacheDir: 'file:///harmony/cache'
      }),
    kvGetSync: () => null,
    kvSetSync: () => true,
    kvRemoveSync: () => true,
    kvGetAllKeysJson: () => '[]',
    secureGetSync: () => null,
    secureSetSync: () => true,
    secureDeleteSync: () => true,
    isSecureStoreReady: () => true,
    hapticsTrigger: () => {},
    setKeepScreenOn: () => {},
    setBackClaimActive: () => {},
    setBottomTabBarJson: () => {},
    setAppColorScheme: () => {},
    hideSplashScreen: () => {},
    startWindowMoving: () => {},
    toggleWindowMaximize: () => {},
    setWindowDragRegionsJson: () => {},
    fileReadSync: () => null,
    fileWriteSync: (uri, b64) => {
      writeCalls.push({ uri, b64 })
      return true
    },
    fileStatJson: (uri) => {
      statCalls.push(uri)
      return JSON.stringify({ exists: true, isDirectory: false, size: 999, modificationTime: 9999 })
    },
    fileListJson: () => '[]',
    fileMkdirSync: (uri) => {
      mkdirCalls.push(uri)
      return true
    },
    fileDeleteSync: () => true,
    fileMoveSync: () => true,
    fileCopySync: () => true,
    invokeAsync: (callId, method, paramsJson) => asyncHandler(callId, method, paramsJson)
  }

  const win = { OrcaHarmonyBridge: bridge } as unknown as Window
  ;(globalThis as unknown as { window?: Window }).window = win

  return {
    win,
    bridge,
    statCalls,
    writeCalls,
    mkdirCalls,
    setAsyncHandler: (fn) => {
      asyncHandler = fn
    }
  }
}

class FakeBrowserWebSocket {
  static readonly CONNECTING = 0
  static readonly OPEN = 1
  static readonly CLOSING = 2
  static readonly CLOSED = 3
  readonly CONNECTING = 0
  readonly OPEN = 1
  readonly CLOSING = 2
  readonly CLOSED = 3
  readyState = FakeBrowserWebSocket.CONNECTING
  bufferedAmount = 0
  binaryType: BinaryType = 'blob'
  onopen: ((ev: Event) => void) | null = null
  onmessage: ((ev: MessageEvent) => void) | null = null
  onerror: ((ev: Event) => void) | null = null
  onclose: ((ev: CloseEvent) => void) | null = null
  sent: unknown[] = []
  closed = false

  constructor(readonly url: string) {}
  send(data: unknown): void {
    this.sent.push(data)
  }
  close(): void {
    this.closed = true
    this.readyState = FakeBrowserWebSocket.CLOSED
  }
}

describe('HarmonyOS Network & Bridge Performance Optimizations', () => {
  const originalWebSocket = globalThis.WebSocket

  beforeEach(() => {
    __resetHarmonyBridgeForTests()
    __resetMemFsForTests()
    __resetCryptoKeyCacheForTests()
    __resetHarmonyRelayWsForTests()
  })

  afterEach(() => {
    __resetHarmonyBridgeForTests()
    __resetMemFsForTests()
    __resetCryptoKeyCacheForTests()
    __resetHarmonyRelayWsForTests()
    globalThis.WebSocket = originalWebSocket
    delete (globalThis as unknown as { window?: Window }).window
    vi.useRealTimers()
    vi.restoreAllMocks()
  })

  it('sets binaryType = arraybuffer for direct WebSockets via harmony-websocket-payload-bytes', () => {
    const fake = new FakeBrowserWebSocket('ws://192.168.1.50:6768')
    expect(fake.binaryType).toBe('blob')
    const wrapped = receiveBinaryAsBase64(fake as unknown as WebSocket)
    expect(wrapped.binaryType).toBe('arraybuffer')
    expect((wrapped as unknown as { orcaBinaryAsBase64?: boolean }).orcaBinaryAsBase64).toBe(true)
  })

  it('reuses fileListJson metadata on listed File instances and invalidates on mutation', async () => {
    const env = installTestBridge()
    env.bridge.fileListJson = () =>
      JSON.stringify([
        { name: 'a.bin', isDirectory: false, size: 128, modificationTime: 1700000001000 },
        { name: 'b.bin', isDirectory: false, size: 256, modificationTime: 1700000002000 },
        { name: 'sub', isDirectory: true, size: 0, modificationTime: 1700000003000 }
      ])

    const dir = new Directory(Paths.cache, 'orca-store', 'v1')
    const entries = dir.list()
    expect(entries).toHaveLength(3)

    const fileA = entries[0] as File
    const fileB = entries[1] as File
    expect(fileA.exists).toBe(true)
    expect(fileA.size).toBe(128)
    expect(fileA.modificationTime).toBe(1700000001000)
    expect(fileB.size).toBe(256)
    expect(fileB.modificationTime).toBe(1700000002000)
    // Zero extra fileStatJson IPCs for listed file metadata reads!
    expect(env.statCalls).toHaveLength(0)

    // Mutating through a different File instance pointing to the same URI invalidates cached meta
    await new File(dir, 'a.bin').write(new Uint8Array([1, 2, 3]))
    expect(fileA.size).toBe(999)
    expect(env.statCalls).toEqual([fileA.uri])

    // Unmutated sibling still reuses its cached listing metadata
    expect(fileB.size).toBe(256)
    expect(env.statCalls).toHaveLength(1)

    // Deleting the parent directory invalidates remaining listed children too
    dir.delete()
    expect(fileB.size).toBe(999)
    expect(env.statCalls).toHaveLength(2)

    // Writing via FileHandle.close() also invalidates cached meta
    const entries2 = dir.list()
    const freshA = entries2[0] as File
    expect(freshA.size).toBe(128)
    const handle = freshA.open(FileMode.WriteOnly)
    handle.writeBytes(new Uint8Array([9, 8]))
    handle.close()
    expect(freshA.size).toBe(999)
  })

  it('skips redundant pre-create empty write in harmony-generation-store-file-system', async () => {
    const env = installTestBridge()
    const fs = createExpoGenerationFileSystem('file:///harmony/cache/orca-store/v1')
    await fs.writeBytes('file:///harmony/cache/orca-store/v1/h1/k1', new Uint8Array([1, 2, 3, 4]))
    await fs.writeText('file:///harmony/cache/orca-store/v1/h1/k2', 'hello')

    expect(env.statCalls).toHaveLength(0)
    expect(env.mkdirCalls).toHaveLength(0)
    expect(env.writeCalls).toHaveLength(2)
    expect(env.writeCalls[0]?.b64).toBe(Buffer.from([1, 2, 3, 4]).toString('base64'))
    expect(env.writeCalls[1]?.b64).toBe(Buffer.from('hello', 'utf8').toString('base64'))
  })

  it('caches imported CryptoKey across repeated AES-GCM ops and re-imported identical keys', async () => {
    const importSpy = vi.spyOn(globalThis.crypto.subtle, 'importKey')
    const key1 = await AESEncryptionKey.generate(AESKeySize.AES256)
    const keyHex = await key1.encoded('hex')
    const key2 = await AESEncryptionKey.import(keyHex, 'hex')

    const payload = Buffer.from('cached-store-entry', 'utf8').toString('base64')
    const aad = new TextEncoder().encode('host\0cache\0row1')
    const sealed1 = await aesEncryptAsync(payload, key1, { additionalData: aad })
    const out1 = await aesDecryptAsync(AESSealedData.fromCombined(sealed1.combined()), key1, {
      output: 'base64',
      additionalData: aad
    })
    const out2 = await aesDecryptAsync(AESSealedData.fromCombined(sealed1.combined()), key2, {
      output: 'base64',
      additionalData: aad
    })

    expect(out1).toBe(payload)
    expect(out2).toBe(payload)
    expect(importSpy).toHaveBeenCalledTimes(1)
    expect(__getCryptoKeyCacheSizeForTests()).toBe(1)
  })

  it('round-trips canonical Base64 and strictly rejects non-canonical/whitespace forms', () => {
    const raw = new Uint8Array([0, 1, 2, 250, 251, 252, 253, 254, 255])
    const b64 = encodeArrayBufferToBase64(raw.buffer)
    expect(b64).toBe(Buffer.from(raw).toString('base64'))
    expect(new Uint8Array(decodeCanonicalBase64ToArrayBuffer(b64))).toEqual(raw)

    // Non-canonical trailing bits and whitespace MUST throw
    expect(() => decodeCanonicalBase64ToArrayBuffer('b2t=')).toThrow()
    expect(() => decodeCanonicalBase64ToArrayBuffer('b2 s=')).toThrow()
    expect(() => decodeCanonicalBase64ToArrayBuffer('abc')).toThrow()
    expect(decodeCanonicalBase64ToArrayBuffer('').byteLength).toBe(0)
  })

  it('handles gzip hot-path pre-allocation, oversized streaming limits, and truncation cleanly', () => {
    const largeText = 'Orcea-HarmonyOS-Gzip-'.repeat(400)
    const raw = new TextEncoder().encode(largeText)
    const gz = gzipSync(raw)

    // Exact tight limit (matches paired-e2ee-compressed-frame passing inflatedByteLength + 1)
    const exact = OrcaGzipUtf8Codec.gunzip(gz, raw.byteLength + 1)
    expect(exact).toEqual(raw)

    // Oversized limit hits streaming path cleanly without over-allocating
    const streamed = OrcaGzipUtf8Codec.gunzip(gz, 20 * 1024 * 1024)
    expect(streamed).toEqual(raw)

    // Small truncation limit stops cleanly at outputLimit
    const truncated = OrcaGzipUtf8Codec.gunzip(gz, 10)
    expect(truncated.byteLength).toBe(10)
    expect(OrcaGzipUtf8Codec.decodeUtf8(truncated)).toBe(largeText.slice(0, 10))
    expect(OrcaGzipUtf8Codec.gunzip(gz, 0).byteLength).toBe(0)
    expect(() => OrcaGzipUtf8Codec.gunzip(new Uint8Array([0, 1, 2]), 16)).toThrow()
  })

  it('hedges /v1/resolve to cellUrl when director stalls and cancels the losing native request', async () => {
    vi.useFakeTimers()
    const env = installTestBridge()
    const started: Array<{ requestId: string; url: string }> = []
    const cancelled: string[] = []
    let fallbackCallId = ''

    env.setAsyncHandler((callId, method, paramsJson) => {
      const p = JSON.parse(paramsJson) as { requestId?: string; url?: string }
      if (method === 'network.relayResolve') {
        started.push({ requestId: p.requestId ?? '', url: p.url ?? '' })
        if (p.url === 'https://cn-frontdoor.onorca.dev/v1/resolve') {
          fallbackCallId = callId
        }
        return
      }
      if (method === 'network.cancelRequest') {
        cancelled.push(p.requestId ?? '')
        env.win.__orcaHarmonyCallback?.(callId, true, JSON.stringify({ cancelled: true }))
      }
    })

    const promise = resolveRelayEndpoint({
      relay: {
        v: 1,
        directorUrl: 'https://relay.onorca.dev',
        cellUrl: 'https://cn-frontdoor.onorca.dev',
        relayHostId: 'RelayHostId12345',
        assignmentEpoch: 1,
        e2eeFraming: 2
      },
      resumeToken: 'AAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAA',
      timeoutMs: 5_000,
      hedgeDelayMs: 1_000
    })

    // Director starts immediately; hedge has NOT fired yet at 900ms
    expect(started).toHaveLength(1)
    expect(started[0]?.url).toBe('https://relay.onorca.dev/v1/resolve')
    await vi.advanceTimersByTimeAsync(900)
    expect(started).toHaveLength(1)

    // At 1000ms, cellUrl hedge launches in parallel
    await vi.advanceTimersByTimeAsync(150)
    expect(started).toHaveLength(2)
    expect(started[1]?.url).toBe('https://cn-frontdoor.onorca.dev/v1/resolve')

    // cellUrl answers first -> resolves immediately and cancels the stalled director request
    env.win.__orcaHarmonyCallback?.(
      fallbackCallId,
      true,
      JSON.stringify({
        status: 200,
        body: JSON.stringify({
          v: 1,
          cellUrl: 'https://cn-frontdoor.onorca.dev',
          assignmentEpoch: 9,
          leaseExpiresAt: Date.now() + 60_000
        }),
        retryAfter: null,
        contentLength: null
      })
    )

    const resolved = await promise
    expect(resolved.cellUrl).toBe('https://cn-frontdoor.onorca.dev')
    expect(resolved.assignmentEpoch).toBe(9)
    expect(cancelled).toContain(started[0]?.requestId)
  })

  it('preserves authoritative director 429 Retry-After even if hedge is in flight', async () => {
    vi.useFakeTimers()
    const env = installTestBridge()
    const calls: Array<{ callId: string; url: string; requestId: string }> = []
    const cancelled: string[] = []

    env.setAsyncHandler((callId, method, paramsJson) => {
      const p = JSON.parse(paramsJson) as { url?: string; requestId?: string }
      if (method === 'network.relayResolve') {
        calls.push({ callId, url: p.url ?? '', requestId: p.requestId ?? '' })
      } else if (method === 'network.cancelRequest') {
        cancelled.push(p.requestId ?? '')
        env.win.__orcaHarmonyCallback?.(callId, true, JSON.stringify({ cancelled: true }))
      }
    })

    const promise = resolveRelayEndpoint({
      relay: {
        v: 1,
        directorUrl: 'https://relay.onorca.dev',
        cellUrl: 'https://cn-frontdoor.onorca.dev',
        relayHostId: 'RelayHostId12345',
        assignmentEpoch: 1,
        e2eeFraming: 2
      },
      resumeToken: 'AAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAA',
      timeoutMs: 5_000,
      hedgeDelayMs: 1_000
    })
    const expectation = expect(promise).rejects.toSatisfy(
      (err: unknown) =>
        err instanceof RelayDirectorHttpError &&
        err.status === 429 &&
        err.retryAfterMs === 15_000
    )

    await vi.advanceTimersByTimeAsync(1_050)
    expect(calls).toHaveLength(2)

    // Director answers 429 Retry-After: 15 -> cancels hedge and rejects with 429
    env.win.__orcaHarmonyCallback?.(
      calls[0]!.callId,
      true,
      JSON.stringify({
        status: 429,
        body: '{}',
        retryAfter: '15',
        contentLength: '2'
      })
    )

    await expectation
    expect(cancelled).toContain(calls[1]!.requestId)
  })

  it('cancels both hedged requests on total deadline timeout and preserves fallback 503 Retry-After on director network failure', async () => {
    vi.useFakeTimers()
    const env = installTestBridge()
    const cancelled: string[] = []
    let calls: Array<{ callId: string; url: string; requestId: string }> = []

    env.setAsyncHandler((callId, method, paramsJson) => {
      const p = JSON.parse(paramsJson) as { url?: string; requestId?: string }
      if (method === 'network.relayResolve') {
        calls.push({ callId, url: p.url ?? '', requestId: p.requestId ?? '' })
      } else if (method === 'network.cancelRequest') {
        cancelled.push(p.requestId ?? '')
        env.win.__orcaHarmonyCallback?.(callId, true, JSON.stringify({ cancelled: true }))
      }
    })

    // 1. Deadline timeout cancels both requests
    const timeoutPromise = resolveRelayEndpoint({
      relay: {
        v: 1,
        directorUrl: 'https://relay.onorca.dev',
        cellUrl: 'https://cn-frontdoor.onorca.dev',
        relayHostId: 'RelayHostId12345',
        assignmentEpoch: 1,
        e2eeFraming: 2
      },
      resumeToken: 'AAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAA',
      timeoutMs: 2_500,
      hedgeDelayMs: 1_000
    })
    const timeoutExpectation = expect(timeoutPromise).rejects.toBeInstanceOf(
      RelayDirectorResolveTimeoutError
    )
    await vi.advanceTimersByTimeAsync(2_600)
    await timeoutExpectation
    expect(cancelled).toHaveLength(2)

    // 2. Director network failure + fallback 503 Retry-After surfaces pacing error
    calls = []
    const pacingPromise = resolveRelayEndpoint({
      relay: {
        v: 1,
        directorUrl: 'https://relay.onorca.dev',
        cellUrl: 'https://cn-frontdoor.onorca.dev',
        relayHostId: 'RelayHostId12345',
        assignmentEpoch: 1,
        e2eeFraming: 2
      },
      resumeToken: 'AAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAA',
      timeoutMs: 5_000,
      hedgeDelayMs: 1_000
    })
    env.win.__orcaHarmonyCallback?.(
      calls[0]!.callId,
      false,
      JSON.stringify({ message: 'DNS failure' })
    )
    await vi.advanceTimersByTimeAsync(0)
    expect(calls).toHaveLength(2)
    env.win.__orcaHarmonyCallback?.(
      calls[1]!.callId,
      true,
      JSON.stringify({
        status: 503,
        body: '{}',
        retryAfter: '20',
        contentLength: '2'
      })
    )
    await expect(pacingPromise).rejects.toSatisfy(
      (err: unknown) =>
        err instanceof RelayDirectorHttpError &&
        err.status === 503 &&
        err.retryAfterMs === 20_000
    )
  })

  it('uses native ws bridge with HTTP Upgrade headers and falls back cleanly to browser WS if unsupported', async () => {
    const env = installTestBridge()
    const calls: Array<{ method: string; params: Record<string, unknown> }> = []
    const createdBrowser: FakeBrowserWebSocket[] = []
    globalThis.WebSocket = class extends FakeBrowserWebSocket {
      constructor(url: string) {
        super(url)
        createdBrowser.push(this)
      }
    } as unknown as typeof WebSocket

    env.setAsyncHandler((callId, method, paramsJson) => {
      const params = JSON.parse(paramsJson) as Record<string, unknown>
      calls.push({ method, params })
      env.win.__orcaHarmonyCallback?.(callId, true, JSON.stringify({ ok: true }))
    })

    const received: unknown[] = []
    let opened = false
    let closedCode = -1
    const socket = MOBILE_RELAY_CLIENT_PLATFORM.createSocket(
      'wss://cell-1.relay.onorca.dev/v1/connect/RelayHostId12345',
      {
        onOpen: () => {
          opened = true
        },
        onMessage: (data) => received.push(data),
        onError: () => {},
        onClose: (code) => {
          closedCode = code
        }
      },
      {
        authorization: 'Bearer tok_abc',
        'x-orca-e2ee-hello': 'hello_b64url'
      }
    )

    expect(createdBrowser).toHaveLength(0)
    expect(calls[0]?.method).toBe('ws.connect')
    expect(calls[0]?.params.headers).toEqual({
      authorization: 'Bearer tok_abc',
      'x-orca-e2ee-hello': 'hello_b64url'
    })
    const socketId = String(calls[0]?.params.socketId)

    env.win.__orcaHarmonyEvent?.('wsEvent', JSON.stringify({ socketId, type: 'open' }))
    expect(opened).toBe(true)

    env.win.__orcaHarmonyEvent?.(
      'wsEvent',
      JSON.stringify({ socketId, type: 'message', text: '{"type":"relay-hello"}' })
    )
    const binSample = new Uint8Array([0x7a, 0x01, 0x02, 0x03])
    env.win.__orcaHarmonyEvent?.(
      'wsEvent',
      JSON.stringify({
        socketId,
        type: 'message',
        binaryBase64: Buffer.from(binSample).toString('base64')
      })
    )
    expect(received[0]).toBe('{"type":"relay-hello"}')
    expect(received[1]).toBeInstanceOf(ArrayBuffer)
    expect(new Uint8Array(received[1] as ArrayBuffer)).toEqual(binSample)

    socket.send('hello')
    socket.send(binSample)
    expect(calls.some((c) => c.method === 'ws.send' && c.params.text === 'hello')).toBe(true)
    expect(
      calls.some(
        (c) =>
          c.method === 'ws.send' &&
          c.params.binaryBase64 === Buffer.from(binSample).toString('base64')
      )
    ).toBe(true)

    socket.close()
    await Promise.resolve()
    expect(closedCode).toBe(1000)

    // Fallback when native bridge reports unsupported
    env.setAsyncHandler((callId, method) => {
      if (method === 'ws.connect') {
        env.win.__orcaHarmonyCallback?.(
          callId,
          false,
          JSON.stringify({ message: 'Unsupported OrcaHarmonyBridge method: ws.connect' })
        )
      }
    })
    MOBILE_RELAY_CLIENT_PLATFORM.createSocket(
      'wss://cell-2.relay.onorca.dev/v1/connect/RelayHostId12345',
      {
        onOpen: () => {},
        onMessage: () => {},
        onError: () => {},
        onClose: () => {}
      },
      { authorization: 'Bearer tok_xyz' }
    )
    await vi.waitFor(() => {
      expect(createdBrowser).toHaveLength(1)
    })
    expect(createdBrowser[0]?.binaryType).toBe('arraybuffer')
  })

  it('delivers binary ArrayBuffer and control frames in order over WebMessagePort and buffers pre-open frames', () => {
    // Round-trip binary framing check (including 0-byte payload and malformed headers)
    const sample = new Uint8Array([0x7a, 0x10, 0x20, 0x30, 0xff])
    const framed = encodeHarmonyWsBinaryFrame('ws_m1_1', sample)
    const decoded = decodeHarmonyWsBinaryFrame(framed)
    expect(decoded?.socketId).toBe('ws_m1_1')
    expect(decoded?.data).toBeInstanceOf(ArrayBuffer)
    expect(new Uint8Array(decoded!.data)).toEqual(sample)

    const emptyDecoded = decodeHarmonyWsBinaryFrame(
      encodeHarmonyWsBinaryFrame('ws_empty', new Uint8Array(0))
    )
    expect(emptyDecoded?.socketId).toBe('ws_empty')
    expect(emptyDecoded?.data.byteLength).toBe(0)
    expect(decodeHarmonyWsBinaryFrame(new ArrayBuffer(1))).toBeNull()
    expect(decodeHarmonyWsBinaryFrame(new Uint8Array([0x00, 0x10, 0x61]).buffer)).toBeNull()

    // Simulated window + MessagePort handshake
    const env = installTestBridge()
    const winListeners = new Map<string, Set<(event: MessageEvent) => void>>()
    Object.assign(env.win, {
      location: { origin: 'https://orca.harmony.local' },
      addEventListener: (type: string, cb: (event: MessageEvent) => void) => {
        let set = winListeners.get(type)
        if (!set) {
          set = new Set()
          winListeners.set(type, set)
        }
        set.add(cb)
      },
      removeEventListener: (type: string, cb: (event: MessageEvent) => void) => {
        winListeners.get(type)?.delete(cb)
      }
    })

    let socketId = ''
    env.setAsyncHandler((callId, method, paramsJson) => {
      const params = JSON.parse(paramsJson) as Record<string, unknown>
      if (method === 'ws.connect') {
        socketId = String(params.socketId)
      }
      env.win.__orcaHarmonyCallback?.(callId, true, JSON.stringify({ ok: true }))
    })

    const timeline: string[] = []
    const binaryPayloads: Uint8Array[] = []
    MOBILE_RELAY_CLIENT_PLATFORM.createSocket(
      'wss://cell-1.relay.onorca.dev/v1/connect/RelayHostId12345',
      {
        onOpen: () => timeline.push('open'),
        onMessage: (data) => {
          if (typeof data === 'string') {
            timeline.push(`text:${data}`)
          } else if (data instanceof ArrayBuffer) {
            const view = new Uint8Array(data)
            binaryPayloads.push(view)
            timeline.push(`bin:${view[0]}`)
          }
        },
        onError: () => timeline.push('error'),
        onClose: (code) => timeline.push(`close:${code}`)
      },
      { authorization: 'Bearer tok_port' }
    )
    expect(socketId).toMatch(/^ws_/)

    const postedFromWeb: unknown[] = []
    const fakePort = {
      onmessage: null as ((ev: MessageEvent) => void) | null,
      postMessage: (msg: unknown) => {
        postedFromWeb.push(msg)
      },
      close: vi.fn()
    } as unknown as MessagePort

    const dispatchWindowMessage = (ev: Partial<MessageEvent>) => {
      for (const cb of winListeners.get('message') ?? []) {
        cb(ev as MessageEvent)
      }
    }

    // Reject untrusted cross-origin and sandboxed opaque-origin iframe port injection attempts
    dispatchWindowMessage({
      data: HARMONY_WS_PORT_INIT_MESSAGE,
      origin: 'https://evil.example',
      ports: [fakePort]
    })
    dispatchWindowMessage({
      data: HARMONY_WS_PORT_INIT_MESSAGE,
      origin: 'null',
      source: {} as MessageEventSource,
      ports: [fakePort]
    })
    expect(postedFromWeb).toEqual([])

    // Accept trusted native ArkWeb postMessage (event.source == null) and virtual origin handshake
    dispatchWindowMessage({
      data: HARMONY_WS_PORT_INIT_MESSAGE,
      origin: 'https://orca.harmony.local',
      source: null,
      ports: [fakePort]
    })
    expect(postedFromWeb).toEqual([HARMONY_WS_PORT_READY_ACK])

    // If a binary frame arrives on the port before an in-flight `open` lands, it must queue until after `onOpen`
    fakePort.onmessage?.({
      data: encodeHarmonyWsBinaryFrame(socketId, new Uint8Array([0x01, 0xaa]))
    } as MessageEvent)
    expect(timeline).toEqual([])

    // Now deliver `open`, `text`, second `binary`, and `close` through the same WebMessagePort channel
    fakePort.onmessage?.({
      data: JSON.stringify({ socketId, type: 'open' })
    } as MessageEvent)
    fakePort.onmessage?.({
      data: JSON.stringify({ socketId, type: 'message', text: 'ctrl-1' })
    } as MessageEvent)
    fakePort.onmessage?.({
      data: encodeHarmonyWsBinaryFrame(socketId, new Uint8Array([0x02, 0xbb]))
    } as MessageEvent)
    fakePort.onmessage?.({
      data: JSON.stringify({ socketId, type: 'close', code: 1000, reason: 'done' })
    } as MessageEvent)

    expect(timeline).toEqual(['open', 'bin:1', 'text:ctrl-1', 'bin:2', 'close:1000'])
    expect(binaryPayloads).toEqual([new Uint8Array([0x01, 0xaa]), new Uint8Array([0x02, 0xbb])])
  })

  it('sends outbound text and binary frames directly over ready WebMessagePort and falls back cleanly with sticky ordering', () => {
    const env = installTestBridge()
    const winListeners = new Map<string, Set<(event: MessageEvent) => void>>()
    Object.assign(env.win, {
      location: { origin: 'https://orca.harmony.local' },
      addEventListener: (type: string, cb: (event: MessageEvent) => void) => {
        let set = winListeners.get(type)
        if (!set) {
          set = new Set()
          winListeners.set(type, set)
        }
        set.add(cb)
      },
      removeEventListener: (type: string, cb: (event: MessageEvent) => void) => {
        winListeners.get(type)?.delete(cb)
      }
    })

    const bridgeCalls: Array<{ method: string; params: Record<string, unknown> }> = []
    env.setAsyncHandler((callId, method, paramsJson) => {
      const params = JSON.parse(paramsJson) as Record<string, unknown>
      bridgeCalls.push({ method, params })
      env.win.__orcaHarmonyCallback?.(callId, true, JSON.stringify({ ok: true }))
    })

    const dispatchWindowMessage = (ev: Partial<MessageEvent>) => {
      for (const cb of winListeners.get('message') ?? []) {
        cb(ev as MessageEvent)
      }
    }

    // 1. Before port handshake completes, socket 1 latches onto invokeHarmonyAsync('ws.send')
    expect(isHarmonyWsMessagePortReady()).toBe(false)
    const prePortSocket = MOBILE_RELAY_CLIENT_PLATFORM.createSocket(
      'wss://cell-pre.relay.onorca.dev/v1/connect/RelayHostId12345',
      { onOpen: () => {}, onMessage: () => {}, onError: () => {}, onClose: () => {} },
      { authorization: 'Bearer tok_pre' }
    )
    const preSocketId = String(bridgeCalls.at(-1)?.params.socketId)
    env.win.__orcaHarmonyEvent?.('wsEvent', JSON.stringify({ socketId: preSocketId, type: 'open' }))
    prePortSocket.send('before-port')
    expect(bridgeCalls.some((c) => c.method === 'ws.send' && c.params.text === 'before-port')).toBe(
      true
    )

    // 2. Establish bidirectional WebMessagePort
    const postedFromWeb: unknown[] = []
    let throwOnPost = false
    const fakePort = {
      onmessage: null as ((ev: MessageEvent) => void) | null,
      postMessage: (msg: unknown) => {
        if (throwOnPost && msg !== HARMONY_WS_PORT_READY_ACK) {
          throw new Error('port closed')
        }
        postedFromWeb.push(msg)
      },
      close: vi.fn()
    } as unknown as MessagePort

    dispatchWindowMessage({
      data: HARMONY_WS_PORT_INIT_MESSAGE,
      origin: 'https://orca.harmony.local',
      source: null,
      ports: [fakePort]
    })
    expect(isHarmonyWsMessagePortReady()).toBe(true)
    expect(postedFromWeb).toEqual([HARMONY_WS_PORT_READY_ACK])

    // Socket 1 stays on bridge path even after port becomes ready (prevents out-of-order frames)
    bridgeCalls.length = 0
    prePortSocket.send('still-bridge')
    expect(postedFromWeb).toEqual([HARMONY_WS_PORT_READY_ACK])
    expect(
      bridgeCalls.some(
        (c) =>
          c.method === 'ws.send' &&
          c.params.socketId === preSocketId &&
          c.params.text === 'still-bridge'
      )
    ).toBe(true)

    // Non-ASCII socketId fails encoding without tearing down the shared port
    expect(() => encodeHarmonyWsBinaryFrame('ws_中文', new Uint8Array([1]))).toThrow()
    expect(sendHarmonyWsBinaryFrame('ws_中文', new Uint8Array([1]))).toBe(false)
    expect(isHarmonyWsMessagePortReady()).toBe(true)

    // 3. New socket created after port handshake sends text + binary (including non-zero byteOffset view) directly over port
    bridgeCalls.length = 0
    postedFromWeb.length = 0
    const portSocket = MOBILE_RELAY_CLIENT_PLATFORM.createSocket(
      'wss://cell-port.relay.onorca.dev/v1/connect/RelayHostId12345',
      { onOpen: () => {}, onMessage: () => {}, onError: () => {}, onClose: () => {} },
      { authorization: 'Bearer tok_port' }
    )
    const portSocketId = String(bridgeCalls.find((c) => c.method === 'ws.connect')?.params.socketId)
    fakePort.onmessage?.({
      data: JSON.stringify({ socketId: portSocketId, type: 'open' })
    } as MessageEvent)

    const backing = new Uint8Array([0xee, 0xaa, 0xbb, 0xcc, 0xdd])
    const subView = backing.subarray(1, 4) // [0xaa, 0xbb, 0xcc] with byteOffset=1
    const rawBuf = new Uint8Array([0x09, 0x08, 0x07]).buffer

    portSocket.send('hello-port')
    portSocket.send(subView)
    ;(portSocket.send as (d: string | Uint8Array | ArrayBuffer) => void)(rawBuf)

    // Zero ws.send JSBridge calls for outbound frames on the ready port
    expect(bridgeCalls.filter((c) => c.method === 'ws.send')).toHaveLength(0)
    expect(postedFromWeb).toHaveLength(3)
    expect(JSON.parse(postedFromWeb[0] as string)).toEqual({
      socketId: portSocketId,
      text: 'hello-port'
    })
    const decodedSub = decodeHarmonyWsBinaryFrame(postedFromWeb[1] as ArrayBuffer)
    expect(decodedSub?.socketId).toBe(portSocketId)
    expect(new Uint8Array(decodedSub!.data)).toEqual(new Uint8Array([0xaa, 0xbb, 0xcc]))
    const decodedBuf = decodeHarmonyWsBinaryFrame(postedFromWeb[2] as ArrayBuffer)
    expect(decodedBuf?.socketId).toBe(portSocketId)
    expect(new Uint8Array(decodedBuf!.data)).toEqual(new Uint8Array([0x09, 0x08, 0x07]))

    // 4. If postMessage throws, fall back seamlessly to ws.send without dropping the frame and downgrade permanently
    throwOnPost = true
    portSocket.send('fallback-after-throw')
    expect(isHarmonyWsMessagePortReady()).toBe(false)
    expect(
      bridgeCalls.some(
        (c) =>
          c.method === 'ws.send' &&
          c.params.socketId === portSocketId &&
          c.params.text === 'fallback-after-throw'
      )
    ).toBe(true)

    // Also direct helper returns false cleanly once closed
    expect(sendHarmonyWsTextFrame(portSocketId, 'nope')).toBe(false)
    expect(sendHarmonyWsBinaryFrame(portSocketId, new Uint8Array([1, 2]))).toBe(false)

    // Even if a fresh port appears later, socket 2 remains on bridge path for ordering consistency
    const postedFromWeb2: unknown[] = []
    throwOnPost = false
    const fakePort2 = {
      onmessage: null as ((ev: MessageEvent) => void) | null,
      postMessage: (msg: unknown) => postedFromWeb2.push(msg),
      close: vi.fn()
    } as unknown as MessagePort
    dispatchWindowMessage({
      data: HARMONY_WS_PORT_INIT_MESSAGE,
      origin: 'https://orca.harmony.local',
      source: null,
      ports: [fakePort2]
    })
    bridgeCalls.length = 0
    portSocket.send(new Uint8Array([0x42]))
    expect(postedFromWeb2).toEqual([HARMONY_WS_PORT_READY_ACK])
    expect(
      bridgeCalls.some(
        (c) =>
          c.method === 'ws.send' &&
          c.params.socketId === portSocketId &&
          c.params.binaryBase64 === Buffer.from([0x42]).toString('base64')
      )
    ).toBe(true)
  })
})
