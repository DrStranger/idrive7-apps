'use strict';
/**
 * cardata_mqtt_check.js - checks the MQTT client of the CarData stream (server/cardata/mqtt.js, server/CARDATA.md): the real module in this
 * process against the fake broker of tools/lib/mqtt_broker.js on 127.0.0.1, against sockets made here by hand, and, where openssl is
 * installed, against a TLS listener with a throwaway certificate. Offline: a network fuse fails the run on any other host, here also for a
 * raw socket (net, tls). No real token, VIN or host: every value is made up.
 *
 *   node tools/cardata_mqtt_check.js [--verbose] [--only=1,2,7]
 *   node tools/cardata_mqtt_check.js --certs-out=DIR        writes the test certificates of section 8 into DIR and does nothing else;
 *   CARDATA_MQTT_CERTS=DIR node tools/cardata_mqtt_check.js  reads them there: for a machine without openssl (a slim Node image has none)
 *
 * One line per check ("ok", "FAIL", "info", "skip"), exit 1 on any failure, an uncaught exception, an unhandled rejection, a promise that
 * never settles or the 120 s watchdog.
 *   1. The codec: CONNECT's exact bytes for the canaries; lengths of 1, 2, 3 and 4 bytes, written and read; SUBSCRIBE, PUBACK, PINGREQ,
 *      DISCONNECT; what does not fit is null; the protocol level stands in PROTO alone.
 *   2. The handshake: every CONNACK code and shape, none at all, a second one, another packet first; every SUBACK code and shape, none; the
 *      ready event that does not come; onUp once.
 *   3. Messages: QoS 0; QoS 1 with the PUBACK seen by the broker; flags; before the SUBACK; an empty payload; exactly maxPacket and one byte
 *      more; the topic's bounds; QoS 2; a throw in onMessage; end() inside onMessage; our own bytes that nobody reads.
 *   4. Pieces and garbage: any cutting of the bytes gives the same packets; a close in the middle of a packet; a fifth length byte, every
 *      first byte there is, wrong flags, random bytes; never more than one packet held.
 *   5. A flood: the 601st PUBLISH of a minute, the minute's end, a clock set back; bytesPerMin and its edge; the memory during 16 MiB;
 *      the module requires nothing, writes nothing, logs nothing.
 *   6. Keep-alive: a PINGREQ after two thirds of the keep-alive without a byte of ours, counted from the last one; no PINGRESP; the lengths
 *      of every timer, with the defaults and with options; every timer unref'd and none left behind.
 *   7. end() and done: stop and renew at every moment; only after the socket's `close`; a socket that never closes; errors with and without
 *      a code, never a message; options that cannot be used; connect() called exactly once and never again.
 *   8. TLS: tlsOptions() is exactly five keys; a self-signed listener, one of TLS 1.2 only, another name, a socket made without the check:
 *      never up, nothing sent; a trusted TLS 1.3 listener: up.
 *   9. The fuse: it stops every way to open a socket to another host, and saw nothing but 127.0.0.1.
 *  10. The fake broker itself, as tools/cardata_e2e_check.js relies on it: takeover, open and maxOpen, who gets a PUBLISH, the script's order.
 * Node 20 or later (the server runs Node 24).
 */
const fs = require('fs');
const os = require('os');
const path = require('path');
const util = require('util');
const http = require('http');
const https = require('https');
const dns = require('dns');
const net = require('net');
const tls = require('tls');
const v8 = require('v8');
const vm = require('vm');
const cp = require('child_process');
const crypto = require('crypto');
const { EventEmitter } = require('events');

/* ---------------- the network fuse: nothing but 127.0.0.1, also for a raw socket ---------------- */

const NET_BAD = [];
const LOCAL = new Set(['127.0.0.1', 'localhost', '::1', '[::1]']);
const efuse = (what) => { NET_BAD.push(what); return Object.assign(new Error('network fuse'), { code: 'EFUSE' }); };
function fuse(mod, name) {
    const orig = mod[name];
    mod[name] = function (a) {
        const h = String(typeof a === 'string' ? new URL(a).hostname : (a && (a.hostname || a.host)) || 'localhost').replace(/:\d+$/, '');
        if (!LOCAL.has(h)) throw efuse(name + ' ' + h);
        return orig.apply(this, arguments);
    };
}
fuse(http, 'request'); fuse(http, 'get'); fuse(https, 'request'); fuse(https, 'get');
const dnsLookup = dns.lookup;
dns.lookup = function (h) {
    if (LOCAL.has(String(h))) return dnsLookup.apply(this, arguments);
    NET_BAD.push('dns ' + h);
    const cb = arguments[arguments.length - 1];
    if (typeof cb === 'function') process.nextTick(() => cb(Object.assign(new Error('network fuse'), { code: 'EFUSE' })));
    return {};
};
/**
 * Where a raw socket is to go. net.connect and tls.connect take (options), (port, host), (port, options) or (path); Socket.connect also
 * gets the list that net.connect makes of them. No host given is Node's 'localhost', which is not 127.0.0.1 by name: refused too.
 */
function target(args) {
    let a = args[0];
    if (Array.isArray(a)) a = a[0];
    const isObj = (x) => x !== null && typeof x === 'object';
    const opt = isObj(a) ? a : isObj(args[1]) ? args[1] : isObj(args[2]) ? args[2] : null;
    if (typeof a === 'string' && !/^\d+$/.test(a)) return 'path ' + a;
    if (typeof args[1] === 'string') return args[1];
    if (opt && opt.path) return 'path ' + opt.path;
    return String(opt && opt.host !== undefined && opt.host !== null ? opt.host : 'localhost');
}
function fuseRaw(obj, name, label) {
    const orig = obj[name];
    obj[name] = function () {
        const h = target(arguments);
        if (h !== '127.0.0.1') throw efuse(label + ' ' + h);
        return orig.apply(this, arguments);
    };
}
fuseRaw(net, 'connect', 'net.connect'); fuseRaw(net, 'createConnection', 'net.createConnection');
fuseRaw(net.Socket.prototype, 'connect', 'socket.connect'); fuseRaw(tls, 'connect', 'tls.connect');

const ROOT = path.resolve(__dirname, '..');
const FILE = path.join(ROOT, 'server', 'cardata', 'mqtt.js');
const M = require(FILE);
const Broker = require(path.join(__dirname, 'lib', 'mqtt_broker.js'));
const VERBOSE = process.argv.indexOf('--verbose') >= 0;
const ONLY = (() => { const a = process.argv.find((x) => x.indexOf('--only=') === 0); return a ? new Set(a.slice(7).split(',').map(Number)) : null; })();
const want = (n) => !ONLY || ONLY.has(n);

/* ---------------- the lines of this check, and every other byte on stdout or stderr ---------------- */

const OUT = { mine: false, foreign: [] };
['stdout', 'stderr'].forEach((k) => {
    const orig = process[k].write;
    process[k].write = function (s) {
        if (!OUT.mine) OUT.foreign.push(k + ': ' + String(s).slice(0, 200));
        return orig.apply(this, arguments);
    };
});
function say(line) { OUT.mine = true; try { console.log(line); } finally { OUT.mine = false; } }

const show = (v) => { let s; try { s = typeof v === 'string' ? v : JSON.stringify(v); } catch (e) { s = String(v); } return String(s).slice(0, 700); };
let failed = 0, passed = 0;
function ok(cond, name, detail) {
    if (cond) { passed++; if (VERBOSE) say('ok   ' + name); }
    else { failed++; say('FAIL ' + name + (detail !== undefined ? ' -- ' + show(detail) : '')); }
    return !!cond;
}
function is(got, wanted, name) { return ok(util.isDeepStrictEqual(got, wanted), name, 'got ' + show(got) + ' want ' + show(wanted)); }
function info(s) { if (VERBOSE) say('info ' + s); }
const TMP = [];
function tmpDir() { const d = fs.mkdtempSync(path.join(os.tmpdir(), 'mqtt-check-')); TMP.push(d); return d; }
function rmAll() { TMP.forEach((d) => { try { fs.rmSync(d, { recursive: true, force: true }); } catch (e) { /* left */ } }); }
/** The run is cut short: said, the temp folders removed, exit 1. */
function bail(line) { say('FAIL ' + line); rmAll(); process.exit(1); }
let finished = false;
process.on('uncaughtException', (e) => bail('uncaught exception: ' + (e && e.stack || e)));
process.on('unhandledRejection', (e) => bail('unhandled rejection: ' + (e && e.stack || e)));
process.on('beforeExit', () => { if (!finished) bail('the event loop ran empty before the end: a promise never settled'); });

/* ---------------- small tools ---------------- */

const REAL = { setTimeout: global.setTimeout, clearTimeout: global.clearTimeout, now: Date.now };       // section 6 and 5 stand in for them
const sleep = (ms) => new Promise((r) => REAL.setTimeout(r, ms));
const clockMs = () => Number(process.hrtime.bigint() / 1000000n);
async function until(cond, ms) {
    const t0 = clockMs();
    while (clockMs() - t0 < (ms || 5000)) { if (await cond()) return true; await sleep(5); }
    return !!(await cond());
}
const hex = (s) => Buffer.from(s.replace(/\s+/g, ''), 'hex');
const asc = (s) => Buffer.from(s, 'latin1');
const sha = (b) => crypto.createHash('sha256').update(b).digest('hex');
const between = (x, lo, hi) => typeof x === 'number' && x >= lo && x <= hi;
const MIB = 1024 * 1024;
/** A length as MQTT writes it, by this check's own arithmetic. */
const lenRef = (n) => (n < 128 ? [n] : n < 16384 ? [(n % 128) | 128, n >> 7] : n < 2097152 ? [(n % 128) | 128, ((n >> 7) % 128) | 128, n >> 14] :
    [(n % 128) | 128, ((n >> 7) % 128) | 128, ((n >> 14) % 128) | 128, n >> 21]);
