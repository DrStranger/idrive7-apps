'use strict';
/**
 * lines.js - what the page says of facts.js: the line on top, the rows of the three views with their cards, the amber foot, the questions. Words and pictures by name,
 * no drawing and no doing: a button is { id, label, blue, grey }, page.js knows what the id does.
 *
 *   line(w)     { tone, text, dim }, or a button { tone, text, act, go: id | null, look: card }
 *   rows(w, v)  v: 'main' | 'cams' | 'set': [{ key, label, value, amber, pic (small), look: card, view, acts, sw, grey, side }]
 *   keep(w)     the rule about removing, at the foot of the list, in every state with trips here
 *   card        { pic, name, desc: [], steps: [], foot, tone, acts: [] } or { list, lines: [[a, b]], desc, acts }
 *   ask(what, w)  { title, lines, yes, no, calm }      calm: it takes something away, so nothing is blue and the controller stands on «Отмена»
 *   options(k)  { title, list: [[value, text]] }
 * The words are those of the approved design, state by state. Plain Node 8 (the car's 8.16.2).
 */
const S = require('./page_style');
const T = require('./words');

const { C } = S, { L, N } = T;
const card = (pic, name, desc, foot, tone, more) => Object.assign({ pic, name, desc: desc ? [].concat(desc) : [], steps: [], foot: foot || null, tone: tone || C.dim, acts: [] }, more);
const NEED = 20;

/* ---------------- buttons ---------------- */

/** What may only be pressed parked is grey while driving and says so. */
const parked = (w, id, label, blue) => (w.drive ? { id, label: L('atPark', label), grey: true } : { id, label, blue: blue === true });
const net = (w, blue) => parked(w, 'net', w.seek && w.seek !== 'go' ? L('findAgain') : L('find'), blue);
const again = (w, blue) => parked(w, 'again', L('again'), blue);
const addr = (w, label, blue) => parked(w, 'addr', label, blue);
const list = (w, a) => (w.canSeek ? a : []);

/* ---------------- short answers ---------------- */

const WHY = { trip: ['moveTrip', 'moveTripV', 'moveTrip1', 'moveTrip2'], notP: ['moveP', 'movePV', 'moveP1', 'moveNow'], demo: ['moveDemo', 'moveDemoV', 'moveDemo1', 'moveNow'], trial: ['moveTrial', 'moveTrialV', 'moveTrial1', 'moveNow'],
    soon: ['moveSoon', 'moveSoonV', 'moveSoon1', 'moveNow'], room: ['moveRoom', 'moveRoomV', 'stop1', 'moveNow'] };
WHY.moving = WHY.notP;
const why = (w) => WHY[w.why];
/** Who records, in the dim half of the line, while it is not Cat Link. */
const WHO = { cc: 'ccWrites', ccoff: 'tripsNot', ccsoon: 'tripsYet', quiet: 'tripsNot', none: 'tripsYet', unknown: 'lookingDim' };
const who = (w) => L(WHO[w.by] || 'already');
const moves = (w) => (w.other ? L('otherDim') : w.low ? L('lowDim') : w.why ? (w.by === 'unknown' ? L('lookingDim') : L(why(w)[0])) : w.recOn ? L('already') : L('recOffDim'));
/** The two apps, as they are now: a card that shows both shows this. Without Cat Clusters there are no two. */
const both = (w) => (w.alone || w.gone ? ['trips', w.recs ? 'ok' : 'none'] : ['apps', w.phase === 'old' ? 'old' : w.by !== 'us' ? { cc: 'on2', ccoff: 'off2', quiet: 'mute', none: 'gone', ccsoon: 'back' }[w.by] || 'unk' : w.mute ? (w.recs ? 'mute2' : 'mute3') : w.recs ? 'on' : w.recOn ? 'gone' : 'off']);
const own = (w) => w.own;
const codeless = (w) => !w.paired || w.key !== null;
const at = (w, ms, bare) => (w.off === null || !ms ? null : T.whenText(ms, w.now, w.off, w.clock === '12h', bare));
const far = (w, km) => (w.units === 'us' ? L('mi', Math.round(km * 0.6214)) : L('km', Math.round(km)));
/** Where some was lost (also when he has read it), or refused, not a word says that all of it is on the server: the same line in other words. */
const all = (w, k) => L(w.erased || w.once || w.kept ? k + 'L' : k);
/** What is lost, a line for each reason as the store counts it; of erased and unwritten pieces the first says since when. */
const LOSS = [['room', 'erased'], ['full', 'notRoom'], ['write', 'notWrite'], ['end'], ['gap'], ['old', 'lostOld']];
function losses(w) {
    const e = w.erased, more = (t, n) => (n > 0 ? L('andTrips', t, n) : t), one = (k, t) => (t > 1 ? L('andTrips', L(k), t) : L(k));
    const out = !e ? [] : LOSS.map((x) => { const c = e[x[0]];
        if (x[0] === 'end') return !c.t ? null : c.t > 1 || !c.at || w.off === null ? one('cutEnd', c.t) : L('cutAt', at(w, c.at));
        if (x[0] === 'gap') return c.t ? one('cutGap', c.t) : null;
        return c.p > 0 || c.t > 0 ? more(L(x[1], N('pieces', c.p)), c.t) : null; }).filter((t) => t);
    if (out.length && e.since && w.off !== null && ['room', 'full', 'write'].some((k) => e[k].p > 0 || e[k].t > 0)) out[0] = L('since', out[0], dayOf(w, e.since));
    return out;
}
/** Of all that is lost: erased for want of room, seconds only, or anything. */
const sort = (w) => { const e = w.erased, is = (k) => e[k].p > 0 || e[k].t > 0, n = ['room', 'full', 'write', 'end', 'gap', 'old'].filter(is); return n.length === 1 && n[0] === 'room' ? 'gone' : n.length === 1 && n[0] === 'gap' ? 'goneGap' : 'goneAny'; };
/** It can wait: not said where room runs out, or where some is lost already. */
const calm = (w, k) => (w.low ? L('low') : w.erased ? null : L(k));
/** The trips from before the hand-over, by Cat Clusters' word (k: how it is said that it still sends some); null: nothing to say of them. */
const before = (w, k) => (w.old === null ? null : w.old ? L(k, w.old) : w.oldLost ? (w.oldLost.trips ? L('oldLost', w.oldLost.trips) : L('oldLost0', w.oldLost.segs)) : null);
/** The button over there would be refused at this moment: why. */
const noNow = (w) => (w.no ? L('no_' + w.no) : null);
const kept = (w) => (w.wait ? L('keptN', w.wait) : w.recs ? L('keptNew') : all(w, 'keptNone'));
const writes = (w) => (!w.recs ? kept(w) : w.wait ? L('writesN', w.wait) : L('writes'));
const lastSeen = (w) => { const t = at(w, w.seen); return t ? L('lastSeen', t) : w.seen ? L('seenOnce') : L('neverSeen'); };
const dayOf = (w, ms) => (ms ? T.whenText(ms, ms + 9 * 86400000, w.off || 0, false, true) : null);

