# From tabs to activities: UX proposals for the hub

Written 24 November 2026, from the "Operating environment vision" conversation and a read of `claude/new-system` (commit `67cf97c`). A proposal, not code: nothing here is built. Every item says what it builds on, so whoever picks it up starts from the existing piece rather than a new one.

## The one idea

The conversation lands on two principles:

1. **Preserve the context of an activity, not just its contents.**
2. **Make it easy to put an activity down without losing it, and easy to pick it up without reconstructing it.**

The hub already does more of this than most software. It remembers a lot, but it remembers it in **separate pieces that never meet**:

| What the hub already remembers | Where (`hub/app.js` unless said) | Kept |
|---|---|---|
| The two panes, their tabs, the one in front | `state.panes`, `save()` → `layout:<root>` | this device |
| Where each document was left (300 most recent; a PDF as page + offset) | `keepPlace`, `pos:<root>` | this device |
| The section you were reading and your last note | `noteWhere` → `where:<root>`, `whereParts` | this device |
| "Where was I" after two hours away | `showWhereWas`, `AWAY` | this device |
| The last 12 things opened | `state.recent` | this device |
| The last document opened in each folder ("quick open") | `state.last`, `paintQuick` | this device |
| What was playing, ready again and paused | `resumeHeard` | this device |
| The Writings piece and its outline | `weave.js`, `Apps/Writings/writings.json` | every device |
| Collections, tags, sheets, pins, auto-download | `hub.json` | every device |

So the proposal is mostly to **join these into one object, the scene**, and give it two verbs: *put down* and *pick up*. A scene is "what you were doing with those things", where a collection is only "what belongs together".

A scene stores **relationships, not pixels**: this is the focus, this sits beside it, these are at hand, this track was at 12:43, the draft was at section 3. Each device then lays the same scene out its own way: two columns on the Mac, one thing in focus on the iPhone with the rest one swipe away.

## Ranked: cheapest and most valuable first

Sizes are rough: **S** is a day or less, **M** a few days, **L** a week or more.

### Tier 0: tweaks that need no new data (do these first)

**0.1 "Where was I" restores the whole arrangement (S).**
Today the card offers "You were reading X" and "Your last note". It should also offer **"Pick up everything"**, which puts back both panes and their tabs, each at its place, plus the paused track. That information is already in `layout:`, `pos:` and the player's resume. To make it work, keep a copy of `state.panes` and the track/time whenever the reader goes out of sight (`visibilitychange`, where `markSeen` already runs). The card then shows what is different from now ("3 documents, a track at 12:43"). This one change gets most of "easy to pick up".

**0.2 "Put down" (S).**
One action, in the tab bar's menu and as a key (for example ⌘. , checked against `keys.js`'s `SHORTCUTS`). It snapshots the arrangement as above, pauses the player, and clears the screen to the short home. It is the digital version of leaving the desk set up and walking away. It deletes nothing, and the next "Where was I" or 0.3 brings it back. On a phone it lives in the full-screen toggle's long-press or the note box's idle line, never as a new button on a list's line (`REVIEW.md` 125).

**0.3 Recent arrangements in "Where you were · Lately" (S).**
The search's first panel (`drawNow`, `seekPanel('where', …)`) lists single documents. It should first list the last **three arrangements**, each as one line ("Discrete math 4.1 + notes + Writings · yesterday"), with the single documents below. Arrangements come from 0.1/0.2 snapshots, deduplicated by their set of documents. There is nothing to name and nothing to manage. This covers the conversation's "current activity: remembered without asking you to manage it".

**0.4 Hold interruptions while you're immersed (S).**
While a document is full screen (`body.bare`, the phone's default since `REVIEW.md` 170), hold back what doesn't need you now: "a newer version is ready", the sync dialog for anything that isn't a clash on what's open, and the "Where was I" card. Show them on the next put-down, return to the short home, or exit from full screen. A dot on the full-screen toggle can say "something is waiting" without saying what. This addresses "attention spent on the interface". It costs little and is fully undoable.

**0.5 One transient thing at a time (S).**
A general rule to write into `CLAUDE.md` beside "Sizes and buttons": at most one card, toast or flyout that wasn't asked for is on screen at once, and a new one waits until the last one closes. The "Where was I" card, TAATAP's word, the newer-version button and sync notices can currently stack.

**0.6 The short home's "Where you were" becomes the current scene's card (S).**
The short home (`ORGANIZATION.md` §9, item 5) already ends with the last one or two items. Make it one card that names the arrangement and has one primary button, "Pick up" (`.main`). This is the "Resume activity" card from the conversation's mock-up, built from parts that already exist.

### Tier 1: scenes as a thing you can keep (the main build)

**1.1 The scene, as data (M).**
Put it in `hub.json` as `"scenes"`, kept on the device and sent when the hub answers, the same way `"sheets"` works (`server-cpp/API.md`; synced one at a time with a rev, as collections are since step 6½). The shape:

```json
{ "id": "…", "name": "", "ts": "…", "opened": "…",
  "focus":  { "ref": "path or sha", "place": "p87.240" },
  "beside": [{ "ref": "…", "place": "…" }],
  "atHand": [{ "ref": "…" }, { "ann": "<note id>" }, { "coll": "<collection id>" }],
  "player": { "ref": "…", "t": 763 },
  "writing": { "piece": "…", "block": "…" },
  "panel": { "notes": true, "sheet": "<sheet id>" },
  "question": "" }
```

Like a sheet, a scene holds **references, never copies**. `ref` should follow step 8's content identity (`ORGANIZATION.md` §10) where it is built, so a scene survives a file being moved. `question` is optional: one line of what you were thinking about, the most useful single thing to find again a month later.

**1.2 Keep this as a scene (S on top of 1.1).**
In the tab bar's menu: "Keep as a scene…", with a dialog that has an optional name (default: the focus's title and the date), the optional question, and Tags (`tagField`). Unnamed snapshots (0.3) can be promoted from their line's menu. Following the house rule, "Open" comes first in that menu (`openOf`).

