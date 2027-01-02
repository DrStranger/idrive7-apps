'use strict';
/**
 * report_bmw.js - the receiver's half of BMW CarData (server/CARDATA.md), a part of the reports module (report_web.js makes it beside
 * the papers and the uploads). The receiver stays offline: a helper container (server/cardata/main.js) talks to BMW and holds BMW's
 * tokens, which the receiver cannot even see; the two meet in files only.
 *
 *   const bmw = Bmw.make({ cfg, log, env, rs, store, text, newestCar, sent, dirs, ensureDirs });
 *   await bmw.view(car)             `bmw` of /ui/api/car and /api/app/v1/car (the shape: the top of car_health.js); null for another car
 *                                   than the one that drove last. Never rejects: any trouble reads «Модуль BMW ещё не отвечал»
 *   await bmw.values(car)           what state.json holds of that car, { <field>: { v, t } } (bmw_state.js cleanState), for the table of its state
 *                                   (report_health.js); null for another car or without a value. Never rejects
 *   await bmw.card(car)             the card of basic.json (car_card.js clean) as an object that stays the same while the file says the same, null for another car or without the file. Never rejects.
 *                                   Which car here is BMW's: whose(), below
 *   await bmw.holds()               why no message of ours may go now ('no_dir', 'bridge_off', 'no_chat'), or null
 *   await bmw.faults(car)           what the saved faults are, as GET /api/app/v1/faults has it (faults.js answer): by BMW and by the car itself. Never rejects
 *   await bmw.carOwn(car)           the same by the car itself alone, for a page whose block of BMW's has no list; null: the car never read it. Never rejects
 *   bmw.words(keys, typeOf)         what these codes mean, for the car (faults.js words)
 *   await bmw.memory(car)           what the table of the car's state must know of them (faults.js entriesOf), [] for another car or on any trouble. Never rejects
 *   bmw.html(b)                     the same as the old page's block «По данным BMW» (no script; every string escaped)
 *   await bmw.action(req, res, name)   POST /bmw/connect | disconnect | refresh: a 303 to /car?m=<code>, a counter in control.json
 *   await bmw.step()                at the end of a sweep: «Машина не закрыта», «Открыто: …», «Сервер потерял доступ к BMW». Never rejects
 *
 * Files (data/, as the receiver has it; server/CARDATA.md «The files»):
 *   cardata/out/status.json   the helper's: how the connection is, a pulse every 5 minutes. Read here, never written
 *   cardata/out/state.json    the helper's: the newest value of each field with BMW's own time. Read here, never written
 *   cardata/out/basic.json    the helper's: { v, at, next, car, card: ten values | null }, what BMW says of the car itself (CARDATA.md). Read here, never written
 *   cardata/in/control.json   ours: { v, at, connect_n, disconnect_n, refresh_n }, counters that only grow; the helper has in/ read-only.
 *                             Written at a button, through reports/tmp (the helper can write in data/cardata: no tmp of ours there)
 *   cardata/out/faults.json, reports/bmw_faults.json, tg/in/faults.json, tg/out/faults.json: the saved faults, lib/faults.js
 *   reports/bmw_car.json      ours: { v, mark, car }: which car here the one of basic.json is, once its odometer has proved it (whose())
 *   reports/bmw_said.json     ours: what Telegram was told last (bmw_state.js cleanSaid), written after the queue's file
 *
 * Nothing of BMW's is kept in memory between two looks: every view and every step reads the files anew, as another process's: the
 * folder must be a real folder, a link is never followed, only a plain file of at most 8 KiB (the state 16) is read, and then only what
 * bmw_state.js lets through. A file that is refused is said once in ten minutes (bmw_file), never on a page.
 *
 * The two warnings (bmw_state.js verdict): from the newest values, whichever way they came; only when a poll has seen the state at its
 * tenth minute or later; once per parking: the message's id is the odometer's reading, so a crash between the queue's file and the
 * ledger, a lost ledger or a second look can queue nothing twice. Never a place: none is asked of BMW.
 * Never logged: a value of the car, the key of a parking, BMW's code or link.
 */
const fsp = require('fs').promises;
const path = require('path');
const Config = require('./config');
const H = require('./http');
const S = require('./svg');
const X = require('./report_text');
const IO = require('./report_io');
const State = require('./bmw_state');
const Words = require('./bmw_text');
const Faults = require('./faults');
const Card = require('./car_card');

