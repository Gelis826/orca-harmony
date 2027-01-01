import { common } from '@kit.AbilityKit';
import { preferences } from '@kit.ArkData';
import { util } from '@kit.ArkTS';
import { KeyboardAvoidMode, window } from '@kit.ArkUI';
import { webview } from '@kit.ArkWeb';
import { deviceInfo } from '@kit.BasicServicesKit';
import { fileIo } from '@kit.CoreFileKit';
import { hilog } from '@kit.PerformanceAnalysisKit';
import {
  AppResumeSignalPayload,
  BottomTabBarStatePayload,
  LegalDocumentSheetStatePayload,
  MemoryWarningSignalPayload,
  PastePromptStatePayload,
  PointerDevicePayload,
  SafeAreaInsetsPayload,
  TitleButtonRectPayload,
  WindowEnvPayload
} from '../bridge/BridgeTypes';
import { STORAGE_KEY_PASTE_PROMPT } from '../bridge/MediaBridge';
import {
  OrcaHarmonyBridge,
  STORAGE_KEY_BOTTOM_TAB_BAR,
  STORAGE_KEY_LEGAL_DOC,
  STORAGE_KEY_SPLASH_VISIBLE
} from '../bridge/OrcaHarmonyBridge';
import { ImmersiveTabBar } from '../components/ImmersiveTabBar';
import { LegalDocumentSheet } from '../components/LegalDocumentSheet';
import { PastePromptSheet } from '../components/PastePromptSheet';
import { PrivacyConsentDialog } from '../components/PrivacyConsentDialog';
import { getLegalDocument, LegalDocumentKind, normalizeLegalDocumentKind } from '../model/LegalDocuments';
import {
  STORAGE_KEY_APP_STATE,
  STORAGE_KEY_COLOR_SCHEME,
  STORAGE_KEY_DEEP_LINK,
  STORAGE_KEY_FONT_SIZE_SCALE,
  STORAGE_KEY_KEYBOARD_HEIGHT,
  STORAGE_KEY_LOCALE_TAG,
  STORAGE_KEY_MAIN_WINDOW,
  STORAGE_KEY_MEMORY_WARNING,
  STORAGE_KEY_NOTIFICATION_TAP,
  STORAGE_KEY_POINTER_DEVICE,
  STORAGE_KEY_RESUME_SIGNAL,
  STORAGE_KEY_SAFE_AREA,
  STORAGE_KEY_TITLE_BUTTON_RECT,
  STORAGE_KEY_WINDOW_ENV,
  STORAGE_KEY_WINDOW_STATUS_CHANGE_AT
} from '../entryability/EntryAbility';

const TAG = 'OrcaIndexPage';
const DOMAIN = 0x0000;
const VIRTUAL_ORIGIN = 'https://orca.harmony.local';
const RAWFILE_WEB_PREFIX = 'web/';
const ENTRY_JS_PATH = 'assets/entry.js';
const SANDBOX_MEDIA_PREFIX = '__sandbox-media/';
const ORCEA_ICON_PATH = '__orcea-icon.png';
const CHAT_VISUAL_FRAME_PATH = 'chat-visual-frame';
const CHAT_VISUAL_FRAME_CSP =
  "sandbox allow-scripts; default-src 'none'; script-src 'unsafe-inline' data: blob:; style-src 'unsafe-inline' data: blob:; font-src data: blob:; img-src data: blob:; connect-src 'none'; frame-src 'none'; child-src 'none'; worker-src 'none'; object-src 'none'; media-src 'none'; manifest-src 'none'; form-action 'none'; base-uri about:";
const CONSENT_PREF_NAME = 'orca_harmony_consent';
const CONSENT_KEY_V1 = 'privacy_consent_v1';
const BLANKLESS_MIN_SIMILARITY = 0.33;
const MAX_RENDER_RECOVERIES_PER_MINUTE = 3;
const RENDER_HANG_CONFIRM_DELAY_MS = 6000;
const SPLASH_SAFETY_TIMEOUT_MS = 3500;
const IDLE_PRECOMPILE_DELAY_MS = 1800;
const IDLE_PRECOMPILE_STEP_MS = 250;
const IDLE_PRECOMPILE_MAX_COUNT = 4;
const WARM_RAWFILE_CACHE_MAX_BYTES = 5 * 1024 * 1024;

interface WebManifestAssetMeta {
  path?: string;
  bytes?: number;
}

interface WebManifestMeta {
  builtAt?: string;
  entryStaticPaths?: string[];
  idlePrecompilePaths?: string[];
  assets?: WebManifestAssetMeta[];
}

function mimeTypeForPath(filePath: string): string {
  const lower = filePath.toLowerCase();
  if (lower.endsWith('.html')) {
    return 'text/html';
  }
  if (lower.endsWith('.js') || lower.endsWith('.mjs')) {
    return 'application/javascript';
  }
  if (lower.endsWith('.css')) {
    return 'text/css';
  }
  if (lower.endsWith('.json')) {
    return 'application/json';
  }
  if (lower.endsWith('.svg')) {
    return 'image/svg+xml';
  }
  if (lower.endsWith('.png')) {
    return 'image/png';
  }
  if (lower.endsWith('.jpg') || lower.endsWith('.jpeg')) {
    return 'image/jpeg';
  }
  if (lower.endsWith('.webp')) {
    return 'image/webp';
  }
  if (lower.endsWith('.gif')) {
    return 'image/gif';
  }
  if (lower.endsWith('.woff2')) {
    return 'font/woff2';
  }
  if (lower.endsWith('.ttf')) {
    return 'font/ttf';
  }
  if (lower.endsWith('.otf')) {
    return 'font/otf';
  }
  return 'application/octet-stream';
}

function isUtf8TextMime(mimeType: string): boolean {
  return (
    mimeType.startsWith('text/') ||
    mimeType === 'application/javascript' ||
    mimeType === 'application/json' ||
    mimeType === 'image/svg+xml'
  );
}

@Entry
@Component
struct Index {
  private webController: webview.WebviewController = new webview.WebviewController();
  private bridge: OrcaHarmonyBridge | null = null;
  private abilityContext: common.UIAbilityContext | null = null;
  private bundleEtag: string = 'orca-v1';
  private precompilePaths: Array<string> = [ENTRY_JS_PATH];
  private idlePrecompilePaths: Array<string> = [];
  private idlePrecompiledDone: Set<string> = new Set<string>();
  private idlePrecompileTimer: number = -1;
  private idlePrecompileRunId: number = 0;
  private bootRawfileCache: Map<string, Uint8Array> = new Map<string, Uint8Array>();
  private warmRawfileCache: Map<string, Uint8Array> = new Map<string, Uint8Array>();
  private warmRawfileCacheBytes: number = 0;
  private lastBottomTabBarJson: string = '';
  private blanklessKey: string = '';
  private blanklessShouldStart: boolean = false;
  private renderRecoveryTimestamps: Array<number> = [];
  private renderHangTimer: number = -1;
  private renderNotRespondingActive: boolean = false;
  private pendingHangTermination: boolean = false;
  private splashSafetyTimer: number = -1;
  private dragTouchPending: boolean = false;
  private dragTouchStartX: number = 0;
  private dragTouchStartY: number = 0;
  private dragTouchStartedMoving: boolean = false;

