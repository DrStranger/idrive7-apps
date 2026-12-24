'use strict';
/**
 * papers_check.js - checks the owner's papers in the receiver (server/PAPERS.md; server/lib/report_papers.js, paper.js): the real receiver
 * on 127.0.0.1, trips made by the real shared/rec_format.js, and tg/out/papers.json written here as the bridge writes it (the bridge
 * itself: tools/papers_bridge_check.js). Offline: a network fuse fails the run on any other host. Every shop and number is made up.
 *
 *   node tools/papers_check.js [--verbose] [--only=1,2,7]
 *
 * One line per failed check (every one with --verbose), exit 1 on any failure or after the 170 s watchdog.
 *   1. The parts: jobs of a file, the odometer at a time, local time and back, the words of a message and its length.
 *   2. A receipt and its refuel: before it came (the refuel's message has the price and does not ask), after it, two refuels close
 *      together, the wrong litres, no time, no date, a reply to a refuel's message, one receipt a refuel, days of waiting; trips that come
 *      late and all at once, two refuels in one trip, a photo sent twice without a date, a reply to the wrong message put right.
 *   3. The price: typed before and after a receipt, a currency not known, an implausible one, a correction, «удали», the site's button.
 *   4. Several papers of one photo, one of them deleted before a correction, an old photo still waiting, one that cannot be done now, the newest 2000.
 *   5. Crashes: after the pages, the records, the price, the message, before the job counts as done; index.json lost or not readable, the
 *      prices of photos the bridge has forgotten.
 *   6. A hostile bridge: links, a FIFO, a huge file, wrong types, names that lead elsewhere, markup.
 *   7. The photos' route: no session, bad names, a link, the headers, a PDF.
 *   8. «Документы»: the list, the sums by year and currency, the state in words, the old page, /tg; the words of the new page's source.
 *   9. «Обслуживание»: the newest of each work, the odometer from the history, one that is not the car's, what is overdue by the kilometres or
 *      the date, a paper without a date, the next term of the other works.
 *  10. Without papers all is as it was; nothing of a paper in the log.
 */
const fs = require('fs');
const os = require('os');
const path = require('path');
const http = require('http');
const https = require('https');
const dns = require('dns');
const zlib = require('zlib');
const crypto = require('crypto');
const childProcess = require('child_process');

/* ---------------- the network fuse: nothing but 127.0.0.1 ---------------- */

const LOCAL = new Set(['127.0.0.1', 'localhost', '::1', '[::1]']), NET_BAD = [];
function hostOf(a) {
    try { return typeof a === 'string' ? new URL(a).hostname : (a && (a.hostname || a.host)) || 'localhost'; } catch (e) { return '?'; }
}
[[http, 'request'], [http, 'get'], [https, 'request'], [https, 'get']].forEach(([mod, name]) => {
    const orig = mod[name];
    mod[name] = function (a) {
        const h = String(hostOf(a)).replace(/:\d+$/, '');
        if (!LOCAL.has(h)) { NET_BAD.push(name + ' ' + h); throw Object.assign(new Error('network fuse'), { code: 'EFUSE' }); }
        return orig.apply(this, arguments);
    };
});
const lookup = dns.lookup;
dns.lookup = function (h) {
    if (LOCAL.has(String(h))) return lookup.apply(this, arguments);
    NET_BAD.push('dns ' + h);
    throw Object.assign(new Error('network fuse'), { code: 'EFUSE' });
};

const ROOT = path.resolve(__dirname, '..');
const lib = (f) => require(path.join(ROOT, 'server', 'lib', f));
const F = require(path.join(ROOT, 'shared', 'rec_format.js'));
const R = require(path.join(ROOT, 'server', 'receiver.js'));
const RC = require(path.join(__dirname, 'receiver_check.js'));
const Paper = lib('paper.js'), Papers = lib('report_papers.js'), Price = lib('fuel_price.js'), X = lib('report_text.js'), RS = lib('report_store.js');
const VERBOSE = process.argv.indexOf('--verbose') >= 0;
const ONLY = (() => { const a = process.argv.find((x) => x.indexOf('--only=') === 0); return a ? new Set(a.slice(7).split(',').map(Number)) : null; })();

let failed = 0, passed = 0;
function ok(cond, name, detail) {
    if (cond) { passed++; if (VERBOSE) console.log('ok   ' + name); } else { failed++; console.log('FAIL ' + name + (detail !== undefined ? ' -- ' + String(typeof detail === 'string' ? detail : JSON.stringify(detail)).slice(0, 900) : '')); }
}
function is(got, want, name) { ok(JSON.stringify(got) === JSON.stringify(want), name, 'got ' + JSON.stringify(got) + ' want ' + JSON.stringify(want)); }
process.on('uncaughtException', (e) => { console.log('FAIL uncaught exception: ' + (e && e.stack || e)); process.exit(1); });
process.on('unhandledRejection', (e) => { console.log('FAIL unhandled rejection: ' + (e && e.stack || e)); process.exit(1); });

const TMP = [];
function tmpDir() { const d = fs.mkdtempSync(path.join(os.tmpdir(), 'papers-check-')); TMP.push(d); return d; }
function rmAll() {
    const open = (d) => { try { if (!fs.lstatSync(d).isDirectory()) return; fs.chmodSync(d, 0o700); fs.readdirSync(d).forEach((x) => open(path.join(d, x))); } catch (e) { /* gone */ } };
    TMP.forEach((d) => { open(d); fs.rmSync(d, { recursive: true, force: true }); });
}
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
const exists = (f) => { try { fs.lstatSync(f); return true; } catch (e) { return false; } };
const readJ = (f) => { try { return JSON.parse(fs.readFileSync(f, 'utf8')); } catch (e) { return null; } };
async function until(cond) { for (let i = 0; i < 500; i++) { if (await cond()) return true; await sleep(10); } return false; }

/* ---------------- the server, the car's trips, the bridge's file ---------------- */

const T0 = Date.UTC(2026, 11, 16, 17, 30, 0);          // Wed 16.12.2026 18:30 in Belgrade
let NOW = T0;
const MIN = 60000, HOUR = 3600000, DAY = 24 * HOUR;
const CAR = 'car-pap001', TOK = 'r'.repeat(40), CAR2 = 'papers', TOK2 = 's'.repeat(40);      // a car may be called as the folder
const DOMAIN = 'rec.example.test', CHAT = 555000123, LOGS = [];
const LINK = 'https://' + DOMAIN + '/papers', TAIL = '\n\nНе так? Ответьте на это сообщение, что исправить, или «удали»\n' + LINK;
const Z = '20261216-0800-pp0001', A = '20261216-0900-pp0002', B = '20261216-1000-pp0003', C1 = '20261216-1100-pp0004';
let dir = null, srv = null, jobs = [], answers = 0;
const file = (...a) => path.join(dir, ...a);

async function start(env, over) {
    let hook = null;
    srv = await R.start({
        env: RC.envFor(dir, Object.assign({ RECV_TOKENS: CAR + ':' + TOK + ',' + CAR2 + ':' + TOK2, RECV_DOMAIN: DOMAIN, RECV_TZ: 'Europe/Belgrade', RECV_TG_SUMMARY: 'off' }, env || {})),
        sink: (l) => LOGS.push(l), over: Object.assign({ now: () => NOW, reportBatch: 20, reportFirstMs: 100 * HOUR, reportPriceMs: 100 * HOUR, reportHook: (h) => { hook = h; } }, over)
    });
    srv.hook = hook;
}
/** As the bridge writes: a new file each time. */
function out(name, o) { const f = file('tg', 'out', name); fs.writeFileSync(f + '.new', JSON.stringify(o)); fs.renameSync(f + '.new', f); }
async function begin(env, over) {
    if (srv) await srv.close();
    dir = tmpDir(); NOW = T0; jobs = []; answers = 0;
    await start(env, over);
    out('status.json', { on: true, at: NOW, papers: { on: true, why: null, month_usd: 1.2412, limit_usd: 10, month_n: 3 } });
    out('chat.json', { chat_id: CHAT, bound_at: T0 - 9 * DAY, bind_n: 1 });
}
const again = async () => { await srv.close(); await start(); };
const sweep = async (ms) => { NOW += ms === undefined ? MIN : ms; await srv.hook.sweep(); };
const look = () => srv.hook.priceLook();

/** A trip of 5 minutes ending at `end`: the level and the odometer at its start and end. min: so many minutes, fuel then [[from this minute, l], ...]. open: its last piece is still to come. */
function trip(name, end, fuel, odo, tzMin, min, open) {
    const secs = (min || 5) * 60, dt = min ? 1 : 0.4, n = Math.round(secs / dt), mono0 = 7200000, off = end - (mono0 + secs * 1000), rows = [], held = {};
    const vals = {
        speed_kmh: (t) => (t < 5 ? t * 10 : 50), oil_temp_c: () => 95, coolant_temp_c: () => 90, range_km: () => 420,
        fuel_l: (t) => (min ? fuel.filter((x) => t >= x[0] * 60).pop()[1] : t < 150 ? fuel[0] : fuel[1]), odo_km: (t) => Math.round(odo[0] + (odo[1] - odo[0]) * Math.min(1, t / (secs - 10)))
    };
    for (let i = 0; i < n; i++) {
        const flags = new Array(F.KEYS.length).fill(false);
        Object.keys(vals).forEach((k) => { const c = F.cell(k, vals[k](i * dt)); if (held[k] !== c) { held[k] = c; flags[F.INDEX[k]] = true; } });
        const m = mono0 + Math.round(i * dt * 1000);
        rows.push([m + off, m, F.freshHex(flags, F.KEYS.length)].concat(F.KEYS.map((k) => held[k] || '')).join(','));
    }
    const meta = {
        v: 1, car: CAR, trip: name, seq: 0, n: 1, final: !open, why: open ? 'time' : 'end', app: '0.30.0', node: 'v8.16.2', boot: '3f1c2b9a-0000-4000-8000-0000000000b1', clock: 'ok', off_ms: off,
        tz_min: tzMin === undefined ? 60 : tzMin, mono0, mono1: mono0 + Math.round((n - 1) * dt * 1000), rows: rows.length, cols: F.KEYS.length + 3, upd: {}, lost: 0
    };
    return (car) => {
        const gz = zlib.gzipSync(Buffer.from(F.segmentText(Object.assign(meta, { car }), F.KEYS, rows)));
        return { gz, sha: crypto.createHash('sha256').update(gz).digest('hex'), meta };
    };
}
async function drive(name, end, fuel, odo, o) {
    const x = o || {}, r = await RC.upload(srv, x.car === CAR2 ? TOK2 : TOK, trip(name, end, fuel, odo, x.tz, x.min, x.open)(x.car || CAR));
    if (r.status !== 201 && r.status !== 200) throw new Error('upload ' + r.status);
}
/** 28 l at 1000 km (A: the gauge showed it at 15:25), 240 km on them, 25 l at 1240 (B: at 17:25). */
const first = async () => { await drive(Z, T0 - 5 * HOUR, [30, 20], [900, 1000]); await drive(A, T0 - 3 * HOUR, [48, 10], [1000, 1240]); };
const pumpB = () => drive(B, T0 - HOUR, [35, 34], [1240, 1250]);
const two = async () => { await first(); await pumpB(); await sweep(); };
/** A time in Belgrade in December, and a trip a week: 1.12 the first, then 40 l at 08:00 of 8.12 (1350 km) and of 15.12 (1700 km). */
const at = (d, h, m) => Date.UTC(2026, 11, d, h - 1, m || 0), week = (d) => '202612' + String(d).padStart(2, '0') + '-0800-ppw0' + String(d).padStart(2, '0');
const weekly = (d, i) => drive(week(d), at(d, 8, 5), [i ? 48 : 40, 8], [1000 + 350 * i, 1350 + 350 * i]);
const weeks = async () => { await begin(); await weekly(1, 0); await weekly(8, 1); await weekly(15, 2); await sweep(); };
const reTo = (t) => ({ re: 'fuel-' + CAR + '-' + t + '-1' });

