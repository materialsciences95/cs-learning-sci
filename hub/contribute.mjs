// Offers a former hub's files to the active hub. Never starts another public
// hub, writes source documents, or follows links outside registered folders.
import { createHash } from 'node:crypto';
import { existsSync, readFileSync, realpathSync, mkdirSync, writeFileSync, chmodSync } from 'node:fs';
import { open } from 'node:fs/promises';
import { resolve, join, relative, isAbsolute } from 'node:path';
import { request as httpRequest } from 'node:http';
import { request as httpsRequest } from 'node:https';
import { createInterface } from 'node:readline/promises';
import { pathToFileURL } from 'node:url';
import { places } from './handoff.mjs';

const readJson = (path, fallback) => { try { return JSON.parse(readFileSync(path, 'utf8')); } catch { return fallback; } };
const within = (path, root) => { const r = relative(root, path); return r === '' || (!r.startsWith('..') && !isAbsolute(r)); };
export function sourceFile(folder, path, state) {
  const parts = path.split('/');
  if (!parts.length || parts.some((p) => !p || p.startsWith('.') || p.includes('\\') || p.includes(':') || p.toLowerCase() === 'node_modules') || parts[0].toLowerCase() === 'notes' || path === 'hub.json') return null;
  const root = realpathSync(folder);
  let file;
  try { file = realpathSync(join(root, ...parts)); } catch { return null; }
  if (within(file, root)) return file;
  const folders = readJson(join(state, 'served.json'), {}).folders || [];
  for (const f of folders) {
    try { if (realpathSync(f.workspace) === root && within(file, realpathSync(f.path))) return file; } catch { /* unavailable registration */ }
  }
  return null;
}
export async function contribute({ folder, hub, state = places().state, once = false, pair = false, onResult = console.log }) {
  const root = realpathSync(folder), url = new URL(hub);
  if (url.username || url.password || url.pathname !== '/' || url.search || url.hash ||
      !(url.protocol === 'https:' || (url.protocol === 'http:' && ['127.0.0.1', 'localhost', '[::1]'].includes(url.hostname)))) throw new Error('Use an HTTPS hub origin (HTTP is allowed only for localhost).');
  const ca = existsSync(join(state, 'ca.pem')) ? readFileSync(join(state, 'ca.pem')) : undefined;
  const credentials = join(state, 'contributors', createHash('sha256').update(url.origin).digest('hex') + '.json');
  let cookie = readJson(credentials, {}).cookie || '';
  const call = (path, { method = 'GET', body, headers = {} } = {}) => new Promise((ok, no) => {
    const req = (url.protocol === 'https:' ? httpsRequest : httpRequest)(new URL(path, url), {
      method, ca, headers: { ...(cookie ? { Cookie: cookie } : {}), ...headers, ...(body ? { 'Content-Length': body.length } : {}) },
      timeout: 60000,
    }, (res) => {
      const chunks = []; let length = 0;
      res.on('data', (c) => { length += c.length; if (length > 34 * 1024 * 1024) res.destroy(new Error('hub response too large')); else chunks.push(c); });
      res.on('error', no);
      res.on('end', () => ok({ status: res.statusCode, headers: res.headers, json: () => JSON.parse(Buffer.concat(chunks).toString()) }));
    });
    req.on('error', no); req.on('timeout', () => req.destroy(new Error('hub request timed out')));
    req.end(body);
  });
  if (pair) {
    const prompt = createInterface({ input: process.stdin, output: process.stdout });
    let code;
    try { code = await prompt.question('Pairing code from the active hub: '); } finally { prompt.close(); }
    const r = await call('/api/pair', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: Buffer.from(JSON.stringify({ code, name: 'Desktop file source' })) });
    if (r.status !== 200) throw new Error(r.json().error || 'Pairing failed');
    cookie = (r.headers['set-cookie'] || [])[0]?.split(';')[0] || '';
    if (!cookie) throw new Error('The hub supplied no pairing credential');
    mkdirSync(resolve(credentials, '..'), { recursive: true, mode: 0o700 });
    writeFileSync(credentials, JSON.stringify({ cookie }), { mode: 0o600 }); chmodSync(credentials, 0o600);
  }
  let stopped = false;
  const stop = () => { stopped = true; };
  process.once('SIGINT', stop); process.once('SIGTERM', stop);
  try {
    do {
      try {
        const r = await call('/api/content');
        if (r.status === 401) throw new Error('Pair this file source first: rerun with --pair (Settings → devices… on the active hub).');
        if (r.status !== 200) throw new Error('The active hub does not support file recovery (' + r.status + ').');
        const catalogue = r.json();
        const identity = readJson(join(root, '.hub-workspace.json'), {}).root || root.replaceAll('\\', '/');
        if (catalogue.root !== identity) throw new Error('This folder belongs to a different workspace; choose that workspace’s original data folder.');
        let sent = 0, conflicts = 0;
        for (const entry of catalogue.files) {
          if (stopped) break;
          if (entry.conflict) { conflicts++; continue; }
          const file = sourceFile(root, entry.path, state);
          if (!file) continue;
          const fh = await open(file, 'r');
          try {
            if ((await fh.stat()).size !== entry.size) continue;
            const hash = createHash('sha256'), buffer = Buffer.alloc(catalogue.chunkSize);
            let position = 0;
            for (;;) { const { bytesRead } = await fh.read(buffer, 0, buffer.length, position); if (!bytesRead) break; hash.update(buffer.subarray(0, bytesRead)); position += bytesRead; }
            if (hash.digest('hex') !== entry.sha256) continue;
            let offset = 0, attempts = 0;
            while (!stopped && attempts++ < Math.ceil(entry.size / buffer.length) + 8) {
              const { bytesRead } = await fh.read(buffer, 0, Math.min(buffer.length, entry.size - offset), offset);
              const response = await call('/api/content?path=' + encodeURIComponent(entry.path) + '&sha256=' + entry.sha256 + '&offset=' + offset,
                { method: 'POST', body: buffer.subarray(0, bytesRead) });
              const result = response.json();
              if (response.status === 200 && result.saved) { sent++; break; }
              if ((response.status !== 200 && response.status !== 409) || !Number.isSafeInteger(result.offset) || result.offset < 0 || result.offset > entry.size) throw new Error(result.error || 'File recovery refused');
              offset = result.offset;
            }
          } finally { await fh.close(); }
        }
        onResult({ sent, missing: catalogue.files.length - sent, conflicts });
      } catch (error) { if (once) throw error; onResult({ error: error.message }); }
      if (!once && !stopped) await new Promise((r) => { let timer; const done = () => { clearTimeout(timer); process.removeListener('SIGINT', done); process.removeListener('SIGTERM', done); r(); }; timer = setTimeout(done, 15000); process.once('SIGINT', done); process.once('SIGTERM', done); });
    } while (!once && !stopped);
  } finally { process.removeListener('SIGINT', stop); process.removeListener('SIGTERM', stop); }
}
if (process.argv[1] && import.meta.url === pathToFileURL(resolve(process.argv[1])).href) {
  const args = process.argv.slice(2), value = (flag) => { const i = args.indexOf(flag); return i < 0 ? null : args[i + 1]; };
  if (!value('--folder') || !value('--hub')) { console.error('Usage: npm run contribute -- --folder <old-hub/data> --hub https://learner-servr.local:4321 [--pair] [--once] [--state <old-hub-state>]'); process.exitCode = 1; }
  else contribute({ folder: resolve(value('--folder')), hub: value('--hub'), state: value('--state') || places().state, pair: args.includes('--pair'), once: args.includes('--once') }).catch((e) => { console.error(e.message); process.exitCode = 1; });
}
