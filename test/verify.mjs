// 설치 결과를 검사하고, 등록된 statusLine을 Claude Code처럼 실행해 HUD가 나오는지 확인한다.
// 사용법: node test/verify.mjs [posix|gitbash|powershell]
import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import path from 'node:path';
import { CLAUDE_DIR, readJson } from '../core.mjs';
import { readState } from '../data.mjs';

const shell = process.argv[2] ?? 'posix';
const DATA = readState().data.dir;
const hud = readJson(path.join(DATA, 'hud.json'));
assert.deepEqual(readJson(path.join(CLAUDE_DIR, 'plugins', 'claude-hud', 'config.json')), hud, 'HUD 설정이 레포와 다르다');

const settings = readJson(path.join(CLAUDE_DIR, 'settings.json'));
assert.equal(settings.language, readJson(path.join(DATA, 'settings.json'))['settings.json'].language, '일반 설정이 적용되지 않았다');
for (const id of readJson(path.join(DATA, 'plugins.json')).plugins) assert(settings.enabledPlugins[id], `${id}이(가) 켜져 있지 않다`);

const { command } = settings.statusLine;
console.log(`[${shell}] ${command}`);
assert.equal(command.startsWith('exec "${CLAUDE_CONFIG_DIR'), shell === 'gitbash', '셸에 맞지 않는 형식이다');

const input = JSON.stringify({
  session_id: 'test', cwd: process.cwd(),
  workspace: { current_dir: process.cwd(), project_dir: process.cwd() },
  model: { id: 'test-model', display_name: 'TestModel' },
  cost: { total_duration_ms: 3600000 },
  context_window: { used_percentage: 23, context_window_size: 200000 },
});
const [program, args] = {
  posix: ['bash', ['-c', command]],
  gitbash: [path.join(process.env.ProgramFiles ?? '', 'Git', 'bin', 'bash.exe'), ['-c', command]],
  powershell: ['powershell', ['-NoProfile', '-Command', command]],
}[shell];
const result = spawnSync(program, args, { input, encoding: 'utf8', env: { ...process.env, COLUMNS: '140' }, timeout: 30000 });
console.log(result.stdout, result.stderr);
assert.ifError(result.error);
for (const text of ['TestModel', '23%', hud.display.customLine]) {
  assert(result.stdout.includes(text), `HUD에 "${text}"이(가) 없다`);
}
console.log('확인 완료');
