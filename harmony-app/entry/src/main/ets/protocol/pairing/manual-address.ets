/**
 * manual-address · 手工地址三式解析（IPv4/IPv6/hostname/URL · NFR-02 显式错误文案）
 *
 * SOURCE: src/shared/remote-runtime/pairing/manual-address.ts (v1.4.326 · 转写 2026-12-30)
 *         + src/shared/remote-runtime/pairing/pairing-url.ts（normalizePairingUrl/isPairingWildcardHostname）
 *         + src/shared/browser/navigation/scheme-less-host-port.ts（isValidNavigationHostname 只读片段）
 * SOURCE-LINES: 91 + 41 + 12（三件 wc -l 口径供复核 · R-E1 照抄清单核对面）
 * · ERROR_MESSAGE 逐字）
 *
 * 语义锚（源注释保留 · 判定链逐条照抄）：
 *   ① 三式（任务单④「手工地址三式」）：contains '://' → normalizePairingUrl（http→ws · https→wss ·
 *      canonical 核对）｜IPv6 bracketed/裸冒号 → isValidIpv6Override｜IPv4:port / hostname[:port]。
 *   ② ERROR_MESSAGE 逐字（:12）：'Enter an IPv4/IPv6 address, hostname, or HTTP(S)/WebSocket URL'
 *      ——NFR-02「错址显式错误」验收文案底座。
 *   ③ IPv4 陷阱拒（源注释 :52-53）：「reject numeric/hex final labels: WHATWG treats them as IPv4
 *      signals and can fail or dial a different host (e.g. 123, 256.0.0.1, foo.123, foo.0x1)」
 *      ——0.0.0.0 亦拒（:50）。
 *   ④ 端口纪律（源注释 :66）：「Reject leading zeros so arbitrarily padded ports cannot evade
 *      address-length bounds through numeric coercion」——前导零拒 + 1..65535。
 *   ⑤ hostname 纪律（源注释 :55）：「Covers LAN, DDNS, MagicDNS (*.ts.net) and underscore names
 *      such as compose services」——isValidNavigationHostname = 逐 label 1..63 字符
 *      [a-z0-9](?:[a-z0-9_-]*[a-z0-9])? + 总长 ≤253（下划线允许 = compose 服务名受理）。
 *   ⑥ normalizePairingUrl（pairing-url.ts 全文）：http:→ws: · https:→wss: · ws/wss 之外拒 ·
 *      hostname 空拒 · username/password/hash 拒 · port==='0' 拒 · 通配主机名拒 ·
 *      ASCII 控制字符拒 · pathname==='/' 且无查询 → 尾斜杠剥离。
 *
 * ArkTS 转写纪律：URL 类 → 手工解析（normalizePairingUrl 语义对译）；String.match → 正则 exec；
 *   .at(-1) → 末尾索引取段。
 */
import { PAIRING_ENDPOINT_MAX_CHARACTERS } from './pairing-limits'

/** 源侧 :12 逐字（NFR-02 错址显式错误文案） */
export const MANUAL_ADDRESS_ERROR_MESSAGE =
  'Enter an IPv4/IPv6 address, hostname, or HTTP(S)/WebSocket URL'

/** 源侧 :10 类型面（ok 判别 + address/error 载荷） */
export interface ParseManualAddressResult {
  ok: boolean
  address?: string
  error?: string
}

// 源侧 :15-17 IPv4 正则照抄（IPV4_OCTET 四段 0..255 形态）
const IPV4_OCTET = '(?:25[0-5]|2[0-4][0-9]|1[0-9][0-9]|[1-9]?[0-9])'
const IPV4_REGEX = new RegExp('^(?:' + IPV4_OCTET + '\\.){3}' + IPV4_OCTET + '$')

const HOSTNAME_MAX_LENGTH = 253
const MIN_PORT = 1
const MAX_PORT = 65535
// 源侧 scheme-less-host-port.ts :11 照抄（用户内网主机名可含 label 间下划线）
const INTERNAL_HOST_LABEL_PATTERN = /^[a-z0-9](?:[a-z0-9_-]*[a-z0-9])?$/

