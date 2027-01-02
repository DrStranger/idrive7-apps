'use strict';
/**
 * papers_e2e_check.js - the owner's papers from his photo to the site and back (server/PAPERS.md): the real receiver and the real Telegram
 * bridge on one data folder, a fake Telegram and a fake Claude API, all on 127.0.0.1. Claude's answer is made from the picture that came
 * with the request, so a photo that got lost or mixed up on its way shows. The halves alone, with every odd case: papers_bridge_check.js,
 * papers_check.js. Offline: a network fuse fails the run on any other host. No real key; every shop and number is made up.
 *
 *   node tools/papers_e2e_check.js [--verbose] [--only=1,2,3]
 *
 * One line per failed check (every one with --verbose), exit 1 on any failure or after the 240 s watchdog.
 *   1. The first start without a key, the binding by the code of the page; then the key: a work order of two photos: job -> read -> record
 *      -> the bot's answer -> the page and its photos behind the login -> «Состояние»; the owner's replies correct it; «удали» takes it
 *      from everywhere, the bridge's files too; a work order whose date cannot be read.
 *   2. A receipt from the pump: its trip comes in three pieces, both processes start anew in between: the refuel's own message has the
 *      price. A receipt as a reply to a refuel's message; «Удалить» on the site; a PDF; a key that is refused.
 *   3. The answers of every page's address against server/web/src/lib/types.ts, each field: none missing, none unknown, the right type; and
 *      each field of the papers' types was there with a value and, where it may be, as null.
 *   4. Both processes killed (SIGKILL) again and again while photos come: each photo is one record with its own picture, at most three
 *      billed requests, an answer in the chat.
 *   8. The way of an interval (HEALTH.md «Intervals for the car»), receiver, bridge and BMW's helper as three processes on one clock that jumps: what
 *      car it is by BMW -> the intervals counted for it -> what Claude knows of it -> the gearbox and one interval of his on the site -> the rest
 *      by voice -> a paper with the oil change -> one reminder, once, also a day later and after all three were killed. Then every file and log.
 *   5. The logs of both: no word, shop, sum, chat, key or token, no id of a paper sent from the app.
 *   6. A paper from the phone app (server/APP.md «Sending a paper»): a phone paired by the code of the site sends two pages with his words, then a
 *      PDF, through the app's two requests: job -> read -> record -> the answer «📱 Из приложения» -> the app's row becomes the paper; a reply in
 *      Telegram corrects it, «удали» deletes it; a picture that cannot be read; the chat unbound. And in 4: such papers among the photos, and
 *      a kill between the last page and «send», between the bridge's job and its copy, between the named job and the hand-over's removal.
 *   7. Something said (server/VOICE.md), an odd story round a sum, which Claude gives back in every field: a record, a refusal, a broken answer, a month without
 *      money, a correction, a record deleted meanwhile; after each a look through every file of the data folder and the logs of both. The same in 4.
 */
const fs = require('fs');
const os = require('os');
const path = require('path');
const http = require('http');
const https = require('https');
const dns = require('dns');
const zlib = require('zlib');
const util = require('util');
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
const F = require(path.join(ROOT, 'shared', 'rec_format.js'));
const R = require(path.join(ROOT, 'server', 'receiver.js'));
const TG = require(path.join(ROOT, 'server', 'tg', 'main.js'));
const BMW = require(path.join(__dirname, 'lib', 'fake_bmw.js'));
const Told = require(path.join(ROOT, 'server', 'tg', 'papers.js')).TEXTS;
const RC = require(path.join(__dirname, 'receiver_check.js'));
const VERBOSE = process.argv.indexOf('--verbose') >= 0;
const ONLY = (() => { const a = process.argv.find((x) => x.indexOf('--only=') === 0); return a ? new Set(a.slice(7).split(',').map(Number)) : null; })();

let failed = 0, passed = 0;
function ok(cond, name, detail) {
    if (cond) { passed++; if (VERBOSE) console.log('ok   ' + name); } else { failed++; console.log('FAIL ' + name + (detail !== undefined ? ' -- ' + String(typeof detail === 'string' ? detail : JSON.stringify(detail)).slice(0, 1200) : '')); }
}
function is(got, want, name) { ok(util.isDeepStrictEqual(got, want), name, 'got ' + JSON.stringify(got) + ' want ' + JSON.stringify(want)); }
process.on('uncaughtException', (e) => { console.log('FAIL uncaught exception: ' + (e && e.stack || e)); process.exit(1); });
process.on('unhandledRejection', (e) => { console.log('FAIL unhandled rejection: ' + (e && e.stack || e)); process.exit(1); });

const TMP = [], sleep = (ms) => new Promise((r) => setTimeout(r, ms));
function tmpDir() { const d = fs.mkdtempSync(path.join(os.tmpdir(), 'papers-e2e-')); TMP.push(d); return d; }
const readJ = (f) => { try { return JSON.parse(fs.readFileSync(f, 'utf8')); } catch (e) { return null; } };
const list = (d) => { try { return fs.readdirSync(d).sort(); } catch (e) { return []; } };
/** What cond gives once it is true; after ms: a failed check, and the last it gave. */
async function until(cond, what, ms) {
    for (const t0 = Date.now(); Date.now() - t0 < (ms || 8000);) { const v = await cond(); if (v) return v; await sleep(10); }
    const v = await cond();
    if (!v) ok(false, 'waited in vain: ' + what);
    return v;
}

const MIN = 60000, HOUR = 60 * MIN, DAY = 24 * HOUR;
const T0 = Date.UTC(2026, 11, 16, 17, 30, 0);          // Wed 16.12.2026 18:30 in Belgrade
let NOW = T0;
const CAR = 'car-e2e001', TOK = 'r'.repeat(40), CHAT = 555000123, DOMAIN = 'rec.example.test';
const TOKEN = '123456:TEST-tokenCanary-0123456789abcdef', KEY = 'test-keyCanary-0123456789abcdef-NOT-A-KEY';
const LINK = 'https://' + DOMAIN + '/papers', TAIL = '\n\nНе так? Ответьте на это сообщение, что исправить, или «удали»\n' + LINK;
const LOGS = [], SAID = [];
const PHONE = 'NameCanary iPhone', KEYS = [], UPS = [];          // the phones' keys and the ids of the app's papers: in no log
const sha = (s) => crypto.createHash('sha256').update(s).digest('hex');
const upId = () => { const id = crypto.randomBytes(16).toString('hex'); UPS.push(id); return id; };
/** The day and the minute as the pages say them. */
const when = (ms) => new Intl.DateTimeFormat('ru-RU', { timeZone: 'Europe/Belgrade', day: '2-digit', month: '2-digit', year: 'numeric', hour: '2-digit', minute: '2-digit' }).format(ms).replace(', ', ' ');

/* ---------------- the pictures and what Claude reads in them ---------------- */

/** A JPEG by its headers, 1200 x 900, with its name inside: the fake Claude reads that. */
const jpg = (name) => Buffer.concat([Buffer.from([0xff, 0xd8, 0xff, 0xc0, 0, 17, 8, 900 >> 8, 900 & 255, 1200 >> 8, 1200 & 255, 3, 1, 0x22, 0, 2, 0x11, 1, 3, 0x11, 1, 0xff, 0xda, 0, 8, 1, 1, 0, 0, 63, 0]), Buffer.from('<' + name + '>'), crypto.randomBytes(5000).map((x) => (x === 0xff ? 0 : x)), Buffer.from([0xff, 0xd9])]);
const pdf = (name) => Buffer.concat([Buffer.from('%PDF-1.7\n<' + name + '>'), crypto.randomBytes(3000)]);
const page = (o) => Object.assign({ title: '', pages: [1], date: '', time: '', seller: '', currency: 'RSD', total: null, odometer_km: null, fuel: null, items: [], services: [], next_service: null, valid_until: '', unclear: '', doubts: [], said: [] }, o);
const item = (name, type, qty, sum, orig) => ({ name, orig: orig || '', type, qty, sum });
const fuelPaper = (litres, per, o) => page(Object.assign({ kind: 'fuel', title: 'Чек с заправки', seller: 'SellerCanary Petrol', total: Math.round(litres * per * 100) / 100, fuel: { litres, per_litre: per, sum: Math.round(litres * per * 100) / 100, type: 'Evro 95' } }, o));
/** By the name in the first picture. fix: what a correction makes of it. */
const READS = {
    work: () => [page({
        kind: 'service', title: 'Заказ-наряд', pages: [1, 2], date: '2026-11-12', seller: 'SellerCanary Servis', total: 41300, services: ['oil', 'oil_filter'],
        items: [item('замена масла и фильтра', 'work', 1, 9000, 'Zamena ulja i filtera'), item('масло 5W-30', 'fluid', 5.25, 9450), item('проверка подвески', 'work', null, null)],
        next_service: { km: 16000, date: '2027-11-12' }, unclear: 'номер детали во второй строке'
    })],
    pump: () => [fuelPaper(26.4, 198.5, { date: '2026-12-16', time: '17:20' })],
    late: () => [fuelPaper(27.6, 200)],                                                  // no date on it
    bare: () => [page({ kind: 'other' }), page({ kind: 'service', date: '2026-12-16', services: ['oil'] })],
    blur: () => [page({ kind: 'service', services: ['oil', 'wipers'] })],                 // no date, no mileage, no term
    fluid: () => [page({ kind: 'service', date: '2026-12-15', services: ['brake_fluid'], next_service: { km: 16000, date: '2026-12-20' } })],
    policy: () => [page({ kind: 'insurance', title: 'Полис', date: '2026-12-15', time: '09:30', currency: 'EUR', total: 120.5, valid_until: '2027-12-14' })],
    oilwork: () => [page({ kind: 'service', title: 'Замена масла', date: '2026-11-12', seller: 'SellerCanary Servis', total: 8800, odometer_km: 53000, services: ['oil', 'oil_filter'], items: [item('замена масла и фильтра', 'work', 1, 8800)] })],
    toll: () => [page({ kind: 'road', title: 'Платная дорога', pages: [1, 2], date: '2026-12-10', seller: 'SellerCanary Putevi', total: 61700 })],          // the app's
    parts: () => [page({ kind: 'other', title: 'Запчасти', date: '2026-12-11', total: 23450, items: [item('свечи', 'part', 4, 23450)] })]
};

const listen = (handler) => {
    const s = { server: http.createServer((req, res) => { const parts = []; req.on('data', (d) => parts.push(d)); req.on('error', () => {}); req.on('end', () => handler(req, res, Buffer.concat(parts))); }) };
    s.start = () => new Promise((r) => s.server.listen(0, '127.0.0.1', () => { s.base = 'http://127.0.0.1:' + s.server.address().port; r(s); }));
    s.stop = () => new Promise((r) => { s.server.close(() => r()); s.server.closeAllConnections(); });
    return s;
};

