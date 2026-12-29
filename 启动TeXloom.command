#!/bin/zsh
set -eu
cd "${0:A:h}"
export PATH="/opt/homebrew/bin:/usr/local/bin:/Library/TeX/texbin:$PATH"
if ! command -v node >/dev/null; then
  echo "需要安装 Node.js 22.13 或更高版本。"
  exit 1
fi
if [[ ! -d node_modules ]]; then
  npm ci
fi
exec node server/start.mjs --open
