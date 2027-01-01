import { useEffect, useState, useSyncExternalStore, type RefObject } from 'react'
import {
  getHarmonyInitialState,
  getNativeHarmonyBridge,
  subscribeHarmonyEvent
} from '../bridge/harmony-bridge-client'
import type {
  HarmonyDragRegionRect,
  HarmonyTitleButtonRect,
  HarmonyWindowEnv
} from '../bridge/harmony-bridge-protocol'
import {
  getVisibleHarmonyModalCount,
  subscribeVisibleHarmonyModalCount
} from './harmony-home-overlay-inset'

const EMPTY_TITLE_BUTTON_RECT: HarmonyTitleButtonRect = Object.freeze({
  right: 0,
  top: 0,
  width: 0,
  height: 0,
  decorHidden: false
})

const CLEARANCE_GAP_PX = 8
const TOP_EDGE_TOLERANCE_PX = 16
const RIGHT_EDGE_TOLERANCE_PX = 16
const MIN_DRAG_BAND_HEIGHT_PX = 52
const DRAG_MOVE_THRESHOLD_PX = 5
const DRAG_REGION_DEBOUNCE_MS = 150
const WINDOW_STATUS_MAXIMIZE = 2
const WINDOW_STATUS_FLOATING = 4
const WINDOW_STATUS_SPLIT_SCREEN = 5

let currentRect: HarmonyTitleButtonRect | null = null
let currentWindowEnv: HarmonyWindowEnv | null = null
const rectListeners = new Set<() => void>()
let bridgeSubscribed = false
let dragBridgeInstalled = false
let lastReportedDragRegionsJson = ''

function normalizeTitleButtonRect(raw: Partial<HarmonyTitleButtonRect> | null | undefined): HarmonyTitleButtonRect {
  if (!raw || !raw.decorHidden) {
    return EMPTY_TITLE_BUTTON_RECT
  }
  const right = typeof raw.right === 'number' && Number.isFinite(raw.right) ? Math.max(0, Math.round(raw.right)) : 0
  const top = typeof raw.top === 'number' && Number.isFinite(raw.top) ? Math.max(0, Math.round(raw.top)) : 0
  const width = typeof raw.width === 'number' && Number.isFinite(raw.width) ? Math.max(0, Math.round(raw.width)) : 0
  const height = typeof raw.height === 'number' && Number.isFinite(raw.height) ? Math.max(0, Math.round(raw.height)) : 0
  return {
    right,
    top,
    width,
    height,
    decorHidden: true
  }
}

function rectsEqual(a: HarmonyTitleButtonRect, b: HarmonyTitleButtonRect): boolean {
  return (
    a.decorHidden === b.decorHidden &&
    a.right === b.right &&
    a.top === b.top &&
    a.width === b.width &&
    a.height === b.height
  )
}

function ensureTitleButtonSubscription(): void {
  if (currentRect === null) {
    currentRect = normalizeTitleButtonRect(getHarmonyInitialState().titleButtonRect)
  }
  if (currentWindowEnv === null) {
    const init = getHarmonyInitialState()
    currentWindowEnv = {
      deviceType: init.deviceType ?? 'phone',
      inFreeWindowMode: Boolean(init.inFreeWindowMode),
      windowStatus: init.windowStatus ?? 0,
      decorHidden: Boolean(init.decorHidden ?? init.titleButtonRect?.decorHidden)
    }
  }
  if (bridgeSubscribed) {
    return
  }
  bridgeSubscribed = true
  subscribeHarmonyEvent('titleButtonRectChange', (nextRaw) => {
    const next = normalizeTitleButtonRect(nextRaw)
    if (currentRect && rectsEqual(currentRect, next)) {
      return
    }
    currentRect = next
    applyTitleButtonRectCssVars(next)
    for (const listener of [...rectListeners]) {
      listener()
    }
  })
  subscribeHarmonyEvent('windowEnvChange', (nextEnv) => {
    currentWindowEnv = nextEnv
  })
}

export function canDragCurrentWindow(env?: HarmonyWindowEnv | null): boolean {
  const target = env ?? currentWindowEnv
  if (!target || !target.decorHidden) {
    return false
  }
  const isFree = target.inFreeWindowMode || target.deviceType === '2in1'
  if (!isFree) {
    return false
  }
  return (
    target.windowStatus === WINDOW_STATUS_FLOATING ||
    target.windowStatus === WINDOW_STATUS_MAXIMIZE ||
    target.windowStatus === WINDOW_STATUS_SPLIT_SCREEN
  )
}

