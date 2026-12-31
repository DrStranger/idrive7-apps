'use strict';
/**
 * bmw_state.js - what the receiver makes of the BMW helper's files (server/CARDATA.md; the helper is server/cardata/main.js, another
 * container). Pure: nothing here reads a file, a setting or the clock; report_bmw.js does that and hands the results in.
 *
 *   cleanStatus(value, now)   data/cardata/out/status.json as parsed -> the status, or null: the whole file is refused
 *   cleanState(value, now)    data/cardata/out/state.json as parsed -> { polled, f }: of the 31 fields of FIELDS those that fit, { v, t } each
 *   cleanControl(value)       the receiver's own data/cardata/in/control.json -> { at, connect_n, disconnect_n, refresh_n }
 *   cleanSaid(value)          the receiver's own data/reports/bmw_said.json -> what Telegram was told last
 *   fresh(S, now), pend(S, C, isFresh)      the status is not older than three pulses; the press the helper has not applied yet
 *   view(o, words)            the `bmw` object of /ui/api/car (its shape: the top of car_health.js); words: bmw_text.js make()
 *   verdict(kind, o)          may «Машина не закрыта» ('lock') or «Открыто: …» ('open') go now, and under which key
 *
 * The helper's two files are another process's: untrusted. A member is looked up by its own name only (hasOwnProperty), so nothing of
 * such a file is ever walked; it is kept only when its type and its range fit, and the one text that passes is BMW's code (by a regex)
 * with its link (https, a host under bmwgroup.com). What does not fit is dropped member by member, or the whole status is refused, as
 * the rules below say.
 *
 * Times are ms. A value's `t` is BMW's own time of that value, never the receiver's clock.
 */
const Rows = require('./health_rows');

const T2020 = 1577836800000;                      // 1.1.2020 UTC: nothing of BMW's is older
const MIN = 60000, HOUR = 60 * MIN, DAY = 24 * HOUR;
const AHEAD = 10 * MIN;                           // a time may lie this far ahead of our clock (two clocks)
const STALE_MS = 15 * MIN;                        // the helper pulses every 5 min: three missed (report_pages.js PULSE_STALE_MS)
const ASKED = 3.5 * HOUR;                         // no poll answered for longer than this and no proved stream: BMW was not reached, the picture is old
const LATE_MS = 30000;                            // a press the helper has not taken for this long: the page says so
const N_MAX = 2147483647;
const LOST_MAX = 1000000;
const COUNTERS = ['connect_n', 'disconnect_n', 'refresh_n'];
/** The five states, and the words `why` may be in each. */
const WHY = Object.freeze({
    off: ['no_id', 'bad_id', 'keys_dir'],
    ready: [null, 'expired', 'denied', 'refused', 'net', 'often', 'changed'],
    wait: [null],
    on: [null, 'setup', 'no_car', 'many', 'denied', 'full', 'limit', 'net', 'quota'],
    lost: [null]
});
const STREAMS = ['off', 'unset', 'wait', 'up', 'refused'];
const PACES = [2160, 10800];                      // a poll every 36 min, or every 3 h with a proved stream
const USER_RE = /^[A-Za-z0-9-]{4,20}$/;           // BMW's code for the owner
/** BMW's page for that code: https, a host under bmwgroup.com, no user, no port, no fragment. */
const LINK_RE = /^https:\/\/([a-z0-9-]+\.)*bmwgroup\.com(\/[A-Za-z0-9\/_.~%?=&+-]{0,300})?$/;
const LINK_MAX = 400;

/* ---------------- the fields of state.json ---------------- */

const LOCKS = ['locked', 'unlocked', 'partly'];
const PART = Object.freeze({ kind: 'part' }), FLAG = Object.freeze({ kind: 'flag' });
const num = (min, max, whole) => Object.freeze({ kind: 'number', min, max, whole: !!whole });
/**
 * The 31 fields and no other name. lock: 'locked' | 'unlocked' | 'partly' | null; part: 'closed' | 'open' | null; flag: true | false |
 * null (null: BMW said a word we do not know, at that time); number: finite, min..max, whole where it says so, never null; list: BMW's services one
 * by one, for the table of the car's state alone (server/HEALTH.md): the car as shown and the two warnings do not know it (NAMES).
 * The helper has the same table for what it writes (cardata/keys.js); a check holds the two together.
 */
