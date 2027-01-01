'use strict';
/**
 * report_papers.js - the owner's papers (server/PAPERS.md): he sends his bot a photo of a receipt or a work order, the bridge has
 * Claude read it (tg/papers.js) and puts what it says into tg/out/papers.json; this module takes it over: the pages into
 * papers/files, a record per paper into papers/index.json, a fuel paper to its refuel and its price into
 * reports/<car>/prices.json, the answer paper-<n> into the queue. A paper's shape is paper.js's, the texts are report_text.js's.
 * A paper sent from the phone app (APP.md «Sending a paper», report_uploads.js) is a job like a photo's, with `up`: the id the phone gave
 * it; nothing is said of it in the chat: he looks it over, corrects and confirms it in the app (APP.md «Looking a paper over»).
 *
 *   const Papers = require('./report_papers');
 *   Papers.jobsOf(file, now)       the usable jobs of a tg/out/papers.json (another process wrote it), by n; of an app paper also up, why
 *                                  (the bridge's code of what it waits for or why it failed), named (every page has its name: the
 *                                  bridge has its own copies, or needs none), count (its pages), k (which of the photo's papers the words are about);
 *                                  worded: he wrote something with it (the bridge empties the note of a correction of a record that was said);
 *                                  of something said (VOICE.md) say, text, line, notes, heard, terms, day: tg/papers.js
 *   Papers.odoAt(dots, t)          the odometer at a time, by the ends of the trips around it ([[ms, km]] by time), or null
 *   Papers.dotsIn(rows)            [[ms, km]]: the odometer at the ends of a car's trips (its history: rs.health), by time
 *   Papers.recordsOf(list, car)    a car's records as the table of its state reads them (health.js): { id, paper, chosen: he ticked the works himself,
 *                                  sure: he typed the mileage or confirmed it, src }
 *   const papers = Papers.make({ cfg, log, rs, text, pay, multi, sent, newestCar, ready, unsettled, handed, old, roots, forget, table, oil });
 *                                    table(before, after), oil(car): report_health.js line() and oil(): what a change of the records changed in the table
 *                                    of the car's state, as a sentence; its row of the oil
 *                                    unsettled: report_web.js's; handed(jobs), old(): report_uploads.js's, at every look and every sweep; so are
 *                                    roots(), forget({ n, k }) (k: of the photo's papers that one alone)
 *   await papers.changed()         a cheap look (lstat): is there a papers.json that was not looked at yet
 *   await papers.step()            its new jobs, one by one. Never rejects. In the queue of report_web.js, as pay.step(); so are:
 *   await papers.sweep()             step(), then the fuel papers without a refuel once more. Never rejects
 *   await papers.remove(id)          the owner's «Удалить» -> { code: 'deleted' | 'nopaper' | 'error', table: what it changed there | null, left: how many papers its photo still has };
 *                                    also of a paper from the app that could not be read, by its job's '<n>-1' or the phone's id of the upload
 *   await papers.edit(id, rev, set)  what he typed over a paper in the app (paper.js typed) -> 'saved' | 'changed' (another rev) | { bad: field } |
 *                                    'nopaper'. The same set once more is 'saved', whatever the rev. Rejects when it could not be written
 *   await papers.confirm(ids, revs)  «Всё верно»: what is asked and warned of these papers now is not said again. revs: { id: rev } as he saw them: one that is
 *                                    another by now is passed over (its questions are not those he answered). Rejects likewise
 *   await papers.recent()            the currencies of the last 5 records that have one, the newest first
 *   await papers.paperAt(id)         { n, k, pages: how many, said } or null;   await papers.tell()   the bridge's in/papers.json and in/now.json
 *   await papers.paid(car, trip, r)  what a paper says of a refuel, for the refuel's message: { fuel, rec, cost } or null
 *   await papers.looks()             every record as the page shows it, with what the car's history says of it
 *   await papers.service(car)        what was done to the car last
 *   await papers.jobs()              { list, ok }: the bridge's jobs as they are now, read again only when the file is another one; ok
 *                                    false: the file is there and cannot be read now (then nobody may conclude anything from the list)
 *   await papers.settled(j)          nothing is left to do about this job
 *
 * A record: { id: '<n>-<k>', n: the photo's job, k: 1.., last: the job it comes from (a correction's is later), car, at, note, files, paper,
 * re: the message it was a reply to, refuel: { odo, lo, t } | null, cut?: the faces of the photo's papers that he deleted one by one, top?: the
 * highest k that the photo's papers ever had, when none has it any more (an id is never given to another paper),
 * was?: the jobs of the earlier answers about this photo (he may reply to one of them), fwd?: the note came with a photo that he forwarded, so it is not his,
 * up?: the phone's id of the upload it came by, rev?: a number that grows with every change of its values (none: `last`),
 * mine?: { field: what he typed }, mineAt?: { field: when }, asRead?: [the fields of mine that he left as they were read: an answer to a question],
 * table?: what this paper, or his last change of it, changed in the table of the car's state, in words (of a photo with several papers: the first has it),
 * read?: the paper as Claude read it (with mine only), from?: { items | services | next: what his own list stands over, when that is not read's },
 * ok?: { at, keys: [what was asked and warned of when he confirmed] },
 * src?: 'say': it was said and not read from a paper, said?: the phone's id of what was said, note is then what was said of the car itself, line?: the
 * answer for him, on the first record of what was said: no part of the record, gone when he confirms it, changes or deletes any of them, and after a day }.
 * `paper` is what counts everywhere: read with mine in its place (paper.js withMine). So a receiver from before 0.42.0 shows his values too.
 *
 * What he typed wins over every later reading. One thing takes it away: words of his that are newer than it and about that very field. Claude
 * names those fields (paper.js `said`), and only of a job with words is that believed (heard()); in doubt what he typed stays. Of a list (the lines,
 * the works, the next service) only what he did to it is his: the rest is as it is read now (paper.js merge).
 *
 * Nothing twice, nothing lost: the pages are copied first, then the records are saved with their refuels, then the prices, then the
 * answer goes into the queue, and the job counts as done last. After a crash in between the same job finds its records (last), its
 * price (doc) and its message (the queue, sent.json) and goes on from there. One job may wait for days (no money on the Claude
 * account) while newer ones are read: index.json `seen` is the highest n with nothing open up to it, `done` lists those done above
 * it; the bridge is told `seen` alone. Deleted ones stay in `gone`, so that a job that comes again brings nothing back.
 *
 * The prices follow the records (follow()): all that came from papers is made anew from them, so a deleted or corrected one takes its
 * price along, and an answer typed before it (kept in the price's `typed`) stands again. Of an answer and a paper the later one counts, by n.
 */
const Price = require('./fuel_price');
const Paper = require('./paper');
const Terms = require('./terms');
const Pay = require('./report_price');
const X = require('./report_text');
const F = require('./format');
const Shape = require('./shape');
const { PAGE_RE, UP_RE } = require('./report_store');

const HOUR = 3600000, DAY = 86400000;
const KEEP = 2000;              // records in the list (300 papers are a big owner's: a hundred a year for twenty years)
const GONE_KEEP = 500;          // deleted ones remembered: the bridge forgets its jobs sooner
const FILE_KEEP = 300;          // jobs looked at in the bridge's file (it keeps under 200)
const WAIT_DAYS = 30;           // a fuel paper waits this long for its refuel
const NEWEST_DAYS = 14;         // one without a date belongs to a refuel at most this much older than the photo
const SLACK_MS = 3 * HOUR;      // the clocks of a till and of a car, and a photo taken before the pump was paid
const NEAR_MS = 30 * 60000;     // ... a refuel this near is taken before any other. One further back only when a trip after the receipt is
                                // here: he may have sent it from the pump, and its own refuel is still to come
