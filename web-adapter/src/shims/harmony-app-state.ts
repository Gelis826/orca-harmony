import { emitPageAppInactive } from '../../../orca-upstream/mobile/src/mobile-web-shell/bridge/page-lifecycle/bridge-app-inactive'
import {
  isRunningInHarmonyOS,
  subscribeHarmonyEvent
} from '../bridge/harmony-bridge-client'
import type { HarmonyConnectionRevivalPayload } from '../bridge/harmony-bridge-protocol'

export type HarmonyAppStateStatus = 'active' | 'background' | 'inactive'
type AppStateEventType = 'change' | 'memoryWarning'
type AppStateListener = (nextState: HarmonyAppStateStatus) => void
type RevivalListener = (payload: HarmonyConnectionRevivalPayload) => void

const listeners = new Map<AppStateEventType, Set<AppStateListener>>()
const revivalListeners = new Set<RevivalListener>()
let currentStateValue: HarmonyAppStateStatus = 'active'
let lastHarmonyResumeInfo: HarmonyConnectionRevivalPayload | null = null
let nativeBound = false
let visibilityBound = false
let unsubNative: (() => void) | null = null
let unsubMemoryWarning: (() => void) | null = null
let unsubConnectionRevival: (() => void) | null = null
let visibilityHandler: (() => void) | null = null

function readDocumentState(): HarmonyAppStateStatus {
  if (typeof document === 'undefined') {
    return 'active'
  }
  const vis: string = document.visibilityState
  if (vis === 'hidden' || vis === 'prerender' || vis === 'unloaded') {
    return 'background'
  }
  return 'active'
}

function transitionTo(next: HarmonyAppStateStatus): void {
  if (next === currentStateValue) {
    return
  }
  const previous = currentStateValue
  currentStateValue = next
  if (previous === 'active' && (next === 'background' || next === 'inactive')) {
    try {
      emitPageAppInactive()
    } catch (error) {
      console.warn('[harmony-app-state] emitPageAppInactive error', error)
    }
  }
  const set = listeners.get('change')
  if (!set || set.size === 0) {
    return
  }
  for (const listener of [...set]) {
    try {
      listener(next)
    } catch (error) {
      console.warn('[harmony-app-state] change listener error', error)
    }
  }
}

function notifyMemoryWarning(): void {
  const set = listeners.get('memoryWarning')
  if (!set || set.size === 0) {
    return
  }
  for (const listener of [...set]) {
    try {
      listener(currentStateValue)
    } catch (error) {
      console.warn('[harmony-app-state] memoryWarning listener error', error)
    }
  }
}

function notifyConnectionRevival(payload: HarmonyConnectionRevivalPayload): void {
  if (payload.reason === 'app-resume') {
    lastHarmonyResumeInfo = payload
    // Ensure AppState reflects active even if resume event arrived ahead of appStateChange.
    transitionTo('active')
  }
  if (revivalListeners.size === 0) {
    return
  }
  for (const listener of [...revivalListeners]) {
    try {
      listener(payload)
    } catch (error) {
      console.warn('[harmony-app-state] connectionRevival listener error', error)
    }
  }
}

function ensureBindings(): void {
  if (!nativeBound && isRunningInHarmonyOS()) {
    nativeBound = true
    unsubNative = subscribeHarmonyEvent('appStateChange', ({ state }) => {
      if (state === 'active' || state === 'background' || state === 'inactive') {
        transitionTo(state)
      }
    })
    unsubMemoryWarning = subscribeHarmonyEvent('memoryWarning', () => {
      notifyMemoryWarning()
    })
    unsubConnectionRevival = subscribeHarmonyEvent('connectionRevival', (payload) => {
      notifyConnectionRevival(payload)
    })
  }
  if (
    !visibilityBound &&
    typeof document !== 'undefined' &&
    typeof document.addEventListener === 'function'
  ) {
    visibilityBound = true
    if (!nativeBound) {
      currentStateValue = readDocumentState()
    }
    visibilityHandler = () => {
      transitionTo(readDocumentState())
    }
    document.addEventListener('visibilitychange', visibilityHandler, false)
  }
}

export function startHarmonyAppStateBridge(): void {
  ensureBindings()
}

export function getLastHarmonyResumeInfo(): HarmonyConnectionRevivalPayload | null {
  return lastHarmonyResumeInfo
}

export function subscribeHarmonyConnectionRevival(
  listener: RevivalListener
): () => void {
  ensureBindings()
  revivalListeners.add(listener)
  return () => {
    revivalListeners.delete(listener)
  }
}

export class AppState {
  static isAvailable = true

  static get currentState(): HarmonyAppStateStatus {
    ensureBindings()
    return currentStateValue
  }

  static addEventListener(
    type: AppStateEventType,
    handler: AppStateListener
  ): { remove: () => void } {
    ensureBindings()
    let set = listeners.get(type)
    if (!set) {
      set = new Set()
      listeners.set(type, set)
    }
    set.add(handler)
    return {
      remove: () => {
        set?.delete(handler)
      }
    }
  }
}

export function __resetAppStateForTests(): void {
  unsubNative?.()
  unsubNative = null
  unsubMemoryWarning?.()
  unsubMemoryWarning = null
  unsubConnectionRevival?.()
  unsubConnectionRevival = null
  nativeBound = false
  if (
    visibilityBound &&
    visibilityHandler &&
    typeof document !== 'undefined' &&
    typeof document.removeEventListener === 'function'
  ) {
    document.removeEventListener('visibilitychange', visibilityHandler, false)
  }
  visibilityHandler = null
  visibilityBound = false
  listeners.clear()
  revivalListeners.clear()
  lastHarmonyResumeInfo = null
  currentStateValue = 'active'
}

export default AppState
