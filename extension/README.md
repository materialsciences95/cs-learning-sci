# cs-learning video notes (browser extension)

Timed notes on a video where it plays (YouTube, Vimeo, a course site, any page with an HTML5 video), kept in this browser and exported as a file for cs-learning. The plan, the reasons and what is still to come are in [`../EXTENSION.md`](../EXTENSION.md). Chrome, Edge, Brave and Arc (Chromium 116 or later); not yet Firefox or Safari.

## Putting it in the browser

1. From `hub/`: `npm run extension:build` (on Windows `npm run extension:build:win`). It makes `extension/build/`.
2. Open `chrome://extensions` (`edge://extensions` in Edge), turn on **Developer mode**, press **Load unpacked**, and choose `extension/build/`.
3. Pin its button to the toolbar if you like. After a change here, build again and press the extension's reload arrow on that page.

## Using it

- On a page with a video, press the extension's button (or `Alt+Shift+N`). The timeline appears under the video. Press again, or **hide**, to put it away.
- **mark** (or `Alt+Shift+M`, from anywhere on the page) marks where it is playing; pick a colour to keep the mark, and type to write a note on it (Enter saves, Escape closes). Drag along the timeline to mark a stretch; **end at** stretches the mark you just made to where it is playing now. Press a pin to go there and edit or delete that note. The note being passed shows beside **mark** as it plays.
- **all notes** opens the side panel: every note on this video (press a time to play from there; edit; delete), every other video with notes, and **export**.
- The shortcuts can be changed at `chrome://extensions/shortcuts`. YouTube's own `M` mutes, which is why the extension's is not plain `M`.
- Export writes `video-notes-<date>.json`. Importing it into cs-learning is the next step (`../EXTENSION.md`, step 2), not built yet.

## What it can and cannot see

- It can reach a page only after you press its button there, and only that tab, for that visit. It asks for no other site, and makes no network requests at all.
- The timeline and everything you type are in a frame of the extension's own: the page cannot read the notes, nor hear the keys typed in them. The script it puts into the page passes only times and the video's name.
- The notes are in the extension's own storage in this browser profile. Removing the extension removes them: export first.

## Testing

From `hub/`: `npm run test:extension`. It runs `test/unit.mjs` (video names from addresses, the timeline's arithmetic) and `test/extension.mjs`, which loads the extension into Playwright's own Chromium and tries it on pages it makes itself, at the addresses they claim (a YouTube watch page, a course site), without going to the internet: marking, notes, stretches, going to a pin, another video in the same page, an advert, the side panel, the export, and that the page sees none of the notes or keys. It needs that Chromium (Chrome and Edge no longer load an extension from the command line): `npx playwright-core install chromium` once, or `HUB_TEST_BROWSER=<path to a Chromium>`. The test build (`build-test/`) is open to every site, since a test cannot press the browser's button; the real one is not.

Not tested here: YouTube itself (try it by hand), the browser's own button and shortcuts, the side panel opened as a panel rather than a page.
