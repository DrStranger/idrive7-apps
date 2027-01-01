'use strict';
/**
 * main.js - the camera builder, a process of its own (compose service "cams", server/CAMS.md): outbound requests only,
 * ./data/cams mounted and nothing else, no key and no trip ever seen. It fetches the open sources on a schedule, keeps
 * the last good answer of each source per country, merges them with the owner's own records into one base per country
 * and builds the packs the receiver hands to the car (data/cams/out/packs, shared/cams_pack.js).
 *
 *   node --max-old-space-size=384 server/cams/main.js      settings from the environment:
 *       CAMS_DATA (/data/cams), RECV_TZ (UTC), RECV_CAMS (on | off), RECV_CAMS_OVERPASS (own mirrors, https, comma-separated)
 *   const C = require('./server/cams/main');               tests: const c = await C.start({ env, over, sink }); await c.pass(); await c.close();
 *       over: now, sleep, random, endpoints (Overpass mirrors), allowHttpLocal, urls ({ source: { key: url } }), dataDir,
 *             timeouts ({ connect, overpass, other } ms), noTimer
 *
 * A loop, not cron: a pass every 30 s (cheap: due dates and the mtimes of in/). Serbia once a day at a random minute
 * between 03:00 and 05:00 RECV_TZ (the minute's seed is kept in status.json: stable across restarts); the neighbours
 * (tier 2) every 3 days; the rest of Europe every 7 days; the official feeds every 7 days, South Tyrol's day list every
 * 6 h. A job that failed runs again 12 h after its try, twice, then at its term. The first pass after a start takes
 * whatever is older than its term or was never fetched (a large country taken with 0 cameras counts as never fetched;
 * big countries go in bbox tiles: fetchOsm). A change of in/ (the
 * owner's page) rebuilds from the cache without the network, also between the tries of a long job. Writes only
 * data/cams/out/ and its own tmp-b/; reads data/cams/in/ (the receiver's; mounted read-only in compose).
 *
 * Crashes and restarts (review S-1, O-2 of 17.12.2026): a job's try is written to status.json before its first
 * request, so a job that killed the process (memory, docker's SIGKILL, a reboot) counts as tried: it runs again an hour
 * after that try, and after a second unfinished start only at its next term (shown on /cams). The pulse (status.json
 * every 5 min) goes on during a job, with the job and its try (review O-3). close() cuts the request on the wire.
 * What a restart keeps (server/CAMS.md "What a restart keeps"): status.json is written whole and read back by loadState,
 * also with RECV_CAMS=off (0.36.0 wrote an empty one over it then: every country fetched again once back on). A field
 * that /cams shows must be read back there or be computed before this process's first write.
 * What a lost or damaged file costs (server/CAMS.md "A lost or damaged file"): requests, never cameras. What status.json
 * and current.json said of the published bases and packs is taken from these themselves (pubOf, recoverFiles, readPacks); a
 * country whose cache or base cannot be read stays as published (rebuildCountry, publish).
 * Memory (review O-1): the bases stay on disk (out/db); a rebuild reads one country at a time.
 *
 * The open packs (0.49.0; server/CAMS.md "Packs without the bought bases"): a car that does not carry «моя машина» gets packs in which no bought
 * base (SCDB, POIbase: role paid) had a part. A country that has records of one is merged a second time without them (out/open/<CC>.json.gz: a
 * limit or a red light that only a bought base knew is not there either), and the sets with such a country are built a second time into
 * out/packs/open/ (publishOpen), with numbers of their own; every other set is the same file for both. The bases and the packs of the flagged car
 * are made first and know nothing of it: the same bytes, numbers and ETags as without.
 *
 * Camera files the owner supplies (files.js, server/CAMS.md "File sources": SCDB, POIbase): in/paid/<dir>/ is listed at the start of
 * every pass and, during a long one, between its jobs, before each try of an Overpass job (until a country in tiles
 * has its first tile: fetchOsm) and every 30 s while a request waits (that one only lists); a new set is parsed when
 * its listing (names, sizes, mtimes) is the same as one at least 30 s older with no other between (a copy in progress
 * is never half-read): a set copied during a pass of hours is read within minutes (tail F1 of 18.12.2026). At the start of a pass a set is read again once a day or when
 * the labels of the country rule changed by a tenth. Its records go through take() per country like a feed's (the
 * shrink guard included), its date is the newest file's. When the country rule itself changed (country.js RULE), the
 * set is read again at the next pass and taken once without the guards: every country's rows (its holds of the old rule
 * dropped) and the country guard of the countries it moved; only the set the old rule took, unchanged while it was
 * read, with 0.7 of the cameras its caches hold or more (else, or a new set: the guards), and a held country only when
 * 0.7 of its cache's cameras are still in the set (else its guards); status.json country_rule, one line on /cams. It is
 * used while on, there and at most maxDays old; never fetched, never in freshness. The file sources never take each
 * other away: each one's run ends with its own rebuild before the next one's starts, so a crash is put down to the set
 * being read; and a source that only adds (POIbase) stands back when it and the others are over the budget together
 * (crowded), never SCDB.
 */
const path = require('path');
const crypto = require('crypto');
const zlib = require('zlib');
const util = require('util');
const Log = require('../lib/log');
const IO = require('../lib/report_io');
const FS = require('./fsafe');
const S = require('./settings');
const G = require('./geo');
const NET = require('./net');
const OSM = require('./osm');
const OVP = require('./overpass');
const M = require('./merge');
const PUB = require('./publish');
const P = require('../../shared/cams_pack');
const RST = require('./adapters/rs_toll');
const FD = require('./files');
const CO = require('./country');

const VERSION = '0.50.1';
const gzip = util.promisify(zlib.gzip);
const sha = (b) => crypto.createHash('sha256').update(b).digest('hex');
const ADAPTERS = {};
['pl_canard', 'fr_radars', 'no_nvdb', 'lu_radar', 'be_bxl', 'it_bz', 'fi_vayla'].forEach((id) => { ADAPTERS[id] = require('./adapters/' + id); });
const DAY = 86400000;
const HOUR = 3600000;
const PASS_MS = 30000;
const PULSE_MS = 5 * 60000;
const LOOK_MS = 30000;           // the folders of the file sources listed this often while a pass waits for an answer
const SETTLE_MS = 30000;         // a listing is a set when it was the same this long (a copy in progress is never read)
const RETRY_CUT_MS = 3600000;    // a job cut short (crash, kill, stop) runs again this long after its try ...
const CUT_MAX = 2;               // ... unless it was cut this many times in a row: then at its next term
const RETRY_FAIL_MS = 12 * 3600000;     // a job that failed runs again this long after its try ...
const RETRY_FAILS = 2;                  // ... this many times in a row (2: three tries in a day), then at its next term
const RULE_KEEP = 0.7;                  // a new country rule: unguarded only with this share of the cameras the caches hold
const JOB_MAX_BYTES = 24 * 1048576;     // a feed's job: all its answers together (pages)
const KEEP_PACKS = 5;
const MARKS_VIEW_MAX = 2000;
const OWED_MS = 5 * 60000;              // a rebuild that failed (the disk full) is made again this long after
const BEST_MS = 60 * 86400000;          // a source is compared with the most it gave in this time, not only with its last answer
const GROW = 3, GROW_MIN = 200;         // an answer this many times the last one, and this many cameras more: held
const SAME_ID_M = 2000, SAME_PLACE_M = 100, SAME_MIN = 0.5;     // a camera of the last answer is still there: its id, or one at its place; under half of them: held
const HOME_M = 5000;                    // a feed's camera this deep in another country is none of its own (the lines are coarse)
const REFUSED = Log.allow(['source', 'cc', 'endpoint', 'count', 'prev', 'set', 'serial', 'tries', 'jobs', 'kept']);
const FILE_FIELDS = { seen: 's', seen_at: 'n', listed: 'n', sig: 's', tried: 's', done: 's', running: 's', file_at: 'n', run_at: 'n', files: 'n', skipped: 'n', labels: 'n', beside: 's', err: 's', dir_err: 's', state: 's',
    used: 'b', stats: 'o', hashes: 'o', rule: 'n' };
// a job's fields: n a number (times, counts), s a short code, h a held answer, t the tiles (osm.tilesOf checks them)
const JOB_FIELDS = { last_try: 'n', last_ok: 'n', count: 'n', best: 'n', best_at: 'n', errors: 'n', fails: 'n', again: 'n', unfinished: 'n', err: 's', held: 'h', tiles: 't' };
const NUM_MAX = Date.UTC(2100, 0, 1);   // a job's number above it is damage: a Date of it throws in every pass
const CLOCK_MIN = Date.UTC(2026, 0, 1); // a clock before this program was written is itself the wrong one (mendClock)
const SERIAL_MAX = 1e8;                 // a pack number taken from status.json or a file name (the receiver reads 9 digits)
const PACK_RE = /^([a-z]+)-(\d{1,9})\.json\.gz$/;
const OPEN_FILE_RE = /^(open\/)?[a-z]+-\d{1,9}\.json\.gz$/;    // an open set: a pack of its own, or the very file of the flagged car's
const LOST = 'lost';                    // files.<id>.done and sig of a set in use whose entry was lost (recoverFiles)
const isNum = (v) => typeof v === 'number' && isFinite(v) && v >= 0;
const has = (o, k) => Object.prototype.hasOwnProperty.call(o, k);
const TOLL_IDS = RST.SEED.corridors.map((c) => c.id);
const WARN_MAX = 20;                    // the warnings /cams shows (lib/cams_page.js), no more are read back

/* What loadState takes back of status.json (its own file, yet bounded: known names, numbers, nothing else of an entry). */

/** A held answer or country: { id, count, prev, at } (hash: a file source's), or null. */
function cleanHeld(h) {
    if (!h || typeof h !== 'object' || typeof h.id !== 'string' || !S.HELD_RE.test(h.id) || !Number.isInteger(h.count) || h.count < 0 || !Number.isInteger(h.prev) || h.prev <= 0 || !isNum(h.at)) return null;
    const out = { id: h.id, count: h.count, prev: h.prev, at: h.at };
    if (typeof h.hash === 'string' && h.hash.length <= 64) out.hash = h.hash;
    if (typeof h.why === 'string' && h.why.length <= 16) out.why = h.why;
    return out;
}

/** A job: its known fields alone (a null stays), whose it is from its key. A field that is damaged is one never written. */
function cleanJob(j, source, cc) {
    const out = { source, cc };
    Object.keys(j).forEach((k) => {
        const v = j[k], t = has(JOB_FIELDS, k) ? JOB_FIELDS[k] : '';
        if (!t) return;
        if (v === null) out[k] = null;
        else if (t === 'h') { const h = cleanHeld(v); if (h) out[k] = h; }
        else if ((t === 'n' && isNum(v) && v < NUM_MAX) || (t === 's' && typeof v === 'string' && v.length <= 64) ||
            (t === 't' && Array.isArray(v) && v.length <= 64 && v.every((x) => typeof x === 'string' && x.length <= 8))) out[k] = v;
    });
    return out;
}

/** What the country guard compares with; an entry that is not whole is made again from the base on disk (rebuildCountry). */
function cleanPub(raw) {
    const out = {};
    if (raw && typeof raw === 'object') {
        Object.keys(raw).forEach((cc) => {
            const x = raw[cc];
            if (has(S.BY_CC, cc) && x && typeof x === 'object' && Number.isInteger(x.n) && x.n >= 0 && typeof x.sig === 'string' && x.sig.split(',').every((id) => !id || has(S.SRC, id)) && isNum(x.at)) out[cc] = Object.assign({ n: x.n, sig: x.sig, at: x.at }, Number.isInteger(x.own) && x.own >= 0 ? { own: x.own } : {});
        });
    }
    return out;
}

/** The same of a base itself: the records that stay, the sources they came from (not the owner's: no source of the guard). */
function pubOf(records) {
    const ids = new Set();
    let n = 0, own = 0;
    records.forEach((r) => {
        if (typeof r.expires !== 'number') { n++; if (Array.isArray(r.src) && r.src.length && r.src.every((x) => x && x.source === 'own')) own++; }
        (Array.isArray(r.src) ? r.src : []).forEach((x) => { if (x && x.source !== 'own') ids.add(x.source); });
    });
    return { n, own, sig: Array.from(ids).join(','), at: 0 };
}

/** Countries held whole: the id stays the same over a restart, or an «Принять новое» given meanwhile would name no hold. */
function cleanHolds(raw) {
    const out = {};
    const o = raw && typeof raw === 'object' ? raw : {};
    S.COUNTRIES.forEach(({ cc }) => {
        const h = has(o, cc) ? cleanHeld(o[cc]) : null;
        if (h && h.id.indexOf('country-' + cc.toLowerCase() + '-') === 0) out[cc] = { id: h.id, count: h.count, prev: h.prev, at: h.at };
    });
    return out;
}