  @StorageProp(STORAGE_KEY_SAFE_AREA) @Watch('onSafeAreaChanged') safeAreaJson: string =
    '{"top":0,"right":0,"bottom":0,"left":0}';
  @StorageProp(STORAGE_KEY_TITLE_BUTTON_RECT) @Watch('onTitleButtonRectChanged') titleButtonRectJson: string =
    '{"right":0,"top":0,"width":0,"height":0,"decorHidden":false}';
  @StorageProp(STORAGE_KEY_WINDOW_ENV) @Watch('onWindowEnvChanged') windowEnvJson: string =
    '{"deviceType":"phone","inFreeWindowMode":false,"windowStatus":0,"decorHidden":false}';
  @StorageProp(STORAGE_KEY_POINTER_DEVICE) @Watch('onPointerDeviceChanged') pointerDeviceJson: string =
    '{"hasPointerDevice":false,"hasMouseOrTouchpad":false}';
  @StorageProp(STORAGE_KEY_WINDOW_STATUS_CHANGE_AT) @Watch('onWindowStatusChangeAtUpdated') windowStatusChangeAt: number = 0;
  @StorageProp(STORAGE_KEY_KEYBOARD_HEIGHT) @Watch('onKeyboardChanged') keyboardHeight: number = 0;
  @StorageProp(STORAGE_KEY_COLOR_SCHEME) @Watch('onColorSchemeChanged') colorScheme: string = 'dark';
  @StorageProp(STORAGE_KEY_DEEP_LINK) @Watch('onDeepLinkChanged') deepLink: string = '';
  @StorageProp(STORAGE_KEY_NOTIFICATION_TAP) @Watch('onNotificationTapChanged') notificationTapJson: string = '';
  @StorageProp(STORAGE_KEY_APP_STATE) @Watch('onAppStateChanged') appState: string = 'active';
  @StorageProp(STORAGE_KEY_RESUME_SIGNAL) @Watch('onResumeSignalChanged') resumeSignalJson: string = '';
  @StorageProp(STORAGE_KEY_MEMORY_WARNING) @Watch('onMemoryWarningChanged') memoryWarningJson: string = '';
  @StorageProp(STORAGE_KEY_LOCALE_TAG) @Watch('onLocaleChanged') localeTag: string = '';
  @StorageProp(STORAGE_KEY_BOTTOM_TAB_BAR) @Watch('onBottomTabBarChanged') bottomTabBarJson: string =
    '{"visible":false,"colorScheme":"dark","tabs":[]}';
  @StorageProp(STORAGE_KEY_PASTE_PROMPT) @Watch('onPastePromptChanged') pastePromptJson: string =
    '{"visible":false,"kind":"text"}';
  @StorageProp(STORAGE_KEY_LEGAL_DOC) @Watch('onLegalDocChanged') legalDocJson: string =
    '{"visible":false,"docType":"privacy"}';
  @StorageProp(STORAGE_KEY_SPLASH_VISIBLE) @Watch('onSplashVisibleChanged') splashVisible: boolean = true;
  @StorageProp(STORAGE_KEY_FONT_SIZE_SCALE) fontSizeScale: number = 1.0;
  @State safeTopVp: number = 0;
  @State safeBottomVp: number = 0;
  @State titleButtonRect: TitleButtonRectPayload = {
    right: 0,
    top: 0,
    width: 0,
    height: 0,
    decorHidden: false
  };
  @State nativeTabBar: BottomTabBarStatePayload = {
    visible: false,
    colorScheme: 'dark',
    tabs: [],
    fullBleedBottom: false
  };
  @State pastePrompt: PastePromptStatePayload = {
    visible: false,
    kind: 'text'
  };
  @State legalDocVisible: boolean = false;
  @State legalDocKind: LegalDocumentKind = 'privacy';
  @State pastePromptVisible: boolean = false;
  @State windowWidthVp: number = 0;
  @State privacyAccepted: boolean = false;
  @State storageReady: boolean = false;
  @State renderRecoveryFailed: boolean = false;
  @State renderFailureTitle: string = '页面渲染异常已暂停';
  @State renderFailureMessage: string = '渲染进程连续重启多次，请点击下方按钮重新加载 Orcea。';

  private clearSplashSafetyTimer(): void {
    if (this.splashSafetyTimer !== -1) {
      clearTimeout(this.splashSafetyTimer);
      this.splashSafetyTimer = -1;
    }
  }

  private onSplashVisibleChanged(): void {
    if (!this.splashVisible) {
      this.clearSplashSafetyTimer();
    }
  }

  private startSplashSafetyTimer(): void {
    this.clearSplashSafetyTimer();
    this.splashSafetyTimer = setTimeout(() => {
      this.splashSafetyTimer = -1;
      AppStorage.setOrCreate(STORAGE_KEY_SPLASH_VISIBLE, false);
    }, SPLASH_SAFETY_TIMEOUT_MS);
  }

  aboutToAppear(): void {
    const ctx = this.getUIContext().getHostContext() as common.UIAbilityContext;
    this.abilityContext = ctx;
    this.loadBundleManifestMeta(ctx);
    this.privacyAccepted = this.readPrivacyConsent(ctx);
    AppStorage.setOrCreate(STORAGE_KEY_SPLASH_VISIBLE, true);
    if (this.privacyAccepted) {
      this.startSplashSafetyTimer();
    }
    const bridge = new OrcaHarmonyBridge(ctx, this.webController);
    const mainWin = AppStorage.get<window.Window>(STORAGE_KEY_MAIN_WINDOW) ?? null;
    bridge.setMainWindow(mainWin);
    this.bridge = bridge;
    // Mount ArkWeb immediately on normal launches (AssetStore DEK ready or fresh install).
    // Only wait for async HUKS unwrap when encrypted fallback entries exist without a cached DEK.
    if (!bridge.needsHuksStartupWait()) {
      this.storageReady = true;
    } else {
      bridge.waitUntilStorageReady(1500).then(() => {
        this.storageReady = true;
      }).catch(() => {
        this.storageReady = true;
      });
    }

    this.onTitleButtonRectChanged();
    this.measureSafeAreaFromWindow(mainWin);
    try {
      this.getUIContext().setKeyboardAvoidMode(KeyboardAvoidMode.NONE);
    } catch (err) {
      hilog.warn(DOMAIN, TAG, 'setKeyboardAvoidMode(NONE) failed: %{public}s', JSON.stringify(err));
    }
    this.onSafeAreaChanged();
    this.onTitleButtonRectChanged();
    this.onWindowEnvChanged();
    this.onPointerDeviceChanged();
    this.onKeyboardChanged();
    this.onColorSchemeChanged();
    this.onBottomTabBarChanged();
    this.onPastePromptChanged();
    if (this.deepLink && this.deepLink.length > 0) {
      bridge.deliverDeepLink(this.deepLink);
      AppStorage.setOrCreate(STORAGE_KEY_DEEP_LINK, '');
    }
    if (this.notificationTapJson && this.notificationTapJson.length > 0) {
      bridge.deliverNotificationTap(this.notificationTapJson);
      AppStorage.setOrCreate(STORAGE_KEY_NOTIFICATION_TAP, '');
    }
  }

  aboutToDisappear(): void {
    this.clearRenderHangTimer();
    this.cancelIdlePrecompileTimer();
    this.bootRawfileCache.clear();
    this.clearWarmRawfileCache();
    if (this.splashSafetyTimer !== -1) {
      clearTimeout(this.splashSafetyTimer);
      this.splashSafetyTimer = -1;
    }
    this.bridge?.dispose();
    this.bridge = null;
  }

  private cancelIdlePrecompileTimer(): void {
    this.idlePrecompileRunId += 1;
    if (this.idlePrecompileTimer !== -1) {
      clearTimeout(this.idlePrecompileTimer);
      this.idlePrecompileTimer = -1;
    }
  }

  private clearWarmRawfileCache(): void {
    this.warmRawfileCache.clear();
    this.warmRawfileCacheBytes = 0;
  }

  private putWarmRawfileCache(scriptPath: string, bytes: Uint8Array): void {
    if (bytes.byteLength <= 0 || bytes.byteLength > WARM_RAWFILE_CACHE_MAX_BYTES) {
      return;
    }
    const existing = this.warmRawfileCache.get(scriptPath);
    if (existing !== undefined) {
      this.warmRawfileCacheBytes = Math.max(0, this.warmRawfileCacheBytes - existing.byteLength);
      this.warmRawfileCache.delete(scriptPath);
    }
    while (
      this.warmRawfileCache.size > 0 &&
      this.warmRawfileCacheBytes + bytes.byteLength > WARM_RAWFILE_CACHE_MAX_BYTES
    ) {
      const oldestKey = this.warmRawfileCache.keys().next().value as string | undefined;
      if (!oldestKey) {
        break;
      }
      const oldest = this.warmRawfileCache.get(oldestKey);
      this.warmRawfileCache.delete(oldestKey);
      if (oldest !== undefined) {
        this.warmRawfileCacheBytes = Math.max(0, this.warmRawfileCacheBytes - oldest.byteLength);
      }
    }
    this.warmRawfileCache.set(scriptPath, bytes);
    this.warmRawfileCacheBytes += bytes.byteLength;
  }

  private getWarmRawfileCache(scriptPath: string): Uint8Array | undefined {
    const cached = this.warmRawfileCache.get(scriptPath);
    if (cached !== undefined) {
      // Refresh LRU recency while retaining the buffer until evicted by size cap or memory warning.
      this.warmRawfileCache.delete(scriptPath);
      this.warmRawfileCache.set(scriptPath, cached);
    }
    return cached;
  }

