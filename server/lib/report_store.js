'use strict';
/**
 * report_store.js - the receiver's files of the trip reports and its side of the Telegram bridge (server/REPORTS.md
 * "Files"). Everything atomic (files.js writeAtomic through report_io.js: tmp -> fsync -> rename), folders 0700:
 *
 *   reports/<car>/index.json        { v, trips: { <trip>: { basis, at, queued, sort, start, runs, ... } }, tg_sum?, copies? }   (no report read at start)
 *                                   copies: { <trip>: { basis, queued, tg_* } }: what was told of a trip before it was found to be a copy (report_web.js setAside)
 *   reports/<car>/<trip>.json       one trip's report
 *   reports/<car>/records.json      derived from index.json at every change
 *   reports/<car>/tyres.json        the last 20 trips with tyre data: [{ trip, sort, med, delta }]
 *   reports/<car>/health.<year>.json   the rows of its trips before those (older.js), which no page counts with
 *   reports/<car>/health.json       the car's history, the newest 1000 trips (car_health.js rowOf): the pressures at 20 °C, the odometer
 *                                   and the fuel level at both ends; a trip deleted from the server keeps its row. Lost or
 *                                   broken: made again from the reports (health() below), the broken one kept as health.json.bad
 *   reports/<car>/wheels.json       { v, marks: [{ at, set }], todo? }: the owner's «Сменил колёса» (car_health.js marks); todo: the reports
 *                                   from this place on are still to be corrected for the last press (report_web.js correctWheels)
 *   reports/<car>/state.json        the state at the end of the car's latest trip (by time)
 *   reports/<car>/prices.json       what the owner paid for the refuels (fuel_price.js: a record), the newest 500, those before them in prices.<year>.json (older.js); a broken one is kept as prices.json.bad
 *   reports/prices_seen.json        { v, n }: the last answer of tg/out/prices.json that was done (report_price.js)
 *   reports/bmw_said.json           what Telegram was told of the car by BMW's data (report_bmw.js): a file, a folder here would be taken for a car
 *   reports/bmw_car.json            { v, mark, car }: which of the cars is the one that BMW's data is of (report_bmw.js whose())
 *   reports/bmw_faults.json         since when each entry of the car's fault memory is there (faults.js)
 *   faults/<car>.json               the same as the car itself read it, and what it cleared (faults_car.js); not under reports/: a file there would do, a folder is taken for a car
 *   reports/tmp/                    tmp of everything the receiver writes here, in data/papers AND in data/tg (see below)
 *   papers/index.json               { v, seen, done, gone, papers }: the owner's receipts and work orders (report_papers.js); a broken one is
 *                                   kept as index.json.bad. Not under reports/ or cars/: no listing takes this folder for a car
 *   papers/files/<n>-<i>.<ext>      our copies of their pages
 *   papers/unread/<n>-<i>.<jpg|pdf|...> the pages of a paper that could not be read, by its job's n, and <n>.json { v, n, up (one from the phone app), at, why, note, of }: put here
 *                                   from tg/in/up before the hand-over goes; until he deletes it (report_uploads.js)
 *   papers/marks.json               { v, cars: { <car>: marks } }: what the owner marked in the table of the car's state himself and the reminders
 *                                   that went (health.js cleanMarks); nobody can make it again: a broken one is kept as marks.json.bad (and .bad2, ...: report_io.js readOwn)
 *   papers/cards.json               { v, cars: { <car>: { n, set, revs, skip, seen } } }: what the owner said of the car himself (car_card.js cleanState);
 *                                   nobody can make it again: a broken one is kept as cards.json.bad
 *   papers/uploads.json             { v, ups: [{ id, at, say? }] }: the papers of the phone app whose hand-over was removed (report_uploads.js),
 *                                   60 days, 2000 at most (the app's words for its ids, nothing of his); a broken one is kept as uploads.json.bad. say: it was something said, set: intervals of it were written, bad: they could not be (VOICE.md)
 *   papers/me.json                  how to talk to the person and the lines that are remembered (me.js, VOICE.md); a broken one is kept as me.json.bad
 *   tg/in/control.json              { bind: { code_sha256, exp, n }, unbind_n, test_n }     the receiver writes ...
 *   tg/in/answers.json              { status, last, help, at }
 *   tg/in/papers.json               { v, seen, gone }: the photos taken over, and those the owner deleted
 *   tg/in/now.json                  { v, papers: [{ n, last, pages, note, list: [{ k, paper, typed }] }] }: how the papers stand that he changed by hand
 *                                   in the app or that a correction from there is under way for (report_papers.js tell): the bridge's former result
 *   tg/in/faults.json               { v, series, ask }: fault codes to be explained (faults.js)
 *   tg/in/cars.json                 { v, ask: [{ key, card }] }: cars whose intervals are to be asked of Claude (report_health.js; only with RECV_CLAUDE_CARS=on)
 *   tg/in/up/<id>-<i>.<jpg|pdf>     a page of a paper sent from the phone app (APP.md), as the phone sent it, 0600; the bridge only reads here
 *   tg/in/up/<id>.json              { v, id, at, note, pages: [{ ext, size }], of?, k?, said? } (v: 2 with said): written last, it is the hand-over; the receiver removes
 *                                   both once the bridge's job has the pages, the manifest first. Or something said: { v, id, at, note: null, pages: [], say:
 *                                   { text, at, tz, me, recent } }, the only file that has his words; it goes when the job is over
 *   tg/queue/<id>.json              { id, kind, text, silent, created }   ... creates; the bridge deletes after sending
 *   tg/out/*.json                   the bridge's: status, chat, sent, state, prices, papers, faults, cars (read here, never written)
 *   tg/out/papers/<n>-<i>.<ext>     the bridge's: the pages of the papers
 *
 * Why the tmp of tg/in and tg/queue is reports/tmp and not a folder in data/tg: the bridge's container has data/tg
 * mounted read-write, so a tmp folder there could be swapped for a link; reports/ is the receiver's alone. The
 * receiver sees the whole data/ as one mount, so the rename stays on one file system. Every folder written into is
 * checked to be a real folder first (tg/in and tg/in/up before every rename and unlink there); files of tg/out are read
 * without following links, at most 1 MiB (papers.json and faults.json 4 MiB, a page 15 MiB).
 *
 * One writer per file (CONTRACT §3.3): nothing here opens a file of tg/out for writing. Reads never throw.
 */
