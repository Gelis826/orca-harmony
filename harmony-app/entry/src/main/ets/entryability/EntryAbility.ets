import { AbilityConstant, Configuration, ConfigurationConstant, UIAbility, Want } from '@kit.AbilityKit';
import { preferences } from '@kit.ArkData';
import { window } from '@kit.ArkUI';
import { webview } from '@kit.ArkWeb';
import { backgroundTaskManager } from '@kit.BackgroundTasksKit';
import { deviceInfo } from '@kit.BasicServicesKit';
import { inputDevice } from '@kit.InputKit';
import { hilog } from '@kit.PerformanceAnalysisKit';
import {
  AppResumeSignalPayload,
  MemoryWarningSignalPayload,
  PointerDevicePayload,
  SafeAreaInsetsPayload,
  TitleButtonRectPayload,
  WindowEnvPayload
} from '../bridge/BridgeTypes';

const TAG = 'OrcaEntryAbility';
const DOMAIN = 0x0000;
const KV_PREF_NAME = 'orca_harmony_kv_store';
const APPEARANCE_PREF_KEY = 'orca:appearance';
const DARK_BOOT_BG_COLOR = '#0A0A0A';
const LIGHT_BOOT_BG_COLOR = '#FFFFFF';
const WINDOW_INSET_RESYNC_DELAY_MS = 150;
const MEMORY_WARNING_THROTTLE_MS = 5000;
const PC_DECOR_HEIGHT_VP = 52;

export const STORAGE_KEY_SAFE_AREA = 'orcaSafeAreaInsets';
export const STORAGE_KEY_TITLE_BUTTON_RECT = 'orcaTitleButtonRect';
export const STORAGE_KEY_KEYBOARD_HEIGHT = 'orcaKeyboardHeight';
export const STORAGE_KEY_COLOR_SCHEME = 'orcaColorScheme';
export const STORAGE_KEY_DEEP_LINK = 'orcaDeepLink';
export const STORAGE_KEY_NOTIFICATION_TAP = 'orcaNotificationTap';
export const STORAGE_KEY_APP_STATE = 'orcaAppState';
export const STORAGE_KEY_MAIN_WINDOW = 'orcaMainWindow';
export const STORAGE_KEY_LOCALE_TAG = 'orcaLocaleTag';
export const STORAGE_KEY_SYSTEM_COLOR_SCHEME = 'orcaSystemColorScheme';
export const STORAGE_KEY_APPEARANCE_PREF = 'orcaAppearancePreference';
export const STORAGE_KEY_FONT_SIZE_SCALE = 'orcaFontSizeScale';
export const STORAGE_KEY_RESUME_SIGNAL = 'orcaResumeSignal';
export const STORAGE_KEY_MEMORY_WARNING = 'orcaMemoryWarning';
export const STORAGE_KEY_WINDOW_ENV = 'orcaWindowEnv';
export const STORAGE_KEY_POINTER_DEVICE = 'orcaPointerDevice';
export const STORAGE_KEY_DECOR_HIDDEN = 'orcaDecorHidden';
export const STORAGE_KEY_WINDOW_STATUS_CHANGE_AT = 'orcaWindowStatusChangeAt';

const INPUT_DEVICE_DEBOUNCE_MS = 120;

export default class EntryAbility extends UIAbility {
  private mainWindow: window.Window | null = null;
  private suspendDelayId: number | null = null;
  private backgroundEnteredAtMs: number = 0;
  private suspendDelayExpired: boolean = false;
  private suspendDelayActualMs: number = 0;
  private resumeSignalSeq: number = 0;
  private memoryWarningSeq: number = 0;
  private lastMemoryWarningAtMs: number = 0;
  private lastMemoryWarningSeverity: number = -1;
  private currentWindowStatus: window.WindowStatusType = window.WindowStatusType.UNDEFINED;
  private layoutFullScreenActive: boolean = false;
  private lastKnownFullscreenTopVp: number = 0;
  private contentLoaded: boolean = false;
  private windowDecorHidden: boolean = false;
  private inFreeWindowMode: boolean = false;
  private hasPointerDevice: boolean = false;
  private hasMouseOrTouchpad: boolean = false;
  private inputDeviceTimer: number = -1;
  private inputDeviceRefreshSeq: number = 0;
  private inputDeviceListenerRegistered: boolean = false;
  private insetResyncTimer: number = -1;
  private lastSafeAreaJson: string = '';
  private lastTitleButtonRectJson: string = '';
  private lastWindowEnvJson: string = '';
  private lastPointerDeviceJson: string = '';
  private readonly inputDeviceChangeHandler = (_data: inputDevice.DeviceListener): void => {
    this.scheduleInputDeviceRefresh();
  };

  private clampFontSizeScale(raw: number | undefined): number {
    if (typeof raw !== 'number' || !Number.isFinite(raw) || raw <= 0) {
      return 1.0;
    }
    return Math.max(1.0, Math.min(1.3, raw));
  }

