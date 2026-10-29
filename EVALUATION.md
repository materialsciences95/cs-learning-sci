# Evaluating the hub

How to look at the hub (the reader in `hub/` and the server in `server-cpp/`) as a whole, on a phone and on a computer, so that each pass finds what the last one missed instead of re-reading what it found. It is a method, not a list of findings: findings go in `REVIEW.md` (numbered, with their state), the plan in `TODO.md`. The first pass made with it, 29 October 2026, is at the end, with what it found.

Two scripts take the measurements; neither changes anything outside `server-cpp/build/` (ignored by git), and neither judges: the numbers are read against the bars below.

- `cd hub && npm run evaluate` (`:win` on Windows): a hub of its own on a copy of the sample, walked on a phone (390×844, touch) and a computer (1440×900), both ways of getting around (the file list; search to get around). For each page: a screenshot, axe-core's findings (when installed: `npm i --no-save axe-core`; it is not a dependency), targets under 24 and 44 px, text under 12 px, how many type sizes, unnamed controls, DOM size; the Tab presses from the top of the page to the note box; the contrast of every theme's colours; start-up time, script time, heap and DOM, on a computer and on a CPU slowed four times; what the first load sends; and notes written to attack the reader. `node test/evaluate.mjs plain eva` walks those themes. Output: `server-cpp/build/evaluation/report.md` and `shots/`.
- `cd server-cpp && python3 -I test/pentest.py`: two hubs of its own (one as this machine sees it, one with pairing asked of every request) and the attacks under "Security" below. Each line is `ok` or `FIND`; a `FIND` is something to read, not always a fault.

The browser suite (`npm run test:browser`), the offline check (`npm run test:offline`), the contract (`make test`, and with `HUBD_ARGS="--profile small"`), and the memory ceilings (`make memory`) are the floor: run them first. A pass that starts from a red floor reports that first.

## Who it is for, and what that asks

The person the hub is built for decides what "good" means here; read every lens through them.

- **One learner, self-directed, working in small steps, irregularly.** So: picking up where they left off matters more than anything new; nothing may depend on remembering how it was done last time.
- **Neurodivergent (ADHD, autism, dyslexia are the ones the hub has already been shaped for: reading focus, roomy text, OpenDyslexic and Atkinson Hyperlegible, quiet themes).** So: low cognitive load, predictable places and words, few things moving, no surprise, no punishment for a slip (undo rather than "are you sure"), sensory control (colour, motion, density), and help for working memory (where was I, what was I doing, what is next).
- **On an iPhone, as a home-screen app, often with the hub out of reach** (`CLAUDE.md`, "The reader on a phone, offline"). So: offline is the normal case, not an error; storage and its limits are real; touch, one hand, small screen, no hover, no tooltips.
- **On a computer, beside the files.** So: keyboard, wide screens, two documents at once, the hub's own machine trusted.
- **Several agents change it, each knowing only the docs.** So: the docs are part of what is evaluated.

## The states to look in

Most misses are a state nobody looked at. Before any lens, choose the cells this pass covers and say which were left out:

