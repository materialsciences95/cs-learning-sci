// Copying a note (hub/js/copy.js) in Node: which notes a copy takes (the note and every reply under it, however deep,
// oldest first), the Markdown it makes (the highlight in italics in quotes, each line of the note in bold, replies marked
// ↳, links pointed at the hub), and each line made bold only where Markdown lets it be. The rich text is drawn in the
// browser and checked there (test/browser.mjs, "copy a note").
//   node test/copy.mjs
import { copySet, copyMarkdown, boldLines, pointLinks, quoteOf } from '../js/copy.js';
let n = 0, bad = 0;
const check = (ok, what) => { n++; if (!ok) { bad++; console.log('FAIL  ' + what); } };
const eq = (got, want, what) => check(got === want, `${what}\n   got:  ${JSON.stringify(got)}\n   want: ${JSON.stringify(want)}`);

const notes = [
  { id: 't', doc: 'a.md', quote: 'the  clocks\nagree', text: 'why do they agree?', ts: '2026-11-01T10:00:00Z' },
  { id: 'r2', doc: 'a.md', replyTo: 't', text: 'second reply', ts: '2026-11-01T12:00:00Z' },
  { id: 'r1', doc: 'a.md', replyTo: 't', text: 'first reply', ts: '2026-11-01T11:00:00Z' },
  { id: 'rr', doc: 'a.md', replyTo: 'r1', text: 'a reply to a reply', ts: '2026-11-01T11:30:00Z' },
  { id: 'o', doc: 'a.md', quote: 'other words', text: '', ts: '2026-11-01T09:00:00Z' },
];
eq(copySet(notes[0], notes).map((x) => x.id).join(), 't,r1,rr,r2', 'a top-level note takes every reply under it, however deep, oldest first');
eq(copySet(notes[2], notes).map((x) => x.id).join(), 'r1,rr', 'a reply takes itself and the replies under it, not its siblings');
eq(copySet(notes[4], notes).map((x) => x.id).join(), 'o', 'a bare highlight takes itself alone');

eq(quoteOf(notes[0]), '“the clocks agree”', 'the quote on one line, in quotes');
eq(quoteOf({ quote: '', media: { t: 5 } }, () => '▶ 0:05'), '▶ 0:05', 'a moment of a recording where there are no words');

eq(boldLines('plain line'), '**plain line**', 'a line in bold');
eq(boldLines('# Heading\n- item\n  2. [x] done\n> quoted'), '# **Heading**\n- **item**\n  2. [x] **done**\n> **quoted**', 'after a heading\'s #, a list\'s marker and task box, a quote\'s >');
eq(boldLines('a\n\nb  '), '**a**\n\n**b**  ', 'blank lines stay; the spaces at a line\'s end stay outside');
eq(boldLines('```js\nlet x = 1;\n```\nafter'), '```js\nlet x = 1;\n```\n**after**', 'code between fences stays as it is');
eq(boldLines('---\n![p](inbox/x.png)\n**all bold**'), '---\n![p](inbox/x.png)\n**all bold**', 'a rule, a picture alone, a line bold already stay');
eq(boldLines('has **bold** in it'), '**has** **bold** **in it**', 'a line bold in part: the rest in bold around it');
eq(boldLines('    indented code'), '    indented code', 'code by indent stays');

const url = (target, pic) => (target.startsWith('ann:missing') ? '' : 'https://hub/' + (pic ? 'raw/' : '?doc=') + target);
eq(pointLinks('see [w](ann:k1), [x](b.md#h), [web](https://x.org/a) and ![p](inbox/p.png)', url),
  'see [w](https://hub/?doc=ann:k1), [x](https://hub/?doc=b.md#h), [web](https://x.org/a) and ![p](https://hub/raw/inbox/p.png)', 'links and pictures pointed at the hub; a web address stays');
eq(pointLinks('[gone](ann:missing) and ![](ann:missing)', url), 'gone and [picture]', 'a link with nowhere to go is its words');

eq(copyMarkdown(copySet(notes[0], notes)),
  '*“the clocks agree”*\n\n**why do they agree?**\n\n↳ **first reply**\n\n↳ **a reply to a reply**\n\n↳ **second reply**\n', 'the Markdown of a thread');
eq(copyMarkdown([{ quote: 'a *star* and [b]', text: '' }]), '*“a \\*star\\* and \\[b\\]”*\n', 'the quote\'s own marks are escaped');
eq(copyMarkdown([{ quote: 'Title Full Name: x', quoteMd: '# Title\n\n**Full Name:** x\n*help*\n\n- a\n- b', text: 'mine' }]), '> # Title\n>\n> **Full Name:** x  \n> *help*\n>\n> - a\n> - b\n\n**mine**\n', 'a PDF highlight with its look: a quotation in Markdown, its lines kept');
eq(copyMarkdown([{ quote: '', media: { t: 1 }, text: 'at this moment' }], { moment: () => '▶ 0:01' }), '*▶ 0:01*\n\n**at this moment**\n', 'a moment where there are no words');
eq(copyMarkdown([{ quote: '', text: 'just a note\nsecond line' }]), '**just a note**\n**second line**\n', 'a note on nothing in particular');

console.log(`${n - bad}/${n} copy checks passed`);
process.exit(bad ? 1 : 0);