export function getCurrentTitleButtonRect(): HarmonyTitleButtonRect {
  ensureTitleButtonSubscription()
  return currentRect ?? EMPTY_TITLE_BUTTON_RECT
}

export interface DecorBoxBounds {
  top: number
  right: number
  width: number
  height: number
}

export interface TopRightDecorClearanceOptions {
  /**
   * Built-in horizontal right padding (in vp / CSS px) already inside the measured element
   * (e.g. `NavBar`'s `BAR_INSET = 16`). Subtracted from the required clearance so we never
   * double-count it and leave an oversized gap next to the floating 3-button controls.
   */
  existingRightInset?: number
  /**
   * Optional container ref observed with `ResizeObserver` alongside `ref`. Useful when
   * `ref` points to a compact trailing action slot whose own size never changes on pane/column
   * layout updates, while its outer header bar resizes.
   */
  observeRef?: RefObject<unknown>
  /**
   * When `false`, skips measurement and returns `0` (e.g. when a header has no trailing actions).
   */
  enabled?: boolean
}

export function computeTitleButtonRightClearance(rect: HarmonyTitleButtonRect): number {
  if (!rect.decorHidden || rect.width <= 0) {
    return 0
  }
  return Math.ceil(rect.width + rect.right + CLEARANCE_GAP_PX)
}

/**
 * Computes the extra right padding (in vp / CSS px) a header element needs so its trailing
 * controls clear the floating HarmonyOS PC/freeform top-right 3-button controls.
 *
 * Returns `0` when:
 * - the system title bar is visible (`!rect.decorHidden`) or button width is `<= 0`
 * - the element has zero size or lies below the top title-button band (sheets/modals/lower panes)
 * - the element is translated off-screen past the right viewport edge (e.g. push transitions)
 * - the element's right edge ends far enough left of the 3-button zone (e.g. split left sidebar
 *   or centered `maxWidth` column with sufficient natural right margin)
 */
export function computeElementTopRightClearance(
  box: DecorBoxBounds,
  viewportWidth: number,
  rect: HarmonyTitleButtonRect,
  existingRightInset = 0
): number {
  const fullClearance = computeTitleButtonRightClearance(rect)
  if (fullClearance <= 0 || viewportWidth <= 0) {
    return 0
  }
  if (box.width <= 0 || box.height <= 0) {
    return 0
  }
  const topBandLimit = Math.max(TOP_EDGE_TOLERANCE_PX, rect.top + rect.height)
  if (box.top > topBandLimit || box.top + box.height <= 0) {
    return 0
  }
  const outerRightSpace = viewportWidth - box.right
  if (outerRightSpace < -RIGHT_EDGE_TOLERANCE_PX) {
    return 0
  }
  const safeOuterRightSpace = Math.max(0, outerRightSpace)
  const safeExistingInset = Math.max(0, existingRightInset)
  return Math.max(0, Math.ceil(fullClearance - safeOuterRightSpace - safeExistingInset))
}

/**
 * Measures an element's layout box in viewport coordinates using the `offsetParent` chain so
 * CSS `transform` animations (such as stack push `translate3d(100%, 0, 0)`) never corrupt
 * top-right decor clearance detection during mount or transition frames.
 */
function measureLayoutBox(el: HTMLElement): DecorBoxBounds | null {
  if (typeof el.offsetWidth !== 'number' || typeof el.offsetHeight !== 'number') {
    if (typeof el.getBoundingClientRect === 'function') {
      const box = el.getBoundingClientRect()
      return {
        top: box.top,
        right: box.right,
        width: box.width,
        height: box.height
      }
    }
    return null
  }
  const width = el.offsetWidth
  const height = el.offsetHeight
  let left = 0
  let top = 0
  let node: HTMLElement | null = el
  while (node) {
    left += node.offsetLeft || 0
    top += node.offsetTop || 0
    const parent = node.offsetParent as HTMLElement | null
    if (parent) {
      left += (parent.clientLeft || 0) - (parent.scrollLeft || 0)
      top += (parent.clientTop || 0) - (parent.scrollTop || 0)
    }
    node = parent
  }
  return {
    top,
    right: left + width,
    width,
    height
  }
}

