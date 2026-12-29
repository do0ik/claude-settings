# claude-hud-config

[claude-hud](https://github.com/jarrodwatts/claude-hud) 설정을 다른 환경에서도 한 번에 적용하기 위한 레포입니다. macOS, Linux, Windows를 지원합니다.

## 설치

[Claude Code](https://code.claude.com/docs), [Node.js](https://nodejs.org), Git이 필요합니다.

```bash
gh repo clone do0ik/claude-hud-config
cd claude-hud-config
```

| 환경 | 명령 |
|---|---|
| macOS, Linux, WSL | `./install.sh` |
| Windows cmd | `install.cmd` |
| Windows PowerShell | `.\install.cmd` |

필요한 최소 Node 버전은 실제로 받은 claude-hud의 `package.json`(`engines.node`)에서 읽습니다. 현재 `node`가 조건에 맞지 않으면 필요한 버전을 안내하고 멈춥니다.

기존 HUD 설정과 `settings.json`은 바꾸기 전에 백업합니다. 다른 상태 표시줄을 쓰고 있으면 교체할지 먼저 묻습니다.

## 바꾼 설정 저장

`/hud`로 설정을 바꾼 뒤 `./save.sh`(Windows는 `save.cmd`)를 실행하면 레포의 `config.json`에 반영됩니다. 확인한 뒤 커밋하고 푸시하세요. 다른 환경에서는 `git pull` 후 설치 명령을 다시 실행합니다.

## HUD가 사라졌을 때

다음 경우에는 설치 명령을 다시 실행하세요.

- **Node를 지우거나 교체했을 때:** 설치할 때 쓴 Node의 전체 경로가 기록됩니다.
- **Windows에서 Git Bash를 설치하거나 지웠을 때:** Claude Code가 상태 표시줄을 실행하는 셸이 바뀝니다.

## 구조

설치와 저장 로직은 `install.mjs`와 `save.mjs`에 있고, `.sh`와 `.cmd`는 이를 실행하기만 합니다. GitHub Actions가 Windows와 Linux에서 설치를 시험합니다.