  private loadBundleManifestMeta(ctx: common.UIAbilityContext): void {
    this.bundleEtag = '"orca-v1"';
    this.precompilePaths = [ENTRY_JS_PATH];
    this.idlePrecompilePaths = [];
    this.idlePrecompiledDone.clear();
    try {
      const bytes = ctx.resourceManager.getRawFileContentSync(`${RAWFILE_WEB_PREFIX}harmony-web-manifest.json`);
      const text = util.TextDecoder.create('utf-8').decodeToString(bytes);
      const parsed = JSON.parse(text) as WebManifestMeta;
      if (parsed && typeof parsed.builtAt === 'string' && parsed.builtAt.length > 0) {
        this.bundleEtag = `"${parsed.builtAt}"`;
      }
      if (parsed && Array.isArray(parsed.entryStaticPaths) && parsed.entryStaticPaths.length > 0) {
        const nextPaths: Array<string> = [];
        for (let i = 0; i < parsed.entryStaticPaths.length && nextPaths.length < 4; i++) {
          const item = parsed.entryStaticPaths[i];
          if (typeof item === 'string' && item.startsWith('assets/') && item.endsWith('.js')) {
            nextPaths.push(item);
          }
        }
        if (nextPaths.length > 0) {
          this.precompilePaths = nextPaths;
        }
      }
      const nextIdle: Array<string> = [];
      if (parsed && Array.isArray(parsed.idlePrecompilePaths) && parsed.idlePrecompilePaths.length > 0) {
        for (let i = 0; i < parsed.idlePrecompilePaths.length && nextIdle.length < IDLE_PRECOMPILE_MAX_COUNT; i++) {
          const item = parsed.idlePrecompilePaths[i];
          if (
            typeof item === 'string' &&
            item.startsWith('assets/') &&
            item.endsWith('.js') &&
            !this.precompilePaths.includes(item) &&
            !nextIdle.includes(item)
          ) {
            nextIdle.push(item);
          }
        }
      } else if (parsed && Array.isArray(parsed.assets) && parsed.assets.length > 0) {
        const candidates: Array<WebManifestAssetMeta> = [];
        for (let i = 0; i < parsed.assets.length; i++) {
          const asset = parsed.assets[i];
          const p = asset ? asset.path : undefined;
          if (
            typeof p === 'string' &&
            p.startsWith('assets/chunk-') &&
            p.endsWith('.js') &&
            !this.precompilePaths.includes(p)
          ) {
            candidates.push(asset);
          }
        }
        candidates.sort((a: WebManifestAssetMeta, b: WebManifestAssetMeta) => (b.bytes ?? 0) - (a.bytes ?? 0));
        for (let i = 0; i < candidates.length && nextIdle.length < IDLE_PRECOMPILE_MAX_COUNT; i++) {
          const p = candidates[i].path;
          if (typeof p === 'string' && !nextIdle.includes(p)) {
            nextIdle.push(p);
          }
        }
      }
      this.idlePrecompilePaths = nextIdle;
    } catch {
      // Fall back to default ETag and entry.js when manifest cannot be read
    }
  }

  private scheduleIdleScriptPrecompile(): void {
    this.cancelIdlePrecompileTimer();
    if (!this.abilityContext || this.idlePrecompilePaths.length === 0) {
      return;
    }
    let hasPending = false;
    for (let i = 0; i < this.idlePrecompilePaths.length; i++) {
      if (!this.idlePrecompiledDone.has(this.idlePrecompilePaths[i])) {
        hasPending = true;
        break;
      }
    }
    if (!hasPending) {
      return;
    }
    const runId = this.idlePrecompileRunId;
    this.idlePrecompileTimer = setTimeout(() => {
      this.idlePrecompileTimer = -1;
      this.runNextIdlePrecompile(runId, 0);
    }, IDLE_PRECOMPILE_DELAY_MS);
  }

  private runNextIdlePrecompile(runId: number, startIndex: number): void {
    if (runId !== this.idlePrecompileRunId || !this.abilityContext || this.appState !== 'active') {
      return;
    }
    let nextIndex = startIndex;
    while (
      nextIndex < this.idlePrecompilePaths.length &&
      this.idlePrecompiledDone.has(this.idlePrecompilePaths[nextIndex])
    ) {
      nextIndex += 1;
    }
    if (nextIndex >= this.idlePrecompilePaths.length) {
      hilog.info(
        DOMAIN,
        TAG,
        'Idle JS precompile completed (%{public}d core lazy chunks)',
        this.idlePrecompiledDone.size
      );
      return;
    }
    const scriptPath = this.idlePrecompilePaths[nextIndex];
    const cacheOptions: webview.CacheOptions = {
      responseHeaders: [
        {
          headerKey: 'E-Tag',
          headerValue: this.bundleEtag
        }
      ]
    };
    this.abilityContext.resourceManager
      .getRawFileContent(`${RAWFILE_WEB_PREFIX}${scriptPath}`)
      .then((scriptBytes: Uint8Array) => {
        if (runId !== this.idlePrecompileRunId) {
          return;
        }
        this.putWarmRawfileCache(scriptPath, scriptBytes);
        return this.webController
          .precompileJavaScript(`${VIRTUAL_ORIGIN}/${scriptPath}`, scriptBytes, cacheOptions)
          .then((code: number) => {
            this.idlePrecompiledDone.add(scriptPath);
            hilog.info(
              DOMAIN,
              TAG,
              'Idle JS precompile %{public}s (%{public}d B) result=%{public}d',
              scriptPath,
              scriptBytes.byteLength,
              code
            );
          })
          .catch((err: Object) => {
            this.idlePrecompiledDone.add(scriptPath);
            hilog.warn(
              DOMAIN,
              TAG,
              'Idle JS precompile %{public}s skipped: %{public}s',
              scriptPath,
              JSON.stringify(err)
            );
          });
      })
      .catch((err: Object) => {
        hilog.warn(
          DOMAIN,
          TAG,
          'Idle JS precompile async read failed for %{public}s: %{public}s',
          scriptPath,
          JSON.stringify(err)
        );
      })
      .finally(() => {
        if (runId === this.idlePrecompileRunId && nextIndex + 1 < this.idlePrecompilePaths.length) {
          this.idlePrecompileTimer = setTimeout(() => {
            this.idlePrecompileTimer = -1;
            this.runNextIdlePrecompile(runId, nextIndex + 1);
          }, IDLE_PRECOMPILE_STEP_MS);
        } else if (runId === this.idlePrecompileRunId) {
          hilog.info(
            DOMAIN,
            TAG,
            'Idle JS precompile completed (%{public}d core lazy chunks)',
            this.idlePrecompiledDone.size
          );
        }
      });
  }

  private precompileBootScript(): void {
    if (!this.abilityContext) {
      return;
    }
    const cacheOptions: webview.CacheOptions = {
      responseHeaders: [
        {
          headerKey: 'E-Tag',
          headerValue: this.bundleEtag
        }
      ]
    };
    for (let i = 0; i < this.precompilePaths.length; i++) {
      const scriptPath = this.precompilePaths[i];
      if (scriptPath === ENTRY_JS_PATH) {
        try {
          const scriptBytes = this.abilityContext.resourceManager.getRawFileContentSync(
            `${RAWFILE_WEB_PREFIX}${scriptPath}`
          );
          // Share entry.js bytes with the immediately following onInterceptRequest cold-start read.
          this.bootRawfileCache.set(scriptPath, scriptBytes);
          this.webController
            .precompileJavaScript(`${VIRTUAL_ORIGIN}/${scriptPath}`, scriptBytes, cacheOptions)
            .then((code: number) => {
              hilog.info(DOMAIN, TAG, 'Boot JS precompile %{public}s result=%{public}d', scriptPath, code);
            })
            .catch((err: Object) => {
              hilog.warn(DOMAIN, TAG, 'Boot JS precompile %{public}s skipped: %{public}s', scriptPath, JSON.stringify(err));
            });
        } catch (err) {
          hilog.warn(DOMAIN, TAG, 'Boot JS precompile read failed for %{public}s: %{public}s', scriptPath, JSON.stringify(err));
        }
        continue;
      }
      // Read large static chunks asynchronously so onControllerAttached never blocks the UI thread.
      this.abilityContext.resourceManager
        .getRawFileContent(`${RAWFILE_WEB_PREFIX}${scriptPath}`)
        .then((scriptBytes: Uint8Array) => {
          this.putWarmRawfileCache(scriptPath, scriptBytes);
          return this.webController
            .precompileJavaScript(`${VIRTUAL_ORIGIN}/${scriptPath}`, scriptBytes, cacheOptions)
            .then((code: number) => {
              hilog.info(DOMAIN, TAG, 'Boot JS precompile %{public}s result=%{public}d', scriptPath, code);
            });
        })
        .catch((err: Object) => {
          hilog.warn(DOMAIN, TAG, 'Boot JS async precompile %{public}s skipped: %{public}s', scriptPath, JSON.stringify(err));
        });
    }
  }