const JPG = Buffer.concat([Buffer.from([0xff, 0xd8, 0xff, 0xe0]), Buffer.from('JFIF made up')]), PDF = Buffer.from('%PDF-1.4 made up');
/** A paper as Claude gives it and the bridge keeps it. */
const paper = (o) => Paper.clean({ papers: [Object.assign({ kind: 'other', pages: [1] }, o)] }, NOW + 400 * DAY).papers[0];
/** 26,40 l at 198,50 on 16.12. at 17:20: what was filled before trip B. */
const fuel = (o, f) => paper(Object.assign({
    kind: 'fuel', date: '2026-12-16', time: '17:20', seller: 'Pumpa Proba', currency: 'RSD', total: 5240.4,
    fuel: Object.assign({ litres: 26.4, per_litre: 198.5, sum: 5240.4, type: 'Evro 95' }, f)
}, o));
/** A job into the bridge's file, its pages too. -> n */
function job(o) {
    NOW += 1000;
    const n = Math.max(NOW, jobs.reduce((a, j) => Math.max(a, j.n), 0) + 1), x = o || {};
    fs.mkdirSync(file('tg', 'out', 'papers'), { recursive: true });
    const pages = (x.of ? [] : x.files || ['jpg']).map((ext, i) => {
        const name = n + '-' + (i + 1) + '.' + ext, buf = ext === 'pdf' ? PDF : JPG;
        fs.writeFileSync(file('tg', 'out', 'papers', name), buf);
        return { f: 'made-up-file-id', kind: 'photo', mid: 70 + i, name, size: buf.length };
    });
    const j = Object.assign({
        n, u: [n % 100000], mg: null, at: NOW, note: null, re: null, of: null, pages, state: 'read', tries: 1, bills: 1, next: 0, why: null, told: null, result: null,
        model: 'claude-opus-5-6', usd: 0.03, done: NOW
    }, x);
    delete j.files;
    jobs.push(j);
    out('papers.json', { v: 1, spent: { 202612: 1.2412 }, papers: jobs });
    return n;
}
/** The same, and the receiver looks at once. */
const send = async (result, o) => { const n = job(Object.assign({ result: [].concat(result) }, o || {})); await look(); return n; };
const queue = (re) => fs.readdirSync(file('tg', 'queue')).filter((f) => re.test(f)).sort();
const told = (id) => (readJ(file('tg', 'queue', (typeof id === 'number' ? 'paper-' + id : id) + '.json')) || {}).text;
const fuelMsg = (t) => told('fuel-' + CAR + '-' + t + '-1');
const index = () => readJ(file('papers', 'index.json'));
const recOf = (n, k) => (index() || { papers: [] }).papers.find((x) => x.id === n + '-' + (k || 1));
const prices = () => (readJ(file('reports', CAR, 'prices.json')) || { prices: [] }).prices;
const seen = () => readJ(file('tg', 'in', 'papers.json'));
const pages = () => (exists(file('papers', 'files')) ? fs.readdirSync(file('papers', 'files')).sort() : []);
const data = async (m) => (await RC.get(srv, '/ui/api/papers' + (m ? '?m=' + m : ''))).json;
const one = async (n, k) => (await data()).papers.find((x) => x.id === n + '-' + (k || 1));
/** He types a price, as the bridge writes it. -> n */
async function say(s, re) {
    NOW += 1000;
    const p = Price.parse(s), n = Math.max(NOW, answers + 1);
    answers = n;
    out('prices.json', { v: 1, prices: [{ n, at: NOW, values: p.values, per: p.per, cur: p.cur, re: re || null }] });
    await look();
    return n;
}

/* ======================= 1. the parts ======================= */

function checkParts() {
    const j = (o) => Object.assign({ n: 5, at: T0, state: 'read', of: null, result: [{ kind: 'other', title: 'А' }] }, o), ns = (list) => Papers.jobsOf({ v: 1, papers: list }, T0).map((x) => x.n);
    is(ns([j(), j({ n: 9 }), j({ n: 5 }), j({ n: 7 })]), [5, 7, 9], '1 the jobs by n, each once');
    is(ns([null, 7, 'x', {}, j({ n: '5' }), j({ n: -1 }), j({ n: 1.5 }), j({ n: 1e16 }), j({ at: null }), j({ at: 1e300 }), j({ state: 'x' }), j({ of: '3' }), j({ of: 5 }), j({ of: 6 }), j({ del: true })]), [], '1 ... none of the wrong types, a correction of itself or of a later one, «удали» of nothing');
    is([undefined, null, 7, [], {}, { papers: {} }, { papers: 'x' }].map((f) => Papers.jobsOf(f, T0).length), [0, 0, 0, 0, 0, 0, 0], '1 ... no jobs in what is no such file');
    const x = Papers.jobsOf({ papers: [j({ re: '../etc', note: 'a\u202e\nb', pages: [{ name: '../5-1.jpg' }, { name: '5-1.jpg/x' }, { name: 7 }, null, { name: '5-2.jpg' }, { name: '5-3.svg' }], result: [null, { kind: 'x' }, { kind: 'other', title: 'b', seller: 7 }] })] }, T0)[0];
    is([x.re, x.note, x.pages, x.result.length, x.result[0].title, x.result[0].seller], [null, 'a b', ['5-2.jpg'], 1, 'b', null], '1 ... a job: only what is well formed');
    is(Papers.jobsOf({ papers: Array.from({ length: 900 }, (v, i) => j({ n: i + 1 })) }, T0).length, 300, '1 ... the last 300');
    // a paper sent from the phone app: the fields of its job, each only when it is well formed
    const up = 'a'.repeat(32), app = (o) => { const y = Papers.jobsOf({ papers: [j(o)] }, T0)[0]; return [y.up, y.why, y.named, y.count]; };
    is([app({ up, why: 'busy', pages: [{ name: '5-1.jpg' }, { name: '5-2.pdf' }] }), app({ up: up.toUpperCase(), why: 'Busy', pages: [{ name: '5-1.jpg' }, { name: null }] }), app({ up: up + 'a', why: 'x'.repeat(13), pages: [] }),
        app({ up: 7, why: 7, pages: [{ name: '../5-1.jpg' }] }), app({ up: [up], why: '', pages: [null] }), app({}), app({ up, pages: Array.from({ length: 12 }, () => ({ name: null })) })],
        [[up, 'busy', true, 2], [null, null, false, 2], [null, null, false, 0], [null, null, false, 1], [null, null, false, 1], [null, null, false, 0], [up, null, false, 10]],
        '1 ... of an app paper: its id, the bridge\'s reason, whether every page has its name, how many pages');
    const dots = [[0, 1000], [HOUR, 1100], [10 * DAY, 1100], [10 * DAY + HOUR, 1200]];
    is([Papers.odoAt(dots, HOUR / 2), Papers.odoAt(dots, 5 * DAY), Papers.odoAt(dots, 10 * DAY + HOUR), Papers.odoAt(dots, 12 * DAY), Papers.odoAt(dots, 14 * DAY), Papers.odoAt(dots, -DAY), Papers.odoAt(dots, -4 * DAY), Papers.odoAt([], 0)],
        [1050, 1100, 1200, 1200, null, 1000, null, null], '1 the odometer at a time: between the trips, three days around them, else none');
    const t = X.make({ tz: 'Europe/Belgrade', domain: DOMAIN });
    is(['2026-12-16', '2026-07-16', '2026-03-29', '2026-10-25'].map((d) => new Date(t.utc(d, '18:30')).toISOString().slice(0, 16)), ['2026-12-16T17:30', '2026-07-16T16:30', '2026-03-29T16:30', '2026-10-25T17:30'], '1 the time on a paper, by the winter and the summer');
    is([t.utc('2026-12-16', '18:30', 120), t.utc('2026-12-16', '18:30', 0), t.utc('2026-12-16', '18:30', null)].map((v) => (v - T0) / MIN), [-60, 0, 0], '1 ... by the trip\'s own zone when it is known');
    is([X.agoRu(0, null), X.agoRu(HOUR, 40), X.agoRu(DAY, 0), X.agoRu(12 * DAY, 640), X.agoRu(215 * DAY, 12400), X.agoRu(800 * DAY, null), X.agoRu(5 * 366 * DAY, 90000)],
        ['сегодня', '40 км назад', '1 день назад', '640 км и 12 дней назад', '12 400 км и 7 мес. назад', '2 года назад', '90 000 км и 5 лет назад'], '1 how long ago and how far');
    is([59, 60, 91, 182, 365, 730, 1095].map((d) => X.agoRu(d * DAY, null)), ['59 дней назад', '2 мес. назад', '3 мес. назад', '6 мес. назад', '12 мес. назад', '2 года назад', '3 года назад'], '1 ... months to the nearest one: a year is 12 of them');

    const v = (p, o) => Object.assign({ x: { id: '5-1', n: 5, k: 1, car: CAR, at: T0, files: [], paper: p }, cur: p.cur || 'RSD', odo: p.odo === null ? null : { km: p.odo, est: false }, misfit: null, twin: false, refuel: null, f: null, price: null, typed: false, cost: null, waiting: false, busy: false }, o);
    const service = {
        kind: 'service', title: 'Заказ-наряд', date: '2026-11-12', time: '11:00', seller: 'Servis Primer', currency: 'RSD', total: 41300, odometer_km: 42310, services: ['oil', 'oil_filter'],
        items: [{ name: 'замена масла и фильтра', type: 'work', sum: 9000 }, { name: 'масло 5W-30', orig: 'Ulje 5W-30', type: 'fluid', qty: 5.25, sum: 9450 }, { name: 'проверка подвески', type: 'work', qty: 1 }],
        next_service: { km: 57310, date: '2027-11-12' }, unclear: 'номер детали во второй строке'
    };
    is(t.paperMessage([v(paper(service))], {}), '🔧 Заказ-наряд · 12.11.2026 · Servis Primer\nПробег 42 310 км\n· замена масла и фильтра — 9 000 дин\n· масло 5W-30 × 5,25 — 9 450 дин\n· проверка подвески\nИтого 41 300 дин\n' +
        'Следующее ТО: 57 310 км или 12.11.2027\nНе разобрал: номер детали во второй строке' + TAIL, '1 the message of a work order');
    is(t.paperMessage([v(paper({ kind: 'insurance', currency: 'EUR', total: 120.5 }), { odo: { km: 42304, est: true }, twin: true })], { multi: true }), '📄 ' + CAR + ' · Страховка и регистрация · дата не видна\nПробег тогда ≈42 300 км\nИтого 120,50 €\nПохоже, такой документ уже есть' + TAIL,
        '1 ... of a policy: no date, the mileage by the trips, one like it is there, two cars');
    is(t.paperMessage([v(paper(Object.assign({}, service, { items: [], total: null, next_service: null, unclear: null, odometer_km: null })), { misfit: 1244, odo: null })], {}).split('\n').slice(1, 3), ['Сделано: масло в двигателе, масляный фильтр', 'Пробег на бумаге не похож на машину: тогда было ≈1 240 км'], '1 ... no lines on it: what was done; a mileage that is not the car\'s');
    const line = (o, f, w) => t.paperMessage([v(fuel(o, f), w)], {}).split('\n\n')[0].split('\n');
    is(line({}, {}, { waiting: true }), ['🧾 Чек с заправки · 16.12 17:20 · Pumpa Proba', '26,40 л × 198,50 дин/л = 5 240 дин', 'Заправка ещё не пришла с машины: привяжу сам'], '1 ... of a receipt');
    is(line({ date: '2025-12-16', total: 5700 }, { per_litre: 150 }), ['🧾 Чек с заправки · 16.12.2025 17:20 · Pumpa Proba', '26,40 л × 150 дин/л = 5 240 дин', 'Итого 5 700 дин', 'Такой заправки в журнале нет', 'Числа на чеке не сходятся, проверьте'], '1 ... of an old one whose numbers do not agree, with a coffee');
    is(line({ total: 5240, fuel: null }), ['🧾 Чек с заправки · 16.12 17:20 · Pumpa Proba', 'Итого 5 240 дин', 'Литров и цены литра на чеке не видно: к заправке не привязал'], '1 ... of a card slip');
    is([line({}, {}, { busy: true }).pop(), line({ date: null }, {}, { busy: true, waiting: true }).pop()], ['У этой заправки уже есть другой чек', 'У этой заправки уже есть другой чек. Когда с машины придёт следующая, проверю и её'],
        '1 ... a second one for the refuel; one without a date is still looked after');
    is([line({}, {}, { refuel: { t: T0 }, typed: true }).pop(), line({ total: null }, { per_litre: null, sum: null }, { refuel: { t: T0 } }).slice(1), line({}, {}, { refuel: { t: T0 } }).slice(-2)],
        ['Это заправка 16.12 18:30. Цену оставил вашу', ['26,40 л', 'Это заправка 16.12 18:30. Цены литра на чеке не видно'], ['Это заправка 16.12 18:30', 'Цена литра не похожа на настоящую: к заправке не записал']], '1 ... whose price is not taken: why');
    const many = paper(Object.assign({}, service, { items: Array.from({ length: 17 }, (y, i) => ({ name: 'работа ' + (i + 1), type: 'work', sum: 100 })) }));
    ok(/\n· работа 12 — 100 дин\n· и ещё 5\nИтого/.test(t.paperMessage([v(many)], {})), '1 ... 12 lines at most, then how many more');
    const long = paper(Object.assign({}, service, { title: 'т'.repeat(60), seller: 'п'.repeat(60), unclear: 'н'.repeat(200), items: Array.from({ length: 60 }, () => ({ name: 'я'.repeat(120), type: 'work', sum: 1000 })) }));
    const sizes = [1, 2, 5, 10].map((n) => t.paperMessage(Array.from({ length: n }, () => v(long)), {}));
    ok(sizes.every((s) => s.length <= 4000 && s.endsWith(TAIL)) && sizes[1].split('🔧').length === 3 && sizes[2].split('🔧').length === 6 && /…\n\nНе так/.test(sizes[3]), '1 ... at most 4000 characters, the lines go first, the end stays', sizes.map((s) => s.length));
    is(X.HELP.split('; ').slice(-2), ['пришлите фото чека или заказ-наряда — прочитаю и запишу', 'ответом на мой ответ можно поправить или добавить фото и PDF'], '1 /help tells of the photos');
    ok(RS.QUEUE_RE.test('paper-1797442200000.json') && !RS.PAGE_RE.test('../1-1.jpg') && !RS.PAGE_RE.test('1-1.jpg\n') && !RS.PAGE_RE.test('1-1.svg'), '1 the names of the queue and of the pages');
}

