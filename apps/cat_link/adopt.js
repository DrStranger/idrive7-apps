'use strict';
/**
 * adopt.js - puts what Cat Clusters handed over (grant.js, handed.json) in its places, each step harmless when done twice: whose car, the settings, the server.
 *
 * It says true only when all of it lies on the flash, read back from there: a death at any step finds handed.json not done, and the next start goes on.
 *
 * The same car: the id lies in data/rec/car.json, which the store reads once, at its start (shared/rec_store.js _loadCar), so it is written before that. While
 * trips of another id still wait here, the id stays: the server would refuse them for good. Recorded alone, without a server, they have no way out at all: then the
 * address goes in first, they are sent under their own id (a code for it), and only then comes the car handed over, with a key and a code of its own.
 * The server: the same address, a key of our own (shared/rec_upload.js setHost makes it), to be accepted on the phone. A key is bound to a car, so another car means
 * another key: the accepted one goes first, then the id is changed. One that is there for the same address and car stays.
 *
 *   adopt(handed, o)      o: { dataDir, settings, recorder, up }, the same object each time -> true: all of it lies there; else why not yet: 'car' (another car's trips go
 *                         first) | 'flash' (it takes no write) | 'soon' (on its way): to be called again. Throws nothing of its own.
 *   adopt.settle(settings, { key: value })      those that exist here, with values that they may have; each only when it differs
 *   adopt.kept(o) -> does server.json hold the address, the key and the pairing that the uploader goes by? If not, it is written once more
 *   adopt.ground(dataDir) -> null: the folders that the trips go into are there; else why they cannot be made. shared/rec_store.js makes them at its start alone:
 *                         a flash that was full then would take no trip later, with room again
 * Plain Node 8 (the car's 8.16.2).
 */
const fs = require('fs');
const path = require('path');
const { writeFileAtomicSync } = require('./atomic');
const { CAR_RE } = require('./rec_format');

const AGAIN = 5;                             // a refused write of server.json: again after so many calls (one a second)
const json = (f) => { try { const j = JSON.parse(fs.readFileSync(f, 'utf8')); return j && typeof j === 'object' ? j : null; } catch (e) { return null; } };
const some = (d) => { try { return fs.readdirSync(d).length > 0; } catch (e) { return false; } };
const mkdir = (d) => { try { fs.mkdirSync(d, 0o700); } catch (e) { if (e.code !== 'EEXIST') throw e; } };
const serverOf = (o) => json(path.join(o.dataDir, 'rec', 'server.json'));

/** What the uploader writes in its own time: one at a time, and after a refusal not at once again -> why it does not lie there yet. */
function ask(t, fn) {
    if (t.busy) return 'soon';
    if (t.wait > 0) { t.wait--; return 'flash'; }
    const again = t.tried === true, end = (r) => { t.busy = false; t.tried = true; t.wait = again ? AGAIN : 0; t.no = !!r && r.ok !== true && r.why !== 'none'; };
    t.busy = true;
    Promise.resolve(fn()).then(end, () => end(null));
    return again ? 'flash' : 'soon';
}

/** Whose car this is from now on -> null: it is, on the flash; else why not. */
function carOf(car, o, t) {
    if (typeof car !== 'string' || !CAR_RE.test(car)) return null;
    const rec = o.recorder, store = rec.store, dir = path.join(o.dataDir, 'rec'), file = path.join(dir, 'car.json'), kept = json(file);
    if (rec.storeOn && !store.car) return 'soon';                       // it is reading the file at this moment
    const now = store.car || (kept && kept.car) || null;
    if (now === car && kept && kept.car === car) return null;
    const st = store.stats(), there = serverOf(o);
    if (now !== null && now !== car && (rec.trip || st.unsentSegs > 0 || st.pending > 0 || some(path.join(dir, 'q')))) return 'car';
    if (now !== null && now !== car && there && there.paired === true) return ask(t, () => rec.reconnect());
    try { mkdir(dir); } catch (e) { return 'flash'; }
    if (writeFileAtomicSync(file, JSON.stringify({ car }))) return 'flash';
    if (store.car) store.car = car;
    // (a code asked for under the other id is worth nothing)
    if (now !== null && now !== car && there) rec.reconnect();
    return null;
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

/** -> null: the address lies in server.json with a key of ours; else why not yet. */
function hostOf(host, o, t) {
    const there = serverOf(o), v = o.up.view();
    if (there && typeof there.key === 'string' && (addressOf(there) === host || (t.tried && v && addressOf(there) === v.url))) return null;
    // (not an address: nothing to wait for; the page asks for one)
    return t.no ? null : ask(t, () => o.recorder.setHost(host));
}

function adopt(h, o) {
    const s = o.state && o.state.n === h.n ? o.state : (o.state = { n: h.n, set: false, key: {}, host: {} }), no = carOf(h.car, o, s.key);
    if (no) {
        if (no === 'car' && h.host && o.up && o.recorder.store.car && !serverOf(o) && !o.up.view().host) o.recorder.setHost(h.host);
        return no;
    }
    if (!s.set) { settle(o.settings, h.settings); s.set = true; }
    const at = h.host && o.up ? hostOf(h.host, o, s.host) : null;
    return at || (o.settings.unsaved === true ? 'flash' : true);
}

function kept(o) {
    const up = o.up, c = up && up._ready === true ? up._cfg : null, there = c ? serverOf(o) : null;
    if (!c || (there && there.key === c.key && addressOf(there) === addressOf(c) && there.paired === !!c.paired)) return true;
    up._save();
    return false;
}

function ground(dataDir) {
    try { ['', 'tmp', 'q', 'bad'].map((d) => path.join(dataDir, 'rec', d)).forEach((d) => { if (!fs.existsSync(d)) mkdir(d); }); } catch (e) { return e; }
    return null;
}

module.exports = adopt;
Object.assign(module.exports, { settle, kept, ground });
