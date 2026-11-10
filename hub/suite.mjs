// A certificate for another of the user's computers, so that it serves by a name of its own.
//
//   node suite.mjs computer <label> <folder>      npm run suite:computer -- thinkpad ~/Desktop/thinkpad-hub
//   node suite.mjs check [folder]                 npm run suite:check        (is what is there right? reads only)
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
import { chmodSync, existsSync, mkdirSync, mkdtempSync, readFileSync, readdirSync, rmSync, statSync, writeFileSync } from 'node:fs';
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

// Is what is in a hub folder right? The hub's own (`kind` "hub": it holds the issuer's key) or one a computer was
// issued ("computer"). Reads only: nothing in the folder is written, and no key is printed or kept. Answers
// { state, kind, name, fingerprint, right, notes }, each note { ok, text }: ok true (as it should be), false (needs
// attention; `right` is then false) or null (worth knowing).
export function checkFolder({ state = stateDir(), program = process.env.OPENSSL || 'openssl', platform = process.platform, security = 'security', now = Date.now() } = {}) {
  const notes = [];
  const good = (text) => notes.push({ ok: true, text }), bad = (text) => notes.push({ ok: false, text }), know = (text) => notes.push({ ok: null, text });
  const result = (more = {}) => ({ state, kind: 'none', name: null, fingerprint: null, ...more, notes, right: !notes.some((n) => n.ok === false) });
  const read = (file) => { try { return readFileSync(join(state, file), 'utf8'); } catch { return null; } };
  const parse = (pem, what) => { try { return new X509Certificate(pem); } catch { bad(`${what} cannot be read as a certificate`); return null; } };
  const left = (cert) => Math.floor((new Date(cert.validTo) - now) / 86400000);
  const until = (cert) => new Date(cert.validTo).toISOString().slice(0, 10);
  // A key: the one for its certificate, and readable by this user only (file modes mean nothing on Windows).
  const key = (file, cert, whose) => {
    const pem = read(file);
    if (!pem) return bad(`${file} is missing: ${whose}`);
    let fits = false;
    try { fits = cert.checkPrivateKey(createPrivateKey(pem)); } catch { /* not a key */ }
    if (!fits) return bad(`${file} is not the key for ${whose}`);
    const mode = statSync(join(state, file)).mode & 0o777;
    if (platform !== 'win32' && mode & 0o077) bad(`${file} can be read by other users of this computer (mode ${mode.toString(8)}): chmod 600 "${join(state, file)}"`);
    else good(`${file} is the key for ${whose}, and private to this user`);
  };

  const caPem = read('ca.pem'), certPem = read('cert.pem');
  if (!caPem && !certPem) { bad(`no certificates in ${state}: no hub has been started on the network here, and none has issued this computer one`); return result(); }
  if (!caPem || !certPem) { bad(`${caPem ? 'cert.pem' : 'ca.pem'} is missing from ${state}`); return result(); }
  const kind = existsSync(join(state, 'issuer-key.pem')) ? 'hub' : 'computer';
  const blocks = certPem.match(/-----BEGIN CERTIFICATE-----[\s\S]*?-----END CERTIFICATE-----/g) || [];
  const top = parse(caPem, 'ca.pem'), leaf = blocks[0] ? parse(blocks[0], 'cert.pem') : (bad('cert.pem holds no certificate'), null);
  const issuerPem = kind === 'hub' ? read('issuer.pem') : blocks[1];
  const by = issuerPem ? parse(issuerPem, kind === 'hub' ? 'issuer.pem' : "the issuer's certificate in cert.pem") : (bad(kind === 'hub' ? 'issuer.pem is missing' : 'cert.pem does not carry the issuer after the certificate'), null);
  if (!top || !leaf || !by) return result({ kind });

  // The authority: what each device has installed.
  if (!top.ca || !top.checkIssued(top) || !top.verify(top.publicKey)) bad('ca.pem is not an authority signed by itself');
  else if (left(top) <= 30) bad(`the authority ends on ${until(top)} (${left(top)} days): every device will need a new one`);
  else good(`the authority is sound, until ${until(top)}`);
  know(`the authority's SHA-256, which a device that trusts it shows too: ${top.fingerprint256}`);
  if (existsSync(join(state, 'ca-key.pem'))) bad('ca-key.pem is here: the key of an authority from before 3 October 2026, which had no limits. See CERTIFICATES.md before anything else.');

  // The issuer: the one thing the authority signed, which signs the certificates.
  if (!by.ca || !by.checkIssued(top) || !by.verify(top.publicKey)) bad("the issuer's certificate is not signed by this authority");
  else if (left(by) <= 30) bad(`the issuer ends on ${until(by)} (${left(by)} days)`);
  else good(`the issuer is signed by the authority, until ${until(by)}`);
  if (kind === 'hub') {
    key('issuer-key.pem', by, 'the issuer');
    if (blocks[1] && parse(blocks[1], "the issuer's certificate in cert.pem")?.fingerprint256 === by.fingerprint256) good("cert.pem sends the certificate, then the issuer's: the order a phone needs");
    else bad("cert.pem does not carry this issuer's certificate after the server's: a phone cannot join it to the authority");
    // What the authority may vouch for: as the hub wrote it down, and as the certificate itself says.
    const zoneText = read('issuer.zones') || '', zones = zoneText.split('\n').filter((z) => z && !z.startsWith('#'));
    const narrow = zoneText.includes('#addresses: none');   // written by an authority made since 19 October 2026 (secure.hpp, scope_text)
    if (!zones.length) bad('issuer.zones is missing or empty: what the authority may vouch for is not written down');
    else if (!zones.some((z) => HUB_NAME === z || HUB_NAME.endsWith('.' + z))) bad(`the authority may vouch for ${zones.join(', ')} only: not for ${HUB_NAME}`);
    else if (narrow) good(`the authority may vouch for ${zones.join(', ')} and the names under ${zones.length > 1 ? 'them' : 'it'}, and for no address`);
    else know(`the authority is of the kind made before 19 October 2026: it may vouch for ${zones.join(', ')}${zoneText.includes('#addresses: none') ? '' : ' and private addresses'}. ` +
      "It works, and a computer's own name is inside it. Narrowing it means a new authority, which every device then installs by hand: only if you choose to (CERTIFICATES.md).");
    const text = spawnSync(program, ['x509', '-in', join(state, 'issuer.pem'), '-noout', '-text'], { encoding: 'utf8', timeout: 20000 });
    if (text.error || text.status !== 0) know(`the limits inside the issuer's certificate were not looked at (${program} could not be run)`);
    else if (/Name Constraints:\s*critical/.test(text.stdout)) good("those limits are in the issuer's certificate itself, marked critical: a program that does not understand them must refuse it");
    else bad("the issuer's certificate carries no critical limit on names: it could vouch for any site");
  }

  // The certificate this computer serves with.
  const carried = (leaf.subjectAltName || '').split(', ').map((n) => n.replace(/^(DNS|IP Address):/, '')).filter(Boolean);
  const listed = (read('cert.names') || '').split('\n').map((n) => n.trim()).filter(Boolean);
  const name = carried.includes(HUB_NAME) ? HUB_NAME : carried.find((n) => n.endsWith('.' + HUB_NAME)) || null;
  if (!leaf.checkIssued(by) || !leaf.verify(by.publicKey)) bad('the certificate in cert.pem is not signed by this issuer');
  else good('the certificate is signed by the issuer');
  if (leaf.ca || !(leaf.keyUsage || []).includes(SERVER_AUTH)) bad('the certificate is not one for a TLS server only');
  if (!name) bad(`the certificate is for ${carried.join(', ') || 'no name'}: not ${HUB_NAME} or a name under it, so no phone reaches this computer by it`);
  else if (kind === 'hub' && name !== HUB_NAME) bad(`this folder holds an issuer, and a certificate for ${name}: the hub's own should be for ${HUB_NAME}`);
  else if (kind === 'computer' && name === HUB_NAME) bad(`this is a copy of the hub's own certificate (for ${HUB_NAME}) on a computer that is not the hub's: two computers answering to one name put each other out. ` +
    "Replace it with one for this computer's own name: on the hub's computer, npm run suite:computer.");
  else good(`it is for ${name}${carried.length > 1 ? ` (and ${carried.filter((n) => n !== name).join(', ')})` : ''}`);
  if (listed.length && (listed.length !== carried.length || listed.some((n) => !carried.includes(n)))) bad(`cert.names lists ${listed.join(', ')}, but the certificate carries ${carried.join(', ')}`);
  else if (!listed.length) know('cert.names is missing: apps take the name to be ' + HUB_NAME);
  const lasts = Math.round((new Date(leaf.validTo) - new Date(leaf.validFrom)) / 86400000);
  if (lasts > 825) bad(`the certificate lasts ${lasts} days: Apple devices refuse more than 825`);
  if (left(leaf) < 0) bad(`the certificate ended on ${until(leaf)}`);
  else if (left(leaf) <= 30) (kind === 'hub' ? know : bad)(`the certificate ends on ${until(leaf)} (${left(leaf)} days): ` +
    (kind === 'hub' ? 'the hub makes a new one the next time it starts on the network; devices need nothing' : "make it again on the hub's computer (npm run suite:computer), into a new folder"));
  else good(`it is good until ${until(leaf)} (${left(leaf)} days)`);
  key('key.pem', leaf, 'the certificate');

  // The whole chain as a browser reads it, the limits on names among it; and, on a Mac, as an iPhone judges it.
  const work = mkdtempSync(join(tmpdir(), 'hub-suite-'));
  try {
    chmodSync(work, 0o700);
    const at = (file, text) => { writeFileSync(join(work, file), text); return join(work, file); };
    const leafFile = at('leaf.pem', leaf.toString()), issuerFile = at('issuer.pem', by.toString()), caFile = at('ca.pem', top.toString());
    const chain = spawnSync(program, ['verify', '-CAfile', caFile, '-untrusted', issuerFile, '-purpose', 'sslserver', leafFile], { encoding: 'utf8', timeout: 20000 });
    if (chain.error) know(`the chain was not checked with ${program} (it could not be run)`);
    else if (chain.status !== 0) bad(`${program} refuses the chain: ${(chain.stderr || chain.stdout).trim().split('\n').slice(0, 2).join(' ')}`);
    else good(`${program} accepts the chain, from the certificate to the authority`);
    if (platform !== 'darwin') know("Apple's trust evaluation, the one an iPhone uses: not asked (this is not a Mac)");
    else if (name) {
      const apple = spawnSync(security, ['verify-cert', '-q', '-L', '-c', leafFile, '-c', issuerFile, '-r', caFile, '-p', 'ssl', '-n', name], { encoding: 'utf8', timeout: 20000 });
      if (!apple.error && apple.status === 0) good(`Apple's trust evaluation, the one an iPhone uses, accepts it at ${name}`);
      else bad(`Apple's trust evaluation, the one an iPhone uses, does not accept it at ${name}: ${apple.error ? apple.error.code || apple.error.message : (apple.stderr || apple.stdout || '').trim() || 'status ' + apple.status}`);
    }
  } finally {
    rmSync(work, { recursive: true, force: true });
  }
  return result({ kind, name, fingerprint: top.fingerprint256 });
}

