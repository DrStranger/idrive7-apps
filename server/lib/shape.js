'use strict';
/**
 * shape.js - what a file of the server's own may look like, in a few words. Every module that writes a file says with these how it looks (trips.js, health.js, report_shape.js, ...);
 * keep_fit.js asks them before a file goes into an archive or comes out of one (server/KEEP.md). A check is a function: value -> true | false. It never throws.
 *
 *   num, time, yes, any            a finite number | the ms of a date there can be | true or false | whatever it is
 *   whole(lo, hi)  str(max, re)    a whole number between | a text of at most so many letters
 *   is(...values)  or(...checks)   one of these          opt(check): null too
 *   list(check, max)               dict(check, max, name): an object as a list by name; name: a regular expression, or (name) => true | false
 *   obj(must, may)                 { name: check }: those of must are there; those of may are right when they are there. What it has beyond them is a newer
 *                                  version's and nobody here reads it: only plain() looks at that
 *   plain(value, any)              nothing in it that no server writes: a number that is none or cannot be counted on (any: only that is none), a name that is an object's own, lists in lists without end
 *   COUNT                          what counts up by one with every press (health.js, car_card.js, cams/settings.js): the most there may be, and the most an archive may bring:
 *                                  one at the very end would leave no room for the next press
 */
const TIME_MAX = 8.64e15, DEPTH = 100;
const COUNT = Object.freeze({ max: 1e9, start: 1e8 });

const isObj = (v) => !!v && typeof v === 'object' && !Array.isArray(v), has = (o, k) => Object.prototype.hasOwnProperty.call(o, k);
const num = (v) => typeof v === 'number' && Math.abs(v) <= TIME_MAX;                 // (false for NaN and for 1e999)
const whole = (lo, hi) => (v) => Number.isSafeInteger(v) && v >= lo && v <= hi;
const str = (max, re) => (v) => typeof v === 'string' && v.length <= max && (!re || re.test(v));
const yes = (v) => typeof v === 'boolean', any = () => true;
const is = (...list) => (v) => list.indexOf(v) >= 0, or = (...checks) => (v) => checks.some((c) => c(v)), opt = (c) => (v) => v === null || c(v);
const list = (c, max) => (v) => Array.isArray(v) && v.length <= (max === undefined ? Infinity : max) && v.every((x) => c(x));
const dict = (c, max, name) => (v) => {
    if (!isObj(v)) return false;
    const k = Object.keys(v), ok = !name ? any : typeof name === 'function' ? name : (s) => name.test(s);
    return k.length <= (max === undefined ? Infinity : max) && k.every((x) => ok(x) && c(v[x]));
};
const obj = (must, may) => {
    const a = Object.keys(must || {}), b = Object.keys(may || {});
    return (v) => isObj(v) && a.every((k) => has(v, k) && must[k](v[k])) && b.every((k) => !has(v, k) || may[k](v[k]));
};

function plain(value, any1) {
    const max = DEPTH, most = any1 ? Number.MAX_VALUE : Number.MAX_SAFE_INTEGER, sane = (v) => Math.abs(v) <= most, todo = [[value, 1]];
    while (todo.length) {
        const [v, d] = todo.pop();
        if (typeof v === 'number') { if (!sane(v)) return false; continue; }
        if (!v || typeof v !== 'object') continue;
        if (d > max) return false;
        if (Array.isArray(v)) { for (const x of v) { if (typeof x === 'number') { if (!sane(x)) return false; } else if (x && typeof x === 'object') todo.push([x, d + 1]); } continue; }
        for (const k of Object.keys(v)) {
            if (k === '__proto__') return false;
            const x = v[k];
            if (typeof x === 'number') { if (!sane(x)) return false; } else if (x && typeof x === 'object') todo.push([x, d + 1]);
        }
    }
    return true;
}

module.exports = { num, time: num, whole, str, yes, any, is, or, opt, list, dict, obj, plain, isObj, has, COUNT, TIME_MAX, DEPTH };
