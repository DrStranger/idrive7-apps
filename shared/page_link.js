'use strict';
/**
 * page_link.js - the page's words for what the app Cat Link does in Cat Clusters' place (0.46.0; page.link: shared/link_desk.js). No view of its own:
 * the block on «Сервер» (page_server.js), and the lines of «Самописец» and «Камеры». Without Cat Link, and with nothing given, every one of them is null
 * and the pages are as they were.
 *
 *   viewOf(p)          the desk's view, or null       given(p, role)      Cat Link has it, or is letting go of it
 *   camsKey(p)         the setting that switches the camera warnings on this page: 'camsOn', once given 'camsDraw'
 *   recLine(p)         { text, short, warn } while the recording is given, else null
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

/** Cat Link says that it cannot write a trip. */
const cannot = (v) => v.trouble === 'flash' || v.trouble === 'store';
function recLine(p) {
    if (!given(p, 'rec')) {
        // the word on who records is damaged, and here nobody does
        const v = p && p.link ? viewOf(p) : null;
        return v && v.lost && p.kget('recOn') !== true ? { text: L('Not known who records: More › Server'), short: L('not known who records'), warn: true } : null;
    }
    const v = viewOf(p);
    if (v && v.back && v.mute) return { text: L('iDrive\'s memory takes no data: the recording waits'), short: L('iDrive\'s memory takes no data'), warn: true };
    // (no room for our word is no room for Cat Link's: it may record and cannot say so; or something lies at our name, and it does not)
    if (v && v.silent && v.mute) return { text: L('iDrive\'s memory takes no data: trips may not be recorded'), short: L('iDrive\'s memory takes no data'), warn: true };
    if (!v || v.silent) return { text: L('Cat Link is silent: no trips recorded'), short: L('Cat Link is silent'), warn: true };
    if (v.back) return { text: L('Cat Link is letting go…'), short: L('Cat Link is letting go…'), warn: false };
    if (v.starting) return { text: L('Waiting for Cat Link'), short: L('Waiting for Cat Link'), warn: false };
    if (cannot(v)) return { text: L('Cat Link cannot save the trips'), short: L('Cat Link cannot save'), warn: true };
    return { text: L('Cat Link records the trips'), short: L('Cat Link records'), warn: false };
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
    flash: () => L('There is no room on the flash to write this down. Free some and try again.'),
    shm: () => L('iDrive\'s memory takes no data, and Cat Link cannot be told. Restart iDrive (hold the volume button for about 30 s) and try again.'),
};
const FULL = () => L('No room to write it down: trying again');
/** { text, warn, note, act: 'give' | 'back' | null } */
function lines(p, v) {
    if (v.lost) return { text: L('Not known who records'), warn: true, act: 'back', note: L('The note on it is damaged. Nothing moves until you press.') };
    if (v.mute && (v.back || v.ok || v.given.length)) return { text: L('iDrive\'s memory takes no data'), warn: true, act: v.back ? null : 'back', note: v.silent ? L('Trips may not be recorded. Restart iDrive.') : L('Nothing goes over. Restart iDrive.') };
    if (v.back) return { text: L('Cat Link is letting go…'), note: L('It ends its trip, then Cat Clusters records.'), act: null };
    if (v.silent) return { text: L('Cat Link is silent'), warn: true, act: 'back',
        note: (v.given.indexOf('rec') >= 0 ? L('No trips are recorded.') : L('Look whether it runs.')) + (v.seenAt ? ' ' + L('Last seen {0}', when(p, v.seenAt)) : '') };
    if (v.given.length) {
        const cams = v.given.indexOf('cams') >= 0, rec = v.given.indexOf('rec') >= 0;
        if (rec && !v.starting && cannot(v)) return { text: L('Cat Link cannot save the trips'), warn: true, act: 'back', note: L('Look into Cat Link.') };
        if (cams && !v.starting && v.dead) return { text: L('Cat Link warns of no cameras'), warn: true, act: 'back', note: L('Look into Cat Link.') };
        return { text: v.starting ? L('Waiting for Cat Link') : rec ? L('Cat Link records the trips') : L('Handing over to Cat Link'), act: 'back',
            note: v.full ? FULL() : cams ? (v.waiting ? N(v.waiting, 'The cameras are its too. {0} trip to be sent', 'The cameras are its too. {0} trips to be sent') : L('The cameras are its too.')) : v.shadow > 0 ? L('Cameras: comparing, {0} of {1}', v.shadow, v.need) : L('The cameras stay here until they are compared.') };
    }
    if (v.late) return { text: L('The two minutes are over'), note: L('Hand over once more, then press "Take" in Cat Link.'), act: 'give' };
    if (v.ok && !v.taken) return { text: L('Open Cat Link and press "Take"'), note: v.full ? FULL() : L('You have two minutes for it.'), act: 'back' };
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

module.exports = { viewOf, given, camsKey, recLine, lines, block };
