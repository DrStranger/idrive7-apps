'use strict';
/**
 * intervals_check.js - checks the intervals for the very car (server/HEALTH.md; server/lib/car_card.js, intervals.js and their place in health.js): pure
 * functions, so no server, no file, no network and no clock. Every car, shop and number is made up.
 *
 *   node tools/intervals_check.js [--verbose] [--only=1,2,7]
 *   node tools/intervals_check.js --answers=FILE       writes the answers of the made-up cars and of every change as JSON (what the site and the app are built against)
 *
 * One line per failed check (every one with --verbose), exit 1 on any failure.
 *   1. The card: each value, a wrong one, BMW's answer, what words prove and what they do not.
 *   2. The sources: his word, BMW's, the papers'; another car's basic data; what is shown and asked.
 *   3. A change of the card: every refusal, the same id twice, rev, back to the automatic; a broken file.
 *   4. The intervals: every rule, never looser than the usual one, the driving; half a card.
 *   5. Claude's answers: the bounds, only stricter, «none».
 *   6. Whose word counts: the earliest of paper, BMW and counted; what is quoted; his own.
 *   7. Counted from new: soft, a question, his answer.
 *   8. The table: the members of the contract, the rows of a drive, no card at all as before.
 *   9. Reminders: a card that changes, the day after the update, nothing twice, nothing silent.
 *  10. Intervals of up to eight rows, by hand and by voice, and what a receiver before 0.45.0 makes of them.
 *  11. The time of a table with 300 papers.
 */
const fs = require('fs');
const path = require('path');
const lib = (f) => require(path.join(__dirname, '..', 'server', 'lib', f));
const H = lib('health.js'), Rows = lib('health_rows.js'), Paper = lib('paper.js'), Card = lib('car_card.js'), Intervals = lib('intervals.js');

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

const DAY = 86400000, TODAY = '2026-12-24', YEAR = 2026, ms = (date, hour) => Date.UTC(+date.slice(0, 4), date.slice(5, 7) - 1, +date.slice(8)) + (hour === undefined ? 10 : hour) * 3600000;
const NOW = ms(TODAY, 12), NONE = H.cleanMarks(null), hex = (n) => String(n).padStart(32, '0');
const line = (name, type, sum) => ({ name, orig: null, type: type || 'work', qty: 1, sum: sum === undefined ? null : sum });
let made = 0;
function rec(id, p, more) {
    const paper = Paper.again(Object.assign({ kind: 'service', title: 'Заказ-наряд', pages: [1], date: null, time: null, seller: null, cur: 'EUR', total: null, odo: null, fuel: null, items: [], services: [], next: null, unclear: null }, p), NOW + 400 * DAY);
    return Object.assign({ id: id || 1700000000000 + (++made) + '-1', paper }, more || {});
}
const oil = (date, odo, more) => rec(null, Object.assign({ date, odo, seller: 'Servis Primer', items: [line('Замена масла и фильтра', 'work', 100)], services: ['oil', 'oil_filter'] }, more || {}));
const work = (date, odo, name, code, more) => rec(null, Object.assign({ date, odo, seller: 'Servis Primer', items: [line(name, 'work', 60)], services: [code] }, more || {}));
/** The ends of trips up to today: km now, so many a day. */
const drive = (now, perDay, days, today) => { const out = [], end = ms(today || TODAY, 8); for (let i = days || 400; i >= 0; i -= 5) out.push([end - i * DAY, Math.round(now - i * perDay)]); return out; };
const card = (own, bmw, papers, burns) => Card.make({ own: Card.clean(own || {}, YEAR), bmw: bmw ? Card.ofBasic(bmw, YEAR) : null, proved: papers ? Card.proved(papers) : {}, burns: !!burns });
/** count() of a made-up car as report_health.js makes it. */
function table(o) {
    const c = o.card === null ? undefined : o.card || card(), v = c ? c.values : {};
    return H.count(Object.assign({ today: TODAY, papers: [], marks: NONE, bmw: null, dots: drive(60000, 40), currency: 'EUR', use: null, said: null }, o, { car: { id: 'car1', power: v.power || o.power || null, awd: v.awd === undefined ? null : v.awd, coupling: c ? c.coupling : null }, card: c, cardRev: o.rev || 0, cardSkip: o.skip || [] }));
}
const row = (T, id) => T.answer.rows.find((r) => r.id === id) || null;
const again = (o) => (marks) => table(Object.assign({}, o, { marks }));
function mark(o, marks, body, id) {
    const a = again(o);
    return H.mark(marks, Object.assign({ id: id || hex(1000 + (++made)), rev: marks.n }, body), { now: NOW, T: a(marks), papers: (o.papers || []).map((x) => x.id), again: a });
}
function marked(o, bodies) {
    return bodies.reduce((m, b) => { const r = mark(o, m, b); if (r.status !== 201) throw new Error('a mark of a check was refused: ' + JSON.stringify([b, r.status, r.body.error])); return r.marks; }, NONE);
}

const BASIC = { brand: 'BMW', modelName: 'M240i xDrive', series: '2', seriesDevt: 'G42', engine: 'B58B', driveTrain: 'CONV', propulsionType: 'BE', bodyType: 'Coupe', constructionDate: '2022-05-04T00:00:00.000+0000' };
const FOUR = [{ do: 'interval', rows: ['oil', 'air_filter', 'cabin_filter'], km: 4000 }, { do: 'interval', rows: ['gearbox_oil', 'transfer_oil', 'axle_oil', 'coupling_oil'], km: 40000 }];

/* ---------------- the made-up cars of the answers ---------------- */

function cars() {
    const papers = [
        oil('2025-11-20', 30400, { next: { km: 45400, date: '2027-11-20' } }), oil('2026-10-05', 40600, { next: { km: 55600, date: null } }),
        work('2025-11-20', 30400, 'Замена воздушного фильтра', 'air_filter'), work('2025-11-20', 30400, 'Замена фильтра салона', 'cabin_filter'), work('2025-06-10', 25200, 'Замена тормозной жидкости', 'brake_fluid')
    ];
    const bmw = { odo_km: { v: 43200, t: ms('2026-12-23', 18) }, cbs: { v: [{ id: 1, code: 'oil', ym: 202710, km: 12400, status: 'OK' }, { id: 3, code: 'brake_fluid', ym: 202706, km: null, status: 'OK' }], t: ms('2026-12-23', 18) } };
    const sporty = { card: card({ gear: 'auto' }, BASIC, papers), rev: 1, papers, bmw, dots: drive(43200, 32), use: { trips: 212, days: 330, short: false, hard: true } };
    const own = Object.assign({}, sporty); own.marks = marked(sporty, FOUR);
    const plain = { card: card(null, { brand: 'BMW', modelName: 'X1 sDrive18i', series: 'X', seriesDevt: 'U11', engine: 'B38N', driveTrain: 'CONV', constructionDate: '2023-02-10T00:00:00.000+0000' }), papers: [oil('2026-08-14', 41200)], dots: drive(46000, 35) };
    const electric = { card: card(null, { brand: 'BMWi', modelName: 'i4 eDrive40', series: 'i4', seriesDevt: 'G26', engine: 'XX0', driveTrain: 'BEV', constructionDate: '2023-06-01T00:00:00.000+0000' }), papers: [work('2026-03-20', 21900, 'Замена фильтра салона', 'cabin_filter')], dots: drive(34900, 45) };
    const none = { card: card(), papers: [oil('2026-08-14', 41200)], dots: drive(46000, 35), power: 'petrol' };
    // bought used: no record of the drive's oils, and by the count from new two of them are over
    const used = { card: card({ make: 'BMW', model: '330i xDrive', series: 'G20', engine: 'B48', year: 2019, gear: 'auto' }), rev: 2, papers: [oil('2026-09-01', 88000)], dots: drive(92400, 40) };
    const fresh = { card: card({ make: 'Skoda', model: 'Octavia 2.0 TSI', year: 2025, gear: 'dct', awd: false }), rev: 1, papers: [], dots: drive(9200, 30, 300) };
    return { sporty_own: own, sporty, ask_gear: plain, electric, no_card: none, from_new_over: used, from_new: fresh, papers_only: null };
}