  private readSavedAppearancePref(): string {
    try {
      const store = preferences.getPreferencesSync(this.context, { name: KV_PREF_NAME });
      if (!store.hasSync(APPEARANCE_PREF_KEY)) {
        return 'system';
      }
      const raw = store.getSync(APPEARANCE_PREF_KEY, 'system');
      const value = typeof raw === 'string' ? raw : String(raw);
      return value === 'light' || value === 'dark' ? value : 'system';
    } catch {
      return 'system';
    }
  }

  private resolveInitialColorScheme(): void {
    const colorMode = this.context.config.colorMode;
    const systemScheme =
      colorMode === ConfigurationConstant.ColorMode.COLOR_MODE_DARK ? 'dark' : 'light';
    const pref = this.readSavedAppearancePref();
    if (pref === 'light') {
      try {
        this.context.getApplicationContext().setColorMode(ConfigurationConstant.ColorMode.COLOR_MODE_LIGHT);
      } catch (err) {
        hilog.warn(DOMAIN, TAG, 'Initial setColorMode(LIGHT) failed: %{public}s', JSON.stringify(err));
      }
    } else if (pref === 'dark') {
      try {
        this.context.getApplicationContext().setColorMode(ConfigurationConstant.ColorMode.COLOR_MODE_DARK);
      } catch (err) {
        hilog.warn(DOMAIN, TAG, 'Initial setColorMode(DARK) failed: %{public}s', JSON.stringify(err));
      }
    }
    const effectiveScheme = pref === 'system' ? systemScheme : pref;
    AppStorage.setOrCreate(STORAGE_KEY_APPEARANCE_PREF, pref);
    AppStorage.setOrCreate(STORAGE_KEY_SYSTEM_COLOR_SCHEME, systemScheme);
    AppStorage.setOrCreate(STORAGE_KEY_COLOR_SCHEME, effectiveScheme);
  }

  onCreate(want: Want, _launchParam: AbilityConstant.LaunchParam): void {
    hilog.info(DOMAIN, TAG, 'EntryAbility onCreate');
    this.configureArkWebEngine();
    const initialSafeAreaJson = JSON.stringify({
      top: 0,
      right: 0,
      bottom: 0,
      left: 0
    } as SafeAreaInsetsPayload);
    this.lastSafeAreaJson = initialSafeAreaJson;
    AppStorage.setOrCreate(STORAGE_KEY_SAFE_AREA, initialSafeAreaJson);
    const initialTitleRectJson = JSON.stringify({
      right: 0,
      top: 0,
      width: 0,
      height: 0,
      decorHidden: false
    } as TitleButtonRectPayload);
    this.lastTitleButtonRectJson = initialTitleRectJson;
    AppStorage.setOrCreate(STORAGE_KEY_TITLE_BUTTON_RECT, initialTitleRectJson);
    AppStorage.setOrCreate(STORAGE_KEY_KEYBOARD_HEIGHT, 0);
    AppStorage.setOrCreate(STORAGE_KEY_APP_STATE, 'active');

    this.resolveInitialColorScheme();
    AppStorage.setOrCreate(STORAGE_KEY_LOCALE_TAG, this.context.config.language ?? '');
    AppStorage.setOrCreate(
      STORAGE_KEY_FONT_SIZE_SCALE,
      this.clampFontSizeScale(this.context.config.fontSizeScale)
    );
    this.hasPointerDevice = Boolean(this.context.config.hasPointerDevice);
    this.hasMouseOrTouchpad = false;
    this.publishDecorHiddenState();
    this.publishWindowEnv();
    this.publishPointerDevice();

    this.captureDeepLinkFromWant(want);
    this.captureNotificationTapFromWant(want);
  }

  onNewWant(want: Want, _launchParam: AbilityConstant.LaunchParam): void {
    hilog.info(DOMAIN, TAG, 'EntryAbility onNewWant');
    this.captureDeepLinkFromWant(want);
    this.captureNotificationTapFromWant(want);
  }

  onConfigurationUpdate(newConfig: Configuration): void {
    if (newConfig.colorMode !== undefined) {
      const pref = AppStorage.get<string>(STORAGE_KEY_APPEARANCE_PREF) ?? 'system';
      const scheme =
        newConfig.colorMode === ConfigurationConstant.ColorMode.COLOR_MODE_DARK ? 'dark' : 'light';
      if (pref === 'system') {
        AppStorage.setOrCreate(STORAGE_KEY_SYSTEM_COLOR_SCHEME, scheme);
        AppStorage.setOrCreate(STORAGE_KEY_COLOR_SCHEME, scheme);
        this.applySystemBarColors(scheme);
      }
    }
    if (newConfig.language !== undefined) {
      const prevLang = AppStorage.get<string>(STORAGE_KEY_LOCALE_TAG) ?? '';
      if (newConfig.language !== prevLang) {
        AppStorage.setOrCreate(STORAGE_KEY_LOCALE_TAG, newConfig.language);
      }
    }
    if (newConfig.fontSizeScale !== undefined) {
      AppStorage.setOrCreate(
        STORAGE_KEY_FONT_SIZE_SCALE,
        this.clampFontSizeScale(newConfig.fontSizeScale)
      );
    }
    if (newConfig.hasPointerDevice !== undefined) {
      this.hasPointerDevice = Boolean(newConfig.hasPointerDevice);
      this.publishPointerDevice();
      this.scheduleInputDeviceRefresh();
    }
  }

