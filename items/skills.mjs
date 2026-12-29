// 전역 스킬을 공유한다. 스킬에는 정해진 버전 항목이 없어 파일 내용의 해시로 비교한다.
//   레포의 shared/skills.json: 백업할 스킬 선택과 스킬별 해시, 저장 날짜
//   이 PC의 claude-settings.json: 받을 스킬 선택과, 레포와 마지막으로 맞춘 해시
import crypto from 'crypto';
import fs from 'fs';
import os from 'os';
import path from 'path';
import {
  CLAUDE_DIR, SHARED, Stop, ask, backup, canAsk, confirm, findPrivate, pick, readJson, say, writeJson, writeShared,
} from '../core.mjs';

const LOCAL = path.join(CLAUDE_DIR, 'skills');
const REPO = path.join(SHARED, 'skills');
const MANIFEST = path.join(SHARED, 'skills.json');
const STATE = path.join(CLAUDE_DIR, 'claude-settings.json');
const JUNK = new Set(['.DS_Store', 'Thumbs.db', '.git', 'node_modules', '__pycache__']);
// synced는 claude.ai가 관리한다.
const NAME = /^(?!synced$)[\w-][\w.-]*$/;

const readManifest = () => ({ selected: null, skills: {}, ...readJson(MANIFEST, {}) });
const readState = () => ({ receive: null, synced: {}, ...readJson(STATE, {}) });

function listFiles(dir, prefix = '') {
  const files = [];
  for (const entry of fs.readdirSync(path.join(dir, prefix), { withFileTypes: true })) {
    if (JUNK.has(entry.name)) continue;
    const name = prefix ? `${prefix}/${entry.name}` : entry.name;
    // 링크를 따라가면 스킬 밖의 파일이 공개 레포에 올라갈 수 있다.
    if (entry.isSymbolicLink()) throw new Stop(`스킬 안에 심볼릭 링크가 있습니다: ${name}`);
    if (entry.isDirectory()) files.push(...listFiles(dir, name));
    else if (entry.isFile()) files.push(name);
  }
  return files.sort();
}

function fingerprint(dir) {
  const files = new Map(listFiles(dir).map((name) => [
    name.normalize('NFC'),
    crypto.createHash('sha256').update(fs.readFileSync(path.join(dir, name))).digest('hex'),
  ]));
  const hash = crypto.createHash('sha256');
  for (const name of [...files.keys()].sort()) hash.update(`${name}\0${files.get(name)}\n`);
  return { hash: hash.digest('hex'), files };
}

function scan(root) {
  if (!fs.existsSync(root)) return [];
  return fs.readdirSync(root).filter((name) => NAME.test(name) && fs.existsSync(path.join(root, name, 'SKILL.md'))).sort();
}

const hashOf = (root, name) => (fs.existsSync(path.join(root, name, 'SKILL.md')) ? fingerprint(path.join(root, name)).hash : null);