const FIELDS = Object.freeze({
    lock: Object.freeze({ kind: 'lock' }),
    door_fd: PART, door_fp: PART, door_rd: PART, door_rp: PART,
    win_fd: PART, win_fp: PART, win_rd: PART, win_rp: PART,
    boot: PART, hood: PART,
    moving: FLAG, ignition: FLAG, engine: FLAG,
    fuel_l: num(0, 200), fuel_pct: num(0, 100, true), range_km: num(0, 3000, true), odo_km: num(0, 2000000, true),
    tyre_fl: num(0.5, 5), tyre_fr: num(0.5, 5), tyre_rl: num(0.5, 5), tyre_rr: num(0.5, 5),
    tyre_fl_t: num(0.5, 5), tyre_fr_t: num(0.5, 5), tyre_rl_t: num(0.5, 5), tyre_rr_t: num(0.5, 5),
    volt: num(5, 20),
    service_km: num(-100000, 100000, true),
    service_ym: Object.freeze({ kind: 'number', min: 202001, max: 209912, whole: true, ym: true }),      // YYYYMM, MM 01..12
    dtc_n: num(0, 999, true),
    cbs: Object.freeze({ kind: 'list', most: 40 })
});
const NAMES = Object.freeze(Object.keys(FIELDS).filter((n) => FIELDS[n].kind !== 'list'));
/** The ten things that can stand open, in the order they are named in (front and rear, the driver's and the passenger's side). */
const PARTS = Object.freeze(['door_fd', 'door_fp', 'door_rd', 'door_rp', 'win_fd', 'win_fp', 'win_rd', 'win_rp', 'boot', 'hood']);
const WATCH = Object.freeze(['lock'].concat(PARTS));
const USED = Object.freeze(['moving', 'ignition', 'engine']);
const NUMBERS = Object.freeze(NAMES.filter((n) => FIELDS[n].kind === 'number'));
const WHEELS = ['fl', 'fr', 'rl', 'rr'];

/* ---------------- the two warnings (server/CARDATA.md «The warnings») ---------------- */

const STAND = 10 * MIN;                           // it has stood like that for this long, by BMW's times, and a poll has seen it then
const FRESH = 12 * HOUR;                          // a state older than this is no news
const LOOK = 45 * MIN;                            // the poll that saw it may be this old
const SLACK = 5 * MIN;                            // BMW's picture may be this much older than the end of a trip we have
const USE = 3 * HOUR;                             // «moving», «ignition on», «engine on» hold a message back for this long
const USE_BEFORE = MIN;                           // ... when said no earlier than this before the state itself
const LIVE = 10 * MIN;                            // a trip whose segments came within this is still coming in
const GAP = 30 * MIN;                             // two messages of a kind are never closer
const CAP = 4;                                    // and never more of a kind in 24 hours

const own = (o, k) => Object.prototype.hasOwnProperty.call(o, k);
const plain = (x) => typeof x === 'object' && x !== null && !Array.isArray(x);
const int = Number.isSafeInteger;
/** An own member, or undefined. */
const at = (o, k) => (own(o, k) ? o[k] : undefined);
const between = (v, lo, hi) => (int(v) && v >= lo && v <= hi ? v : null);
/** The object has the files' version 1: what both of the helper's files and our ledger begin with. */
const fits = (x) => plain(x) && at(x, 'v') === 1;

/**
 * status.json -> { at, state, why, code: { user, link, exp } | null, lost_n, applied: { connect_n, disconnect_n, refresh_n },
 * kept (off, and the helper still holds a login of BMW's), api: { ok, try, next, every_s, rest, used, hand }, stream: { state, proved, since, msg, odd, next } }, or null: no version 1, no usable
 * time, a state or a `why` that is none of ours, counters that are none. Everything else has its own empty value.
 */
