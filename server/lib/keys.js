'use strict';
/**
 * keys.js - the cars' keys and pairing (API.md "Pairing"), kept in RECV_DATA/keys.json (atomic writes, one at a time):
 *
 *   { "v": 1,
 *     "cars": { "car-3f9a2c": { "added": ms, "keys": [{ "sha": "<sha256 of the key, hex>", "added": ms, "used": ms|null, "app": "0.29.0",
 *                                                        "name"?: "cat-clusters" | "cat-link", "cc"?: "0.46.0" }] } },
 *     "pending": [{ "id": "<16 hex>", "code": "482193", "car", "sha", "app", "ip", "at": ms, "exp": ms }] }
 *
 * Only the key's sha256 is ever stored (the car sends it in /pair; afterwards the key itself comes as Bearer and is
 * hashed to be looked up). RECV_TOKENS' static test keys are kept in memory only.
 *
 * A key belongs to one app of the car, and a car may have two: `name` says which app it is, `app` its version, `cc` the version of Cat Clusters
 * that Cat Link names beside its own; all three by the app's own word (its User-Agent, appOf), the last one heard.
 *
 * RECV_DATA/mine.json { "v": 1, "cars": ["car-3f9a2c"] }: the cars that carry «моя машина». Only they get the cameras of the bases the owner bought
 * (cams_web.js). A server that has no such file yet (it is updated from 0.48 or older) gives the flag to every car it knows at that start; a car
 * paired later has none until the owner sets it on /cars. A file of its own and not a field of keys.json: it goes into the archive without the keys.
 *
 * Pairing works only while the owner has opened the window on /cars («Открыть сопряжение», 10 min, in memory: a restart
 * closes it); the first approval closes it again. A car id already known gets the new key added (a car whose data/
 * was wiped comes back under the same id, so its trips stay together). One waiting pairing per address (IPv4, an IPv6
 * /64): a new key from it replaces the one it had (a car's «Подключить заново» too), so a stranger polling /pair holds
 * at most one of the pendingMax places and a car from another address still gets its code (makePlace: also when he has a whole
 * network); the owner picks the entry by the code the car shows.
 */
const crypto = require('crypto');
const net = require('net');
const path = require('path');
const F = require('./format');
const Files = require('./files');

const SHA_RE = /^[0-9a-f]{64}$/;
const APP_RE = /^[0-9.]{1,16}$/;
const ID_RE = /^[0-9a-f]{16}$/;
/** The apps of a car that talk to us, and what the pages call them. */
const APPS = { 'cat-clusters': 'Cat Clusters', 'cat-link': 'Cat Link' };
const MINE_MAX = 1000;
const isApp = (name) => typeof name === 'string' && Object.prototype.hasOwnProperty.call(APPS, name);

/** The User-Agent of a car's app: 'cat-clusters/x' or 'cat-link/x (cat-clusters/y)'. -> { name, app, cc } or null (some other). */
function appOf(ua) {
    const s = String(ua || ''), c = /^cat-clusters\/([0-9.]{1,16})(?: |$)/.exec(s);
    if (c) return { name: 'cat-clusters', app: c[1], cc: null };
    const l = /^cat-link\/([0-9.]{1,16})(?: \(cat-clusters\/([0-9.]{1,16})\))?(?: |$)/.exec(s);
    return l ? { name: 'cat-link', app: l[1], cc: l[2] || null } : null;
}
/** Which app a key belongs to, from a file: only what is known. An entry of 0.48 has no name: only Cat Clusters had keys then (nameOf). */
const whoseKey = (k) => Object.assign({}, isApp(k.name) ? { name: k.name } : {}, typeof k.cc === 'string' && APP_RE.test(k.cc) ? { cc: k.cc } : {});
const nameOf = (k) => APPS[isApp(k.name) ? k.name : 'cat-clusters'];
/** The Cat Clusters that the car of these keys (carsList) has: by the key heard last that says it, not by any last key: Cat Link draws nothing. */
function clustersOf(keys) {
    const said = keys.map((k) => ({ used: k.used || 0, v: k.name === 'cat-link' ? k.cc : k.app })).filter((x) => x.v);
    return said.length ? said.reduce((a, x) => (x.used > a.used ? x : a)).v : null;
}

