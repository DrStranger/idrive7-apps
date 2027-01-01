'use strict';
/**
 * page_recorder.js - More > Recorder («Самописец», Cat Clusters 0.29.0): the trip recorder's tile and its view.
 * Views as in page_views.js ({ title, hint, draw, open, leave, shown }); page.js loads this file with care (a broken
 * file never stops the page: its tile then says "did not start").
 *
 *   tiles(p)       More's 10th tile, after Demo: its value line is the first that applies of: no recorder, off,
 *                  cannot write, recording, no server, all sent (when), waiting for the car (0.36: the recording's
 *                  state only; the server's problems are «Сервер»'s tile, page_server.js)
 *   VIEWS.rec      the view: left RECORDING (the switch "Record trips", the state, what the flash holds, warnings),
 *                  right SENDING (the row «Сервер ›» with «Сервер»'s line: it opens «Сервер», the upload's state,
 *                  "Send now"), "Erase all"
 *   VIEWS.server   page_server.js's view «Сервер» (0.36: the address, the pairing code, «Подключить заново» and
 *                  «Отключить» moved there), merged here so that page.js, which merges this file's views, opens it
 *   devLine(p)     one line for the developer mode's «Общее» (English; never the key, the host or a position), with
 *                  the GPS watch breaker's state (view().watch: 'hung' now, or 'skipped' after a hang last run)
 *
 * What it reads: p.rec.view() (shared/recorder.js view(): { on, autoStart, rec, why, full, trip, gps, store, up }),
 * the kit store's "recOn" (p.kget / p.kset: it belongs to neither engine) and the engines' own speed (hud.js _moving(),
 * 3 km/h). What it calls: sendNow(), wipe() (0.36: setHost, forget, reconnect and pageOpen are «Сервер»'s,
 * page_server.js). The view never changes what view() returns (it may be frozen) and writes nothing to disk itself.
 * Every recorder call is guarded: a throw or a rejection is logged once and the page goes on.
 * Plain Node 8 (the car's 8.16.2).
 */
const PT = require('./page_text');
const S = require('./page_style');
const { when } = require('./when');
const PL = require('./page_link');
// «Сервер» (0.36), loaded with care: a broken file leaves «Самописец» as it is, with no row to open it
let SV = null;
try { SV = require('./page_server'); } catch (e) { SV = null; }

const L = PT.L;
const X = S.X, X1 = S.X1, BW = S.BW;            // the body
const CW = (BW - 24) / 2, XR = X + CW + 24;      // two columns, as "Car and units"
const C = S.C;
const MB = 1048576;
const BTN_Y = 484;                               // the buttons' row (as the developer view's)
// up.state: the states in which "Send now" can't do anything
const NO_SEND = ['none', 'noserver', 'offline', 'hotspot', 'notrouted', 'clock', 'pairing', 'refused'];

/* ---------------- the recorder, guarded ---------------- */
/** A call's failure is logged once per method and kind (never the arguments: the typed address stays out of the log). */
function oops(p, what, e) {
    const seen = p._recOops || (p._recOops = {});
    const key = what + ':' + (e && e.name || typeof e);
    if (seen[key]) return;
    seen[key] = true;
    try { p.ctx.log.warn('page: recorder ' + what + ': ' + (e && e.message || e)); } catch (x) { /* no log */ }
}
/** rec[name](...args), or undefined when there is no recorder, no such method, or it throws. */
function call(p, name) {
    const r = p.rec;
    if (!r || typeof r[name] !== 'function') return undefined;
    try { return r[name].apply(r, Array.prototype.slice.call(arguments, 2)); } catch (e) { oops(p, name, e); return undefined; }
}
/** The same for a call that may give a promise: a promise that never rejects. */
function later(p, name) {
    const args = Array.prototype.slice.call(arguments);
    let out;
    try { out = Promise.resolve(call.apply(null, args)); } catch (e) { out = Promise.resolve(undefined); }
    return out.catch((e) => { oops(p, name, e); return undefined; });
}
/** The recorder's view (null: no recorder, it could not say, or it says it did not start). */
function viewOf(p) {
    const v = call(p, 'view');
    return v && typeof v === 'object' && v.started !== false ? v : null;
}
const num = (x) => (typeof x === 'number' && isFinite(x) ? x : 0);
const storeOf = (v) => (v && v.store && typeof v.store === 'object' ? v.store : {});
const upOf = (v) => (v && v.up && typeof v.up === 'object' ? v.up : {});
/** Why the flash does not take what waits in memory, whether he records or not: 'no_space' | 'write' | null. */
const errOf = (v) => storeOf(v).err || (v.rec === 'error' ? v.why || 'write' : null);
/** So many pieces wait in memory because of it: nothing else has them. */
const heldOf = (v) => (errOf(v) ? num(storeOf(v).pending) : 0);
const hostOf = (v) => { const h = upOf(v).host; return typeof h === 'string' && h ? h : ''; };
const recOn = (p) => p.kget('recOn') === true;

