import React from 'react'

export interface GestureLike {
  handlerName?: string
  gestures?: GestureLike[]
  toGestureArray?: () => GestureLike[]
  handlers?: {
    onStart?: (...args: unknown[]) => unknown
    onFinalize?: (...args: unknown[]) => unknown
  }
  config?: {
    activateAfterLongPress?: number
    simultaneousWith?: GestureLike[]
    activeOffsetYStart?: number
    activeOffsetYEnd?: number
    activeOffsetXStart?: number
    activeOffsetXEnd?: number
  }
}

export function flattenGestures(gesture: unknown): GestureLike[] {
  if (!gesture || typeof gesture !== 'object') {
    return []
  }
  const g = gesture as GestureLike
  if (Array.isArray(g.gestures)) {
    return g.gestures.flatMap(flattenGestures)
  }
  if (typeof g.toGestureArray === 'function') {
    try {
      const arr = g.toGestureArray()
      if (Array.isArray(arr)) {
        return arr
      }
    } catch {
      // Fall back to single gesture object
    }
  }
  return [g]
}

function isNativeGesture(gesture: unknown): boolean {
  if (!gesture || typeof gesture !== 'object') {
    return false
  }
  return (gesture as GestureLike).handlerName === 'NativeViewGestureHandler'
}

export function hasLongPressPanGesture(gesture: unknown): boolean {
  const list = flattenGestures(gesture)
  for (const g of list) {
    if (
      g?.handlerName === 'PanGestureHandler' &&
      typeof g?.config?.activateAfterLongPress === 'number' &&
      g.config.activateAfterLongPress > 0
    ) {
      return true
    }
  }
  return false
}

export function hasSimultaneousNativeGesture(gesture: unknown): boolean {
  const list = flattenGestures(gesture)
  for (const g of list) {
    const simultaneous = g?.config?.simultaneousWith
    if (Array.isArray(simultaneous) && simultaneous.some(isNativeGesture)) {
      return true
    }
  }
  return false
}

export function hasVerticalPanOffsetOnly(gesture: unknown): boolean {
  const list = flattenGestures(gesture)
  for (const g of list) {
    if (g?.handlerName !== 'PanGestureHandler') {
      continue
    }
    const cfg = g.config
    const hasY =
      typeof cfg?.activeOffsetYStart === 'number' || typeof cfg?.activeOffsetYEnd === 'number'
    const hasX =
      typeof cfg?.activeOffsetXStart === 'number' || typeof cfg?.activeOffsetXEnd === 'number'
    if (hasY && !hasX) {
      return true
    }
  }
  return false
}

function getElementComponentName(node: React.ReactElement): string {
  const type = node.type as
    | string
    | { displayName?: string; name?: string; render?: { displayName?: string; name?: string } }
  if (typeof type === 'string') {
    return type
  }
  if (type && typeof type === 'object') {
    return type.displayName || type.name || type.render?.displayName || type.render?.name || ''
  }
  if (typeof type === 'function') {
    const fn = type as { displayName?: string; name?: string }
    return fn.displayName || fn.name || ''
  }
  return ''
}

const SCROLLABLE_LIST_NAME_RE = /(?:FlatList|SectionList|ScrollView|VirtualizedList)/i

/**
 * Returns true when the React subtree inside a `GestureDetector` contains a scrollable list
 * container (e.g. `MobileDiffReviewLines` wrapping `<FlatList>`), distinguishing full-list
 * long-press selection surfaces from leaf drag handles (e.g. `DragReorderRow`'s `{grip}`).
 */
export function treeContainsScrollableList(node: unknown, depth = 0): boolean {
  if (!node || depth > 6) {
    return false
  }
  if (Array.isArray(node)) {
    return node.some((child) => treeContainsScrollableList(child, depth + 1))
  }
  if (!React.isValidElement(node)) {
    return false
  }
  const name = getElementComponentName(node)
  if (name && SCROLLABLE_LIST_NAME_RE.test(name)) {
    return true
  }
  const props = node.props as Record<string, unknown> | null | undefined
  if (props && typeof props === 'object') {
    const hasListDataProps =
      (Array.isArray(props.data) || Array.isArray(props.sections)) &&
      typeof props.renderItem === 'function'
    if (hasListDataProps || typeof props.scrollEnabled === 'boolean') {
      return true
    }
    if ('children' in props && props.children) {
      return treeContainsScrollableList(props.children, depth + 1)
    }
  }
  return false
}

