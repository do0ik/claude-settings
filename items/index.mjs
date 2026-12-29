import * as hud from './hud.mjs';
import * as plugins from './plugins.mjs';
import * as settings from './settings.mjs';
import * as skills from './skills.mjs';

export const ITEMS = { settings, plugins, hud, skills };

export function select(names) {
  return Object.entries(ITEMS).filter(([name]) => !names.length || names.includes(name));
}
