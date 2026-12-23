import nacl from 'tweetnacl'
import { OrcaGzipUtf8Codec } from './orca-gzip-utf8-codec'

// Canonical standard padded base64 decoder matching libsodium's sodium_base64_VARIANT_ORIGINAL
// (rejects whitespace, missing padding, and non-zero unused trailing bits such as 'b2t=').
const BASE64_ALPHABET = 'ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz0123456789+/'
const BASE64_LOOKUP = new Int16Array(128).fill(-1)
for (let i = 0; i < BASE64_ALPHABET.length; i += 1) {
  BASE64_LOOKUP[BASE64_ALPHABET.charCodeAt(i)] = i
}

type NativeFromBase64Fn = (
  value: string,
  options?: { alphabet?: 'base64' | 'base64url'; lastChunkHandling?: 'loose' | 'strict' }
) => Uint8Array<ArrayBuffer>

type NativeToBase64Fn = (options?: {
  alphabet?: 'base64' | 'base64url'
  omitPadding?: boolean
}) => string

function getNativeFromBase64(): NativeFromBase64Fn | null {
  const fn: unknown = Reflect.get(Uint8Array, 'fromBase64')
  return typeof fn === 'function' ? (fn as NativeFromBase64Fn) : null
}

function getNativeToBase64(bytes: Uint8Array): NativeToBase64Fn | null {
  const fn: unknown = Reflect.get(bytes, 'toBase64')
  return typeof fn === 'function' ? (fn as NativeToBase64Fn) : null
}

export function decodeCanonicalBase64ToArrayBuffer(value: string): ArrayBuffer {
  const len = value.length
  if (len === 0) {
    return new ArrayBuffer(0)
  }
  if (len % 4 !== 0) {
    throw new Error('Invalid base64 length')
  }
  let padding = 0
  if (value.charCodeAt(len - 1) === 61 /* '=' */) padding += 1
  if (value.charCodeAt(len - 2) === 61 /* '=' */) padding += 1
  const outLen = (len / 4) * 3 - padding

  const nativeFromBase64 = getNativeFromBase64()
  if (nativeFromBase64) {
    const bytes = nativeFromBase64.call(Uint8Array, value, {
      alphabet: 'base64',
      lastChunkHandling: 'strict'
    })
    // Reject ASCII whitespace that ES2025 fromBase64 skips per spec in O(1).
    if (bytes.byteLength !== outLen) {
      throw new Error('Invalid base64 whitespace')
    }
    return toArrayBuffer(bytes)
  }

  const out = new Uint8Array(new ArrayBuffer(outLen))
  let outPos = 0
  const bodyGroups = padding > 0 ? len - 4 : len

  for (let i = 0; i < bodyGroups; i += 4) {
    const c0 = value.charCodeAt(i)
    const c1 = value.charCodeAt(i + 1)
    const c2 = value.charCodeAt(i + 2)
    const c3 = value.charCodeAt(i + 3)
    const v0 = c0 < 128 ? BASE64_LOOKUP[c0]! : -1
    const v1 = c1 < 128 ? BASE64_LOOKUP[c1]! : -1
    const v2 = c2 < 128 ? BASE64_LOOKUP[c2]! : -1
    const v3 = c3 < 128 ? BASE64_LOOKUP[c3]! : -1
    if (v0 < 0 || v1 < 0 || v2 < 0 || v3 < 0) {
      throw new Error('Invalid base64 character')
    }
    const triple = (v0 << 18) | (v1 << 12) | (v2 << 6) | v3
    out[outPos++] = (triple >>> 16) & 0xff
    out[outPos++] = (triple >>> 8) & 0xff
    out[outPos++] = triple & 0xff
  }

  if (padding > 0) {
    const i = bodyGroups
    const c0 = value.charCodeAt(i)
    const c1 = value.charCodeAt(i + 1)
    const v0 = c0 < 128 ? BASE64_LOOKUP[c0]! : -1
    const v1 = c1 < 128 ? BASE64_LOOKUP[c1]! : -1
    if (v0 < 0 || v1 < 0) {
      throw new Error('Invalid base64 character in tail')
    }
    if (padding === 2) {
      // Unused lower 4 bits of v1 MUST be zero for canonical base64
      if ((v1 & 0x0f) !== 0) {
        throw new Error('Non-canonical base64 padding bits')
      }
      out[outPos++] = (v0 << 2) | (v1 >>> 4)
    } else {
      const c2 = value.charCodeAt(i + 2)
      const v2 = c2 < 128 ? BASE64_LOOKUP[c2]! : -1
      if (v2 < 0 || (v2 & 0x03) !== 0) {
        throw new Error('Non-canonical base64 padding bits')
      }
      const triple = (v0 << 18) | (v1 << 12) | (v2 << 6)
      out[outPos++] = (triple >>> 16) & 0xff
      out[outPos++] = (triple >>> 8) & 0xff
    }
  }

  return out.buffer
}

