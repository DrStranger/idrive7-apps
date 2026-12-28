'use strict';
/**
 * faults_job_check.js - the way of a fault list from the app Faults to the owner's server and of the texts back: apps/cat_faults/handoff.js,
 * shared/faults_job.js and the POST of shared/rec_upload.js. Invented codes and texts only.
 *
 *   node tools/faults_job_check.js [--verbose]        exit 1 on any failure
 *
 *   1. what counts as a list, what as texts: every member spoiled in turn     2. whose file: links, folders, sizes, kinds
 *   3. one list, one request; each answer's rule; a restart in the middle; why there is no text, and asked again     4. nothing without a server, nothing without Faults
 *   5. over a real TLS connection: the bytes of the request, the answer in the other app
 *   6. neither side can reach the clear or the car
 * Node 8 or later (part 5 needs the openssl command, or TEST_PKI_DIR: tools/lib/test_pki.js).
 */
const fs = require('fs');
const os = require('os');
const path = require('path');
const https = require('https');
const { execFileSync } = require('child_process');

const ROOT = path.resolve(__dirname, '..'), SHARED = path.join(ROOT, 'shared'), APP = path.join(ROOT, 'apps', 'cat_faults');
const FaultsJob = require(path.join(SHARED, 'faults_job.js'));
const Uploader = require(path.join(SHARED, 'rec_upload.js'));
const { Handoff } = require(path.join(APP, 'handoff.js'));
const testPki = require('./lib/test_pki.js');

const VERBOSE = process.argv.indexOf('--verbose') >= 0;
const TMP = fs.mkdtempSync(path.join(os.tmpdir(), 'faults_job-'));
const HOUR = 3600000, DAY = 86400000, T0 = 1798228800000;
let good = 0, bad = 0, partAt = 0, n = 0;
function ok(cond, what, seen) {
    if (cond) { good++; if (VERBOSE) console.log('ok   ' + what); return; }
    bad++;
    console.log('FAIL ' + what + (seen === undefined ? '' : '\n     ' + JSON.stringify(seen).slice(0, 700)));
}
const part = (name) => { console.log('ok   ' + name + ' (' + (good - partAt) + ' checks)'); partAt = good; };
const same = (a, b) => JSON.stringify(a) === JSON.stringify(b);
const wait = (ms) => new Promise((r) => setTimeout(r, ms));
const until = async (fn) => { for (let i = 0; i < 1500; i++) { const v = fn(); if (v) return v; await wait(10); } return null; };

// the job's own clock, moved by hand
let shift = 0;
const hrtime = process.hrtime;
process.hrtime = (from) => { const t = hrtime(from); return from ? t : [t[0] + Math.round(shift / 1000), t[1]]; };

const LIST = () => ({
    v: 1, at: T0, scope: 'stored', units: [[18, '0F26E8', 'ok'], [41, null, 'refused'], [99, null, 'silent'], [64, null, 'ok']],
    list: [[18, '140110', 9], [64, '80402F', 40]], cleared: { at: T0 - 100000, units: [18, 64] },
});
const READ = (at) => ({
    at, scope: 'stored', complete: true, over: false, units: [{ a: 18, type: '0F26E8', how: 'ok' }, { a: 41, type: null, how: 'refused' }],
    list: [{ a: 18, code: '140110', st: 9 }],
});

/** The link as the job sees it: what is sent is kept, the next answer is `answers`' first (else no answer). */
function world(o) {
    const x = o || {}, dir = x.dir || path.join(TMP, 'w' + (++n)), w = { dir, sent: [], answers: [], logs: [], nudged: 0, view: x.view !== undefined ? x.view : { host: 'rec.test', paired: true }, job: null, jobs: [] };
    if (!x.dir) { fs.mkdirSync(dir); fs.mkdirSync(path.join(dir, 'shm')); fs.mkdirSync(path.join(dir, 'data')); fs.mkdirSync(path.join(dir, 'faults')); }
    const log = {}; ['info', 'warn', 'error'].forEach((l) => { log[l] = (t) => w.logs.push(l + ' ' + t); });
    w.log = log;
    const up = { addJob: (j) => { w.jobs.push(j); return () => { w.jobs.splice(w.jobs.indexOf(j), 1); }; }, nudge: () => { w.nudged++; }, view: () => w.view };
    w.shm = path.join(dir, 'shm');
    w.other = new Handoff({ dataDir: path.join(dir, 'faults'), log, base: w.shm });
    w.job = new FaultsJob({ up, dataDir: path.join(dir, 'data'), log, base: w.shm });
    w.out = path.join(w.shm, 'cat-faults', 'out.json');
    w.in = path.join(w.shm, 'cat-clusters-faults', 'in.json');
    w.put = (j) => { try { fs.mkdirSync(path.dirname(w.out), 0o755); } catch (e) { /* there */ } fs.writeFileSync(w.out + '.tmp', typeof j === 'string' ? j : JSON.stringify(j)); fs.renameSync(w.out + '.tmp', w.out); };
    /** The link's turn: runs the job when it is due. -> was it? */
    w.turn = async () => {
        const j = w.jobs[0], due = j ? j.dueIn() : null;
        if (due === null || due > 0) return false;
        await j.run((p, opts) => { w.sent.push({ path: p, body: opts.post.toString('utf8'), max: opts.max }); return Promise.resolve(Object.assign({ status: 0, json: null, body: null, retryAfter: null, err: null }, w.answers.shift() || { err: { code: 'ECONNREFUSED' } })); });
        await w.job.writing;
        return true;
    };
    w.start = () => { w.job.start(); return w; };
    return w;
}
const OK = (texts) => ({ status: 200, json: { ok: true, v: 1, stored: 'new', texts: texts || {} } });

