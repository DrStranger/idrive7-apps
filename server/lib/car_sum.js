'use strict';
/**
 * car_sum.js - the weekly and the monthly summary (server/REPORTS.md «The summary»): the calendar periods in RECV_TZ, when
 * the summary of one is due, and its numbers from index.json's entries and the car's history (car_health.js period).
 * Pure functions: report_web.js summaries() gives them the clock and the files' contents, report_text.js the words.
 *
 *   const sum = require('./car_sum').make('Europe/Belgrade');
 *   const p = sum.ended('week', now);     the week (Monday to Sunday) or the 'month' that ended last:
 *                                         { kind, key: '20261214' | '202611', t0, t1 (ms, t1 not in it), first, last: { y, mo, d } }
 *   sum.before(p)                         the one before it
 *   sum.open(p, now)                      its message may go at this hour of this day
 *   sum.settled(p, now, trips, entries)   its trips are all here and counted
 *   sum.numbers(p, entries, rows)         what the message says, or null: nothing was driven
 *
 * entries: index.json's, each with its trip: { trip, sort, start, dist_km, drive_ms, engine_ms, idle_ms }; rows: health.json's.
 * A trip belongs to the period it started in; one without a clock to that in which it was received (sort).
 *
 * Why a summary waits: the car sends its trips when it has a connection, up to days late, but the oldest first. So once a
 * trip that began after the period is there, the period's own are too; a car that stands since Sunday gets it two days later.
 */
const T = require('./trips');
const Health = require('./car_health');

const HOUR = 3600000, DAY = 24 * HOUR;
const TH = Object.freeze({
    fromHour: 9, toHour: 21,              // a message only between these hours, local ...
    lateMs: 48 * HOUR,                    // ... from this long after the first of them also without a later trip ...
    days: { week: 6, month: 10 },         // ... and not later than so many days after the period: then it is old news
    idleMs: 10 * 60000,                   // standing with the engine on is worth a line from here on ...
    idleLitresMs: 30 * 60000,             // ... and its litres from here on
    idleLph: [0.8, 1.2],                  // l/h: an assumption, not measured: a two-litre petrol engine, warm, idling
    idleShare: 0.9                        // the trips that know their engine have this much of the driving time, else no line
});
const isNum = (v) => typeof v === 'number' && isFinite(v);
const p2 = (n) => String(n).padStart(2, '0');

function make(tz) {
    const clock = T.tzClock(tz || 'UTC');

    /** The moment the local day y-mo-d (any d: 0 is the day before the 1st) comes to hour h; an hour the clocks skip: the first moment after it. */
    function at(y, mo, d, h) {
        const wall = Date.UTC(y, mo - 1, d, h || 0);
        const a = wall - clock.offset(wall - DAY), b = wall - clock.offset(wall + DAY);
        const good = [a, b].filter((t) => t + clock.offset(t) === wall);
        return good.length ? Math.min.apply(null, good) : a;
    }
    /** A calendar day, normalized. */
    const dayOf = (y, mo, d) => { const x = new Date(Date.UTC(y, mo - 1, d)); return { y: x.getUTCFullYear(), mo: x.getUTCMonth() + 1, d: x.getUTCDate() }; };

    /** The period of a kind that begins on this day (a Monday, the 1st). */
    function period(kind, day) {
        const next = kind === 'week' ? dayOf(day.y, day.mo, day.d + 7) : dayOf(day.y, day.mo + 1, 1);
        return {
            kind, key: String(day.y) + p2(day.mo) + (kind === 'week' ? p2(day.d) : ''), t0: at(day.y, day.mo, day.d), t1: at(next.y, next.mo, next.d),
            first: day, last: dayOf(next.y, next.mo, next.d - 1)
        };
    }
    const before = (p) => period(p.kind, p.kind === 'week' ? dayOf(p.first.y, p.first.mo, p.first.d - 7) : dayOf(p.first.y, p.first.mo - 1, 1));
    function ended(kind, now) {
        const c = clock.parts(now), weekday = (new Date(Date.UTC(c.y, c.mo - 1, c.d)).getUTCDay() + 6) % 7;        // Monday: 0
        return before(period(kind, kind === 'week' ? dayOf(c.y, c.mo, c.d - weekday) : dayOf(c.y, c.mo, 1)));
    }

    function open(p, now) {
        const h = clock.parts(now).h;
        return h >= TH.fromHour && h < TH.toHour && now >= p.t1 && now - p.t1 <= TH.days[p.kind] * DAY;
    }

    /**
     * trips: the car's on the server: [{ sort, counted: its report is up to date, ready: it is finished, so that will be so in minutes,
     * failed: its report cannot be made }]. A finished one is waited for however late it is: after an update all of them are
     * counted again, and half of the week's would make a wrong sum. One still coming in has lateMs.
     */
    function settled(p, now, trips, entries) {
        const left = trips.filter((x) => x.sort >= p.t0 && x.sort < p.t1 && !x.counted && !x.failed);
        if (left.some((x) => x.ready)) return false;
        const day = dayOf(p.last.y, p.last.mo, p.last.d + 1);
        if (now - at(day.y, day.mo, day.d, TH.fromHour) >= TH.lateMs) return true;
        return !left.length && entries.some((e) => isNum(e.start) && e.start >= p.t1);
    }

    /** Something was driven in it. */
    const driven = (p, entries) => entries.some((e) => e.sort >= p.t0 && e.sort < p.t1 && (e.drive_ms > 0 || e.dist_km > 0));

    /**
     * -> { kind, first, last, trips, km, drive_ms, litres, more, l100, from (car_health.js period), idle: { ms, pct: of the time the
     * engine ran, litres: [from, to] | null } | null, before: { km, l100 } | null: the period before, when the history has all of it }.
     */
    function numbers(p, entries, rows) {
        if (!driven(p, entries)) return null;
        const mine = entries.filter((e) => e.sort >= p.t0 && e.sort < p.t1), km = new Map(entries.map((e) => [e.trip, e.dist_km]));
        const own = (trip) => km.get(trip);
        const total = (list, k) => list.reduce((s, e) => s + (isNum(e[k]) ? e[k] : 0), 0);
        const h = Health.period(rows, p.t0, p.t1, own);
        const prev = before(p), b = rows.length && rows[0].sort < prev.t0 ? Health.period(rows, prev.t0, prev.t1, own) : null;
        const drive = total(mine, 'drive_ms'), known = mine.filter((e) => isNum(e.engine_ms) && isNum(e.idle_ms));
        const engine = total(known, 'engine_ms'), ms = total(known, 'idle_ms');
        let idle = null;
        if (ms >= TH.idleMs && total(known, 'drive_ms') >= drive * TH.idleShare) {
            const l = TH.idleLph.map((x) => Math.max(1, Math.round(ms / HOUR * x)));
            idle = { ms, pct: Math.max(1, Math.round(ms / engine * 100)), litres: ms >= TH.idleLitresMs ? l : null };
        }
        return {
            kind: p.kind, first: p.first, last: p.last, trips: mine.length, km: h.km !== null ? h.km : total(mine, 'dist_km'), drive_ms: drive,
            litres: h.litres, more: h.more, l100: h.l100, from: h.from, idle, before: b && b.trips && b.km >= 0.5 ? { km: b.km, l100: b.l100 } : null
        };
    }

    return { ended, before, open, settled, driven, numbers };
}

module.exports = { make, TH };
