#!/usr/bin/env node
'use strict';
/**
 * rec_ledger_check.js - nothing of a trip is lost in silence (shared/rec_store.js, rec_keep.js, recorder.js; 0.46.0): random lives of the real recorder and its real store
 * on a made-up car's flash, with a ledger of its own, kept outside of them: every row ever written, every piece that reached the server, every file that left the flash.
 *
 *   node tools/rec_ledger_check.js [--lives=400] [--seed=1] [--one=SEED -v]        ROOT=<tree>: the store of another tree
 *   LEDGER_DIR=<an empty folder on a small file system, a real one> node tools/rec_ledger_check.js --lives=60      the same on that one, filled for real
 *
 * In a life, at random: drives, deaths of the app at any file operation (/dev/shm stays), losses of power between any two (what was not synced is torn or gone, the names since the last
 * sync of their folder are as they were or not, in order, /dev/shm is empty), ordinary ends; the flash filled by another program to the last block, emptied again; writes that fail
 * though there is room (the pieces', the index', one of the ledger's two files, bad/); /dev/shm full; index.json or one ledger file torn; a server that takes, refuses or is away.
 * Since round 6.1 also: a second death, or a loss of power, at any file operation of a start, while what the life before left is taken up; in one life of ten 9 to 13 short trips one
 * after the other on a full flash, so that each piece that waits in memory is a trip of its own; in one of ten the app's own room (capBytes) small enough to end.
 * Since round 6.2, in one life of ten: one of the count's two files refuses its writes while pieces are lost, works again, and some seconds later the other one is torn.
 * At the end: room, one more start, and then, for every piece ever made, one of: on the server, in the queue (or refused and kept), or counted with its true reason:
 *   room    its file left the flash without a 2xx, and only after a write had failed for room, or with the app's own room used up     full, write    it never came to lie there, for that reason
 *   end     its trip was cut off by a death or a loss of power and the end is missing             gap    the same with at most 10 s missing
 * and the count says no more than that. Besides: after a death with /dev/shm awake at most 10 s are missing; no piece twice, no torn piece; what is in /dev/shm is 0600 in 0700.
 * Node 20 and Node 8.16.2.
 */
const fs = require('fs');
const os = require('os');
const path = require('path');
const zlib = require('zlib');
const Module = require('module');
const ROOT = process.env.ROOT || path.join(__dirname, '..'), SHARED = path.join(ROOT, 'shared'), KIT = path.join(ROOT, 'kit', 'runtime');
const resolve = Module._resolveFilename;
Module._resolveFilename = function (r, parent, a, b) { const m = /^\.\/kit\/(.+)$/.exec(r); return resolve.call(this, m && parent && parent.filename && parent.filename.indexOf(SHARED) === 0 ? path.join(KIT, m[1]) : r, parent, a, b); };
const Recorder = require(path.join(SHARED, 'recorder.js')), F = require(path.join(SHARED, 'rec_format.js')), Box = require(path.join(SHARED, 'shm_box.js'));
const arg = (k, d) => { const a = process.argv.find((x) => x.indexOf('--' + k + '=') === 0); return a ? a.slice(k.length + 3) : d; };
const VERBOSE = process.argv.indexOf('-v') >= 0;
const rng = (seed) => { let a = seed >>> 0; return () => { a = (a + 0x6D2B79F5) >>> 0; let t = a; t = Math.imul(t ^ (t >>> 15), t | 1); t ^= t + Math.imul(t ^ (t >>> 7), t | 61); return ((t ^ (t >>> 14)) >>> 0) / 4294967296; }; };
const err = (code) => Object.assign(new Error(code), { code });
const BLOCK = 4096, blocks = (n) => Math.ceil(n / BLOCK);

