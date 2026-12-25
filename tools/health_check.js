'use strict';
/**
 * health_check.js - checks the table of the car's technical state (server/HEALTH.md; server/lib/health.js, health_rows.js): pure functions, so
 * no server, no file, no network and no clock. Every car, shop and number is made up.
 *
 *   node tools/health_check.js [--verbose] [--only=1,2,7]
 *   node tools/health_check.js --answers=FILE       writes the answers of the made-up cars as JSON (what the app is built against) and ends
 *
 * One line per failed check (every one with --verbose), exit 1 on any failure.
 *   1. A paper's words: replaced, bought, checked, advised, topped up, front and rear, several works, a voice record, the owner's own works.
 *   2. The rows of a car: petrol, diesel, electric, all-wheel drive, not known.
 *   3. The last time: two papers of one visit, a part bought before, no odometer, no date, an odometer that goes back or is another car's, a new cluster.
 *   4. What a correction, a deletion and a mark on a deleted paper do.
 *   5. BMW: its list, its term, one of before the change, a counter not reset, the least of the whole list, the battery.
 *   6. Whose interval wins and how it is said; «скоро» at 1 000 km and 30 days, to the kilometre and the day; the month by the trips.
 *   7. The questions: front or rear, answered, put away, a paper that is gone.
 *   8. The marks: every refusal, the same id twice, rev, undo; a broken file.
 *   9. The line of a paper's answer.
 *  10. Reminders: once at «скоро», once at «пора», never again by a correction, never at night; a new change begins anew.
 *  11. The table: the order, the shape of every answer, the sheet for a workshop.
 *  12. What is not done: a receipt under any title, a refusal, an offer, a look, a top-up, several works in one line, belts.
 *  13. What is not known: kilometres without an odometer, a term of kilometres alone, a next visit for nobody knows what, an old advice.
 *  14. The car's fault memory: an entry that asks for a work of the table, before and after that work; one that is not to be put off beside «Ничего не просрочено».
 */
const fs = require('fs');
const path = require('path');
const lib = (f) => require(path.join(__dirname, '..', 'server', 'lib', f));
const H = lib('health.js'), Rows = lib('health_rows.js'), Paper = lib('paper.js');

const args = process.argv.slice(2), verbose = args.indexOf('--verbose') >= 0, only = (args.find((a) => /^--only=/.test(a)) || '').slice(7).split(',').filter(Boolean);
const answers = (args.find((a) => /^--answers=/.test(a)) || '').slice(10);
let count = 0, failed = 0;
function ok(name, cond, more) {
    count++;
    if (!cond) failed++;
    if (!cond || verbose) console.log((cond ? 'ok   ' : 'FAIL ') + name + (cond || more === undefined ? '' : ': ' + (typeof more === 'string' ? more : JSON.stringify(more))));
}
const eq = (name, got, want) => ok(name, JSON.stringify(got) === JSON.stringify(want), 'got ' + JSON.stringify(got) + ', want ' + JSON.stringify(want));

/* ---------------- made-up things ---------------- */

const DAY = 86400000, TODAY = '2026-12-24', ms = (date, hour) => Date.UTC(+date.slice(0, 4), date.slice(5, 7) - 1, +date.slice(8)) + (hour === undefined ? 10 : hour) * 3600000;
const NOW = ms(TODAY, 12), CAR = { id: 'car1', power: 'petrol', awd: true };
const NONE = H.cleanMarks(null);
const line = (name, type, sum, orig) => ({ name, orig: orig || null, type: type || 'work', qty: 1, sum: sum === undefined ? null : sum });
let made = 0;
/** A record of papers/index.json; the paper goes through paper.js, as a real one does. */
function rec(id, p, more) {
    const paper = Paper.again(Object.assign({ kind: 'service', title: 'Заказ-наряд', pages: [1], date: null, time: null, seller: null, cur: 'EUR', total: null, odo: null, fuel: null, items: [], services: [], next: null, unclear: null }, p), NOW + 400 * DAY);
    if (p.until) paper.until = p.until;
    return Object.assign({ id: id || 1700000000000 + (++made) + '-1', paper }, more || {});
}
/** The ends of trips: from 30 000 km on 1.1.2026 so many km a day. */
const drive = (from, km0, perDay, to) => { const out = []; for (let t = ms(from); t <= ms(to || TODAY, 8); t += 5 * DAY) out.push([t, Math.round(km0 + (t - ms(from)) / DAY * perDay)]); return out; };
const DOTS = [[ms('2026-01-01'), 30000], [ms('2026-06-29'), 36000], [ms('2026-12-23'), 42000]];
const count1 = (o) => H.count(Object.assign({ today: TODAY, car: CAR, papers: [], marks: NONE, bmw: null, dots: DOTS, currency: 'EUR' }, o));
const row = (T, id) => T.answer.rows.find((r) => r.id === id) || null;
const hex = (n) => String(n).padStart(32, '0');
/** Marks made as the app makes them, one after another; fails loudly when one is refused. */
function marked(o, bodies) {
    let marks = NONE;
    bodies.forEach((b, i) => {
        const again = (m) => count1(Object.assign({}, o, { marks: m })), r = H.mark(marks, Object.assign({ id: hex(i + 1), rev: marks.n }, b), { now: NOW, T: again(marks), papers: (o.papers || []).map((x) => x.id), again });
        if (r.status !== 201) throw new Error('a mark of a check was refused: ' + JSON.stringify([b, r.status, r.body.error, r.body.field]));
        marks = r.marks;
    });
    return marks;
}

/* ---------------- the made-up cars of the answers ---------------- */

function cars() {
    const full = {
        papers: [
            rec('1700000000001-1', { date: '2025-04-12', odo: 24100, seller: 'Auto Servis Primer', items: [line('Замена моторного масла и фильтра', 'work', 40), line('Масло 5W-30, 5 л', 'fluid', 60), line('Масляный фильтр', 'part', 12)], services: ['oil', 'oil_filter'] }),
            rec('1700000000002-1', { date: '2026-02-20', odo: 31700, seller: 'Auto Servis Primer', items: [line('Замена моторного масла и фильтра', 'work', 45), line('Масло 0W-30, 5 л', 'fluid', 74), line('Масляный фильтр', 'part', 14), line('Замена фильтра салона', 'work', 10), line('Фильтр салона угольный', 'part', 28)], services: ['oil', 'oil_filter', 'cabin_filter'], next: { km: 41700, date: '2027-02-20' } }),
            rec('1700000000003-1', { date: '2026-10-02', seller: 'Magazin Delovi', kind: 'other', title: 'Чек магазина запчастей', items: [line('Колодки тормозные передние', 'part', 85)] }),
            rec('1700000000004-1', { date: '2026-10-09', odo: 39420, seller: 'Kočnice Plus', items: [line('Замена передних колодок', 'work', 40), line('Проверка задних колодок и дисков')], services: ['brake_pads'] }),
            rec('1700000000005-1', { date: '2026-11-14', seller: 'Vulkan Test', title: 'Шиномонтаж', items: [line('Сезонная смена колёс, зимние', 'work', 30), line('Балансировка 4 колёс', 'work', 16)], services: ['wheel_swap'] }),
            rec('1700000000006-1', { date: '2025-11-08', odo: 28400, seller: 'Vulkan Test', items: [line('Шина зимняя 225/40 R18', 'part', 520), line('Монтаж шин', 'work', 30)], services: ['tyres'] }),
            rec('1700000000007-1', { date: '2024-11-20', odo: 20100, seller: 'Auto Servis Primer', items: [line('Замена тормозной жидкости', 'work', 35)], services: ['brake_fluid'] }),
            rec('1700000000008-1', { date: '2024-03-15', odo: 14100, seller: 'Vulkan Test', items: [line('Шина летняя 225/40 R18', 'part', 480)], services: ['tyres'] }),
            rec('1700000000009-1', { date: '2026-05-16', seller: 'Auto Servis Primer', odo: 34600, items: [line('Замена масла в муфте полного привода', 'work', 60), line('Масло муфты', 'fluid', 38)], services: ['drive_oil'] }),
            rec('1700000000010-1', { date: '2026-01-15', kind: 'insurance', title: 'Полис страхования', seller: 'Osiguranje Test', total: 320, until: '2027-01-14' }),
            rec('1700000000011-1', { date: '2026-12-20', kind: 'road', title: 'Виньетка, Словения', total: 16, until: '2026-12-27' }),
            rec('1700000000012-1', { date: '2026-06-25', odo: 35900, seller: 'Klima Test', items: [line('Заправка кондиционера', 'work', 55), line('Развал-схождение', 'work', 40)], services: ['aircon', 'alignment'] }),
            rec('1700000000013-1', { date: '2026-08-30', seller: 'Auto Servis Primer', items: [line('Рекомендуется замена передних и задних дисков'), line('Диагностика ходовой', 'work', 20)], services: ['diagnostics'] }),
            rec('1700000000014-1', { date: '2024-09-01', odo: 18000, seller: 'Auto Servis Primer', items: [line('Замена воздушного фильтра', 'work', 8), line('Замена свечей зажигания', 'work', 50), line('Антифриз, замена', 'work', 45)], services: ['air_filter', 'spark_plugs', 'coolant'] }),
            rec('1700000000015-1', { date: '2026-12-05', seller: 'Magazin Delovi', kind: 'other', title: 'Чек магазина запчастей', items: [line('Топливный фильтр', 'part', 31)] })
        ],
        dots: [[ms('2024-01-05'), 12500], [ms('2025-01-05'), 20900]].concat(drive('2026-01-01', 30000, 34)),
        bmw: {
            odo_km: { v: 42180, t: ms('2026-12-23', 18) }, service_km: { v: 6400, t: ms('2026-12-23', 18) }, service_ym: { v: 202703, t: ms('2026-12-23', 18) }, batt: { v: 200, t: ms('2026-12-23', 18) },
            cbs: { v: [{ id: 1, code: 'oil', ym: 202710, km: 6400, status: 'OK' }, { id: 3, code: 'brake_fluid', ym: 202703, km: null, status: 'OK' }, { id: 6, code: 'pads_rear', ym: null, km: 21000, status: 'OK' }, { id: 100, code: 'vehicle_check', ym: 202710, km: null, status: 'OK' }, { id: 32, code: 'inspection', ym: 202806, km: null, status: 'OK' }], t: ms('2026-12-23', 18) }
        }
    };
    full.marks = marked(full, [{ do: 'done', row: 'battery', date: '2023-10-01' }, { do: 'interval', row: 'oil', km: 10000, months: 12 }, { do: 'done', row: 'wipers', date: '2026-09-10' }, { do: 'done', row: 'registration', date: '2026-01-20', next: { date: '2027-01-20' } }]);
    const fresh = { papers: [], dots: [], car: { id: 'car2', power: null, awd: null } };
    const old = {
        car: { id: 'car3', power: 'diesel', awd: false }, dots: drive('2026-07-01', 181000, 40),
        papers: [
            rec('1700000000101-1', { date: '2024-06-10', odo: 158200, seller: 'Garaža Stara', items: [line('Замена масла и фильтра', 'work', 70)], services: ['oil', 'oil_filter'] }),
            rec('1700000000102-1', { date: '2022-05-05', odo: 131000, seller: 'Garaža Stara', items: [line('Замена тормозной жидкости', 'work', 30), line('Замена антифриза', 'work', 40), line('Топливный фильтр', 'part', 35)], services: ['brake_fluid', 'coolant', 'fuel_filter'] }),
            rec('1700000000103-1', { date: '2018-03-01', odo: 92000, items: [line('Замена ремня ГРМ с роликами и помпой', 'work', 400)], services: [] }),
            rec('1700000000104-1', { date: '2025-09-01', odo: 171500, items: [line('Замена тормозных колодок', 'work', 60)], services: ['brake_pads'] }),
            rec('1700000000105-1', { date: '2025-12-01', kind: 'insurance', title: 'Полис страхования', total: 210 }),
            rec('1700000000106-1', { date: null, odo: null, items: [line('Замена аккумулятора', 'work', 90)], services: ['battery'] })
        ]
    };
    const quarrel = {
        dots: drive('2026-01-01', 30000, 34), car: { id: 'car4', power: 'petrol', awd: null },
        papers: [
            rec('1700000000201-1', { date: '2026-12-10', odo: 41600, items: [line('Замена масла и фильтра', 'work', 110)], services: ['oil', 'oil_filter'], next: { km: 56600, date: '2027-12-10' } }),
            rec('1700000000202-1', { date: '2024-08-01', odo: 17900, items: [line('Замена тормозной жидкости', 'work', 30)], services: ['brake_fluid'] }),
            rec('1700000000203-1', { date: '2026-09-15', odo: 58000, items: [line('Замена задних колодок', 'work', 90)], services: ['brake_pads'] })
        ],
        bmw: {
            odo_km: { v: 42160, t: ms('2026-12-23', 18) },
            cbs: { v: [{ id: 1, code: 'oil', ym: 202612, km: 200, status: 'PENDING' }, { id: 3, code: 'brake_fluid', ym: 202708, km: null, status: 'OK' }, { id: 6, code: 'pads_rear', ym: null, km: 30000, status: 'OK' }], t: ms('2026-12-23', 18) }
        }
    };
    const electric = {
        car: { id: 'car5', power: 'electric', awd: false }, dots: drive('2026-03-01', 9000, 50),
        papers: [rec('1700000000301-1', { date: '2026-03-20', odo: 9900, seller: 'EV Servis', items: [line('Замена фильтра салона', 'work', 20)], services: ['cabin_filter'] })],
        bmw: { odo_km: { v: 23900, t: ms('2026-12-23', 18) }, cbs: { v: [{ id: 3, code: 'brake_fluid', ym: 202803, km: null, status: 'OK' }], t: ms('2026-12-23', 18) } }
    };
    return { full, new: fresh, old, disagree: quarrel, electric };
}

