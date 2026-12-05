// The keyboard shortcuts (hub/js/keys.js) in Node: which press is which shortcut on a Mac and elsewhere, what counts
// while typing, the flyout's keys, how each is written, and ⌘ and ⇧ tapped together.
//   node test/keys.mjs
import { SHORTCUTS, FLYOUT_KEYS, GONE, goneSays, shortcutOf, flyoutKeyOf, keyLabel, chordTap, pressed, countsTyping, TOUCH, SCOPES, scopeOf } from '../js/keys.js';
let n = 0, bad = 0;
const check = (ok, what) => { n++; if (!ok) { bad++; console.log('FAIL  ' + what); } };
const ev = (code, mods = {}, key = '') => ({ code, key: key || (code.startsWith('Key') ? code.slice(3).toLowerCase() : code.startsWith('Digit') ? code.slice(5) : code), metaKey: false, ctrlKey: false, altKey: false, shiftKey: false, ...mods });
const meta = { metaKey: true }, ctrl = { ctrlKey: true }, alt = { altKey: true };

// A Mac: ⌘ is the modifier.
check(shortcutOf(ev('KeyO', meta), true) === 'nav', '⌘O opens the way around');
check(shortcutOf(ev('KeyO', ctrl), true) === null, 'Ctrl+O on a Mac is not ⌘O');
check(shortcutOf(ev('Digit1', meta), true) === 'searchMode' && shortcutOf(ev('Digit2', meta), true) === 'listMode', '⌘1 Search mode, ⌘2 the list');
check(shortcutOf(ev('Digit1', alt, '¡'), true) === 'searchMode', '⌥1 too, by the key, whatever it types (¡)');
check(shortcutOf(ev('Digit3', meta), true) === 'tags' && shortcutOf(ev('Digit7', meta), true) === 'music' && shortcutOf(ev('Digit8', meta), true) === 'themes', '⌘3 tags, ⌘7 music, ⌘8 themes');
check(shortcutOf(ev('Comma', meta, ','), true) === 'settings', '⌘, the settings');
check(shortcutOf(ev('KeyN', ctrl), true) === 'notes' && shortcutOf(ev('KeyN', meta), true) === null, 'Ctrl+N the notes on a Mac, ⌘N left to the browser');
check(shortcutOf(ev('Equal', meta, '='), true) === 'zoomIn' && shortcutOf(ev('Equal', { ...meta, shiftKey: true }, '+'), true) === 'zoomIn' && shortcutOf(ev('NumpadAdd', meta, '+'), true) === 'zoomIn', '⌘= and ⌘+ (shifted, and the pad\'s) larger');
check(shortcutOf(ev('Minus', meta, '-'), true) === 'zoomOut' && shortcutOf(ev('Digit0', meta), true) === 'zoomReset', '⌘− smaller, ⌘0 back');
check(shortcutOf(ev('Numpad0', ctrl, '0'), false) === 'zoomReset' && shortcutOf(ev('Numpad0', ctrl, 'Insert'), false) === null && shortcutOf(ev('Numpad0', ctrl, 'Insert'), false, true) === null, 'the pad\'s 0 is ⌘0, but with NumLock off it is Insert, and Ctrl+Insert copies');
check(shortcutOf(ev('Tab', ctrl, 'Tab'), true) === 'nextTab' && shortcutOf(ev('Tab', { ...ctrl, shiftKey: true }, 'Tab'), true) === 'prevTab', 'Ctrl+Tab and Ctrl+⇧Tab step through the tabs');
check(shortcutOf(ev('BracketRight', alt, '‘'), true) === 'nextTab' && shortcutOf(ev('BracketLeft', alt, '“'), true) === 'prevTab', '⌥] and ⌥[ too');
check(shortcutOf(ev('Space', { ...meta, shiftKey: true }, ' '), true) === 'apps' && shortcutOf(ev('Space', alt, ' '), true) === null, '⌘⇧Space the apps, and only it (⌥Space types a space; asked)');
check(shortcutOf(ev('Space', meta, ' '), true) === null, '⌘Space alone is not taken (Spotlight\'s)');
{ const ctrl = { ctrlKey: true };
  check(shortcutOf(ev('KeyW', ctrl, 'w'), true) === 'closeTab' && shortcutOf(ev('KeyW', ctrl, 'w'), true, true) === 'closeTab', 'the Mac\'s Control+W closes the tab, also while typing (it types nothing)');
  check(shortcutOf(ev('KeyW', meta, 'w'), true) === 'closeTab', '⌘W closes the tab too, where the browser gives it to the page (an installed window)');
  check(goneSays('close', false).includes('Alt+W') && keyLabel('ctrl+w', true) === '⌃W' && keyLabel('ctrl+w', false) === 'Ctrl+W', 'Ctrl+W written for each, Alt+W said where the browser keeps it'); }