function cleanStatus(x, now) {
    if (!fits(x)) return null;
    const when = between(at(x, 'at'), T2020, now + AHEAD), state = at(x, 'state'), why = at(x, 'why'), ap = at(x, 'applied');
    if (when === null || typeof state !== 'string' || !own(WHY, state) || WHY[state].indexOf(why) < 0 || !plain(ap)) return null;
    const applied = {};
    for (const k of COUNTERS) {
        const n = between(at(ap, k), 0, N_MAX);
        if (n === null) return null;
        applied[k] = n;
    }
    // the code he is to confirm: shown only while he is asked to, and only what a code and BMW's own address look like
    const c = at(x, 'code');
    let code = null;
    if (state === 'wait' && plain(c)) {
        const user = at(c, 'user'), exp = between(at(c, 'exp'), now + 1, now + HOUR), link = at(c, 'link');
        if (typeof user === 'string' && USER_RE.test(user) && exp !== null) {
            code = { user, link: typeof link === 'string' && link.length <= LINK_MAX && LINK_RE.test(link) ? link : null, exp };
        }
    }
    const a = plain(at(x, 'api')) ? x.api : {}, s = plain(at(x, 'stream')) ? x.stream : {};
    const past = (v) => between(v, T2020, now + AHEAD), plan = (v) => between(v, T2020, now + 48 * HOUR);
    return {
        at: when, state, why, code, lost_n: between(at(x, 'lost_n'), 0, LOST_MAX) || 0, applied, ...(state === 'off' && why !== 'keys_dir' && at(x, 'kept') === true ? { kept: true } : {}),
        api: {
            ok: past(at(a, 'ok')), try: past(at(a, 'try')), next: plan(at(a, 'next')), every_s: PACES.indexOf(at(a, 'every_s')) < 0 ? PACES[0] : at(a, 'every_s'),
            rest: plan(at(a, 'rest')), used: between(at(a, 'used'), 0, 64) || 0, hand: between(at(a, 'hand'), 0, 3) || 0
        },
        stream: {
            state: STREAMS.indexOf(at(s, 'state')) < 0 ? 'off' : at(s, 'state'), proved: at(s, 'proved') === true,
            since: past(at(s, 'since')), msg: past(at(s, 'msg')), odd: past(at(s, 'odd')), next: plan(at(s, 'next'))
        }
    };
}

/** BMW's list of services made anew, member by member: { id, code: a row of ours, ym, km, status }, each null when it is none; an entry with neither an id nor a row goes. */
function services(v) {
    const month = (x) => (between(x, 202001, 209912) !== null && x % 100 >= 1 && x % 100 <= 12 ? x : null);
    return v.filter(plain).map((e) => {
        const code = at(e, 'code'), status = at(e, 'status');
        return {
            id: between(at(e, 'id'), 0, 9999), code: typeof code === 'string' && Rows.row(code) !== null ? code : null, ym: month(at(e, 'ym')), km: between(at(e, 'km'), -100000, 200000),
            status: ['OK', 'PENDING', 'OVERDUE'].indexOf(status) >= 0 ? status : null
        };
    }).filter((e) => e.id !== null || e.code !== null);
}

/** v is what the field's row of FIELDS allows. */
function valid(name, v) {
    const r = own(FIELDS, name) ? FIELDS[name] : null;
    if (r === null) return false;
    if (r.kind === 'list') return Array.isArray(v) && v.length <= r.most;
    if (r.kind === 'lock') return v === null || LOCKS.indexOf(v) >= 0;
    if (r.kind === 'part') return v === null || v === 'closed' || v === 'open';
    if (r.kind === 'flag') return v === null || v === true || v === false;
    if (typeof v !== 'number' || !isFinite(v) || v < r.min || v > r.max || (r.whole && !Number.isInteger(v))) return false;
    return !r.ym || (v % 100 >= 1 && v % 100 <= 12);
}

/**
 * state.json -> { polled, f }. polled: when the request of the last poll that was answered left, or null. f: of our 31 names those
 * that are a member of the file's own, with a time BMW could have said and a value of their row; anything else is not there.
 */
