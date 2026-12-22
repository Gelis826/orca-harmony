import { useEffect, useState } from 'react'
import {
  currentSoftKeyboardHeight,
  measuredSoftKeyboardHeight,
  publishShellKeyboardSource,
  subscribeSoftKeyboard,
  useKeyboardOcclusion,
  type ShellKeyboardSource
} from '../../../orca-upstream/mobile/src/platform/keyboard/keyboard-occlusion.web'

export type SoftKeyboardState = { readonly height: number; readonly visible: boolean }

const CLOSED: SoftKeyboardState = { height: 0, visible: false }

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
  measuredSoftKeyboardHeight,
  publishShellKeyboardSource,
  subscribeSoftKeyboard,
  useKeyboardOcclusion,
  type ShellKeyboardSource
}
