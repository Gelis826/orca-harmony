/**
 * pairing-offer-schema · 配对凭据七字段 schema
 *
 * SOURCE: src/shared/remote-runtime/pairing/mobile-relay-pairing-offer.ts (v1.4.326 · 转写 2026-12-30)
 * SOURCE-LINES: 115   // wc -l 口径供复核（R-E1 照抄清单核对面）
 * 
 *
 * 七字段（源 :73-88 逐字段 · FR-02「七字段合法码全还原」验收面）：
 *   v: literal(2) · endpoint: string min1 max 16K · deviceToken: string min1 max 64K ·
 *   publicKeyB64: string min1 max 4K（「Pairing pins the Curve25519 key」:80 注释）·
 *   pairedDeviceId?: string min1 max128 · scope?: 'mobile'|'runtime' · relay?: 八字段（v=1 字面量  *   directorUrl/cellUrl canonical HTTPS origin + assignmentEpoch int≥0 + relayHostId 16 字符  *   inviteToken 43 字符 + e2eeFraming=2 字面量 + inviteExpiresAt int + isPairingInviteFresh）·
 *   hostDescriptor?: { installationId UUIDv4 + machineBinding? base64url43 }.catch(undefined)
 *   ——源注释 :86「a descriptor this build cannot read is dropped, never a reason to refuse pairing」。
 *
 * superRefine 双规则（源 :90-103 照抄）：
 *   ① relay && scope==='runtime' → issue（源注释「Relay v1 supports mobile only; runtime offers
 *      would promise unsupported routing/credentials」）。
 *   ② relay && !isCanonicalBase64Key(publicKeyB64) → issue（源注释「relayHostId derives from decoded
 *      bytes; refuse permissive legacy base64 aliases here」）。
 *
 * isPairingInviteFresh（源 :12-19）：inviteExpiresAt > now && ≤ now + 10min + 30s skew
 *   （源注释「Cell-stamped expiry needs skew leeway or an ahead cell clock invalidates every invite」）。
 *
 * zod 语义对译纪律：z.object 默认 strip 未知键（不拒）；literal/regex/min/max/int 逐条
 *   手工核对；safeParse → validatePairingOffer ok/offer 二态；失败分类归 codec 层
 *   classifyInvalidPairingPayload（源 pairing.ts:186-203 语义）。
 */
import {
  PAIRING_DEVICE_TOKEN_MAX_CHARACTERS,
  PAIRING_ENDPOINT_MAX_CHARACTERS,
  PAIRING_PUBLIC_KEY_MAX_CHARACTERS,
  PAIRING_RELAY_URL_MAX_CHARACTERS
} from './pairing-limits'
import { decodeBase64, encodeBase64 } from '../nacl/nacl-base64'

/** 源侧 :11 照抄 */
export const PAIRING_OFFER_VERSION = 2

/** 源侧 :13-14 正则照抄 */
const BASE64URL_16_PATTERN = /^[A-Za-z0-9_-]{16}$/
const BASE64URL_43_PATTERN = /^[A-Za-z0-9_-]{43}$/
const CANONICAL_PUBKEY_PATTERN = /^[A-Za-z0-9+/]{43}=$/
const INSTALLATION_ID_PATTERN = /^[\da-f]{8}-[\da-f]{4}-4[\da-f]{3}-[89ab][\da-f]{3}-[\da-f]{12}$/

const MAX_INVITE_TTL_MS = 10 * 60 * 1000
// 源注释 :16：蜂窝戳过期需 skew 容差，否则超前后 cell 时钟作废所有 invite（host-proof 新鲜度同构）。
const INVITE_EXPIRY_CLOCK_SKEW_MS = 30 * 1000

/** scope 二值（源 :10 enum 照抄） */
export const PAIRING_SCOPE_MOBILE = 'mobile'
export const PAIRING_SCOPE_RUNTIME = 'runtime'

/** 源侧 :110-111 类型面（z.infer → interface 手工转写） */
export interface PairingRelay {
  v: number // literal(1)
  directorUrl: string // canonical HTTPS origin
  cellUrl: string // canonical HTTPS origin
  assignmentEpoch: number // int ≥ 0
  relayHostId: string // base64url 16
  inviteToken: string // base64url 43
  e2eeFraming: number // literal(2)
  inviteExpiresAt: number // int + isPairingInviteFresh
}

export interface RuntimeHostDescriptor {
  installationId: string // UUIDv4 形态
  machineBinding?: string // base64url 43 可选
}

export interface PairingOffer {
  v: number // literal(2)
  endpoint: string
  deviceToken: string
  publicKeyB64: string
  pairedDeviceId?: string
  scope?: string // 'mobile' | 'runtime'
  relay?: PairingRelay
  hostDescriptor?: RuntimeHostDescriptor
}

/** validatePairingOffer 产物二态（safeParse 语义对译） */
export interface PairingOfferValidation {
  ok: boolean
  offer?: PairingOffer
}

