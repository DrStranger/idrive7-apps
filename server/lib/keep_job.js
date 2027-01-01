'use strict';
/**
 * keep_job.js - what changes under the whole of RECV_DATA at once (server/KEEP.md): an import put in its place, «Удалить всё», one car, one trip.
 * The modules hold their files in memory and write them back, so none of them may be alive then: the page writes keep/job.json, receiver.js stops
 * every module, begin() does the job, and the modules start on what is left. A crash or a power cut anywhere: the next start does the job from its
 * beginning, and doing it twice is doing it once.
 *
 *   await put(root, job)            job: { kind: 'import', look? } (keep_in.js has filled keep/in/) | { kind: 'wipe', what: 'all' | 'car' | 'trip', car, trip, asked? }
 *                                   look: true: look once more, now that everything stands still, whether the server is empty; asked: under which keys tg/out/cars.json has this car
 *   await begin({ root, log, now }) before the store opens. -> null, or { kind, what, gone: files, bytes, left: names, undo(), done() }. Rejects when a wipe could not be finished.
 *                                   failed: the import is not in, nothing of it is left ('not_empty', with why: what there is; else the error)
 *                                   done(): the modules have started on it; undo(): they could not (an import only): everything it brought goes again
 *
 * An import that kills the server while it starts would do so at every start. So `tried` goes into the job before the modules start on it, and a start that
 * finds it there takes the import back: no start does it twice. (A power cut in those seconds does the same: he sends the archive again.)
 *
 * A file or a folder that cannot be removed or written (rights, a disk gone read-only) stops no deletion and no start: the rest goes, and what stays is
 * named in keep/last.json, for the page. The job is over with that; it is not tried again by itself, for by then new things may lie there. The same with what is
 * none of ours: a folder in the place of a file goes and the file is written; a list that is a link or a folder is not believed, and named; and nothing is reached through a
 * folder that is a link (cars/<car>/trips on another disk): what lies behind it is not touched, and the link is named.
 *   last(root)                      -> { v, at, kind, what, left: [names], n: how many, undone: an import was taken back by a later start } | null
 *
 * «Удалить всё» leaves: the login (auth/), what he bought and BMW's texts (cams/in/paid, cams/out, dtc/), the connections to Telegram and to BMW with what those two
 * containers keep for them (tg/out/chat.json, state, status; cardata/), say_mate.json, and four numbers that must not begin again: how far the bridge's
 * papers and prices were taken over (papers/index.json, reports/prices_seen.json: `seen`, `n`; never kept above the clock: the bridge numbers by it, and one above it would
 * let no paper and no price in ever again), the month's money for Claude (tg/out/papers.json `spent`) and the
 * counters of tg/in/control.json. A folder that a container has mounted by itself (cams/in, cardata/in, tg) is emptied and never removed.
 *
 * The bridge (tg/main.js) has its own memory: control.json `forget` { n, all, ids, cars } tells it what is no more; ids: the sha256 of the
 * ids of messages in tg/out/sent.json (an id has the car and the trip in it, and this file stays); cars: the keys of a car's entries in tg/out/cars.json.
 *
 * What the server put aside of a broken list (*.bad, *.broken) goes with everything, and with a car what lies in that car's own folders. A copy of a list that holds other
 * things too, of all papers or marks or of the car's other trips, stays: it may be all there is of them. He deletes it by itself on «Данные» (keep_web.js).
 * unread/ (files that no server can read, KEEP.md) goes with everything; with a car or a trip, what lies under its name there.
 *
 * A trip that goes takes its report, its row in the car's history and its message along. The report of the trip before it is made anew (`calc` 0: the way of an
 * update, no message is sent again), which corrects those after it (report_web.js correctOthers: a refuel is judged by the trips before), and that of the
 * newest trip, with which the records and the last state are written again. A camera mark of it that he accepted is one of his cameras (or hides one): it
 * stays, without the trip's name. A trip called like one of the car's own files (format.js isTrip) has no report, and that file is not touched.
 */
const crypto = require('crypto');
const fs = require('fs');
const fsp = fs.promises;
const path = require('path');
const IO = require('./report_io');
const Files = require('./files');
const Map1 = require('./keep_map');
const F = require('./format');
const Older = require('./older');

