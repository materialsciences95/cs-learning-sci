// Puts the extension together in extension/build/, which is what the browser loads ("Load unpacked"): its own files,
// the reader's timeline (hub/js/marks.js, as it is), and the timeline's rules from hub/index.html (between
// "timeline: begin" and "timeline: end"). An extension may run only what it was packed with, so these are copies,
// made again by each build.
//
//   node extension/build.mjs          (from hub/: npm run extension:build, or extension:build:win)
//   node extension/build.mjs --test   build-test/ instead, for test/extension.mjs: the same, but open to every site,
//                                     since a test cannot press the browser's button (which is what opens a tab to it)
import { copyFileSync, mkdirSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';

const here = dirname(fileURLToPath(import.meta.url)), hub = join(here, '..', 'hub');
const test = process.argv.includes('--test'), out = join(here, test ? 'build-test' : 'build');
const OWN = ['ident.js', 'content.js', 'worker.js', 'notes.js', 'overlay.html', 'overlay.js', 'overlay.css', 'panel.html', 'panel.js', 'panel.css'];

rmSync(out, { recursive: true, force: true });
mkdirSync(out, { recursive: true });
for (const f of OWN) copyFileSync(join(here, f), join(out, f));
copyFileSync(join(hub, 'js', 'marks.js'), join(out, 'marks.js'));
const page = readFileSync(join(hub, 'index.html'), 'utf8'), begin = page.indexOf('timeline: begin'), end = page.indexOf('/* timeline: end */');
if (begin < 0 || end < begin) throw new Error('the timeline rules were not found in hub/index.html (between "timeline: begin" and "timeline: end")');
const css = page.slice(page.indexOf('*/', begin) + 2, end).replace(/^ {2}/gm, '').trim();
writeFileSync(join(out, 'marks.css'), '/* Copied from hub/index.html by build.mjs: change it there. */\n' + css + '\n');
const manifest = JSON.parse(readFileSync(join(here, 'manifest.json'), 'utf8'));
if (test) manifest.host_permissions = ['<all_urls>'];
writeFileSync(join(out, 'manifest.json'), JSON.stringify(manifest, null, 2) + '\n');
console.log(`built ${out}${test ? ' (for the tests: open to every site)' : ''}\n  load it: chrome://extensions, "Developer mode" on, "Load unpacked", and choose that folder`);
