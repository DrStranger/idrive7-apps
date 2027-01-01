'use strict';
/**
 * page_link.js - the page's words for what the app Cat Link does in Cat Clusters' place (0.46.0; page.link: shared/link_desk.js). No view of its own:
 * the block on «Сервер» (page_server.js), and the lines of «Самописец» and «Камеры». Without Cat Link, and with nothing given, every one of them is null
 * and the pages are as they were.
 *
 *   viewOf(p)          the desk's view, or null       given(p, role)      Cat Link has it, or ours waits for its leave       theirs(p, role)     Cat Link has it
 *   camsKey(p)         the setting that switches the camera warnings on this page: 'camsOn', once given 'camsDraw' (link_desk.js drawn())
 *   recOn(p)           his switch of the recording as the page shows it, also while it comes back          recPut(p, on)   his press on it
 *   recLine(p)         { text, short, warn, kept: they are kept, only not sent, its: it is off here, and Cat Link records all the same } while the recording is given or waits, or Cat Link does it, else null
 *   camsLine(p)        the same for the cameras; null while nothing is wrong there
 *   main(p)            the main screen's line: what he handed over (or waits here for it) is not done, or cannot be told; else null
 *   lostLine(st)       what was lost of the trips, by its reasons (rec_store.js stats().lost), or ''
 *   block(p, cv, x, y, w)   «CAT LINK» at the label's baseline y: a line, one button (parked only), a note. true when drawn
 * Plain Node 8 (the car's 8.16.2).
 */
const PT = require('./page_text');
const S = require('./page_style');
const { when } = require('./when');

const L = PT.L, C = S.C, N = PT.N;

function viewOf(p) { try { return p && p.link ? p.link.view() : null; } catch (e) { return null; } }
function given(p, role) { try { return !!(p && p.link && p.link.given(role)); } catch (e) { return false; } }
const camsKey = (p) => { try { return p && p.link && p.link.drawn() ? 'camsDraw' : 'camsOn'; } catch (e) { return 'camsOn'; } };
/** Cat Link has this role by what lies on the flash: ours is not waiting for it, it is given. */
const has = (v, r) => !!v && v.given.indexOf(r) >= 0;
function theirs(p, role) { return has(viewOf(p), role); }
/** Taken back and not begun: recOn lies false until it does, and his wish is the press that took it back. */
function recOn(p) { const v = viewOf(p); return v && (v.home || []).indexOf('rec') >= 0 ? !v.still : p.kget('recOn') === true; }
function recPut(p, on) { const v = viewOf(p); if (v && (v.home || []).indexOf('rec') >= 0) { p.link.recPut(on); p.kick(); } else p.kset('recOn', on); }

/** Cat Link says that its own switch of this role is off. */
const off = (v, r) => !!(v.off && v.off[r]);
/** Cat Link says that it cannot write a trip; that it cannot send one. */
const cannot = (v) => v.trouble === 'flash' || v.trouble === 'store', stuck = (v) => v.trouble === 'key' || v.trouble === 'server';
/** Given, and it does not say that it does it, for longer than a beginning takes. */
const dumb = (v, r) => v.silent && !v.holds[r];
/** Nothing of it is given, and by its own word Cat Link records: it was here first and alone, or it has not let go yet. */
const byItself = (v) => v.here && !has(v, 'rec') && v.holds.rec && !off(v, 'rec');
/** It records: how well, by its own word. */
const does = (v) => (cannot(v) ? { text: L('Cat Link cannot save the trips'), short: L('Cat Link cannot save'), warn: true } : stuck(v) ? { text: L('Cat Link cannot send the trips'), short: L('Cat Link cannot send'), warn: true, kept: true }
    : { text: L('Cat Link records the trips'), short: L('Cat Link records'), warn: false });
