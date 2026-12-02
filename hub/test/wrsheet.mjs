// Writings as a sheet from the foot of a phone's screen (hub/js/wrsheet.js; 2 December 2026): which page is a sheet,
// its three heights, where a drag ends, a press on its bar, and what opening Writings, a document or one of its errands
// does to it. No browser: what draws it is wrSheet… in app.js.
//   node test/wrsheet.mjs     (npm run test:wrsheet; in npm run quicktest)
import { readFileSync } from 'node:fs';
import { STATES, BAR, asSheet, heights, snap, tapped, opened, docOpened, lifted, back, clean, docks, outlines } from '../js/wrsheet.js';

let n = 0, bad = 0;
const check = (ok, what) => { n++; if (!ok) { bad++; console.log('FAIL  ' + what); } else console.log('ok    ' + what); };

check(asSheet('app:writings', true) && !asSheet('app:writings', false), 'Writings is a sheet on a phone only');
check(!asSheet('app:yt-shelf', true) && !asSheet('notes.md', true), 'and no other page is');

const H = heights(844, 47, 34);   // an iPhone held upright
check(H.peek === BAR + 34, `its bar clears the home bar (${H.peek})`);
check(H.full === 844 - 47, `full is the whole screen under the notch (${H.full})`);
check(H.half === 422, `half is half the window (${H.half})`);
const S = heights(390, 0, 21);   // on its side: short
check(S.peek < S.half && S.half < S.full && S.half - S.peek >= 44 && S.full - S.half >= 44, `a short window keeps the three apart (${S.peek}, ${S.half}, ${S.full})`);
const T = heights(100);
check(T.peek <= T.half && T.half <= T.full, `a tiny one keeps them in order (${T.peek}, ${T.half}, ${T.full})`);

check(snap(H.half + 20, H) === 'half' && snap(H.full - 30, H) === 'full' && snap(H.peek + 30, H) === 'peek', 'let go: the nearest height');
check(snap(H.half + 60, H, 1) === 'half' && snap(H.half - 10, H, 1) === 'peek', 'flicked down: one height down');
check(snap(H.half - 60, H, -1) === 'half' && snap(H.half + 10, H, -1) === 'full', 'flicked up: one height up');
check(snap(10, H) === 'closed' && snap(H.peek, H, 2) === 'closed', 'dragged under its bar, or flicked down from it: it goes');
check(snap(H.peek, H) === 'peek', 'left at its bar: it stays');

check(tapped('peek') === 'half' && tapped('half') === 'full' && tapped('full') === 'half', 'a press on its bar: up one, and from full back to half');
check(opened(null) === 'half' && opened('peek') === 'half' && opened('full') === 'full' && opened('half') === 'half', 'Writings asked for: at half, or higher as it was');
check(docOpened('full') === 'peek' && docOpened('half') === 'half' && docOpened('peek') === 'peek', 'a document opened: down to its bar from full, else as it was');
check(lifted() === 'peek', 'its search, Bring in, Link a document: down to its bar');
check(back('full', 'peek') === 'full' && back('half', 'peek') === 'half', 'and back to where it was when they end');
check(back('full', 'half') === 'half' && back(null, 'peek') === 'peek', 'unless it was moved meanwhile, or there is nothing to go back to');
check(clean('half') === 'half' && clean('closed') === null && clean({}) === null, 'what was kept is read back only as a height');
check(docks('peek') && docks('half') && !docks('full') && !docks(null), 'the page makes room at its bar and at half, not under full');
check(outlines('full', false) && outlines('half', true) && !outlines('half', false) && !outlines('peek', true) && !outlines(null, true), 'the contents button lists Writings\' headings at full, and at half when it was pressed last');
check(STATES.join() === 'peek,half,full', 'three heights');

// The reader keeps to it: the sheet, its drag and its errands are app.js's, the module listed for offline.
const app = readFileSync(new URL('../app.js', import.meta.url), 'utf8');
const sw = readFileSync(new URL('../sw.js', import.meta.url), 'utf8');
const css = readFileSync(new URL('../index.html', import.meta.url), 'utf8');
check(/from '\.\/js\/wrsheet\.js'/.test(app) && sw.includes("'/js/wrsheet.js'"), 'app.js imports it, and the service worker keeps it');
check(/function openDoc[\s\S]{0,1200}asSheet\(path, phone\.matches\)/.test(app), 'openDoc sends Writings to the sheet on a phone');
check(/async function drawDoc[\s\S]{0,1500}asSheet\(path, phone\.matches\)/.test(app), 'and a Writings tab drawn on a phone (kept from before, back, a tab pressed) becomes the sheet');
check(/function wrSearch\(\)[\s\S]{0,400}wrSheetLift\(/.test(app) && /function wrPick\(\)[\s\S]{0,300}wrSheetLift\(/.test(app) && /function wrLinkPick\([\s\S]{0,300}wrSheetLift\(/.test(app), 'its search, Bring in and Link a document put it down to its bar');
check(/body\.wrDock #app/.test(css) && /body\.wrDock :is\([^)]*#gate[^)]*#seek[^)]*\)/.test(css), 'docked, the page and the dialogs and the search stand above it');
check(/WrSheet\.outlines\(wrSheet\.at, wrSheet\.front\)/.test(app), 'pageOutline asks whose headings to list');
check(/#wrSheet/.test(css) && /makeAppFrame\(/.test(app), 'one way to make an app\'s frame, for a pane and for the sheet');

console.log(`\n${bad ? `${bad} of ${n} failed` : `all ${n} passed`}`);
process.exit(bad ? 1 : 0);