/** 源侧 :12-19 isPairingInviteFresh 照抄 */
export function isPairingInviteFresh(inviteExpiresAt: number, now: number): boolean {
  return (
    inviteExpiresAt > now &&
    inviteExpiresAt <= now + MAX_INVITE_TTL_MS + INVITE_EXPIRY_CLOCK_SKEW_MS
  )
}

/** 源侧 :21-33 isCanonicalHttpsOrigin 照抄（长度双查 + https + value === origin 全等） */
export function isCanonicalHttpsOrigin(value: string): boolean {
  if (
    value.length > PAIRING_RELAY_URL_MAX_CHARACTERS ||
    utf8ByteLength(value) > PAIRING_RELAY_URL_MAX_CHARACTERS
  ) {
    return false
  }
  const schemeIndex = value.indexOf('://')
  if (schemeIndex !== 5 || !value.startsWith('https://')) {
    return false
  }
  const rest = value.slice(8)
  if (rest.length === 0) {
    return false
  }
  // origin 全等核对：https://host[:port] 形态——路径/查询/fragment/userinfo 一律非 canonical origin
  //（源侧 value === parsed.origin 全等语义：URL.origin 不含路径/查询/fragment/userinfo/尾斜杠）。
  for (let i = 0; i < rest.length; i++) {
    const c = rest.charAt(i)
    if (c === '/' || c === '#' || c === '?' || c === '@') {
      return false
    }
  }
  // 尾斜杠形态（https://host/）≠ origin（https://host）——源侧 value === parsed.origin 同构拒绝。
  if (rest.endsWith('/')) {
    return false
  }
  return true
}

/** 源侧 :35-44 isCanonicalBase64Key 照抄（43+『=』形态 + 解码 32 字节 + 重编码全等） */
export function isCanonicalBase64Key(value: string): boolean {
  if (!CANONICAL_PUBKEY_PATTERN.test(value)) {
    return false
  }
  try {
    const decoded = base64DecodeToBytes(value)
    return decoded.length === 32 && base64EncodeFromBytes(decoded) === value
  } catch {
    return false
  }
}

/**
 * validatePairingOffer：
 * 入参 = JSON.parse 产物（Object|null）；z.object strip 语义 = 未声明键忽略不拒；
 * 逐字段核对失败 = ok:false（分类归 codec 层 classifyInvalidPairingPayload）。
 */
export function validatePairingOffer(raw: Object | null, now: number): PairingOfferValidation {
  const rec = asPlainRecord(raw)
  if (rec === null) {
    return { ok: false }
  }
  if (readNumber(rec, 'v') !== PAIRING_OFFER_VERSION) {
    return { ok: false }
  }
  const endpoint = readString(rec, 'endpoint')
  if (endpoint === null || endpoint.length < 1 || endpoint.length > PAIRING_ENDPOINT_MAX_CHARACTERS) {
    return { ok: false }
  }
  const deviceToken = readString(rec, 'deviceToken')
  if (deviceToken === null || deviceToken.length < 1 || deviceToken.length > PAIRING_DEVICE_TOKEN_MAX_CHARACTERS) {
    return { ok: false }
  }
  const publicKeyB64 = readString(rec, 'publicKeyB64')
  if (publicKeyB64 === null || publicKeyB64.length < 1 || publicKeyB64.length > PAIRING_PUBLIC_KEY_MAX_CHARACTERS) {
    return { ok: false }
  }
  const pairedDeviceIdRaw = rec['pairedDeviceId']
  let pairedDeviceId: string | undefined = undefined
  if (pairedDeviceIdRaw !== undefined) {
    if (typeof pairedDeviceIdRaw !== 'string') {
      return { ok: false }
    }
    const pdi = pairedDeviceIdRaw as string
    if (pdi.length < 1 || pdi.length > 128) {
      return { ok: false }
    }
    pairedDeviceId = pdi
  }
  const scopeRaw = rec['scope']
  let scope: string | undefined = undefined
  if (scopeRaw !== undefined) {
    if (scopeRaw !== PAIRING_SCOPE_MOBILE && scopeRaw !== PAIRING_SCOPE_RUNTIME) {
      return { ok: false }
    }
    scope = scopeRaw as string
  }
  let relay: PairingRelay | undefined = undefined
  const relayRaw = rec['relay']
  if (relayRaw !== undefined) {
    const relayRec = asPlainRecord(relayRaw)
    if (relayRec === null) {
      return { ok: false }
    }
    if (readNumber(relayRec, 'v') !== 1) {
      return { ok: false }
    }
    const directorUrl = readString(relayRec, 'directorUrl')
    const cellUrl = readString(relayRec, 'cellUrl')
    if (directorUrl === null || directorUrl.length < 1 || !isCanonicalHttpsOrigin(directorUrl)) {
      return { ok: false }
    }
    if (cellUrl === null || cellUrl.length < 1 || !isCanonicalHttpsOrigin(cellUrl)) {
      return { ok: false }
    }
    const assignmentEpoch = readNumber(relayRec, 'assignmentEpoch')
    if (assignmentEpoch === null || !Number.isInteger(assignmentEpoch) ||
      assignmentEpoch < 0 || assignmentEpoch > Number.MAX_SAFE_INTEGER) {
      return { ok: false }
    }
    const relayHostId = readString(relayRec, 'relayHostId')
    if (relayHostId === null || !BASE64URL_16_PATTERN.test(relayHostId)) {
      return { ok: false }
    }
    const inviteToken = readString(relayRec, 'inviteToken')
    if (inviteToken === null || !BASE64URL_43_PATTERN.test(inviteToken)) {
      return { ok: false }
    }
    if (readNumber(relayRec, 'e2eeFraming') !== 2) {
      return { ok: false }
    }
    const inviteExpiresAt = readNumber(relayRec, 'inviteExpiresAt')
    if (inviteExpiresAt === null || !Number.isInteger(inviteExpiresAt) ||
      !isPairingInviteFresh(inviteExpiresAt, now)) {
      return { ok: false }
    }
    relay = {
      v: 1,
      directorUrl,
      cellUrl,
      assignmentEpoch,
      relayHostId,
      inviteToken,
      e2eeFraming: 2,
      inviteExpiresAt
    }
  }
  // hostDescriptor .catch(undefined) 语义：读不出即丢弃，绝不拒配对（源注释 :86）。
  let hostDescriptor: RuntimeHostDescriptor | undefined = undefined
  const descriptorRaw = rec['hostDescriptor']
  if (descriptorRaw !== undefined) {
    const parsedDescriptor = parseHostDescriptor(descriptorRaw)
    if (parsedDescriptor !== null) {
      hostDescriptor = parsedDescriptor
    }
  }
  // superRefine 规则①（源 :91-97）：relay && scope==='runtime' → 拒（Relay v1 仅 mobile）。
  if (relay !== undefined && scope === PAIRING_SCOPE_RUNTIME) {
    return { ok: false }
  }
  // superRefine 规则②（源 :98-103）：relay && 非 canonical 32 字节公钥 → 拒。
  if (relay !== undefined && !isCanonicalBase64Key(publicKeyB64)) {
    return { ok: false }
  }
  const offer: PairingOffer = {
    v: PAIRING_OFFER_VERSION,
    endpoint,
    deviceToken,
    publicKeyB64
  }
  if (pairedDeviceId !== undefined) {
    offer.pairedDeviceId = pairedDeviceId
  }
  if (scope !== undefined) {
    offer.scope = scope
  }
  if (relay !== undefined) {
    offer.relay = relay
  }
  if (hostDescriptor !== undefined) {
    offer.hostDescriptor = hostDescriptor
  }
  return { ok: true, offer }
}

