'use strict';
/**
 * report_price.js - what the owner paid (server/REPORTS.md «The price»): he answers a refuel's message in Telegram with a price, the
 * bridge puts it into tg/out/prices.json, and this module finds the refuel, keeps the price in reports/<car>/prices.json and
 * queues the answer price-<n>. The words of a price and its money are fuel_price.js's, the texts report_text.js's.
 *
 *   const Pay = require('./report_price');
 *   Pay.answersOf(file)            the usable answers of a tg/out/prices.json (another process wrote it), by n
 *   Pay.match(prices, refuels)     Map(refuel -> its record): refuels: [{ odo, lo, t }]
 *   Pay.tankCost(tank, perL)       { sum, km }: what the fuel burned on a tank costs at this price, and a kilometre of it (or null)
 *   Pay.costs(fuel, prices)        puts cost and price into car_health.js view()'s fuel (the API: the top of car_health.js)
 *   const pay = Pay.make({ cfg, log, rs, text, multi, sent, ready });
 *   await pay.changed()            a cheap look (lstat): is there a prices.json that was not looked at yet
 *   await pay.step()               its new answers, one by one. Never rejects. NOT beside a sweep: both write; report_web.js queues them
 *   await pay.refresh()            the records' litres as the history has them today (the gauge was still climbing, or a late trip came)
 *   await pay.ask(car, refuel)     the examples for a refuel's message, null once the owner knows how (ASK_UNTIL prices)
 *   await pay.refuelsOf(car)       the refuels of its history;   await pay.about({ last, at, re })   the one a message of ours is about
 *                                  (both for report_papers.js, whose prices, without n, stand among these records)
 *
 * Nothing twice, nothing lost: the record is saved first, then the answer goes into the queue, then n into prices_seen.json. After
 * a crash in between the same answer gives the same record (records carry n), and its message is found in the queue or in sent.json.
 */
const Health = require('./car_health');
const Price = require('./fuel_price');

const DAY = 86400000;
const NEWEST_DAYS = 14;         // an answer to no message is about the newest refuel, at most this old
const COST_KM = 50;             // a kilometre has a price from this far on: the litres come in whole ones
const ASK_UNTIL = 3;            // a refuel's message asks for the price while the car has fewer
const { KEEP } = Price;
const FILE_KEEP = 500;          // answers looked at in the bridge's file
const N_MAX = 1e15;             // n is the time in ms or a little more; no limit by the clock: it may have been set back
const RE_RE = /^(fuel-[A-Za-z0-9-]{1,110}|price-\d{1,15})$/;
const isNum = (v) => typeof v === 'number' && isFinite(v);
const isN = (v) => Number.isSafeInteger(v) && v > 0 && v < N_MAX;
const numOr = (v) => (isNum(v) ? v : null);

/** The usable answers of the bridge's file, by n, each n once; its own process could have been taken over, so every field is looked at. */
function answersOf(file) {
    const out = new Map();
    (file && typeof file === 'object' && Array.isArray(file.prices) ? file.prices.slice(-FILE_KEEP) : []).forEach((p) => {
        if (!p || typeof p !== 'object' || !isN(p.n) || !isNum(p.at) || !(p.at > 0) || out.has(p.n)) return;
        if (!Array.isArray(p.values) || !p.values.length || p.values.length > 2 || !p.values.every((v) => isNum(v) && v > 0 && v < Price.MAX)) return;
        if ((p.per !== null && p.per !== 'l') || (p.cur !== null && Price.CURRENCIES.indexOf(p.cur) < 0)) return;
        if (p.re !== null && !(typeof p.re === 'string' && RE_RE.test(p.re))) return;
        out.set(p.n, { n: p.n, at: p.at, values: p.values.slice(), per: p.per, cur: p.cur, re: p.re });
    });
    return Array.from(out.values()).sort((a, b) => a.n - b.n);
}

