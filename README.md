# claude-hud-config

[claude-hud](https://github.com/jarrodwatts/claude-hud) 설정을 다른 환경에서도 한 번에 적용하기 위한 레포입니다. macOS와 Linux를 지원합니다.

## 설치

Claude Code와 Node.js가 필요합니다.

```bash
gh repo clone do0ik/claude-hud-config
cd claude-hud-config
./install.sh
```

필요한 최소 Node 버전은 실제로 받은 claude-hud의 `package.json`(`engines.node`)에서 읽습니다. 현재 `node`가 조건에 맞지 않으면 필요한 버전을 안내하고 멈춥니다.

기존 HUD 설정과 `settings.json`은 바꾸기 전에 백업합니다. 다른 상태 표시줄을 쓰고 있으면 교체할지 먼저 묻습니다.

## 바꾼 설정 저장

`/hud`로 설정을 바꾼 뒤 실행하면 레포의 `config.json`에 반영됩니다.

```bash
./save.sh
git commit -am "HUD 설정 변경" && git push
```

다른 환경에서는 `git pull` 후 `./install.sh`를 다시 실행합니다.

## HUD가 사라졌을 때

`statusLine`에는 설치할 때 쓴 Node의 전체 경로가 기록됩니다. 그 Node를 지우거나 교체했다면 `./install.sh`를 다시 실행하세요.