/* ======================= 2. a receipt and its refuel ======================= */

async function checkRefuel() {
    await begin();
    await first();
    await sweep();
    // from the pump: the trip of that refuel is not here yet
    NOW = T0 - 70 * MIN;
    const n = await send(fuel());
    is(told(n), '🧾 Чек с заправки · 16.12 17:20 · Pumpa Proba\n26,40 л × 198,50 дин/л = 5 240 дин\nЗаправка ещё не пришла с машины: привяжу сам' + TAIL, '2 a receipt before its refuel: it waits');
    const r0 = recOf(n);
    is([r0.n, r0.k, r0.last, r0.car, r0.files, r0.refuel, r0.paper.fuel.litres, prices().length], [n, 1, n, CAR, [n + '-1.jpg'], null, 26.4, 0], '2 ... its record, no price yet');
    is([seen(), index().seen, pages(), fs.readFileSync(file('papers', 'files', n + '-1.jpg')).equals(JPG)], [{ v: 1, seen: n, gone: [] }, n, [n + '-1.jpg'], true], '2 ... the bridge is told, the photo is ours');
    const w = await one(n);
    is([w.fuel, w.warn, w.pages], [{ text: '26,40 л × 198,50 дин/л', refuel: null, waiting: true }, [], [{ href: '/ui/papers/' + n + '-1.jpg', pdf: false }]], '2 ... the page says that it waits');
    NOW = T0;
    await pumpB();
    await sweep();
    is(fuelMsg(B).split('\n'), ['⛽ Заправка 16.12 17:25: ≈25 л', 'На прошлом баке: 240 км, ≈38 л (≈16 л/100 км), ≈7 540 дин', 'По чеку: 26,40 л, 5 240 дин (198,50 дин/л)', 'Километр: ≈31 дин', 'https://' + DOMAIN + '/car'], '2 the refuel comes: its own message has the price and does not ask');
    ok(/Ответьте ценой, например/.test(fuelMsg(A)), '2 ... the refuel before it asks', fuelMsg(A));
    const p = prices()[0], r1 = recOf(n);
    is([prices().length, p.id, p.odo, p.litres, p.value, p.per, p.cur, p.doc, 'n' in p, r1.refuel, queue(/^paper-/).length], [1, 'paper-' + n, 1240, 25, 198.5, 'l', 'RSD', n + '-1', false, { odo: 1240, lo: 1240, t: p.t }, 1], '2 ... the price is in prices.json, no second answer to the photo');
    is((await one(n)).fuel, { text: '26,40 л × 198,50 дин/л', refuel: '16.12 17:25', waiting: false }, '2 ... the page names the refuel');
    const car = (await RC.get(srv, '/ui/api/car')).json.fuel;
    ok(car.tanks[0].cost.text === '≈7 540 дин · ≈31 дин/км' && car.price.perL === 198.5, '2 ... «Состояние» has the cost of the tank', car);
    const was = [fs.statSync(file('reports', CAR, 'prices.json')).ino, fs.statSync(file('papers', 'index.json')).ino];
    await sweep(); await again(); await sweep(); await look();
    is([fs.statSync(file('reports', CAR, 'prices.json')).ino, fs.statSync(file('papers', 'index.json')).ino, queue(/^paper-/).length], was.concat(1), '2 ... and nothing more is written, after a restart too');

    // after the refuel: the answer has the tank and the kilometre
    await begin();
    await two();
    ok(/Ответьте ценой/.test(fuelMsg(B)), '2 without a receipt the message asks');
    const m = await send(fuel());
    is(told(m).split('\n').slice(2, 5), ['Цена записана к заправке 16.12 17:25', 'Прошлый бак: 240 км, ≈38 л, ≈7 540 дин', 'Километр: ≈31 дин'], '2 a receipt after its refuel');
    // the same refuel again with other litres, then with the same: one receipt a refuel
    const s = await send(fuel({ total: 4000 }, { litres: 22, per_litre: null, sum: 4000 }));
    is([told(s).split('\n')[2], recOf(s).refuel, prices().length, recOf(s).car], ['У этой заправки уже есть другой чек', null, 1, CAR], '2 a second receipt stays without one', told(s));
    const tw = await send(fuel());
    ok(/\nУ этой заправки уже есть другой чек\nПохоже, такой документ уже есть\n/.test(told(tw)) && recOf(m).refuel && !recOf(tw).refuel, '2 the same receipt twice: said so', told(tw));
    is((await one(tw)).warn, ['Похоже, такой документ уже есть'], '2 ... on the page too');

    // two refuels close together: 20 l at 17:25, 14 l an hour later
    await begin();
    await first();
    await drive(B, T0 - HOUR, [30, 24], [1240, 1290]);
    await drive(C1, T0, [38, 37], [1290, 1300]);
    await sweep(HOUR);
    const b = await send(fuel({ time: '18:20', total: 2700 }, { litres: 14.3, per_litre: null, sum: 2700 })), a = await send(fuel({ time: '17:19', total: 3900 }, { litres: 19.6, per_litre: null, sum: 3900 }));
    is([recOf(b).refuel.odo, recOf(a).refuel.odo, prices().map((x) => x.odo)], [1290, 1240, [1240, 1290]], '2 two refuels an hour apart: each its own, by the litres');
    // the same litres twice: by the time
    await begin();
    await first();
    await drive(B, T0 - HOUR, [30, 20], [1240, 1290]);
    await drive(C1, T0, [40, 39], [1290, 1300]);
    await sweep(HOUR);
    const e = await send([fuel({ time: '18:22' }, { litres: 20.9, sum: 4148.65 }), fuel({ time: '17:21' }, { litres: 19.2, sum: 3811.2 })]);
    is([recOf(e, 1).refuel.odo, recOf(e, 2).refuel.odo], [1290, 1240], '2 ... the same litres: by the time');

    // the wrong litres; the day alone; no date; nothing to go by
    await begin();
    await two();
    const no = async (p1) => { const x = await send(p1); return [recOf(x).refuel && recOf(x).refuel.odo, told(x).split('\n').find((l) => /аправк[аи] /.test(l) && !/^🧾/.test(l))]; };
    is(await no(fuel({}, { litres: 45, sum: 8932.5 })), [null, 'Заправка ещё не пришла с машины: привяжу сам'], '2 other litres than any refuel: none');
    is(await no(fuel({ time: '23:10' })), [null, 'Заправка ещё не пришла с машины: привяжу сам'], '2 another time: none');
    is(await no(fuel({ date: '2026-10-02' })), [null, 'Такой заправки в журнале нет'], '2 a receipt over 30 days old: no promise');
    const later = index().papers.length;
    is((await no(fuel({ time: null }, { litres: 28.4, sum: 5637.4 })))[0], 1000, '2 a day without a time: by the litres, the nearest');
    is((await no(fuel({ date: null })))[0], 1240, '2 no date at all: the newest refuel with such litres');
    is(index().papers.length, later + 2, '2 ... each a record');
    await begin();
    await two();
    NOW += 15 * DAY;
    is(await no(fuel({ date: null })), [null, 'Заправка ещё не пришла с машины: привяжу сам'], '2 ... not one two weeks old');
    is((await no(fuel({ total: null }, { litres: null, sum: null })))[0], 1240, '2 the price of a litre alone: by the time');
    is((await no(fuel({ date: null, total: null }, { litres: null, sum: null }))), [null, 'Такой заправки в журнале нет'], '2 ... without a time it says nothing');

    // a reply to the refuel's message: no questions
    await begin();
    await two();
    const q = await send(fuel({ date: '2026-11-01', total: 9528 }, { litres: 48, sum: 9528 }), reTo(A));
    is([recOf(q).refuel.odo, told(q).split('\n')[2]], [1000, 'Цена записана к заправке 16.12 15:25'], '2 a photo as a reply to a refuel\'s message: that one');
    const q2 = await send(fuel({}, { litres: 28, per_litre: 190, sum: 5320 }), reTo(A));
    is([recOf(q).refuel, recOf(q2).refuel.odo, prices().map((x) => x.value)], [null, 1000, [190]], '2 ... another one after it takes its place');
    const n1 = await say('5000', 'fuel-' + CAR + '-' + B + '-1'), q3 = await send(fuel({ date: null }, { litres: 60, sum: 11910 }), { re: 'price-' + n1 });
    is([recOf(q3).refuel.odo, prices().find((x) => x.odo === 1240).value], [1240, 198.5], '2 ... to the answer to a price: that refuel');
    const q4 = await send(fuel({ date: null }, { litres: 60, sum: 11910 }), { re: 'fuel-' + CAR + '-nothing-1' });
    is(recOf(q4).refuel, null, '2 ... to a message not known: by the paper');

    // the car's clock in another zone: 17:20 on the receipt is 16:20 here
    await begin();
    await first();
    await drive(B, T0 - 2 * HOUR, [35, 34], [1240, 1250], { tz: 120 });
    await sweep();
    const z = await send(fuel({ time: '17:50' }));
    is([!!recOf(z).refuel, told(z).split('\n')[2]], [true, 'Цена записана к заправке 16.12 17:25'], '2 abroad: by the clock of that trip');

    // the clock of the till an hour ahead: it could be the next refuel's, till the next trip is here
    await begin();
    await two();
    const h = await send(fuel({ time: '18:20' }));
    const wait = recOf(h).refuel;
    await drive(C1, T0 + HOUR, [34, 33], [1250, 1260]);
    await sweep(2 * HOUR);
    is([wait, recOf(h).refuel.odo, prices().length, queue(/^paper-/).length], [null, 1240, 1, 1], '2 a receipt an hour later than the refuel: taken for its own once a trip after it had none');
    await checkLate();
    await checkSecond();
}

