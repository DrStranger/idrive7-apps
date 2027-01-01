'use strict';
/**
 * page_dash.js - «Свои приборы», the dashboards the owner drew on his own server's site, on the page in the car (Cat Clusters 0.40.0).
 * What they are worth and when they are drawn is user_dash.js's (p.dash), the server's answers dash_job.js's (p.dashJob); main.js puts
 * both on the page before start(), either may be null. page.js loads this file with care: without it the gallery is 0.39's.
 *
 *   start(p)                       listens to both, and gives the kit's list of all settings his names; opened(p): the screen came up, the job may ask
 *   isOwn(id), any(p), good(p)     an own dashboard's id; there are some; the ids the arrows may go to (good ones, by name)
 *   title(p, id)                   its name; picture(p, cv, id, size, x, y, w, h): its own little picture, false while there is none
 *   head(p, cv, v)                 the gallery's tabs «Готовые» | «Свои», only when there are some; -> the x the title may reach
 *   entry(p, cv)                   without any: the quiet «Свои приборы ›» in the gallery's corner, the one way to learn of them
 *   gallery(p, cv, v, e, cur)      the tab «Свои»: a card each (name, what is with it), the server's last word, «Проверить сейчас»
 *   fault(p), trial(p), news(p)    the main screen's lines (page_status.js phrase()), or null
 *   VIEWS.ownTrial                 «Проба: 60 секунд»: what is up now, «Вернуть»; afterwards what came of it
 *   VIEWS.ownAbout                 what own dashboards are and where they are drawn
 *
 * The words on a card are short («не подошла»), the reason is on the next line and in the question a press opens. Nothing here decides
 * whether a dashboard may be shown: it asks user_dash.js and says what that answered. Plain Node 8 (the car's 8.16.2).
 */
const Steady = require('./steady');
const zlib = require('zlib');
const PT = require('./page_text');
const S = require('./page_style');
const rec = require('./kit/record');

const L = PT.L, C = S.C, SZ = S.SZ;
const X = S.X, X1 = S.X1, BW = S.BW;
const ID = /^u_[a-z0-9]{6}$/;
const BTN_Y = 484;                                     // the buttons' row, as «Сервер»'s
const SAY_MS = 8000;                                   // how long an answer to a press stands

const isOwn = (id) => typeof id === 'string' && ID.test(id);
function oops(p, what, e) {
    const seen = p._dashOops || (p._dashOops = {});
    if (seen[what]) return;
    seen[what] = true;
    try { p.ctx.log.warn('page: own dashboards ' + what + ': ' + (e && e.message || e)); } catch (x) { /* no log */ }
}
function ask(p, name, dflt) {
    const d = p.dash;
    if (!d || typeof d[name] !== 'function') return dflt;
    try { const v = d[name].apply(d, Array.prototype.slice.call(arguments, 3)); return v === undefined ? dflt : v; } catch (e) { oops(p, name, e); return dflt; }
}
const viewOf = (p) => ask(p, 'view', null);
const itemsOf = (p) => { const v = viewOf(p); return v ? v.items : []; };
const itemOf = (p, id) => itemsOf(p).find((x) => x.id === id) || null;
const any = (p) => itemsOf(p).length > 0;
const good = (p) => itemsOf(p).filter((x) => x.state === 'good').map((x) => x.id);
const title = (p, id) => ask(p, 'title', '', id) || L('Your own');

