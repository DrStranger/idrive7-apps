'use strict';
/**
 * health.js - the car's technical state as one table (server/HEALTH.md): what was done and when, what is due, what is wrong now. Counted anew
 * each time from the papers (paper.js), the owner's own marks, BMW's last word and the trips; only the marks and the reminders that went are
 * kept (papers/marks.json). So a corrected or deleted paper takes its work back by itself. Pure: no file, no clock (today comes in), no log.
 *
 *   const H = require('./health');
 *   const T = H.count({ today, car, papers, marks, bmw, faults, dots, currency, card, cardRev, cardSkip, use, said })
 *       today: 'YYYY-MM-DD' in RECV_TZ;  car: { id, power, awd, coupling } (health_rows.js);  papers: this car's records of papers/index.json: { id, paper, chosen?, sure?, src? }
 *       (chosen: the owner typed the works himself; sure: he typed the mileage or said that it is right; src 'say': by voice);  marks: H.cleanMarks();  bmw: { <field>: { v, t } } of bmw_state.js cleanState().f, also
 *       cbs: { v: Rows.cbsOf(), t } and batt: { v: 200 | 140 | 110 | 80, t }, or null;  dots: [[ms, km]] by time, the odometer at the ends of the trips
 *       faults: what the car's fault memory says that the table must know (faults.js entriesOf), or none
 *       card: car_card.js make(), cardRev, cardSkip: its number and the questions put away;  use: how it is driven (intervals.js use());  said: Claude's
 *       intervals for the card (intervals.js cleanSaid()); each may be left out: counted as before 0.45.0
 *   T.done                          { <row>: 'YYYY-MM-DD' }: an entry of the memory asks for this work, and it was done on that day, after the entry came
 *                                   (or not long before the first list that BMW gave: nobody knows since when the entries of that one are there)
 *   T.answer                        the body of GET /api/app/v1/health
 *   T.due                           [{ row, level: 'soon' | 'due', km, day, by, last, which, soft, mute, text }] for remind(); last: the day of the work that the term is counted from
 *   T.from                          what it was counted from: the same table with other marks is count() of it with those
 *   H.changed(before, after)        what a paper or a mark changed, two T's of the same day: «Обновил: масло. Дальше: масло через 9 800 км», or null
 *   H.remind(T, marks, { hour, now })    -> { text, marks, no } the one message that is due now and the marks with it noted; no: its number, by which it is known; text null: nothing
 *   H.undelivered(marks, (no) => bool)   the marks after some messages never arrived: what they told counts as not told; the same object when there was none
 *   H.mark(marks, body, { now, T, again })    POST .../mark -> { status, body, marks (new, or null: nothing to write) }; again(marks): count() with these marks
 *   H.intervals(marks, { id, list: [{ rows, km, months }] }, c)      several intervals said at once: all or nothing
 *   H.cleanMarks(value)             papers/marks.json of one car as parsed -> { v, n, list, seen, gone, told }
 *   H.sheet(T, { sums })            the history as plain text, for a workshop or a buyer
 *
 * Who is believed, the first that says something: the owner; a paper; BMW; our default («обычно»), which alone never makes «пора» when BMW says
 * there is time. With an interval counted for this very car (intervals.js) the earliest of it, the paper and BMW stands, and the others are quoted. The odometer is counted on one line that only grows (scale): a cluster that was changed makes the trips' numbers fall.
 */
const crypto = require('crypto');
const Rows = require('./health_rows');
const Intervals = require('./intervals');
const Card = require('./car_card');
const Price = require('./fuel_price');
const { thousands, plural, dateRu } = require('./report_text');
const Shape = require('./shape');
const { CAR_RE } = require('./format');

const TH = Object.freeze({
    soonKm: 1000, soonDays: 30,           // «скоро»
    visitDays: 7, visitKm: 500,           // two papers this near are one visit
    boughtDays: 120,                      // a part bought this long before the work was for that work
    back: 300,                            // an odometer may be this much under an earlier one: typed from memory, rounded
    staleDays: 60,                        // an odometer that nobody has seen for longer says nothing on the kilometres that are left
    askBought: 180,                       // «Уже поставили?» is asked so long after the receipt
    adviceDays: 548,                      // a workshop's advice asks for something for a year and a half; then it is a note
    oddKm: 300, oddKmDay: 200,            // report_papers.js ODD_KM
    odoDays: 3,                           // report_papers.js ODO_DAYS
    rateDays: 180, rateMin: 14,           // the kilometres a month: over the last half a year, at least two weeks
    resetKm: 1000, resetDays: 45,         // BMW's term this near the last change is of the time before it: its counter was not reset
    holdMs: 20 * 3600000,                 // what only our count for the car says waits this long after any message
    renewDays: 60,                        // a policy bought so long before the end of the last one is the next one
    newDays: 180,                         // an entry of the fault memory with no known beginning, this soon after the work: rather left over than new
    history: 40, asks: 3, askDays: 1100, marks: 1000, ids: 500, told: 200
});
const DAY = 86400000, MONTH = 30.44;
const isNum = (v) => typeof v === 'number' && isFinite(v);
const own = (o, k) => (o && typeof o === 'object' && Object.prototype.hasOwnProperty.call(o, k) ? o[k] : undefined);
const MONTH_IN = ['январе', 'феврале', 'марте', 'апреле', 'мае', 'июне', 'июле', 'августе', 'сентябре', 'октябре', 'ноябре', 'декабре'];

/* ---------------- days: whole numbers since 1970 ---------------- */

const DATE_RE = /^(\d{4})-(\d\d)-(\d\d)$/;
/** 'YYYY-MM-DD' -> its number, or null. */
function dayNo(s) {
    const m = typeof s === 'string' ? DATE_RE.exec(s) : null, d = m ? new Date(Date.UTC(+m[1], m[2] - 1, +m[3])) : null;
    return d && d.toISOString().slice(0, 10) === s ? d.getTime() / DAY : null;
}
const dayStr = (n) => new Date(n * DAY).toISOString().slice(0, 10);
/** So many months later, the 31st becomes the last of a shorter month. */
function addMonths(n, months) {
    const d = new Date(n * DAY), t = new Date(Date.UTC(d.getUTCFullYear(), d.getUTCMonth() + months + 1, 0));
    return Math.min(Date.UTC(t.getUTCFullYear(), t.getUTCMonth(), d.getUTCDate()), t.getTime()) / DAY;
}
/** The last day of YYYYMM. */
const endOf = (ym) => Date.UTC(Math.floor(ym / 100), ym % 100, 0) / DAY;
const monthRu = (n) => { const d = new Date(n * DAY); return MONTH_IN[d.getUTCMonth()] + ' ' + d.getUTCFullYear(); };
const kmRu = (km) => thousands(km) + ' км';
const about = (km, est) => (est ? '≈' + kmRu(Math.round(km / 10) * 10) : kmRu(km));
function spanRu(days) {
    const m = Math.round(days / MONTH), y = Math.floor(m / 12);           // (as report_text.js agoRu)
    if (days < 60) return days + ' ' + plural(days, 'день', 'дня', 'дней');
    return m < 24 ? m + ' мес.' : y + ' ' + plural(y, 'год', 'года', 'лет');
}
function agoRu(ago, est) {
    if (ago.days === 0) return 'сегодня';
    const l = [ago.km === null || ago.km < (est ? 5 : 1) ? null : about(ago.km, est), ago.days === null ? null : spanRu(ago.days)].filter(Boolean);
    return l.length ? l.join(' и ') + ' назад' : null;
}
const everyRu = (x) => [x.km === null ? null : kmRu(x.km), x.months === null ? null : x.months % 12 ? x.months + ' мес.' : x.months === 12 ? 'год' : x.months / 12 + ' ' + plural(x.months / 12, 'год', 'года', 'лет')].filter(Boolean).join(' или ');
/** «Каждые 7 000 км или год», «Раз в 2 года». */
const eachRu = (x) => (x.km === null ? 'Раз в ' : 'Каждые ') + everyRu(x);
const upper = (s) => s.charAt(0).toUpperCase() + s.slice(1);

/* ---------------- the odometer ---------------- */

/** The trips' odometer as one growing line, with BMW's when it is newer. */
function scaleOf(dots, bmw, today) {
    const list = (dots || []).filter((d) => isNum(d[0]) && isNum(d[1])).map((d) => ({ d: d[0] / DAY, km: d[1] })), b = own(bmw, 'odo_km'), drops = [];
    const tail = list[list.length - 1] || null;
    let src = tail ? 'trips' : null;
    if (b && isNum(b.v) && (!tail || (b.t / DAY > tail.d && b.v >= tail.km))) { list.push({ d: b.t / DAY, km: b.v }); src = 'bmw'; }
    list.forEach((x, i) => { if (i && x.km < list[i - 1].km - TH.back) drops.push({ d: x.d, by: list[i - 1].km - x.km }); });
    const off = (d) => drops.reduce((a, x) => (d >= x.d ? a + x.by : a), 0), pts = list.map((x) => ({ d: x.d, at: x.km + off(x.d) })), last = pts[pts.length - 1] || null, all = off(Infinity);
    const near = (d) => pts.reduce((a, p) => (a && Math.abs(a.d - d) <= Math.abs(p.d - d) ? a : p), null);
    return {
        /** a day (its noon) and what the odometer showed -> the place on the line, and back to what it shows today */
        at: (km, day) => km + off(day + 0.5), show: (at) => at - all,
        now: last ? last.at : null, src, day: last ? Math.floor(last.d) : null, old: !last || today - Math.floor(last.d) > TH.staleDays,
        /** the odometer on a day by the trips around it, or null */
        on(day) {
            const t = day + 0.5, i = pts.findIndex((p) => p.d >= t), a = pts[i < 0 ? pts.length - 1 : i - 1], z = i < 0 ? undefined : pts[i];
            if (a && z) return Math.round(a.at + (z.at - a.at) * (t - a.d) / Math.max(1e-6, z.d - a.d));
            const one = a || z;
            return one && Math.abs(one.d - t) <= TH.odoDays ? one.at : null;
        },
        /** the day on which it stood at that, or null */
        when(at) {
            const i = pts.findIndex((p) => p.at >= at), a = pts[i - 1], z = pts[i];
            return a && z ? Math.floor(a.d + (z.d - a.d) * (at - a.at) / Math.max(1e-6, z.at - a.at)) : null;
        },
        /** no such number on that day: less than before it, more than after it, or too far from the nearest trip */
        odd(at, day) {
            const t = day + 0.5, n = near(t);
            if (!n) return false;
            const gap = Math.abs(n.d - t);
            return pts.some((p) => (p.d < t - 1 && p.at > at + TH.back) || (p.d > t + 1 && p.at < at - TH.back)) || (gap <= 30 && Math.abs(n.at - at) > TH.oddKm + TH.oddKmDay * gap);
        },
        /** km a month, or null */
        rate: (() => {
            const first = pts.find((p) => p.d >= today - TH.rateDays), days = first ? today + 0.5 - first.d : 0, r = first && days >= TH.rateMin ? (last.at - first.at) / days * MONTH : null;
            return r !== null && r >= 20 ? r : null;
        })()
    };
}