const fs = require('fs');
const fsp = fs.promises;
const path = require('path');
const crypto = require('crypto');
const IO = require('./report_io');
const Bad = require('./bad_files');
const Older = require('./older');
const Files = require('./files');
const F = require('./format');
const Health = require('./car_health');
const Me = require('./me');
const Price = require('./fuel_price');
const Card = require('./car_card');
const Table = require('./health');
const Paper = require('./paper');
const Shape = require('./shape');

const QUEUE_MAX = 50;
const QUEUE_RE = /^(trip|fuel|price|paper|sum|test|auth|bmw|health)-[A-Za-z0-9-]{1,110}\.json$/;
const OWN_MAX = 32 * 1024 * 1024;        // our own files (reports/): generous, they are ours
/** papers/index.json: nothing may be written that would be too long to read again. What he types stops sooner: a new paper always has room. */
const LIST_MAX = 28 * 1024 * 1024, EDITS_MAX = 20 * 1024 * 1024;
const CANNOT = /^(E[A-Z0-9]+|error)$/;   // readJsonEx's why: the file may be there, it just could not be read
const PAPERS_MAX = 4 * 1024 * 1024;     // the bridge's papers.json
const PAGE_MAX = 15 * 1024 * 1024;
const PAGE_RE = /^(\d{1,15})-\d{1,2}\.(jpg|png|webp|gif|pdf)$/;
const UP_RE = /^[0-9a-f]{32}$/;          // a paper of the phone app: the id the phone made
const UP_PAGE_RE = /^([0-9a-f]{32})-(\d{1,2})\.(jpg|pdf)$/, UP_SEND_RE = /^([0-9a-f]{32})\.json$/;
const UNREAD_RE = /^\d{1,15}(-\d{1,2}\.(jpg|png|webp|gif|pdf)|\.json)$/;
const UNREAD_MAX = 2000;        // papers that could not be read and lie here until he deletes them (as many as the list of the others holds): one more stays where it was handed over
const CARS_MAX = 1024 * 1024;
const UP_SEND_MAX = 64 * 1024;
/** What the bytes of a page begin with. */
const MAGIC = {
    jpg: (b) => b.toString('latin1', 0, 3) === '\xff\xd8\xff',
    png: (b) => b.toString('latin1', 0, 8) === '\x89PNG\r\n\x1a\n',
    webp: (b) => b.toString('latin1', 0, 4) === 'RIFF' && b.toString('latin1', 8, 12) === 'WEBP',
    gif: (b) => /^GIF8[79]a/.test(b.toString('latin1', 0, 6)),
    pdf: (b) => b.toString('latin1', 0, 1024).indexOf('%PDF-') >= 0
};
const isNum = (v) => typeof v === 'number' && isFinite(v);
const isN = (v) => Number.isSafeInteger(v) && v >= 0;
const UNREAD = Shape.obj({ at: Shape.time }, { up: Shape.opt(Shape.str(32, UP_RE)), why: Shape.opt(Shape.str(12, /^[a-z]{1,12}$/)), note: Shape.opt(Shape.str(4000)), of: Shape.opt(isN), said: Shape.yes });
/** papers/unread/<n>.json as upAside(), chatAside() and saidAside() write it (keep_fit.js asks too). */
const unreadSound = (v, n) => Shape.isObj(v) && v.v === 1 && v.n === n && isN(n) && UNREAD(v);
const byCar = (v) => v.v === 1 && !!v.cars && typeof v.cars === 'object' && !Array.isArray(v.cars);

class RepStore {
    /** now: the clock (ms), for the years that a car can have. log: hears of a file that was broken (report_io.js readOwn). */
    constructor(dataRoot, now, log) {
        this.now = now || Date.now;
        this.log = log || null;
        this.root = path.resolve(dataRoot);
        this.rep = path.join(this.root, 'reports');
        this.tmp = path.join(this.rep, 'tmp');
        this.tg = path.join(this.root, 'tg');
        this.tgIn = path.join(this.tg, 'in');
        this.tgOut = path.join(this.tg, 'out');
        this.queue = path.join(this.tg, 'queue');
        this.pap = path.join(this.root, 'papers');
        this.pages = path.join(this.pap, 'files');
        this.unreadDir = path.join(this.pap, 'unread');
        this.tgUp = path.join(this.tgIn, 'up');
        this.upSeq = 0;
        this.paps = null;               // papers/index.json (cached; written through)
        this.papSize = 0;               // its bytes, once written or read
        this.mrk = null;                // papers/marks.json: Map(car -> marks) (cached; written through)
        this.crd = null;                // papers/cards.json: Map(car -> his values) (cached; written through)
        this.papersMax = { all: LIST_MAX, edit: EDITS_MAX };
        this.idx = new Map();           // car -> index object (cached; written through)
        this.unsaved = new Set();       // the cars whose index is not on the disk as it is here
        this.papFull = false;           // the last paper did not fit into the list any more
        this.cleared = false;
    }

