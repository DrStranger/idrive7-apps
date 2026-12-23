'use strict';
// SPDX-License-Identifier: MIT
/**
 * probe.js - Cat Clusters' root helper, 0.5.0 (Store tool cat-clusters-mirror, root; the app requires it). The name is from
 * its first job, checks for a CarPlay mirror; those ended with 0.4.0. It does two things now:
 *  - the app may ask it to have the Store's internet uplink (mgu-uplink) scan for Wi-Fi at once; the uplink then joins a
 *    saved network the scan found. The uplink takes requests on a socket only root may use; this passes on exactly one
 *    of them, {"op":"wifi-scan"}, with no argument from the app: nothing here can join, save, forget or switch anything,
 *    and no network name or password passes through;
 *  - it hands the app what Maps on cluster logged since the last time, for the owner's own server: the render's log and
 *    the journal parts it kept around a failure (files other users may not read). Scrubbed line by line first: network,
 *    phone and device names, addresses, positions, keys and links (scrub()). It only reads them: Maps on cluster caps
 *    and removes its files itself.
 *
 * Requests: one JSON line on /run/<id>/ctl.sock (Cat Clusters' user alone, see own()):
 *   {"op":"status"} -> { type: 'ok', op, version }
 *   {"op":"wifi"}   -> { type, op, code }, code: 'ok' (the uplink scans) | 'busy' (one is being asked) | 'soon' (under 8 s
 *                      since the last, or over 120 in an hour) | 'starting' (under 150 s since the start or a wake, or the
 *                      uplink says the car's Wi-Fi starts) | 'off' (Wi-Fi off in the Store) | 'nouplink' | 'noanswer' |
 *                      'refused'. The uplink's own words never leave this file (they could name a network).
 *   {"op":"maplog"} -> { type, op, code, id }, code: 'ok' (the new lines are in /run/<id>/maps.log.gz, readable by the app's
 *                      own user alone, for 10 min) | 'none' (nothing new) | 'soon' (under 30 s since the last) | 'noapp' (the app's
 *                      user not found) | 'failed'
 *   {"op":"maplog-done","id"} -> that part is on the server: /var/opt/<id>/maplog.json remembers how far, the file goes.
 *                      Without it the same lines (and newer ones) come again the next time.
 * The 150 s: a scan while the car starts its own Wi-Fi, at a start or after sleep, can leave wireless CarPlay without it.
 * A wake is seen by /proc/uptime going on while the monotonic clock stood still, looked at every 15 s and at a request.
 *
 * At start, once: what the builds before 0.5.0 left is removed (their results in /var/opt/<id>, the grabber's scratch
 * files), and a maps.log.gz nobody took. /run/<id>/status.json (0644): { schema, tool, version, pid, startedAt, socket, wifi: { n, at, code } }.
 * The process never exits by itself (a stopped service off the head unit's list restarts the head unit).
 * Node 8.16.2: core modules only, ES2017.
 */
const fs = require('fs');
const net = require('net');
const path = require('path');
const zlib = require('zlib');

const ID = 'cat-clusters-mirror';
const VERSION = '0.5.0';
const RUN = process.env.MIRROR_RUN || '/run/' + ID;
const VAR = process.env.MIRROR_VAR || '/var/opt/' + ID;
const UPLINK = process.env.MIRROR_UPLINK || '/run/mgu-uplink/ctl.sock';
const UPTIME = process.env.MIRROR_UPTIME || '/proc/uptime';
const GROUPS = process.env.MIRROR_GROUPS || '/etc/group';
const num = (v, d) => (v !== undefined && isFinite(+v) ? +v : d);
const SETTLE_MS = num(process.env.MIRROR_SETTLE_MS, 150000);
const GAP_MS = num(process.env.MIRROR_GAP_MS, 8000);
const HOUR_MAX = num(process.env.MIRROR_HOUR_MAX, 120);
const ANSWER_MS = num(process.env.MIRROR_ANSWER_MS, 6000);
const WOC = process.env.MIRROR_WOC || '/var/opt/waze-on-cluster';
const OAP = process.env.MIRROR_OAP || '/var/opt/public/oap';
const APP = 'cat_clusters';
const REGISTRY = 'oap_12201/data/apps/' + APP + '.json';     // the app manager's entry of the app, under OAP
const MAP_GAP_MS = num(process.env.MIRROR_MAP_GAP_MS, 30000);
const MAP_KEEP_MS = num(process.env.MIRROR_MAP_KEEP_MS, 600000);
const MAP_TEXT_MAX = 1572864;       // what one part holds at most, the newest (gzipped well under the receiver's 1 MiB)
const LINE_CUT = 2000;
const KEPT_RE = /^journal-\d{8}T\d{6}Z-[a-z0-9-]{1,32}\.log$/;
const WATCH_MS = num(process.env.MIRROR_WATCH_MS, 15000);
const LIFE_MS = num(process.env.MIRROR_LIFE_MS, 20000);     // a connection at most, whatever it sends
const SLEPT_MS = 3000;
const STATUS = path.join(RUN, 'status.json');
const CTL = path.join(RUN, 'ctl.sock');
// what the probe builds (0.1.0 - 0.3.0) wrote: the last results, the grabber's scratch folder
const OLD_FILES = [path.join(VAR, 'probe-last.json'), path.join(VAR, 'bt-last.json'), STATUS + '.tmp'];
const OLD_SCRATCH = path.join(RUN, 'scratch');
const MAPS = path.join(RUN, 'maps.log.gz');
const MAP_STATE = path.join(VAR, 'maplog.json');

