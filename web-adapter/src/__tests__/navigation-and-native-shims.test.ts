import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'

vi.mock('expo-router', () => ({
  useNavigation: vi.fn(),
  useNavigationContainerRef: vi.fn(),
  useRouter: vi.fn()
}))

import { __resetHarmonyBridgeForTests } from '../bridge/harmony-bridge-client'
import type { NativeOrcaHarmonyBridge } from '../bridge/harmony-bridge-protocol'
import {
  __getActiveBackClaimCountForTests,
  __resetBackClaimsForTests
} from '../shims/harmony-back-claim'
import {
  __resetPendingHostStackNavigationForTests,
  coordinateHarmonyHostStackNavigation
} from '../shims/harmony-open-host-stack-route'
import Linking from '../shims/harmony-linking'
import { clearInitialURL } from '../shims/expo-linking'
import Alert, {
  __dismissActiveAlertForTests,
  __getActiveAlertForTests,
  __getQueuedAlertCountForTests,
  __pressAlertButtonForTests,
  __resetAlertsForTests
} from '../shims/harmony-alert'
import {
  HOST_SESSION_ROUTE,
  type HostStackNavigationState,
  type HostStackRootNavigation,
  type HostStackRouter,
  type HostStackRouteTarget,
  type PendingHostStackNavigation
} from '@orca-upstream-host-stack-navigation'
import { STANDALONE_SESSION_PARAM } from '@orca-upstream-session-pane-intent'

function createMockNavigation(initialState: HostStackNavigationState) {
  let state = initialState
  const listeners = new Set<() => void>()
  const dispatched: unknown[] = []
  const pushed: unknown[] = []
  const replaced: unknown[] = []

  const navigation: HostStackRootNavigation = {
    addListener: (_event, listener) => {
      listeners.add(listener)
      return () => {
        listeners.delete(listener)
      }
    },
    dispatch: (action) => {
      dispatched.push(action)
    },
    getState: () => state
  }

  const router: HostStackRouter = {
    push: (route) => {
      pushed.push(route)
    },
    replace: (route) => {
      replaced.push(route)
    }
  }

  return {
    navigation,
    router,
    dispatched,
    pushed,
    replaced,
    setState: (next: HostStackNavigationState) => {
      state = next
      for (const listener of [...listeners]) {
        listener()
      }
    }
  }
}

function createHarmonyBridgeEnv(overrides?: { colorScheme?: 'light' | 'dark'; locale?: string }) {
  let backClaimActive = false
  let asyncHandler: (callId: string, method: string, paramsJson: string) => void = () => {}

  const bridge: NativeOrcaHarmonyBridge = {
    isHarmonyOS: () => true,
    getBridgeVersion: () => '1.0.0',
    getInitialStateJson: () =>
      JSON.stringify({
        bridgeVersion: '1.0.0',
        appVersion: '0.0.81.2',
        buildNumber: '8102',
        deviceModel: 'HUAWEI Mate 70',
        osVersion: '6.0.2',
        colorScheme: overrides?.colorScheme ?? 'dark',
        safeAreaInsets: { top: 40, right: 0, bottom: 24, left: 0 },
        keyboardHeight: 0,
        locales: [
          {
            languageTag: overrides?.locale ?? 'zh-Hans-CN',
            languageCode: (overrides?.locale ?? 'zh-Hans-CN').split('-')[0] ?? 'zh',
            regionCode: 'CN'
          }
        ],
        initialDeepLink: 'orca://pair?code=HM_PAIR_99',
        networkState: {
          isConnected: true,
          isInternetReachable: true,
          type: 'WIFI',
          ipAddress: '192.168.1.20'
        },
        filesDir: 'file:///harmony/files',
        cacheDir: 'file:///harmony/cache'
      }),
    kvGetSync: () => null,
    kvSetSync: () => true,
    kvRemoveSync: () => true,
    kvGetAllKeysJson: () => '[]',
    secureGetSync: () => null,
    secureSetSync: () => true,
    secureDeleteSync: () => true,
    isSecureStoreReady: () => true,
    hapticsTrigger: () => {},
    setKeepScreenOn: () => {},
    setBackClaimActive: (active) => {
      backClaimActive = active
    },
    setBottomTabBarJson: () => {},
    setAppColorScheme: () => {},
    hideSplashScreen: () => {},
    startWindowMoving: () => {},
    toggleWindowMaximize: () => {},
    setWindowDragRegionsJson: () => {},
    fileReadSync: () => null,
    fileWriteSync: () => true,
    fileStatJson: () => '{"exists":false,"isDirectory":false,"size":0,"modificationTime":null}',
    fileListJson: () => '[]',
    fileMkdirSync: () => true,
    fileDeleteSync: () => true,
    fileMoveSync: () => true,
    fileCopySync: () => true,
    invokeAsync: (callId, method, paramsJson) => asyncHandler(callId, method, paramsJson)
  }

  const win = { OrcaHarmonyBridge: bridge } as unknown as Window
  ;(globalThis as unknown as { window?: Window }).window = win

  return {
    win,
    getBackClaimActive: () => backClaimActive,
    setAsyncHandler: (fn: typeof asyncHandler) => {
      asyncHandler = fn
    }
  }
}

