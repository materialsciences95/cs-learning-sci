# The Gauntlet IX — A Reader Like Acrobat, on Marginalia

## Seven short modules for building a plain, fast PDF reader on the annotation engine: pages that cost only what you see, a selection you own, marks that stay put, notes that link, sync that converges, and the parts of Acrobat still to build

This volume is a design walk for one product: **a PDF reader that looks as plain as Acrobat's** (a page column, a thumbnail rail, a toolbar, a notes panel) **but is built on `marginalia-engine`**, so its highlights survive new editions, its notes link to each other across documents, and it syncs between devices without losing a mark.

Most of it exists already. The engine (`klyle-11/annotation-engine`) has a reader app in `app/`, and the hub uses its pieces for every PDF. Each module says what the engine gives you, what the app must build itself, the decisions in between, and where to read the code. Volume VI (Marginalia) built the engine from scratch; this one builds the **product** on top of it.

The center of gravity is **the line between engine and app**:

- the engine captures, anchors and draws; the app keeps and shows (the engine's `CLAUDE.md`, "What is the engine's, and what is an app's"),
- pdf.js paints pixels; the engine knows where every letter is,
- the device's store is the truth; the cloud or the hub is a mirror.

## Fences for this volume

- **Your own documents, or public-domain ones.** No DRM removal: the engine detects encrypted PDFs and refuses them.
- **Notes are private by default.** Sync goes to your own hub or your own account, never a shared space, unless you say so.
- **Change the engine in its own repository, release it, then move the app to the new version.** Never fork a piece into the app; theme it through its `--mg-*` variables.

> **Acrobat's hard part was the renderer. Yours is everything after the click.**

## How to run this volume

Each module has the workbook's shape, kept short: **Story · Ground Floor · Briefing · The trap · The feature · Decision map · Research targets · Measure ritual · Slow walk · Prove it**, then **Read in the code**. Paths are in `klyle-11/annotation-engine` unless they begin `hub/`, which is `klyle-11/cs-learning`. Build and run the engine's app with `cd app && npm install && npm run dev`; the checks are in its `CLAUDE.md`.

---

# M92 — The Shape of a Reader · engine in a worker, pdf.js paints, the app keeps · (M)

> **Story.** As a builder, I want a clear picture of which part of the reader does what, so that I put each new feature on the right side of the line.
>
> **Acceptance criteria.**
> - You can draw the four parts (UI thread, engine worker, pdf.js, the store) and what crosses between them.
> - You can say what happens when the engine crashes mid-read.
> - You can name the npm entry points a PDF reader needs.

## Ground Floor — What a PDF reader is made of

*Read this before the Briefing. It assumes you have opened a PDF in a browser and used DevTools.*

**Look up:** a Web Worker and `postMessage`; WebAssembly as "compiled code the browser runs"; what pdf.js is; a PDF as pages of drawing instructions, not text.

**Do:** open the engine's app (`cd app && npm install && npm run dev`), open a PDF, and in DevTools → Sources find the worker it started.

## Briefing

| Part | Job | Where |
|---|---|---|
| **The engine** (Rust → WebAssembly) | parse the PDF lazily, the text of each page with **one box per character**, anchors, search, the annotation store and its merge, OCR | `crates/pdf` (`lazy.rs`, `interp.rs`, `fonts.rs`, `cmap.rs`), `crates/core` (`text.rs`, `anchor.rs`, `matcher.rs`, `annotation.rs`, `find.rs`, `links.rs`), `crates/marginalia/src/rpc.rs` (the methods), `crates/wasm` |
| **The engine worker** | runs the WASM off the main thread, one worker per open document, reads the file in place (Blob slices or HTTP ranges) | `app/src/engine/worker.ts`, `remote.ts` |
| **The client** | promises over the worker; on a crash (a Rust panic traps the instance) it starts a new worker, reopens the file and lets the app restore from storage | `app/src/engine/client.ts` |
| **pdf.js** | paints canvases, nothing else: no DOM text layer | `app/src/reader/pdf.ts` (`PdfView`) |
| **The app** | the toolbar, the page column, selection UI, the flyout, notes panel, storage, sync | `app/src/reader/`, `app/src/annotate/`, `app/src/store/` |

The RPC is plain JSON methods: `summary`, `sections`, `unitText`, `createAnchor`, `resolve`, `rectsForRange`, `offsetAtPoint`, `search`, `find`, `upsert`, `remove`, `placedOnUnit`, `exportJson`, `importJson`, `ocrPage`, … (`rpc.rs`). Offsets the browser sees are **UTF-16**; the engine stores chars and converts at the edge.

For a PDF reader you install `marginalia-engine` (the `Engine`), `/selection` (`SelectionEngine`, `pdfSurface`, `OverlayLayer`), `/flyout`, `/find`, `/notes`, `/picker`, `/markdown`, `/themes`, and `ui.css` (`packages/npm/README.md`).

## The trap

1. **Putting the engine on the main thread.** A 900-page parse freezes scrolling. It belongs in a worker.
2. **Using pdf.js's text layer for selection.** Thousands of absolutely positioned spans per page, and its idea of the text is not the engine's: anchors drift.
3. **Treating engine memory as the store.** WASM memory never shrinks and a crash loses it. The store (IndexedDB) is the truth; the engine is reloaded from it.

## The feature

The **parts sheet** for your reader: each part from the table, its entry point, what it keeps in memory, and what it reports to the app. Then the skeleton: a page with one `PdfView`, one `Engine` and one `SelectionEngine`, drawing a PDF you pick, no features yet.

## Decision map

1. **Who renders.** pdf.js · the engine (a renderer of your own). *Forcing:* rendering every PDF correctly is decades of work; geometry is not.
2. **One worker or one per document.** Isolation of crashes · memory.
3. **Framework for the app.** The engine's app is vanilla TypeScript with Vite; the hub is plain JS; a React app works the same (the pieces are framework-free).

## Research targets

- **WebAssembly memory and traps — 25 min.**
  **Done when:** you can say why a panic makes the instance unusable and why the worker answers `crashed` after it.
- **pdf.js's API (`getDocument`, `render`, `cleanup`) — 25 min.**
  **Done when:** you can say why `PdfView` reopens the document past a byte budget.

## Measure ritual

**Numbers:** time from picking a 200-page PDF to the first page drawn, and the worker's memory once it is open (DevTools → Memory, the worker's heap).

