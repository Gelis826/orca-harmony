import { bundleManager, common } from '@kit.AbilityKit';
import { window } from '@kit.ArkUI';
import { webview } from '@kit.ArkWeb';
import { hilog } from '@kit.PerformanceAnalysisKit';
import { AudioBridge } from './AudioBridge';
import {
  AppStatePayload,
  BottomTabPressPayload,
  ColorSchemePayload,
  DeepLinkPayload,
  DragRegionRectPayload,
  ErrorPayload,
  InitialStatePayload,
  KeyboardHeightPayload,
  LegalDocumentSheetStatePayload,
  LocaleChangePayload,
  MemoryWarningPayload,
  NetworkStatePayload,
  OkPayload,
  PointerDevicePayload,
  SafeAreaInsetsPayload,
  SandboxMediaEntry,
  TitleButtonRectPayload,
  WindowEnvPayload,
  WsChannelSink
} from './BridgeTypes';
import { APP_ICP_FILING_NO } from '../constants/AppBrandConfig';
import { normalizeLegalDocumentKind } from '../model/LegalDocuments';
import { MediaBridge } from './MediaBridge';
import { NotificationBridge } from './NotificationBridge';
import { ScanBridge } from './ScanBridge';
import { StorageBridge } from './StorageBridge';
import { SystemBridge } from './SystemBridge';
import { WebSocketBridge } from './WebSocketBridge';

const TAG = 'OrcaHarmonyBridge';
const DOMAIN = 0x0000;
const BRIDGE_VERSION = '1.0.0';
const VIRTUAL_ORIGIN = 'https://orca.harmony.local';
const WS_PORT_INIT_NAME = '__orcaHarmonyWsPort__';
const WS_PORT_READY_ACK = '__orcaHarmonyWsPortReady__';
const FALLBACK_APP_VERSION = '0.0.89.4';
const FALLBACK_BUILD_NUMBER = '8904';
export const STORAGE_KEY_BOTTOM_TAB_BAR = 'orca_bottom_tab_bar_json';
export const STORAGE_KEY_SPLASH_VISIBLE = 'orca_splash_visible';
export const STORAGE_KEY_LEGAL_DOC = 'orca_legal_doc_sheet_json';

interface WriteTextParams {
  text?: string;
}

interface WriteImageParams {
  base64?: string;
}

interface PickImagesParams {
  multiple?: boolean;
  maxSelectNumber?: number;
}

interface PickDocumentsParams {
  multiple?: boolean;
  mimeTypes?: string[];
}

interface ShareTextParams {
  title?: string;
  text?: string;
  url?: string;
}

interface SaveImageParams {
  base64?: string;
  mimeType?: string;
  fileName?: string;
}

interface ShareOrOpenFileParams {
  base64?: string;
  mimeType?: string;
  fileName?: string;
}

interface StreamOpenParams {
  fileName?: string;
  mimeType?: string;
  expectedSize?: number;
}

interface StreamWriteParams {
  streamId?: string;
  chunkBase64?: string;
}

interface StreamCommitParams {
  streamId?: string;
  action?: string;
}

interface StreamAbortParams {
  streamId?: string;
}

interface AudioInitParams {
  sampleRate?: number;
  channels?: number;
}

interface AudioRecordingParams {
  recording?: boolean;
}

interface OpenUrlParams {
  url?: string;
}

interface OpenLegalDocumentParams {
  docType?: string;
}

interface RelayResolveParams {
  url?: string;
  body?: string;
  timeoutMs?: number;
  requestId?: string;
}

interface CloudFetchParams {
  url?: string;
  method?: string;
  headers?: Record<string, string>;
  body?: string;
  timeoutMs?: number;
  requestId?: string;
}

interface CancelRequestParams {
  requestId?: string;
}

interface WsConnectParams {
  socketId?: string;
  url?: string;
  headers?: Record<string, string>;
  pingIntervalSec?: number;
  pongTimeoutSec?: number;
}

interface WsSendParams {
  socketId?: string;
  text?: string;
  binaryBase64?: string;
}

interface WsPortOutboundText {
  socketId?: string;
  text?: string;
}

interface UnpackedWsBinaryFrame {
  socketId: string;
  data: ArrayBuffer;
}

interface WsCloseParams {
  socketId?: string;
  code?: number;
  reason?: string;
}

interface ScheduleNotificationParams {
  identifier?: string;
  title?: string;
  body?: string;
  sound?: boolean;
  data?: Record<string, Object>;
}

interface NotificationTapPayload {
  identifier: string;
  title: string;
  body: string;
  data?: Record<string, Object>;
}

interface DismissNotificationParams {
  identifier?: string;
}

interface BadgeParams {
  count?: number;
}

/**
 * Main JavaScript proxy exposed to ArkWeb as `window.OrcaHarmonyBridge`.
 * Every method listed in `OrcaHarmonyBridge.PROXY_METHODS` is callable directly from the Web SPA.
 */
export class OrcaHarmonyBridge {
  static readonly PROXY_METHODS: Array<string> = [
    'isHarmonyOS',
    'getBridgeVersion',
    'getInitialStateJson',
    'kvGetSync',
    'kvSetSync',
    'kvRemoveSync',
    'kvGetAllKeysJson',
    'secureGetSync',
    'secureSetSync',
    'secureDeleteSync',
    'isSecureStoreReady',
    'hapticsTrigger',
    'setKeepScreenOn',
    'setBackClaimActive',
    'setBottomTabBarJson',
    'setAppColorScheme',
    'hideSplashScreen',
    'startWindowMoving',
    'toggleWindowMaximize',
    'setWindowDragRegionsJson',
    'fileReadSync',
    'fileWriteSync',
    'fileStatJson',
    'fileListJson',
    'fileMkdirSync',
    'fileDeleteSync',
    'fileMoveSync',
    'fileCopySync',
    'invokeAsync'
  ];

