import type { RelayClientPlatform } from '../../../orca-upstream/src/shared/remote-runtime/relay/client/relay-client-platform'
import { createMobileRelayClientPlatform as upstreamCreateMobileRelayClientPlatform } from '../../../orca-upstream/mobile/src/transport/encryption/mobile-relay-client-platform'

/**
 * Browser/ArkWeb WebSocket factory for Relay sessions.
 * Setting `binaryType = 'arraybuffer'` avoids per-frame async `Blob.arrayBuffer()` decoding
 * on Chromium/ArkWeb while preserving standard in-band `relay-auth` handshake compatibility.
 */
function createHarmonyBrowserRelayWebSocket(
  url: string,
  _headers?: Record<string, string>
): WebSocket {
  const socket = new WebSocket(url)
  socket.binaryType = 'arraybuffer'
  return socket
}

export function createMobileRelayClientPlatform(
  createSocket?: (url: string, headers?: Record<string, string>) => WebSocket
): RelayClientPlatform {
  return upstreamCreateMobileRelayClientPlatform(
    createSocket ?? createHarmonyBrowserRelayWebSocket
  )
}

export const MOBILE_RELAY_CLIENT_PLATFORM: RelayClientPlatform =
  createMobileRelayClientPlatform()
