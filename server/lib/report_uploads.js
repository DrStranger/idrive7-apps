'use strict';
/**
 * report_uploads.js - a paper sent from the phone app (server/APP.md «Sending a paper», server/PAPERS.md), between the app's two requests
 * (app_web.js) and the bridge that has Claude read it (tg/papers.js). The files are report_store.js's:
 *
 *   tg/in/up/<id>-<i>.<jpg|pdf>     a page as the phone sent it; the same (id, i) again replaces it
 *   tg/in/up/<id>.json              the manifest, written last by «send»: with it on the disk the paper is handed over, and the bridge
 *                                   makes a job with `up: <id>` of it. It only reads here: the receiver removes both
 *   papers/up_by.json               the phone of each id that is here or counts for the day (below)
 *   papers/unread/                  the pages of a paper that could not be read
 *   papers/uploads.json             the ids whose hand-over was removed, for 60 days: a «send» that comes again is answered «known»
 *
 *   const Ups = require('./report_uploads');
 *   const ups = Ups.make({ cfg, log, rs, store, text, ready, serial, jobs, settled, paperAt, tell, recent, terms });      from jobs on: report_papers.js's; terms: report_terms.js's
 *   await ups.known(id)                         a manifest, the list or a job of the bridge has this id: never a refusal, never a second job
 *   await ups.state()                           null: a «send» of a new paper would be taken now; else the refusal { status, error, retry,
 *                                               after, full? } (full: nothing at all is left of the month)
 *   await ups.page(id, i, ext, bytes, read)     one page: read(file) puts the body into the file (http.js saveBody). -> { status: 201 } |
 *                                               { status: 200, known } | a refusal; unread: the body was not read; cut: nobody to answer
 *   await ups.send(id, pages, note, of)         the manifest. -> { status: 201 } | { status: 200, known } | a refusal (no_pages: missing); of: the
 *                                               paper these pages are to be added to, null: a new one
 *   await ups.say(id, note, of)                 his words about a paper, by the same way: a manifest without pages, under the same bounds
 *   await ups.said(say)                         something said (VOICE.md; say: me.js sayOf): a manifest without pages and without a paper. As «send»
 *   await ups.sayState()                        as state(), for something said
 *   await ups.forgot(was, me)                   what is remembered of him got less (me: the state as it is to be): the words that wait hold a copy of his lines, and
 *                                               the forgotten ones go out of it, and out of a broken me.json. Before me.json is written: a failure rejects, and nothing is said to be forgotten
 *   ups.roots()                                 the papers (their n) with such a manifest that the bridge has not taken yet
 *   await ups.busy()                            Map(n -> words): the papers that are read again now, by these or by a reply in Telegram
 *   await ups.forget({ n, k })                  that paper is deleted (k null: the last one of its photo): the words and pages that wait for it go
 *   await ups.dropUp(id)                        the owner deletes a paper that waits here, by its own id -> there was one
 *   await ups.handed(jobs)                      at every look at the bridge's jobs: the hand-overs of papers that are filed go, and of those that could not be read, once
 *                                               their pages lie in papers/unread; of something said, once it is over and
 *                                               what may be learnt of it is in papers/me.json and its service intervals are marks of the car (a crash in
 *                                               between: both know the id, nothing is learnt or written twice)
 *   await ups.old()                             at every sweep: what a crash or a phone left behind, what the bridge never took
 *   await ups.rows(papers)                      the app's rows of what is handed over and no paper yet, and of the corrections that failed (of);
 *                                               papers: those of the same answer: [{ id, at: when he changed or confirmed it last, last: the job it comes from }]
 *
 * Nothing twice, nothing lost: after the 201 the phone has no copy, so ours stays until the paper is filed or he deletes it. A manifest is removed only after its id
 * is in uploads.json on the disk (drop), and only when what the bridge read stands in the records, or when it failed and the pages were put into papers/unread
 * (report_store.js upAside), where they stay until he deletes them. The bridge keeps a job while its manifest stands. So a manifest without a job
 * means «never taken» (but for a bridge that lost its list: tg/papers.js, PAPERS.md «A broken list»), and a crash anywhere leaves files that
 * the next look or sweep removes. Both lists are in memory, read at the first use; every change of a file runs in report_web.js's queue
 * (serial), a body is read outside it.
 *
 * What was said has words that belong to nobody else: they are in the manifest alone (tg/in/up/<id>.json), from the request to the end of the job. No other
 * file, no log and no error has them; what the bridge gives back is made of checked values (say.js).
 *
 * The bounds against a phone's key in the wrong hands (APP.md): 30 «send» and, counted apart, 60 things said in any 24 hours for all phones together, counted from the
 * manifests and uploads.json (so a restart or a broken list of the bridge resets nothing); 20 papers not read yet; tg/in/up at most 256 MiB
 * and 400 files; nothing new while the disk has less than RECV_MIN_FREE + 512 MiB, while the bridge is not reading, or once the month's
 * Claude money is used up. cfg.upDayMax, saidDayMax, upWaitMax, upRoomBytes, upRoomFiles, upSpare, upKnownMax: the tests' own numbers.
 *
 * Whose they are (0.50.0): papers/up_by.json has the phone of each id. phones(list) tells who is in: the pages of a phone that was taken off the list and that
 * no «send» followed go at once, and what it sent counts for nobody's day any more. With several phones each other one keeps a small part of every bound for
 * itself (PART), so that one of them cannot shut the owner's out; a phone alone has all of it.
 *
 * Logged: report_papers { kind: 'upload', result: 'handed' | 'old' | 'error', reason }. Never an id, a note or a file's name.
 */
