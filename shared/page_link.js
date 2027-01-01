'use strict';
/**
 * page_link.js - the page's words for what the app Cat Link does in Cat Clusters' place (0.46.0; page.link: shared/link_desk.js). No view of its own:
 * the block on «Сервер» (page_server.js), and the lines of «Самописец» and «Камеры». Without Cat Link, and with nothing given, every one of them is null
 * and the pages are as they were.
 *
 *   viewOf(p)          the desk's view, or null       given(p, role)      Cat Link has it, or is letting go of it
 *   camsKey(p)         the setting that switches the camera warnings on this page: 'camsOn', once given 'camsDraw'
 *   recLine(p)         { text, short, warn } while the recording is given, else null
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
const camsKey = (p) => (given(p, 'cams') ? 'camsDraw' : 'camsOn');

/** Cat Link says that its own switch of this role is off. */
const off = (v, r) => !!(v.off && v.off[r]);
/** Cat Link says that it cannot write a trip. */
const cannot = (v) => v.trouble === 'flash' || v.trouble === 'store';
function recLine(p) {
    const v = p && p.link ? viewOf(p) : null;
    // the word on who records is damaged: here and on «Сервер» the same
    if (v && v.lost) return { text: L('Not known who records: More › Server'), short: L('not known who records'), warn: true };
    if (!given(p, 'rec')) return null;
    if (v && v.back) return waiting(v, 'rec');
    // (no room for our word is no room for Cat Link's: it may record and cannot say so; or something lies at our name, and it does not)
    if (v && v.silent && v.mute) return { text: L('iDrive\'s memory takes no data: trips may not be recorded'), short: L('iDrive\'s memory takes no data'), warn: true };
    if (v && v.here && off(v, 'rec')) return { text: L('The recording is switched off in Cat Link'), short: L('switched off in Cat Link'), warn: true };
    if (v && v.here && !v.holds.rec && v.trouble === 'flash') return { text: L('Cat Link has no room: no trips recorded'), short: L('Cat Link has no room'), warn: true };
    if (v && v.here && v.silent) return { text: L('Cat Link does not record the trips'), short: L('Cat Link does not record'), warn: true };
    if (!v || v.silent) return { text: L('Cat Link is silent: no trips recorded'), short: L('Cat Link is silent'), warn: true };
    if (v.starting) return { text: L('Waiting for Cat Link'), short: L('Waiting for Cat Link'), warn: false };
    if (cannot(v)) return { text: L('Cat Link cannot save the trips'), short: L('Cat Link cannot save'), warn: true };
    return { text: L('Cat Link records the trips'), short: L('Cat Link records'), warn: false };
}
/** Ours does not begin yet, and why (link_desk.js may()). */
function waiting(v, role) {
    const why = (v.wait || {})[role];
    if (v.mute || why === 'shm') return role === 'rec' ? { text: L('iDrive\'s memory takes no data: the recording waits'), short: L('iDrive\'s memory takes no data'), warn: true }
        : { text: L('iDrive\'s memory takes no data: no camera warnings'), short: L('iDrive\'s memory takes no data'), warn: true };
    if (why === 'flash') return { text: role === 'rec' ? L('No room on the flash: the recording waits') : L('No room on the flash: no camera warnings'), short: L('no room on the flash'), warn: true };
    return { text: L('Cat Link is letting go…'), short: L('Cat Link is letting go…'), warn: false };
}
function camsLine(p) {
    const v = p && p.link && given(p, 'cams') ? viewOf(p) : null;
    if (!v) return null;
    if (v.back && (v.wait || {}).cams) { const w = waiting(v, 'cams'); return w.warn || v.long ? w : null; }
    if (v.silent && !v.holds.cams) return v.mute ? { text: L('iDrive\'s memory takes no data: no camera warnings'), warn: true } : { text: v.here ? L('Cat Link warns of no cameras') : L('Cat Link is silent: no camera warnings'), warn: true };
    if (v.here && off(v, 'cams')) return { text: L('The cameras are switched off in Cat Link'), warn: true };
    return v.here && v.dead ? { text: L('Cat Link warns of no cameras'), warn: true } : null;
}
function main(p) {
    const v = p && p.link ? viewOf(p) : null;
    if (!v) return null;
    const r = recLine(p), c = camsLine(p), rec = r && (r.warn || (v.back && v.long)) ? r : null;
    if (rec && c && v.silent && !v.here && !v.mute) return L('Cat Link is silent: no trips, no camera warnings');
    if (rec || c) return (rec || c).text;
    if (v.given.indexOf('rec') >= 0 && v.here && (v.trouble === 'key' || v.trouble === 'server')) return L('Cat Link cannot send the trips: look into it');
    return null;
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
/** { text, warn, note, act: 'give' | 'back' | null } */
function lines(p, v) {
    if (v.lost) return { text: L('Not known who records'), warn: true, act: 'back', note: L('The note on it is damaged. Nothing moves until you press.') };
    if (v.mute && (v.back || v.ok || v.given.length)) return { text: L('iDrive\'s memory takes no data'), warn: true, act: v.back ? null : 'back', note: v.silent ? L('Trips may not be recorded. Restart iDrive.') : L('Nothing goes over. Restart iDrive.') };
    if (v.back) { const wr = waiting(v, v.wait && v.wait.rec ? 'rec' : 'cams'); return wr.warn ? { text: wr.text, warn: true, act: null, note: FULL() } : { text: wr.text, note: L('It ends its trip, then Cat Clusters records.'), act: null }; }
    const rl = p && v.given.indexOf('rec') >= 0 && v.here ? recLine(p) : null;
    if (rl && (off(v, 'rec') || v.silent)) return { text: rl.text, warn: true, act: 'back', note: L('Look into Cat Link.') };
    if (v.silent) return { text: v.here ? L('Cat Link does not take it up') : L('Cat Link is silent'), warn: true, act: 'back',
        note: (v.given.indexOf('rec') >= 0 ? L('No trips are recorded.') : L('Look whether it runs.')) + (v.seenAt ? ' ' + L('Last seen {0}', when(p, v.seenAt)) : '') };
    if (v.given.length) {
        const cams = v.given.indexOf('cams') >= 0, rec = v.given.indexOf('rec') >= 0;
        if (rec && !v.starting && cannot(v)) return { text: L('Cat Link cannot save the trips'), warn: true, act: 'back', note: L('Look into Cat Link.') };
        if (cams && !v.starting && v.here && off(v, 'cams')) return { text: L('The cameras are switched off in Cat Link'), warn: true, act: 'back', note: L('Look into Cat Link.') };
        if (cams && !v.starting && v.dead) return { text: L('Cat Link warns of no cameras'), warn: true, act: 'back', note: L('Look into Cat Link.') };
        return { text: v.starting ? L('Waiting for Cat Link') : rec ? L('Cat Link records the trips') : L('Handing over to Cat Link'), act: 'back',
            note: v.full ? FULL() : cams ? (v.waiting ? N(v.waiting, 'The cameras are its too. {0} trip to be sent', 'The cameras are its too. {0} trips to be sent') : L('The cameras are its too.')) : v.shadow > 0 ? L('Cameras: comparing, {0} of {1}', v.shadow, v.need) : L('The cameras stay here until they are compared.') };
    }
    if (v.late) return { text: L('The two minutes are over'), note: L('Hand over once more, then press "Take" in Cat Link.'), act: 'give' };
    if (v.ok && !v.taken) return { text: L('Open Cat Link and press "Take"'), note: v.full ? FULL() : L('You have two minutes for it.'), act: 'back' };
    if (v.ok && !v.here) return { text: L('Waiting for Cat Link'), note: L('It has taken this up. Open it if it is closed.'), act: 'back' };
    if (v.ok) return { text: L('Handing over to Cat Link'), note: v.full ? FULL() : v.why && WHY[v.why] ? WHY[v.why]() : L('Waiting for Cat Link'), act: 'back' };
    return { text: L('Cat Link is installed'), note: L('It can record the trips in place of Cat Clusters.'), act: 'give' };
}
function ask(p, v, act) {
    const run = () => {
        let no = null;
        try { no = p.link[act](); } catch (e) { p.ctx.log.warn('page: link ' + act + ': ' + (e && e.message || e)); }
        if (no) p.ask({ title: act === 'give' ? L('Nothing was handed over') : L('Nothing was taken back'), lines: [(REFUSED[no] || REFUSED.notP)()], yes: L('Got it'), one: true, run() {} });
        p.kick();
    };
    if (act === 'give') p.ask({ title: L('Hand over to Cat Link?'), yes: L('Hand over'), no: L('Cancel'), run,
        lines: [v.noshadow ? L('It takes the trips, the faults and the cameras. One button here takes it all back.')
            : L('It takes the trips and the faults; the cameras later, once both warn alike. One button here takes it all back.'),
        L('Then open Cat Link and press "Take": you have two minutes for it.')] });
    else p.ask({ title: L('Record here again?'), yes: L('Record here'), no: L('Cancel'), run,
        lines: [L('Cat Clusters records the trips, warns of cameras and carries the faults again. Cat Link sends what it still has.')] });
}
function block(p, cv, x, y, w, stopped) {
    const v = viewOf(p);
    if (!v) return false;
    // in a demo or a trial no role moves (link_desk.js): the reason instead of a press that does nothing
    const ln = lines(p, v), wait = SHOW[v.show] && (ln.act === 'give' || (ln.act && v.given.length)) ? SHOW[v.show]() : null;
    p.label(cv, x, y, 'CAT LINK', w);
    p.tx(cv, ln.text, x, y + 36, 24, ln.warn ? C.amber : C.text, { font: 'bold', maxW: w });
    if (ln.act) p.button(cv, x, y + 48, w, 60, ln.act === 'give' ? L('Hand over to Cat Link') : L('Record here again'), () => { if (stopped) ask(p, v, ln.act); p.kick(); }, 'srv:link', { disabled: !stopped || !!wait, primary: !!ln.warn });
    p.note(cv, x, y + (ln.act ? 134 : 66), wait || ln.note, w, { lines: 1 });
    return true;
}

module.exports = { viewOf, given, camsKey, recLine, camsLine, main, lostLine, lines, block };
