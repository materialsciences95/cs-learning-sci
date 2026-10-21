// What needs no browser: a video's name from its address (ident.js), and the note groups and the note being passed
// (hub/js/marks.js, which the extension carries a copy of).   node extension/test/unit.mjs
import { readFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import vm from 'node:vm';

const here = dirname(fileURLToPath(import.meta.url));
const box = { URL };
vm.runInNewContext(readFileSync(join(here, '..', 'ident.js'), 'utf8'), Object.assign(box, { globalThis: box }));
const { fromUrl, canonical, fromPage, keyOf } = box.videoIdent;
// marks.js is an ES module in the browser, while hub/package.json deliberately
// does not change Node's treatment of every .js file. Import its exact source
// as a module without changing how the application itself is packaged.
const marks = readFileSync(join(here, '..', '..', 'hub', 'js', 'marks.js'), 'utf8');
const { pinGroups, passing, clock, atLabel } = await import(`data:text/javascript;base64,${Buffer.from(marks).toString('base64')}`);

let failed = 0;
const check = (what, got, want) => {
  const ok = JSON.stringify(got) === JSON.stringify(want);
  if (!ok) failed++;
  console.log(`${ok ? 'ok   ' : 'FAIL '} ${what}${ok ? '' : `: got ${JSON.stringify(got)}, wanted ${JSON.stringify(want)}`}`);
};
const yt = (id) => ({ site: 'youtube', id, url: 'https://www.youtube.com/watch?v=' + id });
check('youtube watch', fromUrl('https://www.youtube.com/watch?v=dQw4w9WgXcQ&t=42s&list=PL1'), yt('dQw4w9WgXcQ'));
check('youtube on a phone', fromUrl('https://m.youtube.com/watch?v=dQw4w9WgXcQ'), yt('dQw4w9WgXcQ'));
check('youtu.be', fromUrl('https://youtu.be/dQw4w9WgXcQ?si=abc'), yt('dQw4w9WgXcQ'));
check('shorts, live, embed', ['shorts', 'live', 'embed'].map((p) => fromUrl(`https://www.youtube.com/${p}/dQw4w9WgXcQ`)?.id), ['dQw4w9WgXcQ', 'dQw4w9WgXcQ', 'dQw4w9WgXcQ']);
check('no-cookie embed', fromUrl('https://www.youtube-nocookie.com/embed/dQw4w9WgXcQ')?.id, 'dQw4w9WgXcQ');
check('not an id', fromUrl('https://www.youtube.com/watch?v=short'), null);
check('youtube, not a video', fromUrl('https://www.youtube.com/@mitocw'), null);
check('a look-alike site', fromUrl('https://youtube.com.evil.example/watch?v=dQw4w9WgXcQ'), null);
check('vimeo', fromUrl('https://vimeo.com/76979871'), { site: 'vimeo', id: '76979871', url: 'https://vimeo.com/76979871' });
check('vimeo player', fromUrl('https://player.vimeo.com/video/76979871?h=1'), { site: 'vimeo', id: '76979871', url: 'https://vimeo.com/76979871' });
check('not a web address', fromUrl('javascript:alert(1)'), null);
check('another site: tracking and the moment taken off', canonical('https://course.example/l/3?utm_source=x&t=90&lesson=3#top', null), 'https://course.example/l/3?lesson=3');
const doc = (over) => ({ title: 'Lecture 3: Hash tables - YouTube', querySelector: (s) => over[s] ?? null });
check('the page names itself', canonical('https://course.example/x?a=1', doc({ 'link[rel="canonical"]': { href: 'https://course.example/lesson/3' } })), 'https://course.example/lesson/3');
check('not by a script address', canonical('https://course.example/x', doc({ 'link[rel="canonical"]': { href: 'javascript:alert(1)' } })), 'https://course.example/x');
const page = fromPage('https://www.youtube.com/watch?v=dQw4w9WgXcQ', doc({ '#owner #channel-name a, ytd-channel-name a, [itemprop="author"] [itemprop="name"]': { textContent: '  MIT   OpenCourseWare ' } }));
check('a title without the site’s name, the channel', [page.title, page.channel], ['Lecture 3: Hash tables', 'MIT OpenCourseWare']);
check('a long title cut short', fromPage('https://example.org/v', { title: 'x'.repeat(1000), querySelector: () => null }).title.length, 300);
check('keys', [keyOf(yt('dQw4w9WgXcQ')), keyOf({ site: 'web', url: 'https://a.example/v' })], ['youtube:dQw4w9WgXcQ', 'web:https://a.example/v']);

const m = (id, t, end) => ({ id, media: end ? { t, end } : { t } });
check('pins near together are one', pinGroups([m('a', 10), m('b', 11), m('c', 50)], 100, 300).map((g) => g.list.map((n) => n.id).join('')), ['ab', 'c']);
check('the note being passed', [passing([m('a', 10), m('b', 20, 40)], 12)?.id, passing([m('a', 10), m('b', 20, 40)], 30)?.id, passing([m('a', 10)], 16)], ['a', 'b', null]);
check('times', [clock(754.9), clock(3725), atLabel({ t: 60, end: 90 })], ['12:34', '1:02:05', '1:00–1:30']);
console.log(failed ? `FAIL: ${failed}` : 'PASS: unit');
process.exit(failed ? 1 : 0);
