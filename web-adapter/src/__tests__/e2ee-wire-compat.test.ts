import { describe, expect, it } from 'vitest'
import { gzipSync } from 'fflate'
import nacl from 'tweetnacl'
import {
  pairedE2EENativeCodec,
  providePairedE2EENativeBindings
} from '../../../orca-upstream/mobile/src/transport/encryption/paired-e2ee-native-codec'
import * as e2ee from '../../../orca-upstream/mobile/src/transport/encryption/e2ee'
import { MOBILE_PAIRED_E2EE_PRIMITIVES } from '../../../orca-upstream/mobile/src/transport/encryption/mobile-paired-e2ee-primitives'
import { derivePairedE2EEV2KeySchedule } from '../../../orca-upstream/src/shared/remote-runtime/e2ee/paired-e2ee-v2-key-schedule'
import { loadHarmonyPairedE2EEBindings } from '../shims/paired-e2ee-web-bindings'
import { OrcaGzipUtf8Codec } from '../shims/orca-gzip-utf8-codec'
import {
  AESEncryptionKey,
  AESKeySize,
  AESSealedData,
  CryptoDigestAlgorithm,
  aesDecryptAsync,
  aesEncryptAsync,
  digestStringAsync
} from '../shims/expo-crypto'

describe('E2EE & Crypto Wire Compatibility (HarmonyOS <-> Desktop Orca)', () => {
  it('passes upstream pairedE2EENativeCodec self-probe (XSalsa20-Poly1305 + canonical base64 + gzip + UTF-8)', () => {
    providePairedE2EENativeBindings(loadHarmonyPairedE2EEBindings)
    const codec = pairedE2EENativeCodec()
    expect(codec).not.toBeNull()
    expect(codec!.decodeBase64('b2s=')).toEqual(new Uint8Array([111, 107]))
    // Non-canonical trailing padding bits MUST be rejected
    expect(codec!.decodeBase64('b2t=')).toBeNull()
    expect(codec!.encodeBase64(new Uint8Array([111, 107]))).toBe('b2s=')
  })

  it('performs Curve25519 key exchange and legacy text/binary NaCl framing identically to desktop', () => {
    const mobileKp = e2ee.generateKeyPair()
    const desktopKp = nacl.box.keyPair()

    const mobileShared = e2ee.deriveSharedKey(mobileKp.secretKey, desktopKp.publicKey)
    const desktopShared = nacl.box.before(mobileKp.publicKey, desktopKp.secretKey)
    expect(mobileShared).toEqual(desktopShared)

    const payload = JSON.stringify({ jsonrpc: '2.0', method: 'status.get', id: 1, zh: '你好鸿蒙' })
    const encryptedText = e2ee.encrypt(payload, mobileShared)
    expect(e2ee.decrypt(encryptedText, desktopShared)).toBe(payload)

    // Tampered ciphertext must fail authentication
    const rawBundle = e2ee.encryptBytes(new TextEncoder().encode('secret-frame'), mobileShared)
    expect(e2ee.decryptBytes(rawBundle, desktopShared)).toEqual(
      new TextEncoder().encode('secret-frame')
    )
    const tampered = new Uint8Array(rawBundle)
    tampered[tampered.length - 1] = tampered[tampered.length - 1]! ^ 0xff
    expect(e2ee.decryptBytes(tampered, desktopShared)).toBeNull()
  })

  it('derives E2EE v2 key schedule and seals/opens secretbox frames compatible with tweetnacl', () => {
    providePairedE2EENativeBindings(loadHarmonyPairedE2EEBindings)
    const kpA = MOBILE_PAIRED_E2EE_PRIMITIVES.generateKeyPair()
    const kpB = MOBILE_PAIRED_E2EE_PRIMITIVES.generateKeyPair()
    const shared = MOBILE_PAIRED_E2EE_PRIMITIVES.deriveSharedKey(kpA.secretKey, kpB.publicKey)

    const schedule = derivePairedE2EEV2KeySchedule({
      sharedSecret: shared,
      transcript: new TextEncoder().encode('orca-harmony-handshake-transcript'),
      clientNonce: new Uint8Array(32).fill(7),
      desktopNonce: new Uint8Array(32).fill(9)
    })
    expect(schedule.mobileToDesktopKey.byteLength).toBe(32)
    expect(schedule.desktopToMobileKey.byteLength).toBe(32)
    expect(schedule.sessionId.byteLength).toBe(32)

    const nonce = new Uint8Array(24)
    nonce[0] = 42
    const plaintext = new TextEncoder().encode('{"type":"terminal.data","chunk":"ls -la\\r\\n"}')
    const sealSecretbox = MOBILE_PAIRED_E2EE_PRIMITIVES.sealSecretbox!
    const openSecretbox = MOBILE_PAIRED_E2EE_PRIMITIVES.openSecretbox!
    const box = sealSecretbox(plaintext, nonce, schedule.mobileToDesktopKey)
    // Open directly with raw tweetnacl (simulating desktop)
    const openedByDesktop = nacl.secretbox.open(box, nonce, schedule.mobileToDesktopKey)
    expect(openedByDesktop).toEqual(plaintext)
    // Open via mobile primitives
    const openedByMobile = openSecretbox(box, nonce, schedule.mobileToDesktopKey)
    expect(openedByMobile).toEqual(plaintext)
  })

  it('inflates gzipped RPC frames and enforces strict UTF-8 decoding (no BOM, valid UTF-8)', () => {
    const sample = 'Orca HarmonyOS NEXT 终端压缩测试 🚀'
    const encoded = new TextEncoder().encode(sample)
    const gz = gzipSync(encoded)

    const inflated = OrcaGzipUtf8Codec.gunzip(gz, 1024)
    expect(OrcaGzipUtf8Codec.decodeUtf8(inflated)).toBe(sample)

    // Output cap enforced
    const truncated = OrcaGzipUtf8Codec.gunzip(gz, 4)
    expect(truncated.byteLength).toBe(4)

    // Invalid gzip header throws
    expect(() => OrcaGzipUtf8Codec.gunzip(new Uint8Array([1, 2, 3, 4]), 64)).toThrow()

    // Leading UTF-8 BOM returns null
    const withBom = new Uint8Array([0xef, 0xbb, 0xbf, 0x6f, 0x6b])
    expect(OrcaGzipUtf8Codec.decodeUtf8(withBom)).toBeNull()

    // Ill-formed UTF-8 returns null
    expect(OrcaGzipUtf8Codec.decodeUtf8(new Uint8Array([0xff, 0xfe]))).toBeNull()
  })

  it('implements expo-crypto AES-256-GCM sealing with AAD binding and SHA-256 digest', async () => {
    const key = await AESEncryptionKey.generate(AESKeySize.AES256)
    const hex = await key.encoded('hex')
    expect(hex.length).toBe(64)
    const reimported = await AESEncryptionKey.import(hex, 'hex')

    const aad = new TextEncoder().encode('host-1\0draft\0composer')
    const base64Payload = Buffer.from('Hello encrypted device store', 'utf8').toString('base64')
    const sealed = await aesEncryptAsync(base64Payload, reimported, { additionalData: aad })
    const combined = sealed.combined()

    const decrypted = await aesDecryptAsync(AESSealedData.fromCombined(combined), reimported, {
      output: 'base64',
      additionalData: aad
    })
    expect(decrypted).toBe(base64Payload)

    // Wrong AAD must fail GCM tag authentication
    const wrongAad = new TextEncoder().encode('host-2\0draft\0composer')
    await expect(
      aesDecryptAsync(AESSealedData.fromCombined(combined), reimported, {
        output: 'base64',
        additionalData: wrongAad
      })
    ).rejects.toThrow()

    // SHA-256 digest check against known test vector ("abc")
    const shaHex = await digestStringAsync(CryptoDigestAlgorithm.SHA256, 'abc')
    expect(shaHex).toBe('ba7816bf8f01cfea414140de5dae2223b00361a396177a9cb410ff61f20015ad')
  })
})
