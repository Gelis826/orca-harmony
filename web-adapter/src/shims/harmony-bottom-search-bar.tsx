import { useContext, type ComponentProps } from 'react'
import {
  BOTTOM_SEARCH_BAR_FADE,
  bottomSearchBarHeight,
  BottomSearchBar as UpstreamBottomSearchBar
} from '@orca-upstream-bottom-search-bar'
import { InHomeTabPaneContext } from './harmony-mobile-home-tab-bar'

export { BOTTOM_SEARCH_BAR_FADE, bottomSearchBarHeight }

type BottomSearchBarProps = ComponentProps<typeof UpstreamBottomSearchBar>

/**
 * Inside HarmonyOS Home tabs (which sit on `colors.groupedPage` above the floating liquid-glass
 * `HdsTabs` capsule), ensure `BottomSearchBar` fades into `groupedPage` instead of solid white
 * `bgBase` and shares Feed's unified floating `prominent` treatment.
 */
export function BottomSearchBar(props: BottomSearchBarProps) {
  const inHomeTab = useContext(InHomeTabPaneContext)
  if (inHomeTab && !props.inSheet) {
    return <UpstreamBottomSearchBar {...props} grouped prominent />
  }
  return <UpstreamBottomSearchBar {...props} />
}