/* ---------------- what was done: the events of the rows ---------------- */

/** The papers whose mileage goes back against the others: of two that disagree the one with more against it, both when nobody knows. */
function backwards(list) {
    const against = list.map((a) => list.filter((b) => b !== a && ((b.day < a.day && b.at > a.at + TH.back) || (b.day > a.day && b.at < a.at - TH.back))));
    return new Set(list.filter((a, i) => against[i].length && against[i].some((b) => b.sure || against[list.indexOf(b)].length <= against[i].length)));
}

/** Every fact of the papers and the marks as { row, kind, day, at (on the line), est, src, ... }, by row; and what is to be asked. */
function eventsOf(o, S, today) {
    const byRow = new Map(), asks = [], visits = [], marks = o.marks.list, dones = marks.filter((m) => m.do === 'done' || m.do === 'checked');
    const add = (row, e) => { if (!byRow.has(row)) byRow.set(row, []); byRow.get(row).push(e); };
    const base = o.papers.map((x) => {
        const p = x.paper, day = dayNo(p.date);
        return { x, p, day, at: p.odo === null ? null : day === null ? S.at(p.odo, today) : S.at(p.odo, day), sure: !!x.sure, est: false, dayEst: false, odd: false };
    });
    const typed = dones.filter((m) => m.do === 'done' && m.date && m.km !== null).map((m) => ({ day: dayNo(m.date), at: S.at(m.km, dayNo(m.date)), sure: true }));
    base.forEach((b) => { if (b.at !== null && b.day !== null && !b.sure && S.odd(b.at, b.day)) b.odd = true; });
    const wrong = backwards(base.filter((b) => b.at !== null && b.day !== null && !b.odd).concat(typed));
    base.forEach((b) => {
        if (wrong.has(b) && !b.sure) b.odd = true;
        if (b.odd) b.at = null;
        if (b.at === null && b.day !== null) { b.at = S.on(b.day); b.est = b.at !== null; }
        if (b.day === null && b.at !== null) { b.day = S.when(b.at); b.dayEst = b.day !== null; }
    });
    base.forEach((b) => {
        const said = Rows.reads(b.p, { chosen: !!b.x.chosen, spoken: b.x.src === 'say' }), mine = dones.filter((m) => m.do === 'done' && m.paper === b.x.id), oil = said.facts.some((f) => f.rows[0] === 'oil' && f.kind === 'done');
        const until = dayNo(b.p.until), used = { next: !b.p.next || oil };
        /** The next service written on a paper is that of the oil. Without the oil it is a row's only when that is the one work of the paper and the term could be its own. */
        const nextOf = (r) => {
            const n = b.p.next;
            if (!n || r.id === 'oil') return n || null;
            if (oil || said.works > 1 || (!r.usual && !r.until)) return null;
            const u = Rows.usual(r, o.car), km = n.km !== null && u && u.km !== null && b.at !== null && S.at(n.km, b.day === null ? today : b.day) - b.at >= u.km / 2 ? n.km : null;
            const day = dayNo(n.date), date = day !== null && b.day !== null && (u && u.months !== null ? day - b.day >= u.months * MONTH / 2 : !!r.until) ? n.date : null;
            if (km !== null || date !== null) used.next = true;
            return km === null && date === null ? null : { km, date };
        };
        said.facts.forEach((f) => {
            const chosen = [].concat(...mine.map((m) => m.rows)).filter((r) => f.rows.indexOf(r) >= 0);
            const rows = f.what && chosen.length ? chosen.filter((r, k, a) => a.indexOf(r) === k) : f.rows, unsure = !!f.what && !chosen.length;
            rows.forEach((id) => {
                const r = Rows.row(id), term = f.kind !== 'done' ? null : until !== null ? { km: null, date: b.p.until } : nextOf(r);
                add(id, {
                    kind: unsure ? 'unsure' : f.kind, day: b.day, dayEst: b.dayEst, at: b.at, est: b.est, src: 'paper', paper: b.x.id, mark: null, part: f.part, sum: f.sum, cur: b.p.cur || o.currency || null,
                    seller: b.p.seller, title: b.p.title, which: Rows.which(id, b.p), set: f.set, next: term, balance: said.balance, read: b.odd ? b.p.odo : null, worn: f.worn, where: unsure
                });
            });
            const id = b.x.id + ':' + f.what, A = f.what ? Rows.AMBIGUOUS[f.what] : null;
            const got = f.kind === 'bought';
            if (unsure && (b.day === null ? !got : today - b.day <= (got ? TH.askBought : TH.askDays)) && !marks.some((m) => m.do === 'hide' && m.ask === id)) {
                const opts = A.options.filter((q) => q[1].every((r) => Rows.fits(Rows.row(r), o.car) !== false));
                asks.push({ day: b.day, id, paper: b.x.id, kind: got ? 'fitted' : 'where', text: got ? dateRu(dayStr(b.day)) + ' куплено: ' + A.got + '. Уже поставили?' : (b.day === null ? '' : dateRu(dayStr(b.day)) + ': ') + A.text, options: opts.map((q) => ({ label: q[0], mark: { do: 'done', rows: q[1], paper: b.x.id } })).concat([{ label: got ? 'Ещё нет' : 'Не знаю', mark: { do: 'hide', ask: id } }]) });
            }
        });
        if (!used.next && b.day !== null) visits.push(b);
        if (said.balance) add('balance', { kind: 'done', day: b.day, at: b.at, paper: b.x.id });
    });
    dones.forEach((m) => {
        const b = m.paper ? base.find((x) => x.x.id === m.paper) : null;
        if (m.paper && !b) return;                               // its paper is gone, and the mark was about that paper
        m.rows.forEach((id) => {
            const list = byRow.get(id) || [], was = b ? list.find((e) => e.paper === m.paper) : null, day = m.date ? dayNo(m.date) : b.day;
            let at = m.km !== null ? S.at(m.km, day === null ? today : day) : b && day === b.day ? b.at : null, est = m.km === null && !!b && b.est;
            if (at === null && day !== null) { at = S.on(day); est = at !== null; }
            const e = { kind: m.do, day, dayEst: !m.date && !!b && b.dayEst, at, est, src: 'owner', paper: m.paper, mark: m.id, part: null, sum: null, cur: null, seller: null, title: null, which: null, set: m.set, next: m.next, balance: false, read: null, worn: false, where: false };
            if (was && m.do === 'done') { list.splice(list.indexOf(was), 1); ['part', 'sum', 'cur', 'seller', 'title', 'which', 'balance'].forEach((k) => { e[k] = was[k]; }); if (!e.next) { e.next = was.next; e.lent = !!was.next; } if (!e.set) e.set = was.set; }
            add(id, e);
        });
    });
    byRow.forEach(rank);
    // the newest paper that names the next visit, unless the oil was changed since
    const visit = visits.sort((a, b) => b.day - a.day)[0] || null;
    return { byRow, asks, visit: visit && !(byRow.get('oil') || []).some((e) => e.kind === 'done' && e.day !== null && e.day > visit.day) ? visit : null };
}
/** At most three questions: those of the papers, the newest first, then those of works without a record, the weightiest first. */
const asksOf = (asks, never) => asks.sort((a, z) => (z.day || 0) - (a.day || 0)).concat(never.sort((a, z) => a.rank - z.rank)).slice(0, TH.asks).map((a) => ({ id: a.id, paper: a.paper, kind: a.kind, text: a.text, options: a.options }));

/**
 * The question of a work without a record. Its answers are marks of the kind «do not ask again», which a receiver before 0.45.0 keeps and an app before
 * 0.6.0 can send: PUT_AWAY says only that, NEVER is his word that it was not done since the car was new. `open`: a newer app shows its «сделано» instead of
 * sending CHANGED; an older one sends it and is told where the date is typed: nothing is known yet, so nothing is kept and the question stays.
 */
const PUT_AWAY = '0-1:', NEVER = '0-2:', CHANGED = '0-3:', FIRST = ['oil', 'gearbox_oil', 'transfer_oil', 'axle_oil', 'coupling_oil'];
function neverAsk(row, place) {
    const away = () => ({ do: 'hide', ask: PUT_AWAY + row.id }), first = FIRST.indexOf(row.id);
    return {
        rank: first >= 0 ? first : FIRST.length + place, id: PUT_AWAY + row.id, paper: null, kind: 'never', text: row.name + ': записей о замене нет. Меняли?',
        options: [{ label: 'Менял', open: 'done', row: row.id, mark: { do: 'hide', ask: CHANGED + row.id } }, { label: 'Не менял', mark: { do: 'hide', ask: NEVER + row.id } }, { label: 'Не знаю', mark: away() }]
    };
}

/** Two events are of one visit. */
const oneVisit = (a, b) => (a.day !== null && b.day !== null ? Math.abs(a.day - b.day) <= TH.visitDays && (a.at === null || b.at === null || a.est || b.est || Math.abs(a.at - b.at) <= TH.visitKm)
    : a.at !== null && b.at !== null && !a.est && !b.est && Math.abs(a.at - b.at) <= 50);
/** Where each stands in time: its day; without a date right after the dated ones that had fewer kilometres; with neither behind all (-1). */
function rank(events) {
    const dated = events.filter((e) => e.day !== null && e.at !== null);
    events.forEach((e) => {
        const under = dated.filter((x) => e.at !== null && x.at <= e.at), over = dated.filter((x) => e.at !== null && x.at > e.at);
        e.rank = e.day !== null ? e.day : under.length ? Math.max(...under.map((x) => x.day)) + 0.5 : over.length ? Math.min(...over.map((x) => x.day)) - 0.5 : -1;
    });
    return events;
}
/** Newest first (after rank); of two alike the one that was sent later. */
const newer = (a, b) => b.rank - a.rank || (b.at === null ? -1 : b.at) - (a.at === null ? -1 : a.at) || (parseInt(b.paper, 10) || 0) - (parseInt(a.paper, 10) || 0);