  private controller: webview.WebviewController;
  private storageBridge: StorageBridge;
  private scanBridge: ScanBridge;
  private mediaBridge: MediaBridge;
  private audioBridge: AudioBridge;
  private systemBridge: SystemBridge;
  private notificationBridge: NotificationBridge;
  private wsBridge: WebSocketBridge;

  private safeAreaInsets: SafeAreaInsetsPayload = { top: 0, right: 0, bottom: 0, left: 0 };
  private titleButtonRect: TitleButtonRectPayload = {
    right: 0,
    top: 0,
    width: 0,
    height: 0,
    decorHidden: false
  };
  private windowEnv: WindowEnvPayload = {
    deviceType: 'phone',
    inFreeWindowMode: false,
    windowStatus: 0,
    decorHidden: false
  };
  private pointerDevice: PointerDevicePayload = {
    hasPointerDevice: false,
    hasMouseOrTouchpad: false
  };
  private nativeBottomInset: number = 0;
  private keyboardHeight: number = 0;
  private colorScheme: string = 'dark';
  private initialDeepLink: string | null = null;
  private pendingNotificationTapJson: string | null = null;
  private backClaimActive: boolean = false;
  private pageReady: boolean = false;
  private wsNativePort: webview.WebMessagePort | null = null;
  private wsPortReady: boolean = false;
  private appVersion: string = FALLBACK_APP_VERSION;
  private buildNumber: string = FALLBACK_BUILD_NUMBER;

  constructor(context: common.UIAbilityContext, controller: webview.WebviewController) {
    this.controller = controller;
    try {
      const info = bundleManager.getBundleInfoForSelfSync(
        bundleManager.BundleFlag.GET_BUNDLE_INFO_DEFAULT
      );
      if (info.versionName && info.versionName.length > 0) {
        this.appVersion = info.versionName;
      }
      if (info.versionCode > 0) {
        this.buildNumber = String(info.versionCode);
      }
    } catch (err) {
      hilog.warn(DOMAIN, TAG, 'Read bundle version failed: %{public}s', JSON.stringify(err));
    }
    const emitter = (eventType: string, payloadJson: string): void => {
      this.dispatchEventToWeb(eventType, payloadJson);
    };
    this.storageBridge = new StorageBridge(context);
    this.scanBridge = new ScanBridge(context);
    this.mediaBridge = new MediaBridge(context);
    this.mediaBridge.cleanupStaleCacheFiles();
    this.audioBridge = new AudioBridge(context, emitter);
    this.systemBridge = new SystemBridge(context, emitter);
    this.notificationBridge = new NotificationBridge(context);
    const wsSink: WsChannelSink = {
      emitControl: (payloadJson: string): void => {
        this.emitWsControlToWeb(payloadJson);
      },
      emitBinary: (socketId: string, data: ArrayBuffer): boolean => {
        return this.emitWsBinaryToWeb(socketId, data);
      }
    };
    this.wsBridge = new WebSocketBridge(wsSink);
  }

  setMainWindow(win: window.Window | null): void {
    this.systemBridge.setMainWindow(win);
  }

  waitUntilStorageReady(timeoutMs: number = 1500): Promise<void> {
    return this.storageBridge.waitUntilReady(timeoutMs);
  }

  needsHuksStartupWait(): boolean {
    return this.storageBridge.needsHuksStartupWait();
  }

  setPageReady(ready: boolean): void {
    this.pageReady = ready;
    if (ready) {
      this.systemBridge.startNetworkObserver();
      if (this.pendingNotificationTapJson !== null) {
        const queued = this.pendingNotificationTapJson;
        this.pendingNotificationTapJson = null;
        this.dispatchEventToWeb('notificationTap', queued);
      }
    }
  }

  isBackClaimActive(): boolean {
    return this.backClaimActive;
  }

  triggerHaptic(kind: string): void {
    this.systemBridge.triggerHaptic(kind);
  }

  updateSafeAreaInsets(insets: SafeAreaInsetsPayload): void {
    this.safeAreaInsets = insets;
    if (typeof insets.nativeBottom === 'number' && Number.isFinite(insets.nativeBottom)) {
      this.nativeBottomInset = Math.max(0, insets.nativeBottom);
    }
    if (this.pageReady) {
      this.dispatchEventToWeb('safeAreaChange', JSON.stringify(insets));
    }
  }

  updateTitleButtonRect(rect: TitleButtonRectPayload): void {
    this.titleButtonRect = rect;
    if (this.pageReady) {
      this.dispatchEventToWeb('titleButtonRectChange', JSON.stringify(rect));
    }
  }

  updateWindowEnv(env: WindowEnvPayload): void {
    this.windowEnv = env;
    this.systemBridge.updateWindowEnvState(
      env.inFreeWindowMode,
      env.windowStatus,
      env.decorHidden
    );
    if (this.pageReady) {
      this.dispatchEventToWeb('windowEnvChange', JSON.stringify(env));
    }
  }

  noteWindowStatusChanged(timestampMs: number): void {
    this.systemBridge.noteWindowStatusChanged(timestampMs);
  }

  updatePointerDevice(state: PointerDevicePayload): void {
    this.pointerDevice = state;
    if (this.pageReady) {
      this.dispatchEventToWeb('pointerDeviceChange', JSON.stringify(state));
    }
  }

