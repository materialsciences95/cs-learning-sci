import express from 'express';
import crypto from 'node:crypto';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import AdmZip from 'adm-zip';

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);

const PORT = Number(process.env.PORT || 3000);
const HOST = process.env.HOST || '0.0.0.0';
const HUB_DIR = path.join(__dirname, 'hub');
const SAMPLE_DIR = path.join(__dirname, 'sample');
const NODE_MODULES = path.join(__dirname, 'node_modules');
const SHIMS_DIR = path.join(__dirname, 'vendor-shims');
const STATE_DIR = path.resolve(__dirname, process.env.HUB_STATE || '.hub-state');
const WORKSPACES_DIR = path.resolve(__dirname, 'workspaces');
const HOME_ROOT = path.resolve(__dirname, process.env.HUB_ROOT || 'data');

let currentRoot = HOME_ROOT;

// Bootstrap live workspace from sample/ on first run
function ensureWorkspace(root) {
  if (!fs.existsSync(root)) {
    if (root === HOME_ROOT && fs.existsSync(SAMPLE_DIR)) {
      fs.cpSync(SAMPLE_DIR, root, { recursive: true });
      console.log('Initialized data/ from sample/');
    } else {
      fs.mkdirSync(root, { recursive: true });
    }
  }
  fs.mkdirSync(STATE_DIR, { recursive: true });
}
ensureWorkspace(currentRoot);

const workspaceIdOf = (root) => crypto.createHash('sha256').update(path.resolve(root)).digest('hex').slice(0, 16);

// ---- MIME & File Classification -------------------------------------------------------
const MIME = {
  '.html': 'text/html; charset=utf-8',
  '.htm': 'text/html; charset=utf-8',
  '.xhtml': 'application/xhtml+xml; charset=utf-8',
  '.css': 'text/css; charset=utf-8',
  '.js': 'application/javascript; charset=utf-8',
  '.mjs': 'application/javascript; charset=utf-8',
  '.json': 'application/json; charset=utf-8',
  '.webmanifest': 'application/manifest+json; charset=utf-8',
  '.md': 'text/markdown; charset=utf-8',
  '.txt': 'text/plain; charset=utf-8',
  '.xml': 'application/xml; charset=utf-8',
  '.svg': 'image/svg+xml',
  '.png': 'image/png',
  '.jpg': 'image/jpeg',
  '.jpeg': 'image/jpeg',
  '.jfif': 'image/jpeg',
  '.gif': 'image/gif',
  '.webp': 'image/webp',
  '.avif': 'image/avif',
  '.bmp': 'image/bmp',
  '.ico': 'image/x-icon',
  '.heic': 'image/heic',
  '.heif': 'image/heif',
  '.pdf': 'application/pdf',
  '.epub': 'application/epub+zip',
  '.docx': 'application/vnd.openxmlformats-officedocument.wordprocessingml.document',
  '.mp3': 'audio/mpeg',
  '.m4a': 'audio/mp4',
  '.wav': 'audio/wav',
  '.ogg': 'audio/ogg',
  '.oga': 'audio/ogg',
  '.opus': 'audio/ogg',
  '.weba': 'audio/webm',
  '.aiff': 'audio/aiff',
  '.aif': 'audio/aiff',
  '.flac': 'audio/flac',
  '.aac': 'audio/aac',
  '.mp4': 'video/mp4',
  '.m4v': 'video/mp4',
  '.webm': 'video/webm',
  '.mov': 'video/quicktime',
  '.ogv': 'video/ogg',
  '.mkv': 'video/x-matroska',
  '.woff2': 'font/woff2',
  '.woff': 'font/woff',
  '.ttf': 'font/ttf',
  '.otf': 'font/otf',
  '.wasm': 'application/wasm',
  '.gz': 'application/octet-stream',
};

const CODE_EXT = new Set([
  '.c', '.h', '.cc', '.cpp', '.cxx', '.hpp', '.hh', '.js', '.mjs', '.cjs', '.ts', '.tsx', '.jsx',
  '.py', '.rs', '.go', '.java', '.kt', '.swift', '.rb', '.php', '.cs', '.sh', '.bash', '.zsh',
  '.ps1', '.sql', '.css', '.scss', '.less', '.yaml', '.yml', '.toml', '.xml', '.ini', '.conf',
  '.txt', '.json', '.jsonl', '.ndjson', '.csv', '.lua', '.zig', '.hs', '.ml', '.ex', '.exs',
  '.r', '.m', '.pl', '.vim', '.el', '.clj', '.scala', '.dart', '.asm', '.s', '.makefile',
]);
const CODE_NAMES = new Set(['Makefile', 'Dockerfile', 'CMakeLists.txt']);
const MEDIA_EXT = new Set([
  '.png', '.jpg', '.jpeg', '.jfif', '.gif', '.webp', '.avif', '.svg', '.bmp', '.ico', '.heic', '.heif',
  '.mp3', '.m4a', '.wav', '.ogg', '.oga', '.opus', '.weba', '.aiff', '.aif', '.flac', '.aac',
  '.mp4', '.m4v', '.webm', '.mov', '.ogv', '.mkv', '.pdf',
]);
const MD_EXT = new Set(['.md', '.markdown']);
const HTML_EXT = new Set(['.html', '.htm']);
const LINK_EXT = new Set(['.txt', '.json', '.jsonl', '.ndjson', '.csv']);

const mimeOf = (filePath) => MIME[path.extname(filePath).toLowerCase()] || 'application/octet-stream';

function isSafeRel(rel) {
  if (typeof rel !== 'string' || !rel || rel.includes('\0') || rel.includes('\\')) return false;
  const parts = rel.split('/');
  for (const p of parts) {
    if (!p || p === '.' || p === '..' || p.startsWith('.') || p === 'node_modules') return false;
    if (/[\x00-\x1f]/.test(p)) return false;
  }
  return true;
}

function resolveInWorkspace(rel, root = currentRoot) {
  if (!isSafeRel(rel)) return null;
  const full = path.resolve(root, rel);
  const base = path.resolve(root);
  if (full !== base && !full.startsWith(base + path.sep)) return null;
  return full;
}

function isKeptByAnother(rel) {
  const low = String(rel || '').toLowerCase();
  return low === 'apps/jobappapp' || low.startsWith('apps/jobappapp/');
}

function holdsKeptByAnother(rel) {
  const low = String(rel || '').toLowerCase().replace(/\/+$/, '');
  return low === 'apps' || low === 'apps/jobappapp' || low.startsWith('apps/jobappapp/');
}

// ---- SSE Live Reload ------------------------------------------------------------------
const sseClients = new Set();
function broadcastEvent(eventName, payload) {
  const line = (eventName ? `event: ${eventName}\n` : '') + `data: ${JSON.stringify(payload)}\n\n`;
  for (const res of sseClients) {
    try { res.write(line); } catch { sseClients.delete(res); }
  }
}
function notifyFile(rel) {
  broadcastEvent(null, { file: rel });
  broadcastEvent('storage', {});
}

// ---- Config & Tags Storage ------------------------------------------------------------
const DEFAULT_HIGHLIGHTS = [
  { id: 'highlight', name: 'highlight', color: '#fbeeb0' },
  { id: 'lookup', name: 'lookup', color: '#f9d6d5' },
  { id: 'definition', name: 'definition', color: '#9fc5f8' },
  { id: 'idea', name: 'idea', color: '#d9f2dc' },
];

const CONCEPT_MODES = new Set(['whole-term', 'literal', 'contextual']);
const CONCEPT_RELATIONS = new Set(['related', 'contrasts', 'broader', 'narrower']);
const CONCEPT_ROLES = new Set(['', 'address-of', 'reference-declarator', 'bitwise-and', 'pointer-declarator', 'dereference', 'multiply']);

function cleanNoteTerm(raw) {
  return String(raw ?? '').replace(/[\x00-\x1f\x7f]/g, ' ').replace(/\s+/g, ' ').trim().slice(0, 200);
}

function cleanConceptId(raw) {
  const s = String(raw ?? '').trim();
  return /^[A-Za-z0-9_-]{1,40}$/.test(s) ? s : '';
}

