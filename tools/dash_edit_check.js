'use strict';
/**
 * dash_edit_check.js - the editor of the owner's own dashboards on the site (Receiver 0.44.0: server/web/src/dash/edit), without its page: what a
 * drag, a key, a colour, «Исправить» and the saving do to the file. The files are the page's own, built the way the site builds them
 * (tools/dash_edit_page.mjs) and called here in Node; the server and the clock are made up. How it looks is for the eyes; what the server does
 * with a file is tools/dash_web_check.js's, what the car does with it tools/dash_check.js's.
 *
 *   node tools/dash_edit_check.js [--verbose] [--only=1,2,7]
 *
 * One line per check ("ok", "FAIL", "skip"), exit 1 on any failure or after 240 s. No browser and no network. It needs vite from
 * server/web/node_modules (or the folder named by DASH_WEB_MODULES) and Node 20; without them the whole of it is a skip line.
 *   1. The file: opened and saved it says the same to the car; a hidden layer is not in it and comes back; names, texts, order; the one speed stays.
 *   2. Hostile files: whatever comes from the server or from this browser's own store opens or is left out, never a throw, never a hang; what is
 *      opened can be saved.
 *   3. «Когда показывать»: eight modes and six events; what is read and written back means the same in every state of the car.
 *   4. Moving and sizing: nothing leaves the screen or the format's limits by any handle; the guides; the map's five sizes; the warning's plate.
 *   5. Undo and redo.
 *   6. «Исправить»: a broken file for each thing it can put right, and it does, with nothing new wrong.
 *   7. «Добавить» and the colours: everything on the list, on every template; every set of colours on every template: the checker has nothing to say.
 *   8. Saving by itself: two windows, no connection, the session over, a refusal, a copy, the window closed in the middle: nothing drawn is lost.
 *   9. A window left open while the site was updated: one reload by itself, never a second for the same version.
 */
const cp = require('child_process');
const fs = require('fs');
const os = require('os');
const path = require('path');
const url = require('url');

const ROOT = path.resolve(__dirname, '..');
const VERBOSE = process.argv.indexOf('--verbose') >= 0;
const ONLY = (() => { const a = process.argv.find((x) => x.indexOf('--only=') === 0); return a ? new Set(a.slice(7).split(',').map(Number)) : null; })();
const want = (n) => !ONLY || ONLY.has(n);
const J = JSON.stringify;

let failed = 0, passed = 0;
function ok(cond, name, detail) {
    if (cond) { passed++; if (VERBOSE) console.log('ok   ' + name); } else { failed++; console.log('FAIL ' + name + (detail !== undefined ? ' -- ' + String(typeof detail === 'string' ? detail : J(detail)).slice(0, 700) : '')); }
    return !!cond;
}
const is = (got, wanted, name) => ok(J(got) === J(wanted), name, 'got ' + J(got) + ' want ' + J(wanted));
process.on('unhandledRejection', (e) => { console.log('FAIL unhandled rejection: ' + (e && e.stack || e)); process.exit(1); });
setTimeout(() => { console.log('FAIL watchdog: not done in 240 s'); process.exit(1); }, 240000).unref();

/** Numbers that are the same at every run. */
function dice(seed) { let s = seed >>> 0; const f = () => { s = (s + 0x6D2B79F5) >>> 0; let t = Math.imul(s ^ (s >>> 15), 1 | s); t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t; return ((t ^ (t >>> 14)) >>> 0) / 4294967296; }; f.int = (a, b) => a + Math.floor(f() * (b - a + 1)); f.of = (l) => l[Math.floor(f() * l.length)]; return f; }
const clone = (v) => JSON.parse(J(v));
/** The same whatever the order of its keys. */
const sorted = (v) => (Array.isArray(v) ? v.map(sorted) : v && typeof v === 'object' ? Object.fromEntries(Object.keys(v).sort().map((k) => [k, sorted(v[k])])) : v);

main().then(() => {
    console.log('dash_edit_check: ' + passed + ' passed, ' + failed + ' failed');
    process.exit(failed ? 1 : 0);
});

async function main() {
    const mods = process.env.DASH_WEB_MODULES || path.join(ROOT, 'server', 'web', 'node_modules');
    if (Number(process.versions.node.split('.')[0]) < 20 || !fs.existsSync(path.join(mods, 'vite', 'package.json'))) { console.log('skip vite is not here (server/web/node_modules, or DASH_WEB_MODULES): the editor is not checked'); return; }
    const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'dash_edit_check_')), file = path.join(dir, 'edit.mjs');
    let P;
    try {
        const b = cp.spawnSync(process.execPath, [path.join(__dirname, 'dash_edit_page.mjs'), file], { encoding: 'utf8', timeout: 120000 });
        if (!ok(b.status === 0 && fs.existsSync(file), '0 the page\'s own files are built', b.stderr)) return;
        P = await import(url.pathToFileURL(file).href);
    } finally { try { fs.unlinkSync(file); } catch (e) { /* not built */ } fs.rmdirSync(dir); }
    const parts = [theFile, hostile, when, moving, steps, repairs, adding, saving, versions];
    for (let i = 0; i < parts.length; i++) if (want(i + 1)) await parts[i](P, (t) => (i + 1) + ' ' + t);
}

/** A drawing with one element of every kind and what the templates do not have: groups, conditions, an arc. */
function rich(D) {
    const d = D.blank('u_proba1');
    Object.assign(d.elements[0], { x: 20, y: 440, w: 380, h: 130, font: { face: 'calm', px: 150 } });
    d.groups = [{ id: 'sport', name: 'Спорт', when: [{ mode: ['sport', 'sportplus'] }] }];
    d.elements.push({ id: 'ring', type: 'arc', src: 'rpm', min: 0, max: 7000, start: 225, sweep: 270, band: 16, x: 60, y: 120, w: 300, h: 300, group: 'sport' });
    d.elements.push({ id: 'song', type: 'text', text: '{title}', font: { face: 'text', px: 38 }, x: 1300, y: 300, w: 400, h: 50, fit: 'ellipsis', group: 'sport', when: [{ is: 'media' }] });
    d.need = D.needOf(d.elements);
    return d;
}

/* ---------------- 1 ---------------- */