/** What the app is built against: the answers of these cars and of each mark on the full one. */
function writeAnswers(file) {
    const all = cars(), out = { get: {}, mark: {} };
    Object.keys(all).forEach((k) => { out.get[k] = count1(all[k]).answer; });
    const o = all.full, again = (m) => count1(Object.assign({}, o, { marks: m })), papers = o.papers.map((x) => x.id);
    const say = (name, body, from) => {
        const marks = from || o.marks, r = H.mark(marks, Object.assign({ id: hex(100 + Object.keys(out.mark).length), rev: marks.n }, body), { now: NOW, T: again(marks), papers, again });
        out.mark[name] = { request: Object.assign({ id: hex(100 + Object.keys(out.mark).length), rev: marks.n }, body), status: r.status, answer: r.body };
        return r.marks;
    };
    const after = say('done', { do: 'done', row: 'oil', date: '2026-12-24', km: 42180 });
    say('done_axles', { do: 'done', rows: ['discs_front', 'discs_rear'], date: '2026-12-01', km: null });
    say('done_wheels', { do: 'done', row: 'wheel_swap', date: '2026-12-01', set: 'winter' });
    say('done_until', { do: 'done', row: 'insurance', date: '2026-12-24', next: { date: '2027-12-23' } });
    say('checked', { do: 'checked', row: 'discs_front', date: '2026-12-24' });
    say('interval', { do: 'interval', row: 'oil', km: 7500, months: null });
    say('interval_usual', { do: 'interval', row: 'oil', km: null, months: null });
    say('hide', { do: 'hide', row: 'aircon', on: true });
    say('mute', { do: 'mute', row: 'oil', on: true });
    say('undo', { do: 'undo', of: hex(100) }, after);
    say('known', { do: 'done', row: 'oil', date: '2026-12-24', km: 42180, id: hex(100) }, after);
    const q = all.old, ask = count1(q).answer.asks[0], qa = (m) => count1(Object.assign({}, q, { marks: m }));
    const got = again(o.marks).answer.asks.find((a) => a.kind === 'fitted');
    say('answer_fitted', got.options[0].mark);
    say('answer_not_yet', got.options[1].mark);
    ['answer_front', 'answer_unknown'].forEach((name, i) => {
        const body = Object.assign({ id: hex(200 + i), rev: 0 }, ask.options[i ? ask.options.length - 1 : 0].mark), r = H.mark(NONE, body, { now: NOW, T: qa(NONE), papers: q.papers.map((x) => x.id), again: qa });
        out.mark[name] = { request: body, status: r.status, answer: r.body };
    });
    say('bad_mark', { do: 'fly' });
    say('no_row', { do: 'done', row: 'wings', date: '2026-12-24' });
    say('no_paper', { do: 'done', row: 'oil', paper: '1600000000000-1' });
    say('no_mark', { do: 'undo', of: hex(999) });
    say('bad_date', { do: 'done', row: 'oil', date: '2026-12-25' });
    say('bad_km', { do: 'done', row: 'oil', date: '2026-12-24', km: 421800 });
    say('bad_interval', { do: 'interval', row: 'oil', km: 100 });
    say('bad_next', { do: 'done', row: 'insurance', date: '2026-12-24', next: { date: '2026-01-01' } });
    say('changed', { do: 'done', row: 'oil', date: '2026-12-23', km: 42100, rev: o.marks.n }, after);
    fs.writeFileSync(file, '{"get":{\n' + Object.keys(out.get).map((k) => JSON.stringify(k) + ':' + JSON.stringify(out.get[k])).join(',\n') + '\n},"mark":{\n' + Object.keys(out.mark).map((k) => JSON.stringify(k) + ':' + JSON.stringify(out.mark[k])).join(',\n') + '\n}}\n');
}
if (answers) { writeAnswers(answers); process.exit(0); }

/* ---------------- the checks ---------------- */

const all = [];
const part = (n, fn) => all.push([String(n), fn]);
/** What a paper says, short: 'done:oil', 'bought:pads_front', a '?' when the place is not said. */
const said = (p, opts) => Rows.reads(rec(null, p).paper, opts).facts.map((f) => f.kind + ':' + f.rows.join('+') + (f.what ? '?' : '')).sort();
const oil = (id, date, odo, more) => rec(id, Object.assign({ date, odo, items: [line('Замена масла и фильтра', 'work', 100)], services: ['oil', 'oil_filter'] }, more || {}));
const fluid = (id, date, odo) => rec(id, { date, odo, items: [line('Замена тормозной жидкости', 'work', 30)], services: ['brake_fluid'] });

part(1, () => {
    const W = (name, services, more) => said(Object.assign({ items: [].concat(name).map((n) => (typeof n === 'string' ? line(n) : n)), services: services || [] }, more || {}));
    const both = 'pads_front+pads_rear';
    eq('«проверка тормозов» is no new brake, though the work is named', W('Проверка тормозов', ['brake_pads', 'brake_discs']), ['checked:discs_front+discs_rear', 'checked:' + both]);
    eq('«проверка колодок»', W('Проверка толщины колодок', ['brake_pads']), ['checked:' + both]);
    eq('«замена передних колодок»', W('Замена передних колодок', ['brake_pads']), ['done:pads_front']);
    eq('... and the rear ones looked at', W(['Замена передних колодок', line('Колодки', 'part', 50), 'Проверка задних колодок'], ['brake_pads']), ['checked:pads_rear', 'done:pads_front']);
    eq('... with a sensor', W('Замена задних колодок и датчика износа', ['brake_pads']), ['done:pads_rear']);
    eq('new wipers are no cleaning («очист» is in their name)', W(line('Щётки стеклоочистителя', 'part', 20), ['wipers'], { title: 'Заказ-наряд' }), ['done:wipers']);
    eq('a sensor alone', W(line('Датчик износа колодок', 'part')), []);
    eq('front or rear is not said', W('Замена тормозных колодок', ['brake_pads']), ['done:' + both + '?']);
    eq('the work alone, no lines', said({ services: ['brake_pads'] }), ['done:' + both + '?']);
    eq('both axles in one line', W('Замена тормозных колодок, передняя и задняя ось', ['brake_pads']), ['done:' + both]);
    eq('Serbian print', said({ items: [line('Колодки', 'part', 80, 'Pločice prednje'), line('Работа', 'work', 20, 'Zamena zadnjih diskova kočnica')], services: ['brake_pads', 'brake_discs'] }), ['done:discs_rear', 'done:pads_front']);
    eq('German print', said({ items: [line('Диски', 'part', 80, 'Bremsscheiben hinten'), line('Работа', 'work', 20, 'Bremsbeläge vorne ersetzt')], services: ['brake_pads', 'brake_discs'] }), ['done:discs_rear', 'done:pads_front']);
    eq('a word that begins like «передний» is none', W('Замена колодок перед поездкой', ['brake_pads']), ['done:' + both + '?']);
    eq('advised is not done', W('Рекомендуется замена задних колодок', ['brake_pads']), ['advised:pads_rear']);
    eq('«замена не требуется»', W('Колодки передние: замена не требуется', ['brake_pads']), ['checked:pads_front']);
    eq('taken off and put back', W('Снятие и установка колодок'), ['checked:' + both]);
    eq('a shop: bought', W(line('Колодки тормозные передние', 'part', 60), ['brake_pads'], { title: 'Чек магазина' }), ['bought:pads_front']);
    eq('... also without the work being named', W(line('Колодки тормозные передние', 'part', 60), [], { title: 'Чек', kind: 'other' }), ['bought:pads_front']);
    eq('... with a mileage it is a workshop', W(line('Колодки тормозные передние', 'part', 60), ['brake_pads'], { title: 'Чек', odo: 40000 }), ['done:pads_front']);
    eq('... by the owner own choice of works', said({ title: 'Чек', items: [line('Передние колодки', 'part', 60)], services: ['brake_pads'] }, { chosen: true }), ['done:pads_front']);
    eq('his choice without that work', said({ items: [line('Замена масла')], services: [] }, { chosen: true }), ['checked:oil']);
    eq('a fuel receipt with a can of oil', said({ kind: 'fuel', title: 'Заправка', items: [line('Масло 5W-30 1 л', 'fluid', 15)] }), ['bought:oil']);
    eq('several works', W(['Замена масла и масляного фильтра', 'Фильтр салона, замена', 'Замена свечей', 'Замена антифриза', 'Замена масла АКПП', 'Замена ремня ГРМ с роликами'], ['oil', 'cabin_filter']), ['done:belt', 'done:cabin_filter', 'done:coolant', 'done:gearbox_oil', 'done:oil', 'done:spark_plugs']);
    eq('the oil of the gearbox is not the engine own', W('Замена масла в коробке', ['gearbox_oil']), ['done:gearbox_oil']);
    eq('the oil of the coupling, by the words', W(['Замена масла в муфте'], ['drive_oil']), ['done:coupling_oil']);
    eq('... not said where', said({ services: ['drive_oil'] }), ['done:coupling_oil+transfer_oil+axle_oil?']);
    // one line, several places: the first that was looked for took the whole list, and the others had no record
    [
        ['Замена масла и фильтра: задний редуктор и муфта', ['done:axle_oil', 'done:coupling_oil']], ['Замена масла и фильтра: муфта Haldex и задний редуктор', ['done:axle_oil', 'done:coupling_oil']],
        ['Замена масла и фильтра заднего моста и Haldex', ['done:axle_oil', 'done:coupling_oil']], ['Замена масла АКПП/раздатки/редуктора', ['done:axle_oil', 'done:gearbox_oil', 'done:transfer_oil']],
        ['Замена масла двигателя и коробки', ['done:gearbox_oil', 'done:oil']], ['Рекомендуется замена масла: редуктор и муфта', ['advised:axle_oil', 'advised:coupling_oil']],
        ['Проверка уровня масла: редуктор и раздатка', ['checked:axle_oil', 'checked:transfer_oil']],
        // one place in two words is no list, nor are two of the same kind, nor a filter
        ['Замена масла в муфте заднего моста', ['done:coupling_oil']], ['Замена масла муфты заднего редуктора', ['done:coupling_oil']], ['Замена масла в переднем и заднем редукторах', ['done:axle_oil']],
        ['Замена масла и масляного фильтра', ['done:oil']], ['Замена масла, проверка редуктора', ['done:oil']]
    ].forEach(([name, want]) => eq('a list of places: ' + name, W(name).slice().sort(), want));
    eq('... with the drive said in one word, and the print beside it', said({ items: [line('Замена масла и фильтра: задний редуктор и муфта', 'work', 60, 'Mehanika: задний мост и Haldex'), line('Масло муфты', 'fluid', 20)], services: ['drive_oil'] }).slice().sort(), ['done:axle_oil', 'done:coupling_oil']);
    eq('two oils in one line', W('Масло моторное и масло коробки', ['oil', 'gearbox_oil']), ['done:gearbox_oil', 'done:oil']);
    eq('a top-up is no change', W('Долив масла 1 л', ['oil']), ['part:oil']);
    eq('the filter alone is no change', W([line('Масляный фильтр', 'part', 9), 'Работа'], ['oil_filter']), ['part:oil']);
    eq('«смена шин» of the season is no new tyre', W('Сезонная смена шин', ['wheel_swap']), ['done:wheel_swap']);
    eq('new winter tyres', W([line('Шина зимняя 225/40', 'part', 400), 'Монтаж шин'], ['tyres']), ['done:tyres_winter']);
    eq('new tyres of no season', W([line('Шина 225/40', 'part', 400), 'Монтаж шин'], ['tyres']), ['done:tyres_summer+tyres_winter+tyres_all?']);
    eq('the season of a change of wheels', Rows.reads(rec(null, { items: [line('Сезонная смена колёс, зимние')], services: ['wheel_swap'] }).paper).facts[0].set, 'winter');
    eq('works of no row', W(['Мойка', 'Диагностика'], ['wash', 'diagnostics', 'software', 'body', 'suspension']), []);
    eq('a battery that was looked at', W('Диагностика аккумулятора', ['battery']), ['checked:battery']);
    eq('by voice: the work is done, though only the oil was paid', said({ title: 'Замена масла', items: [line('Масло 5W-30', 'fluid', 40)], services: ['oil'] }, { spoken: true }), ['done:oil']);
    eq('by voice: bought', said({ title: 'Колодки', items: [line('Передние колодки', 'part', 40)] }, { spoken: true }), ['bought:pads_front']);
    eq('... with the mileage said too', said({ title: 'Покупка колодок, работа потом', odo: 40000, items: [line('Передние колодки', 'part', 40)] }, { spoken: true }), ['bought:pads_front']);
    eq('a policy, a vignette', [said({ kind: 'insurance', title: 'Полис страхования', total: 100 }), said({ kind: 'road', title: 'Виньетка Словении', total: 16 }), said({ kind: 'road', title: 'Парковка', total: 2 })], [['done:insurance'], ['done:vignette'], []]);
    const f = Rows.reads(rec(null, { items: [line('Замена масла и масляного фильтра', 'work', 40), line('Масло', 'fluid', 60.5), line('Масляный фильтр', 'part', 10), line('Мойка', 'work', 7)], services: ['oil', 'oil_filter'] }).paper).facts[0];
    eq('the sum of a work: each of its lines once', [f.sum, f.part], [110.5, 'Масло']);
    eq('works that paper.js will know', Rows.reads(Object.assign(rec(null, {}).paper, { services: ['belt', 'coupling_oil', 'registration'] })).facts.map((x) => x.kind + ':' + x.rows + (x.what ? '?' : '')), ['done:belt,aux_belt?', 'done:coupling_oil', 'done:registration']);
    // every work that paper.js knows is known here: a new one there must be given a place
    const nowhere = ['oil_filter', 'diagnostics', 'software', 'suspension', 'body', 'wash'];
    eq('no work of paper.js is forgotten', Object.keys(Paper.SERVICE_RU).filter((c) => nowhere.indexOf(c) < 0 && !Rows.reads(rec(null, { services: [c] }).paper).facts.length), []);
    ok('every row has a group and says why it has no term', Rows.ROWS.every((r) => Rows.GROUPS.some((g) => g.id === r.group) && (r.usual || r.none)));
});

