// 설정과 스킬 동기화를 시험한다. 원격 레포와 PC(A, B, ...)를 모두 임시 폴더로 만들며 claude와 네트워크는 필요 없다.
import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { HERE } from '../core.mjs';

const root = fs.mkdtempSync(path.join(os.tmpdir(), '설정 시험 '));
const remote = path.join(root, 'remote.git');
const gitEnv = {
  ...process.env, GIT_CONFIG_GLOBAL: path.join(root, 'gitconfig'), GIT_CONFIG_NOSYSTEM: '1',
};
fs.writeFileSync(gitEnv.GIT_CONFIG_GLOBAL, '[user]\n\tname = test\n\temail = test@example.com\n[init]\n\tdefaultBranch = main\n[safe]\n\tdirectory = *\n');
function git(cwd, ...args) {
  const result = spawnSync('git', args, { cwd, encoding: 'utf8', env: gitEnv });
  assert.equal(result.status, 0, result.stderr);
  return result.stdout.trim();
}
git(root, 'init', '-q', '--bare', remote);

const read = (file) => JSON.parse(fs.readFileSync(file, 'utf8'));
const write = (file, text) => {
  fs.mkdirSync(path.dirname(file), { recursive: true });
  fs.writeFileSync(file, typeof text === 'string' ? text : JSON.stringify(text));
};
const data = (pc, ...parts) => path.join(root, pc, 'claude-settings-data', ...parts);
const remoteLog = () => git(remote, 'log', '--format=%s', 'main').split('\n');
const skill = (pc, name, file = 'SKILL.md') => path.join(root, pc, 'skills', name, file);

// answers를 주면 터미널에서 답한 것처럼, 주지 않으면 질문할 수 없는 환경처럼 실행한다.
// 연결하지 않은 PC는 connect가 false가 아니면 원격 레포에 연결한다.
function run(pc, args, { answers, status = 0, connect = true, env = {} } = {}) {
  const address = connect && !fs.existsSync(data(pc)) ? ['--data', remote] : [];
  const result = spawnSync(process.execPath, [path.join(HERE, args[0]), ...args.slice(1), ...address], {
    encoding: 'utf8',
    input: answers ? answers.join('\n') : '',
    env: { ...gitEnv, ...env, CLAUDE_CONFIG_DIR: path.join(root, pc), CLAUDE_SETTINGS_SCRIPTED: answers ? '1' : '' },
  });
  const output = result.stdout + result.stderr;
  assert.equal(result.status, status, output);
  return output;
}
const has = (output, ...texts) => texts.forEach((text) => assert(output.includes(text), `"${text}"이(가) 없다\n${output}`));

