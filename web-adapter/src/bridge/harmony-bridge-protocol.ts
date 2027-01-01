/**
 * Typed contract between Orca Web SPA and HarmonyOS NEXT ArkTS native shell (`window.OrcaHarmonyBridge`).
 *
 * Sync methods execute directly via ArkWeb `javaScriptProxy`.
 * Async methods dispatch through `invokeAsync(callId, method, paramsJson)` and resolve via
 * `window.__orcaHarmonyCallback(callId, ok, resultOrErrorJson)`.
 * Unsolicited native events arrive via `window.__orcaHarmonyEvent(eventType, payloadJson)`.
 */

export interface HarmonySafeAreaInsets {
  top: number
  right: number
  bottom: number
  left: number
  nativeBottom?: number
}

export interface HarmonyTitleButtonRect {
  right: number
  top: number
  width: number
  height: number
  decorHidden: boolean
}

export interface HarmonyWindowEnv {
  deviceType: string
  inFreeWindowMode: boolean
  windowStatus: number
  decorHidden: boolean
}

export interface HarmonyPointerDevice {
  hasPointerDevice: boolean
  hasMouseOrTouchpad: boolean
}

export interface HarmonyDragRegionRect {
  x: number
  y: number
  width: number
  height: number
}

export interface HarmonyLocaleEntry {
  languageTag: string
  languageCode: string
  regionCode: string | null
  scriptCode?: string | null
  textDirection?: 'ltr' | 'rtl'
}

export type HarmonyNetworkType =
  | 'NONE'
  | 'UNKNOWN'
  | 'CELLULAR'
  | 'WIFI'
  | 'ETHERNET'
  | 'VPN'
  | 'OTHER'

export interface HarmonyNetworkState {
  isConnected: boolean
  isInternetReachable: boolean
  type: HarmonyNetworkType
  ipAddress?: string
}

export interface HarmonyInitialState {
  bridgeVersion: string
  appVersion: string
  buildNumber: string
  deviceModel: string
  osVersion: string
  colorScheme: 'light' | 'dark'
  safeAreaInsets: HarmonySafeAreaInsets
  keyboardHeight: number
  locales: HarmonyLocaleEntry[]
  initialDeepLink: string | null
  networkState: HarmonyNetworkState
  filesDir: string
  cacheDir: string
  nativeBottomInset?: number
  titleButtonRect?: HarmonyTitleButtonRect
  icpFilingNo?: string
  deviceType?: string
  inFreeWindowMode?: boolean
  windowStatus?: number
  decorHidden?: boolean
  hasPointerDevice?: boolean
  hasMouseOrTouchpad?: boolean
}

export type HarmonyHapticKind =
  | 'selection'
  | 'mediumImpact'
  | 'lightImpact'
  | 'heavyImpact'
  | 'success'
  | 'warning'
  | 'error'
  | 'edgeBump'
  | 'step'
  | 'snap'

export interface HarmonyFileStat {
  exists: boolean
  isDirectory: boolean
  size: number
  modificationTime: number | null
}

export interface HarmonyFileListItem {
  name: string
  isDirectory: boolean
  size: number
  modificationTime: number | null
}

export interface HarmonyPickedMediaAsset {
  uri: string
  name: string
  mimeType: string
  size: number
  width?: number
  height?: number
  base64?: string
}

export type HarmonyStreamCommitAction =
  | 'openDocument'
  | 'shareFile'
  | 'saveImageToGallery'
  | 'saveVideoToGallery'

export type HarmonyConnectionRevivalReason =
  | 'app-resume'
  | 'network-handover'
  | 'network-restored'

export interface HarmonyConnectionRevivalPayload {
  reason: HarmonyConnectionRevivalReason
  backgroundDurationMs?: number
  suspendDelayExpired?: boolean
  networkType?: HarmonyNetworkType
  ipAddress?: string
}

export type HarmonyMemoryWarningLevel = 'moderate' | 'low' | 'critical'

export interface HarmonyMemoryWarningPayload {
  level: HarmonyMemoryWarningLevel
  severity: number
}

