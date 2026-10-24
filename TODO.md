# Hub — to do

## The front page's boxes fold; a card's count on its own line (24 October 2026)

- [x] On the main front page, "Where you were", "Recent annotations" (was "Latest notes and highlights") and "Favourites (#fav)" each fold (`latestBox`): their name in the box's first line, how many are in it at its right, a ▸ that turns. #fav starts folded, the other two open; what is opened or folded is kept for this device (`state.latestOpen`). A little room between them. On a narrow page (a phone, a narrow pane), one under the other, they leave a 56 px strip at the right free, so the page can be scrolled past them with a thumb
- [x] A note's text in those lists (and in "Your last note", and in a reference's label) is its words alone, without the markdown that shapes it (`plainMd` under `clip`: headings' #, quotes' >, list markers, links' and pictures' brackets, bold, slanted, struck out, inline code, code fences, rules; `a_name` and `a*b` left as they are, tags too)
- [x] A folder's card: its name (up to two lines) and, on a line of its own under it, how much is in it, so the count no longer cuts the name short (it was at the right of the same line)
- [x] Browser check "front page" (#fav folded and the others open, with names and counts; a note's markdown as plain words; opened and folded, kept over a reload; a card's count under its name; on a phone, the strip at the right). Screenshots on a computer and a phone. The suite 36 of 36
- [ ] Not checked: Safari, Firefox, the iPhone

## What sets a list's look stays in sight (24 October 2026)

- [x] On a folder's page, the switch (gallery or list, and table), the cards' size and "group by folder" are one bar (`.listBar`) that stays at the top of the pane as the list scrolls under it; a table's headings stay just under that bar (`--barH`, the bar's height, kept by a ResizeObserver), until the table itself has scrolled past. The inbox's size slider, and the one put over a page's first cards (`ensureSlider`), stay at the top too
- [x] Browser check "folder as a table": in a short window, scrolled until the list has gone under the bar, the bar is at the pane's top and the table's headings just under it; in the gallery, the bar with the cards' size. Looked at in screenshots of both. The suite 35 of 35
- [ ] Not checked: Safari, Firefox, the iPhone (sticky headings in a table are in all of them)

## A folder's page as a table (24 October 2026)

- [x] Over what a folder's page lists, a switch: **gallery** (or **list**, where nothing is shown as a card) and **table**, kept for each folder (`state.tables`, by the page's browse key). As a table (`fileTable` in `app.js`), what the chosen tile shows (Everything, Documents, Pictures and video, Music) is one line each: the sign of its kind, beside it a small picture where there is one (a picture itself, a video's first frame, a PDF's first page, a book's cover; fetched as the line comes into sight, as the gallery's cards are: `thumbCell`; the column is left out where nothing listed has one), its name (the folder it is in under it, when they are in more than one), its kind (the extension: PDF, EPUB, PNG, MD…), its size, when it last changed, then **keep on this device** (the reader's own keep button, as on a gallery's card: a copy to open without the server, a green check once it is here, pressed again to remove it; a book's keeps the whole book, `bookKeep` over `tabKeepBtn`) and a **download** button, an arrow out of its box so the two are not alike (the file itself from `/raw/`, named as it was given; a book is its `.epub`; in the installed app, `openOut`'s share sheet; "not sent yet" for a file still waiting on this device). The headings sort it (Name, Kind, Size, Changed; pressed again, the other way; size and date start with the largest and latest), kept for every folder (`state.tableSort`). Pressing a line opens it, as in the list; a sound file plays. On a phone, kind and date are left out
- [x] Sizes and times are the server's (`GET /api/files?path=<folder>`, already there for "update"; asked once for the folder until the list of documents changes, the last eight folders kept: `sizesIn`). "—" where it cannot say: offline, another hub, a file waiting to be sent, a folder served where it is (the server lists only the workspace's own folders). **What is served, who may connect:** unchanged
- [x] Browser check "folder as a table" (the switch, a line per file with its sign, kind, a PDF's first page beside it and nothing beside an HTML page, a folder of pictures each with its picture, size from the server, date and button; sorted by size; the download is the file's own bytes and leaves the page; a line kept on this device and its copy removed again; kept for the folder on coming back; a line pressed opens the file; "gallery" goes back). Looked at on a computer and a phone (screenshots)
- [x] Find over a page drawn again (`REVIEW.md`, 63): a search typed while the page was being drawn again found nothing ("find in a page and a book" failing now and then in the whole suite); it now waits for the page. The check holds the page back while its file changes to show it (fails on the old code every time)
- [ ] Not done: sizes inside a folder served where it is; more columns (pages of a PDF or book, length of a sound or video). Not checked: Safari, Firefox, the iPhone (the download there goes through the browser's own)

## Markdown in a note: headings, code, the rest; export as Markdown (23 October 2026; `REVIEW.md`, 62; the engine's 0.7.0)

- [x] A note's text is drawn as markdown, by the documents' renderer and cleaned as a document is (`noteText`, `noteMarked` in `app.js`): **headings** (`#` to `######` and a space at a line's start, `#` the largest, `####` and smaller alike; a tag, `#fav`, is not one), **code** between ```` ``` ```` lines coloured by the language named (```` ```java ````, any `highlight.js` knows, in the theme's code colours: `colourCode`), `inline code`, **bold**, _slanted_, ~~struck out~~, lists numbered or not, task boxes (`[ ]`, `[x]`), quotes (`>`), rules (`---`), tables
- [x] What was set before stays: a line break where it was typed (`breaks`); a link to a document, a heading or a note goes through `openRef`, one on the web opens in a new tab; a picture, `![words](path)`, small, pressed into the gallery; one on the web a link, not fetched; the note box's keys (the engine's `markdownKeys`) as they were
- [x] Rules of a note's own: HTML typed in a note is shown as typed (`std::vector<int>` stays; nothing drawn); a line under `---` or `===` is not a heading (`---` alone is a rule); a list nested with the note box's Tab (two spaces a step) is nested under `1.` as under `-` (`noteLists` gives each item the indent markdown wants for its depth; code blocks left alone); a `#` alone stays a `#`
- [x] Checked: browser check "markdown in a note" (headings and their sizes, a link in one, tags; bold, slanted, struck out, inline code; HTML as typed; a line break; a numbered list with a list nested by two spaces and a task box; a quote; a rule; ```` ```java ```` in the code typeface and coloured; a web address in a new tab without the full stop after it; a link to another note bringing it up); the suite 34 of 34 (again with 0.7.0 from its tag; anchors as before). Looked at in a screenshot
- [x] **Export as Markdown** (the notes panel's "export…", "as Markdown (.md)"; `exportNotes(mine, 'md')`): the title, "Annotated by", the date and the count; the colours in use; then, oldest first, each passage a numbered heading (`## 3 · 4.1 Injective`) with its words quoted under it, its colour's name, and its note and replies as they were written, their markdown kept (code included). A note's own headings go in two levels under the passage's; a link to another note exported here points at its number (`[label (→ 3)](#3)`); other links and pictures keep their workspace paths. Checked in "markdown in a note" (the file's name, byline, a quoted passage, code, the headings moved down, a link to a note numbered)
- [x] **The exports' notes and replies** (image, web page, PDF): what was written is in the body's weight, no longer bold; every reply under a note, a reply to a reply as well (they were left out), goes in at one step (22 px), with its ↳, however deep; in Markdown each is a ↳ paragraph. Checked in "markdown in a note" (the web page's weights and indents; the Markdown's replies)
- [x] **The engine's 0.7.0** (`package.json`: `^0.7.0`; the lockfile at its package commit `6da73e3`, released by merging the engine's pull request 7): in a block of code in the note box, Enter keeps the line's indent and Tab indents (Shift+Tab out) instead of moving the focus out of the box; the list rules are off there. Outside code the keys are as they were
- [ ] Not done: the image, HTML and PDF exports still write a note's text as typed (not drawn as markdown); the note box itself shows the markdown as written (no preview). Not checked: Safari, Firefox, the iPhone

## Nothing written in the note box is lost without asking (23 October 2026)

- [x] What is written is thrown away only when asked: Escape or × while editing a note, "edit" on another note (from the notes or the flyout) over what is in the box, and "+ new annotation" over a note being edited or answered all go through `confirmDiscard`. It asks only when something would be lost (`unsaved`: a note being edited whose text was changed, or anything written in a new note or a reply); an unchanged edit is left at once. The question is in the line above the box, "Discard what you wrote?", with **discard** and **keep writing**; Escape again discards, typing on keeps; on a phone the notes drawer is put away so it is in sight. Escape while answering a note still only stops answering: what is written stays, a note of its own
- [x] Leaving the page (closing, reloading) with something written: the browser asks (`beforeunload`; iOS Safari does not ask, and nothing is kept for it there)
- [x] Browser check "nothing written is lost" (an unchanged edit left at once; a changed one asked, kept, then let go with Escape twice; a draft asked about before another note is edited; the browser asking on leaving). "annotations on a phone" now presses × on the unchanged note rather than emptying the box first (which is a change, and asks). The suite 33 of 33
- [ ] Not done: keeping a draft across a reload (on an iPhone, where the browser does not ask, a reload or a closed tab still loses it); not checked on an iPhone itself

## Workspaces set aside in the reader (23 October 2026)

- [x] More than one workspace on a hub is set aside in the reader, at the user's word (not used now; may suit OSL better): the workspace menu and an upload's "Open as its own workspace" are not offered (`WORKSPACES = false` in `app.js`; `true` brings both back). Everything else of it stands: the server's workspaces (`--workspaces`, `/api/workspaces`, `/api/workspace`) and their contract tests, the second workspace a hub may already have on disk (nothing is deleted), a page told that another was opened elsewhere, and what waits to be sent kept for its own workspace
- [x] The browser check "workspaces" (which failed now and then, `REVIEW.md` 55) is out of the default run and runs by name (`node test/browser.mjs workspaces`, passes), opening the other workspace through the server as another device would; "starts" checks that no menu is offered with two workspaces on the hub. Suite 32 of 32, twice
- [ ] To bring them back: `WORKSPACES = true`, and take "workspaces" out of `SET_ASIDE` in `test/browser.mjs`

## The settings' panels in front of the search on a phone (23 October 2026; `REVIEW.md`, 61)

