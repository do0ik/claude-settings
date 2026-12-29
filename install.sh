#!/usr/bin/env bash
# 이 레포의 config.json으로 claude-hud를 설치하고 연결한다. 여러 번 실행해도 된다.
set -euo pipefail

MARKETPLACE_REPO="jarrodwatts/claude-hud"
MARKETPLACE="claude-hud"
PLUGIN="claude-hud@claude-hud"
HERE="$(cd "$(dirname "${BASH_SOURCE[0]}")" && pwd)"

step() { printf '\n==> %s\n' "$*"; }
die() { printf '\n[중단] %s\n' "$*" >&2; exit 1; }

# json <표현식> [인자...]: stdin의 JSON을 d, 인자를 a로 받아 결과를 출력한다. 값이 없으면 빈 문자열.
json() {
  node -e '
    const d = JSON.parse(require("fs").readFileSync(0, "utf8"));
    const [expr, ...a] = process.argv.slice(1);
    const v = new Function("d", "a", "return (" + expr + ")")(d, a);
    process.stdout.write(v === undefined || v === null ? "" : String(v));
  ' "$@"
}

# claude와 node를 파이프로 동시에 실행하면 터미널이 raw 모드로 남아 아래의 질문에서 Enter가 먹지 않을 수 있다.
# 그래서 claude의 출력을 먼저 받은 뒤 읽는다.
marketplace_dir() {
  local list
  list="$(claude plugin marketplace list --json </dev/null)" || return 1
  json '(d.find(function (m) { return m.name === a[0] }) || {}).installLocation' "$MARKETPLACE" <<< "$list"
}

plugin_dir() {
  local list
  list="$(claude plugin list --json </dev/null)" || return 1
  json '(d.find(function (p) { return p.id === a[0] && p.scope === "user" }) || {}).installPath' "$PLUGIN" <<< "$list"
}

# 1. 필수 명령
step "필수 명령 확인"
command -v claude >/dev/null || die "claude 명령이 없습니다. Claude Code를 먼저 설치하세요: https://code.claude.com/docs"
command -v node >/dev/null || die "node 명령이 없습니다. Node.js를 설치한 뒤 다시 실행하세요: https://nodejs.org"
json 1 < "$HERE/config.json" >/dev/null 2>&1 || die "레포의 config.json이 올바른 JSON이 아닙니다."

# 2. 최소 Node 버전: 실제로 받은 claude-hud의 package.json만 기준으로 삼는다.
step "claude-hud 마켓플레이스 확인"
MARKET_DIR="$(marketplace_dir)"
if [ -z "$MARKET_DIR" ]; then
  claude plugin marketplace add "$MARKETPLACE_REPO"
  MARKET_DIR="$(marketplace_dir)"
fi
MANIFEST="$MARKET_DIR/package.json"
[ -n "$MARKET_DIR" ] && [ -f "$MANIFEST" ] ||
  die "받은 claude-hud에서 package.json을 찾지 못해 필요한 Node 버전을 알 수 없습니다: $MANIFEST"
REQUIRED="$(json 'd.engines && d.engines.node' < "$MANIFEST")" || die "package.json을 읽지 못했습니다: $MANIFEST"
[ -n "$REQUIRED" ] || die "claude-hud의 package.json에 engines.node가 없어 필요한 Node 버전을 알 수 없습니다: $MANIFEST"

# 3. 현재 node만 검사한다. 다른 버전을 찾아 쓰지 않는다.
CURRENT="$(node -p process.versions.node)"
VERDICT="$(node -e '
  const m = /^>=\s*(\d+)(?:\.(\d+))?(?:\.(\d+))?$/.exec(process.argv[1].trim());
  if (!m) { console.log("unknown"); process.exit(); }
  const need = [m[1], m[2] || 0, m[3] || 0].map(Number);
  const have = process.versions.node.split(".").map(Number);
  const i = need.findIndex(function (n, k) { return n !== have[k]; });
  console.log(i === -1 || have[i] > need[i] ? "ok" : "old");
