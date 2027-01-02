'use strict';
/**
 * faults_car.js - what the car itself read out of its fault memory (server/CARDATA.md «What the car reads itself»): its app «Ошибки» asks the control units, Cat
 * Clusters brings the list here. It says what BMW's list cannot: which entries are there now, which units answered, what was cleared. One way for data: a list
 * comes in, words go back. Nothing here, and nothing in its answers, can make the car clear or ask anything.
 *
 *   Pure:
 *   cleanBody(value)              the body of POST /api/v1/faults as parsed -> { r: the reading } | { bad: the member that does not fit }
 *   whenOf(at, sent, now)         the true time of something that the car's clock calls `at` (sent: that clock when it was sent, or null) -> ms, or null: nobody can say
 *   cleanMemory(value, car)       our own data/faults/<car>.json -> the memory of that car as the car told it (an empty one for anything else)
 *   take(M, r, o)                 the memory after a reading, a new object; o: { t: whenOf() | null, got: the clock here }
 *   inMemory(status)              is it an entry of the memory: there now, pending or confirmed (bits 0, 2, 3)
 *   stands(status)                has the unit something against this code at all (bits 0-3, 5, 7): what take() keeps
 *   With files:
 *   make({ cfg, log, rs, ctx, texts, pack })  -> { api: { '/api/v1/faults': { POST }, '/api/v1/faults/pack': { GET } }, read(car), cars() }; texts(keys, typeOf): what each code means
 *                                (faults.js words); pack: dtc_texts.js, or null: the owner has not switched the private pack on (packOn())
 *   packOn(env)                  RECV_FAULT_PACK is `on`
 *
 * data/faults/<car>.json, ours, a car each:
 *   { v, car, last: { at, t, got, scope, ok, refused, silent, deaf: [units that refused or were silent] } | null, ats: [the last 20 `at`],
 *     units: { '<unit>': { type, at, sure, read: the `at` of the reading that it answered last } },
 *     seen: { '<unit>:<CODE>': { first, last, gone, now, weak?, old?, back?, backs? } }, cleared: { at, t, units, was: ['<unit>:<CODE>'], known } | null }
 *   `at` is the car's own clock, a name and no time; every other time is ours: whenOf(), or the clock here when that cannot tell.
 *
 * The rules, those of BMW's ledger (faults.js) with one difference, that the car says which units answered:
 *   - an entry is gone only by a reading in which its unit answered and does not name it; one that it names is there, whatever its status says. A unit that refused or was silent changes
 *     nothing of its entries;
 *   - `weak`: neither pending nor confirmed, so only a reading of everything (scope all) can name it: one of the stored ones, where it is missing, says nothing of it;
 *   - what `now` says is of the reading that its unit answered last: faults.js join() believes it only when that is the last one and not long ago;
 *   - `old`: it was there at the first reading of its unit, so nobody knows since when;
 *   - sure: the time of a unit's last answer can be trusted. When not (the car's clock was wrong), its answer still counts for the car's own entries, one after the other as they
 *     came, but it never overrules BMW (faults.js join);
 *   - a clear is what the car did, told once: units, the ones that confirmed it. It takes no entry away: the reading after it does;
 *   - the same `at` again changes nothing; neither does an older one.
 * What goes back is for the car's own entries, never a dictionary to ask: a reading that is not taken gets words only for what stands in the memory already, and BMW's own words
 * (the owner's private files) go out for WORDS_MAX different codes of a car in a day.
 * The private pack (RECV_FAULT_PACK, off unless the owner writes `on`): all of BMW's texts for the very types of unit that the car itself told, for it to keep. PACKS_MAX a car in a
 * day, of TYPES_MAX different types: more than any one car has, and no way to read the files out in an afternoon.
 * Never logged: a code, a unit, a type. Only how many.
 */
const path = require('path');
const F = require('./format');
const Shape = require('./shape');
const H = require('./http');
const IO = require('./report_io');
const Ingest = require('./ingest');
const Older = require('./older');
const Faults = require('./faults');
const { CLOCK_FLOOR_MS } = require('../../shared/rec_format');

