'use strict';
/**
 * facts.js - what is so, now, in one plain object: all that lines.js needs to say it. Read from the parts of main.js; nothing is decided or changed here. The checks
 * make these objects by hand, one for each state.
 *
 *   facts(u, settings, page) -> w       page: { sought (a search was pressed here), done (a code was accepted while the page was open), demo }
 *
 * w.phase   'broken' | 'old' (Cat Clusters before 0.46) | 'unknown' | 'fresh' | 'offer' | 'other' (taken, another car's trips go first) | 'opening' (no code yet) | 'code' |
 *           'live' | 'back' (taken back) | 'alone' (no Cat Clusters, no server)
 *           w.other beside 'opening' and 'code': those trips are the reason for the code
 * w.prob    null | 'refused' | 'off' | 'stop' | 'write' | 'days' | 'silent' (Cat Clusters, which draws the cameras), and of the recording itself: 'mute' (it is
 *           Cat Clusters', and that is silent) | 'lost' (given to a Cat Link that was removed: nobody records) | 'late' (handed over there, not taken here in time)
 *           'low' (room for what waits runs out) | 'ring' (it has, the oldest is erased) | 'gone' (some was erased, and he has not said «Понятно» yet) |
 *           'shm' (/dev/shm takes nothing of ours: Cat Clusters hears nothing)
 * w.erased  { segs, trips, since } erased unsent, or null: said in every state        w.kept  trips that the server has refused, still here
 * w.why     why the recording is not here yet, by Cat Clusters' word: 'trip' | 'notP' | 'moving' | 'demo' | 'trial' | 'soon' (nothing is in the way); null: it is
 * w.no      the button over there would be refused now, for that reason
 * w.ccOff   nobody records there: Cat Clusters' own switch is off
 *
 *   facts.tell(u) -> { waiting, trouble, dead }: for Cat Clusters' pages
 * Never throws: what cannot be read is as if it were not there. Plain Node 8 (the car's 8.16.2).
 */
const NO_NET = ['offline', 'hotspot', 'notrouted'], AWAY = { dns: 'dns', tls: 'tls', clock: 'clock', full: 'full' };
const SEEK_GO = ['seeking', 'joining'], SEEK_NO = ['notfound', 'joinfail', 'noscan', 'nouplink', 'off', 'nosaved', 'nohelper', 'starting'];
const DAY = 86400000, LOST_DAYS = 2, SILENT_MS = 60000, LOW = 0.8;
const KEYS = ['recOn', 'camsOn', 'camsFixed', 'camsRed', 'camsAvg', 'camsMobile', 'camsWarn', 'units', 'clock', 'uiLanguage', 'autoStart'];
const got = (fn, none) => { try { const v = fn(); return v === undefined ? none : v; } catch (e) { return none; } };

/** The countries as the page counts them; few: hardly any camera in the base. */
function landsOf(v) {
    const o = { on: 0, off: 0, law: 0, few: 0 };
    v.countries.forEach((c) => { if (c.mode !== 'off') { o.on++; if (c.rows < 100) o.few++; } else if (c.legal === 'banned') o.law++; else o.off++; });
    return o;
}
/** The trips that wait, each once: the one that is open now apart. */
function waitingOf(u, open) {
    const ids = {};
    u.store.list().forEach((e) => { if (e.trip !== open) ids[e.trip] = true; });
    return Object.keys(ids).length;
}
const tripOf = (u) => { const t = u.recorder && u.recorder.trip; return t ? t.id : null; };
/** Nothing of theirs waits any more: the server refused them all, and they lie here. */
const keptOf = (st) => Math.max(0, st.trips - st.unsentTrips);
/** Ours, on, and none can be warned of (where the law forbids it, nothing is wrong). */
const deadOf = (u) => u.cams !== null && ['base', 'pos'].indexOf(u.cams.why()) >= 0 && !u.cams.law();

