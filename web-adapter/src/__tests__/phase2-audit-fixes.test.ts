import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import {
  __resetHarmonyBridgeForTests,
  emitHarmonyEvent,
  getHarmonyInitialState
} from '../bridge/harmony-bridge-client'
import type { NativeOrcaHarmonyBridge } from '../bridge/harmony-bridge-protocol'
import {
  __getVirtualFileCacheStatsForTests,
  __resetMemFsForTests,
  File,
  FileMode,
  registerRemoteVirtualFile
} from '../shims/expo-file-system'
import { launchCameraAsync, launchImageLibraryAsync } from '../shims/expo-image-picker'
import { getDocumentAsync } from '../shims/expo-document-picker'
import * as SplashScreen from '../shims/expo-splash-screen'
import { useMobileNativeChatVisualFrameGrant } from '../shims/harmony-visual-frame-grant'
import {
  INLINE_TEXT_SELECTION,
  inlineTextSelectionAllowed
} from '../shims/harmony-inline-text-selection'
import {
  buildWebViewSandboxAttr,
  parseViewportModeFromScript
} from '../shims/react-native-webview'
import {
  extractSafeFileName,
  inferMimeTypeFromFileName
} from '../shims/harmony-host-file-handoff'
import {
  FORCE_NATIVE_OVER_WEB,
  HARMONY_SOURCE_OVERRIDES
} from '../../scripts/build-harmony-web.mjs'

