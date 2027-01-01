'use strict';
/**
 * tg/main.js - the Telegram bridge (server/REPORTS.md "The bridge"): its own process and container, outbound only (long
 * polling to api.telegram.org), sees only data/tg. The receiver prepares every text; the bridge binds a chat by the
 * owner's code, answers /status, /last and /help from tg/in/answers.json, and sends the queue tg/queue/ in name order. A message
 * that is a price (lib/fuel_price.js parse) goes to tg/out/prices.json with the message it replies to; the receiver answers it
 * (lib/report_price.js), through the queue. Its words are kept nowhere, only the number and the currency. Photos of papers, and the
 * replies that correct them, are tg/papers.js's (server/PAPERS.md): with a key it asks the Claude API, the only other host there is.
 *
 *   node server/tg/main.js                      TG_DATA (default /data/tg), RECV_TG_TOKEN (empty: off, no request at all),
 *                                               RECV_CLAUDE_KEY (empty: no papers), RECV_CLAUDE_MODEL, RECV_CLAUDE_USD, RECV_CURRENCY
 *   const B = require('./server/tg/main');      tests: const b = B.start({ env, over, sink }); ... await b.close();
 *     over: now, sleep(ms) (a virtual clock), api ('http://127.0.0.1:<port>', a fake Bot API), pollTimeoutS,
 *           queueEveryMs (5000), pulseMs (300000), claude ('http://127.0.0.1:<port>', a fake Claude API)
 *
 * What an entry of the car's fault memory means is tg/faults.js's (server/PAPERS.md «The codes of faults»): codes in, a dictionary out.
 * How often a work is due on a car that no rule of ours knows is tg/cars.js's (server/PAPERS.md «Intervals for a car»).
 *
 * Files (one writer each, CONTRACT §3.3): it writes only tg/out/* (through its tmp tg/tmp-n) and deletes the files of
 * tg/queue/ it sent or refused; it reads tg/in/control.json, tg/in/answers.json, tg/in/papers.json, tg/in/prices.json, tg/in/faults.json, tg/in/cars.json, the queue, and the papers
 * sent from the phone app, which the receiver hands over in tg/in/up/ (read, never changed or removed here: tg/papers.js).
 * tg/say_mate.json, when the server's owner has put one there: his own examples of the tone with swearing (server/VOICE.md), read at the start.
 * The token and the Claude key live in this process's memory only: never in a log line, a file, an error text or a message.
 * The chat id is in tg/out/chat.json only. The binding code is never seen here, only its sha256 (tg/in/control.json).
 */
const path = require('path');
const crypto = require('crypto');
const Log = require('../lib/log');
const IO = require('../lib/report_io');
const Price = require('../lib/fuel_price');
const B = require('./bot');
const Claude = require('./claude');
const Papers = require('./papers');
const Say = require('./say');
const Faults = require('./faults');
const Cars = require('./cars');

const VERSION = '0.50.1';
const UA = 'catrec-tg/' + VERSION;
const API = 'https://api.telegram.org';
const TOKEN_RE = /^\d{1,20}:[A-Za-z0-9_-]{20,100}$/;
/** «Машина не закрыта» and «Открыто»: an hour later they are more likely wrong than of use. */
const BRIEF_RE = /^bmw-(lock|open)-/;
const QUEUE_RE = /^(trip|fuel|price|paper|sum|test|auth|bmw|health)-[A-Za-z0-9-]{1,110}\.json$/;
const DAY = 86400000, HOUR = 3600000, MIN = 60000;
const AUTH_RE = /^auth-[A-Za-z0-9-]{1,110}\.json$/;        // about the login itself: a chat that is unbound hears them first
const BYE_KEEP = 5;
const BYE_TEXT = 1000;                  // letters of a note about a login (they have some 500): five times fifty of them in state.json stay under the 1 MiB that is read back
const SENT_KEEP = 200;
const PRICES_KEEP = 500;            // (his answers: the receiver takes each within the minute, this is for one that is away. Only those that it has taken make room)
const FULL = 'full';
const NO_REFUEL = 'fuel-unknown';       // a price's `re`: a reply, but not known to which refuel (the receiver finds none and says so)
const FAILS_MAX = 5;                    // wrong codes of one chat; its own tries only, so a stranger cannot take the owner's
const FAILS_ALL = 300;                  // ... of all chats together, for one code of 100 million
const BATCH = 20;                       // updates asked for at once: a hundred long messages with their links are more than bot.js reads
const HELD = 100;                       // ... and while nothing is confirmed: all that Telegram gives at once, his /start must be among them
const QUIET = 2 * DAY;                  // no update for so long: whatever Telegram holds (a day at most) is newer than our offset
const CONFLICT_MS = 10 * MIN;           // a second 409 within it: another program reads this bot's messages
const IN_MAX = 256 * 1024;
const NOT_YOU = ' Если это сделали не вы, смените пароль на сервере (README, раздел «Пароль»).';
const TEXTS = {
    bound: 'Готово. Сюда будут приходить отчёты о поездках. Команды: /status, /last.',
    wrong: 'Код не подошёл или устарел. Получите новый на странице Telegram на своём сервере.',
    unbound: 'Этот чат отвязан от сервера, больше сюда ничего не придёт.' + NOT_YOU,
    moved: 'К серверу привязан другой чат, сюда больше ничего не придёт.' + NOT_YOU,
    closed: 'На сервере закрыли все входы, и этот чат отвязан. Привязать его снова можно на странице Telegram на своём сервере.',
    burned: 'Код больше не действует. Получите новый на странице Telegram на своём сервере.',
    group: 'Привязать можно только личный чат: в группе командовать мной мог бы любой. Этот код больше не действует. Получите новый на странице Telegram на своём сервере и отправьте мне лично.',
    private: 'Команды, чеки и цены принимаю только в личном чате: в группе их мог бы прислать любой. Напишите мне лично и привяжите тот чат на странице Telegram на своём сервере.',
    none: 'Пока нет поездок',
    other: 'Видео и голос не читаю. Чек пришлите фото, поправку напишите текстом',
    nofile: 'Не получилось записать, попробуйте ещё раз',
    full: 'Уже ' + PRICES_KEEP + ' ответов с ценами ждут записи, больше пока не беру. Этот не записан, пришлите его позже',
    help: '/status — запас, пробег и шины на последнем выключении; /last — последняя поездка; на сообщение о заправке можно ответить ценой: суммой или за литр; ' +
        'пришлите фото чека или заказ-наряда — прочитаю и запишу; ответом на мой ответ можно поправить или добавить фото и PDF'
};
const LOG_FIELDS = ['method', 'sent_n', 'failed_n', 'wait_s', 'updates', 'type', 'req', 'pages', 'tries', 'left'];
const REFUSED = Log.allow(LOG_FIELDS);
const isNum = (v) => typeof v === 'number' && isFinite(v);
const isInt = (v) => typeof v === 'number' && Math.floor(v) === v;
const sha256 = (s) => crypto.createHash('sha256').update(String(s)).digest('hex');