  onWindowStageCreate(windowStage: window.WindowStage): void {
    hilog.info(DOMAIN, TAG, 'EntryAbility onWindowStageCreate');
    this.currentWindowStatus = window.WindowStatusType.UNDEFINED;
    this.layoutFullScreenActive = false;
    this.lastKnownFullscreenTopVp = 0;
    this.contentLoaded = false;
    this.windowDecorHidden = false;
    this.inFreeWindowMode = false;
    this.lastSafeAreaJson = '';
    this.lastTitleButtonRectJson = '';
    this.lastWindowEnvJson = '';
    this.lastPointerDeviceJson = '';
    this.startInputDeviceObserver();

    // Paint the native window background synchronously BEFORE loadContent to eliminate white cold-start flashes.
    const initialScheme = AppStorage.get<string>(STORAGE_KEY_COLOR_SCHEME) ?? 'dark';
    try {
      const syncWin = windowStage.getMainWindowSync();
      this.mainWindow = syncWin;
      AppStorage.setOrCreate(STORAGE_KEY_MAIN_WINDOW, syncWin);
      this.applyWindowBackgroundColor(syncWin, initialScheme);
      this.applySystemBarColors(initialScheme);
    } catch (err) {
      hilog.warn(DOMAIN, TAG, 'getMainWindowSync skipped: %{public}s', JSON.stringify(err));
    }

    windowStage.getMainWindow().then((win: window.Window) => {
      this.mainWindow = win;
      AppStorage.setOrCreate(STORAGE_KEY_MAIN_WINDOW, win);

      // Apply immersive full-screen on full/split windows and standard decor on floating windows.
      this.refreshFreeWindowMode(win);
      this.syncWindowStatus(win, true);
      const scheme = (AppStorage.get<string>(STORAGE_KEY_COLOR_SCHEME) ?? 'dark');
      this.applyWindowBackgroundColor(win, scheme);
      this.applySystemBarColors(scheme);

      win.on('avoidAreaChange', () => {
        this.refreshSafeAreaInsets(win);
      });

      try {
        win.on('windowStatusChange', (status: window.WindowStatusType) => {
          this.refreshFreeWindowMode(win);
          this.applyWindowStatus(win, status, true);
          this.syncPcWindowDecor(win);
          this.refreshSafeAreaInsets(win);
          this.scheduleInsetResync();
        });
      } catch (err) {
        hilog.warn(DOMAIN, TAG, 'windowStatusChange listener skipped: %{public}s', JSON.stringify(err));
      }

      try {
        win.on('freeWindowModeChange', (isFree: boolean) => {
          this.inFreeWindowMode = isFree;
          this.syncWindowStatus(win, true);
          this.syncPcWindowDecor(win);
          this.refreshSafeAreaInsets(win);
          this.scheduleInsetResync();
        });
      } catch (err) {
        hilog.warn(DOMAIN, TAG, 'freeWindowModeChange listener skipped: %{public}s', JSON.stringify(err));
      }

      try {
        win.on('windowTitleButtonRectChange', (rect: window.TitleButtonRect) => {
          this.refreshTitleButtonRect(win, rect);
        });
      } catch (err) {
        hilog.warn(DOMAIN, TAG, 'windowTitleButtonRectChange listener skipped: %{public}s', JSON.stringify(err));
      }

      try {
        win.on('windowSizeChange', () => {
          this.refreshSafeAreaInsets(win);
          if (this.windowDecorHidden) {
            this.refreshTitleButtonRect(win);
          }
        });
      } catch (err) {
        hilog.warn(DOMAIN, TAG, 'windowSizeChange listener skipped: %{public}s', JSON.stringify(err));
      }

      win.on('keyboardHeightChange', (heightPx: number) => {
        let heightVp = 0;
        if (heightPx > 0) {
          try {
            heightVp = Math.round(win.getUIContext().px2vp(heightPx));
          } catch {
            heightVp = Math.round(px2vp(heightPx));
          }
        }
        AppStorage.setOrCreate(STORAGE_KEY_KEYBOARD_HEIGHT, Math.max(0, heightVp));
      });
    }).catch((err: Object) => {
      hilog.error(DOMAIN, TAG, 'getMainWindow failed: %{public}s', JSON.stringify(err));
    });

    windowStage.loadContent('pages/Index', (err) => {
      if (err.code) {
        hilog.error(DOMAIN, TAG, 'Failed to load pages/Index: %{public}s', JSON.stringify(err));
        return;
      }
      hilog.info(DOMAIN, TAG, 'Loaded pages/Index successfully');
      this.contentLoaded = true;
      if (this.mainWindow) {
        this.syncWindowStatus(this.mainWindow, false);
        this.syncPcWindowDecor(this.mainWindow);
        this.refreshSafeAreaInsets(this.mainWindow);
        this.scheduleInsetResync();
      }
    });
  }