/**
 * Whose price is whose, of what car_health.js sameFuel takes for the same refuel: the nearest by the odometer first, then by the
 * time (two refuels may stand near each other, and a late trip moves one by a few kilometres). Of two records as near to one
 * refuel the later answer.
 */
function match(prices, refuels) {
    const pairs = [], out = new Map(), used = new Set(), far = (a, b) => (isNum(a) && isNum(b) ? Math.abs(a - b) : Number.MAX_VALUE);
    refuels.forEach((r) => prices.forEach((p) => {
        if (Health.sameFuel(p, r, r.t)) pairs.push({ r, p, km: far(p.odo, r.odo), ms: far(p.t, r.t) });
    }));
    pairs.sort((a, b) => a.km - b.km || a.ms - b.ms || (b.p.n || 0) - (a.p.n || 0)).forEach((x) => {
        if (out.has(x.r) || used.has(x.p)) return;
        out.set(x.r, x.p);
        used.add(x.p);
    });
    return out;
}

/**
 * What it takes to fill back what a tank ({ km, litres, l100, gap, more }) burned, at this price of a litre. km: a kilometre's price, null
 * under COST_KM; with `more` some of the kilometres have no litres: then by the l/100 km of the recorded part.
 */
function tankCost(tank, perL) {
    if (!tank || tank.gap || !isNum(perL) || !isNum(tank.litres) || !(tank.litres > 0)) return null;
    const sum = tank.litres * perL;
    if (!isNum(tank.km) || tank.km < COST_KM) return { sum, km: null };
    return { sum, km: !tank.more ? sum / tank.km : isNum(tank.l100) ? tank.l100 / 100 * perL : null };
}

/** The tanks' cost and the last price, into view()'s fuel. walk() leaves the refuel that ended a tank in tank.end: used here, not shown. */
function costs(fuel, prices) {
    const list = Price.clean(prices), by = match(list, fuel.tanks.map((t) => t.end).filter(Boolean));
    fuel.tanks = fuel.tanks.map((t) => {
        const o = Object.assign({}, t, { cost: null }), p = by.get(t.end), c = p ? tankCost(t, Price.perLitre(p)) : null;
        delete o.end;
        if (c) {
            const sum = Price.about(c.sum, p.cur);
            o.cost = { sum: c.sum, km: c.km, cur: p.cur, text: (t.more ? sum.replace('≈', 'от ') : sum) + (c.km === null ? '' : ' · ' + Price.each(c.km, p.cur) + '/км') };
        }
        return o;
    });
    const last = list.filter((p) => Price.perLitre(p) !== null).pop();
    fuel.price = last ? { perL: Price.perLitre(last), cur: last.cur, at: numOr(last.t) } : null;
    return fuel;
}