/** When a key came or was heard last, from a file: a time that this server's clock has had, else null (one ahead of it would stay «the last» for good, and the pages make dates of it). */
const timeOf = (now) => (v) => (typeof v === 'number' && v >= 0 && v <= now + 86400000 ? v : null);
/** keys.json of an archive (server/KEEP.md), both ways -> { cars, phones }: what is the hash of a key and what belongs to it, nothing else; no time of it is ahead of the clock. */
function hashesOf(v, now) {
    const obj = (x) => !!x && typeof x === 'object' && !Array.isArray(x), t = timeOf(now), time = (x) => { const y = t(x); return y === null ? null : Math.min(y, now); };
    const cars = {}, phones = [], seen = new Set(), app = (x) => (typeof x === 'string' && APP_RE.test(x) ? x : null);
    const fresh = (sha) => typeof sha === 'string' && SHA_RE.test(sha) && !seen.has(sha) && !!seen.add(sha);
    Object.keys(obj(v) && obj(v.cars) ? v.cars : {}).slice(0, 1000).forEach((car) => {
        const c = v.cars[car];
        if (!F.CAR_RE.test(car) || !obj(c) || !Array.isArray(c.keys)) return;
        cars[car] = { added: time(c.added) || 0, keys: c.keys.slice(0, 100).filter((k) => obj(k) && fresh(k.sha)).map((k) => Object.assign({ sha: k.sha, added: time(k.added) || 0, used: time(k.used), app: app(k.app) }, whoseKey(k))) };
    });
    (obj(v) && Array.isArray(v.phones) ? v.phones : []).slice(0, 100).forEach((p) => {
        if (obj(p) && /^[0-9a-f]{16}$/.test(p.id) && typeof p.name === 'string' && fresh(p.sha)) phones.push({ id: p.id, sha: p.sha, name: p.name.slice(0, 40), app: app(p.app), added: time(p.added) || 0, used: time(p.used) });
    });
    return { cars, phones };
}

const sha256hex = (s) => crypto.createHash('sha256').update(s).digest('hex');

/** A client address as pairing counts it: an IPv4 (also IPv4-mapped) as it is, an IPv6 by its /64 (a host has one). */
function addrBucket(ip) {
    const s = String(ip || '').toLowerCase().replace(/%.*$/, '');
    const m = /^::ffff:(\d{1,3}(\.\d{1,3}){3})$/.exec(s);
    if (m) return m[1];
    if (!net.isIPv6(s)) return s;
    const halves = s.split('::');
    const part = (x) => (x ? x.split(':') : []);
    const v4 = (a) => (a.length && a[a.length - 1].indexOf('.') >= 0 ? a.slice(0, -1).concat(['0', '0']) : a);    // a dotted tail: 2 groups
    const head = v4(part(halves[0])), tail = halves.length > 1 ? v4(part(halves[1])) : [];
    const groups = halves.length > 1 ? head.concat(new Array(Math.max(0, 8 - head.length - tail.length)).fill('0'), tail) : head;
    return groups.slice(0, 4).map((g) => (parseInt(g, 16) || 0).toString(16)).join(':') + '::/64';
}

/** The network an address is in, for the places of the pairing list: an IPv4 by its /24, an IPv6 by its /48 (what a provider gives one customer). */
function netOf(ip) {
    const b = addrBucket(ip);
    return net.isIPv4(b) ? b.replace(/\.\d+$/, '.0/24') : b.replace(/:[0-9a-f]*::\/64$/, '::/48');
}

class Keys {
    constructor(cfg, store, log) {
        this.cfg = cfg;
        this.store = store;
        this.log = log;
        this.data = { v: 1, cars: {}, pending: [] };
        this.byHash = new Map();          // sha -> { car, entry, static }
        this.window = 0;                  // pairing open until (ms), 0 closed
        this.saving = Promise.resolve();
        this.dirtyUse = false;
        this.unsaved = false;             // a change is not on the disk: tried again every minute and at the stop, else a key that was taken away works again
        this.unread = null;               // why keys.json, which is there, cannot be read: no unknown key is judged and nothing is written over it
        this.shut = false;                // closeAll(cars) came while it could not be read
        this.savedAt = 0;
        this.pairCalls = new Map();       // address bucket -> [at, ...]
        this.mine = new Set();            // the cars with the flag «моя машина»
        this.mineDirty = false;           // ... that are not on the disk yet
        this.mineWaits = false;           // ... that are to be found once keys.json can be read (loadMine)
    }

    async load() {
        await this.read();
        await this.loadMine();
        return this;
    }