export function treeContainsNativeScrollDetector(node: unknown, depth = 0): boolean {
  if (!node || depth > 5) {
    return false
  }
  if (Array.isArray(node)) {
    return node.some((child) => treeContainsNativeScrollDetector(child, depth + 1))
  }
  if (!React.isValidElement(node)) {
    return false
  }
  const props = node.props as Record<string, unknown> | null | undefined
  if (props && typeof props === 'object') {
    if ('gesture' in props && flattenGestures(props.gesture).some(isNativeGesture)) {
      return true
    }
    if ('children' in props && props.children) {
      return treeContainsNativeScrollDetector(props.children, depth + 1)
    }
  }
  return false
}

/**
 * True for a long-press-activated Pan detector wrapping a scrollable list container (such as
 * `MobileDiffReviewLines`), NOT for leaf reorder handles (`DragReorderRow`).
 */
export function isLongPressScrollContainerGesture(gesture: unknown, children: unknown): boolean {
  return hasLongPressPanGesture(gesture) && treeContainsScrollableList(children)
}

/**
 * True for a vertical-offset Pan detector running simultaneously with a nested `Gesture.Native()`
 * ScrollView (such as `BottomDrawer` and `Sheet` content drag-to-dismiss).
 */
export function isVerticalDrawerSimultaneousPan(gesture: unknown, children: unknown): boolean {
  return (
    hasSimultaneousNativeGesture(gesture) &&
    hasVerticalPanOffsetOnly(gesture) &&
    treeContainsNativeScrollDetector(children)
  )
}

/**
 * Pure top-of-scroll downward-drag guard for vertical `BottomDrawer` / `Sheet` content pans.
 * Prevents Blink/ArkWeb from interpreting a top-edge downward dismiss drag under `touch-action: pan-y`
 * as native scroll/overscroll and cancelling RNGH via `pointercancel`, while leaving upward
 * content scrolling and mid-list scrolling 100% native.
 */
export function createVerticalDrawerTopDragGuard(
  findScroller: (target: unknown) => { scrollTop: number } | null
) {
  let tracking = false
  let startX = 0
  let startY = 0
  let activeScroller: { scrollTop: number } | null = null

  const reset = () => {
    tracking = false
    activeScroller = null
  }

  return {
    onTouchStart(event: { touches?: ArrayLike<{ clientX: number; clientY: number }>; target?: unknown }) {
      if (!event.touches || event.touches.length !== 1) {
        reset()
        return
      }
      const scroller = findScroller(event.target)
      if (scroller && scroller.scrollTop > 0) {
        reset()
        return
      }
      const touch = event.touches[0]!
      startX = touch.clientX
      startY = touch.clientY
      activeScroller = scroller
      tracking = true
    },
    onTouchMove(event: {
      touches?: ArrayLike<{ clientX: number; clientY: number }>
      cancelable?: boolean
      preventDefault?: () => void
    }) {
      if (!tracking) {
        return
      }
      if (!event.touches || event.touches.length !== 1) {
        reset()
        return
      }
      if (activeScroller && activeScroller.scrollTop > 0) {
        reset()
        return
      }
      const touch = event.touches[0]!
      const dx = touch.clientX - startX
      const dy = touch.clientY - startY
      if (dy < 0) {
        // Upward drag scrolls drawer content natively.
        reset()
        return
      }
      if (Math.abs(dx) > 6 && Math.abs(dx) >= Math.abs(dy)) {
        reset()
        return
      }
      if (dy >= 3 && dy > Math.abs(dx) * 1.5 && event.cancelable && typeof event.preventDefault === 'function') {
        event.preventDefault()
      }
    },
    onTouchEnd: reset,
    onTouchCancel: reset
  }
}

