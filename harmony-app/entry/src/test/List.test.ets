/**
 * Orcea fork LocalUnit 用例聚合入口（harmony-app/entry/src/test · tools/localunit node 载体消费）
 *
 * 口径（List.test.ets 同构）：本件 = LocalUnit 套件注册单点。
 * 2026-12-30 资产迁移：首迁 protocol 栈三套
 *   （NaClPrimitives 全量向量套 / E2EEv2Protocol 协议套 / PairingCodec 配对编解码套）——
 *   协议栈零业务依赖（仅 @kit.CryptoArchitectureKit），与 fork 架构正交可独立编译消费。
 * 后续按迭代在下方追加注册（纯逻辑用例集中本侧 · 设备依赖用例归 ohosTest）。
 */
import naClPrimitivesTest from './NaClPrimitives.test'
import e2EEv2ProtocolTest from './E2EEv2Protocol.test'
import pairingCodecTest from './PairingCodec.test'

export default function listTest() {
  naClPrimitivesTest()
  e2EEv2ProtocolTest()
  pairingCodecTest()
}