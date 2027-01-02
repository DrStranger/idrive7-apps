'use strict';
/**
 * merge.js - one country's records from every source -> the country's base (server/CAMS.md "Merging"):
 *  - two points are one camera when they are at most R apart: 30 m; 50 m when either is on a motorway/trunk or has a
 *    limit of 100 or more; a source's own matchRadiusM (up to 100 m) when its coordinates are coarser. fixed and
 *    red_light are one family; sections match sections whose both ends are within 100 m in the same direction;
 *    mobile_zone and zone each match their own kind within 200 m; a check of the day (a record that expires: South
 *    Tyrol's it_bz) matches nothing and nothing matches it (mobile police at work today is not a camera's place);
 *  - directions must agree: within 45 degrees, or either unknown, or either both ways. 135 degrees or more apart
 *    (opposite) never merge at any distance, nor do 45..135;
 *  - a group takes at most one record of each source, but (opts.twins: the builder) points of one source within 10 m
 *    with compatible directions are one camera (the owner, 18.12.2026: a source that lists one camera twice; two known
 *    opposite ones stay two). tools/cams_base.js does not pass it: the car's built-in base stays the one released with
 *    0.33.0 until a car release builds it again;
 *    priority own > official > curated (rs_toll) > osm > paid (SCDB) > other > one that only adds (POIbase): the position, type and id come from the
 *    best; the limit is the first non-zero, the bearing the first known, by priority; fixed + red_light -> red_light
 *    (a paid red_light only with a limit, and never on the owner's own record); sources and licences are united. So a
 *    paid row never moves, renames or turns a camera of the others (ids stay when a paid file comes or goes: the owner's
 *    hides and the car's marks name cameras by id): it adds its limit where none is known, red_light (Redlight_<n>),
 *    confidence; its own place counts only in a group of paid rows alone;
 *  - a paid point without a direction joins the nearest group it matches (never a farther one: that may be the other
 *    carriageway's camera, review of 18.12.2026); when a group facing the other way (135 degrees or more) matches it too, also
 *    one that holds a paid row already, and the nearest is not at least 10 m nearer than it, both ways are there: it
 *    joins neither and is kept as covered in the nearest one's src (folded, covered), adding nothing;
 *  - a source that only adds (sources.json addOnly: POIbase, whose places are off by 25-100 m) comes after all the others
 *    (addPoints): a point of it within its matchRadiusM (100 m) of any camera of another source, whichever row of that
 *    camera's group, is that camera and never a second warning. The nearest one takes the group's place for its source,
 *    every further one is covered. It gives its limit where the group has none (maxspeed_src says so) and nothing else:
 *    no id, place, type, direction, confidence or date of a camera another source has changes when such a source comes or
 *    goes. Only where no
 *    other source has a camera is it one of its own. The radius is its own too: rows of the other sources still meet at
 *    theirs, and two of their cameras are never joined through a point of it;
 *  - a section under 200 m (other than the owner's own) is no section: dropped (review D-5);
 *  - a section of paid or other sources only whose both ends lie within 2 km of a corridor (Serbia's toll tickets,
 *    rs_toll: the sections of one corridor and way) and whose direction is within 45 degrees of the corridor's there
 *    folds into the corridor's section nearest its start: one stretch, the ticket's. This comes before the points fold
 *    into the sections, so a camera at such a section's end stays a camera of its own;
 *  - then a point within 50 m of the start or the end of a section folds into the section when it is one of the
 *    section's own devices (OSM), or faces the section's way (within 45 degrees); a point of unknown direction only within
 *    15 m, a point that faces both ways never (it warns the other way too: review D-6 of 17.12.2026). A section led by a
 *    paid row takes another source's camera at its start only, never at its end (that camera stays in the pack). The
 *    first section in their order that takes a point keeps it; a grid of the sections' ends finds them (endsIndex). A
 *    point only an adding source has folds within its own radius of the start of any row the section stands for
 *    (foldAdds: POIbase gives a section's start as a point, the section already warns), within 15 m only of its end (the
 *    car takes a section at its start: a camera past the end, or the start of the way back, is one nobody else warns of)
 *    and of a toll corridor's plaza (a plaza is no camera);
 *  - confidence: the best member's, +0.1 for each further independent source, at most 1.0;
 *  - first_seen: our first date for the member's id (seen, kept across builds); last_seen: its newest fetch;
 *  - an accepted "no camera here" mark hides the record (kept in the base and on /cams, never in a pack), and a point of
 *    paid sources only within 50 m of a hidden one, directions compatible: a paid file never brings it back. A mark that
 *    names an adding source's camera hides that camera alone, never one another source has there. The mark knows the place
 *    too (hide_at): an id that the feed has given to a camera elsewhere hides nothing, and the camera of that source at the
 *    place is the hidden one, whatever its id is now (hidesNow).
 */
