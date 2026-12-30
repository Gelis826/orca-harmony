import { useEffect, useState, useSyncExternalStore, type RefObject } from 'react'
import {
  getHarmonyInitialState,
  getNativeHarmonyBridge,
  subscribeHarmonyEvent
} from '../bridge/harmony-bridge-client'
import type { HarmonyTitleButtonRect } from '../bridge/harmony-bridge-protocol'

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
const DRAG_MOVE_THRESHOLD_PX = 4

let currentRect: HarmonyTitleButtonRect | null = null
const rectListeners = new Set<() => void>()
let bridgeSubscribed = false
let dragBridgeInstalled = false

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
}

export function getCurrentTitleButtonRect(): HarmonyTitleButtonRect {
  ensureTitleButtonSubscription()
  return currentRect ?? EMPTY_TITLE_BUTTON_RECT
}

export function computeTitleButtonRightClearance(rect: HarmonyTitleButtonRect): number {
  if (!rect.decorHidden || rect.width <= 0) {
    return 0
  }
  return Math.ceil(rect.width + rect.right + CLEARANCE_GAP_PX)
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
 * Computes whether a header element sits at the top-right edge of the HarmonyOS PC/freeform
 * window where the system 3-button controls float, and returns the exact right clearance in px.
 * Returns `0` for left-sidebar headers in wide split-pane layout, modal headers, and phones.
 */
export function useTopRightWindowDecorClearance(ref: RefObject<unknown>): number {
  const titleButtonRect = useHarmonyTitleButtonRect()
  const rightClearance = computeTitleButtonRightClearance(titleButtonRect)
  const [touchesTopRight, setTouchesTopRight] = useState(false)

  useEffect(() => {
    if (rightClearance <= 0 || typeof window === 'undefined') {
      setTouchesTopRight(false)
      return
    }
    const node = ref.current
    if (!node || typeof (node as { getBoundingClientRect?: unknown }).getBoundingClientRect !== 'function') {
      setTouchesTopRight(false)
      return
    }
    const element = node as HTMLElement

    const measure = () => {
      const box = element.getBoundingClientRect()
      const hit =
        box.width > 0 &&
        box.height > 0 &&
        box.top <= TOP_EDGE_TOLERANCE_PX &&
        window.innerWidth - box.right <= RIGHT_EDGE_TOLERANCE_PX
      setTouchesTopRight((prev) => (prev === hit ? prev : hit))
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
    }

    return () => {
      if (rafId && typeof window.cancelAnimationFrame === 'function') {
        window.cancelAnimationFrame(rafId)
      }
      window.removeEventListener('resize', measure)
      ro?.disconnect()
    }
  }, [ref, rightClearance, titleButtonRect.top, titleButtonRect.height])

  return touchesTopRight ? rightClearance : 0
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
      if (cursor === 'pointer' || cursor === 'text' || cursor === 'col-resize' || cursor === 'ew-resize') {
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

/**
 * Installs a lightweight global pointer listener for HarmonyOS PC / freeform windows when the
 * native title bar is hidden (`setWindowDecorVisible(false)`):
 * - Dragging (>= 4px) on non-interactive empty space in the top 52px bar invokes `startWindowMoving()`.
 * - Double-clicking non-interactive empty space in the top 52px bar invokes `toggleWindowMaximize()`.
 */
export function startHarmonyWindowDecorDragBridge(): () => void {
  ensureTitleButtonSubscription()
  applyTitleButtonRectCssVars(getCurrentTitleButtonRect())

  if (dragBridgeInstalled || typeof document === 'undefined') {
    return () => {}
  }
  dragBridgeInstalled = true

  let pendingDrag: { startX: number; startY: number } | null = null

  const clearPendingDrag = () => {
    pendingDrag = null
  }

  const onMouseDown = (event: MouseEvent) => {
    if (event.button !== 0 || event.detail !== 1) {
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
    pendingDrag = { startX: event.clientX, startY: event.clientY }
  }

  const onMouseMove = (event: MouseEvent) => {
    if (!pendingDrag) {
      return
    }
    if ((event.buttons & 1) === 0) {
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
    if (event.button !== 0) {
      return
    }
    if (!isWithinTopDragZone(event.clientX, event.clientY)) {
      return
    }
    if (isInteractiveDecorTarget(event.target)) {
      return
    }
    try {
      getNativeHarmonyBridge()?.toggleWindowMaximize()
    } catch {
      // Ignore bridge errors on unsupported window states
    }
  }

  document.addEventListener('mousedown', onMouseDown, false)
  document.addEventListener('mousemove', onMouseMove, false)
  document.addEventListener('mouseup', clearPendingDrag, false)
  window.addEventListener('blur', clearPendingDrag, false)
  document.addEventListener('dblclick', onDblClick, false)

  return () => {
    dragBridgeInstalled = false
    pendingDrag = null
    document.removeEventListener('mousedown', onMouseDown, false)
    document.removeEventListener('mousemove', onMouseMove, false)
    document.removeEventListener('mouseup', clearPendingDrag, false)
    window.removeEventListener('blur', clearPendingDrag, false)
    document.removeEventListener('dblclick', onDblClick, false)
  }
}

export function __resetHarmonyWindowDecorForTests(): void {
  currentRect = null
  rectListeners.clear()
  bridgeSubscribed = false
  dragBridgeInstalled = false
}
