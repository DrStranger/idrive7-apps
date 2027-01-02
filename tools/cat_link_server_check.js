#!/usr/bin/env node
'use strict';
/**
 * cat_link_server_check.js - the two apps of cat_link_bench.js on the real receiver (server/receiver.js, in a folder of its own on 127.0.0.1): Cat Clusters is paired, hands
 * over, and Cat Link is paired beside it. One car with two keys, both apps' trips under it, every piece on the server's disk byte for byte as it was sent. A receiver from 0.49.0 on
 * shows each key and trip by its app's name. The fault list of «Ошибки» (made-up codes, laid down as its handoff.js does) goes by the one that has the role, and Cat Link never
 * says `pack: null` to «Ошибки» before the server has said that there is none: it would throw its own pack away.
 *
 *   node tools/cat_link_server_check.js        RECV_ROOT=<tree>: the receiver of another tree. Node 20 or later (the receiver's own).
 */
const fs = require('fs');
const os = require('os');
const path = require('path');
const http = require('http');
const crypto = require('crypto');
const Bench = require('./lib/cat_link_bench');
const W = require('./lib/cat_link_world');

const ROOT = process.env.ROOT || path.join(__dirname, '..'), PASS = 'link-check-owner-1';
if (parseInt(process.versions.node, 10) < 20) { console.log('skip: the receiver needs Node 20 or later'); process.exit(0); }
let bad = 0;
const ok = (c, what, why) => { if (!c) bad++; console.log((c ? 'ok   ' : 'FAIL ') + what + (!c && why !== undefined ? ': ' + why : '')); };
const rm = (p) => { if (fs.lstatSync(p).isDirectory()) { fs.readdirSync(p).forEach((n) => rm(path.join(p, n))); fs.rmdirSync(p); } else fs.unlinkSync(p); };
const walk = (d) => [].concat(...fs.readdirSync(d).map((n) => { const p = path.join(d, n); return fs.statSync(p).isDirectory() ? walk(p) : [p]; }));

function ask(port, method, p, headers, body) {
    return new Promise((resolve, reject) => {
        const q = http.request({ host: '127.0.0.1', port, method, path: p, headers: Object.assign({ host: '127.0.0.1:' + port }, headers, body ? { 'content-type': 'application/x-www-form-urlencoded', 'content-length': String(Buffer.byteLength(body)), origin: 'http://127.0.0.1:' + port, 'sec-fetch-site': 'same-origin' } : {}), agent: false }, (r) => {
            const a = []; r.on('data', (d) => a.push(d)); r.on('end', () => resolve({ status: r.statusCode, headers: r.headers, text: Buffer.concat(a).toString() }));
        });
        q.on('error', reject);
        q.end(body);
    });
}
const cookie = (r, n) => { const m = [].concat(r.headers['set-cookie'] || []).map((c) => new RegExp('^' + n + '=([^;]*)').exec(c)).find((x) => x); return m ? n + '=' + m[1] : ''; };