const LITRES = 6, SHARE = 0.2;  // the gauge and the pump may differ by this much, the larger of the two ...
const GAUGE_L = 3;              // ... and up to here the difference says nothing: whole litres at both ends, and they slosh
const ODO_DAYS = 3;             // before the first and after the last trip: its odometer stands for this long
const ODD_KM = 300, ODD_KM_DAY = 200;       // further from the nearest trip's odometer than this: another car, or misread
const N_MAX = 1e15;
const NOW_KEEP = 100, NOW_MAX = 3 * 1024 * 1024;        // the photos in tg/in/now.json, and its size (the bridge reads 4 MiB)
const OK_KEYS = 60, K_MAX = 99;
const TRIO = ['total', 'litres', 'perL'];
const WAS_KEEP = 50;            // answers about one photo remembered
const NOT_THERE = 'Не нашёл у себя этот документ, удалять нечего: возможно, он уже удалён. Проверьте на странице «Документы»';
const ADDED = '📎 Добавил к тому же документу';        // a photo or a file sent as a reply to a paper (tg/papers.js homeOf)
const isNum = (v) => typeof v === 'number' && isFinite(v);
const dotsIn = (rows) => [].concat(...rows.map((r) => [[r.start, r.odo0], [r.end, r.odo1]])).filter((d) => isNum(d[0]) && isNum(d[1])).sort((a, b) => a[0] - b[0]);
/** The mileage of a paper is his word: he typed it, or confirmed the one that was read. */
const sureOdo = (x) => x.paper.odo !== null && (Paper.has(x.mine, 'odo') || X.confirmed(x).indexOf(X.odoKey(x.paper.odo)) >= 0);
const recordsOf = (list, car) => list.filter((x) => x.car === car).map((x) => ({ id: x.id, paper: x.paper, chosen: !!x.mine && Paper.has(x.mine, 'services'), sure: sureOdo(x), src: x.src }));
const isN = (v) => Number.isSafeInteger(v) && v > 0 && v < N_MAX;

/** What is no time of the clock but counts like one (a record's rev) may lie this far up at the most: the next one must still be a number that the app gives back. */
const REV_MAX = N_MAX / 10, STATE = Shape.opt(Shape.str(4000)), KEYS = Shape.list(Shape.str(200), 200);
const RECORD = Shape.obj({ id: Shape.str(20), n: isN, k: Shape.whole(1, 999), paper: Shape.isObj }, {
    last: isN, car: Shape.opt(Shape.str(32, F.CAR_RE)), at: Shape.opt(Shape.time), note: Shape.opt(Shape.str(4000)), files: Shape.list(Shape.str(40, PAGE_RE), 100), re: Shape.opt(Shape.str(200)), rev: Shape.whole(0, REV_MAX), top: Shape.whole(0, 999),
    refuel: Shape.opt(Shape.obj({ odo: Shape.opt(Shape.num), lo: Shape.opt(Shape.num), t: Shape.opt(Shape.time) })), cut: Shape.list(Shape.any, 1000), up: Shape.str(32, UP_RE), said: Shape.str(32, UP_RE), src: Shape.str(16), table: STATE, line: STATE,
    mineAt: Shape.dict(Shape.time, 40), asRead: KEYS, from: Shape.isObj, fwd: Shape.yes, was: Shape.list(isN, WAS_KEEP), ok: Shape.obj({}, { at: Shape.time, keys: Shape.list(Shape.str(200), OK_KEYS) })
});
/** papers/index.json as it is written here: every record under the id that its numbers make, every paper as paper.js keeps one, and the numbers within what the bridge and the app count with. */
function soundFile(v) {            // (`seen` is not looked at: an import counts it again, keep_in.js)
    if (!Shape.obj({ papers: Shape.list(RECORD, KEEP) }, { done: Shape.list(Shape.whole(0, N_MAX - 1), KEEP), gone: Shape.list(Shape.whole(0, N_MAX - 1), GONE_KEEP) })(v) || v.v !== 1) return false;
    const ids = new Set();
    return v.papers.every((x) => x.id === x.n + '-' + x.k && !ids.has(x.id) && !!ids.add(x.id) && Paper.keeps(x.paper) && (x.read === undefined || Paper.keeps(x.read)) && (x.mine === undefined || Paper.kept(x.mine)));
}

function termsOf(v) {
    const list = typeof v === 'object' && typeof v.car === 'string' && F.CAR_RE.test(v.car) ? Terms.clean(v.list) : null;
    return list ? { car: v.car, list } : false;
}

function jobsOf(file, now) {
    const out = new Map(), list = (v, max) => (Array.isArray(v) ? v.slice(0, max) : []);
    list(file && file.papers, Infinity).slice(-FILE_KEEP).forEach((j) => {
        if (!j || typeof j !== 'object' || !isN(j.n) || !isNum(j.at) || !(j.at > 0 && j.at < N_MAX) || out.has(j.n) || ['new', 'read', 'failed'].indexOf(j.state) < 0) return;
        const of = j.of === undefined ? null : j.of, del = j.del === true, raw = list(j.pages, Paper.MAX.pages);
        if (of === null ? del : !(isN(of) && of < j.n)) return;
        out.set(j.n, {
            up: typeof j.up === 'string' && UP_RE.test(j.up) ? j.up : null, why: typeof j.why === 'string' && /^[a-z]{1,12}$/.test(j.why) ? j.why : null,
            named: (raw.length > 0 || of !== null) && raw.every((p) => !!p && typeof p.name === 'string' && PAGE_RE.test(p.name)), count: raw.length,
            k: Number.isInteger(j.k) && j.k >= 1 && j.k <= 99 ? j.k : null,
            n: j.n, root: of === null ? j.n : of, fix: of !== null, more: of !== null && raw.length > 0, del, state: j.state, at: j.at, done: isNum(j.done) ? j.done : j.at,
            note: Paper.line(j.note, 500), fwd: j.fwd === true, worded: (Paper.line(j.note, 500) !== null && j.fwd !== true) || j.words === true,
            say: j.say === true && of === null && !raw.length, text: Paper.line(j.text, 200), line: Paper.line(j.line, 120), notes: list(j.notes, Paper.MAX.papers).map((x) => Paper.line(x, 80)),
            // the intervals that he said: null: none; false: what the bridge gives cannot be believed
            terms: j.say !== true || j.intervals === undefined || j.intervals === null ? null : termsOf(j.intervals),
            heard: j.heard && typeof j.heard === 'object' ? j.heard : null, day: typeof j.day === 'string' && /^\d{4}-\d\d-\d\d$/.test(j.day) ? j.day : null, re: typeof j.re === 'string' && Pay.RE_RE.test(j.re) ? j.re : null,
            pages: raw.map((p) => p && p.name).filter((f) => typeof f === 'string' && PAGE_RE.test(f)),
            result: list(j.result, Paper.MAX.papers).map((p) => Paper.again(p, now)).filter(Boolean)
        });
    });
    return Array.from(out.values()).sort((a, b) => a.n - b.n);
}