/** Whether the term of an event is his own word: his mark on a work whose paper names the next one has borrowed it (lent). */
const ownTerm = (e) => !!e.next && e.src === 'owner' && !e.lent;

/** The done ones of a row, those of one visit together: { e: what is believed of it, all: [event] }, newest first; and what is left alone. */
function visitsOf(events) {
    const visits = [], rest = [];
    events.filter((e) => e.kind === 'done').sort(newer).forEach((e) => {
        const v = visits.find((x) => oneVisit(x.all[0], e));
        if (v) v.all.push(e); else visits.push({ all: [e] });
    });
    visits.forEach((v) => {
        // the owner first; then a mileage that was printed; then the earlier day: an invoice may come later than the work
        const l = v.all.slice().sort((a, b) => (b.src === 'owner') - (a.src === 'owner') || a.est - b.est || (a.at === null) - (b.at === null) || (a.day === null) - (b.day === null) || a.day - b.day), first = l[0];
        const of = (k) => { const x = l.find((y) => y[k] !== null && y[k] !== undefined); return x ? x[k] : null; };
        const km = l.find((x) => x.at !== null) || first, term = l.find((x) => x.next);
        v.e = Object.assign({}, first, { lent: !!term && !ownTerm(term), day: of('day'), at: km.at, est: km.est, part: of('part'), seller: of('seller'), next: of('next'), set: of('set'), balance: l.some((x) => x.balance) });
    });
    events.filter((e) => e.kind !== 'done').forEach((e) => {
        const v = e.kind === 'bought' && e.day !== null ? visits.filter((x) => x.e.day !== null && e.day <= x.e.day + TH.visitDays && e.day >= x.e.day - TH.boughtDays).pop() : null;
        if (v) { v.all.push(e); if (!v.e.part) v.e.part = e.part; } else if (!(e.kind !== 'bought' && visits.some((x) => x.all.some((y) => y.paper !== null && y.paper === e.paper)))) rest.push(e);
    });
    return { visits, rest };
}

const endDay = (e) => (e.next ? dayNo(e.next.date) : null);
/**
 * Does a newer paper take the place of an older one: of a car's one inspection always; of policies and vignettes only of the same thing, for a month of
 * silence over the one that ends first costs more than a word too many. When one of them does not say what it is: near the end of the old one, or with its very title and no other seller.
 */
function replaces(a, old, row) {
    const near = endDay(old) !== null && a.day >= endDay(old) - (row.soonDays || TH.renewDays), x = Rows.which(row.id, { title: a.title }), one = x === null;
    if (endDay(a) === null && !near) return false;                  // it brings no day: the one that is known stands till then
    if (one || near && !(a.which && a.which.length && old.which && old.which.length)) return true;
    if (a.which.length && old.which && old.which.length) return old.which.every((w) => a.which.indexOf(w) >= 0);
    return a.title === old.title && !(a.seller && old.seller && a.seller !== old.seller);
}
/**
 * Of the things that end on a day (two policies, vignettes of two countries) the one that ends first: a mark replaces all before it, and one that ended over a
 * month ago (a vignette: a week) is given up when another still runs, or when a newer paper is there that names no day. null: none names a day.
 */
function running(events, today, row) {
    const l = events.filter((e) => e.kind === 'done' && e.day !== null).sort(newer), mark = l.findIndex((e) => e.src === 'owner'), all = mark < 0 ? l : l.slice(0, mark + 1);
    const each = all.filter((e, i) => endDay(e) !== null && !all.slice(0, i).some((x) => replaces(x, e, row))), on = each.filter((e) => endDay(e) >= today - (row.gone === undefined ? 30 : row.gone));
    return (on.some((e) => endDay(e) >= today) ? on : on.length || (all.length && endDay(all[0]) !== null) ? each.slice(0, 1) : []).sort((a, b) => endDay(a) - endDay(b))[0] || null;
}

/** What a visit cost for this row: one paper's sum; a part bought before and the work together; of two papers of the same work the larger one. */
function sumOf(all) {
    const l = all.filter((e) => isNum(e.sum)), cur = l.length ? l[0].cur : null;
    if (!l.length || l.some((e) => e.cur !== cur)) return { sum: null, cur: null };
    const done = l.filter((e) => e.kind === 'done').reduce((a, e) => Math.max(a, e.sum), 0);
    return { sum: Math.round((done + l.filter((e) => e.kind !== 'done').reduce((a, e) => a + e.sum, 0)) * 100) / 100, cur };
}

/* ---------------- when it is due ---------------- */

const LEVEL = { ok: 0, soon: 1, due: 2 };
/** Is it known how many kilometres are left: an odometer of long ago can only prove that it is over. */
const blind = (n, S) => n.at !== null && (S.now === null || (S.old && n.at > S.now));
/** n: { at, day } the end by the line and by the date; lim: { km, days } what is «скоро». -> 'ok' | 'soon' | 'due', and 'age' when it has only kilometres and those are not known. */
function grade(n, S, today, lim) {
    const km = n.at !== null && S.now !== null ? n.at - S.now : null, days = n.day !== null ? n.day - today : null;
    if ((km !== null && km <= 0) || (days !== null && days < 0)) return 'due';
    return (km !== null && km <= lim.km) || (days !== null && days <= lim.days) ? 'soon' : days === null && n.at !== null && blind(n, S) ? 'age' : 'ok';
}
/** A short interval is not «скоро» for most of its life. */
const limits = (row, iv) => ({ km: iv && iv.km !== null ? Math.min(TH.soonKm, iv.km / 5) : TH.soonKm, days: row.soonDays || (iv && iv.months !== null ? Math.min(TH.soonDays, iv.months * 6) : TH.soonDays) });

/** BMW's own word on a row: { at, day, status, t (its day) } or null. */
function bmwOf(row, bmw, S) {
    const c = own(bmw, 'cbs'), x = c && Array.isArray(c.v) ? c.v.find((e) => e.code === row.id) : null;
    if (!x || (x.ym === null && x.km === null && x.status === null)) return null;
    const t = Math.floor(c.t / DAY), odo = own(bmw, 'odo_km'), then = odo && Math.abs(odo.t - c.t) < DAY ? S.at(odo.v, t) : S.on(t);
    return { at: x.km !== null && then !== null ? then + x.km : null, day: x.ym !== null ? endOf(x.ym) : null, status: x.status, t };
}
/** Until when BMW wants no service at all: the least of its whole list, which names no work. null: not known, or it is over. */
function bmwRest(bmw, S, today) {
    const km = own(bmw, 'service_km'), ym = own(bmw, 'service_ym'), odo = own(bmw, 'odo_km');
    if (!km && !ym) return null;
    const t = km ? Math.floor(km.t / DAY) : 0, then = km ? (odo && Math.abs(odo.t - km.t) < DAY ? S.at(odo.v, t) : S.on(t)) : null;
    const n = { at: km && then !== null ? then + km.v : null, day: ym ? endOf(ym.v) : null };
    return (n.at === null && n.day === null) || grade(n, S, today, { km: 0, days: 0 }) === 'due' || (km && km.v <= 0) ? null : n;
}

/** «через 9 800 км или до 12.11.2027», «срок вышел 12.11.2026»; by month when BMW named one. */
function termRu(n, S, today, est, month) {
    const km = n.at !== null && S.now !== null ? n.at - S.now : null, days = n.day !== null ? n.day - today : null;
    const over = [km !== null && km <= 0 ? (km === 0 ? 'пробег вышел' : 'пробег вышел: лишних ' + about(-km, est)) : null, days !== null && days < 0 ? 'срок вышел ' + (month ? 'в ' + monthRu(n.day) : dateRu(dayStr(n.day))) : null].filter(Boolean);
    if (over.length) return over.join(', ');
    return [km !== null && !blind(n, S) ? 'через ' + about(km, est) : n.at !== null ? 'на ' + kmRu(S.show(n.at)) : null, n.day === null ? null : month ? 'в ' + monthRu(n.day) : 'до ' + dateRu(dayStr(n.day))].filter(Boolean).join(' или ');
}

/** When an end comes, as a day: by the date, or by the kilometres at his pace; the earlier of the two. */
function whenOf(n, last, S, today) {
    const pace = (S.rate || 1000) / MONTH, km = n.at === null ? Infinity : S.now !== null ? today + (n.at - S.now) / pace : last && last.at !== null && last.day !== null ? last.day + (n.at - last.at) / pace : Infinity;
    return Math.min(km, n.day === null ? Infinity : n.day);
}
/** Two ends say something else: another state, over 1 000 km or 30 days apart, or one names what the other does not. */
const differs = (a, b) => a.state !== b.state || (a.n.at !== null && b.n.at !== null && Math.abs(a.n.at - b.n.at) > TH.soonKm) || (a.n.day !== null && b.n.day !== null && Math.abs(a.n.day - b.n.day) > TH.soonDays) || (a.n.at === null) !== (b.n.at === null) && (a.n.day === null) !== (b.n.day === null);
const QUOTE = { paper: 'Сервис написал: ', bmw: 'BMW считает: ', car: 'По расчёту для вашей машины: ', owner: 'По вашему сроку: ' };
const ITSELF = 'Машина сама просит это сделать';

/**
 * When a row is due and by whom: { n: { at, day }, by: 'owner' | 'paper' | 'bmw' | 'car' | 'usual', state, soft, also, note, iv, fromNew } or null.
 * last: the last visit's event or null; iv: the owner's interval or null; c: { own: intervals.js of() for this row or null, never: he said that it was
 * not done since the car was new, year: of the car or null }.
 */