describe('P0: HarmonyOS standalone host-stack navigation shim', () => {
  beforeEach(() => {
    __resetPendingHostStackNavigationForTests()
  })

  it('pushes standalone sessions directly from Home without landing on /h/[hostId]?open=...', () => {
    const homeState: HostStackNavigationState = {
      key: 'root-stack',
      index: 0,
      routes: [{ key: 'home-1', name: 'index' }]
    }
    const mock = createMockNavigation(homeState)
    const target: HostStackRouteTarget = {
      name: HOST_SESSION_ROUTE,
      params: {
        hostId: 'host-1',
        worktreeId: 'wt-42',
        name: 'orca-harmony',
        paneKey: 'chat:sess-1',
        openIntent: '1',
        [STANDALONE_SESSION_PARAM]: '1'
      }
    }

    const pending = coordinateHarmonyHostStackNavigation(
      null,
      mock.navigation,
      mock.router,
      'host-1',
      target
    )

    expect(pending.controller.isActive()).toBe(false)
    expect(mock.dispatched).toEqual([])
    expect(mock.pushed).toEqual([
      {
        pathname: `/h/${HOST_SESSION_ROUTE}`,
        params: target.params
      }
    ])
  })

  it('dispatches PUSH on HostStack when opening a session from HostScreen ([hostId]/index), never SET_PARAMS open', () => {
    const hostIndexState: HostStackNavigationState = {
      key: 'root-stack',
      index: 1,
      routes: [
        { key: 'home-1', name: 'index' },
        {
          key: 'h-1',
          name: 'h',
          state: {
            key: 'host-stack-1',
            index: 0,
            routes: [{ key: 'host-idx-1', name: '[hostId]/index', params: { hostId: 'host-1' } }]
          }
        }
      ]
    }
    const mock = createMockNavigation(hostIndexState)
    const target: HostStackRouteTarget = {
      name: HOST_SESSION_ROUTE,
      params: {
        hostId: 'host-1',
        worktreeId: 'bot-home-9',
        name: 'HelperBot',
        openIntent: '1'
      }
    }

    coordinateHarmonyHostStackNavigation(null, mock.navigation, mock.router, 'host-1', target)

    expect(mock.pushed).toEqual([])
    expect(mock.dispatched).toEqual([
      {
        type: 'PUSH',
        target: 'host-stack-1',
        payload: target
      }
    ])
  })

  it('dispatches SET_PARAMS in place when tapping the already-focused session to switch paneKey', () => {
    const focusedSessionState: HostStackNavigationState = {
      key: 'root-stack',
      index: 1,
      routes: [
        { key: 'home-1', name: 'index' },
        {
          key: 'h-1',
          name: 'h',
          state: {
            key: 'host-stack-1',
            index: 0,
            routes: [
              {
                key: 'sess-route-1',
                name: HOST_SESSION_ROUTE,
                params: { hostId: 'host-1', worktreeId: 'wt-42' }
              }
            ]
          }
        }
      ]
    }
    const mock = createMockNavigation(focusedSessionState)
    const target: HostStackRouteTarget = {
      name: HOST_SESSION_ROUTE,
      params: {
        hostId: 'host-1',
        worktreeId: 'wt-42',
        paneKey: 'chat:new-pane',
        paneIntent: 'intent-2'
      }
    }

    coordinateHarmonyHostStackNavigation(null, mock.navigation, mock.router, 'host-1', target)

    expect(mock.pushed).toEqual([])
    expect(mock.dispatched).toEqual([
      {
        type: 'SET_PARAMS',
        target: 'host-stack-1',
        source: 'sess-route-1',
        payload: {
          params: {
            botItem: '',
            ...target.params
          }
        }
      }
    ])
  })

  it('pushes another session onto HostStack when already inside a different session on the same host', () => {
    const otherSessionState: HostStackNavigationState = {
      key: 'root-stack',
      index: 1,
      routes: [
        { key: 'home-1', name: 'index' },
        {
          key: 'h-1',
          name: 'h',
          state: {
            key: 'host-stack-1',
            index: 0,
            routes: [
              {
                key: 'sess-route-1',
                name: HOST_SESSION_ROUTE,
                params: { hostId: 'host-1', worktreeId: 'wt-1' }
              }
            ]
          }
        }
      ]
    }
    const mock = createMockNavigation(otherSessionState)
    const target: HostStackRouteTarget = {
      name: HOST_SESSION_ROUTE,
      params: { hostId: 'host-1', worktreeId: 'wt-2', name: 'Worker 2' }
    }

    coordinateHarmonyHostStackNavigation(null, mock.navigation, mock.router, 'host-1', target)

    expect(mock.pushed).toEqual([])
    expect(mock.dispatched).toEqual([
      {
        type: 'PUSH',
        target: 'host-stack-1',
        payload: target
      }
    ])
  })

  it('opens notification sessions from Home with standalone REPLACE (v0.0.89 overItsOpener) and PUSH when keepPlacement is true', () => {
    const homeState: HostStackNavigationState = {
      key: 'root-stack',
      index: 0,
      routes: [{ key: 'home-1', name: 'index' }]
    }
    const target: HostStackRouteTarget = {
      name: HOST_SESSION_ROUTE,
      params: {
        hostId: 'host-1',
        worktreeId: 'wt-99',
        paneKey: 'chat:notif-1',
        openIntent: '1'
      }
    }

    // Default keepPlacement=false: overItsOpener marks standalone=1 and replaces the host list
    const mockDefault = createMockNavigation(homeState)
    const pendingDefault = coordinateHarmonyHostStackNavigation(
      null,
      mockDefault.navigation,
      mockDefault.router,
      'host-1',
      target
    )
    expect(mockDefault.pushed).toEqual(['/h/host-1'])
    expect(pendingDefault.controller.isActive()).toBe(true)
    mockDefault.setState({
      key: 'root-stack',
      index: 1,
      routes: [
        { key: 'home-1', name: 'index' },
        {
          key: 'h-1',
          name: 'h',
          state: {
            key: 'host-stack-9',
            index: 0,
            routes: [{ key: 'idx-9', name: '[hostId]/index', params: { hostId: 'host-1' } }]
          }
        }
      ]
    })
    expect(pendingDefault.controller.isActive()).toBe(false)
    expect(mockDefault.dispatched).toEqual([
      {
        type: 'REPLACE',
        target: 'host-stack-9',
        source: 'idx-9',
        payload: {
          ...target,
          params: { ...target.params, [STANDALONE_SESSION_PARAM]: '1' }
        }
      }
    ])

    // Relaunch with keepPlacement=true: PUSH over /h/[hostId] without standalone or ?open param
    const mock = createMockNavigation(homeState)
    const pending = coordinateHarmonyHostStackNavigation(
      null,
      mock.navigation,
      mock.router,
      'host-1',
      target,
      true
    )

    expect(mock.pushed).toEqual(['/h/host-1'])
    expect(pending.controller.isActive()).toBe(true)

    mock.setState({
      key: 'root-stack',
      index: 1,
      routes: [
        { key: 'home-1', name: 'index' },
        {
          key: 'h-1',
          name: 'h',
          state: {
            key: 'host-stack-9',
            index: 0,
            routes: [{ key: 'idx-9', name: '[hostId]/index', params: { hostId: 'host-1' } }]
          }
        }
      ]
    })

    expect(pending.controller.isActive()).toBe(false)
    expect(mock.dispatched).toEqual([
      {
        type: 'PUSH',
        target: 'host-stack-9',
        payload: target
      }
    ])
  })

  it('cancels an active pending transition when a cross-host standalone session push occurs', () => {
    const cancel = vi.fn()
    const previous: PendingHostStackNavigation = {
      hostId: 'host-a',
      controller: {
        cancel,
        isActive: () => true,
        retarget: vi.fn()
      }
    }
    const hostAState: HostStackNavigationState = {
      key: 'root-stack',
      index: 1,
      routes: [
        { key: 'home-1', name: 'index' },
        {
          key: 'h-a',
          name: 'h',
          state: {
            key: 'stack-a',
            index: 0,
            routes: [{ key: 'idx-a', name: '[hostId]/index', params: { hostId: 'host-a' } }]
          }
        }
      ]
    }
    const mock = createMockNavigation(hostAState)
    const target: HostStackRouteTarget = {
      name: HOST_SESSION_ROUTE,
      params: {
        hostId: 'host-b',
        worktreeId: 'wt-b1',
        [STANDALONE_SESSION_PARAM]: '1'
      }
    }

    coordinateHarmonyHostStackNavigation(previous, mock.navigation, mock.router, 'host-b', target)

    expect(cancel).toHaveBeenCalledTimes(1)
    expect(mock.pushed).toEqual([
      {
        pathname: `/h/${HOST_SESSION_ROUTE}`,
        params: target.params
      }
    ])
  })
})

