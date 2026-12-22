import { getNativeHarmonyBridge } from '../bridge/harmony-bridge-client'

const FALLBACK_PREFIX = 'orca_kv::'
const memoryFallback = new Map<string, string>()
// Write-through cache keyed by the active bridge instance to avoid repeated synchronous IPC on clicks/nav.
let cachedBridgeForKv: object | null = null
const bridgeKvCache = new Map<string, string | null>()

function getBridgeKvCache(bridge: object): Map<string, string | null> {
  if (cachedBridgeForKv !== bridge) {
    cachedBridgeForKv = bridge
    bridgeKvCache.clear()
  }
  return bridgeKvCache
}

function lsGet(key: string): string | null {
  try {
    if (typeof localStorage !== 'undefined') {
      return localStorage.getItem(FALLBACK_PREFIX + key)
    }
  } catch {
    // Ignore
  }
  return memoryFallback.get(key) ?? null
}

function lsSet(key: string, value: string): void {
  try {
    if (typeof localStorage !== 'undefined') {
      localStorage.setItem(FALLBACK_PREFIX + key, value)
      return
    }
  } catch {
    // Ignore
  }
  memoryFallback.set(key, value)
}

function lsRemove(key: string): void {
  try {
    if (typeof localStorage !== 'undefined') {
      localStorage.removeItem(FALLBACK_PREFIX + key)
    }
  } catch {
    // Ignore
  }
  memoryFallback.delete(key)
}

function lsKeys(): string[] {
  try {
    if (typeof localStorage !== 'undefined') {
      const out: string[] = []
      for (let i = 0; i < localStorage.length; i += 1) {
        const k = localStorage.key(i)
        if (k && k.startsWith(FALLBACK_PREFIX)) {
          out.push(k.slice(FALLBACK_PREFIX.length))
        }
      }
      return out
    }
  } catch {
    // Ignore
  }
  return [...memoryFallback.keys()]
}

type Callback<T = void> = (error?: Error | null, result?: T) => void

const AsyncStorage = {
  async getItem(key: string, callback?: Callback<string | null>): Promise<string | null> {
    try {
      const bridge = getNativeHarmonyBridge()
      let value: string | null
      if (bridge) {
        const cache = getBridgeKvCache(bridge)
        if (cache.has(key)) {
          value = cache.get(key) ?? null
        } else {
          value = bridge.kvGetSync(key) ?? null
          cache.set(key, value)
        }
      } else {
        value = lsGet(key)
      }
      callback?.(null, value)
      return value
    } catch (error) {
      const err = error instanceof Error ? error : new Error(String(error))
      callback?.(err)
      throw err
    }
  },

  async setItem(key: string, value: string, callback?: Callback): Promise<void> {
    try {
      const bridge = getNativeHarmonyBridge()
      if (bridge) {
        const cache = getBridgeKvCache(bridge)
        if (cache.get(key) !== value) {
          const ok = bridge.kvSetSync(key, value)
          if (!ok) {
            cache.delete(key)
            throw new Error(`[AsyncStorage] HarmonyOS kvSetSync failed for key "${key}"`)
          }
          cache.set(key, value)
        }
      } else {
        lsSet(key, value)
      }
      callback?.(null)
    } catch (error) {
      const err = error instanceof Error ? error : new Error(String(error))
      callback?.(err)
      throw err
    }
  },

  async removeItem(key: string, callback?: Callback): Promise<void> {
    try {
      const bridge = getNativeHarmonyBridge()
      if (bridge) {
        const cache = getBridgeKvCache(bridge)
        cache.set(key, null)
        bridge.kvRemoveSync(key)
      } else {
        lsRemove(key)
      }
      callback?.(null)
    } catch (error) {
      const err = error instanceof Error ? error : new Error(String(error))
      callback?.(err)
      throw err
    }
  },

  async mergeItem(key: string, value: string, callback?: Callback): Promise<void> {
    const existing = await AsyncStorage.getItem(key)
    let merged = value
    if (existing) {
      try {
        const prevObj = JSON.parse(existing) as Record<string, unknown>
        const nextObj = JSON.parse(value) as Record<string, unknown>
        merged = JSON.stringify({ ...prevObj, ...nextObj })
      } catch {
        merged = value
      }
    }
    await AsyncStorage.setItem(key, merged, callback)
  },

  async clear(callback?: Callback): Promise<void> {
    const keys = await AsyncStorage.getAllKeys()
    await AsyncStorage.multiRemove(keys, callback)
  },

  async getAllKeys(callback?: Callback<readonly string[]>): Promise<readonly string[]> {
    try {
      const bridge = getNativeHarmonyBridge()
      let keys: string[]
      if (bridge) {
        const raw = bridge.kvGetAllKeysJson()
        keys = raw ? (JSON.parse(raw) as string[]) : []
      } else {
        keys = lsKeys()
      }
      callback?.(null, keys)
      return keys
    } catch (error) {
      const err = error instanceof Error ? error : new Error(String(error))
      callback?.(err)
      throw err
    }
  },

  async multiGet(
    keys: readonly string[],
    callback?: Callback<readonly [string, string | null][]>
  ): Promise<readonly [string, string | null][]> {
    const entries: [string, string | null][] = []
    for (const key of keys) {
      entries.push([key, await AsyncStorage.getItem(key)])
    }
    callback?.(null, entries)
    return entries
  },

  async multiSet(
    keyValuePairs: readonly [string, string][],
    callback?: Callback
  ): Promise<void> {
    for (const [key, value] of keyValuePairs) {
      await AsyncStorage.setItem(key, value)
    }
    callback?.(null)
  },

  async multiRemove(keys: readonly string[], callback?: Callback): Promise<void> {
    for (const key of keys) {
      await AsyncStorage.removeItem(key)
    }
    callback?.(null)
  },

  async multiMerge(
    keyValuePairs: readonly [string, string][],
    callback?: Callback
  ): Promise<void> {
    for (const [key, value] of keyValuePairs) {
      await AsyncStorage.mergeItem(key, value)
    }
    callback?.(null)
  }
}

export default AsyncStorage