function installMockBridge(options?: {
  nativeBottomInset?: number
  onHideSplash?: () => void
  asyncHandler?: (callId: string, method: string, paramsJson: string) => void
}) {
  const bridge: NativeOrcaHarmonyBridge = {
    isHarmonyOS: () => true,
    getBridgeVersion: () => '1.0.0',
    getInitialStateJson: () =>
      JSON.stringify({
        bridgeVersion: '1.0.0',
        appVersion: '0.0.81.2',
        buildNumber: '8102',
        deviceModel: 'HUAWEI Mate 70 Pro',
        osVersion: '6.0.2',
        colorScheme: 'dark',
        safeAreaInsets: { top: 44, right: 0, bottom: 0, left: 0 },
        nativeBottomInset: options?.nativeBottomInset ?? 36,
        keyboardHeight: 0,
        locales: [{ languageTag: 'zh-Hans-CN', languageCode: 'zh', regionCode: 'CN' }],
        initialDeepLink: null,
        networkState: {
          isConnected: true,
          isInternetReachable: true,
          type: 'WIFI',
          ipAddress: '192.168.1.10'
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
    setBackClaimActive: () => {},
    setBottomTabBarJson: () => {},
    setAppColorScheme: () => {},
    hideSplashScreen: () => {
      options?.onHideSplash?.()
    },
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
    invokeAsync: (callId, method, paramsJson) => {
      options?.asyncHandler?.(callId, method, paramsJson)
    }
  }
  const g = globalThis as unknown as {
    window?: {
      OrcaHarmonyBridge?: NativeOrcaHarmonyBridge
      __orcaHarmonyCallback?: (callId: string, ok: boolean, payloadJson: string) => void
      __orcaHarmonyEvent?: (eventType: string, payloadJson: string) => void
    }
  }
  g.window ??= {}
  g.window.OrcaHarmonyBridge = bridge
  return bridge
}

describe('Phase 2 HarmonyOS audit fixes', () => {
  const originalFetch = globalThis.fetch

  beforeEach(() => {
    const g = globalThis as unknown as { window?: Record<string, unknown> }
    g.window = {}
    __resetHarmonyBridgeForTests()
    __resetMemFsForTests()
  })

  afterEach(() => {
    __resetHarmonyBridgeForTests()
    __resetMemFsForTests()
    globalThis.fetch = originalFetch
    delete (globalThis as unknown as { window?: unknown }).window
    vi.restoreAllMocks()
  })

  describe('P0-4: Sandbox streaming media in expo-file-system', () => {
    it('tracks streaming metadata without heap bytes and lazily fetches on FileHandle.readBytes / bytes / base64', async () => {
      const payload = new Uint8Array([0xff, 0xd8, 0xff, 0xe0, 1, 2, 3, 4])
      const fetchSpy = vi.fn(async () => new Response(payload, { status: 200 }))
      globalThis.fetch = fetchSpy as unknown as typeof fetch

      const streamUrl = 'https://orca.harmony.local/__sandbox-media/0123456789abcdef0123456789abcdef'
      registerRemoteVirtualFile(streamUrl, { size: payload.byteLength, mimeType: 'image/jpeg' })

      const stats = __getVirtualFileCacheStatsForTests()
      expect(stats.count).toBe(0)
      expect(stats.totalBytes).toBe(0)
      expect(stats.remoteCount).toBe(1)

      const file = new File(streamUrl)
      expect(file.exists).toBe(true)
      expect(file.size).toBe(payload.byteLength)
      expect(fetchSpy).not.toHaveBeenCalled()

      const handle = file.open(FileMode.ReadOnly)
      expect(handle.size).toBe(payload.byteLength)
      const chunk1 = await handle.readBytes(4)
      const chunk2 = await handle.readBytes(10)
      const eof = await handle.readBytes(10)
      handle.close()

      expect(fetchSpy).toHaveBeenCalledTimes(1)
      expect(Array.from(chunk1)).toEqual([0xff, 0xd8, 0xff, 0xe0])
      expect(Array.from(chunk2)).toEqual([1, 2, 3, 4])
      expect(eof.byteLength).toBe(0)

      expect(await file.base64()).toBe(Buffer.from(payload).toString('base64'))
    })

    it('supports FileHandle.writeBytes flushing on close', async () => {
      const file = new File('file:///test/write-handle.bin')
      file.create({ intermediates: true, overwrite: true })
      const handle = file.open(FileMode.WriteOnly)
      handle.writeBytes(new Uint8Array([10, 20]))
      handle.writeBytes(new Uint8Array([30, 40]))
      handle.close()
      expect(Array.from(await file.bytes())).toEqual([10, 20, 30, 40])
    })
  })

  describe('P1-6: Streaming ImagePicker, Camera takePhoto, and DocumentPicker', () => {
    it('routes launchCameraAsync to media.takePhoto and registers streaming sandbox URI', async () => {
      const photoBytes = new Uint8Array([0xff, 0xd8, 0xff, 0xd9])
      globalThis.fetch = vi.fn(async () => new Response(photoBytes, { status: 200 })) as unknown as typeof fetch

      const methods: string[] = []
      const streamUrl = 'https://orca.harmony.local/__sandbox-media/aaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaa'
      installMockBridge({
        asyncHandler: (callId, method) => {
          methods.push(method)
          window.__orcaHarmonyCallback?.(
            callId,
            true,
            JSON.stringify({
              canceled: false,
              assets: [
                {
                  uri: streamUrl,
                  name: 'camera_shot.jpg',
                  mimeType: 'image/jpeg',
                  size: photoBytes.byteLength,
                  width: 4032,
                  height: 3024,
                  base64: ''
                }
              ]
            })
          )
        }
      })

      const result = await launchCameraAsync({ base64: true })
      expect(methods).toEqual(['media.takePhoto'])
      expect(result.canceled).toBe(false)
      expect(result.assets?.[0]).toEqual({
        uri: streamUrl,
        width: 4032,
        height: 3024,
        fileName: 'camera_shot.jpg',
        fileSize: photoBytes.byteLength,
        mimeType: 'image/jpeg',
        base64: Buffer.from(photoBytes).toString('base64')
      })
      expect(new File(streamUrl).exists).toBe(true)
    })

    it('registers streaming URIs in launchImageLibraryAsync and getDocumentAsync without base64 bloat', async () => {
      const imgUrl = 'https://orca.harmony.local/__sandbox-media/bbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbb'
      const docUrl = 'https://orca.harmony.local/__sandbox-media/cccccccccccccccccccccccccccccccc'
      installMockBridge({
        asyncHandler: (callId, method) => {
          if (method === 'media.pickImages') {
            window.__orcaHarmonyCallback?.(
              callId,
              true,
              JSON.stringify({
                canceled: false,
                assets: [
                  {
                    uri: imgUrl,
                    name: 'heic_converted.jpg',
                    mimeType: 'image/jpeg',
                    size: 123456,
                    width: 1920,
                    height: 1080,
                    base64: ''
                  }
                ]
              })
            )
          } else if (method === 'media.pickDocuments') {
            window.__orcaHarmonyCallback?.(
              callId,
              true,
              JSON.stringify({
                canceled: false,
                assets: [
                  {
                    uri: docUrl,
                    name: 'spec.pdf',
                    mimeType: 'application/pdf',
                    size: 987654,
                    width: 0,
                    height: 0,
                    base64: ''
                  }
                ]
              })
            )
          }
        }
      })

      const imgRes = await launchImageLibraryAsync({ allowsMultipleSelection: true })
      expect(imgRes.canceled).toBe(false)
      expect(imgRes.assets?.[0]?.width).toBe(1920)
      expect(imgRes.assets?.[0]?.height).toBe(1080)
      expect(imgRes.assets?.[0]?.base64).toBeNull()
      expect(new File(imgUrl).size).toBe(123456)

      const docRes = await getDocumentAsync({ type: 'application/pdf' })
      expect(docRes.canceled).toBe(false)
      expect(docRes.assets?.[0]?.uri).toBe(docUrl)
      expect(new File(docUrl).size).toBe(987654)
      expect(__getVirtualFileCacheStatsForTests().totalBytes).toBe(0)
    })
  })

  describe('P1-2: Host file handoff helpers', () => {
    it('extracts safe basenames and infers MIME types accurately', () => {
      expect(extractSafeFileName('docs/report/Q4-2026.pdf')).toBe('Q4-2026.pdf')
      expect(extractSafeFileName('C:\\work\\slides.pptx')).toBe('slides.pptx')
      expect(extractSafeFileName('..')).toBe('document')

      expect(inferMimeTypeFromFileName('manual.pdf')).toBe('application/pdf')
      expect(inferMimeTypeFromFileName('notes.docx')).toContain('wordprocessingml.document')
      expect(inferMimeTypeFromFileName('sheet.xlsx')).toContain('spreadsheetml.sheet')
      expect(inferMimeTypeFromFileName('unknown.bin', 'pdf')).toBe('application/pdf')
      expect(inferMimeTypeFromFileName('unknown.bin')).toBe('application/octet-stream')
    })
  })

  describe('P1-5, P2-5, P3-1, P3-2, P3-3 shims', () => {
    it('grants interactive visual frame rendering on HarmonyOS', () => {
      expect(useMobileNativeChatVisualFrameGrant()).toBe(true)
    })

    it('parses ArtifactViewer viewport scripts and builds hardened sandbox attrs', () => {
      expect(parseViewportModeFromScript("tag.content = 'width=1280, maximum-scale=5'")).toBe('wide')
      expect(
        parseViewportModeFromScript("tag.content = 'width=device-width, initial-scale=1'")
      ).toBe('phone')
      expect(parseViewportModeFromScript('console.log(1)')).toBeNull()

      const restricted = buildWebViewSandboxAttr(false)
      expect(restricted).not.toContain('allow-top-navigation')
      expect(restricted).not.toContain('allow-popups')
      expect(restricted).toContain('allow-scripts')

      const withPopups = buildWebViewSandboxAttr(true)
      expect(withPopups).toContain('allow-popups')
      expect(withPopups).not.toContain('allow-top-navigation')
    })

    it('invokes native hideSplashScreen on SplashScreen.hideAsync', async () => {
      const hideSpy = vi.fn()
      installMockBridge({ onHideSplash: hideSpy })
      await expect(SplashScreen.hideAsync()).resolves.toBe(true)
      expect(hideSpy).toHaveBeenCalledTimes(1)
    })

    it('disables inline text selection on HarmonyOS matching Android', async () => {
      expect(inlineTextSelectionAllowed('harmony')).toBe(false)
      expect(inlineTextSelectionAllowed('android')).toBe(false)
      expect(inlineTextSelectionAllowed('ios')).toBe(true)
      expect(INLINE_TEXT_SELECTION).toBe(true)

      installMockBridge()
      vi.resetModules()
      const fresh = await import('../shims/harmony-inline-text-selection')
      expect(fresh.INLINE_TEXT_SELECTION).toBe(false)
    })

    it('propagates nativeBottomInset independently from zeroed Web bottom inset', () => {
      installMockBridge({ nativeBottomInset: 36 })
      expect(getHarmonyInitialState().safeAreaInsets.bottom).toBe(0)
      expect(getHarmonyInitialState().nativeBottomInset).toBe(36)

      emitHarmonyEvent('safeAreaChange', {
        top: 48,
        right: 0,
        bottom: 0,
        left: 0,
        nativeBottom: 42
      })
      expect(getHarmonyInitialState().safeAreaInsets.bottom).toBe(0)
      expect(getHarmonyInitialState().nativeBottomInset).toBe(42)
    })

    it('keeps Phase 2 build wiring invariants intact', () => {
      expect(
        FORCE_NATIVE_OVER_WEB.has('src/session/native-chat/visual/use-mobile-native-chat-visual-frame-grant')
      ).toBe(false)
      expect(
        HARMONY_SOURCE_OVERRIDES.has(
          'src/session/native-chat/visual/use-mobile-native-chat-visual-frame-grant'
        )
      ).toBe(true)
      expect(
        HARMONY_SOURCE_OVERRIDES.has('src/platform/text-selection/inline-text-selection')
      ).toBe(true)
      expect(HARMONY_SOURCE_OVERRIDES.has('src/platform/document-viewing/document-opener')).toBe(
        true
      )
      expect(HARMONY_SOURCE_OVERRIDES.has('src/platform/file-sharing/file-sharer')).toBe(true)
    })
  })
})