  private prepareBlanklessLoading(): void {
    this.blanklessKey = `orca_home_${this.colorScheme}`;
    this.blanklessShouldStart = false;
    try {
      const info = this.webController.getBlanklessInfoWithKey(this.blanklessKey);
      if (
        info.errCode === webview.WebBlanklessErrorCode.SUCCESS &&
        info.similarity >= BLANKLESS_MIN_SIMILARITY
      ) {
        this.blanklessShouldStart = true;
      }
    } catch {
      // Unsupported on tablet or older runtimes (error 801); skip silently
      this.blanklessShouldStart = false;
    }
  }

  private clearRenderHangTimer(): void {
    if (this.renderHangTimer !== -1) {
      clearTimeout(this.renderHangTimer);
      this.renderHangTimer = -1;
    }
  }

  private handleRenderProcessNotResponding(reasonCode: number): void {
    hilog.warn(
      DOMAIN,
      TAG,
      'ArkWeb render process not responding (reason=%{public}d)',
      reasonCode
    );
    this.renderNotRespondingActive = true;
    if (this.renderHangTimer !== -1) {
      return;
    }
    this.renderHangTimer = setTimeout(() => {
      this.renderHangTimer = -1;
      if (!this.renderNotRespondingActive) {
        return;
      }
      this.handleRenderHangConfirmed(reasonCode);
    }, RENDER_HANG_CONFIRM_DELAY_MS);
  }

  private handleRenderProcessResponding(): void {
    if (this.renderNotRespondingActive || this.renderHangTimer !== -1) {
      hilog.info(DOMAIN, TAG, 'ArkWeb render process recovered and is responding again');
    }
    this.renderNotRespondingActive = false;
    this.clearRenderHangTimer();
  }

  private handleRenderHangConfirmed(reasonCode: number): void {
    hilog.error(
      DOMAIN,
      TAG,
      'ArkWeb render process hung past %{public}dms (reason=%{public}d); attempting recovery',
      RENDER_HANG_CONFIRM_DELAY_MS,
      reasonCode
    );
    this.renderNotRespondingActive = false;
    this.cancelIdlePrecompileTimer();
    this.bridge?.setPageReady(false);
    this.bridge?.resetAfterRenderCrash();
    const now = Date.now();
    this.renderRecoveryTimestamps = this.renderRecoveryTimestamps.filter(
      (ts: number) => now - ts < 60000
    );
    if (this.renderRecoveryTimestamps.length >= MAX_RENDER_RECOVERIES_PER_MINUTE) {
      hilog.error(DOMAIN, TAG, 'Skipping auto-recovery after repeated render hangs');
      this.renderFailureTitle = '页面长时间无响应';
      this.renderFailureMessage = '渲染进程持续无响应，请点击下方按钮重新加载 Orcea。';
      this.renderRecoveryFailed = true;
      return;
    }
    this.renderRecoveryTimestamps.push(now);
    try {
      this.pendingHangTermination = true;
      const terminated = this.webController.terminateRenderProcess();
      if (terminated) {
        return;
      }
      this.pendingHangTermination = false;
    } catch (termErr) {
      this.pendingHangTermination = false;
      hilog.warn(DOMAIN, TAG, 'terminateRenderProcess skipped: %{public}s', JSON.stringify(termErr));
    }
    try {
      this.webController.refresh();
    } catch (err) {
      hilog.error(DOMAIN, TAG, 'ArkWeb refresh after hang failed: %{public}s', JSON.stringify(err));
      this.renderFailureTitle = '页面长时间无响应';
      this.renderFailureMessage = '渲染进程持续无响应，请点击下方按钮重新加载 Orcea。';
      this.renderRecoveryFailed = true;
    }
  }

  private handleRenderExited(reasonCode: number): void {
    this.clearRenderHangTimer();
    this.cancelIdlePrecompileTimer();
    this.renderNotRespondingActive = false;
    hilog.error(DOMAIN, TAG, 'ArkWeb render process exited (reason=%{public}d)', reasonCode);
    this.bridge?.setPageReady(false);
    this.bridge?.resetAfterRenderCrash();
    if (this.pendingHangTermination) {
      this.pendingHangTermination = false;
      try {
        this.webController.refresh();
      } catch (err) {
        hilog.error(DOMAIN, TAG, 'ArkWeb refresh after hang termination failed: %{public}s', JSON.stringify(err));
        this.renderFailureTitle = '页面长时间无响应';
        this.renderFailureMessage = '渲染进程持续无响应，请点击下方按钮重新加载 Orcea。';
        this.renderRecoveryFailed = true;
      }
      return;
    }
    const now = Date.now();
    this.renderRecoveryTimestamps = this.renderRecoveryTimestamps.filter(
      (ts: number) => now - ts < 60000
    );
    if (this.renderRecoveryTimestamps.length >= MAX_RENDER_RECOVERIES_PER_MINUTE) {
      hilog.error(DOMAIN, TAG, 'Skipping auto-reload after repeated render process crashes');
      this.renderFailureTitle = '页面渲染异常已暂停';
      this.renderFailureMessage = '渲染进程连续重启多次，请点击下方按钮重新加载 Orcea。';
      this.renderRecoveryFailed = true;
      return;
    }
    this.renderRecoveryTimestamps.push(now);
    try {
      this.webController.refresh();
    } catch (err) {
      hilog.error(DOMAIN, TAG, 'ArkWeb refresh recovery failed: %{public}s', JSON.stringify(err));
      this.renderFailureTitle = '页面渲染异常已暂停';
      this.renderFailureMessage = '渲染进程连续重启多次，请点击下方按钮重新加载 Orcea。';
      this.renderRecoveryFailed = true;
    }
  }

  private retryAfterRenderCrash(): void {
    this.clearRenderHangTimer();
    this.renderNotRespondingActive = false;
    this.pendingHangTermination = false;
    this.renderRecoveryTimestamps = [];
    this.renderRecoveryFailed = false;
    this.bridge?.resetAfterRenderCrash();
    try {
      this.webController.loadUrl(`${VIRTUAL_ORIGIN}/`);
    } catch (err) {
      hilog.error(DOMAIN, TAG, 'Manual ArkWeb reload failed: %{public}s', JSON.stringify(err));
    }
  }

  private handleLoadIntercept(event: OnLoadInterceptEvent): boolean {
    if (!event || !event.data) {
      return false;
    }
    if (!event.data.isMainFrame()) {
      return false;
    }
    const requestUrl = event.data.getRequestUrl();
    if (
      !requestUrl ||
      requestUrl === 'about:blank' ||
      requestUrl === VIRTUAL_ORIGIN ||
      requestUrl.startsWith(`${VIRTUAL_ORIGIN}/`)
    ) {
      return false;
    }
    hilog.warn(
      DOMAIN,
      TAG,
      'Blocked external main-frame navigation from ArkWeb and routed externally: %{public}s',
      requestUrl
    );
    this.bridge?.openExternalUrl(requestUrl);
    return true;
  }

  private readPrivacyConsent(ctx: common.UIAbilityContext): boolean {
    try {
      const pref = preferences.getPreferencesSync(ctx, { name: CONSENT_PREF_NAME });
      return pref.getSync(CONSENT_KEY_V1, '') === 'accepted';
    } catch {
      return false;
    }
  }

  private acceptPrivacyConsent(): void {
    if (this.abilityContext) {
      try {
        const pref = preferences.getPreferencesSync(this.abilityContext, { name: CONSENT_PREF_NAME });
        pref.putSync(CONSENT_KEY_V1, 'accepted');
        pref.flush().catch(() => {});
      } catch (err) {
        hilog.warn(DOMAIN, TAG, 'Save privacy consent failed: %{public}s', JSON.stringify(err));
      }
    }
    this.bridge?.triggerHaptic('lightImpact');
    this.privacyAccepted = true;
    AppStorage.setOrCreate(STORAGE_KEY_SPLASH_VISIBLE, true);
    this.startSplashSafetyTimer();
  }