const MIN = 60000, DAY = 86400000, T2020 = 1577836800000, AHEAD = 10 * MIN, T2100 = 4102444800000;
const NEAR_MS = 2 * MIN;                        // the car's clock this near ours is right: how long the way took is no correction
const LAG_MAX = 400 * DAY;                      // a reading that old, or a clock that far off
const GONE_MS = 30 * DAY;                       // as in BMW's ledger
const BODY_MAX = 64 * 1024, ANSWER_MAX = 60 * 1024;             // (the car keeps 64 KiB of an answer: shared/rec_upload.js MAX_ANSWER)
const WHY_SIZE = 22;                            // bytes of a code's line in `none`, at most: every code that is still to come keeps room for that
const UNITS_MAX = 128, LIST_MAX = 1000, SEEN_MAX = 1500, ATS = 20;
const FILE_MAX = 512 * 1024;
const NEW_MAX = 30, NEW_MS = 10 * MIN;          // readings of one car
const WORDS_MAX = 500;                          // BMW's own words: different codes of one car in a day (a car's memory has some tens)
const PACKS_MAX = 6, TYPES_MAX = 96;
const CODE_RE = /^[0-9A-F]{6}$/, TYPE_RE = /^[0-9A-F]{6}$/, KEY_RE = /^(0|[1-9]\d{0,2}):[0-9A-F]{6}$/, UNIT_RE = /^(0|[1-9]\d{0,2})$/;
const HOW = ['ok', 'refused', 'silent'], SCOPES = ['stored', 'all'];

const own = (o, k) => Object.prototype.hasOwnProperty.call(o, k);
const plain = (x) => typeof x === 'object' && x !== null && !Array.isArray(x);
const int = Number.isSafeInteger;
const isUnit = (v) => int(v) && v >= 0 && v <= 255;
const time = Shape.clock;                                      // of a server's: whatever it said when it wrote the file (shape.js)
const clock = (v) => int(v) && v >= T2020 && v <= T2100;        // of the car's: whatever it says
const keysAre = (o, names) => { const k = Object.keys(o); return k.length === names.length && names.every((n) => own(o, n)); };
const keyOk = (k) => typeof k === 'string' && KEY_RE.test(k) && Number(k.split(':')[0]) <= 255;
const inMemory = (status) => (status & 0x0d) !== 0;
const stands = (status) => (status & 0xaf) !== 0;
const isWeak = (status) => (status & 0x0c) === 0;

/* ---------------- what comes in ---------------- */

/** Whole or not at all: a list that is wrong in one place is not to be believed in the others. */
function cleanBody(x) {
    if (!plain(x)) return { bad: 'json' };
    if (!keysAre(x, ['v', 'at', 'scope', 'units', 'list', 'cleared'])) return { bad: 'keys' };
    if (x.v !== 1) return { bad: 'v' };
    if (!clock(x.at)) return { bad: 'at' };
    if (SCOPES.indexOf(x.scope) < 0) return { bad: 'scope' };
    const units = new Map(), list = new Map();
    if (!Array.isArray(x.units) || !x.units.length || x.units.length > UNITS_MAX) return { bad: 'units' };
    for (const e of x.units) {
        if (!Array.isArray(e) || e.length !== 3 || !isUnit(e[0]) || units.has(e[0]) || !(e[1] === null || (typeof e[1] === 'string' && TYPE_RE.test(e[1]))) || HOW.indexOf(e[2]) < 0) return { bad: 'units' };
        units.set(e[0], { type: e[1], how: e[2] });
    }
    // (nobody answered: that is no reading, and the car does not send it)
    if (!Array.from(units.values()).some((u) => u.how === 'ok')) return { bad: 'units' };
    if (!Array.isArray(x.list) || x.list.length > LIST_MAX) return { bad: 'list' };
    for (const e of x.list) {
        if (!Array.isArray(e) || e.length !== 3 || !isUnit(e[0]) || typeof e[1] !== 'string' || !CODE_RE.test(e[1]) || !isUnit(e[2])) return { bad: 'list' };
        const k = e[0] + ':' + e[1];
        if (list.has(k) || !units.has(e[0]) || units.get(e[0]).how !== 'ok') return { bad: 'list' };
        list.set(k, e[2]);
    }
    const c = x.cleared;
    if (c !== null) {
        if (!plain(c) || !keysAre(c, ['at', 'units']) || !clock(c.at) || c.at > x.at || !Array.isArray(c.units) || !c.units.length || c.units.length > UNITS_MAX ||
            !c.units.every(isUnit) || new Set(c.units).size !== c.units.length) return { bad: 'cleared' };
    }
    return { r: { at: x.at, scope: x.scope, units, list, cleared: c && { at: c.at, units: c.units.slice() } } };
}

