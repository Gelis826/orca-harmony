/**
 * e2ee-handshake-frames · E2EE 握手帧序列构造/解析（实件）
 *
 * 源锚（逐帧对齐 · 实读）：orca `mobile/scripts/test-subscribe.ts:47-105,176-207`——
 *   ① e2ee_hello  = **明文 JSON** `{type:'e2ee_hello', publicKeyB64}`（客户端 ephemeral 公钥 · 此时共享密钥未建立）
 *   ② e2ee_ready  = host 应答（明文 JSON `{type:'e2ee_ready'}`）
 *   ③ e2ee_auth   = **sealed**（sharedKey = box.before(hostPublicKey, clientSecretKey) · nonce‖ct bundle → base64 串）
 *   ④ e2ee_authenticated = host sealed 应答（decrypt 后 JSON `{type:'e2ee_authenticated'}`）
 *   ⑤ 此后全 RPC 帧 sealed（sendRaw({id, deviceToken, method, params})）。
 * 判定预跑（I3 验收②）：spike 脚本以本件 + NaClPrimitivesArkts 完成 ①→④ 帧序列并与 orcad 6768 握手成功
 *   = 同款链路在 ArkTS 侧原语层的最小实证（验证挂点「P0 哨兵（互操作实证）」前置形态）。
 */
import { NaClPrimitivesArkts } from '../nacl/nacl-primitives'
import { decodeBase64, encodeBase64 } from '../nacl/nacl-base64'
import { secretboxSeal, secretboxOpen, SECRETBOX_NONCE_LENGTH } from '../nacl/nacl-secretbox'
import { utf8Encode, utf8Decode } from '../nacl/nacl-utf8'
import { concatBytes } from '../nacl/nacl-bytes'

/** 握手帧类型判别（①~④ 四类 · test-subscribe.ts:181/186/199 判定面同构） */
export type HandshakeFrameType = string

/** e2ee_hello 帧（①） */
export interface E2eeHelloFrame {
  type: string
  publicKeyB64: string
}

/** 握手帧构造/解析/封拆一体件（无状态 · 原语经参注入 = 层间只走接口纪律） */
export class E2eeHandshakeFrames {
  /** ① 构造 e2ee_hello 明文帧（publicKeyB64 = 客户端 ephemeral 公钥 base64） */
  buildHello(clientPublicB64: string): string {
    const frame: E2eeHelloFrame = { type: 'e2ee_hello', publicKeyB64: clientPublicB64 }
    return JSON.stringify(frame)
  }

  /** 解析任意入帧的 type 判别字段（JSON.parse 显式类型化纪律 · arkts-standards -6） */
  parseType(text: string): HandshakeFrameType | null {
    const parsed = JSON.parse(text) as Record<string, string>
    const t = parsed['type']
    return t !== undefined ? t : null
  }

  /** 解析 e2ee_hello 应答面（host 侧用 · I4 落协议层全量） */
  parseHelloPublicKeyB64(text: string): string | null {
    const parsed = JSON.parse(text) as Record<string, string>
    const v = parsed['publicKeyB64']
    return v !== undefined ? v : null
  }

  /** ③ sealed 帧封装：payload JSON → nonce(24)‖secretbox → base64 串（test-subscribe encrypt 同构） */
  sealPayload(prim: NaClPrimitivesArkts, payloadJson: string, sharedKey: Uint8Array): string {
    const nonce = prim.randomBytes(SECRETBOX_NONCE_LENGTH)
    const sealed = secretboxSeal(utf8Encode(payloadJson), nonce, sharedKey)
    return encodeBase64(concatBytes([nonce, sealed]))
  }

  /** ④ sealed 帧解封：base64 串 → 拆 nonce/payload → secretbox open → JSON 明文（MAC 败 = null） */
  openPayload(prim: NaClPrimitivesArkts, frameB64: string, sharedKey: Uint8Array): string | null {
    const bundle = decodeBase64(frameB64)
    if (bundle.length < SECRETBOX_NONCE_LENGTH + 16) {
      return null
    }
    const nonce = bundle.subarray(0, SECRETBOX_NONCE_LENGTH)
    const body = bundle.subarray(SECRETBOX_NONCE_LENGTH)
    const plain = secretboxOpen(body, nonce, sharedKey)
    return plain !== null ? utf8Decode(plain) : null
  }
}