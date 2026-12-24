'use strict';
/**
 * mqtt_broker.js - a fake MQTT 3.1.1 broker on 127.0.0.1 for the checks of the CarData stream (tools/cardata_mqtt_check.js,
 * tools/cardata_e2e_check.js): everything BMW's broker may do to server/cardata/mqtt.js, by script. It reads and writes the bytes by itself:
 * nothing of the client's codec is used here, so a mistake there is not mirrored here. No real host, no real token: what a check sends is made up.
 *
 *   const Broker = require('./lib/mqtt_broker');
 *   const b = await Broker.start();          listens on 127.0.0.1, port 0, plain TCP (start({ tls: { key, cert, ... } }): with TLS)
 *   b.port                                   the port
 *   b.connect()                              a socket to it: what a session gets as opts.connect (with ready: 'connect')
 *   b.script('accept', { connack: 5 }, ...)  how the next connections are treated, one behaviour each, in order; none left: 'accept'
 *   await b.publish(topic, payload, { qos, chunk, retain, dup, id })
 *                                            one PUBLISH to every connection that is up (subscribed with a good SUBACK), whatever it
 *                                            subscribed to; payload a Buffer or a string; chunk: 1 writes it byte by byte; -> how many got it
 *   await b.flood(n, size)                   n PUBLISH of QoS 0 with `size` bytes of payload each, as fast as the sockets take them -> bytes
 *   await b.write(buffer, { chunk })         these bytes as they are to every open connection, up or not
 *   b.drop()                                 closes every connection (FIN); b.reset(): with a reset (the client reads ECONNRESET)
 *   b.seen                                   { connects: [{ level, flags, keepAlive, clientId, username, password }], subscribes: [{ id, topic, qos }],
 *                                              pings, pubacks, disconnects, open, maxOpen } and, beyond that list: acked (the packet ids of the
 *                                              PUBACKs), other (everything a client of ours may not send; a check wants []), accepted (connections
 *                                              ever), takeovers, tcp and tlsErrors (a TLS listener: sockets ever, handshakes that failed)
 *   await b.stop()
 *
 * `open` is how many connections are open now; one counts as gone from the moment it ended, was closed or was thrown out, not from the
 * later `close` event. `maxOpen` is the most that were open when a CONNECT came: «never two connections at once» is `maxOpen === 1`, and
 * a connection that was closed a moment before the next one came is not counted against it.
 *
 * Behaviours (a word, or an object whose keys can be put together):
 *   'accept', 'takeover'       CONNACK 0, SUBACK 0, a PINGRESP to each PINGREQ. A CONNECT with the client id of an older open connection
 *                              closes the older one, as BMW's broker does: that is the default, 'takeover' only says it aloud
 *   { connack: 0..255 }        that return code; after one that is not 0 nothing more is said and the broker closes ({ keep: true }: it stays open)
 *   'silent'                   no CONNACK                          ({ connack: null })
 *   { suback: 0..255 }         CONNACK 0, then that return code in the SUBACK; 0, 1, 2: the connection is up
 *   'no_suback'                CONNACK 0, no SUBACK                ({ suback: null })
 *   'no_pong'                  no PINGRESP                         ({ pong: false })
 *   'close_in_packet'          up, then the first half of a PUBLISH, then the socket is closed   ({ cut: true })
 *   { raw: Buffer, at }        at 'up' (the default): accepted, and these bytes follow the SUBACK; at 'connect': they come in the place of the
 *                              CONNACK; at 'subscribe': CONNACK 0, then they come in the place of the SUBACK
 *   { close: 'connect' | 'subscribe' | 'up' }    the broker closes at that moment and says nothing ('up': right after the SUBACK)
 *   { linger: true }           it does not close after a DISCONNECT or the client's FIN: the client has to
 * Node 20 or later; core modules only.
 */
const net = require('net');
const tls = require('tls');

const WORDS = {
    accept: {}, takeover: {}, silent: { connack: null }, no_suback: { suback: null }, no_pong: { pong: false }, close_in_packet: { cut: true }
};
const EMPTY = Buffer.alloc(0);
const later = setTimeout;               // taken now: a check may put its own in the global's place to watch the client's timers
const u16 = (n) => Buffer.from([(n >> 8) & 255, n & 255]);
const tick = () => new Promise((r) => setImmediate(r));

/** A length as MQTT writes it. */
function varint(n) {
    const out = [];
    do {
        let b = n % 128;
        n = Math.floor(n / 128);
        if (n > 0) b |= 128;
        out.push(b);
    } while (n > 0);
    return out;
}

function behaviour(x) {
    if (typeof x === 'string') {
        if (!WORDS[x]) throw new Error('mqtt_broker: no behaviour ' + x);
        return Object.assign({}, WORDS[x]);
    }
    if (x && typeof x === 'object') return Object.assign({}, x);
    throw new Error('mqtt_broker: a behaviour is a word or an object');
}

