// Pure concept, definition, and symbol-matching helpers (no DOM, no network).
// Supports prose whole-term matching, exact literal symbol matching, and
// deterministic C/C++ contextual symbol disambiguation (&, *) across documents
// and code blocks without external services.

export const DEFINITION = 'definition';
export const DEFINITION_BLUE = '#9fc5f8';
export const OLD_DEFINITION_GREEN = '#cfe8c6';

export const DEFAULT_HIGHLIGHTS = [
  { id: 'highlight', name: 'highlight', color: '#fbeeb0' },
  { id: 'lookup', name: 'lookup', color: '#f9d6d5' },
  { id: DEFINITION, name: DEFINITION, color: DEFINITION_BLUE },
  { id: 'idea', name: 'idea', color: '#d9f2dc' },
];

export const MATCH_MODES = ['whole-term', 'literal', 'contextual'];
export const RELATION_KINDS = ['related', 'contrasts', 'broader', 'narrower'];
export const SYNTAX_ROLES = [
  '',
  'address-of',
  'reference-declarator',
  'bitwise-and',
  'pointer-declarator',
  'dereference',
  'multiply',
];

export const ROLE_LABELS = {
  '': 'Any context',
  'address-of': 'Address-of (&x)',
  'reference-declarator': 'Reference type (T&)',
  'bitwise-and': 'Bitwise AND (a & b)',
  'pointer-declarator': 'Pointer type (T*)',
  'dereference': 'Dereference (*p)',
  'multiply': 'Multiply (a * b)',
};

export const RELATION_LABELS = {
  related: 'Related',
  contrasts: 'Contrasts with',
  broader: 'Broader concept',
  narrower: 'Narrower concept',
};

export const RECIPROCAL_RELATION = {
  related: 'related',
  contrasts: 'contrasts',
  broader: 'narrower',
  narrower: 'broader',
};

// Ensure `definition` is always present (lowercase, blue by default), while
// preserving any legacy workspace highlight types (important, question, unclear)
// so existing annotations never lose their names or colours.
export function withDefinition(list) {
  if (!Array.isArray(list) || !list.length) return DEFAULT_HIGHLIGHTS.map((h) => ({ ...h }));
  const out = list
    .filter((h) => h && typeof h.id === 'string' && h.id)
    .map((h) => {
      if (h.id !== DEFINITION) return { ...h };
      const col = typeof h.color === 'string' && /^#[0-9a-fA-F]{6}$/.test(h.color)
        ? (h.color.toLowerCase() === OLD_DEFINITION_GREEN ? DEFINITION_BLUE : h.color)
        : DEFINITION_BLUE;
      return { id: DEFINITION, name: DEFINITION, color: col };
    });
  if (!out.some((h) => h.id === DEFINITION)) {
    const ideaAt = out.findIndex((h) => h.id === 'idea');
    const def = { id: DEFINITION, name: DEFINITION, color: DEFINITION_BLUE };
    if (ideaAt >= 0) out.splice(ideaAt, 0, def);
    else out.push(def);
  }
  return out;
}

export function cleanTerm(raw) {
  return String(raw ?? '')
    .replace(/[\x00-\x1f\x7f]/g, ' ')
    .replace(/\s+/g, ' ')
    .trim()
    .slice(0, 200);
}

export const termKey = (s) => cleanTerm(s).toLowerCase();

export function newConceptId() {
  return 'c_' + Date.now().toString(36) + '_' + Math.random().toString(36).slice(2, 7);
}

export function isSymbolTerm(text) {
  const s = cleanTerm(text);
  if (!s) return false;
  // Pure operator/punctuation or short expression starting/ending with operator symbols
  if (/^[^A-Za-z0-9]+$/.test(s)) return true;
  if (s.length <= 16 && /^[&*~!<>:+\-*/^|.]|[&*::\->]$/.test(s)) return true;
  return false;
}

export function defaultMatchMode(text) {
  const s = cleanTerm(text);
  if (s === '&' || s === '*') return 'contextual';
  if (isSymbolTerm(s)) return 'literal';
  return 'whole-term';
}

