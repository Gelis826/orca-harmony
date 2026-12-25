import { invokeHarmonyAsync, isRunningInHarmonyOS } from '../bridge/harmony-bridge-client'
import { setStringAsync } from './expo-clipboard'

export type MobileFeedbackPost = {
  feedback: string
  submissionType: 'connection_diagnostics' | 'crash'
  appVersion: string
  platform: string
  osRelease?: string
  arch?: string
}

export type MobileFeedbackPostResult = { ok: true } | { ok: false; error: string }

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
 * Builds a `fetch`-compatible adapter backed by HarmonyOS `@kit.NetworkKit` / RCP (`network.cloudFetch`)
 * so allowlisted HTTPS requests (shared-agent cloud handoff) bypass ArkWeb CORS preflight checks.
 * Note: `orca.dev/v1/feedback` is intentionally NOT allowlisted or called from HarmonyOS.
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
          if (!Number.isInteger(result.status) || result.status < 200 || result.status > 599) {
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

function formatLocalReportText(post: MobileFeedbackPost): string {
  return [
    `[Orcea ${post.submissionType}]`,
    `App: Orcea ${post.appVersion} (mobile-${post.platform})`,
    `OS: ${post.osRelease ?? 'unknown'} · Arch: ${post.arch ?? 'unknown'}`,
    '',
    post.feedback,
    '',
    'Submit manually at: https://github.com/Gelis826/orca-harmony/issues or 806938079@qq.com'
  ].join('\n')
}

/**
 * Disconnected from upstream `https://orca.dev/v1/feedback`: Orcea never sends community-port
 * crash or diagnostic reports to Stably AI servers. Instead, copies the sanitized report locally
 * so the user can review it and submit manually to `Gelis826/orca-harmony/issues` or email.
 */
export async function postMobileFeedback(
  post: MobileFeedbackPost,
  _fetchImpl?: (url: string, init: RequestInit) => Promise<Response>
): Promise<MobileFeedbackPostResult> {
  const reportText = formatLocalReportText(post)
  try {
    const copied = await setStringAsync(reportText)
    return copied ? { ok: true } : { ok: false, error: 'clipboard unavailable' }
  } catch (error) {
    return {
      ok: false,
      error: error instanceof Error ? error.message : 'failed to copy report'
    }
  }
}

export { isRunningInHarmonyOS }
