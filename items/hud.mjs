// claude-hud를 설치하고, 레포의 HUD 설정을 적용한 뒤 statusLine에 연결한다.
import { spawnSync } from 'child_process';
import fs from 'fs';
import path from 'path';
import {
  CLAUDE_DIR, SETTINGS, Stop, WINDOWS, backup, canAsk, claude, confirm, marketplaces, readJson, requireClaude, same, say, userPlugins, writeJson,
} from '../core.mjs';
import { shared, writeShared } from '../data.mjs';

const NAME = 'hud.json';
const LOCAL = path.join(CLAUDE_DIR, 'plugins', 'claude-hud', 'config.json');
const MARKETPLACE_REPO = 'jarrodwatts/claude-hud';
const PLUGIN = 'claude-hud@claude-hud';

// 줄바꿈이나 키 순서만 다른 것은 같은 설정으로 본다.
const upToDate = () => fs.existsSync(LOCAL) && same(readJson(LOCAL), readJson(shared(NAME), {}));

const marketplaceDir = () => (marketplaces().find((item) => item.name === 'claude-hud') || {}).installLocation;
const pluginDir = () => (userPlugins().find((item) => item.id === PLUGIN) || {}).installPath;

// 실제로 받은 claude-hud의 package.json만 기준으로 삼는다. 다른 Node를 찾아 쓰지 않는다.
function checkNode(marketDir) {
  const manifest = path.join(marketDir || '', 'package.json');
  if (!marketDir || !fs.existsSync(manifest)) {
    throw new Stop(`받은 claude-hud에서 package.json을 찾지 못해 필요한 Node 버전을 알 수 없습니다: ${manifest}`);
  }
  let engines;
  try {
    engines = readJson(manifest).engines;
  } catch (error) {
    throw new Stop(`package.json을 읽지 못해 필요한 Node 버전을 알 수 없습니다: ${manifest}`);
  }
  const required = engines && engines.node;
  if (!required) throw new Stop(`claude-hud의 package.json에 engines.node가 없어 필요한 Node 버전을 알 수 없습니다: ${manifest}`);

  const current = process.versions.node;
  const match = /^>=\s*(\d+)(?:\.(\d+))?(?:\.(\d+))?$/.exec(String(required).trim());
  if (!match) {
    throw new Stop(`claude-hud가 요구하는 Node 버전을 해석하지 못했습니다: "${required}" (현재: ${current})
  조건을 직접 확인하세요: ${manifest}`);
  }
  const need = [match[1], match[2] || 0, match[3] || 0].map(Number);
  const have = current.split('.').map(Number);
  const i = need.findIndex((part, index) => part !== have[index]);
  if (i !== -1 && have[i] < need[i]) {
    throw new Stop(`Node 버전이 낮아 claude-hud를 설치할 수 없습니다.
  현재: ${current} (${process.execPath})
  필요: ${required}
  조건에 맞는 Node를 설치하거나 선택한 뒤 다시 실행하세요.
    nvm:  nvm install <버전>, nvm use <버전>
    직접: https://nodejs.org`);
  }
  say(`Node ${current} (필요: ${required})`);
}

function hud(file, args, { capture = false } = {}) {
  const result = spawnSync(process.execPath, [file, ...args], {
    encoding: 'utf8',
    stdio: ['ignore', capture ? 'pipe' : 'inherit', 'inherit'],
  });
  if (result.error) throw result.error;
  if (result.status !== 0) throw new Stop(`claude-hud 명령이 실패했습니다: ${args.join(' ')}${result.stdout ? `\n  ${result.stdout.trim()}` : ''}`);
  return result.stdout;
}

const doctor = (file) => JSON.parse(hud(file, ['doctor'], { capture: true }));

// Windows의 Claude Code는 Git Bash가 있으면 그것으로, 없으면 PowerShell로 statusLine을 실행한다.
// 어디서 설치하든 같은 결과가 나오도록, 지금의 셸이 아니라 Git Bash가 설치되어 있는지로 정한다.
function windowsShell() {
  const settings = readJson(SETTINGS, {});
  const configured = process.env.CLAUDE_CODE_GIT_BASH_PATH || (settings.env && settings.env.CLAUDE_CODE_GIT_BASH_PATH);

  const candidates = [configured];
  for (const base of [process.env.ProgramFiles, process.env['ProgramFiles(x86)'], process.env.LOCALAPPDATA && path.join(process.env.LOCALAPPDATA, 'Programs')]) {
    if (base) candidates.push(path.join(base, 'Git', 'bin', 'bash.exe'));
  }
  const where = spawnSync('where', ['git'], { encoding: 'utf8', stdio: ['ignore', 'pipe', 'ignore'] });
  for (const git of (where.stdout || '').split(/\r?\n/).filter(Boolean)) {
    // <Git>\cmd\git.exe, <Git>\bin\git.exe, <Git>\mingw64\bin\git.exe
    candidates.push(path.join(git, '..', '..', 'bin', 'bash.exe'), path.join(git, '..', '..', '..', 'bin', 'bash.exe'));
  }
  return candidates.some((file) => file && fs.existsSync(file)) ? 'gitbash' : 'powershell';
}

