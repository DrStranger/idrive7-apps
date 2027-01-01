#!/usr/bin/env node
'use strict';
/**
 * link_life_check.js - who records and who decides on the cameras, over random lives of two apps (0.46.0): Cat Clusters' shared/link_desk.js in one process and
 * a stand-in for Cat Link (link_stub.js) in another, both on one made-up clock that this process moves on. In every life, at random: starts, SIGKILLs (also in the middle of a
 * write), hangs, sleeps of the head unit, its restarts, drives, demos and trials, the owner's two presses, the removal of Cat Link, torn and hostile files, /dev/shm full (for both) or our own flash.
 *
 *   node tools/link_life_check.js [--n=500] [--seed=1] [--jobs=3]      --one=SEED -v: one life with its steps
 *
 * After every half second of every life:
 *   1  never two recorders: no moment at which both write a row
 *   2  never two sources of cameras: Cat Clusters' own service rests while Cat Link's word is shown, and the other way round
 *   3  never none without the page saying so: on a drive, with Cat Clusters up, somebody records, or the page's words say within 6.5 s that nobody does
 *      (one that wakes from a hang gets the second until the desk's next look)
 *   4  a role goes over only after the owner's press, parked, with no trip, demo or trial, and comes back only after his press, never in a demo or a trial
 *   5  he takes it back, parked: within LET_GO_MS and a second (a demo or a trial that begins meanwhile not counted) Cat Clusters records, whatever lies
 *      in /dev/shm
 *   6  while he has never pressed, Cat Clusters records every drive and its own cameras warn, whatever lies in /dev/shm; a start beside a Cat Link may wait for
 *      12 s, and for as long as /dev/shm takes no word of ours, and the page says so
 * Node 20 and Node 8.16.2. ROOT=<tree>: the shared/ of another tree (without link_desk.js the check fails at once).
 */
const fs = require('fs');
const os = require('os');
const path = require('path');
const cp = require('child_process');

const ROOT = process.env.ROOT || path.join(__dirname, '..'), SHARED = path.join(ROOT, 'shared');
const arg = (k, d) => { const a = process.argv.find((x) => x.indexOf('--' + k + '=') === 0); return a ? a.slice(k.length + 3) : d; };
const STEP = 500, SAID_MS = 6500;       // a word of Cat Link counts for 5 s, and the desk looks once a second

