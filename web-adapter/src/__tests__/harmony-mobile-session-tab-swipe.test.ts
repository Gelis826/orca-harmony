import React from 'react'
import { renderToStaticMarkup } from 'react-dom/server'
import { describe, expect, it, vi } from 'vitest'
import { HARMONY_SOURCE_OVERRIDES } from '../../scripts/build-harmony-web.mjs'
import {
  filterStyles,
  flattenArray
} from '../../../orca-upstream/mobile/node_modules/react-native-reanimated/lib/module/createAnimatedComponent/utils.js'

type MockAnimatedHandle = {
  viewDescriptors: { value: unknown[]; add: () => void; remove: () => void }
  initial: {
    value: Record<string, unknown>
    updater: () => Record<string, unknown>
  }
}

function makeAnimatedHandle(updater: () => Record<string, unknown>): MockAnimatedHandle {
  return {
    viewDescriptors: { value: [], add: () => {}, remove: () => {} },
    initial: {
      value: updater(),
      updater
    }
  }
}

const upstreamOnTrackLayout = vi.fn()
const upstreamWidth = { value: 0 }
const upstreamHookSpy = vi.fn()

vi.mock('react-native-reanimated', () => ({
  useSharedValue: <T,>(initial: T) => ({ value: initial }),
  useAnimatedStyle: (updater: () => Record<string, unknown>) => makeAnimatedHandle(updater)
}))

vi.mock('@orca-upstream-mobile-session-tab-swipe', () => ({
  useMobileSessionTabSwipe: (...args: unknown[]) => {
    upstreamHookSpy(...args)
    const makeLayer = (place: -1 | 0 | 1) =>
      makeAnimatedHandle(() => ({
        transform: [{ translateX: place * upstreamWidth.value }],
        opacity: place === 0 ? 1 : upstreamWidth.value > 0 ? 0.4 : 1
      }))
    return {
      gesture: { kind: 'pan-gesture' },
      dragging: false,
      previous: { tab: { id: 'prev' }, title: 'Prev' },
      next: { tab: { id: 'next' }, title: 'Next' },
      layerStyles: [makeLayer(-1), makeLayer(0), makeLayer(1)],
      onTrackLayout: (event: { nativeEvent: { layout: { width: number } } }) => {
        upstreamWidth.value = event.nativeEvent.layout.width
        upstreamOnTrackLayout(event)
      },
      tapIsDragEnd: () => false,
      futureUpstreamField: 'preserved'
    }
  }
}))

import { useMobileSessionTabSwipe } from '../shims/harmony-mobile-session-tab-swipe'

describe('HarmonyOS thin pass-through wrapper for useMobileSessionTabSwipe', () => {
  it('registers the thin wrapper in HARMONY_SOURCE_OVERRIDES', () => {
    const target = HARMONY_SOURCE_OVERRIDES.get('src/session/tabs/use-mobile-session-tab-swipe')
    expect(target).toBeDefined()
    expect(target?.replace(/\\/g, '/')).toMatch(
      /web-adapter\/src\/shims\/harmony-mobile-session-tab-swipe\.ts$/
    )
  })

  it('hides side layers on frame 1 (width=0), reveals after onTrackLayout, and passes through all upstream fields', () => {
    upstreamOnTrackLayout.mockClear()
    upstreamHookSpy.mockClear()
    upstreamWidth.value = 0

    let captured: (ReturnType<typeof useMobileSessionTabSwipe> & {
      futureUpstreamField?: string
    }) | null = null

    const tabs = [{ tab: { id: 'a' } }, { tab: { id: 'b' } }]
    const switchTab = vi.fn()

    function Harness() {
      captured = useMobileSessionTabSwipe(tabs, 'a', switchTab) as typeof captured
      return null
    }

    renderToStaticMarkup(React.createElement(Harness))

    expect(upstreamHookSpy).toHaveBeenCalledWith(tabs, 'a', switchTab)
    expect(captured).not.toBeNull()
    const swipe = captured!

    // Forwarded upstream contract & arbitrary future fields remain untouched.
    expect(swipe.gesture).toEqual({ kind: 'pan-gesture' })
    expect(swipe.dragging).toBe(false)
    expect(swipe.previous).toEqual({ tab: { id: 'prev' }, title: 'Prev' })
    expect(swipe.next).toEqual({ tab: { id: 'next' }, title: 'Next' })
    expect(swipe.tapIsDragEnd()).toBe(false)
    expect(swipe.futureUpstreamField).toBe('preserved')

    // MobileSessionTitleBlock passes `[styles.titleRow, slot !== 1 && styles.sideLayer, swipe.layerStyles[slot]]`.
    // Verify Reanimated's real `flattenArray` + `filterStyles` extracts BOTH upstream & visibility handles.
    const slot0StyleProp = [{ flexDirection: 'row' }, { position: 'absolute' }, swipe.layerStyles[0]]
    const slot1StyleProp = [{ flexDirection: 'row' }, false, swipe.layerStyles[1]]
    const slot2StyleProp = [{ flexDirection: 'row' }, { position: 'absolute' }, swipe.layerStyles[2]]

    const slot0Filtered = filterStyles(flattenArray(slot0StyleProp))
    const slot1Filtered = filterStyles(flattenArray(slot1StyleProp))
    const slot2Filtered = filterStyles(flattenArray(slot2StyleProp))

    expect(slot0Filtered.animatedStyles).toHaveLength(2)
    expect(slot1Filtered.animatedStyles).toHaveLength(1)
    expect(slot2Filtered.animatedStyles).toHaveLength(2)

    // Frame 1 (width === 0): side layers have visibility: 'hidden' without mutating upstream transform/opacity.
    const [slot0Upstream, slot0Vis] = slot0Filtered.animatedStyles as MockAnimatedHandle[]
    const [slot2Upstream, slot2Vis] = slot2Filtered.animatedStyles as MockAnimatedHandle[]
    expect(slot0Upstream.initial.updater()).toEqual({ transform: [{ translateX: -0 }], opacity: 1 })
    expect(slot0Vis.initial.value).toEqual({ visibility: 'hidden' })
    expect(slot2Vis.initial.value).toEqual({ visibility: 'hidden' })

    // After track measures a positive width, upstream width updates and side layers become visible.
    const layoutEvent = { nativeEvent: { layout: { x: 0, y: 0, width: 220, height: 24 } } }
    swipe.onTrackLayout(layoutEvent as never)
    expect(upstreamOnTrackLayout).toHaveBeenCalledWith(layoutEvent)
    expect(slot0Upstream.initial.updater()).toEqual({
      transform: [{ translateX: -220 }],
      opacity: 0.4
    })
    expect(slot0Vis.initial.updater()).toEqual({ visibility: 'visible' })
    expect(slot2Upstream.initial.updater()).toEqual({
      transform: [{ translateX: 220 }],
      opacity: 0.4
    })
    expect(slot2Vis.initial.updater()).toEqual({ visibility: 'visible' })

    // If track collapses back to width <= 0, side layers hide again.
    swipe.onTrackLayout({
      nativeEvent: { layout: { x: 0, y: 0, width: 0, height: 24 } }
    } as never)
    expect(slot0Vis.initial.updater()).toEqual({ visibility: 'hidden' })
    expect(slot2Vis.initial.updater()).toEqual({ visibility: 'hidden' })
  })
})