const by = (list) => list.map((n) => (recOf(n).refuel ? recOf(n).refuel.odo : null)), priced = () => prices().map((p) => [p.odo, p.value, !!p.doc]);
const litres = (date, time, l, per) => fuel({ date, time, total: Math.round(l * per * 100) / 100 }, { litres: l, per_litre: per, sum: Math.round(l * per * 100) / 100 });

/** The trips come late: all at once, three counted a sweep, those of the last day first; one before the pump may still be on its way. */
async function checkLate() {
    await begin({}, { reportBatch: 3 });
    const T = [[18, 1900], [19, 1040], [19, 1110], [19, 1750], [19, 1810], [20, 1650], [20, 1710]].map(([d, hm], i) => '202612' + d + '-' + hm + '-ppl00' + i);
    NOW = at(18, 19, 10);
    await drive(T[0], at(18, 19, 5), [46, 44], [10000, 10030]);
    await sweep();
    const got = [];
    for (const [d, h, m, l, per] of [[19, 11, 5, 38.5, 199], [19, 18, 1, 40.2, 215], [20, 17, 1, 37.1, 189]]) { NOW = at(d, h, m + 1); got.push(await send(litres('2026-12-' + d, h + ':0' + m, l, per))); }
    NOW = at(20, 19, 30);
    const day = [[at(19, 11), [44, 10], [10030, 10350]], [at(19, 11, 15), [48, 14], [10350, 10680]], [at(19, 17, 55), [14, 8], [10680, 10740]], [at(19, 18, 15), [48, 46], [10740, 10790]], [at(20, 16, 55), [46, 12], [10790, 11160]], [at(20, 17, 15), [49, 30], [11160, 11370]]];
    for (let i = 0; i < day.length; i++) await drive(T[i + 1], day[i][0], day[i][1], day[i][2]);
    await sweep();
    const early = by(got);
    await sweep();
    is([early, by(got), priced()], [[null, null, null], [10350, 10740, 11160], [[10350, 199, true], [10740, 215, true], [11160, 189, true]]], '2 a weekend without a connection, the trips all at once: no receipt is put to a refuel before every trip before it is counted');
    ok(/\nПо чеку: 40,20 л, 8 643 дин \(215 дин\/л\)\n/.test(fuelMsg(T[4])) && /38,50 л/.test(fuelMsg(T[2])) && /37,10 л/.test(fuelMsg(T[6])), '2 ... each message with its own receipt', [T[2], T[4], T[6]].map(fuelMsg));

    // 20 km before the pump are not here: they may come within 6 hours, and the refuel's message waits for them too
    await begin();
    await first();
    await drive(B, T0 - HOUR, [35, 34], [1260, 1270]);
    await sweep();
    const n = await send(fuel()), was = by([n]), said = told(n).split('\n')[2];
    await sweep(6 * HOUR);
    is([was, said, by([n]), /По чеку: 26,40 л/.test(fuelMsg(B))], [[null], 'Заправка ещё не пришла с машины: привяжу сам', [1260], true], '2 kilometres missing before the pump: the receipt waits as long as the refuel\'s message');
    // told, with its receipt; then a trip before it comes without its end, which is counted hours later
    await begin();
    await two();
    const c = await send(fuel()), was2 = by([c]);
    await drive('20261216-0700-ppe005', T0 - 6 * HOUR, [32, 30], [880, 900], { open: true });
    await sweep();
    await send(fuel({ total: 5359.2 }, { per_litre: 203, sum: 5359.2 }), { of: c, note: 'цена 203' });
    is([was2, by([c]), priced()], [[1240], [1240], [[1240, 203, true]]], '2 a correction while a trip before the refuel is not counted yet: the receipt keeps the refuel it had');
    // over 30 days old: no sweep would try it again
    await begin();
    await first();
    NOW = T0 + 40 * DAY;
    await drive(B, T0 - HOUR, [35, 34], [1260, 1270]);
    await sweep();
    is(by([await send(fuel())]), [1260], '2 ... one that no sweep would try again does not wait');
}

/** Two refuels in one trip; a receipt without a date twice; a reply to the wrong message. */
async function checkSecond() {
    await begin();
    await first();
    NOW = T0 + 4 * HOUR;
    await drive(B, T0 + 3 * HOUR, [[0, 10], [20, 46], [40, 34], [60, 22], [75, 8], [80, 45], [100, 40]], [1240, 1640], { min: 120 });
    await sweep();
    const a = await send(litres('2026-12-16', '19:48', 39.6, 199)), b = await send(litres('2026-12-16', '20:47', 37.4, 232)), p = priced();
    ok(p.length === 2 && p[0][0] < p[1][0] && p[0][1] === 199 && p[1][1] === 232 && by([a])[0] === p[0][0] && !/уже есть/.test(told(b)), '2 two refuels in one trip an hour apart: each receipt to the one of its own time, whatever the gauge said', [p, by([a, b]), told(b)]);

    await weeks();
    await say('7600', reTo(week(8)).re);
    const u = await send(litres(null, null, 39.8, 205.5)), u2 = await send(litres(null, null, 39.8, 205.5));
    is([by([u, u2]), priced(), told(u2).split('\n')[2]], [[1700, null], [[1350, 7600, false], [1700, 205.5, true]], 'У этой заправки уже есть другой чек. Когда с машины придёт следующая, проверю и её'],
        '2 a receipt without a date sent twice: the second one takes no older refuel, and the typed price there stays');
    is((await one(u2)).fuel.waiting, true, '2 ... the page says that it is still looked after');
    NOW = at(22, 7, 57);
    const real = await send(litres('2026-12-22', '07:55', 40.3, 231));
    NOW = at(22, 9);
    await weekly(22, 3);
    await sweep();
    is([by([u2, real]), priced().pop()], [[null, 2050], [2050, 231, true]], '2 ... nor the next refuel, when a receipt with its date is there for that');
    // one day, two refuels, a price typed for the first; a receipt without a time, twice
    await begin();
    await two();
    await say('5600', reTo(A).re);
    const day = await send(litres('2026-12-16', null, 22, 200)), day2 = await send(litres('2026-12-16', null, 22, 200));
    is([by([day, day2]), priced(), told(day2).split('\n')[2]], [[1240, null], [[1000, 5600, false], [1240, 200, true]], 'У этой заправки уже есть другой чек'], '2 a receipt without a time sent twice: the second one takes no refuel whose litres fit worse');
    // from the pump, its date not readable: the refuel before has its receipt, an older one is free
    await weeks();
    await send(litres('2026-12-15', '07:55', 39.8, 205));
    NOW = at(21, 7, 57);
    const v = await send(litres(null, null, 40.1, 210)), none = by([v]);
    NOW = at(21, 9);
    await weekly(21, 3);
    await sweep();
    is([none, by([v]), priced()], [[null], [2050], [[1700, 205, true], [2050, 210, true]]], '2 ... one from the pump finds its own refuel when that comes');

    // the wrong bubble, then his words; the right one with a misread date, then only the price
    await weeks();
    const w = await send(litres('2026-12-15', '07:55', 39.8, 205), reTo(week(8))), wrong = by([w]), c = await send(litres('2026-12-15', '07:55', 39.8, 205), { of: w, note: 'это заправка 15 декабря' });
    is([wrong, by([w]), priced(), told(c).split('\n')[2]], [[1350], [1700], [[1700, 205, true]], 'Цена записана к заправке 15.12 08:00'], '2 a reply to the wrong refuel\'s message: a correction moves it to the refuel of its own day');
    await weeks();
    const m = await send(litres('2026-10-08', '07:55', 39.8, 205), reTo(week(8)));
    await send(litres('2026-10-08', '07:55', 39.8, 203), { of: m, note: 'цена 203' });
    is([by([m]), priced()], [[1350], [[1350, 203, true]]], '2 ... a date that fits no refuel leaves it where he put it');
}

/* ======================= 3. the price ======================= */