/* ---------------- 1 ---------------- */
function shapes() {
    const L = FaultsJob.listOf;
    ok(same(L(LIST()), LIST()), 'a list as Faults writes it comes through member by member', L(LIST()));
    ok(L(Object.assign(LIST(), { cleared: null })) && L(Object.assign(LIST(), { scope: 'all', list: [] })), 'no clear, no entries, the wide scope');
    const more = Object.assign(LIST(), { vin: 'x', cmd: 'clear', path: '/etc/passwd' });
    more.cleared.extra = 1;
    ok(same(L(more), LIST()), 'members nobody asked for are left out', L(more));
    const wrong = {
        v: [0, 2, '1', null, undefined], at: [0, -1, 1.5, '5', null, T0 / 1000, 1e300, 1577836799999, 4102444800001, undefined], scope: ['x', 1, null, undefined, 'ALL'],
        units: [null, {}, [], 'x', [[18]], [[18, null, 'ok', 1]], [[256, null, 'ok']], [[-1, null, 'ok']], [['18', null, 'ok']], [[18, 'abc', 'ok']], [[18, '0f26e8', 'ok']], [[18, null, 'fine']], [[18, null, 'ok'], [18, null, 'ok']],
            Array.from({ length: 129 }, (_, i) => [i, null, 'ok']), [[18, null, 'constructor']], [null]],
        list: [null, {}, 'x', [[18, '140110']], [[41, '140110', 9]], [[7, '140110', 9]], [[18, '14011', 9]], [[18, '14011g', 9]], [[18, 140110, 9]], [[18, '140110', 256]], [[18, '140110', -1]], [[18, '140110', '9']],
            [[18, '140110', 9], [18, '140110', 8]], Array.from({ length: 1001 }, (_, i) => [18, ('00000' + i.toString(16).toUpperCase()).slice(-6), 9]), [{ 0: 18, 1: '140110', 2: 9, length: 3 }]],
        cleared: [undefined, 0, 'x', [], {}, { at: T0, units: [] }, { at: T0 + 1, units: [18] }, { at: '5', units: [18] }, { at: T0 - 1, units: [18, 18] }, { at: T0 - 1, units: [300] }, { at: T0 - 1, units: 'x' }],
    };
    Object.keys(wrong).forEach((k) => wrong[k].forEach((v) => { const j = LIST(); j[k] = v; ok(L(j) === null, 'refused whole: ' + k + ' ' + JSON.stringify(v), L(j)); }));
    [null, 5, 'x', [], [LIST()]].forEach((v) => ok(L(v) === null, 'refused whole: ' + JSON.stringify(v).slice(0, 40)));

    const X = FaultsJob.textsOf, list = LIST().list, t = (x, v) => X({ v: v === undefined ? 1 : v, texts: x }, list);
    ok(same(t({ '18:140110': { ru: 'Проба', sure: 'known', care: 'soon', by: 'table' } }), { '18:140110': { ru: 'Проба', sure: 'known', care: 'soon', by: 'table' } }), 'a text for a code of the list');
    ok(['bmw', 'claude'].every((by) => t({ '18:140110': { ru: 'Проба', sure: 'likely', care: null, by } })['18:140110'].by === by), 'and whose words they are: a guess says so on the page');
    ok(same(t({ '18:140110': { ru: 'Проба', sure: 'certain', care: 'run', by: 'me' } }), { '18:140110': { ru: 'Проба', sure: 'likely', care: null, by: null } }), 'words we do not know become the careful ones');
    ok(same(t({ '19:140110': { ru: 'Проба' }, '18:999999': { ru: 'Проба' }, __proto__: { ru: 'x' } }), {}), 'a text for a code nobody asked about is dropped');
    [{ ru: '' }, { ru: '  ' }, { ru: 5 }, { ru: 'x'.repeat(301) }, 'Проба', null, []].forEach((v) => ok(same(t({ '18:140110': v }), {}), 'not a text: ' + JSON.stringify(v).slice(0, 30)));
    ok(same(t({ '18:140110': { ru: 'Проба' } }, 2), {}) && same(X(null, list), {}) && same(X({ v: 1, texts: [] }, list), {}), 'another version, no answer, no texts: none');
    const many = [], big = {};
    for (let i = 0; i < 1000; i++) { const c = ('00000' + i.toString(16).toUpperCase()).slice(-6); many.push([18, c, 9]); big['18:' + c] = { ru: 'ю'.repeat(300), sure: 'known', care: 'soon' }; }
    const got = X({ v: 1, texts: big }, many), size = Buffer.byteLength(JSON.stringify({ v: 1, at: T0, texts: got }));
    ok(size < 256 * 1024 && size > 200 * 1024, 'too many texts: as many as the other app takes', size);
    part('1. what is a list, what is a text');
}