  private declinePrivacyConsent(): void {
    if (this.abilityContext) {
      this.abilityContext.terminateSelf().catch(() => {});
    }
  }

  private measureSafeAreaFromWindow(win: window.Window | null): void {
    if (!win || !this.bridge) {
      return;
    }
    try {
      const uiContext = this.getUIContext();
      const sysArea = win.getWindowAvoidArea(window.AvoidAreaType.TYPE_SYSTEM);
      const navArea = win.getWindowAvoidArea(window.AvoidAreaType.TYPE_NAVIGATION_INDICATOR);
      const cutoutArea = win.getWindowAvoidArea(window.AvoidAreaType.TYPE_CUTOUT);

      const topPx = Math.max(sysArea.topRect.height, cutoutArea.topRect.height);
      const bottomPx = Math.max(sysArea.bottomRect.height, navArea.bottomRect.height);
      const leftPx = Math.max(sysArea.leftRect.width, cutoutArea.leftRect.width);
      const rightPx = Math.max(sysArea.rightRect.width, cutoutArea.rightRect.width);

      let isFloating = false;
      try {
        isFloating = win.getWindowStatus() === window.WindowStatusType.FLOATING;
      } catch {
        isFloating = false;
      }

      const insets: SafeAreaInsetsPayload = {
        top: isFloating || this.titleButtonRect.decorHidden ? 0 : Math.round(uiContext.px2vp(topPx)),
        right: Math.round(uiContext.px2vp(rightPx)),
        bottom: Math.round(uiContext.px2vp(bottomPx)),
        left: Math.round(uiContext.px2vp(leftPx))
      };
      this.safeTopVp = insets.top;
      this.safeBottomVp = insets.bottom;
      AppStorage.setOrCreate(STORAGE_KEY_SAFE_AREA, JSON.stringify(insets));
      this.bridge.updateSafeAreaInsets({
        top: 0,
        right: insets.right,
        bottom: 0,
        left: insets.left,
        nativeBottom: insets.bottom
      });
      if (this.keyboardHeight > 0) {
        this.bridge.updateKeyboardHeight(this.effectiveWebKeyboardHeightVp());
      }
    } catch (err) {
      hilog.warn(DOMAIN, TAG, 'measureSafeAreaFromWindow failed: %{public}s', JSON.stringify(err));
    }
  }

  onSafeAreaChanged(): void {
    if (!this.bridge) {
      return;
    }
    try {
      const parsed = JSON.parse(this.safeAreaJson) as SafeAreaInsetsPayload;
      this.safeTopVp = this.titleButtonRect.decorHidden ? 0 : parsed.top;
      this.safeBottomVp = parsed.bottom;
      this.bridge.updateSafeAreaInsets({
        top: 0,
        right: parsed.right,
        bottom: 0,
        left: parsed.left,
        nativeBottom: parsed.bottom
      });
      if (this.keyboardHeight > 0) {
        this.bridge.updateKeyboardHeight(this.effectiveWebKeyboardHeightVp());
      }
    } catch {
      // Ignore malformed JSON
    }
  }

  onTitleButtonRectChanged(): void {
    try {
      const parsed = JSON.parse(this.titleButtonRectJson) as TitleButtonRectPayload;
      if (parsed) {
        const next: TitleButtonRectPayload = {
          right: typeof parsed.right === 'number' && Number.isFinite(parsed.right) ? Math.max(0, parsed.right) : 0,
          top: typeof parsed.top === 'number' && Number.isFinite(parsed.top) ? Math.max(0, parsed.top) : 0,
          width: typeof parsed.width === 'number' && Number.isFinite(parsed.width) ? Math.max(0, parsed.width) : 0,
          height: typeof parsed.height === 'number' && Number.isFinite(parsed.height) ? Math.max(0, parsed.height) : 0,
          decorHidden: Boolean(parsed.decorHidden)
        };
        this.titleButtonRect = next;
        if (next.decorHidden && this.safeTopVp !== 0) {
          this.safeTopVp = 0;
        }
        this.bridge?.updateTitleButtonRect(next);
      }
    } catch {
      // Ignore malformed titleButtonRect JSON
    }
  }

  onWindowEnvChanged(): void {
    try {
      const parsed = JSON.parse(this.windowEnvJson) as WindowEnvPayload;
      if (parsed) {
        this.bridge?.updateWindowEnv({
          deviceType: typeof parsed.deviceType === 'string' ? parsed.deviceType : (deviceInfo.deviceType || 'phone'),
          inFreeWindowMode: Boolean(parsed.inFreeWindowMode),
          windowStatus: typeof parsed.windowStatus === 'number' && Number.isFinite(parsed.windowStatus) ? parsed.windowStatus : 0,
          decorHidden: Boolean(parsed.decorHidden)
        });
      }
    } catch {
      // Ignore malformed windowEnv JSON
    }
  }

  onPointerDeviceChanged(): void {
    try {
      const parsed = JSON.parse(this.pointerDeviceJson) as PointerDevicePayload;
      if (parsed) {
        this.bridge?.updatePointerDevice({
          hasPointerDevice: Boolean(parsed.hasPointerDevice),
          hasMouseOrTouchpad: Boolean(parsed.hasMouseOrTouchpad)
        });
      }
    } catch {
      // Ignore malformed pointerDevice JSON
    }
  }

  onWindowStatusChangeAtUpdated(): void {
    if (this.windowStatusChangeAt > 0) {
      this.bridge?.noteWindowStatusChanged(this.windowStatusChangeAt);
    }
  }

  private handleWebTouchForWindowDrag(event: TouchEvent): void {
    if (!this.bridge || !this.bridge.canStartNativeTouchMove()) {
      this.dragTouchPending = false;
      this.dragTouchStartedMoving = false;
      return;
    }
    if (event.source !== SourceType.Mouse) {
      this.dragTouchPending = false;
      this.dragTouchStartedMoving = false;
      return;
    }
    const touches = event.touches;
    if (!touches || touches.length !== 1) {
      this.dragTouchPending = false;
      this.dragTouchStartedMoving = false;
      return;
    }
    const pt = touches[0];
    if (event.type === TouchType.Down) {
      this.dragTouchStartedMoving = false;
      if (this.bridge.isPointInDragRegion(pt.x, pt.y)) {
        this.dragTouchPending = true;
        this.dragTouchStartX = pt.x;
        this.dragTouchStartY = pt.y;
      } else {
        this.dragTouchPending = false;
      }
      return;
    }
    if (event.type === TouchType.Move) {
      if (!this.dragTouchPending || this.dragTouchStartedMoving) {
        return;
      }
      const dx = pt.x - this.dragTouchStartX;
      const dy = pt.y - this.dragTouchStartY;
      // Lightweight movement threshold prevents tapping the top bar in MAXIMIZE from restoring the window.
      if (dx * dx + dy * dy >= 25) {
        this.dragTouchStartedMoving = true;
        this.dragTouchPending = false;
        this.bridge.startWindowMoving();
      }
      return;
    }
    if (event.type === TouchType.Up || event.type === TouchType.Cancel) {
      this.dragTouchPending = false;
      this.dragTouchStartedMoving = false;
    }
  }

  private handleWebMouseSideButtons(event: MouseEvent): void {
    if (!this.bridge || event.action !== MouseAction.Release) {
      return;
    }
    if (event.button === MouseButton.Back) {
      this.bridge.dispatchMouseNav('back');
    } else if (event.button === MouseButton.Forward) {
      this.bridge.dispatchMouseNav('forward');
    }
  }

  private currentWebBottomPaddingVp(): number {
    return this.nativeTabBar.visible || this.nativeTabBar.fullBleedBottom ? 0 : this.safeBottomVp;
  }

  private effectiveWebKeyboardHeightVp(): number {
    return this.keyboardHeight > 0
      ? Math.max(0, this.keyboardHeight - this.currentWebBottomPaddingVp())
      : 0;
  }

  onKeyboardChanged(): void {
    this.bridge?.updateKeyboardHeight(this.effectiveWebKeyboardHeightVp());
  }

  onColorSchemeChanged(): void {
    this.bridge?.updateColorScheme(this.colorScheme);
  }

  onDeepLinkChanged(): void {
    if (this.deepLink && this.deepLink.length > 0) {
      this.bridge?.deliverDeepLink(this.deepLink);
      AppStorage.setOrCreate(STORAGE_KEY_DEEP_LINK, '');
    }
  }

