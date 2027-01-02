#!/usr/bin/env node
'use strict';
/**
 * cat_link_cams_check.js - the speed cameras decided by Cat Link beside the real Cat Clusters: two processes, one made-up clock, drive and base
 * (tools/lib/cat_link_bench.js, cat_link_world.js; the base comes from the played server, to each by its own key).
 *
 *   node tools/cat_link_cams_check.js [--fast] [--only=same,...] [-v]     --fast: link_desk.js, the camera service and its display in place of the whole Cat Clusters
 *   node tools/cat_link_cams_check.js --mutants [--pat=memory]
 *
 *   same      side by side: the same warnings, in the same order, at most LATE ms apart; Cat Clusters alone is seen; after 20 at the next parking they go over by
 *             themselves; then the driver sees the same as before; back by the press
 *   little    under 150 MB: no comparison on the road; the press hands them over at the next parking without a count
 *   short     enough memory at the press and little afterwards: Cat Clusters goes by our noshadow, and they go over at the next stop all the same
 *   alike     while Cat Clusters warns, its switches are ours: what he changes there is compared in the same way
 *   lost      ours, and Cat Clusters has them as switched off (its given.json is gone): the page says that nobody warns
 *   dead      ours, and Cat Link is killed, hangs, is told «who are you?»: nothing is shown, both pages say so, and it goes on when it is back
 *   asks      without a key, without a base, switched off: never asked for, so Cat Clusters goes on
 *   file      cams.json has no place and no country in it, for others to read
 *   memory    what counts as little, and what is not known
 *   law       where the law forbids them: said as that while they are ours, and no reason against the hand-over
 * After every tenth of a second: never two sources, that is Cat Link's roles and Cat Clusters' own service at once.
 */
const fs = require('fs');
const os = require('os');
const path = require('path');
const Bench = require('./lib/cat_link_bench');
const W = require('./lib/cat_link_world');

const ROOT = process.env.ROOT || path.join(__dirname, '..'), LATE = 300;
const has = (x) => process.argv.indexOf(x) >= 0, arg = (k) => { const a = process.argv.find((x) => x.indexOf('--' + k + '=') === 0); return a ? a.slice(k.length + 3) : null; };
const V = { recOn: true, camsOn: true };

class Run {
    constructor(o, ok) { this.b = new Bench({ root: ROOT, linkRoot: o.linkRoot }); this.kind = o.kind; this.ok = ok; this.o = {}; this.n = 0; this.two = 0; this.was = {}; this.seen = { own: [], shown: [], link: [] }; this.modes = {}; }
    async step(x) {
        const o = this.o = await this.b.step(Object.assign({ first: this.n++ % 2 ? 'link' : 'cc' }, x)), c = o.cc && o.cc.cams, l = o.link && o.link.cams;
        ['cc', 'link'].forEach((n) => { if (o[n] && o[n].thrown.length) this.ok(false, n + ' threw', o[n].thrown[0]); });
        if (c && l && c.src === 'own' && l.mode === 'held') this.two++;
        [['own', c && c.own], ['shown', c && c.shown], ['link', l && l.tgt]].forEach((y) => { const v = y[1] || null; if (v !== (this.was[y[0]] || null)) { this.was[y[0]] = v; if (v) this.seen[y[0]].push([v, this.b.t]); } });
        if (l && o.link.trip) this.modes[l.mode] = 1;
        return o;
    }
    fresh() { this.seen = { own: [], shown: [], link: [] }; this.modes = {}; }
    async idle(s) { for (let i = 0; i < s * 10; i++) await this.step({}); return this.o; }
    async drive(a, b) { for (let k = (a || 0) * 10; k < (b === undefined ? W.END : b) * 10; k++) await this.step({ k }); return this.o; }
    async parked(s) { for (let i = 0; i < s * 10; i++) await this.step({ k: 1480 + i % 30 }); return this.o; }
    async press(who, what) { const p = {}; p[who] = what; const o = await this.step({ k: 1485, press: p }); return o[who] && o[who].press; }
    async say() { const o = await this.step({ say: true, k: 1485 }); return { cc: o.cc && o.cc.say, link: o.link && o.link.say }; }
    async start(o) { this.b.cameras(); await this.b.start(this.kind, Object.assign({}, V, o)); await this.b.start('link'); await this.idle(20); await this.parked(4); }
    async take() { const a = await this.press('cc', 'give'); await this.parked(2); const b = await this.press('link', 'take'); await this.parked(4); return a === null && b === null; }
    async pair() { await this.press('link', 'code'); await this.parked(25); this.b.asks.filter((a) => a.pair && a.app === 'link').forEach((a) => this.b.srv.keys.push(a.pair.key_sha256)); await this.parked(50); return this.o.link.up.paired; }
    one(w) { this.ok(this.two === 0, w + ': never two that warn', this.two); }
    end() { this.b.end(); }
}
const names = (a) => a.map((x) => x[0]).join(', ');

