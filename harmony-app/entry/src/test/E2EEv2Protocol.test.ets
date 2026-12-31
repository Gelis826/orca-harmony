/**
 * E2EEv2Protocol.test · I4 E2EE v2 协议层 L-Unit 用例集（node 载体 · tools/localunit）
 *
 * 覆盖（任务单⑤验收面）：
 *   A. v2 帧序：nonce 24B/header 42B 形态 / seal-open 往返（跨会话 host 侧原语对拍）/
 *      counter 失序 null / MAX_COUNTER 边界（R-E2 裁决落记录：BigInt API 合法 + 2^64 超界拒）
 *   B. v2 契约：validate 合法路径 / nonce 回声拒 / context 不等拒 / 非 canonical 32B 拒 /
 *      transcript 确定性（互操作判据底座）
 *   C. v2 会话：hello 形态 / classifyReady 三型（accepted/host_key_mismatch/unexpected）
 *   D. 物理通道核：counter desync 三用例（第5次 throw / 第4次不 throw / 成功归零）+
 *      auth 相位解密失败直抛 + host_key_mismatch 显式拒绝（钉住文案）+ 全流状态机
 *   E. SM-2 HandshakeFsm：三态迁移 / 非法迁移抛 / stillAwaiting 复查 / close 文案
 *   F. 压缩帧：encode-read 往返 / claim 超限拒 / MIN_BYTES 阈值
 *
 * 互操作判据（同构）：host 侧 = sealMobileE2EEV2Frame/openMobileE2EEV2Frame 原语直调
 * （direction/key/counter 显式 · 与 orcad 侧封开帧同构）——fixture schedule = 会话内部调度同构重建
 * （同 sharedSecret/transcript/nonce → 同密钥四元组）。
 */
import { describe, it, expect } from '@ohos/hypium'
import { NaClPrimitivesArkts } from '../main/ets/protocol/nacl/nacl-primitives'
import { RngSource } from '../main/ets/protocol/nacl/nacl-rng'
import { utf8Encode, utf8Decode } from '../main/ets/protocol/nacl/nacl-utf8'
import { equalBytes } from '../main/ets/protocol/nacl/nacl-bytes'
import { decodeBase64, encodeBase64 } from '../main/ets/protocol/nacl/nacl-base64'
import { V2KeySchedule } from '../main/ets/protocol/nacl/nacl-types'
import {
  validateMobileE2EEV2Handshake,
  encodeMobileE2EEV2Transcript,
  MobileE2EEV2Handshake,
  MOBILE_E2EE_TRANSPORT_DIRECT,
  MOBILE_E2EE_CIPHER_XSALSA
} from '../main/ets/protocol/e2ee/e2ee-v2-contract'
import {
  sealMobileE2EEV2Frame,
  openMobileE2EEV2Frame,
  MAX_COUNTER,
  NONCE_LENGTH,
  HEADER_LENGTH,
  MOBILE_E2EE_DIRECTION_M2D,
  MOBILE_E2EE_DIRECTION_D2M
} from '../main/ets/protocol/e2ee/e2ee-v2-framing'
import {
  PairedE2EEV2ClientSession,
  V2_READY_ACCEPTED,
  V2_READY_HOST_KEY_MISMATCH,
  V2_READY_UNEXPECTED
} from '../main/ets/protocol/e2ee/e2ee-v2-client-session'
import {
  createPairedE2EEClientHandshake,
  PairedE2EEClientHandshake,
  PAIRED_E2EE_FRAMING_V2,
  PAIRED_E2EE_HOST_KEY_MISMATCH_MESSAGE
} from '../main/ets/protocol/e2ee/e2ee-client-handshake'
import {
  PairedE2EEV2ChannelCore,
  PairedE2EEHostKeyMismatchError,
  CHANNEL_STATE_AWAITING_READY,
  CHANNEL_STATE_AWAITING_AUTHENTICATED,
  CHANNEL_STATE_READY,
  MAX_CONSECUTIVE_DECRYPT_FAILURES
} from '../main/ets/protocol/e2ee/e2ee-physical-channel-core'
import {
  encodeCompressedFrame,
  readCompressedFrame,
  inflateCompressedFrame,
  COMPRESSED_FRAME_MIN_BYTES,
  COMPRESSED_PAYLOAD_TEXT,
  COMPRESSED_FRAME_HEADER_BYTES,
  REMOTE_RUNTIME_MAX_OUTBOUND_JSON_BYTES
} from '../main/ets/protocol/e2ee/e2ee-compressed-frame'
import {
  HandshakeFsm,
  HANDSHAKE_STATE_AWAITING_READY,
  HANDSHAKE_STATE_AWAITING_AUTHENTICATED,
  HANDSHAKE_STATE_READY,
  sendRemoteRuntimeTokenAuth,
  formatRemoteRuntimeCloseMessage
} from '../main/ets/protocol/e2ee/e2ee-handshake-fsm'