    /**
     * keys.json into the memory. Only a file that is not there is an empty list; a broken one is set aside as keys.json.broken-<ms> (the cars then pair
     * again). One that cannot be read, or not be set aside, stays as it is: `unread`, and maybeSaveUse() asks again every minute. -> it was read
     */
    async read() {
        const file = this.store.keysPath(), fsp = require('fs').promises, was = this.unread;
        const cannot = (e) => {
            this.unread = String(e && e.code || 'error');
            if (this.unread !== was) this.log.error('keys_unread', { reason: this.unread });
            this.reindex();
            return false;
        };
        let raw = null;
        try { raw = await Files.read(file, 'utf8'); } catch (e) { if (e.code === 'not_file') raw = ''; else if (e.code !== 'ENOENT') return cannot(e); }
        if (raw !== null) {
            let d = null;
            try { d = JSON.parse(raw); } catch (e) { d = null; }
            if (d && d.v === 1 && d.cars && typeof d.cars === 'object' && Array.isArray(d.pending)) this.data = this.clean(d);
            else {
                const aside = file + '.broken-' + this.cfg.now();
                try { await fsp.rename(file, aside); } catch (e) { return cannot(e); }
                this.log.error('keys_broken', { name: path.basename(aside) });
            }
        }
        this.unread = null;
        this.reindex();
        if (was) this.log.info('keys_unread', { result: 'ok' });
        return true;
    }

    /** keys.json could not be read at the start: once more. */
    async readAgain() {
        if (!(await this.read())) return;
        if (this.mineWaits) await this.loadMine();
        if (this.shut) { this.shut = false; await this.closeAll(true); }
    }

    minePath() { return path.join(this.store.root, 'mine.json'); }

    /** mine.json; none: the first start of a version that knows the flag. One that cannot be read gives it to nobody: the owner sets it again. */
    async loadMine() {
        const fsp = require('fs').promises, file = this.minePath();
        let raw = null, d = null;
        try { raw = await Files.read(file, 'utf8'); } catch (e) {
            if (e.code === 'not_file') raw = ''; else if (e.code !== 'ENOENT') { this.log.error('mine_broken', { code: e.code || 'error' }); return; }
        }
        this.mineWaits = raw === null && !!this.unread;                 // (which cars it knows is not known yet)
        if (this.mineWaits) return;
        if (raw === null) {
            const known = this.carsList().map((c) => c.car).concat(await this.store.carsOnDisk());
            this.mine = new Set(known);
            await this.saveMine().catch(() => {});
            if (this.mine.size) this.log.info('car_mine', { result: 'first', n: this.mine.size });
            return;
        }
        try { d = JSON.parse(raw); } catch (e) { d = null; }
        if (d && d.v === 1 && Array.isArray(d.cars)) { this.mine = new Set(d.cars.filter((c) => typeof c === 'string' && F.CAR_RE.test(c)).slice(0, MINE_MAX)); return; }
        const aside = file + '.broken-' + this.cfg.now();
        await fsp.rename(file, aside).catch(() => {});
        this.log.error('mine_broken', { name: path.basename(aside) });
        await this.saveMine().catch(() => {});
    }
    /** mine.json, in the queue of keys.json; what could not be written is tried again every minute. */
    saveMine() {
        this.mineDirty = true;
        const next = this.saving.then(async () => { await this.store.writeAtomic(this.minePath(), JSON.stringify({ v: 1, cars: Array.from(this.mine).sort() })); this.mineDirty = false; });
        this.saving = next.catch((e) => { this.log.error('mine_save', { code: e.code || 'error' }); });
        return next;
    }
    isMine(car) { return this.mine.has(car); }
    /** «Моя машина» on or off. -> false: not on the disk (nothing changed then). */
    async setMine(car, on) {
        const was = new Set(this.mine);
        if (on) this.mine.add(car); else this.mine.delete(car);
        try { await this.saveMine(); } catch (e) { this.mine = was; return false; }
        this.log.info('car_mine', { car, result: on ? 'on' : 'off' });
        return true;
    }

