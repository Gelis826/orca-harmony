import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { __resetHarmonyBridgeForTests } from '../bridge/harmony-bridge-client'
import type { NativeOrcaHarmonyBridge } from '../bridge/harmony-bridge-protocol'
import * as SecureStore from '../shims/expo-secure-store'
import AsyncStorage from '../shims/async-storage'
import {
  __resetMemFsForTests,
  Directory,
  File,
  FileMode,
  Paths,
  registerVirtualFileBytes
} from '../shims/expo-file-system'
import * as Haptics from '../shims/expo-haptics'
import * as KeepAwake from '../shims/expo-keep-awake'
import * as Linking from '../shims/expo-linking'
import * as Network from '../shims/expo-network'
import * as Localization from '../shims/expo-localization'
import * as Clipboard from '../shims/expo-clipboard'
import * as Notifications from '../shims/expo-notifications'
import * as TwoWayAudio from '../shims/expo-two-way-audio'
import AppState, { __resetAppStateForTests } from '../shims/harmony-app-state'
import BackHandler from '../shims/harmony-back-handler'
import {
  __getActiveBackClaimCountForTests,
  __resetBackClaimsForTests,
  registerHarmonyBackHandler
} from '../shims/harmony-back-claim'
import { matchesRoutePattern } from '../entry/boot-route-preload'

function createStatefulHarmonyBridge() {
  const kv = new Map<string, string>()
  const secure = new Map<string, string>()
  const hapticsLog: string[] = []
  let keepScreenOn = false
  let backClaimActive = false
  let asyncHandler: (callId: string, method: string, paramsJson: string) => void = () => {}

  const bridge: NativeOrcaHarmonyBridge = {
    isHarmonyOS: () => true,
    getBridgeVersion: () => '1.0.0',
    getInitialStateJson: () =>
      JSON.stringify({
        bridgeVersion: '1.0.0',
        appVersion: '0.0.81',
        buildNumber: '45',
        deviceModel: 'HUAWEI Pura 70',
        osVersion: '5.0.0',
        colorScheme: 'dark',
        safeAreaInsets: { top: 40, right: 0, bottom: 24, left: 0 },
        keyboardHeight: 0,
        locales: [{ languageTag: 'zh-Hans-CN', languageCode: 'zh', regionCode: 'CN' }],
        initialDeepLink: 'orca://pair?code=INIT',
        networkState: {
          isConnected: true,
          isInternetReachable: true,
          type: 'WIFI',
          ipAddress: '192.168.1.99'
        },
        filesDir: 'file:///harmony/files',
        cacheDir: 'file:///harmony/cache'
      }),
    kvGetSync: (k) => kv.get(k) ?? null,
    kvSetSync: (k, v) => {
      kv.set(k, v)
      return true
    },
    kvRemoveSync: (k) => {
      kv.delete(k)
      return true
    },
    kvGetAllKeysJson: () => JSON.stringify([...kv.keys()]),
    secureGetSync: (k) => secure.get(k) ?? null,
    secureSetSync: (k, v) => {
      secure.set(k, v)
      return true
    },
    secureDeleteSync: (k) => {
      secure.delete(k)
      return true
    },
    isSecureStoreReady: () => true,
    hapticsTrigger: (kind) => hapticsLog.push(kind),
    setKeepScreenOn: (enabled) => {
      keepScreenOn = enabled
    },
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
    kv,
    secure,
    hapticsLog,
    getKeepScreenOn: () => keepScreenOn,
    getBackClaimActive: () => backClaimActive,
    setAsyncHandler: (fn: typeof asyncHandler) => {
      asyncHandler = fn
    }
  }
}

