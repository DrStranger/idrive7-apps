'use strict';
/**
 * dash_store.js - the owner's own dashboards on disk (server/DASH.md; the requests are dash_web.js's). Per car, under RECV_DATA/dash/<car>/:
 *
 *   <id>.json             the draft: { v: 1, n, at, doc }. n: +1 at each change (two tabs: DASH.md «409»)
 *   <id>.sent.json        what the car gets: the very bytes that were checked at «Отправить»
 *   old/<id>.<rev>.json   what was sent before, all of it: a dashboard has at most 999 revs
 *   index.json            { v: 1, asked, h, e, gone, sent }: what cannot be read off the files: when the car asked last, what it said it has,
 *                         the ids deleted here with their last rev, and of each sent file its sha, time and what the list says of it
 *
 * The folder `_` (no car's name) holds what was drawn before any car was paired: adopt() moves it to the first one.
 *
 * Every file is written whole under a temporary name and renamed (store.js writeAtomic), one change at a time (one chain for all cars). The
 * order of the writes is such that a power cut between any two leaves a state that load() understands:
 *   save     one file.
 *   send     1. the version before into old/   2. <id>.sent.json   3. index.json. Cut after 1: old/ holds what is still sent, it is not
 *            listed as older. Cut after 2: the file is the truth, its record is made again from it.
 *   delete   1. <id>.sent.json goes: the car no longer sees it   2. the draft   3. old/   4. index.json. Cut after 1: a draft that was
 *            never sent. The files go first, so a full disk can be freed by deleting.
 *
 * What the car is told is whole or nothing: a dashboard missing from its list leaves the car. So a folder that cannot be read, or a sent file
 * that is damaged and has no record, makes list() answer null, and the car keeps what it has.
 *
 * A document is a stranger's input: sane() bounds its shape before anything else walks it, verdict() keeps a checker that throws from going
 * further than its own answer. No function here throws for a document; a disk that fails is { err: 'storage' }.
 */
const fsp = require('fs').promises;
const { O_RDONLY, O_NONBLOCK } = require('fs').constants;
const path = require('path');
const crypto = require('crypto');
const Shape = require('./shape');
const { CAR_RE } = require('./format');

const FLAGS = O_RDONLY | (O_NONBLOCK || 0);       // (a pipe in the place of a file makes nobody wait)
const ID_RE = /^u_[a-z0-9]{6}$/;
const NOCAR = '_';                              // no car id: those begin with a letter or a digit
const ALL_MAX = 30, SENT_MAX = 12, REV_MAX = 999;
const GONE_MAX = 200, GONE_MS = 365 * 86400000;
const DEPTH_MAX = 16, VALUES_MAX = 8192;        // the format's own: 5 deep, about 1,500 values with 64 elements
const FILE_MAX = 256 * 1024;                    // a file of ours that is larger was not written by us
const THUMB_MAX = 48 * 1024;
const WHY_RE = /^[a-z0-9_-]{1,32}$/;             // why the car refused one: its code
const THUMB_RE = /^data:image\/(png|webp|jpeg);base64,[A-Za-z0-9+/]+={0,2}$/;
const ABC = 'abcdefghijklmnopqrstuvwxyz0123456789';
const SAVE_MS = 5 * 60000;                      // the time of the car's last question is written this often at most
const RETRY_MS = 2000;                          // a folder that could not be read is tried again after this
const BAD_KEYS = new Set(['__proto__', 'constructor', 'prototype']);

const sha256 = (b) => crypto.createHash('sha256').update(b).digest('hex');
const isObj = (v) => !!v && typeof v === 'object' && !Array.isArray(v);
const isInt = (v, lo, hi) => Number.isInteger(v) && v >= lo && v <= hi;

/**
 * Is this parsed JSON of a size and a shape that may be walked at all? -> null, or the word of what is wrong. A loop, never a recursion: a file
 * of 64 KB can be 30,000 deep.
 */
function sane(doc) {
    if (!isObj(doc)) return 'type';
    const todo = [[doc, 1]];
    let n = 0;
    while (todo.length) {
        const [v, depth] = todo.pop();
        if (depth > DEPTH_MAX) return 'depth';
        for (const k of Object.keys(v)) {
            if (++n > VALUES_MAX) return 'values';
            if (BAD_KEYS.has(k)) return 'key';
            const x = v[k];
            if (typeof x === 'number' && !isFinite(x)) return 'number';        // 1e999 in the text
            if (x && typeof x === 'object') todo.push([x, depth + 1]);
        }
    }
    return doc.format === 'catdash' ? null : 'format';
}