/**
 * With `sent` the two moments are of one clock, so what lies between them is true even when the clock is not. Without it the clock must be believable by itself. A clock that was
 * put right between the two gives an answer out of the bounds, or null: then nobody can say, and it is never guessed.
 */
function whenOf(at, sent, now) {
    let t = at;
    if (sent !== null) {
        const lag = sent - at;
        if (lag < 0 || lag > LAG_MAX) return null;
        if (Math.abs(now - sent) > NEAR_MS) t = now - lag;
    }
    if (t < CLOCK_FLOOR_MS || t > now + AHEAD || now - t > LAG_MAX) return null;
    return Math.min(t, now);
}

/* ---------------- the memory as the car told it ---------------- */

const empty = (car) => ({ v: 1, car, last: null, ats: [], units: {}, seen: {}, cleared: null });

/** faults/<car>.json as it is written: one that cleanMemory() takes for a new one is none, nor one with more entries than take() leaves in it. */
const soundFile = (v, car) => cleanMemory(v, car).last !== null && Object.keys(v.seen).length <= SEEN_MAX;
function cleanMemory(x, car) {
    const M = empty(car);
    if (!plain(x) || x.v !== 1 || x.car !== car || !plain(x.last) || !clock(x.last.at) || !time(x.last.got) || !(x.last.t === null || time(x.last.t)) || !plain(x.units) || !plain(x.seen)) return M;
    const n = (v) => (int(v) && v >= 0 && v <= UNITS_MAX ? v : 0);
    M.last = { at: x.last.at, t: x.last.t, got: x.last.got, scope: x.last.scope === 'all' ? 'all' : 'stored', ok: n(x.last.ok), refused: n(x.last.refused), silent: n(x.last.silent), deaf: (Array.isArray(x.last.deaf) ? x.last.deaf : []).filter(isUnit).slice(0, UNITS_MAX) };
    M.ats = (Array.isArray(x.ats) ? x.ats : []).filter(clock).slice(-ATS);
    Object.keys(x.units).slice(0, 256).forEach((k) => {
        const u = x.units[k];
        if (UNIT_RE.test(k) && Number(k) <= 255 && plain(u) && (u.at === null || time(u.at))) M.units[k] = { type: typeof u.type === 'string' && TYPE_RE.test(u.type) ? u.type : null, at: u.at, sure: u.sure === true, read: clock(u.read) ? u.read : null };
    });
    Object.keys(x.seen).slice(0, SEEN_MAX).forEach((k) => {
        const e = x.seen[k];
        if (!keyOk(k) || !plain(e) || !time(e.first) || !time(e.last) || !(e.gone === null || time(e.gone))) return;
        M.seen[k] = Object.assign({ first: e.first, last: e.last, gone: e.gone, now: e.now === true }, e.old === true ? { old: true } : {},
            time(e.back) ? { back: e.back, backs: int(e.backs) && e.backs > 0 && e.backs < 10000 ? e.backs : 1 } : {}, e.weak === true ? { weak: true } : {});
    });
    const c = x.cleared;
    if (plain(c) && clock(c.at) && time(c.t) && Array.isArray(c.units) && Array.isArray(c.was)) M.cleared = { at: c.at, t: c.t, units: c.units.filter(isUnit).slice(0, UNITS_MAX), was: c.was.filter(keyOk).slice(0, SEEN_MAX), known: c.known === true };
    return M;
}

