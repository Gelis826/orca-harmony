import { sha256 } from '@noble/hashes/sha256'

export enum CryptoDigestAlgorithm {
  SHA1 = 'SHA-1',
  SHA256 = 'SHA-256',
  SHA384 = 'SHA-384',
  SHA512 = 'SHA-512',
  MD2 = 'MD2',
  MD4 = 'MD4',
  MD5 = 'MD5'
}

export enum CryptoEncoding {
  HEX = 'hex',
  BASE64 = 'base64'
}

export enum AESKeySize {
  AES128 = 128,
  AES192 = 192,
  AES256 = 256
}

const GCM_IV_LENGTH = 12
const GCM_TAG_LENGTH = 16

function getCryptoObj(): Crypto {
  if (typeof globalThis.crypto !== 'undefined' && typeof globalThis.crypto.getRandomValues === 'function') {
    return globalThis.crypto
  }
  throw new Error('[expo-crypto shim] Web Crypto API is unavailable')
}

export function getRandomValues<T extends ArrayBufferView>(array: T): T {
  return getCryptoObj().getRandomValues(array as unknown as Uint8Array<ArrayBuffer>) as unknown as T
}

export function getRandomBytes(byteCount: number): Uint8Array {
  const bytes = new Uint8Array(byteCount)
  return getRandomValues(bytes)
}

export async function getRandomBytesAsync(byteCount: number): Promise<Uint8Array> {
  return getRandomBytes(byteCount)
}

export function randomUUID(): string {
  const cryptoObj = getCryptoObj()
  if (typeof cryptoObj.randomUUID === 'function') {
    return cryptoObj.randomUUID()
  }
  const bytes = getRandomBytes(16)
  bytes[6] = (bytes[6]! & 0x0f) | 0x40
  bytes[8] = (bytes[8]! & 0x3f) | 0x80
  const hex = bytesToHex(bytes)
  return `${hex.slice(0, 8)}-${hex.slice(8, 12)}-${hex.slice(12, 16)}-${hex.slice(16, 20)}-${hex.slice(20)}`
}

function bytesToHex(bytes: Uint8Array): string {
  let out = ''
  for (let i = 0; i < bytes.length; i += 1) {
    out += bytes[i]!.toString(16).padStart(2, '0')
  }
  return out
}

function hexToBytes(hex: string): Uint8Array {
  const normalized = hex.trim()
  if (normalized.length % 2 !== 0 || !/^[0-9a-fA-F]*$/.test(normalized)) {
    throw new Error('Invalid hex string')
  }
  const out = new Uint8Array(normalized.length / 2)
  for (let i = 0; i < out.length; i += 1) {
    out[i] = Number.parseInt(normalized.slice(i * 2, i * 2 + 2), 16)
  }
  return out
}

function bytesToBase64(bytes: Uint8Array): string {
  if (typeof Buffer !== 'undefined') {
    return Buffer.from(bytes.buffer, bytes.byteOffset, bytes.byteLength).toString('base64')
  }
  let binary = ''
  const chunkSize = 0x8000
  for (let i = 0; i < bytes.length; i += chunkSize) {
    binary += String.fromCharCode(...bytes.subarray(i, i + chunkSize))
  }
  return btoa(binary)
}

function base64ToBytes(b64: string): Uint8Array {
  if (typeof Buffer !== 'undefined') {
    const buf = Buffer.from(b64, 'base64')
    return new Uint8Array(buf.buffer, buf.byteOffset, buf.byteLength)
  }
  const binary = atob(b64)
  const out = new Uint8Array(binary.length)
  for (let i = 0; i < binary.length; i += 1) {
    out[i] = binary.charCodeAt(i)
  }
  return out
}

function toArrayBuffer(view: ArrayBufferView): ArrayBuffer {
  const copy = new Uint8Array(view.byteLength)
  copy.set(new Uint8Array(view.buffer, view.byteOffset, view.byteLength))
  return copy.buffer
}

export async function digest(
  algorithm: CryptoDigestAlgorithm | string,
  data: BufferSource
): Promise<ArrayBuffer> {
  const bytes =
    data instanceof ArrayBuffer
      ? new Uint8Array(data)
      : new Uint8Array(data.buffer, data.byteOffset, data.byteLength)

  if (algorithm === CryptoDigestAlgorithm.SHA256 || algorithm === 'SHA-256') {
    const hash = sha256(bytes)
    return toArrayBuffer(hash)
  }

  const subtle = getCryptoObj().subtle
  if (!subtle) {
    throw new Error(`[expo-crypto shim] crypto.subtle unavailable for ${algorithm}`)
  }
  return subtle.digest(algorithm, toArrayBuffer(bytes))
}

