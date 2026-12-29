// install.mjs와 save.mjs가 함께 쓰는 것. 오래된 Node에서도 버전 안내까지는 나와야 하므로 새 문법을 쓰지 않는다.
import fs from 'fs';
import os from 'os';
import path from 'path';
import { fileURLToPath } from 'url';

export const HERE = path.dirname(fileURLToPath(import.meta.url));
export const REPO_CONFIG = path.join(HERE, 'config.json');
export const CLAUDE_DIR = process.env.CLAUDE_CONFIG_DIR || path.join(os.homedir(), '.claude');

export class Stop extends Error {}

export function readJson(file) {
  return JSON.parse(fs.readFileSync(file, 'utf8').replace(/^\uFEFF/, ''));
}

export function sameFile(a, b) {
  return fs.existsSync(a) && fs.existsSync(b) && fs.readFileSync(a).equals(fs.readFileSync(b));
}

export function run(main) {
  Promise.resolve().then(main).catch((error) => {
    console.error(`\n[중단] ${error instanceof Stop ? error.message : error.stack}`);
    process.exitCode = 1;
  });
}
