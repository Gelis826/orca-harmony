import { common } from '@kit.AbilityKit';
import { preferences } from '@kit.ArkData';
import { util } from '@kit.ArkTS';
import { KeyboardAvoidMode, window } from '@kit.ArkUI';
import { webview } from '@kit.ArkWeb';
import { hilog } from '@kit.PerformanceAnalysisKit';
import {
  BottomTabBarStatePayload,
  PastePromptStatePayload,
  SafeAreaInsetsPayload
} from '../bridge/BridgeTypes';
import { STORAGE_KEY_PASTE_PROMPT } from '../bridge/MediaBridge';
import { OrcaHarmonyBridge, STORAGE_KEY_BOTTOM_TAB_BAR } from '../bridge/OrcaHarmonyBridge';
import { ImmersiveTabBar } from '../components/ImmersiveTabBar';
import { PastePromptSheet } from '../components/PastePromptSheet';
import { PrivacyConsentDialog } from '../components/PrivacyConsentDialog';
import {
  STORAGE_KEY_APP_STATE,
  STORAGE_KEY_COLOR_SCHEME,
  STORAGE_KEY_DEEP_LINK,
  STORAGE_KEY_KEYBOARD_HEIGHT,
  STORAGE_KEY_MAIN_WINDOW,
  STORAGE_KEY_NOTIFICATION_TAP,
  STORAGE_KEY_SAFE_AREA
} from '../entryability/EntryAbility';

const TAG = 'OrcaIndexPage';
const DOMAIN = 0x0000;
const VIRTUAL_ORIGIN = 'https://orca.harmony.local';
const RAWFILE_WEB_PREFIX = 'web/';
const ENTRY_JS_PATH = 'assets/entry.js';
const CONSENT_PREF_NAME = 'orca_harmony_consent';
const CONSENT_KEY_V1 = 'privacy_consent_v1';
const BLANKLESS_MIN_SIMILARITY = 0.33;
const MAX_RENDER_RECOVERIES_PER_MINUTE = 3;

interface WebManifestMeta {
  builtAt?: string;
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

@Entry
@Component
struct Index {
  private webController: webview.WebviewController = new webview.WebviewController();
  private bridge: OrcaHarmonyBridge | null = null;
  private abilityContext: common.UIAbilityContext | null = null;
  private bundleEtag: string = 'orca-v1';
  private blanklessKey: string = '';
  private blanklessShouldStart: boolean = false;
  private renderRecoveryTimestamps: Array<number> = [];

  @StorageProp(STORAGE_KEY_SAFE_AREA) @Watch('onSafeAreaChanged') safeAreaJson: string =
    '{"top":0,"right":0,"bottom":0,"left":0}';
  @StorageProp(STORAGE_KEY_KEYBOARD_HEIGHT) @Watch('onKeyboardChanged') keyboardHeight: number = 0;
  @StorageProp(STORAGE_KEY_COLOR_SCHEME) @Watch('onColorSchemeChanged') colorScheme: string = 'dark';
  @StorageProp(STORAGE_KEY_DEEP_LINK) @Watch('onDeepLinkChanged') deepLink: string = '';
  @StorageProp(STORAGE_KEY_NOTIFICATION_TAP) @Watch('onNotificationTapChanged') notificationTapJson: string = '';
  @StorageProp(STORAGE_KEY_APP_STATE) @Watch('onAppStateChanged') appState: string = 'active';
  @StorageProp(STORAGE_KEY_BOTTOM_TAB_BAR) @Watch('onBottomTabBarChanged') bottomTabBarJson: string =
    '{"visible":false,"colorScheme":"dark","tabs":[]}';
  @StorageProp(STORAGE_KEY_PASTE_PROMPT) @Watch('onPastePromptChanged') pastePromptJson: string =
    '{"visible":false,"kind":"text"}';
  @State safeTopVp: number = 0;
  @State safeBottomVp: number = 0;
  @State nativeTabBar: BottomTabBarStatePayload = {
    visible: false,
    colorScheme: 'dark',
    tabs: []
  };
  @State pastePrompt: PastePromptStatePayload = {
    visible: false,
    kind: 'text'
  };
  @State privacyAccepted: boolean = false;

  aboutToAppear(): void {
    const ctx = this.getUIContext().getHostContext() as common.UIAbilityContext;
    this.abilityContext = ctx;
    this.bundleEtag = this.readBundleEtag(ctx);
    this.privacyAccepted = this.readPrivacyConsent(ctx);
    const bridge = new OrcaHarmonyBridge(ctx, this.webController);
    const mainWin = AppStorage.get<window.Window>(STORAGE_KEY_MAIN_WINDOW) ?? null;
    bridge.setMainWindow(mainWin);
    this.bridge = bridge;

    this.measureSafeAreaFromWindow(mainWin);
    try {
      this.getUIContext().setKeyboardAvoidMode(KeyboardAvoidMode.NONE);
    } catch (err) {
      hilog.warn(DOMAIN, TAG, 'setKeyboardAvoidMode(NONE) failed: %{public}s', JSON.stringify(err));
    }
    this.onSafeAreaChanged();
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
    this.bridge?.dispose();
    this.bridge = null;
  }

