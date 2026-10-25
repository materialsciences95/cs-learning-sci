# Hub HTTP API

Certificate audit (11 October): see `CERTIFICATE-AUDIT.md`. `/hub-ca.crt` distributes only the public root, intentionally before pairing; its network download requires independent fingerprint verification before trust installation. New roots/issuers are restricted to serverAuth EKU; existing persisted certificates are retained. Incomplete existing authority state now stops startup instead of silently rotating identity. Pairing code generation remains behind authenticated `/api/pair/code`. RNG failure in code generation returns 503.


Browser reload notices compare the bytes and Content-Security-Policy when an asset's tag changes; a timestamp change alone does not announce a new reader.

One name, 19 October 2026: other devices reach the hub at `https://learner-servr.local:<port>`, announced on the home network; an authority made from now on vouches for that name only (see Security, 1 and 2). The ESP32 board and its profiles were retired the same day.

The contract between the page (`hub/index.html`) and whichever server is behind it. `server-cpp/hubd` implements it. `test/contract.sh` sends 260 requests and compares the answers with those recorded in `test/expected.txt` (the first 123 date from when `hubd` and the Node server it replaced answered identically). The page, its scripts and the trust routes are public; everything else needs a paired device (see Security).

All JSON bodies are UTF-8. Errors are `{ "error": "message" }` with a 4xx or 5xx status. Paths are relative to the folder being served, use `/`, and may never contain `..`.

## Pages and files

| Request | Answer |
|---|---|
| `GET /` | `index.html` |
| `GET /app.js`, `/local.js`, `/vault.js` | the page's own scripts |
| `GET /js/<name>.js` | a module of the page's (`hub/js/`): `<name>` is lowercase letters, digits and hyphens only; 404 for anything else, or a name that is not there. |
| `GET /sw.js`, `/manifest.webmanifest`, `/icon-192.png`, `/icon-512.png`, `/apple-touch-icon.png` | the service worker, manifest and icons: they let the page be installed and opened without the server |
| `GET /vendor/marked.js`, `/vendor/highlight.js`, `/vendor/purify.js` | the three libraries the page loads |
| `GET /vendor/pdf.mjs`, `/vendor/pdf.worker.mjs` | PDF.js (its legacy build, `hub/node_modules/pdfjs-dist/legacy/build/`), loaded only when the reader draws a PDF itself. The worker's file is sent with `default-src 'none'; script-src 'self'` |
| `GET /vendor/fonts/<name>.woff2` | the two reading typefaces (`hub/node_modules/@fontsource/atkinson-hyperlegible/files/` and `opendyslexic/files/`, or `vendor/fonts/` beside the page): `atkinson-hyperlegible-latin-` or `-latin-ext-`, or `opendyslexic-latin-`, then `400` or `700`, `-normal` or `-italic`, `.woff2`; and (25 October 2026) the panel themes' faces, regular only: `dotgothic16`, `jersey-10`, `handjet`, `space-grotesk`, `dm-mono`, `space-mono`, `syne-mono` or `ballet`, then `-latin-` or `-latin-ext-`, `400-normal.woff2` (from `@fontsource/<family>/files/`); 404 for anything else (another subset, another weight). Sent as `font/woff2` |
| `GET /vendor/pdfjs/cmaps/<name>.bcmap`, `/vendor/pdfjs/standard_fonts/<name>.pfb` or `.ttf` | what PDF.js needs for some PDFs: a character map (Chinese, Japanese, Korean, older encodings) or one of the standard typefaces a PDF may name without including it. From `hub/node_modules/pdfjs-dist/cmaps/` and `standard_fonts/`, or `vendor/pdfjs/` beside the page. `<name>` is letters, digits, `-` and `_`; 404 for anything else. The page fetches them, not PDF.js's worker |
| `GET /vendor/marginalia/manifest.json` | the document engine's manifest (`hub/node_modules/marginalia-engine/dist/manifest.json`, or `vendor/marginalia/manifest.json` beside the page, in which case all of the engine is taken from beside the page): `{ name, version, files, ocr }`. The page reads its `version` and loads the engine from the path below |
| `GET /vendor/marginalia/<version>/<file>` | a file of the document engine, at the version the manifest names: one of its `files`, less its `ocr` part (`src/engine.hpp`): its modules (`index.js`, `anchor.js`, `html.js`, `selection.js`, `themes.js`, …), `ui.css` and `wasm/marginalia_wasm.js`, `wasm/marginalia_wasm_bg.wasm`. 404 for another version, a file not listed, the OCR part, and anything else in the package (its Node entry, type declarations, docs, the manifest under a version). A name in the list that is not a plain relative path ending in `.js`, `.css` or `.wasm` is never served. `worker.js` is sent with `default-src 'none'; script-src 'self' 'wasm-unsafe-eval'; connect-src 'self'` (it compiles the WebAssembly, and reads a file on this server by range requests for `engine.open({ url })`), `recolor-worker.js` with `default-src 'none'; script-src 'self'`. The manifest is read again when it changes on disk (an `npm install` of another version) |
| `GET /raw/<path>` | the file as it is on disk, with a content type from its extension. 404 if missing |
| `GET /api/doc?path=<path>` | the text of a markdown, HTML or source file. 404 if missing or not a readable type |
| `GET /api/sha256?path=<path>` | `{ "path", "size", "sha256" }`: the file's SHA-256 (64 lowercase hex digits), which the document engine knows a file by (a note's `mg.doc`). Worked out by reading the whole file, then kept while the file's size and time stay the same (for the last 64 files asked about). 404 for anything that is not a file in the workspace: a folder, a path into a book, a hidden name, an escape |
| `GET /api/blocks?path=<path>` | `{ "blocks": [{ "hash", "nth", "len" }] }`: the document as a row of blocks (paragraph, heading, list item, table cell, block of code), in order. `hash` is FNV-1a (64 bits, 16 hex digits) of the block's text with everything but letters and digits removed and ASCII letters lowered; `nth` counts earlier blocks with the same hash; `len` is the folded text's length in bytes. Blocks with no letters or digits are left out. A source file is one block. 404 as for `/api/doc`; 413 for a file too large to hold in memory (16 MB on a computer, 4 MB on a Raspberry Pi: `most_held` in the profile). See the document engine's `marginalia-anchor.hpp` |

## Pages that may run their own scripts

`hub.json` may hold `"scripts": ["folder/page.html"]`: HTML pages, by exact path, that are small programs of the user's own. `GET /raw/<such a page>` is answered with a policy that allows its inline scripts, files picked or dropped into it, and pictures, media and connections over `https:`, inside a sandbox without `allow-same-origin`. `GET /api/config` passes the list through, and the reader frames such a page to match; `PUT /api/config` does not write it.

