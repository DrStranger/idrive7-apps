'use strict';
/**
 * dash_web_check.js - checks the receiver's half of the owner's own dashboards (server/DASH.md; server/lib/dash_web.js, dash_store.js): the real
 * receiver in this process on 127.0.0.1, asked as the page asks it (a session, its token) and as the car does (Bearer, its User-Agent), with the
 * real checker (shared/dash/). Offline, every dashboard is made up here. The document's own rules are tools/dash_check.js's, the car's half
 * tools/user_dash_check.js's.
 *
 *   node tools/dash_web_check.js [--verbose] [--only=1,2,7]
 *
 * One line per failed check (every one with --verbose), exit 1 on any failure, an uncaught exception, an unhandled rejection or the 240 s watchdog.
 *   1. The small functions alone: versions, h= and e= of the car, the shape of a document (30,000 deep, 1e999, __proto__), a card's fields.
 *   2. The page's way: nothing yet; a new one; saved, saved again, saved twice the same; a copy, a name, sent, sent again, an older version read
 *      back, deleted. Every answer's shape, every word of a button.
 *   3. The car's way: the list, the file byte for byte what was sent, its two headers, 304, 404, another car's key, no key, f=2, a bad id, the
 *      methods, the limits.
 *   4. The states of a card, all of DASH.md's table, with the car played through h= and e=; its app's version from the User-Agent; a car that never asks.
 *   5. Two tabs: 409 and what may be done then; two saves at once; a tab that saves what another deleted.
 *   6. Two cars: each its own; what was drawn before a car was paired goes to the first; an unpaired car.
 *   7. Every POST: another site, no session, no token, a wrong one: refused, nothing changed. GET changes nothing.
 *   8. Hostile documents and forms: refused with a code, never a 500, never anything written; 10 MB; the 64 KB line.
 *   9. The limits: 30, 12 in the car, 20 versions, 999 versions.
 *  10. A full disk and a folder without rights: what was there stays; the car's list is whole or 404, never short, never a 5xx.
 *  11. The power cut after each single write of every change: a start on what is left finds everything in order, the car gets checked bytes.
 *  12. Damaged files: each alone.
 *  13. RECV_DASH=off and an image without shared/dash/: nothing exists, the files stay and come back; a copy of the folder is a backup.
 *  14. The pages: the new look's paths, the old look in words, the menu.
 *  15. The log: events, counts, codes; never a name, an id or a word of a dashboard.
 * Node 20 or later (the server runs Node 24).
 */
const fs = require('fs');
const os = require('os');
const path = require('path');
const crypto = require('crypto');

const ROOT = path.resolve(__dirname, '..');
const R = require(path.join(ROOT, 'server', 'receiver.js'));
const RC = require(path.join(__dirname, 'receiver_check.js'));
const W = require(path.join(ROOT, 'server', 'lib', 'dash_web.js'));
const St = require(path.join(ROOT, 'server', 'lib', 'dash_store.js'));
let CORE = null;
try { CORE = require(path.join(ROOT, 'shared', 'dash')); } catch (e) { CORE = null; }
if (!CORE) { console.log('info shared/dash is not here: a stand-in checker'); CORE = standIn(); }

const VERBOSE = process.argv.indexOf('--verbose') >= 0;
const ONLY = (() => { const a = process.argv.find((x) => x.indexOf('--only=') === 0); return a ? new Set(a.slice(7).split(',').map(Number)) : null; })();
const want = (n) => !ONLY || ONLY.has(n);
const ROOT_USER = !!(process.getuid && process.getuid() === 0);        // no right stops root

let failed = 0, passed = 0;
function ok(cond, name, detail) {
    if (cond) { passed++; if (VERBOSE) console.log('ok   ' + name); }
    else { failed++; console.log('FAIL ' + name + (detail !== undefined ? ' -- ' + String(typeof detail === 'string' ? detail : JSON.stringify(detail)).slice(0, 700) : '')); }
    return !!cond;
}
const is = (got, wanted, name) => ok(JSON.stringify(got) === JSON.stringify(wanted), name, 'got ' + JSON.stringify(got) + ' want ' + JSON.stringify(wanted));
process.on('uncaughtException', (e) => { console.log('FAIL uncaught exception: ' + (e && e.stack || e)); process.exit(1); });
process.on('unhandledRejection', (e) => { console.log('FAIL unhandled rejection: ' + (e && e.stack || e)); process.exit(1); });
setTimeout(() => { console.log('FAIL watchdog: not done in 240 s'); process.exit(1); }, 240000).unref();

const TMP = [];
function tmpDir() { const d = fs.mkdtempSync(path.join(os.tmpdir(), 'dash-web-')); TMP.push(d); return d; }
function chmodTree(d) {
    try { if (!fs.lstatSync(d).isDirectory()) return; fs.chmodSync(d, 0o700); } catch (e) { return; }
    fs.readdirSync(d, { withFileTypes: true }).forEach((x) => { if (x.isDirectory()) chmodTree(path.join(d, x.name)); });
}
const rmAll = () => TMP.forEach((d) => { try { chmodTree(d); fs.rmSync(d, { recursive: true, force: true }); } catch (e) { /* left */ } });
const sha256 = (b) => crypto.createHash('sha256').update(b).digest('hex');
const clone = (x) => JSON.parse(JSON.stringify(x));
const readJ = (f) => { try { return JSON.parse(fs.readFileSync(f, 'utf8')); } catch (e) { return null; } };
const ls = (d) => { try { return fs.readdirSync(d).sort(); } catch (e) { return []; } };

/** A checker of the same shape as shared/dash/, for a tree that has not got it yet. */
function standIn() {
    const check = (doc) => {
        const errors = [], bad = (code, text, el) => errors.push({ code, element: el || null, path: '', text });
        if (!doc || doc.format !== 'catdash') bad('format', 'Это не приборы.');
        else {
            if (doc.v !== 1) bad('v', 'Нужна новая версия.');
            if (typeof doc.name !== 'string' || !/^[A-Za-zА-Яа-яЁё0-9 .-]{1,24}$/.test(doc.name)) bad('name', 'Название: от 1 до 24 букв и цифр.');
            const els = Array.isArray(doc.elements) ? doc.elements : [];
            if (els.length > 64) bad('elements', 'Слишком много.');
            if (!els.some((e) => e && e.type === 'text' && /\{speed\}/.test(e.text))) bad('no_speed', 'Нет скорости.');
            els.forEach((e) => { if (!e || ['text', 'shape'].indexOf(e.type) < 0) bad('type', 'Не знаю такого.', e && typeof e.id === 'string' ? e.id : null); });
        }
        return { ok: !errors.length, errors, warnings: [], cost: { layers: 3, area: 0.3, shader: 100, pixels: 1000, fonts: 1, moving: 0, share: 0.2 } };
    };
    return {
        FORMAT: 'catdash', V: 1, SIZE: [1920, 720], LIMITS: { elements: 64, texts: 48, bytes: 65536 }, ELEMENTS: {}, check,
        compile: (doc) => ({ layout: { n: doc.elements.length }, theme: {}, notes: [] }),
        blank: (id) => ({ format: 'catdash', v: 1, need: [], id, rev: 1, name: 'Пустые', from: 'blank', for: 'panel', size: [1920, 720], strip: 'own', palette: { fg: '#FFFFFF', dim: '#888888', accent: '#00FFFF', track: '#222222' },
            elements: [{ id: 'speed', type: 'text', x: 760, y: 200, w: 400, h: 160, text: '{speed}', font: { face: 'calm', px: 150 }, align: 'center' }] })
    };
}

/* ---------------- the scene ---------------- */

const T0 = Date.UTC(2026, 11, 24, 17, 42, 0), MIN = 60000, HOUR = 60 * MIN;         // 24.12.2026 18:42 in Belgrade
let NOW = T0;
const CAR = 'car-dash01', TOK = 'd'.repeat(40), CAR2 = 'car-dash02', TOK2 = 'e'.repeat(40);
const APP = '0.40.0';
const LOGS = [];
const CANARY = 'КанарейкаZQ';                    // a dashboard's name: never in the log

/** One receiver on its own data. s.get / s.post: the owner's session; s.save: the page's save; s.ask / s.file: the car. */
async function scene(o) {
    const x = o || {}, s = { dir: x.dir || tmpDir(), srv: null };
    s.root = path.join(s.dir, 'dash');
    s.start = async (more) => {
        s.srv = await R.start({
            env: RC.envFor(s.dir, Object.assign({ RECV_TOKENS: x.tokens === undefined ? CAR + ':' + TOK : x.tokens, RECV_TZ: 'Europe/Belgrade', RECV_TG_SUMMARY: 'off' }, x.env, more)),
            sink: (l) => LOGS.push(l),
            over: Object.assign({ now: () => NOW, scrypt: RC.SCRYPT_FAST, reportFirstMs: 100 * HOUR, raceboxFirstMs: 100 * HOUR, dashCore: x.core || CORE }, x.over)
        });
        return s;
    };
    s.end = async () => { if (s.srv) await s.srv.close(); s.srv = null; };
    s.get = (p, extra) => RC.get(s.srv, p, extra);
    s.list = async (q) => (await s.get('/ui/api/dash' + (q || ''))).json;
    s.one = async (id, q) => { const r = await s.get('/ui/api/dash/' + id + (q || '')); return r.status === 200 ? r.json : r.status; };
    s.card = async (id, q) => (await s.list(q)).items.find((c) => c.id === id) || null;
    s.act = async (name, fields, headers) => { const r = await RC.formPost(s.srv, '/dash/' + name, fields, headers); return r.status === 303 ? r.headers.location : r.status; };
    s.save = (f, headers) => save(s.srv, f, headers);
    /** The car's question. o: { h, e, tok, app, f }. */
    s.ask = (o1) => {
        const y = o1 || {}, q = new URLSearchParams();
        if (y.f !== null) q.set('f', y.f || '1');
        if (y.h !== undefined) q.set('h', y.h);
        if (y.e !== undefined) q.set('e', y.e);
        return RC.send(s.srv, { path: '/api/v1/dash/index?' + q, headers: carHead(y.tok, y.app) });
    };
    s.file = (id, o1) => { const y = o1 || {}; return RC.send(s.srv, { path: '/api/v1/dash?id=' + id, headers: Object.assign(carHead(y.tok, y.app), y.etag ? { 'if-none-match': y.etag } : {}) }); };
    if (x.start !== false) await s.start();
    return s;
}
const carHead = (tok, app) => Object.assign({ authorization: 'Bearer ' + (tok || TOK) }, app === null ? {} : { 'user-agent': 'cat-clusters/' + (app || APP) + ' node/v8.16.2' });

