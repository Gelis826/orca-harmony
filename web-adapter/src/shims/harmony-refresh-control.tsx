import React, { useEffect, useMemo, useRef, useState, type ReactNode } from 'react'
import { ActivityIndicator, StyleSheet, View, type StyleProp, type ViewProps, type ViewStyle } from 'react-native'
import { getHarmonyInitialState, subscribeHarmonyEvent } from '../bridge/harmony-bridge-client'
import { selectionAsync } from './expo-haptics'

export interface HarmonyRefreshControlProps extends ViewProps {
  refreshing: boolean
  onRefresh?: () => void
  enabled?: boolean
  colors?: string[]
  tintColor?: string
  progressBackgroundColor?: string
  progressViewOffset?: number
  title?: string
  titleColor?: string
  children?: ReactNode
}

export const PULL_DEADZONE_PX = 6
export const PULL_TRIGGER_PX = 56
export const MAX_PULL_PX = 84
const INDICATOR_SIZE = 36
const INDICATOR_TEST_ID = 'orca-refresh-indicator'
const GHOST_CLICK_GUARD_MS = 450

export interface ScrollableElementLike {
  scrollTop: number
  scrollHeight: number
  clientHeight: number
  scrollWidth?: number
  clientWidth?: number
  tagName?: string
  isContentEditable?: boolean
  parentElement: ScrollableElementLike | null
  firstElementChild: ScrollableElementLike | null
  children?: ArrayLike<ScrollableElementLike>
  getAttribute?: (name: string) => string | null
  style?: {
    overflowY?: string
    overflowX?: string
    overscrollBehaviorY?: string
    pointerEvents?: string
    userSelect?: string
    webkitUserSelect?: string
  }
}

export interface PullRefreshGestureCallbacks {
  isEnabled: () => boolean
  isRefreshing: () => boolean
  onPullChange: (pullPx: number, armed: boolean) => void
  onPullStart?: (target: unknown, scroller: ScrollableElementLike | null) => void
  onPullEnd?: (didPull: boolean, scroller: ScrollableElementLike | null) => void
  onTriggerHaptic: () => void
  onRefresh: () => void
  getDocumentScrollTop?: () => number
}

export interface TouchPointLike {
  clientX: number
  clientY: number
}

export interface TouchEventLike {
  touches: ArrayLike<TouchPointLike>
  target: unknown
  cancelable?: boolean
  preventDefault?: () => void
}

function isIndicatorElement(el: ScrollableElementLike | null | undefined): boolean {
  return Boolean(el?.getAttribute?.('data-testid') === INDICATOR_TEST_ID)
}

function isScrollableX(el: ScrollableElementLike): boolean {
  const sw = el.scrollWidth ?? 0
  const cw = el.clientWidth ?? 0
  if (sw <= cw + 1) {
    return false
  }
  const inlineOverflow = el.style?.overflowX
  if (inlineOverflow === 'auto' || inlineOverflow === 'scroll') {
    return true
  }
  if (inlineOverflow === 'hidden' || inlineOverflow === 'clip' || inlineOverflow === 'visible') {
    return false
  }
  if (typeof window !== 'undefined' && typeof window.getComputedStyle === 'function') {
    try {
      const computed = window.getComputedStyle(el as unknown as Element).overflowX
      return computed === 'auto' || computed === 'scroll'
    } catch {
      // Ignore synthetic test elements
    }
  }
  return false
}

function isEditableElementLike(el: ScrollableElementLike): boolean {
  const tag = el.tagName?.toUpperCase()
  return tag === 'INPUT' || tag === 'TEXTAREA' || el.isContentEditable === true
}

/**
 * Returns true if the touch started inside an editable text field or a horizontally scrollable
 * sub-container (e.g. horizontal chip rail, code block, or table), so pull-to-refresh never
 * interferes with typing or horizontal panning at scrollTop === 0.
 */
export function hasBlockingStartAncestor(
  wrapper: ScrollableElementLike,
  target: unknown
): boolean {
  let cursor =
    target && typeof target === 'object' && 'parentElement' in target
      ? (target as ScrollableElementLike)
      : null
  while (cursor && cursor !== wrapper) {
    if (isEditableElementLike(cursor) || isScrollableX(cursor)) {
      return true
    }
    cursor = cursor.parentElement
  }
  return false
}

