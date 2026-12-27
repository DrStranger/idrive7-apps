'use strict';
/**
 * words_check.js - checks the cluster themes' own words in Russian (shared/hud_words.js) and the setting «Цвет по режиму» (c_modeLook) on the
 * real engine (tools/dash_engine.js: shared/hud.js, a virtual clock, a stand-in cluster-render):
 *
 *   node tools/words_check.js [--verbose] [--list]
 *
 * Every text of every cluster layout is drawn, each readout slot with each sensor, the map's head, the warm-up line, the shift grades, the
 * run and the holidays with each thing they can say, and looked at as pixels:
 *   1. every English word of ours has its Russian one: no Latin word is left but the drive modes, the units and the names BMW gives
 *   2. it is whole: every sign of it in the font it is drawn in (°, · as well as the letters), as wide as its box at most, no pixel of a letter cut off by the box (a tail or the mark of Й over it), 16 px or more
 *   3. it is in nobody's way: on the theme as it stands (the map up and down, a song playing and not) no word lies on another text
 *      that did not in English, and a BMW warning's box covers a text whole or not at all (a word or figure half under it is hidden
 *      meanwhile: "!alertUp")
 *   4. on the theme's own baseline, its capitals about as tall as the theme's (one pixel more to four less); the four tyres in one size
 *   5. the drive modes, the badge and the units stay; the page in English: the same bytes to the display as without hud_words.js
 *   6. a layout of the data folder keeps its author's words; the HUD keeps its own; the language changed: at once, no rebuild
 *   7. «Цвет по режиму»: off in SPORT the theme's own colours, on again the mode's, at once and without a rebuild; the row exists,
 *      on by default, the cluster's own; the package has the file
 * --list prints what each widget says and in what font. Exit 1 on any failure.
 */
const fs = require('fs');
const path = require('path');
const { ROOT, SHARED, APP, clock, engine, HudApp, APP_JSON } = require('./dash_engine')();
const i18n = require(path.join(ROOT, 'kit', 'runtime', 'i18n.js'));
const W = require(path.join(SHARED, 'hud_words.js')), sensors = require(path.join(SHARED, 'sensors.js'));

const VERBOSE = process.argv.indexOf('--verbose') >= 0, LIST = process.argv.indexOf('--list') >= 0;
let good = 0, bad = 0;
const ok = (c, what, more) => { if (c) { good++; if (VERBOSE) console.log('  ok   ' + what); } else { bad++; console.log('  FAIL ' + what + (more ? '\n         ' + more : '')); } };
const J = JSON.stringify;

const DIR = path.join(APP, 'panel', 'layouts');
// not themes: the calibration pictures and the picture of BMW's own dials
const THEMES = fs.readdirSync(DIR).filter((f) => /^[a-z0-9]+\.json$/.test(f)).map((f) => f.slice(0, -5)).filter((n) => ['grid', 'mapcal', 'bmwdials', 'stockmap'].indexOf(n) < 0);
// what may stay in Latin letters: the drive modes, the units, the G of a g, the gear letters, the badge's own names, the am and pm
const LATIN = ('COMFORT SPORT ECO PRO PLUS INDIVIDUAL IND ADAPTIVE EFFICIENT HYBRID ELECTRIC DEMO XDRIVE KM KW KM/H MPH MI BAR PSI NM Nm LB-FT V G S H MIN L M P R N D C F X X1000 RPM HP AM PM ' +
    'km/h mph km mi bar psi x1000 x min am pm Cat Clusters').split(' ');
// what the tokens of the engine's own can say (a car that says nothing here would leave them empty)
const SAYS = {
    mapHead: ['MAP', 'ARRIVE 10:13 AM · 11 H 05 · 1050 KM', 'ARRIVE 18:42 · 23 MIN · 12 KM', 'CAMERA 60 · 500 M', 'RED LIGHT 60 · 1.2 KM', 'AVG 108 / 110 · 12 KM', 'AVG 108 / 110 · TICKET', 'MOBILE 90 · 1.2 KM', 'ZONE 110 · 1.2 KM'],
    warmLine: ['WARM-UP · OIL 78°', 'WARM-UP · OIL 100° · GEARBOX 48°', 'WARM'],
    verdict: ['SPOT ON', 'EARLY', 'LATE', 'COLD REV', 'LIMITER', 'AUTO', 'CRUISE'], runState: ['READY', 'GO', 'DONE'],
    holiday: ['MERRY CHRISTMAS', 'HAPPY NEW YEAR', 'HAPPY THANKSGIVING', 'FOURTH OF JULY'],
    gSide: ['0.42 L', '1.18 R'], gFwd: ['0.31 ACC', '1.02 BRK'], lastGears: ['3 > 4', '7 > 8'], gBest: ['1.18'], runBest: ['5.21'],
};
const VALUES = { oil: '118', coolant: '104', speed: '188', rpm: '6750', boost: '1.42', fuelPct: '100', avgSpeed: '104', tripKm: '1050', tripTime: '10:42', range: '640', ambientN: '-24', ambient: '-24', boostPeak: '1.42', badge: 'BMW M135i' };

