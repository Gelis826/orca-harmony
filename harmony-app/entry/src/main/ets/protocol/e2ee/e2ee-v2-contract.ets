/**
 * e2ee-v2-contract · E2EE v2 握手契约（hello/ready 校验 + transcript 编码）
 *
 * SOURCE: src/shared/remote-runtime/e2ee/mobile-e2ee-v2-contract.ts (v1.4.326 · 转写 2026-12-30)
 * SOURCE-LINES: 306   // wc -l 口径供复核（R-E1 照抄清单核对面）
 * 
 *
 * 语义锚：
 *   ① validateMobileE2EEV2Handshake：exact-record 键集核对（防多余键）+ type/v 字面量  *      capabilities 精确形态（framing=[2] · payloadKinds=['text','binary'] · ciphers 可选）+
 *      selection 与 capabilities 匹配 + clientNonceB64 回声一致 + context 双向相等  *      四枚 base64 字段 canonical 解码（32 字节）——任一不符 = null（unexpected 判定源）。
 *   ② encodeMobileE2EEV2Transcript：域分界 'orca-mobile-e2ee/v2/transcript' 起 · 13 段
 *      （域/hello.type/v/clientPublicKey/clientNonceB64/desktopPublicKey/两 nonceB64/两 nonce
 *      /capabilities 三段/selection 三段/context 双份）· uint32 大端长度前缀逐段——
 *      **字节级一致 = key schedule 输入 = orcad 互操作判据**（已证 secretbox 通道；
 *      v2 transcript 对拍随 I4 帧序正式化 = I3 移交件⑤）。
 *   ③ cipher 能力集 = 'xsalsa20-poly1305' | 'aes-256-gcm'（mobile-e2ee-v2-contract.ts:9 实读）。
 *
 * ArkTS 转写纪律（arkts-standards）：JSON 值面 = Object|null 入参 + Record<string,Object> 显式
 *   断言（I3 e2ee-handshake-frames 同构）；无 any/无 index signature 动态访问（Record 键访问合规）；
 *   uint32 大端 = 手工字节写入（nacl-sha256 同构姿势 · 免 DataView 平台差异）；base64 = nacl-base64
 *   canonical 严格版复用（「Null for anything but canonical padded base64」:36 语义）。
 */
import { decodeCanonicalBase64, encodeBase64 } from '../nacl/nacl-base64'
import { utf8Encode } from '../nacl/nacl-utf8'
import { concatBytes } from '../nacl/nacl-bytes'

/** 源侧 :4-5 常量照抄 */
export const MOBILE_E2EE_V2_PROTOCOL = 'orca-mobile-e2ee'
export const MOBILE_E2EE_V2_TRANSCRIPT_DOMAIN = 'orca-mobile-e2ee/v2/transcript'

/** 源侧 :7-9 类型面照抄（string union · ArkTS 合规形态） */
export type MobileE2EETransport = string // 'direct' | 'relay'
export type MobileE2EEPayloadKind = string // 'text' | 'binary'
export type MobileE2EEV2Cipher = string // 'xsalsa20-poly1305' | 'aes-256-gcm'

export const MOBILE_E2EE_TRANSPORT_DIRECT = 'direct'
export const MOBILE_E2EE_TRANSPORT_RELAY = 'relay'
export const MOBILE_E2EE_PAYLOAD_TEXT = 'text'
export const MOBILE_E2EE_PAYLOAD_BINARY = 'binary'
export const MOBILE_E2EE_CIPHER_XSALSA = 'xsalsa20-poly1305'
export const MOBILE_E2EE_CIPHER_AES_GCM = 'aes-256-gcm'

/** 源侧 :11-17 context（literal 类型面 → 运行期校验等价承载） */
export interface MobileE2EEV2Context {
  protocol: string
  initiator: string
  responder: string
  transport: MobileE2EETransport
  relayHostId?: string
}

