// The shape of a PDF highlight's words (hub/js/lines.js). `npm run test:lines`.
import assert from 'node:assert/strict';
import { shapedQuote, flatQuote, richQuote, charStyles, fontStyle, pdfRuns, pdfLinkBoxes, BOLD, ITALIC, MONO } from '../js/lines.js';

let n = 0;
const ok = (name, fn) => { fn(); n++; console.log('ok', name); };

// A page made of lines, each [words, x1 (its right end), font size]; laid down the page 14 points apart, `gap` more
// above the line where it is given. Returns { text, lines } as the engine's `unitText` has them.
function page(rows) {
  let text = '', y = 800;
  const lines = [];
  for (const [words, right = 500, size = 11, gap = 0] of rows) {
    y -= 14 + gap;
    const start = text.length;
    text += words;
    lines.push({ start, end: text.length, fontSize: size, bbox: { x0: 50, y0: y, x1: right, y1: y + size } });
    text += ' ';
  }
  return { text, lines };
}
const whole = (p) => ({ ...p, start: 0, end: p.text.length });

ok('a paragraph that runs over lines is one paragraph, a hyphen at a line\'s end kept and joined with no space', () => {
  const p = page([['The fellowship runs for twelve months begin-'], ['ning in June, and asks for a self-'], ['contained commitment of your full time.', 180]]);
  assert.equal(shapedQuote([whole(p)]), 'The fellowship runs for twelve months begin-ning in June, and asks for a self-contained commitment of your full time.');
});

ok('bullets each on a line of their own', () => {
  const p = page([['Please list:', 140], ['• Your current role'], ['• Your organisation, and any affiliation that'], ['applies to the work', 200], ['• Your country', 150]]);
  assert.equal(shapedQuote([whole(p)]), 'Please list:\n• Your current role\n• Your organisation, and any affiliation that applies to the work\n• Your country');
});

ok('numbered and lettered items, and a form\'s short lines', () => {
  const p = page([['A full line of the page\'s ordinary text, as wide as most of its lines are on it'], ['and another one like it, so the page has its usual width to measure by.'], ['SECTION 1: Applicant Information', 300, 14, 12], ['Full Name * [Text field, 100 characters]', 330, 11, 6], ['Preferred Name* [Text field, 100 characters]', 340], ['1. Years of experience', 220], ['a) 0-2 years', 120], ['b) 3-5 years', 120]]);
  const from = p.text.indexOf('SECTION');
  assert.equal(shapedQuote([{ ...p, start: from, end: p.text.length }]), 'SECTION 1: Applicant Information\n\nFull Name * [Text field, 100 characters]\nPreferred Name* [Text field, 100 characters]\n1. Years of experience\na) 0-2 years\nb) 3-5 years');
});

ok('room between lines is a new paragraph', () => {
  const p = page([['One paragraph ends here.', 300], ['Another begins after some room and goes on', 500, 11, 12], ['to the next line.', 200]]);
  assert.equal(shapedQuote([whole(p)]), 'One paragraph ends here.\n\nAnother begins after some room and goes on to the next line.');
});

ok('over a page\'s foot: one running on is joined, one that ended is apart, a bullet on its own line', () => {
  const a = page([['A sentence that goes on over the foot of the'], ['page and', 120]]), b = page([['continues here.', 200], ['• An item'], ['After it.', 200, 11, 12]]);
  assert.equal(shapedQuote([whole(a), whole(b)]), 'A sentence that goes on over the foot of the page and continues here.\n• An item\n\nAfter it.');
  const c = page([['The end of a page.', 300]]), d = page([['The next page.', 300]]);
  assert.equal(shapedQuote([whole(c), whole(d)]), 'The end of a page.\n\nThe next page.');
});

ok('only the selected part of a page; flattened the same words', () => {
  const p = page([['Skip this line.', 300], ['• First'], ['• Second'], ['and not this', 300]]);
  const start = p.text.indexOf('• First'), end = p.text.indexOf('• Second') + '• Second'.length;
  const q = shapedQuote([{ ...p, start, end }]);
  assert.equal(q, '• First\n• Second');
  assert.equal(flatQuote(q), flatQuote(p.text.slice(start, end)));
});

ok('no lines known: the words as they are, white space made one', () => {
  assert.equal(shapedQuote([{ text: 'a  b\n c', start: 0, end: 8 }]), 'a b c');
  assert.equal(shapedQuote([]), '');
});