export async function digestStringAsync(
  algorithm: CryptoDigestAlgorithm | string,
  data: string,
  options?: { encoding?: CryptoEncoding }
): Promise<string> {
  const encoded = new TextEncoder().encode(data)
  const hashBuffer = await digest(algorithm, encoded)
  const hashBytes = new Uint8Array(hashBuffer)
  if (options?.encoding === CryptoEncoding.BASE64) {
    return bytesToBase64(hashBytes)
  }
  return bytesToHex(hashBytes)
}

export class AESEncryptionKey {
  readonly rawBytes: Uint8Array
  readonly size: number

  private constructor(rawBytes: Uint8Array) {
    this.rawBytes = rawBytes
    this.size = rawBytes.byteLength * 8
  }

  static async generate(size: AESKeySize = AESKeySize.AES256): Promise<AESEncryptionKey> {
    const byteLength = size / 8
    return new AESEncryptionKey(getRandomBytes(byteLength))
  }

  static async import(
    input: string | Uint8Array,
    encoding: 'hex' | 'base64' = 'hex'
  ): Promise<AESEncryptionKey> {
    const raw =
      input instanceof Uint8Array
        ? new Uint8Array(input)
        : encoding === 'base64'
          ? base64ToBytes(input)
          : hexToBytes(input)
    if (raw.byteLength !== 16 && raw.byteLength !== 24 && raw.byteLength !== 32) {
      throw new Error(`Invalid AES key length: ${raw.byteLength} bytes`)
    }
    return new AESEncryptionKey(raw)
  }

  async encoded(encoding: 'hex' | 'base64' = 'hex'): Promise<string> {
    return encoding === 'base64' ? bytesToBase64(this.rawBytes) : bytesToHex(this.rawBytes)
  }

  async bytes(): Promise<Uint8Array> {
    return new Uint8Array(this.rawBytes)
  }
}

export class AESSealedData {
  private readonly combinedBytes: Uint8Array

  private constructor(combinedBytes: Uint8Array) {
    this.combinedBytes = combinedBytes
  }

  static fromCombined(bytes: Uint8Array | string): AESSealedData {
    const raw = typeof bytes === 'string' ? base64ToBytes(bytes) : new Uint8Array(bytes)
    if (raw.byteLength < GCM_IV_LENGTH + GCM_TAG_LENGTH) {
      throw new Error('AESSealedData combined payload is too short')
    }
    return new AESSealedData(raw)
  }

  static fromParts(iv: Uint8Array, ciphertext: Uint8Array, tag?: Uint8Array): AESSealedData {
    const tagLen = tag ? tag.byteLength : 0
    const out = new Uint8Array(iv.byteLength + ciphertext.byteLength + tagLen)
    out.set(iv, 0)
    out.set(ciphertext, iv.byteLength)
    if (tag) {
      out.set(tag, iv.byteLength + ciphertext.byteLength)
    }
    return new AESSealedData(out)
  }

  combined(): Uint8Array {
    return new Uint8Array(this.combinedBytes)
  }

  iv(): Uint8Array {
    return this.combinedBytes.slice(0, GCM_IV_LENGTH)
  }

  ciphertextWithTag(): Uint8Array {
    return this.combinedBytes.slice(GCM_IV_LENGTH)
  }
}

export interface AESEncryptOptions {
  nonce?: Uint8Array
  additionalData?: Uint8Array | string
}

export interface AESDecryptOptions {
  output?: 'bytes' | 'base64'
  additionalData?: Uint8Array | string
}

function normalizeAdditionalData(ad?: Uint8Array | string): ArrayBuffer | undefined {
  if (ad === undefined) {
    return undefined
  }
  const bytes = typeof ad === 'string' ? base64ToBytes(ad) : ad
  return toArrayBuffer(bytes)
}

const CRYPTO_KEY_CACHE_MAX_ENTRIES = 32
let cachedSubtleRef: SubtleCrypto | null = null
let instanceCryptoKeyCache = new WeakMap<AESEncryptionKey, Promise<CryptoKey>>()
const fingerprintCryptoKeyCache = new Map<string, Promise<CryptoKey>>()

function ensureCryptoKeyCacheSubtle(subtle: SubtleCrypto): void {
  if (cachedSubtleRef !== subtle) {
    cachedSubtleRef = subtle
    instanceCryptoKeyCache = new WeakMap<AESEncryptionKey, Promise<CryptoKey>>()
    fingerprintCryptoKeyCache.clear()
  }
}

function fingerprintKeyBytes(rawBytes: Uint8Array): string {
  return bytesToHex(sha256(rawBytes))
}