export interface HarmonyAsyncMethodMap {
  'scan.qrCode': {
    params: Record<string, never>
    result: {
      canceled: boolean
      data?: string
      reason?: 'canceled' | 'unsupported' | 'no-camera' | 'failed'
      errorMessage?: string
    }
  }
  'clipboard.readText': {
    params: Record<string, never>
    result: { text: string }
  }
  'clipboard.writeText': {
    params: { text: string }
    result: { ok: boolean }
  }
  'clipboard.hasText': {
    params: Record<string, never>
    result: { hasText: boolean }
  }
  'clipboard.hasImage': {
    params: Record<string, never>
    result: { hasImage: boolean }
  }
  'clipboard.readImage': {
    params: Record<string, never>
    result: { base64: string; width: number; height: number } | null
  }
  'clipboard.writeImage': {
    params: { base64: string; mimeType?: string }
    result: { ok: boolean }
  }
  'media.pickImages': {
    params: { multiple: boolean; maxSelectNumber: number }
    result: { canceled: boolean; assets: HarmonyPickedMediaAsset[] }
  }
  'media.takePhoto': {
    params: Record<string, never>
    result: {
      canceled: boolean
      assets: HarmonyPickedMediaAsset[]
      reason?: 'canceled' | 'no-camera' | 'failed'
      errorMessage?: string
    }
  }
  'media.pickDocuments': {
    params: { multiple: boolean; mimeTypes?: string[] }
    result: { canceled: boolean; assets: HarmonyPickedMediaAsset[] }
  }
  'media.saveImageToGallery': {
    params: { base64: string; mimeType?: string; fileName?: string }
    result: { ok: boolean; reason?: 'photos-access-denied' | 'failed' }
  }
  'media.shareFile': {
    params: { base64: string; mimeType: string; fileName: string }
    result: { ok: boolean }
  }
  'media.shareText': {
    params: { title?: string; text?: string; url?: string }
    result: { ok: boolean }
  }
  'media.openDocument': {
    params: { base64: string; mimeType: string; fileName: string }
    result: { ok: boolean }
  }
  'media.streamOpen': {
    params: { fileName: string; mimeType: string; expectedSize?: number }
    result: { streamId: string }
  }
  'media.streamWrite': {
    params: { streamId: string; chunkBase64: string }
    result: { ok: boolean; bytesWritten: number }
  }
  'media.streamCommit': {
    params: { streamId: string; action: HarmonyStreamCommitAction }
    result: { ok: boolean; reason?: string }
  }
  'media.streamAbort': {
    params: { streamId: string }
    result: { ok: boolean }
  }
  'audio.requestPermission': {
    params: Record<string, never>
    result: { granted: boolean; canAskAgain: boolean }
  }
  'audio.initialize': {
    params: { sampleRate: number; channels: number }
    result: { ok: boolean }
  }
  'audio.setRecording': {
    params: { recording: boolean }
    result: { ok: boolean }
  }
  'audio.tearDown': {
    params: Record<string, never>
    result: { ok: boolean }
  }
  'system.openExternalUrl': {
    params: { url: string }
    result: { opened: boolean }
  }
  'system.openAppSettings': {
    params: Record<string, never>
    result: { opened: boolean }
  }
  'system.moveToBackground': {
    params: Record<string, never>
    result: { ok: boolean }
  }
  'system.openLegalDocument': {
    params: { docType: 'privacy' | 'terms' | 'licenses' }
    result: { ok: boolean }
  }
  'network.getState': {
    params: Record<string, never>
    result: HarmonyNetworkState
  }
  'network.getIpAddress': {
    params: Record<string, never>
    result: { ip: string }
  }
  'network.relayResolve': {
    params: { url: string; body: string; timeoutMs?: number; requestId?: string }
    result: {
      status: number
      body: string
      retryAfter: string | null
      contentLength: string | null
    }
  }
  'network.cloudFetch': {
    params: {
      url: string
      method: 'GET' | 'POST'
      headers?: Record<string, string>
      body?: string
      timeoutMs?: number
      requestId?: string
    }
    result: {
      status: number
      body: string
    }
  }
  'network.cancelRequest': {
    params: { requestId: string }
    result: { cancelled: boolean }
  }
  'ws.connect': {
    params: {
      socketId: string
      url: string
      headers?: Record<string, string>
      pingIntervalSec?: number
      pongTimeoutSec?: number
    }
    result: { ok: boolean; error?: string }
  }
  'ws.send': {
    params: { socketId: string; text?: string; binaryBase64?: string }
    result: { ok: boolean }
  }
  'ws.close': {
    params: { socketId: string; code?: number; reason?: string }
    result: { ok: boolean }
  }
  'notification.getPermissions': {
    params: Record<string, never>
    result: { status: 'granted' | 'denied' | 'undetermined'; canAskAgain: boolean }
  }
  'notification.requestPermissions': {
    params: Record<string, never>
    result: { status: 'granted' | 'denied' | 'undetermined'; canAskAgain: boolean }
  }
  'notification.scheduleLocal': {
    params: {
      identifier: string
      title: string
      body: string
      sound?: boolean
      data?: Record<string, unknown>
    }
    result: { identifier: string }
  }
  'notification.dismiss': {
    params: { identifier?: string }
    result: { ok: boolean }
  }
  'notification.setBadgeCount': {
    params: { count: number }
    result: { ok: boolean }
  }
  'notification.getPushToken': {
    params: Record<string, never>
    result: { platform: 'harmony'; token: string } | null
  }
}

