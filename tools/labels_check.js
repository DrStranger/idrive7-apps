'use strict';
/**
 * labels_check.js - the setting "labelLang", «Язык надписей на экранах» (0.46.0): every word our app draws on the cluster, on the HUD and in
 * the camera's card is in the language chosen there, whatever the page speaks.
 *
 *   node tools/labels_check.js [--verbose] [--list]
 *
 * The real engines (shared/hud.js) on tools/dash_engine.js's virtual clock and stand-in cluster-render. Every text they ask for is written
 * down where it is made into pixels (hud_text.js, and the kit's canvas for the directions' picture), and no word of the other language may
 * be among them. In English: no Cyrillic letter at all. In Russian: no Latin word but the units, BMW's own names and the gear letters; the
 * English words that must not be there are also taken from the tables themselves (hud_words.js RU, cams_show.js W, the notes' .en).
 *   1. each theme of the cluster, each layout of the HUD at 480x240 and at 800x480, in each drive mode, with the page in Russian and the
 *      labels in English, and the other way round: as it stands, and each text with everything it can say; a Russian word is whole in its
 *      box on the HUD, 14 px or more, and lies on no other text that it did not lie on in English
 *   2. the box of warnings: every collision and assistant warning, Check Control with and without BMW's own name, the demos' steps, every run
 *      card, every tyre's card; the same through the engine as the car sends them
 *   3. the cameras: the box, Track's map head, the card under the speed (stockmap), our HUD's picture and «КАМЕРЫ НЕ РАБОТАЮТ», each kind in
 *      each phase; "then" in the directions' picture
 *   4. the default: 'auto' draws the same bytes as an app without the setting, on both displays and in both languages of the page
 *   5. a press on a running theme: the words change at the next tick, no layer is made or dropped and nothing is built again; the themes off
 *      and on, another drive mode's theme, a start anew with the saved file, a file of 0.45.3 without the setting
 * Plain Node 8 (the car's 8.16.2). Exit 1 on any failure.
 */
const fs = require('fs');
const os = require('os');
const path = require('path');
const DE = require('./dash_engine')(process.env.ROOT);
const { ROOT, SHARED, APP, clock, engine, APP_JSON } = DE;
const at = (f) => require(path.join(SHARED, f));
const i18n = require(path.join(ROOT, 'kit', 'runtime', 'i18n.js')), { Canvas } = require(path.join(ROOT, 'kit', 'runtime', 'canvas.js'));
const W = at('hud_words.js'), sensors = at('sensors.js'), BmwAlerts = at('bmw_alerts.js'), AlertsDemo = at('alerts_demo.js'), Runs = at('runs.js'), tyres = at('tyres.js');
const CamsShow = at('cams_show.js'), Themes = at('hud_themes.js'), Holiday = at('hud_holiday.js'), Auto = at('hud_auto.js'), hudText = at('hud_text.js');

const VERBOSE = process.argv.indexOf('--verbose') >= 0, LIST = process.argv.indexOf('--list') >= 0, J = JSON.stringify;
let good = 0, bad = 0;
const ok = (c, what, more) => { if (c) { good++; if (VERBOSE) console.log('  ok   ' + what); } else { bad++; console.log('  FAIL ' + what + (more ? '\n         ' + more : '')); } };
const SETTING = W.SETTING || 'labelLang', BOTH = [{ page: 'ru', labels: 'en' }, { page: 'en', labels: 'ru' }];
const WAY = (q) => 'page ' + q.page + ', labels ' + q.labels;
// what this cluster-render can: also lay a map under BMW's own numbers (the theme "BMW + map")
const CAN = { host_contour: 2, host_filter: 1 };
const SIZES = { '480x240': CAN, '800x480': Object.assign({ targets: 'map:1088x480,panel:1920x720,hud:800x480' }, CAN) };

/* ---------------- the words ---------------- */
// Latin that stands in both languages: units, the drive modes and names as BMW writes them, the gear letters, AM and PM, our own name
const KEEP = ('COMFORT SPORT ECO PRO PLUS INDIVIDUAL IND ADAPTIVE EFFICIENT HYBRID ELECTRIC XDRIVE KM KW KM/H MPH MI BAR PSI NM LB-FT FT YD H S MIN RPM HP AM PM CHECK CONTROL BMW IDRIVE CAT CLUSTERS LINK ' +
    'V G L M P R N D C F X X1000').split(' ');