' "$REQUIRED")"
case "$VERDICT" in
  ok) echo "Node $CURRENT (필요: $REQUIRED)" ;;
  old) die "Node 버전이 낮아 claude-hud를 설치할 수 없습니다.
  현재: $CURRENT ($(command -v node))
  필요: $REQUIRED
  조건에 맞는 Node를 설치하거나 선택한 뒤 다시 실행하세요.
    nvm:  nvm install <버전> && nvm use <버전>
    직접: https://nodejs.org" ;;
  *) die "claude-hud가 요구하는 Node 버전을 해석하지 못했습니다: \"$REQUIRED\" (현재: $CURRENT)
  조건을 직접 확인하세요: $MANIFEST" ;;
esac

# 4. 플러그인 설치. 최종 판단은 claude-hud 자신에게 맡긴다.
step "claude-hud 플러그인 확인"
PLUGIN_DIR="$(plugin_dir)"
if [ -z "$PLUGIN_DIR" ]; then
  claude plugin install "$PLUGIN" --scope user
  PLUGIN_DIR="$(plugin_dir)"
fi
HUD="$PLUGIN_DIR/hud.mjs"
[ -n "$PLUGIN_DIR" ] && [ -f "$HUD" ] || die "설치된 claude-hud를 찾지 못했습니다: $HUD"
FACTS="$(node "$HUD" doctor)" || die "claude-hud 점검 명령이 실패했습니다."
if [ "$(json 'd.runtime && d.runtime.supported' <<< "$FACTS")" != "true" ]; then
  die "claude-hud가 현재 Node $CURRENT 을(를) 지원하지 않는다고 답했습니다.
  $(json '(d.findings || []).join(" ")' <<< "$FACTS")"
fi
CONFIG="$(json 'd.config && d.config.path' <<< "$FACTS")"
[ -n "$CONFIG" ] || die "claude-hud 설정 파일의 위치를 알 수 없습니다."
echo "claude-hud $(json 'd.plugin.version' <<< "$FACTS")"

# 다른 상태 표시줄이 있으면 무엇이든 바꾸기 전에 묻는다.
REPLACE=""
KIND="$(json 'd.statusLine && d.statusLine.kind' <<< "$FACTS")"
if [ "$KIND" != "none" ] && [ "$KIND" != "claude-hud" ]; then
  printf '\n이미 다른 상태 표시줄을 쓰고 있습니다:\n  %s\n' "$(json 'd.statusLine && d.statusLine.command' <<< "$FACTS")"
  [ -t 0 ] || die "교체 여부를 물을 수 없어 멈췄습니다. 터미널에서 직접 실행하세요."
  read -r -p "claude-hud로 교체할까요? (y/N) " ANSWER
  case "$ANSWER" in
    y | Y) REPLACE="--replace" ;;
    *) die "교체하지 않았습니다. HUD 설정도 그대로입니다." ;;
  esac
fi

# 5. HUD 설정
step "HUD 설정 적용"
if [ -f "$CONFIG" ] && cmp -s "$HERE/config.json" "$CONFIG"; then
  echo "이미 레포와 같습니다."
else
  mkdir -p "$(dirname "$CONFIG")"
  if [ -f "$CONFIG" ]; then
    BACKUP="$CONFIG.bak.$(date +%Y%m%d%H%M%S)"
    cp -p "$CONFIG" "$BACKUP"
    echo "기존 설정 백업: $BACKUP"
  fi
  cp "$HERE/config.json" "$CONFIG"
  echo "적용: $CONFIG"
fi

# 6. statusLine 연결. 현재 node의 전체 경로가 기록된다.
step "statusLine 연결"
node "$HUD" install ${REPLACE:+"$REPLACE"}

# 7. 결과
step "점검"
node "$HUD" doctor | json '["설정 문제: " + ((d.config.problems || []).map(function (p) { return typeof p === "string" ? p : JSON.stringify(p) }).join(", ") || "없음")].concat(d.findings || []).join("\n")'
printf '\n\n'
node "$HUD" preview
printf '\n완료했습니다. Claude Code에서 메시지를 하나 보내면 HUD가 나타납니다.\n'
