// What `npm run suite:computer` (../suite.mjs) makes and refuses, on disposable folders. Never reads or changes the
// real hub state. The hub's folder is made here with openssl in the shape secure.hpp gives it (an authority whose
// key is thrown away, an issuer limited to the hub's name by critical name constraints, addresses excluded), and
// also by the hub itself when one is built (HUBD=<path>, else ../../server-cpp/build/hubd-own or ../../server-cpp/hubd).
//
//   node test/suite.mjs        npm run test:suite
import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import { createHash, X509Certificate } from 'node:crypto';
import { chmodSync, cpSync, existsSync, mkdirSync, mkdtempSync, readFileSync, readdirSync, rmSync, statSync, writeFileSync } from 'node:fs';
import https from 'node:https';
import { tmpdir } from 'node:os';
import { dirname, join, resolve } from 'node:path';
import tls from 'node:tls';
import { fileURLToPath } from 'node:url';
import { HUB_NAME, checkFolder, computerName, issueComputer } from '../suite.mjs';

const here = dirname(fileURLToPath(import.meta.url)), top = resolve(here, '..', '..');
const openssl = process.env.OPENSSL || 'openssl';
const work = mkdtempSync(join(tmpdir(), 'suite-test-'));
let checks = 0;
const ok = (what) => { checks++; console.log('ok   ' + what); };
const run = (program, args, good = true) => {
  const r = spawnSync(program, args, { encoding: 'utf8', timeout: 20000 });
  if (r.error) throw r.error;
  if (good && r.status !== 0) throw new Error(`${program} ${args.join(' ')}\n${r.stderr || r.stdout}`);
  return r;
};
const leftovers = () => readdirSync(tmpdir()).filter((f) => f.startsWith('hub-suite-')).length;
// Every file of a folder, by name and content (a folder inside it by name only: a hub's state has none of its own making).
const digest = (dir) => createHash('sha256').update(readdirSync(dir).sort().map((f) => f + '\0' + (statSync(join(dir, f)).isFile() ? readFileSync(join(dir, f), 'latin1') : '')).join('\0')).digest('hex');
// Refused for the reason given, and with nothing written: a folder that was there is as it was, one that was not is not made.
const refuses = (options, why, what) => {
  const was = options.out && existsSync(options.out) ? digest(options.out) : null;
  assert.throws(() => issueComputer(options), why, what);
  if (was) assert.equal(digest(options.out), was, what + ': the folder is as it was');
  else if (options.out) assert(!existsSync(options.out), what + ': no folder made');
  ok('refused: ' + what);
};

