#!/usr/bin/env node
'use strict';
/**
 * said_check.js - what other apps' files say is held to its time and to its range (0.46.0). planted_check.js is about what is not a file at all; here every
 * file is a plain one with a wrong word in it:
 *   1  its time: fresh is a difference to now under the limit, before or after. A file dated a year ahead (its app died, then the clock was set back)
 *      counts for nothing in hud_claim.js, screen.js, waze.js and nav.js, shift_score.js, diag_quiet.js, shm_box.js; one just written counts everywhere
 *   2  a real claim on the HUD is seen beside 5,000 other names in its folder, and in bounded time
 *   3  Redline's shift.json: a number that is not finite or cannot be drawn, a text longer than its place: no file
 *   4  the claim of the cluster and the HUD on one screen: no moment (a huge number, a half, a text), no claim, now or at the next start
 *   5  the head of plain_file.js says what it does not hold
 *   6  the checks' own engine answers a read by a descriptor at once
 *
 *   node tools/said_check.js      ROOT=<tree>: another tree. Node 20 and Node 8.16.2
 */
const fs = require('fs');
const os = require('os');
const path = require('path');

const ROOT = path.resolve(process.env.ROOT || path.join(__dirname, '..')), SHARED = path.join(ROOT, 'shared'), KIT = path.join(ROOT, 'kit', 'runtime');
const TMP = fs.mkdtempSync(path.join(os.tmpdir(), 'said-')), at = (...p) => path.join(TMP, ...p), J = JSON.stringify;
['claims', 'screen', 'share', 'woc', 'cat-faults', 'cat-link', 'data'].forEach((d) => fs.mkdirSync(at(d), 0o755));
Object.assign(process.env, { MGU_HUD_CLAIMS: at('claims'), SCREEN_DIR: at('screen'), REDLINE_SHARE_DIR: at('share') });
const rm = (p) => { const st = fs.lstatSync(p); if (st.isDirectory()) { fs.readdirSync(p).forEach((n) => rm(path.join(p, n))); fs.rmdirSync(p); } else fs.unlinkSync(p); };
process.on('exit', () => { try { rm(TMP); } catch (e) { /* gone */ } });

let bad = 0, n = 0;
const ok = (c, what, why) => { n++; if (!c) bad++; console.log((c ? 'ok   ' : 'FAIL ') + what + (!c && why !== undefined ? ': ' + why : '')); };
const quiet = { info() {}, warn() {}, error() {}, debug() {} };
const YEAR = 365 * 86400000;
/** A file with a time ms after now. */
const put = (f, o, ms) => { fs.writeFileSync(f, typeof o === 'string' ? o : J(o)); const t = (Date.now() + (ms || 0)) / 1000; fs.utimesSync(f, t, t); };
const hr = () => { const t = process.hrtime(); return t[0] * 1000 + t[1] / 1e6; };

const { HudClaim } = require(path.join(KIT, 'hud_claim.js'));
const Screen = require(path.join(SHARED, 'screen.js')), Waze = require(path.join(SHARED, 'waze.js')), Nav = require(path.join(SHARED, 'nav.js'));
const ShiftScore = require(path.join(SHARED, 'shift_score.js')), DiagQuiet = require(path.join(SHARED, 'diag_quiet.js')), { BoxIn } = require(path.join(SHARED, 'shm_box.js'));

const ME = 'idrive_hud_widgets';
const score = () => new ShiftScore({ live: {}, onSample() {}, data: () => ({}) }, () => ({ redline: 7000, shiftBefore: 300, coldGuard: false }), quiet);
const screen = (data) => new Screen('cluster', data || null, quiet, () => true);
const poll = () => new Promise((done) => {
    const w = Object.create(Waze.prototype);
    Object.assign(w, { statusPath: at('woc', 'status.json'), log: quiet, turn: null, _update(s) { done({ s, turn: this.turn }); } });
    w._poll();
});
const TURN = { v: 1, state: 'showing', target: 'panel', turn: 'right', turn_dist: '300 m', turn_age_ms: 0 };

