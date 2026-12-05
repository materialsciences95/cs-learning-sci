# The hub's organization system: the plan

Written 21 November 2026 with the user, in one conversation, and decided there point by point. It is the plan for how the hub is got around from now on: Kinds, tags and collections in front, folders only where things are kept. `TODO.md` ("The hub's organization: Kinds, tags, collections") has the steps and what is built; this file is the reasoning and the decisions, kept whole so that an agent picking up a later step has them without the conversation.

Read Section 13 first: it lists what the user decided and what is still open, and it wins wherever an earlier section still says "proposed" or points at an old question number. Where this file says "you", it is the user.

**Where it stands (21 November, afternoon):** most of the questions are answered. Section 13 is the list of what you decided and what is still open, and it wins wherever an earlier section still says "proposed" or points at an old question number.

**Going deeper (21 November, evening):** each step of the work order now has a second level under it, for whoever builds it: approach, design, security, memory and storage, checks, and the holes found while reading the code. It is in Section 10 ("The steps in depth") and Section 12 ("These steps in depth"). Nothing decided was changed; what the reading turned up that needs your word is listed at the end of Section 13.

**How to read it.** Each section says what was **decided** (your words), what is **proposed** (mine or the coordinator's, not yet confirmed by you), and what it means for the hub as it is built today. Open questions are collected at the end, with a recommendation for each.

---

## 1. The short version

- The hub becomes **the library**, not a mirror of your drives. You cherry-pick from any drive into it, and your drives stay as messy as they are.
- **Nothing shows as a folder.** Every upload route stays, but what arrives is a set of items, each with a **Kind** (Book, Document, Music, Picture, Video, Code, Clip, Note…). Folders survive only as **tags**.
- **Tags** are your own grouping, on documents and on notes alike. Optionally nested with a colon, like `mit-courseware:distributed-systems:week-one`.
- **A Collection** is a named group of tags. It shows everything carrying **any** of its tags, minus an optional **exclusion rule**, and it tells you how many items that rule hides and lets you review them.
- **Kinds carry their own display rules.** Music groups by artist and album from the files' own metadata; track order comes from the track number, then a leading number in the file name, then upload order. Books by author, and so on.
- **Decided since the first draft (21 November):** flatten the view and leave the disk alone; browsing by Kind with the tabs working as now; Pinned stays on the short home. Sheets and Clips wait on the Focus Aid discussion.
- **Browsing is by Kind, one thing at a time.** In Books you see books. The nav keeps a running list of the Collections you made, changed or added to lately.
- **One hub server**, which every device talks to. Re-uploading something already there **merges**.
- **The big constraint:** the hub's notes, highlights, tags and the copies kept on your phone are all keyed by **file path** today. Flattening has to happen in what the hub *shows*, not by moving files on disk, or every one of those breaks. Section 8 is about this.

---

## 2. How the hub is organized today (what this plan changes)

Read from the code on `main` (21 November 2026).

| Thing | How it works now | Where |
|---|---|---|
| Folders | The workspace *is* the disk. Every top folder is listed in the file list and the front page, under a kind worked out from what is inside it (Notes, Code, Mixed, Audio, Video, Galleries, Books and documents). | `CATS`, `kindOf` in `app.js` |
| Folders served where they are | A link to a folder elsewhere on the hub's computer (your music library, say). Read-only to the hub: nothing is ever written into it. | `served.json`, `API.md` "Folders served where they are" |
| Tags | `hub.json` `"tags"`: each tag is a list of **targets**, which are paths (a file, a folder ending in `/`, a heading, a note). A markdown file can also give itself tags in its front matter (Focus Aid clips do). | `API.md` "Settings", "Listing" |
| Collections | `hub.json` `"collections"`: your own folders in the reader, nested by `parent`. Each holds items: a file path, a folder path, a `#tag`, or another collection. | `hub/js/collections.js` |
| Sheets | `hub.json` `"sheets"`: a rule (highlight types, note or highlight, places, a time, words) that gathers highlights and notes from any documents. | `hub/js/sheets.js` |
| Clips | Focus Aid clips are markdown files under `Focus Aid clips/<device>/`, rewritten by each export, tagged by their front matter. Page captures land in `~/Captures`, served where it is. | `CLAUDE.md` |
| Notes | `notes/notes.json`: each note names its document by **path** (`doc`). PDF and book highlights also carry the file's SHA-256 (`mg.doc`). | `API.md` "Notes and highlights" |
| Kept on the phone | IndexedDB `docs` store, keyed by the workspace root and the **path**. Auto-download follows a tag or collection. | `local.js`, `keepCopy`, `autokeep.js` |
| Versions | "Alike" sets found by cleaned names and SHA-256; "replace the others with this". | `hub/js/alike.js` |
| Per-folder things | A folder's own `FRONTPAGE.md`, its chosen picture (`folderPics`), its **lock** (password), its pin. | `API.md` "Settings" |
| Search | Lines of text in documents; tags and collections as panels when the search is opened empty. | `/api/search`, `drawNow` |

So the hub already has most of the parts. The change is mainly **which of them is the backbone**: today folders are, and this plan makes Kinds, tags and Collections the backbone and folders a detail of storage.

---

## 3. Items and Kinds

**Decided:** contents get Kinds; Kinds have their own display rules; you agreed to Kinds "in general".

**Proposed:**

- Every file is an **item**. An item has a Kind, its metadata, its tags and its notes.
- Kinds, worked out per file (today the hub works out a kind per *folder*, which is the part that has to change):
  - **Book**: EPUB, and PDFs you mark as books (or that look like one: many pages, an author and title inside).
  - **Document**: PDF, markdown, text, scans.
  - **Web archive**: HTML pages, WACZ archives, files of saved links (decided 21 November; Section 9).
  - **Music**: sound files. **Recording** could be its own Kind for voice memos and lectures, so they don't land among albums.
  - **Picture**, **Video**, **Code**.
  - **Clip**: a Focus Aid clip or a page capture. It is a document in every way except where it came from, so it is a Kind, not a separate system.
  - **Note**: your notes and highlights (Section 6).
- You can change an item's Kind. The hub's guess is only a starting value.

**Display rules per Kind** (proposed, from your Music remark):

| Kind | Groups by | Order within |
|---|---|---|
| Music | Artist, then album (from the file's tags; your edits win) | Track number, else a leading number in the file name, else upload order |
| Book | Author, or series | Title, or series number |
| Document | Tag, or date added | Natural A to Z |
| Picture, Video | Date taken or added | Date |
| Clip | Source (Focus Aid, page capture) and tag | Newest first |
| Code | Project tag | Natural A to Z |

**Sorting (decided):** alphabetical by default, so leading numbers in file names sort themselves. **Proposed:** numbers compared by value, so "2" comes before "10" even without zero-padding. The hub's lists already compare this way in places (`localeCompare` with `numeric: true`), so this is making it the rule everywhere, not new code.

---

## 4. Metadata

**Decided:** the hub keeps metadata; you asked whether that means the file's own or what you type in the hub.

**Proposed:** both, in layers.

1. **Read from the file** on upload: a song's artist, album, track and year (ID3, MP4, Vorbis, FLAC tags); a PDF's or EPUB's author and title; a picture's date taken; a markdown file's front matter (already read for `title` and `tags`).
2. **Your edits in the hub win**, field by field, and are kept in the hub's own store, never written into the file.
3. **Editing many at once**: select twenty tracks, set Album and Artist once. Without this, filling in metadata is the chore you were trying to avoid.

The file is never changed, so a re-upload (which merges, Section 7) can't undo your edits, and a file served where it is (read-only) can still have metadata.

**Hole:** reading tags from inside sound files on the server is new work in C++, and has to fit the Raspberry Pi's memory budget (read only the header ranges, as thumbnails already do for artwork). Until then, the page can read them on the device as `thumbs.js` does for artwork.

---

## 5. Tags and nested tags

**Decided:** tags are tags; documents and notes both have them.

**Proposed: nesting with a colon.** You floated colon or hyphen and had not picked. I recommend the colon:

- A hyphen can't be the nesting mark, because names already contain hyphens: in `mit-courseware-distributed-systems-week-one` the hub can't tell where one level ends.
- With `mit-courseware:distributed-systems:week-one` every level is clear. Focus Aid already writes tags like `ch-6:eigen`, so the colon is in use.

How nesting would behave:

- **A parent matches everything under it.** `mit-courseware` in a Collection brings in every course and week.
- **The same word in two places stays two tags.** `week-one` under two courses are different.
- **Renaming a parent** renames everything under it.
- **Search** matches any level on its own: "week one" or "distributed" finds it. Results show the whole path so the two `week-one`s can be told apart. Spaces, hyphens and case are ignored when matching, so "week one", "week-one" and "Week-One" find the same tag.

**Hole:** nested tags are folders coming back in by another door. What keeps them different is that an item can carry several, so a paper is under a course *and* under a topic. Keep nesting optional and shallow, never required at upload.

**Technical note:** tags today are stored as lists of targets under each tag (`hub.json` `"tags"`, at most 200 tags of 2000 items). With every upload making a tag, and every folder becoming one, 200 will be too few. Section 10, step 2 raises it within the memory budget.

---

## 6. Collections and Sheets

**Decided:** a Collection is a named, editable group of tags. It shows items with **any** of its tags. It can have an **exclusion rule**; when the rule is active the hub says how many items it excludes, lets you review them, and lets you refine the rule from that review.

**What a Collection looks like:**

```
Collection "Distributed systems"
  tags: mit-courseware:distributed-systems, papers:consensus, raft
  except: Kind is Video, or tag "draft"
  → 84 items  ·  12 excluded (review)
```

The review shows the 12, with which part of the rule caught each, and lets you drop a part of the rule or add an exception for one item.

**Proposed shape of the exclusion rule:** the same building blocks as a sheet's rule today (tags, Kinds, a time, words), so there is one rule language in the hub, not two.

**What happens to today's Collections:** they hold files, folders, tags and other Collections directly, and can nest. Under the new model:

- A file or folder in a Collection becomes a tag on those items, named after the Collection, and the Collection holds that tag. Nothing you filed is lost.
- A `#tag` in a Collection stays as it is.
- A Collection inside a Collection: **open question 4.**

**Sheets (proposed):** your message pointed out the muddle: Collections group documents' tags, Sheets group notes' tags, but Sheets also include Clips, which are documents. The proposal is to stop having two systems:

- **A Sheet is a Collection that shows notes and highlights** rather than (or as well as) whole items. Same tags, same exclusion rule, plus the note-only parts sheets have now (highlight type, note or bare highlight).
- **Clip is a Kind of document**, so a Collection or a Sheet takes clips in by tag like anything else.
- The word "Sheet" could stay for the note view of a Collection, since that is what the page looks like.

**Hole:** sheets today don't group by tags at all; they group by rule (types, places, time, words). Moving them over means each sheet's rule is translated, and some rules ("every highlight in this folder in the last 30 days") have no tag to become. Those keep their rule as the Collection's *only* filter. So in practice a Collection is "any of these tags, or this rule, minus the exclusion". That's still one system, but it's more than "a group of tags", and you should know that before agreeing.

---

## 7. Uploads, flattened

**Decided:**

- Every upload route stays (files, folders, scans, voice memos, page capture, Focus Aid, served folders).
- Nothing shows in the hub as a folder.
- At upload, **one input names the tag given to everything in the folder**, filled with the folder's name and editable.
- Re-uploading something already in the hub **merges** into what is there.

**Proposed:**

- **Inner folder names offered as extra tags you can tick.** A course folder with a folder per week shows "Also tag by inner folder: week-1, week-2… (as `course:week-1`)". Off by default for Music, since Music orders itself by its metadata.
- **What "merge" means:** the same file (same bytes) arriving again is the same item; it gains the new tag and keeps its notes, metadata edits and place on your phone. A changed file with the same name becomes a new version in the item's alike set, not a silent overwrite (the hub never writes over a file it can't read back; that rule stays).
- **Identify files by their content** (a SHA-256 of the bytes), not their path, so the same song uploaded from your laptop and your desktop is one item, and two different files both called `notes.pdf` stay two. **This is the proposal everything else in this section leans on.** The hub already works out SHA-256 on request (`/api/sha256`) and PDF highlights already name their file by it, so it is an extension, not a new idea. The cost is hashing every file once on arrival, which on the Pi is slow for a large batch of music; it would run in the background.
- **The hub owns its copy of what you cherry-pick**, and remembers where each file came from (device and original path), so it can later tell you "these 40 songs came from the old hard drive". Your drives stay untouched.

**Holes:**

- **Folder names carry meaning.** An album or course folder is often the only thing saying those files belong together. The upload tag keeps it.
- **Folders hold order.** Tags don't. Order comes from the Kind's rule (track numbers, leading numbers, natural A to Z), and a Collection can be given a hand order later if one is ever needed.
- **Served folders can't be flattened on disk** and must not be: the hub never writes into them. They get the same treatment in the view: their files become items with a tag named after the folder.
- **Storing twice.** Copying cherry-picks into the hub is fine. Copying a whole music library is not: for that, serve the folder where it is and let the hub show only what you tag.

---

## 8. What flattening does to what you already have (the migration)

This is the part that can lose things if done wrong, so it gets the most care.

**The core risk.** Notes (`doc`), tags (targets), Collections (items), sheets (`where`), auto-download, pins, folder pictures, locks, and every copy kept on your phone all name files by their **path**. If flattening meant moving files on disk, every one of those would point at nothing.

**Decided (21 November): flatten the view, not the disk.**

- Files stay where they are on the hub's disk. The disk layout becomes a storage detail you never see.
- The hub shows items by Kind and tag; paths stop appearing in the reader.
- Nothing that names a path has to be rewritten. Notes, highlights and phone copies keep working unchanged.

Then, existing folders (proposed):

1. **Each top folder becomes a tag** on everything inside it, named after the folder (`Rosen`, `Music`, `mit-courseware`). Inner folders become nested tags only if you tick them, in one review screen per folder, using the same input as upload.
2. **Today's Collections** become tag groups as in Section 6.
3. **Sheets** become Collections showing notes.
4. **Folder front pages** (`FRONTPAGE.md` per folder) become the front page of the tag made from that folder.
5. **Folder pictures** become the tag's picture.
6. **Locks: open question 6.** A lock is on a folder today, and the folder is going away from the view.
7. **The starter set** becomes a tag, `cs-learning`, as the October plan already intended.
8. A **"show storage folders"** switch, off by default, keeps the old view reachable for a while, in case something can't be found any other way. *Since 5 December 2026 (`REVIEW.md` 262) this is the settings' "show the storage folders" for every workspace, moved over or not, and with it off no folder is drawn anywhere: a folder a tag holds is shown as the files in it (`flatItems` in `app.js`), still stored as the one item.*

### A one-time "Move over" page (asked 21 November)

You asked for a one-time interface to transfer and manage what is already in all the hubs, so it translates cleanly. It is practical, and it is the safe way to do this step. **Proposed:**

- **One page, "Move over", per hub and per workspace.** You have more than one hub on your list and each can hold several workspaces; each is moved over on its own, when you choose, and the page says which are done.
- **It starts with a report and changes nothing:** how many items of each Kind, which folders would become which tags, which Collections and sheets translate cleanly and which don't (a Collection inside another, a sheet whose rule has no tag, a locked folder, two folders with one name, files the hub can't read).
- **Then a review, folder by folder,** with the same input as upload: the tag's name (the folder's by default), inner folders as tags to tick, nested or on their own. "Accept all as suggested" for the ones you don't care about.
- **Clashes are shown, never guessed:** the same file in two folders (one item, both tags), two different files with one name, versions of one document.
- **Before it applies:** it keeps a copy of the hub's settings as they were (`hub.json`), says what will change in numbers, and what your phone will fetch or let go because of it. Nothing on disk moves and no note is touched.
- **Undo:** "put it back as it was" restores the settings copy, for as long as you keep it.
- **It runs on the hub's own computer or any paired device,** needs the hub in reach (it is the one thing here that can't be done offline), and can be stopped and picked up later; what you've reviewed is remembered.
- **Afterwards** the page becomes a short record of what was done, and the "show storage folders" switch stays for anything that can't be found.