const G = require('./geo');
const S = require('./settings');

const FAMILY = { fixed: 'point', red_light: 'point', average_section: 'section', mobile_zone: 'mobile', zone: 'zone' };
const CELL = 0.001;
const SAME_SOURCE_M = 10;
const TOLL_M = 2000;
const HIDE_M = 50;
const HIDE_MOVED_M = 300;   // a hidden camera's id this far from where it stood names another camera now (a feed numbered anew)
const HIDE_FROM_M = 2000;   // ... or this far from the mark itself (a mark's camera is within 1000 m of it)
const HIDE_SAME_M = 30;     // ... and the hidden one is its source's record this near the place
const COVER_M = 10;
const MEMBER_M = 100;       // a member of a group lies at most this far from its first row (match's largest radius)

function compat(a, b) {
    if (a.bidir || b.bidir || a.bearing === null || b.bearing === null || a.bearing === undefined || b.bearing === undefined) return true;
    return G.angDiff(a.bearing, b.bearing) <= 45;
}

function radiusOf(source) {
    const s = S.SRC[source];
    return s && s.matchRadiusM > 0 ? Math.min(100, s.matchRadiusM) : 0;
}

/** Do a (a group's best) and r match, and how far apart (null: no). */
function match(a, r) {
    const f = FAMILY[a.type];
    if (f !== FAMILY[r.type]) return null;
    if (f === 'section') {
        if (!a.section || !r.section) return null;
        const d0 = G.dist(a.lat, a.lon, r.lat, r.lon), d1 = G.dist(a.section.end_lat, a.section.end_lon, r.section.end_lat, r.section.end_lon);
        if (d0 > 100 || d1 > 100 || G.angDiff(a.bearing, r.bearing) > 45) return null;
        return d0 + d1;
    }
    if (!compat(a, r)) return null;
    const d = G.dist(a.lat, a.lon, r.lat, r.lon);
    let R = 200;
    if (f === 'point') {
        R = (a.road === 'fast' || r.road === 'fast' || a.maxspeed >= 100 || r.maxspeed >= 100) ? 50 : 30;
        R = Math.max(R, radiusOf(a.source), radiusOf(r.source));
    }
    return d <= R ? d : null;
}

const cellKey = (i, j) => i + ':' + j;
/** A check of the day: a record that expires, or one of a day list (settings.isDayList: South Tyrol's it_bz). */
const dayCheck = (r) => typeof r.expires === 'number' || S.isDayList(r.source);

/** May r join g although g has a record of r's source: points only, within 10 m of each such record, directions compatible. */
function twin(g, r) {
    if (FAMILY[r.type] !== 'point') return false;
    return g.m.every((x) => x.source !== r.source || (G.dist(x.lat, x.lon, r.lat, r.lon) <= SAME_SOURCE_M && compat(x, r)));
}

/** A group's direction as build() gives it: the first member's that has one; null when unknown or both ways. */
function way(g) {
    for (const x of g.m) {
        if (x.bidir) return null;
        if (typeof x.bearing === 'number') return x.bearing;
    }
    return null;
}