/* ---------------- one of the two processes ---------------- */
function child(kind, dir) {
    const c = { mono: 0, up: 0, wall: 0, boot: '' }, env = { parked: true, driving: false, show: null };
    const o = { dataDir: path.join(dir, kind), base: path.join(dir, 'shm'), mono: () => c.mono, uptime: () => c.up, boot: () => c.boot, now: () => c.wall, timers: false };
    let left = 0;
    const rename = fs.renameSync;
    fs.renameSync = function (a, b) { if (left > 0 && --left === 0) process.kill(process.pid, 'SIGKILL'); return rename.call(fs, a, b); };
    // no room: nothing new can be written there, what lies there stays
    const room = (f, flags) => { const d = env.full === 'shm' ? o.base : env.full === 'flash' && kind === 'cc' ? o.dataDir : null; if (d && String(f).indexOf(d) === 0 && !(flags === 'r' || (typeof flags === 'number' && (flags & 3) === 0))) throw Object.assign(new Error('ENOSPC'), { code: 'ENOSPC' }); };
    const open = fs.openSync, write = fs.writeFileSync;
    fs.openSync = function (f, flags) { room(f, flags); return open.apply(fs, arguments); };
    fs.writeFileSync = function (f) { if (typeof f === 'string') room(f, 'w'); return write.apply(fs, arguments); };
    let app = null;
    if (kind === 'link') {
        const Stub = require('./link_stub');
        app = { make: () => { const s = new Stub(o); s.asks = { rec: true, cams: true, faults: true }; return s; }, step(s) { s.driving = env.driving; return s.step(); } };
    } else {
        const Desk = require(path.join(SHARED, 'link_desk.js'));
        app = {
            make() {
                // the settings as the kit keeps them: a file, whole or not at all
                const file = path.join(o.dataDir, 'settings.json');
                let v = { recOn: true, camsOn: true };
                try { v = JSON.parse(fs.readFileSync(file, 'utf8')); } catch (e) { /* the first start */ }
                const settings = { get: (k) => v[k], set(k, x) { v[k] = x; fs.writeFileSync(file + '.tmp', JSON.stringify(v)); fs.renameSync(file + '.tmp', file); }, item: () => undefined };
                const d = new Desk(Object.assign({ version: '0', log: null, settings }, o)).open();
                // recorder.js _recOn() and cams.js _apply() in one line each: whether they rest is link_check.js's to prove on the real ones
                const s = { d, trip: false, recOn: () => settings.get('recOn') === true && !d.given('rec'), camsOn: () => settings.get('camsOn') !== false && !d.given('cams') };
                s.own = { status: () => ({ cam: env.cam ? { kind: 'fixed', phase: 'ahead', m: 300, lim: 50 } : null, sec: null }) };
                s.show = { cams: s.own, source(x) { this.cams = x; } };
                d.start({ recorder: { get carId() { return 'c'; }, roles() {} }, cams: s.own, show: s.show, faults: () => ({ busy: false, start() {}, stop() {}, leave() {} }),
                    trip: () => s.trip || env.driving, moment: () => env.moment, quiet: () => false, running: () => env.driving, fesAge: () => 0, speed: () => 50 });
                s.next = c.mono + 1000;
                return s;
            },
            step(s, m) {
                let press = null;
                if (m.press) press = s.d[m.press]();
                const was = JSON.stringify(s.d.g);
                // (the desk looks once a second, the recorder writes ten rows in it: a row first, then the look, is the worse order)
                if (s.d.glance) s.d.glance();
                const row = () => { s.trip = s.recOn() && env.driving; return s.trip; };
                const a = row();
                if (c.mono >= s.next) { s.d.tick(); if (env.cam !== undefined) s.d.compare(); s.next = c.mono + 1000; }
                const v = s.d.view();
                return { rec: a, own: s.camsOn(), remote: s.show.cams !== s.own, given: ['rec', 'cams', 'faults'].filter((r) => s.d.g[r]), at: Math.max.apply(null, ['rec', 'cams', 'faults'].map((r) => (s.d.g[r] ? s.d.g[r].at : 0))), was, press, said: !!v && (v.silent || v.starting || v.back), v };
            },
        };
    }
    let s = null;
    process.on('message', (m) => {
        Object.assign(c, m.c); Object.assign(env, m.env);
        if (m.die) left = m.die;
        let r;
        try { if (!s) s = app.make(); r = app.step(s, m); } catch (e) { r = { err: String(e && e.stack || e) }; }
        process.send(r);
    });
}

/* ---------------- one life ---------------- */
function rng(seed) { let a = seed >>> 0; return () => { a = (a + 0x6D2B79F5) >>> 0; let t = a; t = Math.imul(t ^ (t >>> 15), t | 1); t ^= t + Math.imul(t ^ (t >>> 7), t | 61); return ((t ^ (t >>> 14)) >>> 0) / 4294967296; }; }
const HOSTILE = ['', '{', 'null', '[]', '{"v":1}', '{"v":2,"app":"cat_link"}', 'x'.repeat(40000)];

