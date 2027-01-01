import { useLayoutEffect, useRef, type ComponentProps } from 'react'
import { View } from 'react-native'
import {
  NavBar as UpstreamNavBar,
  NAV_BAR_HEIGHT,
  navBarDividerOpacity,
  navBarHeightAt,
  NavBarRefreshLine,
  NavBarSubtitleText,
  NavBarTitleButton,
  useNavBarScrollDivider,
  type NavBarScrollProps
} from '@orca-upstream-nav-bar'
import {
  useHarmonyTitleButtonRect,
  useTopRightWindowDecorClearance
} from './harmony-window-decor'

export {
  NAV_BAR_HEIGHT,
  navBarDividerOpacity,
  navBarHeightAt,
  NavBarRefreshLine,
  NavBarSubtitleText,
  NavBarTitleButton,
  useNavBarScrollDivider,
  type NavBarScrollProps
}

// Matches upstream `BAR_INSET` (`layout.screenInset = spacing.lg = 16`) in `NavBar.tsx`.
const NAV_BAR_HORIZONTAL_INSET = 16

/**
 * HarmonyOS PC / freeform window thin wrapper around upstream `NavBar`.
 *
 * When the system title bar is visible (all phones and non-freeform tablets), renders
 * `UpstreamNavBar` directly with zero extra wrapper nodes. When hidden on PC / freeform
 * windows and this `NavBar` overlaps the top-right 3-button zone with trailing actions, applies
 * the exact residual right clearance ONLY to the trailing flex slot inside `styles.bar` so:
 * - Centered titles (e.g. Account page) remain dead-center relative to the full bar width.
 * - `NavBarButtonGroup` keeps its intact shared glass capsule for multi-button trailing actions.
 * - The header backdrop, bottom hairline, and `accessory` stay full-bleed behind the 3 buttons.
 */
export function NavBar(props: ComponentProps<typeof UpstreamNavBar>) {
  const hostRef = useRef<unknown>(null)
  const { decorHidden } = useHarmonyTitleButtonRect()
  const hasTrailingAction =
    (props.trailing !== undefined && props.trailing !== null && props.trailing !== false) ||
    (props.create !== undefined && props.create !== null && props.create !== false)
  const rightClearance = useTopRightWindowDecorClearance(hostRef, {
    enabled: decorHidden && hasTrailingAction,
    existingRightInset: NAV_BAR_HORIZONTAL_INSET
  })
  const needsTrailingClearance = decorHidden && rightClearance > 0 && hasTrailingAction

  useLayoutEffect(() => {
    const host = hostRef.current as HTMLElement | null
    if (!host || typeof host.querySelector !== 'function') {
      return
    }
    const barRow = host.querySelector('[data-nav-bar] > div:first-child') as HTMLElement | null
    const trailingSlot = barRow?.lastElementChild as HTMLElement | null
    if (!trailingSlot) {
      return
    }
    if (needsTrailingClearance) {
      trailingSlot.style.paddingRight = `${rightClearance}px`
      trailingSlot.dataset.orcaNavClearance = String(rightClearance)
      return () => {
        trailingSlot.style.paddingRight = ''
        delete trailingSlot.dataset.orcaNavClearance
      }
    }
    if (trailingSlot.dataset.orcaNavClearance) {
      trailingSlot.style.paddingRight = ''
      delete trailingSlot.dataset.orcaNavClearance
    }
    return undefined
  }, [needsTrailingClearance, rightClearance])

  if (!decorHidden) {
    return <UpstreamNavBar {...props} />
  }

  return (
    <View ref={hostRef as never} style={{ width: '100%' }}>
      <UpstreamNavBar {...props} />
    </View>
  )
}
