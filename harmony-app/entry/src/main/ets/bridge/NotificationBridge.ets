import { common, WantAgent, wantAgent } from '@kit.AbilityKit';
import { preferences } from '@kit.ArkData';
import { notificationManager } from '@kit.NotificationKit';
import { hilog } from '@kit.PerformanceAnalysisKit';
import {
  IdentifierPayload,
  NotificationPermissionPayload,
  OkPayload
} from './BridgeTypes';

const TAG = 'OrcaNotificationBridge';
const DOMAIN = 0x0000;
const NOTIF_PREF_NAME = 'orca_harmony_notifications';
const KEY_PERMISSION_REQUESTED = 'notification_permission_requested_v1';

export interface PushTokenPayload {
  platform: string;
  token: string;
}

/**
 * Local notifications via HarmonyOS NotificationKit (`notificationManager`).
 *
 * Remote push extension point:
 * After configuring your app in Huawei AppGallery Connect (AGC) and enabling Push Kit,
 * import `{ pushService } from '@kit.PushKit'` and call `await pushService.getToken()`
 * inside `getPushToken()` below.
 */
export class NotificationBridge {
  private context: common.UIAbilityContext;
  private idMap: Map<string, number> = new Map();
  private nextNumericId: number = 1001;

  constructor(context: common.UIAbilityContext) {
    this.context = context;
  }

  private hasRequestedPermission(): boolean {
    try {
      const pref = preferences.getPreferencesSync(this.context, { name: NOTIF_PREF_NAME });
      return pref.getSync(KEY_PERMISSION_REQUESTED, false) === true;
    } catch {
      return false;
    }
  }

  private markPermissionRequested(): void {
    try {
      const pref = preferences.getPreferencesSync(this.context, { name: NOTIF_PREF_NAME });
      pref.putSync(KEY_PERMISSION_REQUESTED, true);
      pref.flush().catch(() => {});
    } catch (err) {
      hilog.warn(DOMAIN, TAG, 'Persist notification request flag failed: %{public}s', JSON.stringify(err));
    }
  }

  async getPermissions(): Promise<NotificationPermissionPayload> {
    try {
      const enabled = await notificationManager.isNotificationEnabled();
      if (enabled) {
        return {
          status: 'granted',
          canAskAgain: false
        };
      }
      if (!this.hasRequestedPermission()) {
        return {
          status: 'undetermined',
          canAskAgain: true
        };
      }
      return {
        status: 'denied',
        canAskAgain: false
      };
    } catch {
      return { status: 'undetermined', canAskAgain: true };
    }
  }

  async requestPermissions(): Promise<NotificationPermissionPayload> {
    try {
      const already = await notificationManager.isNotificationEnabled();
      if (already) {
        return { status: 'granted', canAskAgain: false };
      }
      this.markPermissionRequested();
      await notificationManager.requestEnableNotification(this.context);
      const granted = await notificationManager.isNotificationEnabled();
      return {
        status: granted ? 'granted' : 'denied',
        canAskAgain: false
      };
    } catch (err) {
      hilog.warn(DOMAIN, TAG, 'requestEnableNotification declined: %{public}s', JSON.stringify(err));
      return { status: 'denied', canAskAgain: false };
    }
  }

  private resolveAppLabel(): string {
    try {
      const labelId = this.context.abilityInfo.labelId;
      if (typeof labelId === 'number' && labelId > 0) {
        const localized = this.context.resourceManager.getStringSync(labelId);
        if (localized && localized.length > 0) {
          return localized;
        }
      }
    } catch {
      // Fall through to named resource lookup
    }
    try {
      const byEntryName = this.context.resourceManager.getStringByNameSync('EntryAbility_label');
      if (byEntryName && byEntryName.length > 0) {
        return byEntryName;
      }
    } catch {
      // Fall through to app_name lookup
    }
    try {
      const byAppName = this.context.resourceManager.getStringByNameSync('app_name');
      if (byAppName && byAppName.length > 0) {
        return byAppName;
      }
    } catch {
      // Fall through to applicationInfo fallback
    }
    return this.context.applicationInfo.label || 'App';
  }

  async scheduleLocal(
    identifier: string,
    title: string,
    body: string,
    tapPayloadJson: string,
    sound: boolean = true
  ): Promise<IdentifierPayload> {
    let numericId = this.idMap.get(identifier);
    if (numericId === undefined) {
      numericId = this.nextNumericId++;
      this.idMap.set(identifier, numericId);
    }

    let tapAgent: WantAgent | undefined = undefined;
    try {
      const params: Record<string, Object> = {
        'orcaNotificationTap': tapPayloadJson
      };
      const wantAgentInfo: wantAgent.WantAgentInfo = {
        wants: [
          {
            bundleName: this.context.abilityInfo.bundleName,
            abilityName: this.context.abilityInfo.name,
            parameters: params
          }
        ],
        actionType: wantAgent.OperationType.START_ABILITY,
        requestCode: numericId,
        actionFlags: [wantAgent.WantAgentFlags.UPDATE_PRESENT_FLAG]
      };
      tapAgent = await wantAgent.getWantAgent(wantAgentInfo);
    } catch (err) {
      hilog.warn(DOMAIN, TAG, 'create WantAgent skipped: %{public}s', JSON.stringify(err));
    }

    const request: notificationManager.NotificationRequest = {
      id: numericId,
      notificationSlotType: sound
        ? notificationManager.SlotType.SOCIAL_COMMUNICATION
        : notificationManager.SlotType.CONTENT_INFORMATION,
      wantAgent: tapAgent,
      content: {
        notificationContentType: notificationManager.ContentType.NOTIFICATION_CONTENT_BASIC_TEXT,
        normal: {
          title: title && title.length > 0 ? title : this.resolveAppLabel(),
          text: body || ''
        }
      }
    };
    await notificationManager.publish(request);
    return { identifier: identifier };
  }

  async dismiss(identifier?: string): Promise<OkPayload> {
    try {
      if (identifier && identifier.length > 0) {
        const numericId = this.idMap.get(identifier);
        if (numericId !== undefined) {
          await notificationManager.cancel(numericId);
          this.idMap.delete(identifier);
        }
      } else {
        await notificationManager.cancelAll();
        this.idMap.clear();
      }
      return { ok: true };
    } catch {
      return { ok: false };
    }
  }

  async setBadgeCount(count: number): Promise<OkPayload> {
    try {
      await notificationManager.setBadgeNumber(Math.max(0, Math.floor(count)));
      return { ok: true };
    } catch {
      return { ok: false };
    }
  }

  async getPushToken(): Promise<PushTokenPayload | null> {
    // Extension point for Huawei Push Kit (@kit.PushKit -> pushService.getToken()).
    // Requires AppGallery Connect project + agconnect-services.json + client_id in module.json5.
    return null;
  }
}