/** Distance (m) of a point from a polyline [[lat, lon], ...] (flat per segment: fine for tens of km). */
function lineDist(lat, lon, line) {
    let best = Infinity;
    for (let i = 1; i < line.length; i++) {
        const a = line[i - 1], b = line[i];
        const L = G.dist(a[0], a[1], b[0], b[1]);
        let d;
        if (L < 1) d = G.dist(lat, lon, a[0], a[1]);
        else {
            const t = G.track(a[0], a[1], G.bearing(a[0], a[1], b[0], b[1]), lat, lon);
            d = t.along <= 0 ? G.dist(lat, lon, a[0], a[1]) : t.along >= L ? G.dist(lat, lon, b[0], b[1]) : Math.abs(t.cross);
        }
        if (d < best) best = d;
    }
    return best;
}

/** How far an adding source's point r is from the nearest row another source has in list (Infinity: none that agrees). */
function reach(list, r) {
    let best = Infinity;
    list.forEach((x) => { if (!S.isAddOnly(x.source) && compat(x, r)) best = Math.min(best, G.dist(x.lat, x.lon, r.lat, r.lon)); });
    return best;
}

/**
 * The points of the sources that only add (addOnly), once every other row has its group in grid: one near a camera of
 * another source is that camera (the nearest joins its group, the others are covered), the rest go through place() as
 * any row. twins: as in merge(). -> how many are covered
 */
function addPoints(rows, grid, twins, place) {
    const known = [], alone = [];
    for (const r of rows) {
        const D = Math.max(30, radiusOf(r.source)), span = D + MEMBER_M;
        const ci = Math.floor(r.lat / CELL), cj = Math.floor(r.lon / CELL);
        const di = Math.ceil(span / 111000 / CELL) + 1, dj = Math.ceil(span / (111000 * Math.max(0.05, Math.cos(r.lat * Math.PI / 180))) / CELL) + 1;
        const cands = [];
        for (let i = ci - di; i <= ci + di; i++) {
            for (let j = cj - dj; j <= cj + dj; j++) {
                const cell = grid.get(cellKey(i, j));
                if (!cell) continue;
                for (const g of cell) {
                    if (g.day || FAMILY[g.m[0].type] !== 'point') continue;
                    // near one of its rows; or near a row it only covers (between two ways): known, but not whose
                    const d = reach(g.m, r);
                    if (d <= D || reach(g.cov, r) <= D) cands.push({ g, d });
                }
            }
        }
        if (!cands.length) { alone.push(r); continue; }
        const b = cands.reduce((a, c) => (c.d < a.d || (c.d === a.d && c.g.m[0].id < a.g.m[0].id) ? c : a));
        // between two ways (two carriageways) without a direction of its own: neither, as for every paid point
        const w = r.bidir || typeof r.bearing === 'number' ? null : way(b.g);
        const between = w !== null && cands.some((c) => c !== b && c.d - b.d < COVER_M && way(c.g) !== null && G.angDiff(way(c.g), w) >= 135);
        known.push({ r, g: b.g, d: b.d, joins: b.d <= D && !between });
    }
    known.sort((a, b) => (a.d - b.d) || (a.r.id < b.r.id ? -1 : a.r.id > b.r.id ? 1 : 0));
    let covered = 0;
    for (const { r, g, joins } of known) {
        if (joins && (!g.sources.has(r.source) || (twins && twin(g, r)))) {
            g.m.push(r);
            g.sources.add(r.source);
        } else {
            g.cov.push(r);
            covered++;
        }
    }
    alone.forEach(place);
    return covered;
}

const END_M = 50;
const LOOSE_M = 15;         // a point of unknown direction folds into a section only this near its start or end
const RAD = Math.PI / 180;
/** Beyond these the ends grid gives up (it neither wraps at the 180th meridian nor nears a pole): every section. */
const GRID_LAT = 89;
const GRID_LON = 180;