/** 源侧 :14-58 parseManualNetworkAddress 照抄（三式判定链 + 陷阱拒 + hostname 纪律） */
export function parseManualNetworkAddress(input: string): ParseManualAddressResult {
  const trimmed = input.trim()
  if (trimmed === '' || trimmed.length > PAIRING_ENDPOINT_MAX_CHARACTERS) {
    return { ok: false, error: MANUAL_ADDRESS_ERROR_MESSAGE }
  }
  if (/\s/.test(trimmed)) {
    return { ok: false, error: MANUAL_ADDRESS_ERROR_MESSAGE }
  }
  // 式①：含 '://' → URL 规范化（http→ws · https→wss · canonical 核对）。
  if (trimmed.indexOf('://') !== -1) {
    return normalizePairingUrl(trimmed) !== null
      ? { ok: true, address: trimmed }
      : { ok: false, error: MANUAL_ADDRESS_ERROR_MESSAGE }
  }
  // 式②：IPv6（bracketed 或裸冒号形态）。
  if (isValidIpv6Override(trimmed)) {
    return { ok: true, address: trimmed }
  }
  // 式③：IPv4:port / hostname[:port]。
  const hostPort = splitHostPort(trimmed)
  const host = hostPort.host
  const port = hostPort.port
  if (host === '' || host.length > HOSTNAME_MAX_LENGTH) {
    return { ok: false, error: MANUAL_ADDRESS_ERROR_MESSAGE }
  }
  if (port !== null && !isValidPort(port)) {
    return { ok: false, error: MANUAL_ADDRESS_ERROR_MESSAGE }
  }
  if (IPV4_REGEX.test(host) && host !== '0.0.0.0') {
    return { ok: true, address: trimmed }
  }
  // 源注释 :52-53：真 IPv4 受理后拒数字/hex 末段（WHATWG 视作 IPv4 信号可致误拨）。
  const labels = host.split('.')
  const lastLabel = labels[labels.length - 1] !== undefined ? labels[labels.length - 1] : ''
  if (/^[0-9]+$/.test(lastLabel) || /^0x[0-9a-f]*$/i.test(lastLabel)) {
    return { ok: false, error: MANUAL_ADDRESS_ERROR_MESSAGE }
  }
  // 源注释 :55：LAN/DDNS/MagicDNS(*.ts.net)/下划线名（compose 服务）受理。
  if (isValidNavigationHostname(host.toLowerCase())) {
    return { ok: true, address: trimmed }
  }
  return { ok: false, error: MANUAL_ADDRESS_ERROR_MESSAGE }
}

interface HostPortSplit {
  host: string
  port: string | null
}

/** 源侧 :61-66 splitHostPort（单冒号才分端口 · IPv6 先解析故此处裸多冒号 = 整体主机名） */
function splitHostPort(value: string): HostPortSplit {
  const firstColon = value.indexOf(':')
  if (firstColon === -1 || value.indexOf(':', firstColon + 1) !== -1) {
    return { host: value, port: null }
  }
  return { host: value.slice(0, firstColon), port: value.slice(firstColon + 1) }
}

/** 源侧 :68-73 isValidPort（前导零拒 + 1..65535 · 数字强制转换逃逸防线） */
function isValidPort(port: string): boolean {
  if (!/^[1-9][0-9]*$/.test(port)) {
    return false
  }
  const value = Number(port)
  return value >= MIN_PORT && value <= MAX_PORT
}

/**
 * 源侧 :75-87 isValidIpv6Override（ArkTS 无 URL 类 → 语义对译）：
 * bracketed '[host]'[:port] 或裸冒号形态；hostname '::' 拒；端口合法核对；
 * 源侧 new URL('ws://['+hostname+']') 判定 = hostname 含 ':'（URL hostname 保括号内冒号）
 * 且非通配——手工对译 = hostname.includes(':') && !isPairingWildcardHostname。
 */
function isValidIpv6Override(value: string): boolean {
  const bracketMatch = /^\[([^\]]+)\](?::(\d+))?$/.exec(value)
  const bracketed = bracketMatch !== null
  const hostname = bracketed ? bracketMatch![1] : value
  const port = bracketed ? bracketMatch![2] : undefined
  if ((!bracketed && value.indexOf(':') === -1) || hostname === '::' ||
    (port !== undefined && port !== '' && !isValidPort(port))) {
    return false
  }
  // 源侧 :85-90 = new URL('ws://['+hostname+']') 解析判定（invalid IPv6 = 解析抛 = false）
  // + url.hostname.includes(':') + 非通配——ArkTS 无 URL 类 → IPv6 形态校验对译。
  return isValidIpv6AddressForm(hostname) && !isPairingWildcardHostname(hostname)
}

/**
 * IPv6 地址形态校验（源侧 :85-90 URL 解析判定的手工对译——WHATWG IPv6 parser 接受集）：
 * 2..8 组 1..4 hex + 至多一个 '::' 压缩（:: 单独/前导/尾随均合法）；内嵌 IPv4 尾
 * （::ffff:1.2.3.4 类）= 两组 hex 语义等价受理。非 IPv6 冒号串（10.0.2.2:06768 类）拒。
 */
function isValidIpv6AddressForm(hostname: string): boolean {
  if (hostname.indexOf(':') === -1 || hostname.length > 45) {
    return false
  }
  const compression = hostname.split('::')
  if (compression.length > 2) {
    return false // 至多一个 '::'
  }
  const groupPattern = /^[0-9a-fA-F]{1,4}$/
  if (compression.length === 1) {
    const groups = hostname.split(':')
    if (groups.length !== 8) {
      return false
    }
    for (let i = 0; i < groups.length; i++) {
      if (!groupPattern.test(groups[i])) {
        return false
      }
    }
    return true
  }
  const leftGroups = compression[0] === '' ? [] : compression[0].split(':')
  const rightGroups = compression[1] === '' ? [] : compression[1].split(':')
  if (leftGroups.length > 7 || rightGroups.length > 7 || leftGroups.length + rightGroups.length > 7) {
    return false
  }
  for (let i = 0; i < leftGroups.length; i++) {
    if (!groupPattern.test(leftGroups[i])) {
      return false
    }
  }
  for (let i = 0; i < rightGroups.length; i++) {
    const group = rightGroups[i]
    // 内嵌 IPv4 尾（::ffff:1.2.3.4 类）= 两组 hex 等价（WHATWG IPv6 parser 受理集对译）。
    if (i === rightGroups.length - 1 && IPV4_REGEX.test(group)) {
      continue
    }
    if (!groupPattern.test(group)) {
      return false
    }
  }
  return true
}

