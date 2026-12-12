# The hub that keeps itself up to date (a Mac that stays on)

6 December 2026, asked: "If i have it running on a macos computer even when shut, can i have it also pull down updates from the claude/new-system or main branch and update itself, maybe reboot the server if it has to?" (`REVIEW.md` 265; `TODO.md`, "The hub keeps itself up to date").

One program, `hub/autoupdate.mjs`, runs the hub as `npm run start:network` does and looks at one branch of this repository's remote every five minutes. On the Mac a launch agent starts it when you log in and starts it again if it ever ends.

## Install, on the Mac

```
cd hub
npm run autoupdate:install        # follows claude/new-system
```

It sets the checkout up (`npm run setup`: the page's libraries, mbedTLS built into `server-cpp/build/mbedtls` if the Mac has none, the server), writes `~/Library/LaunchAgents/com.cs-learning.hub.plist` and loads it. If a hub is already running in a Terminal, stop it there (Ctrl+C): the agent starts its own within a minute of the port being free. From then on do not start the hub by hand; it is running.

```
npm run autoupdate:status         # what it follows, where the checkout is, the last lines of its log
npm run autoupdate:now            # look now, and try again a commit that was put back
npm run autoupdate:uninstall      # stop it (and the hub) and take the agent away; settings and logs stay
```

## Following main instead

```
npm run autoupdate:branch -- main
```

That is the whole switch: the setting is written and the running updater looks at once, checks `main` out, builds it and restarts the hub. `npm run autoupdate:branch` alone says which branch is followed. Back again: `npm run autoupdate:branch -- claude/new-system`.

## What it does at each look

1. `git fetch` of the one branch. Out of reach: a line in the log, and the hub goes on as it is.
2. Nothing new: nothing is done.
3. A new commit: it is checked out (fast-forward only), the page's libraries are installed if the lockfile moved, and the server is built. The hub keeps running meanwhile.
4. The server is **restarted only if it changed**: the built program differs, or `hub/start.mjs`, `hub/package.json` or the lockfile did. A change of the page alone is served from the files at once, and the reader offers "a newer version is ready" as it always has.
5. After a restart the hub must answer on its port and stay up. If the commit does not build, or its server does not come up, it is **put back**: the last good commit is checked out, built and started again, the commit is remembered, and it is not tried again until the branch moves on (or `npm run autoupdate:now`).
6. If the hub ends by itself at any time, it is started again (after 5 s, then longer if it keeps ending).

What it will never do: write over work in the checkout. Changed tracked files, or commits the remote does not have, stop the updating until they are gone, and the log names them. The one file it puts back by itself is `hub/package-lock.json`, which npm rewrites and nobody edits by hand. It never forces a branch, and it does not touch `data/` or the hub's state folder (`~/.config/hub`: the certificates and pairings).

## Its folder: `~/.config/hub-update`

| File | What |
|---|---|
| `config.json` | the settings, below |
| `update.log` | what it did, a line each with the time (`update.log.1` is the one before, past 1 MB) |
| `server.log` | what the hub itself printed (the pairing code is here now, not in a Terminal) |
| `build.log` | the output of the last build |
| `state.json` | its own memory: the last good commit, one put back, its process |

```json
{ "branch": "claude/new-system", "remote": "origin", "every": 300, "start": ["--network"], "port": 4321 }
```

`every` is seconds between looks (30 at the least). `start` is what is handed to `hub/start.mjs`: `["--network"]` is `npm run start:network`; `["--network", "--no-capture"]` leaves page capture out. `port` is the hub's. A change is read at the next look; a change of `start` or `port` takes effect when the hub is next restarted. Environment variables beginning `HUB_` that are set in the Terminal that runs the install (`HUB_QUOTA_MB`, `HUB_HOSTS`, …) are written into the agent.

## Keeping the Mac awake

Nothing runs on a Mac that is asleep or shut down, so the updater and the hub both need it awake.

- **Lid closed, no screen attached:** a MacBook sleeps when its lid shuts unless told not to. `sudo pmset -a disablesleep 1` stops it sleeping at all, lid shut included; `sudo pmset -a disablesleep 0` undoes it. Keep it on power and somewhere it can cool: it no longer sleeps on battery either.
- **A desktop Mac, or a MacBook left open or with a screen attached:** `sudo pmset -c sleep 0` (never sleep on power; the display may still sleep) is enough.
- **After a power cut:** `sudo pmset -a autorestart 1` starts a Mac again when power returns (desktop Macs).
- `pmset -g` shows the settings in force.
- **Logging in:** a launch agent runs once you are logged in. After a restart the hub is back when you log in; to have it back without that, turn on automatic login (System Settings, Users & Groups; not offered while FileVault is on).

## If it does not work

- `npm run autoupdate:status`, then `~/.config/hub-update/update.log`; if that is empty, `launchd.log` beside it (what the agent itself said).
- **"could not fetch …"**: the agent cannot type a password. `git fetch` in the checkout must work by itself in a new Terminal (a credential kept in the keychain, or an SSH key with no passphrase or one the keychain holds). The same goes for `klyle-11/annotation-engine`, which npm fetches with git when the engine's version moves.
- **"Operation not permitted"**: the checkout (or a folder served where it is) is under Documents, Desktop or Downloads, which macOS keeps from programs started in the background. Give `node` Full Disk Access (System Settings, Privacy & Security) or move the checkout.
- **"something is already answering on port 4321"**: a hub started by hand. Stop it.
- **node, npm, git or make not found**: the agent carries the `PATH` of the Terminal that installed it. After moving Node (a new nvm version, say), run `npm run autoupdate:install` again.

## Other computers

`npm run autoupdate` runs the same thing in front, on any computer (Ctrl+C stops it and the hub). The launch agent is macOS's; on a Raspberry Pi a systemd unit running `node hub/autoupdate.mjs run` would do the same and is not written. On Windows it stops the hub for the build (a running `hubd.exe` cannot be replaced); this has not been tried there.

## What has been checked, and what has not

- `cd hub && npm run test:autoupdate` (in CI): the real `autoupdate.mjs` on a stand-in repository with a stand-in server, 32 checks: set up and started; a page change pulled with no restart; a server change built and restarted; a commit that does not build put back with the server never stopped; one whose server does not come up put back and the old one started again; changed files in the checkout left alone; a lockfile npm rewrote put back; `branch main`; the hub ending by itself started again; `status`; a second updater refused; stopping it stops the hub.
- On Linux with the real `hubd` (6 December 2026): a scratch remote and checkout of this repository on port 4396; first setup and start, a page change (no restart), a change in `hub.cpp` (rebuilt, restarted, answering), a `hub.cpp` that does not compile (put back; the same server process answered throughout).
- **Not checked: anything on a Mac.** The launch agent has never been loaded by launchd; the plist's text is checked, not that macOS accepts it. The `pmset` lines are from Apple's documentation, not tried here. The path where the updater's own file changes under launchd (it ends and launchd starts the new one) has not run. Windows not tried.
