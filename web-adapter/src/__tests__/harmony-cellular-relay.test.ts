import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import nacl from 'tweetnacl'
import { Platform as GlobalReactNativePlatform } from 'react-native'
import { __resetHarmonyBridgeForTests } from '../bridge/harmony-bridge-client'
import type { NativeOrcaHarmonyBridge } from '../bridge/harmony-bridge-protocol'
import { __resetAppStateForTests } from '../shims/harmony-app-state'
import { Platform as HarmonyTransportPlatform } from '../shims/harmony-transport-platform'
import {
  MOBILE_RELAY_CLIENT_PLATFORM,
  createMobileRelayClientPlatform
} from '../shims/harmony-mobile-relay-client-platform'
import {
  RelayDirectorHttpError,
  RelayDirectorResolveTimeoutError,
  resolveRelayEndpoint
} from '../shims/harmony-relay-director-resolve'
import {
  deleteMobileRelayCredentialBundle,
  readMobileRelayCredentialBundle,
  writeMobileRelayCredentialBundle
} from '../../../orca-upstream/mobile/src/host-credentials/mobile-relay-credential-bundle'
import {
  clearMobileRelayPairingJournal,
  loadMobileRelayPairingJournal,
  saveMobileRelayPairingJournal
} from '../../../orca-upstream/mobile/src/pairing/mobile-relay-pairing-journal-store'
import { createMobileRelayPairingJournal } from '../../../orca-upstream/mobile/src/pairing/mobile-relay-pairing-journal'
import {
  createMobileRelayDirectUpgradeJournal,
  deleteMobileRelayDirectUpgradeJournal,
  readMobileRelayDirectUpgradeJournal,
  writeMobileRelayDirectUpgradeJournal
} from '../../../orca-upstream/mobile/src/transport/relay/mobile-relay-direct-upgrade-journal'
import { openHostLogicalClient } from '@orca-test/host-logical-client'
import { connectivityHandoffs } from '../../../orca-upstream/mobile/src/transport/connection/connectivity-handoff'
import { subscribeConnectionRevivalTriggers } from '../../../orca-upstream/mobile/src/diagnostics/connection/connection-revival-triggers'
import { providePairedE2EENativeBindings } from '../../../orca-upstream/mobile/src/transport/encryption/paired-e2ee-native-codec'
import { loadHarmonyPairedE2EEBindings } from '../shims/paired-e2ee-web-bindings'

const BASE64URL_32_A = 'AAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAA'
const BASE64URL_32_B = 'BBBBBBBBBBBBBBBBBBBBBBBBBBBBBBBBBBBBBBBBBBB'
const RELAY_HOST_ID = 'RelayHostId12345'

function makeTestPublicKeyB64(): string {
  const kp = nacl.box.keyPair()
  return Buffer.from(kp.publicKey).toString('base64')
}

interface MockBridgeEnv {
  win: Window
  kv: Map<string, string>
  secure: Map<string, string>
  setAsyncHandler: (fn: (callId: string, method: string, paramsJson: string) => void) => void
}