function isScrollableY(el: ScrollableElementLike): boolean {
  if (el.scrollTop > 0) {
    return true
  }
  const inlineOverflow = el.style?.overflowY
  if (inlineOverflow === 'auto' || inlineOverflow === 'scroll') {
    return true
  }
  if (inlineOverflow === 'hidden' || inlineOverflow === 'clip' || inlineOverflow === 'visible') {
    return false
  }
  if (typeof window !== 'undefined' && typeof window.getComputedStyle === 'function') {
    try {
      const computed = window.getComputedStyle(el as unknown as Element).overflowY
      return computed === 'auto' || computed === 'scroll'
    } catch {
      // Ignore synthetic test elements that are not real DOM Elements
    }
  }
  return el.scrollHeight > el.clientHeight + 1
}

/**
 * Finds the real vertical scroll container inside the `RefreshControl` wrapper (normally
 * `react-native-web`'s `ScrollViewBase`, rendered directly as the first non-indicator child)
 * and checks whether any scrollable ancestor between `target` and `wrapper` is already scrolled.
 */
export function findActiveScrollContainer(
  wrapper: ScrollableElementLike,
  target: unknown
): { scroller: ScrollableElementLike | null; hasScrolledAncestor: boolean } {
  let hasScrolledAncestor = wrapper.scrollTop > 0
  let matchedScrollable: ScrollableElementLike | null = null

  let cursor =
    target && typeof target === 'object' && 'parentElement' in target
      ? (target as ScrollableElementLike)
      : null

  while (cursor && cursor !== wrapper) {
    if (!isIndicatorElement(cursor)) {
      if (cursor.scrollTop > 0) {
        hasScrolledAncestor = true
        if (!matchedScrollable) {
          matchedScrollable = cursor
        }
      } else if (!matchedScrollable && isScrollableY(cursor)) {
        matchedScrollable = cursor
      }
    }
    cursor = cursor.parentElement
  }

  if (matchedScrollable) {
    return { scroller: matchedScrollable, hasScrolledAncestor }
  }

  const children = wrapper.children
  if (children && children.length > 0) {
    for (let i = 0; i < children.length; i += 1) {
      const child = children[i]
      if (child && !isIndicatorElement(child)) {
        if (child.scrollTop > 0) {
          hasScrolledAncestor = true
        }
        return { scroller: child, hasScrolledAncestor }
      }
    }
  }

  const first = wrapper.firstElementChild
  if (first && !isIndicatorElement(first)) {
    if (first.scrollTop > 0) {
      hasScrolledAncestor = true
    }
    return { scroller: first, hasScrolledAncestor }
  }

  return { scroller: null, hasScrolledAncestor }
}

/**
 * Strips scrollable overflow declarations inherited from `react-native-web`'s `ScrollView`
 * `baseVertical` style (`overflowY: 'auto'`, `WebkitOverflowScrolling`, `scrollSnapType`) while
 * preserving all layout/flex properties (`flex`, `flexGrow`, `flexShrink`, `height`, `width`, etc.).
 *
 * Explicitly sets `overflowX: 'hidden'` and `overflowY: 'hidden'` (longhands) because RNW's
 * `createReactDOMStyle` lets longhand `overflowY: 'auto'` override shorthand `overflow: 'hidden'`.
 */
export function buildRefreshWrapperStyle(
  incomingStyle: StyleProp<ViewStyle>
): Record<string, unknown> {
  const flat = (StyleSheet.flatten(incomingStyle) ?? {}) as Record<string, unknown>
  const cleaned: Record<string, unknown> = {}
  for (const [key, value] of Object.entries(flat)) {
    if (
      key === 'overflow' ||
      key === 'overflowX' ||
      key === 'overflowY' ||
      key === 'WebkitOverflowScrolling' ||
      key === 'scrollSnapType' ||
      key === 'transform'
    ) {
      continue
    }
    cleaned[key] = value
  }
  return {
    ...cleaned,
    position: 'relative',
    minHeight: cleaned.minHeight ?? 0,
    overflow: 'hidden',
    overflowX: 'hidden',
    overflowY: 'hidden'
  }
}

