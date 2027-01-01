import {
  getHarmonyInitialState,
  subscribeHarmonyEvent
} from '../bridge/harmony-bridge-client'
import type {
  HarmonyPointerDevice,
  HarmonyWindowEnv
} from '../bridge/harmony-bridge-protocol'
import { dispatchHarmonyBackAction } from '../shims/harmony-back-claim'
import { triggerActiveHarmonyRefresh } from '../shims/harmony-refresh-control'

export type ActivePointerInputMode = 'mouse' | 'touch' | 'pen'

export const TOUCH_COMPAT_MOUSE_GUARD_MS = 400
export const MOUSE_NAV_DEDUP_MS = 150

const NATIVE_CONTEXT_MENU_TAGS = new Set(['INPUT', 'TEXTAREA', 'SELECT', 'IFRAME', 'A'])
const MAX_FIBER_HOPS_PER_HOST = 16
const MAX_DOM_DEPTH = 18

interface FiberLike {
  tag?: number
  return?: FiberLike | null
  memoizedProps?: Record<string, unknown> | null
}

let bridgeInstalled = false
let lastTouchAtMs = -Infinity
let lastMouseNavAtMs = -Infinity
let lastMouseNavDir: 'back' | 'forward' | null = null
let currentInputMode: ActivePointerInputMode = 'touch'

export function isEditableOrNativeContextTarget(target: EventTarget | null): boolean {
  if (!target || typeof Element === 'undefined' || !(target instanceof Element)) {
    return false
  }
  let el: Element | null = target
  while (el && el !== document.body && el !== document.documentElement) {
    if (NATIVE_CONTEXT_MENU_TAGS.has(el.tagName)) {
      return true
    }
    if (
      el.getAttribute('contenteditable') === 'true' ||
      el.hasAttribute('data-orca-native-contextmenu')
    ) {
      return true
    }
    el = el.parentElement
  }
  return false
}

function hasNonEmptyTextSelection(): boolean {
  if (typeof window === 'undefined' || typeof window.getSelection !== 'function') {
    return false
  }
  try {
    const sel = window.getSelection()
    return Boolean(sel && !sel.isCollapsed && sel.toString().trim().length > 0)
  } catch {
    return false
  }
}

export function findHorizontalScrollAncestor(
  target: EventTarget | null
): HTMLElement | null {
  if (!target || typeof HTMLElement === 'undefined' || !(target instanceof HTMLElement)) {
    return null
  }
  let el: HTMLElement | null = target
  while (el && el !== document.body && el !== document.documentElement) {
    if (el.scrollWidth > el.clientWidth + 1) {
      const inlineOv = el.style?.overflowX
      if (inlineOv === 'auto' || inlineOv === 'scroll') {
        return el
      }
      if (typeof window !== 'undefined' && typeof window.getComputedStyle === 'function') {
        try {
          const ov = window.getComputedStyle(el).overflowX
          if (ov === 'auto' || ov === 'scroll') {
            return el
          }
        } catch {
          // Ignore computed style failures
        }
      }
    }
    el = el.parentElement
  }
  return null
}

function readHostReactFiber(el: Element): FiberLike | null {
  const rec = el as unknown as Record<string, unknown>
  const keys = Object.keys(rec)
  for (let i = 0; i < keys.length; i += 1) {
    const key = keys[i]!
    if (key.startsWith('__reactFiber$') || key.startsWith('__reactInternalInstance$')) {
      const val = rec[key]
      if (val && typeof val === 'object') {
        return val as FiberLike
      }
    }
  }
  return null
}

