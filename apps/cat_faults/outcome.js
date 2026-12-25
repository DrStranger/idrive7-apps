'use strict';
/**
 * outcome.js - what a clear has done, told from three things: the read before it, what each unit answered (clear.js
 * run()) and the read after it. Nothing here sends anything.
 *
 *   gone   entries that are not there any more, in units that confirmed the clear with 54 AND answered the new read
 *   back   entries of such units that are in the new read again: the fault is there now
 *   kept   [{ a, why, nrc, n }] units with entries where neither can be said, and why:
 *            'refused'    the unit refused (nrc: its reason)
 *            'silent'     it did not answer the clear
 *            'not_tried'  the clear was stopped before it came to this unit
 *            'unseen'     it confirmed, but did not answer the new read (or there was none)
 *            'gone_anyway' it did not confirm, and yet the new read shows none of them
 */
function outcome(before, run, after) {
    const out = { gone: [], back: [], kept: [], checked: !!after };
    const now = new Map(), seen = new Set();
    if (after) {
        after.units.forEach((u) => { if (u.how === 'ok') seen.add(u.a); });
        after.list.forEach((x) => { now.set(x.a + ':' + x.code, x); });
    }
    Object.keys(run.units).map(Number).sort((x, y) => x - y).forEach((a) => {
        const had = before.list.filter((x) => x.a === a), u = run.units[a];
        if (run.done.indexOf(a) >= 0) {
            if (!seen.has(a)) { out.kept.push({ a, why: 'unseen', nrc: null, n: had.length }); return; }
            had.forEach((x) => { const y = now.get(a + ':' + x.code); if (y) out.back.push(y); else out.gone.push(x); });
            return;
        }
        const none = seen.has(a) && !had.some((x) => now.has(a + ':' + x.code));
        out.kept.push({ a, why: none && u.how !== 'not_tried' ? 'gone_anyway' : u.how, nrc: u.how === 'refused' ? u.nrc : null, n: had.length });
    });
    return out;
}

module.exports = { outcome };
