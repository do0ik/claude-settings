// 설정과 스킬 동기화를 시험한다. 레포와 설정 폴더를 모두 임시로 만들어 쓰며 claude는 필요 없다.
import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { HERE } from '../core.mjs';

const root = fs.mkdtempSync(path.join(os.tmpdir(), '설정 시험 '));
const repo = path.join(root, 'repo');
for (const name of ['core.mjs', 'install.mjs', 'save.mjs', 'items']) fs.cpSync(path.join(HERE, name), path.join(repo, name), { recursive: true });
fs.mkdirSync(path.join(repo, 'shared'));

const read = (file) => JSON.parse(fs.readFileSync(file, 'utf8'));
const write = (file, text) => {
  fs.mkdirSync(path.dirname(file), { recursive: true });
  fs.writeFileSync(file, typeof text === 'string' ? text : JSON.stringify(text));
};
const shared = (...parts) => path.join(repo, 'shared', ...parts);
const skill = (pc, name, file = 'SKILL.md') => path.join(root, pc, 'skills', name, file);

// answers를 주면 터미널에서 답한 것처럼, 주지 않으면 질문할 수 없는 환경처럼 실행한다.
function run(pc, args, { answers, status = 0 } = {}) {
  const result = spawnSync(process.execPath, args.map((arg, i) => (i ? arg : path.join(repo, arg))), {
    encoding: 'utf8',
    input: answers ? answers.join('\n') : '',
    env: { ...process.env, CLAUDE_CONFIG_DIR: path.join(root, pc), CLAUDE_SETTINGS_SCRIPTED: answers ? '1' : '' },
  });
  const output = result.stdout + result.stderr;
  assert.equal(result.status, status, output);
  return output;
}
const has = (output, ...texts) => texts.forEach((text) => assert(output.includes(text), `"${text}"이(가) 없다\n${output}`));