  canStartNativeTouchMove(): boolean {
    return this.systemBridge.canStartNativeTouchMove();
  }

  isPointInDragRegion(xVp: number, yVp: number): boolean {
    return this.systemBridge.isPointInDragRegion(xVp, yVp);
  }

  dispatchMouseNav(direction: 'back' | 'forward'): void {
    if (this.pageReady) {
      this.dispatchEventToWeb('mouseNav', JSON.stringify({ direction: direction }));
    }
  }

  resolveSandboxMedia(token: string): SandboxMediaEntry | null {
    return this.mediaBridge.resolveSandboxMedia(token);
  }

  updateKeyboardHeight(height: number): void {
    this.keyboardHeight = Math.max(0, height);
    if (this.pageReady) {
      const payload: KeyboardHeightPayload = { height: this.keyboardHeight };
      this.dispatchEventToWeb('keyboardHeightChange', JSON.stringify(payload));
    }
  }

  updateColorScheme(scheme: string): void {
    this.colorScheme = scheme === 'light' ? 'light' : 'dark';
    this.systemBridge.recordSystemColorScheme(this.colorScheme);
    if (this.pageReady) {
      const payload: ColorSchemePayload = { colorScheme: this.colorScheme };
      this.dispatchEventToWeb('colorSchemeChange', JSON.stringify(payload));
    }
  }

  deliverLocaleChange(): void {
    if (this.pageReady) {
      const payload: LocaleChangePayload = { locales: this.systemBridge.getLocales() };
      this.dispatchEventToWeb('localeChange', JSON.stringify(payload));
    }
  }

  openExternalUrl(url: string): void {
    this.systemBridge.openExternalUrl(url).catch((err: Object) => {
      hilog.warn(DOMAIN, TAG, 'openExternalUrl failed: %{public}s', JSON.stringify(err));
    });
  }

  resetAfterRenderCrash(): void {
    this.backClaimActive = false;
    this.initialDeepLink = null;
    this.teardownWsMessagePort();
    this.mediaBridge.resolvePasteAuthorization(false);
    this.mediaBridge.cleanupAllWriteStreams();
    this.wsBridge.closeAll();
    this.audioBridge.tearDown().catch(() => {});
    AppStorage.setOrCreate(
      STORAGE_KEY_BOTTOM_TAB_BAR,
      `{"visible":false,"colorScheme":"${this.colorScheme}","tabs":[]}`
    );
  }

  teardownWsMessagePort(): void {
    this.wsPortReady = false;
    if (this.wsNativePort !== null) {
      const oldPort = this.wsNativePort;
      this.wsNativePort = null;
      try {
        oldPort.close();
      } catch {
        // Ignore close errors on torn-down WebMessagePort
      }
    }
  }

  setupWsMessagePort(): void {
    this.teardownWsMessagePort();
    if (!this.isTrustedWebOrigin()) {
      hilog.warn(DOMAIN, TAG, 'Skipped WebMessagePort setup on untrusted origin');
      return;
    }
    try {
      const ports = this.controller.createWebMessagePorts();
      if (!ports || ports.length < 2) {
        return;
      }
      const nativePort = ports[0];
      const webPort = ports[1];
      this.wsNativePort = nativePort;
      nativePort.onMessageEvent((msg: webview.WebMessage) => {
        if (this.wsNativePort !== nativePort) {
          return;
        }
        if (typeof msg === 'string') {
          if (msg === WS_PORT_READY_ACK) {
            this.wsPortReady = true;
            hilog.info(DOMAIN, TAG, 'WebSocket WebMessagePort bidirectional channel ready');
            return;
          }
          if (this.wsPortReady && msg.length > 0) {
            this.handleOutboundWsTextMessage(msg);
          }
          return;
        }
        if (msg instanceof ArrayBuffer && this.wsPortReady) {
          this.handleOutboundWsBinaryMessage(msg);
        }
      });
      this.controller.postMessage(WS_PORT_INIT_NAME, [webPort], VIRTUAL_ORIGIN);
    } catch (err) {
      this.teardownWsMessagePort();
      hilog.warn(DOMAIN, TAG, 'setupWsMessagePort skipped: %{public}s', JSON.stringify(err));
    }
  }

  private unpackWsBinaryFrame(buffer: ArrayBuffer): UnpackedWsBinaryFrame | null {
    if (buffer.byteLength < 2) {
      return null;
    }
    const view = new Uint8Array(buffer);
    const idLen = (view[0] << 8) | view[1];
    const headerLen = 2 + idLen;
    if (idLen <= 0 || idLen > 1024 || headerLen > view.byteLength) {
      return null;
    }
    let socketId = '';
    for (let i = 0; i < idLen; i++) {
      const ch = view[2 + i];
      if (ch > 0x7f) {
        return null;
      }
      socketId += String.fromCharCode(ch);
    }
    const payload =
      headerLen === view.byteLength ? new ArrayBuffer(0) : buffer.slice(headerLen, buffer.byteLength);
    return { socketId: socketId, data: payload };
  }