// A hub's state folder as secure.hpp makes it, for an authority that may vouch for `zone` and what is under it; or,
// `wide`, as one made before 19 October 2026 is: every name under .local, localhost and private addresses, its
// server certificate carrying an address too, and no "#addresses: none" in issuer.zones.
function fakeState(dir, zone = HUB_NAME, said = zone, wide = false) {
  mkdirSync(dir, { recursive: true });
  const at = (f) => join(dir, f);
  const limits = wide
    ? 'nameConstraints=critical,permitted;DNS:local,permitted;DNS:localhost,permitted;IP:127.0.0.0/255.0.0.0,permitted;IP:192.168.0.0/255.255.0.0\n'
    : `nameConstraints=critical,permitted;DNS:${zone},excluded;IP:0.0.0.0/0.0.0.0,excluded;IP:0:0:0:0:0:0:0:0/0:0:0:0:0:0:0:0\n`;
  const signs = (pathlen) => `basicConstraints=critical,CA:TRUE,pathlen:${pathlen}\nkeyUsage=critical,keyCertSign,cRLSign\nextendedKeyUsage=serverAuth\nsubjectKeyIdentifier=hash\n` + limits;
  const request = (cn) => `[req]\ndistinguished_name=dn\nprompt=no\n[dn]\nCN=${cn}\nO=Hub\n`;
  const key = (f) => run(openssl, ['ecparam', '-name', 'prime256v1', '-genkey', '-noout', '-out', at(f)]);
  key('ca-key.pem'); key('issuer-key.pem'); key('key.pem');
  writeFileSync(at('ca.cnf'), request('Hub authority (this hub only)') + '[v3]\n' + signs(1));
  run(openssl, ['req', '-x509', '-new', '-key', at('ca-key.pem'), '-config', at('ca.cnf'), '-extensions', 'v3', '-days', '3650', '-out', at('ca.pem')]);
  writeFileSync(at('issuer.cnf'), request('Hub issuer'));
  writeFileSync(at('issuer.ext'), signs(0) + 'authorityKeyIdentifier=keyid\n');
  run(openssl, ['req', '-new', '-key', at('issuer-key.pem'), '-config', at('issuer.cnf'), '-out', at('issuer.csr')]);
  run(openssl, ['x509', '-req', '-in', at('issuer.csr'), '-CA', at('ca.pem'), '-CAkey', at('ca-key.pem'), '-set_serial', '2', '-days', '3649', '-extfile', at('issuer.ext'), '-out', at('issuer.pem')]);
  writeFileSync(at('leaf.cnf'), request('Hub'));
  const names = wide ? [HUB_NAME, 'localhost', '192.168.1.152'] : [zone];
  writeFileSync(at('leaf.ext'), `basicConstraints=critical,CA:FALSE\nkeyUsage=critical,digitalSignature\nextendedKeyUsage=serverAuth\nsubjectAltName=${names.map((n) => (/^[0-9.]+$/.test(n) ? 'IP:' : 'DNS:') + n).join(',')}\n`);
  run(openssl, ['req', '-new', '-key', at('key.pem'), '-config', at('leaf.cnf'), '-out', at('leaf.csr')]);
  run(openssl, ['x509', '-req', '-in', at('leaf.csr'), '-CA', at('issuer.pem'), '-CAkey', at('issuer-key.pem'), '-set_serial', '3', '-days', '820', '-extfile', at('leaf.ext'), '-out', at('leaf.pem')]);
  writeFileSync(at('cert.pem'), readFileSync(at('leaf.pem'), 'utf8') + readFileSync(at('issuer.pem'), 'utf8'));
  writeFileSync(at('cert.names'), names.join('\n') + '\n');
  writeFileSync(at('issuer.zones'), wide ? 'local\nlocalhost\n' : `#addresses: none\n${said}\n`);
  // The authority's key is used once and never written down; the rest was scaffolding.
  for (const f of ['ca-key.pem', 'ca.cnf', 'issuer.cnf', 'issuer.ext', 'issuer.csr', 'leaf.cnf', 'leaf.ext', 'leaf.csr', 'leaf.pem']) rmSync(at(f));
  return dir;
}

// A TLS server with the files of `dir`, and a phone that trusts `ca` only and looks for `servername`.
async function handshake(dir, ca, servername) {
  const server = https.createServer({ cert: readFileSync(join(dir, 'cert.pem')), key: readFileSync(join(dir, 'key.pem')) }, (_, res) => res.end('ok'));
  await new Promise((done) => server.listen(0, '127.0.0.1', done));
  try {
    return await new Promise((done) => {
      const socket = tls.connect({ host: '127.0.0.1', port: server.address().port, ca, servername }, () => { done('trusted'); socket.destroy(); });
      socket.on('error', (e) => done(e.code || e.message));
    });
  } finally { server.close(); }
}