const drop = (h) => { Object.keys(h).forEach((k) => { if (h[k] === null && k !== 'x-csrf-token') delete h[k]; }); return h; };
/** The page's save. f: { id, base, car, doc | text, type }. */
function save(srv, f, headers) {
    const b = '----dashweb' + crypto.randomBytes(6).toString('hex'), parts = [];
    ['id', 'base', 'car', '_csrf'].forEach((k) => { if (f[k] !== undefined) parts.push(Buffer.from('--' + b + '\r\nContent-Disposition: form-data; name="' + k + '"\r\n\r\n' + f[k] + '\r\n')); });
    if (f.doc !== undefined || f.text !== undefined) {
        parts.push(Buffer.from('--' + b + '\r\nContent-Disposition: form-data; name="file"; filename="dash.json"\r\nContent-Type: application/json\r\n\r\n'),
            Buffer.isBuffer(f.text) ? f.text : Buffer.from(f.text !== undefined ? f.text : JSON.stringify(f.doc)), Buffer.from('\r\n'));
    }
    parts.push(Buffer.from('--' + b + '--\r\n'));
    const h = drop(Object.assign({ authorization: RC.SESSION, 'content-type': f.type || 'multipart/form-data; boundary=' + b, origin: 'http://127.0.0.1:' + srv.port, 'sec-fetch-site': 'same-origin' }, headers || {}));
    return RC.request(srv, { method: 'POST', path: '/dash/save', body: f.raw || Buffer.concat(parts), headers: h });
}

/** A document that passes; o: { name, x (another drawing), broken (no speed: it can be saved, not sent), pad (letters in `edit`) }. */
function docOf(o) {
    const x = o || {}, d = clone(CORE.blank('u_000000'));
    d.name = x.name || 'Ночная';
    d.elements.push({ id: 'own', type: 'text', x: 100 + (x.x || 0), y: 596, w: 300, h: 40, text: 'OIL', font: { face: 'label', px: 24 } });
    if (x.broken) d.elements = d.elements.filter((e) => !/\{speed\}/.test(e.text || ''));
    if (x.pad) d.edit = { pad: 'x'.repeat(x.pad) };
    return d;
}
/** Saved and sent. -> its id. */
async function sentOne(s, o) {
    const r = await s.save({ id: '', base: 0, doc: docOf(o) });
    if (r.status !== 200) throw new Error('save ' + r.status + ' ' + r.text);
    const to = await s.act('send', { id: r.json.id });
    if (to !== '/dash/' + r.json.id + '?m=sent') throw new Error('send ' + to);
    return r.json.id;
}
const six = (id) => id.slice(2);
/** Every file under a folder with its bytes' hash. */
function tree(d) {
    const out = {}, walk = (p, r) => fs.readdirSync(p, { withFileTypes: true }).forEach((x) => { const f = path.join(p, x.name), n = r + x.name; if (x.isDirectory()) walk(f, n + '/'); else out[n] = sha256(fs.readFileSync(f)); });
    try { walk(d, ''); } catch (e) { /* none */ }
    return out;
}

/* ---------------- 1 ---------------- */

function pure() {
    is([W.versionCmp('0.40.0', '0.39.9'), W.versionCmp('0.9', '0.10.0'), W.versionCmp('0.40', '0.40.0'), W.versionCmp('x', '0.1'), W.versionCmp(null, '0.1.0')], [1, -1, 0, null, null], '1 versions: compared by their numbers; no version: null');
    is([W.appFor([]), W.appFor(undefined), W.appFor(['arc', 'nosuch', '__proto__'])], ['0.40.0', '0.40.0', '0.40.0'], '1 the app a file needs; a feature nobody knows breaks nothing');
    is(St.parseHave('7k2m9qs3.aa11bbo1.zzzzzzr999'), { '7k2m9q': { s: 's', rev: 3 }, aa11bb: { s: 'o', rev: 1 }, zzzzzz: { s: 'r', rev: 999 } }, '1 h= of the car');
    is(St.parseHave(''), {}, '1 h= empty: it has none');
    const bad = ['7k2m9q', '7k2m9qs0', '7k2m9qs1000', '7k2m9qx1', '7k2m9qs1.', '.7k2m9qs1', '7K2M9QS1', '7k2m9qs1 ', 'a'.repeat(5000), null, undefined, {}, new Array(14).join('aaaaaao1.') + 'aaaaaao1'];
    ok(bad.every((x) => St.parseHave(x) === null), '1 h= of any other form: nothing of it is taken', bad.filter((x) => St.parseHave(x) !== null));
    is([W.parseFault('u_7k2m9q.heavy'), W.parseFault('7k2m9q.no_speed'), W.parseFault('u_7k2m9q.'), W.parseFault('u_7k2m9q.<b>'), W.parseFault('x'), W.parseFault(null), W.parseFault('u_7k2m9q.' + 'a'.repeat(33))],
        [{ id: 'u_7k2m9q', code: 'heavy' }, { id: 'u_7k2m9q', code: 'no_speed' }, null, null, null, null, null], '1 e= of the car: the id with or without u_, a code of letters');
    // the longest line of the spec fits the car's link (200) and is taken whole
    const h = Array.from({ length: 12 }, (_, i) => 'abcde' + 'abcdefghijkl'[i] + 'r999').join('.'), line = '/api/v1/dash/index?f=1&h=' + h + '&e=u_abcdea.no_speed';
    ok(line.length <= 200 && Object.keys(St.parseHave(h)).length === 12, '1 twelve of them and a refusal: ' + line.length + ' characters of the 200 the car\'s link has', line.length);

    const deep = (n, a, b) => St.parse('{"format":"catdash","x":' + a.repeat(n) + b.repeat(n) + '}');
    is([deep(30000, '[', ']').bad, deep(15, '[', ']').bad, deep(16, '[', ']').bad], ['depth', undefined, 'depth'], '1 a document 30,000 deep: refused, no throw; 15 and the document itself are the last that pass');
    is([St.parse('').bad, St.parse('{').bad, St.parse('null').bad, St.parse('[]').bad, St.parse('7').bad, St.parse('"catdash"').bad, St.parse('{}').bad, St.parse('{"format":"other"}').bad], ['json', 'json', 'type', 'type', 'type', 'type', 'format', 'format'], '1 what is no document at all');
    is([St.parse('{"format":"catdash","a":1e999}').bad, St.parse('{"format":"catdash","__proto__":{"x":1}}').bad, St.parse('{"format":"catdash","a":[{"constructor":1}]}').bad, St.parse('{"format":"catdash","a":[' + '0,'.repeat(9000) + '0]}').bad],
        ['number', 'key', 'key', 'values'], '1 endless numbers, keys that reach into objects, 9,000 values');
    const a = St.about({ name: ' \u202eБ\u0000ad\n<b> ' + 'x'.repeat(50), from: '../x', thumb: 'javascript:1', need: ['arc', 5, '<', 'a'.repeat(99)] });
    ok(a.name.length <= 24 && !/[\u0000-\u001f\u202e]/.test(a.name) && a.from === null && a.thumb === null && JSON.stringify(a.need) === '["arc"]', '1 a card\'s fields from a hostile document: bounded, one line, nothing but a picture in thumb', a);
    is(St.about({}).name, 'Без имени', '1 no name');
    is(St.about({ thumb: 'data:image/png;base64,AAAA' }).thumb, 'data:image/png;base64,AAAA', '1 a picture as a data: address passes');
    is([W.REFUSED], [[]], '1 the log took the module\'s field names');
    ok(Object.keys(W.WHY).every((k) => /^[a-z0-9_-]{1,32}$/.test(k) && W.WHY[k]), '1 a word for every code of the car\'s refusal');
    const b = CORE.blank('u_abc123');
    ok(CORE.check(clone(b)).ok && b.id === 'u_abc123' && CORE.check(docOf()).ok && !CORE.check(docOf({ broken: 1 })).ok, '1 the documents of this check are what it takes them for', CORE.check(docOf()).errors);
}

/* ---------------- 2 ---------------- */