function termOf(row, last, iv, o, S, today, rest, c) {
    const usual = Rows.usual(row, o.car), B = row.bmw ? bmwOf(row, o.bmw, S) : null, car = c.own;
    const after = (x) => { const n = { at: x.km !== null && last.at !== null ? last.at + x.km : null, day: x.months !== null && last.day !== null ? addMonths(last.day, x.months) : null }; return n.at === null && n.day === null ? null : n; };
    // a term that lies before the work itself or years beyond it was misread
    const named = (x) => {
        const to = x.km === null ? null : S.at(x.km, last.day === null ? today : last.day), at = to !== null && !(last.at !== null && (to <= last.at || to > last.at + 150000)) ? to : null;
        const d = dayNo(x.date), day = d !== null && !(last.day !== null && d <= last.day) ? d : null;
        return at === null && day === null ? null : { at, day };
    };
    let n = null, by = null, lim = limits(row, null), also = null, note = null, soft = false, state = null;
    // BMW's word of before the last change, or of a counter that nobody has reset since
    const fresh = B && (!last || last.day === null || B.t > last.day), stuck = fresh && last && (B.at !== null || B.day !== null) &&
        !(B.at !== null && (last.at === null || B.at > last.at + TH.resetKm)) && !(B.day !== null && (last.day === null || B.day > last.day + TH.resetDays));
    const word = fresh && !stuck ? B : null, dated = word && (word.at !== null || word.day !== null), bGrade = dated ? grade(word, S, today, limits(row, null)) : null;
    const wordState = !dated ? null : word.status === 'OVERDUE' ? 'due' : word.status === 'PENDING' && LEVEL[bGrade] !== 2 ? 'soon' : bGrade;
    const blindNote = () => (S.now === null ? 'Пробег неизвестен' : 'Пробег неизвестен с ' + dateRu(dayStr(S.day))) + (n.day === null ? ': сколько осталось, не посчитать' : ': считаю только по дате');
    // «OVERDUE» with neither a month nor kilometres: only that it is to be done now. Soon after the work it is the counter that nobody has reset
    const cry = fresh && B.status === 'OVERDUE' && !dated && B.at === null && B.day === null, span = iv || car || usual, half = (passed, of) => of === null || passed === null || passed < of / 2;
    const gone = last ? { km: last.at !== null && S.now !== null ? S.now - last.at : null, days: last.day !== null ? today - last.day : null } : null;
    const young = cry && last && (gone.km !== null || gone.days !== null) && (span ? half(gone.km, span.km) && half(gone.days, span.months === null ? null : span.months * MONTH) : (gone.days === null || gone.days <= TH.resetDays) && (gone.km === null || gone.km <= TH.resetKm));
    const now1 = cry && !young ? { n: { at: null, day: null }, by: 'bmw', state: 'due', soft: false, also: null, note: ITSELF, iv: null } : null;
    /** An interval of his in kilometres alone: he meant how far, and the years count too. Over by them: «скоро», no reminder, and why. */
    const years = car && car.months !== null ? car : usual && usual.months !== null ? usual : null;
    const aged = (t) => {
        const from = last ? last.day : c.year === null ? null : dayNo(c.year + '-12-31'), end = t && t.by === 'owner' && iv && iv.months === null && !(last && ownTerm(last)) && years && from !== null ? addMonths(from, years.months) : null;
        if (end === null || end >= today || (t.state !== 'ok' && t.state !== 'age')) return t;
        const own1 = termRu(t.n, S, today, last ? last.est : false);
        return Object.assign({}, t, { n: { at: null, day: end }, by: years === car ? 'car' : 'usual', state: 'soon', soft: true, also: [own1 ? QUOTE.owner + own1 : null, t.also].filter(Boolean).join('. ') || null, note: 'Ваш срок только по пробегу, а по времени уже пора: ' + eachRu({ km: null, months: years.months }).toLowerCase() + (last ? '' : '. Записей о замене нет, считаю с завода'), iv: years, over: !last && !c.never });
    };
    const unreset = 'BMW считает, что срок подошёл: похоже, счётчик в машине после замены не сбросили', late = () => young || (stuck && LEVEL[grade(B, S, today, limits(row, null))] > 0);

    // the interval of this car: the earliest of it, of the paper's next service and of BMW's word on this very work; the others are quoted
    const reckon = last && car && !ownTerm(last) && !(iv && after(iv)) ? after(car) : null, x = iv || car;
    const anew = !last && x && !row.until ? { at: x.km !== null && S.now !== null ? x.km : null, day: x.months !== null && c.year !== null ? addMonths(dayNo(c.year + '-12-31'), x.months) : null } : null;
    if (reckon || (anew && (anew.at !== null || anew.day !== null))) {
        const list = [], put = (who, e, l, st) => { if (e) list.push({ by: who, n: e, state: st || grade(e, S, today, l) }); };
        if (last && last.next) put('paper', named(last.next), limits(row, null));
        if (dated) put('bmw', word, null, wordState); else if (now1 && (last || !c.never)) return now1;
        // no record at all: counted from new, which for a car that was bought used proves nothing. So it is never over by that, and nothing is sent, until he says that it was not done
        if (reckon) put('car', reckon, limits(row, car)); else put(iv ? 'owner' : 'car', anew, limits(row, x));
        const guess = !reckon && !c.never, over = !reckon && list[list.length - 1].state === 'due';
        if (guess && over) list[list.length - 1].state = 'soon';
        const level = (e) => LEVEL[e.state] || 0, first = list.map((e, i) => ({ e, i, w: whenOf(e.n, last, S, today) })).sort((a, b) => level(b.e) - level(a.e) || (guess && level(a.e) > 0 ? (a.e.by === 'bmw' ? -1 : b.e.by === 'bmw' ? 1 : 0) : 0) || a.w - b.w || a.i - b.i)[0].e, mine = first.by === 'car' || first.by === 'owner';
        const quotes = list.filter((e) => e !== first && differs(e, first)).map((e) => { const s = termRu(e.n, S, today, last ? last.est && e.by === 'car' : false, e.by === 'bmw'); return QUOTE[e.by] && s && !(guess && e.by === 'car' && over) ? QUOTE[e.by] + s : null; }).concat(late() ? [unreset] : []).filter(Boolean);
        n = first.n;
        if (!reckon && mine) note = c.never ? 'С завода не меняли: так вы сказали' : 'Записей о замене нет, считаю с завода';
        else if (n.at !== null && first.state !== 'due' && blind(n, S)) note = blindNote();
        return aged({ n, by: first.by, state: first.state, soft: guess && mine, also: quotes.length ? quotes.join('. ') : null, note, iv: mine ? (reckon ? car : x) : null, fromNew: !reckon && mine, over: guess && mine && over });
    }

    if (last && ownTerm(last) && (n = named(last.next))) by = 'owner';
    else if (last && iv && (n = after(iv))) { by = 'owner'; lim = limits(row, iv); }
    else if (last && last.next && (n = named(last.next))) by = 'paper';
    if (n === null && dated) { n = word; by = 'bmw'; }
    const soonest = last && usual ? after(usual) : null;
    if (n === null && soonest) { n = soonest; by = 'usual'; lim = limits(row, usual); }
    if (n === null) return now1;
    state = grade(n, S, today, lim);
    // (his own term stands against the car's; it is quoted)
    if (now1 && state !== 'due' && by !== 'owner') return now1;
    if (by === 'bmw') {
        state = wordState;
        // our default alone never says «пора» against BMW
        if ((state === 'ok' || state === 'age') && soonest && grade(soonest, S, today, limits(row, usual)) === 'due') { state = 'soon'; soft = true; note = 'По обычному сроку уже пора (' + everyRu(usual) + '), BMW ждёт: ' + termRu(word, S, today, false, true); }
    } else if (by === 'usual' && state === 'due' && row.bmw && rest) {
        state = 'soon';
        soft = true;
        note = 'По обычному сроку уже пора, но BMW пока ничего не просит: ближайшее обслуживание ' + termRu(rest, S, today, false, true);
    } else if (by === 'paper' && !row.until && n.day === null && (state === 'ok' || state === 'age') && usual && usual.months !== null && soonest && soonest.day !== null && soonest.day < today) {
        // a workshop that wrote only kilometres: the years count too
        state = 'soon';
        soft = true;
        note = 'Сервис написал только пробег, а по обычному сроку уже пора: ' + everyRu({ km: null, months: usual.months });
    } else if (by !== 'usual' && bGrade !== null && (bGrade !== state || (n.at !== null && word.at !== null && Math.abs(n.at - word.at) > TH.soonKm) || (n.day !== null && word.day !== null && Math.abs(n.day - word.day) > TH.soonDays))) {
        also = 'BMW считает: ' + termRu(word, S, today, false, true);
    }
    if (n.at !== null && note === null && state !== 'due' && blind(n, S)) note = blindNote();
    if (late()) also = unreset; else if (now1 && by === 'owner') also = ITSELF;
    return aged({ n, by, state, soft, also, note, iv: by === 'owner' && !(last && ownTerm(last)) ? iv : by === 'usual' ? usual : null });
}

/* ---------------- the table ---------------- */

const STATE_RU = { due: 'пора', soon: 'скоро', ok: 'в норме', none: 'нет данных', age: null };
const ORDER = { due: 0, soon: 1, ok: 2, age: 2, none: 3 };
const KIND_RU = { done: 'сделано', part: 'частично', bought: 'куплено', advised: 'совет сервиса', checked: 'проверено', unsure: 'не ясно, сделано ли' };
const BY_RU = { owner: 'по вашему сроку', paper: 'так написал сервис', bmw: 'по счёту BMW', car: 'по расчёту для вашей машины', usual: 'обычный срок, не указание BMW' };
const SEASON = { summer: 'летние', winter: 'зимние', all: 'всесезонные' };