A page that holds, inline, a script the hub trusts may run that script and nothing else: the player of a song exported from Chordbook (built in: `TRUSTED_SCRIPTS` in `hub.cpp`), and any named under `"trustedScripts"` in `hub.json`, each `"sha256-<base64 of 32 bytes>"` as a content policy writes it (anything else in the list is ignored; `PUT /api/config` does not write it). A script's hash is the SHA-256 of what is between `<script …>` and `</script>` (tags in any case), its line ends read as LF; pages over 8 MB are not looked through. `GET /raw/<such a page>` is answered with `sandbox allow-scripts allow-downloads allow-modals; default-src 'none'; script-src '<each trusted hash the page holds>'; style-src 'unsafe-inline'; img-src data: blob:; media-src data: blob:; font-src data:; connect-src 'none'; base-uri 'none'; form-action 'none'; frame-ancestors 'self'`. Every other file under `/raw/` keeps the policy with no scripts. A query (`?app=1`, `&keep=1`: what the reader adds so its service worker keeps such a page) changes nothing in the answer.

The reader tells such pages (either kind) by the policy: a page whose frame has no document it can reach is asked for its first byte (`Range: bytes=0-0`), and the sandbox in `Content-Security-Policy` read; one without `allow-same-origin` is framed again to run, apart from the reader. Keeping a file reads the same header.

## Files of saved links

A `.txt`, `.json`, `.jsonl`, `.ndjson` or `.csv` file is listed (with `"links": true`) only if an `https://` address is found in its first 64 KB; a browser's bookmark export (`.html` beginning `NETSCAPE-Bookmark-file`) is listed with `"links": true` as well.

