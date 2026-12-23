import {
  postMobileFeedback as upstreamPostMobileFeedback,
  type MobileFeedbackPost,
  type MobileFeedbackPostResult
} from '../../../orca-upstream/mobile/src/diagnostics/mobile-feedback-post'
import { invokeHarmonyAsync, isRunningInHarmonyOS } from '../bridge/harmony-bridge-client'

export type { MobileFeedbackPost, MobileFeedbackPostResult }

const DEFAULT_CLOUD_FETCH_TIMEOUT_MS = 10_000
const BRIDGE_TIMEOUT_PADDING_MS = 2_000
let nextCloudFetchId = 1

function createAbortError(): Error {
  const err = new Error('The operation was aborted')
  err.name = 'AbortError'
  return err
}

function isNullBodyStatus(status: number): boolean {
  return status === 204 || status === 205 || status === 304
}

function normalizeRequestHeaders(raw: HeadersInit | undefined): Record<string, string> {
  const out: Record<string, string> = {}
  if (!raw) {
    return out
  }
  if (raw instanceof Headers) {
    raw.forEach((value, key) => {
      out[key] = value
    })
    return out
  }
  if (Array.isArray(raw)) {
    for (const [key, value] of raw) {
      out[key] = value
    }
    return out
  }
  for (const [key, value] of Object.entries(raw)) {
    if (typeof value === 'string') {
      out[key] = value
    }
  }
  return out
}

/**
 * Builds a `fetch`-compatible adapter backed by HarmonyOS `@kit.NetworkKit` (`network.cloudFetch`)
 * so allowlisted HTTPS requests (diagnostics feedback, shared-agent cloud handoff) bypass ArkWeb
 * CORS preflight checks from `https://orca.harmony.local`.
 */
export function createHarmonyCloudFetch(
  timeoutMs = DEFAULT_CLOUD_FETCH_TIMEOUT_MS
): (url: string, init?: RequestInit) => Promise<Response> {
  return (url: string, init: RequestInit = {}): Promise<Response> => {
    const signal = init.signal
    if (signal?.aborted) {
      return Promise.reject(createAbortError())
    }
    const method = (init.method ?? 'GET').toUpperCase() === 'POST' ? 'POST' : 'GET'
    const headers = normalizeRequestHeaders(init.headers)
    const body = typeof init.body === 'string' ? init.body : undefined
    const bridgeTimeoutMs = Math.max(timeoutMs + BRIDGE_TIMEOUT_PADDING_MS, 12_000)

    return new Promise<Response>((resolve, reject) => {
      let settled = false
      const requestId = `cf_${Date.now().toString(36)}_${nextCloudFetchId++}`
      const onAbort = () => {
        if (settled) {
          return
        }
        settled = true
        void invokeHarmonyAsync('network.cancelRequest', { requestId }, 3_000).catch(() => {})
        reject(createAbortError())
      }
      signal?.addEventListener('abort', onAbort, { once: true })

      void invokeHarmonyAsync(
        'network.cloudFetch',
        { url, method, headers, body, timeoutMs, requestId },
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
            reject(new Error(`Invalid HTTP status from HarmonyOS cloudFetch: ${result.status}`))
            return
          }
          const responseBody = isNullBodyStatus(result.status) ? null : result.body
          resolve(new Response(responseBody, { status: result.status }))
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

export async function postMobileFeedback(
  post: MobileFeedbackPost,
  fetchImpl?: (url: string, init: RequestInit) => Promise<Response>
): Promise<MobileFeedbackPostResult> {
  if (fetchImpl || !isRunningInHarmonyOS()) {
    return upstreamPostMobileFeedback(post, fetchImpl)
  }
  return upstreamPostMobileFeedback(post, createHarmonyCloudFetch(DEFAULT_CLOUD_FETCH_TIMEOUT_MS))
}