/** 源侧 :19-30 hello（capabilities 内嵌形状独立成 interface · ArkTS 无内联对象类型字面量） */
export interface MobileE2EEV2Capabilities {
  framing: number[]
  payloadKinds: MobileE2EEPayloadKind[]
  ciphers?: MobileE2EEV2Cipher[]
}

export interface MobileE2EEV2Hello {
  type: string
  v: number
  clientPublicKeyB64: string
  clientNonceB64: string
  capabilities: MobileE2EEV2Capabilities
  context: MobileE2EEV2Context
}

/** 源侧 :32-44 ready（selection 内嵌形状独立成 interface） */
export interface MobileE2EEV2Selection {
  framing: number
  payloadKinds: MobileE2EEPayloadKind[]
  cipher?: MobileE2EEV2Cipher
}

export interface MobileE2EEV2Ready {
  type: string
  v: number
  desktopPublicKeyB64: string
  clientNonceB64: string
  desktopNonceB64: string
  selection: MobileE2EEV2Selection
  context: MobileE2EEV2Context
}

/** 源侧 :46-53 校验产物（解码后四枚字节面 + 原 JSON 类型化承载） */
export interface MobileE2EEV2Handshake {
  hello: MobileE2EEV2Hello
  ready: MobileE2EEV2Ready
  clientPublicKey: Uint8Array
  desktopPublicKey: Uint8Array
  clientNonce: Uint8Array
  desktopNonce: Uint8Array
}

/**
 * validateMobileE2EEV2Handshake（源侧 :57-111 语义照抄）：
 * 入参 = JSON.parse 产物（Object|null）；任一校验失败 = null（调用方映射 unexpected verdict）。
 */
export function validateMobileE2EEV2Handshake(
  helloValue: Object | null,
  readyValue: Object | null
): MobileE2EEV2Handshake | null {
  const helloRec = asPlainRecord(helloValue)
  const readyRec = asPlainRecord(readyValue)
  if (
    helloRec === null ||
    readyRec === null ||
    !isExactRecord(helloValue, HELLO_KEYS) ||
    !isExactRecord(readyValue, READY_KEYS) ||
    readString(helloRec, 'type') !== 'e2ee_hello' ||
    readNumber(helloRec, 'v') !== 2 ||
    readString(readyRec, 'type') !== 'e2ee_ready' ||
    readNumber(readyRec, 'v') !== 2
  ) {
    return null
  }
  const helloCapsRec = asPlainRecord(helloRec['capabilities'])
  const readySelRec = asPlainRecord(readyRec['selection'])
  if (helloCapsRec === null || readySelRec === null) {
    return null
  }
  if (!hasExactCapabilities(helloRec['capabilities']) ||
    !hasMatchingSelection(helloRec['capabilities'], readyRec['selection'])) {
    return null
  }
  if (readString(readyRec, 'clientNonceB64') !== readString(helloRec, 'clientNonceB64')) {
    return null
  }
  const helloContext = parseContext(helloRec['context'])
  const readyContext = parseContext(readyRec['context'])
  if (helloContext === null || readyContext === null || !contextsEqual(helloContext, readyContext)) {
    return null
  }
  const clientPublicKey = decodeCanonicalBase64Bytes(readString(helloRec, 'clientPublicKeyB64'), 32)
  const desktopPublicKey = decodeCanonicalBase64Bytes(readString(readyRec, 'desktopPublicKeyB64'), 32)
  const clientNonce = decodeCanonicalBase64Bytes(readString(helloRec, 'clientNonceB64'), 32)
  const desktopNonce = decodeCanonicalBase64Bytes(readString(readyRec, 'desktopNonceB64'), 32)
  if (clientPublicKey === null || desktopPublicKey === null ||
    clientNonce === null || desktopNonce === null) {
    return null
  }
  const clientPublicKeyB64 = readString(helloRec, 'clientPublicKeyB64')
  const clientNonceB64 = readString(helloRec, 'clientNonceB64')
  const desktopPublicKeyB64 = readString(readyRec, 'desktopPublicKeyB64')
  const desktopNonceB64 = readString(readyRec, 'desktopNonceB64')
  const helloType = readString(helloRec, 'type')
  const readyType = readString(readyRec, 'type')
  return {
    hello: {
      type: helloType !== null ? helloType : '',
      v: 2,
      clientPublicKeyB64: clientPublicKeyB64 !== null ? clientPublicKeyB64 : '',
      clientNonceB64: clientNonceB64 !== null ? clientNonceB64 : '',
      capabilities: parseCapabilities(helloRec['capabilities']),
      context: helloContext
    },
    ready: {
      type: readyType !== null ? readyType : '',
      v: 2,
      desktopPublicKeyB64: desktopPublicKeyB64 !== null ? desktopPublicKeyB64 : '',
      clientNonceB64: clientNonceB64 !== null ? clientNonceB64 : '',
      desktopNonceB64: desktopNonceB64 !== null ? desktopNonceB64 : '',
      selection: parseSelection(readyRec['selection']),
      context: readyContext
    },
    clientPublicKey,
    desktopPublicKey,
    clientNonce,
    desktopNonce
  }
}

