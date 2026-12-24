'use strict';
/**
 * cardata/mqtt.js - one MQTT 3.1.1 session over a socket it is given: how the cardata container listens to BMW's CarData stream
 * (server/CARDATA.md). One session is one socket, from connect to close: CONNECT, one SUBSCRIBE, then messages in, a PINGREQ when nothing
 * was sent for a while, DISCONNECT at the end. It only listens: nothing is ever published.
 * No back-off, no token, no JSON, no file and no log line here: cardata/main.js has those. This file requires nothing. The caller makes the
 * socket (tls.connect(M.tlsOptions(host, port)) in production, plain TCP to tools/lib/mqtt_broker.js in the checks), so no host is named
 * here, connect() is called once a session, and after an end nothing is tried again.
 *
 *   const M = require('./mqtt');
 *   M.PROTO                      { name: 'MQTT', level: 4 }: the only place the protocol level is chosen; encodeConnect() alone reads it
 *   M.DEFAULTS                   the times and the bounds, below
 *   M.tlsOptions(host, port)     what tls.connect() gets: TLS 1.3 only, the certificate and the host name checked
 *   const s = M.session(opts);   { done, end(why) }; never throws
 *   const end = await s.done;    never rejects. Once, and only after the socket's `close` event (closeMs after destroy() when that event
 *                                does not come): awaiting it before the next session() is the whole of «never two connections»
 *   s.end('stop' | 'renew');     at any time, more than once: the first counts (any other word is 'stop'). In phase `up`: DISCONNECT,
 *                                socket.end(), destroy() after closeMs. Before that: destroy()
 *   the codec, for the check:    encodeConnect({ clientId, username, password, keepAliveS }), encodeSubscribe(packetId, topic), puback(packetId)
 *                                (a Buffer, or null for what does not fit), PINGREQ, DISCONNECT, parser({ maxPacket, onPacket, onSkip })
 *
 * opts:
 *   connect                      () => a socket that is connecting (on('data' | 'error' | 'end' | 'close'), the ready event, write, end, destroy)
 *   ready                        'secureConnect' (the default) or 'connect': the event after which CONNECT is written
 *   clientId, username, password, topic    each 1 to 65535 bytes of UTF-8 without U+0000
 *   onUp()                       once, after a good SUBACK
 *   onMessage(topic, payload)    each delivered PUBLISH, at once; the payload is a Buffer; a throw inside is caught and counted (in both
 *                                callbacks; a promise that one of them gives back and that rejects is caught and counted too)
 *   the ten names of DEFAULTS    a value that is not a usable number is the default. keepAliveS may be a fraction (a check's): the timer
 *                                takes it as it is, CONNECT says the next whole second
 *
 * End = { why, phase, connack, suback, errno, upMs, msgs, bytes, skipped, dropped, threw }
 *   why      stop, renew         end() was called
 *            unauthorized        CONNACK 4 or 5
 *            refused             CONNACK 1, 2 or 3; SUBACK 0x80
 *            closed              the broker closed or ended the socket, also in the middle of a packet
 *            net                 the socket's `error`; connect() threw; a TLS socket whose peer is not verified
 *            timeout             the ready event, the CONNACK, the SUBACK or a PINGRESP did not come in its time
 *            proto               the broker sent what it may not (below)
 *            flood               more than bytesPerMin bytes in a minute
 *            bad_arg             an option that cannot be used: resolved at once, connect() was not called (or gave no socket)
 *   phase    connect | connack | suback | up: how far it got
 *   connack, suback              the codes that came (also one that is not allowed), else null
 *   errno    a socket error's code (ECONNRESET, CERT_HAS_EXPIRED, ...), never its message: Node's messages can carry the address
 *   upMs     the time in phase `up`; msgs: delivered; bytes: everything received; skipped: PUBLISH over maxPacket; dropped: PUBLISH over
 *            perMin; threw: throws of onMessage and onUp
 *
 * What the broker may send: CONNACK (once, first), SUBACK (once, for our packet id 1), PUBLISH of QoS 0 or 1 from the CONNACK on, PINGRESP.
 * Everything else is `proto`: any other type (a PUBACK too: nothing is published here), wrong fixed flags, QoS 2, a length of five bytes, a
 * packet other than a PUBLISH of more than 16 bytes, a topic longer than maxTopic or than its packet, a missing packet id.
 *
 * The bounds, so that no broker can fill the memory:
 *   - the parser holds one packet at most, maxPacket bytes and five of its header. A PUBLISH longer than maxPacket is counted off as it comes
 *     and never kept (`skipped`), the session goes on; its packet id is not read, so at QoS 1 it is not acknowledged;
 *   - in a minute (60 s from the first bytes of the window, told by Date.now(): there is no timer for it) perMin PUBLISH are delivered, the
 *     further ones only framed (`dropped`), and more than bytesPerMin bytes end the session (`flood`);
 *   - a PUBLISH of QoS 1 that was framed, delivered or dropped, gets its PUBACK: four bytes that keep the broker from sending it again and
 *     again. Not when more than 64 KiB of our own bytes still wait in the socket: a broker that does not read is not fed.
 * Timers: setTimeout, unref'd, with the lengths of the options only. A PINGREQ goes when nothing was written for keepAliveS * 2 / 3 seconds,
 * from the CONNACK on (before it connackMs bounds the wait).
 * With ready 'secureConnect' CONNECT, which carries the ID token as its password, is written only when the socket says that the peer's
 * certificate and name passed (socket.authorized): a socket made without that check ends as `net`, nothing sent.
 */

