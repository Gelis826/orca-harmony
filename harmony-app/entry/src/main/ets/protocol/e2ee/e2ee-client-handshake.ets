/**
 * e2ee-client-handshake · 客户端握手装配（legacy/v2 双路径 + verdict 五型 + auth reply 三型）
 *
 * SOURCE: src/shared/remote-runtime/e2ee/paired-e2ee-client-handshake.ts (v1.4.326 · 转写 2026-12-30)
 * SOURCE-LINES: 334   // wc -l 口径供复核（R-E1 照抄清单核对面）
 * 
 *
 * 语义锚（逐字/逐条照抄）：
 *   ① PAIRED_E2EE_HOST_KEY_MISMATCH_MESSAGE（:30-32 文案逐字）= host_key_mismatch 显式拒绝文案
 *      （NFR-02 防中间人提示 · FR-02 验收面「显式拒绝」的文案底座）。
 *   ② PairedE2EEReadyVerdict 五型（:34-45）：accepted / invalid（非 JSON——legacy 客户端视作密文帧）/
 *      host_key_mismatch（合法 v2 ready 但服务器公钥 ≠ 钉住公钥）/ unexpected（JSON 但非本 hello
 *      可接受之 ready：错 type/坏 v2 transcript/不支持 cipher）/ downgrade_refused（本客户端见过
 *      该主机说 v2 后收到的 legacy ready）。
 *   ③ PairedE2EEAuthReply 三型（:47-52）：authenticated / rejected{type,errorCode,errorDeviceId?} /
 *      invalid——exact-key 核对（'transcriptHashB64,type,v' 排序 join · :299-306）防旁路。
 *   ④ sealAuth（:79-102 legacy / :152+ v2）：host 公钥封 deviceToken——legacy = channel.sealText
 *      （box 公钥共享密钥）；v2 = session.sealText（transcriptHashB64 绑定的 e2ee_auth v2 帧）。
 *   ⑤ PairedE2EEDowngradeError（:63-67）：latched 主机拒 legacy（'host is latched to E2EE v2;
 *      refusing legacy ${stage}' · stage = hello|auth）——v2 latch 策略消费面。
 *   ⑥ legacy acceptReadyText（:135-145）：parse 失败=invalid · type≠e2ee_ready=unexpected ·
 *      否则 mayUseLegacy()?accepted:downgrade_refused（「另一 socket 可能已 latch v2」再查语义）。
 *
 * （源侧 1,289 行子集纪律）：
 *   - token credential（deviceToken 配对凭据 = FR-02 主路径）全量照抄；
 *   - device-key credential（bot 设备注册 sign/signProof 异步签名路径）= 类型面在位 + fail-closed
 *     （sealAuthSync 返 null / sealAuth 抛 'Unsupported E2EE v2 credential'——源侧无 sign 能力同文），
 *     签名基础设施 = 后续迭代（I5+/I6 边界声明 · 非本迭代验收面）；
 *   - teammateView（bot-team-share 特性）= 不进 I4 凭据面（源侧注释 :12-13 语义 · 后续迭代）；
 *   - observeStatusResult（主机能力观察器）= 不进 I4（状态响应消费 = I6 列表页边界）。
 *
 * ArkTS 转写纪律：对象字面量类型 → interface；联合类型 → string 常量 + 判别字段；
 *   JSON 值面 = Object|null + Record 显式断言；async sealAuth → Promise<string>（ArkTS async 合规）；
 *   spread 组装 → 定形构造助手（arkts 对象布局纪律）。
 */
import { NaClPrimitivesArkts } from '../nacl/nacl-primitives'
import { PairedE2EEKeyPair } from '../nacl/nacl-types'
import { MobileE2EETransport } from './e2ee-v2-contract'
import {
  PairedE2EEV2ClientSession,
  PairedE2EEV2ClientSessionArgs
} from './e2ee-v2-client-session'