// Tokenize a highlighted passage into tappable words and standalone operators
// without any silent word-count cap so long passages remain selectable.
export function wordsOf(quote) {
  const text = String(quote ?? '');
  const out = [];
  const re = /[A-Za-z0-9_]+(?:['’-][A-Za-z0-9_]+)*|::|->|&&|\|\||<<|>>|<=|>=|==|!=|[&*~^|<>+\-/%]/g;
  let m;
  while ((m = re.exec(text))) {
    out.push({ text: m[0], start: m.index, end: m.index + m[0].length });
  }
  return out;
}

export function termFrom(quote, words, a, b) {
  if (!words.length) return cleanTerm(quote);
  const lo = Math.max(0, Math.min(a, b));
  const hi = Math.min(words.length - 1, Math.max(a, b));
  return cleanTerm(String(quote).slice(words[lo].start, words[hi].end));
}

// Guess the term being defined from a highlighted passage.
export function guessTerm(quote) {
  const q = cleanTerm(quote);
  if (!q) return '';
  // Leading backtick code token: "`&` is the address-of operator"
  const tick = /^`([^`\n]{1,60})`\s*(?:is|are|means|refers|denotes|[:—–-])/i.exec(q);
  if (tick) return cleanTerm(tick[1]);

  // "Term: explanation" or "Term — explanation" or "Term - explanation"
  const colon = /^([^:;—–\n]{1,64}?)\s*(?::|—|–|\s-\s)\s+\S/.exec(q);
  if (colon) {
    const cand = cleanTerm(colon[1].replace(/^(?:a|an|the)\s+/i, ''));
    if (cand && cand.split(/\s+/).length <= 5) return cand;
  }

  // "Term is / are / means / refers to / denotes ..."
  const copula = /^([^,.;:()]{1,64}?)\s+(?:is|are|means|refers\s+to|denotes|represents)\b/i.exec(q);
  if (copula) {
    const cand = cleanTerm(copula[1].replace(/^(?:a|an|the)\s+/i, ''));
    if (cand && cand.split(/\s+/).length <= 5) return cand;
  }

  // Short highlight: use the whole selection
  const words = q.split(/\s+/);
  if (words.length <= 4 && q.length <= 42) return q;

  // Otherwise first 2 words (or first symbol token)
  const toks = wordsOf(q);
  if (toks.length && isSymbolTerm(toks[0].text)) return toks[0].text;
  return cleanTerm(words.slice(0, 2).join(' '));
}

export function cleanAlias(a) {
  if (typeof a === 'string') {
    const text = cleanTerm(a);
    if (!text) return null;
    const mode = defaultMatchMode(text);
    return { text, mode, caseSensitive: mode !== 'whole-term', language: '', syntaxRole: '' };
  }
  if (!a || typeof a !== 'object') return null;
  const text = cleanTerm(a.text);
  if (!text) return null;
  const mode = MATCH_MODES.includes(a.mode) ? a.mode : defaultMatchMode(text);
  const syntaxRole = SYNTAX_ROLES.includes(a.syntaxRole) ? a.syntaxRole : '';
  const language = String(a.language || '').trim().toLowerCase().replace(/[^a-z0-9_+#-]/g, '').slice(0, 24);
  return {
    text,
    mode,
    caseSensitive: a.caseSensitive != null ? !!a.caseSensitive : mode !== 'whole-term',
    language,
    syntaxRole,
  };
}

export function validConcepts(list) {
  if (!Array.isArray(list)) return [];
  const seen = new Set();
  const out = [];
  for (const raw of list) {
    if (!raw || typeof raw !== 'object') continue;
    const id = String(raw.id || '').trim();
    if (!/^[A-Za-z0-9_-]{1,40}$/.test(id) || seen.has(id)) continue;
    const title = cleanTerm(raw.title);
    if (!title) continue;
    seen.add(id);
    const aliasSeen = new Set();
    const aliases = [];
    for (const item of Array.isArray(raw.aliases) ? raw.aliases : []) {
      const ca = cleanAlias(item);
      if (!ca) continue;
      const ak = `${ca.mode}|${ca.caseSensitive ? ca.text : ca.text.toLowerCase()}|${ca.syntaxRole}|${ca.language}`;
      if (aliasSeen.has(ak)) continue;
      aliasSeen.add(ak);
      aliases.push(ca);
    }
    if (!aliases.length) {
      const defAlias = cleanAlias(title);
      if (defAlias) aliases.push(defAlias);
    }
    const relSeen = new Set();
    const relationships = [];
    for (const r of Array.isArray(raw.relationships) ? raw.relationships : []) {
      if (!r || typeof r !== 'object') continue;
      const toId = String(r.toId || '').trim();
      const kind = RELATION_KINDS.includes(r.kind) ? r.kind : 'related';
      if (!/^[A-Za-z0-9_-]{1,40}$/.test(toId) || toId === id) continue;
      const rk = `${toId}|${kind}`;
      if (relSeen.has(rk)) continue;
      relSeen.add(rk);
      relationships.push({ toId, kind });
    }
    out.push({
      id,
      title,
      aliases: aliases.slice(0, 40),
      summary: String(raw.summary || '').slice(0, 20000),
      relationships: relationships.slice(0, 80),
      suppressed: !!raw.suppressed,
      createdAt: typeof raw.createdAt === 'string' && raw.createdAt ? raw.createdAt : new Date().toISOString(),
      updatedAt: typeof raw.updatedAt === 'string' && raw.updatedAt ? raw.updatedAt : new Date().toISOString(),
    });
  }
  return out;
}

// ---- Deterministic C / C++ contextual symbol classifier ----
const CPP_TYPE_RE = /(?:^|[^A-Za-z0-9_])(?:const|volatile|auto|int|char|bool|void|float|double|long|short|unsigned|signed|size_t|ptrdiff_t|uint\d+_t|int\d+_t|string|wstring|string_view|vector|map|unordered_map|set|unordered_set|list|deque|array|pair|tuple|unique_ptr|shared_ptr|weak_ptr|optional|variant|struct|class|typename|decltype\([^)]*\)|[A-Z][A-Za-z0-9_:]*(?:<[^>\n]{0,40}>)?|[a-z_][a-z0-9_]*_t)\s*$/;
const EXPR_BEFORE_RE = /(?:^|[=(,[{;?:!~+\-*/%<>|&]|\b(?:return|sizeof|alignof|throw|case|else|do|new|delete)\b)\s*$/;

export function classifySymbolContext(text, start, end, symbol) {
  const before = text.slice(Math.max(0, start - 48), start);
  const after = text.slice(end, Math.min(text.length, end + 48));

  if (symbol === '&') {
    // Reject compound operators && and &=, and HTML entities (&amp;, &#123;)
    if (text[start - 1] === '&' || text[end] === '&' || text[end] === '=') return null;
    if (/^[a-zA-Z#][a-zA-Z0-9]{1,8};/.test(after)) return null;

    if (CPP_TYPE_RE.test(before) && /^(?:\s*const\b|\s*[A-Za-z_][A-Za-z0-9_]*\s*(?:[,)=;{]|$)|\s*[,)=;>])/.test(after)) {
      return { role: 'reference-declarator', confidence: 'high' };
    }
    if (EXPR_BEFORE_RE.test(before) && /^\s*[A-Za-z_(*\[]/.test(after)) {
      return { role: 'address-of', confidence: 'high' };
    }
    if (/[A-Za-z0-9_)\]]\s+$/.test(before) && /^\s+[A-Za-z0-9_(\-~!]/.test(after)) {
      return { role: 'bitwise-and', confidence: 'high' };
    }
    if (CPP_TYPE_RE.test(before)) return { role: 'reference-declarator', confidence: 'low' };
    if (/^[A-Za-z_]/.test(after) && !/[A-Za-z0-9_)\]]$/.test(before)) return { role: 'address-of', confidence: 'low' };
    return { role: '', confidence: 'low' };
  }

  if (symbol === '*') {
    // Reject comment delimiters /* */, compound *=, exponentiation **
    if (text[start - 1] === '/' || text[end] === '/' || text[end] === '=' || text[start - 1] === '*' || text[end] === '*') return null;

    if (CPP_TYPE_RE.test(before) && /^(?:\s*\*|\s*const\b|\s*[A-Za-z_][A-Za-z0-9_]*|\s*[,)=;>])/.test(after)) {
      return { role: 'pointer-declarator', confidence: 'high' };
    }
    if (EXPR_BEFORE_RE.test(before) && /^\s*[A-Za-z_(*]/.test(after)) {
      return { role: 'dereference', confidence: 'high' };
    }
    if (/[A-Za-z0-9_)\]]\s+$/.test(before) && /^\s+[A-Za-z0-9_(\-]/.test(after)) {
      return { role: 'multiply', confidence: 'high' };
    }
    if (CPP_TYPE_RE.test(before)) return { role: 'pointer-declarator', confidence: 'low' };
    if (/^[A-Za-z_(]/.test(after) && !/[A-Za-z0-9_)\]]$/.test(before)) return { role: 'dereference', confidence: 'low' };
    return { role: '', confidence: 'low' };
  }

  return { role: '', confidence: 'high' };
}

function escapeRe(s) {
  return s.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
}

function sameBookOrDoc(a, b) {
  if (!a || !b) return false;
  if (a === b) return true;
  const ba = a.search(/\.epub\//i);
  const bb = b.search(/\.epub\//i);
  if (ba >= 0 && bb >= 0 && a.slice(0, ba + 5) === b.slice(0, bb + 5)) return true;
  return false;
}

// Build a compiled matcher from persisted concepts + definition notes for a target document.
// `scope`: 'off' | 'doc' | 'workspace' | 'hub'
export function buildMatcher(concepts, notes, { scope = 'doc', docPath = '', isVisible = () => true } = {}) {
  if (scope === 'off') return null;

  const visibleDefs = (notes || []).filter((n) => n && n.type === DEFINITION && isVisible(n));
  const defsByConcept = new Map();
  const orphanDefsByTerm = new Map();

  for (const n of visibleDefs) {
    if (n.conceptId) {
      if (!defsByConcept.has(n.conceptId)) defsByConcept.set(n.conceptId, []);
      defsByConcept.get(n.conceptId).push(n);
    } else if (n.term) {
      const k = termKey(n.term);
      if (!k) continue;
      if (!orphanDefsByTerm.has(k)) orphanDefsByTerm.set(k, { term: cleanTerm(n.term), notes: [] });
      orphanDefsByTerm.get(k).notes.push(n);
    }
  }

  const wordMap = new Map(); // lowerText -> Set(conceptId)
  const symbolRules = [];    // { text, mode, caseSensitive, language, syntaxRole, conceptId }

  const addAlias = (alias, conceptId) => {
    if (!alias?.text) return;
    if (alias.mode === 'whole-term' && !isSymbolTerm(alias.text)) {
      const k = alias.text.toLowerCase();
      if (!wordMap.has(k)) wordMap.set(k, new Set());
      wordMap.get(k).add(conceptId);
    } else {
      symbolRules.push({ ...alias, conceptId });
    }
  };

  for (const c of concepts || []) {
    if (!c || c.suppressed) continue;
    const cDefs = defsByConcept.get(c.id) || [];
    if (scope === 'doc') {
      if (!cDefs.some((d) => sameBookOrDoc(d.doc, docPath))) continue;
    } else {
      // In workspace/hub scope: include if concept has no locked-only restriction
      const allForConcept = (notes || []).filter((n) => n && n.type === DEFINITION && n.conceptId === c.id);
      if (allForConcept.length > 0 && cDefs.length === 0) continue; // every definition is inside a locked folder
    }
    const aliases = c.aliases?.length ? c.aliases : [cleanAlias(c.title)].filter(Boolean);
    for (const a of aliases) addAlias(a, c.id);
  }

  // Bridge any legacy/standalone definition notes that have a `term` but no `conceptId`
  for (const [k, entry] of orphanDefsByTerm) {
    if (scope === 'doc' && !entry.notes.some((d) => sameBookOrDoc(d.doc, docPath))) continue;
    const synthId = 'term:' + k;
    const alias = cleanAlias(entry.term);
    if (alias) addAlias(alias, synthId);
  }

  const wordKeys = [...wordMap.keys()].sort((a, b) => b.length - a.length);
  const wordRegex = wordKeys.length
    ? new RegExp('(?<![A-Za-z0-9_])(?:' + wordKeys.map(escapeRe).join('|') + ')(?![A-Za-z0-9_])', 'gi')
    : null;

  // Group symbol rules by exact text (longest first)
  symbolRules.sort((a, b) => b.text.length - a.text.length);

  if (!wordRegex && !symbolRules.length) return null;
  return { wordRegex, wordMap, symbolRules };
}

function symbolBoundaryOk(text, start, end, sym) {
  const prev = start > 0 ? text[start - 1] : '';
  const next = end < text.length ? text[end] : '';
  if (sym === '&') {
    if (prev === '&' || next === '&' || next === '=') return false;
    if (/^[a-zA-Z#][a-zA-Z0-9]{1,8};/.test(text.slice(end, end + 12))) return false;
    return true;
  }
  if (sym === '*') {
    if (prev === '/' || next === '/' || next === '=' || prev === '*' || next === '*') return false;
    return true;
  }
  if (/^[A-Za-z0-9_]/.test(sym) && /[A-Za-z0-9_]/.test(prev)) return false;
  if (/[A-Za-z0-9_]$/.test(sym) && /[A-Za-z0-9_]/.test(next)) return false;
  return true;
}

// Find all non-overlapping term & symbol matches in `text`.
export function findTermMatches(text, matcher, { inCode = false, lang = '', maxHits = 60 } = {}) {
  if (!text || !matcher) return [];
  const rawHits = [];
  const normLang = String(lang || '').toLowerCase();

  if (matcher.wordRegex) {
    matcher.wordRegex.lastIndex = 0;
    let m;
    while ((m = matcher.wordRegex.exec(text)) && rawHits.length < maxHits * 2) {
      const k = m[0].toLowerCase();
      const ids = matcher.wordMap.get(k);
      if (ids?.size) {
        rawHits.push({
          start: m.index,
          end: m.index + m[0].length,
          text: m[0],
          key: k,
          conceptIds: [...ids],
          role: '',
          confidence: 'high',
        });
      }
    }
  }

  if (matcher.symbolRules.length) {
    // Group symbol rules by text to avoid scanning the same string multiple times
    const bySym = new Map();
    for (const r of matcher.symbolRules) {
      if (r.language && normLang && r.language !== normLang && !(r.language === 'cpp' && (normLang === 'c++' || normLang === 'c'))) {
        continue;
      }
      const key = r.caseSensitive ? r.text : r.text.toLowerCase();
      if (!bySym.has(key)) bySym.set(key, { needle: r.text, caseSensitive: r.caseSensitive, rules: [] });
      bySym.get(key).rules.push(r);
    }

    const lowerText = text.toLowerCase();
    for (const group of bySym.values()) {
      const hay = group.caseSensitive ? text : lowerText;
      const needle = group.caseSensitive ? group.needle : group.needle.toLowerCase();
      if (!needle) continue;
      let idx = 0;
      let hitsForSym = 0;
      while ((idx = hay.indexOf(needle, idx)) !== -1 && hitsForSym < maxHits) {
        const start = idx;
        const end = idx + needle.length;
        idx = end;
        if (!symbolBoundaryOk(text, start, end, group.needle)) continue;

        const isSingleAmbig = group.needle === '&' || group.needle === '*';
        const ctx = isSingleAmbig ? classifySymbolContext(text, start, end, group.needle) : { role: '', confidence: 'high' };
        if (ctx === null) continue;

        // Avoid noisy false positives in normal prose for bare "&" (like "Salt & Pepper") or "*"
        // unless inside code, clearly C++ syntax (high confidence), or explicitly matched as literal in code.
        const hasContextual = group.rules.some((r) => r.mode === 'contextual');
        if (isSingleAmbig && !inCode && hasContextual) {
          const looksCodeLike = ctx.confidence === 'high' && (ctx.role === 'reference-declarator' || ctx.role === 'pointer-declarator' || (ctx.role === 'address-of' && /^[A-Za-z_]/.test(text.slice(end, end + 2))) || (ctx.role === 'dereference' && /^[A-Za-z_(]/.test(text.slice(end, end + 2))));
          if (!looksCodeLike) continue;
        }

        // Prioritize concepts whose syntaxRole matches detected contextual role,
        // while keeping fallback candidates if ambiguous.
        const exactRoleIds = [];
        const fallbackIds = [];
        for (const r of group.rules) {
          if (r.mode === 'contextual' && r.syntaxRole) {
            if (ctx.role && r.syntaxRole === ctx.role) exactRoleIds.push(r.conceptId);
            else if (!ctx.role || ctx.confidence === 'low') fallbackIds.push(r.conceptId);
          } else {
            fallbackIds.push(r.conceptId);
          }
        }
        const ordered = [...new Set([...exactRoleIds, ...(exactRoleIds.length && ctx.confidence === 'high' ? [] : fallbackIds)])];
        if (!ordered.length) continue;

        rawHits.push({
          start,
          end,
          text: text.slice(start, end),
          key: group.needle.toLowerCase(),
          conceptIds: ordered,
          role: ctx.role || '',
          confidence: ctx.confidence || 'high',
        });
        hitsForSym++;
      }
    }
  }

  if (!rawHits.length) return [];
  // Sort by start asc, then longer match first, then resolve overlaps
  rawHits.sort((a, b) => a.start - b.start || (b.end - b.start) - (a.end - a.start));
  const out = [];
  let cursor = 0;
  for (const h of rawHits) {
    if (h.start < cursor) continue;
    out.push(h);
    cursor = h.end;
    if (out.length >= maxHits) break;
  }
  return out;
}

// Compute a soft fill tint and readable middle-lightness underline ink from a hex color.
export function termColours(hex = DEFINITION_BLUE) {
  const m = /^#?([0-9a-f]{2})([0-9a-f]{2})([0-9a-f]{2})$/i.exec(String(hex || ''));
  const r = m ? parseInt(m[1], 16) : 159;
  const g = m ? parseInt(m[2], 16) : 197;
  const b = m ? parseInt(m[3], 16) : 248;
  // Darken gently toward a crisp mid-tone so underline stays readable on both white and dark paper
  const mix = (c) => Math.round(c * 0.62 + 30);
  return {
    tint: `rgba(${r}, ${g}, ${b}, 0.16)`,
    ink: `rgb(${mix(r)}, ${mix(g)}, ${mix(b)})`,
    hex: `#${[r, g, b].map((c) => c.toString(16).padStart(2, '0')).join('')}`,
  };
}