async function pageWay() {
    const s = await scene();
    let l = await s.list();
    is([l.car, l.items, l.leaving, l.message, l.trouble, l.needApp, l.max], [CAR, [], 0, null, null, '0.40.0', { all: 30, sent: 12, versions: 999, bytes: 65536 }], '2 nothing yet: the whole answer');
    is(l.cars, [{ car: CAR, paired: true, seen: null, asked: null, app: null, canDraw: null }], '2 ... the paired car, not heard yet');
    ok(!fs.existsSync(path.join(s.root, CAR)), '2 ... looking makes no folder for a car');
    const app = (await s.get('/ui/api/app')).json;
    is(app.modules.dash, true, '2 the frame knows of «Приборы»');

    let r = await s.save({ id: '', base: 0, doc: docOf() });
    const id = r.json && r.json.id;
    ok(r.status === 200 && r.json.ok === true && St.ID_RE.test(id) && r.json.n === 1 && r.json.at === NOW && r.json.car === CAR && r.json.check.ok === true && Array.isArray(r.json.check.errors) && r.json.check.cost && typeof r.json.check.cost.share === 'number', '2 a new one: 200, its id is the server\'s, n 1, the checker\'s answer', r.text);
    const onDisk = readJ(path.join(s.root, CAR, id + '.json'));
    ok(onDisk && onDisk.v === 1 && onDisk.n === 1 && onDisk.doc.id === id && onDisk.doc.rev === 1, '2 ... on the disk under that id, the id and the rev written into it', onDisk);
    is([(fs.statSync(path.join(s.root, CAR, id + '.json')).mode & 0o777).toString(8), (fs.statSync(path.join(s.root, CAR)).mode & 0o777).toString(8)], ['600', '700'], '2 ... nobody else on the server may read it');
    let c = await s.card(id);
    is([c.name, c.n, c.ok, c.errors, c.state, c.text, c.sent, c.edited, c.thumb, c.why, c.needApp], ['Ночная', 1, true, 0, 'draft', 'Черновик', null, false, null, null, null], '2 its card: a draft');

    NOW += MIN;
    r = await s.save({ id, base: 1, doc: docOf({ x: 10 }) });
    is([r.status, r.json.n, r.json.id], [200, 2, id], '2 saved again: n 2');
    r = await s.save({ id, base: 1, doc: docOf({ x: 10 }) });
    is([r.status, r.json.n], [200, 2], '2 the very same once more, as when the answer was lost: 200, still n 2');
    r = await s.save({ id, base: 2, doc: docOf({ x: 10, broken: 1 }) });
    ok(r.status === 200 && r.json.n === 3 && r.json.check.ok === false && r.json.check.errors.length > 0 && r.json.check.errors.every((e) => typeof e.code === 'string' && typeof e.text === 'string'), '2 without the speed: saved all the same (he is in the middle of it), with what is wrong', r.text);
    c = await s.card(id);
    ok(c.ok === false && c.errors > 0, '2 ... its card says so');
    is(await s.act('send', { id }), '/dash/' + id + '?m=e_check', '2 ... and it cannot be sent');
    ok(!fs.existsSync(path.join(s.root, CAR, id + '.sent.json')) && (await s.ask()).json.items.length === 0, '2 ... the car hears nothing of it');
    is((await s.one(id, '?m=e_check')).message, { code: 'e_check', tone: 'warn', text: W.MSG.e_check }, '2 ... the button\'s words');
    await s.save({ id, base: 3, doc: docOf({ x: 20 }) });

    let one = await s.one(id);
    is([one.id, one.n, one.doc.elements.find((e) => e.id === 'own').x, one.check.ok, one.versions, one.car.car, one.message, one.trouble], [id, 4, 120, true, [], CAR, null, null], '2 one of them with its document');
    is([await s.one('u_zzzzzz'), await s.one('b_bigmap'), await s.one(id, '?rev=1'), await s.one(id, '?rev=x')], [404, 404, 404, 404], '2 one that is not there, a version that was never sent: 404');

    is(await s.act('send', { id, n: '3' }), '/dash/' + id + '?m=e_newer', '2 «Отправить» from a page that shows an older draft: refused');
    is(await s.act('send', { id, n: '4' }), '/dash/' + id + '?m=sent', '2 «Отправить»');
    c = await s.card(id);
    is([c.sent && c.sent.rev, c.sent && c.sent.at, c.edited, c.state], [1, NOW, false, 'sent'], '2 ... rev 1, nothing edited since');
    is(await s.act('send', { id }), '/dash/' + id + '?m=same', '2 pressed twice: nothing new is made');
    is((await s.card(id)).sent.rev, 1, '2 ... still rev 1');
    NOW += MIN;
    await s.save({ id, base: 4, doc: docOf({ x: 30 }) });
    ok((await s.card(id)).edited === true, '2 changed after that: «edited»');
    await s.act('send', { id });
    one = await s.one(id);
    ok(one.sent.rev === 2 && one.versions.length === 1 && one.versions[0].rev === 1 && one.versions[0].bytes > 100 && one.versions[0].at === NOW - MIN && one.edited === false, '2 sent again: rev 2, the one before is kept, with the time it was sent', one.versions);
    const v1 = await s.one(id, '?rev=1'), v2 = await s.one(id, '?rev=2');
    is([v1.doc.elements.find((e) => e.id === 'own').x, v1.doc.rev, v2.doc.rev, v1.n], [120, 1, 2, 5], '2 an older version read back, and the one in the car; the card stays the draft\'s');
    // «Вернуть прежнюю»: its document saved as the draft
    const back = await s.save({ id, base: 5, doc: v1.doc });
    is([back.status, back.json.n], [200, 6], '2 the older one taken back as the draft');
    await s.act('send', { id });
    is([(await s.one(id)).sent.rev, (await s.ask()).json.items[0].rev], [3, 3], '2 ... and sent: a new rev, never an old one again');

    const cp = await s.act('copy', { id }), id2 = (/^\/dash\/(u_[a-z0-9]{6})\?m=copied$/.exec(cp) || [])[1];
    ok(id2 && id2 !== id, '2 «Копия»: a new one, the answer leads to it', cp);
    const cc = await s.one(id2);
    is([cc.name, cc.doc.name, cc.doc.id, cc.n, cc.sent, cc.state], ['Ночная 2', 'Ночная 2', id2, 1, null, 'draft'], '2 ... a draft with a name of its own');
    const cp3 = (/^\/dash\/(u_[a-z0-9]{6})/.exec(await s.act('copy', { id: id2 })) || [])[1];
    is((await s.card(cp3)).name, 'Ночная 3', '2 a copy of a copy');
    NOW += MIN;
    is([await s.act('rename', { id: id2, name: ' Город ' }), (await s.card(id2)).name, (await s.one(id2)).n], ['/dash/' + id2 + '?m=renamed', 'Город', 2], '2 a new name; it counts as a change');
    for (const n of ['', '   ', 'x'.repeat(25), 'a\u0000b', '\u202e', '😀']) is([await s.act('rename', { id: id2, name: n }), (await s.card(id2)).name], ['/dash/' + id2 + '?m=e_name', 'Город'], '2 a name that is none: ' + JSON.stringify(n).slice(0, 20));
    is([await s.act('rename', { id, name: 'Трасса' }), (await s.ask()).json.items[0].name, (await s.card(id)).edited], ['/dash/' + id + '?m=renamed', 'Ночная', true], '2 a name reaches the car only with the next «Отправить»');

    is(await s.act('delete', { id }), '/dash?m=deleted', '2 deleted');
    is([await s.card(id), await s.one(id), (await s.ask()).json.items, ls(path.join(s.root, CAR)).filter((f) => f.indexOf(id) === 0), ls(path.join(s.root, CAR, 'old'))], [null, 404, [], [], []], '2 ... from the list, from the car\'s list, from the disk with its versions');
    is([await s.act('delete', { id }), await s.act('send', { id }), await s.act('copy', { id }), await s.act('rename', { id, name: 'x' })], new Array(4).fill('/dash?m=e_gone'), '2 every button on one that is gone');
    is([await s.act('send', { id: '../x' }), await s.act('send', {}), await s.act('send', { id: id2, n: 'x' })], ['/dash?m=e_bad', '/dash?m=e_bad', '/dash/' + id2 + '?m=e_bad'], '2 a button without a proper id');
    is(await s.act('nosuch', { id: id2 }), 405, '2 a button that does not exist');
    l = await s.list('?m=deleted');
    is(l.message, { code: 'deleted', tone: 'muted', text: W.MSG.deleted }, '2 the words of a button');
    is((await s.list('?m=<script>')).message, null, '2 a code nobody knows says nothing');
    is((await s.list('?m=constructor')).message, null, '2 ... nor one every object has');
    is(l.items.map((x) => x.name), ['Город', 'Ночная 3'], '2 the newest change first');
    await s.end();
}

/* ---------------- 3 ---------------- */

async function carWay() {
    const s = await scene({ tokens: CAR + ':' + TOK + ',' + CAR2 + ':' + TOK2, over: { perCarBurst: 60, perCarRate: 0.001 } });
    let r = await s.ask();
    is([r.status, r.json], [200, { ok: true, format: 1, items: [] }], '3 nothing sent: an empty list');
    const id = await sentOne(s, { name: CANARY });
    r = await s.ask();
    const it = r.json.items[0], disk = fs.readFileSync(path.join(s.root, CAR, id + '.sent.json'));
    is([r.json.items.length, Object.keys(it), it.id, it.rev, it.name, it.need, it.bytes, it.sha], [1, ['id', 'rev', 'sha', 'bytes', 'need', 'name'], id, 1, CANARY, CORE.blank('u_000000').need || [], disk.length, sha256(disk)], '3 the list: one item, its six fields');
    ok(Buffer.byteLength(r.text) < 65536 / 12, '3 twelve of them fit the 64 KB the car keeps of an answer');
    const f = await s.file(id);
    ok(f.status === 200 && f.buf.equals(disk) && f.headers['x-sha256'] === it.sha && f.headers.etag === '"' + it.sha + '"' && f.headers['content-length'] === String(disk.length) && /^application\/json/.test(f.headers['content-type']), '3 the file: the bytes of the disk, ETag and X-Sha256 are their sum', f.headers);
    ok(CORE.check(JSON.parse(f.text)).ok && JSON.parse(f.text).id === id && JSON.parse(f.text).rev === 1, '3 ... and they pass the checker as they are');
    r = await s.file(id, { etag: f.headers.etag });
    is([r.status, r.buf.length, r.headers.etag], [304, 0, f.headers.etag], '3 the same ETag: 304, no body');
    is([(await s.file(id, { etag: '"x", W/' + f.headers.etag })).status, (await s.file(id, { etag: '"x"' })).status], [304, 200], '3 a list of tags; another tag');
    // the real ones: the templates of the app and the format's example go the whole way
    const T = path.join(ROOT, 'server', 'web', 'src', 'dash', 'templates'), real = ls(T).filter((x) => /\.json$/.test(x)).map((x) => path.join(T, x)).concat(path.join(ROOT, 'tools', 'fixtures', 'dash', 'example.json'));
    for (const p of real) {
        const doc = readJ(p), sv = await s.save({ id: '', base: 0, doc }), to = sv.json && sv.json.id ? await s.act('send', { id: sv.json.id }) : null, got = to ? await s.file(sv.json.id) : null;
        ok(doc && /m=sent$/.test(String(to)) && got.status === 200 && JSON.stringify(Object.assign(JSON.parse(got.text), { id: doc.id, rev: doc.rev })) === JSON.stringify(doc), '3 ' + path.basename(p) + ': saved, sent, taken by the car as it was drawn', [sv.status, to, got && got.status]);
        if (to) await s.act('delete', { id: sv.json.id });
    }
    // another car, no car, a wrong key
    is([(await s.ask({ tok: TOK2 })).json.items, (await s.file(id, { tok: TOK2 })).status, (await s.file(id, { tok: TOK2 })).json.error], [[], 404, 'none_yet'], '3 another car\'s key: neither the list nor the file');
    is([(await s.ask({ tok: 'f'.repeat(40) })).status, (await s.file(id, { tok: 'f'.repeat(40) })).status], [401, 401], '3 a key nobody knows: 401');
    const bare = await RC.send(s.srv, { path: '/api/v1/dash/index' });
    is([bare.status, bare.json.error], [401, 'no_token'], '3 no key');
    is([(await RC.get(s.srv, '/api/v1/dash/index')).status, (await RC.get(s.srv, '/api/v1/dash?id=' + id)).status], [401, 401], '3 the owner\'s session opens nothing of the car\'s');
    // the forms of the question
    is([(await s.ask({ f: '2' })).status, (await s.ask({ f: '2' })).json.error, (await s.ask({ f: '2' })).json.retry], [422, 'format_unsupported', 'later'], '3 f=2: later, perhaps');
    is([(await s.ask({ f: 'x' })).status, (await s.ask({ f: null })).status], [400, 200], '3 f that is no number; without f: 1');
    for (const x of ['', 'u_ABCDEF', 'u_abc12', 'u_abc1234', '../../keys', 'b_bigmap', '%00']) { const y = await s.file(x); is([y.status, y.json.error, y.json.retry], [400, 'bad_id', 'never'], '3 id=' + x); }
    is([(await s.file('u_zzzzzz')).status, (await s.file('u_zzzzzz')).json.retry], [404, 'later'], '3 an id that is not there');
    for (const m of ['POST', 'PUT', 'DELETE']) is((await RC.send(s.srv, { method: m, path: '/api/v1/dash?id=' + id, headers: carHead() })).status, 405, '3 ' + m + ': 405');
    // the car's limit, shared with its uploads
    let last = null;
    for (let i = 0; i < 80 && (!last || last.status === 200); i++) last = await s.ask();
    is([last.status, last.json.error, last.json.retry, Number(last.headers['retry-after']) > 0], [429, 'rate_limited', 'backoff', true], '3 too many questions: 429 with a time');
    is((await s.ask({ tok: TOK2 })).status, 200, '3 ... the other car is not held up by it');
    await s.end();
}

