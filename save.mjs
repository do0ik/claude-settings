// 이 PC의 설정을 레포로 가져온다. 커밋은 직접 한다.
// 사용법: save [settings] [plugins] [hud] [skills] [--quick] [--skills <all|none|이름,이름>]
import { spawnSync } from 'child_process';
import { HERE, ask, canAsk, parseArgs, run, runItems, say } from './core.mjs';
import { ITEMS, select } from './items/index.mjs';
import { chooseReceived, chooseShared } from './items/skills.mjs';

async function menu(title, entries, back) {
  say(`\n${title}`);
  entries.forEach(([label], i) => say(`  ${i + 1}. ${label}`));
  const answer = await ask(`번호를 고르세요 (Enter ${back}): `);
  return answer === '' ? null : (entries[Number(answer) - 1] || [null, () => say('목록에 있는 번호를 입력하세요.')])[1];
}

async function settingsMenu() {
  for (;;) {
    const action = await menu('설정 변경', [
      ['공유할 스킬', chooseShared],
      ['이 PC가 받을 스킬', chooseReceived],
    ], '뒤로');
    if (!action) return;
    await action();
  }
}

async function quickSave(options) {
  await runItems(select(options.items), (item) => item.save(options));
  say('\n==> 레포에서 바뀐 파일');
  const status = spawnSync('git', ['status', '--short', '--', 'shared'], { cwd: HERE, encoding: 'utf8' });
  say((status.stdout || '').trimEnd() || '없음');
  if (status.stdout) say("\n'git diff'로 확인한 뒤 커밋하고 푸시하세요.");
}

run(async () => {
  const options = parseArgs(process.argv.slice(2), Object.keys(ITEMS), ['--quick']);
  // 무엇을 할지 이미 정해졌거나 물을 수 없으면 바로 백업한다.
  if (options.quick || options.items.length || options.skills !== undefined || !canAsk()) return quickSave(options);
  for (;;) {
    const action = await menu('Claude Code 설정 백업', [
      ['빠른 백업', () => quickSave(options)],
      ['설정 변경', settingsMenu],
    ], '종료');
    if (!action) return;
    await action();
    if (action !== settingsMenu) return;
  }
});
