import { Keyboard } from 'react-native'
import { hostOs } from './harmony-host-os'
import { subscribeSoftKeyboard } from './harmony-keyboard-occlusion'
import { isTextField } from '../../../orca-upstream/mobile/src/platform/keyboard/keyboard-persisting-taps'

// HarmonyOS override for `src/platform/keyboard/keyboard-close-blur`.
// Preserves Android/HarmonyOS soft-keyboard close-blur semantics (blurring focused text fields when
// the IME closes without firing blur, keeping focus across interactive taps, and respecting hardware
// keyboards) while omitting the Android-Chrome autocorrect-menu 1000ms auto-reopen timer that causes
// Huawei Celia Keyboard's toolbar dismiss button to bounce the keyboard back up within 1s of tapping.

const IME_SWITCH_WINDOW_MS = 1000
const HARDWARE_KEY_CLOSE_WINDOW_MS = 1000
const DRAG_SLOP_PX = 24
const INTERACTIVE_TARGET_SELECTOR =
  'button, a[href], input, textarea, select, [contenteditable]:not([contenteditable="false"]), [role="button"], [role="link"], [role="menuitem"], [role="option"], [role="tab"], [role="switch"], [role="checkbox"], [role="radio"], [tabindex]:not([tabindex="-1"])'

type PendingBlur = {
  readonly field: HTMLElement
  readonly closedAt: number
  readonly timer: ReturnType<typeof setTimeout>
}

type ActivePointer = {
  readonly pointerId: number
  readonly target: Node
  readonly x: number
  readonly y: number
}

function isInteractiveTarget(target: Node): boolean {
  const element = target instanceof Element ? target : target.parentElement
  return element !== null && element.closest(INTERACTIVE_TARGET_SELECTOR) !== null
}

function blurField(field: HTMLElement): void {
  Keyboard.dismiss()
  if (document.activeElement === field) {
    field.blur()
  }
}

