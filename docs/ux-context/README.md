# The hub's UX context: read this first

The one place every agent in this project reads before judging, proposing or changing the UX or UI of any part of the hub (cs-learning). Its job is to let you weigh one feature against how the whole app is arranged, without reading a hundred threads first.

- **Current state, not history.** When something here stops being true, change the line. Don't add a "later" line under it.
- **Where the truth lives.** The live UX is on the branch `claude/new-system` (the organization work; `main` is behind it). There, `CLAUDE.md` holds one rule per feature, with the names in `app.js`. `REVIEW.md` holds each change: what was asked, in Klyle's words, what was checked, and what is left. `ORGANIZATION.md` holds the plan for Kinds, tags and collections. This index tells you which of those to read. It doesn't replace them.
- **Last brought up to date:** 28 November 2026, from all 107 threads in the project, the project files and `claude/new-system` (PR #99 and #100 merged).

## How to use it

1. Before you evaluate a feature, read sections 1 to 3 below. Then read that feature's row in section 5 and the docs it links to.
2. Judge the feature against the principles in section 2 and the patterns it ought to share (section 1). Then check whether section 4 already lists the issue.
3. When you finish a UX review, a proposal, or a notable UX change, add or change its row in section 5. Put screenshots in a folder of their own under `/mnt/project-files/<feature>/` and link the folder; copy it, pictures made smaller, to `docs/ux-context/<feature>/` in the repository in the same pull request. Give the source thread by its id, so the next agent can `read_thread` it. Keep each row to one or two lines.
4. Read this file again just before you edit it. Other threads write to this folder too, and the last write wins.

---

## 1. The app at a glance

The hub is a local-first reader and library: one C++ server (`hubd`) on Klyle's computer or a Pi, and a PWA used **mostly on an iPhone from the home screen**, where reading what was kept on the device with the server out of reach is a core need.

**Layout on a computer.** Three columns:
- **The file list** (left nav), in this order: the inbox, Pinned (a section that opens and closes), Tags, Collections, Sheets, Kinds (open by default), Apps. Collections come before tags wherever both show on a page; the nav itself puts tags above collections, which Klyle asked for. Every item is indented under its collapsible section. The outline under the list closes and is dragged to size (`#tocGrip`).
- **The main pane** with its tabs.
- **The right pane** with its own tabs. Nothing opens on the right unless asked for (⌥\\, "to the right →", ⇧Enter, a ⌘/Ctrl/Alt press, "Open beside"). The exception is apps and Gauntlet pages, which open on the right by default. The right pane's bar ends with "← main" and "× close".

**Layout on a phone.**
- A top bar, with the Files list in a drawer.
- One pane only.
- The note box at the foot. Its idle line has the quick row (⚡ shows it on a document) and the music button.
- Dialogs, menus, the player, the add box and the selection bar are all **sheets from the foot**, closed by swiping down (`swipeDown`).
- Documents and books open **full screen** by default, with small transparent controls at the top left (`#bareBar`: the full-screen toggle first, then ⚡).

**Ways of getting around.**
- **Search (⌘K).** Opened empty, it shows panels that open in place: an "Inbox" line, then Tags (right under it since 30 November 2026, asked), "Where you were · Lately", the Kinds, Apps and Collections. Terms are separated by ", ". Results show a Kind badge, and tags and collections come up as results. The box fits the screen with no page scroll, and the player is pinned at its foot (`seekDock`). In the Search view mode the hub opens straight onto the search box.
- **The short home.** The top of `FRONTPAGE.md`, the Inbox line, then Tags and Collections, each a section its heading folds (tags as tiles, collections as cards in rows; a card or a nested tag opens out under its row), the Kinds, Pinned as one line, Apps, Books. Over the title, the boxes "Where you were", notes and Tags (the Collections box there was taken out, 5 Dec); in the Tags box a press changes only the list under the marks. It is always kept on the device.
- **The contents dial.** `#tocBtn` on every page, built from `pageOutline`. A phone's title opens it.
- **The way back over the title.** `crumbsNav` follows the pane's back trail. Ctrl/⌘← goes back.

**Adding things.** One "+" (⌘I) opens a menu: files, scan, voice memo (⌘V), write a clip, folder, tag, and last "Capture a page…". Both files and folders go through a dialog with "Tags".

**Menus.**
- Every item has one menu (⋯ on a computer, a long press on a phone). Its first line is **"Open"**. "Remove from collection" is last where the item shows inside a collection, and "Delete…" is last for a file.
- On a phone, "Tags, Collections…" starts a selection, with a bar at the foot (Tag, Collection, More).
- A document's ⋯ menu has one "Other tabs · N…" line, not a line per tab (PR #100).

**Organizing.**
- Kinds: 19 of them, worked out from the files and never stored.
- Tags: nested with a colon, lockable like folders, suggested as you type in every tag field.
- Collections: groups of tags, with a rule and its exceptions. Sheets are folded into them. Collections don't nest.
- Organize (from the settings) is a whole-hub table, with Finder-like selecting and renaming by pattern.
- Uploads are flattened under a tag. Folders are kept on the disk only, and **nothing draws a folder** (5 Dec, REVIEW 262): a folder a tag or a collection holds shows as the files in it, the file list ends with the Kinds and Apps, and the one way to see folders again is the settings' "show the storage folders" (this device, off).

**Tag, collection and Kind pages.** Each has one bar to switch between "table" and "cards", kept per page. Tables show thumbnails and every detail, and sort by any column. The Books page is built for books.

**Reading and annotating.**
- The engine (`marginalia-engine`) draws the selection flyout, the highlights, the find bar and the link picker. The reader decides what each of them does.
- The notes panel has a note card with one left edge: the quote, then the note, then a quiet line for the date and actions, with delete in a menu.
- A highlight can run across page breaks.
- Internal links take a press for "here". A small `#linkFly` offers "New tab" and "To the side", on hover or right-click on a computer and on a long press on a phone.
- Any outside address asks first, in a dialog that shows the whole address (`goOutside`).

**Music.**
- `.player` is drawn by `renderPlayers`. On a phone it opens as a sheet from the foot, along with the queue.
- The queue's ⋯ holds "Play next", "Add last" and "Take out". Each line of the queue has up, down and ⋯.
- Timestamps (T), speed and crossfade where the device allows it.
- On iOS there is one sound element, and nothing is awaited between tracks.
- Since 28 Nov, a track's page is the Music page. The large player sits at its head, and a small bar sticks at the top once the controls scroll away. Each group (albums, artists, recently added) shows as a table or cards, and "Every track" is a table. A folder of singles shows each track's own cover. REVIEW 225.

**Apps inside the hub.**
- YouTube Shelf, Writings, Chordbook, The Gauntlet and the Studio.
- The apps picker (a sheet of cards on a phone) swipes sideways only.
- Apps are ordered by when they were last opened.

**The Studio.** It stays in the hub (decided after the review). Capture is hub-wide: "Write a clip…" in "+" and in a page's ⋯. Clips is a page of lines, and Ideas is a view of it.

**Look and themes.**
- ⌘8 opens Look. Its title and close stay at the top while it scrolls.
- Documents drawn as text are on plain white or night paper unless "pages in theme" is on (REVIEW 241).
- Themes: Plain, the panel themes, Pale Yellow, and Your colour (one hex, with ripple, pop and glow, and a ripple-strength slider).
- Your colour, its switches, its favourite colours and its kept ripples are the same on every device (5 Dec, REVIEW 263): changed on the device first, sent when the hub answers, the later change winning. Which theme is in use, ripple strength and speed stay per device.
- High contrast is a switch over any theme. Soft edges (stitched seams) is a switch too.
- The faint TAATAP affirmation word sits at the top right.

**Keyboard.**
- There is one list (`hub/js/keys.js`), and "?" shows it.
- What has a shortcut has a button in the quick row, so a phone has a way too.
- Escape closes any overlay, and asks first if something would be lost.
- **Pane focus is deliberate.** It moves only when you click or Tab into a pane, press ⌥⇧←/→, step to a tab, or open something into a pane.
- Keys fall into three groups: "acts on the focused pane", "acts anywhere", and the app's own keys inside its frame. "?" lists them in those groups.
- The pane without focus has its tab name greyed. With the bars away, a line runs along the top of the focused pane, and a ring flashes when focus is moved by key.

## 2. Standing principles and Klyle's decisions

These hold across features. Most are in `CLAUDE.md` on `claude/new-system` with their reasons. A new design that breaks one needs Klyle's say-so.

**Shape of the app**
- **One thing at a time.** Klyle likes the old Photoshop or PDF-reader way of working: open files to view them, with no whole library in your face. Browse by Kind; open an item, and the library gets out of the way (`ORGANIZATION.md` §9).
- **The hub is a place you go,** not a layer over other apps (recommended in the activity vision; not yet confirmed by Klyle).
- **Collections are the neat groupings; tags get to be many.** So collections come first on pages. Nothing limits the number of tags.
- **Panels open where they are.** Something new that groups things on the front page or in the search is a panel that opens in place (`foldPanel`). It is not a card that leaves the page, and not a separate list sitting above the panels.
- **Keep controls few on narrow panels.** A new action goes in a menu or behind "more…", not on the line. On a phone, a line of a list is its name and its keep mark, and nothing more.
- **One entry point per action, reused everywhere.** For example, ⌘I presses the real "+", and shortcuts trigger the same entry points as the buttons. Don't build a second list of a track's moments, a second player, or a separate crumb line. Extend the shared one (`pageOutline`, `renderPlayers`, `addCrumbs`, `itemActions`).

**Visual system** (from the Gestalt review, built in PR #53 and #54)
- **Sizes come from one scale.** Every padding, margin, gap, text size and corner in `hub/index.html` is a token, and `npm run test:scale` fails on a value that isn't.
- **There are four kinds of button:** secondary (outline), primary (`.main`, filled), quiet (`.quiet`), and `.danger` for things that can't be undone. Never invent another.
- **The accent means a link, or where you are.** It never marks a button's outline or a warning. Warnings are amber (`--wait`) or `--bad`, with a sign beside them.
- **Grouping by proximity, with one left edge per card.** Actions sit under the title, not at the foot of the page.
- **Pages of things have margins** (asked 2 December 2026: "they will feel more digestable and less visually overwhelming"; then greater, #129; then "balance and viewability"). On a computer the front page, the inbox, the Music page and every Kind's, folder's, collection's and tag's page (cards or table) are a centred column of 52em with 9% of the pane at each side (24 to 144 px); a phone keeps a gutter measured for it, 24 px on such a page, 32 from 414 px wide (16 for a document), and the safe areas on its side. Everything on such a page takes the column's two edges, the title's: no group capped or set in on its own, only running text at the reading width; a phone's galleries two cards across at the usual size (REVIEW 253, 255, `library-margins/`).

**Phone**
- Sheets come from the foot and close with a swipe down. A long press opens the menu. Touch targets are at least 44 px.
- Gestures lock to one axis. A sideways strip must never scroll vertically, and a sheet moves only for a deliberate swipe down.
- Documents open full screen. Interruptions should wait (proposed in the activity vision, not built).

**Trust and safety in the UI**
- **Nothing is said "saved" until it has been read back** from this device's storage. Quota errors show what the browser reports (`noteRefusal`).
- **Nothing typed is lost without asking** (the note box, clip drafts, the recorder's take).
- **Destructive steps list what they will touch, and can be put back:** "Delete…", "replace the others", seven days kept aside.
- **Outside links ask first.**

**Honesty about testing**
- Most work is checked in Chromium at phone size with the server stopped, and has **not been seen on the iPhone or in WebKit**. Say so in every UX report until it has been.

## 3. Known gaps across the app

These cut across features. Check here before you call something new.

- **The iPhone and WebKit are unseen** for nearly every change since mid-November: sheets, the keyboard over sheets, long press, the full-screen controls, the swipe in the apps picker, music out of sight, auto-download.
- **CI can't start jobs on GitHub,** since 24 November (billing or Actions minutes). Every recent PR was merged on local checks only.
- **Known failing checks on `claude/new-system`:** the server-off parts `keys` (REVIEW 218), `seek` ("search panels"), and `kept` ("a note copied with the server off"), plus the service-worker quick check and the Writings frame on a computer.
- **Left over from the Gestalt review:**
  - One content column shared by home and the reader (Klyle's call: it costs the cards room). Pages of things are now a centred 52em column with margins, everything in it on its two edges (REVIEW 253, 255), the reader's text 40em: still two widths.
  - The folder line that wraps in the file list (the row needs rebuilding).
  - Dark themes, PDF and book pages, and focus mode were never reviewed.
- **The quick row is full.** Where a clip button and its shortcut should go is undecided.
- **Chordbook** needs its page rebuilt before ⌥⇧ arrows pressed inside it reach the hub.
- **Klyle feels some of the UI is janky because it runs in a browser.** The finding: a desktop app would draw the same page in the same engine, so the fix belongs inside the page.

## 4. Open UX decisions waiting on Klyle

- **The activity vision:** four decisions, each with a recommendation (`activity-vision/activity-vision-ux-proposal.md`, "Decisions for you"):
  1. A place, or a layer over other apps.
  2. Whether scenes sync to every device.
  3. Whether snapshots stay on the device.
  4. Whether the reading table stays parked.
- **The art gallery inside the hub:** four decisions (plan artifact below). The main one is whether the hub is the gallery's only door.
- **Pane focus:** a file clicked in the list opens in the focused pane. Should it always open in the main pane instead?
- **⌥V and ⌥I inside apps:** should they be handed over from the apps (Writings, YouTube Shelf, Chordbook) to the hub?
- **Tab line in the docs ⋯ menu:** keep the one "Other tabs · N…" line, or remove it?

## 5. Area by area: where the detail is

Threads are given as `cmsg_…` ids (use `read_thread`). Screenshot folders are under `/mnt/project-files/`. "REVIEW n" is an entry in `REVIEW.md` on `claude/new-system`.

### Reviews and proposals that span the whole app

| What | Where | Thread |
|---|---|---|
| **Gestalt review** (8 principles, desktop and phone; ranked fixes, mostly built) | [doc](https://claude.ai/artifact/PJhc5Gu2kfgDcZMt7CLVnH), `gestalt-review/`, PR #53 and #54, REVIEW 132 | Evaluate Gestalt principles `cmsg_01JbvCH188BCmrBb8iggyJTTH6sS7xJ5LMR4R8iGEeezP1` |
| **Activity vision** (scenes: put down and pick up, ranked tiers, 4 decisions open) | `activity-vision/activity-vision-ux-proposal.md` | `cmsg_01JbvCH188BCmrBb8iggyJTTApk4aBH7m774SqM6HLJVa4` |
| **Organization plan** (Kinds, tags, collections, short home, browsing one thing at a time; §13 decisions) | `organization-plan/plan.md`, `ORGANIZATION.md` in the repo | Deepen each phase `cmsg_01JbvCH188BCmrBb8iggyJTT7sG2oGgAqWRhNZWXpFoHV6`; steps 1 to 4 and on: `…LzoVX1XCiqSzdBQ6PqDPsB`, `…EMDKV5ij4ayXpxEEE4hZhU`, `…AkgMBLehVTCL34sgBD8iQU` |
| **Organizing files** (Kinds, loose folders, drag tray) | [doc](https://claude.ai/artifact/GGQnHVsbNi3cekxPKqmCTS), `organizing/` | `cmsg_01JbvCH188BCmrBb8iggyJTTFvJR5CQJm1acFDaQNpRCBk` |
| **Phone ways for shortcuts** (each key has a phone way; the quick row) | [doc](https://claude.ai/artifact/YYaHmRvnWrLE3CJLt5PAbK), `phone-ways/`, `keyboard-shortcuts/` | `cmsg_01JbvCH188BCmrBb8iggyJTT5i2KAatznvkRZ3SFFtX1cg` |
| **The reader on a phone, assessed** (24 Oct) and **an evaluation of main** (29 Oct; lenses and scorecard) | `TODO.md` and REVIEW 64 to 73 and 86 to 101; `EVALUATION.md` | (pre-project) |
| **Combined review passes** (cross-feature bugs found on merge) | PR #93 (18 findings), PR #95 (links) | `cmsg_01JbvCH188BCmrBb8iggyJTTQ6zfbZT3dbNUdCEe1VvsF6`; `cmsg_01JbvCH188BCmrBb8iggyJTTCMnheUmSXtjabDzPFWvyUT` |
| **Desktop app?** (no: the jank is inside the page) | — | `cmsg_01JbvCH188BCmrBb8iggyJTTXtnyToW9VvamN33D1vj6Ti` |

### Features

| Area | Current shape, in one line | Docs and screenshots | Thread(s) |
|---|---|---|---|
| Short home and Kinds | Front page's top, Inbox, Kinds, Lately, Where you were | `short-home-and-kinds/`, `home-panels/`, REVIEW 153 | `…LzoVX1XCiqSzdBQ6PqDPsB`, `…KEwGp5ckotce8XqLSUCwj8` |
| Margins on pages of things | Home, the inbox, the Music page and every Kind's, folder's, collection's and tag's page: on a computer a centred 52em column, 9% of the pane at each side (24 to 144 px), every group on the column's two edges; a phone 24 px, 32 from 414 px wide, two cards across, the safe areas on its side (`--page-side`, `test:margins`). Not seen on the iPhone | `library-margins/` (before #124 and now at 1440, 1920, 390, 430 px; `aligned-*`, #129 and now), REVIEW 253, 255 | `cmsg_013qGcqAiT7dcWtLutGxLWEFQJLwRUnjrwMRdGMXzJQEkm` |
| Home's Tags and Collections; the Tags box at the top (5 Dec) | Under the title, Tags then Collections (tags first here, asked), each folded by its heading; tags as tiles by first name with "Find a tag…", collections as cards that open out under their row. Tags box: marks hold still on a press, 18 then "more…", 8 lines then "show more", no inner scrolling. The Collections box over the title taken out (asked). Not seen on the iPhone | `home-tags-collections/`, REVIEW 264 | `cmsg_01JbvCH188BCmrBb8iggyJTTDgZaMV7CpkHSJvCHG6VZie` |
| Home's boxes over the title side by side (7 Dec) | "Where you were" at the left and "Recent annotations" at the right, tops level, the Tags box across both under them; one column in a pane of 560 px or less. A grid now (columns could put both in the first column). Not seen in Safari or on the iPhone. | `REVIEW.md` 265 · [pictures](/mnt/project-files/home-boxes-side-by-side/) · `cmsg_01JbvCH188BCmrBb8iggyJTTJhaT11ho751B14JKvWPi9z` |
| Books gallery on the home page | Last on the short home: every book, and each tag and collection holding books, as cards in one grid, the last opened on this device first (REVIEW 233) | `home-books/` | `…EVVgNVBXAFD5FvfY2urBBJ` |
| Search modal | Fits the screen; player pinned at its foot; panels open in place; a refresh (⟳, before the gear) takes the hub's view again in place, says what was new, and says so in amber with the hub away (REVIEW 242) | `search-modal/`, `search-panels/`, `search-inbox/`, `search-tags-first/`, `search-refresh/`, REVIEW 149, 151, 219, 235 (tags under the inbox), 241 | `…2vu7zvLyQ2c5VxiHU4ag23`, `…F3PWxAjuKHR5rFLvGTfHkc`, `…3btgQ6UpZWtE1vnbjRYTUp`, `…HPt7HPgET7nz66e7bLYAxQ`, `…2kbsEafP`, `…J1grcunyagWQ2iJry1` |
| Look (⌘8) and themes | Sticky header; Your colour, ripples, high contrast, soft edges | `look-menu/`, `your-colour-theme/`, `yt-shelf-panel-themes/`, `soft-edges/`, `outline-panel/` | `…TY54csMkM9jYKHGvHqFu46`, `…C8ZsKzkC1KCh1SmT9GFCAj`, `…UJ1zgrhMPqPofdj4GFP47G` |
| Panes, tabs, focus | Deliberate focus; ⌥⇧ arrows; ring and greyed tab | `pane-focus/`, REVIEW 104 | `cmsg_01JbvCH188BCmrBb8iggyJTTRGTWpRB23nq5J7SETCu2w3`, `…UUFkdnXmPZzyizR7x4MM7C` |
| Held ends of bars | What is held over something that scrolls is never see-through: the tab bar's back, "to the right →", "← main" / "× close"; a phone's note box at the foot and its tab count. Glass on purpose: the computer's floating note box, `#bareBar` | `held-ends/`, REVIEW 258 | `cmsg_01JbvCH188BCmrBb8iggyJTTFKdWuxTUKTW8MkB8x1Hocj` |
| Keyboard shortcuts | One list, "?", quick-row twins, ⌘V/⌘I, Escape closes overlays, ⌘⇧I Inbox and ⌘⇧H Home, item menus walked by the arrows with their "+" glowing (REVIEW 234); ⌘⇧> and ⌘⇧< move the tab in front to the right pane or back to main (⌥\\ still toggles), ⌘9 or ⌥9 opens "On this device" (REVIEW 260; `move-tab-keys/`, thread `cmsg_01JbvCH188BCmrBb8iggyJTTF5yjEBZwy1gAkSBAd4k7SZ`) | `keyboard-shortcuts/`, `inbox-home-keys/`, `phone-header/`, REVIEW 172 | `…5i2KAatznvkRZ3SFFtX1cg`, `…2vu7zvLyQ2c5VxiHU4ag23`, `…EHLuKCSfphPtJH8GgeGp1y` |
| Docs ⋯ menu | "Open" first; one "Other tabs · N…" line | `open-first/` | `…Si6LrkZWcHJRHZC2fvMgoj`, `…65yKwhfeRptJY7KGZCTXNA` |
| Links | Press for here; `#linkFly` for a new tab or the side; outside links ask first | `external-links/`, `docs/threads/internal-links-new-tab-or-side.md`, REVIEW 152, 216 | `…DRF8EVw7ZoB66ac8SJXkMd`, `…CLcZwQBaxEt5Faq7xzq4WP` |
| Way back over the title | Follows the back trail | `way-back/`, REVIEW 148 | `…B9Vzc6B29Fij8uHYLLkKby` |
| Contents dial and outline | Every page has one; the outline closes and is sized | `outline-flyout/`, `outline-panel/`, REVIEW 138, 184 | `…QEXf8AXEmmgpPhA73BNf1H`, `…TyyhCT6ggG66em7y2JcvgA` |
| "+" and adding | One menu of the ways to add; dialogs with Tags | `search-modal/add-menu.png`, `scanning/` | `…H4m1EUtXrVgHvannZBuq9L`, `…XCX9FhV4BxtjrmxGRVdhVV`, `…WwgRGk1AhHZkmttQKSxcK8` |
| Scanned PDFs as read | A page left "as photographed" is drawn as the photo, sharpened, never in the PDF theme's colours (blocky dark patches before); cleaned pages keep the theme (REVIEW 239) | REVIEW 112, 130, 239 | `…4abVaNESBxb4uCczkgARKP` |
| Studio, Ideas, clips | Stays in the hub; capture hub-wide; Clips a page of lines | [review doc](https://claude.ai/artifact/R8wPFaHJmPpwiKorM5Fn6Z), `studio-review/`, `apps/studio-clips-*`, REVIEW 222 | `cmsg_01JbvCH188BCmrBb8iggyJTTP2ZHLdQdVjWzK5uHLeNFy2` |
| Apps (YouTube Shelf, Writings, Chordbook, Gauntlet) | Open on the right; picker swipes sideways only; latest first | `apps/`, `writings-app/`, `step-3/`, `gauntlet-themes/`, REVIEW 156, 160, 207 | `…8CNZUYVoRHYoAJb2Vk98xp`, `…MfZF6j7gW521YjtPbZ1HJt`, `…38cJhEAkr5wMhcMFtZAkkJ`, `…FCFTX37vbYJQMy6aQKeqgK`, `…GXfXjiunB43Nm6eaJdWpUw` |
| Writings and the job app's Notebook | One flow from roundup to application | `notebook-writings/jobapp-review.md`, `job-app-two-sides/`, `docs/threads/notebook-writings-ux.md` | `…WFSCJ7K41MN8v2jgt8revk`, `…54CtXfm9R1YyFLEqiSuctB` |
| Music player and queue | Sheet on a phone; queue menus; Play next; crossfade; one Music page with a sticky player (REVIEW 225); songs in two formats one item, the kept file swapped in "On this device", the artist off the front of names (REVIEW 232) | `audio-playback/`, `player-sheet/`, `player-queue/`, `thumbnails/`, `music-page/`, REVIEW 136 | `…J2BmanPVcjLTio8hwiGSxP` (PR #100), `…Pg5mZin4giVJniCjw4Z81z`, `…1NNDmFqhD95119RdV2huVi`, `…8AcpSCeJCxnvrdqVUcbUoU`, `…GAdEJBwrtAMe1PBHg8f4oS` |
| Video queue and picture in picture | Videos have their own queue, apart from the music's, looping by default; one video loops by itself; picture in picture on the one video element, carried across pages and back with no restart; leaving a playing video puts it there unless "Sound only" (REVIEW 243). Not seen on the iPhone or in WebKit | `video-queue/`, REVIEW 243 | `cmsg_01JbvCH188BCmrBb8iggyJTT13G7oFniGiK5BKHkdFFZvQ` |
| Timestamps on sound | T, a list per track, export | `audio-timestamps/`, REVIEW 139 | `…DFy1a8gpeg4uTjGaj6Ri2B` |
| Tags | Nested with a colon, suggested, locked, table or cards, latest first | `tag-lists/`, `tag-order/`, `tag-views/`, REVIEW 195, 200 | `…L1pxXnNe7B1hQ6f2YFyGtu`, `…HcjfpAv6hcCBsTaU3MJseA`, `…9i3a7CGVSt4GdwnmVKvgBy` |
| Collections | Groups of tags; a page as a grid or a list; remove from it; maker in Organize | `collection-page/`, `collection-followup/`, `collection-remove/`, `collection-maker/`, `books-view/`, REVIEW 135, 140, 197 | `…DkpuYsuAseNEGTmucPy6Fx`, `…3k1J9rXmhikXR7bhomM5RF`, `…EXofPWLMMZJ3BbJgygbF4G` |
| Organize, details, names | Whole-hub table; Finder-like selecting; rename by pattern; details from menus | `books-view/`, REVIEW 164, 166, 196 | `…19wqejqz1ewr8qdoPLovqD`, `…8iYXH6YzEYG2MVWZ8zfr5R` |
| Sheets | Folded into collections. Since 5 Dec: handpicked ("Add to a sheet…" in a highlight's, note's, voice memo's or clip's menu; "+ add…" on the page; "handpicked: only what I add"), voice memos play in their rows, reply and the note written in one box in the row (the note box at the foot put away meanwhile), a row's ⋯ links it and moves it, "arranged" with named groups (REVIEW 261). Not seen on the iPhone | `sheets/`, `sheets-handpicked/`, REVIEW 127, 162, 261 | `…9LBQteYQo7xy9cBZjdcitg`, `cmsg_01JbvCH188BCmrBb8iggyJTT2ZsGeE7X9JxC3GZAtCPeeD` |
| Folders are not a grouping | Only tags, collections and Kinds group. A folder uploaded under a tag is stored as one item and drawn as its files (table and cards), counted as files; one file can be taken out by itself. Gone from the default view: the file list's Folders and Unfiled, "Folders, as before…" on the home, folder names on inbox uploads, Untagged by folder, folders in "+ Add…" and the link picker, "group by folder", folder steps over a title. A pinned folder is a line to its tag. Settings: "show the storage folders" brings all of it back. Open: inner folders not ticked as tags at upload show nowhere. Not seen on the iPhone | `folders-not-grouping/` (before and after, a computer and a phone, server off), REVIEW 262 | `cmsg_01JbvCH188BCmrBb8iggyJTT1EECLraZLCVAA417nqgyuN` |
| Pinned and the inbox | Pinned section under the inbox; the inbox's page in upload order: "Latest", the last 8 uploads (each upload's files one line, named by their tag or folder; one file a card), then "Before that" by Today, Yesterday, Earlier this week, Earlier, every line open at two rows of cards with "show N more"; grouping by collection and tag tried and taken out; an album's or an artist's tracks one line where the latest came, REVIEW 244 (`inboxUploads`, `inboxPeriods`, REVIEW 236, `inbox-groups/`, thread `…LF4gJx6kbGEsKoS4GMPbFL`); after an upload (files or folders, held offline too) the main pane jumps to the inbox with what was added ringed and the line holding it opened (`showUploaded`, REVIEW 237) | `inbox-folders/`, `collection-followup/pinned-*`, REVIEW 142, 236, 237 | `…WGsmvh8LsaiDaAeZHmDg33`, `…Mo8JZsi3TbsAjipXMsriB2` |
| Word documents (.docx) | Listed and read as any document: the server makes HTML of it, drawn in the reader's own column like markdown (notes, highlights, find, outline, thumbnail, Kind Documents); kept on a device with its pictures; REVIEW 240. Not seen on the iPhone or with Word's own files | `word-docs/` | `cmsg_01JbvCH188BCmrBb8iggyJTTH2PiLPpdYszMNvfwAfsRV5` |
| Plain pages | With "pages in theme" off (the default), markdown, Word, text and books on plain white or Dim's dark grey whatever the theme; "night pages" beside it, or ◐ over a computer's full screen; follows the theme until chosen; front pages, galleries, PDFs, web pages keep the theme (REVIEW 241). Not seen on the iPhone | `plain-pages/` | `cmsg_01JbvCH188BCmrBb8iggyJTTMomJpKxJxmVbqfX4HQq1bL` |
| Margins on a document | A document drawn as text and a book's page: 48 px at each side at the least on a computer, 24 on a phone; "margins" in the Look right under the text size, 8 px a press, this device's own (7 Dec, REVIEW 266). Not seen on the iPhone. | `reader-margins/` | Add margin controls to the reader `cmsg_01JbvCH188BCmrBb8iggyJTTFwq8ctJQZ9v6hTjNKmfHk4` |
| Sides changed over (8 Dec) | "notes on the left" in the Look, beside soft edges: the notes a column at the left, the file list at the right; the right pane stays on the right. A phone: the list is the drawer at the right, the notes still the sheet at the foot (the drawer at the left on its side). Kept on the device, sent with the look (REVIEW 267, `test:flip`). Not seen on the iPhone or in WebKit | `sides-changed-over/`, REVIEW 267 | Add left/right orientation switch for panels `cmsg_01JbvCH188BCmrBb8iggyJTTBrSauYXpnodWMUsWjfUXJi` |
| Thumbnails and pictures | Own picture or its Kind's sign, never borrowed; a folder's picture can be chosen | `file-thumbnails/`, `thumbnails/`, `nested-cards/`, REVIEW 134 | `…RGv4Dp57kZETbaYRcPAyFV`, `…QPRFudTS2bmxCgc16RkxjF`, `…CAEFQGZibHbZa6f2UiHUY1`, `…Nuz9nhRQ98iYpsmJM3ahJo`, `…JTVvoXo76xg8cm7MzCv4mF` |
| Notes and highlights | Note card; copy; links between notes; across page breaks; PDF styling kept | `copy-note/`, `links-between-annotations/`, `page-break-highlight/`, REVIEW 126, 198 | `…1ppFbUmAdNQRSxTU8NpcRH`, `…8PYATbpdiX6RiGUUv83voR`, `…5QPJn1muJeW9gRWvcuTi7s`, `…QsnZVAYbqfNhpQ3ccLjBUX`, `…9aW9HButMUUHmZPqfmtSFN`, `…WiNdaaUyFur1xrmgi6cas4` |
| Delete, replace, versions | Asks once, lists everything, put back within 7 days | `delete-and-replace/`, `replace-versions/`, REVIEW 147, 190 | `…LkTYh9Hp92puTqo8ydkL9k`, `…5my8TCvx5cQDbBLPaUK5Tv`, `…Ux6BKhZijgvMDnqQLgYcDs` |
| Offline, keeping, auto-download | Read back before "saved"; front page kept; status flyout | `front-page-kept/`, `auto-download/`, `offline-hub/`, REVIEW 83, 121, 146 | `…KsXNcFeV72JyCJFBUDJmhG`, `…HtmwhjuCSN5ycSqdtcw9gH`, `…9FuSv26CtKNJpSQBi1qoaU`, `…FE54BRaE9yuwMpibd2UFEM` |
| Settings and nav buttons | Settings no longer cover the file list. Since 5 Dec (asked, REVIEW 259) their order is: On this device (Online/Offline in words, "check now", Last connected = when the hub last answered, the copies with "everything on this device…" the one filled button, the browser's room), Syncing and devices, Library, Text, Getting around, Look (one button: the themes live in Look). Every line is name, value, real buttons; none is a link in a sentence. Not seen on the iPhone | `settings-reorder/`, `settings-tidy/`, `gestalt-review/after-settings-*`, REVIEW 259 | `…6xmxSqqznSFMdDibSuD4p9`, `cmsg_01JbvCH188BCmrBb8iggyJTTHscB9DM7f9k2DwwjTbCvkS` |
| Art gallery in the hub (plan) | Drawn with the hub's own cards and lightbox, not an app in an app | [plan](https://claude.ai/artifact/QZkPzUd2er9nGDuRDE4ttN) | `…6gCRyrxs6EemaiyvHk4Scw` |

Thread ids above are shortened after the common prefix `cmsg_01JbvCH188BCmrBb8iggyJTT`. Put that prefix back in front to read one.

Threads with no UX content (offline evaluations of other apps, certificates, study guides, test cost, engine releases, homelab specs, Temple track, merges) are left out of this table on purpose.