  private handleOutboundWsTextMessage(rawJson: string): void {
    let parsed: WsPortOutboundText;
    try {
      parsed = JSON.parse(rawJson) as WsPortOutboundText;
    } catch (err) {
      hilog.warn(
        DOMAIN,
        TAG,
        'WebMessagePort outbound text JSON parse failed: %{public}s',
        JSON.stringify(err)
      );
      return;
    }
    if (
      !parsed ||
      typeof parsed.socketId !== 'string' ||
      parsed.socketId.length === 0 ||
      typeof parsed.text !== 'string'
    ) {
      hilog.warn(DOMAIN, TAG, 'WebMessagePort outbound text frame missing socketId/text');
      return;
    }
    const res = this.wsBridge.sendText(parsed.socketId, parsed.text);
    if (!res.ok) {
      if (res.reason === 'not-open') {
        hilog.debug(
          DOMAIN,
          TAG,
          'WebMessagePort outbound text skipped for closed socket %{public}s',
          parsed.socketId
        );
      } else {
        hilog.warn(
          DOMAIN,
          TAG,
          'WebMessagePort outbound text rejected for %{public}s: %{public}s',
          parsed.socketId,
          res.reason ?? 'unknown'
        );
      }
    }
  }

  private handleOutboundWsBinaryMessage(rawFrame: ArrayBuffer): void {
    const unpacked = this.unpackWsBinaryFrame(rawFrame);
    if (unpacked === null) {
      hilog.warn(
        DOMAIN,
        TAG,
        'WebMessagePort outbound binary frame malformed (%{public}d bytes)',
        rawFrame.byteLength
      );
      return;
    }
    const res = this.wsBridge.sendBinary(unpacked.socketId, unpacked.data);
    if (!res.ok) {
      if (res.reason === 'not-open') {
        hilog.debug(
          DOMAIN,
          TAG,
          'WebMessagePort outbound binary skipped for closed socket %{public}s',
          unpacked.socketId
        );
      } else {
        hilog.warn(
          DOMAIN,
          TAG,
          'WebMessagePort outbound binary rejected for %{public}s: %{public}s',
          unpacked.socketId,
          res.reason ?? 'unknown'
        );
      }
    }
  }

  private packWsBinaryFrame(socketId: string, data: ArrayBuffer): ArrayBuffer | null {
    const idLen = socketId.length;
    if (idLen <= 0 || idLen > 1024) {
      return null;
    }
    for (let i = 0; i < idLen; i++) {
      if (socketId.charCodeAt(i) > 0x7f) {
        return null;
      }
    }
    const payloadBytes = new Uint8Array(data);
    const framed = new Uint8Array(2 + idLen + payloadBytes.byteLength);
    framed[0] = (idLen >> 8) & 0xff;
    framed[1] = idLen & 0xff;
    for (let i = 0; i < idLen; i++) {
      framed[2 + i] = socketId.charCodeAt(i) & 0x7f;
    }
    if (payloadBytes.byteLength > 0) {
      framed.set(payloadBytes, 2 + idLen);
    }
    return framed.buffer;
  }

  private emitWsControlToWeb(payloadJson: string): void {
    if (this.wsPortReady && this.wsNativePort !== null) {
      try {
        this.wsNativePort.postMessageEvent(payloadJson);
        return;
      } catch (err) {
        hilog.warn(
          DOMAIN,
          TAG,
          'WebMessagePort control post failed, falling back to runJavaScript: %{public}s',
          JSON.stringify(err)
        );
        this.teardownWsMessagePort();
      }
    }
    this.dispatchEventToWeb('wsEvent', payloadJson);
  }

  private emitWsBinaryToWeb(socketId: string, data: ArrayBuffer): boolean {
    if (!this.wsPortReady || this.wsNativePort === null) {
      return false;
    }
    const framed = this.packWsBinaryFrame(socketId, data);
    if (framed === null) {
      return false;
    }
    try {
      this.wsNativePort.postMessageEvent(framed);
      return true;
    } catch (err) {
      hilog.warn(
        DOMAIN,
        TAG,
        'WebMessagePort binary post failed, falling back to base64: %{public}s',
        JSON.stringify(err)
      );
      this.teardownWsMessagePort();
      return false;
    }
  }

  private isTrustedWebOrigin(): boolean {
    try {
      const currentUrl = this.controller.getUrl();
      if (!currentUrl || currentUrl.length === 0) {
        return !this.pageReady;
      }
      return (
        currentUrl === VIRTUAL_ORIGIN ||
        currentUrl.startsWith(`${VIRTUAL_ORIGIN}/`) ||
        currentUrl.startsWith(`${VIRTUAL_ORIGIN}?`) ||
        currentUrl.startsWith(`${VIRTUAL_ORIGIN}#`)
      );
    } catch {
      return !this.pageReady;
    }
  }

  deliverDeepLink(url: string): void {
    if (!url || url.length === 0) {
      return;
    }
    this.initialDeepLink = url;
    if (this.pageReady) {
      const payload: DeepLinkPayload = { url: url };
      this.dispatchEventToWeb('deepLink', JSON.stringify(payload));
    }
  }

  deliverNotificationTap(payloadJson: string): void {
    if (!payloadJson || payloadJson.length === 0) {
      return;
    }
    if (this.pageReady) {
      this.dispatchEventToWeb('notificationTap', payloadJson);
    } else {
      this.pendingNotificationTapJson = payloadJson;
    }
  }

  deliverAppState(state: string): void {
    if (state === 'background') {
      this.storageBridge.flushPendingWrites();
      this.audioBridge.stopRecordingOnBackground();
      this.systemBridge.setNetworkSceneActive(false);
      this.systemBridge.setNetworkLowPowerMode(true);
    } else if (state === 'active') {
      this.storageBridge.retryHuksEnvelopeInitIfNeeded();
      this.systemBridge.setNetworkLowPowerMode(false);
      this.systemBridge.setNetworkSceneActive(true);
    }
    if (this.pageReady) {
      const payload: AppStatePayload = { state: state };
      this.dispatchEventToWeb('appStateChange', JSON.stringify(payload));
    }
  }