export function startBlurringOnKeyboardClose(): () => void {
  if (hostOs() !== 'android') {
    return () => {}
  }
  let activePointer: ActivePointer | null = null
  let pendingBlur: PendingBlur | null = null
  let outsidePointer: ActivePointer | null = null
  let blurAfterOutsidePress = false
  let lastKeyAt = Number.NEGATIVE_INFINITY
  let lastPhysicalKeyAt = Number.NEGATIVE_INFINITY

  const onPointerMove = (event: PointerEvent): void => {
    if (
      pendingBlur === null ||
      outsidePointer === null ||
      event.pointerId !== outsidePointer.pointerId
    ) {
      return
    }
    if (
      Math.hypot(event.clientX - outsidePointer.x, event.clientY - outsidePointer.y) > DRAG_SLOP_PX
    ) {
      flushPendingBlur()
    }
  }

  const clearOutsidePointer = (): void => {
    if (outsidePointer === null) {
      return
    }
    outsidePointer = null
    document.removeEventListener('pointermove', onPointerMove, { capture: true })
  }

  const trackOutsidePointer = (pointer: ActivePointer): void => {
    if (outsidePointer === null) {
      document.addEventListener('pointermove', onPointerMove, { capture: true, passive: true })
    }
    outsidePointer = pointer
  }

  const cancelPendingBlur = (): void => {
    if (pendingBlur !== null) {
      clearTimeout(pendingBlur.timer)
      pendingBlur = null
    }
    blurAfterOutsidePress = false
    clearOutsidePointer()
  }

  const isHardwareTypingSince = (closedAt: number): boolean =>
    lastPhysicalKeyAt >= closedAt - HARDWARE_KEY_CLOSE_WINDOW_MS || lastKeyAt > closedAt

  const flushPendingBlur = (): void => {
    const current = pendingBlur
    if (current === null) {
      return
    }
    cancelPendingBlur()
    if (document.activeElement === current.field && !isHardwareTypingSince(current.closedAt)) {
      blurField(current.field)
    }
  }

  const onBlurTimeout = (): void => {
    if (pendingBlur === null) {
      return
    }
    if (outsidePointer !== null) {
      blurAfterOutsidePress = true
      return
    }
    flushPendingBlur()
  }

  const onPointerDown = (event: PointerEvent): void => {
    const target = event.target instanceof Node ? event.target : null
    activePointer =
      target !== null
        ? { pointerId: event.pointerId, target, x: event.clientX, y: event.clientY }
        : null
    if (
      pendingBlur === null ||
      activePointer === null ||
      pendingBlur.field.contains(activePointer.target)
    ) {
      return
    }
    if (isInteractiveTarget(activePointer.target)) {
      trackOutsidePointer(activePointer)
      return
    }
    flushPendingBlur()
  }

  const onPointerUp = (event: PointerEvent): void => {
    if (activePointer !== null && event.pointerId === activePointer.pointerId) {
      activePointer = null
    }
    if (outsidePointer !== null && event.pointerId === outsidePointer.pointerId) {
      clearOutsidePointer()
      if (blurAfterOutsidePress && pendingBlur !== null) {
        blurAfterOutsidePress = false
        clearTimeout(pendingBlur.timer)
        pendingBlur = { ...pendingBlur, timer: setTimeout(onBlurTimeout, 0) }
      }
    }
  }

  const onPointerCancel = (event: PointerEvent): void => {
    if (activePointer !== null && event.pointerId === activePointer.pointerId) {
      activePointer = null
    }
    if (outsidePointer !== null && event.pointerId === outsidePointer.pointerId) {
      flushPendingBlur()
    }
  }

  const onFocusOut = (event: FocusEvent): void => {
    if (pendingBlur !== null && event.target === pendingBlur.field) {
      cancelPendingBlur()
    }
  }

  const onWheel = (event: WheelEvent): void => {
    if (
      pendingBlur !== null &&
      !(event.target instanceof Node && pendingBlur.field.contains(event.target))
    ) {
      flushPendingBlur()
    }
  }

  const onKeyDown = (event: KeyboardEvent): void => {
    lastKeyAt = performance.now()
    if (event.code !== '') {
      lastPhysicalKeyAt = lastKeyAt
    }
  }

  document.addEventListener('pointerdown', onPointerDown, { capture: true })
  document.addEventListener('pointerup', onPointerUp, { capture: true, passive: true })
  document.addEventListener('pointercancel', onPointerCancel, { capture: true })
  document.addEventListener('focusout', onFocusOut, { capture: true })
  document.addEventListener('wheel', onWheel, { capture: true, passive: true })
  document.addEventListener('keydown', onKeyDown, { capture: true })

  const unsubscribeKeyboard = subscribeSoftKeyboard(
    () => {
      cancelPendingBlur()
    },
    () => {
      const closedAt = performance.now()
      const field = document.activeElement
      cancelPendingBlur()
      if (field instanceof HTMLElement && isTextField(field)) {
        const downOutside =
          activePointer !== null && !field.contains(activePointer.target) ? activePointer : null
        if (downOutside !== null && !isInteractiveTarget(downOutside.target)) {
          if (!isHardwareTypingSince(closedAt)) {
            blurField(field)
          }
          return
        }
        pendingBlur = {
          field,
          closedAt,
          timer: setTimeout(onBlurTimeout, IME_SWITCH_WINDOW_MS)
        }
        if (downOutside !== null) {
          trackOutsidePointer(downOutside)
        }
      }
    }
  )

  return () => {
    cancelPendingBlur()
    unsubscribeKeyboard()
    activePointer = null
    document.removeEventListener('pointerdown', onPointerDown, { capture: true })
    document.removeEventListener('pointerup', onPointerUp, { capture: true })
    document.removeEventListener('pointercancel', onPointerCancel, { capture: true })
    document.removeEventListener('focusout', onFocusOut, { capture: true })
    document.removeEventListener('wheel', onWheel, { capture: true })
    document.removeEventListener('keydown', onKeyDown, { capture: true })
  }
}