function cleanConceptsList(list) {
  if (!Array.isArray(list)) return [];
  const seen = new Set();
  const out = [];
  for (const raw of list) {
    if (!raw || typeof raw !== 'object') continue;
    const id = cleanConceptId(raw.id);
    const title = cleanNoteTerm(raw.title);
    if (!id || !title || seen.has(id)) continue;
    seen.add(id);
    const aliases = [];
    const aSeen = new Set();
    for (const a of Array.isArray(raw.aliases) ? raw.aliases : []) {
      const text = cleanNoteTerm(typeof a === 'string' ? a : a?.text);
      if (!text) continue;
      const mode = CONCEPT_MODES.has(a?.mode) ? a.mode : 'whole-term';
      const caseSensitive = typeof a === 'object' && a?.caseSensitive != null ? !!a.caseSensitive : mode !== 'whole-term';
      const language = String(a?.language || '').trim().toLowerCase().replace(/[^a-z0-9_+#-]/g, '').slice(0, 24);
      const syntaxRole = CONCEPT_ROLES.has(a?.syntaxRole) ? a.syntaxRole : '';
      const key = `${mode}|${caseSensitive ? text : text.toLowerCase()}|${syntaxRole}|${language}`;
      if (aSeen.has(key)) continue;
      aSeen.add(key);
      aliases.push({ text, mode, caseSensitive, language, syntaxRole });
      if (aliases.length >= 40) break;
    }
    if (!aliases.length) aliases.push({ text: title, mode: 'whole-term', caseSensitive: false, language: '', syntaxRole: '' });
    const relationships = [];
    const rSeen = new Set();
    for (const r of Array.isArray(raw.relationships) ? raw.relationships : []) {
      const toId = cleanConceptId(r?.toId);
      const kind = CONCEPT_RELATIONS.has(r?.kind) ? r.kind : 'related';
      if (!toId || toId === id) continue;
      const key = `${toId}|${kind}`;
      if (rSeen.has(key)) continue;
      rSeen.add(key);
      relationships.push({ toId, kind });
      if (relationships.length >= 80) break;
    }
    out.push({
      id,
      title,
      aliases,
      summary: String(raw.summary || '').slice(0, 20000),
      relationships,
      suppressed: !!raw.suppressed,
      createdAt: typeof raw.createdAt === 'string' && raw.createdAt ? raw.createdAt.slice(0, 40) : new Date().toISOString(),
      updatedAt: typeof raw.updatedAt === 'string' && raw.updatedAt ? raw.updatedAt.slice(0, 40) : new Date().toISOString(),
    });
    if (out.length >= 2000) break;
  }
  return out;
}

function readConceptsFile(root) {
  const cf = path.join(root, '.hub.concepts.json');
  if (!fs.existsSync(cf)) return [];
  try {
    return cleanConceptsList(readJsonFile(cf, []));
  } catch {
    return [];
  }
}

function writeConceptsFile(root, concepts) {
  const cf = path.join(root, '.hub.concepts.json');
  writeJsonAtomic(cf, cleanConceptsList(concepts), true);
}

function readJsonFile(file, fallback) {
  if (!fs.existsSync(file)) return fallback;
  const raw = fs.readFileSync(file, 'utf8');
  return JSON.parse(raw);
}

function writeJsonAtomic(file, obj, keepPrev = false) {
  fs.mkdirSync(path.dirname(file), { recursive: true });
  if (keepPrev && fs.existsSync(file)) {
    const prev = path.join(path.dirname(file), '.' + path.basename(file, '.json') + '.prev.json');
    try { fs.copyFileSync(file, prev); } catch {}
  }
  const tmp = file + '.' + crypto.randomBytes(4).toString('hex') + '.tmp';
  fs.writeFileSync(tmp, JSON.stringify(obj, null, 2) + '\n', 'utf8');
  fs.renameSync(tmp, file);
}

function readFrontHeading(root) {
  const fp = path.join(root, 'FRONTPAGE.md');
  if (!fs.existsSync(fp)) return null;
  try {
    const head = fs.readFileSync(fp, 'utf8').slice(0, 8192);
    const m = /^#\s+(.+)$/m.exec(head);
    return m ? m[1].trim() : null;
  } catch {
    return null;
  }
}

function readTagsFile(root, hubJson) {
  const tf = path.join(root, '.hub.tags.json');
  if (fs.existsSync(tf)) {
    return readJsonFile(tf, []);
  }
  return Array.isArray(hubJson.tags) ? hubJson.tags : Array.isArray(hubJson.groups) ? hubJson.groups : [];
}

function writeTagsFile(root, tags) {
  const tf = path.join(root, '.hub.tags.json');
  const prev = path.join(root, '.hub.tags.prev.json');
  if (fs.existsSync(tf)) {
    try { fs.copyFileSync(tf, prev); } catch {}
  }
  const tmp = tf + '.' + crypto.randomBytes(4).toString('hex') + '.tmp';
  const lines = tags.map((t, i) => JSON.stringify(t) + (i < tags.length - 1 ? ',' : ''));
  fs.writeFileSync(tmp, '[\n' + lines.join('\n') + (lines.length ? '\n' : '') + ']\n', 'utf8');
  fs.renameSync(tmp, tf);
}

function loadConfig(root = currentRoot) {
  const hubFile = path.join(root, 'hub.json');
  const raw = readJsonFile(hubFile, {});
  const hasFront = fs.existsSync(path.join(root, 'FRONTPAGE.md'));
  const frontTitle = hasFront ? readFrontHeading(root) : null;
  const tags = readTagsFile(root, raw);
  const concepts = readConceptsFile(root);
  const served = loadServedList(root).map((s) => s.name);

  return {
    title: frontTitle || raw.title || path.basename(root),
    side: Array.isArray(raw.side) ? raw.side : [],
    ignore: Array.isArray(raw.ignore) ? raw.ignore : [],
    starter: Array.isArray(raw.starter) ? raw.starter : undefined,
    highlights: Array.isArray(raw.highlights) && raw.highlights.length ? raw.highlights : DEFAULT_HIGHLIGHTS,
    front: hasFront ? 'FRONTPAGE.md' : null,
    root: path.resolve(root),
    workspace: workspaceIdOf(root),
    rev: typeof raw.rev === 'number' ? raw.rev : 0,
    revs: raw.revs || { tags: 0, collections: 0, sheets: 0 },
    look: raw.look || undefined,
    ownLook: raw.ownLook !== undefined ? raw.ownLook : undefined,
    code: Array.isArray(raw.code) ? raw.code : undefined,
    tags,
    concepts,
    tagLog: Array.isArray(raw.tagLog) ? raw.tagLog : [],
    collections: Array.isArray(raw.collections) ? raw.collections : [],
    sheets: Array.isArray(raw.sheets) ? raw.sheets : [],
    alike: raw.alike || undefined,
    frontPics: Array.isArray(raw.frontPics) ? raw.frontPics : undefined,
    thumbsOff: Array.isArray(raw.thumbsOff) ? raw.thumbsOff : undefined,
    folderPics: Array.isArray(raw.folderPics) ? raw.folderPics : undefined,
    autoKeep: Array.isArray(raw.autoKeep) ? raw.autoKeep : undefined,
    locks: raw.locks || {},
    tagLocks: raw.tagLocks || {},
    collLocks: raw.collLocks || {},
    moveOver: raw.moveOver || undefined,
    tagFronts: Array.isArray(raw.tagFronts) ? raw.tagFronts : undefined,
    tagFrom: Array.isArray(raw.tagFrom) ? raw.tagFrom : undefined,
    scripts: Array.isArray(raw.scripts) ? raw.scripts : undefined,
    served,
  };
}

function saveConfigPatch(patch, root = currentRoot) {
  const hubFile = path.join(root, 'hub.json');
  const raw = readJsonFile(hubFile, {});
  const nextRev = (typeof raw.rev === 'number' ? raw.rev : 0) + 1;
  raw.revs = raw.revs || { tags: 0, collections: 0, sheets: 0 };

  if (typeof patch.title === 'string') {
    const clean = patch.title.trim().replace(/\s+/g, ' ');
    if (clean) {
      const fp = path.join(root, 'FRONTPAGE.md');
      if (fs.existsSync(fp)) {
        const md = fs.readFileSync(fp, 'utf8');
        const nextMd = /^#\s+.+$/m.test(md) ? md.replace(/^#\s+.+$/m, `# ${clean}`) : `# ${clean}\n\n${md}`;
        fs.writeFileSync(fp, nextMd, 'utf8');
      } else {
        raw.title = clean;
      }
    }
  }
  if (Array.isArray(patch.highlights)) {
    raw.highlights = patch.highlights
      .filter((h) => h && typeof h.id === 'string' && h.id && typeof h.color === 'string' && /^#[0-9a-fA-F]{6}$/.test(h.color))
      .map((h) => ({ id: h.id, name: String(h.name || '').trim() || 'Untitled', color: h.color }));
  }
  if (patch.look && typeof patch.look === 'object') raw.look = patch.look;
  if (Array.isArray(patch.ownLook)) {
    const cur = new Map((Array.isArray(raw.ownLook) ? raw.ownLook : []).map((e) => [e.k, e]));
    for (const e of patch.ownLook) {
      if (!e || typeof e.k !== 'string' || typeof e.v !== 'string') continue;
      const ts = Number(e.ts) || 0;
      const prev = cur.get(e.k);
      if (!prev || ts > (prev.ts || 0) || (ts === (prev.ts || 0) && e.v > prev.v)) {
        cur.set(e.k, { k: e.k, v: e.v, ts });
      }
    }
    raw.ownLook = [...cur.values()].sort((a, b) => a.k.localeCompare(b.k)).slice(0, 300);
  }
  if (Array.isArray(patch.code)) raw.code = [...new Set(patch.code.filter((c) => typeof c === 'string' && isSafeRel(c)))].slice(0, 500);

  const incomingTags = Array.isArray(patch.tags) ? patch.tags : Array.isArray(patch.groups) ? patch.groups : null;
  if (incomingTags) {
    const cleaned = incomingTags
      .filter((t) => t && typeof t.tag === 'string' && t.tag.trim())
      .map((t) => ({ ...t, rev: nextRev }));
    writeTagsFile(root, cleaned);
    delete raw.tags;
    delete raw.groups;
    raw.revs.tags = nextRev;
  }
  if (Array.isArray(patch.tagLog)) {
    const existing = Array.isArray(raw.tagLog) ? raw.tagLog : [];
    const seen = new Set(existing.map((r) => JSON.stringify(r)));
    for (const r of patch.tagLog) {
      const k = JSON.stringify(r);
      if (!seen.has(k)) { existing.push(r); seen.add(k); }
    }
    raw.tagLog = existing.slice(-1000);
  }
  if (Array.isArray(patch.collections)) {
    raw.collections = patch.collections.map((c) => ({ ...c, rev: nextRev }));
    raw.revs.collections = nextRev;
  }
  if (Array.isArray(patch.sheets)) {
    if (patch.sheets.length) raw.sheets = patch.sheets;
    else delete raw.sheets;
    raw.revs.sheets = nextRev;
  }
  if (patch.alike && typeof patch.alike === 'object') raw.alike = patch.alike;
  if (Array.isArray(patch.frontPics)) raw.frontPics = patch.frontPics.slice(0, 5);
  if (Array.isArray(patch.thumbsOff)) {
    if (patch.thumbsOff.length) raw.thumbsOff = patch.thumbsOff;
    else delete raw.thumbsOff;
  }
  if (Array.isArray(patch.folderPics)) {
    if (patch.folderPics.length) raw.folderPics = patch.folderPics;
    else delete raw.folderPics;
  }
  if (Array.isArray(patch.autoKeep)) {
    if (patch.autoKeep.length) raw.autoKeep = patch.autoKeep;
    else delete raw.autoKeep;
  }
  if (patch.locks && typeof patch.locks === 'object') raw.locks = patch.locks;
  if (patch.tagLocks && typeof patch.tagLocks === 'object') raw.tagLocks = patch.tagLocks;
  if (patch.collLocks && typeof patch.collLocks === 'object') raw.collLocks = patch.collLocks;
  if (patch.moveOver !== undefined) {
    if (patch.moveOver === null) delete raw.moveOver;
    else raw.moveOver = patch.moveOver;
  }
  if (Array.isArray(patch.tagFronts)) raw.tagFronts = patch.tagFronts;
  if (Array.isArray(patch.tagFrom)) raw.tagFrom = patch.tagFrom;

  raw.rev = nextRev;
  writeJsonAtomic(hubFile, raw, true);
  notifyFile('hub.json');
  return loadConfig(root);
}

// ---- EPUB & DOCX Helpers --------------------------------------------------------------
function xmlAttr(tag, name) {
  const m = new RegExp(`\\b${name}\\s*=\\s*(?:"([^"]*)"|'([^']*)')`, 'i').exec(tag);
  return m ? (m[1] ?? m[2] ?? '') : '';
}

function xmlDecode(s) {
  return String(s || '')
    .replace(/&amp;/g, '&')
    .replace(/&lt;/g, '<')
    .replace(/&gt;/g, '>')
    .replace(/&quot;/g, '"')
    .replace(/&#39;|&apos;/g, "'")
    .replace(/&#(\d+);/g, (_, n) => String.fromCharCode(Number(n)))
    .replace(/&#x([0-9a-fA-F]+);/g, (_, h) => String.fromCharCode(parseInt(h, 16)));
}

const epubCache = new Map();
function parseEpub(fullPath, relPath, mtimeSec) {
  const cached = epubCache.get(fullPath);
  if (cached && cached.mtimeSec === mtimeSec) return cached.entries;
  try {
    const zip = new AdmZip(fullPath);
    const container = zip.getEntry('META-INF/container.xml');
    if (!container) return [];
    const cXml = container.getData().toString('utf8');
    const opfPath = xmlAttr(cXml, 'full-path');
    if (!opfPath) return [];
    const opfEntry = zip.getEntry(opfPath);
    if (!opfEntry) return [];
    const opf = opfEntry.getData().toString('utf8');
    const opfDir = path.posix.dirname(opfPath);
    const joinOpf = (href) => {
      const clean = decodeURIComponent(String(href || '').split('#')[0]);
      if (!opfDir || opfDir === '.') return clean;
      return path.posix.normalize(path.posix.join(opfDir, clean));
    };

    const tagText = (name) => {
      const m = new RegExp(`<(?:dc:)?${name}\\b[^>]*>([\\s\\S]*?)<\\/(?:dc:)?${name}>`, 'i').exec(opf);
      return m ? xmlDecode(m[1].replace(/<[^>]+>/g, '')).trim() : '';
    };
    const bookTitle = tagText('title') || path.basename(relPath, '.epub');
    const creators = [...opf.matchAll(/<(?:dc:)?creator\b[^>]*>([\s\S]*?)<\/(?:dc:)?creator>/gi)]
      .map((m) => xmlDecode(m[1].replace(/<[^>]+>/g, '')).trim()).filter(Boolean).slice(0, 3);
    const dateMatch = /\b(\d{4})\b/.exec(tagText('date'));
    const bookInfo = {};
    if (creators.length) bookInfo.author = creators.join(', ').slice(0, 200);
    if (dateMatch) bookInfo.year = dateMatch[1];
    const pub = tagText('publisher');
    if (pub) bookInfo.publisher = pub.slice(0, 200);
    const lang = tagText('language');
    if (lang) bookInfo.language = lang.slice(0, 40);
    const desc = tagText('description');
    if (desc) bookInfo.about = desc.slice(0, 600);

    const manifest = new Map();
    for (const m of opf.matchAll(/<item\b([^>]*)\/?>/gi)) {
      const attrs = m[1];
      const id = xmlAttr(attrs, 'id');
      const href = xmlAttr(attrs, 'href');
      const mediaType = xmlAttr(attrs, 'media-type');
      const props = xmlAttr(attrs, 'properties');
      if (id && href) manifest.set(id, { href: joinOpf(href), mediaType, props });
    }

    // Try extracting TOC titles from nav or ncx
    const tocTitles = new Map();
    for (const item of manifest.values()) {
      if (item.props.includes('nav')) {
        const navEntry = zip.getEntry(item.href);
        if (navEntry) {
          const navDir = path.posix.dirname(item.href);
          const navHtml = navEntry.getData().toString('utf8');
          for (const a of navHtml.matchAll(/<a\b([^>]*)>([\s\S]*?)<\/a>/gi)) {
            const href = xmlAttr(a[1], 'href').split('#')[0];
            const label = xmlDecode(a[2].replace(/<[^>]+>/g, '')).replace(/\s+/g, ' ').trim();
            if (href && label) {
              const target = navDir && navDir !== '.' ? path.posix.normalize(path.posix.join(navDir, decodeURIComponent(href))) : decodeURIComponent(href);
              if (!tocTitles.has(target)) tocTitles.set(target, label);
            }
          }
        }
      } else if (item.mediaType === 'application/x-dtbncx+xml') {
        const ncxEntry = zip.getEntry(item.href);
        if (ncxEntry) {
          const ncxDir = path.posix.dirname(item.href);
          const ncx = ncxEntry.getData().toString('utf8');
          for (const np of ncx.matchAll(/<navPoint\b[\s\S]*?<text>([\s\S]*?)<\/text>[\s\S]*?<content\b([^>]*)\/?>/gi)) {
            const label = xmlDecode(np[1].replace(/<[^>]+>/g, '')).replace(/\s+/g, ' ').trim();
            const src = xmlAttr(np[2], 'src').split('#')[0];
            if (src && label) {
              const target = ncxDir && ncxDir !== '.' ? path.posix.normalize(path.posix.join(ncxDir, decodeURIComponent(src))) : decodeURIComponent(src);
              if (!tocTitles.has(target)) tocTitles.set(target, label);
            }
          }
        }
      }
    }

    const entries = [];
    for (const m of opf.matchAll(/<itemref\b([^>]*)\/?>/gi)) {
      const idref = xmlAttr(m[1], 'idref');
      const item = manifest.get(idref);
      if (!item || !zip.getEntry(item.href)) continue;
      const docEntry = {
        path: `${relPath}/${item.href}`,
        group: relPath,
        title: tocTitles.get(item.href) || path.posix.basename(item.href),
        bookTitle,
        side: false,
        front: false,
        changed: mtimeSec,
      };
      if (entries.length === 0 && Object.keys(bookInfo).length) docEntry.bookInfo = bookInfo;
      entries.push(docEntry);
    }
    epubCache.set(fullPath, { mtimeSec, entries });
    return entries;
  } catch {
    return [];
  }
}

function splitArchivePath(rel) {
  const m = /^(.+\.(?:epub|docx))\/(.+)$/i.exec(rel);
  if (!m) return null;
  return { archive: m[1], inner: m[2] };
}

function docxToHtml(fullPath) {
  const zip = new AdmZip(fullPath);
  const entry = zip.getEntry('word/document.xml');
  if (!entry) throw new Error('no word/document.xml');
  const xml = entry.getData().toString('utf8');
  const lines = [];
  const esc = (s) => s.replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;');
  for (const pm of xml.matchAll(/<w:p\b[^>]*>([\s\S]*?)<\/w:p>/g)) {
    const pXml = pm[1];
    const styleMatch = /<w:pStyle\b[^>]*w:val="([^"]+)"/i.exec(pXml);
    const style = styleMatch ? styleMatch[1].toLowerCase() : '';
    let tag = 'p';
    const hm = /heading\s*([1-6])/i.exec(style);
    if (hm) tag = `h${hm[1]}`;
    else if (style === 'title') tag = 'h1';
    else if (style.includes('quote')) tag = 'blockquote';

    let text = '';
    for (const rm of pXml.matchAll(/<w:r\b[^>]*>([\s\S]*?)<\/w:r>/g)) {
      const rXml = rm[1];
      const pieces = [...rXml.matchAll(/<w:t\b[^>]*>([\s\S]*?)<\/w:t>/g)].map((t) => xmlDecode(t[1])).join('');
      if (!pieces) continue;
      let chunk = esc(pieces);
      if (/<w:b(?:\s|\/|>)/.test(rXml) && !/<w:b\b[^>]*w:val="0"/.test(rXml)) chunk = `<strong>${chunk}</strong>`;
      if (/<w:i(?:\s|\/|>)/.test(rXml) && !/<w:i\b[^>]*w:val="0"/.test(rXml)) chunk = `<em>${chunk}</em>`;
      text += chunk;
    }
    if (text.trim()) lines.push(`<${tag}>${text}</${tag}>`);
  }
  return lines.join('\n') || '<p></p>';
}

// ---- Markdown / HTML Metadata Extraction ----------------------------------------------
function parseMarkdownMeta(fullPath, fallbackTitle) {
  try {
    const fd = fs.openSync(fullPath, 'r');
    const buf = Buffer.alloc(65536);
    const n = fs.readSync(fd, buf, 0, buf.length, 0);
    fs.closeSync(fd);
    let text = buf.subarray(0, n).toString('utf8').replace(/\r\n?/g, '\n');
    let fmTitle = null;
    const tags = [];

    if (text.startsWith('---\n')) {
      const end = text.indexOf('\n---', 4);
      const endDots = text.indexOf('\n...', 4);
      const closeIdx = end >= 0 && (endDots < 0 || end < endDots) ? end : endDots;
      if (closeIdx >= 0) {
        const fm = text.slice(4, closeIdx);
        text = text.slice(closeIdx + 4);
        const tm = /^title:\s*(.+)$/m.exec(fm);
        if (tm) fmTitle = tm[1].trim().replace(/^["']|["']$/g, '');
        const inlineTags = /^tags:\s*\[([^\]]*)\]/m.exec(fm);
        const rawTags = [];
        if (inlineTags) {
          rawTags.push(...inlineTags[1].split(','));
        } else {
          const singleLine = /^tags:\s*(.+)$/m.exec(fm);
          if (singleLine && singleLine[1].trim()) {
            rawTags.push(...singleLine[1].split(','));
          } else {
            const block = /^tags:\s*\n((?:\s*-\s*.+\n?)+)/m.exec(fm);
            if (block) {
              for (const line of block[1].split('\n')) {
                const lm = /^\s*-\s*(.+)$/.exec(line);
                if (lm) rawTags.push(lm[1]);
              }
            }
          }
        }
        const seen = new Set();
        for (const rt of rawTags) {
          const clean = rt.trim().replace(/^["']|["']$/g, '').replace(/^#/, '').trim().replace(/\s+/g, '-');
          if (!clean || clean.length > 160 || /[\x00-\x1f]/.test(clean)) continue;
          const low = clean.toLowerCase();
          if (!seen.has(low) && tags.length < 32) { seen.add(low); tags.push(clean); }
        }
      }
    }
    const h1 = /^#\s+(.+)$/m.exec(text);
    const title = (h1 ? h1[1].trim() : null) || fmTitle || fallbackTitle;
    return { title, tags };
  } catch {
    return { title: fallbackTitle, tags: [] };
  }
}

function parseHtmlMeta(fullPath, fallbackTitle) {
  try {
    const fd = fs.openSync(fullPath, 'r');
    const buf = Buffer.alloc(65536);
    const n = fs.readSync(fd, buf, 0, buf.length, 0);
    fs.closeSync(fd);
    const head = buf.subarray(0, n).toString('utf8');
    const tm = /<title[^>]*>([\s\S]*?)<\/title>/i.exec(head);
    const title = tm ? xmlDecode(tm[1]).replace(/\s+/g, ' ').trim() || fallbackTitle : fallbackTitle;
    const isGauntlet = /<html\b[^>]*\bdata-skin\b/i.test(head);
    const isBookmarks = /^\s*<!DOCTYPE NETSCAPE-Bookmark-file/i.test(head);
    return { title, isGauntlet, isBookmarks };
  } catch {
    return { title: fallbackTitle, isGauntlet: false, isBookmarks: false };
  }
}

function hasHttpsLink(fullPath) {
  try {
    const fd = fs.openSync(fullPath, 'r');
    const buf = Buffer.alloc(65536);
    const n = fs.readSync(fd, buf, 0, buf.length, 0);
    fs.closeSync(fd);
    return buf.subarray(0, n).toString('utf8').includes('https://');
  } catch {
    return false;
  }
}

function naturalCmp(a, b) {
  return a.localeCompare(b, undefined, { numeric: true, sensitivity: 'base' });
}

function listDocs(root = currentRoot) {
  const cfg = loadConfig(root);
  const ignoreSet = new Set((cfg.ignore || []).map((x) => String(x).toLowerCase()));
  const sideSet = new Set(cfg.side || []);
  const namesMap = readJsonFile(path.join(root, '.names.json'), {});
  const out = [];

  function walk(dir, prefix) {
    let entries;
    try { entries = fs.readdirSync(dir, { withFileTypes: true }); } catch { return; }
    entries.sort((a, b) => naturalCmp(a.name, b.name));

    for (const ent of entries) {
      const name = ent.name;
      if (name.startsWith('.') || name === 'node_modules') continue;
      const rel = prefix ? `${prefix}/${name}` : name;
      if (rel === 'notes' || rel === 'hub.json' || isKeptByAnother(rel)) continue;
      if (ignoreSet.has(name.toLowerCase()) || ignoreSet.has(rel.toLowerCase())) continue;

      const full = path.join(dir, name);
      let st;
      try { st = fs.statSync(full); } catch { continue; }

      if (st.isDirectory()) {
        walk(full, rel);
        continue;
      }
      if (!st.isFile()) continue;

      const ext = path.extname(name).toLowerCase();
      const changed = Math.floor(st.mtimeMs / 1000);
      const group = prefix || '';
      const asked = namesMap[rel];
      const baseTitle = asked ? path.posix.basename(asked) : name;

      if (ext === '.epub') {
        const chapters = parseEpub(full, rel, changed);
        for (const ch of chapters) {
          if (asked) ch.asked = asked + ch.path.slice(rel.length);
          out.push(ch);
        }
        continue;
      }

      if (MD_EXT.has(ext)) {
        const { title, tags } = parseMarkdownMeta(full, baseTitle);
        const item = {
          path: rel,
          group,
          title,
          side: sideSet.has(rel),
          front: name === 'FRONTPAGE.md',
          changed,
        };
        if (tags.length) item.tags = tags;
        if (asked) item.asked = asked;
        out.push(item);
        continue;
      }

      if (HTML_EXT.has(ext)) {
        const { title, isGauntlet, isBookmarks } = parseHtmlMeta(full, baseTitle);
        const item = {
          path: rel,
          group,
          title,
          side: sideSet.has(rel),
          front: false,
          changed,
        };
        if (isGauntlet) item.site = 'gauntlet';
        if (isBookmarks) item.links = true;
        if (asked) item.asked = asked;
        out.push(item);
        continue;
      }

      if (ext === '.docx') {
        const item = { path: rel, group, title: baseTitle, side: sideSet.has(rel), front: false, changed };
        if (asked) item.asked = asked;
        out.push(item);
        continue;
      }

      if (MEDIA_EXT.has(ext) || CODE_EXT.has(ext) || CODE_NAMES.has(name)) {
        const item = { path: rel, group, title: baseTitle, side: sideSet.has(rel), front: false, changed };
        if (LINK_EXT.has(ext) && hasHttpsLink(full)) item.links = true;
        if (asked) item.asked = asked;
        out.push(item);
      }
    }
  }

  walk(root, '');
  return out;
}

// ---- Notes Storage --------------------------------------------------------------------
const notesPathOf = (root = currentRoot) => path.join(root, 'notes', 'notes.json');

function loadNotes(root = currentRoot) {
  const file = notesPathOf(root);
  if (!fs.existsSync(file)) return [];
  const data = readJsonFile(file, []);
  if (!Array.isArray(data)) throw new Error('notes.json is damaged and was left as it is; repair or remove it');
  return data;
}

function saveNotes(list, root = currentRoot) {
  const file = notesPathOf(root);
  writeJsonAtomic(file, list, true);
  notifyFile('notes/notes.json');
}

// ---- Served Folders / Hubs / Affirmations / Meta --------------------------------------
function loadServedList(root = currentRoot) {
  const file = path.join(STATE_DIR, 'served.json');
  const data = readJsonFile(file, { folders: [] });
  const ws = path.resolve(root);
  return (data.folders || []).filter((f) => path.resolve(f.workspace || '') === ws);
}

function loadAffirmations() {
  const file = path.join(STATE_DIR, 'affirmations.json');
  const data = readJsonFile(file, { items: [], removed: [] });
  return {
    items: Array.isArray(data.items) ? data.items : [],
    removed: Array.isArray(data.removed) ? data.removed : [],
  };
}

function mergeAffirmations(cur, incoming) {
  const removedMap = new Map((cur.removed || []).map((r) => [r.id, r]));
  for (const r of incoming.removed || []) {
    if (!r?.id) continue;
    const prev = removedMap.get(r.id);
    if (!prev || (r.at && (!prev.at || r.at < prev.at))) removedMap.set(r.id, { id: r.id, at: r.at || new Date().toISOString() });
  }
  const itemMap = new Map((cur.items || []).map((i) => [i.id, i]));
  for (const i of incoming.items || []) {
    if (!i?.id || !String(i.text || '').trim()) continue;
    const prev = itemMap.get(i.id);
    if (!prev || (i.createdAt && prev.createdAt && i.createdAt < prev.createdAt)) {
      itemMap.set(i.id, { id: i.id, text: String(i.text).slice(0, 2000), createdAt: i.createdAt || new Date().toISOString() });
    }
  }
  for (const id of removedMap.keys()) itemMap.delete(id);
  const items = [...itemMap.values()].sort((a, b) => (b.createdAt || '').localeCompare(a.createdAt || '') || a.id.localeCompare(b.id)).slice(0, 2000);
  const removed = [...removedMap.values()].sort((a, b) => a.id.localeCompare(b.id)).slice(-10000);
  return { items, removed };
}

function readMetaStore(root = currentRoot) {
  const file = path.join(root, '.hub-meta.jsonl');
  const byPath = new Map();
  let maxRev = 0;
  if (fs.existsSync(file)) {
    const lines = fs.readFileSync(file, 'utf8').split('\n');
    for (const line of lines) {
      if (!line.trim()) continue;
      try {
        const obj = JSON.parse(line);
        if (obj?.path) {
          byPath.set(obj.path, obj);
          if (typeof obj.rev === 'number' && obj.rev > maxRev) maxRev = obj.rev;
        }
      } catch {}
    }
  }
  return { byPath, maxRev };
}

function appendMetaEntries(entries, root = currentRoot) {
  const file = path.join(root, '.hub-meta.jsonl');
  const text = entries.map((e) => JSON.stringify(e)).join('\n') + '\n';
  fs.appendFileSync(file, text, 'utf8');
}

// ---- Storage Measurement --------------------------------------------------------------
function dirSize(dir) {
  let total = 0;
  let entries;
  try { entries = fs.readdirSync(dir, { withFileTypes: true }); } catch { return 0; }
  for (const e of entries) {
    if (e.name === 'node_modules') continue;
    const full = path.join(dir, e.name);
    try {
      const st = fs.lstatSync(full);
      if (st.isSymbolicLink()) continue;
      if (st.isDirectory()) total += dirSize(full);
      else if (st.isFile()) total += st.size;
    } catch {}
  }
  return total;
}

// ---- Links File Parsing & Cards HTML --------------------------------------------------
function parseLinksFile(fullPath) {
  const raw = fs.readFileSync(fullPath, 'utf8');
  const ext = path.extname(fullPath).toLowerCase();
  const items = [];
  const picRe = /\.(jpg|jpeg|jfif|png|apng|gif|webp|avif|bmp|svg|ico|heic|heif)(\?|$|\/)/i;
  const vidRe = /\.(mp4|m4v|webm|mov|ogv|mkv)(\?|$|\/)/i;
  const audRe = /\.(mp3|m4a|aac|ogg|oga|opus|wav|flac|weba)(\?|$|\/)/i;

  const classify = (u) => {
    if (vidRe.test(u)) return 'video';
    if (audRe.test(u)) return 'audio';
    if (picRe.test(u)) return 'image';
    return 'page';
  };

  if (ext === '.json') {
    try {
      const parsed = JSON.parse(raw);
      const list = Array.isArray(parsed) ? parsed : Array.isArray(parsed.items) ? parsed.items : [parsed];
      for (const obj of list) {
        if (!obj || typeof obj !== 'object') continue;
        const thumb = obj.thumbnailUrl || obj.thumb || '';
        const dm = obj.directMedia || obj.mediaUrl || obj.directUrls || obj.ytDlpUrls || [];
        const urls = Array.isArray(dm) ? dm : dm ? [dm] : [];
        const media = urls.filter((u) => typeof u === 'string' && u.startsWith('https://')).map((url) => ({ url, kind: classify(url) }));
        const page = obj.mediaPage || obj.sourcePage || obj.linkUrl || obj.postUrl || '';
        if (thumb || media.length || page) {
          items.push({ title: String(obj.title || page || thumb || ''), thumb: thumb.startsWith('https://') ? thumb : '', preview: '', page: page.startsWith('https://') ? page : '', media });
        }
      }
      if (items.length) return items;
    } catch {}
  }

  if (ext === '.html' || ext === '.htm') {
    for (const m of raw.matchAll(/<a\b[^>]*href="(https:\/\/[^"]+)"[^>]*>([\s\S]*?)<\/a>/gi)) {
      items.push({ title: xmlDecode(m[2].replace(/<[^>]+>/g, '')).trim() || m[1], thumb: '', preview: '', page: m[1], media: [] });
    }
    return items;
  }

  const seen = new Set();
  for (const m of raw.matchAll(/https:\/\/[^\s"'<>)\]]+/g)) {
    const u = m[0];
    if (seen.has(u)) continue;
    seen.add(u);
    const kind = classify(u);
    items.push({
      title: u,
      thumb: kind === 'image' ? u : '',
      preview: '',
      page: kind === 'page' ? u : '',
      media: kind === 'video' || kind === 'audio' ? [{ url: u, kind }] : [],
    });
  }
  return items;
}

// ---- Express App Setup ----------------------------------------------------------------
const app = express();
app.disable('x-powered-by');

app.use((req, res, next) => {
  res.setHeader('X-Content-Type-Options', 'nosniff');
  res.setHeader('Referrer-Policy', 'no-referrer');
  next();
});

// JSON body parser for API routes (except /api/upload which takes raw bytes)
app.use((req, res, next) => {
  if (req.path === '/api/upload') return next();
  express.json({ limit: '2mb' })(req, res, next);
});

// ---- Static Hub Frontend Files --------------------------------------------------------
function sendHubFile(res, relFile, contentType) {
  const full = path.join(HUB_DIR, relFile);
  if (!fs.existsSync(full)) return res.status(404).end();
  res.setHeader('Cache-Control', 'no-cache');
  if (contentType) res.setHeader('Content-Type', contentType);
  res.sendFile(full);
}

app.get('/', (_req, res) => sendHubFile(res, 'index.html', 'text/html; charset=utf-8'));
app.get('/app.js', (_req, res) => sendHubFile(res, 'app.js', 'application/javascript; charset=utf-8'));
app.get('/local.js', (_req, res) => sendHubFile(res, 'local.js', 'application/javascript; charset=utf-8'));
app.get('/vault.js', (_req, res) => sendHubFile(res, 'vault.js', 'application/javascript; charset=utf-8'));
app.get('/sw.js', (_req, res) => sendHubFile(res, 'sw.js', 'application/javascript; charset=utf-8'));
app.get('/manifest.webmanifest', (_req, res) => sendHubFile(res, 'manifest.webmanifest', 'application/manifest+json; charset=utf-8'));
app.get('/icon-192.png', (_req, res) => sendHubFile(res, 'icon-192.png', 'image/png'));
app.get('/icon-512.png', (_req, res) => sendHubFile(res, 'icon-512.png', 'image/png'));
app.get('/apple-touch-icon.png', (_req, res) => sendHubFile(res, 'apple-touch-icon.png', 'image/png'));
app.get('/trust', (_req, res) => sendHubFile(res, 'trust.html', 'text/html; charset=utf-8'));
app.get('/trust.js', (_req, res) => sendHubFile(res, 'trust.js', 'application/javascript; charset=utf-8'));

app.get('/js/:name', (req, res) => {
  const name = req.params.name;
  if (!/^[a-z0-9-]+\.js$/.test(name)) return res.status(404).end();
  sendHubFile(res, path.join('js', name), 'application/javascript; charset=utf-8');
});

app.get('/apps/:name', (req, res) => {
  const name = req.params.name;
  if (!/^[a-z0-9-]+\.html$/.test(name)) return res.status(404).end();
  sendHubFile(res, path.join('apps', name), 'text/html; charset=utf-8');
});

// ---- Vendor Assets --------------------------------------------------------------------
app.get('/vendor/marked.js', (_req, res) => res.sendFile(path.join(NODE_MODULES, 'marked', 'lib', 'marked.umd.js')));
app.get('/vendor/highlight.js', (_req, res) => res.sendFile(path.join(NODE_MODULES, '@highlightjs', 'cdn-assets', 'highlight.min.js')));
app.get('/vendor/purify.js', (_req, res) => res.sendFile(path.join(NODE_MODULES, 'dompurify', 'dist', 'purify.min.js')));
app.get('/vendor/pdf.mjs', (_req, res) => res.type('application/javascript').sendFile(path.join(NODE_MODULES, 'pdfjs-dist', 'legacy', 'build', 'pdf.min.mjs')));
app.get('/vendor/pdf.worker.mjs', (_req, res) => res.type('application/javascript').sendFile(path.join(NODE_MODULES, 'pdfjs-dist', 'legacy', 'build', 'pdf.worker.min.mjs')));

app.get('/vendor/pdfjs/cmaps/:name', (req, res) => {
  if (!/^[A-Za-z0-9_-]+\.bcmap$/.test(req.params.name)) return res.status(404).end();
  const f = path.join(NODE_MODULES, 'pdfjs-dist', 'cmaps', req.params.name);
  if (!fs.existsSync(f)) return res.status(404).end();
  res.sendFile(f);
});

app.get('/vendor/pdfjs/standard_fonts/:name', (req, res) => {
  if (!/^[A-Za-z0-9_-]+\.(pfb|ttf)$/.test(req.params.name)) return res.status(404).end();
  const f = path.join(NODE_MODULES, 'pdfjs-dist', 'standard_fonts', req.params.name);
  if (!fs.existsSync(f)) return res.status(404).end();
  res.sendFile(f);
});

const FONT_FAMILIES = [
  'atkinson-hyperlegible', 'opendyslexic', 'dotgothic16', 'jersey-10',
  'handjet', 'space-grotesk', 'dm-mono', 'space-mono', 'syne-mono', 'ballet', 'pinyon-script',
];
app.get('/vendor/fonts/:name', (req, res) => {
  const name = req.params.name;
  if (!/^[a-z0-9-]+\.woff2$/.test(name)) return res.status(404).end();
  const fam = FONT_FAMILIES.find((f) => name.startsWith(f + '-'));
  if (!fam) return res.status(404).end();
  const full = path.join(NODE_MODULES, '@fontsource', fam, 'files', name);
  if (!fs.existsSync(full)) return res.status(404).end();
  res.type('font/woff2').sendFile(full);
});

// Document engine (marginalia-engine shim)
app.get('/vendor/marginalia/manifest.json', (_req, res) => {
  res.setHeader('Cache-Control', 'no-cache');
  res.sendFile(path.join(SHIMS_DIR, 'marginalia', 'manifest.json'));
});
app.get(/^\/vendor\/marginalia\/([^/]+)\/(.+)$/, (req, res) => {
  const file = req.params[1];
  if (!/^[a-z0-9_/-]+\.(js|css|wasm)$/.test(file) || file.includes('..')) return res.status(404).end();
  const full = path.join(SHIMS_DIR, 'marginalia', file);
  if (!fs.existsSync(full)) return res.status(404).end();
  res.setHeader('Cache-Control', 'no-cache');
  res.type(mimeOf(full)).sendFile(full);
});

// Devbox console
app.get('/vendor/devbox/manifest.json', (_req, res) => {
  const f = path.join(NODE_MODULES, 'devbox', 'dist', 'manifest.json');
  if (!fs.existsSync(f)) return res.status(404).end();
  res.setHeader('Cache-Control', 'no-cache');
  res.sendFile(f);
});
app.get(/^\/vendor\/devbox\/([^/]+)\/([^/]+)$/, (req, res) => {
  const file = req.params[1];
  if (!/^[a-z0-9_-]+\.(js|css)$/.test(file)) return res.status(404).end();
  const f = path.join(NODE_MODULES, 'devbox', 'dist', file);
  if (!fs.existsSync(f)) return res.status(404).end();
  res.setHeader('Cache-Control', 'no-cache');
  res.type(mimeOf(f)).sendFile(f);
});

// OCR & HEIC vendor routes
app.get('/vendor/ocr/:name', (req, res) => {
  const map = {
    'tesseract.esm.min.js': path.join(NODE_MODULES, 'tesseract.js', 'dist', 'tesseract.esm.min.js'),
    'worker.min.js': path.join(NODE_MODULES, 'tesseract.js', 'dist', 'worker.min.js'),
    'tesseract-core-simd-lstm.wasm.js': path.join(NODE_MODULES, 'tesseract.js-core', 'tesseract-core-simd-lstm.wasm.js'),
    'tesseract-core-lstm.wasm.js': path.join(NODE_MODULES, 'tesseract.js-core', 'tesseract-core-lstm.wasm.js'),
    'eng.traineddata.gz': path.join(NODE_MODULES, '@tesseract.js-data', 'eng', '4.0.0_best_int', 'eng.traineddata.gz'),
  };
  const f = map[req.params.name];
  if (!f || !fs.existsSync(f)) return res.status(404).end();
  res.type(mimeOf(f)).sendFile(f);
});

app.get('/vendor/heic/:name', (req, res) => {
  const map = {
    'worker.mjs': path.join(HUB_DIR, 'js', 'heic-worker.mjs'),
    'libheif.mjs': path.join(NODE_MODULES, 'libheif-js', 'libheif-wasm', 'libheif-bundle.mjs'),
    'gifenc.mjs': path.join(NODE_MODULES, 'gifenc', 'dist', 'gifenc.esm.js'),
  };
  const f = map[req.params.name];
  if (!f || !fs.existsSync(f)) return res.status(404).end();
  res.type('application/javascript').sendFile(f);
});

// ---- Raw File Serving (with Range, EPUB, DOCX media) ----------------------------------
app.get(/^\/raw\/(.+)$/, (req, res) => {
  const rel = decodeURIComponent(req.params[0]);
  const arch = splitArchivePath(rel);
  if (arch) {
    const archFull = resolveInWorkspace(arch.archive);
    if (!archFull || !fs.existsSync(archFull)) return res.status(404).json({ error: 'no such file' });
    try {
      const zip = new AdmZip(archFull);
      if (arch.archive.toLowerCase().endsWith('.docx') && !arch.inner.startsWith('word/media/')) {
        return res.status(404).json({ error: 'no such file' });
      }
      const entry = zip.getEntry(arch.inner);
      if (!entry) return res.status(404).json({ error: 'no such file' });
      const data = entry.getData();
      res.setHeader('Content-Type', mimeOf(arch.inner));
      res.setHeader('Cache-Control', 'no-store');
      return res.send(data);
    } catch {
      return res.status(500).json({ error: 'could not read archive' });
    }
  }

  const full = resolveInWorkspace(rel);
  if (!full || !fs.existsSync(full)) return res.status(404).json({ error: 'no such file' });
  let st;
  try { st = fs.statSync(full); } catch { return res.status(404).json({ error: 'no such file' }); }
  if (!st.isFile()) return res.status(404).json({ error: 'no such file' });

  const type = mimeOf(full);
  res.setHeader('Content-Type', type);
  res.setHeader('Accept-Ranges', 'bytes');
  res.setHeader('Cache-Control', 'no-store');

  const range = req.headers.range;
  if (range) {
    const m = /^bytes=(\d*)-(\d*)$/.exec(range);
    if (!m) return res.status(416).end();
    const start = m[1] ? Number(m[1]) : Math.max(0, st.size - Number(m[2]));
    const end = m[2] ? Math.min(st.size - 1, Number(m[2])) : st.size - 1;
    if (start > end || start >= st.size) {
      res.setHeader('Content-Range', `bytes */${st.size}`);
      return res.status(416).end();
    }
    res.status(206);
    res.setHeader('Content-Range', `bytes ${start}-${end}/${st.size}`);
    res.setHeader('Content-Length', String(end - start + 1));
    return fs.createReadStream(full, { start, end }).pipe(res);
  }

  res.setHeader('Content-Length', String(st.size));
  fs.createReadStream(full).pipe(res);
});

// ---- Cards Gallery Page (/cards/<file>) -----------------------------------------------
app.get(/^\/cards\/(.+)$/, (req, res) => {
  const rel = decodeURIComponent(req.params[0]);
  const full = resolveInWorkspace(rel);
  if (!full || !fs.existsSync(full)) return res.status(404).send('Not found');
  const items = parseLinksFile(full);
  const paper = /^[0-9a-f]{6}$/i.test(String(req.query.paper || '')) ? '#' + req.query.paper : '#fdfcf7';
  const ink = /^[0-9a-f]{6}$/i.test(String(req.query.ink || '')) ? '#' + req.query.ink : '#1d1b16';
  const accent = /^[0-9a-f]{6}$/i.test(String(req.query.accent || '')) ? '#' + req.query.accent : '#8c2f1b';
  const esc = (s) => String(s || '').replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;');
  const cardsHtml = items.map((it, i) => {
    const href = it.page || it.thumb || it.media?.[0]?.url || '';
    return `<a class="card" id="item-${i}" href="${esc(href)}" target="_blank" rel="noopener">
      ${it.thumb ? `<img src="${esc(it.thumb)}" loading="lazy" alt="">` : ''}
      <div class="t">${esc(it.title || href)}</div>
    </a>`;
  }).join('');
  res.type('text/html; charset=utf-8').send(`<!doctype html><html><head><meta charset="utf-8"><style>
    body{margin:16px;background:${paper};color:${ink};font:14px/1.4 sans-serif}
    .grid{display:grid;grid-template-columns:repeat(auto-fill,minmax(180px,1fr));gap:12px}
    .card{display:block;text-decoration:none;color:inherit;border:1px solid rgba(128,128,128,.25);border-radius:8px;overflow:hidden;padding:8px}
    .card img{width:100%;height:140px;object-fit:cover;border-radius:4px;margin-bottom:6px}
    .card .t{overflow:hidden;text-overflow:ellipsis;white-space:nowrap;color:${accent}}
  </style></head><body><div class="grid">${cardsHtml}</div></body></html>`);
});

// ---- Core Session, Device, Storage, Trust, Events -------------------------------------
app.get('/api/session', (_req, res) => {
  res.json({ device: { id: 'local', name: 'This computer' }, local: true, here: true, tls: false });
});

app.get('/api/device', (_req, res) => {
  res.json({
    profile: 'desktop',
    cores: os.cpus().length || 4,
    memoryMB: Math.round(os.totalmem() / (1024 * 1024)),
    maxUploadMB: 200,
    maxUpload: 200 * 1024 * 1024,
    watchMs: 1000,
    maxConnections: 64,
    quotaMB: Number(process.env.HUB_QUOTA_MB || 20480),
  });
});

app.get('/api/storage', (_req, res) => {
  const quotaMB = Number(process.env.HUB_QUOTA_MB || 20480);
  const used = dirSize(currentRoot);
  res.json({ used, quota: quotaMB * 1024 * 1024, free: 0 });
});

app.get('/api/trust', (_req, res) => {
  res.setHeader('Cross-Origin-Resource-Policy', 'cross-origin');
  res.json({ fingerprint: '', encrypted: false, scope: 'local' });
});

app.get('/api/events', (req, res) => {
  res.setHeader('Content-Type', 'text/event-stream');
  res.setHeader('Cache-Control', 'no-cache');
  res.setHeader('Connection', 'keep-alive');
  res.flushHeaders?.();
  res.write(': connected\n\n');
  sseClients.add(res);
  const hb = setInterval(() => { try { res.write(': ping\n\n'); } catch {} }, 25000);
  req.on('close', () => { clearInterval(hb); sseClients.delete(res); });
});

// ---- Config, Tags, Collections, Copies ------------------------------------------------
app.get('/api/config', (_req, res) => {
  try { res.json(loadConfig()); } catch (e) { res.status(500).json({ error: e.message }); }
});

app.put('/api/config', (req, res) => {
  try {
    const body = req.body || {};
    res.json(saveConfigPatch(body));
  } catch (e) {
    res.status(500).json({ error: e.message });
  }
});

app.post('/api/tags', (req, res) => {
  try {
    const { base, set = [], add = [], drop = [], log = [] } = req.body || {};
    if (typeof base !== 'number') return res.status(400).json({ error: 'base required' });
    const cfg = loadConfig();
    const tags = [...(cfg.tags || [])];
    const dropSet = new Set((drop || []).map((d) => String(d).toLowerCase()));
    const kept = tags.filter((t) => !dropSet.has(String(t.tag || '').toLowerCase()));
    const byKey = new Map(kept.map((t, i) => [String(t.tag).toLowerCase(), i]));

    for (const t of set || []) {
      if (!t?.tag) continue;
      const k = String(t.tag).toLowerCase();
      if (byKey.has(k)) kept[byKey.get(k)] = t;
      else { byKey.set(k, kept.length); kept.push(t); }
    }
    for (const t of add || []) {
      if (!t?.tag) continue;
      const k = String(t.tag).toLowerCase();
      if (!byKey.has(k)) return res.status(409).json(cfg);
      const cur = kept[byKey.get(k)];
      cur.items = [...(cur.items || []), ...(t.items || [])];
    }
    res.json(saveConfigPatch({ tags: kept, tagLog: log }));
  } catch (e) {
    res.status(500).json({ error: e.message });
  }
});

app.post('/api/collections', (req, res) => {
  try {
    const { base, set = [], drop = [] } = req.body || {};
    if (typeof base !== 'number') return res.status(400).json({ error: 'base required' });
    const cfg = loadConfig();
    const dropSet = new Set(drop || []);
    const kept = (cfg.collections || []).filter((c) => !dropSet.has(c.id));
    const byId = new Map(kept.map((c, i) => [c.id, i]));
    for (const c of set || []) {
      if (!c?.id) continue;
      if (byId.has(c.id)) kept[byId.get(c.id)] = c;
      else { byId.set(c.id, kept.length); kept.push(c); }
    }
    res.json(saveConfigPatch({ collections: kept }));
  } catch (e) {
    res.status(500).json({ error: e.message });
  }
});

app.get('/api/concepts', (_req, res) => {
  try {
    res.json(readConceptsFile(currentRoot));
  } catch (e) {
    res.status(500).json({ error: e.message });
  }
});

app.put('/api/concepts', (req, res) => {
  try {
    const incoming = Array.isArray(req.body) ? req.body : req.body?.concepts;
    if (!Array.isArray(incoming)) return res.status(400).json({ error: 'concepts array required' });
    const cleaned = cleanConceptsList(incoming);
    writeConceptsFile(currentRoot, cleaned);
    notifyFile('.hub.concepts.json');
    res.json(cleaned);
  } catch (e) {
    res.status(500).json({ error: e.message });
  }
});

app.get('/api/config/copies', (_req, res) => {
  try {
    const files = fs.readdirSync(currentRoot).filter((f) => /^\.hub\.(moveover|kept)\.\d{8}T\d{6}-[0-9a-f]{4}\.json$/.test(f));
    const list = files.map((copy) => {
      const st = fs.statSync(path.join(currentRoot, copy));
      return {
        copy,
        at: Math.floor(st.mtimeMs),
        size: st.size,
        kept: copy.startsWith('.hub.kept.'),
        details: fs.existsSync(path.join(currentRoot, copy + '.meta.jsonl')),
      };
    }).sort((a, b) => a.at - b.at);
    res.json(list);
  } catch {
    res.json([]);
  }
});

app.post('/api/config/copy', (req, res) => {
  try {
    const kept = req.query.keep === '1';
    const now = new Date();
    const pad = (n) => String(n).padStart(2, '0');
    const stamp = `${now.getUTCFullYear()}${pad(now.getUTCMonth() + 1)}${pad(now.getUTCDate())}T${pad(now.getUTCHours())}${pad(now.getUTCMinutes())}${pad(now.getUTCSeconds())}`;
    const name = `.hub.${kept ? 'kept' : 'moveover'}.${stamp}-${crypto.randomBytes(2).toString('hex')}.json`;
    const hubFile = path.join(currentRoot, 'hub.json');
    fs.writeFileSync(path.join(currentRoot, name), fs.existsSync(hubFile) ? fs.readFileSync(hubFile) : '{}');
    const tf = path.join(currentRoot, '.hub.tags.json');
    if (fs.existsSync(tf)) fs.copyFileSync(tf, path.join(currentRoot, name + '.tags.json'));
    const mf = path.join(currentRoot, '.hub-meta.jsonl');
    fs.writeFileSync(path.join(currentRoot, name + '.meta.jsonl'), fs.existsSync(mf) ? fs.readFileSync(mf) : '');
    res.json({ copy: name, at: Date.now(), kept, details: true });
  } catch (e) {
    res.status(500).json({ error: e.message });
  }
});

app.delete('/api/config/copy', (req, res) => {
  const copy = String(req.query.copy || '');
  if (!/^\.hub\.(moveover|kept)\.\d{8}T\d{6}-[0-9a-f]{4}\.json$/.test(copy)) return res.status(404).json({ error: 'no such copy' });
  const full = path.join(currentRoot, copy);
  if (!fs.existsSync(full)) return res.status(404).json({ error: 'no such copy' });
  fs.rmSync(full, { force: true });
  fs.rmSync(full + '.tags.json', { force: true });
  fs.rmSync(full + '.meta.jsonl', { force: true });
  res.json({ copy, letGo: true });
});

app.get('/api/config/copy/file', (req, res) => {
  const copy = String(req.query.copy || '');
  const part = String(req.query.part || 'settings');
  if (!/^\.hub\.(moveover|kept)\.\d{8}T\d{6}-[0-9a-f]{4}\.json$/.test(copy)) return res.status(404).json({ error: 'no such copy' });
  const suffix = part === 'settings' ? '' : part === 'tags' ? '.tags.json' : part === 'details' ? '.meta.jsonl' : null;
  if (suffix === null) return res.status(400).json({ error: 'bad part' });
  const full = path.join(currentRoot, copy + suffix);
  if (!fs.existsSync(full)) return res.status(404).json({ error: 'the copy has no such part' });
  res.setHeader('Cache-Control', 'no-store');
  res.type(part === 'settings' ? 'application/json' : 'text/plain').sendFile(full);
});

app.post('/api/config/restore', (req, res) => {
  const { copy, base } = req.body || {};
  if (typeof base !== 'number') return res.status(400).json({ error: 'base required' });
  if (!/^\.hub\.(moveover|kept)\.\d{8}T\d{6}-[0-9a-f]{4}\.json$/.test(String(copy || ''))) return res.status(404).json({ error: 'no such copy' });
  const full = path.join(currentRoot, copy);
  if (!fs.existsSync(full)) return res.status(404).json({ error: 'no such copy' });
  const parsed = readJsonFile(full, {});
  const cur = loadConfig();
  parsed.rev = (cur.rev || 0) + 1;
  writeJsonAtomic(path.join(currentRoot, 'hub.json'), parsed, true);
  const tf = full + '.tags.json';
  if (fs.existsSync(tf)) fs.copyFileSync(tf, path.join(currentRoot, '.hub.tags.json'));
  else fs.rmSync(path.join(currentRoot, '.hub.tags.json'), { force: true });
  notifyFile('hub.json');
  res.json(loadConfig());
});

// ---- Documents, Reading, Hashing, Blocks, Search --------------------------------------
app.get('/api/docs', (_req, res) => {
  try {
    res.setHeader('Cache-Control', 'private, no-cache');
    res.json(listDocs());
  } catch (e) {
    res.status(500).json({ error: e.message });
  }
});

app.get('/api/doc', (req, res) => {
  const rel = String(req.query.path || '');
  const arch = splitArchivePath(rel);
  if (arch && arch.archive.toLowerCase().endsWith('.epub')) {
    const full = resolveInWorkspace(arch.archive);
    if (!full || !fs.existsSync(full)) return res.status(404).json({ error: 'no such file' });
    try {
      const zip = new AdmZip(full);
      const entry = zip.getEntry(arch.inner);
      if (!entry) return res.status(404).json({ error: 'no such file' });
      return res.type('text/plain; charset=utf-8').send(entry.getData().toString('utf8'));
    } catch {
      return res.status(500).json({ error: 'could not read book' });
    }
  }
  const full = resolveInWorkspace(rel);
  if (!full || !fs.existsSync(full)) return res.status(404).json({ error: 'no such file' });
  if (rel.toLowerCase().endsWith('.docx')) {
    try { return res.type('text/plain; charset=utf-8').send(docxToHtml(full)); } catch { return res.status(500).json({ error: 'could not read docx' }); }
  }
  try {
    res.type('text/plain; charset=utf-8').send(fs.readFileSync(full, 'utf8'));
  } catch {
    res.status(404).json({ error: 'no such file' });
  }
});

app.get('/api/sha256', (req, res) => {
  const rel = String(req.query.path || '');
  const full = resolveInWorkspace(rel);
  if (!full || !fs.existsSync(full)) return res.status(404).json({ error: 'no such file' });
  const st = fs.statSync(full);
  if (!st.isFile()) return res.status(404).json({ error: 'no such file' });
  const hash = crypto.createHash('sha256').update(fs.readFileSync(full)).digest('hex');
  res.json({ path: rel, size: st.size, sha256: hash });
});

app.get('/api/blocks', (req, res) => {
  const rel = String(req.query.path || '');
  const full = resolveInWorkspace(rel);
  if (!full || !fs.existsSync(full)) return res.status(404).json({ error: 'no such file' });
  try {
    const text = rel.toLowerCase().endsWith('.docx') ? docxToHtml(full) : fs.readFileSync(full, 'utf8');
    const paras = text.replace(/\r\n?/g, '\n').split(/\n{2,}/).filter((p) => /[a-z0-9]/i.test(p));
    const seen = new Map();
    const blocks = paras.map((p) => {
      const folded = p.toLowerCase().replace(/[^a-z0-9]/g, '');
      const hash = crypto.createHash('sha256').update(folded).digest('hex').slice(0, 16);
      const nth = seen.get(hash) || 0;
      seen.set(hash, nth + 1);
      return { hash, nth, len: folded.length };
    });
    res.json({ blocks });
  } catch {
    res.status(500).json({ error: 'could not read blocks' });
  }
});

app.get('/api/links', (req, res) => {
  const rel = String(req.query.path || '');
  const full = resolveInWorkspace(rel);
  if (!full || !fs.existsSync(full)) return res.status(404).json({ error: 'no such file' });
  res.json({ items: parseLinksFile(full), more: false });
});

app.get('/api/search', (req, res) => {
  const qRaw = String(req.query.q || '').trim();
  const any = req.query.any === '1';
  if (qRaw.length < 2 || qRaw.length > 200) return res.status(400).json({ error: 'query must be 2 to 200 characters' });
  const terms = [...new Set(qRaw.split(', ').map((t) => t.trim().toLowerCase()).filter((t) => t.length >= 2))].slice(0, 8);
  if (!terms.length) return res.status(400).json({ error: 'query too short' });

  const docs = listDocs();
  const exactHits = [];
  const kwHits = [];

  for (const d of docs) {
    if (exactHits.length >= 60) break;
    if (d.group && d.group.toLowerCase().endsWith('.epub')) continue;
    const ext = path.extname(d.path).toLowerCase();
    if (MEDIA_EXT.has(ext) || ext === '.epub') continue;
    const full = resolveInWorkspace(d.path);
    if (!full || !fs.existsSync(full)) continue;

    if (d.links) {
      const items = parseLinksFile(full);
      items.forEach((it, idx) => {
        const hay = `${it.title} ${it.page} ${it.thumb} ${(it.media || []).map((m) => m.url).join(' ')}`.toLowerCase();
        const ok = any ? terms.some((t) => hay.includes(t)) : terms.every((t) => hay.includes(t));
        if (ok && exactHits.length < 60) {
          exactHits.push({ path: d.path, item: idx, text: (it.title || it.page || '').slice(0, 160) });
        }
      });
      continue;
    }

    let text;
    try {
      text = ext === '.docx' ? docxToHtml(full) : fs.readFileSync(full, 'utf8').slice(0, 2 * 1024 * 1024);
    } catch { continue; }
    if (HTML_EXT.has(ext) || ext === '.docx') {
      text = text.replace(/<(script|style)\b[^>]*>[\s\S]*?<\/\1>/gi, ' ').replace(/<[^>]+>/g, ' ');
    }
    const low = text.toLowerCase();
    const isExact = any ? terms.some((t) => low.includes(t)) : terms.every((t) => low.includes(t));
    const kwCheck = (t) => t.split(/\s+/).filter((w) => w.length >= 2).every((w) => low.includes(w));
    const isKw = !isExact && (any ? terms.some(kwCheck) : terms.every(kwCheck));
    if (!isExact && !isKw) continue;

    const lines = text.split('\n');
    const bucket = isExact ? exactHits : kwHits;
    let perDoc = 0;
    for (let i = 0; i < lines.length && perDoc < 3 && bucket.length < 60; i++) {
      const lLow = lines[i].toLowerCase();
      const hitTerm = terms.find((t) => lLow.includes(t)) || terms.flatMap((t) => t.split(/\s+/)).find((w) => w.length >= 2 && lLow.includes(w));
      if (!hitTerm) continue;
      const pos = lLow.indexOf(hitTerm);
      const start = Math.max(0, pos - 60);
      const snippet = lines[i].slice(start, start + 180).trim();
      bucket.push({ path: d.path, line: i + 1, text: snippet });
      perDoc++;
    }
  }
  res.json([...exactHits, ...kwHits].slice(0, 60));
});

// ---- Notes & Highlights ---------------------------------------------------------------
app.get('/api/notes', (_req, res) => {
  try { res.json(loadNotes()); } catch (e) { res.status(500).json({ error: e.message }); }
});

app.post('/api/notes', (req, res) => {
  try {
    const b = req.body || {};
    if (!b.doc || (!b.text && !b.quote && !b.media)) {
      return res.status(400).json({ error: 'doc and one of text, quote, media required' });
    }
    const list = loadNotes();
    const id = crypto.randomBytes(6).toString('hex');
    const note = {
      id,
      doc: String(b.doc),
      heading: String(b.heading || ''),
      headingText: String(b.headingText || ''),
      quote: String(b.quote || ''),
      type: String(b.type || ''),
      text: String(b.text || ''),
      ts: new Date().toISOString(),
      status: b.text ? 'open' : 'highlight',
    };
    if (b.quote && typeof b.quoteMd === 'string' && b.quoteMd) note.quoteMd = b.quoteMd.slice(0, 60000);
    if (typeof b.term === 'string') { const ct = cleanNoteTerm(b.term); if (ct) note.term = ct; }
    if (typeof b.conceptId === 'string') { const cid = cleanConceptId(b.conceptId); if (cid) note.conceptId = cid; }
    if (typeof b.replyTo === 'string' && /^[A-Za-z0-9_-]{1,40}$/.test(b.replyTo)) note.replyTo = b.replyTo;
    if (b.via?.sheet && /^[A-Za-z0-9_-]{1,40}$/.test(b.via.sheet)) note.via = { sheet: b.via.sheet };
    if (b.anchor && typeof b.anchor === 'object') note.anchor = b.anchor;
    if (b.mg && typeof b.mg === 'object') note.mg = b.mg;
    if (b.media && typeof b.media === 'object') note.media = b.media;
    if (typeof b.at === 'string' && b.at) note.stamps = { text: b.at, type: b.at, place: b.at };

    list.push(note);
    saveNotes(list);
    res.json(note);
  } catch (e) {
    res.status(500).json({ error: e.message });
  }
});

app.put('/api/notes/:id', (req, res) => {
  try {
    const list = loadNotes();
    const n = list.find((x) => x.id === req.params.id);
    if (!n) return res.status(404).json({ error: 'no such note' });
    const b = req.body || {};
    const at = typeof b.at === 'string' ? b.at : '';
    const stamps = n.stamps || {};
    const can = (part) => !at || !stamps[part] || at > stamps[part];

    if (b.text !== undefined && can('text')) {
      n.text = String(b.text);
      if (n.text && n.status === 'highlight') n.status = 'open';
      if (at) stamps.text = at;
    }
    if (b.type !== undefined && can('type')) {
      n.type = String(b.type);
      if (at) stamps.type = at;
    }
    if (b.term !== undefined && can('term')) {
      const ct = cleanNoteTerm(b.term);
      if (ct) n.term = ct;
      else delete n.term;
      if (at) stamps.term = at;
    }
    if (b.conceptId !== undefined && can('concept')) {
      const cid = cleanConceptId(b.conceptId);
      if (cid) n.conceptId = cid;
      else delete n.conceptId;
      if (at) stamps.concept = at;
    }
    const touchesPlace = ['quote', 'quoteMd', 'heading', 'headingText', 'anchor', 'mg', 'media'].some((k) => b[k] !== undefined);
    if (touchesPlace && can('place')) {
      if (b.quote !== undefined) {
        n.quote = String(b.quote);
        if (b.anchor === undefined) delete n.anchor;
        if (b.mg === undefined) delete n.mg;
        if (b.quoteMd) n.quoteMd = String(b.quoteMd).slice(0, 60000);
        else delete n.quoteMd;
      } else if (b.quoteMd !== undefined) {
        if (b.quoteMd) n.quoteMd = String(b.quoteMd).slice(0, 60000);
        else delete n.quoteMd;
      }
      if (b.heading !== undefined) n.heading = String(b.heading);
      if (b.headingText !== undefined) n.headingText = String(b.headingText);
      if (b.anchor !== undefined) n.anchor = b.anchor;
      if (b.mg !== undefined) n.mg = b.mg;
      if (b.media !== undefined && b.media) n.media = b.media;
      if (at) stamps.place = at;
    }
    if (Object.keys(stamps).length) n.stamps = stamps;
    saveNotes(list);
    res.json(n);
  } catch (e) {
    res.status(500).json({ error: e.message });
  }
});

app.delete('/api/notes/:id', (req, res) => {
  try {
    const list = loadNotes();
    const idx = list.findIndex((x) => x.id === req.params.id);
    if (idx < 0) return res.status(404).json({ error: 'no such note' });
    list.splice(idx, 1);
    saveNotes(list);
    res.json({ ok: true });
  } catch (e) {
    res.status(500).json({ error: e.message });
  }
});

app.post('/api/notes/carry', (req, res) => {
  try {
    const { to, notes: items } = req.body || {};
    if (!to || !Array.isArray(items) || items.length > 500) return res.status(400).json({ error: 'to and notes required' });
    const list = loadNotes();
    const byId = new Map(list.map((n) => [n.id, n]));
    const idMap = new Map();
    const copies = [];
    for (const item of items) {
      const orig = byId.get(item.id);
      if (!orig) continue;
      const newId = crypto.randomBytes(6).toString('hex');
      idMap.set(orig.id, newId);
      const copy = {
        ...orig,
        id: newId,
        doc: to,
        quote: item.quote ?? orig.quote,
        heading: item.heading ?? orig.heading,
        headingText: item.headingText ?? orig.headingText,
        placed: item.placed || 'lost',
        from: { id: orig.id, doc: orig.doc, at: new Date().toISOString() },
      };
      delete copy.mg;
      if (item.anchor) copy.anchor = item.anchor;
      else delete copy.anchor;
      if (item.quoteFrom) copy.quoteFrom = item.quoteFrom;
      copies.push(copy);
    }
    for (const c of copies) {
      if (c.replyTo && idMap.has(c.replyTo)) c.replyTo = idMap.get(c.replyTo);
      list.push(c);
    }
    saveNotes(list);
    res.json(copies);
  } catch (e) {
    res.status(500).json({ error: e.message });
  }
});

app.post('/api/notes/move', (req, res) => {
  try {
    const { from, to, versions, places } = req.body || {};
    if (!from || !to) return res.status(400).json({ error: 'from and to required' });
    if (from === to) return res.status(400).json({ error: 'from and to are one file' });
    const list = loadNotes();
    const placeMap = new Map(Array.isArray(places) ? places.map((p) => [p.id, p]) : []);
    let moved = 0;
    for (const n of list) {
      if (n.doc === from || n.doc.startsWith(from + '/')) {
        const oldDoc = n.doc;
        n.doc = n.doc === from ? to : to + n.doc.slice(from.length);
        if (versions) {
          if (!n.from) n.from = { id: n.id, doc: oldDoc, at: new Date().toISOString() };
          const pl = placeMap.get(n.id);
          if (pl) {
            if (pl.quote !== undefined) n.quote = pl.quote;
            if (pl.anchor !== undefined) n.anchor = pl.anchor;
            if (pl.heading !== undefined) n.heading = pl.heading;
            if (pl.headingText !== undefined) n.headingText = pl.headingText;
            if (pl.placed !== undefined) n.placed = pl.placed;
            if (pl.quoteFrom !== undefined) n.quoteFrom = pl.quoteFrom;
          }
        }
        moved++;
      }
    }
    saveNotes(list);
    res.json({ moved });
  } catch (e) {
    res.status(500).json({ error: e.message });
  }
});

// ---- Front Page, Upload, Files, Removal, Restore --------------------------------------
app.put('/api/front', (req, res) => {
  const { markdown, folder } = req.body || {};
  if (typeof markdown !== 'string') return res.status(400).json({ error: 'markdown required' });
  let target = path.join(currentRoot, 'FRONTPAGE.md');
  let rel = 'FRONTPAGE.md';
  if (folder) {
    const dir = resolveInWorkspace(String(folder).replace(/\/+$/, ''));
    if (!dir || !fs.existsSync(dir) || !fs.statSync(dir).isDirectory()) return res.status(400).json({ error: 'no such folder' });
    target = path.join(dir, 'FRONTPAGE.md');
    rel = `${String(folder).replace(/\/+$/, '')}/FRONTPAGE.md`;
  }
  fs.writeFileSync(target, markdown, 'utf8');
  notifyFile(rel);
  res.json(loadConfig());
});

app.post('/api/upload', express.raw({ type: '*/*', limit: '200mb' }), (req, res) => {
  const rel = String(req.query.path || '');
  const replace = req.query.replace === '1';
  const wsName = req.query.workspace ? String(req.query.workspace).replace(/[^A-Za-z0-9_ .-]/g, '').replace(/^[. ]+|[. ]+$/g, '') : '';
  if (req.query.workspace && !wsName) return res.status(400).json({ error: 'bad workspace name' });

  const targetRoot = wsName ? path.join(WORKSPACES_DIR, wsName) : currentRoot;
  if (wsName) fs.mkdirSync(targetRoot, { recursive: true });

  if (!isSafeRel(rel) || rel === 'hub.json' || rel === 'notes' || rel.startsWith('notes/')) {
    return res.status(400).json({ error: 'bad path' });
  }
  const full = resolveInWorkspace(rel, targetRoot);
  if (!full) return res.status(400).json({ error: 'bad path' });

  const body = Buffer.isBuffer(req.body) ? req.body : Buffer.from(req.body || '');
  const sha256 = crypto.createHash('sha256').update(body).digest('hex');

  if (fs.existsSync(full)) {
    const st = fs.statSync(full);
    if (st.isDirectory() || !replace) return res.json({ skipped: true, sha256, root: targetRoot });
    if (st.size === body.length) {
      try {
        const curHash = crypto.createHash('sha256').update(fs.readFileSync(full)).digest('hex');
        if (curHash === sha256) return res.json({ unchanged: true, sha256, root: targetRoot });
      } catch { /* fall through and overwrite */ }
    }
  }
  fs.mkdirSync(path.dirname(full), { recursive: true });
  const tmp = full + '.' + crypto.randomBytes(4).toString('hex') + '.tmp';
  fs.writeFileSync(tmp, body);
  fs.renameSync(tmp, full);
  if (targetRoot === currentRoot) notifyFile(rel);
  res.json({ saved: true, ...(replace ? { replaced: true } : {}), sha256, root: targetRoot });
});

app.get('/api/files', (req, res) => {
  if (req.query.tops === '1') {
    try {
      const folders = fs.readdirSync(currentRoot, { withFileTypes: true })
        .filter((e) => e.isDirectory() && !e.name.startsWith('.') && e.name !== 'notes' && e.name !== 'node_modules')
        .map((e) => e.name)
        .sort(naturalCmp);
      return res.json({ folders });
    } catch {
      return res.json({ folders: [] });
    }
  }
  const rel = String(req.query.path || '').replace(/\/+$/, '');
  const full = rel ? resolveInWorkspace(rel) : currentRoot;
  if (!full || !fs.existsSync(full) || !fs.statSync(full).isDirectory()) {
    return res.status(404).json({ error: 'no such folder' });
  }
  const out = [];
  function walk(dir, prefix) {
    for (const ent of fs.readdirSync(dir, { withFileTypes: true })) {
      if (ent.name.startsWith('.') || ent.name === 'node_modules') continue;
      const p = prefix ? `${prefix}/${ent.name}` : ent.name;
      const f = path.join(dir, ent.name);
      const st = fs.statSync(f);
      if (st.isDirectory()) walk(f, p);
      else if (st.isFile()) {
        out.push({ path: p, size: st.size, changed: Math.floor(st.mtimeMs / 1000), added: Math.floor(st.birthtimeMs / 1000) });
      }
    }
  }
  walk(full, rel);
  res.json(out);
});

const removedMetaPath = (root = currentRoot) => path.join(root, '.removed', 'index.json');
function loadRemoved(root = currentRoot) { return readJsonFile(removedMetaPath(root), []); }
function saveRemoved(list, root = currentRoot) { writeJsonAtomic(removedMetaPath(root), list); }

app.delete('/api/file', (req, res) => {
  const rel = String(req.query.path || '');
  if (!isSafeRel(rel) || rel === 'hub.json' || rel.endsWith('FRONTPAGE.md') || rel.startsWith('notes/')) {
    return res.status(400).json({ error: 'no such file' });
  }
  const full = resolveInWorkspace(rel);
  if (!full || !fs.existsSync(full) || !fs.statSync(full).isFile()) return res.status(400).json({ error: 'no such file' });
  const undo = crypto.randomBytes(6).toString('hex');
  const destDir = path.join(currentRoot, '.removed', undo);
  fs.mkdirSync(destDir, { recursive: true });
  const size = fs.statSync(full).size;
  fs.renameSync(full, path.join(destDir, path.basename(full)));
  const list = loadRemoved();
  list.push({ undo, from: rel, at: Date.now(), size, locked: false, kind: 'file' });
  saveRemoved(list);
  notifyFile(rel);
  res.json({ removed: rel, undo });
});

app.delete('/api/folder', (req, res) => {
  const rel = String(req.query.path || '').replace(/\/+$/, '');
  if (!isSafeRel(rel) || rel === 'notes') return res.status(400).json({ error: 'no such folder' });
  if (holdsKeptByAnother(rel)) return res.status(409).json({ error: 'another program keeps files in this folder' });
  const full = resolveInWorkspace(rel);
  if (!full || !fs.existsSync(full) || !fs.statSync(full).isDirectory()) return res.status(400).json({ error: 'no such folder' });
  const undo = crypto.randomBytes(6).toString('hex');
  const dest = path.join(currentRoot, '.removed', undo);
  fs.mkdirSync(path.dirname(dest), { recursive: true });
  const size = dirSize(full);
  fs.renameSync(full, dest);
  const list = loadRemoved();
  list.push({ undo, from: rel, at: Date.now(), size, locked: false, kind: 'folder' });
  saveRemoved(list);
  notifyFile(rel);
  res.json({ removed: rel, undo });
});

app.get('/api/removed', (_req, res) => res.json(loadRemoved()));

app.post('/api/folder/restore', (req, res) => {
  const { undo } = req.body || {};
  const list = loadRemoved();
  const idx = list.findIndex((r) => r.undo === undo);
  if (idx < 0) return res.status(404).json({ error: 'nothing removed by that name' });
  const item = list[idx];
  const dest = resolveInWorkspace(item.from);
  if (!dest) return res.status(400).json({ error: 'bad path' });
  if (fs.existsSync(dest)) return res.status(409).json({ error: 'something by that name is there now' });
  const src = item.kind === 'file'
    ? path.join(currentRoot, '.removed', undo, path.basename(item.from))
    : path.join(currentRoot, '.removed', undo);
  if (!fs.existsSync(src)) return res.status(404).json({ error: 'nothing removed by that name' });
  fs.mkdirSync(path.dirname(dest), { recursive: true });
  fs.renameSync(src, dest);
  if (item.kind === 'file') fs.rmSync(path.join(currentRoot, '.removed', undo), { recursive: true, force: true });
  list.splice(idx, 1);
  saveRemoved(list);
  notifyFile(item.from);
  res.json({ restored: item.from });
});

app.delete('/api/removed', (req, res) => {
  const undo = String(req.query.undo || '');
  const list = loadRemoved();
  const idx = list.findIndex((r) => r.undo === undo);
  if (idx < 0) return res.status(404).json({ error: 'nothing removed by that name' });
  fs.rmSync(path.join(currentRoot, '.removed', undo), { recursive: true, force: true });
  list.splice(idx, 1);
  saveRemoved(list);
  res.json({ undo, letGo: true });
});

// ---- Meta, Affirmations, Hubs, Devices, Workspaces, Served, Index ---------------------
app.get('/api/meta', (req, res) => {
  const since = req.query.since !== undefined ? Number(req.query.since) : 0;
  if (Number.isNaN(since) || since < 0) return res.status(400).json({ error: 'bad since' });
  const { byPath, maxRev } = readMetaStore();
  const items = [...byPath.values()].filter((e) => (e.rev || 0) > since).sort((a, b) => (a.rev || 0) - (b.rev || 0));
  res.json({ rev: maxRev, items, held: 0 });
});

app.put('/api/meta', (req, res) => {
  const items = req.body?.items;
  if (!Array.isArray(items)) return res.status(400).json({ error: 'items required' });
  if (items.length > 500) return res.status(413).json({ error: 'too many items' });
  const { byPath, maxRev } = readMetaStore();
  let rev = maxRev;
  const written = [];
  const out = [];
  for (const it of items) {
    if (!it?.path || !isSafeRel(it.path) || isKeptByAnother(it.path)) continue;
    const full = resolveInWorkspace(it.path);
    if (!full || !fs.existsSync(full) || !fs.statSync(full).isFile()) continue;
    const st = fs.statSync(full);
    const cur = byPath.get(it.path) || { path: it.path, mine: {}, at: {} };
    let changed = false;
    if (it.read && typeof it.read === 'object') {
      cur.read = it.read;
      cur.size = st.size;
      cur.changed = Math.floor(st.mtimeMs);
      changed = true;
    }
    if (it.fields && typeof it.fields === 'object' && it.at) {
      cur.mine = cur.mine || {};
      cur.at = cur.at || {};
      for (const [k, v] of Object.entries(it.fields)) {
        if (!cur.at[k] || String(it.at) > String(cur.at[k])) {
          cur.mine[k] = v;
          cur.at[k] = String(it.at);
          changed = true;
        }
      }
    }
    if (changed) {
      cur.rev = ++rev;
      byPath.set(it.path, cur);
      written.push(cur);
    }
    out.push(cur);
  }
  if (written.length) appendMetaEntries(written);
  res.json({ rev, items: out });
});

app.get('/api/affirmations', (_req, res) => res.json(loadAffirmations()));
app.post('/api/affirmations', (req, res) => {
  if (!req.body || typeof req.body !== 'object') return res.status(400).json({ error: 'json object required' });
  const merged = mergeAffirmations(loadAffirmations(), req.body);
  writeJsonAtomic(path.join(STATE_DIR, 'affirmations.json'), merged);
  broadcastEvent('affirmations', {});
  res.json(merged);
});

app.get('/api/hubs', (_req, res) => res.json(readJsonFile(path.join(STATE_DIR, 'hubs.json'), [])));
app.put('/api/hubs', (req, res) => {
  const list = Array.isArray(req.body?.hubs) ? req.body.hubs.slice(0, 12) : [];
  writeJsonAtomic(path.join(STATE_DIR, 'hubs.json'), list);
  res.json(list);
});

app.get('/api/devices', (_req, res) => res.json([{ id: 'local', name: 'This computer', created: Date.now(), seen: Date.now(), current: true, reader: 7 }]));
app.delete('/api/devices/:id', (_req, res) => res.status(404).json({ error: 'no such device' }));
app.post('/api/pair/code', (_req, res) => res.json({ code: 'LOCAL-ONLY', minutes: 10 }));
app.post('/api/pair', (_req, res) => res.json({ device: { id: 'local', name: 'This computer' } }));

function listWorkspaces() {
  const list = [{ name: 'home', root: HOME_ROOT, home: true, current: currentRoot === HOME_ROOT, workspace: workspaceIdOf(HOME_ROOT) }];
  if (fs.existsSync(WORKSPACES_DIR)) {
    for (const ent of fs.readdirSync(WORKSPACES_DIR, { withFileTypes: true }).sort((a, b) => naturalCmp(a.name, b.name))) {
      if (!ent.isDirectory() || ent.name.startsWith('.')) continue;
      const r = path.join(WORKSPACES_DIR, ent.name);
      list.push({ name: ent.name, root: r, home: false, current: currentRoot === r, workspace: workspaceIdOf(r) });
    }
  }
  return list;
}

app.get('/api/workspaces', (_req, res) => res.json(listWorkspaces()));
app.post('/api/workspace', (req, res) => {
  const want = req.body?.root;
  const found = listWorkspaces().find((w) => w.root === want);
  if (!found) return res.status(404).json({ error: 'no such workspace' });
  currentRoot = found.root;
  ensureWorkspace(currentRoot);
  broadcastEvent(null, { workspace: found.workspace });
  res.json(listWorkspaces());
});

app.get('/api/served', (_req, res) => res.json({ folders: loadServedList().map((f) => ({ name: f.name, path: f.path, found: fs.existsSync(f.path) })), home: os.homedir() }));
app.post('/api/served', (_req, res) => res.status(400).json({ error: 'external folder linking is disabled in cloud preview' }));
app.delete('/api/served', (_req, res) => res.status(404).json({ error: 'not found' }));

let indexPaused = false;
app.get('/api/index', (_req, res) => {
  const count = listDocs().length;
  res.json({ files: count, known: count, hashed: 0, busy: false, whole: true, paused: indexPaused });
});
app.post('/api/index', (req, res) => {
  if (typeof req.body?.pause !== 'boolean') return res.status(400).json({ error: 'pause wanted: true or false' });
  indexPaused = req.body.pause;
  const count = listDocs().length;
  res.json({ files: count, known: count, hashed: 0, busy: false, whole: true, paused: indexPaused });
});

app.get('/api/same', (_req, res) => res.json({ sets: [] }));
app.get('/api/have', (_req, res) => res.json({}));
app.get('/api/origin', (req, res) => {
  const rel = String(req.query.path || '');
  const full = resolveInWorkspace(rel);
  if (!full || !fs.existsSync(full) || !fs.statSync(full).isFile()) return res.status(404).json({ error: 'no such file' });
  const sha256 = crypto.createHash('sha256').update(fs.readFileSync(full)).digest('hex');
  res.json({ path: rel, sha256 });
});

app.post('/api/unlock', (req, res) => res.json({ unlocked: req.body?.target || '' }));
app.post('/api/lock', (_req, res) => res.json({ ok: true }));
app.post('/api/reveal', (_req, res) => res.status(500).json({ error: 'the file manager could not be opened on this computer' }));

// ---- Start Server ---------------------------------------------------------------------
app.listen(PORT, HOST, () => {
  console.log(`Art-servr Hub listening on http://${HOST}:${PORT} (workspace: ${currentRoot})`);
});
