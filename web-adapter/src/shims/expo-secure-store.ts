import { getNativeHarmonyBridge } from '../bridge/harmony-bridge-client'

export const AFTER_FIRST_UNLOCK = 0
export const AFTER_FIRST_UNLOCK_THIS_DEVICE_ONLY = 1
export const ALWAYS = 2
export const ALWAYS_THIS_DEVICE_ONLY = 3
export const WHEN_PASSCODE_SET_THIS_DEVICE_ONLY = 4
export const WHEN_UNLOCKED = 5
export const WHEN_UNLOCKED_THIS_DEVICE_ONLY = 6

export interface SecureStoreOptions {
  keychainAccessible?: number
  keychainService?: string
  requireAuthentication?: boolean
  authenticationPrompt?: string
}

const FALLBACK_PREFIX = 'orca_secure_store::'
const memoryFallback = new Map<string, string>()
let cachedBridgeForSecure: object | null = null
// Cache only non-null hits so transient startup races (e.g. HUKS DEK initialization) never
// permanently poison subsequent reads with a cached null.
const bridgeSecureCache = new Map<string, string>()

function getBridgeSecureCache(bridge: object): Map<string, string> {
  if (cachedBridgeForSecure !== bridge) {
    cachedBridgeForSecure = bridge
    bridgeSecureCache.clear()
  }
  return bridgeSecureCache
}

function composeKey(key: string, options?: SecureStoreOptions): string {
  return options?.keychainService ? `${options.keychainService}::${key}` : key
}

function readFallback(fullKey: string): string | null {
  try {
    if (typeof localStorage !== 'undefined') {
      return localStorage.getItem(FALLBACK_PREFIX + fullKey)
    }
  } catch {
    // Fall back to in-memory map
  }
  return memoryFallback.get(fullKey) ?? null
}

function writeFallback(fullKey: string, value: string): void {
  try {
    if (typeof localStorage !== 'undefined') {
      localStorage.setItem(FALLBACK_PREFIX + fullKey, value)
      return
    }
  } catch {
    // Fall back to in-memory map
  }
  memoryFallback.set(fullKey, value)
}

function deleteFallback(fullKey: string): void {
  try {
    if (typeof localStorage !== 'undefined') {
      localStorage.removeItem(FALLBACK_PREFIX + fullKey)
    }
  } catch {
    // Ignore storage errors
  }
  memoryFallback.delete(fullKey)
}

export async function isAvailableAsync(): Promise<boolean> {
  return true
}

export function canUseBiometricAuthentication(): boolean {
  return false
}

export function getItem(key: string, options?: SecureStoreOptions): string | null {
  const fullKey = composeKey(key, options)
  const bridge = getNativeHarmonyBridge()
  if (bridge) {
    const cache = getBridgeSecureCache(bridge)
    if (cache.has(fullKey)) {
      return cache.get(fullKey) ?? null
    }
    const val = bridge.secureGetSync(fullKey)
    const normalized = val === undefined || val === null ? null : val
    if (normalized !== null) {
      cache.set(fullKey, normalized)
    }
    return normalized
  }
  return readFallback(fullKey)
}

export async function getItemAsync(
  key: string,
  options?: SecureStoreOptions
): Promise<string | null> {
  return getItem(key, options)
}

export function setItem(key: string, value: string, options?: SecureStoreOptions): void {
  const fullKey = composeKey(key, options)
  const bridge = getNativeHarmonyBridge()
  if (bridge) {
    const ok = bridge.secureSetSync(fullKey, value)
    if (!ok) {
      throw new Error(`[expo-secure-store] HarmonyOS AssetStore write failed for key "${key}"`)
    }
    getBridgeSecureCache(bridge).set(fullKey, value)
    return
  }
  writeFallback(fullKey, value)
}

export async function setItemAsync(
  key: string,
  value: string,
  options?: SecureStoreOptions
): Promise<void> {
  setItem(key, value, options)
}

export async function deleteItemAsync(key: string, options?: SecureStoreOptions): Promise<void> {
  const fullKey = composeKey(key, options)
  const bridge = getNativeHarmonyBridge()
  if (bridge) {
    getBridgeSecureCache(bridge).delete(fullKey)
    bridge.secureDeleteSync(fullKey)
    return
  }
  deleteFallback(fullKey)
}
