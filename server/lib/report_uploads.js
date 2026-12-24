'use strict';
/**
 * report_uploads.js - a paper sent from the phone app (server/APP.md «Sending a paper», server/PAPERS.md), between the app's two requests
 * (app_web.js) and the bridge that has Claude read it (tg/papers.js). The files are report_store.js's:
 *
 *   tg/in/up/<id>-<i>.<jpg|pdf>     a page as the phone sent it; the same (id, i) again replaces it
 *   tg/in/up/<id>.json              the manifest, written last by «send»: with it on the disk the paper is handed over, and the bridge
 *                                   makes a job with `up: <id>` of it. It only reads here: the receiver removes both
 *   papers/uploads.json             the ids whose hand-over was removed, for 60 days: a «send» that comes again is answered «known»
 *
 *   const Ups = require('./report_uploads');
 *   const ups = Ups.make({ cfg, log, rs, store, text, ready, serial, jobs, settled });      jobs, settled: report_papers.js's
 *   await ups.known(id)                         a manifest, the list or a job of the bridge has this id: never a refusal, never a second job
 *   await ups.state()                           null: a «send» of a new paper would be taken now; else the refusal { status, error, retry,
 *                                               after, full? } (full: nothing at all is left of the month)
 *   await ups.page(id, i, ext, bytes, read)     one page: read(file) puts the body into the file (http.js saveBody). -> { status: 201 } |
 *                                               { status: 200, known } | a refusal; unread: the body was not read; cut: nobody to answer
 *   await ups.send(id, pages, note)             the manifest. -> { status: 201 } | { status: 200, known } | a refusal (no_pages: missing)
 *   await ups.handed(jobs)                      at every look at the bridge's jobs: the hand-overs it has copies of go
 *   await ups.old()                             at every sweep: what a crash or a phone left behind, what the bridge never took
 *   await ups.rows(ids)                         the app's rows of what is handed over and no paper yet; ids: the papers of the same answer
 *
 * Nothing twice, nothing lost: a manifest is removed only after its id is in uploads.json on the disk (drop), and only when the bridge's
 * job has its own copies of the pages (named) or is over; the bridge keeps a job while its manifest stands. So a manifest without a job
 * means «never taken» (but for a bridge that lost its list: tg/papers.js, PAPERS.md «A broken list»), and a crash anywhere leaves files that
 * the next look or sweep removes. Both lists are in memory, read at the first use; every change of a file runs in report_web.js's queue
 * (serial), a body is read outside it.
 *
 * The bounds against a phone's key in the wrong hands (APP.md): 30 «send» in any 24 hours for all phones together, counted from the
 * manifests and uploads.json (so a restart or a broken list of the bridge resets nothing); 20 papers not read yet; tg/in/up at most 256 MiB
 * and 400 files; nothing new while the disk has less than RECV_MIN_FREE + 512 MiB, while the bridge is not reading, or once the month's
 * Claude money is at 80 % (paper.js APP_SHARE). cfg.upDayMax, upWaitMax, upRoomBytes, upRoomFiles, upSpare, upKnownMax: the tests' own numbers.
 *
 * Logged: report_papers { kind: 'upload', result: 'handed' | 'old' | 'error', reason }. Never an id, a note or a file's name.
 */
const fsp = require('fs').promises;
const Paper = require('./paper');
const { PULSE_STALE_MS } = require('./report_pages');

const MiB = 1024 * 1024, DAY = 86400000;
/** What one paper may be (the app is told them: `send.max`). */
const MAX = Object.freeze({ pages: 10, jpeg: 4 * MiB, pdf: 15 * MiB, note: 500 });
const LIMITS = Object.freeze({ upDayMax: 30, upWaitMax: 20, upRoomBytes: 256 * MiB, upRoomFiles: 400, upSpare: 512 * MiB, upKnownMax: 2000 });
const ORPHAN_MS = DAY;              // pages that no «send» followed
const NEVER_MS = 14 * DAY;          // a manifest the bridge never made a job of
const FAILED_MS = 7 * DAY;          // a row of a paper that could not be read
const KNOWN_MS = 60 * DAY;
const ROWS_MAX = 40;
/** A refusal: its status, the retry hint and the seconds of Retry-After (http.js apiError). */
const NO = Object.freeze({
    not_ready: [503, 'backoff', 300], reading_off: [409, 'later', 600], month_limit: [409, 'later', 3600], day_limit: [429, 'backoff', 3600],
    too_many_waiting: [429, 'backoff', 3600], storage_full: [507, 'later', 3600], too_large: [413, 'never', 0], bad_page: [422, 'never', 0],
    bad_upload: [400, 'never', 0], no_pages: [409, 'never', 0], internal: [500, 'backoff', 30]
});
/** What a page begins with: the bridge is the judge of the rest (tg/papers.js looksLike). */
const MAGIC = {
    jpg: (b) => b.length >= 3 && b[0] === 0xff && b[1] === 0xd8 && b[2] === 0xff,
    pdf: (b) => b.toString('latin1', 0, 5) === '%PDF-'
};
const isNum = (v) => typeof v === 'number' && isFinite(v);
const no = (error, more) => Object.assign({ status: NO[error][0], error, retry: NO[error][1], after: NO[error][2] }, more);
const wordOf = (table, k) => (typeof k === 'string' && Object.prototype.hasOwnProperty.call(table, k) ? table[k] : null);
const codeOf = (e) => (e && e.code) || 'error';