const MiB = 1024 * 1024, JSON_MAX = 32 * MiB;
const CAR_RE = /^[a-z0-9][a-z0-9-]{0,31}$/, TRIP_RE = /^[A-Za-z0-9][A-Za-z0-9-]{5,63}$/;
const ASKED_RE = /^[0-9a-f]{16}$/;
const LEFT_MAX = 100, OLDER = new RegExp(Older.RE + '(\\.bad\\d*)?$');
const shaOf = (s) => crypto.createHash('sha256').update(s).digest('hex');
const obj = (v) => !!v && typeof v === 'object' && !Array.isArray(v), isN = (v) => Number.isSafeInteger(v) && v >= 0;

function fits(j) {
    if (!obj(j) || j.v !== 1) return false;
    if (j.kind === 'import') return true;
    return j.kind === 'wipe' && (j.what === 'all' || (CAR_RE.test(j.car) && (j.what === 'car' || (j.what === 'trip' && TRIP_RE.test(j.trip)))));
}

async function put(root, job) {
    const j = Object.assign({ v: 1 }, job), keep = path.join(path.resolve(root), 'keep'), tmp = path.join(keep, 'tmp');
    if (!fits(j)) throw Object.assign(new Error('bad job'), { code: 'bad_job' });
    await room(keep);
    await IO.writeJson(path.join(keep, 'job.json'), j, tmp);
}

/** keep/ and keep/tmp/ are real folders, whatever lay there: nobody but the server puts anything into them. */
async function room(keep) {
    for (const d of [keep, path.join(keep, 'tmp')]) await Files.workFolder(d);
    await IO.clearTmp(path.join(keep, 'tmp'));
}

function hands(root) {
    const keep = path.join(root, 'keep'), tmp = path.join(keep, 'tmp'), at = (...p) => path.join(root, ...p), n = { files: 0, bytes: 0 }, touched = new Set(), left = new Set();
    /** -> false when it could not be done, which is noted. (Whatever the disk says: an error without a code is one of ours) */
    const go = async (rel, fn) => { try { await fn(); } catch (e) { if (typeof e.code !== 'string') throw e; left.add(rel); return false; } left.delete(rel); return true; };
    /** Is the way there made of real folders? A link in it is noted: nothing behind it is his only here. */
    const way = async (rel) => {
        const parts = rel.split('/');
        for (let i = 1; i < parts.length; i++) {
            const dir = parts.slice(0, i).join('/'), st = await fsp.lstat(at(dir)).catch(() => null);
            if (!st) return true;
            if (st.isSymbolicLink()) { left.add(dir); return false; }
        }
        return true;
    };
    const h = {
        root, keep, tmp, at, n, left, go,
        /** null: not there, or no JSON. One that is there and cannot be read is noted: what it names is not removed (until the file itself is). */
        async read(rel) {
            if (!(await way(rel))) return null;
            const r = await IO.readJsonEx(at(rel), JSON_MAX);
            if (r.why && ['missing', 'broken', 'ENOTDIR'].indexOf(r.why) < 0) left.add(rel);
            return r.value !== null && typeof r.value === 'object' ? r.value : null;
        },
        async write(rel, v) {
            if (!(await way(rel))) return false;
            const st = await fsp.lstat(at(rel)).catch(() => null);
            if (st && !st.isFile()) await h.drop(rel);                // (a folder, a link: no list of ours)
            return go(rel, async () => { await IO.ensureDir(path.dirname(at(rel))); await IO.writeJson(at(rel), v, tmp); });
        },
        /** A file or a whole folder; never what a link points to: one that leads to a folder stays, and is noted, for his trips may lie behind it. */
        async drop(rel) {
            let st = null, list = [];
            if (!(await way(rel))) return;
            try { st = await fsp.lstat(at(rel)); } catch (e) { if (e.code !== 'ENOENT' && e.code !== 'ENOTDIR') await go(rel, () => { throw e; }); return; }
            if (st.isDirectory()) {
                if (!(await go(rel, async () => { list = await fsp.readdir(at(rel)); }))) return;
                for (const f of list) await h.drop(rel + '/' + f);
                if (Array.from(left).some((x) => x.startsWith(rel + '/')) || !(await go(rel, () => fsp.rmdir(at(rel))))) return;       // (named by what is in it)
                touched.delete(at(rel));
                touched.add(path.dirname(at(rel)));
                return;
            }
            if (st.isSymbolicLink() && await fsp.stat(at(rel)).then((x) => x.isDirectory(), () => false)) { left.add(rel); return; }
            if (!(await go(rel, () => fsp.unlink(at(rel))))) return;
            touched.add(path.dirname(at(rel)));
            n.files++;
            n.bytes += st.size;
        },
        /** Every copy that was kept of a file because it broke (report_io.js putAside): what he deletes must not live on in one. */
        async dropBad(rel) {
            const dir = path.posix.dirname(rel), name = path.posix.basename(rel) + '.bad';
            for (const f of await h.names(dir)) if (f.startsWith(name) && /^\d*$/.test(f.slice(name.length))) await h.drop(dir + '/' + f);
        },
        /** What is in a folder; the folder stays (a container may have it mounted). */
        async empty(rel) {
            const st = (await way(rel)) ? await fsp.lstat(at(rel)).catch(() => null) : null;
            if (!st) return;
            if (st.isSymbolicLink()) left.add(rel); else if (!st.isDirectory()) await h.drop(rel);
            else for (const f of await h.names(rel)) await h.drop(rel + '/' + f);
        },
        /** What went is gone on the disk too, before the job is. */
        async sync() { for (const d of touched) await Files.fsyncDir(d); touched.clear(); },
        async names(rel) {
            let list = [];
            if (!(await way(rel + '/x'))) return list;
            try { if (await IO.realDir(at(rel))) list = await fsp.readdir(at(rel)); } catch (e) { await go(rel, () => { throw e; }); }
            return list;
        },
        /** For the page, until the next job. Not being able to say it stops nothing. */
        async tell(v) {
            const f = path.join(keep, 'last.json');
            if (!left.size && !v.undone) { await fsp.unlink(f).catch(() => {}); return; }
            await IO.writeJson(f, Object.assign({ v: 1, at: Date.now(), left: Array.from(left).slice(0, LEFT_MAX), n: left.size }, v), tmp).catch(() => {});
        }
    };
    return h;
}