export type HarmonyAsyncMethod = keyof HarmonyAsyncMethodMap

export interface HarmonyEventMap {
  safeAreaChange: HarmonySafeAreaInsets
  titleButtonRectChange: HarmonyTitleButtonRect
  windowEnvChange: HarmonyWindowEnv
  pointerDeviceChange: HarmonyPointerDevice
  mouseNav: { direction: 'back' | 'forward' }
  keyboardHeightChange: { height: number }
  colorSchemeChange: { colorScheme: 'light' | 'dark' }
  deepLink: { url: string }
  backPress: Record<string, never>
  appStateChange: { state: 'active' | 'background' | 'inactive' }
  networkChange: HarmonyNetworkState
  audioChunk: { pcm16Base64: string }
  audioInterruption: { type: 'begin' | 'end'; shouldResume?: boolean }
  notificationTap: {
    identifier: string
    title?: string
    body?: string
    data?: Record<string, unknown>
  }
  localeChange: { locales: HarmonyLocaleEntry[] }
  bottomTabPress: { id: string }
  connectionRevival: HarmonyConnectionRevivalPayload
  memoryWarning: HarmonyMemoryWarningPayload
  wsEvent: HarmonyWsEventPayload
}

export interface HarmonyWsEventPayload {
  socketId: string
  type: 'open' | 'message' | 'close' | 'error'
  text?: string
  binaryBase64?: string
  code?: number
  reason?: string
  error?: string
}

export type HarmonyEventName = keyof HarmonyEventMap

export interface HarmonyBottomTabItem {
  id: string
  label: string
  selected: boolean
  badge: number
}

export interface HarmonyBottomTabBarState {
  visible: boolean
  colorScheme: 'light' | 'dark'
  tabs: HarmonyBottomTabItem[]
  fullBleedBottom?: boolean
}

export interface NativeOrcaHarmonyBridge {
  isHarmonyOS(): boolean
  getBridgeVersion(): string
  getInitialStateJson(): string

  // Key-value Preferences storage
  kvGetSync(key: string): string | null
  kvSetSync(key: string, value: string): boolean
  kvRemoveSync(key: string): boolean
  kvGetAllKeysJson(): string

  // Encrypted AssetStore / Preferences secure storage
  secureGetSync(key: string): string | null
  secureSetSync(key: string, value: string): boolean
  secureDeleteSync(key: string): boolean
  isSecureStoreReady(): boolean

  // Haptics, keep-awake, back-gesture coordination
  hapticsTrigger(kind: string): void
  setKeepScreenOn(enabled: boolean): void
  setBackClaimActive(active: boolean): void
  setBottomTabBarJson(stateJson: string): void
  setAppColorScheme(preference: string): void
  hideSplashScreen(): void
  startWindowMoving(): void
  toggleWindowMaximize(): void
  setWindowDragRegionsJson(regionsJson: string): void

  // Sandbox file I/O (base64 encoded payloads)
  fileReadSync(uri: string): string | null
  fileWriteSync(uri: string, base64: string): boolean
  fileStatJson(uri: string): string
  fileListJson(uri: string): string
  fileMkdirSync(uri: string): boolean
  fileDeleteSync(uri: string): boolean
  fileMoveSync(fromUri: string, toUri: string): boolean
  fileCopySync(fromUri: string, toUri: string): boolean

  // Async method dispatcher
  invokeAsync(callId: string, method: string, paramsJson: string): void
}

declare global {
  interface Window {
    OrcaHarmonyBridge?: NativeOrcaHarmonyBridge
    __orcaHarmonyCallback?: (callId: string, ok: boolean, payload: unknown) => void
    __orcaHarmonyEvent?: (eventType: string, payload: unknown) => void
  }
}
