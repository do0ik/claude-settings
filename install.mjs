// 이 레포의 config.json으로 claude-hud를 설치하고 연결한다. 여러 번 실행해도 된다.
import { spawnSync } from 'child_process';
import fs from 'fs';
import path from 'path';
import readline from 'readline';
import { CLAUDE_DIR, REPO_CONFIG, Stop, readJson, run, sameFile } from './lib.mjs';

const MARKETPLACE_REPO = 'jarrodwatts/claude-hud';
const MARKETPLACE = 'claude-hud';
const PLUGIN = 'claude-hud@claude-hud';
const WINDOWS = process.platform === 'win32';

const step = (text) => console.log(`\n==> ${text}`);

// stdin을 넘기지 않는다. claude가 터미널 모드를 바꾸면 아래의 질문에서 Enter가 먹지 않을 수 있다.
function claude(args, { capture = false } = {}) {
  const options = { encoding: 'utf8', stdio: ['ignore', capture ? 'pipe' : 'inherit', 'inherit'] };
  // npm으로 설치한 Windows의 claude는 claude.cmd라 셸을 거쳐야 한다. args는 모두 이 파일의 상수다.
  const result = WINDOWS
    ? spawnSync(`claude ${args.join(' ')}`, { ...options, shell: true })
    : spawnSync('claude', args, options);
  if (result.error && result.error.code === 'ENOENT') return null;
  if (result.error) throw result.error;
  if (result.status !== 0) throw new Stop(`명령이 실패했습니다: claude ${args.join(' ')}`);
  return result.stdout || '';
}

function hasClaude() {
  const result = WINDOWS
    ? spawnSync('where claude', { shell: true, stdio: 'ignore' })
    : spawnSync('claude', ['--version'], { stdio: 'ignore' });
  return !result.error && result.status === 0;
}

function marketplaceDir() {
  const found = JSON.parse(claude(['plugin', 'marketplace', 'list', '--json'], { capture: true }))
    .find((item) => item.name === MARKETPLACE);
  return found && found.installLocation;
}

function pluginDir() {
  const found = JSON.parse(claude(['plugin', 'list', '--json'], { capture: true }))
    .find((item) => item.id === PLUGIN && item.scope === 'user');
  return found && found.installPath;
}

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
    throw new Stop(`package.json을 읽지 못해 필요한 Node 버전을 알 수 없습니다: ${manifest}\n  ${error.message}`);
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
  console.log(`Node ${current} (필요: ${required})`);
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
  let settings = {};
  const settingsFile = path.join(CLAUDE_DIR, 'settings.json');
  if (fs.existsSync(settingsFile)) settings = readJson(settingsFile);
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
  const file = path.join(CLAUDE_DIR, 'settings.json');
  const settings = readJson(file);
  const quote = (value) => `'${value.replace(/'/g, "''")}'`;
  settings.statusLine.command = `& ${quote(process.execPath)} ${quote(path.join(hudDir, 'statusline.mjs'))}`;
  fs.writeFileSync(file, `${JSON.stringify(settings, null, 2)}\n`);
  console.log(`PowerShell용 명령으로 등록: ${settings.statusLine.command}`);
}

function ask(question) {
  const terminal = readline.createInterface({ input: process.stdin, output: process.stdout });
  return new Promise((resolve) => {
    terminal.on('close', () => resolve(''));
    terminal.question(question, (answer) => {
      resolve(answer.trim());
      terminal.close();
    });
  });
}

async function confirmReplace(statusLine) {
  if (!statusLine || statusLine.kind === 'none' || statusLine.kind === 'claude-hud') return false;
  console.log(`\n이미 다른 상태 표시줄을 쓰고 있습니다:\n  ${statusLine.command || ''}`);
  if (!process.stdin.isTTY) throw new Stop('교체 여부를 물을 수 없어 멈췄습니다. 터미널에서 직접 실행하세요.');
  if (!/^y$/i.test(await ask('claude-hud로 교체할까요? (y/N) '))) {
    throw new Stop('교체하지 않았습니다. HUD 설정도 그대로입니다.');
  }
  return true;
}

function applyConfig(target) {
  if (sameFile(REPO_CONFIG, target)) return console.log('이미 레포와 같습니다.');
  fs.mkdirSync(path.dirname(target), { recursive: true });
  if (fs.existsSync(target)) {
    const backup = `${target}.bak.${new Date().toISOString().replace(/\D/g, '').slice(0, 14)}`;
    fs.copyFileSync(target, backup);
    console.log(`기존 설정 백업: ${backup}`);
  }
  fs.copyFileSync(REPO_CONFIG, target);
  console.log(`적용: ${target}`);
}

run(async () => {
  step('필수 명령 확인');
  if (!hasClaude()) throw new Stop('claude 명령이 없습니다. Claude Code를 먼저 설치하세요: https://code.claude.com/docs');
  readJson(REPO_CONFIG);

  step('claude-hud 마켓플레이스 확인');
  if (!marketplaceDir()) claude(['plugin', 'marketplace', 'add', MARKETPLACE_REPO]);
  checkNode(marketplaceDir());

  step('claude-hud 플러그인 확인');
  if (!pluginDir()) claude(['plugin', 'install', PLUGIN, '--scope', 'user']);
  const installed = pluginDir();
  const file = path.join(installed || '', 'hud.mjs');
  if (!installed || !fs.existsSync(file)) throw new Stop(`설치된 claude-hud를 찾지 못했습니다: ${file}`);
  // 최종 판단은 설치된 claude-hud에 맡긴다.
  const facts = doctor(file);
  if (!facts.runtime || !facts.runtime.supported) {
    throw new Stop(`claude-hud가 현재 Node ${process.versions.node}을(를) 지원하지 않는다고 답했습니다.\n  ${(facts.findings || []).join(' ')}`);
  }
  if (!facts.config || !facts.config.path) throw new Stop('claude-hud 설정 파일의 위치를 알 수 없습니다.');
  console.log(`claude-hud ${facts.plugin.version}`);

  // 무엇이든 바꾸기 전에 묻는다.
  const replace = await confirmReplace(facts.statusLine);

  step('HUD 설정 적용');
  applyConfig(facts.config.path);

  // 현재 node의 전체 경로가 기록된다.
  step('statusLine 연결');
  const args = ['install'];
  const shell = WINDOWS ? windowsShell() : null;
  if (shell) args.push('--shell', shell);
  if (replace) args.push('--replace');
  hud(file, args);
  if (shell === 'powershell') quoteForPowerShell(path.dirname(facts.config.path));

  step('점검');
  const after = doctor(file);
  const problems = after.config.problems || [];
  console.log(`설정 문제: ${problems.length ? JSON.stringify(problems) : '없음'}`);
  console.log((after.findings || []).join('\n'), '\n');
  hud(file, ['preview']);
  console.log('\n완료했습니다. Claude Code에서 메시지를 하나 보내면 HUD가 나타납니다.');
});
