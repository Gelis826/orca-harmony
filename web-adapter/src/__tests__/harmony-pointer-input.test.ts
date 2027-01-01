import { afterEach, describe, expect, it, vi } from 'vitest'
import {
  __resetHarmonyPointerInputForTests,
  classifyPointerInputEvent,
  findHorizontalScrollAncestor,
  handleMouseSideNav,
  isEditableOrNativeContextTarget,
  MOUSE_NAV_DEDUP_MS,
  TOUCH_COMPAT_MOUSE_GUARD_MS
} from '../entry/harmony-pointer-input'
import {
  canDragCurrentWindow,
  subtractHorizontalIntervals
} from '../shims/harmony-window-decor'
import {
  __resetBackClaimsForTests,
  registerHarmonyBackHandler
} from '../shims/harmony-back-claim'

describe('Dual-dimension pointer input engine', () => {
  afterEach(() => {
    __resetHarmonyPointerInputForTests()
    __resetBackClaimsForTests()
    delete (globalThis as unknown as { Element?: unknown }).Element
    delete (globalThis as unknown as { HTMLElement?: unknown }).HTMLElement
    delete (globalThis as unknown as { document?: unknown }).document
    delete (globalThis as unknown as { window?: unknown }).window
  })

  it('classifies touch, pen, and mouse while ignoring synthetic mouse events right after touch', () => {
    expect(
      classifyPointerInputEvent({ pointerType: 'touch', nowMs: 1000, lastTouchAtMs: -Infinity })
    ).toBe('touch')
    expect(
      classifyPointerInputEvent({ pointerType: 'pen', nowMs: 1050, lastTouchAtMs: 1000 })
    ).toBe('pen')
    expect(
      classifyPointerInputEvent({
        pointerType: 'mouse',
        nowMs: 1000 + TOUCH_COMPAT_MOUSE_GUARD_MS - 1,
        lastTouchAtMs: 1000
      })
    ).toBeNull()
    expect(
      classifyPointerInputEvent({
        pointerType: 'mouse',
        nowMs: 1000 + TOUCH_COMPAT_MOUSE_GUARD_MS + 1,
        lastTouchAtMs: 1000
      })
    ).toBe('mouse')
  })

  it('detects editable and native contextmenu targets accurately', () => {
    class MockElement {
      tagName: string
      parentElement: MockElement | null
      attrs: Record<string, string>
      constructor(tagName: string, attrs: Record<string, string> = {}, parent: MockElement | null = null) {
        this.tagName = tagName
        this.attrs = attrs
        this.parentElement = parent
      }
      getAttribute(name: string) {
        return this.attrs[name] ?? null
      }
      hasAttribute(name: string) {
        return name in this.attrs
      }
    }
    ;(globalThis as unknown as { Element: unknown }).Element = MockElement
    ;(globalThis as unknown as { document: unknown }).document = { body: {}, documentElement: {} }

    const input = new MockElement('INPUT')
    const link = new MockElement('A', { href: 'https://example.com' })
    const childOfEditable = new MockElement('SPAN', {}, new MockElement('DIV', { contenteditable: 'true' }))
    const optedNative = new MockElement('DIV', { 'data-orca-native-contextmenu': '' })
    const normalRow = new MockElement('DIV', { role: 'button' })

    expect(isEditableOrNativeContextTarget(input as unknown as EventTarget)).toBe(true)
    expect(isEditableOrNativeContextTarget(link as unknown as EventTarget)).toBe(true)
    expect(isEditableOrNativeContextTarget(childOfEditable as unknown as EventTarget)).toBe(true)
    expect(isEditableOrNativeContextTarget(optedNative as unknown as EventTarget)).toBe(true)
    expect(isEditableOrNativeContextTarget(normalRow as unknown as EventTarget)).toBe(false)
  })

  it('finds nearest horizontally scrollable ancestor for Shift+wheel mapping', () => {
    class MockHTMLElement {
      scrollWidth: number
      clientWidth: number
      style: { overflowX?: string }
      parentElement: MockHTMLElement | null
      constructor(opts: { sw: number; cw: number; overflowX?: string; parent?: MockHTMLElement | null }) {
        this.scrollWidth = opts.sw
        this.clientWidth = opts.cw
        this.style = { overflowX: opts.overflowX }
        this.parentElement = opts.parent ?? null
      }
    }
    ;(globalThis as unknown as { HTMLElement: unknown }).HTMLElement = MockHTMLElement
    ;(globalThis as unknown as { document: unknown }).document = { body: {}, documentElement: {} }

    const hScroller = new MockHTMLElement({ sw: 900, cw: 300, overflowX: 'auto' })
    const leaf = new MockHTMLElement({ sw: 100, cw: 100, parent: hScroller })
    const noScroller = new MockHTMLElement({ sw: 200, cw: 200, overflowX: 'hidden' })

    expect(findHorizontalScrollAncestor(leaf as unknown as EventTarget)).toBe(hScroller)
    expect(findHorizontalScrollAncestor(noScroller as unknown as EventTarget)).toBeNull()
  })

  it('deduplicates mouse side-button back navigation within MOUSE_NAV_DEDUP_MS', () => {
    const handler = vi.fn(() => true)
    const unreg = registerHarmonyBackHandler(handler, 'top')
    expect(handleMouseSideNav('back', 1000)).toBe(true)
    expect(handleMouseSideNav('back', 1000 + MOUSE_NAV_DEDUP_MS - 10)).toBe(false)
    expect(handleMouseSideNav('back', 1000 + MOUSE_NAV_DEDUP_MS + 10)).toBe(true)
    expect(handler).toHaveBeenCalledTimes(2)
    unreg()
  })
})

