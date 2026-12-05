// The reader's keyboard shortcuts (22 November 2026, asked): which key does what, how each is written for this
// computer, and which press a keydown is. Nothing of the reader in it: app.js does what each one names (`runKey`), and
// the list it draws (`showKeys`, the "?" dialog) and the flyout's letters come from here, so the keys are said in one
// place. `npm run test:keys`.
//
// `mod` is ⌘ on a Mac and Ctrl elsewhere. Keys are matched by where they are on the keyboard (`code`), not by what they
// type, so ⌥ on a Mac (which types ¡ ™ £ …) and another keyboard layout's letters press the same shortcut.
//
// Some of the keys asked for are the system's or the browser's and never reach a page: ⌘Tab and ⌘Space (macOS),
// ⌘1 to ⌘9 in a browser's tab (they choose its tabs), Ctrl+N and Ctrl+Tab in a browser's tab on Windows and Linux.
// Each such shortcut has a second key that any page is given (`alt`), said beside it; and where a key is the browser's
// only in a tab, an installed hub (its own window, with no tabs) has it too. `gone` says which, for the list.

// [id, keys, what it does, (note for the list)]. A key: modifiers joined by "+", then the key ("mod+shift+space").
//
// Which pane a key acts on (28 November 2026, asked: "some shortcuts effect the 'focused' one but it seems like the
// focus is accidental"): `SCOPES` below says, for every shortcut, whether it moves the focus between the two panes
// (`focus`), acts on the pane in focus (`pane`: its tab, its document, its back trail) or on the whole reader whatever
// is in focus (`global`). The pane in focus is app.js's `state.active`, and only a press in a pane, a Tab into it,
// a key of `focus`, a tab stepped to or something opened into it changes it (`focusPane`, "The pane in focus").
export const SHORTCUTS = [
  ['nav', ['mod+o'], 'Open or close the way around: the file list, or the search in Search mode'],
  ['searchMode', ['mod+1', 'alt+1'], 'Switch to Search mode (the search is the way around)', 'tab'],
  ['listMode', ['mod+2', 'alt+2'], 'Switch to the file list', 'tab'],
  ['tags', ['mod+3', 'alt+3'], 'Tag what is open, or put it in a collection', 'tab'],
  ['fullscreen', ['mod+4', 'alt+4'], 'Toggle full screen', 'tab'],
  ['readFull', ['mod+.'], 'Full screen for the page in front: the bars away, or back (not the window\'s: that is the one above)'],
  ['music', ['mod+7', 'alt+7'], 'Music', 'tab'],
  ['themes', ['mod+8', 'alt+8'], 'The look: themes (the arrows try each, Enter keeps it), the panes\' themes, high contrast, the typefaces and the text size', 'tab'],
  ['settings', ['mod+,', 'alt+,'], 'Settings, in either mode (also ⌘ and ⇧ tapped together on a Mac, Ctrl and Shift elsewhere, as set below)'],
  ['notes', ['ctrl+n', 'alt+n'], 'Open or close the notes on the right', 'ctrlN'],
  ['zoomIn', ['mod+='], 'Larger: a PDF\'s pages, or the text'],
  ['zoomOut', ['mod+-'], 'Smaller'],
  ['zoomReset', ['mod+0'], 'Back to the usual size'],
  ['back', ['ctrl+arrowleft', 'alt+arrowleft'], 'Back: the page this tab was on before (the tab bar\'s ‹; held down, the latest opened)', 'back'],
  ['nextTab', ['ctrl+tab', 'alt+]'], 'Next tab (through both panes; also with the tabs put away)', 'ctrlTab'],
  ['prevTab', ['ctrl+shift+tab', 'alt+['], 'Tab before', 'ctrlTab'],
  ['apps', ['mod+shift+space'], 'Apps, as cards: the arrows, then Enter opens one in a new tab (⇧Enter: on the right)', 'space'],
  ['otherSide', ['alt+\\'], 'Move the tab in front to the other pane (opens the right pane, or brings it back to the main one)'],
  // ⌘⇧> and ⌘⇧< (5 December 2026, asked: "shortcuts to move the focused tab to the other side, maybe cmd shift < or >"):
  // the way named, where ⌥\ goes to whichever side the tab is not on. By the keys' places (Period, Comma) with Shift,
  // so ⌘. (the page's full screen) and ⌘, (the settings) stay as they are. No browser has either.
  ['tabRight', ['mod+shift+.'], 'Move the tab in front to the right pane (opens it if it is shut)'],
  ['tabMain', ['mod+shift+,'], 'Move the tab in front back to the main pane'],
  ['closeTab', ['mod+w', 'ctrl+w', 'alt+w'], 'Close the tab in front; the last tab returns Home', 'close'],
  ['closeRight', ['alt+shift+w'], 'Close the right pane'],
  ['memo', ['mod+v', 'alt+v'], 'Record a voice memo: it starts at once (the microphone beside "+")', 'paste'],
  ['add', ['mod+i', 'alt+i'], 'Add: the "+" menu (files, a scan, a voice memo, a folder, a tag, a captured page); the arrows go through it, Enter picks', 'italic'],
  ['inbox', ['mod+shift+i', 'alt+shift+i'], 'The Inbox page, in the pane in focus', 'devtools'],
  ['home', ['mod+shift+h', 'alt+shift+h'], 'Home: the front page, in the pane in focus', 'homeKey'],
  // ⌘9 (5 December 2026, asked: "a shortcut to pull up whats on the device"): beside ⌘7 and ⌘8. (⌘⇧D, the letter, is
  // every browser's own: bookmarks, the reading list.)
  ['kept', ['mod+9', 'alt+9'], 'On this device: everything kept here and the room it takes (pressed again, put away)', 'tab'],
  ['focusMain', ['alt+shift+arrowleft'], 'Focus the main pane: the keys above that act on a pane act there'],
  ['focusRight', ['alt+shift+arrowright'], 'Focus the right pane'],
  ['find', ['mod+f'], 'Find in what is open'],
  ['search', ['mod+k', '/'], 'Search'],
  ['help', ['?'], 'These shortcuts'],
].map(([id, keys, says, gone]) => ({ id, keys, says, gone: gone || '' }));