/* ---------------- a made-up disk: what is there now, and what a loss of power leaves ---------------- */
class Disk {
    /** size in blocks (Infinity: no end); other: blocks of another program. */
    constructor(size) { this.size = size; this.other = 0; this.names = new Map(); this.log = []; this.fds = new Map(); this.next = 10; this.dir('/'); }
    dir(p) { this.names.set(p, { dir: true, mode: 0o700, ino: this.next++ }); }
    used() { const seen = new Set(); let n = this.other; this.names.forEach((f) => { if (!f.dir && !seen.has(f)) { seen.add(f); n += blocks(f.data.length); } }); this.fds.forEach((h) => { if (!h.f.dir && !seen.has(h.f)) { seen.add(h.f); n += blocks(h.f.data.length); } }); return n; }
    get(p) { const f = this.names.get(p); if (!f) throw err('ENOENT'); return f; }
    change(op) { op.now(); this.log.push(op); }
    sets(p, f) { const was = this.names.get(p); return { at: path.dirname(p), now: () => this.names.set(p, f), undo: () => { if (was) this.names.set(p, was); else this.names.delete(p); } }; }
    gone(p) { const was = this.names.get(p); return { at: path.dirname(p), now: () => this.names.delete(p), undo: () => { if (was) this.names.set(p, was); } }; }
    /** The power goes: the names since the last sync hold up to a point in their order; bytes that were not synced are there, in part, or not. */
    cut(R) {
        const keep = Math.floor(R() * (this.log.length + 1));
        for (let i = this.log.length - 1; i >= keep; i--) this.log[i].undo();
        this.log = []; this.fds.clear();
        this.names.forEach((f) => {
            if (f.dir || f.data === f.safe) return;
            const k = Math.floor(R() * (Math.max(f.data.length, f.safe.length) + 1));
            // (in place: new bytes up to k, the old ones behind; a new file: as much as had gone out)
            f.data = Buffer.concat([f.data.slice(0, k), f.safe.slice(Math.min(k, f.safe.length))]);
            f.safe = f.data;
        });
    }
    op(k, a) {
        const p = a[0];
        switch (k) {
            case 'open': {
                const flags = String(a[1]);
                if (this.names.has(p) && this.names.get(p).dir) { const fd = this.next++; this.fds.set(fd, { f: this.names.get(p), p }); return fd; }
                if (flags[0] === 'r') { const fd = this.next++; this.fds.set(fd, { f: this.get(p), p, pos: 0 }); return fd; }
                if (this.names.has(p) && /x/.test(flags)) throw err('EEXIST');
                this.get(path.dirname(p));
                const f = { data: Buffer.alloc(0), safe: Buffer.alloc(0), mode: a[2] === undefined ? 0o644 : a[2], ino: this.next++ }, fd = this.next++;
                this.change(this.sets(p, f)); this.fds.set(fd, { f, p, pos: 0 });
                return fd;
            }
            case 'write': {
                const h = this.fds.get(a[0]); if (!h) throw err('EBADF');
                const b = Buffer.isBuffer(a[1]) ? a[1].slice(a[2] || 0, (a[2] || 0) + (a[3] === undefined ? a[1].length : a[3])) : Buffer.from(String(a[1])), at = typeof a[4] === 'number' ? a[4] : h.pos;
                const end = Math.max(h.f.data.length, at + b.length);
                const more = blocks(end) - blocks(h.f.data.length); if (more > 0 && more > this.size - this.used()) throw err('ENOSPC');
                const d = Buffer.alloc(end); h.f.data.copy(d); b.copy(d, at); h.f.data = d;
                if (typeof a[4] !== 'number') h.pos = at + b.length;
                return b.length;
            }
            case 'fsync': { const h = this.fds.get(a[0]); if (!h) throw err('EBADF'); if (h.f.dir) this.log = this.log.filter((x) => x.at !== h.p && x.from !== h.p); else h.f.safe = h.f.data; return undefined; }
            case 'ftruncate': { const h = this.fds.get(a[0]); h.f.data = h.f.data.slice(0, a[1]); return undefined; }
            case 'close': this.fds.delete(a[0]); return undefined;
            case 'rename': { const f = this.get(p); const to = this.sets(a[1], f), from = this.gone(p); this.change({ at: path.dirname(a[1]), from: path.dirname(p), now: () => { from.now(); to.now(); }, undo: () => { to.undo(); from.undo(); } }); return undefined; }
            case 'unlink': this.get(p); this.change(this.gone(p)); return undefined;
            case 'mkdir': if (this.names.has(p)) throw err('EEXIST'); this.get(path.dirname(p)); this.change(this.sets(p, { dir: true, mode: a[1] || 0o755, ino: this.next++ })); return undefined;
            case 'chmod': this.get(p).mode = a[1]; return undefined;
            case 'readdir': { this.get(p); const out = []; this.names.forEach((f, n) => { if (n !== p && path.dirname(n) === p) out.push(path.basename(n)); }); return out; }
            case 'stat': case 'lstat': { const f = this.get(p); return { size: f.dir ? 0 : f.data.length, mode: f.mode, uid: process.getuid ? process.getuid() : 0, ino: f.ino, mtimeMs: 0, ctimeMs: 0, isFile: () => !f.dir, isDirectory: () => !!f.dir }; }
            case 'readFile': { const f = this.get(p); if (f.dir) throw err('EISDIR'); return a[1] ? f.data.toString('utf8') : Buffer.from(f.data); }
            case 'writeFile': { const fd = this.op('open', [p, 'w', 0o644]); this.op('write', [fd, Buffer.from(String(a[1]))]); this.op('close', [fd]); return undefined; }
            default: throw err('ENOSYS');
        }
    }
}
/** A real folder on a real small file system: another program's file fills it; a cut is a death that empties the other folder. */
class Real {
    constructor(dir) { this.top = dir; fs.mkdirSync(dir); this.fill = path.join(dir, 'other-program'); this.other = 0; }
    real(p) { return typeof p === 'string' ? path.join(this.top, p) : p; }
    op(k, a) { const b = a.slice(); if (typeof b[0] === 'string') b[0] = this.real(b[0]); if (k === 'rename') b[1] = this.real(b[1]); return fs[k + 'Sync'].apply(fs, b); }
    full() { let fd = fs.openSync(this.fill, 'a'), n = BLOCK; for (let i = 0; i < 1e6; i++) { try { fs.writeSync(fd, Buffer.alloc(n, 1)); } catch (e) { if (n === 1) break; n = n >> 1 || 1; } } fs.closeSync(fd); fd = null; }
    /** So many blocks are free again. */
    free(n) { try { const s = fs.statSync(this.fill).size; fs.truncateSync(this.fill, Math.max(0, s - n * BLOCK)); } catch (e) { /* none */ } }
    cut() { /* what is there stays */ }
    get names() { const m = new Map(), walk = (d, r) => fs.readdirSync(d).forEach((n) => { const p = path.join(d, n), st = fs.statSync(p), q = path.posix.join(r, n); if (p === this.fill) return; if (st.isDirectory()) { m.set(q, { dir: true, mode: st.mode & 0o777 }); walk(p, q); } else m.set(q, { mode: st.mode & 0o777, get data() { return fs.readFileSync(p); } }); }); walk(this.top, '/'); return m; }
}

