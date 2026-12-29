// 내 설정과 스킬을 담는 데이터 레포: 연결, 받기, 커밋과 푸시.
import { spawnSync } from 'child_process';
import fs from 'fs';
import os from 'os';
import path from 'path';
import {
  CLAUDE_DIR, Stop, ask, canAsk, confirm, findPrivate, readJson, say, stamp, writeJson,
} from './core.mjs';

const STATE = path.join(CLAUDE_DIR, 'claude-settings.json');
const DEFAULT_NAME = 'claude-settings-data';
const DEFAULT_DIR = process.env.CLAUDE_CONFIG_DIR ? path.join(CLAUDE_DIR, DEFAULT_NAME) : path.join(os.homedir(), `.${DEFAULT_NAME}`);
const CONTENTS = ['settings.json', 'plugins.json', 'hud.json', 'skills.json', 'skills'];

// 이 PC에만 두는 것: 데이터 레포의 위치, 받을 스킬, 레포와 마지막으로 맞춘 스킬(synced)과 HUD 설정(hud)의 해시.
export const readState = () => ({ data: null, receive: null, synced: {}, hud: null, ...readJson(STATE, {}) });
export const updateState = (changes) => writeJson(STATE, { ...readState(), ...changes });

let current = null;
export function shared(...parts) {
  if (!current) throw new Error('데이터 레포를 열기 전에 사용했습니다.');
  return path.join(current, ...parts);
}

export function writeShared(name, value) {
  const found = findPrivate(JSON.stringify(value));
  if (found.length) throw new Stop(`${name}에 저장하지 않았습니다: ${found.join(', ')}`);
  writeJson(shared(name), value, 0o644);
}

// ---- git

function git(args, { cwd = current, quiet = false } = {}) {
  const result = spawnSync('git', ['-c', 'core.quotepath=false', ...args], {
    cwd,
    encoding: 'utf8',
    timeout: 120000,
    stdio: ['ignore', 'pipe', 'pipe'],
    // 물을 수 없는 환경에서 로그인 질문으로 멈춰 있지 않게 한다.
    env: canAsk() ? process.env : { ...process.env, GIT_TERMINAL_PROMPT: '0' },
  });
  if (result.error && result.error.code === 'ENOENT') throw new Stop('git 명령이 없습니다. 먼저 설치하세요: https://git-scm.com');
  const ok = !result.error && result.status === 0;
  if (!ok && !quiet) throw new Stop(`git ${args[0]} 실패: ${reason(result)}`);
  return { ok, out: (result.stdout || '').trimEnd(), reason: ok ? '' : reason(result) };
}

function reason(result) {
  if (result.error) return result.error.code === 'ETIMEDOUT' ? '시간이 초과되었습니다' : result.error.message;
  const lines = (result.stderr || result.stdout || '').trim().split('\n');
  // 주소에 토큰을 넣어 둔 경우 화면에 남지 않게 한다.
  return lines.slice(-3).join('\n  ').replace(/\/\/[^/@\s]+@/g, '//');
}

const isRepo = (dir) => fs.existsSync(path.join(dir, '.git'));
const originOf = (dir) => git(['remote', 'get-url', 'origin'], { cwd: dir, quiet: true }).out.replace(/\/\/[^/@\s]+@/, '//');

// ---- 연결

const GITHUB = /^(?:https:\/\/(?:[^/@]+@)?github\.com\/|git@github\.com:|ssh:\/\/git@github\.com\/)([\w.-]+)\/([\w.-]+?)(?:\.git)?\/?$/;

// 로그인하지 않고도 보이면 공개 레포다.
async function isPublic(url) {
  const match = GITHUB.exec(url);
  if (!match) return false;
  try {
    const response = await fetch(`https://api.github.com/repos/${match[1]}/${match[2]}`, { signal: AbortSignal.timeout(10000) });
    return response.status === 200;
  } catch (error) {
    return false;
  }
}

function prepareTarget(dir) {
  if (fs.existsSync(dir) && fs.readdirSync(dir).length) throw new Stop(`폴더가 비어 있지 않습니다: ${dir}`);
  fs.mkdirSync(path.dirname(dir), { recursive: true });
  return path.join(path.dirname(dir), `.${path.basename(dir)}.${process.pid}.tmp`);
}

function activate(dir) {
  current = dir;
  // 다른 레포로 바뀌면 이전 레포를 기준으로 한 기록은 의미가 없다.
  updateState({ data: { dir }, receive: null, synced: {}, hud: null });
  say(`데이터 레포를 연결했습니다: ${originOf(dir)}\n  위치: ${dir}`);
}

