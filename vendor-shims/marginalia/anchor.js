// Pure-JS text anchor module matching the marginalia-engine/anchor contract.
const FNV_OFFSET = 0xcbf29ce484222325n;
const FNV_PRIME = 0x100000001b3n;
const MASK64 = 0xffffffffffffffffn;

export function fold(text) {
  return String(text || '')
    .toLowerCase()
    .replace(/[^a-z0-9\u00c0-\u024f\u0370-\u03ff\u0400-\u04ff]/g, '');
}

export function hash64(text) {
  const bytes = new TextEncoder().encode(String(text || ''));
  let h = FNV_OFFSET;
  for (let i = 0; i < bytes.length; i++) {
    h ^= BigInt(bytes[i]);
    h = (h * FNV_PRIME) & MASK64;
  }
  return h.toString(16).padStart(16, '0');
}

export function squeeze(text) {
  return String(text || '').replace(/\s+/g, '');
}

export function mapOf(texts) {
  let flat = '';
  const blocks = [];
  const seen = new Map();
  for (const raw of texts || []) {
    const sq = squeeze(raw);
    if (!sq) continue;
    const f = fold(raw);
    const hash = hash64(f || sq);
    const nth = seen.get(hash) || 0;
    seen.set(hash, nth + 1);
    const start = flat.length;
    flat += sq;
    blocks.push({ start, end: flat.length, hash, nth, len: f.length });
  }
  return { flat, blocks };
}

export function blocksOf(map) {
  return map?.blocks || [];
}

export function anchorAt(map, start, length) {
  if (!map || start < 0 || start >= map.flat.length) return null;
  const blocks = map.blocks || [];
  let bi = -1;
  for (let i = 0; i < blocks.length; i++) {
    if (start >= blocks[i].start && start < blocks[i].end) { bi = i; break; }
  }
  if (bi < 0) return null;
  const b = blocks[bi];
  const len = Math.max(0, Number(length) || 0);
  const before = map.flat.slice(Math.max(0, start - 32), start);
  const after = map.flat.slice(start + len, start + len + 32);
  const out = {
    block: b.hash,
    nth: b.nth,
    start: start - b.start,
    before,
    after,
  };
  if (bi > 0) out.prev = blocks[bi - 1].hash.slice(0, 8);
  if (bi + 1 < blocks.length) out.next = blocks[bi + 1].hash.slice(0, 8);
  return out;
}

export function place(map, quote, anchor = null, from = 0) {
  const q = squeeze(quote);
  if (!q || !map?.flat) return -1;
  const flat = map.flat;
  const blocks = map.blocks || [];

  const allHits = [];
  let idx = flat.indexOf(q, 0);
  while (idx !== -1) {
    allHits.push(idx);
    idx = flat.indexOf(q, idx + 1);
  }
  if (!allHits.length) return -1;
  if (allHits.length === 1) return allHits[0];

  if (anchor && anchor.block) {
    // 1. Exact block hash + nth
    const targetBlock = blocks.find((b) => b.hash.startsWith(anchor.block) && b.nth === (anchor.nth || 0));
    if (targetBlock) {
      const inBlock = allHits.filter((h) => h >= targetBlock.start && h < targetBlock.end);
      if (inBlock.length) {
        const want = targetBlock.start + (anchor.start || 0);
        inBlock.sort((a, b) => Math.abs(a - want) - Math.abs(b - want));
        return inBlock[0];
      }
    }
    // 2. Score by surrounding context (before/after) and neighbouring blocks
    let best = allHits[0], bestScore = -1;
    for (const h of allHits) {
      let score = 0;
      if (anchor.before) {
        const b = flat.slice(Math.max(0, h - anchor.before.length), h);
        for (let k = 1; k <= Math.min(b.length, anchor.before.length); k++) {
          if (b[b.length - k] === anchor.before[anchor.before.length - k]) score += 2;
          else break;
        }
      }
      if (anchor.after) {
        const a = flat.slice(h + q.length, h + q.length + anchor.after.length);
        for (let k = 0; k < Math.min(a.length, anchor.after.length); k++) {
          if (a[k] === anchor.after[k]) score += 2;
          else break;
        }
      }
      const bi = blocks.findIndex((b) => h >= b.start && h < b.end);
      if (bi >= 0) {
        if (blocks[bi].hash.startsWith(anchor.block)) score += 20;
        if (anchor.prev && bi > 0 && blocks[bi - 1].hash.startsWith(anchor.prev)) score += 10;
        if (anchor.next && bi + 1 < blocks.length && blocks[bi + 1].hash.startsWith(anchor.next)) score += 10;
      }
      if (score > bestScore) { bestScore = score; best = h; }
    }
    return best;
  }

  const afterFrom = allHits.find((h) => h >= (from || 0));
  return afterFrom !== undefined ? afterFrom : allHits[0];
}

export function markdownBlocks(src) {
  return String(src || '')
    .replace(/\r\n?/g, '\n')
    .split(/\n{2,}/)
    .map((s) => s.replace(/^[#>*\-\d.\s]+/gm, '').replace(/[`*_~[\]()]/g, '').trim())
    .filter(Boolean);
}

export function htmlBlocks(src) {
  const clean = String(src || '')
    .replace(/<(script|style|noscript)\b[^>]*>[\s\S]*?<\/\1>/gi, '')
    .replace(/<\/?(p|div|li|h[1-6]|blockquote|pre|tr|td|th|dd|dt|section|article|header|footer|br)\b[^>]*>/gi, '\n')
    .replace(/<[^>]+>/g, '');
  return clean.split(/\n+/).map((s) => s.trim()).filter(Boolean);
}

export function textBlocks(src) {
  const s = String(src || '').trim();
  return s ? [s] : [];
}
