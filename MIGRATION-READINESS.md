# Ready to migrate with Organize: the checklist (for agents)

The user asked on 22 November 2026: "Is it ok to start using organize". The answer was **a small start, yes; the whole
hub in one go, not yet**. This file is the work that turns that into a yes: gates to clear on this branch before the
user migrates their real hub with Organize. Work through it, tick each gate with its evidence, and keep it current.
The user's own steps for the day of the migration are at the end ("Runbook").

## Where things are (22 November 2026)

- **Branch evidence, checked 22 November 2026**: PR 85 is merged (`63302aa`), as are PR 86 (`2234b3e`) and step 8 first part, PR 83 (`7cca4b5`). The active feature branch builds on `claude/new-system` at `6f3c358`; do not branch from the old draft PR head or infer current CI status from these merges.
- **`claude/new-system`** holds `ORGANIZATION.md` steps 1 to 7 (Kinds, nested tags, collections as groups of tags,
  uploads flattened, locks and Move over, details, the sync dialog, sheets folded in). It is 26 commits ahead of `main`;
  `main` has 5 it lacks (themes, affirmations; PR 71 was reverted there so the organization work stays on
  `claude/new-system`). Step 8 is partly built: index/pass, upload merge, exact sets and origin are in; one-copy reader behavior and works are not complete. The ahead/behind counts here are historical.
