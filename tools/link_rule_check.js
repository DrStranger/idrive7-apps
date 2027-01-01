#!/usr/bin/env node
'use strict';
/**
 * link_rule_check.js - the one rule of who begins (shared/link_desk.js may(), 0.46.0) over random lives of Cat Clusters and Cat Link, with everything that may go wrong:
 * the switches of the recording and of the cameras pressed in both apps, his two presses and «Взять», any single file or any of their folders refusing writes for 1 to 70 s
 * (alone, several, all), either app dying at any file operation, starts and restarts in the middle of every wait, hangs, sleeps, a restart of the head unit, the clock set.
 *
 *   node tools/link_rule_check.js [--lives=3000] [--real=600] [--seed=1] [--jobs=2]       --one=SEED [--kind=real] -v: one life with its steps
 *     LINK_TREE=<a tree with apps/cat_link and its tools/lib>: the real main.js of Cat Link beside our real desk, recorder, cameras and courier, in two processes; without such
 *     a tree only the stand-in (tools/link_stub.js) beside our real desk and the kit's real settings, in this process. ROOT=<tree>: our side from another tree.
 *
 * The judge (judge() below) is written apart from what it judges: it knows the rows and the moments at which each side works, his presses and the words on the pages, and
 * nothing of why. After every step:
 *   1  never two recorders, never two deciders of the cameras, never two carriers of the fault list (the last two: for more than 1.5 s, for one that wakes needs its next look)
 *   2  no role goes over without his press «Передать» that was taken in Cat Link, none comes back without his press; a refused press moves nothing, then or later
 *   3  nobody records on a drive, or nobody decides on the cameras, for more than 15 s, though he wants it: the main screen says so, and so does the page
 *   4  after the last trouble, both awake: within 30 s what he wants is done by one of them
 *   5  no page says for certain that no trips are recorded, or that nobody warns of cameras, for more than 3 s while somebody does (6.5 s while Cat Link cannot write its next word: the last one counts for 5)
 *      and while Cat Link records and says so itself, none says that it could, or that nothing is recorded
 *   6  his last press on a switch is what the page shows, and what holds, through a handover, a taking back and every restart in between
 *   7  once he has taken the recording back, Cat Link records nothing until he hands it over again: also when it was closed, hung or without room then, and he has switched the recording off here since
 * Half of the lives are with a Cat Link that does not say that its own switch is off (every one before the contract of round 6).
 * Node 20 and Node 8.16.2 (there: the stand-in).
 */
const fs = require('fs');
const os = require('os');
const path = require('path');
const ROLES = ['rec', 'cams', 'faults'];
/** His press on a switch as our pages have it: «Самописец» has none while the recording is given; the cameras' is camsDraw while they are drawn from there. */
function pressOn(d, k, v, put) {
    if (k === 'camsOn') put((d.drawn ? d.drawn() : d.given('cams')) ? 'camsDraw' : 'camsOn', v);
    else if (d.g.home.indexOf('rec') >= 0 && d.recPut && !d.work.rec) d.recPut(v); else if (!d.g.rec) put('recOn', v);
}
/** What the pages show of the two switches now; null: the page has none. */
function shownOf(d, get) {
    const cams = (d.drawn ? d.drawn() : d.given('cams')) ? get('camsDraw') !== false : get('camsOn') !== false;
    return { rec: d.g.rec ? null : d.g.home.indexOf('rec') >= 0 && !d.work.rec ? !d.g.still : get('recOn') === true, cams };
}
const fault = (o) => Object.assign(new Error(o.code), { code: o.code });
const writes = (flags) => !(flags === undefined || flags === 'r' || (typeof flags === 'number' && (flags & 3) === 0));

/* ---------------- inside a process of the real bench (NODE_OPTIONS -r): failing files, the clock set, the kit's way with settings.json ---------------- */
if (process.env.RULE_INJECT && require.main !== module) {
    const E = JSON.parse(process.env.BENCH || '{}'), Module = require('module'), raw = Object.assign({}, fs);
    let bad = [], off = 0, moved = false;
    const hit = (p) => { if (typeof p !== 'string') return; const b = bad.find((x) => new RegExp(x.re).test(p)); if (b) throw fault(b); };
    fs.openSync = function (p, flags) { if (writes(flags)) hit(p); return raw.openSync.apply(fs, arguments); };
    ['writeFileSync', 'renameSync', 'mkdirSync'].forEach((k) => { fs[k] = function (p, q) { hit(k === 'renameSync' ? q : p); return raw[k].apply(fs, arguments); }; });
    process.on('message', (m) => {
        const f = m && m.srv && m.srv.fail;
        bad = (f && f[E.name]) || []; off = (f && f.wall) || 0;
        if (!moved) { moved = true; const d = Date.now; Date.now = () => d() + off; }
    });
    const load = Module._load;
    Module._load = function (req, parent, main) {
        const x = load.apply(this, arguments);
        if (!/link_desk$/.test(req) || x.ruled) return x;
        class Ruled extends x {
            constructor(o) {
                const s = o.settings, file = path.join(E.data, 'settings.json');
                s.unsaved = false;
                let desk = null;
                const save = () => { try { fs.writeFileSync(file + '.tmp', JSON.stringify(s.v)); fs.renameSync(file + '.tmp', file); s.unsaved = false; } catch (e) { s.unsaved = true; } };
                const put = (k, v) => { s.v[k] = v; save(); s.fns.slice().forEach((fn) => fn(k, v)); };
                // (a press on our page comes as page:<the switch>)
                s.set = (k, v) => { if (k.indexOf('page:') === 0) pressOn(desk, k.slice(5), v, put); else put(k, v); };
                setInterval(() => { if (s.unsaved) save(); }, 30000);
                super(o);
                desk = this;
                // (as main.js has it)
                const st = global.setTimeout; global.setTimeout = (fn, ms, ...x) => st(() => { if (this.glance) this.glance(); fn(...x); }, ms);
            }
            view() { const v = super.view(); if (v) v.his = shownOf(this, (k) => this.settings.get(k)); return v; }
        }
        Ruled.ruled = true;
        require.cache[Module._resolveFilename(req, parent, main)].exports = Ruled;
        return Ruled;
    };
    return;
}