function writeAnswers(file) {
    const all = cars(), out = { get: {}, card: {}, mark: {} };
    Object.keys(all).forEach((k) => { out.get[k] = (all[k] ? table(all[k]) : H.count({ today: TODAY, car: { id: null, power: null, awd: null }, papers: [oil('2026-08-14', 41200)], marks: NONE, bmw: null, faults: [], dots: [], currency: 'EUR' })).answer; });
    // POST car/card: the car whose gearbox is not known
    const plain = all.ask_gear, words = {}, tableOf = (s) => table(Object.assign({}, plain, { card: Card.make({ own: Object.assign(Card.clean(words, YEAR), s.set), bmw: Card.ofBasic({ brand: 'BMW', modelName: 'X1 sDrive18i', seriesDevt: 'U11', engine: 'B38N', driveTrain: 'CONV', constructionDate: '2023-02-10' }, YEAR), proved: {} }), rev: s.n, skip: s.skip })).answer;
    let n = 0;
    const send = (name, state, body) => {
        const request = Object.assign({ id: hex(300 + (n++)), rev: state.n }, body), r = Card.change(state, request, { year: YEAR, again: tableOf });
        out.card[name] = { request, status: r.status, answer: r.body };
        return r.state || state;
    };
    const s0 = Card.cleanState(null, YEAR), s1 = send('set', s0, { set: { gear: 'dct' } });
    send('known', s1, { id: hex(300), rev: 0, set: { gear: 'dct' } });
    send('back', s1, { set: { gear: null } });
    send('several', s1, { set: { year: 2022, awd: true, kw: 115 } });
    send('skip', s0, { skip: 'gear' });
    send('changed', s1, { rev: 0, set: { gear: 'manual' } });
    send('bad_value', s0, { set: { year: 1900 } });
    send('bad_value_kw', s0, { set: { kw: 5000 } });
    send('bad_card', s0, { set: { wings: 2 } });
    // POST health/mark: the sporty car
    const o = all.sporty, say = (name, marks, body) => {
        const request = Object.assign({ id: hex(400 + (n++)), rev: marks.n }, body), r = H.mark(marks, request, { now: NOW, T: again(o)(marks), papers: o.papers.map((x) => x.id), again: again(o) });
        out.mark[name] = { request, status: r.status, answer: r.body };
        return r.marks || marks;
    };
    const eight = ['oil', 'air_filter', 'cabin_filter', 'gearbox_oil', 'transfer_oil', 'axle_oil', 'coupling_oil', 'spark_plugs'];
    const m1 = say('interval_eight', NONE, { do: 'interval', rows: eight, km: 40000, months: null });
    say('interval_known', m1, { id: out.mark.interval_eight.request.id, do: 'interval', rows: eight, km: 40000, months: null });
    say('interval_undo', m1, { do: 'undo', of: out.mark.interval_eight.request.id });
    say('interval_keep', NONE, { do: 'interval', rows: ['oil', 'spark_plugs', 'gearbox_oil'], km: 15000, months: null, keep: 'months' });
    say('interval_back', m1, { do: 'interval', rows: eight, km: null, months: null });
    say('interval_one', NONE, { do: 'interval', row: 'oil', km: 4000, months: null });
    say('interval_changed', m1, { rev: 0, do: 'interval', rows: ['oil', 'spark_plugs'], km: 5000 });
    say('interval_bad_km', NONE, { do: 'interval', rows: eight, km: 100 });
    say('interval_bad_months', NONE, { do: 'interval', rows: eight, km: 40000, months: 999 });
    say('interval_bad_row', NONE, { do: 'interval', rows: ['oil', 'insurance'], months: 12 });
    say('interval_no_row', NONE, { do: 'interval', rows: eight.concat(['belt']), km: 40000 });
    say('interval_bad_mark', NONE, { do: 'interval_all', rows: eight, km: 40000 });
    // the two answers of «Меняли?»
    const used = all.from_new_over, ask = table(used).answer.asks[0];
    ask.options.slice(1).forEach((x, i) => { const request = Object.assign({ id: hex(500 + i), rev: 0 }, x.mark), r = H.mark(NONE, request, { now: NOW, T: table(used), papers: [], again: again(used) }); out.mark[i ? 'never_unknown' : 'never_no'] = { request, status: r.status, answer: r.body }; });
    const part = (k) => JSON.stringify(k) + ':{\n' + Object.keys(out[k]).map((x) => JSON.stringify(x) + ':' + JSON.stringify(out[k][x])).join(',\n') + '\n}';
    fs.writeFileSync(file, '{' + ['get', 'card', 'mark'].map(part).join(',') + '}\n');
}
if (answers) { writeAnswers(answers); process.exit(0); }

/* ---------------- the checks ---------------- */

const all = [];
const part = (n, fn) => all.push([String(n), fn]);
const vals = (own, year) => Card.make({ own: Card.clean(own, year || YEAR), bmw: null, proved: {} });
/** What words prove, short. */
const says = (make, model, engine, more) => { const c = vals(Object.assign({ make, model, engine }, more || {})), v = c.values; return [v.power, v.turbo, v.awd, v.gear, c.sporty]; };

part(1, () => {
    const good = { make: 'Skoda', model: 'Octavia Combi 1.5', series: 'NX', engine: 'DPCA', year: 2021, power: 'petrol', turbo: true, gear: 'dct', awd: false, kw: 110 };
    eq('a card as it is typed', Card.clean(good, YEAR), good);
    eq('... its blanks', Card.clean({ make: '  Alfa   Romeo ' }, YEAR).make, 'Alfa Romeo');
    eq('... Cyrillic', [Card.clean({ make: 'бмв', model: 'Нива 4х4' }, YEAR).make, Card.clean({ model: 'Нива Трэвел' }, YEAR).model], ['BMW', 'Нива Трэвел']);
    const none = Object.keys(good);
    eq('every wrong value is none', none.map((k) => Card.clean({ [k]: { make: 'x'.repeat(25), model: '<b>x</b>', series: 7, engine: 'a\u0000b', year: 1949, power: 'gas', turbo: 'yes', gear: 'toString', awd: 1, kw: 9 }[k] }, YEAR)[k]), none.map(() => null));
    eq('... of the year and the power, to the edge', [1950, YEAR + 1, YEAR + 2, 2020.5, '2020'].map((year) => Card.clean({ year }, YEAR).year).concat([10, 1500, 1501].map((kw) => Card.clean({ kw }, YEAR).kw)), [1950, YEAR + 1, null, null, null, 10, 1500, null]);
    eq('a VIN is no model, also with blanks in it', ['WBA00000000000017', 'WBA 0000 0000 000017', 'x WBA00000000000017'].map((model) => Card.clean({ model }, YEAR).model), [null, null, null]);
    eq('no card at all', [null, 5, [], 'x', { constructor: 1 }].map((x) => JSON.stringify(Card.clean(x, YEAR)) === JSON.stringify(Card.clean({}, YEAR))), [true, true, true, true, true]);

    eq('BMW: a petrol car with all wheels driven', Card.ofBasic(BASIC, YEAR), { make: 'BMW', model: 'M240i xDrive', series: 'G42', engine: 'B58B', year: 2022, power: 'petrol', turbo: true, gear: null, awd: true, kw: null });
    eq('... two driven wheels, the body only in modelRange', [Card.ofBasic({ brand: 'BMW', modelName: 'X1 sDrive18i', modelRange: 'U11', series: 'X', engine: 'B38N', driveTrain: 'CONV' }, YEAR)].map((c) => [c.series, c.awd, c.power])[0], ['U11', false, 'petrol']);
    eq('... a diesel: by the engine, never by propulsionType', Card.ofBasic({ brand: 'BMW', modelName: 'X3', engine: 'B47D', driveTrain: 'CONV', propulsionType: 'BE' }, YEAR).power, 'diesel');
    eq('... a plug-in, an electric one', [{ driveTrain: 'PHEV', modelName: 'X3 30e' }, { brand: 'BMWi', driveTrain: 'BEV', modelName: 'i5 eDrive40', engine: 'XX0' }].map((x) => { const c = Card.ofBasic(Object.assign({ brand: 'BMW' }, x), YEAR); return [c.make, c.power, c.turbo, c.gear, c.engine]; }), [['BMW', 'hybrid', null, null, null], ['BMW', 'electric', null, 'none', null]]);
    eq('... a MINI, a Supra, a motorcycle', ['MINI', 'Toyota-Supra', 'BMW Motorrad', 'Tractor'].map((brand) => { const c = Card.ofBasic({ brand, modelName: 'Cooper S' }, YEAR); return c && c.make; }), ['MINI', 'Toyota', null, null]);
    eq('... of nothing in it: no card', [null, [], 'x', {}, { brand: 'BMW' }, { brand: 5, modelName: {} }].map((x) => Card.ofBasic(x, YEAR)), [null, null, null, null, null, null]);
    ok('... an unknown engine and no model: the petrol or diesel stays open', Card.ofBasic({ brand: 'BMW', modelName: 'M135 xDrive', engine: 'QQQ', driveTrain: 'CONV' }, YEAR).power === null);
    ok('... nothing else of the answer is kept', !/OptionX|ColourX|WBA0/.test(JSON.stringify(Card.ofBasic(Object.assign({ fullSAList: 'OptionX', colourCode: 'ColourX', vin: 'WBA00000000000017' }, BASIC), YEAR))));

    eq('all-wheel drive by its names', [['BMW', 'X3 xDrive20d'], ['Audi', 'A4 quattro'], ['Mercedes', 'E 220 d 4MATIC'], ['Subaru', 'Forester AWD'], ['VW', 'Tiguan 4Motion'], ['Lada', 'Нива 4x4'], ['Hyundai', 'Tucson HTRAC']].map((x) => says(x[0], x[1])[2]), new Array(7).fill(true));
    eq('... what only looks so', [['BMW', 'X5'], ['BMW', 'M3'], ['Audi', 'Q5'], ['Renault', '4'], ['BMW', '4 Gran Coupe']].map((x) => says(x[0], x[1])[2]), new Array(5).fill(null));
    eq('... two driven wheels by name', says('BMW', 'X1 sDrive18i')[2], false);
    eq('a sporty engine', [['BMW', 'M135i'], ['BMW', 'M3 Competition'], ['BMW', 'X3 M40i'], ['BMW', 'X5 M'], ['Mercedes-Benz', 'C 63 AMG'], ['Audi', 'RS6'], ['Audi', 'S3'], ['VW', 'Golf R'], ['Porsche', '911 GT3'], ['Honda', 'Civic Type R'], [null, 'M340i']].map((x) => says(x[0], x[1])[4]), new Array(11).fill(true));
    eq('... a trim is none', [['BMW', '320i M Sport'], ['BMW', 'X3 M Sport'], ['BMW', '118i M Paket'], ['Mercedes', 'A 180 AMG Line'], ['Audi', 'A4 S line'], ['Lexus', 'RS 350'], ['Infiniti', 'M35'], ['VW', 'Golf R-Line'], ['Hyundai', 'i30 N Line'], ['Volvo', 'S60'], ['Tesla', 'Model S'], ['BMW', 'i4 M50']].map((x) => says(x[0], x[1])[4]), new Array(12).fill(false));
    eq('... by the power alone', [219, 220].map((kw) => vals({ make: 'Kia', model: 'Stinger', kw }).sporty), [false, true]);
    eq('a turbo by its names', [['Skoda', 'Octavia 1.5 TSI'], ['Audi', 'A6 45 TFSI'], ['Ford', 'Focus 1.0 EcoBoost'], ['BMW', '320d'], ['Renault', 'Megane 1.5 dCi'], ['Opel', 'Astra 1.4 Turbo']].map((x) => says(x[0], x[1]).slice(0, 2)), [['petrol', true], ['petrol', true], ['petrol', true], ['diesel', true], ['diesel', true], [null, true]]);
    eq('... an electric «Turbo» has none', says('Porsche', 'Taycan Turbo').slice(0, 2), ['electric', null]);
    eq('BMW engines by their code', ['B48', 'N52B30', 'B57', 'S58', 'Q99'].map((e) => says('BMW', null, e).slice(0, 2).concat(says('BMW', null, e)[4])), [['petrol', true, false], ['petrol', false, false], ['diesel', true, false], ['petrol', true, true], [null, null, false]]);
    eq('... of another make: nothing', says('Volvo', 'S60', 'B48')[1], null);
    eq('the gearbox by its name', [['Skoda', 'Octavia DSG'], ['Porsche', '911 PDK'], ['Subaru', 'XV CVT'], ['Audi', 'A6 tiptronic'], ['BMW', '320i Steptronic'], ['Tesla', 'Model 3']].map((x) => says(x[0], x[1])[3]), ['dct', 'dct', 'cvt', 'auto', null, 'none']);
});

