import { afterEach, describe, expect, it } from 'vitest'
import {
  dismissAuthSession,
  dismissBrowser,
  maybeCompleteAuthSession,
  openAuthSessionAsync,
  openBrowserAsync
} from '../shims/expo-web-browser'
import { setInteractiveKeyboardDragActive } from '../shims/harmony-keyboard-occlusion'
import {
  __getActiveBackClaimCountForTests,
  __resetBackClaimsForTests,
  registerHarmonyBackHandler
} from '../shims/harmony-back-claim'
import {
  inPlaceParams,
  isSameScreen
} from '@orca-upstream-host-stack-route-match'
import {
  HOST_SESSION_ROUTE,
  type HostStackNavigationRoute,
  type HostStackRouteTarget
} from '@orca-upstream-host-stack-navigation'

describe('Upstream v0.0.83 compatibility: expo-web-browser & keyboard drag shims', () => {
  it('safely stubs expo-web-browser auth and browser methods on HarmonyOS', async () => {
    expect(await openAuthSessionAsync('https://orca.example/sign-in', 'orca://callback')).toEqual({
      type: 'cancel'
    })
    expect(await openBrowserAsync('https://orca.example/docs')).toEqual({ type: 'cancel' })
    expect(await dismissBrowser()).toEqual({ type: 'dismiss' })
    expect(() => dismissAuthSession()).not.toThrow()
    expect(maybeCompleteAuthSession().type).toBe('failed')
  })

  it('exports setInteractiveKeyboardDragActive as a safe callable no-op', () => {
    expect(() => setInteractiveKeyboardDragActive(true)).not.toThrow()
    expect(() => setInteractiveKeyboardDragActive(false)).not.toThrow()
  })
})

describe('Upstream v0.0.83 compatibility: back claim placement & SSH group route matching', () => {
  afterEach(() => {
    __resetBackClaimsForTests()
  })

  it('accepts top and default-pop back claim placements', () => {
    const offDefault = registerHarmonyBackHandler(() => true, 'default-pop')
    const offTop = registerHarmonyBackHandler(() => true, 'top')
    expect(__getActiveBackClaimCountForTests()).toBe(2)
    offTop()
    offDefault()
    expect(__getActiveBackClaimCountForTests()).toBe(0)
  })

  it('treats SSH workspace group rooms as matching the paired desktop room and clears threadId', () => {
    const focused: HostStackNavigationRoute = {
      key: 'session-1',
      name: HOST_SESSION_ROUTE,
      params: {
        hostId: 'host-1',
        worktreeId: 'wt-1',
        executionHost: 'ssh:devbox'
      }
    }
    const target: HostStackRouteTarget = {
      name: HOST_SESSION_ROUTE,
      params: {
        hostId: 'host-1',
        worktreeId: 'wt-1',
        groupId: 'grp-1',
        executionHost: ''
      }
    }

    expect(isSameScreen(focused, target)).toBe(true)
    expect(inPlaceParams(focused, target)).toEqual({
      threadId: '',
      hostId: 'host-1',
      worktreeId: 'wt-1',
      groupId: 'grp-1',
      executionHost: ''
    })
  })
})
