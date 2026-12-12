// Pure-JS DOM mapping, highlighting, find-highlight painting, and framed theme CSS.
import { anchorAt, fold, hash64, place, squeeze } from './anchor.js';

const BLOCK_SEL = 'p, li, h1, h2, h3, h4, h5, h6, blockquote, pre, td, th, dd, dt, figcaption, summary';
const SKIP_TAG = /^(SCRIPT|STYLE|NOSCRIPT|TEMPLATE)$/i;

function visibleNodes(root) {
  const doc = root.ownerDocument || document;
  const walker = doc.createTreeWalker(root, NodeFilter.SHOW_TEXT, {
    acceptNode(n) {
      let p = n.parentNode;
      while (p && p !== root) {
        if (SKIP_TAG.test(p.nodeName)) return NodeFilter.FILTER_REJECT;
        p = p.parentNode;
      }
      return NodeFilter.FILTER_ACCEPT;
    },
  });
  const nodes = [];
  let n;
  while ((n = walker.nextNode())) nodes.push(n);
  return nodes;
}

function blockOwner(node, root) {
  let el = node.parentElement;
  while (el && el !== root) {
    if (el.matches && el.matches(BLOCK_SEL)) return el;
    el = el.parentElement;
  }
  return root;
}

export function domMap(article) {
  const nodes = visibleNodes(article);
  let flat = '';
  const at = [];
  const blockMap = new Map();
  const blockOrder = [];

  for (const node of nodes) {
    const bEl = blockOwner(node, article);
    let rec = blockMap.get(bEl);
    if (!rec) {
      rec = { el: bEl, start: flat.length, end: flat.length, raw: '' };
      blockMap.set(bEl, rec);
      blockOrder.push(rec);
    }
    const text = node.data || '';
    for (let i = 0; i < text.length; i++) {
      const ch = text[i];
      if (/\s/.test(ch)) continue;
      if (rec.raw === '') rec.start = flat.length;
      flat += ch;
      at.push([node, i]);
      rec.raw += ch;
      rec.end = flat.length;
    }
  }

  const seen = new Map();
  const blocks = [];
  for (const rec of blockOrder) {
    if (!rec.raw) continue;
    const f = fold(rec.raw);
    const hash = hash64(f || rec.raw);
    const nth = seen.get(hash) || 0;
    seen.set(hash, nth + 1);
    blocks.push({ el: rec.el, start: rec.start, end: rec.end, hash, nth, len: f.length });
  }
  return { flat, at, blocks };
}

export function pointAnchor(article, node, offset, quote) {
  const q = squeeze(quote);
  if (!q) return null;
  const map = domMap(article);
  let near = 0;
  for (let i = 0; i < map.at.length; i++) {
    if (map.at[i][0] === node && map.at[i][1] >= offset) { near = i; break; }
  }
  let start = map.flat.indexOf(q, Math.max(0, near - 4));
  if (start < 0) start = map.flat.indexOf(q);
  if (start < 0) return null;
  return { anchor: anchorAt(map, start, q.length), map, start, length: q.length };
}

export function locate(map, { quote, anchor = null, after = null } = {}) {
  const q = squeeze(quote);
  if (!q || !map?.flat) return null;
  let from = 0;
  if (after) {
    for (let i = 0; i < map.at.length; i++) {
      const rel = after.compareDocumentPosition(map.at[i][0]);
      if (rel & (Node.DOCUMENT_POSITION_FOLLOWING | Node.DOCUMENT_POSITION_CONTAINED_BY)) {
        from = i;
        break;
      }
    }
  }
  const start = place(map, quote, anchor, from);
  return start >= 0 ? { start, length: q.length } : null;
}

export function clear(article) {
  if (!article) return;
  const marks = [...article.querySelectorAll('mark[data-note]')];
  const touched = new Set();
  for (const m of marks) {
    const p = m.parentNode;
    if (!p) continue;
    touched.add(p);
    while (m.firstChild) p.insertBefore(m.firstChild, m);
    m.remove();
  }
  for (const p of touched) p.normalize();
}