/**
 * The sections' starts and ends on the merge grid, for the fold of points into sections (review B150-5 of 18.12.2026:
 * every point against every section of a country took minutes at the budget). near(lat, lon, m) -> the indices into
 * secs, ascending, of every section whose start or end may be within m (END_M) of the point (more is fine: the fold
 * measures each one as before), or null: test every section (a point near a pole or the 180th meridian). A section
 * with an end that is no plain place (a missing or odd number) is in every answer, so the fold meets it where it did.
 * Bounds of the haversine geo.dist: a distance D needs |dlat| <= D / R, and sin(|dlon| / 2) <= sin(D / 2R) /
 * sqrt(cos(lat) * cos(|lat| + D / R)); both widened a little against rounding.
 */
function endsIndex(secs) {
    const grid = new Map(), always = [];
    const plain = (lat, lon) => isFinite(lat) && isFinite(lon) && Math.abs(lat) <= 90 && Math.abs(lon) <= GRID_LON;
    const put = (lat, lon, i) => {
        const k = cellKey(Math.floor(lat / CELL), Math.floor(lon / CELL));
        const c = grid.get(k);
        if (!c) grid.set(k, [i]);
        else if (c[c.length - 1] !== i) c.push(i);
    };
    secs.forEach((x, i) => {
        const e = x.s.section;
        const lat = +x.s.lat, lon = +x.s.lon, eLat = e ? +e.end_lat : NaN, eLon = e ? +e.end_lon : NaN;
        if (!plain(lat, lon) || !plain(eLat, eLon)) { always.push(i); return; }
        put(lat, lon, i);
        put(eLat, eLon, i);
    });
    const stamp = new Int32Array(secs.length);
    let q = 0;
    function near(pLat, pLon, m) {
        const lat = +pLat, lon = +pLon, D = (m > 0 ? m : END_M) * (1 + 1e-6);
        const dLat = D / G.R / RAD + 1e-9;
        if (!isFinite(lat) || !isFinite(lon) || Math.abs(lat) + dLat >= GRID_LAT) return null;
        const h = Math.sin(D / (2 * G.R)) / Math.sqrt(Math.cos(lat * RAD) * Math.cos((Math.abs(lat) + dLat) * RAD));
        if (!(h < 1)) return null;
        const dLon = 2 * Math.asin(h) * (1 + 1e-6) / RAD + 1e-9;
        if (lon - dLon <= -GRID_LON || lon + dLon >= GRID_LON) return null;
        q++;
        const out = [];
        always.forEach((i) => { stamp[i] = q; out.push(i); });
        const i1 = Math.floor((lat + dLat) / CELL), j0 = Math.floor((lon - dLon) / CELL), j1 = Math.floor((lon + dLon) / CELL);
        for (let i = Math.floor((lat - dLat) / CELL); i <= i1; i++) {
            for (let j = j0; j <= j1; j++) {
                const c = grid.get(cellKey(i, j));
                if (!c) continue;
                for (const s of c) if (stamp[s] !== q) { stamp[s] = q; out.push(s); }
            }
        }
        return out.sort((a, b) => a - b);
    }
    return { near };
}

/** Is the record r a camera that only a source that only adds has. */
const onlyAdds = (r) => r.src.every((x) => S.isAddOnly(x.source));

/**
 * The points only an adding source has, near the start of a section another source has: the section takes them (it warns
 * there already; POIbase gives a section's start as a point). Within their own radius (their places are that far off) of
 * the start of any row the section stands for (rowsOf: its own, one merged with it from up to 100 m away, a paid one a toll
 * corridor took), the nearest one. At its end, as any point of unknown direction, within 15 m only: the car takes a section
 * at its start, so nothing else warns of a camera at the crossing after the end or of the start of the way back (a camera
 * another source has at the end is a point of its own there, and addPoints knows it at 100 m). At a corridor's own plaza
 * within 15 m only too (a plaza is no camera). A taken record is left without src. -> how many.
 */
