// The player's page opened by itself, once, behind what is being read (hub/js/playertab.js), in Node. That the
// player's "play" calls it is the page's (app.js, `playerTabOnce`).
//   node test/playertab.mjs
import { playerTabPlan, withPlayerTab } from '../js/playertab.js';
let n = 0, bad = 0;
const check = (ok, what) => { n++; if (!ok) { bad++; console.log('FAIL  ' + what); } };
const eq = (got, want, what) => check(JSON.stringify(got) === JSON.stringify(want), `${what}\n   got:  ${JSON.stringify(got)}\n   want: ${JSON.stringify(want)}`);
const isAudio = (p) => /\.(mp3|m4a|flac)$/i.test(p || '');
const reading = [{ tabs: ['FRONTPAGE.md', 'notes/a.md'], active: 'notes/a.md' }];

eq(playerTabPlan({ panes: reading, active: 0, path: 'Music/x.mp3', isAudio }), { pane: 0, front: false }, 'the first song of a visit: a tab in the pane being read, not gone to');
eq(playerTabPlan({ panes: reading, active: 0, path: 'Music/x.mp3', done: true, isAudio }), null, 'after that, nothing: another song, next, play after pause');
eq(playerTabPlan({ panes: [...reading, { tabs: ['b.pdf'], active: 'b.pdf' }], active: 1, path: 'x.mp3', isAudio }), { pane: 1, front: false }, 'two panes: the one being read');
eq(playerTabPlan({ panes: reading, active: 3, path: 'x.mp3', isAudio }), { pane: 0, front: false }, 'a pane that is not there: the first');
eq(playerTabPlan({ panes: [{ tabs: ['a.md', 'old.m4a'], active: 'a.md' }], path: 'x.mp3', isAudio }), null, 'a player in a tab behind: none added');
eq(playerTabPlan({ panes: [{ tabs: ['a.md'], active: 'a.md' }, { tabs: ['x.mp3'], active: 'x.mp3' }], path: 'x.mp3', isAudio }), null, 'a player in the other pane: none added');
eq(playerTabPlan({ panes: [{ tabs: [], active: null }], path: 'x.mp3', isAudio }), { pane: 0, front: true }, 'an empty pane: the player is what it shows');
eq(playerTabPlan({ panes: reading, path: 'clip.mp4', isAudio }), null, 'a video is not a song');
eq(playerTabPlan({ panes: reading, path: '', isAudio }), null, 'nothing playing: nothing');

const p = reading[0], q = withPlayerTab(p, 'Music/x.mp3');
eq(q, { tabs: ['FRONTPAGE.md', 'notes/a.md', 'Music/x.mp3'], active: 'notes/a.md' }, 'added last, what is read stays in front');
eq(p.tabs.length, 2, 'the pane given is not changed');
eq(withPlayerTab({ tabs: ['x.mp3'], active: 'a.md' }, 'x.mp3').tabs, ['x.mp3'], 'never twice');
eq(withPlayerTab({ tabs: [], active: null }, 'x.mp3'), { tabs: ['x.mp3'], active: 'x.mp3' }, 'an empty pane shows it');

console.log(bad ? `${bad} of ${n} failed` : `${n} checks pass`);
process.exit(bad ? 1 : 0);