part(2, () => {
    const mine = vals({ make: 'BMW', model: 'M240i', awd: false, gear: 'manual' }).values, both = card({ gear: 'manual', awd: false, turbo: false }, BASIC);
    ok('his word first, member by member', mine.awd === false && both.values.gear === 'manual' && both.values.awd === false && both.values.turbo === false && both.values.model === 'M240i xDrive' && both.from.awd === 'owner' && both.from.model === 'bmw', both.values);
    eq('BMW of another car than he named: not used', [card({ make: 'Audi' }, BASIC), card({ make: 'BMW', model: 'X5 M50d' }, BASIC)].map((c) => [c.values.model, c.values.series, c.values.awd]), [[null, null, null], ['X5 M50d', null, null]]);
    eq('... the same one, said otherwise', [card({ model: 'm240i' }, BASIC), card({ make: 'bmw', model: 'BMW M240i coupe' }, BASIC)].map((c) => c.values.series), ['G42', 'G42']);
    const papers = [work('2026-01-01', 30000, 'Замена масла АКПП', 'gearbox_oil'), rec(null, { date: '2026-02-01', items: [line('Масло раздаточной коробки')], services: ['transfer_oil'] })];
    const proved = Card.proved(papers);
    eq('the papers: the gearbox and the driven wheels', [proved.gear, card(null, null, papers).from.gear], ['auto', 'papers']);
    eq('... two gearboxes on the papers of one car: neither', Card.proved(papers.concat([work('2026-03-01', 31000, 'Замена масла в МКПП', 'gearbox_oil')])).gear, undefined);
    eq('nothing known', [Card.known(card()), Card.known(null), Card.known(Card.make({ own: Card.clean({ power: 'petrol' }, YEAR), bmw: null, proved: {} })), Card.known(card(null, BASIC))], [false, false, false, true]);
    const shape = (c, skip) => Card.shape(c, 3, skip);
    eq('the title', [shape(card(null, BASIC)).title, shape(card({ make: 'BMW', model: 'BMW X5' })).title, shape(card({ make: 'Lada' })).title, shape(card()).title], ['BMW M240i xDrive', 'BMW X5', 'Lada', null]);
    eq('where it is from', [card(null, BASIC), card({ kw: 285 }, BASIC), card({ make: 'Lada' }), card(null, null, papers), card()].map((c) => [shape(c).by, shape(c).byText]), [['bmw', 'по данным BMW'], ['owner', 'по данным BMW и вашим словам'], ['owner', 'с ваших слов'], ['papers', 'по вашим документам и поездкам'], [null, null]]);
    eq('what is asked, one at a time', [{}, { power: 'petrol' }, { power: 'petrol', turbo: true }, { power: 'petrol', turbo: true, gear: 'auto' }, { power: 'petrol', turbo: true, gear: 'auto', awd: true }, { power: 'electric' }, { power: 'petrol', make: 'BMW', model: 'M3' }].map((x) => shape(card(x)).askField), ['power', 'turbo', 'gear', 'awd', null, null, 'gear']);
    eq('... not what he put away', shape(card({ power: 'petrol' }), ['turbo', 'gear']).askField, 'awd');
    ok('... every answer is a change of the card that is taken', ['power', 'turbo', 'gear', 'awd'].every((k, i, l) => { const s = shape(card(), l.slice(0, i)); return s.askField === k && s.askOptions.length >= 2 && s.askOptions.every((x) => Card.change(Card.cleanState(null, YEAR), { id: hex(7), rev: 0, set: x.set }, { year: YEAR, again: () => 1 }).status === 201); }));
    eq('the ten values, always', [Object.keys(shape(card()).values).join(), Object.keys(shape(card()).own).join()], [Card.MEMBERS.join(), Card.MEMBERS.join()]);
    ok('to Claude: known makes and Latin words only', Card.forClaude(card({ make: 'Škoda', model: 'Octavia' })) !== null && Card.forClaude(card({ make: 'Иван Петров', model: 'X5' })) === null && Card.forClaude(card({ make: 'BMW' })) === null && Card.forClaude(card({ make: 'BMW', model: 'моя машина', engine: 'B48' })).model === null && Card.forClaude(card()) === null);
});

part(3, () => {
    const E = Card.cleanState(null, YEAR), go = (s, b, id) => Card.change(s, Object.assign({ id: id || hex(1 + (++made)), rev: s.n }, b), { year: YEAR, again: (x) => ({ n: x.n }) });
    const a = go(E, { set: { gear: 'auto', kw: 150 } });
    eq('a change', [a.status, a.body.ok, a.body.rev, a.body.said, a.body.health, a.state.set], [201, true, 1, 'Записал: автомат, 204 л. с. Сроки пересчитал', { n: 1 }, { gear: 'auto', kw: 150 }]);
    const b = go(a.state, { set: { gear: null, year: 2020 } });
    eq('null: back to the automatic, the others stay', [b.state.set, b.body.said], [{ kw: 150, year: 2020 }, 'Записал: 2020. Вернул как было: коробка. Сроки пересчитал']);
    const id = hex(900), c = go(E, { set: { awd: true } }, id), d = go(c.state, { set: { awd: true } }, id);
    eq('the same id twice', [d.status, d.body.known, d.body.rev, d.state], [200, true, 1, null]);
    const late = Card.change(b.state, { id: hex(901), rev: 1, set: { gear: 'cvt' } }, { year: YEAR, again: (x) => x.n }), other = Card.change(b.state, { id: hex(902), rev: 1, set: { turbo: true } }, { year: YEAR, again: (x) => x.n });
    eq('changed since: refused; another member: taken', [late.status, late.body.error, late.body.health, late.state, other.status], [409, 'changed', 2, null, 201]);
    eq('bad values, each named', [{ year: 1900 }, { year: YEAR + 2 }, { kw: 5 }, { power: 'gas' }, { turbo: 'yes' }, { make: '<x>' }, { model: 'WBA00000000000017' }].map((set) => { const r = go(E, { set }); return [r.status, r.body.error, r.body.field, typeof r.body.text, r.state]; }), ['year', 'year', 'kw', 'power', 'turbo', 'make', 'model'].map((k) => [422, 'bad_value', k, 'string', null]));
    eq('no card', [{ id: 'x', rev: 0, set: { awd: true } }, { id: hex(1), set: { awd: true } }, { id: hex(1), rev: 0 }, { id: hex(1), rev: 0, set: {} }, { id: hex(1), rev: 0, set: [] }, { id: hex(1), rev: 0, set: { wings: 1 } }, { id: hex(1), rev: 0, skip: 'kw' }, { id: hex(1), rev: 0, set: JSON.parse('{"__proto__":1}') }, null, 5].map((x) => { const r = Card.change(E, x, { year: YEAR, again: () => 1 }); return r.status + r.body.error; }), new Array(10).fill('400bad_card'));
    const s = go(E, { skip: 'gear' });
    eq('«не знаю»', [s.status, s.state.skip, go(s.state, { set: { gear: 'auto' } }).state.skip], [201, ['gear'], []]);
    const back = Card.cleanState(JSON.parse(JSON.stringify(b.state)), YEAR), flat = (x) => Object.keys(x.set).sort().map((k) => [k, x.set[k], x.revs[k]]);
    eq('the file and back', [back.n, flat(back), back.revs.gear, back.seen], [2, flat(b.state), 2, b.state.seen]);
    eq('a broken file', Card.cleanState({ n: -1, set: { gear: 'x', kw: 100, foo: 1 }, revs: { kw: 4, gear: 'x' }, skip: ['kw', 'awd'], seen: [1, hex(5)] }, YEAR), { n: 4, set: { kw: 100 }, revs: { kw: 4 }, skip: ['awd'], seen: [hex(5)] });
});

