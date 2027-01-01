import { useRef, type ComponentProps } from 'react'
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
 * windows and this `NavBar` overlaps the top-right 3-button zone with trailing actions, pads
 * the right side of the bar chrome by the exact residual overlap (excluding `BAR_INSET`).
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
  if (!decorHidden) {
    return <UpstreamNavBar {...props} />
  }
  const needsTrailingClearance = rightClearance > 0 && hasTrailingAction

  return (
    <View ref={hostRef as never} style={{ width: '100%' }}>
      <UpstreamNavBar
        {...props}
        style={
          needsTrailingClearance
            ? [props.style, { paddingRight: rightClearance }]
            : props.style
        }
      />
    </View>
  )
}