// ---- 内部助手 ----

function asPlainRecord(value: Object | null | undefined): Record<string, Object> | null {
  if (value === null || value === undefined || typeof value !== 'object' || Array.isArray(value)) {
    return null
  }
  return value as Record<string, Object>
}

function readString(rec: Record<string, Object>, field: string): string | null {
  const value = rec[field]
  return typeof value === 'string' ? value as string : null
}

function readNumber(rec: Record<string, Object>, field: string): number | null {
  const value = rec[field]
  return typeof value === 'number' ? value as number : null
}

/** RuntimeHostDescriptorSchema 手工转写（installationId UUIDv4 + machineBinding? base64url43） */
function parseHostDescriptor(value: Object): RuntimeHostDescriptor | null {
  const rec = asPlainRecord(value)
  if (rec === null) {
    return null
  }
  const installationId = readString(rec, 'installationId')
  if (installationId === null || !INSTALLATION_ID_PATTERN.test(installationId)) {
    return null
  }
  const machineBindingRaw = rec['machineBinding']
  if (machineBindingRaw !== undefined) {
    if (typeof machineBindingRaw !== 'string' || !BASE64URL_43_PATTERN.test(machineBindingRaw as string)) {
      return null
    }
  }
  const descriptor: RuntimeHostDescriptor = { installationId }
  if (machineBindingRaw !== undefined) {
    descriptor.machineBinding = machineBindingRaw as string
  }
  return descriptor
}

/** TextEncoder().encode(value).length 等价（UTF-8 字节长度 · nacl-utf8 底座） */
function utf8ByteLength(value: string): number {
  // 惰性引入避免循环：直接复用 nacl-utf8 编码长度语义（此处手工计——ASCII 等宽 · 非 ASCII 按 UTF-8 规则）
  let bytes = 0
  for (let i = 0; i < value.length; i++) {
    const code = value.charCodeAt(i)
    if (code < 0x80) {
      bytes += 1
    } else if (code < 0x800) {
      bytes += 2
    } else if (code >= 0xd800 && code <= 0xdbff && i + 1 < value.length) {
      bytes += 4
      i++
    } else {
      bytes += 3
    }
  }
  return bytes
}

/** atob 等价（isCanonicalBase64Key 内部解码 · 宽容 base64 → 字节） */
function base64DecodeToBytes(value: string): Uint8Array {
  return decodeBase64(value)
}

/** btoa 等价（isCanonicalBase64Key 重编码对账） */
function base64EncodeFromBytes(bytes: Uint8Array): string {
  return encodeBase64(bytes)
}