part(2, () => {
    const ids = (car, more) => count1(Object.assign({ car: Object.assign({ id: 'x' }, car) }, more || {})).answer.rows.map((r) => r.id), has = (l, x) => l.indexOf(x) >= 0;
    const petrol = ids({ power: 'petrol', awd: false }), diesel = ids({ power: 'diesel', awd: true }), ev = ids({ power: 'electric', awd: false }), none = ids({ power: null, awd: null });
    ok('petrol: plugs, no fuel filter, no transfer case', has(petrol, 'spark_plugs') && has(petrol, 'oil') && !has(petrol, 'fuel_filter') && !has(petrol, 'transfer_oil'));
    ok('diesel: a fuel filter, no plugs', has(diesel, 'fuel_filter') && !has(diesel, 'spark_plugs') && has(diesel, 'oil'));
    ok('electric: nothing of an engine', !['oil', 'air_filter', 'spark_plugs', 'belt', 'fuel_filter', 'gearbox_oil'].some((x) => has(ev, x)) && has(ev, 'brake_fluid') && has(ev, 'battery') && has(ev, 'cabin_filter'));
    ok('not known: no oil is asked for before anything speaks of it', !has(none, 'oil') && !has(none, 'spark_plugs') && has(none, 'pads_front'));
    const some = ids({ power: 'fuel', awd: null });
    ok('it burns something: oil, but neither plugs nor a fuel filter for certain', has(some, 'oil') && !has(some, 'spark_plugs') && !has(some, 'fuel_filter'));
    ok('... a paper about it brings the row', has(ids({ power: null, awd: null }, { papers: [oil('1700000000001-1', '2026-02-01', 31000)] }), 'oil'));
    const stray = [oil('1700000000001-1', '2026-02-01', 31000)], o = { car: { id: 'x', power: 'electric', awd: false }, papers: stray };
    ok('a paper about the oil of an electric car is another car own', !has(ids(o.car, o), 'oil'));
    ok('... what the owner typed is shown', has(ids(o.car, { marks: marked(o, [{ do: 'done', row: 'oil', date: '2026-02-01' }]) }), 'oil'));
    ok('the coupling of a car with two driven wheels: the paper says that there is one', has(ids({ power: 'petrol', awd: false }, { papers: [rec(null, { date: '2026-05-01', items: [line('Замена масла в муфте')], services: ['drive_oil'] })] }), 'coupling_oil'));
});

part(3, () => {
    const L = (papers, more, id) => { const r = row(count1(Object.assign({ papers }, more || {})), id || 'oil'); return r && r.last ? [r.last.date, r.last.km, r.last.kmEst] : null; };
    const a = oil('1700000000001-1', '2026-03-10', 32300), b = oil('1700000000002-1', '2026-09-05', 38100);
    eq('the newest counts, whatever the order', [L([a, b]), L([b, a])], [['2026-09-05', 38100, false], ['2026-09-05', 38100, false]]);
    // one visit, two papers
    const c = oil('1700000000003-1', '2026-09-08', null, { items: [line('Замена масла', 'work', 100)] }), T = count1({ papers: [b, c, a] }), h = row(T, 'oil').history;
    eq('two papers of a visit are one line, the older one another', h.map((x) => [x.date, x.papers.slice().sort(), x.sum]), [['2026-09-05', ['1700000000002-1', '1700000000003-1'], 100], ['2026-03-10', ['1700000000001-1'], 100]]);
    eq('... with the printed mileage', L([c, b]), ['2026-09-05', 38100, false]);
    eq('eight days apart are two', row(count1({ papers: [b, oil(null, '2026-09-13', null)] }), 'oil').history.length, 2);
    eq('near in days, far in printed kilometres: two', row(count1({ papers: [oil(null, '2026-06-20', 35100), oil(null, '2026-06-26', 35900)] }), 'oil').history.length, 2);
    // bought, then fitted
    const shop = (date) => rec('1700000000004-1', { date, title: 'Чек магазина', items: [line('Передние колодки', 'part', 60)] }), fit = rec('1700000000005-1', { date: '2026-09-05', odo: 38100, items: [line('Замена передних колодок', 'work', 40)], services: ['brake_pads'] });
    const one = row(count1({ papers: [shop('2026-08-20'), fit] }), 'pads_front');
    eq('the part bought before belongs to the work', [one.history.length, one.history[0].kind, one.history[0].sum, one.history[0].part, one.notes], [1, 'done', 100, 'Передние колодки', []]);
    const only = row(count1({ papers: [shop('2026-08-20')] }), 'pads_front');
    eq('bought alone: no last time, said so', [only.last, only.state, only.history[0].kind, only.notes], [null, 'none', 'bought', ['Куплено 20.08.2026, о замене документов нет']]);
    const later = row(count1({ papers: [shop('2026-11-20'), fit] }), 'pads_front');
    eq('bought after the change waits for the next', [later.last.date, later.notes.length, later.history.length], ['2026-09-05', 1, 2]);
    const next = marked({ papers: [shop('2026-08-20')] }, [{ do: 'done', row: 'pads_front', paper: '1700000000004-1', date: '2026-08-25', km: 37600 }]);
    const m = row(count1({ papers: [shop('2026-08-20')], marks: next }), 'pads_front');
    eq('a bought part marked as fitted keeps its paper and its price', [m.last.date, m.last.km, m.history.length, m.history[0].sum, m.history[0].papers], ['2026-08-25', 37600, 1, 60, ['1700000000004-1']]);
    // what the paper lacks
    eq('no odometer: by the trips of that day, marked', L([oil(null, '2026-03-31', null)]), ['2026-03-31', 32986, true]);
    ok('... with ≈ in the words', /≈32 990 км/.test(row(count1({ papers: [oil(null, '2026-03-31', null)] }), 'oil').last.text));
    eq('no odometer, before every trip: none is made up', L([oil(null, '2025-01-31', null)]), ['2025-01-31', null, false]);
    eq('... then the date alone counts', row(count1({ papers: [oil(null, '2025-12-10', null)] }), 'oil').next.km, null);
    const undated = row(count1({ papers: [oil(null, null, 33000)] }), 'oil');
    eq('no date: by the mileage', [undated.last.date, undated.last.dateEst, undated.last.km], ['2026-03-31', true, 33000]);
    eq('neither: it was done, no term is counted', (() => { const r = row(count1({ papers: [oil(null, null, null)] }), 'oil'); return [r.state, r.next, r.last.date, r.notes.length]; })(), ['age', null, null, 1]);
    eq('... and stands behind every dated one', L([oil(null, null, null), a]), ['2026-03-10', 32300, false]);
    // an odometer that goes back
    const less = count1({ papers: [oil(null, '2026-09-05', 3810)] }), r3 = row(less, 'oil');
    eq('a digit lost: the trips are believed', [r3.last.km, r3.last.kmEst, r3.state, r3.notes.length], [38308, true, 'ok', 1]);
    eq('another car mileage', L([oil(null, '2026-09-05', 99000)]), ['2026-09-05', 38308, true]);
    eq('... that he typed or confirmed: his word', L([Object.assign(oil(null, '2026-09-05', 41500), { sure: true })]), ['2026-09-05', 41500, false]);
    eq('too far for the days since the last trip', L([oil(null, TODAY, 45000)]), [TODAY, 42000, true]);
    const P = [fluid(null, '2020-02-01', 10000), fluid(null, '2021-02-01', 20000), oil(null, '2021-06-01', 2300), fluid(null, '2022-02-01', 30000)];
    eq('without trips the one against the others is wrong', (() => { const T1 = count1({ papers: P, dots: [] }); return [row(T1, 'oil').last.km, row(T1, 'brake_fluid').last.km]; })(), [null, 30000]);
    eq('one against one: neither is believed', (() => { const T1 = count1({ papers: [fluid(null, '2020-02-01', 40000), oil(null, '2021-06-01', 23000)], dots: [] }); return [row(T1, 'oil').last.km, row(T1, 'brake_fluid').last.km]; })(), [null, null]);
    const typed = { papers: [fluid(null, '2020-02-01', 40000)], dots: [] };
    eq('... the owner against a paper: he is', (() => { const T1 = count1(Object.assign({}, typed, { marks: marked(typed, [{ do: 'done', row: 'oil', date: '2021-06-01', km: 23000 }]) })); return [row(T1, 'oil').last.km, row(T1, 'brake_fluid').last.km]; })(), [23000, null]);
    eq('some hundred less is how people remember', L([oil(null, '2026-09-05', 38000), fluid(null, '2026-09-01', 38200)]), ['2026-09-05', 38000, false]);
    // the cluster was changed: 40 000 -> 0 on 1.7.
    const swap = [[ms('2026-01-01'), 35000], [ms('2026-06-30'), 40000], [ms('2026-07-02'), 10], [ms('2026-12-23'), 6000]], s = count1({ papers: [oil(null, '2026-03-01', 36640, { next: { km: 46640, date: null } })], dots: swap }), rs = row(s, 'oil');
    eq('a new cluster: the kilometres go on', [rs.last.agoKm, rs.next.leftKm, rs.next.km, s.answer.odo.km, rs.notes], [9350, 650, 6650, 6000, []]);
});

part(4, () => {
    const a = oil('1700000000001-1', '2025-05-10', 24000), b = oil('1700000000002-1', '2026-09-05', 38100), pick = (papers, marks) => { const r = row(count1({ papers, marks: marks || NONE }), 'oil'); return r.last && [r.last.date, r.state]; };
    eq('a new paper moves the row on', [pick([a]), pick([a, b])], [['2025-05-10', 'due'], ['2026-09-05', 'ok']]);
    eq('deleted: the former time and state', pick([a]), ['2025-05-10', 'due']);
    const wrong = rec('1700000000002-1', { date: '2026-09-05', odo: 38100, items: [line('Замена масла в коробке')], services: ['gearbox_oil'] });
    eq('corrected to another work', [pick([a, wrong]), row(count1({ papers: [a, wrong] }), 'gearbox_oil').last.date], [['2025-05-10', 'due'], '2026-09-05']);
    const o = { papers: [a, b] }, marks = marked(o, [{ do: 'done', row: 'oil', paper: '1700000000002-1', km: 38000 }]);
    eq('a mark on a paper corrects it', row(count1({ papers: [a, b], marks }), 'oil').last.km, 38000);
    eq('... and goes with it', [pick([a], marks), row(count1({ papers: [a], marks }), 'oil').last.km], [['2025-05-10', 'due'], 24000]);
    eq('... and is there again with it', row(count1({ papers: [a, b], marks }), 'oil').last.km, 38000);
    const own = marked({ papers: [] }, [{ do: 'done', row: 'oil', date: '2026-09-05', km: 38050 }]), j = row(count1({ papers: [b], marks: own }), 'oil');
    eq('his mark and the paper of the same visit: one line, his number', [j.history.length, j.last.km, j.history[0].src, j.history[0].papers.length], [1, 38050, 'owner', 1]);
    eq('no papers, no marks: nothing is left', pick([]), null);
});

part(5, () => {
    const at = ms('2026-12-23', 18), bmw = (cbs, more) => Object.assign({ odo_km: { v: 42050, t: at }, cbs: { v: cbs, t: at } }, more || {});
    // the list as BMW sends it
    const text = JSON.stringify([
        { date: '2029-05', description: 'Next statutory vehicle inspection due by the stated date.', id: 32, messageType: 'CBS', status: 'OK', title: 'Statutory vehicle inspection', text: '-', unitOfLengthRemaining: '-' },
        { date: '2028-02', description: 'x', id: 1, messageType: 'CBS', status: 'PENDING', title: 'Engine oil', text: '-', unitOfLengthRemaining: '8000' },
        { id: 7777, title: 'Something new', date: '2027-13', status: 'BROKEN' }, { title: 'Rear brake pads', unitOfLengthRemaining: '1000 mi', status: 'OK' }, { title: 'x' }, null, [], 'x'
    ]);
    eq('BMW list: ids, our rows, months, kilometres, no words', Rows.cbsOf(text), [
        { id: 32, code: 'inspection', ym: 202905, km: null, status: 'OK' }, { id: 1, code: 'oil', ym: 202802, km: 8000, status: 'PENDING' }, { id: 7777, code: null, ym: null, km: null, status: null }, { id: null, code: 'pads_rear', ym: null, km: 1609, status: 'OK' }]);
    eq('BMW list: broken', [Rows.cbsOf('{'), Rows.cbsOf(null), Rows.cbsOf('{"a":1}'), Rows.cbsOf('x'.repeat(20000))], [[], [], [], []]);
    eq('the one id that was seen stands without its title', Rows.cbsOf('[{"id":32,"date":"2029-05"},{"id":3,"date":"2029-05"}]').map((x) => x.code), ['inspection', null]);
    const nothing = row(count1({ bmw: bmw([{ id: 3, code: 'brake_fluid', ym: 202703, km: null, status: 'OK' }]) }), 'brake_fluid');
    eq('BMW alone gives a term', [nothing.state, nothing.next.by, nothing.next.date, nothing.last], ['ok', 'bmw', '2027-03-31', null]);
    eq('BMW: this month is «скоро», the last one «пора»', [202612, 202611].map((ym) => row(count1({ bmw: bmw([{ id: 3, code: 'brake_fluid', ym, km: null, status: 'OK' }]) }), 'brake_fluid').state), ['soon', 'due']);
    eq('BMW: its status counts', ['PENDING', 'OVERDUE'].map((status) => row(count1({ bmw: bmw([{ id: 3, code: 'brake_fluid', ym: 202803, km: null, status }]) }), 'brake_fluid').state), ['soon', 'due']);
    const pads = row(count1({ bmw: Object.assign(bmw([{ id: 2, code: 'pads_front', ym: null, km: 5000, status: 'OK' }]), { odo_km: { v: 41000, t: ms('2026-11-20', 18) }, cbs: { v: [{ id: 2, code: 'pads_front', ym: null, km: 5000, status: 'OK' }], t: ms('2026-11-20', 18) } }) }), 'pads_front');
    eq('kilometres driven since BMW spoke are taken off', [pads.next.km, pads.next.leftKm], [46000, 4000]);
    // our default alone says «пора»
    const f = [fluid(null, '2024-08-01', 18000)], soft = row(count1({ papers: f, bmw: bmw([{ id: 3, code: 'brake_fluid', ym: 202708, km: null, status: 'OK' }]) }), 'brake_fluid');
    eq('our «пора» against BMW is «скоро»', [row(count1({ papers: f }), 'brake_fluid').state, soft.state, soft.soft, soft.next.by, soft.next.date], ['due', 'soon', true, 'bmw', '2027-08-31']);
    ok('... and both are said', /BMW ждёт: в августе 2027/.test(soft.notes[0]) && /обычному сроку/.test(soft.notes[0]), soft.notes);
    const own = marked({ papers: f }, [{ do: 'interval', row: 'brake_fluid', months: 24 }]), hard = row(count1({ papers: f, marks: own, bmw: bmw([{ id: 3, code: 'brake_fluid', ym: 202708, km: null, status: 'OK' }]) }), 'brake_fluid');
    eq('the owner own interval is not softened', [hard.state, hard.soft, hard.also], ['due', false, 'BMW считает: в августе 2027']);
    // the least of the list
    const least = (km, ym) => count1({ papers: f, bmw: { odo_km: { v: 42050, t: at }, service_km: { v: km, t: at }, service_ym: { v: ym, t: at } } }), l = least(6400, 202705);
    eq('the nearest service of BMW belongs to no row ...', [row(l, 'pads_front').next, row(l, 'inspection').next, row(l, 'inspection').state], [null, null, 'none']);
    eq('... it is said above, and softens our default', [l.answer.bmw.text, row(l, 'brake_fluid').state, row(l, 'brake_fluid').soft, row(l, 'brake_fluid').next.by], ['Ближайшее обслуживание по BMW: через 6 400 км или в мае 2027', 'soon', true, 'usual']);
    eq('... not when that is over itself', [row(least(-100, 202705), 'brake_fluid').state, row(least(6400, 202611), 'brake_fluid').state], ['due', 'due']);
    eq('... nor when BMW is overdue and no odometer is known', row(count1({ papers: f, dots: [], bmw: { service_km: { v: -100, t: at }, service_ym: { v: 202705, t: at } } }), 'brake_fluid').state, 'due');
    eq('... and not a row that BMW does not count', row(count1({ papers: [rec(null, { date: '2024-08-01', odo: 18000, items: [line('Замена фильтра салона')], services: ['cabin_filter'] })], bmw: { odo_km: { v: 42050, t: at }, service_km: { v: 6400, t: at } } }), 'cabin_filter').state, 'due');
    // before the change, and not reset after it
    const done = [oil(null, '2026-12-20', 41900)], stale = row(count1({ papers: done, bmw: { odo_km: { v: 41000, t: ms('2026-12-01') }, cbs: { v: [{ id: 1, code: 'oil', ym: 202612, km: 300, status: 'PENDING' }], t: ms('2026-12-01') } } }), 'oil');
    eq('BMW word of before the change is nothing', [stale.state, stale.next.by, stale.also], ['ok', 'usual', null]);
    const stuck = row(count1({ papers: done, bmw: bmw([{ id: 1, code: 'oil', ym: 202612, km: -50, status: 'OVERDUE' }]) }), 'oil');
    eq('a counter that was not reset does not make «пора»', [stuck.state, stuck.next.by], ['ok', 'usual']);
    ok('... and is said', /не сбросили/.test(stuck.also), stuck.also);
    const new1 = row(count1({ papers: done, bmw: bmw([{ id: 1, code: 'oil', ym: 202806, km: 15000, status: 'OK' }]) }), 'oil');
    eq('one that was reset counts, and not our default', [new1.state, new1.next.by, new1.next.leftKm], ['ok', 'bmw', 15000]);
    eq('BMW odometer is newer than the trips', count1({ bmw: bmw([]) }).answer.odo, { km: 42050, date: '2026-12-23', src: 'bmw' });
    eq('... one under the trips is not taken', count1({ bmw: { odo_km: { v: 30000, t: at } } }).answer.odo.km, 42000);
    const batt = (v, marks) => { const r = row(count1({ bmw: { batt: { v, t: at } }, marks: marks || NONE }), 'battery'); return [r.state, r.facts.length]; };
    eq('the battery by BMW', [batt(200), batt(140), batt(110), batt(80), batt(5)], [['ok', 1], ['soon', 1], ['due', 1], ['due', 1], ['none', 0]]);
    eq('... not after a new one', batt(110, marked({}, [{ do: 'done', row: 'battery', date: '2026-12-24' }])), ['age', 0]);
});