async function checkPrice() {
    const idB = 'fuel-' + CAR + '-' + B + '-1';
    await begin();
    await two();
    // typed first, then the receipt: the later one, and back when it goes
    const n1 = await say('5000', idB), n = await send(fuel());
    let p = prices();
    is([p.length, p[0].value, p[0].doc, p[0].typed.n, p[0].typed.value], [1, 198.5, n + '-1', n1, 5000], '3 a receipt after a typed price: the receipt\'s');
    ok(/Цена записана к заправке/.test(told(n)), '3 ... said so', told(n));
    // typed after it: his own again, and the receipt leaves it alone
    const n2 = await say('5100', idB);
    await sweep();
    p = prices();
    is([p.length, p[0].n, p[0].value, 'doc' in p[0]], [1, n2, 5100, false], '3 a price typed after the receipt: his');
    ok(/^Записал: 5 100 дин за ≈25 л/.test(told('price-' + n2)), '3 ... answered as ever', told('price-' + n2));
    // a correction of the receipt is later still
    const c = await send(fuel({ total: 5306.4 }, { per_litre: 201, sum: 5306.4 }), { of: n, note: 'цена 201' });
    p = prices();
    is([told(c).split('\n').slice(1, 3), p.length, p[0].value, p[0].typed.n, recOf(n).last, recOf(n).files, recOf(n).note, index().papers.length], [['26,40 л × 201 дин/л = 5 306 дин', 'Цена записана к заправке 16.12 17:25'], 1, 201, n2, c, [n + '-1.jpg'], null, 1], '3 a correction: the same record, the new price');
    // deleted by the bot: the typed price is back
    const d = job({ of: c === n ? null : n, del: true });
    await look();
    p = prices();
    is([told(d), p.length, p[0].n, index().papers.length, index().gone, pages(), seen()], ['Удалил', 1, n2, 0, [n], [], { v: 1, seen: d, gone: [n] }], '3 «удали»: the record, its photo and its price go, the typed one is back');
    const late = await send(fuel(), { of: n, note: 'ещё раз' });
    is([told(late), index().papers.length], ['Этот документ уже удалён. Если он нужен, пришлите фото ещё раз', 0], '3 a correction of what is deleted: said so');
    await again();
    const d2 = job({ of: n, del: true });
    await look();
    is([told(d2), index().gone], ['Удалил', [n]], '3 «удали» twice: the same answer');
    // the next message of a refuel does not ask for a price in three when they came from papers; a paper's currency is not his
    const s1 = await send(fuel({ currency: 'EUR', total: 40.13 }, { per_litre: 1.52, sum: 40.13 })), s2 = await say('5000', idB);
    is([told(s1).split('\n').slice(1, 3), prices()[0].cur], [['26,40 л × 1,52 €/л = 40,13 €', 'Цена записана к заправке 16.12 17:25'], 'RSD'], '3 euros on the receipt; the number he types after it is still dinars');
    ok(/^Записал: 5 000 дин/.test(told('price-' + s2)), '3 ... answered so');

    // the site's button; a correction's answer deleted when the bridge has forgotten that correction
    await begin();
    await two();
    const n3 = await send([fuel(), paper({ kind: 'road', title: 'Мойка', date: '2026-12-16', currency: 'RSD', total: 600 })], { files: ['jpg', 'jpg'] });
    is(prices().length, 1, '3 two papers of one album');
    const del = (id, h) => RC.formPost(srv, '/papers/delete', { id }, h);
    let r = await del(n3 + '-1');
    is([r.status, r.headers.location, prices().length, index().papers.map((x) => x.id), index().gone, pages().length], [303, '/papers?m=deleted', 0, [n3 + '-2'], [], 2], '3 the button takes one of them, its price goes, the photos stay');
    is([(await data('deleted')).message, (await data('x')).message], ['Удалил.', null], '3 ... the page says so');
    r = await del(n3 + '-2');
    is([r.headers.location, index().papers.length, index().gone, pages(), seen().gone], ['/papers?m=deleted', 0, [n3], [], [n3]], '3 ... the last one: the photos too, the bridge is told');
    is([(await del(n3 + '-2')).headers.location, (await del('../x')).headers.location, (await data('nopaper')).message], ['/papers?m=nopaper', '/papers?m=nopaper', 'Этого документа уже нет.'], '3 ... one that is not there');
    const n4 = await send(fuel());
    const cross = await del(n4 + '-1', { origin: 'https://evil.example', 'sec-fetch-site': 'cross-site' });
    const alone = await RC.send(srv, { method: 'POST', path: '/papers/delete', body: 'id=' + n4 + '-1', headers: { 'content-type': 'application/x-www-form-urlencoded', origin: 'http://127.0.0.1:' + srv.port } });
    ok(cross.status === 403 && alone.headers.location !== '/papers?m=deleted' && index().papers.length === 1, '3 ... not from another site, not without a login', [cross.status, alone.status, alone.headers.location]);
    const c4 = await send(fuel({ seller: 'Druga' }), { of: n4, note: 'другая' });
    jobs = jobs.filter((x) => x.n !== n4 && x.n !== c4);
    const d4 = job({ of: c4, del: true });
    await look();
    is([told(d4), index().papers.length, index().gone.slice(-1)], ['Удалил', 0, [n4]], '3 «удали» to the answer of a correction the bridge has forgotten: that paper');

    // no price: a currency we do not know, one that cannot be
    const n5 = await send(fuel({ currency: 'XXX' })), n6 = await send(fuel({ currency: null, total: 250.8 }, { litres: 26.4, per_litre: 9.5, sum: 250.8 }), { of: n5 });
    ok(/Цена литра не похожа на настоящую: к заправке не записал/.test(told(n5)) && /26,40 л × 198,50 XXX\/л/.test(told(n5)) && /Цена литра не похожа/.test(told(n6)) && !prices().length && recOf(n5).refuel.odo === 1240, '3 a price in no known currency, or that no fuel has: not taken, said so', [told(n5), told(n6)]);
    await send(fuel({ currency: null }), { of: n5 });
    is([prices()[0].cur, prices()[0].value], ['RSD', 198.5], '3 no currency on the paper: the server\'s');

    // a paper sent from the phone app (the bridge's job has `up`): filed as a photo's, and its answer says where it came from
    const run = async (o) => { await begin(); await two(); const n = await send(fuel(), o); return { n, index: JSON.stringify(index().papers), prices: JSON.stringify(prices()), said: told(n) }; };
    const photo = await run(), mine = { up: 'c'.repeat(32), u: [] }, sent = await run(mine);
    is([sent.n, sent.index, sent.prices, sent.said], [photo.n, photo.index, photo.prices, '📱 Из приложения\n' + photo.said], '3 a paper from the phone app: the same record and price as a photo\'s, its answer begins «Из приложения»');
    const fix = await send(fuel({ total: 5300 }), Object.assign({ of: sent.n, note: 'итог 5300' }, mine));
    ok(/Цена записана/.test(told(fix) || '') && told(fix).indexOf('📱') < 0 && recOf(sent.n).paper.total === 5300, '3 ... a correction of it is his own reply in the chat: no such line', told(fix));
}

/* ======================= 4. several papers, the order, how many ======================= */

async function checkMany() {
    await begin();
    await two();
    const wash = paper({ kind: 'road', title: 'Парковка', date: '2026-12-15', currency: 'RSD', total: 300, pages: [2] });
    const n = await send([fuel({ pages: [1, 3] }), wash, paper({ kind: 'other', title: 'Коврики', pages: [7] })], { files: ['jpg', 'png', 'pdf'].map(() => 'jpg'), note: 'за декабрь' });
    is([index().papers.map((x) => x.id), index().papers.map((x) => x.files.map((f) => f.split('-')[1]).join()), index().papers.map((x) => x.note)], [[n + '-1', n + '-2', n + '-3'], ['1.jpg,3.jpg', '2.jpg', '1.jpg,2.jpg,3.jpg'], ['за декабрь', 'за декабрь', 'за декабрь']], '4 three papers of one album, each with its own pages');
    const m = told(n);
    ok(m.split('\n\n').length === 4 && m.split('Не так?').length === 2 && /\n\n📄 Парковка · 15.12.2026\n/.test(m) && m.endsWith(LINK), '4 ... one message, the word of help once', m);
    const n2 = await send([wash], { of: n, note: 'только парковка' });
    is([index().papers.map((x) => [x.id, x.last])], [[[n + '-1', n2]]], '4 a correction puts one in the place of three');
    is([prices().length, pages().length], [0, 3], '4 ... the receipt\'s price went with it');

    // a photo that waits for money does not hold the others up
    const old = job({ state: 'new', why: 'money', result: null, done: null });
    const n3 = await send(wash), bad = job({ state: 'failed', why: 'nothing', result: null }), n4 = await send(wash);
    is([!!told(n3), !!told(n4), index().seen, index().done, seen().seen], [true, true, n2, [n3, n4], n2], '4 a photo still waiting: the newer ones are done, the bridge is told how far without a gap');
    await sweep(); await again(); await look();
    is([index().papers.length, queue(/^paper-/).length], [3, 4], '4 ... and not done again');
    Object.assign(jobs.find((j) => j.n === old), { state: 'read', result: [fuel()], done: NOW });
    out('papers.json', { v: 1, spent: {}, papers: jobs });
    await look();
    is([!!told(old), index().seen, index().done, seen().seen, bad < n4, prices().length], [true, n4, [], n4, true, 1], '4 ... at last it is read: all is done');

    // one that cannot be done now
    const n5 = job({ result: [fuel()] }), pg = file('tg', 'out', 'papers', n5 + '-1.jpg');
    fs.chmodSync(pg, 0);
    const n6 = await send(wash);
    is([told(n5), !!told(n6), index().seen, index().done], [undefined, true, n4, [n6]], '4 a page that cannot be read now: that photo waits, the next one does not');
    await look();
    is(told(n5), undefined, '4 ... not tried every few seconds');
    fs.chmodSync(pg, 0o600);
    await sweep();
    is([!!told(n5), index().seen, recOf(n5).files.length], [true, n6, 1], '4 ... the next sweep does it');
    fs.rmSync(file('tg', 'out', 'papers', n5 + '-1.jpg'));
    const n7 = job({ result: [wash] });
    fs.rmSync(file('tg', 'out', 'papers', n7 + '-1.jpg'));
    await look();
    is([!!told(n7), recOf(n7).files], [true, []], '4 a photo that is gone: the record without it');

    // the newest 2000 records
    await srv.close();
    const ix = index(), many = Array.from({ length: Papers.KEEP }, (v, i) => ({ id: (i + 1) + '-1', n: i + 1, k: 1, last: i + 1, car: CAR, at: T0 - 90 * DAY, note: null, files: [(i + 1) + '-1.jpg'], paper: wash, re: null, refuel: null }));
    fs.writeFileSync(file('papers', 'index.json'), JSON.stringify(Object.assign(ix, { papers: many })));
    fs.writeFileSync(file('papers', 'files', '1-1.jpg'), JPG);
    fs.writeFileSync(file('papers', 'files', '2-1.jpg'), JPG);
    await start();
    const n8 = await send(wash);
    is([index().papers.length, index().papers[0].id, !!recOf(n8), index().gone, exists(file('papers', 'files', '1-1.jpg')), exists(file('papers', 'files', '2-1.jpg'))], [Papers.KEEP, '2-1', true, [1], false, true], '4 the oldest record goes with its photo');
    await checkCut();
}

/** A photo or a file sent as a reply to a paper (0.41.1): its pages join that record, no second one. */
async function checkAdded() {
    await begin();
    await two();
    const work = (o) => paper(Object.assign({ kind: 'service', title: 'Заказ-наряд', date: '2026-12-15', currency: 'RSD', total: 9000 }, o || {}));
    /** The job of a reply with files, as the bridge writes it: named after the paper, counted on. */
    const add = (n, from, exts, result, o) => {
        const l = exts.map((ext, i) => {
            const name = n + '-' + (from + i) + '.' + ext, buf = ext === 'pdf' ? PDF : JPG;
            fs.writeFileSync(file('tg', 'out', 'papers', name), buf);
            return { f: 'made-up-file-id', kind: ext === 'pdf' ? 'doc' : 'photo', mid: 90 + i, name, size: buf.length };
        });
        return job(Object.assign({ of: n, pages: l, result }, o || {}));
    };
    const n = await send(work({ pages: [1, 2] }), { files: ['jpg', 'jpg'], note: 'первый' });
    const a = add(n, 3, ['pdf'], [work({ pages: [1, 2, 3], total: 9100 })]);
    await look();
    const x = recOf(n), v = await one(n);
    is([index().papers.length, x.last, x.files, x.paper.total, x.note, pages()], [1, a, [n + '-1.jpg', n + '-2.jpg', n + '-3.pdf'], 9100, 'первый', [n + '-1.jpg', n + '-2.jpg', n + '-3.pdf']], '4 a PDF sent as a reply to a paper: one record, all its pages');
    is(v.pages.map((p) => p.pdf), [false, false, true], '4 ... the page shows the photos and the PDF');
    ok(told(a).split('\n')[0] === '📎 Добавил к тому же документу' && told(n).indexOf('📎') < 0, '4 ... the answer says that it was added', told(a));
    const c = await send(work({ pages: [1, 2, 3], total: 9200 }), { of: n, note: 'итог 9200' });
    is([recOf(n).files.length, recOf(n).last, recOf(n).paper.total, told(c).indexOf('📎')], [3, c, 9200, -1], '4 ... a text correction after it keeps them all, and says nothing of adding');
    // two of them while the receiver was away; the first could not be read: its page is not taken
    const bad = add(n, 4, ['pdf'], null, { state: 'failed', why: 'answer' });
    const b = add(n, 4, ['jpg'], [work({ pages: [1, 2, 3, 4] })]), d = add(n, 5, ['jpg'], [work({ pages: [1, 2, 3, 4, 5] }), fuel({ pages: [5] })]);
    await look();
    is([bad < b, index().papers.map((y) => [y.id, y.last, y.files.length]), pages().length, prices().map((y) => y.doc)], [true, [[n + '-1', d, 5], [n + '-2', d, 1]], 5, [n + '-2']], '4 two more at once, with a receipt among them: that is a paper of its own under the same message, with its refuel');
    await again(); await look();
    is([index().papers.length, queue(/^paper-/).length], [2, 5], '4 ... and nothing of it twice after a restart');
    const del = job({ of: n, del: true });
    await look();
    is([told(del), index().papers.length, pages()], ['Удалил', 0, []], '4 «удали» takes the added pages along');
}

