/**
 * pairing-offer-codec · 配对凭据解码/编码（九型失败枚举 + 双入口 + URL 严格校验 · FR-02 主路径）
 *
 * SOURCE: src/shared/remote-runtime/pairing/pairing.ts (v1.4.326 · 转写 2026-12-30)
 * SOURCE-LINES: 222   // wc -l 口径供复核（R-E1 照抄清单核对面）
 * 
 *
 * 语义锚（逐条照抄 · NFR-02 九型文案验收面）：
 *   ① 九型枚举（:13-23 逐字）：empty / extra-text-or-quotes / whitespace-in-code /
 *      incomplete-code / mobile-only / expired-link / unsupported-version /
 *      incompatible-payload / invalid-input。
 *   ② parsePairingCodeDetailed 判定链（:96-159 逐条）：超长→invalid-input · 空→empty ·
 *      包裹引号/附言→extra-text-or-quotes · orca:// URL 提取失败→invalid-input ·
 *      其他 scheme（^[a-z][a-z0-9+.-]*://）→invalid-input · 含空白→whitespace-in-code
 *      （isOrcaUrl||eyJ 前缀才归此型，否则 invalid-input）· base64 规范化 throw→incomplete-code
 *      （同前缀判别）· JSON 解码/解析 throw→incomplete-code（json.trimStart().startsWith('{') 判别）·
 *      schema 失败→classifyInvalidPairingPayload（:186-203：非 record→invalid-input ·
 *      scope==='mobile'→mobile-only · v!==2→unsupported-version · relay.inviteExpiresAt<=now→
 *      expired-link · 其余→incompatible-payload）。
 *   ③ 双入口（:77 注释「Mobile paste accepts either the copied deep link or bare base64 code」）：
 *      orca:// deep link 与裸 base64 码双形态受理。
 *   ④ extractPairingCodeFromUrl（:56-75）：protocol==='orca:' && hostname==='pair' 精确核对
 *      （源注释「Exact pairing host prevents prefix matches such as orca://pairing from carrying
 *      runtime credentials」）· pathname ''/'/' · searchParams code || hash。
 *      ArkTS 无 URL 类 → 手工解析（协议/主机/路径/查询/fragment 五段 · 语义对译）。
 *   ⑤ encodePairingOffer（:31-42）：schema.parse 后 JSON.stringify → base64url（+→- · /→_ ·
 *      去尾=）→ 'orca://pair?code=' 前缀（源注释 :41「Android camera intents and Expo Router
 *      retain custom-scheme query parameters more reliably than fragments」）· 超 PAIRING_CODE_
 *      MAX_CHARACTERS throw 'Pairing offer exceeds safe size'。
 *
 * ArkTS 转写纪律：URL 类 → 手工五段解析；Buffer → nacl-base64/nacl-utf8；unknown → Object|null。
 */
import {
  PAIRING_OFFER_VERSION,
  PairingOffer,
  validatePairingOffer
} from './pairing-offer-schema'
import { normalizePairingBase64, decodeBase64ToUtf8 } from './pairing-base64'
import {
  PAIRING_CODE_MAX_CHARACTERS,
  PAIRING_INPUT_MAX_CHARACTERS
} from './pairing-limits'
import { encodeBase64 } from '../nacl/nacl-base64'
import { utf8Encode } from '../nacl/nacl-utf8'

/** 九型失败枚举（源 :13-23 逐字 · string 常量承载 · NFR-02 文案底座） */
export const PAIRING_FAIL_EMPTY = 'empty'
export const PAIRING_FAIL_EXTRA_TEXT_OR_QUOTES = 'extra-text-or-quotes'
export const PAIRING_FAIL_WHITESPACE_IN_CODE = 'whitespace-in-code'
export const PAIRING_FAIL_INCOMPLETE_CODE = 'incomplete-code'
export const PAIRING_FAIL_MOBILE_ONLY = 'mobile-only'
export const PAIRING_FAIL_EXPIRED_LINK = 'expired-link'
export const PAIRING_FAIL_UNSUPPORTED_VERSION = 'unsupported-version'
export const PAIRING_FAIL_INCOMPATIBLE_PAYLOAD = 'incompatible-payload'
export const PAIRING_FAIL_INVALID_INPUT = 'invalid-input'
export type PairingCodeParseFailureReason = string