async function life(seed, tmp, verbose) {
    const R = rng(seed), R2 = rng(seed + 500000), pick = (a) => a[Math.floor(R() * a.length)], dir = path.join(tmp, String(seed)), shm = path.join(dir, 'shm');
    [dir, shm, path.join(dir, 'cc'), path.join(dir, 'link')].forEach((d) => fs.mkdirSync(d));
    const c = { mono: 1e6, up: 1e6, wall: Date.UTC(2026, 11, 30), boot: 'b1' }, env = { driving: false, moment: null, cam: false };
    const P = { cc: null, link: null }, hung = { cc: 0, link: 0 }, bad = [], n = { grants: 0, backs: 0, silent: 0, rows: 0, linkRows: 0, kills: 0, full: 0 };
    let boots = 1, pressed = false, back = null, wantBack = null, installed = false, lies = 0, before = [], lost = 0, up = 0, born = false, diedBack = false, pend = false, asked = 0, rest = 0, mute = -1e9, said = false;
    const trail = [];
    const say = (t) => { trail.push(((c.mono - 1e6) / 1000) + ' ' + t); if (verbose) console.log(trail[trail.length - 1]); };
    const start = (k) => { if (P[k]) return; P[k] = cp.fork(__filename, ['--child=' + k, '--dir=' + dir], { stdio: ['ignore', 'ignore', 'inherit', 'ipc'], env: Object.assign({}, process.env, { LINK_SHARED: SHARED }) }); hung[k] = 0; if (k === 'cc') { born = true; back = null; } say('start ' + k); };
    const kill = (k) => { if (!P[k]) return Promise.resolve(); const p = P[k]; P[k] = null; n.kills++; say('kill ' + k); return new Promise((res) => { p.once('exit', () => res()); p.kill('SIGKILL'); }); };
    const ask = (k, more) => new Promise((resolve) => {
        const p = P[k];
        const gone = () => { p.removeListener('message', got); if (P[k] === p) P[k] = null; say(k + ' died in a write'); resolve(null); };
        const got = (r) => { p.removeListener('exit', gone); resolve(r); };
        p.once('exit', gone); p.once('message', got);
        try { p.send(Object.assign({ c, env }, more)); } catch (e) { /* its exit comes */ }
    });
    const lie = () => {
        const d = path.join(shm, 'cat-link'), f = path.join(d, pick(['state.json', 'cams.json']));
        lies = c.mono + 7000;            // a word that says all is well is believed for as long as it is fresh: the page can't know better
        try {
            if (!fs.existsSync(d)) fs.mkdirSync(d);
            const now = { v: 1, app: 'cat_link', boot: c.boot, t_mono: c.mono + pick([0, 0, -9e6, 9e6]), t_up: c.up, ready: true, paired: true, asks: { rec: true, cams: true, faults: true }, holds: { rec: true, cams: true, faults: true } };
            const text = R() < 0.5 ? pick(HOSTILE) : JSON.stringify(now);
            const k = R();
            try { fs.unlinkSync(f); } catch (e) { /* none */ }
            if (k < 0.1) fs.mkdirSync(f); else if (k < 0.2) fs.symlinkSync(f, f); else fs.writeFileSync(f, text);
            say('a lie in ' + path.basename(f));
        } catch (e) { /* a folder lies there */ }
    };
    start('cc');
    if (R() < 0.8) { installed = true; start('link'); }
    const steps = 140 + Math.floor(R() * 120);
    let press = null, die = null;
    for (let i = 0; i < steps; i++) {
        const x = R();
        press = null; die = null;
        if (R2() < (env.full ? 0.06 : 0.02)) { env.full = env.full ? null : R2() < 0.5 ? 'shm' : 'flash'; if (env.full) n.full++; say(env.full ? env.full + ' full' : 'room again'); }
        if (x < 0.05) { env.driving = !env.driving; env.moment = env.driving ? 'notP' : null; env.cam = false; say(env.driving ? 'drives' : 'stands'); }
        else if (x < 0.08 && !env.driving) { env.moment = env.moment ? null : pick(['demo', 'trial', 'notP']); say('moment ' + env.moment); }
        else if (x < 0.14) press = 'give'; else if (x < 0.17) press = 'back';
        else if (x < 0.19) await kill('cc'); else if (x < 0.215) await kill('link');
        else if (x < 0.26) start('cc'); else if (x < 0.31) { installed = true; start('link'); }
        else if (x < 0.325) { const k = pick(['cc', 'link']); if (!hung[k]) hung[k] = 1 + Math.floor(R() * 40); }
        else if (x < 0.345 && !env.driving) { const h = 600000 * (1 + Math.floor(R() * 60)); c.up += h; c.wall += h; say('sleep'); }
        else if (x < 0.355) { await kill('cc'); await kill('link'); fs.readdirSync(shm).forEach((d) => cp.spawnSync('rm', ['-rf', path.join(shm, d)])); c.boot = 'b' + (++boots); c.mono = 1e6 + Math.floor(R() * 1e5); c.up = c.mono; env.driving = false; env.moment = null; lies = 0; say('the head unit restarts'); if (R() < 0.7) start('cc'); if (installed && R() < 0.7) start('link'); }
        else if (x < 0.36) { await kill('link'); installed = false; try { fs.unlinkSync(path.join(dir, 'link', 'granted.json')); } catch (e) { /* none */ } say('Cat Link removed'); }
        else if (x < 0.375 && !P.link) lie();
        else if (x < 0.385) die = pick(['cc', 'link']);
        else if (x < 0.42 && env.driving) env.cam = !env.cam;
        c.mono += STEP; c.up += STEP; c.wall += STEP;
        const order = R() < 0.5 ? ['cc', 'link'] : ['link', 'cc'], got = {};
        for (const k of order) {
            if (!P[k]) continue;
            if (hung[k]) { hung[k]--; if (k === 'cc' && wantBack !== null) wantBack += STEP; continue; }        // (what it was asked it does when it runs again)
            const more = {};
            if (k === 'cc' && press) { more.press = press; say('press ' + press); }
            if (die === k) more.die = 1 + Math.floor(R() * 6);
            got[k] = await ask(k, more);
            if (!got[k] && more.press) { if (more.press === 'give') pressed = true; else { diedBack = true; asked = c.wall; } }        // it may have been kept before the death
            if (got[k] && got[k].err) bad.push('threw: ' + got[k].err.split('\n').slice(0, 3).join(' '));
        }
        const cc = got.cc, l = got.link;
        if (verbose) console.log('   ', c.mono - 1e6, 'cc', cc && JSON.stringify({ rec: cc.rec, own: cc.own, remote: cc.remote, given: cc.given, press: cc.press, v: cc.v }), 'link', JSON.stringify(l));
        if (cc && l && cc.rec && l.rec) bad.push('1 two recorders');
        if (l && l.rec) n.linkRows++;
        up = cc ? up + STEP : 0;
        lost = env.driving && !(cc && cc.rec) && !(l && l.rec) ? lost + 1 : 0;
        if (cc) {
            if (cc.rec) n.rows++;
            if (cc.own && cc.remote) bad.push('2 two sources of cameras');
            if (!cc.own && !cc.remote) bad.push('2 no source of cameras');
            if (press === 'give' && cc.press === null) pressed = true;
            if (wantBack !== null && (before.length || cc.v && cc.v.wait && cc.v.wait.rec === 'show') && (env.moment === 'demo' || env.moment === 'trial')) { wantBack += STEP; if (back !== null) back += STEP; }       // it waits for the end
            const new_ = cc.given.filter((r) => before.indexOf(r) < 0), gone = before.filter((r) => cc.given.indexOf(r) < 0);
            if (new_.length) { n.grants++; say('given ' + new_); if (!pressed) bad.push('4 given without a press'); if (!born && (env.driving || env.moment)) bad.push('4 given while ' + (env.driving ? 'driving' : env.moment)); }
            if (born && pend) wantBack = c.mono;            // his press was before the death: it is finished now
            // over when all is home, or when something was given after it; a press to hand over in between ends it not: Cat Link is still letting go, that goes on first
            if (!cc.given.length || cc.at > asked) pend = false;
            if (press === 'back' && cc.press === null && before.length) { pend = true; asked = c.wall; back = c.mono; wantBack = c.mono; n.backs++; pressed = false; }
            if (gone.length && !(born && diedBack) && !(wantBack !== null && c.mono - wantBack <= 12000)) bad.push('4 back without a press: ' + gone);
            before = cc.given;
            if (born && diedBack && !before.length) { wantBack = c.mono; pressed = false; }
            if (born && diedBack && before.length) { pend = true; wantBack = c.mono; }
            if (gone.length && !born && (env.moment === 'demo' || env.moment === 'trial')) bad.push('4 back in a ' + env.moment + ': ' + gone);
            born = diedBack = false;
            if (lost > SAID_MS / STEP && up > 1000 && !cc.said && !said && c.mono > lies) bad.push('3 nobody records and the page is silent');
            if (cc.v && cc.v.silent) n.silent++;
            if (back !== null && c.mono - back > 11500 && env.driving && !cc.rec && !cc.given.length) bad.push('5 not recording after the taking back');
            if (cc.given.length) back = null;
            // (a start beside a Cat Link waits until that has let go, LET_GO_MS at most, and for as long as /dev/shm does not take our word; the page says it)
            rest = env.driving && !cc.rec || !cc.own ? (up <= STEP ? STEP : rest + STEP) : 0;
            if (!pressed && !before.length && wantBack === null && rest && (!(cc.v && cc.v.back || said) || (rest > 12000 && !(cc.v && cc.v.mute) && !env.full && c.mono > mute + 12000))) bad.push('6 ours stopped without a press');
            if (cc.v && cc.v.mute || env.full) mute = c.mono;
            said = !!cc.v && cc.v.back;          // (the row comes before the look in a step: it is the page of the step before)
        }
        if (bad.length) break;
    }
    await kill('cc'); await kill('link');
    cp.spawnSync('rm', ['-rf', dir]);
    return { seed, bad, n, trail };
}