const PROTO = Object.freeze({ name: 'MQTT', level: 4 });
const DEFAULTS = Object.freeze({
    keepAliveS: 30, connectMs: 20000, connackMs: 20000, subackMs: 20000, pongMs: 20000, closeMs: 5000,
    maxPacket: 262144, maxTopic: 256, perMin: 600, bytesPerMin: 8388608
});
const CONNACK = 2, PUBLISH = 3, SUBACK = 9, PINGRESP = 13;      // the packet types a broker may send us
const SMALL = 16;                       // the longest packet that is not a PUBLISH (CONNACK 2, SUBACK 3, PINGRESP 0)
const LEN_MAX = 268435455;              // what four length bytes can say
const MINUTE = 60000;
const QUEUE_MAX = 65536;                // our own bytes waiting in the socket: over this no PUBACK is added
const TIMER_MAX = 2147483647;
const CODE_RE = /^[A-Z][A-Z0-9_]{1,63}$/;
const EMPTY = Buffer.alloc(0);
const PINGREQ = Buffer.from([0xC0, 0]);
const DISCONNECT = Buffer.from([0xE0, 0]);

const usable = (v, lo, hi, dflt) => (typeof v === 'number' && v >= lo && v <= hi ? v : dflt);
const isId = (n) => Number.isInteger(n) && n >= 0 && n <= 65535;
/** An error's code when it is a plain word, else null: a message is never passed on. */
const word = (v) => (typeof v === 'string' && CODE_RE.test(v) ? v : null);
const codeOf = (e) => (e ? word(e.code) : null);

/* ---------------- the codec ---------------- */

/** A number as MQTT writes a length: 1 to 4 bytes, seven bits each, the low ones first. */
function lengthBytes(n) {
    const out = [];
    do {
        let b = n % 128;
        n = (n - b) / 128;
        if (n > 0) b |= 128;
        out.push(b);
    } while (n > 0);
    return out;
}

/** A string as MQTT carries it, UTF-8 behind two bytes of length; null unless it is 1 to 65535 bytes without U+0000. */
function text(s) {
    if (typeof s !== 'string' || !s.length || s.length > 65535 || s.indexOf('\u0000') >= 0) return null;
    const b = Buffer.from(s, 'utf8');
    return b.length > 65535 ? null : Buffer.concat([Buffer.from([b.length >> 8, b.length & 255]), b]);
}

