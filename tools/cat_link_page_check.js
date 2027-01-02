#!/usr/bin/env node
'use strict';
/**
 * cat_link_page_check.js - the page of Cat Link in every state it can be in (tools/lib/cat_link_states.js), drawn by the kit's own display (tools/lib/cat_link_stand.js).
 *
 *   node tools/cat_link_page_check.js [--png=<folder>] [--lang=en] [-v]      --png: every state as a picture, 1920 x 720
 *   node tools/cat_link_page_check.js --mutants              the page made worse in turn: the check must see it
 *
 *   words      in both languages: nothing cut, nothing under 20 px, every letter in the font, nothing over anything else, no words of ours for programmers, «вы»
 *   places     every place to press is 52 px high at least, on the page, over no other
 *   road       while driving no address, no code, and nothing that needs a hand for longer
 *   delete     where trips wait, the page says not to remove the app; where cameras are silent, it says so in the first line
 *   knob       the controller alone reaches every row of every view, goes into a card and out of it, answers every question
 *   presses    each button does its one thing; a wish that needs a standing car is refused on the move even if the finger was faster
 *   everything every state that the word, the flash, the store and the server make together (--pages=20000 --seed=1), against an oracle: no sentence untrue, none against another
 *   soft       without the kit's own drawing the same page as a picture, and the bar's buttons
 */
const fs = require('fs');
const os = require('os');
const path = require('path');
const cp = require('child_process');

const ROOT = process.env.ROOT || path.resolve(__dirname, '..');
const arg = (k) => { const a = process.argv.find((x) => x.indexOf('--' + k + '=') === 0); return a ? a.slice(k.length + 3) : null; }, has = (x) => process.argv.indexOf(x) >= 0;

function mutants() {
    const M = [
        ['the address while driving', 'lines.js', /if \(w\.drive && \(p === 'opening' \|\| p === 'code'\)\) return R\(/, 'if (false) return R('],
        ['no word about removing', 'lines.js', "if (!w.wait) return w.rec && !w.ill ? L('keepRec') : null;", 'return null;'],
        ['silent cameras left out', 'lines.js', 'const dead = (w) => own(w)', 'const dead = (w) => false && own(w)'],
        ['text over text', 'page.js', 'p.desc.forEach((t) => { y += 36;', 'p.desc.forEach((t) => { y += 10;'],
        ['a press on the move', 'page.js', "if (w.drive && id !== 'base')", 'if (false)'],
        ['the card not of the row under the hand', 'page.js', "if (k && !own && this.places().indexOf(k) >= 0) v.f = k;", ''],
        ['the wrong answer first', 'page.js', "this.put(this.ask.q.calm ? 'no' : 'yes'); this.kick(); }", "this.put('yes'); this.kick(); }"],
        ['removed without asking', 'page.js', "if (r.key === 'autoStart' && r.sw) this.question('auto');\n        else ", ''],
        ['the question lets other places through', 'page.js', '        cv.targets = [];\n', ''],
        ['a question answered on the move', 'page.js', "if (w.drive && PARKED.indexOf(what) >= 0) yes = false;", ''],
        ['the offer comes and the ring stays', 'page.js', "this.stack[0].f = 'line'; if (v.v === 'main') { this.side = null; this.put('line'); }", ''],
        ['«ready» after every start', 'page.js', "if (this.on && this.coded && w.paired)", 'if (this.on && w.paired)'],
        ['a silent Cat Clusters said to record', 'facts.js', "[(theirs || w.phase === 'old') && w.by === 'quiet', 'mute'],", ''],
        ['a silent old one said to record', 'facts.js', "(theirs || w.phase === 'old') &&", 'theirs &&'],
        ['on its way back said to be there', 'facts.js', "back: 'ccsoon'", "back: 'cc'"],
        ['what is not held said to be ours', 'facts.js', "w.by = w.holds || soon ?", 'w.by = w.holds || soon || w.mine ?'],
        ['no room to take it, and not a word', 'facts.js', "has === 'given' || (w.alone && wished)), 'full'],", "has === 'given' || (w.alone && wished)) && false, 'full'],"],
        ['offered what is ours already', 'facts.js', 'const offer = g.offer && !w.holds;', 'const offer = g.offer;'],
        ['«Cat Link records» on the card of the start', 'lines.js', "sw(w, 'autoStart', both(w),", "sw(w, 'autoStart', ['apps', 'on'],"],
        ['«nothing is lost» above what is', 'lines.js', "safe = w.erased || w.oldLost ? before(w, 'tOld') : L('tCC1')", "safe = L('tCC1')"],
        ['«needs you» where it goes by itself', 'lines.js', "const SELF = { clock: 'vClock', noAnswer: 'vAgain', pErr: 'vAgain' };", 'const SELF = {};'],
        ['read, and «all sent»', 'lines.js', 'w.erased || w.once || w.kept ?', 'w.erased || w.kept ?'],
        ['pieces that wait for room in silence', 'lines.js', "const heldOf = (w) => (w.held ?", 'const heldOf = (w) => (false ?'],
        ['a broken trip where Cat Clusters records', 'lines.js', "small: w.by === 'none' || w.by === 'ccoff' ? null : ['trips', 'none'],", ''],
        ['no word that the time ran out', 'facts.js', "&& th.ok, 'late'],", "&& false, 'late'],"],
        ['the switch over there not minded', 'facts.js', "off: 'ccoff'", "off: 'cc'"],
        ['the server\'s file not read counts as none', 'facts.js', 'const reading = !!up.state &&', 'const reading = false &&'],
        ['alone, its server\'s file waited for by nobody', 'facts.js', 'u.up._started === true && ', ''],
        ['pieces erased and not a word', 'facts.js', 'w.erased = lostOf(st.lost, d)', 'w.erased = null'],
        ['room runs out and not a word', 'facts.js', 'used >= LOW * st.cap', 'false'],
        ['refused by the server and «all sent»', 'facts.js', 'w.kept = st.ready ? keptOf(st) : 0', 'w.kept = 0'],
        ['the law of the country not minded', 'facts.js', 'got(() => c.law(), false)', 'false'],
        ['the count begun anew not told', 'lines.js', "s && s.reset ? L('cCmp2')", "false ? L('cCmp2')"],
        ['the button that would be refused', 'facts.js', "w.no = !w.mine &&", 'w.no = null && !w.mine &&'],
        ['read without «Понятно»', 'page.js', "this._try('clearLost', () => u.recorder.clearLost())", 'true'],
        ['his answer lost in silence', 'page.js', "this.unkept = this._try('answer'", "this._try('answer'"],
        ['ты', 'words.js', 'Откройте Cat Clusters', 'Открой Cat Clusters'],
    ];
    let bad = 0;
    M.forEach((m) => {
        const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'cat_link_mut-'));
        ['kit', 'shared', 'tools'].forEach((d) => fs.symlinkSync(path.join(ROOT, d), path.join(dir, d)));
        fs.mkdirSync(path.join(dir, 'apps')); cp.execFileSync('cp', ['-R', path.join(ROOT, 'apps', 'cat_link'), path.join(dir, 'apps', 'cat_link')]);
        const f = path.join(dir, 'apps', 'cat_link', m[1]), src = fs.readFileSync(f, 'utf8'), out = src.replace(m[2], m[3]);
        let saw = false, hint = 'does not apply';
        if (out !== src) {
            fs.writeFileSync(f, out);
            const r = cp.spawnSync(process.execPath, [__filename, '--pages=6000'], { env: Object.assign({}, process.env, { ROOT: dir }), encoding: 'utf8', timeout: 180000 });
            saw = r.status !== 0 && /^FAIL(?! Error)/m.test(r.stdout); hint = (r.stdout.match(/^FAIL.*/m) || [r.stderr.slice(0, 200)])[0];
        }
        console.log((saw ? 'seen   ' : 'MISSED ') + m[0] + '   ' + String(hint).slice(0, 140)); if (!saw) bad++;
        cp.execFileSync('rm', ['-rf', dir]);
    });
    console.log(bad ? bad + ' missed' : 'all ' + M.length + ' mutants seen');
    process.exit(bad ? 1 : 0);
}
if (has('--mutants')) mutants();