/* ---------------- why, in words ---------------- */
const NEED = ['v', 'need', 'format'];
const WHY = {
    json: 'the file can\'t be read', check: 'the file did not pass the check', checker: 'the file did not pass the check',
    link: 'the cluster went dark', died: 'the app restarted', 'throw': 'it did not open', draw: 'the cluster could not draw it',
    layers: 'many parts', elements: 'many parts', texts: 'many texts', fonts: 'many fonts', area: 'much of it is filled', big: 'much of it is filled',
    shader: 'complex shapes', moving: 'much moves in it', flow: 'many large numbers', pixels: 'large pictures', bytes: 'a large file',
};
const HEAVY = ['layers', 'elements', 'texts', 'fonts', 'area', 'big', 'shader', 'moving', 'flow', 'pixels', 'bytes'];
/** One line for a refusal: «не подошла: …», «слишком тяжёлая: …», «Нужна новая версия Cat Clusters». */
function whyText(code) {
    if (NEED.indexOf(code) >= 0) return L('A newer Cat Clusters is needed');
    const why = L(WHY[code] || WHY.check);
    return HEAVY.indexOf(code) >= 0 ? L('too heavy: {0}', why) : L('did not fit: {0}', why);
}
/** The same after a colon of its own: «Track вместо «Ночная»: погасли приборы». */
const reason = (code) => (HEAVY.indexOf(code) >= 0 || NEED.indexOf(code) >= 0 ? whyText(code).replace(/^./, (c) => c.toLowerCase()) : L(WHY[code] || WHY.check));
const AWAY = {
    moving: 'Stop to show it for the first time', notP: 'Put the lever in P to show it for the first time',
    held: 'Another app has the cluster now', notready: 'The cluster is not ready yet: try in a minute', full: 'No room in the car',
};

/* ---------------- the little pictures: the document's own PNG ---------------- */
const BASE = 0x4f440000;                                // our image ids ('OD' + n), clear of previews.js's
const PX_MAX = 640 * 240, RAW_MAX = PX_MAX * 4 + 240;
const PIECE = 1024;                                      // packed bytes at a time: a megabyte at most comes out of them
const SIZES = { small: [224, 84], big: [507, 190] };
const pics = new Map();                                 // sum:size -> { id, w, h } | null (none, or not one we read) | 'wait'
let free = 0;

/** An 8-bit PNG without interlace -> its RGBA rows, through cb(null | { w, h, px }). The picture comes from a file: every length is checked,
 *  and the unpacking stops at the size the picture says. */