    /**
     * The folders (0700): reports/, reports/tmp/ (emptied once), tg/{in,out,queue}, tg/in/up. -> { rep, tg, why, dir } (true
     * when usable; why: the error code of the first failure, dir: which).
     */
    async ensure() {
        let why = null, dir = null, rep = false, tg = false;
        try {
            await IO.ensureDir(this.rep);
            if (!this.cleared) { await IO.clearTmp(this.tmp); this.cleared = true; } else await IO.ensureDir(this.tmp);
            await fsp.access(this.tmp, fs.constants.W_OK);
            rep = true;
        } catch (e) { why = e.code || 'error'; dir = 'reports'; }
        try {
            for (const d of [this.tgIn, this.tgOut, this.queue, this.tgUp]) await IO.ensureDir(d);
            await fsp.access(this.tgIn, fs.constants.W_OK);
            await fsp.access(this.tgUp, fs.constants.W_OK);
            await fsp.access(this.queue, fs.constants.W_OK);
            tg = rep;
        } catch (e) { if (!why) { why = e.code || 'error'; dir = 'tg'; } }
        return { rep, tg, why, dir };
    }

    carDir(car) { return path.join(this.rep, car); }

    async write(file, obj) {
        await IO.ensureDir(path.dirname(file));
        await IO.writeJson(file, obj, this.tmp);
    }

    /** One of his files before it is changed (report_io.js readOwn): the value, or null: none, or a broken one, which is kept beside. Rejects when it cannot be read now. */
    async own(file, fits) { return (await IO.readOwn(file, { max: OWN_MAX, fits, log: this.log })).value; }

    /* ---------------- reports ---------------- */

    /** The car's index (cached). Rejects when it is there but cannot be read now: it alone knows the trips that are gone and what was told of them. */
    async index(car) {
        if (this.idx.has(car)) return this.idx.get(car);
        const ix = await this.own(path.join(this.carDir(car), 'index.json'), (v) => v.v === 1 && !!v.trips && typeof v.trips === 'object');
        if (!this.idx.has(car)) this.idx.set(car, ix || { v: 1, trips: {} });
        return this.idx.get(car);
    }

    async saveIndex(car) {
        const ix = await this.index(car);
        this.unsaved.add(car);
        await this.write(path.join(this.carDir(car), 'index.json'), ix);
        this.unsaved.delete(car);
    }

    readReport(car, trip) {
        if (!F.CAR_RE.test(car) || !F.isTrip(trip)) return Promise.resolve(null);
        return IO.readJson(path.join(this.carDir(car), trip + '.json'), OWN_MAX);
    }
    /** Rejects for a trip that has the name of one of the car's own files (format.js isTrip): one that came in before such names were refused. */
    writeReport(car, trip, r) {
        if (!F.isTrip(trip)) return Promise.reject(Object.assign(new Error('no name of a report'), { code: 'trip_name' }));
        return this.write(path.join(this.carDir(car), trip + '.json'), r);
    }
    /** A report that is one no more. Never rejects: without its entry in the index nothing shows it. */
    async dropReport(car, trip) { if (F.CAR_RE.test(car) && F.isTrip(trip)) await fsp.unlink(path.join(this.carDir(car), trip + '.json')).catch(() => {}); }

    async tyres(car) {
        const t = await this.own(path.join(this.carDir(car), 'tyres.json'), (v) => Array.isArray(v.trips));
        return t ? t.trips.filter((h) => h && typeof h.trip === 'string' && isNum(h.sort)) : [];
    }
    saveTyres(car, list) { return this.write(path.join(this.carDir(car), 'tyres.json'), { v: 1, trips: list }); }

    /**
     * The car's history (car_health.js), by time. -> { rows, why }: why null, or why the rows had to be made again from the
     * reports ('missing' while reports have rows, 'broken', 'too_big', ...): the next save would else leave one row of
     * all, for good (index.json marks those trips done). Rejects when a file is there but cannot be read now (EACCES, EIO,
     * EMFILE): nothing may be written over it then.
     */
    async health(car) {
        const r = await IO.readJsonEx(path.join(this.carDir(car), 'health.json'), OWN_MAX);
        const good = r.why === null && !!r.value && r.value.v === 1 && Array.isArray(r.value.trips);
        if (good) return { rows: Health.clean(r.value.trips), why: null };
        const why = r.why || 'broken';
        if (CANNOT.test(why)) throw Object.assign(new Error('health.json: ' + why), { code: why });
        const ix = await this.index(car);
        const ids = Object.keys(ix.trips).filter((id) => { const b = ix.trips[id].basis; return !!b && b.calc >= Health.CALC && F.isTrip(id); })
            .sort((a, b) => (ix.trips[a].sort || 0) - (ix.trips[b].sort || 0)).slice(-Health.TH.keep);
        const rows = [];
        for (const id of ids) {
            const x = await IO.readJsonEx(path.join(this.carDir(car), id + '.json'), OWN_MAX);
            if (x.why && CANNOT.test(x.why)) throw Object.assign(new Error('report: ' + x.why), { code: x.why });
            if (x.value && x.value.health) rows.push(Health.rowOf(id, ix.trips[id].sort || 0, x.value.start, x.value.end, x.value.health));
        }
        return { rows: Health.clean(rows), why: why === 'missing' && !ids.length ? null : why };
    }
    /** Which health.json it is, without opening it, as lookOut(); null: none, or no plain file. */
    async lookHealth(car) {
        const st = await fsp.lstat(path.join(this.carDir(car), 'health.json')).catch(() => null);
        return st && st.isFile() ? [st.ino, st.size, st.mtimeMs].join() : null;
    }
    saveHealth(car, rows) { return this.write(path.join(this.carDir(car), 'health.json'), { v: 1, trips: rows }); }
    /**
     * The history with the row of `trip` in it. When it is full its oldest rows move into the file of their year (older.js), a hundred at a time, and a trip from before
     * all that is kept here goes there at once: nothing is dropped. Rejects before anything of the list went.
     */
    async growHealth(car, rows, trip) {
        const dir = this.carDir(car), past = rows.length > 1 && rows[0].trip === trip && await Older.any(dir, 'health'), n = past ? 1 : rows.length > Health.TH.keep ? rows.length - Health.TH.keep + 100 : 0;
        const o = this.older();
        if (n) { await IO.ensureDir(dir); await Older.put(dir, 'health', rows.slice(0, n), o); }
        await this.saveHealth(car, rows.slice(n));
    }
    older() { return { year: (r) => (isNum(r.start) ? r.start : r.sort), key: (r) => r.trip, tmp: this.tmp, log: this.log }; }
    /** A trip that is no trip of its own any more: its row in the years. */
    async dropOlder(car, trip) { if (await Older.any(this.carDir(car), 'health')) await Older.drop(this.carDir(car), 'health', (r) => r.trip === trip, this.older()); }
    /** Which lists of the car have rows in the files of their years: { trips, faults }. */
    async olderOf(car) {
        return { trips: await Older.any(this.carDir(car), 'health'), faults: await Older.any(path.join(this.root, 'faults'), car) || await Older.any(this.rep, 'bmw_faults') };
    }
    /** Keeps a broken health.json aside. Rejects when it stays where it is. */
    setHealthAside(car) { return IO.putAside(path.join(this.carDir(car), 'health.json')); }

