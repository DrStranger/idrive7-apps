'use strict';
/**
 * car_card.js - what car it is («карточка машины», server/HEALTH.md): ten values, each from the first source that has it, and what is to be asked
 * of the owner. Pure: no file, no clock (the year comes in), no log. The intervals that follow from it: intervals.js.
 *
 *   const Card = require('./car_card');
 *   Card.clean(raw, year)            { make, model, series, engine, year, power, turbo, gear, awd, kw }, each checked, a wrong one null
 *   Card.ofBasic(json, year)         BMW's answer to «basicData» -> the same, or null when nothing of it is of use (a motorcycle, another shape).
 *                                    Read by the helper; nothing else of that answer is looked at
 *   Card.proved(papers)              what the papers prove: { gear?, awd? }; papers: [{ paper }]
 *   Card.hasVin(s)                   is there a VIN in it, also one with spaces or beside other words
 *   Card.make({ own, bmw, proved, burns })  { values, own, from: { <member>: 'owner' | 'bmw' | 'papers' }, sporty, direct, coupling }: own: his words (they win), bmw: BMW's card;
 *                                    burns: something proves an engine that burns fuel, so «electric» from BMW or out of a name is not believed
 *   Card.known(card)                 is there anything to count by
 *   Card.shape(card, rev, skip)      `card` of GET /api/app/v1/health
 *   Card.cleanState(raw, year)       one car of papers/cards.json -> { n, set, revs, skip, seen }
 *   Card.change(state, body, { year, again })     POST /api/app/v1/car/card -> { status, body, state (new, or null: nothing to write) };
 *                                    again(state): the answer of the table with it
 *   Card.forClaude(card)             the values that may be asked about, or null: too little is known, or a word of his is none of a car's
 *
 * A word that is not sure says nothing: «M Sport» is no sporty engine, «Steptronic» is no kind of gearbox.
 */

const Shape = require('./shape');
const { CAR_RE } = require('./format');

const MEMBERS = Object.freeze(['make', 'model', 'series', 'engine', 'year', 'power', 'turbo', 'gear', 'awd', 'kw']);
const WORDS = Object.freeze({ make: 24, model: 40, series: 16, engine: 24 });
const POWER = Object.freeze({ petrol: 'бензин', diesel: 'дизель', hybrid: 'гибрид', electric: 'электро' });
const GEAR = Object.freeze({ auto: 'автомат', dct: 'робот', cvt: 'вариатор', manual: 'механика', none: null });
const NAME = Object.freeze({ make: 'марка', model: 'модель', series: 'кузов', engine: 'мотор', year: 'год', power: 'топливо', turbo: 'турбина', gear: 'коробка', awd: 'полный привод', kw: 'мощность' });
const SPORTY_KW = 220;
const IDS = 500;

const isObj = (v) => !!v && typeof v === 'object' && !Array.isArray(v);
const own = (o, k) => (isObj(o) && Object.prototype.hasOwnProperty.call(o, k) ? o[k] : undefined);
const whole = (v, lo, hi) => Number.isInteger(v) && v >= lo && v <= hi;
const re = (s) => new RegExp(s, 'iu'), L = '(?<![\\p{L}\\d])', R = '(?![\\p{L}\\d])';

/* ---------------- one value ---------------- */

