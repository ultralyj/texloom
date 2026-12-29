#!/usr/bin/env bash
set -euo pipefail
cd "$(cd "$(dirname "$0")" && pwd)"
export PATH="/opt/homebrew/bin:/usr/local/bin:/Library/TeX/texbin:$HOME/.local/bin:$PATH"

if ! command -v node >/dev/null 2>&1; then
  echo "需要安装 Node.js 22.13 或更高版本（https://nodejs.org/）。"
  exit 1
fi

if [[ ! -d node_modules ]]; then
  npm ci
fi

exec node server/start.mjs --open
