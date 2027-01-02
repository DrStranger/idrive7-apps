'use strict';
/**
 * keep_map.js - what lies where under RECV_DATA and whose it is (server/KEEP.md): the one list that «Скачать всё» (keep_out.js),
 * the import (keep_in.js) and the deletions (keep_job.js) go by. A place that is not in it is in no archive, comes in by none, and is
 * named to the owner on the page: whoever adds a folder adds it here (tools/keep_check.js section 1 looks).
 *
 *   sideOf(rel)      rel: a file's path under RECV_DATA with '/'. -> { side, what } | null (nobody's: not in the list)
 *     side 'in'      his own: into the archive as it lies on the disk
 *          'part'    counted from the trips, but the archive takes what cannot be counted again (keep_out.js): the reports of trips that are gone
 *          'key'     the hashes of the keys: only when he ticks it, and as one file of the archive
 *          'again'   can be counted, fetched or asked again; a tmp folder
 *          'pass'    on its way between two containers
 *          'aside'   a broken file of his that the server put aside (*.bad, *.bad2, ...): what he deleted or let it forget since may still be in it, so it stays here and is named on the page
 *          'private' never leaves: bought bases and what is made of them, BMW's texts, tokens, the login, the chat
 *   taken(rel)       may a file of an archive have this path? (in, part: nothing else)
 *   walk(root)       -> async iterator of { rel, size, side, what } of every plain file; a link, a pipe, or a name nobody knows: side null.
 *                    A folder that is private as a whole is one line ('dtc/', size 0) and is never opened
 *   inner(rel)       of a file in unread/: the path it had, else null
 *   cars(root)       -> [car]: every car that something here lies under, a folder or a file with its name. The page «Данные» counts these, «Машины» lists them
 *   copyAt(rel)      is this a copy that the server put aside of a broken file, one that he can delete by itself on «Данные»? (not those of the bridge's own memory)
 *   own(root)        what a server has of its own -> { copies: [rel of such a copy], older: [rel of the years of a list, older.js], list: [words], n: { trips, segs, logs, papers, pages, ... , bytes }, cars: [car], unknown: [rel], aside: [rel], unread: [rel] }
 *   waiting(root)    -> how many papers and things said were handed over (from the phone, in Telegram) and are not among his papers yet: they are on
 *                    their way through tg/, so in no archive
 * Nothing here writes. Reading goes by report_io.js: no link is followed.
 */
const fs = require('fs');
const fsp = fs.promises;
const path = require('path');
const IO = require('./report_io');
const F = require('./format');
const Older = require('./older');