    /** Only well-formed entries survive a load. */
    clean(d) {
        const out = { v: 1, cars: {}, pending: [] }, time = timeOf(this.cfg.now());
        Object.keys(d.cars).forEach((car) => {
            const c = d.cars[car];
            if (!F.CAR_RE.test(car) || !c || !Array.isArray(c.keys)) return;
            out.cars[car] = {
                added: time(c.added) || 0,
                keys: c.keys.filter((k) => k && SHA_RE.test(k.sha)).map((k) => Object.assign({
                    sha: k.sha, added: time(k.added) || 0, used: time(k.used), app: APP_RE.test(k.app) ? k.app : null
                }, whoseKey(k)))
            };
        });
        out.pending = d.pending.filter((p) => p && ID_RE.test(p.id) && /^\d{6}$/.test(p.code) && F.CAR_RE.test(p.car) && SHA_RE.test(p.sha))
            .map((p) => Object.assign({ id: p.id, code: p.code, car: p.car, sha: p.sha, app: APP_RE.test(p.app) ? p.app : null, ip: typeof p.ip === 'string' ? p.ip.slice(0, 64) : '', at: Number(p.at) || 0, exp: Number(p.exp) || 0 }, whoseKey(p)));
        return out;
    }

    reindex() {
        this.byHash = new Map();
        Object.keys(this.data.cars).forEach((car) => {
            this.data.cars[car].keys.forEach((k) => this.byHash.set(k.sha, { car, entry: k, static: false }));
        });
        this.cfg.tokens.forEach((t) => {
            const sha = sha256hex(t.token);
            if (!this.byHash.has(sha)) this.byHash.set(sha, { car: t.car, entry: { sha, added: 0, used: null, app: null }, static: true });
        });
    }

    /** keys.json written atomically, one write at a time, as it is when its turn comes. One that fails stays `unsaved`. */
    save() {
        if (this.unread) return Promise.reject(Object.assign(new Error('keys.json is not read'), { code: 'keys_unread' }));
        this.unsaved = true;
        this.savedAt = this.cfg.now();
        const next = this.saving.then(() => {
            this.unsaved = false;
            this.dirtyUse = false;
            return this.store.writeAtomic(this.store.keysPath(), JSON.stringify(this.data));
        });
        this.saving = next.catch((e) => { this.unsaved = true; this.log.error('keys_save', { code: e.code || 'error' }); });
        return next;
    }

    /** Every minute: what is not on the disk yet, and the keys' last-used times when they changed and the last save is 5 min old. */
    maybeSaveUse() {
        if (this.unread) return this.readAgain().catch(() => {});
        if (this.mineDirty) this.saveMine().catch(() => {});
        if (this.unsaved) return this.save().catch(() => {});
        if (this.dirtyUse && this.cfg.now() - this.savedAt >= 5 * 60000) return this.save().catch(() => {});
        return Promise.resolve();
    }

    expire() {
        const now = this.cfg.now();
        const before = this.data.pending.length;
        this.data.pending = this.data.pending.filter((p) => p.exp > now);
        return before !== this.data.pending.length;
    }

    /**
     * The key from a Bearer header -> { state: 'ok', car, fp, static } | { state: 'pending', car } | { state: 'unknown' } | { state: 'unread' }: nobody
     * can say now, keys.json cannot be read.
     * 'ok' also marks the key used. who: the app that asks (appOf its User-Agent) or null: the version a key was paired
     * with is soon an old one, and «Приборы» has to know what this car can draw. name: of the key's app, when it is known.
     */
    lookup(key, who) {
        if (typeof key !== 'string' || !key) return { state: 'unknown' };
        const sha = sha256hex(key);
        const hit = this.byHash.get(sha);
        if (hit && crypto.timingSafeEqual(Buffer.from(hit.entry.sha, 'hex'), Buffer.from(sha, 'hex'))) {
            if (!hit.static) { hit.entry.used = this.cfg.now(); this.dirtyUse = true; }
            if (who) {
                hit.entry.app = who.app;
                hit.entry.name = who.name;
                if (who.cc) hit.entry.cc = who.cc; else delete hit.entry.cc;
            }
            return { state: 'ok', car: hit.car, sha, fp: sha.slice(0, 8), static: hit.static, name: hit.entry.name || null };
        }
        this.expire();
        const p = this.data.pending.find((x) => x.sha === sha);
        if (p) return { state: 'pending', car: p.car };
        return { state: this.unread ? 'unread' : 'unknown' };
    }

    /** The key of a lookup is still good: asked again when a body has come in. */
    still(a) { return this.byHash.has(a.sha); }
    /** The cars that may send: those with a key. */
    senders() { return Array.from(new Set(Array.from(this.byHash.values()).map((h) => h.car))); }

