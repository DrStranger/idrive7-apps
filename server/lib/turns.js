'use strict';
/**
 * turns.js - only a few big things are in memory at a time. One page of a trip with every column, or of a long list of documents, takes tens of megabytes while it is
 * made, and so does a minute of a trip that somebody unpacks; the container has 256. So all of them share the places of one room (turn.js `memory`): twenty answers at
 * once are made two by two, and while a minute is unpacked, by an upload, a recount, a download or the look for «Данные», one answer beside it; none beside a minute that takes the whole room.
 *
 *   const turns = new Turns(2, 10000);
 *   if (await turns.take(res)) ... make the answer          // false: the client went while it waited, nothing to answer
 *   const back = await turns.minute(all); ... back();       // work that no answer ends: one at a time, and before the answers that wait; all: nothing beside it
 *   await turns.hold(fn)                                    // long work (RaceBox): a place from its start to its end. It may take plain minutes itself; one that wants all waits for its end
 *
 * An answer's turn is given back by itself when it has left or its client has gone, and after `most` ms at the latest: somebody who reads his answer slowly keeps
 * nobody waiting for ever. Whoever has a minute's turn waits for no client and for no other turn.
 */
class Turns {
    constructor(n, most) { this.n = this.free = n; this.most = most; this.line = []; this.minutes = []; this.busy = this.held = this.after = false; }

    go() {
        while (this.free > 0) {
            // beside hold() one place is left: a minute that wants all of them stands back until the hold is over, for the others may be those the hold waits for,
            // and an answer and a minute go by turns
            const i = this.busy || (this.held && this.after && this.line.length) ? -1 : this.minutes.findIndex((m) => !this.held || m.takes === 1), next = this.minutes[i];
            if (next) {
                if (this.free < next.takes) return;                     // (it waits for the answers under way, and the others wait for it)
                this.minutes.splice(i, 1);
                this.busy = this.after = true;
                this.free -= next.takes;
                next.go();
            } else if (this.line.length) { this.free--; this.after = false; this.line.shift()(); } else return;
        }
    }

    async minute(all) {
        const takes = all ? this.n : 1;
        await new Promise((go) => { this.minutes.push({ go, takes }); this.go(); });
        let mine = true;
        return () => { if (mine) { mine = false; this.busy = false; this.free += takes; this.go(); } };
    }

    /** fn() with one place from its start to its end, and it may take plain minutes meanwhile. One hold at a time (racebox_web.js serial). */
    async hold(fn) {
        await new Promise((r) => { this.line.push(r); this.go(); });
        this.held = true;
        try { return await fn(); } finally { this.held = false; this.free++; this.go(); }
    }

    async take(res) {
        await new Promise((r) => { this.line.push(r); this.go(); });
        let mine = true;
        const back = () => {
            if (!mine) return;
            mine = false;
            clearTimeout(timer);
            this.free++;
            this.go();
        };
        const timer = setTimeout(back, this.most);
        if (timer.unref) timer.unref();
        if (res.destroyed || res.writableEnded) { back(); return false; }
        res.once('finish', back);
        res.once('close', back);
        return true;
    }
}

module.exports = { Turns };