part(4, () => {
    const iv = (id, c, u, x) => { const r = Intervals.of(Rows.row(id), vals(c), u || null, x || null); return r && [r.km, r.months]; };
    const turbo = { power: 'petrol', turbo: true }, plain = { power: 'petrol', turbo: false }, sport = { make: 'BMW', model: 'M340i', turbo: true, power: 'petrol' }, hard = { hard: true, short: false }, short = { hard: false, short: true }, both = { hard: true, short: true };
    eq('the oil: ordinary, turbo, direct injection, sporty', [plain, turbo, Object.assign({ make: 'Audi', model: 'A3 1.6 FSI' }, plain), sport].map((c) => iv('oil', c)), [[10000, 12], [7000, 12], [7000, 12], [5000, 12]]);
    eq('... one step more by the driving, once', [plain, turbo, sport].map((c) => [hard, short, both].map((u) => iv('oil', c, u)[0])), [[7000, 7000, 7000], [5000, 5000, 5000], [4000, 4000, 4000]]);
    eq('... not known: ours is not counted', [{}, { power: 'petrol' }, { make: 'BMW' }, { power: 'electric' }].map((c) => iv('oil', c)), [null, null, null, null]);
    eq('the gearbox', ['auto', 'dct', 'cvt', 'manual', 'none'].map((gear) => [iv('gearbox_oil', { gear }), iv('gearbox_oil', Object.assign({ gear }, sport)), iv('gearbox_oil', { gear }, hard), iv('gearbox_oil', { gear }, short)]),
        [['auto'], ['dct'], ['cvt']].map(() => [[60000, 72], [40000, 60], [40000, 60], [60000, 72]]).concat([[[80000, 72], [60000, 72], [60000, 72], [80000, 72]], [null, null, null, null]]));
    eq('the oils of the drive', ['transfer_oil', 'axle_oil', 'coupling_oil'].map((id) => [iv(id, { awd: true, power: 'diesel' }), iv(id, { awd: true, power: 'petrol', kw: 180 }), iv(id, { awd: true }, hard), iv(id, { awd: false }, hard), iv(id, {})]), [[[60000, 72], [40000, 60], [40000, 60], null, null], [[60000, 72], [40000, 60], [40000, 60], null, null], [[60000, 36], [40000, 36], [40000, 36], null, null]]);
    eq('the plugs: petrol and hybrid', [turbo, sport, plain, { power: 'diesel', turbo: true }, { power: 'hybrid', turbo: true }].map((c) => iv('spark_plugs', c)), [[50000, null], [40000, null], null, null, [50000, null]]);
    eq('the filters, the brake fluid', [iv('air_filter', sport), iv('cabin_filter', sport), iv('air_filter', turbo), iv('brake_fluid', sport), iv('brake_fluid', turbo, hard), iv('brake_fluid', turbo, short)], [[20000, 24], [15000, 12], null, [null, 12], [null, 12], null]);
    // never looser than what stood there before, whatever the car
    const loose = [];
    ['petrol', 'diesel', 'hybrid', 'electric', null].forEach((power) => [true, false, null].forEach((t) => ['auto', 'dct', 'cvt', 'manual', 'none', null].forEach((gear) => [true, false, null].forEach((awd) => [60, 250, null].forEach((kw) => [null, hard, short].forEach((u) => {
        const c = vals({ power, turbo: t, gear, awd, kw });
        Rows.ROWS.forEach((r) => { const x = Intervals.of(r, c, u, null), was = Rows.usual(r, c.values); if (x && (!x.parts.length || (was && ((was.km !== null && (x.km === null || x.km > was.km)) || (was.months !== null && (x.months === null || x.months > was.months)))))) loose.push([r.id, power, t, gear, awd, kw]); if (x && x.km !== null && (x.km % 1000 || x.km < 4000)) loose.push(['round', r.id]); });
    }))))));
    eq('never looser than the usual one, whole thousands, never under 4 000, always with its reasons', loose, []);
    ok('nothing by a rule for what is not the car itself', ['insurance', 'inspection', 'battery', 'wipers', 'tyres_summer', 'pads_front', 'belt', 'coolant'].every((id) => iv(id, Object.assign({ gear: 'auto', awd: true }, sport), hard) === null));
    eq('why', Intervals.of(Rows.row('oil'), vals(turbo), short, null).why, 'мотор с турбиной, половина поездок или больше короче 5 км');

    // the driving
    const trips = (n, f, from) => Array.from({ length: n }, (x, i) => Object.assign({ start: ms(from || '2026-08-01') + i * 2 * DAY, km: 12, max_kmh: 100, g_lat: 0.4, g_brake: -0.4, runs: 0 }, f ? f(i) : {}));
    const use = (l, day) => { const u = Intervals.use(l, day || TODAY); return u && [u.hard, u.short]; };
    eq('too little says nothing: 19 trips; 20 within 29 days; none', [use(trips(19)), use(trips(20, (i) => ({ start: ms('2026-10-01') + i * DAY }))), use([]), use(null)], [null, null, null, null]);
    eq('an ordinary driver', use(trips(40)), [false, false]);
    eq('half of the trips under 5 km', [use(trips(40, (i) => ({ km: i % 2 ? 4.9 : 20 }))), use(trips(41, (i) => ({ km: i % 2 ? 4.9 : 20 })))], [[false, true], [false, false]]);
    eq('a third of them driven hard: a run, the speed, the g', [{ runs: 1 }, { max_kmh: 160 }, { g_lat: 0.8 }, { g_brake: -0.8 }].map((x) => use(trips(42, (i) => (i % 3 ? {} : x)))[0]), [true, true, true, true]);
    eq('... less than that', use(trips(42, (i) => (i % 4 ? {} : { runs: 2 })))[0], false);
    eq('what is not known, or moved in the yard, is no trip', use(trips(40, (i) => ({ km: i % 2 ? null : 0.1 }))), null);
    const l = trips(60, (i) => ({ km: i < 40 ? 20 : 1 }), '2026-08-26');
    eq('this month does not count: the terms stand still for a month', ['2026-12-01', '2026-12-15', '2026-12-31'].map((d) => JSON.stringify(Intervals.use(l, d))).filter((x, i, a) => a.indexOf(x) === i).length, 1);
    eq('... older than a year neither', use(trips(40, null, '2025-01-01')), null);
});

part(5, () => {
    const C = Intervals.cleanSaid, r = (id, c, x) => { const y = Intervals.of(Rows.row(id), vals(c), null, C(x)); return y && [y.km, y.months, y.parts.slice(-1)[0]]; }, turbo = { power: 'petrol', turbo: true, gear: 'auto' };
    eq('out of the bounds: dropped, member by member', C({ oil: { km: 3999, months: 12 }, belt: { km: 90000, months: 5 }, coolant: { km: 'x', months: null }, wings: { km: 50000 }, insurance: { months: 12 }, air_filter: { none: true }, spark_plugs: { none: true, km: 40000 } }), { oil: { km: null, months: 12, none: false }, spark_plugs: { km: null, months: null, none: true }, belt: { km: 90000, months: null, none: false } });
    eq('no answer', [null, 5, [], 'x', {}].map((x) => JSON.stringify(C(x))), new Array(5).fill('{}'));
    eq('a term where there is none', r('belt', turbo, { belt: { km: 80000, months: 60 } }), [80000, 60, 'по данным Claude о моторе']);
    eq('only ever stricter', [r('oil', turbo, { oil: { km: 15000, months: 24 } }), r('oil', turbo, { oil: { km: 6000, months: null } }), r('gearbox_oil', turbo, { gearbox_oil: { km: 50000, months: 100 } })], [[7000, 12, 'мотор с турбиной'], [6000, 12, 'по данным Claude о моторе'], [50000, 72, 'по данным Claude о трансмиссии']]);
    eq('... nor looser than the usual one', r('belt', turbo, { belt: { km: 200000, months: 150 } }), null);
    const base = { card: card({ make: 'BMW', model: '330i xDrive', series: 'G20', engine: 'B48', gear: 'auto' }) }, here = (said, more) => { const T = table(Object.assign({}, base, { said: C(said) }, more || {})); return ['belt', 'transfer_oil', 'coupling_oil'].map((id) => !!row(T, id)); };
    eq('«this car has none» takes no row away that our own rules know it has', [here({}), here({ belt: { none: true }, transfer_oil: { none: true } })], [[false, true, false], [false, true, false]]);         // (a belt is shown once something speaks of it, as before)
    eq('... not against a paper or a mark', [here({ belt: { none: true } }, { papers: [work('2025-01-01', 40000, 'Замена ремня ГРМ с роликами', 'belt')] })[0], here({ transfer_oil: { none: true } }, { marks: marked(base, [{ do: 'interval', row: 'transfer_oil', km: 40000 }]) })[1]], [true, true]);
    eq('a term brings a row', here({ coupling_oil: { km: 40000, months: 36 } })[2], true);
    eq('Claude alone knows no card: nothing', row(table({ card: card(), said: C({ belt: { km: 50000 } }) }), 'belt') === null || row(table({ card: card(), said: C({ belt: { km: 50000 } }) }), 'belt').interval.by !== 'car', true);
});