function start(opts) {
    const o = opts || {};
    const env = o.env || process.env;
    const over = o.over || {};
    const log = Log.make(o.sink);
    const now = typeof over.now === 'function' ? over.now : Date.now;
    const dir = path.resolve(env.TG_DATA ? String(env.TG_DATA) : '/data/tg');
    const out = path.join(dir, 'out'), tmp = path.join(dir, 'tmp-n'), inDir = path.join(dir, 'in'), queue = path.join(dir, 'queue');
    const token = String(env.RECV_TG_TOKEN || '').trim();
    const pollS = isNum(over.pollTimeoutS) ? over.pollTimeoutS : 50;
    const queueMs = isNum(over.queueEveryMs) ? over.queueEveryMs : 5000;
    const pulseMs = isNum(over.pulseMs) ? over.pulseMs : 5 * MIN;
    const bot = B.make({ token, base: over.api || API, allowLocal: !!over.api, ua: UA });
    const claude = Claude.settings(env);
    const claudeApi = Claude.make({ key: claude.key, model: claude.model, currency: claude.currency, base: over.claude, allowLocal: !!over.claude, ua: UA });

    const st = {
        status: { v: 1, on: false, why: 'starting', bot: null, at: null, last_ok: null, last_err: null, chat: false, sent_n: 0, failed_n: 0, burned_n: null, conflict: null },
        chat: { chat_id: null, bound_at: null, bind_n: null },
        sent: [],
        prices: [],
        state: { offset: 0, heard: now(), bot: null, old: null, applied: { bind_n: 0, unbind_n: 0, test_n: 0, forget_n: 0 }, fails_n: 0, fails_for: null, fails: {}, bye: [] },
        hit409: null, requests: 0, closed: false, badUntil: 0, needMe: true, ready: false,
        hold: null,             // chat.json was broken and he let go of it: nothing is confirmed until he is bound again (ids of the /start that were tried)
        parting: 0              // a change of the chat is being written: nothing leaves the queue until it is known whose the waiting notes are
    };

    /* ---------------- whose number it is ---------------- */

    // Telegram counts its messages anew for each bot and each supergroup: a number means nothing without both. Every number kept (sent.json,
    // papers.json) has `w` beside it, made of the bot's id (it stands before the colon of the token) and the chat; the chat's id itself stays in chat.json.
    const botId = TOKEN_RE.test(token) ? token.split(':')[0] : null;
    const whereOf = (chatId) => (botId === null || chatId === null ? null : sha256(botId + ':' + chatId).slice(0, 16));
    const where = () => whereOf(st.chat.chat_id);
    /** Is it a number of the chat that is bound now? undefined: written before there was a `w`, so by the chat of that time (state.json `old`). */
    const here = (w) => { const x = where(); return x !== null && (w === undefined ? st.state.old : w) === x; };

    /* ---------------- sleeping that close() cuts short ---------------- */

    const sleepers = new Set();
    function sleep(ms) {
        if (st.closed) return Promise.resolve();
        return new Promise((resolve) => {
            const s = { resolve, timer: null };
            sleepers.add(s);
            const done = () => { if (sleepers.delete(s)) { if (s.timer) clearTimeout(s.timer); resolve(); } };
            s.done = done;
            if (typeof over.sleep === 'function') Promise.resolve(over.sleep(ms)).then(done, done);
            else s.timer = setTimeout(done, Math.max(0, ms));
        });
    }

    /* ---------------- files ---------------- */

    const unsaid = new Map();           // a file that cannot be written is said once a minute, however often it is tried
    async function save(name, obj) {
        try { await IO.writeJson(path.join(out, name), obj, tmp); unsaid.delete(name); return true; } catch (e) {
            if (!unsaid.has(name) || Math.abs(now() - unsaid.get(name)) >= MIN) {
                unsaid.set(name, now());
                log.warn('tg_file', { name, reason: e.code || 'error' });
            }
            return false;
        }
    }
    const writeStatus = () => {
        st.status.at = now();
        st.status.chat = st.chat.chat_id !== null;
        st.status.papers = papers.status();
        st.status.faults = faults.status();
        st.status.cars = cars.status();
        return save('status.json', st.status);
    };
    let chatTail = Promise.resolve();
    /** One at a time, each of what is true when its turn comes: an unbinding never lands on the binding after it. -> written */
    const writeChat = () => (chatTail = chatTail.then(() => save('chat.json', st.chat)));
    const writeSent = () => save('sent.json', { v: 1, sent: st.sent });
    const writeState = () => save('state.json', st.state);
    const writePrices = (list) => save('prices.json', { v: 1, prices: list });

    /** out/ and tmp-n/: made, tmp emptied; a folder that cannot be written is said in the log once a minute, tried again. */
    async function dirsReady() {
        let warned = -Infinity;
        while (!st.closed) {
            try {
                await IO.ensureDir(out);
                await IO.clearTmp(tmp);
                await IO.removeFile(out, '.probe.json');                  // (of a bridge that was ended right here)
                await IO.writeJson(path.join(out, '.probe.json'), {}, tmp);
                await IO.removeFile(out, '.probe.json');
                return true;
            } catch (e) {
                if (now() - warned >= MIN) {
                    warned = now();
                    log.warn('tg_dir', { reason: e.code || 'error', msg: e.code === 'unsafe_dir' ? 'not a plain folder' : 'на сервере: sudo chown -R 1000:1000 data' });
                }
                await sleep(MIN);
            }
        }
        return false;
    }

    /**
     * Before anything is loaded or written: what cannot be read now (an errno) is waited for, a broken file is kept as <name>.bad. A broken chat.json is
     * waited for too, with nothing asked of Telegram: who the owner is only it knows, and every photo and price taken meanwhile would be confirmed to
     * Telegram and dropped as a stranger's. The owner lets go of it on the site: «Отвязать», or a new code (then held()). (papers.json: papers.js load() keeps it beside
     * and tells him.)
     */
    async function stateReady() {
        const at = (name) => path.join(out, name), list = (k) => (v) => Array.isArray(v[k]);
        const chatFits = (v) => !!v && (isInt(v.chat_id) || v.chat_id === null);
        let warned = -Infinity;
        while (!st.closed) {
            let name = '', reason = '';
            try {
                for (const [f, fits] of [['state.json', (v) => !Array.isArray(v)], ['sent.json', list('sent')], ['prices.json', list('prices')]]) {
                    name = f;
                    await IO.readOwn(at(f), { fits, log });
                }
                name = 'chat.json';
                const c = await IO.readJsonEx(at(name));
                if (c.why === 'missing' || (!c.why && chatFits(c.value)) || !token) return true;
                reason = c.why || 'broken';
                if (reason === 'broken') {
                    const s = await IO.readJson(at('state.json')), a = (s && s.applied) || null, ctl = (await readControl()) || {}, b = ctl.bind;
                    const done = (k) => (a && isInt(a[k]) ? a[k] : null);
                    if ((done('unbind_n') !== null && isInt(ctl.unbind_n) && ctl.unbind_n > done('unbind_n')) || (b && isInt(b.n) && b.n > (done('bind_n') || 0) && isNum(b.exp) && now() <= b.exp)) {
                        await IO.readOwn(at(name), { fits: chatFits, log });
                        st.hold = new Set();
                        return true;
                    }
                }
            } catch (e) { reason = e.code || 'error'; }
            if (now() - warned >= MIN) {
                warned = now();
                log.error('tg_file', { name, reason, msg: name === 'chat.json' && reason === 'broken' ? 'на сайте: «Отвязать» или новый код' : 'на сервере: sudo chown -R 1000:1000 data' });
            }
            await sleep(10000);
        }
        return false;
    }

    async function load() {
        const s = await IO.readJson(path.join(out, 'state.json'));
        const ctl = await readControl();
        if (s && typeof s === 'object') {
            st.state.offset = isInt(s.offset) && s.offset >= 0 ? s.offset : 0;
            const a = s.applied || {};
            st.state.applied = { bind_n: isInt(a.bind_n) ? a.bind_n : 0, unbind_n: isInt(a.unbind_n) ? a.unbind_n : 0, test_n: isInt(a.test_n) ? a.test_n : 0, forget_n: isInt(a.forget_n) ? a.forget_n : 0 };
            st.state.fails_n = isInt(s.fails_n) ? s.fails_n : 0;
            st.state.fails_for = isInt(s.fails_for) ? s.fails_for : null;
            st.state.bye = (Array.isArray(s.bye) ? s.bye : []).filter((b) => b && isInt(b.chat) && isNum(b.at) && Array.isArray(b.say)).slice(-BYE_KEEP)
                .map((b) => ({ chat: b.chat, at: b.at, say: b.say.filter((x) => x && typeof x.text === 'string' && x.text).map((x) => ({ id: typeof x.id === 'string' ? x.id : null, text: x.text })) }));
            Object.keys(s.fails && typeof s.fails === 'object' ? s.fails : {}).slice(0, FAILS_ALL).forEach((k) => { if (/^[0-9a-f]{16}$/.test(k) && isInt(s.fails[k])) st.state.fails[k] = s.fails[k]; });
            if (isNum(s.heard)) st.state.heard = s.heard;
            if (typeof s.bot === 'string') st.state.bot = s.bot;
            if (typeof s.old === 'string') st.state.old = s.old;
        } else if (ctl) {
            if (isInt(ctl.unbind_n)) st.state.applied.unbind_n = ctl.unbind_n;       // a first start: the unbindings before it are history
            // ... and so is «Удалить всё»: the files went with it, what lies here now came after
            if (ctl.forget && ctl.forget.all === true && isInt(ctl.forget.n)) st.state.applied.forget_n = ctl.forget.n;
        }
        const c = await IO.readJson(path.join(out, 'chat.json'));
        if (c && (isInt(c.chat_id) || c.chat_id === null)) st.chat = { chat_id: c.chat_id, bound_at: isNum(c.bound_at) ? c.bound_at : null, bind_n: isInt(c.bind_n) ? c.bind_n : null };
        const se = await IO.readJson(path.join(out, 'sent.json'));
        if (se && Array.isArray(se.sent)) st.sent = se.sent.filter((x) => x && typeof x.id === 'string').slice(-SENT_KEEP);
        const pr = await IO.readJson(path.join(out, 'prices.json'));
        if (pr && Array.isArray(pr.prices)) st.prices = pr.prices.filter((x) => x && isInt(x.n)).slice(-PRICES_KEEP);
        const old = await IO.readJson(path.join(out, 'status.json'));
        if (old) {
            ['sent_n', 'failed_n'].forEach((k) => { if (isInt(old[k]) && old[k] >= 0) st.status[k] = old[k]; });
            if (isInt(old.burned_n)) st.status.burned_n = old.burned_n;
            if (isNum(old.last_ok)) st.status.last_ok = old.last_ok;
            if (isNum(old.conflict)) st.status.conflict = old.conflict;
        }
        await knowBot();
    }

    /** Another bot's token: its updates are counted anew, so the offset and the numbers of the updates known already go. */
    async function knowBot() {
        if (botId === null || (st.state.bot === botId && st.state.old !== null)) return;
        if (st.state.old === null) st.state.old = where() || '';
        if (st.state.bot !== null && st.state.bot !== botId) {
            st.state.offset = 0;
            const list = st.prices.map((x) => Object.assign({}, x, { u: null }));
            if (list.length && !(await writePrices(list))) return;       // the old bot stays in state.json: again at the next start
            st.prices = list;
        }
        st.state.bot = botId;
        await writeState();
    }

    async function readControl() {
        if (!(await IO.realDir(inDir))) return null;
        const c = await IO.readJson(path.join(inDir, 'control.json'), IN_MAX);
        return c && typeof c === 'object' ? c : null;
    }
    async function readAnswers() {
        if (!(await IO.realDir(inDir))) return null;
        return IO.readJson(path.join(inDir, 'answers.json'), IN_MAX);
    }

    /**
     * What a chat that is not ours any more still has to hear: the notes about logins that wait in the queue (the login that did this is among them), then
     * that it is out. Written down with the rest of the state and sent by queuePass, so neither a crash nor Telegram's silence swallows it.
     * Call it before chat.json is written. -> stay(ok), to be called once that is known: the notes leave the queue, or (not written) it is taken back.
     */
    async function farewell(chat, text) {
        st.parting++;
        const say = [], names = await IO.listFiles(queue, AUTH_RE).catch(() => []);
        for (const name of names) {
            const m = await IO.readJson(path.join(queue, name), 64 * 1024);
            if (m && typeof m.text === 'string' && m.text && isNum(m.created) && now() - m.created <= DAY) say.push({ id: name.slice(0, -5), text: m.text.slice(0, BYE_TEXT) });
        }
        const bye = { chat, at: now(), say: say.concat([{ id: null, text }]) };
        st.state.bye = st.state.bye.concat([bye]).slice(-BYE_KEEP);
        const kept = await writeState();
        return async (ok) => {
            if (!ok) { st.state.bye = st.state.bye.filter((b) => b !== bye); await writeState(); }
            else if (kept) for (const x of say) await IO.removeFile(queue, x.id + '.json').catch(() => false);
            st.parting--;
        };
    }

    /** -> 0 when nothing of it is left, else the pause as queuePass gives it. */
    async function sayBye() {
        while (st.state.bye.length && !st.closed && !bad()) {
            const b = st.state.bye[0], x = b.say[0], over = !x || now() - b.at > DAY;
            const r = over ? null : await call('sendMessage', { chat_id: b.chat, text: x.text, link_preview_options: { is_disabled: true } }, 30000);
            if (r && !r.ok && r.status === 429) return Math.min(HOUR, Math.max(1, r.retryAfter || 5) * 1000);
            if (r && !r.ok && r.status !== 400 && r.status !== 403) return r.status === 401 ? 0 : -1;
            if (r && r.ok) b.say.shift();
            if (r && r.ok && x.id) await recordSent(x.id, true, undefined, undefined);
            // (blocked there, or no such chat: nobody to tell)
            if (!r || !r.ok || !b.say.length) { st.state.bye = st.state.bye.filter((y) => y !== b); log.info('tg_bye', { result: r && r.ok ? 'ok' : 'dropped' }); }
            await writeState();
        }
        return 0;
    }

    /** The owner's «Отвязать» (unbind_n grew) and «Проверить» (test_n: nothing here, the test comes through the queue). */
    async function applyControl(ctl) {
        if (!ctl) return;
        const a = st.state.applied;
        let changed = false;
        if (isInt(ctl.unbind_n) && ctl.unbind_n > a.unbind_n) {
            // nothing goes to the chat from here on but what tells it so; done only when chat.json says so too, else a restart would bind it again: tried
            // at each look. (What it is to be told is written first: after a crash in between it is unbound at the next start)
            const n = ctl.unbind_n, old = st.chat.chat_id, was = old !== null;
            if (was) st.chat = { chat_id: null, bound_at: null, bind_n: st.chat.bind_n };
            if (st.status.last_err === 'blocked') st.status.last_err = null;
            if (was) await (await farewell(old, ctl.unbind_why === 'closed' ? TEXTS.closed : TEXTS.unbound))(true);
            const ok = await writeChat();
            if (was) {
                await writeStatus();
                log.info('tg_unbind', { n });
            }
            if (ok && n > a.unbind_n) { a.unbind_n = n; changed = true; }
        }
        if (isInt(ctl.test_n) && ctl.test_n > a.test_n) { a.test_n = ctl.test_n; changed = true; }
        // what he deleted for good on the site (lib/keep_job.js): it is on the disk no more, and must not be written there again out of this memory
        const f = ctl.forget;
        if (f && typeof f === 'object' && isInt(f.n) && f.n > a.forget_n) {
            const ids = new Set(Array.isArray(f.ids) ? f.ids : []);
            st.sent = f.all === true ? [] : st.sent.filter((x) => !ids.has(sha256(x.id)));
            const known = (Array.isArray(f.cars) ? f.cars : []).filter((k) => /^[0-9a-f]{16}$/.test(k)).slice(0, 100);
            if (!(await writeSent()) || (known.length && f.all !== true && !(await cars.forget(known)))) return;                              // nothing is forgotten until it is forgotten on the disk: again at the next look
            if (f.all === true) {
                st.prices = [];
                if (!(await writePrices(st.prices)) || !(await papers.forget()) || !(await faults.forget()) || !(await cars.forget())) return;
                await writeStatus();
            }
            a.forget_n = f.n;
            changed = true;
            log.info('tg_forget', { n: f.n, result: f.all === true ? 'all' : 'some' });
        }
        if (changed) await writeState();
    }

    /* ---------------- the Bot API ---------------- */

    const bad = () => now() < st.badUntil;
    const sameChat = (a, b) => a !== null && b !== null && String(a) === String(b);

    /** One call; 401 stops every request for an hour (then getMe again). Never logs the token, the text or the chat. */
    async function call(method, params, timeoutMs) {
        st.requests++;
        const r = await bot.call(method, params, timeoutMs);
        if (st.closed) return r;
        if (r.status === 401) {
            st.badUntil = now() + HOUR;
            st.needMe = true;
            st.status.on = false;
            st.status.why = 'bad_token';
            st.status.last_err = 'bad_token';
            await writeStatus();
            log.error('tg_api', { method, status: 401, why: 'bad_token', msg: 'Telegram не принял токен: проверьте RECV_TG_TOKEN; повтор через час' });
        } else if (!r.ok && method !== 'getUpdates') {
            log.warn('tg_api', { method, status: r.status, code: r.net, ms: r.ms });
        } else if (!r.ok) {
            if (r.status !== 409 || !st.warned409) log.warn('tg_api', { method, status: r.status, code: r.net, ms: r.ms });
        }
        return r;
    }

    let mePromise = null;
    /** getMe until it answers: the bot's name for the page; on. -> true when ready. */
    function ensureMe() {
        if (!st.needMe) return Promise.resolve(true);
        if (!mePromise) {
            mePromise = (async () => {
                const r = await call('getMe', {}, 30000);
                if (r.ok && r.json && r.json.result) {
                    const name = r.json.result.username;
                    st.status.bot = typeof name === 'string' && /^[A-Za-z0-9_]{3,64}$/.test(name) ? name : null;
                    st.status.on = true;
                    st.status.why = null;
                    if (st.status.last_err === 'bad_token') st.status.last_err = null;
                    st.needMe = false;
                    await writeStatus();
                    log.info('tg_on', { result: 'ok' });
                    return true;
                }
                return false;
            })().finally(() => { mePromise = null; });
        }
        return mePromise;
    }

    /** A reply to a command, out of the queue: 429 waits, a server error or the network is tried twice more. -> its number (true: none was given), or false */
    async function reply(chatId, text) {
        for (let i = 0; i < 3 && !st.closed && !bad(); i++) {
            const r = await call('sendMessage', { chat_id: chatId, text, link_preview_options: { is_disabled: true } }, 30000);
            if (r.ok) return (r.json && r.json.result && isInt(r.json.result.message_id) && r.json.result.message_id) || true;
            if (r.status === 429) { await sleep(Math.min(60, Math.max(1, r.retryAfter || 1)) * 1000); continue; }
            if (r.status === 403) {
                if (sameChat(chatId, st.chat.chat_id)) { st.status.last_err = 'blocked'; await writeStatus(); }       // a stranger who blocks the bot is no news
                return false;
            }
            if (r.status >= 500 || r.status === 0) { await sleep(5000 * (i + 1)); continue; }
            return false;
        }
        return false;
    }

    /* ---------------- commands ---------------- */

    /** A chat of one man with the bot: Telegram gives groups and channels numbers below zero. In a group any member could command. */
    const isPrivate = (c) => c.id > 0 && (c.type === undefined || c.type === 'private');

    /** /start <code>: the code's sha256 against control.json's, unexpired, unused, fewer than 5 wrong tries of this chat, and only a private chat. */
    async function tryBind(chat, code, ctl) {
        const chatId = chat.id;
        const b = ctl && ctl.bind;
        const live = b && isInt(b.n) && typeof b.code_sha256 === 'string' && /^[0-9a-f]{64}$/.test(b.code_sha256) && b.n > st.state.applied.bind_n;
        if (!live) return false;
        if (st.state.fails_for !== b.n) { st.state.fails_for = b.n; st.state.fails_n = 0; st.state.fails = {}; }
        const who = sha256(b.code_sha256 + ':' + chatId).slice(0, 16), mine = st.state.fails[who] || 0;
        if (st.state.fails_n >= FAILS_ALL || mine >= FAILS_MAX) return true;  // burned, for all or for this chat: silent until a new code
        const good = /^\d{8}$/.test(code) && isNum(b.exp) && now() <= b.exp &&
            crypto.timingSafeEqual(Buffer.from(sha256(code), 'hex'), Buffer.from(b.code_sha256, 'hex'));
        if (good && !isPrivate(chat)) {                                       // everybody there has seen it
            st.state.fails_n = FAILS_ALL;
            st.status.burned_n = b.n;
            await writeState();
            await writeStatus();
            log.warn('tg_bind', { result: 'group', n: b.n });
            await reply(chatId, TEXTS.group);
            return true;
        }
        if (good) {
            const was = st.chat, left = was.chat_id !== null && !sameChat(was.chat_id, chatId) ? await farewell(was.chat_id, TEXTS.moved) : null;
            st.chat = { chat_id: chatId, bound_at: now(), bind_n: b.n };
            if (!(await writeChat())) {                                       // it would be gone at the next start: the code stays good
                st.chat = was;
                if (left) await left(false);
                await reply(chatId, TEXTS.nofile);
                return true;
            }
            if (left) await left(true);
            st.state.applied.bind_n = b.n;
            if (isInt(ctl.unbind_n)) st.state.applied.unbind_n = Math.max(st.state.applied.unbind_n, ctl.unbind_n);       // pressed before this code was sent
            st.state.fails_n = 0;
            st.state.fails = {};
            if (st.status.last_err === 'blocked') st.status.last_err = null;
            await writeState();
            await writeStatus();
            log.info('tg_bind', { result: 'ok', n: b.n });
            await reply(chatId, TEXTS.bound);
            return true;
        }
        st.state.fails_n++;
        st.state.fails[who] = mine + 1;
        await writeState();
        const all = st.state.fails_n >= FAILS_ALL;
        if (all) {
            st.status.burned_n = b.n;
            await writeStatus();
            log.warn('tg_bind', { result: 'burned', n: b.n });
        } else log.info('tg_bind', { result: 'wrong', n: b.n });
        await reply(chatId, all || mine + 1 >= FAILS_MAX ? TEXTS.burned : TEXTS.wrong);
        return true;
    }

    /**
     * The message this one replies to, as the receiver knows it: a refuel's or the answer to a price; null: it is no reply, or one to
     * a trip's message or a summary: about the newest refuel then. NO_REFUEL for a paper's message; and for one we have no number of
     * (sent before 0.37.0, or over 200 ago) when its time and its first sign do not say which refuel it was: a guess would replace the
     * price of another one.
     */
    function repliedTo(m) {
        const to = m.reply_to_message;
        if (!to) return null;
        const mid = isInt(to.message_id) ? to.message_id : null, x = mid === null ? null : st.sent.filter((s) => s.mid === mid && here(s.w)).pop();
        if (x) return /^(fuel|price)-/.test(x.id) ? x.id : /^paper-/.test(x.id) ? NO_REFUEL : null;
        if (typeof to.text !== 'string' || !/^⛽ /.test(to.text) || !isInt(to.date)) return NO_REFUEL;
        const off = (s) => Math.abs(s.at - to.date * 1000);
        const near = st.sent.filter((s) => !isInt(s.mid) && here(s.w) && /^fuel-/.test(s.id) && isNum(s.at) && off(s) < MIN).sort((a, b) => off(a) - off(b));
        return near.length && !(near[1] && off(near[1]) - off(near[0]) < 3000) ? near[0].id : NO_REFUEL;
    }

    /**
     * A price for the receiver. n only grows, by the clock when the file was lost: the receiver does each n once; u: the update it came in,
     * which Telegram gives again when we died before its offset was saved; at: when he wrote it, by Telegram's clock, but not before what
     * we had sent him by then (the messages' numbers say so), whatever the two clocks think. -> written, or FULL: so many wait
     * for the receiver (in/prices.json `seen`: how far it has come) that none of them may go for this one
     */
    async function takePrice(p, m, u) {
        if (st.prices.some((x) => x.u === u)) return true;
        const n = Math.max(st.prices.reduce((a, x) => Math.max(a, x.n), 0) + 1, now());
        const seen = isInt(m.message_id) ? st.sent.filter((s) => isInt(s.mid) && here(s.w) && s.mid < m.message_id && isNum(s.at)).map((s) => s.at) : [];
        const at = isInt(m.date) && m.date > 0 ? Math.min(now(), Math.max.apply(null, [m.date * 1000 + 999].concat(seen))) : now();
        let over = st.prices.length + 1 - PRICES_KEEP;
        const f = over > 0 && (await IO.realDir(inDir)) ? await IO.readJson(path.join(inDir, 'prices.json'), IN_MAX) : null, seen1 = f && isInt(f.seen) ? f.seen : 0;
        const kept = st.prices.filter((x) => !(over > 0 && x.n <= seen1 && over--));
        if (over > 0) return FULL;
        const list = kept.concat([{ n, u, at, values: p.values, per: p.per, cur: p.cur, re: repliedTo(m) }]);
        if (!(await writePrices(list))) return false;
        st.prices = list;
        return true;
    }

    const papers = Papers.make({
        dir, now, sleep, log, bot, call, where, here, repliedTo, noRefuel: NO_REFUEL, set: claude, api: claudeApi,
        sent: () => st.sent, prices: () => st.prices, closed: () => st.closed, ready: () => !st.needMe && !bad(), changed: writeStatus,
        say: (text) => (st.chat.chat_id === null ? false : reply(st.chat.chat_id, text)),
        can: () => st.chat.chat_id !== null,                               // a chat is bound: a failure can be said at all
        idle: async () => { await faults.step(); await cars.step(); },
        typing: async () => st.chat.chat_id !== null && (await bot.call('sendChatAction', { chat_id: st.chat.chat_id, action: 'typing' }, 10000)).ok
    });

    /** What is asked of Claude beside the papers is paid for, so each has a switch of its own. */
    const on = (name) => /^(on|1|true|yes)$/i.test(String(env[name] || '').trim());
    const faults = Faults.make({ dir, now, log, set: claude, api: claudeApi, look: on('RECV_CLAUDE_FAULTS'), papers, closed: () => st.closed, changed: writeStatus });
    const cars = Cars.make({ dir, now, log, set: claude, api: claudeApi, look: on('RECV_CLAUDE_CARS'), papers, closed: () => st.closed, changed: writeStatus });

    /**
     * The bound owner's papers and prices of a batch, before its offset is saved: a command may be lost by a crash, these may not.
     * -> Map(update_id -> what papers.take said, or true or FULL for a price) of those dealt with
     */
    async function writeFirst(list) {
        const done = new Map();
        const priceIn = (m) => (typeof m.text === 'string' ? Price.parse(m.text) : null);
        const mine = list.filter((u) => u.message && u.message.chat && isInt(u.message.chat.id));
        if (!mine.some((u) => papers.about(u.message) || priceIn(u.message))) return done;
        await applyControl(await readControl());                           // he may have unbound the chat since
        for (const u of mine) {
            const m = u.message;
            if (!isPrivate(m.chat) || !sameChat(m.chat.id, st.chat.chat_id) || !(papers.about(m) || priceIn(m))) continue;      // asked again: a reply to a photo of the same batch
            const r = papers.about(m) ? await papers.take(m, u.update_id) : await takePrice(priceIn(m), m, u.update_id);
            if (r) done.set(u.update_id, r);
        }
        return done;
    }

    /** taken: it is written down already (writeFirst). */
    async function onMessage(m, u, taken) {
        if (!m || !m.chat || !(isInt(m.chat.id))) return;
        const paper = taken ? taken !== true && taken !== FULL : papers.about(m);
        const other = !paper && ['video', 'video_note', 'voice', 'audio'].some((k) => m[k]);       // he may think that it was taken
        if (!paper && !other && typeof m.text !== 'string') return;
        const chatId = m.chat.id;
        const textIn = (paper || other ? '' : m.text).trim().slice(0, 200);
        const ctl = await readControl();
        await applyControl(ctl);
        const fromBound = sameChat(chatId, st.chat.chat_id);
        const s = /^\/start(?:@[A-Za-z0-9_]+)?\s+([0-9][0-9 -]{0,30})$/.exec(textIn);       // «1234 5678» as the page shows it, too
        if (s && await tryBind(m.chat, s[1].replace(/[ -]/g, ''), ctl)) return;
        if (!fromBound) return;                                            // not our chat: no answer at all
        if (!isPrivate(m.chat)) {                                          // a group bound before 0.50.0: its reports go on, but any member could be writing
            const to = m.reply_to_message && m.reply_to_message.from;
            if (paper || /^\//.test(textIn) || (to && String(to.id) === botId)) await reply(chatId, TEXTS.private);
            return;
        }
        if (other) { log.info('tg_cmd', { kind: 'other' }); await reply(chatId, TEXTS.other); return; }
        if (paper) {
            log.info('tg_cmd', { kind: 'paper' });
            const r = taken || await papers.take(m, u);
            if (!r || r.say) await reply(chatId, r ? r.say : TEXTS.nofile);
            return;                                                        // what was read: the receiver answers
        }
        const price = Price.parse(m.text);
        if (price) {
            log.info('tg_cmd', { kind: 'price' });
            const r = taken || await takePrice(price, m, u);
            if (r !== true) await reply(chatId, r === FULL ? TEXTS.full : TEXTS.nofile);
            return;                                                        // the receiver answers, in a few seconds
        }
        const c = /^\/([a-z]+)(?:@[A-Za-z0-9_]+)?(?:\s|$)/i.exec(textIn);
        const cmd = c ? c[1].toLowerCase() : null;
        const ans = await readAnswers();
        const pick = (k, dflt) => (ans && typeof ans[k] === 'string' && ans[k] ? ans[k].slice(0, 4000) : dflt);
        const kind = cmd === 'status' || cmd === 'last' ? cmd : 'help';
        log.info('tg_cmd', { kind });
        await reply(chatId, kind === 'status' ? pick('status', TEXTS.none) : kind === 'last' ? pick('last', TEXTS.none) : pick('help', TEXTS.help));
    }

    /* ---------------- the loops ---------------- */

    /**
     * Before the owner is bound again after a broken chat.json: his /start first, then what he wrote while the bridge did not know him, as his. -> the
     * updates to go on with, or null: he is not bound yet, so Telegram keeps them. A batch as full as was asked for (HELD) could hide the /start: then as always.
     */
    async function held(list, full) {
        for (const u of list) {
            if (st.chat.chat_id !== null) break;
            if (st.hold.has(u.update_id) || !u.message || !/^\/start\S*\s+\d/.test(String(u.message.text || '').trim())) continue;
            st.hold.add(u.update_id);
            try { await onMessage(u.message, u.update_id); } catch (e) { log.error('tg_msg', { msg: String(e && (e.code || e.message) || e).slice(0, 60) }); }
        }
        if (st.chat.chat_id === null && !full) return null;
        const tried = st.hold;
        st.hold = null;
        list.filter((u) => tried.has(u.update_id)).forEach((u) => { u.message = null; });
        return list;
    }

    async function pollLoop() {
        let backoff = 5000, webhookDone = false;
        const most = () => (st.hold ? HELD : BATCH);
        let limit = most();
        while (!st.closed) {
            if (bad()) { await sleep(Math.min(st.badUntil - now(), 10 * MIN)); continue; }
            if (!(await ensureMe())) { if (!bad()) { await sleep(backoff); backoff = Math.min(backoff * 2, 10 * MIN); } continue; }
            // after a week without a message Telegram may number the next one anew, lower too: then our offset would hide it
            const offset = Math.abs(now() - st.state.heard) > QUIET ? 0 : st.state.offset;
            const asked = limit;
            const r = await call('getUpdates', { offset, limit: asked, timeout: pollS, allowed_updates: ['message'] }, (pollS + 15) * 1000);
            if (st.closed) break;
            if (r.ok && r.json && Array.isArray(r.json.result)) {
                backoff = 5000;
                webhookDone = false;
                limit = Math.min(most(), limit * 2);
                let list = r.json.result.filter((u) => u && isInt(u.update_id));
                if (!list.length) continue;
                if (st.hold && !(list = await held(list, list.length >= asked))) { await sleep(2000); continue; }
                let done = new Map();
                try { done = await writeFirst(list); } catch (e) { log.error('tg_msg', { msg: String(e && (e.code || e.message) || e).slice(0, 60) }); }
                st.state.offset = list[list.length - 1].update_id + 1;      // lower than before, too: else they would come again and again
                st.state.heard = now();
                await writeState();                                     // before the answers: a crash re-answers nothing twice
                for (const u of list) {
                    try { await onMessage(u.message, u.update_id, done.get(u.update_id)); } catch (e) { log.error('tg_msg', { msg: String(e && (e.code || e.message) || e).slice(0, 60) }); }
                }
                continue;
            }
            if (r.status === 401) continue;
            if (r.net === 'too_big') {                                      // less at once; one that is too big alone is passed over, or nothing after it would be read
                if (limit > 1) limit = Math.floor(limit / 2);
                else if (isInt(r.first)) {
                    st.state.offset = r.first + 1;
                    st.state.heard = now();
                    await writeState();
                    log.warn('tg_api', { method: 'getUpdates', result: 'skipped', code: 'too_big' });
                } else await sleep(MIN);
                continue;
            }
            if (r.status === 409) {
                await conflict();
                if (!webhookDone) { webhookDone = true; await call('deleteWebhook', {}, 30000); }
                st.warned409 = true;
                await sleep(MIN);
                continue;
            }
            if (r.status === 429) { await sleep(Math.min(HOUR, Math.max(1, r.retryAfter || 5) * 1000)); continue; }
            if (r.status >= 500 || r.status === 0) { await sleep(backoff); backoff = Math.min(backoff * 2, 10 * MIN); continue; }
            await sleep(MIN);
        }
    }

    /** 409: a webhook (it is taken away), or another program with this token. One alone may be our own last poll before a restart. */
    async function conflict() {
        const was = st.hit409, t = st.hit409 = now();
        if (was === null || Math.abs(t - was) > CONFLICT_MS) return;
        if (st.status.conflict === null || Math.abs(t - st.status.conflict) > HOUR) log.warn('tg_conflict', { msg: 'другая программа читает сообщения этого бота с тем же токеном' });
        st.status.conflict = t;
        await writeStatus();
    }

    /** mid: Telegram's number of the message, for the owner's replies to it; w: of which chat. */
    async function recordSent(id, ok, code, mid, w) {
        st.sent.push(Object.assign({ id, at: now(), ok }, code !== undefined ? { code } : {}, isInt(mid) ? { mid } : {}, w ? { w } : {}));
        if (st.sent.length > SENT_KEEP) st.sent = st.sent.slice(-SENT_KEEP);
        if (ok) {
            st.status.sent_n++;
            st.status.last_ok = now();
            if (st.status.last_err === 'blocked') st.status.last_err = null;
        } else st.status.failed_n++;
        await writeSent();                                              // before the queue file goes (receiver: no second message)
        await writeStatus();
    }

    const left = new Map();             // queue files that are done with and cannot be removed: name -> created

    /** Out of the queue; when the disk refuses, it is remembered, or the message would go again at every pass. */
    async function unqueue(name, msg) {
        if (await IO.removeFile(queue, name).catch(() => false)) { left.delete(name); return; }
        if (!left.has(name)) log.warn('tg_queue', { reason: 'remove', msg: 'на сервере: sudo chown -R 1000:1000 data' });
        left.set(name, msg ? msg.created : undefined);
    }

    /** One pass over the queue: -> the pause before the next pass (ms). */
    async function queuePass() {
        await applyControl(await readControl());
        if (bad()) return 0;
        if (!(await ensureMe())) return bad() ? 0 : -1;
        if (st.parting) return 0;
        const byes = await sayBye();
        if (byes !== 0) return byes;
        let names = [];
        try { names = await IO.listFiles(queue, QUEUE_RE); } catch (e) { log.warn('tg_queue', { reason: e.code || 'error' }); return 0; }
        for (const name of names) {
            if (st.closed || bad()) return 0;
            const id = name.slice(0, -5);
            const msg = await IO.readJson(path.join(queue, name), 64 * 1024);
            // it went already, now or before a restart, and only its file is still there (a new message of the same name is younger)
            if ((left.has(name) && left.get(name) === (msg ? msg.created : undefined)) || (msg && isNum(msg.created) && st.sent.some((x) => x.id === id && x.ok === true && x.at >= msg.created))) {
                await unqueue(name, msg);
                continue;
            }
            const drop = async (code, result) => {
                await recordSent(id, false, code);
                await unqueue(name, msg);
                log.warn('tg_send', { kind: id.split('-')[0], result, status: typeof code === 'number' ? code : null });
            };
            if (!msg || typeof msg.text !== 'string' || !msg.text) { await drop('bad', 'bad'); continue; }
            if (!isNum(msg.created) || now() - msg.created > (BRIEF_RE.test(id) ? HOUR : DAY)) { await drop('expired', 'expired'); continue; }
            if (st.parting) return 0;
            if (st.chat.chat_id === null) return 0;                    // no chat: they wait (and expire after a day)
            const to = st.chat.chat_id;
            const r = await call('sendMessage', {
                chat_id: to, text: msg.text.slice(0, 4096), link_preview_options: { is_disabled: true }, disable_notification: msg.silent === true
            }, 30000);
            if (r.ok) {
                await recordSent(id, true, undefined, r.json && r.json.result && r.json.result.message_id, whereOf(to));
                await unqueue(name, msg);
                log.info('tg_send', { kind: id.split('-')[0], result: 'ok', sent_n: st.status.sent_n });
                continue;
            }
            if (r.status === 429) return Math.min(HOUR, Math.max(1, r.retryAfter || 5) * 1000);
            const moved = r.status === 400 && r.json && r.json.parameters && r.json.parameters.migrate_to_chat_id;
            if (isInt(moved) && moved < 0 && to < 0 && moved !== to) {      // a group bound before 0.50.0 became a supergroup: the message goes there
                if (sameChat(st.chat.chat_id, to)) {
                    st.chat = Object.assign({}, st.chat, { chat_id: moved });
                    await writeChat();
                    log.info('tg_bind', { result: 'moved' });
                }
                return 0;
            }
            if (r.status === 400) { await drop(400, 'refused'); continue; }
            if (r.status === 403) { st.status.last_err = 'blocked'; await drop(403, 'blocked'); continue; }
            if (r.status === 401) return 0;
            return -1;                                                  // a server error, the network: back off
        }
        return 0;
    }

    async function queueLoop() {
        let backoff = 5000;
        while (!st.closed) {
            await sleep(queueMs);
            if (st.closed) break;
            let wait = 0;
            try { wait = await queuePass(); } catch (e) { log.error('tg_queue', { msg: String(e && (e.code || e.message) || e).slice(0, 60) }); }
            if (wait === -1) { await sleep(backoff); backoff = Math.min(backoff * 2, 10 * MIN); } else {
                backoff = 5000;
                if (wait > 0) await sleep(wait);
            }
        }
    }

    /** more: what else is to be done now and then. */
    async function pulseLoop(more) {
        while (!st.closed) {
            await sleep(pulseMs);
            if (!st.closed) await writeStatus();
            if (!st.closed && more) await more();
        }
    }

    async function main() {
        if (REFUSED.length) log.warn('tg_log', { msg: 'refused log fields: ' + REFUSED.join(',') });
        if (!(await dirsReady()) || !(await stateReady())) return;
        await load();
        await papers.load();
        await faults.load();
        await cars.load();
        const jokes = Say.examples(await IO.readJson(path.join(dir, 'say_mate.json')));
        if (jokes) log.info('tg_tone', { n: jokes });
        claude.warn.forEach((name) => log.warn('tg_paper', { why: 'setting', name }));
        if (!token || !TOKEN_RE.test(token) || !bot.usable) {
            st.status.on = false;
            st.status.why = !token ? 'no_token' : 'bad_token';
            st.status.bot = null;
            await writeStatus();
            log.info('tg_start', { version: VERSION, result: 'off', why: st.status.why });
            st.ready = true;
            // asleep: not one request. But what the owner deletes on the site, and what is too old, goes here too
            const tidy = () => readControl().then(applyControl).then(() => papers.tidy()).catch((e) => log.warn('tg_paper', { result: 'error', msg: String(e && (e.code || e.message) || e).slice(0, 60) }));
            await tidy();
            await pulseLoop(tidy);
            return;
        }
        // a token: on from the start, 'connecting' until getMe answers (Telegram may be out of reach at a boot): the receiver
        // queues the messages and they wait, the page says so (review O-4 of 17.12.2026); off only for no or a refused token
        st.status.on = true;
        st.status.why = 'connecting';
        await writeStatus();
        log.info('tg_start', { version: VERSION, result: 'on' });
        await applyControl(await readControl());                            // an unbinding that did not reach the disk: before a word goes out
        st.ready = true;
        await Promise.all([pollLoop(), queueLoop(), pulseLoop(), papers.loop()]);
    }

    const running = main().catch((e) => log.error('tg_main', { msg: String(e && (e.code || e.message) || e).slice(0, 60) }));

    async function close() {
        if (st.closed) return running;
        st.closed = true;
        bot.close();
        claudeApi.close();
        sleepers.forEach((s) => s.done());
        await running;
        log.info('tg_stop', {});
    }

    return { close, state: st, running };
}

module.exports = { start, VERSION, TEXTS, LOG_FIELDS, REFUSED, QUEUE_RE, TOKEN_RE };

if (require.main === module) {
    const log = Log.make();
    process.on('uncaughtException', (e) => log.error('uncaught', { msg: String(e && (e.code || e.message) || e).slice(0, 60) }));
    process.on('unhandledRejection', (e) => log.error('unhandled', { msg: String(e && (e.code || e.message) || e).slice(0, 60) }));
    const b = start({ env: process.env });
    const stop = (sig) => { log.info('stop', { reason: sig }); b.close().then(() => process.exit(0)); };
    process.on('SIGTERM', () => stop('SIGTERM'));
    process.on('SIGINT', () => stop('SIGINT'));
}
