import { common, ConfigurationConstant, Want } from '@kit.AbilityKit';
import { url } from '@kit.ArkTS';
import { window } from '@kit.ArkUI';
import { deviceInfo } from '@kit.BasicServicesKit';
import { i18n } from '@kit.LocalizationKit';
import { netBoost, netHandover } from '@kit.NetworkBoostKit';
import { connection, http } from '@kit.NetworkKit';
import { rcp } from '@kit.RemoteCommunicationKit';
import { vibrator } from '@kit.SensorServiceKit';
import { hilog } from '@kit.PerformanceAnalysisKit';
import {
  BridgeEventEmitter,
  CancelRequestPayload,
  CloudFetchResponsePayload,
  ColorSchemePayload,
  ConnectionRevivalPayload,
  DragRegionRectPayload,
  IpPayload,
  LocaleEntryPayload,
  NetworkStatePayload,
  OkPayload,
  OpenedPayload,
  RelayResolveResponsePayload
} from './BridgeTypes';

const TAG = 'OrcaSystemBridge';
const DOMAIN = 0x0000;
const HAPTIC_COOLDOWN_MS = 50;
const REVIVAL_THROTTLE_MS = 1200;
const RELAY_RESOLVE_DEFAULT_TIMEOUT_MS = 5000;
const RELAY_RESOLVE_MIN_TIMEOUT_MS = 1000;
const RELAY_RESOLVE_MAX_TIMEOUT_MS = 30000;
const RELAY_RESOLVE_MAX_REQUEST_BODY_LENGTH = 16 * 1024;
const CLOUD_FETCH_DEFAULT_TIMEOUT_MS = 10000;
const CLOUD_FETCH_MAX_REQUEST_BODY_LENGTH = 1100 * 1024;
const CLOUD_FETCH_MAX_HEADER_VALUE_LENGTH = 4096;
const MAX_TRACKED_CANCELLED_IDS = 128;

/**
 * Bridges HarmonyOS NEXT system services: Vibrator haptics, KeepScreenOn, external links,
 * App Settings, NetworkKit state + live change listener, LocalizationKit i18n, and device info.
 */
export class SystemBridge {
  private context: common.UIAbilityContext;
  private emitEvent: BridgeEventEmitter;
  private mainWindow: window.Window | null = null;
  private netCon: connection.NetConnection | null = null;
  private handoverObserverStarted: boolean = false;
  private lastEmittedNetworkSignature: string = '';
  private networkDebounceTimer: number = -1;
  private wasNetworkOffline: boolean = false;
  private lastRevivalEmitAtMs: number = 0;
  private lastRevivalReason: string = '';
  private systemPreferenceOverride: string = 'system';
  private lastSystemColorScheme: string = 'dark';
  private windowDecorHidden: boolean = false;
  private inFreeWindowMode: boolean = false;
  private windowStatus: window.WindowStatusType = window.WindowStatusType.UNDEFINED;
  private lastWindowStatusChangeAtMs: number = 0;
  private dragRegions: Array<DragRegionRectPayload> = [];
  private rcpSession: rcp.Session | null = null;
  private rcpUnavailable: boolean = false;
  private inFlightRcpRequests: Map<string, rcp.Request> = new Map();
  private inFlightHttpRequests: Map<string, http.HttpRequest> = new Map();
  private cancelledRequestIds: Set<string> = new Set();
  private readonly handoverHandler = (info: netHandover.HandoverInfo): void => {
    if (info.handoverComplete !== undefined) {
      hilog.info(DOMAIN, TAG, 'NetworkBoost handover completed; refreshing network state');
      this.clearNetworkDebounceTimer();
      this.lastEmittedNetworkSignature = '';
      this.emitNetworkStateIfChanged(true);
    }
  };

  constructor(context: common.UIAbilityContext, emitEvent: BridgeEventEmitter) {
    this.context = context;
    this.emitEvent = emitEvent;
    const savedPref = AppStorage.get<string>('orcaAppearancePreference');
    if (savedPref === 'light' || savedPref === 'dark' || savedPref === 'system') {
      this.systemPreferenceOverride = savedPref;
    }
    const savedSystemScheme = AppStorage.get<string>('orcaSystemColorScheme');
    if (savedSystemScheme === 'light' || savedSystemScheme === 'dark') {
      this.lastSystemColorScheme = savedSystemScheme;
    } else {
      this.lastSystemColorScheme =
        context.config.colorMode === ConfigurationConstant.ColorMode.COLOR_MODE_DARK
          ? 'dark'
          : 'light';
    }
  }

  private lastHapticAtMs: number = 0;

  recordSystemColorScheme(scheme: string): void {
    const normalized = scheme === 'light' ? 'light' : 'dark';
    if (this.systemPreferenceOverride === 'system') {
      this.lastSystemColorScheme = normalized;
    }
  }

  setMainWindow(win: window.Window | null): void {
    this.mainWindow = win;
  }

  updateWindowEnvState(inFreeWindowMode: boolean, windowStatus: number, decorHidden: boolean): void {
    if (this.windowStatus !== (windowStatus as window.WindowStatusType)) {
      this.lastWindowStatusChangeAtMs = Date.now();
    }
    this.inFreeWindowMode = inFreeWindowMode;
    this.windowStatus = windowStatus as window.WindowStatusType;
    this.windowDecorHidden = decorHidden;
    if (!decorHidden || !this.canDragOrMaximizeWindow()) {
      this.dragRegions = [];
    }
  }

  noteWindowStatusChanged(timestampMs: number): void {
    if (Number.isFinite(timestampMs) && timestampMs > this.lastWindowStatusChangeAtMs) {
      this.lastWindowStatusChangeAtMs = timestampMs;
    }
  }

  setWindowDragRegions(regions: Array<DragRegionRectPayload>): void {
    this.dragRegions = regions;
  }