### Organize, the dialog (asked and built 22 November)

You asked for "the one time/occasional data migration interface": folder names to tags (suggested, seen and tweaked before confirming), every file in a table with its size and type, its details editable, nested tags, collections, duplicates and similar files; an option in the settings that brings up a dialog, keeps what is done and picks up where it was left. Built as **Organize** (`TODO.md`, "Organize: the migration dialog"; `REVIEW.md` 164). It is the Move over page grown into a workbench rather than a second system: its "Folders → tags" part *is* the Move over review (the same `"moveOver".folders`), and applying confirmed folders before the move over is applied moves the workspace over as that page does. What differs: everything is a **draft kept on the device** (with where the dialog was) and nothing reaches the hub until "Apply", which keeps a copy of the settings first and goes in steps kept as done; and it works on files one by one as well as on folders (tags on or off, details, collections, copies taken off, versions said). Left: the draft does not follow you to another device; a file's Kind cannot be changed yet (step 1's store for that is not built).

**On your phone (offline is a core requirement):**

- Kept copies are keyed by path, and paths don't change, so **every copy you have kept stays kept and opens with the server off.** Nothing is fetched again or evicted by the change.
- Auto-download following a Collection must follow its new definition (any of its tags minus the exclusion). Before switching, the hub shows a count per Collection: "Distributed systems: was 80 kept, now 84, 4 to fetch (12 MB), none let go". Anything that would be let go is listed and kept unless you say otherwise. Fetching checks the room the browser reports (`navigator.storage.estimate()`) first and stops at the first refusal, saying so, as it does now.
- The phone holds its own copy of `hub.json` (tags, Collections, sheets, auto-download). A phone that was offline during the switch and comes back with old-style changes must have them translated, not dropped. The reader already merges lists by time; the new shapes need the same, plus one translation step for old ones, kept until every device has started on the new reader.
- Checked the way this project requires: with the server process stopped (`npm run test:offline`), in Chromium at a phone's size. **Not seen on the iPhone** until you've tried it there.

---

## 9. Browsing and navigation: one thing at a time

**Your thought (21 November):** you like the old Photoshop or PDF reader way of working, where you open files one at a time to view, not a whole library in your face all the time. Separating by Kind should help browsing stay focused: in Books you look at books. The nav keeps a running list of the latest Collections updated, added to or made.

**What's already there:** the search opened empty already works this way (Where you were, Tags, Collections, closed until pressed), and the tab rules already keep few documents open at once.

**Proposed:**

- **The nav has one line per Kind** (Books, Documents, Music, Pictures, Clips, Notes…) and nothing else at the top. Pressing one opens that Kind's page alone, laid out by its own rule. Nothing from another Kind is on it.
- **A Kind's page opens closed.** It shows the groups (authors, albums, tags) as panels that open in place, as the front page's folders do now, not every item at once.
- **Under the Kinds, "Lately":** the Collections you made, changed or added to most recently, five or so, newest first, each one line. This replaces the long Collections list in the nav; the full list stays one press away.
- **Inside a Kind, Lately narrows to that Kind:** in Books, the Collections with books in them.
- **Opening an item is the main act, and more than one can be open** (decided 21 November). The tabs work as they do now: opening anything takes over the current tab unless you ask for another, which keeps the number of tabs down by itself. Nothing about tabs changes; the library just gets out of the way once something is open.
- **Search mode opens straight to the search** (your ask, 21 November). In the Search view mode the hub opens on the search box rather than a page, and the box is large and centred like a search engine's home page, with what is behind it blurred or blanked out. Under the box, closed until pressed, are the panels it has now (Inbox, Where you were, Tags, Collections), and the Kinds join them. My reading is that the short home is what the other view modes open on, and Search mode opens on this instead; say if you meant the search to replace the short home everywhere.
- **Pinned stays on the short home** (decided 21 November), as one line that opens in place.
- **Untagged items are never out of reach** (you asked, 21 November: some things were uploaded as single documents with no tags). Proposed:
  - An item with no tag still has its Kind, so it is always on its Kind's page. Tags are for your grouping; they are not what makes a thing findable.
  - Each Kind's page has an **"Untagged"** group, with a count, and the short home's Inbox line says how many items in all have no tag. It is a list to work through when you feel like it, with select-many and "Tag…" at the foot, as the phone's selection bar does now.
  - A single file uploaded by itself gets the same tag input as a folder, but **empty and optional**. The hub doesn't invent a tag for it.
  - The loose files already at the top of your hub become untagged items in the migration; nothing is tagged on your behalf.
  - "Untagged" can be used in a Collection's rule and its exclusion ("everything in Books with no tag").
- **The hub opens on a short home** (your words, 21 November: you like the front page concept but only really use its top, and the Inbox is still useful). Proposed, top to bottom, all of it fitting on a phone's first screen:
  1. **Your front page's top**, from your `FRONTPAGE.md`: its title and what you wrote at the start, cut after a few lines, with "more" to read the rest. The front page itself is still yours to edit, and is still always kept on the device.
  2. **Inbox**: one line with the count of what came in lately, which opens the Inbox's page.
  3. **The Kinds**: one tile or line each.
  4. **Lately**: the recent Collections, as in the nav.
  5. **Where you were**: the last one or two items you had open, to pick up again.

  Everything that sits lower on today's front page (the library's panels, pinned, the pictures) moves behind the Kinds or one press away. *Open question 10* below asks what, if anything, below the top you'd miss.

### Apps and sites in the nav

**Your ask (21 November):** the other apps and sites (art-gallery-sec, the grid app that shows items from another extension, the job app, Time and Money, Output Designr and so on) should have links in the nav, and perhaps open in the hub. On the phone they open in their own installed apps.

**Proposed:**

- **An "Apps" section in the nav and on the short home**, one line per app, under the Kinds. The list starts from the suite's register (`SUITE.html`: Time and Money on 47822, the job app's companion on 8787, page capture on 8765, Output Designr for phones on 47830) and you can add any address to it (art-gallery-sec, the grid app). It is kept in `hub.json` so every device has the same list. "Capture a page…" in the "+" menu is already one such link.
- **On a computer, an app can open inside the hub** as a tab, in a frame, when the app allows being framed. One that doesn't opens in a browser tab of its own.
- **On the phone, the link opens the app's own address.** A hole to know about: iOS gives a web page no way to launch another home-screen web app. A link from the hub's installed app opens the other app's address in an in-app browser sheet, signed in separately from that app's installed copy. So "opens in their own PWA" may not be possible on the iPhone; this needs trying on your phone before promising it. Not seen on the iPhone.
- **Safety.** Today nothing outside the hub's own address opens without the dialog showing the whole address (`goOutside`). Apps on your list would open without asking, because you put them there; anything else still asks. An app in a frame gets nothing of the hub's: no notes, no files, no storage. This is a change to what is served and gets a line in `REVIEW.md`.
- **Offline.** An app's line is greyed out with the reason when its server is out of reach; the hub can't keep another app for offline use.

### A "Web archive" Kind

**Your thought (21 November):** files of direct image addresses, the JSON files, art-gallery-sec's output.

**Decided (21 November):** HTML, WACZ and the like get the Web archive Kind.

**Proposed detail:** it covers things that are a record of the web rather than a document: saved HTML pages, WACZ archives, files of saved links (the `.json`, `.jsonl`, `.csv`, `.txt` and bookmark files the hub already opens as a gallery, `/cards/`), page capture's kept archives, and what art-gallery-sec and the grid app produce. Its display rule: grouped by site, newest first, each opening as its gallery. Page captures saved as a transcript (markdown with slides) stay **Clips**, since you read and annotate them as documents. *Open question 11* is where that line falls.

**Two holes in "HTML is a Web archive":**
- Some of your HTML files are not saved web pages: the Gauntlet workbook's modules, Chordbook songs and other pages that are apps or lessons. By the ending alone they would land in Web archive. Proposed: the hub's guess is Web archive for any `.html`, except the ones it already recognizes (Gauntlet pages, Chordbook songs), and you can change any item's Kind, many at once.
- The hub cannot open a WACZ today; page capture replays them on its own port (8766). So a WACZ would be listed under Web archive and open through page capture's replay while that is running, and would not open offline on the phone until the hub can read one itself. That is new work, not part of step 1.

**Hole:** on a computer with a wide screen, one-at-a-time can feel empty. The side panes and the existing tabs cover that, so this should mainly change what the nav shows first, not take anything away.

---

## 10. The order of the work

Each step is usable on its own and can be undone. Nothing deletes or moves a file.

1. **Kinds per file** and the browsing of Section 9: the short home, the nav by Kind, each Kind's page (with its Untagged group), Lately, the big search box in Search mode, and the Apps section. Uses only what the hub knows now (extensions, existing metadata). Folders still exist underneath. *This is the most visible step and changes no data.*
2. **Tags made able to carry the load:** nested tags with the colon, search across levels, higher limits within the Pi's memory budget (`make memory` on both profiles).
3. **Collections as tag groups** with the exclusion rule, its count and review. Today's Collections translated, old shapes still read.
4. **Uploads flattened:** the tag input at upload, inner folders as optional tags, merge by content.
5. **Existing folders become tags** (the migration of Section 8), through the one-time "Move over" page: a report first, a review per folder, a copy of the settings kept, and the "show storage folders" switch.
6. **Metadata:** read from files, edited in the hub, edited in bulk. Music's display rule fully on its metadata. The Music page tailored to listening; the quick voice memo button; the Studio page.
6½. **A sync dialog for conflicts and merges** (asked 22 November: "must need a sync dialog then, for conflicts, same w merges"; "simple cases go thru"): collections sent one at a time with records as tags are (what is left of F1); when both sides changed the same collection or tag, the two side by side, keep one or both; an upload that merges into the same bytes at another path says where and asks. What only one side changed goes through by itself. *Built (22 November): `TODO.md`, "The sync dialog"; `REVIEW.md` 161. Collections go one at a time with a rev each, brought together item by item against the hub's list as the device last had it; a tag's clash is a rename two ways (the rest goes by its records).*
7. **Sheets folded into Collections;** Clip as a Kind. *Built 22 November ("Step 7 in depth", "Where it stands").*
8. **Content identity everywhere** (if you confirm it): the same bytes are one item across devices and uploads; where each file came from shown.

Each step updates `TODO.md`, `REVIEW.md`, `server-cpp/API.md` and `CLAUDE.md`, as the repository requires, and is checked with the server stopped.

### The steps in depth (added 21 November, evening)

