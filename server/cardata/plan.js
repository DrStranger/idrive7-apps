'use strict';
/**
 * cardata/plan.js - the quota and the schedule of the cardata container (server/CARDATA.md "The quota"), pure: no clock of its own, no
 * file, no log line. cardata/main.js keeps the ledger in /keys/keep.json and asks here before every request.
 *
 * BMW gives 50 API requests a day. Whether its day is a calendar day or 24 hours is not known, so the count here is over ANY 24 hours,
 * and it stops at 49: the fiftieth is for what we cannot see.
 *
 *   const P = require('./plan');
 *   P.room(calls, cls, now, live)     may one more request of class cls leave now
 *   P.roomAt(calls, cls, now, live)   when it may, with the entries there are (now, when it may already)
 *   P.used(calls, now), P.hand(calls, now)     requests in the window; presses of «Обновить» that would still get one
 *   P.due(s, now)                     { at, cls, why }: the next telematic poll
 *   P.restUntil(now, retryAfterMs)    BMW said the day is used up: no request before this
 *   P.streamWait(kind, n)             ms before the next stream connection: 'fail' after n breaks in a row, 'deny' after n refusals
 *   P.setupWait(n), P.deniedWait(n)   ms after n start-up calls without a verdict; after n refusals of the data
 *   P.codeRoom(codes, now), P.refreshRoom(refreshes, now)     the auth host's two bounds
 *   P.prune(list, now)                the entries of the last 24 hours (and those ahead of the clock), at most 64
 *
 * calls: [[ms, cls], ...] as written BEFORE each request, cls 'p' a regular poll, 'e' an event poll (a bad state to confirm, the stream
 * went quiet), 'm' the owner's «Обновить», 's' a start-up call (the car, the container of keys). The arithmetic: without a proved stream
 * 41 regular polls (one in 36 minutes) and 3 event polls, with one 9 (one in 3 hours) and 35: 44 either way; 3 presses; the start-up
 * calls; never 50.
 * A time that lies ahead of `now` (the clock was set back) is inside every window: it counts, and it leaves 24 hours after its own time,
 * never before. So in any 24 hours of our own clock, whatever happens to that clock, no more than these numbers leave.
 */

const MIN = 60000, HOUR = 60 * MIN, DAY = 24 * HOUR;
const ALL = 49;                                   // every class together, in any 24 hours
const POLLS = 44;                                 // 'p' and 'e' together
const EVENTS = 3, EVENTS_LIVE = 35;               // 'e' without and with a proved stream
const HAND = 3;                                   // 'm'
const KEEP = 64;                                  // entries of a ledger
const PACE = 36 * MIN, PACE_LIVE = 3 * HOUR;
const RETRY = [5 * MIN, 10 * MIN, 20 * MIN];      // after the first, second, third poll in a row without a verdict
const CONFIRM_AFTER = 2 * MIN;                    // a confirming poll never sooner after another poll
const QUIET = 10 * MIN;                           // a proved stream that said something and then nothing for this long
const FRESH = 2 * MIN;                            // «Обновить» within this of a poll asks nothing
const CODES = 6, CODE_GAP = 20000;                // device codes in an hour; never two closer
const REFRESHES = 48;                             // token refreshes in 24 hours
const REFRESH_NET = [5000, 30000, 2 * MIN, 5 * MIN, 15 * MIN, 30 * MIN];      // a refresh without an answer: never lost, tried again
const REFRESH_BAD = [10 * MIN, HOUR, 2 * HOUR, 3 * HOUR];                      // a refusal that is not final; the fifth in a row is
const STREAM_FAIL_MIN = 10000, STREAM_FAIL_MAX = 600000;
const STREAM_DENY = [MIN, 10 * MIN, 30 * MIN, HOUR, 2 * HOUR, 4 * HOUR, 6 * HOUR];
const SETUP_MAX = 30 * MIN, DENIED_MAX = 6 * HOUR;
const REST_MIN = HOUR, REST_MAX = DAY, DAY_TURN = 5 * MIN;                     // BMW's day is thought to turn at midnight UTC

const isNum = (v) => typeof v === 'number' && isFinite(v);
/** The entries inside the 24 hours before `now`; one ahead of `now` is inside. */
const inDay = (list, now) => (Array.isArray(list) ? list : []).filter((e) => (Array.isArray(e) ? e[0] : e) > now - DAY);
const count = (l, cls) => l.reduce((n, e) => n + (e[1] === cls ? 1 : 0), 0);

/** live: the stream is up and proved, now. */
function room(calls, cls, now, live) {
    const l = inDay(calls, now);
    if (l.length >= ALL) return false;
    if ((cls === 'p' || cls === 'e') && count(l, 'p') + count(l, 'e') >= POLLS) return false;
    if (cls === 'e' && count(l, 'e') >= (live ? EVENTS_LIVE : EVENTS)) return false;
    if (cls === 'm' && count(l, 'm') >= HAND) return false;
    return true;
}

