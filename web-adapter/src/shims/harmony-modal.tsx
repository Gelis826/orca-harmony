import React, {
  createContext,
  forwardRef,
  useContext,
  useEffect,
  useLayoutEffect,
  useMemo,
  useRef,
  useState,
  type ReactNode
} from 'react'
import OriginalModal from '@rnw-modal-original'
import { SafeAreaInsetsContext } from 'react-native-safe-area-context'
import { useBackClaim } from './harmony-back-claim'
import {
  getHomeFullBleedBottom,
  getLatestKeyboardHeight,
  getLatestNativeBottomInset,
  registerVisibleHarmonyModal,
  resolveEffectiveHarmonySafeAreaInsets,
  subscribeHarmonyModalMetrics,
  subscribeHomeFullBleedBottom
} from './harmony-home-overlay-inset'

/**
 * True inside any `<Modal>` subtree (e.g. `HomeMoreSheet`'s `BottomDrawer`, `ActionSheet`,
 * `MobileImageViewer`, `MobileArtifacts`). Used by `MobileHomeTabBar` so embedded preview bars
 * rendered inside a modal do not inherit the primary Home host tab bar's native-bar delegation
 * and never reveal the raw flat Web tab bar on HarmonyOS.
 */
export const InsideHarmonyModalContext = createContext<boolean>(false)

export interface HarmonyModalProps {
  visible?: boolean
  onRequestClose?: () => void
  children?: ReactNode
  [key: string]: unknown
}

/**
 * Wraps `react-native-web`'s `Modal` so every visible `<Modal>`:
 * 1. Claims HarmonyOS system Back gestures when `onRequestClose` is provided.
 * 2. Registers in an O(1) visible-modal counter so `ImmersiveTabBar` hides cleanly without a
 *    `document.body` MutationObserver.
 * 3. Supplies a Modal-local `SafeAreaInsetsContext.Provider` restoring `nativeBottomInset`
 *    (when Home is full-bleed and the soft keyboard is closed) strictly inside the Modal subtree
 *    so opening/closing a drawer causes ZERO re-renders on Home or cached background tabs.
 */
export const Modal = forwardRef<unknown, HarmonyModalProps>(function HarmonyModal(
  props,
  forwardedRef
) {
  const { children, ...rest } = props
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

  useLayoutEffect(() => {
    if (!isVisible) {
      return
    }
    return registerVisibleHarmonyModal()
  }, [isVisible])

  const parentInsets = useContext(SafeAreaInsetsContext)
  const [fullBleedHome, setFullBleedHome] = useState<boolean>(getHomeFullBleedBottom)
  const [metrics, setMetrics] = useState<{ nativeBottom: number; keyboardHeight: number }>(() => ({
    nativeBottom: getLatestNativeBottomInset(),
    keyboardHeight: getLatestKeyboardHeight()
  }))

  useEffect(() => {
    if (!isVisible) {
      return
    }
    setFullBleedHome(getHomeFullBleedBottom())
    setMetrics({
      nativeBottom: getLatestNativeBottomInset(),
      keyboardHeight: getLatestKeyboardHeight()
    })
    const unsubFullBleed = subscribeHomeFullBleedBottom(setFullBleedHome)
    const unsubMetrics = subscribeHarmonyModalMetrics(() => {
      const nextBottom = getLatestNativeBottomInset()
      const nextKb = getLatestKeyboardHeight()
      setMetrics((prev) =>
        prev.nativeBottom === nextBottom && prev.keyboardHeight === nextKb
          ? prev
          : { nativeBottom: nextBottom, keyboardHeight: nextKb }
      )
    })
    return () => {
      unsubFullBleed()
      unsubMetrics()
    }
  }, [isVisible])

  const modalInsets = useMemo(() => {
    const base = parentInsets ?? { top: 0, right: 0, bottom: 0, left: 0 }
    return resolveEffectiveHarmonySafeAreaInsets(
      { ...base, nativeBottom: metrics.nativeBottom },
      metrics.keyboardHeight,
      isVisible && fullBleedHome
    )
  }, [parentInsets, metrics.nativeBottom, metrics.keyboardHeight, isVisible, fullBleedHome])

  return React.createElement(
    OriginalModal,
    { ...rest, ref: forwardedRef },
    React.createElement(
      InsideHarmonyModalContext.Provider,
      { value: true },
      React.createElement(
        SafeAreaInsetsContext.Provider,
        { value: modalInsets },
        children as ReactNode
      )
    )
  )
})

export default Modal
