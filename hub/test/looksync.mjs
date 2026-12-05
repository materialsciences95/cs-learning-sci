// Your colour's register (hub/js/looksync.js) in Node: two devices' changes brought together in any order end the
// same, the later change winning; a removal stays removed; a change made out of reach waits with its stamp; what a
// device kept before there was a register joins without overruling anything set since.
//   node test/looksync.mjs
import { mergeReg, cleanReg, sameReg, holdsMore, getReg, setReg, favKey, rippleKey, colourOf, favsOf, ripplesOf, regFrom, REG_MOST } from '../js/looksync.js';
let n = 0, bad = 0;
const check = (ok, what) => { n++; if (!ok) { bad++; console.log('FAIL  ' + what); } };
const eq = (a, b) => JSON.stringify(a) === JSON.stringify(b);

// Cleaning: only keys and values of the plain letters, a number for when.
check(eq(cleanReg([{ k: 'colour', v: 'ffd6a5', ts: 5 }, { k: 'Bad Key', v: 'x', ts: 1 }, { k: 'fx', v: 'a b', ts: 1 }, { k: 'fx', v: 'pop', ts: -1 }, { k: 'fx', v: 'pop', ts: '3' }, null, 7, { k: 'x'.repeat(41), v: '', ts: 1 }]), [{ k: 'colour', v: 'ffd6a5', ts: 5 }]), 'only well-made entries are kept');
check(eq(cleanReg('nonsense'), []) && eq(cleanReg(null), []), 'nothing usable: an empty register');
check(eq(cleanReg([{ k: 'colour', v: 'aaaaaa', ts: 2, more: 1 }]), [{ k: 'colour', v: 'aaaaaa', ts: 2 }]), 'nothing beyond the three fields');

// The later wins, in any order; a tie goes to the greater value, the same everywhere.
const a = [{ k: 'colour', v: 'aaaaaa', ts: 10 }, { k: 'fav:aaaaaa', v: '1', ts: 10 }], b = [{ k: 'colour', v: 'bbbbbb', ts: 20 }, { k: 'fav:bbbbbb', v: '1', ts: 12 }];
check(eq(mergeReg(a, b), mergeReg(b, a)) && colourOf(mergeReg(a, b)) === '#bbbbbb', 'the colour changed last is the colour, whichever is read first');
check(eq(favsOf(mergeReg(a, b)), ['#bbbbbb', '#aaaaaa']), 'favourites from two devices join, the last added first');
const t1 = [{ k: 'colour', v: 'aaaaaa', ts: 10 }], t2 = [{ k: 'colour', v: 'bbbbbb', ts: 10 }];
check(eq(mergeReg(t1, t2), mergeReg(t2, t1)) && colourOf(mergeReg(t1, t2)) === '#bbbbbb', 'the same moment: one of them, the same on both');
check(eq(mergeReg(mergeReg(a, b), a), mergeReg(a, b)), 'merged again with what it holds: unchanged');

// A removal stays: the device that was away does not bring it back, and adding it again later does.
let phone = setReg([], favKey('#112233'), '1', 100), desk = phone;
desk = setReg(desk, favKey('#112233'), '', 200);
check(eq(favsOf(mergeReg(phone, desk)), []) && eq(favsOf(mergeReg(desk, phone)), []), 'a favourite taken out on one device is out on the other');
phone = setReg(mergeReg(phone, desk), favKey('112233'), '1', 300);
check(eq(favsOf(mergeReg(desk, phone)), ['#112233']), 'added again later: back');

// Out of reach: both change, each keeps its stamp, and they meet at the hub.
let hub = [];
let p = setReg([], 'colour', 'c0ffee', 1000);                // the phone, away
p = setReg(p, rippleKey(12345), '1000', 1000);
let d = setReg([], 'colour', '0047ab', 2000);                // the computer, later, in reach
hub = mergeReg(hub, d);
check(holdsMore(p, hub), 'the phone has something the hub has not');
hub = mergeReg(hub, p); p = mergeReg(p, hub); d = mergeReg(d, hub);
check(sameReg(p, d) && sameReg(p, hub) && colourOf(p) === '#0047ab', 'when the phone is back, all three are the same, the later colour kept');
check(eq(ripplesOf(d), [{ seed: 12345, at: 1000 }]), 'and the ripple kept on the phone is on the computer');
check(!holdsMore(p, hub) && !holdsMore([], hub), 'nothing more to send');