const mono = () => { const t = process.hrtime(); return t[0] * 1000 + t[1] / 1e6; };
const log = (m) => { try { process.stdout.write(new Date().toISOString() + ' ' + m + '\n'); } catch (e) { /* no stdout */ } };
const S = { schema: 3, tool: ID, version: VERSION, pid: process.pid, startedAt: Date.now(), socket: null, wifi: { n: 0, at: null, code: null } };

/** One entry removed, never through a symlink (unlink removes the link itself); true when it was there. */
function drop(f) {
    try { fs.unlinkSync(f); return true; } catch (e) { return false; }
}
/** The earlier builds' files: the results, the scratch folder's entries and the folder itself. */
function tidy() {
    let n = 0;
    OLD_FILES.forEach((f) => { if (drop(f)) n++; });
    let st = null;
    try { st = fs.lstatSync(OLD_SCRATCH); } catch (e) { st = null; }
    if (st && st.isDirectory()) {
        let names = [];
        try { names = fs.readdirSync(OLD_SCRATCH); } catch (e) { names = []; }
        names.forEach((x) => { if (drop(path.join(OLD_SCRATCH, x))) n++; });
        try { fs.rmdirSync(OLD_SCRATCH); n++; } catch (e) { /* not empty (a folder inside): left for the next boot's empty /run */ }
    } else if (st && drop(OLD_SCRATCH)) n++;
    return n;
}
function writeStatus() {
    try {
        fs.writeFileSync(STATUS + '.tmp', JSON.stringify(S), { mode: 0o644 });
        fs.renameSync(STATUS + '.tmp', STATUS);
    } catch (e) { log('status write: ' + e.message); }
}

/* ---------------- start and wake ---------------- */

let wokeAt = mono();        // the service's start counts too: what was before it is not known
let drift = null;           // uptime - mono: grows by the time slept
function readUptime() {
    try { const s = parseFloat(fs.readFileSync(UPTIME, 'utf8').slice(0, 64)); return isFinite(s) ? s * 1000 : null; } catch (e) { return null; }
}
function watchSleep() {
    const u = readUptime();
    if (u === null) return;
    const d = u - mono();
    if (drift !== null && d - drift > SLEPT_MS) wokeAt = mono();
    drift = d;
}

/* ---------------- the one request to the uplink ---------------- */

