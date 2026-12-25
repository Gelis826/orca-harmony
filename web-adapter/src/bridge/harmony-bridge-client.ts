import type {
  HarmonyAsyncMethod,
  HarmonyAsyncMethodMap,
  HarmonyEventMap,
  HarmonyEventName,
  HarmonyInitialState,
  HarmonySafeAreaInsets,
  NativeOrcaHarmonyBridge
} from './harmony-bridge-protocol'

type PendingCall = {
  resolve: (value: unknown) => void
  reject: (error: Error) => void
  timer: ReturnType<typeof setTimeout>
}

const pendingCalls = new Map<string, PendingCall>()
const eventListeners = new Map<HarmonyEventName, Set<(payload: unknown) => void>>()
let nextCallSeq = 1
let cachedInitialState: HarmonyInitialState | null = null
let cachedBridgeRef: NativeOrcaHarmonyBridge | null = null
let cachedBridgeValid = false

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
        icpFilingNo: typeof parsed.icpFilingNo === 'string' ? parsed.icpFilingNo : ''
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
    icpFilingNo: ''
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
  cachedInitialState = null
  cachedBridgeRef = null
  cachedBridgeValid = false
  const win = getGlobalWindow()
  if (win) {
    delete win.__orcaHarmonyCallback
    delete win.__orcaHarmonyEvent
  }
}
