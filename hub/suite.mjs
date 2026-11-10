// A certificate for another of the user's computers, so that it serves by a name of its own.
//
//   node suite.mjs computer <label> <folder>      npm run suite:computer -- thinkpad ~/Desktop/thinkpad-hub
//
// Run on the computer that runs the hub, whose state folder holds the authority's issuer. It writes, into a new
// folder, the four files another computer keeps in ITS hub folder (~/.config/hub; %APPDATA%\hub on Windows) to serve
// as <label>.learner-servr.local: ca.pem, cert.pem (the certificate, then the issuer's), key.pem and cert.names.
// Every app that uses the hub's certificate reads those (../SUITE.html). A phone that trusts this hub trusts the
// new certificate with nothing more to install: the hub's authority vouches for the hub's name and the names under
// it, and for nothing else (../CERTIFICATES.md).
//
// Why a name for each computer: a name is answered by one computer at a time. While every computer served as
// learner-servr.local with a copy of the hub's own key, they put each other out, and the hub with them (REVIEW.md
// 117, 118).
//
// What this never does: write into the state folder (it reads the issuer and its key, nothing else), make or change
// an authority, write over a file, or hand out the hub's own key. The new key is made here, in a folder of its own
// that only this user can read, and is for that computer's name and no other. Carry the folder to that computer
// yourself, and delete it here once it is there.
//
// The certificate is signed with the `openssl` program (OPENSSL=<path> for another one): the same way the audit in
// ../server-cpp/test/certificates.mjs signs with this issuer. What it made is checked here, by Node, before
// anything is written out; and on a Mac by Apple's own trust evaluation, the one an iPhone uses, which must accept
// it at its name or nothing is written. No device has to trust anything new, and this finds out before one is asked.
import { spawnSync } from 'node:child_process';
import { X509Certificate, createPrivateKey, generateKeyPairSync, randomBytes } from 'node:crypto';
import { chmodSync, existsSync, mkdirSync, mkdtempSync, readFileSync, readdirSync, rmSync, writeFileSync } from 'node:fs';
import { homedir, tmpdir } from 'node:os';
import { join, resolve, sep } from 'node:path';
import { fileURLToPath } from 'node:url';

export const HUB_NAME = 'learner-servr.local';
// Apple devices refuse a server certificate that lasts more than 825 days; the hub's own lasts 820 (secure.hpp).
const DAYS = 820;
const SERVER_AUTH = '1.3.6.1.5.5.7.3.1';

// Where the hub keeps its certificates: as default_state_dir in ../server-cpp/src/platform.hpp.
export function stateDir(env = process.env) {
  if (env.HUB_STATE) return resolve(env.HUB_STATE);
  return process.platform === 'win32' ? join(env.APPDATA || '.', 'hub') : join(homedir(), '.config', 'hub');
}

// <label>.learner-servr.local. One label, as a host name may be written: letters, digits and hyphens.
export function computerName(label) {
  if (typeof label !== 'string' || !/^[a-z0-9]([a-z0-9-]{0,61}[a-z0-9])?$/.test(label))
    throw new Error(`"${label ?? ''}" cannot be a computer's label: lower-case letters, digits and hyphens, 63 at most, not starting or ending with a hyphen (thinkpad, office-pc)`);
  return `${label}.${HUB_NAME}`;
}

function openssl(program, args) {
  const r = spawnSync(program, args, { encoding: 'utf8', timeout: 20000 });
  if (r.error) throw new Error(`could not run ${program} (${r.error.code || r.error.message}). It signs the certificate: install OpenSSL, or set OPENSSL to its path.`);
  if (r.status !== 0) throw new Error(`${program} ${args[0]} failed: ${(r.stderr || r.stdout || '').trim()}`);
  return r.stdout;
}

