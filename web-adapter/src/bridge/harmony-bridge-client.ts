import type {
  HarmonyAsyncMethod,
  HarmonyAsyncMethodMap,
  HarmonyEventMap,
  HarmonyEventName,
  HarmonyInitialState,
  HarmonyPointerDevice,
  HarmonySafeAreaInsets,
  HarmonyTitleButtonRect,
  HarmonyWindowEnv,
  HarmonyWsEventPayload,
  NativeOrcaHarmonyBridge
} from './harmony-bridge-protocol'

export const HARMONY_WS_PORT_INIT_MESSAGE = '__orcaHarmonyWsPort__'
export const HARMONY_WS_PORT_READY_ACK = '__orcaHarmonyWsPortReady__'

type PendingCall = {
  resolve: (value: unknown) => void
  reject: (error: Error) => void
  timer: ReturnType<typeof setTimeout>
}

const pendingCalls = new Map<string, PendingCall>()
const eventListeners = new Map<HarmonyEventName, Set<(payload: unknown) => void>>()
const wsBinaryListeners = new Set<(socketId: string, data: ArrayBuffer) => void>()
let activeWsMessagePort: MessagePort | null = null
let wsPortReadySent = false
let wsPortSupportsTransfer = true
let wsPortWindowListener: ((event: MessageEvent) => void) | null = null
let wsPortWindowTarget: Window | null = null
let nextCallSeq = 1
let cachedInitialState: HarmonyInitialState | null = null
let cachedBridgeRef: NativeOrcaHarmonyBridge | null = null
let cachedBridgeValid = false

export function encodeHarmonyWsBinaryFrame(
  socketId: string,
  payload: ArrayBufferLike | Uint8Array
): ArrayBuffer {
  const idLen = socketId.length
  if (idLen <= 0 || idLen > 1024) {
    throw new Error('Invalid socketId length for binary WebMessagePort frame')
  }
  for (let i = 0; i < idLen; i++) {
    if (socketId.charCodeAt(i) > 0x7f) {
      throw new Error('Non-ASCII socketId is not supported for binary WebMessagePort frame')
    }
  }
  const bytes =
    payload instanceof Uint8Array
      ? payload
      : new Uint8Array(payload)
  const framed = new Uint8Array(2 + idLen + bytes.byteLength)
  framed[0] = (idLen >> 8) & 0xff
  framed[1] = idLen & 0xff
  for (let i = 0; i < idLen; i++) {
    framed[2 + i] = socketId.charCodeAt(i) & 0x7f
  }
  if (bytes.byteLength > 0) {
    framed.set(bytes, 2 + idLen)
  }
  return framed.buffer
}

export function decodeHarmonyWsBinaryFrame(
  buffer: ArrayBuffer
): { socketId: string; data: ArrayBuffer } | null {
  if (!(buffer instanceof ArrayBuffer) || buffer.byteLength < 2) {
    return null
  }
  const view = new Uint8Array(buffer)
  const idLen = ((view[0] ?? 0) << 8) | (view[1] ?? 0)
  if (idLen <= 0 || 2 + idLen > view.byteLength) {
    return null
  }
  let socketId = ''
  for (let i = 0; i < idLen; i++) {
    socketId += String.fromCharCode(view[2 + i] ?? 0)
  }
  return {
    socketId,
    data: buffer.slice(2 + idLen)
  }
}

function closeActiveWsMessagePort(): void {
  wsPortReadySent = false
  wsPortSupportsTransfer = true
  if (!activeWsMessagePort) {
    return
  }
  const old = activeWsMessagePort
  activeWsMessagePort = null
  old.onmessage = null
  try {
    old.close()
  } catch {
    // Ignore MessagePort close errors
  }
}

export function isHarmonyWsMessagePortReady(): boolean {
  return activeWsMessagePort !== null && wsPortReadySent
}

export function sendHarmonyWsTextFrame(socketId: string, text: string): boolean {
  if (!activeWsMessagePort || !wsPortReadySent || socketId.length <= 0 || socketId.length > 1024) {
    return false
  }
  const payload = JSON.stringify({ socketId, text })
  try {
    activeWsMessagePort.postMessage(payload)
    return true
  } catch {
    closeActiveWsMessagePort()
    return false
  }
}

