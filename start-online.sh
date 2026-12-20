#!/bin/sh
# 泊位七 联机对战服务器（Linux / macOS）
cd "$(dirname "$0")" || exit 1
if ! command -v node >/dev/null 2>&1; then
  echo "Node.js not found. Install Node.js 18+ from https://nodejs.org/ and try again." >&2
  exit 1
fi
exec node server.js