function foldAdds(out, rowsOf, everySection) {
    const rows = [];
    out.forEach((r) => (rowsOf.get(r) || []).forEach((s) => { if (s.section) rows.push({ s, r }); }));
    const ix = rows.length && !everySection ? endsIndex(rows) : null;
    let n = 0;
    out.forEach((p) => {
        if (FAMILY[p.type] !== 'point' || !onlyAdds(p)) return;
        const m = Math.max(END_M, radiusOf(p.src[0].source));
        let best = null, bestD = Infinity;
        ((ix && ix.near(p.lat, p.lon, m)) || rows.map((x, i) => i)).forEach((i) => {
            const { s, r } = rows[i];
            const dS = G.dist(p.lat, p.lon, s.lat, s.lon), dE = G.dist(p.lat, p.lon, s.section.end_lat, s.section.end_lon);
            const d = Math.min(dS <= (s.section.corridor ? LOOSE_M : m) ? dS : Infinity, dE <= LOOSE_M ? dE : Infinity);
            if (d < bestD) { best = r; bestD = d; }
        });
        if (!best) return;
        p.src.forEach((x) => best.src.push(Object.assign({}, x, { folded: true })));
        p.licence.forEach((l) => { if (best.licence.indexOf(l) < 0) best.licence.push(l); });
        p.src = [];
        n++;
    });
    return n;
}

/**
 * The hides as the feed numbers its rows today. An id still near its place: as it is. An id that is gone, or stands
 * elsewhere now: the nearest record of the same source, kind and direction at the place. Without a place (a mark accepted
 * before 0.50, a bought base's camera) the mark's own (from) tells only that the id stands elsewhere: it hides nothing then.
 */
function hidesNow(hides, recs) {
    if (!hides.some((h) => h.place || h.from)) return hides;
    const want = new Set(hides.map((h) => h.target)), byId = new Map();
    recs.forEach((r) => { if (r && want.has(r.id)) byId.set(r.id, r); });
    return hides.map((h) => {
        const p = h.place, row = byId.get(h.target);
        if (!p) return row && h.from && G.dist(row.lat, row.lon, h.from[0], h.from[1]) > HIDE_FROM_M ? null : h;
        if ( (row && G.dist(row.lat, row.lon, p.lat, p.lon) <= HIDE_MOVED_M)) return h;
        const src = h.target.split(':')[0] + ':', at = { bearing: p.brg, bidir: false };
        let best = null, bd = HIDE_SAME_M;
        recs.forEach((r) => {
            if (!r || Math.abs(r.lat - p.lat) > 0.001 || typeof r.id !== 'string' || r.id.indexOf(src) !== 0 || FAMILY[r.type] !== FAMILY[p.type] || !compat(r, at)) return;
            const d = G.dist(r.lat, r.lon, p.lat, p.lon);
            if (d <= bd) { bd = d; best = r; }
        });
        return best ? Object.assign({}, h, { target: best.id }) : row ? null : h;
    }).filter(Boolean);
}

/**
 * recs: the country's source records ({ id, source, ref, lat, lon, type, maxspeed, bearing, bidir, road, country,
 * edited, fetched, conf, section?, zone_len_m?, expires?, note? }).
 * opts: { today: 'YYYY-MM-DD', seen: { id: 'YYYY-MM-DD' } (added to), hides: [{ target, mark, car?, at, place? }], twins: bool,
 *         everySection: bool (the checks only: the fold tests every section, without the ends grid) }
 * -> { records (the base, sorted by id), folded: n, toll: n (paid sections folded into a corridor), covered: n }
 */
