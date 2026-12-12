// Minimal selection & overlay layer stubs for PDF integration.
export class OverlayLayer {
  constructor(parent) {
    this.el = document.createElement('div');
    this.el.className = 'mg-overlay';
    if (parent) parent.append(this.el);
  }
  set() {}
  flash() {}
}

export class SelectionEngine {
  constructor() { this.sel = null; this.holding = false; }
  select(s) { this.sel = s; }
  render() {}
  clear() { this.sel = null; }
  destroy() {}
}

export function pdfSurface(getPages) { return { getPages }; }
export function trimRange(text, start, end) {
  let s = start, e = end;
  while (s < e && /\s/.test(text[s])) s++;
  while (e > s && /\s/.test(text[e - 1])) e--;
  return { start: s, end: e };
}
export function rangeParts(range) { return range ? [range] : []; }