/** The engine with its drawing looked at: drawn[id] = the last text a widget drew ({ s, w, opts }), said: the token as this check says it. */
async function stand(o) {
    const E = await engine(o), h = E.h, tr = h.text, drawn = {}, says = {};
    let who = null;
    h.text = Object.assign({}, tr, { drawText: (w, hh, s, opts) => { if (who) drawn[who.w.id] = { s, w: who.w, box: [w, hh], opts }; return tr.drawText(w, hh, s, opts); } });
    const update = h._update.bind(h), token = h._token.bind(h);
    h._update = (x, now, force) => { who = x; try { return update(x, now, force); } finally { who = null; } };
    h._token = (tok) => {
        if (says[tok] !== undefined) return says[tok];
        const v = token(tok);
        if (v === '--' && /^tyreT:/.test(tok)) return '38';
        if (v === '--' && /^tyreP:/.test(tok)) return '2.4';
        return v === '--' || v === '----' || v === '' ? (VALUES[tok] === undefined ? v : VALUES[tok]) : v;
    };
    /** Every text drawn again, whatever it was. */
    const redraw = async () => { Object.keys(drawn).forEach((k) => { delete drawn[k]; }); h.widgets.forEach((x) => { x.last = null; }); await clock.tick(2200); };
    return Object.assign(E, { tr, drawn, says, redraw });
}
const ink = (m) => { let n = 0; for (let i = 0; i < m.length; i++) n += m[i]; return n; };
/**
 * What the box takes of what d draws, as ink (255: one full pixel): v, over or under it, of the letter that loses most; h, at the text's ends.
 * Up to 200 of a letter is the soft last row of its tail, up to 300 the soft edge of the first and the last one: English words have it too.
 */
function lost(tr, d) {
    const [w, h] = d.box, o = d.opts, P = 40, up = (o.offsetY || 0);
    let v = 0;
    Array.from(new Set(d.s)).forEach((c) => {
        const at = { font: o.font, x: P };
        v = Math.max(v, ink(tr.mask(200, h + 2 * P, c, Object.assign({ offsetY: up + P }, at))) - ink(tr.mask(200, h, c, Object.assign({ offsetY: up }, at))));
    });
    const tall = Object.assign({}, o, { offsetY: up + P }), wide = Object.assign({}, tall, { x: (o.x || 0) + (o.align === 'right' ? -400 : o.align === 'center' ? 0 : 400) });
    return { v, h: ink(tr.mask(w + 800, h + 2 * P, d.s, wide)) - ink(tr.mask(w, h + 2 * P, d.s, tall)) };
}
/** The box round what d draws, on the screen: [x0, y0, x1, y1], or null for nothing. */
function inkBox(tr, d) {
    const [w, h] = d.box, m = tr.mask(w, h, d.s, d.opts);
    let x0 = w, y0 = h, x1 = -1, y1 = -1;
    for (let y = 0; y < h; y++) for (let x = 0; x < w; x++) if (m[y * w + x] >= 64) { x0 = Math.min(x0, x); x1 = Math.max(x1, x); y0 = Math.min(y0, y); y1 = Math.max(y1, y); }
    return x1 < 0 ? null : [d.w.x + x0, d.w.y + y0, d.w.x + x1, d.w.y + y1];
}
const latin = (s) => (s.match(/[A-Za-z][A-Za-z/-]*[0-9]*/g) || []).filter((q) => LATIN.indexOf(q) < 0 && !/^[PRNDSM]\d?$/.test(q));