function getOrImportAesGcmKey(subtle: SubtleCrypto, key: AESEncryptionKey): Promise<CryptoKey> {
  ensureCryptoKeyCacheSubtle(subtle)
  const byInstance = instanceCryptoKeyCache.get(key)
  if (byInstance) {
    return byInstance
  }
  const fp = fingerprintKeyBytes(key.rawBytes)
  const byFingerprint = fingerprintCryptoKeyCache.get(fp)
  if (byFingerprint) {
    // Refresh LRU recency
    fingerprintCryptoKeyCache.delete(fp)
    fingerprintCryptoKeyCache.set(fp, byFingerprint)
    instanceCryptoKeyCache.set(key, byFingerprint)
    return byFingerprint
  }
  const imported = subtle
    .importKey('raw', toArrayBuffer(key.rawBytes), { name: 'AES-GCM' }, false, [
      'encrypt',
      'decrypt'
    ])
    .catch((err) => {
      // Never poison caches on transient WebCrypto failure
      if (cachedSubtleRef === subtle) {
        instanceCryptoKeyCache.delete(key)
        fingerprintCryptoKeyCache.delete(fp)
      }
      throw err
    })
  instanceCryptoKeyCache.set(key, imported)
  fingerprintCryptoKeyCache.set(fp, imported)
  while (fingerprintCryptoKeyCache.size > CRYPTO_KEY_CACHE_MAX_ENTRIES) {
    const oldestKey = fingerprintCryptoKeyCache.keys().next().value
    if (oldestKey === undefined) {
      break
    }
    fingerprintCryptoKeyCache.delete(oldestKey)
  }
  return imported
}

export function __getCryptoKeyCacheSizeForTests(): number {
  return fingerprintCryptoKeyCache.size
}

export function __resetCryptoKeyCacheForTests(): void {
  cachedSubtleRef = null
  instanceCryptoKeyCache = new WeakMap<AESEncryptionKey, Promise<CryptoKey>>()
  fingerprintCryptoKeyCache.clear()
}

export async function aesEncryptAsync(
  plaintext: string | Uint8Array,
  key: AESEncryptionKey,
  options?: AESEncryptOptions
): Promise<AESSealedData> {
  const subtle = getCryptoObj().subtle
  if (!subtle) {
    throw new Error('[expo-crypto shim] crypto.subtle unavailable for AES-GCM')
  }
  const plainBytes = typeof plaintext === 'string' ? base64ToBytes(plaintext) : plaintext
  const iv = options?.nonce ? new Uint8Array(options.nonce) : getRandomBytes(GCM_IV_LENGTH)
  const cryptoKey = await getOrImportAesGcmKey(subtle, key)
  const aad = normalizeAdditionalData(options?.additionalData)
  const encryptedBuf = await subtle.encrypt(
    {
      name: 'AES-GCM',
      iv: toArrayBuffer(iv),
      tagLength: GCM_TAG_LENGTH * 8,
      ...(aad ? { additionalData: aad } : {})
    },
    cryptoKey,
    toArrayBuffer(plainBytes)
  )
  return AESSealedData.fromParts(iv, new Uint8Array(encryptedBuf))
}

export async function aesDecryptAsync(
  sealedData: AESSealedData,
  key: AESEncryptionKey,
  options?: AESDecryptOptions & { output: 'base64' }
): Promise<string>
export async function aesDecryptAsync(
  sealedData: AESSealedData,
  key: AESEncryptionKey,
  options?: AESDecryptOptions & { output?: 'bytes' }
): Promise<Uint8Array>
export async function aesDecryptAsync(
  sealedData: AESSealedData,
  key: AESEncryptionKey,
  options?: AESDecryptOptions
): Promise<string | Uint8Array> {
  const subtle = getCryptoObj().subtle
  if (!subtle) {
    throw new Error('[expo-crypto shim] crypto.subtle unavailable for AES-GCM')
  }
  const cryptoKey = await getOrImportAesGcmKey(subtle, key)
  const aad = normalizeAdditionalData(options?.additionalData)
  const decryptedBuf = await subtle.decrypt(
    {
      name: 'AES-GCM',
      iv: toArrayBuffer(sealedData.iv()),
      tagLength: GCM_TAG_LENGTH * 8,
      ...(aad ? { additionalData: aad } : {})
    },
    cryptoKey,
    toArrayBuffer(sealedData.ciphertextWithTag())
  )
  const plainBytes = new Uint8Array(decryptedBuf)
  if (options?.output === 'base64') {
    return bytesToBase64(plainBytes)
  }
  return plainBytes
}