/* ---------------- the import ---------------- */

/** keep/in/ into its place: whole folders at once where there is none yet. moves: what was done, for the way back. */
async function place(h, moves) {
    const aside = path.join(h.keep, 'aside');
    let k = 0;
    async function move(from, to) {
        const st = await fsp.lstat(to).catch(() => null), dir = (await fsp.lstat(from)).isDirectory();
        if (st && dir && st.isDirectory()) {
            for (const f of (await fsp.readdir(from)).sort()) await move(path.join(from, f), path.join(to, f));
            return;
        }
        if (st) {                                               // an empty list that this server had
            await Files.mkdirs(aside);
            const old = path.join(aside, String(k++));
            await fsp.rename(to, old);
            moves.push([to, old]);
        }
        await fsp.rename(from, to);
        moves.push([from, to]);
        await Files.fsyncDir(path.dirname(to));
    }
    for (const f of (await fsp.readdir(path.join(h.keep, 'in'))).sort()) await move(path.join(h.keep, 'in', f), h.at(f));
}
async function back(moves) {
    for (const [from, to] of moves.slice().reverse()) await fsp.rename(to, from).catch(() => {});
}

/* ---------------- the deletions ---------------- */

/** tg/in/control.json `forget`: what the bridge must drop from its memory. One that it has not heard yet is not lost. */
async function tellBridge(h, all, ids, asked) {
    if (!(await IO.realDir(h.at('tg/in')))) return;
    const c = await h.read('tg/in/control.json'), st = await h.read('tg/out/state.json'), done = obj(st) && obj(st.applied) && isN(st.applied.forget_n) ? st.applied.forget_n : 0;
    const was = obj(c) && obj(c.forget) && isN(c.forget.n) ? c.forget : { n: 0, all: false, ids: [] }, open = was.n > done;
    if (!all && !ids.length && !(asked && asked.length)) return;
    const cars = all ? [] : Array.from(new Set((open && Array.isArray(was.cars) ? was.cars : []).concat(asked || []))).slice(-100);
    const forget = { n: Math.max(was.n, done) + 1, all: !!all || (open && was.all === true), ids: all ? [] : Array.from(new Set((open && Array.isArray(was.ids) ? was.ids : []).concat(ids.map(shaOf)))).slice(-1000), cars };
    await h.write('tg/in/control.json', Object.assign({ bind: null, unbind_n: 0, test_n: 0 }, obj(c) ? c : {}, { forget }));
}

