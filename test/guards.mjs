// HUD 설치가 멈춰야 할 때 이유를 알리고, 아무 설정도 바꾸지 않는지 확인한다. 설치를 마친 임시 환경에서 실행한다.
import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import fs from 'node:fs';
import path from 'node:path';
import { CLAUDE_DIR, HERE, readJson } from '../core.mjs';

assert(process.env.CLAUDE_CONFIG_DIR, '실제 설정을 건드리지 않도록 CLAUDE_CONFIG_DIR이 필요하다');
const settings = path.join(CLAUDE_DIR, 'settings.json');
const config = path.join(CLAUDE_DIR, 'plugins', 'claude-hud', 'config.json');
const manifest = path.join(CLAUDE_DIR, 'plugins', 'marketplaces', 'claude-hud', 'package.json');
const original = fs.readFileSync(manifest);

function stops(name, script, expected) {
  const before = [settings, config].map((file) => fs.readFileSync(file, 'utf8'));
  const result = spawnSync(process.execPath, [path.join(HERE, script), 'hud'], { encoding: 'utf8', input: '' });
  assert.equal(result.status, 1, `${name}: 멈추지 않았다\n${result.stdout}`);
  for (const text of expected) assert(result.stderr.includes(text), `${name}: "${text}" 안내가 없다\n${result.stderr}`);
  assert.deepEqual([settings, config].map((file) => fs.readFileSync(file, 'utf8')), before, `${name}: 설정이 바뀌었다`);
  console.log(`통과: ${name}`);
}

const withEngines = (engines) => fs.writeFileSync(manifest, JSON.stringify({ ...JSON.parse(original), engines }));
try {
  withEngines({ node: '>=99.1.0' });
  stops('요구 버전이 바뀌면 안내도 바뀐다', 'install.mjs', ['>=99.1.0', process.versions.node]);
  withEngines({ node: '^22 || ^24' });
  stops('해석할 수 없는 버전', 'install.mjs', ['^22 || ^24']);
  withEngines(undefined);
  stops('engines 없음', 'install.mjs', ['engines.node']);
  fs.rmSync(manifest);
  stops('package.json 없음', 'install.mjs', ['package.json']);
} finally {
  fs.writeFileSync(manifest, original);
}

const savedSettings = fs.readFileSync(settings);
const savedConfig = fs.readFileSync(config);
try {
  fs.writeFileSync(settings, JSON.stringify({ ...readJson(settings), statusLine: { type: 'command', command: 'echo my-line' } }));
  fs.writeFileSync(config, '{"display":{"customLine":"old"}}');
  stops('다른 statusLine을 묻지 않고 덮어쓰지 않는다', 'install.mjs', ['교체 여부']);
  fs.writeFileSync(config, '{bad');
  stops('깨진 설정은 저장하지 않는다', 'save.mjs', ['JSON 파일을 읽지 못했습니다']);
} finally {
  fs.writeFileSync(settings, savedSettings);
  fs.writeFileSync(config, savedConfig);
}