/* ---------------- 4 ---------------- */

async function states() {
    const s = await scene({ tokens: '' });
    // no car at all
    const early = (await s.save({ id: '', base: 0, doc: docOf({ name: 'До машины' }) })).json;
    let l = await s.list();
    is([l.car, l.cars, l.items.length, l.items[0].state, l.items[0].text, early.car], ['', [], 1, 'nocar', 'Сначала привяжите машину', ''], '4 no paired car: drawn and kept, the card says what comes first');
    is(await s.act('send', { id: early.id }), '/dash/' + early.id + '?m=e_nocar', '4 ... and it cannot be sent');
    // a car that is paired with an old app and never asks
    const key = await RC.pairCar(s.srv, CAR), id = early.id;
    l = await s.list();
    is([l.car, l.items.length, l.items[0].id, l.items[0].state, l.cars[0].app, l.cars[0].canDraw, l.cars[0].seen], [CAR, 1, id, 'draft', '0.29.0', false, null], '4 a car is paired: what was drawn before is its own; its app is too old to draw');
    is(await s.act('send', { id }), '/dash/' + id + '?m=sent', '4 sent to it all the same: the app can be updated');
    let c = await s.card(id);
    is([c.state, c.needApp, c.text], ['update', '0.40.0', 'Обновите Cat Clusters до 0.40.0'], '4 «Обновите Cat Clusters»');
    // any request of the car tells its version; this one is the uploader's ping
    NOW += 10 * MIN;
    await RC.send(s.srv, { path: '/api/v1/ping', headers: carHead(key, '0.40.1') });
    c = await s.card(id);
    l = await s.list();
    is([l.cars[0].app, l.cars[0].canDraw, l.cars[0].seen, l.cars[0].asked, c.state, c.text], ['0.40.1', true, NOW, null, 'sent', 'Отправлено, ждёт машину · машина была на связи 24.12 в ' + hm(NOW)], '4 updated and heard, but it never asked for dashboards: «Отправлено, ждёт машину», and when it was heard');
    await s.end();
    await s.start();
    is((await s.list()).cars[0].app, '0.40.1', '4 ... the version is known after a restart too');
    // the car takes it
    const ask = (o) => s.ask(Object.assign({ tok: key }, o));
    NOW += MIN;
    is((await ask({ h: '' })).json.items.length, 1, '4 the car asks, it has none');
    is([(await s.card(id)).state, (await s.list()).cars[0].asked], ['sent', NOW], '4 ... still waiting, but it was here');
    await ask({ h: six(id) + 'o1' });
    is([(await s.card(id)).state, (await s.card(id)).text], ['car', 'В машине'], '4 h= o with this rev: «В машине»');
    await ask({ h: six(id) + 's1' });
    is([(await s.card(id)).state, (await s.card(id)).text], ['on', 'На приборах'], '4 s: «На приборах»');
    await ask({});
    is((await s.card(id)).state, 'on', '4 a question without h changes nothing');
    await ask({ h: 'broken' });
    is((await s.card(id)).state, 'on', '4 nor does one that is not of the form');
    // newer
    await s.save({ id, base: (await s.card(id)).n, doc: docOf({ x: 50 }) });
    await s.act('send', { id });
    is([(await s.card(id)).state, (await s.card(id)).text], ['old', 'Новая версия ждёт машину'], '4 sent again: «Новая версия ждёт машину»');
    await ask({ h: six(id) + 'r2', e: id + '.heavy' });
    c = await s.card(id);
    is([c.state, c.why, c.text], ['refused', 'heavy', 'Машина отказалась: слишком тяжёлые'], '4 refused, with the reason');
    // every limit of the format has its words here (on the car's page: user_dash_check 12)
    const LIMIT = ['layers', 'area', 'shader', 'moving', 'pixels', 'fonts', 'flow', 'big', 'elements', 'texts', 'bytes'];
    is(LIMIT.filter((k) => !/^слишком /.test(require('../server/lib/dash_web').WHY[k] || '')), [], '4 no limit without its words');
    await ask({ h: six(id) + 'r2', e: six(id) + '.nosuch_code' });
    c = await s.card(id);
    is([c.state, c.why, c.text], ['refused', 'nosuch_code', 'Машина отказалась: файл не подошёл'], '4 a reason this server does not know: the code is kept, the words are plain');
    await ask({ h: six(id) + 'r2', e: 'u_zzzzzz.heavy' });
    is((await s.card(id)).why, 'nosuch_code', '4 the refusal of another one takes nothing from this one\'s reason');
    await ask({ h: six(id) + 'r2' });
    is((await s.card(id)).why, 'nosuch_code', '4 the reason is told once and stays with the file');
    // the same drawing once more: the car never takes the same bytes twice
    is([await s.act('send', { id }), (await s.card(id)).sent.rev, (await s.card(id)).state], ['/dash/' + id + '?m=sent', 3, 'sent'], '4 refused, then sent again unchanged: a new rev, so the car tries it');
    await ask({ h: six(id) + 's1' });
    is((await s.card(id)).state, 'old', '4 the older one is still shown there');
    // gone here, still there
    await s.act('delete', { id });
    is([(await s.list()).leaving, (await s.list()).items.length], [1, 0], '4 deleted while on the cluster: one is still leaving');
    is((await ask({ h: six(id) + 's1' })).json.items, [], '4 ... the car\'s list no longer has it, so it leaves at the next stop');
    is((await s.list()).leaving, 1, '4 ... it says it still has it');
    await ask({ h: '' });
    is((await s.list()).leaving, 0, '4 ... and then it has not');
    await s.end();
    // what the car said is there after a restart
    const id3 = await (async () => { await s.start(); const x = await sentOne(s); await ask({ h: six(x) + 's1', e: 'u_zzzzzz.link' }); await s.end(); await s.start(); return x; })();
    is((await s.card(id3)).state, 'on', '4 the car\'s last report survives a restart');
    const id4 = await (async () => { const x = await sentOne(s); await ask({ h: six(id3) + 'r1.' + six(x) + 'r1', e: six(id3) + '.link' }); await ask({ h: six(id3) + 'r1.' + six(x) + 'r1', e: six(x) + '.draw' }); await s.end(); await s.start(); return x; })();
    is([(await s.card(id3)).why, (await s.card(id4)).why], ['link', 'draw'], '4 two refused, each told once: both reasons are there, also after a restart');
    await s.act('delete', { id: id4 });
    // the restored server: its rev is behind the car's
    await ask({ h: six(id3) + 's7' });
    await s.save({ id: id3, base: (await s.card(id3)).n, doc: docOf({ x: 70 }) });
    await s.act('send', { id: id3 });
    is((await s.card(id3)).sent.rev, 8, '4 a server restored from an older copy: the next rev is above the car\'s');
    // the key is taken away
    const cars = (await s.get('/ui/api/cars')).json.cars.find((x) => x.car === CAR);
    await RC.formPost(s.srv, '/cars/revoke', { car: CAR, key: cars.keys[0].fp, fp: cars.keys[0].fp });
    l = await s.list();
    is([l.car, l.cars[0] && l.cars[0].paired, l.items[0] && l.items[0].state], [CAR, false, 'nocar'], '4 its key taken away: its dashboards are still here, «Сначала привяжите машину»');
    await s.end();
}
const hm = (ms) => new Intl.DateTimeFormat('ru-RU', { timeZone: 'Europe/Belgrade', hour: '2-digit', minute: '2-digit' }).format(ms);

/* ---------------- 5 ---------------- */

async function twoTabs() {
    const s = await scene(), a = (await s.save({ id: '', base: 0, doc: docOf() })).json, id = a.id;
    NOW += MIN;
    await s.save({ id, base: 1, doc: docOf({ x: 1 }) });
    const r = await s.save({ id, base: 1, doc: docOf({ x: 2 }) });
    is([r.status, r.json], [409, { ok: false, error: 'newer', n: 2, at: NOW, text: W.SAVE.newer[1] }], '5 the second tab saves over a newer draft: 409, which one is newer');
    is((await s.one(id)).doc.elements.find((e) => e.id === 'own').x, 101, '5 ... what the first tab saved stands');
    const cp = await s.save({ id: '', base: 1, doc: docOf({ x: 2 }) });
    ok(cp.status === 200 && cp.json.id !== id && cp.json.n === 1, '5 «сохранить копией»: an empty id makes a new one', cp.text);
    is((await s.save({ id, base: 2, doc: docOf({ x: 2 }) })).status, 200, '5 «взять её» and going on from there');
    const both = await Promise.all([1, 2, 3, 4, 5].map((k) => s.save({ id, base: 3, doc: docOf({ x: 100 + k }) })));
    is(both.map((x) => x.status).sort(), [200, 409, 409, 409, 409], '5 five saves at the same instant: one wins');
    is((await s.one(id)).n, 4, '5 ... and is one change');
    const twice = await Promise.all([s.act('send', { id }), s.act('send', { id }), s.act('send', { id })]);
    is([twice.filter((x) => /sent$/.test(x)).length, (await s.card(id)).sent.rev], [1, 1], '5 «Отправить» three times at once: one version');
    await s.act('delete', { id });
    const late = await s.save({ id, base: 4, doc: docOf({ x: 9 }) });
    is([late.status, late.json.error], [410, 'gone'], '5 a tab that saves what another deleted: 410');
    is((await s.save({ id, base: 0, doc: docOf({ x: 9 }) })).status, 410, '5 ... also as if it were new: a deleted id never comes back');
    is((await s.save({ id: 'u_never0', base: 7, doc: docOf() })).status, 410, '5 a draft of an id nobody knows');
    const own = await s.save({ id: 'u_mine01', base: 0, doc: docOf({ x: 11 }) });
    is([own.status, own.json.id], [200, 'u_mine01'], '5 the page may name a new one itself');
    const again = await s.save({ id: 'u_mine01', base: 0, doc: docOf({ x: 11 }) });
    is([again.status, again.json.id, again.json.n], [200, 'u_mine01', 1], '5 ... and send that save once more when its answer was lost: still one dashboard');
    is((await s.save({ id: 'u_mine01', base: 0, doc: docOf({ x: 12 }) })).status, 409, '5 ... once');
    await s.end();
}