const TEXT_RE = /^[\p{L}\d][\p{L}\d .,+\/()&'-]*$/u, VIN_RE = /(?<![A-Z0-9])[A-HJ-NPR-Z0-9]{17}(?![A-Z0-9])/i, VIN_PART = /[A-HJ-NPR-Z0-9]{13}\d{4}/i;
/** Seventeen signs of a VIN's alphabet: as one word, or, with four figures at their end, whatever stands between and beside them («X3 xDrive30i M Sport» has 17 signs too and is none). */
const hasVin = (s) => VIN_RE.test(s) || VIN_PART.test(s.replace(/[^\p{L}\d]/gu, ''));
/** A short plain string, or null. A VIN is none: it is nowhere needed and must not be kept. */
function word(v, max) {
    const s = typeof v === 'string' ? v.normalize('NFC').replace(/\s+/gu, ' ').trim() : '';
    return s && s.length <= max && TEXT_RE.test(s) && !hasVin(s) ? s : null;
}
function value(k, v, year) {
    if (WORDS[k]) { const s = word(v, WORDS[k]); return k === 'make' && s !== null && /^(бмв|bmw)$/i.test(s) ? 'BMW' : s; }
    if (k === 'year') return whole(v, 1950, year + 1) ? v : null;
    if (k === 'kw') return whole(v, 10, 1500) ? v : null;
    if (k === 'power') return typeof v === 'string' && Object.prototype.hasOwnProperty.call(POWER, v) ? v : null;
    if (k === 'gear') return typeof v === 'string' && Object.prototype.hasOwnProperty.call(GEAR, v) ? v : null;
    return typeof v === 'boolean' ? v : null;
}
/** People say a power in horses; it is kept in kW. */
const hp = (kw) => Math.round(kw * 1.35962);
const WRONG = {
    make: 'Марка: до ' + WORDS.make + ' букв и цифр', model: 'Модель: до ' + WORDS.model + ' букв и цифр', series: 'Кузов: до ' + WORDS.series + ' букв и цифр', engine: 'Мотор: до ' + WORDS.engine + ' букв и цифр',
    power: 'Бензин, дизель, гибрид или электро', turbo: 'Да или нет', gear: 'Автомат, робот, вариатор или механика', awd: 'Да или нет', kw: 'Мощность от ' + hp(10) + ' до ' + hp(1500) + ' л. с.'
};

const EMPTY = Object.freeze(MEMBERS.reduce((a, k) => Object.assign(a, { [k]: null }), {}));
function clean(raw, year) {
    const out = Object.assign({}, EMPTY);
    MEMBERS.forEach((k) => { const v = own(raw, k); if (v !== undefined && v !== null) out[k] = value(k, v, year); });
    return out;
}

/* ---------------- what a word says for sure ---------------- */

const BMW = /^(bmw|mini)$/i;
/** BMW's engine families by the first three characters of their code. */
const PETROL_TURBO = ['B36', 'B38', 'B42', 'B46', 'B48', 'B58', 'N13', 'N18', 'N20', 'N26', 'N54', 'N55', 'N63', 'N74', 'S55', 'S58', 'S63', 'S68'];
const PETROL_PLAIN = ['N40', 'N42', 'N43', 'N45', 'N46', 'N52', 'N53', 'N62', 'N73', 'M52', 'M54', 'M62', 'S54', 'S62', 'S65', 'S85'];
const DIESEL = ['B37', 'B47', 'B57', 'N47', 'N57', 'M47', 'M57', 'M67'];
/** BMW and MINI with the engine across: a coupling before the rear axle. The others have a transfer case and none. */
const ACROSS = ['F39', 'F40', 'F44', 'F45', 'F46', 'F48', 'F49', 'F52', 'F54', 'F55', 'F56', 'F57', 'F60', 'U06', 'U10', 'U11', 'U12', 'U25'];
const AWD = re(L + '(xdrive\\d{0,2}[a-z]{0,2}|quattro|4matic\\+?|s?h?-?awd(-i)?|4x4|4wd|4motion|4drive|all4|allgrip|s-awc|htrac|e-four|полн\\p{L}* привод)' + R), RWD = re(L + '(sdrive\\d{0,2}[a-z]{0,2}|fwd|rwd|2wd|4x2)' + R);
const DIESEL_WORD = re(L + '(\\d[.,]\\d ?)?(tdi|dci|crdi|b?hdi|cdi|tdci|jtdm?|d-4d|multijet|dizel|diesel|дизель)' + R), PETROL_WORD = re(L + '(tfsi|e?tsi|t-?gdi|ecoboost|puretech|tce|boosterjet|dig-t|t-jet|бензин)' + R);
const TURBO_WORD = re(L + '(twinpower|(bi|twin)?-?turbo|(би)?турбо|tfsi|e?tsi|t-?gdi|ecoboost|tce|boosterjet|dig-t|t-jet|tdi|dci|crdi|b?hdi|cdi|tdci|jtdm?|d-4d|multijet)' + R), DIRECT_WORD = re(L + '(fsi|gdi|jts)' + R);
/** («e-tron» and «eDrive» alone are no such words: an A3 e-tron and a 225xe eDrive have a petrol engine.) */
const ELECTRIC_WORD = re(L + '(edrive\\d{2}|q[468]( sportback)? e-tron|e-tron gt|electric|taycan|электро\\p{L}*)' + R), E_TRON = /^(audi )?e-tron(?![\p{L}\d])/iu, BMW_ELECTRIC = /^i(3s?|4|5|7|x|x\d)(?![\p{L}\d])/iu, PLUG_IN = /tfsi e(?![\p{L}\d])|plug-?in|(?<![\p{L}\d])rex(?![\p{L}\d])|range[ -]?extender/iu;
const DCT = re(L + '(dsg|s[ -]?tronic|pdk|dkg|dct)' + R), CVT = re(L + '(cvt|multitronic|вариатор)' + R), AUTO = re(L + '(tiptronic|акпп)' + R), MANUAL = re(L + 'мкпп' + R);
/** Words of a trim, struck out before an engine is looked for: they say nothing of it. */
const TRIM = /(?<![\p{L}\d])(m[ -]?(sport\p{L}*|paket|package)( pro)?|edition m|s[ -]line|amg[ -]?(line|styl\p{L}*|пакет)|r-?line|n[ -]line|st-?line|gt[ -]line|rs[ -]line|f sport|gr sport)(?![\p{L}\d])/giu;
const M_CAR = /(?<![\p{L}\d])(m\d|m\d{2}[id]|m\d{3}[id]?|[xz]\d ?m|xm)(?![\p{L}\d])/iu;
/** Other makers' own names of a sporty engine, under their own make only: «RS 350» is a Lexus. */
const FAST = [
    [/^mercedes/i, /(?<![\p{L}\d])amg(?![\p{L}\d])/iu], [/^audi$/i, /(?<![\p{L}\d])(rs ?q?\d|tt ?rs|sq\d|s[3-8]|r8)(?![\p{L}\d])/iu], [/^(vw|volkswagen)$/i, /(?<![\p{L}\d])golf (\d )?r(?![\p{L}\d])/iu],
    [/^porsche$/i, /(?<![\p{L}\d])(gt[234]|gts|turbo)(?![\p{L}\d])/iu], [/^hyundai$/i, /(?<![\p{L}\d])(i[23]0|elantra|kona) n(?![\p{L}\d])/iu], [/^honda$/i, /type r(?![\p{L}\d])/iu], [/^toyota$/i, /(?<![\p{L}\d])gr (yaris|corolla|supra)/iu],
    [/^subaru$/i, /(?<![\p{L}\d])(wrx|sti)(?![\p{L}\d])/iu], [/^mitsubishi$/i, /evolution/iu], [/^ford$/i, /(?<![\p{L}\d])(focus|fiesta) (st|rs)(?![\p{L}\d])/iu], [/^mini$/i, /(john cooper works|(?<![\p{L}\d])jcw(?![\p{L}\d]))/iu]
];

/** «320d», «xDrive30d», «M340d»: a diesel, and all but two old ones have a turbo. */
const BMW_D = /(?<![\p{L}\d])(m?(?![35]24)\d{2,3}|[xs]drive\d{2})d(?![\p{L}\d])/iu;
/** The values that the words of the model and the engine prove. */
function derived(v) {
    const named = /^bmw$/i.test(v.make || '') && BMW_D.test(v.model || '');
    const s = [v.model, v.engine].filter(Boolean).join(' '), out = {}, bmw = v.make === null || BMW.test(v.make), code = bmw && v.engine ? v.engine.toUpperCase().slice(0, 3) : null;
    if (AWD.test(s)) out.awd = true; else if (bmw && RWD.test(s)) out.awd = false;
    if (/^tesla$/i.test(v.make || '') || (!PLUG_IN.test(s) && ((/^bmw$/i.test(v.make || '') && BMW_ELECTRIC.test(v.model || '')) || ELECTRIC_WORD.test(s) || E_TRON.test(v.model || '')))) out.power = 'electric';
    else if (PLUG_IN.test(s)) out.power = 'hybrid';
    else if (DIESEL.indexOf(code) >= 0 || DIESEL_WORD.test(s) || named) out.power = 'diesel';
    else if (PETROL_TURBO.indexOf(code) >= 0 || PETROL_PLAIN.indexOf(code) >= 0 || PETROL_WORD.test(s)) out.power = 'petrol';
    if (out.power !== 'electric') {
        if (PETROL_TURBO.indexOf(code) >= 0 || DIESEL.indexOf(code) >= 0 || TURBO_WORD.test(s) || named) out.turbo = true; else if (PETROL_PLAIN.indexOf(code) >= 0) out.turbo = false;
        out.gear = DCT.test(s) ? 'dct' : CVT.test(s) ? 'cvt' : AUTO.test(s) ? 'auto' : MANUAL.test(s) ? 'manual' : undefined;
    }
    return out;
}
/** A sporty engine: the maker's own word for one, or the power. «M Sport», «AMG Line» are none. */
function sporty(v) {
    if (v.power === 'electric') return false;
    const m = (v.model || '').replace(TRIM, ' '), bmw = v.make === null || /^bmw$/i.test(v.make);
    return (v.kw !== null && v.kw >= SPORTY_KW) || (bmw && (M_CAR.test(m) || /^S\d\d/i.test(v.engine || ''))) || (v.make !== null && FAST.some((f) => f[0].test(v.make) && f[1].test(m)));
}
/** Petrol straight into the cylinder: as hard on the oil as a turbo. */
const direct = (v) => DIRECT_WORD.test([v.model, v.engine].filter(Boolean).join(' '));

/* ---------------- the sources ---------------- */

const MAKE = { BMW: 'BMW', BMWI: 'BMW', MINI: 'MINI', 'ROLLS-ROYCE': 'Rolls-Royce', 'TOYOTA-SUPRA': 'Toyota' };
const CODE_RE = /^[A-Z]{1,2}\d{2,3}[A-Z]?$/, ENGINE_RE = /^[A-Z]\d{2}[A-Z0-9]{0,6}$/, DATE_RE = /^((?:19|20)\d\d)(?:-|$)/;
/**
 * BMW's «basicData» (VehicleDto of its API; `seriesDevt` is in the answers and not in its description). `series` is «1» or «X» there and says nothing,
 * the body's code is F40; engine «XX0» is that of an electric car: with the code of a real engine «BEV» is a range extender, or wrong. The gearbox and the power are not in it (the first only among the options, which are not read).
 */
function ofBasic(j, year) {
    const str = (k) => { const v = own(j, k); return typeof v === 'string' ? v.trim() : ''; }, brand = str('brand').toUpperCase();
    if (!isObj(j) || brand === 'BMW MOTORRAD') return null;
    const code = ['seriesDevt', 'modelRange', 'series'].map((k) => str(k).toUpperCase()).find((s) => CODE_RE.test(s)), engine = str('engine').toUpperCase(), date = DATE_RE.exec(str('constructionDate'));
    const drive = str('driveTrain').toUpperCase(), out = clean({ make: MAKE[brand], model: str('modelName'), series: code, engine: ENGINE_RE.test(engine) ? engine : null, year: date ? Number(date[1]) : null }, year);
    const d = derived(out);
    out.power = drive === 'BEV' ? (out.engine === null && d.power !== 'hybrid' ? 'electric' : 'hybrid') : d.power === 'electric' && out.engine !== null ? 'hybrid' : drive === 'PHEV' ? 'hybrid' : d.power === 'electric' && drive === 'CONV' ? null : d.power || null;
    out.awd = d.awd === undefined ? null : d.awd;
    if (out.power === 'electric') out.gear = 'none'; else if (d.turbo !== undefined) out.turbo = d.turbo;
    return MEMBERS.some((k) => k !== 'make' && out[k] !== null) ? out : null;
}

const P_GEAR = [['manual', re(L + '(мкпп|механическ\\p{L}* короб)')], ['dct', re(L + '(dsg|s[ -]?tronic|pdk|dkg)' + R)], ['cvt', re(L + '(вариатор|cvt' + R + ')')], ['auto', re(L + '(акпп|автоматическ\\p{L}* короб|automatikgetriebe)')]];
/** A service of a transfer case or a coupling is of a car that has them; the gearbox by its name on a paper. Two kinds on the papers of one car: neither. */
function proved(papers) {
    const out = {}, gears = new Set();
    papers.forEach((x) => {
        const p = x.paper, s = p.services || [];
        if (s.indexOf('transfer_oil') >= 0 || s.indexOf('coupling_oil') >= 0) out.awd = true;
        if (s.indexOf('gearbox_oil') >= 0) (p.items || []).forEach((i) => { const g = P_GEAR.find((q) => q[1].test(i.name + ' ' + (i.orig || ''))); if (g) gears.add(g[0]); });
    });
    if (gears.size === 1) out.gear = Array.from(gears)[0];
    return out;
}

const first = (s) => (s || '').toLowerCase().split(/[^\p{L}\d]+/u)[0];
/** BMW speaks of another car than the one that he has named: a car sold, or BMW's account of a second one. «M135i» for «M135i xDrive» is the same. */
const another = (mine, bmw) => (mine.make !== null && bmw.make !== null && first(mine.make) !== first(bmw.make)) || (mine.model !== null && bmw.model !== null && first(mine.model.replace(/^(bmw|mini) /i, '')) !== first(bmw.model));

function make(o) {
    const mine = Object.assign({}, EMPTY, o.own), b = o.bmw && !another(mine, o.bmw) ? o.bmw : EMPTY, values = {}, from = {};
    const put = (k, v, by) => { if (values[k] === null && v !== null && v !== undefined) { values[k] = v; from[k] = by; } };
    MEMBERS.forEach((k) => { values[k] = null; put(k, mine[k], 'owner'); });
    // (a word of his says more than BMW's member: he typed «320d» where BMW has nothing)
    const words = derived(mine);
    Object.keys(words).forEach((k) => put(k, words[k], 'owner'));
    MEMBERS.forEach((k) => put(k, b[k], 'bmw'));
    /** Fuel that was bought, a level in the tank, an oil change on a paper: proof against a word. What he chose himself stands. */
    const sure = () => { if (o.burns && values.power === 'electric' && mine.power !== 'electric') { values.power = o.proved && o.proved.power === 'diesel' ? 'diesel' : 'hybrid'; from.power = 'papers'; if (values.gear === 'none' && mine.gear !== 'none') { values.gear = null; delete from.gear; } } };
    sure();
    const all = derived(values), by = from.engine === 'bmw' || from.model === 'bmw' ? 'bmw' : 'owner';
    Object.keys(all).forEach((k) => put(k, all[k], by));
    sure();
    Object.keys(o.proved || {}).forEach((k) => put(k, o.proved[k], 'papers'));
    if (values.power === 'electric') { put('gear', 'none', from.power); if (from.turbo !== 'owner') { values.turbo = null; delete from.turbo; } }
    const code = BMW.test(values.make || '') && values.series !== null ? values.series.toUpperCase().slice(0, 3) : null;
    return { values, own: mine, from, sporty: sporty(values), direct: direct(values), coupling: code !== null && CODE_RE.test(code) ? ACROSS.indexOf(code) >= 0 : null };
}
/** By the engine's kind alone nothing is counted: that much every car with a receipt has, and it is counted as before. */
const known = (c) => !!c && MEMBERS.some((k) => k !== 'power' && c.values[k] !== null);

/* ---------------- what the app and the site show ---------------- */

const yes = (k) => [{ label: 'Да', set: { [k]: true } }, { label: 'Нет', set: { [k]: false } }];
/** The questions, the one that moves most first. */
const ASKS = [
    { k: 'power', on: () => true, text: 'На чём ездит машина?', options: ['petrol', 'diesel', 'hybrid', 'electric'].map((p) => ({ label: POWER[p].charAt(0).toUpperCase() + POWER[p].slice(1), set: { power: p } })) },
    { k: 'turbo', on: (c) => c.values.power !== 'electric' && !c.sporty && !c.direct, text: 'Мотор с турбиной?', options: yes('turbo') },
    { k: 'gear', on: (c) => c.values.power !== 'electric', text: 'Какая коробка: автомат или механика?', options: ['auto', 'manual', 'dct', 'cvt'].map((g) => ({ label: GEAR[g].charAt(0).toUpperCase() + GEAR[g].slice(1), set: { gear: g } })) },
    { k: 'awd', on: (c) => c.values.power !== 'electric', text: 'Привод полный?', options: yes('awd') }
];
function shape(c, rev, skip) {
    const v = c.values, some = MEMBERS.filter((k) => v[k] !== null), has = (by) => some.some((k) => c.from[k] === by), kinds = has('owner') ? 'owner' : has('bmw') ? 'bmw' : has('papers') ? 'papers' : null;
    const q = ASKS.find((a) => v[a.k] === null && (skip || []).indexOf(a.k) < 0 && a.on(c)) || null;
    // («BMW» stands in the model already when he typed it so)
    const title = v.model !== null && v.make !== null && first(v.model) !== first(v.make) ? v.make + ' ' + v.model : v.model || v.make;
    return {
        title: title || null,
        facts: [
            v.series, v.engine, v.year === null ? null : String(v.year), v.power === null ? (v.turbo ? 'турбо' : null) : POWER[v.power] + (v.turbo ? ', турбо' : ''), v.gear === null ? null : GEAR[v.gear],
            v.awd === null ? null : v.awd ? 'полный привод' : 'привод на одну ось', v.kw === null ? null : hp(v.kw) + ' л. с.'
        ].filter(Boolean),
        by: kinds, byText: kinds === null ? null : kinds === 'owner' ? (has('bmw') ? 'по данным BMW и вашим словам' : has('papers') ? 'по вашим словам, документам и поездкам' : 'с ваших слов') : kinds === 'bmw' ? 'по данным BMW' : 'по вашим документам и поездкам',
        values: Object.assign({}, v), own: Object.assign({}, c.own), from: MEMBERS.reduce((a, k) => Object.assign(a, { [k]: c.from[k] || null }), {}),
        ask: q ? q.text : null, askField: q ? q.k : null, askOptions: q ? q.options.map((x) => ({ label: x.label, set: Object.assign({}, x.set) })) : [], rev
    };
}

/* ---------------- his own values: papers/cards.json ---------------- */

const ID_RE = /^[0-9a-f]{32}$/;
const like = (v) => typeof v === 'string' && ID_RE.test(v);

function cleanState(raw, year) {
    const set = clean(own(raw, 'set'), year), revs = {}, l = own(raw, 'seen'), s = own(raw, 'skip'), r = own(raw, 'revs');
    MEMBERS.forEach((k) => { if (set[k] === null) delete set[k]; const n = own(r, k); if (whole(n, 1, Shape.COUNT.max)) revs[k] = n; });
    return { n: Object.values(revs).reduce((a, x) => Math.max(a, x), whole(own(raw, 'n'), 0, Shape.COUNT.max) ? raw.n : 0), set, revs, skip: Array.isArray(s) ? ASKS.map((a) => a.k).filter((k) => s.indexOf(k) >= 0) : [], seen: (Array.isArray(l) ? l : []).slice(-IDS).filter(like) };
}

/** How a value is said: «автомат», «полный привод», «BMW». */
function told(k, v) {
    if (k === 'power') return POWER[v];
    if (k === 'gear') return GEAR[v] || 'без коробки';
    if (k === 'turbo') return v ? 'турбо' : 'без турбины';
    if (k === 'awd') return v ? 'полный привод' : 'привод на одну ось';
    return k === 'kw' ? hp(v) + ' л. с.' : String(v);
}
/** papers/cards.json as report_store.js writes it, each car's changes counted no further than an archive may bring them (shape.js COUNT). */
const kept = Shape.obj({ n: Shape.whole(0, Shape.COUNT.start), set: Shape.isObj }, { revs: Shape.dict(Shape.whole(1, Shape.COUNT.start), 100), skip: Shape.list(Shape.str(64), 100), seen: Shape.list(Shape.any, IDS) });
const soundFile = (v) => Shape.isObj(v) && v.v === 1 && Shape.dict(kept, 10000, CAR_RE)(v.cars);
function change(state, body, c) {
    const no = (status, error, more) => ({ status, body: Object.assign({ ok: false, error, retry: 'never' }, more || {}), state: null });
    const set = own(body, 'set'), skip = own(body, 'skip'), rev = own(body, 'rev'), names = isObj(set) ? Object.keys(set) : [], asked = typeof skip === 'string' && ASKS.some((a) => a.k === skip);
    if (!like(own(body, 'id')) || !whole(rev, 0, Shape.COUNT.max) || (set !== undefined && !isObj(set)) || (skip !== undefined && !asked) || (!names.length && !asked) || names.some((k) => MEMBERS.indexOf(k) < 0)) return no(400, 'bad_card');
    const fine = (status, next, said, more) => ({ status, body: Object.assign({ ok: true, rev: (next || state).n, said }, more || {}, { health: c.again(next || state) }), state: next });
    if (state.seen.indexOf(body.id) >= 0) return fine(200, null, null, { known: true });
    const put = {};
    for (const k of names) {
        const v = own(set, k), x = v === null ? null : value(k, v, c.year);
        if (v !== null && x === null) return no(422, 'bad_value', { field: k, text: k === 'year' ? 'Год от 1950 до ' + (c.year + 1) : WORDS[k] && typeof v === 'string' && hasVin(v) ? 'Похоже на VIN: он здесь не нужен, хватит модели' : WRONG[k] });
        put[k] = x;
    }
    if (names.some((k) => state.revs[k] > rev)) return no(409, 'changed', { health: c.again(state) });
    const next = { n: state.n + 1, set: Object.assign({}, state.set), revs: Object.assign({}, state.revs), skip: state.skip.filter((k) => !(k in put)), seen: state.seen.concat([body.id]).slice(-IDS) };
    names.forEach((k) => { if (put[k] === null) delete next.set[k]; else next.set[k] = put[k]; next.revs[k] = next.n; });
    if (asked && next.skip.indexOf(skip) < 0) next.skip.push(skip);
    const gave = names.filter((k) => put[k] !== null), back = names.filter((k) => put[k] === null);
    const said = [gave.length ? 'Записал: ' + gave.map((k) => told(k, put[k])).join(', ') : null, back.length ? 'Вернул как было: ' + back.map((k) => NAME[k]).join(', ') : null].filter(Boolean).join('. ');
    return fine(201, next, said ? said.replace(/\.$/, '') + '. Сроки пересчитал' : 'Больше не спрошу');
}

/* ---------------- what goes to Claude ---------------- */

const LATIN = /^[A-Za-z0-9][A-Za-z0-9 .+\/-]*$/;
const MAKES = new Set(('abarth acura alfa-romeo alpina alpine aston-martin audi bentley bmw buick byd cadillac changan chery chevrolet chrysler citroen cupra dacia daewoo daihatsu dodge ds exeed faw ferrari fiat ford geely genesis gmc great-wall ' +
    'haval honda hummer hyundai infiniti isuzu jac jaguar jeep jetour kia lada lamborghini lancia land-rover lexus li-auto lincoln lotus lynk maserati maybach mazda mclaren mercedes mercedes-benz mg mini mitsubishi nissan omoda opel peugeot plymouth ' +
    'polestar pontiac porsche ram renault rolls-royce rover saab seat skoda smart ssangyong subaru suzuki tank tesla toyota uaz vauxhall volkswagen volvo voyah vw xiaomi xpeng zeekr').split(' '));
/** Only a known make goes, and words in Latin letters and figures: whatever else he has typed there stays here. */
function forClaude(c) {
    const v = c.values, make1 = v.make === null ? '' : v.make.toLowerCase().normalize('NFD').replace(/\p{M}/gu, '').replace(/\s+/g, '-'), ok = (s) => (s !== null && LATIN.test(s) ? s : null);
    if (!MAKES.has(make1)) return null;
    const out = Object.assign({}, v, { model: ok(v.model), series: ok(v.series), engine: ok(v.engine) });
    return out.model !== null || out.engine !== null ? out : null;
}

module.exports = { soundFile, MEMBERS, POWER, GEAR, SPORTY_KW, hasVin, clean, ofBasic, proved, make, known, shape, cleanState, change, forClaude };