function count(o) {
    const today = dayNo(o.today), marks = o.marks, S = scaleOf(o.dots, o.bmw, today), { byRow, asks, visit } = eventsOf(o, S, today), rest = bmwRest(o.bmw, S, today);
    const lastMark = (what, id) => marks.list.filter((m) => m.do === what && m.rows && m.rows.indexOf(id) >= 0).pop() || null, on = (what, id) => { const m = lastMark(what, id); return !!m && m.on; };
    const km = (at) => (at === null ? null : Math.round(S.show(at)));
    const rows = [], hidden = [], due = [], memory = o.faults || [], heard = new Set(), done = {};
    // (o: for the same table with other marks: report_health.js)
    const card = Card.known(o.card) ? o.card : null, never = [], off = (id) => marks.list.some((m) => m.do === 'hide' && m.ask === id);
    const swap = tyresOn(byRow), balance = (byRow.get('balance') || []).filter((e) => e.day !== null).sort(newer)[0] || null;
    Rows.ROWS.forEach((row, place) => {
        const events = byRow.get(row.id) || [], { visits, rest: alone } = visitsOf(events), last = visits.length ? visits[0].e : null, typed = events.some((e) => e.src === 'owner') || lastMark('interval', row.id);
        const claude = card ? Intervals.has(row, card, o.said) : null, able = Rows.fits(row, o.car), fit = able === false ? false : claude === null ? able : claude && !(row.group === 'drive' && o.car.awd === false && row.id !== 'gearbox_oil') ? true : null, B = row.bmw ? bmwOf(row, o.bmw, S) : null;
        // (what the paper of another car says of an electric one's oil is not shown; what the owner typed is. A card puts no work away that a paper has: it may be wrong)
        if (fit === false && !typed && !(card && events.some((e) => e.kind === 'done'))) return;
        if (fit === null && !B && !typed && !events.some((e) => e.kind !== 'unsure' || !e.where)) return;
        if (on('hide', row.id)) { hidden.push({ id: row.id, name: row.name }); return; }
        const im = lastMark('interval', row.id), iv = im && (im.km !== null || im.months !== null) ? { km: im.km, months: im.months } : null;
        const from = row.until ? running(events, today, row) || last : last, own1 = Intervals.of(row, card, o.use || null, o.said);
        let t = termOf(row, from, iv, o, S, today, rest, { own: own1, never: off(NEVER + row.id), year: o.card ? o.card.values.year : null });
        // what is over for good (a vignette of a journey) asks for nothing any more
        if (t && row.gone !== undefined && t.n.day !== null && today - t.n.day > row.gone) t = null;
        const notes = [], facts = [], batt = row.id === 'battery' ? battOf(o.bmw, last, today) : null;
        let raised = false, advice = null, state = t ? t.state : last ? 'age' : 'none', by = t ? t.by : null, soft = !!t && t.soft;
        if (t && t.note) notes.push(t.note);
        if (t && t.over && !off(PUT_AWAY + row.id)) never.push(neverAsk(row, place));
        if (batt) { facts.push({ label: 'По данным BMW', text: batt.text }); if (!t) { state = batt.state; by = 'bmw'; } }
        const fresh = (e) => e.day !== null && (!last || last.day === null || e.day > last.day);
        const of = (kind) => alone.filter((e) => e.kind === kind && fresh(e)).sort(newer)[0];
        const bought = of('bought'), advised = of('advised'), unsure = of('unsure'), good = alone.filter((e) => e.kind === 'checked' && fresh(e) && !e.worn).sort(newer)[0];
        /** One tap instead of a mark: was it done, was it fitted. */
        const ask = (e, kind, text, no) => {
            const id = e.paper + ':' + row.id;
            if (e.paper && today - e.day <= (kind === 'fitted' ? TH.askBought : TH.askDays) && !marks.list.some((m) => m.do === 'hide' && m.ask === id)) asks.push({ day: e.day, id, paper: e.paper, kind, text, options: [{ label: 'Да', mark: { do: 'done', rows: [row.id], paper: e.paper } }, { label: no, mark: { do: 'hide', ask: id } }] });
        };
        if (bought) { notes.push('Куплено ' + dateRu(dayStr(bought.day)) + ', о замене документов нет'); ask(bought, 'fitted', dateRu(dayStr(bought.day)) + ' куплено: ' + row.short + '. Уже поставили?', 'Ещё нет'); }
        if (advised) {
            // a look since then that found it good ends the advice, and so does the time
            const on = !(good && good.day > advised.day), late = today - advised.day > TH.adviceDays;
            const s = on ? 'Сервис советовал заменить: ' + dateRu(dayStr(advised.day)) : 'Проверено ' + dateRu(dayStr(good.day)) + ', а ' + dateRu(dayStr(advised.day)) + ' сервис советовал заменить';
            if (on && !late) advice = dayStr(advised.day);
            // (what makes it «скоро» is said first)
            if (advice && (LEVEL[state] === undefined || state === 'ok')) { state = 'soon'; soft = true; by = by || 'paper'; raised = true; notes.unshift(s); } else notes.push(s);
        }
        if (unsure && unsure.where) notes.push('В документе от ' + dateRu(dayStr(unsure.day)) + ' не сказано, ' + (row.group === 'drive' ? 'где меняли масло' : row.group === 'wheels' ? 'какие шины' : row.group === 'engine' ? 'какой ремень' : 'передние или задние'));
        else if (unsure) { notes.push('В документе от ' + dateRu(dayStr(unsure.day)) + ' не ясно, сделано ли это'); ask(unsure, 'done', 'В документе от ' + dateRu(dayStr(unsure.day)) + ' есть «' + row.name + '». Это сделали?', 'Нет'); }
        if (last && last.read !== null) notes.push('Пробег в документе (' + kmRu(last.read) + ') не похож на эту машину' + (last.at === null ? ': считаю только по дате' : ': взял по поездкам'));
        if (last && last.day === null) notes.push(last.at === null ? 'В документе нет даты и пробега: срок не посчитать' : 'В документе нет даты');
        else if (last && last.dayEst) notes.push('Даты в документе нет: взял по пробегу');
        if (row.id === 'tyres_' + swap.set) facts.push({ label: 'Сейчас', text: 'стоят на машине' + (swap.day === null ? '' : ' с ' + dateRu(dayStr(swap.day))) });
        else if (/^tyres_/.test(row.id) && swap.set) facts.push({ label: 'Сейчас', text: 'сняты' });
        if (balance && row.id === 'tyres_' + swap.set) facts.push({ label: 'Балансировка', text: dateRu(dayStr(balance.day)) });
        if (/^tyres_/.test(row.id) && last && last.day !== null && today - last.day > 8 * 365) notes.push('Шинам больше 8 лет: покажите их мастеру');
        const entry1 = memory.filter((e) => e.row === row.id).sort((a, b) => b.at - a.at)[0];
        if (entry1) {
            const seen = Math.floor(entry1.at / DAY);
            memory.forEach((e) => { if (e.row === row.id) heard.add(e); });
            if (last && last.day !== null && (last.day >= seen || (entry1.old && seen - last.day <= TH.newDays))) { done[row.id] = dayStr(last.day); facts.push({ label: 'Память машины', text: 'там ещё есть запись об этом, могла остаться с того времени' }); }
            else {
                // the car asks for it itself: at least «скоро», but no term, so nothing is sent (a workshop's advice is the same)
                notes.unshift('В памяти машины запись: ' + entry1.ru.charAt(0).toLowerCase() + entry1.ru.slice(1).replace(/\.$/, '') + ' (увидели ' + dateRu(dayStr(seen)) + (entry1.old && last ? ', а с какого времени она там, неизвестно' : '') + (entry1.sure === 'known' ? '' : '; точно не подтверждено') + ')');
                if (LEVEL[state] === undefined || state === 'ok') { state = 'soon'; soft = true; by = by || 'bmw'; raised = true; }
            }
        }
        const ago = last ? { km: last.at !== null && S.now !== null && S.now >= last.at ? Math.round(S.now - last.at) : null, days: last.day === null ? null : Math.max(0, today - last.day) } : null;
        const est = !!last && last.est && !!t && t.n !== null && t.by !== 'bmw' && t.n.at !== null && !(t.by === 'paper');
        // (counted from new and over by that: by how much is nobody's to say)
        const left = t && !t.over && t.n.at !== null && S.now !== null && !blind(t.n, S) ? Math.round(t.n.at - S.now) : null, days = t && !t.over && t.n.day !== null ? t.n.day - today : null;
        const guess = left !== null && left > 0 && S.rate !== null ? today + Math.round(left / S.rate * MONTH) : null, sooner = guess !== null && guess - today <= 5 * 366 && (t.n.day === null || guess < t.n.day) ? guess : null;
        const text = t && (t.n.at !== null || t.n.day !== null) ? (t.over ? newRu(t.n, S) : termRu(t.n, S, today, est, t.by === 'bmw')) : null;
        const usual = own1 || Rows.usual(row, o.car), mute = on('mute', row.id), every = t && t.by !== 'paper' && t.by !== 'bmw' ? t.iv : null;
        const say = iv ? 'Ваш срок: ' + everyRu(iv) : own1 ? eachRu(own1) + ': посчитали для вашей машины' : t && t.by === 'paper' && !(row.until && last && last.src === 'owner') ? 'Срок написан в документе' : t && t.by === 'bmw' ? 'Срок считает сама машина' + (usual ? '; обычно ' + everyRu(usual) : '') : usual ? 'Обычно ' + everyRu(usual) : row.none || null;
        rows.push({
            place, urge: Math.min(days === null ? Infinity : days, left === null ? Infinity : left / (S.rate || 1000) * MONTH),
            v: {
                id: row.id, group: row.group, name: row.name, state, stateText: STATE_RU[state],
                last: last ? {
                    date: last.day === null ? null : dayStr(last.day), dateEst: !!last.dayEst, km: km(last.at), kmEst: last.est, agoKm: ago.km, agoDays: ago.days,
                    text: [last.day === null ? 'дата не видна' : (last.dayEst ? '≈' : '') + dateRu(dayStr(last.day)), last.at === null ? null : about(km(last.at), last.est)].filter(Boolean).join(' · '),
                    agoText: agoRu(ago, last.est)
                } : null,
                // («скоро» for another reason than the term: «через 15 000 км» beside it would say that there is time)
                next: text === null || raised ? null : {
                    km: t.n.at === null ? null : km(t.n.at), date: t.n.day === null ? null : dayStr(t.n.day), leftKm: left, leftDays: days, est, by: t.by, byText: t.by === 'paper' && row.until ? 'так написано в документе' : BY_RU[t.by], text,
                    about: sooner === null ? null : dayStr(sooner).slice(0, 7), aboutText: sooner === null ? null : 'при вашей езде примерно в ' + monthRu(sooner)
                },
                also: [raised && text !== null ? (QUOTE[t.by] || 'По обычному сроку: ') + text : null, t ? t.also : null].filter(Boolean).join('. ') || null, notes, facts,
                interval: {
                    km: iv ? iv.km : usual ? usual.km : null, months: iv ? iv.months : usual ? usual.months : null, by: iv ? 'owner' : own1 ? 'car' : usual ? 'usual' : null, text: say, why: iv || !usual || (row.until && t && t.by !== 'usual') ? null : upper(usual.why),
                    parts: iv || !own1 ? [] : own1.parts.slice(), can: !row.until, usual: usual ? { km: usual.km, months: usual.months, by: own1 ? 'car' : 'usual' } : null
                },
                until: !!row.until, fromNew: !!t && !!t.fromNew, seasons: row.id === 'wheel_swap', mute, soft, advice,
                history: visits.map((v) => entry(v.e, v.all, km)).concat(alone.map((e) => entry(e, [e], km))).sort((a, b) => (a.date === null) - (b.date === null) || (a.date < b.date ? 1 : a.date > b.date ? -1 : 0)).slice(0, TH.history)
            }
        });
        const span = iv || own1;
        if (t && LEVEL[t.state] > 0) due.push({ row: row.id, level: t.state, km: t.n.at, day: t.n.day, by: t.by, last: from ? from.day : null, which: from && from.which && from.which.length ? from.which.join('+') : null, until: !!row.until, slackKm: span && span.km !== null ? Math.min(3000, span.km / 2) : 3000, slackDays: row.until ? (row.soonDays || 20) : span && span.months !== null ? Math.min(90, span.months * 15) : 90, every: every ? (every.km || 0) + '/' + (every.months || 0) : null, soft, mute, short: row.short, text });
    });
    rows.sort((a, b) => ORDER[a.v.state] - ORDER[b.v.state] || (ORDER[a.v.state] < 2 ? a.urge - b.urge : 0) || a.place - b.place);
    // the workshop's own next visit: nobody knows for what, so it is said above and belongs to no row; for two months after its day
    const V = visit ? { at: visit.p.next.km === null ? null : S.at(visit.p.next.km, visit.day), day: dayNo(visit.p.next.date) } : null, seen = V && !((V.day !== null && today - V.day > TH.staleDays) || (V.day === null && visit.at !== null && V.at <= visit.at));
    const list = rows.map((r) => r.v), names = (st) => list.filter((r) => r.state === st).map((r) => Rows.row(r.id).short), n = { due: names('due'), soon: names('soon') };
    const head = [n.due.length ? 'Пора: ' + some(n.due) : null, n.soon.length ? (n.due.length ? 'скоро: ' : 'Скоро: ') + some(n.soon) : null].filter(Boolean).join('; ') ||
        (list.some((r) => r.state === 'ok') ? (memory.some((e) => e.care === 'soon' && !heard.has(e)) ? 'По срокам порядок, но есть ошибки, которые не стоит откладывать' : 'Ничего не просрочено') : list.some((r) => r.last) ? 'Сроков пока не знаю' : 'Пока пусто: пришлите чек или заказ-наряд, или отметьте сами');
    return {
        from: o,
        answer: {
            v: 1, car: o.car.id, rev: marks.n, today: o.today, head, counts: { due: n.due.length, soon: n.soon.length },
            odo: S.now === null ? null : { km: km(S.now), date: dayStr(S.day), src: S.src }, monthKm: S.rate === null ? null : Math.round(S.rate / 10) * 10,
            bmw: rest || own(o.bmw, 'service_km') || own(o.bmw, 'service_ym') ? { text: 'Ближайшее обслуживание по BMW: ' + bmwLine(o.bmw, S, today) } : null,
            visit: seen ? { text: 'Сервис ждёт на следующее обслуживание: ' + termRu(V, S, today, false), km: V.at === null ? null : km(V.at), date: V.day === null ? null : dayStr(V.day), paper: visit.x.id } : null,
            groups: Rows.GROUPS.map((g) => ({ id: g.id, name: g.name })), rows: list, hidden, asks: asksOf(asks, never), card: o.car.id === null || !o.card ? null : Card.shape(o.card, o.cardRev || 0, o.cardSkip)
        },
        due, done, S
    };
}
/** Counted from new and over by that: when it would have been, and no word on being late. */
const newRu = (n, S) => [n.at !== null && S.now >= n.at ? 'с завода срок был на ' + kmRu(S.show(n.at)) : null, n.day !== null && !(n.at !== null && S.now >= n.at) ? 'с завода срок был ' + dateRu(dayStr(n.day)) : null].filter(Boolean).join('');
const some = (l) => l.slice(0, 3).join(', ') + (l.length > 3 ? ' и ещё ' + (l.length - 3) : '');