  onForeground(): void {
    const wasBackgrounded = this.backgroundEnteredAtMs > 0;
    const backgroundDurationMs = wasBackgrounded
      ? Math.max(0, Date.now() - this.backgroundEnteredAtMs)
      : 0;
    const expired = this.suspendDelayExpired;
    this.backgroundEnteredAtMs = 0;
    this.suspendDelayExpired = false;
    this.suspendDelayActualMs = 0;
    this.cancelBackgroundGrace();
    AppStorage.setOrCreate(STORAGE_KEY_APP_STATE, 'active');
    if (wasBackgrounded) {
      this.resumeSignalSeq += 1;
      const resumePayload: AppResumeSignalPayload = {
        seq: this.resumeSignalSeq,
        backgroundDurationMs: backgroundDurationMs,
        suspendDelayExpired: expired
      };
      hilog.info(
        DOMAIN,
        TAG,
        'App resumed from background (durationMs=%{public}d, suspendDelayExpired=%{public}s)',
        backgroundDurationMs,
        String(expired)
      );
      AppStorage.setOrCreate(STORAGE_KEY_RESUME_SIGNAL, JSON.stringify(resumePayload));
    }
    if (this.mainWindow) {
      this.syncWindowStatus(this.mainWindow, true);
      this.syncPcWindowDecor(this.mainWindow);
      this.refreshSafeAreaInsets(this.mainWindow);
      this.scheduleInsetResync();
    }
  }

  onBackground(): void {
    this.backgroundEnteredAtMs = Date.now();
    this.suspendDelayExpired = false;
    this.suspendDelayActualMs = 0;
    AppStorage.setOrCreate(STORAGE_KEY_APP_STATE, 'background');
    this.requestBackgroundGrace();
  }

  onMemoryLevel(level: AbilityConstant.MemoryLevel): void {
    let label = '';
    let severity = -1;
    if (level === AbilityConstant.MemoryLevel.MEMORY_LEVEL_MODERATE) {
      label = 'moderate';
      severity = 0;
    } else if (level === AbilityConstant.MemoryLevel.MEMORY_LEVEL_LOW) {
      label = 'low';
      severity = 1;
    } else if (level === AbilityConstant.MemoryLevel.MEMORY_LEVEL_CRITICAL) {
      label = 'critical';
      severity = 2;
    } else {
      return;
    }
    const now = Date.now();
    const isEscalation = severity > this.lastMemoryWarningSeverity;
    if (
      !isEscalation &&
      now >= this.lastMemoryWarningAtMs &&
      now - this.lastMemoryWarningAtMs < MEMORY_WARNING_THROTTLE_MS
    ) {
      return;
    }
    this.lastMemoryWarningAtMs = now;
    this.lastMemoryWarningSeverity = severity;
    this.memoryWarningSeq += 1;
    const payload: MemoryWarningSignalPayload = {
      seq: this.memoryWarningSeq,
      level: label,
      severity: severity
    };
    hilog.warn(DOMAIN, TAG, 'System memory pressure level=%{public}s (%{public}d)', label, severity);
    AppStorage.setOrCreate(STORAGE_KEY_MEMORY_WARNING, JSON.stringify(payload));
  }

  onDestroy(): void {
    this.clearInsetResyncTimer();
    this.stopInputDeviceObserver();
    this.cancelBackgroundGrace();
  }

  onWindowStageDestroy(): void {
    this.clearInsetResyncTimer();
    this.stopInputDeviceObserver();
    this.cancelBackgroundGrace();
    this.contentLoaded = false;
    this.windowDecorHidden = false;
    this.inFreeWindowMode = false;
    this.lastSafeAreaJson = '';
    this.lastTitleButtonRectJson = '';
    this.lastWindowEnvJson = '';
    this.lastPointerDeviceJson = '';
    this.publishDecorHiddenState();
    if (this.mainWindow) {
      try {
        this.mainWindow.off('avoidAreaChange');
        this.mainWindow.off('windowStatusChange');
        this.mainWindow.off('freeWindowModeChange');
        this.mainWindow.off('windowTitleButtonRectChange');
        this.mainWindow.off('windowSizeChange');
        this.mainWindow.off('keyboardHeightChange');
      } catch {
        // Ignore cleanup errors
      }
      this.mainWindow = null;
    }
  }

