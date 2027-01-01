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
 * while measuring the actual trailing action slot (which may sit inside a centered `maxWidth`
 * column on wide windows or inside a left split pane) so buttons shift only by the exact
 * amount that actually overlaps `getTitleButtonRect()`.
 */
export function MobileHomeTabHeader(
  props: ComponentProps<typeof UpstreamMobileHomeTabHeader>
) {
  const hostRef = useRef<unknown>(null)
  const actionRef = useRef<unknown>(null)
  const { decorHidden } = useHarmonyTitleButtonRect()
  const hasCreate = Boolean(props.create)
  const hasTrailing = Boolean(props.trailing)
  const hasAction = hasCreate || hasTrailing
  const rightClearance = useTopRightWindowDecorClearance(actionRef, {
    observeRef: hostRef,
    enabled: decorHidden && hasAction
  })
  if (!decorHidden) {
    return <UpstreamMobileHomeTabHeader {...props} />
  }

  const actionStyle =
    rightClearance > 0
      ? { paddingRight: rightClearance, flexDirection: 'row' as const, alignItems: 'center' as const, gap: 8 }
      : { flexDirection: 'row' as const, alignItems: 'center' as const, gap: 8 }

  const create = hasCreate ? (
    <View ref={actionRef as never} style={actionStyle}>
      {props.create}
    </View>
  ) : (
    props.create
  )
  const trailing =
    !hasCreate && hasTrailing ? (
      <View ref={actionRef as never} style={actionStyle}>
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
