// Margins on a page of things (2 December 2026, asked: "pages like the music page, inbox and home need margins on the
// left and right - they will feel more digestable and less visually overwhelming which will help navigate the huge
// libraries", and "appropriately measure them for a mobile, they may not be the same for the phone PWA"; REVIEW.md 253;
// then #129's greater margins, and "See where the other conflicting margin changes could be improved even more, balance and
// viewability": one edge at each side, two cards across a phone, REVIEW.md 255).
// A quick check, no server and no browser: what the page's stylesheet is made of. Measured drawn (a computer, a tablet,
// three phones, a phone on its side with a notch's safe areas) when it was made: TODO.md, "Margins on a page of things".
import { readFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';

const hub = join(dirname(fileURLToPath(import.meta.url)), '..');
const html = readFileSync(join(hub, 'index.html'), 'utf8'), app = readFileSync(join(hub, 'app.js'), 'utf8');
const css = html.slice(html.indexOf('<style>'), html.indexOf('</style>'));
let failed = 0;
const check = (ok, what) => { console.log(`${ok ? 'ok  ' : 'FAIL'}  ${what}`); if (!ok) failed++; };

// The media query a rule sits in: the last @media opened before it whose block it is inside ('' at the top level).
const mediaOf = (at) => {
  let depth = 0;
  for (let i = at - 1; i >= 0; i--) {
    if (css[i] === '}') depth++;
    else if (css[i] === '{') {
      if (depth) { depth--; continue; }
      const head = css.slice(css.lastIndexOf('\n', i) + 1, i).trim();
      if (head.startsWith('@media')) return head;
    }
  }
  return '';
};
const rules = (re) => [...css.matchAll(re)].map((m) => ({ text: m[0], media: mediaOf(m.index) }));

// What a page of things is: one list of what it holds, the same in every rule that asks.
const THINGS = ':is(.library, .browse, .thumbs, .accList, .tagList, .collWrap, .folderTiles)';
const lists = [...css.matchAll(/:has\((?:> \.md )?(:is\(\.library[^)]*\))\)/g)].map((m) => m[1]);
check(lists.length >= 4 && lists.every((l) => l === THINGS), `every rule of a page of things asks the same list, ${THINGS} (${lists.length} rules${lists.some((l) => l !== THINGS) ? '; differing: ' + [...new Set(lists.filter((l) => l !== THINGS))].join(' ') : ''})`);
check(app.split("el('div', 'collWrap')").length === 2 && /function collectionTable\(/.test(app), '.collWrap is made in one place, collectionTable, which only pages of things draw: a document never matches');

// The gutter is one variable, read in one place: the scroller's padding.
const base = rules(/^\s*\.scroller \{[^}]*\}/gm).filter((r) => !r.media);
check(base.length === 1 && /padding: 0 var\(--page-side, 32px\)/.test(base[0].text), "the scroller's padding is 0 var(--page-side, 32px), read in one place");

// A document's margins (7 December 2026, asked: "would like margins on markdown files, more margins, and maybe actually
// full margin controls next to text size controls on each eligible type of document, markdown, epub etc"; REVIEW.md):
// wider than they were, and the reader's own "margins" (view.margin, --doc-margin) added at each side and taken off
// the column, on a document drawn as text (.scroller.docPage) and on a book's page (dressBook) alike.
const docs = rules(/^\s*\.scroller\.docPage \{[^}]*\}/gm);
const phoneQ = '@media (max-width: 760px), (pointer: coarse) and (max-height: 500px)';
check(docs.some((r) => !r.media && /--page-side: clamp\(0px, calc\(48px \+ var\(--doc-margin, 0px\)\), 30%\)/.test(r.text)), "a document on a computer: 48 px at the least and the reader's margins, never over 30% of the pane a side");
check(docs.some((r) => r.media === phoneQ && /--page-side: clamp\(0px, calc\(24px \+ var\(--doc-margin, 0px\)\), 30%\)/.test(r.text)), "a document on a phone: 24 px (it was 16) and the reader's margins");
check(docs.every((r) => !/padding/.test(r.text)), "a document sets only the variable, never the padding: a phone on its side keeps its safe areas");
check(/^\s*\.scroller\.docPage > \.md \{ max-width: max\(16em, calc\(40em - 2 \* var\(--doc-margin, 0px\)\)\); \}/m.test(css), 'the column gives up what the margins take, and is never under 16em');
check(/el\('div', 'scroller' \+ \(v\.plain \? ' docPage' : ''\)\)/.test(app) && app.split("' docPage'").length === 2, 'docPage is given in one place, drawDoc, to a document drawn as text: never a front page or a page of things');
check(/const MARGIN = \{ step: 8, least: -24, wide: 48, phone: 24,/.test(app) && /MARGIN\.small\.matches \? MARGIN\.phone : MARGIN\.wide\) \+ \(view\.margin \|\| 0\)\}px, 30vw\)/.test(app), "a book's page has the same margins, written into it from the same numbers (dressBook)");
check(/id="mgLess"/.test(html) && /id="mgMore"/.test(html) && html.indexOf('id="bigger"') < html.indexOf('id="mgLess"') && html.indexOf('id="mgMore"') < html.indexOf('id="roomyToggle"'), 'the margins are set right under the text size, in the Look');
check(!/look = \{[^}]*margin/.test(app), "the margins are this device's own: not sent with the look (a phone and a computer want different ones)");