const S = {
    async same(o, ok) {
        const r = new Run(o, ok);
        await r.start(); ok(await r.take() && await r.pair(), 'same: handed over, taken, paired');
        ok(r.o.cc.cams.src === 'own' && !r.o.cc.cams.given && r.o.link.cams.mode === 'compared', 'same: the recording has gone, the cameras are compared', JSON.stringify(r.o.link.cams));
        const off = [], order = []; let drives = 0, early = false;
        r.fresh();
        while (drives < 7 && !r.o.cc.cams.given) {
            for (let k = 0; k < W.END * 10; k++) { await r.step({ k }); if (r.o.cc.cams.given && W.speedAt(k / 10) > 0) early = true; }
            drives++;
            await r.parked(8);
        }
        const a = r.seen.own, b = r.seen.link, n = a.length, first = names(a.slice(0, W.CAMS.length));
        // (they go over with a warning up: then it is shown from here for the first time)
        if (names(a) !== names(b)) order.push(names(a) + ' / ' + names(b)); else a.forEach((x, i) => off.push(b[i][1] - x[1]));
        if (names(a) !== names(r.seen.shown)) order.push('shown ' + names(r.seen.shown));
        ok(first === W.CAMS.map((c) => 'fixed ' + c[1]).join(', '), 'same: each camera on the way is warned of', first);
        // (18, and Cat Clusters counts 20: one that is still up when a drive ends it counts once more, shared/cams_shadow.js drive())
        ok(n >= 18 && !order.length, 'same: ' + n + ' warnings over ' + drives + ' drives, the same in the same order', order[0]);
        ok(off.length && Math.max(...off) <= LATE && Math.min(...off) >= -LATE, 'same: at most ' + LATE + ' ms apart', Math.min(...off) + ' to ' + Math.max(...off));
        ok(r.o.cc.cams.given && r.o.cc.cams.src === 'link' && r.o.link.cams.mode === 'held' && !early, 'same: after 20 they go over by themselves, parked', JSON.stringify([r.o.cc.cams, r.o.link.cams]) + drives + early);
        await r.idle(3); r.fresh(); await r.drive(0); ok(drives < 8 && names(r.seen.shown).indexOf('fixed 60, fixed 70, fixed 80') >= 0 && !r.seen.own.length, 'same: now the driver sees Cat Link\'s, and Cat Clusters\' own service rests', names(r.seen.shown) + ' / ' + names(r.seen.own));
        await r.parked(5);
        ok(r.b.lines.link.some((l) => /a drive: \d+ warnings, compared, memory free 800 MB/.test(l)) && r.b.lines.link.some((l) => /a drive: \d+ warnings, drawn by Cat Clusters/.test(l)), 'same: one line a drive in our log');
        ok(await r.press('cc', 'back') === null, 'same: taken back'); await r.parked(5);
        ok(r.o.cc.cams.src === 'own' && !r.o.cc.cams.given && r.o.link.cams.mode === 'none', 'same: within 5 s Cat Clusters decides again', JSON.stringify([r.o.cc.cams, r.o.link.cams]));
        r.fresh(); await r.drive(0, 110); ok(names(r.seen.own).indexOf('fixed 60') >= 0 && names(r.seen.own) === names(r.seen.shown) && !r.seen.link.length, 'same: and warns as before', names(r.seen.own));
        r.one('same'); r.end();
    },
    async little(o, ok) {
        const r = new Run(o, ok);
        r.b.memory(120); await r.start();
        ok(await r.take(), 'little: 120 MB free: handed over, taken'); await r.drive(0);
        ok(!r.seen.link.length && !r.modes.compared && !r.modes.look, 'little: no second base in memory on the road', Object.keys(r.modes).join());
        ok(await r.pair(), 'little: paired');
        await r.parked(20);
        ok(r.o.cc.cams.given && r.o.link.cams.mode === 'held', 'little: they went over parked, without a count', JSON.stringify([r.o.cc.cams, r.o.link.cams]));
        r.fresh(); await r.drive(0); ok(names(r.seen.shown).indexOf('fixed 60, fixed 70, fixed 80') >= 0, 'little: and are shown', names(r.seen.shown));
        r.one('little'); r.end();
        const x = new Run(o, ok);
        x.b.memory(40); await x.start(); await x.take(); await x.pair(); await x.parked(30);
        ok(!x.o.cc.cams.given && x.o.link.cams.mode === 'none' && x.o.cc.cams.src === 'own', 'little: 40 MB: not even a look, Cat Clusters goes on', JSON.stringify([x.o.cc.cams, x.o.link.cams]));
        x.b.memory(500); await x.parked(5); ok(x.o.link.cams.mode === 'compared', 'little: memory again: compared', x.o.link.cams.mode);
        x.b.memory(90); await x.parked(3); ok(x.o.link.cams.mode === 'none' || x.o.link.cams.mode === 'look', 'little: gone below 100 MB: the comparison ends', x.o.link.cams.mode);
        x.end();
        const y = new Run(o, ok);
        await y.start(); await y.take(); await y.pair(); await y.drive(0, 40); ok(y.o.link.cams.mode === 'compared', 'little: on the road, enough memory: compared', y.o.link.cams.mode);
        y.b.memory(90); await y.drive(40, 43); y.fresh(); await y.drive(43, 100); ok(Object.keys(y.modes).join() === 'none', 'little: too little on the road: no second base, not for a moment', Object.keys(y.modes).join());
        y.end();
    },
    async short(o, ok) {
        const r = new Run(o, ok);
        await r.start(); ok(await r.take(), 'short: handed over with 800 MB free'); r.b.memory(120); ok(await r.pair(), 'short: then 120 MB'); await r.parked(20);
        const s = await r.say();
        ok(r.o.cc.cams.given && r.o.link.cams.mode === 'held' && /cameras: on$/.test(s.link), 'short: they go over parked, without a count', JSON.stringify([r.o.cc.cams, r.o.link.cams]) + s.link);
        r.fresh(); await r.drive(0); ok(names(r.seen.shown).indexOf('fixed 60, fixed 70, fixed 80') >= 0, 'short: and are shown', names(r.seen.shown));
        r.one('short'); r.end();
    },
    async alike(o, ok) {
        const r = new Run(o, ok), sw = () => { const j = JSON.parse(fs.readFileSync(path.join(r.b.data('link'), 'settings.json'), 'utf8')); return [j.camsOn, j.camsRed, j.camsWarn].join(); };
        await r.start(); ok(await r.take() && await r.pair(), 'alike: handed over, taken, paired'); const was = sw();
        await r.step({ k: 1485, set: { cc: { camsRed: false, camsWarn: 1000 } } }); await r.parked(3);
        ok(was === 'true,true,auto' && sw() === 'true,false,1000', 'alike: changed there while both decide: changed here too', was + ' ' + sw());
        r.fresh(); await r.drive(0); await r.parked(5); const off = r.seen.own.map((x, i) => (r.seen.link[i] ? Math.abs(r.seen.link[i][1] - x[1]) : 1e9));
        ok(r.seen.own.length > 3 && Math.max(...off) <= LATE && r.o.cc.cams.n >= r.seen.own.length, 'alike: and the same warnings at the same time', names(r.seen.own) + ' / ' + names(r.seen.link) + ' ' + r.o.cc.cams.n);
        await r.step({ k: 1485, set: { cc: { camsOn: false } } }); await r.parked(3); ok(sw() === 'false,false,1000' && r.o.link.cams.mode === 'none', 'alike: switched off there: nothing is compared', sw() + r.o.link.cams.mode);
        await r.step({ k: 1485, set: { cc: { camsOn: true } } }); await r.parked(3); ok(r.o.link.cams.mode === 'compared', 'alike: and on again', r.o.link.cams.mode);
        r.one('alike'); r.end();
    },
    async lost(o, ok) {
        const r = new Run(o, ok);
        r.b.memory(120); await r.start(); await r.take(); await r.pair(); await r.parked(20); ok(r.o.cc.cams.given, 'lost: ours');
        await r.b.kill('cc'); fs.unlinkSync(path.join(r.b.data('cc'), 'given.json')); await r.b.start(o.kind, V); await r.parked(5);
        const s = await r.say(); ok(!r.o.cc.cams.given && /^No camera warnings/.test(s.link) && /cameras: no warnings$/.test(s.link), 'lost: nothing is drawn, and the page says so', s.link);
        r.end();
    },
    async dead(o, ok) {
        const r = new Run(o, ok);
        r.b.memory(120); await r.start(); await r.take(); await r.pair(); await r.parked(20);
        ok(r.o.cc.cams.given, 'dead: ours');
        await r.b.kill('link'); await r.drive(0, 45);
        ok(r.o.cc.cams.src === 'link' && !r.seen.shown.length, 'dead: killed: nothing is shown, and nobody else begins by himself', names(r.seen.shown));
        let s = await r.say(); ok(/silent/i.test(s.cc), 'dead: Cat Clusters\' page says so', s.cc);
        await r.b.start('link'); await r.idle(12); r.fresh(); await r.drive(60, 90); ok(r.o.link.cams.mode === 'held' && names(r.seen.shown) !== '', 'dead: started again: shown again', JSON.stringify(r.o.link.cams) + names(r.seen.shown));
        r.b.freeze('link', true); await r.drive(90, 95); r.fresh(); await r.drive(95, 130); ok(!r.seen.shown.length && r.o.cc.cams.shown === null, 'dead: it hangs: an old word is not shown', names(r.seen.shown)); r.b.freeze('link', false);
        await r.drive(130); await r.parked(5);
        // the server knows us no more
        r.b.srv.keys.length = 1; await r.parked(30); await r.drive(0); await r.parked(120); s = await r.say();
        ok(r.o.link.cams.why === 'base' && /camera|warn/i.test(s.link) && /warns of no cameras|cannot save|no cameras/i.test(s.cc), 'dead: refused: no base, and both pages say that the cameras are silent', JSON.stringify(r.o.link.cams) + ' ' + s.link + s.cc + JSON.stringify(r.o.link.up));
        r.one('dead'); r.end();
    },
    async asks(o, ok) {
        const r = new Run(o, ok);
        await r.start(); await r.take(); await r.drive(0); await r.parked(5);
        const st = () => JSON.parse(fs.readFileSync(path.join(r.b.shm, 'cat-link', 'state.json'), 'utf8')), there = () => fs.existsSync(path.join(r.b.shm, 'cat-link', 'cams.json'));
        ok(st().asks.cams === false && st().asks.faults === false && !there() && r.o.link.cams.mode === 'none', 'asks: no key: no base here, neither the cameras nor the faults are asked for', JSON.stringify(st().asks));
        const c = r.b.srv.cams; r.b.srv.cams = null; await r.pair();
        // (an ask stands for some seconds after a write to the flash, not for good: each word is looked at)
        let cams = 0, faults = 0;
        for (let i = 0; i < 90; i++) { await r.parked(1); const a = st().asks, h = st().holds; if (a.cams) cams++; if (a.faults || h.faults) faults++; }
        ok(!cams && faults > 0 && r.o.link.cams.why === 'base', 'asks: paired, and the server has no base: the faults only', JSON.stringify([cams, faults]) + r.o.link.cams.why);
        r.b.srv.cams = c; r.end();
        const x = new Run(o, ok);
        await x.start({ camsOn: false }); await x.take(); await x.pair(); await x.drive(0, 60);
        ok(x.o.link.cams.mode === 'none' && !(x.o.cc.cams && x.o.cc.cams.given) && !x.seen.shown.length, 'asks: he has them switched off: nothing is compared', JSON.stringify(x.o.link.cams)); x.end();
    },
    async file(o, ok) {
        const r = new Run(o, ok), texts = [];
        await r.start(); await r.take(); await r.pair();
        const f = path.join(r.b.shm, 'cat-link', 'cams.json');
        for (let k = 300; k < 1400; k++) { await r.step({ k }); if (k % 5 === 0) { try { texts.push(fs.readFileSync(f, 'utf8')); } catch (e) { /* none now */ } } }
        ok(texts.length > 100 && texts.some((t) => JSON.parse(t).cam), 'file: read ' + texts.length + ' times on the road');
        ok(!texts.some((t) => /10\.0\d{2,}|"cc"|"lat|"lon|"RS"|example/.test(t)), 'file: no place, no country, no server in it', (texts.find((t) => /10\.0\d{2,}|"cc"|"lat|"lon|"RS"|example/.test(t)) || '').slice(0, 300));
        const all = r.b.lines.link.join('\n') + fs.readdirSync(path.join(r.b.shm, 'cat-link')).filter((n) => n !== 'cams.json').map((n) => fs.readFileSync(path.join(r.b.shm, 'cat-link', n), 'utf8')).join('\n');
        ok(!/\b10\.0\d{3,}/.test(all) && !/\b10\.0\d{3,}/.test(['diary.json', 'granted.json', 'handed.json', 'settings.json'].map((n) => { try { return fs.readFileSync(path.join(r.b.data('link'), n), 'utf8'); } catch (e) { return ''; } }).join('\n')), 'file: nor in the log, state.json or our own small files');
        r.end();
    },
    memory(o, ok) {
        const Module = require('module'), res = Module._resolveFilename;
        Module._resolveFilename = function (q, p, x, y) { return res.call(this, q === './shm_box' ? path.join(ROOT, 'shared', 'shm_box.js') : q, p, x, y); };
        const Memory = require(path.join(o.linkRoot || ROOT, 'apps', 'cat_link', 'memory.js')); Module._resolveFilename = res;
        const d = fs.mkdtempSync(path.join(os.tmpdir(), 'catlink-m-')), f = path.join(d, 'm');
        const at = (t) => { try { fs.unlinkSync(f); } catch (e) { /* none */ } if (t !== null) fs.writeFileSync(f, t); const m = new Memory({ file: f }); return [m.low(), m.short(), m.none()].map(Number).join(''); }, mb = (n) => at('MemFree: 1 kB\nMemAvailable:  ' + n * 1024 + ' kB\n');
        const got = [mb(151), mb(149), mb(101), mb(99), mb(61), mb(59), at(null), at('MemFree: 5 kB\n'), at('MemAvailable: x kB\n')].join();
        ok(got === '000,100,100,110,110,111,000,000,000', 'memory: under 150 MB little, under 100 short, under 60 none; not known is not little', got);
        fs.readdirSync(d).forEach((n) => fs.unlinkSync(path.join(d, n))); fs.rmdirSync(d);
    },
};