/* ---------------- what is wrong ---------------- */

/** These go by themselves, he has nothing to do: what the row says of them. */
const SELF = { clock: 'vClock', noAnswer: 'vAgain', pErr: 'vAgain' };
/** The way to the server, when more than a network is missing: [title, what to do]. */
const AWAY = { tls: ['tls', 'dns1', 'tls1'], dns: ['dns', 'dns1'], clock: ['clockBad', 'clockBad1'], full: ['full', 'full1'], noAnswer: ['noAnswer', 'noAnswer1'], pOff: ['pOff', 'pOff1'], pPage: ['pPage', 'dns1'], pBusy: ['pBusy', 'pBusy1'], pErr: ['pErr', 'noAnswer1'] };
const away = (w) => { const a = AWAY[w.trouble], self = SELF[w.trouble]; return card(['server', self ? 'wait' : 'bad'], L(a[0]), a.slice(1).map((k) => L(k)), w.paired ? L('inCar') : calm(w, 'later'), C.live, { acts: a[1] === 'dns1' ? [addr(w, L('aOther'))] : [] }); };
/** What the search says, in the card where it was pressed. */
function seekLook(w) {
    const bad = (name, desc, steps, acts) => card(['server', 'bad'], L(name), desc ? L(desc) : null, L('inCar'), C.live, { steps: steps || [], acts: acts === false ? [] : [net(w, true)] });
    if (w.seek === 'go') return card(['server', 'wait'], L('seeking'), L('seeking1'), L('inCar'), C.blueHi);
    if (w.seek === 'joinfail') return bad('joinFail', 'joinFail1');
    if (w.seek === 'off' || w.seek === 'nouplink') return bad('wifiOff', 'wifiOff1');
    if (w.seek === 'nosaved') return bad('noSaved', 'noSaved1');
    if (w.seek === 'nohelper') return bad('noHelper', 'noHelper1');
    if (w.seek === 'noscan' || w.seek === 'starting') return bad('busy', 'busy1');
    return bad('notFound', null, [L('net1'), L('nf2'), L('nf3')]);
}
const lostLook = (w) => card(['server', 'bad'], L('lost', N('days', w.days)), null, writes(w), C.live, { steps: [L('lost1'), L('lost2')].concat(w.canSeek ? [L('net3')] : []), acts: list(w, [net(w, true)]) });
const PROB = {
    days: (w) => ({ text: L('lost', N('days', w.days)), val: L('vLost'), look: lostLook(w) }),
    refused: (w) => ({ text: own(w) ? L('camsDead') : L('refused'), val: L('vRefused'), look: card(['server', 'bad'], L('refused'), own(w) ? L('noCams') : null, writes(w), C.live, { steps: [L('again1'), L('again2')], acts: [again(w, true)] }) }),
    off: (w) => ({ text: own(w) ? L('camsDead') : L('cut'), val: L('vOff'), look: card(['server', 'none'], L('cut'), own(w) ? L('noCams') : null, kept(w), C.live, { steps: [L('again1'), L('again2')], acts: [again(w, true)] }) }),
    ring: (w) => ({ text: L('ring'), trips: lostV(w), look: roomLook(w, ['trips', 'bad'], L('room'), [L('ring1')].concat(losses(w))) }),
    // before it happens
    low: (w) => ({ text: L('low'), trips: L('tWait', w.wait), small: ['trips', 'wait', w.wait], look: roomLook(w, ['trips', 'wait', w.wait], L('low'), [L('left', w.left), L('low1')].concat(w.by === 'us' && !w.recOn ? [L('tNewNot')] : [])) }),
    // it happened: until he has said that he read it
    gone: (w) => ({ text: L(sort(w)), look: card(['trips', 'bad'], L(sort(w)), losses(w).concat(w.low ? [L('left', w.left)] : w.erased.room.p > 0 && w.by === 'us' && w.recs ? [L('gone2')] : []), w.wait ? L('waiting', w.wait) : null, C.amber, { acts: [parked(w, 'seen', L('gotIt'), true)] }) }),
    // our flash takes nothing: what waits in memory is nowhere else
    stop: (w) => ({ text: L(w.recOn && w.by === 'us' ? 'stop' : 'heldT'), trips: L(w.recOn && w.by === 'us' ? 'tOff' : 'moveRoomV'), look: roomLook(w, ['trips', 'bad'], L(w.recOn && w.by === 'us' ? 'stop' : 'heldT'), [L('stop1')].concat(heldOf(w)), [L('freeApp')]) }),
    write: (w) => ({ text: L(w.recOn && w.by === 'us' ? 'stop' : 'heldT'), trips: L(w.recOn && w.by === 'us' ? 'tOff' : 'tHeld'), look: card(['trips', 'bad'], L(w.recOn && w.by === 'us' ? 'stop' : 'heldT'), [L('write1')].concat(heldOf(w)), w.wait ? L('waiting', w.wait) : null, C.amber, { steps: [L('write2'), L('write3')] }) }),
    // nor the grant: it cannot become ours
    full: (w) => ({ small: w.by === 'none' || w.by === 'ccoff' ? null : ['trips', 'none'], text: L(w.by === 'none' ? 'stop' : 'takeNo'), trips: L(w.by === 'none' || w.by === 'ccoff' ? 'tOff' : w.by === 'cc' ? 'tCC' : 'tripsV'), look: card(w.by === 'none' && !w.alone ? ['apps', 'gone'] : w.by === 'none' ? ['trips', 'bad'] : both(w), L(w.by === 'none' ? 'stop' : 'takeNo'),
        [L(w.flash === 'write' ? 'write0' : 'stop1')].concat(w.by === 'cc' ? [L('moveNow')] : w.by === 'ccoff' ? [L('tCCoffN')] : w.by === 'none' ? [] : [L('unk1')]), w.wait ? L('waiting', w.wait) : null, C.amber, { steps: w.flash === 'write' ? [L('write2')] : [L('freeApp'), L(w.by === 'none' ? 'freeThen' : 'freeMove')] }) }),
    // our word is not written: Cat Clusters hears nothing, and we may not hear it
    shm: (w) => ({ text: own(w) && w.camsOn ? L('camsDead') : L('shm'), look: card(both(w), L('shm'), L('shm1'), w.by === 'us' && w.recs ? L('writes') : null, C.live, { steps: [L('shm2'), L('shm3')] }) }),
    silent: (w) => ({ text: L('camsDead'), look: w.gone ? card(['place', 'none'], L('cNeedN'), L('cNeed1'), w.recs ? L('writes') : null, C.live, { steps: [L('getCC')] })
        : card(both(w), L('silent'), L('silent1'), w.recs ? L('writes') : null, C.live, { steps: [L('how1'), L('noCC')] }) }),
    // the recording is Cat Clusters', and nobody records
    mute: (w) => ({ text: L('stop'), trips: L('tOff'), look: card(['apps', 'mute'], L('silent'), L('mute1'), w.wait ? L('waiting', w.wait) : null, C.amber, { steps: [L('how1'), L('noCC')] }) }),
    lost: (w) => ({ text: L('stop'), trips: L('tOff'), look: card(['apps', 'gone'], L('goneN'), L('gone1'), w.wait ? L('waiting', w.wait) : null, C.amber, { steps: [L(w.path ? 'inServer' : 'inServerB'), L('retake'), L('regive')] }) }),
    late: (w) => ({ text: L('lateN'), look: card(both(w), L('lateN'), w.by === 'ccoff' ? L('tCCoffN') : w.by === 'cc' ? L('late1') : null, noNow(w) || (w.wait ? L('waiting', w.wait) : null), C.blueHi, { steps: [L(w.path ? 'inServer' : 'inServerB'), L('give2'), L('take2')] }) }),
};
const lostV = (w) => (!w.erased ? L('ringV') : sort(w) === 'gone' ? (w.erased.trips ? L('ringN', w.erased.trips) : L('ringV')) : L(sort(w) === 'goneGap' ? 'gapV' : 'goneV'));
const heldOf = (w) => (w.held ? [L('held', N('pieces', w.held))] : []);
/** Room runs out, or has: what makes some. Without a server the first thing is one. */
const roomLook = (w, pic, name, desc, first) => (w.host ? card(pic, name, desc, w.wait ? L('waiting', w.wait) : null, C.amber, { steps: (first || []).concat([L('lost1')]).concat(w.canSeek && !first ? [L('net3')] : []), acts: list(w, [net(w, true)]) })
    : card(pic, name, desc, w.wait ? L('waiting', w.wait) : null, C.amber, { steps: (first || []).concat([L('needOwn1')]), acts: [addr(w, L('type'), true)] }));