export function encodeArrayBufferToBase64(buffer: ArrayBuffer): string {
  const bytes = new Uint8Array(buffer)
  if (bytes.byteLength === 0) {
    return ''
  }
  const nativeToBase64 = getNativeToBase64(bytes)
  if (nativeToBase64) {
    return nativeToBase64.call(bytes, { alphabet: 'base64', omitPadding: false })
  }
  if (typeof Buffer !== 'undefined') {
    return Buffer.from(bytes.buffer, bytes.byteOffset, bytes.byteLength).toString('base64')
  }
  let binary = ''
  const chunkSize = 0x8000
  for (let i = 0; i < bytes.byteLength; i += chunkSize) {
    binary += String.fromCharCode(...bytes.subarray(i, i + chunkSize))
  }
  return btoa(binary)
}

function toArrayBuffer(bytes: Uint8Array): ArrayBuffer {
  if (
    bytes.buffer instanceof ArrayBuffer &&
    bytes.byteOffset === 0 &&
    bytes.byteLength === bytes.buffer.byteLength
  ) {
    return bytes.buffer
  }
  const out = new Uint8Array(new ArrayBuffer(bytes.byteLength))
  out.set(bytes)
  return out.buffer
}

/**
 * Provides wire-compatible PairedE2EENativeBindings backed by tweetnacl (XSalsa20-Poly1305 & Curve25519)
 * + fflate gzip/UTF-8 codec so mobile E2EE passes upstream's self-probe identically to native libsodium.
 */
export function loadHarmonyPairedE2EEBindings() {
  return {
    codec: OrcaGzipUtf8Codec,
    sodium: {
      fromBase64: (value: string, _variant: number): ArrayBuffer =>
        decodeCanonicalBase64ToArrayBuffer(value),
      toBase64: (value: ArrayBuffer, _variant: number): string =>
        encodeArrayBufferToBase64(value),
      secretboxOpen: (box: ArrayBuffer, nonce: ArrayBuffer, key: ArrayBuffer): ArrayBuffer => {
        const opened = nacl.secretbox.open(
          new Uint8Array(box),
          new Uint8Array(nonce),
          new Uint8Array(key)
        )
        if (!opened) {
          throw new Error('secretbox authentication failed')
        }
        return toArrayBuffer(opened)
      },
      secretboxSeal: (message: ArrayBuffer, nonce: ArrayBuffer, key: ArrayBuffer): ArrayBuffer => {
        const sealed = nacl.secretbox(
          new Uint8Array(message),
          new Uint8Array(nonce),
          new Uint8Array(key)
        )
        return toArrayBuffer(sealed)
      },
      boxKeyPair: (): { publicKey: ArrayBuffer; secretKey: ArrayBuffer } => {
        const kp = nacl.box.keyPair()
        return {
          publicKey: toArrayBuffer(kp.publicKey),
          secretKey: toArrayBuffer(kp.secretKey)
        }
      }
    }
  }
}