// Where each shortcut acts (see above). Every shortcut has one (test:keys), and "?" lists them in these three groups.
export const SCOPES = {
  focus: ['focusMain', 'focusRight'],
  pane: ['back', 'nextTab', 'prevTab', 'otherSide', 'tabRight', 'tabMain', 'closeTab', 'tags', 'zoomIn', 'zoomOut', 'zoomReset', 'find', 'inbox', 'home'],
  global: ['nav', 'searchMode', 'listMode', 'fullscreen', 'readFull', 'music', 'themes', 'settings', 'notes', 'apps', 'closeRight', 'memo', 'add', 'kept', 'search', 'help'],
};
export const scopeOf = (id) => Object.keys(SCOPES).find((k) => SCOPES[k].includes(id)) || '';
for (const s of SHORTCUTS) s.scope = scopeOf(s.id);
export const SCOPE_SAYS = {
  focus: 'Which pane is in focus',
  pane: 'On the pane in focus (marked by the accent line over its tabs)',
  global: 'Anywhere, whichever pane is in focus',
};

// On a phone, with no keys (23 November 2026, asked: "the quick items that have shortcuts on their own quick button, in
// addition to the menus we already have"): how each is done there, listed by "?" on a touch screen. "the quick row" is
// the line of buttons over the note box while nothing is being written (app.js, quickRow; on a document, out once ⚡ at
// the page's top left is pressed). Every shortcut has one
// (test:keys), and a new one says its phone way here in the same commit.
export const TOUCH = {
  nav: '☰ at the top left, or a swipe in from the left edge',
  searchMode: 'Settings, "search to get around"',
  listMode: 'Settings, "search to get around" off',
  tags: '# on the note box: a highlight\'s tags, or with none what is open, and "Add to a collection…" under it',
  readFull: 'The first of the small things at the page\'s top left (documents open full screen)',
  fullscreen: 'The corners at the page\'s top left (documents open full screen)',
  music: '♪ in the quick row',
  themes: '◐ in the quick row: themes, panes, high contrast, typefaces, text size',
  settings: '⚙ in the quick row, or ☰ then the gear',
  notes: 'Notes at the top, the speech bubble in the quick row, or a swipe in from the right edge',
  zoomIn: 'A+ in ◐ (the quick row); a PDF is pinched',
  zoomOut: 'A− in ◐ (the quick row); a PDF is pinched',
  zoomReset: 'The size between A− and A+ in ◐',
  back: '‹ at the top left: in the top bar, or over the page while it is full screen',
  nextTab: '› in the quick row, or a swipe left on the page\'s title',
  prevTab: '‹ in the quick row, or a swipe right on the page\'s title',
  apps: '▦ in the quick row',
  otherSide: 'Not on a phone: one pane',
  tabRight: 'Not on a phone: one pane',
  tabMain: 'Not on a phone: one pane',
  closeTab: '× in the quick row, with Undo for a moment after',
  closeRight: 'Not on a phone: one pane',
  memo: 'The microphone beside "+": over the file list (☰), or at the foot of the search in Search mode',
  add: '"+": over the file list (☰), or at the foot of the search in Search mode',
  inbox: '"Inbox" in the file list (☰), or at the top of the search in Search mode',
  home: 'The hub\'s name at the top of the file list (☰)',
  kept: 'Settings, "everything on this device…"',
  focusMain: 'Not on a phone: one pane',
  focusRight: 'Not on a phone: one pane',
  find: 'The magnifier in the quick row (or at the top)',
  search: 'The magnifier at the top left in Search mode, or ☰',
  help: 'Settings, "keyboard shortcuts…"',
};