/** 源侧 :7 照抄（string union 合规形态） */
export type PairedE2EEFraming = string // 'legacy' | 'v2'
export const PAIRED_E2EE_FRAMING_LEGACY = 'legacy'
export const PAIRED_E2EE_FRAMING_V2 = 'v2'

/** 源侧 :12-16 token 凭据（I4 范围：teammateView 不进——头注⑥范围界声明） */
export interface PairedE2EETokenCredential {
  kind: string // 'token'
  deviceToken: string
}

/** 源侧 :17 照抄 */
export type PairedE2EEAuthCredential = PairedE2EETokenCredential

/** 源侧 :19-29 device-key 凭据（：类型面在位 · sign/signProof 基础设施后续迭代——fail-closed） */
export interface PairedE2EEDeviceKeyCredential {
  kind: string // 'device-key'
  deviceId: string
}

/** 源侧 :30-32 文案逐字照抄（host_key_mismatch 显式拒绝 · NFR-02 防中间人提示底座） */
export const PAIRED_E2EE_HOST_KEY_MISMATCH_MESSAGE =
  'Remote Orca runtime identity does not match the pinned host key. If the server was reinitialized or replaced, generate a new pairing code on the server and re-pair this client.'

/** 源侧 :34-45 verdict 五型（string 常量 · 注释语义逐条保留） */
export const PAIRED_E2EE_VERDICT_ACCEPTED = 'accepted'
export const PAIRED_E2EE_VERDICT_INVALID = 'invalid' // 非 JSON。legacy 客户端视作加密帧。
export const PAIRED_E2EE_VERDICT_HOST_KEY_MISMATCH = 'host_key_mismatch' // 合法 v2 ready 但公钥 ≠ 钉住公钥。
export const PAIRED_E2EE_VERDICT_UNEXPECTED = 'unexpected' // JSON 但非本 hello 可接受之 ready。
export const PAIRED_E2EE_VERDICT_DOWNGRADE_REFUSED = 'downgrade_refused' // latched 主机收到的 legacy ready。
export type PairedE2EEReadyVerdict = string

/** 源侧 :47-52 auth reply 三型（判别字段 kind + rejected 载荷） */
export const PAIRED_E2EE_AUTH_AUTHENTICATED = 'authenticated'
export const PAIRED_E2EE_AUTH_REJECTED = 'rejected'
export const PAIRED_E2EE_AUTH_INVALID = 'invalid'

export interface PairedE2EEAuthReply {
  kind: string // 'authenticated' | 'rejected' | 'invalid'
  /** rejected 载荷：type/errorCode 恒在（可 null）；errorDeviceId 仅 device_revoked  sealed 判词命名设备时。 */
  type?: string | null
  errorCode?: string | null
  errorDeviceId?: string
}

/** 源侧 :54-60 通道面（null = 不 authentic 或尚未 keyed） */
export interface PairedE2EEChannel {
  // ArkTS 钢印：函数类型属性形态（方法短写 interface + 箭头字面量 = arkts-no-untyped-obj-literals 实测违例）
  sealText: (plaintext: string) => string
  openText: (frame: string) => string | null
  sealBinary: (plaintext: Uint8Array) => Uint8Array
  openBinary: (frame: Uint8Array) => Uint8Array | null
}

/** 源侧 :62-64 per-host「v2 seen」latch 客户端面（仅 legacy framing 查阅） */
export interface PairedE2EELegacyGate {
  mayUseLegacy(): boolean
}

/** 源侧 :63-67 降级错误（latched 主机拒 legacy · stage = hello|auth） */
export class PairedE2EEDowngradeError extends Error {
  constructor(stage: string) {
    super('host is latched to E2EE v2; refusing legacy ' + stage)
  }
}

