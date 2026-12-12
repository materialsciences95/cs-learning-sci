# The hub's certificate authority

## Is a new device given the current one? Removing it — 9 December 2026

Nothing in `~/.config/hub` or on any device was touched; only the `/trust` page's words changed (`REVIEW.md` 269).

- **What a device is given is what the state folder holds now.** The fingerprint printed at start, the one `/trust` shows and the file `/hub-ca.crt` all come from `ca.pem`, read at each request (checked on a scratch hub: one fingerprint in all three, the download the same bytes, the chain presented verifying under it for `learner-servr.local`).
- **The one way they part:** the authority replaced while the hub runs (`npm run cert:new-authority` beside a hub the launch agent keeps up). `/trust` hands the new one out at once; the hub presents the old chain until it is restarted. Restart it after replacing the authority, before any device installs anything.
- **Where the printout is.** A hub started in a Terminal prints there. One the launch agent runs (`npm run autoupdate:install`) prints into `~/.config/hub-update/server.log`: `grep -A1 "SHA-256" ~/.config/hub-update/server.log | tail -1`. At any time: `openssl x509 -in ~/.config/hub/ca.pem -noout -fingerprint -sha256`, or `cd hub && npm run suite:check`.
- **Removing it from a device** is on `/trust` now, for each system, and under "Each system: check, remove, install" below. A device that was erased has nothing to remove, but it is still paired: remove it under Settings → devices… on a paired device, then set it up as a new one.

## A name and a certificate for each computer — 10 November 2026

Changed in the code (branch `claude/adoring-fermat-qtxbx5`); nothing in `~/.config/hub` was touched, and nothing on any device.

- **Why.** Three programs served as `learner-servr.local` with the hub's one key: the hub, Time and Money and the job app's companion. Time and Money also claims the name itself where no hub runs, on any computer holding a copy of the hub's certificate and key. A name is answered by one computer at a time, so the computers put each other out, the hub among them, and the phone reached one of them (`REVIEW.md` 117).
- **Each computer now has a name of its own under the hub's.** The computer that runs the hub is `learner-servr.local`, as before. Any other is `<label>.learner-servr.local`. On the hub's computer, `cd hub && npm run suite:computer -- thinkpad <a new folder>` (`hub/suite.mjs`) makes that computer a key and a certificate for `thinkpad.learner-servr.local`, signed by this hub's issuer, and writes them with the authority into the folder named: `ca.pem`, `cert.pem` (the certificate, then the issuer's), `key.pem` and `cert.names`. Those four go into the hub folder on that computer (`~/.config/hub`; `%APPDATA%\hub` on Windows), where its apps read them. What every app does with them is in `SUITE.html`.
- **No device trusts anything new.** The authority's limit is the hub's name and the names under it: a name constraint covers every name made by adding labels on the left (RFC 5280, 4.2.1.10). So a certificate for `thinkpad.learner-servr.local` is within what a phone that trusts this hub already accepts, and nothing outside the hub's name is added to what the authority can vouch for.
- **Checked.** Accepted at its own name, refused at the hub's name and at another computer's, by OpenSSL (`hub/test/suite.mjs`; `server-cpp/test/certificates.mjs`, "under-hub-name", has shown the scope since October), by Node's TLS in a real handshake, and by rustls, which enforces the name limits, through Time and Money's own loading code. On the iPhone a name under the hub's is found: on 9 November `dns-sd -P` announced `mac.learner-servr.local` on the Mac and Safari reached the hub by it, stopping at the certificate, which was for the other name, as it should.
- **No authority is made, changed or replaced by any of this, on any device.** `suite:computer` cannot: it writes nothing into the hub's folder (its test compares that folder byte for byte, after every success and every refusal). The server's own certificate code (`secure.hpp`, `hub.cpp`) is as it was: pulling this and rebuilding leaves the authority and the hub's certificate alone. Time and Money on the hub's computer reads them as before; the check it gained (that the certificate covers the name) passes for any certificate a phone accepts today, and uses the parser that already reads it at every start. It works with the authority made on 3 October too (wider: every name under `.local`), which the test also makes.
- **Apple's trust evaluation, the one an iPhone uses.** Its rule for a limit on names is the standard's: a name passes if it is the limited name, or ends with it after a dot (`trustd`, `nameconstraints.c`, `SecDNSNameConstraintsMatch`: "badexample.com does not match example.com, but good.example.com does"). So a name under the hub's is inside what the installed authority covers. And `suite:computer` asks it, on the Mac, before writing anything: `security verify-cert`, the authority given as an anchor for that one check and nothing installed (as `certificates.mjs` asks it), first about the hub's own certificate, which the phones accept (refused, the check is not working there, and the command stops), then about the new one, which must be accepted at its own name and refused at the hub's. Refused by Apple, nothing is written and no device has been asked anything. `npm run test:suite` on the Mac asks the same of disposable folders.
- **Not done yet: that run on a Mac** (written on Linux, where programs standing in for Apple's evaluation answer each way it could), **and a folder the real hub made** (the hub could not be built in that session; CI runs the test against one). The phone has the last word: with Time and Money's wifi sync on at the laptop, Safari must open `https://thinkpad.learner-servr.local:47822/` with no warning. If it warns: stop, do not tap through, put the laptop's earlier folder back, and say so. The phone itself is untouched either way.
- **Is what is there right?** `cd hub && npm run suite:check`, on any computer (`-- <folder>` for another folder than the hub's). It reads only, prints no key, and says, of the hub's own folder or one a computer was issued: the authority and its SHA-256 (to hold against what a device shows), what it may vouch for (and whether it is the wider kind made before 19 October, which works and is left alone unless you choose otherwise), the issuer, the certificate's names and days left, each key matched to its certificate and private to its user, the chain as `openssl` reads it, and on a Mac whether Apple's trust evaluation accepts it. It marks what needs putting right, among them a copy of the hub's own certificate on another computer.
- **If Time and Money on a laptop says it is not using the learning hub's certificate,** put the folder right. Do not trust another certificate on the phone for it; its panel no longer offers that when the hub's folder is there.
- **What it changes about keys.** Before, one key, the hub's, on every computer that served. Now each computer has its own, good for its own name and no other; the hub's key and the issuer's key stay on the hub's computer. `suite:computer` writes nothing into `~/.config/hub`: it reads `ca.pem`, `issuer.pem` and `issuer.zones`, signs with `issuer-key.pem` (through `openssl`, as the audit does), checks what it made, and writes into the new folder only, refusing one with anything in it. The new key is made on the hub's computer and carried once, by you (AirDrop, a USB stick): delete the folder afterwards. A copy of it can pose as that one computer, to your own devices on your own network, and as nothing else.
- **A copy of the hub's folder on another computer** (how two computers were set up before) is no longer used by Time and Money there (10 November, `REVIEW.md` 120: the copy and the hub took the hub's name in turns), and comes off that computer once its own four files are in place: it holds the hub's key and, if the whole folder was copied, the issuer's key, which can sign for any name under the hub's. Keep the four files in a hub folder with nothing else in it.
- **A hub started on the network on such a computer refuses to start** ("incomplete certificate authority…"), because its folder has certificates and no issuer. That refusal is what keeps the files. Do **not** take its hint to use `--new-authority` there: it would replace them with an authority no phone trusts. A hub on a second computer, serving by that computer's name, is not built (`TODO.md`, "One authority, a name for each computer").
- **It lasts** 820 days, as the hub's own does (Apple's limit is 825). The hub renews its own; a computer's is made again with the same command, into a new folder, when it nears its end.
- **There is no taking one back.** A certificate issued is good until it ends. One on a lost laptop can pose as that laptop only, to your devices, on your network; if that matters, `cert:new-authority` replaces the authority, and every device then trusts the new one by hand.