export function applyTitleButtonRectCssVars(rect: HarmonyTitleButtonRect): void {
  if (typeof document === 'undefined' || !document.documentElement) {
    return
  }
  const style = document.documentElement.style
  style.setProperty('--orca-title-button-right', `${rect.right}px`)
  style.setProperty('--orca-title-button-top', `${rect.top}px`)
  style.setProperty('--orca-title-button-width', `${rect.width}px`)
  style.setProperty('--orca-title-button-height', `${rect.height}px`)
  style.setProperty(
    '--orca-title-button-clearance',
    `${computeTitleButtonRightClearance(rect)}px`
  )
}

function subscribeRectStore(listener: () => void): () => void {
  ensureTitleButtonSubscription()
  rectListeners.add(listener)
  return () => {
    rectListeners.delete(listener)
  }
}

export function useHarmonyTitleButtonRect(): HarmonyTitleButtonRect {
  return useSyncExternalStore(
    subscribeRectStore,
    getCurrentTitleButtonRect,
    () => EMPTY_TITLE_BUTTON_RECT
  )
}

/**
 * Computes the exact extra right clearance (in vp / CSS px) a header element needs to avoid
 * overlapping the floating HarmonyOS PC/freeform top-right 3-button controls.
 * Returns `0` for left-sidebar headers in wide split-pane layout, centered max-width columns
 * that do not reach the 3-button zone, modal/sheet headers below the top band, and phones.
 */
export function useTopRightWindowDecorClearance(
  ref: RefObject<unknown>,
  options?: TopRightDecorClearanceOptions
): number {
  const titleButtonRect = useHarmonyTitleButtonRect()
  const enabled = options?.enabled ?? true
  const existingRightInset = options?.existingRightInset ?? 0
  const observeRef = options?.observeRef
  const fullClearance = computeTitleButtonRightClearance(titleButtonRect)
  const [clearance, setClearance] = useState(0)

  useEffect(() => {
    if (!enabled || fullClearance <= 0 || typeof window === 'undefined') {
      setClearance((prev) => (prev === 0 ? prev : 0))
      return
    }
    const node = ref.current
    if (!node) {
      setClearance((prev) => (prev === 0 ? prev : 0))
      return
    }
    const element = node as HTMLElement

    const measure = () => {
      const box = measureLayoutBox(element)
      if (!box) {
        setClearance((prev) => (prev === 0 ? prev : 0))
        return
      }
      const next = computeElementTopRightClearance(
        box,
        window.innerWidth,
        titleButtonRect,
        existingRightInset
      )
      setClearance((prev) => (prev === next ? prev : next))
    }

    measure()
    const rafId = typeof window.requestAnimationFrame === 'function'
      ? window.requestAnimationFrame(measure)
      : 0
    window.addEventListener('resize', measure)

    let ro: ResizeObserver | null = null
    if (typeof ResizeObserver !== 'undefined') {
      ro = new ResizeObserver(measure)
      ro.observe(element)
      const observedNode = observeRef?.current
      if (observedNode && observedNode !== element && typeof Element !== 'undefined' && observedNode instanceof Element) {
        ro.observe(observedNode)
      }
    }

    return () => {
      if (rafId && typeof window.cancelAnimationFrame === 'function') {
        window.cancelAnimationFrame(rafId)
      }
      window.removeEventListener('resize', measure)
      ro?.disconnect()
    }
  }, [
    ref,
    observeRef,
    enabled,
    existingRightInset,
    fullClearance,
    titleButtonRect
  ])

  return enabled && fullClearance > 0 ? clearance : 0
}

const INTERACTIVE_TAGS = new Set([
  'A',
  'BUTTON',
  'INPUT',
  'SELECT',
  'TEXTAREA',
  'SUMMARY',
  'LABEL'
])

const INTERACTIVE_ROLES = new Set([
  'button',
  'link',
  'menuitem',
  'option',
  'radio',
  'checkbox',
  'switch',
  'tab',
  'textbox',
  'combobox',
  'slider',
  'spinbutton'
])

export function isInteractiveDecorTarget(target: EventTarget | null): boolean {
  if (!target || typeof Element === 'undefined' || !(target instanceof Element)) {
    return false
  }
  let el: Element | null = target
  while (el && el !== document.body && el !== document.documentElement) {
    if (INTERACTIVE_TAGS.has(el.tagName)) {
      return true
    }
    const role = el.getAttribute('role')
    if (role && INTERACTIVE_ROLES.has(role.toLowerCase())) {
      return true
    }
    if (
      el.hasAttribute('data-orca-no-drag') ||
      el.getAttribute('contenteditable') === 'true'
    ) {
      return true
    }
    const tabIndex = el.getAttribute('tabindex')
    if (tabIndex !== null && tabIndex !== '-1') {
      return true
    }
    if (typeof window !== 'undefined' && typeof window.getComputedStyle === 'function') {
      const cursor = window.getComputedStyle(el).cursor
      if (
        cursor === 'pointer' ||
        cursor === 'text' ||
        cursor === 'col-resize' ||
        cursor === 'ew-resize' ||
        cursor === 'grab' ||
        cursor === 'grabbing' ||
        cursor === 'move' ||
        cursor === 'ns-resize' ||
        cursor === 'row-resize'
      ) {
        return true
      }
    }
    el = el.parentElement
  }
  return false
}