function cleanState(x, now) {
    const out = { polled: null, f: {} };
    if (!fits(x)) return out;
    out.polled = between(at(x, 'polled'), T2020, now + AHEAD);
    const f = at(x, 'f');
    if (!plain(f)) return out;
    for (const name of Object.keys(FIELDS)) {
        const e = at(f, name);
        if (!plain(e)) continue;
        const t = between(at(e, 't'), T2020, now + AHEAD), v = at(e, 'v');
        if (t !== null && valid(name, v)) out.f[name] = { v: FIELDS[name].kind === 'list' ? services(v) : v, t };
    }
    return out;
}

/** Our own control.json: the three counters and when it was written, each 0 when it is not there or no such number. */
function cleanControl(x) {
    const o = plain(x) ? x : {}, out = { at: between(at(o, 'at'), 0, Number.MAX_SAFE_INTEGER) || 0 };
    COUNTERS.forEach((k) => { out[k] = between(at(o, k), 0, N_MAX) || 0; });
    return out;
}

/**
 * Our own ledger: { lock, open: { key, at } | null, shut: { lock, open: key | null }, lost_n, lost_at, sent: { lock, open: [ms, ...] } }; a member
 * that is none of that is empty. lock, open: the parking last told of; shut: the one at which it was last seen locked, or with nothing open.
 */
function cleanSaid(x) {
    const o = fits(x) ? x : {}, s = plain(at(o, 'sent')) ? o.sent : {}, h = plain(at(o, 'shut')) ? o.shut : {};
    const key = (v) => (typeof v === 'string' && /^[od]\d{1,9}$/.test(v) ? v : null);
    const told = (v) => (plain(v) && key(at(v, 'key')) !== null && int(at(v, 'at')) ? { key: v.key, at: v.at } : null);
    const list = (v) => (Array.isArray(v) ? v.filter((t) => int(t)).slice(-CAP) : []);
    return {
        lock: told(at(o, 'lock')), open: told(at(o, 'open')), shut: { lock: key(at(h, 'lock')), open: key(at(h, 'open')) }, lost_n: between(at(o, 'lost_n'), 0, LOST_MAX) || 0, lost_at: int(at(o, 'lost_at')) ? o.lost_at : null,
        sent: { lock: list(at(s, 'lock')), open: list(at(s, 'open')) }
    };
}

/** The status is of a helper that still pulses. */
const fresh = (S, now) => S !== null && now - S.at <= STALE_MS;

/** The button the helper has not applied yet: 'disconnect' | 'connect' | 'refresh' | null. Only a helper that pulses can be waited for. */
function pend(S, C, isFresh) {
    if (!isFresh) return null;
    if (C.disconnect_n > S.applied.disconnect_n) return 'disconnect';
    if (C.connect_n > S.applied.connect_n) return 'connect';
    return C.refresh_n > S.applied.refresh_n ? 'refresh' : null;
}

/** The newest time among these fields of f, or null when none of them is there. */
function newest(f, names) {
    let t = null;
    names.forEach((n) => { if (own(f, n) && (t === null || f[n].t > t)) t = f[n].t; });
    return t;
}

/** The ten parts sorted into what is open, shut and not known, each in the order of PARTS. */
function partsOf(f) {
    const open = [], shut = [], unknown = [];
    PARTS.forEach((p) => { const v = own(f, p) ? f[p].v : null; (v === 'open' ? open : v === 'closed' ? shut : unknown).push(p); });
    return { open, shut, unknown };
}

/**
 * The car as BMW last told it (`bmw.car`). o: { now, live: the status is fresh and connected, asked: and BMW has been heard lately, tripEnd: the end of the car's latest trip
 * with a known clock | null, ymNow: this month as YYYYMM in the server's zone }.
 */
