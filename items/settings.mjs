// settings.json과 .claude.json 가운데 아래 목록의 키만 공유한다. 나머지는 읽거나 쓰지 않는다.
import os from 'os';
import path from 'path';
import { CLAUDE_DIR, SETTINGS, backup, readJson, same, say, show, writeJson } from '../core.mjs';
import { shared as sharedPath, writeShared } from '../data.mjs';

const NAME = 'settings.json';
// copyOnSelect만 여기에 있다. 로그인 정보도 있는 파일이라 내용을 출력하거나 백업하지 않는다.
const GLOBAL = process.env.CLAUDE_CONFIG_DIR ? path.join(CLAUDE_DIR, '.claude.json') : path.join(os.homedir(), '.claude.json');

const FILES = [
  {
    section: 'settings.json',
    file: SETTINGS,
    keys: ['language', 'attribution', 'cleanupPeriodDays', 'autoCompactEnabled', 'autoCompactWindow', 'idleCompaction', 'tui', 'autoUpdatesChannel'],
    // modelSettings.<모델> 아래에서는 이 키만 공유한다. 추론 강도 등은 제외한다.
    modelKeys: ['autoCompactWindow'],
  },
  { section: '.claude.json', file: GLOBAL, keys: ['copyOnSelect'], modelKeys: [] },
];

// 공유하는 값만 [경로, 값]으로 뽑는다. 레포의 값에도 똑같이 적용해, 목록에 없는 키는 받지 않는다.
function entries(source, { keys, modelKeys }) {
  const found = keys.filter((key) => source[key] !== undefined).map((key) => [[key], source[key]]);
  for (const [model, values] of Object.entries(source.modelSettings || {})) {
    for (const key of modelKeys) {
      if (values && values[key] !== undefined && model !== '__proto__') found.push([['modelSettings', model, key], values[key]]);
    }
  }
  return found;
}

const get = (object, keys) => keys.reduce((value, key) => (value === undefined || value === null ? undefined : value[key]), object);

function set(object, keys, value) {
  let target = object;
  for (const key of keys.slice(0, -1)) {
    if (!target[key] || typeof target[key] !== 'object') target[key] = {};
    target = target[key];
  }
  target[keys[keys.length - 1]] = value;
}

// from의 공유 값을 to에 넣고, 바뀐 것을 알려 준다.
function merge(from, to, spec) {
  let changed = 0;
  for (const [keys, value] of entries(from, spec)) {
    const before = get(to, keys);
    if (same(before, value)) continue;
    say(`  ${keys.join('.')}: ${show(before)} → ${show(value)}`);
    set(to, keys, value);
    changed += 1;
  }
  return changed;
}

export function install({ dryRun }) {
  const shared = readJson(sharedPath(NAME), {});
  let total = 0;
  for (const spec of FILES) {
    const local = readJson(spec.file, {});
    const changed = merge(shared[spec.section] || {}, local, spec);
    total += changed;
    if (!changed || dryRun) continue;
    if (spec.file === SETTINGS) backup(SETTINGS, 'settings.json');
    writeJson(spec.file, local);
  }
  say(total ? `${total}개 ${dryRun ? '바뀔 예정' : '변경'}` : '이미 레포와 같습니다.');
}

// 이 PC에 없는 키는 레포에 그대로 둔다.
export function save() {
  const shared = readJson(sharedPath(NAME), {});
  let total = 0;
  for (const spec of FILES) {
    if (!shared[spec.section]) shared[spec.section] = {};
    total += merge(readJson(spec.file, {}), shared[spec.section], spec);
  }
  if (total) writeShared(NAME, shared);
  else say('바뀐 설정이 없습니다.');
}
