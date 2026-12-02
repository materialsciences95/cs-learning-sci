// The queue as a history (hub/js/queue.js), in Node: what is played slides up into the history, a press on the
// history goes back and what follows plays again, the library carries on when nothing is queued, the history is cut.
// That the player uses them is the page's (app.js, the queue's section).
//   node test/queue.mjs
import { CUT_SHORT, cutShort, HISTORY_MAX, historyOf, upcomingOf, trim, begin, stepOf, addLast, addNext, move, shuffled, unshuffled } from '../js/queue.js';
let n = 0, bad = 0;
const check = (ok, what) => { n++; if (!ok) { bad++; console.log('FAIL  ' + what); } };
const eq = (got, want, what) => check(JSON.stringify(got) === JSON.stringify(want), `${what}\n   got:  ${JSON.stringify(got)}\n   want: ${JSON.stringify(want)}`);
const all = ['a', 'b', 'c', 'd', 'e'];

eq(historyOf(['a', 'b', 'c'], 'b'), ['a'], 'history: before what is playing');
eq(upcomingOf(['a', 'b', 'c'], 'b'), ['c'], 'up next: after it');
eq([historyOf(['a', 'b'], 'x'), upcomingOf(['a', 'b'], 'x')], [[], ['a', 'b']], 'playing something not in the list: no history, all of it up next');
eq(upcomingOf(['a'], null), ['a'], 'nothing playing: all up next');

// A track begins.
eq(begin([], null, 'a'), ['a'], 'the first track: the list is it');
eq(begin(['a'], 'a', 'b'), ['a', 'b'], 'the next: after it, the one before now history');
eq(begin(['a', 'b', 'c'], 'a', 'x'), ['a', 'x', 'b', 'c'], 'one picked from the library: right after what is playing, what was queued still after it');
eq(begin(['a', 'b', 'c', 'd'], 'a', 'd'), ['a', 'd', 'b', 'c'], 'one pressed further down the queue: lifted up, nothing queued is lost');
eq(begin(['a', 'b', 'c', 'd'], 'c', 'a'), ['b', 'c', 'a', 'd'], 'one picked again that was heard: leaves the history, plays after what is playing');
eq(begin(['a', 'b', 'c', 'd'], 'c', 'a', { back: true }), ['a', 'b', 'c', 'd'], 'a press on the history: gone back to, what follows plays again');
eq(stepOf(begin(['a', 'b', 'c', 'd'], 'c', 'a', { back: true }), 'a', all, 1), 'b', '… and then the next after it');
eq(begin(['b', 'c'], 'b', 'a', { back: true }), ['a', 'b', 'c'], '"previous" to a track not in the list: before what was playing');
eq(begin(['x', 'y'], 'p', 'q'), ['p', 'q', 'x', 'y'], 'what was playing was not in the list (cleared, nothing queued): it becomes the history');
eq(begin(['a', 'b'], 'b', 'b'), ['a', 'b'], 'the same track again: nothing moves');
const long = Array.from({ length: HISTORY_MAX + 5 }, (_, i) => 't' + i);
const cut = begin(long, long.at(-1), 'new');
eq([cut.length, cut[0], cut.at(-1)], [HISTORY_MAX + 1, 't5', 'new'], `the history kept to ${HISTORY_MAX}`);
eq(trim(['a', 'b', 'c'], 'c', 1), ['b', 'c'], 'trim keeps what is playing and what follows');