// Over the flyout (words selected, or a highlight pressed): what each key does there. Listed, and shown as small letters
// over its buttons on a computer (`hint`).
export const FLYOUT_KEYS = [
  { keys: ['enter'], says: 'Highlight in the colour in use (or the one chosen with the arrows)', hint: '↵' },
  { keys: ['arrowright', 'arrowleft'], says: 'Choose another colour', hint: '→' },
  { keys: ['a', 'n', 'tab', 'ctrl+n'], says: 'Write a note on it (the note box)', hint: 'A' },
  { keys: ['v'], says: 'A voice memo on it: records at once, once you have said yes the first time', hint: 'V' },
  { keys: ['escape'], says: 'Put the flyout away' },
];

// Why a key may never reach the page, said under it in the list: on a Mac (`mac`) and elsewhere (`other`), each with
// its own keys' names (`goneSays`).
export const GONE = {
  close: { mac: '⌘W is the browser\'s in a browser tab (it closes the tab or the window), never a page\'s; ⌃W (the Mac\'s Control key) always reaches the hub, and ⌥W too (not while typing in a box, where ⌥ types)',
    other: 'Ctrl+W is usually the browser\'s (it closes its tab or the window) and may never reach the hub: Alt+W' },
  tab: { mac: '⌘1 to ⌘9 choose a browser\'s tabs: in a browser tab use ⌥ and the number (not while typing in a box, where ⌥ types); the installed hub has both',
    other: 'Ctrl+1 to Ctrl+9 choose a browser\'s tabs: in a browser tab use Alt and the number; the installed hub has both' },
  ctrlN: { mac: '⌃ here is the Mac\'s Control key (⌘N is a new window); ⌥N too; neither while typing in a box (⌃N moves down a line, ⌥ types)',
    other: 'Ctrl+N is a new window on Windows and Linux: there, Alt+N' },
  ctrlTab: { mac: 'Ctrl+Tab is the browser\'s in a browser tab (⌘Tab is the Mac\'s own, never a page\'s): there, ⌥] and ⌥[ (not while typing in a box, where ⌥ types)',
    other: 'Ctrl+Tab is the browser\'s in a browser tab: there, Alt+] and Alt+[' },
  back: { mac: '⌃← is the Mac\'s own to begin with (Mission Control: a space to the left; it can be turned off in its Keyboard Shortcuts): ⌥← reaches the page; neither while typing in a box, where they move by a word',
    other: 'Not while typing in a box, where Ctrl+← moves by a word: Esc out of it, or press ‹' },
  paste: { mac: '⌘V pastes while typing in a box, as ever: there it is never the memo\'s. ⌥V too (not while typing in a box, where ⌥ types). Not from inside an app\'s page',
    other: 'Ctrl+V pastes while typing in a box, as ever: there it is never the memo\'s, and Alt+V is. Not from inside an app\'s page' },
  italic: { mac: '⌘I is italics while typing in a note, as ever: there it is never this. ⌥I too (not while typing in a box, where ⌥ types). Not from inside an app\'s page',
    other: 'Ctrl+I is italics while typing in a note, as ever: there it is never this, and Alt+I is. Not from inside an app\'s page' },
  // ⌘⇧I and ⌘⇧H (30 November 2026, asked: "Cmd shift I to jump to Inbox page, cmd shift H to jump to home page").
  devtools: { mac: 'Safari may keep ⌘⇧I for itself (Email This Page): there, ⌥⇧I (not while typing in a box, where ⌥ types)',
    other: 'Ctrl+Shift+I opens the developer tools in Chrome, Edge and Firefox, installed hub too, and never reaches the page: Alt+Shift+I' },
  homeKey: { mac: '⌘⇧H is the browser\'s Home in Chrome and Safari: the hub takes it where the browser lets it, and ⌥⇧H always (not while typing in a box, where ⌥ types)',
    other: 'Ctrl+Shift+H is the browser\'s in some (Firefox: its history): there, Alt+Shift+H' },
  space: { mac: '⌘Space is Spotlight\'s, never a page\'s: so ⌘⇧Space',
    other: 'Ctrl+Shift+Space, the same key as on a Mac, where Cmd+Space is Spotlight\'s' },
};
export const goneSays = (gone, mac) => GONE[gone]?.[mac ? 'mac' : 'other'] || '';