## The slow walk

1. Read the comment at the top of `app/src/engine/worker.ts` and `client.ts`.
2. Read the method list in `crates/marginalia/src/rpc.rs` (the `match` on method names).
3. Draw the Boundary Map, units on every arrow (bytes, UTF-16 units, PDF points, CSS px).
4. In `packages/npm/README.md`, tick the entry points your reader needs.

## Prove it — the three rooms

- **Interview:** "How is your PDF reader different from pdf.js's viewer?" pdf.js paints; selection, search and anchors come from an engine with per-letter geometry.
- **Design review:** a peer wants to read selections off pdf.js's text layer. Show the drift.
- **Meetup:** "If my reader's engine crashes, you see a line saying so and your page comes back."

**Read in the code:** `README.md`, `CLAUDE.md` ("What is the engine's"), `app/src/engine/{worker,client,remote}.ts`, `crates/marginalia/src/rpc.rs`, `packages/npm/README.md`.

---

# M93 — Pages on Demand · lazy parsing, range reads, canvases near the viewport · (L)

> **Story.** As a reader of a 400 MB scanned book on a phone, I want it to open in a second and scroll without stutter, so that the file's size never shows.
>
> **Acceptance criteria.**
> - You can say what of the file is in memory while page 300 is on screen.
> - You can name `PdfView`'s budgets and what happens past each.
> - You can say how a file on a server is read without downloading it.

## Ground Floor — Bytes, pages and pixels

*Read this before the Briefing. It assumes M92's skeleton draws a page.*

**Look up:** a PDF's cross-reference table and trailer; an HTTP `Range` request; a canvas's backing store (width × height × 4 bytes); `IntersectionObserver`.

**Do:** work out by hand the bytes of one canvas for an A4 page at 2× on a phone 390 px wide.

## Briefing

**In the engine.** `crates/pdf/src/lazy.rs`: the file stays where it is (a `ByteSource`); only the cross-reference table is kept, and objects are parsed when a page needs them. `LazyPdf::materialize` builds a *small* document per task (one page with its resources, fonts and content streams), leaving picture data and font programs on disk unless asked for. Damaged xrefs or encryption are reported so the caller can fall back to the eager loader.

**Over the network.** `app/src/engine/remote.ts`: a file on a server is read by `Range: bytes=a-b` requests, synchronous inside the worker (allowed there, never blocking the page). The hub serves `/raw/<path>` with ranges, which is why its PDFs open before they are downloaded.

**In the view.** `app/src/reader/pdf.ts` (`PdfView`), its constants at the top:

