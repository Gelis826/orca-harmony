import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import {
  __resetHarmonyBridgeForTests,
  ensureHarmonyBridgeReceivers,
  getHarmonyInitialState,
  invokeHarmonyAsync,
  isRunningInHarmonyOS,
  subscribeHarmonyEvent
} from '../bridge/harmony-bridge-client'
import type { NativeOrcaHarmonyBridge } from '../bridge/harmony-bridge-protocol'

function installMockWindow(bridge?: Partial<NativeOrcaHarmonyBridge>): Window {
  const mockWin = {} as unknown as Window
  if (bridge) {
    mockWin.OrcaHarmonyBridge = {
      isHarmonyOS: () => true,
      getBridgeVersion: () => '1.0.0',
      getInitialStateJson: () =>
        JSON.stringify({
          bridgeVersion: '1.0.0',
          appVersion: '0.0.81',
          buildNumber: '45',
          deviceModel: 'HUAWEI Mate 70 Pro',
          osVersion: '5.0.0',
          colorScheme: 'dark',
          safeAreaInsets: { top: 44, right: 0, bottom: 28, left: 0 },
          keyboardHeight: 0,
          locales: [{ languageTag: 'zh-Hans-CN', languageCode: 'zh', regionCode: 'CN' }],
          initialDeepLink: 'orca://pair?code=TEST123',
          networkState: {
            isConnected: true,
            isInternetReachable: true,
            type: 'WIFI',
            ipAddress: '192.168.1.50'
          },
          filesDir: 'file:///data/storage/el2/base/haps/entry/files',
          cacheDir: 'file:///data/storage/el2/base/haps/entry/cache'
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
      setBackClaimActive: () => {},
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
      invokeAsync: () => {},
      ...bridge
    }
  }
  ;(globalThis as unknown as { window?: Window }).window = mockWin
  return mockWin
}

describe('OrcaHarmonyBridge Protocol & Client', () => {
  beforeEach(() => {
    __resetHarmonyBridgeForTests()
  })

  afterEach(() => {
    __resetHarmonyBridgeForTests()
    delete (globalThis as unknown as { window?: Window }).window
  })

  it('detects HarmonyOS bridge and parses initial state JSON accurately', () => {
    installMockWindow({})
    expect(isRunningInHarmonyOS()).toBe(true)
    const state = getHarmonyInitialState()
    expect(state.deviceModel).toBe('HUAWEI Mate 70 Pro')
    expect(state.safeAreaInsets).toEqual({ top: 44, right: 0, bottom: 28, left: 0 })
    expect(state.initialDeepLink).toBe('orca://pair?code=TEST123')
    expect(state.locales[0]?.languageTag).toBe('zh-Hans-CN')
  })

  it('falls back gracefully when running in desktop browser without OrcaHarmonyBridge', () => {
    installMockWindow(undefined)
    expect(isRunningInHarmonyOS()).toBe(false)
    const state = getHarmonyInitialState()
    expect(state.bridgeVersion).toBe('web-fallback')
    expect(state.safeAreaInsets).toEqual({ top: 0, right: 0, bottom: 0, left: 0 })
  })

  it('resolves and rejects invokeHarmonyAsync via window.__orcaHarmonyCallback', async () => {
    let lastCallId = ''
    let lastMethod = ''
    let lastParams = ''
    const win = installMockWindow({
      invokeAsync: (callId, method, paramsJson) => {
        lastCallId = callId
        lastMethod = method
        lastParams = paramsJson
      }
    })

    const promise = invokeHarmonyAsync('scan.qrCode', {})
    expect(lastMethod).toBe('scan.qrCode')
    expect(lastParams).toBe('{}')
    win.__orcaHarmonyCallback?.(
      lastCallId,
      true,
      JSON.stringify({ canceled: false, data: 'orca://pair?code=XYZ' })
    )
    await expect(promise).resolves.toEqual({ canceled: false, data: 'orca://pair?code=XYZ' })

    // Error callback rejection
    const failPromise = invokeHarmonyAsync('clipboard.readText', {})
    win.__orcaHarmonyCallback?.(
      lastCallId,
      false,
      JSON.stringify({ message: 'pasteboard denied' })
    )
    await expect(failPromise).rejects.toThrow('pasteboard denied')
  })

  it('rejects invokeHarmonyAsync on timeout', async () => {
    installMockWindow({ invokeAsync: () => {} })
    await expect(invokeHarmonyAsync('network.getState', {}, 25)).rejects.toThrow(/timeout/)
  })

  it('dispatches native-to-web events and updates cached safeArea/keyboard state', () => {
    const win = installMockWindow({})
    ensureHarmonyBridgeReceivers()
    const initial = getHarmonyInitialState()
    expect(initial.keyboardHeight).toBe(0)

    const onSafeArea = vi.fn()
    const onKeyboard = vi.fn()
    const onDeepLink = vi.fn()
    const unsub1 = subscribeHarmonyEvent('safeAreaChange', onSafeArea)
    const unsub2 = subscribeHarmonyEvent('keyboardHeightChange', onKeyboard)
    const unsub3 = subscribeHarmonyEvent('deepLink', onDeepLink)

    win.__orcaHarmonyEvent?.('safeAreaChange', JSON.stringify({ top: 52, right: 0, bottom: 34, left: 0 }))
    win.__orcaHarmonyEvent?.('keyboardHeightChange', JSON.stringify({ height: 312 }))
    win.__orcaHarmonyEvent?.('deepLink', JSON.stringify({ url: 'orca://pair?code=WARM' }))

    expect(onSafeArea).toHaveBeenCalledWith({ top: 52, right: 0, bottom: 34, left: 0 })
    expect(onKeyboard).toHaveBeenCalledWith({ height: 312 })
    expect(onDeepLink).toHaveBeenCalledWith({ url: 'orca://pair?code=WARM' })
    expect(getHarmonyInitialState().keyboardHeight).toBe(312)

    unsub1()
    unsub2()
    unsub3()
  })
})
