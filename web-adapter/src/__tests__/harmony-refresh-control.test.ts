import React from 'react'
import { renderToStaticMarkup } from 'react-dom/server'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { __resetHarmonyBridgeForTests } from '../bridge/harmony-bridge-client'
import RefreshControl, {
  buildRefreshWrapperStyle,
  cancelActivePressTarget,
  createPullRefreshGestureController,
  findActiveScrollContainer,
  PULL_DEADZONE_PX,
  PULL_TRIGGER_PX,
  type ScrollableElementLike
} from '../shims/harmony-refresh-control'

function createFakeDomTree(options?: {
  wrapperScrollTop?: number
  scrollerScrollTop?: number
  nestedScrollTop?: number
  includeIndicator?: boolean
}) {
  const wrapper: ScrollableElementLike = {
    scrollTop: options?.wrapperScrollTop ?? 0,
    scrollHeight: 800,
    clientHeight: 800,
    parentElement: null,
    firstElementChild: null,
    children: [],
    style: { overflowX: 'hidden', overflowY: 'hidden' }
  }
  const scroller: ScrollableElementLike = {
    scrollTop: options?.scrollerScrollTop ?? 0,
    scrollHeight: 2400,
    clientHeight: 800,
    parentElement: wrapper,
    firstElementChild: null,
    children: [],
    style: { overflowX: 'hidden', overflowY: 'auto' }
  }
  const row: ScrollableElementLike = {
    scrollTop: options?.nestedScrollTop ?? 0,
    scrollHeight: 80,
    clientHeight: 80,
    parentElement: scroller,
    firstElementChild: null,
    children: []
  }
  const indicator: ScrollableElementLike = {
    scrollTop: 0,
    scrollHeight: 36,
    clientHeight: 36,
    parentElement: wrapper,
    firstElementChild: null,
    children: [],
    getAttribute: (name: string) => (name === 'data-testid' ? 'orca-refresh-indicator' : null)
  }

  scroller.firstElementChild = row
  scroller.children = [row]
  const wrapperChildren = options?.includeIndicator ? [indicator, scroller] : [scroller]
  wrapper.firstElementChild = wrapperChildren[0]!
  wrapper.children = wrapperChildren

  return { wrapper, scroller, row, indicator }
}

