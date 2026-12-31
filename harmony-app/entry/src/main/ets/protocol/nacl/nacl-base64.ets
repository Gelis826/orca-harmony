/**
 * nacl-base64 · base64 编解码 + canonical 严格校验（源侧语义等价移植）
 *
 * 源锚（三件全读）：
 *   - orca mobile/src/transport/encryption/base64-byte-codec.ts：decodeCanonicalBase64Bytes
 *     「Reject forgiving atob forms (missing padding, whitespace, stray bits) in O(1)」纪律。
 *   - orca src/shared/remote-runtime/e2ee/node/paired-e2ee-node-primitives.ts decodeNodeCanonicalBase64
 *     （canonical 严格校验算法本体：len%4 / padding / 字母表 / 尾 sextet 杂位 / 重编码长度五查）。
 *   - paired-e2ee-primitives.ts:20 注释「Throws on input the platform decoder rejects」
 *     + :36 注释「Null for anything but canonical padded base64」（两原语语义分野 = 本件双入口依据）。
 * 判据（LocalUnit 边界用例锚）：宽容输入拒绝三型——缺填充 'QQ' / 含空白 'QQ QQ' / 杂位 'QQEE'（stray bits）
 *   三者 decodeCanonicalBase64 一律 null；而 lenient decodeBase64 对缺填充宽容（atob 同构）。
 */

const ALPHABET = 'ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz0123456789+/'

function buildDecodeTable(): Int8Array {
  const table = new Int8Array(128)
  for (let i = 0; i < 128; i++) {
    table[i] = -1
  }
  for (let i = 0; i < ALPHABET.length; i++) {
    const code = ALPHABET.charCodeAt(i)
    table[code] = i
  }
  return table
}

const DECODE_TABLE: Int8Array = buildDecodeTable()

/** encodeBase64（标准填充版 · btoa/Buffer.toString('base64') 等价） */
export function encodeBase64(bytes: Uint8Array): string {
  if (bytes.length === 0) {
    return ''
  }
  let out = ''
  let i = 0
  while (i < bytes.length) {
    const b0 = bytes[i]
    const b1 = i + 1 < bytes.length ? bytes[i + 1] : -1
    const b2 = i + 2 < bytes.length ? bytes[i + 2] : -1
    out += ALPHABET.charAt(b0 >> 2)
    out += ALPHABET.charAt(((b0 & 0x03) << 4) | (b1 >= 0 ? (b1 >> 4) : 0))
    out += b1 >= 0 ? ALPHABET.charAt(((b1 & 0x0f) << 2) | (b2 >= 0 ? (b2 >> 6) : 0)) : '='
    out += b2 >= 0 ? ALPHABET.charAt(b2 & 0x3f) : '='
    i += 3
  }
  return out
}

/**
 * decodeBase64（宽容版 · atob/Buffer.from(value,'base64') 等价）：
 * 忽略空白 · 容忍缺填充 · 非法字母表字符抛 Error（「Throws on input the platform decoder rejects」）。
 */
export function decodeBase64(value: string): Uint8Array {
  const clean = trimWhitespace(value)
  let padded = clean
  const remainder = clean.length % 4
  if (remainder === 2) {
    padded = clean + '=='
  } else if (remainder === 3) {
    padded = clean + '='
  } else if (remainder === 1) {
    throw new Error('bad base64 length')
  }
  const out = new Uint8Array(Math.floor((padded.length / 4) * 3))
  let outLen = 0
  for (let i = 0; i < padded.length; i += 4) {
    const c0 = charValue(padded, i)
    const c1 = charValue(padded, i + 1)
    const c2 = padded[i + 2] === '=' ? 0 : charValue(padded, i + 2)
    const c3 = padded[i + 3] === '=' ? 0 : charValue(padded, i + 3)
    const w = (c0 << 18) | (c1 << 12) | (c2 << 6) | c3
    out[outLen++] = (w >> 16) & 0xff
    if (padded[i + 2] !== '=') {
      out[outLen++] = (w >> 8) & 0xff
    }
    if (padded[i + 3] !== '=') {
      out[outLen++] = w & 0xff
    }
  }
  if (outLen !== out.length) {
    const tight = new Uint8Array(outLen)
    tight.set(out.subarray(0, outLen))
    return tight
  }
  return out
}