  private canDragOrMaximizeWindow(): boolean {
    if (!this.windowDecorHidden) {
      return false;
    }
    const isFree = this.inFreeWindowMode || deviceInfo.deviceType === '2in1';
    if (!isFree) {
      return false;
    }
    return (
      this.windowStatus === window.WindowStatusType.FLOATING ||
      this.windowStatus === window.WindowStatusType.MAXIMIZE ||
      this.windowStatus === window.WindowStatusType.SPLIT_SCREEN
    );
  }

  canStartNativeTouchMove(): boolean {
    return this.dragRegions.length > 0 && this.canDragOrMaximizeWindow();
  }

  isPointInDragRegion(xVp: number, yVp: number): boolean {
    if (!this.canStartNativeTouchMove()) {
      return false;
    }
    for (let i = 0; i < this.dragRegions.length; i++) {
      const r = this.dragRegions[i];
      if (xVp >= r.x && xVp <= r.x + r.width && yVp >= r.y && yVp <= r.y + r.height) {
        return true;
      }
    }
    return false;
  }

  getDeviceModel(): string {
    return deviceInfo.marketName || deviceInfo.productModel || 'HarmonyOS';
  }

  getOsVersion(): string {
    return deviceInfo.osFullName || 'HarmonyOS NEXT';
  }

  // ---- Haptics ----

  private resolvePresetHaptic(kind: string): vibrator.VibratePreset {
    if (kind === 'heavyImpact') {
      return {
        type: 'preset',
        effectId: vibrator.HapticFeedback.EFFECT_HARD,
        count: 1,
        intensity: 100
      };
    }
    if (kind === 'mediumImpact') {
      return {
        type: 'preset',
        effectId: vibrator.HapticFeedback.EFFECT_SHARP,
        count: 1,
        intensity: 85
      };
    }
    if (kind === 'success') {
      return {
        type: 'preset',
        effectId: vibrator.HapticFeedback.EFFECT_NOTICE_SUCCESS,
        count: 1,
        intensity: 90
      };
    }
    if (kind === 'warning') {
      return {
        type: 'preset',
        effectId: vibrator.HapticFeedback.EFFECT_NOTICE_WARNING,
        count: 1,
        intensity: 90
      };
    }
    if (kind === 'error') {
      return {
        type: 'preset',
        effectId: vibrator.HapticFeedback.EFFECT_NOTICE_FAILURE,
        count: 1,
        intensity: 100
      };
    }
    if (kind === 'lightImpact') {
      return {
        type: 'preset',
        effectId: vibrator.HapticFeedback.EFFECT_SOFT,
        count: 1,
        intensity: 90
      };
    }
    if (kind === 'snap') {
      return {
        type: 'preset',
        effectId: vibrator.HapticFeedback.EFFECT_SHARP,
        count: 1,
        intensity: 68
      };
    }
    if (kind === 'edgeBump') {
      return {
        type: 'preset',
        effectId: vibrator.HapticFeedback.EFFECT_SHARP,
        count: 1,
        intensity: 58
      };
    }
    if (kind === 'step') {
      return {
        type: 'preset',
        effectId: vibrator.HapticFeedback.EFFECT_SOFT,
        count: 1,
        intensity: 52
      };
    }
    return {
      type: 'preset',
      effectId: vibrator.HapticFeedback.EFFECT_SOFT,
      count: 1,
      intensity: 72
    };
  }

  triggerHaptic(kind: string): void {
    const now = Date.now();
    if (now >= this.lastHapticAtMs && now - this.lastHapticAtMs < HAPTIC_COOLDOWN_MS) {
      return;
    }
    this.lastHapticAtMs = now;
    const isNotificationKind = kind === 'success' || kind === 'warning' || kind === 'error';
    const attr: vibrator.VibrateAttribute = {
      id: 0,
      usage: isNotificationKind ? 'notification' : 'touch'
    };
    try {
      const preset = this.resolvePresetHaptic(kind);
      if (vibrator.isSupportEffectSync(preset.effectId)) {
        vibrator.startVibration(preset, attr).catch(() => {});
        return;
      }
    } catch {
      // Fall back to timed vibration below
    }
    try {
      let durationMs = 9;
      if (kind === 'heavyImpact' || kind === 'error') {
        durationMs = 24;
      } else if (kind === 'mediumImpact' || kind === 'success' || kind === 'warning') {
        durationMs = 15;
      } else if (kind === 'lightImpact') {
        durationMs = 12;
      } else if (kind === 'snap') {
        durationMs = 10;
      } else if (kind === 'edgeBump') {
        durationMs = 8;
      } else if (kind === 'step') {
        durationMs = 6;
      }
      const effect: vibrator.VibrateTime = {
        type: 'time',
        duration: durationMs
      };
      vibrator.startVibration(effect, attr).catch(() => {});
    } catch {
      // Best-effort vibration
    }
  }

  // ---- Keep Screen On & Theme ----

  setKeepScreenOn(enabled: boolean): void {
    if (!this.mainWindow) {
      return;
    }
    this.mainWindow.setWindowKeepScreenOn(enabled).catch((err: Object) => {
      hilog.warn(DOMAIN, TAG, 'setWindowKeepScreenOn failed: %{public}s', JSON.stringify(err));
    });
  }

  startWindowMoving(): void {
    if (!this.mainWindow || !this.canDragOrMaximizeWindow()) {
      return;
    }
    try {
      this.mainWindow.startMoving().catch((err: Object) => {
        hilog.warn(DOMAIN, TAG, 'startMoving failed: %{public}s', JSON.stringify(err));
      });
    } catch (err) {
      hilog.warn(DOMAIN, TAG, 'startMoving skipped: %{public}s', JSON.stringify(err));
    }
  }