const ROOT = process.env.ROOT || path.join(__dirname, '..'), SHARED = path.join(ROOT, 'shared'), KIT = path.join(ROOT, 'kit', 'runtime');
const LINK = process.env.LINK_TREE || path.join(ROOT, '..', 'dash-link01');
const arg = (k, d) => { const a = process.argv.find((x) => x.indexOf('--' + k + '=') === 0); return a ? a.slice(k.length + 3) : d; };
const VERBOSE = process.argv.indexOf('-v') >= 0;
const rng = (seed) => { let a = seed >>> 0; return () => { a = (a + 0x6D2B79F5) >>> 0; let t = a; t = Math.imul(t ^ (t >>> 15), t | 1); t ^= t + Math.imul(t ^ (t >>> 7), t | 61); return ((t ^ (t >>> 14)) >>> 0) / 4294967296; }; };
const rmrf = (p) => { let st; try { st = fs.lstatSync(p); } catch (e) { return; } if (st.isDirectory()) { fs.readdirSync(p).forEach((n) => rmrf(path.join(p, n))); fs.rmdirSync(p); } else fs.unlinkSync(p); };
const resolve = require('module')._resolveFilename;
require('module')._resolveFilename = function (r, parent, a, b) { const m = /^\.\/kit\/(.+)$/.exec(r); return resolve.call(this, m && parent && parent.filename && parent.filename.indexOf(SHARED) === 0 ? path.join(KIT, m[1]) : r, parent, a, b); };
const PL = require(path.join(SHARED, 'page_link.js'));

/* ---------------- the judge ---------------- */
/**
 * One step: { t, ms, drives, safe (parked, no demo), calm (ms since the last trouble), sleepy: cc has just begun or woken, say: words known,
 *   cc: null (dead, hung) | { rows: [mono], works: { rec, cams, faults }, wants: { rec, cams } (his own switches), given: [roles], did: { give | back: null (done) | why not }, main: the main screen's word or null, page: its page's },
 *       says: what «Сервер» and «Самописец» say of who records while nothing of it is given, his: { rec, cams } as the pages show his switches (rec null: no switch), set: { recOn?, camsOn? } his presses on them in this step, dirty: something of it does not lie on the flash yet }
 *   told: Cat Link's own word, no older than 3 s, is that it records,   link: null | { rows, works, took: he took the offer now, seen: its word of the cameras lies there, warns: and says what it would warn of (compared: the driver sees it while ours waits) } }
 */
