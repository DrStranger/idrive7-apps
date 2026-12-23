'use strict';
/**
 * files/poibase.js - a file source (server/CAMS.md "File sources"): the camera files of a POIbase download in KML, which
 * the owner has under his own licence and copies to data/cams/in/paid/poibase/. The format only: no file system, no
 * record, the country only as the file says it (files.js does the rest). Nothing here comes from the data itself: the
 * tests use invented rows.
 *
 * The layout, as we read it: one KML 2.1 file per kind of camera, UTF-8, often one line of up to 2 MB, German names with
 * spaces. The kind and the limit are in the file's name (the names inside are not read):
 *   Blitzer fest, fest <n>kmh, fest <n>mph      a fixed camera, limit n km/h, else 0 (mph turns up in countries with km/h
 *                                               too: not trusted)
 *   ... fest variabel, fest im Tunnel           a fixed camera, limit 0 (variabel: maxspeed_raw)
 *   ... fest Ampel [<n>kmh]                     a red-light camera, limit n or 0
 *   ... fest Abschnittskontrolle [<n>kmh]       the START of an average-speed section: a fixed camera with its limit (no id
 *                                               ties it to an end, and a guessed pair would warn along the wrong road)
 *   ... Abschnittskontrolle Ende, Abstand, Attrappen, Zufahrtskontrolle, LKW, teilstationaer, every mobil file
 *                                               not taken: counted by kind (stats.left), never a row
 * Any other name is skipped. A camera is one <Placemark>: <coordinates>lon,lat[,alt]</coordinates> and a <description>
 * that starts with "[CC-<post code>]" in most of them: CC goes to the driver as the camera's country (files.js believes it
 * only where the borders allow it). The street, the town and the post code are never kept.
 *
 * No ids in the data: a camera's id is a hash of its type and its place at 5 decimals, so the same file again gives the
 * same ids; two points of one type at one place are one (dup: the lower known limit stays, whatever the files' order).
 *
 * Read by a small scanner that goes over the text once (comments, CDATA and tags; indexOf only), so no input makes it run
 * away; patterns only ever see a short slice. A file that does not start as KML (a zip, a web page) or with more bad
 * points than good ones is skipped whole (not_asc: "not like the format", the name every format has for it). A file cut
 * short (KML without its </kml>, or empty) fails the set (err 'cut'): a copy that lost its end is never taken for fewer
 * cameras. A point outside every country's bbox (ctx.inUnion) is dropped while parsing (outside).
 */
const crypto = require('crypto');