  toggleWindowMaximize(): void {
    if (!this.mainWindow) {
      return;
    }
    // On 2in1 PC, AceAppBar (hidden-decor container) already handles double-click maximize/recover natively.
    // Calling maximize/recover again here bounces a just-maximized window straight back via recover().
    if (deviceInfo.deviceType === '2in1') {
      return;
    }
    const now = Date.now();
    if (
      this.lastWindowStatusChangeAtMs > 0 &&
      now >= this.lastWindowStatusChangeAtMs &&
      now - this.lastWindowStatusChangeAtMs < 650
    ) {
      hilog.info(
        DOMAIN,
        TAG,
        'Skipped toggleWindowMaximize: system already changed window status %{public}dms ago',
        now - this.lastWindowStatusChangeAtMs
      );
      return;
    }
    let liveFree = this.inFreeWindowMode;
    try {
      if (deviceInfo.deviceType === 'tablet') {
        liveFree = this.mainWindow.isInFreeWindowMode();
      }
    } catch {
      liveFree = this.inFreeWindowMode;
    }
    if (!liveFree || !this.windowDecorHidden) {
      return;
    }
    try {
      const status = this.mainWindow.getWindowStatus();
      if (
        status === window.WindowStatusType.MAXIMIZE ||
        status === window.WindowStatusType.FULL_SCREEN
      ) {
        this.lastWindowStatusChangeAtMs = now;
        this.mainWindow.recover().catch((err: Object) => {
          hilog.warn(DOMAIN, TAG, 'window.recover failed: %{public}s', JSON.stringify(err));
        });
      } else if (
        status === window.WindowStatusType.FLOATING ||
        status === window.WindowStatusType.SPLIT_SCREEN
      ) {
        this.lastWindowStatusChangeAtMs = now;
        this.mainWindow
          .maximize(window.MaximizePresentation.EXIT_IMMERSIVE)
          .catch((err: Object) => {
            hilog.warn(DOMAIN, TAG, 'window.maximize failed: %{public}s', JSON.stringify(err));
          });
      }
    } catch (err) {
      hilog.warn(DOMAIN, TAG, 'toggleWindowMaximize skipped: %{public}s', JSON.stringify(err));
    }
  }

  setAppColorScheme(preference: string): string {
    const normalizedPref =
      preference === 'light' || preference === 'dark' ? preference : 'system';
    this.systemPreferenceOverride = normalizedPref;
    AppStorage.setOrCreate('orcaAppearancePreference', normalizedPref);

    let targetMode = ConfigurationConstant.ColorMode.COLOR_MODE_NOT_SET;
    if (normalizedPref === 'light') {
      targetMode = ConfigurationConstant.ColorMode.COLOR_MODE_LIGHT;
    } else if (normalizedPref === 'dark') {
      targetMode = ConfigurationConstant.ColorMode.COLOR_MODE_DARK;
    }
    try {
      this.context.getApplicationContext().setColorMode(targetMode);
    } catch (err) {
      hilog.warn(DOMAIN, TAG, 'setColorMode failed: %{public}s', JSON.stringify(err));
    }

    let effectiveScheme: string;
    if (normalizedPref === 'light') {
      effectiveScheme = 'light';
    } else if (normalizedPref === 'dark') {
      effectiveScheme = 'dark';
    } else {
      // Do NOT read `this.context.config.colorMode` synchronously right after `setColorMode(NOT_SET)`,
      // because the configuration reset completes asynchronously and still reflects the previous override.
      // Use the recorded real OS color scheme immediately; EntryAbility.onConfigurationUpdate will emit
      // any subsequent OS color change once the async update lands.
      const storedSystem = AppStorage.get<string>('orcaSystemColorScheme');
      if (storedSystem === 'light' || storedSystem === 'dark') {
        effectiveScheme = storedSystem;
      } else {
        effectiveScheme = this.lastSystemColorScheme;
      }
      this.lastSystemColorScheme = effectiveScheme;
    }

    AppStorage.setOrCreate('orcaColorScheme', effectiveScheme);
    if (this.mainWindow) {
      const isLight = effectiveScheme === 'light';
      try {
        this.mainWindow.setWindowBackgroundColor(isLight ? '#FFFFFF' : '#0A0A0A');
      } catch {
        // Ignore window background errors on unsupported window states
      }
      const sysBarProps: window.SystemBarProperties = {
        statusBarColor: '#00000000',
        navigationBarColor: '#00000000',
        statusBarContentColor: isLight ? '#111111' : '#FFFFFF',
        navigationBarContentColor: isLight ? '#111111' : '#FFFFFF'
      };
      this.mainWindow.setWindowSystemBarProperties(sysBarProps).catch(() => {});
      if (this.windowDecorHidden) {
        try {
          const decorStyle: window.DecorButtonStyle = {
            colorMode: isLight
              ? ConfigurationConstant.ColorMode.COLOR_MODE_LIGHT
              : ConfigurationConstant.ColorMode.COLOR_MODE_DARK,
            buttonBackgroundSize: 28,
            spacingBetweenButtons: 10,
            closeButtonRightMargin: 14
          };
          this.mainWindow.setDecorButtonStyle(decorStyle);
        } catch {
          // Ignore when window decor is not active
        }
      }
    }
    if (normalizedPref === 'system') {
      const payload: ColorSchemePayload = { colorScheme: effectiveScheme };
      this.emitEvent('colorSchemeChange', JSON.stringify(payload));
    }
    return effectiveScheme;
  }

  // ---- External Links & Settings ----

  private static readonly ALLOWED_EXTERNAL_URL_SCHEME_RE: RegExp = /^(https?|mailto|orca):/i;