    /* ---------------- the pairing window ---------------- */

    windowLeft() {
        const left = this.window - this.cfg.now();
        return left > 0 ? left : 0;
    }
    openWindow() {
        this.window = this.cfg.now() + this.cfg.pairWindowMs;
        this.log.info('pair_window', { result: 'open', until: new Date(this.window).toISOString() });
    }
    closeWindow() {
        if (this.window) this.log.info('pair_window', { result: 'closed' });
        this.window = 0;
    }

    /** Pair calls per address (an IPv6 by its /64): true when this one is over the limit (pairPerIp in 10 min). */
    pairTooOften(ip) {
        const now = this.cfg.now();
        const b = addrBucket(ip);
        const list = (this.pairCalls.get(b) || []).filter((t) => now - t < 10 * 60000);
        list.push(now);
        if (this.pairCalls.size > 10000) this.pairCalls.clear();
        this.pairCalls.set(b, list);
        return list.length > this.cfg.pairPerIp;
    }

    /** Checks a /pair body: { car, key_sha256, app }. -> the clean fields or null. */
    static pairBody(b) {
        if (!b || typeof b !== 'object' || Array.isArray(b)) return null;
        const car = b.car, sha = b.key_sha256, app = b.app;
        if (typeof car !== 'string' || !F.CAR_RE.test(car)) return null;
        if (typeof sha !== 'string' || !SHA_RE.test(sha)) return null;
        if (typeof app !== 'string' || !APP_RE.test(app)) return null;
        return { car, sha, app };
    }

    /**
     * A checked pairing request from ip. -> { status, body, retryAfter? } as API.md /api/v1/pair says. who: the app that asks (appOf), or null.
     */
    async pair(req, ip, who) {
        const now = this.cfg.now();
        const known = this.byHash.get(req.sha);
        if (known) {
            if (known.car === req.car) return { status: 200, body: { ok: true, approved: true } };
            return { status: 403, body: { ok: false, error: 'wrong_car', retry: 'later' }, retryAfter: 1800 };
        }
        if (this.unread) return { status: 503, body: { ok: false, error: 'keys_unread', retry: 'backoff' }, retryAfter: 300 };
        const changed = this.expire();
        const same = this.data.pending.find((p) => p.sha === req.sha);
        if (same) {
            if (changed) await this.save().catch(() => {});
            return { status: 201, body: { ok: true, code: same.code, ttl_s: Math.max(1, Math.round((same.exp - now) / 1000)) } };
        }
        if (!this.windowLeft()) {
            if (changed) await this.save().catch(() => {});
            return { status: 403, body: { ok: false, error: 'pairing_closed', retry: 'later' }, retryAfter: 10 };
        }
        // only calls that would make a new code count against the address (a car asking again while the window is
        // closed, or for the code it already has, costs nothing and must not lock it out once the owner opens it)
        if (this.pairTooOften(ip)) return { status: 429, body: { ok: false, error: 'rate_limited', retry: 'backoff' }, retryAfter: 60 };
        // one waiting pairing per address: a new key from it replaces the one it had (never too_many_pending for it)
        const bucket = addrBucket(ip);
        const mine = this.data.pending.findIndex((x) => addrBucket(x.ip) === bucket);
        if (mine >= 0) this.data.pending.splice(mine, 1);
        if (this.data.pending.length >= this.cfg.pendingMax && !this.makePlace(ip)) {
            return { status: 429, body: { ok: false, error: 'too_many_pending', retry: 'backoff' }, retryAfter: 60 };
        }
        let code;
        do { code = String(crypto.randomInt(0, 1000000)).padStart(6, '0'); } while (this.data.pending.some((p) => p.code === code));
        const p = Object.assign({ id: crypto.randomBytes(8).toString('hex'), code, car: req.car, sha: req.sha, app: req.app, ip: String(ip).slice(0, 64), at: now, exp: now + this.cfg.pairTtlMs }, who ? whoseKey(who) : {});
        this.data.pending.push(p);
        await this.save();
        this.log.info('pair_pending', { car: req.car, app: req.app, ip });
        return { status: 201, body: { ok: true, code, ttl_s: Math.round(this.cfg.pairTtlMs / 1000) } };
    }

