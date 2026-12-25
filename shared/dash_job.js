'use strict';
/**
 * dash_job.js - fetches the owner's own dashboards from his own server (0.40.0): a job on the trip recorder's link
 * (rec_upload.js jobs, as the cameras' packs), so there is one host, one key and one connection. What a file is worth and when it is
 * drawn is user_dash.js's; the requests are the server's (server/DASH.md):
 *
 *   GET /api/v1/dash/index?f=1&h=<what the car has>[&e=<its last refusal>]     the list, whole
 *   GET /api/v1/dash?id=u_xxxxxx                                              one file, X-Sha256 its sum
 *
 *   const job = new DashJob({ dash, up, log });  job.start();  job.kick('page' | 'drive' | 'now');  job.view();  job.stop()
 *
 * When: at the app's start, when the page opens, as a drive begins, every 10 min while the link works, and at «Проверить сейчас». One GET
 * a turn (the link's rule), the files one after another. It is a `low` job: the cameras' pack goes first, and while trips wait to be
 * sent it takes one turn in five, not every other.
 *
 * What the answers mean for it (what they mean for the link is the link's own: refused, tls, the backoff):
 *   200              the list; a file whose length or sum is not the list's is thrown away and asked again at the next turn, three times,
 *                    then once a day; one the car refused, or already has, is never fetched again (user_dash.js offer)
 *   404 none_yet     the server can't give the whole list now: everything stays, again in an hour (its Retry-After)
 *   404, 422         an older server, own dashboards switched off there, or a newer format: once a day
 *   no room          user_dash.js 'full': what is there stays, again in an hour
 * Whatever the server says or does not say, a dashboard leaves the car only when a whole list came without it.
 *
 * Log lines: 'dash: ' and the event, counts, codes. Never throws. Plain Node 8 (the car's 8.16.2).
 */
const crypto = require('crypto');

const EVERY_MS = 600000, HOUR = 3600000, DAY = 86400000;
const PAGE_MS = 60000;                // the page opened again this soon after an answer asks nothing
const TRIES = 3;                      // a file cut short or with a wrong sum
const FAILS = 6;                      // no answer this often in a row: an hour's rest
const FILE_MAX = 65536, FILE_DEADLINE_MS = 60000, ITEMS = 12;
const ID = /^u_[a-z0-9]{6}$/, SHA = /^[0-9a-f]{64}$/, NEED = /^[a-z0-9_-]{1,24}$/;

const isInt = (v, lo, hi) => Number.isInteger(v) && v >= lo && v <= hi;
const mono = () => { const t = process.hrtime(); return t[0] * 1000 + t[1] / 1e6; };

/** The list's answer, checked whole: its items, or null (then nothing of it counts). */
function listOf(j) {
    if (!j || typeof j !== 'object' || j.ok !== true || j.format !== 1 || !Array.isArray(j.items) || j.items.length > ITEMS) return null;
    const out = [], ids = {};
    for (const x of j.items) {
        if (!x || typeof x !== 'object' || typeof x.id !== 'string' || !ID.test(x.id) || ids[x.id] || !isInt(x.rev, 1, 999) || typeof x.sha !== 'string' || !SHA.test(x.sha) ||
            !isInt(x.bytes, 1, FILE_MAX) || typeof x.name !== 'string' || (x.need !== undefined && !(Array.isArray(x.need) && x.need.length <= 16 && x.need.every((n) => typeof n === 'string' && NEED.test(n))))) return null;
        ids[x.id] = true;
        out.push({ id: x.id, rev: x.rev, sha: x.sha, bytes: x.bytes, name: x.name.slice(0, 48) });
    }
    return out;
}

class DashJob {
    constructor(o) {
        o = o || {};
        this.dash = o.dash;
        this.up = o.up || null;
        this.log = o.log || null;
        this.want = true;                // ask at the next turn: the app has just started
        this.queue = [];                 // the files to fetch, after a list
        this.at = null;                  // mono ms of the last list's answer
        this.until = 0;                  // mono ms before which only «Проверить сейчас» asks
        this.why = null;                 // null: the last question was answered; else 'net', 'refused', 'old', 'later', 'bad', 'full'
        this.busy = false;
        this.fails = 0;
        this.tries = new Map();          // sum -> how often its bytes were wrong
        this.rest = new Map();           // sum -> mono ms before which it is not fetched again
        this.said = null;
        this.remove = null;
        this.fns = [];
    }

    _say(level, text) { try { if (this.log) (this.log[level] || this.log.info).call(this.log, 'dash: ' + text); } catch (e) { /* a log never stops anything */ } }
    /** An answer other than the last one: a day of the same is one line. */
    _once(text) { if (this.said !== text) { this.said = text; this._say('info', text); } }

    start() {
        if (this.remove || !this.up || typeof this.up.addJob !== 'function') return;
        this.remove = this.up.addJob({ name: 'dash', low: true, dueIn: () => this._dueIn(), run: (get) => this._run(get) });
    }
    stop() { if (this.remove) { this.remove(); this.remove = null; } }

    /** Ask soon: 'start', 'page', 'drive' (not before an hour's or a day's rest is over), 'now' (his own press: at once). */
    kick(what) {
        if (what === 'now') { this.until = 0; this.fails = 0; this.rest.clear(); } else if (what === 'page' && this.at !== null && mono() - this.at < PAGE_MS) return;
        this.want = true;
        if (this.up && typeof this.up.nudge === 'function') this.up.nudge();
        this._changed();
    }