/* ---------------- 2 ---------------- */
async function whose() {
    const looked = (w) => { w.job.stamp = null; w.job._look(); return !!w.job.out; };
    let w = world().start();
    w.put(LIST()); ok(looked(w), 'a plain file in a plain folder is read');
    w = world().start(); w.put('{"v":1'); ok(!looked(w), 'half a file');
    w = world().start(); w.put('x'.repeat(65537)); ok(!looked(w), 'over 64 KiB');
    w = world().start(); w.put(JSON.stringify(LIST()) + ' '.repeat(65536 - JSON.stringify(LIST()).length)); ok(looked(w), 'exactly 64 KiB');
    w = world().start(); w.put(''); ok(!looked(w), 'an empty file');
    w = world().start(); w.put(LIST()); fs.renameSync(w.out, w.out + '2'); fs.symlinkSync(w.out + '2', w.out); ok(!looked(w), 'a link instead of the file');
    w = world().start(); w.put(LIST()); fs.renameSync(path.dirname(w.out), path.dirname(w.out) + '2'); fs.symlinkSync(path.dirname(w.out) + '2', path.dirname(w.out)); ok(!looked(w), 'a link instead of the folder');
    w = world().start(); w.put(LIST()); fs.chmodSync(path.dirname(w.out), 0o777); ok(!looked(w), 'a folder everybody can write to');
    w = world().start(); w.put(LIST()); fs.chmodSync(path.dirname(w.out), 0o775); ok(!looked(w), 'a folder a group can write to');
    w = world().start(); fs.mkdirSync(path.dirname(w.out)); fs.mkdirSync(w.out); ok(!looked(w), 'a folder instead of the file');
    w = world().start(); fs.mkdirSync(path.dirname(w.out)); execFileSync('mkfifo', [w.out]); ok(!looked(w), 'a pipe instead of the file: not waited for');
    w = world().start(); w.put(LIST());
    const st = fs.fstatSync;
    fs.fstatSync = (fd) => { const s = st(fd); s.uid += 1; return s; };
    ok(!looked(w), 'a file of another owner than its folder'); fs.fstatSync = st;

    // our own folder
    w = world().start(); fs.mkdirSync(path.join(w.dir, 'else')); fs.symlinkSync(path.join(w.dir, 'else'), path.dirname(w.in));
    w.put(LIST()); looked(w); w.answers.push(OK({ '18:140110': { ru: 'Проба' } })); await w.turn();
    ok(!fs.readdirSync(path.join(w.dir, 'else')).length && !w.job.out, 'our folder is a link of somebody: nothing is written through it, the list counts as sent', w.logs);
    w = world().start(); fs.mkdirSync(path.dirname(w.in)); fs.chmodSync(path.dirname(w.in), 0o777);
    w.put(LIST()); looked(w); w.answers.push(OK({ '18:140110': { ru: 'Проба' } })); await w.turn();
    ok(!fs.existsSync(w.in), 'our folder is open to everybody: nothing is written there');
    w = world().start(); const mask = process.umask(0o077);
    w.put(LIST()); looked(w); w.answers.push(OK({ '18:140110': { ru: 'Проба' } })); await w.turn(); process.umask(mask);
    ok((fs.statSync(w.in).mode & 0o777) === 0o644 && (fs.statSync(path.dirname(w.in)).mode & 0o777) === 0o755 && (fs.statSync(w.job.file).mode & 0o777) === 0o600,
        'the texts can be read by the other app, our own notes by nobody else, whatever the umask');
    part('2. whose file it is');
}

