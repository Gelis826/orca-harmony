/**
 * NaClPrimitives.test.ets · I3 E2EE 原语 spike LocalUnit 用例（验收标准③「L-Unit 四向量全绿」+ ⑤「边界 ≥3」）
 *
 * 向量来源（双独立参照系 · 防自证循环）：
 *   - SHA-256 / HKDF：FIPS 180-4 / RFC 5869 TC1 标准值（node:crypto 独立实算核对过）
 *   - X25519：RFC 7748 向量 1（openssl 独立实算核对过）
 *   - secretbox / legacy bundle：tweetnacl（orcad 同源参照系）确定性 RNG 实跑值
 *   - box.before（HSalsa20 零 nonce）：tweetnacl 实跑值 1b275564…（≠ 裸 X25519 4a5d9d5b… —— 两条都锁）
 * 口径：纯逻辑零设备依赖（hvigor LocalUnit / tools/localunit node 双载体可跑）；
 *   RNG = 注入式确定性源（fill 常量字节）→ 全用例可复现。
 */
import { describe, it, expect } from '@ohos/hypium'
import { NaClPrimitivesArkts } from '../main/ets/protocol/nacl/nacl-primitives'
import { E2eeHandshakeFrames } from '../main/ets/protocol/e2ee/e2ee-handshake-frames'
import { sha256, hmacSha256 } from '../main/ets/protocol/nacl/nacl-sha256'
import { hkdfSha256, deriveV2KeySchedule } from '../main/ets/protocol/nacl/nacl-hkdf'
import { cryptoScalarMult } from '../main/ets/protocol/nacl/nacl-curve25519'
import { boxBeforeNm, secretboxSeal, secretboxOpen } from '../main/ets/protocol/nacl/nacl-secretbox'
import { encodeBase64, decodeBase64, decodeCanonicalBase64 } from '../main/ets/protocol/nacl/nacl-base64'
import { utf8Encode, utf8Decode } from '../main/ets/protocol/nacl/nacl-utf8'
import { concatBytes, equalBytes } from '../main/ets/protocol/nacl/nacl-bytes'
import { RngSource } from '../main/ets/protocol/nacl/nacl-rng'
import { BUNDLE_NAME } from '../main/ets/common/AppInfo'

/** 确定性 RNG 桩（fill 常量字节或种子序列 · 向量复现纪律） */
class FillRng implements RngSource {
  private readonly value: number
  private readonly seed: Uint8Array | null
  constructor(value: number, seed?: Uint8Array) {
    this.value = value
    this.seed = seed !== undefined ? seed : null
  }
  fill(out: Uint8Array, offset: number, length: number): void {
    for (let i = 0; i < length; i++) {
      out[offset + i] = this.seed !== null ? this.seed[i % this.seed.length] : this.value
    }
  }
}

/** hex 工具（断言值以 hex 表达 · 字节序可读性） */
function hex(bytes: Uint8Array): string {
  let out = ''
  for (let i = 0; i < bytes.length; i++) {
    out += (bytes[i] >>> 4).toString(16)
    out += (bytes[i] & 0x0f).toString(16)
  }
  return out
}

function fromHex(value: string): Uint8Array {
  const out = new Uint8Array(value.length >> 1)
  for (let i = 0; i < out.length; i++) {
    out[i] = parseInt(value.substring(i * 2, i * 2 + 2), 16)
  }
  return out
}

// ==== 参考常量（gen-vectors 实算 · 双参照系核对 · 见文件头注） ====
const ALICE_SEED = '77076d0a7318a57d3c16c17251b26645df4c2f87ebc0992ab177fba51db92c2a'
const BOB_SEED = '5dab087e624a8a4b79e17f8b83800ee66f3bb1292618b6fd1c2f8b27ff88e0eb'
const ALICE_PUB = '8520f0098930a754748b7ddcb43ef75a0dbf3a0d26381af4eba4a98eaa9b4e6a'
const BOB_PUB = 'de9edb7d7b7dc1b4d35b61c2ece435373f8343c85b78674dadfc7e146f882b4f'
const X25519_SHARED = '4a5d9d5ba4ce2de1728e3bf480350f25e07e21c947d19e3376f09b3c1e161742'
const BOX_SHARED = '1b27556473e985d462cd51197a9a46c76009549eac6474f206c4ee0844f68389'
const SECRETBOX_CT = 'fcba53f8797bbe494d2ae17a0c464da283a0e3fa5bf3c915e23f26a5316bf100d78c5271731c'
const LEGACY_BUNDLE = '11111111111111111111111111111111111111111111111118f0e4b0cead16f8ee8fbcfbcee00646d6d1df545d065c'
const HKDF_TC1_OKM = '3cb25f25faacd57a90434f64d0362f2a2d2d0a90cf1a5a4c5db02d56ecc4c5bf34007208d5b887185865'