describe('P1-1: HarmonyOS react-native Linking shim', () => {
  beforeEach(() => {
    __resetHarmonyBridgeForTests()
    clearInitialURL()
  })

  afterEach(() => {
    __resetHarmonyBridgeForTests()
    delete (globalThis as unknown as { window?: Window }).window
  })

  it('routes openURL, openSettings, getInitialURL, and deepLink listeners through HarmonyOS bridge', async () => {
    const env = createHarmonyBridgeEnv()
    const calls: Array<{ method: string; params: Record<string, unknown> }> = []
    env.setAsyncHandler((callId, method, paramsJson) => {
      const params = JSON.parse(paramsJson) as Record<string, unknown>
      calls.push({ method, params })
      if (method === 'system.openExternalUrl') {
        env.win.__orcaHarmonyCallback?.(callId, true, JSON.stringify({ opened: true }))
      } else if (method === 'system.openAppSettings') {
        env.win.__orcaHarmonyCallback?.(callId, true, JSON.stringify({ opened: true }))
      } else {
        env.win.__orcaHarmonyCallback?.(callId, true, JSON.stringify({ ok: true }))
      }
    })

    expect(await Linking.canOpenURL('https://orca.dev')).toBe(true)
    expect(await Linking.canOpenURL('mailto:test@example.com')).toBe(true)
    expect(await Linking.canOpenURL('orca://pair?code=ABC')).toBe(true)
    expect(await Linking.canOpenURL('javascript:alert(1)')).toBe(false)
    expect(await Linking.canOpenURL('file:///etc/passwd')).toBe(false)
    await expect(Linking.openURL('javascript:alert(1)')).rejects.toThrow()
    await expect(Linking.openURL('file:///etc/passwd')).rejects.toThrow()
    expect(await Linking.openURL('https://orca.dev/docs')).toBe(true)
    await Linking.openSettings()

    expect(calls).toEqual([
      { method: 'system.openExternalUrl', params: { url: 'https://orca.dev/docs' } },
      { method: 'system.openAppSettings', params: {} }
    ])

    // Initial deep link
    __resetHarmonyBridgeForTests()
    const env2 = createHarmonyBridgeEnv()
    const received: string[] = []
    const listener = (event: { url: string }) => received.push(event.url)
    const sub = Linking.addEventListener('url', listener)
    env2.win.__orcaHarmonyEvent?.('deepLink', JSON.stringify({ url: 'orca://pair?code=LIVE1' }))
    expect(received).toEqual(['orca://pair?code=LIVE1'])

    Linking.removeEventListener('url', listener)
    env2.win.__orcaHarmonyEvent?.('deepLink', JSON.stringify({ url: 'orca://pair?code=LIVE2' }))
    expect(received).toEqual(['orca://pair?code=LIVE1'])
    sub.remove()
  })
})