| Request | Answer |
|---|---|
| `GET /api/links?path=<file>` | `{ "items": [{ "title", "thumb", "preview", "page", "media": [{ "url", "kind" }] }], "more" }`: what is saved in the file, all of it. In JSON, an item is any object with `thumbnailUrl` or `directMedia` (and `title`, `mediaPage`, `sourcePage` if there); the older names `mediaUrl`, `directUrls`, `ytDlpUrls`, `linkUrl`, `postUrl` are read the same way, and upper and lower case are not told apart. `media` is what `directMedia` lists (a list, or one address); a `thumbnailUrl` that is a picture is `thumb`; one that is a clip is `preview` (a moving thumbnail) when there is direct media, and is itself the media when there is none; `page` is `mediaPage`, or `sourcePage` if there is none; in a bookmark export, each `<a href>`; otherwise, and in JSON with no such objects, each `https://` address once. `kind` is `video` or `audio`, told from the address's ending (the kinds of file a browser shows or plays: `.jpg .jpeg .jfif .png .apng .gif .webp .avif .bmp .svg .ico`; `.mp4 .m4v .webm .mov .ogv .mkv`; `.mp3 .m4a .aac .ogg .oga .opus .wav .flac .weba`) or from `format=`, `fm=` or `mime=` in it. The type need not be at the very end: a slash after it is ignored (`…/394826.mp4/`), and failing all that, a media type anywhere after the site's name counts (`…/clip.mp4/play`, `…?file=clip.mp4&x=1`), video looked for first. An address that is none of these is a page, under whichever name it was saved (a `thumbnailUrl` or a `directMedia` entry that is a web page is not drawn or played: it becomes the item's `page` if it has none, and an item with nothing but pages goes in the table of pages, not the grid). Only `https:` addresses are kept |
| `GET /cards/<file>` | a gallery made from the same items, as one page: a grid of cards for what is a picture, a video or sound, shown 60 at a time, each opening a viewer with an arrow to the one before and after and a reel of those nearby; under the grid, a table (name, site, address) of the items that are only pages, sorted by site; at the side, a list of everything in the file, each line a way to that item. The page has filters of its own (a kind; one of the entries an item of a JSON file has, "thumbnail", "video", "webm" (a `.webm` clip is named apart from other video, in the kinds too), "picture", "sound", "page", "linked page" or "source page", the list offering those the file has; and words in the name or in any of the item's addresses), worked by its script. A `thumbnailUrl` that is a video file other than a `.webm` (an `.mp4`, say) is taken for the video itself, not a thumbnail. The viewer's bar has the exact address of what it shows (the video, else the picture, else the sound) as a link, and under the bar every address the item groups, the one on show marked. `?item=<n>` (the item's place in the file, as `/api/search` gives it) makes the page open at that item's card, or its row in the table of pages: the server writes that card's or row's id on `<body data-at>` and the page's script goes there; nothing else of the request is put in the page. `?rev=1` turns the order round (last in the file first; the table of pages too). `?order=` is the cards' order otherwise: `name`, `name-desc`, `kind`, `kind-desc` or `shuffle` (anything else is the file's), made by the page's script. The page's labelled "Order" menu offers all of them (as in the file, either way round; name A to Z and Z to A; kind either way; shuffled), with the one in use chosen; choosing one tells the reader, by `postMessage({ cardsOrder })`, which remembers it and, to turn the file's order round or back, loads the page again (the page itself may not ask the server for anything). Before 25 October 2026 there were three buttons, sort, shuffle and reverse, with `postMessage({ cardsReversed })`. `?size=` (70 to 420) is how wide a card starts; the page tells the reader, by `postMessage({ cardSize })`, when its slider is moved. `?paper=&shade=&ink=&muted=&rule=&accent=` (six hex digits each) give it the reader's colours; anything else is ignored. Sent with a policy that allows pictures over `https:` and `data:` (the browser's own player draws its buttons from `data:` pictures) and media over `https:`, and one script: the server's own, named by a nonce made for each answer (it stops what is playing when the viewer moves on, starts a `.webm` clip when it is come to, plays the clips in the grid silently while they are in sight, has a video with no picture of its own show its first frame once it is in sight, puts a play button on each card with a video (not on one whose thumbnail is a clip already playing), which plays it in the card, one at a time, and gives the arrow keys their use). The size slider and page buttons stay at the top while the grid scrolls. The sandbox has no `allow-same-origin`; the reader shows the page in a frame |

404 for a file of another kind, a hidden name, or none; 413 for a file larger than is held in memory at once. See `src/links.hpp`.

## Books (EPUB)

An `.epub` file is listed as a folder of its pages, in reading order: each page is a document whose path goes into the book, `shelf/book.epub/OEBPS/text/ch1.xhtml`, with `group` the book's path and `title` the page's name in the book's table of contents (the file's own name for a page the contents leave out). Such a path works wherever a document's path does:

| Request | Answer |
|---|---|
| `GET /raw/<book.epub>/<path inside>` | that file of the book, whole (no `Range`), with its type (`application/xhtml+xml` for a page) and the same content policy as any `/raw/` file. Pictures, styles and fonts beside a page are found this way |
| `GET /api/doc?path=<book.epub>/<page>` | the page's text; 404 for anything that is not a page |
| `GET /api/blocks?path=<book.epub>/<page>` | the page's blocks |
| `GET /raw/<book.epub>` | the book's file itself, with `Range` as for any file: the reader's engine worker reads a book this way, a piece at a time (the end of the zip, its directory, then each chapter as it is drawn) |

404 if the book or the file in it is missing; 413 if the file is larger than is held in memory at once (16 MB on a computer, 4 MB on a Raspberry Pi); 500 if the zip is damaged or uses what is not handled (zip64, encryption, a method other than stored or deflate). Each entry is checked against the size and CRC the zip records. A book whose pages cannot be found is not listed. Books are not searched by `/api/search`. See `src/zip.hpp` (the zip reader and inflate) and `src/epub.hpp`.

## Search

`GET /api/search?q=<words>` → `[{ "path", "line", "text" }]`: lines containing the words, in the documents that can be read as text. A file of saved links (what `/api/docs` marks `links`) is searched by its items instead, as `/api/links` gives them: a hit there is `{ "path", "item", "text" }`, where `item` is the item's place in the file (from 0) and `text` its name and the address the words are in; the words are looked for in the item's name and in each of its addresses. `/cards/<file>?item=<n>` opens at that item. Such a file is read whole (up to what is held in memory at once), and read through for its items only if the words are in it. Letter case is ignored. At most 3 lines per document and 60 in all; `text` is the part of the line around the match. Hidden files, `notes/` and anything on the ignore list are not searched. 400 unless `q` is 2 to 100 characters. Every document is read for each search, so the reader waits for a pause in typing before asking. Each is searched in its first 2 MB; there, too, the documents of a folder are searched in the order the card keeps them rather than by name, so that a folder of thousands of names need not be held to sort.

## Listing

`GET /api/docs` → array, in display order (folders walked in natural name order):

```json
{ "path": "a/1-doc.md", "group": "a", "title": "First", "side": false, "front": false, "changed": 1759570000 }
```

`changed` is when the file was last changed, in seconds since 1970 (each page of a book carries the book file's): the reader lists the added folders with the one most recently added to first, puts what changed lately first among what is found, and shows what reached the hub in the last two weeks in the Inbox.

A page of a book also has `bookTitle`, the book's own title, when the book gives one: the reader puts it after the page's name wherever the page is named away from its book.

A file the hub saved under a shorter name (see `POST /api/upload`), and each page of such a book, also has `asked`: the path it was given. Its `title`, where it would be the file's name, is the name it was given. The reader shows folders and books by those names too.

`title` is the first `# Heading` (markdown), `<title>` (HTML), or the file name. Pictures, video, sound and PDFs are listed by their file names.

A markdown file may start with **front matter** (25 October 2026): a first line of `---`, YAML, and a line of `---` or `...` that starts within the first 64 KB (`read_front` in `src/hub.cpp`; one never closed is not front matter, only a rule). The reader does not show it. From it the server takes `title`, the file's title when it has no `# Heading` (its lines are not looked at for one, so a YAML comment is no heading), and `tags`, listed on the document as `"tags": ["linear-algebra", "ch-6:eigen"]` (left out when there are none): written `tags: [a, "b c"]`, `tags: a, b` or as a `- a` line each under `tags:`; each trimmed, any `#` before it and quotes round it taken off, its spaces made `-` (so `#name` finds it); one with a control character or over 60 bytes left out, as is one seen already, and 32 at most to a file. As case is written; the reader compares them in lower case. They are read in the same pass as the title and kept with it in the list's cache of titles, so they cost nothing more while a file is unchanged. Clips exported from Focus Aid are written so (`klyle-11/focus-aidd`, `docs/hub-clip-export.md`). Tested by `test/contract.sh` (the fixture's `fm/`: each way of writing a list, a title from front matter, a comment that is not a title, a first rule that is no front matter, Windows line ends). `/api/blocks` and the search still read the whole file, front matter included. Hidden files, `node_modules`, `notes/`, the server's own folder and anything matching `ignore` are left out.

## Settings

`GET /api/config` →

```json
{ "title": "…", "side": ["references.md"], "ignore": ["CLAUDE.md"],
  "highlights": [{ "id": "important", "name": "Important", "color": "#fbeeb0" }],
  "front": "FRONTPAGE.md", "root": "/absolute/folder", "workspace": "30a2ef1aca04838b" }
```

`front` is `null` when there is no `FRONTPAGE.md`. When there is one, `title` is its first heading. `workspace` names the workspace that is open: 16 hex digits, a hash of its folder (see "Which workspace a page shows").

`PUT /api/config` with any of `{ "title": "…", "highlights": [...] }` → the new config. A title is trimmed and its whitespace collapsed; with a front page it rewrites that file's heading, otherwise it is stored in `hub.json`. Highlight types without an `id` or a `#rrggbb` colour are dropped; an empty name becomes `Untitled`.

`GET /api/hubs` → `[{ "name": "Desktop", "url": "https://192.168.1.20:4321" }]`: other hubs the reader may connect to. `PUT /api/hubs` with `{ "hubs": [ … ] }` replaces the list (at most 12) and answers with it. Each `url` is cut down to its origin (scheme and host in lower case, the port unless it is the usual one, nothing after it); entries with no name, with an address that is not `http(s)`, or repeating an address are dropped. Kept in `hubs.json` in the state folder, not in the workspace: it is about this server, not about a folder. The server never contacts these hubs itself; the list only says what the page may talk to and what the reader offers.

`PUT /api/config` also takes `"look"`: how the reader looks, as the device that last changed it left it (`{ "theme": "lime-dark", "font": "sans", "fs": 20, "roomy": true }` and the like). The whole object is replaced. Up to 12 values are kept: names of 1 to 20 letters, digits and hyphens; text of up to 40 such characters (or empty), numbers, and true or false. Anything else is dropped. `GET /api/config` gives it back as it was stored; the reader uses it only on a device that has no choice of its own yet.

`PUT /api/config` also takes `"code"`: the folders the reader treats as codebases, as chosen when each was added (it lists them under Code). Folder paths of the workspace, cleaned as any path is, each once, up to 500; the whole list is replaced.

`PUT /api/config` also takes `"tags"`: the tags ("#name"), kept here so every device has the same ones: `[{ "tag", "ts", "items": [{ "label", "target" }] }]`, where `target` is the address of what the item is (a file, a heading, a note or highlight, a folder ending in `/`). Text only, without control characters: a tag up to 60 bytes, a label 200, a target 1000; up to 200 tags of up to 2000 items. A tag with no usable name and an item with no usable target are left out; the whole list is replaced. Each device keeps a copy for when the hub is out of reach, and sends its changes made meanwhile once it answers. They were `"groups"` until 24 October 2026 (the reader called them "groups" too): a body with `"groups"` and no `"tags"` is read the same, and the file is written with `"tags"` only, `"groups"` taken out of it. `GET /api/config` answers a file that still has `"groups"` (written before then, not written since) under both names, so a reader of either age sees them; after the first write only `"tags"` is there. Tested by `test/contract.sh` ("set tags", "set tags, old name", and the fixture's `hub.json` with the old name).

`PUT /api/config` also takes `"collections"` (24 October 2026; `TODO.md`, "Collections over the uploads"): the user's own folders in the reader, kept here so every device has the same ones: `[{ "id", "name", "parent", "ts", "items": [{ "target", "ts" }] }]`. `id` is 1 to 40 letters, digits, `_` or `-`; `name` is text without control characters, up to 100 bytes; `parent` the id of the collection it is in, or absent at the top; `ts` when it was last added to; each item's `target` the address of what it is (a file's path, a folder's ending in `/`, `#tag`, or `collection:<id>`, up to 1000 bytes: a reference, never a copy) and `ts` when it was put there. Up to 500 collections and 20,000 items in all. A collection with a bad id or name, or an id seen already, is left out, as is an item with no usable target; a parent that names no collection, the collection itself, or one that leads back to it (a loop) is dropped, so the parents always form a tree. The whole list is replaced; the server reads nothing in it beyond this, and `GET /api/config` gives it back as stored. Tested by `test/contract.sh` ("set collections", "collections kept").

`PUT /api/config` also takes `"alike"` (24 October 2026; the reader's sets of versions and copies of one document, `TODO.md`, "Collections over the uploads", step 7): what the user said of them, `{ "same": [[path, …]], "apart": [[a, b]] }`: lists of paths that are versions of one document whatever their names say, and pairs that are not. Paths as text without control characters, up to 1000 bytes, 2 to 50 to a list, up to 500 lists under each name; a list with fewer than two usable paths is left out, other keys ignored. The whole object is replaced; the server reads nothing in it. Tested by "set alike".

`PUT /api/config` also takes `"frontPics"` (25 October 2026): the main front page's pictures, up to five paths of pictures in the workspace, in the order shown; text without control characters, up to 1000 bytes each; anything else in the list left out, the rest beyond five dropped. The whole list is replaced; the server does not look the paths up (the reader leaves out one no longer there). Tested by "set front pictures".

The source files listed and read as code are those with the extensions in `CODE_EXT` (`src/hub.cpp`: C and C++, Python, JavaScript and TypeScript, Rust, Go, Java and Kotlin, Swift, Ruby, PHP, C#, shell, SQL, styles, YAML, TOML and some forty more), and `Makefile`, `Dockerfile` and `CMakeLists.txt`.

`PUT /api/config` also takes `"locks"`: `{ "some/folder": { "salt": "…", "hash": "…" }, "other": {} }`, the folders the reader asks a password for. The whole set is replaced. `salt` and `hash` are base64 (up to 64 and 128 characters); an entry without both is kept as `{}`, a lock whose password is still to be chosen. Folder names that try to leave the workspace are dropped. The server only stores these: the reader does the asking, and the files are stored as they are.

`DELETE /api/folder?path=some/folder` → `{ "removed": "some/folder", "undo": "…" }`. Takes the folder out of the workspace, and any lock on it or inside it, for every device. It is not deleted: it is moved into `.removed/` in the workspace (a hidden name, so it is not listed, watched or served), where it is kept until it is put back or let go. 400 if it is not a folder in the workspace, tries to leave it, or is `notes`. If it cannot be moved (another disk), it is deleted as before, and the answer has no `undo`.

`GET /api/removed` → `[{ "undo", "from", "at", "size", "locked" }]`: what was removed and is still kept, oldest first. `locked` says it had a lock, so the reader does not name it. A folder is let go (deleted) seven days after it was removed, and sooner, oldest first, when something being saved (a note, an upload) would not otherwise fit in the storage limit or on the disk.

`POST /api/folder/restore` with `{ "undo": "…" }` → `{ "restored": "some/folder" }`: puts it back where it was, with the locks it had (a lock set on that path since is kept). 404 `nothing removed by that name`; 409 `something by that name is there now`.

`DELETE /api/removed?undo=…` → `{ "undo", "letGo": true }`: lets one go now, for good. 404 as above.

`DELETE /api/file?path=some/file.md` → `{ "removed": "some/file.md", "undo": "…" }` (24 October 2026): one file taken out of the workspace as a folder is (an exact copy of another, say): moved into `.removed/<undo>/<its name>`, listed by `GET /api/removed` (`from` the file's path, `locked` false), put back by `POST /api/folder/restore` with its `undo`, let go after seven days or sooner as a folder is. 400 `no such file` for anything that is not a file of the workspace's own: a folder, a path into a book, a hidden name, `notes`, `hub.json`, a `FRONTPAGE.md`, the page's folder, a link out, a file inside a folder served where it is. If it cannot be moved (another disk) it is deleted and the answer has no `undo`. Tested by "remove file" and the lines after it.

`PUT /api/front` with `{ "markdown": "…" }` → the new config. Writes `FRONTPAGE.md`. 400 without `markdown`. With `"folder": "some/folder"` it writes that folder's own `FRONTPAGE.md` instead; 400 if the folder does not exist or the path tries to leave the workspace.

## Notes and highlights

Stored in `notes/notes.json`. Before each write, what the file held is kept beside it under hidden names: `notes/.notes.prev.json` (the version just before) and `notes/.notes.<day>.json` (the first version of each of the last seven days). `hub.json` likewise keeps `.hub.prev.json`. None of them is listed or served; to undo a change that went wrong, copy one back.

```json
{ "id": "…", "doc": "a/1-doc.md", "heading": "slug", "headingText": "Heading",
  "quote": "pinned text or empty", "type": "highlight type id or empty", "text": "the note or empty",
  "ts": "2026-10-03T04:30:15.022Z", "status": "highlight | open | answered" }
```

A note may also carry `replyTo` (the id of the note it answers: a reply written in the reader) and `stamps` (`{ "text", "type", "place" }`: when each of those parts was last changed, see below). Claude's own answers to a note are `reply`, `replyDoc` and `replyTs`, written into the file, not sent through these requests.

**Stamps.** The page sends `at` with each new note and each change: a hybrid logical clock, `"0001760000000000-0002-k3x9a1"` (16 digits of milliseconds, 4 of a counter, then 1 to 16 lowercase letters and digits naming the device). The device takes the later of its own clock and the latest stamp it has seen on the notes, so stamps compare as text in the order the changes were made, even from a device whose clock is behind. A malformed `at` is ignored.

| Request | Answer |
|---|---|
| `GET /api/notes` | all notes. 500 if `notes.json` is there but cannot be read as a list (see below) |
| `POST /api/notes` | body needs `doc` and one of `text`, `quote`, `media`. Returns the new note. `status` is `open` with text, `highlight` without. `replyTo`, if sent, must be 1 to 40 letters, digits, `_` or `-` (400 `replyTo is not a note's id` otherwise); it is stored as sent, whether or not that note exists. With a valid `at`, the note's three `stamps` are set to it. An `anchor` object is kept if its `block` is hex (at most 32 digits): `{ block, nth, start, before, after, prev, next }`, numbers floored and not negative, `before` and `after` at most 200 bytes, `prev` and `next` (the first hex digits of the neighbouring blocks' hashes, which tell copies of one paragraph apart) kept only if hex, at most 32 digits; other keys in it are dropped, and an anchor that is not usable is left off. A highlight on a PDF's page carries `mg` instead, and one on a page of a book may carry both: `mg` is `{ doc, anchor }`, `doc` the file's SHA-256 (64 hex digits) and `anchor` what the document engine made: `{ unit, unitIndex, quote: { exact, prefix, suffix }, position: { start, end }, cfi, rects: [{ x0, x1, y0, y1 }] }`. It is kept if `doc` is such a hash, `unit` is at most 200 bytes and `quote.exact` at most 20000; `prefix`, `suffix` and `cfi` at most 2000 each, at most 2000 boxes, other keys dropped. The server reads nothing in it. A note or highlight on a sound or video file carries `media`: `{ t, end, src }`, seconds from the file's start, kept to the millisecond. It is kept if `t` is a number from 0 to under 10,000,000; `end`, which makes it a stretch, only if it is such a number after `t`; `src`, where the video is on the web (a note made there with the browser extension, `EXTENSION.md`, and brought onto the file), only if it is an `https://` address of at most 2,000 visible ASCII characters, and it is never fetched; other keys dropped. `headingText` is then the time as the reader shows it (`12:34`, `12:34–13:10`) and `heading` is empty |
| `PUT /api/notes/<id>` | updates any of `text`, `quote`, `heading`, `headingText`, `type`, `anchor`, `mg`, `media`; other keys are ignored. A new `quote` sent without an `anchor` removes the old anchor, which was for the old quote; the same holds for `mg`. `media` is replaced only by another that is usable: a new `quote` leaves it as it is. A highlight that gains text becomes `open`. With a valid `at`, each part the change touches is changed only if `at` is later than that part's stamp, which then becomes `at`: `text`; `type`; and the place (`quote`, `heading`, `headingText`, `anchor`, `mg`, `media`, together). An older change is dropped part by part, and the answer is the note as it now stands. A change without `at` (a page from before stamps) is applied as it always was and leaves the stamps alone. 404 for an unknown id |
| `DELETE /api/notes/<id>` | `{ "ok": true }`, or 404 |
| `POST /api/notes/carry` | `{ "to": "<path>", "notes": [{ "id", "quote", "anchor"?, "heading"?, "headingText"?, "placed", "quoteFrom"? }] }` → the copies, in order (25 October 2026; notes carried to another version of their document). The page says where each goes (`hub/js/carry.js`); the server makes each copy from the note as stored: every field of the original (text, type, ts, stamps, status, media, `reply`, `replyDoc`, `replyTs`) but a new `id`, `doc` set to `to`, the place given (`quote`, `heading`, `headingText`, and `anchor` cleaned as for a new note; `mg` dropped, it was the other file's), `placed` (`exact`, `nearby`, `fuzzy`, `heading`, else `lost`), `quoteFrom` where the words differed, and `from: { id, doc, at }`. A reply whose note is carried in the same call has its `replyTo` pointed at that note's copy. The originals are untouched. An id that is no note is left out. 400 `to and notes required` without them, or with more than 500; 507 when storage is full |

If `notes.json` (or `hub.json`) is there but cannot be read or parsed, the server changes nothing and answers 500 `notes.json is damaged and was left as it is; repair or remove it` (or `hub.json …`), rather than treating it as empty and writing a list with only the new change; `GET /api/notes` and `GET /api/config` answer the same, so a reader does not replace its own copy with nothing. A file that cannot be read whole counts as damaged too. Before each save the file as it was is kept beside it (`.notes.prev.json`, and the first of each of the last seven days), copied a piece at a time.

## Folders served where they are

A folder elsewhere on the hub's computer (music, videos, books, a codebase) can be shown in a workspace without being copied into it, so it takes no room on the hub and what changes in it shows at once. The server puts a link to it at the top of the workspace (a symbolic link; on Windows a junction, which any user may make, to a folder on a disk of that computer) and writes it down in `served.json` in the state folder: `{ "folders": [{ "path", "name", "workspace" }] }`, the folder's real path, its name at the top of the workspace, and that workspace's folder; at most 64. A link that leads out of the workspace is followed only into a folder on that list for the workspace that is open (see 7a). The list is in the state folder because nothing that comes over the network may write it: a paired device cannot make the hub show more of the computer than a person at it chose.

- **Read** as any folder of the workspace: listed, searched, watched for changes, and served by `/raw/` (with ranges), `/api/doc`, `/api/blocks`, `/api/sha256`, `/api/links`, books and their pages. `/api/files` answers for a folder inside it, and 404 for the link itself (a served folder has nothing to update).
- **Never written through**: an upload into it, `replace=1` among them, is 400 `bad path`; a front page for it or for a folder inside it, and removing either, 400 `no such folder`. Nothing in it is counted towards the quota.
- `GET /api/config` has `"served": ["Music"]`: the names, at the top of the open workspace, of the folders served so (the reader offers no upload, update, front page or removal on them).
- `GET /api/session` has `"here": true` when the request comes from this computer itself (127.0.0.1) and not from a reader loaded from another hub. Only then may the list be seen or changed.

| Route | Answer |
|---|---|
| `GET /api/served` | `{ "folders": [{ "name", "path", "found" }], "home" }`: the open workspace's. `found` is false while the folder is not there (moved, renamed, a disk not plugged in); its line, and the notes on what is in it, are kept. `home` is the person's own folder, what `~` stands for. 403 `only on the hub's own computer` unless `here` |
| `POST /api/served` `{ "path", "name" }` | serves the folder at `path` (`~` and `~/…` stand for the person's own folder; `\` is read as `/`) under `name`, or under its own name if none is given (with " 2", " 3"… when that is taken). Answers as GET. A folder served already is answered as GET, unchanged. 400 with the reason, said for a person: no such folder; a whole disk (`/`, `C:\`, the top of a share); one of the hub's own folders (the one served, the workspaces, the page's, the state folder), or a folder inside one or holding one; a name that is not one part of a path, is `notes`, or is taken; 64 already; the link could not be made (on Windows, a folder on the network); `served.json` is there but cannot be read as the list (it is left as it is, and nothing is served from it until it is repaired or removed: the same for DELETE). 403 unless `here` |
| `DELETE /api/served?name=<name>` | stops serving it: the link is removed (only if it is a link) and its line taken off the list. The folder, and the notes on what is in it, are untouched. Answers as GET. 404 if nothing is served under that name in the open workspace; 403 unless `here` |

The same at the terminal, with no request at all: `hubd <folder> --add-folder <path> [--name <name>]`, `--remove-folder <name>`, `--folders`, in the workspace the server would open (the one open when it last ran); from `hub/`, `npm run add-folder -- <path> [--name <name>]`, `npm run remove-folder -- <name>`, `npm run folders` (`:win` on Windows). A server that is running reads the list again when the file changes, and sees the link at its next look over the folder. Tested by `test/served.sh`.

## Uploads and workspaces

`POST /api/upload?path=<path>` with the file as the raw body → `{ "saved": true, "root": "…" }`, or `{ "skipped": true }` if the file already exists (not overwritten). A path too long for the system the hub runs on (on Windows, 259 characters for the whole path, the served folder included; elsewhere 255 bytes for a part) is not refused: the longest part is shortened, as often as it takes, to its beginning, `~`, six hex digits made from its whole name, and its extension (`…and Design, with~3fa21c.epub`). The same name always shortens the same way, so the files of a folder whose name is too long stay together, and a second upload of the same file finds the first. The answer then also has `"path"`, what it was saved as, and `"shortened": true`; the name it was given is kept in `.names.json` at the top of the workspace (hidden: not listed or served). 400 `the name is too long for this system` only if even the shortened path would not fit. With `&replace=1` a file that is there is replaced by the body (written beside it first, then put in its place) and the answer has `"replaced": true` as well; a folder of that name is still skipped, and a path with nothing at it is saved as usual. 413 over the server's limit, set by profile (200 MB on a computer, 50 MB on a Raspberry Pi) and given by `GET /api/device` as `maxUpload`, which the page reads. Each piece of an upload must arrive within 30 seconds of the last.

Refused (400), since 29 October 2026: a path into the workspace's `notes` folder or over its `hub.json` (`the hub's own notes and settings are not uploaded over`: those are written by their own requests, which keep an earlier copy; `REVIEW.md` 86), and a path with a control character in any part (`bad path`; 87). Hidden names, `..`, links out and the page's own folder were refused before.

`GET /api/files?path=<folder>` → `[{ "path", "size", "changed" }]`, with `"asked"`, the path it was given, for a file saved under a shorter name: every file under that folder of the workspace (paths from the top of the workspace, sizes in bytes, `changed` in seconds), hidden names and `node_modules` left out. It is what the reader's "update" compares a folder on the device with, so that only what is new or changed is sent, and where a folder's page shown as a table takes each file's size and time from (`fileTable`, once for the folder until the list of documents changes). 400 for a path that leaves the workspace; 404 if it is not a folder. 400 for a path with `..`, a hidden part or `node_modules`, or one longer than the system will open (on Windows, 259 characters for the whole path, the served folder included). 413 over the profile's upload limit (200 MB on a computer).

`GET /api/workspaces` → `[{ "name", "root", "home", "current", "workspace" }]`.

The first entry is "home", the folder the server was started on; the rest are folders in the workspaces folder, in name order ignoring case.

`POST /api/upload?path=<path>&workspace=<name>` puts the file in a workspace of its own instead, made on first use; `root` in the answer is that workspace's folder. The name is reduced to letters, digits, `_`, spaces, dots and hyphens, without leading or trailing dots or spaces; 400 if nothing is left. Storage is measured for that workspace's folder.

`POST /api/workspace` with `{ "root": "…" }` opens that workspace in place of the one that is open, for every device, and answers with the list. 404 `no such workspace` unless `root` is one of the listed ones. The choice is remembered for the next start. Every open page is told on the live-reload line: `data: {"workspace": "<the one now open>"}`.

**Which workspace a page shows.** The page sends `X-Hub-Workspace: <workspace>` (from `GET /api/config`) with every request. If another workspace has been opened since, the request is refused before anything is read or written: 412 `another workspace has been opened on this hub`, with `X-Hub-Workspace: <the one now open>`. So a page left showing one workspace cannot write a note, a front page or a removal into the other. `/api/workspaces`, `/api/workspace` and `/api/events` are exempt, and a request without the header (an older page, a script) is served as before.

The workspaces folder is `workspaces/` beside the page, or what `--workspaces` names. When the page lives inside the folder being served, there is none: uploads with `workspace` get 501.

## Live reload

`GET /api/events` is a server-sent event stream. Each change to a file in the folder sends:

```
data: {"file":"relative/path.md"}
```

The server compares modification times and sizes at an interval set by the device profile, because there is no portable file-change notification.

## Device profile

`GET /api/device` → what the server detected and the limits it chose:

```json
{ "profile": "desktop", "cores": 8, "memoryMB": 8192, "maxUploadMB": 200,
  "watchMs": 500, "maxConnections": 64, "quotaMB": 20480 }
```

`maxUpload` is the upload limit in bytes.

| Profile | Chosen when | Upload limit | Changes found by | Names sorted in | One file held whole, at most | Page files kept in memory | Quota |
|---|---|---|---|---|---|---|---|
| `desktop` | 1 GB of memory or more | 200 MB | looking the folder over every 0.5 s | 8 MB | 16 MB | up to 16 MB in all | 20 GB |
| `small` | under 1 GB (Raspberry Pi Zero class) | 50 MB | looking it over every 1 s | 2 MB | 4 MB | up to 4 MB in all | 8 GB |

The same bounded ways of working run on both profiles; only the numbers differ, the Raspberry Pi's being the tighter. Both:
- keeps the document list until something listed changes, written out as it is made into a file in the served folder's hidden `.hub-cache/` (remade at each start), never held whole in memory, with each file's title kept beside it so the next list reads only the files that changed;
- keeps a running count of what the folder holds rather than measuring it for each request (see Storage);
- sorts a folder's names within its budget: for the list, a larger folder is read again as many times as needed, each pass listing the next run of names in order; search and `/api/files` go through a larger folder in the order the disk keeps it;
- holds at most "one file held whole" of a file it works on whole (a book's page, a file of links, a document mapped for anchors, the part of a file searched), and answers 413 past it;
- shares a page file kept in memory between the answers that send it (never a copy each), and sends one that would take the cache past its bound from disk instead;
- look the folder over for a single sum each turn, and list every file's stamp only when that sum has moved.

`--profile <name>` forces one, which is how the Raspberry Pi's limits are tried on a computer.

## Security

Both servers apply the same rules, in this order, to every request.

**1. Known host names only.** The `Host` header must name this machine: `localhost`, `127.0.0.1`, `learner-servr.local`, the machine's own name and addresses, or a name added with `--allow-host` (`HUB_HOSTS` with `start.sh`). Anything else gets 403 `unknown host name`. This is what defeats DNS rebinding, where a website points its own name at the hub's address.

**One name on the network.** Listening beyond this machine, the server announces `learner-servr.local` by multicast DNS, at each of the machine's addresses on its own interface, through the system's responder (Bonjour on macOS; the DNS Client service on Windows 10 1809 and later, written but not yet tried; on Linux it prints how to name the machine `learner-servr` so avahi announces it instead). It looks at the addresses every 30 seconds and announces again when they change; the system withdraws the name when the server stops. If another device already has the name, start-up says so. A browser keeps a site's cookie, installed app and offline copies under the address it was opened at, so with one name a device stays paired and keeps its reader whatever the machine's IP address. Start-up prints `Every other device: https://learner-servr.local:<port>`.

**2. Encrypted beyond this machine.** Listening on anything but `127.0.0.1` turns HTTPS on. The hub is its own certificate authority: `hubd --make-cert` (or the first start with `--host 0.0.0.0`) writes its certificates to the state folder (`--state`, `HUB_STATE`, default `~/.config/hub`; never inside the served folder). There are three, in a chain:

- `ca.pem`, the authority each device installs once. Its private key signs one thing, the issuer, and is never written to disk.
- `issuer.pem` (key in `issuer-key.pem`), which signs the server's certificates. Both it and the authority carry *name constraints*, marked critical: an authority made since 19 October 2026 may vouch only for `learner-servr.local` (and names under it), and any name given with `--allow-host` when it was made (`issuer.zones`); every IPv4 and IPv6 address is excluded (`0.0.0.0/0`, `::/0`), since a kind of name with nothing permitted would otherwise be unconstrained. Both also carry extended key usage `serverAuth`, so neither can sign for email or software. A certificate for anything else is refused by browsers even though the chain leads to an installed authority: so a copy of the state folder lets someone pose as the hub, at its name, and as nothing else (tested with OpenSSL and Apple's trust evaluation: `test/certificates.mjs`). An authority made before then may vouch for any name under `.local`, `localhost`, the machine's own host names, and the private ranges (127/8, 10/8, 172.16/12, 192.168/16, 169.254/16, 100.64/10); `issuer.zones` without the line `#addresses: none` marks one. It keeps working as it is (it covers `learner-servr.local` too), and start-up and `/trust` say to replace it with `--new-authority` before a device installs it.
- `cert.pem` (key in `key.pem`), the server's certificate followed by the issuer's. It is re-issued when the names it covers change or it nears its end, and devices keep trusting it because the authority stays the same. Under an authority of now it covers `learner-servr.local` alone, so a new IP address changes nothing. A name given with `--allow-host` that the issuer may not vouch for is left out of it and reported at start-up.

`hubd --new-authority` makes a fresh authority (for a further name given with `--allow-host`, or to retire the old one); every device then installs the new one. State folders from before this layout held an authority with no constraints and kept its key (`ca-key.pem`): the first start replaces it, deletes that key, and says to remove the old authority, "Hub local authority", from every device that has it. A request sent in plain HTTP to the HTTPS port from another machine is answered in plain text with a redirect: `/` goes to `/trust`, everything else to the same path at `https://learner-servr.local:<port>` (the address the request named, when the certificate does not cover the name). The trust page, loaded that way, asks the encrypted address for `/api/trust` (an opaque `no-cors` request): if the connection can be made, this device trusts the hub already, and the page goes on to the reader; `/trust?stay` keeps it. From the machine itself (127.0.0.1) plain HTTP is served as it is: that connection never leaves the machine, and browsers treat `http://localhost` as secure, so the hub's own computer needs no authority installed.

| Request (no pairing needed) | Answer |
|---|---|
| `GET /hub-ca.crt` | the authority's certificate, to install on a device |
| `GET /trust` | a page with the steps for each kind of device |
| `GET /api/trust` | `{ "fingerprint": "AA:BB:…", "encrypted": true, "address": "https://learner-servr.local:4321", "scope": "name" }`: `address` when the certificate covers the name; `scope` is `broad` for an authority made before 19 October 2026. Sent with `Cross-Origin-Resource-Policy: cross-origin` (see 5) |

**3. No other website.** A request with an `Origin` that is not this server, or with `Sec-Fetch-Site` other than `same-origin` or `none`, gets 403 `requests from other sites are not allowed`. This covers reading as well as writing. The page and its scripts are exempt (they hold nothing private).

The one exception is a reader that was loaded from another hub and is paired with this one. Such a request is let through when it carries `Authorization: Bearer <id>.<token>`, the token this hub gave that device; a cookie counts for nothing on it, and neither does coming from this machine, because a browser would attach those for any website. `POST /api/pair` is let through as well (the code is the proof), but only from a page on a home network, as another hub's reader is: an origin whose host is `localhost`, a name under `.local`, an address in a range set aside for private networks (IPv4, or IPv6 `fc00::/7` and `fe80::/10`), or a name this hub answers to. From anywhere else: 403 `pairing from that site is not allowed`. The browser's preflight is let through too: `OPTIONS` with `Access-Control-Request-Method` is answered 204 with `Access-Control-Allow-Methods: GET, POST, PUT, DELETE` and `Access-Control-Allow-Headers: Authorization, Content-Type, Range, X-Hub-Workspace`. Answers to such requests carry `Access-Control-Allow-Origin: <that origin>`, `Access-Control-Expose-Headers: X-Hub-Workspace` and `Vary: Origin`. The `Origin` must be a plain `http(s)://host[:port]`.

**4. Paired devices only.** Everything except the page, its scripts, the three trust routes and `POST /api/pair` needs the token of a paired device, sent as the cookie `hub_device_<port>=<id>.<token>` (`HttpOnly`, `SameSite=Strict`, `Secure` over HTTPS). The port is in the name because a browser keeps cookies by host name whatever the port: two hubs on one machine would take each other's cookie, and a plain-HTTP one cannot replace a `Secure` cookie of the same name. The name from before, `hub_device`, is still read when the new one is absent, so a device paired then stays paired; it gets the new name when its cookie is next renewed. A reader loaded from another hub sends the same token as `Authorization: Bearer <id>.<token>` instead (see 3); when it pairs, the answer to `POST /api/pair` carries `"token": "<id>.<token>"` in its body and no cookie. Without a token: 401 `pairing required`. The server stores only a SHA-256 hash of each token, in `devices.json` in the state folder. Requests from this machine itself (127.0.0.1) count as the device `local` and need no token, unless the server was started with `--pair-local` (`HUB_PAIR_LOCAL=1`).

| Request | Answer |
|---|---|
| `POST /api/pair` `{ "code", "name" }` | `{ "device": { "id", "name" } }` and the cookie. 400 without a code; 403 `wrong or expired pairing code`. A code works once, for ten minutes; five wrong tries withdraw it. Wrong tries from another site (see 3) are counted apart: after five of them the code is closed to other sites (403 `too many wrong codes from other sites: make a new code`) but still works from this hub's own page, so a page elsewhere cannot cancel it |
| `GET /api/session` | `{ "device": { "id", "name" }, "local": false, "here": false, "tls": true }`. `here`: the request comes from this computer, from its own page (see "Folders served where they are") |
| `POST /api/pair/code` | `{ "code": "ABCD-EFGH", "minutes": 10 }`: a code for the next device |
| `GET /api/devices` | `[{ "id", "name", "created", "seen", "current" }]` |
| `DELETE /api/devices/<id>` | `{ "ok": true }`; that device is locked out at once. 404 for an unknown id |
| `GET /api/storage` | `{ "used", "quota", "free" }` in bytes (`quota` 0: no limit; `free` is what the disk has free, 0 if unknown) |

With no device paired yet and the server reachable from the network (or `--pair-local`), a first code is printed on the terminal at start-up.

**5. What a browser may do with each answer.** Every answer carries `X-Content-Type-Options: nosniff`, `Referrer-Policy: no-referrer` and `Cross-Origin-Resource-Policy: same-origin` (but `cross-origin` on `/api/trust`, whose answer is public, so the trust page opened over `http://` may ask the `https://` address whether the connection can be made), and a `Content-Security-Policy`:

The page's own files (the page, its scripts, the manifest and icons) carry an `ETag` and `Cache-Control: no-cache`: a browser may keep them, and a request with `If-None-Match` for a file that has not changed is answered `304` with no body and the same headers. The page's own tag (`/`) also changes when the list of other hubs does, since its policy names them: a device that kept the page is then told a newer one is ready. Everything else is `Cache-Control: no-store`.

- the page: scripts from this server only and none inline; pictures, media, styles and fonts from this server only; connections to this server and to the hubs listed in `/api/hubs`, nothing else (the trust page, sent unencrypted, may also connect to `https://learner-servr.local:<port>`); cannot be framed. So a document cannot make the reader run code, and reading never contacts the internet.
- `/raw/…`: `sandbox allow-same-origin allow-scripts` and no script source at all (`default-src 'none'`, no `script-src`), so a saved HTML page or an SVG never runs code; the policy is what forbids it (since 21 October 2026 the sandbox lets scripts be, because WebKit calls the reader's listeners on a frame only if that frame may run scripts: `framesHear` in `hub/app.js`), whether shown in the reader's frame or opened in a tab of its own; pictures, styles and fonts from this server only. (PDFs are sent without it: a browser's PDF viewer does not start in a sandbox.)
- everything else: `default-src 'none'; sandbox`.

**The workspace's name.** `title` in `/api/config` is the front page's heading, else `title` in `hub.json`, else `--title` if the server was started with one, else the folder's name. `address` in `/api/config` is `https://learner-servr.local:<port>` when the server serves HTTPS at the name (absent otherwise): the reader links to it where something needs an encrypted page, such as folder locks. `front` is `null` when the workspace has no `FRONTPAGE.md`; the page then makes a front page of its own (the name, and everything in the workspace under it), and saving an edit of it writes the file.

**6. Storage.** Uploads and new notes are refused with 507 `storage is full` when the folder would pass its quota (`--quota-mb`, `HUB_QUOTA_MB`; default by profile: 20 GB on a computer, 8 GB on a Raspberry Pi) or the disk would be left with under 16 MB. Completed mutation requests emit a named SSE `storage` event with `{}` data. Browser settings refresh after a coalesced burst of changes and when opened; there is no periodic storage polling. Values belong to the current hub/workspace. GB displays use two decimal places, so small writes may not change the rounded number. Removed folders retain their disk space until permanently purged. What is in a folder served where it is is not counted: the hub does not hold it.

**Document-list revalidation (11 October).** `/api/docs` supplies a weak ETag containing a boot epoch, workspace identity, list generation and scan stamp. Matching `If-None-Match` returns an empty 304 after the usual access/workspace checks. Validators are private and require revalidation (`Cache-Control: private, no-cache`); the list varies on workspace, Authorization and Cookie. The reader requests revalidation and lets the browser reuse its cached list. Server restart, workspace switch and list changes invalidate the validator.

The C++ server measures the folder once and then keeps count as it writes (uploads, notes, settings, removed folders). Other programs write to the folder too, so the count is refreshed by every look over the folder (the change watcher, the document list) and redone when older than 3 seconds.

**7a. Links.** A symbolic link (or, on Windows, a junction) put into the workspace by hand that leads out of it is not listed, searched, counted towards storage or served, and nothing is uploaded, written or removed through it: 404 for reading, 400 for writing. A link to elsewhere in the workspace is followed as before. Uploads cannot make links. The one kind of link out that is followed is one into a folder served where it is (above), for reading only: still nothing is written through it, and it is not counted. Tested by `test/links.sh` and `test/served.sh` (neither on Windows, where making a symbolic link needs extra rights and the junctions the hub makes have not been tried).

**7. Small protections.** `/raw/` and `/api/doc` refuse hidden names (404), as the list leaves them out. Uploads, folder removal and front-page writes are refused inside the page's own folder when that lies within the folder being served. A notes or settings file that exists but does not parse is never overwritten: requests that would write it get 500 `… is damaged and was left as it is`. The pairing cookie is sent again, with a fresh year, on the first request of each day. A hub address may contain only letters, digits, dots, hyphens, colons and brackets.

## Limits the C++ server enforces

- 16 KB of request headers (431 beyond that), which must arrive within 15 seconds in all
- 1 MB for JSON bodies (both servers), and the profile's upload limit for uploads (413), decided from `Content-Length` before the body is read
- `Content-Length` only; chunked request bodies are refused (400), and so is a length larger than the machine can count (413)
- two `Content-Length` or two `Host` headers that differ, or a length together with `Transfer-Encoding`: 400 (request smuggling; since 29 October 2026, `REVIEW.md` 100)
- a body gets 30 seconds plus its size at 32 KB a second; an answer gets 30 seconds plus its size at 8 KB a second
- a fixed number of connections at once (64 on a computer, 24 on a Raspberry Pi); the rest wait unaccepted until a place frees up. An idle connection is kept for its next request for 5 seconds
- open pages listening for changes: 16 on a computer, 8 on a Raspberry Pi (503 beyond); one that has closed frees its place at once
- files are sent and received a piece at a time, never held whole in memory
- an error in one connection ends that connection only
- listens on `127.0.0.1` unless started with `--host 0.0.0.0`