/** The messages about these trips: those that wait go, those that were sent are forgotten. */
async function dropMessages(h, car, trips) {
    const about = (id) => trips.some((t) => id === 'trip-' + car + '-' + t || id.startsWith('fuel-' + car + '-' + t + '-'));
    for (const f of await h.names('tg/queue')) if (/\.json$/.test(f) && about(f.slice(0, -5))) await h.drop('tg/queue/' + f);
    const s = await h.read('tg/out/sent.json');
    await h.dropBad('tg/out/sent.json');                     // (ids of messages, which name the car and the trip, and nothing else)
    await tellBridge(h, false, (obj(s) && Array.isArray(s.sent) ? s.sent : []).map((x) => (obj(x) && typeof x.id === 'string' ? x.id : '')).filter(about));
}

async function wipeAll(h, now) {
    // how far the bridge had come, before its lists go
    const ix = await h.read('papers/index.json'), jobs = await h.read('tg/out/papers.json'), pr = await h.read('tg/out/prices.json'), ps = await h.read('reports/prices_seen.json');
    const top = (list, first) => (Array.isArray(list) ? list : []).reduce((a, x) => Math.max(a, obj(x) && isN(x.n) ? x.n : 0), isN(first) ? first : 0);
    const seen = Math.min(now, top(obj(jobs) && jobs.papers, obj(ix) && ix.seen)), n = Math.min(now, top(obj(pr) && pr.prices, obj(ps) && ps.n));
    if (await IO.realDir(h.at('tg/in'))) await tellBridge(h, true, []);
    if (seen) await h.write('papers/index.json', { v: 1, seen, done: [], gone: [], papers: [] });
    if (n) await h.write('reports/prices_seen.json', { v: 1, n });

    for (const d of ['cars', 'faults', 'racebox', 'dash', 'tiles', 'tmp', 'tg/queue', 'tg/in/up', 'tg/out/papers']) await h.empty(d);
    await h.drop('unread');
    for (const d of ['papers', 'reports']) if (!(await IO.realDir(h.at(d)))) await h.empty(d);        // (a file or a link in the place of the folder)
    for (const f of await h.names('papers')) if (!(seen && f === 'index.json')) await h.drop('papers/' + f);
    for (const f of await h.names('reports')) if (!(n && f === 'prices_seen.json')) await h.drop('reports/' + f);
    for (const f of await h.names('.')) if (/^(keys|phones|mine)\.json/.test(f)) await h.drop(f);
    // (only these three: beside them lie the bases he bought)
    for (const f of ['settings', 'manual', 'marks']) { await h.drop('cams/in/' + f + '.json'); await h.dropBad('cams/in/' + f + '.json'); }
    await h.drop('cams/out/marks_view.json');
    for (const f of ['answers', 'papers', 'now', 'prices', 'faults', 'cars']) await h.drop('tg/in/' + f + '.json');
    for (const f of ['prices', 'sent', 'faults', 'cars']) { await h.drop('tg/out/' + f + '.json'); await h.dropBad('tg/out/' + f + '.json'); }
    for (const f of ['papers', 'chat', 'state']) await h.dropBad('tg/out/' + f + '.json');
    await h.drop('tg/out/.probe.json');
    if (jobs) await h.write('tg/out/papers.json', { v: 1, spent: obj(jobs.spent) ? jobs.spent : {}, papers: [] });
}

/** A list by cars in one file: without this one. */
async function without(h, rel, car) {
    const v = await h.read(rel);
    if (!obj(v) || !obj(v.cars) || !Object.prototype.hasOwnProperty.call(v.cars, car)) return;
    const cars = Object.assign({}, v.cars);
    delete cars[car];
    await h.write(rel, Object.assign({}, v, { cars }));
}

/** The other cars that anything here is of: a car need not have a trip, a key or a paper is enough. */
async function others(h, car) {
    const all = new Set(), add = (c) => { if (typeof c === 'string' && c !== car && c !== 'tmp' && CAR_RE.test(c)) all.add(c); };
    for (const d of ['cars', 'reports', 'racebox', 'dash']) for (const c of await h.names(d)) if (await IO.realDir(h.at(d, c))) add(c);
    for (const f of await h.names('faults')) if (/\.json$/.test(f)) add(f.slice(0, -5));
    for (const f of ['keys.json', 'papers/marks.json', 'papers/cards.json']) { const v = await h.read(f); if (obj(v) && obj(v.cars)) Object.keys(v.cars).forEach(add); }
    const p = await h.read('papers/index.json'), m = await h.read('mine.json');
    (obj(p) && Array.isArray(p.papers) ? p.papers : []).forEach((x) => add(obj(x) && x.car));
    (obj(m) && Array.isArray(m.cars) ? m.cars : []).forEach(add);
    return all;
}