/** JSON text -> { doc } or { bad: word }. Never throws. */
function parse(text) {
    let doc;
    try { doc = JSON.parse(text); } catch (e) { return { bad: 'json' }; }
    const bad = sane(doc);
    return bad ? { bad } : { doc };
}

/** The document as text with our id and rev in it; null when it cannot be written down. */
function textOf(doc, id, rev) {
    try { return JSON.stringify(Object.assign({}, doc, { id, rev })); } catch (e) { return null; }
}

/** What a document says of itself, for a card and the car's list: every field bounded, whatever is in it. */
function about(doc) {
    const name = typeof doc.name === 'string' ? doc.name.replace(/[\u0000-\u001f\u007f-\u009f\u200b-\u200f\u2028-\u202e\u2066-\u2069]+/g, ' ').trim().slice(0, 24).toWellFormed() : '';
    return {
        name: name || 'Без имени',
        from: typeof doc.from === 'string' && /^[a-z0-9_]{1,32}$/.test(doc.from) ? doc.from : null,
        thumb: typeof doc.thumb === 'string' && doc.thumb.length <= THUMB_MAX && THUMB_RE.test(doc.thumb) ? doc.thumb : null,
        need: Array.isArray(doc.need) ? doc.need.filter((x) => typeof x === 'string' && /^[A-Za-z0-9_]{1,24}$/.test(x)).slice(0, 16) : []
    };
}

/** A draft's number goes up with every save, and one that is lost begins again at the seconds of the clock: an archive's may be no further up than this, so that there are always more. */
const DRAFT_START = 1e12;
const INDEX = Shape.obj({}, {
    asked: Shape.opt(Shape.time), gone: Shape.dict(Shape.obj({}, { rev: Shape.whole(0, REV_MAX), at: Shape.time }), 10000), sent: Shape.dict(Shape.obj({ rev: Shape.whole(0, REV_MAX) }, { bytes: Shape.whole(0, FILE_MAX), at: Shape.time }), 10000)
});
/** Is this a file of ours (keep_fit.js)? what: 'index' | 'draft' | 'sent' | 'old', each as it is read back by loadCar(), loadDraft() and loadSent(). */
function soundFile(what, v, id, rev) {
    if (!isObj(v)) return false;
    if (what === 'index') return v.v === 1 && INDEX(v);
    if (what === 'draft') return isInt(v.n, 1, DRAFT_START) && isObj(v.doc) && !sane(v.doc) && (v.at === undefined || isInt(v.at, 1, 1e15));
    return !sane(v) && v.id === id && isInt(v.rev, 1, REV_MAX) && (what !== 'old' || v.rev === rev);
}

class DashStore {
    /**
     * o: { dir, write(file, data) -> Promise (store.js writeAtomic), mkdirs(dir) -> Promise, core (shared/dash), now, log }
     */
    constructor(o) {
        this.dir = o.dir;
        this.write = o.write;
        this.mkdirs = o.mkdirs;
        this.core = o.core;
        this.now = o.now;
        this.log = o.log;
        this.textMax = (o.core.LIMITS && o.core.LIMITS.bytes) || 65536;
        this.cars = new Map();          // car -> its state (blankCar)
        this.root = false;              // the folder was read
        this.why = null;                // the errno of the last failure, null when all is well
        this.triedAt = -Infinity;
        this.chain = Promise.resolve();
        this.saidWhy = null;
    }

    /** One change at a time, over all cars. */
    serial(fn) {
        const p = this.chain.then(fn, fn);
        this.chain = p.then(() => {}, () => {});
        return p;
    }

    /* ---------------- the document ---------------- */

    /** The checker's answer in its own shape, whatever it did. */
    verdict(doc) {
        let v = null;
        try { v = this.core.check(doc); } catch (e) { v = null; this.log.error('dash_check', { reason: String(e && (e.code || e.name) || 'error') }); }
        if (!isObj(v) || !Array.isArray(v.errors)) {
            return { ok: false, errors: [{ code: 'checker', element: null, path: '', text: 'Эти приборы не удалось проверить.' }], warnings: [], cost: null };
        }
        return { ok: v.ok === true && !v.errors.length, errors: v.errors.slice(0, 200), warnings: Array.isArray(v.warnings) ? v.warnings.slice(0, 200) : [], cost: isObj(v.cost) ? v.cost : null };
    }

    /** A draft's entry in memory. v: the checker's answer, when it is at hand. */
    draftOf(doc, n, at, text, v0) {
        const v = v0 || this.verdict(doc);
        const share = v.cost && typeof v.cost.share === 'number' && isFinite(v.cost.share) ? Math.round(v.cost.share * 100) / 100 : null;
        return Object.assign(about(doc), { n, at, bytes: Buffer.byteLength(text), core: this.coreOf(doc), ok: v.ok, errors: v.errors.length, share });
    }
    /** A document's hash without its id and rev: is it the same drawing? */
    coreOf(doc) { return sha256(textOf(doc, '', 0) || ''); }

