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
 *   7. the private pack (invented texts): its form, fetched once, handed over once, thrown away
 * Node 8 or later (part 5 needs the openssl command, or TEST_PKI_DIR: tools/lib/test_pki.js).
 */
const fs = require('fs');
const os = require('os');
const path = require('path');
const https = require('https');
const { execFileSync } = require('child_process');

const ROOT = path.resolve(__dirname, '..'), SHARED = path.join(ROOT, 'shared'), APP = path.join(ROOT, 'apps', 'cat_faults');
// in the package everything lies in one folder
const Module = require('module'), resolve = Module._resolveFilename;
Module._resolveFilename = function (req, parent) { return resolve.apply(this, req === './faults_pack' && parent && path.dirname(parent.filename || '') === APP ? [path.join(SHARED, 'faults_pack.js')].concat([].slice.call(arguments, 1)) : arguments); };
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
    // turned away for good: the page says that, and not that there is no internet; the texts of before stay
    w = world().start(); w.put(LONG); w.job._look(); w.answers.push(SAID({ '64:80402F': t }, { '18:140110': 'soon' })); await w.turn(); w.other.take(() => true);
    for (const s of [422, 400, 413]) {
        const at = T0 + s; w.put(Object.assign({}, LONG, { at })); w.job._look(); w.other.take(() => true); const before = w.other.why('18:140110', at);
        w.answers.push({ status: s }); await w.turn(); w.other.take(() => true); shift += 3 * HOUR; w.job._look(); w.other.take(() => true);
        ok(before === 'wait' && w.other.why('18:140110', at) === 'refused' && w.other.why('18:140110', at + 1) === 'nobody' && w.jobs[0].dueIn() === null && JSON.parse(fs.readFileSync(w.in, 'utf8')).texts['64:80402F'].ru === 'Проба', s + ': refused, and said so; of a newer list that nobody has looked at for three hours, not that it waits for the internet');
    }
    let r = world({ dir: w.dir }).start();
    ok(r.other.take(() => true) && r.other.why('18:140110', T0 + 413) === 'refused', '... after a restart too');
    r.put(Object.assign({}, LONG, { at: T0 + 5000 })); r.job._look(); r.answers.push(SAID({}, { '18:140110': 'bmw' })); await r.turn();
    ok(r.other.take(() => true) && r.other.why('18:140110', T0 + 5000) === 'bmw' && r.other.why('99:ABC001', T0 + 5000) === 'server', '... until the next one is taken');
    // a rest after an answer: a newer list waits for the server, not for internet
    for (const [a, turns] of [[{ status: 404 }, 1], [{ status: 503 }, 1], [{ status: 429 }, 6]]) {
        w = world().start(); w.put(LONG); w.job._look(); for (let i = 0; i < turns; i++) { w.answers.push(a); await w.turn(); }
        w.put(Object.assign({}, LONG, { at: T0 + 1000 })); w.job._look();
        ok(w.other.take(() => true) && w.other.why('18:140110', T0 + 1000) === 'late', a.status + ' and then a newer list: the server has not explained it yet, no word about internet');
        shift += 25 * HOUR; w.answers.push(SAID({ '18:140110': t }, {})); await w.turn();
        ok(w.other.take(() => true) && w.other.texts()['18:140110'].ru === 'Проба' && w.other.why('64:80402F', T0 + 1000) === 'server', '... and then its answer');
    }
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
        ok(!(await w.turn()) && !w.job.out && !fs.existsSync(w.job.file) && !w.logs.length && fs.readFileSync(w.in, 'utf8').replace(/,"n":\d+}$/, '}') === '{"v":1,"at":0,"texts":{},"link":"off","none":{},"pack":null}', 'still none 15 s later: the other app is told so, the list is not looked at', w.logs);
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