/**
 * encodeMobileE2EEV2Transcript（源侧 :113-162 字节级照抄）：
 * key schedule 输入——与 orcad 侧 transcript 字节一致 = 互操作判据（I3 移交件⑤对拍面）。
 */
export function encodeMobileE2EEV2Transcript(handshake: MobileE2EEV2Handshake): Uint8Array {
  const hello = handshake.hello
  const ready = handshake.ready
  const parts: Uint8Array[] = []
  // 源侧 :157-161 字段包裹：uint32(nameLen) + name + uint32(valueLen) + value
  //（I4 互操作修正：首版漏字段名/长度 TLV 包裹 + nonce 误用 base64 串形态 → transcript 字节
  //   与 orcad 不一致 → key schedule 全偏 → 对端解封败 4003。本件为字节级对拍修正版。）
  const pushField = (name: string, value: Uint8Array): void => {
    const nameBytes = utf8Encode(name)
    parts.push(uint32(nameBytes.length))
    parts.push(nameBytes)
    parts.push(uint32(value.length))
    parts.push(value)
  }
  // 源侧 :115-124 contextFields：五字段 · relayHostId 缺省 = utf8('')（非省略）
  const pushContextFields = (prefix: string, ctx: MobileE2EEV2Context): void => {
    pushField(prefix + '.context.protocol', utf8Encode(ctx.protocol))
    pushField(prefix + '.context.initiator', utf8Encode(ctx.initiator))
    pushField(prefix + '.context.responder', utf8Encode(ctx.responder))
    pushField(prefix + '.context.transport', utf8Encode(ctx.transport))
    const relayHostId = ctx.relayHostId
    pushField(prefix + '.context.relay-host-id', utf8Encode(relayHostId !== undefined ? relayHostId : ''))
  }
  pushField('domain', utf8Encode(MOBILE_E2EE_V2_TRANSCRIPT_DOMAIN))
  pushField('mobile-to-desktop.type', utf8Encode(hello.type))
  pushField('mobile-to-desktop.version', uint32(hello.v))
  pushField('mobile-to-desktop.client-public-key', handshake.clientPublicKey)
  pushField('mobile-to-desktop.client-nonce', handshake.clientNonce)
  pushField('mobile-to-desktop.capabilities.framing', encodeNumberList(hello.capabilities.framing))
  pushField('mobile-to-desktop.capabilities.payload-kinds',
    encodeStringList(hello.capabilities.payloadKinds))
  const offeredCiphers = hello.capabilities.ciphers
  if (offeredCiphers !== undefined) {
    pushField('mobile-to-desktop.capabilities.ciphers', encodeStringList(offeredCiphers))
  }
  pushContextFields('mobile-to-desktop', hello.context)
  pushField('desktop-to-mobile.type', utf8Encode(ready.type))
  pushField('desktop-to-mobile.version', uint32(ready.v))
  pushField('desktop-to-mobile.desktop-public-key', handshake.desktopPublicKey)
  pushField('desktop-to-mobile.client-nonce-echo', handshake.clientNonce)
  pushField('desktop-to-mobile.desktop-nonce', handshake.desktopNonce)
  pushField('desktop-to-mobile.selection.framing', uint32(ready.selection.framing))
  pushField('desktop-to-mobile.selection.payload-kinds',
    encodeStringList(ready.selection.payloadKinds))
  const selectedCipher = ready.selection.cipher
  if (selectedCipher !== undefined) {
    pushField('desktop-to-mobile.selection.cipher', utf8Encode(selectedCipher))
  }
  pushContextFields('desktop-to-mobile', ready.context)
  return concatBytes(parts)
}