(async () => {
    const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'catlink-srv-')), log = [];
    const V49 = (/VERSION = '([\d.]+)'/.exec(fs.readFileSync(path.join(process.env.RECV_ROOT || ROOT, 'server', 'receiver.js'), 'utf8')) || [])[1] || '0';
    const R = require(path.join(process.env.RECV_ROOT || ROOT, 'server', 'receiver.js'));
    const srv = await R.start({ env: { RECV_DATA: dir, PORT: '0', RECV_HOST: '127.0.0.1', RECV_UI_USER: 'owner', RECV_UI_PASS: PASS, RECV_TZ: 'UTC', RECV_MIN_FREE: '0' }, sink: (l) => log.push(String(l)) });
    // the owner's browser: this check's own receiver, its own made-up password
    const g = await ask(srv.port, 'GET', '/login'), tok = (/name="_csrf" value="([^"]*)"/.exec(g.text) || [])[1] || '';
    const l = await ask(srv.port, 'POST', '/login', { cookie: cookie(g, '__Host-cc_pre') }, 'user=owner&pass=' + PASS + '&_csrf=' + encodeURIComponent(tok) + '&next=%2F');
    const sid = cookie(l, '__Host-cc_sid'), csrf = JSON.parse((await ask(srv.port, 'GET', '/ui/api/app', { cookie: sid })).text).csrf;
    const web = (m, p, b) => ask(srv.port, m, p, { cookie: sid, 'x-csrf-token': csrf }, b);
    const accept = async () => { const t = (await web('GET', '/cars')).text, ids = []; t.replace(/name="id" value="([^"]+)"/g, (a, id) => { ids.push(id); return a; }); return { t, ids }; };

    const b = new Bench({ root: ROOT, linkRoot: process.env.LINK_ROOT || ROOT });
    b.srv.port = srv.port; b.srv.net = true;
    let o = null, at = 1802200000000;
    // «Ошибки»: a read of two units, and what the couriers have told it, at every step
    const FA = path.join(b.shm, 'cat-faults'), IN = path.join(b.shm, 'cat-clusters-faults', 'in.json'), told = [], early = [];
    const reads = () => { try { fs.mkdirSync(FA, 0o755); } catch (e) { /* there */ } at += 60000; const f = path.join(FA, 'out.json'); fs.writeFileSync(f + '.t', JSON.stringify({ v: 1, at, scope: 'stored', units: [[18, '000001', 'ok'], [41, null, 'silent']], list: [[18, 'ABC123', 36]], cleared: null })); fs.renameSync(f + '.t', f); return at; };
    const hear = (who) => { let j = null; try { j = JSON.parse(fs.readFileSync(IN, 'utf8')); } catch (e) { j = null; } const k = j && [who, j.link, j.at, 'pack' in j ? String(j.pack) : 'none'].join(' '); if (k && told[told.length - 1] !== k) { told.push(k); if (who === 'link' && !faults('link')) early.push(k); } return j; };
    const faults = (n) => b.asks.filter((x) => x.app === n && x.path === '/api/v1/faults' && x.st < 300).length;
    const go = async (s, ms) => { for (let i = 0; i < s * 1000 / (ms || 100); i++) { o = await b.step({ ms: ms || 100, first: i % 2 ? 'cc' : 'link' }); ['cc', 'link'].forEach((n) => { if (o[n] && o[n].thrown.length) ok(false, n + ' threw', o[n].thrown[0]); }); hear(o.link && o.link.cams && o.link.cams.faults ? 'link' : 'cc'); } };
    const drive = async () => { for (let k = 0; k < W.END * 10; k++) o = await b.step({ k }); };
    const pair = async (n) => {
        await web('POST', '/cars/open', '_=1');
        o = await b.step({ press: n === 'link' ? { link: 'code' } : { cc: 'code' } });
        for (let i = 0; i < 120 && !(o[n].up && o[n].up.code); i++) await go(0.5, 500);
        const code = o[n].up.code, page = await accept(), shown = !!code && page.t.replace(/\s|&nbsp;/g, '').indexOf(code) >= 0;
        const all = page.ids.filter((x, i, a) => a.indexOf(x) === i);
        for (const id of all) { const r = await web('POST', '/cars/approve', 'id=' + encodeURIComponent(id)); if (r.status < 400) break; }
        for (let i = 0; i < 240 && !o[n].up.paired; i++) await go(0.5, 500);
        return { shown, paired: o[n].up.paired };
    };
    try {
        // Cat Clusters' key of the bench is not known here: it pairs as it would on a first day
        await b.start('desk', { recOn: true, camsOn: false }); await b.start('link');
        await go(20);
        const a = await pair('cc');
        ok(a.shown && a.paired, 'Cat Clusters is paired: its code stands on /cars', JSON.stringify(a) + JSON.stringify(o.cc.up));
        await drive(); await go(120, 500);
        const f1 = reads(); await go(120, 500);
        ok(faults('cc') === 1 && faults('link') === 0 && told.some((x) => x.indexOf('cc done ' + f1) === 0), 'before the hand-over Cat Clusters carries the fault list', told.join(', ') + b.asks.filter((x) => /fault/.test(x.path)).map((x) => x.path + x.st));
        o = await b.step({ press: { cc: 'give' } }); ok(o.cc.press === null, 'handed over', o.cc.press); await go(2);
        o = await b.step({ press: { link: 'take' } }); ok(o.link.press === null, 'taken', o.link.press); await go(5);
        const quiet = told.length, f2 = reads(); await go(60, 500);
        ok(faults('cc') === 2 && faults('link') === 0 && told.slice(quiet).every((x) => x.indexOf('cc ') === 0), 'taken, not paired yet: still Cat Clusters, Cat Link says nothing to «Ошибки»', told.slice(quiet).join(', '));
        const c = await pair('link');
        ok(c.shown && c.paired, 'Cat Link is paired: its code stands there too', JSON.stringify(c) + JSON.stringify(o.link.up));
        const mine = told.length; b.srv.net = false; await go(20, 500);
        ok(o.link.cams && o.link.cams.faults && o.cc.given.indexOf('faults') >= 0, 'paired: the fault list is Cat Link\'s by itself', JSON.stringify(o.cc.given));
        const f3 = reads(); await go(40, 500); b.srv.net = true; await go(120, 500);
        const words = told.slice(mine).filter((x) => x.indexOf('link ') === 0), upTo = words.findIndex((x) => x.indexOf('link done ' + f3) === 0);
        // (the one that is still there goes once more, by its own key: the server knows it by its time)
        ok(faults('link') === 2 && faults('cc') === 2 && upTo >= 0 && f3 > f2, 'the next list goes by Cat Link, and «Ошибки» hears of it', faults('link') + ' ' + words.join(', '));
        ok(early.every((x) => / none$/.test(x)), 'before the server\'s first answer not a word about a pack', early.join(', '));
        await drive(); await go(300, 500);
        const sent = (n) => b.asks.filter((x) => x.app === n && x.sha && x.st < 300), files = walk(dir);
        const sums = files.map((f) => crypto.createHash('sha256').update(fs.readFileSync(f)).digest('hex'));
        ok(sent('cc').length > 1 && sent('link').length > 1 && o.link.unsent === 0, 'both sent a drive', sent('cc').length + ', ' + sent('link').length + ', waits ' + o.link.unsent);
        ok(sent('cc').concat(sent('link')).every((x) => sums.indexOf(x.sha) >= 0), 'every piece lies on the server byte for byte');
        const keys = files.filter((f) => /keys\.json$/.test(f)).map((f) => fs.readFileSync(f, 'utf8')).join('\n'), cars = Array.from(new Set(b.asks.map((x) => x.car).filter((x) => x)));
        ok(cars.length === 1, 'one car', cars.join());
        const ks = b.asks.filter((x) => x.pair).map((x) => x.app + ' ' + x.pair.key_sha256).filter((x, i, y) => y.indexOf(x) === i);
        ok(ks.length === 2 && ks[0].split(' ')[1] !== ks[1].split(' ')[1] && ks.every((x) => keys.indexOf(x.split(' ')[1]) >= 0), 'two keys under it', ks.length);
        const page = (await web('GET', '/cars')).text, api = JSON.parse((await web('GET', '/ui/api/cars')).text), named = JSON.stringify(api);
        if (/^0\.(49|[5-9]\d)\./.test(V49)) {
            ok(/"app":"0\.1\.0","name":"Cat Link"/.test(named) && /"name":"Cat Clusters"/.test(named) && /"cc":"0\.\d+\.\d+"/.test(named) && page.indexOf('Cat Link') >= 0, '«Машины»: both keys with their apps\' names', named.slice(0, 400));
            const tl = JSON.parse((await web('GET', '/ui/api/trips')).text).trips, by = [];
            for (const t of tl) by.push((/"by":"([^"]*)"/.exec((await web('GET', '/ui/api/trip?car=' + t.car + '&id=' + t.trip + '&trip=' + t.trip)).text) || [])[1]);
            ok(tl.length === 2 && by.sort().join() === 'Cat Clusters,Cat Link', 'two trips, each under the name of the app that recorded it', by.join());
        } else console.log('info receiver ' + V49 + ' knows no names of apps: RECV_ROOT=<tree of 0.49.0> for that');
        ok(sent('link').map((x) => x.sha).every((x, i, y) => y.indexOf(x) === i) && sums.filter((x) => sent('link').some((y) => y.sha === x)).length === sent('link').length, 'Cat Link\'s trip lies there once', sent('link').length);
        ok(!log.some((x) => /\b10\.0\d{3,}/.test(x)), 'no position in the server\'s log');
    } catch (e) { ok(false, 'the story', e && e.stack); }
    b.end();
    await srv.close();
    rm(dir);
    console.log(bad ? '\n' + bad + ' failed' : '\nall ok');
    process.exit(bad ? 1 : 0);
})().catch((e) => { console.log('FAIL ' + (e && e.stack || e)); process.exit(1); });