    _dueIn() {
        const v = this.up.view();
        if (!v || !v.host || !v.paired || this.busy) return null;
        const t = mono();
        if (this.until > t) return Math.max(1, Math.round(this.until - t));
        if (this.queue.length || this.want || this.at === null) return 0;
        return Math.max(0, Math.round(this.at + EVERY_MS - t));
    }

    _run(get) {
        this.busy = true;
        this._changed();
        const done = () => { this.busy = false; this._changed(); };
        let p;
        try { p = Promise.resolve(this.queue.length && !this.want ? this._file(get) : this._list(get)); } catch (e) { p = Promise.reject(e); }
        return p.then(done, (e) => { this._say('error', 'the job: ' + (e && e.stack || e)); this.queue = []; this._rest('bad', HOUR); done(); });
    }
    _rest(why, ms) { this.why = why; if (ms) this.until = mono() + ms; }

    async _list(get) {
        this.want = false;
        this.queue = [];
        const r = this.dash.report();
        const a = await get('/api/v1/dash/index?f=1&h=' + r.h + (r.e ? '&e=' + r.e : ''));
        if (!a || a.err || a.status !== 200) { this.want = true; return this._answer(a, 'the list'); }
        const list = listOf(a.json);
        if (!list) { this._once('the list is not one'); return this._rest('bad', HOUR); }
        this.at = mono(); this.why = null; this.fails = 0; this.until = 0;
        if (r.e) this.dash.told(r.e);
        const t = mono();
        this.queue = this.dash.offer(list).filter((x) => !(this.rest.get(x.sha) > t));
        this._once('the list: ' + list.length + ', to fetch ' + this.queue.length);
    }

    async _file(get) {
        const x = this.queue[0];
        const a = await get('/api/v1/dash?id=' + x.id, { max: FILE_MAX, deadlineMs: FILE_DEADLINE_MS });
        const long = !!(a && a.err && a.err.code === 'EMSGSIZE');
        if (!long && (!a || a.err || a.status !== 200)) {
            // gone since the list (404), or a refusal of this file alone: the others go on, the list says more at the next turn
            if (a && !a.err && a.status >= 400 && a.status < 500 && a.status !== 401 && a.status !== 403 && a.status !== 429) { this.queue.shift(); this._once('a file: ' + a.status); return; }
            return this._answer(a, 'a file');
        }
        this.queue.shift();
        const b = !long && Buffer.isBuffer(a.body) ? a.body : null;
        const sum = b ? crypto.createHash('sha256').update(b).digest('hex') : '';
        if (!b || b.length !== x.bytes || sum !== x.sha || (typeof a.sha === 'string' && a.sha !== x.sha)) {
            const n = (this.tries.get(x.sha) || 0) + 1;
            this.tries.set(x.sha, n);
            this._say('warn', 'a file came wrong (' + (b ? b.length : 0) + ' of ' + x.bytes + ' bytes), time ' + n);
            if (n >= TRIES) this.rest.set(x.sha, mono() + DAY); else this.want = true;       // the list first: it may be another version by now
            return;
        }
        this.tries.delete(x.sha);
        const code = await this.dash.take(x, b);
        if (code === 'full') { this.why = 'full'; this.rest.set(x.sha, mono() + HOUR); }
        // he sees on the site what became of it as soon as the last file is in
        if (!this.queue.length) this.want = true;
    }

    /** Anything but a list or a file. */
    _answer(a, what) {
        const s = a ? a.status : 0, code = a && a.json && typeof a.json.error === 'string' && /^[a-z_]{1,32}$/.test(a.json.error) ? a.json.error : a && a.err ? String(a.err.code || 'error').slice(0, 32) : '';
        this._once(what + ': ' + s + (code ? ' ' + code : ''));
        if (a && !a.err && s === 404 && code === 'none_yet') return this._rest('later', Math.min(DAY, Math.max(HOUR, Number(a.retryAfter) || 0)));
        if (a && !a.err && (s === 404 || s === 422)) return this._rest('old', DAY);
        if (a && !a.err && s >= 400 && s < 500 && s !== 401 && s !== 403 && s !== 429) return this._rest('bad', HOUR);
        // the link's own trouble: it waits by itself, and so does the question; not for ever at its pace
        this.why = s === 401 || s === 403 ? 'refused' : 'net';
        if (++this.fails >= FAILS) { this.fails = 0; this._rest(this.why, HOUR); }
    }

    /** { ready (a paired server), host, busy, why, at (Date.now() of the last answer, also of the run before) } for the page. */
    view() {
        let v = null;
        try { v = this.up ? this.up.view() : null; } catch (e) { v = null; }
        return { ready: !!(v && v.host && v.paired), host: !!(v && v.host), busy: this.busy, why: this.why, at: this.dash.checked };
    }
    onChange(fn) { this.fns.push(fn); return () => { const i = this.fns.indexOf(fn); if (i >= 0) this.fns.splice(i, 1); }; }
    _changed() { this.fns.forEach((fn) => { try { fn(); } catch (e) { /* the page's own */ } }); }
}

DashJob.EVERY_MS = EVERY_MS;
DashJob.listOf = listOf;
module.exports = DashJob;