export default function naClPrimitivesTest() {
  describe('NaClPrimitives_向量1_原语往返', () => {
    it('x25519_rfc7748_vector1', 0, () => {
      // RFC 7748 向量 1：scalarMult(aliceSeed, bobPub) = 已知值（openssl 独立核对）
      const q = new Uint8Array(32)
      cryptoScalarMult(q, fromHex(ALICE_SEED), fromHex(BOB_PUB))
      expect(hex(q)).assertEqual(X25519_SHARED)
    })
    it('keypair_base_scalar_mult', 0, () => {
      // generateKeyPair（注入 ALICE_SEED 种子序列 RNG）→ 公钥 = ALICE_PUB（tweetnacl kp.fromSecretKey 同值）
      const prim = new NaClPrimitivesArkts(new FillRng(0, fromHex(ALICE_SEED)))
      const kp = prim.generateKeyPair()
      expect(hex(kp.publicKey)).assertEqual(ALICE_PUB)
      expect(hex(kp.secretKey)).assertEqual(ALICE_SEED)
    })
    it('derive_shared_key_symmetric_tweetnacl_value', 0, () => {
      // box.before 语义（HSalsa20 零 nonce 包裹 X25519）：双向对称 = BOX_SHARED（tweetnacl 实跑值）
      const prim = new NaClPrimitivesArkts(new FillRng(0))
      const alice = prim.deriveSharedKey(fromHex(ALICE_SEED), fromHex(BOB_PUB))
      const bob = prim.deriveSharedKey(fromHex(BOB_SEED), fromHex(ALICE_PUB))
      expect(hex(alice)).assertEqual(BOX_SHARED)
      expect(equalBytes(alice, bob)).assertTrue()
      // 与裸 X25519 值分道（防 HSalsa 层被绕过）
      expect(hex(alice)).assertNotEqual(X25519_SHARED)
    })
    it('secretbox_vector_tweetnacl', 0, () => {
      // 固定 key=0x07*32 / nonce=0x03*24 / msg='orca I3 interop vector' → tweetnacl 实跑密文
      const prim = new NaClPrimitivesArkts(new FillRng(0))
      const ct = prim.sealSecretbox(utf8Encode('orca I3 interop vector'), new Uint8Array(24).fill(3), new Uint8Array(32).fill(7))
      expect(hex(ct)).assertEqual(SECRETBOX_CT)
      const open = prim.openSecretbox(ct, new Uint8Array(24).fill(3), new Uint8Array(32).fill(7))
      expect(open !== null).assertTrue()
      expect(utf8Decode(open !== null ? open : new Uint8Array(0))).assertEqual('orca I3 interop vector')
    })
    it('legacy_text_roundtrip_cjk_emoji', 0, () => {
      // sealLegacyText/openLegacyText 往返（CJK + emoji 多字节码点 · 0x11 固定 nonce）
      const prim = new NaClPrimitivesArkts(new FillRng(0x11))
      const shared = new Uint8Array(32).fill(0x22)
      const text = '互操作判定预跑'
      const frame = prim.sealLegacyText(text, shared)
      const back = prim.openLegacyText(frame, shared)
      expect(back !== null).assertTrue()
      expect(back === text).assertTrue()
    })
    it('legacy_binary_vector_deterministic', 0, () => {
      // sealLegacyBinary 确定性向量（nonce=0x11*24 · shared=BOX_SHARED · msg='orca I3'）= tweetnacl 实跑 bundle
      const prim = new NaClPrimitivesArkts(new FillRng(0x11))
      const shared = fromHex(BOX_SHARED)
      const bundle = prim.sealLegacyBinary(utf8Encode('orca I3'), shared)
      expect(hex(bundle)).assertEqual(LEGACY_BUNDLE)
      const open = prim.openLegacyBinary(bundle, shared)
      expect(open !== null).assertTrue()
      expect(utf8Decode(open !== null ? open : new Uint8Array(0))).assertEqual('orca I3')
    })
    it('secretbox_tampered_mac_null', 0, () => {
      // MAC 篡改 → open = null（fail-closed · 不出明文）
      const prim = new NaClPrimitivesArkts(new FillRng(0))
      const key = new Uint8Array(32).fill(5)
      const nonce = new Uint8Array(24).fill(6)
      const ct = prim.sealSecretbox(utf8Encode('hello'), nonce, key)
      const tampered = new Uint8Array(ct)
      tampered[0] ^= 0xff
      expect(prim.openSecretbox(tampered, nonce, key)).assertNull()
    })
  })

  describe('NaClPrimitives_向量2_base64_canonical', () => {
    it('roundtrip_standard_alphabet', 0, () => {
      // 期望值 = node Buffer 独立验算锚（'000102feff807f' ↔ 'AAEC/v+Afw=='）
      const bytes = fromHex('000102feff807f')
      const encoded = encodeBase64(bytes)
      expect(encoded).assertEqual('AAEC/v+Afw==')
      const decoded = decodeBase64(encoded)
      expect(hex(decoded)).assertEqual('000102feff807f')
    })
    it('canonical_accept', 0, () => {
      // canonical 形态（标准字母表 + 正确填充）→ 非 null 且值正确
      const strict = decodeCanonicalBase64('AAEC/v+Afw==')
      expect(strict !== null).assertTrue()
      expect(hex(strict !== null ? strict : new Uint8Array(0))).assertEqual('000102feff807f')
    })
    it('public_key_base64_roundtrip', 0, () => {
      const prim = new NaClPrimitivesArkts(new FillRng(0))
      const pub = fromHex(ALICE_PUB)
      const b64 = prim.publicKeyToBase64(pub)
      expect(prim.publicKeyFromBase64(b64)).assertEqual(pub)
    })
  })

  describe('NaClPrimitives_边界用例', () => {
    it('boundary_1_canonical_rejects_missing_padding', 0, () => {
      // 边界①a：缺填充 'QQ'（len%4≠0）→ null（宽容版 decodeBase64 同输入不抛 = 语义分界锁）
      expect(decodeCanonicalBase64('QQ')).assertNull()
      const lenient = decodeBase64('QQ')
      expect(hex(lenient)).assertEqual('41')
    })
    it('boundary_2_canonical_rejects_whitespace', 0, () => {
      // 边界①b：含空白 'QQ ='（字母表外字符 · 长度恰 4 逃过 %4 闸）→ null
      expect(decodeCanonicalBase64('QQ =')).assertNull()
      // 内嵌换行同拒
      expect(decodeCanonicalBase64('QQ\nQQ=')).assertNull()
    })
    it('boundary_3_canonical_rejects_stray_bits', 0, () => {
      // 边界①c：填充杂位 'AR=='（'R'=17 · 17&0x0f≠0 → 末 sextet 低位非零）→ null
      expect(decodeCanonicalBase64('AR==')).assertNull()
      // 单填充杂位 'ARB='（'B'=1 · 1&0x03≠0）→ null
      expect(decodeCanonicalBase64('ARB=')).assertNull()
    })
    it('boundary_4_empty_keypair_zero_seed', 0, () => {
      // 边界②：空/全零 keypair —— RNG 全零 → generateKeyPair 确定性输出（tweetnacl 同值）且往返自洽
      const prim = new NaClPrimitivesArkts(new FillRng(0))
      const kp = prim.generateKeyPair()
      expect(hex(kp.publicKey)).assertEqual('2fe57da347cd62431528daac5fbb290730fff684afc4cfc2ed90995f58cb3b74')
      const other = new NaClPrimitivesArkts(new FillRng(9))
      const kp2 = other.generateKeyPair()
      const sharedAB = prim.deriveSharedKey(kp.secretKey, kp2.publicKey)
      const sharedBA = other.deriveSharedKey(kp2.secretKey, kp.publicKey)
      expect(equalBytes(sharedAB, sharedBA)).assertTrue()
    })
    it('boundary_5_oversize_input', 0, () => {
      // 边界③：超长输入 —— 64KB 明文往返（secretbox 分块流 + MAC 全量）+ HKDF 96 字节展开上限内
      const prim = new NaClPrimitivesArkts(new FillRng(0x33))
      const big = new Uint8Array(65536)
      for (let i = 0; i < big.length; i++) {
        big[i] = i & 0xff
      }
      const sealed = prim.sealSecretbox(big, new Uint8Array(24).fill(0x44), new Uint8Array(32).fill(0x55))
      const opened = prim.openSecretbox(sealed, new Uint8Array(24).fill(0x44), new Uint8Array(32).fill(0x55))
      expect(opened !== null).assertTrue()
      expect(equalBytes(opened !== null ? opened : new Uint8Array(0), big)).assertTrue()
      // canonical base64 上限参数（防超大帧探测）
      const huge = encodeBase64(big)
      expect(decodeCanonicalBase64(huge, 1024)).assertNull()
      expect(decodeCanonicalBase64(huge) !== null).assertTrue()
    })
    it('boundary_6_short_frame_null', 0, () => {
      // 边界④：过短帧 —— openLegacyText/openLegacyBinary 长度不足 = null（不抛）
      const prim = new NaClPrimitivesArkts(new FillRng(0))
      const shared = new Uint8Array(32).fill(1)
      expect(prim.openLegacyText('AA==', shared)).assertNull()
      expect(prim.openLegacyBinary(new Uint8Array(10), shared)).assertNull()
    })
  })

  describe('NaClPrimitives_SHA256_HKDF_v2调度', () => {
    it('sha256_fips_vectors', 0, () => {
      expect(hex(sha256(new Uint8Array(0)))).assertEqual('e3b0c44298fc1c149afbf4c8996fb92427ae41e4649b934ca495991b7852b855')
      expect(hex(sha256(utf8Encode('abc')))).assertEqual('ba7816bf8f01cfea414140de5dae2223b00361a396177a9cb410ff61f20015ad')
    })
    it('hmac_sha256_rfc4231_case1', 0, () => {
      // RFC 4231 测试用例 1：key=0x0b*20 · data='Hi There'
      const mac = hmacSha256(new Uint8Array(20).fill(0x0b), utf8Encode('Hi There'))
      expect(hex(mac)).assertEqual('b0344c61d8db38535ca8afceaf0bf12b881dc200c9833da726e9376c2e32cff7')
    })
    it('hkdf_rfc5869_tc1', 0, () => {
      // RFC 5869 A.1：ikm=0x0b*22 · salt=000102..0c · info=f0f1..f9 · L=42
      const ikm = new Uint8Array(22).fill(0x0b)
      const salt = fromHex('000102030405060708090a0b0c')
      const info = fromHex('f0f1f2f3f4f5f6f7f8f9')
      const okm = hkdfSha256(ikm, salt, info, 42)
      expect(hex(okm)).assertEqual(HKDF_TC1_OKM)
    })
    it('v2_key_schedule_shape_and_determinism', 0, () => {
      // v2 调度（互操作面的 key schedule 件）：形状（32/32/32/32）+ 确定性 + 输入敏感
      const args = {
        sharedSecret: fromHex(BOX_SHARED),
        transcript: utf8Encode('i3-spike-transcript'),
        clientNonce: new Uint8Array(32).fill(0xa1),
        desktopNonce: new Uint8Array(32).fill(0xb2)
      }
      const k1 = deriveV2KeySchedule(args)
      const k2 = deriveV2KeySchedule(args)
      expect(k1.mobileToDesktopKey.length).assertEqual(32)
      expect(k1.desktopToMobileKey.length).assertEqual(32)
      expect(k1.sessionId.length).assertEqual(32)
      expect(k1.transcriptHash.length).assertEqual(32)
      expect(hex(k1.mobileToDesktopKey)).assertEqual(hex(k2.mobileToDesktopKey))
      expect(hex(k1.sessionId)).assertEqual(hex(k2.sessionId))
      const changed = {
        sharedSecret: fromHex(BOX_SHARED),
        transcript: utf8Encode('i3-spike-transcript-2'),
        clientNonce: new Uint8Array(32).fill(0xa1),
        desktopNonce: new Uint8Array(32).fill(0xb2)
      }
      const k3 = deriveV2KeySchedule(changed)
      expect(hex(k3.mobileToDesktopKey) === hex(k1.mobileToDesktopKey)).assertFalse()
    })
  })

  describe('NaClPrimitives_UTF8_握手帧', () => {
    it('utf8_roundtrip_multibyte', 0, () => {
      const text = 'Orca 鸿蒙移动端 éü中'
      expect(utf8Decode(utf8Encode(text))).assertEqual(text)
      // 已知编码值锁（'A' = 0x41 · U+00E9 = 0xC3 0xA9 · U+4E2D = 0xE4 0xB8 0xAD）
      expect(hex(utf8Encode('Aé中'))).assertEqual('41c3a9e4b8ad')
    })
    it('handshake_frames_hello_seal_open', 0, () => {
      // 握手帧序列件：hello 构造 + sealed 帧封拆往返（e2ee_auth 帧面 同款）
      const prim = new NaClPrimitivesArkts(new FillRng(0x11))
      const frames = new E2eeHandshakeFrames()
      const hello = frames.buildHello(prim.publicKeyToBase64(fromHex(ALICE_PUB)))
      expect(frames.parseType(hello)).assertEqual('e2ee_hello')
      expect(frames.parseHelloPublicKeyB64(hello)).assertEqual(prim.publicKeyToBase64(fromHex(ALICE_PUB)))
      const shared = fromHex(BOX_SHARED)
      const sealed = frames.sealPayload(prim, JSON.stringify({ type: 'e2ee_auth', deviceToken: 'tok' }), shared)
      const open = frames.openPayload(prim, sealed, shared)
      expect(open !== null).assertTrue()
      const parsed = JSON.parse(open !== null ? open : '{}') as Record<string, string>
      expect(parsed['type']).assertEqual('e2ee_auth')
      expect(parsed['deviceToken']).assertEqual('tok')
    })
  })

  describe('BundleName_三处一致断言', () => {
    it('bundle_name_stamp', 0, () => {
      // 钢印值锁：代码侧单一事实源 = AppInfo.BUNDLE_NAME
      expect(BUNDLE_NAME).assertEqual('ai.assistant.orca')
    })
  })
}