    /** The changes of the wheels: { marks, todo: ms | null }. Rejects when the file is there but cannot be read now, as health(). */
    async wheels(car) {
        const w = await this.own(path.join(this.carDir(car), 'wheels.json'), (v) => v.v === 1 && Array.isArray(v.marks)) || {};
        return { marks: Health.marks(w.marks), todo: isNum(w.todo) ? w.todo : null };
    }
    saveWheels(car, marks, todo) { return this.write(path.join(this.carDir(car), 'wheels.json'), Object.assign({ v: 1, marks }, isNum(todo) ? { todo } : {})); }

    readRecords(car) { return IO.readJson(path.join(this.carDir(car), 'records.json'), OWN_MAX); }
    saveRecords(car, rec) { return this.write(path.join(this.carDir(car), 'records.json'), rec); }

    readState(car) { return IO.readJson(path.join(this.carDir(car), 'state.json'), OWN_MAX); }
    saveState(car, st) { return this.write(path.join(this.carDir(car), 'state.json'), st); }

    /** What the owner paid for the refuels, by time (fuel_price.js). */
    async prices(car) {
        const p = await IO.readJson(path.join(this.carDir(car), 'prices.json'), OWN_MAX);
        return Price.clean(p && p.prices);
    }
    /** The oldest of more than Price.KEEP go into the file of their year first (older.js). was: what the list holds now: the same again is not written. */
    async savePrices(car, list, was) {
        const dir = this.carDir(car), over = Math.max(0, list.length - Price.KEEP), rest = list.slice(over);
        if (over) { await IO.ensureDir(dir); await Older.put(dir, 'prices', list.slice(0, over), this.olderPrices()); }
        if (!was || JSON.stringify(rest) !== JSON.stringify(was)) await this.write(path.join(dir, 'prices.json'), { v: 1, prices: rest });
    }
    olderPrices() {
        return {
            year: (p) => (isNum(p.t) ? p.t : p.at), key: (p) => (p.doc ? 'paper ' + p.doc : 'said ' + p.n + ' ' + p.id), tmp: this.tmp, log: this.log,
            merge: (old, p) => (old.typed && !p.typed ? Object.assign({}, p, { typed: old.typed }) : p)          // (the price he had typed lies inside the paper's)
        };
    }
    /** The prices of papers that he deleted, in the years: what he had typed before the paper came stands there again. gone: their numbers. */
    async forgetPrices(car, gone) {
        const dir = this.carDir(car), its = (p) => typeof p.doc === 'string' && gone.indexOf(parseInt(p.doc, 10)) >= 0;
        if (gone.length && await Older.any(dir, 'prices')) await Older.change(dir, 'prices', (p) => (its(p) ? p.typed || null : p), this.olderPrices());
    }
    /** The same before a change: rejects when the file is there but cannot be read now (nobody can type them all again). */
    async pricesToChange(car) {
        const v = await this.own(path.join(this.carDir(car), 'prices.json'), (x) => Array.isArray(x.prices));
        return v ? Price.clean(v.prices) : [];
    }
    /** The n of the last answer done; null: no such file, or a broken one. Rejects when it cannot be read now. */
    async pricesSeen() {
        const r = await IO.readJsonEx(path.join(this.rep, 'prices_seen.json'), OWN_MAX);
        if (r.why && CANNOT.test(r.why)) throw Object.assign(new Error('prices_seen.json: ' + r.why), { code: r.why });
        return r.value && Number.isSafeInteger(r.value.n) && r.value.n >= 0 ? r.value.n : null;
    }
    savePricesSeen(n) { return this.write(path.join(this.rep, 'prices_seen.json'), { v: 1, n }); }

    /* ---------------- the owner's papers (report_papers.js) ---------------- */

