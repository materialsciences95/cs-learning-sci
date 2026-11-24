# Running the hub on Windows (and on a Raspberry Pi)

The hub's server, `hubd`, was written on a Mac. This file is what was prepared so it can be built and run on Windows, what has and has not been tried, and what to check on the first build.

**Status, 3 October 2026: built and run on Windows 11** (MSYS2 UCRT64, gcc 16.1, mbedTLS 3.6.6). The Windows code was written on a Mac; on its first Windows build it compiled without changes and all 144 server checks pass. What did need fixing was around it: line endings (`.gitattributes`) and the test script. The checklist below records what was tried. Not yet tried: a second device connecting, and the Raspberry Pi.

## What was prepared

| Piece | What it is | Tried? |
|---|---|---|
| `server-cpp/src/platform.hpp` | Everything that differs between systems, in one file: sockets, folders, links, disk space, network addresses, the state folder. Each function has a POSIX half and a Windows half. | Both halves: yes |
| `server-cpp/Makefile` | A Windows branch: links the Windows network libraries, makes one self-contained `hubd.exe`, attaches a manifest so file names are UTF-8. | yes |
| The network name (`sys::announce` in `platform.hpp`, 19 October 2026) | Announces `learner-servr.local` on the home network when the hub listens beyond the machine: `DnsServiceRegister` (Windows 10 1809 and later) registers the service `Learner-servr._https._tcp.local` on the host `learner-servr.local`, at the first address of an interface that is up and takes multicast, and again when the addresses change. The Makefile now links `dnsapi`. | **No: not built, not run.** Written on the Mac against MinGW-w64's `windns.h`. First build: `make` in UCRT64, then `npm run start:network:win`; look for `name: announced learner-servr.local at …`, and from another device open `http://learner-servr.local:4321/trust`. If Windows announces the service but not the host name, say so: the fallback is to name the PC `learner-servr`. A PC so named answers to `learner-servr.local` whenever it is on, hub or not, so the Mac's hub cannot have the name while that PC is on the network (`REVIEW.md` 117); and this half reports a conflict only as "Windows error N", without the Mac's retry (not built or tried) |
| `server-cpp/windows/` | That manifest. | yes |
| `hub/suite.mjs` (10 November 2026) | `npm run suite:computer:win -- <label> <folder>`: a certificate for another computer's own name, signed with `openssl` from this hub's issuer (`CERTIFICATES.md`, top). Node only, nothing of MSYS2's but an `openssl` on the PATH (`OPENSSL=<path>` for another, e.g. Git's). The key's file mode means nothing on Windows: the folder is as private as where it is put. | **No: not run on Windows.** It is run on the computer that runs the hub, the Mac so far |
| Path checks | On Windows, a path part is refused if it names a device (`CON`, `NUL`…), ends in a dot or space, or contains `:`. On every system, `notes` and `node_modules` are now matched whatever their letter case. | yes |
| Long names | Windows opens no path over 259 characters, the served folder included. An upload that would be longer is refused by name (400, "the name is too long for this system") and the rest of the folder carries on; before, the refusal was lost and the page reported the server as unreachable. **Since 9 October 2026** such a name is shortened instead (its beginning, `~`, six hex digits, its extension), the same way each time, and the reader lists it by the name it was given (`API.md`, upload); 400 only if even that does not fit. Built and tested on Linux, where the limit is 255 bytes a part and the same code shortens; not yet built or tried on Windows. Turning on Windows' own long paths (a manifest setting and a registry switch) was not tried: whether every file call `hubd.exe` makes would honour it is not known. | yes: built, and an upload of 17 files with one over-long name tried on a scratch folder. Contract tests pass |
| Anchors and books | the engine's `marginalia-anchor.hpp` (from `hub/node_modules/`, since 22 October 2026), `src/zip.hpp`, `src/epub.hpp`: standard C++ only, nothing system-specific. | Windows: built without warnings, 166 contract requests pass. Not yet built on macOS, Linux or for the board |
| `hub/start.mjs` | The launcher, in Node, so starting the hub is the same on every system. On Windows it finds the compiler in MSYS2. | yes |
| npm scripts ending `:win` | The same scripts, for Windows. | They refuse to run on a Mac, as intended |
| `server-cpp/test/contract.sh` | No longer uses a macOS-only form of `sed`. On Windows it compares paths in their Windows form (`C:/...`) and uses `python` when `python3` is only the Microsoft Store's placeholder. | On Windows: yes. Not re-run on macOS since |
| `.gitattributes` | Text files are checked out with LF endings on every system. Windows git would otherwise give the shell scripts, the Makefile and the recorded answers CR LF endings, which breaks them. | yes |