const fsp = require('fs').promises;
const Me = require('./me');
const Paper = require('./paper');
const { PULSE_STALE_MS } = require('./report_pages');

const MiB = 1024 * 1024, DAY = 86400000;
/** What one paper may be (the app is told them: `send.max`). */
const MAX = Object.freeze({ pages: 10, jpeg: 4 * MiB, pdf: 15 * MiB, note: 500 });
const LIMITS = Object.freeze({ upDayMax: 30, saidDayMax: 60, upWaitMax: 20, upRoomBytes: 256 * MiB, upRoomFiles: 400, upSpare: 512 * MiB, upKnownMax: 2000 });
/** What stays free for every other phone while it has not used it, at most an equal part of the whole. */
const PART = Object.freeze({ day: 3, said: 6, wait: 2, bytes: 16 * MiB, files: 20 });
const ORPHAN_MS = DAY;              // pages that no «send» followed: the phone has them yet, and sends them again when they are missing. They go after a day, but only when they take half of the room
const FAILED_MS = 7 * DAY;          // a row of a paper that could not be read
const KNOWN_MS = 60 * DAY;
const ROWS_MAX = 40;
const AGAIN = 'Перечитываю';
/** What he said was understood and answered, only it is no record: the app does not call that a failure (say.js VERDICTS). */
const ANSWERED = ['interval', 'memory', 'question', 'other', 'harm'];
const UNSET = 'Срок записать не вышло. Поставьте его в «Состоянии»';         // understood, and then there was no such car any more
const UNSAID = 'Так и не вышло записать. Скажите ещё раз';           // something said that failed without words of the bridge's
/** A refusal: its status, the retry hint and the seconds of Retry-After (http.js apiError). */
const NO = Object.freeze({
    not_ready: [503, 'backoff', 300], reading_off: [409, 'later', 600], month_limit: [409, 'later', 3600], day_limit: [429, 'backoff', 3600],
    too_many_waiting: [429, 'backoff', 3600], storage_full: [507, 'later', 3600], too_large: [413, 'never', 0], bad_page: [422, 'never', 0], busy: [429, 'backoff', 5],
    bad_upload: [400, 'never', 0], bad_say: [422, 'never', 0], no_paper: [404, 'never', 0], changed: [409, 'never', 0], bad_value: [422, 'never', 0], paper_full: [409, 'never', 0], no_pages: [409, 'never', 0], internal: [500, 'backoff', 30]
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
    let open = new Map();               // id -> { at, n, of, k, say }: the manifests on the disk (at: its «send», n: its pages, of: the paper it is for, k: which of that photo's, aloud: about a record that was said, say: something said, told: when he said it)
    let done = new Map();               // id -> { at, say, bad }: uploads.json
    let by = new Map(), byKept = true;  // id -> the phone that sent it: up_by.json; byKept false: it is there and could not be read, so it is not written over
    let inn = null;                     // the ids of the phones on the list; null: not known, then nobody is taken for gone
    let loaded = false, loading = null, warnAt = -Infinity;

    const mapOf = (list) => new Map(list.map((x) => [x.id, { at: x.at, say: x.say === true, bad: x.bad === true, set: x.set === true }]));

    /** What a manifest says of its paper; one that cannot be read counts by its file's time (the bridge makes a failed job of it). */
    async function entry(m, pages) {
        const v = (await rs.upRead(m.id)).value, good = !!v && typeof v === 'object' && isNum(v.at) && v.at > 0 && Array.isArray(v.pages);
        return good ? { at: v.at, n: Math.min(v.pages.length, MAX.pages), of: Number.isSafeInteger(v.of) ? v.of : null, k: v.k, aloud: v.said === true, say: !!v.say, told: v.say && isNum(v.say.at) ? v.say.at : null } : { at: Math.round(m.mtime), n: Math.min(pages.filter((p) => p.id === m.id).length, MAX.pages), of: null };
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
                    let whose = [];
                    try { whose = await rs.readUpBy(); } catch (e) { byKept = false; log.warn('report_papers', { kind: 'upload', result: 'error', reason: 'up_by ' + codeOf(e) }); }
                    whose.forEach(([id, p]) => { if (!by.has(id)) by.set(id, p); });
                    done = mapOf(ups);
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

    /** Why an upload would not be read now (APP.md «Reading»): null, or the word. say: something said, which a bridge from before 0.43.0 does not know. */
    async function reading(say) {
        const st = await rs.readTgStatus(), p = st && st.papers && typeof st.papers === 'object' ? st.papers : null;
        if (!st || st.on !== true || !(cfg.now() - st.at <= PULSE_STALE_MS) || !p || p.on !== true || (say && p.say !== true)) return 'reading_off';
        if (p.why === 'key') return 'reading_off';                      // (Claude refuses the key: nobody knows for how long. The phone keeps the paper)
        return isNum(p.month_usd) && isNum(p.limit_usd) && p.month_usd >= p.limit_usd ? 'month_limit' : null;
    }

    const gone = (id) => inn !== null && by.has(id) && !inn.has(by.get(id));
    /** What a bound of `max` must leave to the other phones: each its part, less what it has used of it (used: phone -> n). */
    function others(max, part, phone, used) {
        if (!phone || !inn || inn.size < 2) return 0;
        const each = Math.min(part, Math.floor(max / inn.size));
        let sum = 0;
        inn.forEach((p) => { if (p !== phone) sum += Math.max(0, each - (used.get(p) || 0)); });
        return sum;
    }
    const count = (map, id, n) => { const p = by.get(id); if (p) map.set(p, (map.get(p) || 0) + n); };
    /** This id is this phone's. Written once for a paper, not for every page; a write that fails costs only the count after a restart. */
    async function whose(id, phone) {
        if (!phone || by.get(id) === phone) return;
        by.set(id, phone);
        await saveBy();
    }
    async function saveBy() {
        if (byKept) await rs.saveUpBy(Array.from(by)).catch((e) => log.warn('report_papers', { kind: 'upload', result: 'error', reason: 'up_by ' + codeOf(e) }));
    }

    /** The phones that are in (app_web.js, at every change of its list); null: it cannot be read. What the others left without a «send» goes now, or at a later sweep. */
    function phones(ids) {
        inn = ids && new Set(ids);
        return o.serial(async () => { try { if (await load()) await leave((await rs.upList())); } catch (e) { /* the sweep comes to it again */ } });
    }
    async function leave(files) {
        const sent = new Set(files.sends.map((m) => m.id));
        for (const p of files.pages) if (gone(p.id) && !sent.has(p.id)) await rs.upRemove(p.name);
    }

    /** Seconds until one more «send» is taken, 0: now. Each counts by its own time, whatever became of the paper; what was said counts apart: a talkative day keeps no paper out. */
    function dayWait(say, phone) {
        const now = cfg.now(), all = say ? L.saidDayMax : L.upDayMax, used = new Map();
        const list = Array.from(open).concat(Array.from(done).filter((x) => !open.has(x[0]))).filter(([id, x]) => !!x.say === !!say && now - x.at < DAY && !gone(id));
        list.forEach(([id]) => count(used, id, 1));
        const ats = list.map((x) => x[1].at).sort((a, b) => b - a), max = all - others(all, say ? PART.said : PART.day, phone, used);
        return ats.length < max ? 0 : Math.max(1, Math.ceil((ats[max - 1] + DAY - now) / 1000));
    }

    /** Are too many papers handed over and not read yet: the manifests, and the bridge's new jobs whose manifest is gone. */
    async function full(phone) {
        const { map } = await byUp(), used = new Map(), ids = Array.from(open.keys());
        map.forEach((j, id) => { if (j.state === 'new' && !open.has(id)) ids.push(id); });
        const own = ids.filter((id) => !gone(id));
        own.forEach((id) => count(used, id, 1));
        return own.length >= L.upWaitMax - others(L.upWaitMax, PART.wait, phone, used);
    }

    async function low(fresh) {
        const free = await store.freeBytes(fresh);
        return free !== null && free < cfg.minFree + L.upSpare;
    }

    /** What refuses a page and a «send» alike: the files cannot be used, nothing is being read. */
    async function shut(say) {
        if (!o.ready() || !(await load())) return no('not_ready');
        const r = await reading(say);
        return r ? no(r) : null;
    }
    /** What refuses one more paper: the day's count, those still waiting. */
    async function enough(say, phone) {
        const wait = dayWait(say, phone);
        return wait ? no('day_limit', { after: wait }) : (await full(phone)) ? no('too_many_waiting') : null;
    }
    /** The app asks before it begins: all of it, the disk as it was looked at last. */
    async function state(say, phone) {
        return (await shut(say)) || (await enough(say, phone)) || ((await low(false)) ? no('storage_full') : null);
    }

    /** tg/in/up with this page, in the place of the one it replaces, would be over its room. */
    function crowded(files, id, i, bytes, phone) {
        const room = new Map(), n = new Map(), rest = files.pages.filter((p) => !(p.id === id && p.i === i)).concat(files.sends);
        rest.forEach((f) => { count(room, f.id, f.size); count(n, f.id, 1); });
        return rest.reduce((a, f) => a + f.size, bytes) > L.upRoomBytes - others(L.upRoomBytes, PART.bytes, phone, room) || rest.length + 1 > L.upRoomFiles - others(L.upRoomFiles, PART.files, phone, n);
    }

    const forget = (file) => fsp.unlink(file).catch(() => {});

    /** still(): the phone is on the list yet; phone: its id. */
    async function page(id, i, ext, bytes, read, still, phone) {
        if (await known(id)) return { status: 200, known: true, unread: true };
        let why = await shut(), tmp = null;
        if (!why) {
            try {
                if (crowded(await rs.upList(), id, i, bytes, phone)) why = no('too_many_waiting');
                else if (await low(true)) why = no('storage_full');
                else tmp = await rs.upTmp();
            } catch (e) { why = no('not_ready', { reason: codeOf(e) }); }
        }
        if (why) return Object.assign(why, { unread: true });
        const got = await read(tmp);
        if (got.aborted) return { cut: true };
        if (got.over) return no('too_large', { unread: true });
        if (got.late) return no('busy', { late: true });
        if (got.io) return no('internal', { reason: got.io, unread: true });
        const out = { status: 401, error: 'bad_token', retry: 'never', after: 0 };
        if (still && !still()) { await forget(tmp); return out; }
        if (!MAGIC[ext](got.head)) { await forget(tmp); return no('bad_page'); }
        return o.serial(async () => {
            try {
                if (still && !still()) { await forget(tmp); return out; }
                // (a «send» of this id may have come meanwhile, and another page of the two in flight)
                if (await known(id)) { await forget(tmp); return { status: 200, known: true }; }
                if (crowded(await rs.upList(), id, i, got.bytes, phone)) { await forget(tmp); return no('too_many_waiting'); }
                await whose(id, phone);
                await rs.upPlace(tmp, id, i, ext);
                return { status: 201 };
            } catch (e) { await forget(tmp); return no('internal', { reason: codeOf(e) }); }
        });
    }

    /** The pages that wait to be added to a paper already. */
    async function adding(n) {
        let sum = 0;
        open.forEach((v) => { if (v.of === n) sum += v.n; });
        (await byUp()).map.forEach((j, id) => { if (j.fix && j.root === n && j.state === 'new' && !open.has(id)) sum += j.count; });
        return sum;
    }

    function hand(id, n, note, of, phone) {
        return o.serial(async () => {
            try {
                if (await known(id)) return { status: 200, known: true };
                const to = of === null ? null : o.ready() ? await o.paperAt(of) : null;
                if (of !== null && !to && o.ready()) return no('no_paper');
                const why = (await shut()) || (await enough(false, phone));
                if (why) return why;
                if (n && to && to.pages + (await adding(to.n)) + n > MAX.pages) return no('paper_full');
                const files = n ? await rs.upList().catch(() => null) : { pages: [] }, pages = [], missing = [];
                if (!files) return no('not_ready');
                for (let i = 1; i <= n; i++) {
                    // (two types of one page: a crash between the new one and the old one's removal; the new one counts)
                    const p = files.pages.filter((x) => x.id === id && x.i === i && x.size > 0).sort((a, b) => b.mtime - a.mtime)[0];
                    if (p) pages.push({ ext: p.ext, size: p.size }); else missing.push(i);
                }
                if (missing.length) return no('no_pages', { missing });
                if (n > 1 && pages.some((p) => p.ext === 'pdf')) return no('bad_upload');
                await whose(id, phone);
                const at = cfg.now(), was = open.get(id);
                open.set(id, { at, n, of: to && to.n, k: to && to.k, aloud: !!to && !!to.said });
                try {
                    // (the bridge reads how the paper stands when it comes to the job: that is there first)
                    if (to) await o.tell();
                    // (2: a bridge from before 0.43.0 would keep the words of a correction of something said; it refuses this one)
                    await rs.upSend(id, Object.assign({ v: to && to.said ? 2 : 1, id, at, note, pages }, to ? { of: to.n, k: to.k } : {}, to && to.said ? { said: true } : {}));
                } catch (e) { if (was) open.set(id, was); else open.delete(id); throw e; }
                return { status: 201 };
            } catch (e) { return no('internal', { reason: codeOf(e) }); }
        });
    }
    const send = (id, n, note, of, phone) => hand(id, n, note, of || null, phone), say = (id, note, of, phone) => hand(id, 0, note, of, phone);

    /** s: me.js sayOf(). at is the hand-over's, by which the day and the waiting are counted; when he said it (it may have waited in the phone for weeks) is say.at. */
    function said(s, phone) {
        return o.serial(async () => {
            try {
                if (await known(s.id)) return { status: 200, known: true };
                const why = (await shut(true)) || (await enough(true, phone)) || ((await low(true)) ? no('storage_full') : null);
                if (why) return why;
                await whose(s.id, phone);
                const at = cfg.now(), me = await rs.readMe(at, true), recent = await o.recent(), { cars, mine } = await o.terms.told();
                open.set(s.id, { at, n: 0, of: null, say: true, told: s.at });
                try {
                    await rs.upSend(s.id, { v: 1, id: s.id, at, note: null, pages: [], say: { text: s.text, at: s.at, tz: s.tz, me, recent, cars, mine } });
                } catch (e) { open.delete(s.id); throw e; }
                return { status: 201 };
            } catch (e) { return no('internal', { reason: codeOf(e) }); }
        });
    }

    /** Fewer lines than before, or adapting switched off: what waits is not to tell Claude more than he left. */
    const less = (was, me) => (was.adapt && !me.adapt) || was.lines.some((l) => !me.lines.some((x) => x.id === l.id));
    async function forgot(old, me) {
        if (!(await load())) throw Object.assign(new Error('uploads: not read'), { code: 'not_ready' });
        for (const id of Array.from(open.keys()).filter((k) => open.get(k).say)) {
            const r = await rs.upRead(id), v = r.value, was = v && v.say && v.say.me;
            if (r.why && r.why !== 'missing' && r.why !== 'broken') throw Object.assign(new Error('upload: ' + r.why), { code: r.why });
            if (!was || typeof was !== 'object' || !Array.isArray(was.lines)) continue;          // (gone, or none that the bridge would take)
            const adapt = was.adapt === true && me.adapt, lines = me.adapt ? was.lines.filter((l) => l && me.lines.some((x) => x.id === l.id)) : [];
            if (lines.length !== was.lines.length || adapt !== was.adapt) await rs.upSend(id, Object.assign({}, v, { say: Object.assign({}, v.say, { me: Object.assign({}, was, { lines, adapt }) }) }));
        }
        await rs.forgetMe(old.lines.map((l) => l.id).filter((id) => !me.lines.some((x) => x.id === id)));
    }

    /** What may be learnt of the things said that are over goes into the person's own file: into it as it is now, whatever he changed in the app meanwhile. */
    async function learn(list) {
        const now = cfg.now(), was = await rs.readMe(now);
        const me = list.reduce((a, j) => (j.heard ? Me.learn(a, j.heard, { now, day: j.day || new Date(now).toISOString().slice(0, 10), id: j.up }).state : a), was);
        if (less(was, me)) await forgot(was, me);
        if (me !== was) await rs.saveMe(me);
    }

    /** The owner takes back a paper that waits here (its id). -> true: there was one */
    async function dropUp(id) {
        if (!(await load()) || !open.has(id) || open.get(id).say) return false;
        await drop([id], 'old');
        return true;
    }

    const roots = () => Array.from(open.values(), (v) => v.of).filter((n, i, a) => n && a.indexOf(n) === i);

    async function forgetPaper({ n, k }) {
        const ids = Array.from(open.keys()).filter((id) => open.get(id).of === n && (k === null || open.get(id).k === k));
        if (ids.length) await drop(ids, 'old');
    }

    /** The list as it goes to the disk: the newest upKnownMax. must: ids that stay whatever their age (their hand-over is about to be removed). */
    const listOf = (map, must) => {
        const all = Array.from(map, ([id, x]) => Object.assign({ id, at: x.at }, x.say ? { say: true } : {}, x.bad ? { bad: true } : {}, x.set ? { set: true } : {})).sort((a, b) => a.at - b.at);
        let over = all.length - L.upKnownMax;
        return over > 0 ? all.filter((x) => (must && must.indexOf(x.id) >= 0) || over-- <= 0) : all;
    };

    /** The ids into uploads.json, and only then their hand-overs off the disk. Rejects when one does not go: the next look or sweep tries again. */
    async function drop(ids, result) {
        if (ids.some((id) => !done.has(id))) {
            const next = new Map(done);
            ids.forEach((id) => { if (!next.has(id)) next.set(id, open.get(id) || { at: cfg.now() }); });
            // (an id enters with the time of its «send», which may be older than all the list holds: the cut must not be the one being added)
            const keep = listOf(next, ids);
            await rs.saveUps(keep);
            done = mapOf(keep);
        }
        // only what the list on the disk really holds goes
        for (const id of ids) if (done.has(id)) { await rs.upDrop(id); open.delete(id); }
        log.info('report_papers', { kind: 'upload', result });
    }

    async function handed(jobs) {
        if (!(await load())) return;
        const over = new Map();
        for (const j of jobs) {
            if (!j.up || !open.has(j.up) || over.has(j.up)) continue;
            const mine = open.get(j.up);
            // (his words about a record that was said are kept in no second place: they go as soon as the bridge has them, VOICE.md)
            if (mine.aloud && !mine.n && j.named) { over.set(j.up, j); continue; }
            if (j.state === 'new') continue;
            // read is not filed yet: ours go when the records stand on the disk
            if (j.state === 'read' && !j.say && !(await o.settled(j))) continue;
            // it could not be read, and the phone has forgotten it: its pages and his words are put aside first, until he deletes them
            if (j.state === 'failed' && !j.say && j.why !== 'del' && !(await o.gone()).has(j.n)) {
                const info = { up: j.up, at: mine.at, why: j.why, note: mine.aloud ? null : j.note, of: j.fix ? j.root : null };
                // (a correction that he typed has no page: his words lie there alone then, as those from the chat do)
                try { if (!(await rs.upAside(j.n, info)) && info.note) await rs.saidAside(j.n, Object.assign(info, { said: true })); } catch (e) {
                    log.warn('report_papers', { kind: 'upload', result: 'error', reason: codeOf(e) });
                    continue;                                            // the hand-over stays where it is
                }
            }
            over.set(j.up, j);
        }
        const ids = Array.from(over.keys()), told = ids.filter((id) => open.get(id).say), rest = ids.filter((id) => told.indexOf(id) < 0);
        if (rest.length) await drop(rest, 'handed');
        if (!told.length) return;
        // something said that came to nothing: the phone has forgotten the words, so they are put aside until he deletes them
        for (const id of told.slice()) {
            const j = over.get(id);
            if (!j.say || j.state !== 'failed' || j.why === 'del' || ANSWERED.indexOf(j.why) >= 0) continue;
            const v = (await rs.upRead(id)).value, text1 = v && v.say && typeof v.say.text === 'string' ? v.say.text : null;
            if (text1 === null) continue;
            try { await rs.saidAside(j.n, { up: id, at: open.get(id).at, why: j.why, note: text1.slice(0, 4000), of: null, said: true }); } catch (e) {
                log.warn('report_papers', { kind: 'upload', result: 'error', reason: codeOf(e) });
                told.splice(told.indexOf(id), 1);                        // the hand-over stays where it is
            }
        }
        await learn(told.map((id) => over.get(id)).filter((j) => j.say));
        for (const id of told) {
            const j = over.get(id);
            if (j.say && j.terms !== null) open.get(id)[j.terms && await o.terms.take(id, open.get(id).told, j.terms) ? 'set' : 'bad'] = true;
        }
        await drop(told, 'handed');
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
        let room = files.pages.reduce((a, p) => a + p.size, 0), count1 = files.pages.length;
        for (const p of files.pages.slice().sort((a, b) => a.mtime - b.mtime)) {
            if (room <= L.upRoomBytes / 2 && count1 <= L.upRoomFiles / 2) break;
            if (here.has(p.id) || done.has(p.id) || !(now - p.mtime > ORPHAN_MS)) continue;
            await rs.upRemove(p.name);
            room -= p.size;
            count1--;
        }
        await leave(files);
        const live = new Set(files.pages.map((p) => p.id)), had = by.size;
        for (const id of Array.from(by.keys())) if (!live.has(id) && !open.has(id) && !(done.has(id) && now - done.get(id).at < DAY)) by.delete(id);
        if (by.size !== had) await saveBy();
        // (what the bridge never made a job of stays, a paper or words: there is no other copy of it, and it is read once the bridge is there again)
        const keep = listOf(done).filter((x) => now - x.at <= KNOWN_MS);
        if (keep.length !== done.size) {
            await rs.saveUps(keep);
            done = mapOf(keep);
        }
    }

    async function busy() {
        const out = new Map();
        if (!(await load())) return out;
        const { list } = await o.jobs().catch(() => ({ list: [] })), taken = new Set(list.map((j) => j.up));
        open.forEach((v, id) => { if (v.of && !taken.has(id)) out.set(v.of, AGAIN); });
        let month = null;
        for (const j of list) {
            if (!j.fix || j.del || j.state === 'failed' || (j.state === 'read' && await o.settled(j).catch(() => false))) continue;
            if (j.up && j.state === 'new' && j.why === null && month === null) month = (await reading()) || '';
            const why = j.state !== 'new' ? null : wordOf(Paper.WAIT_RU, j.why) || (j.up && j.why === null && month === 'month_limit' ? Paper.WAIT_RU.limit : null);
            if (!out.has(j.root) || why) out.set(j.root, why ? 'Жду: ' + why : AGAIN);
        }
        return out;
    }

    async function rows(papers) {
        if (!(await load())) return [];
        const { map } = await byUp(), gone = await o.gone().catch(() => new Set()), out = new Map(), now = cfg.now(), byN = new Map(), list = papers || [];
        const rootOf = (x) => Number(String(x.id).split('-')[0]);
        list.forEach((x) => { if (!byN.has(rootOf(x))) byN.set(rootOf(x), []); byN.get(rootOf(x)).push(x); });
        const row = (id, kind, words, at, pages, of) => out.set(id, Object.assign({ id, state: kind, text: words, sentText: text.day(at) + ' ' + text.hm(at), pages, at }, of ? { of } : {}));
        /** The paper a correction is about: the one he looked at; null: there is none any more, and nothing will come of it. */
        const about = (n, k) => (byN.get(n) || []).find((x) => x.id === n + '-' + k) || null;
        // (words on their way have no row: their paper is `busy`)
        open.forEach((v, id) => { const p = v.of ? about(v.of, v.k) : null; if (v.of ? p && v.n : true) row(id, 'waiting', null, v.at, v.n, p && p.id); });
        let month = null;
        for (const [id, j] of map) {
            const mine = open.get(id), at = mine ? mine.at : j.at, n = mine ? mine.n : j.count;
            out.delete(id);
            if (gone.has(j.n)) continue;                                  // he deleted it, only the bridge has not heard yet
            if (j.fix) {
                const p = about(j.root, j.k);
                if (!p || j.state === 'read' || j.why === 'del') continue;
                if (j.state === 'new') { if (n) row(id, 'waiting', wordOf(Paper.WAIT_RU, j.why), at, n, p.id); continue; }
                // (gone once he has changed or confirmed the paper, or a later correction was read; one before it may be filed after it failed)
                if (now - j.done <= FAILED_MS && !(p.at >= j.done || p.last > j.n)) {
                    row(id, 'failed', wordOf(Paper.FIX_RU, j.why) || wordOf(Paper.WHY_RU, j.why) || Paper.FIX_RU.answer, at, n, p.id);
                    if (j.note !== null) out.get(id).note = j.note;            // his words: «Повторить» sends them again
                }
                continue;
            }
            if (j.state === 'new') {
                // (the bridge has not said yet that the month's money is used up: that is what it waits for)
                if (j.why === null && month === null) month = (await reading()) || '';
                row(id, 'waiting', j.why === null ? (month === 'month_limit' ? Paper.WAIT_RU.limit : null) : wordOf(Paper.WAIT_RU, j.why), at, n);
            } else if (j.state === 'read') {
                // (the paper itself is in the same answer, or nothing will come of it: no row)
                if (!byN.has(j.n) && !(await o.settled(j).catch(() => false))) row(id, 'waiting', null, at, n);
            } else if (j.why !== 'del' && now - j.done <= FAILED_MS) {
                // (an interval is written when its hand-over goes: only then «Записал» is true)
                if (j.say && j.terms !== null && mine) { row(id, 'waiting', null, at, n); continue; }
                const over = done.get(id) || {}, bad = over.bad === true;
                row(id, 'failed', bad ? UNSET : j.say ? j.text || UNSAID : wordOf(Paper.WHY_RU, j.why) || Paper.WHY_RU.answer, at, n);
                if (!bad && j.say && j.text && ANSWERED.indexOf(j.why) >= 0) Object.assign(out.get(id), { kind: j.why }, j.why === 'interval' && over.set ? { written: true } : {});
            }
        }
        return Array.from(out.values()).sort((a, b) => b.at - a.at || (a.id < b.id ? -1 : 1)).slice(0, ROWS_MAX)
            .map((x) => Object.assign({ id: x.id, state: x.state, text: x.text, sentText: x.sentText, pages: x.pages }, x.of ? { of: x.of } : {}, x.note ? { note: x.note } : {}, x.kind ? { kind: x.kind } : {}, x.written ? { written: true } : {}));
    }

    return { known, state: (phone) => state(false, phone), sayState: (phone) => state(true, phone), phones, page, send, say, said, less, forgot, handed, old, rows, busy, roots, forget: forgetPaper, dropUp };
}

module.exports = { make, MAX, LIMITS, no };
