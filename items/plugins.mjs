// 켜 둔 플러그인 목록을 공유한다. claude-hud는 hud 항목이 맡는다.
import { Stop, claude, marketplaces, readJson, requireClaude, same, say, userPlugins } from '../core.mjs';
import { shared as sharedPath, writeShared } from '../data.mjs';

const NAME = 'plugins.json';
const EXCLUDED = /^claude-hud@|@builtin$/;

export function install({ dryRun }) {
  requireClaude();
  const shared = readJson(sharedPath(NAME), {});
  const known = new Set(marketplaces().map((item) => item.name));
  const installed = new Map(userPlugins().map((item) => [item.id, item]));
  let changed = 0;
  for (const id of shared.plugins || []) {
    const local = installed.get(id);
    if (local) {
      say(`  ${id}: ${local.enabled ? '설치됨' : '설치되어 있지만 꺼져 있어 그대로 둡니다'}`);
      continue;
    }
    changed += 1;
    say(`  ${id}: ${dryRun ? '설치 예정' : '설치'}`);
    if (dryRun) continue;
    const market = id.slice(id.lastIndexOf('@') + 1);
    if (!known.has(market)) {
      const source = (shared.marketplaces || {})[market];
      if (!source) throw new Stop(`plugins.json에 마켓플레이스의 주소가 없습니다: ${market}`);
      claude(['plugin', 'marketplace', 'add', source]);
      known.add(market);
    }
    claude(['plugin', 'install', id, '--scope', 'user']);
  }
  if (!changed) say('새로 설치할 플러그인이 없습니다.');
}

export function save() {
  requireClaude();
  const before = readJson(sharedPath(NAME), {});
  const sources = new Map(marketplaces().filter((item) => item.source === 'github' && item.repo).map((item) => [item.name, item.repo]));
  const local = userPlugins().filter((item) => !EXCLUDED.test(item.id));
  const localIds = new Set(local.map((item) => item.id));
  // 이 PC에 설치하지 않은 플러그인은 레포에 그대로 두고, 설치했지만 꺼 둔 것은 뺀다.
  const plugins = new Set((before.plugins || []).filter((id) => !localIds.has(id)));
  const markets = { ...before.marketplaces };
  for (const { id, enabled } of local) {
    if (!enabled) continue;
    const market = id.slice(id.lastIndexOf('@') + 1);
    if (!sources.has(market)) {
      say(`  ${id}: GitHub 마켓플레이스가 아니라 저장하지 않았습니다.`);
      continue;
    }
    plugins.add(id);
    markets[market] = sources.get(market);
  }
  const list = [...plugins].sort();
  const used = new Set(list.map((id) => id.slice(id.lastIndexOf('@') + 1)));
  const after = {
    marketplaces: Object.fromEntries(Object.entries(markets).filter(([name]) => used.has(name)).sort()),
    plugins: list,
  };
  if (same(before, after)) return say('바뀐 플러그인이 없습니다.');
  for (const id of list) if (!(before.plugins || []).includes(id)) say(`  추가: ${id}`);
  for (const id of before.plugins || []) if (!plugins.has(id)) say(`  제외: ${id}`);
  writeShared(NAME, after);
}