**1.3 Laid out per device (M).**
- **Computer:** focus in the main pane, the first `beside` in the right pane, `atHand` as background tabs, the notes panel as saved, Writings in a tab if `writing` is set.
- **Phone:** focus full screen. The rest of the scene goes on **one strip at the foot**, a sheet like the player's (`openPlaySheet`, `swipeDown`) that lists the scene's other things as small cards. One press swaps a card into focus, and the one that was in focus goes back to the strip. A swipe in from the right edge could open the strip, but that needs checking against the existing left-edge swipe and the lightbox's swipes. This is "one focus, references a gesture away".
- The scene owns the relationships. Each device lays them out for itself, and nothing is stored about screen size.

**1.4 Where scenes live (S).**
Following "Keep the list's controls few" and "Panels that open where they are", scenes don't get a section of their own:
- They're a panel in the search opened empty, between "Where you were · Lately" and "Tags".
- They're a line in the nav's "Lately" (most recent scenes and collections, together).
- They can be pinned like anything else (`state.pinItems`).

**1.5 "Take this with me" (M; the offline requirement).**
A scene's menu offers to keep everything it refers to on the device. This reuses `autoKeep` (`hub/js/autokeep.js`, `autoExpand` gets a case for a scene), so `keepAll`/`keepCopy` read each copy back before counting it, and a refusal for room is said with what the browser reports (`noteRefusal`). A PDF brings its viewer (`keepViewer`), and a book or a track brings its company. A scene is said to be ready offline only when every item has been read back. If any item fails, the scene card says which one and why. Test it with the server's process stopped (`npm run test:offline`, a new part `scene`).

**1.6 Dormant by default (S).**
A scene not opened in 60 days folds into a closed "Put away" group in its panel. It is never deleted by itself and never counted in a badge. The conversation's warning about "hundreds of forgotten states" is answered by quiet folding, not by cleanup chores.

### Tier 2: the activity as the organizing unit

**2.1 A scene can grow from a collection or a tag (M).**
A collection's page (`collectionBody`) gets "Start a scene from this…". It opens a picker of a few items to put in focus and beside, and the scene keeps a link back (`atHand: [{coll}]`). That gives you the conversation's distinction in practice: the collection is the 40 books, and the scene is the two passages and the draft.

**2.2 What's at hand follows the activity (M).**
While a scene is open, a few things default to its materials:
- Writings' **Bring in** (`wrPick`) opens filtered to the scene's documents and collection, so the passage you marked yesterday is the first line.
- The notes panel can show a sheet (`sheetBody`) limited to the scene's documents: the scene's own commonplace book.
- Search ranks the scene's items first.

This is the "open the article and immediately see the passage you marked yesterday" moment. It needs nothing new beyond the scene's list of references.

**2.3 Reusable setups (M, later).**
A scene with no documents, only roles and settings, works as a template ("Close reading: PDF full screen, notes panel open, highlight types X and Y"; "Writing: Writings in focus, Bring in on tag T beside"). It is offered in "Keep as a scene…" as "Keep as a setup". Wait until a few real scenes exist before designing these: the conversation is right that setup must not come before doing.

**2.4 Ambient and immersive as two named states (M).**
- **Immersive** is what 0.4 makes of full screen: bars away, interruptions held, the scene strip closed.
- **Ambient / table** is new. It's a calm, glanceable page for a phone or tablet lying on a table or propped up: the current scene's focus at a large type size, the playing track's name and time, the scene's question, and nothing to operate except "Pick up". It is the e-paper idea as a page: still, legible, interruptible. Put it in the Look menu or as a key. It's cheap to build because it only draws what the scene already holds.

### Tier 3: social objects, private by default

The conversation's strongest point is the **right to work privately and invite others deliberately**. The hub's rule that nothing leaves the user's devices (`CLAUDE.md`, "Notes") is already that. So everything below is an explicit export made on the device, never a feed and never automatic.