/* ---------------- one life ---------------- */
const REC = '/data/rec', SHM = '/shm/cat-clusters-open';
async function life(seed, verbose) {
    const R = rng(seed * 2654435761), pick = (a) => a[Math.floor(R() * a.length)], real = process.env.LEDGER_DIR;
    const flash = real ? new Real(path.join(real, 'f' + seed)) : new Disk(1200 + Math.floor(R() * 400)), shmAt = real ? fs.mkdtempSync(path.join(os.tmpdir(), 'ledger-')) : null;
    let shm = real ? new Real(path.join(shmAt, 's0')) : new Disk(Infinity), boots = 1, shmFull = false;
    flash.op('mkdir', ['/data', 0o700]); shm.op('mkdir', ['/shm', 0o755]);
    const made = new Map(), server = new Map(), left = new Map(), unheard = new Set(), whole = new Set(), trail = [], bad = [], n = { trips: 0, pieces: 0, kills: 0, cuts: 0, ends: 0, sent: 0, refused: 0, erased: 0, full: 0, torn: 0, again: 0, short: 0, capped: 0, counted: 0, missing: 0 };
    const many = seed % 10 === 3, sick = seed % 10 === 5, cap = seed % 10 === 7 ? (8 + Math.floor(R() * 30)) * BLOCK : Infinity;
    let biggest = 2 * BLOCK;     // (a piece takes one block or two; the one that room was made for may never have got to the flash: the app died)
    /** What the app keeps for the server, in whole blocks; of that: refused. */
    const held = (only) => { let b = 0; flash.names.forEach((f, p) => { if (!f.dir && (only || /^\/data\/rec\/(q|bad)\/.*gz$/).test(p)) { const k = blocks(f.data.length) * BLOCK; b += k; biggest = Math.max(biggest, k); } }); return b; };
    let t = 1e6, wall = Date.UTC(2027, 1, 10), A = null, fails = [], noroom = 0, kills = [], worst = 0, drive = false, net = true, refuse = false, beat = 0;
    const say = (x) => { trail.push(((t - 1e6) / 1000).toFixed(1) + ' ' + x); if (verbose) console.log(trail[trail.length - 1]); };
    /** The disks as the app sees them: what fails, when it dies. */
    const view = (a) => {
        const on = (p) => (typeof p === 'string' && p.indexOf('/shm') === 0 ? shm : flash), fdOf = new Map();
        const run = (k, args) => {
            if (a.dead) throw err('DEAD');
            if (a.left > 0 && --a.left === 0) { a.dead = true; throw err('DEAD'); }
            const h = typeof args[0] === 'number' ? fdOf.get(args[0]) : null, d = h ? h.d : on(args[0]), name = h ? h.p : k === 'rename' ? args[1] : args[0];
            if (k === 'write' || k === 'rename' || k === 'mkdir' || (k === 'open' && !/^r$/.test(String(args[1])))) {
                const f = fails.find((x) => x.re.test(name) && (x.op || 'write') === k);
                if (f) throw err(f.code);
                if (k === 'write' && d === shm && shmFull) throw err('ENOSPC');
            }
            const call = h && real ? args : h ? [h.fd].concat(args.slice(1)) : args;
            let r, rows = null, was = 0;
            if (k === 'unlink' && /\/q\/.*gz$/.test(args[0]) && cap < Infinity) was = held();
            if (k === 'unlink' && /\/q\/.*gz$/.test(args[0])) { try { rows = zlib.gunzipSync(d.op('readFile', [args[0]])).toString('utf8').trim().split('\n').length - 2; } catch (e) { rows = null; } }
            try { r = d.op(k, call); } catch (e) { if (e.code === 'ENOSPC' && d === flash) noroom++; throw e; }
            if (k === 'unlink' && /\/q\/.*gz$/.test(args[0])) left.set(path.basename(args[0]), { rows, room: noroom, was, times: (left.get(path.basename(args[0])) || { times: 0 }).times + 1 });
            if (k === 'open') { const fd = real ? r : ++a.fd; fdOf.set(fd, { d, p: args[0], fd: r }); return fd; }
            if (k === 'close') fdOf.delete(args[0]);
            return r;
        };
        // (a dead program holds no file: an open one keeps the room of a real file system)
        a.close = () => { if (real) fdOf.forEach((h, fd) => { try { fs.closeSync(fd); } catch (e) { /* so be it */ } }); fdOf.clear(); };
        const o = {};
        ['open', 'write', 'fsync', 'ftruncate', 'close', 'rename', 'unlink', 'mkdir', 'chmod', 'readdir', 'stat', 'lstat', 'readFile'].forEach((k) => {
            o[k + 'Sync'] = (...x) => run(k, x);
            o[k] = (...x) => { const cb = x.pop(); let r, e = null; try { r = run(k, x); } catch (y) { e = y; } setImmediate(() => { if (!a.dead) cb(e, r); }); };
        });
        o.existsSync = (p) => { try { run('stat', [p]); return true; } catch (e) { return false; } };
        return o;
    };
    /** The app starts: the real recorder with its real store; the car's state is ours. */
    const start = async (dies) => {
        const a = { dead: false, left: dies || 0, fd: 1e6 * (boots + n.kills), timers: [], up: true };
        const boot = 'b' + boots, disk = view(a), sf = global.setTimeout;
        a.set = (fn, ms) => { const x = { at: t + ms, fn: () => { if (!a.dead) fn(); }, unref() { return this; } }; a.timers.push(x); return x; };
        const base = Box.base, rb = Box.readBoot; process.env.CAT_LINK_SHM = '/shm';
        a.link = Recorder.uplink({ dataDir: '/data', spec: { id: 'cat_clusters', version: '0.46.0' }, log: verbose ? { info() {}, warn: say, error: say } : null, fs: disk });
        void base; void rb;
        if (cap < Infinity) a.link.store.cap = cap;
        a.link.store.boot = boot; a.link.store.machineIdPaths = [];
        let r = 7 + n.kills * 31 + boots; a.link.store.randomHex = () => '00ab12';
        a.rec = new Recorder({ hub: null, settings: { get: (k) => (k === 'recOn' ? true : undefined), onChange() {} }, log: null, dataDir: '/data', spec: { id: 'cat_clusters', version: '0.46.0' }, store: a.link.store, uplink: { view: () => null }, fs: disk,
            now: () => wall + t, mono: () => t, uptime: () => t / 1000, bootId: () => boot, random: () => { r = (r * 48271) % 2147483647; return ('00000000000' + (r * 16777).toString(16)).slice(-12); }, setTimeout: a.set, clearTimeout: (x) => { const i = a.timers.indexOf(x); if (i >= 0) a.timers.splice(i, 1); } });
        if (a.dead) { A = a; await died('in the first moments of its start'); return; }
        if (a.rec.broken) throw new Error('the recorder did not start');
        a.rec._carOn = () => drive; a.rec._offState = () => false; a.rec._msaHold = () => false;
        const end = a.rec._endTrip; a.rec._endTrip = function (...x) { const id = this.trip && this.trip.id, r2 = end.apply(this, x); if (id && !a.dead) whole.add(id); return r2; };
        const row = a.rec._row;
        a.rec._row = function (m, w) { row.call(this, m, w); if (!this.trip || !this.seg) return; const k = this.trip.id + '_' + this.seg.seq; if (!made.has(k)) { made.set(k, { trip: this.trip.id, seq: this.seg.seq, rows: [] }); n.pieces++; } made.get(k).rows.push(Math.floor(m)); };
        // (the store's own timer runs by the same clock)
        global.setTimeout = a.set;
        a.rec.start();
        global.setTimeout = sf;
        A = a;
        await wait();
        if (a.dead) { n.again++; await died('while it takes up what the life before left'); }
    };
    const idle = () => new Promise((res) => setImmediate(res));
    const wait = async () => { const a = A, sf = global.setTimeout; global.setTimeout = a ? a.set : sf; for (let i = 0; i < 400; i++) { await idle(); if (!a || a.dead) break; const s = a.link.store; if (i > 12 && s._isReady && !s._job && !s._idx.saving && !(s.ledger && s.ledger.busy)) break; } global.setTimeout = sf; };
    const step = async (ms) => {
        const end = t + ms;
        while (t < end) {
            t = Math.min(end, t + 100);
            const a = A;
            if (!a) continue;
            const sf = global.setTimeout; global.setTimeout = a.set;
            a.timers.slice().filter((x) => x.at <= t).sort((x, y) => x.at - y.at).forEach((x) => { const i = a.timers.indexOf(x); if (i >= 0) { a.timers.splice(i, 1); x.fn(); } });
            global.setTimeout = sf;
            if (a.dead) { await died('at a file operation'); continue; }
            if (++beat % 5 === 0) await wait();
            if (a.dead) { await died('at a file operation'); continue; }
        }
        await wait();
        if (A && A.dead) await died('at a file operation');
    };
    const died = async (why) => { if (!A) return; A.dead = true; A.close(); A = null; if (!real) { flash.fds.clear(); shm.fds.clear(); } n.kills++; kills.push(t); say('the app dies ' + why); };
    const cut = async () => { if (A) { A.dead = true; A.close(); A = null; } for (let i = 0; i < 4; i++) await idle(); flash.cut(R); shm = real ? new Real(path.join(shmAt, 's' + boots)) : new Disk(Infinity); shm.op('mkdir', ['/shm', 0o755]); boots++; n.cuts++; t += 20000; say('the power goes'); };
    /** The server's side: what it took is known to us, whatever the app hears of it. */
    const send = async () => {
        if (!A || !net) return;
        const a = A, st = a.link.store;
        // (an answer that a dead app never gets)
        const of = async (p) => { let v, got = false; p.then((q) => { v = q; got = true; }); while (!got && !a.dead) await idle(); return v; };
        for (const e of st.list().slice(0, 3)) {
            const g = await of(st.read(e.name));
            if (a.dead) { await died('at a file operation'); return; }
            if (g.err) return;
            const txt = zlib.gunzipSync(g.buf).toString('utf8'), ps = F.parseSegment(txt), k = e.trip + '_' + e.seq;
            if (!ps.ok) bad.push('a torn piece ' + e.name + ': ' + ps.error);
            if (refuse) { n.refused++; await of(st.markBad(e.name, 'made_up')); if (a.dead) { await died('at a file operation'); return; } await wait(); continue; }
            if (server.has(k) && server.get(k).name !== e.name) bad.push('piece ' + k + ' twice, by two names');
            server.set(k, { name: e.name, rows: txt.trim().split('\n').length - 2 }); n.sent++;
            if (R() < 0.05) { unheard.add(k); await died('before it hears the server'); return; }
            await of(st.markSent(e.name)); await wait();
            if (a.dead) { unheard.add(k); await died('at a file operation'); return; }
        }
    };
    const room = (full) => { if (real) { if (full) flash.full(); else flash.free(1e9); } else flash.other = full ? flash.size - (flash.used() - flash.other) : 0; };
    const tear = (f) => { try { const was = flash.op('readFile', [REC + '/' + f]), fd = flash.op('open', [REC + '/' + f, 'r+']); flash.op('write', [fd, Buffer.alloc(Math.min(was.length, 1 + Math.floor(R() * 3000)), 120), 0, undefined, 0]); flash.op('fsync', [fd]); flash.op('close', [fd]); say(f + ' torn'); n.torn++; } catch (e) { /* none, or no room */ } };
    await start();
    const rounds = 14 + Math.floor(R() * 14);
    for (let i = 0; i < rounds && !bad.length; i++) {
        const x = R();
        // (the life before is taken up by several that die on it, now and then with the power)
        while (!A && R() < 0.35) { say('the app starts'); await start(1 + Math.floor(R() * 110)); if (!A && R() < 0.3) await cut(); }
        if (!A) { await start(); say('the app starts'); }
        if (many && i === 2) {
            net = true; refuse = false; fails = []; for (let j = 0; j < 30 && A && A.link.store.list().length; j++) await send();
            room(true); say('the flash full, and many short trips');
            for (let j = 9 + Math.floor(R() * 5); j > 0 && A; j--) { n.trips++; n.short++; drive = true; await step(3000 + R() * 20000); drive = false; await step(125000); }
            net = false; if (A && R() < 0.5) await died('with all of them in memory'); continue;
        }
        if (x < 0.45) { drive = !drive; if (drive) n.trips++; say(drive ? 'drives' : 'stands'); await step(drive ? 60000 + R() * 200000 : 125000); }
        else if (x < 0.53) { if (A) A.left = 1 + Math.floor(R() * 60); await step(70000 + R() * 60000); }
        else if (x < 0.60) { await step(R() * 50000); if (A) await died('at any moment'); }
        else if (x < 0.66) { if (A) A.left = 1 + Math.floor(R() * 60); await step(R() * 130000); await cut(); drive = R() < 0.5; }
        else if (x < 0.69) { if (A) { say('the app ends'); const a = A; a.rec.stop(0); await wait(); a.dead = true; a.close(); A = null; n.ends++; } }
        else if (x < 0.77) { const on = R() < 0.6; if (on) { n.full++; } room(on); if (on && R() < 0.5) { if (real) flash.free(10 + Math.floor(R() * 30)); else flash.other -= 10 + Math.floor(R() * 30); } say(on ? 'the flash full' : 'room again'); await step(40000 + R() * 90000); }
        else if (x < 0.84) { const f = pick([{ re: /\/tmp\//, code: 'EIO' }, { re: /\/tmp\//, code: 'EIO' }, { re: /index\.json/, code: 'ENOSPC' }, { re: /lost\.a/, code: 'EIO' }, { re: /lost\.b/, code: 'EIO' }, { re: /\/bad\//, code: 'EACCES', op: 'rename' }]); fails = R() < 0.3 ? [] : [f]; say(fails.length ? 'fails: ' + f.re : 'nothing fails'); await step(20000 + R() * 150000); }
        else if (x < 0.87) { shmFull = !shmFull; say('/dev/shm ' + (shmFull ? 'full' : 'has room')); }
        else if (x < 0.90) { if (A) await died('at any moment'); tear(pick(['index.json', 'lost.a', 'lost.b'].filter((q) => !fails.some((y) => /lost/.test(String(y.re)) && q !== 'index.json')))); }
        else if (x < 0.93) { refuse = R() < 0.5; say(refuse ? 'the server refuses' : 'the server takes'); }
        else { net = !net; say(net ? 'internet' : 'no internet'); }
        // (now and then, so that much waits when the room ends)
        if (R() < (cap < Infinity ? 0.08 : 0.3)) await send();
        // the app's own room: never more than that, but for what the server refused and what of it will not fit beside that
        if (cap < Infinity && held() > cap && held(/^\/data\/rec\/bad\/.*gz$/) + biggest <= cap && !fails.length) bad.push('the app holds ' + held() + ' bytes, and its room is ' + cap);
        shm.names.forEach((f, p) => { if (p.indexOf(SHM) === 0 && (f.mode & 0o077)) bad.push('others can read ' + p + ': ' + f.mode.toString(8)); });
    }
    // round 6.2: one of the two files of the count refuses its writes while pieces are lost, works again, and later the other one is torn, now and then in a start that the power cuts
    for (let k = sick ? 1 + Math.floor(R() * 2) : 0; k > 0 && !bad.length; k--) {
        const f = pick(['lost.a', 'lost.b']), other = f === 'lost.a' ? 'lost.b' : 'lost.a';
        fails = [{ re: f === 'lost.a' ? /lost\.a/ : /lost\.b/, code: pick(['EIO', 'EIO', 'EACCES']) }]; say('fails: ' + f);
        if (!A) await start(); shmFull = R() < 0.3; net = false; drive = true; n.trips++; await step(70000 + R() * 60000); room(true); say('the flash full'); await step(70000 + R() * 130000); drive = false; await step(5000 + R() * 125000);
        if (R() < 0.3) { if (A) await died('at any moment'); await start(); }
        fails = []; if (R() < 0.6) room(false); say('nothing fails'); if (!A) { await start(); say('the app starts'); }
        // (it needs one look at the file that works again, 5 s at most: one that died before it has the count in the other alone, and two bad files at once are no case of ours)
        const a = A; await step(6000 + R() * 20000); if (!a || A !== a) continue;
        if (R() < 0.4) { say('the app ends'); a.rec.stop(0); await wait(); a.dead = true; a.close(); A = null; n.ends++; } else if (R() < 0.5) await died('at any moment'); else await cut();
        tear(other); n.sick = (n.sick || 0) + 1; if (R() < 0.3) await cut();
        if (R() < 0.5) { await start(1 + Math.floor(R() * 60)); if (!A || R() < 0.5) await cut(); }
        if (!A) await start(); await step(R() * 60000);
    }
    // the end: room, everything well, the car off, one more start
    fails = []; shmFull = false; room(false); refuse = false; net = false; drive = false;
    if (!A) await start();
    await step(150000); if (!A) await start(); await step(30000);
    if (A) { A.rec.stop(0); A.dead = true; A.close(); A = null; }
    for (let i = 0; i < 6; i++) await idle();
    await start(); await step(20000);
    /* ---------------- the reckoning ---------------- */
    const st = A.link.store, s = st.stats(), here = new Map(), no = { p: 0, t: 0 }, lost = s.lost || { room: { p: s.erasedSegs || s.lostSegs || 0, t: 0 }, full: no, write: no, end: no, gap: no, old: no }, L = st.ledger ? st.ledger.d.n : {}, names = (r) => (L[r] ? Object.keys(L[r].last) : []);
    flash.names.forEach((f, p) => { const m = /\/(q|bad)\/(.+\.gz)$/.exec(p); if (!m) return; const q = F.parseName(m[2]), k = q.trip + '_' + q.seq; let txt = ''; try { txt = zlib.gunzipSync(f.data).toString('utf8'); } catch (e) { bad.push('a torn file ' + p); } if (here.has(k)) bad.push('piece ' + k + ' lies there twice'); here.set(k, { rows: txt.trim().split('\n').length - 2, n: m[2] }); });
    const ended = new Set(names('end')), gapped = new Set(names('gap')), miss = [], erased = new Set(); let twice = 0;
    left.forEach((v, name) => { const q = F.parseName(name), k = q.trip + '_' + q.seq; if (server.has(k)) twice += unheard.has(k) ? 1 : v.times - 1; if (!server.has(k) && !here.has(k)) { erased.add(k); if (v.was + biggest > cap) n.capped++; else if (!v.room) bad.push(k + ' erased though no write had failed for room' + (cap < Infinity ? ', and there was room for more: ' + v.was + ' of ' + cap : '')); } });
    made.forEach((p, k) => {
        const got = here.get(k) || server.get(k);
        if (!got) { miss.push(k); return; }
        const gone = p.rows.length - got.rows;
        if (gone < 0) bad.push(k + ' has more rows than were written'); else if (gone > 0) {
            const ms = p.rows[p.rows.length - 1] - p.rows[got.rows - 1];
            worst = Math.max(worst, ms);
            const by = ['full', 'write'].some((r) => L[r] && L[r].last[p.trip]);          // (counted as one that was not written, and a part of it is here)
            if (!ended.has(p.trip) && !gapped.has(p.trip) && !by) bad.push(k + ' lacks ' + ms + ' ms, and nobody says so');
            if (gapped.has(p.trip) && !ended.has(p.trip) && !by && ms > 10000) bad.push(k + ' lacks ' + ms + ' ms, and it says a few seconds');
        }
    });
    n.missing = miss.length; n.erased = erased.size;
    // what never came to lie there: trip by trip, as the count has it, or the end of a trip that was cut off
    const said = lost.room.p, per = {}, of = (r, t2) => (L[r] && L[r].last[t2]) || 0;
    // (one that was counted at an exit, of which a part came to light later)
    const went = new Map(); left.forEach((v, name) => { const q = F.parseName(name); went.set(q.trip + '_' + q.seq, v); });
    const part = (t2) => Array.from(made.values()).filter((p) => { const g = here.get(p.trip + '_' + p.seq) || server.get(p.trip + '_' + p.seq) || went.get(p.trip + '_' + p.seq); return p.trip === t2 && !!g && g.rows < p.rows.length; }).length;
    miss.filter((k) => !erased.has(k)).forEach((k) => { const p = made.get(k); (per[p.trip] = per[p.trip] || []).push(p); });
    // (the count keeps the names of the last 12 trips of each reason: of those before them only the numbers)
    const dropped = (r, q) => lost[r][q] - (q === 't' ? names(r).length : names(r).reduce((m, t2) => m + of(r, t2), 0));
    let noName = dropped('full', 'p') + dropped('write', 'p'), noEnd = dropped('end', 't') + dropped('gap', 't');
    Object.keys(per).forEach((t2) => {
        const open = per[t2].sort((a, b) => a.seq - b.seq), c = of('full', t2) + of('write', t2), rest = open.slice(c);
        if (!rest.length || ended.has(t2)) return;
        // (the mark of a trip takes a moment to reach the flash: one that was cut off in its first second)
        if (Array.from(made.values()).filter((p) => p.trip === t2).reduce((q, p) => q + p.rows.length, 0) <= 10) return;
        if (gapped.has(t2) && rest.length === 1 && rest[0].rows.length <= 100) return;
        if (rest.length <= noName) { noName -= rest.length; return; }
        if (noEnd > 0) { noEnd--; return; }
        bad.push('never written, of trip ' + t2 + ': ' + open.map((p) => p.seq + ' (' + p.rows.length + ')').join() + ', counted ' + c + (gapped.has(t2) ? ' and a few seconds' : ''));
    });
    ['full', 'write'].forEach((r) => Object.keys(L[r] ? L[r].last : {}).forEach((t2) => { if (of('full', t2) + of('write', t2) > (per[t2] || []).length + part(t2)) bad.push('counted as never written, of trip ' + t2 + ': ' + (of('full', t2) + of('write', t2)) + ', and ' + (per[t2] || []).length + ' are not there'); }));
    n.counted = said + lost.full.p + lost.write.p + lost.end.t + lost.gap.t;
    // (a piece that the server took, and the app died before it heard, or the power went before its name was gone for good: it waits there again, and may be erased: nobody here can know)
    if (said < erased.size || said > erased.size + twice) bad.push('erased for room: ' + erased.size + ', counted ' + said);
    if (lost.old.p) bad.push('counted as from before: ' + lost.old.p);
    // what it calls cut off is: a piece of that trip is not there, or not whole, or the last of it does not say that it was the last
    ended.forEach((t2) => { if (!Array.from(made.values()).some((p) => { const g = here.get(p.trip + '_' + p.seq) || server.get(p.trip + '_' + p.seq); return p.trip === t2 && (!g || g.rows < p.rows.length); }) && whole.has(t2)) bad.push('trip ' + t2 + ' is whole, and it says that its end is missing'); });
    A.dead = true; A.close();
    if (real) { const rm = (p) => { if (fs.statSync(p).isDirectory()) { fs.readdirSync(p).forEach((x) => rm(path.join(p, x))); fs.rmdirSync(p); } else fs.unlinkSync(p); }; rm(flash.top); rm(shmAt); }
    if (verbose) console.log(JSON.stringify({ miss, erased: Array.from(erased), lost, worst, L }));
    return { seed, bad, n, trail, worst };
}

let done = false;
process.on('exit', () => { if (!done) { console.log('FAIL it ended before its end\n1 failed'); process.exitCode = 1; } });
(async () => {
    const one = arg('one', null), count = one ? 1 : Number(arg('lives', 400)), from = one ? Number(one) : Number(arg('seed', 1)), sum = {}, kinds = {}; let failed = 0, worst = 0;
    for (let i = 0; i < count; i++) {
        let r;
        try { r = await life(from + i, VERBOSE); } catch (e) { r = { seed: from + i, bad: ['threw ' + (e && e.stack || e)], n: {}, trail: [], worst: 0 }; }
        Object.keys(r.n).forEach((k) => { sum[k] = (sum[k] || 0) + r.n[k]; });
        worst = Math.max(worst, r.worst);
        if (r.bad.length) { const k = r.bad[0].replace(/[0-9]{8}-[0-9a-f-]+_?\d*|\d+/g, 'N').slice(0, 80); kinds[k] = (kinds[k] || 0) + 1; if (++failed <= 5) console.log('     life ' + r.seed + ': ' + r.bad.slice(0, 4).join('; ').slice(0, 700) + '\n       ' + r.trail.slice(-16).join('\n       ')); }
    }
    console.log((failed ? 'FAIL ' : 'ok   ') + count + ' lives' + (process.env.LEDGER_DIR ? ' on a real small file system' : '') + ': every piece is on the server, waiting, or counted with its true reason: ' + failed + ' with a failure' + (failed ? ' ' + JSON.stringify(kinds) : ''));
    const lived = count < 50 || (sum.trips > count && sum.kills > count && sum.cuts > count / 4 && sum.erased > count / 20 && sum.sent > count && sum.refused > count / 20 && sum.again > count / 20 && sum.short > count / 2 && sum.capped > count / 20);
    console.log((lived ? 'ok   ' : 'FAIL ') + 'they were lives: ' + JSON.stringify(sum) + ', the longest piece of a trip missing from a kept piece: ' + worst + ' ms');
    failed += lived ? 0 : 1;
    console.log(failed + ' failed');
    done = true;
    process.exit(failed ? 1 : 0);
})();
