import { afterEach, describe, expect, it, vi } from 'vitest'
import {
  __resetHarmonyBridgeForTests,
  emitHarmonyEvent,
  getHarmonyInitialState
} from '../bridge/harmony-bridge-client'
import type { NativeOrcaHarmonyBridge } from '../bridge/harmony-bridge-protocol'
import {
  __resetHarmonyWindowDecorForTests,
  computeElementTopRightClearance,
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
    setWindowDragRegionsJson: vi.fn(),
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

  it('computes accurate top-right decor clearance across phone, freeform, centered, and split layouts', () => {
    const tabletDecor = { right: 14, top: 10, width: 104, height: 28, decorHidden: true } // full = 126
    const phoneDecor = { right: 0, top: 0, width: 0, height: 0, decorHidden: false }

    // 1. Phone portrait (no window decor buttons) -> always 0 clearance
    expect(
      computeElementTopRightClearance({ top: 0, right: 390, width: 390, height: 54 }, 390, phoneDecor, 16)
    ).toBe(0)

    // 2. Fullscreen 2-pane split: left sidebar NavBar (340vp wide in 1520vp window) -> 0 clearance
    expect(
      computeElementTopRightClearance({ top: 0, right: 340, width: 340, height: 54 }, 1520, tabletDecor, 16)
    ).toBe(0)

    // 3. Fullscreen 2-pane split during push transition (`translate3d(100%, 0, 0)`) -> never false-positive!
    expect(
      computeElementTopRightClearance({ top: 0, right: 1860, width: 340, height: 54 }, 1520, tabletDecor, 16)
    ).toBe(0)

    // 4. Fullscreen 2-pane split: right detail pane NavBar (touches window right edge, BAR_INSET=16) -> 126 - 16 = 110
    expect(
      computeElementTopRightClearance({ top: 0, right: 1520, width: 1180, height: 54 }, 1520, tabletDecor, 16)
    ).toBe(110)

    // 5. Fullscreen single-column centered Threads tab (720vp col in 1520vp window, outer right = 400 + 16) -> 0 clearance
    expect(
      computeElementTopRightClearance({ top: 9, right: 1104, width: 44, height: 44 }, 1520, tabletDecor)
    ).toBe(0)

    // 6. Freeform medium window centered Threads tab (720vp col in 1136vp window, outer right = 208 + 16) -> 0 clearance
    expect(
      computeElementTopRightClearance({ top: 9, right: 912, width: 44, height: 44 }, 1136, tabletDecor)
    ).toBe(0)

    // 7. Narrow freeform window centered Threads tab (720vp col in 800vp window, outer right = 40 + 16 = 56) -> 126 - 56 = 70
    expect(
      computeElementTopRightClearance({ top: 9, right: 744, width: 44, height: 44 }, 800, tabletDecor)
    ).toBe(70)

    // 8. Very narrow freeform window (500vp wide, full-width col with 16vp screenInset) -> 126 - 16 = 110
    expect(
      computeElementTopRightClearance({ top: 9, right: 484, width: 44, height: 44 }, 500, tabletDecor)
    ).toBe(110)

    // 9. Larger font scale vertically centers button slightly below 16px but still inside decor band (10 + 28 = 38)
    expect(
      computeElementTopRightClearance({ top: 20, right: 484, width: 44, height: 44 }, 500, tabletDecor)
    ).toBe(110)

    // 10. Lower sheet / modal header below top decor band -> 0 clearance
    expect(
      computeElementTopRightClearance({ top: 64, right: 500, width: 500, height: 54 }, 500, tabletDecor, 16)
    ).toBe(0)
  })
})
