'use strict';
/**
 * car_set_check.js - «Машина и сроки» of the site (Receiver 0.45.0: server/web/src/lib/car-set.ts), without its page: the words of a term, what is
 * read out of what he types, what is sent, how an answer is understood, and what this browser keeps until the server has it. The file is the
 * page's own, built the way the site builds it and called here in Node; the server, the clock and the browser's store are made up. How it looks is
 * for the eyes; what the server does with a change is tools/intervals_check.js's and tools/health_web_check.js's.
 *
 *   node tools/car_set_check.js [--verbose]
 *
 * One line per check ("ok", "FAIL", "skip"), exit 1 on any failure or after 60 s. No browser and no network. It needs vite from
 * server/web/node_modules (or the folder named by DASH_WEB_MODULES) and Node 20; without them the whole of it is a skip line.
 */
const fs = require('fs');
const os = require('os');
const path = require('path');
const url = require('url');

const WEB = path.join(__dirname, '..', 'server', 'web'), MODS = process.env.DASH_WEB_MODULES || path.join(WEB, 'node_modules');
const VERBOSE = process.argv.indexOf('--verbose') >= 0;
const J = JSON.stringify;
let failed = 0, passed = 0;
function is(got, wanted, name) {
    if (J(got) === J(wanted)) { passed++; if (VERBOSE) console.log('ok   ' + name); } else { failed++; console.log('FAIL ' + name + ' -- got ' + J(got) + ' want ' + J(wanted)); }
}
process.on('unhandledRejection', (e) => { console.log('FAIL unhandled rejection: ' + (e && e.stack || e)); process.exit(1); });
setTimeout(() => { console.log('FAIL watchdog: not done in 60 s'); process.exit(1); }, 60000).unref();

async function page(dir) {
    const { build } = await import(url.pathToFileURL(path.join(MODS, 'vite', 'dist', 'node', 'index.js')).href);
    await build({
        root: WEB, configFile: false, envFile: false, logLevel: 'error', publicDir: false,
        build: { outDir: dir, emptyOutDir: true, reportCompressedSize: false, lib: { entry: path.join(WEB, 'src', 'lib', 'car-set.ts'), formats: ['es'], fileName: () => 'set.mjs' } }
    });
    return import(url.pathToFileURL(path.join(dir, 'set.mjs')).href);
}

const NONE = { make: null, model: null, series: null, engine: null, year: null, power: null, turbo: null, gear: null, awd: null, kw: null };
const plain = (s) => (typeof s === 'string' ? s.replace(/\u00a0/g, ' ') : s);

function words(P) {
    is([6, 7, 12, 18, 24, 60, 132, 252].map((m) => plain(P.monthsText(m))), ['полгода', '7 мес.', 'год', '1,5 года', '2 года', '5 лет', '11 лет', '21 год'], 'a time in words');
    is([[4000, 12], [40000, null], [null, 24], [null, null]].map(([km, months]) => plain(P.termText({ km, months }))), ['4 000 км или год', '40 000 км', '2 года', ''], 'a term in words');
    is(['через 15 071 км или до 05.10.2027', 'каждые 4 000 км', '306 л. с.', 'раз в 2 года', '10.2027 12 000'].map((x) => P.glue(x).replace(/\u00a0/g, '_')), ['через 15_071_км или до 05.10.2027', 'каждые 4_000_км', '306_л._с.', 'раз в 2_года', '10.2027 12_000'], 'a number of the server and its unit stay together');
    const by = (...l) => l.map((b) => ({ interval: b && { by: b } }));
    is([by('owner'), by('owner', 'owner', 'car', 'usual', null), by('usual', 'usual'), by(null), by(...new Array(21).fill('owner'))].map(P.countText), ['1 ваш', '2 ваших, 1 посчитано, 1 обычный', '2 обычных', '', '21 ваш'], 'whose the numbers are, counted');
    const row = (id, group, km, can = true) => ({ id, group, interval: { can, km, months: null } }), g = [{ id: 'engine' }, { id: 'gears' }];
    const { timed, free } = P.intervalRows([row('gearbox_oil', 'gears', 1), row('spark_plugs', 'engine', 1), row('oil', 'engine', 1), row('discs_front', 'gears', null), row('policy', 'gears', 1, false), row('oil2', 'gone', 1), { id: 'x', group: 'engine', interval: null }], g);
    is([timed.map((r) => r.id), free.map((r) => r.id)], [['oil', 'spark_plugs', 'gearbox_oil'], ['discs_front']], 'the list: by group, always in the same order; those without a number apart; what can have none is not there');
}