  private configureArkWebEngine(): void {
    if (!canIUse('SystemCapability.Web.Webview.Core')) {
      return;
    }
    try {
      const targetEngine =
        deviceInfo.sdkApiVersion >= 23
          ? webview.ArkWebEngineVersion.ARKWEB_EVERGREEN
          : webview.ArkWebEngineVersion.M132;
      webview.WebviewController.setActiveWebEngineVersion(targetEngine);
      hilog.info(
        DOMAIN,
        TAG,
        'ArkWeb active engine set to %{public}s',
        deviceInfo.sdkApiVersion >= 23 ? 'ARKWEB_EVERGREEN' : 'M132'
      );
    } catch (err) {
      hilog.warn(DOMAIN, TAG, 'setActiveWebEngineVersion skipped: %{public}s', JSON.stringify(err));
    }

    try {
      // Allow https://orca.harmony.local/ to reach paired LAN Orca desktops without Chromium PNA preflight blocks.
      webview.WebviewController.enablePrivateNetworkAccess(false);
    } catch (err) {
      hilog.warn(DOMAIN, TAG, 'enablePrivateNetworkAccess skipped: %{public}s', JSON.stringify(err));
    }

    try {
      // Pre-initialize ArkWeb engine during UIAbility cold start in parallel with ArkUI mounting.
      webview.WebviewController.initializeWebEngine();
      hilog.info(DOMAIN, TAG, 'ArkWeb engine pre-initialized');
    } catch (err) {
      hilog.warn(DOMAIN, TAG, 'initializeWebEngine skipped: %{public}s', JSON.stringify(err));
    }
  }

  private clearInsetResyncTimer(): void {
    if (this.insetResyncTimer !== -1) {
      clearTimeout(this.insetResyncTimer);
      this.insetResyncTimer = -1;
    }
  }

  private scheduleInsetResync(): void {
    this.clearInsetResyncTimer();
    this.insetResyncTimer = setTimeout(() => {
      this.insetResyncTimer = -1;
      if (!this.mainWindow) {
        return;
      }
      this.syncWindowStatus(this.mainWindow, false);
      this.syncPcWindowDecor(this.mainWindow);
      this.refreshSafeAreaInsets(this.mainWindow);
    }, WINDOW_INSET_RESYNC_DELAY_MS);
  }

  private isFreeformDecorDevice(): boolean {
    const devType = deviceInfo.deviceType;
    return devType === '2in1' || devType === 'tablet';
  }

  private refreshFreeWindowMode(win: window.Window): void {
    if (!this.isFreeformDecorDevice()) {
      this.inFreeWindowMode = false;
      return;
    }
    try {
      this.inFreeWindowMode = win.isInFreeWindowMode();
    } catch {
      // Fallback: 2in1 is always freeform; tablet falls back to false to avoid regular floating small-window collision.
      this.inFreeWindowMode = deviceInfo.deviceType === '2in1';
    }
  }

  private shouldHideWindowDecor(status: window.WindowStatusType): boolean {
    const devType = deviceInfo.deviceType;
    if (devType === '2in1') {
      return true;
    }
    if (devType === 'tablet') {
      return (
        this.inFreeWindowMode &&
        (status === window.WindowStatusType.FLOATING ||
          status === window.WindowStatusType.MAXIMIZE ||
          status === window.WindowStatusType.SPLIT_SCREEN)
      );
    }
    return false;
  }

  private publishDecorHiddenState(): void {
    AppStorage.setOrCreate(STORAGE_KEY_DECOR_HIDDEN, this.windowDecorHidden);
  }

  private publishWindowEnv(): void {
    const payload: WindowEnvPayload = {
      deviceType: deviceInfo.deviceType || 'phone',
      inFreeWindowMode: this.inFreeWindowMode,
      windowStatus: Number(this.currentWindowStatus),
      decorHidden: this.windowDecorHidden
    };
    const json = JSON.stringify(payload);
    if (json === this.lastWindowEnvJson) {
      return;
    }
    this.lastWindowEnvJson = json;
    AppStorage.setOrCreate(STORAGE_KEY_WINDOW_ENV, json);
  }

  private publishPointerDevice(): void {
    const payload: PointerDevicePayload = {
      hasPointerDevice: this.hasPointerDevice,
      hasMouseOrTouchpad: this.hasMouseOrTouchpad
    };
    const json = JSON.stringify(payload);
    if (json === this.lastPointerDeviceJson) {
      return;
    }
    this.lastPointerDeviceJson = json;
    AppStorage.setOrCreate(STORAGE_KEY_POINTER_DEVICE, json);
  }

  private clearInputDeviceTimer(): void {
    if (this.inputDeviceTimer !== -1) {
      clearTimeout(this.inputDeviceTimer);
      this.inputDeviceTimer = -1;
    }
  }

  private startInputDeviceObserver(): void {
    if (!canIUse('SystemCapability.MultimodalInput.Input.InputDevice')) {
      return;
    }
    if (!this.inputDeviceListenerRegistered) {
      try {
        inputDevice.on('change', this.inputDeviceChangeHandler);
        this.inputDeviceListenerRegistered = true;
      } catch (err) {
        hilog.warn(DOMAIN, TAG, 'inputDevice.on(change) skipped: %{public}s', JSON.stringify(err));
      }
    }
    this.scheduleInputDeviceRefresh();
  }