export async function connect(input, dir = DEFAULT_DIR) {
  let url = input;
  if (input && fs.existsSync(input)) url = path.resolve(input);
  else if (/^[\w.-]+\/[\w.-]+$/.test(input)) url = `https://github.com/${input}.git`;
  if (!url || url.startsWith('-')) throw new Stop('레포 주소가 올바르지 않습니다.');
  if (await isPublic(url)) {
    say('\n이 레포는 공개되어 있습니다. 내 설정과 스킬을 누구나 볼 수 있습니다.');
    if (!canAsk() || !(await confirm('그래도 연결할까요?'))) throw new Stop('공개 레포라 연결하지 않았습니다.');
  }
  const temp = prepareTarget(dir);
  try {
    git(['clone', '-q', '--', url, temp], { cwd: path.dirname(dir) });
    // GitHub가 만들어 주는 README나 LICENSE만 있으면 빈 레포로 본다.
    const files = fs.readdirSync(temp).filter((name) => !/^(\.git.*|readme.*|licen[sc]e.*)$/i.test(name));
    if (files.length && !files.some((name) => CONTENTS.includes(name))) {
      throw new Stop('이 도구의 데이터 레포가 아닌 것 같아 연결하지 않았습니다. 빈 레포나 기존 데이터 레포를 연결하세요.');
    }
    fs.rmSync(dir, { recursive: true, force: true });
    fs.renameSync(temp, dir);
  } finally {
    fs.rmSync(temp, { recursive: true, force: true });
  }
  activate(dir);
}

function gh(args) {
  const result = spawnSync('gh', args, { encoding: 'utf8', stdio: ['ignore', 'pipe', 'pipe'] });
  return { ok: !result.error && result.status === 0, reason: result.error ? result.error.message : reason(result) };
}

async function create(dir = DEFAULT_DIR) {
  if (!gh(['auth', 'status']).ok) {
    throw new Stop(`GitHub CLI에 로그인되어 있지 않아 레포를 만들 수 없습니다.
  gh를 설치하고 'gh auth login'을 실행하거나, GitHub에서 빈 비공개 레포를 직접 만든 뒤 '기존 레포 연결'을 고르세요.`);
  }
  const name = await ask(`새 비공개 레포의 이름 (Enter ${DEFAULT_NAME}): `) || DEFAULT_NAME;
  if (!/^\w[\w.-]*$/.test(name)) throw new Stop('레포 이름에는 영문, 숫자, -, _, . 만 쓸 수 있습니다.');
  const temp = prepareTarget(dir);
  const made = gh(['repo', 'create', name, '--private', '--description', 'claude-settings 데이터']);
  if (!made.ok) throw new Stop(`레포를 만들지 못했습니다: ${made.reason}\n  이미 있는 레포라면 '기존 레포 연결'을 고르세요.`);
  try {
    const cloned = gh(['repo', 'clone', name, temp]);
    if (!cloned.ok) throw new Stop(`레포는 만들었지만 받지 못했습니다: ${cloned.reason}\n  다시 실행해 '기존 레포 연결'을 고르세요.`);
    fs.rmSync(dir, { recursive: true, force: true });
    fs.renameSync(temp, dir);
  } finally {
    fs.rmSync(temp, { recursive: true, force: true });
  }
  activate(dir);
}

async function chooseRepo() {
  say('\n설정과 스킬을 저장할 데이터 레포를 연결합니다.\n  1. 새 비공개 레포 만들기 (GitHub CLI 필요)\n  2. 기존 레포 연결');
  const answer = await ask('번호를 고르세요 (Enter 취소): ');
  if (answer === '1') return create();
  if (answer === '2') return connect(await ask('레포 주소 (예: 내이름/claude-settings-data): '));
  throw new Stop('데이터 레포를 연결하지 않았습니다.');
}

// 설정 변경 > 데이터 레포
export async function changeRepo() {
  say(`\n지금 연결된 레포: ${originOf(current)}\n  위치: ${current}`);
  if (!(await confirm('다른 레포로 바꿀까요?'))) return;
  if (git(['status', '--porcelain']).out || unpushed()) {
    throw new Stop('아직 푸시하지 않은 변경이 있습니다. 먼저 빠른 백업을 하세요.');
  }
  const before = current;
  const old = `${before}.old-${stamp}`;
  fs.renameSync(before, old);
  try {
    await chooseRepo();
    say(`이전 레포는 여기에 옮겨 두었습니다: ${old}`);
  } catch (error) {
    if (!fs.existsSync(before)) fs.renameSync(old, before);
    current = before;
    throw error;
  }
}

// ---- 받기

