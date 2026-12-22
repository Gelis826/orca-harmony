import React, { forwardRef, useRef } from 'react'
import OriginalModal from '@rnw-modal-original'
import { useBackClaim } from './harmony-back-claim'

export interface HarmonyModalProps {
  visible?: boolean
  onRequestClose?: () => void
  [key: string]: unknown
}

/**
 * Wraps `react-native-web`'s `Modal` so every visible `<Modal onRequestClose={...}>`
 * (Artifacts, ImageViewer, PullDownMenu, MenuPopover, BottomDrawer, etc.) automatically
 * claims HarmonyOS system Back gestures and invokes `onRequestClose()` instead of exiting the app.
 */
export const Modal = forwardRef<unknown, HarmonyModalProps>(function HarmonyModal(
  props,
  forwardedRef
) {
  const isVisible = props.visible ?? true
  const rawClose: unknown = props.onRequestClose
  const closeFn = typeof rawClose === 'function' ? (rawClose as () => void) : undefined
  const onRequestCloseRef = useRef<(() => void) | undefined>(closeFn)
  onRequestCloseRef.current = closeFn
  const hasCloseHandler = closeFn !== undefined

  useBackClaim(
    isVisible && hasCloseHandler
      ? () => {
          onRequestCloseRef.current?.()
          return true
        }
      : null,
    'top'
  )

  return React.createElement(OriginalModal, { ...props, ref: forwardedRef })
})

export default Modal
