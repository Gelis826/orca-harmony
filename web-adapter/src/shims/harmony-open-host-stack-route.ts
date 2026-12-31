import { useCallback, useContext, useEffect, useMemo, useRef } from 'react'
import { useNavigation, useNavigationContainerRef, useRouter } from 'expo-router'
import {
  coordinateHostStackNavigation,
  HOST_SESSION_ROUTE,
  hostStackRouteHref,
  type HostStackNavigationController,
  type HostStackNavigationRoute,
  type HostStackNavigationState,
  type HostStackRootNavigation,
  type HostStackRouter,
  type HostStackRouteTarget,
  type PendingHostStackNavigation
} from '@orca-upstream-host-stack-navigation'
import { STANDALONE_SESSION_PARAM } from '@orca-upstream-session-pane-intent'
import { WorkspacePeerContext, type WorkspacePeer } from '@orca-upstream-workspace-peer-route'
import { workspaceExecutionHostsMatch } from '@orca-upstream-route-param-reader'
import { acceptsWorkspacePeerRoute } from '../../../orca-upstream/mobile/src/mobile-web-shell/bridge/page-lifecycle/workspace-peer-route-support'

const SETTLED_NAVIGATION: HostStackNavigationController = {
  cancel: () => {},
  isActive: () => false,
  retarget: () => {}
}

let pendingNavigation: PendingHostStackNavigation | null = null

function focusedIndex(state: HostStackNavigationState): number {
  return state.index ?? state.routes.length - 1
}

function hostParamMatches(param: unknown, expectedHostId: string): boolean {
  if (typeof param !== 'string') {
    return false
  }
  if (param === expectedHostId) {
    return true
  }
  try {
    return decodeURIComponent(param) === expectedHostId
  } catch {
    return false
  }
}

function focusedRouteOf(state: HostStackNavigationState): HostStackNavigationRoute | undefined {
  return state.routes[focusedIndex(state)]
}

function focusedHostRoute(state: HostStackNavigationState): HostStackNavigationRoute | null {
  let current: HostStackNavigationState | undefined = state
  while (current) {
    const route = focusedRouteOf(current)
    if (!route) {
      return null
    }
    if (route.name === 'h') {
      return route
    }
    current = route.state
  }
  return null
}

function isFocusedInsideHost(
  state: HostStackNavigationState | undefined,
  hostId: string
): boolean {
  if (!state) {
    return false
  }
  const hostState = focusedHostRoute(state)?.state
  const focused = hostState && focusedRouteOf(hostState)
  return Boolean(hostState?.key && hostParamMatches(focused?.params?.hostId, hostId))
}

function isStandaloneSessionTarget(target: HostStackRouteTarget): boolean {
  return (
    target.name === HOST_SESSION_ROUTE && target.params[STANDALONE_SESSION_PARAM] === '1'
  )
}

/**
 * HarmonyOS standalone SPA coordinator for host-stack navigation.
 *
 * Upstream native shells pass `openInHostDocument = true` so `/h/[hostId]` hands an `?open=...`
 * query param across the shell bridge to a nested WebView's `useShellOpenTarget()`.
 * HarmonyOS runs a single unified Expo Router without a nested WebView shell (and `HostStack`
 * uses native `Stack`), so `?open=...` is never consumed.
 *
 * Here we always navigate directly with `openInHostDocument = false`:
 * - Standalone sessions opened from outside their host (Home Sessions/Workspaces/Feed/Bots/Activity
 *   tabs, Feed search, Home New Bot, Side Chat) push `/h/[hostId]/session/[worktreeId]` in one step
 *   without flashing `HostScreen` or racing lazy chunk commits; Back pops straight to the opener tab.
 * - In-host navigations (HostScreen New Bot, in-session Bot Cards/Items, same-session pane switch)
 *   and non-standalone opens (Notifications, BotLinkRouter where Back lands on the host list)
 *   delegate to upstream `coordinateHostStackNavigation(..., false)`.
 */
export function coordinateHarmonyHostStackNavigation(
  current: PendingHostStackNavigation | null,
  navigation: HostStackRootNavigation,
  router: HostStackRouter,
  hostId: string,
  target: HostStackRouteTarget,
  keepPlacement = false
): PendingHostStackNavigation {
  const state = navigation.getState()
  if (!keepPlacement && !isFocusedInsideHost(state, hostId) && isStandaloneSessionTarget(target)) {
    current?.controller.cancel()
    router.push(hostStackRouteHref(target))
    return { hostId, controller: SETTLED_NAVIGATION }
  }
  return coordinateHostStackNavigation(
    current,
    navigation,
    router,
    hostId,
    target,
    false,
    keepPlacement
  )
}

/**
 * Propagates `expectedPeerFingerprint` from the enclosing `WorkspacePeerContext` when opening
 * another route on the same paired host and matching `executionHost`, mirroring upstream v0.0.82.
 */
export function applyWorkspacePeerDestination(
  hostId: string,
  target: HostStackRouteTarget,
  peer: WorkspacePeer | undefined
): HostStackRouteTarget {
  if (
    peer?.expectedPeerFingerprint &&
    peer.hostId === hostId &&
    workspaceExecutionHostsMatch(peer.executionHost, target.params.executionHost) &&
    !target.params.expectedPeerFingerprint
  ) {
    return {
      ...target,
      params: { ...target.params, expectedPeerFingerprint: peer.expectedPeerFingerprint }
    }
  }
  return target
}

export function useOpenHostStackRoute(
  _openInHostDocument = false,
  keepPlacement = false
): (hostId: string, target: HostStackRouteTarget) => void {
  const screenNavigation = useNavigation<HostStackRootNavigation>()
  const container = useNavigationContainerRef()
  const navigation = useMemo<HostStackRootNavigation>(
    () => ({
      addListener: (event, listener) => screenNavigation.addListener(event, listener),
      dispatch: (action) => screenNavigation.dispatch(action),
      getState: () => (container.isReady() ? container.getRootState() : undefined)
    }),
    [container, screenNavigation]
  )
  const router = useRouter()
  const peer = useContext(WorkspacePeerContext)
  // Standalone HarmonyOS has no nested web shell grant gate, so peer routes are always supported.
  const supportsPeerRoutes = true
  const armedRef = useRef<PendingHostStackNavigation | null>(null)

  useEffect(
    () => () => {
      if (armedRef.current && armedRef.current === pendingNavigation) {
        pendingNavigation.controller.cancel()
        pendingNavigation = null
      }
      armedRef.current = null
    },
    []
  )

  return useCallback(
    (hostId, target) => {
      const destination = applyWorkspacePeerDestination(hostId, target, peer)
      if (!acceptsWorkspacePeerRoute(destination.params, supportsPeerRoutes)) {
        console.warn('[harmony-nav] workspace peer routes are not supported')
        return
      }
      pendingNavigation = coordinateHarmonyHostStackNavigation(
        pendingNavigation,
        navigation,
        router,
        hostId,
        destination,
        keepPlacement
      )
      armedRef.current = pendingNavigation
    },
    [keepPlacement, navigation, peer, router, supportsPeerRoutes]
  )
}

export function __resetPendingHostStackNavigationForTests(): void {
  pendingNavigation?.controller.cancel()
  pendingNavigation = null
}