const hasHead = () => git(['rev-parse', '-q', '--verify', 'HEAD'], { quiet: true }).ok;
const upstream = () => git(['rev-parse', '-q', '--verify', '@{u}'], { quiet: true }).ok;

function unpushed() {
  if (!hasHead()) return 0;
  return Number(git(upstream() ? ['rev-list', '--count', '@{u}..HEAD'] : ['rev-list', '--count', 'HEAD']).out);
}

function pull() {
  const fetched = git(['fetch', '-q', 'origin'], { quiet: true });
  if (!fetched.ok) {
    say(`데이터 레포를 새로 받지 못해, 마지막으로 받은 내용으로 진행합니다.\n  ${fetched.reason}`);
    return;
  }
  // 빈 레포를 연결한 뒤 다른 PC가 먼저 올렸다면 @{u}는 이름만 있고 아직 HEAD가 없다.
  if (!upstream()) return;
  const behind = hasHead() ? Number(git(['rev-list', '--count', 'HEAD..@{u}']).out) : 1;
  if (!behind) return;
  if (unpushed()) {
    throw new Stop(`이 PC와 GitHub의 데이터 레포가 서로 다르게 바뀌어 멈췄습니다. 직접 합친 뒤 다시 실행하세요.\n  cd "${current}"\n  git pull --rebase`);
  }
  const merged = git(['merge', '-q', '--ff-only', '@{u}'], { quiet: true });
  if (!merged.ok) throw new Stop(`커밋하지 않은 변경과 겹쳐 새 내용을 받지 못했습니다. 확인한 뒤 다시 실행하세요.\n  ${current}\n  ${merged.reason}`);
  say('데이터 레포에서 새 내용을 받았습니다.');
}

// 모든 명령이 시작할 때 부른다. address는 --data로 받은 주소다.
export async function openData(address) {
  const { data } = readState();
  if (data && isRepo(data.dir)) {
    current = data.dir;
    if (address) throw new Stop(`이미 연결되어 있습니다: ${originOf(current)}\n  save의 '설정 변경 > 데이터 레포'에서 바꿀 수 있습니다.`);
  } else if (address) {
    await connect(address);
  } else if (isRepo(DEFAULT_DIR)) {
    activate(DEFAULT_DIR);
  } else if (canAsk()) {
    await chooseRepo();
  } else {
    throw new Stop('연결된 데이터 레포가 없습니다. 터미널에서 직접 실행하거나 --data <레포 주소>를 붙이세요.');
  }
  pull();
}

// ---- 올리기

// 스킬의 해시가 OS마다 달라지지 않도록 줄바꿈을 바꾸지 않는다.
const ATTRIBUTES = '* text=auto eol=lf\nskills/** -text\n';

// 커밋하기 전의 바뀐 파일을 Git 기호 대신 말로 보여 준다.
export function changes() {
  const entries = git(['status', '--porcelain', '-z', '-uall', '--no-renames', '--', '.']).out.split('\0').filter(Boolean);
  return entries.map((entry) => {
    const code = entry.slice(0, 2);
    const kind = code.includes('D') ? '삭제' : /[?A]/.test(code) ? '새 파일' : '수정';
    return `  ${kind}  ${entry.slice(3)}`;
  }).join('\n');
}

export function prepare() {
  if (!fs.existsSync(shared('.gitattributes'))) fs.writeFileSync(shared('.gitattributes'), ATTRIBUTES);
}

export function publish() {
  const names = [...CONTENTS, '.gitattributes'].filter((name) => fs.existsSync(shared(name)) || git(['ls-files', '--', name]).out);
  git(['add', '-A', '--', ...names]);
  const changed = git(['diff', '--cached', '--name-only']).out.split('\n').filter(Boolean);
  if (changed.length) {
    const topics = [...new Set(changed.filter((name) => !name.startsWith('.')).map((name) => name.split('/')[0].replace(/\.json$/, '')))];
    const committed = git(['commit', '-q', '-m', `backup: ${topics.join(', ') || 'setup'}`], { quiet: true });
    if (!committed.ok) throw new Stop(`커밋하지 못했습니다: ${committed.reason}\n  위치: ${current}`);
  }
  if (!unpushed()) return say('올릴 것이 없습니다.');
  const pushed = git(['push', '-q', '-u', 'origin', 'HEAD'], { quiet: true });
  if (!pushed.ok) {
    throw new Stop(`푸시하지 못했습니다. 커밋은 이 PC에 남아 있고, 다음 백업에서 다시 올립니다.\n  ${pushed.reason}\n  로그인 문제라면 'gh auth setup-git'을 실행해 보세요.`);
  }
  say(`데이터 레포에 올렸습니다: ${originOf(current)}`);
}