function Judge() {
    const since = {}, out = [], lasts = (k, on, t, ms) => { if (!on) { delete since[k]; return 0; } if (since[k] === undefined) since[k] = t - ms; return t - since[k]; };
    let may = false, back = false, gone = false, had = [], up = 0, maybe = false, said = false, both = null, before = '', dirty = false;
    const his = { rec: null, cams: null };
    return (s) => {
        out.length = 0;
        const c = s.cc, l = s.link;
        // (the two processes of the real bench live each step one after the other: the later one reads words of the other's whole step. What both write within one step is no proof)
        const a1 = c && l && c.rows.length && l.rows.length ? Math.max(Math.min.apply(null, c.rows), Math.min.apply(null, l.rows)) : 0, a2 = a1 ? Math.min(Math.max.apply(null, c.rows), Math.max.apply(null, l.rows)) : -1;
        if (!a1 || a2 < a1) both = null; else { if (both === null) both = a1; if (!s.turns || a2 - both >= s.ms) out.push('1 two recorders, for ' + Math.round(a2 - both) + ' ms'); }
        if (lasts('cams2', !!(c && l && c.works.cams && l.works.cams), s.t, s.ms) > 1500) out.push('1 two deciders of the cameras');
        if (lasts('faults2', !!(c && l && c.works.faults && l.works.faults), s.t, s.ms) > 1500) out.push('1 two carriers of the fault list');
        // (a press in a process that died in it: it may lie on the flash or not)
        if (s.lostPress === 'give') { may = true; maybe = true; } if (s.lostPress === 'back') { back = true; maybe = true; }
        if (c) {
            if (c.did.give === null) { may = true; back = false; } if (c.did.back === null) { back = true; may = maybe; }
            const came = c.given.filter((r) => had.indexOf(r) < 0), went = had.filter((r) => c.given.indexOf(r) < 0);
            if (came.length && !may) out.push('2 over without a press: ' + came);
            if (came.length && !s.safe && !s.started) out.push('2 over on the move or in a demo: ' + came);
            if (went.length && !back) out.push('2 back without a press: ' + went);
            if (went.indexOf('rec') >= 0) gone = true; else if (c.given.indexOf('rec') >= 0) gone = false;
            had = c.given;
            if (!had.length && back && !maybe) back = false;
        }
        up = c && !s.sleepy ? up + s.ms : 0;
        const over = (r) => !!c && c.given.indexOf(r) >= 0, wanted = (r) => over(r) || (!!c && c.wants[r]);
        const norec = lasts('norec', s.drives && !!c && wanted('rec') && !c.rows.length && !(l && l.rows.length), s.t, s.ms), nocam = lasts('nocam', !!c && wanted('cams') && !c.works.cams && !(l && (l.works.cams || l.warns)), s.t, s.ms);
        // (the rows of a step come before the page of that step: the words of the step before count as well)
        const told = !!c && !!c.main && !!c.page, quiet = !told && !said;
        said = told;
        if (c && up > 15000 && norec > 15000 && quiet) out.push('3 nobody records for ' + norec + ' ms, and ' + (c.main ? 'the page' : 'the main screen') + ' says nothing');
        if (c && up > 15000 && nocam > 15000 && quiet) out.push('3 nobody decides on the cameras for ' + nocam + ' ms, and nothing says so');
        // everything well for long: what he wants is done
        if (s.calm > 30000 && s.drives && norec > 20000 && c && !over('rec')) out.push('4 ours, all well, and nobody records for ' + norec + ' ms');
        if (s.calm > 30000 && nocam > 20000 && c && !over('cams')) out.push('4 ours, all well, and nobody decides on the cameras');
        // 5: what stands on the pages since the step before, and is not so
        // (Cat Link's last word counts for 5 s: while it cannot write another one, ours are as old)
        const words = c ? [c.main, c.page].join(' / ') : '', stood = (re) => re.test(words) && re.test(before), late = s.calm < 3000 ? 6500 : 3000;
        if (lasts('norecWord', stood(NO_TRIPS) && !!((c && c.rows.length) || (l && l.rows.length)), s.t, s.ms) > late) out.push('5 rows are written, and the pages say: ' + words);
        if (lasts('nocamWord', stood(NO_CAMS) && !!((c && c.works.cams) || (l && l.works.cams && l.seen)), s.t, s.ms) > late) out.push('5 somebody decides on the cameras, and the pages say: ' + words);
        before = words;
        if (lasts('canWord', !!c && NOBODY.test(c.says || '') && !!l && l.rows.length > 0 && s.told, s.t, s.ms) > late) out.push('5 Cat Link records and says so, and the pages say: ' + c.says);
        // 7: (after the last trouble it has a few seconds to hear our word)
        if (lasts('goesOn', gone && up > 5000 && !!l && l.rows.length > 0 && s.calm > 5000, s.t, s.ms) > 5000) out.push('7 he has taken the recording back, and Cat Link records all the same');
        // 6: his presses. (one in a process that died with it unwritten may hold or not: then what the next start shows counts)
        if (s.dead && (dirty || s.pressed)) his.rec = his.cams = null;
        if (c && c.his) {
            const set = c.set || {};
            if (c.listed) his.rec = his.cams = null;
            if (set.recOn !== undefined && c.his.rec !== null) his.rec = set.recOn; if (set.camsOn !== undefined) his.cams = set.camsOn;
            if (c.did.back === null && s.hadRec) his.rec = true;
            [['rec', 'the recording'], ['cams', 'the cameras']].forEach((x) => {
                const now = c.his[x[0]];
                if (now === null) return;
                if (his[x[0]] === null) his[x[0]] = now; else if (lasts('his' + x[0], now !== his[x[0]], s.t, s.ms) > 1500) out.push('6 he put the switch of ' + x[1] + ' ' + (his[x[0]] ? 'on' : 'off') + ', and it is ' + (now ? 'on' : 'off'));
            });
            dirty = c.dirty !== false;
        }
        return out.slice();
    };
}
const NO_TRIPS = /no trips recorded|the recording waits|does not record|recording is switched off/, NO_CAMS = /no camera warnings|warns of no cameras|cameras are switched off/, NOBODY = /can record the trips|Not recording/;
/** The words of the pages, from what the desk says of itself. */
function words(view, kget) {
    const given = (r) => !!view && (view.given.indexOf(r) >= 0 || (view.wait || {})[r] !== undefined), p = { link: { view: () => view, given }, kget, clock: null, ctx: { log: { warn() {} } } };
    p.link.drawn = () => given('cams');
    const main = PL.main ? PL.main(p) : null, x = view ? PL.lines(p, view) : null, y = PL.recLine(p), z = PL.camsLine ? PL.camsLine(p) : null;
    // (page_recorder.js recLine: no word of this page's, and the recording is off)
    const says = [x && !x.warn ? x.text + '. ' + x.note : null, y ? y.text : PL.recOn(p) ? null : 'Not recording'].filter((q) => q).join(' / ');
    return { main, says, page: [x && (x.warn || view.back) ? x.text : null, y && (y.warn || (view && view.back)) ? y.text : null, z && z.warn ? z.text : null].filter((q) => q).join(' / ') || null };
}