part(6, () => {
    const papers = (next) => [oil('1700000000001-1', '2026-09-05', 38100, next ? { next } : {})], at = ms('2026-12-23', 18), bmw = { odo_km: { v: 42000, t: at }, cbs: { v: [{ id: 1, code: 'oil', ym: 202711, km: 7400, status: 'OK' }], t: at } };
    const by = (o, marks) => { const r = row(count1(Object.assign({}, o, { marks: marks || NONE })), 'oil'); return [r.next.by, r.next.km, r.next.date]; }, iv = marked({}, [{ do: 'interval', row: 'oil', km: 7500 }]);
    eq('nobody says: ours', by({ papers: papers() }), ['usual', 48100, '2027-09-05']);
    eq('BMW over ours', by({ papers: papers(), bmw }), ['bmw', 49400, '2027-11-30']);
    eq('the paper over BMW', by({ papers: papers({ km: 51800, date: null }), bmw }), ['paper', 51800, null]);
    eq('the owner over all, only what he said', by({ papers: papers({ km: 51800, date: null }), bmw }, iv), ['owner', 45600, null]);
    // his mark of the same visit without a term: the paper's term stays the paper's, and his interval still goes before it
    const visit = [{ do: 'done', row: 'oil', date: '2026-09-04', km: 38050 }], w = { papers: papers({ km: 51800, date: null }) }, m2 = by(w, marked(w, visit)), m3 = by(w, marked(w, [{ do: 'done', row: 'oil', paper: '1700000000001-1' }]));
    eq('a mark beside the paper: the term is still the paper\'s', [m2, m3], [['paper', 51800, null], ['paper', 51800, null]]);
    eq('... and his interval goes before it', by(w, marked(w, visit.concat([{ do: 'interval', row: 'oil', km: 7500 }]))), ['owner', 45550, null]);
    eq('... a term in the mark is his own', by(w, marked(w, [Object.assign({ next: { km: 50000, date: null } }, visit[0])])), ['owner', 50000, null]);
    const r = row(count1({ papers: papers({ km: 51800, date: null }), bmw }), 'oil');
    eq('BMW is quoted quietly', r.also, 'BMW считает: через 7 400 км или в ноябре 2027');
    const usual = row(count1({ papers: papers() }), 'oil');
    ok('ours is «обычно» and never BMW own', /^Обычно /.test(usual.interval.text) && /не указание BMW/.test(usual.next.byText) && !/BMW/.test(usual.interval.text + usual.interval.why));
    eq('back to ours', by({ papers: papers() }, marked({}, [{ do: 'interval', row: 'oil', km: 7500 }, { do: 'interval', row: 'oil', km: null, months: null }])), ['usual', 48100, '2027-09-05']);
    eq('a term before the work itself is misread', by({ papers: papers({ km: 38100, date: '2026-09-05' }) }), ['usual', 48100, '2027-09-05']);
    const two = count1({ papers: [oil(null, '2026-09-05', 38100, { items: [line('Замена масла'), line('Замена фильтра салона'), line('Замена передних колодок')], services: ['oil', 'cabin_filter', 'brake_pads'], next: { km: 53100, date: null } })] });
    eq('the next service on a paper is of the oil, not of each work', ['oil', 'cabin_filter', 'pads_front'].map((id) => { const x = row(two, id).next; return x && x.by; }), ['paper', 'usual', null]);
    eq('no term is made up for a disc or a battery', (() => { const T = count1({ marks: marked({}, [{ do: 'done', rows: ['discs_front', 'battery'], date: '2020-01-01' }]) }); return ['discs_front', 'battery'].map((id) => [row(T, id).state, row(T, id).stateText, row(T, id).next]); })(), [['age', null, null], ['age', null, null]]);
    // the borders, to the kilometre and the day
    const state = (km, date) => { const T = count1({ marks: marked({}, [{ do: 'interval', row: 'oil', km: 10000, months: 12 }, { do: 'done', row: 'oil', date, km }]) }); return row(T, 'oil').state; };
    eq('1 001, 1 000, 1 and 0 km left', [33001, 33000, 32001, 32000].map((km) => state(km, '2026-06-01')), ['ok', 'soon', 'soon', 'due']);
    eq('31, 30, 0 days left and one too many', ['2026-01-24', '2026-01-23', '2025-12-24', '2025-12-23'].map((d) => state(41000, d)), ['ok', 'soon', 'soon', 'due']);
    eq('a short interval is not «скоро» all its life', (() => { const T = count1({ marks: marked({}, [{ do: 'interval', row: 'oil', km: 1500 }, { do: 'done', row: 'oil', date: '2026-12-15', km: 41000 }]) }); return row(T, 'oil').state; })(), 'ok');
    eq('a month after the 31st', H.dayStr(H.addMonths(H.dayNo('2026-08-31'), 6)), '2027-02-28');
    eq('a leap day', [H.dayStr(H.addMonths(H.dayNo('2024-02-29'), 12)), H.dayNo('2026-02-29')], ['2025-02-28', null]);
    // the month by the trips
    eq('km a month', count1({}).answer.monthKm, 1030);
    eq('a car that stands since the summer drives less', count1({ dots: [[ms('2026-07-01'), 40000], [ms('2026-08-01'), 43000]] }).answer.monthKm, 520);
    eq('a week of trips says nothing', count1({ dots: [[ms('2026-12-16'), 40000], [ms('2026-12-23'), 41000]] }).answer.monthKm, null);
    const n = row(count1({ marks: marked({}, [{ do: 'interval', row: 'oil', km: 10000 }, { do: 'done', row: 'oil', date: '2026-12-23', km: 42000 }]) }), 'oil').next;
    eq('kilometres become a month', [n.leftKm, n.about, n.aboutText], [10000, '2027-10', 'при вашей езде примерно в октябре 2027']);
    eq('... not when the date comes first', row(count1({ marks: marked({}, [{ do: 'interval', row: 'oil', km: 10000, months: 6 }, { do: 'done', row: 'oil', date: '2026-12-23', km: 42000 }]) }), 'oil').next.about, null);
    // things that end on a day
    const pol = (id, title, date, until) => rec(id, { kind: 'insurance', title, date, total: 100, until }), end = (l) => { const x = row(count1({ papers: l }), 'insurance'); return [x.next.date, x.state]; };
    eq('a renewed policy replaces the old one', end([pol(null, 'Полис страхования', '2026-01-15', '2027-01-14'), pol(null, 'Полис страхования', '2026-12-20', '2028-01-14')]), ['2028-01-14', 'ok']);
    eq('two policies: the one that ends first', end([pol(null, 'Полис ОСАГО', '2026-01-15', '2027-01-14'), pol(null, 'Полис КАСКО', '2026-06-20', '2027-06-19')]), ['2027-01-14', 'soon']);
    // ... also when the paper carries the work, as Claude gives it since 0.43.0 and as he can tick it
    {
        const code = (kind, title, date, until, more) => rec(null, Object.assign({ kind, title, date, total: 100, until, services: [kind === 'road' ? 'vignette' : 'insurance'] }, more)), ins = (title, date, until, more) => code('insurance', title, date, until, more), on = (l, day) => count1({ papers: l, today: day || TODAY });
        const two = [ins('Полис ОСАГО', '2026-01-10', '2027-01-09'), ins('Полис КАСКО', '2026-06-10', '2027-06-09')], see = (l, day, id) => { const T = on(l, day), x = row(T, id || 'insurance'); return [x.state, x.next && x.next.date, T.due.length]; };
        eq('two policies with the work named', ['2026-12-25', '2027-01-10', '2027-01-30', '2027-02-10'].map((d) => see(two, d)), [['soon', '2027-01-09', 1], ['due', '2027-01-09', 1], ['due', '2027-01-09', 1], ['ok', '2027-06-09', 0]]);
        eq('... when he ticked it himself', see(two.map((x) => Object.assign({}, x, { chosen: true })))[1], '2027-01-09');
        eq('... in other words for them', see([ins('Полис обязательного страхования', '2026-01-10', '2027-01-09'), ins('Добровольное страхование, каско', '2026-06-10', '2027-06-09')])[1], '2027-01-09');
        eq('... each with its name in the history', row(on(two), 'insurance').history.map((h) => h.part), ['Полис КАСКО', 'Полис ОСАГО']);
        eq('... one title, two insurers, far from the end', see([ins('Полис страхования', '2026-01-10', '2027-01-09', { seller: 'A Osiguranje' }), ins('Полис страхования', '2026-06-10', '2027-06-09', { seller: 'B Osiguranje' })])[1], '2027-01-09');
        const next = (title, more) => see([ins('Полис ОСАГО', '2026-01-10', '2027-01-09', { seller: 'A Osiguranje' }), ins(title, '2026-12-20', '2028-01-09', more)])[1];
        eq('a renewed one replaces the old one, whatever Claude calls it, also by another insurer', [next('Полис ОСАГО'), next('ОСАГО на год'), next('Полис страхования', { seller: 'B Osiguranje' }), next('Полис ОСАГО и КАСКО')], ['2028-01-09', '2028-01-09', '2028-01-09', '2028-01-09']);
        eq('... but not one of another kind bought in the same days', next('Полис КАСКО'), '2027-01-09');
        eq('... a later paper that names no day leaves the known one', see([ins('Полис ОСАГО', '2026-01-10', '2027-01-09'), ins('Полис ОСАГО', '2026-06-10', null)])[1], '2027-01-09');
        eq('... one that ended long ago does not stand over a newer paper without a day', see([ins('Полис КАСКО', '2025-06-10', '2026-06-09'), ins('Полис ОСАГО', '2026-09-10', null)]).slice(0, 2), ['ok', '2027-09-10']);
        const road = (title, date, until) => code('road', title, date, until), lands = [road('Виньетка Словении', '2026-12-20', '2026-12-26'), road('Виньетка Австрии', '2026-12-21', '2027-02-20')];
        eq('vignettes of two countries, with the work named', ['2026-12-25', '2027-01-02', '2027-01-03', '2027-02-18'].map((d) => see(lands, d, 'vignette').slice(0, 2)), [['soon', '2026-12-26'], ['due', '2026-12-26'], ['ok', '2027-02-20'], ['soon', '2027-02-20']]);
        const one = (id, a, b) => see([rec(null, { title: a, date: '2026-01-10', until: '2027-01-09', services: [id] }), rec(null, { title: b, date: '2026-12-20', until: '2028-01-09', services: [id] })], TODAY, id)[1];
        eq('of an inspection and a registration there is one, whatever the papers are called', [one('inspection', 'Техосмотр', 'Заказ-наряд'), one('registration', 'Регистрация', 'Регистрация автомобиля')], ['2028-01-09', '2028-01-09']);
    }
    eq('without a day on it: a year, by our default', end([pol(null, 'Полис страхования', '2025-12-01')]), ['2026-12-01', 'due']);
    const vig = (until) => row(count1({ papers: [rec(null, { kind: 'road', title: 'Виньетка', date: '2026-11-01', total: 16, until })] }), 'vignette');
    eq('a vignette: three days before, a week after, then quiet', ['2026-12-28', '2026-12-27', '2026-12-20', '2026-12-10'].map((d) => vig(d).state), ['ok', 'soon', 'due', 'age']);
    const wheels = count1({ papers: [rec(null, { date: '2026-04-10', items: [line('Смена колёс, летние'), line('Балансировка')], services: ['wheel_swap'] }), rec(null, { date: '2026-11-14', items: [line('Сезонная смена колёс, зимние')], services: ['wheel_swap'] })] });
    ok('what is on the car now', /стоят/.test(row(wheels, 'tyres_winter').facts[0].text) && /сняты/.test(row(wheels, 'tyres_summer').facts[0].text));
});