/* ---------------- 6 ---------------- */

async function twoCars() {
    const s = await scene({ tokens: CAR + ':' + TOK + ',' + CAR2 + ':' + TOK2 });
    NOW += MIN;
    await s.ask({ tok: TOK2, app: '0.40.0' });
    const l = await s.list();
    is([l.car, l.cars.map((c) => c.car)], [CAR2, [CAR2, CAR]], '6 two cars: the one heard last is shown');
    const a = (await s.save({ id: '', base: 0, car: CAR, doc: docOf({ name: 'Первой' }) })).json, b = (await s.save({ id: '', base: 0, car: CAR2, doc: docOf({ name: 'Второй' }) })).json;
    const c = (await s.save({ id: '', base: 0, doc: docOf({ name: 'Без выбора' }) })).json;
    is([a.car, b.car, c.car], [CAR, CAR2, CAR2], '6 a new one goes to the car it was made for, without one to the shown car');
    is([(await s.list('?car=' + CAR)).items.map((x) => x.name), (await s.list('?car=' + CAR2)).items.map((x) => x.name).sort(), (await s.list('?car=nosuch')).car], [['Первой'], ['Без выбора', 'Второй'], CAR2], '6 each car its own list; one that does not exist: the default');
    await s.act('send', { id: a.id });
    await s.act('send', { id: b.id });
    is([(await s.ask()).json.items.map((x) => x.id), (await s.ask({ tok: TOK2 })).json.items.map((x) => x.id)], [[a.id], [b.id]], '6 each car gets its own');
    is([(await s.file(a.id, { tok: TOK2 })).status, (await s.file(b.id)).status, (await s.file(b.id, { tok: TOK2 })).status], [404, 404, 200], '6 ... and never the other\'s');
    await s.ask({ h: six(b.id) + 's1.' + six(a.id) + 'o1' });
    is([(await s.card(b.id, '?car=' + CAR2)).state, (await s.card(a.id, '?car=' + CAR)).state], ['sent', 'car'], '6 a car says nothing of the other\'s dashboards');
    is((await s.save({ id: a.id, base: 1, car: CAR2, doc: docOf({ name: 'Первой', x: 3 }) })).json.car, CAR, '6 a save stays with the car the dashboard is for');
    is((await s.one(b.id)).car.car, CAR2, '6 one of them says whose it is');
    is((await s.save({ id: '', base: 0, car: '../x', doc: docOf() })).status, 400, '6 a car that is no car');
    await s.end();
}

/* ---------------- 7 ---------------- */

async function everyPost() {
    const s = await scene(), id = await sentOne(s);
    await s.save({ id, base: 1, doc: docOf({ x: 5 }) });
    const before = JSON.stringify(tree(s.root));
    // as formPost, but a header that is null stays null: request() then sends no token
    const raw = async (name, f, headers) => (await RC.request(s.srv, { method: 'POST', path: '/dash/' + name, body: new URLSearchParams(f).toString(), headers: drop(Object.assign({ authorization: RC.SESSION, 'content-type': 'application/x-www-form-urlencoded', origin: 'http://127.0.0.1:' + s.srv.port, 'sec-fetch-site': 'same-origin' }, headers)) })).status;
    const posts = [['save', { id, base: 2, doc: docOf({ x: 6 }) }], ['send', { id }], ['copy', { id }], ['rename', { id, name: 'Другая' }], ['delete', { id }]];
    const go = async (name, f, headers) => (name === 'save' ? (await s.save(f, headers)).status : raw(name, f, headers));
    for (const [name, f] of posts) {
        is(await go(name, f, { origin: 'https://evil.example', 'sec-fetch-site': 'cross-site' }), 403, '7 ' + name + ' from another site: 403');
        is(await go(name, f, { origin: null, 'sec-fetch-site': null }), 403, '7 ' + name + ' that does not say where it comes from: 403');
        is(await go(name, f, { 'x-csrf-token': null }), 403, '7 ' + name + ' without the session\'s token: 403');
        is(await go(name, f, { 'x-csrf-token': 'A'.repeat(43) }), 403, '7 ' + name + ' with a wrong token: 403');
        const bare = name === 'save' ? await s.save(f, { authorization: 'none' }) : await RC.formPost(s.srv, '/dash/' + name, f, { authorization: 'none' });
        is(bare.status, 401, '7 ' + name + ' without a session: 401');
        const g = await s.get('/dash/' + name + '?id=' + id);
        ok(g.status === 404 || g.status === 405, '7 GET /dash/' + name + ' does nothing', g.status);
    }
    const f = await s.save({ id, base: 2, doc: docOf({ x: 6 }), _csrf: 'x' }, { 'x-csrf-token': null });
    is([f.status, f.json && f.json.error], [403, 'csrf'], '7 the save answers in the page\'s own form, so that it can take a new token and try again');
    is(JSON.stringify(tree(s.root)), before, '7 after all of them not a byte is different');
    is([(await RC.send(s.srv, { path: '/ui/api/dash' })).status, (await RC.send(s.srv, { path: '/ui/api/dash/' + id })).status, (await RC.send(s.srv, { path: '/dash' })).status], [401, 401, 303], '7 nothing is read without a session');
    is([(await RC.request(s.srv, { method: 'POST', path: '/ui/api/dash', headers: { authorization: RC.SESSION, origin: 'http://127.0.0.1:' + s.srv.port }, body: '' })).status], [405], '7 the data is GET only');
    is([(await RC.send(s.srv, { path: '/ui/api/dash', headers: carHead() })).status, (await RC.send(s.srv, { method: 'POST', path: '/dash/delete', headers: Object.assign(carHead(), { 'content-type': 'application/x-www-form-urlencoded' }), body: 'id=' + id })).status], [401, 401], '7 the car\'s key opens nothing of the page\'s');
    await s.end();
}

/* ---------------- 8 ---------------- */

async function hostile() {
    const s = await scene(), id = (await s.save({ id: '', base: 0, doc: docOf() })).json.id, before = JSON.stringify(tree(s.root));
    const q = JSON.stringify(docOf()), inside = (x) => q.slice(0, -1) + ',' + x + '}';
    const bad = {
        'an empty file': '', 'not JSON': '{"format":', 'null': 'null', 'a list': '[]', 'a number': '1', 'another format': '{"format":"x"}', 'half a letter': Buffer.from([0x7b, 0xff, 0xfe]),
        '20,000 deep': inside('"edit":' + '['.repeat(20000) + ']'.repeat(20000)), '10,000 objects deep': inside('"edit":' + '{"a":'.repeat(9000) + '1' + '}'.repeat(9000)),
        '__proto__': inside('"__proto__":{"ok":true}'), '__proto__ deeper': inside('"edit":{"a":{"__proto__":[]}}'), constructor: inside('"edit":{"constructor":{"prototype":1}}'), 'an endless number': inside('"edit":1e999'), 'too many values': inside('"edit":[' + '1,'.repeat(9000) + '1]')
    };
    for (const k of Object.keys(bad)) {
        for (const [i, b] of [[id, 1], ['', 0]]) {
            const r = await s.save({ id: i, base: b, text: bad[k] });
            ok(r.status === 422 && r.json.error === 'bad_document' && r.json.text && r.json.detail, '8 ' + k + (i ? ' over a draft' : ' as a new one') + ': 422 with a word', r.status + ' ' + r.text.slice(0, 120));
        }
    }
    is(JSON.stringify(tree(s.root)), before, '8 ... nothing of it is on the disk');
    // documents whose shape is sound and whose content is not: kept as a draft at most, never sent, never a 500
    const odd = {
        elements: [null, 7, 'x', {}, [], { type: 'text' }, { type: 'constructor', id: 'a' }, { type: 'text', id: 'b', x: -1e300, y: 1e300, w: 0.1, h: null, text: {}, font: 7 }], name: { a: 1 }, palette: [1, 2], v: '1', rev: 'x', id: 5, need: 'arc', alert: [], groups: { a: 1 }, size: null, for: 7, strip: {}, thumb: { a: 1 }, edit: 'x'
    };
    for (const k of Object.keys(odd)) {
        const d = docOf();
        d[k] = odd[k];
        const r = await s.save({ id: '', base: 0, doc: d });
        const c = r.status === 200 ? await s.card(r.json.id) : null;
        ok(r.status === 200 || r.status === 422, '8 ' + k + ' of a wrong kind: an answer, not a throw', r.status + ' ' + r.text.slice(0, 160));
        if (!c) continue;
        ok(typeof c.name === 'string' && c.name && (c.thumb === null || /^data:image/.test(c.thumb)), '8 ... its card is whole', c);
        const to = await s.act('send', { id: c.id }), wrote = readJ(path.join(s.root, CAR, c.id + '.sent.json'));
        ok(/m=(e_check|sent)$/.test(String(to)) && (!wrote || CORE.check(wrote).ok), '8 ... sent only when the checker has nothing against the very bytes', to);
        is((await s.one(c.id)).id, c.id, '8 ... it can be opened');
        await s.act('delete', { id: c.id });
    }
    is((await s.ask()).status, 200, '8 the car\'s list after all of them');
    // the size: 64 KB of document
    const at = (n) => { const d = docOf(), len = Buffer.byteLength(JSON.stringify(Object.assign({}, d, { edit: { pad: '' } }))); d.edit = { pad: 'x'.repeat(n - len) }; return JSON.stringify(d); };
    is([Buffer.byteLength(at(65536)), (await s.save({ id: '', base: 0, text: at(65536) })).status, (await s.save({ id: '', base: 0, text: at(65537) })).status], [65536, 200, 413], '8 65,536 bytes are kept, one more is not');
    // refused by its length, and the connection closed: the answer comes, or (now and then) the rest of the body meets a closed door first
    const big = async (text) => { try { const r = await s.save({ id: '', base: 0, text }); return r.status + ' ' + (r.json && r.json.error); } catch (e) { return /EPIPE|ECONNRESET/.test(e.code) ? 'cut' : String(e); } };
    const n0 = (await s.list()).items.length, fat = await big('x'.repeat(200000)), huge = await big(Buffer.alloc(10 * 1048576, 0x20));
    ok(fat === '413 too_large' || fat === 'cut', '8 200 KB: refused', fat);
    ok((huge === '413 too_large' || huge === 'cut') && (await s.list()).items.length === n0, '8 10 MB: refused before it is read, nothing is kept', huge);
    const chunked = await new Promise((yes) => {
        const http = require('http');
        RC.sessionOf(s.srv).then((ss) => {
            const req = http.request({ host: '127.0.0.1', port: s.srv.port, method: 'POST', path: '/dash/save', headers: { cookie: ss.cookie, 'x-csrf-token': ss.csrf, origin: 'http://127.0.0.1:' + s.srv.port, 'content-type': 'multipart/form-data; boundary=zz', 'transfer-encoding': 'chunked' } }, (res) => { res.resume(); yes(res.statusCode); });
            req.on('error', () => yes('cut'));
            req.write('--zz\r\nContent-Disposition: form-data; name="file"; filename="a"\r\n\r\n');
            let n = 0;
            const more = () => { if (n++ > 100 || req.destroyed) return; req.write('y'.repeat(4096), () => setImmediate(more)); };
            more();
        });
    });
    ok(chunked === 413 || chunked === 'cut', '8 a body that does not say its size and does not end: cut at the limit', chunked);
    // the form around it
    const none = { 'no base': { id: '', doc: docOf() }, 'a base that is no number': { id: '', base: '-1', doc: docOf() }, 'a huge base': { id, base: '9'.repeat(40), doc: docOf() }, 'an id that is a path': { id: '../../keys', base: 0, doc: docOf() }, 'no file': { id: '', base: 0 } };
    for (const k of Object.keys(none)) is([(await s.save(none[k])).status, (await s.save(none[k])).json.error], [400, 'bad_request'], '8 ' + k);
    is([(await s.save({ raw: '{"id":""}', type: 'application/json' })).status, (await s.save({ raw: 'x', type: 'multipart/form-data; boundary=q' })).status, (await s.save({ raw: '', type: 'multipart/form-data' })).status], [400, 400, 400], '8 not a form at all');
    is((await s.act('rename', { id, name: 'x'.repeat(5000) })), 413, '8 a form over 4 KB');
    await s.end();
    // a checker with a fault of its own
    const s2 = await scene({ core: Object.assign({}, CORE, { check: () => { throw new Error('made up'); } }) });
    const r = await s2.save({ id: '', base: 0, doc: docOf() });
    ok(r.status === 200 && r.json.check.ok === false && r.json.check.errors[0].code === 'checker', '8 a checker that throws: the draft is kept, nothing passes', r.text);
    is([await s2.act('send', { id: r.json.id }), (await s2.ask()).json.items], ['/dash/' + r.json.id + '?m=e_check', []], '8 ... and nothing is sent');
    await s2.end();
    const s3 = await scene({ core: Object.assign({}, CORE, { compile: () => { throw new Error('made up'); } }) });
    const r3 = await s3.save({ id: '', base: 0, doc: docOf() });
    is([await s3.act('send', { id: r3.json.id }), (await s3.ask()).json.items], ['/dash/' + r3.json.id + '?m=e_check', []], '8 a compiler that throws: nothing is sent');
    await s3.end();
    const s4 = await scene({ core: Object.assign({}, CORE, { check: () => 'yes' }) });
    is((await s4.save({ id: '', base: 0, doc: docOf() })).json.check.ok, false, '8 a checker that answers nonsense has not said yes');
    await s4.end();
}