// A stamp never goes back, even when this device's clock is behind.
let r = setReg([{ k: 'colour', v: 'aaaaaa', ts: 5000 }], 'colour', 'bbbbbb', 10);
check(colourOf(r) === '#bbbbbb' && r[0].ts === 5001, 'a change on a device whose clock is behind still replaces what it changed');
check(eq(setReg(r, 'colour', 'bbbbbb', 99999), r), 'set to what it is: nothing changes, no new stamp');

// Keys and what is read out of them.
check(favKey('#FFD6A5') === 'fav:ffd6a5' && favKey('nope') === null && rippleKey(35) === 'ripple:z' && rippleKey(0) === null && rippleKey(1.5) === null, 'keys of a favourite and a ripple');
check(colourOf([{ k: 'colour', v: 'zzzzzz', ts: 1 }]) === null && colourOf([]) === null, 'no colour unless it is a hex');
check(getReg([{ k: 'fx', v: 'pop-glow-h210-r9ix2k', ts: 3 }], 'fx') === 'pop-glow-h210-r9ix2k' && getReg([], 'fx') === null, 'the switches as one value');
const many = Array.from({ length: 30 }, (_, i) => ({ k: 'fav:' + (0x100000 + i).toString(16), v: '1', ts: i + 1 }));
check(favsOf(many).length === 24 && favsOf(many)[0] === '#10001d', 'at most 24 favourites shown, the newest');
check(eq(ripplesOf([{ k: 'ripple:a', v: '50', ts: 50 }, { k: 'ripple:b', v: '', ts: 60 }, { k: 'ripple:c', v: '70', ts: 70 }, { k: 'ripple:d', v: 'x', ts: 1 }]), [{ seed: 12, at: 70 }, { seed: 10, at: 50 }]), 'ripples by when kept, the forgotten left out');

// What a device kept before: joins, and anything set since wins.
const old = regFrom({ colour: '#ffd6a5', fx: 'pop', favs: ['#aaaaaa', '#bbbbbb'], ripples: [{ seed: 77, at: 1700000000000 }] });
check(colourOf(old) === '#ffd6a5' && eq(favsOf(old), ['#aaaaaa', '#bbbbbb']) && eq(ripplesOf(old), [{ seed: 77, at: 1700000000000 }]) && getReg(old, 'fx') === 'pop', 'a device\'s own, made a register, in its order');
check(eq(regFrom({}), []) && eq(regFrom({ colour: null, fx: null }), []), 'a device that chose nothing brings nothing');
check(colourOf(mergeReg(old, [{ k: 'colour', v: '123456', ts: 1764000000000 }])) === '#123456', 'a colour set since on any device wins over one from before');
check(eq(favsOf(mergeReg(old, regFrom({ favs: ['#cccccc'] }))).sort(), ['#aaaaaa', '#bbbbbb', '#cccccc']), 'two devices\' old favourites join');

// The limit: the oldest removals go first, then the oldest of the rest; the same from any order.
const big = [...Array.from({ length: REG_MOST }, (_, i) => ({ k: 'fav:' + (0x200000 + i).toString(16), v: '1', ts: 1000 + i })), { k: 'fav:ffffff', v: '', ts: 5 }, { k: 'fav:eeeeee', v: '', ts: 999999 }, { k: 'colour', v: 'abcdef', ts: 999999 }];
const cut = mergeReg(big);
check(cut.length === REG_MOST && getReg(cut, 'fav:ffffff') === null && getReg(cut, 'fav:eeeeee') === null && getReg(cut, 'fav:200000') === null && getReg(cut, 'fav:200001') === '1' && colourOf(cut) === '#abcdef', 'over the limit: removals first, then the oldest');
check(eq(mergeReg([...big].reverse()), cut), 'the same whatever the order');

console.log(bad ? `${bad} of ${n} failed` : `looksync: ${n} checks passed`);
process.exit(bad ? 1 : 0);