/** next.by, km, date, state, also of the oil. */
const oilOf = (o) => { const r = row(table(o), 'oil'); return [r.next && r.next.by, r.next && r.next.km, r.next && r.next.date, r.state, r.also]; };
part(6, () => {
    const turbo = card({ power: 'petrol', turbo: true }), bmw = (list) => ({ odo_km: { v: 60000, t: ms('2026-12-23', 18) }, cbs: { v: list, t: ms('2026-12-23', 18) } }), word = (km, ym, status) => bmw([{ id: 1, code: 'oil', ym: ym || null, km, status: status || 'OK' }]);
    eq('«следующее через 15 000» on a paper against 7 000 counted: ours, the paper quoted', oilOf({ card: turbo, papers: [oil('2026-10-05', 56800, { next: { km: 71800, date: null } })] }), ['car', 63800, '2027-10-05', 'ok', 'Сервис написал: через 11 800 км']);
    eq('... the paper is the earlier one', oilOf({ card: turbo, papers: [oil('2026-10-05', 56800, { next: { km: 61800, date: null } })] }), ['paper', 61800, null, 'ok', 'По расчёту для вашей машины: через 3 800 км или до 05.10.2027']);
    eq('BMW is the earliest', oilOf({ card: turbo, papers: [oil('2026-10-05', 56800)], bmw: word(1500) }).slice(0, 4), ['bmw', 61500, null, 'ok']);
    eq('... and says that it is time', oilOf({ card: turbo, papers: [oil('2026-10-05', 56800)], bmw: word(500, null, 'OVERDUE') }).slice(0, 4), ['bmw', 60500, null, 'due']);
    const over = oilOf({ card: turbo, papers: [oil('2026-03-05', 52000)], bmw: word(9000, 202803) });
    eq('ours is over and BMW waits: «пора», BMW quoted', [over[0], over[3], over[4]], ['car', 'due', 'BMW считает: через 9 000 км или в марте 2028']);
    eq('... as before without a card', oilOf({ card: card(), power: 'petrol', papers: [oil('2026-03-05', 49000)], bmw: word(9000, 202803) }).slice(0, 4), oilOf({ card: null, power: 'petrol', papers: [oil('2026-03-05', 49000)], bmw: word(9000, 202803) }).slice(0, 4));
    eq('... a counter that was not reset is no word', oilOf({ card: turbo, papers: [oil('2026-12-20', 59800)], bmw: { odo_km: { v: 60000, t: ms('2026-12-23', 18) }, cbs: { v: [{ id: 1, code: 'oil', ym: 202612, km: 100, status: 'PENDING' }], t: ms('2026-12-23', 18) } } }), ['car', 66800, '2027-12-20', 'ok', 'BMW считает, что срок подошёл: похоже, счётчик в машине после замены не сбросили']);
    eq('nearly the same is not quoted', oilOf({ card: turbo, papers: [oil('2026-10-05', 56800, { next: { km: 64000, date: '2027-10-10' } })] })[4], null);
    const base = { card: turbo, papers: [oil('2026-10-05', 56800, { next: { km: 71800, date: null } })] };
    eq('his own interval before all', oilOf(Object.assign({ marks: marked(base, [{ do: 'interval', row: 'oil', km: 12000 }]) }, base)).slice(0, 4), ['owner', 68800, null, 'ok']);
    eq('... his own end too', oilOf(Object.assign({ marks: marked(base, [{ do: 'done', row: 'oil', date: '2026-10-05', km: 56800, next: { date: '2027-01-05' } }]) }, base)).slice(0, 4), ['owner', null, '2027-01-05', 'soon']);
    const back = marked(base, [{ do: 'interval', row: 'oil', km: 12000 }, { do: 'interval', row: 'oil', km: null, months: null }]), r = row(table(Object.assign({ marks: back }, base)), 'oil');
    eq('put away: ours again', [r.next.by, r.interval.by, r.interval.usual], ['car', 'car', { km: 7000, months: 12, by: 'car' }]);
    const his = row(table(Object.assign({ marks: marked(base, [{ do: 'interval', row: 'oil', km: 12000 }]) }, base)), 'oil').interval;
    eq('what stands once his own is put away', [his.by, his.km, his.usual, his.parts, his.text], ['owner', 12000, { km: 7000, months: 12, by: 'car' }, [], 'Ваш срок: 12 000 км']);
});

part(7, () => {
    const c = card({ make: 'BMW', model: '330i xDrive', series: 'G20', engine: 'B48', year: 2019, gear: 'auto' }), old = { card: c, papers: [oil('2026-09-01', 88000)], dots: drive(92400, 40) }, T = table(old), r = row(T, 'gearbox_oil');
    eq('over by the count from new: «скоро», soft, no lateness', [r.state, r.soft, r.fromNew, r.last, r.next.by, r.next.km, r.next.leftKm, r.next.leftDays, r.next.text, r.notes], ['soon', true, true, null, 'car', 60000, null, null, 'с завода срок был на 60 000 км', ['Записей о замене нет, считаю с завода']]);
    ok('... never in a reminder', T.due.filter((d) => d.row === 'gearbox_oil').every((d) => d.soft) && H.remind(T, NONE, { hour: 12, now: NOW }).text === null, H.remind(T, NONE, { hour: 12, now: NOW }).text);
    eq('three questions at most, the weightiest first', T.answer.asks.map((a) => a.id), ['0-1:gearbox_oil', '0-1:transfer_oil', '0-1:axle_oil']);
    eq('no coupling where the engine is lengthwise; one where it is across', [!!row(T, 'coupling_oil'), !!row(table({ card: card({ make: 'BMW', model: '220i xDrive', series: 'F44', power: 'petrol' }) }), 'coupling_oil')], [false, true]);
    const ask = T.answer.asks[0];
    ok('every option is a mark that can be sent (an app before 0.6.0 shows and sends them)', ask.options.length === 3 && ask.options.every((x) => typeof x.label === 'string' && x.mark && x.mark.do === 'hide' && /^\d{1,16}-\d{1,3}:[a-z_]{1,16}$/.test(x.mark.ask)) && ask.options[0].open === 'done' && ask.options[0].row === 'gearbox_oil', ask);
    const no = mark(old, NONE, ask.options[1].mark), T2 = table(Object.assign({}, old, { marks: no.marks })), r2 = row(T2, 'gearbox_oil');
    eq('«Не менял»: by his word it is time', [no.status, no.body.said, r2.state, r2.soft, r2.next.text, T2.answer.asks.some((a) => a.id === ask.id)], [201, 'Записал: не меняли', 'due', false, 'пробег вышел: лишних 32 400 км, срок вышел 31.12.2025', false]);
    ok('... and it is told', /Масло в коробке: пора по нашему расчёту для вашей машины/.test(H.remind(T2, no.marks, { hour: 12, now: NOW }).text || ''), H.remind(T2, no.marks, { hour: 12, now: NOW }).text);
    const away = mark(old, NONE, ask.options[2].mark), r3 = row(table(Object.assign({}, old, { marks: away.marks })), 'gearbox_oil');
    eq('«Не знаю»: no question, still soft', [away.status, r3.state, r3.soft, table(Object.assign({}, old, { marks: away.marks })).answer.asks.map((a) => a.id)], [201, 'soon', true, ['0-1:transfer_oil', '0-1:axle_oil', '0-1:spark_plugs']]);
    const done = marked(old, [{ do: 'done', row: 'gearbox_oil', date: '2024-05-01', km: 60500 }]), r4 = row(table(Object.assign({}, old, { marks: done })), 'gearbox_oil');
    eq('«Менял»: counted from there', [r4.state, r4.fromNew, r4.next.km, r4.soft], ['ok', false, 120500, false]);
    const after = marked(old, [ask.options[1].mark, { do: 'done', row: 'gearbox_oil', date: '2026-12-24', km: 92400 }]);
    eq('... also after «Не менял»', row(table(Object.assign({}, old, { marks: after })), 'gearbox_oil').state, 'ok');
    const near = { card: card({ make: 'BMW', model: '330i xDrive', series: 'G20', engine: 'B48', year: 2022, gear: 'auto' }), dots: drive(59500, 40) }, n = row(table(near), 'gearbox_oil');
    eq('not over yet: how much is left, no question', [n.state, n.next.leftKm, table(near).answer.asks.some((a) => a.id === '0-1:gearbox_oil')], ['soon', 500, false]);
    const bmw = { odo_km: { v: 92400, t: ms('2026-12-23', 18) }, cbs: { v: [{ id: 3, code: 'brake_fluid', ym: 202611, km: null, status: 'OVERDUE' }], t: ms('2026-12-23', 18) } }, hot = Object.assign({}, old, { bmw, use: { hard: true, short: false } });
    eq('BMW says that it is time: hard', [row(table(hot), 'brake_fluid').state, row(table(hot), 'brake_fluid').next.by, row(table(hot), 'brake_fluid').soft], ['due', 'bmw', false]);
    eq('no year and no odometer: no term', row(table({ card: card({ gear: 'auto' }), dots: [] }), 'gearbox_oil').next, null);
    eq('... the year alone', row(table({ card: card({ gear: 'auto', year: 2024 }), dots: [] }), 'gearbox_oil').next.date, '2030-12-31');
    const own = { card: card(), power: 'petrol', dots: drive(60000, 40) }, mine = row(table(Object.assign({ marks: marked(own, [{ do: 'interval', row: 'gearbox_oil', km: 40000 }]) }, own)), 'gearbox_oil');
    eq('his own interval without a record: the same', [mine.state, mine.soft, mine.fromNew, mine.next.by], ['soon', true, true, 'owner']);
});

