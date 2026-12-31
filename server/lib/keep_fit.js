'use strict';
/**
 * keep_fit.js - would a server take this file of an archive? One answer for both ways (server/KEEP.md): keep_in.js refuses by it, keep_out.js puts what it would
 * refuse into the archive's folder unread/ and says so beforehand. Whoever changes a rule changes it here, for both.
 *
 *   new Scale().on(rel, size)  -> { why, json, add(bytes), end(value) }: one file, in the order of the archive. add() and end() give `why` back: null |
 *                                 { why: 'big', rule, max }   rule: 'size' over the biggest of its kind, 'deep' lists in lists without end, 'heavy' would fill the memory by itself,
 *                                                             'held' together with those before it, 'many' more files of its kind than are kept
 *                                 { why: 'content' }          it is not what its name says (sound())
 *                                 json: its bytes are wanted, for end(): value: the parsed JSON, or null: none
 *   sound(rel, value)          could the part of this server that writes this file have written this? Each says so itself, with the bounds that it holds when it writes and
 *                              when it reads back (KINDS below): a number that is none, or so high that there is no next one, comes from elsewhere. What time it
 *                              is now is no matter here (shape.js clock): an archive of ours is taken by a server whose clock is wrong, and one whose clock jumps keeps its files
 *   parse(buf)                 -> the value; null: it is no JSON; undefined: too deep, it could not be written again
 *   weightOf(bytes)            what a JSON takes in memory, about (checks)
 *
 * A JSON is judged by what it is in memory, not by its length: 3 bytes of "[]," are some 40 there, one letter that is not Latin makes a whole text twice as
 * long, and the container has 256 MB. Counted while it goes by, roughly and mostly too much: the text and the values, and for every list, object, value and name what V8
 * takes for one at the worst (tools/keep_check.js section 11 measures it). One file at most HEAVY; HELD: all that the receiver may hold at once, every trip's line in
 * its list with it (trips.js heldBy). A minute's summary is opened with all the others of its trip, one after the other, and none is kept.
 */
const S = require('./shape');
const T = require('./trips');
const Report = require('./report_shape');
const Papers = require('./report_papers');
const Table = require('./health');
const Card = require('./car_card');
const Price = require('./fuel_price');
const Faults = require('./faults');
const CarFaults = require('./faults_car');
const RaceBox = require('./racebox');
const Older = require('./older');
const Dash = require('./dash_store');
const Cams = require('../cams/sound');
const { CAR_RE } = require('./format');
const { UP_RE, UNREAD_MAX, unreadSound } = require('./report_store');
const { MINE_MAX } = require('./keys');

const UPS_MAX = 2000;          // (report_uploads.js upKnownMax)
/** Files of a kind that their writer keeps no more of: [the path; what its groups say is counted by itself, how many]. The lists of these are in memory, and a page shows each. */
const COUNTS = [
    [/^racebox\/([^/]+)\/[^/]+\/info\.json$/, 300], [/^dash\/([^/]+)\/u_[a-z0-9]{6}\.json$/, Dash.ALL_MAX], [/^dash\/([^/]+)\/u_[a-z0-9]{6}\.(sent)\.json$/, Dash.ALL_MAX],
    [/^dash\/([^/]+)\/old\/(u_[a-z0-9]{6})\.\d+\.json$/, Dash.REV_MAX],
    [/^papers\/(unread)\/\d+\.json$/, UNREAD_MAX],
    [new RegExp('^(reports/[^/]+/health|reports/[^/]+/prices|reports/bmw_faults|faults/[^/.]+)' + Older.RE.replace('(', '(?:') + '$'), 100]
];
const OLDER = (s) => new RegExp('^' + s + Older.RE + '$');
const KiB = 1024, MiB = 1024 * KiB;
const FILE_MAX = 64 * MiB, HEAVY = 32 * MiB, HELD = 48 * MiB;
const UPS = S.obj({ v: S.is(1), ups: S.list(S.obj({ id: S.str(32, UP_RE), at: S.whole(0, S.TIME_MAX) }, { say: S.yes, bad: S.yes, set: S.yes }), UPS_MAX) }), MINE = S.obj({ v: S.is(1), cars: S.list(S.str(32, CAR_RE), MINE_MAX) }), SEEN = S.obj({ v: S.is(1), n: S.whole(0, Number.MAX_SAFE_INTEGER) });          // (how far it was: keep_in.js counts it again)
/**
 * Every JSON that an archive may bring: [its path, the biggest there may be: what the server itself writes with room to spare, held: it lies in memory while the receiver
 * runs, together with the others (the rest are opened one by one), its writer's word: (value, the parts of the path) => true | false].
 * (A full minute's summary is some 20 KiB, one of an hour 1 MiB; a trip.json of 10 000 minutes, a week without a stop, 2.5 MiB; 1000 papers some 400 KiB; a trip's report 5 to 20 KiB: a page may open hundreds of them for one answer.)
 */
