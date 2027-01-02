'use strict';
/**
 * log.js - the receiver's log: one JSON line per event on stdout ({"t","lvl","ev",...}), read with
 * `docker compose logs receiver`.
 *
 * Privacy: callers pass only the fields below, never a whole object from a request. A field whose name is not in
 * FIELDS is dropped, and a string field is cut to 120 characters. So no key, Authorization header, request body,
 * coordinate, pairing code, Cookie header, session id or CSRF token ever reaches the log: the names that could carry
 * one are simply not in the list, and NEVER keeps a module from adding them.
 *
 * Paced: what anybody can make the receiver write without a key (PACED below) is one line a minute for each event, address and kind, and at
 * most PACE.most lines a minute of all of them together, those that say «again, n times» among them (PACE.again at most: the others are for whoever is new). What came meanwhile is counted: the next line has `n`, how many more there were
 * since the last one; those over the bound of all are one line with `n` and no address. So a flood cannot push the other lines out.
 */

const FIELDS = new Set([
    'car', 'trip', 'seq', 'bytes', 'rows', 'result', 'status', 'code', 'retry', 'ms', 'ip', 'kind', 'app', 'n', 'why',
    'detail', 'port', 'host', 'data', 'tz', 'pair', 'proxy', 'tokens', 'maxBytes', 'minFree', 'onFull', 'maxBody',
    'used', 'free', 'pct', 'route', 'msg', 'version', 'node', 'trips', 'segs', 'keys', 'fp', 'name', 'until', 'warnings',
    'rebuilt', 'removed', 'reason', 'mods'
]);
/** Names a module may never allow: they could carry a key, a code, a chat or a position (allow() below). */
const NEVER = new Set(['key', 'token', 'code', 'chat', 'chat_id', 'pass', 'password', 'auth', 'authorization', 'lat', 'lon', 'latitude', 'longitude',
    'pos', 'position', 'coords', 'text', 'body', 'url', 'query', 'header', 'headers', 'secret',
    // the login page (0.34.0): a session id, its cookie or its CSRF token is a key to the page
    'cookie', 'cookies', 'sid', 'session', 'csrf', 'next']);
const FREE = new Set(['msg', 'detail', 'reason']);   // free text: cleaned (below)
/** Event -> the fields that tell one from another. A request's path never: whoever asks chooses it. phone_pair: only the refused ones (they are warnings), blocked: not the login's, which has bounds of its own. */
const PACED = { auth_failed: ['ip', 'kind'], phone_pair: ['ip', 'result'], csrf_refused: ['ip'], blocked: ['ip', 'kind'] };
const PACE = { ms: 60000, most: 30, again: 15 };
const LEVELS = { info: 1, warn: 2, error: 3 };

/**
 * A last guard for the free-text fields (an error's message): a number with 3 or more decimals (a coordinate) becomes '#', a run
 * of 20 or more key-like characters (a key, a hash) becomes '*'.
 */
function clean(s) {
    return s.replace(/-?\d+\.\d{3,}/g, '#').replace(/[A-Za-z0-9_+/=-]{20,}/g, '*');
}

let guarded = false;
/**
 * Whoever reads the log can go away while the program lives. Every line then fails, not in write() but later, as an 'error' of the stream; unheard it is an uncaught exception, which is
 * logged, which fails: one core at 100 % until the program is ended.
 */
function guard() {
    if (guarded) return;
    guarded = true;
    [process.stdout, process.stderr].forEach((s) => { if (s && typeof s.on === 'function') s.on('error', () => { /* nobody reads it */ }); });
}

