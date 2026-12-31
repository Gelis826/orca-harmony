/**
 * nacl-salsa20 · Salsa20 核心 / HSalsa20 / XSalsa20 / Salsa20 字节流（tweetnacl nacl.js 同构移植）
 *
 * 消费方：nacl-secretbox（XSalsa20-Poly1305 · nacl.secretbox/nacl.box 的 crypto_core 底座）
 *        + nacl-primitives（box_beforenm 的 HSalsa20(k, 全零 nonce) 路径）。
 * 移植锚（clean-room · sw-core 钢印 2）：tweetnacl nacl.js `core()`/`crypto_core_hsalsa20`/
 *   `crypto_stream_salsa20_xor`/`crypto_stream`（BSD-3 公开算法实现——状态布局/取位姿势/counter 语义逐项对齐，
 *   ArkTS 代码原创转写：无 var/无闭包/显式类型）。
 * 🔴 状态布局 = tweetnacl core() 布局（非教科书布局）：
 *   x[0]=σ0 · x[1..4]=key words0-3 · x[5]=σ1 · x[6..9]=inp words（HSalsa: nonce 前 16 字节 / stream: nonce8+counter8）
 *   · x[10]=σ2 · x[11..14]=key words4-7 · x[15]=σ3；counter 递增位 = x[8..9]（z[8..15] 字节）。
 * 向量锚（LocalUnit 对拍 · tweetnacl 实跑值）：hsalsa20(x25519 共享密钥零 nonce 路径) + xsalsa20 keystream + secretbox 往返。
 */

const SIGMA0 = 0x61707865 // "expa"
const SIGMA1 = 0x3320646e // "nd 3"
const SIGMA2 = 0x79622d32 // "2-by"
const SIGMA3 = 0x6b206574 // "te k"
const SIGMA_BYTES: Uint8Array = new Uint8Array([101, 120, 112, 97, 110, 100, 32, 51, 50, 45, 98, 121, 116, 101, 32, 107])

function rotl(v: number, c: number): number {
  return (v << c) | (v >>> (32 - c))
}

function loadWordLE(src: Uint8Array, offset: number): number {
  return (src[offset] | (src[offset + 1] << 8) | (src[offset + 2] << 16) | (src[offset + 3] << 24)) | 0
}

function storeWordLE(dest: Uint8Array, offset: number, value: number): void {
  dest[offset] = value & 0xff
  dest[offset + 1] = (value >>> 8) & 0xff
  dest[offset + 2] = (value >>> 16) & 0xff
  dest[offset + 3] = (value >>> 24) & 0xff
}

/**
 * tweetnacl core() 同构：inp = 16 字节（HSalsa 模式 = nonce 前 16 字节；stream 模式 = nonce8 + counter8）。
 * hsalsa=true → HSalsa20 输出 32 字节（减回 σ/inp 后取 x[0],x[5],x[10],x[15] + x[6..9] 共 8 words）；
 * hsalsa=false → Salsa20 输出 64 字节 keystream 块（x+y）。
 */