/**
 * Resolves a safe CSS `touch-action` default for React Native Gesture Handler v3 on HarmonyOS ArkWeb.
 *
 * RNGH v3 defaults every web `GestureDetector` without an explicit `touchAction` prop to
 * `touch-action: none`, which causes Blink/ArkWeb to freeze native touch scrolling inside nested
 * `FlatList`/`ScrollView` containers (e.g. `MobileDiffReviewLines`, `BottomDrawer`, `Sheet`,
 * `RightDrawer`). Preserving explicit caller `touchAction` and leaf drag handles (such as
 * `DragReorderRow`'s grip, which requires `touch-action: none` so long-press reorder is never
 * cancelled by scroll) while granting `pan-x pan-y` (for long-press range pickers wrapping a
 * scrollable list) or `pan-y` (for pan detectors wrapping a simultaneous `Gesture.Native()` scroll
 * container) unfreezes touch scroll without breaking gestures.
 */
export function resolveHarmonyDefaultTouchAction(
  gesture: unknown,
  children: unknown,
  explicitTouchAction: string | undefined
): string | undefined {
  if (explicitTouchAction !== undefined) {
    return explicitTouchAction
  }
  const list = flattenGestures(gesture)
  if (list.length === 0) {
    return undefined
  }
  if (isLongPressScrollContainerGesture(gesture, children)) {
    return 'pan-x pan-y'
  }
  if (hasSimultaneousNativeGesture(gesture) && treeContainsNativeScrollDetector(children)) {
    return 'pan-y'
  }
  return undefined
}

export interface ScrollerCacheNodeLike {
  scrollTop: number
  isConnected?: boolean
  parentElement?: ScrollerCacheNodeLike | null
  style?: { overflowY?: string }
  contains?: (other: unknown) => boolean
  querySelectorAll?: (selector: string) => ArrayLike<ScrollerCacheNodeLike>
}

/**
 * Creates a WeakMap-backed scroller resolver for `GestureDetector` vertical drawer guards.
 * Eliminates repeated full-subtree `querySelectorAll('div')` + `getComputedStyle` layout thrash
 * on every `touchstart` while still adapting safely when the cached scroller unmounts.
 */
export function createCachedScrollableResolver<T extends ScrollerCacheNodeLike>(
  isScrollableY: (el: T) => boolean
) {
  const rootCache = new WeakMap<object, T | null>()

  const isValidCached = (root: T, candidate: T | null | undefined): candidate is T => {
    if (!candidate) {
      return false
    }
    if (candidate.isConnected === false) {
      return false
    }
    if (typeof root.contains === 'function' && !root.contains(candidate)) {
      return false
    }
    return true
  }

  const resolve = (root: T | null, target: unknown): T | null => {
    if (!root) {
      return null
    }
    // Fast path: reuse cached primary scroller without walking the subtree or calling getComputedStyle.
    const cached = rootCache.get(root)
    if (cached !== undefined && isValidCached(root, cached)) {
      if (target && typeof target === 'object') {
        if (target === cached) {
          return cached
        }
        if (typeof cached.contains === 'function' && cached.contains(target)) {
          return cached
        }
      } else {
        return cached
      }
    }

    // Walk up from target to root only on cache miss or touch outside the cached scroller.
    let cursor =
      target && typeof target === 'object' && 'parentElement' in target
        ? (target as T | null)
        : null
    while (cursor && cursor !== root) {
      if (isScrollableY(cursor)) {
        rootCache.set(root, cursor)
        return cursor
      }
      cursor = (cursor.parentElement as T | null | undefined) ?? null
    }

    // Reuse valid cached root scroller if target happened to be a non-scrolling header/chrome sibling.
    if (cached !== undefined && isValidCached(root, cached)) {
      return cached
    }

    if (isScrollableY(root)) {
      rootCache.set(root, root)
      return root
    }

    if (typeof root.querySelectorAll === 'function') {
      const candidates = root.querySelectorAll('div')
      for (let i = 0; i < candidates.length; i += 1) {
        const node = candidates[i] as T
        if (isScrollableY(node)) {
          rootCache.set(root, node)
          return node
        }
      }
    }

    rootCache.set(root, null)
    return null
  }

  const invalidate = (root: T | null) => {
    if (root) {
      rootCache.delete(root)
    }
  }

  return { resolve, invalidate }
}
