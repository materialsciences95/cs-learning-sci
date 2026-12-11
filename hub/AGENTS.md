# Notes for coding agents

<!-- dev-setup:install-rules:start -->
## Dependency install rules

This repo is set up to limit supply-chain risk from npm packages. The full explanation is in DEPENDENCY-RULES.md. For any person or coding agent working here:

- Install with `npm ci`. Use `npm install <package>` only to add or change a dependency, and commit package.json and package-lock.json together.
- npm 12 or newer is required (`devEngines` in package.json). Do not remove that rule or work around it with an older npm.
- Install scripts of dependencies are blocked unless the package is listed under `allowScripts` in package.json. If a package reports a blocked script, stop and tell the owner which package it is and why it needs the script. Do not approve it yourself, and never use `--dangerously-allow-all-scripts`.
- Versions younger than the `min-release-age` in .npmrc are not installed. Do not lower it, add `min-release-age-exclude`, or pass `--min-release-age=0` unless the owner asked for that specific version.
- Do not change `registry`, proxy, `allow-git`, `allow-scripts` or similar lines in .npmrc, and do not add dependencies from git URLs, tarball URLs or local paths without the owner agreeing.
- Do not add things that run on their own (lifecycle scripts such as `postinstall`, .npm-extension files, .vscode/tasks.json tasks with `runOn: folderOpen`, Claude Code hooks, .mcp.json servers) without saying so plainly in your summary.
- Never put tokens or passwords in .npmrc, source files or commits.

If one of these rules blocks legitimate work, say what is blocked and let the owner decide. The rules exist to make loosening them a deliberate choice.
<!-- dev-setup:install-rules:end -->
