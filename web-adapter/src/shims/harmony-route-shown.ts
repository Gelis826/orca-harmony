import { createContext, useContext } from 'react'
import { IsFocusedContext } from 'expo-router/build/react-navigation/core/useIsFocused'

// False while the page's stack hides this screen under another one; screens outside that stack are always shown.
export const RouteShownContext = createContext(true)

// True while a panel in this screen covers most of what it still draws.
export const ScreenCoveredContext = createContext(false)

// The stack screen a Back claim belongs to; null outside the page's stack.
export const BackClaimScopeContext = createContext<string | null>(null)

// A screen can still be visible behind the incoming one during a push.
export const RouteBackActiveContext = createContext(true)

// True when the only way back from this screen is the computer's list, already on screen beside it.
export const RouteBesideHostListContext = createContext(false)

// Says whether this screen or inner page has been left and is only still sliding away.
export const RouteLeftContext = createContext<() => boolean>(() => false)

/**
 * In HarmonyOS standalone mode we use React Navigation's native Stack (`host-stack.tsx`),
 * which publishes screen focus via Expo Router's `IsFocusedContext` rather than `RouteShownContext`.
 * Combining all three ensures covered or transitioning stack screens immediately report `false`
 * so sidebars auto-close and background screens never steal hardware Back presses.
 */
export function useRouteShown(): boolean {
  const routeShown = useContext(RouteShownContext)
  const routeBackActive = useContext(RouteBackActiveContext)
  const navFocused = useContext(IsFocusedContext)
  return routeShown && routeBackActive && (navFocused ?? true)
}