/** The warnings of Serbia's toll sections (the only ones there are): the corridors of today's seed, one each. */
function cleanWarnings(raw) {
    const out = [];
    (Array.isArray(raw) ? raw : []).slice(0, WARN_MAX).forEach((w) => {
        if (w && typeof w === 'object' && w.source === 'rs_toll' && w.code === 'plaza_missing' && TOLL_IDS.indexOf(w.corridor) >= 0 && Number.isInteger(w.n) && w.n > 0 && w.n < 1000 &&
            !out.some((x) => x.corridor === w.corridor)) out.push({ source: 'rs_toll', code: 'plaza_missing', corridor: w.corridor, n: w.n });
    });
    return out;
}

/** The sections per corridor of the last rs_toll run, or null. */
function cleanTolls(raw) {
    const out = {};
    if (raw && typeof raw === 'object') TOLL_IDS.forEach((id) => { if (has(raw, id) && isNum(raw[id]) && raw[id] < 1000) out[id] = raw[id]; });
    return Object.keys(out).length ? out : null;
}

/** Why a source that only adds stands back (files.js overBudget), or null. */
function cleanCrowd(x) {
    if (!x || typeof x !== 'object' || !['rows', 'max', 'cc_rows', 'cc_max'].every((k) => isNum(x[k]))) return null;
    return { rows: x.rows, max: x.max, cc: typeof x.cc === 'string' && has(S.BY_CC, x.cc) ? x.cc : null, cc_rows: x.cc_rows, cc_max: x.cc_max };
}

function tzOk(tz) {
    try { new Intl.DateTimeFormat('en-US', { timeZone: tz }).format(0); return true; } catch (e) { return false; }
}

/** Offset (ms) of the time zone at utc ms. */
function tzOffset(dtf, ms) {
    const p = {};
    dtf.formatToParts(new Date(Math.floor(ms / 60000) * 60000)).forEach((x) => { p[x.type] = x.value; });
    return Date.UTC(Number(p.year), Number(p.month) - 1, Number(p.day), Number(p.hour) % 24, Number(p.minute)) - Math.floor(ms / 60000) * 60000;
}

function config(env, over) {
    const e = env || {};
    const o = over || {};
    const cfgErr = (msg) => Object.assign(new Error(msg), { code: 'config' });
    const tz = e.RECV_TZ === undefined || String(e.RECV_TZ).trim() === '' ? 'UTC' : String(e.RECV_TZ).trim();
    if (!tzOk(tz)) throw cfgErr('RECV_TZ is not a time zone');
    const onRaw = e.RECV_CAMS === undefined || String(e.RECV_CAMS).trim() === '' ? 'on' : String(e.RECV_CAMS).trim().toLowerCase();
    if (onRaw !== 'on' && onRaw !== 'off') throw cfgErr('RECV_CAMS must be on or off');
    const mirrors = o.endpoints || OVP.mirrors(e);
    return {
        dir: o.dataDir || (e.CAMS_DATA ? String(e.CAMS_DATA) : '/data/cams'),
        tz, on: onRaw === 'on', mirrors,
        now: o.now || Date.now,
        sleep: o.sleep || ((ms) => new Promise((r) => setTimeout(r, ms))),
        random: o.random || Math.random,
        allowHttpLocal: !!o.allowHttpLocal,
        urls: o.urls || {},
        timeouts: o.timeouts || null,
        caps: o.caps || null,
        parseBudget: o.parseBudget || null,
        fileBudget: o.fileBudget || null,         // checks only: files.js BUDGET otherwise
        noTimer: !!o.noTimer
    };
}