// Next and previous.
eq(stepOf(['a', 'b', 'c'], 'b', all, 1), 'c', 'next: the queue first');
eq(stepOf(['a', 'b', 'c'], 'b', all, -1), 'a', 'previous: the history');
eq(stepOf(['a', 'c'], 'c', all, 1), 'd', 'nothing queued after: the library goes on from the track playing, not the queue from its top');
eq(stepOf(['b', 'e'], 'e', all, 1), 'a', 'the library ends: its start, with repeat on');
eq(stepOf(['b', 'e'], 'e', all, 1, 'off'), null, '… and nothing with repeat off');
eq(stepOf(['c'], 'c', all, -1), 'b', 'no history: previous in the library');
eq(stepOf(['e', 'a', 'c'], 'c', all, 1, 'all', undefined, { loop: true }), 'e', 'repeat on, a queue the user made: its end goes round to the top of the list, the history first');
eq(stepOf(['e', 'a', 'c'], 'c', all, 1, 'off', undefined, { loop: true }), 'd', 'repeat off: no going round, the library goes on');
eq(stepOf(['e', 'a', 'c'], 'c', all, 1, 'all'), 'd', 'only tracks played from the library in the list: the library goes on');
eq(stepOf(['c'], 'c', all, 1, 'all', undefined, { loop: true }), 'd', 'one track in the list: not round to itself');
eq(stepOf(['e', 'a', 'c'], 'a', all, 1, 'all', undefined, { loop: true }), 'c', 'going round only at the end of the queue');
eq(stepOf([], null, all, 1), 'a', 'nothing playing: the library\'s first');
eq(stepOf(['a', 'b', 'c'], 'a', all, 1, 'all', (p) => p !== 'b'), 'c', 'one that cannot be played now is passed over');
eq(stepOf(['a'], 'a', ['a'], 1), null, 'one track in all: nothing after it');

// Adding.
eq(addLast(['a', 'b', 'c'], 'b', ['a', 'c', 'd']), ['b', 'c', 'a', 'd'], 'add last: a heard one leaves the history, a queued one stays where it is');
eq(addLast(['a', 'b'], 'b', ['b']), ['a', 'b'], 'what is playing, in the list already: nothing changes');
eq(addLast(['x'], 'a', ['a']), ['a', 'x'], 'what is playing (or ready), not in the list: at its place, first, what was queued after it');
eq(addNext(['a', 'b', 'c', 'd'], 'b', ['d', 'a']), ['b', 'd', 'a', 'c'], 'play next: straight after what is playing, from wherever they were');
eq(addNext([], 'p', ['x']), ['p', 'x'], 'play next with nothing queued: what is playing, then it');

// Moving.
eq(move(['a', 'b', 'c', 'd'], 'b', 'd', -1), ['a', 'b', 'd', 'c'], 'one place up');
eq(move(['a', 'b', 'c', 'd'], 'b', 'c', -1), ['a', 'b', 'c', 'd'], 'never above what is playing');
eq(move(['a', 'b', 'c', 'd'], 'b', 'd', 'top'), ['a', 'b', 'd', 'c'], 'to the top: next to play');
eq(move(['a', 'b', 'c', 'd'], 'b', 'c', 'bottom'), ['a', 'b', 'd', 'c'], 'to the bottom');

// Shuffle.
const rev = (l) => l.reverse();
eq(shuffled(['a', 'b', 'c', 'd', 'e'], 'b', all, rev), ['a', 'b', 'e', 'd', 'c'], 'shuffle: only what is up next, the history and what is playing stay');
eq(shuffled(['a', 'b'], 'b', all, rev), ['e', 'd', 'c', 'a'].length && ['b', 'e', 'd', 'c', 'a'], 'nothing queued: every track but what is playing, out of the history');
eq(unshuffled(['a', 'b', 'e', 'x', 'c'], 'b', ['c', 'd', 'e']), ['a', 'b', 'c', 'e', 'x'], 'shuffle off: the order before, what was added since after it, what was taken out left out');
eq(unshuffled(['a', 'b', 'e', 'c'], 'b', []), ['a', 'b'], 'a shuffle begun with nothing queued: back to nothing queued');
eq(unshuffled(['b', 'e', 'c'], 'b', []), [], '… with no history either: the list empty');

// A track that ends early.
check(!cutShort(180, 180) && !cutShort(179, 180.5), 'at its end, or within CUT_SHORT of it: a real end');
check(cutShort(62.3, 180), 'well before its length: cut short, go on from there');
check(cutShort(120, 180, [62.3]) && !cutShort(120, 180, [62.3, 100]), 'twice at most for a track');
check(!cutShort(62.8, 180, [62.3]), 'not again at the same place: that is where it really ends');
check(!cutShort(10, NaN) && !cutShort(10, Infinity) && !cutShort(NaN, 180) && !cutShort(0, 0), 'no length known (a stream): nothing to go by');
check(CUT_SHORT === 2, 'two seconds from the end counts as early');

console.log(bad ? `${bad} of ${n} failed` : `${n} checks pass`);
process.exit(bad ? 1 : 0);
