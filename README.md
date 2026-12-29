# claude-settings

[Claude Code](https://code.claude.com/docs) 설정을 여러 PC에서 똑같이 쓰기 위한 레포입니다. macOS, Linux, Windows를 지원합니다.

| 항목 | 공유하는 것 |
|---|---|
| `settings` | 언어, 커밋 표기, 대화 보관 기간, 압축, 화면, 업데이트 채널, 선택 시 복사 |
| `plugins` | 켜 둔 플러그인 |
| `hud` | [claude-hud](https://github.com/jarrodwatts/claude-hud) 설정과 상태 표시줄 연결 |
| `skills` | 직접 고른 전역 스킬 |

훅, 권한, 환경 변수, 로그인 정보, 대화 기록은 공유하지 않습니다. 정확한 키 목록은 [`items/settings.mjs`](items/settings.mjs)에 있습니다.

## 받기

Claude Code, [Node.js](https://nodejs.org) 18 이상, Git이 필요합니다. claude-hud는 더 높은 Node 버전을 요구할 수 있으며, 맞지 않으면 필요한 버전을 안내하고 HUD만 건너뜁니다.

```bash
git clone https://github.com/do0ik/claude-settings.git
cd claude-settings
```

| 환경 | 명령 |
|---|---|
| macOS, Linux, WSL | `./install.sh` |
| Windows cmd | `install.cmd` |
| Windows PowerShell | `.\install.cmd` |

```bash
./install.sh --dry-run          # 바뀔 내용만 보기
./install.sh settings hud       # 고른 항목만 적용
```

위에 적힌 설정만 바꾸고 나머지는 그대로 둡니다. 바꾸기 전의 `settings.json`, HUD 설정, 스킬은 `~/.claude/claude-settings-backups`에 백업합니다. 레포에서 뺀 설정이나 플러그인을 다른 PC에서 지우지는 않습니다.

## 백업하기

`./save.sh`(Windows는 `save.cmd`)를 실행하면 메뉴가 나옵니다.

- **빠른 백업:** 저장된 선택대로 바로 레포에 가져옵니다. `./save.sh --quick`도 같습니다.
- **설정 변경 > 공유할 스킬:** 레포에 백업할 스킬을 고릅니다. 모든 PC가 함께 쓰는 선택입니다.
- **설정 변경 > 이 PC가 받을 스킬:** `install`이 이 PC에 설치할 스킬을 고릅니다.

`git diff`로 확인한 뒤 커밋하고 푸시하세요. 다른 PC에서는 `git pull` 후 `install`을 다시 실행합니다.

## 스킬 비교

스킬에는 정해진 버전 항목이 없어 파일 내용의 해시로 비교합니다. `SKILL.md`에 `version`이 있으면 함께 보여 줍니다.

| 상태 | `install` | `save` |
|---|---|---|
| 레포만 바뀜 | 백업 후 교체 | 덮어쓰지 않고 안내 |
| 이 PC만 바뀜 | 그대로 둠 | 레포에 저장 |
| 둘 다 바뀜 | 어느 쪽을 쓸지 질문 | 저장하지 않고 안내 |

이번 한 번만 다른 스킬을 쓰려면 `--skills all`, `--skills none`, `--skills 이름,이름`을 붙입니다.

토큰으로 보이는 값이나 이 PC의 개인 경로가 들어 있는 스킬은 저장하지 않습니다. 모든 비밀 값을 찾아낼 수는 없으니 푸시하기 전에 직접 확인하세요. 남이 만든 스킬은 라이선스가 재배포를 허용하는지 확인하고 고르세요.

## HUD가 사라졌을 때

다음 경우에는 `install`을 다시 실행하세요.

- **Node를 지우거나 교체했을 때:** 설치할 때 쓴 Node의 전체 경로가 기록됩니다.
- **Windows에서 Git Bash를 설치하거나 지웠을 때:** Claude Code가 상태 표시줄을 실행하는 셸이 바뀝니다.

## 구조

- `items/`: 항목별 받기와 백업
- `shared/`: 공유하는 값
- `test/`: `node test/sync.mjs`는 임시 폴더에서 돌며 실제 설정을 건드리지 않습니다.