function merge(recs, opts) {
    const o = opts || {};
    const today = o.today || new Date().toISOString().slice(0, 10);
    const seen = o.seen || {};
    const list = recs.filter((r) => r && FAMILY[r.type] && G.okPt(r.lat, r.lon) && !(r.type === 'average_section' &&
        !(r.section && G.okPt(r.section.end_lat, r.section.end_lon) && (r.source === 'own' || (r.section.len_m >= G.MIN_SECTION_M && r.section.len_m <= G.MAX_SECTION_M)))));
    list.sort((a, b) => (S.rank(a.source) - S.rank(b.source)) || ((b.conf || 0) - (a.conf || 0)) || (a.id < b.id ? -1 : a.id > b.id ? 1 : 0));
    const groups = [];
    const grid = new Map();
    let covered = 0;
    const place = (r) => {
        const ci = Math.floor(r.lat / CELL), cj = Math.floor(r.lon / CELL);
        // a check of the day (it_bz: mobile police today) stays a record of its own: it never takes, renames or ends
        // another source's mobile place, and publish.js can leave it out whole
        const day = dayCheck(r);
        const span = FAMILY[r.type] === 'point' ? 100 : 200;
        const di = Math.ceil(span / 111000 / CELL) + 1, dj = Math.ceil(span / (111000 * Math.max(0.05, Math.cos(r.lat * Math.PI / 180))) / CELL) + 1;
        let best = null, bestD = Infinity;
        const loose = FAMILY[r.type] === 'point' && !r.bidir && (r.bearing === null || r.bearing === undefined) && S.isPaid(r.source);
        const cands = [];
        for (let i = ci - di; i <= ci + di; i++) {
            for (let j = cj - dj; j <= cj + dj; j++) {
                const cell = grid.get(cellKey(i, j));
                if (!cell) continue;
                for (const g of cell) {
                    if (day || g.day) continue;
                    const taken = g.sources.has(r.source) && !(o.twins && twin(g, r));
                    if (taken && !loose) continue;
                    const d = match(g.m[0], r);
                    if (d === null) continue;
                    if (loose) cands.push({ g, d });
                    if (!taken && d < bestD) { best = g; bestD = d; }
                }
            }
        }
        // a paid point without a direction between two ways (two carriageways): the nearest only when clearly nearer than
        // every camera facing the other way, also one that holds a paid row already
        const w = best && loose ? way(best) : null;
        if (w !== null && cands.some((c) => c.g !== best && c.d - bestD < COVER_M && way(c.g) !== null && G.angDiff(way(c.g), w) >= 135)) {
            cands.reduce((a, c) => (c.d < a.d ? c : a)).g.cov.push(r);
            covered++;
            return;
        }
        if (best) {
            best.m.push(r);
            best.sources.add(r.source);
        } else {
            const g = { m: [r], sources: new Set([r.source]), cov: [], day };
            groups.push(g);
            const k = cellKey(ci, cj);
            if (!grid.has(k)) grid.set(k, []);
            grid.get(k).push(g);
        }
    };
    // the points of a source that only adds: once all the others have their groups
    const adds = [];
    list.forEach((r) => { if (S.isAddOnly(r.source) && FAMILY[r.type] === 'point' && !dayCheck(r)) adds.push(r); else place(r); });
    if (adds.length) covered += addPoints(adds, grid, !!o.twins, place);
    let out = groups.map((g) => build(g.m, today, seen, g.cov));
    // a section's own devices (OSM), by its row: the toll fold below drops rows, so never by index
    const devsOf = new Map();
    out.forEach((r, i) => {
        if (r.type !== 'average_section') return;
        const devs = new Set();
        groups[i].m.forEach((x) => (Array.isArray(x.devices) ? x.devices : []).forEach((d) => devs.add(d)));
        devsOf.set(r, devs);
    });
    // every section row a section stands for (its own, those merged with it, the paid ones a corridor takes below)
    const rowsOf = new Map();
    out.forEach((r, i) => { if (r.type === 'average_section') rowsOf.set(r, groups[i].m.slice()); });
    // a paid (or other) section along a toll corridor: the ticket's section takes it. Before the points fold into the
    // sections: a camera at its end stays a row of its own instead of ending up in the ticket's src (review 18.12.2026)
    let toll = 0;
    const corr = {};
    out.forEach((r) => { if (r.type === 'average_section' && r.section && r.section.corridor) (corr[r.section.corridor] || (corr[r.section.corridor] = [])).push(r); });
    if (Object.keys(corr).length) {
        const gone = new Set();
        out.forEach((s, idx) => {
            if (s.type !== 'average_section' || !s.section || s.section.corridor || !s.src.every((x) => S.role(x.source) === 'paid' || S.role(x.source) === 'other')) return;
            for (const id of Object.keys(corr).sort()) {
                const cs = corr[id];
                const dEnd = Math.min.apply(null, cs.map((c) => lineDist(s.section.end_lat, s.section.end_lon, c.section.line)));
                const at = cs.map((c) => ({ c, d: lineDist(s.lat, s.lon, c.section.line) })).sort((a, b) => (a.d - b.d) || (a.c.id < b.c.id ? -1 : 1))[0];
                if (at.d > TOLL_M || dEnd > TOLL_M || G.angDiff(s.bearing, at.c.bearing) > 45) continue;
                s.src.forEach((x) => at.c.src.push(Object.assign({}, x, { folded: true, toll: true })));
                s.licence.forEach((l) => { if (at.c.licence.indexOf(l) < 0) at.c.licence.push(l); });
                rowsOf.get(s).forEach((x) => rowsOf.get(at.c).push(x));
                gone.add(idx);
                toll++;
                break;
            }
        });
        out = out.filter((r, i) => !gone.has(i));
    }
    // points at the ends of a section fold into it: its own devices, or a camera facing its way
    let folded = 0;
    const secs = [];
    out.forEach((r) => { if (r.type === 'average_section') secs.push({ s: r, devs: devsOf.get(r) || new Set() }); });
    if (secs.length) {
        const gone = new Set();
        const ix = o.everySection ? null : endsIndex(secs);
        out.forEach((p, idx) => {
            if (FAMILY[p.type] !== 'point' || onlyAdds(p)) return;
            // the sections in their order, as when every one was tested: the first that takes the point keeps it
            const near = ix ? ix.near(p.lat, p.lon) : null;
            const n = near ? near.length : secs.length;
            for (let q = 0; q < n; q++) {
                const { s, devs } = secs[near ? near[q] : q];
                const dS = G.dist(p.lat, p.lon, s.lat, s.lon), dE = G.dist(p.lat, p.lon, s.section.end_lat, s.section.end_lon);
                const d = Math.min(dS, dE);
                if (d > END_M) continue;
                // a paid section never takes another source's camera at its end: that camera would leave the pack, and the
                // car (which enters a section at its start only) would not warn of it (review 18.12.2026). At its start it
                // still folds: a camera just before the start is the one the car meets first and would keep it from the section
                if (S.isPaid(s.src[0].source) && dE < dS && !p.src.every((x) => S.isPaid(x.source))) continue;
                const known = typeof p.bearing === 'number' && !p.bidir;
                const own = devs.size > 0 && p.src.some((x) => devs.has(x.id));
                if (own || (known && G.angDiff(p.bearing, s.bearing) <= 45) || (!known && !p.bidir && d <= LOOSE_M)) {
                    p.src.forEach((x) => s.src.push(Object.assign({}, x, { folded: true })));
                    p.licence.forEach((l) => { if (s.licence.indexOf(l) < 0) s.licence.push(l); });
                    gone.add(idx);
                    folded++;
                    break;
                }
            }
        });
        out = out.filter((r, i) => !gone.has(i));
        if (adds.length) folded += foldAdds(out, rowsOf, !!o.everySection);
        out = out.filter((r) => r.src.length);
    }
    // "no camera here", accepted by the owner
    const hides = hidesNow(o.hides || [], list);
    if (hides.length) {
        out.forEach((r) => {
            const lone = S.isAddOnly(r.src[0].source);
            const h = hides.find((x) => x.target === r.id || r.src.some((s) => s.id === x.target && (lone || !S.isAddOnly(s.source))));
            if (h) r.hidden = Object.assign({ why: 'own_no', mark: h.mark, at: h.at }, h.car ? { car: h.car } : {});
        });
        // ... and a paid file never brings that camera back as a point of its own nearby
        const hid = out.filter((r) => r.hidden && FAMILY[r.type] === 'point');
        if (hid.length) {
            out.forEach((r) => {
                if (r.hidden || FAMILY[r.type] !== 'point' || !r.src.every((x) => S.isPaid(x.source))) return;
                const h = hid.find((x) => compat(x, r) && G.dist(x.lat, x.lon, r.lat, r.lon) <= HIDE_M);
                if (h) r.hidden = Object.assign({}, h.hidden);
            });
        }
    }
    out.sort((a, b) => (a.id < b.id ? -1 : a.id > b.id ? 1 : 0));
    return { records: out, folded, toll, covered };
}