/** The bytes of one PUBLISH. */
function publishBytes(topic, payload, o) {
    const t = Buffer.from(String(topic), 'utf8');
    const p = Buffer.isBuffer(payload) ? payload : Buffer.from(payload === undefined || payload === null ? '' : String(payload), 'utf8');
    const qos = o.qos === 1 || o.qos === 2 ? o.qos : 0;
    const first = 0x30 | (o.dup ? 8 : 0) | (qos << 1) | (o.retain ? 1 : 0);
    const id = qos ? u16(o.id) : EMPTY;
    return Buffer.concat([Buffer.from([first].concat(varint(2 + t.length + id.length + p.length))), u16(t.length), t, id, p]);
}

/** A CONNECT's body, or null when it is not one. */
function readConnect(body) {
    try {
        let at = 0;
        const str = () => {
            const n = body.readUInt16BE(at);
            at += 2;
            if (at + n > body.length) throw new Error('short');
            at += n;
            return body.toString('utf8', at - n, at);
        };
        const name = str(), level = body.readUInt8(at), flags = body.readUInt8(at + 1), keepAlive = body.readUInt16BE(at + 2);
        at += 4;
        const clientId = str();
        const will = flags & 0x04 ? [str(), str()] : null;
        const username = flags & 0x80 ? str() : null, password = flags & 0x40 ? str() : null;
        return { name, will, rest: body.length - at, c: { level, flags, keepAlive, clientId, username, password } };
    } catch (e) {
        return null;
    }
}