/* ---------------- 3 ---------------- */
async function rules() {
    let w = world().start();
    ok(w.jobs.length === 1 && w.jobs[0].name === 'faults' && w.jobs[0].low === true && w.jobs[0].dueIn() === null, 'one low job, nothing to do');
    ok(w.other.publish(READ(T0), { at: T0 - 5000, units: [18] }), 'Faults hands a read on');
    w.job._look();
    ok(w.nudged === 1 && w.jobs[0].dueIn() === 0, 'seen: due at once');
    w.answers.push(OK({ '18:140110': { ru: 'Проба пера', sure: 'known', care: 'show', by: 'claude' } }));
    await w.turn();
    ok(w.sent.length === 1 && w.sent[0].path === '/api/v1/faults' && w.sent[0].max === 262144 &&
        w.sent[0].body === '{"v":1,"at":' + T0 + ',"scope":"stored","units":[[18,"0F26E8","ok"],[41,null,"refused"]],"list":[[18,"140110",9]],"cleared":{"at":' + (T0 - 5000) + ',"units":[18]}}', 'the body, byte for byte', w.sent);
    ok(w.other.take((k) => k === '18:140110') && same(w.other.texts(), { '18:140110': { ru: 'Проба пера', sure: 'known', care: 'show', by: 'claude' } }), 'the text is in the other app', w.other.texts());
    ok(!w.other.take(() => true), 'and is taken once');
    w.job._look(); w.job.stamp = null; w.job._look();
    ok(!(await w.turn()) && w.sent.length === 1, 'the same list is not sent again');
    w.other.publish(READ(T0), null); w.job._look();
    ok(!(await w.turn()) && w.sent.length === 1, 'nor the same `at` in a new file');
    // the app starts anew, shared memory is empty (a restart of the head unit)
    fs.unlinkSync(w.in); fs.unlinkSync(w.out);
    let v = world({ dir: w.dir }).start();
    ok(fs.existsSync(v.in) && JSON.parse(fs.readFileSync(v.in, 'utf8')).at === T0, 'after a restart the last texts are there again');
    v.other.publish(READ(T0), null); v.job._look();
    ok(!(await v.turn()), 'and the list that was sent is not sent again');
    ok(!w.logs.concat(v.logs).some((l) => /140110|0F26E8|Проба|rec\.test/.test(l)), 'no code, text or address in the log', w.logs);

    for (const s of [201, 204, 400, 409, 411, 413, 415, 422]) {
        w = world().start(); w.put(LIST()); w.job._look(); w.answers.push({ status: s });
        await w.turn(); shift += 40 * DAY; w.job.stamp = null; w.job._look();
        ok(!(await w.turn()) && w.sent.length === 1, s + ': never again for this read');
        w.put(Object.assign(LIST(), { at: T0 + 60000 })); w.job._look(); w.answers.push(OK());
        ok((await w.turn()) && w.sent.length === 2, s + ': the next read goes at once');
    }
    for (const s of [404, 405, 302, 451]) {
        w = world().start(); w.put(LIST()); w.job._look(); w.answers.push({ status: s });
        await w.turn(); shift += 23 * HOUR;
        ok(!(await w.turn()), s + ': kept, not asked again for a day');
        w.put(Object.assign(LIST(), { at: T0 + 60000 })); w.job._look();
        ok(!(await w.turn()), s + ': a newer read waits too');
        shift += 1.1 * HOUR; w.answers.push(OK());
        ok((await w.turn()) && w.sent.length === 2 && JSON.parse(w.sent[1].body).at === T0 + 60000, s + ': then the newest goes, only it', w.sent);
        ok(!(await w.turn()), s + ': and nothing after it');
    }
    w = world().start(); w.put(LIST()); w.job._look(); w.answers.push({ status: 404, json: { error: 'none_yet' }, retryAfter: HOUR });
    await w.turn(); shift += 0.9 * HOUR; const early = await w.turn(); shift += 0.2 * HOUR; w.answers.push(OK());
    ok(!early && await w.turn(), 'a server that says when: then (an hour at least)');
    for (const a of [{ status: 401 }, { status: 403 }, { status: 429 }, { status: 500 }, { status: 503 }, { status: 507 }, { err: { code: 'ETIMEDOUT' } }]) {
        w = world().start(); w.put(LIST()); w.job._look();
        for (let i = 0; i < 5; i++) { w.answers.push(a); await w.turn(); }
        const five = w.sent.length === 5 && w.jobs[0].dueIn() === 0;
        w.answers.push(a); await w.turn(); shift += 0.9 * HOUR;
        const rest = !(await w.turn()); shift += 0.2 * HOUR; w.answers.push(OK()); await w.turn();
        ok(five && rest && w.sent.length === 7 && !(await w.turn()), JSON.stringify(a) + ': again as the link allows, after six an hour\'s rest, until it is there', w.sent.length);
    }
    w = world().start(); w.put(LIST()); w.job._look(); w.answers.push({ status: 200, err: { code: 'EMSGSIZE' } }); await w.turn();
    ok(!(await w.turn()) && !w.job.out, 'an answer too long: the list has arrived, no texts');
    w = world().start(); w.put(LIST()); w.job._look(); w.answers.push({ status: 200, body: Buffer.from('<html>') }); await w.turn();
    ok(!(await w.turn()), 'an answer that is no JSON: the same');

    // killed between the look and the answer
    w = world().start(); w.put(LIST()); w.job._look(); await w.job.writing; w.job.stop(); fs.unlinkSync(w.out);
    v = world({ dir: w.dir }).start(); v.answers.push(OK());
    ok((await v.turn()) && same(JSON.parse(v.sent[0].body), LIST()), 'a list that waited goes after a restart, though shared memory has forgotten it', v.sent);
    // a newer read while the older one is on its way
    w = world().start(); w.put(LIST()); w.job._look();
    const j = w.jobs[0], run = j.run((p, o) => { w.put(Object.assign(LIST(), { at: T0 + 1000 })); w.job._look(); return Promise.resolve({ status: 200, json: { v: 1, texts: {} }, err: null }); });
    ok(j.dueIn() === null, 'one request at a time'); await run; await w.job.writing; w.answers.push(OK());
    ok((await w.turn()) && JSON.parse(w.sent[0].body).at === T0 + 1000, 'a newer read that came meanwhile is sent after it', w.sent);
    // our own notes spoiled
    for (const text of ['', '{', '[]', '{"v":1,"done":"x","out":{"v":1},"back":5}', '{"v":1,"done":0,"out":null,"back":{"at":' + T0 + ',"texts":[]}}']) {
        w = world(); fs.writeFileSync(w.job.file, text); w.start(); w.put(LIST()); w.job._look(); w.answers.push(OK());
        ok((await w.turn()) && !(await w.turn()), 'our notes spoiled (' + (text.slice(0, 12) || 'empty') + '): begun anew');
    }
    // no room on the disk
    w = world().start(); fs.chmodSync(path.join(w.dir, 'data'), 0o500); w.put(LIST()); w.job._look(); w.answers.push(OK()); await w.turn();
    ok(!(await w.turn()) && w.sent.length === 1 && w.logs.some((l) => /not kept/.test(l)), 'notes that cannot be written: still once in this run', w.logs); fs.chmodSync(path.join(w.dir, 'data'), 0o700);
    // a get that throws
    w = world().start(); w.put(LIST()); w.job._look();
    let threw = false; try { await w.jobs[0].run(() => Promise.reject(new Error('boom'))); } catch (e) { threw = true; }
    ok(!threw && w.jobs[0].dueIn() > 0, 'a failure inside: an hour\'s rest, nothing thrown');
    part('3. one list, one request');
}