function build(m, today, seen, cov) {
    const b = m[0];
    // a source that only adds gives a camera of another source its limit (below) and its line in src, nothing else
    const core = S.isAddOnly(b.source) ? m : m.filter((x) => !S.isAddOnly(x.source));
    const r = { id: b.id, lat: b.lat, lon: b.lon, type: b.type, maxspeed: 0, bearing: null, bidir: false };
    // fixed + red_light -> red_light, but a paid row turns another source's camera only with a limit (Redlight_<n>: a
    // red-light and speed camera), and the owner's own record never (review 18.12.2026: a plain Redlight row is often
    // the signal next to a speed camera)
    const red = (x) => x.type === 'red_light' && (!S.isPaid(x.source) || S.isPaid(b.source) || (x.maxspeed > 0 && b.source !== 'own'));
    if (FAMILY[b.type] === 'point' && core.some(red) && core.some((x) => x.type === 'fixed')) r.type = 'red_light';
    for (const x of m) if (x.maxspeed > 0) { r.maxspeed = x.maxspeed; if (core.indexOf(x) < 0) r.maxspeed_src = x.source; break; }
    if (!r.maxspeed) { const raw = core.find((x) => x.maxspeed_raw); if (raw) r.maxspeed_raw = raw.maxspeed_raw; }
    for (const x of core) if (x.bearing !== null && x.bearing !== undefined || x.bidir) { r.bearing = x.bearing === undefined ? null : x.bearing; r.bidir = !!x.bidir; break; }
    if (b.section) r.section = b.section;
    if (b.type === 'zone' || b.type === 'mobile_zone') r.zone_len_m = b.zone_len_m || 1000;
    r.road = null;
    for (const x of m) if (x.road) { r.road = x.road; break; }
    r.country = b.country;
    r.src = m.map((x) => ({
        source: x.source, ref: x.ref, id: x.id, licence: x.source === 'own' ? 'own' : (S.SRC[x.source] ? S.SRC[x.source].licence : 'unknown'),
        edited: x.edited || null, fetched: x.fetched || today
    }));
    (cov || []).forEach((x) => r.src.push({ source: x.source, ref: x.ref, id: x.id, licence: S.SRC[x.source] ? S.SRC[x.source].licence : 'unknown', edited: x.edited || null, fetched: x.fetched || today, folded: true, covered: true }));
    r.licence = [];
    r.src.forEach((s) => { if (r.licence.indexOf(s.licence) < 0) r.licence.push(s.licence); });
    let first = null, last = null;
    m.forEach((x) => { if (!seen[x.id]) seen[x.id] = today; });
    core.forEach((x) => {
        if (!first || seen[x.id] < first) first = seen[x.id];
        const f = x.fetched || today;
        if (!last || f > last) last = f;
    });
    r.first_seen = first;
    r.last_seen = last;
    const sources = new Set(core.map((x) => x.source));
    const top = Math.max.apply(null, core.map((x) => x.conf || 0));
    r.confidence = Math.min(1, Math.round((top + 0.1 * (sources.size - 1)) * 100) / 100);
    const exp = m.map((x) => x.expires).filter((x) => typeof x === 'number');
    if (exp.length) r.expires = Math.min.apply(null, exp);
    const note = m.find((x) => x.note);
    if (note) r.note = note.note;
    if (b.unofficial) r.unofficial = true;
    return r;
}

module.exports = { merge, match, compat, lineDist, endsIndex, radiusOf, FAMILY, SAME_SOURCE_M, TOLL_M, COVER_M, END_M };