export function highlight(article, marks = []) {
  const lost = [];
  if (!article || !marks.length) return { lost };
  const map = domMap(article);
  const placed = [];
  for (const m of marks) {
    let loc = null;
    try {
      loc = typeof m.place === 'function' ? m.place(map) : locate(map, m);
    } catch { loc = null; }
    if (!loc || loc.start < 0 || !loc.length || loc.start + loc.length > map.at.length) {
      lost.push(m.id);
    } else {
      placed.push({ ...m, start: loc.start, end: loc.start + loc.length });
    }
  }

  // Group slices per text node and wrap from back to front so offsets stay valid
  const nodeSlices = new Map();
  for (const p of placed) {
    let curNode = null, segStart = -1, segEnd = -1;
    const flush = () => {
      if (!curNode || segStart < 0) return;
      if (!nodeSlices.has(curNode)) nodeSlices.set(curNode, []);
      nodeSlices.get(curNode).push({ start: segStart, end: segEnd + 1, id: p.id, color: p.color });
    };
    for (let k = p.start; k < p.end; k++) {
      const [nd, off] = map.at[k];
      if (nd !== curNode) {
        flush();
        curNode = nd;
        segStart = off;
        segEnd = off;
      } else {
        segEnd = off;
      }
    }
    flush();
  }

  const doc = article.ownerDocument || document;
  for (const [node, slices] of nodeSlices) {
    if (!node.isConnected) continue;
    slices.sort((a, b) => b.start - a.start);
    let lastStart = node.data.length;
    for (const s of slices) {
      const end = Math.min(s.end, lastStart);
      if (s.start >= end) continue;
      lastStart = s.start;
      try {
        const range = doc.createRange();
        range.setStart(node, s.start);
        range.setEnd(node, end);
        const mark = doc.createElement('mark');
        mark.dataset.note = s.id;
        if (s.color) mark.style.background = s.color;
        range.surroundContents(mark);
      } catch { /* skip overlapping/split edge cases */ }
    }
  }
  return { lost };
}

export function pageText(surface) {
  const nodes = visibleNodes(surface);
  const units = [];
  const at = [];
  const byBlock = new Map();
  const order = [];
  for (const node of nodes) {
    const bEl = blockOwner(node, surface);
    let rec = byBlock.get(bEl);
    if (!rec) { rec = { text: '', pts: [] }; byBlock.set(bEl, rec); order.push(rec); }
    const str = node.data || '';
    for (let i = 0; i < str.length; i++) {
      rec.text += str[i];
      rec.pts.push([node, i]);
    }
  }
  for (const rec of order) {
    if (!rec.text.trim()) continue;
    units.push(rec.text);
    at.push(rec.pts);
  }
  return { units, at };
}

export function pageRange(pt, unit, start, end) {
  const pts = pt?.at?.[unit];
  if (!pts || start < 0 || end <= start || end > pts.length) return null;
  const a = pts[start], b = pts[end - 1];
  if (!a || !b || !a[0].isConnected || !b[0].isConnected) return null;
  try {
    const r = (a[0].ownerDocument || document).createRange();
    r.setStart(a[0], a[1]);
    r.setEnd(b[0], b[1] + 1);
    return r;
  } catch {
    return null;
  }
}

export function showFound(doc, ranges = [], current = null) {
  try {
    const win = doc?.defaultView || window;
    const CSSObj = win.CSS;
    const HighlightCtor = win.Highlight;
    if (!CSSObj?.highlights || !HighlightCtor) return;
    if (ranges.length) CSSObj.highlights.set('mg-found', new HighlightCtor(...ranges));
    else CSSObj.highlights.delete('mg-found');
    if (current) CSSObj.highlights.set('mg-found-current', new HighlightCtor(current));
    else CSSObj.highlights.delete('mg-found-current');
  } catch { /* CSS Highlight API unavailable */ }
}

export function clearFound(doc) {
  try {
    const CSSObj = (doc?.defaultView || window).CSS;
    CSSObj?.highlights?.delete('mg-found');
    CSSObj?.highlights?.delete('mg-found-current');
  } catch {}
}

export function themeCss({ paper = '#fdfcf7', ink = '#1d1b16', accent = '#8c2f1b', font = 'serif', headings = 'sans-serif' } = {}) {
  return `
html, body { background: ${paper} !important; color: ${ink} !important; font-family: ${font}; }
a { color: ${accent}; }
h1, h2, h3, h4, h5, h6 { font-family: ${headings}; color: ${ink}; }
::highlight(mg-found) { background: rgba(251, 238, 176, 0.75); color: #1d1b16; }
::highlight(mg-found-current) { background: ${accent}; color: #fff; }
`;
}