/** One packet from its first byte and its body. */
const pkt = (first, body) => Buffer.concat([Buffer.from([first].concat(lenRef(body.length))), body]);
/** A PUBLISH, by the broker's own writer. */
const P = (topic, payload, more) => Broker.publishBytes(topic, payload, more || {});
/** Numbers that look random and are the same in every run. */
function rnd(seed) {
    let x = (seed * 2654435761) >>> 0 || 1;
    return () => { x ^= x << 13; x >>>= 0; x ^= x >>> 17; x ^= x << 5; x >>>= 0; return x; };
}
function filler(n, seed) { const b = Buffer.allocUnsafe(n), r = rnd(seed); for (let i = 0; i < n; i++) b[i] = r() & 255; return b; }
/** The file without its comments (it has no string with a comment's marks in it). */
const strip = (src) => src.replace(/\/\*[\s\S]*?\*\//g, '').replace(/\/\/.*$/gm, '');

let gcFn;
function gc() {
    if (gcFn === undefined) {
        gcFn = typeof global.gc === 'function' ? global.gc : null;
        if (!gcFn) { try { v8.setFlagsFromString('--expose-gc'); gcFn = vm.runInNewContext('gc'); } catch (e) { gcFn = null; } }
        if (typeof gcFn !== 'function') gcFn = null;
    }
    if (gcFn) { gcFn(); gcFn(); }
    return !!gcFn;
}
function mem() { gc(); const m = process.memoryUsage(); return m.heapUsed + m.arrayBuffers; }

/* ---------------- the canaries, and one session with everything about it written down ---------------- */

const GCID = 'gcid-canary-0001', IDTOKEN = 'IDTOKEN-canary-g1-xxxxxxxx', VIN = 'WBA0CANARY0000017';
const TOPIC = GCID + '/+', CAR = GCID + '/' + VIN;
const connectHex = (ka) => Buffer.concat([hex('104a 0004 4d515454 04 c2'), Buffer.from([ka >> 8, ka & 255]), hex('0010'), asc(GCID), hex('0010'), asc(GCID),
    hex('001a'), asc(IDTOKEN)]).toString('hex');
const CONNECT_HEX = connectHex(30);
const SUBSCRIBE_HEX = Buffer.concat([hex('8217 0001 0012'), asc(TOPIC), hex('00')]).toString('hex');
const CONNACK0 = hex('20020000'), SUBACK0 = hex('9003000100');
const FAST = { connectMs: 3000, connackMs: 3000, subackMs: 3000, pongMs: 3000, closeMs: 500 };          // no test waits for these; each shortens its own
const END_KEYS = ['why', 'phase', 'connack', 'suback', 'errno', 'upMs', 'msgs', 'bytes', 'skipped', 'dropped', 'threw'];
const WHYS = new Set(['stop', 'renew', 'unauthorized', 'refused', 'closed', 'net', 'timeout', 'proto', 'flood', 'bad_arg']);
const PHASES = new Set(['connect', 'connack', 'suback', 'up']);
const HUNG = { why: 'HUNG: `done` did not resolve' }, REJECTED = { why: 'REJECTED: `done` rejected' };
const SESSIONS = [];

/**
 * A session: over a socket to broker b, or over what how.sock() gives. r: ups, msgs, order, connects, the socket, what was written to it
 * and when, whether its `close` came before `done` resolved, the End.
 */
function open(b, more, how) {
    const h = how || {};
    const r = { ups: 0, upAt: null, msgs: [], order: [], connects: 0, sock: null, closed: false, end: null, closedAtDone: null, ms: null, bytesIn: 0, chunksIn: 0,
        wrote: [], wroteAt: [], rejected: false, t0: clockMs() };
    const o = Object.assign({
        connect: () => {
            r.connects++;
            const s = h.sock ? h.sock() : b.connect();
            r.sock = s;
            if (s && typeof s.on === 'function' && typeof s.write === 'function') {
                s.on('close', () => { r.closed = true; });
                s.on('data', (d) => { r.bytesIn += d.length; r.chunksIn++; });
                const w = s.write;
                s.write = function (c) { r.wrote.push(Buffer.from(c)); r.wroteAt.push(clockMs()); return w.apply(this, arguments); };
            }
            return s;
        },
        ready: 'connect', clientId: GCID, username: GCID, password: IDTOKEN, topic: TOPIC,
        onUp: () => { r.ups++; r.upAt = clockMs(); r.order.push('up'); },
        onMessage: (t, p) => { r.msgs.push({ t, p: Buffer.from(p) }); r.order.push('msg'); }
    }, FAST, more || {});
    Object.keys(o).forEach((k) => { if (o[k] === undefined) delete o[k]; });         // `ready: undefined` in a case: not given at all
    r.s = (h.mod || M).session(o);
    r.done = r.s.done.then((e) => { r.end = e; r.closedAtDone = r.closed; r.ms = clockMs() - r.t0; return e; }, () => { r.rejected = true; return REJECTED; });
    SESSIONS.push(r);
    return r;
}
/** The End, or HUNG when `done` does not resolve (the socket is then taken away, so that the run goes on). */
async function fin(r, ms) {
    const e = await Promise.race([r.done, sleep(ms || 8000).then(() => HUNG)]);
    if (e === HUNG && r.sock && typeof r.sock.destroy === 'function') { try { r.sock.destroy(); } catch (x) { /* gone */ } }
    return e;
}
const up = (r) => until(() => r.ups > 0 || r.end !== null, 5000);
const wire = (r) => Buffer.concat(r.wrote).toString('hex');
function wellFormed(e) {
    const byte = (v) => v === null || (Number.isInteger(v) && v >= 0 && v <= 255);
    return !!e && typeof e === 'object' && util.isDeepStrictEqual(Object.keys(e), END_KEYS) && WHYS.has(e.why) && PHASES.has(e.phase) && byte(e.connack) && byte(e.suback) &&
        (e.errno === null || typeof e.errno === 'string') && ['upMs', 'msgs', 'bytes', 'skipped', 'dropped', 'threw'].every((k) => Number.isSafeInteger(e[k]) && e[k] >= 0);
}
/** The End has its eleven keys with their kinds, and these values among them. */
function endIs(e, wanted, name) {
    return ok(wellFormed(e) && Object.keys(wanted).every((k) => util.isDeepStrictEqual(e[k], wanted[k])), name, 'got ' + show(e) + ' want ' + show(wanted));
}

/**
 * One session against a broker of its own with this script. during(b, r) acts while it lives; without it the session has to end by itself.
 * -> { b, r, e, seen }, the broker stopped. how.settle: ms to wait after the end, to see that nothing comes back.
 */
async function play(script, more, during, how) {
    const b = await Broker.start();
    b.script(...[].concat(script));
    const r = open(b, more, how);
    if (during) await during(b, r);
    const e = await fin(r);
    await until(() => b.seen.open === 0, 3000);
    if (how && how.settle) await sleep(how.settle);
    await b.stop();
    return { b, r, e, seen: b.seen };
}
const stopWhenUp = async (b, r) => { await up(r); r.s.end('stop'); };

/** A socket made by hand: what was written, what was called; `closes: false`: its `close` event never comes. */
function fake(more) {
    const s = new EventEmitter();
    Object.assign(s, { wrote: [], calls: [], destroyed: false, ended: false, authorized: true, writableLength: 0, closes: true, throws: null }, more || {});
    const close = () => { if (s.closes) setImmediate(() => s.emit('close', false)); };
    s.write = (b) => { s.calls.push('write'); if (s.throws) throw s.throws; s.wrote.push(Buffer.from(b)); return true; };
    s.end = () => { s.calls.push('end'); s.ended = true; close(); };
    s.destroy = () => { s.calls.push('destroy'); if (s.destroyed) return; s.destroyed = true; close(); };
    return s;
}
/** A session over such a socket, brought up by hand. */
function fakeUp(more, sockMore) {
    const sock = fake(sockMore), r = open(null, more, { sock: () => sock });
    sock.emit('connect');
    sock.emit('data', CONNACK0);
    sock.emit('data', SUBACK0);
    return { sock, r };
}

/* ---------------- 1. the codec ---------------- */

async function checkCodec() {
    is(M.PROTO, { name: 'MQTT', level: 4 }, '1 PROTO is { name: \'MQTT\', level: 4 }');
    is(M.DEFAULTS, { keepAliveS: 30, connectMs: 20000, connackMs: 20000, subackMs: 20000, pongMs: 20000, closeMs: 5000, maxPacket: 262144, maxTopic: 256,
        perMin: 600, bytesPerMin: 8388608 }, '1 DEFAULTS: the ten names with their values');
    ok(Object.isFrozen(M.PROTO) && Object.isFrozen(M.DEFAULTS), '1 PROTO and DEFAULTS cannot be changed by a caller');
    is(Object.keys(M).sort(), ['DEFAULTS', 'DISCONNECT', 'PINGREQ', 'PROTO', 'encodeConnect', 'encodeSubscribe', 'parser', 'puback', 'session', 'tlsOptions'],
        '1 the exports are those of the interface');

    const canary = { clientId: GCID, username: GCID, password: IDTOKEN, keepAliveS: 30 };
    const c = M.encodeConnect(canary);
    is(c && c.toString('hex'), CONNECT_HEX, '1 CONNECT for the canaries, byte for byte: 10, the length, 00 04 MQTT, level 4, C2, keep-alive 30, the gcid twice, the ID token');
    const ka = (s) => { const x = M.encodeConnect(Object.assign({}, canary, { keepAliveS: s })); return x && x.toString('hex', 10, 12); };
    is([ka(300), ka(65535), ka(1), ka(0.3), ka(undefined), ka(0), ka(-4), ka(70000), ka('30'), ka(NaN)], ['012c', 'ffff', '0001', '0001', '001e', '001e', '001e', '001e', '001e', '001e'],
        '1 CONNECT\'s keep-alive: whole seconds in two bytes, a fraction is the next second, anything unusable is 30');
    const wide = M.encodeConnect({ clientId: 'ключ-é', username: 'u', password: 'p\u20ac', keepAliveS: 30 });
    is(wide && wide.toString('hex'), Buffer.concat([hex('10 20 0004 4d515454 04 c2 001e 000b'), Buffer.from('ключ-é', 'utf8'), hex('0001 75 0004 70 e282ac')]).toString('hex'),
        '1 a string\'s length is counted in bytes of UTF-8, not in characters');

    // the remaining length: 18 bytes and the password, at the edges of one, two and three length bytes
    const withLen = (n) => M.encodeConnect({ clientId: 'a', username: 'b', password: 'p'.repeat(n - 18), keepAliveS: 30 });
    const heads = [[127, '107f'], [128, '108001'], [16383, '10ff7f'], [16384, '10808001'], [65553, '10918004']].map(([n, head]) => {
        const x = withLen(n);
        return !!x && x.length === 1 + lenRef(n).length + n && x.toString('hex', 0, head.length / 2) === head && x.subarray(1, 1 + lenRef(n).length).equals(Buffer.from(lenRef(n))) &&
            x.toString('hex', 1 + lenRef(n).length, 11 + lenRef(n).length) === '00044d51545404c2001e';
    });
    is(heads, [true, true, true, true, true], '1 lengths written in one, two and three bytes: 127 is 7F, 128 is 80 01, 16383 is FF 7F, 16384 is 80 80 01');
    const big = M.encodeConnect({ clientId: 'i'.repeat(65535), username: 'u'.repeat(65535), password: 'p'.repeat(65535), keepAliveS: 30 });
    ok(!!big && big.length === 1 + 3 + 196621 && big.toString('hex', 0, 4) === '108d800c', '1 the longest CONNECT there is: three strings of 65535 bytes, a length of three bytes');

    // read: lengths of one to four bytes, by the parser
    const read = (bytes, max) => {
        const got = [];
        const p = M.parser({ maxPacket: max, onPacket: (type, flags, body) => { got.push('packet ' + type + ' ' + body.length); }, onSkip: (type, len) => { got.push('skip ' + type + ' ' + len); } });
        return { r: p.push(bytes), got, held: p.held() };
    };
    const lens = [[0, '3000'], [1, '3001'], [127, '307f'], [128, '308001'], [16383, '30ff7f'], [16384, '30808001'], [2097151, '30ffff7f'], [2097152, '3080808001']];
    is(lens.map(([n, head]) => { const x = read(Buffer.concat([hex(head), Buffer.alloc(n, 0x61)]), 4 * MIB); return x.r === null && x.held === 0 ? x.got : x; }),
        lens.map(([n]) => ['packet 3 ' + n]), '1 lengths read in one, two, three and four bytes, at each edge');
    is(read(hex('30ffffff7f'), 4 * MIB), { r: null, got: ['skip 3 268435455'], held: 0 }, '1 the longest length there is, FF FF FF 7F, is read as 268435455');
    is(read(hex('3080808080'), 4 * MIB), { r: 'proto', got: [], held: 0 }, '1 a fourth length byte that asks for a fifth is refused');

    const s = M.encodeSubscribe(1, TOPIC);
    is(s && s.toString('hex'), SUBSCRIBE_HEX, '1 SUBSCRIBE to gcid-canary-0001/+: 82, the length, packet id 1, the topic, QoS 0');
    is([M.puback(0x1234), M.puback(1), M.puback(65535), M.puback(0)].map((x) => x && x.toString('hex')), ['40021234', '40020001', '4002ffff', '40020000'], '1 PUBACK: 40 02 and the packet id');
    is([M.PINGREQ.toString('hex'), M.DISCONNECT.toString('hex')], ['c000', 'e000'], '1 PINGREQ is C0 00, DISCONNECT is E0 00');
    const nulls = [
        M.encodeConnect(Object.assign({}, canary, { clientId: '' })), M.encodeConnect(Object.assign({}, canary, { username: 'a\u0000b' })),
        M.encodeConnect(Object.assign({}, canary, { password: 'x'.repeat(65536) })), M.encodeConnect(Object.assign({}, canary, { password: 42 })), M.encodeConnect(null),
        M.encodeSubscribe(1, ''), M.encodeSubscribe(0, TOPIC), M.encodeSubscribe(65536, TOPIC), M.encodeSubscribe(1.5, TOPIC), M.encodeSubscribe('1', TOPIC), M.encodeSubscribe(1, 'ж'.repeat(32768)),
        M.puback(-1), M.puback(65536), M.puback(1.5), M.puback('7'), M.puback(undefined)
    ];
    ok(nulls.every((x) => x === null), '1 what does not fit a packet is null, never a throw and never a wrong packet', nulls.map((x) => x === null));

    // the level: PROTO alone
    const src = fs.readFileSync(FILE, 'utf8'), code = strip(src);
    const copy = path.join(tmpDir(), 'mqtt_level5.js');
    fs.writeFileSync(copy, src.replace(/level:\s*4\b/g, 'level: 5'));           // the comment's mention too: it changes nothing
    const M5 = require(copy);
    const c5 = M5.encodeConnect(canary), same = Buffer.from(c5 || []);
    if (same.length > 8) same[8] = 4;
    ok((code.match(/level:\s*4\b/g) || []).length === 1 && M5.PROTO.level === 5 && !!c5 && c5[8] === 5 && c[8] === 4 && same.equals(c),
        '1 the level stands in PROTO alone: a copy of the file with 5 there writes 5 into CONNECT, and no other byte changes', c5 && c5.toString('hex', 0, 12));
    ok((code.match(/PROTO\.level/g) || []).length === 1 && (code.match(/\bPROTO\b/g) || []).length === 4, '1 PROTO is read by encodeConnect alone: its name and its level, once each',
        [(code.match(/PROTO\.level/g) || []).length, (code.match(/\bPROTO\b/g) || []).length]);
    const x5 = await play('accept', {}, stopWhenUp, { mod: M5 });
    const x4 = await play('accept', {}, stopWhenUp);
    is([x5.seen.connects.map((v) => v.level), x4.seen.connects.map((v) => v.level)], [[5], [4]], '1 and on the wire: a session of that copy says level 5, the real one level 4');
}

/* ---------------- 2. the handshake ---------------- */

async function checkHandshake() {
    const a = await play('accept', {}, async (b, r) => { await up(r); await sleep(40); r.s.end('stop'); });
    endIs(a.e, { why: 'stop', phase: 'up', connack: 0, suback: 0, errno: null, msgs: 0, bytes: 9, skipped: 0, dropped: 0, threw: 0 }, '2 CONNACK 0, then SUBACK 0: up, and the End says so');
    is(a.seen.connects, [{ level: 4, flags: 0xC2, keepAlive: 30, clientId: GCID, username: GCID, password: IDTOKEN }],
        '2 the broker read our CONNECT: level 4, C2, keep-alive 30, the gcid as client id and user name, the ID token as password');
    is(a.seen.subscribes, [{ id: 1, topic: TOPIC, qos: 0 }], '2 one SUBSCRIBE: packet id 1, <gcid>/+, QoS 0');
    is(wire(a.r), CONNECT_HEX + SUBSCRIBE_HEX + 'e000', '2 on the wire: CONNECT, SUBSCRIBE, DISCONNECT, and not a byte more');
    ok(a.r.ups === 1 && between(a.e.upMs, 30, 3000), '2 onUp once; upMs is the time it was up', [a.r.ups, a.e.upMs]);
    is(a.seen.other, [], '2 the broker saw nothing that a client may not send');

    // every CONNACK code; the broker stays open, so the socket must be closed from our side
    const codes = [[4, 'unauthorized'], [5, 'unauthorized'], [1, 'refused'], [2, 'refused'], [3, 'refused'], [6, 'proto'], [128, 'proto'], [255, 'proto']];
    const got = await Promise.all(codes.map(([n]) => play({ connack: n, keep: true })));
    codes.forEach(([n, why], i) => {
        const x = got[i];
        endIs(x.e, { why, phase: 'connack', connack: n, suback: null, errno: null, upMs: 0, msgs: 0, bytes: 4 }, '2 CONNACK ' + n + ': ' + why + ', with the code');
        ok(x.r.ups === 0 && !x.seen.subscribes.length && wire(x.r) === CONNECT_HEX && x.r.closedAtDone === true && x.seen.open === 0 && x.seen.accepted === 1,
            '2 ... CONNACK ' + n + ': no SUBSCRIBE, nothing else written, the socket destroyed by us, `done` after its close', [x.r.ups, x.seen.subscribes.length, x.r.closedAtDone, x.seen.open]);
    });
    const shut = await play({ connack: 5 });
    endIs(shut.e, { why: 'unauthorized', phase: 'connack', connack: 5 }, '2 CONNACK 5 from a broker that closes right behind it: still unauthorized, not closed');

    // CONNACKs of another shape, and other packets in its place
    const first = [
        ['a CONNACK of three bytes', '2003000000', 'proto', null], ['a CONNACK of one byte', '200100', 'proto', null], ['a CONNACK whose first byte is 2', '20020200', 'proto', null],
        ['a CONNACK with a flag in its header', '21020000', 'proto', null], ['a SUBACK before the CONNACK', '9003000100', 'proto', null],
        ['a PUBLISH before the CONNACK', P(CAR, 'early').toString('hex'), 'proto', null], ['a PINGRESP before the CONNACK', 'd000', 'proto', null],
        ['a PUBLISH over the cap before the CONNACK', '30ffffff7f', 'proto', null]
    ];
    const firstGot = await Promise.all(first.map((f) => play({ raw: hex(f[1]), at: 'connect' })));
    first.forEach((f, i) => {
        const x = firstGot[i];
        endIs(x.e, { why: f[2], phase: 'connack', connack: f[3], suback: null, msgs: 0, skipped: 0 }, '2 ' + f[0] + ': proto');
        ok(x.r.ups === 0 && !x.r.msgs.length && wire(x.r) === CONNECT_HEX && x.seen.open === 0, '2 ... ' + f[0] + ': nothing delivered, nothing answered, the socket destroyed', [x.r.ups, x.r.msgs.length, x.seen.open]);
    });
    const present = await play({ raw: hex('20020100'), at: 'connect' }, {}, stopWhenUp);
    endIs(present.e, { why: 'stop', phase: 'up', connack: 0, suback: 0 }, '2 a CONNACK that says «session present»: taken, the session goes on');
    const second = await play({ raw: CONNACK0, at: 'subscribe' });
    endIs(second.e, { why: 'proto', phase: 'suback', connack: 0, suback: null }, '2 a second CONNACK in the place of the SUBACK: proto');
    const third = await play({ raw: CONNACK0 });
    endIs(third.e, { why: 'proto', phase: 'up', connack: 0, suback: 0 }, '2 a second CONNACK when up: proto');
    ok(third.r.ups === 1 && third.seen.open === 0, '2 ... onUp had come once before it, the socket destroyed');

    // none at all
    const silent = await play('silent', { connackMs: 300, connectMs: 5000, subackMs: 5000 }, null, { settle: 350 });
    endIs(silent.e, { why: 'timeout', phase: 'connack', connack: null, suback: null, errno: null, bytes: 0 }, '2 no CONNACK: timeout in phase connack');
    ok(between(silent.r.ms, 285, 2800) && wire(silent.r) === CONNECT_HEX && silent.seen.pings === 0 && silent.r.closedAtDone === true,
        '2 ... after connackMs and not before; only CONNECT was written; `done` after the socket\'s close', [silent.r.ms, silent.seen.pings]);
    ok(silent.seen.accepted === 1 && silent.r.connects === 1, '2 ... and nothing connects again afterwards', [silent.seen.accepted, silent.r.connects]);

    // SUBACK
    const subs = await Promise.all([0, 1, 2].map((n) => play({ suback: n }, {}, stopWhenUp)));
    [0, 1, 2].forEach((n, i) => {
        endIs(subs[i].e, { why: 'stop', phase: 'up', connack: 0, suback: n }, '2 SUBACK ' + n + ': up');
        ok(subs[i].r.ups === 1, '2 ... SUBACK ' + n + ': onUp once');
    });
    const refused = await play({ suback: 0x80 });
    endIs(refused.e, { why: 'refused', phase: 'suback', connack: 0, suback: 128, upMs: 0 }, '2 SUBACK 0x80: refused, suback 128');
    ok(refused.r.ups === 0 && refused.r.closedAtDone === true && refused.seen.open === 0 && wire(refused.r) === CONNECT_HEX + SUBSCRIBE_HEX,
        '2 ... no onUp, the socket destroyed by us (the broker left it open), nothing written after SUBSCRIBE');
    const noSub = await play('no_suback', { subackMs: 350, connectMs: 5000, connackMs: 5000 });
    endIs(noSub.e, { why: 'timeout', phase: 'suback', connack: 0, suback: null }, '2 no SUBACK: timeout in phase suback');
    ok(between(noSub.r.ms, 335, 2850) && noSub.r.ups === 0, '2 ... after subackMs and not before', noSub.r.ms);
    const shapes = [
        ['a SUBACK for another packet id', '9003000200', null], ['a SUBACK with return code 3', '9003000103', 3], ['a SUBACK of two bytes', '90020001', null],
        ['a SUBACK with two return codes', '900400010000', null], ['a SUBACK with a flag in its header', '9103000100', null]
    ];
    const shapesGot = await Promise.all(shapes.map((f) => play({ raw: hex(f[1]), at: 'subscribe' })));
    shapes.forEach((f, i) => {
        endIs(shapesGot[i].e, { why: 'proto', phase: 'suback', connack: 0, suback: f[2] }, '2 ' + f[0] + ': proto');
        ok(shapesGot[i].r.ups === 0 && shapesGot[i].seen.open === 0, '2 ... ' + f[0] + ': never up, the socket destroyed');
    });
    const twice = await play({ raw: SUBACK0 });
    endIs(twice.e, { why: 'proto', phase: 'up', suback: 0 }, '2 a second SUBACK when up: proto');
    ok(twice.r.ups === 1, '2 ... and onUp was not called a second time');

    // the ready event
    const never = await play('accept', { ready: undefined, connectMs: 250, connackMs: 5000, subackMs: 5000 });
    endIs(never.e, { why: 'timeout', phase: 'connect', connack: null, suback: null, bytes: 0 }, '2 the ready event (secureConnect when none is named) does not come: timeout in phase connect');
    ok(between(never.r.ms, 235, 2750) && never.r.wrote.length === 0 && never.seen.accepted === 1 && !never.seen.connects.length && never.r.closedAtDone === true,
        '2 ... after connectMs and not before; not a byte was written to a socket that is not ready', [never.r.ms, never.r.wrote.length, never.seen.connects.length]);
    const early = fake(), er = open(null, {}, { sock: () => early });
    early.emit('data', CONNACK0);
    endIs(await fin(er), { why: 'proto', phase: 'connect' }, '2 a CONNACK before the ready event, before our CONNECT: proto');
    ok(early.wrote.length === 0 && early.destroyed, '2 ... nothing written, the socket destroyed');
    const early2 = fake(), er2 = open(null, {}, { sock: () => early2 });
    early2.emit('data', P(CAR, 'too early'));
    endIs(await fin(er2), { why: 'proto', phase: 'connect', msgs: 0 }, '2 a PUBLISH before the ready event: proto');
    ok(er2.msgs.length === 0 && early2.wrote.length === 0 && early2.destroyed, '2 ... not delivered, nothing written, the socket destroyed');
}

/* ---------------- 3. messages ---------------- */

async function checkMessages() {
    {
        const b = await Broker.start(), r = open(b);
        await up(r);
        const all = Buffer.from(Array.from({ length: 256 }, (v, i) => i));
        await b.publish(CAR, all);
        await until(() => r.msgs.length === 1);
        ok(r.msgs.length === 1 && r.msgs[0].t === CAR && r.msgs[0].p.equals(all), '3 a PUBLISH of QoS 0: the topic as a string, the payload byte for byte');
        await b.publish(CAR, 'q1', { qos: 1, id: 0x1234 });
        await until(() => b.seen.pubacks === 1);
        ok(r.msgs.length === 2 && r.msgs[1].p.toString() === 'q1' && util.isDeepStrictEqual(b.seen.acked, [0x1234]) && wire(r).endsWith('40021234'),
            '3 a PUBLISH of QoS 1: delivered, and the broker saw the PUBACK with its packet id', [r.msgs.length, b.seen.acked]);
        await b.publish(CAR, 'flags', { retain: true, dup: true });
        await b.publish(CAR, 'flags1', { retain: true, dup: true, qos: 1, id: 65535 });
        await until(() => b.seen.pubacks === 2);
        ok(r.msgs.length === 4 && r.msgs[2].p.toString() === 'flags' && r.msgs[3].p.toString() === 'flags1' && b.seen.acked[1] === 65535, '3 RETAIN and DUP set: delivered like any other, QoS 1 acknowledged');
        await b.publish(CAR, Buffer.alloc(0));
        await b.publish('t/' + 'x'.repeat(254), 'long topic');
        await b.publish(GCID + '/машина', 'utf8');
        await until(() => r.msgs.length === 7);
        ok(r.msgs.length === 7 && r.msgs[4].t === CAR && r.msgs[4].p.length === 0, '3 an empty payload: delivered, a Buffer of no bytes');
        ok(r.msgs.length === 7 && r.msgs[5].t.length === 256 && r.msgs[5].p.toString() === 'long topic', '3 a topic of 256 bytes: delivered');
        ok(r.msgs.length === 7 && r.msgs[6].t === GCID + '/машина', '3 a topic in UTF-8: the same string');
        await sleep(30);
        r.s.end('stop');
        const e = await fin(r);
        endIs(e, { why: 'stop', phase: 'up', msgs: 7, skipped: 0, dropped: 0, threw: 0 }, '3 the End counts the seven');
        ok(b.seen.pubacks === 2 && r.ups === 1, '3 ... two PUBACKs for the two of QoS 1, none for the others', b.seen.pubacks);
        is(b.seen.other, [], '3 ... and nothing else was sent to the broker');
        await b.stop();
    }
    {   // before the SUBACK
        const x = await play({ raw: Buffer.concat([P(CAR, 'early'), P(CAR, 'early1', { qos: 1, id: 9 }), SUBACK0]), at: 'subscribe' }, {}, async (b, r) => { await up(r); await sleep(30); r.s.end('stop'); });
        is(x.r.order, ['msg', 'msg', 'up'], '3 a PUBLISH that comes before the SUBACK is delivered, before onUp');
        endIs(x.e, { why: 'stop', phase: 'up', msgs: 2 }, '3 ... and counted');
        is(x.seen.acked, [9], '3 ... one of QoS 1 there is acknowledged too');
    }
    {   // exactly maxPacket, and one byte more
        const b = await Broker.start(), r = open(b);
        await up(r);
        const fits = filler(M.DEFAULTS.maxPacket - 2 - Buffer.byteLength(CAR), 7), over = filler(fits.length + 1, 8);
        await b.publish(CAR, fits);
        await until(() => r.msgs.length === 1, 8000);
        ok(2 + Buffer.byteLength(CAR) + fits.length === 262144 && r.msgs.length === 1 && r.msgs[0].p.length === fits.length && sha(r.msgs[0].p) === sha(fits),
            '3 a PUBLISH of exactly maxPacket (262144 bytes behind its header): delivered whole');
        await b.publish(CAR, over);
        await b.publish(CAR, 'after');
        await until(() => r.msgs.length === 2, 8000);
        ok(r.msgs.length === 2 && r.msgs[1].p.toString() === 'after', '3 one byte more: not delivered, and the next message still arrives', r.msgs.map((m) => m.p.length));
        r.s.end('stop');
        endIs(await fin(r), { why: 'stop', msgs: 2, skipped: 1, dropped: 0 }, '3 ... counted in `skipped`, the session alive');
        await b.stop();
        // nothing of it is kept: the parser with the same numbers
        const skips = [];
        let most = 0, packets = 0;
        const p = M.parser({ maxPacket: 262144, onPacket: () => { packets++; }, onSkip: (type, len) => { skips.push([type, len]); } });
        const bytes = Buffer.concat([P(CAR, over), P(CAR, 'after')]);
        for (let i = 0; i < bytes.length; i += 8192) { p.push(bytes.subarray(i, i + 8192)); most = Math.max(most, p.held()); }
        ok(util.isDeepStrictEqual(skips, [[3, 262145]]) && packets === 1 && most <= 5 && p.held() === 0, '3 ... and while it is counted off the parser holds nothing of it', [skips, packets, most]);
    }
    {   // what a PUBLISH may not be
        const bad = [
            ['a topic of 257 bytes', P('t/' + 'x'.repeat(255), 'x'), {}], ['a topic longer than its packet', hex('3004 0009 6162'), {}], ['a PUBLISH of one byte', hex('3001 00'), {}],
            ['a PUBLISH of no bytes', hex('3000'), {}], ['QoS 1 without a packet id', hex('3205 0003 616263'), {}], ['QoS 1 with half a packet id', hex('3206 0003 616263 00'), {}],
            ['a PUBLISH of QoS 2', hex('3407 0001 61 0001 6869'), {}], ['a PUBLISH with both QoS bits', hex('3607 0001 61 0001 6869'), {}],
            ['a topic of 5 bytes with maxTopic 4', P('abcde', 'x'), { maxTopic: 4 }]
        ];
        const got = await Promise.all(bad.map((f) => play({ raw: f[1] }, f[2])));
        bad.forEach((f, i) => {
            endIs(got[i].e, { why: 'proto', phase: 'up', msgs: 0, skipped: 0 }, '3 ' + f[0] + ': proto');
            ok(!got[i].r.msgs.length && got[i].seen.open === 0 && got[i].seen.pubacks === 0, '3 ... ' + f[0] + ': nothing delivered, nothing acknowledged, the socket destroyed');
        });
        const fine = await play({ raw: P('abcd', 'x') }, { maxTopic: 4 }, async (b, r) => { await until(() => r.msgs.length === 1 || r.end); r.s.end('stop'); });
        endIs(fine.e, { why: 'stop', msgs: 1 }, '3 a topic of 4 bytes with maxTopic 4: delivered');
    }
    {   // a throw in onMessage
        const b = await Broker.start();
        let n = 0;
        const r = open(b, { onMessage: () => { n++; if (n !== 2) throw new Error('the consumer threw'); } });
        await up(r);
        await b.publish(CAR, 'one');
        await b.publish(CAR, 'two');
        await b.publish(CAR, 'three', { qos: 1, id: 77 });
        await until(() => b.seen.pubacks === 1);
        r.s.end('stop');
        endIs(await fin(r), { why: 'stop', phase: 'up', msgs: 3, threw: 2 }, '3 a throw in onMessage: caught and counted, the session alive, the next message arrives');
        is(b.seen.acked, [77], '3 ... and a message of QoS 1 whose onMessage threw is acknowledged all the same');
        await b.stop();
        const later = await play('accept', { onUp: async () => { throw new Error('the consumer rejected'); }, onMessage: async () => { throw new Error('the consumer rejected'); } },
            async (bb, rr) => { await until(() => bb.seen.subscribes.length === 1); await bb.publish(CAR, 'x', { qos: 1, id: 6 }); await until(() => bb.seen.pubacks === 1); await sleep(20); rr.s.end('stop'); });
        endIs(later.e, { why: 'stop', phase: 'up', msgs: 1, threw: 2 }, '3 callbacks that give back a promise which rejects: caught and counted too, nothing is left unhandled');
        const none = await play('accept', { onMessage: 'not a function' }, async (bb, rr) => { await up(rr); await bb.publish(CAR, 'x'); await bb.publish(CAR, 'y', { qos: 1, id: 3 }); await until(() => bb.seen.pubacks === 1); rr.s.end('stop'); });
        endIs(none.e, { why: 'stop', msgs: 2, threw: 0 }, '3 without an onMessage the messages are counted (and acknowledged) all the same');
    }
    {   // end() inside onMessage
        const b = await Broker.start();
        const seenIn = [];
        const r = open(b, { onMessage: (t, p) => { seenIn.push(p.toString()); r.s.end('stop'); } });
        await up(r);
        await b.write(Buffer.concat([P(CAR, 'first', { qos: 1, id: 5 }), P(CAR, 'second')]));
        const e = await fin(r);
        endIs(e, { why: 'stop', phase: 'up', msgs: 1 }, '3 end() inside onMessage: the session ends there');
        ok(util.isDeepStrictEqual(seenIn, ['first']) && wire(r) === CONNECT_HEX + SUBSCRIBE_HEX + 'e000' && b.seen.pubacks === 0,
            '3 ... the packet behind it in the same chunk is not delivered, and no PUBACK follows the DISCONNECT', [seenIn, wire(r).slice(-12)]);
        await b.stop();
    }
    {   // the order, and our own bytes that nobody reads
        const at = [];
        const { sock, r } = fakeUp({ onMessage: () => { at.push(sock.wrote.length); } });
        sock.emit('data', P(CAR, 'a', { qos: 1, id: 0x0102 }));
        ok(util.isDeepStrictEqual(at, [2]) && sock.wrote.length === 3 && sock.wrote[2].toString('hex') === '40020102', '3 QoS 1: onMessage first, then the PUBACK', [at, sock.wrote.length]);
        sock.writableLength = 65537;
        sock.emit('data', P(CAR, 'b', { qos: 1, id: 0x0103 }));
        ok(at.length === 2 && sock.wrote.length === 3, '3 more than 64 KiB of our own bytes wait in the socket: the message is delivered, no PUBACK is added to them', [at.length, sock.wrote.length]);
        sock.writableLength = 65536;
        sock.emit('data', P(CAR, 'c', { qos: 1, id: 0x0104 }));
        ok(at.length === 3 && sock.wrote.length === 4 && sock.wrote[3].toString('hex') === '40020104', '3 ... at 64 KiB and under it the PUBACK is written again');
        sock.writableLength = 0;
        sock.emit('data', P(CAR, 'd', { qos: 1, id: 0 }));
        ok(sock.wrote.length === 5 && sock.wrote[4].toString('hex') === '40020000', '3 a packet id of 0 is acknowledged as it came');
        r.s.end('stop');
        endIs(await fin(r), { why: 'stop', msgs: 4 }, '3 ... the four were delivered');
        const bare = fakeUp({});
        bare.sock.emit('data', P('', 'no topic'));
        ok(bare.r.msgs.length === 1 && bare.r.msgs[0].t === '' && bare.r.msgs[0].p.toString() === 'no topic', '3 a topic of no bytes is delivered as it came: it is the caller who knows its topics');
        bare.r.s.end('stop');
        await fin(bare.r);
    }
    {   // over the cap: in `skipped` alone
        const { sock, r } = fakeUp({ maxPacket: 50, perMin: 2 });
        sock.emit('data', P(CAR, Buffer.alloc(60), { qos: 1, id: 31 }));
        ['one', 'two', 'three'].forEach((w) => sock.emit('data', P('t', w)));
        r.s.end('stop');
        endIs(await fin(r), { why: 'stop', msgs: 2, skipped: 1, dropped: 1 }, '3 a PUBLISH over the cap is counted in `skipped` alone: it uses up none of the minute\'s perMin');
        ok(!sock.wrote.some((w) => w[0] === 0x40), '3 ... and at QoS 1 it is not acknowledged: its packet id is never read');
    }
    if (!gc()) say('skip 3 this Node gives no gc(): the memory during a skipped PUBLISH was not measured');
    else {
        const { sock, r } = fakeUp({ maxPacket: 1000, bytesPerMin: 1 << 30 });
        const m0 = mem();
        sock.emit('data', Buffer.from([0x30].concat(lenRef(8 * MIB))));
        for (let i = 0; i < 64; i++) sock.emit('data', Buffer.alloc(65536, 0x70));
        const m1 = mem();
        for (let i = 0; i < 64; i++) sock.emit('data', Buffer.alloc(65536, 0x70));
        sock.emit('data', P(CAR, 'next'));
        r.s.end('stop');
        const e = await fin(r);
        info('3 half of an 8 MiB PUBLISH over the cap: ' + Math.round((m1 - m0) / 1024) + ' KiB more in use');
        ok(m1 - m0 < MIB, '3 half of a PUBLISH of 8 MiB over the cap went by: the memory in use did not grow with it (nothing of it is kept)', Math.round((m1 - m0) / 1024) + ' KiB');
        endIs(e, { why: 'stop', msgs: 1, skipped: 1, bytes: 9 + 5 + 8 * MIB + P(CAR, 'next').length }, '3 ... counted off to its last byte: the message behind it is delivered');
    }
}

/* ---------------- 4. pieces and garbage ---------------- */

/** bytes through a parser in pieces of these sizes (what is left: in one piece). -> what it called, said and held. */
function feed(bytes, cuts, max) {
    const got = [];
    let most = 0, result = null, threw = null, at = 0;
    const p = M.parser({ maxPacket: max, onPacket: (type, flags, body) => { got.push('packet ' + type + ' ' + flags + ' ' + body.length + ' ' + sha(body).slice(0, 16)); }, onSkip: (type, len) => { got.push('skip ' + type + ' ' + len); } });
    let k = 0;
    try {
        while (at < bytes.length && result === null) {
            const n = k < cuts.length ? cuts[k++] : bytes.length - at;
            result = p.push(bytes.subarray(at, at + n));
            at += n;
            most = Math.max(most, p.held());
        }
    } catch (e) { threw = String(e && e.message); }
    return { got, result, threw, most, held: p.held() };
}
const cutsOf = (seed, total, widest) => { const r = rnd(seed), out = []; for (let n = 0; n < total;) { const k = 1 + r() % widest; out.push(k); n += k; } return out; };
const ones = (n) => new Array(n).fill(1);

async function checkPieces() {
    // a stream of everything a broker may send, by this check's own writer
    const parts = [[0x20, hex('0000')], [0x90, hex('000100')], [0x30, Buffer.concat([hex('0003'), asc('a/b'), asc('one')])], [0x30, Buffer.concat([hex('0003'), asc('a/b')])],
        [0x31, Buffer.concat([hex('0001'), asc('t'), filler(70000, 3)])], [0xd0, Buffer.alloc(0)], [0x32, Buffer.concat([hex('0003'), asc('a/b'), hex('0007'), asc('q1')])],
        [0x3b, Buffer.concat([hex('0003'), asc('a/b'), hex('ffff'), filler(300, 4)])], [0x30, Buffer.concat([hex('0002'), asc('zz'), filler(4000, 5)])], [0x30, Buffer.concat([hex('0001'), asc('k'), filler(127, 6)])]];
    const stream = Buffer.concat(parts.map((x) => pkt(x[0], x[1])));
    const wantList = parts.map((x) => (x[0] >> 4 === 3 && x[1].length > 4096 ? 'skip 3 ' + x[1].length : 'packet ' + (x[0] >> 4) + ' ' + (x[0] & 15) + ' ' + x[1].length + ' ' + sha(x[1]).slice(0, 16)));
    const whole = feed(stream, [], 4096);
    is(whole, { got: wantList, result: null, threw: null, most: 0, held: 0 }, '4 several packets in one chunk: each is framed, the ones over the cap are counted off');
    const byByte = feed(stream, ones(stream.length), 4096);
    ok(util.isDeepStrictEqual(byByte.got, wantList) && byByte.result === null && byByte.held === 0, '4 the same bytes one at a time: the same packets', byByte.got.length);
    const cut = [3, 7, 64, 200, 1000].map((w, i) => feed(stream, cutsOf(100 + i, stream.length, w), 4096));
    ok(cut.every((x) => util.isDeepStrictEqual(x.got, wantList) && x.result === null && x.held === 0 && x.threw === null), '4 the same bytes cut at random, five ways: the same packets');
    ok([whole, byByte].concat(cut).every((x) => x.most <= 4096 + 5) && byByte.most >= 4000, '4 never more than one packet held: maxPacket + 5 bytes at most', [byByte.most].concat(cut.map((x) => x.most)));

    // one packet of exactly the default cap, a byte at a time
    const full = pkt(0x30, Buffer.concat([hex('0001'), asc('t'), filler(262144 - 3, 9)]));
    const slow = feed(full, ones(full.length), 262144);
    ok(slow.got.length === 1 && slow.got[0] === 'packet 3 0 262144 ' + sha(full.subarray(4)).slice(0, 16) && slow.most <= 262144 + 5 && slow.most >= 262144 && slow.held === 0,
        '4 a packet of maxPacket in 262148 pieces of one byte: whole, and held() never above maxPacket + 5', [slow.got, slow.most]);
    const four = pkt(0x30, Buffer.concat([hex('0001'), asc('t'), filler(3 * MIB, 10)]));
    const wide = feed(four, cutsOf(11, four.length, 65536), 4 * MIB);
    ok(wide.got.length === 1 && wide.got[0] === 'packet 3 0 ' + (3 * MIB + 3) + ' ' + sha(four.subarray(5)).slice(0, 16) && wide.most <= 3 * MIB + 3 + 5, '4 a packet with a length of four bytes, in pieces: whole', wide.got);

    // the cap of a parser that is given none
    {
        const skips = [];
        let n = 0;
        const p = M.parser({ onPacket: () => { n++; }, onSkip: (type, len) => { skips.push(len); } });
        p.push(pkt(0x30, Buffer.alloc(262144)));
        p.push(pkt(0x30, Buffer.alloc(262145)));
        const q = M.parser({ maxPacket: 'big', onSkip: (type, len) => { skips.push(len); } });
        q.push(hex('30 81 80 10'));
        is([n, skips], [1, [262145, 262145]], '4 a parser that is given no cap, or one that is no number, has the default: 262144 bytes');
    }

    // every first byte there is
    const firsts = [];
    for (let v = 0; v < 256; v++) { const p = M.parser({ maxPacket: 100 }); if (p.push(Buffer.from([v])) === null) firsts.push(v); }
    is(firsts, [0x20, 0x30, 0x31, 0x32, 0x33, 0x38, 0x39, 0x3a, 0x3b, 0x90, 0xd0], '4 of the 256 first bytes eleven are taken: CONNACK, SUBACK, PINGRESP without a flag, PUBLISH of QoS 0 and 1');
    const refusedAt = (h) => { const p = M.parser({ maxPacket: 100 }); let i = 0; const b = hex(h); while (i < b.length && p.push(b.subarray(i, i + 1)) === null) i++; return i < b.length ? i + 1 : 0; };
    is([refusedAt('3080808080 01'), refusedAt('2011'), refusedAt('907f'), refusedAt('d011'), refusedAt('d0 80 01'), refusedAt('2010' + '00'.repeat(16)), refusedAt('30 ff ff ff 7f')], [5, 2, 2, 2, 3, 0, 0],
        '4 a fifth length byte is refused at its fourth; a packet that is no PUBLISH is refused at its length when that is over 16; 16 is framed');
    {
        const calls = [];
        const p = M.parser({ maxPacket: 100, onPacket: (type) => { calls.push(type); } });
        const r1 = p.push(hex('d000 f0 d000')), r2 = p.push(hex('d000')), r3 = p.push(Buffer.alloc(0));
        is([r1, r2, r3, calls, p.held()], ['proto', 'proto', 'proto', [13], 0], '4 after a refusal the parser reads nothing more: every push says proto, nothing is held');
        const q = M.parser({ maxPacket: 100, onPacket: () => 'proto' }), s = M.parser({ maxPacket: 100, onPacket: (type) => { calls.push('s' + type); return true; } });
        is([q.push(hex('d000d000')), q.push(hex('d000')), s.push(hex('d000d000')), s.push(hex('d000')), calls], ['proto', 'proto', null, null, [13, 's13']],
            '4 a callback that says proto makes push say proto; one that says stop ends the reading without a verdict');
        const t = M.parser({ maxPacket: 100 });
        is([t.push('d000'), t.push(hex('d000')), M.parser({ maxPacket: 100 }).push([0xd0, 0]), M.parser({ maxPacket: 100 }).push(new Uint8Array([0xd0, 0]))], ['proto', 'proto', 'proto', 'proto'],
            '4 a chunk that is no Buffer (a string of a socket with an encoding, a list, a plain byte array) is refused');
        const u = M.parser({ maxPacket: 10, onSkip: () => 'proto' }), u2 = M.parser({ maxPacket: 10, onSkip: () => 'stop', onPacket: (type) => { calls.push('u' + type); } });
        is([u.push(hex('300b')), u.held(), u2.push(hex('300b')), u2.push(Buffer.concat([Buffer.alloc(11), hex('d000')])), calls.filter((v) => v === 'u13')], ['proto', 0, null, null, []], '4 onSkip can refuse and can stop too');
        const cutP = M.parser({ maxPacket: 100, onPacket: () => 'proto' }), cutS = M.parser({ maxPacket: 100, onPacket: (type) => { calls.push('c' + type); return 'stop'; } });
        is([cutP.push(hex('3003 00')), cutP.push(hex('01 61 d000')), cutP.push(hex('d000')), cutS.push(hex('3003 00')), cutS.push(hex('01 61 d000')), calls.filter((v) => v[0] === 'c')], [null, 'proto', 'proto', null, null, ['c3']],
            '4 the same for a packet that came in two pieces: the verdict counts, and what stands behind it in the chunk is not read');
    }

    // streams with one byte spoilt, and plain noise: however they are cut, the same end
    let agree = 0, proto = 0, most = 0, threw = 0;
    for (let seed = 1; seed <= 300; seed++) {
        const r = rnd(seed), list = [];
        for (let k = 0; k < 12; k++) {
            const kind = r() % 6;
            if (kind === 0) list.push(pkt(0x20, hex('0000')));
            else if (kind === 1) list.push(pkt(0xd0, Buffer.alloc(0)));
            else { const tl = r() % 20, q = r() % 2; list.push(pkt(0x30 | (q << 1) | (r() % 2) | ((r() % 2) << 3), Buffer.concat([Buffer.from([0, tl]), filler(tl, r()), q ? hex('0001') : Buffer.alloc(0), filler(r() % 3000, r())]))); }
        }
        const bytes = seed % 3 === 0 ? filler(2000, seed) : Buffer.concat(list);
        if (seed % 3 === 1) bytes[r() % bytes.length] ^= 1 << (r() % 8);
        const a = feed(bytes, [], 2048), b = feed(bytes, ones(bytes.length), 2048), c = feed(bytes, cutsOf(seed, bytes.length, 50), 2048);
        if (util.isDeepStrictEqual(a.got, b.got) && util.isDeepStrictEqual(a.got, c.got) && a.result === b.result && a.result === c.result) agree++;
        if (a.result === 'proto') proto++;
        if (a.threw || b.threw || c.threw) threw++;
        most = Math.max(most, a.most, b.most, c.most);
    }
    ok(agree === 300 && threw === 0 && most <= 2048 + 5 && proto >= 60 && proto < 240, '4 300 streams, a third of them noise and a third with one bit turned: whole, by the byte and cut at random give the same packets and the same end; nothing throws',
        { agree, proto, most, threw });

    // through a session
    {
        const b = await Broker.start(), r = open(b);
        await up(r);
        const body = filler(1500, 21);
        await b.publish(CAR, body);
        await until(() => r.msgs.length === 1);
        const before = r.chunksIn;
        await b.publish(CAR, body, { chunk: 1 });
        await until(() => r.msgs.length === 2);
        const pieces = r.chunksIn - before;
        await b.publish(CAR, body, { chunk: 7, qos: 1, id: 4242 });
        await b.write(Buffer.concat([P(CAR, 'x1'), P(CAR, 'x2'), P(CAR, 'x3')]));
        await until(() => r.msgs.length === 6 && b.seen.pubacks === 1, 15000);
        ok(r.msgs.length === 6 && r.msgs.slice(0, 3).every((m) => m.t === CAR && m.p.equals(body)), '4 a message sent byte by byte, and one in pieces of seven, arrive as the same sent in one piece');
        ok(pieces >= 300, '4 ... and it did come in pieces: the socket gave those 1539 bytes in hundreds of chunks', pieces);
        ok(util.isDeepStrictEqual(b.seen.acked, [4242]) && util.isDeepStrictEqual(r.msgs.slice(3).map((m) => m.p.toString()), ['x1', 'x2', 'x3']), '4 ... acknowledged once; three packets in one write arrive as three, in order');
        r.s.end('stop');
        endIs(await fin(r), { why: 'stop', msgs: 6 }, '4 ... and the session is alive to its end');
        await b.stop();
    }
    {   // the handshake in pieces, and all of it in one
        const s1 = fake(), r1 = open(null, {}, { sock: () => s1 });
        s1.emit('connect');
        Buffer.concat([CONNACK0, SUBACK0, P(CAR, 'm')]).forEach((v) => s1.emit('data', Buffer.from([v])));
        ok(r1.ups === 1 && r1.msgs.length === 1 && s1.wrote.length === 2, '4 CONNACK, SUBACK and a PUBLISH a byte at a time: up, delivered', [r1.ups, r1.msgs.length]);
        r1.s.end('stop');
        await fin(r1);
        const s2 = fake(), r2 = open(null, {}, { sock: () => s2 });
        s2.emit('connect');
        s2.emit('data', Buffer.concat([CONNACK0, SUBACK0, P(CAR, 'm'), P(CAR, 'n')]));
        ok(r2.ups === 1 && util.isDeepStrictEqual(r2.order, ['up', 'msg', 'msg']) && s2.wrote.length === 2 && s2.wrote[1].toString('hex') === SUBSCRIBE_HEX, '4 all of them in one chunk: SUBSCRIBE is written at the CONNACK, then up, then the messages', r2.order);
        r2.s.end('stop');
        await fin(r2);
    }
    const cutIn = await play('close_in_packet');
    endIs(cutIn.e, { why: 'closed', phase: 'up', connack: 0, suback: 0, errno: null, msgs: 0 }, '4 the broker closes in the middle of a packet: closed');
    ok(cutIn.e.bytes > 9 && cutIn.r.msgs.length === 0 && cutIn.r.closedAtDone === true, '4 ... the half that came is counted in bytes and delivered to nobody', cutIn.e.bytes);
    const cutAck = await play({ raw: hex('200200'), at: 'connect' }, {}, async (b, r) => { await until(() => r.bytesIn === 3); b.drop(); });
    endIs(cutAck.e, { why: 'closed', phase: 'connack', connack: null, bytes: 3 }, '4 the broker closes in the middle of the CONNACK: closed, in phase connack');

    // garbage through a session: every packet type a broker may not send, flags, lengths, noise
    const junk = [['a fifth length byte', '3080808080 01'], ['packet type 0', '0000'], ['packet type 15', 'f000'], ['CONNECT', '1000'], ['PUBACK', '40020001'], ['PUBREC', '50020001'], ['PUBREL', '62020001'],
        ['PUBCOMP', '70020001'], ['SUBSCRIBE', '8200'], ['UNSUBSCRIBE', 'a200'], ['UNSUBACK', 'b0020001'], ['PINGREQ', 'c000'], ['DISCONNECT', 'e000'], ['a PINGRESP with a flag', 'd100'],
        ['a PINGRESP with a body', 'd00100'], ['a packet that is no PUBLISH of 17 bytes', 'd011' + '00'.repeat(17)], ['a CONNACK of 100000 bytes by its length', '20a08d06'],
        ['random bytes (1)', filler(64, 31).toString('hex')], ['random bytes (2)', filler(64, 32).toString('hex')], ['random bytes (3)', filler(64, 33).toString('hex')]];
    const junkGot = await Promise.all(junk.map((f) => play({ raw: hex(f[1]) })));
    junk.forEach((f, i) => {
        endIs(junkGot[i].e, { why: 'proto', phase: 'up', connack: 0, suback: 0, errno: null, msgs: 0 }, '4 ' + f[0] + ' from the broker: proto');
        ok(junkGot[i].seen.open === 0 && junkGot[i].r.closedAtDone === true && wire(junkGot[i].r) === CONNECT_HEX + SUBSCRIBE_HEX, '4 ... ' + f[0] + ': the socket destroyed, nothing answered');
    });
}

/* ---------------- 5. a flood ---------------- */

async function checkFlood() {
    {   // the 601st of a minute, with nothing but the defaults
        const b = await Broker.start();
        let n = 0;
        const r = open(b, { onMessage: () => { n++; } });
        await up(r);
        const sent = await b.flood(601, 10);
        await until(() => r.bytesIn >= 9 + sent);
        await b.publish(CAR, 'one more');
        await until(() => r.bytesIn > 9 + sent);
        r.s.end('stop');
        endIs(await fin(r), { why: 'stop', phase: 'up', msgs: 600, dropped: 2, skipped: 0 }, '5 the 601st PUBLISH of a minute is not delivered and is counted in `dropped`, and so is the 602nd');
        ok(n === 600, '5 ... onMessage was called 600 times', n);
        await b.stop();
    }
    {   // the minute, by a clock that this check holds
        const T = 1800000000000;
        let clock = T;
        Date.now = () => clock;
        try {
            const { sock, r } = fakeUp({ perMin: 5 });
            const send = (k, more) => { for (let i = 0; i < k; i++) sock.emit('data', P(CAR, 'm', more)); return r.msgs.length; };
            const a = send(5), b2 = send(3);
            clock = T + 59999;
            const c = send(1);
            clock = T + 60000;
            const d = send(6);
            clock = T + 60000 + 59999;
            const e2 = send(1);
            clock = T + 30000;                                  // the clock was set back
            const f = send(2);
            clock = T + 30000 + 60000;
            const g = send(1, { qos: 1, id: 21 });
            const g2 = send(5, { qos: 1, id: 22 });
            is([a, b2, c, d, e2, f, g, g2], [5, 5, 5, 10, 10, 12, 13, 17], '5 perMin: the minute is 60 s from its first packet, the next one starts with a new count; a clock set back starts one too');
            ok(sock.wrote.filter((w) => w[0] === 0x40).length === 6, '5 a PUBLISH of QoS 1 over the rate is not delivered, but acknowledged', sock.wrote.length);
            clock = T + 90000 + 123456;
            r.s.end('stop');
            endIs(await fin(r), { why: 'stop', msgs: 17, dropped: 3 + 1 + 1 + 1 + 1, upMs: 90000 + 123456 }, '5 ... `dropped` counts each; upMs is the clock\'s time between the SUBACK and the end');
            // bytes in a minute
            clock = T;
            const x = fakeUp({ bytesPerMin: 10000 });
            x.sock.emit('data', pkt(0x30, Buffer.concat([hex('0001'), asc('t'), Buffer.alloc(9985)])));          // 9 bytes of handshake and 9991: 10000 in the minute
            const alive = x.r.end === null && !x.sock.destroyed && x.r.msgs.length === 1;
            x.sock.emit('data', hex('30'));
            const e3 = await fin(x.r);
            ok(alive, '5 exactly bytesPerMin bytes in a minute: the session goes on');
            endIs(e3, { why: 'flood', phase: 'up', bytes: 10001, msgs: 1 }, '5 one byte more: flood');
            ok(x.sock.destroyed && !x.sock.ended, '5 ... the socket destroyed, no DISCONNECT');
            const y = fakeUp({ bytesPerMin: 10000 });
            y.sock.emit('data', P('t', Buffer.alloc(9000)));
            clock = T + 60000;
            y.sock.emit('data', P('t', Buffer.alloc(9000)));
            clock = T + 119999;
            y.sock.emit('data', P('t', Buffer.alloc(900)));
            const alive2 = y.r.end === null && !y.sock.destroyed && y.r.msgs.length === 3;
            y.sock.emit('data', P('t', Buffer.alloc(900)));
            endIs(await fin(y.r), { why: 'flood', msgs: 3 }, '5 the bytes are counted by the same minute: 9000 and, a minute later, 9000 more go through, 10000 inside one minute do not');
            ok(alive2, '5 ... and until then the session was alive');
            clock = T;
            const z = fakeUp({});
            clock = T - 5000;
            z.r.s.end('stop');
            endIs(await fin(z.r), { why: 'stop', upMs: 0 }, '5 a clock set back while up: upMs is 0, never less');
        } finally { Date.now = REAL.now; }
    }
    {   // the defaults against a real flood
        const b = await Broker.start(), r = open(b, { onMessage: () => {} });
        await up(r);
        await b.flood(2300, 4096);
        const e = await fin(r, 20000);
        endIs(e, { why: 'flood', phase: 'up', msgs: 600, skipped: 0 }, '5 past bytesPerMin (8 MiB with the defaults): flood');
        ok(e.bytes > 8388608 && e.bytes <= 8388608 + MIB && e.dropped > 1000 && r.closedAtDone === true, '5 ... it ended at the chunk that crossed the line; the rest of the minute\'s messages were only counted', [e.bytes, e.dropped]);
        await until(() => b.seen.open === 0);
        ok(b.seen.open === 0 && b.seen.disconnects === 0, '5 ... the socket destroyed, no DISCONNECT');
        await b.stop();
    }
    if (!gc()) say('skip 5 this Node gives no gc(): the memory during a flood was not measured');
    else {
        {   // 16 MiB of small messages
            const b = await Broker.start();
            let n = 0;
            const r = open(b, { bytesPerMin: 1 << 30, onMessage: () => { n++; } });
            await up(r);
            const m0 = mem();
            const sent = await b.flood(4096, 4096);
            await until(() => r.bytesIn >= 9 + sent, 30000);
            const m1 = mem();
            r.s.end('stop');
            const e = await fin(r);
            info('5 16 MiB of small messages: ' + Math.round((m1 - m0) / 1024) + ' KiB more in use afterwards');
            ok(sent >= 16 * MIB && m1 - m0 < 4 * MIB, '5 16 MiB of flood, 4096 messages: the memory in use afterwards grew by less than 4 MiB', Math.round((m1 - m0) / 1024) + ' KiB');
            endIs(e, { why: 'stop', msgs: 600, dropped: 3496, bytes: 9 + sent }, '5 ... 600 delivered, 3496 dropped, every byte counted');
            await b.stop();
        }
        {   // one PUBLISH of 16 MiB: nothing of it is kept, measured in its middle
            const b = await Broker.start(), got = [];
            const r = open(b, { bytesPerMin: 1 << 30, onMessage: (t, p) => { got.push(p.toString()); } });
            await up(r);
            const piece = Buffer.alloc(65536, 0x6f);
            const m0 = mem();
            await b.write(Buffer.from([0x30].concat(lenRef(16 * MIB))));
            for (let i = 0; i < 128; i++) await b.write(piece);
            await until(() => r.bytesIn >= 9 + 5 + 8 * MIB, 30000);
            const m1 = mem();
            for (let i = 0; i < 128; i++) await b.write(piece);
            await b.publish(CAR, 'after the big one');
            await until(() => got.length === 1, 30000);
            r.s.end('stop');
            const e = await fin(r);
            info('5 half of a 16 MiB PUBLISH in: ' + Math.round((m1 - m0) / 1024) + ' KiB more in use');
            ok(r.bytesIn >= 9 + 5 + 8 * MIB && m1 - m0 < 2 * MIB, '5 a PUBLISH of 16 MiB, half of it in: the memory in use grew by less than 2 MiB (its bytes are thrown away as they come)', Math.round((m1 - m0) / 1024) + ' KiB');
            endIs(e, { why: 'stop', msgs: 1, skipped: 1, bytes: 9 + 5 + 16 * MIB + P(CAR, 'after the big one').length }, '5 ... skipped, and the message behind it arrives');
            is(got, ['after the big one'], '5 ... as it was sent');
            await b.stop();
        }
    }
    // no file, no log line, no module
    const code = strip(fs.readFileSync(FILE, 'utf8'));
    const words = ['require', 'import', 'process', 'console', 'global', 'globalThis', 'eval', 'Function', 'setInterval', 'setImmediate', 'performance', 'hrtime'].filter((w) => new RegExp('\\b' + w + '\\b').test(code));
    is(words, [], '5 the module requires nothing (no fs, no net, no tls, no log) and names neither process nor console: it can write no file and no line');
    ok((code.match(/\bsetTimeout\s*\(/g) || []).length === 1 && /\.unref\(\)/.test(code) && !/new Date\b/.test(code), '5 it makes its timers in one place, unref\'d, and reads no clock but Date.now()');
    ok(!/bmwgroup|cardata\.|https?:|mqtts?:/i.test(code) && !/\b\d{1,3}\.\d{1,3}\.\d{1,3}\.\d{1,3}\b/.test(code), '5 it names no host and no address');
}

/* ---------------- 6. keep-alive ---------------- */

/** global.setTimeout and clearTimeout watched: every timer the module makes, its length, how it ended; `scale` makes them run faster. */
function watchTimers(scale) {
    const made = [];
    global.setTimeout = function (fn, ms) {
        const rec = { ms, state: 'armed', timer: null };
        rec.timer = REAL.setTimeout(() => { rec.state = 'fired'; fn(); }, Math.max(1, Math.round(ms / scale)));
        made.push(rec);
        return rec.timer;
    };
    global.clearTimeout = function (x) {
        const rec = made.find((m) => m.timer === x);
        if (rec && rec.state === 'armed') rec.state = 'cleared';
        return REAL.clearTimeout(x);
    };
    return { made, restore: () => { global.setTimeout = REAL.setTimeout; global.clearTimeout = REAL.clearTimeout; } };
}

async function checkKeepAlive() {
    {   // a PINGREQ after two thirds of the keep-alive, again and again while the PINGRESPs come
        const b = await Broker.start(), r = open(b, { keepAliveS: 0.3, pongMs: 150 });
        await up(r);
        await until(() => b.seen.pings >= 1, 4000);
        const at = r.wroteAt[2] - r.wroteAt[1];
        ok(b.seen.pings >= 1 && between(at, 190, 2700) && r.wrote[2].toString('hex') === 'c000', '6 a PINGREQ after keepAliveS * 2 / 3 without a byte of ours (0.2 s here), and not before', at);
        await until(() => b.seen.pings >= 4, 6000);
        ok(b.seen.pings >= 4 && r.end === null, '6 with a PINGRESP to each the session stays up, ping after ping (pongMs is shorter than their distance)', b.seen.pings);
        r.s.end('stop');
        endIs(await fin(r), { why: 'stop', phase: 'up' }, '6 ... and ends when it is told to');
        is([b.seen.connects[0].keepAlive, b.seen.other], [1, []], '6 CONNECT said a keep-alive of 1 s for the option 0.3');
        await b.stop();
    }
    {   // counted from the last byte we wrote
        const b = await Broker.start(), r = open(b, { keepAliveS: 0.9 });
        await up(r);
        await sleep(200);
        await b.publish(CAR, 'q1', { qos: 1, id: 2 });
        await until(() => b.seen.pings >= 1, 5000);
        const ack = r.wrote.findIndex((w) => w[0] === 0x40), ping = r.wrote.findIndex((w) => w[0] === 0xc0);
        ok(ack === 2 && ping === 3 && between(r.wroteAt[ping] - r.wroteAt[ack], 585, 3100) && r.wroteAt[ping] - r.wroteAt[1] >= 780,
            '6 the PINGREQ counts from the last byte we wrote: a PUBACK in between moves it', [ack, ping, r.wroteAt[ping] - r.wroteAt[ack]]);
        r.s.end('stop');
        await fin(r);
        await b.stop();
    }
    {   // no PINGRESP
        const x = await play('no_pong', { keepAliveS: 0.3, pongMs: 250 });
        endIs(x.e, { why: 'timeout', phase: 'up', connack: 0, suback: 0, errno: null }, '6 no PINGRESP within pongMs of a PINGREQ: timeout in phase up');
        const since = (v) => v.r.t0 + v.r.ms - v.r.wroteAt[1];            // from our SUBSCRIBE: the last byte before the silence
        ok(x.r.ups === 1 && between(since(x), 435, 3000) && x.seen.pings >= 1 && x.seen.disconnects === 0 && x.r.closedAtDone === true && between(x.e.upMs, 350, 3000),
            '6 ... 0.2 s and pongMs after our last byte, not before; the socket destroyed without a DISCONNECT', [since(x), x.seen.pings, x.e.upMs]);
        const y = await play('no_pong', { keepAliveS: 0.15, pongMs: 450 });
        endIs(y.e, { why: 'timeout', phase: 'up' }, '6 pings closer together than pongMs: the first one\'s time still runs out');
        ok(between(since(y), 535, 3100) && y.seen.pings >= 3, '6 ... a later PINGREQ does not start the wait anew', [since(y), y.seen.pings]);
    }
    {
        const idle = await play({ raw: hex('d000 d000') }, {}, async (b, r) => { await up(r); await sleep(60); r.s.end('stop'); });
        endIs(idle.e, { why: 'stop', phase: 'up', bytes: 13 }, '6 a PINGRESP that nobody asked for is let through');
        const none = await play('silent', { keepAliveS: 0.15, connackMs: 500 });
        endIs(none.e, { why: 'timeout', phase: 'connack' }, '6 before the CONNACK no PINGREQ is sent, however short the keep-alive: connackMs bounds that wait');
        ok(none.seen.pings === 0 && wire(none.r) === connectHex(1), '6 ... only CONNECT went out', none.seen.pings);
    }
    {   // the lengths of the timers: the defaults
        const w = watchTimers(100);
        let b = null, r = null, e = null;
        try {
            b = await Broker.start();
            r = open(b, { connectMs: undefined, connackMs: undefined, subackMs: undefined, pongMs: undefined, closeMs: undefined });
            await up(r);
            await until(() => b.seen.pings >= 2, 5000);
            r.s.end('stop');
            e = await fin(r);
        } finally { w.restore(); }
        const ms = w.made.map((m) => m.ms);
        ok(e.why === 'stop' && b.seen.pings >= 2 && ms.length >= 9 && ms.slice(0, -1).every((v) => v === 20000) && ms[ms.length - 1] === 5000,
            '6 with no option given the timers are DEFAULTS\': 20 s to connect, for the CONNACK, for the SUBACK, to the PINGREQ (30 s * 2 / 3) and for the PINGRESP, 5 s to close', ms);
        ok(w.made.every((m) => typeof m.timer.hasRef === 'function' && !m.timer.hasRef()), '6 every timer is unref\'d: a session never keeps the process alive');
        ok(w.made.every((m) => m.state !== 'armed'), '6 when `done` resolves no timer of the session is left behind', w.made.map((m) => m.state));
        is(b.seen.connects[0].keepAlive, 30, '6 ... and CONNECT said 30 s');
        await b.stop();
    }
    {   // the lengths of the timers: each option its own
        const w = watchTimers(10);
        let b = null, r = null, e = null;
        try {
            b = await Broker.start();
            b.script({ linger: true, pong: false });
            r = open(b, { connectMs: 1100, connackMs: 1200, subackMs: 1300, pongMs: 1400, closeMs: 1500, keepAliveS: 3 });
            e = await fin(r);
        } finally { w.restore(); }
        const ms = w.made.map((m) => m.ms);
        endIs(e, { why: 'timeout', phase: 'up' }, '6 a session with every time of its own ends by pongMs here');
        is(ms.slice(0, 7), [1100, 1200, 2000, 1300, 2000, 1400, 1500], '6 each timer has its own option: connectMs, connackMs, the keep-alive\'s two thirds, subackMs, pongMs, closeMs', ms);
        ok(w.made.every((m) => m.state !== 'armed' && !m.timer.hasRef()), '6 ... all unref\'d, none left');
        await b.stop();
        const w2 = watchTimers(10);
        let e2 = null;
        try {
            const b2 = await Broker.start();
            b2.script({ linger: true });
            const r2 = open(b2, { closeMs: 1500 });
            await up(r2);
            const t0 = clockMs();
            r2.s.end('renew');
            e2 = await fin(r2);
            ok(e2.why === 'renew' && between(clockMs() - t0, 140, 2500) && r2.closedAtDone === true && b2.seen.disconnects === 1,
                '6 a broker that does not close after DISCONNECT: destroy() after closeMs, and `done` after the socket\'s close', clockMs() - t0);
            await b2.stop();
        } finally { w2.restore(); }
    }
    {   // options that are no usable number
        const w = watchTimers(100);
        let e = null, b = null;
        try {
            b = await Broker.start();
            const r = open(b, { connectMs: 'soon', connackMs: NaN, subackMs: -5, pongMs: 0, closeMs: Infinity, keepAliveS: 0, perMin: 'many', bytesPerMin: null, maxPacket: -1, maxTopic: 1e9 });
            await up(r);
            await b.write(P('t/' + 'x'.repeat(255), 'x'));
            e = await fin(r);
        } finally { w.restore(); }
        const ms = w.made.map((m) => m.ms);
        ok(ms.length === 5 && ms.slice(0, 4).every((v) => v === 20000) && ms[4] === 5000 && b.seen.connects[0].keepAlive === 30, '6 an option that is no usable number is the default, not an error: the same lengths, the same keep-alive', ms);
        endIs(e, { why: 'proto', phase: 'up' }, '6 ... maxTopic too: a topic of 257 bytes is refused');
        await b.stop();
    }
}

/* ---------------- 7. end() and done ---------------- */

async function checkEnd() {
    {   // in phase up
        const both = await Promise.all(['stop', 'renew'].map((w) => play('accept', {}, async (b, r) => { await up(r); await sleep(30); r.s.end(w); })));
        ['stop', 'renew'].forEach((w, i) => {
            const x = both[i];
            endIs(x.e, { why: w, phase: 'up', connack: 0, suback: 0, errno: null }, '7 end(\'' + w + '\') when up: `done` resolves with that word');
            ok(x.seen.disconnects === 1 && wire(x.r) === CONNECT_HEX + SUBSCRIBE_HEX + 'e000' && x.r.closedAtDone === true && x.r.sock.destroyed === true,
                '7 ... ' + w + ': the broker saw DISCONNECT, and `done` resolved only after the socket\'s close', [x.seen.disconnects, x.r.closedAtDone]);
        });
        const twice = await play('accept', {}, async (b, r) => { await up(r); r.s.end('renew'); r.s.end('stop'); r.s.end('renew'); });
        endIs(twice.e, { why: 'renew', phase: 'up' }, '7 end() more than once: the first counts');
        ok(twice.seen.disconnects === 1 && wire(twice.r).endsWith(SUBSCRIBE_HEX + 'e000'), '7 ... and one DISCONNECT is written', twice.seen.disconnects);
        const word = await play('accept', {}, async (b, r) => { await up(r); r.s.end('whatever'); });
        const noWord = await play('accept', {}, async (b, r) => { await up(r); r.s.end(); });
        is([word.e.why, noWord.e.why], ['stop', 'stop'], '7 end() with another word, or with none, is a stop');
    }
    {   // before it is up: destroy, no DISCONNECT
        const cases = [
            ['before the ready event', 'accept', { ready: undefined }, async (b, r) => { await until(() => b.seen.accepted === 1); r.s.end('renew'); }, { why: 'renew', phase: 'connect' }, ''],
            ['before the CONNACK', 'silent', {}, async (b, r) => { await until(() => b.seen.connects.length === 1); r.s.end('stop'); }, { why: 'stop', phase: 'connack' }, CONNECT_HEX],
            ['before the SUBACK', 'no_suback', {}, async (b, r) => { await until(() => b.seen.subscribes.length === 1); r.s.end('renew'); }, { why: 'renew', phase: 'suback', connack: 0 }, CONNECT_HEX + SUBSCRIBE_HEX],
            ['in the same breath as session()', 'accept', {}, async (b, r) => { r.s.end('stop'); }, { why: 'stop', phase: 'connect' }, '']
        ];
        const got = await Promise.all(cases.map((c) => play(c[1], c[2], c[3])));
        cases.forEach((c, i) => {
            const x = got[i];
            endIs(x.e, Object.assign({ suback: null, errno: null, upMs: 0 }, c[4]), '7 end() ' + c[0] + ': that word, the phase it had reached');
            ok(x.seen.disconnects === 0 && wire(x.r) === c[5] && x.r.closedAtDone === true && x.r.sock.destroyed === true && x.r.ups === 0,
                '7 ... ' + c[0] + ': the socket destroyed, no DISCONNECT, `done` after its close', [x.seen.disconnects, x.r.closedAtDone]);
        });
        const late = await play({ connack: 5, keep: true }, {}, async (b, r) => { await fin(r); r.s.end('stop'); r.s.end('renew'); });
        endIs(late.e, { why: 'unauthorized', phase: 'connack' }, '7 end() after the session ended by itself changes nothing');
        ok(late.r.s.end('stop') === undefined && (await late.r.s.done) === late.e, '7 ... `done` stays what it was');
        ok(late.r.closedAtDone === true && late.seen.open === 0, '7 a refusing CONNACK from a broker that stays: `done` resolves after the close of the socket that we destroyed, not at the CONNACK');
        const quick = await Promise.all([play('accept', { closeMs: 6000 }, stopWhenUp), play({ connack: 4, keep: true }, { closeMs: 6000 }), play('accept', { closeMs: 6000 }, async (b, r) => { await up(r); b.drop(); })]);
        ok(quick.every((x) => x.r.ms < 3000 && x.r.closedAtDone === true), '7 `done` follows the socket\'s close at once: closeMs is only for a socket that does not close', quick.map((x) => x.r.ms));
    }
    {   // after end() nothing is delivered and nothing is answered
        const { sock, r } = fakeUp({});
        const p = P(CAR, 'cut in two', { qos: 1, id: 8 });
        sock.emit('data', p.subarray(0, 9));
        r.s.end('stop');
        sock.emit('data', Buffer.concat([p.subarray(9), P(CAR, 'another')]));
        sock.emit('data', hex('f0'));
        endIs(await fin(r), { why: 'stop', phase: 'up', msgs: 0, bytes: 18 }, '7 bytes that come after end(): not delivered, not counted, not judged');
        is([sock.calls.slice(2), sock.wrote.length, r.msgs.length], [['write', 'end'], 3, 0], '7 ... DISCONNECT, then socket.end(), and no PUBACK behind them');
        const f2 = fake(), r2 = open(null, {}, { sock: () => f2 });
        f2.emit('connect');
        f2.emit('data', CONNACK0);
        r2.s.end('stop');
        f2.emit('data', SUBACK0);
        endIs(await fin(r2), { why: 'stop', phase: 'suback' }, '7 a SUBACK that comes after end(): no onUp');
        ok(r2.ups === 0 && f2.destroyed && !f2.ended, '7 ... the socket destroyed');
        const f3 = fake(), r3 = open(null, {}, { sock: () => f3 });
        r3.s.end('stop');
        f3.emit('connect');
        await fin(r3);
        ok(f3.wrote.length === 0, '7 a ready event that comes after end(): CONNECT is not written');
    }
    {   // callbacks that end or throw
        const b = await Broker.start(), r = open(b, { onUp: () => { r.ups++; r.s.end('renew'); } });
        endIs(await fin(r), { why: 'renew', phase: 'up' }, '7 end() inside onUp: the session ends as from phase up');
        ok(r.ups === 1 && wire(r) === CONNECT_HEX + SUBSCRIBE_HEX + 'e000', '7 ... with a DISCONNECT');
        await b.stop();
        const t = await play('accept', { onUp: () => { throw new Error('the consumer threw'); } }, async (bb, rr) => { await until(() => bb.seen.subscribes.length === 1); await bb.publish(CAR, 'x'); await until(() => rr.msgs.length === 1); rr.s.end('stop'); });
        endIs(t.e, { why: 'stop', phase: 'up', threw: 1, msgs: 1 }, '7 a throw in onUp: caught and counted, the session up and alive');
    }
    {   // a socket whose `close` never comes
        const s1 = fake({ closes: false }), r1 = open(null, { connectMs: 150, closeMs: 250 }, { sock: () => s1 });
        const e1 = await fin(r1);
        endIs(e1, { why: 'timeout', phase: 'connect' }, '7 a socket whose `close` never comes: `done` resolves all the same');
        ok(between(r1.ms, 385, 3000) && s1.destroyed && r1.closedAtDone === false, '7 ... closeMs after destroy(), not before', r1.ms);
        const x = fakeUp({ closeMs: 200 }, { closes: false });
        const t0 = clockMs();
        x.r.s.end('stop');
        const e2 = await fin(x.r);
        endIs(e2, { why: 'stop', phase: 'up' }, '7 a stop on such a socket when up');
        ok(between(clockMs() - t0, 385, 3000) && util.isDeepStrictEqual(x.sock.calls.slice(2), ['write', 'end', 'destroy']), '7 ... DISCONNECT, end(), destroy() after closeMs, `done` closeMs after that', [clockMs() - t0, x.sock.calls]);
    }
    {   // the socket's error: its code, never its message
        const at = async (phase, err) => {
            const s = fake(), r = open(null, {}, { sock: () => s });
            if (phase !== 'connect') s.emit('connect');
            if (phase === 'suback' || phase === 'up') s.emit('data', CONNACK0);
            if (phase === 'up') s.emit('data', SUBACK0);
            s.emit('error', err);
            return { e: await fin(r), s, r };
        };
        const E = (code, msg) => Object.assign(new Error(msg || 'connect ECONNREFUSED 192.0.2.7:9000 SECRET-DETAIL'), code === undefined ? {} : { code });
        const got = [await at('connect', E('ENOTFOUND', 'getaddrinfo ENOTFOUND stream.example.invalid SECRET-DETAIL')), await at('connack', E('ECONNRESET')), await at('suback', E('EPIPE')), await at('up', E('CERT_HAS_EXPIRED'))];
        is(got.map((x) => [x.e.why, x.e.phase, x.e.errno]), [['net', 'connect', 'ENOTFOUND'], ['net', 'connack', 'ECONNRESET'], ['net', 'suback', 'EPIPE'], ['net', 'up', 'CERT_HAS_EXPIRED']],
            '7 the socket\'s error in each phase: net, with the error\'s code as errno');
        ok(got.every((x) => wellFormed(x.e) && x.s.destroyed && !x.s.ended && x.r.closedAtDone === true && !/SECRET|example|192\.0\.2|getaddrinfo/.test(JSON.stringify(x.e))),
            '7 ... the socket destroyed, `done` after its close, and no word of the error\'s message in the End');
        const odd = [await at('up', E(undefined)), await at('up', E('has a space SECRET-DETAIL')), await at('up', E(42)), await at('up', E('lowercase')), await at('up', null), await at('up', 'a string SECRET-DETAIL')];
        is(odd.map((x) => [x.e.why, x.e.errno]), new Array(6).fill(['net', null]), '7 an error without a code, or with one that is no plain word: net, errno null');
        const s = fake(), r = open(null, {}, { sock: () => s });
        s.emit('error', E('EHOSTUNREACH'));
        s.emit('error', E('ECONNRESET'));
        s.emit('close', true);
        endIs(await fin(r), { why: 'net', errno: 'EHOSTUNREACH' }, '7 two errors and the close: the first one counts');
        const g = fakeUp({});
        g.r.s.end('stop');
        g.sock.emit('error', E('ECONNRESET'));
        endIs(await fin(g.r), { why: 'stop', errno: null }, '7 an error after end(): the End stays a stop');
        const c = fakeUp({});
        c.sock.emit('close', false);
        endIs(await fin(c.r), { why: 'closed', phase: 'up', errno: null }, '7 the close event alone: closed');
        const d = fakeUp({});
        d.sock.emit('end');
        endIs(await fin(d.r), { why: 'closed', phase: 'up' }, '7 the end event alone (the broker\'s FIN): closed');
        ok(d.sock.destroyed && !d.sock.ended && d.sock.wrote.length === 2, '7 ... the socket destroyed, no DISCONNECT written');
        const w = fake({ throws: Object.assign(new Error('write SECRET-DETAIL'), { code: 'ERR_STREAM_DESTROYED' }) }), wr = open(null, {}, { sock: () => w });
        w.emit('connect');
        endIs(await fin(wr), { why: 'net', phase: 'connack', errno: 'ERR_STREAM_DESTROYED' }, '7 a socket whose write() throws: net, never a throw of ours');
    }
    {   // real sockets that fail
        // a port where nobody listens and nobody will: the local port of a connection that this check holds open
        const holder = await Broker.start();
        const held = await new Promise((resolve) => { const c = holder.connect(); c.on('connect', () => resolve(c)); c.on('error', () => resolve(null)); });
        const r = open(null, {}, { sock: () => net.connect({ host: '127.0.0.1', port: held.localPort }) });
        endIs(await fin(r), { why: 'net', phase: 'connect', errno: 'ECONNREFUSED', bytes: 0 }, '7 nobody listens: net, ECONNREFUSED, in phase connect');
        ok(r.closedAtDone === true && r.wrote.length === 0, '7 ... `done` after the socket\'s close, nothing written');
        held.destroy();
        await holder.stop();
        const reset = await play('accept', {}, async (b, rr) => { await up(rr); b.reset(); }, { settle: 150 });
        endIs(reset.e, { why: 'net', phase: 'up', errno: 'ECONNRESET' }, '7 the connection reset when up: net, ECONNRESET');
        ok(reset.r.closedAtDone === true && reset.seen.accepted === 1 && reset.r.connects === 1, '7 ... and nothing connects again', reset.seen.accepted);
        const drop = await play('accept', {}, async (b, rr) => { await up(rr); await sleep(40); b.drop(); }, { settle: 150 });
        endIs(drop.e, { why: 'closed', phase: 'up', errno: null }, '7 the broker closes when up: closed');
        ok(drop.r.closedAtDone === true && between(drop.e.upMs, 30, 3000) && drop.seen.accepted === 1 && drop.seen.disconnects === 0, '7 ... `done` after the close, upMs counted, no DISCONNECT sent after it, nothing connects again', drop.e.upMs);
        const where = await Promise.all([play({ close: 'connect' }), play({ close: 'subscribe' }), play({ close: 'up' })]);
        is(where.map((x) => [x.e.why, x.e.phase, x.e.connack, x.e.suback, x.r.ups]), [['closed', 'connack', null, null, 0], ['closed', 'suback', 0, null, 0], ['closed', 'up', 0, 0, 1]],
            '7 the broker closes in the place of the CONNACK, of the SUBACK, right after the SUBACK: closed, with the phase');
        const dead = await Broker.start();
        const rd = open(dead, {}, { sock: () => { const s = dead.connect(); s.destroy(); return s; } });
        endIs(await fin(rd), { why: 'closed', phase: 'connect' }, '7 a socket that was destroyed before we got it: closed');
        await dead.stop();
    }
    {   // options that cannot be used
        const good = { connect: null, ready: 'connect', clientId: GCID, username: GCID, password: IDTOKEN, topic: TOPIC };
        const BAD_END = { why: 'bad_arg', phase: 'connect', connack: null, suback: null, errno: null, upMs: 0, msgs: 0, bytes: 0, skipped: 0, dropped: 0, threw: 0 };
        const bad = [];
        ['clientId', 'username', 'password', 'topic'].forEach((k) => {
            [undefined, null, '', 42, {}, ['a'], 'a\u0000b', 'x'.repeat(65536), 'ж'.repeat(32768)].forEach((v) => bad.push([k + ' ' + (typeof v === 'string' ? 'of ' + v.length + ' characters' : String(JSON.stringify(v))), { [k]: v }]));
        });
        [undefined, null, 'socket', 42, {}].forEach((v) => bad.push(['connect ' + JSON.stringify(v), { connect: v }, true]));
        ['secure', '', null, 1, {}].forEach((v) => bad.push(['ready ' + JSON.stringify(v), { ready: v }]));
        let calls = 0, wrong = [], late = 0;
        for (const c of bad) {
            const o = Object.assign({}, good, { connect: () => { calls++; return fake(); } }, c[1]);
            let s = null;
            try { s = M.session(o); } catch (e) { wrong.push(c[0] + ': threw'); continue; }
            const e = await Promise.race([s.done, Promise.resolve().then(() => 'pending')]);
            if (e === 'pending') late++;
            if (!util.isDeepStrictEqual(e, BAD_END) || s.end('stop') !== undefined || !util.isDeepStrictEqual(await s.done, BAD_END)) wrong.push(c[0] + ': ' + show(e));
        }
        ok(bad.length === 46 && !wrong.length, '7 a client id, user name, password or topic that is missing, empty, no string, with U+0000 or over 65535 bytes, no connect function, another ready: bad_arg (46 cases)', wrong.slice(0, 4));
        ok(calls === 0 && late === 0, '7 ... resolved at once, and connect() was never called', [calls, late]);
        const shape = M.session(Object.assign({}, good, { connect: () => fake() }));
        shape.end('stop');
        ok(util.isDeepStrictEqual(Object.keys(shape).sort(), ['done', 'end']) && shape.done instanceof Promise && typeof shape.end === 'function' && wellFormed(await shape.done), '7 session() gives { done, end } and nothing else');
        const none = [undefined, null, 'opts', 42].map((v) => { try { return M.session(v); } catch (e) { return null; } });
        ok(none.every((s) => s && typeof s.end === 'function') && (await Promise.all(none.map((s) => s.done))).every((e) => util.isDeepStrictEqual(e, BAD_END)), '7 session() without options: bad_arg, no throw');
        const trap = new Proxy({}, { get: () => { throw new Error('a getter that throws'); } });
        let tr = null;
        try { tr = M.session(trap); } catch (e) { tr = null; }
        ok(!!tr && (await tr.done).why === 'bad_arg', '7 options that throw when they are read: bad_arg, no throw');
        const notSock = [null, undefined, 42, {}, { on() {} }, 'socket'];
        const ns = await Promise.all(notSock.map((v) => M.session(Object.assign({}, good, { connect: () => v })).done));
        ok(ns.every((e) => util.isDeepStrictEqual(e, BAD_END)), '7 a connect() that gives no socket: bad_arg', ns.map((e) => e.why));

        // the longest strings that fit
        const longest = 'p'.repeat(65535), wideOk = 'ж'.repeat(32767);
        const lx = await play('accept', { password: longest, clientId: wideOk }, stopWhenUp);
        ok(lx.e.why === 'stop' && lx.seen.connects.length === 1 && lx.seen.connects[0].password === longest && lx.seen.connects[0].clientId === wideOk, '7 65535 bytes fit: the broker reads a password of 65535 bytes and a client id of 32767 two-byte letters whole');
    }
    {   // connect(): once, and what it may do
        const E = Object.assign(new Error('nope SECRET-DETAIL'), { code: 'EACCES' });
        let n = 0;
        const thrown = [E, new Error('no code'), 'a string', null].map((v) => { try { return M.session({ connect: () => { n++; throw v; }, ready: 'connect', clientId: GCID, username: GCID, password: IDTOKEN, topic: TOPIC }); } catch (e) { return null; } });
        const ends = await Promise.all(thrown.map((s) => (s ? s.done : null)));
        is(ends.map((e) => e && [e.why, e.phase, e.errno]), [['net', 'connect', 'EACCES'], ['net', 'connect', null], ['net', 'connect', null], ['net', 'connect', null]], '7 a connect() that throws: net with its code, no throw of ours');
        ok(n === 4 && ends.every((e) => wellFormed(e) && !/SECRET/.test(JSON.stringify(e))), '7 ... called once each, and nothing of its message in the End', n);
        const before = NET_BAD.length;
        const fused = open(null, {}, { sock: () => tls.connect(M.tlsOptions('stream.example.invalid', 9000)) });
        const fe = await fin(fused);
        const caught = NET_BAD.splice(before);
        endIs(fe, { why: 'net', phase: 'connect', errno: 'EFUSE' }, '7 a session told to connect to another host: this check\'s fuse stops it inside connect()');
        is(caught, ['tls.connect stream.example.invalid'], '7 ... and wrote it down (taken off the list again: it was meant)');
        await sleep(400);
        const live = SESSIONS.filter((r) => r.end === null);
        info('7 ' + SESSIONS.length + ' sessions so far, ' + SESSIONS.filter((r) => r.sock instanceof net.Socket).length + ' of them over a real socket');
        ok(SESSIONS.length >= 20 && !live.length && SESSIONS.every((r) => r.connects === 1), '7 in every session of this run so far connect() was called exactly once, also long after its end',
            SESSIONS.filter((r) => r.connects !== 1).length + ' wrong, ' + live.length + ' alive, of ' + SESSIONS.length);
        ok(SESSIONS.every((r) => !r.rejected && r.end !== HUNG && wellFormed(r.end)), '7 `done` never rejected, always resolved, always with a whole End', SESSIONS.filter((r) => !wellFormed(r.end)).map((r) => r.end).slice(0, 3));
        const real = SESSIONS.filter((r) => r.sock instanceof net.Socket);
        ok(real.length >= 10 && real.every((r) => r.closedAtDone === true && r.sock.destroyed === true), '7 every real socket of them was closed before its `done` resolved', real.filter((r) => r.closedAtDone !== true).length + ' not, of ' + real.length);
    }
}

/* ---------------- 8. TLS ---------------- */

/**
 * A throwaway certificate by the openssl CLI: self-signed, EC P-256, two days. -> { key, cert } or null.
 * With CARDATA_MQTT_CERTS=DIR nothing is made: the files that --certs-out=DIR wrote there are read (a machine without openssl).
 */
function selfSigned(dir, name, san) {
    const ready = process.env.CARDATA_MQTT_CERTS;
    try {
        if (!ready) {
            cp.execFileSync('openssl', ['req', '-x509', '-newkey', 'ec', '-pkeyopt', 'ec_paramgen_curve:prime256v1', '-nodes', '-keyout', name + '.key', '-out', name + '.pem', '-days', '2',
                '-subj', '/CN=cardata mqtt check (test only)', '-addext', 'subjectAltName=' + san], { cwd: dir, stdio: ['ignore', 'pipe', 'pipe'], timeout: 30000 });
        }
        return { key: fs.readFileSync(path.join(ready || dir, name + '.key')), cert: fs.readFileSync(path.join(ready || dir, name + '.pem')) };
    } catch (e) { return null; }
}
const certsFor = (dir) => { const here = selfSigned(dir, 'here', 'IP:127.0.0.1'); return here && { here, other: selfSigned(dir, 'other', 'DNS:other.example.test') }; };

async function checkTls() {
    is(M.tlsOptions('stream.example.test', 9000), { host: 'stream.example.test', port: 9000, servername: 'stream.example.test', minVersion: 'TLSv1.3', rejectUnauthorized: true },
        '8 tlsOptions(host, port): exactly five keys: the host, the port, the same name to check, TLS 1.3 at least, the certificate checked');
    const o1 = M.tlsOptions('a.example.test', 1);
    o1.rejectUnauthorized = false;
    o1.minVersion = 'TLSv1';
    is(M.tlsOptions('b.example.test', 2), { host: 'b.example.test', port: 2, servername: 'b.example.test', minVersion: 'TLSv1.3', rejectUnauthorized: true }, '8 ... a new object each time: what a caller does to one does not reach the next');

    // the rule of the ready event, on sockets made by hand
    const hand = async (more) => { const s = fake(more), r = open(null, { ready: undefined }, { sock: () => s }); s.emit('secureConnect'); if (more.authorized === true) { await sleep(20); r.s.end('stop'); } return { e: await fin(r), s }; };
    const h1 = await hand({ authorized: true }), h2 = await hand({ authorized: false, authorizationError: 'CERT_HAS_EXPIRED' }), h3 = await hand({ authorized: false, authorizationError: 'unable to verify stream.example.invalid SECRET-DETAIL' }),
        h4 = await hand({ authorized: undefined });
    ok(h1.e.why === 'stop' && h1.e.phase === 'connack' && h1.s.wrote.length === 1 && h1.s.wrote[0].toString('hex') === CONNECT_HEX, '8 at secureConnect with a verified peer CONNECT is written');
    is([h2, h3, h4].map((x) => [x.e.why, x.e.phase, x.e.errno, x.s.wrote.length, x.s.destroyed]), [['net', 'connect', 'CERT_HAS_EXPIRED', 0, true], ['net', 'connect', 'TLS_NOT_AUTHORIZED', 0, true], ['net', 'connect', 'TLS_NOT_AUTHORIZED', 0, true]],
        '8 at secureConnect without one (a socket made with rejectUnauthorized: false): net, the reason\'s code and never its text, CONNECT not written');

    const made = certsFor(tmpDir()), here = made && made.here, other = made && made.other;
    if (!here || !other) { say('skip 8 no test certificates (no openssl here, or nothing to read in CARDATA_MQTT_CERTS): the TLS listeners were not made'); return; }
    /** A session over tls.connect() to a TLS broker. `more` is laid over tlsOptions(): only what a case is about. */
    const over = async (listener, more, opts, during) => {
        const b = await Broker.start({ tls: listener }), secure = [];
        const quiet = process.noDeprecation;
        const r = open(null, Object.assign({ ready: undefined }, opts || {}), { sock: () => {
            process.noDeprecation = true;                       // Node warns about an IP address as the name to check; this check connects to 127.0.0.1 only
            try {
                const s = tls.connect(Object.assign(M.tlsOptions('127.0.0.1', b.port), more || {}));
                s.on('secureConnect', () => { secure.push(s.authorized); });
                return s;
            } finally { process.noDeprecation = quiet; }
        } });
        if (during) await during(b, r);
        const e = await fin(r);
        await until(() => b.seen.tcp >= 1 && b.seen.open === 0, 2000);
        await b.stop();
        return { e, r, seen: b.seen, secure };
    };
    const certWords = /^(DEPTH_ZERO_SELF_SIGNED_CERT|SELF_SIGNED_CERT_IN_CHAIN|UNABLE_TO_VERIFY_LEAF_SIGNATURE|UNABLE_TO_GET_ISSUER_CERT_LOCALLY|CERT_UNTRUSTED)$/;
    const unsent = (x) => x.r.ups === 0 && !x.seen.connects.length && x.r.closedAtDone === true;

    const self = await over(here, {});
    endIs(self.e, { why: 'net', phase: 'connect', connack: null, bytes: 0 }, '8 tls.connect(tlsOptions()) against a self-signed listener: net, in phase connect');
    ok(certWords.test(self.e.errno) && unsent(self) && self.seen.tcp === 1 && !self.secure.length, '8 ... with a certificate\'s errno; never up, and the broker read no CONNECT: the ID token did not leave', [self.e.errno, self.seen.connects.length]);

    const good = await over(here, { ca: here.cert }, {}, async (b, r) => {
        await up(r);
        await b.publish(CAR, 'over tls', { qos: 1, id: 11 });
        await until(() => r.msgs.length === 1 && b.seen.pubacks === 1);
        r.proto = r.sock.getProtocol();
        r.s.end('stop');
    });
    endIs(good.e, { why: 'stop', phase: 'up', connack: 0, suback: 0, errno: null, msgs: 1 }, '8 the same options and the listener\'s certificate trusted: up over TLS 1.3, a message in, a stop');
    ok(good.r.proto === 'TLSv1.3' && util.isDeepStrictEqual(good.secure, [true]) && good.seen.connects.length === 1 && good.seen.connects[0].password === IDTOKEN && good.seen.disconnects === 1 && util.isDeepStrictEqual(good.seen.acked, [11]) && good.r.closedAtDone === true,
        '8 ... CONNECT after secureConnect (the default ready), PUBACK and DISCONNECT read by the broker, `done` after the close', [good.r.proto, good.seen.disconnects]);

    const old = await over(Object.assign({ maxVersion: 'TLSv1.2' }, here), { ca: here.cert });
    endIs(old.e, { why: 'net', phase: 'connect' }, '8 a listener of TLS 1.2 only, its certificate trusted: net');
    ok(/PROTOCOL|VERSION|HANDSHAKE/.test(String(old.e.errno)) && unsent(old), '8 ... refused for the version, not for the certificate; never up, no CONNECT', old.e.errno);
    const old2 = await over(Object.assign({ maxVersion: 'TLSv1.2' }, here), {});
    ok(old2.e.why === 'net' && unsent(old2), '8 tls.connect(tlsOptions()) alone against a TLS 1.2 listener: net, never up', old2.e);

    const name = await over(other, { ca: other.cert });
    endIs(name.e, { why: 'net', phase: 'connect', errno: 'ERR_TLS_CERT_ALTNAME_INVALID' }, '8 a trusted certificate for another name: net, ERR_TLS_CERT_ALTNAME_INVALID');
    ok(unsent(name), '8 ... never up, no CONNECT');

    const loose = await over(here, { rejectUnauthorized: false });
    endIs(loose.e, { why: 'net', phase: 'connect', bytes: 0 }, '8 a socket made WITHOUT the check (rejectUnauthorized: false) against the self-signed listener: net all the same');
    ok(certWords.test(loose.e.errno) && unsent(loose) && util.isDeepStrictEqual(loose.secure, [false]) && loose.seen.tcp === 1, '8 ... that socket did say secureConnect, unverified, and still no CONNECT was written', [loose.e.errno, loose.secure, loose.seen.connects.length]);
    const plain = await over(here, {}, { ready: 'connect' });
    ok(plain.e.why === 'net' && certWords.test(plain.e.errno) && unsent(plain), '8 ready \'connect\' on a TLS socket whose certificate fails: what was written never leaves', [plain.e, plain.seen.connects.length]);
}

/* ---------------- 9. the fuse ---------------- */

async function checkFuse() {
    const before = NET_BAD.length;
    const sockFile = path.join(os.tmpdir(), 'no-such.sock');
    const tries = [
        ['net.connect(port, host)', () => net.connect(9, '127.0.0.2'), 'net.connect 127.0.0.2'],
        ['net.connect(options)', () => net.connect({ host: 'stream.example.invalid', port: 9 }), 'net.connect stream.example.invalid'],
        ['net.connect(port), which is localhost by name', () => net.connect(9), 'net.connect localhost'],
        ['net.connect(path)', () => net.connect(sockFile), 'net.connect path ' + sockFile],
        ['net.createConnection(options)', () => net.createConnection({ host: '127.0.0.2', port: 9 }), 'net.createConnection 127.0.0.2'],
        ['net.createConnection(port, host)', () => net.createConnection(9, 'localhost'), 'net.createConnection localhost'],
        ['new net.Socket().connect(port, host)', () => new net.Socket().connect(9, '127.0.0.2'), 'socket.connect 127.0.0.2'],
        ['new net.Socket().connect(options)', () => new net.Socket().connect({ port: 9, host: '::1' }), 'socket.connect ::1'],
        ['tls.connect(options)', () => tls.connect({ host: 'stream.example.invalid', port: 9 }), 'tls.connect stream.example.invalid'],
        ['tls.connect(port, host)', () => tls.connect(9, '127.0.0.2'), 'tls.connect 127.0.0.2'],
        ['tls.connect(port, options)', () => tls.connect(9, { host: '127.0.0.2' }), 'tls.connect 127.0.0.2'],
        ['tls.connect(the module\'s options)', () => tls.connect(M.tlsOptions('stream.example.invalid', 9000)), 'tls.connect stream.example.invalid'],
        ['http.request', () => http.request('http://127.0.0.2/'), 'request 127.0.0.2'], ['https.get', () => https.get({ host: 'stream.example.invalid' }), 'get stream.example.invalid']
    ];
    const open2 = [];
    tries.forEach((t) => {
        const n = NET_BAD.length;
        let code = null;
        try { const s = t[1](); open2.push(t[0]); if (s && typeof s.on === 'function') { s.on('error', () => {}); if (typeof s.destroy === 'function') s.destroy(); } } catch (e) { code = e && e.code; }
        ok(code === 'EFUSE' && util.isDeepStrictEqual(NET_BAD.slice(n), [t[2]]), '9 the fuse stops ' + t[0] + ' to another host, and writes it down', [code, NET_BAD.slice(n)]);
    });
    const looked = await new Promise((resolve) => { dns.lookup('stream.example.invalid', (e) => resolve(e && e.code)); });
    ok(looked === 'EFUSE' && NET_BAD.length === before + tries.length + 1, '9 the fuse stops a DNS lookup of another name', looked);
    const meant = NET_BAD.splice(before);
    ok(meant.length === tries.length + 1 && !open2.length && meant.every((x) => !/127\.0\.0\.1/.test(x)), '9 ... fifteen attempts, each one stopped (taken off the list again: they were meant)', [meant.length, open2]);
    const b = await Broker.start();
    const s = await new Promise((resolve) => {
        try { const c = net.connect(b.port, '127.0.0.1'); c.on('connect', () => resolve(c)); c.on('error', () => resolve(null)); } catch (e) { resolve(null); }
    });
    ok(!!s && NET_BAD.length === before, '9 a socket to 127.0.0.1 goes through, and is not written down', NET_BAD.slice(before));
    NET_BAD.splice(before);
    if (s) s.destroy();
    await b.stop();
}

/* ---------------- 10. the fake broker itself ---------------- */

async function checkBroker() {
    {   // takeover: the default
        const b = await Broker.start();
        b.script('takeover', 'accept');
        const r1 = open(b);
        await up(r1);
        const r2 = open(b);
        r2.sock.once('data', () => { r2.openAtAck = b.seen.open; });
        await up(r2);
        const e1 = await fin(r1);
        ok(e1.why === 'closed' && r2.ups === 1 && r2.end === null && b.seen.takeovers === 1 && b.seen.maxOpen === 2 && b.seen.open === 1,
            '10 a second connection with the same client id: the broker closes the older one (closed), the new one is up; maxOpen says 2', [e1.why, b.seen.takeovers, b.seen.maxOpen, b.seen.open]);
        ok(r2.openAtAck === 1, '10 ... the one thrown out counts as gone at once: when the new one reads its CONNACK, `open` is 1', r2.openAtAck);
        const r3 = open(b, { clientId: 'another-client-0001' });
        await up(r3);
        await b.publish(CAR, 'to both');
        await until(() => r2.msgs.length === 1 && r3.msgs.length === 1);
        ok(r2.end === null && r3.end === null && b.seen.takeovers === 1 && b.seen.open === 2 && r2.msgs.length === 1 && r3.msgs.length === 1, '10 another client id throws nobody out; a PUBLISH goes to every connection that is up');
        r2.s.end('stop'); r3.s.end('stop');
        await fin(r2); await fin(r3);
        await until(() => b.seen.open === 0);
        is([b.seen.open, b.seen.accepted, b.seen.connects.length, b.seen.disconnects], [0, 3, 3, 2], '10 open, accepted, connects and disconnects count what happened');
        await b.stop();
    }
    {   // one after the other, as fast as it goes: never two at once
        const b = await Broker.start();
        b.script('accept', 'silent', 'accept', { connack: 5, keep: true }, 'no_suback');
        const kinds = [];
        for (let i = 0; i < 24; i++) {
            const r = open(b, { connackMs: 60, subackMs: 60 });
            if (i === 7) r.s.end('stop');                       // one that is ended before it is anything
            await up(r);
            if (r.end === null) r.s.end(i % 2 ? 'renew' : 'stop');
            kinds.push((await fin(r)).why);
        }
        ok(b.seen.maxOpen === 1 && between(b.seen.accepted, 23, 24) && b.seen.connects.length === 23 && kinds.length === 24 && new Set(kinds).size >= 4, '10 24 sessions one after the other, each awaited to its `done`, ended in every way: maxOpen stays 1',
            [b.seen.maxOpen, b.seen.accepted, Array.from(new Set(kinds))]);
        await b.stop();
    }
    {   // what counts as open, and when
        const b = await Broker.start();
        b.script('accept', 'accept', { linger: true });
        const r1 = open(b);
        await up(r1);
        const mute = open(b, { ready: undefined, connectMs: 250, clientId: 'client-canary-0005' });
        await until(() => b.seen.accepted === 2);
        const both = b.seen.open, most = b.seen.maxOpen;
        await fin(mute);
        r1.s.end('stop');
        await fin(r1);
        ok(both === 2 && most === 1, '10 maxOpen is taken when a CONNECT comes: a second socket that never says CONNECT is in `open`, not in maxOpen', [both, most]);
        const r3 = open(b, { closeMs: 700 });
        await up(r3);
        r3.s.end('stop');
        await until(() => b.seen.disconnects === 2);
        await sleep(100);
        const lingering = [b.seen.open, r3.end];
        await fin(r3);
        is(lingering, [0, null], '10 a connection whose client has ended counts as gone at once, also while the broker itself has not closed it yet');
        await b.stop();
    }
    {   // after a refusal the broker closes, unless told to stay: seen by a socket of this check, which does nothing by itself
        const b = await Broker.start();
        b.script({ connack: 5 }, { connack: 5, keep: true });
        const raw = () => new Promise((resolve) => {
            const c = b.connect(), got = { bytes: '', ended: false };
            c.on('connect', () => c.write(hex(CONNECT_HEX)));
            c.on('data', (d) => { got.bytes += d.toString('hex'); });
            c.on('end', () => { got.ended = true; });
            c.on('error', () => {});
            REAL.setTimeout(() => { const v = Object.assign({}, got); c.destroy(); resolve(v); }, 200);
        });
        is([await raw(), await raw()], [{ bytes: '20020005', ended: true }, { bytes: '20020005', ended: false }], '10 after a CONNACK that refuses the broker closes the connection; with keep: true it stays open');
        await b.stop();
    }
    {   // the broker writes down what a client may not send: `other` is not empty by chance
        const b = await Broker.start();
        const send = (bytes) => new Promise((resolve) => {
            const c = b.connect();
            c.on('connect', () => c.write(bytes));
            c.on('error', () => {});
            REAL.setTimeout(() => { c.destroy(); resolve(); }, 120);
        });
        await send(Buffer.concat([hex(CONNECT_HEX), hex(CONNECT_HEX), hex('a205 0002 0001 74'), P('t', 'x'), hex('8001 00'), hex('4003 000100'), hex('c001 00'), hex('e100')]));
        await send(hex('1010 0006 4d5149736470 03 02 003c 0002 6964'));            // the older protocol's name and level
        await send(hex('1014 0004 4d515454 04 06 003c 0002 6964 0001 74 0001 6d'));  // a will
        await send(hex('100f 0004 4d515454 04 02 003c 0002 6964 00'));             // a byte too many
        await send(hex('10 03 00 04 4d'));
        await send(hex('ff ff ff ff ff 01'));
        is(b.seen.other, ['connect: a second one', 'type 10 flags 2 length 5', 'type 3 flags 0 length 4', 'subscribe: malformed', 'type 4 flags 0 length 3', 'type 12 flags 0 length 1', 'type 14 flags 1 length 0',
            'connect: name', 'connect: will', 'connect: bytes left', 'connect: malformed', 'a length of five bytes'],
            '10 what a client may not send is written down in `other`: a second CONNECT, an UNSUBSCRIBE, a PUBLISH, malformed packets, another protocol name, a will, a byte too many');
        is(b.seen.connects.slice(1), [{ level: 3, flags: 2, keepAlive: 60, clientId: 'id', username: null, password: null }, { level: 4, flags: 6, keepAlive: 60, clientId: 'id', username: null, password: null },
            { level: 4, flags: 2, keepAlive: 60, clientId: 'id', username: null, password: null }], '10 ... and such a CONNECT is still read: its level, flags, keep-alive and client id');
        await b.stop();
    }
    {   // who gets a PUBLISH; the script's order
        const b = await Broker.start();
        b.script('no_suback', { suback: 0x80 }, { connack: 2 });
        const r1 = open(b, { clientId: 'client-canary-0001' });
        await until(() => b.seen.subscribes.length === 1 || r1.end);
        const r2 = open(b, { clientId: 'client-canary-0002' });
        await until(() => b.seen.subscribes.length === 2 || r2.end);
        const n = await b.publish(CAR, 'to nobody');
        const r3 = open(b, { clientId: 'client-canary-0003' }), e3 = await fin(r3);
        const r4 = open(b, { clientId: 'client-canary-0004' });
        await up(r4);
        const n4 = await b.publish(CAR, 'to one');
        await until(() => r4.msgs.length === 1);
        r1.s.end('stop'); r4.s.end('stop');
        const ends = [await fin(r1), await fin(r2), e3, await fin(r4)];
        ok(n === 0 && n4 === 1 && !r1.msgs.length && !r2.msgs.length && r4.msgs.length === 1, '10 a connection that is not up gets no PUBLISH; publish() says how many got it', [n, n4]);
        is(ends.map((e) => [e.why, e.phase]).sort(), [['refused', 'connack'], ['refused', 'suback'], ['stop', 'suback'], ['stop', 'up']], '10 the script is used up in the order of the connections; after it every connection is accepted');
        let threw = 0;
        [() => b.script('no such word'), () => b.script(null), () => b.script(7)].forEach((f) => { try { f(); } catch (e) { threw++; } });
        ok(threw === 3, '10 a behaviour that the broker does not know is refused aloud, not played as accept');
        await b.stop();
    }
}

async function main() {
    const out = process.argv.find((x) => x.indexOf('--certs-out=') === 0);
    if (out) {                                                  // only the certificates of section 8, for a machine that has no openssl
        fs.mkdirSync(out.slice(12), { recursive: true });
        const made = !process.env.CARDATA_MQTT_CERTS && certsFor(out.slice(12));
        say(made && made.other ? 'cardata_mqtt_check: certificates written, good for two days' : 'cardata_mqtt_check: no openssl here');
        finished = true;
        process.exit(made && made.other ? 0 : 1);
    }
    const t0 = clockMs();
    const watchdog = REAL.setTimeout(() => bail('cardata_mqtt_check did not finish in 120 s'), 120000);
    watchdog.unref();
    const all = [checkCodec, checkHandshake, checkMessages, checkPieces, checkFlood, checkKeepAlive, checkEnd, checkTls, checkFuse, checkBroker];
    try { for (let i = 0; i < all.length; i++) if (want(i + 1)) await all[i](); } finally { rmAll(); }
    await sleep(50);
    ok(!OUT.foreign.length, '5 over the whole run not a byte went to stdout or stderr but this check\'s own lines: the module logged nothing', OUT.foreign.slice(0, 3));
    ok(!NET_BAD.length, '9 the network fuse: nothing but 127.0.0.1', NET_BAD);
    finished = true;
    say((failed ? 'FAIL' : 'ok') + ' cardata_mqtt_check: ' + passed + ' passed, ' + failed + ' failed (' + ((clockMs() - t0) / 1000).toFixed(1) + ' s)');
    process.exit(failed ? 1 : 0);
}

main();
