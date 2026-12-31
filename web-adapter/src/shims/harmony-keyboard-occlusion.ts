import { useEffect, useState } from 'react'
import {
  currentSoftKeyboardHeight,
  keyboardMotion,
  keyboardMotionMs,
  measuredSoftKeyboardHeight,
  publishShellKeyboardSource,
  subscribeSoftKeyboard,
  useKeyboardOcclusion,
  type KeyboardMotion,
  type ShellKeyboardSource
} from '../../../orca-upstream/mobile/src/platform/keyboard/keyboard-occlusion.web'

export type SoftKeyboardState = { readonly height: number; readonly visible: boolean }

const CLOSED: SoftKeyboardState = { height: 0, visible: false }

/** No-op on HarmonyOS ArkWeb: interactive iOS keyboard drag suppression does not apply. */
export function setInteractiveKeyboardDragActive(_active: boolean): void {}

/** HarmonyOS ArkWeb receives discrete keyboard height changes without a separate move clock. */
export function keyboardMove(): { startedAt: number; ms: number } | undefined {
  return undefined
}

export function useSoftKeyboard(): SoftKeyboardState {
  const [keyboard, setKeyboard] = useState<SoftKeyboardState>(() => {
    const h = currentSoftKeyboardHeight()
    return h > 0 ? { height: h, visible: true } : CLOSED
  })

  useEffect(
    () =>
      subscribeSoftKeyboard(
        (height) => setKeyboard({ height: Math.max(0, height), visible: true }),
        () => setKeyboard(CLOSED)
      ),
    []
  )

  return keyboard
}

export {
  currentSoftKeyboardHeight,
  keyboardMotion,
  keyboardMotionMs,
  measuredSoftKeyboardHeight,
  publishShellKeyboardSource,
  subscribeSoftKeyboard,
  useKeyboardOcclusion,
  type KeyboardMotion,
  type ShellKeyboardSource
}
