#!/usr/bin/env node
'use strict';
/**
 * ceiling_check.js - Cat Clusters may not grow (0.46.0): its views, its settings with a row and its package have a ceiling (tools/ceiling.json), today's
 * numbers. kit/tools/build.py runs this on every package it has made ready and stops at a failure, so a build is never bigger than agreed.
 * To grow is a decision: take something out, or raise the number in the same commit and say why in its message. When a number goes down, lower it here.
 *
 *   node tools/ceiling_check.js <folder>        <folder>: the package's source/ (app-spec.json in it), as build.py lays it out
 *   node tools/ceiling_check.js --self          the check of the check: a small package at its ceiling, then one view, one setting, 10 kB more
 *
 * views      what the page can open beside its main screen, «Ещё» and the gallery: the VIEWS of page_views.js and every other page_*.js, each name once
 * settings   the rows of app.json "settings" with a key and without "hidden": what the owner finds in «Все настройки» and in BMW's own list
 * bytes      all files of the folder together, unpacked: the same on every machine, and 10 kB of text are 10 kB
 * Plain Node 8 or later.
 */
const fs = require('fs');
const os = require('os');
const path = require('path');

const sizeOf = (d) => fs.readdirSync(d).reduce((n, f) => { const p = path.join(d, f), s = fs.lstatSync(p); return n + (s.isDirectory() ? sizeOf(p) : s.size); }, 0);
const find = (d, name) => { for (const f of fs.readdirSync(d)) { const p = path.join(d, f); if (f === name) return p; if (f !== 'node_modules' && fs.lstatSync(p).isDirectory()) { const r = find(p, name); if (r) return r; } } return null; };

/** -> { app, views, settings, bytes } of a package's folder. */
function count(dir) {
    const spec = find(dir, 'app-spec.json'), page = find(dir, 'page.js');
    if (!spec || !page) throw new Error('no app-spec.json or page.js in ' + dir);
    const s = JSON.parse(fs.readFileSync(spec, 'utf8')), views = new Set(), at = path.dirname(page);
    fs.readdirSync(at).filter((f) => /^page_.*\.js$/.test(f)).forEach((f) => Object.keys(require(path.join(at, f)).VIEWS || {}).forEach((v) => views.add(v)));
    if (!views.size) throw new Error('no VIEWS in the pages');
    return { app: s.id, views: views.size, settings: s.settings.filter((x) => x.key && !x.hidden).length, bytes: sizeOf(dir) };
}
/** What is over the ceiling, as lines; [] when nothing is. */
const over = (n, top) => ['views', 'settings', 'bytes'].filter((k) => !(n[k] <= top[k])).map((k) => k + ' ' + n[k] + ', the ceiling is ' + top[k] + ' (+' + (n[k] - top[k]) + ')');

function self() {
    const T = fs.mkdtempSync(path.join(os.tmpdir(), 'ceiling-'));
    let bad = 0, i = 0;
    const make = (views, settings, extra) => {
        const d = path.join(T, 'p' + (++i));
        fs.mkdirSync(d); fs.mkdirSync(path.join(d, 'kit'));
        fs.writeFileSync(path.join(d, 'page.js'), ''); fs.writeFileSync(path.join(d, 'page_views.js'), 'module.exports.VIEWS = { ' + views.map((v) => v + '() {}').join(', ') + ' };\n');
        fs.writeFileSync(path.join(d, 'kit', 'app-spec.json'), JSON.stringify({ id: 'made_up', settings: settings.concat([{ section: 'x' }, { key: 'h', hidden: true }]) }));
        fs.writeFileSync(path.join(d, 'pad'), 'x'.repeat(extra || 0));
        return count(d);
    };
    const S = [{ key: 'a' }, { key: 'b' }], base = make(['main', 'more'], S), top = Object.assign({}, base, { bytes: base.bytes + 4000 });
    const ok = (c, t) => { if (!c) bad++; console.log((c ? 'ok   ' : 'FAIL ') + t); };
    ok(base.views === 2 && base.settings === 2 && !over(base, top).length, 'at the ceiling: passes');
    ok(/^views 3, /.test(over(make(['main', 'more', 'new'], S), top).join()), 'one view more: fails');
    ok(/^settings 3, /.test(over(make(['main', 'more'], S.concat({ key: 'c' })), top).join()), 'one visible setting more: fails');
    ok(!over(make(['main', 'more'], S.concat({ key: 'c', hidden: true })), top).length, 'a hidden one: passes');
    ok(/^bytes /.test(over(make(['main', 'more'], S, 10000), top).join()), '10 kB more: fails');
    require('child_process').spawnSync('rm', ['-rf', T]);
    console.log(bad + ' failed');
    return bad ? 1 : 0;
}

if (require.main === module) {
    if (process.argv[2] === '--self') process.exit(self());
    let r = 1;
    try {
        const n = count(path.resolve(process.argv[2])), top = JSON.parse(fs.readFileSync(path.join(__dirname, 'ceiling.json'), 'utf8'))[n.app];
        if (!top) { console.log('ceiling: none for ' + n.app); process.exit(0); }
        const bad = over(n, top);
        console.log('ceiling: ' + n.app + ': views ' + n.views + ' of ' + top.views + ', settings ' + n.settings + ' of ' + top.settings + ', bytes ' + n.bytes + ' of ' + top.bytes);
        bad.forEach((b) => console.log('FAIL ' + b));
        r = bad.length ? 1 : 0;
    } catch (e) { console.log('FAIL ceiling: ' + (e && e.message || e)); }
    process.exit(r);
}
module.exports = { count, over };
