import {
  invokeHarmonyAsync,
  isRunningInHarmonyOS,
  subscribeHarmonyEvent
} from '../bridge/harmony-bridge-client'

export const DEFAULT_ACTION_IDENTIFIER = 'expo.modules.notifications.actions.DEFAULT'

export enum AndroidImportance {
  UNKNOWN = 0,
  UNSPECIFIED = 1,
  NONE = 2,
  MIN = 3,
  LOW = 4,
  DEFAULT = 5,
  HIGH = 6,
  MAX = 7
}

export interface NotificationBehavior {
  shouldShowAlert?: boolean
  shouldShowBanner?: boolean
  shouldShowList?: boolean
  shouldPlaySound?: boolean
  shouldSetBadge?: boolean
}

export interface NotificationRequest {
  identifier: string
  content: {
    title?: string | null
    subtitle?: string | null
    body?: string | null
    data?: Record<string, unknown>
  }
  trigger: unknown
}

export interface Notification {
  date: number
  request: NotificationRequest
}

export interface NotificationResponse {
  actionIdentifier: string
  notification: Notification
}

type NotificationHandler = {
  handleNotification: (notification: Notification) => Promise<NotificationBehavior>
}

let activeHandler: NotificationHandler | null = null
let lastNotificationResponse: NotificationResponse | null = null
const responseListeners = new Set<(response: NotificationResponse) => void>()
const receivedListeners = new Set<(notification: Notification) => void>()
let bridgeListenerWired = false

function wireBridgeTapEvents(): void {
  if (bridgeListenerWired) return
  bridgeListenerWired = true
  subscribeHarmonyEvent('notificationTap', (payload) => {
    const response: NotificationResponse = {
      actionIdentifier: DEFAULT_ACTION_IDENTIFIER,
      notification: {
        date: Date.now(),
        request: {
          identifier: payload.identifier,
          content: {
            title: payload.title ?? null,
            body: payload.body ?? null,
            data: payload.data ?? {}
          },
          trigger: { type: 'harmony-local' }
        }
      }
    }
    lastNotificationResponse = response
    for (const listener of [...responseListeners]) {
      try {
        listener(response)
      } catch (error) {
        console.warn('[expo-notifications shim] response listener error', error)
      }
    }
  })
}

if (typeof window !== 'undefined') {
  wireBridgeTapEvents()
}

export function setNotificationHandler(handler: NotificationHandler | null): void {
  activeHandler = handler
}

export async function getPermissionsAsync(): Promise<{
  status: 'granted' | 'denied' | 'undetermined'
  granted: boolean
  canAskAgain: boolean
}> {
  if (isRunningInHarmonyOS()) {
    const res = await invokeHarmonyAsync('notification.getPermissions', {})
    return {
      status: res.status,
      granted: res.status === 'granted',
      canAskAgain: res.canAskAgain
    }
  }
  if (typeof Notification !== 'undefined') {
    const perm = Notification.permission
    const status = perm === 'granted' ? 'granted' : perm === 'denied' ? 'denied' : 'undetermined'
    return { status, granted: status === 'granted', canAskAgain: status === 'undetermined' }
  }
  return { status: 'undetermined', granted: false, canAskAgain: true }
}

export async function requestPermissionsAsync(): Promise<{
  status: 'granted' | 'denied' | 'undetermined'
  granted: boolean
  canAskAgain: boolean
}> {
  if (isRunningInHarmonyOS()) {
    const res = await invokeHarmonyAsync('notification.requestPermissions', {})
    return {
      status: res.status,
      granted: res.status === 'granted',
      canAskAgain: res.canAskAgain
    }
  }
  if (typeof Notification !== 'undefined' && typeof Notification.requestPermission === 'function') {
    const perm = await Notification.requestPermission()
    const status = perm === 'granted' ? 'granted' : perm === 'denied' ? 'denied' : 'undetermined'
    return { status, granted: status === 'granted', canAskAgain: status === 'undetermined' }
  }
  return { status: 'denied', granted: false, canAskAgain: false }
}

