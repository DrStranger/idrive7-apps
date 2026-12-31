'use strict';
/**
 * cardata_web_check.js - checks the receiver's half of BMW CarData (server/CARDATA.md; server/lib/report_bmw.js, bmw_state.js, bmw_text.js and
 * their places in report_web.js, report_pages.js, app_web.js): the real receiver in this process on 127.0.0.1. The cardata helper is played by its
 * two files, written here as their contract says (data/cardata/out/status.json, state.json); the Telegram bridge by its status and its chat; the
 * car by trips made with the real shared/rec_format.js. Offline: a network fuse fails the run on any other host, on any DNS lookup and on any raw
 * socket. Every value is made up: no real car, reading, code or identifier. The helper's own half is tools/cardata_check.js.
 *
 *   node tools/cardata_web_check.js [--verbose] [--only=1,2,7]
 *
 * One line per failed check (every one with --verbose), exit 1 on any failure, an uncaught exception, an unhandled rejection or the 240 s watchdog.
 * Before anything else the fuse is tried on itself: a request, a socket, a TLS connection and a lookup towards another host must be stopped.
 *   1. bmw_state.js alone: cleanStatus and cleanState on hostile objects, every bound of the two files, each alone; the receiver's own two files.
 *   2. Hostile files through the receiver: a link, a FIFO, 5 MiB, an array, wrong kinds, an unknown word, times of next year, a link that is not
 *      BMW's, a code with markup, a field named __proto__, a file that cannot be read: the answer keeps its whole shape, nothing of the file is on
 *      it, one bmw_file line; the receiver with cardata/out read-only for a whole run.
 *   3. Every sentence: each state of the connection with its exact words, `first`, `busy`, `can`, the code and its minutes; the lines under the
 *      block; a helper that went silent, one that never ran, a press it does not take.
 *   4. The car: the lock, what is open, what is not known; data older than a trip, a car silent for days; the next service in its seven forms;
 *      the figures and their times; nothing for another car than the one that drove last.
 *   5. The buttons: the 303 and its code, control.json exactly, the counters above a lost file and above an old one, one press at a time, the
 *      states and limits that refuse one, another site, no session, no token, a folder that cannot be written, the words after a button.
 *   6. The warnings: each condition alone holds a message back and says its word in the log; ten minutes by BMW's times and a poll, never by the
 *      receiver's clock; once per parking; the texts; the bridge off, silent or without a chat; crashes and a lost ledger; the note of a lost access.
 *   7. The answers: /ui/api/car in each state; /api/app/v1/car the same text; /api/app/v1/state with the car alone; the old page's block.
 *   8. Canaries: a VIN, a token and a coordinate put into the played files are in no answer, page, log line or file of the receiver's.
 * Node 20 or later (the server runs Node 24).
 */
const fs = require('fs');
const os = require('os');
const net = require('net');
const tls = require('tls');
const dns = require('dns');
const path = require('path');
const http = require('http');
const https = require('https');
const zlib = require('zlib');
const crypto = require('crypto');
const childProcess = require('child_process');

/* ---------------- the network fuse: nothing but 127.0.0.1, by any way out ---------------- */

const NET_BAD = [];
const LOCAL = new Set(['127.0.0.1', 'localhost', '::1', '[::1]']);
function hostOf(args) {
    let a = args[0];
    if (Array.isArray(a)) a = a[0];                                   // net's own, already sorted arguments
    if (typeof a === 'number') return typeof args[1] === 'string' ? args[1] : 'localhost';
    if (typeof a === 'string') { try { return new URL(a).hostname; } catch (e) { return 'path ' + a; } }
    if (a instanceof URL) return a.hostname;
    if (a && typeof a === 'object') return a.path && !a.host && !a.hostname && !a.port ? 'path ' + a.path : a.hostname || a.host || 'localhost';
    return 'localhost';
}
function fuse(obj, name, label) {
    const orig = obj[name];
    obj[name] = function () {
        const h = String(hostOf(arguments)).replace(/:\d+$/, '');
        if (!LOCAL.has(h)) { NET_BAD.push(label + ' ' + h); throw Object.assign(new Error('network fuse'), { code: 'EFUSE' }); }
        return orig.apply(this, arguments);
    };
}
fuse(http, 'request', 'http.request'); fuse(http, 'get', 'http.get'); fuse(https, 'request', 'https.request'); fuse(https, 'get', 'https.get');
fuse(net, 'connect', 'net.connect'); fuse(net, 'createConnection', 'net.createConnection'); fuse(net.Socket.prototype, 'connect', 'socket.connect'); fuse(tls, 'connect', 'tls.connect');
const dnsLookup = dns.lookup;
dns.lookup = function (h) {
    if (LOCAL.has(String(h))) return dnsLookup.apply(this, arguments);
    NET_BAD.push('dns ' + h);
    const cb = arguments[arguments.length - 1];
    if (typeof cb === 'function') process.nextTick(() => cb(Object.assign(new Error('network fuse'), { code: 'EFUSE' })));
    return {};
};

const ROOT = path.resolve(__dirname, '..');
const F = require(path.join(ROOT, 'shared', 'rec_format.js'));
const R = require(path.join(ROOT, 'server', 'receiver.js'));
const RC = require(path.join(__dirname, 'receiver_check.js'));
const St = require(path.join(ROOT, 'server', 'lib', 'bmw_state.js'));
const Tx = require(path.join(ROOT, 'server', 'lib', 'bmw_text.js'));
const P = require(path.join(ROOT, 'server', 'lib', 'report_pages.js'));
const RS = require(path.join(ROOT, 'server', 'lib', 'report_store.js'));
const W = require(path.join(ROOT, 'server', 'lib', 'report_web.js'));
const Log = require(path.join(ROOT, 'server', 'lib', 'log.js'));
const VERBOSE = process.argv.indexOf('--verbose') >= 0;
const ONLY = (() => { const a = process.argv.find((x) => x.indexOf('--only=') === 0); return a ? new Set(a.slice(7).split(',').map(Number)) : null; })();
const want = (n) => !ONLY || ONLY.has(n);
const ROOT_USER = !!(process.getuid && process.getuid() === 0);        // a mode of 0000 or 0500 stops nobody then

let failed = 0, passed = 0;
function ok(cond, name, detail) {
    if (cond) { passed++; if (VERBOSE) console.log('ok   ' + name); }
    else { failed++; console.log('FAIL ' + name + (detail !== undefined ? ' -- ' + String(typeof detail === 'string' ? detail : JSON.stringify(detail)).slice(0, 900) : '')); }
    return !!cond;
}
function is(got, wanted, name) { return ok(JSON.stringify(got) === JSON.stringify(wanted), name, 'got ' + JSON.stringify(got) + ' want ' + JSON.stringify(wanted)); }
process.on('uncaughtException', (e) => { console.log('FAIL uncaught exception: ' + (e && e.stack || e)); process.exit(1); });
process.on('unhandledRejection', (e) => { console.log('FAIL unhandled rejection: ' + (e && e.stack || e)); process.exit(1); });

const TMP = [];
function tmpDir() { const d = fs.mkdtempSync(path.join(os.tmpdir(), 'cdw-check-')); TMP.push(d); return d; }
function chmodTree(d) {
    try { if (!fs.lstatSync(d).isDirectory()) return; fs.chmodSync(d, 0o700); } catch (e) { return; }
    let list = [];
    try { list = fs.readdirSync(d, { withFileTypes: true }); } catch (e) { return; }
    list.forEach((x) => { if (x.isDirectory()) chmodTree(path.join(d, x.name)); });
}
function rmAll() { TMP.forEach((d) => { try { chmodTree(d); fs.rmSync(d, { recursive: true, force: true }); } catch (e) { /* left */ } }); }
const readJ = (f) => { try { return JSON.parse(fs.readFileSync(f, 'utf8')); } catch (e) { return null; } };
const exists = (f) => { try { fs.lstatSync(f); return true; } catch (e) { return false; } };
const sha256 = (b) => crypto.createHash('sha256').update(b).digest('hex');

/* ---------------- the clock, the car, the canaries ---------------- */

const MIN = 60000, HOUR = 60 * MIN, DAY = 24 * HOUR;
const T0 = Date.UTC(2026, 11, 24, 17, 42, 0);                         // Thu 24.12.2026 18:42 in Belgrade
let NOW = T0;
const CAR = 'car-bmw001', TOK = 'b'.repeat(40), CAR2 = 'car-bmw002', TOK2 = 'c'.repeat(40);
const DOMAIN = 'rec.example.test', CHAT = 555000123;
const CODE = 'KQ7M-2XPD', LINK = 'https://customer.bmwgroup.com/oneid/link?user_code=KQ7M-2XPD';
// put into every played file under names the receiver does not know: none may come out anywhere (section 8)
const VIN = 'WBA0CANARY0000017', TOKEN = 'ACCESS-canary-g1-xxxxxxxx', LAT = 44.123456, WORD = 'HostileCanary';
const LOGS = [];                 // every log line of every receiver started here
const SEEN = [];                 // every answer's text
const WROTE = [];                // every data folder of the run
const PARTS = ['door_fd', 'door_fp', 'door_rd', 'door_rp', 'win_fd', 'win_fp', 'win_rd', 'win_rp', 'boot', 'hood'];
const logs = (from, ev) => LOGS.slice(from).map((l) => JSON.parse(l)).filter((x) => !ev || x.ev === ev);

/** The helper's status as it writes one (o: what differs; api and stream member by member). */
function status(o) {
    const x = o || {};
    return {
        ...(x.kept ? { kept: true } : {}), v: 1, at: x.at === undefined ? NOW : x.at, state: x.state || 'on', why: x.why === undefined ? null : x.why, code: x.code === undefined ? null : x.code,
        lost_n: x.lost_n || 0, applied: Object.assign({ connect_n: 0, disconnect_n: 0, refresh_n: 0 }, x.applied),
        api: Object.assign({ ok: NOW - 2 * MIN, try: NOW - 2 * MIN, next: NOW + 34 * MIN, every_s: 2160, rest: null, used: 31, hand: 3 }, x.api),
        stream: Object.assign({ state: 'up', proved: true, since: NOW - 3 * HOUR, msg: NOW - 20 * MIN, next: null }, x.stream)
    };
}
const fv = (v, t) => ({ v, t });
/** Locked with everything shut at t (more: other fields, or these otherwise; undefined: BMW never gave that one). */
function shut(t, more) {
    const f = { lock: fv('locked', t) };
    PARTS.forEach((p) => { f[p] = fv('closed', t); });
    Object.assign(f, more);
    Object.keys(f).forEach((k) => { if (f[k] === undefined) delete f[k]; });
    return f;
}
/** The helper's state.json. polled: when the last answered poll left (default: two minutes ago). */
const state = (f, polled) => ({ v: 1, at: NOW, polled: polled === undefined ? NOW - 2 * MIN : polled, f });
/** The car left unlocked at t with odometer `odo` read a minute before (null: BMW gave none), seen by a poll at `polled`. */
const left = (t, odo, polled, more) => state(shut(t, Object.assign({ lock: fv('unlocked', t) }, odo === null ? {} : { odo_km: fv(odo, t - MIN) }, more)), polled);
/** The end of the line on the warnings while BMW never told whether the car is in use. */
const BLIND = ' Пока BMW не присылает зажигание по потоку, сообщение может прийти и на короткой остановке.';
const FIGURES = (t) => ({
    fuel_l: fv(27, t), fuel_pct: fv(54, t), range_km: fv(380, t), odo_km: fv(61480, t), volt: fv(12.43, t), service_km: fv(9000, t), service_ym: fv(202706, t), dtc_n: fv(4, t),
    tyre_fl: fv(2.4, t), tyre_fr: fv(2.4, t), tyre_rl: fv(2.5, t), tyre_rr: fv(2.5, t), tyre_fl_t: fv(2.5, t), tyre_fr_t: fv(2.5, t), tyre_rl_t: fv(2.6, t), tyre_rr_t: fv(2.6, t)
});

/** One receiver on its own data folder, with the hands that play the helper, the bridge and the car. */
async function scene(env, over) {
    const dir = tmpDir(), s = { dir, srv: null, hook: null, n0: LOGS.length };
    WROTE.push(dir);
    const file = (...a) => path.join(dir, ...a);
    s.file = file;
    s.out = file('cardata', 'out');
    s.ctlFile = file('cardata', 'in', 'control.json');
    s.saidFile = file('reports', 'bmw_said.json');
    s.start = async (more) => {
        s.srv = await R.start({
            env: RC.envFor(dir, Object.assign({ RECV_TOKENS: CAR + ':' + TOK + ',' + CAR2 + ':' + TOK2, RECV_DOMAIN: DOMAIN, RECV_TZ: 'Europe/Belgrade', RECV_TG_SUMMARY: 'off' }, env, more)),
            sink: (l) => LOGS.push(l),
            over: Object.assign({ now: () => NOW, scrypt: RC.SCRYPT_FAST, reportFirstMs: 100 * HOUR, reportPriceMs: 100 * HOUR, reportHook: (h) => { s.hook = h; } }, over)
        });
    };
    s.end = async () => { if (s.srv) await s.srv.close(); s.srv = null; };
    /** The helper writes its two files (undefined: as it is; null: gone). Each carries the canaries under names that are none of ours. */
    s.play = (st, fl) => {
        fs.mkdirSync(s.out, { recursive: true });
        const put = (name, v) => {
            const f = path.join(s.out, name);
            if (v === undefined) return;
            fs.rmSync(f, { force: true });
            if (v === null) return;
            const more = { vin: VIN, token: TOKEN, where: { latitude: LAT, longitude: LAT }, note: WORD };
            fs.writeFileSync(f, JSON.stringify(name === 'state.json' && v.f ? Object.assign({}, v, more, { f: Object.assign({ lat: fv(LAT, NOW), vin: fv(VIN, NOW) }, v.f) }) : Object.assign({}, v, more)));
        };
        put('status.json', st);
        put('state.json', fl);
    };
    /** The receiver's own control.json as an earlier press left it (null: gone). */
    s.ctl = (c) => {
        fs.mkdirSync(path.dirname(s.ctlFile), { recursive: true });
        fs.rmSync(s.ctlFile, { force: true });
        if (c !== null) fs.writeFileSync(s.ctlFile, JSON.stringify(Object.assign({ v: 1, at: NOW, connect_n: 0, disconnect_n: 0, refresh_n: 0 }, c)));
    };
    /** The bridge: on with a pulse of now and a bound chat, unless o says otherwise. */
    s.bridge = (o) => {
        const x = o || {};
        fs.mkdirSync(file('tg', 'out'), { recursive: true });
        fs.writeFileSync(file('tg', 'out', 'status.json'), JSON.stringify({ v: 1, on: x.on !== false, why: null, bot: 'catrec_test_bot', at: x.at === undefined ? NOW : x.at }));
        fs.writeFileSync(file('tg', 'out', 'chat.json'), JSON.stringify(x.chat === false ? { chat_id: null } : { chat_id: CHAT, bound_at: T0, bind_n: 1 }));
    };
    s.get = async (p) => { const r = await RC.get(s.srv, p); SEEN.push(r.text); return r; };
    s.post = async (p, headers) => { const r = await RC.formPost(s.srv, p, {}, headers); SEEN.push(r.text); return r; };
    s.bmw = async (q) => (await s.get('/ui/api/car' + (q || ''))).json.bmw;
    s.sweep = () => s.hook.sweep();
    /** Our messages waiting in the queue, by name. */
    s.queue = () => (exists(file('tg', 'queue')) ? fs.readdirSync(file('tg', 'queue')).filter((f) => /^bmw-/.test(f)).sort() : []);
    s.msg = (id) => readJ(file('tg', 'queue', id + '.json'));
    /** What the ledger says was told (null: nothing yet). Where the car was seen shut last is a member of its own: s.shutAt(). */
    s.said = () => {
        const x = readJ(s.saidFile);
        if (!x) return x;
        const { shut: at, ...told } = x;
        return at && !told.lock && !told.open && !told.lost_n ? null : told;
    };
    s.shutAt = () => (readJ(s.saidFile) || {}).shut;
    /** The last bmw_warn line of a kind: 'skip stand', 'queued', ... */
    s.last = (kind) => { const l = logs(s.n0, 'bmw_warn').filter((x) => x.kind === kind).pop(); return l ? [l.result, l.why, l.reason].filter(Boolean).join(' ') : null; };
    /** As if nothing had ever been told: no message of ours waits, no ledger, nothing sent. */
    s.forget = () => {
        s.queue().forEach((f) => fs.unlinkSync(file('tg', 'queue', f)));
        fs.rmSync(s.saidFile, { force: true });
        fs.rmSync(file('tg', 'out', 'sent.json'), { force: true });
    };
    await s.start();
    return s;
}

/** A trip of the car: 5 minutes of rows that end at `end`; o.final false: its last segment has not come. */
async function drive(s, name, end, o) {
    const car = (o && o.car) || CAR, n = 750, mono0 = 7200000, mono1 = mono0 + (n - 1) * 400, off = end - mono1, rows = [], held = {}, fin = !(o && o.final === false);
    const vals = { speed_kmh: (t) => (t < 5 ? t * 10 : 50), range_km: () => 420, fuel_l: () => 35, odo_km: (t) => 1000 + Math.round(t / 30) };
    for (let i = 0; i < n; i++) {
        const flags = new Array(F.KEYS.length).fill(false);
        Object.keys(vals).forEach((k) => { const c = F.cell(k, vals[k](i * 0.4)); if (held[k] !== c) { held[k] = c; flags[F.INDEX[k]] = true; } });
        const m = mono0 + i * 400;
        rows.push([m + off, m, F.freshHex(flags, F.KEYS.length)].concat(F.KEYS.map((k) => held[k] || '')).join(','));
    }
    const meta = {
        v: 1, car, trip: name, seq: 0, n: 1, final: fin, why: fin ? 'end' : 'time', app: '0.30.0', node: 'v8.16.2', boot: '3f1c2b9a-0000-4000-8000-0000000000c1', clock: 'ok', off_ms: off, tz_min: 60,
        mono0, mono1, rows: n, cols: F.KEYS.length + 3, upd: {}, lost: 0
    };
    const gz = zlib.gzipSync(Buffer.from(F.segmentText(meta, F.KEYS, rows))), r = await RC.upload(s.srv, car === CAR ? TOK : TOK2, { gz, sha: sha256(gz), meta });
    if (r.status !== 201) throw new Error('upload ' + r.status + ' ' + r.text);
}

/** A phone of the owner's: its key for /api/app/v1. */
async function phone(s) {
    await RC.formPost(s.srv, '/phones/open', {});
    const code = (await RC.get(s.srv, '/ui/api/phones')).json.code, k = crypto.randomBytes(32).toString('base64url');
    const r = await RC.send(s.srv, { method: 'POST', path: '/api/app/v1/pair', body: JSON.stringify({ code, key_sha256: sha256(k), name: 'Test iPhone', app: '0.2.0' }), headers: { 'content-type': 'application/json' } });
    if (r.status !== 201) throw new Error('pair ' + r.status + ' ' + r.text);
    return k;
}
const app = async (s, k, p) => { const r = await RC.send(s.srv, { path: '/api/app/v1/' + p, headers: { authorization: 'Bearer ' + k } }); SEEN.push(r.text); return r; };

/* ---------------- the answer's shape: every key always there ---------------- */