  async openExternalUrl(rawUrl: string): Promise<OpenedPayload> {
    const trimmed = rawUrl.trim();
    if (trimmed.length === 0 || !SystemBridge.ALLOWED_EXTERNAL_URL_SCHEME_RE.test(trimmed)) {
      hilog.warn(DOMAIN, TAG, 'openExternalUrl refused disallowed scheme: %{public}s', trimmed);
      return { opened: false };
    }
    try {
      await this.context.openLink(trimmed, { appLinkingOnly: false });
      return { opened: true };
    } catch (openLinkErr) {
      hilog.info(
        DOMAIN,
        TAG,
        'openLink fallback to startAbility for %{public}s: %{public}s',
        trimmed,
        JSON.stringify(openLinkErr)
      );
    }
    const isWebHttp =
      trimmed.startsWith('http://') ||
      trimmed.startsWith('https://') ||
      trimmed.startsWith('HTTP://') ||
      trimmed.startsWith('HTTPS://');
    try {
      const want: Want = isWebHttp
        ? {
            action: 'ohos.want.action.viewData',
            entities: ['entity.system.browsable'],
            uri: trimmed
          }
        : {
            action: 'ohos.want.action.viewData',
            uri: trimmed
          };
      await this.context.startAbility(want);
      return { opened: true };
    } catch (err) {
      hilog.warn(DOMAIN, TAG, 'openExternalUrl failed for %{public}s: %{public}s', trimmed, JSON.stringify(err));
      return { opened: false };
    }
  }

  async moveToBackground(): Promise<OkPayload> {
    try {
      await this.context.moveAbilityToBackground();
      return { ok: true };
    } catch (err) {
      hilog.warn(DOMAIN, TAG, 'moveAbilityToBackground failed: %{public}s', JSON.stringify(err));
      return { ok: false, reason: 'failed' };
    }
  }

  async openAppSettings(): Promise<OpenedPayload> {
    try {
      const params: Record<string, Object> = {
        'pushParams': this.context.applicationInfo.name
      };
      const want: Want = {
        bundleName: 'com.huawei.hmos.settings',
        abilityName: 'com.huawei.hmos.settings.MainAbility',
        uri: 'application_info_entry',
        parameters: params
      };
      await this.context.startAbility(want);
      return { opened: true };
    } catch (err) {
      hilog.warn(DOMAIN, TAG, 'openAppSettings failed: %{public}s', JSON.stringify(err));
      return { opened: false };
    }
  }

  // ---- Localization ----

  getLocales(): LocaleEntryPayload[] {
    const out: LocaleEntryPayload[] = [];
    try {
      const langs = i18n.System.getPreferredLanguageList();
      for (let i = 0; i < langs.length; i++) {
        const tag = langs[i];
        const parts = tag.split('-');
        const languageCode = parts.length > 0 ? parts[0] : 'zh';
        const regionCode = parts.length > 1 ? parts[parts.length - 1] : null;
        out.push({
          languageTag: tag,
          languageCode: languageCode,
          regionCode: regionCode,
          textDirection: i18n.isRTL(tag) ? 'rtl' : 'ltr'
        });
      }
    } catch {
      // Fallback below
    }
    if (out.length === 0) {
      out.push({
        languageTag: 'zh-Hans-CN',
        languageCode: 'zh',
        regionCode: 'CN',
        textDirection: 'ltr'
      });
    }
    return out;
  }

  // ---- NetworkKit ----

  private mapBearerType(bearerTypes: Array<connection.NetBearType>): string {
    let hasWifi = false;
    let hasEthernet = false;
    let hasCellular = false;
    let hasVpn = false;
    for (let i = 0; i < bearerTypes.length; i++) {
      const b = bearerTypes[i];
      if (b === connection.NetBearType.BEARER_WIFI) {
        hasWifi = true;
      } else if (b === connection.NetBearType.BEARER_ETHERNET) {
        hasEthernet = true;
      } else if (b === connection.NetBearType.BEARER_CELLULAR) {
        hasCellular = true;
      } else if (b === connection.NetBearType.BEARER_VPN) {
        hasVpn = true;
      }
    }
    if (hasWifi) {
      return 'WIFI';
    }
    if (hasEthernet) {
      return 'ETHERNET';
    }
    if (hasCellular) {
      return 'CELLULAR';
    }
    if (hasVpn) {
      return 'VPN';
    }
    return 'UNKNOWN';
  }

  private extractIpv4(props: connection.ConnectionProperties | null | undefined): string {
    if (props && props.linkAddresses) {
      for (let i = 0; i < props.linkAddresses.length; i++) {
        const addr = props.linkAddresses[i].address.address;
        if (addr && addr.indexOf('.') >= 0) {
          return addr;
        }
      }
    }
    return '0.0.0.0';
  }

  private networkSignature(state: NetworkStatePayload): string {
    return `${state.isConnected}|${state.isInternetReachable}|${state.type}|${state.ipAddress}`;
  }

  private clearNetworkDebounceTimer(): void {
    if (this.networkDebounceTimer !== -1) {
      clearTimeout(this.networkDebounceTimer);
      this.networkDebounceTimer = -1;
    }
  }

  emitConnectionRevival(
    reason: string,
    backgroundDurationMs?: number,
    suspendDelayExpired?: boolean,
    networkType?: string,
    ipAddress?: string
  ): void {
    const now = Date.now();
    const isSameOrNonEscalating =
      now >= this.lastRevivalEmitAtMs &&
      now - this.lastRevivalEmitAtMs < REVIVAL_THROTTLE_MS &&
      (this.lastRevivalReason === reason || reason !== 'app-resume');
    if (isSameOrNonEscalating) {
      if (hilog.isLoggable(DOMAIN, TAG, hilog.LogLevel.DEBUG)) {
        hilog.debug(DOMAIN, TAG, 'Throttled connectionRevival (%{public}s)', reason);
      }
      return;
    }
    this.lastRevivalEmitAtMs = now;
    this.lastRevivalReason = reason;
    const payload: ConnectionRevivalPayload = { reason: reason };
    if (typeof backgroundDurationMs === 'number' && Number.isFinite(backgroundDurationMs)) {
      payload.backgroundDurationMs = Math.max(0, Math.round(backgroundDurationMs));
    }
    if (typeof suspendDelayExpired === 'boolean') {
      payload.suspendDelayExpired = suspendDelayExpired;
    }
    if (typeof networkType === 'string' && networkType.length > 0) {
      payload.networkType = networkType;
    }
    if (typeof ipAddress === 'string' && ipAddress.length > 0) {
      payload.ipAddress = ipAddress;
    }
    const serialized = JSON.stringify(payload);
    if (hilog.isLoggable(DOMAIN, TAG, hilog.LogLevel.DEBUG)) {
      hilog.debug(DOMAIN, TAG, 'Emitting connectionRevival: %{public}s', serialized);
    }
    this.emitEvent('connectionRevival', serialized);
  }