function read(P) {
    const good = { '4000': 4000, '4 000': 4000, '4\u00a0000 км': 4000, '4к': 4000, '4K': 4000, '4,5к': 4500, '4 тыс.': 4000, '40т': 40000, '4.000': 4000, '15,000': 15000, '500': 500, '300000': 300000, '': null, '  ': null };
    for (const k of Object.keys(good)) is(P.readKm(k), good[k], 'kilometres typed as «' + k + '»');
    is(['4', '499', '300001', '-4000', '4000.5', 'много', '4кк', '0', '1e5', '4000 миль', '999999999999'].map((x) => P.readKm(x) === undefined), new Array(11).fill(true), 'what is no number of ours is not guessed at');
    is([[4000], [15000], [60000], [4000, 40000], [null], []].map((n) => P.offers(n).every((x) => P.readKm(String(x)) === x) && P.offers(n).length), [4, 4, 4, 4, 0, 0], 'the offered numbers can all be saved; none for what goes by time alone');
    const iv = (...l) => l.map(([by, km, months]) => ({ interval: { by, km, months } }));
    is([P.untouched(iv(['car', 7000, 12]), { km: 7000, months: 12 }), P.untouched(iv(['car', 7000, 12]), { km: 7000, months: null }), P.untouched(iv(['car', 7000, 12], ['usual', 7000, 12]), { km: 7000, months: 12 }), P.untouched([], { km: 1, months: 1 })], [true, false, true, false], 'the number that stood there is no word of his');
    is([P.differs(iv(['car', 7000, 12], ['usual', 40000, 48])), P.differs(iv(['car', 7000, 12], ['usual', 40000, 12])), P.differs(iv(['car', 7000, null], ['usual', 7000, 48]))], [{ km: true, months: true }, { km: true, months: false }, { km: false, months: true }], 'what some works differ in');
    is([P.offers([4000, 40000]).includes(4000), P.offers([4000, 40000]).includes(40000)], [true, true], '... for small and large ones together there are both');
}

function card(P) {
    const f = P.fieldOf, v = (k, t) => { const x = P.valueOf(f(k), t, 2026); return x === undefined ? 'no' : x; };
    is([v('year', '2027'), v('year', '2028'), v('year', '1949'), v('kw', '13'), v('kw', '340'), v('kw', '2.5'), v('turbo', 'false'), v('gear', 'dct'), v('gear', 'x'), v('model', ' a  b '), v('model', 'x'.repeat(41)), v('make', ' ')], [2027, 'no', 'no', 'no', 250, 'no', false, 'dct', 'no', 'a b', 'no', null], 'the values of the form');
    is(P.FIELDS.map((x) => x.field).sort(), Object.keys(NONE).sort(), 'every member of the card has its field');
    const own = Object.assign({}, NONE, { gear: 'auto', turbo: false });
    is(P.changes(own, { gear: 'auto', turbo: '', kw: '340', make: '' }, 2026), { set: { turbo: null, kw: 250 }, wrong: {} }, 'only what differs from what he had said is sent; an emptied field is «work it out»');
    is(P.changes(own, { kw: '5', year: '2020' }, 2026), { set: { year: 2020 }, wrong: { kw: 'От 14 до 2039 л. с.' } }, '... and a wrong one is named');
    is([225, 10, 1500, 184].map((kw) => { const o = Object.assign({}, NONE, { kw }); return [P.typed(kw, 'kw'), plain(P.valueText(f('kw'), kw)), J(P.changes(o, { kw: P.typed(kw, 'kw') }, 2026).set)]; }), [['306', '306 л. с.', '{}'], ['14', '14 л. с.', '{}'], ['2039', '2039 л. с.', '{}'], ['250', '250 л. с.', '{}']], 'the power in horses, and one that was not touched is no change');
    is(P.inverse(own, { turbo: null, kw: 250 }), { turbo: false, kw: null }, 'the way back: what he had said before');
    const c = (from) => ({ own: Object.assign({}, NONE, { gear: 'auto' }), values: Object.assign({}, NONE, { gear: 'auto', make: 'A', model: 'B' }), from: Object.assign({}, NONE, from) });
    is([P.sourceText(c({ make: 'bmw', gear: 'owner' }), 'gear'), P.sourceText(c({ make: 'bmw', model: 'papers' }), 'model'), P.sourceText(c({ make: 'papers', model: 'papers' }), 'model'), P.sourceText({ own: NONE, values: NONE }, 'make')], ['указали вы', 'из документов', null, null], 'whose a value is: said where it is not said for the whole card');
}