part(7, () => {
    const p = rec('1700000000001-1', { date: '2026-09-05', odo: 38100, items: [line('Замена тормозных колодок', 'work', 90)], services: ['brake_pads'] }), o = { papers: [p] }, T = count1(o), a = T.answer.asks[0];
    eq('not said which: asked, and no row claims it', [T.answer.asks.length, a.paper, a.options.map((x) => x.label), row(T, 'pads_front').last, row(T, 'pads_rear').last, row(T, 'pads_front').history[0].kind], [1, '1700000000001-1', ['Передние', 'Задние', 'И те и другие', 'Не знаю'], null, null, 'unsure']);
    const after = (i) => { const T2 = count1(Object.assign({ marks: marked(o, [a.options[i].mark]) }, o)); return [T2.answer.asks.length, ['pads_front', 'pads_rear'].map((id) => row(T2, id).last && row(T2, id).last.km), row(T2, 'pads_rear').history.length]; };
    eq('front', after(0), [0, [38100, null], 0]);
    eq('rear', after(1), [0, [null, 38100], 1]);
    eq('both', after(2), [0, [38100, 38100], 1]);
    eq('«не знаю» ends the question alone', after(3), [0, [null, null], 1]);
    eq('the paper is deleted: no question, no row', (() => { const T2 = count1({ marks: marked(o, [a.options[0].mark]) }); return [T2.answer.asks.length, row(T2, 'pads_front').last]; })(), [0, null]);
    eq('corrected in the paper: the answer stands beside no question', count1({ papers: [rec('1700000000001-1', { date: '2026-09-05', items: [line('Замена задних колодок')], services: ['brake_pads'] })] }).answer.asks, []);
    eq('at most three, the newest first', (() => { const l = count1({ papers: ['01', '02', '03', '04'].map((m) => rec(null, { date: '2026-' + m + '-01', services: ['brake_pads'] })) }).answer.asks; return [l.length, /^01\.04\.2026/.test(l[0].text)]; })(), [3, true]);
    eq('a very old paper is not asked about', count1({ papers: [rec(null, { date: '2019-01-01', services: ['brake_pads'] })] }).answer.asks, []);
    eq('the oil of the drive: only where there can be one', count1({ car: { id: 'x', power: 'petrol', awd: true }, papers: [rec(null, { date: '2026-01-01', services: ['drive_oil'] })] }).answer.asks[0].options.length, 4);
});

part(8, () => {
    const papers = [oil('1700000000001-1', '2026-09-05', 38100)], again = (m) => count1({ papers, marks: m }), ctx = (m) => ({ now: NOW, T: again(m), papers: ['1700000000001-1'], again });
    const go = (m, b) => H.mark(m, Object.assign({ id: hex(500), rev: m.n }, b), ctx(m)), why = (b, m) => { const r = go(m || NONE, b); return [r.status, r.body.error, r.body.field || null, r.marks]; };
    const D = { do: 'done', row: 'oil', date: '2026-12-20' }, bad = (b, f) => eq('refused: ' + JSON.stringify(b), why(b), [422, 'bad_value', f, null]);
    [{ id: 'x' }, { id: hex(1).toUpperCase().replace('0', 'A') }, { rev: -1 }, { rev: '1' }, { do: 'erase' }, { do: null }, { do: 'constructor' }].forEach((x) => eq('no mark at all: ' + JSON.stringify(x), why(Object.assign({}, D, x)), [400, 'bad_mark', null, null]));
    [null, [], 'x', 5].forEach((x) => eq('no body: ' + JSON.stringify(x), H.mark(NONE, x, ctx(NONE)).status, 400));
    [{ row: 'x' }, { row: undefined }, { row: undefined, rows: [] }, { row: undefined, rows: ['oil', 'oil'] }, { row: '__proto__' }, { row: undefined, rows: ['oil', 'coolant', 'battery', 'wipers', 'aircon'] }].forEach((x) => eq('no row: ' + JSON.stringify(x), why(Object.assign({}, D, x)).slice(0, 2), [404, 'no_row']));
    bad(Object.assign({}, D, { date: null }), 'date');
    bad(Object.assign({}, D, { date: '2026-12-25' }), 'date');
    bad(Object.assign({}, D, { date: '2026-02-30' }), 'date');
    bad(Object.assign({}, D, { date: '1970-01-01' }), 'date');
    bad(Object.assign({}, D, { km: 420000 }), 'km');
    bad(Object.assign({}, D, { km: '42000' }), 'km');
    bad(Object.assign({}, D, { km: 41000.5 }), 'km');
    bad(Object.assign({}, D, { km: 41000, next: { km: 40000 } }), 'next');
    bad(Object.assign({}, D, { next: { date: '2026-12-01' } }), 'next');
    bad(Object.assign({}, D, { next: {} }), 'next');
    bad(Object.assign({}, D, { next: 'later' }), 'next');
    bad(Object.assign({}, D, { set: 'autumn' }), 'set');
    bad({ do: 'interval', row: 'oil', km: 499 }, 'km');
    bad({ do: 'interval', row: 'oil', months: 241 }, 'months');
    bad({ do: 'interval', row: 'insurance', months: 12 }, 'row');
    bad({ do: 'mute', row: 'oil', on: 'yes' }, 'on');
    eq('a paper that is not there', why({ do: 'done', row: 'oil', paper: '1-1' }).slice(0, 2), [404, 'no_paper']);
    eq('nothing to undo', why({ do: 'undo', of: hex(9) }).slice(0, 2), [404, 'no_mark']);
    ok('a few kilometres past the last trip are driven since', go(NONE, Object.assign({}, D, { date: TODAY, km: 42400 })).status === 201);
    // the same try twice, undo
    const one = go(NONE, D), same = go(one.marks, D);
    eq('taken', [one.status, one.body.rev, one.body.mark, one.marks.list.length], [201, 1, hex(500), 1]);
    eq('the same id again changes nothing, also with an old rev', [same.status, same.body.known, same.marks, H.mark(one.marks, Object.assign({ id: hex(500), rev: 0 }, D), ctx(one.marks)).status], [200, true, null, 200]);
    const u = go(one.marks, { do: 'undo', of: hex(500), id: hex(501) });
    eq('undone', [u.status, u.marks.list.length, row({ answer: u.body.health }, 'oil').last.date], [201, 0, '2026-09-05']);
    eq('undone twice; the first try once more brings nothing back', [go(u.marks, { do: 'undo', of: hex(500), id: hex(502) }).status, go(u.marks, D).status, go(u.marks, D).marks], [200, 200, null]);
    const iv = go(go(NONE, { do: 'interval', row: 'oil', km: 7000 }).marks, { do: 'interval', row: 'oil', km: 9000, id: hex(502) }).marks, back = go(iv, { do: 'undo', of: hex(502), id: hex(503) });
    eq('an interval undone: the former one', row({ answer: back.body.health }, 'oil').interval.km, 7000);
    // rev: only the same row
    const other = { do: 'done', row: 'battery', date: '2026-12-20', id: hex(510), rev: 0 };
    eq('rev: another row was marked: no matter', H.mark(one.marks, other, ctx(one.marks)).status, 201);
    const c = H.mark(one.marks, Object.assign({}, D, { id: hex(511), rev: 0, date: '2026-12-19' }), ctx(one.marks));
    eq('rev: the same row: refused, with the table', [c.status, c.body.error, c.body.health.rev, c.marks], [409, 'changed', 1, null]);
    // hide, mute
    const hid = go(NONE, { do: 'hide', row: 'oil', on: true }), vis = go(hid.marks, { do: 'hide', row: 'oil', on: false, id: hex(520) });
    eq('put away and back', [row({ answer: hid.body.health }, 'oil'), hid.body.health.hidden, !!row({ answer: vis.body.health }, 'oil'), vis.body.health.hidden], [null, [{ id: 'oil', name: 'Масло и фильтр' }], true, []]);
    ok('never the marks handed in', NONE.list.length === 0 && NONE.n === 0 && one.marks.list.length === 1);
    // the file
    const round = H.cleanMarks(JSON.parse(JSON.stringify(vis.marks)));
    eq('the file is read back as written', round, vis.marks);
    eq('a broken file', H.cleanMarks({ n: 'x', list: [null, 5, { id: 'x' }, { id: hex(1), do: 'done', n: 3, at: 1, rows: ['oil'] }, { id: hex(2), do: 'interval', n: 4, at: 1, rows: ['oil'], km: -5, months: 'x' }, { id: hex(3), do: 'done', n: 2, at: 1, rows: ['oil'], date: '2026-01-01', km: 'x', next: 5, set: 'toString' }], seen: 'x', gone: [1], told: [{ row: 'oil', level: 'x', at: 1 }, { row: 'oil', level: 'due', at: 1, km: 'x' }] }),
        { v: 1, n: 4, list: [{ id: hex(2), n: 4, at: 1, do: 'interval', rows: ['oil'], km: null, months: null }, { id: hex(3), n: 2, at: 1, do: 'done', rows: ['oil'], date: '2026-01-01', km: null, paper: null, set: null, next: null }], seen: [], gone: [], told: [{ row: 'oil', level: 'due', km: null, day: null, last: null, which: null, at: 1, no: null }] });
    // the types: what a regular expression alone lets through
    const odd = { toString: () => hex(7) }, broken = { toString: 1 };
    [[hex(7)], odd, broken, 7, true].forEach((id, i) => eq('an id that is no text (' + (i + 1) + ')', why(Object.assign({}, D, { id })), [400, 'bad_mark', null, null]));
    eq('... nor is a question\'s, or a paper\'s', [[['1-1:oil']], [broken]].map(([ask]) => why({ do: 'hide', ask }).slice(0, 2)).concat([why({ do: 'done', row: 'oil', paper: ['1700000000001-1'] }).slice(0, 2), why({ do: 'done', row: 'oil', paper: broken }).slice(0, 2)]), [[404, 'no_row'], [404, 'no_row'], [404, 'no_paper'], [404, 'no_paper']]);
    eq('... nor in the file', [H.cleanMarks({ n: 1, list: [{ id: [hex(1)], do: 'mute', n: 1, at: 1, rows: ['oil'] }], seen: [[hex(1)], hex(2)] })].map((m) => [m.list.length, m.seen]), [[0, [hex(2)]]]);
    eq('no file', H.cleanMarks(undefined), { v: 1, n: 0, list: [], seen: [], gone: [], told: [] });
});

part(9, () => {
    const a = oil('1700000000001-1', '2025-05-10', 24000), b = rec('1700000000002-1', { date: '2026-12-23', odo: 41800, items: [line('Замена масла'), line('Замена передних колодок')], services: ['oil', 'brake_pads'] }), T = (papers) => count1({ papers });
    eq('what a new paper changed', H.changed(T([a]), T([a, b])), 'Обновил: масло, передние колодки. Дальше: масло обычно через 9 800 км или до 23.12.2027');
    eq('its deletion', H.changed(T([a, b]), T([a])), 'Пересчитал: масло (последний раз 10.05.2025 · 24 000 км), передние колодки (больше нет данных). Пора: масло, по обычному сроку пробег вышел: лишних 8 000 км, срок вышел 10.05.2026');
    eq('an old paper that comes late', H.changed(T([b]), T([a, b])), 'Добавил в историю: масло');
    eq('a receipt for a part', H.changed(T([a]), T([a, rec(null, { title: 'Чек', date: '2026-12-01', items: [line('Колодки задние', 'part', 50)] })])), 'Записал покупку, но не замену: задние колодки. Когда поставите, отметьте в таблице');
    eq('a paper of no row', H.changed(T([a]), T([a, rec(null, { date: '2026-12-01', services: ['wash'] })])), null);
    ok('front or rear not said', /Не сказано/.test(H.changed(T([a]), T([a, rec(null, { date: '2026-12-01', services: ['brake_pads'] })]))));
    eq('nothing', H.changed(T([a]), T([a])), null);
});