/** 源侧 :25-27 解析产物二态（ok 判别 + offer/reason 载荷） */
export interface ParsePairingCodeDetailedResult {
  ok: boolean
  offer?: PairingOffer
  reason?: PairingCodeParseFailureReason
}

/**
 * 源侧 :31-42 encodePairingOffer 照抄（schema.parse 后序列化 → base64url → deep link）。
 * now 注入位 = 源侧 createPairingOfferSchema(now) 语义（主机自签 invite 过期核对钟）。
 */
export function encodePairingOffer(offer: PairingOffer, now?: () => number): string {
  const clock = now !== undefined ? now() : Date.now()
  const validated = validatePairingOffer(offer as Object, clock)
  if (!validated.ok) {
    throw new Error('Invalid pairing offer')
  }
  const json = JSON.stringify(offer)
  const base64 = encodeBase64(utf8Encode(json))
  const base64url = base64.replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, '')
  if (base64url.length > PAIRING_CODE_MAX_CHARACTERS) {
    throw new Error('Pairing offer exceeds safe size')
  }
  // 源注释 :41：Android camera intents 与 Expo Router 对 custom-scheme 查询参数的保留比 fragment 可靠。
  return 'orca://pair?code=' + base64url
}

/** 源侧 :44-54 decodePairingOffer 照抄（URL 长度核对 → 提取 → 解码） */
export function decodePairingOffer(url: string): PairingOffer {
  if (url.length > PAIRING_INPUT_MAX_CHARACTERS) {
    throw new Error('Invalid pairing URL: pairing code exceeds safe size')
  }
  const code = extractPairingCodeFromUrl(url)
  if (code === null) {
    throw new Error('Invalid pairing URL: must start with orca://pair and include a pairing code')
  }
  return decodePairingBase64(code)
}

/**
 * 源侧 :56-75 extractPairingCodeFromUrl（ArkTS 无 URL 类 → 手工五段解析 · 语义对译）：
 * protocol 'orca:' + hostname 'pair' 精确 + pathname ''/'/' + code 查询参数 || hash。
 */
export function extractPairingCodeFromUrl(url: string): string | null {
  if (!url.toLowerCase().startsWith('orca://')) {
    return null
  }
  let rest = url.slice(7) // 'orca://' 后
  // 分段：authority（至首个 /?#）· path · query · fragment
  let cut = rest.length
  for (let i = 0; i < rest.length; i++) {
    const c = rest.charAt(i)
    if (c === '/' || c === '?' || c === '#') {
      cut = i
      break
    }
  }
  const authority = rest.slice(0, cut)
  rest = rest.slice(cut)
  // hostname 精确核对（源注释 :61-62：'pair' 全等——前缀匹配如 orca://pairing 不得携凭据；
  // 端口形态 'pair:<digits>' 主机名仍为 'pair'——URL.hostname 语义对译）。
  let hostname = authority
  const portIndex = authority.indexOf(':')
  if (portIndex !== -1) {
    hostname = authority.slice(0, portIndex)
    const port = authority.slice(portIndex + 1)
    if (!/^[0-9]*$/.test(port)) {
      return null
    }
  }
  if (hostname !== 'pair') {
    return null
  }
  let path = ''
  let queryWithFragment = ''
  if (rest.startsWith('/')) {
    const qIndex = rest.indexOf('?')
    const hIndex = rest.indexOf('#')
    if (qIndex === -1 && hIndex === -1) {
      path = rest
    } else if (qIndex !== -1 && (hIndex === -1 || qIndex < hIndex)) {
      path = rest.slice(0, qIndex)
      queryWithFragment = rest.slice(qIndex)
    } else {
      path = rest.slice(0, hIndex)
      queryWithFragment = rest.slice(hIndex)
    }
    rest = rest.slice(path.length)
  } else if (rest.startsWith('?') || rest.startsWith('#')) {
    queryWithFragment = rest
    rest = ''
  }
  // pathname ''/'/' 核对（源 :64）
  if (path !== '' && path !== '/') {
    return null
  }
  // searchParams.get('code')（源 :66）——查询段 'code=' 参数提取（base64url 字母表无 %/& 歧义）。
  if (queryWithFragment.startsWith('?')) {
    const query = queryWithFragment.slice(1)
    const hashIndex = query.indexOf('#')
    const queryPart = hashIndex === -1 ? query : query.slice(0, hashIndex)
    const pairs = queryPart.split('&')
    for (let i = 0; i < pairs.length; i++) {
      const pair = pairs[i]
      const eq = pair.indexOf('=')
      if (eq > 0 && pair.slice(0, eq) === 'code') {
        const value = pair.slice(eq + 1)
        if (value.length > 0) {
          return value
        }
      }
    }
  }
  // hash 兜底（源 :69：parsed.hash.slice(1) || null）
  const hashIndex = rest.indexOf('#')
  if (hashIndex !== -1) {
    const hash = rest.slice(hashIndex + 1)
    return hash.length > 0 ? hash : null
  }
  const qHashIndex = queryWithFragment.indexOf('#')
  if (qHashIndex !== -1) {
    const hash = queryWithFragment.slice(qHashIndex + 1)
    return hash.length > 0 ? hash : null
  }
  return null
}