// Apple's own trust evaluation, the one an iPhone uses, asked on a Mac with the authority given as an anchor for this
// check only: nothing is installed or changed (as the audit asks it, ../server-cpp/test/certificates.mjs). It is asked
// first about the hub's own certificate, which the phones accept already: if it refuses that, the check is not
// working here and says nothing about the new one. Answers what it said; throws if the new certificate is refused,
// or if the check cannot be relied on and `unchecked` does not waive it.
function appleSays({ platform, security, unchecked, leaf, issuer, ca, name, hubLeaf, hubName }) {
  if (platform !== 'darwin') return 'not asked: this is not a Mac';
  if (unchecked) return 'not asked (SUITE_UNCHECKED=1)';
  const judge = (cert, host) => spawnSync(security, ['verify-cert', '-q', '-L', '-c', cert, '-c', issuer, '-r', ca, '-p', 'ssl', '-n', host], { encoding: 'utf8', timeout: 20000 });
  const said = (r) => (r.error ? r.error.code || r.error.message : (r.stderr || r.stdout || '').trim() || `status ${r.status}`);
  const known = hubLeaf ? judge(hubLeaf, hubName) : null;
  if (!known || known.error || known.status !== 0)
    throw new Error(`Apple's trust evaluation cannot be relied on here: it does not accept the hub's own certificate at ${hubName} (${known ? said(known) : 'there is none to try'}), ` +
      'which the phones do. Nothing was written. To make the files without asking it, put SUITE_UNCHECKED=1 in front; a phone is then the first to judge them.');
  const own = judge(leaf, name);
  if (own.error || own.status !== 0)
    throw new Error(`Apple's trust evaluation, the one an iPhone uses, refuses the certificate made for ${name} (${said(own)}), though it accepts the hub's own. ` +
      'A phone would show a warning. Nothing was written, and nothing on any device needs changing: say what this printed.');
  if (judge(leaf, HUB_NAME).status === 0) throw new Error(`Apple's trust evaluation accepts the certificate made for ${name} at the hub's own name; nothing was written.`);
  return `accepted at ${name}, refused at ${HUB_NAME}`;
}

// Make the certificate and key for the computer called `label`, and write them with the authority into `out`.
// Answers { name, out, files, days, fingerprint, apple }; throws, having written nothing into `out`, if anything is
// not as it should be. (`platform`, `security` and `unchecked` are for the tests: which system this is, the program
// that asks Apple's evaluation, and whether to go without it.)
export function issueComputer({ label, out, state = stateDir(), program = process.env.OPENSSL || 'openssl',
  platform = process.platform, security = 'security', unchecked = process.env.SUITE_UNCHECKED === '1' }) {
  const name = computerName(label);
  const read = (file) => { try { return readFileSync(join(state, file), 'utf8'); } catch { return null; } };
  const ca = read('ca.pem'), issuer = read('issuer.pem'), zones = read('issuer.zones');
  if (!ca || !issuer || !zones || !existsSync(join(state, 'issuer-key.pem'))) {
    const own = (read('cert.names') || '').split('\n').find((n) => n.endsWith('.' + HUB_NAME));
    throw new Error(own
      ? `${state} holds the certificate another hub issued for this computer (${own}), not an authority. Run this on the computer that runs the hub.`
      : `no hub authority in ${state}. Run this on the computer that runs the hub, after it has been started on the network once (npm run start:network).`);
  }
  // Only a name the authority may vouch for: every browser refuses one outside its limits (secure.hpp, in_scope).
  const allowed = zones.split('\n').filter((z) => z && !z.startsWith('#'));
  if (!allowed.some((z) => name === z || name.endsWith('.' + z)))
    throw new Error(`this hub's authority may vouch for ${allowed.join(', ') || 'nothing'} only, and ${name} is not under any of them.`);

  if (!out) throw new Error('say where to write the files: a new folder, e.g. ~/Desktop/' + label + '-hub');
  const dir = resolve(out), real = resolve(state);
  if (dir === real || dir.startsWith(real + sep)) throw new Error(`not inside the hub's own folder (${real}): the files are for another computer.`);
  if (existsSync(dir) && readdirSync(dir).length) throw new Error(`${dir} is not empty. Nothing is written over: name a new folder.`);

  const work = mkdtempSync(join(tmpdir(), 'hub-suite-'));
  try {
    chmodSync(work, 0o700);
    const at = (file) => join(work, file);
    const key = generateKeyPairSync('ec', { namedCurve: 'prime256v1' }).privateKey.export({ type: 'sec1', format: 'pem' });
    writeFileSync(at('key.pem'), key, { mode: 0o600 });
    // The request and the extensions as files: no name is passed on a command line for a shell to rewrite.
    writeFileSync(at('req.cnf'), `[req]\ndistinguished_name=dn\nprompt=no\n[dn]\nCN=${name}\nO=Hub\n`);
    writeFileSync(at('ext.cnf'), 'basicConstraints=critical,CA:FALSE\nkeyUsage=critical,digitalSignature\nextendedKeyUsage=serverAuth\n' +
      `subjectAltName=DNS:${name}\nsubjectKeyIdentifier=hash\nauthorityKeyIdentifier=keyid\n`);
    const serial = randomBytes(16);
    serial[0] = (serial[0] & 0x7f) | 0x01;   // positive, and not zero
    openssl(program, ['req', '-new', '-key', at('key.pem'), '-config', at('req.cnf'), '-out', at('req.csr')]);
    openssl(program, ['x509', '-req', '-in', at('req.csr'), '-CA', join(state, 'issuer.pem'), '-CAkey', join(state, 'issuer-key.pem'),
      '-set_serial', '0x' + serial.toString('hex'), '-days', String(DAYS), '-sha256', '-extfile', at('ext.cnf'), '-out', at('leaf.pem')]);
    const leafPem = readFileSync(at('leaf.pem'), 'utf8');

    // Checked before it is handed over: for this name and no other, signed by this hub's issuer, for a TLS server,
    // short enough for a phone, and matching its key.
    const leaf = new X509Certificate(leafPem), by = new X509Certificate(issuer), top = new X509Certificate(ca);
    const days = (new Date(leaf.validTo) - Date.now()) / 86400000;
    const wrong =
      leaf.subjectAltName !== `DNS:${name}` ? `it names ${leaf.subjectAltName}`
      : leaf.checkHost(name) !== name ? 'it does not answer to its own name'
      : leaf.checkHost(HUB_NAME) ? "it answers to the hub's own name"
      : leaf.ca ? 'it could sign certificates'
      : !(leaf.keyUsage || []).includes(SERVER_AUTH) || leaf.keyUsage.length !== 1 ? 'it is not for a TLS server only'
      : !leaf.checkIssued(by) || !leaf.verify(by.publicKey) ? "it is not signed by this hub's issuer"
      : !by.verify(top.publicKey) ? "this hub's issuer is not signed by its authority"
      : !(days > DAYS - 2 && days <= 825) ? `it lasts ${Math.round(days)} days`
      : !leaf.checkPrivateKey(createPrivateKey(key)) ? 'it does not match its key'
      : '';
    if (wrong) throw new Error(`the certificate made for ${name} is not right (${wrong}); nothing was written.`);
    // And the whole chain as a browser reads it, the authority's limits on names among it.
    openssl(program, ['verify', '-CAfile', join(state, 'ca.pem'), '-untrusted', join(state, 'issuer.pem'), '-purpose', 'sslserver', at('leaf.pem')]);
    // And, on a Mac, as an iPhone would judge it.
    const hubCert = read('cert.pem'), hubNames = (read('cert.names') || '').split('\n').filter(Boolean);
    if (hubCert) writeFileSync(at('hub-leaf.pem'), new X509Certificate(hubCert).toString());
    const apple = appleSays({ platform, security, unchecked, leaf: at('leaf.pem'), issuer: join(state, 'issuer.pem'), ca: join(state, 'ca.pem'), name,
      hubLeaf: hubCert && at('hub-leaf.pem'), hubName: hubNames.includes(HUB_NAME) ? HUB_NAME : hubNames[0] || HUB_NAME });

    mkdirSync(dir, { recursive: true, mode: 0o700 });
    chmodSync(dir, 0o700);
    // 'wx': a file that is there already stops this rather than being written over.
    const files = { 'ca.pem': ca, 'cert.pem': leafPem + issuer, 'key.pem': key, 'cert.names': name + '\n' };
    for (const [file, text] of Object.entries(files)) writeFileSync(join(dir, file), text, { flag: 'wx', mode: file === 'key.pem' ? 0o600 : 0o644 });
    return { name, out: dir, files: Object.keys(files), days: Math.round(days), fingerprint: top.fingerprint256, apple };
  } finally {
    rmSync(work, { recursive: true, force: true });
  }
}