/* ---------------- 9 ---------------- */

async function limits() {
    const s = await scene({ over: { perCarBurst: 5000 } }), ids = [];
    for (let i = 0; i < 30; i++) ids.push((await s.save({ id: '', base: 0, doc: docOf({ name: 'N' + i }) })).json.id);
    let r = await s.save({ id: '', base: 0, doc: docOf() });
    is([r.status, r.json.error, r.json.text], [422, 'full', 'Приборов уже 30. Удалите лишние.'], '9 the 31st: refused with words');
    is([await s.act('copy', { id: ids[0] }), (await s.save({ id: ids[0], base: 1, doc: docOf({ x: 1 }) })).status], ['/dash/' + ids[0] + '?m=e_full', 200], '9 ... nor a copy; the present ones go on');
    for (let i = 0; i < 12; i++) await s.act('send', { id: ids[i] });
    is([await s.act('send', { id: ids[12] }), (await s.ask()).json.items.length], ['/dash/' + ids[12] + '?m=e_car_full', 12], '9 twelve in the car, the 13th is refused');
    await s.save({ id: ids[3], base: 1, doc: docOf({ x: 2 }) });
    is(await s.act('send', { id: ids[3] }), '/dash/' + ids[3] + '?m=sent', '9 ... a newer version of one of the twelve is not a 13th');
    await s.act('delete', { id: ids[5] });
    is([await s.act('send', { id: ids[12] }), (await s.ask()).json.items.length, (await s.save({ id: '', base: 0, doc: docOf() })).status], ['/dash/' + ids[12] + '?m=sent', 12, 200], '9 one deleted: there is room for both');
    // the older versions
    const id = ids[0];
    let n = (await s.card(id)).n;
    for (let i = 0; i < 25; i++) { await s.save({ id, base: n++, doc: docOf({ x: 100 + i }) }); await s.act('send', { id }); }
    const one = await s.one(id);
    is([one.sent.rev, one.versions.length, one.versions[0].rev, one.versions[24].rev, ls(path.join(s.root, CAR, 'old')).filter((f) => f.indexOf(id) === 0).length], [26, 25, 25, 1, 25], '9 every version that was sent stays');
    ok(CORE.check((await s.one(id, '?rev=6')).doc).ok, '9 ... the oldest of them can be read');
    // the last rev
    await s.end();
    const f = path.join(s.root, CAR, id + '.sent.json'), d = readJ(f);
    d.rev = 998;
    fs.writeFileSync(f, JSON.stringify(d));
    await s.start();
    await s.save({ id, base: n++, doc: docOf({ x: 300 }) });
    is([await s.act('send', { id }), (await s.card(id)).sent.rev], ['/dash/' + id + '?m=sent', 999], '9 rev 999');
    r = await s.save({ id, base: n++, doc: docOf({ x: 301 }) });
    is([r.status, r.json.check.ok, await s.act('send', { id }), (await s.card(id)).sent.rev], [200, true, '/dash/' + id + '?m=e_rev', 999], '9 no thousandth; it can still be drawn and copied');
    const cp = /^\/dash\/(u_[a-z0-9]{6})\?m=copied$/.exec(await s.act('copy', { id: ids[7] }).then((x) => (x.indexOf('e_full') > 0 ? s.act('delete', { id: ids[8] }).then(() => s.act('copy', { id })) : x)));
    ok(cp, '9 ... as the words say');
    await s.end();
}

/* ---------------- 10 ---------------- */

/** The disk: from now on (n: after n more files have been put in place) every new file fails with this code; null: well again. */
const real = { open: fs.promises.open, rename: fs.promises.rename, unlink: fs.promises.unlink };
function disk(code) {
    fs.promises.open = code ? function (f, flags) { return flags === 'wx' ? Promise.reject(Object.assign(new Error('made up'), { code })) : real.open.apply(this, arguments); } : real.open;
}

async function noRoom() {
    const s = await scene(), id = await sentOne(s), other = await sentOne(s, { name: 'Вторая', x: 9 });
    const n0 = LOGS.length;
    disk('ENOSPC');
    const before = tree(s.root);
    let r = await s.save({ id, base: 1, doc: docOf({ x: 40 }) });
    is([r.status, r.json.error, r.json.text], [507, 'storage', W.MSG.e_storage], '10 a full disk: 507 with words');
    is([(await s.save({ id: '', base: 0, doc: docOf({ x: 41 }) })).status, await s.act('copy', { id }), await s.act('rename', { id, name: 'Новое' })], [507, '/dash/' + id + '?m=e_storage', '/dash/' + id + '?m=e_storage'], '10 ... every change says so');
    is([(await s.one(id)).n, (await s.card(id)).name, (await s.list()).items.length, JSON.stringify(tree(s.root)) === JSON.stringify(before)], [1, 'Ночная', 2, true], '10 ... what was saved is as it was');
    ok(/кончилось место/.test((await s.list()).trouble), '10 ... the page says why', (await s.list()).trouble);
    const a = await s.ask({ h: six(id) + 's1' });
    is([a.status, a.json.items.length, (await s.file(id)).status, (await s.card(id)).state], [200, 2, 200, 'on'], '10 the car is served all the same, and what it says is taken');
    is(await s.act('delete', { id: other }), '/dash?m=deleted', '10 deleting works on a full disk: that is how room is made');
    is([(await s.ask()).json.items.map((x) => x.id), (await s.list()).items.length], [[id], 1], '10 ... it is gone');
    ok(LOGS.slice(n0).filter((l) => /"dash_dir"/.test(l)).length <= 2, '10 one line in the log, not one a request', LOGS.slice(n0).filter((l) => /"dash_dir"/.test(l)).length);
    disk(null);
    is([(await s.list()).trouble, (await s.card(id)).state], [null, 'on'], '10 room again: the page is quiet by itself');
    is((await s.save({ id, base: 1, doc: docOf({ x: 42 }) })).status, 200, '10 ... and saves');
    // the disk fills up in the middle of «Отправить»: after each of its writes
    for (const k of [0, 1, 2]) {
        const was = (await s.ask()).json.items[0];
        await s.save({ id, base: (await s.card(id)).n, doc: docOf({ x: 60 + k }) });
        let left = k;
        fs.promises.open = function (f, flags) { return flags === 'wx' && left-- <= 0 ? Promise.reject(Object.assign(new Error('made up'), { code: 'ENOSPC' })) : real.open.apply(this, arguments); };
        const to = await s.act('send', { id });
        disk(null);
        const now = (await s.ask()).json.items[0], f = await s.file(id);
        ok(k < 2 ? to === '/dash/' + id + '?m=e_storage' && now.sha === was.sha : to === '/dash/' + id + '?m=sent' && now.rev === was.rev + 1, '10 full after ' + k + ' of its writes: ' + (k < 2 ? 'not sent, the car keeps the one it has' : 'sent; the record follows'), [to, was.rev, now.rev]);
        ok(f.status === 200 && sha256(f.buf) === now.sha, '10 ... the list and the file agree');
        await s.act('send', { id });
    }
    await s.end();
    if (ROOT_USER) { console.log('skip 10 no rights (running as root)'); return; }
    // the folder of one car, then the whole of it, belongs to somebody else, as after a restore by root
    for (const [what, d] of [['the car\'s folder', path.join(s.root, CAR)], ['data/dash', s.root]]) {
        fs.chmodSync(d, 0);
        await s.start();
        const x = await s.ask({ h: six(id) + 's1' });
        is([x.status, x.json.error, x.json.retry], [404, 'none_yet', 'later'], '10 ' + what + ' cannot be read: the car gets no list at all (an empty one would take its dashboards away)');
        is([(await s.file(id)).status, (await s.save({ id: '', base: 0, doc: docOf() })).status, (await s.save({ id, base: 1, doc: docOf() })).status >= 400], [404, 507, true], '10 ... nothing is written over what cannot be seen');
        ok(/не удалены.*README, раздел «Нет доступа к файлам»/.test((await s.list()).trouble || ''), '10 ... the page says that nothing is gone, and what to do', (await s.list()).trouble);
        is((await RC.send(s.srv, { path: '/api/v1/ping', headers: carHead() })).status, 200, '10 ... the rest of the server works');
        fs.chmodSync(d, 0o700);
        NOW += 5000;
        is([(await s.ask({ h: six(id) + 's1' })).json.items.length, (await s.list()).trouble, (await s.card(id)).state !== 'draft'], [1, null, true], '10 ... the rights are back: found again without a restart');
        await s.end();
    }
    // one file that cannot be read in a folder that can: the same, the car's list is not given and nothing is written beside it
    const one = path.join(s.root, CAR, id + '.sent.json');
    fs.chmodSync(one, 0);
    await s.start();
    const had = JSON.stringify(ls(path.join(s.root, CAR)));
    is([(await s.ask()).status, (await s.save({ id: '', base: 0, doc: docOf() })).status, await s.act('delete', { id }), JSON.stringify(ls(path.join(s.root, CAR))) === had], [404, 507, '/dash?m=e_gone', true], '10 one file without rights: no list, nothing written, nothing deleted');
    fs.chmodSync(one, 0o600);
    NOW += 5000;
    is((await s.ask()).json.items.length, 1, '10 ... and found again');
    await s.end();
    // the rights go away while it runs
    await s.start();
    fs.chmodSync(path.join(s.root, CAR), 0o500);
    is([(await s.save({ id, base: (await s.card(id)).n, doc: docOf({ x: 80 }) })).status, await s.act('delete', { id }), (await s.ask()).status === 200 || (await s.ask()).status === 404], [507, '/dash/' + id + '?m=e_storage', true], '10 no right to write: nothing is saved, nothing half deleted');
    fs.chmodSync(path.join(s.root, CAR), 0o700);
    NOW += 5000;
    is([(await s.ask()).json.items.length, (await s.card(id)).id], [1, id], '10 ... it is all there');
    await s.end();
}

