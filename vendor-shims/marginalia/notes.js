// Annotation backlinks index matching marginalia-engine/notes.
const LINK_RE = /(?:\]\(ann:([A-Za-z0-9_-]{1,128})\)|#note:([A-Za-z0-9_-]{1,128}))/g;

export function backlinks(notes) {
  const idx = new Map();
  for (const n of notes || []) {
    if (!n?.id || !n?.text) continue;
    const seen = new Set();
    let m;
    LINK_RE.lastIndex = 0;
    while ((m = LINK_RE.exec(n.text)) !== null) {
      const target = m[1] || m[2];
      if (!target || target === n.id || seen.has(target)) continue;
      seen.add(target);
      if (!idx.has(target)) idx.set(target, []);
      idx.get(target).push(n.id);
    }
  }
  return idx;
}