export function sendHarmonyWsBinaryFrame(
  socketId: string,
  payload: ArrayBufferLike | Uint8Array
): boolean {
  if (!activeWsMessagePort || !wsPortReadySent || socketId.length <= 0 || socketId.length > 1024) {
    return false
  }
  let framed: ArrayBuffer
  try {
    framed = encodeHarmonyWsBinaryFrame(socketId, payload)
  } catch {
    return false
  }
  if (!wsPortSupportsTransfer) {
    try {
      activeWsMessagePort.postMessage(framed)
      return true
    } catch {
      closeActiveWsMessagePort()
      return false
    }
  }
  try {
    activeWsMessagePort.postMessage(framed, [framed])
    return true
  } catch {
    if (framed.byteLength === 0) {
      closeActiveWsMessagePort()
      return false
    }
    try {
      activeWsMessagePort.postMessage(framed)
      wsPortSupportsTransfer = false
      return true
    } catch {
      closeActiveWsMessagePort()
      return false
    }
  }
}

function dispatchWsPortMessage(rawData: unknown): void {
  if (rawData instanceof ArrayBuffer) {
    const decoded = decodeHarmonyWsBinaryFrame(rawData)
    if (!decoded || wsBinaryListeners.size === 0) {
      return
    }
    for (const listener of [...wsBinaryListeners]) {
      try {
        listener(decoded.socketId, decoded.data)
      } catch (error) {
        console.warn('[OrcaHarmonyBridge] binary wsPort listener error', error)
      }
    }
    return
  }
  if (ArrayBuffer.isView(rawData)) {
    const slice =
      rawData.buffer instanceof ArrayBuffer &&
      rawData.byteOffset === 0 &&
      rawData.byteLength === rawData.buffer.byteLength
        ? rawData.buffer
        : rawData.buffer.slice(rawData.byteOffset, rawData.byteOffset + rawData.byteLength)
    if (slice instanceof ArrayBuffer) {
      dispatchWsPortMessage(slice)
    }
    return
  }
  if (typeof rawData === 'string' && rawData.length > 0) {
    try {
      const parsed = JSON.parse(rawData) as HarmonyWsEventPayload
      if (parsed && typeof parsed === 'object' && typeof parsed.socketId === 'string') {
        emitHarmonyEvent('wsEvent', parsed)
      }
    } catch {
      // Ignore malformed control frame
    }
  }
}

const DEFAULT_TIMEOUT_MS = 60_000

function getGlobalWindow(): Window | undefined {
  return typeof window !== 'undefined' ? window : undefined
}

export function getNativeHarmonyBridge(): NativeOrcaHarmonyBridge | null {
  const win = getGlobalWindow()
  const bridge = win?.OrcaHarmonyBridge
  if (!bridge || typeof bridge.isHarmonyOS !== 'function') {
    cachedBridgeRef = null
    cachedBridgeValid = false
    return null
  }
  if (cachedBridgeRef === bridge) {
    return cachedBridgeValid ? bridge : null
  }
  try {
    const valid = Boolean(bridge.isHarmonyOS())
    cachedBridgeRef = bridge
    cachedBridgeValid = valid
    return valid ? bridge : null
  } catch {
    cachedBridgeRef = bridge
    cachedBridgeValid = false
    return null
  }
}

export function isRunningInHarmonyOS(): boolean {
  return getNativeHarmonyBridge() !== null
}

