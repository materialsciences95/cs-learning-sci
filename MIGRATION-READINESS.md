# Ready to migrate with Organize: the checklist (for agents)

The user asked on 22 November 2026: "Is it ok to start using organize". The answer was **a small start, yes; the whole
hub in one go, not yet**. This file is the work that turns that into a yes: gates to clear on this branch before the
user migrates their real hub with Organize. Work through it, tick each gate with its evidence, and keep it current.
The user's own steps for the day of the migration are at the end ("Runbook").

## Where things are (22 November 2026)

- **Branch**: pull request 85 was merged into `claude/new-system` on 22 November 2026. The gates are worked on
  `claude/project-thread-kj3jgg`, from there; no pull request yet ("Several threads at once").
- **`claude/new-system`** holds `ORGANIZATION.md` steps 1 to 7 (Kinds, nested tags, collections as groups of tags,
  uploads flattened, locks and Move over, details, the sync dialog, sheets folded in). It is 26 commits ahead of `main`;
  `main` has 5 it lacks (themes, affirmations; PR 71 was reverted there so the organization work stays on
  `claude/new-system`). Step 8 (content identity) is not built.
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

### [x] G1. A suite that can be trusted

claimed: `claude/project-thread-kj3jgg`, 22 November 2026. **Fixed, the two runs in a row and CI left** (evidence below the gate).

