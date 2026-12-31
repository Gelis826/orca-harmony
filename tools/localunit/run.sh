#!/usr/bin/env bash
# LocalUnit 本地单测一键跑
# 步骤：prepare（.ets→.ts 副本）→ tsc 转译 → 补 .js 扩展名（ESM 硬要求）→ node runner
# 工具链确定性：优先本目录 node_modules/.bin/tsc（package.json 钉 5.9.3
#   = 可复现）；缺失时回落 TSC_BIN/TSC_CMD 环境变量（勿依赖 npx 浮动取版）。
set -euo pipefail
cd "$(dirname "$0")"

if [ -x "node_modules/.bin/tsc" ]; then
  TSC_BIN=${TSC_BIN:-node_modules/.bin/tsc}
  TSC_CMD=${TSC_CMD:-}
else
  TSC_BIN=${TSC_BIN:-npx}
  TSC_CMD=${TSC_CMD:-tsc}
  echo "[localunit] WARN: 本目录无 node_modules/.bin/tsc——回落 $TSC_BIN $TSC_CMD（先 npm install 保可复现）"
fi

echo "[localunit] 0/3 prepare（entry/src .ets → .src .ts 同步）…"
bash prepare.sh

echo "[localunit] 1/3 ($TSC_BIN ${TSC_CMD:-<直接调用>}) tsc 转译 …"
if [ -n "$TSC_CMD" ]; then
  "$TSC_BIN" "$TSC_CMD" -p tsconfig.json
else
  "$TSC_BIN" -p tsconfig.json
fi

echo "[localunit] 2/3 补 ESM 相对 import 扩展名 …"
find out -name '*.js' -print0 | xargs -0 perl -pi -e \
  "s/(from\s+')((?:\.\.?\/)[^']*?)(')/\${1}\${2}.js\${3}/g"

echo "[localunit] 2b/3 产物裸包名 → 相对路径（node ESM 不认 @ohos/hypium 等点分包名；按 tsconfig paths 映射）…"
python3 - << 'PYMAP'
import os, re, json
tsc = json.load(open("tsconfig.json"))
paths = {k: v[0].replace("./.src/", "out/").replace(".ts", ".js")
         for k, v in tsc["compilerOptions"].get("paths", {}).items()}
for root, _dirs, files in os.walk("out"):
    for f in files:
        if not f.endswith(".js"):
            continue
        p = os.path.join(root, f)
        s = open(p).read()
        def sub(m):
            rel = os.path.relpath(paths[m.group(2)], root).replace("\\", "/")
            if not rel.endswith(".js"):
                rel += ".js"
            return m.group(1) + rel + m.group(3)
        n = re.sub(r"(from\s+['\"])(@kit\.[A-Za-z]+|@ohos\.[A-Za-z.]+)(['\"])", sub, s)
        if n != s:
            open(p, "w").write(n)
PYMAP

echo "[localunit] 3/3 node 跑测试 …"
node runner.mjs