// The bar at the foot of a phone's document (2 December 2026, asked: "reduce the height of that bar and move it to the
// bottom, above the text input but under the thunderbolt quick action menu"; seatLow in app.js, body.barLow in
// index.html). A quick check, no server and no browser: what the page is made of. The browser suite's "phone bar" and
// test:offline's "qbar" check it drawn.
import { readFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';

const hub = join(dirname(fileURLToPath(import.meta.url)), '..');
const html = readFileSync(join(hub, 'index.html'), 'utf8'), app = readFileSync(join(hub, 'app.js'), 'utf8');
let failed = 0;
const check = (ok, what) => { console.log(`${ok ? 'ok  ' : 'FAIL'}  ${what}`); if (!ok) failed++; };

// Moved into the note box, a form: a button there with no type is a submit button, and Enter in the box would press
// the first of them (back) instead of saving the note.
const bar = /<header id="mobileBar">([\s\S]*?)<\/header>/.exec(html)?.[1] || '';
const buttons = [...bar.matchAll(/<button\b[^>]*>/g)].map((m) => m[0]);
const untyped = buttons.filter((b) => !/\btype="button"/.test(b)).map((b) => /id="([^"]+)"/.exec(b)?.[1] || b);
check(buttons.length >= 7 && !untyped.length, `every button of the bar is type="button" (${buttons.length}; without: ${untyped.join(', ') || 'none'})`);
const made = [...app.matchAll(/\$\('mobileBar'\)\.(?:append|prepend)\(/g)].length;
check(!/mobileBar[^\n]*\.append\(\s*el\('button'/.test(app), `nothing adds a button with no type to the bar by code (${made} append(s) of its own buttons)`);

// Where it goes: after the quick row (⚡'s), so over the idle line; back to the top of #app anywhere else.
const seat = /function seatLow\(\) \{([\s\S]*?)\n\}/.exec(app)?.[1] || '';
check(/quickRow\.after\(bar\)/.test(seat) && /\$\('app'\)\.prepend\(bar\)/.test(seat), 'seatLow puts the bar after the quick row, or back first in #app');
for (const c of ['phone.matches', "'fullable'", "'bare'", "'lightbox'", "display !== 'none'"]) check(seat.includes(c), `only on a phone's document with the bars out and the note box there: ${c}`);
check(/function seatBar\(\) \{\s*seatLow\(\);/.test(app), 'seatBar seats it first, so every redraw of the quick row (paintBare, chrome, the note box idle or busy) does');
check(/barLow/.test(/function placeFind\(\) \{[\s\S]*?\n\}/.exec(app)?.[0] || ''), 'find in the page goes under the toggle and ⚡ while the bar is at the foot');

// Lower, and a phone's alone: its rules only inside the phone's media query.
const phone = '@media (max-width: 760px), (pointer: coarse) and (max-height: 500px) {';
const rules = [...html.matchAll(/^\s*body\.barLow[^{]*\{[^}]*\}/gm)];
const inPhone = rules.every((m) => { const at = html.lastIndexOf('@media', m.index); return html.startsWith(phone, at); });
check(rules.length >= 3 && inPhone, `its rules (${rules.length}) are a phone's alone: a computer is unchanged`);
const btn = rules.map((m) => m[0]).find((r) => /#mobileBar button/.test(r)) || '';
const h = +(/min-height:\s*(\d+)px/.exec(btn)?.[1] || 0), plainH = +(/^\s*#mobileBar button \{[^}]*min-height:\s*(\d+)px/m.exec(html)?.[1] || 0);
check(h >= 24 && h < plainH, `its buttons are lower than the top bar's (${h} px, from ${plainH}), never under 24 px to press (REVIEW.md 70)`);
check(/body\.barLow #composer #mobileBar \{[^}]*flex: 0 0 100%/.test(html), 'a line of its own in the note box');
check(/#mWhere:not\(\[hidden\]\)/.test(rules.map((m) => m[0]).join('\n')), 'a PDF\'s page beside the title only when there is one (never over [hidden])');

// The quick row's buttons centred (2 December 2026, asked), by auto margins, so a row wider than the screen still
// scrolls from its first button.
check(/#composer\.idle #quickRow::before \{ margin-left: auto;/.test(html) && /#composer\.idle #quickRow::after \{ margin-right: auto;/.test(html) && !/#quickRow \{[^}]*justify-content: center/.test(html), 'the quick row is centred by auto margins at its ends, never justify-content: center (which cuts a wide row\'s first buttons off)');

// Find in this page and the search told apart (2 December 2026, asked): "find" the word, wherever it is; the magnifier
// only for the search of the hub; with the bar's own "find" by it, the quick row's is not shown as well.
const seatBarBody = /function seatBar\(\) \{([\s\S]*?)\n\}/.exec(app)?.[1] || '';
check(seatBarBody.split("find.textContent = 'find'").length === 3 && !/SEEK_ICON/.test(seatBarBody), 'the bar\'s find is the word "find", in the bar or in the row');
check(/if \(id === 'find'\) b\.textContent = 'find'/.test(app), 'the quick row\'s find is the word too');
check(/body:not\(\.qbar\) #quickRow \[data-key="find"\] \{ display: none/.test(html), 'with the bar\'s find in the bar, the row has no second one');

// The contents button, its list and the cover beside it at the foot's right while the bar is there (2 December 2026, asked).
for (const id of ['tocBtn', 'coverBtn', 'dial']) check(new RegExp(`body\\.barLow #${id} \\{ top: auto; bottom: calc\\(var\\(--note-room`).test(html), `#${id} sits over the page above the note box, at the right`);

// One button to get around, in its last form, and a switch to the other form on each panel (2 December 2026, asked).
check(/files\.innerHTML = on \? SEEK_ICON : '☰'/.test(app), 'the one button is the magnifier in Search mode and ☰ with the list (applySeek, from view.nav, kept)');
check(/seekToList\.onclick = \(\) => setNav\('list'\)/.test(app) && /seekSettings\.before\(seekToList\)/.test(app), 'the search has a button to the file list');
check(/sideToSeek\.onclick = \(\) => setNav\('search'\)/.test(app) && /\$\('settingsBtn'\)\.before\(sideToSeek\)/.test(app), 'the file list has a button to the search');
check(/function setNav\(to\) \{[\s\S]*?store\.set\('view', view\)/.test(app), 'the form chosen is kept (view.nav, stored)');

if (failed) { console.log(`\n${failed} failed`); process.exit(1); }
console.log('\nphone bar at the foot: all passed');
