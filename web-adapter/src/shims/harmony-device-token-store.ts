import {
  deletePairingKeychainItem,
  readPairingKeychainItem,
  writePairingKeychainItem
} from '../../../orca-upstream/mobile/src/host-credentials/pairing-keychain'

const TOKEN_KEY_PREFIX = 'orca.host-token.'

function tokenKey(hostId: string): string {
  return `${TOKEN_KEY_PREFIX}${hostId}`
}

/**
 * Always persists host device tokens through `pairing-keychain` -> `expo-secure-store` shim,
 * which routes to HarmonyOS AssetStore / Encrypted Preferences on HarmonyOS NEXT.
 */
export async function readHostDeviceToken(hostId: string): Promise<string | null> {
  return readPairingKeychainItem(tokenKey(hostId))
}

export async function writeHostDeviceToken(hostId: string, token: string): Promise<void> {
  await writePairingKeychainItem(tokenKey(hostId), token)
}

export async function deleteHostDeviceToken(hostId: string): Promise<void> {
  await deletePairingKeychainItem(tokenKey(hostId))
}