describe('Window drag region & freeform status guards', () => {
  it('allows dragging only in freeform/2in1 decorHidden states (FLOATING, MAXIMIZE, SPLIT_SCREEN)', () => {
    // Fullscreen tablet -> disallowed
    expect(
      canDragCurrentWindow({ deviceType: 'tablet', inFreeWindowMode: false, windowStatus: 1, decorHidden: false })
    ).toBe(false)
    // Regular tablet floating small window (not free multi-window) -> disallowed
    expect(
      canDragCurrentWindow({ deviceType: 'tablet', inFreeWindowMode: false, windowStatus: 4, decorHidden: false })
    ).toBe(false)
    // Tablet free multi-window FLOATING / MAXIMIZE / SPLIT_SCREEN -> allowed
    expect(
      canDragCurrentWindow({ deviceType: 'tablet', inFreeWindowMode: true, windowStatus: 4, decorHidden: true })
    ).toBe(true)
    expect(
      canDragCurrentWindow({ deviceType: 'tablet', inFreeWindowMode: true, windowStatus: 2, decorHidden: true })
    ).toBe(true)
    expect(
      canDragCurrentWindow({ deviceType: 'tablet', inFreeWindowMode: true, windowStatus: 5, decorHidden: true })
    ).toBe(true)
    // Tablet free multi-window FULL_SCREEN -> disallowed (prevents startMoving 1300004)
    expect(
      canDragCurrentWindow({ deviceType: 'tablet', inFreeWindowMode: true, windowStatus: 1, decorHidden: true })
    ).toBe(false)
    // Native 2in1 FLOATING -> allowed
    expect(
      canDragCurrentWindow({ deviceType: '2in1', inFreeWindowMode: true, windowStatus: 4, decorHidden: true })
    ).toBe(true)
  })

  it('subtracts blocked interactive intervals and drops slivers narrower than 12px', () => {
    const free = subtractHorizontalIntervals(0, 600, [
      { left: 10, right: 54 },
      { left: 48, right: 100 },
      { left: 300, right: 340 }
    ])
    // [0, 10] is 10px (<12px) dropped; [100, 300] and [340, 600] retained
    expect(free).toEqual([
      { left: 100, right: 300 },
      { left: 340, right: 600 }
    ])
  })
})
