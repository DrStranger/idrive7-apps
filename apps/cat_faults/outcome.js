'use strict';
/**
 * outcome.js - what a clear has done, told from three things: the read before it, what each unit answered (clear.js
 * run()) and the read after it. Nothing here sends anything.
 *
 *   gone    entries that are not there any more, in units that confirmed the clear with 54 AND answered the new read
 *   back    entries of such units that are in the new read again, as they stand there: bit 0 of st says whether the fault
 *           is there now or was only written down again
 *   fresh   entries of the new read that are there now and were not in the list before, in whatever unit: a clear with one of
 *           them is not «done»
 *   kept    [{ a, why, nrc, n }] units whose entries are still there, and why:
 *             'refused'    the unit refused (nrc: its reason)
 *             'silent'     it did not answer the clear
 *             'not_tried'  the clear was stopped before this unit was asked
 *   unsure  [{ a, why, nrc, n }] units of which nobody can say it:
 *             'unseen'     it confirmed, but did not answer the new read (or there was none)
 *             'silent'     it answered neither the clear nor the new read
 *             'gone_anyway' it did not confirm, and yet the new read shows none of them
 *   unread  [a] units that confirmed the clear and had not answered the read before it: what they had stored nobody has seen
 *   checked there was a read after it
 */
function outcome(before, run, after) {
    const out = { gone: [], back: [], fresh: [], kept: [], unsure: [], unread: [], checked: !!after };
    const now = new Map(), seen = new Set(), had = new Set(before.units.filter((u) => u.how === 'ok').map((u) => u.a));
    if (after) {
        after.units.forEach((u) => { if (u.how === 'ok') seen.add(u.a); });
        after.list.forEach((x) => { now.set(x.a + ':' + x.code, x); });
        out.fresh = after.list.filter((x) => x.st & 1 && !before.list.some((y) => y.a === x.a && y.code === x.code));
    }
    Object.keys(run.units).map(Number).sort((x, y) => x - y).forEach((a) => {
        const list = before.list.filter((x) => x.a === a), u = run.units[a], say = (to, why, nrc) => to.push({ a, why, nrc: nrc === undefined ? null : nrc, n: list.length });
        if (run.done.indexOf(a) >= 0) {
            if (!seen.has(a)) { say(out.unsure, 'unseen'); return; }
            list.forEach((x) => { const y = now.get(a + ':' + x.code); if (y) out.back.push(y); else out.gone.push(x); });
            return;
        }
        if (u.how !== 'not_tried' && seen.has(a) && !list.some((x) => now.has(a + ':' + x.code))) say(out.unsure, 'gone_anyway');
        else if (u.how === 'silent' && !seen.has(a)) say(out.unsure, 'silent');
        else say(out.kept, u.how, u.how === 'refused' ? u.nrc : null);
    });
    out.unread = run.done.filter((a) => !had.has(a));
    return out;
}

module.exports = { outcome };
