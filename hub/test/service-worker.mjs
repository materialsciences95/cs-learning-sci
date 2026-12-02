// Run with node test/service-worker.mjs. No server or live browser storage.
import { readFile } from 'node:fs/promises';
import vm from 'node:vm';
import assert from 'node:assert/strict';

const events = {}, messages = [], held = new Map();
const reader = { id: 'reader', postMessage: (m) => messages.push(m) };
let active = 0, peak = 0, calls = 0, body = 'same bytes', tag = 'new-gzip-tag', status = 200;
let policy = null;
const cache = {
  match: async (key) => held.get(key)?.clone(),
  put: async (key, response) => { held.set(key, response); },
};
const context = vm.createContext({
  Response, URL, Uint8Array, AbortController, setTimeout, clearTimeout,
  location: { origin: 'https://hub.test' },
  caches: { open: async () => cache },
  self: {
    addEventListener: (name, fn) => { events[name] = fn; },
    clients: { matchAll: async () => [reader] },
    skipWaiting: async () => {},
  },
  fetch: async (request) => {
    calls++; peak = Math.max(peak, ++active);
    await new Promise((resolve) => setTimeout(resolve, 2));
    active--;
    // The engine's manifest names its version (the install reads it); Devbox's names none here, so none of its files are asked for.
    const path = new URL(String(request?.url || request), 'https://hub.test').pathname;
    const text = path === '/vendor/marginalia/manifest.json' ? '{"version":"9.9.9"}' : path === '/vendor/devbox/manifest.json' ? '{}' : body;
    return new Response(text, { status, headers: { etag: tag, ...(policy ? { 'content-security-policy': policy } : {}) } });
  },
});
vm.runInContext(await readFile(new URL('../sw.js', import.meta.url), 'utf8'), context);
context.cache = cache;
context.heldResponse = new Response(body, { headers: { etag: 'old-plain-tag' } });
await vm.runInContext("refresh(cache, '/app.js', heldResponse)", context);
assert.equal(messages.length, 0, 'representation-only tag change must stay quiet');
policy = "connect-src 'self' https://other-hub.test";
await vm.runInContext("refresh(cache, '/app.js', heldResponse)", context);
assert.equal(messages.length, 1, 'policy change must still announce an update');
policy = null; messages.length = 0;
body = 'changed script';
await vm.runInContext("refresh(cache, '/app.js', heldResponse)", context);
assert.equal(messages.length, 1, 'changed bytes must announce an update');
assert.equal(messages[0].path, '/app.js');
const ready = { data: { type: 'reader-ready' }, source: reader };
events.message(ready);
assert.equal(messages[1]?.type, 'page-updated', 'a reader that starts listening after the refresh hears about it');
events.message(ready);
assert.equal(messages.length, 2, 'the pending notice is consumed once');
calls = 0;
await vm.runInContext("Promise.all([refresh(cache, '/a', null), refresh(cache, '/b', null), refresh(cache, '/a', null)])", context);
assert.equal(peak, 1, 'background transfers must be serialized');
assert.equal(calls, 2, 'concurrent requests for one asset share a refresh');
calls = 0;
let installing;
events.install({ waitUntil: (promise) => { installing = promise; } });
await installing;
// Every file of the list, the engine's manifest and its modules needed at the start, Devbox's manifest: counted from
// sw.js itself, so a module added to the list does not fail this (the 11 written here was from before the list grew, and
// the manifest was answered with the same bytes as everything else: the check failed on main from then until 28 November 2026).
const due = vm.runInContext('SHELL.length + 1 + AT_START.length + 1', context);
assert.equal(calls, due, 'install fetches the shell, the engine\'s manifest and its modules for the start; the rest of the engine stays lazy');
assert.ok([...held.keys()].some((k) => String(k.url || k).includes('/vendor/marginalia/9.9.9/anchor.js')), 'the engine is kept under its version');
status = 503;
events.install({ waitUntil: (promise) => { installing = promise; } });
await assert.rejects(installing, /Shell file unavailable/);
console.log('Service worker: 10 checks passed');