part(8, () => {
    const T = table({ card: card({ gear: 'auto' }, BASIC), rev: 4, use: { hard: true, short: false }, papers: [oil('2026-10-05', 56800)] }), r = row(T, 'oil');
    eq('the interval', [r.interval.km, r.interval.months, r.interval.by, r.interval.text, r.interval.parts, r.interval.why], [4000, 12, 'car', 'Каждые 4 000 км или год: посчитали для вашей машины', ['спортивный мотор с турбиной', 'ездите активно'], 'Спортивный мотор с турбиной, ездите активно']);
    eq('... of months alone', row(T, 'brake_fluid').interval.text, 'Раз в год: посчитали для вашей машины');
    eq('the term', [r.next.by, r.next.byText, r.fromNew], ['car', 'по расчёту для вашей машины', false]);
    ok('the members are there in every row', T.answer.rows.every((x) => typeof x.fromNew === 'boolean' && Array.isArray(x.interval.parts) && (x.interval.usual === null || ['car', 'usual'].indexOf(x.interval.usual.by) >= 0)));
    eq('the card', [T.answer.card.title, T.answer.card.rev, T.answer.card.own.gear, T.answer.card.own.model], ['BMW M240i xDrive', 4, 'auto', null]);
    eq('the table of the papers alone has none', H.count({ today: TODAY, car: { id: null, power: null, awd: null }, papers: [], marks: NONE, bmw: null, dots: [], currency: 'EUR' }).answer.card, null);
    const drivetrain = (o) => ['transfer_oil', 'axle_oil', 'coupling_oil'].map((id) => !!row(table(o), id));
    eq('the oils of the drive: there with all wheels driven, else away', [{ awd: true, power: 'petrol' }, { awd: false, power: 'petrol' }, { power: 'petrol' }, { awd: true, power: 'electric' }, { awd: true, power: 'hybrid' }, { awd: true }].map((c) => drivetrain({ card: card(c) })), [[true, true, true], [false, false, false], [false, false, false], [false, false, false], [false, false, false], [false, false, false]]);
    const one = [work('2026-01-01', 50000, 'Замена масла в муфте', 'drive_oil')];
    eq('... a paper or his mark brings them', [drivetrain({ card: card({ awd: false, power: 'petrol' }), papers: one }), drivetrain({ card: card({ awd: false }), marks: marked({ card: card({ awd: false }) }, [{ do: 'interval', rows: ['transfer_oil', 'axle_oil'], km: 40000 }]) })], [[false, false, true], [true, true, false]]);
    // without a card: to the letter as 0.44.0, but for the new members
    const strip = (a) => JSON.stringify(Object.assign({}, a, { card: 0 }));
    const p = [oil('2026-08-14', 55200, { next: { km: 70200, date: null } }), work('2025-06-10', 36000, 'Замена тормозной жидкости', 'brake_fluid')];
    ['petrol', 'diesel', 'electric', null].forEach((power) => eq('nothing known of the car (' + power + '): the table is the same as without a card', strip(table({ card: card(), power, papers: p, use: { hard: true, short: true } }).answer), strip(table({ card: null, power, papers: p }).answer)));
    ok('... and not one row is counted for the car', table({ card: card(), power: 'petrol', papers: p }).answer.rows.every((x) => x.interval.by !== 'car' && !x.fromNew));
    // any card, however odd, gives a table
    let broke = 0;
    [{ year: 1950 }, { year: YEAR + 1 }, { kw: 1500 }, { gear: 'none' }, { power: 'electric', gear: 'manual', turbo: true, awd: true }, { make: '4x4' }, { model: 'M' }].forEach((c) => { try { if (!table({ card: card(c), papers: p }).answer.rows.length) broke++; } catch (e) { broke++; } });
    eq('odd cards', broke, 0);
});

part(9, () => {
    /** Days one after another: each has its card, its odometer and the marks as they are; what is sent. */
    function series(days, marks) {
        let m = marks || NONE;
        const out = [];
        days.forEach((d) => {
            const now = ms(d.date, d.hour || 12), o = Object.assign({ today: d.date, dots: drive(d.km, 40, 400, d.date) }, d), T = table(Object.assign(o, { marks: m })), r = H.remind(T, m, { hour: d.hour || 12, now });
            if (r.text) out.push(d.date + ' ' + r.text.split('\n').map((l) => l.split(':')[0] + ':' + (/пора/.test(l) ? 'due' : 'soon')).join(' '));
            m = r.marks || m;
        });
        return { out, marks: m };
    }
    const none = card(), plain = card({ power: 'petrol', turbo: false }), turbo = card({ power: 'petrol', turbo: true }), sport = card({ make: 'BMW', model: 'M340i', turbo: true, power: 'petrol' }), p = [oil('2026-10-05', 56800)], way = (date, km) => [[ms('2025-12-01'), 42000], [ms('2026-10-05'), 56800], [ms(date, 8), km]], day = (date, km, c) => ({ date, km, card: c, papers: p, power: 'petrol', dots: way(date, km) });
    eq('«скоро» and «пора», once each', series([day('2026-11-01', 60000, turbo), day('2026-11-10', 62900, turbo), day('2026-11-11', 62950, turbo), day('2026-11-20', 63900, turbo), day('2026-11-21', 64000, turbo), day('2026-12-21', 66000, turbo)]).out, ['2026-11-10 Масло:soon', '2026-11-20 Масло:due']);
    eq('the words', H.remind(table(Object.assign({}, day('2026-11-20', 63900, turbo), { today: '2026-11-20' })), NONE, { hour: 12, now: ms('2026-11-20', 12) }).text, 'Масло: пора по нашему расчёту для вашей машины, пробег вышел: лишних 100 км');
    eq('told by the usual term, then the car becomes known: «пора» once, not «скоро» again', series([day('2026-12-01', 66000, none), day('2026-12-02', 66100, turbo), day('2026-12-03', 66200, turbo)]).out, ['2026-12-01 Масло:soon', '2026-12-02 Масло:due']);
    eq('told «пора», the term moves on (BMW says: no turbo): told once more when the new one is there', series([day('2026-11-20', 63900, turbo), day('2026-11-22', 63950, plain), day('2026-12-01', 65900, plain), day('2026-12-10', 66900, plain), day('2026-12-12', 67000, plain)]).out, ['2026-11-20 Масло:due', '2026-12-10 Масло:due']);
    eq('... a stricter one after «пора»: nothing new', series([day('2026-11-20', 63900, turbo), day('2026-11-22', 63950, sport), day('2026-12-01', 65900, sport)]).out, ['2026-11-20 Масло:due']);
    eq('... to and fro: not one more', series([day('2026-11-20', 63900, turbo), day('2026-11-22', 63950, sport), day('2026-11-24', 64000, turbo), day('2026-11-26', 64050, sport), day('2026-11-28', 64100, turbo)]).out, ['2026-11-20 Масло:due']);
    // the first day after the update: 30 papers, and all that is really due in one message
    const many = [oil('2025-10-01', 45000), work('2024-08-01', 36000, 'Замена фильтра салона', 'cabin_filter'), work('2023-05-01', 20000, 'Замена воздушного фильтра', 'air_filter'), work('2024-02-01', 30000, 'Замена тормозной жидкости', 'brake_fluid'), work('2020-02-01', 3000, 'Замена масла в АКПП', 'gearbox_oil')]
        .concat(Array.from({ length: 25 }, (x, i) => rec(null, { date: '2025-' + String(1 + i % 12).padStart(2, '0') + '-10', odo: 40000 + i * 100, items: [line('Диагностика')], services: ['diagnostics'] })));
    const full = card({ gear: 'auto' }, BASIC), first = ['2026-12-20', '2026-12-21', '2026-12-22', '2026-12-23'].map((date, i) => ({ date, km: 60000 + i * 40, card: full, papers: many }));
    const s = series(first);
    eq('the first day after the update: one message, then silence', [s.out.length, s.out[0].slice(0, 10), /Масло:due/.test(s.out[0])], [1, '2026-12-20', true]);
    // one brings the news of BMW an hour after the message of the day
    const hour = series([Object.assign({}, first[0], { card: none, power: 'petrol', hour: 10 }), Object.assign({}, first[0], { hour: 12 }), Object.assign({}, first[0], { hour: 20 }), Object.assign({}, first[1], { hour: 12 }), Object.assign({}, first[2], { hour: 12 })]);
    eq('... BMW answers after the message of the day: the rest goes the next day, once', hour.out.map((x) => x.slice(0, 10)), ['2026-12-20', '2026-12-21']);
    eq('... by the count from new alone: no message at all', series([{ date: '2026-12-20', km: 90000, card: full, papers: [] }]).out, []);
    const kept = H.cleanMarks(JSON.parse(JSON.stringify(s.marks)));
    eq('told is kept through the file, with the interval it was told by', JSON.stringify(kept.told), JSON.stringify(s.marks.told));
    ok('... it has one', s.marks.told.some((t) => t.every === '5000/12'), s.marks.told);
    const was = H.cleanMarks(Object.assign({}, JSON.parse(JSON.stringify(s.marks)), { told: s.marks.told.map((t) => { const x = Object.assign({}, t); delete x.every; return x; }) }));
    eq('0.44.0 wrote it in between (without the interval): nothing twice', series([Object.assign({}, first[2]), Object.assign({}, first[3])], was).out, []);
});

