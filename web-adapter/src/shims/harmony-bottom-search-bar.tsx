import { useContext } from 'react'
import {
  BOTTOM_SEARCH_BAR_FADE,
  bottomSearchBarHeight,
  BottomSearchBar as UpstreamBottomSearchBar
} from '@orca-upstream-bottom-search-bar'
import { InHomeTabPaneContext } from './harmony-mobile-home-tab-bar'

export { BOTTOM_SEARCH_BAR_FADE, bottomSearchBarHeight }

type BottomSearchBarPrimary = {
  plain?: boolean
  [key: string]: unknown
}

/**
 * Inside HarmonyOS Home tabs (which sit on `colors.groupedPage` above the floating liquid-glass
 * `HdsTabs` capsule), ensure `BottomSearchBar` fades into `groupedPage` instead of solid white
 * `bgBase` and shares Feed's unified floating `prominent` rim treatment.
 * Also normalize the primary `+` button to `plain: true` when `prominent` is injected so
 * light-mode white inner rim shadows never draw an awkward ring inside a solid dark circle.
 */
export function BottomSearchBar(
  props: Record<string, unknown> & {
    inSheet?: boolean
    grouped?: boolean
    prominent?: boolean
    primary?: BottomSearchBarPrimary
  }
) {
  const inHomeTab = useContext(InHomeTabPaneContext)
  if (inHomeTab && !props.inSheet) {
    const primary = props.primary ? { ...props.primary, plain: true } : props.primary
    return <UpstreamBottomSearchBar {...props} grouped prominent primary={primary} />
  }
  return <UpstreamBottomSearchBar {...props} />
}