    /**
     * { seen, done, gone, papers }, cached: never changed in place. lost: there was no usable file. Rejects when it is there but cannot be
     * read now, as health().
     */
    async papers() {
        if (this.paps) return this.paps;
        // (too long is no broken list: it is all there, and somebody has to look at it)
        const r = await IO.readOwn(path.join(this.pap, 'index.json'), { max: OWN_MAX, fits: (x) => x.v === 1 && Array.isArray(x.papers), log: this.log }), v = r.value;
        if (this.paps) return this.paps;
        const good = !!v, ns = (l) => (good && Array.isArray(l) ? l.filter(isN) : []);
        this.papSize = good ? Buffer.byteLength(JSON.stringify(v)) : 0;
        this.paps = Object.assign({
            seen: good && isN(v.seen) ? v.seen : 0, done: ns(good && v.done), gone: ns(good && v.gone),
            papers: good ? v.papers.filter((x) => x && typeof x === 'object' && typeof x.id === 'string' && isN(x.n) && x.paper && typeof x.paper === 'object').map(Paper.restored) : []
        }, good ? {} : { lost: true });
        return this.paps;
    }
    /** edit: a change by his hand. Rejects 'papers_full' when the list would be too long (one that gets shorter is written always). */
    async savePapers(p, edit) {
        const next = { seen: p.seen, done: p.done, gone: p.gone, papers: p.papers }, all = Object.assign({ v: 1 }, next, { papers: p.papers.map(Paper.stored) }), size = Buffer.byteLength(JSON.stringify(all));
        if (size > (edit ? this.papersMax.edit : this.papersMax.all) && size >= this.papSize) { if (!edit) this.papFull = true; throw Object.assign(new Error('papers: full'), { code: 'papers_full' }); }
        await this.write(path.join(this.pap, 'index.json'), all);
        this.paps = next;
        if (size < this.papSize) this.papFull = false;
        this.papSize = size;
    }

    /** Map(car -> marks), cached: a car's value is never changed in place. Rejects when the file is there but cannot be read now: a mark written then would be the only one left. */
    async allMarks() {
        if (this.mrk) return this.mrk;
        const v = await this.own(path.join(this.pap, 'marks.json'), byCar);
        if (this.mrk) return this.mrk;
        this.mrk = new Map(v ? Object.keys(v.cars).filter((car) => F.CAR_RE.test(car)).map((car) => [car, Table.cleanMarks(v.cars[car])]) : []);
        return this.mrk;
    }
    /** The owner's marks of a car (health.js); none yet: empty ones. */
    async marks(car) {
        const all = await this.allMarks();
        if (!all.has(car)) all.set(car, Table.cleanMarks(null));             // (one object as long as nothing is marked: the table is cached by it)
        return all.get(car);
    }
    async saveMarks(car, marks) {
        const next = new Map(await this.allMarks()).set(car, marks), cars = {};
        next.forEach((m, c) => { if (m.n || m.told.length) cars[c] = m; });
        await this.write(path.join(this.pap, 'marks.json'), { v: 1, cars });
        this.mrk = next;
    }

    /** Map(car -> { n, set, revs, skip, seen }), cached, as allMarks(). Rejects as that does. */
    async allCards() {
        if (this.crd) return this.crd;
        const v = await this.own(path.join(this.pap, 'cards.json'), byCar), year = this.year();
        if (this.crd) return this.crd;
        this.crd = new Map(v ? Object.keys(v.cars).filter((car) => F.CAR_RE.test(car)).map((car) => [car, Card.cleanState(v.cars[car], year)]) : []);
        return this.crd;
    }
    /** What the owner said of a car (car_card.js); nothing yet: an empty one, the same object as long as it is. */
    async card(car) {
        const all = await this.allCards();
        if (!all.has(car)) all.set(car, Card.cleanState(null, this.year()));
        return all.get(car);
    }
    async saveCard(car, state) {
        const next = new Map(await this.allCards()).set(car, state), cars = {};
        next.forEach((m, c) => { if (m.n) cars[c] = m; });
        await this.write(path.join(this.pap, 'cards.json'), { v: 1, cars });
        this.crd = next;
    }
    year() { return new Date(this.now()).getUTCFullYear(); }

    /**
     * A page of the bridge's into papers/files. -> null: it is there under its name; { name }: another page has that name here (the bridge had forgotten it and
     * counted anew), so this one has the next free one; else why there is none ('missing', 'link', 'type', ...). Rejects when it may work later.
     */
    async takePage(name) {
        const m = PAGE_RE.exec(name), dir = path.join(this.tgOut, 'papers');
        if (!m) return 'name';
        const have = await IO.has(this.pages, name);
        if (!(await IO.realDir(this.tgOut)) || !(await IO.realDir(dir))) return have ? null : 'missing';
        const r = await IO.readFileEx(path.join(dir, name), PAGE_MAX);
        if (have) return r.why || !MAGIC[m[2]](r.buf) ? null : this.beside(name, r.buf);
        if (r.why && CANNOT.test(r.why)) throw Object.assign(new Error('page: ' + r.why), { code: r.why });
        if (r.why || !MAGIC[m[2]](r.buf)) return r.why || 'type';
        await IO.ensureDir(this.pap);
        await IO.ensureDir(this.pages);
        await IO.writeFile(path.join(this.pages, name), r.buf, this.tmp);
        return null;
    }
    /** buf is the bridge's page of a name that we have: null when ours is the same, else { name } of the one that is, written now if none was. */
    async beside(name, buf) {
        const m = PAGE_RE.exec(name), mine = (await this.pageNames()).filter((f) => parseInt(f, 10) === Number(m[1])), no = (f) => Number(/-(\d+)\./.exec(f)[1]);
        for (const f of [name].concat(mine.filter((x) => x !== name))) {
            const r = await IO.readFileEx(path.join(this.pages, f), PAGE_MAX);
            if (r.why && CANNOT.test(r.why)) return null;                    // (it cannot be compared now: ours stays)
            if (!r.why && r.buf.equals(buf)) return f === name ? null : { name: f };
        }
        const next = Math.max(...mine.map(no)) + 1;
        if (next > 99) return 'full';
        const as = m[1] + '-' + next + '.' + m[2];
        await IO.writeFile(path.join(this.pages, as), buf, this.tmp);
        return { name: as };
    }
    /** Our pages, by name. */
    pageNames() {
        return IO.listFiles(this.pages, PAGE_RE).catch(() => []);
    }
    dropPage(name) { return IO.removeFile(this.pages, name); }
    /** One of our pages, also of a paper that could not be read, open for reading: { fh, size, ext }, or null. */
    async openPage(name) {
        const m = PAGE_RE.exec(name), at = (dir) => fsp.open(path.join(dir, name), IO.READ_FLAGS).catch(() => null), fh = m ? await at(this.pages) || await at(this.unreadDir) : null;
        const st = fh ? await fh.stat().catch(() => null) : null;
        if (st && st.isFile()) return { fh, size: st.size, ext: m[2] };
        if (fh) await fh.close().catch(() => {});
        return null;
    }