function findLongPressHandlerForElement(
  startTarget: Element
): { handler: (event: unknown) => void; hostEl: Element } | null {
  let el: Element | null = startTarget
  let depth = 0
  while (el && el !== document.body && el !== document.documentElement && depth < MAX_DOM_DEPTH) {
    depth += 1
    const fiber = readHostReactFiber(el)
    if (fiber) {
      // Check immediate host fiber props (e.g. Text / custom host views).
      const ownProps = fiber.memoizedProps
      if (
        ownProps &&
        typeof ownProps.onLongPress === 'function' &&
        !ownProps.disabled
      ) {
        return {
          handler: ownProps.onLongPress as (event: unknown) => void,
          hostEl: el
        }
      }
      // Walk React wrapper components belonging strictly to this DOM host node before crossing
      // up to the next HostComponent (tag === 5), so sibling rows are never triggered accidentally.
      let cur = fiber.return ?? null
      let hops = 0
      while (cur && cur.tag !== 5 && cur.tag !== 3 && hops < MAX_FIBER_HOPS_PER_HOST) {
        hops += 1
        const props = cur.memoizedProps
        if (props && typeof props.onLongPress === 'function' && !props.disabled) {
          return {
            handler: props.onLongPress as (event: unknown) => void,
            hostEl: el
          }
        }
        cur = cur.return ?? null
      }
    }
    el = el.parentElement
  }
  return null
}

export function classifyPointerInputEvent(params: {
  pointerType: string
  nowMs: number
  lastTouchAtMs: number
}): ActivePointerInputMode | null {
  const { pointerType, nowMs, lastTouchAtMs } = params
  if (pointerType === 'touch') {
    return 'touch'
  }
  if (pointerType === 'pen') {
    return 'pen'
  }
  if (pointerType === 'mouse') {
    if (nowMs >= lastTouchAtMs && nowMs - lastTouchAtMs < TOUCH_COMPAT_MOUSE_GUARD_MS) {
      return null
    }
    return 'mouse'
  }
  return null
}

export function handleMouseSideNav(direction: 'back' | 'forward', nowMs = Date.now()): boolean {
  if (
    lastMouseNavDir === direction &&
    nowMs >= lastMouseNavAtMs &&
    nowMs - lastMouseNavAtMs < MOUSE_NAV_DEDUP_MS
  ) {
    return false
  }
  lastMouseNavAtMs = nowMs
  lastMouseNavDir = direction
  if (direction === 'back') {
    return dispatchHarmonyBackAction({ allowBackgroundAtRoot: false })
  }
  if (typeof window !== 'undefined' && window.history) {
    window.history.forward()
    return true
  }
  return false
}

function applyInputModeDataset(mode: ActivePointerInputMode): void {
  currentInputMode = mode
  if (typeof document !== 'undefined' && document.documentElement) {
    document.documentElement.dataset.orcaInput = mode
  }
}

function applyPointerDeviceDataset(state: HarmonyPointerDevice): void {
  if (typeof document === 'undefined' || !document.documentElement) {
    return
  }
  const d = document.documentElement.dataset
  d.orcaHasPointerDevice = state.hasPointerDevice ? 'true' : 'false'
  d.orcaHasMouse = state.hasMouseOrTouchpad ? 'true' : 'false'
}

function applyWindowModeDataset(env: Pick<HarmonyWindowEnv, 'inFreeWindowMode' | 'deviceType'>): void {
  if (typeof document === 'undefined' || !document.documentElement) {
    return
  }
  const isFreeform = env.inFreeWindowMode || env.deviceType === '2in1'
  document.documentElement.dataset.orcaWindowMode = isFreeform ? 'freeform' : 'fullscreen'
}

export function getCurrentPointerInputMode(): ActivePointerInputMode {
  return currentInputMode
}

/**
 * Dual-dimension dynamic input engine for HarmonyOS phones, tablets (fullscreen / free multi-window /
 * PC mode with mixed touch + mouse), and native 2in1 PCs.
 *
 * Keeps `hostOs() === 'android'` untouched so soft-keyboard avoidance on tablets remains intact,
 * while dynamically switching text selection, hover styling, sleek scrollbars, Shift+wheel horizontal
 * scrolling, mouse side-button navigation, F5/Ctrl+R refresh, and mouse right-click -> onLongPress.
 */
