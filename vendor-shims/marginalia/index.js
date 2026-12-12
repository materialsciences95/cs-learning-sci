// Minimal Engine shim: supports text search; binary WASM PDF/EPUB engine gracefully declines
// so the reader falls back cleanly to its built-in PDF.js renderer and server-rendered EPUB chapters.
export class Engine {
  constructor() {
    this.broken = false;
    this.onBroken = null;
  }
  async open() {
    throw Object.assign(new Error('WASM document engine not installed; using built-in reader'), { code: 'unavailable' });
  }
  async searchText(query, units = []) {
    const q = String(query || '').trim().toLowerCase();
    if (!q) return { hits: [] };
    const hits = [];
    for (let u = 0; u < units.length; u++) {
      const hay = String(units[u] || '').toLowerCase();
      let idx = hay.indexOf(q, 0);
      while (idx !== -1) {
        hits.push({ unit: u, start: idx, end: idx + q.length });
        idx = hay.indexOf(q, idx + Math.max(1, q.length));
        if (hits.length >= 2000) return { hits };
      }
    }
    return { hits };
  }
  close() {}
}