/** Installs global callback & event receivers called by ArkWeb `runJavaScript`. Idempotent. */
export function ensureHarmonyBridgeReceivers(): void {
  const win = getGlobalWindow()
  if (!win) {
    return
  }
  if (!win.__orcaHarmonyCallback) {
    win.__orcaHarmonyCallback = (callId: string, ok: boolean, payload: unknown) => {
      const pending = pendingCalls.get(callId)
      if (!pending) {
        return
      }
      pendingCalls.delete(callId)
      clearTimeout(pending.timer)
      if (ok) {
        if (typeof payload === 'string') {
          try {
            pending.resolve(payload ? JSON.parse(payload) : undefined)
          } catch (error) {
            pending.reject(
              new Error(
                `[OrcaHarmonyBridge] invalid JSON response for ${callId}: ${
                  error instanceof Error ? error.message : String(error)
                }`
              )
            )
          }
        } else {
          pending.resolve(payload)
        }
      } else {
        let message = 'HarmonyOS native bridge call failed'
        if (typeof payload === 'string') {
          message = payload || message
          try {
            const parsed: unknown = JSON.parse(payload)
            if (typeof parsed === 'string') {
              message = parsed
            } else if (
              parsed &&
              typeof parsed === 'object' &&
              'message' in parsed &&
              typeof parsed.message === 'string'
            ) {
              message = parsed.message
            }
          } catch {
            // Keep raw message string
          }
        } else if (
          payload &&
          typeof payload === 'object' &&
          'message' in payload &&
          typeof (payload as { message: unknown }).message === 'string'
        ) {
          message = (payload as { message: string }).message
        }
        pending.reject(new Error(message))
      }
    }
  }
  if (!win.__orcaHarmonyEvent) {
    win.__orcaHarmonyEvent = (eventType: string, rawPayload: unknown) => {
      let payload: unknown = {}
      if (typeof rawPayload === 'string') {
        if (rawPayload) {
          try {
            payload = JSON.parse(rawPayload)
          } catch {
            payload = {}
          }
        }
      } else if (rawPayload !== null && rawPayload !== undefined) {
        payload = rawPayload
      }
      emitHarmonyEvent(eventType as HarmonyEventName, payload as never)
    }
  }
  if (wsPortWindowTarget !== win && typeof win.addEventListener === 'function') {
    if (wsPortWindowTarget && wsPortWindowListener && typeof wsPortWindowTarget.removeEventListener === 'function') {
      wsPortWindowTarget.removeEventListener('message', wsPortWindowListener)
    }
    wsPortWindowTarget = win
    wsPortWindowListener = (event: MessageEvent) => {
      if (!event || event.data !== HARMONY_WS_PORT_INIT_MESSAGE) {
        return
      }
      const expectedOrigin = win.location?.origin
      const isNativeHostOrigin =
        event.source == null && (!event.origin || event.origin === 'null')
      const isSameOrigin =
        Boolean(expectedOrigin) &&
        expectedOrigin !== 'null' &&
        event.origin === expectedOrigin &&
        (event.source == null || event.source === win)
      if (!isNativeHostOrigin && !isSameOrigin) {
        return
      }
      const incomingPort = event.ports?.[0]
      if (!incomingPort) {
        return
      }
      if (activeWsMessagePort && activeWsMessagePort !== incomingPort) {
        closeActiveWsMessagePort()
      }
      activeWsMessagePort = incomingPort
      wsPortReadySent = false
      incomingPort.onmessage = (portEvent: MessageEvent) => {
        if (activeWsMessagePort !== incomingPort) {
          return
        }
        dispatchWsPortMessage(portEvent.data)
      }
      try {
        incomingPort.postMessage(HARMONY_WS_PORT_READY_ACK)
        wsPortReadySent = true
      } catch {
        closeActiveWsMessagePort()
      }
    }
    win.addEventListener('message', wsPortWindowListener)
  }
}

export function emitHarmonyEvent<K extends HarmonyEventName>(
  event: K,
  payload: HarmonyEventMap[K]
): void {
  if (event === 'safeAreaChange' && cachedInitialState) {
    const nextInsets = payload as HarmonySafeAreaInsets
    cachedInitialState = {
      ...cachedInitialState,
      safeAreaInsets: nextInsets,
      ...(typeof nextInsets.nativeBottom === 'number'
        ? { nativeBottomInset: nextInsets.nativeBottom }
        : {})
    }
  } else if (event === 'titleButtonRectChange' && cachedInitialState) {
    cachedInitialState = {
      ...cachedInitialState,
      titleButtonRect: payload as HarmonyTitleButtonRect
    }
  } else if (event === 'windowEnvChange' && cachedInitialState) {
    const nextEnv = payload as HarmonyWindowEnv
    cachedInitialState = {
      ...cachedInitialState,
      deviceType: nextEnv.deviceType,
      inFreeWindowMode: nextEnv.inFreeWindowMode,
      windowStatus: nextEnv.windowStatus,
      decorHidden: nextEnv.decorHidden
    }
  } else if (event === 'pointerDeviceChange' && cachedInitialState) {
    const nextPtr = payload as HarmonyPointerDevice
    cachedInitialState = {
      ...cachedInitialState,
      hasPointerDevice: nextPtr.hasPointerDevice,
      hasMouseOrTouchpad: nextPtr.hasMouseOrTouchpad
    }
  } else if (event === 'keyboardHeightChange' && cachedInitialState) {
    cachedInitialState = {
      ...cachedInitialState,
      keyboardHeight: (payload as { height: number }).height
    }
  }
  const listeners = eventListeners.get(event)
  if (!listeners || listeners.size === 0) {
    return
  }
  for (const listener of [...listeners]) {
    try {
      listener(payload)
    } catch (error) {
      console.warn(`[OrcaHarmonyBridge] listener error for ${event}`, error)
    }
  }
}