/** 源侧 :78-93 parsePairingCode（宽容版：失败 = null · 双入口受理） */
export function parsePairingCode(input: string): PairingOffer | null {
  if (input.length > PAIRING_INPUT_MAX_CHARACTERS) {
    return null
  }
  const trimmed = input.trim()
  if (!trimmed) {
    return null
  }
  try {
    if (trimmed.toLowerCase().startsWith('orca://')) {
      return decodePairingOffer(trimmed)
    }
    return decodePairingBase64(trimmed)
  } catch {
    return null
  }
}

/** 源侧 :96-159 parsePairingCodeDetailed（九型判定链逐条 · NFR-02 验收面） */
export function parsePairingCodeDetailed(input: string, now?: number): ParsePairingCodeDetailedResult {
  if (input.length > PAIRING_INPUT_MAX_CHARACTERS) {
    return { ok: false, reason: PAIRING_FAIL_INVALID_INPUT }
  }
  const trimmed = input.trim()
  if (!trimmed) {
    return { ok: false, reason: PAIRING_FAIL_EMPTY }
  }
  if (hasSurroundingQuotesOrExtraText(trimmed)) {
    return { ok: false, reason: PAIRING_FAIL_EXTRA_TEXT_OR_QUOTES }
  }

  const isOrcaUrl = trimmed.toLowerCase().startsWith('orca://')
  let code: string
  if (isOrcaUrl) {
    const extracted = extractPairingCodeFromUrl(trimmed)
    if (extracted === null) {
      return { ok: false, reason: PAIRING_FAIL_INVALID_INPUT }
    }
    code = extracted
  } else {
    if (/^[a-z][a-z0-9+.-]*:\/\//i.test(trimmed)) {
      return { ok: false, reason: PAIRING_FAIL_INVALID_INPUT }
    }
    code = trimmed
  }

  if (/\s/.test(code)) {
    return {
      ok: false,
      reason:
        isOrcaUrl || /^eyJ[A-Za-z0-9+/_-]{8,}/.test(code)
          ? PAIRING_FAIL_WHITESPACE_IN_CODE
          : PAIRING_FAIL_INVALID_INPUT
    }
  }

  let base64: string
  try {
    base64 = normalizePairingBase64(code)
  } catch {
    return {
      ok: false,
      reason:
        isOrcaUrl || /^eyJ[A-Za-z0-9+/_-]+={0,2}$/.test(code)
          ? PAIRING_FAIL_INCOMPLETE_CODE
          : PAIRING_FAIL_INVALID_INPUT
    }
  }

  let raw: Object | null = null
  let json = ''
  try {
    json = decodeBase64ToUtf8(base64)
    raw = JSON.parse(json)
  } catch {
    return {
      ok: false,
      reason: isOrcaUrl || jsonTrimStart(json).startsWith('{')
        ? PAIRING_FAIL_INCOMPLETE_CODE
        : PAIRING_FAIL_INVALID_INPUT
    }
  }

  const validated = validatePairingOffer(raw, now !== undefined ? now : Date.now())
  if (validated.ok) {
    return { ok: true, offer: validated.offer }
  }
  return { ok: false, reason: classifyInvalidPairingPayload(raw) }
}