/** An old Cat Clusters: before anything was handed over, and put back after it. */
const oldLook = (w) => (w.lost ? card(['apps', 'old'], L('old'), [L('down1'), L('down2')], w.wait ? L('waiting', w.wait) : null, C.amber, { steps: [L('down3'), L('down4')] })
    : card(['apps', 'old'], L('oldFirst'), L('old1'), w.by === 'cc' ? L('oldFoot') : null, C.live, { steps: [L('old2'), L('how2')] }));
const camWhy = (w) => (codeless(w) ? ['waitsBase', 'cBaseCode'] : w.cams === 'part' ? ['partDim', 'write2'] : w.cams === 'pos' ? ['waitsGps', 'cPos'] : ['waitsBase', 'cBase']);
const dead = (w) => own(w) && w.camsOn && !w.law && (w.cams !== null || codeless(w));
/** Cat Clusters says that they are off there, and they are ours: it draws nothing. */
const ccLook = () => card(['place', 'none'], L('camsDead'), L('cOffIn'), L('cOffCC'), C.amber);

/* ---------------- the line ---------------- */

function line(w) {
    const p = w.phase, btn = (tone, text, look, act, go) => ({ tone, text, act: act || L('whatDo'), go: go || null, look }), say = (tone, text, dim) => ({ tone, text, dim: dim || null });
    if (p === 'broken') return say(C.amber, L('broken'), L('brokenDim'));
    if (p === 'old' && !w.prob) return btn(C.amber, w.lost ? L('stop') : L('old'), oldLook(w));
    if (w.prob) { const x = PROB[w.prob](w); return btn(w.prob === 'late' ? C.blueHi : C.amber, x.text, w.seek && ['refused', 'off', 'write', 'stop', 'silent', 'mute', 'lost', 'late', 'shm', 'gone', 'full'].indexOf(w.prob) < 0 ? seekLook(w) : x.look); }
    if (p === 'unknown') return say(C.dim, L('looking'), L('lookingDim'));
    if (p === 'fresh') return say(C.dim, L('notLinked'), who(w));
    if (p === 'alone') return say(C.dim, L('noServer'), w.recOn ? L('tripsWait') : L('tripsNot'));
    if (p === 'offer') return btn(C.blueHi, L('offer'), takeLook(w), L('take'), w.drive ? null : 'take');
    if (p === 'other') return say(C.blueHi, L('other'), L('otherDim'));
    if (w.drive && (p === 'opening' || p === 'code')) return own(w) ? say(C.amber, L('codeLeft'), L('codeDead')) : say(C.blueHi, L('codeLeft'), w.low ? L('lowDim') : L('codeAtPark'));
    if (p === 'opening' && !w.net) return btn(C.amber, L('noNet'), w.seek ? seekLook(w) : noNetLook(w));
    if (p === 'opening' && w.trouble) return btn(C.amber, L(AWAY[w.trouble][0]), away(w));
    if (p === 'opening') return own(w) ? say(C.amber, L('codeLeft'), L('codeDead')) : say(C.blueHi, L('codeLeft'), moves(w));
    if (p === 'code') return say(C.blueHi, L('acceptCode'), moves(w));
    if (p === 'back') return w.wait ? say(C.blueHi, L('waiting', w.wait), L({ cc: 'newByCC', ccoff: 'newNot', ccsoon: 'newYet', none: 'newYet' }[w.by] || 'lookingDim')) : w.kept ? say(C.amber, L('keptBy', w.kept), L('keptByDim')) : say(C.green, all(w, 'sentAll'), w.by === 'cc' ? L('mayGo') : who(w));
    if (dead(w) && w.cams === 'cc' && !codeless(w)) return btn(C.amber, L('camsDead'), ccLook());
    if (dead(w)) return say(C.amber, L('camsDead'), L(camWhy(w)[0]));
    if (w.why && w.by === 'unknown') return say(C.dim, L('looking'), L('lookingDim'));
    if (w.done) return say(C.green, L('ready'), moves(w));
    if (w.why) return say(C.green, L('works'), moves(w));
    if (!w.recOn) return say(C.dim, L('recOff'), w.wait ? L('newNot') : L('tripsNot'));
    if (w.rec) return say(C.red, L('recording'), w.wait ? L('more', w.wait) : all(w, 'restSent'));
    if (w.wait) return w.trouble ? btn(C.amber, L(AWAY[w.trouble][0]), away(w)) : say(C.blueHi, L('waiting', w.wait), L('whenNet'));
    if (w.kept) return say(C.amber, L('keptBy', w.kept), L('keptByDim'));
    return say(C.green, L('works'), before(w, 'oldBy') || all(w, 'allSent'));
}
const noNetLook = (w) => card(['server', 'bad'], L('noNet'), null, calm(w, 'netFoot'), C.live, { steps: [L('net1'), L('net2')].concat(w.canSeek ? [L('net3')] : []), acts: list(w, [net(w, true)]) });
const takeLook = (w) => ({ list: L('takes'), lines: [['takes1', w.offerHost === false ? 'takes1n' : 'takes1v'], ['takes2', 'takes2v'], ['takes3', 'takes3v'], ['takes4', 'takes4v'], ['takes5', 'takes5v']].map((x) => [L(x[0]), L(x[1])]), desc: null, acts: [parked(w, 'take', L('take'), true)] });