/* ---------------- 7 ---------------- */
async function pack() {
    const Pack = require(path.join(SHARED, 'faults_pack.js')), TAG1 = '00000000000000a1', TAG2 = '00000000000000b2', zlib = require('zlib');
    const make = async (tag, units) => { const l = []; for (const u of units) l.push({ unit: u[0], type: u[1], part: await Pack.part(u[2]) }); return Pack.join(tag, l); };
    const A = { 140110: 'Проба пакета', '14011F': 'Ещё одна' }, B = { '80402F': 'Проба второго' }, one = await make(TAG1, [[18, '0F26E8', A], [64, '0F2640', B]]), h = Pack.whole(one);
    ok(h && h.tag === TAG1 && same(h.units.map((u) => [u.unit, u.type, u.n]), [[18, '0F26E8', 2], [64, '0F2640', 1]]) && same(await Pack.unpack(one.slice(h.units[0].at, h.units[0].at + h.units[0].len), h.units[0]), A), 'a pack: made, whole, unpacked');
    // spoiled in every way
    let taken = 0;
    for (let i = 0; i < one.length; i++) { const b = Buffer.from(one); b[i] ^= 0x01; if (Pack.whole(b) && Pack.whole(b).tag === TAG1) taken++; }
    ok(taken === 0 && !Pack.whole(one.slice(0, -1)) && !Pack.whole(Buffer.concat([one, Buffer.from([0])])) && !Pack.whole(Buffer.alloc(0)) && !Pack.whole('CCFPACK1'), 'one bit wrong anywhere, a byte less or more: no pack', taken);
    const head = (f) => { const n = one.readUInt32LE(8), j = JSON.parse(one.toString('utf8', 12, 12 + n)); f(j); const t = Buffer.from(JSON.stringify(j)), l = Buffer.alloc(4); l.writeUInt32LE(t.length, 0); return Pack.whole(Buffer.concat([one.slice(0, 8), l, t, one.slice(12 + n)])); };
    ok(head(() => {}) && [(j) => { j.v = 2; }, (j) => { j.tag = '../x'; }, (j) => { j.units[0][0] = 256; }, (j) => { j.units[0][0] = 64; }, (j) => { j.units[0][1] = 'x'; }, (j) => { j.units[0][2] = 0; }, (j) => { j.units[0][3] = -5; }, (j) => { j.units[0][3] += 1; }, (j) => { j.units[0][4] = 1e9; },
        (j) => { j.units = []; }, (j) => { j.units = {}; }, (j) => { j.units[0].push(1); }].every((f) => head(f) === null), 'a head that is wrong in one member');
    const bomb = zlib.deflateRawSync(Buffer.alloc(50 * 1024 * 1024, 0x20)), before = process.memoryUsage().rss;
    ok(await Pack.unpack(bomb, { size: 1000 }) === null && process.memoryUsage().rss - before < 40 * 1024 * 1024 && await Pack.unpack(Buffer.from('x'), { size: 1000 }) === null && await Pack.unpack(bomb.slice(0, 9000), { size: 2e6 }) === null && await Pack.unpack(Buffer.alloc(0), { size: 2 }) === null, 'a part that unpacks to more than it says is cut off');
    ok(Pack.textOf(A, '140110') === A[140110] && ['constructor', '__proto__', '999999'].every((k) => Pack.textOf(A, k) === null) && [5, '', ' ', 'a\nb', 'a\u202eb', 'x'.repeat(301), null, {}].every((v) => Pack.textOf({ 140110: v }, '140110') === null), 'only a plain line is a text');

    // two folders: the first is another app's that has died (Cat Link, 0.46.0); Faults takes what was written last
    {
        const two = path.join(TMP, 'two'), quiet = { info() {}, warn() {}, error() {} }, got = [];
        [two, path.join(two, 'data')].forEach((d) => fs.mkdirSync(d));
        const h = new Handoff({ dataDir: path.join(two, 'data'), log: quiet, base: two });
        [['cat-clusters-faults', 100], ['cat-clusters-faults-2', 200], ['cat-clusters-faults', 300]].forEach((x, i) => {
            const d = path.join(two, x[0]), f = path.join(d, 'in.json');
            if (!fs.existsSync(d)) fs.mkdirSync(d, 0o755);
            fs.writeFileSync(f, JSON.stringify({ v: 1, at: i + 1, texts: {}, link: 'done', none: {} })); fs.utimesSync(f, 1.8e9 + x[1], 1.8e9 + x[1]);
            h.take(() => true); got.push(h.link && h.link.at);
        });
        ok(same(got, [1, 2, 3]), 'the texts of two folders: the one written last counts: ' + JSON.stringify(got));
        // the clock set back by an hour between two writes: the number inside tells, not the time of the file
        const back = [];
        [['cat-clusters-faults', 400, 11], ['cat-clusters-faults-2', -3200, 12], ['cat-clusters-faults', -3000, 13]].forEach((x, i) => {
            const f = path.join(two, x[0], 'in.json');
            fs.writeFileSync(f, JSON.stringify({ v: 1, at: 10 + i, texts: {}, link: 'done', none: {}, n: x[2] })); fs.utimesSync(f, 1.8e9 + x[1], 1.8e9 + x[1]);
            h.take(() => true); back.push(h.link && h.link.at);
        });
        ok(same(back, [10, 11, 12]), '... also when the clock was set back in between: ' + JSON.stringify(back));
    }

    // the way: offered, asked for, handed over, gone
    const LONG = Object.assign(LIST(), { units: [[18, '0F26E8', 'ok'], [64, '0F2640', 'ok']], list: [[18, '140110', 9], [64, '80402F', 40]], cleared: null }), SAID = (x) => ({ status: 200, json: Object.assign({ ok: true, v: 1, stored: 'new', texts: {} }, x) }), PACK = (b) => ({ status: 200, body: b });
    const shm = (w, f) => path.join(w.shm, 'cat-clusters-faults', f), data = (w, f) => path.join(w.dir, f), types = { 18: '0F26E8', 64: '0F2640' }, keys = ['18:140110', '64:80402F', '18:999999'];
    // (the stand's get wants a body to post; a GET has none)
    const turn = async (w) => { const j = w.jobs[0], due = j.dueIn(); if (due === null || due > 0) return false; await j.run((p, o) => { w.sent.push({ path: p, get: !o.post, max: o.max }); return Promise.resolve(Object.assign({ status: 0, json: null, body: null, retryAfter: null, err: null }, w.answers.shift() || { err: { code: 'ECONNREFUSED' } })); }); await w.job.writing; return true; };
    let w = world().start(), done = 0;
    w.put(LONG); w.job._look(); w.answers.push(SAID({ pack: TAG1 })); await turn(w);
    ok(!(await turn(w)) && w.sent.length === 1, 'a pack is offered, and Faults has not said what it has: not fetched');
    w.other.opened(); w.other.know(types, keys, () => { done++; }); w.job._look(); w.answers.push(PACK(one));
    ok((await turn(w)) && same(w.sent[1], { path: '/api/v1/faults/pack', get: true, max: Pack.MAX }), 'Faults has none: fetched');
    ok(fs.existsSync(shm(w, 'pack.bin')) && (fs.statSync(data(w, 'data/faults_pack.bin')).mode & 0o777) === 0o600, 'it lies there for Faults');
    w.other.take(() => true); await until(() => done);
    ok(done === 1 && same(w.other.texts(), { '18:140110': { ru: 'Проба пакета', sure: 'known', care: 'show', by: 'bmw' }, '64:80402F': { ru: 'Проба второго', sure: 'known', care: null, by: 'bmw' } }) && (fs.statSync(data(w, 'faults/pack.bin')).mode & 0o777) === 0o600, 'Faults took it, and has the words of its entries at once', w.other.texts());
    w.job._look();
    ok(!fs.existsSync(shm(w, 'pack.bin')) && !fs.existsSync(data(w, 'data/faults_pack.bin')), '... and then it lies nowhere else');
    w.put(Object.assign({}, LONG, { at: T0 + 1000 })); w.job._look(); w.answers.push(SAID({ pack: TAG1 })); await turn(w); shift += 40 * DAY; w.job._look();
    ok(!(await turn(w)) && w.sent.length === 3, 'the same pack is never fetched again');
    // a start of either app
    const again = new Handoff({ dataDir: data(w, 'faults'), log: w.log, base: w.shm }); done = 0;
    again.know({ 18: '0F26E8', 64: 'AAAAAA' }, keys, () => { done++; }); await until(() => done);
    ok(same(Object.keys(again.texts()), ['18:140110']), 'after a start it is there; not for a unit of another type', again.texts());
    // spoiled on the disk of the car: thrown away at the next start, and brought again
    const mine = data(w, 'faults/pack.bin'), good1 = fs.readFileSync(mine);
    for (const [bytes, how] of [[Buffer.concat([good1.slice(0, -3), Buffer.alloc(3)]), 'its last bytes'], [good1.slice(0, 60), 'cut off'], [Buffer.concat([good1.slice(0, 30), Buffer.from('zz'), good1.slice(32)]), 'its head']]) {
        fs.writeFileSync(mine, bytes);
        const h2 = new Handoff({ dataDir: data(w, 'faults'), log: w.log, base: w.shm }), was = w.sent.length;
        ok(h2.pack.tag() === null && !fs.existsSync(mine), 'a pack that the disk has spoiled (' + how + '): thrown away');
        h2.opened(); h2.know(types, keys, () => { done++; }); w.job._look(); shift += 2 * HOUR; w.answers.push(PACK(one));
        ok((await turn(w)) && w.sent.length === was + 1 && w.sent[was].path === '/api/v1/faults/pack', '... and fetched once more');
        done = 0; h2.take(() => true); await until(() => done);
        ok(h2.pack.tag() === TAG1 && fs.readFileSync(mine).equals(good1) && h2.texts()['18:140110'].ru === 'Проба пакета', '... the page has its words again', h2.texts());
        w.job._look(); ok(!(await turn(w)) && !fs.existsSync(shm(w, 'pack.bin')), '... and that is all');
        w.other = h2;
    }
    // other units: another pack
    w.put(Object.assign({}, LONG, { at: T0 + 2000 })); w.job._look(); w.answers.push(SAID({ pack: TAG2 }), PACK(one)); await turn(w); await turn(w);
    ok(!w.job.held && !fs.existsSync(shm(w, 'pack.bin')) && !(await turn(w)) && w.jobs[0].dueIn() > 23 * HOUR, 'a pack that is not the one offered: not handed on, again in a day');
    const two = await make(TAG2, [[18, '0F26E8', { 140110: 'Новая проба' }]]); shift += 25 * HOUR; w.answers.push(PACK(two)); await turn(w);
    w.other.take(() => true); await until(() => w.other.texts()['18:140110'].ru === 'Новая проба');
    ok(w.other.pack.tag() === TAG2 && !w.other.texts()['64:80402F'], 'the new one takes its place');
    // `true`: nothing to be said now
    w.put(Object.assign({}, LONG, { at: T0 + 3000 })); w.job._look(); w.answers.push(SAID({ pack: true })); await turn(w); w.other.take(() => true);
    ok(w.other.pack.tag() === TAG2, 'the server cannot tell now: it stays');
    // switched off on the server
    w.put(Object.assign({}, LONG, { at: T0 + 4000 })); w.job._look(); w.answers.push(SAID({})); await turn(w); w.other.take(() => true);
    ok(w.other.pack.tag() === null && !fs.existsSync(data(w, 'faults/pack.bin')) && same(w.other.texts(), {}), 'none is offered any more: Faults throws it away, and its words');
    // not paired any more, with one on its way
    w = world().start(); w.other.opened(); w.put(LONG); w.job._look(); w.answers.push(SAID({ pack: TAG1 }), PACK(one)); await turn(w); w.job._look(); await turn(w);
    ok(fs.existsSync(shm(w, 'pack.bin')), 'on its way');
    w.view = { host: 'rec.test', paired: false }; w.job._look(); w.job._look(); await w.job.writing;
    ok(!fs.existsSync(shm(w, 'pack.bin')) && !fs.existsSync(data(w, 'data/faults_pack.bin')) && JSON.parse(fs.readFileSync(w.in, 'utf8')).pack === null, 'the pairing is gone: so is it');
    w = world().start(); w.other.opened(); w.put(LONG); w.job._look(); w.answers.push(SAID({ pack: TAG1 }), PACK(one)); await turn(w); w.job._look(); await turn(w); w.other.take(() => true); w.job._look();
    w.view = { host: '', paired: false }; w.job._look(); w.job._look(); w.other.take(() => true);
    ok(w.other.pack.tag() === null && !fs.existsSync(data(w, 'faults/pack.bin')), '... and the one that Faults had');
    // a server that has none after all, one that is down, one that answers with something else
    for (const [a, h1] of [[{ status: 404, retryAfter: HOUR }, 0.9], [{ status: 404 }, 23], [{ status: 503 }, 0.9], [{ err: { code: 'ETIMEDOUT' } }, 0.9], [PACK(Buffer.from('<html>')), 23], [PACK(one.slice(0, 40)), 23]]) {
        w = world().start(); w.other.opened(); w.put(LONG); w.job._look(); w.answers.push(SAID({ pack: TAG1 }), a); await turn(w); w.job._look(); await turn(w);
        shift += h1 * HOUR; const rest = !(await turn(w)); w.put(Object.assign({}, LONG, { at: T0 + 9 })); w.job._look(); w.answers.push(SAID({ pack: TAG1 }));
        ok(rest && (await turn(w)) && !w.job.out && !w.job.held, 'the pack: ' + JSON.stringify(a).slice(0, 40) + ': a rest, and the lists go on');
    }
    // another app's file in its place
    w = world(); w.other.opened(); fs.mkdirSync(shm(w, '')); fs.writeFileSync(w.in, JSON.stringify({ v: 1, at: T0, texts: {}, link: 'done', none: {}, pack: TAG1 }));
    for (const f of [() => fs.writeFileSync(shm(w, 'pack.bin'), one.slice(1)), () => fs.writeFileSync(shm(w, 'pack.bin'), two), () => { fs.writeFileSync(shm(w, 'x'), one); fs.symlinkSync(shm(w, 'x'), shm(w, 'pack.bin')); }, () => fs.mkdirSync(shm(w, 'pack.bin')), () => fs.writeFileSync(shm(w, 'pack.bin'), Buffer.alloc(Pack.MAX + 1))]) {
        f(); w.other.take(() => true); w.other.take(() => true); ok(w.other.pack.tag() === null, 'not the pack that was offered, a link, a folder, too long: left alone');
        try { fs.unlinkSync(shm(w, 'pack.bin')); } catch (e) { fs.rmdirSync(shm(w, 'pack.bin')); }
    }
    ok(!w.logs.some((l) => /Проба|140110|0F26E8/.test(l)), 'no text, code or type in the log');
    part('7. the private pack');
}

