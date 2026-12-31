import { useContext } from 'react'
import {
  BOTTOM_SEARCH_BAR_FADE,
  bottomSearchBarHeight,
  BottomSearchBar as UpstreamBottomSearchBar
} from '@orca-upstream-bottom-search-bar'
import { InHomeTabPaneContext } from './harmony-mobile-home-tab-bar'

export { BOTTOM_SEARCH_BAR_FADE, bottomSearchBarHeight }

/**
 * Inside HarmonyOS Home tabs (which sit on `colors.groupedPage` above the floating liquid-glass
 * `HdsTabs` capsule), ensure `BottomSearchBar` fades into `groupedPage` instead of solid white
 * `bgBase` and shares Feed's unified floating `prominent` rim treatment.
 */
export function BottomSearchBar(
  props: Record<string, unknown> & { inSheet?: boolean; grouped?: boolean; prominent?: boolean }
) {
  const inHomeTab = useContext(InHomeTabPaneContext)
  if (inHomeTab && !props.inSheet) {
    return <UpstreamBottomSearchBar {...props} grouped prominent />
  }
  return <UpstreamBottomSearchBar {...props} />
}
