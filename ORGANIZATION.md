# The hub's organization system: the plan

Written 21 November 2026 with the user, in one conversation, and decided there point by point. It is the plan for how the hub is got around from now on: Kinds, tags and collections in front, folders only where things are kept. `TODO.md` ("The hub's organization: Kinds, tags, collections") has the steps and what is built; this file is the reasoning and the decisions, kept whole so that an agent picking up a later step has them without the conversation.

Read Section 13 first: it lists what the user decided and what is still open, and it wins wherever an earlier section still says "proposed" or points at an old question number. Where this file says "you", it is the user.

**Where it stands (21 November, afternoon):** most of the questions are answered. Section 13 is the list of what you decided and what is still open, and it wins wherever an earlier section still says "proposed" or points at an old question number.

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
8. A **"show storage folders"** switch, off by default, keeps the old view reachable for a while, in case something can't be found any other way.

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
7. **Sheets folded into Collections;** Clip as a Kind.
8. **Content identity everywhere** (if you confirm it): the same bytes are one item across devices and uploads; where each file came from shown.

Each step updates `TODO.md`, `REVIEW.md`, `server-cpp/API.md` and `CLAUDE.md`, as the repository requires, and is checked with the server stopped.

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

1. **Now: an app in the nav.** It opens as its own page, with its data file kept in the hub as a Web archive item so it is on every device and backed up with everything else. One thing to check when built: a page uploaded into the hub runs in a sandbox, where it cannot save its file or reach YouTube, so yt-shelf would be served as an app from its own address like the others, not opened as an uploaded page.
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

1. **Clips in sheets**, on `main`, hub only. No sync needed; works with the hand export.
2. **Replies on a sheet's passages.**
3. **Focus Aid exports the document's id and its URL.**
4. **Focus Aid joins the suite:** its own sync between its devices, with pairing.
5. **Clips delivered to the hub by rule,** with the controls above on both sides.
6. **Works,** and the engine's work id.

Steps 1 to 3 need nothing from the certificate, so the sync can be designed while they are built.

---

## 13. Decided, and still open

**Decided by you, 21 November:**

1. **Same file, one item**, by its content. **Versions are kept:** older versions stay, the newest is the one shown and opened first. The hub's version sets ("alike") already hold this; the new part is that an upload of a changed file joins the set as the newest instead of arriving as a stranger.
2. **The hub owns its copy** and remembers where each file came from.
3. **Colon for nested tags.**
4. **Collections do not nest.** A Collection today inside another becomes a flat one; what it held is reachable by its tags.
5. **Inner folders at upload** are offered as tags to tick, either nested under the upload's tag or as tags of their own, not nested.
6. **Metadata** starts from the file, your edits win, the file is never changed.
7. **Locks** move to the tag made from the folder; anything under a locked tag is hidden everywhere until unlocked.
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
