/**
 * PairingCodec.test · I4 配对解码 L-Unit 用例集（九型 per-type + 七字段全还原 + 手工地址三式）
 *
 * 覆盖（任务单⑤验收面 · FR-02/NFR-02）：
 *   A. 九型失败枚举 per-type（源 pairing.ts:13-23 逐字 · 判定链 :96-159 逐型触发）
 *   B. 七字段合法码全还原（encode→decode 往返 · v/endpoint/deviceToken/publicKeyB64/
 *      pairedDeviceId/scope/relay/hostDescriptor 八字段形态 + 双入口 orca:// URL 与裸码）
 *   C. 手工地址三式（URL 规范化 / IPv6 / IPv4:port+hostname · ERROR_MESSAGE 逐字 · 陷阱拒）
 *   D. superRefine 双规则（relay+runtime 拒 / relay+非 canonical 公钥拒）+ TTL/skew 边界
 */
import { describe, it, expect } from '@ohos/hypium'
import {
  parsePairingCodeDetailed,
  parsePairingCode,
  encodePairingOffer,
  decodePairingOffer,
  extractPairingCodeFromUrl,
  PAIRING_FAIL_EMPTY,
  PAIRING_FAIL_EXTRA_TEXT_OR_QUOTES,
  PAIRING_FAIL_WHITESPACE_IN_CODE,
  PAIRING_FAIL_INCOMPLETE_CODE,
  PAIRING_FAIL_MOBILE_ONLY,
  PAIRING_FAIL_EXPIRED_LINK,
  PAIRING_FAIL_UNSUPPORTED_VERSION,
  PAIRING_FAIL_INCOMPATIBLE_PAYLOAD,
  PAIRING_FAIL_INVALID_INPUT
} from '../main/ets/protocol/pairing/pairing-offer-codec'
import {
  PairingOffer,
  PAIRING_OFFER_VERSION,
  isPairingInviteFresh
} from '../main/ets/protocol/pairing/pairing-offer-schema'
import {
  parseManualNetworkAddress,
  normalizePairingUrl,
  MANUAL_ADDRESS_ERROR_MESSAGE
} from '../main/ets/protocol/pairing/manual-address'
import { utf8Encode } from '../main/ets/protocol/nacl/nacl-utf8'
import { encodeBase64 } from '../main/ets/protocol/nacl/nacl-base64'

/** 七字段合法凭据夹具（relay 带新鲜 invite · hostDescriptor UUIDv4 形态） */
function validOffer(now: number): PairingOffer {
  const offer: PairingOffer = {
    v: PAIRING_OFFER_VERSION,
    endpoint: 'ws://100.73.95.120:6768',
    deviceToken: 'i4-lunit-device-token-abc',
    publicKeyB64: 'AAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAA=',
    pairedDeviceId: 'i4-lunit-device-01',
    scope: 'mobile' // superRefine①：relay 在场时 scope 须 mobile（runtime+relay 拒）
  }
  offer.relay = {
    v: 1,
    directorUrl: 'https://director.example.com',
    cellUrl: 'https://cell.example.com',
    assignmentEpoch: 7,
    relayHostId: 'abcdefghijklmnop', // base64url 16
    inviteToken: 'ABCDEFGHIJKLMNOPQRSTUVWXYZ0123456789abcdefg', // base64url 43
    e2eeFraming: 2,
    inviteExpiresAt: now + 60_000 // 60s 后过期（TTL 内）
  }
  offer.hostDescriptor = {
    installationId: '550e8400-e29b-41d4-a716-446655440000'
  }
  return offer
}