/** 确定性序列源（ohosTest NaClSmoke SeqRng 同构 · L-Unit 可复现判据） */
class SeqRng implements RngSource {
  private readonly seed: Uint8Array
  private cursor: number = 0
  constructor(seed: Uint8Array) {
    this.seed = seed
  }
  fill(out: Uint8Array, offset: number, length: number): void {
    for (let i = 0; i < length; i++) {
      out[offset + i] = this.seed[this.cursor % this.seed.length]
      this.cursor += 1
    }
  }
}

/** throw 断言助手（hypium 桩无 assertThrows · try/catch 捕获核对） */
function captureThrow(fn: () => void): Error | null {
  try {
    fn()
    return null
  } catch (error) {
    return error instanceof Error ? error : new Error(String(error))
  }
}

// ---- 流装配（D 组 desync/mismatch/状态机 + A 组互操作对拍共用） ----

interface FlowFixture {
  core: PairedE2EEV2ChannelCore
  coreHandshake: PairedE2EEClientHandshake
  sent: (string | Uint8Array)[]
  onTextPayloads: string[]
  onBinaryPayloads: Uint8Array[]
  readyJson: string
  transcriptHashB64: string
  schedule: V2KeySchedule
  /** host 侧封帧（D2M · desktopToMobileKey · host outbound counter 自增 0n 起） */
  hostSealText: (json: string) => string
  /** host 侧开帧（M2D · mobileToDesktopKey · host inbound counter 自增 0n 起） */
  hostOpenText: (frameB64: string) => string | null
  /** host 侧开帧（指定 counter · 核对 client outbound 历史计数 · 不自增） */
  hostOpenTextAt: (frameB64: string, counter: bigint) => string | null
}

function setupCoreFlow(): FlowFixture {
  const clientPrim = new NaClPrimitivesArkts(new SeqRng(utf8Encode('orca-i4-lunit-client')))
  const desktopPrim = new NaClPrimitivesArkts(new SeqRng(utf8Encode('orca-i4-lunit-desktop')))
  const desktopKP = desktopPrim.generateKeyPair()
  const pinnedB64 = desktopPrim.encodeBase64(desktopKP.publicKey) // host 真钥（accepted 路径）
  const desktopNonce = desktopPrim.randomBytes(32)
  const clientKP = clientPrim.generateKeyPair()
  const clientNonce = clientPrim.randomBytes(32)
  const clientPubB64 = clientPrim.encodeBase64(clientKP.publicKey)

  const coreHandshake = createPairedE2EEClientHandshake({
    primitives: clientPrim,
    hostPublicKeyB64: pinnedB64,
    framing: PAIRED_E2EE_FRAMING_V2,
    transport: MOBILE_E2EE_TRANSPORT_DIRECT,
    clientKeyPair: clientKP,
    clientNonce
  })
  const sent: (string | Uint8Array)[] = []
  const onTextPayloads: string[] = []
  const onBinaryPayloads: Uint8Array[] = []
  const core = new PairedE2EEV2ChannelCore({
    handshake: coreHandshake,
    credential: { kind: 'token', deviceToken: 'i4-lunit-token' },
    send: (frame) => {
      sent.push(frame)
    },
    onAuthenticated: () => {},
    onText: (text) => {
      onTextPayloads.push(text)
    },
    onBinary: (bytes) => {
      onBinaryPayloads.push(bytes)
    },
    onError: () => {}
  })
  core.start()
  const helloObj = JSON.parse(sent[0] as string)

  // ready 夹具（host 侧形态：clientNonce 回声 + context 同 hello + selection 匹配能力集 + host 真钥）
  const readyRec: Record<string, Object> = {
    type: 'e2ee_ready',
    v: 2,
    desktopPublicKeyB64: desktopPrim.encodeBase64(desktopKP.publicKey), // host 真钥（钉住面另议）
    clientNonceB64: (helloObj as Record<string, Object>)['clientNonceB64'],
    desktopNonceB64: desktopPrim.encodeBase64(desktopNonce),
    selection: { framing: 2, payloadKinds: ['text', 'binary'], cipher: MOBILE_E2EE_CIPHER_XSALSA },
    context: (helloObj as Record<string, Object>)['context']
  }
  const readyJson = JSON.stringify(readyRec)
  core.handleMessage(readyJson) // → awaiting_authenticated + auth 帧发出（counter 0 · sealAuthSync）

  // fixture schedule = 会话内部调度同构重建（同 sharedSecret/transcript/nonce → 同密钥四元组）
  const clientHandshakeObj = validateMobileE2EEV2Handshake(helloObj, JSON.parse(readyJson))
  if (clientHandshakeObj === null) {
    throw new Error('client handshake validation failed')
  }
  const clientShared = clientPrim.deriveSharedKey(clientKP.secretKey, desktopKP.publicKey)
  const schedule = clientPrim.deriveV2KeyScheduleFn({
    sharedSecret: clientShared,
    transcript: encodeMobileE2EEV2Transcript(clientHandshakeObj),
    clientNonce,
    desktopNonce
  })

  // host 侧封开帧助手（counter 自增 · 与 orcad 侧封开帧同构）
  let hostOutbound: bigint = 0n
  let hostInbound: bigint = 0n
  const hostSealText = (json: string): string => {
    const frame = sealMobileE2EEV2Frame({
      payload: utf8Encode(json),
      key: schedule.desktopToMobileKey,
      sessionId: schedule.sessionId,
      direction: MOBILE_E2EE_DIRECTION_D2M,
      payloadKind: 'text',
      counter: hostOutbound,
      sealSecretbox: desktopPrim.sealSecretbox
    })
    hostOutbound += 1n
    return encodeBase64(frame)
  }
  const hostOpenText = (frameB64: string): string | null => {
    const plaintext = openMobileE2EEV2Frame({
      frame: decodeBase64(frameB64),
      key: schedule.mobileToDesktopKey,
      sessionId: schedule.sessionId,
      direction: MOBILE_E2EE_DIRECTION_M2D,
      payloadKind: 'text',
      expectedCounter: hostInbound,
      cipher: MOBILE_E2EE_CIPHER_XSALSA,
      openSecretbox: desktopPrim.openSecretbox
    })
    if (plaintext === null) {
      return null
    }
    hostInbound += 1n
    return utf8Decode(plaintext)
  }
  const hostOpenTextAt = (frameB64: string, counter: bigint): string | null => {
    const plaintext = openMobileE2EEV2Frame({
      frame: decodeBase64(frameB64),
      key: schedule.mobileToDesktopKey,
      sessionId: schedule.sessionId,
      direction: MOBILE_E2EE_DIRECTION_M2D,
      payloadKind: 'text',
      expectedCounter: counter,
      cipher: MOBILE_E2EE_CIPHER_XSALSA,
      openSecretbox: desktopPrim.openSecretbox
    })
    return plaintext === null ? null : utf8Decode(plaintext)
  }

  const transcriptHashB64 = core.getTranscriptHashB64()
  if (transcriptHashB64 === null) {
    throw new Error('transcript hash missing after ready')
  }
  return {
    core,
    coreHandshake,
    sent,
    onTextPayloads,
    onBinaryPayloads,
    readyJson,
    transcriptHashB64,
    schedule,
    hostSealText,
    hostOpenText,
    hostOpenTextAt
  }
}