function carOf(f, o, words) {
    const lock = own(f, 'lock') ? f.lock.v : null, p = partsOf(f), heard = newest(f, NAMES), watched = newest(f, WATCH);
    const val = (n) => (own(f, n) ? f[n].v : null);
    // BMW's picture is of before a trip we have: how the car stands now, it cannot say
    const behind = o.tripEnd !== null && o.tripEnd - heard > SLACK;
    const days = Math.floor((o.now - heard) / DAY);
    const old = behind ? words.behind(heard, o.tripEnd) : o.now - heard >= 2 * DAY && (o.asked || !o.live) ? words.silent(days) : null;
    const tone = !o.live || !o.asked || behind ? 'dim' : lock === 'unlocked' || lock === 'partly' || p.open.length ? 'warn' : lock === 'locked' && p.shut.length === PARTS.length ? 'ok' : 'dim';
    const tyres = {};
    WHEELS.forEach((w) => { tyres[w] = { bar: val('tyre_' + w), target: val('tyre_' + w + '_t') }; });
    const km = val('service_km'), ym = val('service_ym');
    const t = (n) => (own(f, n) ? f[n].t : null);
    return {
        at: watched !== null ? watched : heard, head: words.head(lock), tone, sub: words.sub(p), old,
        nums_at: newest(f, NUMBERS), fuel_l: val('fuel_l'), fuel_pct: val('fuel_pct'), range_km: val('range_km'), odo_km: val('odo_km'),
        tyres, volt: val('volt'), service: km === null && ym === null ? null : words.service(km, ym, o.ymNow), faults: val('dtc_n'), faults_more: false, faults_care: null, faults_part: false,       // report_bmw.js puts these three
        lock, open: p.open.map((n) => words.part(n)),
        times: { fuel_l: t('fuel_l'), range_km: t('range_km'), odo_km: t('odo_km'), tyres: newest(f, WHEELS.map((w) => 'tyre_' + w)), volt: t('volt') }
    };
}

/** The row of the connection's table that applies (bmw_text.js note()), or null: connected, with values, nothing to say. */
function noteOf(S, isFresh, waits, C, has, now, words) {
    if (S === null) return words.note('none');
    if (!isFresh) return words.note('stale', { at: S.at });
    if (waits !== null) return words.note(now - C.at > LATE_MS ? 'late' : 'pend_' + waits);
    if (S.state === 'off') return words.note(S.kept ? 'off_kept' : 'off_' + S.why);
    if (S.state === 'ready') return words.note(S.why === null ? 'ready' : 'ready_' + S.why);
    if (S.state === 'wait') return words.note(S.code && S.code.link ? 'wait_link' : 'wait_code');
    if (S.state === 'lost') return words.note('lost');
    if (S.why === null) return has ? null : words.note('on_empty');
    return words.note('on_' + S.why, { ok: S.api.ok, next: S.api.next, rest: S.api.rest });
}

/**
 * `bmw` of /ui/api/car, every key always there. o: { S: cleanStatus() | null, F: cleanState(), C: cleanControl(), now, tripEnd, ymNow,
 * warn: { lock, open: the two switches, bound: Telegram is on and a chat is bound } }; words: bmw_text.js make().
 */
function view(o, words) {
    const S = o.S, now = o.now, isFresh = fresh(S, now), state = S ? S.state : 'none', waits = S ? pend(S, o.C, isFresh) : null;
    const has = Object.keys(o.F.f).length > 0, idle = isFresh && waits === null, on = isFresh && state === 'on';
    const asked = on && ((S.stream.state === 'up' && S.stream.proved) || (o.F.polled !== null && now - o.F.polled <= ASKED));
    const foot = [];
    if (on) {
        const line = words.stream(S.stream);
        if (line) foot.push(line);
        foot.push(words.poll(S.api), words.warns(o.warn.lock, o.warn.open, o.warn.bound, seesUse(o.F.f)));
    }
    return {
        state,
        first: !(state === 'none' || (state === 'off' && S.why === 'no_id' && !S.kept)),
        busy: isFresh && (waits !== null || state === 'wait' || (state === 'on' && S.why === 'setup')),
        note: noteOf(S, isFresh, waits, o.C, has, now, words),
        code: isFresh && state === 'wait' && S.code ? { code: S.code.user, link: S.code.link, left_min: Math.max(1, Math.ceil((S.code.exp - now) / MIN)) } : null,
        can: {
            connect: idle && (state === 'ready' || state === 'lost'),
            disconnect: idle && (state === 'wait' || state === 'on' || state === 'lost' || (state === 'off' && S.kept === true)),
            refresh: idle && state === 'on' && S.why !== 'limit' && S.why !== 'setup' && S.api.hand > 0 && !(S.api.rest > now)
        },
        faults: null,                               // the list behind the number: report_bmw.js puts it
        car: has ? carOf(o.F.f, { now, live: on, asked, tripEnd: o.tripEnd, ymNow: o.ymNow }, words) : null,
        foot
    };
}