// SKILL.md의 version(또는 metadata.version). 비교에는 쓰지 않고 보여 주기만 한다.
function versionOf(dir) {
  const text = fs.readFileSync(path.join(dir, 'SKILL.md'), 'utf8').replace(/\r/g, '');
  const header = /^\uFEFF?---\n([\s\S]*?)\n---/.exec(text);
  const version = header && /^\s*version:\s*["']?([^\s"'#]+)/m.exec(header[1]);
  return version ? version[1] : undefined;
}

// `npx skills`로 설치한 스킬은 출처가 여기에 남는다.
function sourceOf(name) {
  try {
    return (readJson(path.join(os.homedir(), '.agents', '.skill-lock.json'), {}).skills || {})[name].source;
  } catch (error) {
    return undefined;
  }
}

const describe = (parts) => {
  const text = parts.filter(Boolean).join(', ');
  return text && `(${text})`;
};
const short = (hash) => hash.slice(0, 8);

function copyTo(source, target) {
  fs.rmSync(target, { recursive: true, force: true });
  for (const name of listFiles(source)) {
    fs.mkdirSync(path.dirname(path.join(target, name)), { recursive: true });
    fs.copyFileSync(path.join(source, name), path.join(target, name));
  }
}

// 새 내용을 옆에 다 만든 뒤 바꾼다. 링크로 연결된 스킬은 링크를 두고 원본 폴더를 바꾼다.
function replaceLocal(name) {
  const link = path.join(LOCAL, name);
  const exists = fs.existsSync(link);
  const target = exists ? fs.realpathSync(link) : link;
  if (exists) backup(target, path.join('skills', name));
  fs.mkdirSync(path.dirname(target), { recursive: true });
  // 점으로 시작해 스킬로 읽히지 않는다.
  const temp = path.join(path.dirname(target), `.${name}.${process.pid}.tmp`);
  try {
    copyTo(path.join(REPO, name), temp);
    fs.rmSync(target, { recursive: true, force: true });
    fs.renameSync(temp, target);
  } finally {
    fs.rmSync(temp, { recursive: true, force: true });
  }
}

// synced는 레포와 이 PC가 마지막으로 같았던 때의 해시다.
function compare(local, repo, synced) {
  if (!repo) return 'local-only';
  if (!local) return 'repo-only';
  if (local === repo) return 'same';
  if (synced && synced === local) return 'repo-newer';
  if (synced && synced === repo) return 'local-newer';
  return 'conflict';
}

function chosen(option, stored, all) {
  if (option === undefined) return stored;
  if (option === 'all') return all;
  if (option === 'none') return [];
  const names = option.split(',').map((name) => name.trim()).filter(Boolean);
  const unknown = names.filter((name) => !all.includes(name));
  if (unknown.length) throw new Stop(`없는 스킬입니다: ${unknown.join(', ')}\n  가능: ${all.join(', ') || '없음'}`);
  return names;
}

function showChanges(name) {
  const local = fingerprint(path.join(LOCAL, name)).files;
  const repo = fingerprint(path.join(REPO, name)).files;
  for (const file of [...new Set([...local.keys(), ...repo.keys()])].sort()) {
    if (local.get(file) === repo.get(file)) continue;
    say(`      ${file}: ${!local.has(file) ? '레포에만 있음' : !repo.has(file) ? '로컬에만 있음' : '내용이 다름'}`);
  }
}

const repoItems = (manifest) => scan(REPO).map((name) => {
  const { savedAt, version, source } = manifest.skills[name] || {};
  return { name, note: describe([version && `v${version}`, savedAt && `저장 ${savedAt.slice(0, 10)}`, source && `출처 ${source}`]) };
});

// ---- 설정 변경

export async function chooseShared() {
  const manifest = readManifest();
  const local = scan(LOCAL);
  const items = [...new Set([...local, ...scan(REPO)])].sort().map((name) => {
    const here = local.includes(name);
    const version = here && versionOf(path.join(LOCAL, name));
    const source = sourceOf(name) || (manifest.skills[name] || {}).source;
    return { name, note: describe([version && `v${version}`, source && `출처 ${source}`, !here && '이 PC에 없음']) };
  });
  if (!items.length) return say('공유할 수 있는 전역 스킬이 없습니다.');
  say('\n이 레포는 공개될 수 있습니다. 남이 만든 스킬은 라이선스가 재배포를 허용하는지 확인하고 고르세요.');
  const selected = await pick('공유할 스킬', items, manifest.selected || []);
  if (!selected) return say('바꾸지 않았습니다.');

  const dropped = scan(REPO).filter((name) => !selected.includes(name));
  if (dropped.length && await confirm(`선택하지 않은 스킬을 레포에서도 지울까요? ${dropped.join(', ')}`)) {
    for (const name of dropped) {
      fs.rmSync(path.join(REPO, name), { recursive: true, force: true });
      delete manifest.skills[name];
    }
  }
  writeShared(MANIFEST, { ...manifest, selected });
  say(`공유할 스킬: ${selected.join(', ') || '없음'}\n빠른 백업을 하면 레포에 저장됩니다.`);
}

export async function chooseReceived() {
  const items = repoItems(readManifest());
  if (!items.length) return say('레포에 받을 스킬이 없습니다.');
  const state = readState();
  const receive = await pick('이 PC가 받을 스킬', items, state.receive || []);
  if (!receive) return say('바꾸지 않았습니다.');
  writeJson(STATE, { ...state, receive });
  say(`받을 스킬: ${receive.join(', ') || '없음'}\ninstall을 실행하면 적용됩니다.`);
}

// ---- 백업

export function save(options) {
  const manifest = readManifest();
  const state = readState();
  const local = scan(LOCAL);
  const selected = chosen(options.skills, manifest.selected, local);
  if (!selected) {
    if (local.length) say(`공유할 스킬을 고른 적이 없어 스킬은 백업하지 않았습니다.\n  save의 '설정 변경 > 공유할 스킬'에서 고를 수 있습니다: ${local.join(', ')}`);
    return;
  }

  const blocked = [];
  for (const name of selected) {
    const dir = path.join(LOCAL, name);
    if (!local.includes(name)) {
      say(`  ${name}: 이 PC에 없어 레포의 것을 그대로 둡니다.`);
      continue;
    }
    try {
      const { hash } = fingerprint(dir);
      const status = compare(hash, hashOf(REPO, name), state.synced[name]);
      if (status === 'same') {
        say(`  ${name}: 바뀌지 않음`);
      } else if (status === 'repo-newer') {
        say(`  ${name}: 레포가 최신이라 덮어쓰지 않았습니다. install로 받으세요.`);
        continue;
      } else if (status === 'conflict') {
        blocked.push(`${name}: 레포와 이 PC의 내용이 서로 달라 저장하지 않았습니다. install에서 어느 쪽을 쓸지 고르세요.`);
        continue;
      } else {
        const found = new Set();
        for (const file of listFiles(dir)) {
          for (const kind of findPrivate(fs.readFileSync(path.join(dir, file), 'latin1'))) found.add(`${file}에 ${kind}`);
          for (const kind of findPrivate(fs.readFileSync(path.join(dir, file), 'utf8'))) found.add(`${file}에 ${kind}`);
        }
        if (found.size) {
          blocked.push(`${name}: 저장하지 않았습니다. ${[...found].join(', ')}`);
          continue;
        }
        copyTo(dir, path.join(REPO, name));
        const version = versionOf(dir);
        const source = sourceOf(name);
        manifest.skills[name] = { hash, savedAt: new Date().toISOString(), ...(version && { version }), ...(source && { source }) };
        say(`  ${name}: ${status === 'local-only' ? '추가' : '업데이트'} (${short(hash)})`);
      }
      state.synced[name] = hash;
    } catch (error) {
      if (!(error instanceof Stop)) throw error;
      blocked.push(`${name}: 저장하지 않았습니다. ${error.message}`);
    }
  }
  writeShared(MANIFEST, manifest);
  if (selected.length) writeJson(STATE, state);
  const fresh = local.filter((name) => !selected.includes(name) && !manifest.skills[name]);
  if (fresh.length) say(`  공유하지 않는 스킬: ${fresh.join(', ')}`);
  if (blocked.length) throw new Stop(blocked.join('\n  '));
}

// ---- 받기

export async function install(options) {
  const { dryRun } = options;
  const manifest = readManifest();
  const available = scan(REPO);
  if (!available.length) return say('레포에 공유된 스킬이 없습니다.');
  let state = readState();
  if (options.skills === undefined && !state.receive && canAsk() && !dryRun) {
    await chooseReceived();
    state = readState();
  }
  const receive = chosen(options.skills, state.receive, available);
  if (!receive) return say(`받을 스킬을 고른 적이 없어 건너뜁니다. 터미널에서 install을 실행하거나 --skills로 정하세요: ${available.join(', ')}`);

  const undecided = [];
  for (const name of receive.filter((item) => available.includes(item))) {
    const repo = hashOf(REPO, name);
    const local = hashOf(LOCAL, name);
    if (!local && fs.existsSync(path.join(LOCAL, name))) {
      undecided.push(`${name}: 같은 이름의 폴더가 있지만 스킬이 아니어서 그대로 뒀습니다.`);
      continue;
    }
    const version = versionOf(path.join(REPO, name));
    const saved = (manifest.skills[name] || {}).savedAt;
    const detail = describe([version && `v${version}`, saved && `저장 ${saved.slice(0, 10)}`, short(repo)]);
    const status = compare(local, repo, state.synced[name]);
    let write = false;
    if (status === 'same') {
      say(`  ${name}: 같음`);
    } else if (status === 'local-newer') {
      say(`  ${name}: 로컬이 최신이라 그대로 둡니다. save로 백업할 수 있습니다.`);
      continue;
    } else if (status === 'repo-only' || status === 'repo-newer') {
      say(`  ${name}: ${status === 'repo-only' ? '새로 설치' : '업데이트'} ${detail}`);
      write = true;
    } else {
      say(`  ${name}: 충돌. 이 PC와 레포의 내용이 서로 다릅니다 ${detail}`);
      showChanges(name);
      if (dryRun) continue;
      if (!canAsk()) {
        undecided.push(`${name}: 충돌을 물을 수 없어 로컬을 그대로 뒀습니다. 터미널에서 직접 실행하세요.`);
        continue;
      }
      write = /^r$/i.test(await ask('    로컬 유지는 Enter, 레포 것으로 교체는 r: '));
      say(write ? '    레포 것으로 교체합니다.' : '    로컬을 유지합니다. 다음 save에서 레포에 저장됩니다.');
    }
    if (dryRun) continue;
    if (write) replaceLocal(name);
    // 로컬을 유지하기로 했다면 레포의 것을 확인한 셈이므로, 이후에는 로컬이 최신으로 보인다.
    state.synced[name] = repo;
    writeJson(STATE, state);
  }
  const skipped = available.filter((name) => !receive.includes(name));
  if (skipped.length) say(`  받지 않는 스킬: ${skipped.join(', ')}`);
  if (undecided.length) throw new Stop(undecided.join('\n  '));
}