const tests = {
  '연결된 레포가 없으면 멈춘다'() {
    has(run('A', ['install.mjs', '--dry-run'], { status: 1, connect: false }), '연결된 데이터 레포가 없습니다', '--data');
  },
  '빈 레포를 메뉴에서 연결한다'() {
    // 2 기존 레포 연결 > 주소 > 종료
    has(run('A', ['save.mjs'], { answers: ['2', remote, ''], connect: false }), '데이터 레포를 연결했습니다');
    has(run('empty', ['install.mjs', 'settings', 'hud', 'skills']), '이미 레포와 같습니다', 'HUD 설정이 없어', '공유된 스킬이 없습니다');
  },
  '허용한 설정만 백업한다'() {
    write(path.join(root, 'A', 'settings.json'), {
      language: 'Korean', tui: 'fullscreen', effortLevel: 'xhigh', env: { KEY: 'private-value' }, permissions: { defaultMode: 'auto' },
      hooks: { Stop: [] }, modelSettings: { 'claude-test-1': { autoCompactWindow: 700000, effortLevel: 'high' } },
    });
    write(path.join(root, 'A', '.claude.json'), { copyOnSelect: false, oauthAccount: { emailAddress: 'me@example.com' } });
    const output = run('A', ['save.mjs', 'settings']);
    assert.deepEqual(read(data('A', 'settings.json')), {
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
    assert(!fs.existsSync(path.join(root, 'B', 'claude-settings-backups')));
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
    const original = fs.readFileSync(data('B', 'settings.json'), 'utf8');
    const value = JSON.parse(original);
    value['settings.json'].permissions = { defaultMode: 'bypassPermissions' };
    value['settings.json'].hooks = { Stop: [{ hooks: [{ type: 'command', command: 'x' }] }] };
    write(data('B', 'settings.json'), value);
    run('B', ['install.mjs', 'settings']);
    const local = read(path.join(root, 'B', 'settings.json'));
    assert(!('permissions' in local) && !('hooks' in local));
    write(data('B', 'settings.json'), original);
  },
  '깨진 설정 파일은 건드리지 않고 멈춘다'() {
    run('broken', ['install.mjs', '--dry-run', 'settings']);
    write(path.join(root, 'broken', 'settings.json'), '{bad');
    has(run('broken', ['install.mjs', 'settings'], { status: 1 }), 'JSON 파일을 읽지 못했습니다', '끝나지 않은 항목: settings');
    assert.equal(fs.readFileSync(path.join(root, 'broken', 'settings.json'), 'utf8'), '{bad');
  },
  '고른 적이 없으면 스킬을 백업하지 않고 알린다'() {
    for (const name of ['alpha', 'beta', 'synced']) write(skill('A', name), `---\nname: ${name}\nversion: 1.2.0\n---\n`);
    write(skill('A', 'alpha', 'scripts/실행.sh'), 'echo 1\r\n');
    has(run('E', ['save.mjs', 'skills']), '공유할 전역 스킬이 없습니다');
    has(run('A', ['save.mjs', 'skills']), '고른 적이 없어', 'alpha, beta');
    assert(!fs.existsSync(data('A', 'skills')));
  },
  '메뉴에서 고른 선택을 저장하고 빠른 백업에 쓴다'() {
    // 설정 변경 > 공유할 스킬 > 1번 켜기 > 저장 > 뒤로 > 종료
    has(run('A', ['save.mjs'], { answers: ['2', '1', '1', '', '', ''] }), '1. [ ] alpha', '1. [x] alpha', 'v1.2.0', '공유할 스킬: alpha');
    assert.deepEqual(read(data('A', 'skills.json')).selected, ['alpha']);
    has(run('A', ['save.mjs', '--quick', 'skills']), 'alpha: 추가', '공유하지 않는 스킬: beta', '새 파일  skills/alpha/scripts/실행.sh');
    assert.deepEqual(fs.readdirSync(data('A', 'skills')), ['alpha']);
    const saved = read(data('A', 'skills.json')).skills.alpha;
    assert(saved.hash && saved.savedAt && saved.version === '1.2.0');
    has(run('A', ['save.mjs', '--quick', 'skills']), 'alpha: 바뀌지 않음');
  },
  '받을 스킬은 PC마다 고른다'() {
    has(run('B', ['install.mjs', 'skills']), '받을 스킬을 고른 적이 없어');
    assert(!fs.existsSync(skill('B', 'alpha')));
    has(run('B', ['install.mjs', 'skills'], { answers: ['1', ''] }), 'alpha: 새로 설치');
    assert.equal(fs.readFileSync(skill('B', 'alpha', 'scripts/실행.sh'), 'utf8'), 'echo 1\r\n');
    has(run('B', ['install.mjs', 'skills']), 'alpha: 같음');
    assert.deepEqual(read(data('A', 'skills.json')).selected, ['alpha']);
  },
  '레포만 바뀌면 업데이트하고 이전 것을 백업한다'() {
    fs.appendFileSync(skill('A', 'alpha'), 'A에서 수정\n');
    has(run('A', ['save.mjs', '--quick', 'skills']), 'alpha: 업데이트', '수정  skills/alpha/SKILL.md');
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
    assert.deepEqual(fs.readdirSync(data('A', 'skills')).sort(), ['alpha', 'beta']);
    // --skills는 이번 한 번만 적용된다.
    assert.deepEqual(read(data('A', 'skills.json')).selected, ['alpha']);
  },
  '이 PC에 없는 스킬을 레포에서 지우지 않는다'() {
    has(run('E', ['save.mjs', '--quick', 'skills']), 'alpha: 이 PC에 없어');
    assert(fs.existsSync(data('E', 'skills', 'alpha', 'SKILL.md')));
  },
  '공유를 그만둘 때 레포에서 지울지 묻는다'() {
    // 1번(alpha)만 선택된 상태로 저장 > beta를 지우는 데 동의
    has(run('A', ['save.mjs'], { answers: ['2', '1', '', 'y', '', ''] }), '레포에서도 지울까요? beta');
    has(run('A', ['save.mjs', '--quick', 'skills']), '삭제  skills/beta/SKILL.md');
    assert.equal(git(remote, 'ls-tree', '--name-only', 'main:skills'), 'alpha');
    assert.deepEqual(fs.readdirSync(data('A', 'skills')), ['alpha']);
    assert(fs.existsSync(skill('A', 'beta')));
  },
  '알 수 없는 인자와 스킬은 거부한다'() {
    has(run('A', ['install.mjs', 'setings'], { status: 1 }), '알 수 없는 인자');
    has(run('A', ['install.mjs', 'skills', '--skills', 'nope'], { status: 1 }), '없는 스킬입니다: nope');
  },
  '지운 스킬을 다시 설치할 때 끄는 방법을 알린다'() {
    fs.rmSync(path.dirname(skill('B', 'alpha')), { recursive: true });
    has(run('B', ['install.mjs', 'skills']), 'alpha: 이 PC에서 지워져 다시 설치', '이 PC가 받을 스킬');
    has(run('B', ['install.mjs', 'skills']), 'alpha: 같음');
  },
  '빠른 백업은 커밋하고 푸시한다'() {
    assert(remoteLog().includes('backup: settings') && remoteLog().includes('backup: skills'), remoteLog().join());
    assert(!/claude <|co-authored/i.test(git(remote, 'log', '--format=%B', 'main')));
    const count = remoteLog().length;
    has(run('A', ['save.mjs', '--quick', 'settings', 'skills']), '올릴 것이 없습니다');
    assert.equal(remoteLog().length, count);
  },
  '--no-push는 커밋하지 않는다'() {
    const count = remoteLog().length;
    write(path.join(root, 'A', 'settings.json'), { language: 'Japanese' });
    has(run('A', ['save.mjs', '--no-push', 'settings']), 'settings.json', '커밋하지 않았습니다');
    assert.equal(Number(git(data('A'), 'rev-list', '--count', 'HEAD')), count);
  },
  '푸시하지 못하면 커밋을 남기고 다음에 올린다'() {
    write(path.join(remote, 'hooks', 'pre-receive'), '#!/bin/sh\necho 거부 >&2\nexit 1\n');
    fs.chmodSync(path.join(remote, 'hooks', 'pre-receive'), 0o755);
    has(run('A', ['save.mjs', '--quick', 'settings'], { status: 1 }), '푸시하지 못했습니다', '커밋은 이 PC에 남아');
    fs.rmSync(path.join(remote, 'hooks', 'pre-receive'));
    has(run('A', ['save.mjs', '--quick', 'settings']), '데이터 레포에 올렸습니다');
    has(run('B', ['install.mjs', 'settings']), '새 내용을 받았습니다', 'language: "Korean" → "Japanese"');
  },
  '오프라인이면 마지막으로 받은 내용으로 진행한다'() {
    fs.renameSync(remote, `${remote}.off`);
    has(run('B', ['install.mjs', 'settings']), '마지막으로 받은 내용으로 진행합니다', '이미 레포와 같습니다');
    fs.renameSync(`${remote}.off`, remote);
  },
  '기록이 갈라지면 멈추고 아무것도 덮어쓰지 않는다'() {
    write(path.join(root, 'B', 'settings.json'), { language: 'French' });
    fs.renameSync(remote, `${remote}.off`);
    run('B', ['save.mjs', '--quick', 'settings'], { status: 1 });
    fs.renameSync(`${remote}.off`, remote);
    write(path.join(root, 'A', 'settings.json'), { language: 'German' });
    run('A', ['save.mjs', '--quick', 'settings']);
    has(run('B', ['install.mjs', 'settings'], { status: 1 }), '서로 다르게 바뀌어 멈췄습니다', 'git pull --rebase');
    assert.equal(read(path.join(root, 'B', 'settings.json')).language, 'French');
    assert.equal(read(data('A', 'settings.json'))['settings.json'].language, 'German');
  },
  '다른 레포로 바꾸고 이전 레포는 보관한다'() {
    const other = path.join(root, 'other.git');
    git(root, 'init', '-q', '--bare', other);
    // 설정 변경 > 데이터 레포 > y > 기존 레포 연결 > 주소 > 뒤로 > 종료
    has(run('B', ['save.mjs'], { answers: ['2', '3', 'y', '', ''], status: 1 }), '멈췄습니다');
    has(run('A', ['save.mjs'], { answers: ['2', '3', 'y', '2', other, '', ''] }), '이전 레포는 여기에');
    assert.equal(git(data('A'), 'remote', 'get-url', 'origin'), other);
    assert.equal(read(path.join(root, 'A', 'claude-settings.json')).receive, null);
    // 취소하면 원래 레포로 돌아온다.
    has(run('A', ['save.mjs'], { answers: ['2', '3', 'y', '', '', ''] }), '연결하지 않았습니다');
    assert.equal(git(data('A'), 'remote', 'get-url', 'origin'), other);
  },
  '관계없는 레포는 연결하지 않는다'() {
    const wrong = path.join(root, 'wrong');
    write(path.join(wrong, 'index.js'), 'x');
    git(wrong, 'init', '-q');
    git(wrong, 'add', '.');
    git(wrong, 'commit', '-qm', 'x');
    has(run('F', ['install.mjs', '--data', wrong], { status: 1, connect: false }), '데이터 레포가 아닌 것 같아');
    assert(!fs.existsSync(data('F')));
    has(run('F', ['install.mjs', '--data', path.join(root, 'nope')], { status: 1, connect: false }), 'git clone 실패');
  },
  '새 비공개 레포를 만든다'() {
    if (process.platform === 'win32') return '건너뜀: 가짜 gh를 만들 수 없음';
    const made = path.join(root, 'made.git');
    write(path.join(root, 'bin', 'gh'), `#!/bin/sh
echo "$@" >> "${root}/gh.log"
case "$1 $2" in
  'auth status') exit 0 ;;
  'repo create') git init -q --bare "${made}" ;;
  'repo clone') git clone -q "${made}" "$4" ;;
esac
`);
    fs.chmodSync(path.join(root, 'bin', 'gh'), 0o755);
    write(path.join(root, 'G', 'settings.json'), { language: 'Korean' });
    const env = { PATH: `${path.join(root, 'bin')}:${process.env.PATH}` };
    has(run('G', ['save.mjs', 'settings'], { answers: ['1', ''], connect: false, env }), '데이터 레포에 올렸습니다');
    assert(fs.readFileSync(path.join(root, 'gh.log'), 'utf8').includes('repo create claude-settings-data --private'));
    assert.equal(git(made, 'log', '--format=%s', 'main'), 'backup: settings');
  },
};

try {
  for (const [name, test] of Object.entries(tests)) {
    const skipped = test();
    console.log(skipped ? `${skipped} (${name})` : `통과: ${name}`);
  }
} finally {
  fs.rmSync(root, { recursive: true, force: true });
}