describe('HarmonyOS Native Module Shims', () => {
  beforeEach(() => {
    __resetHarmonyBridgeForTests()
    __resetMemFsForTests()
    __resetAppStateForTests()
    __resetBackClaimsForTests()
    TwoWayAudio.__cleanupAudioShimForTests()
  })

  afterEach(() => {
    __resetHarmonyBridgeForTests()
    __resetMemFsForTests()
    __resetAppStateForTests()
    __resetBackClaimsForTests()
    TwoWayAudio.__cleanupAudioShimForTests()
    delete (globalThis as unknown as { window?: Window }).window
  })

  it('routes expo-secure-store and AsyncStorage through HarmonyOS Preferences/AssetStore', async () => {
    const env = createStatefulHarmonyBridge()

    await SecureStore.setItemAsync('orca.host-token.h1', 'tok_secret_123', {
      keychainService: 'orca.pairing.v1'
    })
    expect(env.secure.get('orca.pairing.v1::orca.host-token.h1')).toBe('tok_secret_123')
    expect(
      await SecureStore.getItemAsync('orca.host-token.h1', { keychainService: 'orca.pairing.v1' })
    ).toBe('tok_secret_123')
    await SecureStore.deleteItemAsync('orca.host-token.h1', { keychainService: 'orca.pairing.v1' })
    expect(
      await SecureStore.getItemAsync('orca.host-token.h1', { keychainService: 'orca.pairing.v1' })
    ).toBeNull()

    await AsyncStorage.multiSet([
      ['k1', JSON.stringify({ a: 1 })],
      ['k2', 'v2']
    ])
    await AsyncStorage.mergeItem('k1', JSON.stringify({ b: 2 }))
    expect(await AsyncStorage.getItem('k1')).toBe('{"a":1,"b":2}')
    expect(await AsyncStorage.getAllKeys()).toEqual(['k1', 'k2'])
    await AsyncStorage.clear()
    expect(await AsyncStorage.getAllKeys()).toEqual([])
  })

  it('supports Expo FileSystem v58 Directory, File, FileHandle, and virtual picked assets', async () => {
    // Test in-memory fallback (browser mode)
    const dir = new Directory(Paths.cache, 'orca-store', 'v1')
    dir.create({ intermediates: true, idempotent: true })
    expect(dir.exists).toBe(true)

    const file = new File(dir, 'sample.bin')
    file.create({ intermediates: true, overwrite: true })
    await file.write(new Uint8Array([10, 20, 30, 40, 50]))
    expect(file.exists).toBe(true)
    expect(file.size).toBe(5)
    expect(await file.bytes()).toEqual(new Uint8Array([10, 20, 30, 40, 50]))

    const handle = file.open(FileMode.ReadOnly)
    expect(await handle.readBytes(2)).toEqual(new Uint8Array([10, 20]))
    expect(await handle.readBytes(10)).toEqual(new Uint8Array([30, 40, 50]))
    expect(await handle.readBytes(10)).toEqual(new Uint8Array([]))
    handle.close()

    const moved = new File(dir, 'moved.bin')
    await file.move(moved)
    expect(file.exists).toBe(false)
    expect(moved.exists).toBe(true)

    // Virtual picked media asset
    const pickedUri = 'file:///picked/photo.jpg'
    registerVirtualFileBytes(pickedUri, new Uint8Array([0xff, 0xd8, 0xff]))
    const pickedFile = new File(pickedUri)
    expect(pickedFile.exists).toBe(true)
    expect(await pickedFile.bytes()).toEqual(new Uint8Array([0xff, 0xd8, 0xff]))
  })

  it('routes haptics, keep-awake, localization, linking, clipboard, network, notifications, and audio', async () => {
    const env = createStatefulHarmonyBridge()
    env.setAsyncHandler((callId, method, paramsJson) => {
      const params = JSON.parse(paramsJson) as Record<string, unknown>
      if (method === 'clipboard.writeText') {
        env.win.__orcaHarmonyCallback?.(callId, true, JSON.stringify({ ok: true }))
      } else if (method === 'clipboard.readText') {
        env.win.__orcaHarmonyCallback?.(callId, true, JSON.stringify({ text: 'copied-from-hm' }))
      } else if (method === 'clipboard.hasImage') {
        env.win.__orcaHarmonyCallback?.(callId, true, JSON.stringify({ hasImage: true }))
      } else if (method === 'system.openExternalUrl') {
        env.win.__orcaHarmonyCallback?.(callId, true, JSON.stringify({ opened: Boolean(params.url) }))
      } else if (method === 'network.getState') {
        env.win.__orcaHarmonyCallback?.(
          callId,
          true,
          JSON.stringify({ isConnected: true, isInternetReachable: true, type: 'WIFI' })
        )
      } else if (method === 'network.getIpAddress') {
        env.win.__orcaHarmonyCallback?.(callId, true, JSON.stringify({ ip: '192.168.1.99' }))
      } else if (method === 'notification.scheduleLocal') {
        env.win.__orcaHarmonyCallback?.(
          callId,
          true,
          JSON.stringify({ identifier: String(params.identifier) })
        )
      } else if (method === 'audio.requestPermission') {
        env.win.__orcaHarmonyCallback?.(
          callId,
          true,
          JSON.stringify({ granted: true, canAskAgain: true })
        )
      } else if (method === 'audio.initialize') {
        env.win.__orcaHarmonyCallback?.(callId, true, JSON.stringify({ ok: true }))
      } else {
        env.win.__orcaHarmonyCallback?.(callId, true, JSON.stringify({ ok: true }))
      }
    })

    // Haptics (dispatched asynchronously off the touch frame to avoid IPC jank)
    await Haptics.selectionAsync()
    await Haptics.notificationAsync(Haptics.NotificationFeedbackType.Error)
    await new Promise((resolve) => setTimeout(resolve, 10))
    expect(env.hapticsLog).toEqual(['selection', 'error'])

    // Keep-awake reference counting
    await KeepAwake.activateKeepAwakeAsync('dictation')
    expect(env.getKeepScreenOn()).toBe(true)
    await KeepAwake.deactivateKeepAwake('dictation')
    expect(env.getKeepScreenOn()).toBe(false)

    // Localization
    expect(Localization.getLocales()[0]?.languageTag).toBe('zh-Hans-CN')

    // Linking
    expect(await Linking.getInitialURL()).toBe('orca://pair?code=INIT')
    expect(await Linking.openURL('https://orca.dev')).toBe(true)

    // Clipboard
    expect(await Clipboard.setStringAsync('hello')).toBe(true)
    expect(await Clipboard.getStringAsync()).toBe('copied-from-hm')
    expect(await Clipboard.hasImageAsync()).toBe(true)

    // Network
    expect((await Network.getNetworkStateAsync()).type).toBe(Network.NetworkStateType.WIFI)
    expect(await Network.getIpAddressAsync()).toBe('192.168.1.99')

    // Notifications
    const notifId = await Notifications.scheduleNotificationAsync({
      identifier: 'msg-1',
      content: { title: 'Orca', body: 'Agent finished' }
    })
    expect(notifId).toBe('msg-1')

    // Two-way audio PCM chunk delivery
    const onChunk = vi.fn()
    const sub = TwoWayAudio.addExpoTwoWayAudioEventListener('onMicrophoneData', onChunk)
    expect((await TwoWayAudio.requestMicrophonePermissionsAsync()).granted).toBe(true)
    expect(await TwoWayAudio.initialize()).toBe(true)
    env.win.__orcaHarmonyEvent?.(
      'audioChunk',
      JSON.stringify({ pcm16Base64: Buffer.from([1, 2, 3, 4]).toString('base64') })
    )
    expect(onChunk).toHaveBeenCalledTimes(1)
    expect(onChunk.mock.calls[0]?.[0]?.data).toEqual(new Uint8Array([1, 2, 3, 4]))
    sub.remove()
  })

  it('matches static, dynamic, and rest route patterns accurately for boot preloading', () => {
    expect(matchesRoutePattern('/', '/')).toBe(true)
    expect(matchesRoutePattern('/settings', '/')).toBe(false)
    expect(matchesRoutePattern('/h/host-1', '/h/[hostId]')).toBe(true)
    expect(matchesRoutePattern('/h/host-1/session/wt-2', '/h/[hostId]/session/[worktreeId]')).toBe(true)
    expect(matchesRoutePattern('/h/host-1/a/b/c', '/h/[hostId]/[...page]')).toBe(true)
    expect(matchesRoutePattern('/h/host-1', '/h/[hostId]/[...page]')).toBe(false)
  })

  it('bridges HarmonyOS appStateChange into AppState and deduplicates repeated states', () => {
    const env = createStatefulHarmonyBridge()
    const observed: string[] = []
    expect(AppState.currentState).toBe('active')

    const sub = AppState.addEventListener('change', (next) => {
      observed.push(next)
    })

    // Duplicate 'active' is ignored
    env.win.__orcaHarmonyEvent?.('appStateChange', JSON.stringify({ state: 'active' }))
    expect(observed).toEqual([])

    // Background -> duplicate background -> active
    env.win.__orcaHarmonyEvent?.('appStateChange', JSON.stringify({ state: 'background' }))
    expect(AppState.currentState).toBe('background')
    env.win.__orcaHarmonyEvent?.('appStateChange', JSON.stringify({ state: 'background' }))
    env.win.__orcaHarmonyEvent?.('appStateChange', JSON.stringify({ state: 'active' }))
    expect(AppState.currentState).toBe('active')
    expect(observed).toEqual(['background', 'active'])

    sub.remove()
    env.win.__orcaHarmonyEvent?.('appStateChange', JSON.stringify({ state: 'background' }))
    expect(observed).toEqual(['background', 'active'])
  })

  it('deduplicates HarmonyOS networkChange events and ignores synthetic window online events', () => {
    const env = createStatefulHarmonyBridge()
    const windowListeners = new Map<string, Set<() => void>>()
    const winWithEvents = env.win as unknown as {
      addEventListener: (type: string, fn: () => void) => void
      removeEventListener: (type: string, fn: () => void) => void
    }
    winWithEvents.addEventListener = (type, fn) => {
      let set = windowListeners.get(type)
      if (!set) {
        set = new Set()
        windowListeners.set(type, set)
      }
      set.add(fn)
    }
    winWithEvents.removeEventListener = (type, fn) => {
      windowListeners.get(type)?.delete(fn)
    }

    const received: Network.NetworkState[] = []
    const sub = Network.addNetworkStateListener((state) => {
      received.push(state)
    })

    // Window online/offline must NOT be registered in HarmonyOS mode (they fabricate WIFI)
    expect(windowListeners.get('online')?.size ?? 0).toBe(0)
    expect(windowListeners.get('offline')?.size ?? 0).toBe(0)

    // Initial baseline matches initialState (WIFI / 192.168.1.99) -> identical repeat is deduplicated
    env.win.__orcaHarmonyEvent?.(
      'networkChange',
      JSON.stringify({
        isConnected: true,
        isInternetReachable: true,
        type: 'WIFI',
        ipAddress: '192.168.1.99'
      })
    )
    expect(received).toHaveLength(0)

    // Real switch to CELLULAR fires once; identical CELLULAR repeat is suppressed
    env.win.__orcaHarmonyEvent?.(
      'networkChange',
      JSON.stringify({
        isConnected: true,
        isInternetReachable: true,
        type: 'CELLULAR',
        ipAddress: '10.0.0.2'
      })
    )
    env.win.__orcaHarmonyEvent?.(
      'networkChange',
      JSON.stringify({
        isConnected: true,
        isInternetReachable: true,
        type: 'CELLULAR',
        ipAddress: '10.0.0.2'
      })
    )
    expect(received).toHaveLength(1)
    expect(received[0]?.type).toBe(Network.NetworkStateType.CELLULAR)

    // IPv4 change on same WIFI type DOES fire (LAN handoff)
    env.win.__orcaHarmonyEvent?.(
      'networkChange',
      JSON.stringify({
        isConnected: true,
        isInternetReachable: true,
        type: 'WIFI',
        ipAddress: '192.168.1.100'
      })
    )
    env.win.__orcaHarmonyEvent?.(
      'networkChange',
      JSON.stringify({
        isConnected: true,
        isInternetReachable: true,
        type: 'WIFI',
        ipAddress: '192.168.2.55'
      })
    )
    expect(received).toHaveLength(3)

    sub.remove()
  })

  it('routes BackHandler and top modal claims through HarmonyOS LIFO back stack with proper priority', () => {
    const env = createStatefulHarmonyBridge()
    const events: string[] = []

    expect(env.getBackClaimActive()).toBe(false)
    expect(__getActiveBackClaimCountForTests()).toBe(0)

    // Home non-feed tab registers BackHandler (default-pop priority)
    const backSub = BackHandler.addEventListener('hardwareBackPress', () => {
      events.push('backHandler')
      return true
    })
    expect(env.getBackClaimActive()).toBe(true)
    expect(__getActiveBackClaimCountForTests()).toBe(1)

    // Modal registers at top priority -> must intercept before BackHandler
    const unregisterModal = registerHarmonyBackHandler(() => {
      events.push('modal')
      return true
    }, 'top')
    expect(__getActiveBackClaimCountForTests()).toBe(2)

    env.win.__orcaHarmonyEvent?.('backPress', '{}')
    expect(events).toEqual(['modal'])

    // After modal closes, BackHandler receives Back
    unregisterModal()
    expect(env.getBackClaimActive()).toBe(true)
    env.win.__orcaHarmonyEvent?.('backPress', '{}')
    expect(events).toEqual(['modal', 'backHandler'])

    // After BackHandler unsubscribes, native backClaimActive returns to false so app can exit cleanly
    backSub.remove()
    expect(env.getBackClaimActive()).toBe(false)
    expect(__getActiveBackClaimCountForTests()).toBe(0)
  })

  it('propagates native FileSystem bridge failures and supports empty-file creation on nested cache paths', async () => {
    const env = createStatefulHarmonyBridge()
    const files = new Map<string, string>()
    const dirs = new Set<string>(['file:///harmony/cache'])
    let failOps = false

    const bridge = (env.win as unknown as { OrcaHarmonyBridge: NativeOrcaHarmonyBridge })
      .OrcaHarmonyBridge
    bridge.fileMkdirSync = (uri) => {
      if (failOps) return false
      dirs.add(uri)
      return true
    }
    bridge.fileWriteSync = (uri, b64) => {
      if (failOps) return false
      files.set(uri, b64)
      return true
    }
    bridge.fileReadSync = (uri) => files.get(uri) ?? null
    bridge.fileStatJson = (uri) => {
      if (dirs.has(uri)) {
        return JSON.stringify({ exists: true, isDirectory: true, size: 0, modificationTime: 1 })
      }
      const b64 = files.get(uri)
      if (b64 !== undefined) {
        const size = b64.length === 0 ? 0 : Buffer.from(b64, 'base64').byteLength
        return JSON.stringify({ exists: true, isDirectory: false, size, modificationTime: 1 })
      }
      return JSON.stringify({ exists: false, isDirectory: false, size: 0, modificationTime: null })
    }
    bridge.fileCopySync = (from, to) => {
      if (failOps) return false
      const val = files.get(from)
      if (val === undefined) return false
      files.set(to, val)
      return true
    }
    bridge.fileMoveSync = (from, to) => {
      if (failOps) return false
      const val = files.get(from)
      if (val === undefined) return false
      files.delete(from)
      files.set(to, val)
      return true
    }

    const nestedDir = new Directory(Paths.cache, 'orca-store', 'v1', 'a'.repeat(64), '38')
    const cacheFile = new File(nestedDir, '38' + 'b'.repeat(62))
    cacheFile.create({ intermediates: true, overwrite: true })
    expect(files.get(cacheFile.uri)).toBe('')
    expect(cacheFile.size).toBe(0)
    expect(await cacheFile.bytes()).toEqual(new Uint8Array(0))

    await cacheFile.write(new Uint8Array([1, 2, 3, 4]))
    expect(await cacheFile.bytes()).toEqual(new Uint8Array([1, 2, 3, 4]))

    failOps = true
    const otherDir = new Directory(Paths.cache, 'should-fail')
    expect(() => otherDir.create({ intermediates: true, idempotent: true })).toThrow(
      'Failed to create directory'
    )
    await expect(cacheFile.copy(new File(Paths.cache, 'copy-fail'))).rejects.toThrow(
      'Failed to copy file'
    )
    await expect(cacheFile.move(new File(Paths.cache, 'move-fail'))).rejects.toThrow(
      'Failed to move file'
    )
  })
})