| dimension | values |
|---|---|
| device | phone (390 wide; 320 for the narrowest), phone on its side (844×390), tablet (768), computer (1440), a narrow desktop window (700) |
| way around | the file list; search to get around |
| connection | connected; server stopped (not only the browser's offline switch); server back; another hub |
| storage | plenty; nearly full; refused (QuotaExceededError); not persisted (Safari's 7-day eviction) |
| content | empty workspace; the sample; 20,000 files; long names; a book; a PDF; media; a file of saved links; a locked folder; a folder served where it is |
| look | a light theme, a dark theme, the worst theme in the contrast table; text size A+ ×4; roomy; reading focus; soft edges; OpenDyslexic |
| who | this machine; a paired device; a device not paired; another site; a page from another hub |
| input | mouse; keyboard only; touch; screen reader; voice (only the names it would say) |
| history | first run; returning after a week; mid-task (a note half written, a selection, an upload) |

## The lenses

Each lens: what to ask, how to measure, and the bar. "Phone" and "computer" are separate verdicts.

### 1. Jobs and flows

The jobs, in the order they matter: read; select and highlight; write a note on something; find a thing; get back to where I was; get around (into a folder, up, back); keep something for offline; listen while reading; add files; answer and follow notes.

- Walk each job end to end on both devices, both ways around, and count: presses, screens, text typed, and the places the next step was not visible. Write the count down; next pass compares.
- Bar: each of the first five jobs in at most three presses from anywhere; nothing that needs a tooltip to find (touch has none); the next step always on screen.
- Look for: two ways to do one thing that behave differently; a control that does nothing in one mode (the `×` of 54, the drawers of 58); a step that silently fails.

### 2. Information hierarchy and layout

- For each page: what is the one thing it is for, and is that the first thing seen? Squint (or blur the screenshot): what stands out? Count what is on screen before the content starts.
- Bar: the page's subject in the first screenful on a phone; status and tools below or beside it, not above; no control over content (overlaps); one scroll at a time (no box that scrolls inside a page that scrolls); the same thing in the same place on every page.
- Look for: duplicated controls (two magnifiers), repeated names (the title three times), labels cut to "Learn…".

### 3. Visual design and themes

- The contrast table from `npm run evaluate`, every theme. A type-size count per page, and the distinct sizes in the style sheet. Icons: one weight, one style. Buttons: one rule for which look means what (`REVIEW.md`, "Consistency").
- Bar: body text 7:1 (comfortable for long reading, WCAG AAA); secondary text and links 4.5:1; marks and borders that say something (status dots, field edges, focus) 3:1; every theme meets these or is labelled as decorative; status colours are theme tokens, not fixed values; at most six type sizes, nothing under 12 px (13 on a phone).

### 4. Accessibility (WCAG 2.2 AA, and the cognitive guidance, COGA)

- axe on every page of the walk; then by hand what axe cannot see: keyboard-only through every job (Tab count to the note box; Escape closes what opened; focus returns where it was); screen reader names (VoiceOver on the iPhone, at least the top bar, a document, a note, the flyout); zoom to 200% and pinch on a phone; 320 px wide; reduced motion; targets.
- Bar: no critical or serious axe finding, but for the viewport's refusal of pinch zoom, which the user decided to keep (`REVIEW.md` 89: the controls are not pinched, text is enlarged by A+ and is 12 px or more, 13 on a phone; do not report it again unless that changes); targets at least 24×24 px, 44×44 on touch; a skip to the text and to the note box; no meaning by colour alone; every animation off under reduced motion.

### 5. Neurodivergent access

The lens most specific to this hub. Questions, with what would show a problem:

- **Load.** How many things compete for attention on a reading page? (Count controls in view while reading; the bar: the text and at most a handful of quiet controls.)
- **Predictability.** Does a control do the same thing everywhere? Do two modes of getting around double what must be learnt? Does anything change place or appear unasked (a box opening, a panel jumping)?
- **Working memory.** Is "where was I", "what was I doing", "what is next" answered without remembering? Is a half-written note ever lost? Is there a "next unanswered note"?
- **Sensory.** Can colour, brightness, motion and density each be turned down? Is there a theme with no pure white and no pure black, a dim one for night, one with the least colour? Is anything bright red for a normal state?
- **Reading.** Line length (about 60 to 75 characters), line spacing, typefaces for dyslexia, a reading ruler or focus, no justified text, no long italic runs.
- **Errors and recovery.** Is every destructive act undoable rather than asked about twice? Are messages calm, specific and say what to do next?
- **Language.** Labels in plain words, not codes; the same word for the same thing (kept/copied/on this device).
- **Time.** Nothing that times out a person; nothing that demands a reply.
- Bar: each question answered "yes" on both devices, or written down as a finding.

### 6. The phone, offline

`CLAUDE.md`'s rules are the bars: a download is reported only when read back and openable without the server; quota errors show what the browser reports; tested with the server's process stopped (`npm run test:offline`). Add: what happens after Safari's 7 days unpersisted; a note written offline and its later merge (51); the app reopened from the home screen with no network at all.

### 7. Security

Threat model, in the order of likelihood for this hub: a website the person visits reaching the hub on their machine or network; another device on the home network; a file put into the workspace (a book, a page, a PDF, a file of links, a note's markdown) trying to run or to reach out; a stolen or lost phone; a stolen copy of the state folder; a mistake by the person (or an agent) that destroys data.

- Run `test/pentest.py`: routes without pairing, other sites and host names, paths out of the workspace, writes over the hub's own files, names with control characters, parser edge cases (nesting, lengths, chunks, smuggling), an EPUB zip bomb with the server's memory watched, slow clients holding every connection.
- In the browser (`npm run evaluate`, "Hostile notes"; the browser suite's "content cannot act"): notes, documents, pages, books and SVGs that try to run code, frame, submit, restyle or fetch from elsewhere.
- By reading, each pass: every new route in `hub.cpp` against `API.md`'s "Security" (who may, what is checked, what is bounded); every new place the page writes HTML (`innerHTML`, `insertAdjacentHTML`); every new value kept in `hub.json` or `notes.json` (bounded, cleaned); every change to the certificates (`CERTIFICATES.md`).
- Bar: no `FIND` but the ones written down as accepted in `REVIEW.md`; nothing runs; nothing leaves the machine.

### 8. Memory, performance, stability

- `make memory` (both profiles, 20,000 files), `npm run evaluate`'s start-up table, the first load's size. Kill the server mid-upload, mid-note, mid-list; fill the disk; corrupt `notes.json` by hand; start a second server on the same port; run the browser suite twice in a row and note checks that fail only together (timing).
- Bar: within every profile's ceiling; text on screen in under 1 s on a computer and 2 s on a phone at 4× CPU; the page under 10 MB of heap with the sample; nothing grows with the number of files without a budget; no write over a file the server cannot read; a flaky check is a finding (its cause written down), not a re-run.

### 9. Data safety

Every path that writes: notes, settings, uploads, removals, kept copies, carried notes. For each: is there an earlier copy? Can a request, a bug or an agent replace it whole? Is a damaged file left alone? Is a refusal said, with what to do?

### 10. Docs and consistency

Do `API.md`, `REVIEW.md`, `TODO.md`, `hub/README.md` and `CLAUDE.md` say what the code does? Pick five claims at random and check each against the code or a request. A claim that is wrong is a finding.

## Finding what we do not know we do not know

The lenses find what someone thought to look for. These are for the rest:

1. **The state matrix.** Pick cells no one has tried (above): the narrow desktop window, search mode on a phone on its side, a locked folder offline. Most of the last month's bugs were in such cells (54, 58).
2. **Inversion.** For each job, ask how it could fail without anyone noticing, then look for that: a note that saves but lands on the wrong document; a copy shown as kept that the browser has evicted; a refusal that is swallowed.
3. **Boundaries.** Zero, one, many, too many, too long, empty, odd characters, wrong order, twice, at the same time, in the middle of something else.
4. **Ask the data.** Read `notes.json`, `hub.json`, the server's log, the browser's storage estimate, after a week of real use: what is in them that no one expected?
5. **Diff the docs with reality.** Every sentence that says "always", "never", "only" is a test to run.
6. **Someone else's eyes.** Each pass, one walk through as a person who has never seen the hub, on a phone, with no help: write down every hesitation. Different agents doing the same pass find different things; compare.
7. **Fail together, pass alone.** A check that fails in the full run and passes alone is telling something about timing, load or order.
8. **Time.** Change the clock; wait a week (Safari's eviction); come back after a month: what does "where was I" say?
9. **Scale and slowness.** 20,000 files, a 500 MB video, a 2,000-page PDF, a slow network (throttle to 3G), a slow CPU.
10. **The adjacent possible.** What do comparable tools (a read-later app, a notes app, an e-reader) do that a person would expect here? A missing expectation is a finding of its own kind.
11. **Write the unknowns down.** Keep a short list of what this pass could not test and why (no iPhone here, no Windows, no screen reader). The next pass starts there.

## Severity and the scorecard

| severity | meaning |
|---|---|
| critical | data lost, or someone not trusted gets in, or the reader cannot start |
| high | a core job cannot be done in a cell of the matrix; or a WCAG A failure |
| medium | a job is hard, slow or confusing; a WCAG AA failure; a security hole that needs an unlikely position |
| low | polish, consistency, a rare edge |

The scorecard, filled per pass and compared with the last (in `REVIEW.md`'s dated section): per lens, phone and computer, one of **meets**, **mostly**, **falls short**, with the one finding that most decides it.

## Where it goes

Findings into `REVIEW.md`, numbered on from the last, with *how it was found*, *confirmed* or *from reading*, the fix or the idea, and what was not checked. Planned work into `TODO.md` under a dated heading. A finding fixed in the same pass gets its check in the browser suite, the contract or `pentest.py`, so it stays fixed.

## The pass of 29 October 2026

On `main` at `6aa968c`, scratch hubs only. The floor: browser suite 57 of 58 (one check that fails only in the full run, 101), offline check, contract (293), small profile and memory all passed. Then the lenses; the findings are 86 to 101 in `REVIEW.md` ("An evaluation of main, 29 October 2026"). Not covered: a real iPhone and VoiceOver, Windows and macOS, a real trackpad, another hub, a locked folder, 20,000 files in the browser.

| lens | phone | computer | what decides it |
|---|---|---|---|
| 1. jobs and flows | mostly | meets | two search buttons in the phone's top bar in search mode (95) |
| 2. hierarchy and layout | falls short | mostly | the front page's title below two boxes; the contents button over the title; the next-folder line over a file's name (95, 96) |
| 3. visual design and themes | mostly | mostly | Sun Sound fails all but its body text; links in four themes; code comments in fifteen (92) |
| 4. accessibility | falls short | mostly | pinch zoom refused; controls nested in controls; 52 Tab presses to the note box; targets under 24 px (89 to 91, 93). *Since, the same day:* skip buttons (Tab, Tab, Enter), no target under 24 px, no text under 12, pinch kept refused by decision; left: 90, the names of 91, 44 px on touch |
| 5. neurodivergent access | mostly | mostly | strong base (focus, roomy, typefaces, quiet themes, undo); two ways around to learn, status boxes before the content, no low-stimulus or dim theme (94, 97). *Since:* the six reading-comfort themes (97) |
| 6. phone offline | meets | n/a | the offline check passes; not tried on the iPhone itself |
| 7. security | mostly | mostly | an upload could replace the notes (86, fixed); a device on the network can hold every connection (88) |
| 8. memory and performance | meets | meets | 7 to 8 MB heap; 1.3 to 1.6 s to text at 4× CPU; 1.14 MB first load, uncompressed (98) |
| 9. data safety | mostly | mostly | 86 fixed; one note may be 900 KB (99) |
| 10. docs | meets | meets | the docs matched every claim checked |
