import {
  receiveBinaryAsBase64 as upstreamReceiveBinaryAsBase64,
  websocketPayloadToUint8,
  websocketPayloadToUint8Sync,
  websocketPayloadToUint8SyncOrAsync
} from '../../../orca-upstream/mobile/src/transport/encryption/websocket-payload-bytes'

export { websocketPayloadToUint8, websocketPayloadToUint8Sync, websocketPayloadToUint8SyncOrAsync }

/**
 * Ensures ArkWeb/Chromium delivers binary WebSocket frames directly as `ArrayBuffer` instead of
 * defaulting to `Blob`, eliminating per-frame async `blob.arrayBuffer()` decoding and inbound
 * Promise queue stalls on direct LAN / Tailscale connections.
 */
export function receiveBinaryAsBase64(socket: WebSocket): WebSocket {
  try {
    if ('binaryType' in socket && socket.binaryType !== 'arraybuffer') {
      socket.binaryType = 'arraybuffer'
    }
  } catch {
    // Ignore read-only/mock socket implementations
  }
  return upstreamReceiveBinaryAsBase64(socket)
}