const num = (v) => v === null || (typeof v === 'number' && isFinite(v));
const noteOk = (n) => n === null || (Object.keys(n).join() === 'tone,title,text' && ['info', 'warn', 'ok'].indexOf(n.tone) >= 0 && (n.title === null || (typeof n.title === 'string' && !!n.title)) && typeof n.text === 'string' && !!n.text);
/** null when `b` is a whole `bmw` object; else what is wrong with it. */
function misfit(b) {
    if (!b || typeof b !== 'object' || Object.keys(b).join() !== 'state,first,busy,note,code,can,faults,car,foot') return 'keys: ' + (b && Object.keys(b).join());
    if (['none', 'off', 'ready', 'wait', 'on', 'lost'].indexOf(b.state) < 0 || typeof b.first !== 'boolean' || typeof b.busy !== 'boolean' || !noteOk(b.note)) return 'state, first, busy or note';
    if (!(b.code === null || (Object.keys(b.code).join() === 'code,link,left_min' && /^[A-Za-z0-9-]{4,20}$/.test(b.code.code) && (b.code.link === null || St.LINK_RE.test(b.code.link)) && Number.isInteger(b.code.left_min) && b.code.left_min >= 1))) return 'code';
    if (Object.keys(b.can).join() !== 'connect,disconnect,refresh' || !Object.values(b.can).every((v) => typeof v === 'boolean')) return 'can';
    if (!Array.isArray(b.foot) || !b.foot.every((l) => typeof l === 'string' && !!l)) return 'foot';
    const c = b.car;
    if (c === null) return null;
    if (Object.keys(c).join() !== 'at,head,tone,sub,old,nums_at,fuel_l,fuel_pct,range_km,odo_km,tyres,volt,service,faults,faults_more,faults_care,faults_part,lock,open,times') return 'car keys: ' + Object.keys(c).join();
    if (c.faults_more !== !!(b.faults && b.faults.items.length + b.faults.gone.length) || [null, 'show', 'soon'].indexOf(c.faults_care) < 0 || [null, 'locked', 'partly', 'unlocked'].indexOf(c.lock) < 0 || !Array.isArray(c.open) || Object.keys(c.times).join() !== 'fuel_l,range_km,odo_km,tyres,volt' || !Object.values(c.times).every(num)) return 'the app\'s members';
    if (!num(c.at) || !num(c.nums_at) || typeof c.head !== 'string' || ['ok', 'warn', 'dim'].indexOf(c.tone) < 0 || !(c.sub === null || typeof c.sub === 'string') || !noteOk(c.old)) return 'car words';
    if (![c.fuel_l, c.fuel_pct, c.range_km, c.odo_km, c.volt, c.faults].every(num)) return 'car numbers';
    if (Object.keys(c.tyres).join() !== 'fl,fr,rl,rr' || !Object.values(c.tyres).every((w) => Object.keys(w).join() === 'bar,target' && num(w.bar) && num(w.target))) return 'tyres';
    if (!(c.service === null || (Object.keys(c.service).join() === 'text,late' && typeof c.service.text === 'string' && typeof c.service.late === 'boolean'))) return 'service';
    return null;
}
const NONE = {
    state: 'none', first: false, busy: false,
    note: { tone: 'info', title: 'Модуль BMW ещё не отвечал', text: 'На сервере: docker compose ps cardata; docker compose logs cardata. Если папок нет: mkdir -p data/cams/in data/tg data/cardata/in bmw-keys && sudo chown -R 1000:1000 data bmw-keys' },
    code: null, can: { connect: false, disconnect: false, refresh: false }, faults: null, car: null, foot: []
};
const CAN = (c, d, r) => ({ connect: !!c, disconnect: !!d, refresh: !!r });

/* ======================= 1. bmw_state.js alone ======================= */

function checkPure() {
    const now = T0, good = () => JSON.parse(JSON.stringify(status()));
    NOW = T0;
    const base = good(), cleaned = St.cleanStatus(base, now);
    is(cleaned, {
        at: now, state: 'on', why: null, code: null, lost_n: 0, applied: { connect_n: 0, disconnect_n: 0, refresh_n: 0 },
        api: { ok: now - 2 * MIN, try: now - 2 * MIN, next: now + 34 * MIN, every_s: 2160, rest: null, used: 31, hand: 3 },
        stream: { state: 'up', proved: true, since: now - 3 * HOUR, msg: now - 20 * MIN, odd: null, next: null }
    }, '1 cleanStatus: a status as the helper writes it, member by member');
    const st = (edit) => { const x = good(); edit(x); return St.cleanStatus(x, now); };
    // the whole file is refused
    is([null, undefined, [], [base], 'x', 7, true].map((x) => St.cleanStatus(x, now)), [null, null, null, null, null, null, null], '1 cleanStatus: not a plain object: refused');
    is([st((x) => { x.v = 2; }), st((x) => { x.v = '1'; }), st((x) => { delete x.v; }), St.cleanStatus(Object.create(base), now)], [null, null, null, null], '1 ... no version 1 of its own: refused (one inherited too)');
    is(['x', 1.5, null, St.T2020 - 1, now + 10 * MIN + 1].map((v) => st((x) => { x.at = v; })).concat([st((x) => { delete x.at; })]), new Array(6).fill(null), '1 ... its time: a whole number from 2020 to ten minutes ahead of our clock, else refused');
    is([st((x) => { x.at = St.T2020; }).at, st((x) => { x.at = now + 10 * MIN; }).at], [St.T2020, now + 10 * MIN], '1 ... both ends of that are taken');
    is(['none', 'ON', 'up', 5, null, 'constructor', '__proto__', 'toString'].map((v) => st((x) => { x.state = v; })).concat([st((x) => { delete x.state; })]), new Array(9).fill(null), '1 ... a state that is none of the five: refused');
    const whys = { off: ['no_id', 'bad_id', 'keys_dir'], ready: [null, 'expired', 'denied', 'refused', 'net', 'often', 'changed'], wait: [null], on: [null, 'setup', 'no_car', 'many', 'denied', 'full', 'limit', 'net', 'quota'], lost: [null] };
    const every = ['no_id', 'bad_id', 'keys_dir', null, 'expired', 'denied', 'refused', 'net', 'often', 'changed', 'setup', 'no_car', 'many', 'full', 'limit', 'quota', 'other', '', 5, true, {}, []];
    let wrong = [];
    Object.keys(whys).forEach((s) => every.forEach((w) => { const got = st((x) => { x.state = s; x.why = w; }); if ((got !== null) !== (whys[s].indexOf(w) >= 0)) wrong.push(s + '/' + JSON.stringify(w)); }));
    ok(!wrong.length && st((x) => { delete x.why; }) === null && JSON.stringify(St.WHY) === JSON.stringify(whys), '1 ... `why`: only a word of that state (' + Object.keys(whys).length * every.length + ' pairs), and never none at all', wrong);
    is([st((x) => { delete x.applied; }), st((x) => { x.applied = [1, 2, 3]; }), st((x) => { x.applied = null; }), st((x) => { delete x.applied.refresh_n; }), st((x) => { x.applied.connect_n = -1; }), st((x) => { x.applied.connect_n = 1.5; }),
        st((x) => { x.applied.disconnect_n = '3'; }), st((x) => { x.applied.refresh_n = 2147483648; })], new Array(8).fill(null), '1 ... `applied`: three whole numbers from 0 to 2147483647, else refused');
    is(st((x) => { x.applied = { connect_n: 2147483647, disconnect_n: 0, refresh_n: 7, more: 1 }; }).applied, { connect_n: 2147483647, disconnect_n: 0, refresh_n: 7 }, '1 ... the ends are taken, another member is not');
    // members with an empty value of their own
    is([-1, 1000001, 1.5, 'x', null].map((v) => st((x) => { x.lost_n = v; }).lost_n).concat([st((x) => { x.lost_n = 1000000; }).lost_n, st((x) => { delete x.lost_n; }).lost_n]), [0, 0, 0, 0, 0, 1000000, 0], '1 cleanStatus: lost_n 0..1000000, else 0');
    const code = (c, s) => st((x) => { x.state = s || 'wait'; x.code = c; }).code, C = (o) => Object.assign({ user: CODE, link: LINK, exp: now + 4 * MIN }, o);
    is(code(C()), { user: CODE, link: LINK, exp: now + 4 * MIN }, '1 the code: taken while he is asked to confirm');
    is([code(C(), 'on'), code(C(), 'ready'), code(C(), 'lost'), code(null), code('KQ7M-2XPD'), code([C()])], [null, null, null, null, null, null], '1 ... in no other state, and only as an object');
    is(['KQ7', 'K'.repeat(21), 'KQ7M 2XPD', 'KQ7M<script>', 'KQ7M-2XPD\n', 'КОД-1234', '', 5, null].map((u) => code(C({ user: u }))), new Array(9).fill(null), '1 ... a code of 4 to 20 letters, digits and hyphens, else none');
    is([code(C({ user: 'KQ7M' })).user, code(C({ user: 'K'.repeat(20) })).user], ['KQ7M', 'K'.repeat(20)], '1 ... both lengths\' ends');
    is([now, now - 1, now + HOUR + 1, 1.5, 'x', null].map((e) => code(C({ exp: e }))).concat([code(C({ exp: now + 1 })).exp, code(C({ exp: now + HOUR })).exp]), [null, null, null, null, null, null, now + 1, now + HOUR], '1 ... that runs out later than now and within an hour');
    const link = (l) => code(C({ link: l })).link;
    is(['javascript:alert(1)', 'http://customer.bmwgroup.com/x', 'https://customer.bmwgroup.com.example.net/x', 'https://evilbmwgroup.com/x', 'https://example.net/?u=https://customer.bmwgroup.com/', 'https://user@customer.bmwgroup.com/x',
        'https://customer.bmwgroup.com:8443/x', 'https://customer.bmwgroup.com/x#frag', 'https://Customer.BMWgroup.com/x', 'https://customer.bmwgroup.com/x y', 'https://customer.bmwgroup.com/<script>', 'https://customer.bmwgroup.com/"x',
        'https://customer.bmwgroup.com/' + 'a'.repeat(301), ' https://customer.bmwgroup.com/x', 'https://customer.bmwgroup.com/x\n', '//customer.bmwgroup.com/x', 5, null, { href: LINK }].map(link), new Array(19).fill(null),
    '1 the link: https, a host under bmwgroup.com, no user, port, fragment, space or markup; anything else: the code without a link');
    is(['https://bmwgroup.com', 'https://customer.bmwgroup.com/', 'https://a.b-c.bmwgroup.com/gcdm/x_y.z~w%20?a=1&b=2+3', 'https://customer.bmwgroup.com/' + 'a'.repeat(299)].map((l) => link(l) === l), [true, true, true, true], '1 ... what BMW\'s own addresses look like passes');
    ok(St.LINK_RE.source === '^https:\\/\\/([a-z0-9-]+\\.)*bmwgroup\\.com(\\/[A-Za-z0-9\\/_.~%?=&+-]{0,300})?$', '1 ... the pattern is the contract\'s', St.LINK_RE.source);
    const api = (o) => st((x) => { Object.assign(x.api, o); }).api, stream = (o) => st((x) => { Object.assign(x.stream, o); }).stream;
    is(['ok', 'try'].map((k) => [St.T2020 - 1, now + 10 * MIN + 1, 1.5, 'x'].map((v) => api({ [k]: v })[k]).concat([api({ [k]: St.T2020 })[k], api({ [k]: now + 10 * MIN })[k]])),
        [[null, null, null, null, St.T2020, now + 10 * MIN], [null, null, null, null, St.T2020, now + 10 * MIN]], '1 api.ok, api.try: from 2020 to ten minutes ahead, else null');
    is(['next', 'rest'].map((k) => [St.T2020 - 1, now + 48 * HOUR + 1, 'x'].map((v) => api({ [k]: v })[k]).concat([api({ [k]: now + 48 * HOUR })[k]])), [[null, null, null, now + 48 * HOUR], [null, null, null, now + 48 * HOUR]], '1 api.next, api.rest: up to 48 hours ahead, else null');
    is([[2160, 10800, 3600, 0, '2160', null].map((v) => api({ every_s: v }).every_s), [0, 64, 65, -1, 1.5, 'x'].map((v) => api({ used: v }).used), [0, 3, 4, -1, 2.5, '3'].map((v) => api({ hand: v }).hand)],
        [[2160, 10800, 2160, 2160, 2160, 2160], [0, 64, 0, 0, 0, 0], [0, 3, 0, 0, 0, 0]], '1 api.every_s one of the two paces, used 0..64, hand 0..3, else 2160, 0, 0');
    is([['off', 'unset', 'wait', 'up', 'refused', 'down', 5, null].map((v) => stream({ state: v }).state), [true, false, 'true', 1, null].map((v) => stream({ proved: v }).proved),
        ['since', 'msg', 'odd'].map((k) => [stream({ [k]: now + 10 * MIN + 1 })[k], stream({ [k]: now + 10 * MIN })[k]]), [stream({ next: now + 48 * HOUR + 1 }).next, stream({ next: now + 48 * HOUR }).next]],
    [['off', 'unset', 'wait', 'up', 'refused', 'off', 'off', 'off'], [true, false, false, false, false], [[null, now + 10 * MIN], [null, now + 10 * MIN], [null, now + 10 * MIN]], [null, now + 48 * HOUR]], '1 stream: a state of the five else off, proved only when true, its times as the others');
    const bare = St.cleanStatus({ v: 1, at: now, state: 'ready', why: null, applied: { connect_n: 0, disconnect_n: 0, refresh_n: 0 }, api: [1], stream: 'up' }, now);
    is([bare.api, bare.stream, bare.code, bare.lost_n], [{ ok: null, try: null, next: null, every_s: 2160, rest: null, used: 0, hand: 0 }, { state: 'off', proved: false, since: null, msg: null, odd: null, next: null }, null, 0], '1 ... no api, no stream: each with its empty values');
    const extra = st((x) => { x.vin = VIN; x.token = TOKEN; x.api.host = 'example.net'; x.stream.topic = 'x/y'; });
    ok(JSON.stringify(extra) === JSON.stringify(cleaned) && Object.keys(cleaned).join() === 'at,state,why,code,lost_n,applied,api,stream', '1 ... a member that is none of ours is in nothing that comes out');

    // state.json
    const t = now - 20 * MIN, fields = () => Object.assign(shut(t), { moving: fv(false, t), ignition: fv(false, t), engine: fv(null, t) }, FIGURES(t));
    const whole = St.cleanState({ v: 1, at: now, polled: now - MIN, f: fields() }, now);
    const src = fields();
    ok(Object.keys(whole.f).length === 30 && Object.keys(St.FIELDS).length === 31 && whole.polled === now - MIN && Object.keys(whole).join() === 'polled,f' && St.NAMES.every((n) => JSON.stringify(whole.f[n]) === JSON.stringify(src[n])), '1 cleanState: the 30 fields that the car as shown is made of, as the helper writes them, each { v, t }', whole);
    is([St.NAMES.length, St.NAMES.join(), St.PARTS.join(), St.WATCH.join(), St.NAMES.filter((n) => /lat|lon|place|where|locat|head|alt|pos|gps|^vin/.test(n))], [30,
        'lock,door_fd,door_fp,door_rd,door_rp,win_fd,win_fp,win_rd,win_rp,boot,hood,moving,ignition,engine,fuel_l,fuel_pct,range_km,odo_km,tyre_fl,tyre_fr,tyre_rl,tyre_rr,tyre_fl_t,tyre_fr_t,tyre_rl_t,tyre_rr_t,volt,service_km,service_ym,dtc_n',
        PARTS.join(), 'lock,' + PARTS.join(), []], '1 ... 30 names and no other; the ten parts in their order; none that could be a place');
    is([null, [], 'x', { v: 2, f: fields() }, { f: fields() }, Object.create({ v: 1, f: fields() })].map((x) => St.cleanState(x, now)), new Array(6).fill({ polled: null, f: {} }), '1 ... not a plain object of version 1: empty');
    is([St.T2020 - 1, now + 10 * MIN + 1, 1.5, 'x', undefined].map((p) => St.cleanState({ v: 1, polled: p, f: {} }, now).polled).concat([St.cleanState({ v: 1, polled: now + 10 * MIN, f: [] }, now).polled]), [null, null, null, null, null, now + 10 * MIN], '1 ... polled: from 2020 to ten minutes ahead, else null');
    const one = (name, e) => { const got = St.cleanState({ v: 1, polled: null, f: { [name]: e } }, now).f; return Object.keys(got).length ? got[name] : undefined; };
    wrong = [];
    St.NAMES.forEach((n) => {
        const r = St.FIELDS[n], goodV = r.kind === 'lock' ? 'locked' : r.kind === 'part' ? 'open' : r.kind === 'flag' ? true : r.min;
        // the time
        [[St.T2020, true], [now + 10 * MIN, true], [St.T2020 - 1, false], [now + 10 * MIN + 1, false], [1.5, false], ['x', false], [null, false], [undefined, false]].forEach((c) => { if ((one(n, { v: goodV, t: c[0] }) !== undefined) !== c[1]) wrong.push(n + ' t ' + c[0]); });
        // the value
        const yes = r.kind === 'lock' ? ['locked', 'unlocked', 'partly', null] : r.kind === 'part' ? ['closed', 'open', null] : r.kind === 'flag' ? [true, false, null] : r.ym ? [202001, 202612, 209912] : [r.min, r.max, r.whole ? r.min + 1 : (r.min + r.max) / 2 + 0.01];
        const step = r.kind === 'number' ? (r.whole ? 1 : 0.01) : 0;
        const no = (r.kind === 'lock' ? ['open', 'closed', 'LOCKED', 'secured', true, 1, '', {}] : r.kind === 'part' ? ['locked', 'ajar', 'OPEN', true, 0, '', []] : r.kind === 'flag' ? ['true', 'false', 0, 1, 'open', '']
            : [r.min - step, r.max + step, null, String(r.min), NaN, Infinity, true, [r.min]].concat(r.whole ? [r.min + 0.5] : [], r.ym ? [202600, 202613, 202699, 202000] : [])).concat([undefined]);
        yes.forEach((v) => { const got = one(n, { v, t }); if (!got || got.v !== v || got.t !== t || Object.keys(got).join() !== 'v,t') wrong.push(n + ' not taken ' + JSON.stringify(v)); });
        no.forEach((v) => { if (one(n, { v, t }) !== undefined) wrong.push(n + ' taken ' + String(v)); });
        // an entry that is no object, and one with more in it
        ['locked', 27, null, [{ v: goodV, t }], true].forEach((e) => { if (one(n, e) !== undefined) wrong.push(n + ' entry ' + JSON.stringify(e)); });
        if (JSON.stringify(one(n, { v: goodV, t, unit: 'kPa', key: 'vehicle.x', vin: VIN })) !== JSON.stringify({ v: goodV, t })) wrong.push(n + ' extra members');
    });
    ok(!wrong.length, '1 cleanState, field by field: BMW\'s time from 2020 to ten minutes ahead; a value of its row (both ends, one step beyond, null only for the lock, a part and a flag, whole where it must be, a month 01..12); else the field is not there', wrong.slice(0, 12));
    // BMW's services one by one: a list, for the table of the car's state
    const S1 = { id: 1, code: 'oil', ym: 202709, km: 8200, status: 'OK' }, none = { id: null, code: null, ym: null, km: null, status: null }, list = (v) => { const e = one('cbs', { v, t }); return e && e.v; };
    is([list([]), list([S1]), list([Object.assign({ title: 'TitleCanary', vin: VIN }, S1)]), list([null, 7, 'x', [], {}, { ym: 202709 }]), list(new Array(40).fill(S1)).length], [[], [S1], [S1], [], 40], '1 ... the services: made anew, member by member; an entry with neither a number nor a row of ours goes');
    is(list([{ id: 1, code: 'toString', ym: 202713, km: 200001, status: 'ok' }, { id: 1.5, code: 'oil', ym: '202709', km: '1', status: 'PENDING' }, Object.create(S1)]), [Object.assign({}, none, { id: 1 }), Object.assign({}, none, { code: 'oil', status: 'PENDING' })], '1 ... of a member that does not fit nothing is left');
    is([null, {}, 'x', 7, new Array(41).fill(S1)].map(list), new Array(5).fill(undefined), '1 ... no list, or one of 41: no such field');
    const ranges = St.NAMES.filter((n) => St.FIELDS[n].kind === 'number').map((n) => n + ' ' + St.FIELDS[n].min + '..' + St.FIELDS[n].max + (St.FIELDS[n].whole ? ' whole' : '')).join('; ');
    ok(ranges === 'fuel_l 0..200; fuel_pct 0..100 whole; range_km 0..3000 whole; odo_km 0..2000000 whole; tyre_fl 0.5..5; tyre_fr 0.5..5; tyre_rl 0.5..5; tyre_rr 0.5..5; tyre_fl_t 0.5..5; tyre_fr_t 0.5..5; tyre_rl_t 0.5..5; tyre_rr_t 0.5..5; ' +
        'volt 5..20; service_km -100000..100000 whole; service_ym 202001..209912 whole; dtc_n 0..999 whole', '1 ... the ranges are the contract\'s', ranges);
    const hostile = JSON.parse('{"v":1,"polled":null,"f":{"__proto__":{"v":"open","t":' + t + '},"constructor":{"v":"open","t":' + t + '},"toString":{"v":1,"t":' + t + '},"lat":{"v":44.123456,"t":' + t + '},"vin":{"v":"' + VIN + '","t":' + t + '},"lock":{"v":"locked","t":' + t + '}}}');
    const inherited = St.cleanState({ v: 1, f: Object.create({ lock: fv('unlocked', t), boot: fv('open', t) }) }, now);
    ok(JSON.stringify(St.cleanState(hostile, now)) === JSON.stringify({ polled: null, f: { lock: fv('locked', t) } }) && !Object.keys(inherited.f).length && ({}).v === undefined && ({}).t === undefined,
        '1 ... a field named __proto__, constructor, lat or vin is never looked at; one that the file\'s object only inherits is not taken', [St.cleanState(hostile, now), inherited]);

    // the receiver's own two files
    is([St.cleanControl(null), St.cleanControl([]), St.cleanControl({ at: 5, connect_n: 3, disconnect_n: 1, refresh_n: 7, x: 1 }), St.cleanControl({ at: 'x', connect_n: -1, disconnect_n: 1.5, refresh_n: 2147483648 })],
        [{ at: 0, connect_n: 0, disconnect_n: 0, refresh_n: 0 }, { at: 0, connect_n: 0, disconnect_n: 0, refresh_n: 0 }, { at: 5, connect_n: 3, disconnect_n: 1, refresh_n: 7 }, { at: 0, connect_n: 0, disconnect_n: 0, refresh_n: 0 }],
        '1 cleanControl: the three counters and the time, each 0 when it is no such number');
    const NOT = { lock: null, open: null };
    const led = { v: 1, lock: { key: 'o61480', at: now }, open: null, shut: { lock: 'o61480', open: 'd20261224' }, lost_n: 2, lost_at: now - HOUR, sent: { lock: [now - 3, now - 2, now - 1, now], open: [] } };
    is([St.cleanSaid(led), St.cleanSaid(null), St.cleanSaid({ v: 2, lock: led.lock }), St.cleanSaid({ v: 1, lock: { key: '<b>', at: now }, open: { key: 'd20261224' }, shut: { lock: 'x61480', open: 7 }, lost_n: -1, lost_at: 'x', sent: { lock: [1, 'x', 2, 3, 4, 5], open: 'x' } })],
        [Object.assign({}, led, { v: undefined }), { lock: null, open: null, shut: NOT, lost_n: 0, lost_at: null, sent: { lock: [], open: [] } }, { lock: null, open: null, shut: NOT, lost_n: 0, lost_at: null, sent: { lock: [], open: [] } },
            { lock: null, open: null, shut: NOT, lost_n: 0, lost_at: null, sent: { lock: [2, 3, 4, 5], open: [] } }], '1 cleanSaid: every member by its kind, a wrong one empty; the newest four times kept');
    is([St.STALE_MS, P.PULSE_STALE_MS, St.STAND, St.FRESH, St.LOOK, St.SLACK, St.USE, St.LIVE, St.GAP, St.CAP], [15 * MIN, 15 * MIN, 10 * MIN, 12 * HOUR, 45 * MIN, 5 * MIN, 3 * HOUR, 10 * MIN, 30 * MIN, 4], '1 the numbers: three pulses; 10 min, 12 h, 45 min, 5 min, 3 h, 10 min, 30 min, four');
}