function decode(b, cb) {
    let done = false;
    const end = (v) => { if (!done) { done = true; cb(v); } };
    try {
        if (b.length < 45 || b.readUInt32BE(0) !== 0x89504e47 || b.readUInt32BE(4) !== 0x0d0a1a0a) return end(null);
        let w = 0, h = 0, type = -1, pal = null, alpha = null;
        const parts = [];
        for (let at = 8; at + 12 <= b.length;) {
            const n = b.readUInt32BE(at), name = b.toString('latin1', at + 4, at + 8), d = b.slice(at + 8, at + 8 + n);
            if (d.length !== n) return end(null);
            if (name === 'IHDR') {
                if (n !== 13) return end(null);
                w = d.readUInt32BE(0); h = d.readUInt32BE(4); type = d[9];
                if (!w || !h || w * h > PX_MAX || d[8] !== 8 || d[12] !== 0 || [0, 2, 3, 4, 6].indexOf(type) < 0) return end(null);
            } else if (name === 'PLTE') pal = d; else if (name === 'tRNS') alpha = d; else if (name === 'IDAT') parts.push(d); else if (name === 'IEND') break;
            at += 12 + n;
        }
        const ch = { 0: 1, 2: 3, 3: 1, 4: 2, 6: 4 }[type], want = ch ? (w * ch + 1) * h : 0;
        if (!want || want > RAW_MAX || !parts.length || (type === 3 && !pal)) return end(null);
        const z = zlib.createInflate(), got = [];
        let n = 0;
        z.on('error', () => end(null));
        z.on('data', (c) => { n += c.length; if (n <= want) got.push(c); });
        z.on('end', () => { try { end(n === want ? { w, h, px: rgba(Buffer.concat(got), w, h, type, ch, pal, alpha) } : null); } catch (e) { end(null); } });
        // a little at a time, and no more once there is too much of it. Node 8 dies when a stream that is still unpacking is closed (its next
        // step asks a handle that is gone, in a callback nobody can guard), so it is closed only between two pieces, when it rests
        const all = Buffer.concat(parts);
        const feed = (at) => {
            if (done) return;
            if (n > want) { end(null); z.close(); } else if (at >= all.length) z.end(); else z.write(all.slice(at, at + PIECE), () => feed(at + PIECE));
        };
        feed(0);
    } catch (e) { end(null); }
    return undefined;
}
/** The unpacked rows, each after its filter's number, as RGBA. */
function rgba(raw, w, h, type, ch, pal, alpha) {
    const row = w * ch, out = Buffer.alloc(w * h * 4), cur = Buffer.alloc(row);
    let prev = Buffer.alloc(row);
    for (let y = 0; y < h; y++) {
        const f = raw[y * (row + 1)], at = y * (row + 1) + 1;
        for (let i = 0; i < row; i++) {
            const a = i >= ch ? cur[i - ch] : 0, b = prev[i], c = i >= ch ? prev[i - ch] : 0;
            let add = 0;
            if (f === 1) add = a; else if (f === 2) add = b; else if (f === 3) add = (a + b) >> 1; else if (f === 4) {
                const p = a + b - c, pa = Math.abs(p - a), pb = Math.abs(p - b), pc = Math.abs(p - c);
                add = pa <= pb && pa <= pc ? a : pb <= pc ? b : c;
            }
            cur[i] = (raw[at + i] + add) & 255;
        }
        for (let x = 0; x < w; x++) {
            const i = x * ch, o = (y * w + x) * 4;
            if (type === 3) { const k = cur[i]; out[o] = pal[k * 3] || 0; out[o + 1] = pal[k * 3 + 1] || 0; out[o + 2] = pal[k * 3 + 2] || 0; out[o + 3] = alpha && k < alpha.length ? alpha[k] : 255; } else {
                const grey = type === 0 || type === 4;
                out[o] = cur[i]; out[o + 1] = grey ? cur[i] : cur[i + 1]; out[o + 2] = grey ? cur[i] : cur[i + 2];
                out[o + 3] = type === 6 ? cur[i + 3] : type === 4 ? cur[i + 1] : 255;
            }
        }
        cur.copy(prev);
    }
    return out;
}
/** Scaled to tw x th over black (the renderer itself takes the nearest pixel): the average of what a pixel covers, or between four. */
function scaled(p, tw, th) {
    const out = Buffer.alloc(tw * th * 4), sx = p.w / tw, sy = p.h / th;
    for (let y = 0; y < th; y++) {
        for (let x = 0; x < tw; x++) {
            let r = 0, g = 0, b = 0, n = 0;
            const add = (px, py, k) => {
                const o = (Math.min(p.h - 1, Math.max(0, py)) * p.w + Math.min(p.w - 1, Math.max(0, px))) * 4, a = p.px[o + 3] / 255 * k;
                r += p.px[o] * a; g += p.px[o + 1] * a; b += p.px[o + 2] * a; n += k;
            };
            if (sx > 1) {
                for (let j = Math.floor(y * sy); j < Math.max(Math.floor(y * sy) + 1, Math.floor((y + 1) * sy)); j++) for (let i = Math.floor(x * sx); i < Math.max(Math.floor(x * sx) + 1, Math.floor((x + 1) * sx)); i++) add(i, j, 1);
            } else {
                const fx = (x + 0.5) * sx - 0.5, fy = (y + 0.5) * sy - 0.5, ix = Math.floor(fx), iy = Math.floor(fy), u = fx - ix, w = fy - iy;
                add(ix, iy, (1 - u) * (1 - w)); add(ix + 1, iy, u * (1 - w)); add(ix, iy + 1, (1 - u) * w); add(ix + 1, iy + 1, u * w);
            }
            const o = (y * tw + x) * 4;
            out[o] = r / n; out[o + 1] = g / n; out[o + 2] = b / n; out[o + 3] = 255;
        }
    }
    return out;
}
/** Picture `size` of dashboard id: { id, w, h }, or null (none, or not unpacked yet: the page is drawn again then). */
function thumb(p, id, size) {
    const sum = ask(p, 'sum', null, id), key = sum + ':' + size, known = pics.get(key);
    if (!sum) return null;
    if (known !== undefined) return known === 'wait' ? null : known;
    pics.set(key, 'wait');
    const file = ask(p, 'picture', null, id), to = SIZES[size] || SIZES.small;
    if (!file || !file.png) { pics.set(key, null); return null; }
    decode(file.png, (px) => {
        let out = null;
        try {
            if (px) {
                // at most 48 of them: the oldest gives its place (a version that is gone, or the first to be made again)
                const old = pics.size > 48 ? Array.from(pics.keys()).find((k) => pics.get(k) && pics.get(k) !== 'wait') : null, slot = old ? pics.get(old).id : BASE + free++;
                if (old) pics.delete(old);
                rec.setImage(slot, to[0], to[1], scaled(px, to[0], to[1]));
                out = { id: slot, w: to[0], h: to[1] };
            }
        } catch (e) { oops(p, 'a picture', e); out = null; }
        pics.set(key, out);
        p.kick();
    });
    const now = pics.get(key);
    return now === 'wait' ? null : now;
}
/** The picture in its place, or «Свои» on black: its name stands under it everywhere. */
function picture(p, cv, id, size, x, y, w, h) {
    const t = thumb(p, id, size === 'big' ? 'big' : 'small');
    if (t) cv.image(t.id, x, y, w, h);
    else p.tx(cv, L('Your own'), x + w / 2, y + h / 2 + 8, size === 'big' ? SZ.name : SZ.note, C.dim, { align: 'center', font: 'bold', maxW: w - 16 });
}