/* ---------------- 11 ---------------- */

/** The power goes after n more changes of the folder (a file put in place, a file removed): from then on nothing changes. -> how many there were. */
function power(n, root) {
    const st = { n: 0, dead: false };
    const step = (fn, file) => function (a) {
        if (String(file === 1 ? arguments[1] : a).indexOf(root) !== 0) return fn.apply(this, arguments);
        if (st.n >= n) { st.dead = true; return Promise.reject(Object.assign(new Error('made up'), { code: 'EIO' })); }
        st.n++;
        return fn.apply(this, arguments);
    };
    fs.promises.rename = step(real.rename, 1);
    fs.promises.unlink = step(real.unlink, 0);
    return st;
}
const powerBack = () => { fs.promises.rename = real.rename; fs.promises.unlink = real.unlink; };

async function powerCuts() {
    const base = await scene();
    const id = await sentOne(base);
    await base.save({ id, base: 1, doc: docOf({ x: 10 }) });
    await base.act('send', { id });
    await base.save({ id, base: 2, doc: docOf({ x: 20 }) });
    const id2 = await sentOne(base, { name: 'Вторая', x: 5 });
    await base.ask({ h: six(id) + 's2.' + six(id2) + 'o1' });
    const was = (await base.ask()).json.items;
    await base.end();
    const ops = {
        save: (s) => s.save({ id, base: 3, doc: docOf({ x: 30 }) }), new: (s) => s.save({ id: '', base: 0, doc: docOf({ x: 31 }) }), send: (s) => s.act('send', { id }), rename: (s) => s.act('rename', { id, name: 'Другая' }),
        copy: (s) => s.act('copy', { id }), delete: (s) => s.act('delete', { id }), 'the car\'s question': (s) => s.ask({ h: six(id) + 'r2', e: id + '.link' })
    };
    let cuts = 0;
    for (const name of Object.keys(ops)) {
        for (let k = 0; k < 12; k++) {
            const dir = tmpDir();
            fs.cpSync(base.dir, dir, { recursive: true });
            const s = await scene({ dir }), root = path.join(fs.realpathSync(dir), 'dash');
            s.srv.store.root = path.resolve(dir);
            const st = power(k, path.join(path.resolve(dir), 'dash'));
            let ans = null;
            try { ans = await ops[name](s); } finally { await s.end().catch(() => {}); powerBack(); }
            const said = ans && ans.status ? ans.status : ans;
            await s.start();
            const l = await s.list(), idx = await s.ask(), where = '11 ' + name + ', the power gone after ' + k + ' of its changes';
            ok(idx.status === 200 && l.trouble === null, where + ': the list is whole again', idx.status + ' ' + l.trouble);
            const items = idx.json.items || [], other = items.find((x) => x.id === id2);
            ok(other && other.sha === was.find((x) => x.id === id2).sha, where + ': the other dashboard is untouched');
            for (const it of items) {
                const f = await s.file(it.id);
                ok(f.status === 200 && sha256(f.buf) === it.sha && CORE.check(JSON.parse(f.text)).ok && JSON.parse(f.text).rev === it.rev, where + ': the car gets whole, checked bytes', [it.rev, f.status]);
            }
            const mine = items.find((x) => x.id === id), c = l.items.find((x) => x.id === id);
            if (name !== 'delete') ok(mine && mine.rev >= 2 && c, where + ': it is still there', [mine && mine.rev, !!c]);
            else ok(c || !mine, where + ': it is there, or it is gone for the car first', [mine && mine.rev, !!c]);
            if (name === 'delete' && !c) is([ls(path.join(root, CAR)).filter((x) => x.indexOf(id) === 0), ls(path.join(root, CAR, 'old')).filter((x) => x.indexOf(id) === 0)], [[], []], where + ': nothing of it is left behind');
            if (c) {
                const n = c.n, o = await s.one(id), again = await s.save({ id, base: n, doc: docOf({ x: 90 }) });
                ok(o.doc && again.status === 200 && (await s.act('send', { id })) === '/dash/' + id + '?m=sent' && (await s.card(id)).sent.rev > (mine ? mine.rev : 0), where + ': it can be opened, saved and sent on, with a higher rev', again.text);
                ok(o.versions.every((v) => v.rev < (o.sent ? o.sent.rev : 1000)), where + ': no version is listed twice', o.versions);
            }
            await s.end();
            cuts++;
            if (!st.dead) { ok(k > 0 && said !== null, '11 ' + name + ': ' + st.n + ' changes in all'); break; }
        }
    }
    ok(cuts >= 15, '11 ' + cuts + ' cuts tried', cuts);
    // what was drawn before a car was paired, on its way into the car's folder
    for (let k = 0; k < 6; k++) {
        const s = await scene({ tokens: '' }), a = (await s.save({ id: '', base: 0, doc: docOf({ name: 'Одна' }) })).json.id, b = (await s.save({ id: '', base: 0, doc: docOf({ name: 'Две' }) })).json.id;
        await s.end();
        await s.start({ RECV_TOKENS: CAR + ':' + TOK });
        s.srv.store.root = path.resolve(s.dir);
        const st = power(k, path.join(path.resolve(s.dir), 'dash'));
        try { await s.list(); } finally { await s.end().catch(() => {}); powerBack(); }
        await s.start({ RECV_TOKENS: CAR + ':' + TOK });
        is([(await s.list()).items.map((x) => x.id).sort(), ls(path.join(s.root, '_')).filter((f) => /^u_/.test(f)), (await s.one(a)).doc.name], [[a, b].sort(), [], 'Одна'], '11 moving in with the first car, the power gone after ' + k + ' changes: each is there once');
        await s.act('delete', { id: a });
        await s.end();
        await s.start({ RECV_TOKENS: CAR + ':' + TOK });
        is((await s.list()).items.map((x) => x.id), [b], '11 ... and one deleted then does not come back');
        await s.end();
        if (!st.dead) break;
    }
}

/* ---------------- 12 ---------------- */

