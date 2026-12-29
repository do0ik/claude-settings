// 이 환경의 claude-hud 설정을 레포의 config.json으로 가져온다. 커밋은 직접 한다.
import { spawnSync } from 'child_process';
import fs from 'fs';
import path from 'path';
import { CLAUDE_DIR, HERE, REPO_CONFIG, Stop, readJson, run, sameFile } from './lib.mjs';

run(() => {
  const source = path.join(CLAUDE_DIR, 'plugins', 'claude-hud', 'config.json');
  if (!fs.existsSync(source)) throw new Stop(`claude-hud 설정이 없습니다: ${source}`);
  try {
    readJson(source);
  } catch (error) {
    throw new Stop(`올바른 JSON이 아니어서 가져오지 않았습니다: ${source}`);
  }
  if (sameFile(source, REPO_CONFIG)) return console.log('바뀐 설정이 없습니다.');
  fs.copyFileSync(source, REPO_CONFIG);
  fs.chmodSync(REPO_CONFIG, 0o644);
  spawnSync('git', ['--no-pager', 'diff', '--', 'config.json'], { cwd: HERE, stdio: 'inherit' });
  console.log('config.json을 갱신했습니다. 확인한 뒤 커밋하세요.');
});
