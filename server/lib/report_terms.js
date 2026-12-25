'use strict';
/**
 * report_terms.js - the service intervals that a person said aloud, in the receiver (server/VOICE.md «Intervals»): what the bridge has to know for them, and
 * what it understood handed on to the table of the car's state, which keeps them as marks of his own, the very ones that the app makes by hand. So he undoes them there too.
 *
 *   const RT = require('./report_terms');
 *   const spoken = RT.make({ log, rs, names, newestCar, intervals });      intervals: report_health.js table.intervals; names: async (car) => how it is called: ['BMW X3 G01', 'X3']
 *   await spoken.told()                  { cars: [{ car, here, names }], mine: { all: [row], last: [row] } } for the manifest. here: the car that drove last;
 *                                        mine: of that car, the rows with an interval of his own, and those of the last time he set some. Never rejects
 *   await spoken.take(id, at, terms)     terms: { car, list } as report_papers.js took it from the bridge's job (list: Terms.clean), id: what was said, at: when he
 *                                        said it. -> true: all of it is written, or was before; false: it cannot be and never will. Rejects when it could not
 *                                        be saved now: the next look tries again, under the same id. In the queue of report_web.js
 *
 * A row whose interval he has changed since he said this, by hand or by a later word (the bridge may have been slower with this one), stays as he left it. Logged: { kind: 'said', result, n }: never a row, a number or a car's name.
 */
const crypto = require('crypto');
const Terms = require('./terms');

const NAMES = 6, CARS = 20;
const isNum = (v) => typeof v === 'number' && isFinite(v);

/** The last mark of an interval for each row, the newest first: [{ row, at: when he made or said it, own, once }]; once: the thing said that it is of, or, when it was made by hand, the first mark of that request (health.js together()). */
function latest(marks) {
    const out = new Map(), of = new Map(), first = new Map();
    // (what is said in one breath with several terms is several marks: the first has the id, the others follow from it as health.js intervals() makes them)
    marks.seen.concat(marks.list.map((m) => m.id)).filter(Terms.isSaid).forEach((id) => {
        of.set(id, id);
        for (let i = 1; i <= Terms.MAX * 2; i++) of.set(crypto.createHash('sha256').update(id + ':' + i).digest('hex').slice(0, 32), id);
    });
    // (the marks of one request have one n)
    marks.list.forEach((m) => { if (m.do === 'interval' && !first.has(m.n)) first.set(m.n, m.id); });
    const onceOf = (m) => of.get(m.id) || of.get(first.get(m.n)) || first.get(m.n);
    marks.list.filter((m) => m.do === 'interval' && m.rows).sort((a, b) => b.n - a.n)
        .forEach((m) => m.rows.forEach((row) => { if (!out.has(row)) out.set(row, { row, at: isNum(m.said) ? m.said : m.at, own: m.km !== null || m.months !== null, once: onceOf(m) }); }));
    return Array.from(out.values());
}

function make(o) {
    const { log, rs } = o;

    async function told() {
        const none = { cars: [], mine: { all: [], last: [] } };
        try {
            const ids = await rs.cars(), here = await o.newestCar(), list = [];
            for (const car of ids.slice(0, CARS)) {
                const names = await Promise.resolve(o.names(car)).catch(() => []);
                list.push({ car, here: car === here, names: names.filter((s) => typeof s === 'string' && s).slice(0, NAMES).map((s) => s.slice(0, 40)) });
            }
            if (here === null || ids.indexOf(here) < 0) return Object.assign(none, { cars: list });
            const his = latest(await rs.marks(here)).filter((x) => x.own && Terms.IDS.indexOf(x.row) >= 0);
            return { cars: list, mine: { all: his.map((x) => x.row), last: his.filter((x) => x.once === his[0].once).map((x) => x.row) } };
        } catch (e) {
            // (what he said is worth more than this: without a car he is told so)
            log.warn('health', { kind: 'said', result: 'error', reason: (e && e.code) || 'error' });
            return none;
        }
    }

    async function take(id, at, terms) {
        const end = (ok, result, n) => { log.info('health', { kind: 'said', result, n }); return ok; };
        if (!terms || (await rs.cars()).indexOf(terms.car) < 0) return end(false, 'refused', 0);
        const later = latest(await rs.marks(terms.car)).filter((x) => isNum(at) && x.at > at && x.once !== Terms.idOf(id)).map((x) => x.row);
        const list = terms.list.map((x) => ({ rows: x.rows.filter((r) => later.indexOf(r) < 0), km: x.km, months: x.months })).filter((x) => x.rows.length);
        if (!list.length) return end(true, 'later', 0);
        const r = await o.intervals(terms.car, { id: Terms.idOf(id), list, at });
        return end(r.ok, !r.ok ? 'refused' : r.known ? 'known' : 'written', r.ok ? r.marks.length : 0);
    }

    return { told, take };
}

module.exports = { make, latest };
