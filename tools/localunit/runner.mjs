// LocalUnit 本地 runner
// 根因：hvigorw test 依赖 SDK Previewer（Linux 不支持）；真实 hypium 源码无扩展名
//   import node ESM 无法解析。改为：迷你桩（stubs/hypium-node.ts）收集用例，本 runner 执行并汇总。
// tsc 产物 out/test/List.test.js = 全部测试聚合入口。
import { __run } from "./out/stubs/hypium-node.js"

const listTest = await import("./out/test/List.test.js")
listTest.default()

const summary = await __run()
console.log("")
console.log("[localunit] " + summary.pass + "/" + summary.total + " 通过" + (summary.fail > 0 ? " · " + summary.fail + " 失败" : ""))
if (summary.fail > 0) {
  summary.failures.forEach((f) => console.log("  ✗ " + f))
  process.exit(1)
}