let busy = false, lastAt = -Infinity;
let hour = [];
/** The uplink's refusal as a code. */
function codeOf(text) {
    const t = String(text || '');
    if (/Wi-Fi is off/.test(t)) return 'off';
    if (/start/.test(t)) return 'starting';
    if (/^unknown op|uplink = auto/.test(t)) return 'nouplink';
    return 'refused';
}
function scan(done) {
    const t = mono();
    watchSleep();
    if (busy) return done('busy');
    if (t - wokeAt < SETTLE_MS) return done('starting');
    hour = hour.filter((x) => t - x < 3600000);
    if (t - lastAt < GAP_MS || hour.length >= HOUR_MAX) return done('soon');
    busy = true;
    lastAt = t;
    hour.push(t);
    let over = false, buf = '', sock = null, timer = null;
    const end = (code) => {
        if (over) return;
        over = true;
        busy = false;
        clearTimeout(timer);
        try { if (sock) sock.destroy(); } catch (e) { /* gone */ }
        if (code !== S.wifi.code) log('wifi scan: ' + code);
        S.wifi = { n: S.wifi.n + 1, at: Date.now(), code };
        writeStatus();
        done(code);
    };
    timer = setTimeout(() => end('noanswer'), ANSWER_MS);
    try {
        sock = net.connect(UPLINK);
        sock.setEncoding('utf8');
        sock.on('error', () => end('nouplink'));
        sock.on('close', () => end('noanswer'));
        sock.on('connect', () => { try { sock.write('{"op":"wifi-scan"}\n'); } catch (e) { end('nouplink'); } });
        sock.on('data', (d) => {
            buf += d;
            const i = buf.indexOf('\n');
            if (i < 0) { if (buf.length > 4096) end('noanswer'); return; }
            let r = null;
            try { r = JSON.parse(buf.slice(0, i)); } catch (e) { r = null; }
            end(r && r.ok === true ? 'ok' : r ? codeOf(r.error) : 'noanswer');
        });
    } catch (e) { end('nouplink'); }
    return undefined;
}

/* ---------------- Maps on cluster's log ---------------- */