    /* ---------------- papers sent from the phone app (report_uploads.js) ---------------- */

    /** The ids whose hand-over was removed: [{ id, at }]. A broken file is set aside; rejects when it is there but cannot be read now, as papers(). */
    async readUps() {
        const v = await this.own(path.join(this.pap, 'uploads.json'), (x) => x.v === 1 && Array.isArray(x.ups));
        return v ? v.ups.filter((x) => x && typeof x === 'object' && typeof x.id === 'string' && UP_RE.test(x.id) && isN(x.at)).map((x) => Object.assign({ id: x.id, at: x.at }, x.say === true ? { say: true } : {}, x.bad === true ? { bad: true } : {}, x.set === true ? { set: true } : {})) : [];
    }
    /** Which phone sent an id, { id: phone }: only for the bounds and for what a phone leaves behind. A broken file is set aside; rejects when it is there but cannot be read now. */
    async readUpBy() {
        const v = await this.own(path.join(this.pap, 'up_by.json'), (x) => x.v === 1 && !!x.by && typeof x.by === 'object');
        return v ? Object.entries(v.by).filter((x) => UP_RE.test(x[0]) && typeof x[1] === 'string' && /^[0-9a-f]{16}$/.test(x[1])) : [];
    }
    saveUpBy(list) { return this.write(path.join(this.pap, 'up_by.json'), { v: 1, by: Object.fromEntries(list) }); }
    saveUps(list) { return this.write(path.join(this.pap, 'uploads.json'), { v: 1, ups: list }); }

    /**
     * The person's state (me.js), a new one when there is none. A broken file is set aside; rejects when it is there but cannot be read now, as papers(): it must not be written over.
     * keep: a new one is saved at once (the bridge answers by a copy of it, and what is learnt goes into this one).
     */
    async readMe(now, keep) {
        const v = await this.own(path.join(this.pap, 'me.json'), (x) => x.v === 1), me = Me.clean(v, now);
        if (!v && keep) await this.saveMe(me);
        return me;
    }
    /** What he had it forget (all: everything) goes out of a me.json that broke, too. Rejects when that cannot be done now. */
    async forgetMe(ids, all) { await (all ? Bad.drop(this.pap, 'me.json') : Bad.blank(this.pap, 'me.json', 'id', ids)); }
    /** The same of a paper that he deleted. */
    async forgetPaper(id) { await Bad.blank(this.pap, 'index.json', 'id', [id]); }
    /** Does a broken list of papers lie beside the good one? As long as it does «Документы» says so. */
    async papAside() { return (await Bad.list(this.pap, ['index.json']).catch(() => [])).length > 0; }
    saveMe(state) { return this.write(path.join(this.pap, 'me.json'), state); }