check(shortcutOf(ev('Backslash', alt, '«'), true) === 'otherSide' && shortcutOf(ev('KeyW', alt, '∑'), true) === 'closeTab' && shortcutOf(ev('KeyW', { ...alt, shiftKey: true }, '„'), true) === 'closeRight', '⌥\\ other side, ⌥W close, ⌥⇧W close the right');
check(shortcutOf(ev('Slash', { shiftKey: true }, '?'), true) === 'help', '? the list');
// ⌘⇧> and ⌘⇧< (5 December 2026, asked): by the keys' places with Shift; ⌘. and ⌘, as they were; ⌘9 what is on the device.
check(shortcutOf(ev('Period', { ...meta, shiftKey: true }, '>'), true) === 'tabRight' && shortcutOf(ev('Comma', { ...meta, shiftKey: true }, '<'), true) === 'tabMain', '⌘⇧> the tab to the right, ⌘⇧< to the main pane');
check(shortcutOf(ev('Period', meta, '.'), true) === 'readFull' && shortcutOf(ev('Comma', meta, ','), true) === 'settings', '⌘. and ⌘, are still the full screen and the settings');
check(shortcutOf(ev('Period', { ...ctrl, shiftKey: true }, '>'), false) === 'tabRight' && shortcutOf(ev('Comma', { ...ctrl, shiftKey: true }, '<'), false) === 'tabMain' && shortcutOf(ev('Period', { ...ctrl, shiftKey: true }, '>'), false, true) === 'tabRight', 'Ctrl+Shift+> and Ctrl+Shift+< elsewhere, from a box too');
check(shortcutOf(ev('Period', { ...alt, shiftKey: true }, '˘'), true) === null && shortcutOf(ev('Period', { ...meta, shiftKey: true, altKey: true }, '>'), true) === null, 'not with ⌥');
check(keyLabel('mod+shift+.', true) === '⌘⇧>' && keyLabel('mod+shift+,', true) === '⌘⇧<' && keyLabel('mod+shift+.', false) === 'Ctrl+Shift+>' && keyLabel('mod+.', true) === '⌘.', 'written ⌘⇧> and ⌘⇧<, as asked');
check(scopeOf('tabRight') === 'pane' && scopeOf('tabMain') === 'pane' && scopeOf('kept') === 'global', 'the two act on the pane in focus; what is on the device, anywhere');
check(shortcutOf(ev('Digit9', meta), true) === 'kept' && shortcutOf(ev('Digit9', alt, 'ª'), true) === 'kept' && shortcutOf(ev('Digit9', ctrl), false) === 'kept' && shortcutOf(ev('Digit9', alt, 'ª'), true, true) === null, '⌘9 and ⌥9 what is on this device (⌥9 types in a box on a Mac)');
check(/9/.test(goneSays('tab', true)) && /Ctrl\+9/.test(goneSays('tab', false)), 'and why ⌘9 may not reach the page in a browser\'s tab');
check(shortcutOf(ev('KeyO', { ...meta, shiftKey: true }), true) === null && shortcutOf(ev('KeyO', { ...meta, altKey: true }), true) === null, 'a modifier not named is not the shortcut');

// Elsewhere: Ctrl is the modifier.
check(shortcutOf(ev('KeyO', ctrl), false) === 'nav' && shortcutOf(ev('KeyO', meta), false) === null, 'Ctrl+O on Windows and Linux; the Windows key is not it');
check(shortcutOf(ev('Digit1', ctrl), false) === 'searchMode' && shortcutOf(ev('Digit1', alt), false) === 'searchMode', 'Ctrl+1 and Alt+1');
check(shortcutOf(ev('KeyN', alt), false) === 'notes' && shortcutOf(ev('KeyN', ctrl), false) === 'notes', 'Alt+N the notes (Ctrl+N where the page is given it)');