const CAR = '[a-z0-9][a-z0-9-]{0,31}', TRIP = '[A-Za-z0-9][A-Za-z0-9-]{5,63}', RB = 'rb\\d{8}T\\d{6}-[0-9a-f]{6}', DASH = 'u_[a-z0-9]{6}';
const re = (s) => new RegExp('^' + s + '$'), OLDER = Older.RE;
/** The first that fits counts. */
const PLACES = [
    [re('cars/' + CAR + '/trips/' + TRIP + '/trip\\.json'), 'in', 'trips'],
    [re('cars/' + CAR + '/trips/' + TRIP + '/seg/\\d{6}(~[0-9a-f]{8})?\\.(csv\\.gz|json)'), 'in', 'trips'],
    [re('cars/' + CAR + '/logs/\\d{8}T\\d{9}Z_[A-Za-z0-9._-]{1,64}\\.gz'), 'in', 'logs'],
    [re('papers/(index|marks|cards|uploads|me)\\.json'), 'in', 'papers'],
    [re('papers/(index|marks|cards|uploads|me)\\.json\\.bad\\d*'), 'aside', 'papers'],
    [re('papers/up_by\\.json(\\.bad\\d*)?'), 'pass', 'papers'],
    [re('(reports/(' + CAR + '/(health|prices)|bmw_faults)|faults/' + CAR + ')' + OLDER), 'in', 'older'],
    [re('(reports/(' + CAR + '/(health|prices)|bmw_faults)|faults/' + CAR + ')' + OLDER + '\\.bad\\d*'), 'aside', 'older'],
    [re('papers/files/\\d{1,15}-\\d{1,2}\\.(jpg|png|webp|gif|pdf)'), 'in', 'pages'],
    [re('papers/unread/\\d{1,15}(-\\d{1,2}\\.(jpg|png|webp|gif|pdf)|\\.json)'), 'in', 'pages'],
    [re('reports/(prices_seen|bmw_faults)\\.json'), 'in', 'reports'],
    [re('reports/bmw_faults\\.json\\.bad\\d*'), 'aside', 'faults'],
    [re('reports/(bmw_said|bmw_car)\\.json'), 'again', 'reports'],
    [re('reports/' + CAR + '/(wheels|prices)\\.json'), 'in', 'prices'],
    [re('reports/' + CAR + '/(wheels|prices)\\.json\\.bad\\d*'), 'aside', 'prices'],
    [re('reports/' + CAR + '/(index|tyres)\\.json\\.bad\\d*'), 'aside', 'reports'],
    [re('reports/' + CAR + '/health\\.json\\.bad\\d*'), 'again', 'reports'],
    [re('reports/' + CAR + '/(index|health|tyres|records|state|' + TRIP + ')\\.json'), 'part', 'reports'],
    [re('faults/' + CAR + '\\.json'), 'in', 'faults'],
    [re('faults/' + CAR + '\\.json\\.bad\\d*'), 'aside', 'faults'],
    [re('racebox/' + CAR + '/' + RB + '/(src\\.gz|info\\.json|summary\\.json)'), 'in', 'racebox'],
    [re('racebox/' + CAR + '/' + RB + '/match\\.json'), 'again', 'racebox'],
    [re('dash/(' + CAR + '|_)/(index|' + DASH + '|' + DASH + '\\.sent)\\.json(\\.broken\\d*)?'), 'in', 'dash'],
    [re('dash/(' + CAR + '|_)/old/' + DASH + '\\.\\d{1,15}\\.json'), 'in', 'dash'],
    [re('cams/in/(settings|manual|marks)\\.json'), 'in', 'cams'],
    [re('cams/in/(settings|manual|marks)\\.json\\.bad\\d*'), 'aside', 'cams'],
    [re('mine\\.json'), 'in', 'keys'],
    [re('password_set\\.json'), 'private', 'keys'],
    [re('(keys|phones)\\.json'), 'key', 'keys'],
    [re('(keys|phones|mine)\\.json\\.broken-\\d+'), 'private', 'keys'],
    [re('tg/(queue|in/up)/.*'), 'pass', 'tg'],
    [re('tg/in/(answers|papers|now|prices|faults|cars)\\.json'), 'pass', 'tg'],
    [re('tg/in/control\\.json'), 'private', 'tg'],
    [re('tg/out/(papers|prices)\\.json\\.bad\\d*'), 'aside', 'tg'],
    [re('tg/out/(papers/.*|(papers|prices)\\.json)'), 'pass', 'tg'],
    [re('tg/out/((faults|cars)\\.json|\\.probe\\.json)'), 'again', 'tg'],
    [re('tg/(out/(state|chat|status|sent)\\.json|say_mate\\.json)'), 'private', 'tg'],
    [re('tg/out/(state|chat|sent)\\.json\\.bad\\d*'), 'private', 'tg'],
    [re('cardata/in/control\\.json'), 'private', 'bmw']
];
/** Whole folders: [the folder, its side, may it be opened?]. */
const FOLDERS = [
    ['auth/', 'private'], ['dtc/', 'private'], ['cams/in/paid/', 'private'], ['cams/out/', 'private'], ['cardata/out/', 'private'],
    ['tmp/', 'again'], ['reports/tmp/', 'again'], ['racebox/tmp/', 'again'], ['tiles/', 'again'], ['cams/tmp-r/', 'again'], ['cams/tmp-b/', 'again'],
    ['tg/tmp-n/', 'again'], ['cardata/tmp-c/', 'again'], ['keep/', 'pass']
];

function folderOf(rel) {
    const f = FOLDERS.find((x) => rel.startsWith(x[0]));
    if (f) return f;
    // a bought base that is being put in its place by hand, whatever it is called
    return /^cams\/in\/\./.test(rel) ? ['cams/in/.*', 'private'] : null;
}

/**
 * unread/: his files that no server can read (keep_fit.js), as plain bytes under the paths they had; a second one of a path under unread/2/ and so on.
 * An archive carries them along and nothing here ever opens one (KEEP.md).
 */
const UNREAD_RE = /^unread\/(?:\d{1,3}\/)?(.+)$/;
function inner(rel) { const m = UNREAD_RE.exec(rel); return m ? m[1] : null; }