function packet(first, parts) {
    const body = Buffer.concat(parts);
    return Buffer.concat([Buffer.from([first].concat(lengthBytes(body.length))), body]);
}

/** The keep-alive as CONNECT says it: whole seconds, 1 to 65535. */
const keepAliveOf = (s) => Math.ceil(usable(s, 0.001, 65535, DEFAULTS.keepAliveS));

/** CONNECT: the protocol's name and level, then C2 (user name, password, clean session; no will), the keep-alive, the three strings. */
function encodeConnect(o) {
    const a = o && typeof o === 'object' ? o : {};
    const name = text(PROTO.name), id = text(a.clientId), user = text(a.username), pass = text(a.password), ka = keepAliveOf(a.keepAliveS);
    if (!name || !id || !user || !pass) return null;
    return packet(0x10, [name, Buffer.from([PROTO.level, 0xC2, ka >> 8, ka & 255]), id, user, pass]);
}

/** SUBSCRIBE to one topic filter at QoS 0. */
function encodeSubscribe(packetId, topic) {
    const t = text(topic);
    if (!t || !isId(packetId) || packetId === 0) return null;
    return packet(0x82, [Buffer.from([packetId >> 8, packetId & 255]), t, Buffer.from([0])]);
}

function puback(packetId) {
    return isId(packetId) ? Buffer.from([0x40, 2, packetId >> 8, packetId & 255]) : null;
}

/** Exactly these five keys: TLS 1.3 only, the certificate and the host name checked. */
function tlsOptions(host, port) {
    return { host, port, servername: host, minVersion: 'TLSv1.3', rejectUnauthorized: true };
}

/**
 * parser({ maxPacket, onPacket(type, flags, body), onSkip(type, length) }) -> { push(chunk), held() }: the broker's bytes into packets.
 * push(chunk) -> null, or 'proto' for bytes that no broker may send; however the bytes are cut into chunks, the packets are the same.
 * onPacket gets each whole packet as it ends (its body may be a part of the chunk: use it or copy it, do not change it); onSkip is told
 * once, at its header, of a PUBLISH longer than maxPacket, whose bytes are then counted off and not kept. A callback that returns 'proto'
 * makes push() answer 'proto'; any other true value stops the parser without a verdict. After either nothing more is read or kept.
 * held(): the bytes of an unfinished packet kept now, maxPacket + 5 at most.
 */