- **Organize**: `openOrganize`, `orgFiles`, `orgApply` (and the `org*` functions between them) in `hub/app.js`;
  `hub/js/organize.js` (`APPLY_STEPS`: copy, folders, renames, tags, collections, alike, details, names, remove);
  `hub/js/rename.js` (names by pattern); `hub/js/find.js` (its find box, and the reader's search). `REVIEW.md` 164 to
  171; `TODO.md`, "Organize: the migration dialog" and "The search: terms between commas".
- **Checked**: the whole flow on a scratch workspace, with the results read back from the hub's API (the browser checks
  "organize", "names by pattern", "move over"); the draft and Apply with the hub stopped (`test:offline` parts
  `organize`, `move`); 10,000 made-up files timed; `make test`, the small profile, `make memory`; the review of
  `REVIEW.md` 166 and 167 (server search, `rename.js`, `find.js`, Organize's sorting).
- **Not checked**: how a migration shows across the app; real data and its size; the iPhone and WebKit; Windows; a
  second device during Apply; an independent review of Organize's own code and the reader's search box (the last review
  ran out of usage before them).

## How to work this list

- Read `CLAUDE.md` first ("Organize, the migration dialog", "Names in the hub", "The search's terms", "Tags that carry
  the load", "Locks and moving over", "Several threads at once", "Docs on every commit"), then `ORGANIZATION.md`,
  Sections 8 and 13.
- **Claim a gate** before working on it: change its `[ ]` to `[~]` and add `claimed: <branch>, <date>`; commit and push
  that line first, so another thread sees it. One gate per thread at a time.
- Branch from pull request 85's head; push your branch; **do not open a pull request of your own** ("Several threads at
  once"). Bring your work into the PR's branch only where the user allows it; otherwise say in the PR which branch holds
  it.
- **A gate is done** when its "Done when" holds and its evidence is written under it: the commit, the checks by name,
  the numbers. Each commit also brings `TODO.md`, `REVIEW.md`, `server-cpp/API.md` and `hub/README.md` up to date, as
  `CLAUDE.md` asks.
- Scratch copies only (`server-cpp/build/…`, `PORT=4396 HUB_STATE=<dir> ./start.sh <copy> --workspaces <dir>`). Never
  `data/`; never stop the user's hub.
- If a gate needs a decision the user has not made (G4, G9), ask; do not decide it.

## Gates

G1 to G7 come before a full migration; G8 and G9 are the user's devices and the merge. In order where they depend on
each other: G1 first (every later gate leans on the suite), G2 before G3.

### [~] G1. A suite that can be trusted

Claimed: `feature/notebook-writings-ux-thread`, 22 November 2026 (organization/migration parallel agent). Compare the uploaded documents with the checkout before changing gates: both attachments are identical to these files. Current remote `claude/new-system` is `6f3c358`; PRs 83, 85 and 86 are merged there. Step 8a and upload merge (8b, built with step 4) exist; reader-wide same-byte folding/one retained copy and works remain. The original baseline below is historical, not a fresh test result. Targeted Writings now passes on this feature branch (parent checkpoint). G1 stays open until both complete suites pass twice and the required joint CI is green.

- **Why**: every later gate is proved by the browser suite and `test:offline`; while they are red for known reasons, a
  new failure hides among them.
- **Today**: the browser suite passes 94 of 101. Failing on `claude/new-system` before PR 85 too: "typefaces" and
  "panel themes" (Pinyon Script, TAATAP's typeface, fetched on every load: `REVIEW.md` 163), "Writings, an app of the
  hub" (waits for `#pieceBtn`), "both ways around" (waits for `.viewer.lb .lbFiles`); `test:offline` part `writings`
  (`frame.click` times out). Failing only in a full run, passing alone: "tag thumbnails", "a file does not take its
  folder's picture" (they depend on what earlier checks left).
- **Do**: fix each, or fix the check where the check is what is wrong; make the two order-bound checks stand on their
  own (their own files, their own state).
- **Done when**: `cd hub && npm run test:browser` and `npm run test:offline` pass whole, twice in a row, on Linux; CI
  green on PR 85.

### [ ] G2. A migration, then every page: the app-wide check

- **Why**: the main gap. Organize's checks read the results back from the hub; nothing yet opens every kind of page after
  a migration and checks what it shows.
- **Do**: a new browser check, and a `test:offline` part, "after organize":
  - **A workspace like the user's**, made by the check: folders three deep; a book; PDFs and a scan; an album (tracks
    and a cover) and loose music; voice memos; pictures; HTML pages and a file of saved links; code; Focus Aid clips; a
    folder served where it is; a locked folder; front pages in folders; old collections (one inside another) and a
    sheet; notes and highlights of every shape (markdown with `anchor`, a PDF's `mg`, a book page, a timestamp on a
    track, `ann:` links); pinned items; a tag set to auto-download; a phone that kept copies before.
  - **Migrated through Organize's own dialog**, not the API: folders made tags with inner folders nested and on their
    own; a tag renamed under a parent; names by pattern with the folder at the end; an album's details; a collection of
    tags; exact copies found and one taken off; a version set said.
  - **Then every surface, counted before and after**: the file list (tags as a tree, pinned); the short home (Kinds'
    counts, collections, pins); each Kind's page (things under the new tags, "Untagged" last, **no thing lost: the
    count before equals the count after**); each tag's page (with its folder's front page); each collection's page
    (grid and list); the search (by hub names, the Kind marks, tags and collections); the Music page (albums in track
    order) and the Studio; a collection's notes view; the contents button and the line over the title on each; tabs,
    titles and downloads named by hub names; Organize itself after a reload.
  - **Notes**: every note still on its document (the count per document unchanged), its highlight drawn, its links
    opening.
  - **Locks**: the locked folder's tag locked; the hub answers 404 for its paths to a device without its grant.
  - **The phone, with the hub's process stopped**: every copy kept before still kept and opening; auto-download did what
    its count said (`keepImpact`), nothing let go.
- **Done when**: both pass, and the check prints each "before = after" count.

### [ ] G3. Undo that holds

- **Do**: after G2's migration, Organize → Changes → "Put the settings back as they were…": the tags, collections,
  locks and the Move over record as before (compare `GET /api/config` and the tags before and after, revs aside); names
  and details stay (as the dialog says); a copy taken off comes back from "removed folders…"; with a lock closed on the
  device the restore is refused (403) and the dialog says why and what to do.
- **Done when**: a check covers each of these, and the dialog's words match what happens.

### [ ] G4. The settings as they were before the migration, kept until let go

- **Why**: `POST /api/config/copy` keeps three copies, the oldest let go (`hub.cpp`, "the oldest let go"), shared by
  Move over and every Organize Apply: three more Applies and the copy from before the migration is gone. Details and
  names (`.hub-meta.jsonl`) are never copied.
- **Do**: propose to the user, then build what they choose. For example, the first copy made before a migration kept
  until let go by hand, with `.hub-meta.jsonl` copied beside it; or Organize's "Download a backup" before Apply (the
  settings, the tags, the details), made on the device. A server change also needs the contract, the small profile,
  `make memory`, `API.md`, `REVIEW.md` and a Windows note.