/** A line without what must not leave the car: names, addresses, positions, keys, links. */
function scrub(line) {
    // (a very long line would make the patterns slow; no such line says anything)
    return (line.length > LINE_CUT ? line.slice(0, LINE_CUT) + ' (cut)' : line)
        .replace(/\bhttps?:\/\/\S+/gi, '<url>')
        .replace(/\beyJ[\w-]+\.[\w-]+(?:\.[\w-]*)?/g, '<token>')
        .replace(/\b(authorization|bearer)\b(\s*[=:]?\s*)(?:(?:bearer|basic)\s+)?[^\s,;"']+/gi, '$1$2<cut>')
        .replace(/[^\s"'<>=:]+@[^\s"'<>@]+\.[a-z]{2,}/gi, '<mail>')
        .replace(/"(ssid|bssid|name|phone|device|title|artist|album|street|road|destination|dest|address|city|next|text|label|host|token|psk|password|passphrase|secret|key|\w*name)"\s*:\s*"(?:[^"\\]|\\.)*(?:"|$)/gi, '"$1":"<cut>"')
        .replace(/\b(b?ssid|e?ssid|psk|passw\w*|passphrase|token|secret|destination|street|road|city|artist|title|album)\b(?!")(\s*[=:]?\s*)("(?:[^"\\]|\\.)*(?:"|$)|'[^']*(?:'|$)|[^\s,;"']+)/gi, '$1$2<cut>')
        .replace(/\b(network|hotspot|phone|device|iphone|ipad)\b(\s*[=:]\s*|\s+)("(?:[^"\\]|\\.)*(?:"|$)|'[^']*(?:'|$))/gi, '$1$2<cut>')
        .replace(/[^\s"']+['\u2019]s\s+(iphone|ipad)\b/gi, '<phone>')
        .replace(/\b(iphone|ipad)\s+(?:von|de|di|of|van|\u2014|-)\s+[^\s,;"']+/gi, '<phone>')
        .replace(/\b(iphone|ipad)\s*\([^)]*\)/gi, '<phone>')
        .replace(/\b[0-9a-f]{2}(?:[:-][0-9a-f]{2}){5}\b/gi, '<mac>')
        .replace(/\b(?:[0-9a-f]{1,4}:){3,}[0-9a-f:]*[0-9a-f]\b/gi, '<ip6>')
        .replace(/\b[0-9a-f]{0,4}(?:::[0-9a-f]{1,4}(?::[0-9a-f]{1,4})*)\b/gi, '<ip6>')
        .replace(/\b\d{1,3}(?:\.\d{1,3}){3}\b/g, '<ip>')
        .replace(/(^|[^A-Za-z0-9])[A-HJ-NPR-Z0-9]{17}(?![A-Za-z0-9])/g, '$1<vin>')
        .replace(/\b[0-9a-f]{16,}\b/gi, '<hex>')
        .replace(/\+\d[\d ()-]{7,}\d/g, '<tel>')
        .replace(/\b(lat|lon|lng|latitude|longitude|altitude|heading)\b("?\s*[=:]?\s*)-?\d+(?:\.\d+)?/gi, '$1$2<num>')
        .replace(/-?\b\d{1,3}\.\d{4,}\b/g, '<num>');
}
/**
 * A kept journal's line that may go at all, by who wrote it: Maps on cluster's own units and cluster-render's; the
 * kernel's only about memory, the graphics or a crash (its Wi-Fi and Bluetooth lines name networks and phones); any other
 * unit's (CarPlay's, Android Auto's) only when systemd or Maps on cluster's patch says it.
 */
function goes(line) {
    const m = /^\S+ ([\w.@-]+)(?: ([\w.@-]+))?(?:\[\d+\])?:? ?(.*)$/.exec(line);
    if (!m) return false;
    if (/^(waze-on-cluster|cluster-render|journal-keep)/.test(m[1])) return true;
    if (m[1] === 'kernel') return /\b(oom|out of memory|drm|gpu|galcore|segfault|killed|hdmi|edid)\b/i.test(line);
    return m[2] === 'systemd' || m[2] === 'wocpatch' || /^wocpatch:/.test(m[3]);
}
/**
 * A file of another user, read as root: never through a symlink, never blocking on a FIFO; from byte `from`, its newest
 * max bytes from a line's start. fromOf(st, head): that byte; head: the file's first 64 bytes, its lines begin with the
 * time, so a new file on an old one's inode is told apart. { ino, size, head, text } or null.
 */
function readFrom(f, fromOf, max) {
    let fd = null;
    try {
        fd = fs.openSync(f, fs.constants.O_RDONLY | (fs.constants.O_NOFOLLOW || 0) | (fs.constants.O_NONBLOCK || 0));
        const st = fs.fstatSync(fd);
        if (!st.isFile()) return null;
        const h = Buffer.alloc(Math.min(64, st.size));
        const head = h.slice(0, h.length ? fs.readSync(fd, h, 0, h.length, 0) : 0).toString('base64');
        const from = fromOf(st, head);
        const at = Math.max(from, st.size - max);
        const b = Buffer.alloc(Math.max(0, st.size - at));
        const n = b.length ? fs.readSync(fd, b, 0, b.length, at) : 0;
        let text = b.slice(0, n).toString('utf8');
        if (at > from) text = text.slice(text.indexOf('\n') + 1);
        return { ino: st.ino, size: at + n, head, from, text };
    } catch (e) { return null; } finally { if (fd !== null) try { fs.closeSync(fd); } catch (e) { /* closed */ } }
}
/** How far the server has it: { ino, size, head } of the render's log, the kept journal files' names. */
function mapState() {
    try {
        const s = JSON.parse(fs.readFileSync(MAP_STATE, 'utf8').slice(0, 65536));
        return { ino: num(s.ino, 0), size: num(s.size, 0), head: typeof s.head === 'string' ? s.head : '', kept: Array.isArray(s.kept) ? s.kept.filter((x) => KEPT_RE.test(x)) : [] };
    } catch (e) { return { ino: 0, size: 0, head: '', kept: [] }; }
}
/** { text, state } of what is new, or null. */
function mapNews() {
    const had = mapState();
    const parts = [];
    let left = MAP_TEXT_MAX;
    const f = path.join(WOC, 'log', 'waze-on-cluster.log');
    // the log goes on where it was; after a rotation (or the first time) the old one's rest too, then the new one
    const same = (st, head) => had.size > 0 && st.ino === had.ino && st.size >= had.size && (had.size >= 64 ? head === had.head : had.head !== '' && Buffer.from(head, 'base64').slice(0, had.size).toString('base64') === had.head);
    let on = false;
    const cur = readFrom(f, (st, head) => { on = same(st, head); return on ? had.size : 0; }, left);
    const rot = on ? null : readFrom(f + '.1', (st, head) => (same(st, head) ? had.size : 0), left);
    if (rot && rot.text) parts.push(['waze-on-cluster.log.1', rot.text]);
    if (cur && cur.text) parts.push(['waze-on-cluster.log', cur.text]);
    let names = [];
    try { names = fs.readdirSync(path.join(WOC, 'journal')).filter((n) => KEPT_RE.test(n)).sort(); } catch (e) { names = []; }
    names.filter((n) => had.kept.indexOf(n) < 0).forEach((n) => {
        const r = readFrom(path.join(WOC, 'journal', n), () => 0, 524288);
        if (r && r.text) parts.push([n, r.text]);
    });
    if (!parts.length) return null;
    // the newest kept journals first in line for the room, then the log
    const out = [];
    for (let i = parts.length - 1; i >= 0 && left > 0; i--) {
        let t = parts[i][1];
        if (t.length > left) t = '(cut)\n' + t.slice(t.length - left);
        left -= t.length;
        out.unshift('=== ' + parts[i][0] + '\n' + (KEPT_RE.test(parts[i][0]) ? t.split('\n').filter(goes) : t.split('\n')).map(scrub).join('\n'));
    }
    return { text: out.join('\n') + '\n', state: { ino: cur ? cur.ino : had.ino, size: cur ? cur.size : had.size, head: cur ? cur.head : had.head, kept: names } };
}
/**
 * The app's user: the owner of a file the app wrote itself (its folder oap_<uid> is the one whose source/package.json
 * names it), or null (none yet, or two that say so). An app installed again under a new user leaves its old folder
 * behind: the folder of the user in the app manager's own entry counts, when it is there.
 */
function appUid() {
    let names = [];
    try { names = fs.readdirSync(OAP); } catch (e) { return null; }
    try {
        const at = 'oap_' + JSON.parse(readFrom(path.join(OAP, REGISTRY), () => 0, 65536).text).userId;
        if (names.indexOf(at) >= 0) names = [at];
    } catch (e) { /* no entry: by the folders */ }
    let uid = null;
    for (let i = 0; i < names.length; i++) {
        if (!/^oap_\d+$/.test(names[i])) continue;
        const dir = path.join(OAP, names[i]);
        const r = readFrom(path.join(dir, 'source', 'package.json'), () => 0, 65536);
        try {
            if (!r || JSON.parse(r.text).name !== APP) continue;
            const u = [['rec', 'server.json'], ['settings.json'], ['cat_clusters.log']].map((x) => path.join.apply(path, ['data'].concat(x))).map((f) => { try { return fs.lstatSync(path.join(dir, f)).uid; } catch (e) { return 0; } }).find((x) => x > 0);
            if (!u) continue;
            if (uid !== null && uid !== u) return null;
            uid = u;
        } catch (e) { /* not ours */ }
    }
    return uid;
}
let mapAt = -Infinity, mapPart = null, mapTimer = null, mapN = 0;
function dropMaps() {
    if (mapTimer !== null) { clearTimeout(mapTimer); mapTimer = null; }
    mapPart = null;
    drop(MAPS);
}
function mapLog(done) {
    const t = mono();
    if (t - mapAt < MAP_GAP_MS) return done('soon');
    mapAt = t;
    let n = null;
    try { n = mapNews(); } catch (e) { log('map log: ' + (e.code || e.name)); return done('failed'); }
    if (!n) return done('none');
    const uid = appUid();
    if (uid === null) { log('map log: the app\'s user not found'); return done('noapp'); }
    zlib.gzip(Buffer.from(n.text, 'utf8'), (err, gz) => {
        try {
            if (err) throw err;
            dropMaps();
            const tmp = MAPS + '.tmp';
            drop(tmp);
            // made root's alone, then given to the app's user, then put in place
            fs.writeFileSync(tmp, gz, { mode: 0o400, flag: 'wx' });
            if (process.getuid && process.getuid() === 0) fs.chownSync(tmp, uid, 0);
            fs.renameSync(tmp, MAPS);
            mapPart = { id: Date.now().toString(36) + 'x' + (++mapN), state: n.state };
            // the file goes, the mark stays: the app has read it, and may only send it later
            mapTimer = setTimeout(() => { mapTimer = null; drop(MAPS); }, MAP_KEEP_MS);
            done('ok', mapPart.id);
        } catch (e) { log('map log: ' + (e.code || e.name)); done('failed'); }
    });
    return undefined;
}
function mapDone(id) {
    if (!mapPart || id !== mapPart.id) return false;
    const s = mapPart.state;
    dropMaps();
    try {
        const tmp = MAP_STATE + '.tmp';
        fs.writeFileSync(tmp, JSON.stringify(s), { mode: 0o600 });
        fs.renameSync(tmp, MAP_STATE);
        return true;
    } catch (e) { log('map log state: ' + (e.code || e.name)); return false; }
}

/* ---------------- the app's requests ---------------- */

/** The group every Store app has, or null. */
function appsGid() {
    try {
        const m = /^tm_oap_app:[^:]*:(\d+):/m.exec(fs.readFileSync(GROUPS, 'utf8').slice(0, 65536));
        return m ? +m[1] : null;
    } catch (e) { return null; }
}
function answer(q, reply) {
    if (!q || typeof q !== 'object' || typeof q.op !== 'string') return reply({ type: 'error', error: 'bad request' });
    if (q.op === 'status') return reply({ type: 'ok', op: 'status', version: VERSION });
    if (q.op === 'wifi') return scan((code) => reply({ type: code === 'ok' ? 'ok' : 'error', op: 'wifi', code }));
    if (q.op === 'maplog') return mapLog((code, id) => reply({ type: code === 'ok' || code === 'none' ? 'ok' : 'error', op: 'maplog', code, id }));
    if (q.op === 'maplog-done') return reply({ type: mapDone(q.id) ? 'ok' : 'error', op: 'maplog-done' });
    return reply({ type: 'error', error: 'unknown op' });
}
let server = null;
let owned;                  // the user the socket is given to (null: every Store app's group, till the app's is known)
/**
 * The socket is Cat Clusters' alone (its user, 0600): no other app may have the uplink scan or move the log's mark. The
 * Store installs this before the app, and the app's user is known once it wrote a file, so it is looked up again every
 * WATCH_MS; until then the Store apps' group may connect.
 */
function own() {
    const u = appUid();
    if (u === owned || (u === null && owned)) return;
    const root = !!process.getuid && process.getuid() === 0, g = u === null ? appsGid() : null;
    try {
        if (root) fs.chownSync(CTL, u === null ? 0 : u, g === null ? 0 : g);
        fs.chmodSync(CTL, g !== null ? 0o660 : 0o600);
        owned = u;
        S.socket = u !== null ? 'app' : g !== null ? 'tm_oap_app' : 'root only';
        writeStatus();
    } catch (e) { log('ctl socket mode: ' + (e.code || e.message)); }
}
function listen() {
    drop(CTL);
    server = net.createServer((sock) => {
        let buf = '', asked = false;
        sock.setEncoding('utf8');
        const over = setTimeout(() => sock.destroy(), LIFE_MS);
        sock.on('close', () => clearTimeout(over));
        sock.on('error', () => {});
        sock.on('data', (d) => {
            if (asked) return;
            buf += d;
            const i = buf.indexOf('\n');
            if (i < 0) { if (buf.length > 1024) sock.destroy(); return; }
            asked = true;
            let q = null;
            try { q = JSON.parse(buf.slice(0, i)); } catch (e) { q = null; }
            answer(q, (o) => { try { sock.end(JSON.stringify(o) + '\n'); } catch (e) { /* the app left */ } });
        });
    });
    server.maxConnections = 8;
    server.on('error', (e) => { log('ctl socket: ' + (e.code || e.message)); setTimeout(listen, 30000); });
    // root's alone until its group is set
    const mask = process.umask(0o177);
    server.listen(CTL, () => {
        owned = undefined;
        own();
    });
    process.umask(mask);
}

/* ---------------- start, stop ---------------- */

function main() {
    try { fs.mkdirSync(RUN, 0o755); } catch (e) { /* systemd made it */ }
    try { fs.mkdirSync(VAR, 0o755); } catch (e) { /* there */ }
    const n = tidy();
    dropMaps();
    watchSleep();
    writeStatus();
    listen();
    setInterval(() => { watchSleep(); own(); }, WATCH_MS);
    log(ID + ' ' + VERSION + ' started' + (n ? '; removed ' + n + ' file(s) of the earlier builds' : ''));
}

let stopping = false;
function stop() {
    if (stopping) return;
    stopping = true;
    try { if (server) server.close(); } catch (e) { /* closed */ }
    drop(CTL);
    dropMaps();
    setTimeout(() => process.exit(0), 50);
}
process.on('SIGTERM', stop);
process.on('SIGINT', stop);
process.on('uncaughtException', (e) => log('uncaught: ' + ((e && e.stack) || e)));

main();