/* ---------------- 3b ---------------- */
/** Why there is no text: what the server says of it, and the same list asked about again. */
async function reasons() {
    const N = FaultsJob.noneOf, list = [[18, '140110', 9], [64, '80402F', 40], [99, 'ABC001', 8]], t = { ru: 'Проба', sure: 'known', care: null, by: 'bmw' };
    ok(same(N({ v: 1, none: { '18:140110': 'soon', '64:80402F': 'bmw', '99:ABC001': 'run', '1:ABCDEF': 'bmw', __proto__: 'bmw' } }, list, { '64:80402F': t }), { '18:140110': 'soon' }), 'why: words of ours, for codes of the list that have no text');
    ok([null, {}, { v: 2, none: { '18:140110': 'soon' } }, { v: 1, none: ['soon'] }, { v: 1, none: { '18:140110': ['soon'] } }].every((x) => same(N(x, list, {}), {})), 'anything else is nothing');
    const LONG = Object.assign(LIST(), { list: [[18, '140110', 9], [64, '80402F', 40]] }), SAID = (texts, none) => ({ status: 200, json: { ok: true, v: 1, stored: 'same', texts, none } });
    let w = world().start(); w.put(LONG); w.job._look();
    ok(w.other.take(() => true) && w.other.why('18:140110', T0) === 'wait' && w.other.why('18:140110', T0 + 1) === 'wait', 'a list that waits: the page says so');
    w.answers.push({ status: 503 }); await w.turn();
    ok(w.other.take(() => true) && w.other.why('18:140110', T0) === 'late', 'the server did not take it: that');
    w.answers.push(SAID({}, { '18:140110': 'soon', '64:80402F': 'many' })); await w.turn();
    ok(w.other.take(() => true) && w.other.why('18:140110', T0) === 'soon' && w.other.why('64:80402F', T0) === 'many' && w.other.why('99:ABC001', T0) === 'server' && w.other.why('18:140110', T0 + 1) === 'wait', 'it is there: each code has its own reason; a newer list waits');
    ok(w.sent.length === 2 && w.jobs[0].dueIn() > 19 * 60000 && !w.job.out, 'one that the server looks for: asked again in twenty minutes');
    shift += 21 * 60000; w.answers.push(SAID({ '18:140110': t }, { '64:80402F': 'many' }));
    ok((await w.turn()) && w.sent[2].body === w.sent[1].body && w.other.take(() => true) && w.other.texts()['18:140110'].ru === 'Проба', '... the same list, and its text comes to the page by itself', w.sent);
    shift += 40 * DAY; ok(!(await w.turn()) && w.jobs[0].dueIn() === null, '... then nothing more');
    // never found; a restart in the middle
    w = world().start(); w.put(LONG); w.job._look(); w.answers.push(SAID({ '64:80402F': t }, { '18:140110': 'held' })); await w.turn();
    let v = world({ dir: w.dir }).start();
    ok(v.jobs[0].dueIn() > 19 * 60000 && v.other.take(() => true) && v.other.why('18:140110', T0) === 'held', 'after a restart it is still known');
    let times = 0;
    for (const h of [0.4, 2.1, 12.1]) { shift += h * HOUR; v.answers.push(times === 1 ? { status: 503 } : SAID({}, { '18:140110': 'held', '64:80402F': 'server' })); if (await v.turn()) times++; }
    shift += 40 * DAY;
    ok(times === 3 && !(await v.turn()), 'three times in all, whatever the answers are', times);
    const last = JSON.parse(fs.readFileSync(v.in, 'utf8'));
    ok(last.link === 'done' && last.texts['64:80402F'].ru === 'Проба' && !last.none['64:80402F'], 'a text that was there stays, whatever a later answer lacks', last);
    // a newer read ends it
    w = world().start(); w.put(LONG); w.job._look(); w.answers.push(SAID({}, { '18:140110': 'soon' })); await w.turn();
    w.put(Object.assign({}, LONG, { at: T0 + 1000 })); w.job._look(); w.answers.push(SAID({}, {})); await w.turn(); shift += DAY;
    ok(w.sent.length === 2 && !(await w.turn()), 'a newer read takes its place');
    part('3b. why there is no text');
}