// ---- pairing-url.ts 语义对译（normalizePairingUrl + isPairingWildcardHostname + 控制字符查） ----

/**
 * 源侧 pairing-url.ts :3-29 normalizePairingUrl（手工 URL 解析对译）：
 * 长度/控制字符查 → 协议 http→ws · https→wss → ws/wss 之外拒 → hostname 空拒 →
 * username/password/hash 拒 → port '0' 拒 → 通配主机名拒 → pathname '/' 且无查询 → 尾斜杠剥离。
 */
export function normalizePairingUrl(value: string): string | null {
  if (value.length > PAIRING_ENDPOINT_MAX_CHARACTERS || containsAsciiControlCharacter(value)) {
    return null
  }
  const schemeIndex = value.indexOf('://')
  if (schemeIndex <= 0) {
    return null
  }
  let protocol = value.slice(0, schemeIndex).toLowerCase()
  let rest = value.slice(schemeIndex + 3)
  if (protocol === 'http') {
    protocol = 'ws'
  } else if (protocol === 'https') {
    protocol = 'wss'
  }
  if (protocol !== 'ws' && protocol !== 'wss') {
    return null
  }
  // authority 段 = 至首个 /?#；userinfo（@）拒；hash（#）拒。
  let cut = rest.length
  for (let i = 0; i < rest.length; i++) {
    const c = rest.charAt(i)
    if (c === '/' || c === '?' || c === '#') {
      cut = i
      break
    }
  }
  const authority = rest.slice(0, cut)
  const tail = rest.slice(cut)
  if (authority.indexOf('@') !== -1) {
    return null // username/password 拒（源 :19-20）
  }
  if (tail.indexOf('#') !== -1) {
    return null // hash 拒（源 :20）
  }
  // host[:port] 拆分。
  let hostPart = authority
  let portPart = ''
  const colonIndex = authority.lastIndexOf(':')
  if (colonIndex !== -1) {
    hostPart = authority.slice(0, colonIndex)
    portPart = authority.slice(colonIndex + 1)
  }
  if (hostPart === '') {
    return null // hostname 空拒（源 :19）
  }
  if (portPart === '0') {
    return null // port '0' 拒（源 :20）
  }
  if (isPairingWildcardHostname(hostPart)) {
    return null // 通配主机名拒（源 :21）
  }
  // pathname 处理（源 :23-26）：'/' 且无查询 → 尾斜杠剥离；其余原样。
  // URL 规范化对译纪律：端口省略形态（:80/:443 缺省）不回填（源侧 endpoint.toString() 同语义）；
  // 其余段（authority/path/search）原样保全——语义核对由「规范化结果可再解析回同形」保证。
  const qIndex = tail.indexOf('?')
  const pathname = qIndex === -1 ? tail : tail.slice(0, qIndex)
  const search = qIndex === -1 ? '' : tail.slice(qIndex)
  let formatted = protocol + '://' + authority + pathname + search
  if (pathname === '/' && search === '') {
    formatted = formatted.replace(/\/$/, '')
  }
  return formatted
}

/** 源侧 pairing-url.ts :38-45 isPairingWildcardHostname 照抄（去括号小写后四形态核对） */
export function isPairingWildcardHostname(hostname: string): boolean {
  const normalized = hostname.replace(/^\[|\]$/g, '').toLowerCase()
  return (
    normalized === '*' ||
    normalized === '0.0.0.0' ||
    normalized === '::' ||
    normalized === '::ffff:0:0'
  )
}

/** 源侧 pairing-url.ts :31-36 containsAsciiControlCharacter 照抄（码位 ≤31 或 127 拒） */
function containsAsciiControlCharacter(value: string): boolean {
  for (let i = 0; i < value.length; i++) {
    const code = value.charCodeAt(i)
    if (code <= 31 || code === 127) {
      return true
    }
  }
  return false
}

/** 源侧 scheme-less-host-port.ts :13-20 isValidNavigationHostname 照抄（逐 label 形态 + 总长 ≤253） */
export function isValidNavigationHostname(name: string): boolean {
  if (name.length === 0 || name.length > 253) {
    return false
  }
  const labels = name.split('.')
  for (let i = 0; i < labels.length; i++) {
    const label = labels[i]
    if (label.length === 0 || label.length > 63 || !INTERNAL_HOST_LABEL_PATTERN.test(label)) {
      return false
    }
  }
  return true
}
