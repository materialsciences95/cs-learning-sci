// Highlight selection flyout matching marginalia-engine/flyout.
export function endRect(range) {
  const rects = range?.getClientRects?.();
  if (rects && rects.length) return rects[rects.length - 1];
  return range?.getBoundingClientRect?.() || new DOMRect(0, 0, 0, 0);
}

export function threadOn(notes, hl, sortFn) {
  if (!hl) return [];
  const byParent = new Map();
  for (const n of notes || []) {
    if (!n.replyTo) continue;
    if (!byParent.has(n.replyTo)) byParent.set(n.replyTo, []);
    byParent.get(n.replyTo).push(n);
  }
  const out = [];
  const seen = new Set();
  const walk = (n) => {
    if (!n || seen.has(n.id)) return;
    seen.add(n.id);
    if (n.text) out.push(n);
    const kids = (byParent.get(n.id) || []).slice();
    if (sortFn) kids.sort(sortFn);
    for (const k of kids) walk(k);
  };
  walk(hl);
  return out;
}

export class Flyout {
  constructor({ element, actions = {} } = {}) {
    this.el = element;
    this.actions = actions;
    this.shown = false;
    if (this.el) this.el.classList.add('mg-flyout');
  }

  show(rect, opts = {}, pos = {}) {
    if (!this.el) return;
    const { types = [], current = '', highlight = null, annotations = [], links = 0, linkHere = false } = opts;
    const el = this.el;
    el.innerHTML = '';

    const mk = (tag, cls, text) => {
      const e = document.createElement(tag);
      if (cls) e.className = cls;
      if (text != null) e.textContent = text;
      return e;
    };

    if (linkHere && highlight) {
      const btn = mk('button', 'mg-fl-btn mg-fl-primary', 'Link here');
      btn.type = 'button';
      btn.onclick = () => { this.hide(); this.actions.linkHere?.(highlight.id); };
      el.append(btn);
    } else {
      if (highlight && (annotations.length || highlight.written)) {
        const list = mk('div', 'mg-fl-notes');
        const addBtn = mk('button', 'mg-fl-note-add', '+ new annotation');
        addBtn.type = 'button';
        addBtn.onclick = () => { this.hide(); this.actions.newAnnotation?.(); };
        list.append(addBtn);
        for (const a of annotations) {
          const b = mk('button', 'mg-fl-note-row' + (a.reply ? ' is-reply' : ''), (a.reply ? '↳ ' : '') + (a.text || '').slice(0, 64));
          b.type = 'button';
          b.onclick = () => { this.hide(); this.actions.edit?.(a.id); };
          list.append(b);
        }
        el.append(list);
      }

      if (highlight && links > 0) {
        const lb = mk('button', 'mg-fl-links', `↩ ${links} ${links === 1 ? 'link' : 'links'}`);
        lb.type = 'button';
        lb.onclick = () => { this.hide(); this.actions.links?.(highlight.id); };
        el.append(lb);
      }

      const row = mk('div', 'mg-fl-bar');
      for (const t of types) {
        const sw = mk('button', 'mg-fl-swatch' + (t.id === current ? ' on' : ''));
        sw.type = 'button';
        sw.title = t.name || t.id;
        sw.style.background = t.color || '#fbeeb0';
        sw.dataset.type = t.id;
        sw.onclick = () => this.actions.type?.(t.id);
        row.append(sw);
      }

      const noteBtn = mk('button', 'mg-fl-btn', 'Note');
      noteBtn.type = 'button';
      noteBtn.dataset.act = 'note';
      noteBtn.onclick = () => { this.hide(); this.actions.note?.(); };
      row.append(noteBtn);

      if (this.actions.record) {
        const recBtn = mk('button', 'mg-fl-btn', 'Mic');
        recBtn.type = 'button';
        recBtn.dataset.act = 'record';
        recBtn.onclick = () => { this.hide(); this.actions.record?.(); };
        row.append(recBtn);
      }

      if (highlight) {
        const rmBtn = mk('button', 'mg-fl-btn mg-fl-del', 'Remove');
        rmBtn.type = 'button';
        rmBtn.dataset.act = 'remove';
        rmBtn.onclick = () => { this.hide(); this.actions.remove?.(highlight.id); };
        row.append(rmBtn);
      }

      el.append(row);
    }

    el.hidden = false;
    this.shown = true;

    if (rect) {
      const w = el.offsetWidth || 220;
      const h = el.offsetHeight || 40;
      const margin = 8;
      let left = rect.left + (rect.width / 2) - (w / 2);
      left = Math.max(margin, Math.min(window.innerWidth - w - margin, left));
      let top = pos.below ? rect.bottom + margin : rect.top - h - margin;
      if (top < margin) top = rect.bottom + margin;
      if (top + h > window.innerHeight - margin) top = Math.max(margin, rect.top - h - margin);
      el.style.left = `${Math.round(left)}px`;
      el.style.top = `${Math.round(top)}px`;
    }
  }

  hide() {
    if (!this.el) return;
    this.el.hidden = true;
    this.shown = false;
  }
}