/** cams_out.js beside a service that says where the car is; Cat Clusters' own reader (shared/cams_remote.js) reads what it writes. */
S.law = (o, ok) => {
    const Module = require('module'), res = Module._resolveFilename, SH = path.join(ROOT, 'shared');
    Module._resolveFilename = function (q, p, x, y) { return res.call(this, q === './shm_box' ? path.join(SH, 'shm_box.js') : q, p, x, y); };
    const Out = require(path.join(o.linkRoot || ROOT, 'apps', 'cat_link', 'cams_out.js')); Module._resolveFilename = res;
    const Remote = require(path.join(SH, 'cams_remote.js')), d = fs.mkdtempSync(path.join(os.tmpdir(), 'catlink-m-')), c = { m: 1e6 }, k = { mono: () => c.m, uptime: () => c.m, boot: () => 'b' };
    let law = true, may = false;
    const svc = { start() {}, stop() {}, onStatus: () => () => {}, status: () => ({ cam: null, sec: null }), view: () => ({ law, data: { src: 'server' }, pos: { state: 'ok' }, counts: {} }) };
    const x = new Out(Object.assign({ base: d, make: () => svc, settings: { get: () => true }, up: { view: () => ({ paired: true, state: 'idle' }) }, trip: () => false, memory: { low: () => false, short: () => false, none: () => false, free: () => 800 }, grant: { asking: () => true, may: () => may } }, k));
    const r = new Remote(Object.assign({ base: d, speed: () => 0 }, k)), got = [], look = () => { c.m += 2000; x.step(); x._put(); got.push(r.view().why + ' ' + r.ready() + ' ' + x.ready()); };
    look(); may = true; look(); law = false; look(); x.stop();
    ok(got.join() === 'null true true,law false true,null true true', 'law: compared, it stops nothing; ours, Cat Clusters hears why nothing is warned of; past the border it is over', got.join());
    const rmd = (p) => { fs.readdirSync(p).forEach((n) => { const q = path.join(p, n); if (fs.lstatSync(q).isDirectory()) rmd(q); else fs.unlinkSync(q); }); fs.rmdirSync(p); }; rmd(d);
};