function installStatefulHarmonyBridge(
  initialNet = {
    isConnected: true,
    isInternetReachable: true,
    type: 'WIFI',
    ipAddress: '192.168.1.50'
  }
): MockBridgeEnv {
  const kv = new Map<string, string>()
  const secure = new Map<string, string>()
  let asyncHandler: (callId: string, method: string, paramsJson: string) => void = (
    callId,
    method
  ) => {
    if (method === 'network.getState') {
      win.__orcaHarmonyCallback?.(callId, true, JSON.stringify(initialNet))
    } else if (method === 'network.getIpAddress') {
      win.__orcaHarmonyCallback?.(callId, true, JSON.stringify({ ip: initialNet.ipAddress }))
    } else {
      win.__orcaHarmonyCallback?.(callId, true, JSON.stringify({ ok: true }))
    }
  }

  const bridge: NativeOrcaHarmonyBridge = {
    isHarmonyOS: () => true,
    getBridgeVersion: () => '1.0.0',
    getInitialStateJson: () =>
      JSON.stringify({
        bridgeVersion: '1.0.0',
        appVersion: '0.0.81.1',
        buildNumber: '8101',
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
    kv,
    secure,
    setAsyncHandler: (fn) => {
      asyncHandler = fn
    }
  }
}

class FakeWebSocket {
  static readonly CONNECTING = 0
  static readonly OPEN = 1
  static readonly CLOSING = 2
  static readonly CLOSED = 3
  readonly CONNECTING = 0
  readonly OPEN = 1
  readonly CLOSING = 2
  readonly CLOSED = 3

  readyState = FakeWebSocket.CONNECTING
  bufferedAmount = 0
  binaryType: BinaryType = 'blob'
  onopen: ((ev: Event) => void) | null = null
  onmessage: ((ev: MessageEvent) => void) | null = null
  onerror: ((ev: Event) => void) | null = null
  onclose: ((ev: CloseEvent) => void) | null = null
  sent: unknown[] = []
  closed = false

  constructor(readonly url: string) {}

  send(data: unknown): void {
    this.sent.push(data)
  }

  close(): void {
    this.closed = true
    this.readyState = FakeWebSocket.CLOSED
  }
}

describe('HarmonyOS Cellular Relay & Transport Platform Fixes', () => {
  const originalWebSocket = globalThis.WebSocket
  const originalFetch = globalThis.fetch

  beforeEach(() => {
    __resetHarmonyBridgeForTests()
    __resetAppStateForTests()
    providePairedE2EENativeBindings(loadHarmonyPairedE2EEBindings)
  })

  afterEach(() => {
    __resetHarmonyBridgeForTests()
    __resetAppStateForTests()
    globalThis.WebSocket = originalWebSocket
    globalThis.fetch = originalFetch
    delete (globalThis as unknown as { window?: Window }).window
    vi.restoreAllMocks()
  })

  it('exposes Platform.OS = harmony only to scoped transport shim while keeping global RNW Platform.OS = web', () => {
    // Plain browser fallback -> 'web'
    expect(HarmonyTransportPlatform.OS).toBe('web')
    expect(HarmonyTransportPlatform.select({ harmony: 'h', web: 'w', default: 'd' })).toBe('w')

    // HarmonyOS runtime -> scoped transport shim sees 'harmony', global RNW stays 'web'
    installStatefulHarmonyBridge()
    expect(HarmonyTransportPlatform.OS).toBe('harmony')
    expect(HarmonyTransportPlatform.select({ harmony: 'h', web: 'w', default: 'd' })).toBe('h')
    expect(HarmonyTransportPlatform.select({ native: 'n', web: 'w', default: 'd' })).toBe('n')
    expect(GlobalReactNativePlatform.OS).toBe('web')
  })

  it('reads/writes Relay credential bundles and upgrade/pairing journals through HarmonyOS AssetStore', async () => {
    // Browser fallback still refuses native-only secret store
    await expect(readMobileRelayCredentialBundle('host-browser')).rejects.toThrow(
      /native secret store/i
    )

    // HarmonyOS runtime persists cleanly via AssetStore bridge
    const env = installStatefulHarmonyBridge()
    const bundle = {
      v: 1 as const,
      hostId: 'host-hm-1',
      deviceToken: 'dev-tok-1',
      current: {
        token: BASE64URL_32_A,
        hash: BASE64URL_32_B,
        version: 1,
        expiresAt: Date.now() + 86_400_000
      }
    }
    await writeMobileRelayCredentialBundle(bundle)
    expect(env.secure.size).toBeGreaterThan(0)
    await expect(readMobileRelayCredentialBundle('host-hm-1')).resolves.toEqual(bundle)
    await deleteMobileRelayCredentialBundle('host-hm-1')
    await expect(readMobileRelayCredentialBundle('host-hm-1')).resolves.toBeNull()

    // Direct-upgrade journal also works via AssetStore
    const upgradeJournal = createMobileRelayDirectUpgradeJournal('host-hm-1', (len) =>
      new Uint8Array(len).fill(7)
    )
    await writeMobileRelayDirectUpgradeJournal(upgradeJournal)
    await expect(readMobileRelayDirectUpgradeJournal('host-hm-1')).resolves.toEqual(upgradeJournal)
    await deleteMobileRelayDirectUpgradeJournal('host-hm-1')
    await expect(readMobileRelayDirectUpgradeJournal('host-hm-1')).resolves.toBeNull()

    // Pairing journal store works via AsyncStorage + AssetStore
    const journal = createMobileRelayPairingJournal({
      offer: {
        v: 2,
        endpoint: 'ws://192.168.1.10:6768',
        deviceToken: 'dev-tok-1',
        publicKeyB64: makeTestPublicKeyB64(),
        relay: {
          v: 1,
          directorUrl: 'https://relay.onorca.dev',
          cellUrl: 'https://cell-1.relay.onorca.dev',
          relayHostId: RELAY_HOST_ID,
          assignmentEpoch: 2,
          inviteToken: BASE64URL_32_A,
          inviteExpiresAt: Date.now() + 60_000,
          e2eeFraming: 2
        }
      },
      hostId: 'host-hm-1',
      hostName: 'My Mac',
      now: Date.now(),
      randomBytes: (len) => new Uint8Array(len).fill(3)
    })
    await saveMobileRelayPairingJournal(journal)
    await expect(loadMobileRelayPairingJournal()).resolves.toEqual(journal)
    await clearMobileRelayPairingJournal(journal.metadata.journalId)
    await expect(loadMobileRelayPairingJournal()).resolves.toBeNull()
  })

  it('sets binaryType = arraybuffer on browser Relay WebSockets', () => {
    const created: FakeWebSocket[] = []
    globalThis.WebSocket = class extends FakeWebSocket {
      constructor(url: string) {
        super(url)
        created.push(this)
      }
    } as unknown as typeof WebSocket

    MOBILE_RELAY_CLIENT_PLATFORM.createSocket(
      'wss://cell-1.relay.onorca.dev/v1/connect/RelayHostId12345',
      {
        onOpen: () => {},
        onMessage: () => {},
        onError: () => {},
        onClose: () => {}
      }
    )

    expect(created).toHaveLength(1)
    expect(created[0]?.binaryType).toBe('arraybuffer')

    // Custom createSocket injection still passes through untouched
    const customSocket = new FakeWebSocket('wss://custom.example')
    const customPlatform = createMobileRelayClientPlatform(() => customSocket as unknown as WebSocket)
    customPlatform.createSocket('wss://custom.example', {
      onOpen: () => {},
      onMessage: () => {},
      onError: () => {},
      onClose: () => {}
    })
    expect(customSocket.binaryType).toBe('blob')
  })

  it('openHostLogicalClient starts MobileEndpointSupervisor and dials Relay on HarmonyOS cellular', async () => {
    const env = installStatefulHarmonyBridge({
      isConnected: true,
      isInternetReachable: true,
      type: 'CELLULAR',
      ipAddress: '0.0.0.0'
    })
    const nativeWsConnects: Array<{ url: string; headers?: Record<string, string> }> = []
    env.setAsyncHandler((callId, method, paramsJson) => {
      if (method === 'ws.connect') {
        const p = JSON.parse(paramsJson) as { url: string; headers?: Record<string, string> }
        nativeWsConnects.push({ url: p.url, headers: p.headers })
        env.win.__orcaHarmonyCallback?.(callId, true, JSON.stringify({ ok: true }))
        return
      }
      if (method === 'network.getState') {
        env.win.__orcaHarmonyCallback?.(
          callId,
          true,
          JSON.stringify({
            isConnected: true,
            isInternetReachable: true,
            type: 'CELLULAR',
            ipAddress: '0.0.0.0'
          })
        )
        return
      }
      if (method === 'network.getIpAddress') {
        env.win.__orcaHarmonyCallback?.(callId, true, JSON.stringify({ ip: '0.0.0.0' }))
        return
      }
      env.win.__orcaHarmonyCallback?.(callId, true, JSON.stringify({ ok: true }))
    })

    const createdSockets: FakeWebSocket[] = []
    globalThis.WebSocket = class extends FakeWebSocket {
      constructor(url: string) {
        super(url)
        createdSockets.push(this)
      }
    } as unknown as typeof WebSocket

    const hostId = 'host-cellular-1'
    await writeMobileRelayCredentialBundle({
      v: 1,
      hostId,
      deviceToken: 'dev-token-cellular',
      current: {
        token: BASE64URL_32_A,
        hash: BASE64URL_32_B,
        version: 1,
        expiresAt: Date.now() + 86_400_000
      }
    })

    const host = {
      id: hostId,
      name: 'Workstation',
      // Loopback endpoint with relay triggers skipsDirectEndpoint(host) -> immediate Relay recovery
      endpoint: 'ws://127.0.0.1:6768',
      deviceToken: 'dev-token-cellular',
      publicKeyB64: makeTestPublicKeyB64(),
      lastConnected: Date.now(),
      relay: {
        v: 1 as const,
        directorUrl: 'https://relay.onorca.dev',
        cellUrl: 'https://cell-ap.relay.onorca.dev',
        relayHostId: RELAY_HOST_ID,
        assignmentEpoch: 4,
        e2eeFraming: 2 as const
      }
    }

    const logical = openHostLogicalClient(host, () => {})
    try {
      // Proof that openHostLogicalClient did NOT return early on `Platform.OS === 'web'`
      expect(typeof logical.setHeld).toBe('function')
      expect(typeof logical.notifyDemand).toBe('function')

      // Wait for async keychain bundle load + supervisor start to dial Relay via native WS bridge
      await vi.waitFor(
        () => {
          expect(
            nativeWsConnects.some(
              (s) => s.url === `wss://cell-ap.relay.onorca.dev/v1/connect/${RELAY_HOST_ID}`
            )
          ).toBe(true)
        },
        { timeout: 2000 }
      )

      // Direct loopback endpoint must be skipped; native Relay socket forwards Upgrade headers
      expect(createdSockets.some((s) => s.url.includes('127.0.0.1'))).toBe(false)
      const relayConnect = nativeWsConnects.find((s) => s.url.includes('/v1/connect/'))
      expect(relayConnect?.headers?.authorization).toBe(`Bearer ${BASE64URL_32_A}`)
      expect(typeof relayConnect?.headers?.['x-orca-e2ee-hello']).toBe('string')
    } finally {
      logical.close()
    }
  })

  it('startPreProfilePairing races Relay candidate and persists Relay credentials on HarmonyOS', async () => {
    const env = installStatefulHarmonyBridge({
      isConnected: true,
      isInternetReachable: true,
      type: 'CELLULAR',
      ipAddress: '0.0.0.0'
    })

    // Re-import coordinator after HarmonyOS bridge is active so defaultDependencies.platform === 'harmony'
    vi.resetModules()
    const { startPreProfilePairing } = await import('@orca-test/pre-profile-pairing-coordinator')
    const { readMobileRelayCredentialBundle: readBundleFresh } = await import(
      '../../../orca-upstream/mobile/src/host-credentials/mobile-relay-credential-bundle'
    )
    const { loadHosts } = await import('@orca-test/host-store')

    const pubKeyB64 = makeTestPublicKeyB64()
    const offer = {
      v: 2 as const,
      endpoint: 'ws://192.168.1.88:6768',
      deviceToken: 'pair-ticket-token',
      publicKeyB64: pubKeyB64,
      relay: {
        v: 1 as const,
        directorUrl: 'https://relay.onorca.dev',
        cellUrl: 'https://cell-1.relay.onorca.dev',
        relayHostId: RELAY_HOST_ID,
        assignmentEpoch: 3,
        inviteToken: BASE64URL_32_A,
        inviteExpiresAt: Date.now() + 300_000,
        e2eeFraming: 2 as const
      }
    }

    let relayDialed = false
    let capturedInstallReqId = ''
    let capturedResumeExpiresAt = Date.now() + 7 * 86_400_000

    const attempt = startPreProfilePairing({
      offer,
      timeoutMs: 5_000,
      dependencies: {
        // Direct LAN fails immediately as if on cellular
        connectDirect: () =>
          ({
            sendRequest: () => Promise.reject(new Error('LAN unreachable on cellular')),
            close: () => {}
          }) as never,
        connectRelay: () => {
          relayDialed = true
          return {
            async sendRequest(method: string, params?: unknown) {
              if (method === 'status.get') {
                return {
                  id: '1',
                  ok: true,
                  result: {
                    name: 'Office Mac',
                    version: '0.0.81',
                    protocolVersion: 1,
                    capabilities: []
                  }
                }
              }
              if (method === 'pairing.provisionRelay') {
                const p = params as { reqId: string }
                capturedInstallReqId = p.reqId
                return {
                  id: '2',
                  ok: true,
                  result: {
                    v: 1,
                    reqId: p.reqId,
                    currentVersion: 1,
                    resumeExpiresAt: capturedResumeExpiresAt,
                    authorizationMode: 'relay-basis'
                  }
                }
              }
              if (method === 'pairing.getEndpoints') {
                return {
                  id: '3',
                  ok: true,
                  result: {
                    v: 1,
                    relay: {
                      v: 1,
                      directorUrl: 'https://relay.onorca.dev',
                      cellUrl: 'https://cell-1.relay.onorca.dev',
                      relayHostId: RELAY_HOST_ID,
                      assignmentEpoch: 3,
                      e2eeFraming: 2
                    },
                    installStatus: {
                      v: 1,
                      reqId: capturedInstallReqId,
                      state: 'committed',
                      result: {
                        v: 1,
                        reqId: capturedInstallReqId,
                        currentVersion: 1,
                        resumeExpiresAt: capturedResumeExpiresAt,
                        authorizationMode: 'relay-basis'
                      }
                    }
                  }
                }
              }
              throw new Error(`Unexpected RPC method: ${method}`)
            },
            close: () => {}
          }
        }
      }
    })

    const { hostId } = await attempt.result
    expect(relayDialed).toBe(true)

    const savedBundle = await readBundleFresh(hostId)
    expect(savedBundle).not.toBeNull()
    expect(savedBundle?.current.version).toBe(1)
    expect(env.secure.size).toBeGreaterThan(0)

    const savedHosts = await loadHosts()
    const savedHost = savedHosts.find((h) => h.id === hostId)
    expect(savedHost?.relay?.relayHostId).toBe(RELAY_HOST_ID)
    expect(savedHost?.relay?.cellUrl).toBe('https://cell-1.relay.onorca.dev')
  })

  it('resolveRelayEndpoint routes POST /v1/resolve through native bridge on HarmonyOS and falls back to fetch in browser', async () => {
    const relay = {
      v: 1 as const,
      directorUrl: 'https://relay.onorca.dev',
      cellUrl: 'https://cn-frontdoor.onorca.dev',
      relayHostId: RELAY_HOST_ID,
      assignmentEpoch: 1,
      e2eeFraming: 2 as const
    }

    // 1. HarmonyOS: routes via network.relayResolve (bypassing ArkWeb CORS)
    const env = installStatefulHarmonyBridge()
    const calls: Array<{ url: string; body: string; timeoutMs?: number }> = []
    const browserFetchSpy = vi.fn()
    globalThis.fetch = browserFetchSpy as unknown as typeof fetch

    env.setAsyncHandler((callId, method, paramsJson) => {
      expect(method).toBe('network.relayResolve')
      const params = JSON.parse(paramsJson) as { url: string; body: string; timeoutMs?: number }
      calls.push(params)
      env.win.__orcaHarmonyCallback?.(
        callId,
        true,
        JSON.stringify({
          status: 200,
          body: JSON.stringify({
            v: 1,
            cellUrl: 'https://cell-2.relay.onorca.dev',
            assignmentEpoch: 5,
            leaseExpiresAt: Date.now() + 60_000
          }),
          retryAfter: null,
          contentLength: null
        })
      )
    })

    const resolved = await resolveRelayEndpoint({
      relay,
      resumeToken: BASE64URL_32_A,
      timeoutMs: 4000
    })
    expect(browserFetchSpy).not.toHaveBeenCalled()
    expect(calls).toHaveLength(1)
    expect(calls[0]?.url).toBe('https://relay.onorca.dev/v1/resolve')
    expect(calls[0]?.timeoutMs).toBe(4000)
    expect(resolved.cellUrl).toBe('https://cell-2.relay.onorca.dev')
    expect(resolved.assignmentEpoch).toBe(5)

    // 2. Preserves RelayDirectorHttpError + Retry-After header from native bridge
    env.setAsyncHandler((callId) => {
      env.win.__orcaHarmonyCallback?.(
        callId,
        true,
        JSON.stringify({
          status: 429,
          body: JSON.stringify({ error: 'rate_limited' }),
          retryAfter: '12',
          contentLength: '24'
        })
      )
    })
    await expect(
      resolveRelayEndpoint({ relay, resumeToken: BASE64URL_32_A })
    ).rejects.toSatisfy(
      (err: unknown) =>
        err instanceof RelayDirectorHttpError &&
        err.status === 429 &&
        err.retryAfterMs === 12_000
    )

    // 3. Director network error triggers mainland China front-door fallback through native bridge too
    const fallbackUrls: string[] = []
    env.setAsyncHandler((callId, _method, paramsJson) => {
      const params = JSON.parse(paramsJson) as { url: string }
      fallbackUrls.push(params.url)
      if (params.url === 'https://relay.onorca.dev/v1/resolve') {
        env.win.__orcaHarmonyCallback?.(
          callId,
          false,
          JSON.stringify({ message: 'DNS lookup failed' })
        )
        return
      }
      env.win.__orcaHarmonyCallback?.(
        callId,
        true,
        JSON.stringify({
          status: 200,
          body: JSON.stringify({
            v: 1,
            cellUrl: 'https://cn-frontdoor.onorca.dev',
            assignmentEpoch: 6,
            leaseExpiresAt: Date.now() + 60_000
          }),
          retryAfter: null,
          contentLength: null
        })
      )
    })
    const frontDoorResolved = await resolveRelayEndpoint({
      relay,
      resumeToken: BASE64URL_32_A
    })
    expect(fallbackUrls).toEqual([
      'https://relay.onorca.dev/v1/resolve',
      'https://cn-frontdoor.onorca.dev/v1/resolve'
    ])
    expect(frontDoorResolved.cellUrl).toBe('https://cn-frontdoor.onorca.dev')
    expect(frontDoorResolved.assignmentEpoch).toBe(6)

    // 4. Native timeout maps cleanly to RelayDirectorResolveTimeoutError
    env.setAsyncHandler(() => {
      // Never respond -> AbortController fires after timeoutMs
    })
    await expect(
      resolveRelayEndpoint({ relay, resumeToken: BASE64URL_32_A, timeoutMs: 30 })
    ).rejects.toBeInstanceOf(RelayDirectorResolveTimeoutError)

    // 5. Plain browser fallback (no OrcaHarmonyBridge) uses global fetch
    __resetHarmonyBridgeForTests()
    delete (globalThis as unknown as { window?: Window }).window
    globalThis.fetch = vi.fn(async () =>
      new Response(
        JSON.stringify({
          v: 1,
          cellUrl: 'https://cell-3.relay.onorca.dev',
          assignmentEpoch: 7,
          leaseExpiresAt: Date.now() + 60_000
        }),
        { status: 200, headers: { 'content-type': 'application/json' } }
      )
    ) as unknown as typeof fetch

    const browserResolved = await resolveRelayEndpoint({
      relay,
      resumeToken: BASE64URL_32_A
    })
    expect(globalThis.fetch).toHaveBeenCalledTimes(1)
    expect(browserResolved.cellUrl).toBe('https://cell-3.relay.onorca.dev')
  })

  it('connection-revival-triggers seeds startup Wi-Fi baseline so first Wi-Fi -> Cellular switch increments connectivityHandoffs', async () => {
    const env = installStatefulHarmonyBridge({
      isConnected: true,
      isInternetReachable: true,
      type: 'WIFI',
      ipAddress: '192.168.1.50'
    })

    const beforeCount = connectivityHandoffs.current()
    const nudges: string[] = []
    const unsub = subscribeConnectionRevivalTriggers((reason) => {
      nudges.push(reason)
    })

    try {
      // Allow initial getNetworkStateAsync() baseline seed to settle
      await new Promise((r) => setTimeout(r, 30))
      expect(connectivityHandoffs.current()).toBe(beforeCount)

      // Simulate first real transition from Wi-Fi -> IPv6-only 5G Cellular
      env.win.__orcaHarmonyEvent?.(
        'networkChange',
        JSON.stringify({
          isConnected: true,
          isInternetReachable: true,
          type: 'CELLULAR',
          ipAddress: '0.0.0.0'
        })
      )

      expect(connectivityHandoffs.current()).toBe(beforeCount + 1)
      expect(nudges).toEqual(['network-change'])
    } finally {
      unsub()
    }
  })
})
