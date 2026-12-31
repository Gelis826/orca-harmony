import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'

vi.mock('expo-router', () => ({
  useNavigation: vi.fn(),
  useNavigationContainerRef: vi.fn(),
  useRouter: vi.fn()
}))

import {
  decodeHomeTabOrder,
  HOME_BAR_SLOTS,
  HOME_DESTINATIONS
} from '../../../orca-upstream/mobile/src/home/tabs/home-tab-order'
import { acceptsWorkspacePeerRoute } from '../../../orca-upstream/mobile/src/mobile-web-shell/bridge/page-lifecycle/workspace-peer-route-support'
import {
  HOST_SESSION_ROUTE,
  type HostStackRouteTarget
} from '@orca-upstream-host-stack-navigation'
import { resolveHomeTabBarRenderMode } from '../shims/harmony-home-overlay-inset'
import { applyWorkspacePeerDestination } from '../shims/harmony-open-host-stack-route'
import { RouteBackActiveContext, RouteShownContext } from '../shims/harmony-route-shown'
import { OrcaCrashCapture } from '../shims/harmony-native-module-stubs'
import {
  __resetMemFsForTests,
  File,
  Paths
} from '../shims/expo-file-system'
import {
  hasBlockingStartAncestor,
  type ScrollableElementLike
} from '../shims/harmony-refresh-control'
import { __resetHarmonyBridgeForTests } from '../bridge/harmony-bridge-client'

describe('Upstream v0.0.82 compatibility: Home tabs & ImmersiveTabBar mapping', () => {
  it('places Workspaces in slot 4 and moves Activity/Usage into More by default (v0.0.89)', () => {
    const visibleTabs = ['feed', ...HOME_DESTINATIONS.slice(0, HOME_BAR_SLOTS)]
    const moreTabs = HOME_DESTINATIONS.slice(HOME_BAR_SLOTS)

    expect(HOME_BAR_SLOTS).toBe(3)
    expect(visibleTabs).toEqual(['feed', 'bots', 'agents', 'workspaces'])
    expect(moreTabs).toEqual(['activity', 'usage', 'automations', 'tasks', 'artifacts'])
  })

  it('decodes saved tab order safely and places Workspaces first under More for legacy orders (v0.0.89)', () => {
    expect(decodeHomeTabOrder(null)).toEqual(HOME_DESTINATIONS)
    expect(decodeHomeTabOrder('{invalid')).toEqual(HOME_DESTINATIONS)
    expect(decodeHomeTabOrder(JSON.stringify(['bots', 'agents', 'usage']))).toEqual([
      'bots',
      'agents',
      'usage',
      'workspaces',
      'activity',
      'automations',
      'tasks',
      'artifacts'
    ])
    expect(decodeHomeTabOrder(JSON.stringify(['activity', 'legacy-tab', 'bots', 'bots']))).toEqual([
      'activity',
      'bots',
      'agents',
      'workspaces',
      'usage',
      'automations',
      'tasks',
      'artifacts'
    ])
  })

  it('never leaks the raw Web tab bar inside HomeMoreSheet PreviewTabBar on HarmonyOS', () => {
    expect(
      resolveHomeTabBarRenderMode({
        hasNativeBridge: true,
        isHostBar: true,
        insideModal: false
      })
    ).toBe('native-host')
    expect(
      resolveHomeTabBarRenderMode({
        hasNativeBridge: true,
        isHostBar: false,
        insideModal: true
      })
    ).toBe('harmony-modal-spacer')
    expect(
      resolveHomeTabBarRenderMode({
        hasNativeBridge: true,
        isHostBar: true,
        insideModal: true
      })
    ).toBe('harmony-modal-spacer')
    expect(
      resolveHomeTabBarRenderMode({
        hasNativeBridge: false,
        isHostBar: true,
        insideModal: false
      })
    ).toBe('web-fallback')
  })
})