/** Not a word about removing it, where nothing lies here. */
function keep(w) {
    if (!w.wait && w.kept) return L('keepKept', w.kept);
    if (!w.wait) return w.rec && !w.ill ? L('keepRec') : null;
    return w.phase === 'back' ? L('keep0', w.wait) : L('keep', w.wait);
}

/* ---------------- the first view ---------------- */

const row = (key, label, value, pic, look, more) => Object.assign({ key, label, value, pic, look, acts: !!(look && look.acts && look.acts.some((a) => !a.grey)) }, more);

/** That the address does not lie on the flash yet is said beside whatever else the row says. */
function serverRow(w) { const r = serverOf(w); if (w.unkept && r.look && r.look.desc) r.look.desc.push(L('unkept')); return r; }
function serverOf(w) {
    const p = w.phase, R = (value, m, look, amber) => row('server', L('server'), value, ['server', m], look, { amber: !!amber });
    if (p === 'broken') return R(L('vNone'), 'none', card(['server', 'none'], L('broken'), L('broken1')));
    if (w.seek && (w.mine || p === 'back')) return R(w.seek === 'go' ? L('vSeek') : L('vNotFound'), w.seek === 'go' ? 'wait' : 'bad', seekLook(w), w.seek !== 'go');
    if (w.key) return R(PROB[w.key](w).val, w.key === 'off' ? 'none' : 'bad', PROB[w.key](w).look, true);
    if (p === 'alone') return R(L('vUnset'), 'none', card(['server', 'none'], L('noServer'), L('needOwn'), null, null, { acts: [addr(w, L('type'), true)] }));
    // no room left: the row says why nothing goes away (LOST_DAYS of facts.js)
    if (['ring', 'low', 'stop'].indexOf(w.prob) >= 0 && !w.net && w.days >= 2) return R(L('vLost'), 'bad', lostLook(w), true);
    if (w.prob === 'days') return R(L('vLost'), 'bad', lostLook(w), true);
    if (p === 'old') return R(L('vNone'), 'none', w.prob ? PROB[w.prob](w).look : oldLook(w));
    if (p === 'unknown') return R(L('unk'), 'wait', card(['server', 'wait'], L('looking'), L('unk1'), L('unkF')));
    if (p === 'fresh' || p === 'offer') return R(L('vNone'), 'none', card(['server', 'none'], L('how'), null, noNow(w), C.blueHi, { steps: [L(w.path ? 'how1' : 'how1b'), L('how2path'), L('how3')], acts: [addr(w, L('typeSelf'))] }));
    if (p === 'other') return R(L('vWaitNet'), 'wait', card(['server', 'wait'], L('other'), [L('tOther1'), L('tOther2')], L('nothing'), C.dim, { acts: list(w, [net(w)]) }));
    if (w.drive && (p === 'opening' || p === 'code')) return R(L('vCodePark'), 'wait', card(['server', 'wait'], L('codeLeft'), L('codePark'), calm(w, 'notLost'), C.live));
    if (p === 'opening' && !w.net) return R(L('vNoNet'), 'bad', noNetLook(w), true);
    if (p === 'opening' && w.trouble) return R(L(SELF[w.trouble] || 'vTrouble'), SELF[w.trouble] ? 'wait' : 'bad', away(w), true);
    if (p === 'opening') return R(L('vCode'), 'wait', card(['address', w.host], L('phone'), null, calm(w, 'later'), C.live, { steps: [L('phone1'), L('phone2'), L('phone3')] }));
    if (p === 'code') { const c = w.code.slice(0, 3) + ' ' + w.code.slice(3); return R(L('vCodeIs', c), 'wait', card(['code', c], L('acceptCode'), null, L('codeWait'), C.blueHi, { steps: [L('code1'), L('code2')] })); }
    if (w.done) return R(L('vOk'), 'ok', card(['server', 'ok'], L('ready'), [w.why === 'trip' ? L('done1') : w.why ? L('done1c') : w.recOn ? L('done1b') : L('recOff')].concat(!w.why && !w.recOn ? L('tOff1') : [], w.alone ? [] : [before(w, 'done2') || (w.old === 0 ? L('done2b') : null)].filter((x) => x)), L('doneFoot'), C.live));
    if (w.trouble && w.wait) return R(L(SELF[w.trouble] || 'vTrouble'), SELF[w.trouble] ? 'wait' : 'bad', away(w), true);
    if (w.wait && !w.net) return R(L('vWaitNet'), 'wait', card(['server', 'wait'], L('noNetNow'), lastSeen(w), L('goSelf'), C.blueHi, { acts: list(w, [net(w)]) }));
    return R(L('vOk'), 'ok', card(['server', 'ok'], L('linked'), lastSeen(w), before(w, 'done2') || (w.wait ? L('waiting', w.wait) : w.seen ? all(w, 'allSentF') : null), w.old || w.wait ? C.blueHi : C.live));
}
/** What is lost, and that room runs out, is said beside whatever else the row says; once, and not beside a line that says the opposite. */
function tripsRow(w) {
    const r = tripsOf(w), l = r.look;
    if (w.erased && (w.prob !== 'ring' || w.ill)) l.desc = l.desc.concat(losses(w));
    if (w.low && !w.ill && ['ring', 'low'].indexOf(w.prob) < 0) l.desc.push(L('left', w.left));
    // not read yet: the row says so, unless it has to say that nobody records
    if (w.prob === 'gone') { l.pic = ['trips', 'bad']; l.acts = [parked(w, 'seen', L('gotIt'), true)]; r.acts = !w.drive; if (w.recs || (w.by === 'us' && !w.recOn)) Object.assign(r, { value: lostV(w), amber: true, pic: l.pic }); }
    return r;
}
function tripsOf(w) {
    const p = w.phase, R = (value, m, name, desc, foot, tone, acts, amber) => { const pic = ['trips', m, w.wait]; return row('trips', L('trips'), value, pic, card(pic, name, desc, foot, tone, { acts: acts || [] }), { amber: !!amber }); };
    const goes = codeless(w) ? L(w.key || w.last ? 'tGoCode2' : 'tGoCode') : w.trouble ? L(AWAY[w.trouble][0]) : L('tGo'), go = codeless(w) || w.net ? [] : list(w, [net(w)]);
    const waits = (desc, foot) => R(L('tWait', w.wait), 'wait', L('waiting', w.wait), desc, foot, C.amber, go);
    if (p === 'broken') return R(L('tOff'), 'none', L('broken'), L('broken1'));
    const t = w.by === 'quiet' ? 'mute' : w.by === 'none' && !w.alone && !w.mine && !w.lost ? 'lost' : w.ill || (w.prob && PROB[w.prob](w).trips ? w.prob : null);
    if (w.lost && !t) return w.wait ? waits(goes, L('tOnly')) : R(L('tOff'), 'bad', L('stop'), L('down1'), null, C.dim, null, true);
    if (t) return row('trips', L('trips'), PROB[t](w).trips, PROB[t](w).small || ['trips', 'bad'], PROB[t](w).look, { amber: t !== 'full' || w.by !== 'cc' });
    const ours = w.by === 'us' || w.alone, back = p === 'back' && (w.wait > 0 || w.kept > 0), safe = w.erased || w.oldLost ? before(w, 'tOld') : L('tCC1');
    // not ours: whose it is, as Cat Clusters says it; what waits here after he took it back comes first
    if (!ours && w.by === 'ccoff' && !back) return R(L('tOff'), 'none', L('tCCoffN'), L(w.path ? 'tCCoff1' : 'tCCoff1b'), w.why ? L(why(w)[0]) : null);
    if (!ours && w.by === 'ccsoon' && !back) return R(L('backV'), 'none', L('backN'), [L('back1'), L('moveYet')], w.why ? L(why(w)[0]) : null);
    if (p === 'unknown' || (!ours && w.by === 'unknown' && !back)) return w.by === 'us' && w.recOn ? R(L('tOurs'), 'wait0', L('tOursN')) : R(L('unk'), 'none', L('unkN'), L('unk1'), L('unkF'));
    if (w.other) return R(L('tOtherV'), 'none', L('other'), [L('tOther1'), L('tOther2')], L('nothing'));
    if (p === 'fresh' || p === 'offer' || p === 'old') return R(L('tCC'), 'none', L('tCCn'), safe, p === 'old' ? L('tCCu') : L('tCCf'));
    if (w.why) return R(L(why(w)[1]), 'none', L('moves'), [L(why(w)[2]), L(w.by === 'cc' ? why(w)[3] : 'moveYet')], L('nothing'));
    const refused = () => R(L('keptV', w.kept), 'bad', L('keptBy', w.kept), [L(w.erased || w.once ? 'kept1L' : 'kept1'), L('kept2')].concat(ours && !w.recOn ? [L('tNewNot')] : []), L('tOnly'), C.amber, null, true);
    if (back) { const k = w.wait ? waits(goes, L('tKeep0')) : refused(); if (w.by === 'ccoff' || w.by === 'ccsoon') k.look.desc.push(L(w.by === 'ccoff' ? 'tNewNot' : 'tNewYet')); return k; }
    if (p === 'back') return R(all(w, 'tSent'), 'ok', L('waiting', 0), L('tZero1'), L('tZero'), C.live);
    if (w.rec) { const km = far(w, w.km || 0); return R(L('tRec', km), 'rec', L('recording'), L('tRecLine', km, N('mins', Math.floor((w.secs || 0) / 60))), codeless(w) ? L('tRecFootNo') : L('tRecFoot')); }
    if (w.wait) return waits(w.recOn ? goes : L('tNotNew'), L('tOnly'));
    if (w.kept) return refused();
    if (!w.recOn) return R(L('tOff'), 'none', L('recOff'), L('tOff1'), w.alone && w.first ? L('tNone') : all(w, 'keptNone'));
    if (codeless(w) && !w.last) return R(L('tOurs'), 'wait0', L('tOursN'), p === 'alone' ? L('tOurs1') : L('tOurs2'), L('tNone'));
    if (w.first) return R(L('tNew'), 'none', L('tNewN'), L('tNew1'), w.alone ? null : before(w, 'tOld') || (w.old === 0 ? L('tOld0') : null), w.old ? C.blueHi : w.oldLost ? C.amber : C.live);
    const last = w.last ? at(w, w.last.at, true) : null;
    return R(all(w, 'tSent'), 'ok', all(w, 'tSentN'), last ? L('tLast', last, far(w, w.last.km)) : L('tLastBare'), w.alone ? null : L('tRemove'));
}
function camsRow(w) {
    const p = w.phase, cc = ['place', 'both'], off = ['place', 'none'], R = (value, crossed, look, more) => row('cams', L('cams'), value, crossed === null ? ['count', w.shadow ? w.shadow.n : null] : ['mark', crossed], look, Object.assign({ view: 'cams' }, more)), still = L('cUntil'), fine = L('cFine');
    if (p === 'broken') return R(L('cDead'), true, card(off, L('broken'), L('broken1')), { view: null });
    if (p === 'unknown') return R(L('unk'), null, card(cc, L('unkC'), L('unk1'), L('unkF')), { view: null });
    if (w.alone) return R(L('cNeed'), true, card(off, L('cNeedN'), L('cNeed1'), L('cNeedF')), { view: null });
    if (w.lost) return R(L('cDead'), true, oldLook(w), { amber: true, view: null });
    if (w.prob === 'mute' || (w.prob === 'silent' && !own(w)) || (w.prob === 'lost' && w.theirCams === 'given')) return R(L('cDead'), true, PROB[w.prob](w).look, { amber: true, view: null });
    if (!w.mine && w.theirCams === 'off') return R(L('cOffV'), true, card(off, L('cOffN'), L('cOffCC')), { view: null });
    if (!w.mine) return R(p === 'back' ? L('cBackV') : L('cCC'), false, card(cc, L('cCCn'), L('cCC1'), p === 'back' ? L('cBackF') : L('cCCf')), { view: null });
    if (w.prob === 'shm' && own(w) && w.camsOn) return R(L('cDead'), true, PROB.shm(w).look, { amber: true });
    if (w.prob === 'silent') return R(L('cDead'), true, PROB.silent(w).look, { amber: true });
    if (dead(w) && w.cams === 'cc' && !codeless(w)) return R(L('cDead'), true, ccLook(), { amber: true });
    if (dead(w)) return R(L('cDead'), true, card(off, L('camsDead'), codeless(w) ? L('cDead1') : L(camWhy(w)[1]), codeless(w) ? L('cDeadF') : w.cams === 'part' ? null : L('cSelf'), C.amber), { amber: true });
    if (!w.camsOn || (!own(w) && w.theirCams === 'off')) return R(L('cOffV'), true, card(off, L('cOffN'), own(w) ? L('cOff1') : L('cOffCC'), own(w) ? null : L('cOffF')));
    if (w.law) return R(L('cLawV'), true, card(off, L('cLaw'), L('cLaw1'), L('cLawF')));
    if (own(w)) return R(L('cOnV'), false, card(cc, L('cOnN'), L('cOn1'), w.base && w.base.at ? L('cOnF', dayOf(w, w.base.at)) : L('cOnF0'), C.live));
    if (!w.paired && w.key === null) return R(L('cCodeV'), false, card(cc, L('cCCn'), L('cCode1'), fine, C.live));
    if (w.nosh) return R(L('cAlongV'), false, card(cc, L('cCCn'), w.why ? L('cAlong') : L('cAlongP'), fine, C.live));
    if (w.cams || w.key) { const y = camWhy(w); return R(L('cHold', L(y[0])), false, card(cc, L('cHoldN', L(y[0])), [still, L(y[1])], fine, C.live)); }
    const s = w.shadow;
    return R(s ? L('cCmp', s.n, s.need) : L('cCmpV'), null, card(['shadow', s ? s.n : null], s ? L('cCmpN', s.n, s.need) : L('cCmpN0'), [still, s && s.reset ? L('cCmp2') : L('cCmp1')], fine, C.live));
}
function faultsRow(w) {
    const p = w.phase, R = (value, m, name, desc, foot, tone) => row('faults', L('faults'), value, ['faults', m], card(['faults', m], name, desc, foot, tone)), read = L('fRead');
    if (p === 'broken') return R(L('cBackV'), 'none', L('broken'), L('broken1'));
    if (p === 'unknown') return R(L('unk'), 'none', L('unkFl'), read, L('unkF'));
    if (!w.mine && p !== 'alone') return R(p === 'back' ? L('cBackV') : L('cCC'), 'none', L('fCC'), read, p === 'back' ? L('fBackF') : L('fCCf'));
    if (p === 'alone') return R(L('fServerV'), 'none', L('fCode'), read, L('fServerF'));
    if (w.key) return R(L('fWaitCode'), 'wait', L('fWaitCodeN'), L('fWaitCode1'), L('fFree'), C.live);
    if (!w.paired) return R(L('cCodeV'), 'none', L('fCode'), read, w.alone || w.faults ? L('fFree') : L('fCodeF'));
    if (w.faults === null) return w.why === 'trip' ? R(L('fAfterV'), 'none', L('fAfter'), read, L('fAfterF')) : R(L('fSoonV'), 'none', L('fSoon'), read, L('fAfterF'));
    if (w.faults === 'wait') return R(L('fWaitV'), 'wait', L('fWaitN'), L('fWait1'), L('fFree'), C.live);
    if (w.faults === 'none') return R(L('fNoneV'), 'none', L('fNoneN'), L('fNone1'), L('fNoneF'));
    return R(L('fOkV'), 'ok', L('fOkN'), L('fOk1'), read);
}

