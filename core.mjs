// 모든 항목이 함께 쓰는 것: 경로, JSON 읽기와 쓰기, 질문, claude 실행.
import { spawnSync } from 'child_process';
import crypto from 'crypto';
import fs from 'fs';
import os from 'os';
import path from 'path';
import readline from 'readline';
import { fileURLToPath } from 'url';

export const HERE = path.dirname(fileURLToPath(import.meta.url));
export const CLAUDE_DIR = process.env.CLAUDE_CONFIG_DIR || path.join(os.homedir(), '.claude');
export const SETTINGS = path.join(CLAUDE_DIR, 'settings.json');
export const WINDOWS = process.platform === 'win32';

// 사용자에게 이유를 알리고 멈추는 오류. 그 밖의 오류는 버그이므로 스택까지 보여 준다.
export class Stop extends Error {}

export const say = (text = '') => console.log(text);
export const same = (a, b) => JSON.stringify(sortKeys(a)) === JSON.stringify(sortKeys(b));
// 키 순서와 줄바꿈이 달라도 내용이 같으면 같은 해시가 나온다.
export const digest = (value) => crypto.createHash('sha256').update(JSON.stringify(sortKeys(value))).digest('hex');
export const show = (value) => (value === undefined ? '(없음)' : JSON.stringify(value));

function sortKeys(value) {
  if (Array.isArray(value)) return value.map(sortKeys);
  if (value === null || typeof value !== 'object') return value;
  return Object.fromEntries(Object.keys(value).sort().map((key) => [key, sortKeys(value[key])]));
}

export function readJson(file, fallback) {
  if (!fs.existsSync(file) && fallback !== undefined) return fallback;
  let value;
  try {
    value = JSON.parse(fs.readFileSync(file, 'utf8').replace(/^\uFEFF/, ''));
  } catch (error) {
    // 파서의 메시지에는 파일 내용이 섞일 수 있어 보여 주지 않는다.
    throw new Stop(`JSON 파일을 읽지 못했습니다: ${file}`);
  }
  if (value === null || typeof value !== 'object' || Array.isArray(value)) throw new Stop(`JSON 객체가 아닙니다: ${file}`);
  return value;
}

// 같은 폴더에 쓰고 이름을 바꿔, 중간에 끊겨도 파일이 깨지지 않게 한다. 링크와 권한은 유지한다.
export function writeJson(file, value, mode = 0o600) {
  fs.mkdirSync(path.dirname(file), { recursive: true });
  const target = fs.existsSync(file) ? fs.realpathSync(file) : file;
  const temp = `${target}.${process.pid}.tmp`;
  const finalMode = fs.existsSync(target) ? fs.statSync(target).mode & 0o777 : mode;
  fs.writeFileSync(temp, `${JSON.stringify(value, null, 2)}\n`, { mode: finalMode });
  fs.renameSync(temp, target);
}

// 같은 초에 두 번 실행해도 겹치지 않게 한다.
export const stamp = `${new Date().toISOString().replace(/\D/g, '').slice(0, 14)}-${process.pid}`;
const BACKUPS = path.join(CLAUDE_DIR, 'claude-settings-backups', stamp);

// 한 번 실행하는 동안 같은 대상은 처음 상태만 백업한다.
export function backup(source, name) {
  const target = path.join(BACKUPS, name);
  if (!fs.existsSync(source) || fs.existsSync(target)) return;
  fs.mkdirSync(path.dirname(target), { recursive: true });
  fs.cpSync(source, target, { recursive: true, dereference: true });
  say(`백업: ${target}`);
}

// ---- 비교

// synced는 레포와 이 PC가 마지막으로 같았던 때의 해시다.
export function compare(local, repo, synced) {
  if (!repo) return 'local-only';
  if (!local) return 'repo-only';
  if (local === repo) return 'same';
  if (synced && synced === local) return 'repo-newer';
  if (synced && synced === repo) return 'local-newer';
  return 'conflict';
}

// ---- 질문

// 시험에서는 터미널 없이도 표준 입력으로 답할 수 있게 한다.
const SCRIPTED = process.env.CLAUDE_SETTINGS_SCRIPTED === '1';
let scriptedLines = null;
export const canAsk = () => SCRIPTED || Boolean(process.stdin.isTTY && process.stdout.isTTY);

export function ask(question) {
  if (SCRIPTED) {
    if (!scriptedLines) scriptedLines = fs.readFileSync(0, 'utf8').split(/\r?\n/);
    const answer = (scriptedLines.shift() || '').trim();
    say(`${question}${answer}`);
    return Promise.resolve(answer);
  }
  const terminal = readline.createInterface({ input: process.stdin, output: process.stdout });
  return new Promise((resolve, reject) => {
    let answered = false;
    terminal.on('close', () => { if (!answered) reject(new Stop('취소했습니다.')); });
    terminal.question(question, (answer) => {
      answered = true;
      terminal.close();
      resolve(answer.trim());
    });
  });
}

export const confirm = async (question) => /^y(es)?$/i.test(await ask(`${question} (y/N) `));

