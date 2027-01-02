'use strict';
/**
 * logins.js - closing means closed (Receiver 0.50.0), a receiver module: what passwd.js --logout-all and a new password end beside the sessions of the site.
 *
 * The sessions end by themselves: owner.json has a new gen (session.js). Phones, cars and the chat have keys of their own, and their lists are in this
 * process's memory, so the command leaves a note and this carries it out:
 *
 *   data/auth/close.json { v: 1, at, cars }   written by password.js askClose() after owner.json; cars: also the keys of the cars
 *   data/auth/closing.json                    the same while it is being done: it goes only when all of it is on the disk, so a crash or a full disk
 *                                             in between only means that it is done again
 *
 * Done at once: every phone is off the list and so is a waiting code (app_web.js closeAll), the Telegram chat is unbound and told so, a waiting code there
 * goes (report_web.js closeChat), the window for pairing a car closes. The cars keep their keys unless he asked for that too: without its key a car's trips
 * stay in the car until he pairs it again. RECV_TOKENS are in .env and no business of this.
 *
 * Looked for before the first request is taken and every LOOK_MS then: as fast as a session notices a new gen.
 *
 * And the list of who is in on the site, for «Машины»: GET /ui/api/logins -> { message, logins: [{ ua, created, seen, me }] } (a coarse device, session.js
 * deviceLabel; no address, no id), POST /logins/others: every session but this one ends. The phones and the cars have lists of their own there.
 */
const fsp = require('fs').promises;
const path = require('path');
const Files = require('./files');
const H = require('./http');

const MSG = { others: 'Остальные входы закрыты.', othersfail: 'Входы закрыты, но на диск это не записалось: после перезапуска сервера они могут ожить. Освободите место и нажмите ещё раз.' };
const LOOK_MS = 2000, AGAIN_MS = 30000;

async function make(ctx) {
    const { cfg, keys, log } = ctx, dir = path.join(cfg.data, 'auth'), asked = path.join(dir, 'close.json'), doing = path.join(dir, 'closing.json');
    const mod = (name) => ctx.mods.find((m) => m.name === name) || null;
    let timer = null, running = null, stopped = false, left = null, again = -Infinity, said = '';

    const there = async (f) => { try { await fsp.lstat(f); return true; } catch (e) { if (e.code === 'ENOENT' || e.code === 'ENOTDIR') return false; throw e; } };

    /** What is to be done: [{ what, run, retry }]. run once in this process, then retry until one of them goes through: who came in since stays. */
    async function parts() {
        const v = await Files.readJson(doing), cars = !!v && v.cars === true, app = mod('app'), rep = mod('reports');
        return [
            app ? { what: 'phones', run: () => app.closeAll(), retry: () => app.saved() } : null,
            { what: 'cars', run: () => keys.closeAll(cars), retry: () => keys.save() },
            rep && rep.closeChat ? { what: 'chat', run: () => rep.closeChat(), retry: () => rep.closeChat() } : null
        ].filter(Boolean);
    }

    async function once() {
        if (!left) {
            if (!(await there(doing))) {
                if (!(await there(asked))) return;
                await fsp.rename(asked, doing);
            }
            left = await parts();
        } else if (Date.now() < again) return;
        again = Date.now() + AGAIN_MS;
        let why = null;
        for (const p of left.slice()) {
            const f = p.begun ? p.retry : p.run;
            p.begun = true;
            try { await f(); left = left.filter((x) => x !== p); } catch (e) { why = p.what + ' ' + String(e && e.code || 'error'); }
        }
        if (why) throw Object.assign(new Error(why), { code: why });
        await fsp.unlink(doing).catch((e) => { if (e.code !== 'ENOENT') throw e; });
        await Files.fsyncDir(dir);
        left = null;
        said = '';
        log.info('close_all', { result: 'ok' });
    }
    /** Never rejects. One that fails is said once and tried again. */
    function look() {
        if (!running) {
            running = once().catch((e) => {
                const why = String(e && e.code || 'error').slice(0, 60);
                if (why !== said) log.error('close_all', { result: 'error', reason: why });
                said = why;
            }).then(() => { running = null; });
        }
        return running;
    }

    const who = (req) => { const s = ctx.sessionOf(req); return s && s.rec; };
    const rows = (req) => ctx.auth.sessions.list(ctx.auth.owner.gen(), who(req));
    function list(req, res, url) {
        const m = url.searchParams.get('m');
        return H.sendJson(res, 200, { message: Object.prototype.hasOwnProperty.call(MSG, m) ? MSG[m] : null, logins: rows(req) });
    }
    async function others(req, res) {
        const rec = who(req);
        let n = 0, m = 'others';
        if (rec) { try { n = await ctx.auth.sessions.dropOthers(rec); } catch (e) { m = 'othersfail'; } }
        log.info('logout', { result: 'others', n });
        return H.redirect(res, '/cars?m=' + m);
    }

    return {
        name: 'logins',
        rows, MSG,
        page: (p) => (p === '/ui/api/logins' ? list : null),
        actions: { prefix: '/logins/', back: '/cars', names: ['others'], run: others },
        before: look,
        async start() {
            const next = () => { timer = setTimeout(() => look().then(() => { if (!stopped) next(); }), LOOK_MS); timer.unref(); };
            next();
        },
        async close() {
            stopped = true;
            clearTimeout(timer);
            if (running) await running;
        }
    };
}

module.exports = { make };
