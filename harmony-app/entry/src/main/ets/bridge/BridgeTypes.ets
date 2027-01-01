/**
 * Shared ArkTS data contracts matching web-adapter/src/bridge/harmony-bridge-protocol.ts.
 * All structures use explicit interfaces/classes to satisfy ArkTS strict type checking (API 12+).
 */

export interface SafeAreaInsetsPayload {
  top: number;
  right: number;
  bottom: number;
  left: number;
  nativeBottom?: number;
}

export interface TitleButtonRectPayload {
  right: number;
  top: number;
  width: number;
  height: number;
  decorHidden: boolean;
}

export interface WindowEnvPayload {
  deviceType: string;
  inFreeWindowMode: boolean;
  windowStatus: number;
  decorHidden: boolean;
}

export interface PointerDevicePayload {
  hasPointerDevice: boolean;
  hasMouseOrTouchpad: boolean;
}

export interface DragRegionRectPayload {
  x: number;
  y: number;
  width: number;
  height: number;
}

export interface LocaleEntryPayload {
  languageTag: string;
  languageCode: string;
  regionCode: string | null;
  textDirection: string;
}

export interface NetworkStatePayload {
  isConnected: boolean;
  isInternetReachable: boolean;
  type: string;
  ipAddress: string;
}

export interface InitialStatePayload {
  bridgeVersion: string;
  appVersion: string;
  buildNumber: string;
  deviceModel: string;
  osVersion: string;
  colorScheme: string;
  safeAreaInsets: SafeAreaInsetsPayload;
  keyboardHeight: number;
  locales: LocaleEntryPayload[];
  initialDeepLink: string | null;
  networkState: NetworkStatePayload;
  filesDir: string;
  cacheDir: string;
  nativeBottomInset?: number;
  titleButtonRect?: TitleButtonRectPayload;
  icpFilingNo?: string;
  deviceType?: string;
  inFreeWindowMode?: boolean;
  windowStatus?: number;
  decorHidden?: boolean;
  hasPointerDevice?: boolean;
  hasMouseOrTouchpad?: boolean;
}

export interface LegalDocumentSheetStatePayload {
  visible: boolean;
  docType: string;
}

export interface SandboxMediaEntry {
  path: string;
  mimeType: string;
  name: string;
  size: number;
  createdAt: number;
}

export interface FileStatPayload {
  exists: boolean;
  isDirectory: boolean;
  size: number;
  modificationTime: number | null;
}

export interface FileListItemPayload {
  name: string;
  isDirectory: boolean;
  size: number;
  modificationTime: number | null;
}

export interface PickedMediaAssetPayload {
  uri: string;
  name: string;
  mimeType: string;
  size: number;
  width: number;
  height: number;
  base64: string;
}

export interface PickMediaResultPayload {
  canceled: boolean;
  assets: PickedMediaAssetPayload[];
  reason?: string;
  errorMessage?: string;
}

export interface ScanQrResultPayload {
  canceled: boolean;
  data?: string;
  reason?: string;
  errorMessage?: string;
}

export interface OkPayload {
  ok: boolean;
  reason?: string;
}

export interface TextPayload {
  text: string;
}

export interface HasTextPayload {
  hasText: boolean;
}

export interface HasImagePayload {
  hasImage: boolean;
}

export interface PastePromptStatePayload {
  visible: boolean;
  kind: string;
}

export interface ClipboardImagePayload {
  base64: string;
  width: number;
  height: number;
}

export interface PermissionResultPayload {
  granted: boolean;
  canAskAgain: boolean;
}

export interface NotificationPermissionPayload {
  status: string;
  canAskAgain: boolean;
}

export interface OpenedPayload {
  opened: boolean;
}

export interface IpPayload {
  ip: string;
}

export interface RelayResolveResponsePayload {
  status: number;
  body: string;
  retryAfter: string | null;
  contentLength: string | null;
}

export interface CloudFetchResponsePayload {
  status: number;
  body: string;
}

export interface CancelRequestPayload {
  cancelled: boolean;
}

export interface WsConnectResultPayload {
  ok: boolean;
  error?: string;
}

export interface WsEventPayload {
  socketId: string;
  type: string;
  text?: string;
  binaryBase64?: string;
  code?: number;
  reason?: string;
  error?: string;
}

export interface IdentifierPayload {
  identifier: string;
}

export interface KeyboardHeightPayload {
  height: number;
}

export interface ColorSchemePayload {
  colorScheme: string;
}

export interface DeepLinkPayload {
  url: string;
}

export interface AppStatePayload {
  state: string;
}

export interface AudioChunkPayload {
  pcm16Base64: string;
}

export interface AudioInterruptionPayload {
  type: string;
  shouldResume: boolean;
}

export interface LocaleChangePayload {
  locales: LocaleEntryPayload[];
}

export interface ErrorPayload {
  message: string;
}

export interface BottomTabItemPayload {
  id: string;
  label: string;
  selected: boolean;
  badge: number;
}

export interface BottomTabBarStatePayload {
  visible: boolean;
  colorScheme: string;
  tabs: BottomTabItemPayload[];
  fullBleedBottom?: boolean;
}

export interface BottomTabPressPayload {
  id: string;
}

export interface StreamOpenPayload {
  streamId: string;
}

export interface StreamWritePayload {
  ok: boolean;
  bytesWritten: number;
}

export interface ConnectionRevivalPayload {
  reason: string;
  backgroundDurationMs?: number;
  suspendDelayExpired?: boolean;
  networkType?: string;
  ipAddress?: string;
}

export interface MemoryWarningPayload {
  level: string;
  severity: number;
}

export interface AppResumeSignalPayload {
  seq: number;
  backgroundDurationMs: number;
  suspendDelayExpired: boolean;
}

export interface MemoryWarningSignalPayload {
  seq: number;
  level: string;
  severity: number;
}

export type BridgeEventEmitter = (eventType: string, payloadJson: string) => void;

export interface WsChannelSink {
  emitControl: (payloadJson: string) => void;
  emitBinary: (socketId: string, data: ArrayBuffer) => boolean;
}