const KINDS = [
    [/^cars\/([^/]+)\/trips\/([^/]+)\/trip\.json$/, 4 * MiB, false, (v, m) => T.tripSound(v, m[1], m[2])],
    [/^cars\/[^/]+\/trips\/[^/]+\/seg\/(\d{6})(?:~([0-9a-f]{8}))?\.json$/, 2 * MiB, false, (v, m) => T.segSound(v, Number(m[1]), m[2] || null)],
    [/^papers\/index\.json$/, 8 * MiB, true, (v) => Papers.soundFile(v)], [/^papers\/me\.json$/, MiB, true, (v) => S.isObj(v) && v.v === 1],
    [/^papers\/marks\.json$/, 8 * MiB, true, (v) => Table.soundFile(v)], [/^papers\/cards\.json$/, 8 * MiB, true, (v) => Card.soundFile(v)], [/^papers\/uploads\.json$/, 8 * MiB, true, (v) => UPS(v)],
    [/^papers\/unread\/(\d{1,15})\.json$/, 64 * KiB, false, (v, m) => unreadSound(v, Number(m[1]))],
    [/^reports\/prices_seen\.json$/, 4 * KiB, true, (v) => SEEN(v)], [/^reports\/bmw_faults\.json$/, 256 * KiB, true, (v) => Faults.soundFile(v)],
    [/^reports\/[^/]+\/wheels\.json$/, 4 * MiB, true, (v) => Report.wheels(v)], [/^reports\/[^/]+\/prices\.json$/, 4 * MiB, true, (v) => Price.soundFile(v)],
    [/^reports\/([^/]+)\/state\.json$/, 4 * MiB, true, (v, m) => Report.state(v, m[1])], [/^reports\/([^/]+)\/records\.json$/, 4 * MiB, true, (v, m) => Report.records(v, m[1])],
    [/^reports\/[^/]+\/index\.json$/, 32 * MiB, true, (v) => Report.index(v)], [/^reports\/[^/]+\/health\.json$/, 32 * MiB, true, (v) => Report.health(v)], [/^reports\/[^/]+\/tyres\.json$/, 32 * MiB, true, (v) => Report.tyres(v)],
    [/^reports\/([^/]+)\/([^/.]+)\.json$/, 512 * KiB, false, (v, m) => Report.report(v, m[1], m[2])],
    // the years of what did not fit into a list any more (older.js): no page opens one
    [OLDER('reports/[^/]+/health'), 8 * MiB, false, Older.sound(Report.healthRow)], [OLDER('reports/[^/]+/prices'), 8 * MiB, false, Older.sound(Price.sound)],
    [OLDER('reports/bmw_faults'), 8 * MiB, false, Older.sound(Faults.leftSound)], [OLDER('faults/[^/.]+'), 8 * MiB, false, Older.sound(Faults.leftSound)],
    [/^faults\/([^/.]+)\.json$/, 512 * KiB, true, (v, m) => CarFaults.soundFile(v, m[1])],
    [/^racebox\/([^/]+)\/([^/]+)\/info\.json$/, 256 * KiB, true, (v, m) => RaceBox.infoSound(v, m[1], m[2])], [/^racebox\/[^/]+\/[^/]+\/summary\.json$/, 8 * MiB, false, (v) => RaceBox.summarySound(v)],
    [/^dash\/[^/]+\/index\.json$/, 256 * KiB, false, (v) => Dash.soundFile('index', v)], [/^dash\/[^/]+\/(u_[a-z0-9]{6})\.sent\.json$/, 256 * KiB, false, (v, m) => Dash.soundFile('sent', v, m[1])],
    [/^dash\/[^/]+\/(u_[a-z0-9]{6})\.json$/, 256 * KiB, false, (v, m) => Dash.soundFile('draft', v, m[1])], [/^dash\/[^/]+\/old\/(u_[a-z0-9]{6})\.(\d+)\.json$/, 256 * KiB, false, (v, m) => Dash.soundFile('old', v, m[1], Number(m[2]))],
    [/^cams\/in\/settings\.json$/, MiB, true, (v) => Cams.settings(v)], [/^cams\/in\/manual\.json$/, 4 * MiB, true, (v) => Cams.manual(v)], [/^cams\/in\/marks\.json$/, 16 * MiB, true, (v) => Cams.marks(v)],
    [/^mine\.json$/, 256 * KiB, true, (v) => MINE(v)],
    // the archive's own two (keep_in.js takes out of them what it knows)
    [/^settings\.json$/, 64 * KiB, false, S.isObj], [/^keys\.json$/, 8 * MiB, false, S.isObj]
];
const DASH = /^dash\//;                                          // (a dashboard's own numbers may be any: dash_store.js sane())
const LATER = /^unread\//, TRIP = KINDS[0][0], MINUTE = /^(cars\/[^/]+\/trips\/[^/]+)\/seg\/\d{6}\.json$/;                    // unread/: plain bytes that nobody opens: only the disk is their limit