/** 裸 JSON 码构造（base64url · 无填充） */
function bareCode(json: string): string {
  return encodeBase64(utf8Encode(json))
    .replace(/\+/g, '-')
    .replace(/\//g, '_')
    .replace(/=+$/, '')
}

export default function pairingCodecTest() {
  describe('Pairing_九型失败枚举', () => {
    const now = 1_700_000_000_000

    it('lunit_pairing_type_empty', 0, () => {
      const r = parsePairingCodeDetailed('', now)
      expect(r.ok).assertFalse()
      expect(r.reason).assertEqual(PAIRING_FAIL_EMPTY)
      // 纯空白 trim 后 = empty
      expect(parsePairingCodeDetailed('   ', now).reason).assertEqual(PAIRING_FAIL_EMPTY)
    })

    it('lunit_pairing_type_extra_text_or_quotes', 0, () => {
      const code = bareCode(JSON.stringify(validOffer(now)))
      // 前缀附言（orca://pair 前仍有文本 → pairIndex > 0）
      expect(parsePairingCodeDetailed('text orca://pair?code=' + code, now).reason)
        .assertEqual(PAIRING_FAIL_EXTRA_TEXT_OR_QUOTES)
      // 引号包裹（剥离后仍为码：eyJ 前缀 + 8 位以上 → 三查命中）
      expect(parsePairingCodeDetailed('"' + code + '"', now).reason)
        .assertEqual(PAIRING_FAIL_EXTRA_TEXT_OR_QUOTES)
      // orca URL 尾随引号（pairIndex === 0 + 尾引号）
      expect(parsePairingCodeDetailed('"orca://pair?code=' + code + '"', now).reason)
        .assertEqual(PAIRING_FAIL_EXTRA_TEXT_OR_QUOTES)
    })

    it('lunit_pairing_type_whitespace_in_code', 0, () => {
      // eyJ 前缀 + 8 位以上码字符 + 空白 → whitespace-in-code（判别式 :236-243）
      const r = parsePairingCodeDetailed('eyJabcdefgh def', now)
      expect(r.ok).assertFalse()
      expect(r.reason).assertEqual(PAIRING_FAIL_WHITESPACE_IN_CODE)
      // 无 eyJ 前缀 + 空白 → invalid-input（判别分流）
      expect(parsePairingCodeDetailed('zzz yyy', now).reason).assertEqual(PAIRING_FAIL_INVALID_INPUT)
    })

    it('lunit_pairing_type_incomplete_code', 0, () => {
      // eyJ 前缀 + 截断（%4===1 坏形态）→ incomplete-code
      const r = parsePairingCodeDetailed('eyJabcde', now) // 7 字符 %4=3 合法形态但 JSON 解码坏
      expect(r.ok).assertFalse()
      expect(r.reason).assertEqual(PAIRING_FAIL_INCOMPLETE_CODE)
      // orca URL 内坏码 → incomplete-code（isOrcaUrl 分流）
      const r2 = parsePairingCodeDetailed('orca://pair?code=eyJabcde', now)
      expect(r2.reason).assertEqual(PAIRING_FAIL_INCOMPLETE_CODE)
    })

    it('lunit_pairing_type_mobile_only', 0, () => {
      // schema 失败（endpoint 空）+ scope='mobile' → mobile-only（分类先于其他）
      const json = JSON.stringify({
        v: 2,
        endpoint: '',
        deviceToken: 'tok',
        publicKeyB64: 'AAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAA=',
        scope: 'mobile'
      })
      const r = parsePairingCodeDetailed(bareCode(json), now)
      expect(r.ok).assertFalse()
      expect(r.reason).assertEqual(PAIRING_FAIL_MOBILE_ONLY)
    })

    it('lunit_pairing_type_unsupported_version', 0, () => {
      const json = JSON.stringify({
        v: 1, // 非 2 → schema 拒 → 分类 unsupported-version
        endpoint: 'ws://host:6768',
        deviceToken: 'tok',
        publicKeyB64: 'AAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAA='
      })
      const r = parsePairingCodeDetailed(bareCode(json), now)
      expect(r.ok).assertFalse()
      expect(r.reason).assertEqual(PAIRING_FAIL_UNSUPPORTED_VERSION)
    })

    it('lunit_pairing_type_expired_link', 0, () => {
      // relay invite 过期（inviteExpiresAt <= now）→ schema 拒（TTL 核对）→ 分类 expired-link
      const offerJson: Record<string, Object> = {
        v: 2,
        endpoint: 'ws://host:6768',
        deviceToken: 'tok',
        publicKeyB64: 'AAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAA=',
        // scope 缺省（分类链：scope 查先于 relay 过期查——带 mobile 会误归 mobile-only）
        relay: {
          v: 1,
          directorUrl: 'https://director.example.com',
          cellUrl: 'https://cell.example.com',
          assignmentEpoch: 7,
          relayHostId: 'abcdefghijklmnop',
          inviteToken: 'ABCDEFGHIJKLMNOPQRSTUVWXYZ0123456789abcdefg',
          e2eeFraming: 2,
          inviteExpiresAt: now - 1000 // 已过期（< 注入 now）
        }
      }
      const r = parsePairingCodeDetailed(bareCode(JSON.stringify(offerJson)), now)
      expect(r.ok).assertFalse()
      expect(r.reason).assertEqual(PAIRING_FAIL_EXPIRED_LINK)
    })

    it('lunit_pairing_type_incompatible_payload', 0, () => {
      // 合法形态但字段越界（endpoint 超长）→ schema 拒 → 分类兜底 incompatible-payload
      const json: Record<string, Object> = {
        v: 2,
        endpoint: 'ws://'.padEnd(17 * 1024, 'x'), // > 16KB 上限
        deviceToken: 'tok',
        publicKeyB64: 'AAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAA='
      }
      const r = parsePairingCodeDetailed(bareCode(JSON.stringify(json)), now)
      expect(r.ok).assertFalse()
      expect(r.reason).assertEqual(PAIRING_FAIL_INCOMPATIBLE_PAYLOAD)
    })

    it('lunit_pairing_type_invalid_input', 0, () => {
      // 非码字符（base64 字符集外 · 无 eyJ 前缀）→ invalid-input
      const r = parsePairingCodeDetailed('not a code!!!', now)
      expect(r.ok).assertFalse()
      expect(r.reason).assertEqual(PAIRING_FAIL_INVALID_INPUT)
      // 其他 scheme URL → invalid-input
      expect(parsePairingCodeDetailed('https://example.com/pair?code=x', now).reason)
        .assertEqual(PAIRING_FAIL_INVALID_INPUT)
      // orca:// 但提取失败（主机名非 pair）→ invalid-input
      expect(parsePairingCodeDetailed('orca://pairing?code=abc', now).reason)
        .assertEqual(PAIRING_FAIL_INVALID_INPUT)
    })
  })

  describe('Pairing_七字段全还原', () => {
    const now = Date.now() // decode/parsePairingCode 走真实钟（TTL 核对）

    it('lunit_pairing_encode_decode_roundtrip_full', 0, () => {
      const offer = validOffer(now)
      // encode → orca:// deep link
      const url = encodePairingOffer(offer, () => now)
      expect(url.indexOf('orca://pair?code=') === 0).assertTrue()
      // decode 还原 → 七字段（+relay+hostDescriptor）全核对
      const decoded = decodePairingOffer(url)
      expect(decoded.v).assertEqual(PAIRING_OFFER_VERSION)
      expect(decoded.endpoint).assertEqual('ws://100.73.95.120:6768')
      expect(decoded.deviceToken).assertEqual('i4-lunit-device-token-abc')
      expect(decoded.publicKeyB64).assertEqual('AAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAA=')
      expect(decoded.pairedDeviceId).assertEqual('i4-lunit-device-01')
      expect(decoded.scope).assertEqual('mobile')
      const relay = decoded.relay
      expect(relay !== undefined).assertTrue()
      expect((relay as { v: number }).v).assertEqual(1)
      expect((relay as { directorUrl: string }).directorUrl).assertEqual('https://director.example.com')
      expect((relay as { cellUrl: string }).cellUrl).assertEqual('https://cell.example.com')
      expect((relay as { assignmentEpoch: number }).assignmentEpoch).assertEqual(7)
      expect((relay as { relayHostId: string }).relayHostId).assertEqual('abcdefghijklmnop')
      expect((relay as { inviteToken: string }).inviteToken)
        .assertEqual('ABCDEFGHIJKLMNOPQRSTUVWXYZ0123456789abcdefg')
      expect((relay as { e2eeFraming: number }).e2eeFraming).assertEqual(2)
      expect((relay as { inviteExpiresAt: number }).inviteExpiresAt).assertEqual(now + 60_000)
      const descriptor = decoded.hostDescriptor
      expect(descriptor !== undefined).assertTrue()
      expect((descriptor as { installationId: string }).installationId)
        .assertEqual('550e8400-e29b-41d4-a716-446655440000')
    })

    it('lunit_pairing_dual_entry_bare_code', 0, () => {
      const offer = validOffer(now)
      // 双入口①：orca:// deep link
      const url = encodePairingOffer(offer, () => now)
      const viaUrl = parsePairingCodeDetailed(url, now)
      expect(viaUrl.ok).assertTrue()
      expect((viaUrl.offer as PairingOffer).endpoint).assertEqual('ws://100.73.95.120:6768')
      // 双入口②：裸 base64 码
      const bare = url.slice('orca://pair?code='.length)
      const viaBare = parsePairingCodeDetailed(bare, now)
      expect(viaBare.ok).assertTrue()
      expect((viaBare.offer as PairingOffer).deviceToken).assertEqual('i4-lunit-device-token-abc')
      // 宽容版 parsePairingCode 双入口
      expect(parsePairingCode(url) !== null).assertTrue()
      expect(parsePairingCode(bare) !== null).assertTrue()
      expect(parsePairingCode('garbage!!!') === null).assertTrue()
    })

    it('lunit_pairing_minimal_five_field', 0, () => {
      // 最小五字段（v/endpoint/deviceToken/publicKeyB64 · 可选面全缺）合法
      const json: Record<string, Object> = {
        v: 2,
        endpoint: 'ws://10.0.2.2:6768',
        deviceToken: 'min-token',
        publicKeyB64: 'AAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAA='
      }
      const r = parsePairingCodeDetailed(bareCode(JSON.stringify(json)), now)
      expect(r.ok).assertTrue()
      const offer = r.offer as PairingOffer
      expect(offer.endpoint).assertEqual('ws://10.0.2.2:6768')
      expect(offer.pairedDeviceId === undefined).assertTrue()
      expect(offer.scope === undefined).assertTrue()
      expect(offer.relay === undefined).assertTrue()
    })

    it('lunit_pairing_extract_url_strictness', 0, () => {
      // 精确主机名核对（源注释 :61-62：orca://pairing 前缀不得携凭据）
      expect(extractPairingCodeFromUrl('orca://pair?code=ABC')).assertEqual('ABC')
      expect(extractPairingCodeFromUrl('orca://pair#ABC')).assertEqual('ABC')
      expect(extractPairingCodeFromUrl('orca://pairing?code=ABC')).assertNull()
      expect(extractPairingCodeFromUrl('orca://pair/path?code=ABC')).assertNull()
      expect(extractPairingCodeFromUrl('https://pair?code=ABC')).assertNull()
      expect(extractPairingCodeFromUrl('orca://pair')).assertNull()
      // 查询参数优先于 fragment（源 :66-69 语义）
      expect(extractPairingCodeFromUrl('orca://pair?code=ABC#frag')).assertEqual('ABC')
    })

    it('lunit_pairing_superrefine_relay_runtime_and_pubkey', 0, () => {
      // superRefine①：relay + scope='runtime' → 拒（Relay v1 仅 mobile）
      const offer = validOffer(now)
      offer.scope = 'runtime' // mobile+relay 合法 → 改 runtime 触发规则①
      // encode 内 validate 应拒——encodePairingOffer 对坏 offer throw
      let threw = false
      try {
        encodePairingOffer(offer, () => now)
      } catch {
        threw = true
      }
      expect(threw).assertTrue()
      // superRefine②：relay + 非 canonical 公钥 → 拒（scope=mobile 绕开规则①）
      const offer2 = validOffer(now)
      offer2.scope = 'mobile'
      offer2.publicKeyB64 = 'short-key' // 非 canonical 32B
      let threw2 = false
      try {
        encodePairingOffer(offer2, () => now)
      } catch {
        threw2 = true
      }
      expect(threw2).assertTrue()
      // 对照：relay + mobile + canonical 公钥 → 合法
      const offer3 = validOffer(now)
      offer3.scope = 'mobile'
      const url3 = encodePairingOffer(offer3, () => now)
      expect(url3.indexOf('orca://pair?code=') === 0).assertTrue()
    })

    it('lunit_pairing_invite_ttl_skew_boundary', 0, () => {
      // isPairingInviteFresh 边界：> now && <= now + 10min + 30s skew
      const now = 1_700_000_000_000
      expect(isPairingInviteFresh(now + 1, now)).assertTrue()
      expect(isPairingInviteFresh(now, now)).assertFalse() // 恰 = now 拒（> 严格）
      expect(isPairingInviteFresh(now + 10 * 60 * 1000 + 30 * 1000, now)).assertTrue() // skew 上限内
      expect(isPairingInviteFresh(now + 10 * 60 * 1000 + 30 * 1000 + 1, now)).assertFalse() // 超 skew 拒
    })
  })

  describe('Pairing_手工地址三式', () => {
    it('lunit_manual_address_url_form', 0, () => {
      // 式①：含 '://' → normalizePairingUrl（http→ws · https→wss）
      const r1 = parseManualNetworkAddress('http://10.0.2.2:6768')
      expect(r1.ok).assertTrue()
      expect(r1.address).assertEqual('http://10.0.2.2:6768')
      const r2 = parseManualNetworkAddress('https://orca.example.com')
      expect(r2.ok).assertTrue()
      const r3 = parseManualNetworkAddress('ws://100.73.95.120:6768')
      expect(r3.ok).assertTrue()
      // 非 ws/wss 系（ftp）→ 拒
      expect(parseManualNetworkAddress('ftp://host').ok).assertFalse()
      // 规范化语义：http→ws / https→wss / 尾斜杠剥离 / port 0 拒 / 通配拒
      expect(normalizePairingUrl('http://host:6768')).assertEqual('ws://host:6768')
      expect(normalizePairingUrl('https://host')).assertEqual('wss://host')
      expect(normalizePairingUrl('ws://host/')).assertEqual('ws://host')
      expect(normalizePairingUrl('ws://host:0')).assertNull()
      expect(normalizePairingUrl('ws://0.0.0.0')).assertNull()
      expect(normalizePairingUrl('ws://user@host')).assertNull()
      expect(normalizePairingUrl('ws://host#frag')).assertNull()
    })

    it('lunit_manual_address_ipv6_form', 0, () => {
      // 式②：IPv6 bracketed / 裸冒号
      expect(parseManualNetworkAddress('[::1]').ok).assertTrue()
      expect(parseManualNetworkAddress('[fe80::1]:6768').ok).assertTrue()
      expect(parseManualNetworkAddress('fe80::1').ok).assertTrue() // 裸冒号 IPv6
      expect(parseManualNetworkAddress('::').ok).assertFalse() // 全冒号拒
      expect(parseManualNetworkAddress('[::1]:0').ok).assertFalse() // port 0 拒
      expect(parseManualNetworkAddress('[::1]:99999').ok).assertFalse() // port 越界拒
    })

    it('lunit_manual_address_ipv4_hostname_form', 0, () => {
      // 式③：IPv4:port / hostname[:port]
      expect(parseManualNetworkAddress('10.0.2.2').ok).assertTrue()
      expect(parseManualNetworkAddress('10.0.2.2:6768').ok).assertTrue()
      expect(parseManualNetworkAddress('orca-phone.local').ok).assertTrue()
      expect(parseManualNetworkAddress('compose_service').ok).assertTrue() // 下划线名（compose 服务）
      expect(parseManualNetworkAddress('host.ts.net').ok).assertTrue() // MagicDNS
      // 0.0.0.0 拒（源 :50）
      expect(parseManualNetworkAddress('0.0.0.0').ok).assertFalse()
      // 数字/hex 末段陷阱拒（源注释 :52-53：123 / 256.0.0.1 / foo.123 / foo.0x1）
      expect(parseManualNetworkAddress('123').ok).assertFalse()
      expect(parseManualNetworkAddress('256.0.0.1').ok).assertFalse()
      expect(parseManualNetworkAddress('foo.123').ok).assertFalse()
      expect(parseManualNetworkAddress('foo.0x1').ok).assertFalse()
      // 端口前导零拒（源注释 :66）
      expect(parseManualNetworkAddress('10.0.2.2:06768').ok).assertFalse()
      expect(parseManualNetworkAddress('10.0.2.2:65536').ok).assertFalse()
      // 空白/空/超长拒
      expect(parseManualNetworkAddress('').ok).assertFalse()
      expect(parseManualNetworkAddress('has space').ok).assertFalse()
      expect(parseManualNetworkAddress('a'.repeat(17 * 1024)).ok).assertFalse()
      // ERROR_MESSAGE 逐字（NFR-02 文案底座）
      expect(MANUAL_ADDRESS_ERROR_MESSAGE)
        .assertEqual('Enter an IPv4/IPv6 address, hostname, or HTTP(S)/WebSocket URL')
      expect(parseManualNetworkAddress('bad!!host').error).assertEqual(MANUAL_ADDRESS_ERROR_MESSAGE)
    })
  })
}
