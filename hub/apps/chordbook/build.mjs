#!/usr/bin/env node
// Builds Chordbook (klyle-11/chordbook, the user's own app) as an app of the hub: hub/apps/chordbook.html, one file.
//
//   node hub/apps/chordbook/build.mjs --from ../chordbook      (a checkout of it, with `npm install` done there)
//   cd hub && npm run chordbook -- --from ../../chordbook
//
// Chordbook's own source is built as it is, with three of its modules swapped for the hub's (as its own song viewer's
// build swaps two, vite.viewer.config.ts):
//   src/lib/db.ts          -> db.ts here: the tables in memory, kept in Apps/Chordbook/chordbook.json by the reader
//   src/lib/htmlExport.ts  -> htmlExport.ts here: the song viewer built in, an export saved on the hub as a Song
//   src/lib/audioPlayer.ts -> its own src/viewer/audioPlayer.ts: the synthesized sound of its exported songs, since
//                             the hub's page may load no SoundFont (32 MB) and no audio worklet (CSP_APP)
// and its page's links to icons, a manifest and Google's typefaces left out (the hub's policy loads none of them).
// Nothing is written into the Chordbook checkout: both builds go to a folder of their own under the system's temp.
// The generated page is committed; do not edit it by hand. Run this again after Chordbook changes.
import { createRequire } from 'node:module';
import { fileURLToPath, pathToFileURL } from 'node:url';
import { mkdtempSync, readFileSync, writeFileSync, rmSync, existsSync } from 'node:fs';
import { createHash } from 'node:crypto';
import { tmpdir } from 'node:os';
import { join, resolve, dirname } from 'node:path';

const here = dirname(fileURLToPath(import.meta.url));
const at = process.argv.indexOf('--from');
const from = resolve(at > 0 ? process.argv[at + 1] : join(here, '../../../../chordbook'));
if (!existsSync(join(from, 'src/lib/db.ts')) || !existsSync(join(from, 'node_modules/vite'))) {
  console.error(`No Chordbook checkout with its packages at ${from}: clone klyle-11/chordbook, run npm install there, and pass --from <it>.`);
  process.exit(1);
}
const req = createRequire(join(from, 'package.json'));
const load = async (name) => import(pathToFileURL(req.resolve(name)).href);
const { build } = await load('vite');
const react = (await load('@vitejs/plugin-react')).default;
const { viteSingleFile } = await load('vite-plugin-singlefile');

const out = mkdtempSync(join(tmpdir(), 'chordbook-hub-'));
// Tailwind 4 (@tailwindcss/postcss) finds the classes to make by scanning the folder the build runs in: run it from
// Chordbook's, or the page gets none of its utilities (24 November 2026: the hub's app drawn half unstyled).
const was = process.cwd();
process.chdir(from);
const quiet = { logLevel: 'warn' };
try {
  // 1. Its song viewer, with its own config, as `npm run build:viewer` makes it.
  await build({ ...quiet, configFile: join(from, 'vite.viewer.config.ts'), root: from, build: { outDir: join(out, 'viewer'), emptyOutDir: true } });
  const shell = readFileSync(join(out, 'viewer/viewer.html'), 'utf8');
  // The hub runs an exported song's player only if it trusts its hash (server-cpp/src/hub.cpp, TRUSTED_SCRIPTS).
  const hashes = [...shell.matchAll(/<script\b[^>]*>([\s\S]*?)<\/script>/gi)].filter((m) => m[1].length)
    .map((m) => 'sha256-' + createHash('sha256').update(m[1].replace(/\r\n?/g, '\n')).digest('base64'));
  const trusted = readFileSync(join(here, '../../../server-cpp/src/hub.cpp'), 'utf8');
  for (const h of hashes) if (!trusted.includes(h)) console.warn(`Chordbook's song player is new: its songs will not run in the hub until "${h}" is added to TRUSTED_SCRIPTS in server-cpp/src/hub.cpp (or "trustedScripts" in hub.json).`);

  // 2. The app, with the hub's modules.
  const lib = (n) => join(from, 'src/lib', n + '.ts');
  const swap = { [lib('db')]: join(here, 'db.ts'), [lib('htmlExport')]: join(here, 'htmlExport.ts'), [lib('audioPlayer')]: join(from, 'src/viewer/audioPlayer.ts') };
  const hubModules = {
    name: 'chordbook-hub-modules',
    enforce: 'pre',
    async resolveId(source, importer, options) {
      if (source === 'chordbook-viewer-shell') return '\0chordbook-viewer-shell';
      if (source.startsWith('chordbook-original:')) return lib(source.slice('chordbook-original:'.length));
      const r = await this.resolve(source, importer, { ...options, skipSelf: true });
      return r && swap[r.id] ? swap[r.id] : null;
    },
    load(id) { return id === '\0chordbook-viewer-shell' ? `export default ${JSON.stringify(shell)};` : null; },
    transformIndexHtml: (html) => html.replace(/\s*<link\b[^>]*(icon|manifest|preconnect|fonts\.googleapis)[^>]*>/gi, ''),
  };
  await build({ ...quiet, configFile: false, root: from, base: './', publicDir: false, plugins: [hubModules, react(), viteSingleFile()],
    build: { outDir: join(out, 'app'), emptyOutDir: true } });
  let page = readFileSync(join(out, 'app/index.html'), 'utf8');
  let commit = '';
  try { commit = readFileSync(join(from, '.git/HEAD'), 'utf8').trim(); if (commit.startsWith('ref: ')) commit = readFileSync(join(from, '.git', commit.slice(5)), 'utf8').trim(); } catch { /* not a checkout */ }
  page = page.replace(/^<!doctype html>/i, `<!doctype html>\n<!-- Generated by hub/apps/chordbook/build.mjs from klyle-11/chordbook${commit ? ' ' + commit.slice(0, 12) : ''}: do not edit by hand. -->`);
  writeFileSync(join(here, '../chordbook.html'), page);
  console.log(`hub/apps/chordbook.html: ${(page.length / 1024).toFixed(0)} KB${commit ? ', Chordbook ' + commit.slice(0, 12) : ''}; its song player ${hashes.join(' ')}`);
} finally {
  process.chdir(was);
  rmSync(out, { recursive: true, force: true });
}
