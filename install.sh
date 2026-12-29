#!/usr/bin/env bash
set -euo pipefail

cd "$(dirname "$0")"

echo "=================================================="
echo "  agy-zh-prism v1.0.0 安装程序 (macOS / Linux)"
echo "=================================================="
echo ""

if ! command -v node >/dev/null 2>&1; then
  echo "[错误] 未检测到 Node.js，请先安装 Node.js 22 或更高版本: https://nodejs.org/"
  exit 1
fi

NODE_MAJOR="$(node -p "process.versions.node.split('.')[0]")"
if [ "${NODE_MAJOR:-0}" -lt 22 ]; then
  echo "[错误] 当前 Node.js 主版本为 ${NODE_MAJOR}，需要 Node.js 22 或更高版本。"
  exit 1
fi

node scripts/install-plugin.mjs install
node src/cli.mjs inject >/dev/null 2>&1 || true