    /* ---------------- reading ---------------- */

    /**
     * A car's state. blind: its folder could not be read; hurt: ids whose sent file is damaged and has no record (either way its list cannot
     * be given whole); dirty: index.json is behind what is here; late: only by the time of the car's last question;
     * floor: the last rev index.json knows of an id whose sent file is gone (a delete that was cut off).
     */
    blankCar(car) { return { car, items: new Map(), gone: new Map(), asked: null, h: null, blind: false, hurt: new Set(), floor: new Map(), dirty: false, late: false, savedAt: -Infinity }; }
    file(car, id, kind) { return path.join(this.dir, car, id + (kind ? '.' + kind : '') + '.json'); }
    oldFile(car, id, rev) { return path.join(this.dir, car, 'old', id + '.' + rev + '.json'); }

    /** -> { buf, at } | { none: true } | { bad: true } (not a file of ours) ; rejects when the disk or the rights say no. */
    async read(file) {
        let fh = null;
        try { fh = await fsp.open(file, FLAGS); } catch (e) { if (e.code === 'ENOENT') return { none: true }; throw e; }
        try {
            const st = await fh.stat();
            if (!st.isFile() || st.size > FILE_MAX) return { bad: true };
            return { buf: await fh.readFile(), at: Math.round(st.mtimeMs) };
        } finally { await fh.close().catch(() => {}); }
    }

    /** All cars from the disk (inside serial, or before the first request). Never rejects: what cannot be read is `why`, and is tried again (ensure). */
    async load() {
        this.triedAt = this.now();
        let names;
        try {
            await this.mkdirs(this.dir);
            names = await fsp.readdir(this.dir, { withFileTypes: true });
        } catch (e) { this.trouble(e); this.root = false; return; }
        let bad = null, n = 0;
        const cars = new Map();
        for (const d of names) {
            if (!d.isDirectory() || !(CAR_RE.test(d.name) || d.name === NOCAR)) continue;
            const c = await this.loadCar(d.name).catch((e) => { bad = e; return Object.assign(this.blankCar(d.name), { blind: true }); });
            this.recall(c);
            cars.set(d.name, c);
            n += c.items.size;
        }
        this.cars.forEach((c, car) => { if (!cars.has(car)) cars.set(car, c); });
        this.cars = cars;
        this.root = true;
        if (bad) this.trouble(bad); else this.fine();
        this.log.info('dash_open', { n, result: bad ? 'partly' : 'ok' });
    }

    /** What memory knows and index.json does not: the car's last question, the ids deleted since. */
    recall(c) {
        const was = this.cars.get(c.car);
        if (!was || !(was.dirty || was.late)) return c;
        was.gone.forEach((g, id) => { if (!c.items.has(id)) c.gone.set(id, g); });
        return Object.assign(c, { asked: was.asked, h: was.h, dirty: true });
    }

    /** The disk or the rights said no: once in the log, and on the page until something is written again. */
    trouble(e) {
        this.why = e.code || 'error';
        if (this.saidWhy !== this.why) { this.saidWhy = this.why; this.log.error('dash_dir', { reason: this.why, why: this.why === 'EACCES' || this.why === 'EPERM' ? 'on the server: sudo chown -R 1000:1000 data' : 'data/dash' }); }
        return { err: 'storage' };
    }
    fine() { this.why = null; this.saidWhy = null; }

    /** Reads again what could not be read, every 2 s at most. Asked before each request. */
    ensure() {
        const need = () => (!this.root || Array.from(this.cars.values()).some((c) => c.blind)) && Math.abs(this.now() - this.triedAt) >= RETRY_MS;
        return need() ? this.serial(() => (need() ? this.load() : null)) : Promise.resolve();
    }

    /** A broken file beside itself: <file>.broken, then .broken2, ...: over no older copy, for each may be all there is. */
    async putAway(file) {
        for (let n = 1; n < 100; n++) {
            const to = file + '.broken' + (n > 1 ? n : '');
            if (!(await fsp.lstat(to).then(() => true, (e) => e.code !== 'ENOENT'))) return void await fsp.rename(file, to).catch(() => {});
        }
    }