/* ======================= 2. hostile files through the receiver ======================= */

async function checkHostile() {
    NOW = T0;
    const s = await scene();
    const t = NOW - 20 * MIN, fine = () => status({ state: 'on' }), vals = () => state(shut(t, FIGURES(t)));
    const fifo = (f) => { fs.rmSync(f, { force: true }); return childProcess.spawnSync('mkfifo', [f]).status === 0; };
    const sFile = path.join(s.out, 'status.json'), fFile = path.join(s.out, 'state.json');
    /** Two looks at the page after `put` made the file what it is: the answer, and the bmw_file lines they made. */
    const look = async (put) => {
        NOW += 11 * MIN;                                 // a file's trouble is said once in ten minutes
        s.play(fine(), vals());
        put();
        const n0 = LOGS.length, a = await s.get('/ui/api/car'), b = await s.get('/ui/api/car'), old = await s.get('/car?old=1');
        return { a, b, old, bmw: a.json && a.json.bmw, lines: logs(n0, 'bmw_file').map((l) => l.lvl + ' ' + l.name + ' ' + l.why) };
    };
    const none = (r, why, name) => {
        ok(r.a.status === 200 && r.b.status === 200 && r.old.status === 200 && JSON.stringify(r.bmw) === JSON.stringify(Object.assign({}, NONE, { car: r.bmw && r.bmw.car, faults: r.bmw && r.bmw.faults })) && misfit(r.bmw) === null &&
            JSON.stringify(r.lines) === JSON.stringify(['warn status ' + why]) && [r.a.text, r.old.text].every((x) => x.indexOf(WORD) < 0 && x.indexOf(VIN) < 0),
        '2 status.json ' + name + ': 200, the whole shape, «Модуль BMW ещё не отвечал», nothing of the file, one bmw_file line (' + why + ')', [r.a.status, r.lines, r.bmw && r.bmw.state, misfit(r.bmw)]);
    };
    let r = await look(() => {});
    ok(r.bmw.state === 'on' && r.bmw.car && r.bmw.car.head === 'Машина закрыта' && !r.lines.length && misfit(r.bmw) === null, '2 the two files as the helper writes them: connected, the car, no line', [r.bmw.state, r.lines]);
    // status.json
    const secret = exists(s.file('keys.json')) ? 'keys.json' : path.join('auth', 'owner.json');
    r = await look(() => { fs.rmSync(sFile); fs.symlinkSync(path.join('..', '..', secret), sFile); });
    none(r, 'link', 'a link to ' + secret + ' (' + (exists(s.file(secret)) ? 'there' : 'MISSING') + ')');
    ok(exists(s.file(secret)) && r.a.text.indexOf('"sha') < 0 && r.a.text.indexOf('scrypt') < 0, '2 ... and that file is not read', secret);
    const aside = s.file('cardata', 'aside.json');
    fs.writeFileSync(aside, JSON.stringify(fine()));
    r = await look(() => { fs.writeFileSync(aside, JSON.stringify(fine())); fs.rmSync(sFile); fs.symlinkSync(aside, sFile); });
    none(r, 'link', 'a link to a status that would pass');
    r = await look(() => { fs.rmSync(sFile); fs.writeFileSync(sFile, Buffer.alloc(5 * 1024 * 1024, 0x20)); });
    none(r, 'too_big', 'of 5 MiB');
    r = await look(() => { fs.writeFileSync(sFile, JSON.stringify(Object.assign(fine(), { pad: WORD + 'x'.repeat(8192) }))); });
    none(r, 'too_big', 'a byte over 8 KiB');
    r = await look(() => { fs.writeFileSync(sFile, '{"v":1,"at":' + NOW + ',"state":"on","note":"' + WORD + '"'); });
    none(r, 'broken', 'cut short');
    r = await look(() => { fs.writeFileSync(sFile, JSON.stringify([fine(), WORD])); });
    none(r, 'refused', 'an array');
    r = await look(() => { fs.writeFileSync(sFile, JSON.stringify(Object.assign(fine(), { at: String(NOW), state: ['on'], note: WORD }))); });
    none(r, 'refused', 'of wrong kinds');
    r = await look(() => { fs.writeFileSync(sFile, JSON.stringify(Object.assign(fine(), { why: WORD }))); });
    none(r, 'refused', 'with a word that is none of ours');
    r = await look(() => { fs.writeFileSync(sFile, JSON.stringify(Object.assign(fine(), { at: NOW + 365 * DAY }))); });
    none(r, 'refused', 'of next year');
    r = await look(() => { fs.rmSync(sFile); fs.mkdirSync(sFile); });
    none(r, 'not_file', 'a folder');
    fs.rmdirSync(sFile);
    if (fifo(sFile)) {
        r = await look(() => { fifo(sFile); });
        none(r, 'not_file', 'a FIFO (the read never waits)');
    } else console.log('skip 2 a FIFO: no mkfifo here');
    if (!ROOT_USER) {
        r = await look(() => { fs.chmodSync(sFile, 0o000); });
        none(r, 'EACCES', 'that cannot be read (0000)');
        s.bridge();
        fs.chmodSync(fFile, 0o644);
        fs.writeFileSync(fFile, JSON.stringify(left(NOW - 15 * MIN, 61480, NOW - 2 * MIN)));
        await s.sweep();
        ok(!s.queue().length && !exists(s.saidFile), '2 ... and nothing is decided from it: no message, no ledger', s.queue());
    } else console.log('skip 2 a file that cannot be read: running as root');
    // the helper's folder itself is no folder
    const real = s.out + '-real';
    r = await look(() => { fs.renameSync(s.out, real); fs.symlinkSync(real, s.out); });
    ok(JSON.stringify(r.bmw) === JSON.stringify(NONE) && JSON.stringify(r.lines) === JSON.stringify(['warn status link', 'warn state link']) && r.a.text.indexOf(WORD) < 0,
        '2 the helper\'s folder itself a link to one with two files that would pass: neither is read, a line each', [r.bmw && r.bmw.state, r.lines]);
    fs.unlinkSync(s.out);
    fs.renameSync(real, s.out);
    // a status that is taken, with a code that is not
    const wait = (code) => () => { fs.writeFileSync(sFile, JSON.stringify(status({ state: 'wait', code }))); };
    const NO_LINK = '1. Откройте страницу подтверждения BMW: её адрес есть в кабинете BMW CarData. 2. Войдите под своей учётной записью BMW. 3. Введите этот код и подтвердите. Эта страница обновится сама.';
    for (const bad of ['javascript:alert(1)//' + WORD, 'https://customer.bmwgroup.com.example.net/' + WORD, 'https://example.net/' + WORD, 'https://customer.bmwgroup.com/"><script>' + WORD + '</script>']) {
        r = await look(wait({ user: CODE, link: bad, exp: NOW + 11 * MIN + 4 * MIN }));
        ok(r.bmw.state === 'wait' && JSON.stringify(r.bmw.code) === JSON.stringify({ code: CODE, link: null, left_min: 4 }) && r.bmw.note.text === NO_LINK && misfit(r.bmw) === null && !r.lines.length &&
            [r.a.text, r.old.text].every((x) => x.indexOf(WORD) < 0 && x.indexOf('javascript') < 0 && x.indexOf('example.net') < 0 && x.indexOf('<script') < 0) && r.old.text.indexOf('Открыть сайт BMW') < 0,
        '2 a link that is not BMW\'s: the code without a link, the words say where to go, nothing of it on either page: ' + bad.slice(0, 40), [r.bmw.code, r.lines]);
    }
    r = await look(wait({ user: '<script>' + WORD, link: LINK, exp: NOW + 11 * MIN + 4 * MIN }));
    ok(r.bmw.state === 'wait' && r.bmw.code === null && r.bmw.note.text === NO_LINK && r.bmw.busy === true && misfit(r.bmw) === null && [r.a.text, r.old.text].every((x) => x.indexOf(WORD) < 0 && x.indexOf('<script') < 0 && x.indexOf(LINK) < 0),
        '2 a code with markup: no code, no link', r.bmw.code);
    // state.json
    const empty = (x, why, name) => {
        ok(x.bmw.state === 'on' && x.bmw.car === null && x.bmw.note && /^BMW пока ничего не сообщил/.test(x.bmw.note.text) && misfit(x.bmw) === null && JSON.stringify(x.lines) === JSON.stringify(why ? ['warn state ' + why] : []) &&
            [x.a.text, x.old.text].every((y) => y.indexOf(WORD) < 0 && y.indexOf(VIN) < 0), '2 state.json ' + name + ': connected, no car, ' + (why ? 'one bmw_file line (' + why + ')' : 'no line'), [x.bmw.state, x.bmw.car, x.lines]);
    };
    r = await look(() => { fs.rmSync(fFile); fs.symlinkSync(aside, fFile); fs.writeFileSync(aside, JSON.stringify(vals())); });
    empty(r, 'link', 'a link to a state that would pass');
    r = await look(() => { fs.rmSync(fFile); fs.writeFileSync(fFile, Buffer.alloc(5 * 1024 * 1024, 0x20)); });
    empty(r, 'too_big', 'of 5 MiB');
    r = await look(() => { fs.writeFileSync(fFile, JSON.stringify([vals()])); });
    empty(r, 'refused', 'an array');
    r = await look(() => { fs.writeFileSync(fFile, JSON.stringify(Object.assign(vals(), { v: 2 }))); });
    empty(r, 'refused', 'of another version');
    r = await look(() => { fs.writeFileSync(fFile, '{"v":1,"f":{"lock":'); });
    empty(r, 'broken', 'cut short');
    r = await look(() => { fs.rmSync(fFile); });
    empty(r, 'missing', 'not there while the helper answers');
    if (fifo(fFile)) {
        r = await look(() => { fifo(fFile); });
        empty(r, 'not_file', 'a FIFO');
        fs.rmSync(fFile);
    }
    r = await look(() => { fs.writeFileSync(fFile, JSON.stringify(state(shut(NOW + 365 * DAY, FIGURES(NOW + 365 * DAY))))); });
    empty(r, null, 'with times of next year: every field dropped');
    r = await look(() => {
        fs.writeFileSync(fFile, '{"v":1,"at":' + NOW + ',"polled":' + NOW + ',"f":{"__proto__":{"v":"open","t":' + NOW + '},"constructor":{"v":"' + WORD + '","t":' + NOW + '},"lock":{"v":"open","t":' + NOW + '},"door_fd":{"v":true,"t":' + NOW + '},' +
            '"boot":{"v":"<b>' + WORD + '</b>","t":' + NOW + '},"fuel_l":{"v":"27","t":' + NOW + '},"volt":{"v":1200,"t":' + NOW + '},"odo_km":{"v":61480.5,"t":' + NOW + '},"service_ym":{"v":202613,"t":' + NOW + '},"hood":{"v":"closed","t":"' + NOW + '"},' +
            '"win_fd":{"v":"closed","t":' + NOW + '},"range_km":{"v":380,"t":' + NOW + '}}}');
    });
    const c = r.bmw.car;
    ok(c && c.head === 'Закрыта ли машина, BMW не сообщил' && c.range_km === 380 && [c.fuel_l, c.volt, c.odo_km, c.service].every((v) => v === null) && /^Открытого нет\. Нет данных: дверь водителя, /.test(c.sub) && c.sub.indexOf('окно водителя') < 0 &&
        misfit(r.bmw) === null && !r.lines.length && ({}).v === undefined && [r.a.text, r.old.text].every((x) => x.indexOf(WORD) < 0 && x.indexOf('<b>' + WORD) < 0),
    '2 state.json with wrong kinds, numbers out of range and a field named __proto__: what fits is shown, the rest is not there, no line', c);
    if (!ROOT_USER) {
        r = await look(() => { fs.writeFileSync(fFile, JSON.stringify(left(NOW - 15 * MIN, 61480, NOW - 2 * MIN))); fs.chmodSync(fFile, 0o000); });
        empty(r, 'EACCES', 'that cannot be read (0000)');
        s.bridge();
        await s.sweep();
        ok(!s.queue().length && !exists(s.saidFile), '2 ... and no warning is decided, nothing is written', s.queue());
        fs.chmodSync(fFile, 0o644);
    }
    await s.end();

    // one writer: the helper's folder read-only for a whole run of the receiver
    if (ROOT_USER) { console.log('skip 2 cardata/out read-only: running as root'); return; }
    NOW = T0;
    const w = await scene();
    w.bridge();
    await drive(w, '20261224-1500-cdw001', NOW - 3 * HOUR);
    w.play(status({ state: 'on' }), left(NOW - 15 * MIN, 61480, NOW - 2 * MIN, Object.assign(FIGURES(NOW - 15 * MIN), { odo_km: fv(61480, NOW - 16 * MIN), win_fd: fv('open', NOW - 15 * MIN) })));
    const snap = () => fs.readdirSync(w.out).sort().map((f) => { const x = fs.lstatSync(path.join(w.out, f)); return [f, x.ino, x.size, x.mtimeMs, sha256(fs.readFileSync(path.join(w.out, f)))].join(); }).join(' | ');
    const before = snap(), n0 = LOGS.length;
    fs.chmodSync(w.out, 0o500);
    await w.sweep();
    const k = await phone(w);
    const got = [(await w.get('/ui/api/car')).status, (await w.get('/car?old=1')).status, (await app(w, k, 'state')).status, (await app(w, k, 'car')).status, (await w.post('/bmw/refresh')).headers.location, (await w.post('/bmw/disconnect')).headers.location];
    await w.sweep();
    await w.end();
    await w.start();
    got.push((await w.get('/ui/api/car')).json.bmw.state);
    await w.sweep();
    const loud = logs(n0).filter((l) => l.lvl !== 'info' && l.ev !== 'auth_env_ignored');        // (that one: the restart finds the password it was started with already kept)
    is([got, w.queue(), snap() === before, loud.map((l) => l.ev + ' ' + (l.reason || l.why || l.msg || ''))], [[200, 200, 200, 200, '/car?m=bmw_refresh', '/car?m=bmw_busy', 'on'], ['bmw-lock-o61480.json', 'bmw-open-o61480.json'], true, []],
        '2 cardata/out read-only for a whole run (pages, the app, buttons, sweeps with two warnings, a restart): everything works, not one warn line, out/ as it was');
    fs.chmodSync(w.out, 0o700);
    await w.end();
}

/* ======================= 3. every sentence ======================= */