export function startHarmonyPointerInputBridge(): () => void {
  if (bridgeInstalled || typeof document === 'undefined' || typeof window === 'undefined') {
    return () => {}
  }
  bridgeInstalled = true

  const initial = getHarmonyInitialState()
  const initialHasMouse = Boolean(initial.hasMouseOrTouchpad)
  const initialHasPointer = Boolean(initial.hasPointerDevice || initialHasMouse)
  applyPointerDeviceDataset({
    hasPointerDevice: initialHasPointer,
    hasMouseOrTouchpad: initialHasMouse
  })
  applyWindowModeDataset({
    deviceType: initial.deviceType ?? 'phone',
    inFreeWindowMode: Boolean(initial.inFreeWindowMode)
  })
  // Start in 'mouse' only on dedicated 2in1 PCs or when a mouse/touchpad is already confirmed.
  applyInputModeDataset(initial.deviceType === '2in1' || initialHasMouse ? 'mouse' : 'touch')

  let wheelAttached = false
  let pointerListenersAttached = false
  let currentDeviceType = initial.deviceType ?? 'phone'
  let shiftScrollerCache = new WeakMap<EventTarget, HTMLElement | null>()

  const onPointerActivity = (event: PointerEvent) => {
    const now = performance.now()
    if (event.pointerType === 'touch') {
      lastTouchAtMs = now
    }
    const nextMode = classifyPointerInputEvent({
      pointerType: event.pointerType,
      nowMs: now,
      lastTouchAtMs
    })
    if (nextMode && nextMode !== currentInputMode) {
      applyInputModeDataset(nextMode)
    }
    if (nextMode === 'mouse') {
      if (document.documentElement.dataset.orcaHasMouse !== 'true') {
        // Self-heal if a mouse/trackpad event arrives before hotplug IPC finishes.
        document.documentElement.dataset.orcaHasMouse = 'true'
        document.documentElement.dataset.orcaHasPointerDevice = 'true'
      }
      attachPointerListeners()
    }
  }

  const onWheel = (event: WheelEvent) => {
    if (!event.shiftKey) {
      detachWheel()
      return
    }
    if (event.deltaY === 0 || event.deltaX !== 0) {
      return
    }
    const target = event.target
    let scroller: HTMLElement | null = null
    if (target && (typeof target === 'object' || typeof target === 'function')) {
      if (shiftScrollerCache.has(target)) {
        const cached = shiftScrollerCache.get(target) ?? null
        if (cached === null || cached.isConnected !== false) {
          scroller = cached
        } else {
          shiftScrollerCache.delete(target)
        }
      }
      if (scroller === null && !shiftScrollerCache.has(target)) {
        scroller = findHorizontalScrollAncestor(target)
        shiftScrollerCache.set(target, scroller)
      }
    } else {
      scroller = findHorizontalScrollAncestor(target)
    }
    if (!scroller) {
      return
    }
    scroller.scrollLeft += event.deltaY
    event.preventDefault()
  }

  const onMouseSideButton = (event: MouseEvent) => {
    if (event.button === 3) {
      event.preventDefault()
      event.stopPropagation()
      handleMouseSideNav('back')
    } else if (event.button === 4) {
      event.preventDefault()
      event.stopPropagation()
      handleMouseSideNav('forward')
    }
  }

  const onContextMenu = (event: MouseEvent) => {
    // Only bridge real mouse/trackpad context menus; leave touch long-press untouched.
    if (currentInputMode !== 'mouse') {
      return
    }
    if (hasNonEmptyTextSelection() || isEditableOrNativeContextTarget(event.target)) {
      return
    }
    const targetEl =
      event.target instanceof Element
        ? event.target
        : event.target instanceof Node
          ? event.target.parentElement
          : null
    if (!targetEl) {
      return
    }
    const match = findLongPressHandlerForElement(targetEl)
    if (!match) {
      return
    }
    event.preventDefault()
    event.stopPropagation()
    try {
      match.handler({
        nativeEvent: {
          pageX: event.pageX,
          pageY: event.pageY,
          locationX: 0,
          locationY: 0,
          target: match.hostEl
        },
        currentTarget: match.hostEl,
        target: match.hostEl,
        preventDefault: () => {},
        stopPropagation: () => {}
      })
    } catch {
      // Ignore upstream handler exceptions triggered outside standard responder cycle
    }
  }

  const attachWheel = () => {
    if (wheelAttached) {
      return
    }
    wheelAttached = true
    document.addEventListener('wheel', onWheel, { passive: false })
  }

  const detachWheel = () => {
    if (!wheelAttached) {
      return
    }
    wheelAttached = false
    document.removeEventListener('wheel', onWheel)
    shiftScrollerCache = new WeakMap<EventTarget, HTMLElement | null>()
  }

  const attachPointerListeners = () => {
    if (pointerListenersAttached) {
      return
    }
    pointerListenersAttached = true
    document.addEventListener('pointermove', onPointerActivity, { capture: true, passive: true })
    document.addEventListener('mouseup', onMouseSideButton, { capture: true })
    document.addEventListener('auxclick', onMouseSideButton, { capture: true })
    document.addEventListener('contextmenu', onContextMenu, false)
  }

  const detachPointerListeners = () => {
    if (!pointerListenersAttached) {
      return
    }
    pointerListenersAttached = false
    document.removeEventListener('pointermove', onPointerActivity, { capture: true })
    document.removeEventListener('mouseup', onMouseSideButton, { capture: true })
    document.removeEventListener('auxclick', onMouseSideButton, { capture: true })
    document.removeEventListener('contextmenu', onContextMenu, false)
  }

  const onKeyDown = (event: KeyboardEvent) => {
    if (event.key === 'Shift' || event.shiftKey) {
      attachWheel()
    }
    if (event.key === 'F5' || ((event.ctrlKey || event.metaKey) && !event.altKey && !event.shiftKey && event.key.toLowerCase() === 'r')) {
      if (triggerActiveHarmonyRefresh()) {
        event.preventDefault()
        event.stopPropagation()
      }
    }
  }

  const onKeyUp = (event: KeyboardEvent) => {
    if (!event.shiftKey) {
      detachWheel()
    }
  }

  const onWindowBlur = () => {
    detachWheel()
  }

  const onVisibilityChange = () => {
    detachWheel()
  }

  const unsubPointer = subscribeHarmonyEvent('pointerDeviceChange', (next) => {
    applyPointerDeviceDataset(next)
    if (next.hasMouseOrTouchpad || currentDeviceType === '2in1') {
      attachPointerListeners()
    } else {
      detachPointerListeners()
      if (currentInputMode === 'mouse') {
        applyInputModeDataset('touch')
      }
    }
  })

  const unsubWindowEnv = subscribeHarmonyEvent('windowEnvChange', (next) => {
    currentDeviceType = next.deviceType ?? currentDeviceType
    applyWindowModeDataset(next)
  })

  const unsubNativeMouseNav = subscribeHarmonyEvent('mouseNav', ({ direction }) => {
    if (direction === 'back' || direction === 'forward') {
      handleMouseSideNav(direction)
    }
  })

  document.addEventListener('pointerdown', onPointerActivity, { capture: true, passive: true })
  if (initial.deviceType === '2in1' || initialHasMouse) {
    attachPointerListeners()
  }
  document.addEventListener('keydown', onKeyDown, true)
  document.addEventListener('keyup', onKeyUp, true)
  window.addEventListener('blur', onWindowBlur)
  document.addEventListener('visibilitychange', onVisibilityChange)

  return () => {
    bridgeInstalled = false
    lastTouchAtMs = -Infinity
    lastMouseNavAtMs = -Infinity
    lastMouseNavDir = null
    unsubPointer()
    unsubWindowEnv()
    unsubNativeMouseNav()
    detachWheel()
    detachPointerListeners()
    document.removeEventListener('pointerdown', onPointerActivity, { capture: true })
    document.removeEventListener('keydown', onKeyDown, true)
    document.removeEventListener('keyup', onKeyUp, true)
    window.removeEventListener('blur', onWindowBlur)
    document.removeEventListener('visibilitychange', onVisibilityChange)
  }
}

export function __resetHarmonyPointerInputForTests(): void {
  bridgeInstalled = false
  lastTouchAtMs = -Infinity
  lastMouseNavAtMs = -Infinity
  lastMouseNavDir = null
  currentInputMode = 'touch'
}