async function times() {
    const seen = {};
    const each = async (name, near, set, get) => {
        const r = [];
        for (const ms of [0, near, -near, YEAR]) { set(ms); r.push(await get() ? 1 : 0); }
        seen[name] = r.join('');
    };
    await each('the claim on the HUD', 7000, (ms) => put(at('claims', 'zzz'), { held: true }, ms), () => HudClaim.others(ME).length);
    fs.unlinkSync(at('claims', 'zzz'));
    await each('the other display', 8000, (ms) => put(at('screen', 'hud.json'), { on: true, claim: 0, at: Date.now() }, ms), () => { const x = screen(); x._read(); return x.peer; });
    fs.unlinkSync(at('screen', 'hud.json'));
    await each('the map shows', 11000, (ms) => put(at('woc', 'status.json'), TURN, ms), async () => (await poll()).s);
    await each('its next turn', 11000, (ms) => put(at('woc', 'status.json'), Object.assign({}, TURN, { state: 'idle' }), ms), async () => (await poll()).turn);
    let when = 0;
    await each('a turn drawn', 4000, (ms) => { when = ms; }, () => Nav.fromWoc(TURN, Date.now(), Date.now() + when));
    await each('Redline', 4000, (ms) => put(at('share', 'shift.json'), { v: 1, t: Date.now() + ms, shiftNow: 6000 }), () => score().redline());
    await each('its last shift', 4000, (ms) => { when = ms; }, () => { const s = score(); s.own = { at: Date.now() + when, rpm: 6000, verdict: 'EARLY' }; return s.isNew ? s.isNew(Date.now()) : Date.now() - s.last.at < 2500; });
    const car = { live: { speed: 0, rpm: 0 } };
    await each('Faults at work', 7 * 60000, (ms) => put(at('cat-faults', 'out.json'), '{}', ms), () => new DiagQuiet({ car: () => car, base: TMP, mono: () => 1e6, uptime: () => 1e6, log: quiet }).held());
    let up = 0;
    const box = (which) => (ms) => { up = 0; put(at('cat-link', 'state.json'), { v: 1, app: 'cat_link', boot: 'b', t_mono: 1e9 + (which === 'up' ? 0 : ms), t_up: 1e9 + (which === 'mono' ? 0 : ms) }); };
    const read = () => new BoxIn({ app: 'cat_link', dir: at('cat-link'), name: 'state', ttl: 5000, mono: () => 1e9 + up, uptime: () => 1e9 + up, boot: () => 'b' }).read().state === 'ok';
    await each('Cat Link', 6000, box('both'), read);
    await each('Cat Link by the steady clock', 6000, box('mono'), read);
    await each('Cat Link by the uptime', 6000, box('up'), read);
    Object.keys(seen).forEach((k) => ok(seen[k] === '1000', '1 ' + k + ': fresh now, not when its file is as far ahead or behind as the limit, nor a year ahead', 'now, ahead, behind, a year ahead: ' + seen[k]));
    const w = Nav.routeOf(TURN, 5000000, {}), late = Nav.routeOf(Object.assign({ at: 5004000 }, TURN), 5000000, {});
    ok(w && late && late.age >= 4000, '1 a turn for the cameras 4 s ahead is as old as one 4 s behind', J([w && w.age, late && late.age]));
}

