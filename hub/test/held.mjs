// What is held at an end of a bar while the rest scrolls under it covers what is under it (5 December 2026, asked: the
// tab bar's "to the right →" "shouldnt be fighting with tab names, it should overlay cleanly and block whats behind it
// from view"; REVIEW.md 258). A quick check, no server and no browser: what the stylesheet says. Seen drawn in Chromium
// by hand, on every look named in REVIEW.md.
import { readFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';

const html = readFileSync(join(dirname(fileURLToPath(import.meta.url)), '..', 'index.html'), 'utf8');
let failed = 0;
const check = (ok, what) => { console.log(`${ok ? 'ok  ' : 'FAIL'}  ${what}`); if (!ok) failed++; };
const rule = (start) => { const at = html.indexOf(start); return at < 0 ? '' : html.slice(at, html.indexOf('}', at) + 1); };
const solid = 'linear-gradient(var(--shade), var(--shade)), var(--paper)';   // the bar's colour over the paper: --shade alone is see-through in Sun Sound and Your colour

const ends = rule('  .tabs > :is(button.back, button.split, button.newTab, .rightActs) {');
check(ends.includes(`background: ${solid}`), 'the tab bar\'s held ends (back, "to the right →", + and the right pane\'s two) have the bar\'s colour over the paper');
check(/z-index: 2/.test(ends) && /box-shadow: inherit/.test(ends) && /border-radius: 0/.test(ends), 'they lie over the tabs, carry the line of the pane in focus and have square corners');
const soft = rule('  :root[data-edges="soft"] .tabs > :is(button.back, button.split, button.newTab, .rightActs) { background:');
check(soft.includes(solid) && soft.includes('var(--groove)'), 'with soft edges too, the bar\'s seam over that ground');
check(/\.tabs > button:not\(\.back, \.split, \.newTab\)/.test(rule('  :root[data-edges="soft"] :is(.file button, .tab button,')), 'soft edges take the ground from the bar\'s other buttons only');
check(!/:root\[data-edges="soft"\] \.tabs > button:is\([^)]*\.back[^)]*\) \{[^}]*background: none/.test(html), 'and no rule of soft edges gives back or + no ground');
const others = rule('  :is(#tree .sect.up > details[open] > summary, #tree .nextPin,');
check(others.includes(solid) && others.includes('#mobileBar #mTabN') && others.includes('#organize .orgHead'), 'the file list\'s pinned lines, Organize\'s heading and the small counts likewise');
const phone = html.slice(html.indexOf('    #composer { left: 0; bottom: 0; width: 100%;')).split('\n')[0];
check(/background: var\(--paper\); -webkit-backdrop-filter: none; backdrop-filter: none;/.test(phone), 'a phone\'s note box, at the screen\'s foot, is not see-through');

console.log(failed ? `\n${failed} FAILED` : '\nheld ends: all passed');
process.exit(failed ? 1 : 0);
