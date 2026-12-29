#!/usr/bin/env bash
set -euo pipefail

cd "$(dirname "$0")"

echo "=================================================="
echo "  agy-zh-prism 卸载程序 (macOS / Linux)"
echo "=================================================="
echo ""

if ! command -v node >/dev/null 2>&1; then
  echo "[错误] 未检测到 Node.js，请手动删除目录: ~/.gemini/config/plugins/agy-zh-prism"
  exit 1
fi

node src/cli.mjs remove >/dev/null 2>&1 || true
node scripts/install-plugin.mjs uninstall