/* ---------------- words ---------------- */
function mb(bytes) { return PT.num(num(bytes) / MB, 1); }
function trips(n) { return PT.N(num(n), '{0} trip', '{0} trips'); }
const two = (n) => (n < 10 ? '0' : '') + n;
/** A trip's time so far: 4:05, 1:02:09. */
function clockOf(secs) {
    const s = Math.max(0, Math.floor(num(secs))), h = Math.floor(s / 3600), m = Math.floor(s / 60) % 60;
    return (h ? h + ':' + two(m) : String(m)) + ':' + two(s % 60);
}
/** The six digits as "482 193". */
function codeText(c) {
    const s = String(c == null ? '' : c).replace(/\s+/g, '');
    return /^\d{6}$/.test(s) ? s.slice(0, 3) + ' ' + s.slice(3) : s;
}

/** The tile's line: { text, warn } (design 8.2, the first that applies). */
function tileLine(p, v) {
    const lk = PL.recLine(p);
    if (lk) return { text: lk.short, warn: lk.warn };
    if (!p.rec || !v) return { text: L('did not start'), warn: true };
    if (!recOn(p)) return { text: L('off'), warn: false };
    const st = storeOf(v), up = upOf(v), size = mb(st.bytes);
    if (v.rec === 'error') return { text: L('cannot write'), warn: true };
    if (v.rec === 'rec') return { text: L('recording · {0} MB', size), warn: false };
    if (up.state === 'noserver') return { text: L('no server · {0} MB', size), warn: false };
    if (num(st.unsentSegs) === 0 && when(p, st.lastSentAt)) return { text: L('sent · {0}', when(p, st.lastSentAt)), warn: false };
    return { text: L('waiting for the car · {0} MB', size), warn: false };
}
/** The left column's state line (24 bold): { text, warn }. */
function recLine(p, v) {
    const lk = PL.recLine(p);
    if (lk) return lk;
    if (!p.rec || !v) return { text: L('The recorder did not start'), warn: true };
    if (v.rec === 'error') return { text: v.why === 'no_space' ? L('Cannot record: no space') : L('Cannot record: flash error'), warn: true };
    if (!recOn(p) || v.rec === 'off') return { text: L('Not recording'), warn: false };
    if (v.rec === 'rec') return { text: L('Recording · {0}', clockOf(v.trip && v.trip.secs)), warn: false };
    return { text: L('Waiting for the car'), warn: false };
}
/** The upload's line (design 8.3 table, R6): { text, warn }. */
function upLine(p, v) {
    const up = upOf(v), st = storeOf(v), host = hostOf(v), wait = heldOf(v);
    // (what waits in memory for the flash is not in the uploader's queue: it is neither sent nor on the flash, also while the recording is off)
    const held = wait > 0 ? { text: PT.N(wait, '{0} piece is not on the flash yet', '{0} pieces are not on the flash yet'), warn: true } : null;
    switch (up.state) {
        case 'noserver': return held || { text: L('No server set: the trips wait on the flash'), warn: false };
        case 'offline': return { text: L('No internet: sending when it comes'), warn: false };
        case 'hotspot': return { text: L('Hotspot not found: Store › Wi-Fi › Search'), warn: true };
        case 'notrouted': return { text: L('Internet is there, but not for Cat Clusters: update it in the Store'), warn: true };
        case 'clock': return { text: L('Waiting for the exact time'), warn: false };
        case 'dns': return { text: L('Cannot find {0}', host), warn: true };
        case 'tls': return { text: L('The server\'s certificate did not fit'), warn: true };
        case 'refused': return { text: L('The server did not accept the car'), warn: true };
        case 'full': return { text: L('No space on the server'), warn: true };
        case 'pairing':
            // the server answered /pair with an error (a wrong address, the server down) or too many waiting pairings
            if (up.why === 'error') return { text: up.http ? L('Server error {0}: trying again later', up.http) : L('The server does not answer: trying again later'), warn: true };
            if (up.why === 'busy') return { text: L('Too many pairing requests on the server'), warn: true };
            return { text: L('Waiting for approval on the server'), warn: false };
        case 'sending': return { text: L('Sending… {0} of {1}', num(up.sent), num(up.total)), warn: false };
        case 'retry': return { text: up.http ? L('Server error {0}: trying again later', up.http) : L('The server does not answer: trying again later'), warn: true };
        case 'idle': {
            // the queue is empty: when the last one went, if ever
            if (held) return held;
            const at = when(p, st.lastSentAt || up.lastAt);
            return { text: at ? L('All sent · {0}', at) : L('Nothing to send'), warn: false };
        }
        default: return { text: L('Sending is not available'), warn: false };
    }
}
/** What the trips may take of this app's room (rec_store.js capBytes), from four fifths of it on: how much is left and what he can do, or ''. */
function roomLine(p, v) {
    const st = storeOf(v), up = upOf(v), cap = num(st.cap), used = num(st.used);
    const help = () => (num(st.unsentSegs) === 0 ? L('"Erase all" makes room.') : up.state === 'noserver' || up.state === 'refused' || !up.paired ? L('Connect a server, or the oldest ones go.') : L('Send them, or the oldest ones go.'));
    if (v.full && v.tight === 'cap') return L('The room for trips is used up: erasing the oldest unsent ones.') + ' ' + help();
    return !v.full && cap > 0 && used >= cap * 0.8 ? L('Room for {0} MB of trips is left.', mb(Math.max(0, cap - used))) + ' ' + help() : '';
}
/** What waits in memory, for the flash does not take it: how much, and what he can do; or ''. */
function heldLine(v) {
    const n = heldOf(v);
    if (!(n > 0)) return '';
    return errOf(v) === 'no_space' ? PT.N(n, '{0} piece waits for room. Remove an app you do not need in the Store.', '{0} pieces wait for room. Remove an app you do not need in the Store.')
        : PT.N(n, '{0} piece is not written yet: trying again.', '{0} pieces are not written yet: trying again.');
}
/* ---------------- the view ---------------- */
const rec = {
    title: () => L('Recorder'),
    hint: () => L('Records the sensors and GPS of every drive and sends them to your server when iDrive has internet.'),
    draw(p, cv, v) {
        const view = viewOf(p), st = storeOf(view), up = upOf(view), on = PL.recOn(p), there = !!(p.rec && view);
        // left: what is recorded and kept
        p.label(cv, X, 78, L('RECORDING'), CW);
        // 0.46.0: given to Cat Link, there is nothing to switch here: the row opens «Сервер», where it is taken back. Ours that only waits for its leave has its switch
        let y = PL.theirs(p, 'rec') ? p.pickRow(cv, X, 92, CW, L('Record trips'), 'Cat Link', () => SV && SV.open(p), 'set:recOn')
            : p.toggleRow(cv, X, 92, CW, L('Record trips'), on, () => PL.recPut(p, !on), 'set:recOn');
        const rl = recLine(p, view);
        p.tx(cv, rl.text, X, y + 30, 24, rl.warn ? C.amber : C.text, { font: 'bold', maxW: CW });
        y += 46;
        const lost = there ? PL.lostLine(st.lost, p) : '';
        if (there) {
            y = p.note(cv, X, y + 10, L('On the flash: {0} MB · {1}', mb(st.bytes), trips(st.trips)), CW, { lines: 2 });
            const held = heldLine(view), room0 = roomLine(p, view);
            if (held) y = p.note(cv, X, y + 6, held, CW, { color: C.amber, lines: 3 });
            if (view.full && view.tight !== 'cap') y = p.note(cv, X, y + 6, L('The flash is full: erasing the oldest unsent trips'), CW, { color: C.amber, lines: 2 });
            if (room0) y = p.note(cv, X, y + 6, room0, CW, { color: C.amber, lines: 3 });
            // (0.46.0) what is lost is never lost in silence, and what the server refused is kept: rec_store.js counts, this only says it
            if (num(st.badSegs) > 0) y = p.note(cv, X, y + 6, PT.N(num(st.badSegs), 'The server refused {0} piece: it stays here', 'The server refused {0} pieces: they stay here'), CW, { lines: 2 });
            if (lost) y = p.note(cv, X, y + 6, lost, CW, { color: C.amber, lines: 6 });
            const auto = p.sitem('autoStart') ? p.sget('autoStart') !== false : view.autoStart !== false;
            // (the two below make room for the line of what is lost, until he has read it)
            const room = y < BTN_Y - 110;
            if (on && !auto && room) y = p.note(cv, X, y + 6, L('Records only while Cat Clusters is open: turn on "Start with the car"'), CW, { color: C.amber, lines: 2 });
            if (view.gps === 'none' && y < BTN_Y - 70) p.note(cv, X, y + 6, L('No GPS from the car: recording without it'), CW, { lines: 2 });
        }
        // right: where it goes; the server itself is «Сервер»'s (0.36): its line here, a press opens it
        p.label(cv, XR, 78, L('SENDING'), CW);
        let ry = 92;
        if (SV) {
            let warn = false, line = '';
            try { line = SV.tileValue(p); warn = SV.tileWarn(p); } catch (e) { line = ''; }
            ry = p.pickRow(cv, XR, ry, CW, L('Server'), line, () => SV.open(p), 'rec:server', null, { color: warn ? C.amber : C.text });
        }
        const ul = there ? upLine(p, view) : { text: L('Sending is not available'), warn: false };
        p.tx(cv, ul.text, XR, ry + 30, 24, ul.warn ? C.amber : C.text, { font: 'bold', maxW: CW });
        // the buttons: Send now, then Erase all
        const can = there && NO_SEND.indexOf(up.state || 'none') < 0 && (num(st.unsentSegs) > 0 || !!view.trip);
        p.button(cv, XR, BTN_Y, CW, 64, L('Send now'), () => { call(p, 'sendNow'); p.kick(); }, 'rec:send', { primary: true, disabled: !can });
        const segs = num(st.segs);
        S.danger(p, cv, X, BTN_Y, 300, 64, L('Erase all'), () => p.ask({
            title: L('Erase all trips on the flash?'),
            lines: [L('{0} MB, {1}. What is already on the server stays there.', mb(st.bytes), trips(st.trips))],
            yes: L('Erase'), no: L('Cancel'),
            run: () => { later(p, 'wipe').then(() => p.kick()); },
        }), 'rec:wipe', { disabled: !there || segs <= 0 });
        // he has read what was lost: the line goes, and comes back with the next loss (also when nothing is stored)
        if (lost) p.button(cv, X + 312, BTN_Y, CW - 312, 64, L('Got it'), () => { later(p, 'clearLost').then(() => p.kick()); }, 'rec:read', {});
    },
};

