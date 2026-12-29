// 이미 HUD를 쓰는 PC에서 설정이 조용히 덮어써지지 않는지 확인한다. 설치를 마친 임시 환경에서 실행한다.
import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import fs from 'node:fs';
import path from 'node:path';
import { CLAUDE_DIR, HERE, readJson } from '../core.mjs';
import { readState, updateState } from '../data.mjs';

assert(process.env.CLAUDE_CONFIG_DIR, '실제 설정을 건드리지 않도록 CLAUDE_CONFIG_DIR이 필요하다');
const local = path.join(CLAUDE_DIR, 'plugins', 'claude-hud', 'config.json');
const repo = path.join(readState().data.dir, 'hud.json');
const line = (file) => readJson(file).display.customLine;
function setLine(file, text) {
  const value = readJson(file);
  value.display.customLine = text;
  fs.writeFileSync(file, JSON.stringify(value));
}

function run(args, { answers, status = 0, expect = [] } = {}) {
  const result = spawnSync(process.execPath, [path.join(HERE, args[0]), 'hud', ...args.slice(1)], {
    encoding: 'utf8', input: (answers || []).join('\n'), env: { ...process.env, CLAUDE_SETTINGS_SCRIPTED: answers ? '1' : '' },
  });
  const output = result.stdout + result.stderr;
  assert.equal(result.status, status, output);
  for (const text of expect) assert(output.includes(text), `"${text}"이(가) 없다\n${output}`);
}
const check = (name, localLine, repoLine) => {
  assert.deepEqual([line(local), line(repo)], [localLine, repoLine], name);
  console.log(`통과: ${name}`);
};

const original = line(repo);
run(['install.mjs'], { expect: ['이미 레포와 같습니다'] });

setLine(local, 'mine');
run(['install.mjs', '--dry-run'], { expect: ['그대로 둘 예정'] });
run(['install.mjs'], { expect: ['이 PC가 최신'] });
check('이 PC만 바뀌면 그대로 둔다', 'mine', original);
run(['save.mjs'], { expect: ['HUD 설정을 가져왔습니다'] });
check('이 PC의 변경을 백업한다', 'mine', 'mine');

setLine(repo, 'theirs');
run(['save.mjs', '--no-push'], { expect: ['최신이라 덮어쓰지 않았습니다'] });
check('레포가 최신이면 백업이 덮어쓰지 않는다', 'mine', 'theirs');
run(['install.mjs'], { expect: ['적용했습니다', '백업:'] });
check('레포만 바뀌면 교체한다', 'theirs', 'theirs');

setLine(local, 'mine 2');
setLine(repo, 'theirs 2');
run(['save.mjs', '--no-push'], { status: 1, expect: ['서로 달라 저장하지 않았습니다'] });
run(['install.mjs'], { status: 1, expect: ['display.customLine: 이 PC "mine 2", 레포 "theirs 2"', '그대로 뒀습니다', 'statusLine: 연결됨'] });
check('둘 다 바뀌었는데 물을 수 없으면 이 PC의 것을 지킨다', 'mine 2', 'theirs 2');
run(['install.mjs'], { answers: [''], expect: ['유지합니다'] });
run(['install.mjs'], { expect: ['이 PC가 최신'] });
check('Enter는 이 PC의 설정을 유지한다', 'mine 2', 'theirs 2');

updateState({ hud: null });
run(['install.mjs'], { answers: ['r'], expect: ['서로 다릅니다', '적용했습니다'] });
check('맞춘 기록이 없으면 묻고, r은 레포 것으로 바꾼다', 'theirs 2', 'theirs 2');

setLine(local, original);
run(['save.mjs']);
check('시험 전으로 되돌린다', original, original);