    /** tg/in and tg/in/up are real folders: asked before every rename and unlink there. Rejects 'unsafe_dir'. */
    async upDir() {
        for (const d of [this.tgIn, this.tgUp]) if (!(await IO.realDir(d))) throw Object.assign(new Error('not a plain folder: ' + path.basename(d)), { code: 'unsafe_dir' });
    }
    /** A name in reports/tmp for a page on its way in (one that the start clears). Rejects 'unsafe_dir'. */
    async upTmp() {
        if (!(await IO.realDir(this.tmp))) throw Object.assign(new Error('not a plain folder: tmp'), { code: 'unsafe_dir' });
        return path.join(this.tmp, process.pid + '.' + (++this.upSeq) + '.' + crypto.randomBytes(4).toString('hex') + '.tmp');
    }
    /** A page into its place, over the one that was there; the same page of the other type goes. Rejects on failure: the caller removes tmpfile. */
    async upPlace(tmpfile, id, i, ext) {
        if (!UP_RE.test(id) || !(Number.isInteger(i) && i >= 1 && i <= 99) || ['jpg', 'pdf'].indexOf(ext) < 0) throw Object.assign(new Error('bad page'), { code: 'bad_id' });
        await this.upDir();
        await fsp.rename(tmpfile, path.join(this.tgUp, id + '-' + i + '.' + ext));
        await fsp.unlink(path.join(this.tgUp, id + '-' + i + '.' + (ext === 'jpg' ? 'pdf' : 'jpg'))).catch(() => {});
        await Files.fsyncDir(this.tgUp);
    }
    /** The manifest: with it on the disk the paper is handed over. */
    async upSend(id, o) {
        if (!UP_RE.test(id)) throw Object.assign(new Error('bad id'), { code: 'bad_id' });
        await this.upDir();
        await IO.writeJson(path.join(this.tgUp, id + '.json'), o, this.tmp);
    }
    /** What is there, plain files only: { pages: [{ name, id, i, ext, size, mtime }], sends: [{ name, id, size, mtime }] }. Rejects when the folder cannot be listed. */
    async upList() {
        await this.upDir();
        const pages = [], sends = [];
        for (const d of await fsp.readdir(this.tgUp, { withFileTypes: true })) {
            const p = UP_PAGE_RE.exec(d.name), m = p ? null : UP_SEND_RE.exec(d.name), st = d.isFile() && (p || m) ? await fsp.lstat(path.join(this.tgUp, d.name)).catch(() => null) : null;
            if (!st || !st.isFile()) continue;
            if (p) pages.push({ name: d.name, id: p[1], i: Number(p[2]), ext: p[3], size: st.size, mtime: st.mtimeMs });
            else sends.push({ name: d.name, id: m[1], size: st.size, mtime: st.mtimeMs });
        }
        return { pages, sends };
    }
    /** A manifest as it is on the disk: { value, why } (report_io.js readJsonEx). Never rejects. */
    async upRead(id) {
        if (!UP_RE.test(id) || !(await IO.realDir(this.tgIn)) || !(await IO.realDir(this.tgUp))) return { value: null, why: 'missing' };
        return IO.readJsonEx(path.join(this.tgUp, id + '.json'), UP_SEND_MAX);
    }
    /** One file of tg/in/up by its name. -> true when it went. Rejects 'unsafe_dir', or when it is there and does not go. */
    async upRemove(name) {
        if (!UP_PAGE_RE.test(name) && !UP_SEND_RE.test(name)) return false;
        await this.upDir();
        try { await fsp.unlink(path.join(this.tgUp, name)); return true; } catch (e) { if (e.code === 'ENOENT') return false; throw e; }
    }
    /** A hand-over goes: the manifest first (the bridge sees a paper by it: with it standing and a page gone, it would fail the paper), then every page of the id. Rejects when one does not go. */
    async upDrop(id) {
        if (!UP_RE.test(id)) return;
        await this.upRemove(id + '.json');
        for (const p of (await this.upList()).pages) if (p.id === id) await this.upRemove(p.name);
        await Files.fsyncDir(this.tgUp);
    }

    /**
     * The pages of a hand-over into papers/unread, under the number of the job that could not read them, then what is known of them: { up, at, why, note, of }. The
     * hand-over itself stays. Again after a crash: the same files once more. -> how many pages there are. Rejects when it cannot be done now.
     */
    async upAside(n, info) {
        return this.aside(n, info, (await this.upList()).pages.filter((p) => p.id === info.up && p.i >= 1 && p.i <= 99).map((p) => ({ from: path.join(this.tgUp, p.name), to: n + '-' + p.i + '.' + p.ext })));
    }
    /** The same for a photo from the chat, whose pages lie at the bridge. names: those of its job. */
    async chatAside(n, info, names) {
        const dir = path.join(this.tgOut, 'papers'), real = await IO.realDir(this.tgOut) && await IO.realDir(dir);
        return this.aside(n, info, real ? names.filter((f) => PAGE_RE.test(f)).map((f) => ({ from: path.join(dir, f), to: n + f.slice(f.indexOf('-')) })) : []);
    }
    async aside(n, info, pages) {
        if (!pages.length) return 0;
        const v = Object.assign({ v: 1, n }, info);
        if (!unreadSound(v, n)) throw Object.assign(new Error('unread: not of ours'), { code: 'shape' });
        await IO.ensureDir(this.pap);
        await IO.ensureDir(this.unreadDir);
        const here = await this.unreadHas();
        if (!here.has(n) && here.size >= UNREAD_MAX) throw Object.assign(new Error('unread: full'), { code: 'unread_full' });
        let k = 0;
        for (const p of pages) {
            const r = await IO.readFileEx(p.from, PAGE_MAX);
            if (r.why && CANNOT.test(r.why)) throw Object.assign(new Error('page: ' + r.why), { code: r.why });
            if (r.why) continue;
            await IO.writeFile(path.join(this.unreadDir, p.to), r.buf, this.tmp);
            k++;
        }
        if (k) await IO.writeJson(path.join(this.unreadDir, n + '.json'), v, this.tmp);
        return k;
    }
    /** The numbers of what lies there. all: only those that were put there to the end (their .json is the last). Rejects when the folder cannot be listed. */
    async unreadHas(all) { return new Set((await IO.listFiles(this.unreadDir, UNREAD_RE)).filter((f) => !all || /\.json$/.test(f)).map((f) => parseInt(f, 10))); }
    /** The same for something said that nobody could make a record of: note: the words. */
    async saidAside(n, info) {
        const v = Object.assign({ v: 1, n }, info);
        if (!unreadSound(v, n)) throw Object.assign(new Error('unread: not of ours'), { code: 'shape' });
        await IO.ensureDir(this.pap);
        await IO.ensureDir(this.unreadDir);
        const here = await this.unreadHas();
        if (!here.has(n) && here.size >= UNREAD_MAX) throw Object.assign(new Error('unread: full'), { code: 'unread_full' });
        await IO.writeJson(path.join(this.unreadDir, n + '.json'), v, this.tmp);
    }
    /** What lies there: [{ n, up, at, why, note, of, pages: [name], said }], the newest first; up null: from the chat; said: words without a page, all of them in `note`. A folder that cannot be listed: none. */
    async unread() {
        const by = new Map(), str = (v, re) => (typeof v === 'string' && re.test(v) ? v : null);
        for (const f of await IO.listFiles(this.unreadDir, UNREAD_RE).catch(() => [])) { const n = parseInt(f, 10); by.set(n, (by.get(n) || []).concat(PAGE_RE.test(f) ? f : [])); }
        const out = [];
        for (const [n, pages] of Array.from(by).sort((a, b) => b[0] - a[0]).slice(0, UNREAD_MAX)) {
            const v = (await IO.readJson(path.join(this.unreadDir, n + '.json'), UP_SEND_MAX)) || {};
            // (n is the time of its job, give or take: tg/papers.js add)
            const said = v.said === true && !pages.length;
            if (!pages.length && !said) continue;
            out.push({ n, up: str(v.up, UP_RE), at: isN(v.at) ? v.at : n, why: str(v.why, /^[a-z]{1,12}$/), note: Paper.line(v.note, said ? 4000 : 500), of: isN(v.of) ? v.of : null, pages, said });
        }
        return out.sort((a, b) => b.n - a.n);
    }
    async dropUnread(n) {
        for (const f of await IO.listFiles(this.unreadDir, UNREAD_RE)) if (parseInt(f, 10) === n) await IO.removeFile(this.unreadDir, f);
    }