function main(args) {
  if (args.includes('--win')) args.splice(args.indexOf('--win'), 1);   // the ":win" script's mark; nothing differs here
  const [command, label, out] = args;
  if (command === 'check') {
    let found;
    try { found = checkFolder(label ? { state: resolve(label) } : {}); } catch (e) { console.error('suite: ' + e.message); process.exit(1); }
    console.log(`${found.state}: ${found.kind === 'hub' ? "the hub's own folder" : found.kind === 'computer' ? "a computer's folder (certificates, and no issuer)" : 'no certificates'}\n`);
    for (const n of found.notes) console.log((n.ok === true ? 'ok   ' : n.ok === false ? '!!   ' : '     ') + n.text);
    const wrong = found.notes.filter((n) => n.ok === false).length;
    console.log(wrong ? `\n${wrong} thing${wrong === 1 ? '' : 's'} to put right (marked !!). Nothing was changed.` : `\nRight as it is${found.name ? `: this computer serves as ${found.name}` : ''}. Nothing was changed.`);
    process.exit(wrong ? 1 : 0);
  }
  if (command !== 'computer' || !label || !out) {
    console.log(`A certificate for another of your computers, so that it serves by a name of its own:

  npm run suite:computer -- <label> <new folder>        e.g.  npm run suite:computer -- thinkpad ~/Desktop/thinkpad-hub

Run on the computer that runs the hub. The other computer is then <label>.${HUB_NAME} (see SUITE.html).

Is what is here right? Reads only, on any of your computers:

  npm run suite:check                                   (or: npm run suite:check -- <folder>)`);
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