const CAPS = Object.freeze({ fileMax: 8 * 1048576, totalMax: 32 * 1048576, rowsMax: 400000, filesMax: 200 });
const FILE_RE = /^Blitzer ([^\r\n]{1,60})\.kml$/;
const LIMIT_RE = /^(fest|fest Ampel|fest Abschnittskontrolle)(?: (\d{1,3})(kmh|mph))?$/;
const COORD_RE = /^(-?\d{1,3}(?:\.\d{1,18})?),[ \t]*(-?\d{1,2}(?:\.\d{1,18})?)(?:,[ \t]*-?\d{1,6}(?:\.\d{1,18})?)?$/;
const CC_AT_RE = /^\s*(?:<!\[CDATA\[)?\s*\[([A-Z]{2})[-\]]/;
const COORD_MAX = 120, DESC_MAX = 80;
/** The kinds of point: the letter kept in ref (all that is kept of a file's name besides type and limit). */
const REF = { fest: 'f', 'fest Ampel': 'r', 'fest Abschnittskontrolle': 's', 'fest variabel': 'v', 'fest im Tunnel': 't' };
const LEFT = {
    'fest Abschnittskontrolle Ende': 'section_end', 'fest Abstand': 'distance', 'fest Attrappen': 'dummy', 'fest Zufahrtskontrolle': 'access', LKW: 'truck'
};

/** A file name -> { kind: 'point', type, lim, raw, ref } | { kind: 'left', left } (known, not taken) | null (not ours). */
function kindOf(name) {
    const f = FILE_RE.exec(String(name));
    if (!f) return null;
    const s = f[1];
    if (Object.prototype.hasOwnProperty.call(LEFT, s)) return { kind: 'left', left: LEFT[s] };
    // the umlaut in any encoding a zip or a copy may give it (one letter, two, or an escape)
    if (/^teilstation[^ ]{1,8}r$/.test(s)) return { kind: 'left', left: 'semi' };
    if (/^mobil(?: [A-Za-z0-9 ]{1,30})?$/.test(s)) return { kind: 'left', left: 'mobile' };
    if (s === 'fest variabel') return { kind: 'point', type: 'fixed', lim: 0, raw: 'variable', ref: REF[s] };
    if (s === 'fest im Tunnel') return { kind: 'point', type: 'fixed', lim: 0, raw: null, ref: REF[s] };
    const m = LIMIT_RE.exec(s);
    if (!m) return null;
    const lim = m[3] === 'kmh' ? Number(m[2]) : 0;
    if (lim > 300) return null;
    return { kind: 'point', type: m[1] === 'fest Ampel' ? 'red_light' : 'fixed', lim, raw: null, ref: REF[m[1]] };
}

const accept = (name) => kindOf(name) !== null;

/** End of an XML name that starts at i (at most 40 characters are looked at). */
function nameEnd(t, i) {
    let j = i;
    for (const n = Math.min(t.length, i + 40); j < n; j++) {
        const c = t.charCodeAt(j);
        if (!((c >= 97 && c <= 122) || (c >= 65 && c <= 90) || (c >= 48 && c <= 57) || c === 95 || c === 45 || c === 46 || c === 58)) break;
    }
    return j;
}

/**
 * One file's text (latin-1: every tag, number and country code is ASCII) from its start to </kml>, once: each(coords,
 * desc) per <Placemark> (coords null when it is broken: no or more than one <coordinates>, not closed), at most room of
 * them. -> { other (it starts as something else than KML), end (</kml> seen), n (placemarks), over (more than room) };
 * neither other nor end: KML cut short, or nothing at all.
 */
function scan(t, room, each) {
    const r = { other: false, end: false, n: 0, over: false };
    let i = t.startsWith('\xEF\xBB\xBF') ? 3 : 0;
    // before the first "<" only white space (a zip may hold KML as it is: that is a zip, and maybe another kind's file)
    const a0 = t.indexOf('<', i);
    if (a0 < 0 ? t.slice(i, i + 256).trim() !== '' : a0 - i > 256 || t.slice(i, a0).trim() !== '') { r.other = true; return r; }
    let root = false;
    let inP = false, co = -1, de = -1, n = 0, coords = null, desc = null;
    const point = (good) => { r.n++; inP = false; each(good && n === 1 && co < 0 && de < 0 ? coords : null, desc || ''); };
    while (!r.over) {
        const a = t.indexOf('<', i);
        if (a < 0) break;
        const c = t.charCodeAt(a + 1);
        if (c === 33 || c === 63) {                                   // <!-- -->, <![CDATA[ ]]>, <!DOCTYPE>, <? ?>: no tag inside them counts
            const till = t.startsWith('<!--', a) ? '-->' : t.startsWith('<![CDATA[', a) ? ']]>' : c === 63 ? '?>' : '>';
            const e = t.indexOf(till, a + 2);
            if (e < 0) break;
            i = e + till.length;
            continue;
        }
        const close = c === 47;
        const b = a + (close ? 2 : 1), q = nameEnd(t, b);
        if (q === b) { i = a + 1; continue; }                         // a bare "<" in a text
        const e = t.indexOf('>', q);
        if (e < 0) break;
        const name = t.slice(b, q);
        const empty = !close && t.charCodeAt(e - 1) === 47;
        i = e + 1;
        if (!root) {
            if (close || name !== 'kml') { r.other = true; return r; }
            root = true;
            continue;
        }
        if (close) {
            if (name === 'kml') { r.end = true; break; }
            if (name === 'coordinates' && co >= 0) { coords = a - co <= COORD_MAX ? t.slice(co, a).trim() : null; co = -1; n++; }
            else if (name === 'description' && de >= 0) { if (desc === null) desc = t.slice(de, Math.min(a, de + DESC_MAX)); de = -1; }
            else if (name === 'Placemark' && inP) point(true);
            continue;
        }
        if (name === 'Placemark') {
            if (inP) point(false);                                    // the one before was never closed
            if (r.n >= room) { r.over = true; break; }
            inP = true; co = -1; de = -1; n = 0; coords = null; desc = null;
            if (empty) point(false);
        } else if (inP && !empty) {
            if (co >= 0) n = 2;                                       // a tag inside <coordinates>: broken
            if (name === 'coordinates') co = i;
            else if (name === 'description' && de < 0) de = i;
        }
    }
    if (inP) point(false);
    return r;
}

/** Growable typed columns of the points (about 25 B a row, off the heap). */
function cols() {
    const KINDS = { lat: Int32Array, lon: Int32Array, red: Uint8Array, lim: Uint16Array, vari: Uint8Array, cc: Uint16Array, ref: Uint8Array };
    const C = { n: 0, cap: 0 };
    const grow = () => {
        const cap = Math.max(4096, C.cap * 2);
        Object.keys(KINDS).forEach((k) => { const a = new KINDS[k](cap); if (C[k]) a.set(C[k]); C[k] = a; });
        C.cap = cap;
    };
    grow();
    C.add = (lat5, lon5, k, cc) => {
        if (C.n === C.cap) grow();
        const i = C.n++;
        C.lat[i] = lat5; C.lon[i] = lon5; C.red[i] = k.type === 'red_light' ? 1 : 0; C.lim[i] = k.lim; C.vari[i] = k.raw ? 1 : 0; C.cc[i] = cc; C.ref[i] = k.ref.charCodeAt(0);
    };
    /**
     * The rows that stay, in their order: of the rows of one type at one place the first, with the lowest known limit of
     * them and the first country; the others are counted (stats.dup).
     */
    C.dedupe = (stats) => {
        const key = new Float64Array(C.n), ord = new Uint32Array(C.n), dead = new Uint8Array(C.n);
        for (let i = 0; i < C.n; i++) { key[i] = ((C.lat[i] + 9000000) * 36000001 + C.lon[i] + 18000000) * 2 + C.red[i]; ord[i] = i; }
        ord.sort((a, b) => (key[a] - key[b]) || (a - b));
        let first = 0;
        for (let j = 1; j < C.n; j++) {
            const i = ord[j], f = ord[first];
            if (key[i] !== key[f]) { first = j; continue; }
            dead[i] = 1;
            stats.dup++;
            if (C.lim[i] > 0 && (!C.lim[f] || C.lim[i] < C.lim[f])) C.lim[f] = C.lim[i];
            if (C.vari[i]) C.vari[f] = 1;
            if (!C.cc[f]) C.cc[f] = C.cc[i];
        }
        const live = new Uint32Array(C.n - stats.dup);
        for (let i = 0, a = 0; i < C.n; i++) if (!dead[i]) live[a++] = i;
        return live;
    };
    return C;
}

/** A camera's id: its type's letter and 64 bits of a hash of its type and place at 5 decimals, base 36. */
function idOf(red, lat5, lon5) {
    const h = crypto.createHash('sha256').update('poibase:' + (red ? 'red_light' : 'fixed') + ':' + lat5 + ':' + lon5).digest();
    return (red ? 'r' : 'f') + h.readBigUInt64BE(0).toString(36);
}

const none = () => ({ n: 0, get: () => null });

/**
 * files: [{ name, buf, mtimeMs }] (the accepted files, capped by files.js); ctx: { inUnion(lat, lon), rowsMax }.
 * -> { points: { n, get(i) -> { id, ref, lat, lon, type, maxspeed, maxspeed_raw?, country? } } (columns: one object per call),
 *      sections: [] (none: see the starts above),
 *      stats: { files (taken kinds, read), lines (placemarks), bad, bad_files, not_asc, range, dup, outside, starts (sections'
 *               starts), left: { mobile, section_end, distance, dummy, access, truck, semi } (points of the kinds not taken), skipped,
 *               cut? (the file without its end) },
 *      feedDate, err? ('too_big': more placemarks than the cap; 'cut': a file without its end) }
 */
function parse(files, ctx) {
    const c = ctx || {};
    const inUnion = typeof c.inUnion === 'function' ? c.inUnion : () => true;
    const rowsMax = c.rowsMax > 0 ? c.rowsMax : CAPS.rowsMax;
    const stats = { files: 0, lines: 0, bad: 0, bad_files: {}, not_asc: [], range: 0, dup: 0, outside: 0, starts: 0, left: {}, skipped: 0 };
    const fail = (err) => ({ points: none(), sections: [], stats, feedDate: null, err });
    const C = cols();
    let newest = 0;
    const list = (Array.isArray(files) ? files : []).slice().sort((a, b) => (a.name < b.name ? -1 : a.name > b.name ? 1 : 0));
    for (const f of list) {
        const k = kindOf(f.name);
        if (!k || !Buffer.isBuffer(f.buf)) { stats.skipped++; continue; }
        const text = f.buf.toString('latin1');
        const room = rowsMax - stats.lines;
        if (k.kind === 'left') {
            // not taken: only counted, whatever state the file is in
            const s = scan(text, room, () => {});
            stats.lines += s.n;
            if (s.over) return fail('too_big');
            stats.left[k.left] = (stats.left[k.left] || 0) + s.n;
            continue;
        }
        const n0 = C.n;
        let bad = 0, range = 0, outside = 0;
        const s = scan(text, room, (coords, desc) => {
            const x = coords === null ? null : COORD_RE.exec(coords);
            if (!x) { bad++; return; }
            const lon = Number(x[1]), lat = Number(x[2]);
            if (!(lat >= -90 && lat <= 90 && lon >= -180 && lon <= 180) || (lat === 0 && lon === 0)) { range++; return; }
            if (!inUnion(lat, lon)) { outside++; return; }
            const cc = CC_AT_RE.exec(desc);
            C.add(Math.round(lat * 1e5), Math.round(lon * 1e5), k, cc ? (cc[1].charCodeAt(0) - 65) * 26 + cc[1].charCodeAt(1) - 64 : 0);
        });
        stats.lines += s.n;
        if (s.over) return fail('too_big');
        // nothing at all, or KML that never ends: a copy or a download cut short
        if (!s.other && !s.end) { stats.cut = f.name; return fail('cut'); }
        if (bad) { stats.bad += bad; stats.bad_files[f.name] = bad; }
        if (s.other || bad * 2 > s.n) { C.n = n0; stats.not_asc.push(f.name); continue; }
        stats.files++;
        stats.range += range;
        stats.outside += outside;
        if (k.ref === 's') stats.starts += C.n - n0;
        if (f.mtimeMs > newest) newest = f.mtimeMs;
    }
    const live = C.dedupe(stats);
    const points = {
        n: live.length,
        get(j) {
            const i = live[j];
            const p = {
                id: idOf(C.red[i] === 1, C.lat[i], C.lon[i]), ref: String.fromCharCode(C.ref[i]), lat: C.lat[i] / 1e5, lon: C.lon[i] / 1e5, type: C.red[i] ? 'red_light' : 'fixed', maxspeed: C.lim[i]
            };
            if (!C.lim[i] && C.vari[i]) p.maxspeed_raw = 'variable';
            if (C.cc[i]) p.country = String.fromCharCode(65 + Math.floor((C.cc[i] - 1) / 26), 65 + (C.cc[i] - 1) % 26);
            return p;
        }
    };
    return { points, sections: [], stats, feedDate: newest > 0 ? new Date(newest).toISOString().slice(0, 10) : null };
}

module.exports = { id: 'poibase', dir: 'poibase', accept, caps: CAPS, parse, kindOf, scan, idOf };