  deliverAppResume(backgroundDurationMs: number, suspendDelayExpired: boolean): void {
    if (!this.pageReady) {
      return;
    }
    this.systemBridge.refreshNetworkStateOnResume();
    this.systemBridge.emitConnectionRevival(
      'app-resume',
      backgroundDurationMs,
      suspendDelayExpired
    );
  }

  deliverMemoryWarning(level: string, severity: number): void {
    this.mediaBridge.evictStaleMediaOnMemoryPressure(level === 'critical');
    if (this.pageReady) {
      const payload: MemoryWarningPayload = {
        level: level,
        severity: severity
      };
      this.dispatchEventToWeb('memoryWarning', JSON.stringify(payload));
    }
  }

  dispatchBackPress(): void {
    if (this.pageReady) {
      this.dispatchEventToWeb('backPress', '{}');
    }
  }

  dispatchBottomTabPress(tabId: string): void {
    this.systemBridge.triggerHaptic('selection');
    if (this.pageReady) {
      const payload: BottomTabPressPayload = { id: tabId };
      this.dispatchEventToWeb('bottomTabPress', JSON.stringify(payload));
    }
  }

  dispose(): void {
    this.pageReady = false;
    this.teardownWsMessagePort();
    this.mediaBridge.resolvePasteAuthorization(false);
    this.mediaBridge.cleanupAllWriteStreams();
    this.mediaBridge.cleanupAllSandboxMedia();
    this.storageBridge.flushPendingWrites();
    this.wsBridge.closeAll();
    this.systemBridge.dispose();
    this.audioBridge.tearDown().catch(() => {});
  }

  resolvePasteAuthorization(authorized: boolean): void {
    this.mediaBridge.resolvePasteAuthorization(authorized);
  }

  // ---- Synchronous JavaScriptProxy Methods ----

  isHarmonyOS(): boolean {
    return true;
  }

  getBridgeVersion(): string {
    return BRIDGE_VERSION;
  }

  getInitialStateJson(): string {
    if (!this.isTrustedWebOrigin()) {
      hilog.error(DOMAIN, TAG, 'Blocked getInitialStateJson from untrusted origin');
      return '{}';
    }
    const consumedDeepLink = this.initialDeepLink;
    this.initialDeepLink = null;
    const initialNet: NetworkStatePayload = this.systemBridge.getInitialNetworkStateSync();
    const state: InitialStatePayload = {
      bridgeVersion: BRIDGE_VERSION,
      appVersion: this.appVersion,
      buildNumber: this.buildNumber,
      deviceModel: this.systemBridge.getDeviceModel(),
      osVersion: this.systemBridge.getOsVersion(),
      colorScheme: this.colorScheme,
      safeAreaInsets: this.safeAreaInsets,
      keyboardHeight: this.keyboardHeight,
      locales: this.systemBridge.getLocales(),
      initialDeepLink: consumedDeepLink,
      networkState: initialNet,
      filesDir: this.storageBridge.getFilesDirUri(),
      cacheDir: this.storageBridge.getCacheDirUri(),
      nativeBottomInset: this.nativeBottomInset,
      titleButtonRect: this.titleButtonRect,
      icpFilingNo: APP_ICP_FILING_NO,
      deviceType: this.windowEnv.deviceType,
      inFreeWindowMode: this.windowEnv.inFreeWindowMode,
      windowStatus: this.windowEnv.windowStatus,
      decorHidden: this.windowEnv.decorHidden,
      hasPointerDevice: this.pointerDevice.hasPointerDevice,
      hasMouseOrTouchpad: this.pointerDevice.hasMouseOrTouchpad
    };
    return JSON.stringify(state);
  }

  kvGetSync(key: string): string | null {
    if (!this.isTrustedWebOrigin()) {
      return null;
    }
    return this.storageBridge.kvGetSync(key);
  }

  kvSetSync(key: string, value: string): boolean {
    if (!this.isTrustedWebOrigin()) {
      return false;
    }
    return this.storageBridge.kvSetSync(key, value);
  }

  kvRemoveSync(key: string): boolean {
    if (!this.isTrustedWebOrigin()) {
      return false;
    }
    return this.storageBridge.kvRemoveSync(key);
  }

  kvGetAllKeysJson(): string {
    if (!this.isTrustedWebOrigin()) {
      return '[]';
    }
    return this.storageBridge.kvGetAllKeysJson();
  }

  secureGetSync(key: string): string | null {
    if (!this.isTrustedWebOrigin()) {
      return null;
    }
    return this.storageBridge.secureGetSync(key);
  }

  secureSetSync(key: string, value: string): boolean {
    if (!this.isTrustedWebOrigin()) {
      return false;
    }
    return this.storageBridge.secureSetSync(key, value);
  }

  secureDeleteSync(key: string): boolean {
    if (!this.isTrustedWebOrigin()) {
      return false;
    }
    return this.storageBridge.secureDeleteSync(key);
  }

  isSecureStoreReady(): boolean {
    if (!this.isTrustedWebOrigin()) {
      return false;
    }
    return this.storageBridge.isSecureStoreReady();
  }

  hapticsTrigger(kind: string): void {
    if (!this.isTrustedWebOrigin()) {
      return;
    }
    this.systemBridge.triggerHaptic(kind);
  }

  setKeepScreenOn(enabled: boolean): void {
    if (!this.isTrustedWebOrigin()) {
      return;
    }
    this.systemBridge.setKeepScreenOn(enabled);
  }