  refreshNetworkStateOnResume(): void {
    if (!this.netCon) {
      return;
    }
    this.clearNetworkDebounceTimer();
    this.emitNetworkStateIfChanged(false);
  }

  private emitNetworkStateIfChanged(fromHandover: boolean = false): void {
    this.getNetworkState()
      .then((state) => {
        if (!this.netCon) {
          return;
        }
        const isOnline = state.isConnected && state.isInternetReachable;
        const restoredFromOffline = this.wasNetworkOffline && isOnline;
        this.wasNetworkOffline = !isOnline;

        const sig = this.networkSignature(state);
        if (sig !== this.lastEmittedNetworkSignature) {
          this.lastEmittedNetworkSignature = sig;
          this.emitEvent('networkChange', JSON.stringify(state));
        }
        if (restoredFromOffline) {
          this.emitConnectionRevival('network-restored', undefined, undefined, state.type, state.ipAddress);
        } else if (fromHandover && isOnline) {
          this.emitConnectionRevival('network-handover', undefined, undefined, state.type, state.ipAddress);
        }
      })
      .catch(() => {});
  }

  getInitialNetworkStateSync(): NetworkStatePayload {
    try {
      const hasDefault = connection.hasDefaultNetSync();
      if (!hasDefault) {
        return {
          isConnected: false,
          isInternetReachable: false,
          type: 'NONE',
          ipAddress: '0.0.0.0'
        };
      }
      const netHandle = connection.getDefaultNetSync();
      const caps = connection.getNetCapabilitiesSync(netHandle);
      let ip = '0.0.0.0';
      try {
        const props = connection.getConnectionPropertiesSync(netHandle);
        ip = this.extractIpv4(props);
      } catch {
        // Keep fallback 0.0.0.0 if link properties are transiently unavailable
      }
      const validated = caps.networkCap
        ? caps.networkCap.includes(connection.NetCap.NET_CAPABILITY_VALIDATED)
        : true;
      return {
        isConnected: true,
        isInternetReachable: validated,
        type: this.mapBearerType(caps.bearerTypes),
        ipAddress: ip
      };
    } catch {
      return {
        isConnected: false,
        isInternetReachable: false,
        type: 'UNKNOWN',
        ipAddress: '0.0.0.0'
      };
    }
  }

  async getNetworkState(): Promise<NetworkStatePayload> {
    try {
      const hasDefault = connection.hasDefaultNetSync();
      if (!hasDefault) {
        return {
          isConnected: false,
          isInternetReachable: false,
          type: 'NONE',
          ipAddress: '0.0.0.0'
        };
      }
      const netHandle = await connection.getDefaultNet();
      const caps = await connection.getNetCapabilities(netHandle);
      let ip = '0.0.0.0';
      try {
        const props = await connection.getConnectionProperties(netHandle);
        ip = this.extractIpv4(props);
      } catch {
        // Keep fallback 0.0.0.0
      }
      const validated = caps.networkCap
        ? caps.networkCap.includes(connection.NetCap.NET_CAPABILITY_VALIDATED)
        : true;
      return {
        isConnected: true,
        isInternetReachable: validated,
        type: this.mapBearerType(caps.bearerTypes),
        ipAddress: ip
      };
    } catch {
      return {
        isConnected: false,
        isInternetReachable: false,
        type: 'UNKNOWN',
        ipAddress: '0.0.0.0'
      };
    }
  }

  async getIpAddress(): Promise<IpPayload> {
    const state = await this.getNetworkState();
    return { ip: state.ipAddress };
  }

  private validateRelayResolveUrl(rawUrl: string): string {
    const trimmed = rawUrl.trim();
    if (trimmed.length === 0) {
      throw new Error('Rejected empty relayResolve URL');
    }
    let parsed: url.URL;
    try {
      parsed = url.URL.parseURL(trimmed);
    } catch {
      throw new Error('Rejected malformed relayResolve URL');
    }
    if (
      parsed.protocol !== 'https:' ||
      parsed.hostname.length === 0 ||
      parsed.pathname !== '/v1/resolve' ||
      parsed.search.length > 0 ||
      parsed.hash.length > 0 ||
      parsed.username.length > 0 ||
      parsed.password.length > 0
    ) {
      throw new Error('Rejected disallowed relayResolve URL');
    }
    return parsed.href;
  }

  private normalizeHttpHeaders(rawHeader: Object | null | undefined): Map<string, string> {
    const out = new Map<string, string>();
    if (!rawHeader) {
      return out;
    }
    const rec = rawHeader as Record<string, Object>;
    const keys = Object.keys(rec);
    for (let i = 0; i < keys.length; i++) {
      const key = keys[i];
      const val = rec[key];
      if (typeof val === 'string') {
        out.set(key.toLowerCase(), val);
      } else if (typeof val === 'number') {
        out.set(key.toLowerCase(), String(val));
      } else if (Array.isArray(val) && val.length > 0) {
        out.set(key.toLowerCase(), String(val[0]));
      }
    }
    return out;
  }

  private getOrCreateRcpSession(): rcp.Session | null {
    if (this.rcpUnavailable) {
      return null;
    }
    if (this.rcpSession) {
      return this.rcpSession;
    }
    if (!canIUse('SystemCapability.Collaboration.RemoteCommunication')) {
      this.rcpUnavailable = true;
      return null;
    }
    try {
      const sessionConfig: rcp.SessionConfiguration = {
        requestConfiguration: {
          transfer: {
            autoRedirect: true
          }
        },
        connectionConfiguration: {
          maxConnectionsPerHost: 6,
          maxTotalConnections: 16
        }
      };
      this.rcpSession = rcp.createSession(sessionConfig);
      return this.rcpSession;
    } catch (err) {
      hilog.warn(
        DOMAIN,
        TAG,
        'RCP session init failed; falling back to NetworkKit http: %{public}s',
        JSON.stringify(err)
      );
      this.rcpUnavailable = true;
      return null;
    }
  }