/** The Messages API: refuses what the real one would, reads the picture. mode: null, 'hold' (no answer), 'key' (401); delay: ms. */
function fakeClaude() {
    const s = Object.assign(listen((req, res, raw) => {
        const send = (st, j) => { res.writeHead(st, { 'content-type': 'application/json', 'request-id': 'req_e2e' + s.reqs.length }); res.end(JSON.stringify(j)); };
        const no = (st, type) => send(st, { type: 'error', error: { type, message: 'DetailCanary' } });
        const count = req.url === '/v1/messages/count_tokens', h = req.headers;
        let b = null;
        try { b = JSON.parse(raw.toString('utf8')); } catch (e) { return no(400, 'invalid_request_error'); }
        if (/^The car:/.test(b.messages[0].content)) return s.car(b, send);
        if (typeof b.messages[0].content === 'string') return s.heard(b, send);
        const blocks = b.messages[0].content, files = blocks.filter((x) => x.type === 'image' || x.type === 'document').map((x) => Buffer.from(x.source.data, 'base64'));
        const words = blocks[blocks.length - 1].text || '', names = files.map((f) => (/<([a-z]+-?\d*)>/.exec(f.toString('latin1')) || [])[1]);
        const part = (tag) => (new RegExp('<' + tag + '>\\n([\\s\\S]*?)\\n</' + tag + '>').exec(words) || [])[1] || null;
        const q = { count, names, files, note: part('owner_note'), fix: part('owner_correction'), former: JSON.parse(part('former_result') || 'null'), typed: (/typed some fields himself \((.*?)\)\. /.exec(words) || [])[1] || null, model: b.model };
        s.reqs.push(q);
        if (h['x-api-key'] !== KEY || !h['anthropic-version'] || s.mode === 'key') return no(401, 'authentication_error');
        if (Number(h['content-length']) !== raw.length || (!count && (!b.max_tokens || !b.output_config || b.temperature !== undefined)) || names.some((x) => !x)) return no(400, 'invalid_request_error');
        if (count) return send(200, { input_tokens: 2000 });
        if (s.mode === 'hold') return undefined;
        const [name, i] = (names[0] || '').split('-');                // (none: a correction of something said)
        let papers = name === 'shot' ? [page({ kind: 'other', title: 'Снимок ' + i, total: 1000 + Number(i) })] : name ? READS[name]() : [];
        if (name === 'work' && names.length === 3) papers[0].pages = [1, 2, 3];               // the PDF of the same work order
        // a correction: the former result with the numbers of his words
        if (q.fix) papers = q.former.papers.map((p) => Object.assign({}, p, /ShoutCanary/.test(q.fix) ? { title: q.fix.slice(0, 60), seller: q.fix.slice(0, 60), unclear: q.fix, total: Number(/\d+/.exec(q.fix)[0]), said: ['total'], items: [item(q.fix.slice(0, 60), 'work', 1, null, q.fix)] } : /заново$/.test(q.fix) ? Object.assign(READS[name]()[0], { odometer_km: Number(/\d+/.exec(q.fix)[0]), said: ['odometer_km'] }) : /^сумма/.test(q.fix) ? { total: Number(/\d+/.exec(q.fix)[0]), said: ['total'] } : /^пробег/.test(q.fix) ? { odometer_km: Number(/\d+/.exec(q.fix)[0]) } : { total: Number(/\d+/.exec(q.fix)[0]), unclear: '' }));
        return setTimeout(() => send(200, {
            id: 'msg_e2e', type: 'message', role: 'assistant', model: b.model, content: [{ type: 'text', text: JSON.stringify({ papers }) }], stop_reason: 'end_turn', usage: { input_tokens: 5000, output_tokens: 1000 }
        }, s.answers++), s.delay);
    }), { reqs: [], answers: 0, mode: null, delay: 0 });
    /**
     * Something said (server/VOICE.md). It gives his words back in every field that has room for them, the worst that it could do. By them: «откажи»: a refusal;
     * «сломай»: no JSON, his words; «запомни»: the euro; «каждые», «верни»: service intervals; «колодки»: a work of the table; else a record with the first number said.
     */
    s.heard = (b, send) => {
        const t = /<said>\n([\s\S]*?)\n<\/said>/.exec(b.messages[0].content)[1], sum = /\d+/.exec(t), none = { action: 'none', kind: 'none', manner: 'none', subject: 'none', word: '', currency: '', amount: null, lines: [] };
        s.reqs.push({ count: false, names: [], files: [], said: t, asked: b.messages[0].content, model: b.model });
        if (s.mode === 'hold') return undefined;
        const w = t.slice(0, 60), rec = { kind: 'service', title: /химчистка/.test(t) ? 'Химчистка салона' : /колодки/.test(t) ? 'Передние колодки' : w, date: '', time: '', seller: w, total: sum && Number(sum[0]), total_words: sum ? sum[0] : '', currency: '', odometer_km: null, litres: null, per_litre: null, fuel_type: w, items: [{ name: w, type: 'work', qty: null, sum: null }], services: /колодки/.test(t) ? ['brake_pads'] : [], done: true, note: t, doubts: [] };
        const PART = { масло: ['oil'], фильтра: ['air_filter', 'cabin_filter'], коробка: ['gearbox_oil'], раздатка: ['transfer_oil'], редуктор: ['axle_oil'], муфта: ['coupling_oil'] }, rows = (s) => [].concat(...Object.keys(PART).filter((k) => s.indexOf(k) >= 0).map((k) => PART[k]));
        const terms = t.split(', ').filter((s) => /каждые/.test(s)).map((s) => ({ rows: rows(s), words: s.slice(s.indexOf('каждые')).slice(0, 25), km: Number(/каждые (\d+)/.exec(s)[1]) * 1000, months: null, car: '', action: 'set' })).concat(/верни/.test(t) ? [{ rows: [], words: '', km: null, months: null, car: '', action: 'back' }] : []);
        const a = terms.length ? { verdict: /химчистка/.test(t) ? 'record' : 'interval', records: /химчистка/.test(t) ? [rec] : [], intervals: terms, memory: none } : /запомни/.test(t) ? { verdict: 'memory', records: [], memory: Object.assign({}, none, { action: 'add', kind: 'currency', currency: 'EUR', word: w }) } : { verdict: 'record', records: [rec], memory: Object.assign({}, none, { action: 'add', kind: 'place', subject: 'wash', word: w }) };
        const text = /сломай/.test(t) ? 'Вот: ' + t : JSON.stringify(Object.assign({ joke: t, reply: t, style: 'rough', intervals: [] }, a));
        return setTimeout(() => send(200, Object.assign({ id: 'msg_e2e', type: 'message', role: 'assistant', model: b.model, content: [{ type: 'text', text }], stop_reason: 'end_turn', usage: { input_tokens: 5000, output_tokens: 500 } }, /откажи/.test(t) ? { stop_reason: 'refusal', content: [] } : {}), s.answers++), s.delay);
    };
    /** A car's intervals (tg/cars.js): it knows the coolant and that there is no belt, guesses the plugs, and says the rest as nobody would. */
    s.car = (b, send) => {
        const asked = b.messages[0].content, ids = Array.from(asked.matchAll(/^- ([a-z_]+): /gm), (m) => m[1]).filter((x) => b.output_config.format.schema.properties.works.items.properties.work.enum.indexOf(x) >= 0);
        s.reqs.push({ count: false, names: [], files: [], car: asked, model: b.model });
        const know = { coolant: { has: true, km: 100000, months: 60, sure: 'known' }, belt: { has: false, km: null, months: null, sure: 'known' }, spark_plugs: { has: true, km: 30000, months: null, sure: 'guess' }, oil: { has: true, km: 15000, months: 24, sure: 'known' } };
        const works = ids.map((work) => Object.assign({ work, reason: 'ReasonCanary' }, know[work] || { has: true, km: 1, months: null, sure: 'known' }));
        return send(200, { id: 'msg_e2e', type: 'message', role: 'assistant', model: b.model, content: [{ type: 'text', text: JSON.stringify({ works }) }], stop_reason: 'end_turn', usage: { input_tokens: 900, output_tokens: 900 } });
    };
    s.reads = () => s.reqs.filter((q) => !q.count);
    return s;
}

/** Telegram with one private chat: one row of numbers for his messages and the bot's. away: it answers nothing but 502. */
function fakeTelegram() {
    const s = Object.assign(listen((req, res, raw) => {
        const send = (st, j) => { res.writeHead(st, { 'content-type': 'application/json' }); res.end(JSON.stringify(j)); };
        const f = /^\/file\/bot([^/]+)\/(.+)$/.exec(req.url), m = /^\/bot([^/]+)\/([A-Za-z]+)$/.exec(req.url);
        if (f && f[1] === TOKEN && req.method === 'GET') { const x = s.files.find((y) => y.path === f[2]); if (!x) return send(404, { ok: false }); res.writeHead(200); return res.end(x.data); }
        if (!m || m[1] !== TOKEN) return send(404, { ok: false, error_code: 404 });
        if (s.away) return send(502, { ok: false, error_code: 502 });
        const body = JSON.parse(raw.toString('utf8') || '{}'), good = (result) => send(200, { ok: true, result });
        if (m[2] === 'getMe') return good({ id: 42, is_bot: true, username: 'catrec_test_bot' });
        if (m[2] === 'getUpdates') { s.asked = body.offset || s.asked || 0; const l = s.updates.filter((u) => u.update_id >= s.asked); return l.length ? good(l) : setTimeout(() => good([]), 10); }
        if (m[2] === 'getFile') { const x = s.files[Number(body.file_id.split('-')[1])]; return good({ file_id: body.file_id, file_path: x.path }); }
        if (m[2] !== 'sendMessage') return good(true);
        const x = { message_id: ++s.mid, date: Math.floor(NOW / 1000), chat: { id: body.chat_id, type: 'private' }, text: body.text };
        s.said.push(x);
        SAID.push(x.text);
        return good(x);
    }), { updates: [], files: [], said: [], mid: 100, away: false });       // away: Telegram is out of reach
    s.write = (m) => {
        const x = Object.assign({ message_id: ++s.mid, date: Math.floor(NOW / 1000), chat: { id: CHAT, type: 'private' } }, m);
        s.updates.push({ update_id: 7000 + s.updates.length, message: x });
        return x;
    };
    s.file = (data, name) => { s.files.push({ path: name + '_' + s.files.length, data }); return 'file-' + (s.files.length - 1); };
    s.photo = (data, more) => s.write(Object.assign({ photo: [{ file_id: s.file(jpg('thumb'), 'photos/small'), width: 90, height: 67, file_size: 900 }, { file_id: s.file(data, 'photos/file'), width: 1200, height: 900, file_size: data.length }] }, more || {}));
    s.doc = (data, more) => s.write(Object.assign({ document: { file_id: s.file(data, 'documents/file'), file_name: 'FileCanary.pdf', mime_type: 'application/pdf', file_size: data.length } }, more || {}));
    s.reply = (text, to) => s.write({ text, reply_to_message: to });
    return s;
}

/* ---------------- both processes on one data folder ---------------- */

const shorter = (ms) => sleep(Math.min(100, Math.max(1, ms / 200)));         // the bridge's waits
const recvEnv = (dir) => RC.envFor(dir, { RECV_TOKENS: CAR + ':' + TOK, RECV_DOMAIN: DOMAIN, RECV_TZ: 'Europe/Belgrade', RECV_CURRENCY: 'RSD', RECV_TG_SUMMARY: 'off' });
const bridgeEnv = (dir) => ({ TG_DATA: path.join(dir, 'tg'), RECV_TG_TOKEN: TOKEN, RECV_CLAUDE_KEY: KEY, RECV_CURRENCY: 'RSD' });
const bridgeOver = (tg, cl) => ({ sleep: shorter, api: tg, claude: cl, pollTimeoutS: 1, queueEveryMs: 1000 });

/** A phone comes in as the app does it: the code of «Машины», its own key. -> the key */
async function phone(srv) {
    await RC.formPost(srv, '/phones/open', {});
    const code = (await RC.get(srv, '/ui/api/phones')).json.code, key = crypto.randomBytes(32).toString('base64url');
    const r = await RC.send(srv, { method: 'POST', path: '/api/app/v1/pair', body: JSON.stringify({ code, key_sha256: sha(key), name: PHONE, app: '0.2.0' }), headers: { 'content-type': 'application/json' } });
    if (r.status !== 201) throw new Error('pair ' + r.status + ' ' + r.text);
    KEYS.push(key);
    return key;
}
/** One request of the app with its key, to the receiver that listens on `port`. */
const appReq = (port, key, method, p, body, type) => RC.send({ port }, { method, path: '/api/app/v1/' + p, body, headers: Object.assign({ authorization: 'Bearer ' + key }, type ? { 'content-type': type } : {}) });
const isPdf = (b) => b.toString('latin1', 0, 5) === '%PDF-';
const pageOf = (id, i) => 'upload/page?id=' + id + '&i=' + i;

async function world() {
    const w = { dir: tmpDir(), tg: await fakeTelegram().start(), cl: await fakeClaude().start(), srv: null, b: null, hook: null };
    const file = w.file = (...a) => path.join(w.dir, ...a);
    w.recvUp = async () => {
        w.srv = await R.start({
            env: recvEnv(w.dir), sink: (l) => LOGS.push(l),
            over: { now: () => NOW, scrypt: RC.SCRYPT_FAST, reportBatch: 20, reportFirstMs: 100 * HOUR, reportPriceMs: 30, reportHook: (h) => { w.hook = h; } }        // the 3 s look on its own, the sweep by hand
        });
    };
    w.bridgeUp = async (env) => {
        w.b = TG.start({ env: Object.assign(bridgeEnv(w.dir), env || {}), sink: (l) => LOGS.push(l), over: Object.assign({ now: () => NOW }, bridgeOver(w.tg.base, w.cl.base)) });
        await until(() => w.b.state.ready && !w.b.state.needMe, 'the bridge is up');
    };
    w.again = async (env) => { await Promise.all([w.b.close(), w.srv.close()]); await w.recvUp(); await w.bridgeUp(env); };
    w.end = async () => { await w.b.close(); await w.srv.close(); await w.tg.stop(); await w.cl.stop(); };
    w.sweep = async () => { NOW += MIN; await w.hook.sweep(); };
    w.get = (p) => RC.get(w.srv, p);
    w.papers = async (m) => (await w.get('/ui/api/papers' + (m ? '?m=' + m : ''))).json;
    w.one = async (n) => (await w.papers()).papers.find((p) => p.id === n + '-1');
    w.jobs = () => (readJ(file('tg', 'out', 'papers.json')) || { papers: [] }).papers;
    w.index = () => readJ(file('papers', 'index.json')) || { papers: [], gone: [] };
    w.prices = () => (readJ(file('reports', CAR, 'prices.json')) || { prices: [] }).prices;
    /** The job of his message, or of a paper from the app by its id. */
    w.jobOf = (m) => until(() => { if (typeof m === 'string') return w.jobs().find((j) => j.up === m); const u = w.tg.updates.find((x) => x.message === m).update_id; return w.jobs().find((j) => j.u.indexOf(u) >= 0); }, 'the job of a message');
    /** The bot's message with this id of the queue, as it is in the chat. */
    w.answer = async (id) => {
        const mid = await until(() => ((readJ(file('tg', 'out', 'sent.json')) || { sent: [] }).sent.find((x) => x.id === id && x.ok) || {}).mid, 'the message ' + id);
        return w.tg.said.find((x) => x.message_id === mid) || { text: '' };
    };
    /** His message with a photo, a reply, or the id of a paper from the app, once the receiver has told the bridge that it is done: -> { n, text, msg: the bot's answer }. */
    w.done = async (m) => {
        // (of a paper from the app nothing is said: APP.md «Looking a paper over»)
        const j = await w.jobOf(m), a = typeof m === 'string' ? { text: null } : await w.answer('paper-' + j.n);
        await until(() => (readJ(file('tg', 'in', 'papers.json')) || {}).seen >= j.n, 'the bridge is told of ' + j.n);
        return { n: j.n, text: a.text, msg: a };
    };
    /** How many messages there were, but for those of a sign-in on the site: a restart of the receiver makes the test sign in again. */
    w.said = () => w.tg.said.filter((x) => !/^Вход на сайт/.test(x.text)).length;
    w.toldOf = (text) => until(() => w.tg.said.find((x) => x.text === text), 'the words «' + text.slice(0, 40) + '»');
    /** The app: what it reads, one page, «send»; a whole paper of these pages -> its id. */
    w.app = async (p) => (await appReq(w.srv.port, w.key, 'GET', p)).json;
    w.page = (id, i, data) => appReq(w.srv.port, w.key, 'POST', pageOf(id, i), data, isPdf(data) ? 'application/pdf' : 'image/jpeg');
    w.send = (id, pages, note, of) => appReq(w.srv.port, w.key, 'POST', 'upload/send', JSON.stringify(Object.assign({ id, pages }, note === undefined ? {} : { note }, of ? { of } : {})), 'application/json');
    /** What the app changes of a paper: ok, set, say, delete. */
    w.post = (what, body) => appReq(w.srv.port, w.key, 'POST', 'paper/' + what, JSON.stringify(body), 'application/json');
    /** Something said, and how he is talked to: say, me. */
    w.post2 = (what, body) => appReq(w.srv.port, w.key, 'POST', what, JSON.stringify(body), 'application/json');
    w.upload = async (pages, note) => {
        const id = upId(), st = [];
        for (let i = 0; i < pages.length; i++) st.push((await w.page(id, i + 1, pages[i])).status);
        const s = await w.send(id, pages.length, note);
        if (st.concat(s.status).some((x) => x !== 201)) throw new Error('the app\'s paper was not taken: ' + st.concat(s.status).join(' ') + ' ' + s.text);
        return id;
    };
    w.ups = () => (readJ(file('papers', 'uploads.json')) || { ups: [] }).ups.map((x) => x.id);
    await w.recvUp();
    w.key = await phone(w.srv);
    return w;
}