/* ---------------- More's 10th tile (after Demo), and the developer's line ---------------- */
function tiles(p) {
    const t = tileLine(p, viewOf(p));
    return [{ id: 'rec', icon: 'rec', title: L('Recorder'), value: t.text, warn: t.warn, run: () => p.open({ v: 'rec' }) }];
}
/** The developer mode's «Общее»: car id, the states, the queue, the cap, the last HTTP status, GPS. Picked field by field. */
function devLine(p) {
    if (!p.rec) return 'Recorder: did not start (see the log)';
    const v = viewOf(p);
    if (!v) return 'Recorder: no view (did not start)';
    const st = storeOf(v), up = upOf(v), car = typeof p.rec.carId === 'string' && /^[a-z0-9-]{1,40}$/.test(p.rec.carId) ? p.rec.carId : '-';
    const n = (x) => (typeof x === 'number' && isFinite(x) ? String(x) : '-');
    const word = (x) => (typeof x === 'string' && /^[a-z_]{1,16}$/.test(x) ? x : '-');
    const bad = typeof st.segs === 'number' && typeof st.unsentSegs === 'number' ? st.segs - st.unsentSegs : undefined;
    return 'Recorder: ' + car + ' · ' + (recOn(p) ? 'on' : 'off') + ' · rec ' + word(v.rec) + (v.why ? ' (' + word(v.why) + ')' : '') + ' · up ' + word(up.state) + (up.why ? ' (' + word(up.why) + ')' : '') +
        ' · q ' + n(st.unsentSegs) + ' sent ' + n(st.sentSegs) + ' bad ' + n(bad) + ' lost ' + n(st.lostSegs) +
        ' · ' + (num(st.bytes) / MB).toFixed(1) + ' of ' + (num(st.cap) / MB).toFixed(1) + ' MiB · HTTP ' + n(up.http) + ' · GPS ' + word(v.gps) +
        // the GPS watch breaker (recorder.js): an init that never settled holds the one native queue until a restart
        (v.watch === 'hung' ? ' · GPS watch hung: engine units, nav, warnings wait until a restart' : v.watch === 'skipped' ? ' · GPS watch hung last run: not watched' : '');
}

const VIEWS = { rec };
if (SV && SV.VIEWS && SV.VIEWS.server) VIEWS.server = SV.VIEWS.server;
module.exports = { VIEWS, tiles, devLine, tileLine, recLine, upLine, when, codeText, clockOf };
