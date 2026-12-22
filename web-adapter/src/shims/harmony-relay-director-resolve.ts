import type { MobileRelayEndpoint } from '../../../orca-upstream/src/shared/remote-runtime/relay/mobile-relay-credential-contract'
import {
  RELAY_DIRECTOR_RETRY_AFTER_MAX_MS,
  RelayDirectorHttpError,
  RelayDirectorResolveTimeoutError,
  RelayResolveTimeoutBudget,
  relayDirectorRetryAfterMs,
  resolveRelayEndpoint as upstreamResolveRelayEndpoint
} from '../../../orca-upstream/src/shared/remote-runtime/relay/client/relay-director-resolve'
import { invokeHarmonyAsync, isRunningInHarmonyOS } from '../bridge/harmony-bridge-client'

export {
  RELAY_DIRECTOR_RETRY_AFTER_MAX_MS,
  RelayDirectorHttpError,
  RelayDirectorResolveTimeoutError,
  RelayResolveTimeoutBudget,
  relayDirectorRetryAfterMs
}

const DEFAULT_RESOLVE_TIMEOUT_MS = 5_000
const BRIDGE_TIMEOUT_PADDING_MS = 2_000

function createAbortError(): Error {
  const err = new Error('The operation was aborted')
  err.name = 'AbortError'
  return err
}

function isNullBodyStatus(status: number): boolean {
  return status === 204 || status === 205 || status === 304
}

/**
 * Builds a `fetch`-compatible adapter backed by HarmonyOS `@kit.NetworkKit` (`network.relayResolve`)
 * so `POST /v1/resolve` bypasses ArkWeb's cross-origin CORS preflight from `https://orca.harmony.local`.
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

    return new Promise<Response>((resolve, reject) => {
      let settled = false
      const onAbort = () => {
        if (settled) {
          return
        }
        settled = true
        reject(createAbortError())
      }
      signal?.addEventListener('abort', onAbort, { once: true })

      void invokeHarmonyAsync(
        'network.relayResolve',
        { url, body, timeoutMs },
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

export async function resolveRelayEndpoint(args: {
  relay: MobileRelayEndpoint
  resumeToken: string
  fetchImpl?: (url: string, init: RequestInit) => Promise<Response>
  timeoutMs?: number
}): Promise<MobileRelayEndpoint> {
  if (args.fetchImpl || !isRunningInHarmonyOS()) {
    return upstreamResolveRelayEndpoint(args)
  }
  return upstreamResolveRelayEndpoint({
    ...args,
    fetchImpl: createHarmonyRelayResolveFetch(args.timeoutMs)
  })
}