  private stopInputDeviceObserver(): void {
    this.clearInputDeviceTimer();
    this.inputDeviceRefreshSeq += 1;
    if (this.inputDeviceListenerRegistered) {
      this.inputDeviceListenerRegistered = false;
      try {
        inputDevice.off('change', this.inputDeviceChangeHandler);
      } catch (err) {
        hilog.warn(DOMAIN, TAG, 'inputDevice.off(change) skipped: %{public}s', JSON.stringify(err));
      }
    }
  }

  private scheduleInputDeviceRefresh(): void {
    if (!canIUse('SystemCapability.MultimodalInput.Input.InputDevice')) {
      return;
    }
    this.clearInputDeviceTimer();
    this.inputDeviceTimer = setTimeout(() => {
      this.inputDeviceTimer = -1;
      void this.refreshMouseOrTouchpadAsync();
    }, INPUT_DEVICE_DEBOUNCE_MS);
  }

  private async refreshMouseOrTouchpadAsync(): Promise<void> {
    const seq = ++this.inputDeviceRefreshSeq;
    let foundMouse = false;
    try {
      const ids: Array<number> = await inputDevice.getDeviceList();
      for (let i = 0; i < ids.length; i++) {
        if (seq !== this.inputDeviceRefreshSeq) {
          return;
        }
        try {
          const info = await inputDevice.getDeviceInfo(ids[i]);
          if (info && Array.isArray(info.sources)) {
            for (let j = 0; j < info.sources.length; j++) {
              const src = info.sources[j];
              if (src === 'mouse' || src === 'touchpad') {
                foundMouse = true;
                break;
              }
            }
          }
          if (foundMouse) {
            break;
          }
        } catch {
          // Skip transient removed device ID
        }
      }
    } catch (err) {
      hilog.warn(DOMAIN, TAG, 'refreshMouseOrTouchpadAsync skipped: %{public}s', JSON.stringify(err));
      return;
    }
    if (seq !== this.inputDeviceRefreshSeq) {
      return;
    }
    this.hasMouseOrTouchpad = foundMouse;
    if (foundMouse) {
      this.hasPointerDevice = true;
    }
    this.publishPointerDevice();
  }

  private applyDecorButtonStyle(win: window.Window, scheme: string): void {
    if (!this.contentLoaded || !this.windowDecorHidden || !this.isFreeformDecorDevice()) {
      return;
    }
    const colorMode =
      scheme === 'light'
        ? ConfigurationConstant.ColorMode.COLOR_MODE_LIGHT
        : ConfigurationConstant.ColorMode.COLOR_MODE_DARK;
    try {
      const style: window.DecorButtonStyle = {
        colorMode: colorMode,
        buttonBackgroundSize: 28,
        spacingBetweenButtons: 10,
        closeButtonRightMargin: 14
      };
      win.setDecorButtonStyle(style);
    } catch (err) {
      hilog.warn(DOMAIN, TAG, 'setDecorButtonStyle skipped: %{public}s', JSON.stringify(err));
    }
  }

  private refreshTitleButtonRect(win: window.Window, explicitRect?: window.TitleButtonRect): void {
    if (!this.windowDecorHidden) {
      const emptyPayload: TitleButtonRectPayload = {
        right: 0,
        top: 0,
        width: 0,
        height: 0,
        decorHidden: false
      };
      const emptyJson = JSON.stringify(emptyPayload);
      if (emptyJson === this.lastTitleButtonRectJson) {
        return;
      }
      this.lastTitleButtonRectJson = emptyJson;
      AppStorage.setOrCreate(STORAGE_KEY_TITLE_BUTTON_RECT, emptyJson);
      return;
    }
    let rawRect: window.TitleButtonRect | null = explicitRect ?? null;
    if (!rawRect) {
      try {
        rawRect = win.getTitleButtonRect();
      } catch (err) {
        hilog.warn(DOMAIN, TAG, 'getTitleButtonRect skipped: %{public}s', JSON.stringify(err));
      }
    }
    const payload: TitleButtonRectPayload = {
      right: rawRect && Number.isFinite(rawRect.right) ? Math.max(0, Math.round(rawRect.right)) : 0,
      top: rawRect && Number.isFinite(rawRect.top) ? Math.max(0, Math.round(rawRect.top)) : 0,
      width: rawRect && Number.isFinite(rawRect.width) ? Math.max(0, Math.round(rawRect.width)) : 0,
      height: rawRect && Number.isFinite(rawRect.height) ? Math.max(0, Math.round(rawRect.height)) : 0,
      decorHidden: true
    };
    const json = JSON.stringify(payload);
    if (json === this.lastTitleButtonRectJson) {
      return;
    }
    this.lastTitleButtonRectJson = json;
    if (hilog.isLoggable(DOMAIN, TAG, hilog.LogLevel.DEBUG)) {
      hilog.debug(DOMAIN, TAG, 'TitleButtonRect vp: %{public}s', json);
    }
    AppStorage.setOrCreate(STORAGE_KEY_TITLE_BUTTON_RECT, json);
  }

