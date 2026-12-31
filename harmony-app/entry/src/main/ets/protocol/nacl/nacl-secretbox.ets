/**
 * nacl-secretbox · XSalsa20-Poly1305 secretbox/box（tweetnacl nacl.secretbox/nacl.box 同构移植）
 *
 * 消费方：nacl-primitives 15 项中的 sealLegacyText/openLegacyText/sealLegacyBinary/openLegacyBinary
 *   + sealSecretbox/openSecretbox（optional 覆盖 · mobile-e2ee-v2-framing SecretboxOpen/Seal 类型面）。
 * 语义锚（tweetnacl nacl.js 逐行对齐）：
 *   - seal：m = 32 零字节 + msg → d = 32+msg.length；c = XSalsa20 keystream XOR m；
 *     MAC = Poly1305(key = keystream[0..31]) over c[32..d]；c[0..15] 清零；输出 = c[16..]（16 字节 MAC + 密文）。
 *   - open：前置 16 零字节还原 d；先验 MAC（不通过 = null · 不解密出明文）；通过才 stream-XOR 还原 m[32..]。
 *   - box：k = X25519(secretKey, publicKey) 后 HSalsa20(k, 全零 16 字节) = beforenm 共享密钥 → secretbox 路径。
 *   - overhead = 16 字节（BOXZEROBYTES）· nonce = 24 字节 · key = 32 字节（长度校验对齐 checkLengths）。
 */
import { xsalsa20Stream, xsalsa20StreamXor, hsalsa20 } from './nacl-salsa20'
import { poly1305, poly1305Verify } from './nacl-poly1305'
import { cryptoScalarMult } from './nacl-curve25519'

export const SECRETBOX_NONCE_LENGTH = 24
export const SECRETBOX_KEY_LENGTH = 32
export const SECRETBOX_OVERHEAD_LENGTH = 16
export const BOX_PUBLIC_KEY_LENGTH = 32
export const BOX_SECRET_KEY_LENGTH = 32

const ZERO16: Uint8Array = new Uint8Array(16)

/** 长度校验（checkLengths 同构：不符抛 Error） */
function checkLengths(key: Uint8Array, nonce: Uint8Array): void {
  if (key.length !== SECRETBOX_KEY_LENGTH) {
    throw new Error('bad key size')
  }
  if (nonce.length !== SECRETBOX_NONCE_LENGTH) {
    throw new Error('bad nonce size')
  }
}

/**
 * box.before（crypto_box_beforenm 同构）：共享密钥 = HSalsa20(X25519(secretKey, publicKey), 全零 nonce)。
 * 源侧语义锚：orca e2ee.ts deriveSharedKey = nacl.box.before(publicKey, secretKey)。
 */
export function boxBeforeNm(publicKey: Uint8Array, secretKey: Uint8Array): Uint8Array {
  if (publicKey.length !== BOX_PUBLIC_KEY_LENGTH) {
    throw new Error('bad public key size')
  }
  if (secretKey.length !== BOX_SECRET_KEY_LENGTH) {
    throw new Error('bad secret key size')
  }
  const shared = new Uint8Array(32)
  cryptoScalarMult(shared, secretKey, publicKey)
  const k = new Uint8Array(32)
  hsalsa20(k, 0, shared, ZERO16)
  return k
}

/** secretbox seal（nacl.secretbox 同构）：返回 [16 字节 MAC || 密文] */
export function secretboxSeal(msg: Uint8Array, nonce: Uint8Array, key: Uint8Array): Uint8Array {
  checkLengths(key, nonce)
  const d = 32 + msg.length
  const m = new Uint8Array(d)
  m.set(msg, 32)
  const c = new Uint8Array(d)
  xsalsa20StreamXor(c, 0, d, nonce, key, m)
  poly1305(c, 16, c, 32, d - 32, c)
  for (let i = 0; i < 16; i++) {
    c[i] = 0
  }
  return c.subarray(16)
}

/** secretbox open（nacl.secretbox.open 同构）：MAC 不通过 = null（fail-closed · 不出明文） */
export function secretboxOpen(box: Uint8Array, nonce: Uint8Array, key: Uint8Array): Uint8Array | null {
  checkLengths(key, nonce)
  if (box.length < SECRETBOX_OVERHEAD_LENGTH) {
    return null
  }
  const d = 16 + box.length
  const c = new Uint8Array(d)
  c.set(box, 16)
  const x = new Uint8Array(32)
  xsalsa20Stream(x, 0, 32, nonce, key)
  if (!poly1305Verify(c, 16, c, 32, d - 32, x)) {
    return null
  }
  const m = new Uint8Array(d)
  xsalsa20StreamXor(m, 0, d, nonce, key, c)
  return m.subarray(32)
}

/** box seal（nacl.box 同构 · 24 字节 nonce + 收发方密钥对） */
export function boxSeal(msg: Uint8Array, nonce: Uint8Array, publicKey: Uint8Array, secretKey: Uint8Array): Uint8Array {
  const k = boxBeforeNm(publicKey, secretKey)
  return secretboxSeal(msg, nonce, k)
}

/** box open（nacl.box.open 同构） */
export function boxOpen(box: Uint8Array, nonce: Uint8Array, publicKey: Uint8Array, secretKey: Uint8Array): Uint8Array | null {
  const k = boxBeforeNm(publicKey, secretKey)
  return secretboxOpen(box, nonce, k)
}