// Typing in a box: ⌘ keys, Ctrl+Tab, and away from a Mac the Alt keys (which type nothing there).
check(shortcutOf(ev('KeyO', meta), true, true) === 'nav' && shortcutOf(ev('Equal', meta, '='), true, true) === 'zoomIn', 'while typing ⌘O and ⌘+ still work');
check(shortcutOf(ev('Slash', { shiftKey: true }, '?'), true, true) === null && shortcutOf(ev('Digit1', alt, '¡'), true, true) === null && shortcutOf(ev('KeyN', ctrl), true, true) === null, 'while typing on a Mac, ?, ⌥1 and Ctrl+N type (Ctrl+N is a line down in a Mac\'s text)');
check(shortcutOf(ev('BracketRight', alt, '‘'), true, true) === null && shortcutOf(ev('BracketRight', alt, ']'), false, true) === 'nextTab' && shortcutOf(ev('Digit2', alt), false, true) === 'listMode', 'while typing elsewhere, Alt+] and Alt+2 still work (on a Mac ⌥] types ‘)');
check(shortcutOf(ev('BracketRight', { ctrlKey: true, altKey: true }, ']'), false, true) === null && shortcutOf(ev('Digit2', { ctrlKey: true, altKey: true }, '²'), false, true) === null, 'AltGr (Ctrl+Alt), which types, is no shortcut');
check(shortcutOf(ev('Tab', ctrl, 'Tab'), true, true) === 'nextTab' && shortcutOf(ev('Tab', ctrl, 'Tab'), false, true) === 'nextTab', 'Ctrl+Tab (it types nothing) steps through the tabs from a box too');
check(shortcutOf(ev('Slash', { shiftKey: true }, '?'), false, true) === null && shortcutOf(ev('KeyN', ctrl), false, true) === null, 'while typing elsewhere, ? types and Ctrl+N is left alone');
check(countsTyping('alt+]', false) && !countsTyping('alt+]', true) && countsTyping('mod+o', true) && !countsTyping('?', false), 'what counts while typing, said once (countsTyping)');

// The flyout.
check(flyoutKeyOf(ev('Enter', {}, 'Enter'), true) === 'enter' && flyoutKeyOf(ev('Enter', { shiftKey: true }, 'Enter'), true) === null, 'Enter highlights; ⇧Enter is not it');
check(flyoutKeyOf(ev('ArrowRight', {}, 'ArrowRight'), true) === 'next' && flyoutKeyOf(ev('ArrowLeft', {}, 'ArrowLeft'), true) === 'prev' && flyoutKeyOf(ev('ArrowRight', { shiftKey: true }, 'ArrowRight'), true) === null, '→ and ← choose a colour; ⇧→ (the selection\'s) is not');
check(['KeyA', 'KeyN'].every((c) => flyoutKeyOf(ev(c), true) === 'note') && flyoutKeyOf(ev('Tab', {}, 'Tab'), true) === 'note' && flyoutKeyOf(ev('KeyN', ctrl), true) === 'note', 'A, N, Tab and Ctrl+N write a note');
check(flyoutKeyOf(ev('Tab', { shiftKey: true }, 'Tab'), true) === null && flyoutKeyOf(ev('KeyA', meta), true) === null, '⇧Tab and ⌘A are not');
check(flyoutKeyOf(ev('KeyV'), true) === 'voice' && flyoutKeyOf(ev('KeyV', meta), true) === null, 'V records; ⌘V pastes');
check(flyoutKeyOf(ev('Escape', {}, 'Escape'), true) === 'away', 'Escape puts it away');