part(10, () => {
    const at = (hour) => ({ hour: hour === undefined ? 12 : hour, now: NOW }), tell = (o, marks, hour) => { const r = H.remind(count1(Object.assign({}, o, { marks })), marks, at(hour)); return r; };
    const on = (km) => [[ms('2026-01-01'), 30000], [ms('2026-12-23'), km]], p = [oil('1700000000001-1', '2026-06-01', 34000)];
    eq('nothing to say', tell({ papers: p, dots: on(42000) }, NONE), { text: null, marks: null });
    const s = tell({ papers: p, dots: on(43200) }, NONE);
    eq('«скоро», and whose term it is', [s.text, s.marks.told.length], ['Масло: скоро по обычному сроку, через 800 км или до 01.06.2027', 1]);
    eq('... once', tell({ papers: p, dots: on(43500) }, s.marks).text, null);
    const d = tell({ papers: p, dots: on(44100) }, s.marks);
    eq('«пора»', d.text, 'Масло: пора по обычному сроку, пробег вышел: лишних 100 км');
    eq('... once', tell({ papers: p, dots: on(46000) }, d.marks).text, null);
    eq('never «скоро» after «пора»', tell({ papers: p, dots: on(43900) }, tell({ papers: p, dots: on(44100) }, NONE).marks).text, null);
    eq('«пора» at once needs no «скоро» before', tell({ papers: p, dots: on(46000) }, NONE).text.indexOf('Масло: пора'), 0);
    [8, 21, 23, 3].forEach((h) => eq('not at ' + h, tell({ papers: p, dots: on(46000) }, NONE, h), { text: null, marks: null }));
    eq('a small correction says nothing again', tell({ papers: [oil(null, '2026-06-03', 34090)], dots: on(46000) }, d.marks).text, null);
    eq('a deletion that goes back to a former term: neither', tell({ papers: [oil(null, '2025-06-01', 24000)], dots: on(46000) }, d.marks).text, null);
    const fresh = p.concat([oil(null, '2026-12-20', 46000)]);
    eq('done: quiet', tell({ papers: fresh, dots: on(46200) }, d.marks).text, null);
    eq('... and the next time it is said again', tell({ papers: fresh, dots: on(46300).concat([[ms('2027-10-01'), 55200]]), today: '2027-10-01' }, d.marks).text, 'Масло: скоро по обычному сроку, через 800 км или до 20.12.2027');
    // our own interval is said as ours; a term of his, of a paper or of BMW is a fact
    const mine = marked({ papers: p }, [{ do: 'interval', row: 'oil', km: 7500 }]), byPaper = [oil(null, '2026-06-01', 34000, { next: { km: 41500, date: null } })], byBmw = { odo_km: { v: 42000, t: ms('2026-12-23') }, cbs: { v: [{ id: 3, code: 'brake_fluid', ym: 202611, km: null, status: 'OVERDUE' }], t: ms('2026-12-23') } };
    eq('... his own, a paper\'s, BMW\'s', [tell({ papers: p, dots: on(42000) }, mine).text, tell({ papers: byPaper, dots: on(42000) }, NONE).text, tell({ bmw: byBmw }, NONE).text], ['Масло: пора, пробег вышел: лишних 500 км', 'Масло: пора, пробег вышел: лишних 500 км', 'Тормозная жидкость: пора, срок вышел в ноябре 2026']);
    const policy = (date, until) => rec(null, { kind: 'insurance', title: 'Полис', date, total: 100, until, services: ['insurance'] });
    eq('... a policy without its last day: no «срок вышел», the day is a guess', [tell({ papers: [policy('2025-12-20')] }, NONE).text, tell({ papers: [policy('2026-01-10')] }, NONE).text, tell({ papers: [policy('2025-12-20', '2026-12-19')] }, NONE).text], ['Страховка: прошёл год, проверьте дату полиса', 'Страховка: скоро год, проверьте дату полиса', 'Страховка: пора, срок вышел 19.12.2026']);
    // a car that hardly drives comes to its end by the date
    const slow = (year) => ({ papers: [oil(null, (year - 1) + '-12-28', 30000 + (year - 2026) * 1500)], dots: [[ms(year + '-12-23'), 31500 + (year - 2026) * 1500]], today: year + '-12-24' }), y1 = tell(slow(2026), NONE), y2 = tell(slow(2027), y1.marks);
    ok('once a year by the date', /скоро/.test(y1.text) && /скоро/.test(y2.text), [y1.text, y2.text]);
    // what was told is of the time before the work: also where the two ends cannot be compared
    const series = (steps) => { let m = NONE; return steps.map((x) => {
        const o = (marks) => Object.assign({}, x, { marks }), now = ms(x.today, 12);
        if (x.mark) { const r = H.mark(m, Object.assign({ id: hex(m.n + 700), rev: m.n }, x.mark), { now, T: count1(o(m)), papers: [], again: (k) => count1(o(k)) }); m = H.cleanMarks(JSON.parse(JSON.stringify(r.marks))); return r.status; }
        const r = H.remind(count1(o(m)), m, { hour: 12, now }); if (r.marks) m = H.cleanMarks(JSON.parse(JSON.stringify(r.marks))); return r.text;
    }); };
    const word = (today, status, ym) => ({ today, dots: [], bmw: { cbs: { v: [{ id: 3, code: 'brake_fluid', ym, km: null, status }], t: ms(today) } } });
    eq('BMW\'s OVERDUE without a term, the work, and due again two years later', series([word('2026-12-20', 'OVERDUE', null), word('2026-12-21', 'OVERDUE', null), Object.assign(word('2026-12-22', 'OK', 202812), { mark: { do: 'done', row: 'brake_fluid', date: '2026-12-22' } }), word('2026-12-23', 'OK', 202812), word('2028-12-05', 'PENDING', 202812), word('2028-12-06', 'PENDING', 202812), word('2029-01-05', 'OVERDUE', 202812), word('2029-03-05', 'OVERDUE', 202812)]),
        ['Тормозная жидкость: пора', null, 201, null, 'Тормозная жидкость: скоро, в декабре 2028', null, 'Тормозная жидкость: пора, срок вышел в декабре 2028', null]);
    eq('... marked on the day it was told, or with a day just before it', ['2026-12-20', '2026-12-18'].map((date) => series([word('2026-12-20', 'OVERDUE', null), Object.assign(word('2026-12-20', 'OK', 202812), { mark: { do: 'done', row: 'brake_fluid', date } }), word('2029-01-05', 'OVERDUE', 202812)])[2]), ['Тормозная жидкость: пора, срок вышел в декабре 2028', 'Тормозная жидкость: пора, срок вышел в декабре 2028']);
    const way = (today, km, mark) => ({ today, dots: [[ms('2026-01-10'), 40000]].concat(km ? [[ms(today) - DAY, km]] : []), mark });
    eq('his own kilometres, then the work with a date for the next', series([way('2026-01-10', 0, { do: 'done', row: 'oil', date: '2026-01-10', km: 40000 }), way('2026-01-10', 0, { do: 'interval', row: 'oil', km: 7500 }), way('2026-11-01', 47600), way('2026-11-02', 47600, { do: 'done', row: 'oil', date: '2026-11-02', km: 47600, next: { date: '2027-11-02' } }), way('2026-11-03', 47650), way('2027-10-20', 52000), way('2027-11-20', 52600), way('2028-02-20', 53600)]),
        [201, 201, 'Масло: пора, пробег вышел: лишних 100 км', 201, null, 'Масло: скоро, до 02.11.2027', 'Масло: пора, срок вышел 02.11.2027', null]);
    eq('a paper of today that is due soon is told once', series([0, 1, 2].map(() => ({ today: TODAY, papers: [rec(null, { kind: 'road', title: 'Виньетка', date: TODAY, total: 16, until: '2026-12-26' })] }))), ['Виньетка: скоро, до 26.12.2026', null, null]);
    eq('two policies that end within days of each other: each is told', series(['2026-12-20', '2026-12-21', '2027-01-10', '2027-02-10'].map((today) => ({ today, papers: [policy('2026-01-10', '2027-01-09'), policy('2026-01-20', '2027-01-19')].map((x, i) => Object.assign({}, x, { paper: Object.assign({}, x.paper, { title: ['ОСАГО', 'КАСКО'][i] }) })) }))), ['Страховка: скоро, до 09.01.2027', null, 'Страховка: пора, срок вышел 09.01.2027', 'Страховка: пора, срок вышел 19.01.2027']);
    const road = (date, until) => rec(null, { kind: 'road', title: 'Виньетка', date, total: 16, until });
    eq('a vignette for ten days, and the next one bought after it was told', series(['2026-12-20', '2026-12-24', '2026-12-27', '2026-12-28'].map((today) => ({ today, papers: [road('2026-12-12', '2026-12-21')].concat(today > '2026-12-23' ? [road('2026-12-23', '2026-12-29')] : []) }))), ['Виньетка: скоро, до 21.12.2026', null, 'Виньетка: скоро, до 29.12.2026', null]);
    const term = (date, next) => oil(null, date, 40000, { next: { km: null, date: next } });
    eq('done after it was told, and the paper wants it again soon', series([['2026-12-01', []], ['2026-12-10', [term('2026-12-05', '2027-01-20')]], ['2026-12-28', [term('2026-12-05', '2027-01-20')]], ['2026-12-29', [term('2026-12-05', '2027-01-20')]]].map(([today, more]) => ({ today, dots: [], papers: [term('2026-06-01', '2026-12-20')].concat(more) }))), ['Масло: скоро, до 20.12.2026', null, 'Масло: скоро, до 20.01.2027', null]);
    const ahead = { due: [{ row: 'oil', level: 'due', km: null, day: null, last: H.dayNo(TODAY) + 1, which: null, by: 'paper', until: false, slackKm: 1, slackDays: 1, soft: false, mute: false, short: 'масло', text: null }] }, a1 = H.remind(ahead, NONE, { hour: 12, now: NOW });
    eq('a work with a day that has not come yet: once too', [a1.text, H.remind(ahead, a1.marks, { hour: 12, now: NOW + 3600000 }).text], ['Масло: пора', null]);
    // a message that the bridge dropped
    const lost = H.undelivered(s.marks, (no) => no === 0), once = tell({ papers: p, dots: on(43500) }, lost);
    eq('a message that never arrived is told anew, by another number', [s.no, once.text, once.no, H.undelivered(once.marks, (no) => no === 0) === once.marks, tell({ papers: p, dots: on(43500) }, once.marks).text], [0, 'Масло: скоро по обычному сроку, через 500 км или до 01.06.2027', NOW, true, null]);
    ok('... one that arrived is not touched', H.undelivered(s.marks, () => false) === s.marks);
    eq('... and that is kept through the file', H.cleanMarks(JSON.parse(JSON.stringify(once.marks))), once.marks);
    const muted = marked({ papers: p }, [{ do: 'mute', row: 'oil' }]);
    eq('«не напоминать»', tell({ papers: p, dots: on(46000) }, muted).text, null);
    const bmw = { odo_km: { v: 42000, t: ms('2026-12-23') }, cbs: { v: [{ id: 3, code: 'brake_fluid', ym: 202708, km: null, status: 'OK' }], t: ms('2026-12-23') } };
    eq('our «пора» against BMW is no reminder', tell({ papers: [fluid(null, '2024-08-01', 18000)], bmw }, NONE).text, null);
    const many = tell({ papers: [oil(null, '2024-06-01', 14000), fluid(null, '2024-06-02', 14100)] }, NONE);
    eq('several are one message', [many.text.split('\n').length, many.marks.told.length], [2, 2]);
    eq('told is kept through the file', H.cleanMarks(JSON.parse(JSON.stringify(many.marks))), many.marks);
});

