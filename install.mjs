// 데이터 레포의 설정을 이 PC에 적용한다. 여러 번 실행해도 된다.
// 사용법: install [settings] [plugins] [hud] [skills] [--dry-run] [--skills <all|none|이름,이름>] [--data <레포 주소>]
import { parseArgs, run, runItems, say } from './core.mjs';
import { openData } from './data.mjs';
import { ITEMS, select } from './items/index.mjs';

run(async () => {
  const options = parseArgs(process.argv.slice(2), Object.keys(ITEMS), ['--dry-run']);
  await openData(options.data);
  const failed = await runItems(select(options.items), (item) => item.install(options));
  if (options.dryRun) say('\n--dry-run이라 Claude Code 설정은 바꾸지 않았습니다.');
  else if (!failed.length) say('\n완료했습니다. 열려 있는 Claude Code는 다시 시작하세요.');
});