/** make(sink?) -> { info(ev, fields), warn(ev, fields), error(ev, fields) }. sink(line) defaults to stdout. */
function make(sink) {
    if (typeof sink !== 'function') guard();
    const out = typeof sink === 'function' ? sink : (line) => { try { process.stdout.write(line); } catch (e) { /* stdout gone */ } };
    const seen = new Map();              // the paced lines of the last minute: key -> { at, n, lvl, ev, fields }
    let recent = [], over = 0, overAt = 0, timer = null;     // recent: { at, again } of the paced lines written in the last minute
    /** Is there room for one more paced line now? Then it is counted as written. */
    function room(now, again) {
        recent = recent.filter((x) => now >= x.at && now - x.at < PACE.ms);
        if (recent.length >= PACE.most || (again && recent.filter((x) => x.again).length >= PACE.again)) return false;
        recent.push({ at: now, again });
        return true;
    }
    function more(now, n) { if (!over) overAt = now; over += n; }
    /** Once a minute while there is something to say: how many more there were of each, then those over the bound. */
    function tell() {
        const now = Date.now();
        for (const [k, e] of seen) {
            if (now - e.at < PACE.ms && now >= e.at) continue;
            if (!e.n) { seen.delete(k); continue; }
            if (!room(now, true)) { more(now, e.n); seen.delete(k); continue; }
            put(e.lvl, e.ev, Object.assign({}, e.fields, { n: e.n }));
            e.at = now;
            e.n = 0;
        }
        if (over && !(now - overAt < PACE.ms && now >= overAt)) { put('warn', 'refused_more', { n: over }); over = 0; overAt = now; }
        if (!seen.size && !over) { clearInterval(timer); timer = null; }
    }
    /** -> true: this line is counted, not written. */
    function paced(lvl, ev, fields) {
        if (!Object.prototype.hasOwnProperty.call(PACED, ev) || lvl !== 'warn' || !fields || (ev === 'blocked' && fields.kind === 'login')) return false;
        const now = Date.now(), k = [ev].concat(PACED[ev].map((f) => String(fields[f]).slice(0, 60))).join(' '), was = seen.get(k);
        if (!timer) { timer = setInterval(() => { try { tell(); } catch (e) { /* never throws */ } }, PACE.ms / 4); if (timer.unref) timer.unref(); }
        if (was && now >= was.at && now - was.at < PACE.ms) { was.n++; return true; }
        if (was && was.n) { was.n++; tell(); return true; }
        if (!room(now, false)) { more(now, 1); return true; }
        seen.set(k, { at: now, n: 0, lvl, ev, fields: PACED[ev].reduce((a, f) => Object.assign(a, { [f]: fields[f] }), {}) });
        return false;
    }
    function write(lvl, ev, fields) {
        try { if (!paced(lvl, ev, fields)) put(lvl, ev, fields); } catch (e) { /* never throws */ }
    }
    function put(lvl, ev, fields) {
        try {
            const o = { t: new Date().toISOString(), lvl, ev: String(ev).slice(0, 40) };
            if (fields && typeof fields === 'object') {
                Object.keys(fields).forEach((k) => {
                    if (!FIELDS.has(k)) return;
                    const v = fields[k];
                    if (typeof v === 'number' || typeof v === 'boolean' || v === null) o[k] = v;
                    else if (typeof v === 'string') {
                        const c = v.length > 120 ? v.slice(0, 120) : v;
                        o[k] = FREE.has(k) ? clean(c) : c;
                    }
                });
            }
            out(JSON.stringify(o) + '\n');
        } catch (e) { /* never throws */ }
    }
    return {
        info: (ev, f) => write('info', ev, f),
        warn: (ev, f) => write('warn', ev, f),
        error: (ev, f) => write('error', ev, f),
        LEVELS
    };
}

/**
 * allow(names): a module (lib/cams_web.js, lib/report_web.js, cams/, tg/) adds its own field names to FIELDS once at
 * load. Only plain names ([a-z][a-z0-9_]{0,23}) and never one of NEVER; -> the names refused (a test asserts []).
 */
function allow(names) {
    const refused = [];
    (Array.isArray(names) ? names : []).forEach((n) => {
        if (typeof n === 'string' && /^[a-z][a-z0-9_]{0,23}$/.test(n) && !NEVER.has(n)) FIELDS.add(n);
        else refused.push(String(n));
    });
    return refused;
}

module.exports = { make, FIELDS, allow, NEVER, PACED, PACE };