/* ---------------- what happens: the same for both kinds ---------------- */
const SHM = ['cat-clusters/', 'cat-clusters/[.]?state', 'cat-clusters/[.]?handover', 'cat-link/', 'cat-link/[.]?state', 'cat-link/[.]?cams'];
const FILES = ['/cc/', '/cc/[.]?given[.]json', '/cc/settings[.]json', '/link/', '/link/[.]?granted[.]json', '/link/[.]?handed[.]json'];
async function life(seed, real, verbose) {
    const R = rng(seed * 2654435761), pick = (a) => a[Math.floor(R() * a.length)], W = real ? new Real(R, seed) : new Stub(R, seed), judge = Judge(), trail = [], n = { steps: 0, drives: 0, gives: 0, takes: 0, backs: 0, over: 0, home: 0, kills: 0, faults: 0, silent: 0, switches: 0, waits: 0, rows: 0, linkRows: 0, refused: 0, sets: 0 };
    const say = (t) => { trail.push((W.t / 1000).toFixed(1) + ' ' + t); if (verbose) console.log(trail[trail.length - 1]); };
    const alone = R() < 0.3, fine = W.MS === 100 ? 5 : 1, total = (real ? 260 : 420) * fine, dead = { cc: 0, link: 0 }, hung = { cc: 0, link: 0 }, k = seed % 3 === 0 ? 0.6 : seed % 3 === 1 ? 1.3 : 2.2;
    let offer = 0, putOff = 0, heard = { at: -1e9, n: null, rec: false }, fails = [], driving = 0, rest = 10, calmAt = 0, moment = null, cc0 = -1e9, was = [], bad = [], first = { cc: false, link: false };
    const trouble = (t) => { calmAt = W.t; say(t); };
    await W.open(alone);
    const start = async (k) => { await W.start(k); dead[k] = 0; if (k === 'cc') { cc0 = W.t; first.cc = true; } trouble('start ' + k); };
    await start('link'); if (!alone) await start('cc'); else dead.cc = W.t + 8000 + R() * 20000;
    for (let i = 0; i < total && !bad.length; i++) {
        const x = R(), o = { press: {}, set: {}, die: {} };
        fails = fails.filter((f) => { if (f.till > W.t) return true; trouble('room again: ' + f.re); return false; });
        for (const k of ['cc', 'link']) { if (!W.up(k) && !dead[k]) dead[k] = W.t + R() * 9000; if (!W.up(k) && dead[k] && W.t >= dead[k]) await start(k); if (hung[k] && --hung[k] === 0) { W.freeze(k, false); trouble(k + ' wakes'); if (k === 'cc') cc0 = W.t; } }
        if (rest > 0 && --rest === 0) { driving = (30 + Math.floor(R() * 40)) * fine; n.drives++; say('drives'); } else if (driving > 0 && --driving === 0) { rest = (12 + Math.floor(R() * 40)) * fine; say('stands'); }
        // a few seeds are rough, the others have time to settle
        const q = x * k * fine;
        if (offer && W.t >= offer && W.up('link') && !hung.link) { o.press.link = 'take'; offer = 0; } else if (!driving && !moment && x > 1 - 0.06 / fine) o.press.cc = was.length ? 'back' : 'give'; else if (q < 0.05) o.press.cc = 'give'; else if (q < 0.08) o.press.link = pick(['take', 'take', 'take', 'yes']);
        else if (q < 0.13) o.press.cc = 'back';
        else if (q < 0.16) { const k = pick(['cc', 'link']), key = pick(['recOn', 'recOn', 'camsOn']); o.set[k] = { [(k === 'cc' && R() < 0.8 ? 'page:' : '') + key]: R() < 0.6 }; n.switches++; say(k + ' ' + JSON.stringify(o.set[k])); if (k === 'link') calmAt = W.t; }
        else if (q < 0.20) { const c = 1 + Math.floor(R() * (R() < 0.3 ? 3 : 1)), all = R() < 0.15 ? SHM.slice(0, 1).concat(['cat-link/']) : []; for (let j = 0; j < c; j++) all.push(pick(SHM.concat(FILES))); const till = W.t + 1000 + R() * 69000, code = pick(['ENOSPC', 'ENOSPC', 'EIO']); all.forEach((re) => fails.push({ re, code, till })); n.faults++; trouble('fails (' + code + '): ' + all); }
        else if (q < 0.215) { const k = pick(['cc', 'link']); if (W.up(k)) { await W.kill(k); n.kills++; trouble('kill ' + k); } }
        else if (q < 0.235) { const k = pick(['cc', 'link']); o.die[k] = 1 + Math.floor(R() * 12); }
        else if (q < 0.25) { const k = pick(['cc', 'link']); if (W.up(k) && !hung[k]) { hung[k] = (1 + Math.floor(R() * 50)) * fine; W.freeze(k, true); trouble(k + ' hangs'); } }
        else if (q < 0.258 && !driving) { W.sleep(600000 * (1 + R() * 60)); trouble('sleep'); }
        else if (q < 0.264 && !driving) { await W.reboot(); first = { cc: false, link: false }; dead.cc = W.t + R() * 12000; dead.link = W.t + R() * 12000; hung.cc = hung.link = 0; trouble('the head unit restarts'); }
        else if (q < 0.28) { W.wall += pick([-3600000, 3600000, 86400000, -3000, 1e9]); n.sets++; say('the clock is set'); }
        else if (q < 0.295 && !real && !driving) { moment = moment ? null : pick(['demo', 'trial', 'notP']); say('moment ' + moment); calmAt = W.t; }
        // (now and then he takes it back while Cat Link is closed or hung, or its flash takes nothing, and soon after switches the recording off here)
        if (o.press.cc === 'back' && !driving && was.indexOf('rec') >= 0 && R() < 0.4) {
            const way = pick(['kill', 'hang', 'flash']);
            if (way === 'kill' && W.up('link')) { await W.kill('link'); n.kills++; dead.link = W.t + 2000 + R() * 40000; trouble('kill link'); } else if (way === 'hang' && W.up('link') && !hung.link) { hung.link = (3 + Math.floor(R() * 40)) * fine; W.freeze('link', true); trouble('link hangs'); }
            else if (way === 'flash') { fails.push({ re: '/link/[.]?granted[.]json', code: 'ENOSPC', till: W.t + 2000 + R() * 30000 }); n.faults++; trouble('fails: granted.json'); }
            putOff = W.t + 1000 + R() * 25000;
        }
        if (putOff && W.t >= putOff && !o.press.cc && !o.set.cc && W.up('cc') && !hung.cc) { putOff = 0; if (was.indexOf('rec') < 0) { o.set.cc = { 'page:recOn': false }; n.switches++; n.putOff = (n.putOff || 0) + 1; say('cc ' + JSON.stringify(o.set.cc)); } }
        if (driving) moment = null;
        const hadRec = was.indexOf('rec') >= 0, s = await W.step(Object.assign(o, { driving: driving > 0, moment: driving ? 'moving' : moment, fails, first: R() < 0.5 ? 'cc' : 'link' }));
        n.steps++;
        for (const k of ['cc', 'link']) if (o.die[k] && !W.up(k)) { n.kills++; trouble(k + ' died in a write'); }
        if (o.press.cc) { const r = s.cc ? s.cc.did[o.press.cc] : 'dead'; say(o.press.cc + ': ' + r); if (r === null) n[o.press.cc + 's']++; else n.refused++; if (r === null && o.press.cc === 'give' && R() < 0.8) offer = W.t + 1000 + R() * 8000; calmAt = W.t; if (!s.cc && !hung.cc) s.lostPress = o.press.cc; }
        if (o.press.link === 'take' && s.link && s.link.took) { n.takes++; say('taken'); }
        // (what Cat Link says of itself, as it lies there: one that cannot write its word may be anything)
        let word = null; try { word = JSON.parse(fs.readFileSync(path.join(W.shm || W.b.shm, 'cat-link', 'state.json'), 'utf8')); } catch (e) { word = null; }
        if (!word) heard = { at: -1e9, n: null, rec: false }; else if (word.t_mono !== heard.n) heard = { at: W.t, n: word.t_mono, rec: !!(word.holds && word.holds.rec) };
        Object.assign(s, { told: heard.rec && W.t - heard.at < 3000, t: W.t, ms: W.MS, hadRec, dead: !W.up('cc'), pressed: !!(o.press.cc || o.set.cc), turns: real, drives: driving > 0, safe: !driving && !moment, calm: fails.length || hung.cc || hung.link || !W.up('cc') || !W.up('link') ? 0 : W.t - calmAt, sleepy: W.t - cc0 < 1000, started: first.cc });
        if (s.cc) { first.cc = false; if (s.cc.given.length > was.length) { n.over++; say('over: ' + s.cc.given); } else if (s.cc.given.length < was.length) { n.home++; say('home'); } was = s.cc.given; if (s.cc.main) n.silent++; if (s.cc.view && s.cc.view.back) n.waits++; n.rows += s.cc.rows.length; }
        if (s.link) n.linkRows += s.link.rows.length;
        bad = judge(s).concat(s.threw || []);
        if (verbose) console.log('    ', (W.t / 1000).toFixed(1), JSON.stringify(s.cc), '\n          ', JSON.stringify(s.link), W.shm || W.b ? ['cat-clusters', 'cat-link'].map((d) => { try { return fs.readdirSync(path.join(W.shm || W.b.shm, d)).join() + ' ' + JSON.stringify(JSON.parse(fs.readFileSync(path.join(W.shm || W.b.shm, d, 'state.json'), 'utf8'))[d === 'cat-link' ? 'holds' : 'has']); } catch (e) { return e.code; } }).join(' | ') : '');
    }
    await W.end();
    return { seed, bad, n, trail, real };
}

