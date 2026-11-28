// Kinds (21 November 2026, asked; TODO.md, "The hub's organization: Kinds, tags, collections"): what each thing in the
// hub is, said of the thing itself and not of the folder it came in. A book is a Book wherever it lies; the folder is
// where it is kept, which the reader is to stop showing. Each Kind has a page of its own (`kind:<id>/`), opened from the
// file list and the front page, with what is of that Kind under the tags it carries and, last, what carries none.
//
// This is step 1 of that plan and reads only what the list of documents already gives: a name's ending, the two
// folders whose names say what is in them (Focus Aid's clips, the voice memos), and what the server marks as a file of
// saved links. Nothing is kept anywhere: a Kind is worked out each time, so nothing has to be moved over or undone.
//
// This file knows nothing of the page: what an item is, which tags it carries and what a folder is called are the
// caller's to say, so these can be checked in Node (test/kinds.mjs) and used by the reader (app.js) alike.

// In the order the lists show them. `sign` names one of the reader's signs (KIND_ICONS in app.js).
export const KINDS = [
  { id: 'book', name: 'Books', one: 'book', sign: 'docs' },
  { id: 'document', name: 'Documents', one: 'document', sign: 'notes' },
  { id: 'music', name: 'Music', one: 'track', sign: 'audio' },
  { id: 'recording', name: 'Recordings', one: 'recording', sign: 'mic' },
  { id: 'picture', name: 'Pictures', one: 'picture', sign: 'pics' },
  { id: 'video', name: 'Video', one: 'video', sign: 'video' },
  { id: 'clip', name: 'Clips', one: 'clip', sign: 'sheet' },
  { id: 'web', name: 'Web archive', one: 'page', sign: 'web' },
  { id: 'code', name: 'Code', one: 'file', sign: 'code' },
];
export const KIND_IDS = KINDS.map((k) => k.id);
export const kindById = (id) => KINDS.find((k) => k.id === id) || null;

// A Kind's page in the reader is at this path (a made-up one, as a collection's is at "collection:<id>/").
export const kindPath = (id) => 'kind:' + id + '/';
export const isKindPath = (p) => typeof p === 'string' && p.startsWith('kind:') && p.endsWith('/') && KIND_IDS.includes(p.slice(5, -1));
export const kindIdOf = (p) => (isKindPath(p) ? p.slice(5, -1) : '');

// The folders whose names say what is in them (CLAUDE.md, "Layout"): written by Focus Aid's export and by the reader's
// recorder. Compared as written; a folder of another name is not one of them.
export const CLIPS_DIR = 'Focus Aid clips/', MEMOS_DIR = 'Voice memos/';
// Clips typed in the Studio's Ideas (24 November 2026, asked: "quick lines … refer to them as clips, dont have to
// reference anything particular"): a line each, a small markdown file of their own, a clip too.
export const TYPED_CLIPS_DIR = 'Clips/';

const AUDIO = /\.(mp3|m4a|wav|ogg|weba|aiff?|flac|aac|opus|oga)$/i;   // as isAudio in app.js, and is_media in hub.cpp
const IMAGE = /\.(png|jpe?g|gif|webp|svg|avif|bmp)$/i, VIDEO = /\.(mp4|m4v|mov|webm|ogv|mkv)$/i;
const WEB = /\.(html?|xhtml|mhtml?|wacz|warc|webarchive)$/i;

// What one thing is. `item`: { path, links (the server's mark on a file of saved links), source (a source file, as the
// reader's isSource says) }; a book is given by its file's path ("…/name.epub"), not by a page in it.
// Decided 21 November 2026: HTML and web archives are "Web archive" until said otherwise (telling a lesson or an app's
// own page from a saved one needs the server to look inside, a later step); a recording is not music.
export function kindOf(item) {
  const p = String(item?.path || '');
  if (/\.epub$/i.test(p)) return 'book';
  // A typed clip is a markdown file there; anything else kept in a folder of that name is what its ending says
  // (28 November 2026: a video under "Clips/" had left Videos and was drawn in the Studio's Ideas as a line of text).
  if (p.startsWith(CLIPS_DIR) || (p.startsWith(TYPED_CLIPS_DIR) && /\.md$/i.test(p))) return 'clip';
  if (AUDIO.test(p)) return p.startsWith(MEMOS_DIR) ? 'recording' : 'music';
  if (IMAGE.test(p)) return 'picture';
  if (VIDEO.test(p)) return 'video';
  if (item?.links || WEB.test(p)) return 'web';
  if (item?.source) return 'code';
  return 'document';
}

// How many of each Kind: { id: n }, every Kind there (0 when it has nothing).
export function countKinds(items) {
  const out = Object.fromEntries(KIND_IDS.map((id) => [id, 0]));
  for (const it of items) out[kindOf(it)]++;
  return out;
}

// Names in order as a person reads them: letters without their case, and a number by its value, so "2" is before "10"
// and a name that leads with its number sorts itself (decided 21 November 2026).
const collator = new Intl.Collator(undefined, { numeric: true, sensitivity: 'base' });
export const natural = (a, b) => collator.compare(String(a), String(b)) || (String(a) < String(b) ? -1 : String(a) > String(b) ? 1 : 0);

// The folder a thing is in ('' at the top).
export const folderOf = (path) => { const at = String(path).lastIndexOf('/'); return at < 0 ? '' : path.slice(0, at); };

// The items of one Kind under the tags they carry, and those that carry none.
//   tagsOf(item) -> the tags on it (any iterable; lower case, as the reader compares them)
//   nameOf(item) -> what it is called in a list
//   latest(tag)  -> when something was last put under the tag (a number; optional)
// → { tags: [{ tag, items }], untagged: [items] }: the tags from the one last added to (by name where that ties or is
// not given), the items under each by name. An item with several tags is under each of them, once.
export function byTag(items, { tagsOf, nameOf = (it) => it.path, latest = () => 0 } = {}) {
  const under = new Map(), untagged = [];
  for (const it of items) {
    const tags = [...new Set(tagsOf ? tagsOf(it) : [])];
    if (!tags.length) { untagged.push(it); continue; }
    for (const t of tags) (under.get(t) || under.set(t, []).get(t)).push(it);
  }
  const order = (list) => list.sort((a, b) => natural(nameOf(a), nameOf(b)));
  const tags = [...under].map(([tag, list]) => ({ tag, items: order(list) }))
    .sort((a, b) => (latest(b.tag) || 0) - (latest(a.tag) || 0) || natural(a.tag, b.tag));
  return { tags, untagged: order(untagged) };
}

// Items apart by the folder they are kept in, for a long run of things with no tag: while the folders are still there
// (until they are made tags), where a thing came in is the one thing that says what it belongs with (an album, a
// course). → [{ folder, items }], the folders by name, those at the top ('') last.
export function byFolder(items) {
  const under = new Map();
  for (const it of items) { const f = folderOf(it.path); (under.get(f) || under.set(f, []).get(f)).push(it); }
  return [...under].map(([folder, list]) => ({ folder, items: list })).sort((a, b) => !a.folder - !b.folder || natural(a.folder, b.folder));
}

// More than this many with no tag are shown by folder (byFolder) rather than as one run of cards.
export const FOLDERS_OVER = 24;
// And this many cards are drawn at a time in one opened panel, the rest behind "show more".
export const CARDS_AT_ONCE = 60;