/* ---------------- the server's last word ---------------- */
function when(p, ms) { try { return require('./when').when(p, ms) || ''; } catch (e) { return ''; } }
/** { text, warn, ready, busy }. What was heard before stays said: «проверено …». */
function serverLine(p) {
    let v = null;
    try { v = p.dashJob ? p.dashJob.view() : null; } catch (e) { oops(p, 'the job', e); }
    if (!v) return { text: L('The connection to the server did not start'), warn: true, ready: false, busy: false };
    const at = v.at ? when(p, v.at) : '', tail = at ? ' · ' + L('checked {0}', at) : '';
    const say = (text, warn) => ({ text: text + tail, warn: !!warn, ready: v.ready, busy: v.busy });
    if (!v.host) return say(L('No server is set'), true);
    if (!v.ready) return say(L('The server has not accepted the car yet'), true);
    if (v.busy) return { text: L('Checking…'), warn: false, ready: true, busy: true };
    if (v.why === 'net') return say(L('The server does not answer'), true);
    if (v.why === 'refused') return say(L('The server did not accept the car'), true);
    if (v.why === 'old') return say(L('The server is older: it has no dashboards yet'), true);
    if (v.why === 'bad' || v.why === 'later') return say(L('The server can\'t give them now: the car asks again by itself'), false);
    return { text: at ? L('checked {0}', at) : L('not checked yet'), warn: false, ready: true, busy: false };
}
function checkNow(p) { try { if (p.dashJob) p.dashJob.kick('now'); } catch (e) { oops(p, 'the job', e); } p.kick(); }
function opened(p) { try { if (p.dashJob) p.dashJob.kick('page'); } catch (e) { oops(p, 'the job', e); } }
function start(p) {
    [p.dash, p.dashJob].forEach((x) => { try { if (x && x.onChange) x.onChange(() => p.kick()); } catch (e) { oops(p, 'onChange', e); } });
    // «Все настройки списком» is the kit's and knows no value but app.json's: it would show the id where his dashboard's name belongs
    const st = p.dash && p.ctx.settings, was = st && st.display;
    if (typeof was === 'function') st.display = function (key) { const v = this.get ? this.get(key) : null; return isOwn(v) ? title(p, v) : was.apply(this, arguments); };
}
/** The line and its button at the bottom of «Свои» and «Свои приборы». */
function serverRow(p, cv, x, w, text, warn) {
    const s = serverLine(p), full = (viewOf(p) || {}).full;
    const bw = 300, bx = x + w - bw;
    if (s.ready) p.button(cv, bx, BTN_Y, bw, 64, L('Check now'), () => checkNow(p), 'own:check', { disabled: s.busy });
    else p.button(cv, bx, BTN_Y, bw, 64, L('Server') + ' ›', () => p.open({ v: 'server' }), 'own:server');
    if (text) p.note(cv, x, BTN_Y + 28, text, w - bw - 32, { lines: 2, color: warn ? C.amber : C.text });
    else if (full) p.note(cv, x, BTN_Y + 28, L('No room in the car: a new one was not saved') + (s.text ? '\n' + s.text : ''), w - bw - 32, { lines: 2, color: C.amber });
    else p.note(cv, x, BTN_Y + 40, s.text, w - bw - 32, { lines: 2, color: s.warn ? C.amber : C.dim });
}