  private rememberCancelledRequestId(requestId: string): void {
    this.cancelledRequestIds.add(requestId);
    if (this.cancelledRequestIds.size > MAX_TRACKED_CANCELLED_IDS) {
      const oldest = this.cancelledRequestIds.values().next();
      if (!oldest.done) {
        this.cancelledRequestIds.delete(oldest.value);
      }
    }
  }

  private consumePreCancelled(requestId: string | undefined): boolean {
    if (!requestId || requestId.length === 0) {
      return false;
    }
    if (this.cancelledRequestIds.has(requestId)) {
      this.cancelledRequestIds.delete(requestId);
      return true;
    }
    return false;
  }

  cancelNetworkRequest(requestId: string): CancelRequestPayload {
    const trimmed = requestId.trim();
    if (trimmed.length === 0) {
      return { cancelled: false };
    }
    let cancelled = false;
    const rcpReq = this.inFlightRcpRequests.get(trimmed);
    if (rcpReq) {
      this.inFlightRcpRequests.delete(trimmed);
      try {
        this.rcpSession?.cancel(rcpReq);
        cancelled = true;
      } catch (err) {
        hilog.warn(DOMAIN, TAG, 'rcp.cancel failed for %{public}s: %{public}s', trimmed, JSON.stringify(err));
      }
    }
    const httpReq = this.inFlightHttpRequests.get(trimmed);
    if (httpReq) {
      this.inFlightHttpRequests.delete(trimmed);
      try {
        httpReq.destroy();
        cancelled = true;
      } catch (err) {
        hilog.warn(DOMAIN, TAG, 'http.destroy failed for %{public}s: %{public}s', trimmed, JSON.stringify(err));
      }
    }
    if (!cancelled) {
      this.rememberCancelledRequestId(trimmed);
    }
    return { cancelled: cancelled };
  }

  private normalizeRcpHeaders(rawHeader: rcp.ResponseHeaders | undefined): Map<string, string> {
    const out = new Map<string, string>();
    if (!rawHeader) {
      return out;
    }
    const rec = rawHeader as Record<string, string | string[] | undefined>;
    const keys = Object.keys(rec);
    for (let i = 0; i < keys.length; i++) {
      const key = keys[i];
      const val = rec[key];
      if (typeof val === 'string') {
        out.set(key.toLowerCase(), val);
      } else if (Array.isArray(val) && val.length > 0 && typeof val[0] === 'string') {
        out.set(key.toLowerCase(), val[0]);
      }
    }
    return out;
  }

  /**
   * Executes a tightly scoped native HTTPS POST to `/v1/resolve` via `@kit.RemoteCommunicationKit`
   * (pooled HTTP/2 & Keep-Alive `rcp.Session` with real cancellation) and falls back to
   * `@kit.NetworkKit` `http.createHttp()` when RCP is unavailable.
   */
  async relayResolve(
    rawUrl: string,
    body: string,
    timeoutMs?: number,
    requestId?: string
  ): Promise<RelayResolveResponsePayload> {
    const validatedUrl = this.validateRelayResolveUrl(rawUrl);
    if (body.length > RELAY_RESOLVE_MAX_REQUEST_BODY_LENGTH) {
      throw new Error('relayResolve request body too large');
    }
    const rawTimeout =
      typeof timeoutMs === 'number' && Number.isFinite(timeoutMs)
        ? Math.round(timeoutMs)
        : RELAY_RESOLVE_DEFAULT_TIMEOUT_MS;
    const effectiveTimeoutMs = Math.max(
      RELAY_RESOLVE_MIN_TIMEOUT_MS,
      Math.min(RELAY_RESOLVE_MAX_TIMEOUT_MS, rawTimeout)
    );
    const reqKey = requestId && requestId.length > 0 ? requestId : undefined;
    if (this.consumePreCancelled(reqKey)) {
      throw new Error('relayResolve cancelled before start');
    }

    const session = this.getOrCreateRcpSession();
    if (session) {
      const reqHeaders: rcp.RequestHeaders = {
        'content-type': 'application/json'
      };
      const reqConfig: rcp.Configuration = {
        transfer: {
          autoRedirect: true,
          timeout: {
            connectMs: effectiveTimeoutMs,
            transferMs: effectiveTimeoutMs
          }
        }
      };
      const req = new rcp.Request(validatedUrl, 'POST', reqHeaders, body, undefined, undefined, reqConfig);
      if (reqKey) {
        this.inFlightRcpRequests.set(reqKey, req);
      }
      try {
        const response: rcp.Response = await session.fetch(req);
        const status = Number(response.statusCode);
        const responseBody = response.toString() ?? '';
        const headers = this.normalizeRcpHeaders(response.headers);
        return {
          status: status,
          body: responseBody,
          retryAfter: headers.get('retry-after') ?? null,
          contentLength: headers.get('content-length') ?? null
        };
      } finally {
        if (reqKey) {
          this.inFlightRcpRequests.delete(reqKey);
        }
      }
    }

    const httpRequest = http.createHttp();
    if (reqKey) {
      this.inFlightHttpRequests.set(reqKey, httpRequest);
    }
    try {
      const reqHeaders: Record<string, string> = {
        'Content-Type': 'application/json'
      };
      const options: http.HttpRequestOptions = {
        method: http.RequestMethod.POST,
        header: reqHeaders,
        extraData: body,
        expectDataType: http.HttpDataType.STRING,
        usingCache: false,
        connectTimeout: effectiveTimeoutMs,
        readTimeout: effectiveTimeoutMs
      };
      const response: http.HttpResponse = await httpRequest.request(validatedUrl, options);
      const status = Number(response.responseCode);
      const responseBody =
        typeof response.result === 'string'
          ? response.result
          : response.result !== null && response.result !== undefined
            ? JSON.stringify(response.result)
            : '';
      const headers = this.normalizeHttpHeaders(response.header);
      return {
        status: status,
        body: responseBody,
        retryAfter: headers.get('retry-after') ?? null,
        contentLength: headers.get('content-length') ?? null
      };
    } finally {
      if (reqKey) {
        this.inFlightHttpRequests.delete(reqKey);
      }
      httpRequest.destroy();
    }
  }