**3.1 A passage card (M).**
From a note's menu: "Make a passage card…". It's one self-contained object holding the quoted words, the document's title and place, your note and replies, any pictures in the note, and, for a scan, **the crop of the photographed page** where the highlight is. It is made on the device as a single HTML file and a PNG, and handed to `navigator.share` (the share sheet) or saved. This extends `copy.js` (`copyNote` already makes the rich text) and can reuse `hub/js/thumbs.js` to draw a page small. Nothing is sent by the hub itself.

**3.2 Handwriting as a first-class mark (L; builds on the planned "just highlight").**
`TODO.md`, "Scanning, next" already plans a per-document "Read the text" switch with box highlights for handwriting. When that's built:
- A box highlight on a scan **is** the handwritten mark. It should show as the photo's crop everywhere a highlight's words would show (the notes panel, sheets, Writings' embeds, passage cards), never as OCR gibberish.
- A note can be a sketch: a small drawing pad in the note box (Pencil on an iPad, a finger on the phone), saved as a picture in `inbox/` the way a pasted picture is (`![…](inbox/…)`). That keeps the existing note format.
- Keep saying plainly that the OCR reads handwriting poorly. The point of the design is that it doesn't need to.

**3.3 A scene as a file you can hand someone (M).**
"Share this scene…" makes a `.scene.zip` holding the scene's JSON and **only the passages and notes you tick**, plus the files you choose to include. It is made on the device and shared through the share sheet. Another hub opens it as a read-only scene with "Keep a copy". This is the conversation's "sharing an orientation toward the material", done as an object handed over, like an annotated book, not a synced workspace.

**3.4 The reading table (L; a change to who may connect).**
During a gathering, the hub could serve one scene, read-only, to guests on the home network for a limited time, and guests could leave timestamps, notes and photos that arrive as a pile you review before keeping. This is the most "social technology" idea in the conversation and also the riskiest: it changes who may connect and what is served, so it needs `REVIEW.md` and `CERTIFICATES.md` entries and your explicit word before any design work. It's listed so it isn't lost. Do 3.1 and 3.3 first: they deliver most of the value with no new access.

**3.5 A listening session (S to M).**
Timestamps already exist (`stamps.js`, "+ timestamp", Export). For playing something with people in the room, a "session" switch on the player sheet would make "+ timestamp" one big button, and each press records a timestamp plus an optional voice memo (`memo.js`) for "what someone said here". Export it as one passage-card-like page afterwards. It uses existing parts only.

## Small layout tweaks noticed while reading

- **The tab bar's "+" and "to the right →" are window management.** Once scenes exist, the phone shouldn't show tabs at all, only the focus and the strip. On a computer the tab bar stays, since it suits comparing.
- **"Where you were · Lately" is shut until pressed.** In Search mode, the first line of it (the current arrangement, 0.3) could be open by default, since it's the most likely next move. Everything else stays shut.
- **Quick open on a folder's line** (`paintQuick`) is a scene in miniature. When scenes exist, a folder or tag whose last arrangement was a scene could offer "Pick up" there instead of the last single document.
- **The Look menu** gains Ambient (2.4). Otherwise it stays as is.
- **Wording.** Settle on "Pick up" and "Put down" for the two verbs everywhere (card, menu, keys, the contents button's list). The hub's wording is already unusually plain, and this fits it.

## Decisions for you (one each, with a recommendation)

1. **A place you go, or a layer that follows you into other apps?** I recommend **a place**. Writings and YouTube Shelf already open inside the hub, and the suite's other apps stay their own. A scene can name an app by its address in `atHand`, but the hub shouldn't try to watch other programs.
2. **Scenes on every device or per device?** I recommend **every device** (in `hub.json`, like sheets), with each device's own layout. That's what makes "start on the Mac, pick up on the phone" work.
3. **Do the unnamed snapshots (0.1 to 0.3) sync?** I recommend **no**. They stay on the device that made them, and only a scene you keep travels. That keeps the hub's file small and avoids every device's clutter landing on every other device.
4. **The reading table (3.4):** leave it parked until 3.1 and 3.3 have been used.

## Suggested order

0.1 → 0.2 → 0.3 → 0.4/0.5 → 0.6, then 1.1 → 1.2 → 1.3 (phone strip first) → 1.5 → 1.4 → 1.6, then 2.2 → 2.1 → 3.1 → 2.4, and the rest as wanted.

Tier 0 is about a week of small branches, and each piece is usable alone. Under the organization rule (`CLAUDE.md`), it would branch from `claude/new-system` if it counts as part of that work. Otherwise it would come off `main` with a pull request.

## Not checked

This is from reading the code and docs, not from running the hub. In particular:
- I haven't checked whether a right-edge swipe (1.3) conflicts with gestures on an iPhone.
- I haven't checked whether `navigator.share` with files (3.1, 3.3) works from the installed home-screen app on the user's iOS version. It should be tried there first.
- Nothing about the iPhone has been seen.
