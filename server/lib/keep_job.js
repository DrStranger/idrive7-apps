'use strict';
/**
 * keep_job.js - what changes under the whole of RECV_DATA at once (server/KEEP.md): an import put in its place, «Удалить всё», one car, one trip.
 * The modules hold their files in memory and write them back, so none of them may be alive then: the page writes keep/job.json, receiver.js stops
 * every module, begin() does the job, and the modules start on what is left. A crash or a power cut anywhere: the next start does the job from its
 * beginning, and doing it twice is doing it once.
 *
 *   await put(root, job)            job: { kind: 'import' } (keep_in.js has filled keep/in/) | { kind: 'wipe', what: 'all' | 'car' | 'trip', car, trip }
 *   await begin({ root, log })      before the store opens. -> null, or { kind, what, gone: files, bytes, undo(), done() }. Rejects when a wipe could not be finished
 *                                   done(): the modules have started on it; undo(): they could not (an import only): everything it brought goes again
 *
 * «Удалить всё» leaves: the login (auth/), what he bought and BMW's texts (cams/in/paid, cams/out, dtc/), the connections to Telegram and to BMW with what those two
 * containers keep for them (tg/out/chat.json, state, status; cardata/), say_mate.json, and four numbers that must not begin again: how far the bridge's
 * papers and prices were taken over (papers/index.json, reports/prices_seen.json: `seen`, `n`), the month's money for Claude (tg/out/papers.json `spent`) and the
 * counters of tg/in/control.json. A folder that a container has mounted by itself (cams/in, cardata/in, tg) is emptied and never removed.
 *
 * The bridge (tg/main.js) has its own memory: control.json `forget` { n, all, ids } tells it what is no more; ids: the sha256 of the
 * ids of messages in tg/out/sent.json (an id has the car and the trip in it, and this file stays).
 *
 * A trip that goes takes its report, its row in the car's history and its message along. The report of the trip before it is made anew (`calc` 0: the way of an
 * update, no message is sent again), which corrects those after it (report_web.js correctOthers: a refuel is judged by the trips before), and that of the
 * newest trip, with which the records and the last state are written again.
 */
const crypto = require('crypto');
const fs = require('fs');
const fsp = fs.promises;
const path = require('path');
const IO = require('./report_io');
const Files = require('./files');
const Map1 = require('./keep_map');

const MiB = 1024 * 1024, JSON_MAX = 32 * MiB;
const CAR_RE = /^[a-z0-9][a-z0-9-]{0,31}$/, TRIP_RE = /^[A-Za-z0-9][A-Za-z0-9-]{5,63}$/;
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
    await IO.clearTmp(tmp);
    await IO.writeJson(path.join(keep, 'job.json'), j, tmp);
}

