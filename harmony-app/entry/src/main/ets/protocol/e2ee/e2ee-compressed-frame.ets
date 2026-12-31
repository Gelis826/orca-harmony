/**
 * e2ee-compressed-frame · 压缩帧编拆（host gzip 封帧 · @ohos.zlib 等价 codec 注入面）
 *
 * SOURCE: src/shared/remote-runtime/e2ee/paired-e2ee-compressed-frame.ts (v1.4.326 · 转写 2026-12-30)
 * SOURCE-LINES: 104   // wc -l 口径供复核（R-E1 照抄清单核对面）
 * 
 *
 * 语义锚（源侧注释逐条保留）：
 *   ① 帧形态（源注释 :6-9）：host gzip 后以 binary 帧封之——6 字节头（kind 0x7a / inflated payload
 *      kind text=1·binary=2 / 小端 uint32 inflated 字节长）+ 单个 gzip member。binary 免 base64 第三成
 *      本；kind 字节与 terminal(0x74)/screencast 帧区隔。
 *   ② 能力字符串（源注释 :11）：'transport.compressed-frames.v1' = 客户端能力通告（perf 判据入约腿）。
 *   ③ 字段回滚位（源注释 :13）：compressedFramesDisabled——host 停压/桌面 CLI 停请求双向可回滚
 *      （I4 转写：process.env → 注入式 flag · 缺省 false = 启用）。
 *   ④ MIN_BYTES=1024（源注释 :24）：低于此值 gzip member 固定开销 + inflate 调用超过省下的字节。
 *   ⑤ inflateCompressedFrame 三查（源注释 :75/:80）：claim ≤ 上限（host 永不超过其 outbound cap——
 *      超限 = 坏帧 throw）· gunzip limit = claim+1（多膨胀一字节即长度核对失败而非越界）·
 *      精确长度核对（≠ claim = throw 'Compressed frame inflated to an unexpected length'）。
 *   ⑥ 非压缩 binary 帧 = null（调用方原样透传 · 源注释 :52）。
 *
 * 上限常量锚（remote-runtime-memory-limits.ts 实读）：JSON 4MB / binary 8MB / v2 帧开销 82B
 *   （= 42 header + 24 nonce + 16 MAC）/ inbound 1MB（host 拒更大客户端帧 = 关 socket 1009）。
 *
 * ArkTS 转写纪律：DataView 小端 uint32 → 手工字节读写（nacl-sha256 同构姿势 · 免 frame.buffer
 *   byteOffset 平台陷阱——subarray 视图 buffer 偏移语义差异源侧 :66 已显式处理，手工版天然免疫）。
 */

/** 源侧 :11 能力字符串照抄（客户端能力通告 · perf 判据入约腿） */
export const COMPRESSED_FRAMES_CLIENT_CAPABILITY = 'transport.compressed-frames.v1'

/** 源侧 :92 上限常量（remote-runtime-memory-limits.ts:9/:33 实读值） */
export const REMOTE_RUNTIME_MAX_OUTBOUND_JSON_BYTES = 4 * 1024 * 1024
export const REMOTE_RUNTIME_MAX_OUTBOUND_BINARY_FRAME_BYTES = 8 * 1024 * 1024

/** 源侧 :20-21 常量照抄 */
const COMPRESSED_FRAME_KIND = 0x7a
export const COMPRESSED_FRAME_HEADER_BYTES = 6
const PAYLOAD_KIND_TEXT = 1
const PAYLOAD_KIND_BINARY = 2

/** 源侧 :23 类型面（string union 合规形态） */
export type CompressedFramePayloadKind = string // 'text' | 'binary'
export const COMPRESSED_PAYLOAD_TEXT = 'text'
export const COMPRESSED_PAYLOAD_BINARY = 'binary'

// 源注释 :24：低于此值 gzip member 固定开销与 inflate 调用超过省下的字节。
export const COMPRESSED_FRAME_MIN_BYTES = 1024

/** 源侧 :26 展开产物两型（interface 判别字段承载） */
export interface InflatedFrame {
  kind: string // 'text' | 'binary'
  text?: string
  bytes?: Uint8Array
}

/** 源侧 :28-32 平台 codec 注入面（gzip 与 UTF-8 解码器 · 设备侧 = @ohos.zlib 适配 · I4 装配点） */
export interface CompressedFrameCodec {
  /** 非单个体统 gzip member 即抛（源注释 :30）。 */
  gunzip(gzipped: Uint8Array, outputLimit: number): Uint8Array
  decodeUtf8(bytes: Uint8Array): string
}