// Everything a computer's folder has to be, against the hub's folder `state` it came from.
async function sound(state, label, how) {
  const out = join(work, `${how}-${label}`), before = digest(state), name = `${label}.${HUB_NAME}`;
  const made = issueComputer({ label, out, state });
  assert.equal(made.name, name);
  // On a Mac this is Apple's own trust evaluation, the one an iPhone uses, asked for real: nothing is installed.
  assert.equal(made.apple, process.platform === 'darwin' ? `accepted at ${name}, refused at ${HUB_NAME}` : 'not asked: this is not a Mac');
  if (process.platform === 'darwin') ok(`${how}: Apple's trust evaluation accepts it at its own name, and not at the hub's`);
  assert.deepEqual(readdirSync(out).sort(), ['ca.pem', 'cert.names', 'cert.pem', 'key.pem']);
  assert.equal(readFileSync(join(out, 'cert.names'), 'utf8'), name + '\n');
  assert.equal(readFileSync(join(out, 'ca.pem'), 'utf8'), readFileSync(join(state, 'ca.pem'), 'utf8'));
  assert.equal(readFileSync(join(out, 'cert.pem'), 'utf8').split('-----BEGIN CERTIFICATE-----').length - 1, 2, 'the certificate, then the issuer');
  assert.match(readFileSync(join(out, 'key.pem'), 'utf8'), /^-----BEGIN EC PRIVATE KEY-----/);
  assert.notEqual(readFileSync(join(out, 'key.pem'), 'utf8'), readFileSync(join(state, 'key.pem'), 'utf8'), "not the hub's own key");
  if (process.platform !== 'win32') {
    assert.equal(statSync(join(out, 'key.pem')).mode & 0o777, 0o600);
    assert.equal(statSync(out).mode & 0o777, 0o700);
  }
  assert.equal(digest(state), before, "the hub's own folder is not changed");
  ok(`${how}: a folder of four files for ${name}; the hub's folder untouched`);

  const leaf = join(out, 'leaf-only.pem');
  writeFileSync(leaf, new X509Certificate(readFileSync(join(out, 'cert.pem'))).toString());
  const verify = (host) => run(openssl, ['verify', '-CAfile', join(state, 'ca.pem'), '-untrusted', join(state, 'issuer.pem'), '-purpose', 'sslserver', '-verify_hostname', host, leaf], false).status === 0;
  assert(verify(name), 'OpenSSL: refused at its own name');
  assert(!verify(HUB_NAME), "OpenSSL: accepted at the hub's name");
  assert(!verify('other.' + HUB_NAME), "OpenSSL: accepted at another computer's name");
  rmSync(leaf);
  ok(`${how}: OpenSSL accepts it at its own name, not at the hub's or another computer's`);

  const ca = readFileSync(join(state, 'ca.pem'));
  assert.equal(await handshake(out, ca, name), 'trusted');
  assert.equal(await handshake(out, ca, HUB_NAME), 'ERR_TLS_CERT_ALTNAME_INVALID');
  assert.equal(await handshake(out, ca, 'other.' + HUB_NAME), 'ERR_TLS_CERT_ALTNAME_INVALID');
  // The hub's own certificate goes on answering to the hub's name, and not to the computer's.
  assert.equal(await handshake(state, ca, HUB_NAME), 'trusted');
  assert.equal(await handshake(state, ca, name), 'ERR_TLS_CERT_ALTNAME_INVALID');
  ok(`${how}: a phone trusting the hub's authority connects to it by its name only; the hub still answers to its own`);
  return out;
}