/* ---------------- 6 ---------------- */
function walls() {
    const text = fs.readFileSync(path.join(SHARED, 'faults_job.js'), 'utf8'), hand = fs.readFileSync(path.join(APP, 'handoff.js'), 'utf8');
    const req = (t) => (t.match(/require\('([^']+)'\)/g) || []).map((x) => x.slice(9, -2)).sort();
    ok(same(req(text), ['./atomic', './faults_pack', './plain_file', 'fs', 'path']) && same(req(fs.readFileSync(path.join(SHARED, '..', 'kit', 'runtime', 'plain_file.js'), 'utf8')), ['fs', 'path']) && same(req(fs.readFileSync(path.join(SHARED, 'faults_pack.js'), 'utf8')), ['crypto', 'zlib']), 'the carrier requires files and the atomic write, no transport', req(text));
    ok(same(req(hand), ['./files', './kept_pack', './mono', 'fs', 'path']) && same(req(fs.readFileSync(path.join(APP, 'kept_pack.js'), 'utf8')), ['./fault_table', './faults_pack', './files', 'fs', 'path']), 'nor does the other side', req(hand));
    ok(!/child_process|eval\(|new Function|InternalTasu|UDS|\b14 ?FF/i.test(text.replace(/\/\*[\s\S]*?\*\//g, '')), 'and nothing in it runs or sends to the car');
    const spec = JSON.parse(fs.readFileSync(path.join(ROOT, 'apps', 'cat_clusters', 'app.json'), 'utf8')), main = fs.readFileSync(path.join(ROOT, 'apps', 'cat_clusters', 'main.js'), 'utf8');
    ok(spec.shared.filter((x) => x === 'faults_job.js').length === 1 && (main.match(/faults_job'/g) || []).length === 1, 'Cat Clusters packs it and starts it once');
    ok(!spec.shared.some((x) => /^(clear|uds|link)\.js$/.test(x)) && fs.readdirSync(APP).indexOf('faults_job.js') < 0, 'the clear is not in Cat Clusters, the network not in Faults');
    part('6. what neither side can do');
}

(async () => {
    process.on('unhandledRejection', (e) => { ok(false, 'unhandled: ' + (e && e.stack || e)); });
    shapes(); await whose(); await rules(); await reasons(); await nothing(); await wire(); walls(); await pack();
})().catch((e) => ok(false, 'the check itself: ' + (e && e.stack || e))).then(() => {
    try { execFileSync('chmod', ['-R', 'u+rwx', TMP]); execFileSync('rm', ['-rf', TMP]); } catch (e) { /* left */ }
    console.log(good + ' ok, ' + bad + ' failed');
    process.exit(bad ? 1 : 0);
});