function make(o) {
    const { cfg, log, rs, text } = o;
    let done = null;                    // the last answer done (prices_seen.json); null: not read yet
    let lost = false;                   // ... it was not there: the old answers in the file are no news
    let told = null;                    // what the bridge knows of `done` (tg/in/prices.json)
    let tried = null;                   // the prices.json looked at last ...
    let open = false;                   // ... and something in it could not be done: the next sweep tries again

    /** Every car's records: Map(car -> list). Rejects when one cannot be read now: saved over, the owner's prices would be gone. */
    async function books() {
        const out = new Map();
        for (const car of await rs.cars()) out.set(car, await rs.pricesToChange(car));
        return out;
    }

    /** The currency of the owner's last answer; null: none yet (a paper's price is no answer). */
    function lastCur(all) {
        let p = null;
        all.forEach((list) => list.forEach((x) => { if (!x.doc && (!p || (x.n || 0) > (p.n || 0))) p = x; }));
        return p ? p.cur : null;
    }

    async function readDone(all) {
        if (done !== null) return;
        done = await rs.pricesSeen();
        if (done !== null) return;
        // lost, or the first time: what has a record or a message is done, and so is what is over a day old (step)
        lost = true;
        const ids = (await o.sent()).map((x) => String(x.id)).concat((await rs.queueList()).map((q) => q.name.slice(0, -5)));
        done = 0;
        all.forEach((list) => list.forEach((p) => { if (isN(p.n)) done = Math.max(done, p.n); }));
        ids.forEach((id) => { const m = /^price-(\d{1,15})$/.exec(id); if (m) done = Math.max(done, Number(m[1])); });
        await rs.savePricesSeen(done);          // before the first record: after a crash right behind it that n must not pass for done
    }

    /** The refuels of a car as its history has them today, by the trips' time: [{ car, trip, r, odo, lo, t }]. */
    async function refuelsOf(car) {
        const ix = await rs.index(car), out = [];
        Object.keys(ix.trips).sort((a, b) => (ix.trips[a].sort || 0) - (ix.trips[b].sort || 0)).forEach((trip) => {
            const e = ix.trips[trip];
            ((e.health && JSON.parse(e.health)[1]) || []).forEach((r) => {
                out.push({ car, trip, r, odo: numOr(r.odo), lo: numOr(r.lo), t: isNum(r.at) ? r.at : isNum(e.end) ? e.end : e.sort || 0 });
            });
        });
        return out;
    }

    /** The notes of the refuels told (index.json tg_fuel, report_web.js fuelNotes), of every car: [{ car, trip, n }]. */
    async function notes(cars) {
        const out = [];
        for (const car of cars) {
            const ix = await rs.index(car);
            Object.keys(ix.trips).forEach((trip) => (ix.trips[trip].tg_fuel || []).forEach((n) => { if (n && (n.id || n.of)) out.push({ car, trip, n }); }));
        }
        return out;
    }

    /** The refuel of today's history that a note is about: in its own trip first. */
    async function ofNote(x) {
        const pool = await refuelsOf(x.car);
        const near = (list) => match([x.n], list).keys().next().value;
        const f = near(pool.filter((y) => y.trip === x.trip)) || near(pool);
        return f ? { f, pool, id: x.n.id || x.n.of } : null;
    }

    /**
     * What an answer is about: { f: the refuel, pool: its car's, id: the message } or null. To a refuel's message: that one, wherever
     * the refuel stands today. To the answer price-<n>: the refuel that answer was put to, or was meant for. To none: the
     * newest refuel told when it was written.
     */
    async function find(a, answers, all) {
        let x = a;
        for (;;) {
            const m = /^price-(\d+)$/.exec(x.re || ''), was = [x.n].concat(m ? Number(m[1]) : []);
            for (const [car, list] of all) {
                const rec = list.find((p) => was.indexOf(p.n) >= 0);
                if (!rec) continue;
                const pool = await refuelsOf(car), by = match(list, pool), f = pool.find((y) => by.get(y) === rec);
                if (f) return { f, pool, id: rec.id };
            }
            const next = m ? answers.find((y) => y.n === was[1] && y.n < x.n) : null;
            if (!next) break;
            x = next;
        }
        const told = await notes(all.keys());
        if (x.re && x.re.indexOf('fuel-') === 0) {
            const hit = told.find((y) => y.n.of === x.re && !y.n.gone) || told.find((y) => y.n.id === x.re);
            return hit ? ofNote(hit) : null;
        }
        const t = (y) => (isNum(y.n.t) ? y.n.t : y.n.at);
        // (a 'same' note is younger than the message it stands for)
        const fit = told.filter((y) => !y.n.gone && (!y.n.id || y.n.at <= x.at) && x.at - t(y) <= NEWEST_DAYS * DAY).sort((p, q) => t(q) - t(p));
        for (const y of fit) {
            const hit = await ofNote(y);
            if (hit) return hit;
        }
        return null;
    }

    /** The refuel of a message of ours that a photo was sent as a reply to: as find(); nothing is written. */
    async function about(x) {
        const all = new Map();
        for (const car of await rs.cars()) all.set(car, await rs.prices(car));
        return find({ n: x.last, at: x.at, re: x.re }, answersOf(await rs.readTgPrices()), all);
    }

    /** One answer: its record, then its message. */
    async function put(a, answers, all) {
        const hit = await find(a, answers, all), msg = { r: null, rec: null, cur: null };
        let car = null;
        if (hit) {
            const { f, pool } = hit, list = all.get(f.car), r = f.r, own = lastCur(all);
            car = f.car;
            // without a word of the currency: the server's, else the one he used last (9500 at home after a refuel in Skopje is no denars)
            const tries = a.cur ? [a.cur] : [cfg.currency, own].filter((c, i, l) => c && l.indexOf(c) === i);
            let j = null;
            for (const cur of tries) j = j || Price.judge(a, { litres: r.litres, more: !!r.more, cur });
            msg.r = r;
            msg.cur = j ? j.cur : a.cur || cfg.currency;
            if (j) {
                msg.rec = { n: a.n, id: hit.id, odo: f.odo, lo: f.lo, t: f.t, litres: r.litres, more: !!r.more, value: j.value, per: j.per, cur: j.cur, at: a.at };
                const held = match(list, pool).get(f);
                const next = Price.clean(list.filter((p) => p !== held && p.n !== a.n && p.id !== hit.id).concat([msg.rec]));
                await rs.savePrices(car, next);
                all.set(car, next.slice(-KEEP));
                msg.cost = tankCost(r.tank, Price.perLitre(msg.rec));
            }
        }
        const id = 'price-' + a.n;
        if (!(await rs.inQueue(id)) && !(await o.sent()).some((x) => x.id === id)) {
            await rs.enqueue({ id, kind: 'price', text: text.priceMessage(car, msg, { multi: o.multi() }), silent: false, created: cfg.now() });
        }
        log.info('report_price', { car, trip: hit ? hit.f.trip : null, n: a.n, result: !hit ? 'no_refuel' : msg.rec ? 'saved' : 'not_a_price' });
    }

    async function changed() {
        const key = await rs.lookTgPrices();
        return key !== null && key !== tried;
    }

    async function step() {
        try {
            if (!o.ready()) return;
            const key = await rs.lookTgPrices();
            if (key === null || (key === tried && !open)) return;
            tried = key;
            open = true;
            const answers = answersOf(await rs.readTgPrices());
            if (answers.length) {
                const all = await books();
                await readDone(all);
                for (const a of answers) {
                    if (a.n <= done) continue;
                    if (!(lost && cfg.now() - a.at > DAY)) await put(a, answers, all);
                    await rs.savePricesSeen(a.n);
                    done = a.n;
                }
                // (the bridge lets go of none that it does not know to be done)
                if (done !== told) { await rs.tellPrices({ v: 1, seen: done }); told = done; }
            }
            open = lost = false;
        } catch (e) {
            log.warn('report_price', { result: 'error', reason: e.code || 'error' });
        }
    }

    /**
     * The litres of a record are those of its refuel today: a gauge still climbing told 27 of the 46 l, or a trip before the pump came
     * after the answer. A record whose refuel is no longer in the history keeps what was told.
     */
    async function refresh() {
        for (const car of await rs.cars()) {
            if (!(await rs.prices(car)).length) continue;
            const list = await rs.pricesToChange(car), of = new Map();
            match(list, await refuelsOf(car)).forEach((p, f) => of.set(p, f.r));
            let n = 0;
            const next = list.map((p) => {
                const r = of.get(p);
                if (!r || !isNum(r.litres) || (r.litres === p.litres && !!r.more === !!p.more)) return p;
                n++;
                return Object.assign({}, p, { litres: r.litres, more: !!r.more });
            });
            if (n) await rs.savePrices(car, next);
        }
    }

    const ask = async (car, r) => ((await rs.prices(car)).length >= ASK_UNTIL ? null : Price.example(cfg.currency, r.litres));

    return { changed, step, refresh, ask, refuelsOf, about };
}

module.exports = { make, answersOf, match, tankCost, costs, COST_KM, ASK_UNTIL, NEWEST_DAYS, RE_RE };