// ---- 内部校验/解析助手（源侧 :164-306 语义照抄 · ArkTS 合规形态） ----

const HELLO_KEYS: string[] = ['type', 'v', 'clientPublicKeyB64', 'clientNonceB64', 'capabilities', 'context']
const READY_KEYS: string[] = ['type', 'v', 'desktopPublicKeyB64', 'clientNonceB64', 'desktopNonceB64', 'selection', 'context']

function asPlainRecord(value: Object | null | undefined): Record<string, Object> | null {
  if (value === null || value === undefined || typeof value !== 'object') {
    return null
  }
  if (Array.isArray(value)) {
    return null
  }
  return value as Record<string, Object>
}

function isPlainRecord(value: Object | null | undefined): boolean {
  return asPlainRecord(value) !== null
}

/** 源侧 isExactRecord(:299-306)：plain record + 键集排序后逐一相等（长度相等 + 逐位相等） */
function isExactRecord(value: Object | null | undefined, keys: string[]): boolean {
  const rec = asPlainRecord(value)
  if (rec === null) {
    return false
  }
  const actual = Object.keys(rec)
  const expected = keys.slice()
  actual.sort()
  expected.sort()
  if (actual.length !== expected.length) {
    return false
  }
  for (let i = 0; i < actual.length; i++) {
    if (actual[i] !== expected[i]) {
      return false
    }
  }
  return true
}

function readString(rec: Record<string, Object>, field: string): string | null {
  const value = rec[field]
  return typeof value === 'string' ? value as string : null
}

function readNumber(rec: Record<string, Object>, field: string): number | null {
  const value = rec[field]
  return typeof value === 'number' ? value as number : null
}

/** 源侧 hasExactCapabilities(:188-195) */
function hasExactCapabilities(value: Object | null | undefined): boolean {
  const rec = asPlainRecord(value)
  if (rec === null) {
    return false
  }
  return isExactRecord(value, ['framing', 'payloadKinds'].concat(
    rec['ciphers'] !== undefined ? ['ciphers'] : []
  )) &&
    arraysEqual(readNumberArray(rec['framing']), [2]) &&
    arraysEqualStrings(readStringArray(rec['payloadKinds']), ['text', 'binary']) &&
    (rec['ciphers'] === undefined || hasValidCiphers(rec['ciphers']))
}

/** 源侧 hasMatchingSelection(:197-209) */
function hasMatchingSelection(
  capabilitiesValue: Object | null | undefined,
  selectionValue: Object | null | undefined
): boolean {
  const capabilities = asPlainRecord(capabilitiesValue)
  const selection = asPlainRecord(selectionValue)
  if (capabilities === null || selection === null) {
    return false
  }
  const framing = readNumberArray(capabilities['framing'])
  const selectionFraming = readNumber(selection, 'framing')
  if (framing === null || framing.length !== 1 || selectionFraming !== framing[0]) {
    return false
  }
  if (!arraysEqualStrings(readStringArray(capabilities['payloadKinds']), readStringArray(selection['payloadKinds']))) {
    return false
  }
  const offered = capabilities['ciphers']
  const selected = selection['cipher']
  if (selected === undefined) {
    return offered === undefined || (Array.isArray(offered) && offered.length === 0)
  }
  if (typeof selected !== 'string' || !isValidCipher(selected)) {
    return false
  }
  if (offered === undefined) {
    return true
  }
  if (!Array.isArray(offered)) {
    return false
  }
  const list = offered as Object[]
  for (let i = 0; i < list.length; i++) {
    if (list[i] === selected) {
      return true
    }
  }
  return false
}