function hands(root) {
    const keep = path.join(root, 'keep'), tmp = path.join(keep, 'tmp'), at = (...p) => path.join(root, ...p), n = { files: 0, bytes: 0 }, touched = new Set();
    const h = {
        root, keep, tmp, at, n,
        read: (rel) => IO.readJson(at(rel), JSON_MAX),
        async write(rel, v) { await IO.ensureDir(path.dirname(at(rel))); await IO.writeJson(at(rel), v, tmp); },
        /** A file or a whole folder; never what a link points to. */
        async drop(rel) {
            const st = await fsp.lstat(at(rel)).catch((e) => { if (e.code === 'ENOENT' || e.code === 'ENOTDIR') return null; throw e; });
            if (!st) return;
            if (st.isDirectory()) {
                for (const f of await fsp.readdir(at(rel))) await h.drop(rel + '/' + f);
                await fsp.rmdir(at(rel));
                touched.delete(at(rel));
                touched.add(path.dirname(at(rel)));
                return;
            }
            await fsp.unlink(at(rel));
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
            if (!(await IO.realDir(at(rel)))) return;
            for (const f of await fsp.readdir(at(rel))) await h.drop(rel + '/' + f);
        },
        /** What went is gone on the disk too, before the job is. */
        async sync() { for (const d of touched) await Files.fsyncDir(d); touched.clear(); },
        names: async (rel) => ((await IO.realDir(at(rel))) ? fsp.readdir(at(rel)) : [])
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
async function tellBridge(h, all, ids) {
    if (!(await IO.realDir(h.at('tg/in')))) return;
    const c = await h.read('tg/in/control.json'), st = await h.read('tg/out/state.json'), done = obj(st) && obj(st.applied) && isN(st.applied.forget_n) ? st.applied.forget_n : 0;
    const was = obj(c) && obj(c.forget) && isN(c.forget.n) ? c.forget : { n: 0, all: false, ids: [] }, open = was.n > done;
    if (!all && !ids.length) return;
    const forget = { n: Math.max(was.n, done) + 1, all: !!all || (open && was.all === true), ids: all ? [] : Array.from(new Set((open && Array.isArray(was.ids) ? was.ids : []).concat(ids.map(shaOf)))).slice(-1000) };
    await h.write('tg/in/control.json', Object.assign({ bind: null, unbind_n: 0, test_n: 0 }, obj(c) ? c : {}, { forget }));
}

/** The messages about these trips: those that wait go, those that were sent are forgotten. */
async function dropMessages(h, car, trips) {
    const about = (id) => trips.some((t) => id === 'trip-' + car + '-' + t || id.startsWith('fuel-' + car + '-' + t + '-'));
    for (const f of await h.names('tg/queue')) if (/\.json$/.test(f) && about(f.slice(0, -5))) await h.drop('tg/queue/' + f);
    const s = await h.read('tg/out/sent.json');
    await tellBridge(h, false, (obj(s) && Array.isArray(s.sent) ? s.sent : []).map((x) => (obj(x) && typeof x.id === 'string' ? x.id : '')).filter(about));
}

async function wipeAll(h) {
    // how far the bridge had come, before its lists go
    const ix = await h.read('papers/index.json'), jobs = await h.read('tg/out/papers.json'), pr = await h.read('tg/out/prices.json'), ps = await h.read('reports/prices_seen.json');
    const top = (list, first) => (Array.isArray(list) ? list : []).reduce((a, x) => Math.max(a, obj(x) && isN(x.n) ? x.n : 0), isN(first) ? first : 0);
    const seen = top(obj(jobs) && jobs.papers, obj(ix) && ix.seen), n = top(obj(pr) && pr.prices, obj(ps) && ps.n);
    if (await IO.realDir(h.at('tg/in'))) await tellBridge(h, true, []);
    if (seen) await h.write('papers/index.json', { v: 1, seen, done: [], gone: [], papers: [] });
    if (n) await h.write('reports/prices_seen.json', { v: 1, n });

    for (const d of ['cars', 'faults', 'racebox', 'dash', 'tiles', 'tmp', 'tg/queue', 'tg/in/up', 'tg/out/papers']) await h.empty(d);
    for (const f of await h.names('papers')) if (!(seen && f === 'index.json')) await h.drop('papers/' + f);
    for (const f of await h.names('reports')) if (!(n && f === 'prices_seen.json')) await h.drop('reports/' + f);
    for (const f of await h.names('.')) if (/^(keys|phones|mine)\.json/.test(f)) await h.drop(f);
    // (only these three: beside them lie the bases he bought)
    for (const f of ['settings', 'manual', 'marks']) { await h.drop('cams/in/' + f + '.json'); await h.dropBad('cams/in/' + f + '.json'); }
    await h.drop('cams/out/marks_view.json');
    for (const f of ['answers', 'papers', 'now', 'faults', 'cars']) await h.drop('tg/in/' + f + '.json');
    for (const f of ['prices', 'sent', 'faults', 'cars']) { await h.drop('tg/out/' + f + '.json'); await h.dropBad('tg/out/' + f + '.json'); }
    await h.dropBad('tg/out/papers.json');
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

async function wipeCar(h, car) {
    const ix = await h.read('reports/' + car + '/index.json');
    const trips = new Set((await h.names('cars/' + car + '/trips')).concat(obj(ix) && obj(ix.trips) ? Object.keys(ix.trips) : []));
    await dropMessages(h, car, Array.from(trips));
    // whose is what BMW said? of the car it was last found to be; of the only one there is
    const link = await h.read('reports/bmw_car.json'), others = (await h.names('cars')).concat(await h.names('reports')).filter((c) => c !== car && c !== 'tmp' && CAR_RE.test(c));
    if ((obj(link) && link.car === car) || !others.length) for (const f of ['bmw_faults', 'bmw_said', 'bmw_car']) { await h.drop('reports/' + f + '.json'); await h.dropBad('reports/' + f + '.json'); }

    const p = await h.read('papers/index.json');
    if (obj(p) && Array.isArray(p.papers)) {
        const mine = p.papers.filter((x) => obj(x) && x.car === car), rest = p.papers.filter((x) => mine.indexOf(x) < 0);
        // a photo of two papers, one of another car, stays with that one
        const gone = Array.from(new Set(mine.map((x) => x.n))).filter((n) => isN(n) && !rest.some((x) => obj(x) && x.n === n));
        if (mine.length) {
            await h.write('papers/index.json', Object.assign({}, p, { papers: rest, gone: Array.from(new Set((Array.isArray(p.gone) ? p.gone : []).concat(gone))).slice(-500) }));
            for (const f of await h.names('papers/files')) if (gone.indexOf(parseInt(f, 10)) >= 0) await h.drop('papers/files/' + f);
            for (const f of await h.names('tg/out/papers')) if (gone.indexOf(parseInt(f, 10)) >= 0) await h.drop('tg/out/papers/' + f);
        }
        await h.drop('tg/in/now.json');
    }
    await without(h, 'papers/marks.json', car);
    await without(h, 'papers/cards.json', car);
    for (const f of ['marks', 'cards', 'index']) await h.dropBad('papers/' + f + '.json');

    const m = await h.read('cams/in/marks.json');
    if (obj(m) && Array.isArray(m.marks) && m.marks.some((x) => obj(x) && x.car === car)) {
        await h.write('cams/in/marks.json', Object.assign({}, m, { marks: m.marks.filter((x) => !(obj(x) && x.car === car)) }));
        await h.drop('cams/out/marks_view.json');
    }
    await h.dropBad('cams/in/marks.json');
    const k = await h.read('keys.json');
    if (obj(k) && obj(k.cars)) {
        const cars = Object.assign({}, k.cars), pending = Array.isArray(k.pending) ? k.pending.filter((x) => !(obj(x) && x.car === car)) : [];
        delete cars[car];
        await h.write('keys.json', Object.assign({}, k, { cars, pending }));
    }
    const mine = await h.read('mine.json');
    if (obj(mine) && Array.isArray(mine.cars) && mine.cars.indexOf(car) >= 0) await h.write('mine.json', Object.assign({}, mine, { cars: mine.cars.filter((c) => c !== car) }));
    for (const f of await h.names('.')) if (/^(keys|mine)\.json\.broken-/.test(f)) await h.drop(f);
    for (const f of ['answers', 'faults', 'cars']) await h.drop('tg/in/' + f + '.json');
    for (const d of ['cars/', 'reports/', 'racebox/', 'dash/']) await h.drop(d + car);
    await h.drop('faults/' + car + '.json');
    await h.dropBad('faults/' + car + '.json');
    await h.empty('tiles');
}

async function wipeTrip(h, car, trip) {
    const dir = 'reports/' + car + '/', ix = await h.read(dir + 'index.json');
    await dropMessages(h, car, [trip]);
    await h.drop('cars/' + car + '/trips/' + trip);
    await h.drop('tg/in/answers.json');                      // (/last: the last trip's message)
    await h.drop(dir + trip + '.json');
    for (const f of ['health.json', 'tyres.json']) {
        const v = await h.read(dir + f);
        if (obj(v) && Array.isArray(v.trips) && v.trips.some((x) => obj(x) && x.trip === trip)) await h.write(dir + f, Object.assign({}, v, { trips: v.trips.filter((x) => !(obj(x) && x.trip === trip)) }));
    }
    for (const f of ['health.json', 'tyres.json']) await h.dropBad(dir + f);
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
        await h.write('cams/in/marks.json', Object.assign({}, m, { marks: m.marks.filter((x) => !of(x)) }));
        await h.drop('cams/out/marks_view.json');
    }
    for (const id of await h.names('racebox/' + car)) {
        const x = await h.read('racebox/' + car + '/' + id + '/match.json');
        if (obj(x) && JSON.stringify([x.trips, x.tried]).indexOf('"' + trip + '"') >= 0) await h.drop('racebox/' + car + '/' + id + '/match.json');
    }
    await h.empty('tiles');
}

/* ---------------- the start ---------------- */

async function begin({ root, log }) {
    const h = hands(path.resolve(root)), jobFile = path.join(h.keep, 'job.json');
    if (!(await IO.realDir(h.keep))) return null;
    const r = await IO.readJsonEx(jobFile, MiB), j = r.value;
    const clean = async () => { for (const d of ['in', 'aside', 'tmp']) await fsp.rm(path.join(h.keep, d), { recursive: true, force: true }); };
    if (r.why === 'missing' || !fits(j)) {
        // an upload that was cut off with the server; a job nobody can read is none
        if (r.why !== 'missing') { log.error('keep', { result: 'error', why: 'job' }); await fsp.unlink(jobFile).catch(() => {}); }
        await clean();
        return null;
    }
    await IO.clearTmp(h.tmp);
    const out = { kind: j.kind, what: j.what || null, car: j.car || null, trip: j.trip || null };
    if (j.kind === 'wipe') {
        if (j.what === 'all') await wipeAll(h); else if (j.what === 'car') await wipeCar(h, j.car); else await wipeTrip(h, j.car, j.trip);
        await h.sync();
        await clean();
        await fsp.unlink(jobFile);
        await Files.fsyncDir(h.keep);
        log.info('keep', { kind: 'wipe', what: j.what, car: j.car, trip: j.trip, result: 'ok', n: h.n.files, bytes: h.n.bytes });
        return Object.assign(out, { gone: h.n.files, bytes: h.n.bytes, undo: null, done: async () => {} });
    }
    const moves = [], finish = async () => { await fsp.unlink(jobFile).catch(() => {}); await clean(); await Files.fsyncDir(h.keep); };
    const undo = async (why) => {
        await back(moves);
        // (some of it may have been put in place before a crash: this server was empty, so all that is his came with the archive)
        await wipeAll(h);
        await h.sync();
        await finish();
        log.error('keep', { kind: 'import', result: 'undone', why });
    };
    if (await IO.realDir(path.join(h.keep, 'in'))) {
        try { await place(h, moves); } catch (e) {
            await undo(e.code || 'error');
            return Object.assign(out, { failed: e.code || 'error', undo: null, done: async () => {} });
        }
    }
    return Object.assign(out, { undo, done: async () => { await finish(); log.info('keep', { kind: 'import', result: 'ok', n: moves.length }); } });
}

module.exports = { put, begin, fits };