  onNotificationTapChanged(): void {
    if (this.notificationTapJson && this.notificationTapJson.length > 0) {
      this.bridge?.deliverNotificationTap(this.notificationTapJson);
      AppStorage.setOrCreate(STORAGE_KEY_NOTIFICATION_TAP, '');
    }
  }

  onAppStateChanged(): void {
    this.bridge?.deliverAppState(this.appState);
  }

  onResumeSignalChanged(): void {
    if (!this.resumeSignalJson || this.resumeSignalJson.length === 0) {
      return;
    }
    try {
      const parsed = JSON.parse(this.resumeSignalJson) as AppResumeSignalPayload;
      if (parsed && typeof parsed.backgroundDurationMs === 'number') {
        this.bridge?.deliverAppResume(
          parsed.backgroundDurationMs,
          Boolean(parsed.suspendDelayExpired)
        );
      }
    } catch {
      // Ignore malformed resume signal JSON
    }
  }

  onMemoryWarningChanged(): void {
    this.clearWarmRawfileCache();
    if (!this.memoryWarningJson || this.memoryWarningJson.length === 0) {
      return;
    }
    try {
      const parsed = JSON.parse(this.memoryWarningJson) as MemoryWarningSignalPayload;
      if (parsed && typeof parsed.level === 'string' && typeof parsed.severity === 'number') {
        this.bridge?.deliverMemoryWarning(parsed.level, parsed.severity);
      }
    } catch {
      // Ignore malformed memory warning JSON
    }
  }

  onLocaleChanged(): void {
    this.bridge?.deliverLocaleChange();
  }

  onBottomTabBarChanged(): void {
    if (this.bottomTabBarJson === this.lastBottomTabBarJson) {
      return;
    }
    this.lastBottomTabBarJson = this.bottomTabBarJson;
    try {
      const parsed = JSON.parse(this.bottomTabBarJson) as BottomTabBarStatePayload;
      if (parsed && Array.isArray(parsed.tabs)) {
        const nextVisible = Boolean(parsed.visible) && parsed.tabs.length > 0;
        const nextScheme = parsed.colorScheme === 'light' ? 'light' : 'dark';
        const nextFullBleed = Boolean(parsed.fullBleedBottom);
        const prev = this.nativeTabBar;
        let tabsChanged = prev.tabs.length !== parsed.tabs.length;
        if (!tabsChanged) {
          for (let i = 0; i < parsed.tabs.length; i++) {
            const a = prev.tabs[i];
            const b = parsed.tabs[i];
            if (
              !a ||
              !b ||
              a.id !== b.id ||
              a.label !== b.label ||
              a.selected !== b.selected ||
              a.badge !== b.badge
            ) {
              tabsChanged = true;
              break;
            }
          }
        }
        if (
          prev.visible === nextVisible &&
          prev.colorScheme === nextScheme &&
          Boolean(prev.fullBleedBottom) === nextFullBleed &&
          !tabsChanged
        ) {
          return;
        }
        this.nativeTabBar = {
          visible: nextVisible,
          colorScheme: nextScheme,
          tabs: parsed.tabs,
          fullBleedBottom: nextFullBleed
        };
        if (this.keyboardHeight > 0) {
          this.bridge?.updateKeyboardHeight(this.effectiveWebKeyboardHeightVp());
        }
      }
    } catch {
      // Ignore malformed tab bar state JSON
    }
  }

  onPastePromptChanged(): void {
    try {
      const parsed = JSON.parse(this.pastePromptJson) as PastePromptStatePayload;
      if (parsed) {
        const nextVisible = Boolean(parsed.visible);
        this.pastePrompt = {
          visible: nextVisible,
          kind: parsed.kind === 'image' ? 'image' : 'text'
        };
        this.pastePromptVisible = nextVisible;
      }
    } catch {
      // Ignore malformed paste prompt JSON
    }
  }

  private resolveSheetType(): SheetType {
    if (this.windowWidthVp >= 600) {
      return SheetType.CENTER;
    }
    return SheetType.BOTTOM;
  }

  @Builder
  buildPastePromptSheet() {
    PastePromptSheet({
      kind: this.pastePrompt.kind,
      colorScheme: this.colorScheme,
      safeBottomVp: this.resolveSheetType() === SheetType.BOTTOM ? this.safeBottomVp : 0,
      onAuthorized: () => {
        this.bridge?.triggerHaptic('lightImpact');
        this.pastePromptVisible = false;
        this.bridge?.resolvePasteAuthorization(true);
      },
      onCancel: () => {
        this.pastePromptVisible = false;
        this.bridge?.resolvePasteAuthorization(false);
      }
    })
  }

  @Builder
  buildLegalDocumentSheet() {
    LegalDocumentSheet({
      docKind: this.legalDocKind,
      colorScheme: this.colorScheme,
      localeTag: this.localeTag,
      safeTopVp: Math.max(this.safeTopVp, this.titleButtonRect.decorHidden ? 52 : 0),
      safeBottomVp: this.resolveSheetType() === SheetType.BOTTOM ? this.safeBottomVp : 0,
      onClose: () => {
        this.closeLegalDocSheet();
      }
    })
  }

  onLegalDocChanged(): void {
    try {
      const parsed = JSON.parse(this.legalDocJson) as LegalDocumentSheetStatePayload;
      if (parsed) {
        this.legalDocVisible = Boolean(parsed.visible);
        this.legalDocKind = normalizeLegalDocumentKind(parsed.docType ?? 'privacy');
      }
    } catch {
      // Ignore malformed legal doc state JSON
    }
  }

  private closeLegalDocSheet(): void {
    this.legalDocVisible = false;
    AppStorage.setOrCreate(
      STORAGE_KEY_LEGAL_DOC,
      JSON.stringify({ visible: false, docType: this.legalDocKind } as LegalDocumentSheetStatePayload)
    );
  }

  private isAtRootRoute(): boolean {
    try {
      const currentUrl = this.webController.getUrl();
      if (!currentUrl || currentUrl.length === 0) {
        return true;
      }
      if (!currentUrl.startsWith(VIRTUAL_ORIGIN)) {
        return false;
      }
      let pathPart = currentUrl.substring(VIRTUAL_ORIGIN.length);
      const qIdx = pathPart.indexOf('?');
      if (qIdx >= 0) {
        pathPart = pathPart.substring(0, qIdx);
      }
      const hIdx = pathPart.indexOf('#');
      if (hIdx >= 0) {
        pathPart = pathPart.substring(0, hIdx);
      }
      return pathPart === '' || pathPart === '/' || pathPart === '/index.html';
    } catch {
      try {
        return !this.webController.accessBackward();
      } catch {
        return true;
      }
    }
  }

  onBackPress(): boolean {
    if (this.legalDocVisible) {
      this.closeLegalDocSheet();
      return true;
    }
    if (this.pastePromptVisible || this.pastePrompt.visible) {
      this.pastePromptVisible = false;
      this.bridge?.resolvePasteAuthorization(false);
      return true;
    }
    if (this.bridge && this.bridge.isBackClaimActive()) {
      this.bridge.dispatchBackPress();
      return true;
    }
    if (this.isAtRootRoute()) {
      return false;
    }
    try {
      if (this.webController.accessBackward()) {
        this.webController.backward();
        return true;
      }
    } catch {
      // Allow system default exit when no web history remains
    }
    return false;
  }