function theFile(P, N) {
    const E = P.doc, D = P.dash, docs = P.templates.concat([D.blank(), rich(D)]);
    const said = (doc) => J(D.compile(doc).layout);
    const bad = docs.filter((t) => { const d = E.fileOf(E.openFile(t)); return !D.check(d).ok || said(d) !== said(t); }).map((t) => t.name);
    ok(!bad.length, N('opened and saved, all ' + docs.length + ' say the same to the car'), bad.join());
    is(P.templates.map((t) => t.id).sort(), fs.readdirSync(path.join(ROOT, 'server', 'web', 'src', 'dash', 'templates')).filter((f) => /^t_/.test(f)).map((f) => 'b_' + f.slice(2, -5)).sort(), N('the page has the templates, all of them'));
    ok(P.catalog.TEMPLATE.map((t) => t.id).sort().join() === P.templates.map((t) => t.id).concat(['blank']).sort().join() && P.catalog.TEMPLATE.every((t) => t.about.length > 10 && t.about.length < 60), N('and a line of words for each'), P.catalog.TEMPLATE);
    const g = E.openFile(rich(D));
    ok(!g.doc.groups && J(g.doc.elements[1].when) === '[{"mode":["sport","sportplus"]}]' && J(g.doc.elements[2].when) === '[{"mode":["sport","sportplus"]},{"is":"media"}]', N('a group becomes the condition of each of its elements'), g.doc.elements.slice(1).map((e) => e.when));

    // hidden, locked
    const base = E.openFile(P.templates.find((t) => t.id === 'b_route')), all = base.doc.elements.map((e) => e.id), hid = all.filter((id) => !E.onlySpeed(base, id)).slice(2, 5);
    const d = Object.assign({}, base, { off: hid, lock: [all[0]] }), f = E.fileOf(d), back = E.openFile(JSON.parse(J(f)));
    ok(!f.elements.some((e) => hid.includes(e.id)) && D.check(f).ok && !J(D.compile(f)).includes('"' + hid[0] + '"'), N('a hidden layer is not in what the car gets'), D.check(f).errors);
    ok(J(back.doc.elements) === J(base.doc.elements) && J(back.off.slice().sort()) === J(hid.slice().sort()) && J(back.lock) === J([all[0]]), N('and is back in its place when the file is opened'), [back.off, back.lock, back.doc.elements.map((e) => e.id)]);
    let many = E.openFile(D.blank());
    for (let i = 0; i < 40; i++) many = E.insert(many, [{ id: 't', type: 'text', text: 'слово '.repeat(12), font: { face: 'text', px: 30 }, x: 10, y: 100, w: 900, h: 40 }]).draft;
    ok(E.editFits(many) && !E.editFits(Object.assign({}, many, { off: many.doc.elements.slice(1).map((e) => e.id) })), N('more hidden than the file has room for is known beforehand'));

    // the one speed
    const b = E.openFile(D.blank()), two = E.insert(b, [b.doc.elements[0]]);
    is(E.remove(b, ['speed']).doc.elements.length, 1, N('the only speed is not deleted'));
    is([two.ids, E.onlySpeed(two.draft, 'speed'), E.remove(two.draft, ['speed']).doc.elements.map((e) => e.id), E.remove(two.draft, ['speed', 'speed_2']).doc.elements.length], [['speed_2'], false, ['speed_2'], 1], N('one of two is; both together leave one'));
    ok(!E.onlySpeed(Object.assign({}, two.draft, { off: ['speed_2'] }), 'speed_2') && E.onlySpeed(Object.assign({}, two.draft, { off: ['speed_2'] }), 'speed'), N('a hidden speed does not count'));

    // settings, texts, names, order
    const p = E.patch(b, 'speed', { align: 'left', spacing: 0, color: '@accent', when: [] }).doc.elements[0];
    ok(p.align === undefined && p.spacing === undefined && p.when === undefined && p.color === '@accent' && b.doc.elements[0].align === 'center', N('a setting at its own default is not written, the old drawing stays as it was'), p);
    ['{speed}', 'Масло {oil} {oil.unit}', '{nosuch} a {gear}{mode}', '', '}{', '{speed'].forEach((t) => is(E.textOfParts(E.partsOf(t)), t, N('a text taken apart and put together: ' + J(t))));
    is(['{speed}', '{speed.unit}', '{range.unit}, запас', 'Привет'].map((t) => E.nameOf({ id: 'a', type: 'text', text: t })), ['Скорость', 'Скорость: единица', '«км, запас»', '«Привет»'], N('a layer is called by what it shows'));
    ok(P.templates.every((t) => t.elements.every((e) => E.nameOf(e).length > 2)), N('every layer of the templates has a name'));
    const o = (to, ids) => E.reorder(g, ids || ['ring'], to).doc.elements.map((e) => e.id).join();
    is([o('up'), o('down'), o('top'), o('bottom'), o('up', ['song']), o(0, ['ring', 'song']), o('up', ['none'])], ['speed,song,ring', 'ring,speed,song', 'speed,song,ring', 'ring,speed,song', 'speed,ring,song', 'ring,song,speed', 'speed,ring,song'], N('up, down, to the ends'));
    const full = Array.from({ length: 80 }, () => ({ id: 'x', type: 'shape', fill: '@fg', x: 0, y: 100, w: 10, h: 10 })), put = E.insert(b, full);
    ok(put.draft.doc.elements.length === D.LIMITS.elements && new Set(put.draft.doc.elements.map((e) => e.id)).size === D.LIMITS.elements, N('no more than 64, each with a name of its own'), put.draft.doc.elements.length);
    const m = E.openFile(P.templates.find((t) => t.id === 'b_tour'));
    is(E.insert(m, [{ id: 'map', type: 'map', shape: 'low', x: 0, y: 100 }, { id: 'rim', type: 'rim' }]).ids, [], N('a second map is not pasted'));
}

/* ---------------- 2 ---------------- */