// How keys are written.
check(keyLabel('mod+shift+space', true) === '⌘⇧Space' && keyLabel('mod+shift+space', false) === 'Ctrl+Shift+Space', 'written for a Mac and for the rest');
check(keyLabel('alt+\\', true) === '⌥\\' && keyLabel('mod+,', false) === 'Ctrl+,' && keyLabel('?', true) === '?', 'and the odd ones');
check(SHORTCUTS.every((s) => s.keys.length && s.says && (!s.gone || GONE[s.gone])), 'every shortcut has keys, words, and its reason where a key may be kept');
check(Object.values(GONE).every((g) => g.mac && g.other) && !/[⌘⌥⇧]/.test(SHORTCUTS.filter((x) => x.gone).map((x) => goneSays(x.gone, false)).join('')), 'each reason said for a Mac and, with no ⌘ ⌥ ⇧ in it, for the rest');
check(SHORTCUTS.filter((x) => x.gone && x.keys.some((k) => k.startsWith('alt+') && !countsTyping(k, true))).every((x) => /while typing/.test(goneSays(x.gone, true))), 'a Mac reason that offers an ⌥ key says it is not taken while typing');
check(new Set(SHORTCUTS.map((s) => s.id)).size === SHORTCUTS.length, 'every shortcut once');
for (const mac of [true, false]) {   // no two shortcuts on the same key
  const seen = new Map();
  for (const s of SHORTCUTS) for (const k of s.keys) { const w = keyLabel(k, mac); check(!seen.has(w) || seen.get(w) === s.id || (!mac && (w === 'Ctrl+N')), `${w} is one shortcut only (${seen.get(w)}, ${s.id})`); seen.set(w, s.id); }
}
check(FLYOUT_KEYS.filter((k) => k.hint).map((k) => k.hint).join('') === '↵→AV', 'the flyout\'s letters');
check(pressed(ev('Minus', { ...meta, shiftKey: true }, '_'), 'mod+-', true) === false, '⌘⇧− (an underscore) is not smaller');

// ⌘ and ⇧ tapped together.
const t = chordTap(true), at = (e, ms) => ({ ...e, timeStamp: ms });
const down = (key, ms, mods) => t.down(at({ key, code: key, ...mods }, ms)), up = (key, ms, mods) => t.up(at({ key, code: key, ...mods }, ms));
down('Meta', 0, { metaKey: true }); down('Shift', 40, { metaKey: true, shiftKey: true }); up('Shift', 150, { metaKey: true }); check(up('Meta', 200, {}) === true, '⌘ and ⇧ pressed and let go: the settings');
down('Meta', 0, { metaKey: true }); down('Shift', 40, { metaKey: true, shiftKey: true }); down('Digit4', 60, { metaKey: true, shiftKey: true }); up('Shift', 900, { metaKey: true }); check(up('Meta', 950, {}) === false, '⌘⇧4 is not it where the page is given the 4');
// What a page cannot tell apart: the system takes the 3 of ⌘⇧3 (a picture of the screen) and the page is given only ⌘ and ⇧,
// which is a tap. So the tap can be turned off (app.js, tapOn: off to begin with away from a Mac, where Ctrl+Shift alone
// switches the keyboard's layout).
down('Meta', 0, { metaKey: true }); down('Shift', 80, { metaKey: true, shiftKey: true }); up('Shift', 350, { metaKey: true }); check(up('Meta', 420, {}) === true, '⌘⇧3 with its 3 taken by the system looks like a tap (why it can be turned off)');
down('Meta', 0, { metaKey: true }); down('Shift', 40, { metaKey: true, shiftKey: true }); up('Shift', 900, { metaKey: true }); check(up('Meta', 950, {}) === false, 'held a long time is not it');
down('Meta', 0, { metaKey: true }); check(up('Meta', 100, {}) === false, '⌘ alone is not it');
down('Shift', 0, { shiftKey: true }); check(up('Shift', 100, {}) === false, '⇧ alone is not it');
const w = chordTap(false); w.down({ key: 'Control', timeStamp: 0, ctrlKey: true }); w.down({ key: 'Shift', timeStamp: 30, ctrlKey: true, shiftKey: true }); w.up({ key: 'Control', timeStamp: 120, shiftKey: true }); check(w.up({ key: 'Shift', timeStamp: 160 }) === true, 'Ctrl and Shift elsewhere, let go in any order');

