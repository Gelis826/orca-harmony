import { common, ConfigurationConstant, Want } from '@kit.AbilityKit';
import { url } from '@kit.ArkTS';
import { window } from '@kit.ArkUI';
import { deviceInfo } from '@kit.BasicServicesKit';
import { i18n } from '@kit.LocalizationKit';
import { netBoost, netHandover } from '@kit.NetworkBoostKit';
import { connection, http } from '@kit.NetworkKit';
import { vibrator } from '@kit.SensorServiceKit';
import { hilog } from '@kit.PerformanceAnalysisKit';
import {
  BridgeEventEmitter,
  IpPayload,
  LocaleEntryPayload,
  NetworkStatePayload,
  OpenedPayload,
  RelayResolveResponsePayload
} from './BridgeTypes';

const TAG = 'OrcaSystemBridge';
const DOMAIN = 0x0000;
const HAPTIC_COOLDOWN_MS = 50;
const RELAY_RESOLVE_DEFAULT_TIMEOUT_MS = 5000;
const RELAY_RESOLVE_MIN_TIMEOUT_MS = 1000;
const RELAY_RESOLVE_MAX_TIMEOUT_MS = 30000;
const RELAY_RESOLVE_MAX_REQUEST_BODY_LENGTH = 16 * 1024;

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
  private lastHapticAtMs: number = 0;
  private readonly handoverHandler = (info: netHandover.HandoverInfo): void => {
    if (info.handoverComplete !== undefined) {
      hilog.info(DOMAIN, TAG, 'NetworkBoost handover completed; refreshing network state');
      this.clearNetworkDebounceTimer();
      this.lastEmittedNetworkSignature = '';
      this.emitNetworkStateIfChanged();
    }
  };

  constructor(context: common.UIAbilityContext, emitEvent: BridgeEventEmitter) {
    this.context = context;
    this.emitEvent = emitEvent;
  }

  setMainWindow(win: window.Window | null): void {
    this.mainWindow = win;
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
    return {
      type: 'preset',
      effectId: vibrator.HapticFeedback.EFFECT_SOFT,
      count: 1,
      intensity: 70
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
      let durationMs = 10;
      if (kind === 'heavyImpact' || kind === 'error') {
        durationMs = 24;
      } else if (kind === 'mediumImpact' || kind === 'success' || kind === 'warning') {
        durationMs = 15;
      } else if (kind === 'edgeBump' || kind === 'step' || kind === 'snap') {
        durationMs = 8;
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

  setAppColorScheme(preference: string): string {
    let targetMode = ConfigurationConstant.ColorMode.COLOR_MODE_NOT_SET;
    if (preference === 'light') {
      targetMode = ConfigurationConstant.ColorMode.COLOR_MODE_LIGHT;
    } else if (preference === 'dark') {
      targetMode = ConfigurationConstant.ColorMode.COLOR_MODE_DARK;
    }
    try {
      this.context.getApplicationContext().setColorMode(targetMode);
    } catch (err) {
      hilog.warn(DOMAIN, TAG, 'setColorMode failed: %{public}s', JSON.stringify(err));
    }

    const effectiveScheme =
      preference === 'light'
        ? 'light'
        : preference === 'dark'
          ? 'dark'
          : this.context.config.colorMode === ConfigurationConstant.ColorMode.COLOR_MODE_LIGHT
            ? 'light'
            : 'dark';

    AppStorage.setOrCreate('orcaColorScheme', effectiveScheme);
    if (this.mainWindow) {
      const isLight = effectiveScheme === 'light';
      const sysBarProps: window.SystemBarProperties = {
        statusBarColor: '#00000000',
        navigationBarColor: '#00000000',
        statusBarContentColor: isLight ? '#111111' : '#FFFFFF',
        navigationBarContentColor: isLight ? '#111111' : '#FFFFFF'
      };
      this.mainWindow.setWindowSystemBarProperties(sysBarProps).catch(() => {});
    }
    return effectiveScheme;
  }

  // ---- External Links & Settings ----

  async openExternalUrl(url: string): Promise<OpenedPayload> {
    try {
      const want: Want = {
        action: 'ohos.want.action.viewData',
        entities: ['entity.system.browsable'],
        uri: url
      };
      await this.context.startAbility(want);
      return { opened: true };
    } catch (err) {
      hilog.warn(DOMAIN, TAG, 'openExternalUrl failed for %{public}s: %{public}s', url, JSON.stringify(err));
      return { opened: false };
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
    for (let i = 0; i < bearerTypes.length; i++) {
      const b = bearerTypes[i];
      if (b === connection.NetBearType.BEARER_WIFI) {
        return 'WIFI';
      }
      if (b === connection.NetBearType.BEARER_CELLULAR) {
        return 'CELLULAR';
      }
      if (b === connection.NetBearType.BEARER_ETHERNET) {
        return 'ETHERNET';
      }
      if (b === connection.NetBearType.BEARER_VPN) {
        return 'VPN';
      }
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

  private emitNetworkStateIfChanged(): void {
    this.getNetworkState()
      .then((state) => {
        if (!this.netCon) {
          return;
        }
        const sig = this.networkSignature(state);
        if (sig === this.lastEmittedNetworkSignature) {
          return;
        }
        this.lastEmittedNetworkSignature = sig;
        this.emitEvent('networkChange', JSON.stringify(state));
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

  /**
   * Executes a tightly scoped native HTTPS POST to `/v1/resolve` via `@kit.NetworkKit` so Relay
   * director resolution and mainland China front-door fallback bypass ArkWeb CORS preflight.
   */
  async relayResolve(
    rawUrl: string,
    body: string,
    timeoutMs?: number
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
    const httpRequest = http.createHttp();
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
      httpRequest.destroy();
    }
  }

  startNetworkObserver(): void {
    if (this.netCon) {
      return;
    }
    try {
      // Seed baseline so initial netAvailable upon register() does not trigger a spurious handoff.
      this.lastEmittedNetworkSignature = this.networkSignature(this.getInitialNetworkStateSync());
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