    /** The cars with reports (folders under reports/). */
    async cars() {
        let list = [];
        try { list = await fsp.readdir(this.rep, { withFileTypes: true }); } catch (e) { return []; }
        return list.filter((d) => d.isDirectory() && d.name !== 'tmp' && F.CAR_RE.test(d.name)).map((d) => d.name).sort();
    }

    /* ---------------- Telegram: the receiver's side ---------------- */

    async readOut(name) {
        if (!(await IO.realDir(this.tgOut))) return null;
        return IO.readJson(path.join(this.tgOut, name));
    }
    readTgStatus() { return this.readOut('status.json'); }
    readTgChat() { return this.readOut('chat.json'); }
    readTgSent() { return this.readOut('sent.json'); }
    readTgState() { return this.readOut('state.json'); }
    readTgPrices() { return this.readOut('prices.json'); }
    /** Which file of tg/out it is, without opening it (the bridge renames a new one into place); null: none, or no plain file. */
    async lookOut(name) {
        if (!(await IO.realDir(this.tgOut))) return null;
        const st = await fsp.lstat(path.join(this.tgOut, name)).catch(() => null);
        return st && st.isFile() ? [st.ino, st.size, st.mtimeMs].join() : null;
    }
    /** Claude's intervals by car card (HEALTH.md): which file it is, and the file; and what is to be asked. */
    lookTgCars() { return this.lookOut('cars.json'); }
    async readTgCars() {
        return (await IO.realDir(this.tgOut)) ? IO.readJsonEx(path.join(this.tgOut, 'cars.json'), CARS_MAX) : { value: null, why: 'missing' };
    }
    tellCars(o) { return IO.writeJson(path.join(this.tgIn, 'cars.json'), o, this.tmp); }
    hasTgCars() { return IO.has(this.tgIn, 'cars.json'); }
    lookTgPrices() { return this.lookOut('prices.json'); }
    lookTgPapers() { return this.lookOut('papers.json'); }
    /** The bridge's photos: { value, why } (report_io.js readJsonEx). */
    async readTgPapers() {
        return (await IO.realDir(this.tgOut)) ? IO.readJsonEx(path.join(this.tgOut, 'papers.json'), PAPERS_MAX) : { value: null, why: 'missing' };
    }
    tellPapers(o) { return IO.writeJson(path.join(this.tgIn, 'papers.json'), o, this.tmp); }
    tellPrices(o) { return IO.writeJson(path.join(this.tgIn, 'prices.json'), o, this.tmp); }
    tellNow(o) { return IO.writeJson(path.join(this.tgIn, 'now.json'), o, this.tmp); }
    toldNow() { return IO.has(this.tgIn, 'now.json'); }
    async readControl() {
        if (!(await IO.realDir(this.tgIn))) return null;
        return IO.readJson(path.join(this.tgIn, 'control.json'));
    }

    writeControl(c) { return IO.writeJson(path.join(this.tgIn, 'control.json'), c, this.tmp); }
    writeAnswers(a) { return IO.writeJson(path.join(this.tgIn, 'answers.json'), a, this.tmp); }

    /** The queue's files (plain files only), oldest first (by mtime, then name). */
    async queueList() {
        let names = [];
        try { names = await IO.listFiles(this.queue, QUEUE_RE); } catch (e) { return []; }
        const out = [];
        for (const f of names) {
            const st = await fsp.lstat(path.join(this.queue, f)).catch(() => null);
            if (st && st.isFile()) out.push({ name: f, mtime: st.mtimeMs });
        }
        return out.sort((a, b) => a.mtime - b.mtime || (a.name < b.name ? -1 : 1));
    }

    /** The message id is in the queue (as anything: a link counts, and is never followed). */
    inQueue(id) { return IO.has(this.queue, id + '.json'); }

    /**
     * A message for the bridge: tg/queue/<id>.json. At most QUEUE_MAX files: the oldest go first (the only deletion the
     * receiver makes there). -> the number removed.
     */
    async enqueue(msg) {
        if (!QUEUE_RE.test(msg.id + '.json')) throw Object.assign(new Error('bad queue id'), { code: 'bad_id' });
        const list = await this.queueList();
        let removed = 0;
        for (let i = 0; i < list.length - (QUEUE_MAX - 1); i++) {
            if (await IO.removeFile(this.queue, list[i].name).catch(() => false)) removed++;
        }
        await IO.writeJson(path.join(this.queue, msg.id + '.json'), msg, this.tmp);
        return removed;
    }
}

module.exports = { RepStore, QUEUE_MAX, QUEUE_RE, PAGE_RE, UP_RE, UNREAD_MAX, unreadSound };