check(shortcutOf(ev('Digit4', ctrl), false) === 'fullscreen' && shortcutOf(ev('KeyW', ctrl), false, true) === 'closeTab', 'Ctrl+4 full screen and Ctrl+W close the active tab, including while typing');
// The page's own full screen (25 November 2026, asked: "ctrl . (cmd period)"): ⌘. or Ctrl+., the window's full screen staying Ctrl+4.
check(shortcutOf(ev('Period', ctrl), false) === 'readFull' && shortcutOf(ev('Period', meta), true) === 'readFull' && shortcutOf(ev('Period', ctrl), false, true) === 'readFull' && keyLabel('mod+.', true) === '⌘.' && keyLabel('mod+.', false) === 'Ctrl+.', 'Ctrl+. (⌘. on a Mac) is the page\'s full screen, also while typing');
// Back (24 November 2026, asked: "ctrl <- arrow"): Ctrl+← and Alt+← (⌃← and ⌥← on a Mac), never while typing.
{ const L = (m) => ev('ArrowLeft', m, 'ArrowLeft');
  check(shortcutOf(L(ctrl), false) === 'back' && shortcutOf(L(alt), false) === 'back', 'Ctrl+← and Alt+← go back');
  check(shortcutOf(L(ctrl), true) === 'back' && shortcutOf(L(alt), true) === 'back' && shortcutOf(L(meta), true) === null, '⌃← and ⌥← on a Mac; ⌘← (the line\'s start) is left alone');
  check(shortcutOf(L(ctrl), false, true) === null && shortcutOf(L(alt), false, true) === null && shortcutOf(L(alt), true, true) === null, 'while typing the arrow is the box\'s (a word to the left)');
  check(shortcutOf(L({ ...ctrl, shiftKey: true }), false) === null && shortcutOf(L({ ctrlKey: true, altKey: true }), false) === null && shortcutOf(L({}), false) === null, 'Ctrl+⇧← (selecting), Ctrl+Alt+← and ← alone are not back');
  check(keyLabel('ctrl+arrowleft', false) === 'Ctrl+←' && keyLabel('ctrl+arrowleft', true) === '⌃←' && keyLabel('alt+arrowleft', true) === '⌥←', 'written Ctrl+←, ⌃← and ⌥←'); }
const missing = SHORTCUTS.filter((k) => !TOUCH[k.id]).map((k) => k.id), stray = Object.keys(TOUCH).filter((id) => !SHORTCUTS.some((k) => k.id === id));
check(!missing.length && !stray.length, `every shortcut says its way on a phone, and only shortcuts do (${missing.concat(stray).join(', ') || 'all there'})`);
// Which pane each acts on (28 November 2026): every shortcut in one scope, and the two that move the focus.
{ const all = Object.values(SCOPES).flat(), unscoped = SHORTCUTS.filter((s) => !s.scope).map((s) => s.id);
  check(!unscoped.length && all.length === SHORTCUTS.length && new Set(all).size === all.length, `every shortcut in exactly one scope (${unscoped.join(', ') || 'all there'})`);
  check(all.every((id) => SHORTCUTS.some((s) => s.id === id)), 'the scopes name only shortcuts');
  const L = (m) => ev('ArrowLeft', m), R = (m) => ev('ArrowRight', m), as = { altKey: true, shiftKey: true };
  for (const mac of [true, false]) check(shortcutOf(L(as), mac) === 'focusMain' && shortcutOf(R(as), mac) === 'focusRight', `${mac ? '⌥⇧' : 'Alt+Shift+'}← and → move the focus between the panes`);
  check(shortcutOf(L(as), false, true) === null && shortcutOf(R(as), true, true) === null, 'not while typing, where they select by a word');
  check(shortcutOf(L({ altKey: true }), false) === 'back', 'Alt+← alone is still back');
  check(keyLabel('alt+shift+arrowright', true) === '⌥⇧→' && keyLabel('alt+shift+arrowleft', false) === 'Alt+Shift+←', 'written ⌥⇧→ and Alt+Shift+←');
  check(scopeOf('closeTab') === 'pane' && scopeOf('back') === 'pane' && scopeOf('settings') === 'global', 'close and back act on the pane in focus, the settings anywhere'); }
