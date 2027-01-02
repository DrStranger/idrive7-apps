'use strict';
/**
 * facts.js - what is so, now, in one plain object: all that lines.js and its cards and pictures say comes from here. Read from the parts of main.js; nothing is decided
 * or changed here. The checks make these objects by hand, one for each state.
 *
 *   facts(u, settings, page) -> w       page: { sought (a search was pressed here), done (a code was accepted while the page was open), demo }
 *
 * w.by      who records, and nothing else on the page says it: 'us' | 'cc' (Cat Clusters says so, or an old one lives) | 'ccoff' (its own switch is off) | 'ccsoon' (it is its
 *           again and has not begun) | 'quiet' (its, and it is silent) | 'none' (given or left to us, and not held) | 'unknown'.      w.recs: and trips are being recorded
 * w.phase   'broken' | 'old' (Cat Clusters before 0.46) | 'unknown' | 'fresh' | 'offer' | 'other' (taken, another car's trips go first) | 'opening' (no code yet) | 'code' |
 *           'live' | 'back' (taken back) | 'alone' (no Cat Clusters, no server)
 *           w.other beside 'opening' and 'code': those trips are the reason for the code
 * w.prob    null | 'refused' | 'off' | 'stop' (our flash has no room) | 'write' (or refuses) | 'days' | 'silent' (Cat Clusters, which draws the cameras), and of the recording
 *           itself: 'full' (it cannot become ours, for our flash takes nothing: w.flash 'room' | 'write') | 'mute' (it is Cat Clusters', and that is silent) |
 *           'lost' (given to a Cat Link that was removed: nobody records) | 'late' (handed over there, not taken here in time) | 'low' (room for what waits runs out) |
 *           'ring' (it has, the oldest is erased) | 'gone' (something is lost, and he has not said «Понятно» yet) | 'shm' (/dev/shm takes nothing of ours: Cat Clusters hears nothing)
 * w.ill     'stop' | 'write': our flash, whatever else is wrong; null      w.key 'refused' | 'off': the server, the same
 * w.erased  what is lost of the trips, by its reasons, as the store counts it (shared/rec_keep.js), with since: said in every state; null: nothing      w.once  there was, and he has read it
 * w.held    pieces that wait in memory because the flash does not take them      w.left  MB of room for trips, from four fifths on, else null      w.kept  trips that the server has refused, still here
 * w.why     why the recording is not here yet, by Cat Clusters' word: 'trip' | 'notP' | 'moving' | 'demo' | 'trial' | 'soon' (nothing is in the way), or 'room' (our flash); null: it is
 * w.no      the button over there would be refused now, for that reason
 * w.unkept  the server's address is not on the flash      w.unsaved  nor are the settings      w.mute  Cat Clusters has said nothing for longer than SILENT_MS
 *
 *   facts.tell(u) -> { waiting, trouble, dead }: for Cat Clusters' pages
 * Never throws: what cannot be read is as if it were not there. Plain Node 8 (the car's 8.16.2).
 */
const NO_NET = ['offline', 'hotspot', 'notrouted'], AWAY = { dns: 'dns', tls: 'tls', clock: 'clock', full: 'full' };
const SEEK_GO = ['seeking', 'joining'], SEEK_NO = ['notfound', 'joinfail', 'noscan', 'nouplink', 'off', 'nosaved', 'nohelper', 'starting'];
const DAY = 86400000, LOST_DAYS = 2, SILENT_MS = 60000, LOW = 0.8, MB = 1048576;
const KEYS = ['recOn', 'camsOn', 'camsFixed', 'camsRed', 'camsAvg', 'camsMobile', 'camsWarn', 'units', 'clock', 'uiLanguage', 'autoStart'];
const got = (fn, none) => { try { const v = fn(); return v === undefined ? none : v; } catch (e) { return none; } };

