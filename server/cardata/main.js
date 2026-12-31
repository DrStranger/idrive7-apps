'use strict';
/**
 * cardata/main.js - the BMW CarData container (server/CARDATA.md): its own process, outbound only, to BMW and nowhere else. It asks BMW
 * what the owner's car says between the trips (the lock, the doors, the windows, the fuel, the tyres) and leaves the answer to the
 * receiver in two files. It alone holds BMW's tokens, and it never asks where the car is.
 *
 *   node server/cardata/main.js                 CARDATA_DATA (default /data/cardata), CARDATA_KEYS (/keys), RECV_BMW_CLIENT_ID (empty: off,
 *                                               not one request), RECV_BMW_STREAM_HOST, RECV_BMW_STREAM_PORT
 *   const C = require('./server/cardata/main'); checks: const c = C.start({ env, over, sink }); ... await c.close();
 *     over: now, sleep(ms) (a virtual clock; its promise may have cancel()), auth, api ('http://127.0.0.1:<port>', a fake BMW),
 *           stream (a function in the place of cardata/mqtt.js session()), connect (() => a socket to a fake broker, for the real
 *           module), mqtt (its timing options), workEveryMs (2000), pulseMs (300000), timeoutMs, closeMs (10000),
 *           at(point) (awaited at code_saved, tokens_answered, refresh_answered, call_counted, poll_answered, create_answered, delete_done)
 *     c.kill()   checks only: everything stops at once and nothing more is written (a SIGKILL)
 *
 * Files (one writer each):
 *   <CARDATA_DATA>/out/status.json   how the connection is: written at every change and every 5 minutes, also when off
 *   <CARDATA_DATA>/out/state.json    the car's values with BMW's own times, and nothing else
 *   <CARDATA_DATA>/out/heard.json    the names of the keys that the stream has brought, ours or not, and how often; never a value.
 *                                    There only once a message has come, gone with «Отключить BMW»
 *   <CARDATA_DATA>/out/faults.json   the entries of the fault memory: control units' addresses and codes, with BMW's own time. There only once
 *                                    BMW has given them, gone with «Отключить BMW» and with another car
 *   <CARDATA_DATA>/out/basic.json    what car it is (basicData, asked once after the login and again after 180 days): the ten values of lib/car_card.js and
 *                                    nothing else of that answer. Gone with «Отключить BMW» and with another car
 *   <CARDATA_DATA>/in/control.json   the receiver's: three counters, the owner's buttons. Read here, never written (the mount is read-only)
 *   <CARDATA_KEYS>/keep.json         0600, ours alone and outside the receiver's data: the tokens, the VIN, the id of our container of
 *                                    keys at BMW, and the ledger of every request of the last 24 hours
 * The order on the disk is what makes a crash harmless (CARDATA.md "What a crash leaves"): a request is counted in the ledger BEFORE it
 * leaves and the count is never taken back; new tokens are saved before anything uses them; a code is shown only once it is saved.
 * Every request to the API goes through ask(), every request for tokens through refreshOnce() or the two steps of «Подключить BMW».
 * The stream is one session of cardata/mqtt.js at a time: the next one starts only after the one before has said that its socket is closed.
 *
 * Never in a log line or under CARDATA_DATA: the VIN, BMW's account id (gcid), the Client ID, a token, the device code, the id of the
 * container, a topic, an error's own text. Never in a log line: the code for the owner, BMW's link, a value of the car, a host.
 * Nothing here throws or exits because of a setting: a container that exits is started again for ever.
 */
const fsp = require('fs').promises;
const path = require('path');
const crypto = require('crypto');
const tls = require('tls');
const Log = require('../lib/log');
const IO = require('../lib/report_io');
const Bad = require('../lib/bad_files');
const Card = require('../lib/car_card');
const B = require('./bmw');
const K = require('./keys');
const P = require('./plan');

const VERSION = '0.50.0';
const UA = 'catrec-cardata/' + VERSION;
const STREAM_HOST = 'customer.streaming-cardata.bmwgroup.com', STREAM_PORT = 9000;
const SCOPE = 'authenticate_user openid cardata:api:read cardata:streaming:read';
const CODE_PATH = '/gcdm/oauth/device/code', TOKEN_PATH = '/gcdm/oauth/token';
const BOX_NAME = 'catrec-state-' + K.KEYS_V, BOX_PURPOSE = 'the car between trips (own server)';
const OURS_RE = /^catrec-state-(0|[1-9]\d{0,5})$/;       // a container of keys that an earlier version of this list made
const CMD = 'на сервере: mkdir -p data/cams/in data/tg data/cardata/in bmw-keys && sudo chown -R 1000:1000 data bmw-keys';
const MIN = P.MIN, HOUR = P.HOUR, DAY = P.DAY;
const T2020 = K.T2020;
const N_MAX = 2147483647, LOST_MAX = 1000000;
const KEEP_MAX = 65536, STATE_MAX = 16384, CONTROL_MAX = 4096;
const FAULTS_FILE = 32768;
const BASIC_FILE = 4096, BASIC_AGE = 180 * DAY, BASIC_FIRST = 2 * MIN, BASIC_SKIP = 30 * MIN;      // after the first poll that brought something; after a request that was not made
const BASIC_NO = 30 * DAY, BASIC_AGAIN = DAY;                    // BMW refused, or its answer says nothing of the car; no verdict
const HEARD_MAX = 262144, HEARD_N = 400, FORMS_N = 8, HEARD_EVERY = MIN;
const CODE_LIFE_S = 1800, TOKEN_LIFE_S = 3600;
const TOKEN_MARGIN = MIN;                         // an API request needs a token good for this long
const STREAM_AGE = 45 * MIN, STREAM_MARGIN = 2 * MIN, STREAM_FIRST = 30000, STREAM_GAP = 10000, STREAM_LONG = 10 * MIN, STREAM_SHORTS = 6;
const STAND = 10 * MIN, CONFIRM_LATE = 30000, CONFIRM_GAP = 30 * MIN;
const DEAF_AFTER = 2 * MIN;
const RETRY_SAVE = 10000;
const COUNTERS = ['connect_n', 'disconnect_n', 'refresh_n'];
const CLASSES = ['p', 'e', 'm', 's'];
const SETUP_WHY = ['no_car', 'many', 'full', 'denied'];
/** OAuth's words for «not now»: no refusal, however often they come. */
const SOFT_WORDS = ['temporarily_unavailable', 'server_error', 'slow_down'];
const LOST_WORDS = ['invalid_grant', 'invalid_client', 'unauthorized_client', 'invalid_token', 'access_denied'];
const CLIENT_RE = /^[A-Za-z0-9-]{8,64}$/;
const HOST_RE = /^([a-z0-9]([a-z0-9-]{0,61}[a-z0-9])?\.)+bmwgroup\.com$/;
/** BMW's page for the owner's code: https, a host under bmwgroup.com, no user, no port, no fragment. */
const LINK_RE = /^https:\/\/([a-z0-9-]+\.)*bmwgroup\.com(\/[A-Za-z0-9\/_.~%?=&+-]{0,300})?$/;
const LINK_MAX = 400;
const TOKEN_RE = /^[\x21-\x7E]{16,8192}$/;        // it goes into a header and an MQTT packet: no space, no control character
const GCID_RE = /^[A-Za-z0-9._-]{4,128}$/;        // it becomes a topic and a client id: no '/', '+', '#'
const DEVICE_RE = /^[\x21-\x7E]{8,2048}$/;
const USER_RE = /^[A-Za-z0-9-]{4,20}$/;
const VERIFIER_RE = /^[A-Za-z0-9_-]{43}$/;
const VIN_RE = /^[A-HJ-NPR-Z0-9]{17}$/;
const BOX_RE = /^[A-Za-z0-9_-]{1,80}$/;
const CID_RE = /^[0-9a-f]{16}$/;
const MARK_RE = /^[0-9a-f]{16}$/;
const LOG_FIELDS = ['wait_s', 'via', 'lag_s'];
const REFUSED = Log.allow(LOG_FIELDS);
const KILLED = { killed: true };                  // thrown through whatever kill() has ended

const isNum = (v) => typeof v === 'number' && isFinite(v);
const isInt = (v) => Number.isSafeInteger(v);
const own = (o, k) => Object.prototype.hasOwnProperty.call(o, k);
const plain = (x) => typeof x === 'object' && x !== null && !Array.isArray(x);
const b64url = (buf) => buf.toString('base64').replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, '');
const sha256 = (s) => crypto.createHash('sha256').update(s).digest();
const linkOf = (v) => (typeof v === 'string' && v.length <= LINK_MAX && LINK_RE.test(v) ? v : null);
const freshPoll = () => ({ try: null, ok: null, fails: 0, confirm: null, confirm_last: null });

/** keep.json before anything is known. */
function emptyKeep() {
    return {
        v: 1, cid: null, applied: { connect_n: 0, disconnect_n: 0, refresh_n: 0 }, pend: null, tok: null, lost: false, lost_n: 0, car: null, box: null,
        calls: [], codes: [], refreshes: [], poll: freshPoll(), setup: { next: 0, fails: 0, denied: 0, why: null }, rest: null,
        refresh: { bad: 0, next: 0 }, proved: false
    };
}

/** keep.json as read (a plain object with v 1): every member checked for its type, a wrong one is its empty value. */
function cleanKeep(x) {
    const k = emptyKeep();
    const ms = (v) => (isInt(v) && v >= 0 ? v : null);
    const cnt = (v, max) => (isInt(v) && v >= 0 && v <= max ? v : 0);
    const str = (v, re) => typeof v === 'string' && re.test(v);
    if (str(x.cid, CID_RE)) k.cid = x.cid;
    if (plain(x.applied)) COUNTERS.forEach((n) => { k.applied[n] = cnt(x.applied[n], N_MAX); });
    const t = x.tok, p = x.pend;
    if (plain(t) && str(t.access, TOKEN_RE) && str(t.refresh, TOKEN_RE) && str(t.id, TOKEN_RE) && str(t.gcid, GCID_RE) && ms(t.got) !== null && ms(t.exp) !== null) {
        k.tok = { access: t.access, refresh: t.refresh, id: t.id, gcid: t.gcid, got: t.got, exp: t.exp, api: t.api === true, stream: t.stream === true };
    } else if (plain(p) && str(p.device, DEVICE_RE) && str(p.verifier, VERIFIER_RE) && str(p.user, USER_RE) && ms(p.exp) !== null && isInt(p.every_s) && p.every_s >= 1 && p.every_s <= 60) {
        k.pend = { device: p.device, verifier: p.verifier, user: p.user, link: linkOf(p.link), exp: p.exp, every_s: p.every_s };
    }
    k.lost = x.lost === true && !k.tok;
    k.lost_n = cnt(x.lost_n, LOST_MAX);
    if (plain(x.car) && str(x.car.vin, VIN_RE) && str(x.car.gcid, GCID_RE)) k.car = { vin: x.car.vin, gcid: x.car.gcid };
    if (plain(x.box) && str(x.box.id, BOX_RE) && isInt(x.box.keys) && x.box.keys >= 0) k.box = { id: x.box.id, keys: x.box.keys };
    const list = (v) => (Array.isArray(v) ? v : []);
    k.calls = list(x.calls).filter((e) => Array.isArray(e) && e.length === 2 && ms(e[0]) !== null && CLASSES.indexOf(e[1]) >= 0).map((e) => [e[0], e[1]]).slice(-P.KEEP);
    k.codes = list(x.codes).filter((v) => ms(v) !== null).slice(-P.KEEP);
    k.refreshes = list(x.refreshes).filter((v) => ms(v) !== null).slice(-P.KEEP);
    if (plain(x.poll)) k.poll = { try: ms(x.poll.try), ok: ms(x.poll.ok), fails: cnt(x.poll.fails, LOST_MAX), confirm: ms(x.poll.confirm), confirm_last: ms(x.poll.confirm_last) };
    if (plain(x.setup)) k.setup = { next: ms(x.setup.next) || 0, fails: cnt(x.setup.fails, LOST_MAX), denied: cnt(x.setup.denied, LOST_MAX), why: SETUP_WHY.indexOf(x.setup.why) >= 0 ? x.setup.why : null };
    k.rest = ms(x.rest);
    if (plain(x.refresh)) k.refresh = { bad: cnt(x.refresh.bad, 5), next: ms(x.refresh.next) || 0 };
    k.proved = x.proved === true;
    return k;
}