export function createPullRefreshGestureController(
  wrapper: ScrollableElementLike,
  callbacks: PullRefreshGestureCallbacks
) {
  let phase: 'idle' | 'pending' | 'pulling' = 'idle'
  let startX = 0
  let startY = 0
  let currentPull = 0
  let hapticFired = false
  let activeScroller: ScrollableElementLike | null = null
  let startTarget: unknown = null

  const getDocScrollTop = () => {
    if (callbacks.getDocumentScrollTop) {
      return callbacks.getDocumentScrollTop()
    }
    if (typeof document !== 'undefined') {
      return document.scrollingElement?.scrollTop ?? 0
    }
    return 0
  }

  const reset = () => {
    const wasPulling = phase === 'pulling'
    const prevScroller = activeScroller
    const hadPull = currentPull !== 0 || hapticFired || wasPulling
    phase = 'idle'
    currentPull = 0
    hapticFired = false
    activeScroller = null
    startTarget = null
    if (wasPulling) {
      callbacks.onPullEnd?.(true, prevScroller)
    }
    if (hadPull) {
      callbacks.onPullChange(0, false)
    }
  }

  const onTouchStart = (event: TouchEventLike) => {
    if (
      !callbacks.isEnabled() ||
      callbacks.isRefreshing() ||
      !event.touches ||
      event.touches.length !== 1
    ) {
      reset()
      return
    }
    if (getDocScrollTop() > 0 || wrapper.scrollTop > 0) {
      reset()
      return
    }
    if (hasBlockingStartAncestor(wrapper, event.target)) {
      reset()
      return
    }
    const { scroller, hasScrolledAncestor } = findActiveScrollContainer(wrapper, event.target)
    if (!scroller || hasScrolledAncestor || scroller.scrollTop > 0) {
      reset()
      return
    }
    const touch = event.touches[0]!
    startX = touch.clientX
    startY = touch.clientY
    currentPull = 0
    hapticFired = false
    activeScroller = scroller
    startTarget = event.target
    phase = 'pending'
  }

  const onTouchMove = (event: TouchEventLike) => {
    if (phase === 'idle') {
      return
    }
    if (!event.touches || event.touches.length !== 1) {
      reset()
      return
    }
    if (
      getDocScrollTop() > 0 ||
      wrapper.scrollTop > 0 ||
      !activeScroller ||
      activeScroller.scrollTop > 0
    ) {
      reset()
      return
    }

    const touch = event.touches[0]!
    const dx = touch.clientX - startX
    const dy = touch.clientY - startY

    if (phase === 'pending') {
      // Any upward scroll or horizontal gesture immediately hands control back to native scroll.
      if (dy <= 0) {
        reset()
        return
      }
      if (Math.abs(dx) > 6 && Math.abs(dx) >= Math.abs(dy)) {
        reset()
        return
      }
      if (dy < PULL_DEADZONE_PX) {
        // On 120Hz/240Hz real touchscreens (HarmonyOS ArkWeb), initial downward touchmove deltas
        // are 2-5px. Require at least 3px vertical travel and clear vertical dominance (1.5x dx)
        // before calling preventDefault so 1-2px vertical jitter during horizontal swipes never
        // locks Blink out of native horizontal scrolling.
        if (
          dy >= 3 &&
          dy > Math.abs(dx) * 1.5 &&
          event.cancelable &&
          typeof event.preventDefault === 'function'
        ) {
          event.preventDefault()
        }
        return
      }
      if (Math.abs(dx) * 1.4 >= dy) {
        reset()
        return
      }
      phase = 'pulling'
      callbacks.onPullStart?.(startTarget, activeScroller)
    }

    // phase === 'pulling'
    if (dy <= 0) {
      reset()
      return
    }

    const damped = Math.min(MAX_PULL_PX, Math.round((dy - PULL_DEADZONE_PX) * 0.45))
    currentPull = damped
    const nowArmed = damped >= PULL_TRIGGER_PX
    callbacks.onPullChange(damped, nowArmed)

    if (nowArmed && !hapticFired) {
      hapticFired = true
      callbacks.onTriggerHaptic()
    }

    if (event.cancelable && typeof event.preventDefault === 'function') {
      event.preventDefault()
    }
  }

  const onTouchEnd = () => {
    if (phase === 'idle') {
      return
    }
    const shouldRefresh = phase === 'pulling' && currentPull >= PULL_TRIGGER_PX
    reset()
    if (shouldRefresh) {
      callbacks.onRefresh()
    }
  }

  const onScroll = () => {
    if (phase === 'idle') {
      return
    }
    if (wrapper.scrollTop > 0 || (activeScroller && activeScroller.scrollTop > 0)) {
      reset()
    }
  }

  return {
    onTouchStart,
    onTouchMove,
    onTouchEnd,
    onCancel: reset,
    onScroll,
    getState: () => ({ phase, pullPx: currentPull })
  }
}