(async () => {
    /* ---- 1, 2, 4: every text of every layout, whatever it can say ---- */
    i18n.forceLanguage('ru');
    let texts = 0;
    for (const name of THEMES) {
        const E = await stand({ values: { c_hudLayout: name, c_badge: 'M135i' } }), h = E.h, tr = E.tr;
        await clock.tick(400);
        const layout = JSON.parse(fs.readFileSync(path.join(DIR, name + '.json'), 'utf8'));
        const left = [], cut = [], small = [], off = [], none = [], fonts = {}, list = [], sizes = {};
        const shown = h._shownNow;
        h._shownNow = () => true;
        const look = (w) => {
            delete E.drawn[w.id];
            const x = { w, last: null, lastPaint: 0 }, blit = h._blitDiff, dress = h._groundOf;
            h._blitDiff = () => {};
            h.navShown = false;
            try { h._update(x, clock.now(), true); } finally { h._blitDiff = blit; h._groundOf = dress; }
            const d = E.drawn[w.id];
            if (!d || !d.s) return;
            texts++;
            const said = W.said(h, w.text);
            if (LIST) list.push(w.id + ': ' + d.s + '  [' + d.opts.font + ', ' + tr.measure(d.s, d.opts.font, w.spacing) + ' of ' + w.w + ']');
            const l = /mediaTitle|mediaArtist|badge/.test(w.text) ? [] : latin(d.s);
            if (l.length) left.push(w.id + ' «' + d.s + '»: ' + l.join(' '));
            if (!said) return;
            const px = tr.loadFont(d.opts.font).metrics.size, glyphs = tr.loadFont(d.opts.font).metrics.glyphs;
            const blank = Array.from(d.s).filter((c) => c !== ' ' && !glyphs[c]);
            if (blank.length) none.push(w.id + ' «' + d.s + '» in ' + d.opts.font + ': ' + blank.join(' '));
            const gone = lost(tr, d);
            if (tr.measure(d.s, d.opts.font, w.spacing) > w.w || gone.v > 200 || gone.h > 300) cut.push(J(gone) + ' ' + w.id + ' «' + d.s + '» in ' + d.opts.font + ', ' + tr.measure(d.s, d.opts.font, w.spacing) + ' of ' + w.w + ' px, ' + w.h + ' tall');
            if (px < 16) small.push(w.id + ' «' + d.s + '» ' + px);
            const base = (n) => tr.loadFont(n).metrics.baseline, H = tr.capHeight(w.font), C = tr.capHeight(d.opts.font);
            if (d.opts.offsetY !== base(w.font) - base(d.opts.font) || C > H + 1 || C < H - 4) off.push(w.id + ' «' + d.s + '»: capitals ' + C + ' for ' + H);
            fonts[d.opts.font] = true;
            if (/^t(FL|FR|RL|RR)_head$/.test(w.id)) sizes[d.opts.font] = true;
        };
        for (const w of layout.widgets) {
            if (w.type !== 'text') continue;
            const toks = (String(w.text).match(/\{\{([a-zA-Z0-9:]+)\}\}/g) || []).map((t) => t.slice(2, -2));
            const slot = toks.map((t) => /^slotHead[A-Z]?:(.+)$/.exec(t)).find((m) => m), said = toks.filter((t) => SAYS[t]);
            if (slot) {
                const was = h.slotSensor;
                sensors.LIST.forEach((sn) => { h.slotSensor = () => sn; look(w); });
                h.slotSensor = was;
            } else if (said.length) {
                const n = Math.max.apply(null, said.map((t) => SAYS[t].length));
                for (let i = 0; i < n; i++) { said.forEach((t) => { E.says[t] = SAYS[t][Math.min(i, SAYS[t].length - 1)]; }); look(w); }
                said.forEach((t) => { delete E.says[t]; });
            } else look(w);
        }
        h._shownNow = shown;
        if (LIST) console.log(name + '\n  ' + list.join('\n  '));
        ok(!left.length, '1 ' + name + ': no English word left', left.slice(0, 12).join('\n         '));
        ok(!cut.length, '2 ' + name + ': every word whole in its box', cut.slice(0, 12).join('\n         '));
        ok(!none.length, '2 ' + name + ': every sign is in the font', none.slice(0, 12).join('\n         '));
        ok(!small.length, '2 ' + name + ': no word under 16 px', small.slice(0, 12).join('\n         '));
        ok(!off.length, '4 ' + name + ': on the theme\'s baseline, about as tall as its own capitals', off.slice(0, 12).join('\n         '));
        if (name === 'track') ok(Object.keys(sizes).length === 1, '4 track: the four tyres in one size', J(Object.keys(sizes)));
        E.stop();
    }
    ok(texts > 700, 'the texts looked at: ' + texts);

    /* ---- 3: as the theme stands: nobody's way ---- */
    for (const name of THEMES) {
        const seen = {}, half = {};
        const box = (id) => JSON.parse(fs.readFileSync(path.join(DIR, name + '.json'), 'utf8')).widgets.find((w) => w.id === id);
        for (const lang of ['en', 'ru']) {
            i18n.forceLanguage(lang);
            const E = await stand({ values: { c_hudLayout: name, c_badge: 'M135i' } }), h = E.h;
            const S = seen[lang] = {};
            for (const st of ['plain', 'map', 'song', 'map and song']) {
                await E.media(/song/.test(st) ? 'A song' : null, 'Somebody');
                await E.map(/map/.test(st));
                await E.redraw();
                const up = Object.keys(E.drawn).map((id) => E.drawn[id]).filter((d) => d.s && Array.from(h.widgets.values()).some((x) => x.w === d.w));
                const boxes = up.map((d) => ({ id: d.w.id, s: d.s, b: inkBox(E.tr, d) })).filter((q) => q.b);
                boxes.forEach((a, i) => boxes.slice(i + 1).forEach((b) => {
                    if (a.b[0] <= b.b[2] && b.b[0] <= a.b[2] && a.b[1] <= b.b[3] && b.b[1] <= a.b[3]) S[st + ': ' + a.id + ' / ' + b.id] = '«' + a.s + '» and «' + b.s + '»';
                }));
                S['#' + st] = boxes.length;
                const A = (/map/.test(st) && box('alert_amber_map')) || box('alert_amber');        // M's box is another with the map up
                if (A) boxes.filter((q) => !/^alert_/.test(q.id)).forEach((q) => {
                    const w = E.drawn[q.id].w, b = q.b, x1 = A.x + A.w - 1, y1 = A.y + A.h - 1;
                    const out = b[0] > x1 || b[2] < A.x || b[1] > y1 || b[3] < A.y, whole = b[0] >= A.x && b[2] <= x1 && b[1] >= A.y && b[3] <= y1;
                    if (!out && !whole && [].concat(w.showWhen || []).indexOf('!alertUp') < 0) half[lang + ', ' + st + ': ' + q.id + ' «' + q.s + '»'] = true;
                });
            }
            E.stop();
        }
        const more = Object.keys(seen.ru).filter((k) => k[0] !== '#' && !seen.en[k]);
        ok(!Object.keys(half).length, '3 ' + name + ': no text half under a BMW warning', Object.keys(half).slice(0, 12).join('; '));
        ok(seen.ru['#plain'] === seen.en['#plain'] && !more.length, '3 ' + name + ': no word lies on another text', J([seen.en['#plain'], seen.ru['#plain']]) + ' ' + more.map((k) => k + ' ' + seen.ru[k]).join('; '));
    }

    /* ---- 5: what stays, and the page in English ---- */
    {
        i18n.forceLanguage('ru');
        const E = await stand({ values: { c_hudLayout: 'track' } }), h = E.h;
        h._driveMode('eco', null, 7); await E.redraw();
        ok(E.drawn.gear_mode.s === 'ECO PRO' && E.drawn.gear_mode.opts.font === 'head' && E.drawn.speed_hero_u.s === 'KM/H' && E.drawn.speed_head.s === 'ПЕРЕДАЧА' && E.drawn.tFL_head.s === 'ПЕРЕД СЛЕВА',
            '5 Track: ECO PRO and KM/H as they are, in the theme\'s own font, ПЕРЕДАЧА beside them', J([E.drawn.gear_mode.s, E.drawn.speed_hero_u.s, E.drawn.speed_head.s]));
        E.stop();
        const say = (tpl, says) => (W.said({ _token: (t) => says[t] }, tpl) || [])[0];
        const best = say('BEST  {{runBest}} S', { runBest: '5.21' }), head = say('{{mapHead}}', { mapHead: 'ARRIVE 18:42 · 1 H 23 MIN · 12 KM' });
        ok(best === 'ЛУЧШЕЕ  5.21 S' && head === 'ПРИБЫТИЕ 18:42 · 1 H 23 MIN · 12 KM' && W.said({ _token: () => '' }, 'S') === null, '5 the units of time and way stay as the theme has them: S, H, MIN, KM', J([best, head]));
        const run = async (off) => {
            const sent = [], on = W.on;
            if (off) W.on = () => false;
            const Q = await engine({ values: { c_hudLayout: 'track' }, sent: (c, m) => sent.push(Buffer.from(m).toString('base64')) });
            for (const t of ['gt3', 'vector', 'ribbon', 'm']) await Q.pick(t, 400);
            Q.stop(); W.on = on;
            return sent.join('\n').replace(/"seq":\d+/g, '');
        };
        i18n.forceLanguage('en');
        const at = clock.now();
        const a = await run(false); clock.at(at); const b = await run(true);
        i18n.forceLanguage('ru'); clock.at(at); const c = await run(false);
        ok(a.length > 1e5 && a === b && a !== c, '5 the page in English: the same bytes as without the words (in Russian others)', J([a.length, b.length, c.length]));
    }

    /* ---- 6: an author's words, the HUD, the language changed while it shows ---- */
    {
        i18n.forceLanguage('ru');
        const E = await stand({ values: { c_hudLayout: 'track' } }), h = E.h;
        await E.redraw();
        const first = E.drawn.fuel_head.s;
        fs.writeFileSync(path.join(E.dir, 'layouts', 'track.json'), fs.readFileSync(path.join(DIR, 'track.json')));
        h._rebuild(); await clock.tick(400);
        const his = [E.drawn.fuel_head.s, E.drawn.fuel_head.opts.font];
        fs.unlinkSync(path.join(E.dir, 'layouts', 'track.json'));
        h._rebuild(); await clock.tick(400);
        ok(first === 'ТОПЛИВО' && his[0] === 'FUEL' && his[1] === 'head' && E.drawn.fuel_head.s === 'ТОПЛИВО', '6 a layout of the data folder keeps its author\'s words', J([first, his, E.drawn.fuel_head.s]));
        let builds = 0;
        const inner = h._rebuildInner;
        h._rebuildInner = function () { builds++; return inner.apply(this, arguments); };
        i18n.forceLanguage('en'); await clock.tick(1500);
        const en = [E.drawn.fuel_head.s, E.drawn.fuel_head.opts.font];
        i18n.forceLanguage('ru'); await clock.tick(1500);
        ok(J(en) === J(['FUEL', 'head']) && E.drawn.fuel_head.s === 'ТОПЛИВО' && builds === 0, '6 the language changed while the theme shows: its words with it, nothing built again', J([en, E.drawn.fuel_head.s, builds]));
        E.stop();
        const U = await stand({ hud: true, values: { h_hudLayout: 'daily' } });
        await U.redraw();
        ok(!Object.keys(U.drawn).some((id) => /[А-Я]/.test(U.drawn[id].s)) && !W.on(U.h), '6 the HUD: as it was', J(Object.keys(U.drawn).map((id) => U.drawn[id].s)));
        U.stop();
    }

    /* ---- 7: «Цвет по режиму» ---- */
    {
        const item = APP_JSON.settings.find((s) => s.key === 'c_modeLook') || {}, at = APP_JSON.settings.findIndex((s) => s.key === 'c_byMode');
        ok(item.type === 'bool' && item.default === true && APP_JSON.settings[at + 1] === item && !APP_JSON.settings.some((s) => s.key === 'h_modeLook'), '7 c_modeLook: on by default, right after c_byMode, the cluster\'s alone', J(item));
        ok(APP_JSON.shared.indexOf('hud_words.js') >= 0, '7 the package has hud_words.js');
        const E = await stand({ values: { c_hudLayout: 'track' } }), h = E.h;
        h._driveMode('sport', null, 1); await clock.tick(200);
        let builds = 0;
        const inner = h._rebuildInner;
        h._rebuildInner = function () { builds++; return inner.apply(this, arguments); };
        const own = J(HudApp.THEMES ? HudApp.THEMES.track.accent : null), red = J(h.theme.head), look = [h.modeLook];
        E.store.set('c_modeLook', false); look.push(h.modeLook); const plain = J(h.theme.head);          // at once: no tick between
        E.store.set('c_modeLook', true); look.push(h.modeLook); const back = J(h.theme.head);
        ok(J(look) === J(['sport', null, 'sport']) && red !== plain && back === red && builds === 0, '7 off in SPORT: the theme\'s own colours at once; on again: the mode\'s; nothing built again', J([look, red, plain, back, builds, own]));
        E.stop();
    }

    ok(!clock.thrown.length, 'nothing thrown', clock.thrown.slice(0, 3).join('\n'));
    console.log('words_check: ' + good + ' ok, ' + bad + ' failed');
    process.exit(bad ? 1 : 0);
})().catch((e) => { console.log('FAIL ' + (e && e.stack || e)); process.exit(1); });