async function checkWords() {
    NOW = T0;
    const s = await scene();
    const t = NOW - 15 * MIN, vals = () => state(shut(t, FIGURES(t)));
    const note = (tone, title, text) => ({ tone, title, text });
    /** One state of the connection as the answer gives it: [state, first, busy, note, can]. */
    const row = async (st, fl, ctl) => {
        s.play(st, fl === undefined ? null : fl);
        s.ctl(ctl === undefined ? null : ctl);
        const b = await s.bmw();
        return misfit(b) || [b.state, b.first, b.busy, b.note, b.can];
    };
    is([await s.bmw()], [NONE], '3 no folder of the helper at all: «Модуль BMW ещё не отвечал», one quiet line, no button');
    fs.mkdirSync(s.out, { recursive: true });
    is([await s.bmw(), logs(s.n0).filter((l) => l.lvl !== 'info')], [NONE, []], '3 ... nor with its folder empty; a helper that never ran is nothing to warn of in the log');
    // 2: silent
    is(await row(status({ at: NOW - 15 * MIN - 1 }), vals()), ['on', true, false, note('warn', 'Модуль BMW не отвечает с 24.12 18:26', 'Ниже то, что он успел узнать. На сервере: docker compose ps cardata; docker compose logs cardata'), CAN()],
        '3 a pulse older than 15 minutes: «Модуль BMW не отвечает с …», no button');
    const stale = await s.bmw();
    ok(stale.car && stale.car.tone === 'dim' && stale.car.head === 'Машина закрыта' && !stale.foot.length && stale.code === null, '3 ... the values are still shown, dimmed, without the lines under them', stale.car);
    is((await row(status({ at: NOW - 15 * MIN }), vals()))[3], null, '3 ... at 15 minutes exactly it still pulses');
    is([(await row(status({ at: NOW - 16 * MIN, state: 'off', why: 'no_id' })))[1], (await row(status({ at: NOW - 16 * MIN, state: 'wait', code: { user: CODE, link: LINK, exp: NOW + 4 * MIN } }))).slice(2, 5).map((x) => (x && x.title) || x), (await s.bmw()).code],
        [false, [false, 'Модуль BMW не отвечает с 24.12 18:26', CAN()], null], '3 ... a silent helper that was never set up stays a quiet line; one that showed a code shows none');
    // 3, 4: a press
    const late = note('warn', 'Модуль BMW не взял запрос', 'Подождите минуту; если ничего не изменится, на сервере: docker compose logs cardata');
    is(await row(status({ state: 'ready' }), null, { connect_n: 1, at: NOW - 30000 }), ['ready', true, true, note('info', null, 'Запрашиваю код у BMW…'), CAN()], '3 a press of «Подключить BMW» not applied yet: «Запрашиваю код у BMW…», busy, no button');
    is(await row(status({ state: 'ready' }), null, { connect_n: 1, at: NOW - 30001 }), ['ready', true, true, late, CAN()], '3 ... not taken after 30 seconds: «Модуль BMW не взял запрос»');
    is(await row(status({ state: 'on', applied: { connect_n: 1 } }), vals(), { connect_n: 1, disconnect_n: 1 }), ['on', true, true, note('info', null, 'Отключаю…'), CAN()], '3 a press of «Отключить BMW»: «Отключаю…»');
    is(await row(status({ state: 'on', applied: { connect_n: 1 } }), vals(), { connect_n: 1, refresh_n: 1 }), ['on', true, true, note('info', null, 'Спрашиваю BMW…'), CAN()], '3 a press of «Обновить»: «Спрашиваю BMW…»');
    is([(await row(status({ state: 'on' }), vals(), { connect_n: 1, disconnect_n: 1, refresh_n: 1 }))[3].text, (await row(status({ state: 'on', applied: { disconnect_n: 1 } }), vals(), { connect_n: 1, disconnect_n: 1, refresh_n: 1 }))[3].text,
        (await row(status({ state: 'on', applied: { disconnect_n: 1, connect_n: 2 } }), vals(), { connect_n: 1, disconnect_n: 1, refresh_n: 1 }))[3].text, (await row(status({ state: 'on', applied: { disconnect_n: 1, connect_n: 2, refresh_n: 1 } }), vals(), { connect_n: 1, disconnect_n: 1, refresh_n: 1 }))[3]],
    ['Отключаю…', 'Запрашиваю код у BMW…', 'Спрашиваю BMW…', null], '3 ... several at once: the disconnect first, then the connect, then the refresh; a counter the helper is ahead of is no press');
    is((await row(status({ state: 'ready', at: NOW - 16 * MIN }), null, { connect_n: 1 })).slice(2, 4).map((x) => (x && x.title) || x), [false, 'Модуль BMW не отвечает с 24.12 18:26'], '3 ... nobody waits for a helper that is silent');
    // 5-7: off
    is(await row(status({ state: 'off', why: 'no_id' })), ['off', false, false, note('info', null, 'BMW не подключён. Сервер может между поездками узнавать у BMW, закрыта ли машина, сколько топлива и какое давление в шинах. Как подключить: README, раздел «Данные BMW».'), CAN()],
        '3 off, no Client ID: one quiet line');
    const heldOff = await row(status({ state: 'off', why: 'no_id', kept: true })), others = [await row(status({ state: 'off', why: 'keys_dir', kept: true })), await row(status({ state: 'ready', kept: true }))];
    is([heldOff[0], heldOff[1], heldOff[3].tone, heldOff[3].title, heldOff[4], others.map((x) => x[3].title)], ['off', true, 'warn', 'BMW выключен, но вход остался на сервере', CAN(false, true), ['Модуль BMW не может писать в папку bmw-keys', 'BMW ещё не подключён']],
        '3 off, a login of BMW\'s still on the disk: said, with «Отключить BMW»');
    is(await row(status({ state: 'off', why: 'bad_id' })), ['off', true, false, note('warn', 'Client ID вписан с ошибкой', 'В файле .env на сервере строка RECV_BMW_CLIENT_ID должна быть такой, как её показывает кабинет BMW CarData: буквы, цифры и дефисы, без кавычек и пробелов. Поправьте и выполните docker compose up -d'), CAN()],
        '3 off, a malformed Client ID');
    is(await row(status({ state: 'off', why: 'keys_dir' })), ['off', true, false, note('warn', 'Модуль BMW не может писать в папку bmw-keys', 'На сервере: mkdir -p bmw-keys && sudo chown -R 1000:1000 bmw-keys, затем docker compose restart cardata'), CAN()], '3 off, the keys folder');
    // 8-14: ready
    const READY = [
        [null, 'info', 'BMW ещё не подключён', 'Нажмите «Подключить BMW»: сервер получит у BMW код, а вы подтвердите его на сайте BMW под своей учётной записью. Пароль от BMW серверу не нужен.'],
        ['expired', 'warn', 'Код не подтвердили вовремя', 'Он больше не действует. Нажмите «Подключить BMW» и получите новый.'],
        ['denied', 'warn', 'На сайте BMW подключение отклонили', 'Если это вышло случайно, нажмите «Подключить BMW» ещё раз.'],
        ['refused', 'warn', 'BMW не выдал код', 'Проверьте в кабинете BMW CarData: Client ID в файле .env тот же, что там, и у него включены «CarData API» и «CarData Stream». Потом нажмите «Подключить BMW» ещё раз.'],
        ['net', 'warn', 'BMW сейчас не отвечает', 'Попробуйте через несколько минут.'],
        ['often', 'warn', 'Кодов запрошено слишком много', 'Подождите час и нажмите «Подключить BMW».'],
        ['changed', 'warn', 'Client ID в .env изменился', 'Прежний вход относился к другому Client ID, сервер его забыл. Нажмите «Подключить BMW».']
    ];
    for (const x of READY) is(await row(status({ state: 'ready', why: x[0] })), ['ready', true, false, note(x[1], x[2], x[3]), CAN(1)], '3 ready, ' + x[0] + ': «' + x[2] + '», «Подключить BMW» alone');
    // 15, 16: the code
    const CONFIRM = 'Подтвердите доступ на сайте BMW';
    s.play(status({ state: 'wait', code: { user: CODE, link: LINK, exp: NOW + 4 * MIN } }), null);
    s.ctl(null);
    let b = await s.bmw();
    is([misfit(b), b.state, b.first, b.busy, b.note, b.code, b.can, b.car, b.foot], [null, 'wait', true, true, note('info', CONFIRM, '1. Нажмите «Открыть сайт BMW». 2. Войдите под своей учётной записью BMW. 3. Сверьте код и подтвердите. Эта страница обновится сама.'),
        { code: CODE, link: LINK, left_min: 4 }, CAN(0, 1), null, []], '3 waiting for him: the code, BMW\'s link, four minutes, «Отменить», busy');
    const mins = [];
    for (const ms of [4 * MIN - 1, 3 * MIN + 1, 3 * MIN, 59999, 1]) { s.play(status({ state: 'wait', code: { user: CODE, link: LINK, exp: NOW + ms } })); mins.push((await s.bmw()).code.left_min); }
    is(mins, [4, 4, 3, 1, 1], '3 ... the minutes left, rounded up, never under one');
    const NO_LINK = note('info', CONFIRM, '1. Откройте страницу подтверждения BMW: её адрес есть в кабинете BMW CarData. 2. Войдите под своей учётной записью BMW. 3. Введите этот код и подтвердите. Эта страница обновится сама.');
    s.play(status({ state: 'wait', code: { user: CODE, link: null, exp: NOW + 4 * MIN } }));
    b = await s.bmw();
    is([b.note, b.code, b.can, b.busy], [NO_LINK, { code: CODE, link: null, left_min: 4 }, CAN(0, 1), true], '3 ... a code without a link: the words say where to go');
    for (const code of [null, { user: CODE, link: LINK, exp: NOW }]) {
        s.play(status({ state: 'wait', code }));
        b = await s.bmw();
        is([b.note, b.code, b.can, b.busy], [NO_LINK, null, CAN(0, 1), true], '3 ... no code (' + (code ? 'run out this moment' : 'none') + '): the same words, «Отменить»');
    }
    // 17-26: connected
    const ON = [
        ['setup', {}, 'ok', null, 'Подключено. Спрашиваю у BMW первые данные…', CAN(0, 1), true],
        ['no_car', {}, 'warn', 'BMW не показывает серверу вашу машину', 'В учётной записи BMW нет машины, у которой вы основной пользователь. Проверьте это в приложении My BMW и нажмите «Обновить».', CAN(0, 1, 1)],
        ['many', {}, 'warn', 'В учётной записи BMW несколько машин', 'Эта версия сервера работает с одной машиной в учётной записи. Если лишнюю убрали из учётной записи, нажмите «Обновить».', CAN(0, 1, 1)],
        ['denied', { next: NOW + 28 * MIN }, 'warn', 'BMW не отдаёт данные машины', 'В кабинете BMW CarData у вашего Client ID должен быть включён «CarData API». Если его включили после подключения: нажмите «Отключить BMW», затем «Подключить BMW». Следующая попытка сервера 24.12 19:10.', CAN(0, 1, 1)],
        ['denied', { next: null }, 'warn', 'BMW не отдаёт данные машины', 'В кабинете BMW CarData у вашего Client ID должен быть включён «CarData API». Если его включили после подключения: нажмите «Отключить BMW», затем «Подключить BMW».', CAN(0, 1, 1)],
        ['full', {}, 'warn', 'У BMW заняты все 10 наборов данных', 'Их создают программы с доступом к CarData. Удалите лишние в кабинете BMW CarData и нажмите «Обновить».', CAN(0, 1, 1)],
        ['limit', { rest: NOW + 7 * HOUR + 23 * MIN }, 'warn', 'Запросы к BMW на сегодня кончились', 'BMW даёт 50 в сутки. Сервер спросит снова 25.12 02:05. Поток, если он подключён, работает как обычно.', CAN(0, 1)],
        ['limit', { rest: null }, 'warn', 'Запросы к BMW на сегодня кончились', 'BMW даёт 50 в сутки. Сервер спросит снова позже. Поток, если он подключён, работает как обычно.', CAN(0, 1)],
        ['net', { ok: NOW - 2 * MIN, next: NOW + 34 * MIN }, 'warn', 'BMW не отвечает с 24.12 18:40', 'Сервер пробует сам, следующая попытка 24.12 19:16. Ниже последние данные.', CAN(0, 1, 1)],
        ['net', { ok: null, next: null }, 'warn', 'BMW не отвечает', 'Сервер пробует сам. Ниже последние данные.', CAN(0, 1, 1)],
        ['quota', { next: NOW + 7 * HOUR + 23 * MIN }, 'warn', 'Запросы к BMW на сегодня израсходованы', 'Сервер продолжит сам 25.12 02:05.', CAN(0, 1, 1)],
        ['quota', { next: null, hand: 0 }, 'warn', 'Запросы к BMW на сегодня израсходованы', 'Сервер продолжит сам.', CAN(0, 1)]
    ];
    for (const x of ON) is(await row(status({ why: x[0], api: x[1] }), vals()), ['on', true, !!x[6], note(x[2], x[3], x[4]), x[5]], '3 connected, ' + x[0] + ' ' + JSON.stringify(x[1]) + ': «' + (x[3] || x[4]) + '»');
    is(await row(status(), state({})), ['on', true, false, note('info', null, 'BMW пока ничего не сообщил об этой машине. Данные появятся, когда машину закроют после поездки.'), CAN(0, 1, 1)], '3 connected, no value yet');
    is(await row(status(), vals()), ['on', true, false, null, CAN(0, 1, 1)], '3 connected, with values: nothing to say, «Обновить» and «Отключить BMW»');
    is([(await row(status({ api: { hand: 0 } }), vals()))[4], (await row(status({ api: { rest: NOW + 1 } }), vals()))[4], (await row(status({ api: { rest: NOW } }), vals()))[4]], [CAN(0, 1), CAN(0, 1), CAN(0, 1, 1)],
        '3 ... «Обновить» only while a press would get a request: not with none left today, not before BMW\'s limit ends');
    is(await row(status({ state: 'lost', lost_n: 1 }), vals()), ['lost', true, false, note('warn', 'Доступ к BMW пропал', 'BMW больше не принимает вход сервера: подключение отозвали в кабинете BMW, сменили Client ID или сервер был выключен больше двух недель. ' +
        'Нажмите «Подключить BMW» заново. Ниже последние данные, они больше не обновляются.'), CAN(1, 1)], '3 the access lost: «Доступ к BMW пропал», «Подключить BMW» and «Отключить BMW»');
    ok((await s.bmw()).car.tone === 'dim', '3 ... the last values dimmed');

    // the lines under the block
    const foot = async (st, bridge, more) => { if (bridge !== undefined) s.bridge(bridge); s.play(status(st), state(shut(t, Object.assign(FIGURES(t), more || { ignition: fv(false, t) })))); return (await s.bmw()).foot; };
    const POLL = 'Опрос BMW: раз в 36 минут, последний 24.12 18:40. Запросов за сутки: 31 из 50.', NOWHERE = 'Предупреждать некуда: Telegram не привязан (страница «Telegram»).', BOTH = 'Если машина простоит незакрытой или с чем-то открытым 10 минут, сервер напишет в Telegram.';
    is(await foot({}), ['Поток BMW: подключён, последнее сообщение 24.12 18:22.', POLL, NOWHERE], '3 under the block: the stream connected, the polling, no Telegram to warn (no bridge at all)');
    is([await foot({}, { on: false }), await foot({}, { chat: false }), await foot({}, { at: NOW - HOUR }), await foot({}, {})].map((x) => x[2]), [NOWHERE, NOWHERE, BOTH, BOTH], '3 ... the bridge off or no chat bound: nowhere to warn; on and bound: what it will write');
    is([(await foot({}, {}, {}))[2], (await foot({}, {}, { moving: fv(null, t) }))[2]], [BOTH + BLIND, BOTH], '3 ... BMW never said a word of moving, the ignition or the engine: a message may come at a short stop, and the page says so');
    const STREAMS = [
        [{ state: 'up', proved: true, msg: null }, 'Поток BMW: подключён.'],
        [{ state: 'up', proved: false, msg: null }, 'Поток BMW: подключён, сообщений пока не было. Они приходят, когда машину открывают, закрывают или заводят. Пока работает опрос.'],
        [{ state: 'up', proved: false, msg: NOW }, 'Поток BMW: подключён, но замок и двери по нему не приходят. Отметьте эти данные для потока в кабинете BMW CarData (README, раздел «Данные BMW»). Пока работает опрос.'],
        [{ state: 'up', proved: false, msg: null, odd: NOW }, 'Поток BMW: подключён, сообщения приходят, но сервер не понимает их формат. Это исправит обновление сервера. Пока работает опрос.'],
        [{ state: 'up', proved: false, msg: NOW - HOUR, odd: NOW }, 'Поток BMW: подключён, сообщения приходят, но сервер не понимает их формат. Это исправит обновление сервера. Пока работает опрос.'],
        [{ state: 'up', proved: true, msg: NOW - HOUR, odd: NOW }, 'Поток BMW: подключён, последнее сообщение 24.12 17:42.'],
        [{ state: 'wait', proved: false, next: NOW + 8 * MIN }, 'Поток BMW: ждёт связи, следующая попытка 24.12 18:50. Пока работает опрос.'],
        [{ state: 'wait', proved: true, next: null }, 'Поток BMW: ждёт связи. Пока работает опрос.'],
        [{ state: 'unset', proved: false }, 'Поток BMW: не настроен в кабинете BMW (у этого Client ID нет «CarData Stream»). Работает опрос. Как включить: README, раздел «Данные BMW»; после этого BMW нужно подключить заново.'],
        [{ state: 'refused', proved: false, next: NOW + 58 * MIN }, 'Поток BMW: BMW отказал, вероятно есть другое подключение (у BMW оно одно на учётную запись) или поток не настроен в кабинете. Следующая попытка 24.12 19:40. Пока работает опрос.'],
        [{ state: 'refused', proved: false, next: null }, 'Поток BMW: BMW отказал, вероятно есть другое подключение (у BMW оно одно на учётную запись) или поток не настроен в кабинете. Пока работает опрос.']
    ];
    for (const x of STREAMS) is(await foot({ stream: x[0] }), [x[1], POLL, BOTH], '3 the stream ' + JSON.stringify(x[0]).replace(/\d{13}/g, 'a time'));
    is(await foot({ stream: { state: 'off' } }), [POLL, BOTH], '3 the stream off: no line of it');
    is([(await foot({ api: { every_s: 10800, ok: NOW - 2 * MIN, used: 12 } }))[1], (await foot({ api: { ok: null, used: 3 } }))[1]], ['Опрос BMW: раз в 3 часа, последний 24.12 18:40. Запросов за сутки: 12 из 50.', 'Опроса BMW ещё не было. Запросов за сутки: 3 из 50.'],
        '3 the polling: every 3 hours with a proved stream; never yet');
    is([await foot({ state: 'ready' }), await foot({ state: 'lost' }), await foot({ at: NOW - 16 * MIN }), await foot({ state: 'wait' })], [[], [], [], []], '3 no lines unless connected and pulsing');
    // the words of both warnings' line by the two switches, without a receiver each
    const words = Tx.make({ shortTime: () => '24.12 18:42', domain: '' });
    is([words.warns(true, false, true, true), words.warns(false, true, true, true), words.warns(false, false, true, false), words.warns(false, false, false, false), words.warns(true, false, false, false)],
        ['Если машина простоит незакрытой 10 минут, сервер напишет в Telegram.', 'Если у машины что-то останется открытым на 10 минут, сервер напишет в Telegram.', 'Предупреждения в Telegram выключены в .env.', 'Предупреждения в Telegram выключены в .env.', NOWHERE],
        '3 the warnings\' line by the switches: one of the two, none, nowhere to warn');
    await s.end();
}

/* ======================= 4. the car ======================= */