const MUTANTS = [
    ['cams_out.js', 'the law kept quiet', "this.mode === 'held' && this.law() ? 'law' :", '', 'law'],
    ['grant.js', 'its switches not minded', "if (plain(w.set))", 'if (false)', 'alike'],
    ['grant.js', 'low memory said of the press alone', 'noshadow: !!cams && cams.low === true', 'noshadow: false', 'short'],
    ['facts.js', 'off over there kept quiet', "w.cams = w.own && w.theirCams === 'off' ? 'cc' :", 'w.cams =', 'lost'],
    ['cams_out.js', 'compared at any memory', "if (!this.low) return 'compared';", "return 'compared';", 'little'],
    ['cams_out.js', 'a look on the road', '&& this.o.standing.parked() && !this.o.trip()', '', 'little'],
    ['cams_out.js', 'the country said', 'delete x.cc;', '', 'file'],
    ['cams_out.js', 'ready without a base', 'return !!this.cams && this.why() === null;', 'return true;', 'asks'],
    ['cams_out.js', 'nothing written', 'if (this.box.put(o))', 'if (true)', 'little'],
    ['cams_out.js', 'late words', 'const GAP_MS = 250', 'const GAP_MS = 4000', 'same'],
    ['cams_out.js', 'goes on after it was taken back', "if (now === 'none') { if (this.cams) this._end(); }", "if (now === 'none') { /* on */ }", 'same'],
    ['grant.js', 'low memory not said', 'noshadow: !!cams && cams.low === true', 'noshadow: false', 'little'],
    ['grant.js', 'the cameras never asked for', 'cams: ask && paired && !!cams && cams.ready()', 'cams: false', 'little'],
    ['memory.js', 'not known is little', 'mb !== null && mb < n', 'mb < n', 'memory'],
];