| Budget | Value | Past it |
|---|---|---|
| `CANVAS_BUDGET` | 48 MB of canvases | far pages give their backing store back |
| `MAX_PAGE_PIXELS` | 8 million | the page is drawn at a lower scale |
| `PDFJS_BYTES` | 64 MB fetched by pdf.js | the pdf.js document is quietly reopened (pages on screen stay up) |
| `MAX_CONCURRENT` | 2 renders | a nearest-first queue |

A page costs **one canvas and one small SVG** (the highlights). Placeholders keep every page's height, so the scroll bar is right before anything is drawn.

**Acrobat parts to build here:** the **thumbnail rail** (`pdfThumbnail` in `pdf.ts` already makes one; draw them in a virtual list, only those in sight), **zoom** (fit width, fit page, a percentage: re-render the visible pages at the new scale, keep the reading point fixed), **page labels** ("iv", "12") from the engine's `sections`/summary.

## The trap

1. **One canvas per page, all of them.** 300 pages × 8 MB = a dead tab.
2. **Zoom with CSS `transform` only.** Blurry text; fine while pinching, then re-render.
3. **Reading the whole file to hash it on open** when the server can tell you the hash (the hub's `/api/sha256`).

## The feature

A **thumbnail rail** beside the page column: a virtual list of `pdfThumbnail` pictures, made only for those in sight and kept in an IndexedDB store, one press to go to the page, the current page marked. Then **zoom**: fit width, fit page and steps of 25%, the reading point kept.

## Decision map

1. **Scroll model.** Continuous column · page at a time · both (Acrobat has both).
2. **What a far page keeps.** Nothing · a low-resolution bitmap · the canvas.
3. **Thumbnails.** pdf.js at small scale · the engine's cover · cached in IndexedDB (`thumbs` store in `library.ts`).

## Research targets

- **HTTP range requests and 206 — 25 min.**
  **Done when:** you can say what a server that answers 200 to a range does to `remote.ts`.
- **Canvas memory on iOS Safari — 45 min (deep).**
  **Done when:** you can say why iOS kills a page past its total canvas area and how `CANVAS_BUDGET` avoids it.

## Measure ritual

**Numbers:** canvases alive at page 1 and at page 300 (count `canvas` elements), heap at both, and the rail's nodes with 900 pages.

## The slow walk

1. Read the header comment of `crates/pdf/src/lazy.rs` and of `app/src/reader/pdf.ts`.
2. Find where `CANVAS_BUDGET` is checked (`p.release()`).
3. Open a 500-page PDF in the engine's app; in DevTools → Memory, take a heap snapshot at page 1 and at page 300. **Check:** roughly the same.
4. Sketch the thumbnail rail: which list, which budget, which store.

## Prove it — the three rooms

- **Interview:** "Open a 1 GB PDF on a phone." Lazy xref, range reads, render near the viewport, budgets with release.
- **Design review:** a peer pre-renders every page for smooth scrolling. Do the arithmetic with them.
- **Meetup:** "My reader holds the same memory on page 1 and page 900."

**Read in the code:** `crates/pdf/src/lazy.rs`, `app/src/engine/remote.ts`, `app/src/reader/pdf.ts` (`PdfView`, `pdfThumbnail`, the budgets), `app/src/store/library.ts` (stores).

---

# M94 — A Selection You Own · per-character boxes, handles, hit tests · (L)

> **Story.** As a reader on a phone, I want to select exactly the words I mean, across a page break if I like, with handles I can drag, so that a highlight is never "almost" the right passage.
>
> **Acceptance criteria.**
> - You can say where the boxes that selection hits against come from.
> - You can list the gestures `SelectionEngine` handles.
> - You can say how a selection over two pages becomes one note.

## Ground Floor — Geometry of text

*Read this before the Briefing. It assumes you know what a bounding box is.*

**Look up:** PDF user space and the page's transform to CSS pixels; pointer events (`pointerdown`, `pointermove`, `pointerup`); `touch-action`; grapheme clusters.

**Do:** in the engine's app, ask the engine for page 1's `unitTextChars` and print the first ten boxes beside their letters.

## Briefing

The OS selection is switched off over the page; the app draws its own.

- **Geometry.** The engine's interpreter (`crates/pdf/src/interp.rs`, fonts and encodings in `fonts.rs`, `cmap.rs`, `agl.rs`) yields one box per character in PDF user space, shipped to the page as a `Float32Array` (`unitTextChars`). `offsetAtPoint` answers "which letter is under this point"; `rectsForRange` gives the rectangles of a range.
- **Gestures** (`app/src/reader/selection.ts`, `SelectionEngine`): double-tap or double-click a word; long-press on touch; drag with a mouse; drag either handle (they swap when they cross); the page scrolls near the edges; arrow keys move a focused handle; ⌘/Ctrl+C copies.
- **Across pages.** Made with `{ acrossUnits: true }`, a range has an `endUnit`; `rangeParts` cuts it into one range per page. The hub keeps such a note as one record with an anchor per page (`mg.anchor` and `more`).
- **Drawing.** `OverlayLayer` (`app/src/reader/overlay.ts`) draws shapes into one absolutely positioned layer per page and answers hit tests (a tap on a highlight opens it). Only one small layer per page is touched, once per frame.
- **The words' shape.** `shapedQuote`/`flatQuote` (0.11.0) keep a PDF quote's line breaks and paragraphs; the hub also keeps `quoteMd` (bold, headings, links) from pdf.js's runs (`hub/js/lines.js`).

**Scanned pages** get the same: OCR (`crates/ocr`, or Tesseract in the hub's `hub/js/scan.js`) produces lines with boxes, and the OCR layer then behaves exactly like native text.

## The trap

1. **Selection by DOM `Range`** over a canvas: there is no DOM text to select.
2. **Snapping to code units.** An emoji or a combining mark split in half. Snap to graphemes.
3. **Rendering on every pointer move.** Coalesce to one paint per frame (`requestAnimationFrame`).

## The feature

Selection in your reader: `SelectionEngine` over `pdfSurface` with `acrossUnits: true`, highlights drawn by `OverlayLayer`, a tap on a highlight reported to the app. **Check:** select across a page break with the handles on a phone viewport and with a mouse.

## Decision map

1. **Selection model.** OS selection over a text layer · app-owned over geometry. *Forcing:* the same behaviour on iOS, Android and a mouse.
2. **Unit of a selection.** One page · across pages (`acrossUnits`).
3. **Highlight styles.** Highlight · underline · strike · margin note (the engine's `AnnotationKind`).

## Research targets

- **Pointer events and `touch-action` — 25 min.**
  **Done when:** you can say why the page must set `touch-action` for handles to drag without scrolling.
- **PDF text extraction: painting order vs reading order — 45 min (deep).**
  **Done when:** you can say why a two-column page selects badly without reading-order work (XY-cut, in `crates/ocr`).

## Measure ritual

**Numbers:** frames dropped while dragging a handle over a full page (Performance tab), and the time from release to the highlight drawn.

## The slow walk

1. Read the header of `selection.ts` (the gesture table) and `geometry.ts` (`Range`, `rangeParts`).
2. In the engine's app, select across a page break. **Check:** one quote, two highlighted pages.
3. Read `overlay.ts` (130 lines) in full.
4. Run `cd app && node scripts/flyout-test.mjs` (Chromium) and read what it presses.

## Prove it — the three rooms

- **Interview:** "Why not use the browser's selection?" A canvas has no text; the OS callout fights you; geometry from the engine is exact and the same everywhere.
- **Design review:** a peer wants selection in pixels. Show the zoom and reflow case that breaks.
- **Meetup:** "You can drag a highlight over a page break in my reader."

**Read in the code:** `app/src/reader/{selection,geometry,overlay,caret,lines}.ts`, `crates/pdf/src/interp.rs`, `crates/core/src/geometry.rs`, `hub/js/lines.js`.

---

# M95 — Marks That Stay Put · anchors with several selectors, resolved in order · (L)

> **Story.** As someone whose PDF gets a new edition, I want my highlights to land on the same words in the new file, or to say honestly that they couldn't, so that years of notes are not tied to one copy of a file.
>
> **Acceptance criteria.**
> - You can list what an anchor stores.
> - You can give the order the engine tries when it re-attaches one.
> - You can say what a reader shows for a note it could not place.

## Ground Floor — Finding the same words again

*Read this before the Briefing. It assumes M94: a selection gives a range in a page's text.*

**Look up:** the W3C `TextQuoteSelector` and `TextPositionSelector`; edit distance; an EPUB CFI as "a path into a book".

**Do:** take one paragraph, change three words in it, and by hand find where a 40-letter quote from it now starts.

## Briefing

An anchor (`crates/core/src/anchor.rs`) is **several selectors at once**:

- a **text position** (char offsets in the unit's projection),
- a **quote** with up to a fixed number of characters of context before and after (W3C `TextQuoteSelector`),
- an **EPUB CFI** for books,
- **page rectangles** (for a scanned page with no text layer).

`resolve` tries, in order (the numbered comments in `Resolver::resolve`): **(1)** the stored position, if the quote is still there; **(2)** the CFI; **(3)** rectangles only, for a scanned page with no text; **(4)** the quote in the expected unit, found **fuzzily** (`crates/core/src/matcher.rs`: bitap with at most 20% edits, scored by how well the context matches); **(5)** the neighbouring units, nearest first. So highlights survive re-extraction, re-OCR, whitespace and ligature differences, and new editions.

The hub adds a layer: a PDF note carries `mg: { doc, anchor }`, `doc` being the file's **SHA-256**, so it knows which bytes an anchor was made on, and "carry them here" copies notes to another version with `placed`: `exact`, `nearby`, `fuzzy`, `heading` or `lost` (`hub/js/carry.js`).

**Frozen vectors.** Text anchors for HTML/Markdown are fixed by `app/src/anchor/anchor-vectors.json`, and a C++ copy (`marginalia-anchor.hpp`) is held to the same vectors: never change an expectation to make a test pass.

**Show the uncertainty.** A note placed fuzzily is drawn with a mark that says so; a lost one stays in the notes list with its quote, never silently dropped.

## The trap

1. **Storing only offsets.** One changed word earlier on the page and every highlight after it is off.
2. **Storing only the quote.** "the" appears 40 times on a page.
3. **Deleting notes that can't be placed.** That is data loss with extra steps.

## The feature

Anchors in your reader: `createAnchor` for each new highlight, stored with the file's SHA-256; on open, `resolve` each, drawing those found and listing those lost with their quote. Show how each was placed.

## Decision map

1. **Selectors to store.** Position · quote+context · CFI · rects: all, and why each.
2. **Fuzzy threshold.** Stricter (more "lost") · looser (more wrong places). *Forcing:* a wrong place is worse than an honest "lost".
3. **Identity of a document.** Path · title · SHA-256 of the bytes (the hub's choice for PDFs).

## Research targets

- **W3C Web Annotation Data Model — 45 min (deep).**
  **Done when:** you can map the engine's anchor onto its selectors (`crates/core/src/webanno.rs` does import/export).
- **Bitap (shift-or) fuzzy matching — 25 min.**
  **Done when:** you can say why it suits short quotes in long text.

## Measure ritual

**Numbers:** of 50 highlights made on edition 1 of a document, how many `resolve` places exactly, moved and lost on edition 2; the time to resolve all 50.

## The slow walk

1. Read `Anchor` and `resolve` in `anchor.rs` (the numbered comments).
2. Read `Query::new` and `context_sim` in `matcher.rs`.
3. In the engine's app, highlight a sentence, then open an edited copy of the PDF (change a word earlier on the page). **Check:** the highlight lands; read how it was placed.
4. Run `cd app && npm test` and find the text-anchor tests.

## Prove it — the three rooms

- **Interview:** "How do highlights survive a new edition?" Multi-selector anchors, an ordered fallback, fuzzy with context, honest "lost".
- **Design review:** a peer stores DOM paths as anchors. Show what a re-render does to them.
- **Meetup:** "My highlights moved to the second edition of the book by themselves."

**Read in the code:** `crates/core/src/{anchor,matcher,webanno,text}.rs`, `app/src/anchor/{text,html}.ts`, `anchor-vectors.json`, `hub/js/carry.js`.

---

# M96 — Notes, the Flyout and Links · the panel over a selection, a note box, links between notes, find · (M)

> **Story.** As a reader, I want one small panel to appear over what I selected, to pick a colour or write a note, to link this note to another in any document, and to find any word in the file, so that marking up a PDF is faster than in Acrobat.
>
> **Acceptance criteria.**
> - You can say which pieces draw themselves and which the app draws.
> - You can write a note link in the engine's grammar and say where backlinks come from.
> - You can wire the find bar to a PDF.

## Ground Floor — Popovers, note boxes and links

*Read this before the Briefing. It assumes M94's selection reports a range.*

**Look up:** positioning a popover near a point and keeping it on screen; a markdown link `[words](target)`; what a backlink is.

**Do:** in the hub, select words in a document, write a note with a link to another note, and open the note linked to. Write down every panel that appeared.

## Briefing

The engine ships the pieces; the app decides what each report does and keeps the records.

| Piece | Entry | Draws itself? |
|---|---|---|
| **Flyout** over a selection or a highlight: kinds as swatches, note, what is written on it, remove, copy | `marginalia-engine/flyout` (`Flyout`, `threadOn`) | yes, themed by `--mg-flyout-*` |
| **Link picker** over the note box: annotations, documents, a web address, the app's own kinds | `/picker` (`Picker`) | yes, `--mg-picker-*` |
| **Find bar**: keywords and exact strings, every page, count, next/previous, close spellings when nothing is exact | `/find` (`FindBar`, `engineFinder`) | yes, `--mg-find-*` |
| **Note box keys**: lists that continue, brackets around a selection, Tab indents | `/markdown` (`markdownKeys`) | no: the app's own textarea |
| **Voice memo** on a button | `/record` (`Recorder`, `recordControl`) | a plain look |

**Links between notes.** A note's text may hold `[words](ann:<id>)` (another highlight, any document) or a web address. The grammar is small and strict, specified once in the core (`crates/core/src/links.rs`) and mirrored in TypeScript (`app/src/notes/markup.ts`) under shared test vectors (`markup-vectors.json`). `/notes`' `backlinks` builds "linked from" from an index; the app's `library.ts` updates that index in the same transaction as the note.

**The Acrobat comparison.** Acrobat's comments panel lists notes by page; build that from the store with the engine's `sections` (notes grouped by section, from the PDF outline or inferred headings) and `placedOnUnit`.

## The trap

1. **Forking the flyout to restyle it.** Use its variables; the next engine release won't reach your fork.
2. **Regex for links.** The grammar has limits (`MAX_URL`, `MAX_LABEL`, `MAX_ID`) and escapes; parse with `/notes`.
3. **A backlink index rebuilt on every open.** Update it with each write.

## The feature

The note loop in your reader: the `Flyout` on a selection (kinds, note, copy, remove), a note box with `markdownKeys` and the `Picker` for `ann:` links, a notes panel by page with "linked from" (`/notes`' `backlinks`), and the `FindBar` wired with `engineFinder`. Theme all three through their `--mg-*` variables.

## Decision map

1. **Where the note is typed.** Inside the flyout · a box docked at the bottom (the engine's app, like a chat) · a side panel (the hub).
2. **Kinds of highlight.** Colours only · named types (the hub's `highlights` in `hub.json`).
3. **Find.** Exact only · exact then close spellings (the engine's).

## Research targets

- **Popover positioning near a selection's end on a phone — 25 min.**
  **Done when:** you can say why `endRect` and the phone's short form exist.
- **Accessible custom find (ARIA live regions) — 25 min.**
  **Done when:** you can say how the count is announced.

## Measure ritual

**Numbers:** presses from a selection to a saved note with one link in it, in your reader and in Acrobat.

## The slow walk

1. Read the interfaces at the top of `app/src/annotate/flyout.ts` (`FlyoutContent`, `FlyoutActions`).
2. Read `parse` in `app/src/notes/markup.ts` and one vector in `markup-vectors.json`.
3. In the hub, write a note that links to another (the link picker) and open "linked from".
4. Run `cd app && node scripts/find-test.mjs` and read what it checks.

## Prove it — the three rooms

- **Interview:** "Where's the line between a UI library and the app?" Pieces over the page draw themselves; pieces in the app's layout get behaviour only; the app keeps records.
- **Design review:** someone stores backlinks inside each note. Show the update cost and the drift.
- **Meetup:** "My notes link to each other across PDFs, and each shows who links to it."

**Read in the code:** `app/src/annotate/{flyout,picker,find,markdown,record}.ts`, `app/src/notes/{markup,render}.ts`, `crates/core/src/links.rs`, `docs/API.md`.

---

# M97 — Sync That Converges · last-writer-wins with tombstones, revisions, an outbox · (L)

> **Story.** As someone who reads on a phone and a laptop, offline on either, I want every highlight and note to end up the same on both, with nothing lost and nothing resurrected, so that I never think about which device I wrote on.
>
> **Acceptance criteria.**
> - You can say what the engine's merge does with two versions of one note, and with a deletion.
> - You can describe one edit as one transaction in the app's store.
> - You can compare the engine's app's sync with the hub's.

## Ground Floor — Two copies that must agree

*Read this before the Briefing. It assumes you have stored records in IndexedDB.*

**Look up:** last-writer-wins; a tombstone; a Lamport clock; an outbox (a queue of writes kept until the server takes them).

**Do:** on paper, two devices offline; one changes a note's colour, the other deletes it; both come back. Write what you want to happen before reading on.

## Briefing

**The engine's store** (`crates/core/src/annotation.rs`): validated records, serialised to a versioned JSON envelope; `merge` is **last-writer-wins by `updated`**, and a deletion is a **tombstone** (`deleted: true`) so offline replicas converge instead of bringing a deleted note back. `purge_tombstones(before)` drops old ones once every replica has seen them.

**The app's store** (`app/src/store/library.ts`), IndexedDB stores `docs`, `files`, `thumbs`, `annotations`, `revisions`, `links`, `ocr`, `kv`, `outbox`:

- every edit is **one transaction** that writes the annotation, appends a revision (history never overwritten) and updates the link index: a crash can't leave a note half-saved or a link dangling;
- deletions are tombstones, kept for sync and undo;
- cloud writes go through a **persistent outbox**, retried at start-up;
- the browser is asked to keep storage (`persist()`);
- files are copied into the library in parts (a picked file in IndexedDB is otherwise a pointer that breaks when the original moves).

**The hub's way** (for comparison, M87 of Volume VIII): the server keeps `notes.json`; each change carries a **hybrid logical clock** stamp `at`, so order holds even with a wrong device clock; the reader's outbox (`flush` in `hub/app.js`) sends adds, sets and deletes in order and keeps what the hub refused.

**For your reader:** the hub can be the sync peer. Your app keeps IndexedDB as the truth, sends its outbox to `/api/notes` with stamps, and reads `/api/events` to know when to pull.

## The trap

1. **Wall-clock last-writer-wins.** A phone an hour fast wins every argument. Use a logical or hybrid clock.
2. **Hard deletes.** The other device, offline, sends the note back.
3. **Purging tombstones too early.** A device that was away for a month resurrects everything.

## The feature

Sync for your reader against the hub: IndexedDB as the truth, every edit one transaction (record, revision, links, outbox entry), the outbox sent to `/api/notes` with a stamp, `/api/events` to know when to pull, deletes as tombstones. **Check:** the paper case from the Ground Floor, done with two browser profiles and the hub stopped in between.

## Decision map

1. **Merge rule.** LWW per record · per field (the hub's details: field by field, each stamped) · a CRDT (the hub's Writings uses one: `hub/js/weave.js`).
2. **Clock.** Wall · Lamport · hybrid (the hub's).
3. **Sync target.** Your hub · a cloud account (the engine's app mirrors to a claude.ai artifact's private storage: `cloud.ts`) · both.

## Research targets

- **CRDTs vs LWW registers — 45 min (deep).**
  **Done when:** you can say when per-record LWW is enough for annotations and when it isn't (two people editing one note's text).
- **IndexedDB transactions and durability — 25 min.**
  **Done when:** you can say what `readwrite` across several stores guarantees.

## Measure ritual

**Numbers:** time for 1,000 queued edits to reach the hub after it comes back, and whether any arrived twice.

## The slow walk

1. Read `merge` and `remove` in `annotation.rs` (around the `deleted` lines).
2. Read the header of `library.ts` and find the transaction that writes a note, a revision and the links.
3. Read `flush` in `hub/app.js` and the "Stamps" paragraph in `hub`'s `server-cpp/API.md`.
4. On paper: two devices, offline, one edits a note while the other deletes it. Write what each rule gives.

## Prove it — the three rooms

- **Interview:** "Design offline sync for annotations." Local truth, an outbox, stamped records, tombstones, purge after every replica saw them.
- **Design review:** a peer resolves conflicts by "server wins". Show the offline edit it throws away.
- **Meetup:** "I deleted a highlight on my phone in a tunnel; it's gone on my laptop too, and nothing came back."

**Read in the code:** `crates/core/src/annotation.rs`, `app/src/store/{library,idb,cloud}.ts`, `hub/app.js` (`flush`, `noteOp`), `hub`'s `server-cpp/API.md` ("Notes and highlights").

---

# M98 — The Acrobat Gaps · what a plain reader still needs, and the order to build it · (M)

> **Story.** As the builder, I want a short, ordered list of what stands between the engine's app and "a plain Acrobat, but better", so that I build the parts people miss first.
>
> **Acceptance criteria.**
> - You can say which of these exist already and where.
> - You can pick an order and defend it.
> - You can say what "writing annotations into the PDF" would take, and why it is not the store.

## Ground Floor — What Acrobat does

*Read this before the Briefing. It assumes you have used a desktop PDF reader.*

**Look up:** a PDF annotation (`/Annot`, `/Subtype /Highlight`, `/QuadPoints`); an incremental update; XFDF.

**Do:** open one PDF in Acrobat (or Preview), add a highlight and a note, save a copy, and open it in a text editor: find the new objects at its end.

## Briefing

| Acrobat feature | Where it stands | What to build |
|---|---|---|
| Page column, zoom, fit width | `PdfView`; zoom partly | zoom levels that keep the reading point; ⌘+/⌘−; pinch then re-render (M93) |
| Thumbnail rail | `pdfThumbnail` exists | a virtual list beside the pages; drag to reorder is out of scope (that's editing) |
| Outline / bookmarks | the engine's `sections` (PDF outline, named destinations mapped to text offsets) | a sidebar tree; the engine's app has `TocNav` (`toc.ts`) |
| Search | `/find` | the bar is done; add a results list by page |
| Highlight, underline, strike, note | the engine's styles, `/flyout` | done |
| Comments panel | the store + `sections` | a list by page with filters (M96) |
| Page themes (night, sepia) | `/themes` (`Recolorer`: paper and ink recoloured, pictures kept) | a toggle |
| Scanned PDFs | OCR (`crates/ocr`; the hub's `scan.js`) | done in both, handwriting poorly: say so |
| Print | none | pdf.js print, or print only the notes (`exportJson` → a page) |
| **Annotations inside the PDF** (so Acrobat sees them) | none: the engine never writes the file | export: an incremental update appending `/Annot` objects (`/Highlight` with `/QuadPoints` from `rectsForRange`, `/Text` for notes) to a **copy**; import: read `/Annots` into anchors. Also XFDF and the W3C export already in `webanno.rs` |
| Forms, signing, editing pages | none | out of scope for a reader |

**Why the store, not the file, is the truth.** A file written into changes its SHA-256 (the hub's identity for a PDF), may be read-only (a folder served where it is), and loses anchors' context and links. Export is a copy for others; your notes stay in the store.

**An order that pays back early:** thumbnails rail → zoom → comments panel by page → print of notes → export to PDF annotations → import from PDF annotations.

## The trap

1. **Writing marks into the user's file.** One bug and their only copy is damaged; and every sync now ships whole PDFs.
2. **Rebuilding Acrobat.** Forms, redaction and signing are other products. Fence them.
3. **Exporting without the incremental-update form.** Rewriting the whole PDF can break signatures and changes every byte.

## The feature

**Export to PDF annotations**: `exportAnnotations(doc, store)` writes a copy of the PDF with one incremental update holding a `/Highlight` per highlight (its `/QuadPoints` from `rectsForRange`, its colour, its note as `/Contents`). **Check:** the copy opens in Acrobat or Preview with the highlights on the right words, and the original's bytes are unchanged.

## Decision map

1. **Annotations in the file.** Never · export a copy · write in place on request.
2. **What "plain" means.** Acrobat's chrome · the engine app's chat-like box at the foot · the hub's side panel. Pick one per platform.
3. **Desktop shell.** A PWA (the hub's way) · Tauri pointing at the built app · none.

## Research targets

- **PDF incremental updates and annotation dictionaries (ISO 32000, §7.5.6, §12.5) — 45 min (deep).**
  **Done when:** you can write by hand the objects for one highlight with `/QuadPoints`.
- **XFDF — 25 min.**
  **Done when:** you can say when it beats writing into the PDF.

## Measure ritual

**Numbers:** the copy's added bytes per highlight, and how many of 50 highlights another reader shows on the right words.

## The slow walk

1. Make your own copy of the table above and mark each line with a file path you checked.
2. Read `crates/pdf/src/tests.rs` `incremental_updates_win` to see the engine *reading* incremental updates.
3. Sketch `exportAnnotations(doc, store) → Blob` on paper: which RPC calls (`placedOnUnit`, `rectsForRange`), which objects, where the new xref goes.
4. Choose your first three gaps and write their budgets (M90 of Volume VIII).

## Prove it — the three rooms

- **Interview:** "Would you write annotations into the PDF?" Export a copy with an incremental update; the store stays the truth; here is why.
- **Design review:** a peer wants a forms editor in v1. Show the fence and the order.
- **Meetup:** "My reader is a plain Acrobat whose highlights survive new editions and link across books."

**Read in the code:** `README.md` ("What it does", "The app"), `TODO.md`, `app/src/reader/{pdf,toc,recolor}.ts`, `crates/core/src/webanno.rs`, `crates/pdf/src/tests.rs`, `hub/js/scan.js`.