async function damaged() {
    const base = await scene(), id = await sentOne(base), id2 = await sentOne(base, { name: 'Вторая', x: 5 });
    await base.save({ id, base: 1, doc: docOf({ x: 15 }) });
    await base.ask({ h: six(id) + 's1' });
    await base.end();
    const hurt = async (name, change) => { const dir = tmpDir(); fs.cpSync(base.dir, dir, { recursive: true }); change((f) => path.join(dir, 'dash', CAR, f)); return Object.assign(await scene({ dir }), { what: '12 ' + name }); };
    const JUNK = [['empty', ''], ['cut short', '{"format":"catd'], ['other JSON', '[1,2]'], ['too big', ' '.repeat(300000)]];
    for (const [w, t] of JUNK) {
        const s = await hurt('the sent file ' + w, (f) => fs.writeFileSync(f(id + '.sent.json'), t));
        const x = await s.ask();
        is([x.status, x.json.items.map((i) => i.id).sort(), (await s.file(id)).status, (await s.file(id2)).status], [200, [id, id2].sort(), 404, 200], s.what + ': the list still names it (the car has it and keeps it), the damaged bytes are never given');
        ok(/повреждён/.test((await s.list()).trouble), s.what + ': the page says what to do');
        is([await s.act('send', { id }), (await s.file(id)).status, (await s.list()).trouble, (await s.card(id)).sent.rev], ['/dash/' + id + '?m=sent', 200, null, 2], s.what + ': sent again, it is well');
        await s.end();
    }
    let s = await hurt('the sent file and index.json', (f) => { fs.writeFileSync(f(id + '.sent.json'), 'x'); fs.writeFileSync(f('index.json'), 'x'); });
    is([(await s.ask()).status, (await s.list()).items.length], [404, 2], s.what + ': the list cannot be whole, so the car gets none');
    is([await s.act('send', { id }), (await s.ask()).json.items.length], ['/dash/' + id + '?m=sent', 2], s.what + ': sent again, it is');
    ok(ls(path.join(s.root, CAR)).indexOf('index.json.broken') >= 0, s.what + ': the broken one is set aside');
    await s.end();
    s = await hurt('the sent file changed by hand to another that passes', (f) => { const d = readJ(f(id + '.sent.json')); d.elements[d.elements.length - 1].x = 444; fs.writeFileSync(f(id + '.sent.json'), JSON.stringify(d)); });
    const x = (await s.ask()).json.items.find((i) => i.id === id), f1 = await s.file(id);
    ok(f1.status === 200 && sha256(f1.buf) === x.sha, s.what + ': its own sum, the list and the file agree');
    await s.end();
    s = await hurt('the sent file changed by hand to one the checker refuses', (f) => { const d = readJ(f(id + '.sent.json')); d.elements = []; fs.writeFileSync(f(id + '.sent.json'), JSON.stringify(d)); });
    is([(await s.file(id)).status, (await s.ask()).json.items.length], [404, 2], s.what + ': never given');
    await s.end();
    s = await hurt('the sent file damaged while the server runs', () => {});
    fs.writeFileSync(path.join(s.root, CAR, id + '.sent.json'), 'x');
    is([(await s.file(id)).status, (await s.ask()).json.items.length, /повреждён/.test((await s.list()).trouble)], [404, 2, true], s.what + ': noticed at the next question');
    await s.end();
    for (const [w, t] of JUNK) {
        s = await hurt('the draft ' + w, (f) => fs.writeFileSync(f(id + '.json'), t));
        const c = await s.card(id);
        is([c && c.name, c && c.sent.rev, (await s.ask()).json.items.length], ['Ночная', 1, 2], s.what + ': what was sent is the draft again');
        is([(await s.save({ id, base: 2, doc: docOf({ x: 77 }) })).status, (await s.save({ id, base: c.n, doc: docOf({ x: 77 }) })).status], [409, 200], s.what + ': a tab that was open before is told');
        await s.end();
    }
    // both broken: the newest good version of those sent before is the draft, whatever he does with the broken copies
    for (const live of [true, false]) {
        s = await hurt('the draft and the sent file, ' + (live ? 'found at the start' : 'put aside by a server of before'), (f) => {
            fs.mkdirSync(f('old'), { recursive: true });
            for (const rev of [1, 2]) fs.writeFileSync(f('old/' + id + '.' + rev + '.json'), rev === 2 ? 'x' : fs.readFileSync(f(id + '.sent.json')));
            for (const n of [id + '.json', id + '.sent.json']) { fs.writeFileSync(f(n), 'x'); if (!live) fs.renameSync(f(n), f(n + '.broken')); }
        });
        const c = await s.card(id);
        is([c && c.name, ls(path.join(s.root, CAR, 'old')).length], ['Ночная', 2], s.what + ': an older good one is the draft');
        await s.end();
        ls(path.join(s.root, CAR)).filter((f) => /\.broken\d*$/.test(f)).forEach((f) => fs.unlinkSync(path.join(s.root, CAR, f)));
        await s.start();
        is([(await s.card(id) || {}).name, ls(path.join(s.root, CAR, 'old')).length], ['Ночная', 2], s.what + ': the broken copies deleted, started again: it is there, and what was sent before');
        await s.end();
    }
    s = await hurt('index.json gone', (f) => fs.unlinkSync(f('index.json')));
    is([(await s.ask()).json.items.length, (await s.card(id)).sent.rev], [2, 1], s.what + ': made again from the files');
    await s.end();
    s = await hurt('a sent file that is not there, as after a delete that was cut off', (f) => fs.unlinkSync(f(id2 + '.sent.json')));
    is([(await s.ask()).json.items.map((i) => i.id), (await s.card(id2)).state, await s.act('send', { id: id2 }), (await s.card(id2)).sent.rev], [[id], 'draft', '/dash/' + id2 + '?m=sent', 2], s.what + ': a draft again, and its next rev is a new one');
    await s.end();
    s = await hurt('deleted, then put back from a backup', () => {});
    await s.act('delete', { id: id2 });
    await s.end();
    fs.copyFileSync(path.join(base.root, CAR, id2 + '.json'), path.join(s.root, CAR, id2 + '.json'));
    await s.start();
    is([(await s.card(id2)).state, await s.act('send', { id: id2 }), (await s.card(id2)).sent.rev, (await s.ask()).json.items.length], ['draft', '/dash/' + id2 + '?m=sent', 2, 2], s.what + ': it is back, and its revs go on');
    await s.end();
    s = await hurt('files nobody knows', (f) => { fs.writeFileSync(f('note.txt'), 'x'); fs.writeFileSync(f('u_BAD.json'), 'x'); fs.mkdirSync(f('u_folder.json')); fs.symlinkSync('/etc/hosts', f('u_link00.json')); });
    is([(await s.list()).items.length, (await s.ask()).json.items.length], [2, 2], s.what + ': left alone');
    await s.end();
}

/* ---------------- 13 ---------------- */

async function offAndBack() {
    const s = await scene(), id = await sentOne(s);
    await s.ask({ h: six(id) + 's1' });
    await s.end();
    const before = tree(s.root);
    await s.start({ RECV_DASH: 'off' });
    const gone = async (w) => {
        const a = await s.ask(), f = await s.file(id), nf = await RC.send(s.srv, { path: '/api/v1/nosuch', headers: carHead() });
        is([a.status, a.text, f.status, f.text], [404, nf.text, 404, nf.text], '13 ' + w + ': the car\'s questions answer as any path that does not exist');
        is([(await s.get('/ui/api/dash')).status, (await s.get('/ui/api/dash/' + id)).status, (await s.get('/dash')).status, (await s.get('/dash/' + id)).status], [404, 404, 404, 404], '13 ' + w + ': no page, no data');
        is([await s.act('send', { id }), await s.act('delete', { id }), (await s.save({ id, base: 1, doc: docOf({ x: 1 }) })).status], [405, 405, 405], '13 ' + w + ': no button');
        is([(await s.get('/ui/api/app')).json.modules.dash, /Приборы/.test((await s.get('/cars')).text)], [false, false], '13 ' + w + ': not in the menu');
        is(JSON.stringify(tree(s.root)), JSON.stringify(before), '13 ' + w + ': the files are as they were');
    };
    await gone('RECV_DASH=off');
    await s.end();
    await s.start();
    is([(await s.card(id)).state, (await s.ask()).json.items.length], ['on', 1], '13 on again: everything is there');
    await s.end();
    let err = null;
    try { await s.start({ RECV_DASH: 'maybe' }); } catch (e) { err = e; }
    ok(err && err.code === 'config' && /RECV_DASH/.test(err.message), '13 another word in RECV_DASH: the receiver says so and does not start', err && err.message);
    s.srv = null;
    // the folder copied while the server runs is a backup
    await s.start();
    const dir = tmpDir();
    fs.cpSync(s.root, path.join(dir, 'dash'), { recursive: true });
    const sha = (await s.ask()).json.items[0].sha;
    await s.end();
    const s2 = await scene({ dir });
    is([(await s2.ask()).json.items[0].sha, (await s2.card(id)).state], [sha, 'on'], '13 a copy of the folder on another server: the same bytes, the same state');
    await s2.end();
}

/* ---------------- 14 ---------------- */

async function pages() {
    const dist = tmpDir();
    fs.mkdirSync(path.join(dist, 'assets'));
    fs.writeFileSync(path.join(dist, 'index.html'), '<!doctype html><div id="root">new</div>');
    const s = await scene({ env: { RECV_WEB_DIR: dist } }), id = await sentOne(s, { name: CANARY });
    for (const p of ['/dash', '/dash/' + id, '/dash/new', '/dash/b_bigmap', '/dash?m=sent']) { const r = await s.get(p); ok(r.status === 200 && /id="root"/.test(r.text) && /script-src 'self'/.test(r.headers['content-security-policy']), '14 ' + p + ': the page', r.status); }
    is([(await s.get('/ui/dash')).headers.location, (await s.get('/dash/a/b')).status, (await s.get('/dash/..%2fkeys')).status], ['/dash', 404, 404], '14 /ui/dash leads there; nothing else under it');
    const old = await s.get('/dash?old=1');
    ok(old.status === 200 && old.text.indexOf(CANARY) > 0 && /Отправлено, ждёт машину/.test(old.text) && !/<script/.test(old.text) && !/action="\/dash/.test(old.text), '14 the old look: the names and the states in words, no script, no form', old.status);
    ok(/href="\/dash">Приборы</.test((await s.get('/cars?old=1')).text), '14 ... in its menu');
    await s.end();
    const s2 = await scene();
    const evil = docOf();
    evil.name = '<img src=x>"';
    await s2.save({ id: '', base: 0, doc: evil });
    const r = await s2.get('/dash?m=e_nocar');
    ok(r.status === 200 && r.text.indexOf('<img') < 0 && r.text.indexOf(W.MSG.e_nocar) > 0, '14 without a build the old look answers; a name is never markup');
    is([(await s2.get('/dash/u_zzzzzz')).status, (await s2.get('/dash/x')).status], [404, 404], '14 ... one that is not there');
    await s2.end();
}

/* ---------------- 15 ---------------- */

function theLog() {
    const mine = LOGS.map((l) => JSON.parse(l)).filter((l) => /^dash/.test(l.ev));
    ok(mine.length > 50 || ONLY, '15 the module logs', mine.length);
    const allowed = new Set(['t', 'lvl', 'ev', 'car', 'n', 'have', 'result', 'reason', 'status', 'bytes', 'detail', 'name', 'rev', 'kind', 'why']);
    const odd = mine.filter((l) => Object.keys(l).some((k) => !allowed.has(k)) || (l.name !== undefined && W.ACTIONS.indexOf(l.name) < 0));
    ok(!odd.length, '15 only events, counts and codes', odd[0]);
    const said = LOGS.filter((l) => l.indexOf(CANARY) >= 0 || /Ночная|Вторая|Город|OIL/.test(l) || (/"dash/.test(l) && /u_[a-z0-9]{6}/.test(l)));
    ok(!said.length, '15 never a name, a word or an id of a dashboard, in no line of the receiver\'s', said[0]);
    const fivehundred = LOGS.filter((l) => /"ev":"internal"/.test(l));
    ok(!fivehundred.length, '15 not one request ended in a 500', fivehundred[0]);
}

(async () => {
    const parts = [[1, pure], [2, pageWay], [3, carWay], [4, states], [5, twoTabs], [6, twoCars], [7, everyPost], [8, hostile], [9, limits], [10, noRoom], [11, powerCuts], [12, damaged], [13, offAndBack], [14, pages], [15, theLog]];
    for (const [n, fn] of parts) if (want(n) || n === 15) await fn();
    rmAll();
    console.log((failed ? 'FAILED ' : 'ok ') + passed + ' passed, ' + failed + ' failed');
    process.exit(failed ? 1 : 0);
})();
