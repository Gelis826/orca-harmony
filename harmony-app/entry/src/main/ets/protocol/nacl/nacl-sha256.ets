/**
 * nacl-sha256 · SHA-256 + HMAC-SHA256（FIPS 180-4 / RFC 2104 标准实现 · 纯逻辑零依赖）
 *
 * 消费方：nacl-hkdf（deriveV2KeySchedule 原语 · HKDF-SHA256 链）/ nacl-poly1305（key 生成不消费，key 直传）。
 * 源锚语义：@noble/hashes sha256/hkdf（paired-e2ee-v2-key-schedule.ts 消费面）——判据 = 与 orcad 互操作握手成功。
 * 测试向量锚（FIPS 180-4 标准向量 · LocalUnit 四向量用例族消费）：
 *   sha256("abc") = ba7816bf8f01cfea414140de5dae2223b00361a396177a9cb410ff61f20015ad
 */

const K: Uint32Array = new Uint32Array([
  0x428a2f98, 0x71374491, 0xb5c0fbcf, 0xe9b5dba5, 0x3956c25b, 0x59f111f1, 0x923f82a4, 0xab1c5ed5,
  0xd807aa98, 0x12835b01, 0x243185be, 0x550c7dc3, 0x72be5d74, 0x80deb1fe, 0x9bdc06a7, 0xc19bf174,
  0xe49b69c1, 0xefbe4786, 0x0fc19dc6, 0x240ca1cc, 0x2de92c6f, 0x4a7484aa, 0x5cb0a9dc, 0x76f988da,
  0x983e5152, 0xa831c66d, 0xb00327c8, 0xbf597fc7, 0xc6e00bf3, 0xd5a79147, 0x06ca6351, 0x14292967,
  0x27b70a85, 0x2e1b2138, 0x4d2c6dfc, 0x53380d13, 0x650a7354, 0x766a0abb, 0x81c2c92e, 0x92722c85,
  0xa2bfe8a1, 0xa81a664b, 0xc24b8b70, 0xc76c51a3, 0xd192e819, 0xd6990624, 0xf40e3585, 0x106aa070,
  0x19a4c116, 0x1e376c08, 0x2748774c, 0x34b0bcb5, 0x391c0cb3, 0x4ed8aa4a, 0x5b9cca4f, 0x682e6ff3,
  0x748f82ee, 0x78a5636f, 0x84c87814, 0x8cc70208, 0x90befffa, 0xa4506ceb, 0xbef9a3f7, 0xc67178f2
])

function rotr(x: number, n: number): number {
  return (x >>> n) | (x << (32 - n))
}

/** SHA-256 单块压缩（tweetnacl sha256.compress 同构 · 64 轮） */
function compress(h: Uint32Array, block: Uint8Array, offset: number): void {
  const w = new Uint32Array(64)
  for (let i = 0; i < 16; i++) {
    const j = offset + i * 4
    w[i] = ((block[j] << 24) | (block[j + 1] << 16) | (block[j + 2] << 8) | block[j + 3]) >>> 0
  }
  for (let i = 16; i < 64; i++) {
    const wi = w[i - 15]
    const wi2 = w[i - 2]
    const s0 = (rotr(wi, 7) ^ rotr(wi, 18)) ^ (wi >>> 3)
    const s1 = (rotr(wi2, 17) ^ rotr(wi2, 19)) ^ (wi2 >>> 10)
    w[i] = (w[i - 16] + s0 + w[i - 7] + s1) >>> 0
  }
  let a = h[0]
  let b = h[1]
  let c = h[2]
  let d = h[3]
  let e = h[4]
  let f = h[5]
  let g = h[6]
  let hh = h[7]
  for (let i = 0; i < 64; i++) {
    const s1 = (rotr(e, 6) ^ rotr(e, 11) ^ rotr(e, 25)) >>> 0
    const ch = ((e & f) ^ (~e & g)) >>> 0
    const t1 = (hh + s1 + ch + K[i] + w[i]) >>> 0
    const s0 = (rotr(a, 2) ^ rotr(a, 13) ^ rotr(a, 22)) >>> 0
    const maj = ((a & b) ^ (a & c) ^ (b & c)) >>> 0
    const t2 = (s0 + maj) >>> 0
    hh = g
    g = f
    f = e
    e = (d + t1) >>> 0
    d = c
    c = b
    b = a
    a = (t1 + t2) >>> 0
  }
  h[0] = (h[0] + a) >>> 0
  h[1] = (h[1] + b) >>> 0
  h[2] = (h[2] + c) >>> 0
  h[3] = (h[3] + d) >>> 0
  h[4] = (h[4] + e) >>> 0
  h[5] = (h[5] + f) >>> 0
  h[6] = (h[6] + g) >>> 0
  h[7] = (h[7] + hh) >>> 0
}

/** SHA-256（FIPS 180-4 · 输入任意长字节 → 32 字节摘要） */
export function sha256(msg: Uint8Array): Uint8Array {
  const h = new Uint32Array([
    0x6a09e667, 0xbb67ae85, 0x3c6ef372, 0xa54ff53a,
    0x510e527f, 0x9b05688c, 0x1f83d9ab, 0x5be0cd19
  ])
  const bitLen = msg.length * 8
  const withPad = new Uint8Array((((msg.length + 8) >> 6) + 1) << 6)
  withPad.set(msg)
  withPad[msg.length] = 0x80
  // 长度域大端写入（msg.length < 2^29 时高 32 位恒 0 · 本库消费面最大输入 = 96 字节展开/短消息）
  const dv = new DataView(withPad.buffer)
  dv.setUint32(withPad.length - 8, Math.floor(bitLen / 0x100000000), false)
  dv.setUint32(withPad.length - 4, bitLen >>> 0, false)
  for (let off = 0; off < withPad.length; off += 64) {
    compress(h, withPad, off)
  }
  const out = new Uint8Array(32)
  const odv = new DataView(out.buffer)
  for (let i = 0; i < 8; i++) {
    odv.setUint32(i * 4, h[i], false)
  }
  return out
}

/** HMAC-SHA256（RFC 2104 · key 任意长 · 消息任意长 → 32 字节 MAC） */
export function hmacSha256(key: Uint8Array, msg: Uint8Array): Uint8Array {
  const blockSize = 64
  let keyBlock = key
  if (key.length > blockSize) {
    keyBlock = sha256(key)
  }
  const padded = new Uint8Array(blockSize)
  padded.set(keyBlock)
  const inner = new Uint8Array(blockSize + msg.length)
  const outer = new Uint8Array(blockSize + 32)
  for (let i = 0; i < blockSize; i++) {
    inner[i] = padded[i] ^ 0x36
    outer[i] = padded[i] ^ 0x5c
  }
  inner.set(msg, blockSize)
  const innerHash = sha256(inner)
  outer.set(innerHash, blockSize)
  return sha256(outer)
}