const COST = new Uint8Array(256);
COST[0x5b] = 40; COST[0x7b] = 60; COST[0x2c] = 16; COST[0x3a] = 12; COST[0x22] = 6;            // [ { , : "
const SHAPE = 180, SEED = require('crypto').randomBytes(4).readInt32LE(0);
const fresh = () => ({ n: 0, more: 0, wide: false, depth: 0, deep: false, text: false, esc: false, word: SEED, open: [], seen: new Set() });
/**
 * n: the letters, more: what their lists and values cost, wide: is one of them (or an escaped one) not Latin? depth: of lists and objects, those in a text not counted.
 * Objects with the same names in the same order share one description of it (V8's map); each new beginning of such a row of names (`seen`: their sums; `word`: that of the
 * last text) costs one more. That is what tells ten thousand trips from ten thousand objects of which no two are alike, which take several times as much.
 */
function count(s, b) {
    let n = s.n, more = s.more, wide = s.wide, text = s.text, esc = s.esc, word = s.word;
    const open = s.open;
    for (let i = 0; i < b.length; i++) {
        const c = b[i];
        if (text) word = Math.imul(word ^ c, 16777619);
        if (c >= 0x80) { wide = true; if (c < 0xc0) continue; }
        n++;
        more += COST[c];
        if (text) {
            if (esc) esc = false; else if (c === 0x5c) { esc = true; wide = true; } else if (c === 0x22) text = false;
        } else if (c === 0x22) { text = true; word = SEED; }
        else if (c === 0x3a) {
            const at = open.length - 1, row = Math.imul((at < 0 ? 0 : open[at]) ^ word ^ (word >>> 15), 0x5bd1e995) + 1 | 0, k = row >> 2;
            if (at >= 0) open[at] = row;
            if (!s.seen.has(k)) { s.seen.add(k); more += SHAPE; }
        } else if (c === 0x5b || c === 0x7b) { if (++s.depth > S.DEPTH) s.deep = true; else open.push(SEED); } else if (c === 0x5d || c === 0x7d) { s.depth--; open.pop(); }
    }
    s.n = n; s.more = more; s.wide = wide; s.text = text; s.esc = esc; s.word = word;
}
// (each letter twice: in the text while it is opened, and in the values)
const weight = (s) => s.more + s.n * (s.wide ? 4 : 2);
function weightOf(b) { const s = fresh(); count(s, b); return weight(s); }
function parse(buf) {
    const s = fresh();
    count(s, buf);
    if (s.deep) return undefined;
    try { return JSON.parse(buf.toString('utf8')); } catch (e) { return null; }
}

const no = (rule, max) => ({ why: 'big', rule, max });
const kindOf = (rel) => (LATER.test(rel) ? null : KINDS.find((k) => k[0].test(rel)) || null);

function sound(rel, v) {
    const k = kindOf(rel);
    return !k || (v !== null && v !== undefined && S.plain(v, DASH.test(rel)) && k[3](v, k[0].exec(rel)));
}

class Scale {
    constructor() { this.held = 0; this.count = new Map(); this.trip = null; this.names = new Set(); this.left = new Map(); }

    /** One more of those that are counted. -> false: too many */
    fits(rel) {
        for (const [re, most] of COUNTS) {
            const m = re.exec(rel);
            if (!m) continue;
            const key = m.slice(1).join('/') + ' ' + most, n = (this.count.get(key) || 0) + 1;
            if (n > most) return false;
            this.count.set(key, n);
        }
        return true;
    }
    /** The columns of a trip's minutes together: no more than a trip counts (trips.js NAMES_MAX). (The minutes of a trip follow each other: `left` is only for an archive that mixes them) */
    named(trip, sum) {
        if (trip !== this.trip) { if (this.trip !== null) this.left.set(this.trip, this.names.size + (this.left.get(this.trip) || 0)); this.trip = trip; this.names = new Set(); }
        T.namesOf(sum).forEach((k) => this.names.add(k));
        return this.names.size + (this.left.get(trip) || 0) <= T.NAMES_MAX;
    }

    on(rel, size) {
        const me = this, kind = kindOf(rel), max = LATER.test(rel) ? Infinity : kind ? kind[1] : FILE_MAX, s = fresh();
        return {
            why: size > max ? no('size', max) : !this.fits(rel) ? no('many') : null,
            json: !!kind,
            add(b) {
                if (!kind || this.why) return this.why;
                count(s, b);
                const w = weight(s);
                if (s.deep) this.why = no('deep', S.DEPTH); else if (w > HEAVY) this.why = no('heavy', HEAVY); else if (kind[2] && me.held + w > HELD) this.why = no('held', HELD);
                return this.why;
            },
            end(value) {
                if (!kind || this.why) return this.why;
                if (!sound(rel, value)) { this.why = { why: 'content' }; return this.why; }
                const minute = MINUTE.exec(rel);
                if (minute && !me.named(minute[1], value)) { this.why = { why: 'content' }; return this.why; }
                const w = kind[2] ? weight(s) : TRIP.test(rel) ? T.heldBy(T.listView(value), T.bootSpans(value.segs)) : 0;
                if (me.held + w > HELD) this.why = no('held', HELD); else me.held += w;
                return this.why;
            }
        };
    }
}

module.exports = { Scale, sound, parse, weightOf, FILE_MAX, HEAVY, HELD, KINDS };