/** What lies in unread/ under this path. */
async function dropUnread(h, rel) {
    for (const f of await h.names('unread')) if (/^\d{1,3}$/.test(f)) await h.drop('unread/' + f + '/' + rel);
    await h.drop('unread/' + rel);
}

async function wipeCar(h, car, asked) {
    const ix = await h.read('reports/' + car + '/index.json');
    const trips = new Set((await h.names('cars/' + car + '/trips')).concat(obj(ix) && obj(ix.trips) ? Object.keys(ix.trips) : []));
    await dropMessages(h, car, Array.from(trips));
    await tellBridge(h, false, [], asked);
    // whose is what BMW said? of the car it was last found to be; while that is not known, of the only one there is
    const link = await h.read('reports/bmw_car.json'), whose = obj(link) && typeof link.car === 'string' ? link.car : null;
    if (whose === null ? !(await others(h, car)).size : whose === car) for (const f of ['bmw_faults', 'bmw_said', 'bmw_car']) { await h.drop('reports/' + f + '.json'); await h.dropBad('reports/' + f + '.json'); if (f === 'bmw_faults') for (const x of await h.names('reports')) if (x.startsWith(f + '.') && OLDER.test(x)) await h.drop('reports/' + x); }

    const p = await h.read('papers/index.json');
    if (obj(p) && Array.isArray(p.papers)) {
        const mine = p.papers.filter((x) => obj(x) && x.car === car), rest = p.papers.filter((x) => mine.indexOf(x) < 0);
        // a photo of two papers, one of another car, stays with that one
        const gone = Array.from(new Set(mine.map((x) => x.n))).filter((n) => isN(n) && !rest.some((x) => obj(x) && x.n === n));
        if (mine.length) {
            // (the photos first: cut off between the two, the next start still knows whose they were)
            for (const f of await h.names('papers/files')) if (gone.indexOf(parseInt(f, 10)) >= 0) await h.drop('papers/files/' + f);
            for (const f of await h.names('tg/out/papers')) if (gone.indexOf(parseInt(f, 10)) >= 0) await h.drop('tg/out/papers/' + f);
            await h.sync();
            await h.write('papers/index.json', Object.assign({}, p, { papers: rest, gone: Array.from(new Set((Array.isArray(p.gone) ? p.gone : []).concat(gone))).slice(-500) }));
        }
        await h.drop('tg/in/now.json');
    }
    await without(h, 'papers/marks.json', car);
    await without(h, 'papers/cards.json', car);

    const m = await h.read('cams/in/marks.json');
    if (obj(m) && Array.isArray(m.marks) && m.marks.some((x) => obj(x) && x.car === car)) {
        await h.write('cams/in/marks.json', Object.assign({}, m, { marks: m.marks.filter((x) => !(obj(x) && x.car === car)) }));
        await h.drop('cams/out/marks_view.json');
    }
    const k = await h.read('keys.json');
    if (obj(k) && obj(k.cars)) {
        const cars = Object.assign({}, k.cars), pending = Array.isArray(k.pending) ? k.pending.filter((x) => !(obj(x) && x.car === car)) : [];
        delete cars[car];
        await h.write('keys.json', Object.assign({}, k, { cars, pending }));
    }
    const mine = await h.read('mine.json');
    if (obj(mine) && Array.isArray(mine.cars) && mine.cars.indexOf(car) >= 0) await h.write('mine.json', Object.assign({}, mine, { cars: mine.cars.filter((c) => c !== car) }));
    for (const f of ['answers', 'faults', 'cars']) await h.drop('tg/in/' + f + '.json');
    for (const d of ['cars/', 'reports/', 'racebox/', 'dash/']) { await h.drop(d + car); await dropUnread(h, d + car); }
    await dropUnread(h, 'faults/' + car + '.json');
    await h.drop('faults/' + car + '.json');
    await h.dropBad('faults/' + car + '.json');
    for (const f of await h.names('faults')) if (f.startsWith(car + '.') && OLDER.test(f)) await h.drop('faults/' + f);
    await h.empty('tiles');
}