(async () => {
    const kind = has('--fast') ? 'desk' : 'cc', only = arg('only');
    let bad = 0, good = 0;
    if (has('--mutants')) {
        for (const m of MUTANTS.filter((y) => !arg('pat') || (y[0] + ' ' + y[1]).indexOf(arg('pat')) >= 0)) {
            const tree = fs.realpathSync(fs.mkdtempSync(path.join(os.tmpdir(), 'catlink-m-'))), to = path.join(tree, 'apps', 'cat_link'), from = path.join(ROOT, 'apps', 'cat_link');
            fs.mkdirSync(path.join(tree, 'apps')); fs.mkdirSync(to);
            fs.readdirSync(from).filter((f) => /\.js(on)?$/.test(f)).forEach((f) => fs.writeFileSync(path.join(to, f), fs.readFileSync(path.join(from, f))));
            const src = fs.readFileSync(path.join(to, m[0]), 'utf8'), out = src.replace(m[2], m[3]), seen = [];
            fs.writeFileSync(path.join(to, m[0]), out);
            if (out !== src) { try { await S[m[4]]({ kind: 'desk', linkRoot: tree }, (c, what) => { if (!c) seen.push(what); }); } catch (e) { seen.push('threw ' + e.message); } }
            fs.readdirSync(to).forEach((f) => fs.unlinkSync(path.join(to, f))); [to, path.join(tree, 'apps'), tree].forEach((d) => fs.rmdirSync(d));
            if (seen.length) { good++; console.log('ok   ' + m[0] + ', ' + m[1] + ': ' + seen[0]); } else { bad++; console.log('FAIL ' + m[0] + ', ' + m[1] + ': ' + (out === src ? 'the line is not there' : 'nobody saw it')); }
        }
    } else {
        for (const n of Object.keys(S).filter((x) => !only || only.split(',').indexOf(x) >= 0)) {
            const t = Date.now();
            await S[n]({ kind, linkRoot: process.env.LINK_ROOT || undefined }, (c, what, why) => { if (c) good++; else bad++; console.log((c ? 'ok   ' : 'FAIL ') + what + ((!c || has('-v')) && why !== undefined ? ': ' + why : '')); });
            if (has('-v')) console.log('     ' + n + ' ' + Math.round((Date.now() - t) / 1000) + ' s');
        }
    }
    console.log('\n' + good + ' ok, ' + bad + ' failed');
    process.exit(bad ? 1 : 0);
})().catch((e) => { console.log('FAIL ' + (e && e.stack || e)); process.exit(1); });