function contextsEqual(a: MobileE2EEV2Context, b: MobileE2EEV2Context): boolean {
  return a.protocol === b.protocol && a.initiator === b.initiator && a.responder === b.responder &&
    a.transport === b.transport && (a.relayHostId ?? null) === (b.relayHostId ?? null)
}

/** 源侧 parseContext(:230-250) */
function parseContext(value: Object | null | undefined): MobileE2EEV2Context | null {
  const rec = asPlainRecord(value)
  if (rec === null) {
    return null
  }
  const protocol = readString(rec, 'protocol')
  const initiator = readString(rec, 'initiator')
  const responder = readString(rec, 'responder')
  const transport = readString(rec, 'transport')
  if (protocol !== MOBILE_E2EE_V2_PROTOCOL || initiator !== 'mobile' || responder !== 'desktop' ||
    (transport !== MOBILE_E2EE_TRANSPORT_DIRECT && transport !== MOBILE_E2EE_TRANSPORT_RELAY)) {
    return null
  }
  const relayHostId = rec['relayHostId']
  if (relayHostId !== undefined) {
    if (typeof relayHostId !== 'string' || !/^[A-Za-z0-9_-]{16}$/.test(relayHostId as string)) {
      return null
    }
    return {
      protocol,
      initiator,
      responder,
      transport,
      relayHostId: relayHostId as string
    }
  }
  return { protocol, initiator, responder, transport }
}

/** 源侧 isValidCipher(:211-216) */
function isValidCipher(value: string): boolean {
  return value === MOBILE_E2EE_CIPHER_XSALSA || value === MOBILE_E2EE_CIPHER_AES_GCM
}

/** 源侧 hasValidCiphers(:218-227)：非空数组 + 逐项合法 cipher + 无重复（Set 语义 → 手工去重核对） */
function hasValidCiphers(value: Object): boolean {
  if (!Array.isArray(value)) {
    return false
  }
  const list = value as Object[]
  if (list.length === 0) {
    return false
  }
  for (let i = 0; i < list.length; i++) {
    const item = list[i]
    if (typeof item !== 'string' || !isValidCipher(item as string)) {
      return false
    }
    for (let j = i + 1; j < list.length; j++) {
      if (list[j] === item) {
        return false
      }
    }
  }
  return true
}

/** 校验产物类型化重建（transcript 编码消费 · 键集已核对） */
function parseCapabilities(value: Object | null | undefined): MobileE2EEV2Capabilities {
  const rec = asPlainRecord(value)
  const framing = rec !== null ? readNumberArray(rec['framing']) : null
  const payloadKinds = rec !== null ? readStringArray(rec['payloadKinds']) : null
  const ciphersValue = rec !== undefined && rec !== null ? rec['ciphers'] : undefined
  const result: MobileE2EEV2Capabilities = {
    framing: framing !== null ? framing : [2],
    payloadKinds: payloadKinds !== null ? payloadKinds : [MOBILE_E2EE_PAYLOAD_TEXT, MOBILE_E2EE_PAYLOAD_BINARY]
  }
  if (ciphersValue !== undefined && Array.isArray(ciphersValue)) {
    result.ciphers = ciphersValue as MobileE2EEV2Cipher[]
  }
  return result
}

