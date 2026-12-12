// Link picker popover matching marginalia-engine/picker.
const DEFAULT_LABELS = {
  annotation: 'Annotations',
  document: 'Documents',
  web: 'Web',
  'find:annotation': 'Find an annotation or highlight',
  'find:document': 'Find a document, heading or folder',
  'find:web': 'Paste a web address',
};

export class Picker {
  constructor({ links, on = {}, kinds = ['annotation', 'document', 'web'], labels = {} } = {}) {
    this.links = links || (() => []);
    this.on = on;
    this.kinds = kinds;
    this.labels = { ...DEFAULT_LABELS, ...labels };
    this.shown = false;
    this.kind = kinds[0] || 'annotation';
    this.el = null;
    this._onDocClick = (e) => {
      if (this.shown && this.el && !this.el.contains(e.target)) {
        this.close('outside');
      }
    };
    this._onKey = (e) => {
      if (this.shown && e.key === 'Escape') {
        e.preventDefault();
        this.close('escape');
      }
    };
  }

  open(anchorEl) {
    if (!this.el) this._build();
    this.kind = this.kinds[0] || 'annotation';
    this.shown = true;
    this.el.hidden = false;
    this._renderTabs();
    this._queryInput.value = '';
    this._renderList();
    this._position(anchorEl);
    this._queryInput.focus();
    setTimeout(() => {
      document.addEventListener('pointerdown', this._onDocClick, true);
      document.addEventListener('keydown', this._onKey, true);
    }, 0);
  }

  close(why = 'close') {
    if (!this.shown) return;
    this.shown = false;
    if (this.el) this.el.hidden = true;
    document.removeEventListener('pointerdown', this._onDocClick, true);
    document.removeEventListener('keydown', this._onKey, true);
    if (why !== 'picked') this.on.cancel?.(why);
  }

  _build() {
    const el = document.createElement('div');
    el.className = 'mg-picker';
    el.hidden = true;

    const head = document.createElement('div');
    head.className = 'mg-pk-tabs';
    this._tabsEl = head;

    const input = document.createElement('input');
    input.className = 'mg-pk-input';
    input.type = 'search';
    input.addEventListener('input', () => this._renderList());
    input.addEventListener('keydown', (e) => {
      if (e.key === 'Enter' && this.kind === 'web') {
        e.preventDefault();
        const url = input.value.trim();
        if (url) {
          this.close('picked');
          this.on.pick?.({ label: url, target: url }, 'web');
        }
      }
    });
    this._queryInput = input;

    const list = document.createElement('div');
    list.className = 'mg-pk-list';
    this._listEl = list;

    const foot = document.createElement('div');
    foot.className = 'mg-pk-foot';
    if (this.on.look) {
      const lookBtn = document.createElement('button');
      lookBtn.type = 'button';
      lookBtn.className = 'mg-pk-btn';
      lookBtn.textContent = 'Find it in a document…';
      lookBtn.onclick = () => { this.close('picked'); this.on.look?.(); };
      foot.append(lookBtn);
    }
    const cancelBtn = document.createElement('button');
    cancelBtn.type = 'button';
    cancelBtn.className = 'mg-pk-btn';
    cancelBtn.textContent = 'Cancel';
    cancelBtn.onclick = () => this.close('cancel');
    foot.append(cancelBtn);

    el.append(head, input, list, foot);
    document.body.append(el);
    this.el = el;
  }

  _renderTabs() {
    this._tabsEl.innerHTML = '';
    for (const k of this.kinds) {
      const b = document.createElement('button');
      b.type = 'button';
      b.className = 'mg-pk-tab' + (k === this.kind ? ' on' : '');
      b.textContent = this.labels[k] || k;
      b.onclick = () => {
        this.kind = k;
        this._renderTabs();
        this._renderList();
        this._queryInput.focus();
      };
      this._tabsEl.append(b);
    }
    this._queryInput.placeholder = this.labels['find:' + this.kind] || 'Search…';
  }

  _renderList() {
    const q = this._queryInput.value.trim();
    this._listEl.innerHTML = '';
    if (this.kind === 'web') {
      const btn = document.createElement('button');
      btn.type = 'button';
      btn.className = 'mg-pk-row';
      btn.textContent = q ? `Link to ${q}` : 'Type or paste an https:// address and press Enter';
      btn.disabled = !q;
      btn.onclick = () => {
        if (!q) return;
        this.close('picked');
        this.on.pick?.({ label: q, target: q }, 'web');
      };
      this._listEl.append(btn);
      return;
    }

    const rows = this.links({ kind: this.kind, query: q }) || [];
    if (!rows.length) {
      const empty = document.createElement('div');
      empty.className = 'mg-pk-empty';
      empty.textContent = 'Nothing found.';
      this._listEl.append(empty);
      return;
    }

    let lastGroup = '';
    for (const r of rows) {
      if (r.group && r.group !== lastGroup) {
        lastGroup = r.group;
        const g = document.createElement('div');
        g.className = 'mg-pk-group';
        g.textContent = r.group;
        this._listEl.append(g);
      }
      const btn = document.createElement('button');
      btn.type = 'button';
      btn.className = 'mg-pk-row';
      const title = document.createElement('div');
      title.className = 'mg-pk-title';
      title.textContent = r.note || r.label || r.words || r.target;
      btn.append(title);
      if (r.words && r.note) {
        const sub = document.createElement('div');
        sub.className = 'mg-pk-sub';
        sub.textContent = r.words;
        btn.append(sub);
      }
      if (r.doc) {
        const meta = document.createElement('div');
        meta.className = 'mg-pk-meta';
        meta.textContent = r.doc;
        btn.append(meta);
      }
      btn.onclick = () => {
        this.close('picked');
        this.on.pick?.(r, this.kind);
      };
      this._listEl.append(btn);
    }
  }

  _position(anchorEl) {
    if (!this.el) return;
    const rect = anchorEl?.getBoundingClientRect?.() || new DOMRect(window.innerWidth / 2 - 180, window.innerHeight - 360, 360, 40);
    const w = Math.min(380, window.innerWidth - 16);
    const h = Math.min(340, window.innerHeight - 24);
    const left = Math.max(8, Math.min(window.innerWidth - w - 8, rect.left));
    let top = rect.top - h - 8;
    if (top < 8) top = Math.min(window.innerHeight - h - 8, rect.bottom + 8);
    this.el.style.width = `${w}px`;
    this.el.style.left = `${Math.round(left)}px`;
    this.el.style.top = `${Math.round(Math.max(8, top))}px`;
  }
}