    async loadCar(car) {
        const c = this.blankCar(car), dir = path.join(this.dir, car);
        const files = new Set((await fsp.readdir(dir, { withFileTypes: true })).filter((d) => d.isFile()).map((d) => d.name));
        let ix = null;
        if (files.has('index.json')) {
            const r = await this.read(path.join(dir, 'index.json'));
            try { ix = r.buf ? JSON.parse(r.buf.toString('utf8')) : null; } catch (e) { ix = null; }
            if (!isObj(ix) || ix.v !== 1) {
                ix = null;
                await this.putAway(path.join(dir, 'index.json'));
                this.log.error('dash_broken', { car, kind: 'index' });
            }
        }
        const rec = ix && isObj(ix.sent) ? ix.sent : {};
        if (ix) {
            c.asked = isInt(ix.asked, 1, 1e15) ? ix.asked : null;
            c.h = cleanHave(ix.h);
            if (isObj(ix.gone)) Object.keys(ix.gone).forEach((id) => { const g = ix.gone[id]; if (ID_RE.test(id) && isObj(g)) c.gone.set(id, { rev: isInt(g.rev, 0, REV_MAX) ? g.rev : 0, at: isInt(g.at, 1, 1e15) ? g.at : 0 }); });
        }
        const ids = new Set();
        files.forEach((f) => { const m = /^(u_[a-z0-9]{6})(\.sent)?\.json$/.exec(f); if (m) ids.add(m[1]); });
        for (const id of ids) {
            // deleted once and here again: its files were put back by hand, from a backup. Then it is back, its revs go on
            if (c.gone.has(id)) { c.floor.set(id, c.gone.get(id).rev); c.gone.delete(id); c.dirty = true; }
            const sent = files.has(id + '.sent.json') ? await this.loadSent(c, id, isObj(rec[id]) ? rec[id] : null) : null;
            const draft = await this.loadDraft(c, id, sent);
            if (draft) { c.items.set(id, { id, draft, sent }); continue; }
            // neither the draft nor anything that was sent can be read: nothing is left to show or to send
            if (files.has(id + '.sent.json')) await this.putAway(this.file(car, id, 'sent'));
            c.hurt.delete(id);
        }
        // sent once and now without a file: a delete that was cut off. What is left of it goes, and its rev is never given again
        for (const id of Object.keys(rec)) {
            if (!ID_RE.test(id) || !isObj(rec[id]) || !isInt(rec[id].rev, 1, REV_MAX) || files.has(id + '.sent.json')) continue;
            c.floor.set(id, Math.max(c.floor.get(id) || 0, rec[id].rev));
            if (Array.from(files).some((f) => f.indexOf(id + '.') === 0)) {
                // (no delete: its files broke. What he sent before them is there)
                const draft = await this.fromOld(c, id);
                if (draft) { c.items.set(id, { id, draft, sent: null }); c.dirty = true; }
                continue;
            }
            await this.wipe(car, id).catch(() => {});
            c.gone.set(id, { rev: rec[id].rev, at: this.now() });
            c.dirty = true;
        }
        return c;
    }

    /** What was sent, from its file; the record of index.json gives the time, and stands in for a file that is damaged. */
    async loadSent(c, id, rec) {
        const r = await this.read(this.file(c.car, id, 'sent'));
        const old = rec && isInt(rec.rev, 1, REV_MAX) && /^[0-9a-f]{64}$/.test(rec.sha) && isInt(rec.bytes, 1, FILE_MAX)
            ? { rev: rec.rev, sha: rec.sha, bytes: rec.bytes, need: about({ need: rec.need }).need, name: about({ name: rec.name }).name, at: isInt(rec.at, 1, 1e15) ? rec.at : 0 } : null;
        if (r.buf) {
            const sha = sha256(r.buf), p = parse(r.buf.toString('utf8'));
            // the bytes that were checked when they were sent; others only when the checker has nothing against them (a cut between two writes)
            if (p.doc && p.doc.id === id && isInt(p.doc.rev, 1, REV_MAX) && ((old && old.sha === sha) || this.verdict(p.doc).ok)) {
                return Object.assign(this.sentOf(p.doc, r.buf, sha), { at: old && old.sha === sha ? old.at : r.at });
            }
        }
        this.log.error('dash_broken', { car: c.car, kind: 'sent' });
        if (!old) { c.hurt.add(id); return null; }
        return Object.assign(old, { core: null, lost: true });
    }
    sentOf(doc, buf, sha) {
        const a = about(doc);
        return { rev: doc.rev, sha, bytes: buf.length, need: a.need, name: a.name, core: this.coreOf(doc) };
    }

