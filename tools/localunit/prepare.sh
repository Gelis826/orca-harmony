#!/usr/bin/env bash
# Orcea fork LocalUnit prepare：把 harmony-app/entry/src 下 LocalUnit 作用域 .ets 源复制为 .ts 临时副本（tsc 不识别 .ets）
# 作用域（2026-12-30 资产迁移承接 · 历史线 orca-harmony-client tools/localunit 同构）：
#   main/ets/{protocol,common,transport} + test/ —— protocol 栈仅 e2ee-direct-link 有跨目录依赖
#   （common/RpcContracts + transport/{DirectPath,TransportTypes} · 三件皆零外依赖纯逻辑 · 随迁保栈完整）
#   · common/ 另含 AppInfo.ets（NaClPrimitives 用例消费 · BUNDLE_NAME 代码侧单一事实源）
#   · 历史线 rpc/store/transport 面 = 已被 fork 架构取代（46 路由编译型）不迁移——测试留在旧仓
# 坑固化沿用：ArkTS `import lazy {…}` 非合法 TS——剥离 lazy 关键字。
set -euo pipefail
cd "$(dirname "$0")"
rm -rf .src
mkdir -p .src/main/ets .src/test
rsync -a --include='*/' --include='*.ets' --exclude='*' ../../harmony-app/entry/src/main/ets/protocol/ .src/main/ets/protocol/
rsync -a --include='*/' --include='*.ets' --exclude='*' ../../harmony-app/entry/src/main/ets/common/ .src/main/ets/common/
rsync -a --include='*/' --include='*.ets' --exclude='*' ../../harmony-app/entry/src/main/ets/transport/ .src/main/ets/transport/
rsync -a --include='*/' --include='*.ets' --exclude='*' ../../harmony-app/entry/src/test/ .src/test/
find .src -name '*.ets' | while read -r f; do mv "$f" "${f%.ets}.ts"; done
find .src -name '*.ts' -print0 | xargs -0 perl -pi -e "s/^import lazy /import /"
# stubs 桩进 .src（tsc paths 指向 ./.src/stubs/*）
mkdir -p .src/stubs && cp stubs/*.ts .src/stubs/
# 裸包名运行时 shim：tsc paths 只解决类型解析；node ESM 需真实包目录
#   → 按 tsconfig paths 自动生成 node_modules/<pkg>/package.json（main 指 out/ 产物 .js）。
python3 - << 'PYPKG'
import json, os
base = os.getcwd()  # prepare.sh 已 cd 到本目录
tsc = json.load(open(os.path.join(base, "tsconfig.json")))
paths = tsc["compilerOptions"].get("paths", {})
os.makedirs(os.path.join(base, "node_modules"), exist_ok=True)
for pkg, targets in paths.items():
    if not pkg.startswith("@"):
        continue
    rel = targets[0]
    js = rel.replace("./.src/", "out/").replace(".ts", ".js")
    d = os.path.join(base, "node_modules", pkg)
    os.makedirs(d, exist_ok=True)
    main = os.path.relpath(os.path.join(base, js), d)
    if not main.endswith(".js"):
        main += ".js"  # node ESM main 须带完整文件名（否则 DEP0151 警告）
    json.dump({"name": pkg, "main": main}, open(os.path.join(d, "package.json"), "w"))
PYPKG
echo "[localunit] prepare 完成：.src 已同步（protocol/common/test + stubs + 裸包名 shim）"