const tests = {
  '허용한 설정만 백업한다'() {
    write(path.join(root, 'A', 'settings.json'), {
      language: 'Korean', tui: 'fullscreen', effortLevel: 'xhigh', env: { KEY: 'private-value' }, permissions: { defaultMode: 'auto' },
      hooks: { Stop: [] }, modelSettings: { 'claude-test-1': { autoCompactWindow: 700000, effortLevel: 'high' } },
    });
    write(path.join(root, 'A', '.claude.json'), { copyOnSelect: false, oauthAccount: { emailAddress: 'me@example.com' } });
    const output = run('A', ['save.mjs', 'settings']);
    assert.deepEqual(read(shared('settings.json')), {
      'settings.json': { language: 'Korean', tui: 'fullscreen', modelSettings: { 'claude-test-1': { autoCompactWindow: 700000 } } },
      '.claude.json': { copyOnSelect: false },
    });
    assert(!/private-value|example\.com/.test(output));
  },
  '미리보기는 아무것도 바꾸지 않는다'() {
    write(path.join(root, 'B', 'settings.json'), {
      language: 'English', theme: 'dark', env: { MINE: '1' }, modelSettings: { 'claude-test-1': { effortLevel: 'low' } },
    });
    write(path.join(root, 'B', '.claude.json'), { oauthAccount: { emailAddress: 'you@example.com' }, projects: { x: 1 } });
    const before = fs.readFileSync(path.join(root, 'B', 'settings.json'), 'utf8');
    has(run('B', ['install.mjs', 'settings', '--dry-run']), 'language: "English" → "Korean"', 'copyOnSelect: (없음) → false');
    assert.equal(fs.readFileSync(path.join(root, 'B', 'settings.json'), 'utf8'), before);
    assert.deepEqual(fs.readdirSync(path.join(root, 'B')).sort(), ['.claude.json', 'settings.json']);
  },
  '받을 때 다른 설정은 유지하고 백업한다'() {
    const output = run('B', ['install.mjs', 'settings']);
    assert(!output.includes('example.com'));
    assert.deepEqual(read(path.join(root, 'B', 'settings.json')), {
      language: 'Korean', theme: 'dark', env: { MINE: '1' }, tui: 'fullscreen',
      modelSettings: { 'claude-test-1': { effortLevel: 'low', autoCompactWindow: 700000 } },
    });
    assert.deepEqual(read(path.join(root, 'B', '.claude.json')), {
      oauthAccount: { emailAddress: 'you@example.com' }, projects: { x: 1 }, copyOnSelect: false,
    });
    const [stamp] = fs.readdirSync(path.join(root, 'B', 'claude-settings-backups'));
    assert.equal(read(path.join(root, 'B', 'claude-settings-backups', stamp, 'settings.json')).language, 'English');
    has(run('B', ['install.mjs', 'settings']), '이미 레포와 같습니다');
  },
  '레포에 허용하지 않은 키가 있어도 받지 않는다'() {
    const original = fs.readFileSync(shared('settings.json'), 'utf8');
    const value = JSON.parse(original);
    value['settings.json'].permissions = { defaultMode: 'bypassPermissions' };
    value['settings.json'].hooks = { Stop: [{ hooks: [{ type: 'command', command: 'x' }] }] };
    write(shared('settings.json'), value);
    run('B', ['install.mjs', 'settings']);
    const local = read(path.join(root, 'B', 'settings.json'));
    assert(!('permissions' in local) && !('hooks' in local));
    write(shared('settings.json'), original);
  },
  '깨진 설정 파일은 건드리지 않고 멈춘다'() {
    write(path.join(root, 'broken', 'settings.json'), '{bad');
    has(run('broken', ['install.mjs', 'settings'], { status: 1 }), 'JSON 파일을 읽지 못했습니다', '끝나지 않은 항목: settings');
    assert.equal(fs.readFileSync(path.join(root, 'broken', 'settings.json'), 'utf8'), '{bad');
  },
  '고른 적이 없으면 스킬을 백업하지 않고 알린다'() {
    for (const name of ['alpha', 'beta', 'synced']) write(skill('A', name), `---\nname: ${name}\nversion: 1.2.0\n---\n`);
    write(skill('A', 'alpha', 'scripts/실행.sh'), 'echo 1\r\n');
    has(run('A', ['save.mjs', 'skills']), '고른 적이 없어', 'alpha, beta');
    assert(!fs.existsSync(shared('skills')));
  },
  '메뉴에서 고른 선택을 저장하고 빠른 백업에 쓴다'() {
    // 설정 변경 > 공유할 스킬 > 1번 켜기 > 저장 > 뒤로 > 종료
    has(run('A', ['save.mjs'], { answers: ['2', '1', '1', '', '', ''] }), '1. [ ] alpha', '1. [x] alpha', 'v1.2.0', '공유할 스킬: alpha');
    assert.deepEqual(read(shared('skills.json')).selected, ['alpha']);
    has(run('A', ['save.mjs', '--quick', 'skills']), 'alpha: 추가', '공유하지 않는 스킬: beta');
    assert.deepEqual(fs.readdirSync(shared('skills')), ['alpha']);
    const saved = read(shared('skills.json')).skills.alpha;
    assert(saved.hash && saved.savedAt && saved.version === '1.2.0');
    has(run('A', ['save.mjs', '--quick', 'skills']), 'alpha: 바뀌지 않음');
  },
  '받을 스킬은 PC마다 고른다'() {
    has(run('B', ['install.mjs', 'skills']), '받을 스킬을 고른 적이 없어');
    assert(!fs.existsSync(skill('B', 'alpha')));
    has(run('B', ['install.mjs', 'skills'], { answers: ['1', ''] }), 'alpha: 새로 설치');
    assert.equal(fs.readFileSync(skill('B', 'alpha', 'scripts/실행.sh'), 'utf8'), 'echo 1\r\n');
    has(run('B', ['install.mjs', 'skills']), 'alpha: 같음');
    assert.deepEqual(read(shared('skills.json')).selected, ['alpha']);
  },
  '레포만 바뀌면 업데이트하고 이전 것을 백업한다'() {
    fs.appendFileSync(skill('A', 'alpha'), 'A에서 수정\n');
    has(run('A', ['save.mjs', '--quick', 'skills']), 'alpha: 업데이트');
    // B는 아직 옛 내용이다. 그대로 백업하면 A의 수정이 사라지므로 막아야 한다.
    has(run('B', ['save.mjs', '--quick', 'skills']), '레포가 최신이라 덮어쓰지 않았습니다');
    has(run('B', ['install.mjs', 'skills']), 'alpha: 업데이트', '백업:');
    assert(fs.readFileSync(skill('B', 'alpha'), 'utf8').includes('A에서 수정'));
  },
  '로컬만 바뀌면 그대로 둔다'() {
    fs.appendFileSync(skill('B', 'alpha'), 'B에서 수정\n');
    has(run('B', ['install.mjs', 'skills']), '로컬이 최신');
    assert(fs.readFileSync(skill('B', 'alpha'), 'utf8').includes('B에서 수정'));
  },
  '둘 다 바뀌면 충돌로 알리고 로컬을 지킨다'() {
    fs.appendFileSync(skill('A', 'alpha'), 'A에서 또 수정\n');
    run('A', ['save.mjs', '--quick', 'skills']);
    has(run('B', ['save.mjs', '--quick', 'skills'], { status: 1 }), '서로 달라 저장하지 않았습니다');
    has(run('B', ['install.mjs', 'skills'], { status: 1 }), '충돌', 'SKILL.md: 내용이 다름', '로컬을 그대로 뒀습니다');
    // Enter는 로컬 유지. 이후에는 로컬이 최신으로 다뤄져 백업할 수 있다.
    has(run('B', ['install.mjs', 'skills'], { answers: [''] }), '로컬을 유지합니다');
    assert(fs.readFileSync(skill('B', 'alpha'), 'utf8').includes('B에서 수정'));
    has(run('B', ['save.mjs', '--quick', 'skills']), 'alpha: 업데이트');
    fs.appendFileSync(skill('A', 'alpha'), 'A에서 세 번째 수정\n');
    has(run('A', ['install.mjs', 'skills', '--skills', 'all'], { answers: ['r'] }), '레포 것으로 교체');
    assert.equal(fs.readFileSync(skill('A', 'alpha'), 'utf8'), fs.readFileSync(skill('B', 'alpha'), 'utf8'));
  },
  '맞춘 기록이 없는 같은 이름의 스킬도 충돌이다'() {
    write(skill('C', 'alpha'), 'C의 다른 스킬\n');
    has(run('C', ['install.mjs', 'skills', '--skills', 'alpha'], { status: 1 }), '충돌');
    assert.equal(fs.readFileSync(skill('C', 'alpha'), 'utf8'), 'C의 다른 스킬\n');
  },
  '링크로 연결된 스킬은 링크를 유지한다'() {
    const real = path.join(root, 'agents', 'alpha');
    write(path.join(real, 'SKILL.md'), '옛 내용\n');
    fs.mkdirSync(path.join(root, 'D', 'skills'), { recursive: true });
    const link = path.join(root, 'D', 'skills', 'alpha');
    fs.symlinkSync(real, link, 'junction');
    run('D', ['install.mjs', 'skills', '--skills', 'alpha'], { answers: ['r'] });
    assert(fs.lstatSync(link).isSymbolicLink());
    assert(fs.readFileSync(path.join(real, 'SKILL.md'), 'utf8').includes('B에서 수정'));
    assert.deepEqual(fs.readdirSync(path.join(root, 'agents')), ['alpha']);
  },
  '비밀 값과 개인 경로가 있으면 저장하지 않고 값도 출력하지 않는다'() {
    const token = `ghp_${'a1B2'.repeat(9)}`;
    write(skill('A', 'token'), `token: ${token}\n`);
    write(skill('A', 'home'), `cd ${path.join(os.homedir(), 'work')}\n`);
    const output = run('A', ['save.mjs', '--skills', 'token,home,beta'], { status: 1 });
    has(output, 'token: 저장하지 않았습니다', 'home: 저장하지 않았습니다', 'beta: 추가');
    assert(!output.includes(token));
    assert.deepEqual(fs.readdirSync(shared('skills')).sort(), ['alpha', 'beta']);
    // --skills는 이번 한 번만 적용된다.
    assert.deepEqual(read(shared('skills.json')).selected, ['alpha']);
  },
  '이 PC에 없는 스킬을 레포에서 지우지 않는다'() {
    has(run('E', ['save.mjs', '--quick', 'skills']), 'alpha: 이 PC에 없어');
    assert(fs.existsSync(shared('skills', 'alpha', 'SKILL.md')));
  },
  '공유를 그만둘 때 레포에서 지울지 묻는다'() {
    // 1번(alpha)만 선택된 상태로 저장 > beta를 지우는 데 동의
    has(run('A', ['save.mjs'], { answers: ['2', '1', '', 'y', '', ''] }), '레포에서도 지울까요? beta');
    assert.deepEqual(fs.readdirSync(shared('skills')), ['alpha']);
    assert(fs.existsSync(skill('A', 'beta')));
  },
  '알 수 없는 인자와 스킬은 거부한다'() {
    has(run('A', ['install.mjs', 'setings'], { status: 1 }), '알 수 없는 인자');
    has(run('A', ['install.mjs', 'skills', '--skills', 'nope'], { status: 1 }), '없는 스킬입니다: nope');
  },
};

try {
  for (const [name, test] of Object.entries(tests)) {
    test();
    console.log(`통과: ${name}`);
  }
} finally {
  fs.rmSync(root, { recursive: true, force: true });
}