// A voice memo and the "+" menu (28 November 2026, asked: "cmd v for voice memo, cmd I to add"): ⌘V and ⌘I outside a box
// of text only (in one they paste and set italics), ⌥V and ⌥I beside them.
{ const V = (m) => ev('KeyV', m), I = (m) => ev('KeyI', m);
  check(shortcutOf(V(meta), true) === 'memo' && shortcutOf(V(ctrl), false) === 'memo' && shortcutOf(I(meta), true) === 'add' && shortcutOf(I(ctrl), false) === 'add', '⌘V (Ctrl+V) a voice memo, ⌘I (Ctrl+I) the "+" menu');
  check(shortcutOf(V(meta), true, true) === null && shortcutOf(V(ctrl), false, true) === null, 'never while typing: ⌘V pastes there');
  check(shortcutOf(I(meta), true, true) === null && shortcutOf(I(ctrl), false, true) === null, 'never while typing: ⌘I is italics there');
  check(shortcutOf(V(alt), true) === 'memo' && shortcutOf(I(alt), true) === 'add' && shortcutOf(V(alt), true, true) === null && shortcutOf(I(alt), true, true) === null, '⌥V and ⌥I on a Mac, outside a box (⌥ types in one)');
  check(shortcutOf(V(alt), false, true) === 'memo' && shortcutOf(I(alt), false, true) === 'add', 'Alt+V and Alt+I elsewhere, in a box too');
  check(shortcutOf(V({ ...meta, shiftKey: true }), true) === null && shortcutOf(V(ctrl), true) === null && shortcutOf(V(), true) === null, 'not ⌘⇧V (paste as plain text), not the Mac\'s Control+V, not V alone');
  check(flyoutKeyOf(V(), true) === 'voice' && flyoutKeyOf(V(meta), true) === null, 'V alone is still the flyout\'s memo on a highlight');
  check(scopeOf('memo') === 'global' && scopeOf('add') === 'global' && goneSays('paste', true) && goneSays('italic', false), 'both act anywhere, and say why not in a box');
  check(keyLabel('mod+v', true) === '⌘V' && keyLabel('alt+i', false) === 'Alt+I', 'written ⌘V and Alt+I');
  // Dvorak: C is typed at I's place and K at V's. Copy and the search stay theirs.
  check(shortcutOf(ev('KeyI', meta, 'c'), true) === null && shortcutOf(ev('KeyI', ctrl, 'c'), false) === null, 'on a layout with C at I\'s place, ⌘C is copy, never the "+" menu');
  check(shortcutOf(ev('KeyV', meta, 'k'), true) !== 'memo' && shortcutOf(ev('KeyV', ctrl, 'k'), false) !== 'memo', 'on a layout with K at V\'s place, ⌘K is never the memo');
  check(shortcutOf(ev('KeyV', alt, '√'), true) === 'memo' && shortcutOf(ev('KeyI', alt, 'ˆ'), true) === 'add' && shortcutOf(ev('KeyV', meta, 'м'), true) === 'memo', '⌥V types √ on a Mac and is still the memo; a layout with no Latin letter there goes by the key\'s place'); }
// The Inbox and Home (30 November 2026, asked: "Cmd shift I to jump to Inbox page, cmd shift H to jump to home page"):
// ⌘⇧I ⌘⇧H (Ctrl+Shift elsewhere), with ⌥⇧I ⌥⇧H beside them where the browser keeps the first (its developer tools).
{ const I = (m) => ev('KeyI', { ...m, shiftKey: true }, 'I'), H = (m) => ev('KeyH', { ...m, shiftKey: true }, 'H');
  check(shortcutOf(I(meta), true) === 'inbox' && shortcutOf(I(ctrl), false) === 'inbox' && shortcutOf(H(meta), true) === 'home' && shortcutOf(H(ctrl), false) === 'home', '⌘⇧I (Ctrl+Shift+I) the Inbox, ⌘⇧H (Ctrl+Shift+H) Home');
  check(shortcutOf(I(alt), true) === 'inbox' && shortcutOf(H(alt), false) === 'home' && shortcutOf(I(alt), false, true) === 'inbox' && shortcutOf(H(alt), true, true) === null, '⌥⇧I and ⌥⇧H, in a box too away from a Mac (⌥ types on one)');
  check(shortcutOf(I(meta), true, true) === 'inbox' && shortcutOf(H(ctrl), false, true) === 'home', 'they count while typing: ⌘⇧I is no box\'s key');
  check(shortcutOf(ev('KeyI', meta, 'i'), true) === 'add' && shortcutOf(ev('KeyH', meta, 'h'), true) === null && shortcutOf(I(ctrl), true) === null, '⌘I alone is still "+", ⌘H nothing (the Mac hides the window), not the Mac\'s Control');
  check(scopeOf('inbox') === 'pane' && scopeOf('home') === 'pane' && TOUCH.inbox && TOUCH.home && goneSays('devtools', false) && goneSays('homeKey', true), 'both open in the pane in focus, have a phone way and say why the browser may keep them');
  check(keyLabel('mod+shift+i', true) === '⌘⇧I' && keyLabel('mod+shift+h', false) === 'Ctrl+Shift+H', 'written ⌘⇧I and Ctrl+Shift+H'); }
console.log(bad ? `${bad} of ${n} failed` : `all ${n} passed`);
process.exitCode = bad ? 1 : 0;
