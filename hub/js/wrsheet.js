// Writings as a sheet from the foot of a phone's screen (2 December 2026, asked: "Make Writings app, on phone only come
// up as a bottom panel/tab by clicking writings tab or its app - draggable up to open in full, navigate with tabs just
// the same as the notes, or able to keep it on the bottom while viewing another tab at once - this view also shows when
// looking/navigating/finding/adding another document to Writings").
//
// The sheet has three heights: `peek` (its bar alone, the page above it whole), `half` (the piece and the page above it
// at once) and `full` (the whole screen); `closed` is no sheet. What it does, decided here so it can be checked without a
// browser (test/wrsheet.mjs); what draws it and moves the frame is `wrSheet…` in app.js. Nothing of the reader in here.

export const STATES = ['peek', 'half', 'full'];
export const BAR = 48;   // the sheet's bar: its grip, its name, its two buttons (the style sheet's #wrSheet .wrBar)

// Writings on this device is a sheet, not a tab: on a phone, and only its own page.
export const asSheet = (path, phone) => !!phone && path === 'app:writings';

// The heights in pixels for a window `viewH` high, with what the system keeps at the top and the foot (the notch, the
// home bar). The half is half the window, kept clear of the other two by a finger's height at least.
export function heights(viewH, safeTop = 0, safeBottom = 0) {
  const H = Math.max(0, Number(viewH) || 0), top = Math.max(0, Number(safeTop) || 0), foot = Math.max(0, Number(safeBottom) || 0);
  const peek = BAR + foot, full = Math.max(peek, H - top);
  const half = Math.min(Math.max(Math.round(H / 2), peek + 44), Math.max(peek, full - 44));
  return { peek, half, full };
}

// Where a drag ends: the sheet let go at `h` pixels high, moving at `v` pixels a millisecond (more than nought: down).
// A flick goes on the way it was going, one height at a time; dragged under most of its bar, the sheet goes; otherwise
// the nearest height.
export function snap(h, H, v = 0) {
  if (h < H.peek * 0.6 || (v > 1.2 && h <= H.peek + 8)) return 'closed';
  if (v > 0.5) return h > H.half + 8 ? 'half' : 'peek';
  if (v < -0.5) return h < H.half - 8 ? 'half' : 'full';
  let best = 'peek';
  for (const s of STATES) if (Math.abs(H[s] - h) < Math.abs(H[best] - h)) best = s;
  return best;
}

// A press on the bar (not a drag): up one height, and from the whole screen back to half.
export const tapped = (s) => (s === 'peek' ? 'half' : s === 'half' ? 'full' : 'half');

// Writings asked for (its line among the apps, a link to a piece, a press on "✎ in Writings"): up at half, or as it is
// if it is up already higher than its bar.
export const opened = (s) => (s === 'half' || s === 'full' ? s : 'half');

// A document opened while the sheet is up (from the piece, the search, a link): it is put down to its bar if it covered
// everything, so what was opened is seen; at half or at its bar it stays as it is, the page above it.
export const docOpened = (s) => (s === 'full' ? 'peek' : s);

// Writings' own errands that need the rest of the screen (its search, Bring in, Link a document, its pictures): the sheet
// goes to its bar while they are up, and back to where it was when they end without opening anything (`back`).
export const lifted = () => 'peek';
export const back = (before, now) => (STATES.includes(before) && now === 'peek' ? before : now);

// Whose headings the contents button lists while the sheet is up: Writings' at the whole screen, and at half when it
// was the last pressed (`front`: opened, or a press in it, since a press on the page above or a document opened);
// otherwise the page above's.
export const outlines = (s, front) => s === 'full' || (s === 'half' && !!front);

// What was kept on this device (the layout's `wrSheet`): one of the heights, else none.
export const clean = (s) => (STATES.includes(s) ? s : null);

// Whether the page above is to make room for the sheet (it is docked: at its bar or at half); at full it is covered.
export const docks = (s) => s === 'peek' || s === 'half';