/** 源侧 :69-88 握手装配产物面 */
export interface PairedE2EEClientHandshake {
  readonly framing: PairedE2EEFraming
  /** ready 被接受后有效（legacy：立即有效）。 */
  readonly channel: PairedE2EEChannel
  /** latched 主机的 legacy hello = 抛 PairedE2EEDowngradeError。 */
  helloText: () => string
  precomputeSharedSecret?: () => void
  acceptReadyText: (frame: string) => PairedE2EEReadyVerdict
  /** v2 连接 ready 后的 transcript hash；legacy framing = null。 */
  transcriptHashB64: () => string | null
  sealAuth: (
    credential: PairedE2EEAuthCredential | PairedE2EEDeviceKeyCredential,
    options?: PairedE2EESealAuthOptions
  ) => Promise<string>
  sealAuthSync?: (
    credential: PairedE2EEAuthCredential | PairedE2EEDeviceKeyCredential,
    options?: PairedE2EESealAuthOptions
  ) => string | null
  classifyAuthReply: (plaintext: string) => PairedE2EEAuthReply
}

/** sealAuth 选项面（源侧 :81 内联对象 → interface 合规承载） */
export interface PairedE2EESealAuthOptions {
  clientCapabilities?: string[]
}

/** legacy e2ee_auth 帧定形承载（ArkTS object literal 须显式 interface · 源侧 :160-166 spread 语义 → 定形） */
export interface LegacyAuthFrame {
  type: string
  deviceToken: string
  clientCapabilities?: string[]
}

/** v2 e2ee_auth 帧定形承载（ArkTS object literal 须显式 interface · 源侧 :207-217 spread 语义 → 定形） */
export interface V2AuthFrame {
  type: string
  v: number
  transcriptHashB64: string
  deviceToken?: string
  deviceId?: string
  deviceProofB64?: string
  clientCapabilities?: string[]
}

/** 源侧 :90-105 装配入参面（parseJson/serializeJson 注入位 = 运行客户端结构受限解析器；I4 缺省 JSON 面） */
export interface PairedE2EEClientHandshakeArgs {
  primitives: NaClPrimitivesArkts
  hostPublicKeyB64: string
  framing: PairedE2EEFraming
  transport?: MobileE2EETransport
  relayHostId?: string
  legacyGate?: PairedE2EELegacyGate
  parseJson?: (text: string) => Object | null
  serializeJson?: (value: Object) => string
  /** 运行客户端 v2 token auth 需 capabilities；早于该字段的宿主答 bad_auth。 */
  v2TokenCapabilities?: boolean
  ciphers?: string[]
  clientKeyPair?: PairedE2EEKeyPair
  clientNonce?: Uint8Array
}

/** 源侧 :107-112 装配入口（framing 分派） */
export function createPairedE2EEClientHandshake(
  args: PairedE2EEClientHandshakeArgs
): PairedE2EEClientHandshake {
  return args.framing === PAIRED_E2EE_FRAMING_V2 ? createV2Handshake(args) : createLegacyHandshake(args)
}

// ---- legacy 路径（源侧 :114-172 语义照抄） ----