function isWithinTopDragZone(clientX: number, clientY: number): boolean {
  const rect = getCurrentTitleButtonRect()
  if (!rect.decorHidden) {
    return false
  }
  if (getVisibleHarmonyModalCount() > 0) {
    return false
  }
  if (currentWindowEnv && !canDragCurrentWindow(currentWindowEnv)) {
    return false
  }
  const bandHeight = Math.max(MIN_DRAG_BAND_HEIGHT_PX, rect.top + rect.height + 6)
  if (clientY < 0 || clientY > bandHeight) {
    return false
  }
  const rightClearance = computeTitleButtonRightClearance(rect)
  if (typeof window !== 'undefined' && rightClearance > 0 && clientX >= window.innerWidth - rightClearance) {
    return false
  }
  return true
}

const INTERACTIVE_TOP_BAR_SELECTOR =
  'a,button,input,select,textarea,summary,label,[role="button"],[role="link"],[role="menuitem"],[role="option"],[role="radio"],[role="checkbox"],[role="switch"],[role="tab"],[role="textbox"],[role="combobox"],[role="slider"],[role="spinbutton"],[data-orca-no-drag],[contenteditable="true"],[tabindex]:not([tabindex="-1"])'

export function subtractHorizontalIntervals(
  start: number,
  end: number,
  blocked: Array<{ left: number; right: number }>
): Array<{ left: number; right: number }> {
  if (end <= start) {
    return []
  }
  const sorted = blocked
    .filter((b) => b.right > start && b.left < end)
    .map((b) => ({ left: Math.max(start, b.left), right: Math.min(end, b.right) }))
    .sort((a, b) => a.left - b.left)
  const merged: Array<{ left: number; right: number }> = []
  for (const item of sorted) {
    const prev = merged[merged.length - 1]
    if (!prev || item.left > prev.right) {
      merged.push({ ...item })
    } else if (item.right > prev.right) {
      prev.right = item.right
    }
  }
  const free: Array<{ left: number; right: number }> = []
  let cursor = start
  for (const block of merged) {
    if (block.left - cursor >= 12) {
      free.push({ left: cursor, right: block.left })
    }
    cursor = Math.max(cursor, block.right)
  }
  if (end - cursor >= 12) {
    free.push({ left: cursor, right: end })
  }
  return free
}

function collectSafeTopDragRegions(): HarmonyDragRegionRect[] {
  const rect = getCurrentTitleButtonRect()
  if (
    !rect.decorHidden ||
    getVisibleHarmonyModalCount() > 0 ||
    (currentWindowEnv && !canDragCurrentWindow(currentWindowEnv)) ||
    typeof document === 'undefined' ||
    typeof window === 'undefined'
  ) {
    return []
  }
  const bandHeight = Math.max(MIN_DRAG_BAND_HEIGHT_PX, rect.top + rect.height + 6)
  const rightClearance = computeTitleButtonRightClearance(rect)
  const maxRight = Math.max(0, Math.floor(window.innerWidth - rightClearance))
  if (maxRight <= 12) {
    return []
  }
  const blocked: Array<{ left: number; right: number }> = []
  const candidates = document.querySelectorAll(INTERACTIVE_TOP_BAR_SELECTOR)
  for (let i = 0; i < candidates.length; i += 1) {
    const el = candidates[i] as HTMLElement
    if (!el || typeof el.getBoundingClientRect !== 'function') {
      continue
    }
    const box = el.getBoundingClientRect()
    if (box.width <= 0 || box.height <= 0) {
      continue
    }
    if (box.top >= bandHeight || box.bottom <= 0) {
      continue
    }
    if (box.left >= maxRight || box.right <= 0) {
      continue
    }
    blocked.push({
      left: Math.floor(box.left) - 4,
      right: Math.ceil(box.right) + 4
    })
  }
  return subtractHorizontalIntervals(0, maxRight, blocked).map((seg) => ({
    x: seg.left,
    y: 0,
    width: seg.right - seg.left,
    height: bandHeight
  }))
}