// Export a Concept as clean, self-contained Markdown.
export function conceptToMarkdown(concept, defs, threads, allConcepts, docTitleOf = (p) => p) {
  const byId = new Map((allConcepts || []).map((c) => [c.id, c]));
  const aliases = (concept.aliases || []).map((a) => a.text).filter((t) => termKey(t) !== termKey(concept.title));
  const lines = [
    '---',
    `title: ${JSON.stringify(concept.title)}`,
    ...(aliases.length ? [`aliases: [${aliases.map((a) => JSON.stringify(a)).join(', ')}]`] : []),
    `exported: ${new Date().toISOString()}`,
    '---',
    '',
    `# ${concept.title}`,
    '',
  ];
  if (aliases.length) {
    lines.push(`*Also known as:* ${aliases.join(', ')}`, '');
  }
  if (concept.summary?.trim()) {
    lines.push('## My understanding', '', concept.summary.trim(), '');
  }
  if (defs.length) {
    lines.push('## Collected definitions', '');
    for (const d of defs) {
      const src = docTitleOf(d.doc) + (d.headingText ? ` — ${d.headingText}` : '');
      lines.push(`### ${src}`, '');
      if (d.quote) {
        lines.push(...d.quote.split('\n').map((l) => `> ${l}`), '');
      }
      if (d.text) lines.push(d.text.trim(), '');
    }
  }
  if (threads.length) {
    lines.push('## Discussion & notes', '');
    for (const t of threads) {
      const where = t.doc.startsWith('concept:') ? 'Concept note' : docTitleOf(t.doc);
      lines.push(`- **${where}** (${new Date(t.ts).toLocaleDateString()}): ${t.text.trim()}`);
    }
    lines.push('');
  }
  if (concept.relationships?.length) {
    lines.push('## Related concepts', '');
    for (const r of concept.relationships) {
      const target = byId.get(r.toId);
      if (!target) continue;
      lines.push(`- **${RELATION_LABELS[r.kind] || r.kind}**: ${target.title}`);
    }
    lines.push('');
  }
  return lines.join('\n');
}
