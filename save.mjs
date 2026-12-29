// 이 PC의 설정을 데이터 레포에 백업한다.
// 사용법: save [settings] [plugins] [hud] [skills] [--quick] [--no-push] [--skills <all|none|이름,이름>] [--data <레포 주소>]
import { Stop, ask, canAsk, parseArgs, run, runItems, say } from './core.mjs';
import { changeRepo, changes, openData, prepare, publish, shared } from './data.mjs';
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
      ['데이터 레포', changeRepo],
    ], '뒤로');
    if (!action) return;
    try {
      await action();
    } catch (error) {
      if (!(error instanceof Stop)) throw error;
      say(`\n${error.message}`);
    }
  }
}

async function quickSave(options) {
  prepare();
  // 일부 항목이 막혀도 나머지는 올린다. 막힌 항목이 있으면 실패로 끝난다.
  await runItems(select(options.items), (item) => item.save(options));
  say(`\n==> 데이터 레포\n${changes() || '바뀐 파일이 없습니다.'}`);
  if (options.noPush) return say(`\n--no-push라 커밋하지 않았습니다: ${shared()}`);
  return publish();
}

run(async () => {
  const options = parseArgs(process.argv.slice(2), Object.keys(ITEMS), ['--quick', '--no-push']);
  await openData(options.data);
  // 무엇을 할지 이미 정해졌거나 물을 수 없으면 바로 백업한다.
  if (options.quick || options.items.length || options.skills !== undefined || options.noPush || !canAsk()) return quickSave(options);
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