function hostile(P, N) {
    const E = P.doc, D = P.dash, r = dice(20261225), seeds = P.templates.concat([rich(D)]);
    const deep = () => { let v = 1; for (let i = 0; i < 2000; i++) v = [v]; return v; };
    const junk = [null, true, false, 0, -1, 1e999, -1e308, NaN, 1.5, '', ' ', 'x'.repeat(5000), '{speed}', '@nosuch', '#12', '__proto__', 'constructor', [], {}, [[]], [null], { a: 1 }, { __proto__: null, toString: 5 }, JSON.parse('{"__proto__":{"x":1},"constructor":7}'), deep()];
    /** One thing in it made into another. */
    const spoil = (doc) => {
        const at = []; const walk = (o, n) => { if (!o || typeof o !== 'object' || n > 6) return; Object.keys(o).forEach((k) => { at.push([o, k]); walk(o[k], n + 1); }); };
        walk(doc, 0);
        const [o, k] = r.of(at), what = r.int(0, 4);
        if (what === 0) { if (Array.isArray(o)) o.splice(Number(k), 1); else delete o[k]; }
        else if (what === 1 && Array.isArray(o)) o.push(o[k]);
        else if (what === 2) o[r.of(['when', 'zones', 'group', 'edit', 'font', 'alert', 'groups', 'id', 'type', 'constructor'])] = r.of(junk);
        else o[k] = r.of(junk);
        return doc;
    };
    const wild = [{}, { elements: 5 }, { elements: [null, 5, 'a', [], { id: 5 }, { id: 'a', type: 'constructor' }, { id: 'a', type: '__proto__' }, { id: 'hasownproperty', type: 'text' }] }, { palette: [], alert: 'xywh', groups: { length: 9 }, edit: { off: [[0]], lock: 'speed' } },
        { edit: { off: Array.from({ length: 40 }, (_, i) => [i, { id: 'e' + i, type: 'text' }]) } }, { elements: Array.from({ length: 5000 }, () => ({ id: 'same', type: 'shape' })) }, { name: deep(), palette: deep(), elements: deep(), groups: deep(), edit: deep() }];
    const list = wild.concat(Array.from({ length: 1500 }, () => { let d = clone(r.of(seeds)); if (r() < 0.4) d = clone(E.fileOf(Object.assign(E.openFile(d), { off: [d.elements[d.elements.length - 1].id] }))); for (let i = r.int(1, 6); i > 0; i--) d = spoil(d); return d; }));
    const threw = [], stuck = []; let slow = 0, opened = 0, stranger = 0;
    list.forEach((raw) => {
        const t0 = Date.now();
        let step = 'open';
        try {
            // as it comes: through the text of an answer or of the browser's store
            let text; try { text = J(raw); } catch (e) { return; }
            const d = E.openFile(JSON.parse(text)), v = D.check(E.visible(d));
            step = 'show'; const shown = P.fix.said(d.doc, v); P.fix.load(d.doc, v.cost); P.fix.pictureOf(d, v, d.doc.elements.map((e) => e.id)); P.fix.leftOut(v);
            step = 'names'; d.doc.elements.forEach((e) => { E.nameOf(e); E.boxOf(e); P.when.sayWhen(e.when); Object.keys(D.ELEMENTS[e.type].keys).forEach((k) => E.val(e, k)); E.partsOf(String(e.text)); });
            step = 'recolor'; P.catalog.recolor(d, P.catalog.SETS[3].colors);
            step = 'under'; P.geometry.under(d, 960, 300, 5); P.geometry.linesOf(d.doc, [], d.off); P.geometry.freePlace(d, 200, 60);
            step = 'fix'; let now = d, w = v;
            for (let i = 0; i < 12; i++) { const t = w.errors.find((x) => P.fix.fix(now, w, x)); if (!t) break; now = P.fix.fix(now, w, t); w = D.check(E.visible(now)); }
            step = 'save'; const f = E.fileOf(now), again = E.openFile(clone(f)); if (J(sorted(E.fileOf(again))) !== J(sorted(f))) { const a = J(sorted(E.fileOf(again))), b = J(sorted(f)); let i = 0; while (a[i] === b[i]) i++; stuck.push(b.slice(Math.max(0, i - 60), i + 80) + ' <> ' + a.slice(i, i + 80)); }
            // what is left can be put right by hand: it is about an element, the name, the colours or how much there is; never about the file itself
            if (w.errors.some((x) => ['format', 'v', 'type', 'key', 'id', 'checker', 'json', 'missing', 'need'].includes(x.code))) { stranger++; stuck.unshift(J(w.errors.filter((x) => ['format', 'v', 'type', 'key', 'id', 'checker', 'json', 'missing', 'need'].includes(x.code)))); }
            if (w.ok) opened++;
            void shown;
        } catch (e) { threw.push(step + ': ' + (e && e.stack || e)); }
        slow = Math.max(slow, Date.now() - t0);
    });
    ok(!threw.length, N(list.length + ' spoiled files: none stops the editor'), threw.length + ': ' + threw[0]);
    ok(!stuck.length, N('nothing is left wrong that no button or field could change; what is saved opens the same'), stuck.length + ' ' + stranger + ': ' + stuck[0]);
    ok(slow < 4000, N('none takes long'), slow + ' ms');
    ok(opened > list.length / 2, N('most of them can be sent after «Исправить» alone'), opened + ' of ' + list.length);
    ok(({}).x === undefined && ({}).a === undefined, N('Object.prototype is clean'));
}

/* ---------------- 3 ---------------- */

function when(P, N) {
    const W = P.when, C = P.dash.CONDITIONS, modes = C.modes.map((m) => m.id), events = C.is.map((i) => i.id), r = dice(3);
    const so = (list, now) => (list || []).every((c) => (c.mode ? c.mode.includes(now.mode) : now.is.includes(c.is)) !== !!c.not);
    const cars = modes.flatMap((mode) => Array.from({ length: 2 ** events.length }, (_, n) => ({ mode, is: events.filter((e, i) => n >> i & 1) })));
    const bad = [];
    for (let i = 0; i < 400; i++) {
        const list = Array.from({ length: r.int(0, 4) }, () => Object.assign(r() < 0.5 ? { is: r.of(events) } : { mode: modes.filter(() => r() < 0.4) }, r() < 0.4 ? { not: true } : {})).filter((c) => !c.mode || c.mode.length);
        const w = W.readWhen(list), out = W.writeWhen(w);
        // two that contradict each other never show; the editor has no such state and keeps the last
        if (events.some((e) => list.some((c) => c.is === e && c.not) && list.some((c) => c.is === e && !c.not)) || (w.modes && !w.modes.length)) continue;
        if (cars.some((now) => so(list, now) !== so(out, now)) || (out && P.dash.check(Object.assign(P.dash.blank(), { elements: P.dash.blank().elements.concat([{ id: 'x', type: 'shape', fill: '@fg', x: 0, y: 300, w: 9, h: 9, when: out }]) })).errors.length)) bad.push(J(list));
    }
    ok(!bad.length, N('read and written back it means the same in all ' + cars.length + ' states of the car'), bad[0]);
    is([[], [{ mode: ['sport', 'individual'] }], [{ mode: ['eco'], not: true }], [{ mode: ['sport'] }, { is: 'media' }], [{ is: 'map', not: true }]].map((l) => W.sayWhen(l)),
        ['Всегда', 'Только в SPORT, INDIVIDUAL', 'Во всех режимах, кроме ECO PRO', 'Только в SPORT и когда играет музыка', 'Пока карты нет'], N('said in words'));
    ok(events.every((e) => W.eventWords(e)[1] !== 'кроме этого'), N('every event has its words'), events);
    ok(events.every((e) => W.SWITCH[e]) && Object.keys(W.SWITCH).length === events.length, N('every event has its switch under the picture'), [events, W.SWITCH]);
    const doc = (elements, groups) => ({ elements, groups }), used = (d) => { const u = W.usedIn(d); return [u.modes, [...u.is].sort().join()]; };
    is([used(doc([{ when: [{ is: 'cold' }, { is: 'run', not: true }] }])), used(doc([{ when: [{ mode: ['eco'] }] }])), used(doc([{ text: '{mode}' }, { text: '{title} {oil}' }])), used(doc([{ text: '{oil}' }])), used(doc([{ when: null }], [{ when: [{ mode: ['eco'], not: true }, { is: 'fullLoad' }] }]))],
        [[false, 'cold,run'], [true, ''], [true, 'media'], [false, ''], [true, 'fullLoad']], N('and the picture has the switches the drawing asks for'));
    is([W.maySee([{ is: 'map' }], { is: { map: false } }), W.maySee([{ is: 'cold' }], { is: { map: false } }), W.maySee([{ mode: ['sport'] }], { mode: 'comfort', is: {} }), W.maySee(undefined, { is: {} })], [false, true, false, true], N('what can be seen now'));
}

/* ---------------- 4 ---------------- */