const latinOf = (s) => (s.match(/[A-Za-z][A-Za-z/-]*[0-9]*/g) || []).filter((q) => KEEP.indexOf(q.toUpperCase()) < 0 && !/^[PRNDSM]\d?$/.test(q));
/** Every English word of ours, out of the tables. */
const ENGLISH = (() => {
    const out = new Set(), take = (v) => { if (typeof v === 'string') latinOf(v.replace(/\{\{[^}]*\}\}/g, ' ')).forEach((q) => out.add(q.toUpperCase())); else if (typeof v === 'function') take(v('1', false)); else if (v) Object.keys(v).forEach((k) => take(v[k])); };
    Object.keys(W.RU).forEach(take); Object.keys(W.CHOSEN || {}).forEach(take); Object.keys(W.WHOLE).forEach(take); take(W.EN); take(CamsShow.W.en);
    return out;
})();
const wrong = (s, labels) => (labels === 'en' ? (/[А-Яа-яЁё]/.test(s) ? s : '') : latinOf(s).filter((q) => ENGLISH.has(q.toUpperCase()) || q.length > 1).join(' '));

/* ---------------- everything that is made into pixels ---------------- */
let sink = null;
const hear = (s, d) => { if (sink && s !== '' && s !== null && s !== undefined) sink.push(Object.assign({ s: String(s) }, d)); };
['panel', 'hud'].forEach((t) => {
    const tr = hudText.of(t), mask = tr.mask, draw = tr.drawText;
    tr.mask = (w, h, s, o) => { hear(s, { box: [w, h], opts: o }); return mask(w, h, s, o); };
    tr.drawText = (w, h, s, o) => { hear(s, { box: [w, h], opts: o }); return draw(w, h, s, o); };
    tr.quiet = mask;
});
const cvText = Canvas.prototype.text;
Canvas.prototype.text = function (s, ...a) { hear(s, { pic: true }); return cvText.call(this, s, ...a); };
async function listen(fn) { const was = sink, got = sink = []; try { await fn(got); } finally { sink = was; } return got; }
const seen = { ru: new Set(), en: new Set() };
/** One line for what was drawn: no word of the other language, and something at all. */
function judge(what, got, q, least) {
    const badOnes = Array.from(new Set(got.filter((x) => wrong(x.s, q.labels)).map((x) => '«' + x.s + '»: ' + wrong(x.s, q.labels))));
    got.forEach((x) => seen[q.labels].add(x.s));
    ok(!badOnes.length && got.length >= (least === undefined ? 1 : least), what + ' (' + WAY(q) + ')', badOnes.slice(0, 12).join('; ') || got.length + ' texts only');
}

/* ---------------- the notes, as the app makes them ---------------- */
const wbk = (mode, symbol) => ({ warnBrakeCoordinator: { modeWBK: mode, symbolWBK: symbol } });
const NOTES = (() => {
    const out = [], add = (n) => { if (n) out.push(n); };
    for (let sym = 0; sym <= 19; sym++) ['LDM_WBK_MODE_WARNING', 'LDM_WBK_MODE_PREWARNING'].forEach((m) => add(BmwAlerts.assistWarning(wbk(m, sym))));
    [{ trafficJamAssist: { steeringWheel: 8 } }, { trafficJamAssist: { staESA: 1 } }, { ldmSymColor: 4 }].forEach((v) => add(BmwAlerts.assistWarning(v)));
    [0, 3].forEach((more) => { add(BmwAlerts.ccNote(15, null, more)); add(BmwAlerts.ccNote(null, null, more)); add(BmwAlerts.ccNote(15, { name: '4711', red: true }, more)); });
    ['carEarly', 'car', 'person', 'animal', 'cross', 'wheel', 'evade', 'takeover', 'ccAmber', 'ccRed', 'cross_right'].forEach((k) => add(AlertsDemo.fixed(k)));
    RUNS().forEach((c) => add(Runs.noteRu(c)));
    TYRES().forEach(add);
    return out;
})();
function RUNS() {
    const out = [];
    ['0-100', '80-120', '0-60mph'].forEach((k) => ['sport', 'comfort', 'eco', 'other'].forEach((bucket) => {
        out.push({ k, t: 4.93, q: 'rough', best: '', prev: null, bucket });
        ['new', 'first', 'same'].forEach((best) => [null, 12.4].forEach((prev) => out.push({ k, t: 5.21, q: 'ok', best, prev, bucket })));
    }));
    return out;
}
function TYRES() {
    return ['FL', 'FR', 'RL', 'RR'].map((c, i) => {
        const w = new tyres.Watch({}), corners = {};
        corners[c] = { p: 2.1, t: 20, tgt: 2.5 };
        w.tick(1000, { corners, seq: 1, tripMs: 70000, psi: i === 2 });
        return w.note(1000);
    });
}
ok(NOTES.length > 130 && NOTES.every((n) => n && (n.en && typeof n.en.title === 'string')), '2 every note of ours says itself in English too: ' + NOTES.length, J(NOTES.find((n) => !n || !n.en)));