export function subscribeHarmonyEvent<K extends HarmonyEventName>(
  event: K,
  listener: (payload: HarmonyEventMap[K]) => void
): () => void {
  ensureHarmonyBridgeReceivers()
  let set = eventListeners.get(event)
  if (!set) {
    set = new Set()
    eventListeners.set(event, set)
  }
  const wrapped = listener as (payload: unknown) => void
  set.add(wrapped)
  return () => {
    set?.delete(wrapped)
  }
}

export function subscribeHarmonyWsBinaryFrame(
  listener: (socketId: string, data: ArrayBuffer) => void
): () => void {
  ensureHarmonyBridgeReceivers()
  wsBinaryListeners.add(listener)
  return () => {
    wsBinaryListeners.delete(listener)
  }
}

export function invokeHarmonyAsync<M extends HarmonyAsyncMethod>(
  method: M,
  params: HarmonyAsyncMethodMap[M]['params'],
  timeoutMs = DEFAULT_TIMEOUT_MS
): Promise<HarmonyAsyncMethodMap[M]['result']> {
  ensureHarmonyBridgeReceivers()
  const bridge = getNativeHarmonyBridge()
  if (!bridge) {
    return Promise.reject(new Error(`[OrcaHarmonyBridge] native bridge unavailable for ${method}`))
  }
  const callId = `hb_${Date.now().toString(36)}_${nextCallSeq++}`
  return new Promise<HarmonyAsyncMethodMap[M]['result']>((resolve, reject) => {
    const timer = setTimeout(() => {
      pendingCalls.delete(callId)
      reject(new Error(`[OrcaHarmonyBridge] timeout calling ${method} (${timeoutMs}ms)`))
    }, timeoutMs)

    pendingCalls.set(callId, {
      resolve: resolve as (value: unknown) => void,
      reject,
      timer
    })

    try {
      bridge.invokeAsync(callId, method, JSON.stringify(params ?? {}))
    } catch (error) {
      pendingCalls.delete(callId)
      clearTimeout(timer)
      reject(error instanceof Error ? error : new Error(String(error)))
    }
  })
}

