// What the reader does when it comes back in front (hub/js/wake.js). Run: node test/wake.mjs (also in npm run quicktest).
import { onWake, missedWhileDown, AWAY_MS, CHECK_MS, CLOSED } from '../js/wake.js';

let ok = 0, bad = 0;
const check = (name, cond) => { if (cond) ok++; else { bad++; console.log('FAIL', name); } };
const same = (a, b) => JSON.stringify(a) === JSON.stringify(b);

check('out of reach: nothing (the probe looks)', same(onWake({ online: false, awayMs: 1e9, live: CLOSED }), { reopen: false, catchUp: false, checkPage: false }));
check('a glance away, line open, page checked lately: nothing', same(onWake({ online: true, awayMs: 2000, live: 1, checkedAgo: 1000 }), { reopen: false, catchUp: false, checkPage: false }));
check('away long enough: the list and notes again', onWake({ online: true, awayMs: AWAY_MS, live: 1, checkedAgo: 0 }).catchUp);
check('the line shut: reopened and caught up', same(onWake({ online: true, awayMs: 0, live: CLOSED, checkedAgo: 0 }), { reopen: true, catchUp: true, checkPage: false }));
check('no line at all: opened', onWake({ online: true, live: null, checkedAgo: 0 }).reopen);
check('reconnecting (0) is left to the browser', !onWake({ online: true, live: 0, checkedAgo: 0 }).reopen);
check('asked every minute: never reopened', !onWake({ online: true, awayMs: 1e9, live: 'poll', checkedAgo: 0 }).reopen);
check('asked every minute, away long: caught up', onWake({ online: true, awayMs: 1e9, live: 'poll', checkedAgo: 0 }).catchUp);
check('page not checked for a while: checked', onWake({ online: true, awayMs: 0, live: 1, checkedAgo: CHECK_MS }).checkPage);
check('page never checked: checked', onWake({ online: true, live: 1 }).checkPage);
check('first opening of the line: nothing missed', !missedWhileDown(false));
check('opened again after a break: caught up', missedWhileDown(true));

console.log(bad ? `${bad} of ${ok + bad} wake checks failed` : `${ok} of ${ok} wake checks passed`);
process.exit(bad ? 1 : 0);