  private syncPcWindowDecor(win: window.Window): void {
    if (!this.contentLoaded || !this.isFreeformDecorDevice()) {
      return;
    }
    const prevDecorHidden = this.windowDecorHidden;
    this.refreshFreeWindowMode(win);
    const shouldHide = this.shouldHideWindowDecor(this.currentWindowStatus);
    try {
      win.setWindowDecorVisible(!shouldHide);
      this.windowDecorHidden = shouldHide;
      if (shouldHide) {
        try {
          win.setWindowDecorHeight(PC_DECOR_HEIGHT_VP);
        } catch (heightErr) {
          hilog.warn(DOMAIN, TAG, 'setWindowDecorHeight skipped: %{public}s', JSON.stringify(heightErr));
        }
        const scheme = AppStorage.get<string>(STORAGE_KEY_COLOR_SCHEME) ?? 'dark';
        this.applyDecorButtonStyle(win, scheme);
      } else if (prevDecorHidden) {
        // Restore transparent system bars when leaving free-window / PC mode so multitasking cards have no black top strip.
        const scheme = AppStorage.get<string>(STORAGE_KEY_COLOR_SCHEME) ?? 'dark';
        this.applySystemBarColors(scheme);
      }
    } catch (err) {
      this.windowDecorHidden = false;
      hilog.warn(DOMAIN, TAG, 'setWindowDecorVisible skipped: %{public}s', JSON.stringify(err));
    }
    this.publishDecorHiddenState();
    this.publishWindowEnv();
    this.refreshTitleButtonRect(win);
  }

  private applyLayoutFullScreenPolicy(win: window.Window, shouldFullScreen: boolean): void {
    win.setWindowLayoutFullScreen(shouldFullScreen).then(() => {
      if (this.mainWindow !== win) {
        return;
      }
      this.layoutFullScreenActive = shouldFullScreen;
      this.refreshSafeAreaInsets(win);
    }).catch(() => {
      if (this.mainWindow === win) {
        this.refreshSafeAreaInsets(win);
      }
    });
  }

  private applyWindowStatus(
    win: window.Window,
    status: window.WindowStatusType,
    forceLayoutPolicy: boolean
  ): void {
    const statusChanged = this.currentWindowStatus !== status;
    this.currentWindowStatus = status;
    if (statusChanged) {
      AppStorage.setOrCreate(STORAGE_KEY_WINDOW_STATUS_CHANGE_AT, Date.now());
    }
    const isFloating = status === window.WindowStatusType.FLOATING;
    const shouldFullScreen = !isFloating && !this.shouldHideWindowDecor(status);
    if (forceLayoutPolicy || statusChanged) {
      this.applyLayoutFullScreenPolicy(win, shouldFullScreen);
      if (statusChanged && !this.windowDecorHidden) {
        const scheme = AppStorage.get<string>(STORAGE_KEY_COLOR_SCHEME) ?? 'dark';
        this.applySystemBarColors(scheme);
      }
    }
    this.publishWindowEnv();
  }

  private syncWindowStatus(win: window.Window, forceLayoutPolicy: boolean): void {
    try {
      const status = win.getWindowStatus();
      this.applyWindowStatus(win, status, forceLayoutPolicy);
    } catch {
      if (forceLayoutPolicy) {
        this.applyLayoutFullScreenPolicy(win, true);
      }
    }
  }

  private captureDeepLinkFromWant(want: Want): void {
    let uri = want.uri ?? '';
    if ((!uri || !uri.startsWith('orca://')) && want.parameters) {
      const targetUri = want.parameters['targetUri'];
      if (typeof targetUri === 'string' && targetUri.startsWith('orca://')) {
        uri = targetUri;
      }
    }
    if (uri && uri.startsWith('orca://')) {
      hilog.info(DOMAIN, TAG, 'Captured deep link: %{public}s', uri);
      AppStorage.setOrCreate(STORAGE_KEY_DEEP_LINK, uri);
    }
  }

  private captureNotificationTapFromWant(want: Want): void {
    if (!want.parameters) {
      return;
    }
    const raw = want.parameters['orcaNotificationTap'];
    if (typeof raw === 'string' && raw.length > 0) {
      hilog.info(DOMAIN, TAG, 'Captured notification tap payload');
      AppStorage.setOrCreate(STORAGE_KEY_NOTIFICATION_TAP, raw);
    }
  }

  private applyWindowBackgroundColor(win: window.Window, scheme: string): void {
    const bgColor = scheme === 'light' ? LIGHT_BOOT_BG_COLOR : DARK_BOOT_BG_COLOR;
    try {
      win.setWindowBackgroundColor(bgColor);
    } catch (err) {
      hilog.warn(DOMAIN, TAG, 'setWindowBackgroundColor failed: %{public}s', JSON.stringify(err));
    }
  }