A second level under each step above, for whoever builds it. Nothing decided is reopened here. Each step has the same parts: **Approach** (the order to build in), **Design** (shapes and names), **Security**, **Memory and storage** (the hub's computer, the Raspberry Pi, and the phone), **Checks**, and **Holes found** where reading the code turned up something the plan did not say. Read from `main` and from step 1's branch (`claude/project-thread-a5ht06`) on 21 November 2026. Nothing here has been built or run; where a number is from the code it says where.

#### What every step runs into (read this first)

These come from the code as it is, and several steps trip on the same ones.

1. **Settings travel as whole lists, in a body of at most 1 MB.** `PUT /api/config` replaces `"tags"`, `"collections"`, `"sheets"` each as a whole list, and every JSON body is capped at 1 MB (`MAX_JSON` in `server-cpp/src/hub.cpp`). `hub.json` is read whole and parsed with cJSON for each settings request. The limits written in `API.md` (200 tags of 2000 items, each target up to 1000 bytes) already describe more than 1 MB could carry, so the body cap is the real limit today.
2. **The server's memory ceiling is 6 MB at the most and 2 MB at rest, on both profiles** (`PEAK` and `RESTKB` in `server-cpp/test/memory.sh`, measured on 20,000 files). A parsed JSON tree costs several times its text. So no list may grow just by raising a number: anything that grows with the number of files needs its own file, read a piece at a time, and its own step in `memory.sh`.
3. **A device that changed a list while out of reach sends its whole list back, and it replaces the hub's.** `loadGroups` in `app.js`: with `groupsDue` set, `groups = mine; sendGroups()`. Collections and sheets do the same (`collectionsDue`, `sheetsDue`). And the merges used elsewhere (`mergeGroups`, `merge` in `collections.js`) add and never take away: "a removal made on one side is not carried to the other". Today that is a small risk. After a rename of a parent tag, a translation of the Collections, or the Move over, it is a large one: one stale phone would put the old shapes back over the new. **This needs fixing in step 2, before any step rewrites a list** (see "A guard on the settings" there).
4. **A lock is asked by the reader and enforced by nothing else.** `API.md`: "The server only stores these: the reader does the asking, and the files are stored as they are." Any paired device can fetch a locked folder's files by `/raw/`. The gate in the reader is by path prefix (`gateOf` in `app.js`). Decided 21 November, evening: a lock is to stop both the reader and the device, so step 5 makes the server enforce it (see there).
5. **Everything on the phone is keyed by path.** Kept copies are in IndexedDB `docs` under `root|path` (`keyOf` in `app.js`); the document list is one JSON value, `docs:<root>`, in localStorage with a mirror in IndexedDB `kv` (`local.js`, `MIRRORED`). localStorage holds about 5 MB for the whole site. Anything added per file to `/api/docs` is paid for there on every device.
6. **A tag's name is cut at 40 characters by the reader** (`tagName`, and `pickName.maxLength = 40`), 60 bytes by the server, and 60 bytes for a tag a file gives itself (`read_front`). A nested tag is one name, so three levels will not fit.
7. **The reader's page may frame only itself** (`frame-src 'self'` in `CSP_PAGE`), and every other app of the suite is another origin (another port).
8. **Step 1 keeps nothing.** A Kind is worked out each time from the path and the server's `links` mark (`hub/js/kinds.js`). The first step that lets a Kind be changed by hand, or tells a Song from a saved page, has to add the store for it.

For every step: a module of its own in `hub/js/` with "nothing of the reader in it" and a Node test (`npm run test:<name>`), as `kinds.js`, `collections.js` and `autokeep.js` are; the new file added to `SHELL` in `hub/sw.js` or the reader will not start offline; `npm run test:scale` for any new style; `npm run test:offline` with a new part, the server's process stopped; `make test` and `HUBD_ARGS="--profile small" ./test/contract.sh` and `make memory` for any server change; Windows built and tested or said not to be. Not seen on the iPhone until it has been.

#### Step 1 in depth. Kinds, the short home, the nav by Kind, Lately, search, Apps

**Where it stands.** Built on `claude/project-thread-a5ht06` and recorded in its `TODO.md`: `hub/js/kinds.js` (`kindOf`, `byTag`, `byFolder`), a page per Kind at `kind:<id>/` (`kindBody`), `drawKinds` in the file list, `shortHome`, the search opening by itself in Search mode, and Apps kept per device (`apps:<root>`), each opened through `goOutside`. What follows is what is left of this step.

**Approach.** Finish in this order, each small: (a) a Kind changed by hand; (b) the server telling a lesson and a Song from a saved page; (c) a page for Notes; (d) the apps kept in `hub.json`; (e) an app opened inside the hub on a computer. The per-Kind layouts (Music by artist and album, Books by author) wait for step 6, since they need metadata.

**Design.**
- *A Kind by hand.* `hub.json` `"kinds": [{ "target", "kind", "ts" }]`, shaped and merged exactly as `"thumbsOff"` is (a target seen twice keeps the later `ts`; up to 5000; an entry is kept when set back to the guess, so a later word outvotes an earlier one). `kindOf(item)` takes the override first. "Change Kind…" goes in the item's menu after "Open", and in the selection bar's "More" for many at once.
- *Lesson, Song, saved page.* The server already looks at a file's start for the list (`'d'`, `'l'`, `'n'` in the cache of titles, `server-cpp/src/hub.cpp` near "Each line: stamp, tab, path, tab, kind") and already hashes a page's inline scripts for the Chordbook player (`TRUSTED_SCRIPTS`). Add a mark to the list entry, `"made": "gauntlet" | "chordbook"`, found in the same first read (a Gauntlet page has `data-skin` on its `<html>`, as `isGauntlet` in `app.js` checks; a Chordbook song holds the trusted script). `kindOf` then gives Document for the first and Song for the second. Add `{ id: 'song', name: 'Songs' }` to `KINDS`.
- *Notes.* A Kind's page lists documents; notes are not documents. Give Notes a made-up page (`kind:note/`) that reuses the sheet's drawing (`sheetBody`, `matching` in `sheets.js`) with an empty rule, grouped by document, so there is one way of drawing a run of notes.
- *Apps in `hub.json`.* `"apps": [{ "name", "url", "ts", "off"? }]`, cleaned by the server as `/api/hubs` cleans an address (cut down to its origin, `http(s)` only, each once, at most 24), merged as `thumbsOff` is. The four from `SUITE.html` stay built in.
- *An app inside the hub.* A tab whose page is `app:<n>/` holding an `<iframe sandbox="allow-scripts allow-same-origin allow-forms allow-downloads">` (no `allow-top-navigation`), on a computer only. It needs the app's origin in the page's `frame-src`, which the server writes per answer, as it already does for other hubs in `connect-src` (`route()` in `hub.cpp`).

**Security.**
- Widening `frame-src` is a change to what the page may load: a line in `REVIEW.md`. Allow in it only origins whose host is `learner-servr.local` or a name under it (the suite's own). Any other address on the list opens in its own browser tab, never in a frame.
- "Apps on your list open without asking" (Section 9) should hold only for entries that are in `hub.json`, since a paired device put them there. Anything else still goes through `goOutside`. Step 1 as built asks for every one; change that only together with the move to `hub.json`.
- An app in a frame is another origin: it cannot read the reader's storage, cookie or page. Do not add any `postMessage` listener for it. The hub's cookie is `SameSite=Strict` and named for its port, so the app's requests do not carry it.
- The `"made"` mark comes from a file's own content. It only chooses a Kind; it must never widen what a page may run (that stays with `TRUSTED_SCRIPTS` and `"scripts"`).

**Memory and storage.**
- `"kinds"` and `"apps"` are small and bounded. `"made"` adds a few bytes to a few entries of `/api/docs`.
- The page's ETag must change when the apps list does (as it does for the hubs list), so each device is offered the new page once. The shell cache (`hub-shell-v1`) is re-fetched then; that is the page only, a few hundred KB.
- The hub cannot keep another app for offline use. An app's line shows greyed with the reason when its address does not answer; do not probe on a timer (one `fetch` with `mode: 'no-cors'` when the section is opened is enough).

**Checks.** `test:kinds` for overrides and the new marks; contract tests "set kinds", "set apps"; `test:offline` part `kinds` extended: a Kind changed while the server is stopped is still changed after a restart of the reader and is sent when the hub answers.

**Holes found.**
- Recording is told by its folder (`Voice memos/`). A lecture recorded elsewhere and uploaded is Music until changed by hand. The override covers it; metadata (step 6) can improve the guess (no artist and no album, one long track).
- Clip is told by its folder too (`Focus Aid clips/`). Page capture's markdown transcripts are decided to be Clips (decision 11) but arrive in `~/Captures`, served where it is, so today they are Documents. The guess needs the served folder's name, or front matter (`source:`), which means `read_front` passing one more key through.

#### Step 2 in depth. Tags that carry the load

**Where it stands (21 November, night): built** (`TODO.md`, "Step 2"; `REVIEW.md` 154), in the order below, with three changes from this design, each for a reason found while building. (1) The tags are changed through one route, `POST /api/tags` with `{ base, set, drop, log }`, rather than `PUT` and `DELETE` per tag: a rename is two tags and a record, and one request makes it all or nothing. (2) The split into their own file was not a fallback but needed at once: measured, 10,000 items under tags in `hub.json` already took a request to 7.7 MB, so they are in `.hub.tags.json`, a tag a line, read and written a tag at a time (2000 tags of 40,000 items: 1.7 MB). (3) A tag set that the hub no longer has, while its tags changed since `base`, is refused too: a rename elsewhere takes the old name away, so there is no rev left to compare. Records are applied to the side that has not seen them before the two lists are joined, not to the joined list. Left: "except this one", refusing a body without `base`, renaming a parent nobody made.

**Approach.** Three parts, in this order: (a) the guard on the settings, since every later step depends on it; (b) nesting, which is almost all in the reader; (c) the limits, which is where the server and the Pi come in.

**Design.**
- *A guard on the settings (new; see "What every step runs into", 3).* `hub.json` gets `"rev"`, a number the server adds one to on every write. `GET /api/config` gives it. `PUT /api/config` may carry `"base": <rev the device last saw>`; when the lists it sends were changed on the hub since that `rev`, the server answers 409 with the current config and writes nothing. The reader then merges (below) and sends again. A body without `"base"` (an older reader) is treated as before for one release, then refused for the three lists. This replaces "`groups = mine; sendGroups()`".
- *Removals and renames that survive a merge.* Give tags what `autoKeep` and `thumbsOff` already have: a record that says "gone". Shape: `"tagLog": [{ "op": "rename", "from", "to", "ts" } | { "op": "delete", "tag", "ts" } | { "op": "out", "tag", "target", "ts" }]`, the last 2000, oldest dropped. `mergeGroups` applies the log after joining the two lists: a tag deleted later than it was last added to stays deleted; a rename moves what the stale device still has under the old name. Put this in a new `hub/js/tags.js` (pure, tested in Node), and move `mergeGroups` and `validGroups` there.
- *Nesting.* A tag stays one string; the colon is only read, never stored apart. In `tags.js`: `levels(tag)` (split on `:`), `parentOf`, `under(tag, all)` (itself and every tag that begins with `tag + ':'`, compared in lower case), `fold(name)` for matching (lower case, spaces and hyphens dropped, as Section 5 says), `renameUnder(groups, from, to)`. Then:
  - `expandTarget('#a')` in `app.js` gathers the items of `a` and of every tag under it. That one change makes a parent match everything below it everywhere that goes through `expandTarget`: Collections, auto-download, sheets' `where`, a Kind's page.
  - `tagQuery` matches a typed name against any level (`fold` of each level and of the whole), and results show the whole path.
  - The file list and a Kind's page draw tags as a tree, closed until pressed, using the panels there are (`foldPanel`).
  - A parent that was never made by hand (only `a:b` exists) is shown as a line and has no page of its own until something is put under it.
- *Names.* Each level 1 to 40 characters, at most 4 levels, the whole at most 160 bytes. No empty level, no leading or trailing colon; `::` collapses. `tagName` and `pickName.maxLength` change in the reader, the `60` in the server's cleaning of `"tags"` and in `read_front`. A tag's page is `tag:<encodeURIComponent(tag)>/` already, so a colon in it is safe.
- *Limits.* Do not raise "200 tags of 2000 items" by itself. Two changes instead:
  1. Keep tags pointing at **folders** wherever they can (`target` ending in `/`, as `tagFolders` already writes at upload). A course of 400 files under one tag is then one item, not 400. Step 4 and step 5 are designed around this.
  2. Move the tags out of the one big PUT: `PUT /api/tags/<name>` with one tag (its items, its `ts`, and `base`), and `DELETE`. The server edits `hub.json` under `store_lock` as now. One tag of 2000 items of typical size fits the 1 MB body; the whole set no longer has to. Then the count can go to 2000 tags, with a total of 40,000 items across all of them (the same total Collections and sheets use), refused past that with a message the reader shows.
  If the measured `hub.json` passes about 1 MB in `memory.sh`, split the tags into their own file (`tags.json` beside `hub.json`, kept with `keep_earlier` as `hub.json` is) rather than raising a ceiling.

**Security.**
- A tag's name is text typed by the user or read from a file's front matter, and it is drawn in many places. Keep to `textContent`; the colon adds no new risk, but the tree builder must not use a name as an object key without a `Map` (`__proto__` as a level).
- The new routes need the same three checks as every write: a paired device, the workspace header (412 when another workspace is open), and the damaged-file rule (a `hub.json` that does not parse is never written over).
- The 409 answer returns the settings to a device that is already paired; nothing new is disclosed.
- Limits are a protection as well as a budget: a paired device gone wrong must not be able to grow `hub.json` without bound. Keep a hard total.

**Memory and storage.**
- *Server.* Add to `memory.sh`: a `hub.json` with 2000 tags and 40,000 items, then `GET /api/config`, one `PUT /api/tags/<name>`, and the 409 path, on both profiles. Expect the peak to be the parse of `hub.json`; if it passes the 6 MB ceiling, the split into `tags.json` is the answer, not a higher ceiling.
- *Phone.* `groups:<root>` is in localStorage and is not one of the mirrored keys (`MIRRORED` in `local.js` covers notes, outbox, pending, refused, docs). A value localStorage refuses does spill to IndexedDB (`spill`), so nothing is lost, but add `groups`, `collections` and `sheets` to `MIRRORED` so a large list is written to both at once instead of relying on the refusal.
- `tagIdx` (the index from tag to documents) is rebuilt whenever tags change. With parents matching children, build it once per change, bottom up, not once per parent.

**Checks.** `test:tags` (new): levels, folding, rename of a parent, the log applied in either order giving the same lists (the suite's rule for merges), `__proto__` as a name. Contract: "set one tag", "tag conflict" (409), "a long nested name kept", "too many items refused". `test:offline` new part: rename a parent on one reader while another, with the server stopped, adds to a child; start the server; both end with the new name and the added item.

**Holes found.**
- **Tags a file gives itself cannot be renamed in the hub** (they are the file's: `fileTagged`). Renaming `ch-6` to `linear-algebra:ch-6` would leave every Focus Aid clip under the old name. The rename record in `tagLog` can double as an alias: a file-given tag that matches a `from` is shown under its `to`. Say so on the rename dialog ("38 clips carry this tag in their own file; they will be shown under the new name").
- A folder under a tag cannot have one file taken out from under it. Offer "except this one" as an `out` record against the tag, rather than replacing the folder by a list of its files.
- "Search matches any level" is the reader's search of names. `/api/search` reads document text and knows nothing of tags; leave it so.

#### Step 3 in depth. Collections as groups of tags, with the exclusion rule

**Where it stands (21 November, night): built** (`TODO.md`, "Step 3"; `REVIEW.md` 155), on `feature/step-3`, its pull request into `claude/new-system`, as designed below, with four differences. (1) The rule language has a `where` part too (targets, as a collection's items are), so "left out by hand" from a group is one more value of its exclusion rather than a field of its own. (2) A rule that leaves out catches with *any* part ("Video, or tagged draft" is one exclusion), while a rule that takes in needs every part; `caughtBy` says which part caught each thing, and the review groups by it. (3) A group keeps `items` for what is no file (a note, a heading), and `own`, the tag its own additions go under. (4) New collections are still old-shaped unless "a group of tags" is ticked when one is made, and nothing is translated by itself: each old collection is translated from its menu, and the whole at once is left to step 5's "Move over". An older reader cannot undo a group: a collection it sends with no `"v"` keeps the group's fields on the server. Left: sending a collection one at a time with records, as the tags are; the rule's `tags` part does not see a tag that a thing has only through a collection put under it. Not seen on the iPhone; not built on Windows.

**Approach.** (a) One rule language, in a module of its own, used by Collections now and sheets in step 7. (b) The new shape of a Collection, read alongside the old. (c) The count and the review. (d) Translating today's Collections, which is best run from the Move over page (step 5) even though the code lands here. (e) Auto-download told about the new membership.

**Design.**
- *The rule language* (`hub/js/rules.js`, pure). A rule is `{ tags: [], kinds: [], untagged: bool, days | since, words }`: every part optional, any one within a part is enough, all parts must hold (the sheet's rule works this way already: `matches` in `sheets.js`). `test(rule, item, ctx)` answers `{ hit: bool, by: 'tags' | 'kinds' | … }`, so the review can say which part caught an item. `words` here matches an item's name and title only; it cannot match text inside files, because that needs the server and would not work offline.
- *A Collection, new shape.* `{ id, name, ts, v: 2, tags: ["a:b", "raft"], rule?: {…}, except?: {…}, keep?: [targets], items?: [...] }`.
  - Members = (items under any of `tags`, parents matching children) ∪ (items the `rule` finds, decision 12) − (items `except` catches) ∪ `keep` (the per-item exceptions made in the review).
  - `items` stays readable for the old shape; a `v: 2` Collection does not use it once translated.
  - `parent` is read and ignored (decision 4), and dropped on the next write.
- *In the reader.* `membersIn(id)` in `app.js` is the one place membership is worked out (`collMembers` caches it); change it to the formula above and everything that shows a Collection follows: its page (`collectionEntries`), its panel, auto-download (`autoExpand`), the Kind pages' "Lately". Add `excludedIn(id)` giving `[{ path, by }]`.
- *The count and review.* Under a Collection's title: "84 items · 12 excluded (review)". The review is a sheet at the foot on a phone and a dialog on a computer, listing the 12 grouped by the part that caught them, each with "keep this one" (adds to `keep`) and each part with "drop this part". Changes apply when "done" is pressed, as one write.
- *Translating today's.* For each Collection: every `#tag` item becomes an entry of `tags`. Every file and folder item is put under a tag named after the Collection (`tagName(name)`), pointing at the same target, and that tag joins `tags`. Every `collection:<id>` item is replaced by that Collection's own `tags` (followed once, loops cut as `membersOf` cuts them). The id is kept, so pins (`collection:<id>` in `state.pinItems`), auto-download targets and open tabs keep working.
- *The server.* Its cleaning of `"collections"` builds each one from the fields it knows, so today it would drop `tags`, `rule`, `except` and `keep`. Extend it: `tags` as tag names are cleaned (up to 50), the two rules as a sheet's rule is cleaned (reuse that function, adding `tags`, `kinds` as Kind ids, `untagged`), `keep` up to 500 targets. Move Collections to `PUT /api/collections/<id>` with `base`, as tags in step 2.

**Security.**
- The rule is data, never code: fixed keys, fixed kinds of value, cleaned on both sides. `words` is compared with `includes` after folding, never made into a regular expression.
- An older reader still on a phone would send Collections without the new fields, and the server would save them so. Two protections, both needed: the `rev` guard of step 2, and the server keeping a stored Collection's `tags`, `rule`, `except` and `keep` when a body has no `v` for that id.
- An exclusion rule hides things from a view; it is not a lock and must not be described as one in the reader.

**Memory and storage.**
- *Server.* Collections stay within "500 collections, 20,000 items"; `keep` and the rules are small. No new cost on the Pi beyond the per-id route.
- *Phone, the important part.* Auto-download follows membership. When a Collection's membership changes (by translation, or by editing its rule), work out before applying: how many kept now, how many it would cover, what would be fetched and its size (sizes from `GET /api/files`, asked once), and what would no longer be covered. Show it ("was 80 kept, now 84, 4 to fetch (12 MB), none let go"). Then:
  - Fetch through `keepAll`/`keepCopy` as now, so each is read back before it is counted, and stop at the first refusal for want of room, saying what the browser reports (`noteRefusal`).
  - **Never remove a kept copy because a rule changed.** A copy that is no longer covered simply stays, as a copy kept by hand. Only "turn off auto-download" asks about removing, as it does today.
  - Check `navigator.storage.estimate()` against the total to fetch before starting, and say when it will not fit rather than starting and stopping.
- Membership is worked out on the device from lists it already holds, so a Collection's page, its count and its review all work with the server stopped.

**Checks.** `test:rules` (new) and `test:collections` extended: any-of, parent matching child, the rule added, the exclusion taken away, `keep` winning over `except`, and the translation of each old kind of item, including a Collection inside another and a loop. `test:autokeep`: a change of rule never puts a kept path in "to remove". `test:offline` new part: edit an exclusion with the server stopped, see the count change, start the server, see it sent once.

**Holes found.**
- **A translated Collection's tag may clash with a tag that exists** (a Collection "Raft" and a tag `raft`). Decision 9 says a clash warns and lets you join or rename; a translation of many at once cannot ask each time. List the clashes in the Move over report and default to joining, since the Collection already meant "these belong with that name".
- A Collection that held single **notes or headings** (targets with `#note:` or a heading) has nothing in the new shape to become, since a tag on a note is step 7's business. Keep those in `items` and show them, untranslated, until step 7.
- "Lately" orders Collections by `ts` (when last added to). A Collection fed by tags never gets "added to". Use the latest `ts` of its tags' items as well (`collLatest` already does something close for the search).

#### Step 4 in depth. Uploads flattened

**Where it stands (22 November): built** (`TODO.md`, "Step 4"; `REVIEW.md` 157), on `feature/step-4`, as designed below, with these differences. (1) The lasting index of step 8 was built here, its write side and its lookup (`.hub-index/`, by-hash buckets and `by-path.jsonl`), rather than waiting for step 8: it is the index designed there, not a temporary one, filled by uploads; step 8 adds the background pass over files already there and the compaction. (2) Merging is asked for (`merge=1`), never applied by itself, so a caller that means one path (an app's own file, an edited scan) is never answered with another. (3) Inner folders are ticked by default unless mostly sound or more than 30; the plan left the default open. (4) Folder uploads still go straight to the hub; the offline case is files added (queued with their tags as before), which merge when sent. Left: inner folders past the first level (the background pass and showing where a file came from are built: step 8, first part).

**Approach.** The upload dialogs already have a "Tags" box (`tagField`) and already put an uploaded folder under a tag as one folder target (`tagFolders`). So: (a) turn that box into the one input the plan describes, filled with the folder's name; (b) inner folders as ticks; (c) the warning when the tag exists; (d) merge by content, which is the only part that needs the server.

**Design.**
- *On disk nothing changes.* An uploaded folder is still written as `Name/inner/file`, a single file still goes to the inbox (`addOrScan`). The folder on disk is the storage detail; the tag is what is shown.
- *The tag input* (`offerUpload`, `offerUploads`, `addOrScan` in `app.js`). For a folder: one box, filled with `tagName(folder's name)`, editable, never empty by accident (clearing it asks "add with no tag?"). For single files: the same box, empty and optional, as Section 9 decided. The tag's one item is the folder (`Name/`), so a thousand files cost one entry.
- *Inner folders.* Under the box, "Also tag by inner folder", listing the first level of inner folders with a tick each, and one choice for all of them: nested (`course:week-1`) or on their own (`week-1`), decision 5. Each ticked inner folder becomes a tag whose item is that inner folder (`Name/week-1/`). Off for a folder that is mostly sound files (`isAudio`), since Music orders itself.
- *A tag that exists* (decision 9). When the name typed is already a tag, say so in the dialog with what is under it now ("#rosen has 212 items") and offer "add to it" or a changed name. Compare with `fold` from step 2, so "Week-One" and "week one" are seen as the same.
- *Merge by content.* The server hashes the body as it arrives: `req.save_body` already moves it in pieces to a temporary file, so feed each piece to SHA-256 on the way. Then, before the temporary file is put in place:
  - the same hash is already in the workspace at another path: discard the temporary file and answer `{ "same": "<that path>", "sha256" }`. The reader puts the existing file under the upload's tag (a file target) and counts it as merged.
  - the path is taken by a file with other bytes: today this is `{ "skipped": true }` and the reader sends it again under the next free name (`sendFile`). Keep that, and add the pair to the versions the user confirmed (`"alike"` `same`), so the new one joins the old one's set as the newest (decision 1).
  - otherwise save as now, and record the hash.
- *Knowing a hash is here already.* The server keeps hashes only for the last 64 files asked about, in memory (`prints` in `hub.cpp`). Merging needs an index that lasts: see step 8, where it is designed. Step 4 can ship the dialog first and turn on merge when that index exists; say so in `TODO.md` rather than building a second, temporary index.
- *Where it came from* (decision 2). With each saved file, the index records the device (the paired device's id, which the server knows from the token) and the path as sent. A browser gives only the path inside the folder that was picked (`rel`), never the full path on the drive, and the name of the device is whatever it was paired as. So "came from the old hard drive" is only as good as the device's name and the folder's name. An optional "from" line in the upload dialog ("old hard drive"), kept with the batch, makes it real.

**Security.**
- Every rule the upload has now stays: no path into `notes/` or over `hub.json`, no hidden names, no `..`, no control characters, nothing through a link out, nothing into a folder served where it is, the size limit decided from `Content-Length` before the body is read, 507 when it would not fit.
- "Same" must mean the same SHA-256 and the same size, never the same name or the same size alone. The reader's rule for offline uploads stays: a skip counts as sent only when the bytes are the same.
- The answer `{ "same": path }` tells a paired device that a file with those bytes exists and where. Paired devices can already list everything, so nothing new is disclosed; but if scoped devices are added (Section 12, step 5), this answer must not name a path outside that device's scope.
- Where a file came from is the user's own information. It stays in a hidden file of the workspace, is given only to paired devices, and is never put into the file.

**Memory and storage.**
- *Server.* Hashing as the body arrives costs one SHA-256 state and no second read of the file, which is what makes it cheap on the Pi. A duplicate is still received before it is refused, so it costs the network and a temporary file but no lasting room; `room_in` must still be checked first, since the temporary file is real until it is discarded.
- *Phone.* Do not hash on the phone before sending as a rule: WebCrypto's `digest` takes the whole file in memory at once, and a phone will not hold a 200 MB file twice. For files under about 16 MB a pre-check is fine (`GET /api/have?sha256=&size=`, new) and saves sending a duplicate over wifi; over that, send and let the server decide.
- *Offline.* A file added with the hub away waits in IndexedDB `files` and is sent later (`sendFile`). Its tag must wait with it: queue the tagging beside the file (the folder target does not exist on the hub until it arrives) and apply it when the send is confirmed. A merged answer (`same`) means the waiting copy can be let go and the tag applied to the path the hub named. The local copy already kept under the path the device chose must be re-keyed to the hub's path, read back, and only then is the old key removed.
- Storage on the phone is counted by the browser for the queue too. The dialog already says "kept on this device now, and sent when the hub is in reach"; add the room the browser reports when the batch is large.

**Checks.** Contract: "upload the same bytes under another name" (answers `same`, nothing new on disk), "upload other bytes under a taken name" (skipped as now), "hash recorded", on both profiles. `memory.sh`: a 50 MB upload on the small profile stays under the ceiling with hashing on. `test:offline` new part: add a folder with the server stopped, choosing a tag; start the server; the files arrive, the tag holds the folder, and a duplicate among them is merged and still opens with the server stopped again.

**Holes found.**
- **"Re-uploading merges" and "update…" overlap.** A folder uploaded again today offers "update…" (only new and changed files are sent, `replace=1` for the changed). With merge by content, a changed file should arrive as a new version beside the old, not replace it. Decision 1 says versions are kept, so "update…" should stop using `replace=1` for anything but an edited scan (which replaces on purpose and moves its notes).
- An uploaded folder whose name is taken ("Music" twice, from two computers) is the plan's opening complaint. Today the dialog asks for another name. With the flat view it can go to `Music 2/` on disk without asking, since the tag is what the user named and both folders can sit under the one tag.

#### Step 5 in depth. Existing folders become tags: the "Move over" page

**Where it stands (22 November): built** (`TODO.md`, "Step 5"; `REVIEW.md` 158), on `feature/step-5`, its pull request into `claude/new-system`, as designed below, with these differences and decisions. (1) Locks are on tags **and collections** (`"collLocks"`, by id), each set from its own menu as a folder's is, with the one password (asked 22 November: "Just allow locking tags and collections the way folders are locked now"), not only on the tags made from locked folders. (2) **Kept copies of locked things stay on the device as they are**, and the password is asked every time (asked 22 November: "How it was before, its on whatever device saves it and requires the pw all the time. Simple."): no sealing, nothing let go; the "Offline on the phone" design below is not built. (3) The server keeps the locked paths as sorted 64-bit hashes rather than strings (strings took 3 MB on 40,000 items, over the Raspberry Pi's ceiling); a collection's members found by its rule (kind, place, time, words) are hidden by the reader only. (4) A restore from a copy with no tags file beside it takes away the tags made since (the copy was made before there were any). (5) The record's `at` is a number. Left: the tag's picture through `"tagFrom"` (kept, not drawn), the verifier's hardening, the list of workspaces saying which are moved over. Not seen on the iPhone; not built on Windows.

**Approach.** The page is almost all reader. It reads lists the reader already holds, writes tags and Collections through the routes of steps 2 and 3, and needs two small things from the server: a named copy of `hub.json`, and putting that copy back. Build the report first and ship it alone; it changes nothing and shows what the later parts must handle.

**Design.**
- *The page* is a made-up page, `moveover:/`, opened from Settings and from a line on the short home until it is done. One per workspace: it works on the workspace that is open, and the list of workspaces (`GET /api/workspaces`) shows which are done. "Per hub" follows from that, since each hub is moved over from its own reader.
- *The report* is worked out on the device from `docs`, `groups`, `collections`, the sheets, the locks, `"served"`, and `alikeSets`: items per Kind (`countKinds`), each top folder with the tag it would become, Collections that translate cleanly and those that do not, sheets whose `where` names folders, locked folders, two folders with one name, sets of versions, files in a folder served where it is.
- *The review, a folder at a time,* reuses step 4's input: the tag's name, the inner folders to tick, nested or on their own. "Accept all as suggested" for the rest. What has been reviewed is kept as it goes: `hub.json` `"moveOver": { "state": "report" | "review" | "applied", "at", "by", "folders": { "<folder>": { "tag", "inner": [...], "nested": bool, "skip": bool } }, "copy": "<name of the settings copy>" }`, small and bounded by the number of top folders (cap 2000).
- *Applying* is a short, fixed list of writes, in this order, each of which can be run twice without harm: (1) the server keeps a named copy of `hub.json`; (2) the tags are written, each a folder target; (3) Collections are translated (step 3); (4) folder pictures and front pages are pointed at their tags (below); (5) locks gain their tag entries; (6) `"moveOver".state = "applied"`. If the reader is closed part way, opening the page again continues from the first write not done.
- *Front pages and pictures.* A folder's `FRONTPAGE.md` stays where it is on disk; `hub.json` gains `"tagFronts": [{ "tag", "path", "ts" }]`, and a tag's page shows that file at its top. `"folderPics"` stays as it is and the tag's picture is looked up through the folder it was made from (`"tagFrom": [{ "tag", "folder" }]`), so nothing is copied.
- *Locks* (decision 7). `hub.json` `"tagLocks": { "<tag>": { "salt", "hash" } }` with the folder's own salt and hash, so the password is the one already chosen. The reader's gate changes from a path prefix (`gateOf`) to a set: every path under a locked tag that has not been unlocked. Everything that asks `gateOf(path)` (kept lists, pinned, auto-download, the list of documents in `applyLocks`) keeps asking the same question and gets its answer from the set.
- *"Show storage folders".* A switch on this device (`state.homeFolders` is step 1's version of it). With it on, the file list shows the folders as today. Leave it in place after the move.
- *Undo.* "Put it back as it was" restores the named copy. It also puts back every setting changed since, so it says how many days old the copy is and what else it would undo (tags made since, counted) before doing it.

**Security.**
- *The copy and the restore.* `POST /api/config/copy` → `{ "copy": "<name>" }`, writing `.hub.moveover.<time>.json` beside `hub.json` (hidden, so not listed or served); `POST /api/config/restore { "copy" }` puts it back, keeping the present file with `keep_earlier` first. Names are made by the server and matched against a fixed pattern, never a path from the request. At most three copies are kept. Restore is the one request here that can destroy work, so it takes `base` (step 2) and is refused when `hub.json` is damaged.
- **A lock stops both the reader and the device (decided 21 November, evening: "lock stops both the device and reader").** Today it stops only the reader; the server serves a locked folder's files to any paired device. So with decision 7 this step also makes the server enforce it. Design:
  - *What is locked, on the server.* The server works out the locked paths itself from `hub.json`: every path under a locked folder (`"locks"`, as today) and every path an item of a locked tag leads to (`"tagLocks"`: the tag's own items, a folder item meaning everything in it, tags under it by the colon, and files whose front matter carries the tag). It keeps this as a sorted list of path prefixes and exact paths, rebuilt when `hub.json` or the document list changes, bounded like the tags it is made from.
  - *Unlocking is a request.* `POST /api/unlock { "target": "#tag" | "folder/", "password" }`, over HTTPS or from this computer only. The server checks the password the way the reader does now (`lockHash` in `app.js`: PBKDF2-SHA-256, 100,000 rounds, the stored salt; mbedTLS has PBKDF2) and, if it matches, records a grant for **that device's token** and that lock, held in memory and ended by `POST /api/lock`, by the reader closing (`/api/events` ends), or after a time (proposed: 30 minutes since last use). A restart of the server ends every grant. Five wrong tries in ten minutes lock that device out of that lock for ten minutes, as pairing codes are.
  - *What is refused without a grant.* Every route that names or gives a locked path answers as if it were not there: `/raw/`, `/api/doc`, `/api/blocks`, `/api/sha256`, `/api/links`, `/cards/`, `/api/files`; `/api/docs` and `/api/search` leave locked paths out; `/api/notes` leaves out notes on locked documents (their `doc` names the file). 404, not 403, so the answer does not say that something is there. Thumbnails come from `/raw/`, so they follow. Writes into a locked path (upload, replace, remove) need the grant too.
  - *Setting, changing and removing a lock* needs a grant for it (or, for a new lock, nothing is locked yet). Today any paired device can `PUT /api/config` with `"locks"` and take a lock away; that must stop: the server keeps a stored lock's `salt` and `hash` unless the request holds a grant for it.
  - *The reader* still asks for the password (it is the same password), but sends it to `/api/unlock` and fetches nothing locked until the grant is given. Its own gate (`gateOf`, then the set of step 5) stays, so the phone hides what is locked even from its own kept copies.
  - *Offline on the phone.* With the hub out of reach there is no server to ask. Kept copies of locked items must not then be readable by anyone holding the phone: store them sealed with a key derived from the lock's password (as `vault.js` seals everything when protection is on), so unlocking offline is checking the password and opening the seal on the device. A copy kept before the lock was set is sealed when the lock is set, or let go, and the dialog says which. Proposed: if protection (`vault.js`) is off, locked items are not kept on the phone at all unless the user says to seal them.
  - *The verifier.* `GET /api/config` gives every paired device each lock's salt and hash today, so a device can try passwords offline as fast as it likes. With the server enforcing, keep sending them only to devices that need offline unlock, raise the rounds for new locks (600,000, as `vault.js` uses), and keep the old rounds readable for existing ones.
  - *Who else is stopped.* A Focus Aid delivering device (Section 12, step 5) can never unlock; locked clips are not sent back to it as replies. A reader loaded from another hub goes through the same grant, by its bearer token.
  - This is a change to what is served and who may read it: a line in `REVIEW.md`, contract tests for every route above with and without a grant, and both profiles (the prefix list is small and bounded). With tags it is still easy to miss a place, so the reader's hiding is one function with a test that walks every list, and the server's is one check called by every route that takes a path.
- A tag that a file gives itself can be a locked tag's name. Then a Focus Aid clip carrying `private` in its front matter is hidden by a lock on `private`. That is probably wanted; say it in the lock's dialog.
- Kept copies of locked items are on the phone as they are unless protection is on (`vault.js`). Unchanged by this step, but the Move over report should say how many kept copies are under folders that are locked.

**Memory and storage.**
- *Server.* One tag per folder ticked, each with one item: a workspace of 300 folders adds 300 small tags. The copies of `hub.json` are bounded at three. No file is moved or read.
- *Phone.* Paths do not change, so every kept copy stays kept and opens with the server stopped; nothing is fetched or evicted by the move itself. Auto-download is the only thing that can move bytes: for each tag or Collection with auto-download on, show the before and after counts from step 3 on the "before it applies" screen, and fetch only after "apply".
- *A phone that was away during the move.* With step 2's guard it cannot write the old lists back: its PUT is answered 409, it merges with the hub's (the tag log applied), and sends again. Keep the old shapes readable (a Collection without `v`, a sheet, `locks` by folder) for as long as any paired device has not started on the new reader. The server can tell: have the reader send its version (`X-Hub-Reader: <n>`) and keep the last one seen per device in `devices.json`; the Move over record page lists devices not yet seen on the new reader.
- The page needs the hub in reach to apply. With the server stopped it shows the report from what the device holds and says that applying waits.

**Checks.** `test:moveover` (new, Node): the report and the plan of writes from a made-up list, including two folders with one name, a Collection in a Collection, a locked folder, a served folder. Contract: "copy settings", "restore settings", "restore a name that is not a copy" (404), "restore with a stale base" (409). `test:offline` new part: move over a scratch workspace; stop the server; every document kept before still opens; a second reader that was offline with a pending tag change comes back and neither loses its change nor undoes the move.

**Holes found.**
- **The loose files at the top of the workspace and the inbox.** They become untagged items (decided). But `inbox/` is itself a top folder; it must be skipped by name, as must `notes/`, `responses/`, `Voice memos/` and `Focus Aid clips/` (the last two are told as Kinds by their folder, so a tag would only repeat that).
- **The starter set** becomes the tag `cs-learning` (Section 8, 7). It is a Collection today (`STARTER_ID = 'starter'`), so step 3's translation would name its tag after the Collection's name. Special-case it to `cs-learning`.
- A folder served where it is can have its link removed and added again under another name (`served.json`), which changes every path under it. Tags, notes and kept copies on those files already break when that happens today; the report should list served folders and say so.

#### Step 6 in depth. Metadata, the Music page, the quick memo, the Studio

**Where it stands (22 November): built** (`TODO.md`, "Step 6"; `REVIEW.md` 159), on `feature/step-6`, as designed below except the last piece, with these differences. (1) The server keeps and serves the details but does not read tags itself yet: devices read them (when a track is played, its details opened, or "read the details of N tracks…" pressed on the Music page); the C++ reader, to be fuzzed, is left. (2) The store is `.hub-meta.jsonl` (hidden) rather than `meta.jsonl`, so the existing rule for hidden names keeps it from being listed, served or written by an upload. (3) "Songs" in the Studio is a page whose own title is "Chordbook" or anything tagged `#song`: there is no Song Kind yet. (4) The Music page keeps "By tag" under its own part, so nothing is left out of it. (5) An independent review before the commit found about 25 defects (36 findings), fixed with it (`REVIEW.md` 159): among them, an entry made by an edit alone now has no `read` (so the file is still read), what a GET held back as locked is asked for again after an unlock (`held`), and waiting edits survive any refusal but a malformed request. Left: the server's reader; a PDF's and an EPUB's author; the Move over report's offer to read every track; greying an album not kept here; one "recently played" for every device (ask first). Not seen on the iPhone; not built on Windows.

**Approach.** (a) Read on the device first, since the code is there: `hub/js/thumbs.js` already walks ID3, MP4, FLAC and Ogg by ranges to find artwork (`audioArt(read, size)`). (b) The store for the user's edits, and editing many at once. (c) The Music page on top of it. (d) The memo button and the Studio page, which need only tags and Kinds. (e) Reading on the server last, as its own piece of C++.

**Design.**
- *Reading.* A new `hub/js/meta.js` (pure): `audioMeta(read, size)` → `{ artist, album, title, track, disc, year, seconds? }`, sharing the container walking with `thumbs.js` (move the shared parts into `meta.js` and have `thumbs.js` import them, rather than two parsers). For PDFs the reader has PDF.js and the engine; for EPUB the server already reads the package file (`epub.hpp`) and can pass `author` beside `bookTitle`. A picture's date taken is EXIF, which is new parsing: leave it for later and use the file's time.
- *Where what was read is kept.* Not in `/api/docs` (see "What every step runs into", 5). A route of its own: `GET /api/meta?since=<rev>` → the entries changed since, each `{ "path", "size", "changed", "read": {…}, "mine": {…}, "at": {field: stamp} }`. The server keeps them in `meta.jsonl` at the top of the workspace under a hidden name, one line a file, appended and compacted now and then, never parsed whole.
- *The user's edits win, field by field.* `PUT /api/meta` with `{ "items": [{ "path", "fields": { "album": "…" }, "at" }] }`, up to 500 items in one body, so twenty tracks are one request. Each field has its own stamp, the same hybrid clock notes use (`at`, see `API.md` "Stamps"), and a later stamp wins per field, as a note's parts do. A field set to empty is kept as empty with its stamp (it means "none", and must outvote an older value).
- *Editing many at once.* The selection bar there is (`pick.sel`, the bar at the foot on a phone) gains "Details…" under "More": a dialog with the fields of the selection's Kind, each showing the shared value or "several", and only the fields touched are sent.
- *Who fills `read`.* At first the device that uploads (it has the file in hand and can read ranges of a `File` for free) sends what it read with the upload's tags. For files already in the hub, the reader fills it as files are opened or played, and the Move over report can offer "read the details of 3,400 tracks now" with a bar. The server version (below) replaces both when built.
- *The Music page* (`kind:music/`). Top to bottom: carry on (the queue and place the player already remembers), recently added (by `changed`), recently played (kept on the device), then artists and albums as panels that open where they are (`foldPanel`). An album is the files sharing artist and album; its cover is the one `artOf`/`folderArt` already find; track order is `track`, else a leading number in the name, else `natural`. A switch "mine / everything" is the tag `mine`.
- *Rules that stay* (`CLAUDE.md`): the file's own bytes are played, one sound element on a phone, nothing awaited between a track's end and `play()`, no Web Audio. Grouping and ordering happen before play is pressed; `readyNext` must take the next track from the album's order, worked out when the queue is made, not when a track ends.
- *The quick memo.* A microphone on the short home and the file list's top row calling `openMemo` with "start at once". The recorder's rules stay: the microphone is asked for on that press and let go at once after, the memo is added to `Voice memos/` and read back before it is said to be saved.
- *The Studio* (decided, A): a made-up page `studio:/` with four panels drawn from `rules.js`: Songs (Kind Song), Ideas (Kind Recording, tag `idea`), My tracks (Kind Music, tag `mine`), Studying (Kind Music, tag `studying`, with each track's timestamps from `momentsOf`). Its memo button records straight into `idea`. It is four fixed rules and no store of its own.
- *The server reading tags, later.* In `hub.cpp` behind `platform.hpp` for file access: read at most 256 KB a file, by seeking, never the artwork (skip an ID3 `APIC` frame by its length; walk MP4 atoms and seek past `mdat`; read FLAC's comment block and stop; the first two Ogg pages). Run in the background at low priority, one file at a time, writing `meta.jsonl` as it goes, resuming after a restart from the last line.

**Security.**
- **A file's tags are untrusted text.** They come from anywhere a song came from. Bound every field (300 bytes, no control characters), draw them only as text, never as HTML, and never use one as part of a path or an address. The parsers must take a hostile file: every length checked against the bytes in hand, no length trusted to allocate (cap at the 256 KB), a nesting limit on MP4 atoms, synchsafe sizes checked. This is the main new attack surface of the whole plan, in C++ on the server; fuzz it (`make check` has the sanitizer build) and keep it behind the "one file held whole" limit.
- The file is never written (decision 6). The edit store is a file the server owns; uploads may not write over it (add `meta.jsonl` to the names an upload refuses, with `hub.json`).
- The microphone: `Permissions-Policy` gives it to the reader's page only, and it needs the https name or localhost. A one-press button must still only start on a press (never on load), and must show that it is recording wherever the user goes in the reader.
- The Studio's tag names (`idea`, `mine`, `studying`) are ordinary tags. Nothing is trusted because of them.

**Memory and storage.**
- *Server.* `meta.jsonl` is read a line at a time and never held whole. `GET /api/meta?since=` streams. Add to `memory.sh`: 5,000 small sound files with tags, the background read, and one `GET /api/meta`, on both profiles. On the Pi the reader of tags must not hold more than its 256 KB and one line.
- *Phone.* Keep the device's copy of the metadata in IndexedDB `kv`, not localStorage: 20,000 tracks at about 150 bytes is 3 MB, most of localStorage's room. Fetch only what changed (`since`). The Music page must draw from that copy with the server stopped; an album whose tracks are not kept shows greyed, as files do.
- Reading ranges of a kept copy on the phone is free. Reading ranges of a file not kept costs requests: do it only for what is opened or played, never for a whole library in the background on a phone.
- Recently played is this device's (`store`), small, capped at 200.
- Artwork is already kept beside copies as a small picture (`keepArt`, keys beginning `art `). An album's cover on the Music page comes from there offline; do not add a second cache of covers.
- A memo is held in memory while recording (`MediaRecorder` chunks). The limits there are stay: an hour, half the room the browser reports, the upload limit. The quick button must check the room before starting and say what the browser reports when it is short.

**Checks.** `test:meta` (new): each container's fields from small made files, a truncated file, a frame whose length runs past the end, a tag of 10 MB. Contract: "set meta", "an older stamp loses field by field", "empty outvotes older". `test:playback` extended: an album plays in track order with the server stopped, with nothing awaited between tracks. `test:offline`: the Music page and the Studio drawn with the server stopped; a memo from the quick button read back.

**Holes found.**
- **Edits are kept by path, and step 8 makes the same bytes one item.** Keep the file's size and time beside each entry now, and add its SHA-256 when step 8's index exists, so an edit follows the item to its other copies and to a newer version.
- A compilation ("Various Artists") splits into as many artists as it has tracks unless "album artist" is read too (ID3 `TPE2`, MP4 `aART`). Read it and group albums by it first.
- "Recently played" on the phone and on the computer will differ, since it is per device. If Klyle wants one list, it has to go in `hub.json` with stamps; ask before building it.
- On an iPhone, recording stops when the app leaves the screen. Not seen; say so on the button's first use until it has been.

#### Step 7 in depth. Sheets folded into Collections; Clip as a Kind

**Where it stands (22 November): built** (`TODO.md`, "Step 7"; `REVIEW.md` 162), on `feature/step-7`, its pull request into `claude/new-system`, as designed below with Section 12's steps 1 and 2, with these differences. (1) The note-only parts are not added to `rules.js`: a collection that shows notes carries a sheet's rule as a field of its own, `notes` (types, kinds note/highlight, a time, words, and `clips`), cleaned as a sheet's rule is on both sides, and the place is what the collection holds (a collection holding nothing covers every document); so the rule for things and the rule for notes stay apart. (2) `show` is `"notes"` or `"both"`, left out for items alone; `group` is left out for by document. (3) The hand arrangement (`curated`, `order`, `hidden`) is kept and carried but not drawn, as it was not for sheets. (4) The clip's id from its front matter (the first hole below) is left for Section 12's step 3, with Focus Aid's side: a reply holds its clip by path until then. (5) Old sheets are moved into collections from a press (a sheet's menu, or the Sheets section's "move the sheets into collections…"), not by themselves, and a new sheet is made as a collection. Measured with 20,000 notes (`TODO.md`, "Step 7"). Not seen on the iPhone; not built on Windows.

**Approach.** After step 3 there is one rule language and Collections that carry rules. A sheet then is a Collection with one more field saying it shows notes. Do it in this order: (a) Section 12's first two steps (clips in sheets, replies on a sheet's passages), which the plan says can be built on `main` before anything else; (b) the note-only parts added to `rules.js`; (c) sheets translated into Collections; (d) the sheet's page and the Collection's page made one page with two views.

**Design.**
- *The rule for notes.* `rules.js` gains the parts a sheet has that a Collection lacks: `types` (highlight types) and `noteKinds` (`note`, `highlight`). A note is tested against the note parts itself and against the item parts through its document (`n.doc`). Tags on a note itself (a tag's target may be `path#note:<id>`) count as that note's tags.
- *A Collection that shows notes.* `{ …, show: "items" | "notes" | "both", group: "doc" | "type" | "date", curated?, items?, hidden? }`. `curated`, `items` (a sheet's hand order) and `hidden` are carried over unchanged.
- *Translating a sheet.* Its id is kept (a sheet's id is a valid Collection id), so `sheet:<id>/` in open tabs, pins and trails is redirected to `collection:<id>/` with the notes view. `rule.where` (targets: folders, files, `#tag`, `collection:`) becomes `tags` where each target is a tag or a folder that step 5 made a tag, and stays in the Collection's `rule` as `where` when it is not. A sheet with only types, time or words becomes a Collection with a rule and no tags (decision 12).
- *One page.* `collectionBody` and `sheetBody` in `app.js` become one, with a switch "Items | Notes" in the bar the Collection's page has for grid or list. The exclusion count and review apply to whichever is shown.
- *Clip as a Kind* is step 1's already (by folder). What is added here: a clip with no note shows in the notes view as a bare highlight, its passage being the clip's own text.

**Security.**
- A sheet shows notes, which are the most private thing in the hub. Nothing in this step sends a note anywhere: the translation happens on the device and writes Collections through the same settings routes. Section 12's replies are the one exception to "no feature sends a note anywhere", and are specified there, apart.
- Clip text is markdown from another app. It is drawn by the reader's own renderer and sanitizer as any document is; a row in a sheet must not draw it by any other path.
- A Collection that shows notes and is under auto-download keeps documents, not notes; the notes are on every device already.

**Memory and storage.**
- *Phone.* Showing a clip's text in a sheet means having that text. For a kept clip it is read from IndexedDB; for one not kept it is a request per clip. Draw rows as they come near the screen (the way `pictures.js` holds pictures back) and fetch only those, at most four at a time. With the server stopped, a clip that is not kept shows its title and "not on this device", never an empty row.
- A sheet of every Focus Aid clip is over a thousand rows. Draw 60 at a time (`CARDS_AT_ONCE` in `kinds.js`) behind "show more".
- *Server.* Sheets become Collections, so the count moves under "500 collections". 200 sheets and today's Collections fit; the 20,000 total for `items` and `hidden` is shared and should be stated as shared in `API.md`.
- `notes.json` is read whole by the server and held whole by the reader today. This step does not change that, but a notes view over everything makes it more visible: measure the reader with 20,000 notes before calling it done.

**Checks.** `test:sheets` and `test:rules`: each old rule translated and finding the same notes as before (take the present tests' expectations as the oracle). `test:offline`: a sheet turned Collection opens with the server stopped, clips kept show their text, clips not kept say so.

**Holes found.**
- **A clip file is replaced by Focus Aid's next export**, and a note on it is held by path. If an export renames a clip's file, its replies are orphaned. Section 12 says the clip's id is in its front matter; the server's `read_front` passes only `title` and `tags` through. It must pass `id` too (`"clip": "<id>"` on the list entry), and a reply must carry it, so the reply finds its clip wherever the file is. That is a server change that belongs to this step, and it is cheap (the same read, the same cache line).
- The decision that the reader no longer draws old answers (`status: "answered"`) stands; a notes view must not bring them back.

#### Step 8 in depth. Content identity everywhere, and works

**Where it stands (22 November): the first part built** (`TODO.md`, "Step 8, first part"; `REVIEW.md` 174), on `feature/step-8`: (a) the index, its background pass, `GET /api/index` with pause, compaction; (c) in part, the exact sets (`GET /api/same`) joining the versions of a document as sets that need no asking (a set number a member), kept on the device; (d) where a file came from in a single file's "Details…" (`GET /api/origin`). Differences from the design below: the index keeps a third set of buckets, `by-dir/` (the same lines by folder), so the pass reads one small file a folder instead of looking each file up; `GET /api/index` also gives `known` and `paused`; `GET /api/same` is `{ "sets": [[…]], "more"? }`, cut at 5000 sets, 512 KB and 1000 paths a set; the device keeps the sets in the larger store (IndexedDB, as the details are) under `copies:<root>`, and joins at most 200 of one set as versions, never as pairs; empty files are no set; the index's word is a label only, and removing a copy asks the hub's SHA-256 of both again; `GET /api/index` also says `whole`; a file changed in the last minute is left for a later pass. Also unlike the design: the pass is not run at a lower priority, and it gives way to a request (an upload included) for at most 2 s a piece, so under steady traffic it reads a 32 KB piece every 2 s; it holds one folder's index keys (up to 2^20) while doing that folder's files, not one bucket; it comes round every 15 minutes whatever happened, since the hub sees a change made by hand only while a page holds its live line. The Move over page also offers, once, the old sheets moved and every track's details read. **The second part built** (`TODO.md`, "Step 8, second part"; `REVIEW.md` 175), on `feature/step-8b`: one kept copy per set, as an explicit hold (a path's pair with the path whose record it reads, written in the device's larger store), made only for what carries everything itself (sound, video, pictures, PDFs, books by their path) and only once the hub's SHA-256 of both agree now and the record is of the version the list names (`changed`, the hub's time of the file, stamped on each record); a record removed while another path holds it is shed (kept for that one, not shown as here) and let go of once nothing holds it; "free second copies" compares on the device before anything goes; Kinds and the search fold a set into one item, the path shown the one kept here; auto-download counts items. Differences from the design below: markdown, HTML and source are not held (their parts and their rewriting make it costly for little room); the notes of a set's paths are not yet shown together; the file tree, tags and collections still show places. Left of (c): `from` as a rule part, details following the same bytes; (e) works.

**Approach.** (a) The index of hashes that lasts, on the server. (b) Merge at upload turned on (step 4). (c) The reader treating the same bytes as one item. (d) Where each file came from shown. (e) Works, which is this plus addresses, and needs the engine.

**Design.**
- *The index.* The server's cache of the list (`.hub-cache/`) is remade at each start, so hashes cannot live there: hashing 20,000 files at every start is hours on a Pi. A folder of its own, `.hub-index/` at the top of the workspace (hidden, so not listed, watched or served), kept across starts:
  - `by-path.jsonl`: one line a file, `{ path, size, mtime, sha256, from?: { device, rel, label, at } }`.
  - `by-hash/<first two hex digits>`: 256 small files of `sha256<TAB>path` lines, so "is this hash here, and where" reads one small file and nothing else.
  A line is trusted only while the file's size and time match, exactly as the 64-entry cache does now (`file_sha256`).
- *Filling it.* New files are hashed as they arrive (step 4). Files already there are hashed by a background pass: one file at a time, in 32 KB pieces as `file_sha256` reads now, pausing while requests are being served, resuming from where it stopped after a restart. `GET /api/index` gives `{ "files", "hashed", "busy" }` so the reader can say "identifying files: 3,100 of 20,000".
- *In the list.* Do not add 64 hex digits to every entry of `/api/docs`. Give the reader the duplicates only: `GET /api/same` → `[[path, path, …]]`, the sets of paths with one hash. The reader folds each set into one item.
- *One item, several paths.* Paths stay the keys of everything (Section 8). An item is its set of paths with one **shown path**: the one kept on this device if any, else the newest. Its notes are the notes of every path in the set; its tags the tags of every path; its Kind the override on any of them. `alikeSets` already makes sets from names and confirmed pairs; exact sets from the index join them as `exactPairs` that need no asking.
- *Versions* (decision 1). A set of versions ("alike", by name or said by the user) is ordered newest first by the file's time, the newest shown and opened first, the rest behind "versions" as now. "Carry them here" (`POST /api/notes/carry`) stays the way notes follow to a newer version; nothing is carried without being asked.
- *Where it came from.* Shown in an item's "details": the device, the folder it was in, the label given at upload, the day. "These 40 came from the old hard drive" is then a rule part (`from`) in `rules.js`.
- *Works* (Section 12, step 6). `hub.json` `"works": [{ "id", "title", "files": [sha256…], "addresses": [{ "kind": "url" | "focus-aid" | "isbn", "value" }], "ts" }]`, bounded (5000 works, 20 files and 10 addresses each), written through a route of its own with `base`. A work is the item above plus its addresses, so a clip that names a document by Focus Aid's id or a URL finds whichever file of it the hub holds. The engine side is its own plan (`klyle-11/annotation-engine`, `TODO.md`, "Annotations that outlive their file": a work id taken on open, records for other files of the work no longer refused, re-anchoring on another copy). The hub keeps the mapping; the engine takes the id. A change there is written up in both repositories.

**Security.**
- SHA-256 over the whole file, compared whole, with the size. Never a shorter hash for identity. (The 16-digit FNV hash in `/api/blocks` is for anchors and must not be reused here.)
- The index is the server's. An upload may not write into `.hub-index/` (hidden names are refused already; keep it so), and a damaged index is rebuilt, never trusted: a line that does not parse is dropped and its file hashed again.
- **A folder served where it is is never written into.** Its files are hashed (read-only) and indexed in the workspace's own `.hub-index/`, not beside the files.
- Folding two paths into one item must not fold across a lock: a copy inside a locked tag and one outside are shown as one item only while unlocked, and the locked path is never named while locked.
- An address in a work is text. A URL is kept only if `https:`, is never fetched by the hub, and opens only through `goOutside`.
- Removing "the others" stays the careful path it is (`replaceOthers`): each taken off the hub first and kept seven days, the dialog listing every file. Identity makes duplicates visible; it must not delete them by itself.

**Memory and storage.**
- *Server.* Nothing of the index is held in memory beyond one line or one bucket. At 20,000 files a bucket is about 80 lines. Add to `memory.sh`: the background pass over the 20,000-file fixture, `GET /api/same`, and an upload that is merged, on both profiles. Disk: about 150 bytes a file, 3 MB at 20,000, counted in the quota.
- The background pass reads every byte once. On a Pi with a card, 50 GB of music is hours; it must be niced, pausable from Settings, and must not run while an upload is arriving.
- *Phone.* **Keep one copy of the same bytes.** Before `keepCopy` fetches a path, look for a kept path in the same set; if there is one, the item is kept already. Auto-download's count (`dueOf`) must count items, not paths, or it will fetch every duplicate. A set where two paths are both kept today (before this step) offers "free 212 MB of second copies", removing one only after the other has been read back.
- The device's copy of `/api/same` is small (only duplicates) and lives in IndexedDB `kv`.
- Offline, the device cannot learn that two files are the same; it uses the sets it last had. Say nothing has changed, do not guess from names.

**Checks.** Contract: "index a file", "the same bytes at two paths listed by `/api/same`", "a changed file hashed again", "a damaged index line rebuilt", on both profiles. `test:versions` extended. `test:autokeep`: duplicates counted once. `test:offline`: an item with two paths, one kept, opens with the server stopped from either path; freeing the second copy leaves it openable.

**Holes found.**
- **Notes on a PDF or a book already name the file by SHA-256** (`mg.doc`), and notes on markdown name it by path with a block anchor. So the same PDF at two paths already shares highlights in the engine's eyes but not in the reader's lists, which filter by `doc` path. The "one item" fold above fixes the lists; check the notes panel does not then show each highlight twice (once per path).
- An EPUB is listed as a folder of its pages, and kept on the phone as its pages, not its file. Its hash is the `.epub`'s. "One copy of the same bytes" for a book therefore means comparing the book's path, and keeping must be decided per book, not per page.
- The same file in two **workspaces** is two files; the index is per workspace. That matches "per hub and per workspace" in Section 8, but "the same song from my laptop and my desktop is one item" only holds inside one workspace.

---

## 11. Music, the studio, and apps that are HTML (added 21 November, afternoon)

### Music stays, and gets better at listening

**Decided:** everything music has now stays: the quick music button on the note box, the player in the nav, the player's sheet on the phone, the queue, and the music page. They are all part of the Music Kind. The Kind's page should be tailored more to listening.

**Proposed for the Music page:**

- Opens on **what you'd play next**, not a file list: carry on where you stopped, recently added, recently played, then albums and artists as panels.
- **Albums as covers**, tracks in track order (Section 3's rule), one press to play an album or shuffle an artist.
- **Your own music apart from other people's**, as a switch or a group (a tag such as `mine`), since you study both.
- Timestamps and notes on a track stay one press away from the player, as now.
- The rules in the repository stay: the file's own bytes are played, one sound element on a phone, nothing awaited between tracks. Not seen on the iPhone until you've tried it.

### Recordings and a quick voice memo button

**Decided:** Recording is its own Kind, and the hub needs a quick voice memo button.

**Proposed:** a microphone on the short home and in the nav's top row that starts recording in one press (the same recorder as the "+" menu's, `openMemo`), saved as a Recording, untagged unless you name a tag. It still reads the memo back from the device before saying it is saved, and still needs the hub's https address or localhost for the microphone.

### A Music studio

**Your thought:** you need a place for making music. Chordbook belongs there, and at least some voice memos. It is tied to the Music Kind, because part of it is studying existing music and your own. You asked for a solution.

**Proposed:** a Kind answers "what is this thing", and the studio is more "what am I doing". So the studio is a **page of its own in the nav, built from Kinds and tags**, not a Kind that things have to be moved into:

- **Studio** in the nav, beside Music. Its page has four panels: **Songs** (Chordbook songs), **Ideas** (Recordings tagged `idea`, with the quick memo button here saving straight into it), **My tracks** (Music tagged `mine`), and **Studying** (any Music you've put under `studying`, with its timestamps and notes shown).
- A voice memo is a Recording wherever it is. Tagging it `idea` is what puts it in the studio, so "some of them" works without a second copy or a move.
- A track you're studying stays in Music and shows in the studio too. One item, two places.
- Chordbook songs get a Kind of their own, **Song**, since they are neither documents nor archives.

**Hole:** this makes the studio a fixed page with built-in tag names. If you'd rather choose its panels yourself, it is really a Collection with a nicer layout, and could be built as that. *Open question A.*

### HTML: three different things

**Decided:** HTML and WACZ are Web archive by default. You pointed out that some HTML is apps, some archived pages, some lessons.

**Proposed split:**

| What it is | Examples | Where it goes |
|---|---|---|
| A saved page or archive | WACZ, saved HTML, files of links | **Web archive** Kind |
| A lesson or document | Gauntlet modules, exported HTML lessons | **Document** Kind |
| An app's own item | A Chordbook song | The app's Kind (**Song**) |
| An app | Chordbook itself, yt-shelf, art-gallery-sec, the grid app | **Apps** in the nav |

The hub already recognizes Gauntlet pages and Chordbook songs by what is in them, so the guess can be right without your help; anything else `.html` is Web archive until you change it.

### yt-shelf

Read from the file you attached. It is one HTML page that keeps your playlists, videos and channels in a JSON file (`youtube-shelf.json`), with categories, families of categories and channels; it looks titles and thumbnails up from YouTube; and it keeps a recovery copy in the browser's storage.

**Two ways, and I'd do them in this order:**

1. **Now: an app in the nav.** *Built 21 November 2026 (`TODO.md`, "YouTube Shelf, an app of the hub"): served by the hub as a stranger at `/apps/yt-shelf.html`, opened as a page of the reader, its data file `Apps/YouTube Shelf/youtube-shelf.json` read and written by the reader for it.* It opens as its own page, with its data file kept in the hub as a Web archive item so it is on every device and backed up with everything else. One thing to check when built: a page uploaded into the hub runs in a sandbox, where it cannot save its file or reach YouTube, so yt-shelf would be served as an app from its own address like the others, not opened as an uploaded page.
2. **Later: fold it in.** Its data is close to what the hub's Web archive already shows as a gallery of cards. Its categories would become tags, its families Collections, and the hub's look would replace the one you don't love. Your existing data would be converted, not retyped. That is a piece of work of its own and waits until tags and Collections (steps 2 and 3) exist. *Open question B.*

Links from the hub's phone app to your other installed apps are **not required** (your words: fine if they don't work).

---

## 12. Focus Aid and the hub (added 21 November, afternoon)

**Where this comes from.** You brought over the earlier planning for linking documents between the hub and Focus Aid: *works* (one id for a document, with its addresses and its files), *clips shown in sheets* (clips stay files, a sheet reads them, a clip with no note counts as a bare highlight), and *replies written on a sheet* (saved as an ordinary reply to the original annotation, remembering the sheet it was written on). Then your new thought: put Focus Aid on the hub's certificate, sync it across your devices, including the clipboard and a phone app, with clips reaching the hub by themselves under rules you set. And the catch you named: your existing clips vary a lot and are not all book excerpts, so both apps need controls over what goes in and out.

**What I could and couldn't read.** Focus Aid's repository (`klyle-11/focus-aidd`) is not one this thread can open, so everything about its inside is from the hub's side and from what you pasted. The suite's rules are from `SUITE.html` in this repository.

### How it fits this plan

The earlier planning and this plan agree, and each makes the other smaller:

- **A clip is a Kind (Clip), and a sheet is the note view of a Collection** (Section 6). "Clips in sheets" is the same thing said from the other side: a Collection that shows passages, fed by hub highlights and by clips alike.
- **A work is what "same file, one item" grows into** (Section 13's decision 1). You decided an item keeps its versions with the newest first. A work is that item, plus its addresses (a URL, Focus Aid's document id), so a clip can find its document whichever file of it the hub holds.
- **Clips in sheets does not need Kinds.** You said in the other thread that Kinds may not be adopted on `main`. That part can be built on `main` as it is, before anything else in this plan.

### Focus Aid on the hub's certificate

**Proposed:** Focus Aid joins the suite as the other apps did. It takes a port and a row in `SUITE.html`'s table, reads the certificate from the hub's state folder on each computer, and pairs each device inside the app before anything is sent or accepted. Nothing in the hub's certificates changes, and your phone needs nothing new installed for trust. A change to the register gets a line in `REVIEW.md`.

That gives two separate things, which should stay separate:

1. **Focus Aid syncing with itself** across your computers and a phone app: its clips, its tags, its documents. By the suite's rules: every record has an id made on its device and a stamp, a deletion is kept as a record, and neither side's data ever replaces the other's.
2. **Focus Aid delivering clips to the hub** by itself, in place of the export you carry by hand. The file format stays the one the hub reads now, so the hub's side barely changes.

### Controls on what goes in and out

Your clips are mixed, so nothing should flow by default. **Proposed, one rule language on both sides, built from tags:**

**In Focus Aid (what leaves):**
- Off until you turn it on. Then a rule: "send clips tagged any of these", with an "except" part. It is the same shape as a Collection's rule here, on purpose.
- A per-clip override: "never send this one" and "send this one anyway".
- Before the first send, and whenever the rule changes: "this sends 214 clips, holds back 1,030", with the list to look through. The same review idea as a Collection's exclusion rule.
- A clip that stops matching is **withdrawn**: Focus Aid tells the hub, and the hub takes the clip out of view but keeps any replies you wrote on it (below).

**In the hub (what is let in, and what it does once in):**
- Per paired Focus Aid device: accept or not, and a rule of its own (tags to refuse, or "hold everything for review").
- New clips land in the **Inbox** as Clips, tagged with their Focus Aid tags, and can be set to auto-download for the phone by tag as anything else can.
- A clip's Focus Aid tags stay Focus Aid's (they are replaced on the next sync, as now). Tags you add in the hub are the hub's and are kept apart, so neither app undoes the other. This answers the question left open in Section 6 about who owns a clip's tags.

### The holes

- **The clipboard (decided 21 November).** It syncs only between Focus Aid's own paired devices and **never to the hub**; the hub receives clips, by rule, and nothing else. A **lock on each pinned clipboard item**: a locked item is never synced and stays on the device it was pinned on. **Colour palettes do sync.** Proposed on top: the lock is checked on the sending device, before anything leaves it, so a locked item is never on the wire; locking an item that has already synced asks whether to take it off the other devices (it can't be un-sent, only removed from now on); and one press pauses clipboard sync on a device.
- **Replies on clips show in Focus Aid too (decided 21 November).** This changes the decision of 25 October (nothing goes back to Focus Aid) and the hub's standing rule that no feature sends a note anywhere, so it is kept narrow and written down when built (`CLAUDE.md`, `REVIEW.md`):
  - **The rule, in your words (21 November):** the 25 October decision stands, except with your own apps in this network: apps that work with their data offline and sync on shared wifi, with their servers on, paired with codes, and with the certificate's details checked. Nothing goes anywhere else. So the exception is for a paired suite app, not for Focus Aid alone, and each app that takes part still says exactly which records it exchanges.
  - **Only replies written on a Focus Aid clip go back**, and only to your own paired Focus Aid devices over the suite's sync. Notes and highlights on anything else in the hub never leave it.
  - A reply written in Focus Aid comes to the hub the same way, so the thread is the same in both. Each reply is a record with its own id and stamp, and a deleted one is kept as a deletion, by the suite's rules.
  - **How they are shown** (your words): replies under replies are **collapsed by default with their count** ("3 replies"); **pictures in them are shown as thumbnails**, and a press opens them in the **lightbox of the clip's own media**, alongside the clip's pictures.
  - A voice memo in a reply syncs as a file like a picture does, within the upload limit.
  - Hole: a reply can be written on both sides while they are out of reach of each other. Both are kept, in time order; nothing is merged or overwritten.
- **Two ways in at once.** While both the hand export and the sync exist, the same clip could arrive twice. The clip's id from Focus Aid, already in its front matter, decides they are one.
- **Replies outlive a withdrawn or edited clip.** A reply is a hub note on the clip's file. If the clip is withdrawn or deleted in Focus Aid, the reply is kept and shown as "its clip was withdrawn", never dropped.
- **Offline.** A clip counts as arrived only when the hub has read it back from its own disk; on the phone it counts as kept only when read back from the phone's storage, as every download does.
- **Not tried:** none of this has been seen on the iPhone, and Focus Aid's side is unread.

### Order, for this part

1. **Clips in sheets**, on `main`, hub only. No sync needed; works with the hand export. *Built 22 November with step 7 of Section 10 (`TODO.md`, "Step 7").*
2. **Replies on a sheet's passages.** *Built with it: a reply carries `via`, the page it was written on; shown in Focus Aid too is left for its side.*
3. **Focus Aid exports the document's id and its URL.**
4. **Focus Aid joins the suite:** its own sync between its devices, with pairing.
5. **Clips delivered to the hub by rule,** with the controls above on both sides.
6. **Works,** and the engine's work id.

Steps 1 to 3 need nothing from the certificate, so the sync can be designed while they are built.

### These steps in depth (added 21 November, evening)

The same second level as Section 10's, for the six steps above. **Focus Aid's repository is still unread from here** (`klyle-11/focus-aidd` is not one this thread can open), so its half of every step is what it would have to do to meet the hub, written from the hub's code, `SUITE.html` and Klyle's notes. Whoever builds steps 3 to 5 must read `docs/hub-clip-export.md` there first and correct this where it differs.

What the hub has today, from its code: a clip is a markdown file under `Focus Aid clips/<device>/`; the server reads its front matter in the first 64 KB for `title` and `tags` only (`read_front` in `server-cpp/src/hub.cpp`) and lists the tags on the document; the reader treats those tags as the file's own (`fileTagged` in `app.js`: nothing can be taken out from under them here); the files are carried over by hand and replaced by the next export.

#### Step 1 in depth. Clips in sheets (hub only, on `main`)

**Approach.** All in the reader. A sheet today finds notes (`matching` in `hub/js/sheets.js`); teach it to find clips as well and show each as a passage.

**Design.**
- A sheet's rule gains `clips: true` (default off for sheets that exist, so none changes by itself; a new sheet's dialog has "Include clips").
- A clip that matches the rule's `where` (a place or tag), `days`/`since` (the file's `changed`) and `words` (its title; its text too when the text is on the device) is shown as a row: the passage is the clip's own text, with no note. It counts as a bare highlight (`kinds: ['highlight']`), as Section 12 says.
- The row is not a note and has no id of a note. Give it a made-up key, `clip:<path>`, used only for the page's own order (`curated` `items`) and `hidden`. Step 7 of Section 10 changes that key to the clip's own id.
- `threads()` already puts replies under their note. A reply to a clip (step 2) is a note whose `doc` is the clip's path with no `replyTo`; show such notes under the clip's row.

**Security.** Clip text is drawn by the reader's markdown renderer and sanitizer and by nothing else. A clip is a file of the workspace like any other, so nothing new is served. Nothing is sent anywhere.

**Memory and storage.** A thousand clips are a thousand small files. Their titles and tags are in the list already; their text is not. Fetch a clip's text only when its row comes near the screen, from the kept copy first (IndexedDB `docs`), at most four requests at a time, and draw 60 rows at a time. With the server stopped, a clip that is kept shows whole and one that is not shows its title and "not on this device". Auto-download on a Focus Aid tag is how a phone gets them all; that works today.

**Checks.** `test:sheets`: clips found by tag, time and words; `clips: false` unchanged from today. `test:offline` new part: a sheet with kept and not-kept clips, server stopped.

**Holes found.** A sheet's `words` cannot search clip text that is not on the device. Say "searched in the clips on this device" on the sheet when the hub is out of reach, rather than showing fewer rows silently.

#### Step 2 in depth. Replies on a sheet's passages

**Approach.** A reply is an ordinary note (`POST /api/notes` with `replyTo`), written from the sheet's page instead of the document's.

**Design.**
- Under each row, "reply", using the note box there is. For a highlight or note: `{ doc, replyTo: <the note's id>, text }`. For a clip: `{ doc: <the clip's path>, text }` with no `replyTo`.
- "Remembering the sheet it was written on": add `via: { sheet: "<id>" }` to a note. The server keeps only the keys it knows on a new note, so `via` must be added there (an object with one id, cleaned as `replyTo` is).
- Replies under replies collapsed with their count ("3 replies"), pictures as thumbnails opening in the lightbox of the clip's own pictures (Section 12, the holes): that is drawing only, with the functions the notes panel has.

**Security.** These are the user's notes, kept in `notes/notes.json` as every note is, and they go nowhere in this step. `via` is an id, checked against the id pattern, and names nothing outside the hub.

**Memory and storage.** A reply written with the hub out of reach goes through the outbox the notes already use and is sent later with its stamp. Nothing new is kept. A picture pasted into a reply is a file in `inbox/` as now, and counts against the quota and the upload limit.

**Checks.** Contract: "a note with `via` kept", "a bad `via` dropped". `test:offline`: reply on a sheet with the server stopped, restart, the reply is under its row once.

**Holes found.**
- **A reply on a clip is held by the clip's path, and the export replaces the files.** If Focus Aid ever writes a clip under another name, the reply is on nothing. Until step 3 gives the hub the clip's id, show a reply whose `doc` is gone as "its clip is not here" and never drop it.
- Deleting a note removes it from `notes.json` outright (`DELETE /api/notes/<id>`); no record of the deletion is kept. That is fine while notes stay in the hub. It is not fine once replies sync (step 5): see there.

#### Step 3 in depth. Focus Aid exports the document's id and its URL

**Approach.** Small on both sides: more front matter from Focus Aid, more of it passed through by the hub.

**Design.**
- Front matter keys, proposed (to be matched to what Focus Aid can write): `id` (the clip's own id, made on its device, never reused), `doc_id` (Focus Aid's id for the document the clip came from), `url` (where that document is on the web, if anywhere), `source` (`focus-aid`), `updated` (a stamp).
- `read_front` passes them through on the list entry as `"clip": { "id", "doc", "url" }`: each up to 200 bytes (the URL 2000), no control characters, the URL kept only when it begins `https://`. They go in the cache line beside the tags, so an unchanged file costs nothing more.
- The reader keys a clip's row and its replies by `clip.id` from then on (a reply gains `clip: "<id>"`, added to what the server keeps), and shows "from: <the document>" as a link, opened through `goOutside` when it is a URL, or to the hub's own copy when a work names one (step 6).

**Security.** Front matter is text from another app's file. The URL is never fetched by the hub, is drawn as text, and opens only through the dialog that shows the whole address (`goOutside`). An `id` is used as a key in a `Map`, never as a path.

**Memory and storage.** About 100 bytes more per clip in the list, and so in `docs:<root>` on every device: a thousand clips, 100 KB. Acceptable; do not add the clip's text or an excerpt to the list.

**Checks.** Contract, the fixture's `fm/` folder extended: the new keys in each way YAML writes them, an `http:` URL left out, an over-long id left out.

**Holes found.** Two clips with one `id` (a copy made by hand, or an export from two devices of the same clip) must be shown as one, the later `updated` winning. This is also what makes "two ways in at once" (the hand export and the sync) safe.

#### Step 4 in depth. Focus Aid joins the suite

**Approach.** Almost nothing in the hub. Focus Aid follows `SUITE.html` as Time and Money and the job app did.

**Design, hub side.** A row in `SUITE.html`'s table with Focus Aid's port (one not in the table: 4321, 8765, 8766, 8787, 47820 to 47823 and 47830 are taken), then `SUITE.pdf` printed again from it. Focus Aid's line is added to the built-in apps of step 1. A line in `REVIEW.md`, since the register is part of who serves under the hub's name.

**Design, Focus Aid side (from `SUITE.html`).** It reads `cert.pem`, `key.pem` and `cert.names` from the state folder of the computer it runs on and writes nothing there; serves at this computer's own name on its own port; announces only that name, and stays quiet for the hub's name while something listens on `127.0.0.1:4321`; pairs each device inside the app with a short code before anything is sent or accepted; every record has an id made on its device and a stamp, a deletion is a kept record, and merging is the same in any order.

**Security.** From `SUITE.html`, section 7, and worth repeating because the clipboard is involved: the certificate proves which computer answered, not which app or which person. Any program on a suite computer can read the key. So Focus Aid's own pairing secret, per pair of devices, is what protects its sync, and the lock on a pinned clipboard item must be checked on the sending device before anything is encrypted or queued. The hub's certificates, its authority and its paired devices are not changed by this step; nothing is made, replaced or deleted in `~/.config/hub`.

**Memory and storage.** None in the hub. On the phone, Focus Aid's app is another installed page at another address (another port), with its own storage and its own quota; it does not share the hub's kept copies and the hub cannot keep it for offline use.

**Checks.** `npm run suite:check` on each computer; `npm run test:suite` after the table changes; the suite's own list (section 9), including "tested with the server's process stopped, and with a certificate for the wrong name".

**Holes found.** None on the hub's side. Not seen: Focus Aid as a phone app does not exist yet as far as this thread can tell.

#### Step 5 in depth. Clips delivered to the hub by rule

**Approach.** This is the step with real security work in the hub, because for the first time a program that is not the reader writes to the hub by itself, and for the first time some notes leave it. Build it narrow: (a) a kind of paired device that can do only this; (b) delivery and withdrawal; (c) the hub's own accept rules; (d) replies in both directions.

**Design.**
- *A delivering device.* Focus Aid pairs with the hub as a device does (`POST /api/pair` with a code from Settings), and is recorded in `devices.json` with `"scope": "clips"` and its own folder, `Focus Aid clips/<device>/`. A device with that scope may call only the routes below; every other route answers 403 for it. Today a paired device may do everything, so this is new: the check goes where the token is checked, before any route.
- *Delivery.* `PUT /api/clips/<id>` with the clip's markdown as the body. The server writes `Focus Aid clips/<device>/<id>.md` (the name made by the server from the id, which must be 1 to 64 letters, digits, `_` or `-`), through the same temporary file and the same limits as an upload, and answers only after reading the file back from disk (Section 12: "a clip counts as arrived only when the hub has read it back"). The same id again with a later `updated` replaces it; an older one is answered `{ "kept": "newer" }` and changes nothing.
- *Withdrawal.* `DELETE /api/clips/<id>` moves the file to `.removed/` as `DELETE /api/file` does (kept seven days), and records the withdrawal. Replies stay in `notes.json` and are shown as "its clip was withdrawn".
- *The hub's accept rules.* `hub.json` `"clipsIn": [{ "device", "accept": bool, "refuse": ["tag", …], "hold": bool, "ts" }]`, set in Settings on a reader (not by the delivering device). The server applies them at delivery, since it is the one receiving: not accepted → 403; a refused tag in the clip's front matter → `{ "refused": "tag" }` and nothing is written; `hold` → written to `Focus Aid clips/<device>/.held/` (a hidden name, so not listed, served or searched) until accepted from the Inbox, which moves it.
- *Replies out and in.* Two routes for the delivering device and nothing else of the notes: `GET /api/clips/replies?since=<stamp>` gives `[{ "id", "clip", "replyTo", "text", "ts", "at", "gone"? }]` for notes whose `clip` is one of that device's clips; `PUT /api/clips/replies` takes the same shape from Focus Aid and stores each as an ordinary note with `clip` and its stamp. A later stamp wins per reply; the same reply sent twice changes nothing.
- *Deletions kept.* For clip replies only, a deleted reply is kept as `{ "id", "clip", "gone": true, "at" }` instead of being removed, so the deletion reaches the other side and an old copy cannot bring the reply back (the suite's rule). Ordinary notes are unchanged.
- *A reply's pictures and voice memos* are files in the hub (`inbox/pasted ….png`, `Voice memos/…`). `GET /api/clips/file?reply=<id>&name=<…>` serves a file only if that reply's text names it. Files Focus Aid sends with a reply arrive through `PUT /api/clips/file` into its own folder.

**Security.**
- **This changes the standing rule** ("no feature sends a note, a highlight or a document anywhere"; `CLAUDE.md`, "Notes") in exactly the way decided on 21 November: replies on Focus Aid clips, to the user's own paired Focus Aid devices, and nothing else. Write that sentence into `CLAUDE.md` and `REVIEW.md` in the same commit as the code, with the routes named. The test for it is as important as the feature: a scoped device asking for `/api/notes`, `/api/docs`, `/raw/…`, `/api/config` or a reply on a document that is not its clip gets 403 or nothing, in `test/contract.sh`.
- The scope is checked by the server from `devices.json`, never from anything the device sends. A scoped token cannot pair another device, make a pairing code, see the device list, or change settings.
- The file name is made by the server from the id; the id pattern excludes `/`, `.` and anything else that could leave the folder. The device's folder name is fixed at pairing.
- Delivery is a write by a program, so limit what it can cost: the upload limit per clip (clips are small: cap at 2 MB), a count per minute, and the quota as for any upload (507, and Focus Aid must show it as "the hub is full", not as a failure).
- Focus Aid, as a program and not a browser page, sends no `Origin`; the hub's rule against other websites does not stand in its way, and the token is the proof. If its phone app is a web page at another port, it is another origin and uses the bearer token path that a reader loaded from another hub uses, which is already limited to pages on the home network.
- The clipboard never comes here (decided). The hub has no route that would take it; the delivering scope is the guarantee, since it can write clips and replies only.
- A change to who may connect and what they may do: `REVIEW.md`, and `CERTIFICATES.md` if anything about devices is said there.

**Memory and storage.**
- *Server.* A clip is written in pieces as an upload is. The replies route reads `notes.json`, which the server parses whole today; with many replies asked for often this is the most expensive thing here on a Pi. Answer `since` from a small index kept beside the notes (reply id, clip, stamp) and read `notes.json` only when something is newer. Add both routes to `memory.sh`.
- Held clips count against the quota; show how many are held and their size in Settings, and let them go after 30 days unaccepted.
- *Phone.* Clips arrive in the Inbox as Clips with Focus Aid's tags, and a tag set to auto-download fetches them as anything else (`autoRun` is called when the list changes). Each is counted as kept only when read back from the phone's storage. A phone fetching a thousand clips at once must stop at the first refusal for want of room and say what the browser reports, as now.
- A withdrawn clip that is kept on a phone: the copy is not removed by itself (a copy removed by the hub while the phone is offline would be a surprise). It is marked "withdrawn" when the phone next hears from the hub and offered for removal.
- Focus Aid's tags stay Focus Aid's and are replaced with the file; tags added in the hub are the hub's, held against the clip's id (so they survive a replaced file). Keep them apart in the reader as `fileTagged` already does.

**Checks.** Contract: pair with scope; deliver, deliver again older and newer, withdraw; every forbidden route refused; a held clip not listed; a refused tag; replies out filtered to the device's own clips; a reply's deletion kept and sent. `test:offline`: clips delivered while a phone is away arrive in its Inbox when it returns, and those under an auto-download tag are kept and open with the server stopped.

**Holes found.**
- **A reply written on both sides while apart** is two replies with two ids, both kept in time order (Section 12 says so). But an *edit* of the same reply on both sides is one id with two texts: the later stamp wins and the other text is lost. Say that in both apps' docs; if it matters, keep the losing text as a hidden earlier version, as the server already keeps earlier copies of `notes.json`.
- **The reader's device clock.** Notes use a hybrid clock that takes the later of the device's clock and the latest stamp it has seen. Focus Aid must make stamps that compare with the hub's as text in the same way (16 digits of milliseconds, 4 of a counter, a device name), or one side will always win. This has to be agreed before either side is built; it is the most likely place for the two apps to disagree.
- Refusing by tag at the hub and sending by tag at Focus Aid can disagree for ever (Focus Aid sends, the hub refuses, Focus Aid sends again). The `refused` answer must be remembered by Focus Aid against that clip's `updated`, and not sent again until the clip or either rule changes.

#### Step 6 in depth. Works, and the engine's work id

This is Section 10's step 8, (e): see "Step 8 in depth" there for the shape of `"works"`, the index of hashes it stands on, and what the engine has to change. What Section 12 adds:

- A clip's `doc_id` and `url` (step 3) are two of a work's addresses. When a clip arrives, the hub looks for a work with that address; if there is one, the clip's row links to the hub's own copy of the document, whichever file of it is there. If there is none, nothing is made by itself: the clip shows its `url`, and "this is the same as…" in the clip's menu lets the user name the document once, which adds the address to that work.
- A work's id is made on the device that makes the work, random, as the suite's rule for records says, so two hubs or Focus Aid can each make one and merge later by address.
- **Security.** An address is text and never fetched. A work joins files only by their SHA-256 or by the user saying so, never by a title alone, since a wrong join would put one book's highlights on another.
- **Memory and storage.** Bounded as written in step 8. On the phone the works list is small and lives with the settings; finding a clip's document needs no request.
- **Hole found.** The engine today refuses annotations whose `doc` is not the open file's hash. Until its work id exists, "one work, several files" in the hub is a link between items, not shared highlights. Say that in the reader ("highlights are on the copy they were made on") rather than letting it look broken.

---

## 13. Decided, and still open

**Decided by you, 21 November:**

1. **Same file, one item**, by its content. **Versions are kept:** older versions stay, the newest is the one shown and opened first. The hub's version sets ("alike") already hold this; the new part is that an upload of a changed file joins the set as the newest instead of arriving as a stranger.
2. **The hub owns its copy** and remembers where each file came from.
3. **Colon for nested tags.**
4. **Collections do not nest.** A Collection today inside another becomes a flat one; what it held is reachable by its tags.
5. **Inner folders at upload** are offered as tags to tick, either nested under the upload's tag or as tags of their own, not nested.
6. **Metadata** starts from the file, your edits win, the file is never changed.
7. **Locks** move to the tag made from the folder; anything under a locked tag is hidden everywhere until unlocked. A lock stops both the reader and the device (21 November, evening): the server refuses what is locked to a device that has not unlocked it.
8. **Recording is a Kind;** a quick voice memo button; music's controls and page stay and improve.
9. **A tag that already exists at upload** warns and lets you join it or rename.
10. **Search mode** opens on the big search box; other view modes open on the short home.
11. **Page capture's markdown transcripts stay Clips.**
12. **A Collection may carry a rule as well as tags.**
13. Flatten in the view; browse by Kind with tabs as now; Pinned on the short home; HTML and WACZ are Web archive by default.

**Still open:**

- **A. The studio:** *decided (21 November):* the Music studio page as described in Section 11, with its four panels (Songs, Ideas, My tracks, Studying) built from tags.
- **B. yt-shelf:** *decided (21 November):* an app in the nav now, folded into Web archive later with its data converted. The three-way split of HTML (Web archive, Document, an app's own Kind, Apps in the nav) is decided too.
- **C. Focus Aid** (Section 12): *answered.* Clipboard stays among Focus Aid's devices, with a lock per pinned item and palettes syncing; replies on clips show in both apps; the order of Section 12 is agreed. Left: Focus Aid's own repository has not been read from this thread, so its side of the plan needs checking there.
- **D. Your real drives:** later, the hub can list what you use and where it came from. Not part of this plan.
- **E. What on today's front page below the top** goes behind the Kinds: the pictures and the library's panels, unless you say otherwise.

**Found while going deeper (21 November, evening), not decided:**

These came from reading the code for the second level. Each is written up under its step; the ones here are those that change what a step costs or what it promises.

- **F1. A phone that was offline can write old tags and Collections back over new ones.** *Built (21 November, night), as the first part of step 2:* the `rev` guard on the tags, the collections and the sheets, the tags sent a few at a time with records of renames and removals. *Closed (22 November), by the sync dialog (Section 10, 6½):* collections are sent one at a time, each with its own rev, and brought together against the hub's list as the device last had it, so a collection or an item taken out on one device stays out after a refusal; a real clash is asked.
- **F2. A lock is asked by the reader only.** *Answered (21 November, evening): a lock stops both the device and the reader.* The server will refuse locked paths to any device without an unlock of its own, and kept copies of locked items are sealed on the phone (Section 10, step 5 in depth, Security).
- **F3. Raising the tag limits is not a number to change.** Settings are sent whole in at most 1 MB and the Pi's ceiling is 6 MB. Tags should point at folders where they can, and be saved one at a time (step 2 in depth). *Built (21 November, night):* in a file of their own, read a tag at a time; 2000 tags of 40,000 items within the ceiling on both profiles.
- **F4. Merge by content needs an index of hashes that lasts across restarts** (step 8 in depth). Step 4's dialog can ship before it; the merging itself waits for it.
- **F5. Clips delivered by Focus Aid need a kind of paired device that can do only that** (Section 12, step 5 in depth). Today every paired device can read everything.
- **F6. Synced replies need deletions kept as records, and the two apps' stamps must compare the same way.** Both have to be agreed with Focus Aid's side before either is built.
- **F7. "Recently played" would differ per device** unless it is kept on the hub. Say if you want one list.
