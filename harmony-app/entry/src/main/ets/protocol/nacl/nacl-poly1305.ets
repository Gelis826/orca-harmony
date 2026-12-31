/**
 * nacl-poly1305 · Poly1305 one-time authentication（tweetnacl crypto_onetimeauth 同构移植）
 *
 * 消费方：nacl-secretbox（MAC over ciphertext · key = XSalsa20 keystream 前 32 字节）。
 * 算法锚：tweetnacl nacl.js crypto_onetimeauth/add1305/minusp（B. Ristenpart 参考实现的 17-limb 字节姿势，
 * r 钳制位 / 320*r 乘法表 / 条件减法 sel 姿势逐项对齐 · ArkTS 原创转写）。
 */

const MINUSP: Uint32Array = new Uint32Array([5, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 252])

function add1305(h: Uint32Array, c: Uint32Array): void {
  let u = 0
  for (let j = 0; j < 17; j++) {
    u = (u + ((h[j] + c[j]) | 0)) | 0
    h[j] = u & 255
    u = u >>> 8
  }
}

/** 常数时间 n 字节比较（tweetnacl vn/crypto_verify_16/32 同构：diff 累积） */
export function verifyN(a: Uint8Array, aOffset: number, b: Uint8Array, bOffset: number, n: number): boolean {
  let diff = 0
  for (let i = 0; i < n; i++) {
    diff |= a[aOffset + i] ^ b[bOffset + i]
  }
  return diff === 0
}

/**
 * Poly1305-MAC（crypto_onetimeauth 同构）：key 32 字节（低 16 = r 钳制源 · 高 16 = s 加料）
 * → out 16 字节 tag（小端）。n 任意长（逐 16 字节块 + 尾块 0x01 后缀）。
 */
export function poly1305(out: Uint8Array, outOffset: number, m: Uint8Array, mOffset: number, n: number, key: Uint8Array): void {
  const r = new Uint32Array(17)
  const h = new Uint32Array(17)
  const c = new Uint32Array(17)
  const g = new Uint32Array(17)
  const x = new Uint32Array(17)
  for (let j = 0; j < 16; j++) {
    r[j] = key[j]
  }
  r[3] &= 15
  r[4] &= 252
  r[7] &= 15
  r[8] &= 252
  r[11] &= 15
  r[12] &= 252
  r[15] &= 15

  let mpos = mOffset
  let remaining = n
  while (remaining > 0) {
    for (let j = 0; j < 17; j++) {
      c[j] = 0
    }
    let j = 0
    while (j < 16 && j < remaining) {
      c[j] = m[mpos + j]
      j++
    }
    c[j] = 1
    mpos += j
    remaining -= j
    add1305(h, c)
    for (let i = 0; i < 17; i++) {
      let acc = 0
      for (let jj = 0; jj < 17; jj++) {
        const rTerm = jj <= i ? r[i - jj] : ((320 * r[i + 17 - jj]) | 0)
        acc = (acc + (h[jj] * rTerm)) | 0
      }
      x[i] = acc
    }
    for (let i = 0; i < 17; i++) {
      h[i] = x[i]
    }
    let u = 0
    for (let jj = 0; jj < 16; jj++) {
      u = (u + h[jj]) | 0
      h[jj] = u & 255
      u = u >>> 8
    }
    u = (u + h[16]) | 0
    h[16] = u & 3
    u = (5 * (u >>> 2)) | 0
    for (let jj = 0; jj < 16; jj++) {
      u = (u + h[jj]) | 0
      h[jj] = u & 255
      u = u >>> 8
    }
    u = (u + h[16]) | 0
    h[16] = u
  }

  for (let j = 0; j < 17; j++) {
    g[j] = h[j]
  }
  add1305(h, MINUSP)
  const s = -(h[16] >>> 7) | 0
  for (let j = 0; j < 17; j++) {
    h[j] ^= s & (g[j] ^ h[j])
  }

  for (let j = 0; j < 16; j++) {
    c[j] = key[j + 16]
  }
  c[16] = 0
  add1305(h, c)
  for (let j = 0; j < 16; j++) {
    out[outOffset + j] = h[j]
  }
}

/** Poly1305 验证（crypto_onetimeauth_verify 同构：常数时间 16 字节比较） */
export function poly1305Verify(tag: Uint8Array, tagOffset: number, m: Uint8Array, mOffset: number, n: number, key: Uint8Array): boolean {
  const computed = new Uint8Array(16)
  poly1305(computed, 0, m, mOffset, n, key)
  return verifyN(tag, tagOffset, computed, 0, 16)
}