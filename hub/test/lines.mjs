// The shape of a PDF highlight's words (hub/js/lines.js). `npm run test:lines`.
import assert from 'node:assert/strict';
import { shapedQuote, flatQuote } from '../js/lines.js';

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

console.log(`lines: ${n} checks passed`);