  private readBundleEtag(ctx: common.UIAbilityContext): string {
    try {
      const bytes = ctx.resourceManager.getRawFileContentSync(`${RAWFILE_WEB_PREFIX}harmony-web-manifest.json`);
      const text = util.TextDecoder.create('utf-8').decodeToString(bytes);
      const parsed = JSON.parse(text) as WebManifestMeta;
      if (parsed && typeof parsed.builtAt === 'string' && parsed.builtAt.length > 0) {
        return `"${parsed.builtAt}"`;
      }
    } catch {
      // Fall back to default ETag when manifest cannot be read
    }
    return '"orca-v1"';
  }

  private precompileBootScript(): void {
    if (!this.abilityContext) {
      return;
    }
    try {
      const scriptBytes = this.abilityContext.resourceManager.getRawFileContentSync(
        `${RAWFILE_WEB_PREFIX}${ENTRY_JS_PATH}`
      );
      const cacheOptions: webview.CacheOptions = {
        responseHeaders: [
          {
            headerKey: 'E-Tag',
            headerValue: this.bundleEtag
          }
        ]
      };
      this.webController
        .precompileJavaScript(`${VIRTUAL_ORIGIN}/${ENTRY_JS_PATH}`, scriptBytes, cacheOptions)
        .then((code: number) => {
          hilog.info(DOMAIN, TAG, 'Boot JS precompile result code=%{public}d', code);
        })
        .catch((err: Object) => {
          hilog.warn(DOMAIN, TAG, 'Boot JS precompile skipped: %{public}s', JSON.stringify(err));
        });
    } catch (err) {
      hilog.warn(DOMAIN, TAG, 'Boot JS precompile read failed: %{public}s', JSON.stringify(err));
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

  private handleRenderExited(reasonCode: number): void {
    hilog.error(DOMAIN, TAG, 'ArkWeb render process exited (reason=%{public}d)', reasonCode);
    this.bridge?.setPageReady(false);
    const now = Date.now();
    this.renderRecoveryTimestamps = this.renderRecoveryTimestamps.filter(
      (ts: number) => now - ts < 60000
    );
    if (this.renderRecoveryTimestamps.length >= MAX_RENDER_RECOVERIES_PER_MINUTE) {
      hilog.error(DOMAIN, TAG, 'Skipping auto-reload after repeated render process crashes');
      return;
    }
    this.renderRecoveryTimestamps.push(now);
    try {
      this.webController.refresh();
    } catch (err) {
      hilog.error(DOMAIN, TAG, 'ArkWeb refresh recovery failed: %{public}s', JSON.stringify(err));
    }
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
    this.privacyAccepted = true;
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
        top: isFloating ? 0 : Math.round(uiContext.px2vp(topPx)),
        right: Math.round(uiContext.px2vp(rightPx)),
        bottom: Math.round(uiContext.px2vp(bottomPx)),
        left: Math.round(uiContext.px2vp(leftPx))
      };
      this.safeTopVp = insets.top;
      this.safeBottomVp = insets.bottom;
      AppStorage.setOrCreate(STORAGE_KEY_SAFE_AREA, JSON.stringify(insets));
      this.bridge.updateSafeAreaInsets({ top: 0, right: insets.right, bottom: 0, left: insets.left });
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
      this.safeTopVp = parsed.top;
      this.safeBottomVp = parsed.bottom;
      this.bridge.updateSafeAreaInsets({ top: 0, right: parsed.right, bottom: 0, left: parsed.left });
    } catch {
      // Ignore malformed JSON
    }
  }