/* ---------------- the choices ---------------- */

const OPT = {
    // (Cat Clusters draws the distance in metres in either units: with miles the feet are said beside)
    camsWarn: (us) => [['auto', L('wAuto')]].concat([300, 500, 1000].map((m) => [m, us ? L('wMus', m, Math.round(m * 3.2808 / 10) * 10) : L('wM', m)])),
    units: () => [['metric', L('uMetric')], ['us', L('uUs')]], clock: () => [['24h', L('c24')], ['12h', L('c12')]], uiLanguage: () => [['auto', L('lAuto')], ['ru', 'Русский'], ['en', 'English']],
};
const NAME = { camsWarn: 'camsWarn', units: 'units', clock: 'clock', uiLanguage: 'lang' };
const options = (k, w) => ({ title: L(NAME[k]), list: OPT[k](!!w && w.units === 'us'), pic: k === 'camsWarn' ? ['place', 'both'] : null });
const wordOf = (w, k) => { const o = OPT[k](w.units === 'us').filter((x) => x[0] === w[k])[0]; return o ? o[1] : ''; };
const pick = (w, k, grey) => ({ key: k, label: L(NAME[k]), value: wordOf(w, k), side: grey ? null : k });
const onOff = (v) => (v ? L('on') : L('off'));
const sw = (w, k, pic, desc) => ({ key: k, label: L(k), sw: w[k], look: card(pic, L(k), desc, onOff(w[k]), w[k] ? C.live : C.dim) });

