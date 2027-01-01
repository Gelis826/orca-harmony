import { useRef, type ComponentProps } from 'react'
import { View } from 'react-native'
import {
  MobileHomeTabHeader as UpstreamMobileHomeTabHeader,
  useMobileHomeTabTitle,
  type MobileHomeTabTitleState
} from '@orca-upstream-mobile-home-tab-header'
import {
  useHarmonyTitleButtonRect,
  useTopRightWindowDecorClearance
} from './harmony-window-decor'

export { useMobileHomeTabTitle, type MobileHomeTabTitleState }

/**
 * HarmonyOS PC / freeform window thin wrapper around upstream `MobileHomeTabHeader`.
 *
 * On phones and non-freeform tablets (`!decorHidden`), renders `UpstreamMobileHomeTabHeader`
 * directly with zero extra wrapper nodes. On PC / freeform windows, keeps the header's
 * `groupedPage` backdrop and bottom divider full-bleed behind the floating 3-button controls
 * while shifting trailing actions (such as Feed's Settings gear) left of `getTitleButtonRect()`.
 */
export function MobileHomeTabHeader(
  props: ComponentProps<typeof UpstreamMobileHomeTabHeader>
) {
  const hostRef = useRef<unknown>(null)
  const { decorHidden } = useHarmonyTitleButtonRect()
  const rightClearance = useTopRightWindowDecorClearance(hostRef)
  if (!decorHidden) {
    return <UpstreamMobileHomeTabHeader {...props} />
  }

  const create =
    rightClearance > 0 && props.create ? (
      <View style={{ paddingRight: rightClearance, flexDirection: 'row', alignItems: 'center' }}>
        {props.create}
      </View>
    ) : (
      props.create
    )
  const trailing =
    rightClearance > 0 && !props.create && props.trailing ? (
      <View style={{ paddingRight: rightClearance, flexDirection: 'row', alignItems: 'center' }}>
        {props.trailing}
      </View>
    ) : (
      props.trailing
    )

  return (
    <View ref={hostRef as never} style={{ width: '100%' }}>
      <UpstreamMobileHomeTabHeader {...props} trailing={trailing} create={create} />
    </View>
  )
}
