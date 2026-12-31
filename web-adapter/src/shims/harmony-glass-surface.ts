import type { ViewStyle } from 'react-native'
import type { MobileColorScheme } from '../../../orca-upstream/mobile/src/theme/mobile-theme'
import {
  BAR_DROP,
  CONTROL_DROP,
  GLASS_RIM
} from '../../../orca-upstream/mobile/src/components/glass/glass-light'
import type { GlassKind } from '../../../orca-upstream/mobile/src/components/glass/glass-surface'

export type { GlassKind }

// Keep heavy `backdrop-filter` blur and SVG refraction disabled on ArkWeb while preserving
// static 0.5px inner rim highlights and soft elevation shadows (matching upstream iOS).
export const GLASS_ON: boolean = false
export const GLASS_EDGE_LIT: boolean = true

const RIM_ON_FILL: Record<MobileColorScheme, string> = {
  dark: 'inset 0 0.5px 0.5px rgba(255, 255, 255, 0.5), inset 0 0 0 0.5px rgba(255, 255, 255, 0.14)',
  light: 'inset 0 0.5px 0.5px rgba(255, 255, 255, 0.4), inset 0 0 0 0.5px rgba(255, 255, 255, 0.12)'
}

const SOLID_DROP: Record<MobileColorScheme, Record<Exclude<GlassKind, 'sheet'>, string>> = {
  dark: {
    track: '0 0 0 transparent',
    bar: BAR_DROP.dark,
    control: CONTROL_DROP.dark,
    composer: '0 1px 8px rgba(0, 0, 0, 0.36)',
    menu: '0 12px 40px rgba(0, 0, 0, 0.46)',
    docked: '0 0 0 transparent'
  },
  light: {
    track: '0 2px 8px rgba(0, 0, 0, 0.05)',
    bar: BAR_DROP.light,
    control: CONTROL_DROP.light,
    composer: '0 1px 8px rgba(0, 0, 0, 0.1)',
    menu: '0 12px 36px rgba(0, 0, 0, 0.18)',
    docked: 'inset 0 0 0 1px rgba(0, 0, 0, 0.1)'
  }
}

function hasExplicitSolidBackground(solid: ViewStyle): boolean {
  const bg = solid.backgroundColor
  return typeof bg === 'string' && bg.length > 0 && bg !== 'transparent'
}

function resolveScheme(scheme: MobileColorScheme): MobileColorScheme {
  return scheme === 'light' ? 'light' : 'dark'
}

export function glassFillEdge(scheme: MobileColorScheme): ViewStyle {
  return { boxShadow: RIM_ON_FILL[resolveScheme(scheme)] } as ViewStyle
}

/**
 * Adds crisp static specular rim highlights and soft depth shadows to opaque floating surfaces
 * with zero `backdrop-filter` blur and zero SVG filters. Returns `solid` untouched for `sheet`
 * and empty/transparent callers (such as `BottomDrawer`, `RightDrawer`, and `composer` outer box)
 * so drawers never pick up stray borders or shadows and existing borders never double up.
 */
export function glassSurface(
  kind: GlassKind,
  scheme: MobileColorScheme,
  solid: ViewStyle
): ViewStyle {
  if (kind === 'sheet' || !hasExplicitSolidBackground(solid)) {
    return solid
  }
  const resolved = resolveScheme(scheme)
  const drop = SOLID_DROP[resolved][kind]
  const boxShadow =
    drop === '0 0 0 transparent' ? GLASS_RIM[resolved] : `${drop}, ${GLASS_RIM[resolved]}`
  return {
    ...solid,
    borderWidth: 0,
    borderColor: 'transparent',
    boxShadow
  } as ViewStyle
}
