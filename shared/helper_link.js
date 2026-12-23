'use strict';
/**
 * helper_link.js - Cat Clusters' link to its own root helper (the Store tool cat-clusters-mirror, tools/carplay-mirror;
 * Cat Clusters 0.37): one JSON line each way a connection, on the owner's car only.
 *
 *   const h = new HelperLink({ log });
 *   h.ask(req, ms) -> Promise<object | null>   one request; null: no helper, no answer in ms, or not an object
 *   h.scan() -> Promise<code>                  {"op":"wifi"}: a scan by the Store's uplink now; CODES or 'nohelper'
 *   h.mapLog() -> Promise<{ gz, done() } | null>   what Maps on cluster logged since the last part kept on the server,
 *                                              gzipped and scrubbed by the helper; done() once the server has it (only then
 *                                              does the helper count it as sent). null: nothing new, or no helper
 *
 * Nothing rejects or throws; every socket has its 'error' listener. The log carries codes only. Plain Node 8, core only.
 */
const fs0 = require('fs');
const net0 = require('net');

const SOCK = '/run/cat-clusters-mirror/ctl.sock';
const MAPS = '/run/cat-clusters-mirror/maps.log.gz';
const SCAN_MS = 8000, MAP_MS = 20000, DONE_MS = 5000;
const LINE_MAX = 4096;
const GZ_MAX = 1048576;                 // the receiver's cap
const CODES = ['ok', 'busy', 'soon', 'starting', 'off', 'nouplink', 'noanswer', 'refused'];
const ID_RE = /^[a-z0-9]{1,24}$/;

class HelperLink {
    /** opts: log; tests only: sockPath, mapsPath, fs, net, setTimeout, clearTimeout. */
    constructor(opts) {
        const o = opts && typeof opts === 'object' ? opts : {};
        this.log = o.log && typeof o.log === 'object' ? o.log : null;
        this.sockPath = typeof o.sockPath === 'string' ? o.sockPath : SOCK;
        this.mapsPath = typeof o.mapsPath === 'string' ? o.mapsPath : MAPS;
        this.fs = o.fs || fs0;
        this.net = o.net || net0;
        this._st = typeof o.setTimeout === 'function' ? o.setTimeout : setTimeout;
        this._ct = typeof o.clearTimeout === 'function' ? o.clearTimeout : clearTimeout;
        this.said = Object.create(null);
    }

    ask(req, ms) {
        return new Promise((resolve) => {
            let sock = null, timer = null, over = false, buf = '';
            const end = (v) => {
                if (over) return;
                over = true;
                if (timer !== null) this._ct(timer);
                try { if (sock) sock.destroy(); } catch (e) { /* gone */ }
                resolve(v);
            };
            try {
                timer = this._st(() => end(null), ms);
                sock = this.net.connect(this.sockPath);
                sock.setEncoding('utf8');
                sock.on('error', () => end(null));
                sock.on('close', () => end(null));
                sock.on('connect', () => { try { sock.write(JSON.stringify(req) + '\n'); } catch (e) { end(null); } });
                sock.on('data', (d) => {
                    buf += d;
                    const i = buf.indexOf('\n');
                    if (i < 0) { if (buf.length > LINE_MAX) end(null); return; }
                    let v = null;
                    try { v = JSON.parse(buf.slice(0, i)); } catch (e) { v = null; }
                    end(v && typeof v === 'object' ? v : null);
                });
            } catch (e) { end(null); }
        });
    }

    scan() {
        return this.ask({ op: 'wifi' }, SCAN_MS).then((q) => (q && q.op === 'wifi' && CODES.indexOf(q.code) >= 0 ? q.code : 'nohelper'));
    }

    mapLog() {
        return this.ask({ op: 'maplog' }, MAP_MS).then((q) => {
            // (an older helper, 0.4.0 and before, has no socket)
            if (!q || q.op !== 'maplog') return this._none('no helper');
            if (q.code !== 'ok') return this._none(q.code === 'none' ? null : /^[a-z]{1,16}$/.test(q.code) ? q.code : 'refused');
            if (typeof q.id !== 'string' || !ID_RE.test(q.id)) return this._none('refused');
            return new Promise((resolve) => {
                try {
                    this.fs.readFile(this.mapsPath, (err, gz) => {
                        if (err || !Buffer.isBuffer(gz) || !gz.length || gz.length > GZ_MAX) { resolve(this._none('not readable (' + ((err && err.code) || 'size') + ')')); return; }
                        resolve({ gz, done: () => this.ask({ op: 'maplog-done', id: q.id }, DONE_MS) });
                    });
                } catch (e) { resolve(this._none('not readable')); }
            });
        });
    }

    /** null, and why once (again when it changes). */
    _none(why) {
        if (why && this.said.map !== why) { this.said.map = why; try { this.log.info('map log: ' + why); } catch (e) { /* no log */ } }
        return null;
    }
}

HelperLink.CODES = CODES;
module.exports = HelperLink;