function parser(o) {
    const a = o && typeof o === 'object' ? o : {};
    const max = Math.floor(usable(a.maxPacket, 1, LEN_MAX, DEFAULTS.maxPacket));
    const onPacket = typeof a.onPacket === 'function' ? a.onPacket : null;
    const onSkip = typeof a.onSkip === 'function' ? a.onSkip : null;
    let dead = false, verdict = null;
    let stage = 0;                      // 0: a packet's first byte; 1: its length; 2: its body; 3: the body of a PUBLISH over the cap
    let type = 0, flags = 0, len = 0, mult = 1, head = 0, body = null, got = 0, left = 0;

    function die(r) {
        dead = true;
        verdict = r === 'proto' ? 'proto' : null;
        body = null;
        stage = 0; head = 0; got = 0; left = 0;
        return verdict;
    }

    function push(chunk) {
        if (dead) return verdict;
        if (!Buffer.isBuffer(chunk)) return die('proto');
        const n = chunk.length;
        let i = 0, r = null;
        while (i < n) {
            if (stage === 0) {
                const b = chunk[i++];
                type = b >> 4;
                flags = b & 15;
                // a PUBLISH of QoS 0 or 1 with any DUP and RETAIN; a CONNACK, SUBACK or PINGRESP with no flag
                if (type === PUBLISH ? (flags & 4) !== 0 : (type !== CONNACK && type !== SUBACK && type !== PINGRESP) || flags !== 0) return die('proto');
                stage = 1; len = 0; mult = 1; head = 1;
            } else if (stage === 1) {
                const b = chunk[i++];
                head++;
                len += (b & 127) * mult;
                mult *= 128;
                if (b & 128) {
                    if (head === 5) return die('proto');        // a fourth length byte that asks for a fifth
                    continue;
                }
                if (type === PUBLISH && len > max) {
                    stage = 3; left = len;
                    r = onSkip ? onSkip(type, len) : null;
                    if (r) return die(r);
                } else if (type !== PUBLISH && len > SMALL) {
                    return die('proto');
                } else if (n - i >= len) {                      // the whole body is in this chunk: no copy
                    const whole = len ? chunk.subarray(i, i + len) : EMPTY;
                    i += len;
                    stage = 0; head = 0;
                    r = onPacket ? onPacket(type, flags, whole) : null;
                    if (r) return die(r);
                } else {
                    body = Buffer.allocUnsafe(len);
                    got = 0;
                    stage = 2;
                }
            } else if (stage === 2) {
                const take = Math.min(len - got, n - i);
                chunk.copy(body, got, i, i + take);
                got += take;
                i += take;
                if (got === len) {
                    const whole = body;
                    body = null;
                    stage = 0; head = 0; got = 0;
                    r = onPacket ? onPacket(type, flags, whole) : null;
                    if (r) return die(r);
                }
            } else {
                const take = Math.min(left, n - i);
                left -= take;
                i += take;
                if (left === 0) { stage = 0; head = 0; }
            }
        }
        return null;
    }

    const held = () => (stage === 1 || stage === 2 ? head + got : 0);
    return { push, held };
}

/* ---------------- one session ---------------- */

/** The ten options with their defaults, and the keep-alive's timer. */
function settings(o) {
    const keepAliveS = usable(o.keepAliveS, 0.001, 65535, DEFAULTS.keepAliveS);
    const ms = (k) => Math.ceil(usable(o[k], 1, TIMER_MAX, DEFAULTS[k]));
    return {
        keepAliveS, pingMs: Math.max(1, Math.round(keepAliveS * 2000 / 3)),
        connectMs: ms('connectMs'), connackMs: ms('connackMs'), subackMs: ms('subackMs'), pongMs: ms('pongMs'), closeMs: ms('closeMs'),
        maxPacket: Math.floor(usable(o.maxPacket, 1, LEN_MAX, DEFAULTS.maxPacket)), maxTopic: Math.floor(usable(o.maxTopic, 1, 65535, DEFAULTS.maxTopic)),
        perMin: usable(o.perMin, 1, Number.MAX_SAFE_INTEGER, DEFAULTS.perMin), bytesPerMin: usable(o.bytesPerMin, 1, Number.MAX_SAFE_INTEGER, DEFAULTS.bytesPerMin)
    };
}