function bmwLine(bmw, S, today) {
    const km = own(bmw, 'service_km'), ym = own(bmw, 'service_ym'), odo = own(bmw, 'odo_km'), t = km ? Math.floor(km.t / DAY) : 0;
    const then = km ? (odo && Math.abs(odo.t - km.t) < DAY ? S.at(odo.v, t) : S.on(t)) : null;
    return termRu({ at: km ? (then === null ? (S.now === null ? null : S.now + km.v) : then + km.v) : null, day: ym ? endOf(ym.v) : null }, S, today, false, true) || 'через ' + kmRu(km.v);
}

/** What is on the car: by the newest change of wheels that says it, or new tyres that a workshop fitted since. */
function tyresOn(byRow) {
    const l = (byRow.get('wheel_swap') || []).filter((e) => e.kind === 'done' && e.set && e.day !== null).map((e) => ({ day: e.day, set: e.set }));
    ['summer', 'winter', 'all'].forEach((set) => (byRow.get('tyres_' + set) || []).forEach((e) => { if (e.kind === 'done' && e.day !== null) l.push({ day: e.day, set }); }));
    return l.sort((a, b) => b.day - a.day)[0] || { set: null, day: null };
}

/** BMW's word on the 12 V battery (200, 140, 110, 80), unless the battery is newer than that, or the word is old: a good battery of last year is no news. */
function battOf(bmw, last, today) {
    const b = own(bmw, 'batt'), W = { 200: ['ok', 'в порядке'], 140: ['soon', 'ослаб, советует заменить'], 110: ['due', 'просит заменить'], 80: ['due', 'просит заменить'] };
    if (!b || !W[b.v] || (last && last.day !== null && last.day >= Math.floor(b.t / DAY)) || (b.v === 200 && today - b.t / DAY > TH.staleDays)) return null;
    return { state: W[b.v][0], text: W[b.v][1] };
}

/** One line of a row's history. */
function entry(e, all, km) {
    const s = sumOf(all), papers = all.map((x) => x.paper).filter((p, i, a) => p !== null && a.indexOf(p) === i);
    return {
        kind: e.kind, kindText: e.kind === 'unsure' && e.where ? 'не сказано где' : KIND_RU[e.kind], date: e.day === null ? null : dayStr(e.day), dateEst: !!e.dayEst, dateText: e.day === null ? 'дата не видна' : (e.dayEst ? '≈' : '') + dateRu(dayStr(e.day)),
        km: km(e.at), kmEst: !!e.est && e.at !== null, kmText: e.at === null ? null : about(km(e.at), e.est), part: e.part, sum: s.sum, cur: s.cur, sumText: s.sum === null ? null : Price.exact(s.sum, s.cur),
        seller: e.seller, set: e.set ? SEASON[e.set] : null, src: e.src, papers, mark: e.mark
    };
}

/* ---------------- what changed ---------------- */

function changed(before, after) {
    const was = new Map(before.answer.rows.map((r) => [r.id, r])), out = { done: [], back: [], bought: [], more: [] };
    const at = (r) => (r && r.last ? [r.last.date || '', r.last.km || 0] : null);
    const kinds = (r, k) => (r ? r.history.filter((h) => h.kind === k).length : 0);
    after.answer.rows.concat(before.answer.rows.filter((r) => !after.answer.rows.some((x) => x.id === r.id)).map((r) => ({ id: r.id, last: null, history: [], next: null }))).forEach((r) => {
        const b = was.get(r.id), x = at(b), y = at(r), name = Rows.row(r.id).short;
        if (JSON.stringify(x) !== JSON.stringify(y)) (y && (!x || y[0] > x[0] || (y[0] === x[0] && kinds(r, 'done') >= kinds(b, 'done'))) ? out.done : out.back).push({ name, r });
        else if (kinds(r, 'bought') > kinds(b, 'bought')) out.bought.push({ name, r });
        else if (kinds(r, 'done') > kinds(b, 'done')) out.more.push({ name, r });
        else if (y && r.next && b.next && (r.next.km !== b.next.km || r.next.date !== b.next.date) && r.next.by !== 'bmw') out.done.push({ name, r });
    });
    const names = (l) => l.map((x) => x.name).join(', '), lines = [];
    if (out.done.length) lines.push('Обновил: ' + names(out.done));
    if (out.back.length) lines.push('Пересчитал: ' + out.back.map((x) => x.name + (x.r.last ? ' (последний раз ' + x.r.last.text + ')' : ' (больше нет данных)')).join(', '));
    if (out.bought.length) lines.push('Записал покупку, но не замену: ' + names(out.bought));
    if (out.more.length) lines.push('Добавил в историю: ' + names(out.more));
    const n = out.done.concat(out.back).find((x) => x.r.next);
    // (our default says so here too: it is nobody's prescription)
    const usual = n && n.r.next.by === 'usual';
    if (n) lines.push(n.r.state === 'due' ? 'Пора: ' + n.name + ', ' + (usual ? 'по обычному сроку ' : '') + n.r.next.text : 'Дальше: ' + n.name + (usual ? ' обычно ' : ' ') + n.r.next.text);
    const asked = after.answer.asks.filter((a) => a.kind !== 'never' && !before.answer.asks.some((b) => b.id === a.id)).map((a) => a.kind);
    if (asked.length) lines.push(asked.indexOf('where') >= 0 ? 'Не сказано, что именно меняли: ответьте в таблице' : asked.indexOf('done') >= 0 ? 'Не ясно, сделано ли это: ответьте в таблице' : 'Когда поставите, отметьте в таблице');
    return lines.length ? lines.join('. ') : null;
}

/* ---------------- reminders ---------------- */

/**
 * Told before of this same end (or of a later one): an end that moves a little, or back to a former one, is no news. But once the work was done after that, the
 * next end is another one, also when the two cannot be compared (kilometres then, a date now).
 */
function wasTold(t, d) {
    if (t.lost || t.row !== d.row || LEVEL[t.level] < LEVEL[d.level] || (t.which && d.which && t.which !== d.which)) return false;
    const km = isNum(t.km) && isNum(d.km) ? d.km > t.km + d.slackKm : null, day = isNum(t.day) && isNum(d.day) ? d.day > t.day + d.slackDays : null;
    // (a car that is driven little comes to its end by the date, one that is driven much by the kilometres)
    if (km || day) return false;
    // the interval became another one and moved the end on: «пора» was withdrawn with it, so it is said once more when the new end is there. «Скоро» is not
    if (d.level === 'due' && t.every && d.every && t.every !== d.every && ((isNum(t.km) && isNum(d.km) && d.km > t.km) || (isNum(t.day) && isNum(d.day) && d.day > t.day))) return false;
    // (a paper of before the message that came after it counts too when there is nothing to compare; the same work twice is no news: a paper of today is told of today)
    const on = Math.floor(t.at / DAY), blank = km === null && day === null;
    return !(d.last !== null && (t.last === null || d.last > t.last) && (d.last > on || (blank && d.last > (t.last === null ? on - TH.resetDays : t.last + TH.visitDays))));
}

/** Our own interval is nobody's prescription, and the end of a policy that no paper names is a guess: said so here too. */
function lineOf(d) {
    const due = d.level === 'due', usual = d.by === 'usual', car = d.by === 'car';
    if (usual && d.until) return upper(d.short) + (due ? ': прошёл год' : ': скоро год') + ', проверьте дату полиса';
    return upper(d.short) + (due ? ': пора' : ': скоро') + (usual ? ' по обычному сроку' : car ? ' по нашему расчёту для вашей машины' : '') + (d.text ? ', ' + d.text : '');
}