function isEditableElement(el: Element | null): boolean {
  if (!el || typeof HTMLElement === 'undefined' || !(el instanceof HTMLElement)) {
    return false
  }
  const tag = el.tagName
  return tag === 'INPUT' || tag === 'TEXTAREA' || el.isContentEditable
}

/**
 * Cancels any active RNW `Pressable` / `TouchableOpacity` press highlight on `target` when a
 * pull-to-refresh drag takes over.
 *
 * RNW's global `ResponderSystem` listens to `touchcancel` on `document` (bubble phase) and calls
 * `onResponderTerminate` on the active Pressable (flipping `pressed` back to `false` and clearing
 * its 50ms/450ms press timers). Using `new Event('touchcancel', { bubbles: true })` leaves
 * `changedTouches` undefined so RNW's `createResponderEvent` takes its safe fallback branch.
 */
export function cancelActivePressTarget(
  target: unknown,
  fallbackContainer: EventTarget | null
): void {
  const dispatchNode =
    target && typeof (target as EventTarget).dispatchEvent === 'function'
      ? (target as EventTarget)
      : fallbackContainer
  if (dispatchNode) {
    try {
      dispatchNode.dispatchEvent(new Event('touchcancel', { bubbles: true, cancelable: false }))
    } catch {
      // Best-effort
    }
    if (typeof PointerEvent === 'function') {
      try {
        dispatchNode.dispatchEvent(
          new PointerEvent('pointercancel', {
            bubbles: true,
            cancelable: false,
            pointerType: 'touch'
          })
        )
      } catch {
        // Best-effort
      }
    }
  }
  if (
    typeof document !== 'undefined' &&
    document.activeElement instanceof HTMLElement &&
    !isEditableElement(document.activeElement) &&
    fallbackContainer instanceof Node &&
    fallbackContainer.contains(document.activeElement)
  ) {
    try {
      document.activeElement.blur()
    } catch {
      // Best-effort
    }
  }
}

/**
 * HarmonyOS shim for React Native's `RefreshControl` (`react-native-web/dist/exports/RefreshControl`).
 *
 * `react-native-web`'s `ScrollView` wraps its own `ScrollViewBase` inside `RefreshControl` via
 * `React.cloneElement(refreshControl, { style: props.style }, scrollView)`.
 *
 * Key design invariants:
 * 1. Never wrap `{children}` in an extra `<View>` and never apply `translateY`/`marginTop` to the
 *    list itself — the indicator is a purely floating `position: 'absolute'` capsule.
 * 2. Strip `overflowY: 'auto'` from the outer wrapper's cloned `ScrollView` style so only the
 *    direct child `ScrollViewBase` scrolls, with `overscroll-behavior-y: contain`.
 * 3. Keep `{ passive: false }` `touchmove` registered on mount (required by Blink/ArkWeb's GPU
 *    compositor hit-test before `touchstart`), returning immediately without `preventDefault()`
 *    whenever `phase === 'idle'` (`scrollTop > 0`, upward drag, or horizontal swipe) so scrolling
 *    down and returning to top never traps or freezes.
 * 4. Do NOT cancel on `pointercancel` (Chromium/ArkWeb fires `pointercancel` during scroll/overscroll
 *    negotiation while the touch stream is still live).
 * 5. On entering `'pulling'`, cancel active `Pressable` highlight via synthetic `touchcancel` +
 *    temporary `pointer-events: none` / `user-select: none` on the list content and suppress any
 *    trailing ghost `click` on release, while leaving ordinary taps completely untouched.
 */