    /**
     * The list is full: the newest pairing of the network that has the most places goes, when that has at least two more than this address's own.
     * So the places are shared by networks: who holds many addresses of one never keeps a car of another out, and a lone car is never put out.
     */
    makePlace(ip) {
        const of = new Map(), mine = netOf(ip);
        this.data.pending.forEach((p) => { const k = netOf(p.ip); if (!of.has(k)) of.set(k, []); of.get(k).push(p); });
        const most = Array.from(of.values()).reduce((a, x) => (x.length > a.length ? x : a), []);
        if (most.length < (of.get(mine) || []).length + 2) return false;
        const p = most[most.length - 1];                    // (in the order they came)
        this.data.pending.splice(this.data.pending.indexOf(p), 1);
        this.log.info('pair_dropped', { car: p.car, ip: p.ip });
        return true;
    }

    pendingList() {
        this.expire();
        return this.data.pending.slice().sort((a, b) => b.at - a.at);
    }

    /** «Принять»: the pending key joins its car (made when new); the window closes. -> the car id or null. */
    async approve(id) {
        this.expire();
        const i = this.data.pending.findIndex((p) => p.id === id);
        if (i < 0) return null;
        const p = this.data.pending[i];
        this.data.pending.splice(i, 1);
        const now = this.cfg.now();
        if (!this.data.cars[p.car]) this.data.cars[p.car] = { added: now, keys: [] };
        const entry = Object.assign({ sha: p.sha, added: now, used: null, app: p.app }, whoseKey(p));
        this.data.cars[p.car].keys.push(entry);
        this.byHash.set(p.sha, { car: p.car, entry, static: false });
        this.closeWindow();
        await this.save();
        this.log.info('pair_approved', { car: p.car, fp: p.sha.slice(0, 8) });
        return p.car;
    }

    /** «Отклонить». */
    async reject(id) {
        const i = this.data.pending.findIndex((p) => p.id === id);
        if (i < 0) return false;
        const p = this.data.pending.splice(i, 1)[0];
        await this.save();
        this.log.info('pair_rejected', { car: p.car });
        return true;
    }

    /** «Отключить ключ»: the key with this fingerprint (8 hex of its sha256) of this car. Static keys stay. */
    async revoke(car, fp) {
        const c = this.data.cars[car];
        if (!c || !/^[0-9a-f]{8}$/.test(fp)) return false;
        const i = c.keys.findIndex((k) => k.sha.slice(0, 8) === fp);
        if (i < 0) return false;
        const k = c.keys.splice(i, 1)[0];
        this.byHash.delete(k.sha);
        await this.save();
        this.log.info('key_revoked', { car, fp });
        return true;
    }

    /** All closed (logins.js): the window; cars: every key and what waits for a yes too. Static keys stay. Rejects when it is not on the disk (it holds all the same). */
    async closeAll(cars) {
        this.closeWindow();
        if (!cars) return;
        if (this.unread) { this.shut = true; await this.save(); }           // (rejects; it is done as soon as the list can be read)
        const n = Object.keys(this.data.cars).reduce((a, c) => a + this.data.cars[c].keys.length, 0);
        Object.keys(this.data.cars).forEach((c) => { this.data.cars[c].keys = []; });
        this.data.pending = [];
        this.reindex();
        this.log.info('key_revoked', { result: 'all', n });
        await this.save();
    }

    /** [{ car, added, keys: [{ fp, added, used, app, name, cc, static }] }] by car id. */
    carsList() {
        const map = new Map();
        Object.keys(this.data.cars).forEach((car) => {
            map.set(car, { car, added: this.data.cars[car].added, keys: this.data.cars[car].keys.map((k) => ({ fp: k.sha.slice(0, 8), added: k.added, used: k.used, app: k.app, name: k.name || null, cc: k.cc || null, static: false })) });
        });
        this.byHash.forEach((h, sha) => {
            if (!h.static) return;
            if (!map.has(h.car)) map.set(h.car, { car: h.car, added: 0, keys: [] });
            map.get(h.car).keys.push({ fp: sha.slice(0, 8), added: 0, used: null, app: h.entry.app, name: h.entry.name || null, cc: h.entry.cc || null, static: true });
        });
        return Array.from(map.values()).sort((a, b) => (a.car < b.car ? -1 : 1));
    }
}

module.exports = { timeOf, hashesOf, MINE_MAX, Keys, sha256hex, addrBucket, netOf, appOf, whoseKey, nameOf, clustersOf, SHA_RE, APP_RE, ID_RE };