function start(opts) {
    const o = opts || {};
    const env = o.env || process.env;
    const over = o.over || {};
    const sink = Log.make(o.sink);
    const now = typeof over.now === 'function' ? over.now : Date.now;
    const pick = (v, d) => (isNum(v) && v > 0 ? v : d);
    const workMs = pick(over.workEveryMs, 2000), pulseMs = pick(over.pulseMs, 5 * MIN), closeMs = pick(over.closeMs, 10000);
    const data = path.resolve(env.CARDATA_DATA ? String(env.CARDATA_DATA) : '/data/cardata');
    const keys = path.resolve(env.CARDATA_KEYS ? String(env.CARDATA_KEYS) : '/keys');
    const out = path.join(data, 'out'), tmpC = path.join(data, 'tmp-c'), inDir = path.join(data, 'in'), keysTmp = path.join(keys, 'tmp');
    const keepFile = path.join(keys, 'keep.json'), statusFile = path.join(out, 'status.json'), stateFile = path.join(out, 'state.json');
    const heardFile = path.join(out, 'heard.json'), faultsFile = path.join(out, 'faults.json'), basicFile = path.join(out, 'basic.json');
    const clientId = String(env.RECV_BMW_CLIENT_ID === undefined || env.RECV_BMW_CLIENT_ID === null ? '' : env.RECV_BMW_CLIENT_ID).trim();
    const cid = sha256(clientId).toString('hex').slice(0, 16);          // what keep.json remembers of it: never the Client ID itself

    /* ---------------- the stream's settings: a bad one is said and the default used ---------------- */

    const badSet = [];
    const hostIn = String(env.RECV_BMW_STREAM_HOST || '').trim().toLowerCase(), portIn = String(env.RECV_BMW_STREAM_PORT || '').trim();
    let host = STREAM_HOST, port = STREAM_PORT;
    if (hostIn) { if (hostIn.length <= 253 && HOST_RE.test(hostIn)) host = hostIn; else badSet.push('RECV_BMW_STREAM_HOST'); }       // the ID token goes there
    if (portIn) { if (/^\d{1,5}$/.test(portIn) && Number(portIn) >= 1 && Number(portIn) <= 65535) port = Number(portIn); else badSet.push('RECV_BMW_STREAM_PORT'); }

    const client = B.make({ auth: over.auth, api: over.api, allowLocal: !!(over.auth || over.api), ua: UA, timeoutMs: over.timeoutMs, now });
    // the real MQTT module is asked for here, not at the top: this file loads and is checked without it
    let session = null;
    try { session = typeof over.stream === 'function' ? over.stream : require('./mqtt').session; } catch (e) { session = null; }
    const dial = typeof over.connect === 'function' ? over.connect : () => tls.connect(require('./mqtt').tlsOptions(host, port));
    const dialReady = typeof over.connect === 'function' ? 'connect' : 'secureConnect';       // plain TCP to a check's broker

    const st = {
        state: 'off', why: null, ready: false, closed: false, killed: false, dataOk: false,
        keep: emptyKeep(), kept: false, f: {}, polled: null, stateDirty: false, heard: null, heardDirty: false, heardAt: -Infinity, faults: null, faultsDirty: false, basic: null, basicSkip: 0,
        stream: { state: 'off', since: null, msg: null, odd: null, next: null },
        set: { host, port }, sess: null, leaving: false, manual: false, kick: false, make: false, old: [], nextAsk: 0,
        dirty: false, dirtyAt: 0, refreshFails: 0, refreshNet: false, quietOff: null, delFor: null, t0: now()
    };
    const log = {};
    ['info', 'warn', 'error'].forEach((lvl) => { log[lvl] = (ev, f) => { if (!st.killed) sink[lvl](ev, f); }; });
    const errName = (e) => String((e && (e.code || e.name)) || 'error').slice(0, 60);       // never an error's message
    const live = () => st.stream.state === 'up' && st.keep.proved === true;

    /** true at most once in ms for that key (a clock that went back does not silence it). */
    const said = Object.create(null);
    function seldom(key, ms) {
        const t = now();
        if (said[key] !== undefined && t >= said[key] && t - said[key] < ms) return false;
        said[key] = t;
        return true;
    }

    /** A check's hold; after kill() nothing goes on. */
    async function at(point) {
        if (typeof over.at === 'function') await over.at(point);
        if (st.killed) throw KILLED;
    }

    /* ---------------- sleeping that close() cuts short ---------------- */

    const sleepers = new Set();
    /** -> { p, wake }: p resolves after ms, or when wake() or close() says so. */
    function nap(ms) {
        if (st.closed) return { p: Promise.resolve(), wake: () => {} };
        const s = { timer: null, v: null, done: null };
        const p = new Promise((resolve) => {
            s.done = () => {
                if (!sleepers.delete(s)) return;
                if (s.timer) clearTimeout(s.timer);
                if (s.v && typeof s.v.cancel === 'function') s.v.cancel();
                resolve();
            };
        });
        sleepers.add(s);
        if (typeof over.sleep === 'function') { s.v = over.sleep(ms); Promise.resolve(s.v).then(s.done, s.done); }
        else s.timer = setTimeout(s.done, Math.max(0, ms));
        return { p, wake: s.done };
    }
    const sleep = (ms) => nap(ms).p;

    /* ---------------- files ---------------- */

    /** The ledgers keep the last 24 hours, and what lies ahead of the clock. */
    function prune() {
        const k = st.keep, t = now();
        k.calls = P.prune(k.calls, t);
        k.codes = P.prune(k.codes, t);
        k.refreshes = P.prune(k.refreshes, t);
    }

    let keepChain = Promise.resolve(true);
    /**
     * keep.json as it stands in memory when its turn comes: one write at a time, in the order asked, so the last one written is the
     * newest. -> false when it could not be written (one warning a minute); never throws.
     */
    function saveKeep() {
        const p = keepChain.then(async () => {
            if (st.killed) return false;
            try {
                prune();
                await IO.writeFile(keepFile, JSON.stringify(st.keep), keysTmp);
                st.dirty = false;
                return true;
            } catch (e) {
                if (seldom('file:keep', MIN)) log.warn('cardata_file', { name: 'keep', reason: errName(e) });
                return false;
            }
        });
        keepChain = p.then(() => true, () => true);
        return p;
    }
    /** What must reach the disk and did not: tried again every 10 s. */
    function later() { st.dirty = true; st.dirtyAt = now(); }

    function setState(state, why) {
        st.state = state;
        st.why = why === undefined ? null : why;
    }

    /** `why` while connected, the first that holds. */
    function whyOn(t) {
        const k = st.keep, lv = live();
        if (k.rest !== null && k.rest > t) return 'limit';
        if (!k.tok || !k.tok.api) return 'denied';
        if (needSetup() ? t >= k.setup.next && !P.room(k.calls, 's', t, lv) : t >= P.due(dueIn(), t).at && !P.room(k.calls, 'p', t, lv)) return 'quota';
        if (k.setup.why) return k.setup.why;
        if (k.refresh.bad > 0) return 'denied';
        if (k.poll.fails > 0 || k.setup.fails > 0 || st.refreshNet) return 'net';
        if (k.poll.ok === null) return 'setup';
        return null;
    }

    /** When the next API request is planned, or null. */
    function nextPlan(t) {
        const k = st.keep, lv = live();
        if (st.state !== 'on' || !k.tok || !k.tok.api) return null;
        let when, cls = 'p';
        if (needSetup()) { when = k.setup.next; cls = 's'; } else {
            let d = P.due(dueIn(), t);
            if (d.cls === 'e' && !P.room(k.calls, 'e', t, lv)) d = P.due(Object.assign(dueIn(), { confirm: null, msg: null }), t);
            when = d.at;
        }
        if (!P.room(k.calls, cls, t, lv)) when = Math.max(when, P.roomAt(k.calls, cls, t, lv));
        if (k.rest !== null && k.rest > t) when = Math.max(when, k.rest);
        if (k.tok.exp - t < TOKEN_MARGIN && k.refresh.next > t) when = Math.max(when, k.refresh.next);
        return isInt(when) && when >= T2020 ? Math.min(when, t + 2 * DAY) : null;
    }

    function statusObj() {
        const k = st.keep, t = now(), S = st.stream;
        return {
            v: 1, at: t, state: st.state, why: st.state === 'on' ? whyOn(t) : st.why,
            code: st.state === 'wait' && k.pend ? { user: k.pend.user, link: k.pend.link, exp: k.pend.exp } : null,
            lost_n: k.lost_n,
            applied: { connect_n: k.applied.connect_n, disconnect_n: k.applied.disconnect_n, refresh_n: k.applied.refresh_n },
            api: {
                ok: k.poll.ok, try: k.poll.try, next: nextPlan(t), every_s: (live() ? P.PACE_LIVE : P.PACE) / 1000,
                rest: k.rest !== null && k.rest > t ? k.rest : null, used: P.used(k.calls, t), hand: P.hand(k.calls, t)
            },
            stream: { state: S.state, proved: k.proved === true, since: S.since, msg: S.msg, odd: S.odd, next: S.next },
            ...(st.kept ? { kept: true } : {})                              // off, and a login of BMW's is still in the keys folder
        };
    }

    let statusChain = Promise.resolve(true), statusKey = null;
    /** status.json when anything but its time has changed, or when `pulse` says so. One write at a time. */
    function sync(pulse) {
        const p = statusChain.then(async () => {
            if (st.killed || !st.dataOk) return false;
            const s = statusObj(), key = JSON.stringify(Object.assign({}, s, { at: null }));
            if (!pulse && key === statusKey) return true;
            try {
                await IO.writeJson(statusFile, s, tmpC);
                statusKey = key;
                return true;
            } catch (e) {
                statusKey = null;                                          // tried again at the next look
                if (seldom('file:status', MIN)) log.warn('cardata_file', { name: 'status', reason: errName(e) });
                return false;
            }
        });
        statusChain = p.then(() => true, () => true);
        return p;
    }

    let stateChain = Promise.resolve(true);
    /** state.json as it stands when its turn comes. One write at a time. */
    function writeState() {
        st.stateDirty = false;
        const p = stateChain.then(async () => {
            if (st.killed || !st.dataOk) return false;
            try {
                await IO.writeJson(stateFile, { v: 1, at: now(), polled: st.polled, f: st.f }, tmpC);
                return true;
            } catch (e) {
                st.stateDirty = true;
                if (seldom('file:state', MIN)) log.warn('cardata_file', { name: 'state', reason: errName(e) });
                return false;
            }
        });
        stateChain = p.then(() => true, () => true);
        return p;
    }
    async function emptyState() {
        st.f = {};
        st.polled = null;
        st.heard = null;
        st.faults = null;
        st.basic = null;
        await writeHeard();
        await writeFaults();
        await writeBasic();
        return writeState();
    }

    /* ---------------- the entries of the fault memory ---------------- */

    let faultsChain = Promise.resolve(true);
    /** faults.json as it stands when its turn comes; with none known there is no such file. One write at a time. */
    function writeFaults() {
        st.faultsDirty = false;
        const p = faultsChain.then(async () => {
            if (st.killed || !st.dataOk) return false;
            try {
                if (st.faults) await IO.writeJson(faultsFile, st.faults, tmpC); else await IO.removeFile(out, 'faults.json');
                return true;
            } catch (e) {
                st.faultsDirty = true;
                if (seldom('file:faults', MIN)) log.warn('cardata_file', { name: 'faults', reason: errName(e) });
                return false;
            }
        });
        faultsChain = p.then(() => true, () => true);
        return p;
    }

    /**
     * A mark of the car for faults.json: the same for the same car, so that the receiver never mixes two histories, and of no use to anybody
     * else: its key is the Client ID, which only this process has. Nothing of it is kept in keep.json: 0.42.0 would drop it there, and after
     * a way back and forth the history of the faults would begin anew.
     */
    const carMark = () => crypto.createHmac('sha256', clientId).update(st.keep.car.vin).digest('hex').slice(0, 16);

    /** What a value of BMW's says of the fault memory. The newest wins; at the same time a list that came whole over one that did not. */
    function holdFaults(x) {
        const cur = st.faults;
        if (x.f !== 'dtc_n' || !st.keep.car || (cur && !(x.t > cur.at || (x.t === cur.at && x.whole && !cur.whole)))) return;
        st.faults = { v: 1, at: x.t, n: x.v, whole: x.whole, car: carMark(), list: x.list };
        st.faultsDirty = true;
        log.info('cardata_faults', { n: x.list.length, result: x.whole ? 'ok' : 'cut' });
    }

    /** faults.json read back. Of another car, or not as we write it: as none. */
    async function readFaults() {
        const r = await IO.readJsonEx(faultsFile, FAULTS_FILE), v = r.value, t = now();
        st.faults = null;
        st.faultsDirty = r.why !== 'missing';                              // what is not taken here goes from the disk too
        if (!plain(v) || v.v !== 1 || !isInt(v.at) || v.at < T2020 || v.at > t + 10 * MIN || !K.valid('dtc_n', v.n) || !Array.isArray(v.list) || v.list.length > K.FAULTS_MAX) return;
        if (!st.keep.car || typeof v.car !== 'string' || !MARK_RE.test(v.car) || v.car !== carMark()) return;
        if (!v.list.every((e) => Array.isArray(e) && e.length === 2 && isInt(e[0]) && e[0] >= 0 && e[0] <= 255 && /^[0-9A-F]{6}$/.test(e[1]))) return;
        st.faultsDirty = false;
        st.faults = { v: 1, at: v.at, n: v.n, whole: v.whole === true, car: v.car, list: v.list };
    }

    /* ---------------- what car it is ---------------- */

    /** basic.json as it stands: { v, at: when it was answered last, next: not asked again before, car, card | null }; never asked: no such file. Only the work loop writes it. -> false when it could not be done */
    async function writeBasic() {
        if (st.killed || !st.dataOk) return false;
        try {
            if (st.basic) await IO.writeJson(basicFile, st.basic, tmpC); else await IO.removeFile(out, 'basic.json');
            return true;
        } catch (e) {
            if (seldom('file:basic', MIN)) log.warn('cardata_file', { name: 'basic', reason: errName(e) });
            return false;
        }
    }

    /** basic.json read back. Of another car, or not as we write it: taken away, and asked again. */
    async function readBasic() {
        const r = await IO.readJsonEx(basicFile, BASIC_FILE), v = r.value, t = now();
        st.basic = null;
        if (r.why === 'missing') return;
        if (plain(v) && v.v === 1 && isInt(v.at) && v.at >= T2020 && v.at <= t + 10 * MIN && (v.card === null || plain(v.card)) && st.keep.car && v.car === carMark()) {
            st.basic = { v: 1, at: v.at, next: isInt(v.next) && v.next >= v.at ? Math.min(v.next, v.at + BASIC_AGE) : v.at + BASIC_AGE, car: v.car, card: v.card === null ? null : Card.clean(v.card, new Date(t).getUTCFullYear()) };
        } else await writeBasic();
    }

    /** When it is to be asked: some time after the first poll, then 180 days after the answer; a refusal has its own wait. */
    function basicAt() {
        const k = st.keep;
        return k.poll.ok === null || k.poll.fails > 0 ? Infinity : Math.max(st.basicSkip, st.basic ? st.basic.next : k.poll.ok + BASIC_FIRST);
    }

    /**
     * One request, only when nothing else is due, and whatever comes of it stays here: no wait of the polls, no reason on the page. It takes no new token
     * for itself (bare). The answer has much more in it (options, colour, country): it is dropped with the answer.
     */
    async function basic() {
        const k = st.keep, vin = k.car.vin, a = await ask('s', 'basic', 'GET', '/customers/vehicles/' + encodeURIComponent(vin) + '/basicData', null, { bare: true, fits: (j) => plain(j) });
        const t = now();
        if (a.skip) { st.basicSkip = t + BASIC_SKIP; return; }
        if (cutShort(a) || !k.car || k.car.vin !== vin) return;
        const card = a.v === 'ok' ? Card.ofBasic(a.r.json, new Date(t).getUTCFullYear()) : null;
        // (what was known of the car stays when there is no better answer; in memory in any case, so that a full disk makes no second request)
        st.basic = { v: 1, at: t, next: t + (card ? BASIC_AGE : a.v === 'ok' || a.v === 'denied' ? BASIC_NO : BASIC_AGAIN), car: carMark(), card: card || (st.basic ? st.basic.card : null) };
        await writeBasic();
        apiLog('basic', 's', a, a.v === 'ok' ? { n: card ? Card.MEMBERS.filter((m) => card[m] !== null).length : 0 } : {});
    }

    /* ---------------- which keys the stream brings: names and counts, for choosing what to show next ---------------- */

    let heardChain = Promise.resolve(true);
    /** heard.json as it stands when its turn comes; with nothing heard there is no such file. One write at a time. */
    function writeHeard() {
        st.heardDirty = false;
        st.heardAt = st.heard ? now() : -Infinity;                         // the first message is written with the next pass
        const p = heardChain.then(async () => {
            if (st.killed || !st.dataOk) return false;
            try {
                if (st.heard) await IO.writeJson(heardFile, st.heard, tmpC); else await IO.removeFile(out, 'heard.json');
                return true;
            } catch (e) {
                st.heardDirty = true;
                if (seldom('file:heard', MIN)) log.warn('cardata_file', { name: 'heard', reason: errName(e) });
                return false;
            }
        });
        heardChain = p.then(() => true, () => true);
        return p;
    }

    /** heard.json read back: the counts go on after a restart. What does not fit is left out alone. */
    async function readHeard() {
        const r = await IO.readJsonEx(heardFile, HEARD_MAX), v = r.value, t = now();
        st.heard = null;
        const time = (x) => isInt(x) && x >= T2020 && x <= t + 10 * MIN, count = (x) => isInt(x) && x >= 1 && x <= N_MAX;
        if (!plain(v) || v.v !== 1 || !time(v.since) || !count(v.msgs) || !plain(v.keys) || !plain(v.forms)) return;
        const h = { v: 1, since: v.since, at: time(v.at) ? v.at : v.since, msgs: v.msgs, more: isInt(v.more) && v.more >= 0 && v.more <= N_MAX ? v.more : 0, forms: {}, keys: {} };
        Object.keys(v.forms).slice(0, FORMS_N).forEach((n) => { if (/^[A-Za-z_: \/]{1,900}$/.test(n) && count(v.forms[n])) h.forms[n] = v.forms[n]; });
        Object.keys(v.keys).slice(0, HEARD_N).forEach((n) => {
            const x = v.keys[n];
            if (K.heardName(n) && plain(x) && count(x.n) && time(x.first) && time(x.last)) h.keys[n] = { n: x.n, first: x.first, last: x.last };
        });
        st.heard = h;
    }

    /** The names in one message of our car. Its values are not looked at. */
    function hear(obj, t) {
        const got = K.names(obj);
        if (!st.heard) st.heard = { v: 1, since: t, at: t, msgs: 0, more: 0, forms: {}, keys: {} };
        const h = st.heard, up = (n) => Math.min(N_MAX, n + 1);
        h.msgs = up(h.msgs);
        h.at = t;
        if (own(h.forms, got.form)) h.forms[got.form] = up(h.forms[got.form]);
        else if (Object.keys(h.forms).length < FORMS_N) h.forms[got.form] = 1;
        got.names.forEach((n) => {
            if (own(h.keys, n)) { h.keys[n].n = up(h.keys[n].n); h.keys[n].last = t; }
            else if (Object.keys(h.keys).length < HEARD_N) h.keys[n] = { n: 1, first: t, last: t };
            else h.more = up(h.more);
        });
        st.heardDirty = true;
    }

    /** state.json read back: the baseline of «the newest time wins», so a restart neither blanks the page nor needs a poll. */
    async function readState() {
        const r = await IO.readJsonEx(stateFile, STATE_MAX), v = r.value, t = now();
        st.f = {};
        st.polled = null;
        if (!plain(v) || v.v !== 1) return;
        if (isInt(v.polled) && v.polled >= T2020 && v.polled <= t + 10 * MIN) st.polled = v.polled;
        if (!plain(v.f)) return;
        Object.keys(K.FIELDS).forEach((name) => {
            const x = own(v.f, name) ? v.f[name] : null;
            if (plain(x) && isInt(x.t) && x.t >= T2020 && x.t <= t + 10 * MIN && K.valid(name, x.v)) st.f[name] = { v: x.v, t: x.t };
        });
    }

    /** The owner's buttons, as the receiver wrote them: { connect_n, disconnect_n, refresh_n } or null («no press»). */
    async function readControl() {
        if (!(await IO.realDir(inDir))) return null;
        const r = await IO.readJsonEx(path.join(inDir, 'control.json'), CONTROL_MAX), c = r.value;
        if (r.why === 'missing') return null;
        if (!r.why && plain(c) && c.v === 1 && COUNTERS.every((n) => isInt(c[n]) && c[n] >= 0 && c[n] <= N_MAX)) {
            return { connect_n: c.connect_n, disconnect_n: c.disconnect_n, refresh_n: c.refresh_n };
        }
        if (seldom('file:control', MIN)) log.warn('cardata_file', { name: 'control', reason: r.why || 'broken' });
        return null;
    }

    /** out/ and tmp-c/: made, the tmp emptied by name, a probe written. Nothing can be said without them: a warning a minute, again. */
    async function dataReady() {
        while (!st.closed) {
            try {
                await IO.ensureDir(out);
                await IO.clearTmp(tmpC);
                await IO.writeJson(path.join(out, '.probe.json'), {}, tmpC);
                await IO.removeFile(out, '.probe.json');
                st.dataOk = true;
                return true;
            } catch (e) {
                if (seldom('dir:data', MIN)) log.warn('cardata_dir', { name: 'data', reason: errName(e), msg: CMD });
                await sleep(MIN);
            }
        }
        return false;
    }

    /** The keys folder: a real folder that is not inside the data folder, with its tmp, writable, then 0700. -> null, or why not. */
    async function keysTrouble() {
        try {
            if (!(await IO.realDir(keys))) return (await fsp.lstat(keys).then(() => 'unsafe_dir', (e) => errName(e)));
            const rk = await fsp.realpath(keys), rd = await fsp.realpath(data);
            if (rk === rd || rk.indexOf(rd + path.sep) === 0) return 'unsafe_dir';         // the receiver would see it, the backup would copy it
            await IO.clearTmp(keysTmp);
            await IO.writeJson(path.join(keys, '.probe.json'), {}, keysTmp);
            await IO.removeFile(keys, '.probe.json');
            await fsp.chmod(keys, 0o700);
            return null;
        } catch (e) {
            return errName(e);
        }
    }

    /**
     * keep.json into memory. -> null, or why it cannot be used now (it is then never written over). Missing: a first start, the
     * buttons pressed before it are history. Broken: set aside as keep.json.bad (one, the last), then as missing.
     */
    async function loadKeep() {
        const r = await IO.readJsonEx(keepFile, KEEP_MAX);
        if (!r.why && plain(r.value) && r.value.v === 1) { st.keep = cleanKeep(r.value); return null; }
        if (r.why && r.why !== 'missing' && r.why !== 'broken') return r.why;
        if (r.why !== 'missing') {
            try {
                await fsp.rename(keepFile, keepFile + '.bad');
                await fsp.chmod(keepFile + '.bad', 0o600);
            } catch (e) { return errName(e); }
            log.warn('cardata_file', { name: 'keep', reason: 'broken' });
        }
        st.keep = emptyKeep();
        const ctl = await readControl();
        if (ctl) st.keep.applied = ctl;
        return (await saveKeep()) ? null : 'write';
    }

    /* ---------------- the clock ---------------- */

    /**
     * Times that lie ahead of the clock were written while it ran ahead. A «last time» counts as now, a wait is never longer than the
     * longest wait there is. The ledgers are left as they are: an entry ahead of the clock is inside every window (plan.js).
     */
    function mendClock() {
        const t = now(), k = st.keep, S = st.stream;
        if (t < T2020) return;
        ['try', 'ok', 'confirm_last'].forEach((n) => { if (k.poll[n] !== null && k.poll[n] > t) k.poll[n] = t; });
        if (k.setup.next > t + 6 * HOUR) k.setup.next = t + 6 * HOUR;
        if (k.refresh.next > t + 6 * HOUR) k.refresh.next = t + 6 * HOUR;
        if (k.rest !== null && k.rest > t + DAY) k.rest = t + DAY;
        if (st.basicSkip > t + BASIC_SKIP) st.basicSkip = t + BASIC_SKIP;
        if (k.pend && k.pend.exp > t + CODE_LIFE_S * 1000) k.pend.exp = t + CODE_LIFE_S * 1000;
        if (k.tok) {
            if (k.tok.got > t) k.tok.got = t;
            if (k.tok.exp > t + TOKEN_LIFE_S * 1000) k.tok.exp = t + TOKEN_LIFE_S * 1000;
        }
        if (S.since !== null && S.since > t) S.since = t;
        if (S.msg !== null && S.msg > t) S.msg = t;
        if (S.odd !== null && S.odd > t) S.odd = t;
        if (st.nextAsk > t + MIN) st.nextAsk = t + MIN;
    }

    /* ---------------- what is told once in a while ---------------- */

    /** A value of BMW's that was not understood: once a day a field and reason. */
    function note(field, why, detail) {
        if (seldom('value:' + field + ':' + why, DAY)) log.warn('cardata_value', Object.assign({ name: field, why }, detail ? { detail } : {}));
    }

    let seenAt = [];
    /** A lock, a door, a window or a lid came: how, and how long after BMW's own time. 60 lines an hour at most. */
    function seen(x, via, t) {
        seenAt = seenAt.filter((v) => v <= t && t - v < HOUR);
        if (seenAt.length >= 60) return;
        seenAt.push(t);
        log.info('cardata_seen', { name: x.f, via, lag_s: Math.max(0, Math.round((t - x.t) / 1000)) });
    }

    let strangers = '';
    /** Services of BMW's that no row of the table is for (lib/health_rows.js BMW_TITLES, BMW_IDS): their numbers alone, said once, so that it can learn them. */
    function strange(list) {
        const ids = list.filter((x) => x.code === null).map((x) => x.id).sort((a, b) => a - b).join(' ');
        if (!ids || ids === strangers) return;
        strangers = ids;
        log.info('cardata_seen', { name: 'cbs', detail: ids });
    }

    const drops = { car: 0, json: 0, shape: 0, big: 0, rate: 0 };
    let dropSaid = -Infinity;
    /** Stream messages that were not taken: one line a minute at most, of the commonest reason. */
    function dropped(why, n) {
        if (why) drops[why] += n > 0 ? n : 1;
        const t = now(), top = Object.keys(drops).sort((a, b) => drops[b] - drops[a])[0];
        if (!drops[top] || (t >= dropSaid && t - dropSaid < MIN)) return;
        dropSaid = t;
        log.warn('cardata_stream', { result: 'drop', n: drops[top], why: top });
        drops[top] = 0;
    }

    /* ---------------- «Подключить BMW»: the code, the owner's approval ---------------- */

    /** A press that this state has no use for: only marked. */
    async function mark(kind, n) {
        const a = st.keep.applied, was = a[kind + '_n'];
        a[kind + '_n'] = n;
        if (!(await saveKeep())) { a[kind + '_n'] = was; return; }
        log.info('cardata_ctl', { kind, n, result: 'skip', why: st.state });
    }

    /** What BMW answered to the request for a code, when all of it fits; else null. */
    function codeOf(j) {
        const secs = (v, min, max, dflt) => (v === undefined || v === null ? dflt : isNum(v) && v >= min && v <= max ? Math.floor(v) : typeof v === 'string' && /^\d{1,5}$/.test(v) && Number(v) >= min && Number(v) <= max ? Number(v) : null);
        const device = typeof j.device_code === 'string' && DEVICE_RE.test(j.device_code) ? j.device_code : null;
        const user = typeof j.user_code === 'string' && USER_RE.test(j.user_code) ? j.user_code : null;
        const life = secs(j.expires_in, 30, 3600, 300), every = secs(j.interval, 1, 60, 5);
        if (!device || !user || life === null || every === null) return null;
        // BMW's link, when it is one of BMW's and gives nothing away
        const clean = (v) => { const l = linkOf(v); return l && l.indexOf(clientId) < 0 && l.indexOf(device) < 0 && l.indexOf(encodeURIComponent(device)) < 0 ? l : null; };
        return { device, user, life, every, link: clean(j.verification_uri_complete) || clean(j.verification_uri) };
    }

    async function connect(n) {
        const k = st.keep;
        if (st.state !== 'ready' && st.state !== 'lost') return mark('connect', n);
        const was = { n: k.applied.connect_n, lost: k.lost };
        k.applied.connect_n = n;
        k.lost = false;
        if (!(await saveKeep())) { k.applied.connect_n = was.n; k.lost = was.lost; return undefined; }
        setState('ready', null);
        log.info('cardata_ctl', { kind: 'connect', n, result: 'ok' });
        const t = now();
        if (!P.codeRoom(k.codes, t)) {
            setState('ready', 'often');
            log.warn('cardata_auth', { kind: 'code', result: 'often' });
            return undefined;
        }
        k.codes.push(t);
        if (!(await saveKeep())) { k.codes.splice(k.codes.lastIndexOf(t), 1); setState('ready', 'net'); return undefined; }
        const verifier = b64url(crypto.randomBytes(32));
        const r = await client.form(CODE_PATH, {
            client_id: clientId, response_type: 'device_code', scope: SCOPE, code_challenge: b64url(sha256(verifier)), code_challenge_method: 'S256'
        });
        if (st.killed) throw KILLED;
        const got = r.status === 200 && plain(r.json) ? codeOf(r.json) : null;
        if (!got) {
            const refused = r.status >= 400 && r.status < 500 && r.status !== 429;
            setState('ready', refused ? 'refused' : 'net');
            log.warn('cardata_auth', { kind: 'code', result: refused ? 'refused' : 'again', status: r.status, why: refused ? B.word(r) : r.status === 200 ? 'shape' : null, code: r.net, ms: r.ms });
            return undefined;
        }
        k.pend = { device: got.device, verifier, user: got.user, link: got.link, exp: now() + Math.min(got.life, CODE_LIFE_S) * 1000, every_s: got.every };
        k.cid = cid;
        if (!(await saveKeep())) { k.pend = null; setState('ready', 'net'); return undefined; }
        await at('code_saved');                                          // the code is shown only once it is on the disk
        st.nextAsk = now() + got.every * 1000;
        setState('wait', null);
        log.info('cardata_auth', { kind: 'code', result: 'ok', status: 200, why: got.link ? null : 'no_link', ms: r.ms });
        return undefined;
    }

    /**
     * A token answer, when all of it fits; else null. had: the set we hold (a refresh): what it does not repeat stays as it was.
     * Each token is printable ASCII without a space: it goes into a header and into an MQTT packet.
     */
    function tokensOf(j, had) {
        if (!plain(j)) return null;
        const one = (name, re, dflt) => (!own(j, name) || j[name] === null ? dflt : typeof j[name] === 'string' && re.test(j[name]) ? j[name] : null);
        const access = one('access_token', TOKEN_RE, null), refresh = one('refresh_token', TOKEN_RE, had ? had.refresh : null);
        const id = one('id_token', TOKEN_RE, had ? had.id : null), gcid = one('gcid', GCID_RE, had ? had.gcid : null);
        if (!access || !refresh || !id || !gcid || (had && gcid !== had.gcid)) return null;
        const e = own(j, 'expires_in') ? (typeof j.expires_in === 'string' && /^\d{1,6}$/.test(j.expires_in) ? Number(j.expires_in) : j.expires_in) : null;
        const words = own(j, 'scope') && typeof j.scope === 'string' ? j.scope.split(/\s+/) : null;
        return {
            access, refresh, id, gcid, life: Math.min(isNum(e) && e > 0 ? Math.floor(e) : TOKEN_LIFE_S, TOKEN_LIFE_S),
            api: words ? words.indexOf('cardata:api:read') >= 0 : had ? had.api : true,
            stream: words ? words.indexOf('cardata:streaming:read') >= 0 : had ? had.stream : true
        };
    }
    const tokOf = (got, t) => ({ access: got.access, refresh: got.refresh, id: got.id, gcid: got.gcid, got: t, exp: t + got.life * 1000, api: got.api, stream: got.stream });

    /** While the owner is asked to approve: the token address, every pend.every_s, until the code runs out. */
    async function askToken() {
        const k = st.keep, pend = k.pend;
        const end = async (why, r) => {
            k.pend = null;
            if (!(await saveKeep())) later();
            setState('ready', why);
            log.warn('cardata_auth', Object.assign({ kind: 'token', result: why === 'net' ? 'again' : why }, r ? { status: r.status, why: r.status === 200 ? 'shape' : B.word(r), ms: r.ms } : {}));
        };
        if (!pend || now() >= pend.exp) return end('expired', null);
        if (now() < st.nextAsk) return undefined;
        const r = await client.form(TOKEN_PATH, { grant_type: 'urn:ietf:params:oauth:grant-type:device_code', client_id: clientId, device_code: pend.device, code_verifier: pend.verifier });
        if (st.killed) throw KILLED;
        if (k.pend !== pend || st.state !== 'wait') return undefined;
        const t = now();
        if (r.status === 200) {
            const got = tokensOf(r.json, null);
            if (!got) return end('net', r);
            await at('tokens_answered');
            const other = !k.car || k.car.gcid !== got.gcid;              // another account: its car and its container of keys are not ours
            k.tok = tokOf(got, t);
            k.pend = null;
            k.lost = false;
            k.proved = false;
            k.poll = Object.assign(freshPoll(), { confirm_last: k.poll.confirm_last });
            k.setup = { next: t, fails: 0, denied: 0, why: null };
            k.refresh = { bad: 0, next: 0 };
            if (other) { k.car = null; k.box = null; }
            st.refreshFails = 0;
            st.refreshNet = false;
            st.make = false;
            st.old = [];
            st.anew = true;                                                // the stream is tried at once: the owner may have mended the portal
            if (!(await saveKeep())) later();                              // it works on in memory; the write is tried again
            if (other) await emptyState();
            setState('on', null);
            log.info('cardata_auth', { kind: 'token', result: 'ok', status: 200, ms: r.ms });
            return undefined;
        }
        const w = B.word(r), refused = r.status >= 400 && r.status < 500 && r.status !== 429;
        if (refused && w === 'authorization_pending') { st.nextAsk = t + pend.every_s * 1000; return undefined; }
        if (refused && w === 'slow_down') {
            pend.every_s = Math.min(60, pend.every_s + 5);
            st.nextAsk = t + pend.every_s * 1000;
            await saveKeep();
            return undefined;
        }
        if (refused && w && SOFT_WORDS.indexOf(w) < 0) return end(w === 'expired_token' ? 'expired' : w === 'access_denied' ? 'denied' : 'refused', r);
        st.nextAsk = t + Math.max(pend.every_s, 15) * 1000;                // no answer, 5xx, 429, a page without a word: again, until the code runs out
        if (seldom('auth:token', MIN)) log.warn('cardata_auth', { kind: 'token', result: 'again', status: r.status, code: r.net, ms: r.ms });
        return undefined;
    }

    /* ---------------- the refresh ---------------- */

    /** BMW no longer takes our refresh token: the tokens go, the car and the container's id stay for the next connect. */
    async function lose(r) {
        const k = st.keep;
        k.tok = null;
        k.pend = null;
        k.lost = true;
        k.lost_n = Math.min(LOST_MAX, k.lost_n + 1);
        if (k.proved) k.proved = false;
        if (!(await saveKeep())) later();
        setState('lost', null);
        if (st.sess) st.sess.end('stop');
        log.warn('cardata_auth', { kind: 'refresh', result: 'lost', status: r.status, why: B.word(r), ms: r.ms });
        return false;
    }

    let refreshing = null;
    /**
     * New tokens for the refresh token: one request at a time, whoever asks (the work loop and the stream loop await the same promise).
     * -> true when the tokens in memory are new. Never at a start; at most 48 in 24 hours, written down before each.
     */
    function refreshOnce() {
        if (!refreshing) {
            const p = doRefresh();
            refreshing = p;
            p.then(() => { if (refreshing === p) refreshing = null; }, () => { if (refreshing === p) refreshing = null; });
        }
        return refreshing;
    }
    async function doRefresh() {
        const k = st.keep, tok = k.tok;
        if (st.state !== 'on' || !tok || st.killed) return false;
        if (st.dirty && !(await saveKeep())) return false;                 // no second refresh until the first one is on the disk
        const t0 = now();
        if (t0 < k.refresh.next) return false;
        if (!P.refreshRoom(k.refreshes, t0)) {
            if (seldom('auth:often', HOUR)) log.warn('cardata_auth', { kind: 'refresh', result: 'often' });
            return false;
        }
        k.refreshes.push(t0);
        if (!(await saveKeep())) { k.refreshes.splice(k.refreshes.lastIndexOf(t0), 1); return false; }
        const r = await client.form(TOKEN_PATH, { grant_type: 'refresh_token', refresh_token: tok.refresh, client_id: clientId });
        if (st.killed) throw KILLED;
        if (k.tok !== tok) return false;                                   // forgotten meanwhile («Отключить BMW»)
        const t = now(), got = r.status === 200 ? tokensOf(r.json, tok) : null;
        if (got) {
            await at('refresh_answered');
            // on the disk before anything uses it: BMW has forgotten the old refresh token by now
            k.tok = tokOf(got, t);
            k.refresh = { bad: 0, next: 0 };
            st.refreshFails = 0;
            st.refreshNet = false;
            if (!(await saveKeep())) later();
            log.info('cardata_auth', { kind: 'refresh', result: 'ok', status: 200, ms: r.ms });
            return true;
        }
        const w = B.word(r);
        if ((r.status === 400 || r.status === 401) && LOST_WORDS.indexOf(w) >= 0) return lose(r);
        let wait;
        if (r.status >= 400 && r.status < 500 && r.status !== 429) {       // a refusal we do not know: not lost at once, but not for ever either
            // the fifth in a row is final when BMW says a word of OAuth's; a page without one (a proxy's, a maintenance front's) only
            // when the tokens are two days old: the login is good for two weeks, and nothing brings it back but the owner
            k.refresh.bad = Math.min(5, k.refresh.bad + 1);
            if (k.refresh.bad >= 5 && ((w && SOFT_WORDS.indexOf(w) < 0) || t - tok.got >= 2 * P.DAY)) return lose(r);
            wait = P.REFRESH_BAD[Math.min(k.refresh.bad, P.REFRESH_BAD.length) - 1];
        } else if (r.status === 429) {
            wait = isNum(r.retryAfter) ? Math.min(6 * HOUR, Math.max(MIN, r.retryAfter)) : 10 * MIN;
            st.refreshNet = true;
        } else {                                                           // no answer, 5xx, 3xx, a 200 that does not fit: never lost
            st.refreshFails++;
            wait = P.REFRESH_NET[Math.min(st.refreshFails, P.REFRESH_NET.length) - 1];
            st.refreshNet = true;
        }
        k.refresh.next = t + wait;
        await saveKeep();
        log.warn('cardata_auth', { kind: 'refresh', result: r.status >= 400 && r.status < 500 && r.status !== 429 ? 'refused' : 'again', status: r.status, why: r.status === 200 ? 'shape' : w, code: r.net, ms: r.ms });
        return false;
    }

    /* ---------------- the API: one gate ---------------- */

    const needSetup = () => { const k = st.keep; return !k.car || !k.box || k.box.keys !== K.KEYS_V || st.old.length > 0; };
    const dueIn = () => { const k = st.keep; return { try: k.poll.try, fails: k.poll.fails, live: live(), msg: st.quietOff !== null && st.quietOff === st.stream.msg ? null : st.stream.msg, confirm: k.poll.confirm }; };

    /** A request that was not made, said once in ten minutes a kind and reason. */
    function skip(kind, why) {
        if (seldom('skip:' + kind + ':' + why, 10 * MIN)) log.info('cardata_api', { kind, result: 'skip', why, used: P.used(st.keep.calls, now()) });
        return { skip: why };
    }

    /**
     * Every request to the API. cls: its class in the ledger; kind: its name in the log; q: { fits, ms, poll, confirm, bare }.
     * In this order: BMW's rest, our own ledger, a token good for a minute (else one refresh), the count written to the disk, the
     * request. A 401: one refresh and the same once more, counted again. The count is never taken back.
     * -> { skip } when nothing left, else { r, v: 'ok' | 'limit' | 'denied' | 'again', t: when it was counted }
     */
    async function ask(cls, kind, method, pth, body, q) {
        let refreshed = false, last = null;
        for (;;) {
            const k = st.keep, t = now();
            const out = (why) => (last ? { r: last.r, v: 'again', t: last.t } : why === 'state' || why === 'token' ? { skip: why } : skip(kind, why));
            if (st.closed || st.state !== 'on' || !k.tok) return out('state');
            if (k.rest !== null && t < k.rest) return out('rest');
            if (!P.room(k.calls, cls, t, live())) return out('quota');
            if (refreshing) { await refreshing.catch(() => false); continue; }      // tokens that are on their way to the disk are not used yet
            if (!refreshed && !last && k.tok.exp - t < TOKEN_MARGIN) {
                if (q.bare) return out('token');
                refreshed = true;
                if (!(await refreshOnce())) return out('token');
                continue;                                                  // time has passed: from the top
            }
            const entry = [t, cls], was = { try: k.poll.try, last: k.poll.confirm_last };
            k.calls.push(entry);
            if (q.poll) { k.poll.try = t; if (q.confirm) k.poll.confirm_last = t; }
            if (!(await saveKeep())) {                                     // a request whose count could not be saved is not sent
                const i = k.calls.indexOf(entry);
                if (i >= 0) k.calls.splice(i, 1);
                if (q.poll) { k.poll.try = was.try; k.poll.confirm_last = was.last; }
                return out('disk');
            }
            await at('call_counted');
            const tok = k.tok;
            if (!tok) return out('state');
            const r = await client.call(method, pth, tok.access, body, q.ms);
            if (st.killed) throw KILLED;
            let v = B.verdict(r, q.fits);
            if (v === 'token') {
                if (last || q.bare) v = 'denied';                          // a second 401: BMW refuses
                else {
                    last = { r, t };
                    log.warn('cardata_api', { kind, result: 'token', status: 401, code: B.cu(r), why: cls, used: P.used(k.calls, now()), ms: r.ms });
                    if (st.closed || !(await refreshOnce())) return { r, v: 'again', t };
                    continue;
                }
            }
            if (v === 'limit') {                                           // BMW's day is used up: written down before anything else
                k.rest = P.restUntil(now(), r.retryAfter);
                if (!(await saveKeep())) later();
            }
            return { r, v, t };
        }
    }

    function apiLog(kind, cls, a, more) {
        const r = a.r;
        log[a.v === 'ok' ? 'info' : 'warn']('cardata_api', Object.assign({ kind, result: a.v, status: r.status, code: B.cu(r) || r.net, why: cls, used: P.used(st.keep.calls, now()), ms: r.ms }, more || {}));
    }
    const cutShort = (a) => st.closed && a.r && a.r.net === 'closed';       // close() dropped it: no verdict, the count stays

    /** A start-up call that brought no result: its wait. */
    async function setupTrouble(kind, a) {
        const k = st.keep, t = now();
        let wait = null;
        if (a.v === 'limit') wait = k.rest - t;
        else if (a.v === 'denied') {
            k.setup.why = 'denied';
            k.setup.denied = Math.min(LOST_MAX, k.setup.denied + 1);
            wait = P.deniedWait(k.setup.denied);
            k.setup.next = t + wait;
        } else {
            k.setup.fails = Math.min(LOST_MAX, k.setup.fails + 1);
            wait = P.setupWait(k.setup.fails);
            k.setup.next = t + wait;
        }
        if (!(await saveKeep())) later();
        apiLog(kind, 's', a, { wait_s: Math.round(wait / 1000) });
    }

    /** The owner's car: the one VIN he is the main user of. */
    async function mappings() {
        const k = st.keep;
        const a = await ask('s', 'mappings', 'GET', '/customers/vehicles/mappings', null, { fits: (j) => plain(j) || Array.isArray(j) });
        if (a.skip || cutShort(a)) return;
        if (a.v !== 'ok' || !k.tok) { await setupTrouble('mappings', a); return; }
        const vins = [];
        (Array.isArray(a.r.json) ? a.r.json : [a.r.json]).slice(0, 20).forEach((m) => {
            if (plain(m) && m.mappingType === 'PRIMARY' && typeof m.vin === 'string' && VIN_RE.test(m.vin) && vins.indexOf(m.vin) < 0) vins.push(m.vin);
        });
        k.setup.fails = 0;
        if (vins.length === 1) {
            k.car = { vin: vins[0], gcid: k.tok.gcid };
            k.proved = false;
            if (k.setup.why !== 'denied') k.setup.why = null;
        } else {                                                           // none, or several: asked again in six hours and at «Обновить»
            k.setup.why = vins.length ? 'many' : 'no_car';
            k.setup.next = now() + 6 * HOUR;
        }
        if (!(await saveKeep())) later();
        if (k.car) await emptyState();                                     // a new VIN: nothing we held is its
        apiLog('mappings', 's', a, { n: vins.length });
    }

    /** The containers of an answer: a list under `containers`, a bare list, or none at all said in another way (null, an empty object); null: another shape. */
    const boxesOf = (j) => (Array.isArray(j) ? j : !plain(j) ? null : Array.isArray(j.containers) ? j.containers : j.containers === null || !Object.keys(j).length ? [] : null);

    /** Our container of keys at BMW, found by its name: one made just before a crash is taken again, never made twice. */
    async function containers() {
        const k = st.keep;
        const a = await ask('s', 'containers', 'GET', '/customers/containers', null, { fits: (j) => boxesOf(j) !== null });
        if (a.skip || cutShort(a)) return;
        const all = a.r.status === 204 ? [] : a.v === 'ok' ? boxesOf(a.r.json) : null;
        if (all === null) { await setupTrouble('containers', a); return; }
        let mine = null;
        const old = [];
        all.slice(0, 50).forEach((c) => {
            if (!plain(c) || typeof c.name !== 'string' || c.state === 'DELETED' || typeof c.containerId !== 'string' || !BOX_RE.test(c.containerId)) return;
            if (c.name === BOX_NAME) { if (!mine) mine = c.containerId; } else if (OURS_RE.test(c.name) && old.indexOf(c.containerId) < 0) old.push(c.containerId);
        });
        k.setup.fails = 0;
        st.old = old.slice(0, 2);                                          // of another version of the list: removed, best effort. No other one is touched
        if (mine) {
            k.box = { id: mine, keys: K.KEYS_V };
            if (k.setup.why !== 'denied') k.setup.why = null;
            if (!(await saveKeep())) later();
        } else st.make = true;
        apiLog('containers', 's', a, { n: mine ? 1 : 0 });
    }

    async function create() {
        const k = st.keep;
        st.make = false;                                                   // whatever comes back: the next look lists first
        const a = await ask('s', 'create', 'POST', '/customers/containers', { name: BOX_NAME, purpose: BOX_PURPOSE, technicalDescriptors: K.LIST },
            { fits: (j) => plain(j) && typeof j.containerId === 'string' && BOX_RE.test(j.containerId) });
        if (a.skip) { st.make = true; return; }
        await at('create_answered');
        if (cutShort(a)) return;
        if (a.v === 'ok') {
            k.box = { id: a.r.json.containerId, keys: K.KEYS_V };
            k.setup.fails = 0;
            if (k.setup.why !== 'denied') k.setup.why = null;
            if (!(await saveKeep())) later();
            apiLog('create', 's', a);
            return;
        }
        if (a.v === 'denied' && B.cu(a.r) === 'CU-124') {                  // BMW's ten containers are taken
            k.setup.why = 'full';
            k.setup.next = now() + 6 * HOUR;
            if (!(await saveKeep())) later();
            apiLog('create', 's', a, { wait_s: 6 * 3600 });
            return;
        }
        await setupTrouble('create', a);
    }

    async function removeOld() {
        const id = st.old.shift();
        const a = await ask('s', 'delete', 'DELETE', '/customers/containers/' + encodeURIComponent(id), null, { bare: true });
        if (!a.skip && !cutShort(a)) apiLog('delete', 's', a);
    }

    /** The start-up calls, one request a pass: the car, then our container of keys (found, else made), then the old ones away. */
    function setUp() {
        const k = st.keep;
        if (!k.car) return mappings();
        if (!k.box || k.box.keys !== K.KEYS_V) return st.make ? create() : containers();
        return removeOld();
    }

    /** When a state that deserves a warning is to be looked at by a poll: ten minutes after BMW's own time of it, and no poll has seen it that old. */
    function confirmLook() {
        const k = st.keep, from = K.badSince(st.f);
        if (from !== null && !(st.polled !== null && st.polled - from >= STAND)) k.poll.confirm = Math.max(from + STAND + CONFIRM_LATE, (k.poll.confirm_last || 0) + CONFIRM_GAP);
        else k.poll.confirm = null;
    }

    /** One telematic poll. why: P.due()'s word, or 'hand' for «Обновить». */
    async function poll(cls, why) {
        const k = st.keep;
        const pth = '/customers/vehicles/' + encodeURIComponent(k.car.vin) + '/telematicData?containerId=' + encodeURIComponent(k.box.id);
        const a = await ask(cls, 'poll', 'GET', pth, null, { poll: true, confirm: why === 'confirm', fits: (j) => plain(j) && own(j, 'telematicData') && plain(j.telematicData) });
        if (a.skip) {
            // an event poll that has no room is dropped; the regular one stands
            if (a.skip === 'quota' && why === 'confirm') k.poll.confirm = null;
            if (a.skip === 'quota' && why === 'quiet') st.quietOff = st.stream.msg;
            return;
        }
        await at('poll_answered');
        if (cutShort(a)) return;
        const t = now();
        if (a.v === 'ok') {
            let n = 0, deaf = false;
            const before = k.poll.ok, S = st.stream;
            // the stream was up and had its time, and yet the poll is the one that brings it
            const missed = (x, cur) => k.proved && S.state === 'up' && S.since !== null && x.t >= S.since + DEAF_AFTER && t - x.t >= DEAF_AFTER && (!cur || x.t > cur.t);
            K.fromApi(a.r.json, t, note).forEach((x) => {
                holdFaults(x);                                             // before the merge: the time may be one we have, from before there was a list
                const watch = K.WATCH.indexOf(x.f) >= 0, cur = own(st.f, x.f) ? st.f[x.f] : null;
                if (watch && missed(x, cur) && (!cur || cur.v !== x.v)) deaf = true;
                // or the car was driven, and the stream has said nothing since the poll before this one
                if (x.f === 'odo_km' && cur && x.v > cur.v && missed(x, cur) && (S.msg === null || (before !== null && S.msg < before))) deaf = true;
                if (!K.merge(st.f, x)) return;
                if (x.f === 'cbs') { strange(x.v); return; }                  // (the same value of BMW's as service_ym: counted once)
                n++;
                if (watch) seen(x, 'poll', t);
            });
            k.poll.fails = 0;
            k.poll.ok = a.t;
            k.setup.denied = 0;
            if (k.setup.why === 'denied') k.setup.why = null;
            st.polled = a.t;
            if (deaf) { k.proved = false; log.warn('cardata_stream', { result: 'deaf' }); }
            confirmLook();
            await writeState();
            if (!(await saveKeep())) later();
            if (st.faultsDirty) await writeFaults();
            apiLog('poll', cls, a, { n });
            return;
        }
        let wait = null;
        if (a.v === 'limit') wait = k.rest - t;
        else if (a.v === 'denied') {                                       // the next try lists the containers again, takes or makes ours, then polls
            k.box = { id: k.box.id, keys: 0 };                             // its id stays, so that «Отключить BMW» can delete it
            st.make = false;
            k.setup.why = 'denied';
            k.setup.denied = Math.min(LOST_MAX, k.setup.denied + 1);
            wait = P.deniedWait(k.setup.denied);
            k.setup.next = t + wait;
        } else {
            k.poll.fails = Math.min(LOST_MAX, k.poll.fails + 1);
            confirmLook();                                                 // the next confirming poll is half an hour after this one, not at once
        }
        if (!(await saveKeep())) later();
        apiLog('poll', cls, a, wait === null ? {} : { wait_s: Math.round(wait / 1000) });
    }

    /* ---------------- «Отключить BMW» ---------------- */

    async function disconnect(n) {
        const k = st.keep;
        if (st.state === 'wait') {                                         // «Отменить»: only the code goes
            const pend = k.pend, was = k.applied.disconnect_n;
            k.pend = null;
            k.applied.disconnect_n = n;
            if (!(await saveKeep())) { k.pend = pend; k.applied.disconnect_n = was; return undefined; }
            setState('ready', null);
            log.info('cardata_ctl', { kind: 'disconnect', n, result: 'ok', why: 'cancel' });
            return undefined;
        }
        if (st.state !== 'on' && st.state !== 'lost') return mark('disconnect', n);
        st.leaving = true;                                                 // no new stream session from here on
        try {
            const s = st.sess;
            if (s) { s.end('stop'); await s.done; }
            if (refreshing) await refreshing.catch(() => false);
            if (st.state === 'on' && k.tok && k.box && st.delFor !== k.box.id) {
                const id = k.box.id;
                const a = await ask('s', 'delete', 'DELETE', '/customers/containers/' + encodeURIComponent(id), null, { bare: true, ms: 15000 });
                if (!a.skip) {
                    st.delFor = id;                                        // once: whatever BMW said, the rest is its own clean-up
                    if (!cutShort(a)) apiLog('delete', 's', a);
                    await at('delete_done');
                }
            }
            if (st.closed) return undefined;
            const was = JSON.stringify(k);
            k.tok = null; k.pend = null; k.car = null; k.box = null; k.lost = false; k.proved = false;
            k.applied.disconnect_n = n;
            k.poll = freshPoll();
            k.setup = { next: 0, fails: 0, denied: 0, why: null };
            k.refresh = { bad: 0, next: 0 };
            if (!(await saveKeep())) {                                     // nothing is forgotten until it is forgotten on the disk
                const back = cleanKeep(JSON.parse(was));
                Object.keys(back).forEach((name) => { if (name !== 'calls' && name !== 'codes' && name !== 'refreshes' && name !== 'rest') k[name] = back[name]; });
                return undefined;
            }
            if (!(await dropBad())) log.warn('cardata_file', { name: 'keep.json.bad', reason: 'stays' });       // (and is looked at again every hour)
            st.make = false; st.old = []; st.manual = false; st.delFor = null; st.refreshFails = 0; st.refreshNet = false; st.quietOff = null;
            await emptyState();
            setState('ready', null);
            log.info('cardata_ctl', { kind: 'disconnect', n, result: 'ok' });
        } finally {
            st.leaving = false;
        }
        return undefined;
    }

    const dropBad = async () => { try { return await Bad.drop(keys, 'keep.json') >= 0; } catch (e) { return false; } };

    /** Off, no usable Client ID: does the keys folder hold anything of a login? */
    async function holds(r) {
        if (!(await IO.realDir(keys))) return false;
        const k = st.keep, clean = !r.why && plain(r.value) && r.value.v === 1;
        if (!clean) { const ctl = await readControl(); if (ctl) k.applied = ctl; }      // the buttons pressed before are history, as in loadKeep()
        return (clean ? !!(k.tok || k.pend || k.car || k.box || k.lost) : r.why !== 'missing') || (await IO.listFiles(keys, /^keep\.json\.bad/).catch(() => [])).length > 0;
    }

    /** «Отключить BMW» without a Client ID: everything of the login goes off this disk, and BMW is not asked (no request leaves in that state). -> it is gone */
    async function forgetHere(n) {
        const why = await keysTrouble();
        if (why) {
            if (seldom('dir:keys', MIN)) log.warn('cardata_dir', { name: 'keys', reason: why, msg: CMD });
            return false;
        }
        const was = st.keep;
        st.keep = Object.assign(emptyKeep(), { applied: Object.assign({}, was.applied, { disconnect_n: n }), lost_n: was.lost_n, calls: was.calls, codes: was.codes, refreshes: was.refreshes, rest: was.rest });
        if (!(await saveKeep()) || !(await dropBad())) { st.keep = Object.assign({}, was); return false; }
        st.kept = false;
        await emptyState();
        log.info('cardata_ctl', { kind: 'disconnect', n, result: 'ok', why: st.why });
        return true;
    }

    /* ---------------- the work loop: the buttons, the code, the calls ---------------- */

    async function pass() {
        mendClock();
        dropped(null);
        if (seldom('bad:keep', HOUR)) await Bad.old(keys, ['keep.json'], now());       // a broken one is kept for 60 days
        if (st.dirty && now() - st.dirtyAt >= RETRY_SAVE) { st.dirtyAt = now(); await saveKeep(); }
        const k = st.keep, ctl = await readControl();
        if (ctl) {
            if (ctl.disconnect_n > k.applied.disconnect_n) await disconnect(ctl.disconnect_n);
            if (!st.closed && ctl.connect_n > k.applied.connect_n) await connect(ctl.connect_n);
            if (!st.closed && ctl.refresh_n > k.applied.refresh_n) {
                const was = k.applied.refresh_n, on = st.state === 'on';
                k.applied.refresh_n = ctl.refresh_n;
                if (!(await saveKeep())) k.applied.refresh_n = was;
                else {
                    if (on) { st.manual = true; st.kick = true; if (k.setup.next > now()) k.setup.next = now(); }
                    log.info('cardata_ctl', { kind: 'refresh', n: ctl.refresh_n, result: on ? 'ok' : 'skip', why: on ? null : st.state });
                }
            }
        }
        if (st.closed) return;
        if (st.state === 'wait') { await askToken(); return; }
        if (st.state !== 'on') return;
        if (st.stateDirty) writeState();                                   // what the stream changed besides the lock and the doors
        if (st.faultsDirty && !st.dirty) writeFaults();
        const t = now();
        if (st.heardDirty && (t < st.heardAt || t - st.heardAt >= HEARD_EVERY)) writeHeard();
        if (k.rest !== null && t < k.rest) { st.manual = false; return; }
        if (!k.tok || !k.tok.api) { st.manual = false; return; }
        if (needSetup()) {
            st.manual = false;                                             // the press has hurried the start-up call
            if (t >= k.setup.next) await setUp();
            return;
        }
        if (st.manual) {
            st.manual = false;
            if (k.poll.try === null || t - k.poll.try >= P.FRESH) { await poll('m', 'hand'); return; }      // else the press is spent
        }
        const d = P.due(dueIn(), t);
        if (t >= d.at) await poll(d.cls, d.why);
        else if (t >= basicAt()) await basic();
    }

    async function workLoop() {
        while (!st.closed) {
            try { await pass(); } catch (e) {
                if (e === KILLED || st.killed) return;
                log.error('cardata_main', { name: 'work', msg: errName(e) });
            }
            await sync();
            await sleep(workMs);
        }
    }

    /* ---------------- the stream: one session at a time ---------------- */

    function setStream(state, next) {
        const S = st.stream;
        if (S.state !== state) { S.state = state; S.since = state === 'off' ? null : now(); }
        if (state === 'off') { S.msg = null; S.odd = null; }
        S.next = next === undefined ? null : next;
    }

    /** A message of our car that we cannot read: the page says that they come, else the owner would think that the car is silent. */
    function odd(why) { st.stream.odd = now(); dropped(why); }

    /** A message of the stream: only of our car's topic, only JSON of a form we know, only our keys; the newest time of a field wins. */
    function onMessage(tp, payload, topic, vin) {
        try {
            if (st.closed || st.state !== 'on') return;
            if (tp !== topic) { dropped('car'); return; }
            let obj = null;
            try { obj = JSON.parse(Buffer.isBuffer(payload) ? payload.toString('utf8') : String(payload)); } catch (e) { odd('json'); return; }
            if (!plain(obj) && !Array.isArray(obj)) { odd('json'); return; }
            const t = now(), got = K.fromStream(obj, vin, t, note);
            if (got === null) { dropped('car'); return; }
            hear(obj, t);
            if (!got.length && !K.knownForm(obj)) { odd('shape'); return; }
            st.stream.msg = t;                                             // the car speaks, though perhaps not of what we ask
            if (!got.length) return;                                        // only keys we do not use, or none with a value: heard.json has their names, the log needs no word
            let any = false, watch = false, look = false, said = false;
            got.forEach((x) => {
                holdFaults(x);
                if (!K.merge(st.f, x)) return;
                any = true;
                if (x.f === 'cbs') strange(x.v);
                if (K.WATCH.indexOf(x.f) >= 0) { watch = true; look = true; if (x.v !== null) said = true; seen(x, 'stream', t); } else if (K.CLOCKS.indexOf(x.f) >= 0) look = true;
            });
            if (!any) return;
            if (said && !st.keep.proved) {                                 // the stream does bring the lock and the doors
                st.keep.proved = true;
                saveKeep();
                log.info('cardata_stream', { result: 'proved' });
            }
            if (look) confirmLook();
            if (watch) writeState(); else st.stateDirty = true;            // at once; the rest with the next pass of the work loop
        } catch (e) { /* nothing of a message may end the session */ }
    }

    async function streamLoop() {
        const S = st.stream;
        let next = st.t0 + STREAM_FIRST, fails = 0, denied = 0, short = 0, open = 0, started = 0, renewed = false;
        /** One look: a wait, a refresh, or one whole session from its start to the end of its socket. */
        const turn = async () => {
            const k = st.keep, t = now();
            if (st.state !== 'on' || !k.car || !k.tok || st.leaving || !session) { setStream('off'); await sleep(5000); return; }
            if (!k.tok.stream) { setStream('unset'); await sleep(MIN); return; }       // only a new «Подключить BMW» changes the scope
            if (st.anew) { st.anew = false; st.kick = true; fails = 0; denied = 0; short = 0; }
            if (st.kick) {                                                     // «Обновить» ends a wait; the counts stay
                st.kick = false;
                next = Math.min(next, Math.max(t, started + STREAM_GAP, st.t0 + STREAM_FIRST));
                if (S.next !== null) S.next = next;
            }
            if (t < next) {
                if (S.state === 'off' || S.state === 'unset') setStream('wait', next);
                await sleep(Math.min(next - t, 5000));
                return;
            }
            if (refreshing) { await refreshing.catch(() => false); return; }
            if (!renewed && (t - k.tok.got >= STREAM_AGE || k.tok.exp - t < STREAM_MARGIN)) {      // the ID token is the password: a fresh one first
                const ok = await refreshOnce();
                if (ok) renewed = true;                                        // once: tokens that BMW gives for under two minutes are used as they are
                else if (!st.closed && st.state === 'on') { fails++; next = now() + P.streamWait('fail', fails); setStream('wait', next); }
                return;
            }
            renewed = false;
            if (open !== 0) { log.error('cardata_main', { name: 'stream', msg: 'two sessions' }); await sleep(MIN); return; }
            open = 1;
            started = t;
            const tok = k.tok, vin = k.car.vin, topic = tok.gcid + '/' + vin;
            let ended = false, wake = null, s = null;
            try {
                s = session(Object.assign({}, plain(over.mqtt) ? over.mqtt : {}, {
                    connect: dial, ready: dialReady, clientId: tok.gcid, username: tok.gcid, password: tok.id, topic: tok.gcid + '/+',
                    onUp: () => {
                        if (S.state !== 'up') { S.state = 'up'; S.since = now(); }       // after our own renewal the run goes on
                        S.next = null;
                        log.info('cardata_stream', { result: 'up' });
                        sync();
                    },
                    onMessage: (tp, payload) => onMessage(tp, payload, topic, vin)
                }));
            } catch (e) { s = null; }
            if (!s || !s.done || typeof s.end !== 'function') { open = 0; next = now() + HOUR; setStream('wait', next); log.error('cardata_stream', { result: 'bad_arg', wait_s: 3600 }); return; }
            st.sess = s;
            s.done.then(() => { ended = true; if (wake) wake(); }, () => { ended = true; if (wake) wake(); });
            while (!ended) {
                const t2 = now(), cur = st.keep.tok;
                st.kick = false;                                               // there is no wait to end
                if (st.closed || st.state !== 'on' || st.leaving || !cur) { s.end('stop'); break; }
                if (t2 >= tok.got + STREAM_AGE) {                              // the token's hour: new tokens first, then a new connection
                    const newer = cur !== tok && !refreshing && t2 - cur.got < STREAM_AGE && cur.exp - t2 >= STREAM_MARGIN;
                    const ok = newer || await refreshOnce();
                    if (ended) break;
                    if (ok && !st.closed && st.state === 'on') { s.end('renew'); break; }
                    // not ok: the session stays; the refresh has its own waits
                }
                const z = nap(5000);
                wake = z.wake;
                if (ended) z.wake();
                await z.p;
                wake = null;
            }
            let end = null;
            try { end = await s.done; } catch (e) { end = null; }
            st.sess = null;
            open = 0;
            if (st.killed) return;
            const why = end && typeof end.why === 'string' ? end.why : 'closed', upMs = end && isNum(end.upMs) ? end.upMs : 0, t3 = now();
            const base = { result: why, status: end && isInt(end.connack) ? end.connack : null, code: end && typeof end.errno === 'string' ? end.errno.slice(0, 40) : null, n: end && isInt(end.msgs) ? end.msgs : 0, ms: upMs };
            if (end && end.skipped > 0) dropped('big', end.skipped);
            if (end && end.dropped > 0) dropped('rate', end.dropped);
            if (why === 'renew') {
                if (upMs >= STREAM_LONG) { fails = 0; denied = 0; short = 0; }     // a good session, whoever ended it
                next = Math.max(t3, started + STREAM_GAP); S.next = null;
                log.info('cardata_stream', base);
                return;
            }
            if (why === 'stop') { next = Math.max(next, started + STREAM_GAP); setStream('off'); log.info('cardata_stream', base); return; }
            if (why === 'bad_arg') { next = t3 + HOUR; setStream('wait', next); log.error('cardata_stream', Object.assign(base, { wait_s: 3600 })); return; }
            let as = why;
            if (why !== 'unauthorized' && why !== 'refused') {
                if (upMs >= STREAM_LONG) { fails = 0; denied = 0; short = 0; } else { fails++; if (end && end.phase === 'up') short++; }
                if (short >= STREAM_SHORTS) as = 'unauthorized';               // accepted and thrown out again and again: someone else takes the place
                else {
                    next = Math.max(started + STREAM_GAP, t3 + P.streamWait('fail', fails));
                    setStream('wait', next);
                    log.warn('cardata_stream', Object.assign(base, { wait_s: Math.round((next - t3) / 1000) }));
                    return;
                }
            }
            denied++;
            if (as === 'unauthorized' && denied === 1 && st.keep.tok && t3 - st.keep.tok.got > 5 * MIN) await refreshOnce();
            if (st.killed) return;
            next = now() + P.streamWait('deny', as === 'refused' ? denied + 1 : denied);
            setStream('refused', next);
            log.warn('cardata_stream', Object.assign(base, { wait_s: Math.round((next - now()) / 1000) }));
        };
        while (!st.closed) {
            try { await turn(); } catch (e) {
                if (e === KILLED || st.killed) return;
                log.error('cardata_main', { name: 'stream', msg: errName(e) });
                await sleep(MIN);
            }
            sync();                                                            // what the turn changed is in status.json at once
        }
        setStream('off');
    }

    async function pulseLoop() {
        while (!st.closed) {
            await sleep(pulseMs);
            if (!st.closed) await sync(true);
        }
    }

    /* ---------------- start, stop ---------------- */

    /**
     * Off: the pulse alone, not one request, no socket. The buttons pressed meanwhile are history (the receiver refuses them anyway).
     * again(): looked at every minute; true ends the wait.
     */
    async function offLoop(why, again) {
        let pulseAt = now() + pulseMs;
        const history = async () => {
            const ctl = await readControl();
            if (ctl && st.kept && ctl.disconnect_n > st.keep.applied.disconnect_n && !(await forgetHere(ctl.disconnect_n))) return;      // (tried again)
            if (ctl) COUNTERS.forEach((n) => { if (ctl[n] > st.keep.applied[n]) st.keep.applied[n] = ctl[n]; });
        };
        setState('off', why);
        await history();
        log.info('cardata_start', { version: VERSION, result: 'off', why });
        await sync(true);
        st.ready = true;
        while (!st.closed) {
            await sleep(again ? Math.min(MIN, pulseMs) : st.kept ? workMs : pulseMs);
            if (st.closed) break;
            if (again && await again()) { st.ready = false; return true; }
            await history();
            const beat = now() >= pulseAt || now() < pulseAt - pulseMs;
            if (beat) pulseAt = now() + pulseMs;
            await sync(beat);
        }
        return false;
    }

    async function main() {
        badSet.forEach((name) => log.warn('cardata_setting', { name }));
        if (!session) log.error('cardata_main', { name: 'stream', msg: 'no mqtt module' });          // the polls go on without it
        if (!(await dataReady())) return;
        if (!clientId || !CLIENT_RE.test(clientId) || !client.usable) {
            // BMW is not wanted, or the Client ID cannot be one: the keys folder is not needed and not touched; what is known of it is read
            const r = await IO.readJsonEx(keepFile, KEEP_MAX);
            if (!r.why && plain(r.value) && r.value.v === 1) st.keep = cleanKeep(r.value);
            if (r.why === 'missing' || (!r.why && !st.keep.tok && !st.keep.lost)) await emptyState(); else await readState();
            st.kept = await holds(r);
            await offLoop(clientId ? 'bad_id' : 'no_id', null);
            return;
        }
        // the keys folder and keep.json: nothing is asked of BMW until both can be used
        let trouble = null;
        const usable = async () => {
            const dir = await keysTrouble(), file = dir ? null : await loadKeep();
            trouble = dir || file;
            if (trouble && seldom('dir:keys', MIN)) {
                if (dir) log.warn('cardata_dir', { name: 'keys', reason: dir, msg: CMD }); else log.warn('cardata_file', { name: 'keep', reason: file });
            }
            return !trouble;
        };
        if (!(await usable()) && !(await offLoop('keys_dir', usable))) return;
        if (st.closed) return;
        const k = st.keep, t = now();
        mendClock();
        if ((k.tok || k.pend) && k.cid !== cid) {                              // another Client ID in .env: the old login is not its
            k.tok = null; k.pend = null; k.car = null; k.box = null; k.proved = false; k.lost = false;
            k.poll = freshPoll();
            k.cid = cid;
            if (!(await saveKeep())) later();
            setState('ready', 'changed');
            await dropBad();
        } else if (k.tok) setState('on', null);
        else if (k.pend && k.pend.exp > t) { st.nextAsk = t + k.pend.every_s * 1000; setState('wait', null); }      // the same code goes on
        else if (k.pend) { k.pend = null; if (!(await saveKeep())) later(); setState(k.lost ? 'lost' : 'ready', k.lost ? null : 'expired'); }
        else if (k.lost) setState('lost', null);
        else setState('ready', null);
        if (k.tok || k.lost) { await readState(); await readHeard(); await readFaults(); await readBasic(); confirmLook(); } else await emptyState();
        st.t0 = now();
        log.info('cardata_start', { version: VERSION, result: st.state, why: st.state === 'on' ? whyOn(now()) : st.why });
        await sync(true);
        st.ready = true;
        await Promise.all([workLoop(), streamLoop(), pulseLoop()]);
    }

    const running = main().catch((e) => { if (e !== KILLED && !st.killed) sink.error('cardata_main', { name: 'main', msg: errName(e) }); });

    let closing = null;
    /** SIGTERM: the stream ends, the API's requests go, a token request that is on the wire is waited for and its answer saved. */
    function close() {
        if (closing) return closing;
        closing = (async () => {
            st.closed = true;
            if (st.sess) { try { st.sess.end('stop'); } catch (e) { /* gone */ } }
            client.close();
            sleepers.forEach((s) => s.done());
            const within = async (ms) => {                                 // -> true when the loops did not end in that time
                let timer = null;
                const late = await Promise.race([running.then(() => false), new Promise((r) => { timer = setTimeout(() => r(true), ms); })]);
                clearTimeout(timer);
                return late;
            };
            if (await within(closeMs)) { client.kill(); await within(Math.max(1000, closeMs / 4)); }
            await stateChain;
            if (st.stateDirty && !st.killed) await writeState();
            await heardChain;
            if (st.heardDirty && !st.killed) await writeHeard();
            await faultsChain;
            if (st.dirty && !st.killed) await saveKeep();                  // tokens that so far are only in memory
            await keepChain;
            if (st.faultsDirty && !st.killed) await writeFaults();
            await sync(true);
            log.info('cardata_stop', {});
        })();
        return closing;
    }

    /** Checks only: a SIGKILL. Everything stops at once and nothing more is written. */
    function kill() {
        st.killed = true;
        st.closed = true;
        client.kill();
        if (st.sess) { try { st.sess.end('stop'); } catch (e) { /* gone */ } }
        sleepers.forEach((s) => s.done());
        return running;
    }

    return { close, kill, state: st, running };
}

module.exports = { start, VERSION, LOG_FIELDS, REFUSED };

if (require.main === module) {
    const log = Log.make();
    process.on('uncaughtException', (e) => log.error('uncaught', { msg: String((e && (e.code || e.name)) || 'error').slice(0, 60) }));
    process.on('unhandledRejection', (e) => log.error('unhandled', { msg: String((e && (e.code || e.name)) || 'error').slice(0, 60) }));
    const c = start({ env: process.env });
    const stop = (sig) => { log.info('stop', { reason: sig }); c.close().then(() => process.exit(0)); };
    process.on('SIGTERM', () => stop('SIGTERM'));
    process.on('SIGINT', () => stop('SIGINT'));
}
