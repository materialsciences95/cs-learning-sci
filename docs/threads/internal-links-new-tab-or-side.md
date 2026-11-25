# Internal links: open in a new tab or to the side (25 November 2026, asked)

Asked: "Allow user to open links, inside anything and everywhere in a new tab, particularly in gauntlets for now, links
to other gauntlet pages especially should open in new tabs as opposed to switching the current one. External web links
should open in the browser externally, but links to internal places and items should have a tiny flyout option to open
in a new tab or to the side." Then: "Prioritize one at a time, preferably internal links". So internal links are this
piece; external links are left for after (they already go through `goOutside`, below).

Status: implemented on `claude/project-thread-trxkmd` (25 November 2026), from `claude/new-system`
at `675cb01`. The findings below describe the starting behavior; the plan is now implemented.

`openLink` routes document, book, markdown, note and annotation links; framed trusted pages may request `how` in their
existing `hubOpen` message. Gauntlet-to-Gauntlet links default to a reader tab. The flyout offers New tab and To the side
(Here on a phone), on hover, context menu or long press; middle click opens a tab. Existing tabs are reused.

Verified on Windows in Chromium: `HUB_TEST_ONLY=internallinks node test/offline.mjs` against `build/hubd-own.exe`,
22 checks at desktop and phone sizes with the scratch server stopped, including note, annotation and collection flyouts;
the existing browser checks `tabs` and `gauntlet pages`; `test:links` (24), `test:pagemd` (9), `test:scale`, `test:shell`
and JavaScript syntax checks. No actual iPhone or WebKit run.

The Windows server built successfully. Its unchanged contract suite did not pass: 569 requests, with differences
starting at unlocking `collection:lockc` (404 instead of 200), then lock/migration-copy failures. Expected answers
were left untouched. Server sources were not changed by this reader work.

## Findings: where an internal link is followed today (`hub/app.js`, at `675cb01`)

Every way of opening ends in `openDoc(path, { pane, side, hash, keep })`:

- `keep: true` is "a tab of its own" in that pane (`itemActions`' "Open in a new tab" uses it; on a phone
  `pane: state.active`). A path already open in any pane is gone to, never opened twice.
- `side: true` is the other pane (made if there is only one); ignored on a phone, which shows one pane.
- Neither: the active tab of the pane is replaced (what a plain click on a link does now).
- Apps (`appOf`) open in the right pane by default, **except when opened from a page of the same app: "its links go on
  in place"**. This is exactly why a Gauntlet page's link to another Gauntlet page replaces the page being read
  (`openDoc`, the `appOf(path) && !phone.matches && …` branch; CLAUDE.md, "Chordbook and The Gauntlet").

The places a link is caught, each with its own handler (a plain click opens in place; ⌘/Ctrl/Alt-click opens beside;
nothing offers a new tab):

1. **Pages in a frame** (HTML pages, Gauntlet site pages, a book's chapters): the frame document's click listener in
   `showDoc` (around line 8595). Book links (`data-mg-href`) and `/raw/<path>` links both call
   `openDoc(rel, { pane, hash, side: e.metaKey || e.ctrlKey || e.altKey })`. Gauntlet pages come through here.
2. **Pages that run their own scripts** (`runsItself`): they cannot be reached into, so they send
   `postMessage({ hubOpen, side })`; the listener near line 11750 opens only what the list holds (`REVIEW.md` 214).
3. **Markdown documents**: `onDocClick` (line ~16675), resolving the href against the active document; `ann:` links go
   to `followLink`.
4. **A note's text** (notes panel, front page's latest): `noteText` rewrites relative links to call
   `openRef(target, side)` (line ~24266), which also handles folders, `collection:` and books.
5. **Links to annotations** (`ann:<id>`): `followLink(id, { side })`, with its own "← back to" way.

External links: one capture listener, `outsideLinks`, sends every address outside the hub through `goOutside` (a
dialog, then `window.open(…, '_blank', 'noopener,noreferrer')`). In the installed iPhone app that opens Safari's
in-app view, not the system browser: that is the second piece, not this one.

## Plan

1. **One way to follow an internal link**: `openLink(path, { pane, hash, how, from })`, `how` one of `here`, `tab`,
   `side` (no `side` on a phone). `tab` is `openDoc(…, { keep: true })` in the link's pane; `side` is
   `openDoc(…, { side: true })`. The default `how` when a link is simply pressed: `tab` when both the page it is on and
   the page it goes to are pages of the Gauntlet (asked: "should open in new tabs as opposed to switching the current
   one"), `here` everywhere else as now. ⌘/Ctrl/Alt-click stays "beside"; a middle click becomes "new tab".
   The five places above call it instead of `openDoc` / `openRef` directly (`openRef` and `followLink` keep their own
   resolving and take `how`).
2. **The tiny flyout** (`#linkFly`, beside the link): "New tab" and "To the side" (a phone: "New tab" and "Here"),
   drawn as `#itemMenu` is, from the scale (`test:scale`). Shown:
   - on a computer, when the pointer rests on an internal link for about half a second, and on a right-click there
     (the browser's own "open in new tab" would open the raw file outside the reader, so ours replaces it on internal
     links only);
   - on a phone, on a long press of an internal link (`-webkit-touch-callout: none` on those links so iOS does not
     show its own preview; the click after the press is swallowed);
   - inside frames too: the frame's own document gets the same listeners, the flyout placed by the frame's offset
     (the `where()` helper already there). Pages that run their own scripts cannot have it; their `hubOpen` message
     takes an optional `how: 'tab'` and follows the same Gauntlet default.
   It goes away on Escape, a press elsewhere, scrolling, or the pointer leaving both link and flyout.
   Never for external links (those keep `goOutside`), and never for a path the list does not hold (locked or unknown).
3. **Checks**: a browser check in `hub/test/` that a Gauntlet page's link opens a second tab, that the flyout's two
   buttons do as named on a desktop and at a phone's size, and that an external link still asks first; run with the
   server stopped (`npm run test:changed`, the offline part for links). Not seen on the iPhone: say so.
4. **Docs in the same commit**: `TODO.md` (a dated section), `REVIEW.md` (a line: the Gauntlet's "links go on in place"
   rule changed for links between its pages), CLAUDE.md's Gauntlet paragraph and "Keyboard shortcuts" (middle click,
   the flyout), `hub/README.md` for the new check.

Left after this piece: external links in the system browser rather than an in-app view (the next thread's work, as
asked: one at a time).