  setBackClaimActive(active: boolean): void {
    if (!this.isTrustedWebOrigin()) {
      return;
    }
    this.backClaimActive = active;
  }

  setBottomTabBarJson(stateJson: string): void {
    if (!this.isTrustedWebOrigin()) {
      return;
    }
    if (!stateJson || stateJson.length === 0) {
      return;
    }
    AppStorage.setOrCreate(STORAGE_KEY_BOTTOM_TAB_BAR, stateJson);
  }

  setAppColorScheme(preference: string): void {
    if (!this.isTrustedWebOrigin()) {
      return;
    }
    const resolved = this.systemBridge.setAppColorScheme(preference);
    this.colorScheme = resolved;
  }

  hideSplashScreen(): void {
    if (!this.isTrustedWebOrigin()) {
      return;
    }
    AppStorage.setOrCreate(STORAGE_KEY_SPLASH_VISIBLE, false);
  }

  startWindowMoving(): void {
    if (!this.isTrustedWebOrigin()) {
      return;
    }
    this.systemBridge.startWindowMoving();
  }

  toggleWindowMaximize(): void {
    if (!this.isTrustedWebOrigin()) {
      return;
    }
    this.systemBridge.toggleWindowMaximize();
  }

  setWindowDragRegionsJson(regionsJson: string): void {
    if (!this.isTrustedWebOrigin()) {
      return;
    }
    const next: Array<DragRegionRectPayload> = [];
    if (regionsJson && regionsJson.length > 0 && regionsJson.length <= 16384) {
      try {
        const parsed = JSON.parse(regionsJson) as Array<DragRegionRectPayload>;
        if (Array.isArray(parsed)) {
          const limit = Math.min(parsed.length, 32);
          for (let i = 0; i < limit; i++) {
            const item = parsed[i];
            if (
              item &&
              typeof item.x === 'number' &&
              typeof item.y === 'number' &&
              typeof item.width === 'number' &&
              typeof item.height === 'number' &&
              Number.isFinite(item.x) &&
              Number.isFinite(item.y) &&
              Number.isFinite(item.width) &&
              Number.isFinite(item.height) &&
              item.width > 0 &&
              item.height > 0
            ) {
              next.push({
                x: item.x,
                y: item.y,
                width: item.width,
                height: item.height
              });
            }
          }
        }
      } catch {
        // Ignore malformed drag regions JSON
      }
    }
    this.systemBridge.setWindowDragRegions(next);
  }

  fileReadSync(uri: string): string | null {
    if (!this.isTrustedWebOrigin()) {
      return null;
    }
    return this.storageBridge.fileReadSync(uri);
  }

  fileWriteSync(uri: string, base64: string): boolean {
    if (!this.isTrustedWebOrigin()) {
      return false;
    }
    return this.storageBridge.fileWriteSync(uri, base64);
  }

  fileStatJson(uri: string): string {
    if (!this.isTrustedWebOrigin()) {
      return '{"exists":false,"isDirectory":false,"size":0,"modificationTime":null}';
    }
    return this.storageBridge.fileStatJson(uri);
  }

  fileListJson(uri: string): string {
    if (!this.isTrustedWebOrigin()) {
      return '[]';
    }
    return this.storageBridge.fileListJson(uri);
  }

  fileMkdirSync(uri: string): boolean {
    if (!this.isTrustedWebOrigin()) {
      return false;
    }
    return this.storageBridge.fileMkdirSync(uri);
  }

  fileDeleteSync(uri: string): boolean {
    if (!this.isTrustedWebOrigin()) {
      return false;
    }
    return this.storageBridge.fileDeleteSync(uri);
  }

  fileMoveSync(fromUri: string, toUri: string): boolean {
    if (!this.isTrustedWebOrigin()) {
      return false;
    }
    return this.storageBridge.fileMoveSync(fromUri, toUri);
  }

  fileCopySync(fromUri: string, toUri: string): boolean {
    if (!this.isTrustedWebOrigin()) {
      return false;
    }
    return this.storageBridge.fileCopySync(fromUri, toUri);
  }

  // ---- Asynchronous Method Dispatcher ----

  invokeAsync(callId: string, method: string, paramsJson: string): void {
    if (!this.isTrustedWebOrigin()) {
      hilog.error(DOMAIN, TAG, 'Blocked invokeAsync(%{public}s) from untrusted origin', method);
      const errorPayload: ErrorPayload = { message: 'Untrusted WebView origin' };
      this.resolveWebCallback(callId, false, JSON.stringify(errorPayload));
      return;
    }
    this.executeAsync(method, paramsJson)
      .then((resultJson: string) => {
        this.resolveWebCallback(callId, true, resultJson);
      })
      .catch((err: Object) => {
        const msg = err instanceof Error ? err.message : JSON.stringify(err);
        const errorPayload: ErrorPayload = { message: msg };
        this.resolveWebCallback(callId, false, JSON.stringify(errorPayload));
      });
  }