/* ---------------- 4 ---------------- */
async function nothing() {
    for (const view of [null, { host: '', paired: false }, { host: 'rec.test', paired: false }]) {
        const w = world({ view }).start(); w.other.publish(READ(T0), null); w.job._look();
        ok(!(await w.turn()) && !w.job.out && !fs.existsSync(w.job.file) && !fs.existsSync(path.dirname(w.in)) && !w.logs.length, 'no paired server (' + JSON.stringify(view) + '): not looked at, nothing written');
        ok(w.other.take(() => true) === false && w.other.why('18:140110', T0) === 'wait', '... and nothing is said yet: right after a start nobody knows');
        w.job._look();
        ok(!(await w.turn()) && !w.job.out && !fs.existsSync(w.job.file) && !w.logs.length && fs.readFileSync(w.in, 'utf8') === '{"v":1,"at":0,"texts":{},"link":"off","none":{}}', 'still none 15 s later: the other app is told so, the list is not looked at', w.logs);
        ok(w.other.take(() => true) && w.other.why('18:140110', T0) === 'off', '... and says that no server is linked');
        w.view = { host: 'rec.test', paired: true }; w.job._look(); w.answers.push(OK());
        w.other.take(() => true); ok(w.other.why('18:140110', T0) === 'wait', 'paired later: on its way');
        ok(await w.turn(), 'paired later: the list that is there goes');
        ok(w.other.take(() => true) && w.other.why('18:140110', T0) === 'server', '... and the server knows nothing of it');
    }
    let w = world().start(); w.job._look();
    ok(!(await w.turn()) && !w.logs.length && !fs.existsSync(w.job.file) && same(fs.readdirSync(w.shm), []), 'no Faults: nothing at all');
    w.job.stop(); ok(!w.jobs.length && w.job.timer === null, 'stopped: no job, no timer');
    w = world(); w.job.up = null; w.job.start(); ok(!w.jobs.length, 'no link: not started');
    // a list over the caps, a demo, a broken read are never handed on
    w = world();
    ok(!w.other.publish(Object.assign(READ(T0), { complete: false }), null) && !w.other.publish(Object.assign(READ(T0), { over: true }), null) && !fs.existsSync(w.out), 'a read that broke off or was cut is not handed on');
    // nobody answers at all: Cat Clusters is not there, or an older one
    w = world(); w.other.publish(READ(T0), null);
    ok(w.other.why('18:140110', T0) === 'wait', 'no Cat Clusters: at first nobody knows'); shift += 41000;
    ok(w.other.why('18:140110', T0) === 'nobody', '... then the page may say so'); w.other.opened();
    ok(w.other.why('18:140110', T0) === 'wait', '... and it gets its time again when the page is opened');
    fs.mkdirSync(path.dirname(w.in)); fs.writeFileSync(w.in, JSON.stringify({ v: 1, at: T0, texts: { '18:140110': { ru: 'Проба', sure: 'known', care: null, by: 'bmw' } } })); shift += 41000;
    ok(w.other.take(() => true) && w.other.texts()['18:140110'].ru === 'Проба' && w.other.why('18:140111', T0) === 'nobody', 'an older Cat Clusters: its texts are taken, and it says nothing of the way');
    part('4. nothing without a server, nothing without Faults');
}