function make(o) {
    const { cfg, log, rs, store, text } = o;
    const L = {};
    Object.keys(LIMITS).forEach((k) => { L[k] = isNum(cfg[k]) ? cfg[k] : LIMITS[k]; });
    let open = new Map();               // id -> { at, n }: the manifests on the disk (at: its «send», n: its pages)
    let done = new Map();               // id -> at: uploads.json
    let loaded = false, loading = null, warnAt = -Infinity;

    /** What a manifest says of its paper; one that cannot be read counts by its file's time (the bridge makes a failed job of it). */
    async function entry(m, pages) {
        const v = (await rs.upRead(m.id)).value, good = !!v && typeof v === 'object' && isNum(v.at) && v.at > 0 && Array.isArray(v.pages);
        return good ? { at: v.at, n: Math.min(v.pages.length, MAX.pages) } : { at: Math.round(m.mtime), n: Math.min(pages.filter((p) => p.id === m.id).length, MAX.pages) };
    }

    /** Both lists as the disk has them. -> false while the folders or uploads.json cannot be used (said at most once a minute). */
    function load() {
        if (loaded) return Promise.resolve(true);
        if (!o.ready()) return Promise.resolve(false);
        if (!loading) {
            loading = (async () => {
                try {
                    const ups = await rs.readUps(), files = await rs.upList(), op = new Map();
                    for (const m of files.sends) op.set(m.id, await entry(m, files.pages));
                    done = new Map(ups.map((x) => [x.id, x.at]));
                    open = op;
                    loaded = true;
                } catch (e) {
                    if (cfg.now() - warnAt >= 60000) { warnAt = cfg.now(); log.warn('report_papers', { kind: 'upload', result: 'error', reason: codeOf(e) }); }
                }
                loading = null;
                return loaded;
            })();
        }
        return loading;
    }

    /** The bridge's jobs of app papers by their id; ok false: its list cannot be read now, and says nothing. */
    async function byUp() {
        const map = new Map();
        let r = null;
        try { r = await o.jobs(); } catch (e) { r = { list: [], ok: false }; }
        r.list.forEach((j) => { if (j.up && !map.has(j.up)) map.set(j.up, j); });
        return { map, ok: r.ok };
    }

    async function known(id) {
        await load();
        return open.has(id) || done.has(id) || (await byUp()).map.has(id);
    }

    /** Why an upload would not be read now (APP.md «Reading»): null, or { word, full }. */
    async function reading() {
        const st = await rs.readTgStatus(), p = st && st.papers && typeof st.papers === 'object' ? st.papers : null;
        if (!st || st.on !== true || !(cfg.now() - st.at <= PULSE_STALE_MS) || !p || p.on !== true) return { word: 'reading_off', full: false };
        const at = (share) => isNum(p.month_usd) && isNum(p.limit_usd) && p.month_usd >= share * p.limit_usd;
        return at(Paper.APP_SHARE) ? { word: 'month_limit', full: at(1) } : null;
    }

    /** Seconds until one more «send» is taken, 0: now. Each counts by its own time, whatever became of the paper. */
    function dayWait() {
        const now = cfg.now(), ats = Array.from(open.values(), (x) => x.at).concat(Array.from(done.values())).filter((t) => now - t < DAY).sort((a, b) => b - a);
        return ats.length < L.upDayMax ? 0 : Math.max(1, Math.ceil((ats[L.upDayMax - 1] + DAY - now) / 1000));
    }

    /** The papers handed over and not read yet: the manifests, and the bridge's new jobs whose manifest is gone. */
    async function unread() {
        const { map } = await byUp();
        let n = open.size;
        map.forEach((j, id) => { if (j.state === 'new' && !open.has(id)) n++; });
        return n;
    }

    async function low(fresh) {
        const free = await store.freeBytes(fresh);
        return free !== null && free < cfg.minFree + L.upSpare;
    }

    /** What refuses a page and a «send» alike: the files cannot be used, nothing is being read. */
    async function shut() {
        if (!o.ready() || !(await load())) return no('not_ready');
        const r = await reading();
        return r ? no(r.word, { full: r.full }) : null;
    }
    /** What refuses one more paper: the day's count, those still waiting. */
    async function enough() {
        const wait = dayWait();
        return wait ? no('day_limit', { after: wait }) : (await unread()) >= L.upWaitMax ? no('too_many_waiting') : null;
    }
    /** The app asks before it begins: all of it, the disk as it was looked at last. */
    async function state() {
        return (await shut()) || (await enough()) || ((await low(false)) ? no('storage_full') : null);
    }

    /** tg/in/up with this page, in the place of the one it replaces, would be over its room. */
    function crowded(files, id, i, bytes) {
        const rest = files.pages.filter((p) => !(p.id === id && p.i === i)).concat(files.sends);
        return rest.reduce((a, f) => a + f.size, bytes) > L.upRoomBytes || rest.length + 1 > L.upRoomFiles;
    }

    const forget = (file) => fsp.unlink(file).catch(() => {});

    async function page(id, i, ext, bytes, read) {
        if (await known(id)) return { status: 200, known: true, unread: true };
        let why = await shut(), tmp = null;
        if (!why) {
            try {
                if (crowded(await rs.upList(), id, i, bytes)) why = no('too_many_waiting');
                else if (await low(true)) why = no('storage_full');
                else tmp = await rs.upTmp();
            } catch (e) { why = no('not_ready', { reason: codeOf(e) }); }
        }
        if (why) return Object.assign(why, { unread: true });
        const got = await read(tmp);
        if (got.aborted) return { cut: true };
        if (got.over) return no('too_large', { unread: true });
        if (got.io) return no('internal', { reason: got.io, unread: true });
        if (!MAGIC[ext](got.head)) { await forget(tmp); return no('bad_page'); }
        return o.serial(async () => {
            try {
                // (a «send» of this id may have come meanwhile, and another page of the two in flight)
                if (await known(id)) { await forget(tmp); return { status: 200, known: true }; }
                if (crowded(await rs.upList(), id, i, got.bytes)) { await forget(tmp); return no('too_many_waiting'); }
                await rs.upPlace(tmp, id, i, ext);
                return { status: 201 };
            } catch (e) { await forget(tmp); return no('internal', { reason: codeOf(e) }); }
        });
    }

    function send(id, n, note) {
        return o.serial(async () => {
            try {
                if (await known(id)) return { status: 200, known: true };
                const why = (await shut()) || (await enough());
                if (why) return why;
                const files = await rs.upList().catch(() => null), pages = [], missing = [];
                if (!files) return no('not_ready');
                for (let i = 1; i <= n; i++) {
                    // (two types of one page: a crash between the new one and the old one's removal; the new one counts)
                    const p = files.pages.filter((x) => x.id === id && x.i === i && x.size > 0).sort((a, b) => b.mtime - a.mtime)[0];
                    if (p) pages.push({ ext: p.ext, size: p.size }); else missing.push(i);
                }
                if (missing.length) return no('no_pages', { missing });
                if (n > 1 && pages.some((p) => p.ext === 'pdf')) return no('bad_upload');
                const at = cfg.now();
                await rs.upSend(id, { v: 1, id, at, note, pages });
                open.set(id, { at, n });
                return { status: 201 };
            } catch (e) { return no('internal', { reason: codeOf(e) }); }
        });
    }

    /** The list as it goes to the disk: the newest upKnownMax. must: ids that stay whatever their age (their hand-over is about to be removed). */
    const listOf = (map, must) => {
        const all = Array.from(map, ([id, at]) => ({ id, at })).sort((a, b) => a.at - b.at);
        let over = all.length - L.upKnownMax;
        return over > 0 ? all.filter((x) => (must && must.indexOf(x.id) >= 0) || over-- <= 0) : all;
    };

    /** The ids into uploads.json, and only then their hand-overs off the disk. Rejects when one does not go: the next look or sweep tries again. */
    async function drop(ids, result) {
        if (ids.some((id) => !done.has(id))) {
            const next = new Map(done);
            ids.forEach((id) => { if (!next.has(id)) next.set(id, (open.get(id) || { at: cfg.now() }).at); });
            // (an id enters with the time of its «send», which may be older than all the list holds: the cut must not be the one being added)
            const keep = listOf(next, ids);
            await rs.saveUps(keep);
            done = new Map(keep.map((x) => [x.id, x.at]));
        }
        // only what the list on the disk really holds goes
        for (const id of ids) if (done.has(id)) { await rs.upDrop(id); open.delete(id); }
        log.info('report_papers', { kind: 'upload', result });
    }

    async function handed(jobs) {
        if (!(await load())) return;
        const ids = [];
        // named: the bridge has its own copies of the pages; not new: it is over. A new job without them still needs ours
        jobs.forEach((j) => { if (j.up && open.has(j.up) && (j.named || j.state !== 'new') && ids.indexOf(j.up) < 0) ids.push(j.up); });
        if (ids.length) await drop(ids, 'handed');
    }

    async function old() {
        if (!(await load())) return;
        const now = cfg.now();
        let r = null;
        try { r = await o.jobs(); } catch (e) { r = { list: [], ok: false }; }
        if (r.ok) await handed(r.list);
        const files = await rs.upList(), here = new Set(files.sends.map((m) => m.id));
        // the memory follows the disk (a folder put back from a copy)
        for (const m of files.sends) if (!open.has(m.id) && !done.has(m.id)) open.set(m.id, await entry(m, files.pages));
        Array.from(open.keys()).forEach((id) => { if (!here.has(id)) open.delete(id); });
        // files of a hand-over that is in the list: a crash came between the list and their removal
        const left = files.sends.concat(files.pages).map((f) => f.id).filter((id, i, a) => done.has(id) && a.indexOf(id) === i);
        for (const id of left) { await rs.upDrop(id); open.delete(id); }
        // pages that no «send» followed
        for (const p of files.pages) if (!here.has(p.id) && !done.has(p.id) && now - p.mtime > ORPHAN_MS) await rs.upRemove(p.name);
        // a manifest the bridge never made a job of
        if (r.ok) {
            const taken = new Set(r.list.map((j) => j.up).filter(Boolean)), never = Array.from(open.keys()).filter((id) => !taken.has(id) && now - open.get(id).at > NEVER_MS);
            if (never.length) await drop(never, 'old');
        }
        const keep = listOf(done).filter((x) => now - x.at <= KNOWN_MS);
        if (keep.length !== done.size) {
            await rs.saveUps(keep);
            done = new Map(keep.map((x) => [x.id, x.at]));
        }
    }

    async function rows(ids) {
        if (!(await load())) return [];
        const { map } = await byUp(), out = new Map(), now = cfg.now(), filed = new Set((ids || []).map((x) => String(x).split('-')[0]));
        const row = (id, kind, words, at, pages) => out.set(id, { id, state: kind, text: words, sentText: text.day(at) + ' ' + text.hm(at), pages, at });
        open.forEach((v, id) => row(id, 'waiting', null, v.at, v.n));
        let month = null;
        for (const [id, j] of map) {
            const mine = open.get(id), at = mine ? mine.at : j.at, n = mine ? mine.n : j.count;
            out.delete(id);
            if (j.state === 'new') {
                // (the job has no reason of its own, and the month is past the app's share: that is what it waits for)
                if (j.why === null && month === null) month = (await reading()) || {};
                row(id, 'waiting', j.why === null ? (month.word === 'month_limit' ? Paper.WAIT_RU.limit : null) : wordOf(Paper.WAIT_RU, j.why), at, n);
            } else if (j.state === 'read') {
                // (the paper itself is in the same answer, or nothing will come of it: no row)
                if (!filed.has(String(j.n)) && !(await o.settled(j).catch(() => false))) row(id, 'waiting', null, at, n);
            } else if (j.why !== 'del' && now - j.done <= FAILED_MS) row(id, 'failed', wordOf(Paper.WHY_RU, j.why) || Paper.WHY_RU.answer, at, n);
        }
        return Array.from(out.values()).sort((a, b) => b.at - a.at || (a.id < b.id ? -1 : 1)).slice(0, ROWS_MAX)
            .map((x) => ({ id: x.id, state: x.state, text: x.text, sentText: x.sentText, pages: x.pages }));
    }

    return { known, state, page, send, handed, old, rows };
}

module.exports = { make, MAX, LIMITS };