  private async executeAsync(method: string, paramsJson: string): Promise<string> {
    if (method === 'scan.qrCode') {
      return JSON.stringify(await this.scanBridge.scanQrCode());
    }
    if (method === 'clipboard.readText') {
      return JSON.stringify(await this.mediaBridge.readClipboardText());
    }
    if (method === 'clipboard.writeText') {
      const p = JSON.parse(paramsJson || '{}') as WriteTextParams;
      return JSON.stringify(await this.mediaBridge.writeClipboardText(p.text ?? ''));
    }
    if (method === 'clipboard.hasText') {
      return JSON.stringify(await this.mediaBridge.hasClipboardText());
    }
    if (method === 'clipboard.hasImage') {
      return JSON.stringify(await this.mediaBridge.hasClipboardImage());
    }
    if (method === 'clipboard.readImage') {
      return JSON.stringify(await this.mediaBridge.readClipboardImage());
    }
    if (method === 'clipboard.writeImage') {
      const p = JSON.parse(paramsJson || '{}') as WriteImageParams;
      return JSON.stringify(await this.mediaBridge.writeClipboardImage(p.base64 ?? ''));
    }
    if (method === 'media.pickImages') {
      const p = JSON.parse(paramsJson || '{}') as PickImagesParams;
      return JSON.stringify(
        await this.mediaBridge.pickImages(Boolean(p.multiple), p.maxSelectNumber ?? 1)
      );
    }
    if (method === 'media.takePhoto') {
      return JSON.stringify(await this.mediaBridge.takePhoto());
    }
    if (method === 'media.pickDocuments') {
      const p = JSON.parse(paramsJson || '{}') as PickDocumentsParams;
      return JSON.stringify(await this.mediaBridge.pickDocuments(Boolean(p.multiple), p.mimeTypes));
    }
    if (method === 'media.saveImageToGallery') {
      const p = JSON.parse(paramsJson || '{}') as SaveImageParams;
      return JSON.stringify(
        await this.mediaBridge.saveImageToGallery(
          p.base64 ?? '',
          p.mimeType ?? 'image/png',
          p.fileName ?? ''
        )
      );
    }
    if (method === 'media.shareFile') {
      const p = JSON.parse(paramsJson || '{}') as ShareOrOpenFileParams;
      return JSON.stringify(
        await this.mediaBridge.shareFile(
          p.base64 ?? '',
          p.mimeType ?? 'application/octet-stream',
          p.fileName ?? 'file'
        )
      );
    }
    if (method === 'media.shareText') {
      const p = JSON.parse(paramsJson || '{}') as ShareTextParams;
      return JSON.stringify(
        await this.mediaBridge.shareText(p.title ?? '', p.text ?? '', p.url ?? '')
      );
    }
    if (method === 'media.openDocument') {
      const p = JSON.parse(paramsJson || '{}') as ShareOrOpenFileParams;
      return JSON.stringify(
        await this.mediaBridge.openDocument(
          p.base64 ?? '',
          p.mimeType ?? 'application/octet-stream',
          p.fileName ?? 'document'
        )
      );
    }
    if (method === 'media.streamOpen') {
      const p = JSON.parse(paramsJson || '{}') as StreamOpenParams;
      return JSON.stringify(
        this.mediaBridge.streamOpen(
          p.fileName ?? 'document',
          p.mimeType ?? 'application/octet-stream',
          p.expectedSize
        )
      );
    }
    if (method === 'media.streamWrite') {
      const p = JSON.parse(paramsJson || '{}') as StreamWriteParams;
      return JSON.stringify(
        this.mediaBridge.streamWrite(p.streamId ?? '', p.chunkBase64 ?? '')
      );
    }
    if (method === 'media.streamCommit') {
      const p = JSON.parse(paramsJson || '{}') as StreamCommitParams;
      return JSON.stringify(
        await this.mediaBridge.streamCommit(p.streamId ?? '', p.action ?? '')
      );
    }
    if (method === 'media.streamAbort') {
      const p = JSON.parse(paramsJson || '{}') as StreamAbortParams;
      return JSON.stringify(this.mediaBridge.streamAbort(p.streamId ?? ''));
    }
    if (method === 'audio.requestPermission') {
      return JSON.stringify(await this.audioBridge.requestPermission());
    }
    if (method === 'audio.initialize') {
      const p = JSON.parse(paramsJson || '{}') as AudioInitParams;
      return JSON.stringify(
        await this.audioBridge.initialize(p.sampleRate ?? 16000, p.channels ?? 1)
      );
    }
    if (method === 'audio.setRecording') {
      const p = JSON.parse(paramsJson || '{}') as AudioRecordingParams;
      return JSON.stringify(await this.audioBridge.setRecording(Boolean(p.recording)));
    }
    if (method === 'audio.tearDown') {
      return JSON.stringify(await this.audioBridge.tearDown());
    }
    if (method === 'system.openExternalUrl') {
      const p = JSON.parse(paramsJson || '{}') as OpenUrlParams;
      return JSON.stringify(await this.systemBridge.openExternalUrl(p.url ?? ''));
    }
    if (method === 'system.openAppSettings') {
      return JSON.stringify(await this.systemBridge.openAppSettings());
    }
    if (method === 'system.moveToBackground') {
      return JSON.stringify(await this.systemBridge.moveToBackground());
    }
    if (method === 'system.openLegalDocument') {
      const p = JSON.parse(paramsJson || '{}') as OpenLegalDocumentParams;
      const docType = normalizeLegalDocumentKind(p.docType ?? 'privacy');
      const payload: LegalDocumentSheetStatePayload = {
        visible: true,
        docType: docType
      };
      AppStorage.setOrCreate(STORAGE_KEY_LEGAL_DOC, JSON.stringify(payload));
      const res: OkPayload = { ok: true };
      return JSON.stringify(res);
    }
    if (method === 'network.getState') {
      return JSON.stringify(await this.systemBridge.getNetworkState());
    }
    if (method === 'network.getIpAddress') {
      return JSON.stringify(await this.systemBridge.getIpAddress());
    }
    if (method === 'network.relayResolve') {
      const p = JSON.parse(paramsJson || '{}') as RelayResolveParams;
      return JSON.stringify(
        await this.systemBridge.relayResolve(p.url ?? '', p.body ?? '', p.timeoutMs, p.requestId)
      );
    }
    if (method === 'network.cloudFetch') {
      const p = JSON.parse(paramsJson || '{}') as CloudFetchParams;
      return JSON.stringify(
        await this.systemBridge.cloudFetch(
          p.url ?? '',
          p.method ?? 'GET',
          p.headers,
          p.body,
          p.timeoutMs,
          p.requestId
        )
      );
    }
    if (method === 'network.cancelRequest') {
      const p = JSON.parse(paramsJson || '{}') as CancelRequestParams;
      return JSON.stringify(this.systemBridge.cancelNetworkRequest(p.requestId ?? ''));
    }
    if (method === 'ws.connect') {
      const p = JSON.parse(paramsJson || '{}') as WsConnectParams;
      return JSON.stringify(
        await this.wsBridge.connect(
          p.socketId ?? '',
          p.url ?? '',
          p.headers,
          p.pingIntervalSec,
          p.pongTimeoutSec
        )
      );
    }
    if (method === 'ws.send') {
      const p = JSON.parse(paramsJson || '{}') as WsSendParams;
      return JSON.stringify(this.wsBridge.send(p.socketId ?? '', p.text, p.binaryBase64));
    }
    if (method === 'ws.close') {
      const p = JSON.parse(paramsJson || '{}') as WsCloseParams;
      return JSON.stringify(this.wsBridge.close(p.socketId ?? '', p.code, p.reason));
    }
    if (method === 'notification.getPermissions') {
      return JSON.stringify(await this.notificationBridge.getPermissions());
    }
    if (method === 'notification.requestPermissions') {
      return JSON.stringify(await this.notificationBridge.requestPermissions());
    }
    if (method === 'notification.scheduleLocal') {
      const p = JSON.parse(paramsJson || '{}') as ScheduleNotificationParams;
      const identifier = p.identifier ?? `orca_${Date.now()}`;
      const title = p.title ?? '';
      const body = p.body ?? '';
      const tapPayload: NotificationTapPayload = {
        identifier: identifier,
        title: title,
        body: body,
        data: p.data
      };
      return JSON.stringify(
        await this.notificationBridge.scheduleLocal(
          identifier,
          title,
          body,
          JSON.stringify(tapPayload),
          p.sound !== false
        )
      );
    }
    if (method === 'notification.dismiss') {
      const p = JSON.parse(paramsJson || '{}') as DismissNotificationParams;
      return JSON.stringify(await this.notificationBridge.dismiss(p.identifier));
    }
    if (method === 'notification.setBadgeCount') {
      const p = JSON.parse(paramsJson || '{}') as BadgeParams;
      return JSON.stringify(await this.notificationBridge.setBadgeCount(p.count ?? 0));
    }
    if (method === 'notification.getPushToken') {
      return JSON.stringify(await this.notificationBridge.getPushToken());
    }
    throw new Error(`Unsupported OrcaHarmonyBridge method: ${method}`);
  }