async function wipeTrip(h, car, trip) {
    const dir = 'reports/' + car + '/', ix = await h.read(dir + 'index.json');
    await dropMessages(h, car, [trip]);
    await h.drop('cars/' + car + '/trips/' + trip);
    await dropUnread(h, 'cars/' + car + '/trips/' + trip);
    await dropUnread(h, dir + trip + '.json');
    await h.drop('tg/in/answers.json');                      // (/last: the last trip's message)
    if (F.isTrip(trip)) await h.drop(dir + trip + '.json');
    for (const f of ['health.json', 'tyres.json']) {
        const v = await h.read(dir + f);
        if (obj(v) && Array.isArray(v.trips) && v.trips.some((x) => obj(x) && x.trip === trip)) await h.write(dir + f, Object.assign({}, v, { trips: v.trips.filter((x) => !(obj(x) && x.trip === trip)) }));
    }
    if (await IO.realDir(h.at('reports', car)) && await Older.any(h.at('reports', car), 'health')) await h.go(dir + 'health.json', () => Older.drop(h.at('reports', car), 'health', (x) => obj(x) && x.trip === trip, { key: (x) => x.trip, year: () => 0, tmp: h.tmp }));
    for (const f of ['records.json', 'state.json']) await h.drop(dir + f);           // made again with the next report
    if (obj(ix) && obj(ix.trips)) {
        const here = new Set(await h.names('cars/' + car + '/trips')), trips = Object.assign({}, ix.trips), sort = (id) => (obj(trips[id]) && Number(trips[id].sort)) || 0;
        const at = Object.prototype.hasOwnProperty.call(trips, trip) ? sort(trip) : 0;
        delete trips[trip];
        const left = Object.keys(trips).filter((id) => here.has(id) && obj(trips[id]) && obj(trips[id].basis)).sort((a, b) => sort(a) - sort(b));
        const near = left.filter((id) => sort(id) <= at).pop() || left[0];
        new Set(left.length ? [near, left[left.length - 1]] : []).forEach((id) => { trips[id] = Object.assign({}, trips[id], { basis: Object.assign({}, trips[id].basis, { calc: 0 }) }); });
        const copies = Object.assign({}, obj(ix.copies) ? ix.copies : {});
        delete copies[trip];
        await h.write(dir + 'index.json', Object.assign({}, ix, { trips }, obj(ix.copies) ? { copies } : {}));
    }
    const m = await h.read('cams/in/marks.json'), of = (x) => obj(x) && x.car === car && x.trip === trip;
    if (obj(m) && Array.isArray(m.marks) && m.marks.some(of)) {
        const bare = (x) => { const y = Object.assign({}, x); delete y.trip; return y; };
        await h.write('cams/in/marks.json', Object.assign({}, m, { marks: m.marks.filter((x) => !of(x) || x.state === 'accepted').map((x) => (of(x) ? bare(x) : x)) }));
        await h.drop('cams/out/marks_view.json');
    }
    for (const id of await h.names('racebox/' + car)) {
        const x = await h.read('racebox/' + car + '/' + id + '/match.json');
        if (obj(x) && JSON.stringify([x.trips, x.tried]).indexOf('"' + trip + '"') >= 0) await h.drop('racebox/' + car + '/' + id + '/match.json');
    }
    await h.empty('tiles');
}

/* ---------------- the start ---------------- */

