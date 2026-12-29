# claude-settings

[Claude Code](https://code.claude.com/docs) 설정과 스킬을 여러 PC에서 똑같이 쓰게 해 주는 도구입니다. macOS, Linux, Windows에서 동작합니다.

설정은 이 레포가 아니라 **내 비공개 GitHub 레포**에 저장됩니다.

| 항목 | 공유하는 것 |
|---|---|
| `settings` | 언어, 커밋 표기, 대화 보관 기간, 압축, 화면, 업데이트 채널, 선택 시 복사 |
| `plugins` | 켜 둔 플러그인 |
| `hud` | [claude-hud](https://github.com/jarrodwatts/claude-hud) 설정과 상태 표시줄 연결 |
| `skills` | 직접 고른 전역 스킬 |

훅, 권한, 환경 변수, 로그인 정보, 대화 기록은 공유하지 않습니다. 정확한 키 목록은 [`items/settings.mjs`](items/settings.mjs)에 있습니다.

## 시작하기

Claude Code, [Node.js](https://nodejs.org) 18 이상, Git이 필요합니다. 데이터 레포를 자동으로 만들려면 [GitHub CLI](https://cli.github.com)에 로그인되어 있어야 합니다.

```bash
git clone https://github.com/do0ik/claude-settings.git
cd claude-settings
```

| | macOS, Linux, WSL | Windows cmd | PowerShell |
|---|---|---|---|
| **지금 PC의 설정 백업** | `./save.sh` | `save.cmd` | `.\save.cmd` |
| **다른 PC에서 받기** | `./install.sh` | `install.cmd` | `.\install.cmd` |

1. **첫 PC:** `save`를 실행해 `새 비공개 레포 만들기`를 고르고 `빠른 백업`을 합니다.
2. **다른 PC:** `install`을 실행해 `기존 레포 연결`을 고르고 `내이름/claude-settings-data`를 입력합니다.

한 번 연결하면 다음부터는 묻지 않습니다. 데이터 레포는 `~/.claude-settings-data`에 받아 두고, 실행할 때마다 새 내용을 자동으로 받습니다.

## 백업

- **빠른 백업** (`save --quick`): 저장된 선택대로 백업해 **커밋과 푸시까지** 묻지 않고 합니다.
- **설정 변경 > 공유할 스킬:** 백업할 스킬을 고릅니다. 모든 PC가 함께 쓰는 선택입니다.
- **설정 변경 > 이 PC가 받을 스킬:** 이 PC에 설치할 스킬을 고릅니다.
- **설정 변경 > 데이터 레포:** 다른 레포로 바꿉니다.

올리기 전에 직접 확인하려면 `save --no-push`를 쓰세요. 파일만 가져오고 커밋하지 않습니다.

토큰으로 보이는 값이나 이 PC의 개인 경로가 있으면 저장하지 않습니다. 모든 비밀 값을 찾아낼 수는 없으니 스킬에 비밀 값을 적어 두지 마세요.

## 받기

```bash
./install.sh --dry-run          # 바뀔 내용만 보기
./install.sh settings hud       # 고른 항목만 적용
```

위에 적힌 설정만 바꾸고 나머지는 그대로 둡니다. 바꾸기 전의 `settings.json`, HUD 설정, 스킬은 `~/.claude/claude-settings-backups`에 백업합니다. 레포에서 뺀 설정이나 플러그인을 다른 PC에서 지우지는 않습니다.

claude-hud는 더 높은 Node 버전을 요구할 수 있습니다. 맞지 않으면 필요한 버전을 안내하고 HUD만 건너뜁니다.

## 스킬과 HUD 비교

스킬과 HUD 설정은 PC에서 직접 고치는 일이 많아, 마지막으로 맞춘 내용과 비교해 어느 쪽이 바뀌었는지 확인합니다. 스킬에는 정해진 버전 항목이 없어 파일 내용의 해시로 비교합니다.

| 상태 | `install` | `save` |
|---|---|---|
| 레포만 바뀜 | 백업 후 교체 | 덮어쓰지 않고 안내 |
| 이 PC만 바뀜 | 그대로 둠 | 레포에 저장 |
| 둘 다 바뀜, 맞춘 기록이 없음 | 어느 쪽을 쓸지 질문 | 저장하지 않고 안내 |

claude-hud가 아닌 다른 상태 표시줄을 쓰고 있으면 교체할지 먼저 묻습니다. `settings` 항목은 비교하지 않고 레포의 값을 적용합니다.

이번 한 번만 다른 스킬을 쓰려면 `--skills all`, `--skills none`, `--skills 이름,이름`을 붙입니다.

## 문제 해결

- **HUD가 사라졌을 때:** Node를 교체했거나, Windows에서 Git Bash를 설치하거나 지웠다면 `install hud`를 다시 실행하세요.
- **푸시하지 못할 때:** 커밋은 남아 있고 다음 백업에서 다시 올립니다. 로그인 문제라면 `gh auth setup-git`을 실행해 보세요.
- **기록이 갈라졌다고 나올 때:** `~/.claude-settings-data`에서 `git pull --rebase`로 합친 뒤 다시 실행하세요.
- **터미널 없이 연결할 때:** `install --data <레포 주소>`를 쓰세요.

## 개발

`node test/sync.mjs`는 임시 폴더에서만 돌며 실제 설정을 건드리지 않습니다. 전체 설치 시험은 GitHub Actions에서 돕니다.

## 라이선스

[MIT](LICENSE)