const CODES = { ',': 'Comma', '.': 'Period', '=': 'Equal', '-': 'Minus', '[': 'BracketLeft', ']': 'BracketRight', '\\': 'Backslash', '/': 'Slash', space: 'Space', tab: 'Tab', enter: 'Enter', escape: 'Escape', arrowright: 'ArrowRight', arrowleft: 'ArrowLeft' };
function parse(key) {
  if (key === '?' || key === '/') return { char: key };   // by what it types: "?" is a shifted key on most layouts, not all
  const parts = key.split('+'), last = parts.pop() || '+';
  const code = /^[a-z]$/.test(last) ? 'Key' + last.toUpperCase() : /^[0-9]$/.test(last) ? 'Digit' + last : CODES[last] || last;
  return { code, mod: parts.includes('mod'), ctrl: parts.includes('ctrl'), alt: parts.includes('alt'), shift: parts.includes('shift') };
}
// Whether a keydown is this key. On a Mac, `mod` is ⌘ and `ctrl` the Control key; elsewhere both are Ctrl. Every
// modifier not named must be up, except Shift for "mod+=" (the + is a shifted = on most keyboards) and the numeric pad.
export function pressed(e, key, mac) {
  const k = parse(key);
  if (k.char) return e.key === k.char && !e.metaKey && !e.ctrlKey && !e.altKey;
  const meta = !!e.metaKey, ctrl = !!e.ctrlKey;
  const wantMeta = mac ? k.mod : false, wantCtrl = mac ? k.ctrl : k.mod || k.ctrl;
  if (meta !== wantMeta || ctrl !== wantCtrl || !!e.altKey !== k.alt) return false;
  if (k.code === 'Equal') return e.code === 'Equal' || e.code === 'NumpadAdd' || e.key === '+' || e.key === '=';
  if (k.code === 'Minus') return (e.code === 'Minus' || e.code === 'NumpadSubtract' || e.key === '-') && !e.shiftKey;
  if (k.code === 'Digit0') return (e.code === 'Digit0' || (e.code === 'Numpad0' && e.key === '0')) && !e.shiftKey;   // the pad's 0 with NumLock off is Insert (Ctrl+Insert copies)
  // ⌘V and ⌘I are where paste and italics are; on a layout whose letter there is another (Dvorak: C is at I's place,
  // K at V's) the press is that letter's (copy, the search), never the memo or the "+".
  if (k.mod && (k.code === 'KeyV' || k.code === 'KeyI') && /^[a-z]$/i.test(e.key || '') && 'Key' + e.key.toUpperCase() !== k.code) return false;
  return e.code === k.code && !!e.shiftKey === k.shift;
}
// Whether a key counts while typing in a box of text: ⌘ (Ctrl) keys, Ctrl+Tab (it types nothing), and away from a
// Mac the Alt keys, which type nothing there (AltGr, which does, comes as Ctrl+Alt and is no shortcut). A letter or ?
// types; on a Mac ⌥ and a key types (⌥] is ‘), and Ctrl+N moves down a line. Ctrl+W types nothing (on a Mac the
// Control key; elsewhere the browser keeps it).
// ⌘V and ⌘I never count either (28 November 2026, asked: "cmd v for voice memo, cmd I to add"): in a box they paste and
// set italics, and must go on doing so.
// An arrow never counts (24 November 2026): Ctrl+← and ⌥← move the caret by a word in a box, and back must not take that.
export function countsTyping(key, mac) {
  if (key.includes('+arrow')) return false;
  if (key === 'mod+v' || key === 'mod+i') return false;   // paste and italics are the box's (28 November 2026): the memo and "+" only outside one
  return key.startsWith('mod+') || key === 'ctrl+w' || key.startsWith('ctrl+tab') || key.startsWith('ctrl+shift+tab') || (!mac && key.startsWith('alt+'));
}
// The shortcut a keydown is, or null. `typing`: the press was in a box of text (countsTyping).
export function shortcutOf(e, mac, typing = false) {
  for (const s of SHORTCUTS) for (const key of s.keys) {
    if (typing && !countsTyping(key, mac)) continue;
    if (pressed(e, key, mac)) return s.id;
  }
  return null;
}
// The flyout's key for a keydown: 'enter', 'next', 'prev', 'note', 'voice', 'away', or null.
export function flyoutKeyOf(e, mac) {
  const plain = !e.metaKey && !e.ctrlKey && !e.altKey;
  if (plain && e.key === 'Enter' && !e.shiftKey) return 'enter';
  if (plain && !e.shiftKey && e.key === 'ArrowRight') return 'next';
  if (plain && !e.shiftKey && e.key === 'ArrowLeft') return 'prev';
  if (plain && !e.shiftKey && (e.code === 'KeyA' || e.code === 'KeyN' || e.key === 'Tab')) return 'note';
  if (e.ctrlKey && !e.metaKey && !e.altKey && !e.shiftKey && e.code === 'KeyN') return 'note';
  if (plain && !e.shiftKey && e.code === 'KeyV') return 'voice';
  if (e.key === 'Escape') return 'away';
  return null;
}
// How a key is written on this computer: "⌘⇧Space" on a Mac, "Ctrl+Shift+Space" elsewhere.
export function keyLabel(key, mac) {
  if (key === '?' || key === '/') return key;
  const parts = key.split('+'), last = parts.pop() || '+';
  // ⇧, and ⇧. are written as what they type on most keyboards, as they were asked for: ⌘⇧< and ⌘⇧>.
  if (parts.includes('shift') && (last === ',' || last === '.')) return keyLabel([...parts, last === ',' ? '<' : '>'].join('+'), mac);
  const name = { space: 'Space', tab: 'Tab', enter: 'Enter', escape: 'Esc', arrowright: '→', arrowleft: '←', '=': mac ? '+' : '+', '-': '−' }[last] || last.toUpperCase();
  if (mac) return parts.map((p) => ({ mod: '⌘', ctrl: '⌃', alt: '⌥', shift: '⇧' }[p])).join('') + name;
  return [...parts.map((p) => ({ mod: 'Ctrl', ctrl: 'Ctrl', alt: 'Alt', shift: 'Shift' }[p])), name].join('+');
}
// ⌘ and ⇧ pressed together and let go with nothing else pressed (asked: "cmd + shift to open settings"). A key held
// longer than `most` ms, or any other key the page is given between, is not it. A key the system takes is never given
// to the page (the 3 of ⌘⇧3, a picture of the screen; Ctrl+Shift alone, Windows' change of layout), so those look like
// the tap: the reader lets it be turned off, and has it off to begin with away from a Mac (app.js, tapOn).
export function chordTap(mac, most = 700) {
  const held = new Set(), modName = mac ? 'Meta' : 'Control';
  let at = 0, both = false, spoiled = false;
  const ours = (e) => e.key === modName || e.key === 'Shift';
  return {
    down(e) {
      if (!ours(e)) { spoiled = true; return; }
      if (!held.size) { at = e.timeStamp; both = false; spoiled = !!e.altKey || (mac ? e.ctrlKey : e.metaKey); }
      held.add(e.key);
      if (held.size === 2) both = true;
    },
    // true: it was the tap. Called on every keyup.
    up(e) {
      if (!ours(e)) { if (held.size) spoiled = true; return false; }
      held.delete(e.key);
      if (held.size) return false;
      const was = both && !spoiled && e.timeStamp - at <= most;
      both = false;
      spoiled = false;
      return was;
    },
    reset() { held.clear(); both = false; spoiled = false; },
  };
}