function trimWhitespace(value: string): string {
  let out = ''
  for (let i = 0; i < value.length; i++) {
    const code = value.charCodeAt(i)
    // atob 忽略的空白族：空格/\t/\n/\r/\f
    if (code !== 0x20 && code !== 0x09 && code !== 0x0a && code !== 0x0d && code !== 0x0c) {
      out += value.charAt(i)
    }
  }
  return out
}

function charValue(s: string, i: number): number {
  if (i >= s.length) {
    throw new Error('bad base64 input')
  }
  const code = s.charCodeAt(i)
  if (code >= 128) {
    throw new Error('bad base64 character')
  }
  const v = DECODE_TABLE[code]
  if (v < 0) {
    throw new Error('bad base64 character')
  }
  return v
}

/**
 * decodeCanonicalBase64（严格版 · decodeNodeCanonicalBase64 同构）：
 * 「Null for anything but canonical padded base64」——五查：
 *   ① 长度 %4 == 0（缺填充拒绝）② 全字符 ∈ 标准字母表（空白/URL-safe 拒绝）
 *   ③ 填充位形态合法（'=='/'=' 仅出现在尾部且数量正确）④ 尾 sextet 杂位为零（stray bits 拒绝）
 *   ⑤ 解码长度 = (len/4)*3 - padding（重编码对账）。
 * 任一不符 → null（不抛）。maxEncodedCharacters 上限（防超大帧探测）可选。
 */
export function decodeCanonicalBase64(value: string, maxEncodedCharacters?: number): Uint8Array | null {
  const len = value.length
  if (maxEncodedCharacters !== undefined && len > maxEncodedCharacters) {
    return null
  }
  if ((len & 3) !== 0) {
    return null
  }
  if (len === 0) {
    return new Uint8Array(0)
  }
  let padding = 0
  if (value.charCodeAt(len - 1) === 61) { // '='
    padding = value.charCodeAt(len - 2) === 61 ? 2 : 1
  }
  const dataLen = len - padding
  for (let index = 0; index < dataLen; index++) {
    const code = value.charCodeAt(index)
    if (code >= 128 || DECODE_TABLE[code] < 0) {
      return null
    }
  }
  if (padding > 0) {
    const lastSextet = DECODE_TABLE[value.charCodeAt(dataLen - 1)]
    if ((lastSextet & (padding === 2 ? 0x0f : 0x03)) !== 0) {
      return null
    }
  }
  const bytes = decodeBase64StrictAlphabet(value)
  return bytes.length === ((len >> 2) * 3) - padding ? bytes : null
}

/** 严格字母表解码（无空白容忍 · 供 canonical 路径内部使用） */
function decodeBase64StrictAlphabet(value: string): Uint8Array {
  const out = new Uint8Array(Math.floor(value.length / 4) * 3)
  let outLen = 0
  for (let i = 0; i < value.length; i += 4) {
    const c0 = charValue(value, i)
    const c1 = charValue(value, i + 1)
    const c2 = value[i + 2] === '=' ? 0 : charValue(value, i + 2)
    const c3 = value[i + 3] === '=' ? 0 : charValue(value, i + 3)
    const w = (c0 << 18) | (c1 << 12) | (c2 << 6) | c3
    out[outLen++] = (w >> 16) & 0xff
    if (value[i + 2] !== '=') {
      out[outLen++] = (w >> 8) & 0xff
    }
    if (value[i + 3] !== '=') {
      out[outLen++] = w & 0xff
    }
  }
  const tight = new Uint8Array(outLen)
  tight.set(out.subarray(0, outLen))
  return tight
}