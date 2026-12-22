import {
  getHarmonyInitialState,
  invokeHarmonyAsync,
  isRunningInHarmonyOS,
  subscribeHarmonyEvent
} from '../bridge/harmony-bridge-client'
import type { HarmonyNetworkState } from '../bridge/harmony-bridge-protocol'

export enum NetworkStateType {
  NONE = 'NONE',
  UNKNOWN = 'UNKNOWN',
  CELLULAR = 'CELLULAR',
  WIFI = 'WIFI',
  BLUETOOTH = 'BLUETOOTH',
  ETHERNET = 'ETHERNET',
  WIMAX = 'WIMAX',
  VPN = 'VPN',
  OTHER = 'OTHER'
}

export interface NetworkState {
  isConnected?: boolean
  isInternetReachable?: boolean
  type?: NetworkStateType
}

function toNetworkState(state: HarmonyNetworkState): NetworkState {
  return {
    isConnected: state.isConnected,
    isInternetReachable: state.isInternetReachable,
    type: (state.type as NetworkStateType) ?? NetworkStateType.UNKNOWN
  }
}

export async function getNetworkStateAsync(): Promise<NetworkState> {
  if (isRunningInHarmonyOS()) {
    try {
      const state = await invokeHarmonyAsync('network.getState', {}, 5000)
      return toNetworkState(state)
    } catch {
      return toNetworkState(getHarmonyInitialState().networkState)
    }
  }
  const online = typeof navigator !== 'undefined' ? navigator.onLine !== false : true
  return {
    isConnected: online,
    isInternetReachable: online,
    type: online ? NetworkStateType.WIFI : NetworkStateType.NONE
  }
}

export async function getIpAddressAsync(): Promise<string> {
  if (isRunningInHarmonyOS()) {
    try {
      const { ip } = await invokeHarmonyAsync('network.getIpAddress', {}, 5000)
      return ip || '0.0.0.0'
    } catch {
      return getHarmonyInitialState().networkState.ipAddress ?? '0.0.0.0'
    }
  }
  return '0.0.0.0'
}

function networkSignature(state: HarmonyNetworkState): string {
  return `${Boolean(state.isConnected)}|${state.isInternetReachable !== false}|${state.type ?? 'UNKNOWN'}|${state.ipAddress ?? ''}`
}

export function addNetworkStateListener(
  listener: (state: NetworkState) => void
): { remove: () => void } {
  if (isRunningInHarmonyOS()) {
    let lastSig = networkSignature(getHarmonyInitialState().networkState)
    const unsubBridge = subscribeHarmonyEvent('networkChange', (state) => {
      const nextSig = networkSignature(state)
      if (nextSig === lastSig) {
        return
      }
      lastSig = nextSig
      listener(toNetworkState(state))
    })
    return { remove: unsubBridge }
  }

  const unsubBridge = subscribeHarmonyEvent('networkChange', (state) => {
    listener(toNetworkState(state))
  })
  if (typeof window !== 'undefined' && typeof window.addEventListener === 'function') {
    const onOnline = () =>
      listener({
        isConnected: true,
        isInternetReachable: true,
        type: NetworkStateType.WIFI
      })
    const onOffline = () =>
      listener({
        isConnected: false,
        isInternetReachable: false,
        type: NetworkStateType.NONE
      })
    window.addEventListener('online', onOnline)
    window.addEventListener('offline', onOffline)
    return {
      remove: () => {
        unsubBridge()
        window.removeEventListener('online', onOnline)
        window.removeEventListener('offline', onOffline)
      }
    }
  }
  return { remove: unsubBridge }
}
