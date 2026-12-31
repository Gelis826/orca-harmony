// stub：@kit.CryptoArchitectureKit → 类型核对专用桩（I6 设备侧 RNG 适配件编译面 · kit-network 桩同构）
// 背景：OhosRngSource `import { cryptoFramework } from '@kit.CryptoArchitectureKit'` + Random/DataBlob 类型引用
//   ——L-Unit 测试不 import 本件（运行时零加载）；hvigor 构建走真实 SDK 不经本桩。
// 签名锚（@ohos.security.cryptoFramework.d.ts 实读）：createRandom(): Random ·
//   Random.generateRandomSync(len: number): DataBlob · DataBlob { data: Uint8Array }
export namespace cryptoFramework {
  export interface DataBlob {
    data: Uint8Array
  }
  export interface Random {
    generateRandomSync(len: number): DataBlob
    generateRandom(len: number): Promise<DataBlob>
  }
  export function createRandom(): Random {
    throw new Error('localunit stub: device-only component (never loaded in L-Unit)')
  }
}