function main(args) {
  if (args.includes('--win')) args.splice(args.indexOf('--win'), 1);   // the ":win" script's mark; nothing differs here
  const [command, label, out] = args;
  if (command !== 'computer' || !label || !out) {
    console.log(`A certificate for another of your computers, so that it serves by a name of its own:

  npm run suite:computer -- <label> <new folder>        e.g.  npm run suite:computer -- thinkpad ~/Desktop/thinkpad-hub

Run on the computer that runs the hub. The other computer is then <label>.${HUB_NAME} (see SUITE.html).`);
    process.exit(command === 'help' || command === '--help' ? 0 : 1);
  }
  let made;
  try { made = issueComputer({ label, out }); } catch (e) { console.error('suite: ' + e.message); process.exit(1); }
  console.log(`Made a certificate for ${made.name}, good for ${made.days} days, in
  ${made.out}
Apple's trust evaluation, the one an iPhone uses: ${made.apple}.

1. Move its four files (${made.files.join(', ')}) into the hub's folder on that computer:
     ~/.config/hub        (macOS, Linux)
     %APPDATA%\\hub        (Windows)
   If that folder already holds certificates (a copy of this hub's, or another authority), move them aside first.
2. Delete ${made.out} here: it holds that computer's key.
3. On that computer, turn the apps' sync off and on. They now serve as ${made.name}.

Phones that trust this hub need nothing new: it is the same authority,
  SHA-256 ${made.fingerprint}
Nothing in this hub's own folder was changed.`);
}

if (process.argv[1] && resolve(process.argv[1]) === fileURLToPath(import.meta.url)) main(process.argv.slice(2));