const setRow = (w) => ({ key: 'set', label: L('set'), value: w.unsaved ? L('unsavedV') : L('setV'), amber: w.unsaved === true, low: true, view: 'set', look: { list: L('set'), desc: w.unsaved ? L('unsaved') : L('setF'), acts: [],
    lines: [[L('recOn'), w.recOn ? L('yes') : L('no')], [L('autoStart'), w.autoStart ? L('yes') : L('no')], [L('units'), wordOf(w, 'units')], [L('clock'), wordOf(w, 'clock')], [L('lang'), wordOf(w, 'uiLanguage')]] } });

function camsView(w) {
    const here = ['place', 'both'], l = [sw(w, 'camsOn', ['place', w.camsOn ? 'both' : 'none'], L('camsOn1')), pick(w, 'camsWarn', !own(w)), sw(w, 'camsFixed', here, L('camsFixed1')), sw(w, 'camsRed', here, L('camsRed1')), sw(w, 'camsAvg', here, L('camsAvg1')), sw(w, 'camsMobile', here, L('camsMobile1'))];
    // facts until the cameras are here: a press would change no warning, and the count would begin anew
    if (!own(w)) l.forEach((r, i) => Object.assign(r, { grey: true, look: card(here, r.label, i < 2 ? L('inCC') : L('inCCold'), r.sw === undefined ? L('nowIs', r.value) : onOff(r.sw)) }));
    else if (!w.camsOn) l.slice(1).forEach((r) => { r.faint = true; });
    if (!w.base) return l.concat(['lands', 'base'].map((k) => ({ key: k, label: L(k), value: codeless(w) ? L('cCodeV') : L('vWaitNetB'), grey: true, look: card(['server', 'wait'], L(k), L('fromServer'), codeless(w) ? L('whenCode') : L('whenNetF')) })));
    const day = w.base.at ? dayOf(w, w.base.at) : null, n = w.lands, old = w.base.age;
    return l.concat([
        { key: 'lands', label: L('lands'), value: L('landsV', n.on), look: { list: L('lands'), lines: [[L('lOn'), n.on], [L('lOff'), n.off], [L('lLaw'), n.law], [L('lFew'), n.few]].map((x) => [x[0], String(x[1])]), desc: L('landsF'), acts: [] } },
        row('base', L('base'), day ? L('baseV', day) : L('baseV0'), null, card(['server', 'ok'], day ? L('baseN', day) : L('baseN0'), L('base1'), w.checking ? L('baseBusy') : old !== null && old > 1 ? L('baseAge', N('days', old)) : L('baseFresh'), w.checking || old > 1 ? C.blueHi : C.live, { acts: [{ id: 'base', label: L('baseGo') }] })),
    ]);
}
function setView(w) {
    const early = !w.mine && w.phase !== 'alone', good = w.paired && !w.prob && !w.trouble;
    const rec = early ? { key: 'recOn', label: L('recOn'), value: L('cCC'), grey: true, look: w.phase === 'back' ? card(['trips', 'none'], L(w.by === 'cc' ? 'tCCn' : 'recOn'), L('recBack'), L('recBackF')) : card(['trips', 'none'], L(w.by === 'cc' ? 'tCCn' : 'recOn'), L('recOnCC'), L('recOnCCf')) } : sw(w, 'recOn', ['trips', w.recOn ? 'ok' : 'none'], L('recOn1'));
    const host = !w.host ? row('host', L('addr'), L('vUnset'), null, card(['server', 'none'], L('aNone'), early ? L('aNone1') : L('aNone2'), null, null, { acts: [addr(w, L('typeSelf'))] }))
        : row('host', L('addr'), w.drive ? L('aPark') : w.host, null, card(['server', good ? 'ok' : 'wait'], w.drive ? L('aParkN') : w.host, null, good ? L('linked') : L('aNow', serverRow(w).value), good ? C.live : C.blueHi,
            { acts: [addr(w, L('aOther')), again(w), parked(w, 'off', L('aOff'))] }));
    return [rec, sw(w, 'autoStart', both(w), L('auto1')), pick(w, 'units'), pick(w, 'clock'), pick(w, 'uiLanguage'), host];
}
const rows = (w, v) => (v === 'cams' ? camsView(w) : v === 'set' ? setView(w) : [serverRow(w), tripsRow(w), camsRow(w), faultsRow(w), setRow(w)]);
const title = (w, v) => (v === 'cams' ? [L('cams'), own(w) ? L('cvOurs') : L('cvTheirs')] : [L('set'), null]);