const ENDS = () => ({ text: L('Cat Link is letting go…'), short: L('Cat Link is letting go…'), warn: false });
function recLine(p) {
    const v = p && p.link ? viewOf(p) : null;
    // the word on who records is damaged: here and on «Сервер» the same
    if (v && v.lost) return { text: L('Not known who records: More › Server'), short: L('not known who records'), warn: true };
    const held = given(p, 'rec'), why = v && (v.wait || {}).rec;
    // (off here, by his switch or put off while it comes back. Our word may not have got out: then Cat Link goes by the one before)
    if (v && byItself(v) && !recOn(p)) return Object.assign(v.still && why === 'letgo' ? ENDS() : does(v), { its: true });
    if (v && v.still && v.maybe && (v.mute || why === 'shm')) return { text: L('Cat Link may still record the trips'), short: L('Cat Link may still record'), warn: true };
    if (!held) return null;
    if (!v) return { text: L('Cat Link is silent: trips may not be recorded'), short: L('Cat Link is silent'), warn: true };
    if (!has(v, 'rec')) return v.still ? null : waiting(v, 'rec');
    // (no room for our word is no room for Cat Link's: it may record and cannot say so; or something lies at our name, and it does not)
    if (dumb(v, 'rec') && v.mute) return { text: L('iDrive\'s memory takes no data: trips may not be recorded'), short: L('iDrive\'s memory takes no data'), warn: true };
    if (v.here && off(v, 'rec')) return { text: L('The recording is switched off in Cat Link'), short: L('switched off in Cat Link'), warn: true };
    if (v.here && !v.holds.rec && v.trouble === 'flash') return { text: L('Cat Link has no room: no trips recorded'), short: L('Cat Link has no room'), warn: true };
    // (a drive, and no trip of it is open: it says that it records, and it does not)
    if (v.here && (dumb(v, 'rec') || v.idle)) return { text: L('Cat Link does not record the trips'), short: L('Cat Link does not record'), warn: true };
    // (no word is no proof of anything: it may run and only its word may fail; with its cameras' file there it does run)
    if (dumb(v, 'rec')) return { text: v.sees ? L('Cat Link does not say whether it records') : L('Cat Link is silent: trips may not be recorded'), short: v.sees ? L('Cat Link does not say') : L('Cat Link is silent'), warn: true };
    if (!v.holds.rec) return { text: L('Waiting for Cat Link'), short: L('Waiting for Cat Link'), warn: false };
    return does(v);
}
/** Ours does not begin yet, and why (link_desk.js may()). */
const MEMORY = {
    rec: (v) => (v.maybe ? L('iDrive\'s memory takes no data: trips may not be recorded') : L('iDrive\'s memory takes no data: the recording waits')),
    cams: () => L('iDrive\'s memory takes no data: no camera warnings'), faults: () => L('iDrive\'s memory takes no data: the faults wait'),
};
const FLASH = { rec: () => L('No room on the flash: the recording waits'), cams: () => L('No room on the flash: no camera warnings'), faults: () => L('No room on the flash: the faults wait') };
function waiting(v, role) {
    const why = (v.wait || {})[role];
    if (v.mute || why === 'shm') return { text: MEMORY[role](v), short: L('iDrive\'s memory takes no data'), warn: true };
    if (why === 'flash') return { text: FLASH[role](), short: L('no room on the flash'), warn: true };
    // (only what was given is let go of; else ours asks for its leave, and that takes seconds)
    return (v.home || []).indexOf(role) >= 0 ? ENDS() : { text: L('Waiting for Cat Link'), short: L('Waiting for Cat Link'), warn: false };
}
function camsLine(p) {
    const v = p && p.link && given(p, 'cams') ? viewOf(p) : null;
    if (!v) return null;
    // (until ours begins, what Cat Link still says of them is shown)
    if (!has(v, 'cams')) { const w = v.warns ? null : waiting(v, 'cams'); return w && (w.warn || v.long) ? w : null; }
    if (dumb(v, 'cams') && !v.sees) return { text: v.mute ? L('iDrive\'s memory takes no data: no camera warnings') : v.here ? L('Cat Link warns of no cameras') : L('Cat Link is silent: no camera warnings'), warn: true };
    if (off(v, 'cams')) return { text: L('The cameras are switched off in Cat Link'), warn: true };
    return v.dead ? { text: L('Cat Link warns of no cameras'), warn: true } : null;
}
function main(p) {
    const v = p && p.link ? viewOf(p) : null;
    if (!v) return null;
    const r = recLine(p), c = camsLine(p), rec = r && !r.its && ((r.warn && !r.kept) || (!has(v, 'rec') && v.long)) ? r : null;
    if (rec && c && has(v, 'rec') && has(v, 'cams') && v.silent && !v.here && !v.mute && !v.sees) return L('Cat Link is silent: no camera warnings, trips may not be recorded');
    if (rec || c) return (rec || c).text;
    return r && r.kept && !r.its ? L('Cat Link cannot send the trips: look into it') : null;
}
/** Each reason in its own words (rec_keep.js). */
function lostLine(l, p) {
    if (!l || typeof l !== 'object') return '';
    const g = (r) => (l[r] && typeof l[r] === 'object' ? l[r] : { p: 0, t: 0 }), of = (r, one, many) => (g(r).p > 0 ? N(g(r).p, one, many) + (g(r).t > 0 ? L(', trips: {0}', g(r).t) : '') : '');
    const at = Array.isArray(l.ends) && l.ends.length ? when(p, l.ends[l.ends.length - 1]) : '';
    return [of('room', 'Erased unsent, no room: {0} piece', 'Erased unsent, no room: {0} pieces'), of('full', 'Not written, no room: {0} piece', 'Not written, no room: {0} pieces'),
        of('write', 'Not written, flash error: {0} piece', 'Not written, flash error: {0} pieces'),
        g('end').t > 0 ? (at ? L('Cut off: the end of a trip is missing, began {0}', at) : L('Cut off: the end of a trip is missing')) + (g('end').t > 1 ? L(', trips: {0}', g('end').t) : '') : '',
        g('gap').t > 0 ? L('The app stopped on the way, a few seconds are missing') + L(', trips: {0}', g('gap').t) : '',
        of('old', 'Lost earlier: {0} piece', 'Lost earlier: {0} pieces')].filter((x) => x).join('. ');
}