describe('HarmonyOS RefreshControl layout & gesture invariants', () => {
  beforeEach(() => {
    __resetHarmonyBridgeForTests()
  })

  afterEach(() => {
    __resetHarmonyBridgeForTests()
  })

  it('preserves ScrollView flex layout props while stripping scrollable overflowY: auto from outer wrapper', () => {
    const rnwBaseVertical = {
      flexGrow: 1,
      flexShrink: 1,
      flexDirection: 'column' as const,
      overflowX: 'hidden',
      overflowY: 'auto',
      WebkitOverflowScrolling: 'touch',
      transform: 'translateZ(0)',
      scrollSnapType: 'y mandatory'
    }
    const callerStyle = {
      flex: 1,
      backgroundColor: '#111214',
      height: '100%' as const
    }

    const result = buildRefreshWrapperStyle([rnwBaseVertical as never, callerStyle])
    expect(result.flex).toBe(1)
    expect(result.flexGrow).toBe(1)
    expect(result.flexShrink).toBe(1)
    expect(result.flexDirection).toBe('column')
    expect(result.backgroundColor).toBe('#111214')
    expect(result.height).toBe('100%')
    expect(result.minHeight).toBe(0)
    expect(result.position).toBe('relative')
    // Must explicitly set longhand overflowX/overflowY so RNW never leaves overflowY: 'auto'
    expect(result.overflow).toBe('hidden')
    expect(result.overflowX).toBe('hidden')
    expect(result.overflowY).toBe('hidden')
    expect(result.WebkitOverflowScrolling).toBeUndefined()
    expect(result.scrollSnapType).toBeUndefined()
    expect(result.transform).toBeUndefined()
    expect(result.marginTop).toBeUndefined()
  })

  it('finds the real ScrollView child even when indicator overlay is present and detects scrolled ancestors', () => {
    const { wrapper, scroller, row } = createFakeDomTree({
      scrollerScrollTop: 180,
      includeIndicator: true
    })
    const found = findActiveScrollContainer(wrapper, row)
    expect(found.scroller).toBe(scroller)
    expect(found.hasScrolledAncestor).toBe(true)

    scroller.scrollTop = 0
    const atTop = findActiveScrollContainer(wrapper, row)
    expect(atTop.scroller).toBe(scroller)
    expect(atTop.hasScrolledAncestor).toBe(false)
  })

  it('NEVER traps scroll when list is scrolled down (scrollTop > 0) and user swipes down to return to top', () => {
    const { wrapper, scroller, row } = createFakeDomTree({ scrollerScrollTop: 220 })
    const onPullChange = vi.fn()
    const onTriggerHaptic = vi.fn()
    const onRefresh = vi.fn()
    const preventDefault = vi.fn()

    const ctrl = createPullRefreshGestureController(wrapper, {
      isEnabled: () => true,
      isRefreshing: () => false,
      onPullChange,
      onTriggerHaptic,
      onRefresh,
      getDocumentScrollTop: () => 0
    })

    // User swipes down trying to scroll back up to top while scrollTop === 220
    ctrl.onTouchStart({ touches: [{ clientX: 150, clientY: 200 }], target: row })
    ctrl.onTouchMove({
      touches: [{ clientX: 150, clientY: 380 }],
      target: row,
      cancelable: true,
      preventDefault
    })
    ctrl.onTouchEnd()

    expect(preventDefault).not.toHaveBeenCalled()
    expect(onPullChange).not.toHaveBeenCalled()
    expect(onRefresh).not.toHaveBeenCalled()

    // Now the list reaches scrollTop === 0; a fresh pull-down triggers refresh cleanly
    scroller.scrollTop = 0
    ctrl.onTouchStart({ touches: [{ clientX: 150, clientY: 200 }], target: row })
    ctrl.onTouchMove({
      touches: [{ clientX: 150, clientY: 200 + PULL_DEADZONE_PX + Math.ceil(PULL_TRIGGER_PX / 0.45) + 10 }],
      target: row,
      cancelable: true,
      preventDefault
    })
    expect(preventDefault).toHaveBeenCalledTimes(1)
    expect(onTriggerHaptic).toHaveBeenCalledTimes(1)

    ctrl.onTouchEnd()
    expect(onRefresh).toHaveBeenCalledTimes(1)
    expect(ctrl.getState()).toEqual({ phase: 'idle', pullPx: 0 })
    // Last pull update must have reset to 0
    expect(onPullChange.mock.calls.at(-1)).toEqual([0, false])
  })

  it('yields immediately on upward scroll or horizontal swipe at scrollTop === 0 and allows subsequent pull-down', () => {
    const { wrapper, row } = createFakeDomTree({ scrollerScrollTop: 0 })
    const onPullChange = vi.fn()
    const onRefresh = vi.fn()
    const preventDefault = vi.fn()

    const ctrl = createPullRefreshGestureController(wrapper, {
      isEnabled: () => true,
      isRefreshing: () => false,
      onPullChange,
      onTriggerHaptic: vi.fn(),
      onRefresh,
      getDocumentScrollTop: () => 0
    })

    // 1. Upward drag from top -> yields without preventDefault
    ctrl.onTouchStart({ touches: [{ clientX: 100, clientY: 300 }], target: row })
    ctrl.onTouchMove({
      touches: [{ clientX: 100, clientY: 220 }],
      target: row,
      cancelable: true,
      preventDefault
    })
    // Dragging back down in the same touch after upward scroll still does not hijack
    ctrl.onTouchMove({
      touches: [{ clientX: 100, clientY: 420 }],
      target: row,
      cancelable: true,
      preventDefault
    })
    ctrl.onTouchEnd()
    expect(preventDefault).not.toHaveBeenCalled()
    expect(onRefresh).not.toHaveBeenCalled()

    // 2. Horizontal swipe (SwipeRowActions) -> yields without preventDefault
    ctrl.onTouchStart({ touches: [{ clientX: 250, clientY: 300 }], target: row })
    ctrl.onTouchMove({
      touches: [{ clientX: 180, clientY: 305 }],
      target: row,
      cancelable: true,
      preventDefault
    })
    ctrl.onTouchEnd()
    expect(preventDefault).not.toHaveBeenCalled()
    expect(onRefresh).not.toHaveBeenCalled()

    // 3. Subsequent clean downward pull from top triggers refresh
    ctrl.onTouchStart({ touches: [{ clientX: 120, clientY: 100 }], target: row })
    ctrl.onTouchMove({
      touches: [{ clientX: 120, clientY: 260 }],
      target: row,
      cancelable: true,
      preventDefault
    })
    ctrl.onTouchEnd()
    expect(onRefresh).toHaveBeenCalledTimes(1)
    expect(ctrl.getState()).toEqual({ phase: 'idle', pullPx: 0 })
  })

  it('resets pull state immediately on touchcancel, mid-pull scroll, or dragging back up', () => {
    const { wrapper, scroller, row } = createFakeDomTree({ scrollerScrollTop: 0 })
    const onPullChange = vi.fn()
    const onRefresh = vi.fn()

    const ctrl = createPullRefreshGestureController(wrapper, {
      isEnabled: () => true,
      isRefreshing: () => false,
      onPullChange,
      onTriggerHaptic: vi.fn(),
      onRefresh,
      getDocumentScrollTop: () => 0
    })

    // Case A: touchcancel mid-pull resets pullPx to 0 and never triggers refresh
    ctrl.onTouchStart({ touches: [{ clientX: 100, clientY: 100 }], target: row })
    ctrl.onTouchMove({ touches: [{ clientX: 100, clientY: 250 }], target: row, cancelable: true })
    expect(ctrl.getState().pullPx).toBeGreaterThan(0)
    ctrl.onCancel()
    expect(ctrl.getState()).toEqual({ phase: 'idle', pullPx: 0 })
    expect(onPullChange.mock.calls.at(-1)).toEqual([0, false])
    ctrl.onTouchEnd()
    expect(onRefresh).not.toHaveBeenCalled()

    // Case B: mid-pull scroll event with scrollTop > 0 immediately resets
    ctrl.onTouchStart({ touches: [{ clientX: 100, clientY: 100 }], target: row })
    ctrl.onTouchMove({ touches: [{ clientX: 100, clientY: 220 }], target: row, cancelable: true })
    expect(ctrl.getState().phase).toBe('pulling')
    scroller.scrollTop = 12
    ctrl.onScroll()
    expect(ctrl.getState()).toEqual({ phase: 'idle', pullPx: 0 })
    expect(onPullChange.mock.calls.at(-1)).toEqual([0, false])

    // Case C: pull down then drag back above startY resets immediately
    scroller.scrollTop = 0
    ctrl.onTouchStart({ touches: [{ clientX: 100, clientY: 200 }], target: row })
    ctrl.onTouchMove({ touches: [{ clientX: 100, clientY: 320 }], target: row, cancelable: true })
    expect(ctrl.getState().pullPx).toBeGreaterThan(0)
    ctrl.onTouchMove({ touches: [{ clientX: 100, clientY: 180 }], target: row, cancelable: true })
    expect(ctrl.getState()).toEqual({ phase: 'idle', pullPx: 0 })
    expect(onPullChange.mock.calls.at(-1)).toEqual([0, false])
  })

  it('renders children directly with zero list transform/negative margin, respects progressViewOffset, and hides indicator when idle', () => {
    // Idle state: no floating indicator rendered, direct child intact, no translateY anywhere
    const idleHtml = renderToStaticMarkup(
      React.createElement(
        RefreshControl,
        {
          refreshing: false,
          onRefresh: () => {},
          progressViewOffset: 52,
          style: { flex: 1 }
        },
        React.createElement('div', { 'data-testid': 'direct-scroll-child' }, 'list-content')
      )
    )
    expect(idleHtml).toContain('data-testid="direct-scroll-child"')
    expect(idleHtml).not.toContain('data-testid="orca-refresh-indicator"')
    expect(idleHtml).not.toContain('translateY')

    // Refreshing state: floating overlay rendered with progressViewOffset, child NOT wrapped in translateY
    const refreshingHtml = renderToStaticMarkup(
      React.createElement(
        RefreshControl,
        {
          refreshing: true,
          onRefresh: () => {},
          progressViewOffset: 52,
          style: { flex: 1 }
        },
        React.createElement('div', { 'data-testid': 'direct-scroll-child' }, 'list-content')
      )
    )
    expect(refreshingHtml).toContain('data-testid="direct-scroll-child"')
    expect(refreshingHtml).toContain('data-testid="orca-refresh-indicator"')
    expect(refreshingHtml).toContain('top:52px')
    // Child comes BEFORE the floating overlay in DOM order (direct child, never shifted)
    expect(refreshingHtml.indexOf('data-testid="direct-scroll-child"')).toBeLessThan(
      refreshingHtml.indexOf('data-testid="orca-refresh-indicator"')
    )
  })

  it('invokes onPullStart/onPullEnd to cancel active press highlight ONLY on downward pull (never on tap, upward scroll, or horizontal swipe)', () => {
    const { wrapper, scroller, row } = createFakeDomTree({ scrollerScrollTop: 0 })
    const onPullStart = vi.fn()
    const onPullEnd = vi.fn()
    const preventDefault = vi.fn()

    const ctrl = createPullRefreshGestureController(wrapper, {
      isEnabled: () => true,
      isRefreshing: () => false,
      onPullChange: vi.fn(),
      onPullStart,
      onPullEnd,
      onTriggerHaptic: vi.fn(),
      onRefresh: vi.fn(),
      getDocumentScrollTop: () => 0
    })

    // 1. Plain tap -> never fires onPullStart or onPullEnd
    ctrl.onTouchStart({ touches: [{ clientX: 120, clientY: 200 }], target: row })
    ctrl.onTouchEnd()
    expect(onPullStart).not.toHaveBeenCalled()
    expect(onPullEnd).not.toHaveBeenCalled()

    // 2. Upward scroll -> never fires onPullStart
    ctrl.onTouchStart({ touches: [{ clientX: 120, clientY: 200 }], target: row })
    ctrl.onTouchMove({
      touches: [{ clientX: 120, clientY: 160 }],
      target: row,
      cancelable: true,
      preventDefault
    })
    ctrl.onTouchEnd()
    expect(onPullStart).not.toHaveBeenCalled()
    expect(preventDefault).not.toHaveBeenCalled()

    // 3. 120Hz fine-step downward pull -> small 3px step calls preventDefault (prevents ArkWeb overscroll steal),
    //    crossing PULL_DEADZONE_PX fires onPullStart once, and touchend fires onPullEnd once
    ctrl.onTouchStart({ touches: [{ clientX: 120, clientY: 200 }], target: row })
    ctrl.onTouchMove({
      touches: [{ clientX: 120, clientY: 203 }],
      target: row,
      cancelable: true,
      preventDefault
    })
    expect(preventDefault).toHaveBeenCalledTimes(1)
    expect(onPullStart).not.toHaveBeenCalled()

    ctrl.onTouchMove({
      touches: [{ clientX: 120, clientY: 200 + PULL_DEADZONE_PX + 2 }],
      target: row,
      cancelable: true,
      preventDefault
    })
    expect(onPullStart).toHaveBeenCalledTimes(1)
    expect(onPullStart).toHaveBeenCalledWith(row, scroller)

    ctrl.onTouchEnd()
    expect(onPullEnd).toHaveBeenCalledTimes(1)
    expect(onPullEnd).toHaveBeenCalledWith(true, scroller)
  })

  it('cancelActivePressTarget dispatches bubbling touchcancel without throwing', () => {
    const dispatched: string[] = []
    const target = {
      dispatchEvent(evt: Event) {
        dispatched.push(evt.type)
        return true
      }
    }
    cancelActivePressTarget(target, null)
    expect(dispatched).toContain('touchcancel')
  })

  it('findActiveScrollContainer skips clipped overflow:hidden text rows in favor of the real ScrollView', () => {
    const { wrapper, scroller, row } = createFakeDomTree({ scrollerScrollTop: 0 })
    const clippedText: ScrollableElementLike = {
      scrollTop: 0,
      scrollHeight: 60,
      clientHeight: 20,
      parentElement: row,
      firstElementChild: null,
      style: { overflowY: 'hidden' }
    }
    const found = findActiveScrollContainer(wrapper, clippedText)
    expect(found.scroller).toBe(scroller)
    expect(found.hasScrolledAncestor).toBe(false)
  })
})