try {
  const tmpBefore = leftovers();
  const state = fakeState(join(work, 'state')), stateBefore = digest(state);
  const out = await sound(state, 'thinkpad', 'made here');

  // A phone that trusts another authority is not taken in.
  const stranger = fakeState(join(work, 'stranger'));
  assert.notEqual(await handshake(out, readFileSync(join(stranger, 'ca.pem')), `thinkpad.${HUB_NAME}`), 'trusted');
  ok('a phone that trusts another authority refuses it');

  // The authority that may be on the Mac still: made on 3 October 2026, wider, and good for a computer's name too.
  const wide = fakeState(join(work, 'wide'), 'local', 'local', true);
  await sound(wide, 'thinkpad', 'under an authority made before 19 October');

  // Two computers: two keys, two certificates, each for itself.
  const second = issueComputer({ label: 'office-pc', out: join(work, 'office-pc'), state });
  assert.notEqual(readFileSync(join(second.out, 'key.pem'), 'utf8'), readFileSync(join(out, 'key.pem'), 'utf8'));
  assert.notEqual(new X509Certificate(readFileSync(join(second.out, 'cert.pem'))).serialNumber, new X509Certificate(readFileSync(join(out, 'cert.pem'))).serialNumber);
  assert.equal(await handshake(second.out, readFileSync(join(state, 'ca.pem')), `thinkpad.${HUB_NAME}`), 'ERR_TLS_CERT_ALTNAME_INVALID');
  ok('a second computer has its own key and certificate, and cannot answer for the first');

  for (const label of ['', 'A', 'Thinkpad', 'a.b', '-a', 'a-', 'a_b', 'a b', 'x'.repeat(64), `x.${HUB_NAME}`, '../x', undefined])
    assert.throws(() => computerName(label), /cannot be a computer's label/, String(label));
  assert.equal(computerName('a'), `a.${HUB_NAME}`);
  assert.equal(computerName('x'.repeat(63)), `${'x'.repeat(63)}.${HUB_NAME}`);
  ok('labels: one host-name label, nothing else');

  refuses({ label: 'thinkpad', out, state }, /not empty/, 'a folder with files in it (nothing is written over)');
  refuses({ label: 'thinkpad', out: join(state, 'computers'), state }, /not inside the hub's own folder/, "a folder inside the hub's own");
  refuses({ label: 'thinkpad', out: state, state }, /not inside the hub's own folder/, "the hub's own folder");
  refuses({ label: 'thinkpad', out: join(work, 'r1'), state: join(work, 'nothing-here') }, /no hub authority/, 'a computer with no hub');
  refuses({ label: 'thinkpad', out: join(work, 'r2'), state: out }, /another hub issued for this computer \(thinkpad\.learner-servr\.local\)/, 'a computer that only holds a certificate issued to it');
  refuses({ label: 'thinkpad', out: join(work, 'r3'), state, program: 'no-such-openssl-here' }, /could not run/, 'no openssl to sign with');
  refuses({ label: 'thinkpad', state }, /say where to write/, 'no folder named');
  // An authority for another name: by what its folder says, and, should the folder say otherwise, by the chain itself.
  refuses({ label: 'thinkpad', out: join(work, 'r4'), state: fakeState(join(work, 'elsewhere'), 'elsewhere.local') }, /may vouch for elsewhere\.local only/, 'an authority for another name');
  refuses({ label: 'thinkpad', out: join(work, 'r5'), state: fakeState(join(work, 'lying'), 'elsewhere.local', HUB_NAME) }, /verify failed/, 'a name outside the limits the authority really has');
  assert.equal(digest(state), stateBefore, "the hub's folder is as it was, after every refusal too");
  assert.equal(leftovers(), tmpBefore, 'no working folder (with a key in it) left behind');
  ok('no working folder left behind, after success or refusal');

  // Apple's evaluation, as issueComputer asks it on a Mac, played here by programs that answer as it might: one that
  // accepts a certificate at a name it carries, one that will not have a name under the hub's, one that is broken,
  // one that accepts anything.
  if (process.platform !== 'win32') {
    const plays = (file, body) => { const p = join(work, file); writeFileSync(p, '#!/bin/sh\n# verify-cert -q -L -c CERT -c ISSUER -r CA -p ssl -n HOST\n' + body + '\n', { mode: 0o755 }); return p; };
    const carries = openssl + ' x509 -in "$5" -noout -checkhost "${13}" | grep -q "does match"';
    const mac = { label: 'thinkpad', state, platform: 'darwin' };
    assert.equal(issueComputer({ ...mac, out: join(work, 'a1'), security: plays('security-as-it-should', carries) }).apple, `accepted at thinkpad.${HUB_NAME}, refused at ${HUB_NAME}`);
    ok("on a Mac: Apple's evaluation is asked, about the hub's own certificate first, and its answer kept");
    refuses({ ...mac, out: join(work, 'a2'), security: plays('security-no-names-under', `[ "\${13}" = "${HUB_NAME}" ] && ` + carries) },
      /Apple's trust evaluation, the one an iPhone uses, refuses the certificate made for thinkpad\.learner-servr\.local .* though it accepts the hub's own/, "on a Mac, a certificate Apple's evaluation would not have");
    const broken = plays('security-broken', 'echo "security: no such option" >&2; exit 2');
    refuses({ ...mac, out: join(work, 'a3'), security: broken }, /cannot be relied on here: it does not accept the hub's own certificate at learner-servr\.local \(security: no such option\)/, "on a Mac, when Apple's evaluation does not work");
    refuses({ ...mac, out: join(work, 'a4'), security: join(work, 'no-such-program') }, /cannot be relied on here/, "on a Mac, with no program to ask");
    refuses({ ...mac, out: join(work, 'a5'), security: plays('security-anything', 'exit 0') }, /accepts the certificate made for thinkpad\.learner-servr\.local at the hub's own name/, "on a Mac, an evaluation that accepts it as the hub");
    assert.equal(issueComputer({ ...mac, out: join(work, 'a6'), security: broken, unchecked: true }).apple, 'not asked (SUITE_UNCHECKED=1)');
    ok('SUITE_UNCHECKED=1 goes without it, and says so');
  }

  // Is what is there right? (npm run suite:check) It reads, and says; it changes nothing.
  {
    const says = (found, what) => found.notes.some((n) => what.test(n.text));
    const wrong = (found, what, why) => { assert(!found.right && found.notes.some((n) => n.ok === false && what.test(n.text)), why + ': ' + JSON.stringify(found.notes)); };
    const copy = (from, name, change) => { const to = join(work, name); cpSync(from, to, { recursive: true }); change?.(to); return to; };
    let found = checkFolder({ state });
    assert(found.right && found.kind === 'hub' && found.name === HUB_NAME, JSON.stringify(found.notes));
    assert(says(found, /may vouch for learner-servr\.local and the names under it, and for no address/) && says(found, /marked critical/) && says(found, /cert\.pem sends the certificate, then the issuer's/));
    assert.equal(found.fingerprint, new X509Certificate(readFileSync(join(state, 'ca.pem'))).fingerprint256);
    found = checkFolder({ state: out });
    assert(found.right && found.kind === 'computer' && found.name === `thinkpad.${HUB_NAME}`, JSON.stringify(found.notes));
    found = checkFolder({ state: wide });
    assert(found.right && says(found, /of the kind made before 19 October 2026: it may vouch for local, localhost and private addresses\. It works/), JSON.stringify(found.notes));
    assert.equal(digest(state), stateBefore, 'only read');
    ok("check: the hub's folder, a computer's, and one under the older authority are right as they are; nothing is changed");

    wrong(checkFolder({ state: copy(state, 'c1', (d) => writeFileSync(join(d, 'key.pem'), readFileSync(join(out, 'key.pem')))) }), /key\.pem is not the key for the certificate/, "another's key");
    wrong(checkFolder({ state: copy(state, 'c2', (d) => writeFileSync(join(d, 'cert.names'), 'other.local\n')) }), /cert\.names lists other\.local, but the certificate carries learner-servr\.local/, 'names that are not the certificate\'s');
    wrong(checkFolder({ state: copy(state, 'c3', (d) => writeFileSync(join(d, 'ca-key.pem'), 'x')) }), /ca-key\.pem is here/, "an old authority's key");
    wrong(checkFolder({ state: copy(out, 'c4', (d) => writeFileSync(join(d, 'ca.pem'), readFileSync(join(stranger, 'ca.pem')))) }), /not signed by this authority/, 'another authority beside it');
    wrong(checkFolder({ state: copy(state, 'c5', (d) => { for (const f of ['issuer.pem', 'issuer-key.pem', 'issuer.zones']) rmSync(join(d, f)); }) }), /a copy of the hub's own certificate \(for learner-servr\.local\) on a computer that is not the hub's/, "a copy of the hub's certificate on another computer");
    wrong(checkFolder({ state: copy(state, 'c6', (d) => writeFileSync(join(d, 'cert.pem'), readFileSync(join(d, 'cert.pem'), 'utf8').split('-----END CERTIFICATE-----')[0] + '-----END CERTIFICATE-----\n')) }), /does not carry this issuer's certificate after the server's/, 'no issuer sent');
    wrong(checkFolder({ state: copy(state, 'c7', (d) => writeFileSync(join(d, 'issuer.zones'), '#addresses: none\nelsewhere.local\n')) }), /not for learner-servr\.local/, 'a scope without the hub');
    wrong(checkFolder({ state: join(work, 'nothing-here') }), /no certificates in/, 'nothing there');
    if (process.platform !== 'win32') wrong(checkFolder({ state: copy(state, 'c8', (d) => chmodSync(join(d, 'issuer-key.pem'), 0o644)) }), /issuer-key\.pem can be read by other users of this computer \(mode 644\)/, 'a key others can read');
    ok('check: says what is wrong with a wrong key, wrong names, an old key, another authority, a copied certificate, a missing issuer, a key others can read');

    // Near its end: the hub renews its own; a computer's has to be made again.
    const later = (days) => Date.now() + days * 86400000;
    found = checkFolder({ state, now: later(800) });
    assert(found.right && says(found, /the hub makes a new one the next time it starts on the network; devices need nothing/), JSON.stringify(found.notes));
    wrong(checkFolder({ state: out, now: later(800) }), /make it again on the hub's computer/, "a computer's certificate near its end");
    wrong(checkFolder({ state: out, now: later(830) }), /the certificate ended on/, 'ended');
    ok("check: near its end, the hub's own is left to the hub, and a computer's is to be made again");

    if (process.platform !== 'win32') {
      const plays = (file, body) => { const p = join(work, file); writeFileSync(p, '#!/bin/sh\n' + body + '\n', { mode: 0o755 }); return p; };
      const carries = openssl + ' x509 -in "$5" -noout -checkhost "${13}" | grep -q "does match"';
      assert(says(checkFolder({ state: out, platform: 'darwin', security: plays('check-as-it-should', carries) }), /Apple's trust evaluation, the one an iPhone uses, accepts it at thinkpad\.learner-servr\.local/));
      wrong(checkFolder({ state: out, platform: 'darwin', security: plays('check-refuses', 'echo "CSSMERR_TP_NOT_TRUSTED" >&2; exit 1') }), /does not accept it at thinkpad\.learner-servr\.local: CSSMERR_TP_NOT_TRUSTED/, "Apple's evaluation refusing");
      ok("check on a Mac: Apple's evaluation is asked, and a refusal is said with what it said");
    }
    if (process.platform === 'darwin') {
      assert(says(checkFolder({ state }), /Apple's trust evaluation, the one an iPhone uses, accepts it at learner-servr\.local/));
      ok("check, for real: Apple's trust evaluation accepts a hub's certificate made as secure.hpp makes it");
    }
  }

  // As it is run.
  const cli = (args, env) => spawnSync(process.execPath, [join(here, '..', 'suite.mjs'), ...args], { encoding: 'utf8', env: { ...process.env, ...env } });
  const typed = cli(['computer', 'kitchen', join(work, 'kitchen')], { HUB_STATE: state });
  assert.equal(typed.status, 0, typed.stderr);
  assert.match(typed.stdout, /Made a certificate for kitchen\.learner-servr\.local, good for 8[12]\d days/);
  assert.match(typed.stdout, /Apple's trust evaluation, the one an iPhone uses: (accepted at kitchen\.learner-servr\.local, refused at learner-servr\.local|not asked: this is not a Mac)\./);
  assert.match(typed.stdout, /Nothing in this hub's own folder was changed/);
  assert.equal(cli([], { HUB_STATE: state }).status, 1);
  const refused = cli(['computer', 'Kitchen', join(work, 'k2')], { HUB_STATE: state });
  assert.equal(refused.status, 1);
  assert.match(refused.stderr, /^suite: "Kitchen" cannot be a computer's label/);
  const looked = cli(['check'], { HUB_STATE: state });
  assert.equal(looked.status, 0, looked.stdout + looked.stderr);
  assert.match(looked.stdout, /the hub's own folder\n\nok   the authority is sound/);
  assert.match(cli(['check', out], {}).stdout, /a computer's folder \(certificates, and no issuer\)\n/);
  assert.match(looked.stdout, /\nRight as it is: this computer serves as learner-servr\.local\. Nothing was changed\.\n$/);
  assert.doesNotMatch(looked.stdout, /PRIVATE KEY/);
  const lookedAt = cli(['check', join(work, 'c2')], {});
  assert.equal(lookedAt.status, 1);
  assert.match(lookedAt.stdout, /!!   cert\.names lists other\.local[^\n]*\n[\s\S]*\n1 thing to put right \(marked !!\)\. Nothing was changed\.\n$/);
  ok('the command: makes one, says what to do with it, and fails with a reason; check prints what it found and no key');

  // The hub's own folder, made by the hub.
  const hubd = [process.env.HUBD, join(top, 'server-cpp', 'build', 'hubd-own'), join(top, 'server-cpp', 'hubd')].find((p) => p && existsSync(p));
  if (hubd) {
    const real = join(work, 'real-state');
    mkdirSync(real);
    run(hubd, ['--make-cert', '--state', real]);
    await sound(real, 'thinkpad', 'from a folder the hub made');
  } else console.log("skip a folder made by the hub itself: no hubd is built here (set HUBD, or build server-cpp)");

  console.log(`suite: ${checks} checks passed`);
} finally {
  rmSync(work, { recursive: true, force: true });
}