function odoAt(dots, t) {
    const i = dots.findIndex((d) => d[0] >= t), a = dots[i < 0 ? dots.length - 1 : i - 1], b = i < 0 ? undefined : dots[i];
    if (a && b) return Math.round(a[1] + (b[1] - a[1]) * (t - a[0]) / Math.max(1, b[0] - a[0]));
    const one = a || b;
    return one && Math.abs(one[0] - t) <= ODO_DAYS * DAY ? one[1] : null;
}

/** How far the litres of a paper are from a refuel's, 0 while the gauge cannot tell; null: not this fuel. */
function litresOff(p, r) {
    // a litre's price alone: by its time only
    if (p.fuel.litres === null) return p.time === null ? null : 0;
    const l = p.fuel.litres, d = Math.abs(l - r.litres);
    // (r.more: the last kilometres before the pump are unrecorded, so the refuel has these litres at least)
    if (d > Math.max(LITRES, SHARE * l) && !(r.more && l >= r.litres - LITRES)) return null;
    return d <= GAUGE_L ? 0 : d;
}

/** What two readings of one paper have in common. */
const faceOf = (p) => JSON.stringify([p.kind, p.date, p.time, p.total, p.cur]);
/** As it was read, without what he typed. */
const readOf = (x) => x.read || x.paper;
const revOf = (x) => (isNum(x.rev) ? x.rev : isNum(x.last) ? x.last : 0);
/** He has said something about it since the photo: it is placed as a correction. */
const corrected = (x) => x.last !== x.n || !!x.mine;
/** When he typed what the price of a litre comes from, as a number to hold against an answer's n; the job otherwise. */
const saidAt = (x) => TRIO.reduce((a, k) => Math.max(a, (x.mine && Paper.has(x.mine, k) && x.mineAt && x.mineAt[k]) || 0), x.last);

/** A record with what he typed (own: { mine, mineAt, asRead, from }) over what was read. */
function wear(x, read, own) {
    const y = Object.assign({}, x, { paper: read });
    ['read', 'mine', 'mineAt', 'asRead', 'from'].forEach((k) => { delete y[k]; });
    if (!own || !Object.keys(own.mine).length) return y;
    return Object.assign(y, { paper: Paper.withMine(read, own.mine), read, mine: own.mine, mineAt: own.mineAt, asRead: own.asRead }, own.from && Object.keys(own.from).length ? { from: own.from } : {});
}
/** The value of a field that his own stands over: as it was read, of a list without what he did to it. */
const under = (x, k) => (Paper.has(x.from, k) ? x.from[k] : Paper.valueOf(readOf(x), k));

/**
 * What of his typed values stands after a job is read: all of it, but for the fields that newer words of his are about (read.said; words from the
 * app are about the paper he looked at, j.k, alone). Of a receipt's litres, price and total those he just said are kept as typed when others of the
 * three are: else his older ones would outweigh them. His lists take in what is read now, line by line.
 */
function heard(old, read, j) {
    if (!old.mine) return null;
    const at = old.mineAt || {}, said = j.fix && j.worded && (j.k === null || j.k === old.k) ? (read.said || []).filter((k) => !((at[k] || 0) > j.at)) : [];
    const own = { mine: Object.assign({}, old.mine), mineAt: Object.assign({}, at), asRead: (old.asRead || []).slice(), from: {} };
    const drop = (k) => { delete own.mine[k]; delete own.mineAt[k]; own.asRead = own.asRead.filter((x) => x !== k); };
    said.filter((k) => Paper.LISTS.indexOf(k) < 0).forEach(drop);
    Paper.LISTS.filter((k) => Paper.has(own.mine, k)).forEach((k) => {
        const r = Paper.merge(k, under(old, k), own.mine[k], read[k], said.indexOf(k) >= 0);
        if (Paper.same(r.mine, r.from)) { drop(k); return; }
        own.mine[k] = r.mine;
        if (!Paper.same(r.from, read[k])) own.from[k] = r.from;
    });
    if (read.fuel && TRIO.some((k) => Paper.has(own.mine, k))) {
        said.filter((k) => TRIO.indexOf(k) >= 0 && Paper.valueOf(read, k) !== null).forEach((k) => { own.mine[k] = Paper.valueOf(read, k); own.mineAt[k] = j.at; own.asRead.push(k); });
    }
    return own;
}
/** A record without the answer that came with it. */
function mute(x) {
    if (x.line === undefined) return x;
    const y = Object.assign({}, x);
    delete y.line;
    return y;
}
/** The papers of a photo that a reading of it names no more, in words, or null. */
function goneText(list) {
    if (!list.length) return null;
    const names = list.slice(0, 3).map((x) => '«' + Paper.line(x.paper.title || x.paper.seller || Paper.KIND_RU[x.paper.kind], 40) + '»').join(', ') + (list.length > 3 ? ' и ещё ' + (list.length - 3) : '');
    return (list.length > 1 ? 'Убрал записи ' : 'Убрал запись ') + names + ': при новом чтении на фото не нашлось';
}
/** The highest place that a paper of this photo ever had. */
const topOf = (recs) => recs.reduce((a, x) => Math.max(a, x.k, isNum(x.top) ? x.top : 0), 0);
const pageNo = (f) => Number(/-(\d+)\./.exec(f)[1]);
const note = (x) => Object.assign({ x }, x.refuel);
/** A fuel paper that can be put to a refuel. */
const able = (x) => x.paper.kind === 'fuel' && !!x.paper.fuel;

