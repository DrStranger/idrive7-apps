'use strict';
/**
 * when.js - a moment in the page's words: when(p, ms) -> "today at 14:05" (until 0.45.2 inside page_recorder.js, which still has it as its
 * own when). For any page of ours: the recorder, the own dashboards, «О приложении». p: the page, for its clock alone.
 * Plain Node 8 (the car's 8.16.2).
 */
const PT = require('./page_text');

const L = PT.L;
const MON = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'];
const two = (n) => (n < 10 ? '0' : '') + n;

/** "today at 14:05", "yesterday at 14:05", "12.12 at 14:05" in the car's local time (p.clock, shared/car_clock.js: the
 *  head unit's own clock is UTC); while that is not known, the day alone by UTC ("today", "12.12"): never a wrong hour.
 *  '' for no time. No Intl or toLocale*String: the car's Node 8 has no time zones. */
function when(p, ms) {
    if (typeof ms !== 'number' || !isFinite(ms) || ms <= 0) return '';
    const c = p.clock;
    const off = (t) => { let o = null; try { o = c && typeof c.offset === 'function' ? c.offset(t) : null; } catch (e) { o = null; } return typeof o === 'number' && isFinite(o) ? o : null; };
    const now = Date.now(), oa = off(ms), ob = off(now), known = oa !== null && ob !== null;
    const a = new Date(ms + (known ? oa : 0) * 60000), b = new Date(now + (known ? ob : 0) * 60000);
    const day = (d) => Date.UTC(d.getUTCFullYear(), d.getUTCMonth(), d.getUTCDate());
    const hm = two(a.getUTCHours()) + ':' + two(a.getUTCMinutes()), days = Math.round((day(b) - day(a)) / 86400000);
    const date = PT.lang() === 'ru' ? two(a.getUTCDate()) + '.' + two(a.getUTCMonth() + 1) : MON[a.getUTCMonth()] + ' ' + a.getUTCDate();
    if (!known) return days === 0 ? L('today') : days === 1 ? L('yesterday') : date;
    if (days === 0) return L('today at {0}', hm);
    if (days === 1) return L('yesterday at {0}', hm);
    return L('{0} at {1}', date, hm);
}

module.exports = { when };
