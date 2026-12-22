import { getNativeHarmonyBridge } from '../bridge/harmony-bridge-client'
import type { HarmonyHapticKind } from '../bridge/harmony-bridge-protocol'

export enum ImpactFeedbackStyle {
  Light = 'light',
  Medium = 'medium',
  Heavy = 'heavy',
  Soft = 'soft',
  Rigid = 'rigid'
}

export enum NotificationFeedbackType {
  Success = 'success',
  Warning = 'warning',
  Error = 'error'
}

export enum AndroidHaptics {
  Confirm = 'Confirm',
  Reject = 'Reject',
  Gesture_Start = 'Gesture_Start',
  Gesture_End = 'Gesture_End',
  Long_Press = 'Long_Press',
  Clock_Tick = 'Clock_Tick',
  Segment_Tick = 'Segment_Tick',
  Segment_Frequent_Tick = 'Segment_Frequent_Tick'
}

function trigger(kind: HarmonyHapticKind): void {
  const bridge = getNativeHarmonyBridge()
  if (bridge) {
    // Dispatch haptic IPC on next tick so touch-down / press feedback renders without blocking the frame.
    setTimeout(() => {
      try {
        bridge.hapticsTrigger(kind)
      } catch {
        // Best-effort haptic
      }
    }, 0)
    return
  }
  if (typeof navigator !== 'undefined' && typeof navigator.vibrate === 'function') {
    const ms =
      kind === 'error' ? [18, 30, 18] : kind === 'mediumImpact' || kind === 'heavyImpact' ? 16 : 8
    try {
      navigator.vibrate(ms)
    } catch {
      // Ignore browser vibrate restrictions
    }
  }
}

export async function selectionAsync(): Promise<void> {
  trigger('selection')
}

export async function impactAsync(style: ImpactFeedbackStyle = ImpactFeedbackStyle.Medium): Promise<void> {
  if (style === ImpactFeedbackStyle.Heavy) {
    trigger('heavyImpact')
  } else if (style === ImpactFeedbackStyle.Light || style === ImpactFeedbackStyle.Soft) {
    trigger('lightImpact')
  } else {
    trigger('mediumImpact')
  }
}

export async function notificationAsync(
  type: NotificationFeedbackType = NotificationFeedbackType.Success
): Promise<void> {
  if (type === NotificationFeedbackType.Error) {
    trigger('error')
  } else if (type === NotificationFeedbackType.Warning) {
    trigger('warning')
  } else {
    trigger('success')
  }
}

export async function performAndroidHapticsAsync(type: AndroidHaptics): Promise<void> {
  switch (type) {
    case AndroidHaptics.Confirm:
      trigger('success')
      break
    case AndroidHaptics.Reject:
      trigger('error')
      break
    case AndroidHaptics.Long_Press:
      trigger('mediumImpact')
      break
    case AndroidHaptics.Clock_Tick:
      trigger('edgeBump')
      break
    case AndroidHaptics.Segment_Tick:
    case AndroidHaptics.Segment_Frequent_Tick:
      trigger('step')
      break
    case AndroidHaptics.Gesture_End:
      trigger('snap')
      break
    default:
      trigger('selection')
      break
  }
}