- [x] With search to get around, on a phone, "devices…" (pairing) and every other panel the settings open were behind the search (the gate at z-index 20, the phone's search at 30): they worked, out of sight, and showed when the search was put away. The gate is now in front of everything that is the reader's (35). Browser check "search to get around": each of the seven in front on a phone (fails on the old style). [ ] Not checked on an iPhone itself

## Writing notes: markdown keys, pictures, the gallery; the notes under their words (23 October 2026; the engine's 0.6.0)

- [x] **Markdown as it is written in the note box** (the engine's `marginalia-engine/markdown`, `markdownKeys(input)`, after the reader's own keys): words selected and `[` make a link with the caret in its address (an address selected goes the other way), `(` and `"` wrap them; `[` and `(` come in pairs; a list (`-`, `*`, `1.`) goes on with Enter and is left by Enter on an empty item; Tab and Shift+Tab take items in and out. Ctrl/Cmd+Enter stays the reader's (saving); each change is one step for undo
- [x] **Pictures in notes**: `![words](path)`, the path a file of the workspace's (`NOTE_PICTURE`). A picture or video pasted into the note box (a file, a screenshot, a photo; or copied HTML with the picture in it as data) or dropped on it is added to the inbox as "add files" does (kept on this device until sent: `addFiles` now returns the paths) and written in at the caret (`notePictures`). Shown small under the box while it is written (`#notePics`) and in the note (`notePicture`). One on the web (https:) is a link: the reader's pages take pictures from the hub alone (`img-src 'self' data: blob:`), unchanged. A picture copied from a web page with only its address is left to the browser
- [x] **The gallery** (`openGallery`, `docGallery`): a picture pressed in a note or under the box opens every picture and video of the document in front and of its notes (then the box's), at that one: ‹ ›, the arrow keys, the swipe that follows the finger (`swipeSteps`, as in the viewer), Escape or ×, "open" to show the file in the reader. It covers the pages only: the note box stays over it, the same box in the same state, and keys typed there are its own; on a computer the notes stay beside it; on a phone the notes drawer is put away for it
- [x] **The notes panel**: the words a note is on (or its moment) stand out to the left, in italics, a touch larger (16 px to the note's 15), with their colour bar; what is written, its line of buttons and its replies go in under them (`.onWords`, 22 px). A note on nothing in particular stays at the left
- [x] Checked: browser check "note box markdown and pictures" (a list typed, a link and quotes made, a picture pasted as a file and one as copied HTML, the note's pictures, the gallery stepped and closed, the note box and the notes usable beside it, the panel's sizes and indent); the suite 33 of 33 with the engine 0.6.0 built from its branch and installed without saving; anchors 130. Looked at on a computer and a phone (screenshots)
- [x] The engine at its v0.6.0 tag (`package.json`: `^0.6.0`; the lockfile at its package commit `fb9d2eb`, released by merging the engine's pull request 6). With it installed from the tag: anchors 130, `make test` (275 requests as recorded), the browser suite (one run each failed "full storage" and "pdf pages" once: the page box, gone a tick after Enter, now goes at once; "full storage" passed three times alone and in the runs after). On the hub's computer: `git pull`, then `npm start` installs it
- [ ] Not checked: Safari and the iPhone itself (pasting a photo there), Firefox, Windows, macOS. Not done: a picture's own size or caption in a note, pictures in the exported notes (`exportNotes` writes the text as it is)

## "Storage on this device is full" in the search, not over the page (23 October 2026)

- [x] With "search to get around", the line saying something needs attention (`#netBrief`: storage on this device full, changes refused, a stuck send) was laid over the top of the page (`#seekNotices`) and stayed there. It is now in the search, under its settings (where the list's panel has it without the search), hidden while the settings show (they say more); while the search is closed, its gear has a red dot (`.attn`) and its title says what. A newer reader, another workspace opened and "only what is on this device" still show over the page: each asks for a press
- [x] Browser check "full storage, in the search" (the store filled, a note written: the line in the search, nothing over the page, the dot); it fails on the old code. The suite 32 of 32. [ ] Not looked at on a phone itself

## A picture follows the finger in the lightbox (23 October 2026)

- [x] **Swiping between pictures moves with the finger** (`swipeSteps`): once a touch move is plainly sideways (10 px) the picture (or video) goes with it, held back to a third at the first or last in the folder; let go past a quarter of the width, or flicked (50 px at half a pixel a millisecond), it slides off that side and the next comes in from the other (`lbEnter`, in `showMedia`); a shorter, slower move springs back. Before, nothing moved until the finger lifted, and then the picture changed at once
- [x] **The move is the reader's**: a fitted, unpinched stage is `touch-action: pan-y` and a sideways `touchmove` is not passed on, so the browser cannot take it for its own back or forward. This is the likely cause of the browser check "lightbox" failing on every CI run since 22 October (on `main` too; Chromium 155 there, 141 here, where it passed): after one swipe the next found no lightbox, as if the page had gone back
- [x] Browser check "lightbox": also a picture following the finger mid-move, a short slow drag going back, a slow drag past a quarter stepping, and the moves claimed (it fails on the old code); the suite 31 of 31, and CI (Chromium 155) green again with it, on this branch and on `main` after the merge. [ ] Not tried on an iPhone or Android itself

## Find in markdown, HTML pages and books; a PDF's pages to go to (23 October 2026; the engine's 0.5.0)

- [x] **Find everywhere a page is drawn**: Ctrl/Cmd+F (also from inside an HTML page or a book's page: a key pressed in a frame is the frame's), "find" in a phone's top bar (`mFind`) and, with the bars away, in the corner (`bareFind`), over markdown, text and code files, HTML pages and books, as over a PDF. `openFind` picks: a PDF's own bar (`drawPdf`); a page of a book: the book's engine (`bookEngine`) over every chapter, a hit in another chapter turning to it; anything else drawn as a page: the engine's `find` over the page's own text (`textFinder` over `/html`'s `pageText`, in a worker of its own with no file open: `pageEngine`). The hits are painted by the Highlight API (`/html`'s `showFound`, imported as `paintFound`, the reader having a `showFound` of its own for the search); nothing in the page changes, so highlights, anchors and selections are as they were. The search starts from where the reader is (`near`: the block a third of the way down, or the book's chapter). One bar (`pageFind`): it closes when another document comes in front, stays open across a book's pages, and paints again when a page is drawn again (`refind`). The find modules are fetched four seconds after the start, so what is typed straight after Ctrl/Cmd+F reaches the box
- [x] **A PDF's contents and pages** (`v.pdfNav`, from `drawPdf`): the outline on the left shows a box to key a page into ("Page [12] of 300"), the PDF's own contents (its bookmarks, by PDF.js's `getOutline`; failing those, the sections the engine finds), and every page, named by the section that starts on it, the one being read marked as you scroll; the contents button over the page (a phone's, or a computer's with the sidebar tucked away) is a dial of every page, at the one being read. Pressing a section or a page goes there (and back returns, as for a heading)
- [x] **The page shown, pressed, takes a page to go to** (`pageBox`): "page 12 of 300" in the PDF's bar, on its tab on a phone, or in the corner with the bars away becomes a box; Enter goes, Escape or leaving puts it back
- [x] Checked in headless Chromium 141 with the engine 0.5.0 built from its branch and installed without saving: browser checks "find in a page and a book" (markdown, an HTML page from inside its frame, a word only in another chapter of a book, a phone's "find") and "pdf pages" (a 12-page PDF with two bookmarks: the outline, a section, the page box, the dial, a phone's tab); the suite 31 of 31; the anchors check (130); `make test` (275 requests as recorded). Looked at on a computer and a phone (screenshots)
- [x] **The engine at its v0.5.0 tag** (`package.json`: `^0.5.0`; the lockfile at its package commit `eaeb0a2`), released by merging the engine's pull request 5. With it installed from the tag: the anchors check (130), `make test` (275 requests as recorded), and the browser suite 31 of 31 three times running, after one run where "find in a page and a book" did not see "1 of 2" on the HTML page (it passed alone four times out of four; the step now takes either hit, the search may start from the second, and says what the bar showed if it fails again). On the hub's computer: `git pull`, then `npm start` installs it (the lockfile changed)
- [ ] Not checked: Safari and the iPhone itself, Firefox (the Highlight API: Safari 17.2, Firefox 140; where it is missing the hit is still scrolled to, unpainted), Windows, macOS
- [ ] A book whose page is drawn as the server sends it (no engine, or offline) is searched by the engine all the same when it can be had; without it, nothing. A page of a PDF that is a picture (no text, no OCR run) has nothing to find

## Find in a PDF (22 October 2026; the engine's find bar, 0.4.0)

- [x] **Find in a PDF**: "find" in the PDF's bar, Ctrl/Cmd+F over a PDF drawn here, and on a phone "find" in the top bar (`mFind`) or, with the bars away, in the corner (`bareFind`). It is the engine's find bar (`marginalia-engine/find`, loaded with the rest of the engine by `marginalia()`, with `find.css`, themed by the reader's colours through `--mg-find-*` in `index.html`) over the PDF's engine (`engineFinder`): every page searched, the count as it goes, the first hit from the page being read (`near`), and each hit brought into view and outlined (`showAt`, which a highlight pressed in the notes now uses too). Ctrl/Cmd+F stays the browser's anywhere else
- [x] Browser check "find in a pdf"; the suite passes 29 of 29 in headless Chromium 141; `make test-own` passes (275 requests as recorded); the anchors check, 130 of 130
- [x] **The engine at its v0.4.0 tag** (`package.json`: `^0.4.0`; the lockfile at its package commit `0eb915a`), checked as above with it installed from the tag. On the hub's computer: `git pull`, then `npm start` installs it (the lockfile changed); the server needs no rebuild, and the reader picks the new page up on the reload after "a newer version is ready"
- [ ] Not checked on an iPhone, nor on the textbook it was asked for (Epp, 1057 pages: expect a few seconds to the full count on a phone)
- [x] Find on books' pages and HTML pages: done 23 October 2026 (above)
- [ ] The search to get around (the find box, `/api/search`) is unchanged: the engine's plan for searching everything, in stages (`//`), with a library index, is its TODO's first item

## The engine on a phone: PDFs selectable again, and their theme (22 October 2026; `REVIEW.md`, 60)

- [x] **The service worker no longer stops the engine from starting on a slow link.** Since the engine moved out of the hub its files have a path for each version, so a phone fetched them all again, the 2.6 MB WebAssembly through `sw.js`, which cut any fetch off at 8 s and handed one answer to two requests at once (the PDF's engine, and the one that learns books' front matter behind the start). On an iPhone a PDF's words could then not be selected, and "theme" turned its pages black. Now only the check behind a copy already handed over has the 8 s limit, each request gets its own copy of the answer, and a file that cannot be kept is still given to the page
- [x] Browser check "the engine under the service worker" (the first that lets the service worker run): fails on the old `sw.js`, passes on the new; the suite passes 28 of 28 in headless Chromium 141. Reproduced and checked by hand under WebKit (WebKitGTK 2.52, MiniBrowser through WebDriver) behind a proxy letting 200 KB a second through: no engine on any load before; the engine on the first load (22 s at that speed) and every reload after, and "theme" giving the pages the theme's paper
- [x] The textbook it was reported on is a born-digital PDF (13.4 MB, 1057 pages, not locked): the engine reads it in pieces (0.2 MB to open) and page 223 has its 1812 characters of text, so it needs no OCR
- [ ] Not checked on an iPhone itself. To get it there: pull on the hub's computer (no restart: `sw.js` is a page file), then open the reader on the phone and reload once more when it offers the newer version. The first PDF opened after that fetches the engine once (slowly on a slow link) and keeps it
- [ ] No automated check for the 8 s cut-off: it needs a slow link. By hand: a TCP proxy in front of a scratch hub that sends 200,000 bytes a second, and the PDF opened through it in a browser that lets the service worker run
- [ ] When the engine does not start on a PDF, the reader still says so only in the console, and a dark theme still turns the pages inside out: with no engine the pages could be recoloured as a scan is (`pageJob` with `scan`, from `marginalia-engine/themes`, which needs no engine), keeping the theme's paper

## No banner for being offline; the saved line in the settings (22 October 2026)

- [x] The note box's line saying whether everything is saved ("saved", "3 to send", "all sent · offline since 7:30") is no longer in the note box's row, where it crowded the writing (most on a phone): it is in the settings, under Connection, on its first line ("● Connected to the server · saved"). Same element (`#saved`) and words, so the browser checks that read it pass as they were (27 of 27). A change refused or not saved still shows in the line over the file list
- [x] "Server not reachable" no longer shows in the line above the file list, which with search to get around hung over the top of the page, in the way: the reader is used without the server as much as with it. That line still shows a change refused or not saved, and a full storage
- [x] The dot in a phone's top bar (and in the settings) is yellow while the server is out of reach, not red; green while it answers. Checked with the server stopped and started under an open reader, both ways around, computer and phone: the line gone, the dot yellow at once and green again within the probe's few seconds; the browser suite passes
- [ ] On a computer wider than 760px no top bar has the dot (the ● beside the sidebar's title is the front page's keep mark, not the connection); the settings say it
- [ ] The dot is green until the first answer or its failure (up to 8 s for a phone whose hub is away), and stays green when the connection dies without a word (the server's computer asleep, a phone gone out of the house) until the next request; after a minute offline the server is looked for once a minute. A ping the page can hear (the server's 20 s ping is a comment, which a page never sees) would fix the second; asked not to touch the server for this

## Lightbox, the way up, and both ways of getting around (22 October 2026; `REVIEW.md`, 56–59)

- [x] **The lightbox's × closes it** (it went back one picture: the places back keeps were tested as paths): back past every picture stepped through, to the page they were opened from
- [x] **Swipe in the lightbox**: a swipe across a picture (or around a video) steps to the next or the one before; a trackpad's two-finger swipe sideways too, once per swipe (`swipeSteps`). Not from a phone's edges (the drawers), not while a picture is at its own size or pinched, not along a video's controls
- [x] **Up to the folder**, from anything open, in both ways around: an arrow beside back in the tab bar, and in a phone's lightbox (`upButton`, by `upFrom`): the folder's page, then the one above, to the front page. Over a document's title, the folders it is in, each a press away, as on a folder's page (`addCrumbs`, "quiet": drawn by the style sheet, so the document's text, and the anchors in it, are unchanged)
- [x] **An audit of both ways around**, on a computer and a phone; fixed what the search to get around had left behind: dropping files (the search takes them; a drag of files opens it); the bar to name a group (over the page while the search is closed, brought into sight when the player's queue begins one); a note's link to a folder (its page, with no list in sight); the lightbox's button for the list (the search, with none). And with the list: "/" and Cmd/Ctrl+K go to its find box; "//" then "document" brings out a phone's drawer
- [x] Browser checks "lightbox", "way up", "both ways around" (each fails on the old page); the suite passes 27 of 27 in headless Chromium 141 on Linux; `make test` and the anchors check pass
- [ ] Not checked: Safari, Firefox, the iPhone, a real trackpad and a real phone's swipe (driven here through Chromium's own touch and wheel input), Windows and macOS
- [ ] Two folders where one holds nothing but the other ("outer / inner" in the list) are two steps of up and of the path over a title, each with its own page; the outer's page shows the inner's contents. One step would match the list
- [ ] While files are dragged in with search to get around, only the search takes them; dropped anywhere else on the page, the browser opens the file itself (as with the list, off the sidebar)

## Links between annotations, across documents: the flow (plan, 22 October 2026)

**Intent.** A note can point at any other annotation, in this document or another, and the one pointed at knows it: links go both ways. Following one never loses where you were. And what a link points at can be read where you are, in the notes panel, without leaving the document.

**Decided with the user (22 October 2026):** following a link opens the other document in the same pane, with a way back (Ctrl/⌘-click, or a long press on a phone, opens it beside, in the other pane); backlinks are shown; links in the notes panel are collapsed by default and can be expanded in place; the note box is the engine's behaviour on the reader's own markup ("Capturing and editing annotations move to the engine", below, step 1).

**What there is now.** `//` in the note box offers "Link to annotation / highlight" or "Link to document / media" (`ref`, `refMenu`, `REF_NOTE_TARGETS`, `paintRefs`): link buttons appear on this document's notes, on notes found by the search, and on files, headings and media. Another document's annotation can be linked only by searching for its words and pressing the small button on what is found. A link is written `[label](path#note:id)`; pressing it opens the document at the note (`openRef`, `showNote`), with no way back, and the note linked to shows nothing of it. The engine's own app has a link picker (`app/src/reader/sheets.ts`, `linkPicker`: "This document / All documents / Web page", a search, a list) and "Linked from N notes" on an annotation (`backlinks`): the starting point for the engine's half.

**The flow**

1. **Make a link while writing.** `//`, or the link button on the note box, opens the picker over the note box; the note being written and what it is on stay where they are. A search box, focused; under it, annotations from every document: this document's first, then the documents opened most lately, each row the highlighted words in their colour, the first words of the note and the document's name. Typing filters on all three. A row pressed (or Enter) writes the link where the cursor was, as a chip, and closes the picker; writing goes on. Tabs for the other kinds: Documents (a document, a heading, a folder, media) and Web (an address and a label).
2. **Go and look first.** "Find it in a document…" in the picker: on a computer the document chosen (by the search) opens beside, in the other pane; on a phone it opens full screen under a bar, "Picking a link for your note · Cancel". There the flyout over any highlight offers "Link here" (and every note in the panel a "link here"); one pressed brings you back to the note with the link written in it, and Cancel brings you back without. The note being written, what it is on (words, a highlight, a reply, an edit) and the place you were are held for the whole trip, in a state of its own: today `chrome()` lets go of what the note box is on when the document changes, which picking must not do.
3. **Link a note already written.** "link" beside "edit" and "reply" on a note opens the same picker; the link is added at the end of that note (as an edit, so stamped and sent like one).
4. **Links in the notes panel, collapsed by default.** A link in a note shows as its label, cut short, with ▸. Pressed, it opens in place, under the note: the annotation linked to, to read, not to edit: its highlighted words in their colour, its note in full, its document's name and heading, and how many replies it has. The document and the rest of the panel stay as they are. In it, "Go to it in *document* →" follows the link (5), and its own links can be opened in turn, inside it; ▾ closes it. Several can be open at once; they close when the panel is drawn for another document.
5. **Follow a link.** The same pane: the other document opens scrolled to the highlight, which flashes, with its notes open in the panel and the one linked to marked. "← back to *document*", at the top of the page and of the panel, returns to the place and the note you came from; it is a list (back several steps), dropped when the reader is reloaded. Ctrl/⌘-click or a long press opens it beside instead, with nothing to go back from.
6. **Backlinks.** Under a note that others link to: "↩ linked from 2 notes", collapsed. Opened, each note linking to it, in the same form as 4 (words, note, document), each one to go to. Over a highlight, the flyout's list says the same in one line ("↩ 2 links").
7. **Links that last.** A new link names the annotation by its id, `[label](ann:<id>)`, not by where it is, so moving or renaming its document breaks nothing: the id is looked up among all the notes. Links already written as `path#note:id` stay as they are (notes are never rewritten) and are read by their id the same way. A link to a note that was removed says so ("the note linked to was removed"); it does not vanish. A link to a bare highlight works as one to a note.

**The link format, in the engine's grammar.** The grammar (`crates/core/src/links.rs` in the engine, mirrored by its `markup.ts`, both checked against `markup-vectors.json`) knows `[label](ann:<id>)` and web links only; this reader writes `[label](path#note:id)` for annotations, and `[label](path)`, `path#heading`, `folder/` for documents, headings and folders. First, in the engine: workspace paths as a target of their own in the grammar (Rust and TypeScript, with vectors), `path#note:<id>` read as a link to that annotation, then new annotation links written as `ann:<id>`.

**Where each part lives.** The engine: the picker (drawn by itself over the note box, themed by `--mg-picker-*`, the rows supplied by the app: `links({ kind, query })`), the flyout's "Link here", the grammar, rendering a note's text with its links collapsed and opening them in place (`marginalia-engine/notes`, from its app's `src/notes/render.ts`: `renderNote(text, { resolve, go })`, the app saying what a link resolves to and what going to it does), and `backlinks(notes)`. The reader: what links resolve to (all the notes, every document's name and heading), going to a document, the way back, the backlink lines in its panel, and holding the note being written while picking (2).

**In order** (each with its browser checks, and its docs, in the same commit):

- [ ] a. The grammar: workspace paths, `path#note:<id>` read as an annotation link (the engine; a minor version)
- [ ] b. The note box as the engine's behaviour on the reader's markup, with the picker (1): "Capturing and editing annotations move to the engine", below, step 1
- [ ] c. Following a link in the same pane, with the way back (5); links collapsed in the panel and opened in place (4); backlinks (6). Checks: a link to another document's annotation opened in place shows its words and note while this document stays; "go to it" opens the other document at the highlight; back returns to the place and the note; a backlink is listed on the note linked to; a link written before as `path#note:id` still resolves, and still does after its document is renamed; a link to a removed note says so
- [ ] d. "link" on a note already written (3)
- [ ] e. Going to look in another document and coming back (2), on a computer and on a phone: the largest step, last. Checks: the note being written, and what it is on, are there on coming back, with the link in it; Cancel leaves it as it was

## One more note on a highlight; the search's settings a view of their own (22 October 2026)

- [x] **"+ new annotation" in the flyout** wrote into the note being edited: with a note on a highlight opened from the flyout to be edited, pressing the highlight again and then "+ new annotation" left that note in the box, so what was typed changed it. It now starts a new note on that highlight (`newAnnotation`): the box is emptied of a note being edited or answered (a draft of a new note stays), and the highlight is the one the note goes on. A further note on a PDF's or a book's highlight now keeps the engine's anchor too (`mg`), as it kept the reader's
- [x] **Notes on one highlight together in the notes panel**: notes on the same words at the same place (the same anchor, or the engine's on a PDF; the same words where there is none; the same moment of a recording: `passageKey`) are one passage, its words shown once and each note under them at the same level (`.samePassage`), oldest first, each with its own day and time; replies stay under the note they answer, and the passage stands where its first note began. Before, a second note was a card of its own at the top, its words repeated
- [x] **The search's settings are a view of their own**: its gear puts what is found away and shows the settings; pressing into the search box or typing in it switches back, and Escape there goes back to the search before it closes it (`backToSearch`, `#seek.settingsOn`). Before, the settings sat above what was found, and a search typed meanwhile went on out of sight under them
- [x] A page drawn again while words are selected in it (its file changed) no longer throws in the old frame's flyout timer (`offerFlyout`: no selection there). The browser check "a page on an iPhone" failed on `main` for that reason, by order: "pages in theme" writes `styled.html` back as it ends, and the reader's reload of it landed in the next check; that check now waits for the reload
- [x] Checked: the browser suite, 24 of 24 (new: "one more note on a highlight"; "search to get around" also checks the gear, Escape and typing; "annotations on a phone" presses the "edit" of the note it means, now that a highlight's notes are listed together, oldest first); `test/anchors.mjs` 130. Not checked on an iPhone
- [ ] The flyout's list of what is written on a passage (the engine's `threadOn`) goes by the same words anywhere in the document; the notes panel by the same words at the same place. Make the two agree (in the engine: `threadOn` taking the anchor into account) when the note box moves there

## Capturing and editing annotations move to the engine: intent and plan (22 October 2026)

**Intent.** Everything to do with *capturing and editing* highlights and annotations is the document engine's (`klyle-11/annotation-engine`, the npm package `marginalia-engine`); *keeping* them and *showing* them (the notes panel, storage, the server, the outbox) is the reader's. The engine's pieces report what the person did and hold nothing; the reader says what each report does and keeps the records. The reader's look reaches them through CSS variables, never a fork of a piece. Why: one implementation for this hub and for OSL, which takes the engine up once nothing of it is left here (CLAUDE.md); a fix (an iPhone's selection, a phone's menu over the flyout) made once, in the engine, reaches both; and the engine's tests (Chromium, the release job) guard each piece where it lives. The same line is written in the engine's `CLAUDE.md` ("What is the engine's, and what is an app's").

**Already the engine's:** the text anchors and their C++ header (`/anchor`, `marginalia-anchor.hpp`), highlights on every HTML page and the page in the reader's theme (`/html`), the selection and highlights on PDF and book pages (`SelectionEngine`, `OverlayLayer`), reading a file by range requests (`engine.open({ url })`), and the flyout over a selection or a highlight (`/flyout`, 0.3.0; beside the words on a phone in a short form, 0.3.1: sections below).

**Left in the reader on that line, in the order to move them.** Each one, the same way:

- In the engine: `app/src/annotate/<piece>.ts` (and `<piece>.css` if it draws anything, themed by `--mg-<piece>-*`), derived into the package by `packages/npm/build.mjs`, an entry point `marginalia-engine/<piece>` (served from `manifest.json`), a Chromium test `app/scripts/<piece>-test.mjs` run by the release job, a line in `smoke.mjs`, the docs (`API.md`, `INTEGRATION*.md`, the package README, `TODO.md`), then a minor version, released by merging the version bump into `main`.
- Here: `hub/package.json` to the new `^x.y.0`, `npm install` (the lockfile on the new tag), the reader's code replaced by the piece and an `actions` object that maps each report to what it does now, the reader's own copy deleted (and `test/anchors.mjs` made to check it is gone), the browser suite, and a dated section in this file.

1. [ ] **The note box** (`#composer`, `#input`, `#ctxRow`; `app.js` "selection → what the note is about" from `takeSelection` and `renderContext`, then `paintIdle`, `editNote`, `replyToNote`, `#composer.onsubmit`, the Enter / Ctrl+Enter keys). To become `marginalia-engine/composer`. *Decided (22 October 2026): the engine attaches the box's behaviour to the app's own markup and draws none of it.* The app writes the box (its HTML and CSS: where it sits, its grip, its line saying what the note is on, its buttons) and hands the elements to the engine: `new Composer({ input, context?, save?, link?, on: { save, cancel } })`. The input is a `contenteditable` the app provides, so links can be chips, as in the engine's own app (`app/src/reader/composer.ts`, whose behaviour is kept and whose look goes); the app styles each state from attributes the engine sets (`data-mode="new|reply|edit"`, `data-on="words|highlight|moment|note"`, `.mg-idle`, `.mg-busy`). *What the engine does:* says what the note is on (words selected, a highlight, a moment of a recording, the note it answers, the note being edited: `attach(target)`, `reply(id)`, `edit(id, text)`); its modes; Enter a new line and Ctrl+Enter (⌘+Enter) or the app's save button to save; a note only on something ("Select the words first"); idle and in use, never changing under a press; staying above a phone's keyboard (`--kb`); the `//` link picker (step 2). It reports `save({ text, mode, target })` and keeps nothing. A plain default look ships for a new app (`composer.css`); this hub keeps its own. *What stays:* `createNote`, `noteOp` and the outbox (saving, stamps), `loadNotes`, the notes panel, `#fav` Its markdown keys are the engine's already (`/markdown`, 0.6.0); what it must keep from here as well: nothing written is thrown away without asking (`confirmDiscard`, `unsaved`, 23 October 2026).
2. [ ] **Links in a note, between annotations in any document, both ways**: the whole flow is the section above ("Links between annotations, across documents"). In short: a picker over the note box for annotations in every document (and documents, and web pages), going to look in another document and coming back to the note, a link on an existing note, links in the notes panel collapsed and expandable in place, following a link with a way back, and backlinks. The picker, the flyout's "Link here", the grammar and a link's expanding are the engine's; resolving, going to a document, the way back and the panel's lists are the reader's
3. [ ] **What a note is on** (the pending selection: `pendingQuote`, `pendingAt`, `pendingMg`, `pendingTime`, `pendingSpot`, `dropPendingMg`, and the fields `createNote` makes from them). To become one value the engine gives for any surface (an HTML page or a frame, a PDF or book page through `SelectionEngine`, a recording's timeline): `{ kind: 'words' | 'highlight' | 'moment', quote, anchor?, mg?, media? }`, from `selectionTarget(...)` in `/html` and its counterparts. The reader stores it as the note's fields as it does now (`anchor`, `mg`, `media`: CLAUDE.md, "Notes"); their shapes do not change.
4. [ ] **The highlight being worked on** (`selectHighlight`, `markActive`: the ring round the active mark, drawn inline in a frame, where the reader's styles do not reach). To `/html`: `setActive(root, id)`, a class plus the same inline fallback for frames, coloured by `--mg-active`.
5. [ ] **Moments of a recording** (`hub/js/marks.js`: the timeline, its pins, dragging a stretch). An open question, not a step yet: the engine reads documents, and a recording is not one. If capturing on any medium is the engine's, it moves as `marginalia-engine/timeline`; decide before 1 is finished, since the composer's "on a moment" depends on it.

**Stays the reader's:** the notes panel and how notes are listed and threaded on screen (`renderNotes`), what a link resolves to (all the notes, every document's name), going to a document and the way back, the kinds of highlight and their editor (`renderTypes`: they are the workspace's, in `hub.json`), storage, the outbox and its stamps, the server and everything it keeps, `#fav`, search.

**When every step is done:** nothing on the capturing and editing line is the reader's, `test/anchors.mjs` checks each is gone, and OSL can take up the engine with the composer and flyout it needs (the engine's `TODO.md`, "Then OSL").

## Settings at the top of the search (22 October 2026)

- [x] With "search to get around", settings are a gear on the search's first line, between its box and the × (the reader's own gear), not a button in the row at its foot, which on a phone was below everything found. They open first under the box, in sight without scrolling; the gear shows they are open (`aria-expanded`, the accent colour). The gear over the page while the bars are away (`bareGear`) opens them in the same place
- [x] Checked: the browser check "search to get around" now presses the gear to get back to the list, and on a phone checks that the gear is on the first line, that the settings open at the top in sight, and that the foot has no settings button; looked at on a phone (390 px) and a computer (1280 px)
- [ ] Not checked: Safari and the iPhone itself, Firefox, Windows, macOS

## A selection kept through a redraw (22 October 2026; `REVIEW.md`, 55)

- [x] Words selected in the first seconds after the start were let go (and their flyout hidden) when the reader finished looking through the workspace's books (`learnBookFronts`), as by a lock changed on another device or a tab of the other pane closed: `chrome()` let go of what the note box was on at every call. It now does so only when the pane or its document changes. Since today a note must go on something, a note written on the lost words was refused, which is how CI's "workspaces" check met it (one cause of it; not proved the only one)
- [x] Browser check "a selection outlasts a redraw" (fails on the old code 5 of 5, passes with the fix). The suite now says the line a check stopped at and what it waited for, and keeps each failure's whole message in `failures.txt` in its scratch copy (CI keeps that copy when a run fails)
- [x] "panels close": its click on the left edge to bring the sidebar back now and then landed on the sidebar, which peeks out over the edge as the pointer reaches it; the check now hovers the edge and presses the sidebar's "Keep the sidebar open"
- [ ] The edge's "click to keep open" almost never reaches the edge with a mouse (the sidebar covers it first): for the user to decide (`REVIEW.md`, 55)
- [ ] Still failing now and then, older than this: "a page on an iPhone" (3 of 6 runs here), "moments" (2 of 18), "workspaces" (once in 13 with the fix, on a 15 s wait); the next failure's `failures.txt` should say why
- [ ] Not checked: Safari, Firefox, the iPhone, Windows, macOS

## The panels' × on a computer (22 October 2026; `REVIEW.md`, 54)

- [x] The × on the sidebar and on the notes showed on a computer and did nothing: the phone drawers' own close, whose hiding (`.dClose`) lost to `.ic`'s `display`. On a computer now the sidebar's × tucks the sidebar away, and the notes have their own × in the corner of their first line (`notesX`, in `renderNotes`), which closes the notes alone, also with a document open on the right; the phone drawer's is hidden there by its id
- [x] A paragraph's note count, pressed on a phone on its side with the notes drawer out, closed it (`drawer('right')` toggles); it now leaves it out
- [x] Browser check "panels close": a computer (the notes' ×, the sidebar's ×, a document on the right), a phone (each drawer by its × and by the shade), a phone on its side (the count). Fails on the old code; the suite passes 22 of 22 (headless Chromium 141, Linux)
- [ ] Not checked: Safari, Firefox, Windows, macOS, and the iPhone itself
- Clicking away still closes only a phone's drawers (by the shade over the page): on a computer the panels are beside the page, and a click in it is how words are selected

## Writing a note: Enter, a note on nothing, and the flyout on a phone (22 October 2026)

- [x] **Enter is a new line** in the note box, on a phone and a computer; **Ctrl+Enter (⌘+Enter on a Mac) or "Save note"** saves (the button shows once the box is in use). The placeholder says so
- [x] **A note goes on something**: words selected (made a highlight in the colour in use: the last one chosen, else the first kind), a highlight, a moment of a recording, or the note it answers. With none of those, it is not saved: it stays in the box and the line above says "Select the words first" (or "Mark a moment first"). Before, it was saved as a note on the section being read, with no words and no colour: what happened when the selection had been lost by the time it was written (a press on the flyout that did not take, iOS's own menu clearing it). `createNote` now always gives a colour
- [x] **The flyout beside the words on a phone** (the engine's 0.3.1: `side`, its short form with one swatch that opens the others, always on the screen): the reader gives it the selected part of the last line (`endRect`; for a PDF the last line's box) on a touch screen, the words' whole box elsewhere. A desktop keeps it above and below. The colour shown is the one in use (`hlType`, kept across reloads), or the highlight's own over a highlight
- [x] Checked: the browser suite (the notes check now also: Enter makes a new line; a note with nothing selected is not saved and stays in the box; on words selected it is a highlight in the colour in use. Notes are now written on selected words in outbox, full storage and workspaces, with Ctrl+Enter). With the released 0.3.1 (lockfile on `v0.3.1`, `9a54d2e`): the browser suite 21 of 21 (outbox, full storage and workspaces each select words in a paragraph of their own: a highlight the check before made is redrawn meanwhile, and took a selection made on the same words in one full run), `test/anchors.mjs` 130, `make test`; and the reader on a 390 px touch screen, words selected mid-line and at the line's end: the flyout beside them, right then left, never over them, one swatch and "note", in the reader's colours. [ ] On an iPhone itself: the flyout clear of Copy and Look Up; Enter on its keyboard
- Terminal questions written into `notes.json` by Claude (CLAUDE.md, "Questions asked in the terminal") have no words and stay as they are: the rule is the reader's, for what is written in it


## The flyout is the engine's too (22 October 2026)

- [x] The panel over a selection or a highlight (swatches, "note", what is written on the passage, remove or delete) is the engine's `marginalia-engine/flyout` since its 0.3.0 (made there from this reader's `showFlyout`). The reader keeps only what each button does (`actions`: `pickType`, `highlightSelection` then the note box, `editNote`, the delete) and its look: `#flyout` sets the engine's `--mg-flyout-*` variables from the reader's theme (`index.html`); the engine's `flyout.css` has the rest, and its larger sizes for a finger come from `(pointer: coarse)` where the reader used its phone layout. `showFlyout`/`hideFlyout` stay as the reader's names for it; `annotationsOf` and `firstWords` are gone (the engine's `threadOn` picks what is written on a passage). `hub/package.json` asks for `^0.3.0`; `sw.js` keeps `flyout.js` and `flyout.css` with the page (it cannot start without them); the swatches' class is `mg-fl-sw`, left out of the reader's pressed and hover button styles like `.sw`
- [x] Checked: the browser suite, 21 of 21 (its flyout steps on the engine's class names; `moments` now waits for the note to reach the file, not only the page: it failed once when the machine was loaded); `test/anchors.mjs` (130, now also: no flyout of the reader's own); `make test` (engine files 53: the flyout's two files served from the manifest, nothing else); screenshots of the flyout over a highlight with a note and a reply, before and after, on a desktop and a phone: the same to the pixel's eye, same size and contents
- [ ] Next on the same line, in the engine: the note box (writing, editing, replying to a note on a highlight; the engine's `TODO.md`, ninth pass)


## No engine code left here: the server's C++ anchors come from the engine too (22 October 2026)

- [x] `server-cpp/src/anchor.hpp` (the text anchors in C++, for `/api/blocks`, books and link files) moved to the engine's repository, which ships it as `dist/marginalia-anchor.hpp` from 0.2.1 and checks it against its own cases. The server includes it from the installed package: `Makefile`, `ENGINE ?= ../hub/node_modules/marginalia-engine/dist`, on the include path; without it `make` stops and says to run `npm install` in `hub/`. So the server's build needs the engine installed first, as the page always did: `start.mjs` now installs before every build (`npm start`, `build`, `test`, `test-own`, `cert`), and CI did already. `hub/package.json` asks for `^0.2.1`
- [x] Checked with 0.2.1 built locally: `make test` (units: the installed header against the installed cases, 129; 275 requests; links; served), and a build with 0.2.0 installed stops with the message. Then with the release itself: see the next line
- [x] Lockfile on the `v0.2.1` tag (package commit `38c0a3f`, made by the engine's release workflow from the merge `756e9d4`); with it, from a clean build: `make test` (units 129 + 51, 275 requests, links, served) and `test/anchors.mjs` (127). CI on the pull request
- Not checked: Windows and macOS builds (the include path is the only change for them: standard `-I`, no system-specific code)


## The document engine installed from its repository; the hub keeps no copy of it (21 October 2026)

Every step of "The document engine" (below) is done: the engine's release 0.2.0 is made in its repository (`klyle-11/annotation-engine`: the tag `v0.2.0`, a commit holding the built package), the hub installs it from there, serves it under its version, and uses it for everything it had its own copies of. Left: CI's secret.

- [x] **The engine's branch merged first** (its pull request 1): merging the version bump into its `main` made the tag `v0.2.0` through its `.github/workflows/release.yml`, on that workflow's first run (4 minutes: build, smoke test, package commit `a7d825c` whose parent is the merge `8571cea`)
- [x] **Then the lockfile:** `npm install` from the tag on GitHub; `hub/package-lock.json` pins `git+ssh://git@github.com/klyle-11/annotation-engine.git#a7d825c…`. A clean `npm ci` from it installs 0.2.0; `npm run engine` says up to date. With that package (the one CI built, not a local build): `test/anchors.mjs` (127), `make test` (units, 275 requests, links, served) and the browser suite
- [ ] **CI's secret:** `ENGINE_READ_TOKEN` in this repository's Actions secrets, a fine-grained token with *Contents: read* on `klyle-11/annotation-engine` alone (`.github/workflows/ci.yml` says so when it is missing)
- [x] `hub/package.json`: `"marginalia-engine": "github:klyle-11/annotation-engine#semver:^0.2.0"`; `start.mjs` runs `npm install` again whenever `package.json` or `package-lock.json` is not what it last installed (remembered in `node_modules/.hub-installed`), and says what to check when the private repository cannot be read. npm reached the repository from here through git and found no release tag yet (as expected before the merge). Each machine needs read access: on a computer where git already signs in to GitHub, nothing more; on the Raspberry Pi, a read-only token given to git once (the engine's `docs/INTEGRATION.md`, "Access")
- [x] Served by version (`REVIEW.md`, same date): `/vendor/marginalia/manifest.json`, then `/vendor/marginalia/<version>/<file>` for the files the manifest lists, OCR left out (`server-cpp/src/engine.hpp`; `ENGINE_FILES` is gone from `hub.cpp`). `sw.js` keeps the manifest and the files by path, keeps `anchor.js` and `html.js` with the page itself (the reader cannot start without them), and on a newer version lets go of all but it and the one before; the list `ENGINE` and `/js/engine-worker.js` are gone from it, and a reader updated from before drops what it kept under the old paths. `contract.sh` reads the version from the manifest, so `expected.txt` does not change with the version; `memory.sh` likewise
- [x] `engine.open({ url })` (the package's own worker) in place of `hub/js/engine-worker.js`, which is deleted, with its policy line in `hub.cpp`; `marginalia-engine/html` in place of the reader's anchors and marks: `pointAnchor` (a selection's anchor), `locate` (placing a note, from the heading it was made under when nothing better decides), `highlight` and `clear` (drawing), with a book's highlights placed by the engine's own anchor first through `Mark.place`; `themeCss` for "pages in theme". `app.js` loads them at the start from the version the manifest names. Nothing of the engine's code is left in `app.js` (`test/anchors.mjs` checks it)
- [x] Tests: `hub/test/anchors.mjs` runs the installed package's anchors on its own cases (127 checks), and checks the reader keeps no copy; `server-cpp` has `make units`, run by `make test` and `make test-own`, which needs no mbedTLS: `build/anchors` (`anchor.hpp` against the package's cases, 129 checks) and `build/engine-files` (what `engine.hpp` serves, 51). The browser suite gained two steps: a note on selected words carries its text anchor and is drawn; a highlight on a book's page is given the engine's anchor and is drawn by it alone when its words are no longer on the page (checked to fail with that placing switched off)
- [x] `.github/workflows/ci.yml`: on every push and pull request, mbedTLS 3.6.2 built from its release (cached), the engine installed with `ENGINE_READ_TOKEN`, its anchors, `make test`, the small profile (only the quota may differ), `make memory`, and the browser suite. [ ] First runs with the secret (22 October 2026) failed at the install: "Repository not found", because `actions/checkout` had left cs-learning's own token in the checkout's git config, and npm's git (run inside the checkout) sent it instead of `ENGINE_READ_TOKEN`. Fixed with `persist-credentials: false`; see the run after that fix. [ ] The browser suite's "a page on an iPhone" is timing-dependent on Linux Chromium: it failed at "brings the highlight flyout" in three full runs here, on `main` as well (the frame's document was gone when the flyout was asked for: `getSelection()` is null), and passed in the fourth, against the released 0.2.0; CI may show it red now and then until that is looked into
- [x] `marginalia-engine-integration/` removed (13 MB: the 0.1.0 packages and guides); the guides are in the installed package (`hub/node_modules/marginalia-engine/AGENTS.md`, `API.md`) and in the engine's repository
- Checked here (Linux, mbedTLS 3.6.2 from Ubuntu's own packages, unpacked beside the build): `make test` (units; 275 requests as recorded; links; served), the small profile (only the quota differs), `make memory` (both profiles within their ceilings), the browser suite (20 of 21, then 21 of 21: the one that failed is timing-dependent, and failed the same way on `main`), with 0.2.0 built in the engine's repository and installed from its `.tgz`. Not checked: Windows and macOS (`start.mjs`'s install step is the only change there that is not the same code everywhere: `npm.cmd` on Windows, as before), a Raspberry Pi, a real phone, and an install from the tag itself (it does not exist yet)
- Reviewed the same day, end to end on a stand-in for the repository (a local copy with package commits tagged 0.2.0, 0.2.1, 0.3.0):
  - [x] **`npm install` does not update the engine**, by design: with a lockfile it installs the locked commit; `npm update marginalia-engine` moves to the newest tag in range (0.2.0 → 0.2.1, 0.3.0 left alone); `npm install <repo>#semver:^0.3.0` moves past it. `npm outdated` says nothing about a git dependency, so `npm run engine` (`hub/engine.mjs`, with `:win` twins) lists the installed and locked versions against the repository's tags and says what to run; `npm run engine:update` runs the update. Checked against the stand-in and against GitHub (which it reached: no releases yet)
  - [x] `start.mjs` on a pull: no `node_modules` and the old lockfile entry → installs the newest in range and rewrites the entry; nothing changed → npm not run; a lockfile pinned to another release → that release installed; the repository unreachable with an engine installed → npm's error, the hub starts with what it has, and tries again next time; unreachable with none installed → it stops and says what to check
  - [x] **Fixed: `npm.cmd` on Windows.** `start.mjs` started `npm.cmd` without a shell, which Node has refused since its 2024 security release (the call fails with EINVAL), so on Windows the install step never ran: unnoticed while it ran only when a library was missing, but it now runs whenever the lockfile changes. It now runs npm by this Node from `npm_execpath` (`npm start`), else `npm` through the shell on Windows. [ ] Not run on Windows
  - [x] A running hub, the engine updated under it: it serves the new version's manifest and files at once and refuses the old version's (no restart needed: the manifest is read again when its time or size changes, and npm writes the files anew). The reader, with its service worker: the first reload still uses the version it kept, whole, and says "a newer version is ready"; the next uses the new one, and the old version's files are let go. An open page that has not yet fetched one of the old version's files (the engine itself, before a PDF or book was opened) gets a 404 for it until reloaded
  - [x] How npm reaches the private repository (read from npm 10.9's own code): the lockfile records it as `git+ssh://git@github.com/…`, but npm tries GitHub's tarball download first (refused for a private repository, then skipped), then git over HTTPS, then ssh, never prompting for a password. So a git credential helper or an ssh key are each enough. The engine's "Access" notes now say so, with a deploy key for the Pi; its CI example now rewrites both addresses (it had only the ssh one, which worked but only after an HTTPS failure)

## Pages on an iPhone (21 October 2026; `REVIEW.md`, 53)

- [x] Selecting in an HTML page or a book's page did nothing on the iPhone (no flyout, nothing in the note box or the notes): WebKit skips listeners on a frame that may not run scripts. The reader now asks its first frame, and where it is not heard gives frames scripts in their sandbox, with the policy alone keeping a page's own scripts out (`/raw/`: no script allowed; pages made here: `script-src 'none'` first). Browser check "a page on an iPhone" (Chromium made to take WebKit's way)
- [ ] Try it on the iPhone itself: select in an HTML page and in a book's page, the flyout, highlight, a note, press a highlight, follow a link, scroll on to a book's next page
- [ ] The page in a frame of its own, on WebKit, is now kept from running scripts by its policy alone; showing pages in a shadow root of the reader instead of a frame would need neither (a larger change: the page's styles, pictures and links, zoom and the scroll would all move)

## Copies of a paragraph, and web pages in the reader's theme (21 October 2026)

- [x] A highlight's anchor also names the blocks either side (`prev`, `next`: the first 8 hex digits of their hashes), and a highlight is placed in the copy of its paragraph that stands between them; before, a copy of the paragraph put in above the highlighted one took the highlight (its `nth` then named the copy). The server keeps the two fields (`clean_anchor`; contract test). Anchors made before have none and are placed as before, except where the characters around the words reach into the paragraph before or after, which then decide. The same change as the document engine's `marginalia-engine/anchor` (klyle-11/annotation-engine), checked against its cases: `npm run test:anchors` (`:win`), which runs once the hub's engine package carries `anchor-vectors.json`; until then `node test/anchors.mjs <path to it>`. Browser check: "pages in theme"
- [ ] A copy put in right beside the highlighted paragraph, or a whole passage copied with its neighbours, still cannot be told apart: nothing in the anchor differs. Left as it is
- [x] "pages in theme" (reading settings, with "roomy text"): web pages (HTML files that are not a book's pages) take the reader's paper, ink, link colour and typefaces, as books do, but keep their own layout and sizes; pictures and highlights keep their colours. Off by default; the same style sheet as `applyTheme` in `marginalia-engine/html`. [ ] Per page: one page that looks wrong in the theme cannot be left out yet
- [x] When the hub moves to the engine package from its repository: use `marginalia-engine/anchor` and `/html` (`applyTheme`) in place of the reader's own copies, and its `engine.open({ url })` in place of `hub/js/engine-worker.js` (done: "The document engine installed from its repository", same date)

## Copies already uploaded, served where they are instead (21 October 2026)

- [x] `npm run serve-copies` (`:win`): lists the folders copied into the workspace, finds each one's original (`--search`), checks every file of the copy against it, and with `--apply` moves the copy aside and serves the original under the same name. Tried on a scratch workspace on Linux (a good copy, an edited one, one with no original); not tried on macOS or Windows
- [ ] Run it on the real `data/`: `cd hub && npm run serve-copies -- --search ~/dev` to look, then add `--apply`; delete `data.replaced-copies/` once the reader shows them as it should

## Efficiency and a quieter reader (20 October 2026, branch `claude/quieter-reader`; `REVIEW.md`, same date)

- [x] The file list draws a closed folder's contents only when it is opened: 20,000 files went from 557,000 elements and 4.8 s to 3,000 and 1.3 s. A browser check guards it
- [x] The note box is one line while nothing is being written; it opens out on focus, a selection, a highlight, a reply or an edit
- [x] No headings over the notes; the highlight types fold into a line of colours under them
- [x] The front page hides its empty boxes and the kind tiles with nothing in them, and "Everything" when there is one kind; the PDF bar and the outline stop repeating the name the tab says
- [ ] The server's watcher: the systems' own change notices instead of looking the folder over every 500 ms (10% of a core on 20,000 files while a page is open). macOS, Linux and Windows halves; build and test on each
- [ ] Compress again on the computer: gzip copies of the page files written by `make` (the board's way, without the board), and a smaller or compressed `/api/docs`
- [ ] Split `app.js` into modules along its section markers (files, panes, rendering, media, PDFs, books, front page, notes and highlights, anchors, settings), and move the CSS into a file, which would let the security policy drop `style-src 'unsafe-inline'`
- [ ] On a phone: fold the top bar and tabs away while scrolling down, back on scrolling up (needs the bars laid over the page, so nothing jumps); try on the iPhone
- [ ] Decide: should the notes column float over the page's edge rather than take a column when a document has no notes?
- [x] "Search to get around" (a setting, per device): no file list; a search opened by the tab bar's magnifier, `/`, Cmd/Ctrl+K or a phone's Search, showing where you were, what was opened lately and the tags (#fav first) before anything is typed; browse, notes, expand, adding files and the music in it, and settings by the gear on its first line (22 October 2026). A browser check covers it on a computer and a phone
- [x] The groups in the search, as the file list has them (marks that wrap; pressing one lists what is in it). The box opens empty each time; the document the reader starts on no longer closes a search opened meanwhile
- Decided (21 October 2026): no links from outside the reader, no endpoint for the browser extension, no `?add=` address. Anything that lets another page or program write into the hub is a new way in; kept simple
- [ ] Live with it on the iPhone and the Mac; then keep one way. If search stays, the list's code (renderTree, the short list, pins, the sticky folder lines) can go
- [ ] If search is the only way around, it needs an index: today the server reads every document for each search (fine on the sample, slow on 20,000 files), and books are not searched inside

## Folders of this computer, shown where they are (21 October 2026)

- [x] A folder on the hub's computer shown in the workspace without being copied in: a link at the top of the workspace, followed for reading only, its folder written down in `served.json` in the state folder (`server-cpp/API.md`, "Folders served where they are"; `REVIEW.md`, 21 October). Added at the terminal (`npm run add-folder -- <path>`, `remove-folder`, `folders`, `:win` twins) or from the reader on that computer (settings → "folders on this computer…"); read-only on every device; not counted towards the quota. `test/served.sh` (56 checks), browser check `served`, `make memory` with its pictures served so
- [ ] **Yours to do:** restart the hub (the server changed). Then, for each folder whose copy is in `data/`: remove the copy from its page ("remove folder…"; it is kept aside in `.removed/`), and serve the original under the same name ("folders on this computer…", or `npm run add-folder -- <path> --name <name>`). Notes made on the copy are on its paths (`<name>/…`), so they apply to the original as long as its files are laid out as the copy's were. Once it looks right, "removed folders…" → "let go" frees the copy's room at once (otherwise after seven days)
- [ ] Windows: try it (`WINDOWS.md`, "Still to do"): the junction is written, compiled and linked with MinGW-w64 on Linux, never run
- [ ] macOS: try it there (only Linux so far)
- [ ] Copies "kept on this device" in the browser on the hub's own computer are a second copy of what is on its disk: stop offering "keep" there, or say so

## Notes on a moment of a video or sound file (21 October 2026)

- [x] Files the hub serves (`.mp4 .m4v .mov .webm .ogv`, `.mp3 .m4a .wav .ogg`): a note or mark carries `media: { t, end }` (`server-cpp/API.md`, notes); a timeline under a video and in the player shows them as pins and bands; "mark" / M, dragging along the timeline, "end at"; the note being passed named as it plays; a note's time plays from there. Browser check `moments` (a WAV made by the test; a video too where ffmpeg is installed)
- [ ] Restart the hub to run the server's part: until then the server drops `media` from a note, so a mark is refused and a timed note is saved without its time
- [ ] Try it on the iPhone: the timeline's pins and dragging on a touch screen (made larger for a finger, not tried on a real one), and in the lightbox
- Not done, by choice (21 October): timed notes on media in a file of saved links (`https://…/clip.mp4`), which plays in the sandboxed gallery page rather than the reader
- [ ] Videos on YouTube, Vimeo and other sites, without downloading them (long lectures are too large to keep): a browser extension that puts the same timeline on the video where it plays, keeps the notes in the browser, and exports them as a file that cs-learning imports onto the video if it is in the workspace. Planned in `EXTENSION.md` (21 October), with three decisions open at its end. Downloading (yt-dlp) is then only for videos wanted on the hub anyway; not embedding their players in the reader stands
  - [x] Step 0, the timeline as `hub/js/marks.js`; step 1, the extension on Chromium (`extension/README.md`: load it from `extension/build/` after `npm run extension:build`); the server's part of step 2, `media.src`
  - [ ] **Yours to do:** load it in your browser and try it on a real YouTube lecture (only pages made by the tests have been tried); restart the hub for `media.src`
  - [ ] Step 2's import in the reader, once decision 2 in `EXTENSION.md` is made (notes on a video that is not in the workspace: left out, or kept as a document of timestamped links)

## One name, and an authority for it alone (19 October 2026)

- [x] Every other device uses `https://learner-servr.local:4321`: the server announces the name on the home network (`sys::announce`, `platform.hpp`), so a device stays paired and keeps its installed reader when the computer's IP address changes. macOS: through Bonjour, tested with a throwaway name. Windows: `DnsServiceRegister`, written, not built or tried. Linux: prints how to name the machine so avahi announces it
- [x] An authority made now vouches for `learner-servr.local` only: no other name, no address (all IPv4 and IPv6 excluded), TLS servers only. OpenSSL and Apple's trust evaluation accept the name and refuse 11 forgeries outside it (`test/certificates.mjs`). An existing authority is kept as it is and reported as broad
- [x] The trust page: shorter, no board text; a device that trusts the hub goes straight on to the reader; a broad authority is flagged; the authority's file best copied by AirDrop or cable
- [x] Folder locks over plain HTTP say where the encrypted address is
- [ ] **Replace the Mac's authority of 3 October** before any device installs it: `cd hub && npm run cert:new-authority`, then `npm run start:network` (`CERTIFICATES.md`, top). Yours to run: it changes `~/.config/hub`
- [ ] On the iPhone: AirDrop `~/.config/hub/ca.pem`, install and trust it (fingerprint checked against the terminal), open `https://learner-servr.local:4321`, pair once, add to Home Screen from there. Remove the reader installed from an IP address
- [ ] Check from the iPhone that the name is found on the home Wi-Fi (only this Mac has resolved it so far)
- [ ] Windows: build (`make` in MSYS2 UCRT64, now linking `dnsapi`) and try the announcement; `WINDOWS.md`
- [ ] Linux / Raspberry Pi: name the machine `learner-servr`, or write an avahi half for `sys::announce`
- [ ] The same state folder on two computers (one authority, one list of paired devices), so the name is the hub whichever computer runs it: `issuer-key.pem` would then be on both; a line in `CERTIFICATES.md` and `REVIEW.md` when done

## The reader on a phone, tags, keeping, adding folders (19 October 2026, branch `tags-and-folder-keep`)

- [x] Tags: a document's groups are its highlights' and notes' tags too (and a folder's, a book's, a heading's), whenever made; "#name" in the find box finds them all, words after it narrow it; the group's own list keeps only what was put in it, with a line that runs that search
- [x] Groups kept on the hub (`hub.json`), the same on every device; a device's own groups merged in the first time; changes made offline sent later
- [x] Keep a whole folder on this device: ○ ◐ ● on its line, a line under every folder page's title (and the workspace's), a button on each folder card
- [x] One list of what is on this device: by workspace and folder, sizes, remove a folder or one thing, a book as one line; "ask it to keep them" (persistent storage)
- [x] Adding a folder: one kind of file only, or the top only; a codebase (detected, the choice the user's) without what .gitignore lists, dependencies, caches, build output, lock files and compiled files; listed under Code. The other chooser offered when the browser's picker refuses a folder ("system files")
- [x] Search: what was read or changed lately first; a book's notes named by book and chapter. The inbox: whatever reached the hub in the last two weeks, from any device
- [x] Phone: on its side, one column with the drawers beside the page, slimmer bars, the notch's insets kept clear; × in each drawer, files and notes in the lightbox's bar, edge swipes; PDF pinch zoom; wide web pages fitted and pinch-zoomed; a file opened by itself in the installed app gets a way back
- [ ] On the iPhone (not testable here: Playwright's WebKit does not run on this Mac): the landscape layout and drawers, the panels' controls, PDF pinch, scrolling on to a book's next page (now judged by what is in sight), the back bar and share sheet, and that portrait has no band at the foot
- [ ] Windows: build and try the name announcement (above)

Left at the end of 19 October:

- [ ] Restart the hub to run the server's part of the above: some sixty more source-file types listed, `code` and `groups` kept in `hub.json`, a book's pages carrying the book file's time (until then the page saves groups and codebases on this device only, and new books do not count as new in the inbox)
- [ ] Record the new authority (`25:94:29:E8:…`, made 19 October) in the table at the end of `CERTIFICATES.md`, and the iPhone once it is confirmed to have installed it
- [ ] The notes panel that did not open on the iPhone, and the file list that did not close on its side: not reproduced here (no WebKit on this Mac); more ways to open and close were added, the cause is not known. Same for "scroll through books" not turning the page: now judged by the page's end being in sight, untried on the iPhone
- [ ] Decide whether the starter material's line in the file list and the library, "cs-learning", is renamed (it names the starter lessons, not the reader)
- [ ] EPUB noise: the list of what is on this device, search and the inbox treat a book as one thing; the rest of the reader's lists have not been gone through for chapter files or a book's pictures named one by one
- [ ] Search: the server stops at 60 lines, found in folder order, and only those are put in order of what was read or changed lately; the server could search the newest files first (within a memory budget)
- [x] `make memory` (Linux): run 21 October 2026, both profiles within their ceilings
- [ ] Three compiler warnings from before (`-Wsign-conversion`, a `for (unsigned char c : string)` in `anchor.hpp`, `zip.hpp` and `hub.cpp`)
- [ ] Housekeeping: `server-cpp/build/` holds about 180 MB of scratch from this day (test workspaces, Playwright's Chromium); two stashes of PlatformIO's settings files from the board; the local branch `learner-servr-local` (merged); the untracked `server-cpp/store` (the board's store program)

## Certificate security audit (11 October)

- [x] Audit the issuing code and disposable legacy/current chains; C01–C08 in `server-cpp/CERTIFICATE-AUDIT.md` (moved from the board's folder)
- [x] Restrict newly generated CA/issuer EKU to TLS server authentication; reject entropy/flush/close failures and silent replacement of partial authority state. Correct downloaded-file fingerprint instructions
- [x] Narrower names for new authorities (C03): the hub's one name, 19 October (above). [ ] Replace the existing authority deliberately (above)

## The ESP32 board: retired 19 October 2026

The board (LilyGO T3 V1.6.1 and T3-S3: OLED, microSD card, signed updates) was dropped: one person, at home, uses the hub from a computer. Its firmware, its two device profiles, and the server code only it needed (the OLED status feed, update admission, FAT save recovery, pre-compressed page files, PSRAM tuning, board diagnostics in `/api/device`, `make card`) are gone from `main`. They are in git history before the commit that removed them, and on the branch `claude/esp32-store-tier` (with the store-tier plan). Its open items (flashing, memory under load, the e-ink display, the store tier) are dropped with it.

## From the review (`REVIEW.md`), in order

The second review pass (3 October 2026) found the reader private in the ways the first pass asked for, with one serious new item and a set of smaller ones. Numbers in brackets are findings in `REVIEW.md`. This order replaces the old one where they differ.

Done from the first pass:

- [x] Content cannot act: sanitise markdown, Content-Security-Policy on the reader, serve `/raw/` sandboxed, block loading from the internet
- [x] The server knows who is asking: allowed host names, device pairing and tokens, storage quota; body cap in Node, catch-all and connection limits in C++, outbox keeps changes the server refused
- [x] Encrypted connection: TLS with a trust step in the interface (`/trust`); the service worker (`hub/sw.js`)
- [x] Encrypted copies on the device (passphrase; opt-in from the privacy box). [ ] Unlock with the device's fingerprint or face instead of typing

Now, in order:

1. [x] The certificate authority can vouch for the hub only (name constraints; its own key is never stored) (17). [ ] Remove the old "Hub local authority" from each device that has it; the trust page should say what the fingerprint check is for (23)
2. [x] Quiet data loss: a damaged notes or settings file must not be overwritten; read the body before the list when a note is edited; check that a copy was really stored before marking it kept; do not drop a file from the outbox when its bytes are missing (19, 20, 21)
3. [x] Loose ends from the newest features: characters allowed in a hub's address; locked folders showing through in two lists; hidden and ignored files served by path; renew the pairing cookie (25, 28, 29, 30)
4. [x] The page's own folder must not be writable through the API (18)
5. [x] Retire the Node server: workspaces in C++, `hub/server.js` deleted, `./start.sh` (and `npm start`) run `hubd`. [ ] A full session in a browser against `hubd` as the only server
6. [x] A browser test suite in the repo (`hub/test/browser.mjs`, `npm run test:browser`: 14 checks; 9 October). [ ] More in it: the highlight flyout, locks, pairing with another hub, the phone layout, a PDF's highlights. [ ] Split `hub/app.js` into modules
7. Efficiency for small machines and for phones. [x] One list request per burst of changes; "not modified" answers for the page's files; a guarded watcher; the folder walked at most once per interval; looking for an absent server less and less often; headings measured once per frame; the track list no longer rebuilt on play and pause (32, 33, 24, 37, 39). [ ] Compressed files; one shared list for the watcher and the document list; notes per document; files from another hub streamed; large files kept in pieces (33, 24, 36, 34, 35)
8. Design and flow: [x] find (file names, text in documents, notes); [x] a document reopens where it was left; [x] wide tables as cards on a phone; [x] pressed and hover look; [x] instant start from the kept page, with "a newer version is ready"; [x] a track plays without leaving the page; [x] a switch to show only what is on the device; [x] the hub's own computer uses `http://localhost` with no certificate. [ ] The rest: the "rough edges" table in the review, starting with the note box on a phone, the contents button overlapping "edit front page", and playing a track without leaving the page
9. [ ] Decide: devices encrypt before upload (the hub only holds ciphertext), or the hub's disk is encrypted (FileVault on the Mac)
10. [x] Pairing from other sites only from a home network, its wrong tries counted apart (26); an undo for folder removal (31); links that lead out of the workspace refused (14); only the engine's seventeen files served (41) (9 October). [ ] Tokens for other hubs: protection is offered when one is kept, but they never expire (27)
12. [ ] The trust step (23): [x] said plainly on the page and in the terminal, address and fingerprint printed together (9 October). [ ] A QR code with both
11. [x] Data safety (9 October 2026): a page left on one workspace can no longer write into another; earlier versions of `notes.json` are kept beside it; the notes and the outbox survive a full small store

Not yet checked on real devices: installing the authority on an iPhone and an Android phone, and the reader in Safari and Firefox (tested in Chrome only).

## Windows and Raspberry Pi (prepared 3 October 2026)

- [x] System-specific code gathered in `server-cpp/src/platform.hpp`, with a Windows half; Makefile branch, UTF-8 manifest, path checks for Windows; a Node launcher and `:win` scripts; `WINDOWS.md`
- [x] First build on Windows, working through the checklist in `WINDOWS.md`: built unchanged, 144 checks pass; `.gitattributes` and the test script needed fixing
- [ ] On Windows: a second device over HTTPS, and a full browser session
- [x] Repair the blank reader caused by a duplicate declaration in book scrolling (6 October 2026); scratch Chromium checks passed for desktop startup, cached reload and phone-sized startup. A full browser session remains unchecked.
- [ ] First build on a Raspberry Pi (needs mbedTLS 3)
- [ ] Then: a packaged desktop app with its own window (Tauri), starting with Windows
- [ ] Start with the system (a Windows service; a systemd unit on the Pi)

## Other hubs (built 3 October 2026)

- [x] A reader can be pointed at a hub on another machine: add it in settings by address, pair once, switch with a menu. Notes, uploads and find go to the hub being viewed
- [x] What is kept from each hub is stored side by side; "everything on this device" lists it by hub
- [ ] One merged list across hubs, in place of switching
- [ ] Media from another hub streamed, not fetched whole (review, 34)
- [ ] Hubs finding each other on the network, so no address has to be typed
- [ ] A publicly trusted certificate (Tailscale, or a domain of your own), so no authority has to be installed on any device (`CERTIFICATES.md`, option 4)
- [ ] Controls in the reader for network access and for retiring the authority (`CERTIFICATES.md`, "About a switch")

## The document engine (started 8 October 2026, branch `marginalia-engine`)

The engine is installed in `hub/` from its private repository at a release tag (`hub/package.json`), version 0.2.0, and only its npm package (WebAssembly) is used: the C library and the Python wheel are for Linux on x86-64, and the hub also has to run on Windows, macOS and a Raspberry Pi. Until 21 October 2026 its packages and guides were kept here in `marginalia-engine-integration/`.

The engine's source moved on 21 October 2026 from `grounds-cc` (branch `claude/marginalia`) to its own private repository, `klyle-11/annotation-engine`, with its history; its npm package is private and never published. Changes to the engine are made there. Moving the hub onto it, in order (all done on 21 October 2026: the dated section at the top, which has what is left, CI's secret):

- [x] The engine's release workflow: merging a version bump into its `main` (or pushing a tag `vX.Y.Z`) builds the package and commits it under that tag (the engine's `TODO.md` and `docs/INTEGRATION.md`, "Releases"); 0.2.0 the first. The tag `v0.2.0` was made by it on 21 October 2026
- [x] `hub/package.json`: `"marginalia-engine": "github:klyle-11/annotation-engine#semver:^0.2.0"` in place of the `.tgz`; `start.mjs` installs again when the lockfile changes; read access to the repository on each machine that installs (the Raspberry Pi: a read-only token). The lockfile pins the tag's commit
- [x] Serve the engine under a path that names its version (`/vendor/marginalia/<version>/`), from its `manifest.json`, in place of `ENGINE_FILES` (`hub.cpp`) and `ENGINE` (`sw.js`), so the service worker never pairs one version's worker with another's WebAssembly; a line in `REVIEW.md` (what is served changes). (The Makefile had no copy of the list.)
- [x] `engine.open({ url })` in place of `hub/js/engine-worker.js`; `marginalia-engine/anchor` and `/html` (and its theme) in place of the reader's own copies, with `hub/test/anchors.mjs` running on the package's cases; `server-cpp` checking `anchor.hpp` against them too (`make units`)
- [x] CI for the hub (build, contract test, links, browser suite), so a pull request that moves the engine to a new version is checked before it is merged. [ ] Its first run: the secret `ENGINE_READ_TOKEN`, and the tag
- [x] Then remove `marginalia-engine-integration/`

When every step above is done the engine is fully extracted: the hub keeps no copy of the engine's code (anchors, HTML highlighting and theme, range reading, the list of its files) and installs it from its repository. Only then is OSL (`klyle-11/osl-social-library-pwa`) to take it up; until then OSL is not changed from work here.

- [x] The npm package installed in `hub/`, served by `hubd` under `/vendor/marginalia/` (by version since 21 October 2026), kept by the service worker
- [x] PDFs: words on a page can be selected (double-press a word, drag the handles), highlighted with a type, written about, found again after a reload, pressed to open; "night" recolours paper and ink and leaves pictures alone
- [x] A highlight on a PDF is a note with the engine's anchor in `mg`; the server stores it (contract test) and the outbox carries it like any note
- [x] Decide whether `marginalia-engine-integration/` (13 MB of archives) is committed: it is, until the hub installs the engine from its repository (above); then it goes (gone, 21 October 2026)
- [x] Books drawn from the engine (9 October 2026, review third pass): with the server in reach, a page of a book is drawn from `engine.chapter` into its frame (no scripts, forms or frames; HTML entities resolved; the book's style sheets and pictures from the engine), and the book is read by the reader's own engine worker (`hub/js/engine-worker.js`) a piece at a time by range requests: a chapter in the middle of a 6.3 MB book took 4 requests and 197 KB. The file's SHA-256 comes from the server (`/api/sha256`). Highlights are placed by the engine's anchor first; older book highlights are given one the first time their page is opened. The server's page list stays, so pages, covers, "keep", places and find are unchanged. [ ] Offline, and on another hub, a page is still the server's (named entities still cut such a page short: review, 42); keeping a book as one file would let the engine draw it offline too. [ ] Search and contents from the engine
- [x] A book with no page to resume at opens at the start of its front matter (from the engine's `frontMatter`), not at its contents (9 October 2026)
- [x] "space on this device…" in the settings: every kept copy with its size, largest first, removed from the device (not the server) on a second press. A book is one item. Sizes are read without decrypting protected copies. Checked in headless Chromium. [ ] Not tried on an iPhone
- [x] With the bars put away, a PDF's sliders button sits with the muted ones at the top left on a phone (9 October 2026)
- [x] "soft edges" in the settings: rounded corners, fills instead of outlines, seams drawn as stitched leather (groove, lip and thread, all gradients, no shadows), stitched dialogs, pressed-in fields, with any theme; kept with the look (9 October 2026). [ ] Not looked at on a real phone or in every theme
- [ ] Find in a PDF's text (`engine.search`), and its table of contents (`engine.sections`) in the outline
- [ ] Scanned PDFs: the engine's OCR, which needs two model files (about 12 MB) that are not in the package
- [x] A PDF that is not kept on the device is read by the engine in pieces, by the same worker as books, with the file's SHA-256 from `/api/sha256` (review, 48). [ ] On another hub it is still fetched whole
- [x] PDF.js is opened afresh past 64 MB of a file, so a long PDF read slowly no longer ends up held whole (review, 47: at most 65 MB held of a 97 MB PDF, where it was all of it); the PDF's small picture is drawn from the document already open (9 October 2026)
- [x] PDF.js has its character maps and standard typefaces (`/vendor/pdfjs/`, kept by the service worker): Chinese, Japanese and Korean PDFs, and Symbol and ZapfDingbats, are drawn right (review, 49)
- [x] Each drawn PDF page carries its text for screen readers (review, 50). [ ] The engine misses some of it (Symbol text, predefined character maps): for the engine's repository (`annotation-engine`; `grounds-cc` when this was written)
- [ ] Notes that follow a renamed file by its hash (`mg.doc`)
- [ ] A real phone (iPhone, Android), Firefox and Safari: checked in headless Chromium only
- [ ] The native library in a desktop app, if text is ever wanted on the server's side (find across PDFs)

## Annotations that link (after review steps 1 to 3)

- [ ] A note can refer, inline, to another document or file, to a heading in it, and to another note or highlight. Suggested form: `[[path/to/file.md]]`, `[[path/to/file.md#heading]]`, `[[note:<id>]]`; shown as a link that opens the target (a note link opens its document and selects that highlight)
- [ ] Typing `[[` in the note box offers documents and recent highlights to pick from
- [ ] Each note shows what refers to it ("mentioned in")
- [ ] Notes on pictures, video and sound: already possible as a note on the whole file; show them beside the viewer and the player
- [ ] Notes at a moment in a video or track: one extra field, the time in seconds (and optionally an end time). Pressing the note seeks to it; notes light up as playback passes them. Cheap to store and to draw
- [ ] Notes on a region of a picture (a rectangle), later
- Depends on: note ids that never change (done: ids are made on the device), sanitised note text (review step 3), and a position as well as a quote for highlights (review, data model)

## Earlier plan, in order

**0. Restructure (done, except the last item)**
- [x] Tracked starter content lives in `sample/`; the live workspace is `data/`, which git ignores. Notes, highlights, uploads and edits all happen in `data/`
- [x] The server reads `data/` by default and `start.sh` fills it from `sample/` on first run
- [x] Uploaded files and notes that were in git moved to `data/` and are no longer tracked
- [x] Those files removed from git history on this machine (backup of the old history: `../cs-learning-before-history-rewrite.bundle`)
- [ ] Force-push `main` to GitHub so the old history there is replaced, and push `c-server` (not done: it overwrites what is on GitHub)

**1. Media and partial files**
- [x] Both servers list pictures, video and sound, know their types, and send part of a file on request (HTTP Range), which video playback and large PDFs need
- [x] Picture viewer: fits the pane, click or button for full size with the clicked spot held in place, "open in new tab"
- [x] Video viewer with a full-screen button; sound files open in the music player
- [x] Clicking a picture inside a markdown document opens it in the viewer
- [x] Relative `<video>` and `<audio>` paths inside markdown load from storage, as images already do
- [ ] Try a real video file (only partial-file sending was tested, not playback)
- [ ] Pinch-zoom and drag-to-pan in the picture viewer on a phone

**1b. Music player**
- [x] One player for the whole reader: music keeps playing while you read; small controls sit in the sidebar
- [x] Playlist of every sound file in the folder, grouped by folder and sub-folder, each marked on this device / server only
- [x] Previous (first press restarts the track, second goes back), play / pause, next; moves on at the end of a track
- [x] Volume slider on a computer; on a phone the device's own volume buttons are used
- [x] A track kept on the device plays with the server out of reach; tracks not kept are marked unavailable
- [x] Lock-screen / headset next and previous (media session), untested on a phone
- [ ] Try real mp3 files (tested with generated .wav tones)
- [x] Shuffle and repeat (repeat the queue, repeat one, or none); a queue of sound and video files, listed under the controls
- [x] Pressing a track plays it where you are; the player page opens from the sidebar's footer and does not start anything by itself
- [ ] Remember the last track and position

**1c. Front pages**
- [x] Under a front page's description: tiles for Everything, Documents, Pictures and video, Music, each with a count; pressing one lists what is there
- [x] Lists show everything together by default, with the folder beside each item; "group by folder" splits them (the music playlist follows the same choice)
- [x] Every folder can have its own `FRONTPAGE.md`: shown first in that folder in the file list, with tiles scoped to the folder, and editable in the reader
- [x] Uploading a folder asks for its front page: use the one it has, copy one of its top-level markdown files (its README by default), or make a new one
- [ ] Front pages for folders that are already in the workspace (only made on upload, or by adding a `FRONTPAGE.md` by hand)
- [ ] Video thumbnails (videos show as a labelled tile)
- [x] The C++ server can open an upload as its own workspace

**2. Working without the server (before HTTPS)**
- [x] Both servers accept a note id and time made on the device, and ignore a repeat of the same note
- [x] Documents you open are copied into the browser's own storage; "keep all" copies the rest
- [x] Outbox: notes, highlights, edits and deletions made while disconnected are held and sent, in order, when the server answers again
- [x] Adding files from the device ("add files…", or drag onto the sidebar): they go to `inbox/`, open straight away, and upload on reconnect
- [x] Every file shows its state: ● on this device, ○ server only, ↑ waiting to be sent; pressing the mark keeps, removes or discards
- [x] Status box: connected / not reachable, how many changes are waiting, how many documents are on the device
- [x] Cold start with the server off: the page itself is kept by a service worker (needs HTTPS or localhost)
- [ ] HTML pages kept offline lose their pictures and styles that live in separate files
- [x] Pictures and video kept offline, opt-in per file (and "keep all pictures and videos", separate from documents and music)
- [x] If two devices edit the same note while both are offline, the later *change* wins, part by part (text, type, place), not the later one to reconnect: each change is stamped with a hybrid logical clock (review, 51). [ ] No merge within a part, and no history of a note
- [x] One line beside the note box says whether everything is saved: "saved", "saving…", "3 to send", "2 not saved", and "offline since …" (review, 52)
- [x] Replies to notes: "reply" on a note, the reply shown under it (`replyTo`) (9 October 2026)
- [ ] Editing the front page, settings and folder uploads are refused while offline (with a message), not queued
- [x] Remove a folder from the server from inside the reader (on its front page). [x] It is kept aside for seven days and can be put back ("removed folders…"; review, 31). [ ] Single files still cannot be removed
- [ ] The C++ server has not been run with the page for a full session

**3. HTTPS, and opening with the server off**
- [x] HTTPS with a certificate each device trusts once: the hub's own authority, for its one name since 19 October
- [x] The trust step is part of the interface (`/trust`); see the review, 17 and 23, for what it should say differently
- [x] Service worker so the reader opens from the home screen with the server off
- [x] "Add to Home Screen": manifest, icon, theme colour. [ ] Offer installing from inside the reader

**4. Security**
- [x] Links inside an HTML page never navigate the frame: other documents open in the reader, other sites open in a new browser tab
- [x] A page that tries to leave by script or redirect is brought back once, then stopped
- [x] Both servers refuse changes sent from another website (Origin check)
- [ ] Optional WireGuard tunnel to the hub, so only devices holding a key can reach it and traffic is encrypted. Note: this protects the connection but does not count as HTTPS to a browser, so it does not replace step 3 for offline use
- [x] A saved HTML page cannot load anything from the internet (the content policy on `/raw/`; not an option, always on)
- [ ] Confirm on a real phone that an external link opens the default browser (could not be observed in the test browser)


## Next phase: highlight and annotate, Hypothesis-style

**Formats**
- [x] EPUB reader: a book is listed as a folder of its pages in reading order and each page opens like an HTML page, served from inside the zip by the server (`server-cpp/src/zip.hpp`, own inflate; `epub.hpp`). Checked: every entry of two real books comes out byte for byte as a reference unzip gives it. [ ] Look at a book in a browser (pages are sent as XHTML, which the reader's frame code has not been run against). [ ] Next/previous page at the foot of a page. [ ] Search inside books. [ ] A page kept on the device shows without its pictures when the server is away
- [x] PDF reader for PDFs with a real text layer: drawn with PDF.js; the document engine (`marginalia-engine`, WebAssembly, served from `/vendor/marginalia/`) reads their text and where each character is. [ ] Scans (the engine's OCR and its models are not served)
- [x] A book's front matter, from the engine (`frontMatter`): each book is read once, quietly, and what is found is kept on the device. A book opens at its contents if it has them in front, else where its text begins; a leading page with no name but its file's is called by what it is (Cover, Title page, Copyright, Contents…). The older ways of finding a book's start stand where there is no engine. Checked on the sample book in headless Chromium (8 October 2026). [ ] Not kept across devices. [ ] The whole book file is fetched for this, once per book and device
- [x] A page of a book, named away from its book (a tab, #fav and the other groups, find, the latest notes, the note box, a reference written into a note), has the book's title after its name: "Contents - <title>". What was saved in a group before this is shown so too (8 October 2026)
- [ ] Markdown and HTML keep working as now

**Highlighting**
- [x] Select text → a tiny flyout menu appears at the selection: highlight / annotate (markdown and code files)
- [x] Choose a highlight colour in the flyout; the choice sticks until changed
- [x] Highlight types: each type has its own colour and a name the user can set (e.g. "definition", "question", "don't understand yet")
- [x] Highlights are saved and persist across sessions — markdown and code files
- [x] Same for HTML pages (drawn inside the frame)
- [x] Same for EPUB (a page of a book is an HTML page to the reader, anchors included). Tried in headless Chromium on a scratch copy, desktop and phone width (7 October 2026): select, highlight, a note on it, drawn again after a reload (`server-cpp/build/check-epubhl.cjs`). [ ] Not tried by touch on a phone itself. [x] PDF: words on a page are selected with the engine's own selection (double-press a word, drag the handles), and a highlight is kept with the engine's anchor (`mg` on the note). Tried in headless Chromium on a scratch copy, a word after an emoji included (8 October 2026). [ ] Not tried by touch
- [x] A highlight on a page of a book carries the engine's anchor as well as the reader's own (`mg`: the words and those around them, the place in the chapter, an EPUB CFI), and is placed by the engine first; the reader's own anchor is the fallback, and all there is with no server in reach or where the engine's text for the chapter is not the page's text letter for letter. The pages are still drawn in the frame, selected with the browser's own selection. Tried in headless Chromium: saved, drawn again after a reload, and found by the engine alone with the reader's anchor and quote spoilt (`server-cpp/build/mgcheck/check_epub.py`). [ ] Books drawn by the engine itself (its chapters, its selection with handles), as PDFs are

**Annotating**
- [x] The existing bottom text input stays where it is and is also the annotation input
- [x] When text is selected or an existing highlight is active, an indicator above the input shows which highlight is being annotated
- [x] A highlight can exist with no annotation; an annotation can be added to it later
- [ ] Remove a highlight type (types can be added, renamed and recoloured, not deleted)

**Mobile**
- [x] Input sits at the bottom of the screen and grows to about a quarter of it while typing
- [x] Sidebar and notes become slide-over drawers; one document at a time
- [x] Phone layout looked at on a real phone by the user (drawers, top bar)
- [x] "+" on each file row opens it alongside what is open; note box keeps its height, with a handle to pull or press
- [ ] Still unchecked on a real phone: touch text selection and the highlight menu were only checked in an emulated browser
- [x] The picture and video viewer (and a gallery of saved links) is a lightbox on a phone: the whole screen, the top bar and tabs out of the way, the note box below it, "notes" and × in its bar (4 October 2026)
- [x] A picture at its real size fills the screen on a phone: the bar, the arrows and the reel lie over it, the browser's bars are put away where it can, and it stays so while stepping
- [ ] None of the lightbox has been looked at in a browser or on a phone (only the script's syntax was checked). To look at: the bar's width with all its buttons, the reel over the picture, full screen on Android, an iPhone (which has no full screen for a page), turning the phone on its side (wider than 760px, the lightbox rules stop applying)

**File list (4 October 2026)**
- [x] Every folder, subfolder and group starts closed each time the reader is opened
- [x] Quick open: a closed folder's line names what was last opened inside it, and opens it
- [x] An open folder no longer scrolls inside itself; its own line stays at the top, and the next top-level folder's line is held at the bottom edge as a handle to jump past it
- [x] Added folders are listed with the one most recently added to first, under `inbox/` (the server sends each file's `changed` time). [ ] The pages of a book carry no time, so a book at the top level sorts last
- [ ] The held line is for top-level folders only: a long open subfolder has no such handle
- [ ] None of this has been looked at in a browser

**Tabs, inbox, first line (6 October 2026)**
- [x] Opening takes the place of the tab being looked at; a tab is added only by a double click or the + on a file's line. The "preview" tab (italic, kept by a double click on it) is gone
- [x] Beside back, the latest opened as a list (the ▾, holding back down, or the other mouse button). The list is kept with the layout, and shows 11 at most
- [x] Inbox: a line of its own in the file list, and a page of cards of everything in it, the latest changed first. [ ] A book in it sorts last (its pages carry no time, as above). [ ] `.txt` and other files the server does not list are not on it
- [x] The "Files" line is gone; #, + and upload are at the end of the list's first line
- [x] A thin bar on a line or card while its copy is being made. [ ] It needs a `Content-Length` from the server; without one the bar stays a sliver until the copy is done
- [x] On a phone, a + at the end of the tab bar opens the file list to add a tab from: the list says so at its top, and whatever is pressed there next (a file, a book, a folder's line, something found) opens in a tab of its own. A book's line and a gallery's have the + of a file's line too (7 October 2026)
- [x] A folder's line, a one-line folder's and the inbox's have the + too: the folder's page (its front page, else the one made for it) in a tab of its own, the line neither opening nor closing (7 October 2026)
- [x] On a phone a PDF's own bar (size, night, reader, keep) is put away, for the room: a button in the top bar brings it out and puts it back (kept with the layout), and the PDF's tab says "page x of y", its name cut shorter for it. A computer keeps the bar as it was (7 October 2026)
- [x] Where a PDF was left is kept while it is read (until now only on leaving its tab, so closing the reader lost it), as its page and how far down that page, so it is found again on a screen of another width. A folder's page is gone back to as well. Text, HTML and a page of a book were kept already. Checked in headless Chromium, both widths (`server-cpp/build/check-pdfbar.cjs`). [ ] Kept on this device only: another device does not know of it. [ ] Not kept: a PDF in the browser's own viewer ("reader" off), how far into a video or a sound file, a book page that scrolls a box of its own
- [x] A button before "In:" over the note box puts the bars over the page away (the tabs, and a phone's top bar) and brings them back; kept with the layout. On a phone a PDF's page count goes with its tab (7 October 2026)
- [x] Each line of the queue has four buttons: to the top, one up, one down, to the bottom; in the player and in the sidebar's small queue. The order is kept
- [x] A press on a track's line while something is playing asks first ("Keep playing", "Add to queue", "Play instead"; for the song that is playing, "Start again"). Nothing playing, or paused: it plays at once. Next, previous and the end of a track never ask; nor does "play" on an album's card. Checked in headless Chromium with real sound files (`server-cpp/build/check-askplay.cjs`, `check-bare-queue.cjs`). [ ] Not tried on a phone itself; a video started from its own viewer does not ask
- [x] Groups in the file list are marks that run on and wrap (`#name 4`), not a line each; one that is pressed lists what is in it under the marks, one at a time. Naming a group offers the groups there are as marks under the name (five, the latest first, narrowed by what is typed; the browser's own list of suggestions is gone, as a phone could not be counted on to show it); a name in use turns "save" into "add to it". Checked in headless Chromium, both widths (`server-cpp/build/check-groups.cjs`) (7 October 2026)
- [x] A locked folder and finding: the find box already left out its files, lines and notes while it is locked (checked: names, titles, lines, notes, a book, a folder with no front page; `server-cpp/build/check-locksearch.cjs`). Two places still named what is inside and no longer do: "Latest searches" on the front page (the words and the file opened from them) and the list of a group's items. [ ] The server's own answer to `/api/search` still holds lines from a locked folder (the reader drops them): the lock is the reader's, not the server's (7 October 2026)
- [x] A folder is uploaded under a name of its own: the upload dialog has "Name in the hub", with the folder's name on its disk offered first (one box per folder when several are uploaded). A name already in use is said to be, since the files would join that folder. The front page made for it takes the new name, and "update…" no longer asks about the differing name for the folder it was uploaded from. Checked in headless Chromium through the folder chooser's input (`server-cpp/build/check-uploadname.cjs`); the several-folders dialog and "update…" after a rename were not run. [ ] Renaming a folder that is already in the hub needs the server (7 October 2026)
- [x] A locked folder stays in the file list where it was: one line under its name, marked "locked", under the same kind as before (its kind is still told from what is in it, which was what moved it to "Books and documents" before); pressing it asks for the password. One inside an open folder is a line there. Nothing in it is named. The cards on the front page keep their kind the same way (`server-cpp/build/check-locknav.cjs`) (8 October 2026)
- [x] A folder with no front page has "update…", "lock…" and "remove folder…" under the page made for it (a gallery, a music page, a page of cards), as a front page has; not the inbox (`server-cpp/build/check-galleryacts.cjs`)
- [x] Typing the password opens the one folder it was typed for; the others, though they have the same password, stay locked until each is opened (`server-cpp/build/check-unlockone.cjs`) (8 October 2026)
- [x] Every page of cards has the size slider (the front page's folders and a folder's cards had none, and were resized all the same from a gallery); a page shows one at a time, and all say the one size (`server-cpp/build/check-slider.cjs`)
- [x] A password asked for no longer fills the find box: a browser that keeps passwords took the find box for the name that goes with the password. Each password box now has a name box of its own, out of sight. [ ] Not checked: it needs a browser with a kept password, which the test browser has not; a browser that already kept one under the old name may fill the find box once more
- [x] "lock now" is also under the title of an open locked folder's page (its front page, or the page made for it), not only among the buttons at the foot; on the page of a folder inside a locked one it names the folder that is locked (`server-cpp/build/check-locktop.cjs`). [ ] Locking from a gallery goes to the workspace's front page, not to the folder's "is locked" page (8 October 2026)
- [x] "Save note" over the right end of the note box, on a phone and on any touch screen: until now Enter was the only way to save, and a phone's keyboard cannot be counted on to send it. On a phone the box's lower corners are rounder (40px), after the phone's own. Saved in headless Chromium at phone width on a page of each kind (markdown, source, PDF, picture, video, sound file). [ ] Not tried on a phone itself (7 October 2026)
- Checked in headless Chromium, desktop and phone width, on a scratch workspace (`server-cpp/build/check-tabs.cjs`). [ ] Not tried on a phone itself; a double tap may or may not arrive there as a double click

**Saved links (4 October 2026)**
- [x] A filter by the entries a JSON file's items have (thumbnail, video, webm, picture, sound, page, linked page, source page); `.webm` is a kind apart from video; the words filter looks in every address of a card, not only its name; an address with a media type anywhere in it (`….mp4/?rnd=1`) is direct media
- [x] The gallery viewer's bar has the exact address of what it shows, and every address of that item listed under the bar
- [x] No play button over a thumbnail clip that is already playing; an `.mp4` saved as a thumbnail is the video itself
- [x] Only an address that is a media file by its type becomes a card; a web page saved as a thumbnail or as direct media is listed as a page
- [ ] Media addresses with no file type in them (some sites' thumbnails) now count as pages: decide per site if any should be let through
- [ ] `.m3u8` streams are pages (only Safari plays them by itself)
- [ ] None of it looked at in a browser

**Front page**
- [x] Recent list: latest highlights and annotations, each showing its document, linking to the spot (a box in the main front page's corner; not yet looked at in a browser)

**Open questions**
- How to anchor a highlight in EPUB and PDF so it survives re-opening (today's notes anchor by quoted text plus heading, which only suits markdown)
- (Settled for markdown: a highlight is a note with a quote, a type and no text yet; same file, `notes/notes.json`)

## Accessibility (autism / ADHD study aid)

- [x] Sidebar can be tucked away; returns on hovering or clicking the left edge
- [x] Reading focus mode (fades everything but the block being read), roomy text, text size, progress bar
- [x] Thick keyboard focus outline; file rows and tabs reachable with Tab and Enter
- [ ] Keyboard shortcuts (toggle sidebar, focus mode, next/previous heading)
- [ ] Check every theme's contrast; Eva and Triple-M muted text has not been measured
- [ ] Screen-reader pass (labels on grips, live region when a note is saved). [x] The saved line is a live region; PDF pages carry their text
- [x] Two reading typefaces beside the serif and the sans, in the settings' typeface menu: Atkinson Hyperlegible and OpenDyslexic (SIL Open Font License, from @fontsource, served by the hub; a book's page takes them too; 9 October 2026). [ ] A line-by-line reading ruler
- [x] Notes counted in the margin beside each paragraph that has notes written on it (replies included), in documents and on a book's pages; pressing the number opens the notes at them (an idea from `grounds-cc`; 9 October 2026)
- [x] A book's next page is read ahead while the one before is shown, so turning to it does not wait on the hub (`grounds-cc`'s idea; it shows on books with long chapters, which the engine's few cached blocks do not hold)
- [x] Covers shown small (a tab's, a page's corner, a folder's line and card) are read once and kept small for the visit: they were read whole again on every page turned and every redraw of the file list
- [ ] Bookmarks that are not highlights (`grounds-cc`): not built; "where was I" and the kept reading places cover most of it
- [x] A document has one tab at most: pressing it, its +, or "side" goes to the tab it has, in either pane (a book's tab is turned to the page), and never takes the place of another tab (9 October 2026). Checked in headless Chromium, computer and phone; in the browser suite
- [x] Names too long for the hub's system (Windows: 259 characters for the whole path) are shortened on upload instead of refused, the same way each time, and listed by the name given (9 October 2026). [ ] Not yet built on Windows. [ ] Windows' own long paths (manifest and registry), if a test there shows every file call honours them
- [x] The file list opens short every time: only the way to the folder being read in, the rest of each folder on the way behind "Show N more" (9 October 2026). Checked in headless Chromium, computer and phone. [ ] On a computer, where the sidebar stays open, it is shortened only when the reader starts and when the sidebar is brought back or peeked at, not each time something else is opened
- [ ] Session aids: "where I stopped" bookmark per document, optional timer. [x] "Where was I": the last place read and the last note, on the main front page and, coming back after two hours or more, in a card that closes by itself (9 October 2026)
- [x] The tab bar's back button remembers places (a document, its section, how far down) and keeps at most two per document, the first and the latest, so back crosses documents instead of walking through every section of one (board branch). Holding it down lists the latest opened

## The C++ server (branch `c-server`, folder `server-cpp/`)

Goal: serve `index.html` and the documents from one small C++ server on a computer (macOS, Windows) or a Raspberry Pi. (It was also meant for an ESP32 board, retired on 19 October 2026.) The Node server it was modelled on is gone (3 October 2026).

Done:
- [x] API written down as the contract: `server-cpp/API.md`
- [x] Desktop server `hubd` (C++17, POSIX sockets, cJSON): pages, files, document list, settings, front page, notes and highlights, folder upload into the workspace, live reload by polling
- [x] `test/contract.sh`: 144 requests, answers compared with `test/expected.txt`, recorded when both servers answered identically
- [x] `make check` build with memory-error detection; clean on the contract test and on malformed requests
- [x] `make test-own` (`npm run test:own`, `test:own:win`): the tests on a copy of the server built apart, `build/hubd-own`, so the hub can stay running (Windows will not replace a running `hubd.exe`). [ ] `npm test` still tests the old program without saying so when the build fails at the link. [ ] Three answers (a note with `ü` and `ï` in it) differ when the tests are started from Git Bash and not from PowerShell
- [x] Device profiles (desktop / small) picked at start-up, with caching of the page, scripts and document list
- [x] Write-up: `docs/08-server-migration/node-to-cpp-server.md`

Still to do:
- [x] Upload as its own workspace, and switching workspaces
- [x] Send and receive files in pieces instead of reading them whole
- [x] HTTP Range requests, so video can be played and a large PDF fetched a piece at a time. [ ] Cache headers: everything is still sent whole each time (review, 33)
- [x] Keep connections open between requests
- [x] One address for every other device, `learner-servr.local`, announced by the server itself (19 October; see the top of this file). [ ] One hub on two computers (Windows and the Mac, one running at a time), so a phone keeps the one installed reader: the same state folder on both, and the same `data/` (it is not in git), synced by something outside the hub or served from one place
- [ ] One notes file per document, so a save rewrites a small file
- [ ] Run the page against `hubd` in a browser for a full session (only the API has been compared so far)
- [x] `hub/server.js` deleted. The last commit that has it is `d8d878f`, if it is ever needed for comparison

- [x] 11 October, the reader: a front page made for a workspace that has no `FRONTPAGE.md`, listing what is there; "describe…" on a folder's made page gives it a front page of its own; a spinner while a pane, the list or the reader itself is loading; the sidebar button before the notes button; a new app icon (a star) and the installed app named Art-servr

## Idea: a C/C++ document parser for highlight continuity (EPUB and PDF)

Parse EPUB and PDF into a stable structure of pages / sections / paragraphs with C or C++, so that highlights can be laid back over a document whenever it is uploaded again, and carried across different versions or files of the same document. Looks ahead to several people working on the same group of documents.

- [x] Decide what a highlight's address is: the block (a hash of its letters and digits, and which of the blocks with that hash), the offset in it, the quoted text and the characters on either side. Done for markdown, source files and HTML: `server-cpp/src/anchor.hpp`, `GET /api/blocks`, and "anchors" in `hub/app.js`. The server's block map from markdown source and the page's from the rendered document agree on every block of the 35 sample documents. [ ] Try it in a browser: make two highlights on the same words in one document and reload
- [ ] Give the highlights made before anchors an anchor (they are placed at the first occurrence under their heading until then)
- [ ] Matching between versions: exact paragraph hash first, then nearest-text match for paragraphs that changed; report highlights that could not be placed instead of dropping them
- [ ] Document identity: recognise "the same document" across files (title/author metadata, or overlap of paragraph hashes)
- [ ] Where it runs: compiled to WebAssembly it could run in the browser, which keeps the server a plain file server
- [ ] Per-person highlight files, so two readers of one document do not overwrite each other
- Open question: how this relates to the browser-side EPUB/PDF rendering planned above. One option is the browser renders, the parser only produces the paragraph map used for anchoring

## Project structure

- [ ] Decide whether the hub becomes its own code project (own branch or repo), using this repo's markdown files and folders as example content to develop with
- [ ] Possible front-end rewrite in Preact with no build step, keeping the server as it is
- [ ] Split `server-cpp/src/hub.cpp` (2,100 lines) into routes, auth, store, docs, usage and status (the board's `ARCHITECTURE.md`, in git history, weighed this)

## Carried over from the first brainstorm

- [ ] Notes can be deleted but not edited
- [x] Notes pinned inside HTML documents are highlighted in the page; per-file switch for the page's own scripts
- [ ] Concept map as a home view
- [ ] Interactive visualisations (function arrow diagrams, pigeonhole, truth tables), proof stepper
- [ ] Maths ↔ code side by side per concept