function remind(T, marks, at) {
    const none = { text: null, marks: null };
    if (!(at.hour >= 9 && at.hour < 21)) return none;
    // our count for the car changes when the card does (BMW answers, he names the gearbox): what it brings goes with the next day's message, not one by one
    const held = marks.told.some((t) => !t.lost && at.now >= t.at && at.now - t.at < TH.holdMs);
    const list = T.due.filter((d) => !d.soft && !d.mute && !(held && d.by === 'car') && !marks.told.some((t) => wasTold(t, d)));
    if (!list.length) return none;
    list.sort((a, b) => LEVEL[b.level] - LEVEL[a.level]);
    const no = marks.told.reduce((a, t) => Math.max(a, t.at), 0), text = list.slice(0, 8).map(lineOf).concat(list.length > 8 ? ['и ещё ' + (list.length - 8)] : []).join('\n');
    return { text, no, marks: Object.assign({}, marks, { told: marks.told.concat(list.map((d) => Object.assign({ row: d.row, level: d.level, km: d.km, day: d.day, last: d.last, which: d.which, at: at.now, no }, d.every ? { every: d.every } : {}))).slice(-TH.told) }) };
}

/** What a message that never arrived told is kept (its time makes the next number another one) and counts no more. */
function undelivered(marks, gone) {
    const out = (t) => !t.lost && t.no !== null && gone(t.no);
    return marks.told.some(out) ? Object.assign({}, marks, { told: marks.told.map((t) => (out(t) ? Object.assign({}, t, { lost: true }) : t)) }) : marks;
}

/* ---------------- the owner's marks ---------------- */

const ID_RE = /^[0-9a-f]{32}$/, PAPER_RE = /^\d{1,16}-\d{1,3}$/, ASK_RE = /^\d{1,16}-\d{1,3}:[a-z_]{1,16}$/;
const DO = ['done', 'checked', 'interval', 'hide', 'mute'];
/** A list with one id in it, or an object, is none: a regular expression alone takes both. */
const like = (re, v) => typeof v === 'string' && re.test(v);
const whole = (v, lo, hi) => Number.isInteger(v) && v >= lo && v <= hi;
const rowsOk = (l, max) => Array.isArray(l) && l.length > 0 && l.length <= (max || 4) && l.every((r, i) => Rows.row(r) !== null && l.indexOf(r) === i);
/**
 * One request makes one mark, but for intervals: more than four rows (a receiver before 0.45.0 drops a mark of more), or rows that keep each its own
 * years, are several. They have one `n`, which no other mark has, so they are undone together by the id of the first.
 */
const partId = (id, i) => (i === 0 ? id : crypto.createHash('sha256').update(id + '/' + i).digest('hex').slice(0, 32));
const together = (list, m) => (m.do === 'interval' ? list.filter((x) => x.do === 'interval' && x.n === m.n) : [m]);
/** «масло, воздушный фильтр каждые 4 000 км; масло в коробке, раздатке, редукторе каждые 40 000 км» */
const DRIVEN = 'масло в ';
function namesRu(rows) {
    let on = false;
    return rows.map((id) => { const s = Rows.row(id).short, x = s.indexOf(DRIVEN) === 0, t = x && on ? s.slice(DRIVEN.length) : s; on = x; return t; }).join(', ');
}
const everySay = (x) => (x.km === null ? 'раз в ' : 'каждые ') + everyRu(x);
const setRu = (x) => namesRu(x.rows) + ' ' + everySay(x);
/** What one row's interval is now and when that ends. «Обновил: масло» would read as if the oil had been changed. */
function termSaid(head, id, T) {
    const r = T.answer.rows.find((x) => x.id === id), iv = r && r.interval, s = Rows.row(id).short, n = r && r.next && r.next.text;
    return head + s + (iv && (iv.km !== null || iv.months !== null) ? ' ' + everySay(iv) : '') + (n ? (r.state === 'due' ? '. Пора: ' : '. Дальше: ') + n : '');
}

/** One mark as it is kept, or null. */
function markOf(m) {
    const id = own(m, 'id'), what = own(m, 'do'), n = own(m, 'n'), get = (k) => { const v = own(m, k); return v === undefined ? null : v; };
    if (!like(ID_RE, id) || DO.indexOf(what) < 0 || !whole(n, 1, Shape.COUNT.max) || !isNum(own(m, 'at'))) return null;
    const x = { id, n, at: m.at, do: what, rows: rowsOk(own(m, 'rows')) ? m.rows.slice() : null };
    if (what === 'hide' && x.rows === null) return like(ASK_RE, own(m, 'ask')) ? Object.assign(x, { ask: m.ask, on: true }) : null;
    if (x.rows === null) return null;
    if (what === 'hide' || what === 'mute') return Object.assign(x, { on: own(m, 'on') !== false });
    if (what === 'interval') return Object.assign(x, { km: whole(get('km'), 500, 300000) ? m.km : null, months: whole(get('months'), 1, 240) ? m.months : null }, isNum(get('said')) ? { said: m.said } : {});
    const t = own(m, 'next'), next = t ? { km: whole(own(t, 'km'), 1, 2000000) ? t.km : null, date: dayNo(own(t, 'date')) === null ? null : t.date } : null;
    Object.assign(x, { date: dayNo(get('date')) === null ? null : m.date, km: whole(get('km'), 0, 2000000) ? m.km : null, paper: like(PAPER_RE, get('paper')) ? m.paper : null, set: own(SEASON, get('set')) ? m.set : null, next: what === 'done' && next && (next.km !== null || next.date !== null) ? next : null });
    return x.date === null && x.paper === null ? null : x;
}

function cleanMarks(v) {
    const list = (k, max) => { const l = own(v, k); return Array.isArray(l) ? l.slice(-max) : []; }, ids = (k) => list(k, TH.ids).filter((x) => like(ID_RE, x));
    const out = { v: 1, n: whole(own(v, 'n'), 0, Shape.COUNT.max) ? v.n : 0, list: list('list', TH.marks).map(markOf).filter(Boolean), seen: ids('seen'), gone: ids('gone') };
    out.told = list('told', TH.told).filter((t) => t && Rows.row(own(t, 'row')) && ['soon', 'due'].indexOf(own(t, 'level')) >= 0 && isNum(own(t, 'at'))).map((t) => Object.assign({ row: t.row, level: t.level, km: isNum(own(t, 'km')) ? t.km : null, day: isNum(own(t, 'day')) ? t.day : null, last: isNum(own(t, 'last')) ? t.last : null, which: like(/^[a-z+]{1,60}$/, own(t, 'which')) ? t.which : null, at: t.at, no: isNum(own(t, 'no')) ? t.no : null }, like(/^\d{1,6}\/\d{1,3}$/, own(t, 'every')) ? { every: t.every } : {}, own(t, 'lost') === true ? { lost: true } : {}));
    out.n = out.list.reduce((a, m) => Math.max(a, m.n), out.n);
    return out;
}

/** papers/marks.json as report_store.js writes it, each car's marks counted no further than an archive may bring them (shape.js COUNT). */
const kept = Shape.obj({ n: Shape.whole(0, Shape.COUNT.start) }, { list: Shape.list(Shape.obj({ n: Shape.whole(1, Shape.COUNT.start), at: Shape.time }, { said: Shape.time }), TH.marks), seen: Shape.list(Shape.any, TH.ids), gone: Shape.list(Shape.any, TH.ids), told: Shape.list(Shape.obj({ at: Shape.time }), TH.told) });
const soundFile = (v) => Shape.isObj(v) && v.v === 1 && Shape.dict(kept, 10000, CAR_RE)(v.cars);

/**
 * The marks with some more, at most TH.marks: when they are too many the oldest «Больше не спрошу» go (a question may come again), never a work, a term or
 * «не меняли» that he wrote down: null then, and he is told.
 */
function fit(list, more) {
    const all = list.concat(more), over = all.length - TH.marks;
    if (over <= 0) return all;
    const can = list.filter((m) => m.do === 'hide' && !m.rows && m.ask && m.ask.indexOf(NEVER) !== 0).slice(0, over);
    return can.length < over ? null : all.filter((m) => can.indexOf(m) < 0);
}
const FULL_RU = 'Отметок уже ' + TH.marks + ', больше не помещается: отмените лишние';

/**
 * One request of the app. c: { now, T: the table as it is, papers: the ids of the car's papers, again: (marks) => count() with them }.
 * The same id once more is «known» and changes nothing. `rev` is old only for the rows that were marked since: a paper that came meanwhile, or
 * a mark of another row, is no reason to refuse.
 */
