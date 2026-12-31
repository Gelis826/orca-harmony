import * as z from 'zod'
import type { MobileRelayEndpoint } from '../../../orca-upstream/src/shared/remote-runtime/relay/mobile-relay-credential-contract'
import {
  RELAY_DIRECTOR_RETRY_AFTER_MAX_MS,
  RelayDirectorHttpError,
  relayDirectorRetryAfterMs,
  resolveRelayEndpoint as upstreamResolveRelayEndpoint
} from '../../../orca-upstream/src/shared/remote-runtime/relay/client/relay-director-resolve'
import { parseRetryAfterHeaderMs } from '../../../orca-upstream/src/shared/network/retry-after-header'
import { invokeHarmonyAsync, isRunningInHarmonyOS } from '../bridge/harmony-bridge-client'

export class RelayDirectorResolveTimeoutError extends Error {
  readonly name = 'RelayDirectorResolveTimeoutError'

  constructor(readonly timeoutMs: number) {
    super(`relay director resolve timed out after ${timeoutMs}ms`)
  }
}

// Mirror upstream timeout budget so `instanceof RelayDirectorResolveTimeoutError` stays consistent
// across HarmonyOS hedged resolves (upstream no longer exports the error class directly).
export class RelayResolveTimeoutBudget {
  private widened = false

  get timeoutMs(): number {
    return this.widened ? 10_000 : 5_000
  }

  succeeded(): void {
    this.widened = false
  }

  failed(error: unknown): void {
    this.widened ||= error instanceof RelayDirectorResolveTimeoutError
  }
}

export {
  RELAY_DIRECTOR_RETRY_AFTER_MAX_MS,
  RelayDirectorHttpError,
  relayDirectorRetryAfterMs
}

const DEFAULT_RESOLVE_TIMEOUT_MS = 5_000
const BRIDGE_TIMEOUT_PADDING_MS = 2_000
const MAX_RESPONSE_BYTES = 16 * 1024
export const HARMONY_RELAY_HEDGE_DELAY_MS = 1_000

let nextResolveRequestSeq = 1

const ResolveResponseSchema = z
  .object({
    v: z.literal(1),
    cellUrl: z.string().refine(isCanonicalHttpsOrigin),
    assignmentEpoch: z.number().int().nonnegative().max(Number.MAX_SAFE_INTEGER),
    leaseExpiresAt: z.number().int().nonnegative().max(Number.MAX_SAFE_INTEGER)
  })
  .strict()

function isCanonicalHttpsOrigin(value: string): boolean {
  try {
    const parsed = new URL(value)
    return parsed.protocol === 'https:' && parsed.origin === value
  } catch {
    return false
  }
}

function frontDoorFallbackOrigin(relay: MobileRelayEndpoint): string | null {
  return isCanonicalHttpsOrigin(relay.cellUrl) && relay.cellUrl !== relay.directorUrl
    ? relay.cellUrl
    : null
}

function createAbortError(): Error {
  const err = new Error('The operation was aborted')
  err.name = 'AbortError'
  return err
}

function isNullBodyStatus(status: number): boolean {
  return status === 204 || status === 205 || status === 304
}

function cancelNativeRequest(requestId: string): void {
  void invokeHarmonyAsync('network.cancelRequest', { requestId }, 3_000).catch(() => {})
}

/**
 * Builds a `fetch`-compatible adapter backed by HarmonyOS `@kit.RemoteCommunicationKit`
 * (with `@kit.NetworkKit` fallback) via `network.relayResolve` + `network.cancelRequest`.
 */