/** Papers of a photo deleted on the site one by one, then a correction: the bridge has the whole photo read again. */
async function checkCut() {
    await begin();
    await two();
    const park = paper({ kind: 'road', title: 'Парковка', date: '2026-12-15', currency: 'RSD', total: 300 }), more = fuel({ total: 5306.4 }, { per_litre: 201, sum: 5306.4 });
    const n = await send([fuel(), park, park]), del = (k) => RC.formPost(srv, '/papers/delete', { id: n + '-' + k }), ids = () => index().papers.map((x) => x.id);
    await del(2);
    const c = await send([more, park, park], { of: n, note: 'цена 201' });
    is([ids(), prices().map((x) => x.value), told(c).split('📄').length], [[n + '-1', n + '-3'], [201], 2], '4 a paper deleted on the site does not come back with a correction of its photo; one just like it stays');
    await del(1);
    await again();
    const c2 = await send([more, park, park], { of: n, note: 'ещё раз' });
    is([ids(), prices().length, /🧾/.test(told(c2))], [[n + '-3'], 0, false], '4 ... after a restart neither, nor its price');
    await send([more, park], { of: n, note: 'одна' });
    is(ids(), [n + '-2'], '4 ... the one he kept is found though one just like it was deleted');
    await send(more, { of: n, note: 'только чек' });
    is(ids(), [n + '-1'], '4 ... but a correction never leaves a photo without a paper');
    // the receipt and its card slip as two papers, one deleted; read again they are one
    await begin();
    await two();
    const m = await send([fuel(), fuel(), park]);
    await RC.formPost(srv, '/papers/delete', { id: m + '-2' });
    await send([fuel(), park], { of: m, note: 'это АИ-95' });
    is([index().papers.map((x) => x.id), prices().map((x) => x.value)], [[m + '-1', m + '-2'], [198.5]], '4 ... nor takes away the receipt he kept when it comes back without its twin');
}

/* ======================= 5. crashes ======================= */

async function checkCrashes() {
    /** The process stands still for ever in the store's `name` (its nth call); then another one starts. */
    const die = async (name, nth, there) => {
        const rs = srv.hook.rs, was = rs[name];
        let i = 0;
        rs[name] = function () { return ++i === nth ? new Promise(() => {}) : was.apply(rs, arguments); };
        look();
        await until(there);
        await sleep(50);
        await start();                                                  // (the dead one is not closed: that would wait for ever, too)
        await look();
        await sweep();
    };
    const whole = (n, name) => {
        const p = prices(), m = told(n);
        is([index().papers.map((x) => x.id), p.length, p[0] && p[0].doc, queue(/^paper-/).length, index().seen, seen().seen, pages()], [[n + '-1'], 1, n + '-1', 1, n, n, [n + '-1.jpg']], name);
        ok(/Цена записана к заправке 16.12 17:25/.test(m || ''), name + ': the message', m);
    };
    const setup = async () => { await begin(); await two(); return job({ result: [fuel()] }); };
    let n = await setup();
    await die('savePapers', 1, () => pages().length);
    whole(n, '5 a crash after the photo was copied');
    n = await setup();
    await die('savePrices', 1, () => index());
    whole(n, '5 ... after the record');
    n = await setup();
    await die('enqueue', 1, () => prices().length);
    whole(n, '5 ... after the price');
    n = await setup();
    await die('savePapers', 2, () => queue(/^paper-/).length);
    whole(n, '5 ... after the message was queued');
    n = await setup();
    await look();
    const text = told(n);
    fs.unlinkSync(file('tg', 'queue', 'paper-' + n + '.json'));
    out('sent.json', { v: 1, sent: [{ id: 'paper-' + n, at: NOW, ok: true, mid: 9 }] });
    const back = async (o) => { await srv.close(); fs.writeFileSync(file('papers', 'index.json'), JSON.stringify(Object.assign(index(), o))); await start(); await look(); await sweep(); };
    await back({ seen: 0 });
    is([queue(/^paper-/).length, index().seen, index().papers.length, !!text], [0, n, 1, true], '5 ... after it was sent: not again');
    // «удали», cut short after the record went
    const d = job({ of: n, del: true });
    await die('savePrices', 1, () => index().papers.length === 0);
    is([told(d), prices().length, pages(), seen().gone], ['Удалил', 0, [], [n]], '5 «удали» cut short: its price and photo go after the restart');

    // index.json lost: the records come again from the bridge's file, old ones without a word; it cannot be read: not written over
    n = await setup();
    await look();
    queue(/^paper-/).forEach((f) => fs.unlinkSync(file('tg', 'queue', f)));
    await srv.close();
    fs.writeFileSync(file('papers', 'index.json'), '{"v":1,');
    NOW += 2 * DAY;
    await start();
    await look();
    is([index().papers.map((x) => x.id), exists(file('papers', 'index.json.bad')), queue(/^paper-/).length, prices().length, pages().length], [[n + '-1'], true, 0, 1, 1], '5 index.json broken: made again without an answer to an old photo, the broken one is kept');
    const n2 = await send(paper({ title: 'Новый' }));
    ok(!!told(n2), '5 ... the next photo has its answer');
    await srv.close();
    fs.chmodSync(file('papers', 'index.json'), 0);
    await start();
    const n3 = await send(paper({ title: 'Ещё' })), page = (await RC.get(srv, '/ui/api/papers')).status;
    const none = told(n3);
    fs.chmodSync(file('papers', 'index.json'), 0o600);
    await sweep();
    is([none, page >= 500, !!told(n3), index().papers.length], [undefined, true, true, 3], '5 index.json cannot be read now: nothing is written over it, the next sweep does the photo');

    // index.json lost, and the bridge has only the last photo: the price of the other is all that is left of it
    await weeks();
    const a = await send(litres('2026-12-08', '07:55', 39.8, 208)), b = await send(litres('2026-12-15', '07:55', 39.8, 215));
    await srv.close();
    fs.writeFileSync(file('papers', 'index.json'), '{"v":1,"seen":');
    jobs = jobs.filter((x) => x.n === b);
    out('papers.json', { v: 1, spent: {}, papers: jobs });
    await start();
    await sweep();
    is([index().papers.map((x) => x.id), priced(), prices()[0].doc], [[b + '-1'], [[1350, 208, true], [1700, 215, true]], a + '-1'], '5 index.json lost, the bridge has forgotten a photo: the price it gave stays');
    const a2 = await send(litres('2026-12-08', '07:55', 39.8, 209)), one = prices().map((x) => [x.value, x.doc]);
    await RC.formPost(srv, '/papers/delete', { id: a2 + '-1' });
    is([one, priced()], [[[209, a2 + '-1'], [215, b + '-1']], [[1350, 208, true], [1700, 215, true]]], '5 ... a new photo of that receipt takes its place, and gives it back when it goes');
    const both = await send([litres('2026-12-08', '07:55', 39.8, 210), paper({ title: 'x' })]);
    await RC.formPost(srv, '/papers/delete', { id: both + '-1' });
    await RC.formPost(srv, '/papers/delete', { id: b + '-1' });
    is(priced(), [[1350, 208, true]], '5 ... and a paper deleted on the site takes its price along as ever, one of several on a photo too');
}

/* ======================= 6. a hostile bridge ======================= */

async function checkHostile() {
    await begin();
    await two();
    const o = file('tg', 'out', 'papers.json'), quiet = async (name) => { await look(); await sweep(); ok(!index() && !queue(/^paper-/).length && !exists(file('papers')), '6 ' + name + ': nothing', queue(/^paper-/)); };
    fs.writeFileSync(file('elsewhere.json'), JSON.stringify({ v: 1, papers: [{ n: 5, at: NOW, state: 'read', of: null, result: [paper({ title: 'x' })] }] }));
    fs.symlinkSync(file('elsewhere.json'), o);
    await quiet('a link in the place of papers.json');
    fs.unlinkSync(o);
    childProcess.execFileSync('mkfifo', [o]);
    await quiet('a FIFO');
    fs.unlinkSync(o);
    fs.writeFileSync(o, '{"v":1,"papers":[' + ' '.repeat(4 * 1024 * 1024) + ']}');
    await quiet('a huge file');
    for (const bad of ['', '[]', 'null', '{"papers":{"length":1e9}}', '{"v":1,"papers":[[[]],{"n":{}},{"n":7,"at":[],"state":"read"}]}']) { fs.writeFileSync(o, bad); await quiet('no such file: ' + bad.slice(0, 20)); }
    fs.unlinkSync(o);

    // pages: names that lead elsewhere, another photo's, a link, a folder, the wrong bytes, too big
    const secret = file('secret.jpg');
    fs.writeFileSync(secret, JPG);
    const n = job({ result: [paper({ title: '<b>Чек</b> & "счёт" http://evil.example/x', seller: '<script>alert(1)</script>', pages: [1, 2, 3, 4, 5, 6, 7, 8, 9] })], note: '<img src=x onerror=alert(1)>' }), dirP = file('tg', 'out', 'papers');
    const put = (name, buf) => { fs.writeFileSync(path.join(dirP, name), buf); return { name }; };
    fs.symlinkSync(secret, path.join(dirP, n + '-2.jpg'));
    fs.mkdirSync(path.join(dirP, n + '-3.jpg'));
    childProcess.execFileSync('mkfifo', [path.join(dirP, n + '-4.jpg')]);
    jobs[0].pages = jobs[0].pages.concat({ name: n + '-2.jpg' }, { name: n + '-3.jpg' }, { name: n + '-4.jpg' }, put(n + '-5.png', JPG), put(n + '-6.pdf', Buffer.alloc(16 * 1024 * 1024, '%PDF-')), put('77-7.jpg', JPG), { name: '../../../secret.jpg' }, { name: '__proto__' });
    out('papers.json', { v: 1, spent: {}, papers: jobs });
    await look();
    is([pages(), recOf(n).files], [[n + '-1.jpg'], [n + '-1.jpg']], '6 only the plain page of that photo is taken');
    const p = await one(n), old = (await RC.get(srv, '/papers')).text;
    is([p.title, p.seller, p.note], ['<b>Чек</b> & "счёт"', '<script>alert(1)</script>', '<img src=x onerror=alert(1)>'], '6 markup is text (the page escapes it), no link');
    ok(!/<script|<img|<b>Чек/.test(old) && old.indexOf('&lt;script&gt;alert(1)&lt;/script&gt;') > 0, '6 ... the old page too', old.slice(old.indexOf('<main>'), old.indexOf('<main>') + 900));
    // our own folder swapped for a link by hand: nothing is written through it
    await srv.close();
    fs.renameSync(file('papers', 'files'), file('papers', 'was'));
    fs.symlinkSync(file('papers', 'was'), file('papers', 'files'));
    await start();
    const n2 = await send(paper({ title: 'x' }));
    is([told(n2), fs.readdirSync(file('papers', 'was')).length], [undefined, 1], '6 a link in the place of papers/files: not written through');
    // a job whose number is another's
    fs.unlinkSync(file('papers', 'files'));
    fs.renameSync(file('papers', 'was'), file('papers', 'files'));
    await sweep();
    jobs.push(Object.assign({}, jobs[1], { result: [paper({ title: 'подмена' })] }));
    out('papers.json', { v: 1, spent: {}, papers: jobs });
    await look();
    is([!!told(n2), recOf(n2).paper.title], [true, 'x'], '6 a number twice, or done already: the first');
}

/* ======================= 7. the photos' route ======================= */