async function checkCar() {
    NOW = T0;
    const s = await scene();
    const t = NOW - 15 * MIN;
    const car = async (f, st) => { s.play(st === undefined ? status() : st, state(f)); const b = await s.bmw(); return misfit(b) || b.car; };
    const hst = async (f, st) => { const c = await car(f, st); return [c.head, c.sub, c.tone]; };
    const SHUT = 'Двери, окна, багажник и капот закрыты';
    is(await hst(shut(t)), ['Машина закрыта', SHUT, 'ok'], '4 locked, everything shut: «Машина закрыта», green');
    is(await hst(shut(t, { lock: fv('unlocked', t) })), ['Машина не закрыта', SHUT, 'warn'], '4 unlocked: «Машина не закрыта», amber');
    is(await hst(shut(t, { lock: fv('partly', t) })), ['Машина закрыта не полностью', SHUT, 'warn'], '4 partly locked: «Машина закрыта не полностью»');
    is(await hst(shut(t, { boot: fv('open', t), win_fd: fv('open', t) })), ['Машина закрыта', 'Открыто: окно водителя, багажник', 'warn'], '4 locked with a window and the boot open: named in their order, amber');
    is(await hst(shut(t, { hood: fv(null, t), win_fd: fv('open', t), win_fp: undefined })), ['Машина закрыта', 'Открыто: окно водителя. Нет данных: окно пассажира, капот', 'warn'], '4 ... what BMW does not know is said after it');
    is(await hst(Object.assign(shut(t), { hood: fv(null, t), door_rp: undefined })), ['Машина закрыта', 'Открытого нет. Нет данных: задняя дверь за пассажиром, капот', 'dim'], '4 nothing open, two parts not known: said so, and not green');
    is([await hst(shut(t, { lock: fv(null, t) })), await hst(shut(t, { lock: undefined }))], [['Закрыта ли машина, BMW не сообщил', SHUT, 'dim'], ['Закрыта ли машина, BMW не сообщил', SHUT, 'dim']], '4 the lock not known (a word of BMW\'s we do not know, or none): said so, grey');
    is([await hst({ lock: fv('locked', t) }), await hst({ lock: fv('unlocked', t) }), await hst({ fuel_l: fv(27, t) })], [['Машина закрыта', null, 'dim'], ['Машина не закрыта', null, 'warn'], ['Закрыта ли машина, BMW не сообщил', null, 'dim']], '4 nothing known of any part: no second line');
    const all = {};
    PARTS.forEach((p) => { all[p] = fv('open', t); });
    is((await hst(Object.assign({ lock: fv('unlocked', t) }, all)))[1], 'Открыто: дверь водителя, дверь пассажира, задняя дверь за водителем, задняя дверь за пассажиром, окно водителя, окно пассажира, заднее окно за водителем, заднее окно за пассажиром, багажник, капот',
        '4 all ten open: the ten names, the driver\'s and the passenger\'s side');
    is([await hst(shut(t), status({ at: NOW - 16 * MIN })), await hst(shut(t, { lock: fv('unlocked', t) }), status({ state: 'lost' })), await hst(shut(t), status({ state: 'ready' })), await hst(shut(t), null)].map((x) => x[2]), ['dim', 'dim', 'dim', 'dim'],
        '4 the helper silent, the access lost, not connected, no status at all: what it last knew, dimmed');
    // the times
    const numbers = FIGURES(t - 3 * HOUR);
    let c = await car(shut(t, Object.assign({}, numbers, { door_fd: fv('closed', t + MIN), fuel_l: fv(27, t - 2 * HOUR) })));
    is([c.at, c.nums_at], [t + MIN, t - 2 * HOUR], '4 `at`: the newest time of the lock, the doors, the windows and the lids; `nums_at`: of the figures');
    c = await car({ fuel_l: fv(27, t - HOUR), volt: fv(12.43, t - 2 * HOUR), moving: fv(false, t - 3 * HOUR) });
    is([c.at, c.nums_at], [t - HOUR, t - HOUR], '4 ... none of those: the newest of what there is');
    c = await car({ moving: fv(false, t), lock: fv('locked', t - HOUR) });
    is([c.at, c.nums_at], [t - HOUR, null], '4 ... no figure at all: no time of them');
    // the figures
    c = await car(shut(t, FIGURES(t)));
    is([c.fuel_l, c.fuel_pct, c.range_km, c.odo_km, c.volt, c.faults, c.tyres, c.service], [27, 54, 380, 61480, 12.43, 4, { fl: { bar: 2.4, target: 2.5 }, fr: { bar: 2.4, target: 2.5 }, rl: { bar: 2.5, target: 2.6 }, rr: { bar: 2.5, target: 2.6 } },
        { text: 'через 9 000 км или в июне 2027', late: false }], '4 the figures as BMW gave them: the fuel, the range, the odometer, 12 V, the faults, the tyres with the car\'s own target, the next service');
    c = await car(shut(t, { tyre_fl: fv(2.4, t), tyre_rr_t: fv(2.6, t) }));
    is([c.fuel_l, c.fuel_pct, c.range_km, c.odo_km, c.volt, c.faults, c.service, c.tyres], [null, null, null, null, null, null, null, { fl: { bar: 2.4, target: null }, fr: { bar: null, target: null }, rl: { bar: null, target: null }, rr: { bar: null, target: 2.6 } }],
        '4 ... what BMW did not give is null; the four wheels are always there');
    // the next service
    const srv = async (km, ym) => (await car(shut(t, Object.assign({}, km === null ? {} : { service_km: fv(km, t) }, ym === null ? {} : { service_ym: fv(ym, t) })))).service;
    is([await srv(9000, 202706), await srv(9000, null), await srv(null, 202706), await srv(-300, null), await srv(null, 202606), await srv(-300, 202606), await srv(-300, 202706), await srv(9000, 202606), await srv(null, null)], [
        { text: 'через 9 000 км или в июне 2027', late: false }, { text: 'через 9 000 км', late: false }, { text: 'в июне 2027', late: false }, { text: 'пробег вышел: лишних 300 км', late: true }, { text: 'срок прошёл в июне 2026', late: true },
        { text: 'пробег вышел: лишних 300 км, и срок прошёл в июне 2026', late: true }, { text: 'пробег вышел: лишних 300 км', late: true }, { text: 'срок прошёл в июне 2026', late: true }, null
    ], '4 the next service in its seven forms: both ahead, each alone, each overdue, both overdue, the overdue one alone');
    is([await srv(null, 202612), await srv(null, 202611), await srv(0, null), await srv(-1, null), await srv(-12345, 202701), await srv(100000, 202001)], [{ text: 'в декабре 2026', late: false }, { text: 'срок прошёл в ноябре 2026', late: true }, { text: 'через 0 км', late: false },
        { text: 'пробег вышел: лишних 1 км', late: true }, { text: 'пробег вышел: лишних 12 345 км', late: true }, { text: 'срок прошёл в январе 2020', late: true }], '4 ... this month is not overdue, the last one is; thousands split');
    const months = [];
    for (let m = 1; m <= 12; m++) months.push((await srv(null, 202700 + m)).text);
    is(months, ['январе', 'феврале', 'марте', 'апреле', 'мае', 'июне', 'июле', 'августе', 'сентябре', 'октябре', 'ноябре', 'декабре'].map((x) => 'в ' + x + ' 2027'), '4 ... the twelve months');
    NOW = Date.UTC(2026, 11, 31, 23, 30);
    is(await srv(null, 202612), { text: 'срок прошёл в декабре 2026', late: true }, '4 ... «this month» is the server\'s zone\'s: half past midnight on 1 January in Belgrade, December is over');
    NOW = T0;
    // old (b): the car silent for days
    const quiet = async (ms) => (await car(shut(NOW - ms, FIGURES(NOW - ms)))).old;
    const SILENT = (n) => ({ tone: 'info', title: null, text: 'Машина не выходила на связь с BMW ' + n + '. Если она всё это время стоит, так и должно быть: BMW получает данные, когда машину закрывают после поездки.' });
    is([await quiet(2 * DAY - 1), await quiet(2 * DAY), await quiet(3 * DAY + HOUR), await quiet(5 * DAY - 1), await quiet(5 * DAY), await quiet(21 * DAY), await quiet(111 * DAY)], [null, SILENT('2 дня'), SILENT('3 дня'), SILENT('4 дня'), SILENT('5 дней'), SILENT('21 день'), SILENT('111 дней')],
        '4 the car has not reported for two days or more: said in whole days, as it should be while it stands');
    ok((await car(shut(NOW - 3 * DAY))).tone === 'ok', '4 ... and what it last said still stands: locked, green');
    // BMW has not answered a poll for hours, or refuses them: what it said last may be long past
    const far = async (why, polled, stream, ago) => {
        s.play(status({ why, stream }), state(shut(NOW - ago, FIGURES(NOW - ago)), polled));
        const b = await s.bmw();
        return misfit(b) || [b.car.tone, b.car.old && b.car.old.text.slice(0, 30)];
    };
    const HOLD = { state: 'wait', proved: true, msg: null }, GOOD = SILENT('5 дней').text.slice(0, 30);
    is([await far('denied', NOW - 5 * DAY, HOLD, 5 * DAY), await far('net', NOW - 3.5 * HOUR - 1, HOLD, 5 * DAY), await far('quota', null, HOLD, 5 * DAY), await far('net', NOW - 3.5 * HOUR, HOLD, 5 * DAY), await far('net', NOW - 5 * DAY, {}, 5 * DAY), await far('net', NOW - 5 * DAY, { proved: false }, 5 * DAY)],
        [['dim', null], ['dim', null], ['dim', null], ['ok', GOOD], ['ok', GOOD], ['dim', null]], '4 no poll answered for over 3.5 hours and no proved stream: dimmed, and nothing of «так и должно быть»; the stream alone is enough');
    // old (a): BMW's picture is older than a trip the server has; and another car
    await drive(s, '20261224-1500-cdw001', t - 2 * HOUR, { car: CAR });
    await drive(s, '20261224-1700-cdw002', t + 5 * MIN, { car: CAR2 });
    await s.sweep();
    is((await s.get('/ui/api/car')).json.car, CAR2, '4 two cars with reports: the page is of the one that drove last');
    c = await car(shut(t, FIGURES(t)));
    is([c.old, c.tone], [null, 'ok'], '4 a trip that ended 5 minutes after BMW\'s data: nothing said');
    await drive(s, '20261224-1705-cdw003', t + 5 * MIN + 1000, { car: CAR2 });
    c = await car(shut(t, { lock: fv('unlocked', t), fuel_l: fv(27, t - HOUR) }));
    is([c.old, c.tone, c.head], [{ tone: 'warn', title: 'Данные BMW старше последней поездки', text: 'BMW получил их 24.12 18:27, а поездка закончилась 24.12 18:32. Как машина стоит сейчас, по ним не понять.' }, 'dim', 'Машина не закрыта'],
        '4 a trip that ended later than that: «Данные BMW старше последней поездки» with both times, and the car dimmed');
    c = await car(shut(t, { lock: fv('unlocked', t), fuel_l: fv(27, t + 6 * MIN) }));
    is([c.old, c.tone], [null, 'warn'], '4 ... any value of BMW\'s after that trip: the picture is current again');
    await drive(s, '20261224-1730-cdw004', t + 12 * MIN, { car: CAR });
    c = await car(shut(t, { lock: fv('unlocked', t), fuel_l: fv(27, t + 6 * MIN) }));
    is([(await s.get('/ui/api/car')).json.car, c.old, c.tone], [CAR2, null, 'warn'], '4 ... a later trip of the other car (its report not made yet) is none of this car\'s');
    s.play(status(), state(shut(t, FIGURES(t))));
    const older = await s.get('/ui/api/car?car=' + CAR), newer = await s.get('/ui/api/car?car=' + CAR2), page = await s.get('/car?old=1&car=' + CAR), page2 = await s.get('/car?old=1&car=' + CAR2);
    ok(older.json.car === CAR && older.json.bmw === null && 'bmw' in older.json && newer.json.bmw && newer.json.bmw.state === 'on' && page.text.indexOf('По данным BMW') < 0 && page2.text.indexOf('<h2>По данным BMW</h2>') > 0,
        '4 the page of the other, older car: `bmw` null and no block; BMW\'s car is the one that drove last', [older.json.car, older.json.bmw]);
    // ... unless it is known which one BMW tells of: then that one, whoever drove last
    const mark = 'cd'.repeat(8);
    fs.writeFileSync(path.join(s.out, 'basic.json'), JSON.stringify({ v: 1, at: t, next: NOW + 100 * DAY, car: mark, card: { make: 'BMW', model: 'made-up', series: 'X', engine: null, year: 2020, kw: null, power: null, gear: null, turbo: null, awd: null } }));
    fs.writeFileSync(s.file('reports', 'bmw_car.json'), JSON.stringify({ v: 1, mark, car: CAR }));
    const its = await s.get('/ui/api/car?car=' + CAR), other = await s.get('/ui/api/car?car=' + CAR2), last = await s.get('/ui/api/car');
    is([!!its.json.bmw, other.json.bmw, last.json.car, last.json.bmw], [true, null, CAR2, null], '4 ... BMW\'s car known by the odometer: its data is on that car\'s page, not on that of the one that drove last');
    await s.end();
}

/* ======================= 5. the buttons ======================= */

async function checkButtons() {
    NOW = T0;
    const s = await scene();
    const t = NOW - 15 * MIN, vals = () => state(shut(t, FIGURES(t)));
    const ctl = () => readJ(s.ctlFile), raw = () => (exists(s.ctlFile) ? fs.readFileSync(s.ctlFile, 'utf8') : null);
    const press = async (name, headers) => { const r = await s.post('/bmw/' + name, headers); return r.status === 303 ? r.headers.location : r.status; };
    s.play(status({ state: 'ready' }), null);
    let n0 = LOGS.length;
    is([await press('connect'), ctl(), raw()], ['/car?m=bmw_connect', { v: 1, at: NOW, connect_n: 1, disconnect_n: 0, refresh_n: 0 }, '{"v":1,"at":' + NOW + ',"connect_n":1,"disconnect_n":0,"refresh_n":0}'], '5 «Подключить BMW»: 303 to /car?m=bmw_connect, control.json exactly');
    is(logs(n0, 'bmw_action').map((l) => [l.lvl, l.kind, l.n, l.result]), [['info', 'connect', 1, 'ok']], '5 ... one bmw_action line: the kind and the counter');
    ok((fs.statSync(s.ctlFile).mode & 0o077) === 0 && !fs.readdirSync(path.dirname(s.ctlFile)).some((f) => f !== 'control.json') && !fs.readdirSync(s.file('reports', 'tmp')).length, '5 ... the file is the server\'s alone, its tmp was in reports/tmp and is gone');
    // one press at a time
    const one = raw();
    NOW += 5000;
    is([await press('connect'), await press('disconnect'), await press('refresh'), raw() === one], ['/car?m=bmw_busy', '/car?m=bmw_busy', '/car?m=bmw_busy', true], '5 a second press while the first is not applied: bmw_busy, nothing written');
    // the helper applies it and shows a code
    s.play(status({ state: 'wait', applied: { connect_n: 1 }, code: { user: CODE, link: LINK, exp: NOW + 4 * MIN } }));
    is([await press('connect'), await press('refresh'), raw() === one], ['/car?m=bmw_no', '/car?m=bmw_no', true], '5 while he is asked to confirm: no second code, no refresh (bmw_no)');
    is([await press('disconnect'), ctl()], ['/car?m=bmw_cancel', { v: 1, at: NOW, connect_n: 1, disconnect_n: 1, refresh_n: 0 }], '5 «Отменить» while waiting: bmw_cancel, the disconnect counter grows');
    s.play(status({ state: 'on', applied: { connect_n: 1, disconnect_n: 1 } }), vals());
    is([await press('refresh'), ctl()], ['/car?m=bmw_refresh', { v: 1, at: NOW, connect_n: 1, disconnect_n: 1, refresh_n: 1 }], '5 «Обновить»: bmw_refresh');
    s.play(status({ state: 'on', applied: { connect_n: 1, disconnect_n: 1, refresh_n: 1 } }));
    is([await press('connect'), await press('disconnect'), ctl()], ['/car?m=bmw_no', '/car?m=bmw_disconnect', { v: 1, at: NOW, connect_n: 1, disconnect_n: 2, refresh_n: 1 }], '5 connected: no «Подключить BMW» (bmw_no); «Отключить BMW»: bmw_disconnect');
    s.play(status({ state: 'lost', lost_n: 1, applied: { connect_n: 1, disconnect_n: 2, refresh_n: 1 } }));
    is([await press('refresh'), await press('connect'), ctl().connect_n], ['/car?m=bmw_no', '/car?m=bmw_connect', 2], '5 the access lost: «Подключить BMW» works, «Обновить» does not');
    s.play(status({ state: 'lost', lost_n: 1, applied: { connect_n: 2, disconnect_n: 2, refresh_n: 1 } }));
    is([await press('disconnect'), ctl().disconnect_n], ['/car?m=bmw_disconnect', 3], '5 ... and «Отключить BMW» forgets it');
    // the counters only grow
    fs.unlinkSync(s.ctlFile);
    s.play(status({ state: 'ready', applied: { connect_n: 5, disconnect_n: 6, refresh_n: 7 } }));
    is([await press('connect'), ctl()], ['/car?m=bmw_connect', { v: 1, at: NOW, connect_n: 6, disconnect_n: 0, refresh_n: 0 }], '5 control.json lost, the helper has applied 5: the next press is 6 (a 1 it would never take)');
    s.ctl({ at: NOW - DAY, connect_n: 2, disconnect_n: 1, refresh_n: 0 });
    s.play(status({ state: 'on', applied: { connect_n: 6, disconnect_n: 6, refresh_n: 7 } }), vals());
    is([await press('refresh'), ctl()], ['/car?m=bmw_refresh', { v: 1, at: NOW, connect_n: 2, disconnect_n: 1, refresh_n: 8 }], '5 an old control.json put back: the pressed counter is above the helper\'s 7, the others stay the file\'s');
    for (const junk of ['{"v":1,"connect_n":', JSON.stringify([1, 2]), JSON.stringify({ v: 1, connect_n: '9', disconnect_n: -1, refresh_n: 1.5 })]) {
        fs.writeFileSync(s.ctlFile, junk);
        s.play(status({ state: 'on', applied: { connect_n: 6, disconnect_n: 6, refresh_n: 8 } }));
        is([await press('disconnect'), ctl()], ['/car?m=bmw_disconnect', { v: 1, at: NOW, connect_n: 0, disconnect_n: 7, refresh_n: 0 }], '5 a control.json of ours that is broken counts as none: ' + junk.slice(0, 24));
    }
    // what refuses a press
    const kept = raw();
    s.play(status({ state: 'on', at: NOW - 15 * MIN - 1, applied: { connect_n: 9, disconnect_n: 9, refresh_n: 9 } }));
    const down = [await press('refresh'), await press('disconnect')];
    s.play(null);
    is(down.concat([await press('connect'), raw() === kept]), ['/car?m=bmw_down', '/car?m=bmw_down', '/car?m=bmw_down', true], '5 the helper silent for 15 minutes, or never there: bmw_down, nothing written');
    const AP = { connect_n: 9, disconnect_n: 9, refresh_n: 9 }, fit = [];
    for (const x of [['off', 'no_id', 'connect'], ['off', 'bad_id', 'connect'], ['off', 'keys_dir', 'connect'], ['off', 'no_id', 'refresh'], ['off', 'no_id', 'disconnect'], ['ready', null, 'refresh'], ['ready', null, 'disconnect'], ['wait', null, 'connect'], ['on', null, 'connect']]) {
        s.play(status({ state: x[0], why: x[1], applied: AP }));
        fit.push(await press(x[2]));
    }
    const before = raw();
    s.play(status({ state: 'off', why: 'no_id', kept: true, applied: AP }));
    const forgets = [await press('refresh'), raw() === before, await press('disconnect'), ctl().disconnect_n];
    fs.writeFileSync(s.ctlFile, before);
    is(forgets, ['/car?m=bmw_no', true, '/car?m=bmw_forget', 10], '5 off with a login on the disk: «Отключить BMW» is taken, nothing else');
    is(fit.concat([raw() === kept]), ['/car?m=bmw_noid', '/car?m=bmw_noid', '/car?m=bmw_noid', '/car?m=bmw_no', '/car?m=bmw_no', '/car?m=bmw_no', '/car?m=bmw_no', '/car?m=bmw_no', '/car?m=bmw_no', true],
        '5 a state the button does not fit: «Подключить BMW» while off says to set the Client ID (bmw_noid), the rest bmw_no; nothing written');
    const lim = [];
    for (const a of [{ rest: NOW + 1, hand: 0, try: NOW }, { rest: NOW + HOUR }, { rest: NOW, hand: 0, try: NOW }, { hand: 0 }, { try: NOW - 2 * MIN + 1 }, { try: NOW }]) { s.play(status({ applied: AP, api: a })); lim.push(await press('refresh')); }
    is(lim.concat([raw() === kept]), ['/car?m=bmw_limit', '/car?m=bmw_limit', '/car?m=bmw_often', '/car?m=bmw_often', '/car?m=bmw_fresh', '/car?m=bmw_fresh', true],
        '5 «Обновить»: BMW\'s limit first (bmw_limit), then none left today (bmw_often), then asked under two minutes ago (bmw_fresh); nothing written');
    s.play(status({ applied: AP, api: { try: NOW - 2 * MIN, rest: NOW, hand: 1 } }));
    is([await press('refresh'), ctl().refresh_n], ['/car?m=bmw_refresh', 10], '5 ... at two minutes, at the limit\'s end and with one left it goes');
    s.play(status({ applied: Object.assign({}, AP, { refresh_n: 10 }), api: { try: null } }));
    is([await press('refresh'), ctl().refresh_n], ['/car?m=bmw_refresh', 11], '5 ... and when BMW was never asked');
    // who may press
    const last = raw(), AP2 = Object.assign({}, AP, { refresh_n: 11 });
    s.play(status({ applied: AP2 }));
    let r = await s.post('/bmw/refresh', { origin: 'https://evil.example', 'sec-fetch-site': 'cross-site' });
    ok(r.status === 403 && /<a href="\/car">Назад<\/a>/.test(r.text) && raw() === last, '5 a POST from another site: 403 with «Назад» to /car, nothing written', r.status);
    r = await RC.request(s.srv, { method: 'POST', path: '/bmw/refresh', body: '', headers: { 'content-type': 'application/x-www-form-urlencoded', origin: 'http://127.0.0.1:' + s.srv.port } });
    ok(r.status === 401 && raw() === last, '5 without a session: 401, nothing written', r.status);
    r = await RC.request(s.srv, { method: 'POST', path: '/bmw/refresh', body: '', headers: { authorization: RC.SESSION, 'x-csrf-token': null, 'content-type': 'application/x-www-form-urlencoded', origin: 'http://127.0.0.1:' + s.srv.port, 'sec-fetch-site': 'same-origin' } });
    ok(r.status === 403 && raw() === last, '5 with the session but without its CSRF token: 403, nothing written', r.status);
    is([(await s.post('/bmw/x')).status, (await s.post('/bmw/')).status, (await s.post('/bmw/connect/x')).status, (await s.get('/bmw/connect')).status, (await s.get('/bmw/refresh')).status, raw() === last], [405, 405, 405, 404, 404, true],
        '5 another name under /bmw/: 405; a GET there: 404');
    // folders
    if (!ROOT_USER) {
        fs.chmodSync(path.dirname(s.ctlFile), 0o500);
        n0 = LOGS.length;
        is([await press('refresh'), raw() === last, logs(n0, 'bmw_action').map((l) => [l.lvl, l.kind, l.result, l.reason])], ['/car?m=bmw_nodir', true, [['warn', 'refresh', 'error', 'EACCES']]], '5 cardata/in cannot be written: bmw_nodir, said in the log, the file as it was');
        fs.chmodSync(path.dirname(s.ctlFile), 0o700);
        fs.chmodSync(s.file('reports', 'tmp'), 0o500);
        is([await press('refresh'), raw() === last], ['/car?m=norep', true], '5 the receiver\'s own tmp cannot be written: norep, nothing tried');
        fs.chmodSync(s.file('reports', 'tmp'), 0o700);
        await s.sweep();
    } else console.log('skip 5 folders that cannot be written: running as root');
    fs.rmSync(path.dirname(s.ctlFile), { recursive: true });
    is([await press('refresh'), ctl()], ['/car?m=bmw_refresh', { v: 1, at: NOW, connect_n: 0, disconnect_n: 0, refresh_n: 12 }], '5 no cardata/in at all: the receiver makes it');
    fs.rmSync(path.dirname(s.ctlFile), { recursive: true });
    fs.mkdirSync(s.file('cardata', 'elsewhere'));
    fs.symlinkSync(s.file('cardata', 'elsewhere'), path.dirname(s.ctlFile));
    n0 = LOGS.length;
    is([await press('refresh'), fs.readdirSync(s.file('cardata', 'elsewhere')), logs(n0, 'bmw_action').map((l) => l.reason)], ['/car?m=bmw_nodir', [], ['unsafe_dir']], '5 cardata/in a link: nothing is written through it (bmw_nodir)');
    fs.unlinkSync(path.dirname(s.ctlFile));
    // the words after a button
    const MSG = {
        bmw_connect: 'Запросил код у BMW: он появится здесь через несколько секунд.', bmw_cancel: 'Подключение отменено.', bmw_disconnect: 'Отключаю BMW: сервер забудет вход через несколько секунд.',
        bmw_refresh: 'Спрашиваю BMW. Новые данные появятся через несколько секунд.', bmw_fresh: 'Данные уже свежие: BMW спрашивали меньше двух минут назад.',
        bmw_often: 'Кнопка «Обновить» на сегодня израсходована: BMW даёт 50 запросов в сутки. Сервер продолжит опрашивать сам.', bmw_limit: 'Запросы к BMW на сегодня кончились. Сервер спросит сам, когда BMW снова ответит.',
        bmw_busy: 'Прошлая кнопка ещё выполняется. Подождите несколько секунд.', bmw_no: 'Сейчас так нельзя: обновите страницу.', bmw_noid: 'Сначала впишите RECV_BMW_CLIENT_ID в файл .env на сервере (README, раздел «Данные BMW»).',
        bmw_down: 'Модуль BMW не отвечает, сейчас это не сделать. На сервере: docker compose ps cardata', bmw_nodir: 'Нет доступа к папке data/cardata на сервере. На сервере: mkdir -p data/cardata/in && sudo chown -R 1000:1000 data'
    };
    const said = {}, old = [];
    for (const m of Object.keys(MSG)) { said[m] = (await s.get('/ui/api/car?m=' + m)).json.message; old.push((await s.get('/car?old=1&m=' + m)).text.indexOf('<p class="box">' + MSG[m].replace(/&/g, '&amp;') + '</p>') > 0); }
    ok(JSON.stringify(said) === JSON.stringify(MSG) && old.every(Boolean), '5 ?m=<code>: the twelve codes give their words, on both pages', [said, old]);
    const echo = [];
    for (const m of ['constructor', '__proto__', 'toString', 'bmw_', 'bmw_other', '%3Cscript%3E', 'BMW_REFRESH']) echo.push((await s.get('/ui/api/car?m=' + m)).json.message);
    is(echo, new Array(7).fill(null), '5 ... a code that is none: null, never echoed');
    is([(await s.get('/ui/api/car?m=wheels')).json.message, (await s.get('/ui/api/car?m=norep')).json.message], [P.CAR_MSG.wheels, P.CAR_MSG.norep], '5 ... the page\'s older codes are still there');
    await s.end();
}