function moving(P, N) {
    const G = P.geometry, E = P.doc, D = P.dash, r = dice(4), drafts = P.templates.concat([rich(D)]).map((t) => E.openFile(t)), H = ['nw', 'n', 'ne', 'e', 'se', 's', 'sw', 'w'];
    const fits = (d) => D.check(E.visible(d)).errors.filter((t) => ['range', 'place', 'type', 'choice', 'order', 'alert'].includes(t.code) && !/Козырёк|лампу|передачу|камера/.test(t.text));   // the warning under the hood or on a lamp is said and can be repaired
    let bad = [];
    for (let i = 0; i < 1500; i++) {
        const d = r.of(drafts), ids = d.doc.elements.filter(() => r() < 0.3).map((e) => e.id).concat(r() < 0.2 ? [E.PLATE] : []), n = G.moveBy(d, ids, r.int(-2500, 2500), r.int(-900, 900)), t = fits(n);
        if (t.length) bad.push(J([ids, t[0]]));
    }
    ok(!bad.length, N('moved anywhere, nothing leaves the screen'), bad.length + ' ' + bad[0]);
    bad = [];
    for (let i = 0; i < 4000; i++) {
        const d = r.of(drafts), id = r.of(d.doc.elements.map((e) => e.id).concat([E.PLATE])), hs = G.handlesOf(d.doc, id);
        if (!hs.length) continue;
        const far = r() < 0.5 ? 60 : 2500, h = r.of(hs), n = G.resize(d, id, h, r.int(-far, far), r.int(-far, far), { lines: G.linesOf(d.doc, [id], []), reach: 8, free: r() < 0.3, keep: r() < 0.2 }), t = fits(n.draft).filter((x) => !x.element || x.element === id);
        const a = E.placeOf(d.doc, id), b = E.placeOf(n.draft.doc, id), e = d.doc.elements.find((x) => x.id === id);
        // the side opposite the handle stays where it was
        const held = e && e.type === 'map' ? true : (h.includes('w') ? Math.abs(a.x + a.w - b.x - b.w) <= 1 || id === E.PLATE : b.x === a.x) && (h.includes('n') ? Math.abs(a.y + a.h - b.y - b.h) <= 1 : b.y === a.y);
        if (t.length || !held) bad.push(J([id, h, a, b, t[0]]));
    }
    ok(!bad.length, N('sized by any handle it stays within the format, its other side stands still'), bad.length + ' ' + bad[0]);
    const d = E.openFile(D.blank()), s = d.doc.elements[0], big = G.resize(d, 'speed', 'se', 270, 0, { lines: { x: [], y: [] }, reach: 0, free: true }).draft.doc.elements[0], wide = G.resize(d, 'speed', 'e', 270, 0, { lines: { x: [], y: [] }, reach: 0, free: true }).draft.doc.elements[0];
    ok(big.font.px > s.font.px && wide.font.px === s.font.px && wide.w === s.w + 270, N('a text\'s corner makes its letters larger, its side gives them room'), [big, wide]);
    const lines = { x: [{ at: 960, from: 0, to: 720 }], y: [{ at: 300, from: 0, to: 100 }] };
    is(G.snapMove({ x: 703, y: 297, w: 500, h: 50 }, lines, 8, false), { x: 710, y: 300, guides: [{ axis: 'x', at: 960, from: 0, to: 720 }, { axis: 'y', at: 300, from: 0, to: 1210 }] }, N('it is drawn to the middle of the screen and to a neighbour\'s edge, with a line for each'));
    is([G.snapMove({ x: 623, y: 197, w: 500, h: 50 }, lines, 8, false), G.snapMove({ x: 703.4, y: 297, w: 500, h: 50 }, lines, 8, true)], [{ x: 620, y: 200, guides: [] }, { x: 703, y: 297, guides: [] }], N('else to the grid of ten; with Alt to the pixel'));
    const map = drafts.find((x) => x.doc.elements.some((e) => e.type === 'map' && e.shape === 'half')), got = new Set();
    if (map) { const m = map.doc.elements.find((e) => e.type === 'map'); for (let x = -900; x < 1300; x += 50) got.add(G.resize(map, m.id, 'sw', -x, 0, { lines: { x: [], y: [] }, reach: 0, free: true }).draft.doc.elements.find((e) => e.id === m.id).shape); }
    is([...got].sort(), D.SHAPES.map((x) => x.id).sort(), N('the map goes through its five sizes'));
    const three = E.insert(E.openFile(D.blank()), [100, 500, 720].map((x, i) => ({ id: 's' + 'abc'[i], type: 'shape', fill: '@fg', x, y: 100 + i * 7, w: 100, h: 20 })), 0), box = (n) => three.ids.map((id) => E.placeOf(n.doc, id));
    is([box(G.align(three.draft, three.ids, 'spreadX')).map((b) => b.x), box(G.align(three.draft, three.ids, 'top')).map((b) => b.y), box(G.align(three.draft, three.ids, 'right')).map((b) => b.x), box(G.align(three.draft, [three.ids[0]], 'center'))[0].x], [[100, 410, 720], [100, 100, 100], [720, 720, 720], 910], N('lined up, spread, put in the middle'));
    is(G.under(E.openFile(P.templates.find((t) => t.id === 'b_tour')), 250, 300, 5)[0], 'speed', N('what the pointer is on'));
    ok(!G.under({ doc: d.doc, off: [], lock: ['speed'] }, 960, 300, 5).length && !G.under({ doc: d.doc, off: ['speed'], lock: [] }, 960, 300, 5).length, N('a locked and a hidden layer are not taken'));
    ok(H.length === G.handlesOf(d.doc, 'speed').length && G.handlesOf(d.doc, E.PLATE).join() === 'w,e', N('eight handles; the warning has two'));
}

/* ---------------- 5 ---------------- */

function steps(P, N) {
    const H = P.history; let h = H.start(0);
    [1, 2, 3].forEach((v) => { h = H.set(h, v); });
    h = H.undo(H.undo(h)); is([h.now, H.redo(h).now, H.redo(H.redo(H.redo(h))).now, H.undo(H.undo(H.undo(h))).now], [1, 2, 3, 0], N('back and forth'));
    is(H.redo(H.set(h, 9)).now, 9, N('something new ends the way forth'));
    let g = H.start(0); for (let i = 1; i < 30; i++) g = H.live(g, i);
    is([H.settle(g).past, H.undo(g).now, H.drop(g).now, H.settle(H.live(H.start(7), 7)).past.length], [[0], 0, 0, 0], N('a drag is one step, undone or left it is as before'));
    let t = H.start('a'); [['b', 0], ['c', 900], ['d', 1800], ['e', 4000]].forEach((x) => { t = H.set(t, x[0], 'name', x[1]); });
    is([t.past, H.set(t, 'f', 'other', 4100).past.length], [['a', 'd'], 3], N('typing is one step until he stops for a moment'));
    let l = H.start(0); for (let i = 1; i <= 250; i++) l = H.set(l, i);
    is([l.past.length, l.past[0]], [H.STEPS, 150], N('a hundred steps are kept'));
}

/* ---------------- 6 ---------------- */