export function RefreshControl(props: HarmonyRefreshControlProps) {
  const {
    refreshing,
    onRefresh,
    enabled = true,
    colors,
    tintColor,
    progressBackgroundColor,
    progressViewOffset = 0,
    title: _title,
    titleColor: _titleColor,
    style,
    children,
    ...rest
  } = props

  const wrapperRef = useRef<HTMLDivElement | null>(null)
  const cancelActivePullRef = useRef<(() => void) | null>(null)
  const [pullPx, setPullPx] = useState(0)
  const [armed, setArmed] = useState(false)
  const [colorScheme, setColorScheme] = useState<'light' | 'dark'>(
    () => getHarmonyInitialState().colorScheme
  )

  const latestRef = useRef({ refreshing, onRefresh, enabled })
  latestRef.current = { refreshing, onRefresh, enabled }

  useEffect(() => {
    return subscribeHarmonyEvent('colorSchemeChange', ({ colorScheme: next }) => {
      setColorScheme(next)
    })
  }, [])

  // Ensure no residual pull state or `pointer-events: none` lock survives refreshing/enabled transitions.
  useEffect(() => {
    cancelActivePullRef.current?.()
    setPullPx(0)
    setArmed(false)
  }, [refreshing, enabled])

  useEffect(() => {
    const node = wrapperRef.current
    if (!node || typeof node.addEventListener !== 'function') {
      return
    }

    // Lock outer container non-scrollable and contain overscroll on the direct ScrollView child.
    node.style.overflowX = 'hidden'
    node.style.overflowY = 'hidden'
    const applyChildOverscroll = () => {
      const { scroller } = findActiveScrollContainer(node as unknown as ScrollableElementLike, null)
      if (scroller?.style) {
        scroller.style.overscrollBehaviorY = 'contain'
      }
    }
    applyChildOverscroll()

    let suppressingSyntheticCancel = false
    let ghostClickBlockedUntil = 0
    let lockedScroller: ScrollableElementLike | null = null
    let savedPointerEvents = ''
    let savedUserSelect = ''
    let savedWebkitUserSelect = ''

    const unlockScrollerInteraction = () => {
      if (!lockedScroller?.style) {
        lockedScroller = null
        return
      }
      lockedScroller.style.pointerEvents = savedPointerEvents
      lockedScroller.style.userSelect = savedUserSelect
      lockedScroller.style.webkitUserSelect = savedWebkitUserSelect
      lockedScroller = null
      savedPointerEvents = ''
      savedUserSelect = ''
      savedWebkitUserSelect = ''
    }

    const lockScrollerInteraction = (scroller: ScrollableElementLike | null) => {
      if (!scroller?.style || lockedScroller === scroller) {
        return
      }
      unlockScrollerInteraction()
      lockedScroller = scroller
      savedPointerEvents = scroller.style.pointerEvents ?? ''
      savedUserSelect = scroller.style.userSelect ?? ''
      savedWebkitUserSelect = scroller.style.webkitUserSelect ?? ''
      scroller.style.pointerEvents = 'none'
      scroller.style.userSelect = 'none'
      scroller.style.webkitUserSelect = 'none'
    }

    const controller = createPullRefreshGestureController(
      node as unknown as ScrollableElementLike,
      {
        isEnabled: () => latestRef.current.enabled && Boolean(latestRef.current.onRefresh),
        isRefreshing: () => latestRef.current.refreshing,
        onPullChange: (nextPull, nextArmed) => {
          setPullPx(nextPull)
          setArmed(nextArmed)
        },
        onPullStart: (target, scroller) => {
          lockScrollerInteraction(scroller)
          suppressingSyntheticCancel = true
          try {
            cancelActivePressTarget(target, node)
          } finally {
            suppressingSyntheticCancel = false
          }
        },
        onPullEnd: (didPull) => {
          unlockScrollerInteraction()
          if (didPull) {
            ghostClickBlockedUntil = Date.now() + GHOST_CLICK_GUARD_MS
          }
        },
        onTriggerHaptic: () => {
          void selectionAsync()
        },
        onRefresh: () => {
          latestRef.current.onRefresh?.()
        }
      }
    )

    const handleTouchStart = (e: TouchEvent) => {
      ghostClickBlockedUntil = 0
      applyChildOverscroll()
      controller.onTouchStart(e as unknown as TouchEventLike)
    }
    const handleTouchMove = (e: TouchEvent) => {
      controller.onTouchMove(e as unknown as TouchEventLike)
    }
    const handleTouchEnd = () => {
      controller.onTouchEnd()
    }
    const cancelAllPullInteraction = () => {
      ghostClickBlockedUntil = 0
      unlockScrollerInteraction()
      controller.onCancel()
    }
    cancelActivePullRef.current = cancelAllPullInteraction

    const handleCancel = () => {
      if (suppressingSyntheticCancel) {
        return
      }
      cancelAllPullInteraction()
    }
    const handleVisibilityChange = () => {
      if (typeof document !== 'undefined' && document.visibilityState !== 'visible') {
        cancelAllPullInteraction()
      }
    }
    const unsubBottomTabPress = subscribeHarmonyEvent('bottomTabPress', () => {
      cancelAllPullInteraction()
    })
    const handleScroll = () => {
      controller.onScroll()
    }
    const handleCaptureClick = (e: MouseEvent) => {
      if (ghostClickBlockedUntil > 0 && Date.now() <= ghostClickBlockedUntil) {
        ghostClickBlockedUntil = 0
        e.preventDefault()
        e.stopPropagation()
      }
    }

    // Keep `{ passive: false }` registered on mount so Chromium/ArkWeb's GPU compositor preserves
    // cancelable touchmove delivery at scrollTop === 0; mid-list moves exit immediately in O(1).
    node.addEventListener('touchstart', handleTouchStart, { passive: true })
    node.addEventListener('touchmove', handleTouchMove, { passive: false })
    node.addEventListener('touchend', handleTouchEnd, { passive: true })
    node.addEventListener('touchcancel', handleCancel, { passive: true })
    node.addEventListener('scroll', handleScroll, { capture: true, passive: true })
    node.addEventListener('click', handleCaptureClick, { capture: true })
    if (typeof window !== 'undefined' && typeof window.addEventListener === 'function') {
      window.addEventListener('blur', handleCancel)
    }
    if (typeof document !== 'undefined' && typeof document.addEventListener === 'function') {
      document.addEventListener('visibilitychange', handleVisibilityChange)
    }

    return () => {
      if (cancelActivePullRef.current === cancelAllPullInteraction) {
        cancelActivePullRef.current = null
      }
      unsubBottomTabPress()
      cancelAllPullInteraction()
      node.removeEventListener('touchstart', handleTouchStart)
      node.removeEventListener('touchmove', handleTouchMove)
      node.removeEventListener('touchend', handleTouchEnd)
      node.removeEventListener('touchcancel', handleCancel)
      node.removeEventListener('scroll', handleScroll, { capture: true })
      node.removeEventListener('click', handleCaptureClick, { capture: true })
      if (typeof window !== 'undefined' && typeof window.removeEventListener === 'function') {
        window.removeEventListener('blur', handleCancel)
      }
      if (typeof document !== 'undefined' && typeof document.removeEventListener === 'function') {
        document.removeEventListener('visibilitychange', handleVisibilityChange)
      }
    }
  }, [])

  const wrapperStyle = useMemo(
    () => buildRefreshWrapperStyle(style) as ViewStyle,
    [style]
  )

  const indicatorColor =
    tintColor || colors?.[0] || (colorScheme === 'dark' ? '#e5e7eb' : '#4b5563')
  const capsuleBg =
    progressBackgroundColor ||
    (colorScheme === 'dark' ? 'rgba(38, 38, 42, 0.94)' : 'rgba(255, 255, 255, 0.96)')
  const capsuleBorder =
    colorScheme === 'dark' ? 'rgba(255, 255, 255, 0.12)' : 'rgba(0, 0, 0, 0.08)'

  const showIndicator = refreshing || pullPx > 2
  const capsuleTranslateY = refreshing
    ? 14
    : Math.min(52, Math.round(pullPx * 0.8)) - 14
  const capsuleOpacity = refreshing ? 1 : Math.min(1, pullPx / 24)
  const capsuleScale = refreshing
    ? 1
    : armed
      ? 1.06
      : 0.84 + 0.16 * Math.min(1, pullPx / PULL_TRIGGER_PX)

  return (
    <View {...rest} ref={wrapperRef as never} style={wrapperStyle}>
      {children}
      {showIndicator ? (
        <View
          pointerEvents="none"
          testID={INDICATOR_TEST_ID}
          style={{
            position: 'absolute',
            top: progressViewOffset,
            left: 0,
            right: 0,
            alignItems: 'center',
            justifyContent: 'flex-start',
            zIndex: 30,
            opacity: capsuleOpacity,
            transform: [{ translateY: capsuleTranslateY }, { scale: capsuleScale }]
          }}
        >
          <View
            style={{
              width: INDICATOR_SIZE,
              height: INDICATOR_SIZE,
              borderRadius: INDICATOR_SIZE / 2,
              backgroundColor: capsuleBg,
              borderWidth: StyleSheet.hairlineWidth,
              borderColor: capsuleBorder,
              alignItems: 'center',
              justifyContent: 'center',
              shadowColor: '#000000',
              shadowOpacity: colorScheme === 'dark' ? 0.35 : 0.12,
              shadowRadius: 8,
              shadowOffset: { width: 0, height: 2 }
            }}
          >
            <ActivityIndicator size="small" color={indicatorColor} />
          </View>
        </View>
      ) : null}
    </View>
  )
}

export default RefreshControl