/** papers/marks.json as 0.44.0 reads and writes it: a mark of over four rows is dropped, unknown members too. */
const older = (marks) => { const x = JSON.parse(JSON.stringify(marks)); x.list = x.list.filter((m) => m.rows === null || m.rows.length <= 4); return H.cleanMarks(x); };
part(10, () => {
    const o = { card: card({ gear: 'auto' }, BASIC), papers: [oil('2026-10-05', 56800)] }, eight = ['oil', 'air_filter', 'cabin_filter', 'gearbox_oil', 'transfer_oil', 'axle_oil', 'coupling_oil', 'spark_plugs'], id = hex(77);
    const r = mark(o, NONE, { do: 'interval', rows: eight, km: 40000 }, id), kms = (m) => eight.map((x) => { const y = row(table(Object.assign({}, o, { marks: m })), x); return y ? (y.interval.by === 'owner' ? y.interval.km : 0) : null; });
    eq('eight rows at once', [r.status, r.body.mark, kms(r.marks)], [201, id, new Array(8).fill(40000)]);
    ok('... no mark of over four rows lies there', r.marks.list.every((m) => m.rows.length <= 4) && r.marks.list.length === 2);
    eq('... 0.44.0 and back: all eight are still there', kms(older(r.marks)), new Array(8).fill(40000));
    eq('... the same id again', [mark(o, r.marks, { do: 'interval', rows: eight, km: 40000 }, id).body.known, mark(o, r.marks, { do: 'interval', rows: eight, km: 40000 }, id).marks], [true, null]);
    const u = mark(o, r.marks, { do: 'undo', of: id });
    eq('... undone at once', [u.status, u.marks.list.length, mark(o, u.marks, { do: 'undo', of: id }).body.known], [201, 0, true]);
    // «one number for these»: the years that he left alone and that differ stay each row's own
    const four = ['oil', 'air_filter', 'spark_plugs', 'gearbox_oil', 'transfer_oil', 'axle_oil'], ivs = (m) => four.map((x) => { const y = row(table(Object.assign({}, o, { marks: m })), x).interval; return [y.by, y.km, y.months]; });
    const was = ivs(NONE), kd = mark(o, NONE, { do: 'interval', rows: four, km: 15000, keep: 'months' }, hex(78)), kn = kd.marks.list.map((m) => m.n);
    ok('(the rows of this check differ in their years)', new Set(was.map((x) => x[2])).size > 1);
    eq('one number of kilometres for some rows: each keeps its own years', [kd.status, ivs(kd.marks)], [201, was.map((x) => ['owner', 15000, x[2]])]);
    eq('... and is told so', kd.body.said, 'Записал: масло, воздушный фильтр, свечи, масло в коробке, раздатке, редукторе каждые 15 000 км, по времени как было');
    eq('... one request: one n, one id takes all of it back', [new Set(kn).size, kn.length > 1, ivs(mark(o, kd.marks, { do: 'undo', of: hex(78) }).marks)], [1, true, was]);
    eq('... 0.44.0 and back: all there', ivs(older(kd.marks)), was.map((x) => ['owner', 15000, x[2]]));
    const km = mark(o, NONE, { do: 'interval', rows: four, km: null, months: 24, keep: 'km' }, hex(79));
    eq('... the other way round', ivs(km.marks), was.map((x) => ['owner', x[1], 24]));
    eq('... it says nothing beside a number of its own, nor alone', [{ km: 15000, months: 12, keep: 'months' }, { km: null, months: null, keep: 'km' }, { km: 15000, keep: 'rows' }].map((x) => mark(o, NONE, Object.assign({ do: 'interval', rows: four }, x)).body.error), ['bad_mark', 'bad_mark', 'bad_mark']);
    eq('nine, one twice, an unknown one', [eight.concat(['belt']), ['oil', 'oil'], ['oil', 'wings'], []].map((rows) => mark(o, NONE, { do: 'interval', rows, km: 40000 }).body.error), new Array(4).fill('no_row'));
    eq('five rows of another kind of mark: as before', mark(o, NONE, { do: 'mute', rows: eight.slice(0, 5) }).body.error, 'no_row');
    let m = NONE;
    for (let i = 0; i < 9; i++) m = mark(o, m, { do: 'interval', rows: eight, km: 30000 + i * 1000 }).marks;
    eq('set again and again: a few former ones are kept, in pairs', [m.list.length, kms(m)[7]], [10, 38000]);

    // by voice
    const ctx = (marks) => ({ now: NOW, T: table(Object.assign({}, o, { marks })), papers: [], again: again(o) }), say = (marks, list, x) => H.intervals(marks, { id: x || hex(88), list }, ctx(marks));
    const v = say(NONE, [{ rows: ['oil', 'air_filter', 'cabin_filter'], km: 4000, months: null }, { rows: ['gearbox_oil', 'transfer_oil', 'axle_oil'], km: 40000 }]);
    eq('two intervals in one breath', [v.ok, v.known, v.said, v.marks.length, kms(v.next)], [true, false, 'Записал: масло, воздушный фильтр, фильтр салона каждые 4 000 км; масло в коробке, раздатке, редукторе каждые 40 000 км', 2, [4000, 4000, 4000, 40000, 40000, 40000, null, 0]]);
    const w = say(v.next, [{ rows: ['oil'], km: 9000 }]);
    eq('the same id again: nothing', [w.ok, w.known, w.next, w.said], [true, true, null, null]);
    ok('... each part can be undone', v.marks.every((x) => mark(o, v.next, { do: 'undo', of: x }).status === 201));
    const b = say(v.next, [{ rows: null, km: null, months: null }], hex(89));
    eq('«верни как было»: all that is his', [b.said, kms(b.next).every((x) => !x)], ['Вернул как было: масло, воздушный фильтр, масло в коробке, раздатке, редукторе, фильтр салона', true]);
    eq('... with none of his own', [say(NONE, [{ rows: null }]).ok, say(NONE, [{ rows: null }]).next], [true, null]);
    eq('refused whole', [[{ rows: ['oil'], km: 100 }], [{ rows: ['oil'], km: 5000 }, { rows: ['wings'], km: 5000 }], [{ rows: ['oil'], km: 5000 }, { rows: ['oil'], km: 6000 }], [{ rows: ['insurance'], months: 12 }], [], null].map((l) => { const x = say(NONE, l); return [x.ok, x.error, x.next]; }), [[false, 'bad_value', undefined], [false, 'no_row', undefined], [false, 'twice', undefined], [false, 'bad_value', undefined], [false, 'bad_mark', undefined], [false, 'bad_mark', undefined]]);
    eq('months', say(NONE, [{ rows: ['brake_fluid'], months: 24 }]).said, 'Записал: тормозная жидкость раз в 2 года');
});

/* ---------------- what the review of 0.45.0 found ---------------- */

