'use strict';
/**
 * turn.js - the route's next turn, for the turn columns of a trip: Maps on cluster's status file read once a second, as Cat Clusters reads it (shared/waze.js), but
 * without the file that can command the map: only shared/woc_turn.js, which reads the JSON.
 *
 *   const t = new Turn();   t.start();   t.now() -> the turn | null   t.stop()
 * Never throws. Plain Node 8 (the car's 8.16.2).
 */
const fs = require('fs');
const { turnOf } = require('./woc_turn');

const FILE = '/run/waze-on-cluster/status.json';
const EVERY_MS = 1000, STALE_MS = 10000;     // waze.js POLL_MS, STALE_MS

class Turn {
    constructor() { this.file = process.env.WAZE_STATUS || FILE; this.turn = null; this.timer = null; }
    start() {
        if (this.timer) return;
        this.timer = setInterval(() => this.look(), EVERY_MS);
        if (this.timer.unref) this.timer.unref();
        this.look();
    }
    stop() { if (this.timer) clearInterval(this.timer); this.timer = null; }
    now() { return this.turn; }
    look() {
        fs.stat(this.file, (err, st) => {
            if (err) { this.turn = null; return; }
            const at = st.mtime.getTime(), old = Math.abs(Date.now() - at) > STALE_MS;
            fs.readFile(this.file, 'utf8', (e, txt) => { try { this.turn = e || old ? null : turnOf(JSON.parse(txt), at); } catch (x) { this.turn = null; } });
        });
    }
}

module.exports = Turn;