/* ---------------- 5 ---------------- */
async function wire() {
    const pki = testPki.make({ host: 'rec.test' });
    if (!pki) { ok(false, 'no test certificate: ' + testPki.why); return; }
    const reqs = [], replies = [];
    const srv = https.createServer({ key: pki.ok.key, cert: pki.ok.cert }, (req, res) => {
        const b = []; req.on('data', (c) => b.push(c)); req.on('end', () => {
            reqs.push({ method: req.method, url: req.url, headers: req.headers, body: Buffer.concat(b).toString('utf8') });
            const r = replies.shift() || [500, {}]; const t = JSON.stringify(r[1]);
            res.writeHead(r[0], { 'content-type': 'application/json', 'content-length': Buffer.byteLength(t) }); res.end(t);
        });
    });
    await new Promise((r) => srv.listen(0, '127.0.0.1', r));
    const key = Uploader.urlB64(Buffer.alloc(32, 7)), w = world(), car = path.join(w.dir, 'data');
    fs.mkdirSync(path.join(car, 'rec'));
    fs.writeFileSync(path.join(car, 'uplink.json'), JSON.stringify({ interface: 'vethuplink', ip: '127.0.0.1', prefix: 28, router: '127.0.0.1', dns: ['10.9.9.9'], leaseSeconds: 3600, updated: 1 }));
    fs.writeFileSync(path.join(car, 'rec', 'server.json'), JSON.stringify({ v: 1, host: 'rec.test', port: srv.address().port, prefix: '', key, paired: true, ip: null }));
    const make = (carId) => new Uploader({
        carId, dataDir: car, dir: path.join(car, 'rec'), log: w.log, version: '0.40.0', ca: pki.ca, bindLocal: false, now: () => T0 + 5000.4,
        globalLeasePath: path.join(car, 'none.json'), statusPath: path.join(car, 'none2.json'), resolve4: (servers, host, cb) => { setImmediate(() => cb(null, ['127.0.0.1'])); return () => {}; },
    });
    let up = make(() => 'car-3f9a2c');
    let job = new FaultsJob({ up, dataDir: car, log: w.log, base: w.shm });
    replies.push([200, { ok: true, v: 1, stored: 'new', texts: { '18:140110': { ru: 'Проба пути', sure: 'likely', care: null, by: 'table' } } }]);
    w.other.publish(READ(T0), null);
    up.start(); job.start();
    const took = await until(() => { job._look(); w.other.take(() => true); return Object.keys(w.other.texts()).length; });
    ok(took && w.other.texts()['18:140110'].ru === 'Проба пути', 'the whole way: a read in Faults, a request, its text back in Faults', w.logs);
    const r = reqs[0] || { headers: {} }, h = r.headers;
    ok(r.method === 'POST' && r.url === '/api/v1/faults' && h.authorization === 'Bearer ' + key && h['x-car-id'] === 'car-3f9a2c' && h['x-car-now'] === String(T0 + 5000) &&
        h['content-type'] === 'application/json' && h['content-length'] === String(Buffer.byteLength(r.body)) && !h['transfer-encoding'] && /^cat-clusters\/0\.40\.0 node\//.test(h['user-agent']), 'its head', r);
    ok(r.body === '{"v":1,"at":' + T0 + ',"scope":"stored","units":[[18,"0F26E8","ok"],[41,null,"refused"]],"list":[[18,"140110",9]],"cleared":null}', 'its body', r.body);
    await job.writing; await wait(100);
    ok(reqs.length === 1 && !w.logs.some((l) => l.indexOf(key) >= 0 || /140110|Проба/.test(l)), 'once; no key, code or text in the log', w.logs);
    // what the link refuses to post, beside a plain GET that is as it was
    job.stop();
    const ask = (u, p, opts) => new Promise((done) => { const off = u.addJob({ name: 'probe', dueIn: () => 0, run: (get) => get(p, opts).then((a) => { off(); done(a); }) }); u.nudge(); });
    for (const post of [Buffer.alloc(0), Buffer.alloc(65537), 'text', null, {}, 5]) { const a = await ask(up, '/api/v1/faults', { post }); ok(a.err && a.err.code === 'EINVAL', 'not posted: ' + (Buffer.isBuffer(post) ? post.length + ' bytes' : JSON.stringify(post)), a); await wait(5); }
    ok(reqs.length === 1, 'and nothing of it reached the server');
    up.stop(); up = make(() => 'car-3f9a2c'); up.start();
    replies.push([200, { ok: true }]);
    const g = await ask(up, '/api/v1/probe', {});
    ok(g.status === 200 && reqs[1].method === 'GET' && !reqs[1].body && !('content-length' in reqs[1].headers) && !('x-car-id' in reqs[1].headers) && !('content-type' in reqs[1].headers), 'a job\'s GET is as before', reqs[1]);
    up.stop(); up = make(() => null); up.start();
    const none = await ask(up, '/api/v1/faults', { post: Buffer.from('{}') });
    ok(none.err && none.err.code === 'EINVAL' && reqs.length === 2, 'no id of the car yet: not posted', none);
    up.stop(); srv.close(); testPki.cleanup(pki);
    part('5. over a real connection');
}

/* ---------------- 6 ---------------- */
function walls() {
    const text = fs.readFileSync(path.join(SHARED, 'faults_job.js'), 'utf8'), hand = fs.readFileSync(path.join(APP, 'handoff.js'), 'utf8');
    const req = (t) => (t.match(/require\('([^']+)'\)/g) || []).map((x) => x.slice(9, -2)).sort();
    ok(same(req(text), ['./rec_store', 'fs', 'path']), 'the carrier requires files and the recorder\'s formats, no transport', req(text));
    ok(same(req(hand), ['./files', './mono', 'fs', 'path']), 'nor does the other side', req(hand));
    ok(!/child_process|eval\(|new Function|InternalTasu|UDS|\b14 ?FF/i.test(text.replace(/\/\*[\s\S]*?\*\//g, '')), 'and nothing in it runs or sends to the car');
    const spec = JSON.parse(fs.readFileSync(path.join(ROOT, 'apps', 'cat_clusters', 'app.json'), 'utf8')), main = fs.readFileSync(path.join(ROOT, 'apps', 'cat_clusters', 'main.js'), 'utf8');
    ok(spec.shared.filter((x) => x === 'faults_job.js').length === 1 && (main.match(/faults_job'/g) || []).length === 1, 'Cat Clusters packs it and starts it once');
    ok(!spec.shared.some((x) => /^(clear|uds|link)\.js$/.test(x)) && fs.readdirSync(APP).indexOf('faults_job.js') < 0, 'the clear is not in Cat Clusters, the network not in Faults');
    part('6. what neither side can do');
}

(async () => {
    process.on('unhandledRejection', (e) => { ok(false, 'unhandled: ' + (e && e.stack || e)); });
    shapes(); await whose(); await rules(); await reasons(); await nothing(); await wire(); walls();
})().catch((e) => ok(false, 'the check itself: ' + (e && e.stack || e))).then(() => {
    try { execFileSync('chmod', ['-R', 'u+rwx', TMP]); execFileSync('rm', ['-rf', TMP]); } catch (e) { /* left */ }
    console.log(good + ' ok, ' + bad + ' failed');
    process.exit(bad ? 1 : 0);
});
