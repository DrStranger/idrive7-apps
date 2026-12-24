'use strict';
/**
 * report_papers.js - the owner's papers (server/PAPERS.md): he sends his bot a photo of a receipt or a work order, the bridge has
 * Claude read it (tg/papers.js) and puts what it says into tg/out/papers.json; this module takes it over: the pages into
 * papers/files, a record per paper into papers/index.json, a fuel paper to its refuel and its price into
 * reports/<car>/prices.json, the answer paper-<n> into the queue. A paper's shape is paper.js's, the texts are report_text.js's.
 * A paper sent from the phone app (APP.md «Sending a paper», report_uploads.js) is a job like a photo's, with `up`: the id the phone gave
 * it; its answer begins «📱 Из приложения», so that a paper nobody sent in the chat is seen there.
 *
 *   const Papers = require('./report_papers');
 *   Papers.jobsOf(file, now)       the usable jobs of a tg/out/papers.json (another process wrote it), by n; of an app paper also up, why
 *                                  (the bridge's code of what it waits for or why it failed), named (every page has its name: the
 *                                  bridge has its own copies), count (its pages)
 *   Papers.odoAt(dots, t)          the odometer at a time, by the ends of the trips around it ([[ms, km]] by time), or null
 *   const papers = Papers.make({ cfg, log, rs, text, pay, multi, sent, newestCar, ready, unsettled, handed, old });
 *                                    unsettled: report_web.js's; handed(jobs), old(): report_uploads.js's, at every look and every sweep
 *   await papers.changed()         a cheap look (lstat): is there a papers.json that was not looked at yet
 *   await papers.step()            its new jobs, one by one. Never rejects. In the queue of report_web.js, as pay.step(); so are:
 *   await papers.sweep()             step(), then the fuel papers without a refuel once more. Never rejects
 *   await papers.remove(id)          the owner's «Удалить» -> 'deleted' | 'nopaper' | 'error'
 *   await papers.paid(car, trip, r)  what a paper says of a refuel, for the refuel's message: { fuel, rec, cost } or null
 *   await papers.looks()             every record as the page shows it, with what the car's history says of it
 *   await papers.service(car)        what was done to the car last
 *   await papers.jobs()              { list, ok }: the bridge's jobs as they are now, read again only when the file is another one; ok
 *                                    false: the file is there and cannot be read now (then nobody may conclude anything from the list)
 *   await papers.settled(j)          nothing is left to do about this job
 *
 * A record: { id: '<n>-<k>', n: the photo's job, k: 1.., last: the job it comes from (a correction's is later), car, at, note, files, paper,
 * re: the message it was a reply to, refuel: { odo, lo, t } | null, cut?: the faces of the photo's papers that he deleted one by one }.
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
const Pay = require('./report_price');
const { PAGE_RE, UP_RE } = require('./report_store');

const HOUR = 3600000, DAY = 86400000;
const KEEP = 2000;              // records kept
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
const FROM_APP = '📱 Из приложения';
const ADDED = '📎 Добавил к тому же документу';        // a photo or a file sent as a reply to a paper (tg/papers.js homeOf)
const isNum = (v) => typeof v === 'number' && isFinite(v);
const isN = (v) => Number.isSafeInteger(v) && v > 0 && v < N_MAX;

function jobsOf(file, now) {
    const out = new Map(), list = (v, max) => (Array.isArray(v) ? v.slice(0, max) : []);
    list(file && file.papers, Infinity).slice(-FILE_KEEP).forEach((j) => {
        if (!j || typeof j !== 'object' || !isN(j.n) || !isNum(j.at) || !(j.at > 0 && j.at < N_MAX) || out.has(j.n) || ['new', 'read', 'failed'].indexOf(j.state) < 0) return;
        const of = j.of === undefined ? null : j.of, del = j.del === true, raw = list(j.pages, Paper.MAX.pages);
        if (of === null ? del : !(isN(of) && of < j.n)) return;
        out.set(j.n, {
            up: typeof j.up === 'string' && UP_RE.test(j.up) ? j.up : null, why: typeof j.why === 'string' && /^[a-z]{1,12}$/.test(j.why) ? j.why : null,
            named: raw.length > 0 && raw.every((p) => !!p && typeof p.name === 'string' && PAGE_RE.test(p.name)), count: raw.length,
            n: j.n, root: of === null ? j.n : of, fix: of !== null, more: of !== null && raw.length > 0, del, state: j.state, at: j.at, done: isNum(j.done) ? j.done : j.at,
            note: Paper.line(j.note, 500), re: typeof j.re === 'string' && Pay.RE_RE.test(j.re) ? j.re : null,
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
    let told = null;                    // tg/in/papers.json as written last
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
        const { rows } = await rs.health(car).catch(() => ({ rows: [] }));
        return [].concat(...rows.map((r) => [[r.start, r.odo0], [r.end, r.odo1]])).filter((d) => isNum(d[0]) && isNum(d[1])).sort((a, b) => a[0] - b[0]);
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
        if (said && (x.last === x.n || t === null)) return said;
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
            const mine = papers.filter((x) => x.refuel && x.car === car).sort((a, b) => a.last - b.last);
            if (!mine.length && !(await rs.prices(car)).some((p) => p.doc)) continue;
            const was = await rs.pricesToChange(car), by = holders(papers, h);
            let next = was.map((p) => (p.doc && !alone(p) ? p.typed : p)).filter(Boolean);
            for (const x of mine) {
                const j = litreOf(x.paper), f = pool.find((y) => by.get(y) === x), old = was.find((p) => p.doc === x.id), r = f ? f.r : old || {};
                if (!j) continue;
                const typed = Pay.match(next.filter((p) => !p.doc || alone(p)), f ? pool : [x.refuel]).get(f || x.refuel);
                if (typed && (typed.n || 0) > x.last) continue;
                const rec = { id: 'paper-' + x.last, odo: x.refuel.odo, lo: x.refuel.lo, t: x.refuel.t, litres: isNum(r.litres) ? r.litres : null, more: !!r.more, value: j.value, per: j.per, cur: j.cur, at: x.at, doc: x.id };
                next = next.filter((p) => p !== typed).concat([typed ? Object.assign(rec, { typed }) : rec]);
            }
            next = Price.clean(next);
            if (JSON.stringify(next) !== JSON.stringify(was)) await rs.savePrices(car, next);
        }
        stale = false;
    }

    /* ---------------- the records ---------------- */

    /** Saves the records, the newest KEEP; roots: photos whose last record went. */
    async function save(papers, roots) {
        const all = await rs.papers(), list = papers.slice().sort((a, b) => a.n - b.n || a.k - b.k), kept = list.slice(-KEEP);
        const cut = list.slice(0, -KEEP).map((x) => x.n).filter((n, i, a) => a.indexOf(n) === i && !kept.some((x) => x.n === n));
        stale = true;
        await rs.savePapers(Object.assign({}, all, { papers: kept, gone: all.gone.concat(roots || [], cut).slice(-GONE_KEEP) }));
        if (cut.length) await tidy();
    }

    /** The pages of the deleted ones go. Only theirs: with index.json lost, the photos are all that is left. */
    async function tidy() {
        const { gone } = await rs.papers();
        if (gone.length) for (const f of await rs.pageNames()) if (gone.indexOf(parseInt(f, 10)) >= 0) await rs.dropPage(f);
    }

    /** The bridge learns what was taken over and what was deleted; nothing is written while there was never a paper. */
    async function tell() {
        const { seen, gone } = await rs.papers(), s = JSON.stringify([seen, gone]);
        if (s === told || (!seen && !gone.length)) return;
        await rs.tellPapers({ v: 1, seen, gone });
        told = s;
    }

    /**
     * The papers of a photo read again without those he deleted one by one (cut). What he kept (mine) is found first, so of two alike the
     * kept one stays, also when they come back as one (a receipt and its card slip). All of them when nothing would be left.
     */
    function uncut(recs, mine) {
        const free = recs.slice();
        const take = (face, k) => { const same = free.filter((x) => faceOf(x.paper) === face), x = same.find((y) => y.k === k) || same[0]; if (x) free.splice(free.indexOf(x), 1); return x; };
        mine.forEach((x) => take(faceOf(x.paper), x.k));
        const out = new Set((mine.length && mine[0].cut || []).map((c) => take(c)));
        const left = recs.filter((x) => !out.has(x));
        return left.length ? left : recs;
    }

    /** The records of a job, in the place of its photo's former ones, each fuel paper with its refuel. */
    async function record(j, jobs, mine) {
        const first = mine[0] || jobs.find((x) => x.n === j.root) || j, own = (f) => parseInt(f, 10) === j.root, have = new Map();
        // the photo's own pages, those added to it since, and what is here of them already
        const theirs = jobs.filter((x) => x.root === j.root && (x.n === j.root || (x.n <= j.n && x.state === 'read')));
        const names = new Set([].concat(...theirs.map((x) => x.pages), await rs.pageNames()).filter(own));
        for (const f of Array.from(names).sort((a, b) => pageNo(a) - pageNo(b))) {
            const why = await rs.takePage(f);
            if (why) log.warn('report_papers', { n: j.n, kind: 'page', result: 'skip', why });
            else have.set(pageNo(f), f);
        }
        const files = (p) => { const l = p.pages.map((i) => have.get(i)).filter(Boolean); return l.length ? l : Array.from(have.values()); };
        const recs = uncut(j.result.map((paper, i) => ({
            id: j.root + '-' + (i + 1), n: j.root, k: i + 1, last: j.n, car: mine.length ? mine[0].car : null, at: first.at, note: first.note, files: files(paper), paper, re: first.re, refuel: null, cut: mine.length ? mine[0].cut : undefined
        })), mine);
        const h = await history();
        let papers = (await rs.papers()).papers.filter((x) => x.n !== j.root).concat(recs);
        for (const x of recs.filter(able)) papers = await attach(x, papers, h, mine);
        await save(await withCar(papers));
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
            const of = mine.length ? null : all.papers.find((x) => x.last === j.root), root = of ? of.n : j.root;
            if (!gone) await save(all.papers.filter((x) => x.n !== root), [root]);
            await follow();
            await tidy();
            words = 'Удалил';
            result = 'deleted';
        } else if (gone) {
            words = 'Этот документ уже удалён. Если он нужен, пришлите фото ещё раз';
            result = 'gone';
        } else if (mine.some((x) => x.last > j.n)) result = 'late';                    // a later correction is here already
        else if (!j.result.length) result = 'empty';
        else {
            if (!mine.some((x) => x.last === j.n)) await record(j, jobs, mine);
            await follow();
            const list = [];
            for (const v of await looks(j.root)) list.push(v.refuel && v.f ? Object.assign(v, { tz: await tzOf(v.h, v.f) }) : v);
            if (list.length) words = text.paperMessage(list, { multi: o.multi() });
        }
        if (words !== null && !(lost && now - j.done > DAY) && !(await rs.inQueue(id)) && !(await o.sent()).some((x) => x.id === id)) {
            // (a paper from the phone app was never in the chat: its answer says where it came from; a correction is his own reply)
            await rs.enqueue({ id, kind: 'paper', text: (j.up && !j.fix ? FROM_APP + '\n' : j.more && result === 'saved' ? ADDED + '\n' : '') + words, silent: false, created: now });
        }
        log.info('report_papers', { n: j.n, result, kind: j.more ? 'added' : j.fix ? 'correction' : 'photo' });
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
                await uploads(o.handed, jobs);                          // first: the bridge has its copies, ours go
                for (const j of jobs) {
                    const all = await rs.papers();
                    if (j.state !== 'read' || settled(all, all.done, j)) continue;
                    // one that cannot be done now does not hold the others up
                    try { await take(j, jobs); await mark(jobs, j.n); } catch (e) { left = true; failure(e, j.n); }
                }
                if (jobs.length) await mark(jobs);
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
            if (papers !== all.papers) await save(papers);
            if (stale || papers.some((x) => x.refuel)) await follow();
        } catch (e) { failure(e); }
    }

    async function remove(id) {
        try {
            const all = await rs.papers(), x = all.papers.find((y) => y.id === id);
            if (!x) return 'nopaper';
            // the bridge has the whole photo read again for a correction: the others of the photo remember this one
            const rest = all.papers.filter((y) => y !== x).map((y) => (y.n === x.n ? Object.assign({}, y, { cut: (y.cut || []).concat(faceOf(x.paper)) }) : y));
            await save(rest, rest.some((y) => y.n === x.n) ? [] : [x.n]);
            log.info('report_papers', { n: x.n, kind: 'site', result: 'deleted' });
        } catch (e) { failure(e); return 'error'; }
        // it is deleted; what is left of this a sweep or the next start does
        try { await follow(); await tidy(); await tell(); } catch (e) { failure(e); }
        return 'deleted';
    }

    /* ---------------- what the message and the pages show ---------------- */

    /**
     * The records (of one photo: n) with what the car's history says of them: { x: the record, cur, when: ms (its own time, else when it
     * was sent), odo: { km, est: not from the paper } | null, misfit: the odometer the car had then, when the paper's is no such one, twin:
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
            const odd = p.odo !== null && near !== null && Math.abs(p.odo - near[1]) > ODD_KM + ODD_KM_DAY * Math.abs(near[0] - t) / DAY;
            const price = (x.refuel && list.find((y) => y.doc === x.id)) || null, busy = able(x) && !x.refuel && (await place(x, papers, h)).busy;
            out.push({
                x, cur: p.cur || cfg.currency, when: t === null ? x.at : t, odo: p.odo !== null ? { km: p.odo, est: false } : was !== null ? { km: was, est: true } : null,
                misfit: odd ? (was === null ? near[1] : was) : null, twin: first.has(faceOf(p)) && first.get(faceOf(p)) !== x.id,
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
     * overdue }, the newest first; the engine's oil apart. The term on an oil service is that of the next service, not of each work: only the
     * oil has it. A paper without a date stands behind every dated one (when: null), whenever it was sent.
     */
    async function service(car) {
        const mine = (await looks()).filter((v) => v.x.car === car && v.x.paper.services.length).sort((a, b) => (a.x.paper.date === null) - (b.x.paper.date === null) || b.when - a.when);
        if (!mine.length) return null;
        const dots = mine[0].h.has(car) ? mine[0].h.get(car).dots : [], top = dots.length ? dots[dots.length - 1][1] : null, by = new Map();
        mine.forEach((v) => v.x.paper.services.forEach((code) => {
            if (by.has(code)) return;
            const odo = v.misfit === null ? v.odo : { km: v.misfit, est: true }, of = v.x.paper, next = code !== 'oil' && of.services.indexOf('oil') >= 0 ? null : of.next;
            by.set(code, {
                code, when: v.x.paper.date === null ? null : v.when, odo, km: odo && top !== null && top >= odo.km ? top - odo.km : null, next, left: next && next.km !== null && top !== null ? Math.round(next.km - top) : null,
                days: next && next.date !== null ? Math.floor((text.utc(next.date, '23:59') - cfg.now()) / DAY) : null
            });
        }));
        const oil = by.get('oil') || null;
        by.delete('oil');
        return { oil, last: Array.from(by.values()) };
    }

    async function changed() {
        const key = await rs.lookTgPapers();
        return key !== null && key !== tried;
    }

    return { changed, step, sweep, remove, paid, looks, service, jobs, settled: async (j) => { const all = await rs.papers(); return settled(all, all.done, j); } };
}

module.exports = { make, jobsOf, odoAt, KEEP, FROM_APP };