part(12, () => {
    const ODO = { v: 9000, t: ms('2026-12-23') }, cry = (code) => ({ odo_km: ODO, cbs: { v: [{ id: 1, code, ym: null, km: null, status: 'OVERDUE' }], t: ms('2026-12-23') } });
    const young = { card: card({ gear: 'auto', year: 2026 }, BASIC), dots: drive(9000, 10, 200) }, T = (code, more) => table(Object.assign({}, young, { bmw: cry(code) }, more)), is = (t, id) => { const r = row(t, id); return [r.state, r.soft, r.notes[0] || null, r.also]; };
    ['oil', 'brake_fluid'].forEach((id) => {
        eq('BMW says OVERDUE and no term, no record, the car is known: «пора» (' + id + ')', is(T(id), id), ['due', false, 'Машина сама просит это сделать', null]);
        eq('... and it is told', T(id).due.filter((d) => d.row === id).map((d) => [d.level, d.soft, d.by]), [['due', false, 'bmw']]);
        eq('... also beside an interval of his own', is(T(id, { marks: marked(young, [{ do: 'interval', row: id, km: 15000, months: 24 }]) }), id).slice(0, 3), ['due', false, 'Машина сама просит это сделать']);
    });
    const done = (date, odo, more) => T('oil', Object.assign({ papers: [oil(date, odo)] }, more));
    eq('... just after the work: the counter was not reset, and it is said so', [is(done('2026-12-01', 8800), 'oil')[0], /не сбросили/.test(is(done('2026-12-01', 8800), 'oil')[3])], ['ok', true]);
    eq('... half an interval after it: the car means it', is(done('2026-06-15', 7080), 'oil').slice(0, 3), ['due', false, 'Машина сама просит это сделать']);
    eq('... the same of a car that nobody knows', [is(done('2026-05-01', 2500, { card: null, power: 'petrol' }), 'oil')[0], is(done('2026-12-01', 8800, { card: null, power: 'petrol' }), 'oil')[0]], ['due', 'ok']);
    eq('... his own term stands, and it is quoted', is(done('2026-06-15', 7080, { marks: marked(young, [{ do: 'interval', row: 'oil', km: 8000, months: 12 }]) }), 'oil'), ['ok', false, null, 'Машина сама просит это сделать']);

    // «electric» against proof
    const power = (own, b, burns) => card(own, b, [], burns).values.power, papers = [oil('2025-01-20', 40000), work('2025-01-20', 40000, 'Замена свечей зажигания', 'spark_plugs')];
    const REX = { brand: 'BMWi', modelName: 'i3 (+ REX)', seriesDevt: 'I01', engine: 'W20', driveTrain: 'BEV' }, ODD = Object.assign({}, BASIC, { driveTrain: 'BEV' }), I3 = Object.assign({}, REX, { modelName: 'i3', engine: 'XX0' });
    eq('a range extender, an engine beside «BEV», a plain i3', [power(null, REX), power(null, Object.assign({}, REX, { driveTrain: undefined })), power(null, ODD), power(null, I3)], ['hybrid', 'hybrid', 'hybrid', 'electric']);
    eq('... an i3 that was filled up is none', [power(null, I3, true), power({ make: 'BMW', model: 'i3' }, null, true), card(null, I3, [], true).values.gear, card(null, I3).values.gear], ['hybrid', 'hybrid', null, 'none']);
    eq('... what he chose himself stands', power({ power: 'electric' }, I3, true), 'electric');
    eq('«e-tron» and «eDrive» alone are no sure words', [['Audi', 'A3 Sportback e-tron'], ['BMW', '225xe iPerformance eDrive'], ['BMW', 'X5 xDrive40e eDrive'], ['Audi', 'Q7 e-tron 3.0 TDI quattro']].map((x) => power({ make: x[0], model: x[1] })), [null, null, null, 'diesel']);
    eq('... these are', [['Audi', 'e-tron 55 quattro'], ['Audi', 'Q4 e-tron'], ['Audi', 'Q8 Sportback e-tron'], ['Audi', 'e-tron GT'], ['BMW', 'i4 eDrive40'], ['BMW', 'iX3']].map((x) => power({ make: x[0], model: x[1] })), new Array(6).fill('electric'));
    eq('a work that a paper has is put away by no card', ['oil', 'spark_plugs'].map((id) => !!row(table({ card: card({ power: 'electric' }), papers }), id)), [true, true]);
    eq('... without a paper it is', row(table({ card: card({ power: 'electric' }), papers: [] }), 'oil'), null);

    // his kilometres, and the years
    const far = { card: card({ gear: 'auto' }, BASIC), papers: [oil('2025-04-20', 57000)], dots: drive(60000, 5) }, his = table(Object.assign({}, far, { marks: marked(far, [FOUR[0]]) }));
    eq('his own interval in kilometres alone, 20 months after the work: «скоро», and why', [is(his, 'oil'), row(his, 'oil').next.text], [['soon', true, 'Ваш срок только по пробегу, а по времени уже пора: раз в год', 'По вашему сроку: через 1 000 км'], 'срок вышел 20.04.2026']);
    eq('... no reminder comes of it, and his interval is his', [his.due.filter((d) => !d.soft && d.row === 'oil').length, row(his, 'oil').interval.by, row(his, 'oil').interval.months], [0, 'owner', null]);
    eq('... with months of his own these count', row(table(Object.assign({}, far, { marks: marked(far, [{ do: 'interval', row: 'oil', km: 4000, months: 36 }]) })), 'oil').state, 'ok');
    const slow = { card: card({ gear: 'auto', year: 2015 }, BASIC), dots: drive(20000, 5) };
    eq('... the same counted from new', is(table(Object.assign({}, slow, { marks: marked(slow, [FOUR[1]]) })), 'gearbox_oil').slice(0, 3), ['soon', true, 'Ваш срок только по пробегу, а по времени уже пора: раз в 5 лет. Записей о замене нет, считаю с завода']);

    // what makes it «скоро» is said first
    const tip = rec(null, { date: '2026-10-26', odo: 57000, items: [line('Рекомендуется замена свечей зажигания')], services: [] }), adv = table({ card: card({ gear: 'auto' }, BASIC), papers: [tip], dots: drive(24929, 40, 300) }), p = row(adv, 'spark_plugs');
    eq('a workshop\'s advice: it comes first, and no «через 15 071 км» beside «скоро»', [p.state, p.next, p.notes, p.also], ['soon', null, ['Сервис советовал заменить: 26.10.2026', 'Записей о замене нет, считаю с завода'], 'По расчёту для вашей машины: через 15 071 км']);

    // «Меняли?» of an older app
    const used = { card: card({ make: 'BMW', model: '330i xDrive', series: 'G20', engine: 'B48', year: 2019, gear: 'auto' }), papers: [oil('2026-09-01', 88000)], dots: drive(92400, 40) }, q = table(used).answer.asks[0], yes = mark(used, NONE, q.options[0].mark);
    eq('«Менял» without a date: nothing is kept, he is told where the date goes, the question stays', [q.kind, yes.status, yes.marks, /отметьте «сделано»/.test(yes.body.said), yes.body.health.asks[0].id === q.id], ['never', 201, null, true, true]);
    eq('... «Не знаю» puts it away', mark(used, NONE, q.options[2].mark).body.health.asks.some((a) => a.id === q.id), false);

    // one interval, said back
    const o = { card: card({ gear: 'auto' }, BASIC), papers: [oil('2026-10-05', 59200)], dots: drive(60000, 10) }, one = mark(o, NONE, { do: 'interval', row: 'oil', km: 4000, months: 12 });
    eq('one interval: the number, and not «Обновил: масло»', one.body.said, 'Записал: масло каждые 4 000 км или год. Дальше: через 3 200 км или до 05.10.2027');
    eq('... put back, undone', [mark(o, one.marks, { do: 'interval', row: 'oil', km: null, months: null }).body.said, mark(o, one.marks, { do: 'undo', of: one.body.mark }).body.said], ['Вернул как было: масло каждые 5 000 км или год. Дальше: через 4 200 км или до 05.10.2027', 'Отменил. Теперь масло каждые 5 000 км или год. Дальше: через 4 200 км или до 05.10.2027']);

    // Claude's «none»
    const no = Intervals.cleanSaid({ spark_plugs: { none: true }, transfer_oil: { none: true }, axle_oil: { none: true }, coupling_oil: { none: true }, belt: { none: true } }), ids = ['spark_plugs', 'transfer_oil', 'axle_oil', 'coupling_oil'];
    const f40 = card({ make: 'BMW', model: 'X1 xDrive20i', series: 'U11', engine: 'B48', gear: 'dct' }), there = (c) => ids.map((id) => !!row(table({ card: c, said: no }), id));
    eq('Claude\'s «none»: never the plugs of petrol nor the transfer case and the axle of a driven car; the coupling it may', [there(f40), there(card({ make: 'BMW', model: 'X3 xDrive20d', gear: 'auto' }))], [[true, true, true, false], [false, true, true, false]]);

    // a VIN in pieces
    ['VIN WBA 7F31 0X05 123456', 'X3 WBA7F31 0X05123456', 'WBA-7F31.0X05/123456', 'WBA7F310X05123456 M'].forEach((model) => { const r = Card.change(Card.cleanState(null, YEAR), { id: hex(7), rev: 0, set: { model } }, { year: YEAR, again: () => null }); eq('a VIN in pieces is refused: ' + model.length, [r.status, r.body.error, r.state, /VIN/.test(r.body.text)], [422, 'bad_value', null, true]); });
    eq('... names that are none', ['X3 xDrive30i M Sport', 'Golf GTI Clubsport 45', 'Land Cruiser 300 3.3 TD', 'Mercedes-AMG E 63 S 4MATIC+ 2021'].map((model) => Card.clean({ model }, YEAR).model !== null), new Array(4).fill(true));
    eq('the power is said in horses', [Card.shape(card({ kw: 225 }), 0, []).facts, Card.change(Card.cleanState(null, YEAR), { id: hex(8), rev: 0, set: { kw: 9 } }, { year: YEAR, again: () => null }).body.text], [['306 л. с.'], 'Мощность от 14 до 2039 л. с.']);
    eq('whose card: papers are named beside his words', Card.shape(card({ turbo: true }, null, [work('2026-01-01', 50000, 'Замена масла в раздаточной коробке', 'transfer_oil')]), 0, []).byText, 'по вашим словам, документам и поездкам');
});

part(11, () => {
    const names = [['Замена воздушного фильтра', 'air_filter'], ['Замена фильтра салона', 'cabin_filter'], ['Замена тормозной жидкости', 'brake_fluid'], ['Замена масла в АКПП', 'gearbox_oil']];
    const papers = Array.from({ length: 300 }, (x, i) => (i % 2 ? oil('20' + (16 + Math.floor(i / 30)) + '-' + String(1 + i % 12).padStart(2, '0') + '-1' + (i % 9), 5000 + i * 600) : work('20' + (16 + Math.floor(i / 30)) + '-' + String(1 + i % 12).padStart(2, '0') + '-0' + (1 + i % 9), 5000 + i * 600, names[i % 8 >> 1][0], names[i % 8 >> 1][1])));
    const o = { card: card({ gear: 'auto' }, BASIC, papers), papers, dots: drive(190000, 40, 2000), use: { hard: true, short: true } };
    table(o);
    const t0 = process.hrtime.bigint();
    for (let i = 0; i < 5; i++) table(o);
    const mean = Number(process.hrtime.bigint() - t0) / 5e6;
    ok('300 papers: a table in under 150 ms', mean < 150, Math.round(mean) + ' ms');
    if (verbose) console.log('info 300 papers: ' + mean.toFixed(1) + ' ms');
});

all.filter((x) => !only.length || only.indexOf(x[0]) >= 0).forEach((x) => { try { x[1](); } catch (e) { ok('part ' + x[0] + ' ran to its end', false, String((e && e.stack) || e).slice(0, 600)); } });
console.log((count - failed) + ' of ' + count + ' checks passed');
process.exit(failed ? 1 : 0);
