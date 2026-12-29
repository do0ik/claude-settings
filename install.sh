#!/usr/bin/env bash
command -v node >/dev/null || { echo "[중단] node 명령이 없습니다. Node.js를 설치한 뒤 다시 실행하세요: https://nodejs.org" >&2; exit 1; }
exec node "$(cd "$(dirname "${BASH_SOURCE[0]}")" && pwd)/install.mjs" "$@"