function session(opts) {
    const st = { why: null, phase: 'connect', connack: null, suback: null, errno: null, upMs: 0, msgs: 0, bytes: 0, skipped: 0, dropped: 0, threw: 0 };
    const t = { phase: null, ping: null, pong: null, close: null };
    const win = { at: null, n: 0, bytes: 0 };            // the minute that is counted now
    let settle = null, settled = false;
    let cfg = null, sock = null, parse = null, upAt = null, hello = null, ask = null, onUp = null, onMessage = null, ready = 'secureConnect';
    const done = new Promise((resolve) => { settle = resolve; });

    const timer = (ms, fn) => { const x = setTimeout(fn, ms); if (x && typeof x.unref === 'function') x.unref(); return x; };
    const stop = (x) => { if (x !== null) clearTimeout(x); };

    /** `done` resolves, once: the socket is closed, or was destroyed closeMs ago. */
    function finish() {
        if (settled) return;
        settled = true;
        stop(t.phase); stop(t.ping); stop(t.pong); stop(t.close);
        t.phase = t.ping = t.pong = t.close = null;
        parse = null;
        settle(Object.assign({}, st));
    }

    /** The session is over for this reason: the first one counts. -> false when it was over already. */
    function decide(why, errno) {
        if (st.why !== null) return false;
        st.why = why;
        if (errno !== undefined) st.errno = errno;
        if (upAt !== null) st.upMs = Math.max(0, Date.now() - upAt);
        stop(t.phase); stop(t.ping); stop(t.pong);
        t.phase = t.ping = t.pong = null;
        parse = null;
        return true;
    }

    function kill() {
        try { sock.destroy(); } catch (e) { /* gone */ }
        stop(t.close);
        t.close = settled ? null : timer(cfg.closeMs, finish);
    }

    function fail(why, errno) {
        if (decide(why, errno)) kill();
    }

    const late = () => { t.phase = null; fail('timeout'); };

    /** The caller's onUp or onMessage: a throw inside is counted and goes no further; the same for a promise it gives back that rejects. */
    function call(fn, a, b) {
        try {
            const v = fn(a, b);
            if (v && typeof v.then === 'function') v.then(null, () => { st.threw++; });
        } catch (e) { st.threw++; }
    }

    /** Our bytes to the broker; from the CONNACK on the keep-alive counts from the last of them. -> false: the socket refused them, it is over. */
    function send(buf) {
        try { sock.write(buf); } catch (e) { fail('net', codeOf(e)); return false; }
        stop(t.ping);
        t.ping = st.phase === 'connack' ? null : timer(cfg.pingMs, ping);
        return true;
    }

    function ping() {
        t.ping = null;
        if (st.why !== null || !send(Buffer.from(PINGREQ))) return;
        if (t.pong === null) t.pong = timer(cfg.pongMs, () => { t.pong = null; fail('timeout'); });
    }

    function onReady() {
        if (st.why !== null || st.phase !== 'connect') return;
        if (ready === 'secureConnect' && sock.authorized !== true) { fail('net', word(sock.authorizationError) || 'TLS_NOT_AUTHORIZED'); return; }
        stop(t.phase);
        t.phase = null;
        st.phase = 'connack';
        const first = hello;
        hello = null;
        if (send(first)) t.phase = timer(cfg.connackMs, late);
    }

    function connack(body) {
        if (body.length !== 2 || body[0] > 1) return 'proto';
        const code = body[1];
        st.connack = code;
        if (code === 4 || code === 5) { fail('unauthorized'); return true; }
        if (code >= 1 && code <= 3) { fail('refused'); return true; }
        if (code !== 0) return 'proto';
        stop(t.phase);
        t.phase = null;
        st.phase = 'suback';
        if (!send(ask)) return true;
        t.phase = timer(cfg.subackMs, late);
        return false;
    }

    function suback(body) {
        if (body.length !== 3 || body[0] !== 0 || body[1] !== 1) return 'proto';        // one return code, for our packet id 1
        const code = body[2];
        st.suback = code;
        if (code === 0x80) { fail('refused'); return true; }
        if (code > 2) return 'proto';
        stop(t.phase);
        t.phase = null;
        st.phase = 'up';
        upAt = Date.now();
        if (onUp) call(onUp);
        return st.why !== null;
    }

    function publish(flags, body) {
        if (body.length < 2) return 'proto';
        const tl = body.readUInt16BE(0), qos = (flags >> 1) & 3;
        let at = 2 + tl, id = null;
        if (tl > cfg.maxTopic || at > body.length) return 'proto';
        if (qos === 1) {
            if (at + 2 > body.length) return 'proto';
            id = body.readUInt16BE(at);
            at += 2;
        }
        win.n++;
        if (win.n > cfg.perMin) st.dropped++;
        else {
            st.msgs++;
            if (onMessage) call(onMessage, body.toString('utf8', 2, 2 + tl), body.subarray(at));
        }
        if (st.why !== null) return true;                // end() was called inside onMessage
        if (qos === 1 && !(sock.writableLength > QUEUE_MAX) && !send(puback(id))) return true;
        return false;
    }

    function onPacket(type, flags, body) {
        if (st.why !== null) return true;
        if (st.phase === 'connect') return 'proto';      // before our CONNECT nothing may come
        if (st.phase === 'connack') return type === CONNACK ? connack(body) : 'proto';
        if (type === PUBLISH) return publish(flags, body);
        if (type === SUBACK) return st.phase === 'suback' ? suback(body) : 'proto';
        if (type === PINGRESP) {
            if (body.length) return 'proto';
            stop(t.pong);
            t.pong = null;
            return false;
        }
        return 'proto';                                  // a second CONNACK
    }

    function onSkip() {
        if (st.why !== null) return true;
        if (st.phase === 'connect' || st.phase === 'connack') return 'proto';
        st.skipped++;
        return false;
    }

    function onData(chunk) {
        if (st.why !== null || parse === null) return;
        const n = chunk && typeof chunk.length === 'number' ? chunk.length : 0, now = Date.now();
        st.bytes += n;
        if (win.at === null || now - win.at >= MINUTE || now < win.at) { win.at = now; win.n = 0; win.bytes = 0; }
        win.bytes += n;
        if (win.bytes > cfg.bytesPerMin) { fail('flood'); return; }
        if (parse.push(chunk) === 'proto') fail('proto');
    }

    function end(why) {
        try {
            const wasUp = st.phase === 'up';
            if (!decide(why === 'renew' ? 'renew' : 'stop')) return;
            if (!wasUp) { kill(); return; }
            try {
                sock.write(Buffer.from(DISCONNECT));
                sock.end();
            } catch (e) { kill(); return; }
            if (!settled) t.close = timer(cfg.closeMs, kill);        // the broker does not close: destroy(), and closeMs more for the `close` event
        } catch (e) { /* never throws */ }
    }

    const over = (why, errno) => { st.why = why; st.errno = errno === undefined ? null : errno; finish(); return { done, end }; };

    try {
        const o = opts && typeof opts === 'object' ? opts : {};
        if (o.ready !== undefined) ready = o.ready;
        if (typeof o.connect !== 'function' || (ready !== 'secureConnect' && ready !== 'connect')) return over('bad_arg');
        cfg = settings(o);
        hello = encodeConnect({ clientId: o.clientId, username: o.username, password: o.password, keepAliveS: cfg.keepAliveS });
        ask = encodeSubscribe(1, o.topic);
        if (!hello || !ask) return over('bad_arg');
        onUp = typeof o.onUp === 'function' ? o.onUp : null;
        onMessage = typeof o.onMessage === 'function' ? o.onMessage : null;
        try { sock = o.connect(); } catch (e) { return over('net', codeOf(e)); }
        if (!sock || ['on', 'once', 'write', 'end', 'destroy'].some((k) => typeof sock[k] !== 'function')) return over('bad_arg');
        parse = parser({ maxPacket: cfg.maxPacket, onPacket, onSkip });
        sock.on('error', (e) => fail('net', codeOf(e)));
        sock.on('close', () => { decide('closed'); finish(); });
        sock.on('end', () => fail('closed'));
        sock.on('data', onData);
        sock.once(ready, onReady);
        t.phase = timer(cfg.connectMs, late);
    } catch (e) {
        if (st.why === null) st.why = 'bad_arg';
        try { if (sock && typeof sock.destroy === 'function') sock.destroy(); } catch (e2) { /* gone */ }
        finish();
    }
    return { done, end };
}

module.exports = { PROTO, DEFAULTS, tlsOptions, session, encodeConnect, encodeSubscribe, puback, PINGREQ, DISCONNECT, parser };