// ---- the look kept as markdown (richQuote) ----
// A page as above, each row also [words, right, size, gap, { bold: ['words'], italic: [...], code: [...], link: [['words', url]] }],
// x from `x` (default 50); each letter 5 points wide, so its box, the runs and the links can be laid down as PDF.js would.
function looked(rows) {
  let text = '', y = 800;
  const lines = [], geo = [], runs = [], links = [];
  for (const [words, , size = 11, gap = 0, look = {}, x = 50] of rows) {
    y -= 14 + gap;
    const start = text.length;
    text += words;
    for (let k = 0; k < words.length; k++) geo.push(x + k * 5, y, x + k * 5 + 5, y + size);
    lines.push({ start, end: text.length, fontSize: size, bbox: { x0: x, y0: y, x1: x + words.length * 5, y1: y + size } });
    const box = (w) => { const k = words.indexOf(w); return { x0: x + k * 5, x1: x + (k + w.length) * 5, y0: y - 2, y1: y + size }; };
    for (const [key, f] of [['bold', BOLD], ['italic', ITALIC], ['code', MONO], ['both', BOLD | ITALIC]]) for (const w of look[key] || []) runs.push({ ...box(w), f });
    for (const [w, url] of look.link || []) links.push({ ...box(w), url });
    text += ' ';
    geo.push(0, 0, 0, 0);
  }
  const geometry = new Float32Array(geo);
  return { text, lines, look: charStyles({ text, geometry, lines }, runs, links) };
}

ok('a form as the page had it: headings by size, bold labels, italic help, a link', () => {
  const p = looked([
    ['Letters of Intent Questions', 300, 22],
    ['Expected time to complete : 60 minutes', 300, 11, 8],
    ['A full line of the page\'s ordinary text, as wide as most of its lines are on it', 500, 11, 8],
    ['and another one like it, so the page has its usual width to measure the rest by.', 500],
    ['SECTION 1: Applicant Information', 300, 16, 12],
    ['Full Name * [Text field, 100 characters]', 330, 11, 8, { bold: ['Full Name'] }],
    ['If you reside in more than one place, the main one.', 330, 11, 0, { italic: ['If you reside in more than one place, the main one.'] }],
    ['See the application page for more.', 330, 11, 8, { link: [['the application page', 'https://example.com/apply (2)']] }],
  ]);
  assert.equal(richQuote([{ ...p, start: 0, end: p.text.length }]), [
    '# Letters of Intent Questions',
    'Expected time to complete : 60 minutes',
    'A full line of the page\'s ordinary text, as wide as most of its lines are on it and another one like it, so the page has its usual width to measure the rest by.',
    '## SECTION 1: Applicant Information',
    '**Full Name** \\* \\[Text field, 100 characters\\]\n*If you reside in more than one place, the main one.*',
    'See [the application page](https://example.com/apply%20%282%29) for more.',
  ].join('\n\n'));
});

ok('lists: bullets and numbers, a step in for each place further right, an item running on', () => {
  const p = looked([
    ['Please list:', 140],
    ['• Your current role'],
    ['• Your organisation, and any affiliation that', 500, 11, 0, {}, 50],
    ['applies to the work', 200, 11, 0, {}, 58],
    ['◦ A nested point with bold in it', 300, 11, 0, { bold: ['bold'] }, 70],
    ['1. Numbered one', 200],
    ['2. Numbered two', 200],
  ]);
  assert.equal(richQuote([{ ...p, start: 0, end: p.text.length }]), 'Please list:\n\n- Your current role\n- Your organisation, and any affiliation that applies to the work\n  - A nested point with **bold** in it\n1. Numbered one\n2. Numbered two');
});

ok('nothing but plain words: no markdown kept beside the quote', () => {
  const p = looked([['One paragraph ends here.', 300], ['Another begins after some room.', 300, 11, 12]]);
  assert.equal(richQuote([{ ...p, start: 0, end: p.text.length }]), '');
});

ok('bold and italic together, code, emphasis running over a line, and what markdown would read kept as written', () => {
  const p = looked([
    ['The call returns a value and', 500, 11, 0, { both: ['returns a value'], code: ['call'] }],
    ['goes on in bold here', 300, 11, 0, { bold: ['goes on in bold'] }],
    ['# not a heading, *not* emphasis', 300, 11, 10],
  ]);
  assert.equal(richQuote([{ ...p, start: 0, end: p.text.length }]), 'The `call` **_returns a value_** and **goes on in bold** here\n\n\\# not a heading, \\*not\\* emphasis');
});

