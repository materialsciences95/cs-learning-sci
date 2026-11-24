# Gauntlet volumes about this hub

Four volumes for the Gauntlet workbook (`klyle-11/gauntlet-html-reader`), written 24 November 2026 (asked: overviews for learning by reverse-engineering the hub, and a second set for building the annotation engine into a reader like Acrobat; then, the same day, databases from the inside and the grid card viewer build):

| Volume | File | Modules |
|---|---|---|
| VIII | `The_Gauntlet_VIII_Building_the_Hub.md` | M83–M91: the map, UI pieces without a framework, phone UX, the upload flow, where things are kept, offline, the C++ server, budgets, keeping a large app workable |
| IX | `The_Gauntlet_IX_A_Reader_Like_Acrobat.md` | M92–M98: a PDF reader on `marginalia-engine`: its shape, pages on demand, selection, anchors, notes and links, sync, the gaps to Acrobat |
| X | `The_Gauntlet_X_Databases_From_the_Inside.md` | M99–M106: tables and SQL by hand, schema design, indexes and B-trees, transactions and MVCC, the WAL and backups, the planner, PL/pgSQL and PL/SQL, replication against offline-first sync; each tied to where the hub does the same thing |
| XII | `The_Gauntlet_XII_Grid_Card_Viewer.md` | M128–M139: the grid card viewer (grid-express) in twelve stages, in three groups: data in, organize and view, make it hold up |

They are markdown in the workbook's classic shape (Story, Ground Floor, Briefing, The trap, The feature, Decision map, Research targets, Measure ritual, Slow walk, Prove it), so the workbook makes them pages like its others, which the hub shows in The Gauntlet.

## Making the pages

In a checkout of the workbook: copy the files into its `docs/`, add these to `volumes.json`'s `"volumes"`, then `npm test && npm run build`:

```json
{ "id": "VIII", "title": "The Gauntlet VIII — Building the Hub: a Reverse-Engineering Walk", "file": "docs/The_Gauntlet_VIII_Building_the_Hub.md", "idPrefix": "M", "moduleLevel": 1, "schema": "classic", "expectModules": 9 },
{ "id": "IX", "title": "The Gauntlet IX — A Reader Like Acrobat, on Marginalia", "file": "docs/The_Gauntlet_IX_A_Reader_Like_Acrobat.md", "idPrefix": "M", "moduleLevel": 1, "schema": "classic", "expectModules": 7 },
{ "id": "X", "title": "The Gauntlet X — Databases, From the Inside", "file": "docs/The_Gauntlet_X_Databases_From_the_Inside.md", "idPrefix": "M", "moduleLevel": 1, "schema": "classic", "expectModules": 8 },
{ "id": "XII", "title": "The Gauntlet XII — The Grid Card Viewer: a Build Gauntlet", "file": "docs/The_Gauntlet_XII_Grid_Card_Viewer.md", "idPrefix": "M", "moduleLevel": 2, "schema": "classic", "expectModules": 12 }
```

X links to a Volume XI (`vol-XI.html`, `XI-M1xx.html`) and XII uses M128–M139 after it: XI is the user's own interview track and is not kept here, so built without it those links lead nowhere. The full set (XI and its companion too) is built in the project's files, not in git.

Then upload the built `site/` as the Gauntlet's folder (its `index.html` is the app's front page: `gauntletEntry` in `hub/app.js`). Checked so: the workbook's own tests pass with them (13 of 13, at its commit 2a167d4; again with X to XII added), and a scratch hub lists the pages as `"site": "gauntlet"` and draws them Classic with the bar, on a computer and at an iPhone's size.

Paths, functions and numbers in them were checked against `claude/new-system` (cs-learning) and `main` of `klyle-11/annotation-engine` (0.11.1) on 24 November 2026. Names move: search for a function by name, not by line.