/** The earliest time from `now` on at which room() holds, when nothing more is written into the ledger. */
function roomAt(calls, cls, now, live) {
    if (room(calls, cls, now, live)) return now;
    const leave = inDay(calls, now).map((e) => e[0] + DAY).sort((a, b) => a - b);
    for (const t of leave) if (t >= now && room(calls, cls, t, live)) return t;
    return leave.length ? leave[leave.length - 1] : now;
}

const used = (calls, now) => Math.min(KEEP, inDay(calls, now).length);

/** How many presses of «Обновить» would still get a request now: 0..3. */
function hand(calls, now) {
    const l = inDay(calls, now);
    return Math.max(0, Math.min(HAND - count(l, 'm'), ALL - l.length));
}

/**
 * The next telematic poll. s: { try: when the last one was tried | null, fails: polls in a row without a verdict, live, msg: when the
 * stream last said something of ours | null, confirm: when a bad state is to be confirmed | null }.
 * -> { at, cls: 'p' | 'e', why: 'first' | 'retry' | 'pace' | 'confirm' | 'quiet' }
 */
function due(s, now) {
    if (!isNum(s.try)) return { at: now, cls: 'p', why: 'first' };
    if (s.fails >= 1 && s.fails <= RETRY.length) return { at: s.try + RETRY[s.fails - 1], cls: 'p', why: 'retry' };
    let best = { at: s.try + (s.live ? PACE_LIVE : PACE), cls: 'p', why: 'pace' };
    if (isNum(s.confirm)) {
        const c = Math.max(s.confirm, s.try + CONFIRM_AFTER);
        if (c < best.at) best = { at: c, cls: 'e', why: 'confirm' };
    }
    if (s.live && isNum(s.msg) && s.msg > s.try) {
        const q = Math.max(s.msg + QUIET, s.try + PACE);
        if (q < best.at) best = { at: q, cls: 'e', why: 'quiet' };
    }
    return best;
}

/** BMW refused for the day: nothing before max(an hour, the next 00:05 UTC, its Retry-After), and no longer than 24 hours. */
function restUntil(now, retryAfterMs) {
    const d = new Date(now);
    let turn = Date.UTC(d.getUTCFullYear(), d.getUTCMonth(), d.getUTCDate()) + DAY_TURN;
    if (turn <= now) turn += DAY;
    const asked = isNum(retryAfterMs) && retryAfterMs > 0 ? now + retryAfterMs : 0;
    return Math.min(now + REST_MAX, Math.max(now + REST_MIN, turn, asked));
}

/**
 * Before the next stream connection. 'fail' (closed, net, timeout, proto, flood), n in a row: 10 s doubling to 600 s.
 * 'deny' (not authorized, or thrown out again and again), n in a row: 60 s, 10 min, 30 min, 1 h, 2 h, 4 h, then 6 h; a refusal of
 * another kind takes the same ladder from its second step (the caller passes n + 1).
 */
function streamWait(kind, n) {
    const k = isNum(n) && n >= 1 ? Math.floor(n) : 1;
    if (kind === 'deny') return STREAM_DENY[Math.min(k, STREAM_DENY.length) - 1];
    return k > 7 ? STREAM_FAIL_MAX : Math.min(STREAM_FAIL_MAX, STREAM_FAIL_MIN * Math.pow(2, k - 1));
}

/** After n start-up calls in a row without a verdict: 1 min doubling to 30 min. */
const setupWait = (n) => (n > 5 ? SETUP_MAX : Math.min(SETUP_MAX, MIN * Math.pow(2, Math.max(1, n) - 1)));
/** After n refusals of the data in a row: 1 h, 2 h, 4 h, then 6 h. */
const deniedWait = (n) => (n > 3 ? DENIED_MAX : Math.min(DENIED_MAX, HOUR * Math.pow(2, Math.max(1, n) - 1)));

/** A device code may be asked for: fewer than 6 in the last hour and none in the last 20 s (one ahead of the clock counts). */
function codeRoom(codes, now) {
    const l = (Array.isArray(codes) ? codes : []).filter(isNum);
    return l.filter((t) => t > now - HOUR).length < CODES && !l.some((t) => t > now - CODE_GAP);
}
const refreshRoom = (refreshes, now) => inDay((Array.isArray(refreshes) ? refreshes : []).filter(isNum), now).length < REFRESHES;

/** What a ledger keeps: the last 24 hours and whatever lies ahead of the clock, the newest 64 as they were written. */
function prune(list, now) {
    const l = inDay(list, now);
    return l.length > KEEP ? l.slice(-KEEP) : l;
}

module.exports = {
    room, roomAt, used, hand, due, restUntil, streamWait, setupWait, deniedWait, codeRoom, refreshRoom, prune,
    MIN, HOUR, DAY, ALL, POLLS, EVENTS, EVENTS_LIVE, HAND, KEEP, PACE, PACE_LIVE, RETRY, CONFIRM_AFTER, QUIET, FRESH,
    CODES, CODE_GAP, REFRESHES, REFRESH_NET, REFRESH_BAD, STREAM_DENY
};
