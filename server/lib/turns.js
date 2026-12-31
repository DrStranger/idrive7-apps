'use strict';
/**
 * turns.js - only a few big answers are in memory at a time. One page of a trip with every column, or of a long list of documents, takes tens
 * of megabytes while it is made, and the container has 256: twenty at once are made two by two, and the others wait their turn.
 *
 *   const turns = new Turns(2, 10000);
 *   if (await turns.take(res)) ... make the answer          // false: the client went while it waited, nothing to answer
 *
 * The turn is given back by itself when the answer has left or its client has gone, and after `most` ms at the latest: somebody who reads his
 * answer slowly keeps nobody waiting for ever.
 */
class Turns {
    constructor(n, most) { this.free = n; this.most = most; this.line = []; }

    async take(res) {
        if (this.free > 0) this.free--;
        else await new Promise((r) => { this.line.push(r); });
        let mine = true;
        const back = () => {
            if (!mine) return;
            mine = false;
            clearTimeout(timer);
            const next = this.line.shift();
            if (next) next(); else this.free++;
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
