import assert from 'node:assert/strict';
import { execFile, spawn } from 'node:child_process';
import { once } from 'node:events';
import { mkdtemp, mkdir, readFile, realpath, rm, writeFile } from 'node:fs/promises';
import { createServer } from 'node:net';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { setTimeout as delay } from 'node:timers/promises';
import { fileURLToPath } from 'node:url';
import { promisify } from 'node:util';
import test from 'node:test';

const exec = promisify(execFile);
const hub = fileURLToPath(new URL('../', import.meta.url));
const executable = process.platform === 'win32' ? 'hubd.exe' : 'hubd';
const hubd = process.env.HUBD || fileURLToPath(new URL('../../server-cpp/' + executable, import.meta.url));

test('organize existing files on a fresh Hub and repeat apply', async () => {
  const portProbe = createServer();
  portProbe.listen(0, '127.0.0.1');
  await once(portProbe, 'listening');
  const { port } = portProbe.address();
  await new Promise((resolve) => portProbe.close(resolve));
  const scratch = await mkdtemp(join(tmpdir(), 'organize-workspace-'));
  const root = join(scratch, 'ws'), url = 'http://127.0.0.1:' + port;
  let child;
  try {
    const files = ['Music/Disc/a.flac', 'Course/Week One/book.zip', 'inbox/paper.md', 'inbox/live.mp3', 'Other/keep.md'];
    for (const path of files) {
      await mkdir(join(root, path, '..'), { recursive: true });
      await writeFile(join(root, path), path);
    }
    child = spawn(hubd, [root, '--host', '127.0.0.1', '--port', String(port), '--www', hub,
      '--state', join(scratch, 'state'), '--workspaces', join(scratch, 'workspaces')], { stdio: 'ignore' });
    await once(child, 'spawn');
    const get = async (api) => (await fetch(url + '/api/' + api)).json();
    let cfg;
    for (let i = 0; i < 100 && !cfg; i++) {
      try { cfg = await get('config'); } catch { await delay(50); }
    }
    assert.equal(await realpath(cfg.root), await realpath(root));
    assert.equal(cfg.rev, undefined);
    const run = async (...args) => (await exec(process.execPath, [join(hub, 'organize.mjs'), '--hub', url,
      '--collection', 'My shelf', ...args])).stdout;
    const apply = ['--workspace', cfg.workspace, '--apply'];
    const paths = ['Course', 'Course/Week One/book.zip', 'Music', 'inbox', 'inbox/live.mp3'];
    const preview = await run(...paths);
    assert.match(preview, /"tracks": 2/);
    assert.doesNotMatch(preview, /Other\/|Music:Disc/);
    await assert.rejects(run('--apply', '--workspace', 'wrong', ...paths), /does not match/);
    assert.equal((await get('config')).rev, undefined);
    await run(...apply, ...paths);
    const after = await get('config');
    const targets = (cfg, tag) => cfg.tags.find((g) => g.tag === tag).items.map((i) => i.target).sort();
    assert.deepEqual(targets(after, 'Course:Week-One'), ['Course/Week%20One/']);
    assert.deepEqual(targets(after, 'Music'), ['Music/', 'inbox/live.mp3']);
    assert.deepEqual(targets(after, 'Files'), ['inbox/paper.md']);
    const [collection] = after.collections;
    assert.deepEqual(new Set(collection.tags), new Set(['My-shelf', 'Course', 'Files', 'Music']));
    const copies = await get('config/copies');
    assert.match(await run(...apply, ...paths), /No changes/);
    assert.deepEqual(await get('config/copies'), copies);
    assert.equal((await get('config')).rev, after.rev);

    // Extend the same group after tag writes; append to a populated tag on a later selection.
    await run(...apply, 'Other');
    await run(...apply, '--tag', 'Files', 'Other/keep.md');
    const extended = await get('config');
    assert.equal(extended.collections.length, 1);
    assert.equal(extended.collections[0].id, collection.id);
    assert.deepEqual(new Set(extended.collections[0].tags), new Set([...collection.tags, 'Other']));
    assert.deepEqual(targets(extended, 'Files'), ['Other/keep.md', 'inbox/paper.md']);
    assert.match(await run(...apply, '--tag', 'Files', 'Other/keep.md'), /No changes/);
    for (const path of files) assert.equal(await readFile(join(root, path), 'utf8'), path);
  } finally {
    if (child?.pid && child.exitCode === null && child.signalCode === null) {
      const stopped = once(child, 'exit');
      child.kill();
      await stopped;
    }
    await rm(scratch, { recursive: true, force: true });
  }
});
