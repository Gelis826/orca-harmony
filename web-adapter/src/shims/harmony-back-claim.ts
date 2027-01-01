import { useEffect, useRef } from 'react'
import {
  getNativeHarmonyBridge,
  invokeHarmonyAsync,
  isRunningInHarmonyOS,
  subscribeHarmonyEvent
} from '../bridge/harmony-bridge-client'
import { useRouteShown } from './harmony-route-shown'

export type BackClaim = (() => boolean) | null
export type BackClaimPlacement = 'top' | 'default-pop' | 'screen-guard'

type RegisteredClaim = {
  id: number
  placement: BackClaimPlacement
  handler: () => boolean
}

let nextClaimId = 1
const claimStack: RegisteredClaim[] = []
let eventWired = false

function syncNativeBackClaimFlag(): void {
  const bridge = getNativeHarmonyBridge()
  if (bridge) {
    try {
      bridge.setBackClaimActive(claimStack.length > 0)
    } catch {
      // Best-effort
    }
  }
}

export function dispatchHarmonyBackAction(options?: { allowBackgroundAtRoot?: boolean }): boolean {
  if (claimStack.length === 0) {
    // Self-heal any stale native backClaimActive flag so root swipe-to-home stays native.
    syncNativeBackClaimFlag()
  }
  // Dispatch LIFO: 'top' claims (modals, drawers, sheets) win over 'default-pop'.
  const ordered = [
    ...claimStack.filter((c) => c.placement === 'top').reverse(),
    ...claimStack.filter((c) => c.placement === 'default-pop').reverse()
  ]
  for (const claim of ordered) {
    try {
      if (claim.handler()) {
        return true
      }
    } catch {
      // Continue to next claim
    }
  }
  const pathname = typeof window !== 'undefined' ? window.location?.pathname ?? '/' : '/'
  const isAtRoot = pathname === '/' || pathname === '' || pathname === '/index.html'
  if (!isAtRoot && typeof window !== 'undefined' && window.history.length > 1) {
    window.history.back()
    return true
  }
  if (options?.allowBackgroundAtRoot !== false && isRunningInHarmonyOS()) {
    void invokeHarmonyAsync('system.moveToBackground', {}).catch(() => {})
    return true
  }
  return false
}

function ensureBackEventListener(): void {
  if (eventWired) return
  eventWired = true
  subscribeHarmonyEvent('backPress', () => {
    dispatchHarmonyBackAction({ allowBackgroundAtRoot: true })
  })
}

export function registerHarmonyBackHandler(
  handler: () => boolean,
  placement: BackClaimPlacement = 'top'
): () => void {
  ensureBackEventListener()
  const entry: RegisteredClaim = {
    id: nextClaimId++,
    placement,
    handler
  }
  claimStack.push(entry)
  syncNativeBackClaimFlag()
  return () => {
    const idx = claimStack.findIndex((item) => item.id === entry.id)
    if (idx !== -1) {
      claimStack.splice(idx, 1)
    }
    syncNativeBackClaimFlag()
  }
}

export function useBackClaim(
  claim: BackClaim,
  placement: BackClaimPlacement = 'top'
): void {
  const shown = useRouteShown()
  const latestRef = useRef<BackClaim>(shown ? claim : null)
  latestRef.current = shown ? claim : null
  const active = shown && claim !== null

  useEffect(() => {
    if (!active) {
      return
    }
    return registerHarmonyBackHandler(() => latestRef.current?.() ?? false, placement)
  }, [active, placement])
}

export function __getActiveBackClaimCountForTests(): number {
  return claimStack.length
}

export function __resetBackClaimsForTests(): void {
  claimStack.length = 0
  eventWired = false
  syncNativeBackClaimFlag()
}
