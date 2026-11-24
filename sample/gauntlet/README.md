# Gauntlet volumes about this hub

Two volumes for the Gauntlet workbook (`klyle-11/gauntlet-html-reader`), written 24 November 2026 (asked: overviews for learning by reverse-engineering the hub, and a second set for building the annotation engine into a reader like Acrobat):

| Volume | File | Modules |
|---|---|---|
| VIII | `The_Gauntlet_VIII_Building_the_Hub.md` | M83–M91: the map, UI pieces without a framework, phone UX, the upload flow, where things are kept, offline, the C++ server, budgets, keeping a large app workable |
| IX | `The_Gauntlet_IX_A_Reader_Like_Acrobat.md` | M92–M98: a PDF reader on `marginalia-engine`: its shape, pages on demand, selection, anchors, notes and links, sync, the gaps to Acrobat |

They are markdown in the workbook's classic shape (Story, Ground Floor, Briefing, The trap, The feature, Decision map, Research targets, Measure ritual, Slow walk, Prove it), so the workbook makes them pages like its others, which the hub shows in The Gauntlet.

## Making the pages

In a checkout of the workbook: copy both files into its `docs/`, add these to `volumes.json`'s `"volumes"`, then `npm test && npm run build`:

```json
{ "id": "VIII", "title": "The Gauntlet VIII — Building the Hub: a Reverse-Engineering Walk", "file": "docs/The_Gauntlet_VIII_Building_the_Hub.md", "idPrefix": "M", "moduleLevel": 1, "schema": "classic", "expectModules": 9 },
{ "id": "IX", "title": "The Gauntlet IX — A Reader Like Acrobat, on Marginalia", "file": "docs/The_Gauntlet_IX_A_Reader_Like_Acrobat.md", "idPrefix": "M", "moduleLevel": 1, "schema": "classic", "expectModules": 7 }
```

Then upload the built `site/` as the Gauntlet's folder (its `index.html` is the app's front page: `gauntletEntry` in `hub/app.js`). Checked so: the workbook's own tests pass with them (13 of 13, at its commit 2a167d4), and a scratch hub lists the pages as `"site": "gauntlet"` and draws them Classic with the bar, on a computer and at an iPhone's size.

Paths, functions and numbers in them were checked against `claude/new-system` (cs-learning) and `main` of `klyle-11/annotation-engine` (0.11.1) on 24 November 2026. Names move: search for a function by name, not by line.