- **Done when**: the state before the migration can always be put back, by a check.

### [ ] G5. A review of Organize and of the search box

- **Where**: `hub/app.js`, `openOrganize` to `orgApply` and the `org*` functions; `hub/js/organize.js`; the reader's
  search: `findBox`, `matchesFind`, `runFind`, `findInside`, `drawFound` (`hitMeta`).
- **Look for**: anything locked shown or changed (`gateOf`; the hub sends locked tags and collections shut); tags
  changed outside `saveGroups`, a rename without its record (`renameTag`, `renamesNow`); `forgetMembers()`,
  `autoRun()`, `detailsChanged()` not called after a change; **Apply stopped between any two `APPLY_STEPS` and run
  again: nothing doubled, nothing lost**; untrusted text (names, tags, details) drawn other than as text; a result drawn
  over a newer query.
- **Done when**: the findings are in `REVIEW.md`, each fixed with a check.

### [ ] G6. Other devices, during and after

- **Do**, each as a check:
  - a second device changes a tag or a collection while Apply runs (between its steps): the 409 is brought together,
    nothing lost, the sync dialog asks only a real clash;
  - a device away through the whole migration comes back with changes of its own: they arrive, the migration is not
    undone (extend `test:offline` part `move` to Organize's Apply);
  - a device still on the reader before PR 85 (its kept page): it can write nothing back over the migration;
  - two devices with drafts of their own (a draft is the device's), both applied.
- **Done when**: the checks pass.

### [ ] G7. The real size

- **Do**: get the user's counts (files, top folders, tags, collections, notes; ask them, or give them a read-only
  command to run). Make a scratch workspace that size; time Organize opening, filtering and applying in Chromium at a
  phone's size with the CPU slowed four times; check the tags stay within 2000 tags of 40,000 items in all and the
  settings within their limits (`API.md`); `make memory` with that many tags on both profiles. A plan that would pass a
  limit is refused before Apply and says why (a check).
- **Done when**: the numbers are in `TODO.md`, within the limits.

### [ ] G8. The user's devices (the user does these; prepare the steps and record what they say)

- **iPhone, the installed app**: Organize (the table scrolling, the side sheet swiped down, Apply), and with it what
  PR 85 changed on a phone (full screen and its toggle; the search panel centred with no dashed outline; the Kind marks
  on results).
- **Windows**: `npm run test:own:win`; the contract's "files: when each was added" must say True.
- **Done when**: the user has said so; `TODO.md` and `REVIEW.md` say "seen on the iPhone" and "run on Windows".

### [ ] G9. What the hub runs

- **Do**: PR 85 merged into `claude/new-system`; `claude/new-system` brought up with `main` (merge `main` in and
  resolve); one joint pull request when the user decides ("Several threads at once"). The hub's computer runs a build
  with all of it. **An older hub drops the hub names silently** (`meta_fields` in `hub.cpp` keeps only the fields it
  knows), and the device takes them for sent.
- **Done when**: the user's hub runs that build and every device has reloaded twice.

## Decisions waiting on the user

- G4: how the state before the migration is kept (a protected copy on the hub, a backup to download, or both).
- Whether step 8 (content identity, `ORGANIZATION.md` F4) comes before the migration. Organize finds exact copies by
  the hub's SHA-256 on a press already; without step 8, files from before the hub's index are not merged by content.
- Whether "Opened" in Organize stays per device.

## Runbook: the user's migration, once G1 to G7 are ticked

1. The hub's computer runs the branch with all of the above (G9): pull, `cd server-cpp && make` (on Windows, stop the
   hub first), restart the hub; reload the reader twice on every device.
2. Back up by hand, from the top of the workspace: `hub.json`, `.hub.tags.json`, `.hub-meta.jsonl`
   (`mkdir -p ~/hub-backup && cp data/hub.json data/.hub.tags.json data/.hub-meta.jsonl ~/hub-backup/`).
3. On a computer, not the phone: Organize → a first part (one folder, a few tags, one pattern) → Apply → look around:
   the Kinds, tags, collections, search, Music, and the phone with the hub on and off.
4. Then the rest, a part at a time.
5. If something is wrong: Organize → Changes → "Put the settings back as they were…" (unlock every lock first); names
   and details by hand or from the backup (with the hub stopped); copies taken off from "removed folders…" within seven
   days.