  private applySystemBarColors(scheme: string): void {
    if (!this.mainWindow) {
      return;
    }
    this.applyWindowBackgroundColor(this.mainWindow, scheme);
    const isLight = scheme === 'light';
    const sysBarProps: window.SystemBarProperties = {
      statusBarColor: '#00000000',
      navigationBarColor: '#00000000',
      statusBarContentColor: isLight ? '#111111' : '#FFFFFF',
      navigationBarContentColor: isLight ? '#111111' : '#FFFFFF'
    };
    this.mainWindow.setWindowSystemBarProperties(sysBarProps).catch(() => {});
    this.applyDecorButtonStyle(this.mainWindow, scheme);
  }

  private refreshSafeAreaInsets(win: window.Window): void {
    try {
      const sysArea = win.getWindowAvoidArea(window.AvoidAreaType.TYPE_SYSTEM);
      const navArea = win.getWindowAvoidArea(window.AvoidAreaType.TYPE_NAVIGATION_INDICATOR);
      const cutoutArea = win.getWindowAvoidArea(window.AvoidAreaType.TYPE_CUTOUT);

      const topPx = Math.max(sysArea.topRect.height, cutoutArea.topRect.height);
      const bottomPx = Math.max(sysArea.bottomRect.height, navArea.bottomRect.height);
      const leftPx = Math.max(sysArea.leftRect.width, cutoutArea.leftRect.width);
      const rightPx = Math.max(sysArea.rightRect.width, cutoutArea.rightRect.width);

      const uiContext = win.getUIContext();
      let topVp = Math.round(uiContext.px2vp(topPx));
      const rightVp = Math.round(uiContext.px2vp(rightPx));
      const bottomVp = Math.round(uiContext.px2vp(bottomPx));
      const leftVp = Math.round(uiContext.px2vp(leftPx));

      const isFloating = this.currentWindowStatus === window.WindowStatusType.FLOATING;
      if (this.windowDecorHidden || (isFloating && !this.layoutFullScreenActive)) {
        topVp = 0;
      } else if (topVp > 0) {
        this.lastKnownFullscreenTopVp = topVp;
      } else if (
        this.layoutFullScreenActive &&
        (this.currentWindowStatus === window.WindowStatusType.FULL_SCREEN ||
          this.currentWindowStatus === window.WindowStatusType.UNDEFINED) &&
        this.lastKnownFullscreenTopVp > 0
      ) {
        topVp = this.lastKnownFullscreenTopVp;
      }

      const insets: SafeAreaInsetsPayload = {
        top: topVp,
        right: rightVp,
        bottom: bottomVp,
        left: leftVp
      };
      const json = JSON.stringify(insets);
      if (json === this.lastSafeAreaJson) {
        return;
      }
      this.lastSafeAreaJson = json;
      if (hilog.isLoggable(DOMAIN, TAG, hilog.LogLevel.DEBUG)) {
        hilog.debug(DOMAIN, TAG, 'SafeAreaInsets vp: %{public}s', json);
      }
      AppStorage.setOrCreate(STORAGE_KEY_SAFE_AREA, json);
    } catch (err) {
      hilog.warn(DOMAIN, TAG, 'refreshSafeAreaInsets failed: %{public}s', JSON.stringify(err));
    }
  }

  private requestBackgroundGrace(): void {
    this.cancelBackgroundGrace();
    try {
      const info = backgroundTaskManager.requestSuspendDelay(
        'Orcea background connection grace and pending sync',
        () => {
          this.suspendDelayExpired = true;
          hilog.info(
            DOMAIN,
            TAG,
            'Transient suspend delay expiring (actualDelayTime=%{public}d); releasing',
            this.suspendDelayActualMs
          );
          this.cancelBackgroundGrace();
        }
      );
      this.suspendDelayId = info.requestId;
      this.suspendDelayActualMs = info.actualDelayTime;
      hilog.info(
        DOMAIN,
        TAG,
        'Acquired transient suspend delay requestId=%{public}d actualDelayTime=%{public}d',
        info.requestId,
        info.actualDelayTime
      );
    } catch (err) {
      hilog.warn(DOMAIN, TAG, 'requestSuspendDelay skipped: %{public}s', JSON.stringify(err));
      this.suspendDelayId = null;
    }
  }

  private cancelBackgroundGrace(): void {
    if (this.suspendDelayId === null) {
      return;
    }
    const id = this.suspendDelayId;
    this.suspendDelayId = null;
    try {
      backgroundTaskManager.cancelSuspendDelay(id);
      hilog.info(DOMAIN, TAG, 'Released transient suspend delay requestId=%{public}d', id);
    } catch (err) {
      hilog.warn(DOMAIN, TAG, 'cancelSuspendDelay failed: %{public}s', JSON.stringify(err));
    }
  }
}