**23 November 2026, later: two whole runs in a row passed** on the commit after `REVIEW.md` 181 (the checks hardened), nothing running beside them: the browser suite 109 of 109, `test:offline` all passed, the browser suite 109 of 109, `test:offline` all passed; the contract 509 requests; `make memory` passed two commits before (no server change since but 179's grant). **CI**: said 23 November 2026, "Forget Github Actions its limited I guess for the month, we'll make do without it": the whole suites run here stand in for it, and are run once more on the joint pull request, their results written in it. What went before:

**Earlier the same day, not yet two in a row.** Whole runs in this container, one after another, nothing else running unless said: 103 of 103 and 106 of 106 passed (two different commits); then, with other checks running beside it, 103 of 106 ("a memo in a note", "a file does not take its folder's picture", "organize: kept from before, and put back") and `test:offline` 1 failed ("[move over] nothing left to send from it"); then on the latest code, alone, 107 of 109 twice, **a different two each time** ("organize: kept from before, and put back" and "organize: Apply stopped at the collections and among the removals"; then "full storage" and "tag thumbnails"), each of which passes run by itself and in its group. So what is left is checks that depend on timing, not a known failure: the next step is to find what each waits on too briefly (run each 20 times with the CPU slowed), not to run the suite again. `make memory` passed; the contract passes (512 requests). The joint pull request also brings three checks from `feature/notebook-writings-ux-thread` (Codex's Writings work; it touches no file's behaviour here, and merges with one conflict, in `REVIEW.md`, both adding at the same place).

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

- **Evidence (22 November 2026, `claude/project-thread-kj3jgg`; `REVIEW.md` 174; `TODO.md`, "Ready to migrate: the gates")**: a first whole run on Linux, Chromium 153, real `hubd`: the browser suite 98 of 101, `test:offline` every part. The three: "both ways around" was a real fault (on a phone TAATAP's word lay over a picture's buttons: fixed in `index.html`, and the check now says so by name); "typefaces" and "panel themes" counted Pinyon Script, fetched with every page (the checks fixed). "Writings, an app of the hub", `test:offline` part `writings`, "tag thumbnails" and "a file does not take its folder's picture" passed whole and by themselves, unchanged: not reproduced here. "organize" failed by itself (its uploads tied in the same second with the sample's for "Added"): it waits a second. **Left**: the two whole runs in a row with the new checks in (running as this was written: see the branch's last commit), and CI on the joint pull request (GitHub Actions was starting no runs on 22 November 2026: the user's to clear).

### [~] G2. A migration, then every page: the app-wide check

claimed: `claude/project-thread-kj3jgg`, 22 November 2026. **Built**: the browser check "after organize", last of the suite (it makes a tag of every top folder of the scratch workspace): a locked folder opened in the reader, an old collection inside another, a tag to rename, made-up notes (a highlight, a timestamp on a track, an `ann:` link); migrated through the dialog (every folder confirmed, a tag renamed under a parent, a collection made); then: the hub's documents and **every Kind's count before and after equal**, the Documents page under the new tags with "Untagged" last, a tag's page with its folder's front page, the file list, the new collection's page and the two old ones' (now groups of tags), the search by the renamed tag, the notes per document unchanged and a highlight drawn, the locked folder's tag locked and 404 to a device without the password, Organize after a reload. It found `REVIEW.md` 179 (a locked folder left Apply unfinished), fixed. **The phone, the hub stopped** (`test:offline` part `organize`, as a phone and as an iPhone's user agent): after Organize's Apply, the tag it wrote set to auto-download brings its file to the phone, read back; the hub's process stopped, the file opens from that copy and Organize says what was applied (a copy kept before a migration staying kept is the part `move`'s, for the Move over page). **Left**: names by pattern, an album's details, exact copies and a version set in the same migration (each has its own check: "names by pattern", "organize"); the Music page and the Studio, pins, a scan, a folder served where it is, a sheet and a collection's notes view, the contents button and the line over the title, tabs and downloads named by hub names.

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

### [x] G3. Undo that holds

done: `claude/project-thread-kj3jgg`, 22 November 2026.

- **Do**: after G2's migration, Organize → Changes → "Put the settings back as they were…": the tags, collections,
  locks and the Move over record as before (compare `GET /api/config` and the tags before and after, revs aside); names
  and details stay (as the dialog says); a copy taken off comes back from "removed folders…"; with a lock closed on the
  device the restore is refused (403) and the dialog says why and what to do.
- **Done when**: a check covers each of these, and the dialog's words match what happens.

- **Evidence**: the browser check "organize: kept from before, and put back" (15 answers; `REVIEW.md` 173). After a migration through the dialog (a tag put on, a name by hand, an exact copy taken off) and a second Apply: "put back…" under Changes → "Kept from before" gives the tags, the collections, the locks and the Move over record as before (read from `GET /api/config`, revs aside); the name stays when "Also the names and details…" is not ticked, as the dialog says, and is as before when it is (new since G4); the copy taken off comes back by `POST /api/folder/restore` (what "removed folders…" presses: pressed through the API here, not the settings' panel); with a tag's lock closed on the device the hub answers 403 and the dialog says "Unlock every lock on this device first: putting the settings back could take one away." The dialog's words were changed to match ("names and details written go back too if ticked there, and stay otherwise").

### [x] G4. The settings as they were before the migration, kept until let go

done: `claude/project-thread-kj3jgg`, 22 November 2026 (the user chose **both**).

- **Why**: `POST /api/config/copy` keeps three copies, the oldest let go (`hub.cpp`, "the oldest let go"), shared by
  Move over and every Organize Apply: three more Applies and the copy from before the migration is gone. Details and
  names (`.hub-meta.jsonl`) are never copied.
- **Do**: propose to the user, then build what they choose. For example, the first copy made before a migration kept
  until let go by hand, with `.hub-meta.jsonl` copied beside it; or Organize's "Download a backup" before Apply (the
  settings, the tags, the details), made on the device. A server change also needs the contract, the small profile,
  `make memory`, `API.md`, `REVIEW.md` and a Windows note.
- **Done when**: the state before the migration can always be put back, by a check.

- **Evidence** (`REVIEW.md` 173; `server-cpp/API.md`, "copy"): the first Apply while none is kept makes a copy the hub never lets go by itself (`POST /api/config/copy?keep=1`, `.hub.kept.…`, five at most), with `.hub-meta.jsonl` beside it (every copy has it now); `restore` with `"details": true` puts the names and details back; Changes lists it ("Kept from before": put back…, download…, let go…) and has "Download a backup of the hub as it is now…" (one file; `cd hub && npm run backup:files -- <file> <new folder>` writes the three files out again). Checks: the contract's "kept copy: …" (501 requests in all, the small profile differing only in the quota), `npm run test:backup` (7), the browser check above (kept by the first Apply; still there after a second Apply and three more copies; downloaded and read back; let go by hand). **Not done**: `make memory` with a large details' file put back; Windows; the iPhone's download; putting a downloaded backup back from the reader (by hand: Runbook).

### [x] G5. A review of Organize and of the search box

claimed: `claude/project-thread-kj3jgg`, 22 November 2026. Five findings, each fixed with a check: `REVIEW.md` 175 (a top folder holding nothing the reader lists was in no table), 176 (Apply gone on with after a stop: a tag renamed twice, a step marked done that the hub did not have, the record cut short; the browser check "organize: Apply stopped part way, and gone on with") and 177 (**a locked tag renamed lost its lock and its files were served**: the server now moves the lock with the rename, the contract's "a locked tag renamed: …"; a tag shut on this device cannot be renamed in Organize, "organize: a tag locked on this device"; and a search result drawn under newer words, "the search: nothing drawn for other words"). Untrusted text and locked names in results were read and found sound. And 178: a stop in the tags, the collections and among the removals, driven by "organize: Apply stopped at the collections and among the removals" (nothing doubled or lost on the hub; the record was short, fixed). **Not driven**: a stop inside the folders step, which is the Move over page's own (`applyMoveOver`, its steps kept as done; read, and covered by `test:offline` part `move`).

- **Where**: `hub/app.js`, `openOrganize` to `orgApply` and the `org*` functions; `hub/js/organize.js`; the reader's
  search: `findBox`, `matchesFind`, `runFind`, `findInside`, `drawFound` (`hitMeta`).
- **Look for**: anything locked shown or changed (`gateOf`; the hub sends locked tags and collections shut); tags
  changed outside `saveGroups`, a rename without its record (`renameTag`, `renamesNow`); `forgetMembers()`,
  `autoRun()`, `detailsChanged()` not called after a change; **Apply stopped between any two `APPLY_STEPS` and run
  again: nothing doubled, nothing lost**; untrusted text (names, tags, details) drawn other than as text; a result drawn
  over a newer query.
- **Done when**: the findings are in `REVIEW.md`, each fixed with a check.

### [~] G6. Other devices, during and after

claimed: `claude/project-thread-kj3jgg`, 23 November 2026. **Done**: (1) the browser check "organize: another device changes things while Apply runs" (the 409 brought together, both devices' changes on the hub, nothing asked); (4) "organize: two devices, each with a draft", which found `REVIEW.md` 180: a device that first met the hub while it had no tags had no base, and sent its whole list over what another device had added since (fixed: never the whole list without a base to a hub that keeps revs); (2) `test:offline` part `organize` (and as an iPhone): a second device opens the hub, is away through the Apply, and comes back with a tag of its own: it reaches the hub, what was applied stays, nothing is left to send. **Left**: (3) a reader since 21 November sends its base and is refused when the lists changed (and the hub keeps a group's fields from a reader that does not know them: the contract's "an older reader keeps it"), but a page kept since before 21 November sends whole lists with no base and is written as before. Refusing those after a migration was tried and taken back (`REVIEW.md` 180, (b)): scripts that write the settings are such senders too. **To decide**: how a script says what it is, then refuse the rest.

- **Do**, each as a check:
  - a second device changes a tag or a collection while Apply runs (between its steps): the 409 is brought together,
    nothing lost, the sync dialog asks only a real clash;
  - a device away through the whole migration comes back with changes of its own: they arrive, the migration is not
    undone (extend `test:offline` part `move` to Organize's Apply);
  - a device still on the reader before PR 85 (its kept page): it can write nothing back over the migration;
  - two devices with drafts of their own (a draft is the device's), both applied.
- **Done when**: the checks pass.

### [x] G7. The real size

- **Do**: get the user's counts (files, top folders, tags, collections, notes; ask them, or give them a read-only
  command to run). Make a scratch workspace that size; time Organize opening, filtering and applying in Chromium at a
  phone's size with the CPU slowed four times; check the tags stay within 2000 tags of 40,000 items in all and the
  settings within their limits (`API.md`); `make memory` with that many tags on both profiles. A plan that would pass a
  limit is refused before Apply and says why (a check).
- **Done when**: the numbers are in `TODO.md`, within the limits.
- **Done (23 November 2026)**: the user's counts, from `hub-counts.mjs` (numbers only): 2,434 files, 9.45 GB, 62 top
  folders, folders 8 deep, 199 files in the largest folder, 14 tags of 146 items, 12 collections, no sheets, 3 locks,
  112 notes, 20 lines of details. `cd hub && npm run test:size` (`hub/test/size.mjs`) makes a scratch hub with those
  counts and migrates it through Organize in Chromium at a phone's size, the processor slowed four times, each step
  against a bar; it passed three times running, and once on the small profile. Measured (slowed four times): the
  reader started 1.6 s; Organize open 0.3 to 0.6 s with all 2,434 lines in its table (21 drawn); a filter 0.25 s; a
  sort 0.1 s; the Folders tab 0.3 s; a folder confirmed 0.3 s each; Changes 0.3 s; Apply of 62 folders 3.1 to 5.2 s;
  the reader started again on a Kind's page 1.2 to 2.5 s. After it: 212 tags of 2000, 428 things of 40,000, the
  largest tag 11 of 2000, 12 collections of 500, `hub.json` 18 KB, the tags' file 56 KB, an answer with the settings
  70 KB of the megabyte. `make memory` (2000 tags of 40,000 items, ten times past this) passes on both profiles.
  **Found**: the hub keeps a tag's first 2000 items and lets the rest go without a word, and "pick every line" stops
  at 2000 without saying so: with 2,434 files, one tag put on everything would have lost 434. Now a plan past a limit
  is refused before Apply and says why (`overLimits` in `organize.js`; `REVIEW.md` 182), and the bar says 2000 is the
  most at once.
- **Not measured**: the bytes (every scratch file is a few hundred bytes: the count is what Organize's table, the tags
  and the settings grow with; "check by content" hashes on the hub and takes as long as 9.45 GB take to read there);
  the iPhone itself (G8); Windows.

### [x] G8. The user's devices (the user does these; prepare the steps and record what they say)

- **iPhone, the installed app**: Organize (the table scrolling, the side sheet swiped down, Apply), and with it what
  PR 85 changed on a phone (full screen and its toggle; the search panel centred with no dashed outline; the Kind marks
  on results).
- **Windows**: `npm run test:own:win`; the contract's "files: when each was added" must say True.
- **Done when**: the user has said so; `TODO.md` and `REVIEW.md` say "seen on the iPhone" and "run on Windows".

- **So far (23 November 2026)**: the user said the iPhone "looks fine" (not said which of the things above were tried). Windows: the build failed on the user's machine at `enum { OUT, TAG, BODY }` (`OUT` is a macro of the Windows headers); fixed on `claude/project-thread-kj3jgg`, to be run again there (`WINDOWS.md`).

- **24 November 2026**: the user tried Organize's Apply themselves, with the hub out of reach and in reach, synced and applied: "its good". The Windows run is let go by the user ("dont worry about the windows test rerun"): the fix for `OUT` is in, **not built on Windows since**. Not said for each of the phone's things above one by one.

### [~] G9. What the hub runs

- **Do**: PR 85 merged into `claude/new-system`; `claude/new-system` brought up with `main` (merge `main` in and
  resolve); one joint pull request when the user decides ("Several threads at once"). The hub's computer runs a build
  with all of it. **An older hub drops the hub names silently** (`meta_fields` in `hub.cpp` keeps only the fields it
  knows), and the device takes them for sent.
- **Done when**: the user's hub runs that build and every device has reloaded twice.

- **24 November 2026, the joint branch**: `claude/project-thread-kj3jgg` holds `claude/new-system`, `main` (merged keeping this tree: its five commits are the revert of PR 71, whose work lives here, and the themes and affirmations already brought over), the migration gates, Writings (`claude/project-thread-xmakco`), the keyboard shortcuts, the Look menu and the phone's quick row (`claude/project-thread-d64x2z`) and step 8b with step 8's leftovers (`feature/step-8b`); the page-break highlights were in `claude/new-system` already. One pull request into `claude/new-system`. Left: the user merges it, the hub's computer pulls and builds it and the hub is restarted, every device reloads twice. Not in it (not asked for): `feature/organization-migration-readiness` (tag thumbnails from what is shown), `feature/collection-app-signs`, the crossfade (`claude/project-thread-sjesyo`), YouTube Shelf's themes (`claude/project-thread-co5vo9`).

## Decisions waiting on the user

- ~~G4: how the state before the migration is kept~~ Decided 22 November 2026: **both** (a protected copy on the hub with `.hub-meta.jsonl` beside it, kept until let go by hand; and a backup to download in Organize before Apply).
- Whether step 8 (content identity, `ORGANIZATION.md` F4) comes before the migration. Organize finds exact copies by
  the hub's SHA-256 on a press already; without step 8, files from before the hub's index are not merged by content.
- Whether "Opened" in Organize stays per device.

## Runbook: the user's migration, once G1 to G7 are ticked

1. The hub's computer runs the branch with all of the above (G9): pull, `cd server-cpp && make` (on Windows, stop the
   hub first), restart the hub; reload the reader twice on every device.
2. Back up by hand, from the top of the workspace: `hub.json`, `.hub.tags.json`, `.hub-meta.jsonl`
   (`mkdir -p ~/hub-backup && cp data/hub.json data/.hub.tags.json data/.hub-meta.jsonl ~/hub-backup/`).
   Or from the reader: Organize → Changes → "Download a backup of the hub as it is now…" (every lock unlocked first), and
   keep the file off the hub; `cd hub && npm run backup:files -- <the file> <a new folder>` writes the three files out of it.
3. On a computer, not the phone: Organize → a first part (one folder, a few tags, one pattern) → Apply → look around:
   the Kinds, tags, collections, search, Music, and the phone with the hub on and off.
4. Then the rest, a part at a time.
5. If something is wrong: Organize → Changes → "Kept from before" → "put back…" (unlock every lock first), with "Also
   the names and details…" ticked to have those as before too; from a downloaded backup only by hand (with the hub stopped); copies taken off from "removed folders…" within seven
   days.