## One name, and an authority for it alone — 19 October 2026, later the same day

Changed in the code (branch `learner-servr-local`); nothing in `~/.config/hub` was touched, and nothing on any device.

- **One address for every other device: `https://learner-servr.local:4321`.** The hub announces that name on the home network itself (through the Mac's Bonjour), whatever IP address the router gives the Mac. A browser keeps a site's pairing cookie, its installed reader and its offline copies under the address it was opened at; the Mac's address has moved between `192.168.1.152` and `.221` since 3 October, and each move left the phone looking like a new device. With the name it stays paired.
- **An authority made from now on vouches for `learner-servr.local` only.** No other `.local` name, not `localhost`, and no address of any kind (every IPv4 and IPv6 address is excluded), and for TLS servers only (EKU `serverAuth`). A copy of its key could pose as the hub, at its name, to a device that trusts it, and as nothing else: not the router, not a printer, not a website, not an email signer or software publisher. Tested on a disposable chain with OpenSSL and with Apple's own trust evaluation, the one iOS uses: the hub's name accepted, 11 forgeries outside it refused (the router's address, `localhost`, another `.local` name, a private IPv6 address, the name together with an address, look-alike names, a client certificate). `server-cpp/test/certificates.mjs` repeats this.
- **The authority on the Mac now (`4B:0E:73:…`, 3 October) still works as it is,** and covers the new name too, but it has the wide scope and no purpose limit. The hub says so when it starts and on its `/trust` page. Nothing has installed it, so replacing it costs nothing: step 1 below, once this code is what runs.
- **Typing the address without `https://`** now goes straight on to the reader on a device that trusts the hub; one that does not is shown the steps.

What stays the same: this Mac uses `http://localhost:4321` and installs nothing. Pairing is still once per device, and a code comes from the hub's terminal or from a device that is paired already. On Windows, announcing the name is written but not yet built or tried.

**Is it safe to install now?** With the new authority: the worst a stolen key can do is pose as the hub to your own devices, on your network, which is the least any self-hosted HTTPS can promise; without an authority, the alternative is plain HTTP on the Wi-Fi, where anyone on it can read and change everything, every time. The key stays on this Mac (`issuer-key.pem`, readable by your account only). It can be removed from the iPhone at any time, in the same settings it was installed in.

## For the iPhone — evaluation of 19 October 2026

Scope: the computer hub only (the ESP32 board is being retired). Checked on a disposable chain made by the current `secure.hpp`; nothing on the Mac or the phone was touched.

**What the hub makes today is fit for iOS.** Apple's rules for a TLS certificate under a hand-installed authority, and where the hub stands: key P-256 (allowed); signature SHA-256 (allowed); names in the subject alternative name, not only the common name (yes); `serverAuth` in the extended key usage (yes, critical, on the leaf, issuer and authority); leaf valid 821 days, at most 825 allowed (yes). Forgeries signed with the disposable issuer key were refused by OpenSSL and by Go's verifier: public names and addresses, public and private IPv6, a name only in the common name, a further authority, and S/MIME email and code-signing certificates. As before, other `.local` names and private addresses are accepted: that is the scope, and the worst case below still holds. *(Later the same day the scope was narrowed: an authority made now accepts the hub's name only. See the section above.)*

**The authority on the Mac is older than that.** `4B:0E:73:…` was made on 3 October; the purpose limit (EKU) was added to the code on 11 October and is not added to an existing authority. So, if it has not been replaced since, its issuer can still sign email and code-signing certificates (finding C02 in `server-cpp/CERTIFICATE-AUDIT.md`). On an iPhone, "full trust" for a root is not limited to websites. No device has this authority installed yet (table below), so replacing it now costs nothing. Do it before the phone trusts anything:

1. On the Mac, with the code of the section above: `cd hub && npm run cert:new-authority`, then restart the hub (`npm run start:network`). It prints `A NEW AUTHORITY WAS MADE. It can vouch for learner-servr.local only`. Paired devices are kept; only the certificates change.
2. Confirm the new one has the limit. This should print `TLS Web Server Authentication`:
   `openssl x509 -in ~/.config/hub/ca.pem -noout -text | grep -A1 "Extended Key Usage"`
3. Note the full SHA-256: `openssl x509 -in ~/.config/hub/ca.pem -noout -fingerprint -sha256`.
4. Send `~/.config/hub/ca.pem` to the iPhone by **AirDrop** (not over the hub's unencrypted trust page). Then Settings → General → VPN & Device Management → "Hub authority (this hub only)" → Install. Before you tap Install, check that the fingerprint under More Details matches step 3.
5. Settings → General → About → Certificate Trust Settings → switch on "Hub authority (this hub only)".
6. Open `https://learner-servr.local:4321/` in Safari. No warning means it worked; if there is a warning, stop and don't tap through it. Record the new fingerprint in the table at the end of this file.

## Current security correction — 11 October 2026

Persistence follow-up: normal reset, a BOOT pairing hold, Wi-Fi reconnection and normal firmware flashing preserve the saved CA. The misleading “first start: making certificates” startup message is removed. Firmware now refuses to format a failed state mount; blank new hardware requires explicit state provisioning. `erase-flash` physically removes the state partition, so an erased CA cannot survive without a separately preserved copy; do not use full erase for routine updates. Even a firmware change to CA policy does not automatically rotate valid existing identity. Certificate replacement is an explicit migration. See the ESP32 README's state provisioning section.

The historical assurances below that this authority trusts “only the hub” are too strong. It covers other `.local` hosts and permitted private IP ranges. More seriously, the existing board issuer lacks an EKU purpose restriction: disposable legacy-chain tests accepted unrelated S/MIME and Windows code-signing certificates with a stolen issuer key. This is a capability finding, not evidence of compromise. Newly generated roots/issuers now restrict purpose to TLS server authentication, but existing roots and issuers are **not** replaced by flashing firmware. Removing/replacing installed device trust requires a deliberate migration; simply adding a new root while leaving the old one trusted retains the old risk.

The actual public certificate from `192.168.1.171:443` passes chain/IP checks against its downloaded public CA. That does not independently authenticate the download. Verify the **downloaded certificate's** full SHA-256 fingerprint using a trusted tool against trusted USB serial output; matching a fingerprint displayed on an unauthenticated page alone is insufficient. OLED fingerprints are abbreviated. The trust page now explains this.

New issuance fails on missing entropy, checks flush/close failures, and refuses to silently replace partially missing certificate state. Restoring incomplete state or explicitly replacing the authority is now required; automatic migration from an old unlimited authority also requires deliberate replacement. The board still permits state formatting after a mount failure. Current build configuration has flash encryption/secure boot disabled; actual hardware eFuse protection was not inspected. No installed trust, live certificates or hardware security fuses were changed by this audit.

See [the full certificate audit](server-cpp/CERTIFICATE-AUDIT.md) for attack prerequisites, tested constraints, residual risks and migration requirements. The 3 October device inventory and fingerprints below are historical; they do not describe this S3 board.

What happened on 3 October 2026, what to do on each device, how to check for trouble, and how to keep this manageable from here on. Written for the person who owns the hub and the devices; no background assumed.

Every fact in this file was re-checked against this Mac and the code on 3 October at 14:40. Where something is known only from reading, or was not tried, it says so.

## The short version

To reach the hub over HTTPS from a phone, each device installs a small file: the hub's own **certificate authority**. A device that trusts an authority accepts any certificate that authority signs.

- **The flaw.** The first authority the hub made could sign for *any* website, and the hub kept its private key on disk. Anyone who copied that key could have posed as any site to a device that trusted it.
- **The fix, done the same day.** The hub now makes an authority that can vouch only for the hub's own names and private-network addresses, and the key that could sign for anything is no longer stored anywhere.
- **What is left is on the devices.** The old authority must be removed from every device that installed it. Nothing on the server can do that for you.
- **Found while checking:** this Mac already trusts another home-made authority with the same weakness, from a developer tool called mkcert, since July 2025. See "Other authorities on this Mac".

Status at 14:40 on 3 October:

| Device | Old authority | New authority |
|---|---|---|
| This Mac | In the System keychain, set to deny for every use (checked). Not yet deleted. | **Not needed**: this Mac uses `http://localhost:4321`, which needs no authority (added 3 Oct, evening) |
| iPhone | Removed on 3 October (you confirmed); no mkcert profile was there either | Not installed |
| Windows laptop | Never had it | Not installed |
| The hub's server | The one running since this morning is **still presenting the old certificate** (checked) | Takes effect when it is restarted |

## Do these now

- [ ] **Mac:** stop the running server and start it again: `cd hub && HOST=0.0.0.0 npm start`. It will print the new fingerprint. On this Mac itself, use `http://localhost:4321` from now on: it needs no authority, so there is nothing to install here.
- [ ] **iPhone:** Settings → General → VPN & Device Management → "Hub local authority" → Remove Profile.
- [ ] **iPhone:** Settings → Wi-Fi → the (i) beside your network → Configure Proxy is "Off".
- [ ] **Each *other* device that should use the hub** (the iPhone, the Windows laptop): install the new authority (steps per system below), comparing the fingerprint first. On the iPhone this is the first real trial of the new certificates; if Safari still warns after the last step, stop and do not tap through the warning.
- [ ] **Mac:** delete "Hub local authority" from the System keychain when convenient. It is already harmless; everything worth knowing about it is recorded below.
- [ ] **iPhone:** in the same profile list, look for one named "mkcert kabdellah@Khalils-MacBook-Air.local" and remove it if present (see "Other authorities on this Mac").
- [ ] **Decide about mkcert on the Mac** (below).

## What happened, with times

Times are local to this Mac (UTC−4), with UTC in brackets.

| When | What | How this is known |
|---|---|---|
| 3 Oct, 04:31 (08:31) | First authority made. Name: **Hub local authority**. No limit on what it could sign; its key saved as `~/.config/hub/ca-key.pem`, readable by your account only. | The certificate's start date (the hub dates it one day back) |
| 04:41 (08:41) | iPhone paired with the hub. | The hub's list of devices |
| some time after 04:31 | The authority installed on the iPhone and this Mac. | You said so; the exact time is not recorded |
| during the day | A code review found the flaw (`REVIEW.md`, finding 17). | |
| 14:21 (18:21) | New authority made; the old key deleted. Name: **Hub authority (this hub only)**. | File times, and the certificate's start date |

The old key existed for 9 hours 50 minutes.

**The two authorities, for telling them apart on a device:**

| | Old (remove) | New (install) |
|---|---|---|
| Name | Hub local authority | Hub authority (this hub only) |
| Made | 3 Oct 2026, 04:31 | 3 Oct 2026, 14:21 |
| Ends | 30 Sep 2036 | 30 Sep 2036 |
| Limits on what it may sign | none | yes (listed below) |
| SHA-256 | `50:BA:19:8F:B2:B5:2A:1F:E0:62:3C:AD:2A:E4:ED:61:1B:DA:E5:4E:6C:62:56:B6:D3:9F:E2:9D:A0:20:76:B2` | `4B:0E:73:8A:C4:29:81:D2:12:62:17:B3:1B:9B:1E:75:95:87:17:6F:21:49:9B:A9:97:2D:A6:56:AE:A5:59:01` |
| SHA-1 (Windows calls this the "Thumbprint") | `0E:3F:FF:38:4E:2F:7B:86:10:F1:BD:FB:51:47:06:25:AF:1D:9C:BE` | `DA:C3:5B:DC:9F:0B:2D:5B:AC:A5:B9:19:7C:FD:7F:FA:0C:CA:B8:F3` |

Some systems show a fingerprint without the colons, in lower case, or in groups; the characters are what count. If the hub ever makes another authority (`--new-authority`, or a new state folder), these values change, and the server prints the new SHA-256 when it starts.

## Was anything compromised?

**What an attack would have needed,** inside those ten hours: a copy of the key file from this Mac, *and* a position on the same network as the iPhone or the Mac to intercept its traffic.

**What was checked on this Mac** (read-only):

| Question | Finding |
|---|---|
| Is the old key still on disk? | No. |
| Could a backup hold a copy? | No backup was found. Time Machine has no destination configured, and none of the common backup tools (Backblaze, Arq, CrashPlan, Carbon Copy Cloner and the like) is installed or running. |
| Is the state folder synced anywhere? | No. It is a real folder at `~/.config/hub`, not a link. There is no iCloud Drive folder. There is a `~/OneDrive` folder, but the state folder is not inside it, and OneDrive is not running (the app is no longer in Applications). |
| Is it kept in git (as some people keep their settings)? | No. Neither the state folder, `~/.config`, nor the home folder is a repository, and the key was never in this project. |
| Could the server have handed it out? | No. The state folder is never inside what is served, and requests that try to climb out of the served folder are refused (the server's test covers this). |
| Who is paired with the hub? | One device, "iPhone", paired 04:41. Nothing unknown. |
| Does the Mac still trust the old authority? | No. All ten of its trust entries are set to deny. |
| Did this session ever display the key? | No. Only file names, sizes and public certificates were printed. |

**What cannot be checked.**

- I know of no record, on macOS or iOS, of which certificates were accepted for which sites, so nothing would show a forged certificate having been used. I also could not read the Mac's system log from here (the query was refused). You can look yourself with the command below; I expect it to show nothing useful either way, because routine successful checks are not logged in detail.
  ```
  log show --last 12h --predicate 'process == "trustd"' --style compact | grep -i "hub"
  ```
- Nothing on the iPhone can be inspected from here.

So absence cannot be proven. What can be said:

- For the Mac itself, whoever could read that key already had access to your account. That would be a bigger problem, and not one this flaw caused.
- For the iPhone, it would take that same access to the Mac *plus* someone intercepting the phone on your network during those ten hours: a targeted attack, not an accident.

**Warning signs that would change this assessment:** a configuration profile or VPN on the iPhone that you did not install; a proxy set on your Wi-Fi network; an unknown device under "devices…" in the hub's settings; a certificate with custom trust on the Mac that you do not recognise (the next section lists the three that exist today).

**If you want certainty rather than likelihood:** change the passwords of accounts you signed into on the iPhone over Wi-Fi on 3 October and sign out their other sessions. The findings above do not call for it.

## Other authorities on this Mac

Three certificates on this Mac have had their trust changed by hand. One is the hub's old authority, covered above. The other two were found while checking:

**mkcert development CA** ("mkcert kabdellah@Khalils-MacBook-Air.local"). This is the same kind of thing as the hub's old authority, and it carries the same risk.

- Made 20 July 2025 by the developer tool `mkcert` (`/opt/homebrew/bin/mkcert`, version 1.4.4); ends 20 July 2035.
- In the System keychain, trusted as a root for web connections for the whole Mac.
- No limits on what it may sign.
- Its private key is on disk: `~/Library/Application Support/mkcert/rootCA-key.pem`, readable by your account only.
- mkcert's own documentation says of that file that it "gives complete power to intercept secure requests from your machine".

**Where it came from and where it has been used** (traced on 3 October from Homebrew's install record, file dates, certificates on disk, and the agents' own logs; times local):

| When | What happened | Who ran it |
|---|---|---|
| 20 Jul 2025, 06:34 | `brew install mkcert`, `mkcert -install`, then `mkcert localhost` in `~/dev/archive-spotify/client`. Spotify would only accept an `https` redirect address. | **GitHub Copilot Chat in agent mode** (a Claude Sonnet model), in the archive-spotify workspace. You confirmed each command. |
| 20 Jul 2025, 13:16 and 13:51 | `mkcert 127.0.0.1`; later `mkcert -install` again and `mkcert 127.0.0.1 localhost`. | The same chat, confirmed by you. |
| 29 Sep 2026, 08:03 to 08:11 | In the OSL project (`~/dev/osl-social-library-pwa-fastroute`), a script `scripts/cert.mjs` was written that calls mkcert and copies the *public* `rootCA.pem` into `certs/` for phones to download. A certificate was made at 08:11. | The script was written by **Claude Code** (the commit is co-authored by it). Its log does not show it running `npm run cert`, so that was probably you. |
| 29 Sep 2026, 08:16 | You reported the iPhone could not download `ca.pem`. The agent's answer was to AirDrop `rootCA.pem` to the iPhone and turn on full trust for "the mkcert root". | **Whether you did that is not recorded.** |
| 3 Oct 2026 | This session ran `mkcert -help`, `-version` and `-CAROOT`, and read the key file once to compute its fingerprint for the searches below. Its contents were never displayed. | Claude Code |

**What the searches found:**

- **The private key was never committed.** Its exact contents were looked for in the object store of all 78 git repositories on this Mac: not present in any.
- **No copy of the key** exists in `~/dev`, Documents, Desktop, Downloads or `~/OneDrive` (every file of the same size was compared).
- **No project refers to the key file.** The OSL script uses only the public certificate.
- **Certificates it issued, on disk:** six files in `~/dev/archive-spotify` (July 2025) and three in the OSL folder's `certs/` (September 2026). All are ignored by git; none was ever committed.
- **In git history:** only the OSL `fastroute` branch mentions mkcert (its README and the script), and that branch exists on this Mac only; it has not been pushed.
- **Other agents:** nothing about mkcert in the logs of Codex, opencode or Cursor's own agent. Claude Code's logs only go back to 25 September 2026, so July 2025 is known from the Copilot chat alone.

**What could not be checked:** repositories that exist only on GitHub and not on this Mac (the GitHub command-line tool is not installed here; GitHub's own code search for `mkcert` and `PRIVATE KEY` across your account would cover it). The file's "last read" time (11 June 2026) is not a reliable sign of use: macOS does not update it on every read, and the September certificate was made after it.

**The one thing to check by hand: the iPhone.** Settings → General → VPN & Device Management. If a profile named "mkcert kabdellah@Khalils-MacBook-Air.local" is there, the phone trusts an unlimited authority whose key has sat on this Mac since July 2025. Remove it.

**What to do about it on the Mac.** If you no longer need it for local development: `mkcert -uninstall` takes it out of the trust stores, and deleting the folder above removes the key. The archive-spotify and OSL certificates stop being trusted when you do, which only matters if you still run those projects over HTTPS. If you do still use it, keeping it is the trade its users accept; it is a decision rather than an oversight once you know it is there.

**nac.temple.edu.** Trusted for Wi-Fi login only (the "EAP" use), not for websites. This is what joining a campus network usually leaves behind, and it cannot be used to pose as a site.

## What the new authority can and cannot do

Certificates are now a chain of three, all in the state folder (`~/.config/hub`):

| File | What it is | Secret? |
|---|---|---|
| `ca.pem` | The authority a device installs. Its private key was used once, to sign the issuer, and was never written to disk. | No. Public. |
| `issuer.pem`, `issuer-key.pem` | The only thing the authority ever signed. It signs the server's certificates. | **`issuer-key.pem` is secret.** |
| `cert.pem`, `key.pem` | What the server presents. Re-made when the server starts, if the names it covers have changed or fewer than 30 days remain. | `key.pem` is secret. |

Both the authority and the issuer carry *name constraints*, marked critical, so software must either enforce them or refuse the certificate. One made since 19 October 2026 may vouch for `learner-servr.local` only (see the top of this file). The one made on 3 October, described here, may vouch only for:

- names ending in `.local`, and `localhost`
- this Mac's own host name as it was when the authority was made: `khalils-air.fios-router.home` (`issuer.zones` holds the list)
- addresses in the ranges reserved for private networks: 127.x, 10.x, 172.16 to 172.31, 192.168.x, 169.254.x, and 100.64 to 100.127

On 3 October the server's certificate covered `localhost`, `khalils-macbook-air.local`, `khalils-air.fios-router.home`, `hub.local`, `192.168.1.152` and `127.0.0.1`.

**What was tested, on this Mac, with your real certificates as deployed:**

| Test | LibreSSL | Apple's checker |
|---|---|---|
| The server's certificate, under the new authority | accepted | accepted, as `localhost`, `khalils-macbook-air.local`, `hub.local` and `192.168.1.152`; refused as `example.com` |
| A certificate for `example.com`, forged with the kept key | refused | refused |
| A certificate for a public address, forged with the kept key | refused | refused |
| A certificate forged through a further authority (on a test copy) | refused | refused |
| Control: the same forgery under an authority with no limits (test copy) | not run | **accepted**, which is what the old authority allowed |

The forged files were deleted afterwards. On a test copy made by the same code, the server was also started with the new chain and answered over HTTPS to a client trusting only the new authority.

**Not tested:** the iPhone, Windows, Android, Firefox. Two things carry over without relying on them. First, the only signing key that exists is the issuer's, and a limit on an issuer is the ordinary, long-supported case. Second, the limit is marked critical, so a program that did not understand it would have to refuse the hub's certificate outright, which fails safe: the worst outcome on such a device is that the hub does not open.

**Worst case now.** Someone who copies `issuer-key.pem` and is on the same network as one of your devices can pose as the hub, or as another device at a `.local` name or a private address on that network (a router's settings page, a printer). That is true on any network that uses private addresses, which includes most public Wi-Fi. They cannot pose as a website.

## Do you want this at all?

The authority exists for one reason: browsers only allow certain features on a connection they consider secure. If the phone does not need those, nothing has to be installed on any device.

| Option | Installed on devices | What works | What you give up | What you take on |
|---|---|---|---|---|
| **1. This computer only** (plain `npm start`) | Nothing | Everything, on the laptop itself: a browser treats `localhost` as secure | The phone cannot connect at all | Nothing |
| **2. Network without HTTPS** (`HUB_INSECURE_HTTP=1 HOST=0.0.0.0 npm start`) | Nothing | Reading, notes and highlights from the phone while it is on the same Wi-Fi; copies kept while the page stays open | Opening the reader with the server off, the home-screen app, encrypting the copies on the phone, folder locks. And anyone on that Wi-Fi can read and change what is sent, including the pairing token | Exposure on the network instead of on the device. Reasonable only on a network you fully control. *From reading the code; this mode was not tried.* |
| **3. The hub's own authority, limited** (what is built now) | One small authority per device, except the hub's own computer, which uses `http://localhost` and needs none | Everything | Nothing | The upkeep in this document. Worst case as described above |
| **4. A publicly trusted certificate** | No authority. Either the Tailscale app on each device, or a domain name you own | Everything | Some independence: it relies on an outside service, and the hub's name appears in public certificate logs | *Not built or tested.* Would need work in the server and some setup |

My reading: with the fix, option 3's risk is small and bounded, and it is the only one that works today with every feature. If you would rather have *no* authority of your own on devices you also use for work, option 4 is the way to keep full function; option 1 or 2 is the way to keep it simple.

**About a switch in the interface.** Two different things could be switched, and it helps to keep them apart:

- *The server side can be switched off:* stop listening on the network, and delete the certificates from the state folder. Today that is done by starting without `HOST=0.0.0.0`; it could be a control in the reader's settings on the hub's own machine.
- *The device side cannot be switched from the hub.* Once a device trusts an authority, only that device can remove it, by hand, in its own settings. A switch could show the steps for the device in front of you, and nothing more.

Neither is built. If you want one, the useful version is probably: "Network access: off / on" plus "Retire this hub's authority", which deletes the certificates, makes a fresh authority on next use, and lists the removal steps per device.

## Each system: check, remove, install

Menu names vary a little between versions. What was actually done or run in this session: the Mac's Terminal commands, and the removal you did on the Mac. **The install steps for the new authority have not been carried out on any device yet. The Windows, Android and Linux steps are the standard procedures and were not tried here.**

Always compare the fingerprint before installing. The server prints the SHA-256 when it starts, and the hub's `/trust` page shows what the device received; they must match the table above.

**Why the hub's own printout is the one to trust (review, 23; 9 October 2026).** Until the authority is installed, the trust page and the file come over a connection that is not encrypted yet, so someone on the same network could swap both the file and the fingerprint the page shows. What they cannot change is what the hub printed on its own terminal (or the board's screen). Since 9 October the hub prints the trust page's addresses on this network and the fingerprint together, in one block, and the trust page says this in its first step. The way that does not use the network at all: copy `ca.pem` from the hub's state folder (`~/.config/hub/ca.pem`) to the device directly, by AirDrop, a cable or a USB stick, and install that; it is the same file as `hub-ca.crt`. Nothing about the authority, the certificates or the devices that already trust them changed.

### iPhone and iPad

**See what is installed:** Settings → General → VPN & Device Management. Anything under "Configuration Profile" was added by hand. Settings → General → About → Certificate Trust Settings lists the authorities given full trust.

**Remove:** Settings → General → VPN & Device Management → the profile → Remove Profile.

**Install the new one:**
1. In Safari open `http://<the hub's address>:4321/` and follow the page to download `hub-ca.crt`; allow the profile.
2. Settings → General → VPN & Device Management → "Hub authority (this hub only)" → Install.
3. Settings → General → About → Certificate Trust Settings → switch on "Hub authority (this hub only)".
4. Open the reader over `https://`. No warning means it worked. A warning means stop: do not continue past it.

### Mac

**See what is installed** (these were run here; the first prints the SHA-256 without colons):

```
security find-certificate -a -c "Hub" -Z /Library/Keychains/System.keychain ~/Library/Keychains/login.keychain-db | grep -E "SHA-256|labl"
security dump-trust-settings -d     # certificates with trust changed for the whole Mac
security dump-trust-settings        # and for your user
```

A certificate in the System or login keychain set to "Always Trust" is accepted for websites just as a built-in one is. "System Roots" is Apple's own list; nothing can be added to it.

**Remove:** Keychain Access → System → Certificates → select it → delete (it asks for your password). "Never Trust" has the same effect while it stays.

**Install the new one** (only for a Mac that is *not* the one running the hub; on the hub's own Mac, open `http://localhost:4321` and install nothing):
1. In Keychain Access choose File → Import Items, press Cmd+Shift+G, enter `~/.config/hub/ca.pem`, and import it into the login keychain. (On a different Mac, download `hub-ca.crt` from the hub's `/trust` page and open it instead.)
2. Double-click "Hub authority (this hub only)" → Trust → set "Secure Sockets Layer (SSL)" to Always Trust. That one setting is enough and is narrower than the switch at the top.

The same from Terminal, if you prefer (not run here; it asks for your password):

```
security add-trusted-cert -r trustRoot -p ssl -p basic -k ~/Library/Keychains/login.keychain-db ~/.config/hub/ca.pem
```

**Confirm it is the limited one:**

```
security find-certificate -c "Hub authority" -p | openssl x509 -noout -text | grep -A10 "Name Constraints"
```

**Firefox** keeps its own list on every system: Settings → Privacy & Security → Certificates → View Certificates → Authorities (Import to add; select and Delete or Distrust to remove).

### Windows 10 and 11

**See what is installed:** press Win+R, run `certmgr.msc`, open Trusted Root Certification Authorities → Certificates. That is your user's list. Or in PowerShell:

```
Get-ChildItem Cert:\CurrentUser\Root | Where-Object Subject -like "*Hub*" | Format-List Subject, NotBefore, NotAfter, Thumbprint
```

**Remove:** in `certmgr.msc`, right-click the certificate → Delete.

**Install the new one:**
1. Download `hub-ca.crt` from the hub's `/trust` page and open it.
2. Install Certificate → **Current User** → "Place all certificates in the following store" → Trusted Root Certification Authorities → Finish.
3. Windows shows a warning with a **Thumbprint**: that is the SHA-1 value in the table above, usually written without the colons. Compare it before pressing Yes.
4. Open the reader over `https://` in Edge or Chrome. No warning means it worked. If it warns, stop and note the exact message: it would mean Windows treats the limit differently from what was tested here.

Edge and Chrome use this list. Firefox uses its own (above).

**Antivirus.** Windows includes Microsoft Defender, which is on unless something turned it off. Open Windows Security → Virus & threat protection and confirm real-time protection is on, and keep Windows Update current. That is enough for this purpose.

### Android

**See what is installed:** Settings → Security (or "Security & privacy") → More security settings → Encryption & credentials → Trusted credentials → the **User** tab. Everything there was added by hand.

**Remove:** tap it → Remove. (Or "Clear credentials" for all of them.)

**Install the new one:** Encryption & credentials → Install a certificate → CA certificate → "Install anyway" → choose `hub-ca.crt` from Downloads.

Android then typically shows a standing notice that the network "may be monitored". That is its warning for any authority added by hand, and it is a fair description of what an unlimited one could do; with this one the limit applies.

### Linux

**Chrome:** Settings → Privacy and security → Security → Manage certificates → Authorities. **Firefox:** as above.

## Checklists from here on

**Before installing any authority on a device (this hub's or anyone's)**
- [ ] I know which machine made it and I am looking at that machine's own printout of the fingerprint.
- [ ] The fingerprint on the device matches, all of it.
- [ ] I am on a network I trust while doing this: the file travels unencrypted (`REVIEW.md`, finding 23).
- [ ] I know whether it has limits. One without limits can vouch for any site.
- [ ] It is recorded in the table below.

**Adding a device to the hub**
- [ ] Install the authority (above). Pair with a code from "devices…".
- [ ] Add the device to the table below.

**Every few months, and after anything odd**
- [ ] Each device: list the authorities added by hand (commands and menus above). Only expected ones are there.
- [ ] Hub → settings → "devices…": only devices you recognise. Remove the rest.
- [ ] `ls -l ~/.config/hub`: `issuer-key.pem`, `key.pem` and `devices.json` are readable by you only (`-rw-------`). They were on 3 October.
- [ ] The state folder is not inside a synced or shared folder, and you know which backups include it.

**If the Mac is lost, sold, repaired by someone else, or you suspect it**
- [ ] Remove the hub's authority from every device (it cannot be done from the hub).
- [ ] On the new or cleaned machine: `server-cpp/hubd --new-authority`, then install the new one on each device.
- [ ] Remove every paired device and pair again.

**Retiring the hub, or going back to "this computer only"**
- [ ] Remove the authority from every device.
- [ ] Delete `ca.pem`, `issuer.pem`, `issuer-key.pem`, `issuer.zones`, `cert.pem`, `key.pem` and `cert.names` from the state folder.

**Before the end of September 2036**
- [ ] The issuer ends on 29 September 2036 and the authority a day later. Make a new authority before then and install it on each device.

### Where authorities of your own are installed

Keep this up to date; it is the list to work through when something changes.

| Device | Authority | Installed | Removed |
|---|---|---|---|
| Mac (this one) | Hub local authority (old, no limits) | 3 Oct 2026 | set to deny 3 Oct; not yet deleted |
| iPhone | Hub local authority (old, no limits) | 3 Oct 2026 | removed 3 Oct 2026 |
| Mac (this one) | mkcert development CA (no limits) | 20 Jul 2025 | decide |
| iPhone | mkcert development CA (no limits) | never installed (checked 3 Oct 2026: no such profile) | |
| Mac (this one) | Hub authority (this hub only) | | |
| iPhone | Hub authority (this hub only) | | |
| Windows laptop | Hub authority (this hub only) | | |

## Server commands

```
cd hub && npm run start:network        # start on the network; prints the fingerprint (and a pairing code, if no device is paired yet)
cd hub && npm run cert                 # make or renew certificates, print the fingerprint, stop
cd hub && npm run cert:new-authority   # replace the authority; every device then installs the new one
cd hub && npm run suite:computer -- thinkpad ~/Desktop/thinkpad-hub   # a certificate for another computer's own name (top of this file)
cd hub && npm run suite:check          # is what is in the hub's folder right? reads only, changes nothing
openssl x509 -in ~/.config/hub/ca.pem -noout -subject -enddate -fingerprint -sha256
openssl x509 -in ~/.config/hub/ca.pem -noout -text | grep -A10 "Name Constraints"
```

A name of your own (not `.local`) has to be known when the authority is made: `server-cpp/hubd --new-authority --allow-host hub.example.org`. A name or address the issuer may not vouch for is left out of the server's certificate and reported at start-up.

## Resources

Each link was opened on 3 October 2026 and is the page its title says.

- Apple: [Trust manually installed certificate profiles in iOS, iPadOS, and visionOS](https://support.apple.com/en-us/102390)
- Apple: [Install or remove configuration profiles on iPhone](https://support.apple.com/guide/iphone/install-or-remove-configuration-profiles-iph6c493b19/ios)
- Apple: [Change the trust settings of a certificate in Keychain Access on Mac](https://support.apple.com/guide/keychain-access/change-the-trust-settings-of-a-certificate-kyca11871/mac)
- Microsoft: [How to view certificates with the MMC snap-in](https://learn.microsoft.com/en-us/dotnet/framework/wcf/feature-details/how-to-view-certificates-with-the-mmc-snap-in)
- Microsoft: [Stay protected with the Windows Security app](https://support.microsoft.com/en-us/windows/stay-protected-with-the-windows-security-app-2ae0363d-0ada-c064-8b56-6a39afb6a963)
- Google: [Add & remove certificates (Pixel)](https://support.google.com/pixelphone/answer/2844832)
- mkcert: [its documentation](https://github.com/FiloSottile/mkcert), including the warning about `rootCA-key.pem` quoted above
- The standard that defines name constraints: [RFC 5280, section 4.2.1.10](https://www.rfc-editor.org/rfc/rfc5280#section-4.2.1.10)
- For option 4: [Tailscale, Enabling HTTPS](https://tailscale.com/kb/1153/enabling-https) and [Let's Encrypt, Challenge Types](https://letsencrypt.org/docs/challenge-types/) (the DNS challenge is the one that suits a server only reachable at home)

The background, as lessons: `data/docs/09-network-security/` (what a certificate and an authority are, the case study, who can reach a server, and a routine for keeping watch).

In this repository: `REVIEW.md` (findings 17 and 23), `server-cpp/API.md` ("Security", point 2), `server-cpp/src/secure.hpp` (how the certificates are made), and the hub's own `/trust` page.