export function createHarmonyRelayResolveFetch(
  timeoutMs = DEFAULT_RESOLVE_TIMEOUT_MS
): (url: string, init: RequestInit) => Promise<Response> {
  return (url: string, init: RequestInit): Promise<Response> => {
    const signal = init.signal
    if (signal?.aborted) {
      return Promise.reject(createAbortError())
    }
    const body = typeof init.body === 'string' ? init.body : ''
    const bridgeTimeoutMs = Math.max(timeoutMs + BRIDGE_TIMEOUT_PADDING_MS, 7_000)
    const requestId = `rr_${Date.now().toString(36)}_${nextResolveRequestSeq++}`

    return new Promise<Response>((resolve, reject) => {
      let settled = false
      const onAbort = () => {
        if (settled) {
          return
        }
        settled = true
        cancelNativeRequest(requestId)
        reject(createAbortError())
      }
      signal?.addEventListener('abort', onAbort, { once: true })

      void invokeHarmonyAsync(
        'network.relayResolve',
        { url, body, timeoutMs, requestId },
        bridgeTimeoutMs
      ).then(
        (result) => {
          signal?.removeEventListener('abort', onAbort)
          if (settled) {
            return
          }
          settled = true
          if (
            !Number.isInteger(result.status) ||
            result.status < 200 ||
            result.status > 599
          ) {
            reject(new Error(`Invalid HTTP status from HarmonyOS relayResolve: ${result.status}`))
            return
          }
          const headers = new Headers()
          if (result.retryAfter !== null && result.retryAfter !== undefined) {
            headers.set('retry-after', result.retryAfter)
          }
          if (result.contentLength !== null && result.contentLength !== undefined) {
            headers.set('content-length', result.contentLength)
          }
          const responseBody = isNullBodyStatus(result.status) ? null : result.body
          resolve(new Response(responseBody, { status: result.status, headers }))
        },
        (error: unknown) => {
          signal?.removeEventListener('abort', onAbort)
          if (settled) {
            return
          }
          settled = true
          reject(error instanceof Error ? error : new Error(String(error)))
        }
      )
    })
  }
}

async function postResolveWithFetch(
  fetchImpl: (url: string, init: RequestInit) => Promise<Response>,
  origin: string,
  relay: MobileRelayEndpoint,
  resumeToken: string,
  signal: AbortSignal
): Promise<MobileRelayEndpoint> {
  const url = new URL('/v1/resolve', origin)
  const response = await fetchImpl(url.toString(), {
    method: 'POST',
    headers: { 'content-type': 'application/json' },
    body: JSON.stringify({
      v: 1,
      relayHostId: relay.relayHostId,
      resumeToken
    }),
    signal
  })
  if (!response.ok) {
    throw new RelayDirectorHttpError(
      response.status,
      parseRetryAfterHeaderMs(
        response.headers.get('retry-after'),
        RELAY_DIRECTOR_RETRY_AFTER_MAX_MS
      )
    )
  }
  const declaredLength = Number(response.headers.get('content-length') ?? 0)
  if (declaredLength > MAX_RESPONSE_BYTES) {
    throw new Error('relay director resolve response too large')
  }
  const raw = await response.text()
  if (new TextEncoder().encode(raw).byteLength > MAX_RESPONSE_BYTES) {
    throw new Error('relay director resolve response too large')
  }
  const resolved = ResolveResponseSchema.parse(JSON.parse(raw) as unknown)
  return {
    ...relay,
    cellUrl: resolved.cellUrl,
    assignmentEpoch: resolved.assignmentEpoch
  }
}

/**
 * Resolves the active Relay cell on HarmonyOS using hedged racing between `directorUrl` and the
 * `cellUrl` front door:
 * - Starts `directorUrl` immediately at t=0.
 * - If `directorUrl` has not answered within `HARMONY_RELAY_HEDGE_DELAY_MS` (1s) or fails with a
 *   network error, launches `cellUrl` in parallel and cancels the losing in-flight native request.
 * - Strictly preserves upstream `429`/`503`/`Retry-After` and director HTTP refusal semantics.
 */