function core(out: Uint8Array, outOffset: number, inp: Uint8Array, key: Uint8Array, hsalsa: boolean): void {
  const x = new Int32Array(16)
  const y = new Int32Array(16)
  const w = new Int32Array(16)
  const t = new Int32Array(4)
  x[0] = SIGMA0
  x[5] = SIGMA1
  x[10] = SIGMA2
  x[15] = SIGMA3
  for (let i = 0; i < 4; i++) {
    x[1 + i] = loadWordLE(key, 4 * i)
  }
  for (let i = 0; i < 4; i++) {
    x[6 + i] = loadWordLE(inp, 4 * i)
  }
  for (let i = 0; i < 4; i++) {
    x[11 + i] = loadWordLE(key, 16 + 4 * i)
  }
  for (let i = 0; i < 16; i++) {
    y[i] = x[i]
  }
  for (let round = 0; round < 20; round++) {
    for (let j = 0; j < 4; j++) {
      for (let m = 0; m < 4; m++) {
        t[m] = x[(5 * j + 4 * m) % 16]
      }
      t[1] ^= rotl((t[0] + t[3]) | 0, 7)
      t[2] ^= rotl((t[1] + t[0]) | 0, 9)
      t[3] ^= rotl((t[2] + t[1]) | 0, 13)
      t[0] ^= rotl((t[3] + t[2]) | 0, 18)
      for (let m = 0; m < 4; m++) {
        w[4 * j + ((j + m) % 4)] = t[m]
      }
    }
    for (let m = 0; m < 16; m++) {
      x[m] = w[m]
    }
  }
  if (hsalsa) {
    for (let i = 0; i < 16; i++) {
      x[i] = (x[i] + y[i]) | 0
    }
    for (let i = 0; i < 4; i++) {
      x[5 * i] = (x[5 * i] - loadWordLE(SIGMA_BYTES, 4 * i)) | 0
      x[6 + i] = (x[6 + i] - loadWordLE(inp, 4 * i)) | 0
    }
    for (let i = 0; i < 4; i++) {
      storeWordLE(out, outOffset + 4 * i, x[5 * i])
      storeWordLE(out, outOffset + 16 + 4 * i, x[6 + i])
    }
  } else {
    for (let i = 0; i < 16; i++) {
      storeWordLE(out, outOffset + 4 * i, (x[i] + y[i]) | 0)
    }
  }
}

/** HSalsa20（key 32 字节 + inp 16 字节 → out 32 字节 · crypto_core_hsalsa20 同构） */
export function hsalsa20(out: Uint8Array, outOffset: number, key: Uint8Array, inp16: Uint8Array): void {
  core(out, outOffset, inp16, key, true)
}

/**
 * Salsa20 字节流 + 可选异或（crypto_stream_salsa20_xor 同构）：
 * nonce8（8 字节）+ key 32 字节 → n 字节 keystream；counter 从 0 起（z[8..15] 位递增）。
 * xorWith 非空 = 输出 = keystream ^ xorWith（crypto_stream_xor 语义）。
 */
export function salsa20StreamXor(out: Uint8Array, outOffset: number, n: number,
  nonce8: Uint8Array, key: Uint8Array, xorWith: Uint8Array | null): void {
  const z = new Uint8Array(16)
  z.set(nonce8.subarray(0, 8))
  let pos = 0
  while (pos < n) {
    const block = new Uint8Array(64)
    core(block, 0, z, key, false)
    const bytesThisRound = Math.min(64, n - pos)
    for (let i = 0; i < bytesThisRound; i++) {
      let v = block[i]
      if (xorWith !== null) {
        v ^= xorWith[outOffset + pos + i]
      }
      out[outOffset + pos + i] = v
    }
    // counter 递增（z[8..15] 小端 64 位 · tweetnacl u 循环同构）
    let u = 1
    for (let i = 8; i < 16; i++) {
      u = (u + (z[i] & 0xff)) | 0
      z[i] = u & 0xff
      u = u >>> 8
    }
    pos += 64
  }
}

/** Salsa20 字节流（crypto_stream_salsa20 同构：纯 keystream） */
export function salsa20Stream(out: Uint8Array, outOffset: number, n: number, nonce8: Uint8Array, key: Uint8Array): void {
  salsa20StreamXor(out, outOffset, n, nonce8, key, null)
}

/**
 * XSalsa20 字节流 + 可选异或（crypto_stream_xor 同构）：
 * nonce24（24 字节）→ subkey = HSalsa20(key, nonce24[0..15])；流 nonce = nonce24[16..23]。
 */
export function xsalsa20StreamXor(out: Uint8Array, outOffset: number, n: number,
  nonce24: Uint8Array, key: Uint8Array, xorWith: Uint8Array | null): void {
  const subkey = new Uint8Array(32)
  hsalsa20(subkey, 0, key, nonce24.subarray(0, 16))
  salsa20StreamXor(out, outOffset, n, nonce24.subarray(16, 24), subkey, xorWith)
}

/** XSalsa20 字节流（crypto_stream 同构：纯 keystream） */
export function xsalsa20Stream(out: Uint8Array, outOffset: number, n: number, nonce24: Uint8Array, key: Uint8Array): void {
  xsalsa20StreamXor(out, outOffset, n, nonce24, key, null)
}