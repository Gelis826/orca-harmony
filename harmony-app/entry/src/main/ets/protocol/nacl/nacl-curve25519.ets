/**
 * nacl-curve25519 · X25519 标量乘法（tweetnacl crypto_scalarmult float64 实现同构移植）
 *
 * 消费方：nacl-secretbox（box.before = scalarMult + HSalsa20 零 nonce）→ nacl-primitives
 *   generateKeyPair / deriveSharedKey 两原语底座。
 * 移植锚（clean-room · sw-core 钢印 2）：tweetnacl nacl.js crypto_scalarmult/crypto_scalarmult_base
 *   + gf 工具族（set25519/car25519/sel25519/pack25519/unpack25519/A/Z/M/S/inv25519）逐项对齐——
 *   Float64Array 16-limb（17/16 位分裂）算术姿势、 Montgomery 常数 _121665 = gf([0xdb41,1])、
 *   基线 _9 = [9,0,…]、clamping（z[31]=(n[31]&127)|64 · z[0]&=248）语义一致。
 * 判据（LocalUnit 锚）：RFC 7748 §6.1 向量（所有标量/所有点 → 已知输出）+ tweetnacl 实跑对拍 + orcad 互操作。
 */

type GF = Float64Array

const _9: Uint8Array = new Uint8Array(32)
_9[0] = 9
const _121665: GF = new Float64Array(16)
_121665[0] = 0xdb41
_121665[1] = 1

function gf0(): GF {
  return new Float64Array(16)
}

function set25519(r: GF, a: GF): void {
  for (let i = 0; i < 16; i++) {
    r[i] = a[i] | 0
  }
}

function car25519(o: GF): void {
  let c: number
  for (let i = 0; i < 16; i++) {
    o[i] += 65536
    c = Math.floor(o[i] / 65536)
    o[(i + 1) * (i < 15 ? 1 : 0)] += c - 1 + 37 * (c - 1) * (i === 15 ? 1 : 0)
    o[i] -= c * 65536
  }
}

function sel25519(p: GF, q: GF, b: number): void {
  let t: number
  const c = ~(b - 1)
  for (let i = 0; i < 16; i++) {
    t = c & (p[i] ^ q[i])
    p[i] ^= t
    q[i] ^= t
  }
}

function pack25519(o: Uint8Array, n: GF): void {
  let i: number
  let j: number
  let b: number
  const m = gf0()
  const t = gf0()
  for (i = 0; i < 16; i++) {
    t[i] = n[i]
  }
  car25519(t)
  car25519(t)
  car25519(t)
  for (j = 0; j < 2; j++) {
    m[0] = t[0] - 0xffed
    for (i = 1; i < 15; i++) {
      m[i] = t[i] - 0xffff - ((m[i - 1] >> 16) & 1)
      m[i - 1] &= 0xffff
    }
    m[15] = t[15] - 0x7fff - ((m[14] >> 16) & 1)
    b = (m[15] >> 16) & 1
    m[14] &= 0xffff
    sel25519(t, m, 1 - b)
  }
  for (i = 0; i < 16; i++) {
    o[2 * i] = t[i] & 0xff
    o[2 * i + 1] = t[i] >> 8
  }
}

function unpack25519(o: GF, n: Uint8Array): void {
  for (let i = 0; i < 16; i++) {
    o[i] = n[2 * i] + (n[2 * i + 1] << 8)
  }
  o[15] &= 0x7fff
}

function addGF(o: GF, a: GF, b: GF): void {
  for (let i = 0; i < 16; i++) {
    o[i] = (a[i] + b[i]) | 0
  }
}

function zGF(o: GF, a: GF, b: GF): void {
  for (let i = 0; i < 16; i++) {
    o[i] = (a[i] - b[i]) | 0
  }
}

function mGF(o: GF, a: GF, b: GF): void {
  const t = new Float64Array(31)
  for (let i = 0; i < 16; i++) {
    for (let j = 0; j < 16; j++) {
      t[i + j] += a[i] * b[j]
    }
  }
  for (let i = 0; i < 15; i++) {
    t[i] += 38 * t[i + 16]
  }
  for (let i = 0; i < 16; i++) {
    o[i] = t[i]
  }
  car25519(o)
  car25519(o)
}

function sGF(o: GF, a: GF): void {
  mGF(o, a, a)
}

function inv25519(o: GF, i: GF): void {
  const c = gf0()
  for (let a = 0; a < 16; a++) {
    c[a] = i[a]
  }
  for (let a = 253; a >= 0; a--) {
    sGF(c, c)
    if (a !== 2 && a !== 4) {
      mGF(c, c, i)
    }
  }
  for (let a = 0; a < 16; a++) {
    o[a] = c[a]
  }
}

/**
 * X25519 标量乘法（crypto_scalarmult 同构）：q[32] = n[32]（标量·小端·clamped 化）× p[32]（坐标·小端）。
 * tweetnacl 参数序 (q, n, p)：n = 我们的 secretKey · p = peer publicKey。
 */
export function cryptoScalarMult(q: Uint8Array, n: Uint8Array, p: Uint8Array): void {
  const z = new Uint8Array(32)
  const x = new Float64Array(80)
  let r: number
  let i: number
  const a = gf0()
  const b = gf0()
  const c = gf0()
  const d = gf0()
  const e = gf0()
  const f = gf0()
  for (i = 0; i < 31; i++) {
    z[i] = n[i]
  }
  z[31] = (n[31] & 127) | 64
  z[0] &= 248
  unpack25519(x, p)
  for (i = 0; i < 16; i++) {
    b[i] = x[i]
    d[i] = 0
    a[i] = 0
    c[i] = 0
  }
  a[0] = 1
  d[0] = 1
  for (i = 254; i >= 0; --i) {
    r = (z[i >>> 3] >>> (i & 7)) & 1
    sel25519(a, b, r)
    sel25519(c, d, r)
    addGF(e, a, c)
    zGF(a, a, c)
    addGF(c, b, d)
    zGF(b, b, d)
    sGF(d, e)
    sGF(f, a)
    mGF(a, c, a)
    mGF(c, b, e)
    addGF(e, a, c)
    zGF(a, a, c)
    sGF(b, a)
    zGF(c, d, f)
    mGF(a, c, _121665)
    addGF(a, a, d)
    mGF(c, c, a)
    mGF(a, d, f)
    mGF(d, b, x)
    sGF(b, e)
    sel25519(a, b, r)
    sel25519(c, d, r)
  }
  for (i = 0; i < 16; i++) {
    x[i + 16] = a[i]
    x[i + 32] = c[i]
    x[i + 48] = b[i]
    x[i + 64] = d[i]
  }
  const x32 = x.subarray(32)
  const x16 = x.subarray(16)
  inv25519(x32, x32)
  mGF(x16, x16, x32)
  pack25519(q, x16)
}

/** X25519 基线乘法（crypto_scalarmult_base 同构）：q = 9^n（私钥 → 公钥） */
export function cryptoScalarMultBase(q: Uint8Array, n: Uint8Array): void {
  cryptoScalarMult(q, n, _9)
}