const MAX = { basic: 4096, status: 8192, state: 16384, control: 4096, said: 16384 };         // bytes read of each file
const CANNOT = /^(E[A-Z0-9]+|error)$/;          // report_io.js: the file may be there, it could not be read now
const FILE_LOG_MS = 10 * 60000;
const DAY = 86400000, MIN = 60000;
const NEAR_BACK = 300, NEAR_ON = 3000;         // km between BMW's odometer and the trips' for the same car: rounded, and driven without us
const MARK_RE = /^[0-9a-f]{16}$/;
const FITS = { connect: ['ready', 'lost'], disconnect: ['wait', 'on', 'lost'], refresh: ['on'] };      // the states a button works in
const esc = S.esc;
const isNum = (v) => typeof v === 'number' && isFinite(v);

function make(o) {
    const { cfg, log, rs, store, text } = o;
    const env = o.env || {};
    // each warning has its switch; a value that is neither stops the start with the variable's name, as every setting does
    const warn = {
        lock: Config.choice(env, 'RECV_BMW_WARN_LOCK', 'on', ['on', 'off']) === 'on',
        open: Config.choice(env, 'RECV_BMW_WARN_OPEN', 'on', ['on', 'off']) === 'on'
    };
    const series = String(env.RECV_BMW_SERIES || '').trim().toUpperCase();         // for the question about unknown codes (faults.js): all that goes out of the car
    if (series && !Faults.SERIES_RE.test(series)) throw Config.cfgError('RECV_BMW_SERIES must be a BMW series like F40 or G20, or empty');
    const W = Words.make({ shortTime: (ms) => text.shortTime(ms), domain: cfg.domain }), L = Words.LABEL;
    const inDir = path.join(rs.root, 'cardata', 'in'), outDir = path.join(rs.root, 'cardata', 'out'), saidFile = path.join(rs.rep, 'bmw_said.json'), carFile = path.join(rs.rep, 'bmw_car.json');
    const fileAt = new Map();                   // a file's name -> when its trouble was logged last
    const lastSaid = new Map();                 // a warning's kind -> its last log line

    /* ---------------- reading ---------------- */

    /** A file that cannot be used: one line in ten minutes a name. */
    function trouble(name, why) {
        const now = cfg.now(), was = fileAt.get(name);
        if (was !== undefined && now >= was && now - was < FILE_LOG_MS) return;
        fileAt.set(name, now);
        log.warn('bmw_file', { name, why });
    }

    /** A file of the helper's as parsed: { value, why } (report_io.js readJsonEx); why 'missing' too when it never made its folder. Never rejects. */
    async function readOut(name, max) {
        let st = null;
        try { st = await fsp.lstat(outDir); } catch (e) { return { value: null, why: e.code === 'ENOENT' || e.code === 'ENOTDIR' ? 'missing' : e.code || 'error' }; }
        if (!st.isDirectory()) return { value: null, why: 'link' };
        return IO.readJsonEx(path.join(outDir, name), max);
    }

    /** The helper's status, or null: it never answered, or its file cannot be used (said in the log, but for one that is not there). */
    async function readStatus(now) {
        const r = await readOut('status.json', MAX.status), st = r.why ? null : State.cleanStatus(r.value, now);
        if (r.why ? r.why !== 'missing' : st === null) trouble('status', r.why || 'refused');
        return st;
    }

    /**
     * The newest values: { F, cannot }. cannot: the file is there and could not be read now, so nothing may be decided from F. ran: the
     * helper has answered (its status is there): then a state that is missing is said too; before it ever ran there is nothing to say.
     */
    async function readState(now, ran) {
        const r = await readOut('state.json', MAX.state);
        if (r.why ? ran || r.why !== 'missing' : !State.fits(r.value)) trouble('state', r.why || 'refused');
        return { F: State.cleanState(r.why ? null : r.value, now), cannot: !!r.why && CANNOT.test(r.why) };
    }

    /** basic.json as parsed, or null. */
    async function readBasic() {
        const r = await readOut('basic.json', MAX.basic), v = r.value, fits = !r.why && v && v.v === 1 && typeof v.card === 'object' && !Array.isArray(v.card);
        if (r.why ? r.why !== 'missing' : !fits) trouble('basic', r.why || 'refused');
        return fits ? v : null;
    }

    /**
     * How well BMW's odometer (odo: { v, t }) fits a car's trips, at BMW's own time and not today: 3 near a trip of then, 2 it may have driven that without us,
     * 1 nothing to say, 0 it is another car's.
     */
    async function fitOf(car, odo) {
        const rows = (await rs.health(car)).rows, dots = [].concat(...rows.map((r) => [[r.start, r.odo0], [r.end, r.odo1]])).filter((d) => isNum(d[0]) && isNum(d[1])).sort((a, b) => a[0] - b[0]);
        const z = dots.find((d) => d[0] > odo.t), a = dots.filter((d) => d[0] <= odo.t).pop(), up = a ? odo.v - a[1] : null, on = z ? z[1] - odo.v : null;
        if ((a && up < -NEAR_BACK) || (z && on < -NEAR_BACK)) return 0;
        const near = (km) => (a && up <= km) || (z && on <= km);
        return near(NEAR_BACK) ? 3 : near(NEAR_ON) ? 2 : 1;
    }

    /**
     * Which car here BMW's is: { car: its id | null, known }. BMW names none, and who drove last says nothing of it. The odometer proves it once; that is kept beside the
     * mark that the helper gives the car, and holds when BMW is silent, late, or another car drives. It goes over to another only when that one fits a trip
     * and the kept one does not (the car was paired anew). One car alone is taken for BMW's until something speaks against it. known: false: no basic.json.
     */
    let linkWas = null;                         // bmw_car.json as last read or written: { mark, car }
    let whoseWas = { key: null, is: null };
    async function whose() {
        const b = await readBasic(), cars = await rs.cars();
        if (!b) return { car: null, known: false };
        const mark = typeof b.car === 'string' && MARK_RE.test(b.car) ? b.car : null, f = (await readState(cfg.now(), false)).F.f, odo = f.odo_km && isNum(f.odo_km.v) && isNum(f.odo_km.t) ? f.odo_km : null;
        const key = JSON.stringify([mark, odo, await Promise.all(cars.map(async (c) => [c, await rs.lookHealth(c)]))]);
        if (whoseWas.key === key) return whoseWas.is;
        if (linkWas === null) {
            const r = await IO.readJsonEx(carFile, MAX.control), v = r.value;
            if (r.why && r.why !== 'missing') trouble('bmw_car', r.why);
            linkWas = v && v.v === 1 && MARK_RE.test(v.mark) && typeof v.car === 'string' ? { mark: v.mark, car: v.car } : { mark: null, car: null };
        }
        const mine = mark !== null && linkWas.mark === mark && cars.indexOf(linkWas.car) >= 0 ? linkWas.car : null, fits = new Map();
        let sure = true;                        // (a history that cannot be read now says nothing, and what was decided without it is not kept)
        for (const c of odo && (mine === null || cars.length > 1) ? cars : []) { try { fits.set(c, await fitOf(c, odo)); } catch (e) { fits.set(c, 1); sure = false; } }
        const best = Math.max(0, ...fits.values()), firsts = cars.filter((c) => fits.get(c) === best);
        let car = mine;
        if (mine !== null) { if (best === 3 && fits.get(mine) < 3 && firsts.length === 1) car = firsts[0]; }
        else if (best >= 2) { const last = await o.newestCar(); car = firsts.length === 1 ? firsts[0] : firsts.indexOf(last) >= 0 ? last : null; }
        else if (cars.length === 1 && (!odo || best === 1)) car = cars[0];
        if (!sure) return { car, known: true };
        if (car !== null && car !== mine && mark !== null && best >= 2 && firsts.length === 1) {
            linkWas = { mark, car };
            // (not written: decided anew after the next start)
            try { await rs.write(carFile, { v: 1, mark, car }); } catch (e) { trouble('bmw_car', e.code || 'error'); }
        }
        whoseWas = { key, is: { car, known: true } };
        return whoseWas.is;
    }
    /** Is what the helper has of BMW said of this car? By whose(); while nothing tells, of the one that drove last, as before 0.45.0. */
    async function isIts(car) {
        const w = await whose();
        return typeof car === 'string' && car === (w.car === null ? await o.newestCar() : w.car);
    }

    /** What the car is by BMW. The same object for the same words: the table is kept by it. */
    let basicWas = { text: null, card: null };
    async function card(car) {
        try {
            if (typeof car !== 'string' || car !== (await whose()).car) return null;
            const v = await readBasic();
            if (!v || !v.card) return null;                                // (asked, and BMW had nothing to say)
            const c = Card.clean(v.card, new Date(cfg.now()).getUTCFullYear()), text = JSON.stringify(c);
            if (basicWas.text !== text) basicWas = { text, card: c };
            return basicWas.card;
        } catch (e) { trouble('basic', e.code || 'error'); return null; }
    }

    /** Our own control.json: the counters as they stand, each 0 without a usable file. */
    async function readControl() {
        if (!(await IO.realDir(inDir))) return State.cleanControl(null);
        const r = await IO.readJsonEx(path.join(inDir, 'control.json'), MAX.control);
        if (r.why && r.why !== 'missing') trouble('control', r.why);
        return State.cleanControl(r.value);
    }

    /** What Telegram was told, or null: the ledger is there and cannot be read now (then nothing is decided and it is never written over). */
    async function readSaid() {
        const r = await IO.readJsonEx(saidFile, MAX.said);
        if (r.why ? r.why !== 'missing' : !State.fits(r.value)) trouble('said', r.why || 'broken');
        return r.why && CANNOT.test(r.why) ? null : State.cleanSaid(r.value);
    }

    const faultList = Faults.make({
        cfg, log, rs, readOut, trouble, dirs: () => o.dirs(), series: series || null, car: o.carFaults || null, dtc: o.dtc || null,
        itsCar: async () => { const w = await whose(); return w.car === null ? o.newestCar() : w.car; }
    });

    /** Of a car's trips: the end of the latest one with a known clock (ms | null), and whether one is coming in right now. */
    function tripsOf(car, now) {
        let end = null, live = false;
        if (typeof car === 'string') {
            for (const v of store.list()) {
                if (v.car !== car) continue;
                if (v.timeKnown && isNum(v.end) && (end === null || v.end > end)) end = v.end;
                if (!v.final && isNum(v.received_last) && now - v.received_last <= State.LIVE) live = true;
            }
        }
        return { end, live };
    }

    /** The bridge says it is on and a chat is bound: there is someone to warn. */
    async function bound() {
        const st = await rs.readTgStatus();
        if (!st || st.on !== true) return false;
        const chat = await rs.readTgChat();
        return !!chat && chat.chat_id !== null && chat.chat_id !== undefined;
    }

    /* ---------------- the block ---------------- */

    const nothing = () => State.view({ S: null, F: State.cleanState(null, 0), C: State.cleanControl(null), now: cfg.now(), tripEnd: null, ymNow: 0, warn: { lock: warn.lock, open: warn.open, bound: false } }, W);

    async function view(car) {
        try {
            // (which of two cars BMW tells of: whose(), not who drove last)
            if (typeof car === 'string' && !(await isIts(car))) return null;
            const now = cfg.now(), st = await readStatus(now), F = (await readState(now, st !== null)).F, C = await readControl(), p = text.parts(now);
            const on = State.fresh(st, now) && st.state === 'on';
            const v = State.view({
                S: st, F, C, now, tripEnd: tripsOf(car, now).end, ymNow: p.y * 100 + p.mo,
                warn: { lock: warn.lock, open: warn.open, bound: on && await bound() }
            }, W);
            if (v.car) {
                v.faults = await listOf(v.car.faults, car, true);
                // the car has read its memory since BMW counted: the number is that of the list, or one that was cleared would go on being counted for days
                const n = F.f.dtc_n, was = Math.max(n ? n.t : 0, v.faults && v.faults.at || 0);
                if (v.faults && v.faults.car_at !== null && v.faults.car_at > was) v.car.faults = v.faults.items.length;
                v.car.faults_more = v.faults !== null && (v.faults.items.length + v.faults.gone.length > 0 || v.faults.car_at !== null);
                v.car.faults_care = Faults.careOf(v.faults);
                v.car.faults_part = deafOf(v.faults) > 0;
            }
            return v;
        } catch (e) {
            return nothing();
        }
    }

    async function values(car) {
        try {
            if (!(await isIts(car))) return null;
            const f = (await readState(cfg.now(), false)).F.f;
            return Object.keys(f).length ? f : null;
        } catch (e) {
            return null;
        }
    }

    /** The car that is asked for, else the one that drove last; before the first trip the only one that read its memory. */
    async function idOf(car) {
        if (typeof car === 'string') return car;
        const last = await o.newestCar(), told = last === null && o.carFaults ? await o.carFaults.cars() : [];
        return last === null && told.length === 1 ? told[0] : last;
    }

    /** The saved faults, or null: any trouble with them takes nothing else of the block along. its: with BMW's list. */
    async function listOf(n, car, its) {
        try {
            const id = await idOf(car);
            return await faultList.view(n, async () => o.done(id), id, its);
        } catch (e) { trouble('faults', e.code || 'error'); return null; }
    }

    async function memory(car) {
        try { return await faultList.entries(car, await isIts(car)); } catch (e) { trouble('faults', e.code || 'error'); return []; }
    }

    /** What the car itself read, where BMW's block has no room for it (BMW is not connected, or tells of another car); null: it never told. Never rejects. */
    async function carOwn(car) {
        try {
            const id = await idOf(car);
            return id !== null && o.carFaults && await o.carFaults.read(id) !== null ? await listOf(null, id, false) : null;
        } catch (e) { trouble('faults', e.code || 'error'); return null; }
    }

    async function faults(car) {
        const b = await view(car);
        return (b !== null && b.faults) || await carOwn(car) || (b === null ? Faults.none(null, Faults.OTHER_RU) : Faults.none(b.car ? b.car.faults : null, Faults.NONE_RU));
    }

    /** How many control units did not say what they remember, when the car read its memory. */
    const deafOf = (d) => (d && d.car_units ? d.car_units.refused + d.car_units.silent : 0);
    const figure = (v, dec, unit) => (isNum(v) ? X.num(v, dec) + ' ' + unit : '—');
    const whole = (v, unit) => (isNum(v) ? X.thousands(v) + ' ' + unit : '—');
    const when = (ms) => text.day(ms) + ' ' + text.hm(ms);
    const form = (name, label) => '<form method="post" action="/bmw/' + name + '"><button>' + esc(label) + '</button></form>';
    /** A note of the block: a warning stands out, the rest is a plain box. */
    const noteHtml = (n) => '<p class="' + (n.tone === 'warn' ? 'warn' : 'box') + '">' + esc([n.title, n.text].filter(Boolean).join('. ')) + '</p>';

    /** The car's figures as a table of two columns. */
    function figures(c) {
        // BMW's percent is not of the tank's litres (9 l and 23 % at one moment, of 50): with the litres known it only confuses
        const fuel = isNum(c.fuel_l) ? X.num(c.fuel_l, 0) + ' л' : figure(c.fuel_pct, 0, '%');
        const tyres = ['fl', 'fr', 'rl', 'rr'].map((w) => X.WHEEL_RU[w] + ' ' + X.num(c.tyres[w].bar, 1) + ' ' + L.target + ' ' + X.num(c.tyres[w].target, 1)).join(' · ');
        const service = c.service ? (c.service.late ? '<span class="warn">' + esc(c.service.text) + '</span>' : esc(c.service.text)) : '—';
        const row = (label, value) => '<tr><td>' + esc(label) + '</td><td>' + value + '</td></tr>';
        const hint = (words) => '<br><span class="muted">' + esc(words) + '</span>';
        return '<div class="wrap"><table>' + row(L.fuel, esc(fuel)) + row(L.range, esc(whole(c.range_km, 'км'))) + row(L.odo, esc(whole(c.odo_km, 'км'))) + row(L.volt, esc(figure(c.volt, 1, 'В'))) +
            row(L.tyres, esc(tyres) + hint(L.tyresHint)) + row(L.service, service) + row(L.faults, esc(isNum(c.faults) ? c.faults + (c.faults_part ? ', ' + L.faultsPartToo : '') : '—') + hint(L.faultsHint)) + '</table></div>';
    }

    /** The list behind «Сохранённых ошибок», folded: by control unit, what is gone below. */
    function faultsHtml(d) {
        const own = d.car_at !== null, newer = own && (d.at === null || d.car_at >= d.at);
        const row = (x) => {
            const wait = d.busy && x.wait, src = x.src.map((u) => '<a target="_blank" rel="noreferrer noopener" href="' + esc(u) + '">' + esc(new URL(u).hostname.replace(/^www\./, '')) + '</a>').join(', ');
            const sure = x.sure === null ? L.faultsNo : x.by === 'bmw' ? L.faultsBmw : L.faultsSure[x.sure] + (x.by === 'claude' ? ', ' + L.faultsClaude : '');
            const told = !own || x.last ? null : x.now === false ? L.faultsWas : x.now === true ? null : x.from !== 'bmw' && x.seen_car ? L.faultsSeen + text.day(x.seen_car) : L.faultsOnly;
            const small = [x.code, told, wait ? null : sure, x.back ? L.faultsBack + text.day(x.back) + (x.backs > 1 ? L.faultsTimes(x.backs) : '') : null, 'впервые увидели ' + text.day(x.first), x.last ? 'последний раз ' + text.day(x.last) : null].filter(Boolean).map(esc).concat(src || []).join(' · ');
            const marks = [x.now === true && !x.last ? L.faultsNow : null, x.care ? L.faultsCare[x.care] : null, x.fresh ? L.faultsNew : null].filter(Boolean).map((m) => ' <b>' + esc(m) + '</b>').join(' ·');
            return '<li>' + (x.title ? esc(x.title) : '<span class="muted">' + esc(wait ? L.faultsWait : x.text || L.faultsNo) + '</span>') + (x.title && x.text ? '<br>' + esc(x.text) : '') +
                marks + '<br><span class="muted">' + small + '</span></li>';
        };
        const units = (list) => {
            const by = new Map();
            list.forEach((x) => { by.set(x.unit, (by.get(x.unit) || []).concat(x)); });
            return Array.from(by.values(), (l) => '<p><b>' + esc(l[0].unit_name) + '</b>' + (l[0].unit_short ? ' <span class="muted">' + esc(l[0].unit_short) + '</span>' : '') + '</p><ul>' + l.map(row).join('') + '</ul>').join('');
        };
        const soon = d.items.filter((x) => x.care === 'soon').length, deaf = deafOf(d);
        // (the first of the names are these)
        const part = !deaf || !d.car_units.grave.length ? '' : ', ' + L.faultsMute(d.car_units.names.slice(0, d.car_units.grave.length));
        const theirs = d.at !== null && (!newer || d.items.some((x) => x.from === 'bmw')) ? L.faultsOld + when(d.at) : null, mine = own ? L.faultsCar + when(d.car_at) : null;
        const at = !own ? L.at + when(d.at) : (newer ? [mine, theirs] : [theirs, mine]).filter(Boolean).join('. ');
        const wiped = d.cleared ? '<p>' + esc(L.faultsWiped(text.day(d.cleared.at), d.cleared)) + '</p>' : '';
        return '<details><summary>' + esc(d.items.length ? L.faultsShow + (soon ? L.faultsSoon(soon) : '') + (deaf ? ', ' + L.faultsPartToo : '') + part : deaf ? L.faultsPart + part : L.faultsNone) + '</summary><p class="muted">' + esc(at) + '. ' + (d.items.length ? esc(L.faultsNote + (d.items.some((x) => x.now === true) ? ' ' + L.faultsNowNote : '')) : '') + '</p>' + wiped +
            (d.whole ? '' : '<p><b>' + esc(L.faultsCut(d.items.length, d.n)) + '</b></p>') + (deaf ? '<p>' + esc(L.faultsDeaf(deaf, d.car_units.names)) + '</p>' : '') + (own && !d.items.length && (deaf || d.whole) ? '<p>' + esc(deaf ? L.faultsHeard : L.faultsClear) + '</p>' : '') + units(d.items) +
            (d.busy || d.why ? '<p class="muted">' + esc(d.busy ? L.faultsBusy : d.why) + '</p>' : '') +
            (d.gone.length ? '<details><summary>' + esc((own ? L.faultsAway : L.faultsGone) + ': ' + d.gone.length) + '</summary>' + units(d.gone) + '</details>' : '') + '</details>';
    }

    /**
     * The old page's block. b: view()'s object, or null: nothing. BMW never set up: one quiet line under the block's name, no heading
     * (the page puts it last, and a page that only says «Сервер считает старые поездки» keeps no section).
     */
    function html(b) {
        if (!b) return '';
        if (!b.first) return '<p class="muted">' + esc(L.title) + (b.note ? '<br>' + esc([b.note.title, b.note.text].filter(Boolean).join('. ')) : '') + '</p>';
        let h = '<h2>' + esc(L.title) + '</h2>';
        const c = b.car;
        if (c && isNum(c.at)) h += '<p class="muted">' + esc(L.at + when(c.at)) + '</p>';
        if (b.note) h += noteHtml(b.note);
        if (b.code) {
            h += '<p>' + esc(L.code(b.code.left_min)) + ': <span class="code">' + esc(b.code.code) + '</span></p>' +
                (b.code.link ? '<p><a target="_blank" rel="noreferrer noopener" href="' + esc(b.code.link) + '">' + esc(L.open) + '</a></p>' : '');
        }
        if (c) {
            const head = c.tone === 'warn' ? '<b class="warn">⚠ ' + esc(c.head) + '</b>' : c.tone === 'ok' ? '<b>' + esc(c.head) + '</b>' : '<span class="muted">' + esc(c.head) + '</span>';
            h += '<div class="box">' + head + (c.sub ? '<br>' + (c.tone === 'dim' ? '<span class="muted">' + esc(c.sub) + '</span>' : esc(c.sub)) : '') + '</div>';
            if (c.old) h += noteHtml(c.old);
            h += figures(c);
            if (isNum(c.nums_at) && isNum(c.at) && Math.abs(c.nums_at - c.at) > 60 * MIN) h += '<p class="muted">' + esc(L.nums + text.shortTime(c.nums_at)) + '</p>';
        }
        if (c && c.faults_more) h += faultsHtml(b.faults);
        b.foot.forEach((line) => { h += '<p class="muted">' + esc(line) + '</p>'; });
        const buttons = [b.can.refresh ? form('refresh', L.refresh) : '', b.can.connect ? form('connect', L.connect) : '',
            !b.can.disconnect ? '' : b.state === 'wait' ? form('disconnect', L.cancel)
                : '<details><summary>' + esc(L.disconnect) + '</summary><p>' + esc(L.ask) + '</p>' + form('disconnect', L.yes) + '</details>'].filter(Boolean);
        return h + (buttons.length ? '<div>' + buttons.join(' ') + '</div>' : '');
    }

    /* ---------------- the buttons ---------------- */

    /**
     * POST /bmw/<name>: the first test that fails answers. A press is a counter one above what our own file and the helper's `applied`
     * say, so a lost or restored control.json never makes a number the helper has seen; none is written while another is not applied.
     */
    async function action(req, res, name) {
        const back = (m) => H.redirect(res, '/car?m=' + m);
        try {
            if (!(await o.ensureDirs()).rep) return back('norep');
            const now = cfg.now(), st = await readStatus(now);
            if (!State.fresh(st, now)) return back('bmw_down');
            const C = await readControl(), fits = Object.prototype.hasOwnProperty.call(FITS, name) ? FITS[name] : [];
            if (State.pend(st, C, true) !== null) return back('bmw_busy');
            const kept = name === 'disconnect' && st.state === 'off' && st.kept;       // no Client ID any more, but BMW's login is still there: forgotten here alone
            if (fits.indexOf(st.state) < 0 && !kept) return back(name === 'connect' && st.state === 'off' ? 'bmw_noid' : 'bmw_no');
            if (name === 'refresh') {
                if (st.api.rest > now) return back('bmw_limit');
                if (!(st.api.hand > 0)) return back('bmw_often');
                if (st.api.try !== null && now - st.api.try < 2 * MIN) return back('bmw_fresh');
            }
            const key = name + '_n', n = Math.max(C[key], st.applied[key]) + 1;
            const next = { v: 1, at: now, connect_n: C.connect_n, disconnect_n: C.disconnect_n, refresh_n: C.refresh_n };
            next[key] = n;
            try {
                if (n > State.N_MAX) throw Object.assign(new Error('the counter is at its end'), { code: 'counter' });
                await IO.ensureDir(inDir);
                await IO.writeJson(path.join(inDir, 'control.json'), next, rs.tmp);
            } catch (e) {
                log.warn('bmw_action', { kind: name, result: 'error', reason: e.code || 'error' });
                return back('bmw_nodir');
            }
            log.info('bmw_action', { kind: name, n, result: 'ok' });
            return back(name === 'disconnect' ? (kept ? 'bmw_forget' : st.state === 'wait' ? 'bmw_cancel' : 'bmw_disconnect') : 'bmw_' + name);
        } catch (e) {
            log.warn('bmw_action', { kind: name, result: 'error', reason: e.code || 'error' });
            return back('error');
        }
    }

    /* ---------------- Telegram ---------------- */

    /** One line a change: written only when the result, its reason or the parking differ from the last line of that kind (null: of no kind, the step itself). */
    function said(kind, result, why, key, reason) {
        const line = [result, why, key, reason].join('/');
        if (lastSaid.get(kind) === line) return;
        lastSaid.set(kind, line);
        log[result === 'error' ? 'warn' : 'info']('bmw_warn', Object.assign(kind ? { kind } : {}, { result }, why ? { why } : {}, reason ? { reason } : {}));
    }

    /** What keeps any message of ours back: the queue's folder, the bridge (off, or its pulse older than three), no chat. The message waits. */
    async function holds(now) {
        if (!o.dirs().tg) return 'no_dir';
        const st = await rs.readTgStatus();
        if (!st || st.on !== true || !(now - st.at <= State.STALE_MS)) return 'bridge_off';
        const chat = await rs.readTgChat();
        return !chat || chat.chat_id === null || chat.chat_id === undefined ? 'no_chat' : null;
    }

    /**
     * One message, once: tg/queue/bmw-<kind>-<key>.json unless it is there or the bridge has sent it, then the ledger. In that order: a
     * crash in between leaves the queue's file, which the next look finds; the other way round a message would be marked and never sent.
     */
    async function tell(kind, key, words, led, now, mark) {
        const hold = await holds(now);
        if (hold) return said(kind, 'skip', hold, key);
        const id = 'bmw-' + kind + '-' + key;
        const found = await rs.inQueue(id) || (await o.sent()).some((x) => x.id === id);
        if (!found) await rs.enqueue({ id, kind: 'bmw', text: words(), silent: false, created: now });
        mark();
        await rs.write(saidFile, Object.assign({ v: 1 }, led));
        return said(kind, found ? 'found' : 'queued', null, key);
    }

    /** tell(), with a failure said in the log under its kind: the next sweep looks again. */
    async function attempt(kind, key, words, led, now, mark) {
        try { await tell(kind, key, words, led, now, mark); } catch (e) { said(kind, 'error', null, key, e.code || 'error'); }
    }

    async function decide() {
        const now = cfg.now(), st = await readStatus(now);
        // a helper that is silent or not connected says nothing that could be acted on
        if (!State.fresh(st, now) || (st.state !== 'on' && st.state !== 'lost')) return;
        const led = await readSaid();
        if (led === null) return;
        if (st.state === 'lost') {
            // once per loss, and never two in a day, however the helper counts
            if (st.lost_n > led.lost_n && !(now - led.lost_at < DAY)) {
                await attempt('lost', String(st.lost_n), () => W.lostMessage(), led, now, () => { led.lost_n = st.lost_n; led.lost_at = now; });
            }
            return;
        }
        const r = await readState(now, true);
        if (r.cannot) return;
        const f = r.F.f, its = (await whose()).car, trips = tripsOf(its === null ? await o.newestCar() : its, now);
        // where it was seen shut last: written down once a parking, before the verdict that reads it
        const shut = { lock: State.shutAt('lock', f) || led.shut.lock, open: State.shutAt('open', f) || led.shut.open };
        if (shut.lock !== led.shut.lock || shut.open !== led.shut.open) {
            led.shut = shut;
            try { await rs.write(saidFile, Object.assign({ v: 1 }, led)); } catch (e) { trouble('said', e.code || 'error'); }
        }
        for (const kind of ['lock', 'open']) {
            const v = State.verdict(kind, { f, polled: r.F.polled, now, said: led, on: warn[kind], tripEnd: trips.end, live: trips.live });
            if (v === null) continue;
            if (v.why !== null) { said(kind, 'skip', v.why, v.key); continue; }
            await attempt(kind, v.key, () => (kind === 'lock' ? W.lockMessage(v.lock, v.at) : W.openMessage(v.parts, v.at)), led, now, () => {
                led[kind] = { key: v.key, at: now };
                led.sent[kind] = led.sent[kind].concat([now]).slice(-State.CAP);
            });
        }
    }

    async function step() {
        try { await decide(); } catch (e) { said(null, 'error', null, null, e.code || 'error'); }
        try { await faultList.step(); } catch (e) { trouble('faults', e.code || 'error'); }
    }

    return { view, values, card, faults, carOwn, words: (keys, typeOf) => faultList.words(keys, typeOf), faultsHtml, memory, holds: () => holds(cfg.now()), html, action, step };
}

module.exports = { make, MAX };
