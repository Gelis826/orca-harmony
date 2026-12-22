import { common, WantAgent, wantAgent } from '@kit.AbilityKit';
import { notificationManager } from '@kit.NotificationKit';
import { hilog } from '@kit.PerformanceAnalysisKit';
import {
  IdentifierPayload,
  NotificationPermissionPayload,
  OkPayload
} from './BridgeTypes';

const TAG = 'OrcaNotificationBridge';
const DOMAIN = 0x0000;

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

  async getPermissions(): Promise<NotificationPermissionPayload> {
    try {
      const enabled = await notificationManager.isNotificationEnabled();
      return {
        status: enabled ? 'granted' : 'denied',
        canAskAgain: !enabled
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
      await notificationManager.requestEnableNotification(this.context);
      const granted = await notificationManager.isNotificationEnabled();
      return {
        status: granted ? 'granted' : 'denied',
        canAskAgain: !granted
      };
    } catch (err) {
      hilog.warn(DOMAIN, TAG, 'requestEnableNotification declined: %{public}s', JSON.stringify(err));
      return { status: 'denied', canAskAgain: false };
    }
  }

  async scheduleLocal(
    identifier: string,
    title: string,
    body: string,
    tapPayloadJson: string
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
      notificationSlotType: notificationManager.SlotType.SOCIAL_COMMUNICATION,
      wantAgent: tapAgent,
      content: {
        notificationContentType: notificationManager.ContentType.NOTIFICATION_CONTENT_BASIC_TEXT,
        normal: {
          title: title || 'Orca',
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