const WHY = {
    trip: () => L('Goes over after the drive, parked'), moving: () => L('Goes over parked, with the lever in P'), notP: () => L('Goes over parked, with the lever in P'),
    demo: () => L('Goes over after the demo'), trial: () => L('Goes over after the theme\'s trial'),
};
const SHOW = { demo: () => L('First stop the demo.'), trial: () => L('Wait for the end of the theme\'s trial.') };
/** Why a press moved nothing, in the words of link_desk.js give() and back(). */
const REFUSED = {
    trip: () => L('The car is on a trip. Do it after the drive, parked.'), moving: () => L('The car moves. Do it parked, with the lever in P.'), notP: () => L('Put the lever in P first.'),
    demo: SHOW.demo, trial: SHOW.trial, gone: () => L('Cat Link does not answer. Open it and try again.'),
    flash: () => L('There is no room on the flash to write this down. Wait until the trips are sent, or press "Erase all" in Recorder, or remove an app in the Store. Then try again.'),
    shm: () => L('iDrive\'s memory takes no data, and Cat Link cannot be told. Restart iDrive (hold the volume button for about 30 s) and try again.'),
};
const FULL = () => L('No room to write it down: trying again');
/** What follows once ours has Cat Link's leave. */
const THEN = { rec: () => L('It ends its trip, then Cat Clusters records.'), cams: () => L('Then Cat Clusters warns of cameras.'), faults: () => L('Then Cat Clusters carries the faults.') };
/** { text, warn, note, act: 'give' | 'back' | null }: what was given can be taken back whatever else waits. */
function lines(p, v) {
    const rec = has(v, 'rec'), cams = has(v, 'cams'), any = v.given.length > 0, wait = v.wait || {}, role = wait.rec ? 'rec' : wait.cams ? 'cams' : 'faults';
    if (v.lost) return { text: L('Not known who records'), warn: true, act: 'back', note: L('The note on it is damaged. Nothing moves until you press.') };
    if (v.mute && (v.back || v.ok || any)) return { text: L('iDrive\'s memory takes no data'), warn: true, act: any || !v.back ? 'back' : null,
        note: v.still && v.maybe ? L('Cat Link may still record. Restart iDrive.') : (rec && !v.holds.rec) || v.maybe ? L('Trips may not be recorded. Restart iDrive.') : wait.rec ? L('The recording waits. Restart iDrive.')
            : !v.warns && (wait.cams || (cams && !v.holds.cams)) ? L('No camera warnings. Restart iDrive.') : L('Nothing goes over. Restart iDrive.') };
    if (v.back && (!any || wait.rec)) {
        // (he has put it off while it comes back: it does not wait for anything)
        const w = (role === 'rec' && v.still && (recLine(p) || (wait.rec === 'flash' ? { text: FULL(), warn: true } : null))) || waiting(v, role);
        return { text: w.text, warn: w.warn, act: any ? 'back' : null, note: w.warn ? (wait[role] === 'shm' ? L('Restart iDrive.') : role === 'rec' && v.still ? L('Not recording') : FULL()) : (v.home || []).indexOf(role) >= 0 && !(role === 'rec' && v.still) ? THEN[role]() : L('This takes a few seconds.') };
    }
    const r = rec ? recLine(p) : null, c = cams ? camsLine(p) : null, look = L('Look into Cat Link.'), seen = v.seenAt ? ' ' + L('Last seen {0}', when(p, v.seenAt)) : '';
    if (any && v.silent && !v.here && !v.sees) return { text: L('Cat Link is silent'), warn: true, act: 'back', note: (rec ? L('Trips may not be recorded.') : L('Look whether it runs.')) + seen };
    if (r && r.warn) return { text: r.text, warn: true, act: 'back', note: look };
    if (c && c.warn) return { text: c.text, warn: true, act: 'back', note: look };
    if (any && v.silent) return { text: L('Cat Link does not take it up'), warn: true, act: 'back', note: look };
    if (any) {
        return { text: v.starting ? L('Waiting for Cat Link') : rec ? L('Cat Link records the trips') : L('Handing over to Cat Link'), act: 'back',
            note: v.full ? FULL() : cams ? (v.waiting ? N(v.waiting, 'The cameras are its too. {0} trip to be sent', 'The cameras are its too. {0} trips to be sent') : L('The cameras are its too.')) : v.shadow > 0 ? L('Cameras: comparing, {0} of {1}', v.shadow, v.need) : L('The cameras stay here until they are compared.') };
    }
    if (v.late) return { text: L('The two minutes are over'), note: L('Hand over once more, then press "Take" in Cat Link.'), act: 'give' };
    if (v.ok && !v.taken) return { text: L('Open Cat Link and press "Take"'), note: v.full ? FULL() : L('You have two minutes for it.'), act: 'back' };
    if (v.ok && !v.here) return { text: L('Waiting for Cat Link'), note: L('It has taken this up. Open it if it is closed.'), act: 'back' };
    if (v.ok) return { text: L('Handing over to Cat Link'), note: v.full ? FULL() : v.why && WHY[v.why] ? WHY[v.why]() : L('Waiting for Cat Link'), act: 'back' };
    if (byItself(v)) { const d = does(v); return { text: d.text, warn: d.warn, note: d.warn ? look : L('It can take the faults and the cameras too.'), act: 'give' }; }
    return { text: L('Cat Link is installed'), note: L('It can record the trips in place of Cat Clusters.'), act: 'give' };
}
/** What the question of either press says, by what is so at v. */
const asked = (p, v, act) => (act !== 'give' ? [L('Cat Clusters records the trips, warns of cameras and carries the faults again. Cat Link sends what it still has.')]
    : [v.noshadow ? L('It takes the trips, the faults and the cameras. One button here takes it all back.') : L('It takes the trips and the faults; the cameras later, once both warn alike. One button here takes it all back.'),
        L('Then open Cat Link and press "Take": you have two minutes for it.')].concat(recOn(p) || has(v, 'rec') ? [] : [L('The recording is off here now. Cat Link will record the trips.')]));