function start(opts) {
    const o = opts || {};
    const seen = {
        connects: [], subscribes: [], pings: 0, pubacks: 0, disconnects: 0, open: 0, maxOpen: 0,
        acked: [], other: [], accepted: 0, takeovers: 0, tcp: 0, tlsErrors: 0
    };
    const queue = [], conns = new Set(), raws = new Set();
    let nextId = 0;

    const live = () => Array.from(conns).filter((c) => !c.gone);
    const up = () => live().filter((c) => c.up);

    function gone(c) {
        if (c.gone) return;
        c.gone = true;
        c.up = false;
        seen.open--;
    }
    /** The broker closes this connection: a FIN behind what was written; a client that does not close its side is cut off a moment later. */
    function close(c) {
        gone(c);
        try { c.sock.end(); } catch (e) { /* gone */ }
        later(() => { try { c.sock.destroy(); } catch (e) { /* gone */ } }, 300).unref();
    }
    /** -> resolves when the bytes were handed on (or the connection is gone). */
    function write(c, buf) {
        return new Promise((resolve) => {
            if (c.gone || c.sock.destroyed) { resolve(false); return; }
            try { c.sock.write(buf, () => resolve(true)); } catch (e) { resolve(false); }
        });
    }
    async function pieces(c, buf, chunk) {
        if (!(chunk > 0)) return write(c, buf);
        for (let i = 0; i < buf.length && !c.gone; i += chunk) {
            write(c, buf.subarray(i, i + chunk));
            await tick();
        }
        return true;
    }

    function onConnect(c, flags, body) {
        const r = readConnect(body);
        if (!r || flags !== 0 || c.connected) { seen.other.push(c.connected ? 'connect: a second one' : 'connect: malformed'); return; }
        c.connected = true;
        if (r.name !== 'MQTT' || r.will || r.rest) seen.other.push('connect: ' + (r.name !== 'MQTT' ? 'name' : r.will ? 'will' : 'bytes left'));
        seen.connects.push(r.c);
        seen.maxOpen = Math.max(seen.maxOpen, seen.open);
        const b = c.beh;
        if (b.raw && b.at === 'connect') { write(c, b.raw); return; }
        if (b.close === 'connect') { close(c); return; }
        if (b.connack === null) return;
        const code = b.connack === undefined ? 0 : b.connack;
        write(c, Buffer.from([0x20, 2, 0, code]));
        if (code !== 0) { if (!b.keep) close(c); return; }
        c.clientId = r.c.clientId;
        live().forEach((x) => { if (x !== c && x.clientId === c.clientId) { seen.takeovers++; close(x); } });
    }

    function onSubscribe(c, flags, body) {
        if (flags !== 2 || body.length < 5 || !c.connected) { seen.other.push('subscribe: malformed'); return; }
        const id = body.readUInt16BE(0);
        let at = 2;
        while (at + 3 <= body.length) {
            const n = body.readUInt16BE(at);
            if (at + 2 + n + 1 > body.length) { seen.other.push('subscribe: malformed'); return; }
            seen.subscribes.push({ id, topic: body.toString('utf8', at + 2, at + 2 + n), qos: body[at + 2 + n] });
            at += 2 + n + 1;
        }
        if (at !== body.length) seen.other.push('subscribe: bytes left');
        const b = c.beh;
        if (b.raw && b.at === 'subscribe') { write(c, b.raw); return; }
        if (b.close === 'subscribe') { close(c); return; }
        if (b.suback === null) return;
        const code = b.suback === undefined ? 0 : b.suback;
        write(c, Buffer.concat([Buffer.from([0x90, 3]), u16(id), Buffer.from([code])]));
        if (code > 2) return;
        c.up = true;
        if (b.raw && (b.at === undefined || b.at === 'up')) write(c, b.raw);
        if (b.cut) {
            const p = publishBytes('cut/in/the/middle', Buffer.alloc(200, 0x63), {});
            write(c, p.subarray(0, p.length >> 1));
            close(c);
        } else if (b.close === 'up') close(c);
    }

    function handle(c, type, flags, body) {
        if (type === 1) return onConnect(c, flags, body);
        if (type === 8) return onSubscribe(c, flags, body);
        if (type === 12 && flags === 0 && !body.length) {
            seen.pings++;
            if (c.beh.pong !== false) write(c, Buffer.from([0xD0, 0]));
            return undefined;
        }
        if (type === 4 && flags === 0 && body.length === 2) {
            seen.pubacks++;
            seen.acked.push(body.readUInt16BE(0));
            return undefined;
        }
        if (type === 14 && flags === 0 && !body.length) {
            seen.disconnects++;
            if (!c.beh.linger) close(c);
            return undefined;
        }
        seen.other.push('type ' + type + ' flags ' + flags + ' length ' + body.length);
        return undefined;
    }

    /** The client's bytes into packets. */
    function eat(c) {
        for (;;) {
            const b = c.buf;
            if (b.length < 2) return;
            let len = 0, mult = 1, i = 1, more = true;
            while (more) {
                if (i >= b.length) return;
                if (i > 4) { seen.other.push('a length of five bytes'); c.buf = EMPTY; return; }
                len += (b[i] & 127) * mult;
                mult *= 128;
                more = (b[i++] & 128) !== 0;
            }
            if (b.length < i + len) return;
            c.buf = b.subarray(i + len);
            handle(c, b[0] >> 4, b[0] & 15, b.subarray(i, i + len));
        }
    }

    function onConn(sock) {
        const c = { sock, beh: queue.length ? queue.shift() : {}, buf: EMPTY, clientId: null, connected: false, up: false, gone: false };
        conns.add(c);
        seen.accepted++;
        seen.open++;
        try { sock.setNoDelay(true); } catch (e) { /* not a TCP socket */ }
        sock.on('data', (d) => {
            if (c.gone) return;
            c.buf = c.buf.length ? Buffer.concat([c.buf, d]) : d;
            eat(c);
        });
        sock.on('end', () => { const mine = c.gone; gone(c); if (!mine && !c.beh.linger) { try { sock.end(); } catch (e) { /* gone */ } } });
        sock.on('error', () => gone(c));
        sock.on('close', () => { gone(c); conns.delete(c); });
    }

    const server = o.tls ? tls.createServer(Object.assign({ allowHalfOpen: true }, o.tls)) : net.createServer({ allowHalfOpen: true });
    server.on(o.tls ? 'secureConnection' : 'connection', onConn);
    server.on('connection', (raw) => {
        seen.tcp++;
        raws.add(raw);
        raw.on('error', () => {});
        raw.on('close', () => raws.delete(raw));
    });
    server.on('tlsClientError', () => { seen.tlsErrors++; });

    const b = {
        seen,
        port: 0,
        connect: () => net.connect({ host: '127.0.0.1', port: b.port }),
        script: (...list) => { list.forEach((x) => queue.push(behaviour(x))); return b; },
        publish: async (topic, payload, more) => {
            const m = Object.assign({}, more || {});
            if ((m.qos === 1 || m.qos === 2) && m.id === undefined) { nextId = nextId % 65535 + 1; m.id = nextId; }
            const buf = publishBytes(topic, payload, m), to = up();
            await Promise.all(to.map((c) => pieces(c, buf, m.chunk)));
            return to.length;
        },
        flood: async (n, size) => {
            const one = publishBytes('flood', Buffer.alloc(size, 0x66), {});
            const per = Math.max(1, Math.floor(65536 / one.length));
            const batch = Buffer.concat(new Array(per).fill(one));
            let sent = 0;
            for (let i = 0; i < n; i += per) {
                const buf = n - i >= per ? batch : batch.subarray(0, (n - i) * one.length);
                await Promise.all(up().map((c) => write(c, buf)));
                sent += buf.length;
            }
            return sent;
        },
        write: (buf, more) => Promise.all(live().map((c) => pieces(c, buf, more && more.chunk))),
        drop: () => { live().forEach((c) => close(c)); },
        reset: () => { live().forEach((c) => { gone(c); try { c.sock.resetAndDestroy(); } catch (e) { c.sock.destroy(); } }); },
        stop: () => new Promise((resolve) => {
            raws.forEach((s) => { try { s.destroy(); } catch (e) { /* gone */ } });
            conns.forEach((c) => { try { c.sock.destroy(); } catch (e) { /* gone */ } });
            server.close(() => resolve());
        })
    };
    return new Promise((resolve, reject) => {
        server.once('error', reject);
        server.listen(0, '127.0.0.1', () => { b.port = server.address().port; resolve(b); });
    });
}

module.exports = { start, publishBytes, varint };
