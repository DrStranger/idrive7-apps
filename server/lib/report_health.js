'use strict';
/**
 * report_health.js - the table of the car's state in the receiver (server/HEALTH.md), a part of the reports module (report_web.js makes it beside
 * the papers and BMW's half). The counting itself is health.js's; here are its files: what goes in, what is kept, when he is reminded.
 *
 *   const Table = require('./report_health');
 *   Table.powerOf(rows, papers, f)      what the car runs on, as far as that is known: 'electric' | 'diesel' | 'petrol' | 'fuel' | null
 *   const table = Table.make({ cfg, log, rs, text, newestCar, multi, bmw, sent });
 *   await table.count(car)              H.count() of a car as things stand (kept until something it is made of changes); .answer is the body of
 *                                       GET /api/app/v1/health and /ui/api/health. car null: no car yet, a table of the papers alone. Rejects when
 *                                       the marks or the papers are there and cannot be read now
 *   await table.mark(car, body)         a change of his -> { status, body }: saved before it is answered. In the queue of report_web.js. Rejects when it could not be saved
 *   await table.line(before, after)     what a change of the records (two lists of papers/index.json) changed in the table: a sentence or null. Never rejects:
 *                                       a table that cannot be counted holds no paper up
 *   await table.done(car)               the works that an entry of the car's fault memory asks for and that were done after it: { <row>: 'YYYY-MM-DD' }. Never rejects
 *   await table.oil(car)                the row of the oil for «Обслуживание» and the app's first screen, or null. Never rejects
 *   await table.step()                  at the end of a sweep: what is due is told in Telegram, once each; once more when the bridge gave the message up. In the queue. Never rejects
 *
 * Kept is papers/marks.json alone (report_store.js marks). Never logged: a row, a paper's id, a word of an answer; a mark is its kind and how it went.
 */
const H = require('./health');
const Config = require('./config');
const { dotsIn, recordsOf } = require('./report_papers');

const isNum = (v) => typeof v === 'number' && isFinite(v);
/** The fuel as printed on a receipt; diesel first: «Super Diesel». */
const DIESEL = /diesel|дизел|dizel|\bB ?7\b|(^|[^а-яё])дт([^а-яё]|$)/i, PETROL = /9[58]|100|бензин|benzin|petrol|gasoline|super|\bE ?(5|10)\b/i;
/** Works that only a car with an engine that burns something has. */
const ENGINE = ['oil', 'oil_filter', 'fuel_filter', 'spark_plugs'];
const TRIPS = 3;                // a car is not called electric by fewer trips

/**
 * rows: the car's history (car_health.js rowOf), papers: its records (recordsOf), f: BMW's values or null. An electric car's rows of the oil and the like are
 * put away, so that takes all of it: BMW tells the range and no fuel, several trips came without a fuel level, and no paper speaks of fuel or an engine.
 */
function powerOf(rows, papers, f) {
    const fuel = papers.filter((x) => x.paper.kind === 'fuel').sort((a, b) => (a.paper.date || '') < (b.paper.date || '') ? 1 : -1);
    for (const x of fuel) {
        const type = (x.paper.fuel && x.paper.fuel.type) || '';
        if (DIESEL.test(type)) return 'diesel';
        if (PETROL.test(type)) return 'petrol';
    }
    const level = (k) => !!f && !!f[k] && f[k].v > 0;
    if (fuel.length || level('fuel_l') || level('fuel_pct') || rows.some((r) => r.fuel0 > 0 || r.fuel1 > 0)) return 'fuel';
    if (papers.some((x) => x.paper.services.some((c) => ENGINE.indexOf(c) >= 0))) return null;
    return f && f.range_km && f.odo_km && rows.length >= TRIPS ? 'electric' : null;
}