part(11, () => {
    const all1 = cars();
    Object.keys(all1).forEach((k) => {
        const a = count1(all1[k]).answer, none = a.rows.findIndex((r) => r.state === 'none');
        const isStr = (v) => typeof v === 'string' && v.length > 0, orNull = (v, t) => v === null || typeof v === t;
        ok(k + ': due, soon, the rest, «нет данных» last', a.rows.every((r, i, l) => !i || ({ due: 0, soon: 1, ok: 2, age: 2, none: 3 })[l[i - 1].state] <= ({ due: 0, soon: 1, ok: 2, age: 2, none: 3 })[r.state]) && (none < 0 || a.rows.slice(none).every((r) => r.state === 'none')));
        ok(k + ': the shape', a.rows.every((r) => isStr(r.name) && a.groups.some((g) => g.id === r.group) && (r.state === 'age' ? r.stateText === null : isStr(r.stateText)) && (r.last === null || isStr(r.last.text)) && (r.next === null || (isStr(r.next.text) && isStr(r.next.byText) && orNull(r.next.km, 'number') && orNull(r.next.leftKm, 'number') && orNull(r.next.date, 'string'))) &&
            r.notes.every(isStr) && r.facts.every((f) => isStr(f.label) && isStr(f.text)) && r.history.every((h) => isStr(h.kindText) && isStr(h.dateText) && Array.isArray(h.papers) && orNull(h.sum, 'number')) && orNull(r.interval.text, 'string')), a.rows.length);
        ok(k + ': no broken word in it', !/undefined|NaN|\[object|Infinity|null (км|дн)/.test(JSON.stringify(a)));
        ok(k + ': a row once', new Set(a.rows.map((r) => r.id)).size === a.rows.length);
        eq(k + ': counted twice it is the same', count1(all1[k]).answer, a);
    });
    const full = count1(all1.full), states = new Set(full.answer.rows.map((r) => r.state));
    ok('the full car has 27 rows in every state', full.answer.rows.length === 27 && ['due', 'soon', 'ok', 'age', 'none'].every((s) => states.has(s)), [full.answer.rows.length, Array.from(states)]);
    eq('its first line', full.answer.head, 'Пора: масло; скоро: виньетка, страховка, регистрация и ещё 2');
    const s = H.sheet(full, { sums: false }), m = H.sheet(full, { sums: true });
    ok('the sheet: no sums unless he wants them', !/€/.test(s) && /133 €/.test(m) && /20\.02\.2026 · 31 700 км/.test(s) && /со слов владельца/.test(s));
    ok('... what was only looked at or bought is not in it', !/Топливный фильтр|Задние диски/.test(s));
    eq('nothing done: no sheet', H.sheet(count1(all1.new), {}), null);
});

part(12, () => {
    const W = (name, more, type) => said(Object.assign({ items: [].concat(name).map((n) => (typeof n === 'string' ? line(n, type) : n)) }, more || {})).join(' ');
    const goods = [line('Масло моторное 5W-30', 'fluid', 60), line('Масляный фильтр', 'part', 9)], pads = line('Колодки передние', 'part', 60);
    // a receipt is a receipt, whatever its title is about
    ['Набор для ТО: масло и фильтр', 'Расходники для ТО', 'Набор для сервиса: масло и фильтр', 'Комплект для замены масла', 'Автосервис и магазин', 'Ремонтный комплект', null].forEach((title) => ['other', 'service'].forEach((kind) => eq('goods alone are bought: ' + title + ', ' + kind, W(goods, { title, kind }), 'bought:oil')));
    eq('... also when the work is named and the title is no work', W(goods, { title: 'Набор для ТО: масло и фильтр', kind: 'service', services: ['oil'] }), 'bought:oil');
    eq('«Колодки для замены»', W(pads, { title: 'Колодки для замены', kind: 'other' }), 'bought:pads_front');
    ['Доставка', 'Упаковка и пересылка', 'Доставка колодок'].forEach((x) => eq('a delivery is no work on the car: ' + x, W([pads, line(x, 'work', 5)], { title: 'Покупка запчастей', kind: 'other' }), 'bought:pads_front'));
    eq('a shop wins over a mileage on it', W(pads, { title: 'Чек магазина автозапчастей', kind: 'other', odo: 42000 }), 'bought:pads_front');
    eq('... a line of work wins over a shop', W([pads, line('Замена колодок', 'work', 40)], { title: 'Чек магазина автозапчастей', kind: 'other' }), 'done:pads_front');
    eq('a real document of a workshop: fitted', ['Заказ-наряд 15', 'Акт выполненных работ', 'Radni nalog'].map((title) => W(pads, { title })), ['done:pads_front', 'done:pads_front', 'done:pads_front']);
    eq('a title that begins with the work, and that work among its works', W(goods, { title: 'Замена масла и фильтра', kind: 'service', services: ['oil'] }), 'done:oil');
    eq('no lines, a thing alone in the title', W([], { title: 'Тормозные колодки', kind: 'other', services: ['brake_pads'] }), 'bought:pads_front+pads_rear?');
    const due = [oil('1700000000001-1', '2025-08-01', 28000)], more = (p) => row(count1({ papers: due.concat(rec('1700000000002-1', p)), dots: [[ms('2025-07-01'), 27000], [ms('2026-12-23'), 42000]] }), 'oil');
    const kit = { date: '2026-12-20', title: 'Набор для ТО: масло и фильтр', kind: 'other', items: goods }, K = count1({ papers: due.concat(rec('1700000000002-1', kit)) });
    eq('a receipt does not end «пора»', [more(kit).state, more(kit).last.date, more(kit).history[0].kind], ['due', '2025-08-01', 'bought']);
    eq('... it is asked about', [K.answer.asks.length, K.answer.asks[0].kind, K.answer.asks[0].text, K.answer.asks[0].options.map((x) => x.label)], [1, 'fitted', '20.12.2026 куплено: масло. Уже поставили?', ['Да', 'Ещё нет']]);
    const tap = (i) => { const o = { papers: due.concat(rec('1700000000002-1', kit)) }, T = count1(Object.assign({ marks: marked(o, [K.answer.asks[0].options[i].mark]) }, o)); return [row(T, 'oil').last.date, row(T, 'oil').state, T.answer.asks.length]; };
    eq('... and both answers do what they say', [tap(0), tap(1)], [['2026-12-20', 'ok', 0], ['2025-08-01', 'due', 0]]);
    eq('... not half a year later', count1({ papers: [rec(null, Object.assign({}, kit, { date: '2026-06-01' }))] }).answer.asks, []);
    eq('... nor when it was fitted since', count1({ papers: [rec(null, kit), oil(null, '2026-12-22', 41950)] }).answer.asks, []);
    // the title speaks where the lines do not
    [['Долив масла', 'part:oil'], ['Долили масло', 'part:oil'], ['Проверка масла', 'checked:oil'], ['Рекомендована замена масла', 'advised:oil'], ['Долив', 'part:oil'], ['Проверка', 'checked:oil'], ['Замена масла', 'done:oil'], ['Долив антифриза и замена масла', 'done:oil part:coolant']].forEach(([title, want]) => {
        eq('the title over the work that is named: ' + title, W([], { title, services: ['oil'] }), want);
        eq('... by voice: ' + title, said({ title, services: ['oil'] }, { spoken: true }).join(' '), want);
    });
    eq('a litre that was paid does not make it a change', said({ title: 'Долив масла', services: ['oil'], items: [line('Масло 1 л', 'fluid', 15)] }, { spoken: true }), ['part:oil']);
    eq('«Проверка колодок, передние»', W([], { title: 'Проверка колодок, передние', services: ['brake_pads'] }), 'checked:pads_front');
    eq('... a title about something else says nothing of it', W([], { title: 'Проверка света', services: ['oil'] }), 'done:oil');
    eq('by voice: bought, and named among the works all the same', said({ title: 'Покупка масла', kind: 'other', services: ['oil'], items: [line('Масло', 'fluid', 40)] }, { spoken: true }), ['bought:oil']);
    eq('... a top-up leaves «пора» as it was', [more({ date: '2026-12-20', title: 'Долив масла', services: ['oil'] }).state, more({ date: '2026-12-20', title: 'Долив масла', services: ['oil'] }).last.date], ['due', '2025-08-01']);
    // a line in its clauses: [what is printed, what it says]
    [
        ['Замена передних колодок, проверка задних', 'checked:pads_rear done:pads_front'], ['Проверка передних и замена задних колодок', 'checked:pads_front done:pads_rear'], ['Колодки передние заменены, задние проверены', 'checked:pads_rear done:pads_front'],
        ['Замена масла и проверка тормозной жидкости', 'checked:brake_fluid done:oil'], ['Проверка тормозной жидкости при замене колодок передних', 'checked:brake_fluid done:pads_front'], ['Масло заменено, колодки и диски проверены', 'checked:discs_front+discs_rear checked:pads_front+pads_rear done:oil'],
        ['Замена передних колодок и задних дисков', 'done:discs_rear done:pads_front'], ['Замена колодок и дисков передней оси', 'done:discs_front done:pads_front'], ['Замена передних колодок и дисков, проверка задних', 'checked:discs_rear done:discs_front done:pads_front'],
        ['Проверка и замена масла', 'done:oil'], ['Проверка колодок передних, замена', 'done:pads_front'], ['Замена масла, проверка', 'done:oil'], ['Проверка уровня масла, долив', 'part:oil'], ['Замена масла без замены фильтра', 'done:oil'], ['Замена масла, фильтра салона и свечей', 'done:cabin_filter done:oil done:spark_plugs'],
        ['Снятие и установка колёс, замена передних колодок', 'done:pads_front'], ['Замена датчика износа, замена колодок передних', 'done:pads_front'], ['Замена масла в муфте, раздатке и редукторе', 'done:axle_oil done:coupling_oil done:transfer_oil'], ['Замена масла в муфте и проверка масла в коробке', 'checked:gearbox_oil done:coupling_oil'], ['Bremsbeläge vorne ersetzt und Bremsflüssigkeit geprüft', 'checked:brake_fluid done:pads_front'], ['Zamena prednjih pločica, provera zadnjih', 'checked:pads_rear done:pads_front'],
        // refused, put off, offered, still to come
        ['Замена масла: от работы отказались', 'advised:oil'], ['Замена масла, отказ клиента', 'advised:oil'], ['Клиент отказался от замены масла', 'advised:oil'], ['Замена передних тормозных дисков: отказ клиента', 'advised:discs_front'], ['Замена масла (перенесено)', 'advised:oil'], ['Замена масла — отложено до весны', 'advised:oil'],
        ['Предложена замена масла', 'advised:oil'], ['Масло заменить через 1000 км', 'advised:oil'], ['Замена масла при следующем визите', 'advised:oil'], ['Рекомендуется: замена масла, замена антифриза', 'advised:coolant advised:oil'],
        ['Замена масла отменена', 'checked:oil'], ['Запись на замену масла 15.01', 'advised:oil'], ['Замена масла не производилась', 'checked:oil'], ['Замена масла не выполнена', 'checked:oil'], ['При необходимости замена масла', 'checked:oil'], ['Проверка колодок, при необходимости замена', 'checked:pads_front+pads_rear'], ['Следующая замена масла 52 000 км', ''],
        ['Замена масла, следующая замена через 10 000 км', 'done:oil'], ['Замена свечей из-за отказа катушки', 'done:spark_plugs'], ['Скидка на замену масла', ''],
        // a remark: known ones change nothing, others are asked about
        ['Замена масла (гарантийная)', 'done:oil'], ['Замена масла: 5 литров', 'done:oil'], ['Замена масла (Mobil)', 'done:oil'], ['Замена масла (на усмотрение)', 'unsure:oil'],
        // belts, and what is none of the rows
        ['Замена ремня безопасности водителя', ''], ['Замена ремня генератора', 'done:aux_belt'], ['Замена приводного ремня и ролика', 'done:aux_belt'], ['Замена ремня ГРМ с роликами и помпой', 'done:belt'], ['Замена ремня', 'done:belt+aux_belt?'], ['Замена ремня ГРМ и ремня генератора', 'done:aux_belt done:belt'],
        ['Замена колодок стояночного тормоза', ''], ['Подготовка к техосмотру', 'checked:inspection'], ['Техосмотр', 'done:inspection']
    ].forEach(([name, want]) => eq('a line: ' + name, W(name), want));
    // a coming work that is only the occasion of another one
    [
        ['Диагностика тормозной системы перед заменой колодок', 'checked:pads_front+pads_rear'], ['Промывка двигателя перед заменой масла', ''], ['Промывка двигателя перед плановой заменой масла и фильтра', ''], ['Проверка колодок перед заменой', 'checked:pads_front+pads_rear'], ['Осмотр тормозных дисков перед заменой передних колодок', 'checked:discs_front+discs_rear'],
        ['Перед заменой масла промыт двигатель, масло заменено', 'done:oil'], ['Диагностика перед заменой масла, колодки передние заменены', 'done:pads_front'], ['Замена фильтра салона перед сменой масла', 'done:cabin_filter'], ['Масло: до замены 500 км', ''], ['Spülung vor dem Ölwechsel', ''], ['Engine flush before oil change', ''], ['Ispiranje motora pre zamene ulja', ''],
        // ... and what only looks like it
        ['Колодки перед, замена', 'done:pads_front'], ['Тормозные колодки перед замена', 'done:pads_front+pads_rear?'], ['Замена масла до 5 литров', 'done:oil'], ['Проверка тормозной жидкости после замены масла', 'checked:brake_fluid done:oil']
    ].forEach(([name, want]) => eq('a line: ' + name, W(name), want));
    eq('the flush, and the change beside it', [W(['Промывка двигателя перед заменой масла', 'Замена масла']), W(['Промывка двигателя перед заменой масла', line('Масло 5W-30', 'fluid', 60)], { services: ['oil'] })], ['done:oil', 'done:oil']);
    eq('... named among the works, and no line says that it was done: asked', [W('Диагностика перед заменой масла', { services: ['oil'] }), W('Промывка двигателя перед заменой масла', { services: ['oil'], title: 'Замена масла' }), W([], { title: 'Диагностика перед заменой масла', services: ['oil'] })], ['unsure:oil', 'done:oil', 'checked:oil']);
    // given back
    const back = (name, more) => W(line(name, 'part', 40), Object.assign({ title: 'Чек', kind: 'other' }, more));
    eq('what was given back is neither bought nor done', [back('Колодки передние', { title: 'Возврат товара' }), back('Колодки передние', { title: 'Чек возврата', services: ['brake_pads'] }), back('Возврат: колодки передние'), back('Возврат: колодки передние', { services: ['brake_pads'] }), back('Возврат: колодки передние', { title: 'Заказ-наряд', kind: 'service' }), back('Brake pads', { title: 'Refund receipt' }), back('Prednje pločice', { title: 'Povrat robe' }), W('Замена масла', { title: 'Возврат оплаты', services: ['oil'] })], new Array(8).fill(''));
    eq('... beside what stays', [W([line('Возврат: колодки передние', 'part', 40), line('Колодки задние', 'part', 50)], { title: 'Чек', kind: 'other' }), W(['Замена передних колодок', 'Возврат старых колодок клиенту'], { services: ['brake_pads'] }), W('Замена возвратной пружины, замена масла')], ['bought:pads_rear', 'done:pads_front', 'done:oil']);
    eq('... by voice, and for say.js', [said({ title: 'Возврат колодок', kind: 'other', services: ['brake_pads'] }, { spoken: true }), Rows.weak('Возврат масла', 'oil'), Rows.weak('Промывка перед заменой масла', 'oil')], [[], 'checked', 'checked']);
    eq('... his own tick wins', said({ title: 'Возврат колодок', services: ['oil'] }, { chosen: true }), ['done:oil']);
    ['Запись на сервис', 'Запись на ТО'].forEach((title) => eq('a booking has done nothing: ' + title, W('Замена передних колодок', { title }), 'advised:pads_front'));
    [['Передние колодки: остаток 2 мм', null, 'checked:pads_front'], ['Течь тормозной жидкости', null, 'checked:brake_fluid'], ['Свечи зажигания оставлены старые', null, 'checked:spark_plugs'], ['Колодки передние, толщина 12 мм', 60, 'done:pads_front'], ['Масло моторное 5W-30, рекомендовано BMW', 60, 'done:oil']].forEach(([name, sum, want]) => eq('a line of goods: ' + name, W(line(name, 'part', sum)), want));
    eq('found in the print alone', W(line('Тормозные колодки, перед', 'part', null, 'Bremsbeläge vorn 4 mm')), 'checked:pads_front');
    eq('the part of a work that was refused', W([line('Замена передних дисков: отказ клиента'), line('Диски тормозные передние', 'part', 200)]), 'advised:discs_front');
    eq('... named among the works all the same', W('Замена масла: от работы отказались', { services: ['oil'] }), 'advised:oil');
    ['Смета на ремонт', 'Предварительный заказ-наряд', 'Коммерческое предложение', 'Kostenvoranschlag', 'Predračun'].forEach((title) => eq('an offer has done nothing: ' + title, W(['Замена передних колодок', pads], { title, services: ['brake_pads'] }), 'advised:pads_front'));
    // a remark that is not understood, asked and answered
    const u = { papers: [rec('1700000000003-1', { date: '2026-12-01', odo: 41500, items: [line('Замена масла (на усмотрение)')] })] }, U = count1(u);
    eq('not clear whether it was done: no row claims it, and it is asked', [row(U, 'oil').last, row(U, 'oil').state, row(U, 'oil').history[0].kindText, U.answer.asks.map((a) => [a.kind, a.text])], [null, 'none', 'не ясно, сделано ли', [['done', 'В документе от 01.12.2026 есть «Масло и фильтр». Это сделали?']]]);
    eq('... «да»', row(count1(Object.assign({ marks: marked(u, [U.answer.asks[0].options[0].mark]) }, u)), 'oil').last.date, '2026-12-01');
    eq('what a title says of a work, for say.js', [Rows.weak('Долив масла', 'oil'), Rows.weak('Проверка колодок', 'brake_pads'), Rows.weak('Проверка тормозов', 'brake_discs'), Rows.weak('Замена масла', 'oil'), Rows.weak('Замена масла и проверка колодок', 'brake_pads'), Rows.weak('Мойка', 'wash'), Rows.weak(null, 'oil')], ['part', 'checked', 'checked', null, 'checked', null, null]);
    ok('a strange line is nothing and no crash', ['', ',', '...', 'и', '/ / /', 'замена', 'задних', '(((', ': :', 'а и но с при без', 'ё'.repeat(200)].every((x) => { Rows.parse(x); return W(x || 'x') === ''; }));
});

part(13, () => {
    const cars1 = (papers, more) => count1(Object.assign({ papers }, more || {})), plug = (date, odo) => rec(null, { date, odo, items: [line('Замена свечей')], services: ['spark_plugs'] });
    const see = (T, id) => { const r = row(T, id || 'oil'); return [r.state, r.next && r.next.leftKm, r.soft, r.notes[0] || null]; };
    // kilometres that nobody knows
    const own = { papers: [oil('1700000000001-1', '2023-01-01', 12000)], dots: [] }, iv = marked(own, [{ do: 'interval', row: 'oil', km: 7500 }]);
    eq('only kilometres and no odometer: no «в норме», but the years are over', see(cars1(own.papers, { dots: [], marks: iv })), ['soon', null, true, 'Ваш срок только по пробегу, а по времени уже пора: раз в год']);
    const late = { papers: [oil('1700000000001-1', '2026-11-01', 12000)], dots: [] };
    eq('... and when they are not', see(cars1(late.papers, { dots: [], marks: iv })), ['age', null, false, 'Пробег неизвестен: сколько осталось, не посчитать']);
    eq('... the first line says so too', cars1(late.papers, { dots: [], marks: iv }).answer.head, 'Сроков пока не знаю');
    eq('... plugs of 2018', see(cars1([plug('2018-01-01', 12000)], { dots: [] }), 'spark_plugs').slice(0, 2), ['age', null]);
    const dots = (last) => [[ms('2026-01-01'), 30000], [ms(last), 36000]];
    eq('an odometer 60 days old counts, one of 61 does not', ['2026-10-25', '2026-10-24'].map((d) => see(cars1([plug('2026-01-01', 30000)], { dots: dots(d) }), 'spark_plugs').slice(0, 2)), [['ok', 54000], ['age', null]]);
    eq('... what an old one proves stands', see(cars1([plug('2020-01-01', 1000)], { dots: [[ms('2020-01-01'), 1000], [ms('2025-01-01'), 62000]] }), 'spark_plugs').slice(0, 2), ['due', -1000]);
    eq('... the date goes on counting, and it is said', see(cars1([oil(null, '2026-06-01', 32000)], { dots: dots('2026-09-01') })), ['ok', null, false, 'Пробег неизвестен с 01.09.2026: считаю только по дате']);
    // a paper that names kilometres alone
    const next = (date, odo, km) => [oil(null, date, odo, { next: { km, date: null } })];
    eq('kilometres alone, and the years are over: «скоро» with both', see(cars1(next('2025-06-01', 28000, 44500), { dots: [[ms('2025-06-01'), 28000], [ms('2026-12-23'), 41500]] })), ['soon', 3000, true, 'Сервис написал только пробег, а по обычному сроку уже пора: год']);
    eq('... not before they are over', see(cars1(next('2026-06-01', 35000, 50000)))[0], 'ok');
    eq('... no reminder comes of it', H.remind(cars1(next('2025-06-01', 28000, 44500)), NONE, { hour: 12, now: NOW }).text, null);
    const his = (date) => cars1([oil('1700000000001-1', date, 28000)], { marks: marked(own, [{ do: 'interval', row: 'oil', km: 20000 }]) });
    eq('the owner own kilometres alone, and the years are over: the same', [see(his('2025-06-01')), row(his('2025-06-01'), 'oil').next.text, row(his('2025-06-01'), 'oil').also], [['soon', null, true, 'Ваш срок только по пробегу, а по времени уже пора: раз в год'], 'срок вышел 01.06.2026', 'По вашему сроку: через 6 000 км']);
    eq('... not before they are over, and no reminder', [row(his('2026-06-01'), 'oil').state, H.remind(his('2025-06-01'), NONE, { hour: 12, now: NOW }).text], ['ok', null]);
    // the workshop's next visit
    const visit = (items, services, n, more) => [rec('1700000000009-1', Object.assign({ date: '2026-11-20', odo: 41300, items: items.map((x) => line(x)), services, next: n }, more || {}))], by = (T, id) => { const x = row(T, id); return x && x.next && x.next.by; };
    const two = cars1(visit(['Замена тормозной жидкости', 'Замена фильтра салона'], ['brake_fluid', 'cabin_filter'], { km: null, date: '2026-12-20' }));
    eq('the next visit of a paper with several works is of none of them', [by(two, 'brake_fluid'), by(two, 'cabin_filter'), two.answer.counts.due], ['usual', 'usual', 0]);
    eq('... it is said once, above', two.answer.visit, { text: 'Сервис ждёт на следующее обслуживание: срок вышел 20.12.2026', km: null, date: '2026-12-20', paper: '1700000000009-1' });
    eq('... and nothing is sent', H.remind(two, NONE, { hour: 12, now: NOW }).text, null);
    const top = cars1(visit(['Долив масла', 'Замена тормозной жидкости'], ['oil', 'brake_fluid'], { km: 41900, date: null }));
    eq('a top-up beside another work', [by(top, 'brake_fluid'), top.answer.visit.km], ['usual', 41900]);
    const one = (n) => { const T = cars1(visit(['Замена тормозной жидкости'], ['brake_fluid'], n)); return [by(T, 'brake_fluid'), T.answer.visit === null]; };
    eq('one work alone: its term when it could be, else the visit', [one({ km: null, date: '2028-11-20' }), one({ km: null, date: '2026-12-20' }), one({ km: 51300, date: null })], [['paper', true], ['usual', false], ['usual', false]]);
    eq('with the oil it is the oil own', [by(cars1(visit(['Замена масла', 'Замена тормозной жидкости'], ['oil', 'brake_fluid'], { km: 51300, date: null })), 'oil'), cars1(visit(['Замена масла'], ['oil'], { km: 51300, date: null })).answer.visit], ['paper', null]);
    eq('gone when the oil was changed since, or two months after its day', [cars1(visit(['Диагностика'], [], { km: null, date: '2027-03-01' }).concat(oil(null, '2026-12-01', 41500))).answer.visit, cars1(visit(['Диагностика'], [], { km: null, date: '2026-10-01' }, { date: '2026-03-01', odo: 32000 })).answer.visit], [null, null]);
    // advice
    const adv = (date) => rec(null, { date, items: [line('Рекомендуется замена задних тормозных дисков')] }), look = (text) => rec(null, { date: '2026-12-01', odo: 41500, items: [line(text)] }), D = (l, marks) => { const r = row(count1({ papers: l, marks: marks || NONE }), 'discs_rear'); return [r.state, r.advice, r.notes[0]]; };
    eq('advice stands', D([adv('2026-10-01')]), ['soon', '2026-10-01', 'Сервис советовал заменить: 01.10.2026']);
    eq('... until a later look finds it good', D([adv('2026-10-01'), look('Проверка задних тормозных дисков: износ в норме')]), ['none', null, 'Проверено 01.12.2026, а 01.10.2026 сервис советовал заменить']);
    eq('... and not by one that finds it worn, or an earlier one', [D([adv('2026-10-01'), look('Задние тормозные диски: износ 90 %')])[0], D([adv('2026-12-10'), look('Проверка задних тормозных дисков')])[0]], ['soon', 'soon']);
    eq('... after a year and a half it is a note', ['2025-06-24', '2025-06-23'].map((d) => D([adv(d)]).slice(0, 2)), [['soon', '2025-06-24'], ['none', null]]);
    const mine = marked({ papers: [adv('2026-10-01')] }, [{ do: 'checked', row: 'discs_rear', date: '2026-12-20' }]);
    eq('his own «проверили, ещё ходит»', [D([adv('2026-10-01')], mine)[0], row(count1({ papers: [adv('2026-10-01')], marks: mine }), 'discs_rear').history.map((h) => [h.kind, h.src, !!h.mark]), H.cleanMarks(JSON.parse(JSON.stringify(mine)))], ['none', [['checked', 'owner', true], ['advised', 'paper', false]], mine]);
    eq('... is no change of the thing', row(count1({ marks: mine }), 'discs_rear').last, null);
    const again = (m) => count1({ marks: m }), C = H.mark(NONE, { id: hex(1), rev: 0, do: 'checked', row: 'oil', date: '2026-12-20', next: { date: '2027-01-01' }, set: 'winter' }, { now: NOW, T: again(NONE), papers: [], again });
    eq('... with nothing in it but the look', [C.status, C.body.said, C.marks.list[0].next, C.marks.list[0].set], [201, 'Записал, проверено: масло', null, null]);
    eq('... and needs its day', H.mark(NONE, { id: hex(1), rev: 0, do: 'checked', row: 'oil' }, { now: NOW, T: again(NONE), papers: [], again }).body.field, 'date');
    // words of papers that end on a day
    const pol = row(count1({ papers: [rec(null, { kind: 'insurance', title: 'Полис страхования', date: '2026-01-15', total: 100, until: '2027-01-14' })] }), 'insurance'), guess = row(count1({ papers: [rec(null, { kind: 'insurance', title: 'Полис страхования', date: '2026-01-15', total: 100 })] }), 'insurance');
    eq('a policy with its day: no workshop wrote it, and nothing is to be made better', [pol.next.byText, pol.interval.why], ['так написано в документе', null]);
    ok('... one without it says that the day is a guess', guess.next.by === 'usual' && /точную дату/.test(guess.interval.why));
    eq('a battery that BMW found good last year', row(count1({ bmw: { batt: { v: 200, t: ms('2025-12-01') } } }), 'battery').state, 'none');
});

/* ---------------- 14. the car's fault memory ---------------- */

part(14, () => {
    const pads = (date, odo) => rec(null, { date, odo, items: [line('Замена передних тормозных колодок', 'work', 90)], services: ['brake_pads'] });
    const E = (o) => Object.assign({ row: 'pads_front', ru: 'Датчик износа просит заменить передние тормозные колодки.', at: ms('2026-12-10'), old: false, sure: 'likely', care: 'soon' }, o);
    const see = (papers, faults, more) => count1(Object.assign({ papers, faults }, more)), brief = (T) => { const r = row(T, 'pads_front'); return [r.state, r.soft, r.notes[0] || null, r.facts, T.done]; };
    const plain = see([pads('2026-03-01', 32000)], []), T = see([pads('2026-03-01', 32000)], [E()]);
    eq('without an entry the work is as it was', brief(plain), [row(plain, 'pads_front').state, false, null, [], {}]);
    ok('... and that is no «скоро»', ['age', 'ok'].indexOf(row(plain, 'pads_front').state) >= 0, row(plain, 'pads_front').state);
    eq('the car asks for it: «скоро», and why', brief(T), ['soon', true, 'В памяти машины запись: датчик износа просит заменить передние тормозные колодки (увидели 10.12.2026; точно не подтверждено)', [], {}]);
    ok('... the head says it, and never «Ничего не просрочено» beside it', /^Скоро: передние колодки/.test(T.answer.head), T.answer.head);
    eq('... nothing is sent: an entry is no term', [T.due.some((d) => d.row === 'pads_front'), H.remind(T, NONE, { hour: 12, now: NOW }).text], [false, H.remind(plain, NONE, { hour: 12, now: NOW }).text]);
    eq('... also where no paper speaks of the work, and one of the first reading', [brief(see([], [E({ sure: 'known' })])).slice(0, 3), brief(see([pads('2026-03-01', 32000)], [E({ sure: 'known', old: true })]))[2]],
        [['soon', true, 'В памяти машины запись: датчик износа просит заменить передние тормозные колодки (увидели 10.12.2026)'], 'В памяти машины запись: датчик износа просит заменить передние тормозные колодки (увидели 10.12.2026, а с какого времени она там, неизвестно)']);
    // done since: the entry may only not have been erased
    const D = see([pads('2026-03-01', 32000), pads('2026-12-12', 41500)], [E()]), same = see([pads('2026-12-10', 41400)], [E()]), before = see([pads('2026-12-09', 41400)], [E()]);
    eq('changed after it: no «скоро», only that the entry is older', brief(D), [row(see([pads('2026-12-12', 41500)], []), 'pads_front').state, false, null, [{ label: 'Память машины', text: 'там ещё есть запись об этом, могла остаться с того времени' }], { pads_front: '2026-12-12' }]);
    eq('... to the day', [same.done, before.done, row(before, 'pads_front').state], [{ pads_front: '2026-12-10' }, {}, 'soon']);
    eq('... an entry that came back after the change asks again', brief(see([pads('2026-12-12', 41500)], [E({ at: ms('2026-12-20') })]))[0], 'soon');
    eq('... and of two entries the newer one counts', see([pads('2026-12-12', 41500)], [E({ at: ms('2026-12-20') }), E()]).done, {});
    eq('... one of BMW\'s first list, nobody knows since when: left over when the pads are half a year old at most', ['2026-06-13', '2026-06-12'].map((d) => { const x = see([pads(d, 35500)], [E({ old: true })]); return [row(x, 'pads_front').state === 'soon', x.done]; }), [[false, { pads_front: '2026-06-13' }], [true, {}]]);
    eq('his own mark is a change too', count1({ faults: [E()], marks: marked({ faults: [E()] }, [{ do: 'done', row: 'pads_front', date: '2026-12-15' }]) }).done, { pads_front: '2026-12-15' });
    // a term that is there already stays what it is
    const late = marked({ papers: [pads('2026-03-01', 32000)] }, [{ do: 'interval', row: 'pads_front', km: 5000 }]), L = see([pads('2026-03-01', 32000)], [E()], { marks: late });
    eq('«пора» by his own interval stays «пора», and is told', [row(L, 'pads_front').state, row(L, 'pads_front').soft, L.due.some((d) => d.row === 'pads_front' && !d.soft)], ['due', false, true]);
    // what the table has no row for
    const engine = E({ row: null, ru: 'Были пропуски зажигания.', care: 'soon' }), calm = [rec(null, { date: '2026-11-01', odo: 41000, items: [line('Замена масла', 'work', 90)], services: ['oil'] })], h = (faults, more) => see(calm, faults, more).answer.head;
    eq('nothing is due: said, unless the memory has what is not to be put off', [h([]), h([engine]), h([E({ row: 'battery', care: 'show' })]).slice(0, 5)], ['Ничего не просрочено', 'По срокам порядок, но есть ошибки, которые не стоит откладывать', 'Скоро']);
    eq('... also when its row is put away', h([E()], { marks: marked({}, [{ do: 'hide', row: 'pads_front', on: true }]) }), 'По срокам порядок, но есть ошибки, которые не стоит откладывать');
    eq('... and not of one that is older than the change', see(calm.concat(pads('2026-12-12', 41500)), [E()]).answer.head, 'Ничего не просрочено');
});

all.filter((p) => !only.length || only.indexOf(p[0]) >= 0).forEach((p) => { try { p[1](); } catch (e) { ok('part ' + p[0] + ' ran', false, e.stack); } });
console.log(count - failed + ' of ' + count + ' checks passed');
process.exit(failed ? 1 : 0);