/* ---------------- the stand-in: one process, our real desk and the kit's settings ---------------- */
let dying = null;
class Stub {
    constructor(R, seed) {
        this.tells = seed % 2 === 0;
        this.MS = 500; this.t = 0; this.wall = 0; this.dir = fs.mkdtempSync(path.join(os.tmpdir(), 'linkrule-')); this.shm = path.join(this.dir, 'shm');
        ['shm', 'cc', 'link'].forEach((d) => fs.mkdirSync(path.join(this.dir, d)));
        this.c = { mono: 1e6, up: 1e6, boot: 'b1' }; this.boots = 1; this.p = {}; this.fz = {};
        this.Desk = require(path.join(SHARED, 'link_desk.js')); this.Link = require('./link_stub');
        this.Settings = (() => { const text = fs.readFileSync(path.join(KIT, 'mgu.js'), 'utf8'); return (dir, later) => { const { Settings } = new Function('fs', 'path', 'DATA_DIR', 'log', 'setTimeout', /class Settings[\s\S]*?\n}\n/.exec(text)[0] + '\nreturn { Settings };')(fs, path, dir, { info() {}, warn() {}, error() {} }, later); return new Settings([{ key: 'recOn', default: true }, { key: 'camsOn', default: true }]); }; })();
    }
    async open(alone) { this.alone = alone; if (alone) { fs.writeFileSync(path.join(this.dir, 'cc', 'settings.json'), JSON.stringify({ recOn: false, camsOn: true })); this.yes = true; } }
    up(k) { return !!this.p[k]; }
    clocks() { const c = this.c; return { mono: () => c.mono, uptime: () => c.up, boot: () => c.boot, now: () => Date.UTC(2027, 0, 1) + this.t + this.wall, base: this.shm, timers: false }; }
    async start(k) {
        this.fz[k] = false;
        const o = Object.assign({ dataDir: path.join(this.dir, k) }, this.clocks());
        this.run(k, 0, () => {
            if (k === 'link') {
                const l = new this.Link(o); l.asks = { rec: true, cams: true, faults: true }; l.more.noshadow = true; l.take = false; l.tell = this.tells; l.always = false;
                this.p.link = { l };
                return;
            }
            const timers = [], a = { timers, job: false };
            a.settings = this.Settings(o.dataDir, (fn, ms) => { const x = { at: this.c.mono + ms, fn, unref() {} }; timers.push(x); return x; });
            a.d = new this.Desk(Object.assign({ version: '0', log: null, settings: a.settings }, o)).open();
            const own = { roles() {}, status: () => ({ cam: null, sec: null }) };
            a.show = { cams: own, own, source(x) { this.cams = x; } };
            a.d.start({ recorder: { get carId() { return 'c'; }, roles() {} }, cams: own, show: a.show, faults: () => ({ busy: false, start() { a.job = true; }, stop() { a.job = false; }, leave() {} }),
                trip: () => !!a.trip, moment: () => this.moment, quiet: () => false, running: () => !!a.drives, fesAge: () => 0, speed: () => (a.drives ? 50 : 0) });
            a.next = this.c.mono + 1000;
            this.p.cc = a;
        });
    }
    /** fn in the life of k; at the n-th file operation it dies, and nothing of it reaches the disk any more. */
    run(k, n, fn) {
        dying = { k, left: n, dead: false, fails: this.fails || [] };
        let r = null;
        try { r = fn(); } catch (e) { if (!dying.dead) { dying = null; throw e; } }
        const dead = dying.dead;
        dying = null;
        if (dead) { delete this.p[k]; return null; }
        return r;
    }
    async kill(k) { delete this.p[k]; }
    freeze(k, on) { this.fz[k] = on; }
    sleep(ms) { this.c.up += ms; }
    async reboot() { this.p = {}; rmrf(this.shm); fs.mkdirSync(this.shm); this.c.boot = 'b' + (++this.boots); this.c.mono = 1e6 + this.boots * 1000; this.c.up = this.c.mono; }
    async step(o) {
        this.t += this.MS; this.c.mono += this.MS; this.c.up += this.MS; this.moment = o.moment; this.fails = o.fails;
        const out = { cc: null, link: null, threw: [] };
        for (const k of o.first === 'cc' ? ['cc', 'link'] : ['link', 'cc']) {
            if (!this.p[k] || this.fz[k]) continue;
            try { out[k] = this.run(k, o.die[k] || 0, () => (k === 'cc' ? this._cc(this.p.cc, o) : this._link(this.p.link.l, o))); } catch (e) { out.threw.push(k + ' threw: ' + (e && e.stack || e)); }
        }
        return out;
    }
    _cc(a, o) {
        const d = a.d, m = this.c.mono, did = {};
        a.timers.splice(0).forEach((x) => { if (x.at <= m) x.fn(); else a.timers.push(x); });
        const set = o.set.cc || {}, his = {}, put = (k, v) => a.settings.set(k, v), get = (k) => a.settings.get(k); a.drives = o.driving;
        Object.keys(set).forEach((k) => {
            if (k.indexOf('page:') === 0) { his[k.slice(5)] = set[k]; pressOn(d, k.slice(5), set[k], put); return; }
            // (BMW's own list has both rows always: of a part that is given, or comes back, they move nothing)
            if (k === 'recOn' ? !d.g.rec && (d.g.home.indexOf('rec') < 0 || d.work.rec) : !(d.drawn ? d.drawn() : d.given('cams'))) his[k] = set[k];
            put(k, set[k]);
        });
        // (a row, then the desk's look, which comes once a second: the worse order)
        const on = () => a.settings.get('recOn') === true && !d.given('rec'), rows = [];
        if (d.glance) d.glance();
        a.trip = on() && o.driving; if (a.trip) rows.push(m + 0.1);
        if (o.press.cc) did[o.press.cc] = d[o.press.cc]();
        if (m >= a.next) { d.tick(); a.next = m + 1000; }
        const v = d.view(), w = words(v, (k) => a.settings.get(k)), home = (d.g.home || []), cams = a.settings.get('camsOn') !== false && !d.given('cams');
        return { rows, works: { rec: on(), cams: cams && a.show.cams === a.show.own, faults: a.job }, wants: { rec: a.settings.get('recOn') === true || (home.indexOf('rec') >= 0 && d.g.still !== true), cams: a.settings.get('camsOn') !== false || home.indexOf('cams') >= 0 },
            given: ROLES.filter((r) => d.g[r]), did, main: w.main, page: w.page, says: w.says, view: v, his: shownOf(d, get), set: his, dirty: a.settings.unsaved === true || d.owes !== null };
    }
    _link(l, o) {
        const set = o.set.link || {}; if (set.recOn !== undefined) l.on.rec = set.recOn; if (set.camsOn !== undefined) l.on.cams = set.camsOn;
        const had = l.granted.hand;
        l.take = o.press.link === 'take'; l.driving = o.driving;
        // (alone: he says yes, and nobody of Cat Clusters is there)
        if ((this.yes || o.press.link === 'yes') && this.alone && !fs.existsSync(path.join(this.shm, 'cat-clusters'))) { this.yes = false; l.grant('rec'); }
        const s = l.step();
        return { rows: s.rec ? [this.c.mono + 0.1] : [], works: { rec: s.rec, cams: !!s.holds.cams && l.on.cams, faults: !!s.holds.faults }, took: l.granted.hand !== had, seen: l.seen, warns: l.seen && l.on.cams };
    }
    async end() { this.p = {}; rmrf(this.dir); }
}
/** The disk of the stand-in's world: files that fail, a death at the n-th operation. */
function disk() {
    const real = Object.assign({}, fs), op = (p, w) => {
        if (!dying) return;
        if (dying.dead) throw fault({ code: 'DEAD' });
        if (dying.left > 0 && --dying.left === 0) { dying.dead = true; throw fault({ code: 'DEAD' }); }
        const f = w && typeof p === 'string' ? dying.fails.find((x) => new RegExp(x.re).test(p)) : null;
        if (f) throw fault(f);
    };
    fs.openSync = function (p, flags) { op(p, writes(flags)); return real.openSync.apply(fs, arguments); };
    fs.writeFileSync = function (p) { if (typeof p === 'string') op(p, true); return real.writeFileSync.apply(fs, arguments); };
    fs.renameSync = function (p, q) { op(q, true); return real.renameSync.apply(fs, arguments); };
    ['writeSync', 'fsyncSync', 'unlinkSync', 'mkdirSync'].forEach((k) => { fs[k] = function (p) { op(p, k === 'mkdirSync'); return real[k].apply(fs, arguments); }; });
}