// ---- 内部助手（源侧 :161-212 语义照抄） ----

/** 源侧 :161-169 stripOuterWrappers（'\"\\`<> 包裹剥离） */
function stripOuterWrappers(value: string): string {
  let start = 0
  while (start < value.length && '\'"`<'.indexOf(value.charAt(start)) !== -1) {
    start += 1
  }
  let end = value.length
  while (end > start && '\'"`>'.indexOf(value.charAt(end - 1)) !== -1) {
    end -= 1
  }
  return value.slice(start, end)
}

/** 源侧 :171-184 hasSurroundingQuotesOrExtraText（前缀附言/尾随引号/剥离后仍为码三查） */
function hasSurroundingQuotesOrExtraText(trimmed: string): boolean {
  const lower = trimmed.toLowerCase()
  const pairIndex = lower.indexOf('orca://pair')
  if (pairIndex > 0) {
    return true
  }
  if (pairIndex === 0 && /['"`>]$/.test(trimmed)) {
    return true
  }
  const unwrapped = stripOuterWrappers(trimmed).trim()
  if (
    unwrapped !== trimmed &&
    (unwrapped.toLowerCase().startsWith('orca://') || /^eyJ[A-Za-z0-9+/_-]{8,}/.test(unwrapped))
  ) {
    return true
  }
  return false
}

/** 源侧 :186-203 classifyInvalidPairingPayload（schema 失败五查分类） */
function classifyInvalidPairingPayload(raw: Object | null): PairingCodeParseFailureReason {
  if (!isPlainRecord(raw)) {
    return PAIRING_FAIL_INVALID_INPUT
  }
  const rec = raw as Record<string, Object>
  if (rec['scope'] === 'mobile') {
    return PAIRING_FAIL_MOBILE_ONLY
  }
  const v = rec['v']
  if (typeof v === 'number' && v !== PAIRING_OFFER_VERSION) {
    return PAIRING_FAIL_UNSUPPORTED_VERSION
  }
  const relayRaw = rec['relay']
  if (isPlainRecord(relayRaw)) {
    const relayRec = relayRaw as Record<string, Object>
    const inviteExpiresAt = relayRec['inviteExpiresAt']
    if (typeof inviteExpiresAt === 'number' && inviteExpiresAt <= Date.now()) {
      return PAIRING_FAIL_EXPIRED_LINK
    }
  }
  return PAIRING_FAIL_INCOMPATIBLE_PAYLOAD
}

function isPlainRecord(value: Object | null): boolean {
  return value !== null && typeof value === 'object' && !Array.isArray(value)
}

/** 源侧 :214-219 decodeBase64ToUtf8 等价（nacl 底座 · pairing-base64 件承载） */
function decodePairingBase64(base64url: string): PairingOffer {
  const base64 = normalizePairingBase64(base64url)
  const json = decodeBase64ToUtf8(base64)
  const raw: Object | null = JSON.parse(json)
  const validated = validatePairingOffer(raw, Date.now())
  if (!validated.ok) {
    throw new Error('Invalid pairing offer payload')
  }
  return validated.offer as PairingOffer
}

/** String.prototype.trimStart 等价（JSON 前导空白剥离） */
function jsonTrimStart(value: string): string {
  let start = 0
  while (start < value.length) {
    const code = value.charCodeAt(start)
    if (code === 0x20 || code === 0x09 || code === 0x0a || code === 0x0d || code === 0x0c) {
      start += 1
    } else {
      break
    }
  }
  return value.slice(start)
}