  private isDisallowedPrivateHost(hostname: string): boolean {
    const lower = hostname.toLowerCase();
    if (
      lower === 'localhost' ||
      lower.endsWith('.local') ||
      lower.endsWith('.localhost') ||
      lower.includes(':')
    ) {
      return true;
    }
    const ipv4Match = /^(\d{1,3})\.(\d{1,3})\.(\d{1,3})\.(\d{1,3})$/.exec(lower);
    if (ipv4Match) {
      const a = Number(ipv4Match[1]);
      const b = Number(ipv4Match[2]);
      if (
        a === 0 ||
        a === 10 ||
        a === 127 ||
        (a === 169 && b === 254) ||
        (a === 172 && b >= 16 && b <= 31) ||
        (a === 192 && b === 168) ||
        (a === 100 && b >= 64 && b <= 127)
      ) {
        return true;
      }
    }
    return false;
  }

  private validateCloudFetchUrl(rawUrl: string): string {
    const trimmed = rawUrl.trim();
    if (trimmed.length === 0) {
      throw new Error('Rejected empty cloudFetch URL');
    }
    let parsed: url.URL;
    try {
      parsed = url.URL.parseURL(trimmed);
    } catch {
      throw new Error('Rejected malformed cloudFetch URL');
    }
    if (
      parsed.protocol !== 'https:' ||
      parsed.hostname.length === 0 ||
      parsed.username.length > 0 ||
      parsed.password.length > 0 ||
      parsed.hash.length > 0 ||
      this.isDisallowedPrivateHost(parsed.hostname)
    ) {
      throw new Error('Rejected disallowed cloudFetch URL');
    }
    const hostLower = parsed.hostname.toLowerCase();
    // Note: orca.dev/v1/feedback is intentionally excluded so HarmonyOS diagnostics/crash reports
    // are never silently forwarded to upstream Stably AI servers.
    const isSharedAgentMessages =
      hostLower.length > 0 &&
      parsed.pathname.includes('/shares/') &&
      parsed.pathname.endsWith('/messages') &&
      parsed.search.length === 0;
    if (!isSharedAgentMessages) {
      throw new Error('Rejected cloudFetch URL outside allowlisted endpoints');
    }
    return parsed.href;
  }

  /**
   * Executes a tightly scoped native HTTPS GET/POST via `@kit.RemoteCommunicationKit` (pooled
   * `rcp.Session` with real cancellation), falling back to `@kit.NetworkKit` `http.createHttp()`.
   */
  async cloudFetch(
    rawUrl: string,
    rawMethod: string,
    rawHeaders?: Record<string, string>,
    body?: string,
    timeoutMs?: number,
    requestId?: string
  ): Promise<CloudFetchResponsePayload> {
    const validatedUrl = this.validateCloudFetchUrl(rawUrl);
    const upperMethod = rawMethod.toUpperCase();
    if (upperMethod !== 'GET' && upperMethod !== 'POST') {
      throw new Error('Rejected unsupported cloudFetch method');
    }
    if (body !== undefined && body.length > CLOUD_FETCH_MAX_REQUEST_BODY_LENGTH) {
      throw new Error('cloudFetch request body too large');
    }
    const rawTimeout =
      typeof timeoutMs === 'number' && Number.isFinite(timeoutMs)
        ? Math.round(timeoutMs)
        : CLOUD_FETCH_DEFAULT_TIMEOUT_MS;
    const effectiveTimeoutMs = Math.max(
      RELAY_RESOLVE_MIN_TIMEOUT_MS,
      Math.min(RELAY_RESOLVE_MAX_TIMEOUT_MS, rawTimeout)
    );
    const reqKey = requestId && requestId.length > 0 ? requestId : undefined;
    if (this.consumePreCancelled(reqKey)) {
      throw new Error('cloudFetch cancelled before start');
    }
    const reqHeaders: Record<string, string> = {};
    if (rawHeaders) {
      const keys = Object.keys(rawHeaders);
      for (let i = 0; i < keys.length; i++) {
        const key = keys[i];
        const lower = key.toLowerCase();
        const val = rawHeaders[key];
        if (
          (lower === 'content-type' || lower === 'authorization') &&
          typeof val === 'string' &&
          val.length > 0 &&
          val.length <= CLOUD_FETCH_MAX_HEADER_VALUE_LENGTH
        ) {
          reqHeaders[lower === 'content-type' ? 'Content-Type' : 'Authorization'] = val;
        }
      }
    }

    const session = this.getOrCreateRcpSession();
    if (session) {
      const rcpHeaders: rcp.RequestHeaders = {};
      if (reqHeaders['Content-Type']) {
        rcpHeaders['content-type'] = reqHeaders['Content-Type'];
      }
      if (reqHeaders['Authorization']) {
        rcpHeaders['authorization'] = reqHeaders['Authorization'];
      }
      const reqConfig: rcp.Configuration = {
        transfer: {
          autoRedirect: true,
          timeout: {
            connectMs: effectiveTimeoutMs,
            transferMs: effectiveTimeoutMs
          }
        }
      };
      const req = new rcp.Request(
        validatedUrl,
        upperMethod === 'POST' ? 'POST' : 'GET',
        rcpHeaders,
        upperMethod === 'POST' && body !== undefined ? body : undefined,
        undefined,
        undefined,
        reqConfig
      );
      if (reqKey) {
        this.inFlightRcpRequests.set(reqKey, req);
      }
      try {
        const response: rcp.Response = await session.fetch(req);
        return {
          status: Number(response.statusCode),
          body: response.toString() ?? ''
        };
      } finally {
        if (reqKey) {
          this.inFlightRcpRequests.delete(reqKey);
        }
      }
    }

    const httpRequest = http.createHttp();
    if (reqKey) {
      this.inFlightHttpRequests.set(reqKey, httpRequest);
    }
    try {
      const options: http.HttpRequestOptions = {
        method: upperMethod === 'POST' ? http.RequestMethod.POST : http.RequestMethod.GET,
        header: reqHeaders,
        expectDataType: http.HttpDataType.STRING,
        usingCache: false,
        connectTimeout: effectiveTimeoutMs,
        readTimeout: effectiveTimeoutMs
      };
      if (upperMethod === 'POST' && body !== undefined) {
        options.extraData = body;
      }
      const response: http.HttpResponse = await httpRequest.request(validatedUrl, options);
      const status = Number(response.responseCode);
      const responseBody =
        typeof response.result === 'string'
          ? response.result
          : response.result !== null && response.result !== undefined
            ? JSON.stringify(response.result)
            : '';
      return {
        status: status,
        body: responseBody
      };
    } finally {
      if (reqKey) {
        this.inFlightHttpRequests.delete(reqKey);
      }
      httpRequest.destroy();
    }
  }