// 번호로 켜고 끄는 목록. 취소하면 null을 돌려준다.
export async function pick(title, items, selected) {
  const chosen = new Set(selected);
  for (;;) {
    say(`\n${title}`);
    items.forEach((item, i) => say(`  ${i + 1}. [${chosen.has(item.name) ? 'x' : ' '}] ${item.name}${item.note ? `  ${item.note}` : ''}`));
    const answer = await ask('번호로 켜고 끄기 (예: 1 3), a 전체, n 해제, Enter 저장, q 취소: ');
    if (answer === '') return items.map((item) => item.name).filter((name) => chosen.has(name));
    if (/^q$/i.test(answer)) return null;
    if (/^a$/i.test(answer)) items.forEach((item) => chosen.add(item.name));
    else if (/^n$/i.test(answer)) chosen.clear();
    else {
      const numbers = answer.split(/[\s,]+/).filter(Boolean).map(Number);
      if (numbers.some((n) => !Number.isInteger(n) || n < 1 || n > items.length)) {
        say('목록에 있는 번호를 입력하세요.');
        continue;
      }
      for (const n of numbers) {
        const { name } = items[n - 1];
        if (!chosen.delete(name)) chosen.add(name);
      }
    }
  }
}

// ---- claude

// stdin을 넘기지 않는다. claude가 터미널 모드를 바꾸면 뒤의 질문에서 Enter가 먹지 않을 수 있다.
export function claude(args, { capture = false } = {}) {
  // Windows에서는 셸을 거치므로, 레포에서 읽은 값에 셸 문법이 섞여 있으면 실행하지 않는다.
  if (args.some((arg) => !/^[\w@./-]+$/.test(arg))) throw new Stop(`허용하지 않는 인자입니다: ${args.join(' ')}`);
  const options = { encoding: 'utf8', stdio: ['ignore', capture ? 'pipe' : 'inherit', 'inherit'] };
  // npm으로 설치한 Windows의 claude는 claude.cmd라 셸이 필요하다.
  const result = WINDOWS
    ? spawnSync(`claude ${args.join(' ')}`, { ...options, shell: true })
    : spawnSync('claude', args, options);
  if (result.error) throw result.error;
  if (result.status !== 0) throw new Stop(`명령이 실패했습니다: claude ${args.join(' ')}`);
  return result.stdout || '';
}

export function requireClaude() {
  const result = WINDOWS
    ? spawnSync('where claude', { shell: true, stdio: 'ignore' })
    : spawnSync('claude', ['--version'], { stdio: 'ignore' });
  if (result.error || result.status !== 0) {
    throw new Stop('claude 명령이 없습니다. Claude Code를 먼저 설치하세요: https://code.claude.com/docs');
  }
}

export const marketplaces = () => JSON.parse(claude(['plugin', 'marketplace', 'list', '--json'], { capture: true }));
export const userPlugins = () => JSON.parse(claude(['plugin', 'list', '--json'], { capture: true })).filter((item) => item.scope === 'user');

// ---- 레포에 올리면 안 되는 내용

const TOKENS = [
  /\b(?:sk|pk|rk)[-_](?:[a-z]+[-_])*[A-Za-z0-9_-]{20,}/,
  /\bgh[pousr]_[A-Za-z0-9]{20,}|\bgithub_pat_[A-Za-z0-9_]{20,}|\bglpat-[\w-]{20,}/,
  /\b(?:ntn|secret)_[A-Za-z0-9]{20,}/,
  /\bxox[abeoprs]-[\w-]{10,}/,
  /\bA(?:KIA|SIA)[A-Z0-9]{16}\b/,
  /\bAIza[\w-]{35}/,
  /\beyJ[\w-]{10,}\.eyJ[\w-]{10,}\.[\w-]{10,}/,
  /-----BEGIN [A-Z ]*PRIVATE KEY-----/,
];

// 찾은 값은 화면에도 남기지 않고 종류만 알려 준다.
export function findPrivate(text) {
  const found = [];
  if (TOKENS.some((pattern) => pattern.test(text))) found.push('토큰이나 비밀 키로 보이는 값');
  const user = os.userInfo().username.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
  const home = os.homedir();
  if (text.includes(home) || text.includes(home.replace(/\\/g, '\\\\')) || new RegExp(`(?:/Users/|/home/|\\\\Users\\\\+)${user}(?![\\w-])`, 'i').test(text)) {
    found.push('이 PC의 개인 경로');
  }
  return found;
}

// ---- 실행

export function parseArgs(argv, names, flags) {
  const options = { items: [] };
  for (let i = 0; i < argv.length; i += 1) {
    const arg = argv[i];
    if (names.includes(arg)) options.items.push(arg);
    else if ((arg === '--skills' || arg === '--data') && argv[i + 1]) options[arg.slice(2)] = argv[i += 1];
    else if (flags.includes(arg)) options[arg.slice(2).replace(/-(\w)/g, (_, c) => c.toUpperCase())] = true;
    else throw new Stop(`알 수 없는 인자입니다: ${arg}\n  항목: ${names.join(', ')}\n  옵션: ${[...flags, '--skills <all|none|이름,이름>', '--data <레포 주소>'].join(', ')}`);
  }
  return options;
}

// 한 항목이 멈춰도 나머지는 계속하고, 하나라도 실패하면 실패로 끝낸다.
export async function runItems(items, action) {
  const failed = [];
  for (const [name, item] of items) {
    say(`\n==> ${name}`);
    try {
      await action(item);
    } catch (error) {
      failed.push(name);
      console.error(`[중단] ${error instanceof Stop ? error.message : error.stack}`);
    }
  }
  if (failed.length) {
    console.error(`\n끝나지 않은 항목: ${failed.join(', ')}`);
    process.exitCode = 1;
  }
  return failed;
}

export function run(main) {
  Promise.resolve().then(() => {
    if (Number(process.versions.node.split('.')[0]) < 18) {
      throw new Stop(`Node 18 이상이 필요합니다. 현재: ${process.versions.node}`);
    }
    return main();
  }).catch((error) => {
    console.error(`\n[중단] ${error instanceof Stop ? error.message : error.stack}`);
    process.exitCode = 1;
  });
}