describe('Upstream v0.0.82 compatibility: route-shown & workspace peer routing', () => {
  it('exports RouteBackActiveContext alongside RouteShownContext', () => {
    expect(RouteShownContext).toBeDefined()
    expect(RouteBackActiveContext).toBeDefined()
  })

  it('propagates expectedPeerFingerprint only for matching hostId and executionHost', () => {
    const baseTarget: HostStackRouteTarget = {
      name: HOST_SESSION_ROUTE,
      params: {
        hostId: 'host-1',
        worktreeId: 'wt-1',
        executionHost: 'ssh:devbox'
      }
    }

    const propagated = applyWorkspacePeerDestination('host-1', baseTarget, {
      hostId: 'host-1',
      executionHost: 'ssh:devbox',
      expectedPeerFingerprint: 'fp-abc123'
    })
    expect(propagated.params.expectedPeerFingerprint).toBe('fp-abc123')
    expect(acceptsWorkspacePeerRoute(propagated.params, true)).toBe(true)
    expect(acceptsWorkspacePeerRoute(propagated.params, false)).toBe(false)

    // Preserves an explicit fingerprint on the destination target
    const explicitTarget: HostStackRouteTarget = {
      ...baseTarget,
      params: { ...baseTarget.params, expectedPeerFingerprint: 'fp-override' }
    }
    expect(
      applyWorkspacePeerDestination('host-1', explicitTarget, {
        hostId: 'host-1',
        executionHost: 'ssh:devbox',
        expectedPeerFingerprint: 'fp-abc123'
      }).params.expectedPeerFingerprint
    ).toBe('fp-override')

    // Does not leak across different hosts or execution hosts
    expect(
      applyWorkspacePeerDestination('host-2', baseTarget, {
        hostId: 'host-1',
        executionHost: 'ssh:devbox',
        expectedPeerFingerprint: 'fp-abc123'
      }).params.expectedPeerFingerprint
    ).toBeUndefined()
    expect(
      applyWorkspacePeerDestination('host-1', baseTarget, {
        hostId: 'host-1',
        executionHost: 'ssh:other',
        expectedPeerFingerprint: 'fp-abc123'
      }).params.expectedPeerFingerprint
    ).toBeUndefined()
  })
})

describe('Upstream v0.0.82 compatibility: crash reporting & horizontal bot strip', () => {
  beforeEach(() => {
    __resetHarmonyBridgeForTests()
    __resetMemFsForTests()
  })

  afterEach(() => {
    __resetMemFsForTests()
    __resetHarmonyBridgeForTests()
  })

  it('keeps OrcaCrashCapture safely null and supports dual-file cache crash report storage', () => {
    expect(OrcaCrashCapture).toBeNull()

    const reportFile = new File(Paths.cache, 'crash-reports.json')
    const copyFile = new File(Paths.cache, 'crash-reports.copy.json')
    const payload = '1\n{"reports":[{"id":"r1","reason":"fatal-js-error"}]}'

    reportFile.create({ intermediates: true, overwrite: true })
    reportFile.writeSync(payload)
    copyFile.create({ intermediates: true, overwrite: true })
    copyFile.writeSync(payload)

    expect(reportFile.exists).toBe(true)
    expect(reportFile.textSync()).toBe(payload)
    expect(copyFile.textSync()).toBe(payload)
  })

  it('blocks vertical pull-to-refresh when touching inside the horizontal bot strip', () => {
    const wrapper: ScrollableElementLike = {
      scrollTop: 0,
      scrollHeight: 800,
      clientHeight: 800,
      parentElement: null,
      firstElementChild: null
    }
    const stripScroller: ScrollableElementLike = {
      scrollTop: 0,
      scrollHeight: 92,
      clientHeight: 92,
      scrollWidth: 640,
      clientWidth: 360,
      style: { overflowX: 'auto' },
      parentElement: wrapper,
      firstElementChild: null
    }
    const botTile: ScrollableElementLike = {
      scrollTop: 0,
      scrollHeight: 84,
      clientHeight: 84,
      parentElement: stripScroller,
      firstElementChild: null
    }

    expect(hasBlockingStartAncestor(wrapper, botTile)).toBe(true)
  })
})