export function getHarmonyInitialState(): HarmonyInitialState {
  if (cachedInitialState) {
    return cachedInitialState
  }
  ensureHarmonyBridgeReceivers()
  const bridge = getNativeHarmonyBridge()
  if (bridge) {
    try {
      const parsed = JSON.parse(bridge.getInitialStateJson()) as Partial<HarmonyInitialState>
      cachedInitialState = {
        bridgeVersion: parsed.bridgeVersion ?? '1.0.0',
        appVersion: parsed.appVersion ?? '0.0.81',
        buildNumber: parsed.buildNumber ?? '45',
        deviceModel: parsed.deviceModel ?? 'HarmonyOS',
        osVersion: parsed.osVersion ?? '5.0',
        colorScheme: parsed.colorScheme === 'light' ? 'light' : 'dark',
        safeAreaInsets: parsed.safeAreaInsets ?? { top: 0, right: 0, bottom: 0, left: 0 },
        keyboardHeight: parsed.keyboardHeight ?? 0,
        locales: Array.isArray(parsed.locales) ? parsed.locales : [],
        initialDeepLink: parsed.initialDeepLink ?? null,
        networkState: parsed.networkState ?? {
          isConnected: true,
          isInternetReachable: true,
          type: 'WIFI'
        },
        filesDir: parsed.filesDir ?? 'file:///harmony-sandbox/files',
        cacheDir: parsed.cacheDir ?? 'file:///harmony-sandbox/cache',
        nativeBottomInset:
          typeof parsed.nativeBottomInset === 'number'
            ? parsed.nativeBottomInset
            : parsed.safeAreaInsets?.nativeBottom ?? 0,
        titleButtonRect: parsed.titleButtonRect ?? {
          right: 0,
          top: 0,
          width: 0,
          height: 0,
          decorHidden: false
        },
        icpFilingNo: typeof parsed.icpFilingNo === 'string' ? parsed.icpFilingNo : '',
        deviceType: typeof parsed.deviceType === 'string' ? parsed.deviceType : 'phone',
        inFreeWindowMode: Boolean(parsed.inFreeWindowMode),
        windowStatus: typeof parsed.windowStatus === 'number' ? parsed.windowStatus : 0,
        decorHidden: Boolean(parsed.decorHidden ?? parsed.titleButtonRect?.decorHidden),
        hasPointerDevice: Boolean(parsed.hasPointerDevice),
        hasMouseOrTouchpad: Boolean(parsed.hasMouseOrTouchpad)
      }
      return cachedInitialState
    } catch (error) {
      console.warn('[OrcaHarmonyBridge] failed to parse initial state', error)
    }
  }

  // Graceful browser fallback
  const navLangs =
    typeof navigator !== 'undefined' && Array.isArray(navigator.languages)
      ? navigator.languages
      : typeof navigator !== 'undefined' && navigator.language
        ? [navigator.language]
        : ['en-US']
  const prefersLight =
    typeof window !== 'undefined' &&
    typeof window.matchMedia === 'function' &&
    window.matchMedia('(prefers-color-scheme: light)').matches

  cachedInitialState = {
    bridgeVersion: 'web-fallback',
    appVersion: '0.0.81',
    buildNumber: '45',
    deviceModel: 'Web Browser',
    osVersion: 'web',
    colorScheme: prefersLight ? 'light' : 'dark',
    safeAreaInsets: { top: 0, right: 0, bottom: 0, left: 0 },
    keyboardHeight: 0,
    locales: navLangs.map((tag) => {
      const [languageCode = 'en', regionCode = null] = tag.split('-')
      return {
        languageTag: tag,
        languageCode,
        regionCode: regionCode || null,
        textDirection: 'ltr'
      }
    }),
    initialDeepLink: null,
    networkState: {
      isConnected: typeof navigator !== 'undefined' ? navigator.onLine !== false : true,
      isInternetReachable: typeof navigator !== 'undefined' ? navigator.onLine !== false : true,
      type: typeof navigator !== 'undefined' && navigator.onLine === false ? 'NONE' : 'WIFI'
    },
    filesDir: 'file:///web-sandbox/files',
    cacheDir: 'file:///web-sandbox/cache',
    titleButtonRect: {
      right: 0,
      top: 0,
      width: 0,
      height: 0,
      decorHidden: false
    },
    icpFilingNo: '',
    deviceType: 'web',
    inFreeWindowMode: false,
    windowStatus: 0,
    decorHidden: false,
    hasPointerDevice: false,
    hasMouseOrTouchpad: false
  }
  return cachedInitialState
}

export function openHarmonyLegalDocument(
  docType: 'privacy' | 'terms' | 'licenses'
): Promise<{ ok: boolean }> {
  if (!isRunningInHarmonyOS()) {
    return Promise.resolve({ ok: false })
  }
  return invokeHarmonyAsync('system.openLegalDocument', { docType })
}

/** Test-only helper to reset cached bridge state between test cases. */
export function __resetHarmonyBridgeForTests(): void {
  for (const [, pending] of pendingCalls) {
    clearTimeout(pending.timer)
  }
  pendingCalls.clear()
  eventListeners.clear()
  wsBinaryListeners.clear()
  closeActiveWsMessagePort()
  wsPortSupportsTransfer = true
  if (wsPortWindowTarget && wsPortWindowListener && typeof wsPortWindowTarget.removeEventListener === 'function') {
    wsPortWindowTarget.removeEventListener('message', wsPortWindowListener)
  }
  wsPortWindowListener = null
  wsPortWindowTarget = null
  cachedInitialState = null
  cachedBridgeRef = null
  cachedBridgeValid = false
  const win = getGlobalWindow()
  if (win) {
    delete win.__orcaHarmonyCallback
    delete win.__orcaHarmonyEvent
  }
}
