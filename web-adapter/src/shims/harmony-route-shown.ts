import { createContext, useContext } from 'react'
import { IsFocusedContext } from 'expo-router/build/react-navigation/core/useIsFocused'

// False while the page's stack hides this screen under another one; screens outside that stack are always shown.
export const RouteShownContext = createContext(true)

// The stack screen a Back claim belongs to; null outside the page's stack.
export const BackClaimScopeContext = createContext<string | null>(null)

/**
 * In HarmonyOS standalone mode we use React Navigation's native Stack (`host-stack.tsx`),
 * which publishes screen focus via Expo Router's `IsFocusedContext` rather than `RouteShownContext`.
 * Combining both ensures covered stack screens immediately report `false` so sidebars auto-close
 * and background screens never steal hardware Back presses from the foreground screen.
 */
export function useRouteShown(): boolean {
  const routeShown = useContext(RouteShownContext)
  const navFocused = useContext(IsFocusedContext)
  return routeShown && (navFocused ?? true)
}
