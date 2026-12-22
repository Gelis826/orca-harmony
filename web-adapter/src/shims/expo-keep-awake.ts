import { useEffect } from 'react'
import { getNativeHarmonyBridge } from '../bridge/harmony-bridge-client'

const activeTags = new Set<string>()
let wakeLockSentinel: { release: () => Promise<void> } | null = null

function syncNativeKeepAwake(): void {
  const keepOn = activeTags.size > 0
  const bridge = getNativeHarmonyBridge()
  if (bridge) {
    try {
      bridge.setKeepScreenOn(keepOn)
    } catch {
      // Best-effort
    }
    return
  }
  if (typeof navigator !== 'undefined' && 'wakeLock' in navigator) {
    const wl = (navigator as Navigator & {
      wakeLock?: { request: (type: 'screen') => Promise<{ release: () => Promise<void> }> }
    }).wakeLock
    if (keepOn && !wakeLockSentinel && wl) {
      void wl
        .request('screen')
        .then((sentinel) => {
          if (activeTags.size > 0) {
            wakeLockSentinel = sentinel
          } else {
            void sentinel.release().catch(() => {})
          }
        })
        .catch(() => {})
    } else if (!keepOn && wakeLockSentinel) {
      const sentinel = wakeLockSentinel
      wakeLockSentinel = null
      void sentinel.release().catch(() => {})
    }
  }
}

export async function activateKeepAwakeAsync(tag = 'default'): Promise<void> {
  activeTags.add(tag)
  syncNativeKeepAwake()
}

export function deactivateKeepAwake(tag = 'default'): Promise<void> {
  activeTags.delete(tag)
  syncNativeKeepAwake()
  return Promise.resolve()
}

export function useKeepAwake(tag = 'default'): void {
  useEffect(() => {
    void activateKeepAwakeAsync(tag)
    return () => {
      void deactivateKeepAwake(tag)
    }
  }, [tag])
}