/* ---------------- all of them ---------------- */
async function main() {
    if (!fs.existsSync(path.join(SHARED, 'link_desk.js'))) { console.log('FAIL no shared/link_desk.js in ' + ROOT); process.exit(1); }
    const tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'linklife-')), one = arg('one', null), N = Number(arg('n', 500)), from = Number(arg('seed', 1)), jobs = Number(arg('jobs', 3));
    const seeds = one ? [Number(one)] : Array.from({ length: N }, (_, i) => from + i), sum = {}, bad = [];
    const work = async () => { for (;;) { const s = seeds.shift(); if (s === undefined) return; const r = await life(s, tmp, process.argv.indexOf('-v') >= 0); Object.keys(r.n).forEach((k) => { sum[k] = (sum[k] || 0) + r.n[k]; }); if (r.bad.length) bad.push(r); } };
    await Promise.all(Array.from({ length: one ? 1 : jobs }, work));
    cp.spawnSync('rm', ['-rf', tmp]);
    bad.slice(0, 5).forEach((r) => console.log('     life ' + r.seed + ': ' + r.bad.join('; ') + '\n       ' + r.trail.slice(-12).join('\n       ')));
    const ok = (g, t) => console.log((g ? 'ok   ' : 'FAIL ') + t);
    const full = one || (sum.grants > N / 5 && sum.backs > N / 20 && sum.silent > N / 5 && sum.linkRows > N && sum.rows > N);
    ok(!bad.length, (one ? 1 : N) + ' random lives of the two apps: ' + bad.length + ' with a failure');
    ok(full, 'they were lives: ' + JSON.stringify(sum));
    console.log((bad.length || !full ? 1 : 0) + ' failed');
    process.exit(bad.length || !full ? 1 : 0);
}

const kind = arg('child', null);
if (kind) child(kind, arg('dir', '')); else main().catch((e) => { console.log('FAIL ' + (e && e.stack || e)); process.exit(1); });