async function sending(P) {
    const t = { rows: [] }, a = (s, j) => { const x = P.readAnswer(s, j); return x.health ? Object.assign({}, x, { health: 1 }) : x; };
    is(a(201, { ok: true, said: 'Записал', mark: 'm', health: t }), { is: 'ok', said: 'Записал', mark: 'm', health: 1 }, '201');
    is(a(200, { ok: true, known: true, said: null, mark: 'm', health: t }).is, 'ok', '200, the same once more: saved');
    is([a(409, { ok: false, error: 'changed', health: t }), a(409, null)], [{ is: 'changed', health: 1 }, { is: 'changed', health: null }], '409');
    is([a(422, { field: 'model', text: 'Так нельзя' }), a(422, {}).is], [{ is: 'value', field: 'model', text: 'Так нельзя' }, 'value'], '422');
    is([a(401, null).is, a(400, { error: 'bad_card' }).is, a(403, { error: 'csrf' }).is, a(404, { error: 'no_row' }).is], ['login', 'refused', 'refused', 'refused'], 'the session over; refused for good');
    is([a(429, { after: 7 }), a(503, null), a(502, null), a(200, null)], [{ is: 'later', after: 7 }, { is: 'later', after: null }, { is: 'later', after: null }, { is: 'later', after: null }], 'busy, down, a proxy\'s own page: later');
    is(new Set(Array.from({ length: 50 }, P.newId)).size === 50 && /^[0-9a-f]{32}$/.test(P.newId()), true, 'an id: 32 hex, never twice');

    const run = async (list, stopAt) => {
        const sent = [], waits = [], told = [], stop = new AbortController();
        const out = await P.deliver('/x', { id: 'i', km: 1 }, {
            wire: async (p, b) => { sent.push(b); const x = list.shift(); if (x === 'net') throw new TypeError('x'); if (x === 'login') throw Object.assign(new Error('x'), { status: 401 }); return { status: x[0], json: x[1] }; },
            wait: async (ms) => { waits.push(ms); if (waits.length === stopAt) stop.abort(); }, waiting: (n) => told.push(n)
        }, stop.signal);
        return { out: out && out.is, same: new Set(sent).size === 1, n: sent.length, waits, told };
    };
    is(await run(['net', [502, null], [429, { after: 9 }], [200, { ok: true, known: true, health: t }]]), { out: 'ok', same: true, n: 4, waits: [2000, 4000, 9000], told: [1, 2, 3] }, 'no answer: the same body with the same id until there is one');
    is((await run([...new Array(8).fill('net'), [201, { ok: true }]])).waits.slice(-2), [30000, 30000], '... never seldomer than every 30 s');
    is([await run(['login']), (await run([[409, {}]])).out, await run(['net', 'net', 'net'], 2)].map((x) => (x.out === undefined ? x : x.n + ' ' + x.out)), ['1 login', 'changed', '2 null'], '... not after a login that is over, nor after a refusal, nor once he gave it up');
}

function kept(P) {
    const m = new Map(), store = { getItem: (k) => (m.has(k) ? m.get(k) : null), setItem: (k, v) => { m.set(k, v); }, removeItem: (k) => { m.delete(k); } }, DAY = 86400000;
    P.keepDraft(store, 'a', 'row:oil', { km: '4к', months: '' }, 0);
    P.keepDraft(store, 'a', 'card', { kw: '250' }, 5 * DAY);
    P.keepDraft(store, 'b', 'card', { kw: '1' }, 0);
    is([P.drafts(store, 'a', 5 * DAY), P.drafts(store, 'b', DAY)], [{ 'row:oil': { km: '4к', months: '' }, card: { kw: '250' } }, { card: { kw: '1' } }], 'typed and not saved: kept as typed, a car and a form each');
    is(Object.keys(P.drafts(store, 'a', 8 * DAY)), ['card'], '... a week each: another change does not make it longer');
    P.keepDraft(store, 'a', 'card', null, 5 * DAY); P.keepDraft(store, 'a', 'row:oil', null, 5 * DAY);
    is([...m.keys()], ['cc_car:b'], '... and nothing of it stays once it is saved');
    const odd = ['{', '[]', '7', '"x"', '{"card":7}', '{"card":{"at":0,"v":[1]}}', '{"card":{"at":0,"v":{"kw":{"a":1}}}}'].map((x) => { m.set('cc_car:a', x); return J(P.drafts(store, 'a', 1)).replace('"card":{}', ''); });
    is(odd, new Array(7).fill('{}'), 'an odd store: nothing in it');
    const shut = { getItem: () => { throw new Error('x'); }, setItem: () => { throw new Error('x'); }, removeItem: () => { throw new Error('x'); } };
    P.keepDraft(shut, 'a', 'card', { kw: '1' }); P.keepDraft(null, 'a', 'card', { kw: '1' });
    is([P.drafts(shut, 'a'), P.drafts(null, 'a')], [{}, {}], 'no store at all: the page goes on');
}

async function main() {
    if (Number(process.versions.node.split('.')[0]) < 20 || !fs.existsSync(path.join(MODS, 'vite', 'package.json'))) { console.log('skip vite is not here (server/web/node_modules, or DASH_WEB_MODULES): «Машина и сроки» is not checked'); return; }
    const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'car_set_check_'));
    try {
        const P = await page(dir);
        words(P); read(P); card(P); await sending(P); kept(P);
    } finally { fs.rmSync(dir, { recursive: true, force: true }); }
}
main().then(() => {
    console.log('car_set_check: ' + passed + ' passed, ' + failed + ' failed');
    process.exit(failed ? 1 : 0);
});