function createLegacyHandshake(args: PairedE2EEClientHandshakeArgs): PairedE2EEClientHandshake {
  const primitives = args.primitives
  const parseJson = args.parseJson
  const serializeJson = args.serializeJson
  const mayUseLegacy = (): boolean => args.legacyGate !== undefined ? args.legacyGate.mayUseLegacy() : true
  const keyPair = args.clientKeyPair !== undefined ? args.clientKeyPair : primitives.generateKeyPair()
  const channel = createPairedE2EELegacyChannel(
    primitives,
    primitives.deriveSharedKey(
      keyPair.secretKey,
      primitives.publicKeyFromBase64(args.hostPublicKeyB64)
    )
  )
  // ArkTS 钢印：JSON 帧定形承载（Object 参数位字面量 = untyped 违例）
  const helloFrame: Record<string, Object> = {
    'type': 'e2ee_hello',
    'publicKeyB64': primitives.publicKeyToBase64(keyPair.publicKey)
  }
  const impl: PairedE2EEClientHandshake = {
    framing: PAIRED_E2EE_FRAMING_LEGACY,
    channel,
    helloText: (): string => {
      if (!mayUseLegacy()) {
        throw new PairedE2EEDowngradeError('hello')
      }
      return serializeJson !== undefined
        ? serializeJson(helloFrame)
        : JSON.stringify(helloFrame)
    },
    acceptReadyText: (frame: string): string => {
      const ready = parseJsonOrUndefined(frame, parseJson)
      if (ready === null) {
        return PAIRED_E2EE_VERDICT_INVALID
      }
      if (readStringField(ready, 'type') !== 'e2ee_ready') {
        return PAIRED_E2EE_VERDICT_UNEXPECTED
      }
      // 源注释 :143：另一 socket 可能已 latch v2 而本 socket 已拨出——再查降级策略。
      return mayUseLegacy() ? PAIRED_E2EE_VERDICT_ACCEPTED : PAIRED_E2EE_VERDICT_DOWNGRADE_REFUSED
    },
    transcriptHashB64: (): string | null => null,
    sealAuth: async (
      credential: PairedE2EEAuthCredential | PairedE2EEDeviceKeyCredential,
      options?: PairedE2EESealAuthOptions
    ): Promise<string> => {
      // 源注释 :157：legacy auth 无法命名的视图绝不得以普通设备身份登入（：仅 token 凭据）。
      if (credential.kind !== 'token') {
        throw new Error('device-key credentials need E2EE v2')
      }
      if (!mayUseLegacy()) {
        throw new PairedE2EEDowngradeError('auth')
      }
      const tokenCredential = credential as PairedE2EETokenCredential
      const authJson = buildLegacyAuthJson(tokenCredential, options)
      return channel.sealText(
        serializeJson !== undefined ? serializeJson(authJson) : JSON.stringify(authJson)
      )
    },
    classifyAuthReply: (plaintext: string): PairedE2EEAuthReply => {
      const reply = parseJsonOrUndefined(plaintext, parseJson)
      if (reply === null) {
        return { kind: PAIRED_E2EE_AUTH_INVALID }
      }
      const type = readStringField(reply, 'type')
      return type === 'e2ee_authenticated' ? { kind: PAIRED_E2EE_AUTH_AUTHENTICATED } : rejectedReply(reply)
    }
  }
  return impl
}

/** 源侧 :174-183 legacy 通道（box 公钥共享密钥 · secretbox bundle） */
export function createPairedE2EELegacyChannel(
  primitives: NaClPrimitivesArkts,
  sharedKey: Uint8Array
): PairedE2EEChannel {
  const impl: PairedE2EEChannel = {
    sealText: (plaintext: string): string => primitives.sealLegacyText(plaintext, sharedKey),
    openText: (frame: string): string | null => primitives.openLegacyText(frame, sharedKey),
    sealBinary: (plaintext: Uint8Array): Uint8Array => primitives.sealLegacyBinary(plaintext, sharedKey),
    openBinary: (frame: Uint8Array): Uint8Array | null => primitives.openLegacyBinary(frame, sharedKey)
  }
  return impl
}

// ---- v2 路径（源侧 :185-273 语义照抄） ----