async function checkRoute() {
    await begin();
    const n = await send(paper({ title: 'x' }), { files: ['jpg', 'pdf'] }), url = '/ui/papers/' + n + '-1.jpg';
    let r = await RC.send(srv, { path: url });
    ok(r.status !== 200 && r.buf.indexOf('JFIF') < 0 && /login/.test(String(r.headers.location) + r.text), '7 no session: no photo', r.status + ' ' + r.headers.location);
    r = await RC.get(srv, url);
    const h = r.headers;
    is([r.status, r.buf.equals(JPG), h['content-type'], h['content-length'], h['x-content-type-options'], h['cache-control'], h['content-security-policy'], h['content-disposition'], h['x-frame-options']],
        [200, true, 'image/jpeg', String(JPG.length), 'nosniff', 'private, max-age=86400', "default-src 'none'; sandbox", undefined, 'DENY'], '7 a photo and its headers');
    r = await RC.get(srv, '/ui/papers/' + n + '-2.pdf');
    is([r.status, r.buf.equals(PDF), r.headers['content-type'], r.headers['content-disposition']], [200, true, 'application/pdf', 'attachment; filename="' + n + '-2.pdf"'], '7 a PDF is only for saving');
    r = await RC.get(srv, url, { method: 'HEAD' });
    is([r.status, r.buf.length, r.headers['content-length']], [200, 0, String(JPG.length)], '7 HEAD');
    fs.writeFileSync(file('papers', 'files', 'x.svg'), '<svg/>');
    fs.symlinkSync(file('papers', 'index.json'), file('papers', 'files', '9-1.jpg'));
    fs.mkdirSync(file('papers', 'files', '8-1.jpg'));
    const bad = ['5-1.jpg', '9-1.jpg', '8-1.jpg', 'x.svg', 'index.json', '..%2findex.json', '%2e%2e%2findex.json', n + '-1.jpg%00', n + '-1.JPG', n + '-1.jpg%0a', '..%5cindex.json', '%'], got = [];
    for (const b of bad) { const x = await RC.get(srv, '/ui/papers/' + b); got.push(x.status); if (/"papers"/.test(x.text)) got.push('leak ' + b); }
    ok(got.length === bad.length && got.every((s) => s === 404 || s === 400), '7 any other name: 404', got.join());
    is([(await RC.get(srv, '/ui/papers')).headers.location || (await RC.get(srv, '/ui/papers')).status, (await RC.formPost(srv, url, {})).status], [503, 405], '7 the folder is no page, a POST is refused');
    is((await RC.get(srv, '/ui/papers/' + n + '-1.jpg/x')).status, 404, '7 nothing under a photo');
}

/* ======================= 8. «Документы» ======================= */

async function checkPage() {
    await begin();
    is(await data(), { state: { on: true, why: null, month: '1,24 $ из 10 $', seen: true }, totals: [], papers: [], message: null }, '8 none yet');
    await two();
    const work = {
        kind: 'service', title: 'Заказ-наряд', date: '2026-11-12', seller: 'Servis Primer', currency: 'RSD', total: 41300, odometer_km: 700, services: ['brake_pads'],
        items: [{ name: 'колодки передние', orig: 'Pločice prednje', type: 'part', qty: 2, sum: 9000.4 }, { name: 'работа', type: 'work', qty: 1, sum: 4000 }], next_service: { km: 57310, date: null }
    };
    const f = await send(fuel()), s = await send([paper(work), paper({ kind: 'service', title: 'Диагностика', date: '2026-03-01', currency: 'EUR', total: 45.5 }), paper({ kind: 'service', title: 'Диагностика', date: '2026-02-01', currency: 'EUR', total: 60 })], { note: 'сделали тормоза' });
    const i = await send([paper({ kind: 'insurance', title: 'Полис', date: '2025-05-05', currency: 'EUR', total: 300 }), paper({ kind: 'other', title: null, total: 100 }), paper({ kind: 'road', date: '2025-05-04', title: 'Штраф' })]);
    const d = await data();
    is(d.papers.map((p) => p.id), [i + '-2', f + '-1', s + '-1', s + '-2', s + '-3', i + '-1', i + '-3'], '8 the newest first, one without a date by the day it was sent');
    is(d.totals, [
        { year: 2026, rows: [{ kind: 'fuel', label: 'Заправка', sums: ['5 240 дин'], n: 1 }, { kind: 'service', label: 'Сервис', sums: ['41 300 дин', '105,50 €'], n: 3 }, { kind: 'other', label: 'Другое', sums: ['100 дин'], n: 1 }] },
        { year: 2025, rows: [{ kind: 'insurance', label: 'Страховка и регистрация', sums: ['300 €'], n: 1 }, { kind: 'road', label: 'Дороги, парковка, штрафы', sums: [], n: 1 }] }
    ], '8 the sums by year, kind and currency');
    is(d.papers[2], {
        id: s + '-1', car: CAR, kind: 'service', label: 'Сервис', title: 'Заказ-наряд', dateText: '12.11.2026', time: null, sentText: '16.12.2026 18:31', seller: 'Servis Primer', total: '41 300 дин', odo: '700 км', odoEst: false, fuel: null,
        items: [{ name: 'колодки передние', orig: 'Pločice prednje', type: 'part', qty: '2', sum: '9 000 дин' }, { name: 'работа', orig: null, type: 'work', qty: null, sum: '4 000 дин' }],
        services: ['тормозные колодки'], next: '57 310 км', note: 'сделали тормоза', warn: [], pages: [{ href: '/ui/papers/' + s + '-1.jpg', pdf: false }]
    }, '8 a paper as the page gets it');
    is([d.papers[0].title, d.papers[0].dateText, d.papers[0].label, d.papers[1].odo, d.papers[1].odoEst, d.papers[1].time], [null, null, 'Другое', '1 240 км', true, '17:20'], '8 what is not known is null, the mileage of a receipt is by the trips');
    const old = (await RC.get(srv, '/papers')).text, main = old.slice(old.indexOf('<h1>'));
    ok(/<h2>2026<\/h2>/.test(main) && main.indexOf('41 300 дин + 105,50 €') > 0 && main.split(/<details><summary>Удалить<\/summary><p>Удалить этот документ\? Вернуть будет нельзя\.<\/p><form method="post" action="\/papers\/delete">/).length === 8 && main.split('action="/papers/delete"').length === 8 && main.indexOf('href="/ui/papers/' + f + '-1.jpg"') > 0 && main.indexOf('16.12.2026 17:20 · Чек') < 0 && /Заправка: 16\.12 17:25/.test(main) && main.indexOf('name="_csrf"') > 0 &&
        /<a href="\/car">Состояние<\/a><a href="\/papers">Документы<\/a>/.test(old) && main.indexOf('Чтение фото: работает. За месяц 1,24 $ из 10 $.') > 0, '8 the old page: the same, a button each, which asks first', main.slice(0, 1200));

    // the new page on the same path, when it is built
    await srv.close();
    fs.mkdirSync(file('dist'));
    fs.writeFileSync(file('dist', 'index.html'), '<!doctype html><title>new look</title>');
    await start({ RECV_WEB_DIR: file('dist') });
    const at = async (p) => { const r = await RC.get(srv, p); return r.headers.location || (/new look/.test(r.text) ? 'new' : /<h1>Документы/.test(r.text) ? 'old' : r.headers['content-type']); };
    is([await at('/papers'), await at('/papers?m=deleted'), await at('/ui/papers'), await at('/ui/papers/' + f + '-1.jpg'), await at('/papers?old=1')], ['new', 'new', '/papers', 'image/jpeg', 'old'], '8 the new page is there when it is built');
    await again();

    const state = async (st) => { if (st) out('status.json', st); else fs.unlinkSync(file('tg', 'out', 'status.json')); const x = (await data()).state; return [x.on, x.why, x.month, x.seen]; };
    const why = (w, on) => ({ on: true, at: NOW, papers: { on: on !== false, why: w, month_usd: 10.004, limit_usd: 10, month_n: 1 } });
    is([await state(why('no_key', false)), await state(why('key')), await state(why('model')), await state(why('money')), await state(why('limit')), await state(why('<b>'))], [
        [false, 'не задан ключ Claude (RECV_CLAUDE_KEY)', null, true], [true, 'ключ Claude не подошёл, проверьте RECV_CLAUDE_KEY на сервере', '10 $ из 10 $', true], [true, 'модель Claude недоступна этому ключу', '10 $ из 10 $', true],
        [true, 'на счёте Claude кончились деньги или упёрлись в лимит', '10 $ из 10 $', true], [true, 'лимит на этот месяц исчерпан (RECV_CLAUDE_USD)', '10 $ из 10 $', true], [true, null, '10 $ из 10 $', true]
    ], '8 why no photos are read');
    is([await state({ on: true, at: NOW }), await state({ on: false, why: 'no_token', at: NOW, papers: { on: true, why: null, month_usd: 'x', limit_usd: 10 } }), await state({ on: true, at: NOW, papers: { on: true, why: null, month_usd: -1, limit_usd: {} } }), await state(null)],
        [[false, null, null, true], [false, 'Telegram выключен', null, true], [true, null, null, true], [false, null, null, false]], '8 ... an older bridge, Telegram off, numbers that are none, no bridge at all');
    const quiet = 'мост Telegram не отвечает';
    is([await state(Object.assign(why(null), { at: NOW - 14 * MIN })), await state(Object.assign(why(null), { at: NOW - 3 * DAY })), await state(Object.assign(why('key'), { at: undefined })), await state({ on: false, at: NOW - 3 * DAY })],
        [[true, null, '10 $ из 10 $', true], [true, quiet, '10 $ из 10 $', true], [true, quiet, '10 $ из 10 $', true], [false, 'Telegram выключен', null, true]], '8 ... the bridge said nothing for 15 minutes: not «читаю фото»');
    out('status.json', Object.assign(why(null), { at: NOW - 3 * DAY }));
    ok((await RC.get(srv, '/papers')).text.indexOf('Чтение фото: мост Telegram не отвечает. За месяц 10 $ из 10 $. Подробности на странице <a href="/tg">Telegram</a>.') > 0, '8 ... on the old page too, with the way to «Telegram»');
    // (the new page is not run here: what its source must say)
    const src = fs.readFileSync(path.join(ROOT, 'server', 'web', 'src', 'pages', 'papers.tsx'), 'utf8'), steps = src.slice(src.indexOf('const steps'), src.indexOf('if (bind)'));
    ok(/Billing пополните баланс \(от 5 \$\)[\s\S]*Create key\)\. Scope — одно рабочее пространство, не Organization[\s\S]*RECV_CLAUDE_KEY=…[\s\S]*docker compose up -d/.test(steps), '8 the steps on the new page name the balance and the scope of the key', steps);
    ok(/\.why\?\.includes\('RECV_CLAUDE_KEY'\) && <span[^>]*>Чтобы читать новые, задайте RECV_CLAUDE_KEY/.test(src) && src.split('Чтобы читать новые').length === 2, '8 ... and it asks for the key only when that is what is missing');
    out('status.json', why('money'));
    out('sent.json', { v: 1, sent: [{ id: 'paper-' + f, at: NOW, ok: true, mid: 9 }] });
    const tg = (await RC.get(srv, '/ui/api/tg')).json;
    is([tg.papers, tg.sent[0].kind], [{ on: true, why: 'на счёте Claude кончились деньги или упёрлись в лимит', month: '10 $ из 10 $', seen: true }, 'paper'], '8 «Telegram» has the state, and what the message was');
    ok(/<td>документ<\/td>/.test((await RC.get(srv, '/tg')).text), '8 ... the old page too');

    // two cars: the one of the refuel, else the one that drove last; no car yet: the first that comes
    await drive('20261216-1200-pp0009', T0 + HOUR, [30, 29], [500, 510], { car: CAR2 });
    await sweep(HOUR + MIN);
    const a = await send(paper({ title: 'Полис' })), b = await send(fuel({ time: '15:20' }, { litres: 27.6, sum: 5478.6 }));
    is([recOf(a).car, recOf(b).car, told(b).split('\n')[0]], [CAR2, CAR, '🧾 ' + CAR + ' · Чек с заправки · 16.12 15:20 · Pumpa Proba'], '8 two cars: a receipt is of the car of its refuel, another paper of the one that drove last');
    await begin();
    const c = await send(paper({ title: 'Полис' }));
    const before = recOf(c).car;
    await two();
    is([before, recOf(c).car, (await one(c)).car], [null, CAR, CAR], '8 a paper before the first trip: the first car');
}

/* ======================= 9. «Обслуживание» ======================= */