    async loadDraft(c, id, sent) {
        const f = this.file(c.car, id), r = await this.read(f);
        if (r.buf) {
            let w = null;
            try { w = JSON.parse(r.buf.toString('utf8')); } catch (e) { w = null; }
            if (isObj(w) && isInt(w.n, 1, 1e15) && isObj(w.doc) && !sane(w.doc)) return this.draftOf(w.doc, w.n, isInt(w.at, 1, 1e15) ? w.at : r.at, JSON.stringify(w.doc));
        }
        if (!r.none) {
            await this.putAway(f);
            this.log.error('dash_broken', { car: c.car, kind: 'draft' });
        }
        if (!sent || sent.lost) return this.fromOld(c, id);
        // no draft, but what was sent is whole: that is the draft. Its number is one no open tab can have
        const b = await this.read(this.file(c.car, id, 'sent')), doc = JSON.parse(b.buf.toString('utf8'));
        return this.newDraft(c, id, doc, b.buf);
    }
    async newDraft(c, id, doc, text) {
        const n = Math.floor(this.now() / 1000), at = this.now();
        await this.write(this.file(c.car, id), JSON.stringify({ v: 1, n, at, doc })).catch(() => {});
        return this.draftOf(doc, n, at, text);
    }
    /** Neither its draft nor what was sent last can be read: the newest good one of those sent before is the draft, or null. */
    async fromOld(c, id) {
        const re = new RegExp('^' + id + '\\.(\\d{1,3})\\.json$'), list = await fsp.readdir(path.join(this.dir, c.car, 'old')).catch((e) => { if (e.code === 'ENOENT' || e.code === 'ENOTDIR') return []; throw e; });
        for (const rev of list.map((f) => re.exec(f)).filter(Boolean).map((m) => Number(m[1])).sort((a, b) => b - a)) {
            const b = await this.read(this.oldFile(c.car, id, rev)), p = b.buf ? parse(b.buf.toString('utf8')) : {};
            if (p.doc && p.doc.id === id) return this.newDraft(c, id, p.doc, b.buf);
        }
        return null;
    }

    /* ---------------- finding ---------------- */

    car(car) { return this.cars.get(car) || null; }
    /** A dashboard by its id, in whatever car's folder it is: -> { c, d } or null. */
    find(id) {
        let hit = null;
        for (const c of this.cars.values()) { const d = c.items.get(id); if (d && (!hit || hit.c.car === NOCAR)) hit = { c, d }; }
        return hit;
    }
    wasDeleted(id) { return Array.from(this.cars.values()).some((c) => c.gone.has(id)); }
    newId() {
        for (;;) {
            const id = 'u_' + Array.from(crypto.randomBytes(6), (b) => ABC[b % 36]).join('');
            if (!this.find(id) && !this.wasDeleted(id)) return id;
        }
    }
    /** The document of a draft. -> { doc } or { err: 'storage' }. */
    async draftDoc(c, id) {
        try {
            const r = await this.read(this.file(c.car, id)), w = r.buf ? JSON.parse(r.buf.toString('utf8')) : null;
            return isObj(w) && isObj(w.doc) && !sane(w.doc) ? { doc: w.doc } : this.trouble({ code: 'EIO' });
        } catch (e) { return this.trouble(e && e.code ? e : { code: 'EIO' }); }
    }
    /** The versions sent before the present one: [{ rev, at, bytes }], newest first. */
    async versions(c, id) {
        const d = c.items.get(id), out = [];
        let list = [];
        try { list = await fsp.readdir(path.join(this.dir, c.car, 'old')); } catch (e) { return out; }
        for (const f of list) {
            const m = /^(u_[a-z0-9]{6})\.([1-9]\d{0,2})\.json$/.exec(f);
            if (!m || m[1] !== id || (d && d.sent && Number(m[2]) >= d.sent.rev)) continue;
            const st = await fsp.lstat(path.join(this.dir, c.car, 'old', f)).catch(() => null);
            if (st && st.isFile()) out.push({ rev: Number(m[2]), at: Math.round(st.mtimeMs), bytes: st.size });
        }
        return out.sort((a, b) => b.rev - a.rev);
    }
    /** The document that was sent as this rev, the present one or an older one. -> { doc } or { err }. */
    async versionDoc(c, id, rev) {
        const d = c.items.get(id), now = !!(d && d.sent && d.sent.rev === rev);
        try {
            const r = await this.read(now ? this.file(c.car, id, 'sent') : this.oldFile(c.car, id, rev));
            const p = r.buf ? parse(r.buf.toString('utf8')) : { bad: 'none' };
            return p.doc && p.doc.id === id ? { doc: p.doc } : { err: 'gone' };
        } catch (e) { return { err: 'gone' }; }
    }

    /* ---------------- the owner's changes (inside serial) ---------------- */