const T = require('./lib/cat_link_stand'), { STATES, S, LOST, loss, fresh, taken, alone, shadow, NOW } = require('./lib/cat_link_states');
const words = require(path.join(T.APP, 'words.js'));
let good = 0, bad = 0;
const ok = (c, name, more) => { if (c) { good++; if (has('-v')) console.log('ok   ' + name); } else { bad++; console.log('FAIL ' + name + (more ? '   ' + more : '')); } };
const tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'cat_link_page-'));
/** Node 8 makes one folder at a time. */
const mkdirs = (d) => { if (fs.existsSync(d)) return; mkdirs(path.dirname(d)); fs.mkdirSync(d); };
let nth = 0;
const make = (o) => { const dir = path.join(tmp, String(++nth)); fs.mkdirSync(dir); return T.world(Object.assign({ dir, lang: 'ru', facts: S() }, o)); };
const did = (w) => w.did.map((d) => d.join(' ')).filter((d) => d !== 'pageOpen true').join(', ');

const PROGRAMMER = /\b(null|undefined|NaN|JSON|HTTP|TLS|DNS|SSL|API|IP|URL|token|токен|пакет|сегмент|очеред|синхрон|сопряж[а-яё]+ не|демон|процесс|хост|аплоад|таймаут|timeout|segment|queue|host|daemon|process|undefined)\b|\[object/i;
const TY = /(^|[^а-яё])(ты|тебя|тебе|твой|твоя|твоё|твои|открой|нажми|поставь|прими|проверь|введи|подключи|выбери|включи|выключи|перезапусти|обнови|вернись|остановись|жди|попробуй|освободи|разреши|отклони|прочитай)([^а-яё]|$)/i;

/** What lies over what: the same words' own shadow apart. */
function overlaps(seen) {
    const box = (t) => ({ x0: t.x, x1: t.x + t.w, y0: t.y - t.size * 0.72, y1: t.y + t.size * 0.18, s: t.s }), b = seen.filter((t) => t.s.trim()).map(box), out = [];
    for (let i = 0; i < b.length; i++) for (let j = i + 1; j < b.length; j++) if (b[i].x0 < b[j].x1 - 1 && b[j].x0 < b[i].x1 - 1 && b[i].y0 < b[j].y1 - 1 && b[j].y0 < b[i].y1 - 1) out.push(b[i].s + ' / ' + b[j].s);
    return out;
}
const over = (t) => { const out = []; for (let i = 0; i < t.length; i++) for (let j = i + 1; j < t.length; j++) { const a = t[i], b = t[j]; if (a.x < b.x + b.w - 1 && b.x < a.x + a.w - 1 && a.y < b.y + b.h - 1 && b.y < a.y + a.h - 1) out.push(a.key + ' ' + b.key); } return out; };

function draws(lang, soft) {
    const w = make({ lang, path: soft ? 'soft' : 'gpu' }), png = arg('png'), font = require(path.join(T.KIT, 'fonts.js')), f = { cut: [], small: [], glyph: [], over: [], word: [], places: [], low: [], road: [], keep: [], dead: [], line: [], threw: [], out: [] };
    if (png && !soft && lang === (arg('lang') || 'ru')) mkdirs(png);
    STATES.forEach((s) => {
        const at = soft ? Object.assign({}, s.at, { side: false }) : s.at;
        w.bad.length = 0;
        try { w.show(s.w, at); } catch (e) { f.threw.push(s.name + ' ' + (e.stack || e).slice(0, 300)); return; }
        if (w.bad.length) f.threw.push(s.name + ' ' + w.bad[0].slice(0, 200));
        // under a question the page is only a dim ground
        const ask = w.page.ask, seen = ask ? w.seen.slice(w.seen.map((t) => t.s).lastIndexOf(ask.q.title)) : w.seen, text = seen.map((t) => t.s).join('\n'), main = w.page.top().v === 'main', all = w.seen.map((t) => t.s).join('\n');
        const mine = w.seen.filter((t) => t.y > 26);
        if (w.page.cuts) f.cut.push(s.name + ': ' + w.page.cutList.join(' | '));
        mine.filter((t) => t.size < 20 && !/^\d+$|^(из|of) \d+$|^60$|^350/.test(t.s) && !/^\d+ (м|m|ft|yd)$/.test(t.s)).forEach((t) => f.small.push(s.name + ': ' + t.s + ' ' + t.size));
        w.seen.forEach((t) => { const g = font.get(t.font, t.size, t.s), no = g ? Array.from(t.s).filter((c) => c !== ' ' && !g.glyphs[c.codePointAt(0)]) : ['no font']; if (no.length) f.glyph.push(s.name + ': ' + t.s + ' ' + no.join('')); });
        overlaps(ask ? seen : mine).forEach((x) => f.over.push(s.name + ': ' + x));
        const p = PROGRAMMER.exec(all) || (lang === 'ru' ? TY.exec(all) : null); if (p) f.word.push(s.name + ': ' + p[0]);
        if (lang === 'en' && /[а-яё]/i.test(all.replace('Русский', ''))) f.word.push(s.name + ': Russian ' + (/[^\n]*[а-яё][^\n]*/i.exec(all.replace('Русский', '')) || [])[0]);
        mine.forEach((t) => { if (t.x < 0 || t.x + t.w > 1600 || t.y > w.page.YB + 2) f.out.push(s.name + ': ' + t.s); });
        if (!soft) {
            const t = w.targets();
            over(t).forEach((x) => f.places.push(s.name + ': ' + x));
            t.filter((x) => x.h < 52 || x.y < 26 || x.y + x.h > w.page.YB + 3).forEach((x) => f.low.push(s.name + ': ' + x.key + ' ' + x.h));
        }
        if (s.w.drive) {
            if (/example\.com|\d{3} \d{3}/.test(all)) f.road.push(s.name + ': an address or a code');
            if (!soft) w.targets().filter((x) => /^act:/.test(x.key)).forEach((x) => { const a = (w.page.at0().look || w.page.at0()).acts; if (a && a[+x.key.slice(4)].id !== 'base') f.road.push(s.name + ': ' + x.key); });
        }
        if (main && (s.w.wait || s.w.kept) && s.w.phase !== 'broken' && !/Cat Link/.test(all.split('\n').filter((x) => /удал|remove|delete/i.test(x)).join())) f.keep.push(s.name);
        if (main && s.w.own && s.w.camsOn && s.w.phase !== 'old' && (s.w.cams === 'base' || s.w.cams === 'pos' || !s.w.paired) && !/не предупрежд|GPS|not warn|silent|no (camera )?warn/i.test(w.page.line.text + ' ' + (w.page.line.dim || ''))) f.dead.push(s.name + ': ' + w.page.line.text + ' / ' + w.page.line.dim);
        if (main && w.page.line.act && !(w.page.line.look && (w.page.line.look.name || w.page.line.look.list))) f.line.push(s.name);
        if (png && !soft && lang === (arg('lang') || 'ru')) w.png(path.join(png, s.name + '.png'));
    });
    const n = STATES.length + ' states, ' + lang + (soft ? ', as a picture' : '') + ': ', q = (a) => a.length + ' of them, ' + a.slice(0, 3).join('; ');
    ok(!f.threw.length, n + 'all drawn', q(f.threw)); ok(!f.cut.length, n + 'no text cut', q(f.cut)); ok(!f.small.length, n + 'nothing under 20 px', q(f.small)); ok(!f.over.length, n + 'no text over another', q(f.over)); ok(!f.out.length, n + 'all on the page', q(f.out)); ok(!f.glyph.length, n + 'every letter in the font', q(f.glyph));
    ok(!f.word.length, n + 'plain words, «вы»', q(f.word)); ok(!f.road.length, n + 'nothing for a stop shown on the move', q(f.road)); ok(!f.keep.length, n + 'trips wait: it says not to remove the app', q(f.keep)); ok(!f.dead.length, n + 'silent cameras: in the first line', q(f.dead)); ok(!f.line.length, n + 'every «what to do» says what', q(f.line));
    if (!soft) { ok(!f.places.length, n + 'no place over another', q(f.places)); ok(!f.low.length, n + 'every place 52 px high', q(f.low)); }
}

async function knob() {
    const miss = [], stuck = [];
    for (const s of STATES) {
        const w = make({ facts: s.w }); w.show(s.w, {});
        const views = ['main'];
        for (let i = 0; i < views.length; i++) {
            if (w.page.ask) { ok(['yes', 'no'].indexOf(w.focus()) >= 0, s.name + ': the question has the controller', w.focus()); await w.knob(1); await w.knob(-1); if (['yes', 'no'].indexOf(w.focus()) < 0) stuck.push(s.name + ' ' + w.focus()); await w.press(); if (w.page.ask && !w.did.length) stuck.push(s.name + ' question'); break; }
            w.show(s.w, views[i] === 'main' ? {} : { v: views[i] });
            const want = w.page.places().slice(), got = {};
            for (let k = 0; k < 14; k++) { got[w.focus()] = 1; await w.knob(-1); }
            for (let k = 0; k < 28; k++) { got[w.focus()] = 1; if (w.page.top().f !== w.focus()) stuck.push(s.name + ' ' + views[i] + ': the card is of ' + w.page.top().f + ', the ring on ' + w.focus()); await w.knob(1); }
            const no = want.filter((k) => !got[k]);
            if (no.length) miss.push(s.name + ' ' + views[i] + ': ' + no.join());
            if (Object.keys(got).some((k) => want.indexOf(k) < 0)) stuck.push(s.name + ' ' + views[i] + ': ' + Object.keys(got).filter((k) => want.indexOf(k) < 0).join());
            w.page.rows.forEach((r) => { if (r.view && views.indexOf(r.view) < 0) views.push(r.view); });
        }
        w.close();
    }
    ok(!miss.length, 'the controller reaches every row of every view of ' + STATES.length + ' states', miss.slice(0, 4).join('; ')); ok(!stuck.length, 'the ring and the card are always of the same row', stuck.length + ' ' + stuck.slice(0, 4).join('; '));

    // the whole way with the controller alone: the settings, a value, the address, a question, back
    const w = make({ facts: S() });
    const to = async (k) => { for (let i = 0; i < 20 && w.focus() !== k; i++) await w.knob(1); for (let i = 0; i < 20 && w.focus() !== k; i++) await w.knob(-1); return w.focus() === k; };
    w.own = () => ({ units: w.settings.get('units'), recOn: w.settings.get('recOn') !== false, autoStart: w.settings.get('autoStart') !== false, camsRed: w.settings.get('camsRed') !== false });
    w.show(S(), {});
    ok(await to('set'), 'the controller: to «Settings»'); await w.press();
    ok(w.page.top().v === 'set' && w.focus() === 'recOn', 'a press opens it, at its first row', w.focus());
    await to('units'); await w.press(); ok(w.focus() === 'opt:0', 'a press on the units goes to the one that is set', w.focus());
    await w.knob(1); ok(w.focus() === 'opt:1', 'the controller goes through the choices', w.focus()); await w.knob(1); ok(/^opt:/.test(w.focus()), 'and stays among them', w.focus());
    while (w.focus() !== 'opt:1') await w.knob(1);
    await w.press(); ok(w.settings.get('units') === 'us' && w.focus() === 'units', 'chosen, and back on the row', w.settings.get('units') + ' ' + w.focus());
    await to('host'); await w.press(); ok(w.focus() === 'act:0', 'the address: into its buttons', w.focus());
    await w.knob(2); ok(w.focus() === 'act:2', 'down to «Disconnect»', w.focus()); await w.press(); ok(w.page.ask && w.page.ask.what === 'off' && w.focus() === 'no', 'it asks, and «Cancel» is under the hand', w.focus());
    await w.press(); ok(!w.page.ask && did(w) === '' && w.focus() === 'host', '«Cancel»: nothing done, back on the row', did(w) + ' ' + w.focus());
    await w.press(); await w.knob(2); await w.press(); await w.knob(1); ok(w.focus() === 'yes', 'to the other answer', w.focus()); await w.press(); ok(did(w) === 'forget' && w.page.stack.length === 1, '«Disconnect» does it', did(w));
    w.show(S(), { v: 'set', f: 'host' }); await w.press(); await w.push('W'); ok(/^act:|^host$/.test(w.focus()), 'left out of a card', w.focus());
    w.show(S(), { v: 'set', f: 'host' }); await w.press(); ok(w.display.onBack() === true && !w.page.side && w.page.top().v === 'set', 'back leaves the card first'); ok(w.display.onBack() === true && w.page.top().v === 'main', 'then the view'); ok(w.display.onBack() === false, 'then the app');
    w.show(S(), { v: 'set', f: 'autoStart' }); await w.press(); ok(w.page.ask && w.focus() === 'no', '«Start with the car» off: asks first, «Cancel» under the hand', w.focus()); ok(w.settings.get('autoStart') !== false, 'not yet off'); await w.knob(1); await w.press(); ok(w.settings.get('autoStart') === false, 'then off');
    w.show(S(), { v: 'cams', f: 'camsRed' }); await w.press(); ok(w.settings.get('camsRed') === false, 'a switch is switched by the press');
    w.show(shadow(3), { v: 'cams', f: 'camsRed' }); await w.press(); ok(w.settings.get('camsRed') === false, 'one that Cat Clusters still holds is not');
}

async function presses() {
    const w = make({ facts: fresh() });
    // the hand-over, as in the design: 1-01 -> 1-05 -> 1-06 -> 1-08 -> 1-11
    w.show(fresh(), {}); ok(!w.page.line.act && w.focus() === 'server', 'hand-over: before anything, how to');
    w.facts = fresh({ phase: 'offer', offerHost: true }); w.draw(); await w.settle(); ok(w.targets().some((t) => t.key === 'line'), 'the offer comes into the first line, at once');
    await w.tap('line'); ok(did(w) === 'take', '«Take over» takes', did(w)); w.facts = taken(); w.draw(); ok(w.focus() === 'server' && w.seen.some((t) => t.s === 'rec.example.com'), 'then the address for the phone', w.focus());
    w.facts = taken({ phase: 'code', code: '428913' }); w.draw(); ok(w.seen.some((t) => t.s === '428 913'), 'then the code, large');
    w.facts = shadow(null, { holds: false, why: 'trip', last: null, faults: null }); w.draw(); ok(w.page.st.done === true, 'accepted while he looks: «ready»');
    w.show(w.facts, {}); ok(w.page.st.done === false, 'opened later: the everyday page');
    w.show(fresh({ phase: 'offer', offerHost: true, drive: true }), { f: 'line' }); w.facts = fresh({ phase: 'offer', offerHost: true, drive: true }); w.page.run('take'); ok(did(w) === '', 'not taken on the move, though pressed', did(w));
    w.takes = 'flash'; w.show(fresh({ phase: 'offer', offerHost: true }), {}); await w.tap('line'); ok(w.page.msg, 'the memory did not take it: it says so'); w.takes = null;
    const waits = S({ wait: 3, net: false });
    w.show(waits, {}); await w.tap('server'); ok(w.page.side === 'acts', 'a row with something to do: into its card'); await w.tap('act:0'); ok(did(w) === 'wifiNow' && w.page.st.sought, '«Search now» searches', did(w));
    w.show(S({ prob: 'refused', paired: false }), {}); await w.tap('line'); await w.tap('act:0'); ok(w.page.ask && w.page.ask.what === 'again', '«Connect again» asks'); await w.tap('yes'); ok(did(w) === 'reconnect', 'and does it', did(w));
    w.show(S({ prob: 'off', paired: false, host: null }), {}); await w.tap('line'); await w.tap('act:0'); await w.tap('yes'); ok(did(w) === 'setHost rec.example.com', 'after «Disconnect»: the address it had', did(w));
    w.types = 'rec.example.org'; w.show(S(), { v: 'set', f: 'host' }); await w.tap('host'); await w.tap('act:0'); await w.settle(); ok(/^spell .*, setHost rec\.example\.org$/.test(did(w)), 'another address: iDrive\'s keyboard, then it is set', did(w));
    w.types = null; w.show(S(), { v: 'set', f: 'host' }); await w.tap('host'); await w.tap('act:0'); await w.settle(); ok(/^spell [^,]*$/.test(did(w)), 'the keyboard left: nothing set', did(w));
    w.types = 'x'; w.hosts = { ok: false, why: 'format' }; w.show(S(), { v: 'set', f: 'host' }); await w.tap('host'); await w.tap('act:0'); await w.settle(); await w.settle(); ok(w.page.msg, 'a wrong address: it says what is wrong'); w.hosts = null;
    w.types = new Error('no'); w.show(S(), { v: 'set', f: 'host' }); await w.tap('host'); await w.tap('act:0'); await w.settle(); await w.settle(); ok(w.page.msg, 'no keyboard: it says so'); w.bad.length = 0; w.types = null;
    w.show(S(), { v: 'cams', f: 'base' }); await w.tap('base'); await w.tap('act:0'); ok(did(w) === 'checkNow', '«Update the base» asks the server', did(w));
    // a stranger: the question is there by itself and nothing else can be pressed
    w.show(alone({ question: true }), {}); ok(w.page.ask && w.targets().map((t) => t.key).sort().join() === 'no,yes', 'a stranger: the one question, nothing else to press', w.targets().map((t) => t.key).join());
    ok(w.display.onBack() === false && w.page.ask, 'back leaves the app, the question stays'); await w.tap('no'); ok(did(w) === 'answer false', '«Do not record» is told', did(w));
    w.show(alone({ question: true }), {}); await w.tap('yes'); ok(did(w) === 'answer true', '«Record» is told', did(w));
    // the offer comes while «how to» is open
    w.show(fresh(), {}); ok(w.focus() === 'server', 'the page open, the ring on «Server»'); w.facts = fresh({ phase: 'offer', offerHost: true }); w.draw(); ok(w.focus() === 'line', 'the offer comes: the ring goes to «Take over»', w.focus()); await w.press(); ok(did(w) === 'take', 'and a press takes', did(w));
    w.show(fresh(), {}); await w.tap('server'); ok(w.page.side === 'acts', 'in the card of «how to»'); w.facts = fresh({ phase: 'offer', offerHost: true }); w.draw(); ok(w.focus() === 'line' && !w.page.side, 'the same out of the card', w.focus());
    // a question that needs a standing car, and he drives off
    for (const what of ['off', 'again']) {
        w.show(S(), { v: 'set', f: 'host', ask: what }); w.facts = S({ drive: true }); const t = w.targets().find((x) => x.key === 'yes'); w.page.answer(true); ok(did(w) === '' && !!t, 'the question «' + what + '», he drives off, a press before the next picture: nothing', did(w));
        w.show(S(), { v: 'set', f: 'host', ask: what }); w.facts = S({ drive: true }); w.draw(); ok(!w.page.ask, 'the question «' + what + '» goes when he drives off');
    }
    w.types = 'rec.example.org'; w.show(S(), { v: 'set', f: 'host' }); await w.tap('host'); const ks = w.targets().find((x) => x.key === 'act:0'); ok(!!ks, 'the address can be typed when parked'); w.page.run('addr'); w.facts = S({ drive: true }); await w.settle(); await w.settle(); ok(!/setHost/.test(did(w)) && w.page.msg, 'typed parked, confirmed on the move: not set, and it says so', did(w)); w.types = null;
    // the app starts again while its page is up: the server's file is read a moment later
    let heard = 0; w.page.u.diary.heard = () => { heard++; };
    w.show(fresh({ phase: 'unknown' }), {}); w.facts = S({ wait: 1, net: false }); w.draw(); ok(w.page.st.done === false && heard === 0, 'started anew, paired long ago: not «ready», and no contact is noted', heard);
    w.show(taken({ phase: 'code', code: '428913' }), {}); w.facts = shadow(null, { faults: null }); w.draw(); ok(w.page.st.done === true && heard === 1, 'a code accepted while he looks: «ready», noted once', heard);
    w.show(S({ prob: 'gone', erased: LOST }), {}); await w.tap('line'); await w.tap('act:0'); await w.settle(); ok(did(w) === 'clearLost, tell', 'some were erased: «Got it» clears the count, and notes that he has read it', did(w));
    w.keeps = false; w.show(S({ prob: 'gone', erased: LOST }), {}); await w.tap('line'); await w.tap('act:0'); await w.settle(); ok(did(w) === 'clearLost' && w.page.msg && /ещё раз/.test(w.page.msg.text), 'the memory did not take it: the count stays, and it says so', did(w)); w.keeps = true;
    w.show(S({ prob: 'gone', erased: LOST, drive: true }), {}); w.page.run('seen'); ok(did(w) === '', 'not on the move', did(w));
    w.takes = 'shm'; w.show(fresh({ phase: 'offer', offerHost: true }), {}); await w.tap('line'); ok(w.page.msg && /iDrive/.test(w.page.msg.text), 'Cat Clusters could not hear of it: it says so', w.page.msg && w.page.msg.text); w.takes = null;
    w.answers = false; w.show(alone({ question: true }), {}); await w.tap('yes'); w.draw(); ok(w.page.ask && w.seen.some((t) => /нажмите ещё раз|press again/.test(t.s)), 'his answer is not kept: the question stays and says why'); w.answers = true; await w.tap('yes'); w.show(alone({ question: true }), {}); ok(!w.seen.some((t) => /нажмите ещё раз|press again/.test(t.s)), 'kept the next time: not a word of it');
    ok(!w.bad.length, 'no error in the log', w.bad.slice(0, 2).join('; '));
}

async function soft() {
    draws('ru', true);
    const w = make({ path: 'soft' });
    w.show(fresh({ phase: 'offer', offerHost: true }), {}); await w.clicks.BTN_TAKE(); ok(did(w) === 'take', 'as a picture: the bar\'s button takes over', did(w));
    w.show(alone({ question: true }), {}); await w.clicks.BTN_NO(); ok(did(w) === 'answer false', 'and answers the question', did(w));
}

/** An offer that comes while everything is ours already (0.46.0 leaves it for two minutes): the page goes on saying what is so. */
function offers() {
    const facts = require(path.join(ROOT, 'apps', 'cat_link', 'facts.js'));
    const phase = (view) => facts({ grant: { view: () => Object.assign({ neighbour: 'new', offer: true, holds: { rec: true, cams: true, faults: true }, has: {}, theirs: {} }, view), offer: () => ({ host: 'rec.example.com' }) },
        recorder: { view: () => ({ store: {}, up: { state: 'idle', paired: true, host: 'rec.example.com' }, trip: null }) } }, { get: () => undefined }).phase;
    ok(phase({ asked: true }) === 'live', 'an offer over what is ours: not «Take over» again', phase({ asked: true }));
    ok(phase({ asked: false, holds: {} }) === 'offer' && phase({ asked: true, holds: {} }) === 'offer', 'and offered again when it is not');
}

/** What the page says is what is so: Cat Clusters' word and our own state in, the lines out. */
function truths() {
    const facts = require(path.join(ROOT, 'apps', 'cat_link', 'facts.js')), M = require(path.join(ROOT, 'apps', 'cat_link', 'lines.js'));
    const none = { rec: false, cams: false, faults: false }, all = { rec: true, cams: true, faults: true }, mine = { rec: 'mine', cams: 'mine', faults: 'mine' }, theirs = { rec: 'given', cams: 'given', faults: 'given' }, th = { ok: false, waiting: 0, erased: { trips: 0, segs: 0 }, why: null, shadow: null };
    const at = (view, more) => {
        const o = Object.assign({ up: { state: 'idle', paired: true, host: 'rec.example.com' }, ready: true, cams: null, set: {} }, more), vals = Object.assign({ recOn: true, camsOn: true, units: 'metric', clock: '24h', camsWarn: 'auto', uiLanguage: 'ru' }, o.set);
        const w = facts({ unkept: o.unkept === true, grant: { view: () => Object.assign({ neighbour: 'new', version: '0.46.0', offer: false, taken: false, question: false, holds: none, has: mine, silent: 500, lost: false, asked: false, alone: null, was: false, theirs: th }, view), offer: () => null },
            up: { _started: o.started !== false, _ready: o.ready }, recorder: { view: () => ({ store: {}, up: o.up, trip: null, rec: 'wait' }) }, store: { list: () => o.wait || [], stats: () => Object.assign({ ready: true, trips: 0, unsentTrips: 0, bytes: 0, used: 0, cap: 32e6, full: false, tight: null, state: 'idle', pending: 0, lost: loss({}) }, o.st) }, diary: o.diary || null, clock: { offset: () => 60 }, cams: o.cams, standing: { parked: () => true } }, { get: (k) => vals[k], unsaved: o.unsaved === true }, {});
        const l = M.line(w), r = M.rows(w, 'main'), v = (k) => r.filter((x) => x.key === k)[0].value;
        return { w, line: l.text + (l.dim ? ' / ' + l.dim : ''), look: l.look ? [l.look.name].concat(l.look.desc, l.look.steps).join(' / ') : '', trips: v('trips'), cams: v('cams'), card: (k) => { const c = r.filter((x) => x.key === k)[0].look; return [c.name].concat(c.desc, c.steps, c.foot).join(' / '); } };
    };
    const NEW = { up: { state: 'none', paired: false, host: null } }, got = { asked: true, was: true, holds: all, has: theirs }, cam = (o) => Object.assign({ why: () => null, view: () => null, law: () => false, low: false }, o);
    let s = at({}, NEW); ok(/^Пока не подключён \/ поездки пишет Cat Clusters$/.test(s.line) && /«Ещё», «Сервер», «Передать в Cat Link»/.test(s.card('server')), 'true: nothing handed over: who records, and where the button is', s.line + ' ' + s.card('server'));
    s = at({ version: '0.47.0' }, NEW); ok(/«Как раньше».*«Ещё», «Сервер», «Передать в Cat Link»/.test(s.card('server')), 'true: from 0.47 on the way there begins at «Как раньше»', s.card('server'));
    s = at({}, NEW); ok(!/Как раньше/.test(s.card('server')), 'true: beside 0.46 it does not', s.card('server'));
    s = at({ silent: 61000 }, NEW); ok(/^Поездки не пишутся/.test(s.line) && s.trips === 'не пишутся' && s.cams === 'не предупреждают' && /молчит/.test(s.look), 'true: Cat Clusters is silent and the recording is its own: nobody records, nobody warns', s.line + s.trips + s.cams);
    s = at({ silent: 59000 }, NEW); ok(/^Пока не подключён/.test(s.line), 'true: not within a minute', s.line);
    s = at({ silent: 61000, was: true }); ok(/^Поездки не пишутся/.test(s.line) && !/можно удалить/.test(s.line), 'true: taken back and silent: not «can be removed»', s.line);
    s = at({ silent: 61000, asked: true, was: true }); ok(/^Поездки не пишутся/.test(s.line), 'true: taken, not given yet, and silent', s.line);
    s = at(Object.assign({ silent: 61000 }, got)); ok(/^Камеры не предупреждают/.test(s.line) && s.trips !== 'не пишутся' && s.cams === 'не предупреждают', 'true: silent, and the recording is ours: nobody draws the cameras', s.line + s.trips);
    s = at(Object.assign({ silent: 61000 }, got, { holds: { rec: true, cams: false, faults: true }, has: { rec: 'given', cams: 'mine', faults: 'given' } })); ok(/^Камеры не предупреждают/.test(s.line), 'true: also when the cameras are still its own', s.line);
    s = at(Object.assign({ silent: 61000 }, got, { holds: { rec: true, cams: false, faults: true }, has: { rec: 'given', cams: 'off', faults: 'given' } })); ok(!/Камеры не/.test(s.line), 'true: not when he has them off', s.line);
    s = at(Object.assign({}, got, { neighbour: 'none', has: null, silent: 90000 })); ok(/^Камеры не предупреждают/.test(s.line) && /Поставьте Cat Clusters из Store/.test(s.look), 'true: removed: what to install', s.line + s.look);
    s = at({ lost: true, has: theirs }, NEW); ok(/^Поездки не пишутся/.test(s.line) && s.trips === 'не пишутся' && s.cams === 'не предупреждают' && /Записывать снова здесь/.test(s.look), 'true: given to a Cat Link that is gone: nobody records, and the way out', s.line + s.trips + s.cams + s.look);
    s = at({ theirs: Object.assign({}, th, { ok: true }) }, NEW); ok(/^Время вышло/.test(s.line) && /Ещё раз нажмите там «Передать в Cat Link»/.test(s.look) && !/Записывать снова/.test(s.look) && s.trips === 'пишет Cat Clusters', 'true: the two minutes are over: how to begin anew', s.line + s.look);
    s = at({ has: { rec: 'off', cams: 'mine', faults: 'mine' } }, NEW); ok(/поездки не пишутся$/.test(s.line) && s.trips === 'не пишутся', 'true: the switch over there is off: nobody records', s.line + ' ' + s.trips);
    s = at({ was: true, has: { rec: 'off', cams: 'mine', faults: 'mine' } }, { wait: [{ trip: 'a' }] }); ok(/новые поездки не пишутся$/.test(s.line), 'true: also after it was taken back, with trips that wait', s.line);
    s = at(Object.assign({}, got, { has: { rec: 'given', cams: 'off', faults: 'given' } }), { cams: cam() }); ok(/^Камеры не предупреждают/.test(s.line) && /выключены/.test(s.look) && s.cams === 'не предупреждают', 'true: ours, and off over there: nothing is drawn', s.line + s.look);
    s = at(Object.assign({}, got, { holds: { rec: true, cams: false, faults: true } })); ok(/^Камеры не предупреждают \/ не запустились$/.test(s.line), 'true: given to us, and our camera service did not start', s.line);
    const half = Object.assign({}, got, { holds: { rec: true, cams: false, faults: true }, has: { rec: 'given', cams: 'mine', faults: 'given' } });
    s = at(half, { cams: cam({ low: true }) }); ok(s.cams === 'на стоянке', 'true: little memory: they go over at the next stop', s.cams);
    s = at(got, { ready: false, up: { state: 'none', paired: false, host: null } }); ok(s.w.phase === 'unknown' && !/отключ/.test(s.line), 'true: just started, the server\'s file not read: not «disconnected»', s.line);
    s = at(got, NEW); ok(/^Камеры не предупреждают|отключ/.test(s.line) && s.w.prob === 'off', 'true: read, and there is none: disconnected', s.line);
    s = at({ taken: true, stuck: 'car' }, { up: { state: 'pairing', paired: false, host: 'rec.example.com', code: '428913' } }); ok(s.w.phase === 'code' && /поездки другой машины/.test(s.line), 'true: another car\'s trips need a code of their own', s.line);
    ok(M.keep(S({ rec: true, prob: 'write' })) === null && M.keep(S({ rec: true })) !== null, 'true: a trip that the memory does not take: not «recording, do not remove»', M.keep(S({ rec: true, prob: 'write' })));
    // alone: nobody but us, and the recorder never started what reads the server's file (the real parts: cat_link_check.js alone)
    const solo = { neighbour: 'none', has: null, theirs: null }, never = Object.assign({ ready: false, started: false, set: { recOn: false } }, { up: NEW.up });
    s = at(Object.assign({}, solo, { question: true }), never); ok(/^Сервер не задан \/ поездки не пишутся$/.test(s.line) && s.trips === 'не пишутся', 'true: alone, under the question: nobody records, at once', s.line + s.trips);
    s = at(Object.assign({}, solo, { alone: false }), never); ok(/поездки не пишутся$/.test(s.line) && M.rows(s.w, 'set')[0].sw === false && !M.rows(s.w, 'set')[0].grey, 'true: alone, after «no»: the switch is there to be pressed', s.line);
    s = at(Object.assign({}, solo, { neighbour: 'unknown', alone: false }), never); ok(/поездки не пишутся$/.test(s.line), 'true: and in the first moments after a restart', s.line);
    s = at(Object.assign({}, solo, { neighbour: 'unknown' }), never); ok(/^Минутку/.test(s.line) && s.trips === 'пока не известно' && s.cams === 'пока не известно', 'true: not known who is here: no row says that Cat Clusters does it', s.trips + s.cams);
    // by the store's own count
    const two = loss({ room: { p: 7, t: 2 } }), lost = { used: 30e6, lost: two, full: true, tight: 'cap', trips: 5, unsentTrips: 5 }, five = [1, 2, 3, 4, 5].map((n) => ({ trip: 't' + n })), book = { since: Date.now() - 3 * 86400000 };
    s = at(got, { cams: cam(), st: lost, wait: five, diary: book }); ok(/^Старые поездки стираются/.test(s.line) && s.trips === 'стёрто: 2' && /7 частей, поездок: 2, с \d\d\.\d\d/.test(s.look), 'true: the oldest are being erased: how many pieces of how many trips, since when', s.line + s.trips + s.look);
    s = at(got, { cams: cam(), st: Object.assign({}, lost, { used: 1e6, full: false, tight: null }), wait: five, diary: book }); ok(/^Часть поездок стёрта/.test(s.line) && s.trips === 'стёрто: 2', 'true: room again: still said, until he has read it', s.line);
    s = at(got, { cams: cam(), st: Object.assign({}, lost, { used: 0, full: false, tight: null, trips: 0, unsentTrips: 0 }), diary: book }); ok(/^Часть поездок стёрта/.test(s.line) && /7 частей/.test(s.card('trips')) && !/Все поездки/.test(s.card('trips')), 'true: the rest is sent: still said until he has read it, and nothing says that all was sent', s.line + s.card('trips'));
    s = at({ was: true }, { st: Object.assign({}, lost, { used: 0, full: false, tight: null, trips: 0, unsentTrips: 0 }), diary: book }); ok(/7 частей/.test(s.card('trips')) && !/всё отправлено/i.test(s.line), 'true: taken back: said too', s.line + s.card('trips'));
    s = at(got, { cams: cam(), st: { used: 26e6, trips: 5, unsentTrips: 5 }, wait: five }); ok(/^Место для поездок кончается/.test(s.line) && /сотрутся без отправки/.test(s.look), 'true: room runs out: said before anything is erased', s.line + s.look);
    s = at(got, { cams: cam(), st: { used: 25e6, trips: 5, unsentTrips: 5 }, wait: five }); ok(!/Место/.test(s.line), 'true: not under four fifths', s.line);
    s = at(Object.assign({}, solo, { alone: true, asked: false, holds: { rec: true } }), Object.assign({}, never, { set: { recOn: true }, st: { used: 26e6, trips: 5, unsentTrips: 5 }, wait: five })); ok(/^Место для поездок кончается/.test(s.line) && /адрес своего сервера/.test(s.look), 'true: alone without a server: said as well, and what makes room', s.line + s.look);
    s = at(got, { cams: cam(), st: { trips: 2, unsentTrips: 0 } }); ok(/^Сервер не принял поездок: 2/.test(s.line) && s.trips === 'не приняты: 2' && /Не удаляйте/.test(M.keep(s.w)), 'true: refused by the server and still here: said, not «all sent»', s.line + s.trips);
    s = at({ was: true }, { st: { trips: 2, unsentTrips: 0 } }); ok(!/можно удалить/.test(s.line), 'true: nor «can be removed»', s.line);
    // Cat Clusters' own word
    const waits = (o) => at({ asked: true, was: true, theirs: Object.assign({}, th, { ok: true }, o) });
    ok(['trip', 'notP', 'moving', 'demo', 'trial', null].map((y) => waits({ why: y }).trips).join() === 'после этой поездки,на стоянке, в P,на стоянке, в P,после демо,после пробы темы,сейчас перейдут', 'true: why the recording is not here yet, as Cat Clusters says it', ['trip', null].map((y) => waits({ why: y }).trips).join());
    s = at({ asked: true, was: true, has: null, theirs: null, ours: all }, { cams: cam({ why: () => 'base' }) }); ok(s.w.why === null && s.trips === 'новых пока нет' && /^Камеры не предупреждают/.test(s.line), 'true: a restart, no word yet, ours by our flash: not «the recording is about to move»', s.line + s.trips);
    s = at(half, { cams: cam() }); ok(s.cams === 'сверяю', 'true: no count said: none shown', s.cams);
    s = at(Object.assign({}, half, { theirs: Object.assign({}, th, { ok: true, shadow: { n: 7, need: 20, reset: false } }) }), { cams: cam() }); ok(s.cams === 'сверяю, 7 из 20' && /перейдут сами/.test(s.card('cams')), 'true: «7 of 20»', s.cams);
    s = at(Object.assign({}, half, { theirs: Object.assign({}, th, { ok: true, shadow: { n: 2, need: 20, reset: true } }) }), { cams: cam() }); ok(s.cams === 'сверяю, 2 из 20' && /счёт начат заново/.test(s.card('cams')), 'true: the count begun anew', s.card('cams'));
    s = at(Object.assign({}, half, { theirs: Object.assign({}, th, { ok: true, waiting: 2 }) }), { cams: cam() }); ok(/старые поездки досылает Cat Clusters: 2$/.test(s.line), 'true: its old trips, counted in trips', s.line);
    s = at(Object.assign({}, half, { theirs: Object.assign({}, th, { ok: true, erased: { trips: 2, segs: 5 } }) }), { cams: cam() }); ok(/стёр без отправки поездок: 2/.test(s.line), 'true: what it had to erase of them', s.line);
    s = at(got, { cams: cam({ law: () => true }) }); ok(s.cams === 'здесь запрещены' && !/не предупреждают/.test(s.line), 'true: a country whose law forbids them', s.cams + s.line);
    s = at({ theirs: Object.assign({}, th, { why: 'notP' }) }, NEW); ok(/рычаг в P/.test(s.card('server')), 'true: the button over there would be refused now: why', s.card('server'));
    s = at({ theirs: Object.assign({}, th, { why: 'trip' }) }, NEW); ok(!/рычаг|поездки не/.test(s.card('server')), 'true: a trip alone does not refuse it', s.card('server'));
    s = at(Object.assign({ mute: true }, got), { cams: cam() }); ok(/^Камеры не предупреждают/.test(s.line) && /Память iDrive/.test(s.look), 'true: our word is not written: nobody hears of our cameras', s.line + s.look);
    // the role and the flash
    s = at({ asked: true, was: true, full: 'room' }); ok(s.w.prob === 'full' && /^Cat Link пока не может взять запись/.test(s.line) && /В машине нет места/.test(s.look) && /Пока пишет Cat Clusters/.test(s.look) && s.trips === 'пишет Cat Clusters', 'true: pressed, and no room to write it down: Cat Clusters goes on, and why', s.line + s.look + s.trips);
    s = at({ asked: true, was: true, full: 'room', has: theirs }); ok(/^Поездки не пишутся/.test(s.line) && /нет места/.test(s.look) && s.trips === 'не пишутся', 'true: given, and no room to write it down: nobody records', s.line + s.look);
    s = at({ asked: true, was: true, full: 'write', has: theirs }); ok(/Память машины/.test(s.look) && !/места/.test(s.look), 'true: the same with a memory that refuses: not «no room»', s.look);
    s = at(Object.assign({}, solo, { alone: true, full: 'room' }), { set: { recOn: true }, up: NEW.up }); ok(/^Поездки не пишутся/.test(s.line) && /нет места/.test(s.look), 'true: alone, «yes», and no room to write that down', s.line + s.look);
    s = at({ taken: true, stuck: 'flash', full: 'room', was: false, host: 'rec.example.com' }, NEW); ok(s.w.prob === 'full' && !/другой машины/.test(s.line + s.card('trips')), 'true: what was taken has no room in its places: not «another car\'s trips»', s.line);
    const says = (state, ago, sent) => facts.tell({ store: { list: () => [], stats: () => ({ ready: true, trips: 1, unsentTrips: 1, state: 'idle', lastSentAt: sent ? Date.now() - sent : null }) }, up: { view: () => ({ state }) }, diary: ago === null ? null : { seen: Date.now() - ago }, grant: { holds: {} } }).trouble, H = 3600000;
    ok(says('retry', H, null) === null && says('dns', 47 * H, null) === null && says('retry', null, H) === null, 'true: no answer on the way, heard from within two days: nothing for Cat Clusters to warn of', says('retry', H, null));
    ok(says('retry', 49 * H, null) === 'server' && says('dns', null, null) === 'server' && says('tls', H, null) === 'server' && says('full', H, null) === 'server' && says('refused', H, null) === 'key' && says('idle', 99 * H, null) === null, 'true: for two days, or what does not pass by itself: said', says('tls', H, null));
    s = at({ neighbour: 'old', has: null, theirs: null, silent: 61000 }, NEW); ok(/^Поездки не пишутся/.test(s.line) && s.trips === 'не пишутся' && s.cams === 'не предупреждают', 'true: an old Cat Clusters, and silent for a minute', s.line + s.trips);
    s = at({ neighbour: 'old', has: null, theirs: null, silent: 59000 }, NEW); ok(/^Обновите Cat Clusters/.test(s.line) && s.trips === 'пишет Cat Clusters', 'true: not within that minute', s.line);
    s = at({ was: true, has: { rec: 'back', cams: 'back', faults: 'back' } }); ok(/не пишутся$/.test(s.line) && s.trips === 'возвращается', 'true: on its way back: nobody records for now', s.line + s.trips);
    s = at({}, Object.assign({}, NEW, { set: {} })); ok(M.rows(s.w, 'set')[1].look.pic.join() === 'apps,on2' && !/пишет/.test(M.rows(s.w, 'set')[1].look.desc.join()), 'true: «Start with the car» before anything was handed over: not «Cat Link records»', M.rows(s.w, 'set')[1].look.pic.join());
    s = at(got, { cams: cam(), unkept: true }); ok(/Адрес ещё не сохранён/.test(s.card('server')), 'true: the address is not on the flash: said', s.card('server'));
    s = at(got, { cams: cam(), unsaved: true }); ok(M.rows(s.w, 'main')[4].value === 'ещё не сохранены', 'true: nor are the settings', M.rows(s.w, 'main')[4].value);
    s = at(got, { cams: cam(), st: { lost: loss({ gap: { p: 0, t: 1 } }) }, diary: book }); ok(/^В записи поездки не хватает секунд/.test(s.line) && /остановилось в пути/.test(s.look) && !/стёрт/i.test(s.look), 'true: only seconds are missing: not «erased»', s.line + s.look);
    s = at(got, { cams: cam(), st: { state: 'error', why: 'no_space', pending: 2 } }); ok(/^Поездки не пишутся/.test(s.line) && /Ещё не сохранено в машине: 2 части/.test(s.look) && !/Место для/.test(s.look), 'true: pieces wait for room: how many', s.look);
    s = at(got, { cams: cam(), diary: { once: true } }); ok(!/Все поездки/.test(s.card('trips')) && !/всё отправлено/i.test(s.line), 'true: read, and the count is gone: still not «all trips are on the server»', s.card('trips'));
    // the questions
    const q = (what, w) => M.ask(what, w).lines.join(' '), B = require('./lib/cat_link_states').back;
    ok(!/не пишутся/.test(q('auto', B())) && !/будут ждать/.test(q('off', B())), 'true: taken back: no question says that our being off stops the trips', q('auto', B()) + q('off', B()));
    ok(/не будет ни поездок/.test(q('auto', S())) && /не уйдут: 3/.test(q('auto', B({ wait: 3 }))), 'true: and says it where it does', q('auto', S()));
    const L1 = M.rows(S({ off: null }), 'main')[0].look.desc.join(); ok(!/Ещё ни одна/.test(L1), 'true: the clock is not known and trips were sent: not «none was sent»', L1);
}

/**
 * Whatever Cat Clusters says, our flash, the store and the way to the server are in: the page of these facts, every view, every card, against an oracle of its own.
 * Each sentence that says who records, that all was sent, that nothing is lost or that there is room is true; and where nobody records it is said.
 */
function everything(n, seed) {
    const facts = require(path.join(ROOT, 'apps', 'cat_link', 'facts.js')), M = require(path.join(ROOT, 'apps', 'cat_link', 'lines.js')), bad = {}, sum = { us: 0, cc: 0, none: 0, lost: 0, full: 0, held: 0 };
    let x = seed * 7919 + 1;
    const rnd = () => { x = (x * 48271) % 2147483647; return x / 2147483647; }, pick = (a) => a[Math.floor(rnd() * a.length)], yes = (p) => rnd() < p;
    for (let i = 0; i < 5; i++) rnd();
    for (let i = 0; i < n; i++) {
        const kind = pick(['new', 'new', 'new', 'new', 'old', 'none', 'unknown']), no = kind === 'old' || kind === 'none' || yes(0.1), r = pick(['mine', 'mine', 'given', 'given', 'off', 'back']), pressed = yes(0.6);
        const has = no || kind === 'unknown' ? null : { rec: r, cams: r === 'given' ? pick(['given', 'mine', 'off']) : pick([r, r === 'back' ? 'back' : 'mine', 'off']), faults: r === 'given' ? pick(['given', 'mine']) : 'mine' };
        const solo = kind === 'none' && !pressed, said = solo ? pick([null, true, false]) : null, flash = yes(0.15) ? pick(['room', 'write']) : null;
        const ours = pressed && (has ? has.rec === 'given' : yes(0.5)), holds = kind === 'old' ? false : solo ? said === true && !flash : ours && !flash, asked = pressed && (!has || has.rec === 'given' || yes(0.5));
        const silent = has === null && kind !== 'old' ? pick([500, 70000]) : pick([500, 500, 500, 70000]), up = pick([{ state: 'idle', paired: true, host: 'rec.example.com' }, { state: 'idle', paired: true, host: 'rec.example.com' }, { state: 'offline', paired: true, host: 'rec.example.com' }, { state: 'retry', paired: true, host: 'rec.example.com' }, { state: 'clock', paired: true, host: 'rec.example.com' },
            { state: 'noserver', paired: false, host: null }, { state: 'pairing', paired: false, host: 'rec.example.com', code: '428913' }, { state: 'pairing', why: 'error', paired: false, host: 'rec.example.com' }, { state: 'refused', paired: true, host: 'rec.example.com' }]);
        const l = yes(0.35) ? loss(pick([{ room: { p: 7, t: 2 } }, { gap: { p: 0, t: 1 } }, { end: { t: 1, at: null } }, { write: { p: 1, t: 1 } }, { room: { p: 2, t: 1 }, full: { p: 3, t: 1 } }])) : loss({}), ill = yes(0.15), held = ill && yes(0.6) ? 2 : 0, used = pick([0, 1e6, 27e6, 31e6]), wait = used ? pick([0, 1, 5]) : 0, kept = yes(0.1) ? 1 : 0;
        const st = { ready: true, state: ill ? 'error' : 'idle', why: ill ? pick(['no_space', 'write']) : null, pending: held, used, cap: 32e6, trips: wait + kept, unsentTrips: wait, full: l.room.p > 0 && wait > 0 && used > 3e7 && yes(0.5), lost: l }, on = solo && said !== true ? false : yes(0.85), once = yes(0.1);
        const list = []; for (let j = 0; j < wait; j++) list.push({ trip: 't' + j });
        const th = has ? { ok: yes(0.5), waiting: pick([0, 0, 2]), erased: yes(0.15) ? { trips: 1, segs: 4 } : { trips: 0, segs: 0 }, why: pick([null, 'trip', 'notP', 'demo']), shadow: null } : null;
        const all3 = { rec: holds, cams: holds && !!has && has.cams === 'given', faults: false }, was = pressed;
        const view = { neighbour: kind, version: '0.46.0', offer: !holds && kind === 'new' && !!has && yes(0.1), taken: false, stuck: null, full: flash && !holds && (asked || (solo && said === true)) ? flash : null, question: solo && said === null, holds: all3, ours: all3, has, silent, lost: !pressed && !!has && has.rec === 'given', mute: yes(0.05), asked, alone: said, was, theirs: th };
        const w = facts({ unkept: false, grant: { view: () => view, offer: () => null }, up: { _started: true, _ready: true }, recorder: { view: () => ({ store: {}, up, trip: null }) }, store: { list: () => list, stats: () => st, _pending: held ? [{ trip: 'h' }] : [] }, diary: { once, since: null }, clock: { offset: () => 60 }, cams: null, standing: { parked: () => true } },
            { get: (k) => ({ recOn: on, camsOn: true, units: 'metric', clock: '24h', camsWarn: 'auto', uiLanguage: 'ru' }[k]) }, {});
        const line = M.line(w), rows = M.rows(w, 'main').concat(M.rows(w, 'set'), M.rows(w, 'cams')), cards = rows.map((q) => q.look).concat(line.look || []).filter((q) => q), textOf = (c) => [c.name || c.list].concat(c.desc || [], c.steps || [], c.foot || []).filter((t) => t).join('\n');
        const first = line.text + '\n' + (line.dim || ''), texts = [first].concat(rows.map((q) => q.value || ''), cards.map(textOf), ['off', 'auto'].map((q) => M.ask(q, w).lines.join('\n'))), page = texts.join('\n'), trips = M.rows(w, 'main')[1];
        // the oracle
        const us = holds && on && !ill, dead = silent > 60000, cc = !holds && !dead && !solo && (kind === 'old' ? !was : !!has && has.rec === 'mine'), gone = l.segs > 0 || l.trips > 0, never = gone || once || kept > 0 || held > 0 || wait > 0, low = holds && used >= 25.6e6 && (wait > 0 || held > 0);
        sum[us ? 'us' : cc ? 'cc' : 'none']++; if (gone) sum.lost++; if (view.full) sum.full++; if (held) sum.held++;
        const no1 = (name, c) => { if (!c) return; if (!bad[name]) bad[name] = []; bad[name].push(JSON.stringify({ kind, has, pressed, said, holds, asked, dead, on, ill, held, wait, used, flash: view.full, prob: w.prob, phase: w.phase, by: w.by }) + ' ' + first.replace(/\n/g, ' / ') + ' | ' + trips.value); };
        no1('Cat Link is said to record', !us && /поездки уже пишет Cat Link|Поездки теперь пишет Cat Link|^пишет Cat Link|^Поездки пишет Cat Link/m.test(page));
        no1('Cat Clusters is said to record', !cc && /оездки (по-прежнему )?пишет Cat Clusters|Пока пишет Cat Clusters|^пишет Cat Clusters/m.test(page));
        no1('the trips are said to be recorded', !us && !cc && /Поездки пишутся/.test(page));
        no1('the trips are said not to be recorded', (us || cc) && /^(Поездки|поездки|новые поездки) не пишутся$|^не пишутся$|пока не пишутся/m.test(page));
        no1('nobody records, and not a word', !us && !cc && !(solo && w.question) && !/не пишутся|выключена|возвращается|пока не известно|[Сс]мотрю|не сохранен|молчит/.test(first + trips.value + textOf(trips.look)));
        no1('«nothing is lost»', (gone || (w.oldLost && /Ничего не проп/.test(page))) && /[Нн]ичего не проп|оездки не пропадут/.test(page));
        no1('«no trip gets lost» where room runs out', low && /оездки не пропадут/.test(page));
        no1('«all sent»', never && /(^|\n)(Всё отправлено|всё отправлено|все отправлены|Все поездки на сервере|Прежние поездки все на сервере)/.test(page));
        no1('«can be removed»', (wait || kept || held) && /можно удалить/.test(page));
        no1('room, and none', /Место снова есть/.test(page) && (low || st.full || ill));
        cards.forEach((c) => { const t = textOf(c); no1('two lines against each other', (/В машине нет места/.test(t) && /Для поездок осталось|Место снова/.test(t)) || (/Ничего не проп|ничего не проп/.test(t) && /Стёрто|Не записано|Потеряно/.test(t))); });
        no1('«needs you» where it goes by itself', rows.some((q) => q.value === 'нужна помощь' && /сам$|сама$|поездки уйдут/m.test(textOf(q.look))));
        no1('the picture of the two apps', cards.some((c) => c.pic && c.pic[0] === 'apps' && ((c.pic[1] === 'on' && !us) || (c.pic[1] === 'on2' && !cc) || (c.pic[1] === 'mute' && !dead))));
        no1('a broken trip drawn while all is recorded', (us || cc) && !gone && !kept && !held && !ill && trips.pic[1] === 'bad');
        no1('not kept yet, and the row is calm', held > 0 && trips.amber !== true);
        no1('what is lost is not on the page', gone && w.phase !== 'unknown' && !/Стёрто|Не записано|оборвалась|остановилось|Потеряно/.test(page));
        no1('what waits is not on the page', (wait > 0 || held > 0) && !M.keep(w));
    }
    Object.keys(bad).forEach((k) => ok(false, 'everything: ' + k, bad[k].length + ' of ' + n + ', ' + bad[k].slice(0, 2).join('   ')));
    ok(!Object.keys(bad).length && Object.keys(sum).every((k) => sum[k] > 20), 'everything: ' + n + ' pages from seed ' + seed + ' say what is so', JSON.stringify(sum));
}

/** The words themselves: both languages, the same places for numbers. */
function table() {
    const W = words.W || {}, holes = (s) => (String(s).match(/%[a-z\d]|\{\w+\}/g) || []).sort().join(), odd = Object.keys(W).filter((k) => !Array.isArray(W[k]) || W[k].length !== 2 || !W[k][0] || !W[k][1] || holes(W[k][0]) !== holes(W[k][1]));
    const settings = Object.keys(T.SPEC.settings).length, ty = Object.keys(W).filter((k) => TY.test(W[k][1])), prog = Object.keys(W).filter((k) => PROGRAMMER.test(W[k][0]) || PROGRAMMER.test(W[k][1]));
    ok(Object.keys(W).length > 100 && !odd.length, 'words: ' + Object.keys(W).length + ', each in both languages', odd.join()); ok(!ty.length, 'words: «вы» everywhere', ty.join()); ok(!prog.length, 'words: none for programmers', prog.map((k) => W[k].join(' / ')).join('; '));
    const V = {}; STATES.forEach((s) => { V[(s.at && s.at.v) || 'main'] = 1; }); ok(Object.keys(V).length === 3, 'three views'); ok(settings <= 13, 'settings: ' + settings);
}

(async () => {
    void NOW;
    table(); offers(); draws('ru'); truths(); everything(Number(arg('pages') || 20000), Number(arg('seed') || 1)); draws('en'); await knob(); await presses(); await soft();
    cp.execFileSync('rm', ['-rf', tmp]);
    console.log(good + ' ok, ' + bad + ' failed'); process.exit(bad ? 1 : 0);
})().catch((e) => { console.log('FAIL ' + (e.stack || e)); process.exit(1); });