async function resolveRelayEndpointHedged(args: {
  relay: MobileRelayEndpoint
  resumeToken: string
  timeoutMs: number
  hedgeDelayMs: number
}): Promise<MobileRelayEndpoint> {
  const fallback = frontDoorFallbackOrigin(args.relay)
  const fetchImpl = createHarmonyRelayResolveFetch(args.timeoutMs)

  // Fast path: no distinct front-door fallback origin available.
  if (!fallback) {
    const controller = new AbortController()
    const timer = setTimeout(() => controller.abort(), args.timeoutMs)
    try {
      return await postResolveWithFetch(
        fetchImpl,
        args.relay.directorUrl,
        args.relay,
        args.resumeToken,
        controller.signal
      )
    } catch (error) {
      throw controller.signal.aborted ? new RelayDirectorResolveTimeoutError(args.timeoutMs) : error
    } finally {
      clearTimeout(timer)
    }
  }

  return new Promise<MobileRelayEndpoint>((resolve, reject) => {
    const directorController = new AbortController()
    const fallbackController = new AbortController()
    let settled = false
    let directorDone = false
    let directorError: unknown = null
    let fallbackStarted = false
    let fallbackDone = false
    let fallbackPacingError: RelayDirectorHttpError | null = null
    let hedgeTimer: ReturnType<typeof setTimeout> | null = null

    const clearTimers = () => {
      if (hedgeTimer !== null) {
        clearTimeout(hedgeTimer)
        hedgeTimer = null
      }
      clearTimeout(deadlineTimer)
    }

    const finishResolve = (endpoint: MobileRelayEndpoint) => {
      if (settled) return
      settled = true
      clearTimers()
      directorController.abort()
      fallbackController.abort()
      resolve(endpoint)
    }

    const finishReject = (err: unknown) => {
      if (settled) return
      settled = true
      clearTimers()
      directorController.abort()
      fallbackController.abort()
      reject(err)
    }

    const settleAfterBothIfReady = () => {
      if (settled) return
      if (directorDone && fallbackDone) {
        finishReject(fallbackPacingError ?? directorError)
      }
    }

    const startFallback = () => {
      if (settled || fallbackStarted) {
        return
      }
      fallbackStarted = true
      if (hedgeTimer !== null) {
        clearTimeout(hedgeTimer)
        hedgeTimer = null
      }
      void postResolveWithFetch(
        fetchImpl,
        fallback,
        args.relay,
        args.resumeToken,
        fallbackController.signal
      ).then(
        (resolved) => {
          fallbackDone = true
          if (settled) return
          // Security rule: only accept a front-door answer naming the fallback origin itself.
          if (resolved.cellUrl === fallback) {
            finishResolve(resolved)
            return
          }
          settleAfterBothIfReady()
        },
        (err: unknown) => {
          fallbackDone = true
          if (settled) return
          if (
            err instanceof RelayDirectorHttpError &&
            (err.status === 429 || err.status === 503) &&
            err.retryAfterMs !== null
          ) {
            fallbackPacingError = err
          }
          settleAfterBothIfReady()
        }
      )
    }

    const deadlineTimer = setTimeout(() => {
      finishReject(new RelayDirectorResolveTimeoutError(args.timeoutMs))
    }, args.timeoutMs)

    if (args.timeoutMs > args.hedgeDelayMs + 100) {
      hedgeTimer = setTimeout(() => {
        hedgeTimer = null
        startFallback()
      }, args.hedgeDelayMs)
    }

    void postResolveWithFetch(
      fetchImpl,
      args.relay.directorUrl,
      args.relay,
      args.resumeToken,
      directorController.signal
    ).then(
      (resolved) => {
        directorDone = true
        finishResolve(resolved)
      },
      (err: unknown) => {
        directorDone = true
        if (settled) return
        // Any HTTP status from the director is authoritative; cancel any hedge and propagate it.
        if (err instanceof RelayDirectorHttpError) {
          finishReject(err)
          return
        }
        directorError = err
        if (!fallbackStarted) {
          startFallback()
          return
        }
        settleAfterBothIfReady()
      }
    )
  })
}

export async function resolveRelayEndpoint(args: {
  relay: MobileRelayEndpoint
  resumeToken: string
  fetchImpl?: (url: string, init: RequestInit) => Promise<Response>
  timeoutMs?: number
  hedgeDelayMs?: number
}): Promise<MobileRelayEndpoint> {
  if (args.fetchImpl || !isRunningInHarmonyOS()) {
    return upstreamResolveRelayEndpoint(args)
  }
  return resolveRelayEndpointHedged({
    relay: args.relay,
    resumeToken: args.resumeToken,
    timeoutMs: args.timeoutMs ?? DEFAULT_RESOLVE_TIMEOUT_MS,
    hedgeDelayMs: args.hedgeDelayMs ?? HARMONY_RELAY_HEDGE_DELAY_MS
  })
}