    /** The car's folder, made when its first file is written; from then on the car is one of ours. */
    async open(c) {
        await this.mkdirs(path.join(this.dir, c.car, 'old'));
        this.cars.set(c.car, c);
    }
    /** The rev the next sent version gets: above everything the server or the car knows of. */
    async nextRev(c, id) {
        const d = c.items.get(id), have = c.h && c.h[id.slice(2)], old = await this.versions(c, id);
        return Math.max(d && d.sent ? d.sent.rev : 0, c.floor.get(id) || 0, have ? have.rev : 0, old.length ? old[0].rev : 0) + 1;
    }
    async putDraft(c, id, doc, n) {
        const at = this.now(), text = textOf(doc, id, Math.min(REV_MAX, await this.nextRev(c, id)));
        if (text === null || Buffer.byteLength(text) > this.textMax) return { err: 'too_large' };
        const clean = JSON.parse(text), check = this.verdict(clean), draft = this.draftOf(clean, n, at, text, check);
        try {
            await this.open(c);
            await this.write(this.file(c.car, id), JSON.stringify({ v: 1, n, at, doc: clean }));
        } catch (e) { return this.trouble(e); }
        this.fine();
        const d = c.items.get(id);
        if (d) d.draft = draft; else c.items.set(id, { id, draft, sent: null });
        return { id, car: c.car, n, at, check };
    }

    /**
     * The page's save. o: { id ('' : a new one), base (the draft it was made from, 0: none), car (for a new one), doc (parsed, sane) }.
     * -> { id, car, n, at, check } or { err: 'newer' (n, at) | 'gone' | 'full' | 'too_large' | 'storage' }.
     */
    async save(o) {
        const hit = o.id ? this.find(o.id) : null;
        if (hit) {
            const cur = hit.d.draft;
            if (cur.core === this.coreOf(o.doc)) {
                // the same drawing: the answer to the first try was lost, or nothing changed
                const r = await this.draftDoc(hit.c, o.id);
                return r.doc ? { id: o.id, car: hit.c.car, n: cur.n, at: cur.at, check: this.verdict(r.doc) } : r;
            }
            if (cur.n !== o.base) return { err: 'newer', n: cur.n, at: cur.at };
            return this.putDraft(hit.c, o.id, o.doc, cur.n + 1);
        }
        if (o.id && (o.base > 0 || this.wasDeleted(o.id))) return { err: 'gone' };
        const c = this.cars.get(o.car) || this.blankCar(o.car);
        if (c.blind || !this.root) return { err: 'storage' };           // what is there cannot be seen: nothing is written over it
        if (c.items.size >= ALL_MAX) return { err: 'full' };
        return this.putDraft(c, o.id || this.newId(), o.doc, 1);
    }

    /** «Отправить в машину». n: the draft the page showed, or null. -> { rev } | { same: true } | { err }. */
    async send(id, n) {
        const hit = this.find(id);
        if (!hit) return { err: 'gone' };
        const { c, d } = hit;
        if (n !== null && n !== d.draft.n) return { err: 'newer' };
        const g = await this.draftDoc(c, id);
        if (!g.doc) return g;
        const have = c.h && c.h[id.slice(2)];
        const refused = !!(d.sent && have && have.s === 'r' && have.rev === d.sent.rev);
        // refused bytes are never fetched again: the same drawing sent once more gets a new rev, so new bytes, and one more try
        if (d.sent && !d.sent.lost && d.sent.core === this.coreOf(g.doc) && !refused) return { same: true };
        if (!d.sent && !c.hurt.has(id) && Array.from(c.items.values()).filter((x) => x.sent).length >= SENT_MAX) return { err: 'car_full' };
        const rev = await this.nextRev(c, id);
        if (rev > REV_MAX) return { err: 'rev' };
        const text = textOf(g.doc, id, rev), buf = Buffer.from(text || '', 'utf8');
        if (!buf.length || buf.length > this.textMax) return { err: 'check' };
        const p = parse(buf.toString('utf8'));                       // the very bytes, as the car will read them
        if (!p.doc || !this.verdict(p.doc).ok) return { err: 'check' };
        try { this.core.compile(p.doc, {}); } catch (e) {
            this.log.error('dash_compile', { car: c.car, reason: String(e && (e.code || e.name) || 'error') });
            return { err: 'check' };
        }
        try {
            await this.open(c);
            if (d.sent && !d.sent.lost) {
                const was = await this.read(this.file(c.car, id, 'sent'));
                if (was.buf) {
                    const f = this.oldFile(c.car, id, d.sent.rev);
                    await this.write(f, was.buf);
                    await fsp.utimes(f, d.sent.at / 1000, d.sent.at / 1000).catch(() => {});        // the file's time is when it was sent (versions())
                }
            }
            await this.write(this.file(c.car, id, 'sent'), buf);
        } catch (e) { return this.trouble(e); }
        this.fine();
        d.sent = Object.assign(this.sentOf(p.doc, buf, sha256(buf)), { at: this.now() });
        c.hurt.delete(id);
        await this.persist(c);
        return { rev };
    }