/* ---------------- the gallery ---------------- */
function head(p, cv, v) {
    if (!any(p)) { v.tab = 'ready'; return X1; }
    const items = [{ text: L('Ready-made'), on: v.tab !== 'own', run: () => { v.tab = 'ready'; p.kick(); }, key: 'tab:ready' },
        { text: L('Your own'), on: v.tab === 'own', run: () => { v.tab = 'own'; p.kick(); }, key: 'tab:own' }];
    const x = X1 - 340;
    S.seg(p, cv, x, 50, items, { minW: 170 });
    return x - 24;
}
function entry(p, cv) {
    if (!p.dash) return;
    const t = L('Your own dashboards'), w = Math.ceil(cv.textWidth(t, SZ.note, { font: 'bold', literal: true })) + 68, x = X1 - w;
    cv.strokeRoundRect(x, 50, w, 52, 26, 1, C.edge);
    p.tx(cv, t, x + 24, 84, SZ.note, C.off, { font: 'bold', maxW: w - 60 });
    S.chevronSmall(cv, x + w - 26, 76, C.dim);
    cv.target(x, 50, w, 52, () => p.open({ v: 'ownAbout' }), 'own:about', 26);
}
/** The two small lines of a card: [[text, colour]]. */
function linesOf(x, trial) {
    if (trial) return [[L('the trial is running'), C.blueHi]];
    if (x.state === 'new') return [[L('new'), C.blueHi], [L('press for a trial'), C.dim]];
    if (x.state === 'refused') return [[whyText(x.code).replace(/ (Cat Clusters)$/, '\n$1'), C.amber]];
    if (x.newer === 'new') return [[L('a newer one waits for a stop'), C.dim]];
    if (x.newer === 'refused') return [[L('the newer one did not fit'), C.amber]];
    return [];
}
function gallery(p, cv, v, e, cur) {
    const d = viewOf(p), items = d.items.slice(0, 12), cols = items.length > 10 ? 6 : 5;
    if (p.seen) ask(p, 'seen');
    const cw = cols > 5 ? 248 : 300, x0 = 16 + (1568 - (cols * (cw + 16) - 16)) / 2;
    items.forEach((it, i) => {
        const x = x0 + (i % cols) * (cw + 16), y = 110 + Math.floor(i / cols) * 184, ch = 174, sel = it.id === cur;
        S.card(cv, x, y, cw, ch, sel);
        p.picture(cv, e, it.id, 'small', x + (cw - 224) / 2, y + 8, 224, 84);
        p.tx(cv, it.name || L('Your own'), x + cw / 2, y + 118, 22, sel ? '#ffffff' : C.text, { align: 'center', font: 'bold', maxW: cw - (sel ? 56 : 20) });
        if (sel) S.check(cv, x + cw - 22, y + 108, C.blueHi);
        const lines = [];
        linesOf(it, !!d.trial && d.trial.id === it.id).forEach((l) => p.wrap(cv, l[0], 20, cw - 20).forEach((t) => lines.push([t, l[1]])));
        lines.slice(0, 2).forEach((l, k) => p.tx(cv, l[0], x + cw / 2, y + 142 + k * 23, 20, l[1], { align: 'center', maxW: cw - 16 }));
        cv.target(x, y, cw, ch, () => press(p, v, e, it.id, cur), 'own:' + it.id, 16);
    });
    const say = v.say && Steady.now() - v.say.at < SAY_MS ? v.say : null;
    serverRow(p, cv, 16, 1568, say ? say.text : null, !!say);
}
/** v.tell: a view with no line of its own for it (page_simple.js) says it its way. */
const sayIn = (p, v, text) => { if (v.tell) v.tell(text); else v.say = { text, at: Steady.now() }; p.kick(); };

