import { afterEach, describe, expect, it, vi } from 'vitest'
import {
  __resetHarmonyBridgeForTests,
  emitHarmonyEvent,
  getHarmonyInitialState
} from '../bridge/harmony-bridge-client'
import type { NativeOrcaHarmonyBridge } from '../bridge/harmony-bridge-protocol'
import {
  __resetHarmonyWindowDecorForTests,
  computeTitleButtonRightClearance,
  getCurrentTitleButtonRect,
  startHarmonyWindowDecorDragBridge
} from '../shims/harmony-window-decor'

function installMockBridge(overrides: Partial<NativeOrcaHarmonyBridge> = {}): NativeOrcaHarmonyBridge {
  const bridge = {
    isHarmonyOS: () => true,
    getBridgeVersion: () => '1.0.0',
    getInitialStateJson: () =>
      JSON.stringify({
        bridgeVersion: '1.0.0',
        appVersion: '0.0.87.1',
        buildNumber: '8701',
        deviceModel: 'MateBook Pro',
        osVersion: 'HarmonyOS 7.0.0',
        colorScheme: 'light',
        safeAreaInsets: { top: 0, right: 0, bottom: 0, left: 0 },
        keyboardHeight: 0,
        locales: [],
        initialDeepLink: null,
        networkState: { isConnected: true, isInternetReachable: true, type: 'WIFI' },
        filesDir: 'file:///files',
        cacheDir: 'file:///cache',
        titleButtonRect: { right: 14, top: 10, width: 104, height: 28, decorHidden: true }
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
    startWindowMoving: vi.fn(),
    toggleWindowMaximize: vi.fn(),
    fileReadSync: () => null,
    fileWriteSync: () => true,
    fileStatJson: () => '{"exists":false,"isDirectory":false,"size":0,"modificationTime":null}',
    fileListJson: () => '[]',
    fileMkdirSync: () => true,
    fileDeleteSync: () => true,
    fileMoveSync: () => true,
    fileCopySync: () => true,
    invokeAsync: () => {},
    ...overrides
  } as NativeOrcaHarmonyBridge
  ;(globalThis as unknown as { window?: Record<string, unknown> }).window = {
    ...(globalThis as unknown as { window?: Record<string, unknown> }).window,
    OrcaHarmonyBridge: bridge,
    innerWidth: 1280,
    innerHeight: 800,
    addEventListener: vi.fn(),
    removeEventListener: vi.fn()
  }
  return bridge
}

describe('HarmonyOS PC freeform window decor (Plan A)', () => {
  afterEach(() => {
    __resetHarmonyWindowDecorForTests()
    __resetHarmonyBridgeForTests()
    delete (globalThis as unknown as { window?: unknown }).window
  })

  it('computes zero clearance when decor is visible or width is zero', () => {
    expect(
      computeTitleButtonRightClearance({ right: 14, top: 10, width: 104, height: 28, decorHidden: false })
    ).toBe(0)
    expect(
      computeTitleButtonRightClearance({ right: 14, top: 10, width: 0, height: 28, decorHidden: true })
    ).toBe(0)
  })

  it('computes exact right clearance including right margin and breathing gap', () => {
    expect(
      computeTitleButtonRightClearance({ right: 14, top: 10, width: 104, height: 28, decorHidden: true })
    ).toBe(126)
  })

  it('hydrates initial titleButtonRect from native bridge and updates on titleButtonRectChange', () => {
    installMockBridge()
    const init = getHarmonyInitialState()
    expect(init.titleButtonRect).toEqual({
      right: 14,
      top: 10,
      width: 104,
      height: 28,
      decorHidden: true
    })
    expect(getCurrentTitleButtonRect().width).toBe(104)

    emitHarmonyEvent('titleButtonRectChange', {
      right: 20,
      top: 12,
      width: 112,
      height: 28,
      decorHidden: true
    })
    expect(getCurrentTitleButtonRect()).toEqual({
      right: 20,
      top: 12,
      width: 112,
      height: 28,
      decorHidden: true
    })
    expect(computeTitleButtonRightClearance(getCurrentTitleButtonRect())).toBe(140)
  })

  it('returns safe cleanup when document is absent in node environment', () => {
    installMockBridge()
    const stop = startHarmonyWindowDecorDragBridge()
    expect(typeof stop).toBe('function')
    stop()
  })
})
