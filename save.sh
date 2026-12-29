#!/usr/bin/env bash
# 이 환경의 claude-hud 설정을 레포의 config.json으로 가져온다. 커밋은 직접 한다.
set -euo pipefail

HERE="$(cd "$(dirname "${BASH_SOURCE[0]}")" && pwd)"
SOURCE="${CLAUDE_CONFIG_DIR:-$HOME/.claude}/plugins/claude-hud/config.json"

[ -f "$SOURCE" ] || { echo "claude-hud 설정이 없습니다: $SOURCE" >&2; exit 1; }
node -e 'JSON.parse(require("fs").readFileSync(process.argv[1], "utf8"))' "$SOURCE" ||
  { echo "올바른 JSON이 아니어서 가져오지 않았습니다: $SOURCE" >&2; exit 1; }

if cmp -s "$SOURCE" "$HERE/config.json"; then
  echo "바뀐 설정이 없습니다."
  exit 0
fi
cat "$SOURCE" > "$HERE/config.json"
git -C "$HERE" --no-pager diff -- config.json
echo "config.json을 갱신했습니다. 확인한 뒤 커밋하세요."
