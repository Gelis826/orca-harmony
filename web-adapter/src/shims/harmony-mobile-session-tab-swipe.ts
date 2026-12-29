import { useCallback } from 'react'
import type { LayoutChangeEvent } from 'react-native'
import { useAnimatedStyle, useSharedValue } from 'react-native-reanimated'
import {
  useMobileSessionTabSwipe as useUpstreamMobileSessionTabSwipe,
  type MobileSessionTabSwipe
} from '@orca-upstream-mobile-session-tab-swipe'

export type { MobileSessionTabSwipe }

/**
 * Thin HarmonyOS pass-through wrapper around upstream `useMobileSessionTabSwipe`.
 *
 * Upstream initializes `width = useSharedValue(0)`, so on Frame 1 before `onTrackLayout`
 * fires (delayed on Web/ArkWeb by ResizeObserver -> UIManager setTimeout -> rAF), all 3
 * title layers (`previous`, `active`, `next`) evaluate to `translateX(0), opacity: 1`
 * and overlap dead-center.
 *
 * This wrapper forwards all arguments and return fields intact, and attaches a disjoint
 * `visibility` animated style to the two side layers (`layerStyles[0]` and `layerStyles[2]`)
 * so they remain `visibility: 'hidden'` whenever `trackWidth <= 0`, switching to `'visible'`
 * in the same Reanimated mapper tick that applies the measured `±width` translateX.
 */
export function useMobileSessionTabSwipe(
  ...args: Parameters<typeof useUpstreamMobileSessionTabSwipe>
): MobileSessionTabSwipe {
  const result = useUpstreamMobileSessionTabSwipe(...args)
  const measured = useSharedValue(false)
  const upstreamOnTrackLayout = result.onTrackLayout

  const onTrackLayout = useCallback(
    (event: LayoutChangeEvent) => {
      const nextWidth = event.nativeEvent.layout.width
      upstreamOnTrackLayout(event)
      measured.value = nextWidth > 0
    },
    [measured, upstreamOnTrackLayout]
  )

  const hidePreviousUntilMeasured = useAnimatedStyle(
    () => ({ visibility: measured.value ? 'visible' : 'hidden' }) as Record<string, unknown>,
    [measured]
  )
  const hideNextUntilMeasured = useAnimatedStyle(
    () => ({ visibility: measured.value ? 'visible' : 'hidden' }) as Record<string, unknown>,
    [measured]
  )

  return {
    ...result,
    onTrackLayout,
    layerStyles: [
      [result.layerStyles[0], hidePreviousUntilMeasured],
      result.layerStyles[1],
      [result.layerStyles[2], hideNextUntilMeasured]
    ] as unknown as MobileSessionTabSwipe['layerStyles']
  }
}