/* ---------------- the cameras ---------------- */
const CAMS = [
    { cam: { kind: 'fixed', phase: 'ahead', m: 350, warn: 1000, lim: 60 }, speed: 56 }, { cam: { kind: 'fixed', phase: 'ahead', m: 1250, warn: 2000, lim: 0, unofficial: true }, speed: 56 },
    { cam: { kind: 'red', phase: 'ahead', m: 120, warn: 300, lim: 60, drS: 5 }, speed: 75 }, { cam: { kind: 'section', phase: 'ahead', m: 800, warn: 1000, lim: 130, len: 7000 }, speed: 120 },
    { cam: { kind: 'zone', phase: 'ahead', m: 600, warn: 1000, lim: 110 }, speed: null }, { cam: { kind: 'zone', phase: 'in', m: 1400, len: 3000, lim: 110 }, speed: 130 },
    { cam: { kind: 'zone', phase: 'in', lim: 0 }, speed: 90 }, { cam: { kind: 'mobile', phase: 'in', lim: 90 }, speed: 80 }, { cam: { kind: 'mobile', phase: 'in', lim: 0 }, speed: null },
    { sec: { phase: 'in', lim: 130, avg: 134, left: 4200, len: 7000 }, speed: 134 }, { sec: { phase: 'in', lim: 130, avg: null, left: null, len: 0 }, speed: 120 },
    { sec: { phase: 'in', lim: 130, avg: 139, ticket: true }, speed: 139 },
];
/** The real model over a made-up service: say(status) puts one up. */
function cameras(store, mono) {
    let st = null, n = 0, view = { pos: { state: 'ok' }, data: { src: 'pack' } };
    const show = new CamsShow({ cams: { status: () => st, view: () => view }, settings: store, pageText: at('page_text.js'), mono, setInterval: () => 1, clearInterval() {}, hooks: { hud: () => ({ ok: true, name: 'x', id: 'x' }) } });
    return { show, say(s) { st = s ? JSON.parse(J(s)) : null; if (st && st.cam) st.cam.n = ++n; if (st && st.sec) st.sec.n = ++n; show.m = null; }, view(v) { view = v; show.viewObj = null; } };
}