/** 源侧 :15-19 字段回滚位（I4 转写：process.env ORCA_DISABLE_MOBILE_COMPRESSED_FRAMES → 注入式 flag） */
export function compressedFramesDisabled(disableFlag?: boolean): boolean {
  return disableFlag === true
}

/** 源侧 :34-45 编码（6B 头 + gzip member · 小端 uint32 手工写入） */
export function encodeCompressedFrame(
  payloadKind: CompressedFramePayloadKind,
  inflatedByteLength: number,
  gzipped: Uint8Array
): Uint8Array {
  const frame = new Uint8Array(COMPRESSED_FRAME_HEADER_BYTES + gzipped.byteLength)
  frame[0] = COMPRESSED_FRAME_KIND
  frame[1] = payloadKind === COMPRESSED_PAYLOAD_TEXT ? PAYLOAD_KIND_TEXT : PAYLOAD_KIND_BINARY
  writeUint32LE(frame, 2, inflatedByteLength)
  frame.set(gzipped, COMPRESSED_FRAME_HEADER_BYTES)
  return frame
}

/** 压缩帧读取结果定形承载（ArkTS：内联对象类型 = arkts-no-obj-literals-as-types 实测违例） */
export interface CompressedFrameReadResult {
  payloadKind: CompressedFramePayloadKind
  inflatedByteLength: number
  gzipped: Uint8Array
}

/** 源侧 :47-70 读取（非压缩 binary 帧 = null · 调用方原样透传） */
export function readCompressedFrame(frame: Uint8Array): CompressedFrameReadResult | null {
  if (frame.byteLength < COMPRESSED_FRAME_HEADER_BYTES || frame[0] !== COMPRESSED_FRAME_KIND) {
    return null
  }
  const payloadKind =
    frame[1] === PAYLOAD_KIND_TEXT
      ? COMPRESSED_PAYLOAD_TEXT
      : frame[1] === PAYLOAD_KIND_BINARY
        ? COMPRESSED_PAYLOAD_BINARY
        : null
  if (payloadKind === null) {
    return null
  }
  return {
    payloadKind: payloadKind,
    inflatedByteLength: readUint32LE(frame, 2),
    gzipped: frame.subarray(COMPRESSED_FRAME_HEADER_BYTES)
  }
}

/** 源侧 :72-90 展开（非压缩帧 = null · 坏帧 = 抛 · 三查语义见头注⑤） */
export function inflateCompressedFrame(
  frame: Uint8Array,
  codec: CompressedFrameCodec
): InflatedFrame | null {
  const compressed = readCompressedFrame(frame)
  if (compressed === null) {
    return null
  }
  const payloadKind = compressed.payloadKind
  const inflatedByteLength = compressed.inflatedByteLength
  const gzipped = compressed.gzipped
  // 源注释 :78：host 永不超过其 outbound cap 发帧——更大 claim = 坏帧。
  const maxBytes =
    payloadKind === COMPRESSED_PAYLOAD_TEXT
      ? REMOTE_RUNTIME_MAX_OUTBOUND_JSON_BYTES
      : REMOTE_RUNTIME_MAX_OUTBOUND_BINARY_FRAME_BYTES
  if (inflatedByteLength > maxBytes) {
    throw new Error('Compressed frame claims ' + inflatedByteLength + ' bytes')
  }
  // 源注释 :83：claim 外一字节让「膨胀更大」的 member 走长度核对失败而非越界。
  const bytes = codec.gunzip(gzipped, inflatedByteLength + 1)
  if (bytes.byteLength !== inflatedByteLength) {
    throw new Error('Compressed frame inflated to an unexpected length')
  }
  if (payloadKind === COMPRESSED_PAYLOAD_BINARY) {
    const result: InflatedFrame = { kind: COMPRESSED_PAYLOAD_BINARY }
    result.bytes = bytes
    return result
  }
  const result: InflatedFrame = { kind: COMPRESSED_PAYLOAD_TEXT }
  result.text = codec.decodeUtf8(bytes)
  return result
}

// ---- 小端 uint32 手工字节助手（DataView.setUint32(2, len, true)/getUint32(2, true) 等价） ----

function writeUint32LE(target: Uint8Array, offset: number, value: number): void {
  target[offset] = value & 0xff
  target[offset + 1] = (value >>> 8) & 0xff
  target[offset + 2] = (value >>> 16) & 0xff
  target[offset + 3] = (value >>> 24) & 0xff
}

function readUint32LE(frame: Uint8Array, offset: number): number {
  return ((frame[offset] | (frame[offset + 1] << 8) | (frame[offset + 2] << 16) |
    (frame[offset + 3] << 24)) >>> 0)
}