function createV2Handshake(args: PairedE2EEClientHandshakeArgs): PairedE2EEClientHandshake {
  const parseJson = args.parseJson
  const serializeJson = args.serializeJson
  if (args.transport === undefined) {
    throw new Error('E2EE v2 handshake requires a transport context')
  }
  const sessionArgs: PairedE2EEV2ClientSessionArgs = {
    primitives: args.primitives,
    desktopPublicKeyB64: args.hostPublicKeyB64,
    transport: args.transport
  }
  if (args.relayHostId !== undefined) {
    sessionArgs.relayHostId = args.relayHostId
  }
  if (args.ciphers !== undefined) {
    sessionArgs.ciphers = args.ciphers
  }
  if (args.clientKeyPair !== undefined) {
    sessionArgs.clientKeyPair = args.clientKeyPair
  }
  if (args.clientNonce !== undefined) {
    sessionArgs.clientNonce = args.clientNonce
  }
  const session = PairedE2EEV2ClientSession.create(sessionArgs)
  const sealTokenAuth = (
    credential: PairedE2EETokenCredential,
    options?: PairedE2EESealAuthOptions
  ): string => {
    const transcriptHashB64 = session.transcriptHashB64()
    const capabilities = args.v2TokenCapabilities === true && options !== undefined
      ? options.clientCapabilities
      : undefined
    const authJson = buildV2TokenAuthJson(transcriptHashB64, credential, capabilities)
    return session.sealText(
      serializeJson !== undefined ? serializeJson(authJson) : JSON.stringify(authJson)
    )
  }
  const sealSyncAuth = (
    credential: PairedE2EEAuthCredential | PairedE2EEDeviceKeyCredential,
    options?: PairedE2EESealAuthOptions
  ): string | null => {
    // 源侧 :239-245：token = 同步封帧；device-key（：sign/signProof 未注入）= null → 异步路径抛。
    return credential.kind === 'token' ? sealTokenAuth(credential as PairedE2EETokenCredential, options) : null
  }
  const impl: PairedE2EEClientHandshake = {
    framing: PAIRED_E2EE_FRAMING_V2,
    channel: session,
    helloText: (): string => {
      const hello = session.hello
      return serializeJson !== undefined ? serializeJson(hello) : JSON.stringify(hello)
    },
    precomputeSharedSecret: (): void => {
      session.precomputeSharedSecret()
    },
    acceptReadyText: (frame: string): string => {
      const ready = parseJsonOrUndefined(frame, parseJson)
      return ready === null ? PAIRED_E2EE_VERDICT_INVALID : session.classifyReady(ready)
    },
    transcriptHashB64: (): string | null => (session.isReady() ? session.transcriptHashB64() : null),
    sealAuthSync: (
      credential: PairedE2EEAuthCredential | PairedE2EEDeviceKeyCredential,
      options?: PairedE2EESealAuthOptions
    ): string | null => sealSyncAuth(credential, options),
    sealAuth: async (
      credential: PairedE2EEAuthCredential | PairedE2EEDeviceKeyCredential,
      options?: PairedE2EESealAuthOptions
    ): Promise<string> => {
      const syncFrame = sealSyncAuth(credential, options)
      if (syncFrame !== null) {
        return syncFrame
      }
      // ：device-key sign/signProof 基础设施未注入 → fail-closed（源侧无 sign 能力同文 :262）。
      throw new Error('Unsupported E2EE v2 credential')
    },
    classifyAuthReply: (plaintext: string): PairedE2EEAuthReply => {
      const reply = parseJsonOrUndefined(plaintext, parseJson)
      return reply === null
        ? { kind: PAIRED_E2EE_AUTH_INVALID }
        : classifyPairedE2EEV2AuthReply(reply, session.transcriptHashB64())
    }
  }
  return impl
}

// ---- 公开判定/构造助手（源侧 :275-334 语义照抄） ----

/** 源侧 :275-280 v2 token auth 帧构造（type/v/transcriptHashB64/deviceToken 四字段定形） */
export function pairedE2EEV2TokenAuth(
  transcriptHashB64: string,
  deviceToken: string
): V2AuthFrame {
  return { type: 'e2ee_auth', v: 2, transcriptHashB64: transcriptHashB64, deviceToken: deviceToken }
}

/** 源侧 :282-293 v2 device-key auth 帧构造（：类型面在位 · 签名基础设施后续迭代） */
export function pairedE2EEV2DeviceKeyAuth(
  transcriptHashB64: string,
  deviceId: string,
  deviceProofB64: string
): V2AuthFrame {
  return {
    type: 'e2ee_auth',
    v: 2,
    transcriptHashB64: transcriptHashB64,
    deviceId: deviceId,
    deviceProofB64: deviceProofB64
  }
}

/**
 * 源侧 :295-306 v2 auth reply 判定（exact-key 核对 · 注释 :298「Why exact: the authenticated reply
 * must echo this session's transcript」——键集排序 join 'transcriptHashB64,type,v' 全等  * type/v/transcriptHashB64 三字段值核对；不符 → rejectedReply）。
 */
