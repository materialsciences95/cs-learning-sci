# Notebook, Writings, and applications: one flow

Discussion opened 22 November 2026. Proposal, not an approved design or an implementation.

Scope: cs-learning `claude/new-system`; job-app-app `main`. Continue this thread here as decisions are made. Do not migrate real data as part of this discussion.

## What we are trying to make easy

Read a funding or grant roundup, keep useful passages and thoughts, decide what to apply for, build a strong application from that material, and track it through submission. The user should not have to choose between two notebooks or work out which app owns their latest draft.

Proposed path:

**Roundups → read and annotate → start an application → gather evidence and outline → write → submit and track.**

The same application should open from the job app and from its source material in the hub. Opening a source beside the draft should preserve the cursor, unsaved text, and route back.

## Catch-up: what is actually on the branch

Evidence: the checked-out Git history at `6f3c358`, `ORGANIZATION.md`, `TODO.md`, `MIGRATION-READINESS.md`, and Writings' model and tests. GitHub API access returned Forbidden in this environment; PR comments, reviews, checks, and currently open PRs have not been inspected. The links below identify merged PRs visible in history, not claims about current GitHub review state.

- [#72](https://github.com/klyle-11/cs-learning/pull/72), [#73](https://github.com/klyle-11/cs-learning/pull/73), [#74](https://github.com/klyle-11/cs-learning/pull/74), [#75](https://github.com/klyle-11/cs-learning/pull/75): the organization groundwork through step 5. Kinds, tags and collections are becoming the navigation backbone; storage paths are implementation details.
- [#76](https://github.com/klyle-11/cs-learning/pull/76): Writings. A blank writing page, block outline, source-note embeds, search beside the draft, versions and publication. The hub keeps it offline and merges it between devices.
- [#77](https://github.com/klyle-11/cs-learning/pull/77), [#78](https://github.com/klyle-11/cs-learning/pull/78), [#79](https://github.com/klyle-11/cs-learning/pull/79), [#80](https://github.com/klyle-11/cs-learning/pull/80): steps 6 and 7, sync dialog and Music page work.
- [#85](https://github.com/klyle-11/cs-learning/pull/85): Organize, names by pattern and search work; merged in `63302aa`.
- [#86](https://github.com/klyle-11/cs-learning/pull/86): keyboard shortcuts and apps in search; merged in `2234b3e`.
- [#83](https://github.com/klyle-11/cs-learning/pull/83): step 8's first part; merged in `7cca4b5`. Content indexing, identical-byte sets and origin work have landed. One retained copy per set, grouped search/Kind results, item-based auto-download counts and work identity remain listed as unfinished.
- PDF selections across page boundaries have also landed in this branch, but the installed engine remains 0.10.2. The `spread` offline test explicitly skips until the engine release is available.

**The overhaul is advanced, but “merged” does not mean migration-ready.** `MIGRATION-READINESS.md` still describes #85 as a draft and step 8 as unbuilt; history and the newer TODO supersede those statements. Its unticked migration gates must be checked against current evidence, rather than assumed complete. Full browser/offline stability, migration-wide preservation, undo/backups, other-device behavior, realistic scale, iPhone/WebKit and Windows are still documented concerns. This discussion does not certify those gates.

## The overlap today

| Capability | Hub / Writings | JobAppApp / Notebook |
| --- | --- | --- |
| Sources | Documents, tags, highlights, annotation threads | Discover imports roundups, selected passage starts an application |
| Drafting | Block tree, outline, embeds with source links, versions, publication | Markdown notes and drafts, versions, signatures, PDF export |
| Application management | No dedicated opportunity lifecycle established here | Organization, type, deadline, stage, preparation and application details |
| Persistence | Hub/device registers and Writings merge model | Notebook Yjs workspace and companion sync; desktop SQLite remains separate |

The current feed defaults to `#funding-applications-8th-house` and is configurable. It imports supported hub files into Discover during sync. `frontend/scripts/hub-feed.mjs` expands hub targets itself; the new organization model makes that duplicated interpretation an integration boundary worth testing.

Notebook's Electron window is currently another device of the companion-served browser app. `pwa.md` explicitly says desktop jobs and phone applications are not linked yet. Sharing a desktop window, themes, certificates and affirmations has not unified their application records.

Writings already offers much of the desired research-to-draft behavior. Rebuilding that inside Notebook would leave two source browsers, annotation paths, outlines, draft histories and offline systems to maintain.

## Proposed direction

**One application workspace, with the hub supplying research and Writings supplying composition.** Keep JobAppApp responsible for opportunities, deadlines, stages, submission requirements, signatures and submission records. Let Writings own the body and outline of linked long-form documents. These are ownership boundaries behind a continuous interface, not additional choices the user must make.

Do not immediately replace Notebook's editor or move its data. First prove a linked flow; migrate only after editing, export and offline parity are demonstrated.

### What the user sees

1. **Inbox / Discover:** one chosen hub tag supplies roundups. Show new, read and already acted-on items. Opening a roundup uses the hub's reading and annotation experience with a clear return to applications.
2. **A passage or note → Start application:** prefill the source, quoted passage and any reliable opportunity details. Ask only for missing essentials. Link the original source and annotation; do not leave an unexplained duplicate document.
3. **Application workspace:** a compact header with title, organization, deadline and stage. Below it, Overview, Sources and Drafts. Preparation can be a document template within the same workspace, not another notes system.
4. **Draft:** open Writings with the relevant application context. Bring in sources filtered to this application, reuse the existing outline, and show a source beside the draft. On phone, use the existing lower sheet so the draft remains visible.
5. **Submit:** prepare a version for each requested deliverable, check requirements, copy/export, then explicitly mark submitted. Keep an immutable record of what was submitted. Writings' “Published” state must not imply an application was submitted.

General essays remain ordinary Writings pieces; an application can link several pieces (statement, cover letter, proposal), and a reusable piece may inform several applications. Avoid forcing every writing into a job record.

### Decisions behind the interface

- A stable application id links desktop and Notebook records. Define a reversible mapping and duplicate handling before any merge. Similar titles alone cannot identify an application.
- Keep stable links from application → piece and piece → application; require confirmed capability before promising direct cross-app navigation. Current APIs do not establish this contract yet.
- Preserve source identifiers, annotation ids and origin information. Since work identity is unfinished, support current paths with explicit repair/moved-source behavior; do not wait for an unimplemented universal id.
- Do not synchronize one editable draft through both Yjs and Writings' register model. Choose one authoritative representation for each document and build an adapter at the boundary. Edits on an offline phone must not become a second independent draft when the hub returns.
- A live source embed and submitted evidence have different needs: source cards can refresh, while a submitted version retains the quotation and source details as they were at submission.
- A missing hub must leave retained sources and drafts usable. Explain unavailable material without blocking writing. Apply the hub's lock and pairing rules to every cross-app lookup and preview.
- Centralize tag expansion behind a supported hub interface when practical. Until then, contract-test the companion against new-system's nested tags, collections, exclusions, note targets, locks, moved paths and duplicate-byte sets. Existing main-branch tests do not prove that compatibility.

## Smallest useful implementation sequence

1. **Prove one journey without migration:** one real-shaped roundup, one passage, one application and one linked Writings piece. Return to the source and application without losing text. Use scratch data.
2. **Define the bridge:** application/piece/source link shapes, ownership, exported submission snapshots, offline behavior and errors. Decide whether the first bridge is navigation-only or also creates a piece. Keep it narrow.
3. **Unify application identity across the two job UIs:** inventory desktop-only fields and workflows; implement an id mapping, previewable import and undo, retaining both stores until read-back and round-trip checks pass. Sequence this alongside the bridge; do not couple it to a full hub migration.
4. **Replace duplicate drafting gradually:** keep existing drafts editable and exportable; allow explicit conversion of a copy with provenance and a retained original. Check signatures, Markdown, rich paste, versions, PDF output and phone keyboard behavior before making Writings the default.
5. **Reduce navigation after observation:** one source list, one writing destination and consistent “back to application.” Remove redundant entry points only when the combined flow actually covers them.

## Checks that would justify shipping

- A synced roundup appears once; starting an application again offers the existing link rather than silently duplicating it.
- Annotation → outline → draft → source → application works on phone and desktop, preserving draft text and cursor.
- Desktop and Notebook open the same application id with the same stage and deadline after sync.
- Two offline devices edit, reconnect and converge without lost blocks or duplicate application records.
- Renamed/nested tags, excluded collection items, locked sources, moved files and duplicate-byte sets yield the intended source list.
- The hub/companion can stop during writing; retained content opens, saves locally, and syncs when it returns.
- A submitted version remains unchanged after a source note or live draft changes.
- Existing Notebook documents survive conversion and can still be exported; failed conversion leaves the original intact.

## Questions for the next discussion

1. Should an application's Drafts view always open Writings, or retain quick standalone Markdown drafts alongside linked pieces? Recommendation: make Writings the eventual common editor, with quick notes kept lightweight.
2. Which desktop-only features are essential in the combined workspace? Inventory them before choosing which UI becomes the default shell.
3. Should one application correspond to a hub collection, or should application context be supplied by the bridge? Recommendation: begin with bridge context; avoid creating organizational clutter before the flow is proven.
4. Which submission formats are required beyond the current PDF/copy workflow (Word, portal answers, attachments)? These determine whether Writings can replace Notebook drafting.

## Evidence from this setup

JobAppApp main: typecheck, production web build, 22 Chromium browser tests, sync/feed/affirmation checks, CRDT and certificate checks passed. Hub new-system: compiled, 503 contract requests, 129 anchor checks, 73 engine-file checks, links tests and 16 Writings model checks passed. Served-folder tests passed after adding this machine's local address to the test command's proxy exclusions. Scratch hub startup and document listing verified. Full hub browser/offline migration gates, Safari, Windows, packaged Electron and the proposed combined journey were not validated here.

## Implementation plan — 22 November 2026

The user asked to start implementation and push frequently. First deliverable: link an existing Writings piece from an application's Drafts view. This is an additive navigation bridge; existing Notebook drafts remain editable, and Writings remains the only owner of linked text.

- [x] Hub: copy a stable piece URL scoped to the current workspace; opening it selects that piece rather than the last-used piece. A missing/taken-out piece is reported explicitly, never silently replaced by another draft.
- [x] Notebook: retain labeled piece links per application through validated backup and CRDT sync; add/open/remove links from Drafts without changing existing draft text.
- [x] Validate real hub navigation and Notebook persistence, invalid URL rejection and unchanged existing drafts on phone and desktop.
- [ ] Next slice: return-to-application navigation and source context; then desktop/Notebook identity mapping. Automatic piece creation, editor replacement and migration are deferred.

This branch is intended for a Writings PR into `claude/new-system`. The organization and migration work is on `feature/organization-migration-readiness`. JobAppApp changes are intended for a PR into its `main` branch.

### First implementation checkpoint

Hub piece links implemented and checked on desktop and phone Chromium (eight navigation assertions; 16 model checks). Notebook linking is being built on the matching feature branch in job-app-app. The user additionally requested application documents and forms available while in Writings: add a companion view beside the editor, with a phone sheet preserving the draft/caret. This requires a separate authenticated application-context/navigation contract; a plain outbound link alone does not satisfy it. Do not weaken the hub's framing policy to embed an arbitrary URL.

### Embedded prompts and parallel work — 22 November 2026

The user refined the application companion idea: **embed application fields as italic prompts within the piece, like notes/clips, with answers in the writing**, rather than input boxes or a separate forms panel. The first explicit handoff is now built: choose populated application fields in Notebook, copy the structured prompt embed, paste in Writings. Each prompt retains its application id and field name; its display is italic plain text and there is a paragraph beneath for an answer. Snapshot only: no automatic field refresh, form submission, or answer write-back. Requirements beyond 4,000 characters are refused without truncation.

Notebook export checks pass on phone/desktop Chromium. Hub model: 17 checks; targeted browser checks: seven prompt persistence/rendering assertions, eight piece-navigation assertions, four desktop shortcut assertions. Clipboard handoff does not need cross-app framing permissions. The browser persistence checks wait for the actual saved file, not a transient save-status label.

Ctrl+4 (Cmd+4 on Mac; Alt+4 fallback) toggles the browser Fullscreen API. Ctrl+W/Cmd+W closes the active hub tab, with Alt+W fallback; the existing last-tab behavior returns Home. Writings and YouTube Shelf hand these keys to the reader. Browser-reserved keys can still be intercepted outside the installed PWA. Native Windows/macOS and Safari remain untested.

A second agent is now working in job-app-app on the main desktop UI as a retained tab shell, Notebook styling, and shared data/sync beyond Notebook. Its checkpoints live on job-app-app's matching feature branch and in its unification plan. Hub and job application data ownership still needs explicit mapping; do not claim whole-app sync or live application-field embeds from this first clipboard slice.

A Notebook application started from a synced Hub roundup now carries its source path when you copy prompt embeds. **Open source roundup** opens that document in another reader tab. Phone and desktop Chromium checks cover the prompt, saved answer, reload, and navigation. The source link uses the path stored at import, so a rename or an unavailable workspace can make the link unavailable.

Prompts can link back to Notebook. A paired Notebook uses its companion address, so another device with the same synced application can follow the link. Writings asks before leaving the Hub. Tests cover selecting the application by ID and opening the confirmation on phone and desktop Chromium.

The targeted `writings,keys` offline suite passed. It covered saving with the Hub stopped, merging edits after reconnecting, and retaining drafts when keyboard navigation leaves Writings.

### Reviewed and continued by Claude — 23 November 2026

The user asked for this work to be continued in the project's threads. It was reviewed against a real `hubd` built here and continues on `claude/project-thread-xmakco` (this branch plus the commits below). Please do not keep pushing to `feature/notebook-writings-ux-thread` in parallel: start from `claude/project-thread-xmakco`, or the two will diverge.

The project's rule stands, whatever the note above says about an intended PR: several threads are working at once (migration readiness, organization step 8b, keyboard shortcuts), so no separate PR; one joint PR into `claude/new-system` when all are done.

Found and fixed (details: `REVIEW.md` 175, 176; `TODO.md`, "Reviewed and carried on"):

- An older cached reader (a phone opens one reload late) reads an application prompt as a plain note, keeps its stamp, and the merge's tie-break preferred that cut-down copy, so it would have replaced the full prompt on every device. "Update devices before editing" was not a safe mitigation. The merge now keeps the full prompt.
- The Ctrl+W browser check raced the front page being drawn and failed on first run.
- Pasting the same prompts twice duplicated them. A second paste now updates the existing prompt (same application and field) in place and adds only new ones.

Still open, in order: reconcile `closeTab` with the keyboard shortcuts thread (agreed: `mod+w`, `ctrl+w`, `alt+w`); confirm whether Ctrl+W/Cmd+W reaches an installed window at all; the Notebook side in job-app-app was not readable from this session and is unreviewed; the four "Questions for the next discussion" above still need the user's answers before the companion view, identity mapping or any draft migration.

### The job app's side read against the hub — 23 November 2026

job-app-app PR #11 (`claude/redesign-map-docs` at `4f29012`, which contains this thread's job-app branch at `1285179`) was reviewed against the hub: `docs/threads/notebook-writings-jobapp-review.md`. Job-app agents: read sections 3 and 4 there before PR #11 or PR #10 merges. In short:

- The clipboard handoff and both kinds of link work for the normal case. Six hub-side defects were fixed on `claude/project-thread-xmakco` (see TODO.md, "The job app's side, read"). **The piece link's `workspace` is now the hub's workspace id, not the folder path**; old links still open. `writingLinks.ts` accepts it unchanged.
- For job-app-app to fix: Copy is disabled whenever "Application requirements" passes 3,974 characters, which is the default when an application is started from a whole roundup (P1); the label is sent twice (P6); one invalid writing link rejects a whole workspace on restore and merge (L10); "Open application in Notebook" lands on the companion's origin, not the desktop tab's data (L2); re-copying the inventory turns a newer desktop title into a "change" back to the old one (I3); an untitled job's placeholder is offered for write-back into SQLite (I10); a deleted application comes back empty (I9).
- To decide with the user before merging: the companion storing sync history and attachments as hub workspace files (section 3), and one application id scheme between PR #10 and PR #11 (I1, I2). Both decided since: the folder (below), and one application id (below, "One application id").
- The redesign map's unknowns about the hub are answered in section 5, with file and line.

Later the same day the job-app fixes named above were made on job-app-app `claude/project-thread-xmakco` (on top of PR #11; its `docs/unified-app.md` has the checkpoint). The prompt format is still `NOTEBOOK-PROMPTS/1`, but `text` is now bare (no "Label: " prefix) and long requirements arrive as `details`, `details-2`, …. Open between the two sides then: surplus parts after an edit (TODO.md here), one application id, and where the job app's sync files live. All three are settled in the sections below.

### Old parts of edited requirements — 23 November 2026

Asked: "Fix the old parts lingering". Settled on the hub's side alone; the Notebook sends what it sent, and `NOTEBOOK-PROMPTS/1` is unchanged.

- The rule: a paste that holds `details` holds all of that application's requirements as they are now. A `details-K` in the piece that the paste does not hold is of an earlier version.
- Nothing written under it: the prompt and the empty paragraph under it go. Something written under it: nothing goes; the prompt stays, faint, "From an earlier version of the requirements", with "Take this prompt out (your answer stays)".
- A part still asked whose words changed under an answer: the new words, and "The requirements changed since this was answered" until "Dismiss". With no answer it is only updated.
- Copying only other fields (the requirements unticked), or another application's prompts, removes nothing and marks nothing as earlier. (Any field whose words changed under an answer is marked "changed", whatever else was copied.)
- The toast after a paste says what happened: "1 updated, 2 taken out, 1 kept because answered."
- Across devices: a part taken out on one device while an answer is typed under it on another ends with the answer kept under its prompt, marked as of an earlier version, whichever device syncs first (`drop` in `hub/js/weave.js`; TODO.md, "Old parts of edited requirements"; REVIEW.md 177). Since the review the same day (REVIEW.md 179) this holds wherever under the part the answer is typed, and after the removal was undone and done again; requirements that grow back bring the same block back where it was ("brought back"), not a second prompt.
- For the job app's agents: nothing to change in what is copied. Keep `details` as the first part's field and `details-2`, … for the rest, and never send a later part without `details` and mean "these are all". `frontend/scripts/prompts.test.mjs` there checks the pair against this repository's `weave.js` when it is checked out beside it. Its docs (`docs/unified-app.md`) do not say this yet.
- Open: a part the piece never had comes in at the caret, not after the part before it; an answer is tied to its prompt only by its place, so words of the person's own after the last part (no heading between) count as its answer and keep it; a reader from before 23 November strips the removal and the marks from the file it saves, so they can flap until an up-to-date device that holds them opens Writings again (nothing written is lost); not seen on the iPhone, a Mac or Windows.

### The job app's folder in the hub is agreed — 23 November 2026

The owner decided: "Job app should live in its own repo I think, with data that's being used in creating applications etc being synced, so I guess those should be in the hub". This answers "Hub and job application data ownership still needs explicit mapping", above, for the files the companion keeps.

- The job app stays its own repository and program. Its companion (and, for attachments, its desktop app) keeps the Notebook's sync history (`Apps/JobAppApp/sync/<sha256>.bin`) and attachments (`Apps/JobAppApp/attachments/<sha256>.bin`) in the hub's workspace, from the hub's own computer. The hub's earlier offer of a place in its state folder is withdrawn.
- The contract is `server-cpp/API.md`, "A folder another program keeps: Apps/JobAppApp/": the routes (the ones any upload uses; `DELETE /api/file` for compaction), locks, and the budget.
- For the job app's agents: never send `merge=1` or `replace=1` for these files (you do not today); name files by the SHA-256 of their bytes; keep naming the workspace (`X-Hub-Workspace`). A file you take off is kept aside by the hub for seven days and counts against the quota until then. Attachments have a total (512 MB) and a release command since the same day, both the job app's (`npm run attachments:report`, `attachments:release`), and a released attachment goes through `DELETE /api/file` like a compacted sync file. Never `DELETE /api/folder` on the folder: the hub refuses it (409).
- Any device paired with the hub can read these files and put one in. That is accepted and written down; do not keep anything there that must be kept from a paired device, and do not treat a file found in `sync/` as coming from the companion.
- On the hub these files are never the user's documents: not listed or searched, in no set of copies or versions, never what an upload is merged into, and in Organize a line saying "kept by the job app" with nothing offered. One rule: `hub/js/keptby.js` and `kept_by_another` in `hub.cpp` (`REVIEW.md` 178; `TODO.md`, "The job app's folder, agreed").
- Found and fixed on the way: a document of the user's uploaded with the very bytes of an attachment was not written, and was tagged as the attachment.
- Found in review the same day and fixed (REVIEW.md 179): "remove folder…" on `Apps` took the job app's folder with it, its dialog counting only the user's files. Not offered there now, and refused by the hub. Details (a name in the hub) are not taken for a file of the folder.
- Open: writes to the folder kept to the companion (signing, or loopback only; loopback is the agreement today, not enforced by either side); whether the hub's own apps' settings files should be shown the same way in Organize. `SUITE.pdf` was printed again. Checked on Linux with Chromium only: not Windows, a Mac or the iPhone.

### One application id (23 November 2026)

Asked: "Do application Id first". Built in job-app-app (its `docs/unified-app.md`, "Checkpoint: one application id, restore, the Notebook tab, the hub's folder"); nothing in the hub's code changes.

- A new application for a desktop job is `desktop-job-<job id>`, the same on every computer and what PR #10's feed makes. One made before as `desktop-<64 hex>` keeps its id: no migration, no alias. Before one is made, the one that stands for the job is looked for under either form.
- An application deleted in the Notebook can be restored there (I9). It comes back empty, under the id it had where the synced document remembers it, and as `desktop-job-<job id>` where it does not.
- For the hub: prompt blocks and the link back are keyed on the `applicationId` the paste carries, whichever form. A piece with old-form ids goes on matching. Only an application restored without the document's memory has another id, and then its prompts pasted again come in as new blocks beside the old ones; nothing is removed or marked across ids. The old ones are taken out by hand.
- "Open application in Notebook" (L2) is fixed on the job app's side: the companion's page offers "Open in the desktop app", through the scheme `jobappapp://application/<id>`. The copied link is still the companion's https address, so Writings is unchanged; from Writings on a computer it is two presses. Proposed, not built: Writings offering the desktop link itself through `goOutside`.
- Not checked: any of it with a real Notebook and a real hub together beyond `test:prompts`; Electron, macOS, Windows, Safari and the iPhone cannot be run here.

## Tied to the tag (24 November 2026, asked)

- Asked: "I'd think it would be tied to the tag that job app syncs with"; of the two directions, "Both directions".
- Notebook to Writings: at each sync with a tag set, the Notebook sends every application that is not archived and has something to answer to its companion (`POST /hub/applications`), which keeps them as `Apps/JobAppApp/writings/applications.json` in the hub's workspace. The reader reads that file when Writings opens and makes a piece for each application, under the tag. Contract: `server-cpp/API.md`, "The one file the hub reads".
- Writings to Notebook: a piece made so, published, is a page under `Apps/Writings/` with the tag and `application: "<id>"` in its front matter. The Notebook's tag sync brings it in as a version of that application's draft; published again with other words, as one more version. A page for an application the Notebook does not hold arrives in Discover, as any tagged file.
- The hub sends nothing to the companion and asks nothing of it. Copy and paste works as before.
- Not checked: a real Notebook, companion and hub together on one computer, beyond the job app's round trip test and a scratch hub in Chromium.