function sideOf(rel) {
    if (typeof rel !== 'string' || !rel || rel.length > 255 || /[\u0000-\u001f\\]|(^|\/)\.{1,2}(\/|$)|\/\//.test(rel)) return null;
    const was = inner(rel), of = was !== null && inner(was) === null ? sideOf(was) : null;
    if (was !== null) return of && (of.side === 'in' || of.side === 'part') ? { side: 'in', what: 'unread' } : null;
    const f = folderOf(rel);
    if (f) return { side: f[1], what: 'folder' };
    // a trip with the name of one of the car's own files, or a report that would lie on one where a disk does not tell capitals apart
    const t = /^cars\/[^/]+\/trips\/([^/]+)\//.exec(rel) || /^reports\/[^/]+\/([^/]*[A-Z][^/]*)\.json$/.exec(rel);
    if (t && !F.isTrip(t[1])) return null;
    const p = PLACES.find((x) => x[0].test(rel));
    return p ? { side: p[1], what: p[2] } : null;
}

function taken(rel) {
    const s = sideOf(rel);
    return !!s && (s.side === 'in' || s.side === 'part');
}

const COPY_RE = /\.json\.(bad\d*|broken\d*|broken-\d+)$/, MEMORY_RE = /^tg\/out\/(state|chat|sent|faults|cars)\./;
const copyAt = (rel) => typeof rel === 'string' && COPY_RE.test(rel) && !MEMORY_RE.test(rel) && inner(rel) === null && !folderOf(rel) && sideOf(rel) !== null;

/** skip(rel of a folder with its '/'): not to be opened, not named. */
async function* walk(root, skip) {
    async function* into(dir, rel) {
        let list = [];
        try { list = await fsp.readdir(dir, { withFileTypes: true }); } catch (e) { if (e.code !== 'ENOENT') yield { rel: rel || '/', size: 0, side: null, what: null, why: e.code || 'error' }; return; }
        list.sort((a, b) => (a.name < b.name ? -1 : 1));
        const look = (d) => fsp.lstat(path.join(dir, d.name)).then((st) => ({ st }), (e) => ({ why: e.code === 'ENOENT' ? null : e.code || 'error' }));
        let stats = [];
        for (let i = 0; i < list.length; i++) {
            // (32 at a time: tens of thousands of files one after another keep the page waiting for seconds)
            if (i % 32 === 0) stats = await Promise.all(list.slice(i, i + 32).map((d) => (d.isFile() ? look(d) : null)));
            const d = list[i], r = rel + d.name;
            if (d.isDirectory()) {
                if (skip && skip(r + '/')) continue;
                const f = folderOf(r + '/');
                if (f) { yield { rel: r + '/', size: 0, side: f[1], what: 'folder' }; continue; }
                yield* into(path.join(dir, d.name), r + '/');
                continue;
            }
            const { st = null, why = null } = stats[i % 32] || {}, s = st ? sideOf(r) : null;
            if (why) { yield { rel: r, size: 0, side: null, what: null, why }; continue; }
            if (d.isFile() && !st) continue;                       // gone since
            yield { rel: r, size: st ? st.size : 0, side: s ? s.side : null, what: s ? s.what : null };
        }
    }
    yield* into(path.resolve(root), '');
}

const MiB = 1024 * 1024;
const some = (o) => !!o && typeof o === 'object' && Object.keys(o).length > 0;
const isList = (l) => Array.isArray(l) && l.length > 0;
/** Files that are there also when he has nothing: is something in them? */
const FULL = {
    'papers/index.json': (v) => isList(v.papers), 'papers/marks.json': (v) => some(v.cars), 'papers/cards.json': (v) => some(v.cars), 'papers/me.json': (v) => isList(v.lines) || (typeof v.tone === 'string' && v.tone !== 'calm'), 'papers/uploads.json': () => false,
    'reports/prices_seen.json': () => false, 'reports/bmw_faults.json': (v) => some(v.seen),
    'cams/in/settings.json': (v) => some(v.countries) || some(v.sources), 'cams/in/manual.json': (v) => isList(v.items), 'cams/in/marks.json': (v) => isList(v.marks),
    // (the flag of a car that is not here any more is nothing of his: an archive brings its own list)
    'mine.json': () => false,
    'keys.json': (v) => some(v.cars), 'phones.json': (v) => isList(v.phones)
};
const WORDS = {
    trips: 'поездки', logs: 'журналы машины', papers: 'документы или карточка машины', pages: 'фотографии документов', prices: 'цены или смены колёс', reports: 'отчёты', faults: 'ошибки машины', racebox: 'записи RaceBox', dash: 'свои приборы',
    cams: 'настройки камер', keys: 'подключённая машина или телефон', unread: 'отложенные файлы, которые сервер не может прочитать', older: 'записи прошлых лет'
};

/** Is there anything of his in this file? One that cannot be read counts: nothing is written over it. */
async function full(root, x) {
    if (/^reports\/[^/]+\/(index|health)\.json$/.test(x.rel)) { const v = await IO.readJson(path.join(root, x.rel), 32 * MiB); return !v || some(v.trips); }
    if (x.side === 'part') return false;                       // (the index says what is there, the history what is left of what went)
    if (x.what === 'dash') return /\/u_[^/]*$/.test(x.rel);
    if (/\.broken\d*$/.test(x.rel)) return true;
    const f = FULL[x.rel];
    if (!f) return true;
    const v = await IO.readJson(path.join(root, x.rel), 32 * MiB);
    return !v || typeof v !== 'object' || f(v);
}

async function cars(root) {
    const out = new Set(), names = async (rel) => { try { return await fsp.readdir(path.join(root, rel), { withFileTypes: true }); } catch (e) { return []; } };
    const any = async (rel) => { for (const d of await names(rel)) if (d.isFile() || (d.isDirectory() && await any(rel + '/' + d.name))) return true; return false; };
    const look = async (at) => {
        for (const top of ['cars', 'racebox', 'dash', 'reports']) for (const d of await names(at + top)) {
            if (!d.isDirectory() || !re(CAR).test(d.name) || d.name === 'tmp' || out.has(d.name)) continue;
            const dir = at + top + '/' + d.name;
            if (top === 'reports' && !at ? (await names(dir)).some((f) => /^(index|health)(\.\d{4}[\d-]*)?\.json$/.test(f.name)) : await any(dir)) out.add(d.name);
        }
        for (const d of await names(at + 'faults')) { const m = /^(.+)\.json$/.exec(d.name); if (m && d.isFile() && re(CAR).test(m[1])) out.add(m[1]); }
    };
    await look('');
    for (const d of await names('unread')) if (/^\d{1,3}$/.test(d.name)) await look('unread/' + d.name + '/');
    await look('unread/');
    return Array.from(out).sort();
}

async function own(root) {
    const n = { trips: 0, segs: 0, logs: 0, papers: 0, pages: 0, faults: 0, racebox: 0, dash: 0, files: 0, bytes: 0 }, whats = new Set(), unknown = [], aside = [], unread = [], copies = [], older = [];
    for await (const x of walk(root)) {
        if (x.side === null) { if (unknown.length < 100) unknown.push(x.rel); continue; }
        if (copies.length < 100 && copyAt(x.rel)) copies.push(x.rel);
        if (x.what === 'older' && x.side === 'in') older.push(x.rel);
        if (x.side === 'aside') { if (aside.length < 100) aside.push(x.rel); whats.add(x.what); continue; }        // (his: an empty server has none)
        if (x.side !== 'in' && x.side !== 'part' && x.side !== 'key') continue;
        if (x.side === 'in') { n.files++; n.bytes += x.size; }
        if (x.what === 'unread') { if (unread.length < 100) unread.push(x.rel); whats.add(x.what); continue; }
        if (/\/trip\.json$/.test(x.rel)) n.trips++;
        else if (/\/seg\/\d{6}\.csv\.gz$/.test(x.rel)) n.segs++;
        else if (x.what === 'logs') n.logs++;
        else if (x.what === 'pages') { if (!/\.json$/.test(x.rel)) n.pages++; }
        else if (x.what === 'faults') n.faults++;
        else if (/\/src\.gz$/.test(x.rel)) n.racebox++;
        else if (/^dash\/[^/]+\/u_[a-z0-9]{6}\.json$/.test(x.rel)) n.dash++;
        else if (x.rel === 'papers/index.json') { const v = await IO.readJson(path.join(root, x.rel), 32 * MiB); n.papers = v && Array.isArray(v.papers) ? v.papers.length : 0; }
        if (x.what === 'dash' ? await full(root, x) : !whats.has(x.what) && await full(root, x)) whats.add(x.what);
    }
    return { list: Object.keys(WORDS).filter((w) => whats.has(w)).map((w) => WORDS[w]), n, cars: await cars(path.resolve(root)), unknown, aside, unread, copies, older };
}

/** (report_uploads.js: tg/in/up/<id>.json is a hand-over; tg/papers.js: the bridge's jobs; report_papers.js settled(): which of them were taken over) */
async function waiting(root) {
    const up = path.join(root, 'tg', 'in', 'up'), ids = new Set();
    if (await IO.realDir(path.join(root, 'tg', 'in')) && await IO.realDir(up)) for (const f of await fsp.readdir(up).catch(() => [])) { const m = /^([0-9a-f]{32})\.json$/.exec(f); if (m) ids.add(m[1]); }
    const jobs = await IO.readJson(path.join(root, 'tg', 'out', 'papers.json'), 4 * MiB), ix = await IO.readJson(path.join(root, 'papers', 'index.json'), 32 * MiB);
    const list = (v, k) => (v && Array.isArray(v[k]) ? v[k] : []), seen = ix && Number.isSafeInteger(ix.seen) ? ix.seen : 0, over = new Set(list(ix, 'done').concat(list(ix, 'gone')));
    let n = ids.size;
    list(jobs, 'papers').forEach((j) => { if (j && Number.isSafeInteger(j.n) && j.n > seen && !over.has(j.n) && !j.del && (j.state === 'new' || j.state === 'read') && !ids.has(j.up)) n++; });
    return n;
}

module.exports = { copyAt, sideOf, taken, inner, walk, cars, own, waiting, PLACES, FOLDERS, WORDS };