  dispose(): void {
    this.stopNetworkObserver();
    this.inFlightRcpRequests.forEach((req: rcp.Request) => {
      try {
        this.rcpSession?.cancel(req);
      } catch {
        // Ignore cancel cleanup errors
      }
    });
    this.inFlightRcpRequests.clear();
    this.inFlightHttpRequests.forEach((req: http.HttpRequest) => {
      try {
        req.destroy();
      } catch {
        // Ignore destroy cleanup errors
      }
    });
    this.inFlightHttpRequests.clear();
    this.cancelledRequestIds.clear();
    if (this.rcpSession) {
      try {
        this.rcpSession.close();
      } catch {
        // Ignore close cleanup errors
      }
      this.rcpSession = null;
    }
  }

  startNetworkObserver(): void {
    if (this.netCon) {
      return;
    }
    try {
      // Seed baseline so initial netAvailable upon register() does not trigger a spurious handoff.
      const initialState = this.getInitialNetworkStateSync();
      this.lastEmittedNetworkSignature = this.networkSignature(initialState);
      this.wasNetworkOffline = !initialState.isConnected || !initialState.isInternetReachable;
      const netCon = connection.createNetConnection();
      this.netCon = netCon;
      const pushImmediate = () => {
        this.clearNetworkDebounceTimer();
        this.emitNetworkStateIfChanged();
      };
      const pushDebounced = () => {
        this.clearNetworkDebounceTimer();
        this.networkDebounceTimer = setTimeout(() => {
          this.networkDebounceTimer = -1;
          this.emitNetworkStateIfChanged();
        }, 300);
      };
      netCon.on('netAvailable', pushImmediate);
      netCon.on('netCapabilitiesChange', pushDebounced);
      netCon.on('netLost', pushImmediate);
      netCon.register((err) => {
        if (err) {
          hilog.warn(DOMAIN, TAG, 'NetConnection register warning: %{public}s', JSON.stringify(err));
        }
      });
      this.startNetworkBoostHandoverObserver();
      this.setNetworkSceneActive(true);
    } catch (err) {
      hilog.warn(DOMAIN, TAG, 'startNetworkObserver failed: %{public}s', JSON.stringify(err));
    }
  }

  private startNetworkBoostHandoverObserver(): void {
    if (this.handoverObserverStarted) {
      return;
    }
    if (!canIUse('SystemCapability.Communication.NetworkBoost.Core')) {
      return;
    }
    try {
      netHandover.on('handoverChange', this.handoverHandler);
      this.handoverObserverStarted = true;
      hilog.info(DOMAIN, TAG, 'NetworkBoost handover observer started');
    } catch (err) {
      this.handoverObserverStarted = false;
      hilog.warn(DOMAIN, TAG, 'NetworkBoost handover observer skipped: %{public}s', JSON.stringify(err));
    }
  }

  private stopNetworkBoostHandoverObserver(): void {
    if (!this.handoverObserverStarted) {
      return;
    }
    this.handoverObserverStarted = false;
    try {
      netHandover.off('handoverChange', this.handoverHandler);
    } catch {
      // Ignore cleanup errors
    }
  }

  setNetworkSceneActive(active: boolean): void {
    if (!canIUse('SystemCapability.Communication.NetworkBoost.Core')) {
      return;
    }
    try {
      const desc: netBoost.SceneDesc = {
        scene: 'cloudService',
        sceneEvent: active
          ? netBoost.SceneEvent.SCENE_EVENT_ENTER
          : netBoost.SceneEvent.SCENE_EVENT_LEAVE
      };
      netBoost.setSceneDesc(desc);
    } catch {
      // Ignore when scene acceleration is unavailable on current device/network
    }
  }

  setNetworkLowPowerMode(enabled: boolean): void {
    if (
      deviceInfo.sdkApiVersion < 24 ||
      !canIUse('SystemCapability.Communication.NetworkBoost.Core')
    ) {
      return;
    }
    try {
      netBoost.setLowPowerMode(enabled);
    } catch {
      // Ignore when low-power mode is unsupported on current device/network
    }
  }

  stopNetworkObserver(): void {
    this.clearNetworkDebounceTimer();
    this.setNetworkSceneActive(false);
    this.stopNetworkBoostHandoverObserver();
    this.lastEmittedNetworkSignature = '';
    if (!this.netCon) {
      return;
    }
    const netCon = this.netCon;
    this.netCon = null;
    try {
      netCon.unregister(() => {});
    } catch {
      // Ignore
    }
  }
}