export async function scheduleNotificationAsync(request: {
  identifier?: string
  content: {
    title?: string
    body?: string
    sound?: string | boolean | null
    data?: Record<string, unknown>
  }
  trigger?: unknown
}): Promise<string> {
  const identifier = request.identifier ?? `orca_notif_${Date.now()}`
  const notification: Notification = {
    date: Date.now(),
    request: {
      identifier,
      content: {
        title: request.content.title ?? null,
        body: request.content.body ?? null,
        data: request.content.data ?? {}
      },
      trigger: request.trigger ?? null
    }
  }
  let shouldPlaySound = request.content.sound !== false && request.content.sound !== null
  if (activeHandler) {
    const behavior = await activeHandler.handleNotification(notification).catch(() => null)
    if (behavior && behavior.shouldShowAlert === false && behavior.shouldShowBanner === false) {
      return identifier
    }
    if (behavior && behavior.shouldPlaySound === false) {
      shouldPlaySound = false
    }
  }
  if (isRunningInHarmonyOS()) {
    const res = await invokeHarmonyAsync('notification.scheduleLocal', {
      identifier,
      title: request.content.title ?? 'Orcea',
      body: request.content.body ?? '',
      sound: shouldPlaySound,
      data: request.content.data
    })
    return res.identifier
  }
  if (typeof Notification !== 'undefined' && Notification.permission === 'granted') {
    new Notification(request.content.title ?? 'Orcea', { body: request.content.body ?? '' })
  }
  return identifier
}

export async function dismissNotificationAsync(identifier: string): Promise<void> {
  if (isRunningInHarmonyOS()) {
    await invokeHarmonyAsync('notification.dismiss', { identifier }).catch(() => {})
  }
}

export async function dismissAllNotificationsAsync(): Promise<void> {
  if (isRunningInHarmonyOS()) {
    await invokeHarmonyAsync('notification.dismiss', {}).catch(() => {})
  }
}

export async function getPresentedNotificationsAsync(): Promise<Notification[]> {
  return []
}

export async function setBadgeCountAsync(count: number): Promise<boolean> {
  if (isRunningInHarmonyOS()) {
    const res = await invokeHarmonyAsync('notification.setBadgeCount', { count }).catch(() => ({
      ok: false
    }))
    return res.ok
  }
  return true
}

export async function setNotificationChannelAsync(
  _channelId: string,
  _channel: Record<string, unknown>
): Promise<null> {
  return null
}

export async function getDevicePushTokenAsync(): Promise<{ type: string; data: string }> {
  if (isRunningInHarmonyOS()) {
    const res = await invokeHarmonyAsync('notification.getPushToken', {}).catch(() => null)
    if (res && res.token) {
      return { type: res.platform, data: res.token }
    }
  }
  throw new Error('Huawei Push Kit token is not configured in this build')
}

export function addPushTokenListener(
  _listener: (token: { type: string; data: unknown }) => void
): { remove: () => void } {
  return { remove: () => {} }
}

export function addNotificationReceivedListener(
  listener: (notification: Notification) => void
): { remove: () => void } {
  receivedListeners.add(listener)
  return {
    remove: () => {
      receivedListeners.delete(listener)
    }
  }
}

export function addNotificationResponseReceivedListener(
  listener: (response: NotificationResponse) => void
): { remove: () => void } {
  wireBridgeTapEvents()
  responseListeners.add(listener)
  return {
    remove: () => {
      responseListeners.delete(listener)
    }
  }
}

export function getLastNotificationResponse(): NotificationResponse | null {
  return lastNotificationResponse
}

export function clearLastNotificationResponse(): void {
  lastNotificationResponse = null
}

export async function registerTaskAsync(_taskName: string): Promise<void> {}
export async function unregisterTaskAsync(_taskName: string): Promise<void> {}
