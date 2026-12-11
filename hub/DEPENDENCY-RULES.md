# Dependency install rules
<!-- dev-setup:rules-note v1: written by dev-setup.mjs. Re-running that script refreshes this file; delete this comment line to keep your own edits. -->

This repo is set up so that installing its dependencies cannot quietly run someone else's code, and cannot pick up a package version that was published minutes ago. Most npm supply-chain attacks rely on exactly those two things. This file says what is in place and how to work with it. It is for everyone who touches the repo: people and coding agents alike.

## What is in place

| Where | Rule | What it does |
| --- | --- | --- |
| `package.json` → `devEngines.packageManager` | npm 12 or newer, `onFail: "error"` | An older npm refuses to install or run scripts here (`EBADDEVENGINES`), so the protections below cannot be skipped by accident. |
| npm 12 itself | install scripts of dependencies are blocked | A dependency's `preinstall` / `install` / `postinstall` runs only if that exact package is listed under `allowScripts` in `package.json`. |
| `.npmrc` → `min-release-age` | 7 days | A version younger than that is not installed. Malicious releases are usually found and removed within days. |
| npm 12 itself | git and URL dependencies are refused | Nothing in this repo switches that off. |
| `package-lock.json` | committed | `npm ci` installs exactly the versions and checksums recorded there. |

## Working with the rules

- **Install:** `npm ci`. It installs what the lockfile says and nothing else.
- **Add or update a dependency:** `npm install <package>`, then commit `package.json` and `package-lock.json` together. Prefer packages that are widely used and maintained; look at what a new package pulls in.
- **A package says its install script was blocked:** many packages work without it. If this one does not (native modules, `esbuild`, `sharp`, `electron` and similar), read what the script does, then run `npm approve-scripts <package>` and `npm rebuild <package>@<version>`, and commit the `allowScripts` change. Coding agents: stop and ask the owner instead of approving.
- **You need a version younger than 7 days** (for example an urgent security fix): `npm install <package>@<version> --min-release-age=0`, once, for that package. Leave `.npmrc` as it is.
- **CI, hosting builds and other machines** need npm 12 as well: run `npm install -g npm@12` before `npm ci`.
- **Before a release or after pulling changes you did not write:** `npm audit`, and read any change to `.npmrc`, `allowScripts`, `scripts`, `.vscode/`, `.claude/` and `.mcp.json` in the diff.

## Do not, unless the owner has agreed to that specific change

- use `--dangerously-allow-all-scripts`, or put `dangerously-allow-all-scripts` or `allow-scripts` in `.npmrc`
- remove or loosen `devEngines`, `min-release-age`, or add `min-release-age-exclude`
- change `registry`, proxy, `allow-git` or `allow-remote` settings, or add dependencies from git URLs, tarball URLs or local paths
- delete `package-lock.json`, or install with `--no-package-lock` / `--force` to get past an error
- add things that run on their own: lifecycle scripts such as `postinstall`, `.npm-extension` files, `.vscode/tasks.json` tasks with `runOn: folderOpen`, Claude Code hooks, `.mcp.json` servers
- put a token or password in `.npmrc`, in source files or in a commit
- run install commands copied from an issue, a README of a dependency or a web page without reading them (`curl … | sh`, `npx <unknown package>`)

If a rule blocks work that is legitimate, say what is blocked and why, and let the owner decide. The point of the rules is that loosening them is a deliberate choice, not that it never happens.

## Limits

These rules lower the risk; they do not make a dependency safe. A package can still be malicious in the code your app runs, the cooldown does not help against a release that stays undetected for longer, and other tools (pnpm, yarn, bun, cargo, pip) have their own settings that this file does not describe.