describe('P1-2: HarmonyOS react-native Alert shim', () => {
  beforeEach(() => {
    __resetHarmonyBridgeForTests()
    __resetBackClaimsForTests()
    __resetAlertsForTests()
  })

  afterEach(() => {
    __resetAlertsForTests()
    __resetBackClaimsForTests()
    __resetHarmonyBridgeForTests()
    delete (globalThis as unknown as { window?: Window }).window
    delete (globalThis as unknown as { document?: Document }).document
  })

  it('shows title-only alerts with localized default button and registers HarmonyOS back claim', () => {
    const env = createHarmonyBridgeEnv({ locale: 'zh-Hans-CN' })

    Alert.alert('电脑已离线')
    const active = __getActiveAlertForTests()
    expect(active).not.toBeNull()
    expect(active?.title).toBe('电脑已离线')
    expect(active?.message).toBeUndefined()
    expect(active?.buttons).toHaveLength(1)
    expect(active?.buttons[0]?.text).toBe('确定')
    expect(active?.cancelable).toBe(true)
    expect(env.getBackClaimActive()).toBe(true)
    expect(__getActiveBackClaimCountForTests()).toBe(1)

    __pressAlertButtonForTests(0)
    expect(__getActiveAlertForTests()).toBeNull()
    expect(env.getBackClaimActive()).toBe(false)
    expect(__getActiveBackClaimCountForTests()).toBe(0)
  })

  it('invokes multi-button onPress callbacks after dismissing current alert', () => {
    createHarmonyBridgeEnv({ locale: 'en-US' })
    const log: string[] = []

    Alert.alert('Update required', 'Opening this link needs a newer version.', [
      { text: 'Cancel', style: 'cancel', onPress: () => log.push('cancel') },
      {
        text: 'Update',
        style: 'default',
        onPress: () => {
          // Current alert must already be cleared before callback runs
          log.push(`update:active=${String(__getActiveAlertForTests() !== null)}`)
          Alert.alert('Nested follow-up')
        }
      }
    ])

    expect(__getActiveAlertForTests()?.buttons.map((b) => b.text)).toEqual(['Cancel', 'Update'])
    __pressAlertButtonForTests(1)

    expect(log).toEqual(['update:active=false'])
    expect(__getActiveAlertForTests()?.title).toBe('Nested follow-up')
    expect(__getActiveAlertForTests()?.buttons[0]?.text).toBe('OK')
  })

  it('honors cancelable and onDismiss on HarmonyOS hardware Back press', () => {
    const env = createHarmonyBridgeEnv({ locale: 'en-US' })
    const onDismiss = vi.fn()

    // Non-cancelable alert consumes hardware Back without dismissing
    Alert.alert(
      'Required action',
      'Pick one',
      [{ text: 'Continue' }, { text: 'Destructive', style: 'destructive' }],
      { cancelable: false, onDismiss }
    )
    env.win.__orcaHarmonyEvent?.('backPress', '{}')
    expect(__getActiveAlertForTests()?.title).toBe('Required action')
    expect(onDismiss).not.toHaveBeenCalled()

    // Dismiss via button, then test cancelable alert via Back press
    __pressAlertButtonForTests(0)
    expect(__getActiveAlertForTests()).toBeNull()

    Alert.alert('Offline', 'Reconnect your computer.', undefined, { cancelable: true, onDismiss })
    env.win.__orcaHarmonyEvent?.('backPress', '{}')
    expect(__getActiveAlertForTests()).toBeNull()
    expect(onDismiss).toHaveBeenCalledTimes(1)
  })

  it('processes consecutive Alert.alert calls in FIFO order without dropping dialogs', () => {
    const env = createHarmonyBridgeEnv({ locale: 'en-US' })
    const order: string[] = []

    Alert.alert('First', 'One', [{ text: 'OK', onPress: () => order.push('1') }])
    Alert.alert('Second', 'Two', [{ text: 'OK', onPress: () => order.push('2') }])
    Alert.alert('Third', 'Three', [{ text: 'OK', onPress: () => order.push('3') }])

    expect(__getActiveAlertForTests()?.title).toBe('First')
    expect(__getQueuedAlertCountForTests()).toBe(2)

    __pressAlertButtonForTests(0)
    expect(__getActiveAlertForTests()?.title).toBe('Second')
    expect(__getQueuedAlertCountForTests()).toBe(1)

    __dismissActiveAlertForTests()
    expect(__getActiveAlertForTests()?.title).toBe('Third')
    expect(__getQueuedAlertCountForTests()).toBe(0)

    __pressAlertButtonForTests(0)
    expect(__getActiveAlertForTests()).toBeNull()
    expect(env.getBackClaimActive()).toBe(false)
    expect(order).toEqual(['1', '3'])
  })

  it('mounts an accessible role=dialog aria-modal=true DOM overlay and handles button click', () => {
    createHarmonyBridgeEnv({ colorScheme: 'light', locale: 'en-US' })

    class FakeElement {
      tagName: string
      attrs = new Map<string, string>()
      style: Record<string, string> = {}
      children: FakeElement[] = []
      parent: FakeElement | null = null
      listeners = new Map<string, Array<(e: unknown) => void>>()
      textContent: string | null = null
      type = ''
      lang = 'en-US'
      constructor(tagName: string) {
        this.tagName = tagName
      }
      setAttribute(k: string, v: string) {
        this.attrs.set(k, v)
      }
      getAttribute(k: string) {
        return this.attrs.get(k) ?? null
      }
      appendChild(child: FakeElement) {
        child.parent = this
        this.children.push(child)
        return child
      }
      remove() {
        if (this.parent) {
          this.parent.children = this.parent.children.filter((c) => c !== this)
          this.parent = null
        }
      }
      addEventListener(event: string, fn: (e: unknown) => void) {
        const list = this.listeners.get(event) ?? []
        list.push(fn)
        this.listeners.set(event, list)
      }
      click() {
        for (const fn of this.listeners.get('click') ?? []) {
          fn({ target: this, stopPropagation: () => {} })
        }
      }
    }

    const body = new FakeElement('body')
    const docEl = new FakeElement('html')
    docEl.style.colorScheme = 'light'
    ;(globalThis as unknown as { document?: unknown }).document = {
      documentElement: docEl,
      body,
      createElement: (tag: string) => new FakeElement(tag)
    }

    const onConfirm = vi.fn()
    Alert.alert('Confirm delete', 'Remove computer?', [
      { text: 'Cancel', style: 'cancel' },
      { text: 'Remove', style: 'destructive', onPress: onConfirm }
    ])

    expect(body.children).toHaveLength(1)
    const dialog = body.children[0]!
    expect(dialog.getAttribute('role')).toBe('dialog')
    expect(dialog.getAttribute('aria-modal')).toBe('true')
    const card = dialog.children[0]!
    const actions = card.children[1]!
    expect(actions.children).toHaveLength(2)
    expect(actions.children[0]!.textContent).toBe('Cancel')
    expect(actions.children[1]!.textContent).toBe('Remove')
    expect(actions.children[1]!.style.color).toBe('#dc2626')

    actions.children[1]!.click()
    expect(onConfirm).toHaveBeenCalledTimes(1)
    expect(body.children).toHaveLength(0)
  })
})