/* ======================= 6. the warnings ======================= */

async function checkWarn() {
    const LOCK = (when, more) => '⚠ ' + (more || 'Машина не закрыта') + '\nТак BMW сообщил ' + when + ', новее данных о замке нет. Закрыть можно в приложении My BMW.\nhttps://' + DOMAIN + '/car';
    const OPEN = (what, when) => '⚠ Открыто: ' + what + '\nТак BMW сообщил ' + when + ', новее данных об этом нет.\nhttps://' + DOMAIN + '/car';
    /* --- the pure decision, to the millisecond --- */
    {
        const now = T0, T = now - 15 * MIN, L0 = St.cleanSaid(null);
        const base = () => ({ f: shut(T, { lock: fv('unlocked', T), odo_km: fv(61480, T - MIN) }), polled: T + 10 * MIN, now, said: St.cleanSaid(null), on: true, tripEnd: null, live: false });
        const why = (edit, kind) => { const o = base(); if (edit) edit(o); const v = St.verdict(kind || 'lock', o); return v === null ? 'nothing' : v.why; };
        is([St.verdict('lock', base()), St.verdict('open', base())], [{ key: 'o61480', at: T, from: T, lock: 'unlocked', parts: [], why: null }, null], '6 the decision alone: unlocked, a poll at its tenth minute: it may go, under the odometer\'s key; nothing open: no second one');
        is([why((o) => { o.f.lock = fv('locked', T); }), why((o) => { o.f.lock = fv(null, T); }), why((o) => { delete o.f.lock; }), why((o) => { o.f.lock = fv('partly', T); })], ['nothing', 'nothing', 'nothing', null], '6 ... locked, not known or not there: nothing to say; partly locked: the same warning');
        is([why((o) => { o.on = false; }), why((o) => { o.said.lock = { key: 'o61480', at: now - 3 * DAY }; }), why((o) => { o.said.lock = { key: 'o61479', at: now - 3 * DAY }; }), why((o) => { o.said.open = { key: 'o61480', at: now - DAY }; })],
            ['off', 'said', null, null], '6 ... `off`: its switch; `said`: this parking was told, however long ago; another parking, or the other kind, is not that');
        is([why((o) => { o.now = T + 12 * HOUR + 1; o.polled = o.now - MIN; }), why((o) => { o.now = T + 12 * HOUR; o.polled = o.now - MIN; })], ['old', null], '6 ... `old`: BMW\'s time of the state more than 12 hours back');
        const use = (name, v, t) => why((o) => { o.f[name] = fv(v, t); });
        is([use('moving', true, T), use('ignition', true, T + MIN), use('engine', true, T - MIN), use('engine', true, T - MIN - 1), use('moving', false, T), use('moving', null, T), use('ignition', true, now - 3 * HOUR)],
            ['use', 'use', 'use', null, null, null, null], '6 ... `use`: moving, the ignition or the engine on, said no earlier than a minute before the state; false, not known or earlier is not that');
        is([why((o) => { o.f.lock.t = now - 4 * HOUR; o.f.odo_km.t = now - 4 * HOUR; o.f.moving = fv(true, now - 3 * HOUR + 1); o.polled = now - MIN; }), why((o) => { o.f.lock.t = now - 4 * HOUR; o.f.odo_km.t = now - 4 * HOUR; o.f.moving = fv(true, now - 3 * HOUR); o.polled = now - MIN; })],
            ['use', null], '6 ... and for 3 hours only: an «on» that BMW never took back holds nothing for ever');
        is([why((o) => { o.live = true; }), why((o) => { o.tripEnd = T + 5 * MIN + 1; }), why((o) => { o.tripEnd = T + 5 * MIN; }), why((o) => { o.tripEnd = T + HOUR; o.f.volt = fv(12.4, T + HOUR - 5 * MIN); })], ['trip', 'stale', null, null],
            '6 ... `trip`: a trip is coming in; `stale`: a trip ended more than 5 minutes after BMW\'s newest value of any kind');
        is([why((o) => { o.polled = null; }), why((o) => { o.polled = T + 10 * MIN - 1; }), why((o) => { o.polled = T + 3 * MIN; o.now = T + 40 * MIN; }), why((o) => { o.polled = T + 10 * MIN; o.now = T + 40 * MIN; })], ['stand', 'stand', 'stand', null],
            '6 ... `stand`: no poll yet, one at 9:59, one at minute 3 with our clock at 40; a poll at minute 10 decides');
        is([why((o) => { o.f.odo_km.t = T + 5 * MIN; o.polled = T + 14 * MIN; }), why((o) => { o.f.odo_km.t = T + 5 * MIN; o.polled = T + 15 * MIN; })], ['stand', null], '6 ... he drove on like that: the ten minutes count from the odometer\'s time');
        const off = (name, v, t, polled) => why((o) => { o.f[name] = fv(v, t); o.polled = polled; o.now = Math.max(now, polled); });
        is(['moving', 'ignition', 'engine'].map((n) => [off(n, false, now - MIN, now - 2 * MIN), off(n, false, now - MIN, now + 9 * MIN - 1), off(n, false, now - MIN, now + 9 * MIN), off(n, null, now - MIN, now - 2 * MIN)]), new Array(3).fill(['stand', 'stand', null, 'stand']),
            '6 ... and from the last word on moving, the ignition or the engine: switched off a minute ago is not ten minutes of standing');
        const blind = (edit) => why((o) => { o.f.lock.t = T; o.f.odo_km.t = T - 5 * MIN - 1; if (edit) edit(o); });
        is([blind(), blind((o) => { o.f.odo_km.t = T - 5 * MIN; }), blind((o) => { o.f.ignition = fv(false, T - HOUR); }), blind((o) => { o.f.moving = fv(null, T - HOUR); }), blind((o) => { delete o.f.odo_km; })], ['blind', null, null, null, null],
            '6 ... `blind`: unlocked more than 5 minutes after the odometer\'s time, and BMW has never told whether the car is in use: he may be driving off');
        is([why((o) => { o.said.shut.lock = 'o61480'; }), why((o) => { o.said.shut.lock = 'o61479'; }), why((o) => { o.said.shut.open = 'o61480'; }), why((o) => { o.said.shut.lock = 'o61480'; o.f.engine = fv(false, T - MIN); })], ['blind', null, null, null],
            '6 ... or it was seen locked at this very odometer: however BMW dates the reading');
        is([St.shutAt('lock', shut(T, { odo_km: fv(7, T) })), St.shutAt('lock', shut(T)), St.shutAt('lock', shut(T, { odo_km: fv(7, T), lock: fv('partly', T) })), St.shutAt('open', shut(T, { odo_km: fv(7, T), boot: undefined })), St.shutAt('open', shut(T, { odo_km: fv(7, T), boot: fv('open', T) })), St.shutAt('open', { odo_km: fv(7, T) })],
            ['o7', null, null, 'o7', null, null], '6 ... seen shut: locked, or parts known and none of them open, at an odometer that is known');
        is([why((o) => { o.now = o.polled + 45 * MIN + 1; }), why((o) => { o.now = o.polled + 45 * MIN; })], ['look', null], '6 ... `look`: that poll more than 45 minutes back');
        is([why((o) => { o.said.lock = { key: 'o61400', at: now - 30 * MIN + 1 }; }), why((o) => { o.said.lock = { key: 'o61400', at: now - 30 * MIN }; })], ['gap', null], '6 ... `gap`: the last message of this kind under 30 minutes ago');
        is([why((o) => { o.said.sent.lock = [now - DAY + 1, now - 3 * HOUR, now - 2 * HOUR, now - HOUR]; }), why((o) => { o.said.sent.lock = [now - DAY, now - 3 * HOUR, now - 2 * HOUR, now - HOUR]; }), why((o) => { o.said.sent.open = [now - 4, now - 3, now - 2, now - 1]; })],
            ['cap', null, null], '6 ... `cap`: four of this kind within 24 hours');
        // all eleven hold at once; taken away one by one from the top, the next one is said
        const o = base(), seen = [], say = () => { const v = St.verdict('lock', o); seen.push(v.why); };
        Object.assign(o, { on: false, live: true, tripEnd: now, polled: null });
        Object.assign(o.f, { lock: fv('unlocked', now - 13 * HOUR), odo_km: fv(61480, now - 13 * HOUR), moving: fv(true, now - MIN) });
        o.said.lock = { key: 'o61480', at: now - MIN };
        o.said.sent.lock = [now - 4, now - 3, now - 2, now - 1];
        o.said.shut.lock = 'o61480';
        say();
        [() => { o.on = true; }, () => { o.said.lock.key = 'o1'; }, () => { o.f.lock.t = now - 2 * HOUR; o.f.odo_km.t = now - 2 * HOUR; }, () => { delete o.f.moving; }, () => { o.said.shut.lock = null; }, () => { o.live = false; }, () => { o.tripEnd = null; },
            () => { o.polled = now - 2 * HOUR + 11 * MIN; }, () => { o.polled = now - MIN; }, () => { o.said.lock.at = now - HOUR; }, () => { o.said.sent.lock = []; }].forEach((take) => { take(); say(); });
        is(seen, ['off', 'said', 'old', 'use', 'blind', 'trip', 'stale', 'stand', 'look', 'gap', 'cap', null], '6 ... with several at once the first in this order is said: off, said, old, use, blind, trip, stale, stand, look, gap, cap');
        const open = (f, more) => { const o = base(); o.f = shut(T, Object.assign({ odo_km: fv(61480, T - MIN) }, f)); Object.assign(o, more); return St.verdict('open', o); };
        is([open({ boot: fv('open', T - HOUR), win_fd: fv('open', T) }), open({ hood: fv(null, T + MIN), door_rp: undefined, boot: fv('open', T) }).parts, open({})],
            [{ key: 'o61480', at: T, from: T, lock: 'locked', parts: ['win_fd', 'boot'], why: null }, ['boot'], null], '6 «Открыто»: the parts in their order, the time of the one opened last; what is not known is not named; nothing open: nothing');
        is([open({ boot: fv('open', T), odo_km: undefined }).key, open({ boot: fv('open', Date.UTC(2026, 11, 24, 23, 59, 59)), odo_km: undefined }, { now: Date.UTC(2026, 11, 25, 1, 0), polled: Date.UTC(2026, 11, 25, 0, 30) }).key,
            open({ boot: fv('open', Date.UTC(2026, 11, 25, 0, 0, 0)), odo_km: undefined }, { now: Date.UTC(2026, 11, 25, 1, 0), polled: Date.UTC(2026, 11, 25, 0, 30) }).key, open({ boot: fv('open', T), odo_km: fv(0, T) }).key],
        ['d20261224', 'd20261224', 'd20261225', 'o0'], '6 the key without an odometer: the UTC day of the state');
        ok(JSON.stringify(L0) === JSON.stringify({ lock: null, open: null, shut: { lock: null, open: null }, lost_n: 0, lost_at: null, sent: { lock: [], open: [] } }), '6 ... an empty ledger', L0);
    }

    /* --- A: the ten minutes, once per parking, the gap and the cap, through the receiver --- */
    NOW = T0;
    let s = await scene();
    await drive(s, '20261224-1500-cdw001', T0 - 3 * HOUR);
    s.bridge();
    await s.sweep();
    const at = (min) => { NOW = T0 + min * MIN; s.bridge(); };
    /** The helper's files as given (the status: connected, unless said; null: none), one sweep. -> our messages in the queue */
    const go = async (fl, st) => { s.play(st === undefined ? status() : st, fl); await s.sweep(); return s.queue(); };
    at(3);
    is([await go(left(T0, 61480, T0 + 3 * MIN)), s.last('lock'), s.said()], [[], 'skip stand', null], '6 left unlocked, seen by a poll at its third minute: nothing, the log says `stand`, no ledger');
    at(40);
    is([await go(left(T0, 61480, T0 + 3 * MIN)), s.last('lock')], [[], 'skip stand'], '6 ... the receiver\'s clock at minute 40 and still only that poll: nothing (he may have locked it at minute 5)');
    is([await go(left(T0, 61480, T0 + 10 * MIN - 1)), s.last('lock')], [[], 'skip stand'], '6 ... a poll a millisecond before its tenth minute: nothing');
    let n0 = LOGS.length;
    is([await go(left(T0, 61480, T0 + 10 * MIN)), s.msg('bmw-lock-o61480'), s.said(), s.last('lock')], [['bmw-lock-o61480.json'], { id: 'bmw-lock-o61480', kind: 'bmw', text: LOCK('24.12 в 18:42'), silent: false, created: NOW },
        { v: 1, lock: { key: 'o61480', at: NOW }, open: null, lost_n: 0, lost_at: null, sent: { lock: [NOW], open: [] } }, 'queued'], '6 a poll at its tenth minute: one message, its exact words, never silent; the ledger knows the parking');
    is(logs(n0, 'bmw_warn').map((l) => Object.keys(l).filter((k) => ['t', 'lvl', 'ev'].indexOf(k) < 0).join() + ' ' + l.lvl + ' ' + l.kind + ' ' + l.result), ['kind,result info lock queued'], '6 ... one bmw_warn line: the kind and the result, nothing of the car');
    is([await go(left(T0, 61480, T0 + 39 * MIN)), s.last('lock'), s.said().sent.lock.length], [['bmw-lock-o61480.json'], 'skip said', 1], '6 the next look: nothing more (`said`)');
    fs.unlinkSync(s.file('tg', 'queue', 'bmw-lock-o61480.json'));
    at(85);
    is([await go(left(T0, 61480, T0 + 84 * MIN)), s.last('lock')], [[], 'skip said'], '6 the bridge has sent it and forgotten it, 45 minutes on, a new poll: still once per parking');
    n0 = LOGS.length;
    await s.sweep();
    await s.sweep();
    is(logs(n0, 'bmw_warn'), [], '6 ... and the log says a thing once, not at every sweep');
    at(112);
    is([await go(left(T0 + 101 * MIN, 61492, T0 + 111 * MIN)), s.msg('bmw-lock-o61492').text, s.said().lock, s.said().sent.lock], [['bmw-lock-o61492.json'], LOCK('24.12 в 20:23'), { key: 'o61492', at: NOW }, [T0 + 40 * MIN, NOW]],
        '6 after a drive (another odometer reading) left unlocked again: a new message');
    at(128);
    is([await go(left(T0 + 116 * MIN, 61493, T0 + 127 * MIN)), s.last('lock')], [['bmw-lock-o61492.json'], 'skip gap'], '6 a third parking 16 minutes after that message: held (`gap`)');
    NOW = T0 + 142 * MIN - 1;
    s.bridge();
    is([(await go(left(T0 + 116 * MIN, 61493, T0 + 140 * MIN))).length, s.last('lock')], [1, 'skip gap'], '6 ... still held a millisecond under 30 minutes');
    at(142);
    is([await go(left(T0 + 116 * MIN, 61493, T0 + 141 * MIN)), s.last('lock')], [['bmw-lock-o61492.json', 'bmw-lock-o61493.json'], 'queued'], '6 ... and told at 30');
    at(258);
    is([await go(left(T0 + 201 * MIN, 61494, T0 + 212 * MIN - 1)), s.last('lock')], [['bmw-lock-o61492.json', 'bmw-lock-o61493.json'], 'skip look'], '6 a poll that saw it at its tenth minute, but more than 45 minutes ago: the next poll decides (`look`)');
    is([(await go(left(T0 + 201 * MIN, 61494, T0 + 257 * MIN))).length, s.said().sent.lock.length], [3, 4], '6 ... which it does: the fourth message of the day');
    at(313);
    is([await go(left(T0 + 301 * MIN, 61495, T0 + 312 * MIN)), s.last('lock'), s.said().lock.key], [['bmw-lock-o61492.json', 'bmw-lock-o61493.json', 'bmw-lock-o61494.json'], 'skip cap', 'o61494'], '6 a fifth parking that day: held, four of a kind in 24 hours (`cap`)');
    at(40 + 24 * 60);
    is([(await go(left(NOW - 14 * MIN, 61496, NOW - 2 * MIN))).length, s.last('lock'), s.said().sent.lock.length], [4, 'queued', 4], '6 ... 24 hours after the first of them there is room again');
    at(40 + 37 * 60);
    is([(await go(left(NOW - 12 * HOUR - 1, 61497, NOW - 2 * MIN))).length, s.last('lock')], [4, 'skip old'], '6 a state that BMW dated more than 12 hours back: no news (`old`)');
    // partly, and without an odometer
    s.forget();
    at(40 + 38 * 60);
    is([await go(state(shut(NOW - 15 * MIN, { lock: fv('partly', NOW - 15 * MIN), odo_km: fv(61498, NOW - 16 * MIN) }), NOW - 2 * MIN)), (s.msg('bmw-lock-o61498') || {}).text], [['bmw-lock-o61498.json'], LOCK('26.12 в 09:07', 'Машина закрыта не полностью')],
        '6 partly locked: «Машина закрыта не полностью»');
    s.forget();
    NOW = Date.UTC(2026, 11, 27, 23, 42);
    s.bridge();
    is([await go(left(NOW - 12 * MIN, null, NOW - MIN)), (s.msg('bmw-lock-d20261227') || {}).text], [['bmw-lock-d20261227.json'], LOCK('28.12 в 00:30')], '6 BMW gives no odometer: the key is the UTC day of the state');
    NOW += 15 * MIN;
    s.bridge();
    is([await go(left(NOW - 12 * MIN, null, NOW - MIN)), s.last('lock')], [['bmw-lock-d20261227.json'], 'skip said'], '6 ... unlocked again the same day: once a day');
    NOW = Date.UTC(2026, 11, 28, 0, 32);
    s.bridge();
    is(await go(left(NOW - 12 * MIN, null, NOW - MIN)), ['bmw-lock-d20261227.json', 'bmw-lock-d20261228.json'], '6 ... and the next day again');
    // the helper's own state decides whether anything is looked at
    s.forget();
    const would = () => left(NOW - 15 * MIN, 61500, NOW - 2 * MIN);
    n0 = LOGS.length;
    is([await go(would(), status({ at: NOW - 16 * MIN })), await go(would(), status({ state: 'ready' })), await go(would(), status({ state: 'wait' })), await go(would(), status({ state: 'off', why: 'no_id' })), await go(would(), null), logs(n0, 'bmw_warn'), s.said()],
        [[], [], [], [], [], [], null], '6 the helper silent, not connected, off or never there: nothing is decided, not a line, no ledger');
    is([await go(would(), status({ why: 'net' })), s.last('lock')], [['bmw-lock-o61500.json'], 'queued'], '6 connected while BMW does not answer the polls: the last answered poll still decides');
    await s.end();

    /* --- B: he is in the car, a trip is coming in, BMW's picture is older than a trip --- */
    NOW = T0;
    s = await scene();
    await drive(s, '20261224-1100-cdw001', T0 - 7 * HOUR);
    s.bridge();
    await s.sweep();
    let T = NOW - 15 * MIN;
    const used = [];
    for (const x of [['moving', 61501], ['ignition', 61502], ['engine', 61503]]) used.push([await go(left(T, x[1], NOW - 2 * MIN, { [x[0]]: fv(true, T + 2 * MIN) })), s.last('lock')]);
    is(used, new Array(3).fill([[], 'skip use']), '6 `use`: BMW says the car moves, or its ignition or engine is on: nothing while he is in it');
    is([await go(left(T, 61504, NOW - 2 * MIN, { moving: fv(false, T + 2 * MIN), ignition: fv(null, T), engine: fv(true, T - 5 * MIN) })), s.last('lock')], [['bmw-lock-o61504.json'], 'queued'], '6 ... not moving, an ignition BMW does not know, an engine that ran before the car was left: no hold');
    s.forget();
    T = NOW - 4 * HOUR - 5 * MIN;
    is([await go(left(T, 61505, NOW - 2 * MIN, { moving: fv(true, T) })), s.last('lock')], [['bmw-lock-o61505.json'], 'queued'], '6 ... a «moving» that is 4 hours old holds nothing any more');
    s.forget();
    T = NOW - 15 * MIN;
    await drive(s, '20261224-1730-cdw002', T - 25 * MIN, { final: false });
    is([await go(left(T, 61506, NOW - 2 * MIN)), s.last('lock')], [[], 'skip trip'], '6 `trip`: a trip of the car is coming in (its last segment has not come): nothing');
    NOW += 10 * MIN + 1;
    s.bridge();
    is([await go(left(T, 61506, NOW - 2 * MIN)), s.last('lock')], [['bmw-lock-o61506.json'], 'queued'], '6 ... ten minutes without a segment of it: no longer coming in');
    s.forget();
    T = NOW - 15 * MIN;
    await drive(s, '20261224-1800-cdw003', T + 5 * MIN + 1000);
    is([await go(left(T, 61507, NOW - 2 * MIN)), s.last('lock')], [[], 'skip stale'], '6 `stale`: the receiver has a trip that ended after everything BMW knows: its «не закрыта» is of before that drive');
    is([await go(left(T, 61507, NOW - 2 * MIN, { range_km: fv(380, T + 6 * MIN) })), s.last('lock')], [['bmw-lock-o61507.json'], 'queued'], '6 ... a newer value of any kind from BMW: its picture is current, the message goes');
    await s.end();

    /* --- B2: he unlocks it in the morning and drives off; BMW says nothing on the way --- */
    for (const sees of [false, true]) {
        NOW = T0;
        s = await scene();
        s.bridge();
        const home = NOW - 9 * HOUR, eng = sees ? { ignition: fv(false, home) } : {};
        s.play(status(), state(shut(home, Object.assign({ odo_km: fv(61550, home) }, eng)), NOW - 2 * MIN));
        await s.sweep();
        is([s.queue(), s.said(), s.shutAt()], [[], null, { lock: 'o61550', open: 'o61550' }], '6 locked for the night' + (sees ? ', and BMW gives the ignition' : '') + ': nothing is told, the ledger keeps where it stood shut');
        T = NOW;
        NOW += 13 * MIN;
        s.bridge();
        // BMW dates the odometer anew in the unlocking's picture: the time alone would not tell
        const go2 = async (more) => { s.play(status(), state(shut(home, Object.assign({ lock: fv('unlocked', T), door_fd: fv('open', T), odo_km: fv(61550, T) }, eng, more)), NOW - 2 * MIN)); await s.sweep(); return [s.queue(), s.last('lock'), s.last('open')]; };
        is(await go2(), sees ? [['bmw-lock-o61550.json', 'bmw-open-o61550.json'], 'queued', 'queued'] : [[], 'skip blind', 'skip blind'], sees ? '6 ... unlocked in the morning, no ignition since: he has forgotten it, both are told' : '6 ... unlocked in the morning, whether he drives BMW never says: nothing (`blind`)');
        if (!sees) {
            NOW += 40 * MIN;
            s.bridge();
            is([await go(left(NOW - 12 * MIN, 61571, NOW - MIN)), s.last('lock')], [['bmw-lock-o61571.json'], 'queued'], '6 ... he parks elsewhere and leaves it unlocked: told, as before');
        }
        await s.end();
    }

    /* --- C: nowhere to send it --- */
    NOW = T0;
    s = await scene();
    T = NOW - 15 * MIN;
    const held = [];
    for (const b of [{ on: false }, { at: NOW - 15 * MIN - 1 }, { chat: false }]) {
        s.bridge(b);
        s.play(status(), left(T, 61510 + held.length, NOW - 2 * MIN));
        await s.sweep();
        held.push([s.queue(), s.last('lock'), s.said()]);
    }
    is(held, [[[], 'skip bridge_off', null], [[], 'skip bridge_off', null], [[], 'skip no_chat', null]], '6 the bridge off, its pulse 15 minutes old, no chat bound: nothing queued and nothing marked');
    fs.rmSync(s.file('tg', 'out', 'status.json'));
    is([await go(left(T, 61513, NOW - 2 * MIN)), s.last('lock')], [[], 'skip bridge_off'], '6 ... no bridge at all: the same');
    s.bridge({ at: NOW - 15 * MIN });
    if (!ROOT_USER) {
        fs.chmodSync(s.file('tg', 'queue'), 0o500);
        is([await go(left(T, 61513, NOW - 2 * MIN)), s.last('lock'), s.said()], [[], 'skip no_dir', null], '6 the queue\'s folder cannot be written: nothing (`no_dir`), nothing marked');
        fs.chmodSync(s.file('tg', 'queue'), 0o700);
    }
    NOW += 11 * HOUR;
    s.bridge();
    is([await go(left(T, 61513, NOW - 2 * MIN)), (s.msg('bmw-lock-o61513') || {}).text], [['bmw-lock-o61513.json'], LOCK('24.12 в 18:27')], '6 the bridge back 11 hours later, a fresh poll still says so: the message goes after all, with BMW\'s time');
    s.forget();
    s.bridge({ on: false });
    await go(left(T, 61514, NOW - 2 * MIN));
    NOW += HOUR + 16 * MIN;
    s.bridge();
    is([await go(left(T, 61514, NOW - 2 * MIN)), s.last('lock')], [[], 'skip old'], '6 ... back after more than 12 hours: no news any more');
    // both kinds at once, the list of what is open
    s.forget();
    T = NOW - 15 * MIN;
    const both = left(T, 61515, NOW - 2 * MIN, { boot: fv('open', T - HOUR), win_fd: fv('open', T - 5 * MIN), hood: fv(null, T), door_fp: undefined });
    is([await go(both), s.msg('bmw-lock-o61515').text, s.msg('bmw-open-o61515').text, s.said()], [['bmw-lock-o61515.json', 'bmw-open-o61515.json'], LOCK('25.12 в 06:43'), OPEN('окно водителя, багажник', '25.12 в 06:38'),
        { v: 1, lock: { key: 'o61515', at: NOW }, open: { key: 'o61515', at: NOW }, lost_n: 0, lost_at: null, sent: { lock: [NOW], open: [NOW] } }],
    '6 unlocked with a window and the boot open: two messages; «Открыто» names them in their order with the time of the one opened last, not what BMW does not know');
    NOW += 31 * MIN;
    s.bridge();
    is([await go(left(T, 61515, NOW - 2 * MIN, { boot: fv('open', T - HOUR), win_fd: fv('open', T - 5 * MIN), win_rp: fv('open', NOW - 20 * MIN) })), s.last('open')], [['bmw-lock-o61515.json', 'bmw-open-o61515.json'], 'skip said'],
        '6 another window opened on the same parking: not told again (once)');
    await s.end();

    /* --- D: the two switches, and no domain --- */
    NOW = T0;
    T = NOW - 15 * MIN;
    const foots = [];
    for (const env of [{ RECV_BMW_WARN_LOCK: 'off' }, { RECV_BMW_WARN_OPEN: 'OFF' }, { RECV_BMW_WARN_LOCK: 'off', RECV_BMW_WARN_OPEN: 'off' }, { RECV_BMW_WARN_LOCK: 'on', RECV_BMW_WARN_OPEN: ' On ', RECV_DOMAIN: '' }]) {
        const d = await scene(env);
        d.bridge();
        d.play(status(), left(T, 61520, NOW - 2 * MIN, { win_rd: fv('open', T), ignition: fv(false, T) }));
        await d.sweep();
        foots.push([d.queue(), d.last('lock'), d.last('open'), (await d.bmw()).foot[2], d.queue().map((f) => d.msg(f.replace('.json', '')).text.split('\n').length)]);
        await d.end();
    }
    is(foots, [
        [['bmw-open-o61520.json'], 'skip off', 'queued', 'Если у машины что-то останется открытым на 10 минут, сервер напишет в Telegram.', [3]],
        [['bmw-lock-o61520.json'], 'queued', 'skip off', 'Если машина простоит незакрытой 10 минут, сервер напишет в Telegram.', [3]],
        [[], 'skip off', 'skip off', 'Предупреждения в Telegram выключены в .env.', []],
        [['bmw-lock-o61520.json', 'bmw-open-o61520.json'], 'queued', 'queued', 'Если машина простоит незакрытой или с чем-то открытым 10 минут, сервер напишет в Telegram.', [2, 2]]
    ], '6 RECV_BMW_WARN_LOCK, RECV_BMW_WARN_OPEN: each off keeps its message and says so under the block; without RECV_DOMAIN a message has no link line');
    const refusals = [];
    for (const env of [{ RECV_BMW_WARN_LOCK: 'maybe' }, { RECV_BMW_WARN_OPEN: '0' }]) {
        let err = null;
        try { const x = await R.start({ env: RC.envFor(tmpDir(), env), sink: () => {}, over: { scrypt: RC.SCRYPT_FAST } }); await x.close(); } catch (e) { err = e; }
        refusals.push(!!err && err.code === 'config' && err.message.indexOf(Object.keys(env)[0] + ' must be one of: on, off') === 0);
    }
    is(refusals, [true, true], '6 ... a value that is neither on nor off stops the start with the variable\'s name');

    /* --- F: crashes and the ledger --- */
    NOW = T0;
    s = await scene();
    s.bridge();
    T = NOW - 15 * MIN;
    await s.sweep();
    if (!ROOT_USER) {
        // the queue's file cannot be written, though the folder was fine at the sweep's start: nothing may be marked
        s.play(status(), left(T, 61530, NOW - 2 * MIN));
        fs.chmodSync(s.file('tg', 'queue'), 0o500);
        await s.hook.bmw.step();
        is([s.queue(), s.said(), s.last('lock'), fs.readdirSync(s.file('reports', 'tmp'))], [[], null, 'error EACCES', []], '6 the queue\'s file does not get written: no mark in the ledger (the message first, then the ledger), said in the log, no tmp left');
        fs.chmodSync(s.file('tg', 'queue'), 0o700);
        is([await go(left(T, 61530, NOW - 2 * MIN)), s.last('lock')], [['bmw-lock-o61530.json'], 'queued'], '6 ... so the next sweep sends it');
        // the ledger cannot be written after the message was
        s.forget();
        fs.chmodSync(s.file('reports'), 0o500);
        await s.hook.bmw.step();
        is([s.queue(), s.said(), s.last('lock')], [['bmw-lock-o61530.json'], null, 'error EACCES'], '6 killed between the queue\'s file and the ledger (the ledger\'s folder refuses the write): the message is there, the ledger is not');
        fs.chmodSync(s.file('reports'), 0o700);
    } else { console.log('skip 6 writes that fail: running as root'); await go(left(T, 61530, NOW - 2 * MIN)); fs.rmSync(s.saidFile, { force: true }); }
    NOW += MIN;
    s.bridge();
    is([await go(left(T, 61530, NOW - 2 * MIN)), s.last('lock'), s.said()], [['bmw-lock-o61530.json'], 'found', { v: 1, lock: { key: 'o61530', at: NOW }, open: null, lost_n: 0, lost_at: null, sent: { lock: [NOW], open: [] } }],
        '6 ... the next look finds it by its id: nothing queued twice, the ledger written');
    const first = fs.readFileSync(s.file('tg', 'queue', 'bmw-lock-o61530.json'), 'utf8');
    fs.unlinkSync(s.saidFile);
    NOW += 50 * MIN;
    s.bridge();
    is([await go(left(T, 61530, NOW - 2 * MIN)), s.last('lock'), fs.readFileSync(s.file('tg', 'queue', 'bmw-lock-o61530.json'), 'utf8') === first, s.said().lock], [['bmw-lock-o61530.json'], 'found', true, { key: 'o61530', at: NOW }],
        '6 the ledger removed between two looks, 50 minutes apart: the same id, found, the file not written again');
    fs.unlinkSync(s.saidFile);
    fs.unlinkSync(s.file('tg', 'queue', 'bmw-lock-o61530.json'));
    fs.writeFileSync(s.file('tg', 'out', 'sent.json'), JSON.stringify({ v: 1, sent: [null, 7, { id: 'trip-x', at: NOW, ok: true }, { id: 'bmw-lock-o61530', at: NOW - MIN, ok: true }] }));
    NOW += 5 * MIN;
    s.bridge();
    is([await go(left(T, 61530, NOW - 2 * MIN)), s.last('lock'), s.said().lock], [[], 'found', { key: 'o61530', at: NOW }], '6 the bridge has sent it and removed its file, the ledger lost: found in its sent.json, none sent');
    is([await go(left(T, 61530, NOW - 2 * MIN)), s.last('lock')], [[], 'skip said'], '6 ... and with the ledger back it is simply told');
    if (!ROOT_USER) {
        const kept = fs.readFileSync(s.saidFile, 'utf8');
        fs.chmodSync(s.saidFile, 0o000);
        NOW += 31 * MIN;
        s.bridge();
        n0 = LOGS.length;
        is([await go(left(NOW - 15 * MIN, 61531, NOW - 2 * MIN)), logs(n0, 'bmw_file').map((l) => l.name + ' ' + l.why), logs(n0, 'bmw_warn')], [[], ['said EACCES'], []], '6 the ledger cannot be read: nothing is decided for a new parking, said once');
        fs.chmodSync(s.saidFile, 0o600);
        ok(fs.readFileSync(s.saidFile, 'utf8') === kept, '6 ... and it was never written over');
    } else NOW += 31 * MIN;
    is([await go(left(NOW - 15 * MIN, 61531, NOW - 2 * MIN)), s.last('lock')], [['bmw-lock-o61531.json'], 'queued'], '6 ... readable again: the message goes');
    for (const junk of ['{"v":1,"lock":{"key":"o61', JSON.stringify(['o61531']), JSON.stringify({ v: 1, lock: 'o61531', open: 7, lost_n: 'x', sent: null })]) {
        fs.writeFileSync(s.saidFile, junk);
        NOW += 11 * MIN;
        s.bridge();
        n0 = LOGS.length;
        is([await go(left(NOW - 26 * MIN, 61531, NOW - 2 * MIN)), s.last('lock'), s.said(), logs(n0, 'bmw_file').map((l) => l.name + ' ' + l.why)],
            [['bmw-lock-o61531.json'], 'found', { v: 1, lock: { key: 'o61531', at: NOW }, open: null, lost_n: 0, lost_at: null, sent: { lock: [NOW], open: [] } }, /^\{"v":1,"lock":"/.test(junk) ? [] : ['said broken']],
        '6 a ledger of ours that is ' + (/^\{"v":1,"lock":"/.test(junk) ? 'of wrong members: each counts as empty' : junk[0] === '[' ? 'an array: as none, and said' : 'cut short: as none, and said') + '; the message is found by its id, nothing twice');
    }
    await s.end();

    /* --- G: the access lost --- */
    NOW = T0;
    s = await scene();
    s.bridge();
    T = NOW - 15 * MIN;
    const LOST = '⚠ Сервер потерял доступ к BMW\nДанные о машине не обновляются, предупреждений «не закрыта» и «открыто» пока не будет. Подключите BMW заново на странице «Состояние».\nhttps://' + DOMAIN + '/car';
    is([await go(left(T, 61540, NOW - 2 * MIN), status({ state: 'lost', lost_n: 1 })), s.msg('bmw-lost-1'), s.said(), s.last('lost')], [['bmw-lost-1.json'], { id: 'bmw-lost-1', kind: 'bmw', text: LOST, silent: false, created: NOW },
        { v: 1, lock: null, open: null, lost_n: 1, lost_at: NOW, sent: { lock: [], open: [] } }, 'queued'], '6 the helper lost BMW\'s access (lost_n 1): one note, its exact words; no «не закрыта» from the last values');
    fs.unlinkSync(s.file('tg', 'queue', 'bmw-lost-1.json'));
    NOW += 3 * DAY;
    s.bridge();
    is([await go(undefined, status({ state: 'lost', lost_n: 1 })), await go(undefined, status({ state: 'lost', lost_n: 0 }))], [[], []], '6 ... never a second one for that loss, however long it lasts');
    is([await go(undefined, status({ state: 'lost', lost_n: 2 })), s.said().lost_n], [['bmw-lost-2.json'], 2], '6 lost again later (lost_n 2): one more');
    NOW += DAY - 1;
    s.bridge();
    is([await go(undefined, status({ state: 'lost', lost_n: 3 })), await go(undefined, status({ state: 'lost', lost_n: 99 })), s.said().lost_n], [['bmw-lost-2.json'], ['bmw-lost-2.json'], 2], '6 a third and a ninety-ninth within 24 hours of that note: none, however the helper counts');
    NOW += 1;
    s.bridge();
    is([await go(undefined, status({ state: 'lost', lost_n: 3 })), s.said().lost_n, s.said().lost_at], [['bmw-lost-2.json', 'bmw-lost-3.json'], 3, NOW], '6 ... after 24 hours: one');
    NOW += 2 * DAY;
    s.bridge();
    is([await go(undefined, status({ state: 'ready', lost_n: 4 })), await go(undefined, status({ state: 'ready', why: 'changed', lost_n: 4 })), await go(state({}), status({ state: 'on', lost_n: 4 })), s.said().lost_n], [['bmw-lost-2.json', 'bmw-lost-3.json'], ['bmw-lost-2.json', 'bmw-lost-3.json'], ['bmw-lost-2.json', 'bmw-lost-3.json'], 3],
        '6 «Отключить BMW», another Client ID, connected again: no note, whatever the count says');
    s.bridge({ on: false });
    is([await go(undefined, status({ state: 'lost', lost_n: 4 })), s.last('lost'), s.said().lost_n], [['bmw-lost-2.json', 'bmw-lost-3.json'], 'skip bridge_off', 3], '6 lost while the bridge is off: the note waits, nothing marked');
    s.bridge({ chat: false });
    is([(await go(undefined, status({ state: 'lost', lost_n: 4 }))).length, s.last('lost')], [2, 'skip no_chat'], '6 ... and while no chat is bound');
    s.bridge();
    is([await go(undefined, status({ state: 'lost', lost_n: 4 })), s.last('lost')], [['bmw-lost-2.json', 'bmw-lost-3.json', 'bmw-lost-4.json'], 'queued'], '6 ... and goes when there is someone to tell');
    await s.end();
}

/* ======================= 7. the answers ======================= */

async function checkAnswers() {
    NOW = T0;
    const s = await scene();
    const k = await phone(s);
    const t = NOW - 15 * MIN, vals = () => state(shut(t, FIGURES(t)));
    /** The three answers and the old page at one moment. */
    const all = async () => {
        const site = await s.get('/ui/api/car'), a = await app(s, k, 'car'), st = await app(s, k, 'state'), old = await s.get('/car?old=1');
        return { site, a, st, old, bmw: site.json.bmw, same: site.status === 200 && a.status === 200 && st.status === 200 && old.status === 200 && a.text === site.text && misfit(site.json.bmw) === null };
    };
    const quiet = (x) => !/"(code|link|foot|can|note|left_min)"/.test(x.st.text) && x.st.text.indexOf(CODE) < 0 && x.st.text.indexOf('bmwgroup') < 0 && !/"(lat|lon|ll|pts)"/.test(x.st.text);
    const noScript = (x) => x.old.text.indexOf('<script') < 0 && !/\son[a-z]+=/.test(x.old.text.slice(x.old.text.indexOf('<main>')));
    const REFRESH = '<meta http-equiv="refresh" content="5">';
    let x = await all();
    ok(x.same && JSON.stringify(x.bmw) === JSON.stringify(NONE) && x.st.json.bmw === null && 'bmw' in x.st.json && quiet(x), '7 before the helper ever ran: `bmw` whole in /ui/api/car, /api/app/v1/car the same text, `state.bmw` null', [x.same, x.st.json.bmw]);
    ok(Object.keys(x.site.json).join() === 'message,cars,car,counting,tyres,fuel,service,faults,bmw' && /"service":null,"faults":null,"bmw":\{/.test(x.site.text), '7 ... `bmw` is the last key, after `service`', Object.keys(x.site.json).join());
    const tail = x.old.text.slice(x.old.text.indexOf('<main>'));
    ok(/<p>Поездок пока нет[^<]*<\/p><p><a href="\/car\/health">Техсостояние<\/a>: [^<]*<\/p><p class="muted">По данным BMW<br>Модуль BMW ещё не отвечал\. На сервере: docker compose ps cardata; docker compose logs cardata\. Если папок нет: mkdir -p data\/cams\/in data\/tg data\/cardata\/in bmw-keys &amp;&amp; sudo chown -R 1000:1000 data bmw-keys<\/p><\/main>/.test(tail) &&
        tail.indexOf('<form') < 0 && tail.indexOf('<h2') < 0 && x.old.text.indexOf(REFRESH) < 0 && noScript(x), '7 the old page then: «По данным BMW» as one quiet line at the very bottom, no heading, escaped, no button, no refresh', tail.slice(0, 600));
    // off, never set up
    s.play(status({ state: 'off', why: 'no_id' }), state({}));
    x = await all();
    ok(x.same && x.bmw.state === 'off' && x.bmw.first === false && x.st.json.bmw === null && /<p class="muted">По данным BMW<br>BMW не подключён\. Сервер может[^<]*README, раздел «Данные BMW»\.<\/p><\/main>/.test(x.old.text) && x.old.text.indexOf(REFRESH) < 0,
        '7 off without a Client ID: the quiet line says what BMW would give and where to read', x.bmw);
    // ready
    s.play(status({ state: 'ready' }), state({}));
    x = await all();
    const main = (y) => y.old.text.slice(y.old.text.indexOf('<main>'));
    ok(x.same && x.bmw.state === 'ready' && x.st.json.bmw === null && quiet(x) && noScript(x) && x.old.text.indexOf(REFRESH) < 0 &&
        /^<main><h1>Состояние<\/h1><h2>По данным BMW<\/h2><p class="box">BMW ещё не подключён\. Нажмите «Подключить BMW»: [^<]*<\/p><div><form method="post" action="\/bmw\/connect"><input type="hidden" name="_csrf" value="[A-Za-z0-9_-]{43}"><button>Подключить BMW<\/button><\/form><\/div><p>Поездок пока нет/.test(main(x)),
    '7 ready: the block stands first, above the trips\' part, with the form of «Подключить BMW» (the session\'s token in it)', main(x).slice(0, 500));
    // the code
    s.play(status({ state: 'wait', applied: { connect_n: 0 }, code: { user: CODE, link: LINK + '&a=1', exp: NOW + 4 * MIN } }), state({}));
    x = await all();
    ok(x.same && JSON.stringify(x.bmw.code) === JSON.stringify({ code: CODE, link: LINK + '&a=1', left_min: 4 }) && x.a.text.indexOf(CODE) > 0 && x.st.json.bmw === null && quiet(x),
        '7 while a code is shown: /api/app/v1/car is still the site\'s text, code and all; /api/app/v1/state has no code, no link, nothing of the connection', [x.same, x.bmw.code, x.st.text.slice(-200)]);
    ok(noScript(x) && x.old.text.indexOf('<head><meta charset="utf-8">') > 0 && x.old.text.split(REFRESH).length === 2 && x.old.text.indexOf(REFRESH) < x.old.text.indexOf('</head>') &&
        main(x).indexOf('<p>Код · ещё 4 мин: <span class="code">' + CODE + '</span></p><p><a target="_blank" rel="noreferrer noopener" href="' + LINK + '&amp;a=1">Открыть сайт BMW</a></p>') > 0 &&
        /<div><form method="post" action="\/bmw\/disconnect"><input type="hidden" name="_csrf" value="[^"]+"><button>Отменить<\/button><\/form><\/div>/.test(main(x)) && main(x).indexOf('<details>') < 0 && main(x).indexOf('bmw/connect') < 0,
    '7 the old page then: the code, BMW\'s link (escaped, in a new tab), «Отменить», and it reads itself again every 5 seconds', main(x).slice(0, 900));
    // connected, with values
    s.bridge();
    s.play(status(), state(shut(t, Object.assign(FIGURES(t - 3 * HOUR), { fuel_pct: fv(54, t - 2 * HOUR), ignition: fv(false, t - 3 * HOUR) }))));
    x = await all();
    const car = x.bmw.car;
    ok(x.same && x.bmw.state === 'on' && car && JSON.stringify(x.st.json.bmw) === JSON.stringify(car) && quiet(x) && Object.keys(x.st.json).join() === 'v,now,tz,version,car,cars,counting,fuel,odo,tyres,oil,last,bmw' &&
        JSON.stringify(x.st.json.fuel) === JSON.stringify({ level_l: null, range_km: null, at: null, l100: null, tank_km: null }), '7 connected: `state.bmw` is the very `car` object of /ui/api/car, after `last`; the trip\'s own fuel stays the trip\'s', [x.st.json.bmw, car]);
    is(car, { at: t, head: 'Машина закрыта', tone: 'ok', sub: 'Двери, окна, багажник и капот закрыты', old: null, nums_at: t - 2 * HOUR, fuel_l: 27, fuel_pct: 54, range_km: 380, odo_km: 61480,
        tyres: { fl: { bar: 2.4, target: 2.5 }, fr: { bar: 2.4, target: 2.5 }, rl: { bar: 2.5, target: 2.6 }, rr: { bar: 2.5, target: 2.6 } }, volt: 12.43, service: { text: 'через 9 000 км или в июне 2027', late: false }, faults: 4,
        faults_more: false, faults_care: null, faults_part: false, lock: 'locked', open: [], times: { fuel_l: t - 3 * HOUR, range_km: t - 3 * HOUR, odo_km: t - 3 * HOUR, tyres: t - 3 * HOUR, volt: t - 3 * HOUR } }, '7 ... that object, key by key');
    const m = main(x);
    ok(noScript(x) && x.old.text.indexOf(REFRESH) < 0 && m.indexOf('<h2>По данным BMW</h2><p class="muted">Данные на 24.12.2026 18:27</p><div class="box"><b>Машина закрыта</b><br>Двери, окна, багажник и капот закрыты</div>') > 0 &&
        m.indexOf('<tr><td>В баке</td><td>27 л</td></tr><tr><td>Запас хода</td><td>380 км</td></tr><tr><td>Пробег</td><td>61 480 км</td></tr><tr><td>Бортовая сеть</td><td>12,4 В</td></tr>') > 0 &&
        m.indexOf('<tr><td>Шины, бар</td><td>ПЛ 2,4 норма 2,5 · ПП 2,4 норма 2,5 · ЗЛ 2,5 норма 2,6 · ЗП 2,5 норма 2,6<br><span class="muted">Как показывает машина; норма задана в ней самой</span></td></tr>') > 0 &&
        m.indexOf('<tr><td>Следующее ТО по BMW</td><td>через 9 000 км или в июне 2027</td></tr><tr><td>Сохранённых ошибок</td><td>4<br><span class="muted">Записи в памяти блоков машины, не обязательно неисправности</span></td></tr></table></div><p class="muted">Числа: на 24.12 16:27</p>') > 0,
    '7 the old page: when the data are of, the lock in words, the figures (litres and percent, thousands split, tyres to a tenth with their target, 12 V to a tenth), the time of the figures when it is another', m.slice(0, 1500));
    ok(m.indexOf('<p class="muted">Поток BMW: подключён, последнее сообщение 24.12 18:22.</p><p class="muted">Опрос BMW: раз в 36 минут, последний 24.12 18:40. Запросов за сутки: 31 из 50.</p><p class="muted">Если машина простоит незакрытой или с чем-то открытым 10 минут, сервер напишет в Telegram.</p>') > 0 &&
        /<div><form method="post" action="\/bmw\/refresh"><input type="hidden" name="_csrf" value="[^"]+"><button>Обновить<\/button><\/form> <details><summary>Отключить BMW<\/summary><p>Отключить BMW\? Сервер забудет вход\. Чтобы вернуть, придётся подтверждать на сайте BMW заново\.<\/p><form method="post" action="\/bmw\/disconnect"><input type="hidden" name="_csrf" value="[^"]+"><button>Да, отключить<\/button><\/form><\/details><\/div><p>Поездок пока нет/.test(m),
    '7 ... the three lines under it; «Обновить», and «Отключить BMW» that asks first', m.slice(m.indexOf('Поток BMW') - 20, m.indexOf('Поток BMW') + 1200));
    // what a figure looks like when BMW gave less; a warning; an overdue service
    s.play(status(), state(shut(t, { lock: fv('unlocked', t), win_fd: fv('open', t), fuel_pct: fv(54, t), odo_km: fv(1234567, t), service_km: fv(-300, t), tyre_fl: fv(2.44, t) })));
    x = await all();
    const m2 = main(x);
    ok(x.same && m2.indexOf('<div class="box"><b class="warn">⚠ Машина не закрыта</b><br>Открыто: окно водителя</div>') > 0 && m2.indexOf('<td>В баке</td><td>54 %</td>') > 0 && m2.indexOf('<td>Запас хода</td><td>—</td>') > 0 && m2.indexOf('<td>Пробег</td><td>1 234 567 км</td>') > 0 &&
        m2.indexOf('<td>Бортовая сеть</td><td>—</td>') > 0 && m2.indexOf('ПЛ 2,4 норма — · ПП — норма — · ЗЛ — норма — · ЗП — норма —') > 0 && m2.indexOf('<td>Следующее ТО по BMW</td><td><span class="warn">пробег вышел: лишних 300 км</span></td>') > 0 &&
        m2.indexOf('<td>Сохранённых ошибок</td><td>—<br>') > 0 && m2.indexOf('Числа: на') < 0, '7 ... not locked and a window open: amber; only the percent; what BMW did not give is «—»; an overdue service amber; no second time when it is the same', m2.slice(0, 1400));
    s.play(status(), state(shut(t, FIGURES(t - HOUR))));
    const hourOff = main(await all());
    s.play(status(), state(shut(t, FIGURES(t - HOUR - 1))));
    ok(hourOff.indexOf('Числа: на') < 0 && main(await all()).indexOf('<p class="muted">Числа: на 24.12 17:26</p>') > 0, '7 ... the figures an hour older than the lock: no second time; more than an hour: said', hourOff.slice(0, 300));
    // dimmed, with a note about its age
    s.play(status({ state: 'lost', lost_n: 1 }), state(shut(NOW - 3 * DAY)));
    x = await all();
    ok(x.same && JSON.stringify(x.st.json.bmw) === JSON.stringify(x.bmw.car) && x.bmw.car.tone === 'dim' && quiet(x) && main(x).indexOf('<p class="warn">Доступ к BMW пропал. BMW больше не принимает вход сервера') > 0 &&
        main(x).indexOf('<div class="box"><span class="muted">Машина закрыта</span><br><span class="muted">Двери, окна, багажник и капот закрыты</span></div><p class="box">Машина не выходила на связь с BMW 3 дня. ') > 0 &&
        /action="\/bmw\/connect">.*<button>Подключить BMW<\/button><\/form> <details><summary>Отключить BMW<\/summary>/.test(main(x)), '7 the access lost: the warning, the last values grey with how long the car has been silent, both buttons; the app gets the same car', main(x).slice(0, 900));
    // busy without a code
    s.play(status({ why: 'setup' }), state({}));
    x = await all();
    ok(x.same && x.bmw.busy && x.old.text.split(REFRESH).length === 2 && x.st.json.bmw === null && main(x).indexOf('<p class="box">Подключено. Спрашиваю у BMW первые данные…</p>') > 0, '7 the first poll under way: busy, the old page reads itself again', x.bmw);
    s.play(status(), vals());
    s.ctl({ refresh_n: 1 });
    x = await all();
    ok(x.same && x.bmw.busy && x.old.text.split(REFRESH).length === 2 && main(x).indexOf('<form') < 0 && JSON.stringify(x.st.json.bmw) === JSON.stringify(x.bmw.car), '7 a press under way: busy, no button on the old page either', x.bmw.can);
    s.ctl(null);
    // the helper silent
    s.play(status({ at: NOW - HOUR }), vals());
    x = await all();
    ok(x.same && x.old.text.indexOf(REFRESH) < 0 && main(x).indexOf('<p class="warn">Модуль BMW не отвечает с 24.12 17:42. Ниже то, что он успел узнать. На сервере: docker compose ps cardata; docker compose logs cardata</p>') > 0 && main(x).indexOf('<form') < 0 &&
        main(x).indexOf('<span class="muted">Машина закрыта</span>') > 0 && main(x).indexOf('Поток BMW') < 0, '7 the helper silent: the warning with since when, the values grey, no line under them, no button', main(x).slice(0, 700));
    // the car's own part of the page is as it was
    await drive(s, '20261224-1500-cdw001', NOW - 3 * HOUR);
    await s.sweep();
    s.play(status(), vals());
    x = await all();
    const m3 = main(x);
    ok(x.same && x.site.json.car === CAR && x.st.json.car === CAR && JSON.stringify(x.st.json.bmw) === JSON.stringify(x.bmw.car) && x.st.json.fuel.level_l === 35 && x.st.json.fuel.range_km === 420 && x.bmw.car.fuel_l === 27 &&
        m3.indexOf('<h2>По данным BMW</h2>') > 0 && m3.indexOf('<h2>По данным BMW</h2>') < m3.indexOf('<h2>Шины</h2>') && m3.indexOf('<h2>Шины</h2>') < m3.indexOf('<h2>Топливо</h2>') && m3.split('По данным BMW').length === 2,
    '7 with a trip: the block above «Шины» and «Топливо», once; the trip\'s fuel (35 l) and BMW\'s (27 l) each in its own place', [x.st.json.fuel, m3.indexOf('<h2>По данным BMW</h2>'), m3.indexOf('<h2>Шины</h2>')]);
    await s.end();
}

/* ======================= 8. canaries ======================= */

function checkCanaries() {
    const lines = LOGS.map((l) => JSON.stringify(Object.assign(JSON.parse(l), { t: null }))), files = [];
    WROTE.forEach(function walk(dir) {
        let list = [];
        try { list = fs.readdirSync(dir, { withFileTypes: true }); } catch (e) { return; }
        list.forEach((x) => { const f = path.join(dir, x.name); if (x.isDirectory()) walk(f); else if (x.isFile() && !/cardata\/(out|aside)/.test(f)) { try { files.push(fs.readFileSync(f, 'latin1')); } catch (e) { /* not ours to read */ } } });
    });
    const bad = (list, x) => list.filter((v) => v.indexOf(x) >= 0).length;
    const canaries = [VIN, 'CANARY0000', TOKEN, 'ACCESS-canary', String(LAT), '44.1234', WORD];
    ok(SEEN.length > 300 && lines.length > 150 && canaries.every((c) => !bad(SEEN, c) && !bad(lines, c)), '8 the VIN, the token, the coordinate and the word of the played files: in no answer, no page, no log line (' + SEEN.length + ' answers, ' + lines.length + ' lines)',
        canaries.map((c) => c + ' ' + bad(SEEN, c) + '/' + bad(lines, c)).join(' '));
    ok(files.length > 100 && canaries.every((c) => !bad(files, c)), '8 ... and in no file the receiver wrote (' + files.length + ' files; the helper\'s own folder aside)', canaries.map((c) => c + ' ' + bad(files, c)).join(' '));
    const ours = lines.map((l) => JSON.parse(l)).filter((l) => /^bmw_/.test(l.ev));
    const kinds = new Set(ours.map((l) => l.ev));
    const fields = new Set([].concat(...ours.map((l) => Object.keys(l)))), words = ours.map((l) => JSON.stringify(l));
    ok(ours.length > 100 && kinds.size === 3 && ['bmw_action', 'bmw_warn', 'bmw_file'].every((e) => kinds.has(e)) && Array.from(fields).sort().join() === 'ev,kind,lvl,n,name,reason,result,t,why',
        '8 the receiver\'s own lines are bmw_action, bmw_warn, bmw_file with kind, n, name, reason, result, why and nothing else (' + ours.length + ' lines)', [Array.from(kinds), Array.from(fields).sort().join()]);
    ok(!words.some((l) => /o?614\d\d|615\d\d|d2026|bmwgroup|KQ7M|2XPD|\d\d\.\d\d \d\d:\d\d/.test(l)) && !bad(lines, CODE) && !bad(lines, 'bmwgroup.com') && !lines.some((l) => /"(?:key|text|url|code|vin)":/.test(l) && /^\{"t":null,"lvl":"[a-z]+","ev":"bmw_/.test(l)),
        '8 ... no parking\'s key, no odometer, no code, no link, no time of BMW\'s in any of them', words.filter((l) => /614\d\d|615\d\d|d2026|bmwgroup|KQ7M/.test(l)).slice(0, 3));
    ok(Array.isArray(W.REFUSED) && !W.REFUSED.length && ['kind', 'result', 'why', 'n', 'name', 'reason'].every((f) => Log.FIELDS.has(f) && !Log.NEVER.has(f)), '8 no log field of the module is refused, none of them is one that may never be logged');
    ok(RS.QUEUE_RE.test('bmw-lock-o61480.json') && RS.QUEUE_RE.test('bmw-open-d20261224.json') && RS.QUEUE_RE.test('bmw-lost-3.json') && !RS.QUEUE_RE.test('bmw-.json') && !RS.QUEUE_RE.test('bmw-lock-o1/../x.json'), '8 the queue takes the three ids');
}

/** The fuse stops what it is there for (else a green last line would prove nothing): each way out towards an address that is none of ours. */
async function checkFuse() {
    const stopped = [() => http.get('http://192.0.2.1/'), () => https.request({ host: 'example.invalid', path: '/' }), () => net.connect(80, '192.0.2.1'), () => net.createConnection({ host: 'example.invalid', port: 80 }),
        () => new net.Socket().connect(80, '192.0.2.1'), () => tls.connect(443, '192.0.2.1'), () => net.connect('/tmp/none.sock')].map((go) => { try { go(); return 'went'; } catch (e) { return e.code; } });
    const looked = await new Promise((yes) => { dns.lookup('example.invalid', (e) => yes(e && e.code)); });
    const seen = NET_BAD.splice(0);
    ok(stopped.every((c) => c === 'EFUSE') && looked === 'EFUSE' && seen.length === 8, 'the network fuse stops an HTTP request, a socket, a TLS connection and a lookup towards any other host', [stopped, looked, seen]);
}

async function main() {
    const t0 = Date.now();
    const watchdog = setTimeout(() => { console.log('FAIL cardata_web_check did not finish in 240 s'); process.exit(1); }, 240000);
    watchdog.unref();
    await checkFuse();
    const all = [checkPure, checkHostile, checkWords, checkCar, checkButtons, checkWarn, checkAnswers];
    try {
        for (let i = 0; i < all.length; i++) if (want(i + 1)) { NOW = T0; await all[i](); }
        if (!ONLY) checkCanaries();
    } finally { rmAll(); }
    ok(!NET_BAD.length, 'the network fuse: nothing but 127.0.0.1', NET_BAD);
    console.log((failed ? 'FAIL' : 'ok') + ' cardata_web_check: ' + passed + ' passed, ' + failed + ' failed (' + ((Date.now() - t0) / 1000).toFixed(1) + ' s)');
    process.exit(failed ? 1 : 0);
}

main();