function facts(u, settings, page) {
    const p = page || {}, now = Date.now(), w = { now };
    KEYS.forEach((k) => { w[k] = got(() => settings.get(k), undefined); });
    ['camsOn', 'camsFixed', 'camsRed', 'camsAvg', 'camsMobile', 'autoStart'].forEach((k) => { w[k] = w[k] !== false; });
    w.off = got(() => u.clock.offset(now), null);
    if (typeof w.off !== 'number') w.off = null;
    if (!u.recorder || !u.grant) return Object.assign(w, { phase: 'broken', prob: null, wait: 0, mine: false });
    const g = got(() => u.grant.view(), { holds: {} }), st = got(() => u.store.stats(), null) || {}, r = got(() => u.recorder.view(), null) || { store: {}, up: {}, trip: null }, up = r.up || {}, th = g.theirs || {}, d = u.diary || {};
    w.drive = !got(() => u.standing.parked(), false);
    w.holds = !!g.holds.rec;
    // (after a restart, no word yet: ours by our flash, and it begins in some seconds)
    const soon = !!g.ours && !g.has && !w.holds && g.ours.rec === true;
    w.own = !!g.holds.cams || (soon && g.ours.cams === true) || !!(w.holds && g.has && g.has.cams === 'given');      // (given and not held: our camera service did not start)
    w.rec = !!(r.trip && w.holds);
    w.km = w.rec && d.now && d.now() ? d.now().km : null; w.secs = w.rec ? r.trip.secs : null;
    w.wait = got(() => waitingOf(u, r.trip ? r.trip.id : null), 0);
    w.last = d.last || null;
    w.kept = st.ready ? keptOf(st) : 0;
    const l = d.lost || { segs: st.erasedSegs || 0, trips: st.erasedTrips || 0 };
    w.erased = l.segs > 0 ? { segs: l.segs, trips: l.trips, since: d.lost ? d.lost.since : null } : null;
    w.seen = d.seen || got(() => r.store.lastSentAt, null) || null;
    w.old = g.theirs ? th.waiting : null; w.oldLost = th.erased && th.erased.segs > 0 ? th.erased : null;       // of the trips before: Cat Clusters'
    w.path = /^0\.46(\.|$)/.test(g.version || '');              // where the button is over there
    w.host = up.url || up.host || null; w.lastHost = d.host || null;
    w.code = up.code || null;
    w.paired = up.paired === true && up.state !== 'refused' && !!up.host;
    // (after a start, before it is known who is here: what he answered the last time)
    w.alone = (g.neighbour === 'none' || (g.neighbour === 'unknown' && !g.has)) && !g.offer && (g.alone !== null || g.question);
    // alone, the switch is on once his «yes» lies on the flash
    w.recOn = w.recOn === true && !(w.alone && g.alone !== true);
    w.question = !!g.question; w.offerHost = g.offer ? !!got(() => u.grant.offer().host, null) : null;

    /* where he is on the way */
    const taken = g.asked || w.holds;
    // pressed once more over there, and all of it is here already: nothing to take, and what is wrong must be read
    const offer = g.offer && !(g.asked && w.holds);
    const reading = !!up.state && got(() => u.up._started === true && u.up._ready === false, false);      // the server's file is being read: not «disconnected» (not started: nobody will read it)
    w.other = g.taken === true;
    w.phase = g.neighbour === 'old' ? 'old' : offer ? 'offer' : g.taken ? (!w.host || w.paired || up.state === 'refused' ? 'other' : w.code ? 'code' : 'opening') : reading && (taken || w.alone) ? 'unknown' : w.alone && !w.host ? 'alone' : taken || w.alone ? (w.paired || up.state === 'refused' || !w.host ? 'live' : w.code ? 'code' : 'opening')
        : g.was ? 'back' : g.neighbour === 'unknown' && !g.has ? 'unknown' : 'fresh';
    w.was = !!g.was; w.lost = w.phase === 'old' && (g.was || w.holds);
    w.mine = ['opening', 'code', 'live'].indexOf(w.phase) >= 0;
    const theirs = ['fresh', 'back', 'other'].indexOf(w.phase) >= 0 || (w.mine && !w.holds && !w.alone && !soon);      // Cat Clusters has the recording
    w.ccOff = theirs && !!g.has && g.has.rec === 'off';
    const mute = !w.alone && g.silent > SILENT_MS;
    w.gone = g.neighbour === 'none' && !w.alone;
    w.why = w.mine && !w.holds && !w.alone && !soon ? th.why || 'soon' : null;
    w.no = !w.mine && ['notP', 'moving', 'demo', 'trial'].indexOf(th.why) >= 0 ? th.why : null;
    w.done = !!p.done && w.paired && !w.other; w.first = !w.last && w.wait === 0 && !w.erased;

    /* the way to the server */
    w.net = NO_NET.indexOf(up.state) < 0;
    w.trouble = AWAY[up.state] || (up.state === 'retry' || up.state === 'error' ? 'noAnswer' : null);
    if (!w.paired && up.state === 'pairing') w.trouble = { off: 'pOff', page: 'pPage', busy: 'pBusy', error: 'pErr' }[up.why] || null;
    const wi = r.wifi ? r.wifi.state : null;
    w.seek = !p.sought || w.net && w.paired && !w.wait ? null : SEEK_GO.indexOf(wi) >= 0 ? 'go' : SEEK_NO.indexOf(wi) >= 0 ? wi : null;
    w.canSeek = !!r.wifi && r.wifi.can !== false;

    /* what is wrong */
    const days = w.seen ? Math.floor((now - w.seen) / DAY) : 0;
    w.days = days;
    // the store's own limit: lower for a while when the flash itself was full
    const works = w.mine || w.phase === 'alone', low = works && w.holds && st.capEff > 0 && st.bytes >= LOW * st.capEff && w.wait > 0;
    // (the code or the offer comes first: until then the row «Поездки» alone says it)
    const calm = ['old', 'offer', 'other', 'opening', 'code', 'unknown'].indexOf(w.phase) < 0, draws = w.own ? w.camsOn : !g.has || g.has.cams !== 'off';
    w.low = low;
    w.prob = [
        [g.mute === true && !w.alone && (w.mine || w.phase === 'fresh' || w.phase === 'back'), 'shm'],
        [theirs && g.lost, 'lost'], [theirs && mute, 'mute'], [(w.phase === 'fresh' || w.phase === 'back') && th.ok, 'late'],
        [w.mine && up.state === 'refused', 'refused'], [w.mine && taken && !w.host && !w.alone, 'off'],
        [works && w.holds && r.rec === 'error', r.why === 'no_space' ? 'stop' : 'write'], [low && w.erased, 'ring'],
        [w.mine && mute && draws, 'silent'],
        [calm && l.segs > (d.lost ? d.lost.told : 0), 'gone'], [calm && low, 'low'],
        [w.mine && w.paired && w.wait > 0 && days >= LOST_DAYS, 'days'],
    ].reduce((is, x) => is || (x[0] ? x[1] : null), null);

    /* the cameras */
    const c = u.cams, v = c ? got(() => c.view(), null) : null, why = c ? got(() => c.why(), null) : 'base';
    w.theirCams = g.has ? g.has.cams : null;
    // ours, and over there they count as switched off: nothing is drawn (its given.json is gone)
    w.cams = w.own && w.theirCams === 'off' ? 'cc' : w.own && !c ? 'part' : why === 'pos' || why === 'base' ? why : null;
    w.nosh = !!(c && c.low); w.shadow = th.shadow || null; w.law = !!c && got(() => c.law(), false);
    w.base = v && v.data.src === 'server' ? { at: Date.parse(v.data.built) || null, age: v.data.ageDays } : null;
    w.lands = v && w.base ? landsOf(v) : null;
    w.checking = !!(v && v.dl.state === 'busy');

    /* the fault list */
    const f = u.faults;
    w.faults = !g.holds.faults ? null : f && f.out ? 'wait' : f && f.done ? 'ok' : 'none';
    return w;
}

function tell(u) {
    const st = u.store.stats(), up = u.up.view(), full = st.state === 'error';
    return { waiting: waitingOf(u, tripOf(u)) + (st.ready ? keptOf(st) : 0), trouble: full ? (st.why === 'no_space' ? 'flash' : 'store') : up.state === 'refused' ? 'key' : AWAY[up.state] || up.state === 'error' || up.state === 'retry' ? 'server' : null,
        dead: got(() => u.grant.holds.cams && u.cams._on() && deadOf(u), false) };
}

module.exports = facts;
module.exports.tell = tell;