/** What its row on the simple page says of it beside «now»: [text, colour], or null. */
function wordOf(p, id) {
    const it = itemOf(p, id), t = (viewOf(p) || {}).trial;
    if (t && t.id === id) return [cap(L('the trial is running')), C.blueHi];
    if (!it) return null;
    if (it.state === 'new') return [L('Press: its trial comes first'), C.dim];
    if (it.state === 'refused') return [cap(whyText(it.code)), C.amber];
    return it.newer ? [cap(linesOf(it)[0][0]), it.newer === 'refused' ? C.amber : C.dim] : null;
}
/** A card pressed: shown, tried for the first time, or why not. (v.key: where it goes, as page.js chooseLayout() has it; more: a line for its question, page_simple.js.) */
function press(p, v, e, id, cur, more) {
    const it = itemOf(p, id), t = (viewOf(p) || {}).trial;
    if (!it) return;
    if (t && t.id === id) { p.open({ v: 'ownTrial', id, key: v.key, at: Steady.now() }); return; }
    if (it.state === 'refused' || (it.newer === 'refused' && cur === id)) { refused(p, v, e, it, more); return; }
    const stops = it.state === 'new' || (it.newer === 'new' && (!it.waits || cur === id)) ? ends(p) : [];      // only what begins a trial
    if (stops.length && e.hud.ownAway() === null) { p.ask({ title: it.name, lines: stops.concat(more || []), yes: L('Start the trial'), no: L('Cancel'), run: () => go(p, v, e, id, false) }); return; }
    go(p, v, e, id, false);
}
/** A layout of the HUD is on trial: this one would end it (page_guard.js). */
const ends = (p) => (p.guardPage ? p.guardPage.ends(p, 'panel') : []);
function refused(p, v, e, it, more) {
    if (ask(p, 'canRetry', false, it.id) !== true) { sayIn(p, v, '«' + it.name + '» — ' + whyText(it.code)); return; }
    p.ask({
        title: it.name, lines: [cap(whyText(it.code)) + '.', L('It may not be to blame. The trial lasts 60 seconds, parked.')].concat(ends(p), more || []),
        yes: L('Try once more'), no: L('Cancel'), run: () => go(p, v, e, it.id, true),
    });
}
const cap = (s) => s.charAt(0).toUpperCase() + s.slice(1);
/** To user_dash.js, and on by its answer. v: the gallery's (or the trial's) view, whose line says why not. */
function go(p, v, e, id, again) {
    p._takeScreen(e, id, () => {
        let key = v.key || 'hudLayout';
        if (p.uncal(e) && key === 'hudLayout') key = p.lookKey(e);
        const to = typeof key === 'function' ? key() : key;
        if (to === null) return;
        const r = ask(p, again ? 'again' : 'choose', { why: 'none' }, ...(again ? [id, to] : [to, id]));
        if (r.ok && r.trial) {
            if (v.v === 'ownTrial') { v.at = Steady.now(); v.id = id; } else p.open({ v: 'ownTrial', id, key, at: Steady.now() });
        } else if (r.ok) { if (v.v === 'gallery') p.back(); } else if (r.why === 'refused') sayIn(p, v, '«' + title(p, id) + '» — ' + whyText(r.code));
        else sayIn(p, v, L(AWAY[r.why] || AWAY.notready));
        p.kick();
    });
}