function mark(marks, body, c) {
    const no = (status, error, more) => ({ status, body: Object.assign({ ok: false, error, retry: 'never' }, more || {}), marks: null }), bad = (field, text) => no(422, 'bad_value', { field, text });
    const get = (k) => { const v = own(body, k); return v === undefined ? null : v; }, what = get('do'), today = dayNo(c.T.answer.today);
    if (!body || typeof body !== 'object' || Array.isArray(body) || !like(ID_RE, get('id')) || !whole(get('rev'), 0, Shape.COUNT.max) || (what !== 'undo' && DO.indexOf(what) < 0)) return no(400, 'bad_mark');
    const fine = (status, next, said, more) => { const T = next ? c.again(next) : c.T; return { status, body: Object.assign({ ok: true, rev: (next || marks).n, said }, more || {}, { health: T.answer }), marks: next }; };
    if (marks.seen.indexOf(body.id) >= 0) return fine(200, null, null, { known: true });
    const seen = (m) => Object.assign({}, m, { n: marks.n + 1, seen: marks.seen.concat([body.id]).slice(-TH.ids) });
    const stale = (rows) => body.rev < marks.n && marks.list.some((m) => m.n > body.rev && m.rows && rows && m.rows.some((r) => rows.indexOf(r) >= 0));

    if (what === 'undo') {
        const of = get('of'), m = marks.list.find((x) => x.id === of);
        if (!m) return marks.gone.indexOf(of) >= 0 ? fine(200, null, null, { known: true }) : no(404, 'no_mark');
        const both = together(marks.list, m).map((x) => x.id);
        const next = seen(Object.assign({}, marks, { list: marks.list.filter((x) => both.indexOf(x.id) < 0), gone: marks.gone.concat(both).slice(-TH.ids) })), T = c.again(next);
        const all = [].concat(...marks.list.filter((x) => both.indexOf(x.id) >= 0).map((x) => x.rows || []));
        return fine(201, next, m.do !== 'interval' ? changed(c.T, T) || 'Отменил' : all.length === 1 ? termSaid('Отменил. Теперь ', all[0], T) : 'Отменил: ' + namesRu(all));
    }
    const one = get('row'), rows = one !== null ? [one] : get('rows'), x = { id: body.id, n: marks.n + 1, at: c.now, do: what };
    let keep = null;
    if (what === 'hide' && rows === null && like(ASK_RE, get('ask')) && body.ask.indexOf(CHANGED) === 0) return fine(201, null, 'Когда меняли? Откройте строку в таблице и отметьте «сделано» с датой');
    if (what === 'hide' && rows === null && like(ASK_RE, get('ask'))) {
        const list = fit(marks.list, [markOf(Object.assign(x, { ask: body.ask }))]);
        if (!list) return bad('row', FULL_RU);
        return fine(201, seen(Object.assign({}, marks, { list })), body.ask.indexOf(NEVER) === 0 ? 'Записал: не меняли' : 'Больше не спрошу', { mark: body.id });
    }
    if (!rowsOk(rows, what === 'interval' ? 8 : 4)) return no(404, 'no_row');
    if (stale(rows)) return no(409, 'changed', { health: c.T.answer });
    x.rows = rows.slice();
    if (what === 'hide' || what === 'mute') {
        if (get('on') !== null && typeof body.on !== 'boolean') return bad('on', 'Да или нет');
        x.on = body.on !== false;
    } else if (what === 'interval') {
        if (get('km') !== null && !whole(body.km, 500, 300000)) return bad('km', 'Пробег от 500 до 300 000 км');
        if (get('months') !== null && !whole(body.months, 1, 240)) return bad('months', 'От 1 до 240 месяцев');
        if (rows.some((r) => Rows.row(r).until)) return bad('row', 'Здесь нужна дата, а не срок');
        x.km = get('km');
        x.months = get('months');
        // keep: the one of the two that he left alone while the rows differ in it: each keeps what it has now
        keep = get('keep');
        if (keep !== null && !((keep === 'km' || keep === 'months') && x[keep] === null && x[keep === 'km' ? 'months' : 'km'] !== null)) return no(400, 'bad_mark');
        if (isNum(c.said)) x.said = c.said;
    } else {
        const date = get('date'), day = dayNo(date), next = get('next'), odo = c.T.answer.odo;
        x.paper = get('paper');
        if (x.paper !== null && c.papers.indexOf(x.paper) < 0) return no(404, 'no_paper');
        if (date === null ? x.paper === null : day === null || day < dayNo('1990-01-01') || day > today) return bad('date', date !== null && day !== null && day > today ? 'Эта дата ещё не наступила' : 'Нужна дата');
        if (get('km') !== null && (!whole(body.km, 0, 2000000) || (odo && c.T.S.now !== null && body.km > odo.km + TH.oddKm + TH.oddKmDay * Math.max(0, today - dayNo(odo.date)) && c.T.S.at(body.km, day === null ? today : day) > c.T.S.now + TH.oddKm))) return bad('km', odo && whole(body.km, 0, 2000000) ? 'Столько машина ещё не проехала: сейчас ' + kmRu(odo.km) : 'Пробег числом');
        if (get('set') !== null && !(typeof body.set === 'string' && own(SEASON, body.set))) return bad('set', 'Летние, зимние или всесезонные');
        x.next = null;
        if (next !== null && what === 'done') {
            const nkm = own(next, 'km') === undefined ? null : next.km, nd = own(next, 'date') === undefined ? null : next.date, from = day === null ? -Infinity : day;
            if (typeof next !== 'object' || (nkm === null && nd === null) || (nkm !== null && !whole(nkm, 1, 2000000)) || (nkm !== null && get('km') !== null && nkm <= body.km) || (nd !== null && (dayNo(nd) === null || dayNo(nd) < from || dayNo(nd) > today + 20 * 366))) return bad('next', 'Срок должен быть позже самой работы');
            x.next = { km: nkm, date: nd };
        }
        x.date = date;
        x.km = get('km');
        x.set = what === 'done' ? get('set') : null;
    }
    // of what replaces its former one a few are kept, for «отменить»
    const sets = [];
    x.rows.forEach((r) => {
        const t = keep === null ? null : c.T.answer.rows.find((y) => y.id === r), v = keep === null ? null : (t && t.interval && t.interval[keep]) || null, s = sets.find((y) => keep === null || y[keep] === v);
        if (s) s.rows.push(r); else sets.push(Object.assign({}, x, { rows: [r] }, keep === null ? {} : { [keep]: v }));
    });
    const put = [];
    sets.forEach((s) => { for (let i = 0; i < s.rows.length; i += 4) put.push(Object.assign({}, s, { id: partId(x.id, put.length), rows: s.rows.slice(i, i + 4) })); });
    const same = [].concat(...put.map((y) => marks.list.filter((m) => what !== 'done' && what !== 'checked' && m.do === what && m.rows && m.rows.join() === y.rows.join()).slice(0, -4)));
    const list = fit(marks.list.filter((m) => same.indexOf(m) < 0), put.map(markOf));
    if (!list) return bad('row', FULL_RU);
    const next = seen(Object.assign({}, marks, { list })), name = rows.map((r) => Rows.row(r).short).join(', ');
    const said = what === 'hide' ? (x.on ? 'Убрал из таблицы: ' : 'Вернул в таблицу: ') + name : what === 'mute' ? (x.on ? 'Не буду напоминать: ' : 'Буду напоминать: ') + name : what === 'checked' ? 'Записал, проверено: ' + name : null;
    if (said) return fine(201, next, said, { mark: x.id });
    if (what === 'interval') return fine(201, next, rows.length === 1 ? termSaid(x.km === null && x.months === null ? 'Вернул как было: ' : 'Записал: ', rows[0], c.again(next)) : x.km === null && x.months === null ? 'Вернул как было: ' + namesRu(rows) : 'Записал: ' + setRu(x) + (sets.length > 1 ? keep === 'km' ? ', по пробегу как было' : ', по времени как было' : ''), { mark: x.id });
    return fine(201, next, changed(c.T, c.again(next)) || 'Записал: ' + name, { mark: x.id });
}

/**
 * Several intervals said at once (VOICE.md): o: { id: 32 hex, list: [{ rows, km, months }], at? (when he said it, kept as `said` of the marks) }, checked already as far as the words go. Both numbers null: his own
 * is put away, there rows null means every row that has one. All or nothing. c as in mark().
 * -> { ok: true, known, said, rows: [...], marks: the ids for «undo», next: marks to save or null } | { ok: false, error, field? }. The same id again changes nothing.
 */
function intervals(marks, o, c) {
    const id = own(o, 'id'), list = own(o, 'list'), idOf = (i) => (i === 0 ? id : crypto.createHash('sha256').update(id + ':' + i).digest('hex').slice(0, 32));
    if (!like(ID_RE, id) || !Array.isArray(list) || !list.length || list.length > 8) return { ok: false, error: 'bad_mark' };
    if (marks.seen.indexOf(id) >= 0) return { ok: true, known: true, said: null, rows: [], marks: [], next: null };
    const jobs = [];
    for (const x of list) {
        const km = own(x, 'km') === undefined ? null : x.km, months = own(x, 'months') === undefined ? null : x.months, back = km === null && months === null;
        let rows = own(x, 'rows');
        if (back && (rows === null || rows === undefined)) rows = Rows.ROWS.map((r) => r.id).filter((r) => { const m = marks.list.filter((y) => y.do === 'interval' && y.rows.indexOf(r) >= 0).reduce((a, y) => (a && a.n > y.n ? a : y), null); return m && (m.km !== null || m.months !== null); });
        else if (!rowsOk(rows, 8)) return { ok: false, error: 'no_row' };
        for (let i = 0; i < rows.length; i += 8) jobs.push({ rows: rows.slice(i, i + 8), km, months });
    }
    if (!jobs.length) return { ok: true, known: false, said: 'Своих сроков у вас и не было', rows: [], marks: [], next: null };
    if (jobs.some((x, i) => x.rows.some((r) => jobs.some((y, j) => j !== i && y.rows.indexOf(r) >= 0)))) return { ok: false, error: 'twice' };
    let now = marks;
    for (let i = 0; i < jobs.length; i++) {
        const r = mark(now, Object.assign({ id: idOf(i), rev: now.n, do: 'interval' }, jobs[i]), Object.assign({}, c, { again: () => c.T, said: own(o, 'at') }));
        if (!r.marks) return { ok: false, error: r.body.error || 'known', field: r.body.field || null };
        now = r.marks;
    }
    const put = jobs.filter((x) => x.km !== null || x.months !== null), back = [].concat(...jobs.filter((x) => x.km === null && x.months === null).map((x) => x.rows));
    return { ok: true, known: false, said: [put.length ? 'Записал: ' + put.map(setRu).join('; ') : null, back.length ? 'Вернул как было: ' + namesRu(back) : null].filter(Boolean).join('. '), rows: [].concat(...jobs.map((x) => x.rows)), marks: jobs.map((x, i) => idOf(i)), next: now };
}

/* ---------------- for a workshop, for a buyer ---------------- */

function sheet(T, o) {
    const a = T.answer, out = ['История обслуживания на ' + dateRu(a.today) + (a.odo ? ', пробег ' + kmRu(a.odo.km) : '')];
    a.groups.forEach((g) => {
        const rows = a.rows.filter((r) => r.group === g.id && r.history.some((h) => h.kind === 'done')).sort((x, y) => Rows.ROWS.indexOf(Rows.row(x.id)) - Rows.ROWS.indexOf(Rows.row(y.id)));
        if (rows.length) out.push('', g.name);
        rows.forEach((r) => {
            out.push(r.name + (r.next && r.next.by !== 'usual' ? ' (следующее: ' + r.next.text + ')' : ''));
            r.history.filter((h) => h.kind === 'done').forEach((h) => out.push('  ' + [h.dateText, h.kmText, h.part, h.seller, o && o.sums ? h.sumText : null, h.src === 'owner' && !h.papers.length ? 'со слов владельца' : null].filter(Boolean).join(' · ')));
        });
    });
    return out.length > 1 ? out.join('\n') : null;
}

module.exports = { soundFile, count, changed, remind, undelivered, mark, intervals, together, cleanMarks, sheet, TH, dayNo, dayStr, addMonths, agoRu };