// claude-hud 0.23.0이 PowerShell용으로 등록하는 명령은 node나 사용자 폴더의 경로에 공백이 있으면 실행되지 않는다.
// 기본 설치 위치인 C:\Program Files\nodejs도 해당하므로 경로를 작은따옴표로 묶은 명령으로 바꾼다.
function quoteForPowerShell(hudDir) {
  const settings = readJson(SETTINGS);
  const quote = (value) => `'${value.replace(/'/g, "''")}'`;
  settings.statusLine.command = `& ${quote(process.execPath)} ${quote(path.join(hudDir, 'statusline.mjs'))}`;
  writeJson(SETTINGS, settings);
  say(`PowerShell용 명령으로 등록: ${settings.statusLine.command}`);
}

async function confirmReplace(statusLine) {
  if (!statusLine || statusLine.kind === 'none' || statusLine.kind === 'claude-hud') return false;
  say(`\n이미 다른 상태 표시줄을 쓰고 있습니다:\n  ${statusLine.command || ''}`);
  if (!canAsk()) throw new Stop('교체 여부를 물을 수 없어 멈췄습니다. 터미널에서 직접 실행하세요.');
  if (!(await confirm('claude-hud로 교체할까요?'))) throw new Stop('교체하지 않았습니다. HUD 설정도 그대로입니다.');
  return true;
}

export async function install({ dryRun }) {
  if (!fs.existsSync(shared(NAME))) return say('레포에 HUD 설정이 없어 건너뜁니다.');
  requireClaude();
  readJson(shared(NAME));
  if (dryRun) {
    say(`  claude-hud: ${pluginDir() ? '설치됨' : '설치 예정'}`);
    say(`  HUD 설정: ${upToDate() ? '이미 레포와 같습니다' : '레포의 설정으로 바뀔 예정'}`);
    return;
  }

  if (!marketplaceDir()) claude(['plugin', 'marketplace', 'add', MARKETPLACE_REPO]);
  checkNode(marketplaceDir());

  if (!pluginDir()) claude(['plugin', 'install', PLUGIN, '--scope', 'user']);
  const installed = pluginDir();
  const file = path.join(installed || '', 'hud.mjs');
  if (!installed || !fs.existsSync(file)) throw new Stop(`설치된 claude-hud를 찾지 못했습니다: ${file}`);
  // 최종 판단은 설치된 claude-hud에 맡긴다.
  const facts = doctor(file);
  if (!facts.runtime || !facts.runtime.supported) {
    throw new Stop(`claude-hud가 현재 Node ${process.versions.node}을(를) 지원하지 않는다고 답했습니다.\n  ${(facts.findings || []).join(' ')}`);
  }
  say(`claude-hud ${facts.plugin.version}`);

  // 무엇이든 바꾸기 전에 묻는다.
  const replace = await confirmReplace(facts.statusLine);

  if (upToDate()) {
    say('HUD 설정: 이미 레포와 같습니다.');
  } else {
    backup(LOCAL, 'hud.json');
    fs.mkdirSync(path.dirname(LOCAL), { recursive: true });
    fs.copyFileSync(shared(NAME), LOCAL);
    say('HUD 설정: 적용');
  }

  // 현재 node의 전체 경로가 기록된다.
  const args = ['install'];
  const shell = WINDOWS ? windowsShell() : null;
  if (shell) args.push('--shell', shell);
  if (replace) args.push('--replace');
  hud(file, args, { capture: true });
  if (shell === 'powershell') quoteForPowerShell(path.dirname(LOCAL));

  const problems = doctor(file).config.problems || [];
  say(`statusLine: 연결됨\n설정 문제: ${problems.length ? JSON.stringify(problems) : '없음'}\n`);
  hud(file, ['preview']);
}

export function save() {
  if (!fs.existsSync(LOCAL)) return say('이 PC에는 claude-hud 설정이 없어 건너뜁니다.');
  if (upToDate()) return say('바뀐 설정이 없습니다.');
  writeShared(NAME, readJson(LOCAL));
  say('HUD 설정을 가져왔습니다.');
}