/** The time of the last reading, or null: there is none, or our clock was ahead when it came (or is behind now): nothing is measured by that. */
const lastOf = (last, now) => { const v = last ? (last.t === null ? last.got : last.t) : null; return v !== null && v <= now + AHEAD ? v : null; };
/** Our clock was ahead once and is right now (the car's says the same): what the memory has of days to come is of now, and nothing of it goes. */
function settle(M, now) {
    if (!M.last || Math.max(M.last.got, M.last.t || 0) <= now + AHEAD) return M;
    const t = (v) => (v === null ? null : Math.min(v, now)), all = (o, keys) => Object.keys(o).reduce((a, k) => {
        a[k] = Object.assign({}, o[k]);
        keys.forEach((n) => { if (n in a[k]) a[k][n] = t(a[k][n]); });
        return a;
    }, {});
    return Object.assign({}, M, {
        last: Object.assign({}, M.last, { got: t(M.last.got), t: t(M.last.t) }), units: all(M.units, ['at']), seen: all(M.seen, ['first', 'last', 'gone', 'back']),
        cleared: M.cleared && Object.assign({}, M.cleared, { t: t(M.cleared.t) })
    });
}

/** Is this reading older than the last one? By the car's own clock; when that went back, by the true times, if both are known. */
function isOlder(M, r, t, now) {
    return !!M.last && r.at <= M.last.at && t !== null && M.last.t !== null && lastOf(M.last, now) !== null && t < M.last.t;
}

function take(M0, r, o) {
    const M = Object.assign({}, M0, { units: Object.assign({}, M0.units), seen: Object.assign({}, M0.seen) }), last = M0.last;
    // it came later, so it is the later one, however long the other was on its way: our times never go back
    const mine = o.t === null ? o.got : o.t, at = Math.max(mine, lastOf(last, o.got) || 0), sure = o.t !== null && (at === mine || last.t !== null);
    const count = { ok: 0, refused: 0, silent: 0 }, deaf = [], entries = Array.from(r.list.keys()).filter((k) => stands(r.list.get(k)));
    const unitOf = (k) => Number(k.split(':')[0]);
    if (r.cleared && !(M0.cleared && M0.cleared.at === r.cleared.at)) {
        const of = new Set(r.cleared.units), then = Math.max(T2020, at - (r.at - r.cleared.at));
        const before = Object.keys(M0.seen).filter((k) => M0.seen[k].gone === null && of.has(unitOf(k)));
        // the memory of these units was empty then: what stands in it now has come back, whether we knew it before or not
        M.cleared = {
            at: r.cleared.at, t: then, units: r.cleared.units, was: Array.from(new Set(before.concat(entries.filter((k) => of.has(unitOf(k)))))).slice(0, SEEN_MAX),
            known: r.cleared.units.every((u) => own(M0.units, String(u)) && M0.units[u].at !== null)
        };
    }
    r.units.forEach((u, unit) => {
        count[u.how]++;
        const was = own(M0.units, String(unit)) ? M0.units[unit] : { type: null, at: null, sure: false, read: null };
        M.units[unit] = u.how === 'ok' ? { type: u.type || was.type, at, sure, read: r.at } : Object.assign({}, was, { type: u.type || was.type });
        if (u.how !== 'ok') { deaf.push(unit); return; }
        const here = new Set(entries.filter((k) => unitOf(k) === unit));
        here.forEach((k) => {
            const e = own(M0.seen, k) ? M0.seen[k] : null, now = (r.list.get(k) & 1) === 1;
            const x = !e ? Object.assign({ first: at, last: at, gone: null, now }, was.at === null ? { old: true } : {})
                : Object.assign({}, e, { last: at, gone: null, now }, e.gone === null ? {} : { back: at, backs: (e.backs || 0) + 1 });
            delete x.weak;
            M.seen[k] = isWeak(r.list.get(k)) ? Object.assign(x, { weak: true }) : x;
        });
        Object.keys(M0.seen).forEach((k) => { if (unitOf(k) === unit && M0.seen[k].gone === null && !here.has(k) && !(M0.seen[k].weak && r.scope === 'stored')) M.seen[k] = Object.assign({}, M0.seen[k], { gone: at, now: false }); });
    });
    Object.keys(M.seen).forEach((k) => { if (M.seen[k].gone !== null && o.got - M.seen[k].gone > GONE_MS) delete M.seen[k]; });
    // those that are gone make room, the ones gone longest first; then the ones that were seen last the longest ago
    const over = Object.keys(M.seen).length - SEEN_MAX, rank = (e) => (e.gone !== null ? e.gone - T2100 : e.last);
    if (over > 0) Object.keys(M.seen).sort((a, b) => rank(M.seen[a]) - rank(M.seen[b])).slice(0, over).forEach((k) => { delete M.seen[k]; });
    M.last = Object.assign({ at: r.at, t: sure ? at : null, got: last && last.got <= o.got + DAY ? Math.max(o.got, last.got) : o.got, scope: r.scope }, count, { deaf });
    M.ats = M0.ats.filter((x) => x !== r.at).concat(r.at).slice(-ATS);
    return M;
}