function repairs(P, N) {
    const E = P.doc, D = P.dash, F = P.fix;
    const text = (o) => Object.assign({ id: 't', type: 'text', text: 'ABC', font: { face: 'text', px: 38 }, x: 700, y: 300, w: 400, h: 50 }, o), speed = (o) => { const d = D.blank(); Object.assign(d.elements[0], o); return d; }, plus = (...l) => { const d = D.blank(); Object.assign(d.elements[0], { x: 100, y: 200, w: 500 }); d.elements.push(...l); d.need = D.needOf(d.elements); return d; };
    const under = (e, o) => { const d = plus(); Object.assign(d.elements[0], o); d.elements.unshift(e); return d; };
    const map = { id: 'map', type: 'map', shape: 'full', x: 0, y: 12 }, bar = (o) => Object.assign({ id: 'b', type: 'bar', src: 'oil', min: 40, max: 150, x: 700, y: 300, w: 400, h: 20 }, o);
    const cases = {
        speed: Object.assign(D.blank(), { elements: [text()] }), speed_when: speed({ when: [{ is: 'map' }] }), speed_small: speed({ font: { face: 'calm', px: 40 } }), speed_cut: speed({ w: 200 }), speed_hood: speed({ y: 0, x: 40 }),
        speed_covered: plus({ id: 'p', type: 'shape', fill: '#000000', x: 0, y: 100, w: 900, h: 500 }), speed_alert: speed({ y: 460 }), speed_pale: speed({ color: '#101010' }),
        letters: plus(text({ text: 'Привет', font: { face: 'calm', px: 38 } })), order: plus(bar({ min: 150, max: 40 })), second: plus(map, Object.assign({}, map, { id: 'm2' })), alert: Object.assign(D.blank(), { alert: { x: 0, y: 700, w: 700, h: 160 } }),
        dark: Object.assign(D.blank(), { palette: Object.assign({}, D.blank().palette, { fg: '#050505' }) }), hood: plus(text({ x: 20, y: 0 })), on_map: plus(map, text()), wide: plus(text({ w: 20 })), tall: plus(text({ h: 12 })), place: plus(text({ x: 1900, w: 400 })),
        thin: plus(bar({ segments: 120, gap: 8 })), latin: plus(text({ text: '{title}', font: { face: 'label', px: 30 }, w: 600, fit: 'ellipsis' })), long: plus(text({ text: '{title}', w: 600 })),
        speed_text: speed({ text: '{speed} 80', font: { face: 'cond', px: 120 }, x: 100, w: 1700 }), speed_camera: speed({ x: 760, y: 20, w: 400 }), speed_red: under({ id: 'p', type: 'shape', fill: '#802018', x: 60, y: 160, w: 800, h: 360 }, { shift: 'red' }), speed_scale: plus({ id: 'r', type: 'rim' }),
        camera: plus(text({ x: 800, y: 60, w: 300 })), pale: plus({ id: 'p', type: 'shape', fill: '#102030', x: 690, y: 290, w: 420, h: 70 }, text({ color: '#142434' })),
        pale_red: plus({ id: 'p', type: 'shape', fill: '#A82818', x: 690, y: 290, w: 420, h: 70 }, text({ text: '{gear}', font: { face: 'calmgear', px: 38 }, shift: 'red' })), on_scale: plus({ id: 'r', type: 'rim' }, text({ x: 40, y: 300, w: 150 })),
        fonts: plus(...[60, 61, 63, 66, 70, 80, 90, 100].map((px, i) => text({ id: 'f' + i, text: '12', font: { face: 'calm', px }, x: 700 + (i % 4) * 160, y: 120 + (i >> 2) * 120, w: 150, h: 110 }))),
    };
    // the same trouble another way: good by day, lost by night; half clear over the map of a rim
    cases['speed_pale by night'] = under({ id: 'p', type: 'shape', fill: '#1E5BD8', x: 60, y: 160, w: 800, h: 360 }); cases['speed_pale, dark on white'] = under({ id: 'p', type: 'shape', fill: '#FFFFFF', x: 60, y: 160, w: 800, h: 360 }, { color: '#B00000' });
    cases['speed_pale in a rim'] = Object.assign(D.blank(), { need: ['rim'], elements: [{ id: 'r', type: 'rim' }, { id: 'p', type: 'shape', fill: '#00000080', x: 740, y: 180, w: 440, h: 240 }, Object.assign({}, D.blank().elements[0], { x: 760, y: 200, w: 400 })] });
    const left = [], none = [];
    Object.keys(cases).forEach((name) => {
        const code = name.split(/[ ,]/)[0], d = { doc: cases[name], off: [], lock: [] }, v = D.check(E.visible(d)), t = v.errors.concat(v.warnings).find((x) => x.code === code);
        if (!t) { none.push(name + ': ' + v.errors.concat(v.warnings).map((x) => x.code).join('+')); return; }
        const n = F.fix(d, v, t), w = n && D.check(E.visible(n));
        if (!n || w.errors.concat(w.warnings).some((x) => x.code === code && x.element === t.element) || w.errors.length > v.errors.length - (v.errors.includes(t) ? 1 : 0)) left.push(name + ' -> ' + (n ? w.errors.concat(w.warnings).map((x) => x.code).join('+') : 'nothing'));
    });
    ok(!none.length, N('the checker still knows the ' + Object.keys(cases).length + ' troubles'), none.join('; '));
    ok(!left.length, N('«Исправить» puts each right, nothing new comes'), left.join('; '));
    // what the car refused: the kind of its reason, and what to do. «Уберите слои» only where that is the way
    const why = Object.keys(require('../server/lib/dash_web').WHY).filter((k) => !/^(v|format|need|json|check|checker|disk|full)$/.test(k));
    const kind = (k) => (/слоёв/.test(F.whatNow(k)) ? 'less' : /не в приборах/.test(F.whatNow(k)) ? 'again' : '');
    is([why.filter((k) => kind(k) === 'again').sort(), why.filter((k) => !kind(k)), kind('flow'), F.whatNow('need'), kind(null), kind('speed_pale')], [['died', 'draw', 'link', 'throw'], [], 'less', 'Обновите Cat Clusters в машине.', '', ''], N('and what to do about each reason of the car\'s'));
    // the bar: how much of what he may add is taken
    const taken = (doc) => { const l = F.load(doc, D.check(doc).cost); return [Math.round(l.bar * 100), l.tone]; };
    const heavy = plus(...Array.from({ length: 56 }, (_, i) => text({ id: 'h' + i, x: 40 + (i % 8) * 220, y: 120 + 50 * (i >> 3), w: 200 })));
    is([taken(D.blank()), taken(heavy)], [[0, 'ok'], [100, 'over']], N('«Нагрузка» is empty for an empty sheet and full at the limit'));
    ok(P.templates.every((t) => { const [n, tone] = taken(t); return n > 0 && n < 100 && tone !== 'over'; }), N('and between them for every template'), P.templates.map((t) => t.id + ' ' + taken(t)));
    const b = E.openFile(D.blank()), hid = Object.assign({}, b, { off: ['speed'] }), v = D.check(E.visible(hid));
    is(F.fix(hid, v, v.errors.find((x) => x.code === 'speed')).off, [], N('a hidden speed is shown again'));
    const list = P.fix.said(cases.letters, D.check(cases.letters));
    ok(list[0].bad && list[0].element === 't' && !/«t»/.test(list[0].text), N('a trouble names the layer as the list does'), list);
    const sick = { doc: cases.letters, off: [], lock: [] }, pic = F.pictureOf(sick, D.check(cases.letters), []);
    ok(pic && pic.widgets.some((w) => /speed/.test(w.id)) && !pic.widgets.some((w) => w.id === 't') && F.leftOut(D.check(cases.letters)).has('t'), N('the picture is drawn without the layer that cannot be'));
}