/* ---------------- the real Cat Link, by its own bench ---------------- */
class Real {
    constructor(R, seed) {
        const MS = seed % 5 === 0 ? 100 : 500;
        const Bench = require(path.join(LINK, 'tools', 'lib', 'cat_link_bench.js'));
        this.W = require(path.join(LINK, 'tools', 'lib', 'cat_link_world.js'));
        this.b = new Bench({ root: ROOT, linkRoot: LINK }); this.MS = MS; this.wall = 0; this.k = null; this.i = 0;
        this.b.cameras(); this.b.memory(120); this.b.srv.net = true;
    }
    get t() { return this.b.t; }
    async open(alone) { this.alone = alone; this.b.store(alone ? [{ id: 'cat_link', installed: '0.1.0' }] : [{ id: 'cat_link', installed: '0.1.0' }, { id: 'cat_clusters', installed: '0.46.0' }]); this.values = { recOn: !alone, camsOn: true }; if (alone) this.yes = true; }
    up(k) { return !!this.b.p[k]; }
    // (Cat Link knows the Store's list for up to ten minutes: one that was installed after it is seen at its next start; that window is Cat Link's own, docs/DEVELOPING.md)
    async start(k) { if (k === 'cc') { this.b.store([{ id: 'cat_link', installed: '0.1.0' }, { id: 'cat_clusters', installed: '0.46.0' }]); await this.b.start('desk', this.values); if (this.alone && !this.there) { this.there = true; if (this.up('link')) { await this.b.kill('link'); await this.b.start('link', undefined, LINK); } } } else await this.b.start('link', undefined, LINK); }
    kill(k) { return this.b.kill(k); }
    freeze(k, on) { this.b.freeze(k, on); }
    sleep(ms) { this.b.sleep(ms); }
    async reboot() { await this.b.reboot(); }
    async step(o) {
        const b = this.b, W = this.W;
        if (o.driving) this.k = this.k === null ? 260 : 260 + (this.k - 260 + this.MS / 100) % 890; else this.k = null;
        b.srv.fail = { wall: this.wall, cc: o.fails.map((f) => ({ re: f.re, code: f.code })), link: o.fails.map((f) => ({ re: f.re, code: f.code })) };
        const press = Object.assign({}, o.press), set = Object.assign({}, o.set);
        if (this.yes && !press.link && !b.fz.link && this.up('link') && !this.up('cc') && b.t > 4000) press.link = 'yes';
        if (press.link === 'yes' && !this.alone) delete press.link;
        // (given: the page's switch of the cameras is camsDraw's; beside it BMW's own list still has the other)
        if (this.code && !press.link && this.up('link') && !b.fz.link) { press.link = 'code'; this.code = false; }
        const s = await b.step({ k: this.k === null ? 1480 + (this.i++ % 30) : this.k, ms: this.MS, press, set, die: o.die, first: o.first }), out = { cc: null, link: null, threw: [] };
        ['cc', 'link'].forEach((n) => { if (s[n] && s[n].thrown.length) out.threw.push(n + ' threw: ' + s[n].thrown[0]); });
        if (s.link) {
            if (press.link === 'yes' && s.link.press === true) this.yes = false;
            if (s.link.up && s.link.up.code && !s.link.up.paired) b.asks.filter((a) => a.pair && a.app === 'link').forEach((a) => { if (b.srv.keys.indexOf(a.pair.key_sha256) < 0) b.srv.keys.push(a.pair.key_sha256); });
            if (press.link === 'take' && s.link.press === null) this.code = true;
            const c = s.link.cams;
            out.link = { rows: s.link.rows, works: { rec: s.link.on, cams: !!c && c.mode === 'held' && c.why !== 'off', faults: !!c && c.faults }, took: press.link === 'take' && s.link.press === null, seen: false };
        }
        if (s.cc) {
            const v = s.cc.view, w = words(v, (k) => (k === 'recOn' ? s.cc.on : undefined)), did = {}, wait = (v && v.wait) || {}, c = s.cc.cams || {};
            if (press.cc) did[press.cc] = s.cc.press;
            out.cc = { rows: s.cc.rows, works: { rec: s.cc.on, cams: c.src === 'own' && c.on && !c.given, faults: s.cc.given.indexOf('faults') < 0 && !wait.faults && !(v && v.lost) }, wants: { rec: s.cc.on || (wait.rec !== undefined && !(v && v.still)), cams: (c.on && !c.given) || wait.cams !== undefined }, given: s.cc.given, did, main: w.main, page: w.page, says: w.says, view: v, his: (v && v.his) || null, set: {}, listed: false };
            Object.keys(o.set.cc || {}).forEach((x) => { if (x.indexOf('page:') === 0) out.cc.set[x.slice(5)] = o.set.cc[x]; else out.cc.listed = true; });
        }
        return out;
    }
    async end() { this.b.end(); }
}