export function classifyPairedE2EEV2AuthReply(
  reply: Object | null,
  transcriptHashB64: string
): PairedE2EEAuthReply {
  const rec = asPlainRecord(reply)
  const authenticated =
    rec !== null &&
    sortedKeysJoin(rec) === 'transcriptHashB64,type,v' &&
    readStringField(reply, 'type') === 'e2ee_authenticated' &&
    readNumberField(reply, 'v') === 2 &&
    readStringField(reply, 'transcriptHashB64') === transcriptHashB64
  return authenticated ? { kind: PAIRED_E2EE_AUTH_AUTHENTICATED } : rejectedReply(reply)
}

// ---- 内部助手（源侧 :308-334 + I4 定形构造） ----

function parseJsonOrUndefined(text: string, parseJson?: (text: string) => Object | null): Object | null {
  try {
    return parseJson !== undefined ? parseJson(text) : JSON.parse(text)
  } catch {
    return null
  }
}

function asPlainRecord(value: Object | null): Record<string, Object> | null {
  if (value === null || typeof value !== 'object' || Array.isArray(value)) {
    return null
  }
  return value as Record<string, Object>
}

function readStringField(value: Object | null, field: string): string | null {
  const rec = asPlainRecord(value)
  if (rec === null) {
    return null
  }
  const v = rec[field]
  return typeof v === 'string' ? v as string : null
}

function readNumberField(value: Object | null, field: string): number | null {
  const rec = asPlainRecord(value)
  if (rec === null) {
    return null
  }
  const v = rec[field]
  return typeof v === 'number' ? v as number : null
}

function sortedKeysJoin(rec: Record<string, Object>): string {
  const keys = Object.keys(rec)
  keys.sort()
  return keys.join(',')
}

/** 源侧 :326-334 rejectedReply（error.deviceId → errorDeviceId 可选载荷 · spread → 定形构造） */
function rejectedReply(reply: Object | null): PairedE2EEAuthReply {
  const rec = asPlainRecord(reply)
  const error = rec !== null ? rec['error'] : undefined
  const errorDeviceId = readStringField(error !== undefined && error !== null ? error : null, 'deviceId')
  const result: PairedE2EEAuthReply = {
    kind: PAIRED_E2EE_AUTH_REJECTED,
    type: readStringField(reply, 'type'),
    errorCode: readStringField(error !== undefined && error !== null ? error : null, 'code')
  }
  if (errorDeviceId !== undefined && errorDeviceId !== null) {
    result.errorDeviceId = errorDeviceId
  }
  return result
}

/** legacy e2ee_auth 帧定形构造（源侧 :160-166 spread 语义 → 定形；：clientCapabilities 可选注入） */
function buildLegacyAuthJson(
  credential: PairedE2EETokenCredential,
  options?: PairedE2EESealAuthOptions
): LegacyAuthFrame {
  const capabilities = options !== undefined ? options.clientCapabilities : undefined
  if (capabilities !== undefined) {
    return {
      type: 'e2ee_auth',
      deviceToken: credential.deviceToken,
      clientCapabilities: capabilities
    }
  }
  return { type: 'e2ee_auth', deviceToken: credential.deviceToken }
}

/** v2 e2ee_auth 帧定形构造（源侧 :207-217 spread 语义 → 定形；pairedE2EEV2TokenAuth 四字段 + 可选 capabilities） */
function buildV2TokenAuthJson(
  transcriptHashB64: string,
  credential: PairedE2EETokenCredential,
  capabilities?: string[]
): V2AuthFrame {
  if (capabilities !== undefined) {
    return {
      type: 'e2ee_auth',
      v: 2,
      transcriptHashB64: transcriptHashB64,
      deviceToken: credential.deviceToken,
      clientCapabilities: capabilities
    }
  }
  return { type: 'e2ee_auth', v: 2, transcriptHashB64: transcriptHashB64, deviceToken: credential.deviceToken }
}