  private formatJsPayloadExpr(payloadJson: string): string {
    if (!payloadJson || payloadJson.length === 0) {
      return 'undefined';
    }
    const first = payloadJson.charCodeAt(0);
    // Valid JSON objects, arrays, strings, booleans, null, or numbers can be passed directly as
    // JS literals after escaping U+2028/U+2029, avoiding double JSON.stringify + JSON.parse.
    const looksLikeJsonLiteral =
      first === 123 /* { */ ||
      first === 91 /* [ */ ||
      first === 34 /* " */ ||
      payloadJson === 'true' ||
      payloadJson === 'false' ||
      payloadJson === 'null' ||
      ((first >= 48 && first <= 57) || first === 45 /* - */);
    if (!looksLikeJsonLiteral) {
      return JSON.stringify(payloadJson);
    }
    let sanitized = payloadJson;
    if (sanitized.indexOf('\u2028') >= 0) {
      sanitized = sanitized.replace(/\u2028/g, '\\u2028');
    }
    if (sanitized.indexOf('\u2029') >= 0) {
      sanitized = sanitized.replace(/\u2029/g, '\\u2029');
    }
    return sanitized;
  }

  private resolveWebCallback(callId: string, ok: boolean, payloadJson: string): void {
    const payloadExpr = this.formatJsPayloadExpr(payloadJson);
    const script =
      `window.__orcaHarmonyCallback && window.__orcaHarmonyCallback(${JSON.stringify(callId)}, ${ok ? 'true' : 'false'}, ${payloadExpr});`;
    try {
      this.controller.runJavaScript(script).catch((err: Object) => {
        hilog.warn(DOMAIN, TAG, 'runJavaScript callback failed: %{public}s', JSON.stringify(err));
      });
    } catch (err) {
      hilog.warn(DOMAIN, TAG, 'runJavaScript callback throw: %{public}s', JSON.stringify(err));
    }
  }

  private dispatchEventToWeb(eventType: string, payloadJson: string): void {
    const payloadExpr = this.formatJsPayloadExpr(payloadJson);
    const script =
      `window.__orcaHarmonyEvent && window.__orcaHarmonyEvent(${JSON.stringify(eventType)}, ${payloadExpr});`;
    try {
      this.controller.runJavaScript(script).catch((err: Object) => {
        hilog.warn(DOMAIN, TAG, 'runJavaScript event failed: %{public}s', JSON.stringify(err));
      });
    } catch (err) {
      hilog.warn(DOMAIN, TAG, 'runJavaScript event throw: %{public}s', JSON.stringify(err));
    }
  }
}
