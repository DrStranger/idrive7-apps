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
 */
class Turn {
    constructor() {
        this.tail = Promise.resolve();
        this.cars = new Map();          // car -> its uploads here
        this.n = 0;                     // ... of all cars
    }
    /** fn() when everybody before is done. -> what it gives, its rejection too. */
    run(fn) {
        const p = this.tail.then(fn);
        this.tail = p.then(() => {}, () => {});
        return p;
    }
    /** An upload's fn(), or null: too many wait. lim: { perCar, most }. */
    upload(car, lim, fn) {
        const mine = this.cars.get(car) || 0;
        if (mine >= lim.perCar || this.n >= lim.most) return null;
        this.cars.set(car, mine + 1);
        this.n++;
        const over = () => {
            const left = this.cars.get(car) - 1;
            if (left) this.cars.set(car, left); else this.cars.delete(car);
            this.n--;
        };
        const p = this.run(fn);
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
    constructor() { this.busy = false; this.line = []; }
    take() {
        if (this.busy) return new Promise((resolve) => { this.line.push(resolve); });
        this.busy = true;
        return Promise.resolve();
    }
    give() { const next = this.line.shift(); if (next) next(); else this.busy = false; }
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
module.exports = { Turn, unpacking: new Turn(), Gate, downloads: new Gate() };
