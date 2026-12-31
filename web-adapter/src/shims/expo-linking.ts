import { useEffect, useState } from 'react'
import {
  getHarmonyInitialState,
  invokeHarmonyAsync,
  isRunningInHarmonyOS,
  subscribeHarmonyEvent
} from '../bridge/harmony-bridge-client'

export type QueryParams = Record<string, undefined | string | string[]>

export type ParsedURL = {
  scheme: string | null
  hostname: string | null
  path: string | null
  queryParams: QueryParams | null
}

export type CreateURLOptions = {
  scheme?: string
  queryParams?: QueryParams
  isTripleSlashed?: boolean
}

export type EventType = {
  url: string
  nativeEvent?: MessageEvent
}

export type URLListener = (event: EventType) => void

let initialDeepLinkCleared = false
let latestLinkingUrl: string | null = null

export function unwrapDevLaunchURL(url: string): string {
  return url || ''
}

export function getLinkingURL(): string | null {
  if (latestLinkingUrl !== null) {
    return latestLinkingUrl
  }
  if (!initialDeepLinkCleared) {
    const nativeInitial = getHarmonyInitialState().initialDeepLink
    if (nativeInitial) {
      return nativeInitial
    }
  }
  if (typeof window !== 'undefined' && window.location?.href) {
    return window.location.href
  }
  return null
}

export function clearInitialURL(): void {
  initialDeepLinkCleared = true
  latestLinkingUrl = null
}

export function __resetLinkingForTests(): void {
  initialDeepLinkCleared = false
  latestLinkingUrl = null
}

/**
 * Idempotent initial launch URL lookup matching React Native / Expo Linking semantics so both
 * `ExpoRoot` and `usePairingLinks` / `app/pair.tsx` receive cold-start `orca://` deep links and
 * OAuth connector returns.
 */
export async function getInitialURL(): Promise<string | null> {
  if (!initialDeepLinkCleared) {
    const nativeInitial = getHarmonyInitialState().initialDeepLink
    if (nativeInitial) {
      return nativeInitial
    }
  }
  if (typeof window !== 'undefined' && window.location?.href) {
    if (window.location.protocol === 'orca:') {
      return window.location.href
    }
    const params = new URLSearchParams(window.location.search)
    const deepLink = params.get('orca_url')
    if (deepLink) {
      return deepLink
    }
  }
  return null
}

export async function parseInitialURLAsync(): Promise<ParsedURL> {
  const initial = await getInitialURL()
  return parse(initial ?? '')
}

export function addEventListener(
  type: 'url',
  listener: URLListener
): { remove: () => void } {
  if (type !== 'url') {
    return { remove: () => {} }
  }
  const unsubscribe = subscribeHarmonyEvent('deepLink', ({ url }) => {
    if (url) {
      latestLinkingUrl = url
      listener({ url })
    }
  })
  return { remove: unsubscribe }
}

export function useURL(): string | null {
  const [url, setUrl] = useState<string | null>(() => getLinkingURL())
  useEffect(() => {
    const sub = addEventListener('url', (event) => setUrl(event.url))
    return () => sub.remove()
  }, [])
  return url
}

export function useLinkingURL(): string | null {
  return useURL()
}

export const ALLOWED_EXTERNAL_URL_SCHEME_RE = /^(https?|mailto|orca):/i

export async function canOpenURL(url: string): Promise<boolean> {
  return Boolean(url && ALLOWED_EXTERNAL_URL_SCHEME_RE.test(url.trim()))
}

export async function openURL(url: string): Promise<boolean> {
  if (!url) {
    throw new Error('Cannot open empty URL')
  }
  const trimmed = url.trim()
  if (!ALLOWED_EXTERNAL_URL_SCHEME_RE.test(trimmed)) {
    throw new Error(`[expo-linking] Refused external URL outside allowed schemes: ${trimmed}`)
  }
  if (isRunningInHarmonyOS()) {
    const res = await invokeHarmonyAsync('system.openExternalUrl', { url: trimmed })
    return res.opened
  }
  if (typeof window !== 'undefined' && typeof window.open === 'function') {
    window.open(trimmed, '_blank', 'noopener,noreferrer')
    return true
  }
  return false
}

export async function openSettings(): Promise<void> {
  if (isRunningInHarmonyOS()) {
    await invokeHarmonyAsync('system.openAppSettings', {})
  }
}

export async function sendIntent(_action: string, _extras?: unknown[]): Promise<void> {}

export function collectManifestSchemes(): string[] {
  return ['orca']
}

export function hasConstantsManifest(): boolean {
  return true
}

export function hasCustomScheme(): boolean {
  return true
}

export function resolveScheme(options?: { scheme?: string; isSilent?: boolean }): string {
  return options?.scheme || 'orca'
}

export function createURL(path: string, options?: CreateURLOptions): string {
  const scheme = options?.scheme || 'orca'
  const normalized = path.replace(/^\/+/, '')
  const prefix = options?.isTripleSlashed ? `${scheme}:///` : `${scheme}://`
  let base = `${prefix}${normalized}`
  if (options?.queryParams) {
    const search = new URLSearchParams()
    for (const [key, value] of Object.entries(options.queryParams)) {
      if (value === undefined) {
        continue
      }
      if (Array.isArray(value)) {
        for (const item of value) {
          search.append(key, item)
        }
      } else {
        search.append(key, value)
      }
    }
    const query = search.toString()
    if (query.length > 0) {
      base += base.includes('?') ? `&${query}` : `?${query}`
    }
  }
  return base
}

export function parse(url: string): ParsedURL {
  if (!url) {
    return { scheme: null, hostname: null, path: null, queryParams: {} }
  }
  try {
    const parsed = new URL(url)
    const queryParams: QueryParams = {}
    parsed.searchParams.forEach((v, k) => {
      queryParams[k] = v
    })
    return {
      scheme: parsed.protocol.replace(/:$/, ''),
      hostname: parsed.hostname || null,
      path: parsed.pathname.replace(/^\/+/, '') || null,
      queryParams
    }
  } catch {
    return { scheme: null, hostname: null, path: null, queryParams: {} }
  }
}