/**
 * Installs top-bar drag & maximize coordination for HarmonyOS freeform / PC mode windows:
 * 1) Reports safe non-interactive top drag rects to native `Web.onTouch` (primary low-latency path).
 * 2) Retains a pointer-type-gated JS fallback (`pointerType === 'mouse'`, >=5px threshold) and
 *    double-click maximize/recover strictly guarded by `inFreeWindowMode` and modal count === 0.
 *
 * Lazily activates `MutationObserver` and drag listeners only while `canDragCurrentWindow()` and
 * `rect.decorHidden === true` so phones and fullscreen tablets incur zero background overhead.
 */
export function startHarmonyWindowDecorDragBridge(): () => void {
  ensureTitleButtonSubscription()
  applyTitleButtonRectCssVars(getCurrentTitleButtonRect())

  if (dragBridgeInstalled || typeof document === 'undefined') {
    return () => {}
  }
  dragBridgeInstalled = true

  let active = false
  let pendingDrag: { startX: number; startY: number; pointerId: number } | null = null
  let lastPointerDownType: string = ''
  let lastStatusAtPointerDown = -1
  let dblClickTimer: ReturnType<typeof setTimeout> | null = null
  let debounceTimer: ReturnType<typeof setTimeout> | null = null
  let reportRafId = 0
  let mo: MutationObserver | null = null

  const clearPendingDrag = () => {
    pendingDrag = null
  }

  const clearDblClickTimer = () => {
    if (dblClickTimer !== null) {
      clearTimeout(dblClickTimer)
      dblClickTimer = null
    }
  }

  const cancelScheduledPush = () => {
    if (debounceTimer !== null) {
      clearTimeout(debounceTimer)
      debounceTimer = null
    }
    if (reportRafId && typeof window !== 'undefined' && typeof window.cancelAnimationFrame === 'function') {
      window.cancelAnimationFrame(reportRafId)
      reportRafId = 0
    }
  }

  const sendDragRegionsJson = (json: string) => {
    if (json === lastReportedDragRegionsJson) {
      return
    }
    lastReportedDragRegionsJson = json
    try {
      getNativeHarmonyBridge()?.setWindowDragRegionsJson?.(json)
    } catch {
      // Ignore bridge errors on unsupported window states
    }
  }

  const pushDragRegionsNow = () => {
    reportRafId = 0
    const regions = collectSafeTopDragRegions()
    sendDragRegionsJson(JSON.stringify(regions))
  }

  const schedulePushDragRegions = () => {
    if (debounceTimer !== null) {
      clearTimeout(debounceTimer)
      debounceTimer = null
    }
    if (reportRafId) {
      return
    }
    if (typeof window !== 'undefined' && typeof window.requestAnimationFrame === 'function') {
      reportRafId = window.requestAnimationFrame(pushDragRegionsNow)
    } else {
      pushDragRegionsNow()
    }
  }

  const scheduleDebouncedPushDragRegions = () => {
    if (!active || debounceTimer !== null) {
      return
    }
    debounceTimer = setTimeout(() => {
      debounceTimer = null
      if (!active) {
        return
      }
      schedulePushDragRegions()
    }, DRAG_REGION_DEBOUNCE_MS)
  }

  const onMutations = () => {
    if (!active || debounceTimer !== null || reportRafId !== 0) {
      return
    }
    scheduleDebouncedPushDragRegions()
  }

  const onPointerDown = (event: PointerEvent) => {
    lastPointerDownType = event.pointerType
    lastStatusAtPointerDown = currentWindowEnv?.windowStatus ?? -1
    if (event.pointerType !== 'mouse' || event.button !== 0 || event.detail !== 1) {
      pendingDrag = null
      return
    }
    if (!isWithinTopDragZone(event.clientX, event.clientY)) {
      pendingDrag = null
      return
    }
    if (isInteractiveDecorTarget(event.target)) {
      pendingDrag = null
      return
    }
    pendingDrag = { startX: event.clientX, startY: event.clientY, pointerId: event.pointerId }
  }

  const onPointerMove = (event: PointerEvent) => {
    if (!pendingDrag || event.pointerId !== pendingDrag.pointerId) {
      return
    }
    if ((event.buttons & 1) === 0 || event.pointerType !== 'mouse') {
      pendingDrag = null
      return
    }
    const dx = event.clientX - pendingDrag.startX
    const dy = event.clientY - pendingDrag.startY
    if (dx * dx + dy * dy < DRAG_MOVE_THRESHOLD_PX * DRAG_MOVE_THRESHOLD_PX) {
      return
    }
    pendingDrag = null
    try {
      getNativeHarmonyBridge()?.startWindowMoving()
    } catch {
      // Ignore bridge errors on unsupported window states
    }
  }

  const onDblClick = (event: MouseEvent) => {
    pendingDrag = null
    clearDblClickTimer()
    if (event.button !== 0) {
      return
    }
    // 2in1 AceAppBar already handles double-click maximize/recover natively; calling toggleWindowMaximize()
    // from Web causes a double-toggle bounce (maximize -> immediate recover).
    if (currentWindowEnv?.deviceType === '2in1') {
      return
    }
    if (lastPointerDownType && lastPointerDownType !== 'mouse') {
      return
    }
    if (!isWithinTopDragZone(event.clientX, event.clientY)) {
      return
    }
    if (isInteractiveDecorTarget(event.target)) {
      return
    }
    const statusBefore = lastStatusAtPointerDown >= 0
      ? lastStatusAtPointerDown
      : (currentWindowEnv?.windowStatus ?? -1)
    // Defer slightly so tablet AceAppBar (if it handles double-click natively) finishes transitioning first.
    dblClickTimer = setTimeout(() => {
      dblClickTimer = null
      const statusNow = currentWindowEnv?.windowStatus ?? -1
      if (statusBefore >= 0 && statusNow !== statusBefore) {
        return
      }
      try {
        getNativeHarmonyBridge()?.toggleWindowMaximize()
      } catch {
        // Ignore bridge errors on unsupported window states
      }
    }, 160)
  }

  const activate = () => {
    if (active) {
      return
    }
    active = true
    if (typeof MutationObserver !== 'undefined' && document.body) {
      mo = new MutationObserver(onMutations)
      mo.observe(document.body, {
        childList: true,
        subtree: true,
        attributes: true,
        attributeFilter: ['class', 'data-orca-no-drag']
      })
    }
    document.addEventListener('pointerdown', onPointerDown, false)
    document.addEventListener('pointermove', onPointerMove, false)
    document.addEventListener('pointerup', clearPendingDrag, false)
    document.addEventListener('pointercancel', clearPendingDrag, false)
    window.addEventListener('resize', schedulePushDragRegions)
    window.addEventListener('blur', clearPendingDrag, false)
    document.addEventListener('dblclick', onDblClick, false)
    schedulePushDragRegions()
  }

  const deactivate = (clearNativeRegions: boolean) => {
    if (!active) {
      return
    }
    active = false
    pendingDrag = null
    clearDblClickTimer()
    cancelScheduledPush()
    mo?.disconnect()
    mo = null
    document.removeEventListener('pointerdown', onPointerDown, false)
    document.removeEventListener('pointermove', onPointerMove, false)
    document.removeEventListener('pointerup', clearPendingDrag, false)
    document.removeEventListener('pointercancel', clearPendingDrag, false)
    window.removeEventListener('resize', schedulePushDragRegions)
    window.removeEventListener('blur', clearPendingDrag, false)
    document.removeEventListener('dblclick', onDblClick, false)
    if (clearNativeRegions && lastReportedDragRegionsJson && lastReportedDragRegionsJson !== '[]') {
      sendDragRegionsJson('[]')
    }
  }

  const syncActiveState = () => {
    const eligible = getCurrentTitleButtonRect().decorHidden && canDragCurrentWindow(currentWindowEnv)
    if (eligible) {
      if (!active) {
        activate()
      } else {
        schedulePushDragRegions()
      }
    } else {
      deactivate(true)
    }
  }

  const unsubModal = subscribeVisibleHarmonyModalCount(() => {
    if (active) {
      schedulePushDragRegions()
    }
  })
  const unsubTitle = subscribeHarmonyEvent('titleButtonRectChange', syncActiveState)
  const unsubWindowEnv = subscribeHarmonyEvent('windowEnvChange', syncActiveState)

  syncActiveState()

  return () => {
    dragBridgeInstalled = false
    deactivate(false)
    lastReportedDragRegionsJson = ''
    unsubModal()
    unsubTitle()
    unsubWindowEnv()
  }
}

export function __resetHarmonyWindowDecorForTests(): void {
  currentRect = null
  currentWindowEnv = null
  lastReportedDragRegionsJson = ''
  rectListeners.clear()
  bridgeSubscribed = false
  dragBridgeInstalled = false
}