  /**
   * Maps virtual origin `https://orca.harmony.local/...` directly to `resources/rawfile/web/`.
   * Provides clean HTTPS origin (for ESM modules, WebCrypto AES-GCM, localStorage, and Expo Router
   * history API) while serving all assets locally with zero network round-trips.
   */
  private handleInterceptRequest(requestUrl: string): WebResourceResponse | null {
    if (!requestUrl.startsWith(VIRTUAL_ORIGIN) || !this.abilityContext) {
      return null;
    }
    let pathPart = requestUrl.substring(VIRTUAL_ORIGIN.length);
    const qIdx = pathPart.indexOf('?');
    if (qIdx >= 0) {
      pathPart = pathPart.substring(0, qIdx);
    }
    const hIdx = pathPart.indexOf('#');
    if (hIdx >= 0) {
      pathPart = pathPart.substring(0, hIdx);
    }
    while (pathPart.startsWith('/')) {
      pathPart = pathPart.substring(1);
    }
    if (pathPart.includes('..') || pathPart.includes('\\')) {
      hilog.warn(DOMAIN, TAG, 'Rejected suspicious path in intercept: %{public}s', pathPart);
      const badReq = new WebResourceResponse();
      badReq.setResponseCode(400);
      badReq.setReasonMessage('Bad Request');
      badReq.setResponseMimeType('text/plain');
      badReq.setResponseData('Bad Request');
      badReq.setResponseIsReady(true);
      return badReq;
    }

    // Stream staged picked media/documents directly from sandbox FD without base64 JSBridge copies.
    if (pathPart.startsWith(SANDBOX_MEDIA_PREFIX)) {
      const token = pathPart.substring(SANDBOX_MEDIA_PREFIX.length);
      const entry = this.bridge?.resolveSandboxMedia(token) ?? null;
      if (!entry) {
        const missing = new WebResourceResponse();
        missing.setResponseCode(404);
        missing.setReasonMessage('Not Found');
        missing.setResponseMimeType('text/plain');
        missing.setResponseData('Not Found');
        missing.setResponseIsReady(true);
        return missing;
      }
      let openedFile: fileIo.File | null = null;
      try {
        openedFile = fileIo.openSync(entry.path, fileIo.OpenMode.READ_ONLY);
        const mediaResp = new WebResourceResponse();
        const mediaHeaders: Array<Header> = [
          { headerKey: 'Cache-Control', headerValue: 'no-store' },
          { headerKey: 'X-Content-Type-Options', headerValue: 'nosniff' }
        ];
        if (entry.size >= 0) {
          mediaHeaders.push({ headerKey: 'Content-Length', headerValue: String(entry.size) });
        }
        mediaResp.setResponseHeader(mediaHeaders);
        mediaResp.setResponseData(openedFile.fd);
        mediaResp.setResponseMimeType(entry.mimeType);
        mediaResp.setResponseCode(200);
        mediaResp.setReasonMessage('OK');
        mediaResp.setResponseIsReady(true);
        openedFile = null;
        return mediaResp;
      } catch (mediaErr) {
        if (openedFile !== null) {
          try {
            fileIo.closeSync(openedFile);
          } catch {
            // Ignore close cleanup failure
          }
        }
        hilog.warn(DOMAIN, TAG, 'Failed streaming sandbox media %{public}s: %{public}s', token, JSON.stringify(mediaErr));
        const errResp = new WebResourceResponse();
        errResp.setResponseCode(500);
        errResp.setReasonMessage('Internal Server Error');
        errResp.setResponseMimeType('text/plain');
        errResp.setResponseData('Media Read Error');
        errResp.setResponseIsReady(true);
        return errResp;
      }
    }

    // Serve the native 「曜黑冰晶」 icon directly from app.media.startIcon (zero duplication).
    if (pathPart === ORCEA_ICON_PATH) {
      try {
        const iconBytes: Uint8Array = this.abilityContext.resourceManager.getMediaContentSync(
          $r('app.media.startIcon').id
        );
        const iconResp = new WebResourceResponse();
        iconResp.setResponseHeader([
          { headerKey: 'Cache-Control', headerValue: 'public, max-age=31536000, immutable' },
          { headerKey: 'X-Content-Type-Options', headerValue: 'nosniff' }
        ]);
        iconResp.setResponseData(iconBytes.buffer);
        iconResp.setResponseMimeType('image/png');
        iconResp.setResponseCode(200);
        iconResp.setReasonMessage('OK');
        iconResp.setResponseIsReady(true);
        return iconResp;
      } catch (iconErr) {
        hilog.warn(DOMAIN, TAG, 'Failed serving Orcea icon: %{public}s', JSON.stringify(iconErr));
      }
    }

    // Serve interactive `::orca-visual` subframe host document behind strict opaque-origin CSP.
    if (pathPart === CHAT_VISUAL_FRAME_PATH) {
      try {
        const frameBytes: Uint8Array = this.abilityContext.resourceManager.getRawFileContentSync(
          `${RAWFILE_WEB_PREFIX}chat-visual-frame.html`
        );
        const frameResp = new WebResourceResponse();
        frameResp.setResponseHeader([
          { headerKey: 'Content-Security-Policy', headerValue: CHAT_VISUAL_FRAME_CSP },
          { headerKey: 'Referrer-Policy', headerValue: 'no-referrer' },
          { headerKey: 'Cache-Control', headerValue: 'no-cache' }
        ]);
        frameResp.setResponseData(frameBytes.buffer);
        frameResp.setResponseEncoding('utf-8');
        frameResp.setResponseMimeType('text/html');
        frameResp.setResponseCode(200);
        frameResp.setReasonMessage('OK');
        frameResp.setResponseIsReady(true);
        return frameResp;
      } catch (frameErr) {
        hilog.warn(DOMAIN, TAG, 'chat-visual-frame rawfile miss: %{public}s', JSON.stringify(frameErr));
      }
    }

    const isAsset = pathPart.startsWith('assets/') || pathPart.endsWith('.json') || pathPart.endsWith('.html');
    const isImmutableHashedAsset =
      pathPart.startsWith('assets/chunk-') || pathPart.startsWith('assets/asset-');
    const isBundledScriptAsset =
      pathPart.startsWith('assets/') && pathPart.endsWith('.js');
    const rawfilePath =
      pathPart.length === 0 || !isAsset
        ? `${RAWFILE_WEB_PREFIX}index.html`
        : `${RAWFILE_WEB_PREFIX}${pathPart}`;

    try {
      let content: Uint8Array | undefined = undefined;
      if (isAsset) {
        const cached = this.bootRawfileCache.get(pathPart);
        if (cached !== undefined) {
          content = cached;
          this.bootRawfileCache.delete(pathPart);
        } else {
          content = this.getWarmRawfileCache(pathPart);
        }
      }
      if (content === undefined) {
        content = this.abilityContext.resourceManager.getRawFileContentSync(rawfilePath);
      }
      const mimeType = mimeTypeForPath(rawfilePath);
      const response = new WebResourceResponse();
      const headers: Array<Header> = [
        {
          headerKey: 'Cache-Control',
          headerValue: isImmutableHashedAsset ? 'public, max-age=31536000, immutable' : 'no-cache'
        }
      ];
      if (isBundledScriptAsset) {
        headers.push({
          headerKey: 'E-Tag',
          headerValue: this.bundleEtag
        });
      }
      response.setResponseHeader(headers);
      response.setResponseData(content.buffer);
      if (isUtf8TextMime(mimeType)) {
        response.setResponseEncoding('utf-8');
      }
      response.setResponseMimeType(mimeType);
      response.setResponseCode(200);
      response.setReasonMessage('OK');
      response.setResponseIsReady(true);
      return response;
    } catch (err) {
      hilog.warn(DOMAIN, TAG, 'rawfile miss for %{public}s: %{public}s', rawfilePath, JSON.stringify(err));
      const notFound = new WebResourceResponse();
      notFound.setResponseCode(404);
      notFound.setReasonMessage('Not Found');
      notFound.setResponseMimeType('text/plain');
      notFound.setResponseData('Not Found');
      notFound.setResponseIsReady(true);
      return notFound;
    }
  }