async function start(opts) {
    const op = opts || {};
    const log = Log.make(op.sink);
    const cfg = config(op.env || process.env, op.over);
    const dtf = new Intl.DateTimeFormat('en-US', { timeZone: cfg.tz, hourCycle: 'h23', year: 'numeric', month: '2-digit', day: '2-digit', hour: '2-digit', minute: '2-digit' });
    const D = {
        in: path.join(cfg.dir, 'in'), out: path.join(cfg.dir, 'out'), tmp: path.join(cfg.dir, 'tmp-b')
    };
    const F = (...p) => path.join(D.out, ...p);
    const net = NET.make({ now: cfg.now, sleep: cfg.sleep, version: VERSION, allowHttpLocal: cfg.allowHttpLocal, timeouts: cfg.timeouts, caps: cfg.caps });
    const st = {
        on: cfg.on, why: cfg.on ? null : 'off', started: cfg.now(), at: 0, pass_at: 0, version: VERSION, jobs: {}, endpoint: null,
        applied: { refresh_n: null }, warnings: [], rs_toll: null, country_held: {}, pub: {}, errors_dir: null, next_expiry: null, job: null, files: {}, big: null, pack_over: null, pack_bad: null, build_err: null, country_rule: null,
        seed: crypto.randomBytes(8).toString('hex')        // the night window's minute per day (kept: review O-5)
    };
    const ovpState = { last: null };
    const caches = new Map();       // 'source/CC' -> { count, at } of out/src (the records stay on disk)
    const meta = new Map();         // CC -> { n, hash, pub } of out/db/<CC>.json.gz (the records stay on disk: review O-1)
    let current = { v: 1, serial: 0, sets: {} };
    let packsMended = false;        // current.json on disk is not what current says (readPacks): written at the next publish
    let spare = {};                 // set -> the entries of its whole packs, only after current.json was lost, until the next publishOpen()
    let seen = {};
    let inp = null;                  // the owner's files as last read
    const acceptedNow = new Set();   // countries whose held drop the owner just accepted: no country guard on their next build
    const crashedHere = new Set();   // file sources whose set this process found it had died on: not again until a restart
    const ranHere = new Set();       // file sources this process ran (borders.json unread, a cache not written: again once after a restart)
    let owedAt = 0, openOwed = false, openMend = false;    // a rebuild failed: made again at owedAt; the open bases or packs of this one did
    let inSig = null, ready = false, closing = false, busy = null, timer = null, pulseTimer = null, lastDirLog = 0, lastStatusWrite = 0, first = true, stepping = false, looking = null;
    let statusChain = Promise.resolve();
    const today = () => new Date(cfg.now()).toISOString().slice(0, 10);

    log.info('cams_start', { version: VERSION, tz: cfg.tz, n: cfg.mirrors.length, why: cfg.on ? 'on' : 'off' });

    /* ---------------- files ---------------- */

    async function ensureDirs() {
        try {
            await FS.mkdirs(D.out);
            for (const d of [F('db'), F('src'), F('held'), F('packs')]) await FS.mkdirs(d);
            await FS.clearTmp(D.tmp);
            st.errors_dir = null;
            return true;
        } catch (e) {
            st.errors_dir = e.code || 'error';
            if (cfg.now() - lastDirLog >= 60000) {
                lastDirLog = cfg.now();
                log.error('cams_dir', { code: e.code || 'error', why: e.code === 'EACCES' || e.code === 'EPERM' ? 'на сервере: sudo chown -R 1000:1000 data' : 'data/cams' });
            }
            return false;
        }
    }

    /** A view for the receiver (out/<name>.json), warned about when over the cap the receiver reads it with. */
    async function writeView(name, cap, obj, file) {
        const text = JSON.stringify(obj);
        if (text.length > cap) log.warn('cams_write', { name, code: 'too_big', bytes: text.length });
        await FS.writeAtomic(file || F(name + '.json'), text, D.tmp);
    }

    /** status.json now (one write at a time: the pulse timer and the pass may ask together). */
    function writeStatus() {
        st.at = cfg.now();
        lastStatusWrite = st.at;
        const out = JSON.stringify(Object.assign({}, st, { v: 1, serial: current.serial }));
        if (out.length > S.OUT_MAX.status) log.warn('cams_write', { name: 'status', code: 'too_big', bytes: out.length });
        const p = statusChain.then(() => FS.writeAtomic(F('status.json'), out, D.tmp))
            .catch((e) => { log.error('cams_write', { code: e.code || 'error', name: 'status' }); });
        statusChain = p;
        return p;
    }

    /** The pulse: status.json when the last write is PULSE_MS old (during a long job too: review O-3). */
    async function pulse() {
        if (cfg.now() - lastStatusWrite >= PULSE_MS) await writeStatus();
    }

    async function loadState() {
        const s = await FS.readJson(F('status.json'), 1048576);
        const whole = !!(s && s.jobs && typeof s.jobs === 'object');
        if (whole) {
            // (a source or a country the tables no longer have: its job goes, its «Принять новое» with it)
            Object.keys(s.jobs).forEach((k) => {
                const j = s.jobs[k], m = /^([a-z_]+):([A-Z]{2})$/.exec(k);
                if (j && typeof j === 'object' && m && has(S.SRC, m[1]) && has(S.BY_CC, m[2])) st.jobs[k] = cleanJob(j, m[1], m[2]);
            });
            if (s.applied && Number.isInteger(s.applied.refresh_n)) st.applied.refresh_n = s.applied.refresh_n;
            st.pub = cleanPub(s.pub);
            if (typeof s.endpoint === 'string' && cfg.mirrors.indexOf(s.endpoint) >= 0) { st.endpoint = s.endpoint; ovpState.last = s.endpoint; }
            if (typeof s.seed === 'string' && /^[0-9a-f]{16}$/.test(s.seed)) st.seed = s.seed;
            if (s.job && typeof s.job === 'object' && typeof s.job.key === 'string') log.warn('cams_cut', { source: String(s.job.key).split(':')[0].slice(0, 12), cc: String(s.job.key).split(':')[1] || '', tries: Number(s.job.try) || 0 });
            // what /cams warns of, until the first pass's rebuild judges every country again (rebuildCountry: a hold that
            // still stands keeps its id, any other goes) and Serbia's next answer makes the toll sections anew (runJob)
            st.country_held = cleanHolds(s.country_held);
            st.warnings = cleanWarnings(s.warnings);
            st.rs_toll = cleanTolls(s.rs_toll);
            // the file sources' last listing and run: a restart does not parse an unchanged set again
            if (s.files && typeof s.files === 'object') {
                FD.ids().forEach((id) => {
                    const x = s.files[id];
                    if (!x || typeof x !== 'object') return;
                    const f = {};
                    Object.keys(FILE_FIELDS).forEach((k) => {
                        const t = FILE_FIELDS[k], v = x[k];
                        if ((t === 's' && typeof v === 'string' && v.length <= 64) || (t === 'n' && typeof v === 'number' && isFinite(v)) || (t === 'b' && typeof v === 'boolean') ||
                            (t === 'o' && v && typeof v === 'object')) f[k] = v;
                    });
                    const cw = cleanCrowd(x.crowd);         // POIbase's line while SCDB's set is read at the start
                    if (cw) f.crowd = cw;
                    st.files[id] = f;
                });
            }
            // the packs' lines on /cams (a set refused over the car's cap, europe near it) as the last publish left them:
            // the page is right from the start, not only after this process's first publish (tail F5 of 18.12.2026)
            if (s.pack_over && typeof s.pack_over === 'object') {
                const o = {};
                Object.keys(s.pack_over).slice(0, 80).forEach((k) => {
                    const x = s.pack_over[k];
                    if (S.SET_RE.test(k) && x && typeof x === 'object' && isNum(x.bytes) && isNum(x.count)) o[k] = { bytes: x.bytes, count: x.count };
                });
                st.pack_over = Object.keys(o).length ? o : null;
            }
            if (s.big && typeof s.big === 'object' && isNum(s.big.bytes) && isNum(s.big.count)) st.big = { bytes: s.big.bytes, count: s.big.count };
            // the last change of the country rule (the line on /cams stays for its days across a restart)
            const cr = s.country_rule, known = (cc) => typeof cc === 'string' && has(S.BY_CC, cc);
            if (cr && typeof cr === 'object' && Number.isInteger(cr.v) && isNum(cr.at)) {
                st.country_rule = { v: cr.v, at: cr.at, moved: (Array.isArray(cr.moved) ? cr.moved : []).filter(known).slice(0, 60), dropped: isNum(cr.dropped) ? cr.dropped : 0,
                    guarded: cr.guarded === 'new_set' || cr.guarded === 'short' ? cr.guarded : null, kept: (Array.isArray(cr.kept) ? cr.kept : []).filter(known).slice(0, 60) };
            }
        }
        await readPacks(s && typeof s === 'object' ? s.serial : 0);
        // no status.json where packs are out: say so (its next write mends it; every country is fetched again, each answer
        // against its cache as ever)
        if (!whole && (Object.keys(current.sets).length || await FS.stamp(F('status.json')))) log.warn('cams_state', { name: 'status', status: LOST });
        await recoverFiles();
        const sn = await FS.readGzJson(F('seen.json.gz'), 64 * 1048576);
        if (sn && sn.cc && typeof sn.cc === 'object') seen = sn.cc;
    }

    /**
     * The packs in use: current.json. One that cannot be read is made again from the newest whole pack of each set (its
     * number, ETag and content are its own: nothing is published for it); a set whose file is gone or cut is dropped, so that
     * it is built again (the index would name it for ever, every download a 404). The serial never goes back: at least
     * status.json's and the highest number among the files, or the new packs would be deleted as the oldest.
     */
    async function readPacks(statusSerial) {
        const c = await FS.readJson(F('packs', 'current.json'), S.OUT_MAX.current);
        const nums = {};
        let top = Number.isInteger(statusSerial) && statusSerial > 0 && statusSerial < SERIAL_MAX ? statusSerial : 0;
        (await FS.listFiles(F('packs'))).forEach((f) => {
            const m = /^([a-z]+)-(\d{1,9})\.json\.gz$/.exec(f), n = m ? Number(m[2]) : 0;
            if (!m || !S.SET_RE.test(m[1]) || n >= SERIAL_MAX) return;
            (nums[m[1]] || (nums[m[1]] = [])).push(n);
            if (n > top) top = n;
        });
        if (c && Number.isInteger(c.serial) && c.sets && typeof c.sets === 'object') {
            current = { v: 1, serial: c.serial, sets: c.sets };
            if (c.open && typeof c.open === 'object') { current.open = c.open; current.open_serial = Number.isInteger(c.open_serial) ? c.open_serial : 0; }
            for (const set of Object.keys(c.sets)) {
                const x = c.sets[set];
                const f = x && typeof x.file === 'string' && /^[a-z]+-\d{1,9}\.json\.gz$/.test(x.file) && x.file.indexOf(set + '-') === 0 ? await FS.stamp(F('packs', x.file)) : null;
                if (f && (!isNum(x.bytes) || f.size === x.bytes)) continue;
                delete current.sets[set];
                packsMended = true;
                log.warn('cams_state', { name: 'pack', set, status: LOST });
            }
        } else if (Object.keys(nums).length) {
            for (const set of Object.keys(nums)) {
                const all = await whole(set, nums[set], '');
                if (all.length) current.sets[set] = all[0];
                spare[set] = all;
            }
            packsMended = true;
            log.warn('cams_state', { name: 'current', status: LOST, n: Object.keys(current.sets).length });
        }
        if (top > current.serial) current.serial = top;
        // the open ones: an entry whose file is gone or cut goes (publishOpen makes it again); their numbers never go back either
        if (current.open) {
            for (const set of Object.keys(current.open)) {
                const x = current.open[set], f = x && typeof x.file === 'string' && OPEN_FILE_RE.test(x.file) ? await FS.stamp(F('packs', x.file)) : null;
                if (f && (!isNum(x.bytes) || f.size === x.bytes)) continue;
                delete current.open[set];
                log.warn('cams_state', { name: 'open', set, status: LOST });
            }
        }
        const more = {};
        (await FS.listFiles(F('packs', 'open'))).forEach((f) => {
            const m = PACK_RE.exec(f), n = m ? Number(m[2]) : 0;
            if (!m || !S.SET_RE.test(m[1]) || n >= SERIAL_MAX) return;
            (more[m[1]] || (more[m[1]] = [])).push(n);
            if (n > (current.open_serial || 0)) current.open_serial = n;
        });
        // current.json lost: theirs from the files too (a set that is the flagged car's own file is named again by publishOpen)
        if (!current.open && Object.keys(more).length) {
            const top0 = current.open_serial, open = {};
            for (const set of Object.keys(more)) { const all = await whole(set, more[set], 'open/', 1); if (all.length) open[set] = all[0]; }
            delete current.open_serial;
            current.open = open;
            current.open_serial = top0;
        }
    }

    /** The entries of the whole packs of a set among these numbers, the newest first, at most max. */
    async function whole(set, nums, dir, max) {
        const out = [];
        for (const n of nums.sort((a, b) => b - a)) {
            const file = dir + set + '-' + n + '.json.gz';
            const gz = await FS.readBuf(F('packs', file), PUB.MAX_PACK), obj = gz && await FS.readGzJson(F('packs', file), PUB.MAX_PACK);
            const d = P.decode(obj);
            if (!d.ok || obj.set !== set || obj.serial !== n) continue;
            out.push({ serial: n, sha256: sha(gz), file, bytes: gz.length, count: d.n, built: d.meta.built, etag: PUB.etag(n, gz), content: PUB.contentOf(obj) });
            if (out.length === max) break;
        }
        return out;
    }

    /**
     * A file source whose entry in status.json was lost while its cameras are in the bases: in use as it was, from its
     * caches (their counts, the newest file's day), until its folder has settled. Then the folder decides as ever: the set
     * is read (its caches the guard), one that fails leaves these in use, no files take it out of the packs. Without this
     * the packs would go out without it, and with it again a pass later. (A set never taken, crashed or gone has none of
     * its cameras in a base.)
     */
    async function recoverFiles() {
        const ids = FD.ids().filter((id) => { const f = st.files[id] || {}; return !(f.done && f.sig && f.file_at > 0) && f.sig !== 'none' && !f.running && f.err !== 'crashed'; });
        if (!ids.length) return;
        const used = new Set();
        for (const c of S.COUNTRIES) { const m = await metaOf(c.cc); if (m) m.pub.sig.split(',').forEach((x) => used.add(x)); }
        for (const id of ids.filter((x) => used.has(x))) {
            let newest = 0;
            for (const c of S.COUNTRIES) {
                const x = await cache(id, c.cc), k = id + ':' + c.cc;
                if (!x) continue;
                const day = Date.parse(x.feed) || x.at;
                newest = Math.max(newest, day);
                if (!st.jobs[k]) st.jobs[k] = { source: id, cc: c.cc, count: x.count, last_ok: day };
            }
            st.files[id] = Object.assign({}, st.files[id], { done: LOST, sig: LOST, file_at: newest || cfg.now(), rule: FD.RULE, used: true });
            log.warn('cams_state', { name: 'files', source: id, status: LOST });
        }
    }

    /**
     * Times ahead of the clock: written while it ran ahead (a server that started before its time was set). The term after
     * them would come in that future, so a year without a request; they count as now. Never by a clock before 2026. One that is
     * some days behind costs one more request a country once it is right, never a camera.
     */
    function mendClock() {
        const now = cfg.now();
        if (now < CLOCK_MIN) return;
        const mend = (o, k) => { if (o && o[k] > now + HOUR) o[k] = now; };
        Object.keys(st.jobs).forEach((k) => { mend(st.jobs[k], 'last_try'); mend(st.jobs[k], 'last_ok'); });
        Object.keys(st.files).forEach((k) => { mend(st.files[k], 'seen_at'); mend(st.files[k], 'run_at'); });
        mend(st.country_rule, 'at');
        if (lastStatusWrite > now + HOUR) lastStatusWrite = 0;      // the pulse too
    }

    /** The last good answer of a source for a country: its count in memory, its records read from out/src when asked (heap). */
    async function cache(source, cc, withRecords) {
        const k = source + '/' + cc;
        if (caches.has(k) && !withRecords) return caches.get(k);
        const c = await FS.readGzJson(F('src', source, cc + '.json.gz'));
        const v = c && Array.isArray(c.records) ? { count: c.records.length, at: c.at || 0, feed: c.feed || null } : null;
        caches.set(k, v);
        return v && withRecords ? Object.assign({ records: c.records }, v) : v;
    }

    const IN = {
        settings: { max: 1048576, clean: S.cleanSettings, fits: (v) => !Array.isArray(v) },
        manual: { max: 4 * 1048576, clean: S.cleanManual, fits: (v) => Array.isArray(v.items) },
        marks: { max: 16 * 1048576, clean: S.cleanMarks, fits: (v) => Array.isArray(v.marks) }
    };
    const hisLast = {};                 // his files as they were read last
    let inBad = '';                     // which of them cannot be read now, and why

    /**
     * His settings, cameras and marks. A file that is there and cannot be read, or is broken, is not an empty one (the receiver mends it or puts it aside):
     * what was read of it last goes on. Nothing was read of it yet, by this process: null, and nothing is built until it can be.
     */
    async function readIn() {
        const bad = [];
        for (const k of Object.keys(IN)) {
            const r = await IO.readJsonEx(path.join(D.in, k + '.json'), IN[k].max), whole = !r.why && r.value !== null && typeof r.value === 'object' && IN[k].fits(r.value);
            if (whole || r.why === 'missing') hisLast[k] = IN[k].clean(r.value); else bad.push({ name: k + '.json', code: r.why || 'broken' });
        }
        const now = bad.map((x) => x.name + ' ' + x.code).join(', ');
        if (now !== inBad) {
            bad.forEach((x) => log.error('cams_in', x));
            if (!bad.length) log.info('cams_in', { result: 'ok' });
        }
        inBad = now;
        if (Object.keys(IN).some((k) => !hisLast[k])) return null;
        return { settings: hisLast.settings, eff: S.effective(hisLast.settings), manual: hisLast.manual, marks: hisLast.marks };
    }

    /** Looks at his files into inp and inSig. -> true: they are others than at the last look, or can be read again. */
    async function lookIn() {
        const sig = await inSignature(), was = inBad;
        if (sig === inSig && !was) return false;
        const next = await readIn();
        if (!next) return false;
        const moved = sig !== inSig || was !== inBad;
        inSig = sig;
        inp = next;
        return moved;
    }

    async function inSignature() {
        const parts = [];
        for (const f of ['settings.json', 'manual.json', 'marks.json']) {
            const s = await FS.stamp(path.join(D.in, f));
            parts.push(s ? s.mtimeMs + ':' + s.size : '-');
        }
        return parts.join('|');
    }

    /* ---------------- schedule ---------------- */

    function localDayStart(ms) {
        const off = tzOffset(dtf, ms);
        const l = new Date(ms + off);
        const mid = Date.UTC(l.getUTCFullYear(), l.getUTCMonth(), l.getUTCDate());
        return { mid: mid - tzOffset(dtf, mid - off), key: l.toISOString().slice(0, 10) };
    }

    /** The night window's moment of the local day holding ms: 03:00 + a random minute up to 05:00. */
    function windowAt(ms) {
        const d = localDayStart(ms);
        const h = crypto.createHash('sha256').update(st.seed + d.key).digest().readUInt32BE(0) / 4294967296;
        return d.mid + 3 * 3600000 + Math.floor(h * 120) * 60000;
    }

    function periodOf(job) {
        if (job.source === 'osm') {
            const t = S.BY_CC[job.cc].tier;
            return t === 1 ? DAY : t === 2 ? 3 * DAY : 7 * DAY;
        }
        const s = S.SRC[job.source];
        return s.everyHours ? s.everyHours * 3600000 : (s.everyDays || 7) * DAY;
    }

    /**
     * When the job is due next (ms). Never fetched: now. Cut short once (the process died or stopped in it): an hour after
     * that try; cut short CUT_MAX times in a row: its next term. The first pass after a start: whatever is older than its
     * term (unless it was tried within the hour: a restart loop must not hammer the sources). Else a term after the last
     * try, good or not; Serbia (tier 1): the night window of the day after the last try.
     */
    function dueAt(job, j, first) {
        const per = periodOf(job);
        // a large country taken with no camera (Austria, 18.12.2026: a mirror's broken answer) counts as never fetched
        const none = job.source === 'osm' && j && j.count === 0 && OSM.large(S.BY_CC[job.cc]);
        const ok = j && !none && j.last_ok || 0, tr = j && j.last_try || 0;
        const cut = j && Number.isInteger(j.unfinished) ? j.unfinished : 0;
        if (!ok && !tr) return 0;
        if (cut > 0 && cut < CUT_MAX) return tr + RETRY_CUT_MS;
        if (cut === 0 && first && cfg.now() - ok >= per && cfg.now() - tr >= RETRY_CUT_MS) return 0;
        // a job that failed runs again RETRY_FAIL_MS after its try, RETRY_FAILS times in a row, then at its term (not
        // Serbia: its night window). again: the failed runs in a row as this rule counts them, from 0.32.1 on (fails of
        // an older status.json carry the failures of 0.31's 20-s connect time-out: review OPS-1 of 19.12.2026)
        const tier1 = job.source === 'osm' && S.BY_CC[job.cc].tier === 1;
        if (cut === 0 && !tier1 && j && j.err && j.again > 0 && j.again <= RETRY_FAILS && RETRY_FAIL_MS < per) return tr + RETRY_FAIL_MS;
        const last = Math.max(ok, tr);
        if (job.source === 'osm' && S.BY_CC[job.cc].tier === 1) {
            const w = windowAt(last);
            return w > last ? w : windowAt(last + DAY);
        }
        return last + per;
    }

    function jobsOf(eff) {
        const out = [];
        if (eff.sources.osm) S.COUNTRIES.forEach((c) => { if (eff.countries[c.cc].fetch) out.push({ key: 'osm:' + c.cc, source: 'osm', cc: c.cc }); });
        Object.keys(ADAPTERS).forEach((id) => {
            const cc = ADAPTERS[id].countries[0];
            if (eff.sources[id] && eff.countries[cc].fetch) out.push({ key: id + ':' + cc, source: id, cc });
        });
        return out;
    }

    /* ---------------- one job: fetch, parse, guard ---------------- */

    const urlsOf = (id) => Object.assign({}, S.SRC[id].urls || {}, cfg.urls[id] || {});

    /**
     * A parsed result of a source for a country: accept it into the cache, or hold it (shrink guard; never when force: a
     * file source's first run under a new country rule). -> 'ok' | 'held' | 'error'
     */
    async function take(source, cc, res, ms, bytes, endpoint, force) {
        const j = st.jobs[source + ':' + cc] || (st.jobs[source + ':' + cc] = { source, cc });
        if (!res.records.length && res.errors > 0) {
            j.err = 'parse';
            log.warn('fetch', { source, cc, status: 'error', code: 'parse', ms, bytes, count: 0 });
            return 'error';
        }
        const prev = await cache(source, cc);
        const n = res.records.length;
        // (an owner's file whose cache cannot be read: the count it had, or a cut set would pass unseen)
        const pn = prev ? prev.count : FD.ids().indexOf(source) >= 0 ? j.count || 0 : 0;
        // a day list (it_bz: lifetimeH) is a new list each time, often empty: never held (review D-8)
        const daily = !!(S.SRC[source] && S.SRC[source].lifetimeH);
        // OpenStreetMap empty where it had cameras: never taken by itself, whatever the count (two mirrors said so)
        const few = (pn >= 20 && n < 0.7 * pn) || (pn >= 5 && pn < 20 && n === 0) || (source === 'osm' && pn > 0 && n === 0);
        // what the last answer alone does not show: less and less each time; far more; as many, but elsewhere
        if (!(j.best > 0) || !(cfg.now() - j.best_at < BEST_MS)) { j.best = pn; j.best_at = cfg.now(); }
        let why = force || daily || few ? null : j.best >= 20 && n < 0.7 * j.best ? 'slow' : pn >= 20 && n > GROW * pn && n - pn > GROW_MIN ? 'many' : null;
        if (!force && !daily && !few && !why && pn >= 20 && await moved(source, cc, res.records)) why = 'moved';
        const hold = !force && !daily && (few || !!why);
        if (hold) {
            const id = source + '-' + cc.toLowerCase() + '-' + cfg.now();
            await FS.mkdirs(F('held', source));
            await FS.writeGzJson(F('held', source, cc + '.json.gz'), { v: 1, id, source, cc, at: cfg.now(), count: n, prev: pn, records: res.records }, D.tmp);
            j.held = Object.assign({ id, count: n, prev: why === 'slow' ? j.best : pn, at: cfg.now() }, why ? { why } : {});
            log.warn('held', { source, cc, count: n, prev: pn });
            log.info('fetch', { source, cc, status: 'held', ms, bytes, count: n, endpoint });
            return 'held';
        }
        await FS.mkdirs(F('src', source));
        if (!daily && !force && n < pn) await keepWas(source, cc);
        if (n >= (j.best || 0) || force) { j.best = n; j.best_at = cfg.now(); }
        const c = { v: 1, source, cc, at: cfg.now(), fetched: today(), feed: res.feedDate || null, count: n, errors: res.errors, dropped: res.dropped, records: res.records };
        await FS.writeGzJson(F('src', source, cc + '.json.gz'), c, D.tmp);
        caches.set(source + '/' + cc, { count: n, at: c.at });
        if (j.held) { await FS.remove(F('held', source, cc + '.json.gz')); j.held = null; }
        j.count = n;
        j.errors = res.errors;
        j.last_ok = cfg.now();
        j.err = null;
        log.info('fetch', { source, cc, status: 'ok', ms, bytes, count: n, endpoint });
        return 'ok';
    }

    /** Most cameras of the last answer are not in this one: neither their id near where it was, nor any camera at their place. */
    async function moved(source, cc, records) {
        const prev = await cache(source, cc, true);
        if (!prev) return false;
        const ids = new Map(), cells = new Map(), key = (i, j) => i * 100000 + j;
        records.forEach((r) => {
            ids.set(r.id, r);
            const k = key(Math.floor(r.lat * 100), Math.floor(r.lon * 100)), l = cells.get(k);
            if (l) l.push(r); else cells.set(k, [r]);
        });
        const near = (r) => {
            const i = Math.floor(r.lat * 100), j = Math.floor(r.lon * 100);
            for (let a = i - 1; a <= i + 1; a++) for (let b = j - 1; b <= j + 1; b++) if ((cells.get(key(a, b)) || []).some((x) => G.dist(x.lat, x.lon, r.lat, r.lon) <= SAME_PLACE_M)) return true;
            return false;
        };
        const kept = prev.records.filter((r) => { const x = ids.get(r.id); return (x && G.dist(x.lat, x.lon, r.lat, r.lon) <= SAME_ID_M) || near(r); }).length;
        return kept < SAME_MIN * prev.records.length;
    }

    /**
     * out/was/<source>/<CC>.json.gz: the answer the country's published base was made of, kept when a smaller one takes its
     * place in out/src, until that base is published (commit). A held country is built of these: his own cameras and
     * his «камеры нет» reach the car while the drop waits for him.
     */
    async function keepWas(source, cc) {
        const to = F('was', source, cc + '.json.gz');
        if (await FS.stamp(to)) return;
        const old = await FS.readGzJson(F('src', source, cc + '.json.gz'));
        if (!old || !Array.isArray(old.records)) return;
        await FS.mkdirs(F('was', source));
        await FS.writeGzJson(to, old, D.tmp);
    }

    /**
     * A feed's records less those that lie in another of the countries (HOME_M from its own border), counted as dropped. What
     * lies in none of them (France's overseas departments) stays. Without borders.json: all as they are.
     */
    function atHome(res, cc) {
        try {
            const home = (lat, lon) => !S.candidates(lat, lon).some((x) => x !== cc && CO.inside(x, lat, lon)) || CO.inside(cc, lat, lon) || CO.edgeDist(cc, lat, lon, HOME_M) <= HOME_M;
            const recs = res.records.filter((r) => home(r.lat, r.lon) && (!r.section || (home(r.section.end_lat, r.section.end_lon) && r.section.len_m <= G.MAX_SECTION_M)));
            res.dropped += res.records.length - recs.length;
            res.records = recs;
        } catch (e) {
            log.warn('cams_state', { name: 'borders', cc, status: LOST });
        }
        return res;
    }

    /**
     * Between the tries of a job: the pulse, and the owner's changes of in/ (a long job must not keep them waiting).
     * files: the job holds nothing of its own now (an Overpass try before the job's first tile is in): the file
     * sources' step too, its rebuild with the owner's changes. A feed's pages, or the tiles of a country after its first
     * (fetchOsm): no file step (the answers so far are on the heap, up to the parse budget; a set read beside them
     * could exhaust it): such a set is read after the job.
     */
    async function between(files) {
        await pulse();
        if (closing || !ready) return;
        const changed = await lookIn();
        if (changed) await promoteAccepted(inp);
        if (files) {
            if (await filesStep(inp, changed, null, false).catch(owe) || changed) await writeStatus();
        } else if (changed) {
            await rebuild(inp).catch(owe);
            await writeStatus();
        }
    }

    /**
     * One country from Overpass, in tiles (osm.tilesOf: the tiles of its last run, its own split, or one query): a tile
     * that timed out or was too big is asked again as its four quarters (up to 64 tiles), and the tiles are kept in
     * jobs.<key>.tiles for the next run. A tile where the last good answer had cameras expects some (so does the whole of
     * a large country): an answer without one is 'empty' (overpass.js), and a second backend must say the same. Then a
     * second look (review T1, OPS-2 of 19.12.2026: a never-fetched Sweden was taken with one tile of four when the mirror
     * switched to one with Austria's broken answer; a never-fetched Italy failed with all its tiles from such a mirror):
     * a tile whose answer had no camera, from a backend that gave none of the job's cameras, is asked once more of
     * another backend (those that gave cameras first) when another tile had cameras, or, in a large country or one that
     * had cameras, when no tile had one; that backend's answer stands (none either: it is so). All tiles of a job share
     * its 8 failed tries and one parse budget (each request gets what the answers kept so far left of it, refused before
     * its parse past that: review OPS-3); their answers are joined into one (each element once) before the parse.
     * -> { json, bytes, endpoint }; throws { code } (the cache stays as it was).
     */
    async function fetchOsm(job, j) {
        const row = S.BY_CC[job.cc];
        const prev = await cache('osm', job.cc, true);
        const pts = prev ? prev.records.map((r) => [r.lat, r.lon]) : [];
        const fail = (code) => Object.assign(new Error('overpass'), { code });
        const budget = cfg.parseBudget || NET.parseBudget();
        const J = OVP.job();
        const queue = OSM.tilesOf(row, j.tiles).map((t) => ({ t }));
        const got = new Map();          // tile -> { json (slim unless the whole country), cost, group, cams, sure }
        const trust = [];               // the backends (OVP.group) that gave the job's cameras
        let bytes = 0, cost = 0, endpoint = null, looked = false;
        const ctx = {
            net, sleep: cfg.sleep, now: cfg.now, list: cfg.mirrors, state: ovpState, closing: () => closing, budget,
            beforeTry: async (n) => { st.job.try = n; await between(!got.size); },
            onTry: (ep, code, ms, b) => log.warn('fetch', { source: 'osm', cc: job.cc, status: 'retry', code, ms, bytes: b, endpoint: ep })
        };
        for (;;) {
            while (queue.length) {
                const q = queue.shift(), t = q.t;
                const box = OSM.tileBox(row, t);
                const expect = !!q.seen || pts.some((p) => OSM.inBox(box, p[0], p[1])) || (t === '' && OSM.large(row));
                const was = got.get(t);
                const r = await OVP.run(ctx, OSM.query(row, { tolls: job.cc === 'RS', tile: t ? box : null }),
                    { job: J, expect, seen: q.seen, prefer: q.seen ? trust : null, left: budget - cost, split: t.length < OSM.TILE_DEPTH });
                if (!r.ok && r.split) {
                    got.delete(t);
                    queue.unshift({ t: t + '0' }, { t: t + '1' }, { t: t + '2' }, { t: t + '3' });
                    j.tiles = Array.from(got.keys()).concat(queue.map((x) => x.t)).sort();     // learnt even if the job fails later: no whole query next time
                    log.info('fetch', { source: 'osm', cc: job.cc, status: 'split', code: r.code, count: j.tiles.length });
                    if (was) cost -= was.cost;
                    continue;
                }
                if (!r.ok) throw fail(r.code);
                cost += r.cost - (was ? was.cost : 0);           // all tiles together (review S-1): never past the budget
                bytes += r.bytes;
                const cams = OSM.hasCameras(r.json);
                if (cams && trust.indexOf(r.group) < 0) trust.push(r.group);
                got.set(t, { json: t ? OSM.slim(r.json) : r.json, cost: r.cost, group: r.group, cams, sure: r.empty || !!q.seen });
                r.json = null;
                endpoint = r.endpoint;
            }
            if (looked) break;
            looked = true;
            // the second look: no camera, from a backend that gave none of the job's cameras (review T1, OPS-2)
            got.forEach((x, t) => {
                if (!x.cams && !x.sure && (trust.length ? trust.indexOf(x.group) < 0 : pts.length > 0 || OSM.large(row))) queue.push({ t, seen: [x.group] });
            });
            if (!queue.length) break;
            log.info('fetch', { source: 'osm', cc: job.cc, status: 'again', count: queue.length });
        }
        const tiles = Array.from(got.keys()).sort();
        if (tiles.length > 1) j.tiles = tiles; else delete j.tiles;
        return { json: OSM.join(tiles.map((t) => got.get(t).json)), bytes, endpoint };
    }

    async function runJob(job) {
        const j = st.jobs[job.key] || (st.jobs[job.key] = { source: job.source, cc: job.cc });
        const t0 = Date.now();
        // the try is on disk before the first request: a crash or a kill in the job still counts (review S-1, O-2)
        j.last_try = cfg.now();
        j.unfinished = (Number.isInteger(j.unfinished) ? j.unfinished : 0) + 1;
        st.job = { key: job.key, since: j.last_try, try: 1 };
        await writeStatus();
        const fetched = today();
        let changed = false;
        try {
            if (job.source === 'osm') {
                const r = await fetchOsm(job, j);
                st.endpoint = ovpState.last;
                const res = OSM.parse(r.json, { cc: job.cc, now: cfg.now(), fetched });
                res.records = res.records.filter((x) => x.country === job.cc);
                const t = await take('osm', job.cc, res, Date.now() - t0, r.bytes, r.endpoint);
                changed = t === 'ok';
                if (job.cc === 'RS' && t === 'ok') {
                    const b = RST.build(res.tolls, fetched);
                    st.warnings = st.warnings.filter((w) => w.source !== 'rs_toll').concat(b.warnings.map((w) => Object.assign({ source: 'rs_toll' }, w)));
                    st.rs_toll = b.perCorridor;
                    await take('rs_toll', 'RS', b, 0, 0, r.endpoint);
                    const jr = st.jobs['rs_toll:RS'];
                    if (jr) jr.last_try = cfg.now();
                }
            } else {
                const ad = ADAPTERS[job.source];
                let bytes = 0, cost = 0, n = 0;
                const budget = cfg.parseBudget || NET.parseBudget();
                const raw = await ad.fetch({
                    urls: urlsOf(job.source), now: cfg.now(), allowLocal: cfg.allowHttpLocal,
                    get: async (u, o) => {
                        st.job.try = ++n;
                        await between(false);
                        if (closing) throw Object.assign(new Error('closing'), { code: 'closing' });
                        const r = await net.request(u, Object.assign({ kind: 'other' }, o || {}));
                        bytes += r.buf.length;
                        if (r.status !== 200) throw Object.assign(new Error('http'), { code: 'http_' + r.status });
                        // all pages of a job together: bytes and what parsing them may take (review S-1)
                        cost += NET.parseCost(r.buf);
                        if (bytes > JOB_MAX_BYTES) throw Object.assign(new Error('too big'), { code: 'too_big' });
                        if (cost > budget) throw Object.assign(new Error('too dense'), { code: 'too_dense' });
                        return r;
                    }
                });
                const res = atHome(ad.parse(raw, { now: cfg.now(), fetched, cc: job.cc, lifetimeH: S.SRC[job.source].lifetimeH }), job.cc);
                changed = (await take(job.source, job.cc, res, Date.now() - t0, bytes, NET.host(Object.values(urlsOf(job.source))[0] || ''))) === 'ok';
            }
            j.fails = 0;
            j.again = 0;
            j.unfinished = 0;
        } catch (e) {
            const code = String(e && e.code || 'error').slice(0, 30);
            if (code === 'closing') {
                // stopped: cut short, not failed (it runs again an hour after this try)
                log.info('fetch', { source: job.source, cc: job.cc, status: 'cut', code, ms: Date.now() - t0 });
            } else {
                j.fails = (j.fails || 0) + 1;
                j.again = (Number.isInteger(j.again) ? j.again : 0) + 1;
                j.err = code;
                j.unfinished = 0;
                log.warn('fetch', { source: job.source, cc: job.cc, status: 'error', code, ms: Date.now() - t0 });
            }
        }
        st.job = null;
        return changed;
    }

    /* ---------------- the base and the packs ---------------- */

    function ownRecords(inp) {
        const byCc = {};
        const add = (r) => { (byCc[r.country] || (byCc[r.country] = [])).push(r); };
        const fromItem = (x, id, ref, at) => {
            const r = {
                id, source: 'own', ref, lat: x.lat, lon: x.lon, type: x.type, maxspeed: x.maxspeed || 0, bearing: x.bearing === null || x.bearing === undefined ? null : x.bearing,
                bidir: !!x.bidir, road: null, country: x.cc, edited: at ? new Date(at).toISOString().slice(0, 10) : null, fetched: today(), conf: 1.0
            };
            if (x.note) r.note = x.note;
            if (x.type === 'average_section') {
                const len = G.dist(x.lat, x.lon, x.end_lat, x.end_lon);
                r.bearing = G.norm(G.bearing(x.lat, x.lon, x.end_lat, x.end_lon));
                r.bidir = false;
                r.section = { end_lat: x.end_lat, end_lon: x.end_lon, len_m: Math.round(len), line: [[x.lat, x.lon], [x.end_lat, x.end_lon]], unofficial: !!x.unofficial, corridor: null, ord: null };
            }
            if (x.type === 'zone' || x.type === 'mobile_zone') r.zone_len_m = 1000;
            if (x.unofficial) r.unofficial = true;
            return r;
        };
        inp.manual.items.forEach((x) => add(fromItem(x, 'man:' + x.id, x.id, x.at)));
        // (two cars may give two marks one id: the later one's record is named by its car too)
        const used = new Set();
        inp.marks.marks.forEach((m) => {
            if (m.state !== 'accepted' || !m.rec || m.kind === 'not_here') return;
            const ref = used.has(m.id) ? m.id + '.' + sha(m.car).slice(0, 8) : m.id;
            used.add(m.id);
            add(fromItem(m.rec, 'own:' + ref, ref, m.decided));
        });
        const hides = inp.marks.marks.filter((m) => m.state === 'accepted' && m.kind === 'not_here' && m.hide)
            .map((m) => Object.assign({ target: m.hide, mark: m.id, car: m.car, at: m.decided || 0, from: [m.lat, m.lon] }, m.hide_at ? { place: m.hide_at } : {}));
        return { byCc, hides };
    }

    /** { n, hash, pub (pubOf) } of a country's base on disk (out/db), or null: kept in memory, the records are not (review O-1). */
    async function metaOf(cc) {
        if (meta.has(cc)) return meta.get(cc);
        const old = await FS.readGzJson(F('db', cc + '.json.gz'));
        const m = old && Array.isArray(old.records) ? { n: old.records.length, hash: sha(JSON.stringify(old.records)), pub: pubOf(old.records) } : null;
        meta.set(cc, m);
        return m;
    }

    /** A country's base read from disk (records), or null. */
    async function loadRecs(cc) {
        const old = await FS.readGzJson(F('db', cc + '.json.gz'));
        return old && Array.isArray(old.records) ? old.records : null;
    }

    async function rebuildCountry(cc, inp, own) {
        const eff = inp.eff;
        const on = new Set();
        const all = ['osm', 'rs_toll'].concat(Object.keys(ADAPTERS), FD.ids());
        for (const id of all) {
            const s = S.SRC[id];
            if (!eff.sources[id] || (s.countries[0] !== '*' && s.countries.indexOf(cc) < 0)) continue;
            if (S.isFile(id) && !fileUse(id, eff)) continue;            // off, gone or too old: its caches stay on disk, unused
            on.add(id);
        }
        /** The sources' records and his own. was: of a source that shrank since the published base, what that base was made of (keepWas). */
        const gather = async (was) => {
            const x = { recs: [], sig: [], was: 0 };
            for (const id of on) {
                const w = was ? await FS.readGzJson(F('was', id, cc + '.json.gz')) : null, old = !!w && Array.isArray(w.records);
                const c = old ? w : await cache(id, cc, true);
                if (old) x.was++;
                if (c) { c.records.forEach((r) => x.recs.push(r)); x.sig.push(id); }
            }
            (own.byCc[cc] || []).forEach((r) => x.recs.push(r));
            return x;
        };
        const { recs, sig } = await gather(false);
        const before = await metaOf(cc);
        if (!recs.length && !before) { delete st.country_held[cc]; return false; }      // no base: nothing to hold (a hold read back at the start)
        const seenCc = Object.assign({}, seen[cc] || {});
        const m = M.merge(recs, { today: today(), seen: seenCc, hides: own.hides, twins: true });
        // what the open base is made of (null: a bought one has nothing here); the rest of the sources' records is let go before anything is written
        const rest = recs.some((r) => S.isPaid(r.source)) ? recs.filter((r) => !S.isPaid(r.source)) : null;
        recs.length = 0;
        // the country guard counts what stays: a day list's checks (expires) come and go every day (review D-8)
        // his own cameras are not counted: he takes them away himself, and one added is no news of the sources
        const { n, own: mine } = pubOf(m.records);
        // published, but status.json does not say so (lost): the base on disk does
        if (!st.pub[cc] && before) st.pub[cc] = before.pub;
        const prevPub = st.pub[cc] ? st.pub[cc].n - (st.pub[cc].own !== undefined ? st.pub[cc].own : before && before.pub.own || 0) : 0;
        const accepted = acceptedNow.has(cc) || inp.settings.accept.some((a) => a.source === 'osm' && a.cc === cc && st.country_held[cc] && a.held === st.country_held[cc].id);
        acceptedNow.delete(cc);
        // a source that went away (switched off, its files gone) takes its cameras with it: no guard then. One that came
        // does not lift it (it only adds), nor does one still on whose cache cannot be read: nobody took that away, so
        // the country never shrinks by it, however little
        const was = st.pub[cc] ? st.pub[cc].sig.split(',').filter(Boolean) : [];
        const went = was.some((x) => !on.has(x)), unread = was.some((x) => on.has(x) && sig.indexOf(x) < 0);
        if (((prevPub >= 20 && n - mine < 0.8 * prevPub && !went) || (unread && n - mine < prevPub)) && !accepted) {
            if (!st.country_held[cc] || st.country_held[cc].count !== n - mine) {
                st.country_held[cc] = { id: 'country-' + cc.toLowerCase() + '-' + cfg.now(), count: n - mine, prev: prevPub, at: cfg.now() };
                log.warn('held', { source: 'all', cc, count: n - mine, prev: prevPub });
            }
            // the base of the sources as they were, with his own cameras and hides of now (none kept, or one too few: the base stays as it was)
            const w = unread ? null : await gather(true);
            if (w && w.was) {
                const seenW = Object.assign({}, seen[cc] || {});
                const mw = M.merge(w.recs, { today: today(), seen: seenW, hides: own.hides, twins: true }), pw = pubOf(mw.records);
                if (pw.n - pw.own >= 0.8 * prevPub) return commit(cc, mw, w.recs.some((r) => S.isPaid(r.source)) ? w.recs.filter((r) => !S.isPaid(r.source)) : null, seenW, w.sig, own, before);
            }
            // the open base stays too; one that is not there yet (the first start of this version) is made of what the sources say now
            if (!await FS.stamp(F('open', cc + '.json.gz'))) await openCountry(cc, rest, seen[cc], own);
            return false;                                   // the base on disk stays as it was
        }
        delete st.country_held[cc];
        // his yes to a country is one to what each of its sources gives now
        if (accepted) on.forEach((id) => { const j = st.jobs[id + ':' + cc]; if (j) { j.best = j.count || 0; j.best_at = cfg.now(); } });
        const changed = await commit(cc, m, rest, seenCc, sig, own, before);
        for (const id of all) await FS.remove(F('was', id, cc + '.json.gz'));
        return changed;
    }

    /** The merged records of a country become its base on disk (out/db, out/open). -> is it another one than before */
    async function commit(cc, m, rest, seenCc, sig, own, before) {
        await openCountry(cc, rest, seen[cc], own);
        seen[cc] = {};
        m.records.forEach((r) => r.src.forEach((s) => { if (seenCc[s.id]) seen[cc][s.id] = seenCc[s.id]; }));
        const json = JSON.stringify(m.records);
        const hash = sha(json);
        const same = !!before && before.hash === hash;
        const p = pubOf(m.records);
        if (!same) {
            const text = '{"v":1,"cc":' + JSON.stringify(cc) + ',"built":' + JSON.stringify(new Date(cfg.now()).toISOString()) + ',"records":' + json + '}';
            await FS.writeAtomic(F('db', cc + '.json.gz'), await gzip(Buffer.from(text), { level: 6 }), D.tmp);
        }
        // (after the write: what the guard compares with is what is published)
        st.pub[cc] = { n: p.n, sig: sig.join(','), at: cfg.now(), own: p.own };
        meta.set(cc, { n: p.n, hash, pub: st.pub[cc] });
        return !same;
    }

    /**
     * out/open/<CC>.json.gz: the country's base as it would be without the bought ones; no file where they have nothing (its base in out/db is
     * the open one). Never rejects: a failure here costs the open packs their news, never the owner's car anything.
     */
    async function openCountry(cc, rest, seenCc, own) {
        const file = F('open', cc + '.json.gz');
        try {
            if (!rest) { await FS.remove(file); return; }
            await FS.mkdirs(F('open'));
            const m = M.merge(rest, { today: today(), seen: Object.assign({}, seenCc), hides: own.hides, twins: true });
            const old = await FS.readGzJson(file);
            if (old && Array.isArray(old.records) && JSON.stringify(old.records) === JSON.stringify(m.records)) return;
            await FS.writeGzJson(file, { v: 1, cc, built: new Date(cfg.now()).toISOString(), records: m.records }, D.tmp);
        } catch (e) {
            openOwed = true;
            log.error('cams_write', { name: 'open', cc, code: String(e && e.code || 'error').slice(0, 30) });
        }
    }

    function freshness(cc) {
        let t = 0;
        Object.keys(st.jobs).forEach((k) => { const j = st.jobs[k]; if (j.cc === cc && j.last_ok > t && !S.isFile(j.source)) t = j.last_ok; });
        return t || null;
    }

    /* ---------------- the owner's camera files (in/paid/<dir>/: files.js) ---------------- */

    /**
     * A file source's records are used: on, its folder has files, its last good set at most maxDays old, and the builder
     * did not die on its set (crashed: its caches may be half the new set's, and they killed it): fileReady; one that only
     * adds (POIbase) also only while the budget holds it beside the others.
     */
    function fileReady(id, eff) {
        const f = st.files[id];
        const s = S.SRC[id];
        return !!(eff.sources[id] && f && f.done && f.sig && f.sig !== 'none' && f.err !== 'crashed' && f.file_at && cfg.now() - f.file_at <= (s.maxDays || 365) * DAY);
    }
    const fileUse = (id, eff) => fileReady(id, eff) && !crowded(id, eff);

    /** The file sources in use that a source that only adds stands beside. */
    const besides = (id, eff) => FD.ids().filter((o) => o !== id && !S.isAddOnly(o) && fileUse(o, eff));

    /**
     * What a source that only adds is read beside: the sets and the counts of the other file sources in use ('': none, or
     * no such source). Its set's budget and the countries of its points near a border depend on them, so another value than
     * at its last run (f.beside) reads it again (filePass): a set refused beside SCDB's is taken once SCDB's shrank or went.
     */
    function besideOf(id, eff) {
        const use = S.isAddOnly(id) ? besides(id, eff) : [];
        if (!use.length) return '';
        const o = FD.othersOf(id, st.jobs, (x) => use.indexOf(x) >= 0);
        return sha(JSON.stringify([use.map((x) => [x, st.files[x].done]), Object.keys(o.byCc).sort().map((cc) => [cc, o.byCc[cc]])])).slice(0, 16);
    }

    /**
     * What is over the budget (files.js overBudget) when the caches of a source that only adds go in beside those of the
     * other file sources in use: its own set was within it when it was taken, but SCDB's may have come or grown since,
     * and that one is never refused for it (files.js othersOf). null: it fits, or the source is no such one.
     */
    function crowded(id, eff) {
        if (!S.isAddOnly(id)) return null;
        const mine = {};
        Object.keys(st.jobs).forEach((k) => { const j = st.jobs[k]; if (j.source === id && j.count > 0) mine[j.cc] = j.count; });
        const use = besides(id, eff);
        return FD.overBudget(mine, FD.othersOf(id, st.jobs, (o) => use.indexOf(o) >= 0), cfg.fileBudget || FD.BUDGET);
    }

    /** The count of the country rule's labels as the jobs know it (a run again when it changed by a tenth). */
    function labelSum() {
        let n = 0;
        Object.keys(st.jobs).forEach((k) => { const j = st.jobs[k]; if (!S.isFile(j.source) && j.source !== 'rs_toll') n += j.count || 0; });
        return n;
    }

    /**
     * One run of a file source: parse its files, take its records per country. -> the countries whose cache changed.
     * Only once the set read before it in this step has its rebuild (filePass, settle): on disk one source runs at a time.
     * `running` is on disk before the parse and cleared after the step's rebuild (filesStep): a builder killed in between
     * (memory: docker's OOM kill) finds it at its start and skips that set (crashed) instead of dying on it again.
     */
    async function fileRun(id, list, f, changed, eff) {
        const t0 = Date.now();
        // a set taken under another country rule: this run may be taken without the guards (once: f.rule after it)
        const newRule = !!f.done && f.rule !== FD.RULE;
        ranHere.add(id);
        f.tried = list.sig;
        f.run_at = cfg.now();
        f.labels = labelSum();
        f.beside = besideOf(id, eff);
        f.running = list.sig;
        await writeStatus();
        let r;
        try {
            const known = S.isAddOnly(id) ? await FD.labels(F('src'), besides(id, eff)) : null;
            r = await FD.run(id, list, { L: await FD.labels(F('src')), known, now: cfg.now(), others: FD.othersOf(id, st.jobs, (o) => fileUse(o, eff)), budget: cfg.fileBudget || undefined });
        } catch (e) {
            r = { err: String(e && e.code || 'error').slice(0, 30), stats: null };
        }
        f.err = r.err || null;
        if (r.stats) f.stats = r.stats;
        if (r.err) {
            log.warn('files', { source: id, status: 'error', code: f.err, n: list.files.length, bytes: list.bytes, ms: Date.now() - t0 });
            return;
        }
        // every country with rows now or a cache before: one whose rows are all gone gets 0 (the shrink guard decides);
        // the records of one country at a time (heap); the same records as last time: nothing to take (the daily run)
        const ccs = new Set(r.ccs);
        // (a cache that cannot be read counts too: written anew it lets its country go, see rebuildCountry's unread)
        const had = (cc) => !!st.pub[cc] && st.pub[cc].sig.split(',').indexOf(id) >= 0;
        for (const c of S.COUNTRIES) if (!ccs.has(c.cc) && (had(c.cc) || await cache(id, c.cc))) ccs.add(c.cc);
        // a new rule takes without the guards only the very set the old rule took (a new one, maybe a cut copy, or one
        // the source was off for at the update: the guards; so is one that changed while it was read: a copy that came
        // between the listing and the read), and only with about the cameras the caches hold: a rule moves rows between
        // countries and drops few, so far fewer rows are a cut set, not the rule. The caches count each camera once
        // (the old rule's holds left a row in two countries' caches). A held country goes without its guards only when
        // most of the cameras of its cache are still in the set, in whatever country (the rule moved them); a hold over
        // rows the files lost (a cut file of one country) stays
        let force = false, guarded = null;
        const keepHeld = new Set();
        if (newRule) {
            if (list.sig !== f.done || r.changed || (await FD.listing(D.in, id)).sig !== list.sig) guarded = 'new_set';
            else {
                const ids = new Set();
                const heldIds = new Map();
                for (const c of S.COUNTRIES) {
                    const x = await cache(id, c.cc, true);
                    if (!x) continue;
                    x.records.forEach((q) => ids.add(q && q.id));
                    const j = st.jobs[id + ':' + c.cc];
                    if (j && j.held && x.records.length) heldIds.set(c.cc, x.records.map((q) => q && q.id));
                }
                if (r.stats.rows < RULE_KEEP * ids.size) guarded = 'short';
                else if (heldIds.size) {
                    ids.clear();
                    r.ccs.forEach((cc) => r.records(cc).forEach((q) => ids.add(q.id)));
                    heldIds.forEach((list2, cc) => { if (list2.filter((x) => ids.has(x)).length < RULE_KEEP * list2.length) keepHeld.add(cc); });
                }
            }
            force = !guarded;
        }
        const hashes = f.hashes && typeof f.hashes === 'object' ? f.hashes : {};
        f.hashes = {};
        const moved = new Map();        // a new rule: country -> how many rows it moved (the page names the most first)
        let dropped = 0;
        try {
            for (const cc of Array.from(ccs).sort()) {
                const recs = r.records(cc);
                const h = sha(JSON.stringify(recs)).slice(0, 16);
                const j = st.jobs[id + ':' + cc];
                const fc = force && !keepHeld.has(cc);
                if (hashes[cc] === h && j && (j.held ? !fc && j.held.hash === h : await cache(id, cc))) { f.hashes[cc] = h; continue; }
                if (fc && j && j.held) dropped++;
                const before = j ? j.count || 0 : 0;
                const t = await take(id, cc, { records: recs, errors: 0, dropped: 0, feedDate: r.feedDate }, 0, 0, null, fc);
                if (t === 'ok') { changed.add(cc); st.jobs[id + ':' + cc].last_ok = list.newest; if (fc) moved.set(cc, Math.abs(recs.length - before)); }
                if (t === 'held') st.jobs[id + ':' + cc].held.hash = h;
                if (t !== 'error') f.hashes[cc] = h;
            }
        } catch (e) {
            // a cache that could not be written (the disk full, out/src not writable): the countries taken so far stay,
            // the rest keep their caches and hashes; the set failed (read again a day on, with new files or once after
            // a restart: never every pass), a new rule still waits and takes the countries it took here once more
            f.hashes = Object.assign({}, hashes, f.hashes);
            moved.forEach((n, cc) => { delete f.hashes[cc]; });
            f.err = 'write';
            log.warn('files', { source: id, status: 'error', code: 'write', why: String(e && e.code || 'error').slice(0, 30), n: list.files.length, bytes: list.bytes, ms: Date.now() - t0 });
            return;
        }
        f.done = list.sig;
        f.file_at = list.newest;
        if (newRule) {
            // the countries the rule moved: no country guard in the rebuild of this step (a rule comes with a start, whose
            // first pass judges every other country again: one held before stays held, by the same id, only if it still is)
            moved.forEach((n, cc) => acceptedNow.add(cc));
            const order = Array.from(moved.keys()).sort((a, b) => (moved.get(b) - moved.get(a)) || (a < b ? -1 : 1));
            // the holds that stay (the files lost most of that country's cameras): the page names them
            const kept = Array.from(keepHeld).filter((cc) => st.jobs[id + ':' + cc] && st.jobs[id + ':' + cc].held).sort();
            st.country_rule = { v: FD.RULE, at: cfg.now(), moved: order, dropped, guarded, kept };
            log.info('country_rule', Object.assign({ source: id, version: FD.RULE, n: moved.size, removed: dropped }, guarded ? { reason: guarded } : {}, kept.length ? { kept: kept.length } : {}));
        }
        f.rule = FD.RULE;
        log.info('files', { source: id, status: 'ok', n: list.files.length, bytes: list.bytes, rows: r.stats.rows, ms: Date.now() - t0 });
    }

    /**
     * A listing of a file source's folder seen (filePass, look): a new one starts its watch (seen, seen_at), the same one
     * again keeps it; listed is its number of files (the page: «файлы найдены» before they are read). -> it is a set
     * now: the same listing at least SETTLE_MS, no other between.
     */
    function watch(f, list) {
        f.listed = list.files.length;
        if (list.sig !== f.seen) { f.seen = list.sig; f.seen_at = cfg.now(); return false; }
        return cfg.now() - (isNum(f.seen_at) ? f.seen_at : 0) >= SETTLE_MS;
    }

    /**
     * While a pass waits for an answer (the timer, every LOOK_MS): each folder listed, nothing parsed, nothing built, so
     * a set copied during a long request is a set at the next step of the pass. Never during the step itself.
     */
    function look() {
        if (!ready || closing || stepping || looking || !st.on) return looking || Promise.resolve();
        looking = (async () => {
            let moved = false;
            for (const id of FD.ids()) {
                const list = await FD.listing(D.in, id);
                if (list.err || stepping) continue;
                const f = st.files[id] || (st.files[id] = {});
                const before = f.seen + ':' + f.listed;
                watch(f, list);
                if (f.seen + ':' + f.listed !== before) moved = true;
            }
            if (moved && !closing) await writeStatus();
        })().catch(() => {}).then(() => { looking = null; });
        return looking;
    }

    /**
     * The file sources' step: filePass, the rebuild of what it changed (everything when all, or when a source came into
     * use or went out of it; also: more countries to rebuild), then `running` off the disk. Two sets due in one step
     * (both new, or the daily run) are read one after the other, the first one's rebuild between them (settle). At the
     * start of a pass (start: a set read again, a day on or when the labels moved) and during a long one, for a new set (or
     * one that only adds, when the sets it stands beside changed): after each job, before each Overpass try while the job
     * holds no answer (passBody, between). -> st.files changed (status.json to write)
     */
    async function filesStep(inp, all, also, start) {
        const before = JSON.stringify(st.files);
        if (looking) await looking;
        stepping = true;
        try {
            const fp = await filePass(inp, !!start);
            if (all || fp.full) await rebuild(inp);
            else {
                const ccs = new Set(also || []);
                fp.changed.forEach((cc) => ccs.add(cc));
                if (ccs.size) await rebuild(inp, Array.from(ccs).sort());
            }
        } finally {
            stepping = false;
            // the file runs of this step and the rebuild with them are over (or threw: no crash): running off the disk
            let ran = false;
            FD.ids().forEach((id) => { const f = st.files[id]; if (f && f.running) { delete f.running; ran = true; } });
            if (ran) await writeStatus();
        }
        return JSON.stringify(st.files) !== before;
    }

    /**
     * Before the next file source's run in a step: the rebuild with what the ones before it changed, and their `running`
     * off (fileRun writes it with its own). A builder that dies on the next set, or building with it, then finds only that
     * one's mark at its start: POIbase's set never takes SCDB out of use, nor the other way round. (A mark found on disk
     * for a source later in the list stays: out.ran is this step's runs only.)
     */
    async function settle(inp, out) {
        if (!out.ran.length) return;
        if (out.full) await rebuild(inp);
        else if (out.changed.size) await rebuild(inp, Array.from(out.changed).sort());
        out.full = false;
        out.changed.clear();
        out.ran.splice(0).forEach((id) => { delete st.files[id].running; });
    }

    /**
     * The file sources: list each folder; parse a set whose listing has settled (watch) and is new, or at the start of a
     * pass (start) a day old or the labels changed by a tenth (once a pass, as before); one that only adds also when the
     * other file sources it stands beside changed (besideOf; not while it has no room beside them: crowded).
     * -> { changed: Set of countries, full: in use changed }
     */
    async function filePass(inp, start) {
        const out = { changed: new Set(), full: false, ran: [] };
        for (const id of FD.ids()) {
            const s = S.SRC[id];
            const f = st.files[id] || (st.files[id] = {});
            const list = await FD.listing(D.in, id);
            const errBefore = f.dir_err || null;
            f.dir_err = list.err;
            // the builder died during the last run of this very set (a pass sets running and clears it when done)
            if (f.running) {
                if (f.running === list.sig) {
                    f.err = 'crashed';
                    crashedHere.add(id);
                    log.warn('files', { source: id, status: 'error', code: 'crashed', n: list.files.length, bytes: list.bytes });
                }
                delete f.running;
            }
            // a folder or file the builder may not read, or a link: the last listing stays (f.seen, f.sig, f.files; never
            // an empty set: review 18.12.2026), nothing is parsed, nothing dropped. Else a listing that has not settled
            // yet (new, or the same for under SETTLE_MS): a later step first
            if (list.err) {
                if (list.err !== errBefore) log.warn('files', { source: id, status: 'error', code: list.err, n: list.files.length });
            } else if (watch(f, list)) {
                f.sig = list.sig;
                f.files = list.files.length;
                f.skipped = list.skipped;
                const ls = labelSum();
                // a set it died on: not again in this process, only when its files change or the builder is started
                // again (docker compose restart cams: one more try; the kill's own restart finds running and skips it).
                // A new country rule: at the next pass, unless that set's last run failed (too big, unreadable: then a
                // day on or new files, never every pass: also when a cache could not be written). The server's
                // borders.json unread or a cache not written: once after a restart (an update mends the file, the owner
                // frees the disk)
                const again = f.err === 'crashed' ? !crashedHere.has(id) : (cfg.now() - (f.run_at || 0) >= DAY || Math.abs(ls - (f.labels || 0)) > Math.max(100, 0.1 * (f.labels || 0)) ||
                    (!!f.done && f.rule !== FD.RULE && !f.err) || ((f.err === 'borders' || f.err === 'write') && !ranHere.has(id)));
                // one that only adds: again when what it stands beside changed; not while the budget has no room for it
                const moved = f.err !== 'crashed' && (f.beside || '') !== besideOf(id, inp.eff);
                const waits = f.err !== 'crashed' && !!crowded(id, inp.eff);
                const due = list.sig !== 'none' && inp.eff.sources[id] && (list.sig !== f.tried || (!waits && (moved || (start && again))));
                if (due) {
                    await settle(inp, out);
                    out.ran.push(id);
                    await fileRun(id, list, f, out.changed, inp.eff);
                }
            }
            const use = fileUse(id, inp.eff);
            if (use !== !!f.used) { f.used = use; out.full = true; }
            f.crowd = fileReady(id, inp.eff) ? crowded(id, inp.eff) : null;       // only the budget keeps it out
            const age = f.file_at ? cfg.now() - f.file_at : 0;
            f.state = !inp.eff.sources[id] ? 'off' : f.dir_err ? 'error' : !f.sig ? 'wait' : f.sig === 'none' ? 'none' : !f.done ? (f.err ? 'error' : 'wait') :
                age > (s.maxDays || 365) * DAY ? 'expired' : f.err || f.crowd ? 'error' : age > (s.warnDays || 30) * DAY ? 'old' : 'ok';
        }
        return out;
    }

    /**
     * The packs and the page's views from the bases on disk, one country's records in memory at a time (review O-1):
     * each country gives its pack rows, its sources, its next expiry, its summary, its cells and the marks near it.
     * -> what publishOpen() needs: { paid: the countries with a record of a bought base, data: those with records, unread, fresh: the sets whose
     * pack is what the bases say now }
     */
    async function publish(inp) {
        const eff = inp.eff;
        const nowMs = cfg.now();
        const rowsBy = {}, srcBy = {};
        let nextExp = null;
        // the views
        const countries = {};
        const hidden = [];
        const cells = {};
        const pending = inp.marks.marks.filter((m) => m.state === 'pending').slice(-MARKS_VIEW_MAX)
            .map((m) => ({ m, cands: S.candidates(m.lat, m.lon), keyAt: Infinity, keyHit: null, best: 300, near: null }));
        // per source: its records in the bases, those merged with another source's, the cameras it alone brings. A source
        // that only adds (POIbase) is no other source to the rest: their counts are the same with and without it
        const bySrc = {};
        const paid = new Set(), data = new Set(), fresh = new Set();
        const unread = new Set();       // published countries whose base cannot be read (and is not made again: held): their packs stay
        for (const c of S.COUNTRIES) {
            const recs = await loadRecs(c.cc);
            if (!recs) {
                if (st.pub[c.cc] && st.pub[c.cc].n > 0) { unread.add(c.cc); log.warn('cams_state', { name: 'db', cc: c.cc, status: LOST }); }
                continue;
            }
            const x = { total: 0, types: {}, sources: {}, hidden: 0, fresh: freshness(c.cc), packed: 0 };
            const ids = new Set();
            recs.forEach((r) => {
                if (typeof r.expires === 'number' && r.expires > nowMs && (nextExp === null || r.expires < nextExp)) nextExp = r.expires;
                // a check of the day that stays out of the pack leaves its source out of the attribution too (the car reads
                // a pack that names it_bz as one with South Tyrol's posts in it)
                if (!PUB.dayCheck(r) || PUB.keep(r, eff.countries[c.cc], nowMs, eff.sources)) r.src.forEach((s) => ids.add(s.source));
                x.total++;
                x.types[r.type] = (x.types[r.type] || 0) + 1;
                if (r.src.some((s) => S.isPaid(s.source))) paid.add(c.cc);
                new Set(r.src.filter((s) => !s.folded).map((s) => s.source)).forEach((s) => { x.sources[s] = (x.sources[s] || 0) + 1; });
                const all = new Set(r.src.map((s) => s.source)), core = new Set(Array.from(all).filter((s) => !S.isAddOnly(s)));
                r.src.forEach((s) => {
                    const b = bySrc[s.source] || (bySrc[s.source] = { total: 0, merged: 0, added: 0, toll: 0 });
                    b.total++;
                    if ((S.isAddOnly(s.source) ? all : core).size > 1) b.merged++;
                    if (s.toll) b.toll++;
                });
                const lone = core.size ? core : all;
                if (lone.size === 1) bySrc[Array.from(lone)[0]].added++;
                if (r.hidden) {
                    x.hidden++;
                    if (hidden.length < 500) hidden.push({ id: r.id, cc: c.cc, type: r.type, maxspeed: r.maxspeed, lat: r.lat, lon: r.lon, mark: r.hidden.mark, car: r.hidden.car });
                }
                // where each country's cameras are (0.05 degree cells): the receiver's page guesses the country of a place near a border by it
                const k = Math.floor(r.lat / 0.05) + ':' + Math.floor(r.lon / 0.05);
                cells[k] = cells[k] && cells[k] !== c.cc ? '*' : c.cc;
            });
            countries[c.cc] = x;
            if (recs.length) {
                data.add(c.cc);
                rowsBy[c.cc] = PUB.rows(recs, eff.countries[c.cc], nowMs, eff.sources);
                srcBy[c.cc] = ids;
            }
            // the pending marks: the camera the car named (its key) in the first country of the mark that has it, else the nearest
            const here = pending.filter((p) => p.cands.indexOf(c.cc) >= 0);
            if (here.length) {
                let byKey = null;
                here.forEach((p) => {
                    const ci = p.cands.indexOf(c.cc);
                    if (p.m.k !== undefined && ci < p.keyAt) {
                        if (!byKey) byKey = new Map(recs.map((r) => [P.key31(r.id), r]));
                        const r = byKey.get(p.m.k);
                        if (r && G.dist(p.m.lat, p.m.lon, r.lat, r.lon) <= 1000) { p.keyAt = ci; p.keyHit = r; }
                    }
                    recs.forEach((r) => {
                        if (Math.abs(r.lat - p.m.lat) > 0.01) return;
                        const d = G.dist(p.m.lat, p.m.lon, r.lat, r.lon);
                        if (d < p.best) { p.best = d; p.near = r; }
                    });
                });
            }
        }
        st.next_expiry = nextExp;
        const sets = PUB.sets(eff, (cc) => !!rowsBy[cc] || !!srcBy[cc] || unread.has(cc));
        let changed = packsMended;
        const built = new Date(nowMs).toISOString();
        const keep = {};
        const bad = {};         // the rows the car could not read, left out of a set
        const over = {};        // the sets built over the car's cap: not published, the old pack (if any) stays
        const dups = {};
        for (const set of Object.keys(sets).sort()) {
            if (current.sets[set] && sets[set].some((cc) => unread.has(cc))) { keep[set] = current.sets[set]; continue; }
            if (sets[set].every((cc) => unread.has(cc))) continue;
            const all = [];
            const srcIds = new Set();
            sets[set].forEach((cc) => {
                (rowsBy[cc] || []).forEach((r) => all.push(r));
                (srcBy[cc] || new Set()).forEach((x) => srcIds.add(x));
            });
            // no camera twice in a pack (15 m; 30 m across a border), then the self-check counts what is left (0)
            const dd = PUB.dedupe(all);
            let rows = dd.rows;
            dups[set] = { removed: dd.removed, xborder: dd.xborder, left: PUB.nearPairs(rows) };
            if (dups[set].left) log.warn('pack_check', { set, n: dups[set].left, removed: dd.removed });
            const cur = current.sets[set];
            let trial = PUB.pack(set, rows, eff, srcIds, 0, '');
            if (cur && cur.content === trial.content) { keep[set] = cur; fresh.add(set); continue; }
            const rd = PUB.readable(set, rows, eff, srcIds);
            if (rd.bad || !rd.ok) log.warn('publish', { set, status: 'unreadable', n: rd.bad, count: rows.length });
            if (!rd.ok) { if (cur) keep[set] = cur; continue; }
            if (rd.bad) {
                bad[set] = rd.bad;
                rows = rd.rows;
                trial = PUB.pack(set, rows, eff, srcIds, 0, '');
                if (cur && cur.content === trial.content) { keep[set] = cur; fresh.add(set); continue; }
            }
            const serial = current.serial + 1;
            const p = PUB.pack(set, rows, eff, srcIds, serial, built);
            const gz = await gzip(Buffer.from(JSON.stringify(p.obj)), { level: 9 });
            if (gz.length > PUB.MAX_PACK) {
                log.warn('publish', { set, status: 'too_big', bytes: gz.length, count: rows.length });
                over[set] = { bytes: gz.length, count: rows.length };
                if (cur) keep[set] = cur;
                continue;
            }
            const file = set + '-' + serial + '.json.gz';
            await FS.writeAtomic(F('packs', file), gz, D.tmp);
            current.serial = serial;
            keep[set] = { serial, sha256: sha(gz), file, bytes: gz.length, count: rows.length, built, etag: PUB.etag(serial, gz), content: p.content };
            fresh.add(set);
            log.info('publish', { set, serial, count: rows.length, bytes: gz.length, removed: dd.removed, n: dups[set].left });
            changed = true;
        }
        if (Object.keys(current.sets).some((x) => !keep[x])) changed = true;
        current.sets = keep;
        // /cams: a refused set says so (the car keeps the old europe pack, without the new cameras); «near the cap» is of
        // the europe pack this pass published or kept unchanged, never of an old one kept because the new one is too big
        st.pack_over = Object.keys(over).length ? over : null;
        st.pack_bad = Object.keys(bad).length ? bad : null;
        const eu = over.europe ? null : keep.europe;
        st.big = eu && (eu.bytes > PUB.BIG_PACK || eu.count > PUB.BIG_ROWS) ? { bytes: eu.bytes, count: eu.count } : null;
        if (changed) {
            packsMended = true;             // (until it is on disk: a write that failed is made at the next rebuild)
            await writeView('current', S.OUT_MAX.current, current, F('packs', 'current.json'));
            packsMended = false;
            // the 5 newest files of each set stay, and the one in use always; the others (and the sets that are gone) go
            // (an open set may be such a file: then it stays as well)
            const files = await FS.listFiles(F('packs')), open = openFiles();
            const bySet = {};
            files.forEach((f) => { const m = /^([a-z]+)-(\d+)\.json\.gz$/.exec(f); if (m) (bySet[m[1]] || (bySet[m[1]] = [])).push(Number(m[2])); });
            for (const set of Object.keys(bySet)) {
                const list = bySet[set].sort((a, b) => b - a);
                const drop = keep[set] ? list.slice(KEEP_PACKS) : list;
                for (const x of drop) {
                    const file = set + '-' + x + '.json.gz';
                    if ((!keep[set] || keep[set].file !== file) && !open.has(file)) await FS.remove(F('packs', file));
                }
            }
        }
        // the views of the page (summary, the pending marks, the country cells)
        const sources = {};
        Object.keys(st.jobs).forEach((k) => {
            const j = st.jobs[k];
            const x = sources[j.source] || (sources[j.source] = { last_ok: 0, count: 0, fails: 0 });
            if (j.last_ok > x.last_ok) x.last_ok = j.last_ok;
            x.count += j.count || 0;
            x.fails = Math.max(x.fails, j.fails || 0);
        });
        // a file source's «Последний приход» is its file's date; «Записей» what is in use
        FD.ids().forEach((id) => {
            const f = st.files[id];
            if (!sources[id] && !(f && f.file_at)) return;
            const x = sources[id] || (sources[id] = { last_ok: 0, count: 0, fails: 0 });
            x.last_ok = f && f.file_at ? f.file_at : 0;
            if (!fileUse(id, eff)) x.count = 0;
        });
        await writeView('summary', S.OUT_MAX.summary, { v: 1, at: cfg.now(), countries, sources, merge: bySrc, dups, hidden, rs_toll: eff.sources.rs_toll ? st.rs_toll : null });
        const view = {};
        pending.forEach((p) => {
            const near = p.keyHit || p.near;
            const cc = near ? near.country : S.guessCountry(p.m.lat, p.m.lon);
            // the camera's place goes with it into the mark that hides it (not a bought base's: only the id of its record)
            const at = near && !S.isPaid(near.src[0].source) ? { lat: near.lat, lon: near.lon, brg: typeof near.bearing === 'number' && !near.bidir ? near.bearing : null } : {};
            view[S.markKey(p.m)] = { cc, near: near ? Object.assign({ id: near.id, type: near.type, d: Math.round(G.dist(p.m.lat, p.m.lon, near.lat, near.lon)), lim: near.maxspeed, hidden: !!near.hidden }, at) : null };
        });
        await writeView('marks_view', S.OUT_MAX.marks_view, { v: 1, at: cfg.now(), marks: view });
        await writeView('cc_grid', S.OUT_MAX.cc_grid, { v: 1, cell: 0.05, cells });
        return { paid, data, unread, fresh };
    }

    const openFiles = () => new Set(Object.keys(current.open || {}).map((set) => current.open[set].file));

    /**
     * The packs of a car without the flag «моя машина», after those of the flagged one (publish(), what: its answer). A set where no bought base has
     * a part is that same pack; any other is built of the open bases, with a number of its own. What cannot be read keeps its open pack; there was
     * none yet: it is not named, and the car waits. Never one with a bought camera instead. Never rejects.
     */
    async function publishOpen(inp, what) {
        const eff = inp.eff, nowMs = cfg.now(), was = JSON.stringify([current.open, current.open_serial]), open = {}, built = new Date(nowMs).toISOString();
        const had = current.open || {}, mend = openMend;
        let serial = current.open_serial || 0;
        try {
            const sets = PUB.sets(eff, (cc) => what.data.has(cc) || what.unread.has(cc)), bases = new Map();
            const own = Object.keys(sets).filter((set) => !(current.sets[set] && what.fresh.has(set) && !sets[set].some((cc) => what.paid.has(cc))));
            // each country once, only its rows kept
            for (const cc of new Set([].concat(...own.map((set) => sets[set])))) {
                const x = what.paid.has(cc) ? await FS.readGzJson(F('open', cc + '.json.gz')) : null, recs = what.paid.has(cc) ? x && Array.isArray(x.records) ? x.records : null : await loadRecs(cc);
                if (!recs) { log.warn('cams_state', { name: 'open', cc, status: LOST }); bases.set(cc, null); continue; }
                const ids = new Set();
                recs.forEach((r) => { if (!PUB.dayCheck(r) || PUB.keep(r, eff.countries[cc], nowMs, eff.sources)) r.src.forEach((s) => ids.add(s.source)); });
                bases.set(cc, { rows: PUB.rows(recs, eff.countries[cc], nowMs, eff.sources), ids, n: recs.length });
            }
            for (const set of Object.keys(sets).sort()) {
                if (own.indexOf(set) < 0) { open[set] = current.sets[set]; continue; }
                if (sets[set].some((cc) => !bases.get(cc))) { if (had[set]) open[set] = had[set]; continue; }
                const all = [], ids = new Set();
                sets[set].forEach((cc) => { const b = bases.get(cc); b.rows.forEach((r) => all.push(r)); b.ids.forEach((x) => ids.add(x)); });
                if (!sets[set].some((cc) => bases.get(cc).n)) continue;             // only a bought base knows a camera there
                if (Array.from(ids).some((id) => S.isPaid(id))) throw Object.assign(new Error('a bought source in an open pack'), { code: 'paid' });
                const rd = PUB.readable(set, PUB.dedupe(all).rows, eff, ids), rows = rd.rows;
                if (rd.bad || !rd.ok) log.warn('publish_open', { set, status: 'unreadable', n: rd.bad, count: rows.length });
                if (!rd.ok) { if (had[set]) open[set] = had[set]; continue; }
                const trial = PUB.pack(set, rows, eff, ids, 0, '');
                // the same as it was; after current.json was lost also an older file of the flagged car's, from before the bought base came
                const same = [had[set]].concat(spare[set] || []).find((e) => e && e.content === trial.content);
                if (same && await FS.stamp(F('packs', same.file))) { open[set] = same; continue; }
                const p = PUB.pack(set, rows, eff, ids, serial + 1, built), gz = await gzip(Buffer.from(JSON.stringify(p.obj)), { level: 9 });
                if (gz.length > PUB.MAX_PACK) { log.warn('publish_open', { set, status: 'too_big', bytes: gz.length, count: rows.length }); if (had[set]) open[set] = had[set]; continue; }
                serial++;
                const file = 'open/' + set + '-' + serial + '.json.gz';
                await FS.mkdirs(F('packs', 'open'));
                await FS.writeAtomic(F('packs', file), gz, D.tmp);
                open[set] = { serial, sha256: sha(gz), file, bytes: gz.length, count: rows.length, built, etag: PUB.etag(serial, gz), content: p.content };
                log.info('publish_open', { set, serial, count: rows.length, bytes: gz.length });
            }
            current.open = open;
            current.open_serial = serial;
            spare = {};
            if (JSON.stringify([open, serial]) === was && !mend) return;
            openMend = true;
            await writeView('current', S.OUT_MAX.current, current, F('packs', 'current.json'));
            openMend = false;
            const bySet = {}, used = openFiles();
            (await FS.listFiles(F('packs', 'open'))).forEach((f) => { const m = PACK_RE.exec(f); if (m) (bySet[m[1]] || (bySet[m[1]] = [])).push(Number(m[2])); });
            for (const set of Object.keys(bySet)) {
                for (const n of bySet[set].sort((a, b) => b - a).slice(open[set] ? KEEP_PACKS : 0)) { const file = 'open/' + set + '-' + n + '.json.gz'; if (!used.has(file)) await FS.remove(F('packs', file)); }
            }
        } catch (e) {
            openOwed = true;
            log.error('publish_open', { status: 'error', code: String(e && e.code || 'error').slice(0, 30) });
        }
    }

    async function rebuild(inp, only) {
        const own = ownRecords(inp);
        const list = only || S.COUNTRIES.map((c) => c.cc);
        openOwed = false;
        for (const cc of list) await rebuildCountry(cc, inp, own);
        await publishOpen(inp, await publish(inp));
        await FS.writeGzJson(F('seen.json.gz'), { v: 1, cc: seen }, D.tmp);
        if (openOwed) owe(null);
        else if (!only) { owedAt = 0; st.build_err = null; }
    }

    /**
     * A rebuild that did not get to its end (the disk full): the whole of it again at owedAt, or his change would wait for
     * the next one, for ever. e: what stopped it (null: only the open bases' part); it is thrown on.
     */
    function owe(e) {
        owedAt = cfg.now() + OWED_MS;
        st.build_err = { code: String(e && e.code || 'error').slice(0, 30), at: cfg.now() };
        if (e) throw e;
    }

    /* ---------------- the pass ---------------- */

    async function promoteAccepted(inp) {
        let n = 0;
        for (const a of inp.settings.accept) {
            if (a.cc === '*') continue;
            const j = st.jobs[a.source + ':' + a.cc];
            if (!j || !j.held || j.held.id !== a.held) continue;
            const h = await FS.readGzJson(F('held', a.source, a.cc + '.json.gz'));
            if (!h || h.id !== a.held || !Array.isArray(h.records)) continue;
            const c = { v: 1, source: a.source, cc: a.cc, at: h.at, fetched: new Date(h.at).toISOString().slice(0, 10), count: h.records.length, records: h.records };
            await FS.mkdirs(F('src', a.source));
            await FS.writeGzJson(F('src', a.source, a.cc + '.json.gz'), c, D.tmp);
            caches.set(a.source + '/' + a.cc, { count: c.count, at: c.at });
            await FS.remove(F('held', a.source, a.cc + '.json.gz'));
            j.held = null;
            j.count = c.count;
            j.best = c.count;
            j.best_at = cfg.now();
            j.last_ok = Math.max(j.last_ok || 0, Math.min(h.at, cfg.now()));
            acceptedNow.add(a.cc);
            log.info('fetch', { source: a.source, cc: a.cc, status: 'accepted', count: c.count });
            n++;
        }
        return n;
    }

    async function passBody() {
        if (!st.on) {
            if (cfg.now() - lastStatusWrite >= PULSE_MS && await ensureDirs()) {
                // switched off, not forgotten: the pulse writes status.json whole, so what is in it is read first
                if (!ready) { await loadState(); ready = true; }
                await writeStatus();
            }
            return;
        }
        const t0 = Date.now();
        if (!await ensureDirs()) return;
        if (!ready) { await loadState(); ready = true; }
        mendClock();
        const was = inBad, sig = await inSignature(), next = await readIn();
        if (!next) {
            // his cameras are not known: the packs stay as they are, and the next pass looks again
            await pulse();
            return;
        }
        inp = next;
        let dirty = sig !== inSig || was !== inBad;
        inSig = sig;
        if (owedAt && (cfg.now() >= owedAt || owedAt - cfg.now() > OWED_MS)) dirty = true;
        if (await promoteAccepted(inp)) dirty = true;
        if (st.next_expiry && cfg.now() >= st.next_expiry) dirty = true;
        const filesMoved = await filesStep(inp, dirty || !st.pass_at, null, true);
        const force = new Set();
        // (less than before: «Удалить всё» or an archive began the count anew)
        if (st.applied.refresh_n === null || inp.settings.refresh_n < st.applied.refresh_n) st.applied.refresh_n = inp.settings.refresh_n;
        if (inp.settings.refresh_n > st.applied.refresh_n) {
            st.applied.refresh_n = inp.settings.refresh_n;
            jobsOf(inp.eff).forEach((j) => { if (S.BY_CC[j.cc].tier <= 2) force.add(j.key); });
        }
        const due = jobsOf(inp.eff).filter((j) => force.has(j.key) || dueAt(j, st.jobs[j.key], first) <= cfg.now());
        first = false;
        due.sort((a, b) => (S.BY_CC[a.cc].tier - S.BY_CC[b.cc].tier) || (a.key < b.key ? -1 : 1));
        const todo = due.slice(), ran = new Set();
        while (todo.length && !closing) {
            // Serbia's night window may open while a long pass runs: its job goes next (review O-3)
            let job = null;
            if (S.BY_CC[todo[0].cc].tier !== 1) {
                job = jobsOf(inp.eff).find((x) => S.BY_CC[x.cc].tier === 1 && !ran.has(x.key) && dueAt(x, st.jobs[x.key], false) <= cfg.now()) || null;
                if (job) { const i = todo.findIndex((x) => x.key === job.key); if (i >= 0) todo.splice(i, 1); else due.push(job); }
            }
            if (!job) job = todo.shift();
            ran.add(job.key);
            const changed = await runJob(job);
            await writeStatus();
            if (closing) break;
            // the owner's changes, the job's country, and the file sources' step between the jobs (a set copied during
            // a pass of hours is read now, not after it: tail F1 of 18.12.2026)
            const moved = await lookIn();
            if (await filesStep(inp, moved, changed ? [job.cc] : null, false)) await writeStatus();
        }
        st.pass_at = cfg.now();
        if (due.length || dirty || filesMoved || cfg.now() - lastStatusWrite >= PULSE_MS) await writeStatus();
        if (due.length) log.info('pass', { ms: Date.now() - t0, jobs: due.length });
    }

    /** One pass (never rejects). Passes never overlap: a second call waits for the first. */
    function pass() {
        if (busy) return busy;
        busy = passBody().catch((e) => { try { owe(e); } catch (x) { /* logged here */ } log.error('cams_pass', { code: String(e && e.code || 'error').slice(0, 30), msg: String(e && e.message || e).slice(0, 100) }); if (ready) return writeStatus(); })
            .then(() => { busy = null; });
        return busy;
    }

    if (!cfg.noTimer) {
        const tick = () => { if (!closing) pass().then(() => { if (!closing) timer = setTimeout(tick, PASS_MS); }); };
        timer = setTimeout(tick, 1000);
        // the pulse while a job waits for an answer (a request may take 330 s, a job of 8 tries about 50 min), and the
        // folders of the file sources listed (look: a set copied now is read at the pass's next step)
        pulseTimer = setInterval(() => { if (busy && !closing && ready) { pulse().catch(() => {}); look(); } }, LOOK_MS);
        if (pulseTimer.unref) pulseTimer.unref();
    }

    /** Stops: the request on the wire is cut (docker gives 15 s), the pass ends after its job, status.json written. */
    async function close() {
        closing = true;
        if (timer) clearTimeout(timer);
        if (pulseTimer) clearInterval(pulseTimer);
        net.abort();
        if (busy) await busy;
        if (looking) await looking;
        await statusChain;
    }

    return { pass, close, state: st, cfg, net, current: () => current, meta, pulse, look, VERSION };
}

module.exports = { start, VERSION, config, REFUSED };

if (require.main === module) {
    const log = Log.make();
    process.on('uncaughtException', (e) => log.error('uncaught', { msg: String(e && (e.code || e.message) || e) }));
    process.on('unhandledRejection', (e) => log.error('unhandled', { msg: String(e && (e.code || e.message) || e) }));
    start({}).then((c) => {
        const stop = () => { c.close().then(() => process.exit(0)); };
        process.on('SIGTERM', stop);
        process.on('SIGINT', stop);
    }, (e) => {
        // a wrong setting: say so and sleep (restart: unless-stopped would otherwise loop)
        log.error('cams_start', { code: e && e.code === 'config' ? 'config' : 'error', msg: String(e && e.message || e).slice(0, 120) });
        setInterval(() => {}, 3600000);
        process.on('SIGTERM', () => process.exit(0));
    });
}