Not needed on Windows, and unchanged: the reader itself (`hub/`), which is a web page.

## Setting up a Windows machine

1. **Install [MSYS2](https://www.msys2.org/)** with its default location, `C:\msys64` (`winget install MSYS2.MSYS2` does that). It provides the compiler, `make` and `bash`. (Installed somewhere else: set the environment variable `MSYS2_ROOT` to that folder.)
2. **Open the "MSYS2 UCRT64" shell** from the Start menu and install the tools:
   ```
   pacman -S --needed make mingw-w64-ucrt-x86_64-gcc mingw-w64-ucrt-x86_64-mbedtls
   ```
   The encryption library there is version 3.6, which is what the server needs.
3. **Install [Node.js](https://nodejs.org/)** (the ordinary Windows installer) and git.
4. **Get the project** and, in PowerShell or the Windows terminal:
   ```
   cd cs-learning\hub
   npm install
   npm run start:win
   ```
   The first run builds `server-cpp\hubd.exe` and makes `data\` from `sample\`. Then open `http://localhost:4321`.

Windows will ask whether to allow `hubd.exe` through the firewall the first time it listens on the network (`npm run start:network:win`). Allow it for **private** networks only.

That permission belongs to the program at that path: `server-cpp\hubd.exe` keeps it when it is built again, and no other program has it. The copy built apart, `server-cpp\build\hubd-own.exe`, is another program: run on the network (to try a change from a phone while the hub itself stays running), it is not reachable from other devices until it is allowed too. Windows does not always ask. In a PowerShell opened **as administrator**, with the path of this folder on your machine:

```
New-NetFirewallRule -DisplayName "hubd-own (scratch)" -Direction Inbound -Program "C:\Users\<you>\csprojects\cs-learning\server-cpp\build\hubd-own.exe" -Action Allow -Profile Private
```

Or allow the ports and not the program, whatever is listening on them (4400 is the hub, 4396 the scratch one):

```
New-NetFirewallRule -DisplayName "hub ports 4396, 4400" -Direction Inbound -Protocol TCP -LocalPort 4396,4400 -Action Allow -Profile Private
```

To take either away again: `Remove-NetFirewallRule -DisplayName "<the name above>"`. To see what is allowed: `Get-NetFirewallApplicationFilter | Where-Object Program -like '*hubd*'`. Both rules are for private networks only; the network the machine is on has to be marked private (`Get-NetConnectionProfile`).

## The same commands on every system

From `hub/`. On Windows add `:win`; on macOS, Linux and Raspberry Pi OS use them as they are.

| macOS, Linux, Raspberry Pi | Windows | What it does |
|---|---|---|
| `npm start` | `npm run start:win` | This computer only |
| `npm run start:network` | `npm run start:network:win` | The network, over HTTPS, with pairing |
| `npm run start:network:insecure` | `npm run start:network:insecure:win` | The network without encryption |
| `npm run start:https-local` | `npm run start:https-local:win` | HTTPS even on this computer |
| `npm run start:pair-local` | `npm run start:pair-local:win` | This computer's own browser must pair too |
| `npm run start:scratch` | `npm run start:scratch:win` | The scratch workspace on port 4396 |
| `npm run cert` | `npm run cert:win` | Make or renew certificates, print the fingerprint |
| `npm run cert:new-authority` | `npm run cert:new-authority:win` | Replace the authority |
| `npm run build` | `npm run build:win` | Build the server |
| `npm test` | `npm run test:win` | The server's 144 checks |
| `npm run add-folder -- <path>` | `npm run add-folder:win -- <path>` | Show a folder of this computer in the workspace where it is, without copying it (read-only); `remove-folder -- <name>` stops, `folders` lists them |
| `npm run test:own` | `npm run test:own:win` | The same checks on a copy of the server built apart (`server-cpp/build/hubd-own`), for when the hub is running: Windows will not replace a running `hubd.exe`, so the ordinary build fails then |

The `:win` scripts do one extra thing: they put MSYS2's folders on the path for that run, so the build tools are found. Settings such as `PORT` are environment variables on every system; in PowerShell that is `$env:PORT = "4400"; npm run start:win`.

## First build: what to check, in order

Each line proves one piece. Stop at the first that fails; the error will point into `platform.hpp` or the Makefile.

- [x] `npm run build:win` produces `server-cpp\hubd.exe` with no errors. (Compiler errors here will be in the Windows half of `platform.hpp`: fix and repeat.)
- [x] `npm run start:win` prints the address and stays running. `http://localhost:4321` shows the reader. (Sockets, listening.) Tried as `start:scratch:win`, with requests rather than a browser.
- [x] The file list shows the documents, and opening one works. (Folder reading, file sending.)
- [x] Write a note; `data\notes\notes.json` changes on disk. (Saving: replacing a file that exists.)
- [x] Add a file with a name outside ASCII (for example `café.md`); it lists and opens. (The UTF-8 manifest.)
- [x] Change a file on disk; the reader notices within a second. (The watcher.)
- [x] Upload a folder, then remove it from its front page. (Creating and deleting folders.)
- [x] `npm run test:win`. It needs Python: the ordinary Windows one is enough (`bash` and `curl` come with MSYS2). All 144 answers match. A difference in a path with `\` in it means a path was not normalised to `/`.
- [x] `npm run start:network:win`: certificates are made, the fingerprint is printed, HTTPS by this machine's network address verifies against the authority, pairing works. (Network addresses, certificate files.) Tried with scratch state, from this machine.
- [ ] The same from another device, with the real state in `%APPDATA%\hub`, following `CERTIFICATES.md`. Windows will ask about the firewall here.
- [x] `http://localhost:4321` on the Windows machine itself still works with the network on, without any certificate.

## What is different on Windows

- **State folder:** `%APPDATA%\hub` (on macOS and Linux it is `~/.config/hub`). It holds the certificates and paired devices. Moving from the Mac, **do not copy it**: let Windows make its own authority, pair the devices again, and remove the Mac's authority from devices that will no longer use the Mac's hub.
- **File permissions:** the Mac build marks secret files readable by the owner only. Windows keeps a user's `AppData` private to that user already, so the Windows build does not change permissions.
- **Links:** a folder that is a link or junction to somewhere else is removed as a link and never followed when a folder is deleted.
- **Folders served where they are** (`npm run add-folder:win -- <path>`, or settings → "folders on this computer…" in the reader at `http://localhost:4321`): the hub makes a *junction* in the workspace, which any user may make without Developer Mode or admin rights, unlike a symbolic link. A junction can lead only to a folder on a disk of this computer (`C:\Users\you\Music`, `E:\Films`), not to a share on the network, and not to a whole drive (`E:\`): serve a folder on it. Written by hand in `sys::make_link` (`platform.hpp`), as `mklink /J` makes one.
- **Other hubs:** a Mac hub and a Windows hub can each be added to the other's reader as before.

## Raspberry Pi and other Linux

The Pi runs Linux, where the POSIX half of the code applies: the same code as macOS, already tested there. The ARM processor makes no difference to the source. Two things to know:

- **The encryption library must be version 3.** Check what the system offers with `apt-cache policy libmbedtls-dev`. If it shows 3.x, `sudo apt install build-essential libmbedtls-dev nodejs npm` is everything. If it shows 2.x (older Raspberry Pi OS releases), build mbedTLS 3.6 from its source first and point the Makefile at it with `make MBEDTLS=/path/to/it`, or run `make mbedtls` in `server-cpp/` (21 November 2026: clones 3.6.2 and builds it into `build/mbedtls`, which `make` then finds by itself; needs git and cmake).
- **Limits are chosen from the machine's memory:** under 1 GB gets the "small" profile, anything larger (a Pi 5) gets the same limits as a desktop.

Not yet tried on a Pi. The first-build checklist above applies, without the Windows-only lines.

## Still to do for Windows

- **23 November 2026: the build failed on the user's Windows machine** (`npm run test:own:win`, not the hub's computer): `enum { OUT, TAG, BODY }` in `script_hashes` (`hub.cpp`, there since 25 October), and `OUT` is a macro of the Windows headers. Renamed (`OUTSIDE`, `IN_TAG`, `IN_BODY`); built and the contract passed on Linux (509). **Not built on Windows since the fix**: the user is to run it again. Do not name anything `IN`, `OUT`, `ERROR`, `DELETE`, `interface`, `small`, `near` or `far` in the server: the Windows headers define them.
22 November 2026, step 8 (`REVIEW.md` 174), the reviews' leftovers: a file the hub reads is opened with `sys::open_read` (`server-cpp/src/platform.hpp`): on Windows `CreateFileA` sharing reading, writing **and deleting** (`FILE_SHARE_DELETE`), made a `FILE *` by `_open_osfhandle` and `_fdopen`, so a program renaming or removing a file while the index's pass hashes it, or while it is being sent, is not refused. `fs::Reader` takes it everywhere. Also `enum { OUT, … }` in `hub.cpp` (from `claude/new-system`) broke the Windows build, `windows.h` defining `OUT` as nothing: renamed. Compiled on Linux with MinGW-w64 (`x86_64-w64-mingw32-g++-posix -fsyntax-only`, no errors); **not built with MSYS2 UCRT64 or run**: to try, hash a large file (settings → the hub's index…, after clearing `.hub-index/`) and rename it in Explorer meanwhile.

22 November 2026, when a file was made on the hub's disk (`fs::born` in `server-cpp/src/fs.hpp`, `/api/files`' `"added"`, Organize's "Added" column): the Windows half (`GetFileAttributesExA`, its `ftCreationTime` made seconds since 1970) was compiled on Linux with MinGW-w64 (`x86_64-w64-mingw32-g++-posix`, every warning on: none) and **not run on Windows**. To try: `npm run test:own:win` (the contract's "files: when each was added" must say True: since the review of pull request 85 it requires `"added"` on every file where the disk keeps the time, Windows and macOS always, so a Windows half that gives nothing fails it; before, it said True with no `"added"` at all), and in the reader's Organize, the Added column filled for an uploaded file and sorting by it. A file written anew in its place (`replace=1`) may keep its old creation time on Windows (NTFS carries it over the rename) where Linux and macOS give the new one: `API.md`, `/api/files`.

3 November 2026, "Show on this device": the Windows half of `sys::reveal` (`explorer.exe /select,"<path>"` by `CreateProcessW`, no handles inherited, not waited for: its exit code says nothing) was compiled on Linux with MinGW-w64 (`x86_64-w64-mingw32-g++-posix`, every warning on, none given) and not run. To try: the item menu's "Show on this device" on a file and on a folder, in a folder served where it is too (a junction: Explorer should be shown the real folder), and a name with spaces.

21 October 2026, the document engine from its repository: `hub/start.mjs` used to start `npm.cmd` directly, which Node has refused since its 2024 security release (EINVAL without a shell), so `npm start` could never install the page's libraries itself on Windows. It now runs npm by Node from `npm_execpath` (what `npm start` sets), else `npm` through the shell. **Not run on Windows.** To try: `npm run start:win` after a pull that changes `hub/package-lock.json` should print npm's install line; `npm run engine:win` lists the engine's releases (it needs Git for Windows, and a git that can read `klyle-11/annotation-engine`: Git Credential Manager, which comes with it, signs in by browser the first time).

21 October 2026, folders served where they are: the Windows half (`sys::make_link`, a junction, and `sys::home_folder`) was compiled on Linux with MinGW-w64 (`x86_64-w64-mingw32-g++`, every warning on: none) and the whole server linked into `hubd.exe`, but **it has not been run on Windows**. To try: `npm run build:win`; `npm run add-folder:win -- C:\Users\<you>\Music` (a junction named `Music` appears in `data\`); open it in the reader; check that "folders on this computer…" lists it, that nothing can be uploaded into it, and that "stop showing" removes the junction and leaves the folder. `test/served.sh` checks all this on macOS and Linux and is skipped on Windows for now: its one hand-made symbolic link (a link out that must stay refused) needs extra rights there, or becomes a copy under MSYS2.

11 October 2026: portable socket error capture/reset classification and the TLS BIO EOF correction pass a UCRT64 loopback regression test (wire bytes, ordinary FIN, timeout, forced RST and rejected incomplete request body). POSIX helpers are implemented; Linux/macOS runtime validation was not performed for this follow-up.

10 October 2026, ESP32 review at `0f5b884`: the isolated `hubd-own.exe` built successfully. The 260-request contract comparison differed only on three missing font files (both `@fontsource` packages are absent locally); expected answers were left unchanged. The standalone links test skipped for lack of symbolic-link privileges. OLED clock/rendering and screen-transition tests compiled and passed with UCRT64; these are host tests, not a firmware build. See `server-cpp/esp32/REVIEW.md`, seventh round.

- A full session in a browser, and a second device (the last open line of the checklist).
- A packaged desktop app (Tauri) was the plan before this; it needed `hubd.exe` working first, which it now is.
- Installing as a service that starts with Windows.
- The certificate steps for Windows in `CERTIFICATES.md` are the standard procedure and also untried.

**21 November 2026 (`ORGANIZATION.md`, step 2): not built or tested on Windows.** The tags moved to a file of their own (`.hub.tags.json`, written under a temporary name and put in place with `secure::replace`, as every other file is) and `POST /api/tags` was added: plain C++ and files, nothing in `platform.hpp`. The file is read in binary mode and a `\r` before a line's end is trimmed, so a file edited on Windows still reads. Build and run `npm run test:own:win` there before relying on it.

**21 November 2026 (`ORGANIZATION.md`, step 3): not built or tested on Windows.** The cleaning of `"collections"` in `hub.json` keeps a group of tags (`tags`, `own`, `rule`, `except`, `keep`) and a sheet's rule and a collection's go through one function (`clean_rule`): plain C++ over cJSON, nothing in `platform.hpp`, no new file. Run `npm run test:own:win` there before relying on it.
