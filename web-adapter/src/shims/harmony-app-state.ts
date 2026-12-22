import { emitPageAppInactive } from '../../../orca-upstream/mobile/src/mobile-web-shell/bridge/page-lifecycle/bridge-app-inactive'
import {
  isRunningInHarmonyOS,
  subscribeHarmonyEvent
} from '../bridge/harmony-bridge-client'

export type HarmonyAppStateStatus = 'active' | 'background' | 'inactive'
type AppStateEventType = 'change' | 'memoryWarning'
type AppStateListener = (nextState: HarmonyAppStateStatus) => void

const listeners = new Map<AppStateEventType, Set<AppStateListener>>()
let currentStateValue: HarmonyAppStateStatus = 'active'
let nativeBound = false
let visibilityBound = false
let unsubNative: (() => void) | null = null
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

function ensureBindings(): void {
  if (!nativeBound && isRunningInHarmonyOS()) {
    nativeBound = true
    unsubNative = subscribeHarmonyEvent('appStateChange', ({ state }) => {
      if (state === 'active' || state === 'background' || state === 'inactive') {
        transitionTo(state)
      }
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
  currentStateValue = 'active'
}

export default AppState
