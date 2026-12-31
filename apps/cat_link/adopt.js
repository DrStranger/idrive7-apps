'use strict';
/**
 * adopt.js - puts what Cat Clusters handed over (grant.js, handed.json) in its places, each step harmless when done twice: whose car, the settings, the server.
 *
 * The same car: the id lies in data/rec/car.json, which the store reads once, at its start (shared/rec_store.js _loadCar), so it is written before that. While
 * trips of another id still wait here, the id stays: the server would refuse them for good. Recorded alone, without a server, they have no way out at all: then the
 * address goes in first, they are sent under their own id (a code for it), and only then comes the car handed over, with a key and a code of its own.
 * The server: the same address, a key of our own (shared/rec_upload.js setHost makes it), to be accepted on the phone. A key is bound to a car, so another car means
 * another key. One that is there for the same address and car stays.
 *
 *   adopt(handed, { dataDir, settings, recorder, up, log }) -> true: all in place; false: not yet, to be called again. Throws nothing of its own.
 *   adopt.settle(settings, { key: value })      those that exist here, with values that they may have; each only when it differs
 * Plain Node 8 (the car's 8.16.2).
 */
const fs = require('fs');
const path = require('path');
const { writeFileAtomicSync } = require('./atomic');
const { CAR_RE } = require('./rec_format');

const json = (f) => { try { const j = JSON.parse(fs.readFileSync(f, 'utf8')); return j && typeof j === 'object' ? j : null; } catch (e) { return null; } };
const some = (d) => { try { return fs.readdirSync(d).length > 0; } catch (e) { return false; } };
const mkdir = (d) => { try { fs.mkdirSync(d, 0o700); } catch (e) { if (e.code !== 'EEXIST') throw e; } };

/** Whose car this is from now on: 'same', 'new' (changed), 'wait'. */
function carOf(car, dir, rec) {
    if (typeof car !== 'string' || !CAR_RE.test(car)) return 'same';
    const store = rec.store, file = path.join(dir, 'car.json'), kept = json(file);
    if (rec.storeOn && !store.car) return 'wait';                       // it is reading the file at this moment
    const now = store.car || (kept && kept.car) || null;
    if (now === car) return 'same';
    const st = store.stats();
    if (now !== null && (rec.trip || st.unsentSegs > 0 || st.pending > 0 || some(path.join(dir, 'q')))) return 'wait';
    mkdir(dir);
    if (writeFileAtomicSync(file, JSON.stringify({ car }))) return 'wait';
    if (store.car) store.car = car;
    return now === null ? 'same' : 'new';
}

function settle(settings, o) {
    Object.keys(o).forEach((k) => {
        const it = settings.item(k), v = o[k];
        if (!it || settings.get(k) === v) return;
        if (it.type === 'bool' ? typeof v === 'boolean' : it.type === 'choice' && it.options.some((x) => x[0] === v)) settings.set(k, v);
    });
}
/** The address in server.json, as handed over: the usual port is not said. */
const addressOf = (j) => j.host + (typeof j.port === 'number' && j.port !== 443 ? ':' + j.port : '') + (j.prefix || '');

function adopt(h, o) {
    const dir = path.join(o.dataDir, 'rec'), car = carOf(h.car, dir, o.recorder);
    if (car === 'wait') {
        if (h.host && o.up && o.recorder.store.car && !json(path.join(dir, 'server.json')) && !o.up.view().host) o.recorder.setHost(h.host);
        return false;
    }
    settle(o.settings, h.settings);
    if (h.host && o.up) {
        const there = json(path.join(dir, 'server.json'));
        if (!there || addressOf(there) !== h.host) o.recorder.setHost(h.host); else if (car === 'new') o.recorder.reconnect();
    }
    return true;
}

module.exports = adopt;
module.exports.settle = settle;
