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
// Cache non-null hits unconditionally, and cache missing-key null hits ONLY once the native
// bridge reports `isSecureStoreReady() === true` (so cold-start HUKS DEK races never poison reads).
const bridgeSecureCache = new Map<string, string>()
const bridgeSecureNullCache = new Set<string>()

function getBridgeSecureCaches(bridge: object): {
  values: Map<string, string>
  nulls: Set<string>
} {
  if (cachedBridgeForSecure !== bridge) {
    cachedBridgeForSecure = bridge
    bridgeSecureCache.clear()
    bridgeSecureNullCache.clear()
  }
  return { values: bridgeSecureCache, nulls: bridgeSecureNullCache }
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
    const caches = getBridgeSecureCaches(bridge)
    if (caches.values.has(fullKey)) {
      return caches.values.get(fullKey) ?? null
    }
    const ready =
      typeof bridge.isSecureStoreReady === 'function' ? bridge.isSecureStoreReady() : false
    if (ready && caches.nulls.has(fullKey)) {
      return null
    }
    const val = bridge.secureGetSync(fullKey)
    const normalized = val === undefined || val === null ? null : val
    if (normalized !== null) {
      caches.nulls.delete(fullKey)
      caches.values.set(fullKey, normalized)
    } else if (ready) {
      caches.nulls.add(fullKey)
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
    const caches = getBridgeSecureCaches(bridge)
    caches.nulls.delete(fullKey)
    caches.values.set(fullKey, value)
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
    const caches = getBridgeSecureCaches(bridge)
    caches.values.delete(fullKey)
    caches.nulls.delete(fullKey)
    bridge.secureDeleteSync(fullKey)
    return
  }
  deleteFallback(fullKey)
}