/* ---------------- a theme as it stands, and each of its texts with all it can say ---------------- */
const VERDICTS = Object.keys(Themes.VERDICT);
const GREET = Object.keys(Holiday.SETS).map((k) => Holiday.SETS[k].greeting).filter((x) => x), HOLI = Object.keys(Themes.THEMES).map((k) => Themes.THEMES[k].greeting).filter((x) => x);
const SAYS = {
    verdict: VERDICTS, greeting: GREET, holiday: HOLI, warm: ['WARMING UP', 'ENGINE WARM'], shiftPrompt: ['SHIFT'], runState: ['READY', 'GO', 'DONE'], runBest: ['5.21'], gBest: ['1.18'],
    coldNote: ['COLD · SHIFT 3500', 'OIL COLD · GO EASY'], autoLine: [Auto.WARM_LINE].concat(RUNS().map(Runs.hudText), TYRES().map((n) => n.hud)), runCard: RUNS().map(Runs.hudText),
    mapHead: ['MAP', 'ARRIVE 10:13 AM · 11 H 05 · 1050 KM', 'ARRIVE 18:42 · 23 MIN · 12 KM'], eta: ['ARRIVE 10:13 AM · 11 H 05 · 1050 KM', 'ARRIVE 18:42 · 23 MIN · 12 KM', '23 MIN · 850 M'],
    warmLine: ['WARM-UP · OIL 78° · GEARBOX 48°', 'WARM'], gSide: ['0.42 L', '1.18 R'], gFwd: ['0.31 ACC', '1.02 BRK'], lastGears: ['3 > 4'],
};
// what this check says for a token must be what the engine says: the words that are written out above are looked for in the code
{
    const src = ['hud.js', 'runs.js', 'smart_temps.js', 'nav.js'].map((f) => fs.readFileSync(path.join(SHARED, f), 'utf8')).join('\n');
    const gone = ['WARMING UP', 'ENGINE WARM', 'COLD · SHIFT ', 'OIL COLD · GO EASY', 'READY', 'DONE', 'ARRIVE ', "'MAP'", 'WARM-UP ', ' GEARBOX ', "'WARM'", ' ACC', ' BRK'].filter((s) => src.indexOf(s) < 0 && src.indexOf(s.replace('·', '\\u00b7').replace(' GEARBOX', ' GEARBOX')) < 0);
    ok(!gone.length, '1 the words this check gives the tokens are the engine\'s own', J(gone));
}
const ink = (m) => { let n = 0; for (let i = 0; i < m.length; i++) n += m[i]; return n; };
/** As words_check.js: what the box takes of the letters, down and up, and at the ends. */
function lost(tr, d) {
    const [w, h] = d.box, o = d.opts, P = 40, up = o.offsetY || 0;
    let v = 0;
    Array.from(new Set(d.s)).forEach((c) => { const a = { font: o.font, x: P }; v = Math.max(v, ink(tr.quiet(200, h + 2 * P, c, Object.assign({ offsetY: up + P }, a))) - ink(tr.quiet(200, h, c, Object.assign({ offsetY: up }, a)))); });
    const tall = Object.assign({}, o, { offsetY: up + P }), wide = Object.assign({}, tall, { x: (o.x || 0) + (o.align === 'right' ? -400 : o.align === 'center' ? 0 : 400) });
    return { v, h: ink(tr.quiet(w + 800, h + 2 * P, d.s, wide)) - ink(tr.quiet(w, h + 2 * P, d.s, tall)) };
}
function inkBox(tr, w, d) {
    const [W0, H0] = d.box, m = tr.quiet(W0, H0, d.s, d.opts);
    let x0 = W0, y0 = H0, x1 = -1, y1 = -1;
    for (let y = 0; y < H0; y++) for (let x = 0; x < W0; x++) if (m[y * W0 + x] >= 64) { x0 = Math.min(x0, x); x1 = Math.max(x1, x); y0 = Math.min(y0, y); y1 = Math.max(y1, y); }
    return x1 < 0 ? null : [w.x + x0, w.y + y0, w.x + x1, w.y + y1];
}
const LAYOUTS = (t) => APP_JSON.settings.find((s) => s.key === (t === 'panel' ? 'c_' : 'h_') + 'hudLayout').options.map((o) => o[0]).filter((n) => n !== 'off' && ['grid', 'mapcal', 'wincal', 'bmwdials'].indexOf(n) < 0);
const MODES = [['comfort', null, 4], ['sport', null, 1], ['sport', 'plus', 2], ['eco', null, 7]];
/** A theme up, with a song and a badge that are numbers: what is not ours has no letters here. */
async function stand(target, name, q, size, more) {
    const hud = target === 'hud', p = hud ? 'h_' : 'c_', v = {};
    v[p + 'hudLayout'] = name; v[SETTING] = q.labels;
    if (!hud) v.c_badge = 'none';
    i18n.forceLanguage(q.page);
    const E = await engine(Object.assign({ hud, values: Object.assign(v, more), hello: SIZES[size] || CAN }));
    if (name === 'stockmap') {          // the phone's map is there and shows, as far as this theme asks
        const S = E.h.stock;
        S.may = () => true; E.h._rebuild(); await clock.tick(500);
        S.unseen = () => false; S.sync = () => {}; S.open = true;
    }
    await E.media('4711', '0815');
    return E;
}
const again = async (h, ms) => { h.widgets.forEach((x) => { x.last = null; x.nextCheck = 0; }); await clock.tick(ms || 1300); };