/* ---------------- the trial ---------------- */
const secs = (t) => Math.max(1, Math.ceil(t.left / 1000));
/** Out of the trial's view, and out of the gallery under it. */
function leave(p, all) {
    p.back();
    if (all && p.top().v === 'gallery') p.back();
}
const ownTrial = {
    title: () => L('Trial: 60 seconds'),
    draw(p, cv, v) {
        const d = viewOf(p) || {}, t = d.trial, e = p.E.cluster;
        if (t) { v.id = t.id; v.at = v.at || Steady.now(); }
        const id = v.id, last = !t && d.last && d.last.id === id && d.last.at >= (v.at || 0) ? d.last : null;
        const name = t ? t.name : last ? last.name : title(p, id);
        const pw = 507, x = X + pw + 40, w = X1 - x;
        p.picture(cv, e, id, 'big', X, 64, pw, 190);
        p.tx(cv, name, x, 92, SZ.name, '#ffffff', { font: 'bold', maxW: w });
        if (t) {
            p.tx(cv, L('{0} s left', secs(t)), x, 156, 48, C.blueHi, { font: 'bold', maxW: w });
            let y = p.note(cv, x, 200, t.dark ? L('The cluster does not show the dashboard now: the seconds stand') : t.over ? L('The demo drive is over, the dashboard stays on the cluster') : t.demo ? L('A demo drive runs on the cluster, with a yellow and a red BMW warning in it') : L('The cluster shows the car\'s own data'), w, { lines: 3, color: C.text });
            y = Math.max(y, 290) + 16;
            y = p.note(cv, X, y, L('Look from the driver\'s seat: is the speed seen well, are the edges cut off?'), BW, { lines: 2 });
            p.note(cv, X, y + 6, t.redrawn ? L('The app draws this dashboard otherwise now, so it is tried again. Stay in P: without a fault in 60 seconds it stays.') : t.auto ? L('This is a newer version of the dashboard you chose. Stay in P: without a fault in 60 seconds it stays.') : L('Stay parked, with the lever in P: without a fault in 60 seconds the dashboard stays.'), BW, { lines: 3 });
            const bw = (BW - 24) / 2;
            p.button(cv, X, BTN_Y, bw, 64, L('Put back'), () => { ask(p, 'back'); leave(p, false); }, 'trial:back', { primary: true });
            return;
        }
        if (p.seen) ask(p, 'seen');
        const bad = !!(last && last.code), retry = (bad || !last) && ask(p, 'canRetry', false, id) === true;
        const head1 = !last ? (e && e.hud && ['moving', 'notP'].indexOf(e.hud.ownAway()) >= 0 ? L('The trial was interrupted: the lever is not in P') : L('The trial was interrupted')) : bad ? cap(whyText(last.code)) : L('The trial is passed: the dashboard is yours');
        let y = 140;
        p.wrap(cv, head1, SZ.name, w, 'bold').slice(0, 2).forEach((s) => { p.tx(cv, s, x, y, SZ.name, bad ? C.amber : last ? C.green : C.text, { font: 'bold', maxW: w }); y += 36; });
        if (last && !bad && last.drive) p.note(cv, x, y, L('The demo drive is over, the dashboard stays on the cluster'), w, { lines: 2 });
        const more = !last ? L('Nothing changed: the dashboard waits in «{0}».', L('Your own')) : bad ? L('What was on the cluster before is back.') : L('Now it may be chosen while driving and for each drive mode.');
        p.note(cv, X, 306, more, BW, { lines: 2 });
        const say = v.say && Steady.now() - v.say.at < SAY_MS ? v.say : null;
        if (say) p.note(cv, X, 400, say.text, BW, { lines: 2, color: C.amber });
        const bw = (BW - 24) / 2;
        if (retry) p.button(cv, X, BTN_Y, bw, 64, L('Try once more'), () => go(p, v, e, id, bad), 'trial:again', { primary: true });
        p.button(cv, retry ? X + bw + 24 : X, BTN_Y, bw, 64, L('Done'), () => leave(p, !bad && !!last), 'trial:done', { primary: !retry });
    },
};