function names() {
    const dir = at('claims'), read = () => { const t = hr(), r = HudClaim.others(ME); return [r, hr() - t]; };
    put(path.join(dir, 'guest'), { held: true });
    ok(J(read()[0]) === '["guest"]', '2 an app with a name nobody knows: its claim is seen in a folder of a few names', J(read()[0]));
    for (let i = 0; i < 5000; i++) fs.writeFileSync(path.join(dir, 'x' + i), '{"held":true}');
    put(path.join(dir, 'redline'), { held: true }); put(path.join(dir, 'guest'), { held: true });
    const all = []; for (let i = 0; i < 20; i++) all.push(read());
    const got = all[0][0], worst = Math.max(...all.map((x) => x[1])), best = Math.min(...all.map((x) => x[1]));
    ok(got.indexOf('redline') >= 0, '2 beside 5,000 names: Redline\'s claim is seen', J(got.slice(0, 5)));
    ok(got.indexOf('guest') >= 0, '2 ... and the one of an app that held the HUD here before', J(got.slice(0, 5)));
    ok(best < 5 && got.length < 20, '2 ... in under 5 ms, and no other is taken', got.length + ' names, ' + best.toFixed(1) + ' to ' + worst.toFixed(1) + ' ms');
    put(path.join(dir, 'redline'), { held: false }); put(path.join(dir, 'guest'), { held: true }, YEAR);
    ok(!HudClaim.others(ME).length, '2 ... given back, or dated ahead: seen as that');
    put(path.join(dir, ME + '.standing'), { on: true });
    ok(HudClaim.standingOn('redline') === true && HudClaim.standingOn(ME) === false, '2 ... and Redline sees that we stand on the HUD');
    rm(dir); fs.mkdirSync(dir);
}

function redline() {
    const f = at('share', 'shift.json'), shift = { at: Date.now(), from: 3, to: 4, rpm: 6100, target: 6200, verdict: 'SPOT ON' };
    const point = (o) => { put(f, typeof o === 'string' ? o : Object.assign({ v: 1, t: Date.now() }, o)); const s = score(); return [s.shiftPoint(90).rpm, s.last ? s.last.verdict : null, s.cueLead === undefined ? (s.redline() || {}).leadMs : 0]; };
    const good = [point({ shiftNow: 6200, leadMs: 250, lastShift: shift }), point({ shiftNow: null, lastShift: null }), point({ shiftNow: 0, lastShift: Object.assign({}, shift, { from: '?', to: '?', verdict: 'COLD REV' }) })];
    ok(J(good) === J([[6200, 'SPOT ON', 250], [6700, null, null], [6700, 'COLD REV', null]]), '3 a file as Redline writes it is taken, also without a point now', J(good));
    const L = (o) => ({ shiftNow: 6200, lastShift: Object.assign({}, shift, o) }), raw = (s) => '{"v":1,"t":' + Date.now() + ',' + s + '}';
    const wrong = { 'a point of 1e300': { shiftNow: 1e300 }, 'of 1': { shiftNow: 1 }, 'of -6000': { shiftNow: -6000 }, 'past the scale': { shiftNow: 7001 }, 'an endless one': raw('"shiftNow":1e999'), 'a text for it': { shiftNow: '6200' },
        'an endless lead': raw('"shiftNow":6200,"leadMs":1e999'), 'a lead of an hour': { shiftNow: 6200, leadMs: 3600000 }, 'a verdict of 60 kB': L({ verdict: 'x'.repeat(60000) }), 'one letter too long': L({ verdict: 'COLD REVS' }),
        'a last shift of 1e300 rpm': L({ rpm: 1e300 }), 'an endless one ': raw('"shiftNow":6200,"lastShift":{"at":1e999,"rpm":6000,"verdict":"EARLY"}'), 'gears of a long text': L({ from: 'x'.repeat(200) }), 'a gear of 1e9': L({ to: 1e9 }), 'a list': '[1]', 'a text': '"x"' };
    const taken = Object.keys(wrong).map((k) => [k, point(wrong[k])]).filter((x) => J(x[1]) !== '[6700,null,null]');
    ok(!taken.length, '3 ' + Object.keys(wrong).length + ' files with a word that cannot be drawn: as if there were none', J(taken).slice(0, 600));
}