/* ---------------- 7 ---------------- */

function adding(P, N) {
    const E = P.doc, D = P.dash, C = P.catalog, bases = P.templates.concat([D.blank()]).map((t) => E.openFile(t)), key = (t) => t.code + ' ' + (t.element || '');
    const bad = []; let n = 0;
    bases.forEach((b) => C.ADD.forEach((a) => a.ways.forEach((w) => {
        const was = D.check(E.visible(b)), had = new Set(was.errors.concat(was.warnings).map(key)), r = C.add(b, w);
        n++;
        if (r.why !== undefined) { bad.push(b.doc.id + ' ' + a.name + ' / ' + w.name + ': ' + r.why); return; }
        const v = D.check(E.visible(r.draft)), isMap = a.id === 'map';
        // on an empty one nothing at all; on a full one there may be too little room or strength left: that is said, and never an error of the thing itself
        const now = v.errors.concat(b.doc.from === 'blank' && !isMap ? v.warnings : []).filter((t) => !had.has(key(t)) && !(b.doc.from !== 'blank' && ['heavy', 'layers', 'fonts', 'texts', 'moving', 'cost', 'area'].includes(t.code)) && !(isMap && b.doc.from !== 'blank'));
        if (now.length || !r.ids.length || !r.ids.every((id) => r.draft.doc.elements.some((e) => e.id === id))) bad.push(b.doc.id + ' ' + a.name + ' / ' + w.name + ': ' + now.map((t) => t.code + ' ' + t.text).join('; '));
        if (r.draft.doc.elements.filter((e) => e.type === 'map' || e.type === 'rim').length > 1) bad.push(b.doc.id + ' ' + w.name + ': two maps');
    })));
    ok(!bad.length, N('«Добавить»: ' + n + ' additions, nothing wrong with any'), bad.length + ': ' + bad.slice(0, 4).join(' | '));
    // a list nearly full, with a map: neither the thing nor the plate that comes with it may make it 65
    const over = [], fits = [];
    [60, 61, 62, 63, 64].forEach((n) => ['full', 'rim'].forEach((m) => C.ADD.forEach((a) => a.ways.forEach((w) => {
        const d = D.blank(), all = [m === 'rim' ? { id: 'r', type: 'rim' } : { id: 'm', type: 'map', shape: 'full', x: 0, y: 12 }, { id: 'p0', type: 'shape', x: 690, y: 190, w: 540, h: 220, fill: '#000000F0' }].concat(d.elements);
        while (all.length < n) all.push({ id: 'l' + all.length, type: 'shape', x: 10 * (all.length % 30), y: 600, w: 8, h: 8, fill: '#202020' });
        d.elements = all;
        const r = C.add(E.openFile(d), w), len = r.why === undefined ? r.draft.doc.elements.length : 0;
        if (len > D.LIMITS.elements) over.push(n + ' ' + m + ' ' + a.name + ' / ' + w.name + ': ' + len);
        if (len) fits.push(n); else if (!/64/.test(r.why)) over.push(r.why);
    }))));
    ok(!over.length && fits.includes(63) && fits.includes(64), N('«Добавить» to a list of 60..64 over a map: never more than 64'), over.length + ': ' + over.slice(0, 4).join(' | ') + ' ' + fits.length);
    const roles = Object.keys(D.PALETTE).sort().join(), names = new Set(C.SETS.map((s) => s.name));
    ok(C.SETS.length >= 6 && names.size === C.SETS.length && C.SETS.every((s) => Object.keys(s.colors).sort().join() === roles && Object.values(s.colors).every((c) => /^#[0-9A-F]{6}$/.test(c))), N(C.SETS.length + ' sets of colours, each with every role'));
    const pale = [], left = [];
    bases.forEach((b) => C.SETS.forEach((s) => {
        const d = C.recolor(b, s.colors), v = D.check(E.visible(d)), had = D.check(E.visible(b)).warnings.length;
        if (!v.ok || v.warnings.length > had) pale.push(b.doc.id + ' in ' + s.name + ': ' + v.errors.concat(v.warnings).map((t) => t.code + ' ' + t.element).join());
        if (!C.isSet(d.doc.palette, s.colors)) left.push(b.doc.id + ' ' + s.name);
    }));
    ok(!pale.length, N('every template in every set: the checker has nothing to say'), pale.length + ': ' + pale.slice(0, 5).join(' | '));
    ok(!left.length, N('and the page knows the set it is in'), left.join());
    const own = E.patch(bases[bases.length - 1], 'speed', { color: '#3CD7FF80' }), red = C.recolor(own, C.SETS.find((s) => s.id === 'rose').colors).doc.elements[0].color, grey = C.recolor(E.patch(own, 'speed', { color: '#101418C0' }), C.SETS[2].colors).doc.elements[0].color;
    is([red, grey], ['#FF5C9380', '#101418C0'], N('a strong colour of an element\'s own goes along with its transparency, a dark one stays'));
    is([C.resolve('@hot', {}), C.resolve('@accent', { accent: '#123456' }), C.resolve('@nosuch', {}), C.resolve(5, {}), C.hexOf(C.rgbOf('#0A141E'), 128)], [D.HOT, '#123456', '#FFFFFF', '#00000000', '#0A141E80'], N('a colour on the screen'));
}

/* ---------------- 8 ---------------- */

async function saving(P, N) {
    const { Saver, WAIT, AGAIN } = P.saver;
    /** A false server (server/lib/dash_store.js save()), a false clock, a false store. mode 'lost': it does what it is asked, and its answer does not come. */
    function world(o) {
        const w = { all: new Map([['u_aaaaaa', { n: 0, doc: null }]]), get server() { return this.all.get('u_aaaaaa'); }, get second() { return this.all.get('u_bbbbbb') || this.all.get('u_cccccc'); }, store: new Map(), timers: [], now: 0, tells: [], mode: 'ok', asked: 0, hold: null, text: 'one', storeFull: false };
        w.s = new Saver({
            save: async (id, base, car, doc) => {
                w.asked++;
                if (w.hold) await w.hold;
                if (w.mode === 'offline') return { ok: false, error: 'offline', text: '' };
                if (w.mode === 'throw') throw new Error('fetch');
                if (w.mode === 'login') return { ok: false, error: 'login', text: '' };
                if (w.mode === 'refuse') return { ok: false, error: 'full', text: 'Приборов уже 30.' };
                if (id === 'u_aaaaaa' && w.mode === 'gone') return { ok: false, error: 'gone', text: '' };
                if (id && base && !w.all.has(id)) return { ok: false, error: 'gone', text: '' };
                const as = id || 'u_own' + String(w.all.size).padStart(3, '0'), to = w.all.get(as) || { n: 0, doc: null };
                w.all.set(as, to);
                if (to.doc !== doc.text) {
                    if (base !== to.n) return { ok: false, error: 'newer', text: '', n: to.n };
                    to.n++; to.doc = doc.text;
                }
                if (w.mode === 'lost') return { ok: false, error: 'offline', text: '' };
                return { ok: true, id: as, n: to.n, car: car || 'car-a' };
            },
            file: () => ({ text: w.text }), draft: () => ({ text: w.text }),
            keep: (k, c) => { if (w.storeFull) return false; w.store.set(k, c); return true; }, drop: (k) => { w.store.delete(k); },
            tell: (s) => { w.tells.push(s.state); w.where = s.id || (s.kept ? s.name : ''); },
            timer: (fn, ms) => { const t = { fn, at: w.now + ms }; w.timers.push(t); return () => { w.timers = w.timers.filter((x) => x !== t); }; },
        }, Object.assign({ id: '', n: 0, car: '', name: 'new-aaaaaa' }, o));
        w.pass = async (ms) => { const end = w.now + ms; for (;;) { const t = w.timers.slice().sort((a, b) => a.at - b.at)[0]; if (!t || t.at > end) break; w.now = t.at; w.timers = w.timers.filter((x) => x !== t); t.fn(); await quiet(); } w.now = end; await quiet(); };
        w.draw = (text) => { w.text = text; w.s.changed(); };
        return w;
    }
    const quiet = async () => { for (let i = 0; i < 30; i++) await null; };
    let w = world();
    // where the page finds it again after F5 or the login page: said at the first change, not at the first save
    w.draw('a'); is([w.where, w.asked], ['new-aaaaaa', 0], N('a new one is to be found from its first change on: by its copy'));
    ok(w.store.get('new-aaaaaa').doc.text === 'a' && w.s.state === 'dirty' && !w.asked, N('drawn: in this browser at once'), [...w.store]);
    await w.pass(WAIT - 1); w.draw('b'); await w.pass(WAIT - 1); is(w.asked, 0, N('not saved while he goes on'));
    await w.pass(1); ok(w.asked === 1 && w.server.doc === 'b' && w.s.id === 'u_aaaaaa' && w.s.state === 'saved' && !w.store.size && !w.s.pending, N('two seconds later on the server, the copy is gone'), [w.asked, w.server, w.s.state, [...w.store]]);
    is(w.where, 'u_aaaaaa', N('and from then on by its number'));
    // drawn while it is on its way
    let free; w.hold = new Promise((r) => { free = r; }); w.draw('c'); await w.pass(WAIT); w.draw('d'); ok(w.asked === 2 && w.s.state === 'saving', N('one save at a time'), w.s.state);
    w.hold = null; free(); await quiet(); ok(w.server.doc !== 'd' && w.s.state === 'dirty' && w.store.get('u_aaaaaa').n === 2 && w.store.get('u_aaaaaa').doc.text === 'd', N('what was drawn meanwhile keeps its copy'), [w.s.state, [...w.store]]);
    await w.pass(WAIT); ok(w.server.doc === 'd' && w.server.n === 3 && !w.store.size, N('and is saved next'), w.server);
    // no connection
    w.mode = 'offline'; w.draw('e'); await w.pass(WAIT); ok(w.s.state === 'offline' && w.store.get('u_aaaaaa').doc.text === 'e', N('no connection: said, the copy is here'), w.s.state);
    const n0 = w.asked; w.draw('f'); await w.pass(AGAIN[0]); ok(w.asked === n0 + 1 && w.s.state === 'offline' && w.store.get('u_aaaaaa').doc.text === 'f', N('tried again by itself, he may go on drawing'), [w.asked - n0, w.s.state]);
    await w.pass(600000); ok(w.asked - n0 <= 25, N('not more often than every 30 s'), w.asked - n0);
    w.mode = 'throw'; w.s.wake(); await quiet(); is(w.s.state, 'offline', N('a request that breaks is no connection'));
    w.mode = 'ok'; w.s.wake(); await quiet(); ok(w.s.state === 'saved' && w.server.doc === 'f' && !w.store.size, N('back again: saved at once'), w.s.state);
    // the server took it and its answer was lost: what he draws next is his own, not another window's
    w.mode = 'lost'; w.draw('f1'); await w.pass(WAIT); w.draw('f2'); await w.pass(AGAIN[0]); w.draw('f3'); w.mode = 'ok'; w.s.wake(); await quiet();
    is([w.s.state, w.server.doc, w.s.n === w.server.n, w.store.size, w.all.size], ['saved', 'f3', true, 0, 1], N('the answer to a save is lost and he goes on drawing: saved, no word of another window'));
    w.mode = 'lost'; w.draw('f4'); await w.pass(WAIT); w.server.n++; w.server.doc = 'theirs'; w.mode = 'ok'; w.draw('f5'); w.s.wake(); await quiet();
    is([w.s.state, w.server.doc, w.store.get('u_aaaaaa').doc.text], ['newer', 'theirs', 'f5'], N('... and where another window did save since, he is asked')); w.s.taken(w.server.n);
    { // the very first save, then F5 before the next try: the same copy, a new Saver
        const f = world(); f.mode = 'lost'; f.draw('a'); await f.pass(WAIT); f.mode = 'ok'; f.draw('b'); await f.pass(AGAIN[0]);
        const g = world(), h = world(); g.mode = 'lost'; g.draw('a'); await g.pass(WAIT); h.all = g.all; h.draw('a'); await h.pass(WAIT);
        const k = world(); k.all = g.all; k.draw('b'); await k.pass(WAIT); const asked = [k.s.state, k.s.id, k.where, k.store.has('new-aaaaaa'), k.store.get('u_aaaaaa').doc.text]; await k.s.asCopy('new-bbbbbb');
        is([[f.s.state, f.server.doc, f.all.size, f.store.size], [h.s.state, h.s.id, h.all.size === 1 || h.all.size], asked, [k.s.state, k.server.doc, k.second.doc, k.store.size]],
            [['saved', 'b', 1, 0], ['saved', 'u_aaaaaa', 2], ['newer', 'u_aaaaaa', 'u_aaaaaa', false, 'b'], ['saved', 'a', 'b', 0]], N('the answer to the first save is lost: one dashboard, after F5 too'));
    }
    // the session over
    w.mode = 'login'; w.draw('g'); is([await w.s.flush(), w.s.state, w.store.size], [false, 'login', 1], N('the session is over: said, nothing lost'));
    w.mode = 'ok'; w.s.wake(); await quiet(); is([w.s.state, w.server.doc], ['saved', 'g'], N('logged in elsewhere: goes on'));
    // a refusal
    w.mode = 'refuse'; w.draw('h'); await w.pass(WAIT); ok(w.s.state === 'bad' && w.s.text === 'Приборов уже 30.' && w.store.size === 1, N('refused: the server\'s words, the copy stays'), w.s.text);
    w.mode = 'ok'; w.draw('i'); await w.pass(WAIT); is([w.s.state, w.server.doc], ['saved', 'i'], N('the next change tries again'));
    // another window
    w.server.n++; w.server.doc = 'theirs'; w.draw('j'); await w.pass(WAIT); is([w.s.state, w.server.doc, w.store.get('u_aaaaaa').doc.text], ['newer', 'theirs', 'j'], N('another window saved: nothing is written over'));
    const n1 = w.asked; w.draw('k'); await w.pass(60000); is([w.asked, w.s.state, w.store.get('u_aaaaaa').doc.text, await w.s.flush()], [n1, 'newer', 'k', false], N('he is asked and may go on; only the copy grows'));
    is([await w.s.asCopy('new-bbbbbb'), w.s.id, w.second.doc, w.server.doc, w.store.size, w.s.state], [true, 'u_bbbbbb', 'k', 'theirs', 0, 'saved'], N('«Сохранить мою копией»: both are there'));
    w = world({ id: 'u_aaaaaa', n: 1 }); w.server.n = 5; w.server.doc = 'theirs'; w.draw('a'); await w.pass(WAIT); w.s.taken(5); is([w.s.state, w.s.pending, w.store.size], ['saved', false, 0], N('«Взять ту версию»'));
    w.draw('b'); await w.pass(WAIT); is([w.server.n, w.server.doc], [6, 'b'], N('and drawing goes on from it'));
    // deleted elsewhere; the copy refused, or no connection for it
    w.mode = 'gone'; w.draw('c'); await w.pass(WAIT); is([w.s.state, w.store.size], ['gone', 1], N('deleted in another window: only a copy can be saved'));
    w.mode = 'refuse'; is([await w.s.asCopy('new-cccccc'), w.s.state, w.s.id, w.store.get('u_aaaaaa').doc.text, w.store.has('new-cccccc')], [false, 'gone', 'u_aaaaaa', 'c', false], N('the copy is refused: back to the question, it is still in the browser'));
    w.mode = 'offline'; is([await w.s.asCopy('new-cccccc'), w.s.state, w.store.get('new-cccccc').doc.text], [true, 'offline', 'c'], N('no connection for the copy: it waits in the browser'));
    w.mode = 'ok'; w.s.wake(); await quiet(); is([w.s.state, w.store.has('new-cccccc'), w.second.doc], ['saved', false, 'c'], N('and is saved when it is back'));
    // the window closed
    w = world(); w.draw('a'); w.s.close(); await quiet(); is([w.asked, w.server.doc, w.store.size, w.timers.length], [1, 'a', 0, 0], N('closed after a change: sent off without waiting'));
    // the page behind waits for that save: its end is known, and what was drawn while an earlier one was on its way goes with it
    w = world(); w.hold = new Promise((r) => { free = r; }); w.draw('a'); await w.pass(WAIT); w.draw('b'); const last = w.s.close(); let over = false; last.then(() => { over = true; });
    await quiet(); const early = over; w.hold = null; free(); await quiet(); is([early, over, w.server.doc, w.store.size, w.timers.length], [false, true, 'b', 0, 0], N('closed while a save is on its way: the last strokes are saved too, and then it says so'));
    is([world().s.close(), (() => { const x = world({ id: 'u_aaaaaa', n: 1 }); return x.s.close(); })()], [null, null], N('closed with nothing drawn: nothing to wait for'));
    w = world(); w.storeFull = true; w.draw('a'); is(w.where, '', N('no store in this browser: no address that leads nowhere')); w.s.close(); await quiet();
    w = world(); w.mode = 'offline'; w.draw('a'); w.s.close(); await quiet(); is([w.store.get('new-aaaaaa').doc.text, w.timers.length], ['a', 0], N('closed without a connection: the copy stays, no clock goes on'));
    w = world(); w.draw('a'); w.s.close(); w.s.open(); await w.pass(WAIT); is([w.server.doc, w.server.n], ['a', 1], N('closed and opened again at once: saved once'));
    w = world(); w.storeFull = true; w.mode = 'offline'; w.draw('a'); await w.pass(WAIT); is([w.s.kept, w.s.state, w.s.pending], [false, 'offline', true], N('a browser without a store: known, so the page can say it'));
    is([await world({ id: 'u_aaaaaa', n: 1 }).s.flush()], [true], N('nothing drawn: nothing to save'));
    // the list behind the editor: it waits for the saves he left behind, then reads anew
    const { left, saving, onSaved } = P.api, ends = []; let told = 0; const off = onSaved(() => { told++; }), at = [];
    left(null); at.push(saving()); left(new Promise((r) => { ends.push(r); })); left(new Promise((r, no) => { ends.push(no); })); at.push(saving());
    ends[0](); await quiet(); at.push(saving(), told); ends[1](new Error('x')); await quiet(); at.push(saving(), told); off(); left(Promise.resolve()); await quiet(); at.push(told);
    is(at, [false, true, true, 0, false, 1, 1], N('back at the list: it knows of a save on its way and is told once when the last has ended, well or not'));
}

/* ---------------- 9 ---------------- */

/** A page left open while the site was updated (server/web/src/lib/fresh.ts): one reload by itself, never a second for the same version. */
function versions(P, N) {
    const { scriptOf, stale } = P.fresh, page = (n) => '<!doctype html><html lang="ru"><head><link rel="icon" href="/ui/favicon.svg" /><script type="module" crossorigin src="/ui/assets/index-' + n + '.js"></script><link rel="stylesheet" href="/ui/assets/index-x.css"></head>';
    is([page('Ab_1-c'), '<form action="/login"></form>', '<script src="https://proxy.example/a.js"></script>', ''].map(scriptOf), ['/ui/assets/index-Ab_1-c.js', '', '', ''], N('the version a start page is of; the login page and a proxy\'s are of none'));
    is([stale('a', 'b', null), stale('a', 'a', null), stale('a', '', null), stale('', 'b', null), stale('a', 'b', 'b'), stale('a', 'c', 'b')], [true, false, false, false, false, true], N('reloaded when the site is another one, once for each'));
    const main = fs.readFileSync(path.join(ROOT, 'server', 'web', 'src', 'main.tsx'), 'utf8');
    ok(/<Boundary at=\{useLocation\(\)\.pathname\}><Suspense/.test(main) && /<Pages>\s*<Routes>/.test(main) && /componentDidCatch\(\) \{ void reloadIfStale\(\)/.test(main), N('and every page stands inside it (main.tsx)'));
    // what he is told of the trial is what the car does (shared/user_dash.js): it stays by itself, only a fault takes it away
    const src = (...f) => fs.readFileSync(path.join(ROOT, 'server', 'web', 'src', ...f), 'utf8'), D = src('dash', 'dialogs.tsx');
    ok(/просто подождите: через 60 секунд они останутся сами/.test(D) && !/подождите: прежние/.test(D) && /TRIAL_MS = 60000/.test(fs.readFileSync(path.join(ROOT, 'shared', 'user_dash.js'), 'utf8')), N('«Что сделать в машине» says what waiting does'));
    ok(/badge[^\n]+Модель выбирается в машине: Cat Clusters, «Шильдик»\. Пока не выбрана, здесь пусто/.test(src('dash', 'ui', 'inspector.tsx')) && /'Badge': 'Шильдик'/.test(fs.readFileSync(path.join(ROOT, 'shared', 'page_text.js'), 'utf8')), N('and where the car\'s model is chosen, by the name it has there'));
}