function ask(p, drawn, act) {
    const v = viewOf(p) || drawn, lines = asked(p, v, act);
    const run = () => {
        // the press would do another thing than these words by now (Cat Link's own switch, the recording here): asked anew, the controller on no button of it
        const now = viewOf(p);
        if (now && asked(p, now, act).join() !== lines.join()) { ask(p, now, act); if (p.ctx.focus) p.ctx.focus('srv:link'); return; }
        let no = null;
        try { no = p.link[act](); } catch (e) { p.ctx.log.warn('page: link ' + act + ': ' + (e && e.message || e)); }
        if (no) p.ask({ title: act === 'give' ? L('Nothing was handed over') : L('Nothing was taken back'), lines: [(REFUSED[no] || REFUSED.notP)()], yes: L('Got it'), one: true, run() {} });
        p.kick();
    };
    if (act === 'give') p.ask({ title: L('Hand over to Cat Link?'), yes: L('Hand over'), no: L('Cancel'), run, lines });
    else p.ask({ title: L('Record here again?'), yes: L('Record here'), no: L('Cancel'), run, lines });
}
function block(p, cv, x, y, w, stopped) {
    const v = viewOf(p);
    if (!v) return false;
    // in a demo or a trial no role moves (link_desk.js): the reason instead of a press that does nothing
    const ln = lines(p, v), wait = SHOW[v.show] && (ln.act === 'give' || (ln.act && v.given.length)) ? SHOW[v.show]() : null;
    p.label(cv, x, y, 'CAT LINK', w);
    p.tx(cv, ln.text, x, y + 36, 24, ln.warn ? C.amber : C.text, { font: 'bold', maxW: w });
    if (ln.act) p.button(cv, x, y + 48, w, 60, ln.act === 'give' ? L('Hand over to Cat Link') : L('Record here again'), () => { if (stopped) ask(p, v, ln.act); p.kick(); }, 'srv:link', { disabled: !stopped || !!wait, primary: !!ln.warn && ln.act === 'back' });
    p.note(cv, x, y + (ln.act ? 134 : 66), wait || ln.note, w, { lines: 1 });
    return true;
}

module.exports = { viewOf, given, theirs, camsKey, recOn, recPut, recLine, camsLine, main, lostLine, lines, block };