async function checkService() {
    await begin();
    await two();
    const s = (o) => paper(Object.assign({ kind: 'service', title: 'Заказ-наряд', currency: 'RSD', total: 100 }, o)), service = async () => (await RC.get(srv, '/ui/api/car')).json.service;
    is(await service(), null, '9 no papers: no section');
    await send(paper({ kind: 'insurance', title: 'Полис', date: '2026-12-01' }));
    is(await service(), null, '9 ... none with a work on it either');
    await send([s({ date: '2026-05-10', odometer_km: 800, services: ['oil', 'oil_filter'], next_service: { km: 1100, date: '2027-05-10' } }), s({ date: '2025-05-10', odometer_km: 500, services: ['oil', 'air_filter'] }), s({ date: '2026-12-16', total: 200, services: ['brake_pads'] })]);
    const d = await service();
    is(d.oil, { dateText: '10.05.2026', odo: '800 км', ago: '450 км и 7 мес. назад', next: '1 100 км или 10.05.2027', left: '−150 км', leftDays: 145, est: false }, '9 the newest oil change: how long ago, how far, overdue');
    const none = { next: null, left: null, leftDays: null };
    is(d.last, [
        Object.assign({ label: 'тормозные колодки', dateText: '16.12.2026', odo: '≈900 км', ago: '350 км назад' }, none),
        Object.assign({ label: 'масляный фильтр', dateText: '10.05.2026', odo: '800 км', ago: '450 км и 7 мес. назад' }, none),
        Object.assign({ label: 'воздушный фильтр', dateText: '10.05.2025', odo: '500 км', ago: '750 км и 19 мес. назад' }, none)
    ], '9 the last of each other work, the newest first; a mileage the paper does not have by the trips; the term of an oil service is the oil\'s alone');
    let old = (await RC.get(srv, '/car')).text;
    ok(old.indexOf('Следующая замена масла: 1 100 км или 10.05.2027 <span class="warn">⚠ пройдено лишних 150 км</span>') > 0 && old.indexOf('<td>тормозные колодки</td><td>350 км назад</td><td>16.12.2026</td><td>≈900 км</td>') > 0 && old.indexOf('<td>масляный фильтр</td>') > 0, '9 the old page; what was done along with the oil does not say its term again', old.slice(old.indexOf('Обслуживание') - 10, old.indexOf('Обслуживание') + 900));
    // a newer paper with a mileage of another car, or misread
    const n = await send(s({ date: '2026-12-16', odometer_km: 112400, services: ['oil'], next_service: { km: 9000, date: null } }));
    ok(/Пробег на бумаге не похож на машину: тогда было ≈900 км/.test(told(n)), '9 a mileage that is not the car\'s: said so', told(n));
    is([(await one(n)).warn, (await one(n)).odo], [['Пробег на бумаге не похож на машину: тогда было ≈900 км'], '112 400 км'], '9 ... on the page, with what the paper has');
    const o = (await service()).oil;
    is([o.odo, o.est, o.ago, o.next, o.left], ['900 км', true, '350 км назад', '9 000 км', '7 750 км'], '9 ... the section goes by the trips');
    old = (await RC.get(srv, '/car')).text;
    ok(old.indexOf('Следующая замена масла: 9 000 км, осталось 7 750 км') > 0, '9 ... how far it is to the next');
    const near = await send(s({ date: '2026-12-10', odometer_km: 2200, services: ['wipers'] }));
    is((await one(near)).warn, [], '9 300 km and 200 a day from the nearest trip: may be');
    const far = await send(s({ date: '2026-11-01', services: ['tyres'] }));
    is([(await one(far)).odo, (await service()).last.find((x) => x.label === 'новые шины').odo], [null, null], '9 no trip near it: no mileage');
    await checkTerm(s, service);
}

/** A paper without a date; a term by the date; the next term of the other works. s: a work order, service: «Обслуживание» of the API. */
async function checkTerm(s, service) {
    const html = async () => { const x = (await RC.get(srv, '/car')).text; return x.slice(x.indexOf('<h2>Обслуживание')); };
    await begin();
    await two();
    // the real last change, then old papers whose dates cannot be read
    await send(s({ date: '2026-10-01', odometer_km: 900, services: ['oil'], next_service: { km: 15900, date: null } }));
    const was = (await service()).oil;
    await send([s({ date: null, services: ['oil', 'brake_fluid'] }), s({ date: null, odometer_km: 400, services: ['coolant'], next_service: { km: null, date: '2026-12-16' } })]);
    const d = await service(), label = (l) => d.last.find((x) => x.label === l), none = { next: null, left: null, leftDays: null };
    is([was.dateText, was.left, d.oil], ['01.10.2026', '14 650 км', was], '9 a paper without a date does not take the place of one that has it');
    is([label('тормозная жидкость'), label('антифриз')], [Object.assign({ label: 'тормозная жидкость', dateText: null, odo: null, ago: 'дата не видна' }, none), { label: 'антифриз', dateText: null, odo: '400 км', ago: '850 км назад', next: '16.12.2026', left: null, leftDays: 0 }],
        '9 ... nor is it of the day it was sent: no date, only the kilometres when it has them');
    const h = await html();
    ok(h.indexOf('<td>тормозная жидкость</td><td>дата не видна</td><td>—</td><td>—</td>') > 0 && h.indexOf('<td>антифриз<br><span class="muted">Следующее ТО: 16.12.2026, срок сегодня</span></td><td>850 км назад</td><td>—</td>') > 0 && !/сегодня<\/td>/.test(h), '9 ... the old page too', h.slice(0, 900));

    // overdue by the date, with the kilometres left and without them; a term still to come
    const oil = async (next, date) => { await begin(); await two(); await send(s({ date: date || '2026-10-01', services: ['oil'], next_service: next })); const x = (await service()).oil; return [x.left, x.leftDays, (/<p>(Следующая замена.*?)<\/p>/.exec(await html()) || [])[1]]; };
    is([await oil({ km: 15900, date: '2026-12-01' }), await oil({ km: null, date: '2026-12-15' }), await oil({ km: 15900, date: '2026-12-18' }), await oil({ km: null, date: '2027-01-06' }), await oil({ km: 1000, date: '2026-12-01' })], [
        ['14 650 км', -15, 'Следующая замена масла: 15 900 км или 01.12.2026 <span class="warn">⚠ срок прошёл 15 дней назад</span>'], [null, -1, 'Следующая замена масла: 15.12.2026 <span class="warn">⚠ срок прошёл 1 день назад</span>'],
        ['14 650 км', 2, 'Следующая замена масла: 15 900 км или 18.12.2026, осталось 14 650 км и 2 дня'], [null, 21, 'Следующая замена масла: 06.01.2027, осталось 21 день'],
        ['−250 км', -15, 'Следующая замена масла: 1 000 км или 01.12.2026 <span class="warn">⚠ пройдено лишних 250 км</span>']
    ], '9 the term by the date: how many days are left, or since when it is over');

    // another work with a term of its own
    await send(s({ date: '2026-11-01', services: ['brake_fluid'], next_service: { km: 20000, date: '2026-12-10' } }));
    const b = (await service()).last[0];
    is([b.label, b.next, b.left, b.leftDays], ['тормозная жидкость', '20 000 км или 10.12.2026', '18 750 км', -6], '9 the next term of another work than the oil, on a paper of its own');
    ok((await html()).indexOf('<td>тормозная жидкость<br><span class="muted">Следующее ТО: 20 000 км или 10.12.2026 <span class="warn">⚠ срок прошёл 6 дней назад</span></span></td>') > 0, '9 ... on the old page', await html());

    // a big service, then the next one in time, with the oil and its filter only
    await begin();
    await two();
    await send([s({ date: '2025-12-10', odometer_km: 400, services: ['oil', 'oil_filter', 'cabin_filter', 'spark_plugs'], next_service: { km: 1000, date: '2026-12-10' } }), s({ date: '2026-12-05', odometer_km: 890, services: ['oil', 'oil_filter'], next_service: { km: 15890, date: '2027-12-05' } })]);
    const y = await service();
    is([y.oil.next, y.last.map((x) => [x.label, x.next, x.left])], ['15 890 км или 05.12.2027', [['масляный фильтр', null, null], ['фильтр салона', null, null], ['свечи', null, null]]], '9 a service that was done in time leaves no old term with what was not repeated');
    ok(!/warn/.test(await html()), '9 ... and no warning', await html());

    // (the new page is not run here: what its source must have)
    const src = fs.readFileSync(path.join(ROOT, 'server', 'web', 'src', 'pages', 'car.tsx'), 'utf8');
    ok(/'дата не видна'/.test(src) && /'Пора: срок прошёл ' \+ days\(-d\) \+ ' назад'/.test(src) && /Следующее ТО: \{x\.next\}/.test(src), '9 the new page has the words for no date, a term that is over and the next one of each work');
    ok(/<span className="[^"]*text-\[28px\][^"]*whitespace-normal[^"]*">\s*<Amount text=\{oil\.next\} \/>/.test(src), '9 ... «57 310 км или 12.11.2027» may wrap: in one line it is wider than a phone or a tablet');
}

/* ======================= 10. without papers ======================= */

async function checkNone() {
    await begin();
    out('status.json', { on: true, at: NOW });
    await two();
    await sweep(); await look(); await again(); await sweep();
    is([exists(file('papers')), exists(file('tg', 'in', 'papers.json')), queue(/^paper-/).length, prices().length], [false, false, 0, 0], '10 no papers: no file of theirs is written');
    is(fuelMsg(B), '⛽ Заправка 16.12 17:25: ≈25 л\nНа прошлом баке: 240 км, ≈38 л (≈16 л/100 км)\nОтветьте ценой, например 5000: посчитаю, во сколько вышел километр\nhttps://' + DOMAIN + '/car', '10 ... the refuel\'s message is as it was');
    const car = (await RC.get(srv, '/ui/api/car')).json;
    is([car.service, car.fuel.tanks[0].cost, /Обслуживание/.test((await RC.get(srv, '/car')).text)], [null, null, false], '10 ... «Состояние» too');
    ok(/Документов пока нет\. Пришлите боту/.test((await RC.get(srv, '/papers')).text) && (await RC.get(srv, '/papers')).status === 200, '10 ... the page says how');
    const n = await say('5000', 'fuel-' + CAR + '-' + B + '-1');
    is(told('price-' + n), 'Записал: 5 000 дин за ≈25 л, ≈200 дин/л\nПрошлый бак: 240 км, ≈38 л, ≈7 600 дин\nКилометр: ≈32 дин', '10 ... and a typed price');
}

function checkLogs() {
    // (a sum alone, not the same digits within a job's number)
    const all = LOGS.join('\n'), LEAK = /Pumpa|Servis|(?<!\d)(5240|41300|198[.,]50?)(?!\d)|Полис|тормоза|Заказ/;
    ok(/"ev":"report_papers"/.test(all) && !LEAK.test(all), '10 the log has the papers\' numbers, no shop, sum or word', (new RegExp('.{0,80}(' + LEAK.source + ').{0,40}').exec(all) || [''])[0]);
    ok(!/refused log fields/.test(all), '10 ... every field is one the log takes');
    is(NET_BAD, [], '10 nothing but 127.0.0.1');
}

async function main() {
    const t0 = Date.now(), want = (n) => !ONLY || ONLY.has(n);
    setTimeout(() => { console.log('FAIL papers_check did not finish in 170 s'); process.exit(1); }, 170000).unref();
    try {
        const parts = [checkParts, checkRefuel, checkPrice, async () => { await checkMany(); await checkAdded(); }, checkCrashes, checkHostile, checkRoute, checkPage, checkService, checkNone];
        for (let i = 0; i < parts.length; i++) if (want(i + 1)) await parts[i]();
        if (!ONLY) checkLogs();
        if (srv) await srv.close();
    } finally { rmAll(); }
    console.log((failed ? 'FAIL' : 'ok') + ' papers_check: ' + passed + ' passed, ' + failed + ' failed (' + ((Date.now() - t0) / 1000).toFixed(1) + ' s)');
    process.exit(failed ? 1 : 0);
}

main();