    async copy(id) {
        const hit = this.find(id);
        if (!hit) return { err: 'gone' };
        if (hit.c.items.size >= ALL_MAX) return { err: 'full' };
        const g = await this.draftDoc(hit.c, id);
        if (!g.doc) return g;
        const names = new Set(Array.from(hit.c.items.values(), (x) => x.draft.name)), base = hit.d.draft.name.replace(/ \d{1,2}$/, '');
        let name = '';
        for (let k = 2; k < 99; k++) { name = base.slice(0, 24 - 1 - String(k).length).trim() + ' ' + k; if (!names.has(name)) break; }
        return this.putDraft(hit.c, this.newId(), Object.assign({}, g.doc, { name }), 1);
    }

    /** A name is what the format says it is: the smallest document with this name has nothing against it. */
    nameOk(name) {
        if (typeof name !== 'string' || !name || Array.from(name).length > 24) return false;
        try { return this.verdict(Object.assign({}, this.core.blank('u_000000'), { name })).ok; } catch (e) { return false; }
    }
    async rename(id, name) {
        const hit = this.find(id);
        if (!hit) return { err: 'gone' };
        if (!this.nameOk(name)) return { err: 'name' };
        const g = await this.draftDoc(hit.c, id);
        if (!g.doc) return g;
        if (g.doc.name === name) return { id, n: hit.d.draft.n };
        return this.putDraft(hit.c, id, Object.assign({}, g.doc, { name }), hit.d.draft.n + 1);
    }

    /** The files of one dashboard, the car's first. Rejects when they stay. */
    async wipe(car, id) {
        const rm = (f) => fsp.unlink(f).catch((e) => { if (e.code !== 'ENOENT') throw e; });
        await rm(this.file(car, id, 'sent'));
        await rm(this.file(car, id));
        let old = [];
        try { old = await fsp.readdir(path.join(this.dir, car, 'old')); } catch (e) { old = []; }
        for (const f of old) if (f.indexOf(id + '.') === 0) await rm(path.join(this.dir, car, 'old', f));
    }
    async remove(id) {
        const hit = this.find(id);
        if (!hit) return { err: 'gone' };
        const { c, d } = hit, rev = (await this.nextRev(c, id)) - 1;
        try { await this.wipe(c.car, id); } catch (e) {
            // half gone: what is left is read again
            c.blind = true;
            return this.trouble(e);
        }
        this.fine();
        c.items.delete(d.id);
        c.hurt.delete(id);
        c.gone.set(id, { rev, at: this.now() });
        await this.persist(c);
        return { id };
    }

    /** What was drawn before a car was paired goes to this car, as far as there is room. */
    async adopt(car) {
        const from = this.cars.get(NOCAR);
        if (!from || !from.items.size || !CAR_RE.test(car)) return 0;
        let n = 0;
        for (const id of Array.from(from.items.keys())) {
            const c = this.cars.get(car) || this.blankCar(car);
            if (c.blind || c.items.size >= ALL_MAX) break;
            if (this.find(id).c === from && !this.wasDeleted(id)) {
                const g = await this.draftDoc(from, id);
                if (!g.doc) continue;
                const r = await this.putDraft(c, id, g.doc, from.items.get(id).draft.n);
                if (r.err) break;
            }
            // here now: a cut before this line leaves it in both, and the next time it only goes from there
            await this.wipe(NOCAR, id).catch(() => {});
            from.items.delete(id);
            n++;
        }
        if (n) this.log.info('dash_adopt', { car, n });
        return n;
    }

    /* ---------------- the car ---------------- */

    /** index.json. A failure is kept in memory and written with the next change; the car's answer never waits for it to work. */
    async persist(c) {
        const now = this.now(), sent = {}, gone = {};
        c.items.forEach((d) => { if (d.sent) { const s = d.sent; sent[d.id] = { rev: s.rev, sha: s.sha, bytes: s.bytes, need: s.need, name: s.name, at: s.at }; } });
        // a deleted id stays known while the car has it, else a year
        const keep = Array.from(c.gone).filter(([id, g]) => (c.h && c.h[id.slice(2)]) || now - g.at < GONE_MS).sort((a, b) => b[1].at - a[1].at).slice(0, GONE_MAX);
        c.gone = new Map(keep);
        keep.forEach(([id, g]) => { gone[id] = g; });
        try {
            await this.open(c);
            await this.write(path.join(this.dir, c.car, 'index.json'), JSON.stringify({ v: 1, asked: c.asked, h: c.h, gone, sent }));
            c.dirty = c.late = false;
            c.savedAt = now;
            this.fine();
            return true;
        } catch (e) { c.dirty = true; this.trouble(e); return false; }
    }

