import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { __resetHarmonyBridgeForTests } from '../bridge/harmony-bridge-client'
import type { NativeOrcaHarmonyBridge } from '../bridge/harmony-bridge-protocol'
import {
  __resetAppStateForTests,
  AppState,
  getLastHarmonyResumeInfo,
  subscribeHarmonyConnectionRevival
} from '../shims/harmony-app-state'
import { addNetworkStateListener } from '../shims/expo-network'
import {
  concatUint8Arrays,
  downloadAndHandoffHostFile,
  HARMONY_STREAM_FLUSH_BYTES,
  HarmonyHandoffTooLargeError
} from '../shims/harmony-host-file-handoff'

interface MockBridge {
  win: Window
  setAsyncHandler: (fn: (callId: string, method: string, paramsJson: string) => void) => void
}

function installMockBridge(
  initialNet = {
    isConnected: true,
    isInternetReachable: true,
    type: 'WIFI',
    ipAddress: '192.168.1.10'
  }
): MockBridge {
  let asyncHandler: (callId: string, method: string, paramsJson: string) => void = (callId) => {
    win.__orcaHarmonyCallback?.(callId, true, JSON.stringify({ ok: true }))
  }
  const bridge: NativeOrcaHarmonyBridge = {
    isHarmonyOS: () => true,
    getBridgeVersion: () => '1.0.0',
    getInitialStateJson: () =>
      JSON.stringify({
        bridgeVersion: '1.0.0',
        appVersion: '0.0.81.4',
        buildNumber: '8104',
        deviceModel: 'HUAWEI Mate 70 Pro',
        osVersion: '6.0.2',
        colorScheme: 'dark',
        safeAreaInsets: { top: 44, right: 0, bottom: 28, left: 0 },
        keyboardHeight: 0,
        locales: [{ languageTag: 'zh-Hans-CN', languageCode: 'zh', regionCode: 'CN' }],
        initialDeepLink: null,
        networkState: initialNet,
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
    setAsyncHandler: (fn) => {
      asyncHandler = fn
    }
  }
}

describe('HarmonyOS Stability & Streaming Handoff Improvements', () => {
  beforeEach(() => {
    __resetHarmonyBridgeForTests()
    __resetAppStateForTests()
  })

  afterEach(() => {
    __resetHarmonyBridgeForTests()
    __resetAppStateForTests()
    delete (globalThis as unknown as { window?: Window }).window
    vi.restoreAllMocks()
  })

  it('forwards memoryWarning and connectionRevival (app-resume metadata) through harmony-app-state', () => {
    const { win } = installMockBridge()
    const memCalls: string[] = []
    const stateChanges: string[] = []
    const revivals: unknown[] = []

    const memSub = AppState.addEventListener('memoryWarning', (s) => memCalls.push(s))
    const changeSub = AppState.addEventListener('change', (s) => stateChanges.push(s))
    const unsubRevival = subscribeHarmonyConnectionRevival((payload) => revivals.push(payload))

    try {
      win.__orcaHarmonyEvent?.('appStateChange', JSON.stringify({ state: 'background' }))
      win.__orcaHarmonyEvent?.(
        'memoryWarning',
        JSON.stringify({ level: 'critical', severity: 2 })
      )
      expect(memCalls).toEqual(['background'])

      win.__orcaHarmonyEvent?.(
        'connectionRevival',
        JSON.stringify({
          reason: 'app-resume',
          backgroundDurationMs: 185000,
          suspendDelayExpired: true
        })
      )
      expect(stateChanges).toEqual(['background', 'active'])
      expect(getLastHarmonyResumeInfo()).toEqual({
        reason: 'app-resume',
        backgroundDurationMs: 185000,
        suspendDelayExpired: true
      })
      expect(revivals).toHaveLength(1)
    } finally {
      memSub.remove()
      changeSub.remove()
      unsubRevival()
    }
  })

  it('nudges expo-network listeners on network-handover while deduping same-tick networkChange transitions', () => {
    vi.useFakeTimers()
    try {
      const { win } = installMockBridge({
        isConnected: true,
        isInternetReachable: true,
        type: 'WIFI',
        ipAddress: '192.168.1.10'
      })
      const reports: Array<{ isConnected?: boolean; type?: string }> = []
      const sub = addNetworkStateListener((state) => reports.push(state))

      try {
        // Same-tick networkChange + network-handover emits once
        win.__orcaHarmonyEvent?.(
          'networkChange',
          JSON.stringify({
            isConnected: true,
            isInternetReachable: true,
            type: 'CELLULAR',
            ipAddress: '10.0.0.2'
          })
        )
        win.__orcaHarmonyEvent?.(
          'connectionRevival',
          JSON.stringify({
            reason: 'network-handover',
            networkType: 'CELLULAR',
            ipAddress: '10.0.0.2'
          })
        )
        expect(reports).toHaveLength(1)
        expect(reports[0]?.type).toBe('CELLULAR')

        // Later handover with unchanged tuple still nudges listeners once outside dedupe window
        vi.advanceTimersByTime(1000)
        win.__orcaHarmonyEvent?.(
          'connectionRevival',
          JSON.stringify({
            reason: 'network-handover',
            networkType: 'CELLULAR',
            ipAddress: '10.0.0.2'
          })
        )
        expect(reports).toHaveLength(2)
        expect(reports[1]?.type).toBe('CELLULAR')
      } finally {
        sub.remove()
      }
    } finally {
      vi.useRealTimers()
    }
  })

  it('streams worktree files in chunks via media.streamOpen/Write/Commit without whole-file base64 aggregation', async () => {
    const { win, setAsyncHandler } = installMockBridge()
    const streamId = '0123456789abcdef0123456789abcdef'
    const calls: string[] = []
    let writtenBytesTotal = 0
    const receivedChunks: Uint8Array[] = []

    setAsyncHandler((callId, method, paramsJson) => {
      calls.push(method)
      const params = JSON.parse(paramsJson) as Record<string, unknown>
      if (method === 'media.streamOpen') {
        expect(params.fileName).toBe('report.pdf')
        expect(params.mimeType).toBe('application/pdf')
        win.__orcaHarmonyCallback?.(callId, true, JSON.stringify({ streamId }))
      } else if (method === 'media.streamWrite') {
        expect(params.streamId).toBe(streamId)
        const buf = Buffer.from(String(params.chunkBase64), 'base64')
        receivedChunks.push(new Uint8Array(buf.buffer, buf.byteOffset, buf.byteLength))
        writtenBytesTotal += buf.byteLength
        win.__orcaHarmonyCallback?.(
          callId,
          true,
          JSON.stringify({ ok: true, bytesWritten: writtenBytesTotal })
        )
      } else if (method === 'media.streamCommit') {
        expect(params.streamId).toBe(streamId)
        expect(params.action).toBe('openDocument')
        win.__orcaHarmonyCallback?.(callId, true, JSON.stringify({ ok: true }))
      } else {
        win.__orcaHarmonyCallback?.(callId, true, JSON.stringify({ ok: true }))
      }
    })

    // Create a 1.1 MiB payload across multiple 384 KiB RPC chunks
    const totalSize = HARMONY_STREAM_FLUSH_BYTES * 2 + 12345
    const source = new Uint8Array(totalSize)
    for (let i = 0; i < totalSize; i += 1) {
      source[i] = i % 251
    }

    const fakeClient = {
      sendRequest: async (method: string, params: Record<string, unknown>) => {
        if (method === 'files.stat') {
          return {
            ok: true,
            result: {
              size: totalSize,
              isDirectory: false,
              mtime: 1000
            }
          }
        }
        if (method === 'files.readChunk') {
          const offset = Number(params.offset)
          const length = Number(params.length)
          const slice = source.subarray(offset, offset + length)
          return {
            ok: true,
            result: {
              contentBase64: Buffer.from(slice).toString('base64'),
              bytesRead: slice.byteLength,
              eof: offset + slice.byteLength === totalSize
            }
          }
        }
        throw new Error(`Unexpected RPC method: ${method}`)
      }
    }

    const res = await downloadAndHandoffHostFile({
      client: fakeClient,
      target: { worktreeId: 'wt-1', relativePath: 'docs/report.pdf' },
      action: 'openDocument',
      signal: new AbortController().signal,
      allowEmpty: false,
      kindHint: 'pdf'
    })

    expect(res.ok).toBe(true)
    expect(res.bytesWritten).toBe(totalSize)
    expect(calls[0]).toBe('media.streamOpen')
    expect(calls.at(-1)).toBe('media.streamCommit')
    const writeCalls = calls.filter((c) => c === 'media.streamWrite')
    expect(writeCalls.length).toBeGreaterThanOrEqual(2)
    expect(calls.includes('media.openDocument')).toBe(false)

    const reconstructed = concatUint8Arrays(receivedChunks)
    expect(reconstructed.byteLength).toBe(totalSize)
    let matches = true
    for (let i = 0; i < totalSize; i += 1) {
      if (reconstructed[i] !== source[i]) {
        matches = false
        break
      }
    }
    expect(matches).toBe(true)
  })

  it('aborts remote stream and cleans up when file exceeds streaming limit', async () => {
    const { win, setAsyncHandler } = installMockBridge()
    const streamId = 'fedcba9876543210fedcba9876543210'
    const calls: string[] = []

    setAsyncHandler((callId, method) => {
      calls.push(method)
      if (method === 'media.streamOpen') {
        win.__orcaHarmonyCallback?.(callId, true, JSON.stringify({ streamId }))
      } else {
        win.__orcaHarmonyCallback?.(callId, true, JSON.stringify({ ok: true }))
      }
    })

    const fakeClient = {
      sendRequest: async (method: string) => {
        if (method === 'files.stat') {
          return {
            ok: true,
            result: {
              size: 100 * 1024 * 1024,
              isDirectory: false,
              mtime: 1000
            }
          }
        }
        throw new Error(`Unexpected RPC method: ${method}`)
      }
    }

    await expect(
      downloadAndHandoffHostFile({
        client: fakeClient,
        target: { worktreeId: 'wt-1', relativePath: 'huge.pdf' },
        action: 'openDocument',
        signal: new AbortController().signal,
        allowEmpty: false,
        maxBytes: 10 * 1024 * 1024
      })
    ).rejects.toBeInstanceOf(HarmonyHandoffTooLargeError)

    expect(calls).toEqual(['media.streamOpen', 'media.streamAbort'])
  })
})
