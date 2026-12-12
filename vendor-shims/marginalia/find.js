// In-page FindBar, textFinder, and engineFinder matching marginalia-engine/find.
export function textFinder(engine, getUnits) {
  return async (query) => {
    const units = typeof getUnits === 'function' ? getUnits() : [];
    return engine.searchText(query, units);
  };
}

export function engineFinder(engine) {
  return async (query) => {
    if (typeof engine?.search === 'function') return engine.search(query);
    return { hits: [] };
  };
}

export class FindBar {
  constructor({ finder, near, go, found, closed, labels = {} } = {}) {
    this.finder = finder;
    this.near = near;
    this.go = go;
    this.found = found;
    this.closed = closed;
    this.labels = labels;
    this.shown = false;
    this.hits = [];
    this.idx = -1;
    this._seq = 0;
    this._build();
  }

  _build() {
    const el = document.createElement('div');
    el.className = 'mg-find';
    el.hidden = true;
    el.setAttribute('role', 'search');
    if (this.labels.panel) el.setAttribute('aria-label', this.labels.panel);

    const input = document.createElement('input');
    input.type = 'search';
    input.className = 'mg-find-input';
    input.placeholder = this.labels.placeholder || 'Find in this page';

    const count = document.createElement('span');
    count.className = 'mg-find-count';

    const prev = document.createElement('button');
    prev.type = 'button'; prev.className = 'mg-find-btn'; prev.textContent = '↑'; prev.title = 'Previous';
    const next = document.createElement('button');
    next.type = 'button'; next.className = 'mg-find-btn'; next.textContent = '↓'; next.title = 'Next';
    const close = document.createElement('button');
    close.type = 'button'; close.className = 'mg-find-btn'; close.textContent = '×'; close.title = 'Close';

    input.addEventListener('input', () => this._run());
    input.addEventListener('keydown', (e) => {
      if (e.key === 'Enter') { e.preventDefault(); this.step(e.shiftKey ? -1 : 1); }
      else if (e.key === 'Escape') { e.preventDefault(); this.close(); }
    });
    prev.onclick = () => this.step(-1);
    next.onclick = () => this.step(1);
    close.onclick = () => this.close();

    el.append(input, count, prev, next, close);
    document.body.append(el);
    this.el = el;
    this._input = input;
    this._count = count;
  }

  open() {
    this.shown = true;
    this.el.hidden = false;
    this._input.focus();
    this._input.select();
    if (this._input.value) this._run();
  }

  close() {
    if (!this.shown) return;
    this.shown = false;
    this.el.hidden = true;
    this.hits = [];
    this.idx = -1;
    this.closed?.();
  }

  destroy() {
    this.close();
    this.el?.remove();
  }

  async _run() {
    const q = this._input.value;
    const seq = ++this._seq;
    if (!q.trim()) {
      this.hits = [];
      this.idx = -1;
      this._count.textContent = '';
      this.found?.({ hits: [] });
      return;
    }
    const res = await this.finder?.(q);
    if (seq !== this._seq) return;
    this.hits = res?.hits || [];
    this.idx = this.hits.length ? 0 : -1;
    if (this.hits.length && this.near) {
      const n = this.near();
      if (n && typeof n.unit === 'number') {
        const i = this.hits.findIndex((h) => h.unit >= n.unit);
        if (i >= 0) this.idx = i;
      }
    }
    this._paintCount();
    this.found?.({ hits: this.hits });
    if (this.idx >= 0) this.go?.(this.hits[this.idx]);
  }

  step(dir) {
    if (!this.hits.length) return;
    this.idx = (this.idx + dir + this.hits.length) % this.hits.length;
    this._paintCount();
    this.go?.(this.hits[this.idx]);
  }

  _paintCount() {
    this._count.textContent = this.hits.length ? `${this.idx + 1}/${this.hits.length}` : '0';
  }
}