function make(o) {
    const { cfg, log, rs, text, pay } = o;
    let tried = null;                   // the papers.json looked at last ...
    let open = false;                   // ... and something in it could not be done: the next sweep tries again
    let begun = false, lost = false;    // lost: index.json was not there: the old jobs in the file are no news
    let stale = true;                   // the prices are to be looked over
    let told = null, toldNow = null;    // tg/in/papers.json and tg/in/now.json as written last
    let kept = [];                      // the failed ones from the chat that lie in papers/unread, for the bridge (aside)
    let memo = null;                    // jobs(): { key, v } of the papers.json read last

    /* ---------------- the car's history ---------------- */

    /**
     * What the fuel papers are held against, read once a piece of work: Map(car -> { pool, end, tz }): pool: the refuels (pay.refuelsOf),
     * each with from: the end of the trip before it, early: it may still move (report_web.js unsettled); end: of the last trip; tz: tzOf's.
     */
    async function history() {
        const out = new Map();
        for (const car of await rs.cars()) {
            const ix = await rs.index(car), from = new Map();
            let end = null;
            Object.keys(ix.trips).sort((a, b) => (ix.trips[a].sort || 0) - (ix.trips[b].sort || 0)).forEach((trip) => {
                const e = ix.trips[trip];
                from.set(trip, end === null ? e.start : end);
                if (isNum(e.end)) end = e.end;
            });
            const pool = (await pay.refuelsOf(car)).map((f) => Object.assign(f, { from: isNum(from.get(f.trip)) ? Math.min(f.t, from.get(f.trip)) : f.t }));
            const early = await o.unsettled(car);
            pool.forEach((f) => { f.early = early(f.trip, f.r); });
            out.set(car, { pool, end, tz: new Map() });
        }
        return out;
    }

    /** [[ms, km]]: the odometer at the ends of a car's trips, by time. A history that cannot be read now: none. */
    async function dotsOf(car) {
        return dotsIn((await rs.health(car).catch(() => ({ rows: [] }))).rows);
    }

    /** The time zone of a trip, minutes, or null. */
    async function tzOf(h, f) {
        const { tz } = h.get(f.car);
        if (!tz.has(f.trip)) tz.set(f.trip, ((await rs.readReport(f.car, f.trip)) || {}).tz_min);
        return tz.get(f.trip);
    }

    /** The moment on a paper (noon when it has no time), or null. */
    const momentOf = (p, tz) => (p.date === null ? null : text.utc(p.date, p.time || '12:00', tz));
    const whenOf = (x) => { const t = momentOf(x.paper); return t === null ? x.at : t; };

    /** Map(refuel -> the record that has it): today's place of each, as a price's (report_price.js match). */
    function holders(papers, h) {
        const out = new Map();
        h.forEach((c, car) => Pay.match(papers.filter((x) => x.refuel && x.car === car).map(note), c.pool).forEach((p, f) => out.set(f, p.x)));
        return out;
    }

    /**
     * Where a fuel paper belongs: { f: the refuel or null, from: the record that has to leave it, busy: it would fit one that has a paper }.
     * Sent as a reply to a refuel's message: that one, unless a later reply has it; a correction leaves it when the paper's day fits a free
     * one and not that one (he answered the wrong message). Else the time on the paper lies between the end of the trip before the refuel and
     * the moment the gauge showed it, or its day touches that, and the litres agree: one within NEAR_MS of that moment first, then the
     * nearest by the litres, then by the time. Without a date: the newest whose litres agree. A second receipt of a refuel goes to no other
     * one only because that one is free. The best one may still move (early): the paper waits with it, and takes no other one meanwhile; a
     * correction (former: the photo's records before it) keeps the one it had.
     */
    async function place(x, papers, h, former) {
        const p = x.paper, held = holders(papers.filter((y) => y.id !== x.id), h), found = [];
        const t = momentOf(p), half = p.time === null ? DAY / 2 : 0, hit = x.re ? await pay.about(x) : null;
        let said = null;
        if (hit) {
            const f = h.get(hit.f.car).pool.find((y) => y.trip === hit.f.trip && y.odo === hit.f.odo && y.lo === hit.f.lo && y.t === hit.f.t), by = held.get(f);
            if (f && (!by || (by.n !== x.n && by.last < x.last))) said = { f, from: by || null, busy: false };
        }
        if (said && (!corrected(x) || t === null)) return said;
        for (const f of [].concat(...Array.from(h.values(), (c) => c.pool))) {
            const off = litresOff(p, f.r);
            if (off === null) continue;
            if (t === null) {
                if (f.from - SLACK_MS <= x.at && f.t >= x.at - NEWEST_DAYS * DAY) found.push({ f, far: 0, off: 0, ms: -f.t });
                continue;
            }
            const fits = (at, slack) => at + half >= f.from - slack && at - half <= f.t + slack;
            if (!fits(t, SLACK_MS + DAY)) continue;                         // (its report is read only for one near enough)
            const own = momentOf(p, await tzOf(h, f));
            if (!fits(own, SLACK_MS) || (own - half > f.t + NEAR_MS && !(h.get(f.car).end > own - half))) continue;
            found.push({ f, far: half === 0 && Math.abs(own - f.t) <= NEAR_MS ? 0 : fits(own, NEAR_MS) ? 1 : 2, off, ms: Math.abs(own - f.t) });
        }
        found.sort((a, b) => a.far - b.far || a.off - b.off || a.ms - b.ms);
        const free = found.find((y) => !held.has(y.f)), good = !!free && (t === null ? free === found[0] : free.far === found[0].far && free.off === found[0].off);
        if (said && (!good || found.some((y) => y.f === said.f))) return said;
        // (one that no sweep would try again takes it as it is)
        const may = good && (!free.f.early || !waits(x, cfg.now()) || holders(former || [], h).has(free.f));
        return { f: may ? free.f : null, from: null, busy: found.length > 0 && !good };
    }

    /** The records with this one put to its refuel, if there is one. A new list with new records: the old one may be the one in memory. */
    async function attach(x, papers, h, former) {
        const to = await place(x, papers, h, former), f = to.f;
        if (!f) return papers;
        return papers.map((y) => (y.id === x.id ? Object.assign({}, y, { car: f.car, refuel: { odo: f.odo, lo: f.lo, t: f.t } }) : y === to.from ? Object.assign({}, y, { refuel: null }) : y));
    }

    /** Its refuel may still come from the car. */
    const waits = (x, now) => able(x) && !x.refuel && now - Math.min(x.at, whenOf(x)) <= WAIT_DAYS * DAY && (x.paper.fuel.litres !== null || x.paper.time !== null);

    /* ---------------- the prices ---------------- */

    /** The price of a litre on a paper, as fuel_price.js judge() gives it; null: none, or none of a fuel. */
    function litreOf(p) {
        const cur = p.cur || cfg.currency;
        return p.fuel && p.fuel.perL !== null && Price.CURRENCIES.indexOf(cur) >= 0 ? Price.judge({ values: [p.fuel.perL], per: 'l', cur }, {}) : null;
    }

    /** prices.json of every car after the records (the top). Rejects when one cannot be read or written now. */
    async function follow() {
        const { papers, gone } = await rs.papers(), h = await history();
        // the price of a photo that nobody knows any more (index.json was lost, the bridge has forgotten it) stays: it is all that is left of it
        const alone = (p) => { const n = parseInt(p.doc, 10); return !!p.doc && gone.indexOf(n) < 0 && !papers.some((x) => x.n === n); };
        for (const [car, { pool }] of h) {
            const mine = papers.filter((x) => x.refuel && x.car === car).sort((a, b) => saidAt(a) - saidAt(b));
            await rs.forgetPrices(car, gone);
            if (!mine.length && !(await rs.prices(car)).some((p) => p.doc)) continue;
            const was = await rs.pricesToChange(car), by = holders(papers, h);
            let next = was.map((p) => (p.doc && !alone(p) ? p.typed : p)).filter(Boolean);
            for (const x of mine) {
                const j = litreOf(x.paper), f = pool.find((y) => by.get(y) === x), old = was.find((p) => p.doc === x.id), r = f ? f.r : old || {};
                if (!j) continue;
                const typed = Pay.match(next.filter((p) => !p.doc || alone(p)), f ? pool : [x.refuel]).get(f || x.refuel);
                if (typed && (typed.n || 0) > saidAt(x)) continue;
                const rec = { id: 'paper-' + x.last, odo: x.refuel.odo, lo: x.refuel.lo, t: x.refuel.t, litres: isNum(r.litres) ? r.litres : null, more: !!r.more, value: j.value, per: j.per, cur: j.cur, at: x.at, doc: x.id };
                next = next.filter((p) => p !== typed).concat([typed ? Object.assign(rec, { typed }) : rec]);
            }
            await rs.savePrices(car, Price.clean(next), was);            // (the oldest of too many go into their years)
        }
        stale = false;
    }

    /* ---------------- the records ---------------- */

    /**
     * Saves the records; roots: photos whose last record went; edit: by his hand (report_store.js savePapers). None makes room for another: with KEEP of them a new one
     * is not filed and waits where it is, with the bridge or handed over, and «Документы» says that the list is full. Rejects 'papers_full'.
     */
    async function save(papers, roots, edit1) {
        const all = await rs.papers(), list = papers.slice().sort((a, b) => a.n - b.n || a.k - b.k);
        if (list.length > KEEP && list.length > all.papers.length) { rs.papFull = true; throw Object.assign(new Error('papers: full'), { code: 'papers_full' }); }
        if (list.length < all.papers.length) rs.papFull = false;
        stale = true;
        await rs.savePapers(Object.assign({}, all, { papers: list, gone: all.gone.concat(roots || []).slice(-GONE_KEEP) }), edit1);
    }

    /** The pages of the deleted ones go. Only theirs: with index.json lost, the photos are all that is left. */
    async function tidy() {
        const { gone } = await rs.papers();
        if (gone.length) for (const f of await rs.pageNames()) if (gone.indexOf(parseInt(f, 10)) >= 0) await rs.dropPage(f);
        if (gone.length) for (const x of await rs.unread()) if (gone.indexOf(x.n) >= 0 || gone.indexOf(x.of) >= 0) await rs.dropUnread(x.n);     // (those for a paper go with it)
    }

    /**
     * The bridge learns what was taken over and what was deleted; nothing is written while there was never a paper. And how the papers stand
     * that he changed by hand (while the bridge knows them), or that a correction from the app is under way for: the former result of the next reading.
     */
    async function tell() {
        const { seen, gone, papers } = await rs.papers(), s = JSON.stringify([seen, gone, kept]);
        if (s !== told && (seen || gone.length || kept.length)) {
            await rs.tellPapers(Object.assign({ v: 1, seen, gone }, kept.length ? { kept } : {}));
            told = s;
        }
        const theirs = await jobs(), list = theirs.list, known = new Set(list.map((j) => j.root)), due = new Set(list.filter((j) => j.fix && j.up && j.state === 'new').map((j) => j.root).concat(o.roots ? o.roots() : []));
        if (!theirs.ok) return;                                  // it says nothing now: what was told stays
        const by = new Map();
        papers.forEach((x) => { if (due.has(x.n) || (known.has(x.n) && papers.some((y) => y.n === x.n && y.mine))) by.set(x.n, (by.get(x.n) || []).concat(x)); });
        const pages = by.size ? await rs.pageNames() : [];
        const next = Array.from(by, ([n, l]) => ({
            n, last: l.reduce((a, x) => Math.max(a, x.last), 0), pages: pages.filter((f) => parseInt(f, 10) === n).reduce((a, f) => Math.max(a, pageNo(f)), 0), note: l[0].note, ...(l[0].fwd ? { fwd: true } : {}),
            list: l.map((x) => ({ k: x.k, paper: Object.assign({}, x.paper, { said: [], doubts: (x.paper.doubts || []).filter((d) => !Paper.has(x.mine, d.field)) }), typed: Object.keys(x.mine || {}) }))
        })).sort((a, b) => due.has(b.n) - due.has(a.n) || b.n - a.n).slice(0, NOW_KEEP);
        while (JSON.stringify(next).length > NOW_MAX) next.pop();
        const t = JSON.stringify(next);
        if (t === toldNow || (!next.length && toldNow === null && !(await rs.toldNow()))) return;
        await rs.tellNow({ v: 1, papers: next });
        toldNow = t;
    }

    /**
     * The papers of a photo read again, each with the record it was before (mine): { rec, old: the record or null }, without those he deleted one by
     * one (cut). By their faces first, as they were read or with what he typed, of two alike the one of the same place: so what he kept stays, also
     * when two come back as one (a receipt and its card slip). Then each of cut takes out one of the rest (all stay when nothing would be left),
     * and what is left on both sides goes together by its place, then by its kind: a correction may have changed the face.
     */
    function paired(recs, mine) {
        const free = recs.slice(), left = mine.slice(), to = new Map();
        const take = (fits, k) => { const same = free.filter(fits), x = same.find((y) => y.k === k) || same[0]; if (x) free.splice(free.indexOf(x), 1); return x; };
        const join = (fits) => left.slice().forEach((m) => { const x = take((y) => fits(y, m), m.k); if (x) { to.set(x, m); left.splice(left.indexOf(m), 1); } });
        join((y, m) => faceOf(y.paper) === faceOf(readOf(m)));
        join((y, m) => faceOf(y.paper) === faceOf(m.paper));
        const out = new Set((mine.length && mine[0].cut || []).map((c) => take((y) => faceOf(y.paper) === c)));
        join((y, m) => y.k === m.k);
        join((y, m) => y.paper.kind === m.paper.kind || (free.length === 1 && left.length === 1));
        const rest = recs.filter((x) => !out.has(x));
        return (rest.length ? rest : recs).map((rec) => ({ rec, old: to.get(rec) || null }));
    }

    /** The records of a job, in the place of its photo's former ones, each fuel paper with its refuel. */
    async function record(j, jobs, mine) {
        const root = jobs.find((x) => x.n === j.root) || j, first = mine[0] || root, aloud = mine.length ? first.src === 'say' : root.say, own = (f) => parseInt(f, 10) === j.root, have = new Map(), as = new Map();       // as: a page of the bridge's -> its name here, when that is another
        // the photo's own pages, those added to it since, and what is here of them already
        const theirs = jobs.filter((x) => x.root === j.root && (x.n === j.root || (x.n <= j.n && x.state === 'read')));
        const names = new Set([].concat(...theirs.map((x) => x.pages), await rs.pageNames()).filter(own));
        for (const f of Array.from(names).sort((a, b) => pageNo(a) - pageNo(b))) {
            const why = await rs.takePage(f);
            if (why && !why.name) log.warn('report_papers', { n: j.n, kind: 'page', result: 'skip', why });
            else if (!why) have.set(pageNo(f), f);
            else { as.set(pageNo(f), why.name); have.set(pageNo(why.name), why.name); log.warn('report_papers', { n: j.n, kind: 'page', result: 'renamed' }); }
        }
        const files = (p) => { const l = p.pages.map((i) => as.get(i) || have.get(i)).filter(Boolean); return l.length ? l : Array.from(have.values()); };
        // every answer about this photo so far, by the job's n: he may reply to an old one
        const was = mine.length ? Array.from(new Set([].concat(...mine.map((x) => (Array.isArray(x.was) ? x.was : []).concat(x.last))))).filter((n) => isN(n) && n !== j.root).slice(-WAS_KEEP) : undefined;
        const list = paired(j.result.map((paper, i) => ({
            id: null, n: j.root, k: i + 1, last: j.n, car: mine.length ? mine[0].car : null, at: first.at, note: !aloud ? first.note : mine.length ? null : root.notes[i] || null, files: files(paper), paper, re: first.re, refuel: null, cut: mine.length ? mine[0].cut : undefined,
            up: first.up || undefined, src: aloud ? 'say' : undefined, said: aloud ? (mine.length ? first.said : root.up) || undefined : undefined, fwd: (mine.length ? first.fwd : root.fwd) || undefined, was, line: (j.say && !mine.length && !i && j.line) || undefined, rev: mine.reduce((a, x) => Math.max(a, revOf(x) + 1), cfg.now())
        })), mine);
        // a paper keeps its id through a reading: the app is looking at it. And no other one ever gets it: a phone may still show the one that is gone
        const used = new Set(list.map((x) => x.old && x.old.k));
        let top = topOf(mine);
        const recs = list.map(({ rec, old }) => {
            let k = old ? old.k : ++top;
            if (k > K_MAX) for (k = 1; used.has(k) && k < K_MAX;) k++;
            used.add(k);
            const x = Object.assign(rec, { k, id: j.root + '-' + k }), own = old && heard(old, x.paper, j);
            if (old && old.ok) x.ok = old.ok;
            if (old && aloud) x.note = old.note;                      // (each has its own; that of a photo is one for all)
            // (what his words have just settled is not asked)
            const told1 = j.fix && j.worded ? x.paper.said : [];
            return wear(x, Object.assign({}, x.paper, { said: [], doubts: (x.paper.doubts || []).filter((d) => told1.indexOf(d.field) < 0) }), own);
        });
        // one that this reading does not name goes, but never with what he typed: that is nowhere else. (What of the others goes is said)
        const left = mine.filter((m) => !list.some((x) => x.old === m)), dropped = left.filter((m) => !m.mine);
        left.filter((m) => m.mine).forEach((m) => { used.add(m.k); recs.push(Object.assign({}, m, { was })); });
        recs.forEach((x) => { if (top > Math.max(...recs.map((y) => y.k))) x.top = Math.min(top, K_MAX); });
        const h = await history(), before = (await rs.papers()).papers;
        let papers = before.filter((x) => x.n !== j.root).concat(recs);
        for (const x of recs.filter(able)) papers = await attach(x, papers, h, mine);
        papers = await withCar(papers);
        const line = [await o.table(before, papers), goneText(dropped)].filter(Boolean).join('\n') || null, first1 = papers.find((x) => x.n === j.root);
        await save(line ? papers.map((x) => (x === first1 ? Object.assign({}, x, { table: line }) : x)) : papers);
    }

    /** A paper that belongs to no refuel is about the car that drove last; without a car yet, about the first that comes. */
    async function withCar(papers) {
        const car = papers.some((x) => x.car === null) ? await o.newestCar() : null;
        return car === null ? papers : papers.map((x) => (x.car === null ? Object.assign({}, x, { car }) : x));
    }

    /** One job that is read: the records, the prices, the answer. */
    async function take(j, jobs) {
        const all = await rs.papers(), mine = all.papers.filter((x) => x.n === j.root), gone = all.gone.indexOf(j.root) >= 0, id = 'paper-' + j.n, now = cfg.now();
        let words = null, result = 'saved';
        if (j.del) {
            // (the bridge may have forgotten the job of a correction whose answer he replied to, and give its n for the photo's)
            const of = mine.length ? null : all.papers.find((x) => x.last === j.root || (x.was || []).indexOf(j.root) >= 0), root = of ? of.n : j.root;
            const there = gone || mine.length > 0 || !!of || jobs.some((x) => x.n === root) || (await rs.pageNames()).some((f) => parseInt(f, 10) === root), rest = all.papers.filter((x) => x.n !== root);
            const line = gone ? null : await o.table(all.papers, rest);
            if (!gone && there) await save(rest, [root]);
            await follow();
            await tidy();
            words = there ? 'Удалил' + (line ? '\n' + line : '') : NOT_THERE;
            result = there ? 'deleted' : 'gone';
        } else if (gone) {
            words = 'Этот документ уже удалён. Если он нужен, пришлите фото ещё раз';
            result = 'gone';
        } else if (j.fix && j.k !== null && mine.length && !mine.some((x) => x.k === j.k)) result = 'gone';      // the paper of these words or pages is deleted: they are about no other one
        else if (mine.some((x) => x.last > j.n)) result = 'late';                     // a later correction is here already
        else if (!j.result.length) result = 'empty';
        else {
            if (!mine.some((x) => x.last === j.n)) await record(j, jobs, mine);
            await follow();
            const list = [];
            for (const v of await looks(j.root)) list.push(v.refuel && v.f ? Object.assign(v, { tz: await tzOf(v.h, v.f) }) : v);
            const line = list.map((v) => v.x.table).find((x) => typeof x === 'string');
            if (list.length) words = text.paperMessage(list, { multi: o.multi(), table: line });
        }
        // (what came from the phone app, a paper or a correction, is looked over there: the chat hears nothing of it)
        if (words !== null && !j.up && !(lost && now - j.done > DAY) && !(await rs.inQueue(id)) && !(await o.sent()).some((x) => x.id === id)) {
            await rs.enqueue({ id, kind: 'paper', text: (j.more && result === 'saved' ? ADDED + '\n' : '') + words, silent: false, created: now });
        }
        log.info('report_papers', { n: j.n, result, kind: j.say ? 'say' : j.more ? 'added' : j.fix ? 'correction' : 'photo' });
    }

    /** Nothing is left to do about this job. */
    const settled = (all, done, j) => j.n <= all.seen || done.indexOf(j.n) >= 0 || j.state === 'failed' || (all.gone.indexOf(j.root) >= 0 && (!j.fix || j.state === 'new'));

    /** Notes a job as done (n; none: only what the file says), and how far everything is. */
    async function mark(jobs, n) {
        const all = await rs.papers(), done = all.done.concat(n === undefined ? [] : [n]), left = jobs.find((j) => !settled(all, done, j));
        const seen = jobs.filter((j) => !left || j.n < left.n).reduce((a, j) => Math.max(a, j.n), all.seen);
        const next = { seen, done: done.filter((x) => x > seen && jobs.some((j) => j.n === x)) };
        if (next.seen !== all.seen || next.done.join() !== all.done.join()) await rs.savePapers(Object.assign({}, all, next));
    }

    const failure = (e, n) => log.warn('report_papers', Object.assign({ result: 'error', reason: e.code || 'error' }, n ? { n } : {}));
    /** The hand-overs of the phone app's papers (report_uploads.js): a failure there holds no job up. */
    const uploads = async (fn, arg) => { try { if (fn) await fn(arg); } catch (e) { log.warn('report_papers', { kind: 'upload', result: 'error', reason: e.code || 'error' }); } };

    async function jobs() {
        const key = await rs.lookTgPapers();
        if (key !== null && memo && memo.key === key) return memo.v;
        // (no file at all is a list without jobs; anything else in its place, or a file that does not open, says nothing)
        const r = await rs.readTgPapers(), ok = !r.why || r.why === 'missing', v = { list: ok ? jobsOf(r.value, cfg.now()) : [], ok };
        memo = ok && key !== null ? { key, v } : null;
        return v;
    }

    /**
     * What came by the chat and could not be read goes into papers/unread as the app's does (report_uploads.js handed), his words with it: it lies there until he
     * deletes it, and only then may the bridge let go of its own (`kept` of in/papers.json). One that was read in the end is the paper's. -> all were done
     */
    async function aside(jobs) {
        const { papers, gone } = await rs.papers(), is = (n) => papers.some((x) => x.n === n), list = jobs.filter((j) => j.state === 'failed' && !j.up && !j.say && !j.del), safe = [];
        let all = true;
        const have = await rs.unreadHas(true);
        for (const j of list) {
            if (gone.indexOf(j.n) >= 0 || gone.indexOf(j.root) >= 0) continue;
            try {
                if (!is(j.n) && !have.has(j.n)) {
                    const info = { up: null, at: j.at, why: j.why, note: j.note, of: j.fix ? j.root : null };
                    if (!(await rs.chatAside(j.n, info, j.pages)) && j.note) await rs.saidAside(j.n, Object.assign(info, { said: true }));
                } else if (is(j.n) && have.has(j.n)) {
                    const mine = await rs.pageNames(), x = (await rs.unread()).find((y) => y.n === j.n);
                    if (!x || x.pages.every((f) => mine.indexOf(f) >= 0)) await rs.dropUnread(j.n);
                }
                safe.push(j.n);
            } catch (e) { all = false; failure(e, j.n); }
        }
        kept = safe;
        return all;
    }

    async function step() {
        if (!o.ready()) return;
        const key = await rs.lookTgPapers(), look = key !== null && (key !== tried || open);
        if (look) { tried = key; open = true; }
        try {
            if (!begun) {
                lost = !!(await rs.papers()).lost;
                await tidy();
                begun = true;
            }
            if (look) {
                const r = await rs.readTgPapers();
                if (r.why) log.warn('report_papers', { result: 'error', reason: r.why });
                const jobs = jobsOf(r.value, cfg.now());
                let left = /^E/.test(r.why || '');                      // it may be readable later
                await uploads(o.handed, jobs);                          // what was said, and what could not be read
                for (const j of jobs) {
                    const all = await rs.papers();
                    if (j.state !== 'read' || settled(all, all.done, j)) continue;
                    // one that cannot be done now does not hold the others up
                    try { await take(j, jobs); await mark(jobs, j.n); } catch (e) { left = true; failure(e, j.n); }
                }
                if (jobs.length) await mark(jobs);
                await uploads(o.handed, jobs);                          // what is filed now: only then ours go
                if (!r.why && !(await aside(jobs))) left = true;
                open = left;
                if (!left) lost = false;
            }
            await tell();
        } catch (e) { failure(e); }
    }

    async function sweep() {
        if (!o.ready()) return;
        await step();
        await uploads(o.old);
        try {
            const all = await rs.papers(), now = cfg.now(), open1 = all.papers.filter((x) => waits(x, now)).sort((a, b) => (a.paper.date === null) - (b.paper.date === null));
            let papers = all.papers;
            if (open1.length) {
                const h = await history();
                for (const x of open1) papers = await attach(x, papers, h);
            }
            papers = await withCar(papers);
            if (papers.some((x) => x.line && now - revOf(x) > DAY)) papers = papers.map((x) => (now - revOf(x) > DAY ? mute(x) : x));
            if (papers !== all.papers) await save(papers);
            if (stale || papers.some((x) => x.refuel)) await follow();
        } catch (e) { failure(e); }
    }

    /**
     * A paper from the app that is no record: one that could not be read, or that nobody has read yet. id: '<n>-<k>' by its job, or the phone's own id of the upload
     * (its row in `waiting`). Not something said, nor a correction that waits: those are about a paper that stands.
     */
    async function removeUnread(id, all) {
        const up = UP_RE.test(id) ? id : null, n = up ? null : parseInt(id, 10), r = await jobs(), is = (x) => (up ? x.up === up : x.n === n);
        const j = r.list.find(is), kept = (await rs.unread()).find(is), of = j ? j.n : kept ? kept.n : null;
        if (all.papers.some((x) => x.n === (of || n) || (up && x.up === up)) || (j && !kept && (j.say || !j.up || j.state === 'read' || (j.state === 'new' && j.fix)))) return { code: 'nopaper', table: null };
        if (!of) {
            if (!r.ok) return { code: 'error', table: null };                      // (it may be there: nothing is said of it now)
            return { code: up && o.dropUp && await o.dropUp(up) ? 'deleted' : 'nopaper', table: null };
        }
        if (all.gone.indexOf(of) < 0) await save(all.papers, [of]);
        log.info('report_papers', { n: of, kind: 'site', result: 'deleted' });
        // (as below: it is written down as deleted, a sweep or the next start does the rest)
        if (j && j.up && o.dropUp) await uploads(o.dropUp, j.up);
        try { await tidy(); await tell(); } catch (e) { failure(e); }
        return { code: 'deleted', table: null };
    }

    async function remove(id) {
        let one = null, table = null, left = 0;
        try {
            const all = await rs.papers(), x = all.papers.find((y) => y.id === id);
            if (!x) return await removeUnread(id, all);
            // the bridge has the whole photo read again for a correction: the others of the photo remember this one
            const rest = all.papers.filter((y) => y !== x).map((y) => (y.n === x.n ? Object.assign({}, mute(y), { cut: (y.cut || []).concat(faceOf(readOf(x))), top: Math.max(topOf([y]), topOf([x])) }) : y)), last = !rest.some((y) => y.n === x.n);
            table = await o.table(all.papers, rest);
            await save(rest, last ? [x.n] : []);
            one = { n: x.n, k: last ? null : x.k };
            left = x.files.length ? rest.filter((y) => y.n === x.n && y.files.some((f) => x.files.indexOf(f) >= 0)).length : 0;
            log.info('report_papers', { n: x.n, kind: 'site', result: 'deleted' });
        } catch (e) { failure(e); return { code: 'error', table: null }; }
        // it is deleted; what is left of this a sweep or the next start does
        await uploads(o.forget, one);
        await rs.forgetPaper(id).catch(failure);
        try { await follow(); await tidy(); await tell(); } catch (e) { failure(e); }
        return { code: 'deleted', table, left };
    }

    /* ---------------- looked over in the app ---------------- */

    async function recent() {
        return (await rs.papers()).papers.filter((x) => typeof x.paper.cur === 'string').sort((a, b) => b.at - a.at || b.n - a.n || b.k - a.k).slice(0, 5).map((x) => x.paper.cur);
    }

    async function paperAt(id) {
        const x = (await rs.papers()).papers.find((y) => y.id === id);
        return x ? { n: x.n, k: x.k, said: x.src === 'say', pages: (await rs.pageNames()).filter((f) => parseInt(f, 10) === x.n).length } : null;
    }

    async function edit(id, rev, set) {
        const all = await rs.papers(), now = cfg.now(), x = all.papers.find((y) => y.id === id);
        if (!x) return 'nopaper';
        const got = Paper.typed(set, x.paper, now), keys = Object.keys(got.set || {});
        // the answer to this very request got lost: it is done
        if (got.set && x.mine && keys.every((k) => Paper.has(x.mine, k) && Paper.same(x.mine[k], got.set[k]))) return 'saved';
        if (rev !== revOf(x)) return 'changed';
        if (!got.set) return got;
        const own = { mine: Object.assign({}, x.mine, got.set), mineAt: Object.assign({}, x.mineAt), asRead: (x.asRead || []).slice(), from: x.from };
        keys.forEach((k) => {
            own.mineAt[k] = now;
            // (a later reading repeats what he typed: a value that he leaves alone stays what it was)
            if (Paper.has(x.mine, k) && Paper.same(x.mine[k], got.set[k])) return;
            const was = k === 'cur' ? readOf(x).cur || cfg.currency : under(x, k);
            own.asRead = own.asRead.filter((y) => y !== k).concat(Paper.same(was, got.set[k]) ? k : []);
        });
        let y = Object.assign(wear(mute(x), readOf(x), own), { rev: Math.max(now, revOf(x) + 1) }), papers = all.papers.map((z) => (z === x ? y : z.n === x.n ? mute(z) : z));
        // what a refuel is found by has changed: it is looked for anew, as after a correction
        const place1 = (p) => JSON.stringify([p.kind, p.date, p.time, p.fuel && [p.fuel.litres, p.fuel.perL === null]]);
        if (place1(x.paper) !== place1(y.paper)) {
            y = Object.assign(y, { refuel: null });
            if (able(y)) papers = await attach(y, papers, await history(), [x]);
        }
        const line = await o.table(all.papers, papers);
        await save(papers.map((z) => (z.id === id && (line || z.table) ? Object.assign({}, z, { table: line || undefined }) : z)), null, true);
        log.info('report_papers', { n: x.n, kind: 'edit', result: 'saved' });
        // it is saved; what is left of this a sweep does
        try { await follow(); await tell(); } catch (e) { failure(e); }
        return 'saved';
    }

    async function confirm(ids, revs) {
        const now = cfg.now(), want = new Set(ids), same = (x) => !Paper.has(revs, x.id) || revs[x.id] === revOf(x);
        const list = (await looks()).filter((v) => want.has(v.x.id) && same(v.x)), all = await rs.papers(), keys = new Map();
        list.forEach((v) => {
            const had = X.confirmed(v.x), here = [].concat(...text.concerns(v).map((c) => c.keys));
            keys.set(v.x.id, had.filter((k) => here.indexOf(k) < 0).concat(here).slice(-OK_KEYS));
        });
        if (!keys.size) return;
        await rs.savePapers(Object.assign({}, all, { papers: all.papers.map((x) => (keys.has(x.id) ? Object.assign({}, mute(x), { ok: { at: now, keys: keys.get(x.id) } }) : x)) }));
        log.info('report_papers', { n: keys.size, kind: 'ok', result: 'saved' });
    }

    /* ---------------- what the message and the pages show ---------------- */

    /**
     * The records (of one photo: n) with what the car's history says of them: { x: the record, cur, when: ms (its own time, else when it
     * was sent), odo: { km, est: not from the paper } | null, misfit: the odometer the car had then, when the paper's is no such one, byTrips: the trips tell the car's then, twin:
     * one just like it is there, refuel: { t } | null, h, f: that refuel in the history or null, price: its record while the paper's price
     * counts, typed: an answer counts, cost: report_price.js tankCost() of the tank that ended there, waiting: the refuel may still come,
     * busy: it has a paper already (one without a date waits all the same: it may be of the next refuel) }.
     */
    async function looks(n) {
        const { papers } = await rs.papers();
        if (!papers.length) return [];
        const h = await history(), on = new Map(), now = cfg.now(), out = [], prices = new Map();
        holders(papers, h).forEach((x, f) => on.set(x.id, f));
        for (const [car, c] of h) { c.dots = await dotsOf(car); prices.set(car, await rs.prices(car)); }
        const first = new Map();
        papers.forEach((x) => { if (x.paper.date !== null && x.paper.total !== null && !first.has(faceOf(x.paper))) first.set(faceOf(x.paper), x.id); });
        for (const x of papers.filter((y) => n === undefined || y.n === n)) {
            const p = x.paper, t = momentOf(p), c = h.get(x.car), dots = c && t !== null ? c.dots : [], f = on.get(x.id) || null, list = prices.get(x.car) || [];
            const near = dots.reduce((a, d) => (a && Math.abs(a[0] - t) <= Math.abs(d[0] - t) ? a : d), null), was = odoAt(dots, t);
            // (a mileage that he confirmed counts like one he typed: here, in the questions and in «Обслуживание»)
            const odd = p.odo !== null && !sureOdo(x) && near !== null && Math.abs(p.odo - near[1]) > ODD_KM + ODD_KM_DAY * Math.abs(near[0] - t) / DAY;
            const price = (x.refuel && list.find((y) => y.doc === x.id)) || null, busy = able(x) && !x.refuel && (await place(x, papers, h)).busy;
            out.push({
                x, cur: p.cur || cfg.currency, when: t === null ? x.at : t, odo: p.odo !== null ? { km: p.odo, est: false } : was !== null ? { km: was, est: true } : null,
                misfit: odd ? (was === null ? near[1] : was) : null, byTrips: was !== null, twin: first.has(faceOf(p)) && first.get(faceOf(p)) !== x.id,
                refuel: x.refuel ? { t: f ? f.t : x.refuel.t } : null, h, f, price, typed: !price && !!f && Pay.match(list, c.pool).has(f),
                cost: f && price ? Pay.tankCost(f.r.tank, Price.perLitre(price)) : null, waiting: (!busy || t === null) && waits(x, now), busy
            });
        }
        return out;
    }

    async function paid(car, trip, r) {
        const papers = (await rs.papers()).papers.filter((x) => x.refuel && x.car === car);
        if (!papers.length) return null;
        const pool = await pay.refuelsOf(car), by = Pay.match(papers.map(note), pool), same = JSON.stringify(r);
        const p = by.get(pool.find((f) => f.trip === trip && JSON.stringify(f.r) === same)), rec = p && (await rs.prices(car)).find((y) => y.doc === p.x.id);
        return rec ? { fuel: p.x.paper.fuel, rec, cost: Pay.tankCost(r.tank, Price.perLitre(rec)) } : null;
    }

    /**
     * What was done to the car, by its papers: null, or { oil, last: [...] }: each work once, by its newest paper: { code, when, odo:
     * { km, est } | null, km: driven since or null, next: { km, date } | null, left: km or null, days: till that date or null; both negative when
     * overdue }, the newest first; the engine's oil apart: it is the row of the table of the car's state (report_health.js oil()), so that the two never
     * differ. The term on an oil service is that of the next service, not of each work: only the oil has it. A paper without a date stands
     * behind every dated one (when: null), whenever it was sent.
     */
    async function service(car) {
        const mine = (await looks()).filter((v) => v.x.car === car && v.x.paper.services.length).sort((a, b) => (a.x.paper.date === null) - (b.x.paper.date === null) || b.when - a.when);
        const oil = await o.oil(car);
        if (!mine.length) return oil && { oil, last: [] };
        const dots = mine[0].h.has(car) ? mine[0].h.get(car).dots : [], top = dots.length ? dots[dots.length - 1][1] : null, by = new Map();
        mine.forEach((v) => v.x.paper.services.forEach((code) => {
            if (by.has(code)) return;
            const odo = v.misfit === null ? v.odo : { km: v.misfit, est: true }, of = v.x.paper, next = code !== 'oil' && of.services.indexOf('oil') >= 0 ? null : of.next;
            by.set(code, {
                code, when: v.x.paper.date === null ? null : v.when, odo, km: odo && top !== null && top >= odo.km ? top - odo.km : null, next, left: next && next.km !== null && top !== null ? Math.round(next.km - top) : null,
                days: next && next.date !== null ? Math.floor((text.utc(next.date, '23:59') - cfg.now()) / DAY) : null
            });
        }));
        by.delete('oil');
        return { oil, last: Array.from(by.values()) };
    }

    async function changed() {
        const key = await rs.lookTgPapers();
        return key !== null && key !== tried;
    }

    /** The papers that could not be read, for the site (report_store.js unread). */
    async function unread() {
        const { gone } = await rs.papers();
        return (await rs.unread()).filter((x) => gone.indexOf(x.n) < 0 && gone.indexOf(x.of) < 0);
    }
    /** The numbers of those he deleted. */
    const goneNow = async () => new Set((await rs.papers()).gone);

    return { goneNow, unread, changed, step, sweep, remove, edit, confirm, recent, paperAt, tell, paid, looks, service, jobs, settled: async (j) => { const all = await rs.papers(); return settled(all, all.done, j); } };
}

module.exports = { soundFile, make, jobsOf, odoAt, dotsIn, recordsOf, KEEP, revOf };