/** The UTC day of a time as YYYYMMDD. */
const utcDay = (ms) => new Date(ms).toISOString().slice(0, 10).replace(/-/g, '');

/** What stands between two drives: 'o' + the odometer, or null without one. */
const parking = (f) => (own(f, 'odo_km') ? 'o' + f.odo_km.v : null);

/** The parking at which the car is locked (kind 'lock'), or at which parts are known and none is open ('open'); else null. */
function shutAt(kind, f) {
    if (kind === 'lock') return own(f, 'lock') && f.lock.v === 'locked' ? parking(f) : null;
    const p = partsOf(f);
    return p.shut.length && !p.open.length ? parking(f) : null;
}

/** BMW has ever told whether the car is in use; without that a drive cannot be told from standing. */
const seesUse = (f) => USED.some((n) => own(f, n));

/**
 * One of the two warnings, as the newest values stand. kind: 'lock' | 'open'. o: { f: cleanState().f, polled, now, said: cleanSaid(),
 * on: the kind's switch, tripEnd: the end of the car's latest trip | null, live: one of its trips is coming in }.
 * -> null: nothing is unlocked (nothing is open). Else { key, at, from, lock, parts, why }:
 *   key    the parking: 'o' + the odometer, so that a new drive is a new one; without an odometer 'd' + the UTC day of the state
 *   at     BMW's time of the state (of the part opened last); from: since when it stands like that: not before the odometer's time or the
 *          last word on the ignition, the engine or moving (he may have driven on with a window down)
 *   lock   the lock's word; parts: what is open, in the order of PARTS
 *   why    the first thing that holds the message back, or null: it may go, if the queue's folder, the bridge and a chat are there
 * «Ten minutes» are BMW's own times and a poll that saw the state at its tenth minute or later, never our clock: a poll at minute 3
 * says nothing about minute 10 (he may have locked the car at minute 5).
 */
function verdict(kind, o) {
    const f = o.f, now = o.now, L = o.said, lock = own(f, 'lock') ? f.lock.v : null;
    const parts = kind === 'open' ? partsOf(f).open : [];
    if (kind === 'lock' ? !(lock === 'unlocked' || lock === 'partly') : !parts.length) return null;
    const T = kind === 'lock' ? f.lock.t : newest(f, parts), odo = own(f, 'odo_km') ? f.odo_km : null;
    const from = Math.max(T, odo ? odo.t : 0, newest(f, USED) || 0), key = parking(f) || 'd' + utcDay(T), told = L[kind];
    // opened where it had stood shut, and nothing ever said whether it is in use: he may be driving off
    const blind = !seesUse(f) && ((odo && T - odo.t > SLACK) || L.shut[kind] === key);
    const used = USED.some((n) => own(f, n) && f[n].v === true && f[n].t >= T - USE_BEFORE && now - f[n].t < USE);
    const why = !o.on ? 'off'
        : told && told.key === key ? 'said'
        : now - T > FRESH ? 'old'
        : used ? 'use'
        : blind ? 'blind'
        : o.live ? 'trip'
        : o.tripEnd !== null && o.tripEnd - newest(f, NAMES) > SLACK ? 'stale'
        : !(o.polled !== null && o.polled - from >= STAND) ? 'stand'
        : now - o.polled > LOOK ? 'look'
        : told && now - told.at < GAP ? 'gap'
        : L.sent[kind].filter((t) => now - t < DAY).length >= CAP ? 'cap'
        : null;
    return { key, at: T, from, lock, parts, why };
}

module.exports = {
    cleanStatus, cleanState, cleanControl, cleanSaid, fits, valid, fresh, pend, view, verdict,
    FIELDS, NAMES, PARTS, WATCH, NUMBERS, shutAt, seesUse, WHY, LINK_RE, USER_RE, T2020, STALE_MS, LATE_MS, N_MAX,
    STAND, FRESH, LOOK, SLACK, USE, LIVE, GAP, CAP
};