// On a computer: a column of its own, centred, with margins that grow with the pane.
const computer = '@media (min-width: 761px)';
const side = rules(/^\s*\.scroller:has\(> \.md :is\([^)]*\)\) \{[^}]*\}/gm);
const desk = side.find((r) => r.media === computer);
const clamp = /--page-side: clamp\((\d+)px, (\d+)%, (\d+)px\)/.exec(desk?.text || '');
check(!!clamp && +clamp[1] === 24 && +clamp[2] === 9 && +clamp[3] === 144, `a computer's gutter grows with the pane: clamp(${clamp ? `${clamp[1]}px, ${clamp[2]}%, ${clamp[3]}px` : 'none'}), 24 px at the least (a narrow pane, as a phone)`);
check(side.every((r) => !/padding/.test(r.text)), 'a page of things sets only the variable, never the padding: a phone on its side keeps its safe areas (its own rule sets the padding)');
const col = rules(/^\s*\.md:has\(:is\([^)]*\)\) \{[^}]*\}/gm).find((r) => r.media === computer);
const em = +(/max-width: (\d+)em/.exec(col?.text || '')?.[1] || 0);
check(em === 52, `its column is narrower than it was (72em) and wider than the reading measure (40em): ${em}em, centred by .md's own auto margins`);
check(/^\s*\.md \{[^}]*margin: 0 auto;/m.test(css), '.md is centred (margin: 0 auto)');
check(rules(/^\s*\.md:has\(:is\([^)]*\)\) > :is\(p, ul, ol, blockquote, pre\) \{ max-width: 40em; \}/gm).some((r) => r.media === computer), 'its paragraphs keep the reading width (40em)');
const front = rules(/^\s*\.scroller:has\(> \.md \.library\) > :is\(\.latestRow, \.frontPics\) \{[^}]*\}/gm).find((r) => r.media === computer);
check(new RegExp(`max-width: ${em}em`).test(front?.text || ''), `the front page's boxes and pictures over its title take the same column (${em}em)`);

// A phone's own gutter, measured for it: 16 px for documents, 24 or 32 for a page of things.
const phone = '@media (max-width: 760px), (pointer: coarse) and (max-height: 500px)';
check(rules(/^\s*\.scroller \{ --page-side: 16px; \}/gm).some((r) => r.media === phone), "a phone's gutter is 16 px, in the phone's media query");
check(side.some((r) => r.media === phone && /--page-side: 24px/.test(r.text)), '24 px on phone library pages');
check(side.some((r) => r.media === '@media (min-width: 414px) and (max-width: 760px)' && /--page-side: 32px/.test(r.text)), 'a page of things on a large phone (414 px and wider) has 32 px');
check(!rules(/^\s*\.scroller \{[^}]*\}/gm).some((r) => r.media === phone && /padding/.test(r.text)), "a phone's own .scroller rule sets the variable, not the padding");
const land = rules(/^\s*\.scroller \{[^}]*\}/gm).find((r) => r.media.startsWith('@media (pointer: coarse) and (max-height: 500px) and (orientation: landscape)'));
check(/padding: 0 max\(var\(--page-side, 16px\), env\(safe-area-inset-right\)\) 0 max\(var\(--page-side, 16px\), env\(safe-area-inset-left\)\)/.test(land?.text || ''), 'a phone on its side: the padding itself, clear of the camera\'s cut-out (the safe areas), on a page of things too');

// Two edges, the column's (REVIEW.md 255): no group of a page of things is capped or set in on its own, so its
// headings, lines, tiles and cards start where its title does and end where its rule does.
const groups = /\.(kindTiles|folderTiles|panels|homeApps|cardSize|tiles|sets)\b/;
const capped = [...css.matchAll(/([^{}]+)\{([^{}]*)\}/g)].filter((m) => groups.test(m[1]) && /--group-inset|margin-inline-start|max-width: \d+(?:\.\d+)?rem/.test(m[2]));
check(!capped.length && !/--group-inset/.test(css), `no group of a page of things is capped or set in on its own: one left edge, one right edge${capped.length ? ` (${capped.map((m) => m[1].trim().split('\n').pop().trim()).join('; ')})` : ''}`);
// A phone's galleries aim at the card's own size, so two cards go across at the usual size, not one.
check(rules(/^\s*\.thumbs \{ --gallery-card: var\(--card, 150px\); \}/gm).some((r) => r.media === phone), "a phone's galleries aim at the card's own size (two across at the usual 150 px), a computer's at a quarter more");

// What the narrower column showed up: the Studio's tile on the front page cut its name for its words.
check(/\.kindTile\.studioTile b \{ flex: none; \}/.test(css) && /\.kindTile\.studioTile small \{[^}]*min-width: 0;[^}]*text-overflow: ellipsis/.test(css), "the Studio's tile keeps its name whole; its words give way first");
// The shelf uses grid and loose files use columns, with the same target width from the size slider.
check(/\.thumbs \{ --gallery-card: calc\(var\(--card, 150px\) \* 1\.25\); columns: var\(--gallery-card\)/.test(css) &&
  /\.thumbs\.shelf \{[^}]*minmax\(min\(var\(--gallery-card\), 100%\), 1fr\)/.test(css), 'file and book cards use the wider slider size and fit a narrow pane');
// The inbox's rows of cards are counted from the column's own width, so they follow it.
check(/function inboxCols\(article\) \{\s*const w = \(article\?\.clientWidth/.test(app), "the inbox counts its cards across from the column's width (inboxCols), not the window's");

if (failed) { console.log(`\n${failed} failed`); process.exit(1); }
console.log('\nmargins on a page of things: all passed');