/* ---------------- all of them ---------------- */
async function main() {
    const one = arg('one', null), seed = Number(arg('seed', 1)), jobs = Number(arg('jobs', 2)), real = fs.existsSync(path.join(LINK, 'tools', 'lib', 'cat_link_bench.js')) && fs.existsSync(path.join(LINK, 'apps', 'cat_link', 'main.js')) && arg('real', '600') !== '0';
    process.env.LINK_SHARED = SHARED;
    let failed = 0;
    const report = (rs, what) => {
        const bad = rs.filter((r) => r.bad.length), sum = {}; rs.forEach((r) => Object.keys(r.n).forEach((k) => { sum[k] = (sum[k] || 0) + r.n[k]; }));
        bad.slice(0, 6).forEach((r) => console.log('     life ' + r.seed + ': ' + r.bad.join('; ').slice(0, 500) + '\n       ' + r.trail.slice(-14).join('\n       ')));
        const kinds = {}; bad.forEach((r) => { const k = r.bad[0].replace(/[\d.]+ ms/, 'N ms').slice(0, 70); kinds[k] = (kinds[k] || 0) + 1; });
        const lived = one !== null || rs.length < 100 || (sum.over > rs.length / 15 && sum.home > rs.length / 25 && sum.silent > rs.length && sum.kills > rs.length && sum.switches > rs.length && sum.waits > rs.length / 2);
        console.log((bad.length ? 'FAIL ' : 'ok   ') + rs.length + ' lives with ' + what + ': ' + bad.length + ' with a failure' + (bad.length ? ' ' + JSON.stringify(kinds) : ''));
        console.log((lived ? 'ok   ' : 'FAIL ') + 'they were lives: ' + JSON.stringify(sum));
        failed += (bad.length ? 1 : 0) + (lived ? 0 : 1);
    };
    const kindReal = arg('kind', '') === 'real';
    if (one === null || !kindReal) {
        disk();
        const rs = [];
        if (one !== null) rs.push(await life(Number(one), false, VERBOSE)); else for (let i = 0; i < Number(arg('lives', 3000)); i++) rs.push(await life(seed + i, false, false));
        report(rs, 'the stand-in for Cat Link');
    }
    if (real && (one === null || kindReal)) {
        process.env.RULE_INJECT = '1'; process.env.NODE_OPTIONS = '-r ' + __filename;
        const list = one !== null ? [Number(one)] : Array.from({ length: Number(arg('real', 600)) }, (_, i) => seed + i), rs = [];
        await Promise.all(Array.from({ length: one !== null ? 1 : jobs }, async () => { for (;;) { const s = list.shift(); if (s === undefined) return; rs.push(await life(s, true, VERBOSE)); } }));
        report(rs, 'the real Cat Link (' + path.basename(LINK) + ')');
    } else if (one === null) console.log('     (no tree of the real Cat Link here: the stand-in alone)');
    console.log(failed + ' failed');
    process.exit(failed ? 1 : 0);
}
main().catch((e) => { console.log('FAIL ' + (e && e.stack || e) + '\n1 failed'); process.exit(1); });