ok('a line of its own all in bold, at the page\'s size: a heading; a bold label on a line with more: not', () => {
  const p = looked([['Heading four', 200, 11, 0, { bold: ['Heading four'] }], ['A paragraph under it that runs on for a while.', 300, 11, 10]]);
  assert.equal(richQuote([{ ...p, start: 0, end: p.text.length }]), '#### Heading four\n\nA paragraph under it that runs on for a while.');
});

ok('fonts read by name; PDF.js runs and links as boxes', () => {
  assert.equal(fontStyle('AAAAAA+LiberationSans-Bold'), BOLD);
  assert.equal(fontStyle('Arial-BoldItalicMT'), BOLD | ITALIC);
  assert.equal(fontStyle('TimesNewRomanPS-ItalicMT'), ITALIC);
  assert.equal(fontStyle('CMBX10'), BOLD);
  assert.equal(fontStyle('CMTI10'), ITALIC);
  assert.equal(fontStyle('CMMI10'), 0);
  assert.equal(fontStyle('CourierNewPSMT'), MONO);
  assert.equal(fontStyle('Helvetica'), 0);
  const runs = pdfRuns([{ str: 'Full Name', fontName: 'f1', transform: [9, 0, 0, 9, 6, 747], width: 43 }, { str: 'x', fontName: 'f2', transform: [9, 0, 0, 9, 60, 747], width: 5 }], { f1: { ascent: 0.9, descent: -0.2 } }, { f1: 'AAAAAA+Arial-Bold', f2: 'Arial' });
  assert.deepEqual(runs, [{ x0: 6, x1: 49, y0: 747 - 1.8, y1: 747 + 8.1, f: BOLD }]);
  assert.deepEqual(pdfLinkBoxes([{ subtype: 'Link', url: 'https://a.b/', rect: [10, 20, 5, 30] }, { subtype: 'Link', dest: 'x', rect: [0, 0, 1, 1] }, { subtype: 'Link', url: 'javascript:alert(1)', rect: [0, 0, 1, 1] }]), [{ x0: 5, x1: 10, y0: 20, y1: 30, url: 'https://a.b/' }]);
});

ok('the plain quote of the same words is as it was', () => {
  const p = looked([['Letters of Intent Questions', 300, 22], ['• Your current role', 300, 11, 8], ['and the page\'s own words after it, unselected, in its own size', 500, 11, 8]]);
  const end = p.text.indexOf('role') + 4;
  assert.equal(shapedQuote([{ ...p, start: 0, end }]), 'Letters of Intent Questions\n• Your current role');
  assert.equal(richQuote([{ ...p, start: 0, end }]), '# Letters of Intent Questions\n\n- Your current role');
});

ok('a list whose bullets are drawn, not written: lines set in, each of its own, a step further in for each place', () => {
  const p = looked([
    ['A full line of the page\'s ordinary text, as wide as most of its lines are on it'],
    ['and another one like it, so the page has its usual width to measure the rest by.'],
    ['Sub heading three', 300, 14, 10, { bold: ['Sub heading three'] }],
    ['First item with bold words', 300, 11, 6, { bold: ['bold'] }, 80],
    ['Second item', 300, 11, 0, {}, 80],
    ['Nested item', 300, 11, 0, {}, 110],
    ['A paragraph after, at the edge again, that runs on.', 300, 11, 10],
  ]);
  const from = p.text.indexOf('Sub');
  assert.equal(richQuote([{ ...p, start: from, end: p.text.length }]), '### Sub heading three\n\n- First item with **bold** words\n- Second item\n  - Nested item\n\nA paragraph after, at the edge again, that runs on.');
});

ok('a bold label, then a line wholly in italics under it: a line of its own, though the page ran them on', () => {
  const p = looked([
    ['A full line of the page\'s ordinary text, as wide as most of its lines are on it'],
    ['and another one like it, so the page has its usual width to measure the rest by.'],
    ['Current Location (City, Country) *', 300, 11, 10, { bold: ['Current Location (City, Country)'] }],
    ['If you reside in more than one place, the main one', 300, 11, 0, { italic: ['If you reside in more than one place, the main one'] }],
  ]);
  const from = p.text.indexOf('Current');
  assert.equal(richQuote([{ ...p, start: from, end: p.text.length }]), '**Current Location (City, Country)** \\*\n*If you reside in more than one place, the main one*');
});

console.log(`lines: ${n} checks passed`);