function parseSelection(value: Object | null | undefined): MobileE2EEV2Selection {
  const rec = asPlainRecord(value)
  const framing = rec !== null ? readNumber(rec, 'framing') : null
  const payloadKinds = rec !== null ? readStringArray(rec['payloadKinds']) : null
  const cipherValue = rec !== null ? rec['cipher'] : undefined
  const result: MobileE2EEV2Selection = {
    framing: framing !== null ? framing : 2,
    payloadKinds: payloadKinds !== null ? payloadKinds : [MOBILE_E2EE_PAYLOAD_TEXT, MOBILE_E2EE_PAYLOAD_BINARY]
  }
  if (cipherValue !== undefined && typeof cipherValue === 'string') {
    result.cipher = cipherValue as MobileE2EEV2Cipher
  }
  return result
}

function readNumberArray(value: Object | null | undefined): number[] | null {
  if (!Array.isArray(value)) {
    return null
  }
  const list = value as Object[]
  const out: number[] = []
  for (let i = 0; i < list.length; i++) {
    if (typeof list[i] !== 'number') {
      return null
    }
    out.push(list[i] as number)
  }
  return out
}

function readStringArray(value: Object | null | undefined): MobileE2EEPayloadKind[] | null {
  if (!Array.isArray(value)) {
    return null
  }
  const list = value as Object[]
  const out: MobileE2EEPayloadKind[] = []
  for (let i = 0; i < list.length; i++) {
    if (typeof list[i] !== 'string') {
      return null
    }
    out.push(list[i] as MobileE2EEPayloadKind)
  }
  return out
}

function arraysEqual(a: number[] | null, b: number[]): boolean {
  if (a === null || a.length !== b.length) {
    return false
  }
  for (let i = 0; i < a.length; i++) {
    if (a[i] !== b[i]) {
      return false
    }
  }
  return true
}

function arraysEqualStrings(a: MobileE2EEPayloadKind[] | null, b: MobileE2EEPayloadKind[] | null): boolean {
  if (a === null || b === null || a.length !== b.length) {
    return false
  }
  for (let i = 0; i < a.length; i++) {
    if (a[i] !== b[i]) {
      return false
    }
  }
  return true
}

/** 源侧 decodeCanonicalBase64Bytes(:252-264)：canonical 严格 + 编码长度/解码长度双对账 */
function decodeCanonicalBase64Bytes(value: string | null, length: number): Uint8Array | null {
  if (value === null) {
    return null
  }
  if (value.length !== Math.ceil(length / 3) * 4) {
    return null
  }
  const bytes = decodeCanonicalBase64(value)
  if (bytes === null || bytes.length !== length) {
    return null
  }
  return bytes
}

/** 源侧 encodeNumberList(:266-278)：count 前缀 + 逐项 uint32 大端 */
function encodeNumberList(values: number[]): Uint8Array {
  const parts: Uint8Array[] = [uint32(values.length)]
  for (let i = 0; i < values.length; i++) {
    parts.push(uint32(values[i]))
  }
  return concatBytes(parts)
}

/** 源侧 encodeStringList(:280-288)：count 前缀 + 逐项 (长度 uint32 + utf8) */
function encodeStringList(values: MobileE2EEPayloadKind[]): Uint8Array {
  const parts: Uint8Array[] = [uint32(values.length)]
  for (let i = 0; i < values.length; i++) {
    const bytes = utf8Encode(values[i])
    parts.push(uint32(bytes.length))
    parts.push(bytes)
  }
  return concatBytes(parts)
}

/** 源侧 uint32(:290-294)：DataView.setUint32(0, value, false) 大端等价 = 手工字节写入 */
function uint32(value: number): Uint8Array {
  const bytes = new Uint8Array(4)
  bytes[0] = (value >>> 24) & 0xff
  bytes[1] = (value >>> 16) & 0xff
  bytes[2] = (value >>> 8) & 0xff
  bytes[3] = value & 0xff
  return bytes
}