function claims() {
    const f = at('screen', 'hud.json'), memo = at('data', 'screen.json'), kept = () => { try { return JSON.parse(fs.readFileSync(memo, 'utf8')); } catch (e) { return null; } };
    const say = (claim, more) => put(f, typeof claim === 'string' && claim[0] === '{' ? claim : Object.assign({ on: true, claim, at: Date.now() }, more));
    const odd = [9e15, 8e15, -5, Date.now() + YEAR, Date.now() + 1000.5, '1796000000000', true, null, {}, '{"on":true,"claim":1e999}'], fell = [];
    odd.forEach((c) => {
        try { fs.unlinkSync(memo); } catch (e) { /* none */ }
        say(0); const x = screen(at('data')); x.beat(); say(c); x.beat();
        if (x.yielded || kept()) fell.push([c, x.yielded, kept()]);
    });
    ok(!fell.length, '4 ' + odd.length + ' claims that are no moment, or one still to come: nobody steps aside, nothing is kept', J(fell));
    say(0); const x = screen(at('data')); x.beat();
    say(Date.now() + YEAR); x.beat();
    const c = Date.now(); say(c); x.beat();
    ok(x.yielded === true, '4 a real claim after such a one: we step aside');
    ok(J(kept()) === J({ yielded: true, claim: c }), '4 ... kept with the claim it is for', J(kept()));
    ok(screen(at('data')).yielded === true, '4 ... and obeyed at the next start');
    [9e15, 1.5, -1, 'x', null].forEach((v) => { fs.writeFileSync(memo, J({ yielded: true, claim: v })); if (screen(at('data')).yielded) fell.push(v); });
    ok(!fell.length, '4 one kept for no moment is not obeyed at the next start', J(fell));
    fs.writeFileSync(memo, '{"yielded":true}'); say(Date.now());
    const old = screen(at('data')); old.beat();
    fs.writeFileSync(memo, '{"yielded":true}'); say(9e15);
    const old2 = screen(at('data')); old2.beat();
    ok(old.yielded === true && old2.yielded === false, '4 one kept by 0.45.3, with no claim said: obeyed, but not with such a claim still in the file', J([old.yielded, old2.yielded]));
    // the moment such a claim named comes: it is still none
    const real = Date.now, soon = real() + 60000;
    try {
        fs.unlinkSync(memo); say(0); const y = screen(at('data')); y.beat(); say(soon); y.beat();
        Date.now = () => soon + 1000; put(f, { on: true, claim: soon, at: soon }); y.beat();
        ok(y.yielded === false, '4 a claim dated ahead is not taken later either, when that moment is there');
    } finally { Date.now = real; }
}

(async () => {
    await times(); names(); redline(); claims();
    const head = fs.readFileSync(path.join(KIT, 'plain_file.js'), 'utf8').split('*/')[0];
    ok(/What does not hold: the FOLDER/.test(head) && /never followed/.test(head), '5 plain_file.js says what it does not hold: a folder swapped by the app that owns it');
    // the checks' own engine: a status read by a descriptor is answered at once, so the disk's time decides nothing there
    const f = at('status.json'), { readLater } = require(path.join(KIT, 'plain_file.js'));
    fs.writeFileSync(f, '{"a":1}');
    require(path.join(ROOT, 'tools', 'dash_engine.js'))(ROOT);
    let got = 'nothing yet', none = 'nothing yet';
    readLater(f, 100, (r) => { got = r.buf ? String(r.buf) : r.why; });
    readLater(at('no-such'), 100, (r) => { none = r.buf ? 'a file' : r.why; });
    ok(got === '{"a":1}' && none === 'none', '6 tools/dash_engine.js: a file read by open, fstat, read and close is there before the next line', J([got, none]));
    const body = await new Promise((done) => { let s = ''; fs.createReadStream(f, 'utf8').on('data', (d) => { s += d; }).on('end', () => done(s)).on('error', (e) => done(String(e))); });
    ok(body === '{"a":1}', '6 ... and a stream still reads as it did', body);
    console.log(n - bad + ' ok, ' + bad + ' failed');
    process.exit(bad ? 1 : 0);
})().catch((e) => { console.log('FAIL ' + (e && e.stack || e)); process.exit(1); });