  onKeyboardChanged(): void {
    this.bridge?.updateKeyboardHeight(this.keyboardHeight);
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

  onBottomTabBarChanged(): void {
    try {
      const parsed = JSON.parse(this.bottomTabBarJson) as BottomTabBarStatePayload;
      if (parsed && Array.isArray(parsed.tabs)) {
        this.nativeTabBar = {
          visible: Boolean(parsed.visible) && parsed.tabs.length > 0,
          colorScheme: parsed.colorScheme === 'light' ? 'light' : 'dark',
          tabs: parsed.tabs
        };
      }
    } catch {
      // Ignore malformed tab bar state JSON
    }
  }

  onPastePromptChanged(): void {
    try {
      const parsed = JSON.parse(this.pastePromptJson) as PastePromptStatePayload;
      if (parsed) {
        this.pastePrompt = {
          visible: Boolean(parsed.visible),
          kind: parsed.kind === 'image' ? 'image' : 'text'
        };
      }
    } catch {
      // Ignore malformed paste prompt JSON
    }
  }

  onBackPress(): boolean {
    if (this.pastePrompt.visible) {
      this.bridge?.resolvePasteAuthorization(false);
      return true;
    }
    if (this.bridge && this.bridge.isBackClaimActive()) {
      this.bridge.dispatchBackPress();
      return true;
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

    const isAsset = pathPart.startsWith('assets/') || pathPart.endsWith('.json') || pathPart.endsWith('.html');
    const isImmutableHashedAsset =
      pathPart.startsWith('assets/chunk-') || pathPart.startsWith('assets/asset-');
    const rawfilePath =
      pathPart.length === 0 || !isAsset
        ? `${RAWFILE_WEB_PREFIX}index.html`
        : `${RAWFILE_WEB_PREFIX}${pathPart}`;

    try {
      const content: Uint8Array = this.abilityContext.resourceManager.getRawFileContentSync(rawfilePath);
      const response = new WebResourceResponse();
      const headers: Array<Header> = [
        {
          headerKey: 'Cache-Control',
          headerValue: isImmutableHashedAsset ? 'public, max-age=31536000, immutable' : 'no-cache'
        }
      ];
      if (pathPart === ENTRY_JS_PATH) {
        headers.push({
          headerKey: 'E-Tag',
          headerValue: this.bundleEtag
        });
      }
      response.setResponseHeader(headers);
      response.setResponseData(content.buffer);
      response.setResponseEncoding('utf-8');
      response.setResponseMimeType(mimeTypeForPath(rawfilePath));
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
          safeTopVp: this.safeTopVp,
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
          Web({ src: `${VIRTUAL_ORIGIN}/`, controller: this.webController })
            .width('100%')
            .height('100%')
            .backgroundColor(this.colorScheme === 'light' ? '#F6F6F6' : '#0A0A0A')
            .javaScriptAccess(true)
            .domStorageAccess(true)
            .fileAccess(true)
            .databaseAccess(true)
            .imageAccess(true)
            .onlineImageAccess(true)
            .mixedMode(MixedMode.All)
            .darkMode(WebDarkMode.Auto)
            .enableHapticFeedback(true)
            .keyboardAvoidMode(WebKeyboardAvoidMode.OVERLAYS_CONTENT)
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
            .onInterceptRequest((event) => {
              if (!event || !event.request) {
                return null;
              }
              return this.handleInterceptRequest(event.request.getRequestUrl());
            })
            .onPageEnd(() => {
              const mainWin = AppStorage.get<window.Window>(STORAGE_KEY_MAIN_WINDOW) ?? null;
              this.bridge?.setMainWindow(mainWin);
              this.bridge?.setPageReady(true);
              this.measureSafeAreaFromWindow(mainWin);
              this.onKeyboardChanged();
            })
            .onRenderExited((event) => {
              this.handleRenderExited(event ? event.renderExitReason : -1);
            })
            .onRenderProcessNotResponding((data) => {
              hilog.warn(
                DOMAIN,
                TAG,
                'ArkWeb render process not responding (reason=%{public}d)',
                data ? data.reason : -1
              );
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
        .width('100%')
        .height('100%')
        .padding({
          top: this.safeTopVp,
          bottom: (this.nativeTabBar.visible || this.keyboardHeight > 0) ? 0 : this.safeBottomVp
        })
        .backgroundColor(this.colorScheme === 'light' ? '#F6F6F6' : '#0A0A0A')

        if (this.nativeTabBar.visible && this.nativeTabBar.tabs.length > 0) {
          ImmersiveTabBar({
            tabs: this.nativeTabBar.tabs,
            colorScheme: this.nativeTabBar.colorScheme,
            safeBottomVp: this.safeBottomVp,
            onTabPress: (tabId: string) => {
              this.bridge?.dispatchBottomTabPress(tabId);
            }
          })
            .transition(
              TransitionEffect.OPACITY.combine(TransitionEffect.translate({ y: 20 })).animation({
                duration: 180,
                curve: Curve.EaseOut
              })
            )
        }

        if (this.pastePrompt.visible) {
          PastePromptSheet({
            kind: this.pastePrompt.kind,
            colorScheme: this.colorScheme,
            safeBottomVp: this.safeBottomVp,
            onAuthorized: () => {
              this.bridge?.resolvePasteAuthorization(true);
            },
            onCancel: () => {
              this.bridge?.resolvePasteAuthorization(false);
            }
          })
        }
      }
    }
    .width('100%')
    .height('100%')
    .backgroundColor(this.colorScheme === 'light' ? '#F6F6F6' : '#111111')
  }
}
