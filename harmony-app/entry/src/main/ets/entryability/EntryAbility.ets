import { AbilityConstant, Configuration, ConfigurationConstant, UIAbility, Want } from '@kit.AbilityKit';
import { window } from '@kit.ArkUI';
import { backgroundTaskManager } from '@kit.BackgroundTasksKit';
import { hilog } from '@kit.PerformanceAnalysisKit';
import { SafeAreaInsetsPayload } from '../bridge/BridgeTypes';

const TAG = 'OrcaEntryAbility';
const DOMAIN = 0x0000;

export const STORAGE_KEY_SAFE_AREA = 'orcaSafeAreaInsets';
export const STORAGE_KEY_KEYBOARD_HEIGHT = 'orcaKeyboardHeight';
export const STORAGE_KEY_COLOR_SCHEME = 'orcaColorScheme';
export const STORAGE_KEY_DEEP_LINK = 'orcaDeepLink';
export const STORAGE_KEY_NOTIFICATION_TAP = 'orcaNotificationTap';
export const STORAGE_KEY_APP_STATE = 'orcaAppState';
export const STORAGE_KEY_MAIN_WINDOW = 'orcaMainWindow';

export default class EntryAbility extends UIAbility {
  private mainWindow: window.Window | null = null;
  private suspendDelayId: number | null = null;

  onCreate(want: Want, _launchParam: AbilityConstant.LaunchParam): void {
    hilog.info(DOMAIN, TAG, 'EntryAbility onCreate');
    AppStorage.setOrCreate(STORAGE_KEY_SAFE_AREA, JSON.stringify({
      top: 0,
      right: 0,
      bottom: 0,
      left: 0
    } as SafeAreaInsetsPayload));
    AppStorage.setOrCreate(STORAGE_KEY_KEYBOARD_HEIGHT, 0);
    AppStorage.setOrCreate(STORAGE_KEY_APP_STATE, 'active');

    const colorMode = this.context.config.colorMode;
    const scheme =
      colorMode === ConfigurationConstant.ColorMode.COLOR_MODE_LIGHT ? 'light' : 'dark';
    AppStorage.setOrCreate(STORAGE_KEY_COLOR_SCHEME, scheme);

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
      const scheme =
        newConfig.colorMode === ConfigurationConstant.ColorMode.COLOR_MODE_LIGHT ? 'light' : 'dark';
      AppStorage.setOrCreate(STORAGE_KEY_COLOR_SCHEME, scheme);
      this.applySystemBarColors(scheme);
    }
  }

  onWindowStageCreate(windowStage: window.WindowStage): void {
    hilog.info(DOMAIN, TAG, 'EntryAbility onWindowStageCreate');
    windowStage.getMainWindow().then((win: window.Window) => {
      this.mainWindow = win;
      AppStorage.setOrCreate(STORAGE_KEY_MAIN_WINDOW, win);

      // Immersive full-screen window so Web SPA controls status/navigation safe-area insets.
      win.setWindowLayoutFullScreen(true).catch(() => {});
      const scheme = (AppStorage.get<string>(STORAGE_KEY_COLOR_SCHEME) ?? 'dark');
      this.applySystemBarColors(scheme);

      win.on('avoidAreaChange', () => {
        this.refreshSafeAreaInsets(win);
      });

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
      if (this.mainWindow) {
        this.refreshSafeAreaInsets(this.mainWindow);
      }
    });
  }

  onForeground(): void {
    this.cancelBackgroundGrace();
    AppStorage.setOrCreate(STORAGE_KEY_APP_STATE, 'active');
  }

  onBackground(): void {
    AppStorage.setOrCreate(STORAGE_KEY_APP_STATE, 'background');
    this.requestBackgroundGrace();
  }

  onDestroy(): void {
    this.cancelBackgroundGrace();
  }

  onWindowStageDestroy(): void {
    this.cancelBackgroundGrace();
    if (this.mainWindow) {
      try {
        this.mainWindow.off('avoidAreaChange');
        this.mainWindow.off('keyboardHeightChange');
      } catch {
        // Ignore cleanup errors
      }
      this.mainWindow = null;
    }
  }

  private captureDeepLinkFromWant(want: Want): void {
    const uri = want.uri;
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

  private applySystemBarColors(scheme: string): void {
    if (!this.mainWindow) {
      return;
    }
    const isLight = scheme === 'light';
    const sysBarProps: window.SystemBarProperties = {
      statusBarColor: '#00000000',
      navigationBarColor: '#00000000',
      statusBarContentColor: isLight ? '#111111' : '#FFFFFF',
      navigationBarContentColor: isLight ? '#111111' : '#FFFFFF'
    };
    this.mainWindow.setWindowSystemBarProperties(sysBarProps).catch(() => {});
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
      const topVp = Math.round(uiContext.px2vp(topPx));
      const rightVp = Math.round(uiContext.px2vp(rightPx));
      const bottomVp = Math.round(uiContext.px2vp(bottomPx));
      const leftVp = Math.round(uiContext.px2vp(leftPx));

      const insets: SafeAreaInsetsPayload = {
        top: topVp,
        right: rightVp,
        bottom: bottomVp,
        left: leftVp
      };
      hilog.info(DOMAIN, TAG, 'SafeAreaInsets vp: %{public}s', JSON.stringify(insets));
      AppStorage.setOrCreate(STORAGE_KEY_SAFE_AREA, JSON.stringify(insets));
    } catch (err) {
      hilog.warn(DOMAIN, TAG, 'refreshSafeAreaInsets failed: %{public}s', JSON.stringify(err));
    }
  }

  private requestBackgroundGrace(): void {
    this.cancelBackgroundGrace();
    try {
      const info = backgroundTaskManager.requestSuspendDelay(
        'Orca background connection grace and pending sync',
        () => {
          hilog.info(DOMAIN, TAG, 'Transient suspend delay expiring; releasing');
          this.cancelBackgroundGrace();
        }
      );
      this.suspendDelayId = info.requestId;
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