/** A trip of 5 minutes ending at `end`, in `parts` segments: the level and the odometer at its start and end. */
function trip(name, end, fuel, odo, parts) {
    const mono0 = 7200000, off = end - (mono0 + 300000), rows = [], held = {}, n = 750 / parts;
    const vals = {
        speed_kmh: (t) => (t < 5 ? t * 10 : 50), oil_temp_c: () => 95, coolant_temp_c: () => 90, range_km: () => 420,
        fuel_l: (t) => (t < 150 ? fuel[0] : fuel[1]), odo_km: (t) => Math.round(odo[0] + (odo[1] - odo[0]) * Math.min(1, t / 290))
    };
    for (let i = 0; i < 750; i++) {
        const flags = new Array(F.KEYS.length).fill(false);
        Object.keys(vals).forEach((k) => { const c = F.cell(k, vals[k](i * 0.4)); if (held[k] !== c) { held[k] = c; flags[F.INDEX[k]] = true; } });
        rows.push([mono0 + i * 400 + off, mono0 + i * 400, F.freshHex(flags, F.KEYS.length)].concat(F.KEYS.map((k) => held[k] || '')).join(','));
    }
    return Array.from({ length: parts }, (v, s) => {
        const meta = {
            v: 1, car: CAR, trip: name, seq: s, n: s + 1, final: s === parts - 1, why: s === parts - 1 ? 'end' : 'time', app: '0.30.0', node: 'v8.16.2', boot: '3f1c2b9a-0000-4000-8000-0000000000b1', clock: 'ok', off_ms: off,
            tz_min: 60, mono0: mono0 + s * n * 400, mono1: mono0 + ((s + 1) * n - 1) * 400, rows: n, cols: F.KEYS.length + 3, upd: {}, lost: 0
        };
        const gz = zlib.gzipSync(Buffer.from(F.segmentText(meta, F.KEYS, rows.slice(s * n, (s + 1) * n))));
        return { gz, sha: crypto.createHash('sha256').update(gz).digest('hex'), meta };
    });
}
const drive = async (w, segs) => { for (const s of segs) { const r = await RC.upload(w.srv, TOK, s); if (r.status !== 201) throw new Error('upload ' + r.status + ' ' + r.text); } };
const Z = '20261216-0800-ee0001', A = '20261216-0900-ee0002', B = '20261216-1000-ee0003';
/** 28 l at 1000 km (told at 15:25), 240 km on them. */
const first = async (w) => { await drive(w, trip(Z, T0 - 5 * HOUR, [30, 20], [900, 1000], 1)); await drive(w, trip(A, T0 - 3 * HOUR, [48, 10], [1000, 1240], 1)); await w.sweep(); };

/* ---------------- 3. the types of the page ---------------- */

