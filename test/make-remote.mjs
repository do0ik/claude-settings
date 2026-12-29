// test/data로 시험용 원격 데이터 레포를 만든다. 사용법: node test/make-remote.mjs <폴더>
import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import fs from 'node:fs';
import path from 'node:path';
import { HERE } from '../core.mjs';

const target = path.resolve(process.argv[2]);
const work = `${target}.work`;
const git = (...args) => assert.equal(spawnSync('git', args, { stdio: 'inherit' }).status, 0);
fs.cpSync(path.join(HERE, 'test', 'data'), work, { recursive: true });
git('init', '-q', '-b', 'main', work);
git('-C', work, 'add', '-A');
git('-C', work, '-c', 'user.name=test', '-c', 'user.email=test@example.com', 'commit', '-qm', 'data');
git('clone', '-q', '--bare', work, target);
fs.rmSync(work, { recursive: true, force: true });