/** The countries as the page counts them; few: hardly any camera in the base. */
function landsOf(v) {
    const o = { on: 0, off: 0, law: 0, few: 0 };
    v.countries.forEach((c) => { if (c.mode !== 'off') { o.on++; if (c.rows < 100) o.few++; } else if (c.legal === 'banned') o.law++; else o.off++; });
    return o;
}
/** The trips that wait, each once, on the flash or still in memory: the one that is open now apart. */
function waitingOf(u, open) {
    const ids = {}, s = u.store, held = [].concat(s._pending || [], s._job && !s._job.done ? [s._job] : []);
    s.list().concat(held).forEach((e) => { if (e.trip !== open) ids[e.trip] = true; });
    return Object.keys(ids).length;
}
const tripOf = (u) => { const t = u.recorder && u.recorder.trip; return t ? t.id : null; };
/** Nothing of theirs waits any more: the server refused them all, and they lie here. */
const keptOf = (st) => Math.max(0, st.trips - st.unsentTrips);
/** What is lost, by its reasons; since: the day of the first, when it is known. */
function lostOf(l, d) {
    if (!l || !['room', 'full', 'write', 'end', 'gap', 'old'].some((k) => l[k] && (l[k].p > 0 || l[k].t > 0))) return null;
    return { room: l.room, full: l.full, write: l.write, end: { t: l.end.t, at: l.ends && l.ends.length ? l.ends[l.ends.length - 1] : null }, gap: l.gap, old: l.old, segs: l.segs, trips: l.trips, since: d.since || null };
}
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
    const soon = !!g.ours && !g.has && !w.holds && g.ours.rec === true && g.neighbour !== 'old';
    w.own = !!g.holds.cams || (soon && g.ours.cams === true) || !!(w.holds && g.has && g.has.cams === 'given');      // (given and not held: our camera service did not start)
    w.rec = !!(r.trip && w.holds);
    w.km = w.rec && d.now && d.now() ? d.now().km : null; w.secs = w.rec ? r.trip.secs : null;
    w.wait = got(() => waitingOf(u, r.trip ? r.trip.id : null), 0);
    w.held = st.state === 'error' ? st.pending || 0 : 0;
    w.last = d.last || null;
    w.kept = st.ready ? keptOf(st) : 0;
    w.erased = lostOf(st.lost, d); w.once = d.once === true;
    w.seen = d.seen || got(() => r.store.lastSentAt, null) || null;
    w.old = g.theirs ? th.waiting : null; w.oldLost = th.erased && (th.erased.segs > 0 || th.erased.trips > 0) ? th.erased : null;       // of the trips before: Cat Clusters'
    w.path = /^0\.46(\.|$)/.test(g.version || '');              // its server's page is one press from the first one; from 0.47 on «As before» lies between them
    w.host = up.url || up.host || (g.taken && g.host) || null; w.lastHost = d.host || null;
    w.code = up.code || null;
    w.paired = up.paired === true && up.state !== 'refused' && !!up.host;
    w.unkept = u.unkept === true; w.unsaved = settings.unsaved === true;
    // (after a start, before it is known who is here: what he answered the last time; what was handed over and is held was no answer of his to that question)
    w.alone = (g.neighbour === 'none' || (g.neighbour === 'unknown' && !g.has)) && !g.offer && !(g.was && w.holds) && (g.alone !== null || g.question);
    // alone, the switch is on once his «yes» lies on the flash
    const wished = w.recOn === true;
    w.recOn = wished && (w.holds || !(w.alone && g.alone !== true));
    w.question = !!g.question; w.offerHost = g.offer ? !!got(() => u.grant.offer().host, null) : null;

    /* where he is on the way */
    w.other = g.taken === true && g.stuck === 'car';
    // (taken, and not all of it in its place yet: as if it were)
    const taken = g.asked || w.holds || (g.taken && !w.other), silent = g.silent > SILENT_MS;
    // what we hold already is not handed over once more: what is wrong must be read
    const offer = g.offer && !w.holds;
    const reading = !!up.state && got(() => u.up._started === true && u.up._ready === false, false);      // the server's file is being read: not «disconnected» (not started: nobody will read it)
    const code = () => (w.paired || up.state === 'refused' || !w.host ? null : w.code ? 'code' : 'opening');
    w.phase = g.neighbour === 'old' ? 'old' : offer ? 'offer' : w.other ? code() || 'other' : reading && (taken || w.alone) ? 'unknown' : w.alone && !w.host ? 'alone' : taken || w.alone ? code() || 'live'
        : !g.has && (g.neighbour === 'unknown' || (g.neighbour === 'new' && !silent)) && !g.was ? 'unknown' : g.was ? 'back' : 'fresh';
    w.was = !!g.was; w.lost = w.phase === 'old' && (g.was || w.holds);
    w.mine = ['opening', 'code', 'live'].indexOf(w.phase) >= 0;

    /* who records: by the word, our flash and the silence */
    const has = g.has ? g.has.rec : null;
    w.by = w.holds || soon ? 'us' : w.alone || w.lost || has === 'given' ? 'none' : silent ? (w.phase === 'old' && g.mute ? 'unknown' : 'quiet') : w.phase === 'old' || has === 'mine' ? 'cc' : { off: 'ccoff', back: 'ccsoon' }[has] || 'unknown';
    w.recs = w.by === 'us' ? w.recOn && st.state !== 'error' : w.by === 'cc';
    const theirs = !w.alone && w.by !== 'us' && w.phase !== 'old' && w.phase !== 'unknown';
    w.mute = silent && !w.alone; w.flash = g.full || null;
    w.gone = g.neighbour === 'none' && !w.alone;
    w.why = w.mine && !w.alone && w.by !== 'us' ? (w.flash ? 'room' : th.why || 'soon') : null;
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
    // the room of this app for trips, and what is left of it
    const works = w.mine || w.phase === 'alone', ours = works && w.holds, used = st.used || st.bytes || 0, ill = st.state === 'error' && (w.held > 0 || (ours && w.recOn));
    w.low = ours && st.cap > 0 && used >= LOW * st.cap && w.wait > 0;
    w.left = w.low ? Math.floor(Math.max(0, st.cap - used) / MB) : null;
    // (the code or the offer comes first: until then the row «Поездки» alone says it)
    const calm = ['old', 'offer', 'other', 'opening', 'code', 'unknown'].indexOf(w.phase) < 0, draws = w.own ? w.camsOn : !g.has || g.has.cams !== 'off';
    w.ill = ill ? (st.why === 'no_space' ? 'stop' : 'write') : null;
    w.key = w.mine && up.state === 'refused' ? 'refused' : w.mine && taken && !w.host && !w.alone ? 'off' : null;
    w.prob = [
        [g.mute === true && !w.alone && (w.mine || w.phase === 'fresh' || w.phase === 'back'), 'shm'],
        [w.flash !== null && w.by !== 'us' && w.by !== 'quiet' && (w.mine || w.other || has === 'given' || (w.alone && wished)), 'full'],
        [theirs && g.lost, 'lost'], [(theirs || w.phase === 'old') && w.by === 'quiet', 'mute'], [(w.phase === 'fresh' || w.phase === 'back') && th.ok, 'late'],
        [w.ill !== null, w.ill], [w.key !== null, w.key], [ours && w.recs && st.full === true, 'ring'],
        [w.mine && !w.alone && silent && draws, 'silent'],
        [calm && w.erased !== null, 'gone'], [calm && w.low, 'low'],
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

/** No answer, or no name for the server: a garage, a road without a signal. It goes by itself with the next network, so for LOST_DAYS after the last contact it is no trouble ('days' on our page). */
const passing = (u, up, st) => { const d = Date.now() - ((u.diary && u.diary.seen) || st.lastSentAt || 0); return (up.state === 'retry' || up.state === 'dns') && d >= 0 && d < LOST_DAYS * DAY; };

function tell(u) {
    const st = u.store.stats(), up = u.up.view(), full = st.state === 'error';
    return { waiting: waitingOf(u, tripOf(u)) + (st.ready ? keptOf(st) : 0), trouble: full ? (st.why === 'no_space' ? 'flash' : 'store') : up.state === 'refused' ? 'key' : passing(u, up, st) ? null : AWAY[up.state] || up.state === 'error' || up.state === 'retry' ? 'server' : null,
        dead: got(() => u.grant.holds.cams && u.cams._on() && deadOf(u), false) };
}

module.exports = facts;
module.exports.tell = tell;