async function begin({ root, log, now }) {
    const h = hands(path.resolve(root)), jobFile = path.join(h.keep, 'job.json'), clock = now || Date.now;
    if (!(await IO.realDir(h.keep))) return null;
    const r = await IO.readJsonEx(jobFile, MiB), j = r.value;
    // (nothing reads what lies here; what cannot be removed now is there for the next start)
    const clean = async () => { for (const d of ['in', 'aside', 'tmp']) await Files.removeTree(path.join(h.keep, d)).catch((e) => log.warn('keep', { kind: 'clean', result: 'left', why: String(e.code || 'error') })); };
    /** The job is over. One that cannot be removed would be done again at every start, over what came since: so it is emptied then, and if not even that, nothing starts. */
    const over = async () => {
        const gone = (e) => { if (e.code !== 'ENOENT') throw e; };
        await fsp.unlink(jobFile).catch(gone).catch(async () => { await fsp.chmod(h.keep, 0o700).catch(() => {}); await Files.removeTree(jobFile); }).catch(() => fsp.writeFile(jobFile, ''));
        await Files.fsyncDir(h.keep);
    };
    /** Whatever goes wrong with one job, it ends, and the server comes up. */
    const whole = async (fn, about) => {
        try { await fn(); } catch (e) {
            h.left.add(about);
            log.error('keep', { kind: j.kind, what: j.what, result: 'error', why: String(e.code || e.message || 'error').slice(0, 60) });
        }
    };
    if (r.why === 'missing' || !fits(j)) {
        // an upload that was cut off with the server; a job nobody can read is none
        if (r.why !== 'missing') { log.error('keep', { result: 'error', why: 'job' }); await over().catch(() => {}); }
        await clean();
        return null;
    }
    await room(h.keep);
    const out = { kind: j.kind, what: j.what || null, car: j.car || null, trip: j.trip || null };
    if (j.kind === 'wipe') {
        const about = j.what === 'all' ? 'cars' : 'cars/' + j.car + (j.what === 'trip' ? '/trips/' + j.trip : '');
        await whole(async () => { if (j.what === 'all') await wipeAll(h, clock()); else if (j.what === 'car') await wipeCar(h, j.car, (Array.isArray(j.asked) ? j.asked : []).filter((x) => ASKED_RE.test(x))); else await wipeTrip(h, j.car, j.trip); }, about);
        await h.sync();
        await h.tell({ kind: 'wipe', what: j.what });
        await clean();
        await over();
        log[h.left.size ? 'warn' : 'info']('keep', { kind: 'wipe', what: j.what, car: j.car, trip: j.trip, result: h.left.size ? 'left' : 'ok', n: h.n.files, bytes: h.n.bytes });
        return Object.assign(out, { gone: h.n.files, bytes: h.n.bytes, left: Array.from(h.left).slice(0, LEFT_MAX), undo: null, done: async () => {} });
    }
    const moves = [], finish = async () => {
        // (this must not fail quietly: a job with `tried` that lies on would take away what came since)
        await over();
        await clean();
    };
    const undo = async (why, later) => {
        await back(moves);
        // (some of it may have been put in place before a crash: this server was empty, so all that is his came with the archive)
        await whole(() => wipeAll(h, clock()), 'cars');
        await h.sync();
        await h.tell({ kind: 'import', what: null, undone: !!later });
        await finish();
        log.error('keep', { kind: 'import', result: 'undone', why });
    };
    if (j.tried) { await undo('died', true); return null; }
    if (j.look) {
        // (a car approved, a trip that came between his last look and the stop: nothing is written over it)
        const why = (await Map1.own(h.root)).list;
        if (why.length) {
            await finish();
            log.warn('keep', { kind: 'import', result: 'refused', why: 'not_empty' });
            return Object.assign(out, { failed: 'not_empty', why, undo: null, done: async () => {} });
        }
        try { await IO.writeJson(jobFile, { v: 1, kind: 'import' }, h.tmp); } catch (e) {
            await finish();
            return Object.assign(out, { failed: e.code || 'error', undo: null, done: async () => {} });
        }
    }
    await h.tell({});
    if (await IO.realDir(path.join(h.keep, 'in'))) {
        try { await place(h, moves); } catch (e) {
            await undo(e.code || 'error');
            return Object.assign(out, { failed: e.code || 'error', undo: null, done: async () => {} });
        }
    }
    try { await IO.writeJson(jobFile, Object.assign({}, j, { tried: 1 }), h.tmp); } catch (e) {
        // (without that mark an import that kills the server would do so for ever)
        await undo(e.code || 'error');
        return Object.assign(out, { failed: e.code || 'error', undo: null, done: async () => {} });
    }
    return Object.assign(out, { undo, done: async () => { await finish(); log.info('keep', { kind: 'import', result: 'ok', n: moves.length }); } });
}

async function last(root) {
    const v = await IO.readJson(path.join(path.resolve(root), 'keep', 'last.json'));
    return obj(v) && v.v === 1 && Array.isArray(v.left) ? v : null;
}

module.exports = { put, begin, last, fits };