/* ---------------- the questions ---------------- */

/** The recording is Cat Clusters', not ours: our being off stops no trip. */
const byCC = (w) => !w.alone && w.by !== 'us' && w.by !== 'none';
const ASK = {
    rec: (w, unkept) => ({ title: L('qRec'), lines: [L('qRec1'), L('qRec2'), unkept ? L('tookFlash') : L('qRec3')], yes: L('qRecY'), no: L('qRecN') }),
    again: (w) => ({ title: L('qAgain'), lines: [L('qAgain1'), L('qAgain2')].concat(own(w) ? [L('qAgain3')] : []), yes: L('qAgainY'), no: L('cancel') }),
    off: (w) => ({ title: L('qOff'), lines: [w.wait ? L('qOff1', w.wait) : w.by === 'cc' ? L('qOff1c') : w.recs ? L('qOff1b') : null, own(w) ? L('qOff2') : null].filter((x) => x), yes: L('qOffY'), no: L('cancel'), calm: true }),
    auto: (w) => ({ title: L('qAuto'), lines: [L('qAuto1'), own(w) ? L(w.recOn ? 'qAuto2' : 'qAuto2e') : !byCC(w) ? L('qAuto2b') : w.wait ? L('qAuto2w', w.wait) : L('qAuto2c')], yes: L('qAutoY'), no: L('cancel'), calm: true }),
};
const ask = (what, w, unkept) => ASK[what](w, unkept);

module.exports = { line, rows, keep, title, ask, options, NEED };