function make(o) {
    const { cfg, log, rs, text, bmw } = o;
    const on = Config.choice(o.env || {}, 'RECV_HEALTH_REMIND', 'on', ['on', 'off']) === 'on';
    const kept = new Map();                     // car -> { key: [...], T }
    const said = new Map();                     // car -> its last log line of a reminder
    let failAt = -Infinity;

    const today = () => { const p = text.parts(cfg.now()); return p.y + '-' + String(p.mo).padStart(2, '0') + '-' + String(p.d).padStart(2, '0'); };

    /** What a table is made of, the papers aside: { key, o: count()'s members, rows }. */
    async function parts(car) {
        const look = car === null ? null : await rs.lookHealth(car), f = car === null ? null : await bmw.values(car), day = today(), faults = car === null ? [] : await bmw.memory(car);
        // (a history that cannot be read now, or is made anew: counted without it, and not kept)
        let rows = [], sure = true;
        if (car !== null) { try { rows = (await rs.health(car)).rows; } catch (e) { sure = false; } }
        const marks = car === null ? H.cleanMarks(null) : await rs.marks(car);
        return { key: sure ? [look, JSON.stringify(f), JSON.stringify(faults), day, marks] : null, rows, o: { today: day, marks, bmw: f, faults, dots: dotsIn(rows), currency: cfg.currency } };
    }

    /** list: of papers/index.json. */
    function counted(car, list, p) {
        const key = p.key && p.key.concat([list]), was = kept.get(car);
        if (key && was && was.key.every((x, i) => x === key[i])) return was.T;
        const papers = recordsOf(list, car), T = H.count(Object.assign({}, p.o, { car: { id: car, power: powerOf(p.rows, papers, p.o.bmw), awd: null }, papers }));
        if (key) kept.set(car, { key, T });
        return T;
    }

    async function count(car) {
        return counted(car, (await rs.papers()).papers, await parts(car));
    }

    function failure(e) {
        if (cfg.now() - failAt < 60000 && cfg.now() >= failAt) return;
        failAt = cfg.now();
        log.warn('health', { result: 'error', reason: (e && e.code) || (e && e.name) || 'error' });
    }

    async function line(before, after) {
        try {
            const had = new Set(before), has = new Set(after), other = before.filter((x) => !has.has(x)).concat(after.filter((x) => !had.has(x)));
            // (before the first trip there is no car, and the table is of the papers alone)
            const none = other.some((x) => x.car === null) && await o.newestCar() === null, cars = other.map((x) => x.car).filter((c, i, a) => (c !== null || none) && a.indexOf(c) === i), out = [];
            for (const car of cars) {
                const p = await parts(car), s = H.changed(counted(car, before, p), counted(car, after, p));
                if (s) out.push((car !== null && o.multi() ? car + ': ' : '') + s);
            }
            return out.length ? out.join('\n') : null;
        } catch (e) { failure(e); return null; }
    }

    async function mark(car, body) {
        const p = await parts(car), list = (await rs.papers()).papers, T = counted(car, list, p), again = (marks) => counted(car, list, { key: null, rows: p.rows, o: Object.assign({}, p.o, { marks }) });
        const r = H.mark(p.o.marks, body, { now: cfg.now(), T, papers: recordsOf(list, car).map((x) => x.id), again });
        if (r.marks) await rs.saveMarks(car, r.marks);
        return { status: r.status, body: r.body };
    }

    async function done(car) {
        try { return (await count(car)).done; } catch (e) { failure(e); return {}; }
    }

    async function oil(car) {
        try {
            const r = (await count(car)).answer.rows.find((x) => x.id === 'oil'), l = r && r.last;
            if (!l) return null;
            // our default interval is no term that a car can be late for, and «Обслуживание» has no word for it
            const n = r.next && r.next.by !== 'usual' ? r.next : null;
            return {
                code: 'oil', when: l.date === null || l.dateEst ? null : text.utc(l.date, '12:00'), odo: l.km === null ? null : { km: l.km, est: l.kmEst }, km: l.agoKm, ago: l.agoText,
                next: n && { km: n.km, date: n.date }, left: n ? n.leftKm : null, days: n ? n.leftDays : null
            };
        } catch (e) { failure(e); return null; }
    }

    /** One line a change, as report_bmw.js has it. */
    function told(car, f) {
        const s = JSON.stringify(f);
        if (said.get(car) === s) return;
        said.set(car, s);
        log.info('health_remind', f);
    }

    /**
     * One message of all that is due now, once: tg/queue/health-<car>-<when the last one was told>.json, then the marks that remember it. In that order, as
     * report_bmw.js tell(): after a crash in between the file (or the bridge's word that it went) is found, and nothing goes twice. A message that
     * lay in the queue for over a day is dropped by the bridge (sent.json: 'expired'): what it told is told anew.
     */
    async function remind(car) {
        const now = cfg.now(), sent = await o.sent(), idOf = (no) => 'health-' + car + '-' + no, was = await rs.marks(car);
        const gone = new Set(sent.filter((x) => x.ok === false && x.code === 'expired').map((x) => x.id)), marks = H.undelivered(was, (no) => gone.has(idOf(no)));
        if (marks !== was) await rs.saveMarks(car, marks);
        const r = H.remind(await count(car), marks, { hour: text.parts(now).h, now });
        if (!r.text) return;
        const hold = await bmw.holds();
        if (hold) return told(car, { result: 'skip', why: hold });              // nothing is noted: it goes once there is somebody to tell
        const id = idOf(r.no), found = await rs.inQueue(id) || sent.some((x) => x.id === id);
        if (!found) await rs.enqueue({ id, kind: 'health', text: text.healthMessage(car, r.text, { multi: o.multi() }), silent: false, created: now });
        await rs.saveMarks(car, r.marks);
        told(car, { result: found ? 'found' : 'queued', n: r.marks.told.filter((t) => t.at === now).length });
    }

    async function step() {
        if (!on) return;
        try {
            const last = await o.newestCar(), here = await rs.cars(), all = await rs.allMarks();
            // the car he drives, and any other he has marked something of
            for (const car of here.filter((c) => c === last || (all.has(c) && all.get(c).list.length > 0))) {
                try { await remind(car); } catch (e) { failure(e); }
            }
        } catch (e) { failure(e); }
    }

    return { count, mark, line, done, oil, step };
}

module.exports = { make, powerOf };