/** The types of lib/types.ts: a reader of as much TypeScript as that file has. -> { Name: type }; a type: { is }, { name }, { or }, { and }, { list }, { tuple }, { record }, { props }, { keyof }, { partial } */
function readTypes(src) {
    const tok = src.replace(/\/\*[\s\S]*?\*\/|^\s*\/\/.*$/gm, ' ').match(/'[^']*'|[A-Za-z_$][\w$]*|\d+|[^\s\w]/g), out = {};
    let i = 0;
    const eat = (t) => { if (tok[i++] !== t) throw new Error('types.ts: ' + t + ' expected at ' + tok.slice(i - 4, i + 4).join(' ')); };
    const many = (sep, one, key) => { if (tok[i] === sep) i++; const a = [one()]; while (tok[i] === sep) { i++; a.push(one()); } return a.length > 1 ? { [key]: a } : a[0]; };
    const type = () => many('|', () => many('&', postfix, 'and'), 'or');
    const postfix = () => { let t = one(); while (tok[i] === '[' && tok[i + 1] === ']') { i += 2; t = { list: t }; } return t; };
    function one() {
        const t = tok[i++];
        if (t === '(') { const x = type(); eat(')'); return x; }
        if (t === '[') { const a = []; while (tok[i] !== ']') { a.push(type()); if (tok[i] === ',') i++; } i++; return { tuple: a }; }
        if (t === '{') {
            const props = {};
            while (tok[i] !== '}') { const k = tok[i++].replace(/'/g, ''), opt = tok[i] === '?'; if (opt) i++; eat(':'); props[k] = { opt, type: type() }; if (tok[i] === ';' || tok[i] === ',') i++; }
            i++;
            return { props };
        }
        if (t === 'Record') { eat('<'); const k = type(); eat(','); const v = type(); eat('>'); return { record: v, keys: k }; }
        if (t === 'keyof') return { keyof: tok[i++] };
        if (t === 'Partial') { eat('<'); const v = type(); eat('>'); return { partial: v }; }
        return /^['\d]/.test(t) ? { is: t[0] === "'" ? t.slice(1, -1) : Number(t) } : t === 'true' || t === 'false' || t === 'null' ? { is: JSON.parse(t) } : { name: t };
    }
    while (i < tok.length) { eat('export'); eat('type'); const name = tok[i++]; eat('='); out[name] = type(); eat(';'); }
    return out;
}
const TYPES = readTypes(fs.readFileSync(path.join(ROOT, 'server', 'web', 'src', 'lib', 'types.ts'), 'utf8'));
const SEEN = new Set();                 // 'Paper.time=null', 'Paper.time=some': what came by for each place of a type
const own = (o, k) => Object.prototype.hasOwnProperty.call(o, k);

/** The fields of an object type, also of an intersection. */
function propsOf(t) {
    if (t.props) return t.props;
    if (t.name && own(TYPES, t.name)) return propsOf(TYPES[t.name]);
    if (t.partial) { const p = propsOf(t.partial); return Object.fromEntries(Object.keys(p).map((k) => [k, { opt: true, type: p[k].type }])); }
    return t.and ? Object.assign.apply(null, [{}].concat(t.and.map(propsOf))) : null;
}
/** What of v is not as t says: ['Paper.time: number'], [] when all is. seen: the places met. */
function misfits(v, t, at, seen) {
    const bad = (what) => [at + ': ' + what + ' ' + String(JSON.stringify(v)).slice(0, 60)], walk = (pairs) => [].concat(...pairs.map(([x, y, z]) => misfits(x, y, z, seen)));
    if (t.or) {
        const all = t.or.filter((x) => (v === null) === (x.is === null) || t.or.length < 2).map((x) => { const s = new Set(); return { s, bad: misfits(v, x, at, s) }; }).sort((a, b) => a.bad.length - b.bad.length)[0];
        all.s.forEach((x) => seen.add(x));
        return all.bad;
    }
    seen.add(at + (v === null ? '=null' : '=some'));
    if (own(t, 'is')) return v === t.is ? [] : bad('not ' + t.is);
    if (t.keyof) return typeof v === 'string' && own(propsOf({ name: t.keyof }), v) ? [] : bad('no key of ' + t.keyof);
    if (t.name && own(TYPES, t.name)) return misfits(v, TYPES[t.name], t.name, seen);
    if (t.name === 'unknown') return [];
    if (t.name) return typeof v === t.name && (t.name !== 'number' || isFinite(v)) ? [] : bad('not a ' + t.name);
    if (t.list) return Array.isArray(v) ? walk(v.map((x) => [x, t.list, at + '[]'])) : bad('no list');
    if (t.tuple) return Array.isArray(v) && v.length === t.tuple.length ? walk(v.map((x, i) => [x, t.tuple[i], at + '[' + i + ']'])) : bad('not ' + t.tuple.length + ' long');
    if (!v || typeof v !== 'object' || Array.isArray(v)) return bad('no object');
    if (t.record) return walk(Object.keys(v).map((k) => [v[k], t.record, at + '{}']));
    const props = propsOf(t);
    return walk(Object.keys(v).filter((k) => own(props, k)).map((k) => [v[k], props[k].type, at + '.' + k]))
        .concat(Object.keys(v).filter((k) => !own(props, k)).map((k) => at + '.' + k + ': not in types.ts'), Object.keys(props).filter((k) => !props[k].opt && !own(v, k)).map((k) => at + '.' + k + ': missing'));
}
/** The places of a type that must have been met: with a value, and as null where it may be. */
function places(t, at) {
    const l = t.or || [t], some = l.filter((x) => x.is !== null);
    return (l.length > some.length ? [at + '=null'] : []).concat([at + '=some'], ...some.map((x) => (x.list ? places(x.list, at + '[]') : x.props ? [].concat(...Object.keys(x.props).map((k) => places(x.props[k].type, at + '.' + k))) : [])));
}
/** Every address of the page, as it answers now. */
async function checkTypes(w, when) {
    const e = encodeURIComponent, tr = '/ui/api/trip?car=' + CAR + '&trip=' + e(A);
    const all = [['AppInfo', '/ui/api/app'], ['Trips', '/ui/api/trips'], ['Cars', '/ui/api/cars'], ['CarHealth', '/ui/api/car'], ['Papers', '/ui/api/papers'], ['Papers', '/ui/api/papers?m=deleted'], ['Records', '/ui/api/records'], ['Tg', '/ui/api/tg'], ['Cams', '/ui/api/cams'], ['RbList', '/ui/api/racebox']]
        .concat((await w.get('/ui/api/trips')).json.trips.length ? [['Trip', tr], ['TripMore', tr + '&more=1']] : []);
    for (const [name, url] of all) {
        const r = await w.get(url), bad = r.status === 200 ? misfits(r.json, { name }, name, SEEN) : ['HTTP ' + r.status];
        ok(!bad.length, '3 ' + url + ' is a ' + name + ' of types.ts (' + when + ')', bad.slice(0, 8));
    }
}

/* ======================= 1. a work order, its corrections, «удали» ======================= */

async function checkWork(w) {
    await w.bridgeUp({ RECV_CLAUDE_KEY: '' });
    is((await RC.formPost(w.srv, '/tg/code', {})).headers.location, '/tg?m=code', '1 the button for the code');
    w.tg.write({ text: '/start ' + (await w.get('/ui/api/tg')).json.code.code });
    await w.toldOf(TG.TEXTS.bound);
    w.tg.photo(jpg('work-1'));
    await w.toldOf(Told.off);
    is([await w.papers(), w.cl.reqs.length], [{ state: { on: false, why: 'не задан ключ Claude. Как исправить: README, раздел «Чеки по фото: ключ Claude по шагам»', month: null, seen: true }, totals: [], papers: [], message: null }, 0], '1 without a key: said in the chat and on the page, nothing is asked');
    await checkTypes(w, 'no key');
    await w.b.close();
    await w.bridgeUp();
    is((await w.papers()).state, { on: true, why: null, month: '0 $ из 10 $', seen: true }, '1 with a key: on');
    await first(w);
    await w.answer('fuel-' + CAR + '-' + A + '-1');

    const p1 = jpg('work-1'), p2 = jpg('work-2'), m1 = w.tg.photo(p1, { media_group_id: 'g1', caption: 'NoteCanary, сделали масло' });
    w.tg.photo(p2, { media_group_id: 'g1' });
    const j = await w.jobOf(m1);
    await until(() => w.jobs()[0].pages.length === 2, 'the second photo of the album');
    NOW += 4000;
    const a = await w.done(m1), n = a.n, q = w.cl.reads()[0], card = '🔧 Заказ-наряд · 12.11.2026 · SellerCanary Servis\n';
    is([w.cl.reads().length, q.names, q.files.map((f, i) => f.equals([p1, p2][i])), q.note, q.fix, w.jobs().length, j.n], [1, ['work-1', 'work-2'], [true, true], 'NoteCanary, сделали масло', null, 1, n], '1 an album of two is one request with both photos and his words');
    is(a.text, card + '· замена масла и фильтра — 9 000 дин\n· масло 5W-30 × 5,25 — 9 450 дин\n· проверка подвески\nИтого 41 300 дин\nСледующее ТО: 16 000 км или 12.11.2027\nНе разобрал: номер детали во второй строке\n\nОбновил: масло. Дальше: масло через 14 760 км или до 12.11.2027' + TAIL, '1 the bot\'s answer in the chat');
    const names = [n + '-1.jpg', n + '-2.jpg'], href = names.map((x) => ({ href: '/ui/papers/' + x, pdf: false }));
    is(await w.one(n), {
        id: n + '-1', car: CAR, kind: 'service', label: 'Сервис', title: 'Заказ-наряд', dateText: '12.11.2026', time: null, sentText: '16.12.2026 18:31', seller: 'SellerCanary Servis', total: '41 300 дин', odo: null, odoEst: false, fuel: null,
        items: [{ name: 'замена масла и фильтра', orig: 'Zamena ulja i filtera', type: 'work', qty: null, sum: '9 000 дин' }, { name: 'масло 5W-30', orig: null, type: 'fluid', qty: '5,25', sum: '9 450 дин' }, { name: 'проверка подвески', orig: null, type: 'work', qty: null, sum: null }],
        services: ['масло в двигателе', 'масляный фильтр'], next: '16 000 км или 12.11.2027', until: null, note: 'NoteCanary, сделали масло', warn: ['Не разобрал: номер детали во второй строке'], pages: href
    }, '1 the page has it');
    is([list(w.file('papers', 'files')), list(w.file('tg', 'out', 'papers')), readJ(w.file('tg', 'in', 'papers.json'))], [names, names, { v: 1, seen: n, gone: [] }], '1 the photos on both sides, the bridge is told');
    const pic = await w.get(href[1].href), bare = await RC.send(w.srv, { path: href[1].href });
    ok(pic.status === 200 && pic.buf.equals(p2) && pic.headers['content-type'] === 'image/jpeg', '1 the photo on the site is the photo he sent', pic.status);
    ok(bare.status === 303 && /^\/login/.test(bare.headers.location) && bare.buf.length < 1000, '1 ... behind the login', [bare.status, bare.headers.location]);
    const s0 = (await w.get('/ui/api/car')).json.service;
    const term = { dateText: '12.11.2026', odo: null, ago: '34 дня назад', next: '16 000 км или 12.11.2027', left: '14 760 км', leftDays: 331 };
    is(s0, { oil: Object.assign({ est: false }, term), last: [Object.assign({ label: 'масляный фильтр' }, term, { next: null, left: null, leftDays: null })] }, '1 «Состояние»: the oil and its term');
    await checkTypes(w, 'a work order');

    // a reply to the bot's answer, then one to his own photo
    const c1 = await w.done(w.tg.reply('пробег 1180 FixCanary', a.msg)), q1 = w.cl.reads()[1];
    is([q1.fix, q1.note, q1.names, q1.former.papers.length, q1.former.papers[0].seller, q1.former.papers[0].items.length], ['пробег 1180 FixCanary', 'NoteCanary, сделали масло', ['work-1', 'work-2'], 1, 'SellerCanary Servis', 3], '1 his correction goes with the photos and what was read before');
    ok(c1.n > n && c1.text.indexOf(card + 'Пробег 1 180 км\n') === 0, '1 ... the bot answers with the paper anew', c1.text);
    const c2 = await w.done(w.tg.reply('итого 40000', m1)), now = await w.one(n);
    is([c2.n > c1.n, now.odo, now.total, now.warn, now.pages, (await w.papers()).papers.length, w.index().papers.map((x) => [x.id, x.last]), (await w.papers()).totals[0].rows[0].sums], [true, '1 180 км', '40 000 дин', [], href, 1, [[n + '-1', c2.n]], ['40 000 дин']],
        '1 a reply to his own photo: the second correction stands on the first; still one paper, the same photos');
    is((await w.get('/ui/api/car')).json.service.oil.ago, '60 км и 34 дня назад', '1 ... «Состояние» counts from his mileage');
    await checkTypes(w, 'corrected');

    // the PDF of the same work order, sent later as a reply: the same paper, not a second one
    const file = pdf('work-3'), c3 = await w.done(w.tg.doc(file, { reply_to_message: c2.msg })), q3 = w.cl.reads()[3], whole = await w.one(n);
    is([c3.n > c2.n, q3.names, q3.fix, q3.former.papers[0].total, whole.pages, (await w.papers()).papers.length, w.index().papers.map((x) => [x.id, x.last])],
        [true, ['work-1', 'work-2', 'work-3'], null, 40000, href.concat({ href: '/ui/papers/' + n + '-3.pdf', pdf: true }), 1, [[n + '-1', c3.n]]], '1 a PDF as a reply to the answer joins that paper: one record, the photos and the PDF');
    ok(c3.text.indexOf('📎 Добавил к тому же документу\n' + card) === 0, '1 ... the bot says that it was added', c3.text);
    ok((await w.get('/ui/papers/' + n + '-3.pdf')).buf.equals(file), '1 ... the PDF on the site is the one he sent');

    // «удали» to the answer of a correction; both start anew
    const d = await w.done(w.tg.reply('Удали.', c1.msg)), gone = () => [w.index().papers.length, w.index().gone, list(w.file('papers', 'files'))];
    is([d.text, gone(), (await w.papers()).papers, (await w.papers()).totals, (await w.get(href[0].href)).status, (await w.get('/ui/api/car')).json.service], ['Удалил\nПересчитал: масло (больше нет данных)', [0, [n], []], [], [], 404, null], '1 «удали»: gone from the records, the photos, the page and «Состояние»');
    NOW += 2 * MIN;
    await until(() => !w.jobs().length && !list(w.file('tg', 'out', 'papers')).length, 'the bridge forgets the deleted paper');
    is([w.jobs(), list(w.file('tg', 'out', 'papers'))], [[], []], '1 ... and from the bridge\'s files');
    const said = w.said();
    await w.again();
    await w.sweep();
    await sleep(300);
    is([gone(), w.said(), w.cl.reads().length], [[0, [n], []], said, 4], '1 ... nothing comes back after a restart of both, nothing is said or asked twice');
    const late = w.tg.reply('пробег 5', a.msg);
    await w.toldOf(Told.gone);
    ok(!w.jobs().length && late.message_id > 0, '1 a correction of a deleted paper: said so, no request');

    // a work order whose date cannot be read
    const u = await w.done(w.tg.photo(jpg('blur-1'))), blank = { dateText: null, odo: null, ago: 'дата не видна', next: null, left: null, leftDays: null };
    is([u.text, (await w.get('/ui/api/car')).json.service], ['🔧 Сервис · дата не видна\nСделано: масло в двигателе, щётки\n\nОбновил: масло, щётки' + TAIL, { oil: Object.assign({ est: false }, blank), last: [Object.assign({ label: 'щётки' }, blank)] }], '1 a work order without a date: «Состояние» does not make one up');
    await checkTypes(w, 'without a date');
    await w.done(w.tg.reply('удали', u.msg));
    NOW += 2 * MIN;
    await until(() => !w.jobs().length && !list(w.file('tg', 'out', 'papers')).length, 'the bridge forgets that one too');

    // a work without oil has a term of its own
    const b = await w.done(w.tg.photo(jpg('fluid-1'))), s1 = (await w.get('/ui/api/car')).json.service;
    is([s1.oil, s1.last.map((x) => [x.label, x.next, x.left, x.leftDays])], [null, [['тормозная жидкость', '16 000 км или 20.12.2026', '14 760 км', 4]]], '1 «Состояние»: the term of another work than the oil');
    await checkTypes(w, 'another work');
    await w.done(w.tg.reply('удали', b.msg));
    NOW += 2 * MIN;
    await until(() => !w.jobs().length && !list(w.file('tg', 'out', 'papers')).length, 'the bridge forgets it as well');
}

/* ======================= 2. a receipt from the pump ======================= */

async function checkPump(w) {
    if (!w.b) {                                             // --only=2
        fs.writeFileSync(w.file('tg', 'out', 'chat.json'), JSON.stringify({ chat_id: CHAT, bound_at: T0 - DAY, bind_n: 1 }));
        await w.bridgeUp();
        await first(w);
    }
    // the photo comes, Claude is asked; both stop before the answer
    const reads = w.cl.reads().length, photo = jpg('pump-1');
    NOW = T0 - 65 * MIN + 5 * MIN;
    w.cl.mode = 'hold';
    const m = w.tg.photo(photo);
    await until(() => w.cl.reads().length === reads + 1, 'the request');
    w.cl.mode = null;
    await w.again();
    const a = await w.done(m), n = a.n, job = w.jobs().find((j) => j.n === n);
    is([w.cl.reads().length - reads, job.bills, job.state, w.tg.said.filter((x) => x.text === a.text).length], [2, 2, 'read', 1], '2 both stopped while Claude read: asked again, both requests counted, one answer');
    ok((readJ(w.file('tg', 'out', 'papers.json')).spent['202612'] || 0) > 0.03, '2 ... the money of the month is counted');
    is(a.text, '🧾 Чек с заправки · 16.12 17:20 · SellerCanary Petrol\n26,40 л × 198,50 дин/л = 5 240 дин\nЗаправка ещё не пришла с машины: привяжу сам' + TAIL, '2 the answer at the pump');
    is([(await w.one(n)).fuel, w.prices().length], [{ text: '26,40 л × 198,50 дин/л', refuel: null, waiting: true }, 0], '2 ... the page says that it waits');
    await checkTypes(w, 'at the pump');

    // the trip comes in pieces, a restart in between
    const segs = trip(B, T0 - HOUR + 30 * MIN, [35, 34], [1240, 1250], 3), id = 'fuel-' + CAR + '-' + B + '-1';
    NOW = T0;
    await drive(w, segs.slice(0, 1));
    await w.sweep();
    is([w.prices().length, (await w.one(n)).fuel.waiting], [0, true], '2 the first piece of the trip: not yet');
    await w.again();
    await drive(w, segs.slice(1));
    await w.sweep();
    const f = await w.answer(id);
    is(f.text.split('\n'), ['⛽ Заправка 16.12 17:55: ≈25 л', 'На прошлом баке: 240 км, ≈38 л (≈16 л/100 км), ≈7 540 дин', 'По чеку: 26,40 л, 5 240 дин (198,50 дин/л)', 'Километр: ≈31 дин', 'https://' + DOMAIN + '/car'], '2 the refuel comes: the bot\'s message has the price of the receipt and does not ask');
    const car = (await w.get('/ui/api/car')).json;
    is([(await w.one(n)).fuel, w.prices().map((p) => [p.value, p.cur, p.doc]), car.fuel.price.perL, car.fuel.tanks[0].cost.text], [{ text: '26,40 л × 198,50 дин/л', refuel: '16.12 17:55', waiting: false }, [[198.5, 'RSD', n + '-1']], 198.5, '≈7 540 дин · ≈31 дин/км'], '2 ... the page and «Состояние» have it');
    const said = w.said();
    await w.sweep();
    await w.again();
    await w.sweep();
    await sleep(200);
    is([w.said(), w.prices().length], [said, 1], '2 ... once');

    // a receipt without a date as a reply to the message of the refuel before: that one
    const old = await w.answer('fuel-' + CAR + '-' + A + '-1');
    const m2 = w.tg.photo(jpg('late-1'), { reply_to_message: old }), l = await w.done(m2);
    ok(/^🧾 Чек с заправки · дата не видна · SellerCanary Petrol\n27,60 л × 200 дин\/л = 5 520 дин\nЦена записана к заправке 16\.12 15:25\n/.test(l.text), '2 a receipt as a reply to a refuel\'s message is of that refuel', l.text);
    is([w.prices().map((p) => p.doc).sort(), (await w.papers()).totals[0].rows], [[n + '-1', l.n + '-1'].sort(), [{ kind: 'fuel', label: 'Заправка', sums: ['10 760 дин'], n: 2 }]], '2 ... both have their prices, the sum of the year');
    // a PDF
    const file = pdf('policy-1'), p = await w.done(w.tg.doc(file)), one = await w.one(p.n), href = '/ui/papers/' + p.n + '-1.pdf', got = await w.get(href);
    is([p.text.split('\n').slice(0, 3), one.pages, one.time, got.buf.equals(file), got.headers['content-disposition'], w.cl.reqs.filter((q) => q.count && q.names[0] === 'policy-1').length], [['📄 Полис · 15.12.2026', 'Пробег тогда ≈900 км', 'Итого 120,50 €'], [{ href, pdf: true }], '09:30', true, 'attachment; filename="' + p.n + '-1.pdf"', 1], '2 a PDF: counted first, read, on the site for saving');
    await checkTypes(w, 'a PDF and receipts');

    // the button on the site, with the token of the session, as lib/api.ts posts it
    const del = await RC.formPost(w.srv, '/papers/delete', { id: n + '-1' });
    is([del.status, del.headers.location, (await w.papers('deleted')).message, await w.one(n), w.prices().map((x) => x.doc), (await w.get('/ui/papers/' + n + '-1.jpg')).status], [303, '/papers?m=deleted', 'Удалил.', undefined, [l.n + '-1'], 404], '2 «Удалить» on the site: the paper, its price and its photo go');
    NOW += 2 * MIN;
    await until(() => !w.jobs().some((j) => j.n === n) && list(w.file('tg', 'out', 'papers')).indexOf(n + '-1.jpg') < 0, 'the bridge forgets what was deleted on the site');
    is(list(w.file('tg', 'out', 'papers')), [l.n + '-1.jpg', p.n + '-1.pdf'], '2 ... at the bridge too, and only that');

    // the key is refused: he learns it in the chat and on the page; a restart, and the photo that waited is read
    w.cl.mode = 'key';
    const m3 = w.tg.photo(jpg('work-9'));
    await w.toldOf(Told.key);
    await until(async () => (await w.papers()).state.why, 'why it does not read');
    is((await w.papers()).state.why, 'ключ Claude не подошёл. Как исправить: README, раздел «Чеки по фото: ключ Claude по шагам»', '2 a key that is refused: the page says why');
    await checkTypes(w, 'a refused key');
    w.cl.mode = null;
    await w.again();
    ok(/^🔧 Заказ-наряд/.test((await w.done(m3)).text) && (await w.papers()).state.why === null, '2 ... the photo was kept, and is read after a restart');
    // two papers in one photo, with next to nothing on them
    const x = await w.done(w.tg.photo(jpg('bare-1')));
    is([x.text, (await w.get('/ui/api/car')).json.service.oil], ['📄 Другое · дата не видна\n\n🔧 Сервис · 16.12.2026\nПробег тогда ≈900 км\nСделано: масло в двигателе\n\nОбновил: масло. Дальше: масло обычно через ≈9 650 км или до 16.12.2027' + TAIL, { dateText: '16.12.2026', odo: '900 км', est: true, ago: 'сегодня', next: null, left: null, leftDays: null }], '2 two papers in one photo, one answer; the oil by the newest');
    await checkTypes(w, 'the end');
}

/* ======================= 6. a paper from the phone app ======================= */

async function checkApp(w) {
    if (!w.b) {                                             // --only=6
        fs.writeFileSync(w.file('tg', 'out', 'chat.json'), JSON.stringify({ chat_id: CHAT, bound_at: T0 - DAY, bind_n: 1 }));
        await w.bridgeUp();
    }
    const up = () => list(w.file('tg', 'in', 'up')), pile = () => list(w.file('tg', 'out', 'papers')), told = () => readJ(w.file('tg', 'in', 'papers.json')) || { v: 1, seen: 0, gone: [] };
    const jobsOf = (id) => w.jobs().filter((j) => j.up === id), counts = () => w.cl.reqs.filter((q) => q.count).length;
    const pile0 = pile(), gone0 = told().gone, before = await w.app('papers');
    await until(async () => (await w.app('papers')).send.on, 'the bridge reads');
    is([(await w.app('papers')).send, before.waiting, Object.keys(await w.papers()).filter((k) => k === 'send' || k === 'waiting')], [{ on: true, why: null, max: { pages: 10, jpeg: 4194304, pdf: 15728640, note: 500 }, say: true }, [], []],
        '6 the app is told that a paper would be taken now; the site\'s own answer has neither field');

    // two pages and his words; Claude is asked, both stop before the answer
    const reads = w.cl.reads().length, p1 = jpg('toll-1'), p2 = jpg('toll-2'), at = NOW;
    w.cl.mode = 'hold';
    const id = await w.upload([p1, p2], 'NoteCanary из приложения\nи вторая строка'), j = await w.jobOf(id);
    await until(() => w.cl.reads().length === reads + 1, 'the request of the app\'s paper');
    await until(() => w.jobs().find((x) => x.up === id).pages.every((p) => p.name), 'the bridge has its copies');
    const ours = [id + '-1.jpg', id + '-2.jpg', id + '.json'];
    is([j.u, j.pages.map((p) => [p.f, p.mid, p.kind]), j.at, j.note, w.ups(), (await w.app('papers')).waiting], [[], [[null, null, 'photo'], [null, null, 'photo']], at, 'NoteCanary из приложения и вторая строка', [], [{ id, state: 'waiting', text: null, sentText: when(at), pages: 2 }]],
        '6 two pages and «send»: one job of the bridge with no message of Telegram behind it; the app has a row');
    const twice = [await w.send(id, 2, null), await w.page(id, 1, jpg('toll-9'))];
    is([twice.map((r) => [r.status, r.json]), jobsOf(id).length, up()], [[[200, { ok: true, id, known: true }], [200, { ok: true, known: true }]], 1, ours], '6 ... «send» and a page once more: known, nothing new; our copy stands until the paper is read');
    w.cl.mode = null;
    await w.again();
    const a = await w.done(id), n = a.n, q = w.cl.reads()[reads + 1], names = [n + '-1.jpg', n + '-2.jpg'], card = 'SellerCanary Putevi';
    is([w.cl.reads().length - reads, q.names, q.files.map((f, i) => f.equals([p1, p2][i])), q.note, q.fix, jobsOf(id).map((x) => [x.n, x.state, x.bills])], [2, ['toll-1', 'toll-2'], [true, true], 'NoteCanary из приложения и вторая строка', null, [[n, 'read', 2]]],
        '6 both stopped while Claude read: asked again with both pages and his words, still one job, both requests counted');
    ok(!w.tg.said.some((x) => x.text.indexOf(card) >= 0) && !list(w.file('tg', 'queue')).some((x) => x.indexOf('paper-' + n) === 0), '6 nothing is said of it in the chat: it is looked over in the app');
    const rec = await w.one(n), mine = await w.app('papers'), got = await appReq(w.srv.port, w.key, 'GET', 'paper?f=' + names[1]);
    is([rec.title, rec.total, rec.note, rec.sentText, rec.pages, names.map((x, i) => fs.readFileSync(w.file('papers', 'files', x)).equals([p1, p2][i])), got.status, got.buf.equals(p2)],
        ['Платная дорога', '61 700 дин', 'NoteCanary из приложения и вторая строка', when(at), names.map((x) => ({ href: '/ui/papers/' + x, pdf: false })), [true, true], 200, true], '6 one record with its own two pictures, his words and the time of «send»; the app gets the picture back');
    is([mine.waiting, mine.papers.filter((x) => x.id === n + '-1').length, told(), pile(), up()], [[], 1, { v: 1, seen: n, gone: gone0 }, pile0.concat(names).sort(), []],
        '6 the row became the paper; the bridge is told as of a photo, its folder has these pages and no other, nothing is left of the hand-over');

    // a PDF, without words; the app asks all the while: a row or the paper, never both
    const doc = pdf('parts-1'), counted = counts(), seen = [];
    let stop = false;
    w.cl.delay = 150;
    const id2 = await w.upload([doc]);
    const asking = (async () => {
        while (!stop) {
            const d = await w.app('papers'), job = jobsOf(id2)[0];
            seen.push((d.waiting.some((x) => x.id === id2) ? 'r' : '-') + (job && d.papers.some((x) => x.id === job.n + '-1') ? 'p' : '-'));
            await sleep(5);
        }
    })();
    const b = await w.done(id2), last = w.cl.reads().pop(), one = await w.one(b.n);
    await until(() => seen[seen.length - 1] === '-p', 'the paper in the app\'s answer');
    stop = true;
    await asking;
    w.cl.delay = 0;
    const turns = seen.filter((x, i) => x !== seen[i - 1]).join(' ');           // (for one answer there may be neither)
    ok(seen.indexOf('rp') < 0 && (turns === 'r- -p' || turns === 'r- -- -p'), '6 a PDF: the app has its row until the paper is there, never both', turns);
    is([counts() - counted, last.names, last.files[0].equals(doc), last.note, b.text, one.note, one.pages, fs.readFileSync(w.file('papers', 'files', b.n + '-1.pdf')).equals(doc), jobsOf(id2)[0].pages.map((p) => [p.f, p.mid, p.kind])],
        [1, ['parts-1'], true, null, null, null, [{ href: '/ui/papers/' + b.n + '-1.pdf', pdf: true }], true, [[null, null, 'doc']]], '6 ... counted first, read as it is, filed with its file');
    is([told(), pile(), up(), w.ups().sort()], [{ v: 1, seen: b.n, gone: gone0 }, pile0.concat(names, b.n + '-1.pdf').sort(), [], [id, id2].sort()], '6 ... the bridge is told, its folder is exact, the hand-over is gone');
    await checkTypes(w, 'papers from the app');

    // looked over in the app: he types the total, then says something else in words, and Claude reads the pages again with the old total
    const pid = n + '-1', of = async () => (await w.app('papers')).papers.find((x) => x.id === pid), said0 = w.tg.said.length;
    const set1 = await w.post('set', { id: pid, rev: (await of()).rev, set: { total: 61500, seller: 'SellerCanary Novi' } });
    is([set1.status, set1.json.paper.total, set1.json.paper.mine, (await w.one(n)).total, (await w.one(n)).seller], [200, '61 500 дин', ['total', 'seller'], '61 500 дин', 'SellerCanary Novi'], '6 he types the total and the seller in the app: the paper has them, on the site too');
    w.cl.mode = 'hold';
    const reads1 = w.cl.reads().length, say1 = upId(), r1 = await w.post('say', { id: pid, say: say1, text: 'пробег 9000 заново' });
    await until(() => w.cl.reads().length === reads1 + 1, 'the request of his words');
    const hold = await of();
    is([r1.status, r1.json, hold.busy, (await w.app('papers')).waiting, up()], [201, { ok: true }, 'Перечитываю', [], [say1 + '.json']], '6 his words: taken, the paper says that it is being read again');
    w.cl.mode = null;
    await w.again();
    const c = await w.done(say1), qc = w.cl.reads().pop(), now1 = await of();
    is([qc.fix, qc.names, qc.note, qc.former.papers[0].total, qc.former.papers[0].seller, qc.typed], ['пробег 9000 заново', ['toll-1', 'toll-2'], 'NoteCanary из приложения и вторая строка', 61500, 'SellerCanary Novi', 'entry 1: total, seller'], '6 ... Claude gets the pages, the paper as it stands and which fields are his');
    is([now1.total, now1.seller, now1.odo, now1.mine, now1.busy, now1.up, w.index().papers.filter((x) => x.n === n).map((x) => [x.id, x.last, x.read.total])], ['61 500 дин', 'SellerCanary Novi', '9 000 км', ['total', 'seller'], null, id, [[pid, c.n, 61700]]],
        '6 ... it read 61 700 once more: what he typed stands, the mileage is new, one record');
    const say2 = upId();
    await w.post('say', { id: pid, say: say2, text: 'сумма 62000' });
    await w.done(say2);
    is([(await of()).total, (await of()).mine, (await w.post('say', { id: pid, say: say2, text: 'сумма 62000' })).json], ['62 000 дин', ['seller'], { ok: true, known: true }], '6 words about the total itself: they are newer; the same «say» again is known');

    // a page more, «Всё верно», the restart of both
    const add = upId(), p3 = jpg('toll-3');
    await w.page(add, 1, p3);
    const r3 = await w.send(add, 1, undefined, pid);
    await w.done(add);
    const q3 = w.cl.reads().pop(), third = n + '-3.jpg';
    is([r3.status, q3.names, fs.readFileSync(w.file('papers', 'files', third)).equals(p3), (await w.app('papers')).papers.filter((x) => x.id.indexOf(n + '-') === 0).length, (await w.app('papers')).waiting], [201, ['toll-1', 'toll-2', 'toll-3'], true, 1, []], '6 a page added in the app: read with those before, one paper still');
    is([(await w.post('ok', { ids: [pid, b.n + '-1'] })).json, (await of()).ok, (await of()).warn, w.tg.said.slice(said0).filter((x) => !/^Вход на сайт/.test(x.text)).map((x) => x.text)], [{ ok: true }, true, [], []], '6 «Всё верно»; of all this not a word in Telegram');
    await checkTypes(w, 'papers corrected in the app');
    names.push(third);
    const gone1 = await w.post('delete', { id: b.n + '-1' }), left = await w.app('papers');
    is([gone1.status, await w.one(b.n), list(w.file('papers', 'files')).filter((x) => x.indexOf(b.n + '-') === 0), left.waiting, left.papers.some((x) => x.id === b.n + '-1'), told().gone.indexOf(b.n) >= 0], [200, undefined, [], [], false, true],
        '6 deleted in the app: the paper goes from the records, the files and the app, and the bridge is told');
    NOW += 2 * MIN;
    await until(() => !jobsOf(id2).length && pile().indexOf(b.n + '-1.pdf') < 0, 'the bridge forgets the deleted paper of the app');
    const late = await w.send(id2, 1, null);
    await sleep(150);
    is([late.status, late.json, jobsOf(id2).length, up(), pile()], [200, { ok: true, id: id2, known: true }, 0, [], pile0.concat(names).sort()], '6 ... its id stays known: a «send» that comes again makes no second paper');

    // a picture that the bridge refuses: said in the chat with the app's words, a row that says why
    const huge = jpg('huge-1'), asked = w.cl.reqs.length, at3 = NOW;
    huge.writeUInt16BE(9000, 9);
    const id3 = await w.upload([huge], 'снято издалека'), words = 'слишком большая картинка';
    await w.toldOf('Документ из приложения не прочитан: ' + words);
    await until(() => !up().length, 'the hand-over of a paper that failed goes too');
    is([jobsOf(id3).map((x) => [x.state, x.why, x.bills]), (await w.app('papers')).waiting, w.cl.reqs.length - asked, w.ups().indexOf(id3) >= 0], [[['failed', 'pixels', 0]], [{ id: id3, state: 'failed', text: words, sentText: when(at3), pages: 1 }], 0, true],
        '6 a picture of 9000 pixels: not asked, said in the chat with the app\'s words, the row says why');
    const lost = (await w.get('/ui/api/papers')).json.unread, n3 = jobsOf(id3)[0].n;
    is([lost, (await appReq(w.srv.port, w.key, 'GET', 'paper?f=' + n3 + '-1.jpg')).buf.equals(huge)], [[{ id: n3 + '-1', sentText: when(at3), why: words, note: 'снято издалека', pages: [{ href: '/ui/papers/' + n3 + '-1.jpg', pdf: false }] }], true], '6 ... and the picture itself is on the site until he deletes it');
    // another one, without words; the app deletes it by its own id
    const id5 = await w.upload([huge]), unread = async () => ((await w.get('/ui/api/papers')).json.unread || []).length;
    await until(async () => await unread() === 2, 'the second one');
    await checkTypes(w, 'papers that could not be read');
    const n5 = jobsOf(id5)[0].n, gone5 = await w.post('delete', { id: id5 });
    await until(() => { NOW += MIN; return !jobsOf(id5).length && !pile().some((x) => x.indexOf(n5 + '-') === 0); }, 'the bridge forgets it');
    is([gone5.status, await unread(), list(w.file('papers', 'unread')).filter((x) => parseInt(x, 10) === n5), told().gone.indexOf(n5) >= 0], [200, 1, [], true], '6 ... one that could not be read deleted in the app by the upload\'s id: it is gone on both sides');

    // no chat bound: read all the same, the row becomes the paper, nothing is said
    await RC.formPost(w.srv, '/tg/unbind', {});
    await until(() => (readJ(w.file('tg', 'out', 'chat.json')) || {}).chat_id === null, 'the chat is unbound');
    await until(() => w.tg.said.some((x) => /^Этот чат отвязан от сервера/.test(x.text)), 'the chat is told so');       // the last thing it hears
    const said = w.tg.said.length, p4 = jpg('shot-77'), id4 = await w.upload([p4]), j4 = await w.jobOf(id4);
    await until(async () => (await w.app('papers')).papers.some((x) => x.id === j4.n + '-1'), 'the app\'s paper without a chat');
    await until(() => told().seen >= j4.n && !up().length, 'the bridge is told of it');
    await sleep(300);
    const end = await w.app('papers');
    is([end.waiting.map((x) => x.id), end.papers.filter((x) => x.id === j4.n + '-1').map((x) => x.title), fs.readFileSync(w.file('papers', 'files', j4.n + '-1.jpg')).equals(p4), jobsOf(id4).map((x) => x.state), w.tg.said.length - said],
        [[id3], ['Снимок 77'], true, ['read'], 0], '6 the chat unbound: the app\'s paper is read all the same, its row becomes the paper, nothing is said');
}

/* ======================= 7. something said (server/VOICE.md) ======================= */

/** His words: nobody else's business, and in no file once the job is over. As beginnings, in small letters. */
const ODD = 'Подвёз Зоренку с любовником, ShoutCanary, зюзюкнули рассолу на обшивку, химчистка салона вышла в 10000 динаров';
const MARKS = ['shoutcanary', 'зоренк', 'любовник', 'зюзюк', 'рассол', 'обшивк', 'подвёз', 'подвез', 'откажи', 'сломай'];
/** Which files of a data folder have a word of his, in their name or inside, plain or as \\uXXXX. */
function oddIn(dir) {
    const l = [], esc = (m) => m.replace(/[^ -~]/g, (c) => '\\u' + c.charCodeAt(0).toString(16).padStart(4, '0'));
    (function walk(d) { list(d).forEach((x) => {
        const f = path.join(d, x), st = fs.lstatSync(f);
        if (st.isDirectory()) return walk(f);
        if (!st.isFile()) return undefined;
        const t = (x + '\n' + fs.readFileSync(f, 'utf8')).toLowerCase();
        return MARKS.some((m) => t.indexOf(m) >= 0 || t.indexOf(esc(m)) >= 0) ? l.push(path.relative(dir, f)) : undefined;
    }); })(dir);
    return l.sort();
}
const oddLogs = () => { const t = LOGS.concat(SAID).join('\n').toLowerCase(); return MARKS.filter((m) => t.indexOf(m) >= 0); };

async function checkSaid(w) {
    if (!w.b) await w.bridgeUp();
    const tell = async (text, o) => { const id = upId(), r = await w.post2('say', Object.assign({ id, text, at: NOW - 60000, tz: 'Europe/Belgrade' }, o)); if (r.status !== 201) throw new Error('say ' + r.status + ' ' + r.text); return id; };
    const hand = (id) => path.join('tg', 'in', 'up', id + '.json'), jobsOf = (id) => w.jobs().filter((j) => j.up === id), mine = async (id) => (await w.app('papers')).papers.filter((x) => x.said === id);
    /** Its job, once it is over, the hand-over gone and the record there (the look at the jobs does them one after the other). */
    const over = (id) => until(async () => { const j = jobsOf(id)[0]; return j && j.state !== 'new' && !fs.existsSync(w.file(hand(id))) && (j.state === 'failed' || (await mine(id)).length) && j; }, 'the end of something said');
    const row = async (id) => (await w.app('papers')).waiting.find((x) => x.id === id);
    await until(async () => (await w.app('papers')).send.say, 'the app is told that it may send what is said');
    const chat = w.said();
    await w.post2('me', { tone: 'mate' });

    // Claude is asked, both stop before the answer
    const reads = w.cl.reads().length;
    w.cl.mode = 'hold';
    const id = await tell(ODD), again = await w.post2('say', { id, text: ODD, at: NOW, tz: 'Europe/Belgrade' });
    await until(() => w.cl.reads().length === reads + 1, 'the request of something said');
    is([oddIn(w.dir), again.json, (await row(id)).state, jobsOf(id).length], [[hand(id)], { ok: true, id, known: true }, 'waiting', 1], '7 while Claude thinks his words are in the hand-over, and in no other file of the whole folder; the same one again is known');
    await w.again();
    await until(() => w.cl.reads().length === reads + 2, 'the request after the start');
    is(oddIn(w.dir), [hand(id)], '7 ... also after both were stopped and started');
    w.cl.mode = null;
    await w.again();
    const j = await over(id), [p] = await mine(id);
    is([j.state, j.bills, jobsOf(id).length, p.title, p.total, p.seller, p.note, p.items.map((x) => x.name), p.pages, p.src, await row(id)], ['read', 3, 1, 'Химчистка салона', '10 000 дин', null, null, [], [], 'say', undefined], '7 one record of the car alone, though Claude gave all of it back');
    ok(/^Записал: химчистка салона, 10 000 дин$/.test(p.line), '7 ... and the line for him', p.line);
    is([oddIn(w.dir), oddLogs(), w.said()], [[], [], chat], '7 it is over: not a word of it in any file, in the logs or in the chat');
    await checkTypes(w, 'something said');

    // no record: a refusal, an answer that breaks its form (twice), and what is remembered
    const no = {};
    for (const [k, t] of [['refused', 'откажи: ' + ODD], ['answer', 'сломай: ' + ODD]]) { const x = await tell(t); const e = await over(x); no[k] = [e.state, e.why, e.bills, (await row(x)).text, (await mine(x)).length]; }
    is(no, { refused: ['failed', 'refused', 1, 'Не вышло это разобрать. Скажи проще: что сделал и сколько вышло', 0], answer: ['failed', 'answer', 2, 'Так и не вышло записать. Скажи ещё раз', 0] }, '7 a refusal, a broken answer: a row in his own tone, no record');
    // (nobody has the words but the server: they are on «Документы» until he deletes them there)
    const heap = ((await w.papers()).unread || []).filter((x) => x.said);
    await checkTypes(w, 'words that came to nothing');
    is([heap.map((x) => [x.said, x.note.indexOf(ODD) >= 0]), oddIn(w.dir).every((f) => /^papers\/unread\/\d+\.json$/.test(f)), oddLogs()], [[[true, true], [true, true]], true, []], '7 ... the words of both stay on «Документы», and in no log');
    for (const x of heap) await RC.formPost(w.srv, '/papers/delete', { id: x.id });
    is([oddIn(w.dir), ((await w.papers()).unread || []).filter((x) => x.said).length, oddLogs()], [[], 0, []], '7 ... and not a word of it left once he has deleted them');
    const m = await tell('запомни, считаю в евро'), e1 = await over(m), said1 = (await row(m)).text, me = await w.app('me');
    is([e1.why, said1, me.tone, me.lines.map((x) => x.text).length], ['memory', 'Запомнил: Обычная валюта: EUR', 'mate', 1], '7 «запомни»: a row that says so, and a line of its own');
    const x2 = await tell('химчистка 120'), e2 = await over(x2);
    ok(/Обычная валюта/.test(w.cl.reads().pop().asked), '7 ... which Claude is told of from then on');
    is([(await mine(x2))[0].total, e2.state, (await w.post2('me', { forget: 'all' })).json.lines], ['120 €', 'read', []], '7 ... the next sum is in euros; forgotten when he says so');

    // a work: the table of the car's state has it, and the answer both lines
    const padsRow = async () => (await w.app('health')).rows.find((x) => x.id === 'pads_front'), was = await padsRow(), work = await tell('поменял передние колодки 9000');
    await over(work);
    const [wp] = await mine(work), now1 = await padsRow();
    is([was.last, /9 000/.test(wp.line), /^Обновил: передние колодки/.test(wp.table), now1.last && now1.history[0].papers, now1.history[0].src], [null, true, true, [wp.id], 'paper'], '7 a work that was said: its record has the line for him and the line of the table, and the table has the work');
    const gone = await w.post('delete', { id: wp.id });
    is([gone.status, /больше нет данных/.test(gone.json.health), (await padsRow()).last], [200, true, null], '7 ... deleted: the table takes it back and says so');

    // a day without money: his words wait in their one file, and go when the month is another
    const spend = (usd) => { const f = w.file('tg', 'out', 'papers.json'), d = readJ(f); d.spent['202612'] += usd; fs.writeFileSync(f, JSON.stringify(d)); };
    await w.b.close();
    const late = await tell('ещё химчистка 7000, ' + ODD);
    spend(10);
    await w.bridgeUp();
    await until(async () => ((await row(late)) || {}).text, 'why it waits');
    const asked = w.cl.reads().length;
    is([oddIn(w.dir), (await row(late)).text, (await w.app('papers')).send.say, jobsOf(late)[0].bills], [[hand(late)], 'лимит на чтение в этом месяце исчерпан, прочитаю с 1-го числа', false, 0], '7 no money left: it waits in the hand-over, the app says why and takes no new one');
    await w.b.close();
    spend(-10);
    await w.bridgeUp();
    await over(late);
    is([(await mine(late))[0].total, w.cl.reads().length - asked, oddIn(w.dir), oddLogs()], ['7 000 дин', 1, [], []], '7 ... read once there is some, and nothing of it is left');

    // how often something is to be changed: his own intervals in the table, the very marks that the app makes
    const iv = async () => (await w.app('health')).rows.filter((x) => x.interval && x.interval.by === 'owner').map((x) => x.id + ' ' + x.interval.km).sort(), files = () => readJ(w.file('papers', 'marks.json'));
    is(await iv(), [], '7 no interval of his own yet');
    const t1 = await tell('масло и фильтра каждые 4 тысячи, коробка и раздатка каждые 40 тысяч');
    await over(t1);
    const r1 = await until(async () => { const x = await row(t1); return x.state === 'failed' && x; }, 'its row');
    is([r1.state, r1.kind, r1.written, r1.text, await iv()], ['failed', 'interval', true, 'Записал: масло, воздушный и салонный фильтр каждые 4 000 км; масло в коробке и раздатке каждые 40 000 км', ['air_filter 4000', 'cabin_filter 4000', 'gearbox_oil 40000', 'oil 4000', 'transfer_oil 40000']], '7 intervals that he said: marks of his own, and the row says so and is no failure');
    // the receiver was killed after the marks and before the hand-over went: the same marks again change nothing
    const kept1 = JSON.stringify(files()), man = w.file(hand(t1)), ups = w.file('papers', 'uploads.json');
    await w.srv.close();
    const u = readJ(ups);
    fs.writeFileSync(ups, JSON.stringify(Object.assign({}, u, { ups: u.ups.filter((x) => x.id !== t1) })));
    fs.writeFileSync(man, JSON.stringify({ v: 1, id: t1, at: NOW, note: null, pages: [], say: { text: 'x', at: NOW, tz: 'Europe/Belgrade' } }));
    await w.recvUp();
    await until(() => !fs.existsSync(man), 'the hand-over goes again');
    is([JSON.stringify(files()) === kept1, jobsOf(t1).length], [true, 1], '7 ... killed between the marks and the end of the hand-over: nothing is written twice');
    const t2 = await tell('химчистка 9000, масло каждые 5 тысяч');
    await over(t2);
    const [p2] = await mine(t2);
    is([p2.total, p2.line, (await iv())[3]], ['9 000 дин', 'Записал: химчистка салона, 9 000 дин. Масло каждые 5 000 км', 'oil 5000'], '7 a record and an interval in one breath: both are there, and the line tells of both');
    const t3 = await tell('верни как было');
    await over(t3);
    await until(async () => (await row(t3)).state === 'failed', 'its row');
    is([(await row(t3)).text, (await row(t3)).written, (await iv()).length], ['Вернул расчёт: масло', true, 4], '7 «верни как было»: his last one is put away, the others stay');
    // by hand in the app, after he said it and before the answer: that stays
    const H1 = await w.app('health'), hid = upId(), m1 = await w.post2('health/mark', { id: hid, rev: H1.rev, do: 'interval', row: 'oil', km: 7000, months: null });
    const t4 = await tell('масло каждые 6 тысяч', { at: NOW - 60000 });
    await over(t4);
    is([m1.status, (await iv())[3]], [201, 'oil 7000'], '7 what he has set by hand since then stays as he left it');
    is([(await w.post2('health/mark', { id: upId(), rev: (await w.app('health')).rev, do: 'undo', of: files().cars[H1.car].list.filter((x) => x.do === 'interval' && x.rows[0] === 'gearbox_oil')[0].id })).status, (await iv()).indexOf('gearbox_oil 40000')], [201, -1], '7 one that was said is undone in the app like any other mark');
    // a car that is not there any more when the answer comes
    await w.b.close();
    const t5 = await tell('масло каждые 9 тысяч'), m5 = readJ(w.file(hand(t5)));
    is([m5.say.cars.length > 0, m5.say.cars.some((x) => x.here), m5.say.mine.all.indexOf('oil') >= 0], [true, true, true], '7 the hand-over tells the bridge which cars there are, and what is his own');
    m5.say.cars = [{ car: 'fedcba9876543210', here: true, names: [] }];
    fs.writeFileSync(w.file(hand(t5)), JSON.stringify(m5));
    await w.bridgeUp();
    await over(t5);
    const r5 = await until(async () => { const x = await row(t5); return x.state === 'failed' && x; }, 'its row');
    is([r5.kind, r5.text, (await iv())[2]], [undefined, 'Срок записать не вышло. Поставьте его в «Состоянии»', 'oil 7000'], '7 no such car: nothing is written, and he is not told that it was');
    // six works with one interval are two marks (health.js mark()), and one thing said: the words undo both
    await over(await tell('фильтра и коробка и раздатка и редуктор и муфта каждые 30 тысяч'));
    const six = await iv();
    await over(await tell('верни как было'));
    is([six, files().cars[H1.car].list.filter((x) => x.do === 'interval').slice(-4).map((x) => x.rows.length), await iv()], [['air_filter', 'axle_oil', 'cabin_filter', 'coupling_oil', 'gearbox_oil'].map((x) => x + ' 30000').concat('oil 7000', 'transfer_oil 30000'), [4, 2, 4, 2], ['oil 7000']], '7 six works at once and «верни как было»: all six are back');
    const q1 = await tell('масло каждые 0 тысяч');
    await over(q1);
    is([(await row(q1)).kind, (await row(q1)).written, await iv()], ['interval', undefined, ['oil 7000']], '7 a question about an interval: the row does not say that something was written');
    is(LOGS.filter((x) => /"said"/.test(x) && /oil|4000|40000/.test(x)).length, 0, '7 ... and no row and no number of it in the logs');
    await checkTypes(w, 'intervals that were said');

    // his words about a record that was said go the way of the papers, and are kept no longer
    w.cl.mode = 'hold';
    const fix = upId(), r = await w.post('say', { id: p.id, say: fix, text: 'итог 12000: ' + ODD }), before = w.cl.reads().length;
    await until(() => w.cl.reads().length === before + 1, 'the request of the correction');
    await until(() => !fs.existsSync(w.file(hand(fix))), 'the hand-over of the correction');
    is([r.status, oddIn(w.dir)], [201, [path.join('tg', 'out', 'papers.json')]], '7 words about it: while they are read they are in the bridge\'s job, and nowhere else');
    w.cl.mode = null;
    await w.again();
    await until(async () => { const y = (await mine(id))[0]; return y && !y.busy && w.jobs().find((z) => z.up === fix).state !== 'new'; }, 'the correction is filed');
    const [c] = await mine(id);
    is([c.id === p.id, c.total, c.title, c.seller, c.items.map((x) => x.name), c.unclear, c.line, oddIn(w.dir), oddLogs()], [true, '12 000 дин', 'Химчистка салона', null, ['Работа'], null, null, [], []], '7 ... over: the record is corrected, and of his words there is nothing in any file or log');
    // two more of them, and the record deleted meanwhile
    w.cl.mode = 'hold';
    const fix2 = upId();
    await w.post('say', { id: p.id, say: fix2, text: ODD });
    await until(() => w.jobs().some((z) => z.up === fix2 && z.bills), 'the job of the second correction');
    await w.post('delete', { id: p.id });
    w.cl.mode = null;
    await w.again();
    NOW += 2 * MIN;
    await until(() => !oddIn(w.dir).length, 'the words of a deleted record go');
    is([(await mine(id)).length, oddIn(w.dir), oddLogs(), w.said()], [0, [], [], chat], '7 ... deleted while his words were read: they go with it');
    await checkTypes(w, 'the end of something said');
}

/** Each field of the papers' types came by. */
function checkPlaces() {
    const want = [].concat(places(TYPES.Papers, 'Papers'), places(TYPES.Paper, 'Paper'), places(TYPES.PapersState, 'PapersState'), places(TYPES.CarService, 'CarService'), places(TYPES.CarHealth.props.service.type, 'CarHealth.service'), ['Tg.papers=some', 'Tg.sent[].kind=some']);
    // (a group is bound only from before 0.50.0: report_check.js)
    // (never null here: a car's oil without an oil change is papers_check.js section 9's; a paper has no car only before the first trip)
    const no = want.filter((x) => !SEEN.has(x) && ['CarService.oil=null', 'Paper.car=null', 'PapersState.group=some'].indexOf(x) < 0);
    ok(!no.length && want.length > 60, '3 every field of Papers, Paper, PapersState and CarService came with a value, and as null where it may be null (' + want.length + ')', no);
    const kinds = Object.keys(TYPES).length;
    ok(kinds > 25 && misfits({ on: 1, why: null, seen: true, more: 1 }, { name: 'PapersState' }, 'PapersState', new Set()).length === 3, '3 ... and the check itself sees a wrong type, a missing and an unknown field (' + kinds + ' types)');
}

/* ======================= 4. killed again and again ======================= */

/** The two as processes of their own: a run that ends early (a throw, the watchdog) leaves none of them behind. */
const KIDS = new Set();
process.on('exit', () => KIDS.forEach((k) => { try { k.kill('SIGKILL'); } catch (e) { /* gone */ } }));

/** One of the two as a process of its own, on the real clock. way-...: one of the three of section 8, on the clock whose distance from the real one is in the file `clock`. */
async function child(what, dir, tg, cl, auth, api) {
    const sink = (l) => fs.appendFileSync(path.join(dir, what + '.log'), l), late = path.join(dir, '..', 'clock');
    let off = 0;
    const now = () => { const v = fs.existsSync(late) ? Number(fs.readFileSync(late, 'utf8')) : NaN; if (v) off = v; return Date.now() + off; };
    if (what === 'way-bridge') return TG.start({ env: Object.assign(bridgeEnv(dir), { RECV_CLAUDE_CARS: 'on' }), sink, over: Object.assign({ now }, bridgeOver(tg, cl)) });
    if (what === 'way-helper') {
        const line = await require(path.join(__dirname, 'lib', 'mqtt_broker.js')).start();
        return require(path.join(ROOT, 'server', 'cardata', 'main.js')).start({
            env: { CARDATA_DATA: path.join(dir, 'cardata'), CARDATA_KEYS: path.join(dir, '..', 'keys'), RECV_BMW_CLIENT_ID: BMW.CANARY.client }, sink,
            over: { now, sleep: (ms) => sleep(Math.min(50, Math.max(5, ms / 200))), auth, api, connect: () => line.connect(), timeoutMs: 5000, closeMs: 3000 }
        });
    }
    if (what === 'way-receiver') {
        const srv = await R.start({ env: Object.assign(recvEnv(dir), { RECV_CLAUDE_CARS: 'on' }), sink, over: { now, scrypt: RC.SCRYPT_FAST, reportFirstMs: 50, reportSweepMs: 300, reportPriceMs: 20 } });
        fs.writeFileSync(path.join(dir, '..', 'port'), String(srv.port));
        return srv;
    }
    if (what === 'bridge') return TG.start({ env: bridgeEnv(dir), sink, over: bridgeOver(tg, cl) });
    const srv = await R.start({ env: recvEnv(dir), sink, over: { scrypt: RC.SCRYPT_FAST, reportFirstMs: 50, reportSweepMs: 300, reportPriceMs: 20 } });
    fs.writeFileSync(path.join(dir, 'port'), String(srv.port));
    return srv;
}

async function checkKills() {
    const N = 10, ROUNDS = 15, dir = tmpDir(), tg = await fakeTelegram().start(), cl = await fakeClaude().start(), file = (...a) => path.join(dir, ...a), kids = {};
    NOW = Date.now();
    cl.delay = 40;
    fs.mkdirSync(file('tg', 'out'), { recursive: true });
    fs.writeFileSync(file('tg', 'out', 'chat.json'), JSON.stringify({ chat_id: CHAT, bound_at: NOW, bind_n: 1 }));
    // a phone, paired before the two go up as processes of their own
    const pre = await R.start({ env: recvEnv(dir), sink: (l) => LOGS.push(l), over: { scrypt: RC.SCRYPT_FAST } }), key = await phone(pre);
    await pre.close();
    const up = (what) => { const k = childProcess.spawn(process.execPath, [__filename, '--child', what, dir, tg.base, cl.base], { stdio: ['ignore', 'inherit', 'inherit'] }); k.gone = new Promise((r) => k.on('exit', r)); k.gone.then(() => KIDS.delete(k)); KIDS.add(k); kids[what] = k; };
    const down = async (what) => { kids[what].kill('SIGKILL'); await kids[what].gone; };
    const photos = Array.from({ length: N }, (v, i) => jpg('shot-' + i)), msgs = [];
    const index = () => (readJ(file('papers', 'index.json')) || { papers: [] }).papers, jobs = () => (readJ(file('tg', 'out', 'papers.json')) || { papers: [] }).papers;
    const sent = () => (readJ(file('tg', 'out', 'sent.json')) || { sent: [] }).sent.map((x) => x.id);
    /** Where a round ends: what is waited for, how long after it, who is killed. */
    const unfiled = () => jobs().some((j) => j.state === 'read' && !index().some((x) => x.n === j.n));
    const ends = [
        [() => cl.reads().length, 'grows', 5, ['bridge']],                  // while Claude reads
        [() => cl.answers, 'grows', 0, ['bridge']],                         // the answer is on its way, or just here
        [unfiled, 'is', 0, ['receiver']],                                   // the receiver takes it over
        [() => tg.said.length, 'grows', 0, ['bridge']],                     // the answer went to the chat, not written down yet
        [unfiled, 'is', 15, ['bridge', 'receiver']]
    ];
    let kills = 0;
    const at = [];
    /** The app in these rounds: each request again until it is answered, wherever the receiver listens by then. */
    const ask = async (method, p, body, type) => {
        for (let t0 = Date.now(), last = null; ; await sleep(20)) {
            try {
                const r = await appReq(Number(fs.readFileSync(file('port'), 'utf8')), key, method, p, body, type);
                if (r.status < 300 || (r.json && r.json.error === 'no_pages')) return r;
                last = r.status + ' ' + r.text;
            } catch (e) { last = e.code || e.message; }             // killed, or not up yet
            if (Date.now() - t0 > 30000) throw new Error('the app got no answer: ' + method + ' ' + p.split('?')[0] + ' ' + last);
        }
    };
    const sheets = [], inUp = () => list(file('tg', 'in', 'up')), jobOf = (x) => jobs().find((j) => j.up === x.id);
    /** A paper of the app: shot-<k> is what Claude reads of it. pages(): its pages are on the server; send(): «send» -> how often pages were said to be missing (each is sent once more, as the app does). */
    const sheet = (n) => {
        const k = 100 + sheets.length, x = { id: upId(), k, data: Array.from({ length: n || 1 }, (v, i) => jpg((i ? 'more-' : 'shot-') + k)) };
        const put = (i) => ask('POST', pageOf(x.id, i), x.data[i - 1], 'image/jpeg');
        x.pages = async () => { for (let i = 1; i <= x.data.length; i++) await put(i); };
        x.send = async () => {
            for (let r = null, again = 0; ; again++) {
                r = await ask('POST', 'upload/send', JSON.stringify({ id: x.id, pages: x.data.length }), 'application/json');
                if (r.status < 300) return again;
                for (const i of r.json.missing) await put(i);
            }
        };
        x.whole = async () => { await x.pages(); await x.send(); };
        sheets.push(x);
        return x;
    };
    /** Something said: one job, one record with its own sum, whatever dies, and no word of it left. */
    const things = [], thing = async () => {
        const x = { id: upId(), k: 7001 + things.length };
        things.push(x);
        const body = JSON.stringify({ id: x.id, text: 'химчистка ' + x.k + ' динаров, ' + ODD.replace(' вышла в 10000 динаров', ''), at: Date.now(), tz: 'Europe/Belgrade' });
        await ask('POST', 'say', body, 'application/json');
    };
    const going = [];
    up('receiver'); up('bridge');
    for (let i = 0; i < ROUNDS; i++) {
        const [look, how, ms, who] = ends[i % ends.length], was = look(), t0 = Date.now();
        if (i < N) { NOW = Date.now(); msgs.push(tg.photo(photos[i])); }
        if (i % 3 === 1) going.push(sheet().whole());              // a paper from the app on its way while they die
        if (i % 3 === 2) going.push(thing());                      // ... and something said
        while (Date.now() - t0 < 1500 && !(how === 'is' ? look() : look() > was)) await sleep(1);
        await sleep(ms + 2 * i);
        at.push(jobs().map((j) => j.state[0]).join('') + '/' + index().length);
        await Promise.all(who.map(down));
        if (who[0] === 'bridge') kills++;
        who.forEach(up);
    }
    await Promise.all(going);
    // K9: the receiver dies between the last page and «send»; the phone asks again when the new one has started and swept
    const k9 = sheet(2), born = () => { try { return fs.statSync(file('port')).mtimeMs; } catch (e) { return 0; } }, was = born();
    await k9.pages();
    await down('receiver');
    up('receiver');
    await until(() => born() !== was, 'K9 the receiver is up again');
    await sleep(800);
    is(inUp().filter((x) => x.indexOf(k9.id) === 0), [k9.id + '-1.jpg', k9.id + '-2.jpg'], '4 K9 the receiver died after the last page: the pages are there for the next one, no «send» yet');
    is(await k9.send(), 0, '4 K9 ... they count: «send» is taken at once');
    // K10: the bridge dies between the job and its own copy of the pages. Telegram is away, so it makes the job and goes no further
    await down('bridge');
    kills++;
    tg.away = true;
    up('bridge');
    const k10 = sheet();
    await k10.whole();
    await until(() => jobOf(k10), 'K10 the job of the app\'s paper while Telegram is away');
    is([[jobOf(k10) || { pages: [] }].map((j) => [j.state, j.bills, j.pages.map((p) => p.name)]), inUp().filter((x) => x.indexOf(k10.id) === 0)], [[['new', 0, [null]]], [k10.id + '-1.jpg', k10.id + '.json']], '4 K10 the job is on the disk, its page not copied yet, the hand-over stands');
    await down('bridge');                                           // (it sent nothing in this life: no answer can come twice of it)
    tg.away = false;
    // K11: the receiver dies between the job that names its pages and the removal of the hand-over: it is down while the bridge names them
    const k11 = sheet();
    await k11.whole();
    await down('receiver');
    up('bridge');
    await until(() => { const j = jobOf(k11); return j && j.pages.every((p) => p.name); }, 'K11 the bridge has its copy of the page');
    is(inUp().filter((x) => x.indexOf(k11.id) === 0), [k11.id + '-1.jpg', k11.id + '.json'], '4 K11 the bridge has its copy and took nothing of the hand-over away');
    up('receiver');
    const M = sheets.length, S = things.length;
    const all = () => jobs().length >= N + M + S && !things.some((x) => inUp().indexOf(x.id + '.json') >= 0) && jobs().every((j) => (j.state === 'read' ? index().some((x) => x.n === j.n) && (!!j.up || sent().indexOf('paper-' + j.n) >= 0) : j.state === 'failed' && j.told === j.why));
    await until(all, 'every photo is read and answered', 40000);
    await until(() => !inUp().length, 'the hand-overs are gone');
    await sleep(300);
    const by = msgs.map((m) => jobs().filter((j) => j.pages.length && j.pages[0].mid === m.message_id)), done = by.filter((l) => l.length === 1 && l[0].state === 'read').map((l) => l[0]);
    const mine = sheets.map((x) => jobs().filter((j) => j.up === x.id)), filed = sheets.filter((x, i) => mine[i].length === 1 && mine[i][0].state === 'read');
    const spoken = things.map((x) => jobs().filter((j) => j.up === x.id)), heard = things.filter((x, i) => spoken[i].length === 1 && spoken[i][0].state === 'read');
    is([spoken.map((l) => l.length).join(''), heard.map((x) => index().filter((y) => y.said === x.id).map((y) => y.paper.total).join()), oddIn(dir)], ['1'.repeat(S), heard.map((x) => String(x.k)), []], '4 each thing said is one job and one record with its own sum; no file has a word of it');
    is([by.map((l) => l.length).join(''), mine.map((l) => l.length).join(''), jobs().length, new Set(jobs().map((j) => j.n)).size], ['1'.repeat(N), '1'.repeat(M), N + M + S, N + M + S], '4 each photo is one job, each paper of the app too');
    ok(jobs().every((j) => j.state === 'read' || (j.state === 'failed' && j.why === 'tries' && j.bills === 3)), '4 ... read, or given up after three requests and told so', jobs().map((j) => [j.state, j.why, j.bills]));
    is(index().map((x) => x.id).sort(), done.concat(filed.concat(heard).map(jobOf)).map((j) => j.n + '-1').sort(), '4 each photo that was read is one record, each paper of the app too');
    const mixed = done.filter((j) => { const i = msgs.findIndex((m) => m.message_id === j.pages[0].mid), x = index().find((y) => y.n === j.n); return !x || x.paper.total !== 1000 + i || !fs.readFileSync(file('papers', 'files', x.files[0])).equals(photos[i]); });
    const pagesOf = (l) => l.reduce((a, x) => a + x.data.length, 0);
    is([mixed.length, list(file('papers', 'files')).length, list(file('tg', 'out', 'papers')).length], [0, done.length + pagesOf(filed), N + pagesOf(sheets)], '4 ... with its own sum and its own picture');
    const wrong = filed.filter((x) => { const y = index().find((z) => z.n === jobOf(x).n); return !y || y.paper.total !== 1000 + x.k || !x.data.every((d, i) => { try { return fs.readFileSync(file('papers', 'files', y.n + '-' + (i + 1) + '.jpg')).equals(d); } catch (e) { return false; } }); });
    is([wrong.map((x) => x.k), M >= 8, inUp(), (readJ(file('papers', 'uploads.json')) || { ups: [] }).ups.map((x) => x.id).sort()], [[], true, [], sheets.concat(things).map((x) => x.id).sort()],
        '4 ... a paper of the app with its own sum and its own pages, whatever died on its way; nothing is left of the hand-overs, their ids are kept');
    const asked = photos.map((p) => cl.reads().filter((q) => q.files.length && q.files[0].equals(p)).length);
    ok(asked.every((x) => x >= 1 && x <= 3) && jobs().every((j) => j.bills >= 1 && j.bills <= 3), '4 ... at most three billed requests each', asked);
    const asked2 = sheets.map((x) => cl.reads().filter((q) => q.files.length === x.data.length && q.files.every((f, i) => f.equals(x.data[i]))).length), said2 = sheets.map((x) => tg.said.filter((y) => y.text.indexOf('Снимок ' + x.k + ' ·') >= 0).length);
    ok(asked2.every((x) => x >= 1 && x <= 3) && cl.reads().every((q) => q.files.length <= 2) && said2.every((x) => x === 0), '4 ... the same for the app\'s papers: every request with all its pages, and not a word of them in the chat', [asked2, said2]);
    const words = msgs.map((m, i) => tg.said.filter((x) => x.text.indexOf('📄 Снимок ' + i + ' ·') === 0).length), twice = words.reduce((a, x) => a + Math.max(0, x - 1), 0);
    ok(done.every((j) => words[msgs.findIndex((m) => m.message_id === j.pages[0].mid)] >= 1) && twice <= kills, '4 ... an answer in the chat; twice only when the bridge died between sending and writing it down (' + twice + ' of ' + kills + ' kills)', words);
    if (VERBOSE) console.log('info 4 killed at (jobs/records): ' + at.join(' ') + '; requests ' + asked.join('') + ', of the app\'s ' + asked2.join('') + '; the month ' + JSON.stringify((readJ(file('tg', 'out', 'papers.json')) || {}).spent));
    await Promise.all(Object.keys(kids).map(down));
    const port = await R.start({ env: recvEnv(dir), sink: (l) => LOGS.push(l), over: { scrypt: RC.SCRYPT_FAST } }), d = (await RC.get(port, '/ui/api/papers')).json;
    is([d.papers.length, misfits(d, { name: 'Papers' }, 'Papers', SEEN)], [done.length + filed.length + heard.length, []], '4 the page has them all');
    ok(d.papers.every((p) => p.car === null), '4 ... of no car: none has driven yet');
    await port.close();
    ['bridge', 'receiver'].forEach((x) => LOGS.push(fs.readFileSync(file(x + '.log'), 'utf8')));
    await tg.stop();
    await cl.stop();
}

/* ======================= 8. the way of an interval ======================= */

async function checkWay() {
    const root = tmpDir(), dir = path.join(root, 'data'), file = (...a) => path.join(dir, ...a), kids = {}, CN = BMW.CANARY;
    const noon = Date.UTC(2026, 11, 10, 11, 0, 0);                      // Thu 10.12.2026 12:00 in Belgrade
    let off = noon - Date.now();
    const now = () => Date.now() + off, jump = (ms) => { off += ms; fs.writeFileSync(path.join(root, 'clock.new'), String(off)); fs.renameSync(path.join(root, 'clock.new'), path.join(root, 'clock')); };
    ['keys', 'data', 'data/tg', 'data/tg/out', 'data/cardata', 'data/cardata/in'].forEach((d) => fs.mkdirSync(path.join(root, d)));
    jump(0);
    const tg = await fakeTelegram().start(), cl = await fakeClaude().start(), f = await BMW.start({ now }), K = require(path.join(ROOT, 'server', 'cardata', 'keys.js'));
    const put = (name, value, unit) => K.LIST.filter((key) => { const x = K.take(key, { value, timestamp: new Date(now() - HOUR).toISOString() }, now()); return x && x.f === name; }).slice(0, 1).forEach((key) => f.put(key, value, unit, now() - HOUR));
    put('lock', 'SECURED', null); put('odo_km', '58210', 'km'); put('fuel_l', '33', 'l'); put('range_km', '410', 'km');
    fs.writeFileSync(file('tg', 'out', 'chat.json'), JSON.stringify({ chat_id: CHAT, bound_at: now(), bind_n: 1 }));
    const ALL = ['way-receiver', 'way-bridge', 'way-helper'], port = path.join(root, 'port');
    let srv = null;
    const up = async () => {
        fs.rmSync(port, { force: true });
        ALL.forEach((what) => { const k = childProcess.spawn(process.execPath, [__filename, '--child', what, dir, tg.base, cl.base, f.auth, f.api], { stdio: ['ignore', 'inherit', 'inherit'] }); k.gone = new Promise((r) => k.on('exit', r)); k.gone.then(() => KIDS.delete(k)); KIDS.add(k); kids[what] = k; });
        await until(() => fs.existsSync(port) && Number(fs.readFileSync(port, 'utf8')), 'the receiver is up', 15000);
        srv = { port: Number(fs.readFileSync(port, 'utf8')) };
        await until(async () => { try { return (await RC.get(srv, '/ui/api/app')).json.csrf; } catch (e) { return false; } }, 'the site answers');
    };
    const down = () => Promise.all(ALL.map((what) => { kids[what].kill('SIGKILL'); return kids[what].gone; }));
    await up();
    const table = async () => (await RC.get(srv, '/ui/api/health')).json, row = async (id) => (await table()).rows.find((x) => x.id === id) || { interval: {} }, term = async (id) => { const i = (await row(id)).interval; return [i.km, i.by]; };
    const site = async (p, body) => { const s = await RC.sessionOf(srv); return RC.send(srv, { method: 'POST', path: '/ui/api/' + p, body: JSON.stringify(body), headers: { cookie: s.cookie, 'x-csrf-token': s.csrf, origin: 'http://127.0.0.1:' + srv.port, 'sec-fetch-site': 'same-origin', 'content-type': 'application/json' } }); };
    /** Every message but those of a sign-in and of the trip itself. */
    const told = () => tg.said.filter((x) => !/^Вход на сайт|^Подключён телефон|\/t\/car-/.test(x.text)).map((x) => x.text);

    // the car drives, BMW is connected, and says what car it is
    for (const s of trip('20261210-0900-ff0001', now() - 2 * HOUR, [40, 30], [58000, 58200], 1)) is((await RC.upload(srv, TOK, s)).status, 201, '8 a trip of the car');
    await until(async () => { const t = await table(); return t.odo && t.odo.km >= 58000; }, 'the trip is in the table');
    is([(await table()).card.title, await term('oil')], [null, [10000, 'usual']], '8 before BMW: nothing is known of the car, the usual interval');
    await RC.formPost(srv, '/bmw/connect', {});
    await until(() => f.pending, 'BMW is asked for a code');
    f.approve();
    await until(() => f.count('poll') >= 1, 'the first poll');
    is(f.count('basic'), 0, '8 what car it is waits until the poll brought something');
    jump(3 * MIN);
    await until(async () => (await table()).card.title, 'the card by BMW');
    const basic = fs.readFileSync(file('cardata', 'out', 'basic.json'), 'utf8'), card = (await table()).card;
    is([f.count('basic'), card.by, card.title, card.values.engine && card.values.engine.slice(0, 3), card.values.awd, card.askField, /Canary|canary/.test(basic)], [1, 'bmw', 'BMW M240i xDrive', 'B58', true, 'gear', false], '8 BMW was asked once: the card, and one question for what BMW does not tell; nothing else of the answer is kept');
    is([await term('oil'), await term('axle_oil'), await term('gearbox_oil')], [[5000, 'car'], [40000, 'car'], [80000, 'usual']], '8 ... the intervals are counted for it, the gearbox is not known');

    // on the site: the gearbox, then one interval of his
    const c1 = await site('car/card', { id: upId(), rev: card.rev, set: card.askOptions[0].set }), m1 = await site('health/mark', { id: upId(), rev: (await table()).rev, do: 'interval', rows: ['oil'], km: 7000, months: null });
    is([c1.status, m1.status, c1.json.health.card.own.gear, await term('gearbox_oil'), await term('oil')], [201, 201, 'auto', [40000, 'car'], [7000, 'owner']], '8 the site: he names the gearbox and sets one interval');

    // Claude, once the card has stood for a while
    await until(() => ((readJ(file('tg', 'in', 'cars.json')) || { ask: [] }).ask[0] || { card: {} }).card.gear === 'auto', 'the card is put to the bridge');
    is(cl.reqs.filter((x) => x.car).length, 0, '8 Claude is not asked while he may still be filling the card in');
    await until(() => (readJ(file('tg', 'out', 'status.json')) || {}).cars, 'the bridge has looked');
    await sleep(500);
    for (let i = 0; i < 6 && !cl.reqs.some((x) => x.car); i++) { jump(11 * MIN); await sleep(700); }
    await until(async () => (await row('coolant')).interval.by === 'car', 'what Claude knows is in the table');
    const cars = cl.reqs.filter((x) => x.car), cool = (await row('coolant')).interval;
    is([cars.length, cool.km, cool.parts, await term('oil'), (await row('oil')).interval.usual.km, (await table()).rows.some((x) => x.id === 'belt')], [1, 100000, ['по данным Claude о моторе'], [7000, 'owner'], 5000, false], '8 Claude was asked once: the coolant is filled in, a looser oil is not believed, the car has no belt');
    ok(/M240i/.test(cars[0].car) && !new RegExp([CN.vin, CN.gcid, 'Canary', '582', CAR].join('|')).test(cars[0].car), '8 ... and the question has the card alone', cars[0].car);

    // by voice
    is([].concat(misfits(await table(), { name: 'CarTable' }, 'CarTable', new Set()), misfits(c1.json.health, { name: 'CarTable' }, 'CarTable', new Set())).filter((x) => !/: not in types\.ts$/.test(x)), [], '8 the table has every field that types.ts names, each of its type');
    const key = await phone(srv), app = async (method, p, body, type) => (await appReq(srv.port, key, method, p, type ? body : body && JSON.stringify(body), type || (body && 'application/json'))).json;
    await until(async () => (await app('GET', 'papers')).send.say, 'the app may send what is said');
    const words = 'МояФразаКанарейка масло и фильтра каждые 4 тысячи, коробка и раздатка и редуктор каждые 40 тысяч', said = upId();
    await app('POST', 'say', { id: said, text: words, at: now(), tz: 'Europe/Belgrade' });
    const r = await until(async () => { const x = (await app('GET', 'papers')).waiting.find((y) => y.id === said); return x && x.state === 'failed' && x; }, 'the answer to what he said') || {};
    is([r.kind, r.written, r.text], ['interval', true, 'Записал: масло, воздушный и салонный фильтр каждые 4 000 км; масло в коробке, раздатке и редукторе каждые 40 000 км'], '8 by voice: he is told what was written');
    const T = await app('GET', 'health');
    is(['oil', 'air_filter', 'cabin_filter', 'gearbox_oil', 'transfer_oil', 'axle_oil'].map((id) => { const i = T.rows.find((x) => x.id === id).interval; return [i.km, i.by]; }), [4000, 4000, 4000, 40000, 40000, 40000].map((k) => [k, 'owner']), '8 ... and the table has it, the site\'s 7 000 is replaced');
    await sleep(1000);
    is(told(), [], '8 no record of any work yet: questions in the table, not one message');

    // the paper with the oil change, 5 200 km ago
    const up1 = upId();
    await app('POST', pageOf(up1, 1), jpg('oilwork'), 'image/jpeg');
    await app('POST', 'upload/send', { id: up1, pages: 1 });
    await until(() => told().length, 'the reminder', 15000);
    const oil = await row('oil');
    is([oil.state, oil.last.km, oil.next.km, oil.next.by], ['due', 53000, 57000, 'owner'], '8 a paper with an oil change: due 4 000 km after it');
    ok(told().length === 1 && /Масло: пора/.test(told()[0]), '8 ... one message', told());
    await sleep(1000);
    jump(DAY);
    await sleep(1500);
    await down();
    await up();
    await sleep(1500);
    jump(3 * DAY);
    await sleep(1500);
    is([told().length, list(file('tg', 'queue')), (await row('oil')).state, await term('oil')], [1, [], 'due', [4000, 'owner']], '8 ... exactly one, also days later and after all three were killed and started');
    is([f.count('basic'), cl.reqs.filter((x) => x.car).length, f.count('mappings')], [1, 1, 1], '8 ... and neither BMW nor Claude was asked twice');
    await down();

    // every file, every log
    const logs = ALL.map((x) => fs.readFileSync(file(x + '.log'), 'utf8')), walk = (d) => [].concat(...fs.readdirSync(d, { withFileTypes: true }).map((e) => (e.isDirectory() ? walk(path.join(d, e.name)) : [path.join(d, e.name)])));
    const has = (words1) => walk(dir).filter((p) => { const t = fs.readFileSync(p, 'utf8'); return words1.some((x) => t.indexOf(x) >= 0); }).map((p) => path.relative(dir, p)).sort();
    is([has(['МояФраза', 'фильтра каждые', '4 тысячи']), has([CN.vin, CN.gcid, 'ColourCanary', 'CountryCanary', 'OptionCanary', 'ReasonCanary'])], [[], []], '8 in no file under data/: his words, the VIN, the account, the colour, the country, the options, Claude\'s own words');
    is(has(['M240i']), ['cardata/out/basic.json', 'tg/in/cars.json'].filter((x) => has(['M240i']).indexOf(x) >= 0), '8 ... the model only where the card is kept');
    const lines = logs.join('').split('\n').filter(Boolean).map((l) => { const x = JSON.parse(l); delete x.t; delete x.ms; delete x.port; return x; }), all = lines.map((x) => JSON.stringify(x)).join('\n');
    is(['M240i', 'xDrive', 'G42', 'B58', CN.vin, CN.gcid, 'Канарейка', 'масло', 'oil', 'gearbox', 'auto"', '4000', '40000', '53000', '58200', '8800', 'Canary', CAR + '"}', said, up1, key].filter((x) => all.indexOf(x) >= 0 && x !== CAR + '"}'), [], '8 ... and no log has the car\'s model, a VIN, a row, a number or a word');
    is(lines.filter((x) => x.lvl === 'error').map((x) => x.ev), [], '8 ... or an error');
    ok(/"ev":"tg_cars"/.test(all) && /"kind":"said"/.test(all) && /"ev":"health_remind"/.test(all), '8 ... and they are the logs of all that');
    LOGS.push(...logs);
    await Promise.all([tg.stop(), cl.stop(), f.stop()]);
}

/* ======================= 5. the logs ======================= */

function checkLogs() {
    is(oddLogs(), [], '5 not a word of what was said in the logs of any part of this run, or in the chat');
    // (the times, the port and the numbers of the jobs have any digits in them)
    const all = LOGS.join('').split('\n').filter(Boolean).map((l) => { const x = JSON.parse(l); delete x.t; delete x.n; delete x.ms; delete x.port; return JSON.stringify(x); }).join('\n');
    const bad = ['Canary', 'NOT-A-KEY', TOKEN, String(CHAT), '41300', '40000', '5240', '198.5', '26.4', '120.5', '1180', 'Полис', 'Снимок', 'Заказ', 'масло', 'пробег', 'file-', '.jpg', '.pdf', '61700', '62000', '23450', 'Платная', 'Запчасти', 'свечи', 'строка']
        .concat(KEYS, KEYS.map(sha), UPS).filter((x) => all.indexOf(x) >= 0);
    ok(/"ev":"report_papers"/.test(all) && /"ev":"tg_paper"/.test(all) && !bad.length, '5 the logs of both have no word, shop, sum, chat, key or file of his', bad);
    ok(/"ev":"app_upload"/.test(all) && /"kind":"app"/.test(all) && /"kind":"upload"/.test(all) && UPS.length > 10 && KEYS.length === 3, '5 ... and they are the logs of the app\'s papers too: none of their ids, no key of a phone (' + UPS.length + ' ids)');
    ok(!/refused log fields/.test(all) && !/"lvl":"error"/.test(all), '5 ... no refused field, no error', (all.split('\n').filter((l) => /refused log fields|"lvl":"error"/.test(l)))[0]);
    ok(!SAID.some((x) => /Canary-|undefined|null|NaN|\[object/.test(x)), '5 no key and no broken word in a message', SAID.filter((x) => /Canary-|undefined|null|NaN|\[object/.test(x))[0]);
    is(NET_BAD, [], '5 nothing but 127.0.0.1');
}

async function main() {
    const c = process.argv.indexOf('--child');
    if (c > 0) return child.apply(null, process.argv.slice(c + 1));
    const t0 = Date.now(), want = (n) => !ONLY || ONLY.has(n);
    setTimeout(() => { console.log('FAIL papers_e2e_check did not finish in 240 s'); process.exit(1); }, 240000).unref();
    try {
        const w = await world();
        if (want(1)) await checkWork(w);
        if (want(2)) await checkPump(w);
        if (want(6)) await checkApp(w);
        if (want(7)) await checkSaid(w);
        if (w.b) await w.end(); else await w.srv.close();
        if (want(8)) await checkWay();
        if (want(4)) await checkKills();
        if (!ONLY) { checkPlaces(); checkLogs(); }
    } finally { TMP.forEach((d) => fs.rmSync(d, { recursive: true, force: true })); }
    console.log((failed ? 'FAIL' : 'ok') + ' papers_e2e_check: ' + passed + ' passed, ' + failed + ' failed (' + ((Date.now() - t0) / 1000).toFixed(1) + ' s)');
    return process.exit(failed ? 1 : 0);
}

main();
