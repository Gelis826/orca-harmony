// stub：@ohos/hypium → 迷你实现（node 原生可跑 · 扩 assertNotEqual）
// 背景：真实 hypium 源码为 DevEco 工具链风格（无扩展名相对 import ./core），node ESM 无法解析。
// 本桩实现测试实际用到的 API 面：describe / it / expect（assertEqual / assertTrue / assertFalse /
// assertNull / assertNotEqual——I3 用例新增断言面）。断言用深比较：原始值 === 语义，对象/数组深度比较。
// 注：历史版首行 import './arkts-globals.js'（$r/BusinessError 全局桩）——本仓 I3 作用域零 $r 依赖，
//   桩自持无外部 import；I4+ 若引入资源引用用例，从 stubs/arkts-globals.ts 复制补齐（如该件存在）。

function deepEqual(a: unknown, b: unknown): boolean {
  if (a === b) {
    return true
  }
  if (typeof a !== 'object' || typeof b !== 'object' || a === null || b === null) {
    return false
  }
  const ka: string[] = Object.keys(a)
  const kb: string[] = Object.keys(b)
  if (ka.length !== kb.length) {
    return false
  }
  for (const k of ka) {
    if (!deepEqual((a as Record<string, unknown>)[k], (b as Record<string, unknown>)[k])) {
      return false
    }
  }
  return true
}

export type TestFn = () => void | Promise<void>

interface Spec {
  desc: string
  fn: TestFn
}
interface Suite {
  desc: string
  specs: Spec[]
}

const suites: Suite[] = []
let current: Suite | null = null

export function describe(desc: string, fn: () => void): void {
  current = { desc, specs: [] }
  suites.push(current)
  try {
    fn()
  } finally {
    current = null
  }
}

export function it(desc: string, filter: number | TestFn, fn?: TestFn): void {
  const realFn = typeof filter === 'function' ? filter : fn
  if (!current) {
    throw new Error('it("' + desc + '") 在 describe 之外调用')
  }
  if (!realFn) {
    throw new Error('it("' + desc + '") 缺用例函数')
  }
  current.specs.push({ desc, fn: realFn })
}

function fmt(v: unknown): string {
  if (typeof v === 'string') {
    return JSON.stringify(v)
  }
  try {
    return JSON.stringify(v)
  } catch {
    return String(v)
  }
}

export function expect(actual: unknown): {
  assertEqual(expected: unknown, message?: string): void
  assertNotEqual(expected: unknown, message?: string): void
  assertTrue(message?: string): void
  assertFalse(message?: string): void
  assertNull(message?: string): void
  assertNotNull(message?: string): void
  assertLargerOrEqual(expected: number, message?: string): void
  assertSame(expected: unknown, message?: string): void
} {
  return {
    assertEqual(expected, message) {
      if (!deepEqual(actual, expected)) {
        throw new Error(message ?? ('assertEqual 失败: ' + fmt(actual) + ' !== ' + fmt(expected)))
      }
    },
    assertNotEqual(expected, message) {
      if (deepEqual(actual, expected)) {
        throw new Error(message ?? ('assertNotEqual 失败: ' + fmt(actual) + ' === ' + fmt(expected)))
      }
    },
    assertTrue(message) {
      if (!actual) {
        throw new Error(message ?? ('assertTrue 失败: ' + fmt(actual)))
      }
    },
    assertFalse(message) {
      if (actual) {
        throw new Error(message ?? ('assertFalse 失败: ' + fmt(actual)))
      }
    },
    assertNull(message) {
      if (actual !== null) {
        throw new Error(message ?? ('assertNull 失败: ' + fmt(actual)))
      }
    },
    // I6 批② 扩断言面（ohosTest 真 hypium 同名 API 口径 · assertLargerOrEqual 数值比较）
    assertNotNull(message) {
      if (actual === null || actual === undefined) {
        throw new Error(message ?? ('assertNotNull 失败: ' + fmt(actual)))
      }
    },
    assertLargerOrEqual(expected, message) {
      if (!(typeof actual === 'number' && actual >= expected)) {
        throw new Error(message ?? ('assertLargerOrEqual 失败: ' + fmt(actual) + ' < ' + fmt(expected)))
      }
    },
    // I6 批②：assertSame = assertEqual 别名（ohosTest 真 hypium 同名 API 口径）
    assertSame(expected, message) {
      if (!deepEqual(actual, expected)) {
        throw new Error(message ?? ('assertSame 失败: ' + fmt(actual) + ' !== ' + fmt(expected)))
      }
    }
  }
}

/** runner 入口：执行全部已注册用例，返回汇总 */
export async function __run(): Promise<{
  total: number
  pass: number
  fail: number
  failures: string[]
}> {
  let pass = 0
  let fail = 0
  const failures: string[] = []
  const total = suites.reduce((n, s) => n + s.specs.length, 0)
  await Promise.all(
    suites.flatMap((s) =>
      s.specs.map(async (sp) => {
        try {
          await sp.fn()
          pass++
        } catch (e) {
          fail++
          failures.push(s.desc + ' > ' + sp.desc + ': ' + (e instanceof Error ? e.message : String(e)))
        }
      })
    )
  )
  return { total, pass, fail, failures }
}

/** beforeAll：no-op 类型桩（ohosTest 套件用 · 真机 hypium 执行 async hook） */
export function beforeAll(fn: () => void | Promise<void>): void {
  void fn
}
