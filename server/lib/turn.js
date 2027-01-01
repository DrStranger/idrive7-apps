'use strict';
/**
 * turn.js - one segment unpacked at a time. A body of 235 KB may unpack to 16 MiB and take most of the 256 MB the
 * container has once it is parsed: two of them at once end the process. So whatever unpacks a car's upload takes the
 * one turn of the process: an upload (ingest.js: unpack, parse, store), and a stored segment that is read again
 * (trips.js eachSegment). First come, first served.
 *
 * An upload does not wait without end, for its body lies in memory: `perCar` of one car (the one under way counts) and
 * `most` of all cars may be here, a further one is told to come back (upload() -> null; ingest.js answers 503 busy).
 * One car alone, however fast it sends, so never takes the place of another.
 *
 * No turn may be taken inside a turn: it would wait for itself.
 *
 * Whoever unpacks has a place of the room that the heavy answers share too (`memory`, turns.js): a minute of an upload or a recount, a minute of a download, a big list
 * that «Данные» looks through: one of them at any moment, and one heavy answer beside it. A minute that is parsed from more than BIG (a car's own has 1 MB) has the room for itself.
 * RaceBox's work (racebox_web.js serial) holds a place from its start to its end (`hold`), and reads its minutes piece by piece (trips.js eachPart).
 */
const { Turns } = require('./turns');

const BIG = 4 * 1024 * 1024;
/** Is this gzip file so long unpacked? By its own word, in its last four bytes. */
const big = (gz) => !!gz && gz.length >= 18 && gz.readUInt32LE(gz.length - 4) > BIG;
/** ... and is that word true? A file made of several gzip files one after the other says the length of its last one only. The car never writes one. */
const honest = (gz, text) => gz.length >= 18 && gz.readUInt32LE(gz.length - 4) === text.length;

/** The memory is the process's, so the room is too. */
const memory = new Turns(2, 10000);
/** fn() with a minute's place in it. all: with the whole room. */
async function roomy(fn, all) { const back = await memory.minute(all); try { return await fn(); } finally { back(); } }

class Turn {
    constructor() {
        this.tail = Promise.resolve();
        this.cars = new Map();          // car -> its uploads here
        this.n = 0;                     // ... of all cars
    }
    /** fn() when everybody before is done; all: with nothing big beside it (big). -> what it gives, its rejection too. */
    run(fn, all) {
        const p = this.tail.then(() => roomy(fn, all));
        this.tail = p.then(() => {}, () => {});
        return p;
    }
    /** An upload's fn(), or null: too many wait. lim: { perCar, most }. */
    upload(car, lim, fn, all) {
        const mine = this.cars.get(car) || 0;
        if (mine >= lim.perCar || this.n >= lim.most) return null;
        this.cars.set(car, mine + 1);
        this.n++;
        const over = () => {
            const left = this.cars.get(car) - 1;
            if (left) this.cars.set(car, left); else this.cars.delete(car);
            this.n--;
        };
        const p = this.run(fn, all);
        p.then(over, over);
        return p;
    }
}

/**
 * One at a time for the downloads of trips, a minute of one after a minute of another (trips.js eachPiece). Each holds little (seg_read.js), but what twenty of them
 * let go of between their steps is freed late, and was half of the container. Whoever waits for a slow reader gives the place back meanwhile.
 *   await gate.take(); ... gate.give();        await gate.slow(promise): what it gives; over SLOW_MS the place is given back until it is there
 */
const SLOW_MS = 500;
class Gate {
    constructor() { this.busy = false; this.line = []; this.back = null; }
    async take() {
        if (this.busy) await new Promise((resolve) => { this.line.push(resolve); });
        this.busy = true;
        this.back = await memory.minute();
    }
    give() { this.back(); const next = this.line.shift(); if (next) next(); else this.busy = false; }
    async slow(p) {
        let timer = null, late = false;
        const wait = new Promise((resolve) => { timer = setTimeout(() => { late = true; resolve(); }, SLOW_MS); });
        await Promise.race([p, wait]);
        clearTimeout(timer);
        if (!late) return p;
        this.give();
        try { return await p; } finally { await this.take(); }
    }
}

/** The memory is the process's, so the turn is too. */
module.exports = { Turn, unpacking: new Turn(), Gate, downloads: new Gate(), memory, roomy, big, honest };