const ownAbout = {
    title: () => L('Your own dashboards'),
    draw(p, cv) {
        const steps = [
            [L('Draw them on your server\'s site'), L('In a computer\'s or a phone\'s browser: «{0}». Take a ready one or begin with an empty screen.', L('Dashboards'))],
            [L('Press «{0}» there', L('Send to the car')), L('The car takes them when it is online. They come here, to the tab «{0}».', L('Your own'))],
            [L('Show them, parked'), L('The first time is a trial of 60 seconds. If something is wrong, what was there before comes back by itself.')],
        ];
        let y = 64;
        steps.forEach((s, i) => {
            S.card(cv, X, y, BW, 124, false);
            cv.circle(X + 44, y + 62, 24, S.alpha(C.blue, 0.35));
            p.tx(cv, String(i + 1), X + 44, y + 72, SZ.name, '#ffffff', { font: 'bold', align: 'center', maxW: 40 });
            p.tx(cv, s[0], X + 92, y + 52, SZ.head, '#ffffff', { font: 'bold', maxW: BW - 120 });
            p.note(cv, X + 92, y + 88, s[1], BW - 120, { lines: 2 });
            y += 136;
        });
        serverRow(p, cv, X, BW, null, false);
    },
};

/* ---------------- the main screen's lines ---------------- */
/** To his own ones; id: the one it is about. */
const toOwn = (p, id) => () => p.openLooks(p.E.cluster, id, true);
/** One of them is chosen and can't be up: the car sends no speed, or its file was refused; or a trial failed while nobody looked. */
function fault(p) {
    const e = p.E.cluster, h = e && e.hud, d = viewOf(p);
    if (!h || !d || d.trial) return null;
    if (h.ownBlind === true) return { tone: 'fault', text: L('The car sends no speed: BMW\'s own cluster shows') };
    const id = typeof h.ownWanted === 'function' ? h.ownWanted() : null;
    if (id && ask(p, 'has', false, id) !== true && h.activeName && h.activeName !== 'off' && h.activeName !== id) {
        const it = itemOf(p, id), up = p.themeName(e, h.activeName);
        // 0.45.1: a good one that this version of the app draws otherwise: its trial comes by itself at the next stop (user_dash.js _aged)
        if (it && !it.code && it.state === 'new') return { tone: 'task', text: it.waits ? L('{0} instead of {1}: press it in P for a trial', up, title(p, id)) : L('{0} instead of {1}: its trial begins by itself in P', up, title(p, id)), run: toOwn(p, id), key: 'own:again' };
        return { tone: 'fault', text: it && it.code ? L('{0} instead of {1}: {2}', up, title(p, id), reason(it.code)) : L('{0} instead of {1}: the theme did not open', up, title(p, id)), run: toOwn(p, id), key: 'own:bad' };
    }
    if (d.last && d.last.code && !d.last.seen) return { tone: 'fault', text: L('The trial of {0}: {1}', d.last.name, whyText(d.last.code)), run: toOwn(p, d.last.id), key: 'own:bad' };
    return null;
}
function trial(p) {
    const t = (viewOf(p) || {}).trial;
    return t ? { tone: 'demo', text: L('Trial of {0} · {1} s left', t.name, secs(t)), run: () => p.open({ v: 'ownTrial', id: t.id, key: t.key ? p.trialKey(p.E.cluster, t.key, t.id) : p.holdKey(p.E.cluster, t.id), at: Steady.now() }), key: 'own:trial' } : null;
}
function news(p) {
    const d = viewOf(p);
    return d && d.news ? { tone: 'news', text: L('New dashboard: {0}', d.news), run: toOwn(p, (d.items.find((x) => x.state === 'new' && x.name === d.news) || d.items.find((x) => x.name === d.news) || {}).id), key: 'own:news' } : null;
}
/** The names as they came: Latin letters may stay in them (tools/page_check.js). */
const raw = (p) => itemsOf(p).map((x) => x.name);

module.exports = { VIEWS: { ownTrial, ownAbout }, start, opened, isOwn, any, good, title, item: itemOf, ids: (p) => itemsOf(p).map((x) => x.id), press, wordOf, seen: (p) => ask(p, 'seen'), picture, head, entry, gallery, fault, trial, news, raw, whyText, decode, scaled, serverLine };
