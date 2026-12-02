// Controls where they belong (2 December 2026, asked: refresh at the foot of the search beside add and record, the same
// size; crossfade on the main player; the navigation bar at the foot on every page of a phone; documents not full screen
// by default; every open tab in one strip that slides, with how many are open). A quick check, no server and no
// browser: what the page is made of. The browser suite's "phone bar", "documents full screen on a phone" and the
// playback suite check them drawn.
import { readFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';

const hub = join(dirname(fileURLToPath(import.meta.url)), '..');
const html = readFileSync(join(hub, 'index.html'), 'utf8'), app = readFileSync(join(hub, 'app.js'), 'utf8');
let failed = 0;
const check = (ok, what) => { console.log(`${ok ? 'ok  ' : 'FAIL'}  ${what}`); if (!ok) failed++; };
const fn = (name) => new RegExp(`function ${name}\\([^)]*\\) \\{([\\s\\S]*?)\\n\\}`).exec(app)?.[1] || '';

// Refresh server files: at the foot of the search with add and record (#treeTools), drawn as they are.
const seek = fn('applySeek');
check(/\$\('treeTools'\)\.prepend\(seekRefresh\)/.test(seek) && /seekRefresh\.remove\(\)/.test(seek), 'refresh goes into the search\'s foot with the add buttons, and leaves with the search');
check(/el\('button', 'ic seekRefresh'\)/.test(app) && !/seekHead\.append\([^)]*seekRefresh/.test(app), 'refresh is an .ic like add and record (#treeTools .ic: the same size), and no longer in the search\'s head');
check(/#treeTools \.ic \{[^}]*width: 22px; height: 22px/.test(html), 'the foot\'s icon buttons share one size');

// Crossfade: on the main player's row of how it plays, where the page can set the volume; not in the small player.
check(/how\.append\(shuffleBtn\(\), again, speedBtn\(\)\);\s*if \(canFade\) how\.append\(fadeBtn\(\)\);/.test(fn('transport')), 'crossfade is on the main player, after the speed (where the volume can be set)');
check(!/fadeBtn\(\)/.test(fn('playersRest')), 'and not in the sidebar\'s small player');

// The navigation bar at the foot on every page of a phone, not only a document's.
const seat = fn('seatLow');
check(!seat.includes("'fullable'") && /\$\('app'\)\.append\(bar\)/.test(seat), 'the bar is at the foot on any page, in the note box or else the last row of #app');
check(/#mobileBar \{ display: flex; grid-row: 2;/.test(html) && /#work \{ grid-row: 1;/.test(html), 'a phone\'s grid puts the page first and the bar under it');

// Not full screen by default: the new setting is off unless switched on, the old one no longer read.
check(!/phoneFull: true/.test(app) && !/view\.phoneFull/.test(app.replace(/\/\/[^\n]*/g, '')), 'the old "documents full screen" (on for every device that stored it) is not read');
check(/const fullKey = \(\) => \(view\.docsFull === true \? readingKey\(\) : null\);/.test(app) && /if \(key\) return state\.fullHere\?\.key === key \? !!state\.fullHere\.on : true;/.test(app) && /: pdfFront\(\) \? !!state\.barePdf : !!state\.bare;/.test(app), 'a document opens with the bars out unless view.docsFull is on (off: the pages\' choice, out upright)');
check(/view\.docsFull = view\.docsFull !== true/.test(app) && /'fullToggle'\)\.setAttribute\('aria-pressed', view\.docsFull === true\)/.test(app), 'the settings\' switch turns it on and off');

// Every open tab in one strip that slides, with how many in a small mark.
check(/<div id="mTabs" hidden role="group" aria-label="Open tabs"><div class="mTabsRail"><\/div><button id="mTabN" type="button"><\/button><\/div>/.test(html), 'the strip and its count are in the bar, the count a button of type="button"');
const tabs = fn('paintMTabs');
check(/tabs\.map\(\(t\) =>/.test(tabs) && /'mTab' \+ \(t === p\.active \? ' cur' : ''\)/.test(tabs) && /b\.type = 'button'/.test(tabs), 'a button for every open tab, the one in front marked');
check(/many = phone\.matches && tabs\.length > 1/.test(tabs) && /n\.textContent = tabs\.length/.test(tabs), 'the count is how many are open, shown with two or more');
check(/rail\.scrollLeft = to/.test(tabs) && /Math\.abs\(rail\.scrollLeft - to\) > 1/.test(tabs), 'the tab in front is brought into sight, scrolled only when it moves');
check(/root\.addEventListener\('scroll', \(e\) => \{ if \(e\.target\?\.closest\?\.\('#mTabs'\)\) return;/.test(app), 'the strip sliding does not close the link flyout');
check(/paintMTabs\(\);\n\}/.test(fn('paintPhoneBar') + '\n}'), 'drawn with the phone\'s bar (renderTabs and chrome draw that)');
check(/goToTab\(pane, b\.dataset\.tab\)/.test(app) && /\$\('mTabN'\)\.onclick = \(\) =>[\s\S]{0,200}showPageMenu/.test(app), 'a tab pressed comes in front; the count lists them all');
check(/BAR_HOME = \['mBack', 'mFiles', 'mHead', 'mTabs',/.test(app), 'the strip goes back beside the title when the quick row gives the buttons back');
check(/overflow-x: auto/.test(/#mTabs \.mTabsRail \{[^}]*\}/.exec(html)?.[0] || ''), 'it slides sideways');

if (failed) { console.log(`\n${failed} failed`); process.exit(1); }
console.log('\ncontrols where they belong: all passed');