  build() {
    Stack({ alignContent: Alignment.Bottom }) {
      if (!this.privacyAccepted) {
        PrivacyConsentDialog({
          colorScheme: this.colorScheme,
          localeTag: this.localeTag,
          safeTopVp: Math.max(this.safeTopVp, this.titleButtonRect.decorHidden ? 52 : 0),
          safeBottomVp: this.safeBottomVp,
          onAccept: () => {
            this.acceptPrivacyConsent();
          },
          onDecline: () => {
            this.declinePrivacyConsent();
          }
        })
      } else {
        Column() {
          if (this.storageReady) {
            Web({
              src: `${VIRTUAL_ORIGIN}/`,
              controller: this.webController,
              renderMode: RenderMode.ASYNC_RENDER
            })
              .width('100%')
              .height('100%')
              .backgroundColor(this.colorScheme === 'light' ? '#FFFFFF' : '#0A0A0A')
              .javaScriptAccess(true)
              .domStorageAccess(true)
              .fileAccess(true)
              .databaseAccess(true)
              .imageAccess(true)
              .onlineImageAccess(true)
              .mixedMode(MixedMode.All)
              .darkMode(WebDarkMode.Auto)
              .overScrollMode(OverScrollMode.NEVER)
              .cacheMode(CacheMode.Default)
              .enableHapticFeedback(true)
              .keyboardAvoidMode(WebKeyboardAvoidMode.OVERLAYS_CONTENT)
              .textZoomRatio(Math.round(Math.max(1.0, Math.min(1.3, this.fontSizeScale)) * 100))
              .zoomAccess(false)
              .mediaPlayGestureAccess(false)
              .javaScriptProxy({
                object: this.bridge as OrcaHarmonyBridge,
                name: 'OrcaHarmonyBridge',
                methodList: OrcaHarmonyBridge.PROXY_METHODS,
                controller: this.webController
              })
              .onControllerAttached(() => {
                this.prepareBlanklessLoading();
                this.precompileBootScript();
              })
              .onPageBegin((event) => {
                this.handleRenderProcessResponding();
                this.cancelIdlePrecompileTimer();
                this.bridge?.setBackClaimActive(false);
                this.bridge?.teardownWsMessagePort();
                if (
                  this.blanklessShouldStart &&
                  event &&
                  event.url &&
                  event.url.startsWith(VIRTUAL_ORIGIN)
                ) {
                  this.blanklessShouldStart = false;
                  try {
                    this.webController.setBlanklessLoadingWithKey(this.blanklessKey, true);
                  } catch {
                    // Ignore blankless activation failures on unsupported devices
                  }
                }
              })
              .onLoadIntercept((event) => {
                return this.handleLoadIntercept(event);
              })
              .onInterceptRequest((event) => {
                if (!event || !event.request) {
                  return null;
                }
                return this.handleInterceptRequest(event.request.getRequestUrl());
              })
              .onPageEnd(() => {
                this.bootRawfileCache.clear();
                this.handleRenderProcessResponding();
                this.renderRecoveryFailed = false;
                const mainWin = AppStorage.get<window.Window>(STORAGE_KEY_MAIN_WINDOW) ?? null;
                this.bridge?.setMainWindow(mainWin);
                this.bridge?.setPageReady(true);
                this.bridge?.setupWsMessagePort();
                this.onTitleButtonRectChanged();
                this.onWindowEnvChanged();
                this.onPointerDeviceChanged();
                this.measureSafeAreaFromWindow(mainWin);
                this.onKeyboardChanged();
                this.scheduleIdleScriptPrecompile();
              })
              .onTouch((event: TouchEvent) => {
                this.handleWebTouchForWindowDrag(event);
              })
              .onMouse((event: MouseEvent) => {
                this.handleWebMouseSideButtons(event);
              })
              .onRenderExited((event) => {
                this.handleRenderExited(event ? event.renderExitReason : -1);
              })
              .onRenderProcessNotResponding((data) => {
                this.handleRenderProcessNotResponding(data ? data.reason : -1);
              })
              .onRenderProcessResponding(() => {
                this.handleRenderProcessResponding();
              })
              .onPermissionRequest((event) => {
                if (!event || !event.request) {
                  return;
                }
                const origin = event.request.getOrigin();
                if (origin === VIRTUAL_ORIGIN || origin === `${VIRTUAL_ORIGIN}/`) {
                  event.request.grant(event.request.getAccessibleResource());
                } else {
                  hilog.warn(DOMAIN, TAG, 'Denied WebView permission request from untrusted origin: %{public}s', origin);
                  event.request.deny();
                }
              })
              .onConsole((event) => {
                if (event && event.message) {
                  const level = event.message.getMessageLevel();
                  if (level === MessageLevel.Error) {
                    hilog.error(DOMAIN, TAG, '[WebError] %{public}s', event.message.getMessage());
                  } else if (level === MessageLevel.Warn) {
                    hilog.warn(DOMAIN, TAG, '[WebWarn] %{public}s', event.message.getMessage());
                  }
                }
                return false;
              })
          }
        }
        .width('100%')
        .height('100%')
        .padding({
          top: this.safeTopVp,
          bottom: this.currentWebBottomPaddingVp()
        })
        .backgroundColor(this.colorScheme === 'light' ? '#FFFFFF' : '#0A0A0A')

        if (this.nativeTabBar.tabs.length > 0) {
          ImmersiveTabBar({
            tabs: this.nativeTabBar.tabs,
            colorScheme: this.nativeTabBar.colorScheme,
            safeBottomVp: this.safeBottomVp,
            onTabPress: (tabId: string) => {
              this.bridge?.dispatchBottomTabPress(tabId);
            }
          })
            .visibility(this.nativeTabBar.visible ? Visibility.Visible : Visibility.None)
            .hitTestBehavior(this.nativeTabBar.visible ? HitTestMode.Transparent : HitTestMode.None)
        }

        if (this.splashVisible && !this.renderRecoveryFailed) {
          Column() {
            Image($r('app.media.icon'))
              .width(72)
              .height(72)
              .borderRadius(18)
              .objectFit(ImageFit.Contain)
          }
          .width('100%')
          .height('100%')
          .justifyContent(FlexAlign.Center)
          .alignItems(HorizontalAlign.Center)
          .backgroundColor(this.colorScheme === 'light' ? '#FFFFFF' : '#0A0A0A')
          .hitTestBehavior(HitTestMode.Block)
          .transition(
            TransitionEffect.OPACITY.combine(TransitionEffect.scale({ x: 1.06, y: 1.06 })).animation({
              duration: 220,
              curve: Curve.EaseOut
            })
          )
        }

        if (this.renderRecoveryFailed) {
          Column({ space: 14 }) {
            Text(this.renderFailureTitle)
              .fontSize(18)
              .fontWeight(FontWeight.Medium)
              .fontColor(this.colorScheme === 'light' ? '#171717' : '#FAFAFA')
            Text(this.renderFailureMessage)
              .fontSize(14)
              .fontColor(this.colorScheme === 'light' ? '#525252' : '#A3A3A3')
              .textAlign(TextAlign.Center)
            Button('重新加载', { type: ButtonType.Capsule })
              .height(42)
              .padding({ left: 28, right: 28 })
              .fontSize(15)
              .fontColor('#FFFFFF')
              .backgroundColor('#0A59F7')
              .onClick(() => {
                this.retryAfterRenderCrash();
              })
          }
          .width('100%')
          .height('100%')
          .padding({
            left: 28,
            right: 28,
            top: Math.max(this.safeTopVp, this.titleButtonRect.decorHidden ? 52 : 0),
            bottom: this.safeBottomVp
          })
          .justifyContent(FlexAlign.Center)
          .alignItems(HorizontalAlign.Center)
          .backgroundColor(this.colorScheme === 'light' ? '#FFFFFF' : '#0A0A0A')
        }

        // Invisible anchors for native ArkUI bindSheet half-modals (decoupled so sheets never conflict).
        Column()
          .width(0)
          .height(0)
          .hitTestBehavior(HitTestMode.None)
          .bindSheet($$this.pastePromptVisible, this.buildPastePromptSheet(), {
            detents: [SheetSize.FIT_CONTENT],
            scrollSizeMode: ScrollSizeMode.FOLLOW_DETENT,
            preferType: this.resolveSheetType(),
            dragBar: false,
            showClose: true,
            backgroundColor: this.colorScheme === 'light' ? '#FFFFFF' : '#1C1C1E',
            onWillDismiss: (dismissSheetAction: DismissSheetAction) => {
              this.pastePromptVisible = false;
              this.bridge?.resolvePasteAuthorization(false);
              dismissSheetAction.dismiss();
            }
          })

        Column()
          .width(0)
          .height(0)
          .hitTestBehavior(HitTestMode.None)
          .bindSheet($$this.legalDocVisible, this.buildLegalDocumentSheet(), {
            detents: [SheetSize.MEDIUM, SheetSize.LARGE],
            scrollSizeMode: ScrollSizeMode.CONTINUOUS,
            preferType: this.resolveSheetType(),
            dragBar: true,
            showClose: true,
            title: {
              title: getLegalDocument(this.legalDocKind, this.localeTag).title,
              subtitle: getLegalDocument(this.legalDocKind, this.localeTag).updatedAt
            },
            backgroundColor: this.colorScheme === 'light' ? '#FFFFFF' : '#1C1C1E',
            onWillDismiss: (dismissSheetAction: DismissSheetAction) => {
              this.closeLegalDocSheet();
              dismissSheetAction.dismiss();
            }
          })
      }
    }
    .width('100%')
    .height('100%')
    .backgroundColor(this.colorScheme === 'light' ? '#FFFFFF' : '#0A0A0A')
    .onAreaChange((_oldValue: Area, newValue: Area) => {
      const nextWidth = Number(newValue.width);
      if (Number.isFinite(nextWidth) && nextWidth > 0 && Math.abs(nextWidth - this.windowWidthVp) >= 1) {
        this.windowWidthVp = nextWidth;
      }
    })
  }
}