/* ---------------- the files and the request ---------------- */

function make(o) {
    const { cfg, log, rs, ctx } = o, dir = path.join(rs.root, 'faults');
    const fresh = new Map();                    // car -> the times of its new readings (cfg.now)
    const told = new Map();                     // car -> Map(key and type of the unit -> when BMW's own words for it went out last)
    const tails = new Map();                    // car -> the end of its queue: one reading after the other
    let unreadAt = -Infinity;                   // when a file that cannot be read was said in the log
    const fileOf = (car) => path.join(dir, car + '.json');

    /** { M, cannot, broken }: cannot: the file is there and cannot be read now, so it is not written over; broken: put aside before the next is written. */
    async function look(car) {
        if (typeof car !== 'string' || !F.CAR_RE.test(car)) return { M: null, cannot: false, broken: false };
        const r = (await IO.realDir(dir)) ? await IO.readJsonEx(fileOf(car), FILE_MAX) : { value: null, why: 'missing' };
        if (r.why && r.why !== 'missing' && !(cfg.now() - unreadAt < 10 * MIN)) { unreadAt = cfg.now(); log.warn('car_faults', { result: 'file', reason: r.why }); }
        const M = cleanMemory(r.value, car);
        return { M, cannot: !!r.why && r.why !== 'missing' && r.why !== 'broken', broken: r.why !== 'missing' && !M.last };
    }
    /** The memory of this car as it told it last, or null: it never did. */
    async function read(car) {
        const { M } = await look(car);
        return M && M.last ? M : null;
    }
    /** The cars that told something. */
    async function cars() {
        try { return (await IO.listFiles(dir, /^[a-z0-9][a-z0-9-]{0,31}\.json$/)).map((f) => f.slice(0, -5)); } catch (e) { return []; }
    }
    function oneByOne(car, fn) {
        const p = (tails.get(car) || Promise.resolve()).then(fn, fn), end = p.then(() => {}, () => {});
        tails.set(car, end);
        end.then(() => { if (tails.get(car) === end) tails.delete(car); });
        return p;
    }

    /** One reading: -> { stored: 'new' | 'same' | 'older' } | { wait: seconds } | { no: the reason it could not be written }. */
    async function put(car, r, sent) {
        const got = cfg.now(), was = await look(car), M = sent !== null && Math.abs(got - sent) <= NEAR_MS ? settle(was.M, got) : was.M;
        if (was.cannot) return { no: 'unread' };
        if (M.ats.indexOf(r.at) >= 0) return { stored: 'same' };
        const t = whenOf(r.at, sent, got);
        if (isOlder(M, r, t, got)) return { stored: 'older' };
        const times = (fresh.get(car) || []).filter((x) => x <= got && got - x < NEW_MS);
        if (times.length >= NEW_MAX) return { wait: Math.max(1, Math.ceil((times[0] + NEW_MS - got) / 1000)) };
        try {
            await IO.ensureDir(dir);
            if (was.broken) log.error('file_broken', { name: 'faults/' + (await IO.putAside(fileOf(car))) });
            // (what is gone for a month, or did not fit, goes into the file of its year first)
            const next = take(M, r, { t, got }), past = Faults.left({ seen: M.seen }, next);
            if (past.length) await Older.put(dir, car, past, Faults.olderOf(rs, log));
            await rs.write(fileOf(car), next);
        } catch (e) { return { no: e.code || 'error' }; }
        fresh.set(car, times.concat(got));
        return { stored: 'new', loose: t === null };
    }

    /** May BMW's own words for this code go out to this car today? One that went out already may again: the car asks with every reading. */
    function mayTell(car, k, now) {
        const m = told.get(car) || new Map();
        told.set(car, m);
        if (!m.has(k)) m.forEach((at, x) => { if (!(now - at < DAY && at <= now)) m.delete(x); });
        if (!m.has(k) && m.size >= WORDS_MAX) return false;
        m.set(k, now);
        return true;
    }

    /**
     * What the codes that were sent mean, those that are there now first, as many as fit in an answer; none: why the others have no text ('held': it is here, but there was no room
     * for it, or not today). kept: the reading was not taken, so only what the memory has of it.
     */
    async function words(car, r, kept) {
        const M = r.list.size ? await read(car) : null;
        const rank = (s) => (s & 1 ? 0 : inMemory(s) ? 1 : 2), keys = Array.from(r.list.keys()).filter((k) => !kept || (M !== null && own(M.seen, k))).sort((a, b) => rank(r.list.get(a)) - rank(r.list.get(b)));
        const typeOf = (unit) => { const u = r.units.get(unit); return (u && u.type) || (M && own(M.units, String(unit)) ? M.units[unit].type : null); };
        const m = keys.length ? await o.texts(keys, typeOf) : new Map(), texts = {}, none = {};
        const now = cfg.now();
        let size = 200, cut = 0, held = 0, left = keys.length;
        keys.forEach((k) => {
            const w = m.get(k), not = (why) => { none[k] = why; size += WHY_SIZE; };
            left--;
            if (!w || w.none) return void not(w ? w.none : 'server');
            const s = Buffer.byteLength(JSON.stringify(w)) + k.length + 4;
            if (size + s + left * WHY_SIZE > ANSWER_MAX) { cut++; return void not('held'); }
            if (w.by === 'bmw' && !mayTell(car, k + ' ' + (typeOf(Number(k.split(':')[0])) || ''), now)) { cut++; held++; return void not('held'); }
            size += s;
            texts[k] = w;
        });
        if (held) log.warn('car_faults', { car, result: 'words', n: held });
        return Object.assign({ texts }, Object.keys(none).length ? { none } : {}, cut ? { cut } : {});
    }

    /** The units of this car with their types, as it told them. */
    const typed = (M) => (M ? Object.keys(M.units).filter((k) => M.units[k].type !== null).map((k) => ({ unit: Number(k), type: M.units[k].type })) : []);
    /** For the answer: which pack the car may have ({} when none; true: not to be said now, the car keeps what it has). */
    async function offer(car) {
        const tag = o.pack ? o.pack.tagOf(typed(await read(car))) : null;
        return tag === null ? {} : { pack: tag };
    }
    const gave = new Map();                                         // car -> { at: [times], types: Map(type -> time) }
    async function getPack(req, res, ip) {
        const a = await ctx.api.authCar(req, res, ip);
        if (!a) return undefined;
        const lim = ctx.limits.take(a.car);
        if (!lim.ok) return ctx.api.early(req, res, 429, 'rate_limited', 'backoff', lim.wait);
        try {
            if (await H.drain(req, cfg.maxBody) === 'aborted') return undefined;
            const none = (after) => H.apiError(res, 404, 'none_yet', 'later', after), units = o.pack ? typed(await read(a.car)) : [], tag = units.length ? o.pack.tagOf(units) : null;
            if (typeof tag !== 'string') return none(tag === true ? 3600 : 86400);
            const etag = '"' + tag + '"';
            if (req.headers['if-none-match'] === etag) { res.writeHead(304, H.headers({ etag })); return void res.end(); }
            const now = cfg.now(), g = gave.get(a.car) || { at: [], types: new Map() }, near = (t) => t <= now && now - t < DAY;
            g.at = g.at.filter(near);
            g.types.forEach((t, k) => { if (!near(t)) g.types.delete(k); });
            const fresh = units.filter((u) => !g.types.has(u.unit + ' ' + u.type));
            if (g.at.length >= PACKS_MAX || g.types.size + fresh.length > TYPES_MAX) { log.warn('car_faults', { car: a.car, result: 'pack_often' }); return none(86400); }
            gave.set(a.car, g);
            g.at.push(now);
            fresh.forEach((u) => g.types.set(u.unit + ' ' + u.type, now));
            const p = await oneByOne(' pack', () => o.pack.pack(units));
            if (!p) return none(3600);
            log.info('car_faults', { car: a.car, result: 'pack', n: p.n, used: p.units });
            res.writeHead(200, H.headers({ 'content-type': 'application/octet-stream', 'content-length': p.bytes.length, etag: '"' + p.tag + '"' }));
            return void res.end(p.bytes);
        } finally { lim.done(); }
    }

    async function post(req, res, ip) {
        const a = await ctx.api.authCar(req, res, ip);
        if (!a) return undefined;
        const early = (...x) => ctx.api.early(req, res, ...x), h = req.headers, cl = Ingest.contentLength(req);
        if (typeof h['x-car-id'] !== 'string' || !F.CAR_RE.test(h['x-car-id'])) return early(400, 'bad_header', 'never', 0, { detail: 'x-car-id' });
        const said = h['x-car-now'];
        if (said !== undefined && !/^\d{1,15}$/.test(said)) return early(400, 'bad_header', 'never', 0, { detail: 'x-car-now' });
        if (cl === null) return early(411, 'length_required', 'never', 0);
        if (cl > BODY_MAX) return void H.apiError(res, 413, 'too_large', 'never', 0, { maxBody: BODY_MAX }, H.closeAfter(req, res));
        if (cl === 0) return early(400, 'bad_header', 'never', 0, { detail: 'content-length' });
        if (Ingest.mediaType(req) !== 'application/json') return early(415, 'bad_content_type', 'never', 0);
        if (h['x-car-id'] !== a.car) return early(403, 'wrong_car', 'later', 1800);
        const lim = ctx.limits.take(a.car);
        if (!lim.ok) return early(429, 'rate_limited', 'backoff', lim.wait);
        try {
            const b = await H.readBody(req, BODY_MAX, null);
            if (b.aborted) return undefined;
            if (b.over) return void H.apiError(res, 413, 'too_large', 'never', 0, { maxBody: BODY_MAX }, H.closeAfter(req, res));
            if (!ctx.api.stays(res, a)) return undefined;
            let j = null;
            try { j = JSON.parse(b.buf.toString('utf8')); } catch (e) { j = null; }
            const c = cleanBody(j);
            if (c.bad) {
                log.warn('car_faults', { car: a.car, result: 'bad', detail: c.bad });
                return H.apiError(res, 422, 'bad_faults', 'never', 0, { detail: c.bad });
            }
            const r = c.r, out = await oneByOne(a.car, () => put(a.car, r, said !== undefined && clock(Number(said)) ? Number(said) : null));
            if (out.wait) {
                log.warn('car_faults', { car: a.car, result: 'often' });
                return H.apiError(res, 429, 'rate_limited', 'backoff', out.wait);
            }
            if (out.no) {
                // never a 5xx: the car's link would take it for a trouble of the whole server and hold its trips back (as lib/dash_web.js)
                log.warn('car_faults', { car: a.car, result: 'later', reason: out.no });
                return H.apiError(res, 404, 'none_yet', 'later', 3600);
            }
            const w = Object.assign(await words(a.car, r, out.stored !== 'new'), await offer(a.car));
            log.info('car_faults', {
                car: a.car, result: out.stored, n: r.list.size, used: Array.from(r.units.values()).filter((u) => u.how === 'ok').length, why: out.loose ? 'clock' : undefined, kind: r.cleared ? 'cleared' : undefined
            });
            return H.sendJson(res, 200, Object.assign({ ok: true, v: 1, stored: out.stored }, w));
        } finally { lim.done(); }
    }

    return { api: { '/api/v1/faults': { POST: post }, '/api/v1/faults/pack': { GET: getPack } }, read, cars, close: () => Promise.all(Array.from(tails.values())) };
}

const packOn = (env) => String((env && env.RECV_FAULT_PACK) || '').trim().toLowerCase() === 'on';

module.exports = { soundFile, packOn, PACKS_MAX, TYPES_MAX, cleanBody, whenOf, cleanMemory, take, isOlder, inMemory, stands, make, SEEN_MAX, GONE_MS, ANSWER_MAX, NEW_MAX, NEW_MS, WORDS_MAX };