    /** The car asked. have: what it says it has (parseHave) or null (it did not say); fault: { id, code } or null. -> did anything change. */
    async asked(car, have, fault) {
        const now = this.now(), c = this.cars.get(car) || this.blankCar(car);
        this.cars.set(car, c);
        // why it was refused is told once, each with its own question: kept with that file's line until the car says something else of it
        const h = have ? Object.assign({}, have) : Object.assign({}, c.h);
        Object.keys(h).forEach((k) => {
            const x = h[k], was = c.h && c.h[k];
            if (x.s !== 'r') return;
            const why = fault && fault.id.slice(2) === k ? fault.code : was && was.s === 'r' && was.rev === x.rev ? was.why : undefined;
            h[k] = why ? { s: x.s, rev: x.rev, why } : { s: x.s, rev: x.rev };
        });
        const news = (have || c.h) && JSON.stringify(h) !== JSON.stringify(c.h);
        c.asked = now;
        if (have || c.h) c.h = h;
        c.late = true;
        if ((news || c.dirty || Math.abs(now - c.savedAt) >= SAVE_MS) && !c.blind && this.root) await this.persist(c);
        return !!news;
    }
    /** Before the receiver stops: what is in memory only. */
    async close() {
        for (const c of this.cars.values()) if ((c.dirty || c.late) && !c.blind && this.root) await this.persist(c);
    }

    /** The car's list, or null: it cannot be given whole. */
    list(car) {
        if (!this.root) return null;
        const c = this.cars.get(car);
        if (!c) return [];
        if (c.blind || c.hurt.size) return null;
        return Array.from(c.items.values()).filter((d) => d.sent).sort((a, b) => (a.id < b.id ? -1 : 1))
            .map((d) => ({ id: d.id, rev: d.sent.rev, sha: d.sent.sha, bytes: d.sent.bytes, need: d.sent.need, name: d.sent.name }));
    }

    /** The bytes of one of them, only when they are the ones of the list (inside serial). -> { buf, sha } or null. */
    async bytes(car, id) {
        const c = this.cars.get(car), d = c && c.items.get(id);
        if (!d || !d.sent || d.sent.lost) return null;
        const sha = d.sent.sha;
        let r;
        try { r = await this.read(this.file(car, id, 'sent')); } catch (e) { this.trouble(e); return null; }
        if (r.buf && sha256(r.buf) === sha) return { buf: r.buf, sha };
        // damaged since it was read: its record stays in the list (the car keeps what it has), the owner sends it again
        d.sent = Object.assign({}, d.sent, { core: null, lost: true });
        this.log.error('dash_broken', { car, kind: 'sent' });
        return null;
    }
}

/** What index.json kept of the car's report: { <6>: { s: 'o' | 's' | 'r', rev, why? } } or null. */
function cleanHave(h) {
    if (!isObj(h)) return null;
    const out = {};
    Object.keys(h).slice(0, SENT_MAX).forEach((k) => { const x = h[k]; if (/^[a-z0-9]{6}$/.test(k) && isObj(x) && /^[osr]$/.test(x.s) && isInt(x.rev, 1, REV_MAX)) out[k] = Object.assign({ s: x.s, rev: x.rev }, x.s === 'r' && typeof x.why === 'string' && WHY_RE.test(x.why) ? { why: x.why } : null); });
    return out;
}

/** h= of the car: at most 12 of <6><letter><rev> joined by dots, '' : it has none. -> the object above, or null when it is not of this form. */
function parseHave(s) {
    if (typeof s !== 'string' || s.length > 200) return null;
    const out = {};
    if (s === '') return out;
    const list = s.split('.');
    if (list.length > SENT_MAX) return null;
    for (const x of list) {
        const m = /^([a-z0-9]{6})([osr])([1-9]\d{0,2})$/.exec(x);
        if (!m) return null;
        out[m[1]] = { s: m[2], rev: Number(m[3]) };
    }
    return out;
}

module.exports = { soundFile, DashStore, sane, parse, about, parseHave, cleanHave, ID_RE, NOCAR, ALL_MAX, SENT_MAX, REV_MAX, DEPTH_MAX, VALUES_MAX };