/** 全流装配：ready + auth reply 双通 → READY 态（desync/状态机/互操作用例消费） */
function setupAuthenticatedFlow(): FlowFixture {
  const fixture = setupCoreFlow()
  const replyRec: Record<string, Object> = {
    type: 'e2ee_authenticated',
    v: 2,
    transcriptHashB64: fixture.transcriptHashB64
  }
  fixture.core.handleMessage(fixture.hostSealText(JSON.stringify(replyRec)))
  if (fixture.core.getState() !== CHANNEL_STATE_READY) {
    throw new Error('authenticated flow failed: state=' + fixture.core.getState())
  }
  return fixture
}

export default function e2EEv2ProtocolTest() {
  describe('E2EEv2_帧序与计数', () => {
    it('lunit_v2_nonce_layout_and_frame_shape', 0, () => {
      // nonce 24B / header 42B（sessionId 32 + dir 1 + kind 1 + uint64 8）常量核对
      expect(NONCE_LENGTH).assertEqual(24)
      expect(HEADER_LENGTH).assertEqual(42)
      const prim = new NaClPrimitivesArkts(new SeqRng(utf8Encode('orca-i4-lunit-framing')))
      const key = prim.randomBytes(32)
      const sessionId = prim.randomBytes(32)
      const payload = utf8Encode('hello-v2-frame')
      const frame = sealMobileE2EEV2Frame({
        payload,
        key,
        sessionId,
        direction: MOBILE_E2EE_DIRECTION_M2D,
        payloadKind: 'text',
        counter: 0n,
        sealSecretbox: prim.sealSecretbox
      })
      // 帧形态：nonce 24B + secretbox(header 42B + payload + overhead 16B)
      expect(frame.length).assertEqual(NONCE_LENGTH + HEADER_LENGTH + payload.length + 16)
      // counter 0 vs 1 → nonce 尾 8B 异 → 帧异（计数入 nonce 布局）
      const frame1 = sealMobileE2EEV2Frame({
        payload,
        key,
        sessionId,
        direction: MOBILE_E2EE_DIRECTION_M2D,
        payloadKind: 'text',
        counter: 1n,
        sealSecretbox: prim.sealSecretbox
      })
      expect(equalBytes(frame, frame1)).assertFalse()
      // direction/kind 入 nonce：M2D text vs M2D binary 帧异
      const frameBin = sealMobileE2EEV2Frame({
        payload,
        key,
        sessionId,
        direction: MOBILE_E2EE_DIRECTION_M2D,
        payloadKind: 'binary',
        counter: 0n,
        sealSecretbox: prim.sealSecretbox
      })
      expect(equalBytes(frame, frameBin)).assertFalse()
      // open 对称：counter 0 开成功 · expectedCounter 1 失序 null
      const opened = openMobileE2EEV2Frame({
        frame,
        key,
        sessionId,
        direction: MOBILE_E2EE_DIRECTION_M2D,
        payloadKind: 'text',
        expectedCounter: 0n,
        openSecretbox: prim.openSecretbox
      })
      expect(opened !== null).assertTrue()
      expect(utf8Decode(opened as Uint8Array)).assertEqual('hello-v2-frame')
      const desync = openMobileE2EEV2Frame({
        frame,
        key,
        sessionId,
        direction: MOBILE_E2EE_DIRECTION_M2D,
        payloadKind: 'text',
        expectedCounter: 1n,
        openSecretbox: prim.openSecretbox
      })
      expect(desync).assertNull()
    })

    it('lunit_v2_max_counter_boundary', 0, () => {
      // R-E2 裁决落记录：BigInt API 在 ets-loader TS 4.9.5-r4 合法（lib.es2020.bigint       // SDK d.ts 自身 bigint 字面量）——MAX_COUNTER=2^64-1 合法封帧；2^64 超界 fail-closed 抛。
      expect(MAX_COUNTER).assertEqual((1n << 64n) - 1n)
      const prim = new NaClPrimitivesArkts(new SeqRng(utf8Encode('orca-i4-lunit-maxcounter')))
      const key = prim.randomBytes(32)
      const sessionId = prim.randomBytes(32)
      const maxFrame = sealMobileE2EEV2Frame({
        payload: utf8Encode('max'),
        key,
        sessionId,
        direction: MOBILE_E2EE_DIRECTION_M2D,
        payloadKind: 'text',
        counter: MAX_COUNTER,
        sealSecretbox: prim.sealSecretbox
      })
      expect(maxFrame.length > 0).assertTrue()
      const overflow = captureThrow(() => {
        sealMobileE2EEV2Frame({
          payload: utf8Encode('overflow'),
          key,
          sessionId,
          direction: MOBILE_E2EE_DIRECTION_M2D,
          payloadKind: 'text',
          counter: (1n << 64n),
          sealSecretbox: prim.sealSecretbox
        })
      })
      expect(overflow !== null).assertTrue()
      expect((overflow as Error).message.indexOf('Invalid E2EE v2 counter') === 0).assertTrue()
    })

    it('lunit_v2_open_wrong_key_null', 0, () => {
      const fixture = setupAuthenticatedFlow()
      fixture.core.sendText('key-check')
      const frameB64 = fixture.sent[fixture.sent.length - 1] as string
      // 错误密钥 open = null（secretbox 认证语义）
      const wrongPrim = new NaClPrimitivesArkts(new SeqRng(utf8Encode('orca-i4-lunit-wrongkey')))
      const opened = openMobileE2EEV2Frame({
        frame: decodeBase64(frameB64),
        key: wrongPrim.randomBytes(32),
        sessionId: fixture.schedule.sessionId,
        direction: MOBILE_E2EE_DIRECTION_M2D,
        payloadKind: 'text',
        expectedCounter: 0n,
        cipher: MOBILE_E2EE_CIPHER_XSALSA,
        openSecretbox: wrongPrim.openSecretbox
      })
      expect(opened).assertNull()
    })
  })

  describe('E2EEv2_契约校验', () => {
    it('lunit_v2_validate_valid_and_transcript_determinism', 0, () => {
      const fixture = setupCoreFlow()
      const helloObj = JSON.parse(fixture.sent[0] as string)
      const readyObj = JSON.parse(fixture.readyJson)
      const h1 = validateMobileE2EEV2Handshake(helloObj, readyObj)
      expect(h1 !== null).assertTrue()
      expect((h1 as MobileE2EEV2Handshake).hello.type).assertEqual('e2ee_hello')
      expect((h1 as MobileE2EEV2Handshake).ready.type).assertEqual('e2ee_ready')
      expect((h1 as MobileE2EEV2Handshake).clientPublicKey.length).assertEqual(32)
      expect((h1 as MobileE2EEV2Handshake).desktopNonce.length).assertEqual(32)
      // transcript 确定性：重校验 → 同字节（互操作判据底座）
      const h2 = validateMobileE2EEV2Handshake(helloObj, readyObj)
      const t1 = encodeMobileE2EEV2Transcript(h1 as MobileE2EEV2Handshake)
      const t2 = encodeMobileE2EEV2Transcript(h2 as MobileE2EEV2Handshake)
      expect(equalBytes(t1, t2)).assertTrue()
      expect(t1.length > 0).assertTrue()
      // 异 nonce → 异 transcript
      const tamperedReady = JSON.parse(fixture.readyJson) as Record<string, Object>
      tamperedReady['desktopNonceB64'] = encodeBase64(new NaClPrimitivesArkts(
        new SeqRng(utf8Encode('orca-i4-lunit-othernonce'))).randomBytes(32))
      const h3 = validateMobileE2EEV2Handshake(helloObj, tamperedReady)
      const t3 = encodeMobileE2EEV2Transcript(h3 as MobileE2EEV2Handshake)
      expect(equalBytes(t1, t3)).assertFalse()
    })

    it('lunit_v2_validate_nonce_echo_mismatch_null', 0, () => {
      const fixture = setupCoreFlow()
      const helloObj = JSON.parse(fixture.sent[0] as string)
      const readyRec: Record<string, Object> = {
        type: 'e2ee_ready',
        v: 2,
        desktopPublicKeyB64: encodeBase64(new Uint8Array(32)),
        clientNonceB64: encodeBase64(new Uint8Array(32)), // 非回声（全零 ≠ hello nonce）
        desktopNonceB64: encodeBase64(new Uint8Array(32)),
        selection: { framing: 2, payloadKinds: ['text', 'binary'] },
        context: (helloObj as Record<string, Object>)['context']
      }
      expect(validateMobileE2EEV2Handshake(helloObj, readyRec)).assertNull()
    })

    it('lunit_v2_validate_context_mismatch_null', 0, () => {
      const fixture = setupCoreFlow()
      const helloObj = JSON.parse(fixture.sent[0] as string)
      const readyRec: Record<string, Object> = {
        type: 'e2ee_ready',
        v: 2,
        desktopPublicKeyB64: (helloObj as Record<string, Object>)['clientPublicKeyB64'],
        clientNonceB64: (helloObj as Record<string, Object>)['clientNonceB64'],
        desktopNonceB64: encodeBase64(new Uint8Array(32)),
        selection: { framing: 2, payloadKinds: ['text', 'binary'] },
        context: {
          protocol: 'orca-mobile-e2ee',
          initiator: 'desktop', // 错位：initiator 应 = mobile
          responder: 'mobile',
          transport: 'direct'
        }
      }
      expect(validateMobileE2EEV2Handshake(helloObj, readyRec)).assertNull()
    })

    it('lunit_v2_validate_non_canonical_32B_null', 0, () => {
      const fixture = setupCoreFlow()
      const helloObj = JSON.parse(fixture.sent[0] as string)
      const readyRec: Record<string, Object> = {
        type: 'e2ee_ready',
        v: 2,
        desktopPublicKeyB64: 'short-key', // 非 canonical 32B（长度核对拒）
        clientNonceB64: (helloObj as Record<string, Object>)['clientNonceB64'],
        desktopNonceB64: encodeBase64(new Uint8Array(32)),
        selection: { framing: 2, payloadKinds: ['text', 'binary'] },
        context: (helloObj as Record<string, Object>)['context']
      }
      expect(validateMobileE2EEV2Handshake(helloObj, readyRec)).assertNull()
    })
  })

  describe('E2EEv2_会话与通道核', () => {
    it('lunit_v2_session_hello_shape', 0, () => {
      const session = PairedE2EEV2ClientSession.create({
        primitives: new NaClPrimitivesArkts(new SeqRng(utf8Encode('orca-i4-lunit-hello'))),
        desktopPublicKeyB64: encodeBase64(new Uint8Array(32)),
        transport: MOBILE_E2EE_TRANSPORT_DIRECT
      })
      expect(session.hello.type).assertEqual('e2ee_hello')
      expect(session.hello.v).assertEqual(2)
      expect(session.hello.clientPublicKeyB64.length).assertEqual(44)
      expect(session.hello.clientNonceB64.length).assertEqual(44)
      expect(session.hello.capabilities.framing[0]).assertEqual(2)
      expect(session.isReady()).assertFalse()
    })

    it('lunit_v2_classify_ready_three_verdicts', 0, () => {
      const prim = new NaClPrimitivesArkts(new SeqRng(utf8Encode('orca-i4-lunit-verdicts')))
      const desktopKP = prim.generateKeyPair()
      const desktopPubB64 = prim.encodeBase64(desktopKP.publicKey)
      const clientKP = prim.generateKeyPair()
      const clientNonce = prim.randomBytes(32)
      const session = PairedE2EEV2ClientSession.create({
        primitives: prim,
        desktopPublicKeyB64: desktopPubB64,
        transport: MOBILE_E2EE_TRANSPORT_DIRECT,
        clientKeyPair: clientKP,
        clientNonce
      })
      const helloRec = session.hello as Object as Record<string, Object>
      // accepted：合法 ready（回声 nonce + 同 context + 匹配 selection）
      const goodReady: Record<string, Object> = {
        type: 'e2ee_ready',
        v: 2,
        desktopPublicKeyB64: desktopPubB64,
        clientNonceB64: helloRec['clientNonceB64'],
        desktopNonceB64: prim.encodeBase64(prim.randomBytes(32)),
        selection: { framing: 2, payloadKinds: ['text', 'binary'] },
        context: helloRec['context']
      }
      expect(session.classifyReady(goodReady)).assertEqual(V2_READY_ACCEPTED)
      // host_key_mismatch：合法 ready 但 desktop 公钥 ≠ 钉住
      const wrongKeySession = PairedE2EEV2ClientSession.create({
        primitives: new NaClPrimitivesArkts(new SeqRng(utf8Encode('orca-i4-lunit-mismatch'))),
        desktopPublicKeyB64: encodeBase64(new Uint8Array(32).fill(0xbb)),
        transport: MOBILE_E2EE_TRANSPORT_DIRECT,
        clientKeyPair: clientKP,
        clientNonce
      })
      const wrongKeyReady: Record<string, Object> = {
        type: 'e2ee_ready',
        v: 2,
        desktopPublicKeyB64: desktopPubB64, // host 真钥 ≠ 钉住（全 bb 串）
        clientNonceB64: helloRec['clientNonceB64'],
        desktopNonceB64: prim.encodeBase64(prim.randomBytes(32)),
        selection: { framing: 2, payloadKinds: ['text', 'binary'] },
        context: helloRec['context']
      }
      expect(wrongKeySession.classifyReady(wrongKeyReady)).assertEqual(V2_READY_HOST_KEY_MISMATCH)
      // unexpected：垃圾 ready / null
      expect(session.classifyReady({ type: 'garbage' })).assertEqual(V2_READY_UNEXPECTED)
      expect(session.classifyReady(null)).assertEqual(V2_READY_UNEXPECTED)
    })

    it('lunit_v2_session_seal_open_same_session', 0, () => {
      // 同会话 seal→open 不可行（方向钥分离设计）——跨会话 host 原语对拍在互操作用例覆盖；
      // 此处核对会话未 ready 时 seal 抛（源 :189-205 语义）。
      const session = PairedE2EEV2ClientSession.create({
        primitives: new NaClPrimitivesArkts(new SeqRng(utf8Encode('orca-i4-lunit-sealguard'))),
        desktopPublicKeyB64: encodeBase64(new Uint8Array(32)),
        transport: MOBILE_E2EE_TRANSPORT_DIRECT
      })
      const threw = captureThrow(() => {
        session.sealText('too-early')
      })
      expect(threw !== null).assertTrue()
      expect((threw as Error).message).assertEqual('E2EE v2 ready has not been accepted')
      // 未 ready open = null（不抛 · 源 :168-187 语义）
      expect(session.openText(encodeBase64(new Uint8Array(60)))).assertNull()
    })

    it('lunit_core_desync_fifth_throws', 0, () => {
      // desync 用例①：READY 态连续 5 次解密失败 → 第 5 次 throw（源 :170-205 语义）
      const fixture = setupAuthenticatedFlow()
      let threw: Error | null = null
      for (let i = 0; i < MAX_CONSECUTIVE_DECRYPT_FAILURES; i++) {
        threw = captureThrow(() => {
          fixture.core.handleMessage(null)
        })
        if (threw !== null) {
          break
        }
      }
      expect(threw !== null).assertTrue()
      expect((threw as Error).message).assertEqual('Too many E2EE v2 decryption failures')
    })

    it('lunit_core_desync_fourth_no_throw', 0, () => {
      // desync 用例②：连续 4 次失败不 throw（计数 4 < 5）
      const fixture = setupAuthenticatedFlow()
      for (let i = 0; i < MAX_CONSECUTIVE_DECRYPT_FAILURES - 1; i++) {
        const threw = captureThrow(() => {
          fixture.core.handleMessage(null)
        })
        expect(threw).assertNull()
      }
      expect(fixture.core.getConsecutiveDecryptFailures()).assertEqual(4)
    })

    it('lunit_core_desync_success_resets_counter', 0, () => {
      // desync 用例③：失败后成功开帧 → 计数归零
      const fixture = setupAuthenticatedFlow()
      fixture.core.handleMessage(null) // 失败 1 次
      expect(fixture.core.getConsecutiveDecryptFailures()).assertEqual(1)
      // 成功开帧（host 封 D2M counter 1——auth reply 已占 0 → client inbound 1）
      const goodFrame = fixture.hostSealText('after-failure')
      fixture.core.handleMessage(goodFrame)
      expect(fixture.core.getConsecutiveDecryptFailures()).assertEqual(0)
      expect(fixture.onTextPayloads.length).assertEqual(1)
      expect(fixture.onTextPayloads[0]).assertEqual('after-failure')
    })

    it('lunit_core_auth_phase_decrypt_failure_throws_directly', 0, () => {
      // auth 相位（awaiting_authenticated）解密失败 = 直抛（不计数 · 源 :173-176 语义）
      const fixture = setupCoreFlow() // ready 已 accept → awaiting_authenticated（未回 auth reply）
      expect(fixture.core.getState()).assertEqual(CHANNEL_STATE_AWAITING_AUTHENTICATED)
      const threw = captureThrow(() => {
        fixture.core.handleMessage(null)
      })
      expect(threw !== null).assertTrue()
      expect((threw as Error).message).assertEqual('E2EE v2 authentication decryption failed')
      // 计数不归此路径（auth 相位直抛不 ++）
      expect(fixture.core.getConsecutiveDecryptFailures()).assertEqual(0)
    })

    it('lunit_core_host_key_mismatch_explicit_reject', 0, () => {
      // host_key_mismatch：ready 合法但 host 公钥 ≠ 钉住 → PairedE2EEHostKeyMismatchError（钉住文案）
      const pinnedB64 = encodeBase64(new Uint8Array(32).fill(0xcc)) // 钉住 = 全 cc 串（非 host 真钥）
      const prim = new NaClPrimitivesArkts(new SeqRng(utf8Encode('orca-i4-lunit-mismatch-core')))
      const handshake = createPairedE2EEClientHandshake({
        primitives: prim,
        hostPublicKeyB64: pinnedB64,
        framing: PAIRED_E2EE_FRAMING_V2,
        transport: MOBILE_E2EE_TRANSPORT_DIRECT
      })
      const sentLocal: (string | Uint8Array)[] = []
      const core = new PairedE2EEV2ChannelCore({
        handshake,
        credential: { kind: 'token', deviceToken: 'x' },
        send: (frame) => {
          sentLocal.push(frame)
        },
        onAuthenticated: () => {},
        onText: () => {},
        onBinary: () => {},
        onError: () => {}
      })
      core.start()
      const helloObj = JSON.parse(sentLocal[0] as string)
      const hostRealKP = new NaClPrimitivesArkts(new SeqRng(utf8Encode('orca-i4-lunit-host-real')))
      const hostRealReady: Record<string, Object> = {
        type: 'e2ee_ready',
        v: 2,
        desktopPublicKeyB64: hostRealKP.encodeBase64(hostRealKP.generateKeyPair().publicKey),
        clientNonceB64: (helloObj as Record<string, Object>)['clientNonceB64'],
        desktopNonceB64: hostRealKP.encodeBase64(hostRealKP.randomBytes(32)),
        selection: { framing: 2, payloadKinds: ['text', 'binary'] },
        context: (helloObj as Record<string, Object>)['context']
      }
      const threw = captureThrow(() => {
        core.handleMessage(JSON.stringify(hostRealReady))
      })
      expect(threw !== null).assertTrue()
      expect(threw instanceof PairedE2EEHostKeyMismatchError).assertTrue()
      expect((threw as Error).message).assertEqual(PAIRED_E2EE_HOST_KEY_MISMATCH_MESSAGE)
    })

    it('lunit_core_state_machine_full_flow', 0, () => {
      // 全流状态机：awaiting_ready → (ready) → awaiting_authenticated → (auth reply) → ready
      expect(setupCoreFlow().core.getState()).assertEqual(CHANNEL_STATE_AWAITING_AUTHENTICATED)
      const fixture = setupAuthenticatedFlow()
      expect(fixture.core.getState()).assertEqual(CHANNEL_STATE_READY)
      // ready 态发文本（sendText 成功）+ host 回帧 onText 消费
      expect(fixture.core.sendText('post-auth-rpc')).assertTrue()
      const clientFrame = fixture.sent[fixture.sent.length - 1] as string
      // client outbound 已历 auth(0) + 本帧(1) → host 以 counter 1 开帧
      expect(fixture.hostOpenTextAt(clientFrame, 1n)).assertEqual('post-auth-rpc')
      const replyFrame = fixture.hostSealText('host-reply')
      fixture.core.handleMessage(replyFrame)
      expect(fixture.onTextPayloads[0]).assertEqual('host-reply')
      // 未 ready 态 sendText/sendBinary = false（enqueueReadyText 门控）
      const fresh = setupCoreFlow()
      expect(fresh.core.sendText('too-early')).assertFalse()
      expect(fresh.core.sendBinary(utf8Encode('too-early'))).assertFalse()
      // sendEarlyText：awaiting_authenticated + authSent → 收（源 :113-118 同-flight 流水）
      expect(fresh.core.sendEarlyText('early-rpc')).assertTrue()
    })
  })

  describe('E2EEv2_SM2_握手状态机', () => {
    it('lunit_sm2_three_state_transitions', 0, () => {
      const fsm = new HandshakeFsm()
      expect(fsm.getState()).assertEqual(HANDSHAKE_STATE_AWAITING_READY)
      expect(fsm.stillAwaiting()).assertTrue()
      fsm.onReadyAccepted()
      expect(fsm.getState()).assertEqual(HANDSHAKE_STATE_AWAITING_AUTHENTICATED)
      expect(fsm.stillAwaiting()).assertTrue()
      fsm.onAuthenticated()
      expect(fsm.getState()).assertEqual(HANDSHAKE_STATE_READY)
      expect(fsm.stillAwaiting()).assertFalse()
    })

    it('lunit_sm2_illegal_transitions_throw', 0, () => {
      const fsm = new HandshakeFsm()
      const threw1 = captureThrow(() => {
        fsm.onAuthenticated() // 未 ready 先 authenticated → 抛
      })
      expect(threw1 !== null).assertTrue()
      fsm.onReadyAccepted()
      fsm.onAuthenticated()
      const threw2 = captureThrow(() => {
        fsm.onReadyAccepted() // ready 后重复 ready → 抛
      })
      expect(threw2 !== null).assertTrue()
      fsm.reset()
      expect(fsm.getState()).assertEqual(HANDSHAKE_STATE_AWAITING_READY)
    })

    it('lunit_sm2_send_token_auth_still_awaiting_recheck', 0, () => {
      // stillAwaiting 复查语义（源 :7-27）：复查过才 send；复查不过弃帧；seal 错误 → fail 路由
      const fixture = setupAuthenticatedFlow()
      return new Promise<void>((resolve) => {
        const sentFrames: string[] = []
        let failError: Error | null = null
        sendRemoteRuntimeTokenAuth({
          handshake: fixture.coreHandshake,
          credential: { kind: 'token', deviceToken: 'sm2-token' },
          clientCapabilities: [],
          stillAwaiting: () => true,
          send: (frame) => {
            sentFrames.push(frame)
          },
          fail: (error) => {
            failError = error
          }
        }).then(() => {}).catch(() => {})
        setTimeout(() => {
          // 路径①：stillAwaiting true → send 一帧（auth 封帧 · counter 续增不碍核对）
          expect(sentFrames.length).assertEqual(1)
          expect(failError).assertNull()
          // 路径②：stillAwaiting false → 弃帧
          let sent2 = 0
          sendRemoteRuntimeTokenAuth({
            handshake: fixture.coreHandshake,
            credential: { kind: 'token', deviceToken: 'sm2-token' },
            clientCapabilities: [],
            stillAwaiting: () => false,
            send: () => {
              sent2 += 1
            },
            fail: () => {}
          }).then(() => {}).catch(() => {})
          setTimeout(() => {
            expect(sent2).assertEqual(0)
            resolve()
          }, 20)
        }, 20)
      })
    })

    it('lunit_sm2_close_message_formatting', 0, () => {
      // 源 :29-40 照抄：1005/1006 抑制 + reason trim + 文案逐字
      expect(formatRemoteRuntimeCloseMessage(1006, utf8Encode('')))
        .assertEqual('Remote Orca runtime closed the connection.')
      expect(formatRemoteRuntimeCloseMessage(1005, utf8Encode('')))
        .assertEqual('Remote Orca runtime closed the connection.')
      expect(formatRemoteRuntimeCloseMessage(1000, utf8Encode('normal')))
        .assertEqual('Remote Orca runtime closed the connection (1000: normal).')
      expect(formatRemoteRuntimeCloseMessage(1011, utf8Encode('  crash  ')))
        .assertEqual('Remote Orca runtime closed the connection (1011: crash).')
    })
  })

  describe('E2EEv2_压缩帧', () => {
    it('lunit_compressed_frame_roundtrip', 0, () => {
      const payload = utf8Encode('compressed-payload-i4')
      // encode 三参（payloadKind · inflatedByteLength · gzipped 字节）——恒等「压缩」夹具
      const frame = encodeCompressedFrame(COMPRESSED_PAYLOAD_TEXT, payload.length, payload)
      expect(frame[0]).assertEqual(0x7a) // KIND 照抄
      expect(frame[1]).assertEqual(1) // payloadKind text = 1
      expect(frame.length).assertEqual(COMPRESSED_FRAME_HEADER_BYTES + payload.length)
      const read = readCompressedFrame(frame)
      expect(read !== null).assertTrue()
      expect((read as { payloadKind: string }).payloadKind).assertEqual(COMPRESSED_PAYLOAD_TEXT)
      expect((read as { inflatedByteLength: number }).inflatedByteLength).assertEqual(payload.length)
      // inflate 注入 codec（恒等 gunzip → 展开核对）
      const inflated = inflateCompressedFrame(frame, {
        gunzip: (bytes: Uint8Array, _limit: number) => bytes,
        decodeUtf8: (bytes: Uint8Array) => utf8Decode(bytes)
      })
      expect(inflated !== null).assertTrue()
      expect((inflated as { text?: string }).text).assertEqual('compressed-payload-i4')
    })

    it('lunit_compressed_frame_claim_over_limit_rejected', 0, () => {
      // claim 超上限（JSON 4MB）→ throw（三查之一 · 源注释 :78）
      const payload = utf8Encode('x')
      const frame = encodeCompressedFrame(COMPRESSED_PAYLOAD_TEXT, payload.length, payload)
      const tampered = new Uint8Array(frame)
      tampered[2] = 0xff // uint32 LE claim 篡为 0xffffffff > 4MB
      tampered[3] = 0xff
      tampered[4] = 0xff
      tampered[5] = 0xff
      const threw = captureThrow(() => {
        inflateCompressedFrame(tampered, {
          gunzip: (bytes: Uint8Array, _limit: number) => bytes,
          decodeUtf8: (bytes: Uint8Array) => utf8Decode(bytes)
        })
      })
      expect(threw !== null).assertTrue()
      expect((threw as Error).message.indexOf('Compressed frame claims') === 0).assertTrue()
      expect(REMOTE_RUNTIME_MAX_OUTBOUND_JSON_BYTES).assertEqual(4 * 1024 * 1024)
    })

    it('lunit_compressed_frame_inflated_length_mismatch', 0, () => {
      // gunzip 产物长度 ≠ claim → throw（源注释 :83「claim 外一字节」语义）
      const payload = utf8Encode('length-mismatch')
      const frame = encodeCompressedFrame(COMPRESSED_PAYLOAD_TEXT, payload.length, payload)
      const threw = captureThrow(() => {
        inflateCompressedFrame(frame, {
          gunzip: (_bytes: Uint8Array, _limit: number) => new Uint8Array(payload.length - 1), // 短一字节
          decodeUtf8: (bytes: Uint8Array) => utf8Decode(bytes)
        })
      })
      expect(threw !== null).assertTrue()
      expect((threw as Error).message).assertEqual('Compressed frame inflated to an unexpected length')
      expect(COMPRESSED_FRAME_MIN_BYTES).assertEqual(1024)
    })
  })
}