(async () => {
    /* ---- 1 ---- */
    let texts = 0;
    for (const [target, size] of [['panel', ''], ['hud', '480x240'], ['hud', '800x480']]) {
        for (const name of LAYOUTS(target)) {
            const boxes = {};
            for (const q of BOTH) {
                const E = await stand(target, name, q, size), h = E.h, tr = h.text, what = '1 ' + target + (size ? ' ' + size : '') + ' ' + name;
                const got = await listen(async () => {
                    for (const m of MODES) { h._driveMode(m[0], m[1], m[2]); await again(h); }
                    if (target === 'panel') { await E.map(true); await again(h); await E.map(false); await again(h); }
                });
                judge(what + ': as it stands, four drive modes', got, q, 0);
                // everything a text can say
                const token = h._token.bind(h), says = {}, cut = [], small = [], shown = h._shownNow, list = [], up = [];
                h._token = (t) => (says[t] !== undefined ? says[t] : token(t));
                h._shownNow = () => true;
                const blit = h._blitDiff; h._blitDiff = () => {};
                const look = async (x, keep) => {
                    const r = await listen(async () => { const t = { w: x.w, last: null, lastPaint: 0, c: x.c, ref: x.ref }; h.navShown = false; try { h._update(t, clock.now(), true); } catch (e) { ok(false, what + ' ' + x.w.id, e.stack); } });
                    const d = r[0];
                    if (!d) return;
                    texts++; list.push(d); if (keep) up.push({ w: x.w, d });
                    if (d.opts && (target === 'hud' ? q.labels === 'ru' && /[А-Яа-я]/.test(d.s) : q.labels === 'en' && (W.EN[x.w.text] || /gBall:/.test(x.w.text)))) {
                        const g = lost(tr, d), px = tr.loadFont(d.opts.font).metrics.size;
                        if (g.v > 200 || g.h > 300) cut.push(x.w.id + ' «' + d.s + '» ' + d.opts.font + ' ' + tr.measure(d.s, d.opts.font, x.w.spacing) + ' of ' + d.box + ' ' + J(g));
                        if (px < 14) small.push(x.w.id + ' «' + d.s + '» ' + px);
                        const gl = tr.loadFont(d.opts.font).metrics.glyphs, none = Array.from(d.s).filter((c) => c !== ' ' && !gl[c]);
                        if (none.length) cut.push(x.w.id + ' «' + d.s + '» no ' + none.join(''));
                    }
                };
                for (const x of Array.from(h.widgets.values())) {
                    if (x.w.type !== 'text' && x.w.type !== 'badge') continue;
                    const toks = (String(x.w.text).match(/\{\{([a-zA-Z0-9:]+)\}\}/g) || []).map((t) => t.slice(2, -2)), slot = toks.find((t) => /^slotHead[A-Z]?:/.test(t)), mine = toks.filter((t) => SAYS[t]);
                    if (slot) { const was = h.slotSensor; for (const sn of sensors.LIST) { h.slotSensor = () => sn; await look(x); } h.slotSensor = was; }
                    for (let i = 0; i < Math.max.apply(null, [0].concat(mine.map((t) => SAYS[t].length))); i++) { mine.forEach((t) => { says[t] = SAYS[t][Math.min(i, SAYS[t].length - 1)]; }); await look(x); }
                    mine.forEach((t) => { delete says[t]; });
                    await look(x, shown.call(h, x.w));
                }
                h._blitDiff = blit; h._shownNow = shown;
                if (LIST) console.log(what + ' ' + WAY(q) + '\n  ' + Array.from(new Set(list.map((d) => d.s + (d.opts ? '  [' + d.opts.font + ']' : '')))).join('\n  '));
                judge(what + ': every text with all it can say', list, q, 0);
                if (target === 'hud' ? q.labels === 'ru' : q.labels === 'en') { ok(!cut.length, what + ': every word put into ' + (target === 'hud' ? 'Russian' : 'English') + ' whole in its box', Array.from(new Set(cut)).slice(0, 12).join('\n         ')); ok(!small.length, what + ': none under 14 px', small.slice(0, 8).join('; ')); }
                const S = boxes[q.labels] = {}, B = target === 'hud' ? up.filter((u) => u.d.opts).map((u) => ({ id: u.w.id, s: u.d.s, b: inkBox(tr, u.w, u.d) })).filter((u) => u.b) : [];
                B.forEach((a, i) => B.slice(i + 1).forEach((b) => { if (a.b[0] <= b.b[2] && b.b[0] <= a.b[2] && a.b[1] <= b.b[3] && b.b[1] <= a.b[3]) S[a.id + '/' + b.id] = '«' + a.s + '» and «' + b.s + '»'; }));
                E.stop(); h.widgets.forEach((x) => { x.w = x.w; });
            }
            if (target === 'hud') { const more = Object.keys(boxes.ru).filter((k) => !boxes.en[k]); ok(!more.length, '1 hud ' + size + ' ' + name + ': no Russian word lies on another text', more.map((k) => k + ' ' + boxes.ru[k]).join('; ')); }
        }
    }
    ok(texts > 3000, '1 the texts looked at: ' + texts);

    /* ---- 2 ---- */
    const BOX = LAYOUTS('panel').filter((n) => /alertTitle/.test(fs.readFileSync(path.join(APP, 'panel', 'layouts', n + '.json'), 'utf8')));
    for (const q of BOTH) {
        for (const name of BOX) {
            const E = await stand('panel', name, q), h = E.h;
            let n = null;
            h.alerts.now = () => n;
            const got = await listen(async () => { for (n of (name === 'track' ? NOTES : NOTES.filter((x, i) => i % 9 === 0 || i > NOTES.length - 5))) await again(h, 150); });
            judge('2 ' + name + ': the box of warnings', got, q, 20);
            E.stop();
        }
        // ... as the car sends them, the alerts demo, a run and a tyre through their own ways
        const E = await stand('panel', 'track', q), h = E.h, A = h.alerts, got = [];
        const look = async (what) => { const r = await listen(() => again(h, 700)); got.push.apply(got, r); return r.map((x) => x.s).join('|'); };
        A.assist(wbk(2, 11)); const car = await look(); A.assist({}); await clock.tick(3000);
        A.cc({ numberCheckControlMessage1: 77 }); const cc = await look(); A.cc({}); await clock.tick(500);
        h.runs = { card: () => RUNS()[1], shown: () => null, best: () => null, state: () => '', constructor: Runs }; const run = await look(); h.runs = null;
        h.tyreWatch.note = () => TYRES()[0]; const tyre = await look(); delete h.tyreWatch.note;
        h.gCorners = h.gCorners || { last: null }; await look();
        const ru = q.labels === 'ru';
        ok(car.indexOf(ru ? 'Машина впереди' : 'Vehicle ahead') >= 0 && cc.indexOf(ru ? 'Сообщение BMW №77' : 'BMW message No. 77') >= 0 && run.indexOf(ru ? '5,21 с' : '5.21 s') >= 0 && tyre.indexOf(ru ? 'Передняя левая: 2,1 из 2,5 бар' : 'Front left: 2.1 of 2.5 bar') >= 0,
            '2 a warning, a message, a run and a tyre through the engine (' + WAY(q) + ')', J([car, cc, run, tyre].map((s) => s.slice(0, 200))));
        judge('2 the same: every text then', got, q, 20);
        E.stop();
    }
    /* ---- the cars' own name of a message stays ---- */
    {
        const E = await stand('panel', 'track', BOTH[0]), h = E.h;
        h.alerts.names[15] = { name: 'Имя от машины', red: false }; h.alerts.cc({ numberCheckControlMessage1: 15 });
        const got = (await listen(() => again(h, 700))).map((x) => x.s);
        ok(got.indexOf('Имя от машины') >= 0 && got.indexOf('No. 15') >= 0, '2 the name that the car itself gives a message stays as the car says it', J(got.slice(0, 8)));
        E.stop();
    }

    /* ---- 3 ---- */
    for (const q of BOTH) {
        for (const [target, name] of [['panel', 'track'], ['panel', 'stockmap'], ['panel', 'bigmap'], ['hud', 'daily'], ['hud', 'auto']]) {
            const E = await stand(target, name, q, '480x240'), h = E.h;
            const C = cameras(E.store, () => clock.now());
            h.cams = C.show;
            if (target === 'panel') { await E.map(true); }
            const got = await listen(async () => {
                for (const c of CAMS) { C.say(c); await again(h, 700); }
                if (target === 'panel') {
                    C.say(null); C.show.trip = { fast: 1e9, faultShown: false, n: 0, a: 0, r: 0, shown: 0, tickets: 0 };
                    for (const v of [{ pos: { state: 'quiet' }, data: { src: 'pack' } }, { pos: { state: 'dead' }, data: { src: 'none' } }, { pos: { state: 'ok' }, data: { src: 'none' } }]) { C.view(v); C.show.fault = null; C.show.trip.faultShown = false; C.show.viewAt = null; await again(h, 700); }
                }
            });
            const all = got.map((x) => x.s).join('|'), ru = q.labels === 'ru';
            judge('3 ' + target + ' ' + name + ': the cameras', got, q, 10);
            if (name !== 'auto') ok((ru ? /СРЕДН|Средняя/ : /AVG|AVERAGE|Average/).test(all) && (target === 'hud' ? (ru ? /МОБИЛЬНАЯ/ : /MOBILE/) : (ru ? /КАМЕРЫ НЕ РАБОТАЮТ/ : /CAMERAS NOT WORKING/)).test(all), '3 ' + target + ' ' + name + ': a section, a mobile spot, the failure of the cameras are among them (' + WAY(q) + ')', Array.from(new Set(got.map((x) => x.s))).join('|').slice(0, 400));
            E.stop();
        }
        // «Показать на приборке»: the notes carry both languages, so a press in the middle of the show counts
        const C = cameras({ get: () => 'auto' }, () => 1), notes = C.show.demoNotes(q.page).map((s) => s.note), h = { setting: (k) => (k === SETTING ? q.labels : undefined) };
        const drawn = []; notes.forEach((n) => { const m = W.noteIn(h, n); [m.head, m.title, m.sub, m.block.big, m.block.line, m.block.sub].forEach((s) => { if (s) drawn.push({ s }); }); });
        judge('3 the cameras\' show, in the middle of it', drawn, q, 15);
        // the directions' picture
        const P = at('hud_nav.js'), cv = new Canvas(P.NW, P.NH), m = Object.assign({}, P.SAMPLE, { road: '', lanes: null, then: { kind: 'turn', dir: 'RIGHT', gap: 120 } });
        const t = await listen(() => P.drawNav(cv, m, { lang: q.labels }));
        ok(t.some((x) => x.s === (q.labels === 'ru' ? 'затем' : 'then')) && P.navKey(m, { lang: 'ru' }) !== P.navKey(m, { lang: 'en' }), '3 the directions\' picture: «затем» / then (' + WAY(q) + ')', J(t));
    }

    for (const q of BOTH) for (const [target, name] of [['hud', 'daily'], ['hud', 'auto']]) {        // ... and as the engine asks for it, a turn on the way
        const E = await stand(target, name, q, '480x240'), h = E.h, P = at('hud_nav.js');
        const turn = Object.assign({}, P.SAMPLE, { road: '', lanes: null, then: { kind: 'turn', dir: 'RIGHT', gap: 120 } });
        h._navSource = () => ({ view: () => ({ show: turn }) }); h._shownNow = () => true;
        const got = await listen(async () => { h._driveMode('comfort', null, 4); await clock.tick(1500); E.store.set(SETTING, q.labels); await clock.tick(1500); });
        ok(got.some((x) => x.s === (q.labels === 'ru' ? 'затем' : 'then')) && !got.some((x) => x.s === (q.labels === 'ru' ? 'then' : 'затем')), '3 ' + target + ' ' + name + ': a turn with another right after it, through the engine (' + WAY(q) + ')', J(got.map((x) => x.s).slice(0, 20)));
        E.stop();
    }

    /* ---- 4 ---- */
    for (const target of ['panel', 'hud']) for (const page of ['ru', 'en']) {
        const run = async (v) => {
            const sent = [], p = target === 'hud' ? 'h_' : 'c_', values = {}, was = clock.now();
            values[p + 'hudLayout'] = target === 'hud' ? 'daily' : 'track'; values[SETTING] = v;
            i18n.forceLanguage(page);
            const E = await engine({ hud: target === 'hud', values, sent: (c, m) => sent.push(Buffer.from(m).toString('base64')) });
            for (const t of target === 'hud' ? ['auto', 'redline', 'track', 'vector', 'warmup'] : ['gt3', 'vector', 'rally', 'm']) await E.pick(t, 400);
            E.stop();
            return { text: sent.join('\n').replace(/"seq":\d+/g, ''), was };
        };
        const t0 = clock.now(), a = await run('auto'); clock.at(t0); const b = await run(undefined); clock.at(t0); const c = await run(page === 'ru' && target === 'panel' ? 'en' : 'ru'); clock.at(t0);
        const d = await run('nonsense');
        ok(a.text.length > 20000 && a.text === b.text && a.text !== c.text && a.text === d.text, '4 ' + target + ', the page in ' + page + ': "as the page" sends the same bytes as no setting at all, another choice others', J([a, b, c, d].map((x) => x.text.length)));
    }

    {   // ... and for words that those states do not show: what the cluster has said in English on a Russian page stays so until Russian is chosen
        const say = (text, v, l) => W.said({ target: 'panel', setting: (k) => (k === SETTING ? l : undefined), _token: () => v }, text, 'ru');
        ok(say('{{verdict}}', 'COLD', 'auto') === null && say('DEMO', '', 'auto') === null && say('{{verdict}}', 'COLD', 'ru')[0] === W.CHOSEN.COLD[0] && say('DEMO', '', 'ru')[0] === W.CHOSEN.DEMO[0] &&
            say('{{verdict}}', 'EARLY', 'auto')[0] === W.RU.EARLY[0] && !Object.keys(W.CHOSEN).some((k) => W.RU[k]), '4 words that came with the setting are said only with Russian chosen', J([say('{{verdict}}', 'COLD', 'auto'), say('DEMO', '', 'auto')]));
    }

    /* ---- 5 ---- */
    for (const target of ['panel', 'hud']) for (const page of ['ru', 'en']) {
        const hud = target === 'hud', name = hud ? 'redline' : 'track', E = await stand(target, name, { page, labels: 'auto' }, '480x240'), h = E.h;
        let builds = 0, made = 0;
        const inner = h._rebuildInner; h._rebuildInner = function () { builds++; return inner.apply(this, arguments); };
        h.clients.forEach((c) => ['image', 'effect', 'asset', 'drop'].forEach((k) => { const was = c[k].bind(c); c[k] = (...a) => { made++; return was(...a); }; }));
        await clock.tick(1500);
        const first = (await listen(() => again(h, 300))).map((x) => x.s), turns = [];
        for (const l of ['ru', 'en', 'ru', 'auto']) { const r = (await listen(() => E.set(SETTING, l, 300))).map((x) => x.s); turns.push(r); }
        const words = (r, l) => r.length > 3 && !r.some((s) => wrong(s, l)), same = (a, b) => a.filter((s) => /[A-ZА-Я]{3}/.test(s)).sort().join() === b.filter((s) => /[A-ZА-Я]{3}/.test(s)).sort().join();
        ok(words(turns[0], 'ru') && words(turns[1], 'en') && words(turns[2], 'ru') && same(first, turns[3]) && !builds && !made, '5 ' + target + ', the page in ' + page + ': a press changes the words within 0.3 s, nothing built, no layer made; back to "as the page": as it was',
            J([builds, made, turns.map((r) => r.slice(0, 6)), first.slice(0, 6)]));
        // ... and no other setting's press got quicker with it: a warning limit is looked at when its turn comes, as before
        const due = () => J(Array.from(h.widgets.values()).map((x) => x.nextCheck)), d0 = due();
        E.store.set('warnCoolant', 117);
        ok(d0 === due() && d0.length > 20, '5 ' + target + ', the page in ' + page + ': the other live settings are taken up when they were');
        // the themes off and on, a theme for a drive mode
        const p = hud ? 'h_' : 'c_';
        await E.set(SETTING, 'ru', 300); await E.set(p + 'on', false, 500); await E.set(SETTING, 'en', 300);
        const on = await listen(async () => { await E.set(p + 'on', true, 3000); await again(h); });
        judge('5 ' + target + ': the themes off, the language changed, the themes on', on, { page, labels: 'en' }, 3);
        await E.set(SETTING, 'ru', 300); await E.set(p + 'inSport', hud ? 'track' : 'gt3', 100); await E.set(p + 'byMode', true, 500);
        const sport = await listen(async () => { h._driveMode('sport', null, 1); await clock.tick(2500); await again(h); });
        judge('5 ' + target + ': another drive mode\'s theme', sport, { page, labels: 'ru' }, 3);
        E.stop();
    }
    {   // the saved file: a start anew, an update from 0.45.3's folder
        const DIR = fs.mkdtempSync(path.join(os.tmpdir(), 'labels-')), file = path.join(DIR, 'settings.json'), src = fs.readFileSync(path.join(ROOT, 'kit', 'runtime', 'mgu.js'), 'utf8');
        const from = src.indexOf('class Settings {'), to = src.indexOf('\n}\n', from) + 2, none = () => {};
        const Settings = new Function('fs', 'path', 'DATA_DIR', 'log', src.slice(from, to) + '\nreturn Settings;')(fs, path, DIR, { info: none, warn: none, error: none, debug: none });
        fs.writeFileSync(file, J({ uiLanguage: 'ru', c_hudLayout: 'track', h_hudLayout: 'daily', _themeV: 2 }));
        const a = new Settings(APP_JSON.settings); const old = a.get(SETTING), kept = a.get('uiLanguage') + a.get('c_hudLayout');
        a.set(SETTING, 'en'); const b = new Settings(APP_JSON.settings);
        ok(old === 'auto' && kept === 'rutrack' && b.get(SETTING) === 'en' && b.get('uiLanguage') === 'ru' && b.get('h_hudLayout') === 'daily', '5 a file of 0.45.3 without the setting: as the page, the rest as it was; the choice holds over a start', J([old, kept, b.get(SETTING)]));
        i18n.forceLanguage('ru');
        const E = await engine({ store: Object.assign(b, { display: (k) => String(b.values[k]) }) });
        const got = await listen(() => again(E.h)); judge('5 ... and the engine started with it', got, { page: 'ru', labels: 'en' }, 10);
        E.stop();
        fs.readdirSync(DIR).forEach((f) => fs.unlinkSync(path.join(DIR, f))); fs.rmdirSync(DIR);
    }
    {
        const it = APP_JSON.settings.find((s) => s.key === SETTING) || {}, i = APP_JSON.settings.indexOf(it), vals = (it.options || []).map((o) => o[0]);
        ok(it.type === 'choice' && it.default === 'auto' && !it.hidden && J(vals) === J(['auto', 'ru', 'en']) && APP_JSON.settings[i - 1].key === 'uiLanguage', '5 app.json: the setting right after the page\'s language, "auto" by default', J(it));
    }
    ok(seen.ru.size > 300 && seen.en.size > 300, 'different texts seen: ' + seen.ru.size + ' with Russian labels, ' + seen.en.size + ' with English ones');
    ok(!clock.thrown.length, 'nothing thrown', clock.thrown.slice(0, 3).join('\n'));
    console.log('labels_check: ' + good + ' ok, ' + bad + ' failed');
    process.exit(bad ? 1 : 0);
})().catch((e) => { console.log('FAIL ' + (e && e.stack || e)); process.exit(1); });
