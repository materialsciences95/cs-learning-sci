import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import { mkdtemp, mkdir, readdir, readFile, rm, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';
import test from 'node:test';

const script = fileURLToPath(new URL('../organize.mjs', import.meta.url));

test('preview local files, music, nested tags and a collection through the CLI', async (t) => {
  const cwd = await mkdtemp(join(tmpdir(), 'hub-organize-'));
  t.after(() => rm(cwd, { recursive: true, force: true }));
  const run = (...args) => spawnSync(process.execPath, [script, '--import', ...args], { cwd, encoding: 'utf8' });
  for (const dir of ['Music/Disc', 'Course/Week One', 'Course/.private', 'Empty']) {
    await mkdir(join(cwd, dir), { recursive: true });
  }
  const paths = ['Music/Disc/song.FLAC', 'Course/Week One/a.pdf', 'Course/.private/b.pdf', 'loose.txt'];
  for (const path of paths) await writeFile(join(cwd, path), path);
  const before = await readdir(cwd, { recursive: true });
  const result = run('--collection', 'My picks', 'Course', 'Music', 'loose.txt');
  assert.equal(result.status, 0, result.stderr);
  for (const part of ['#Course:Week-One → Course/Week One/', 'Mostly sound', 'Also tag by inner folder: none',
    'Add files… and set Tags to #My-picks', 'The collection gathers #My-picks, #Course, #Music.', 'Changes → Apply']) {
    assert.ok(result.stdout.includes(part), result.stdout);
  }
  assert.doesNotMatch(result.stdout, /private|#Music:Disc/);
  assert.match(run('--tag', 'to read', 'Course').stdout, /#to-read:Week-One/);
  assert.match(run('Empty').stdout, /No files to add/);
  for (const args of [[], ['missing'], ['--apply', 'Course'], ['--tag', '#', 'Course']]) {
    assert.notEqual(run(...args).status, 0);
  }
  assert.deepEqual(await readdir(cwd, { recursive: true }), before);
  for (const path of paths) assert.equal(await readFile(join(cwd, path), 'utf8'), path);
});
