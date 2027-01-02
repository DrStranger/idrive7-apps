'use strict';
/**
 * papers.js - the owner's photos of receipts and work orders in the bridge (server/PAPERS.md): takes them down, downloads them, has Claude
 * read them (tg/claude.js) and leaves what was read to the receiver (lib/report_papers.js), which files it and answers. A paper sent from the
 * phone app comes the other way: the receiver hands it over in in/up, and from its job on it is read like a photo. What he said there in his own
 * words (server/VOICE.md) comes that way too: talk().
 *
 *   const papers = Papers.make({ dir, now, sleep, log, bot, call, where, here, say, can, repliedTo, sent, prices, ready, closed, changed, set, api });
 *   await papers.load();
 *   papers.about(message)                    a photo, a file, or a text reply to a paper: ours to deal with
 *   await papers.take(message, update_id)    { say: words for the owner | null } once it is written down, null when it could not be
 *   papers.loop()                            downloads, asks, tells the failures; one job at a time, until closed()
 *   await papers.tidy()                      what is gone or old: the loop does it; without a loop (Telegram is off) the caller, no request
 *   papers.status()                          status.json's `papers`
 *   papers.free(share)                       dollars left of that share of the month's limit; papers.resting() why nothing may be asked, or null
 *   await papers.buy(usd, ask)               another question to Claude (tg/faults.js, o.idle) out of the same month's money: usd, the most it can cost, is
 *                                            on the disk before ask() goes; its { usd } replaces it. -> what ask() gave, or null: nothing was asked
 *
 * Files under dir (data/tg): out/papers.json { v, spent: { 'YYYYMM': dollars }, papers: [job, ...], lost? } and the pages out/papers/<n>-<i>.<ext>
 * are ours alone; in/papers.json { v, seen, gone, kept: [n of failed ones that lie in its papers/unread] } is the receiver's. A job: { n, u: [update_id], mg, at, note, re, of, k?, del?, up?, pages: [{ f, kind,
 * mid, name, size }], state: 'new' | 'read' | 'failed', tries, bills, next, why, told, knows?, result, model, usd, done }. lost: papers.json could
 * not be read at a start and was begun anew (the old one is papers.json.bad, .bad2, ...), and he is still to be told.
 *   - n only grows; `of`: the job a reply belongs to: a text corrects it (his words in `note`), a photo or a file is added to it (`pages`, named
 *     after that job and counted on: <of>-<i>.<ext>); `del`: he wrote «удали»;
 *   - why: what a new job waits for, or how it failed ('del': he took it back before it was read); told: the last of these that he was told;
 *     knows: all the reasons to wait that he was told of for this one: each is said once; mid: the number of our message that it could not be read, for his «удали»;
 *   - w: which bot and chat the numbers in `u` and `pages` are of, mw: that in `mid` (main.js where()): in any other chat the same number is another message;
 *   - fwd: the words in `note` came with a photo that he forwarded: they are its author's, not his.
 *
 * From the app (intake()): in/up/<id>.json { v, id, at, note, pages: [{ ext: 'jpg' | 'pdf', size }] } and the pages in/up/<id>-<i>.<jpg|pdf> are
 * the receiver's: here they are listed and read, never written, renamed or removed. A manifest becomes one job with `up`: the id, u: [] and
 * pages of f: null, mid: null, so no update and no reply is ever taken for it; one that cannot be used becomes a failed job ('file'), so the
 * receiver's row gets an end. A page is copied into out/papers when the job is read (fetchPage); the receiver removes the hand-over once the paper is
 * filed, or the job has failed and it has put the pages aside, and until then the job is not cut (tidy): a manifest without a job means «never taken». Such jobs are
 * read under the same limit of the month as the photos from the chat, and at most UP_MAX of them wait.
 *   - A manifest with `of` (the first job of a paper that is there) and `k` (which of its papers he was looking at) is a correction from the app:
 *     words (`note`, no pages) or pages to be added. It becomes a job with `of`, `k` and `up`, in the paper's own order with those from the chat.
 *     It works also when this side has forgotten the paper or has no pages of it any more: then Claude gets the former result and his words.
 *   - in/now.json { v, papers: [{ n, last, pages, note, list: [{ k, paper, typed: [field] }] }] } is the receiver's too: how the papers stand that he
 *     changed by hand in the app, or that a correction from there is under way for. It is the former result of a correction, unless a later one
 *     was read here that the receiver has not taken yet (last).
 *   - A manifest with `say` { text, at, tz, me, recent, cars, mine } is something said: a job with `say`, no pages and no `of`. His words stay in the manifest, which goes
 *     when the job is over: never in the job, a log or an error. Read: result, notes (one for each paper), line (the answer for him); failed: text (the words for its
 *     row); both: heard (what may be learnt, for the receiver: gone here once the manifest is), intervals ({ car, list }: service intervals that
 *     the receiver writes down; gone as heard is), day (his own), model.
 *   - A manifest with `of` and `said` (its v is 2: an older bridge refuses it): a correction of a record that was said. It is asked and paid like any other, but its words are gone from the job when
 *     that is over (`words`: there were some), and no text of the answer is taken unseen (say.js corrected).
 *   - In the chat nothing is said of a job from the app while it waits, nor when it was read, nor of a correction that failed: the app shows all
 *     that. Only a new paper that could not be read is told (tellFailed).
 * A papers.json that is there and that the disk does not give now is no broken one: nothing is taken, written or removed until it can be read (load()), and status.json says
 * `on: false`, so the phone keeps its papers.
 * The one exception to «taken once» is a list begun anew (load(): papers.json lost or not readable at a start): it knows no job, so every manifest that still
 * stands is taken again. None of the app's papers is lost that way; one whose lost job had been read already, and whose hand-over the receiver
 * had not removed yet (its next look, seconds; longer while it is down), is read and paid once more, within `bills` and the month.
 *
 * Nothing is lost, nothing is done twice: a job is on the disk before the offset of its update is saved, and known by its update_id. Nothing
 * is billed without a bound: `bills` (at most 3) and the price of a full answer in `spent` are on the disk BEFORE a request goes out and taken
 * back only by an answer that says it was not billed, so a crash can but count too much; and a month has its limit in dollars.
 * How long a job waits (later()): a try that cost nothing never ends it, the next one comes after 10 s, 30 s, ... an hour, then every hour, for
 * as long as it takes: what he sent goes by no clock. One whose answer was lost may be billed: again after 10 min, then an hour, and the third is the last. `tries` is counted before
 * a try too and held at the last wait by every try that comes back: only a crash in each of them brings it to TRIES, the end.
 * Never logged: the words, their length, the result, the money, a file's name, an upload's id.
 */
const fsp = require('fs').promises;
const path = require('path');
const crypto = require('crypto');
const IO = require('../lib/report_io');
const Bad = require('../lib/bad_files');
const Files = require('../lib/files');
const F = require('../lib/format');
const Paper = require('../lib/paper');
const Me = require('../lib/me');
const Terms = require('../lib/terms');
const Claude = require('./claude');
const Say = require('./say');
const Exif = require('./exif');

const MIN = 60000, HOUR = 60 * MIN, DAY = 24 * HOUR, MB = 1024 * 1024;
const TRIES = 8, BILLS = 3, N_MAX = 1e15;
const WAIT = [10000, 30000, 2 * MIN, 10 * MIN, 30 * MIN, HOUR];     // after a try that was not billed
const LOST = [10 * MIN, HOUR];          // after the first and the second whose answer never came, by `bills`
const ALBUM_MS = 3000;                  // an album comes as one message per picture
const PAGES = Paper.MAX.pages;
const IMG_MAX = 7 * MB, PDF_MAX = 15 * MB, ALL_MAX = 90 * MB;       // the API: 10 MB a picture and 128 MB a request, as base64
const SIDE_MAX = 8000;
const PDF_TOKENS = 60000;
const KEEP = 60, KEEP_MAX = 200;        // jobs; the second one for those the receiver has not taken yet
const FILES_DAYS = 60;                  // the pages of a job that the receiver has taken: it has its own copies
const SHOWN_DAYS = 8;                   // the words for him in a job of something said: the app shows them for a week at most
const FILE_MAX = 16 * MB;
const UP_RE = /^([0-9a-f]{32})\.json$/;                              // a paper from the app, handed over: in/up/<id>.json
const NOW_MAX = 4 * MB;                                             // in/now.json
const UP_FILE_MAX = 64 * 1024, UP_MAX = 20;                         // a manifest; the app's jobs that wait, of KEEP_MAX
const DEL_RE = /^[\s«"'„“(]*(удали|удалить|убери|delete)((\s*,)?\s+(это|его|фото|пожалуйста))*[\s.!»"'”“)]*$/i;      // no «чек»: one photo can hold several
const ALL = ['money', 'account', 'key', 'model', 'limit'];                // reasons that stop every job, not one alone
const TEXTS = {
    off: 'Читать чеки пока не умею: на сервере не задан ключ Claude. Как включить: README, раздел «Чеки по фото: ключ Claude по шагам»',
    many: 'Больше ' + PAGES + ' страниц за раз не читаю, остальные пришлите отдельно',
    full: 'Уже много фото ждут чтения, пока больше не беру. Пришлите позже',
    gone: 'Этого фото уже нет, пришлите его ещё раз',
    size: 'Слишком большой файл. Пришлите фото или PDF до ' + PDF_MAX / MB + ' МБ',
    type: 'Такой файл не читаю. Пришлите фото, JPEG, PNG или PDF',
    pixels: 'Слишком большая картинка, пришлите её как обычное фото',
    pages: 'Слишком длинный документ (больше ~15 страниц)',
    long: 'Слишком длинный документ',
    nothing: 'Не вижу здесь чека или документа',
    refused: 'Claude отказался это читать',
    file: 'Не смог прочитать этот файл. Пришлите фото почётче',
    answer: 'Так и не вышло прочитать. Пришлите фото ещё раз',
    tries: 'Так и не вышло прочитать. Пришлите фото ещё раз',
    fix: 'Поправку не вышло прочитать, напишите её ещё раз ответом на то же сообщение',
    add: 'Этот файл не вышло прочитать, документ остался как был',
    again: 'Другой файл к этому документу пришлите тоже ответом, иначе будет вторая запись',
    whole: 'В этом документе уже ' + PAGES + ' страниц, больше к нему не добавлю',
    lost: 'Список фото, которые ждали чтения, на сервере повреждён. Если я на какое-то не ответил, пришлите его ещё раз',
    busy: 'Claude сейчас не отвечает. Фото у меня, прочитаю, как только оживёт',
    telegram: 'Telegram сейчас не отдаёт файл. Попробую ещё, присылать заново не нужно',
    disk: 'Не могу прочитать файл на сервере. Попробую ещё',
    request: 'Claude не принял запрос сервера, дело, похоже, не в фото. Фото у меня, попробую ещё. Причину назовёт журнал сервера: README, раздел «Журнал сервера»',
    account: 'Claude не принимает запросы с этим ключом: дело в деньгах, лимите или настройках ключа. Фото у меня, попробую ещё',
    money: 'На счёте Claude кончились деньги или упёрлись в лимит. Фото у меня, прочитаю, когда счёт пополнится',
    key: 'Ключ Claude не подошёл. Фото у меня, прочитаю потом. Как исправить: README, раздел «Чеки по фото: ключ Claude по шагам»',
    model: 'Модель Claude недоступна этому ключу. Фото у меня, прочитаю потом',
    limit: 'Лимит на чтение документов в этом месяце исчерпан. Фото у меня, прочитаю в следующем месяце'
};
const isInt = (v) => typeof v === 'number' && Math.floor(v) === v;
const isNum = (v) => typeof v === 'number' && isFinite(v);
/** A request that is billed, or may be: answered, or gone out whole and never answered. */
const billed = (r) => r.status === 200 || (r.status === 0 && r.sent);

/** By the first bytes, never by the name: { ext, side } (the longer side in pixels by the headers, 0: not known), or null for any other file. */
async function looksLike(file) {
    const fh = await fsp.open(file, 'r');
    try {
        const at = async (pos, n) => { const b = Buffer.alloc(n); await fh.read(b, 0, n, pos); return b; };          // zeroes past the end
        const h = await at(0, 32), s = h.toString('latin1');
        if (s.startsWith('%PDF-')) return { ext: 'pdf', side: 0 };
        if (s.startsWith('\x89PNG\r\n\x1a\n')) return { ext: 'png', side: Math.max(h.readUInt32BE(16), h.readUInt32BE(20)) };
        if (/^GIF8[79]a/.test(s)) return { ext: 'gif', side: Math.max(h.readUInt16LE(6), h.readUInt16LE(8)) };
        if (s.slice(0, 4) === 'RIFF' && s.slice(8, 12) === 'WEBP') {
            const kind = s.slice(12, 16), bits = h.readUInt32LE(21);
            return { ext: 'webp', side: kind === 'VP8X' ? 1 + Math.max(h.readUIntLE(24, 3), h.readUIntLE(27, 3))
                : kind === 'VP8L' ? 1 + Math.max(bits & 0x3fff, (bits >>> 14) & 0x3fff)
                    : Math.max(h.readUInt16LE(26) & 0x3fff, h.readUInt16LE(28) & 0x3fff) };
        }
        if (!s.startsWith('\xff\xd8\xff')) return null;
        for (let i = 0, pos = 2; i < 500; i++) {                       // a JPEG's segments up to its frame header
            const b = await at(pos, 9), t = b[1];
            if (b[0] !== 0xff || t === 0xd9 || t === 0xda) break;
            if (t >= 0xc0 && t <= 0xcf && t !== 0xc4 && t !== 0xc8 && t !== 0xcc) return { ext: 'jpg', side: Math.max(b.readUInt16BE(5), b.readUInt16BE(7)) };
            pos += t === 0xff ? 1 : t === 0x01 || (t >= 0xd0 && t <= 0xd7) ? 2 : 2 + b.readUInt16BE(2);
        }
        return { ext: 'jpg', side: 0 };
    } finally { await fh.close().catch(() => {}); }
}

/** The cars and the intervals of his own out of a manifest, looked at again; null: a receiver from before the intervals. */
const carsOf = (v) => (!Array.isArray(v) ? null : v.slice(0, 20).filter((x) => x && typeof x === 'object' && typeof x.car === 'string' && F.CAR_RE.test(x.car))
    .map((x) => ({ car: x.car, here: x.here === true, names: (Array.isArray(x.names) ? x.names : []).filter((s) => typeof s === 'string').slice(0, 6).map((s) => s.slice(0, 40)) })));
const mineOf = (v) => { const rows = (l) => (Array.isArray(l) ? Terms.IDS.filter((r) => l.indexOf(r) >= 0) : []); return { all: rows(v && v.all), last: rows(v && v.last) }; };

function make(o) {
    const { now, sleep, log, set, api } = o;
    const out = path.join(o.dir, 'out'), tmp = path.join(o.dir, 'tmp-n'), inDir = path.join(o.dir, 'in'), folder = path.join(out, 'papers');
    const upDir = path.join(inDir, 'up');
    const main = path.join(out, 'papers.json'), broken = async () => (await Bad.list(out, ['papers.json']).catch(() => [])).length > 0;
    let jobs = [], spent = {}, seen = 0, gone = new Set(), safe = new Set();
    let rest = set.key && !set.keyOk ? { why: 'key', until: Infinity } : { why: null, until: 0 };        // until a restart at the longest
    let busy = null, dirty = false, tellAt = 0, refused = null, lost = false;
    let loaded = false, loading = null;     // out/papers.json was read, or there is none: until then nothing is taken, written or removed
    let held = null;                        // { m, usd }: what `spent` holds for the request on its way: no money of the month's yet
    const wiped = new Set();                // the papers he deleted that are out of the broken list too
    const unsaved = new Set();              // jobs not on the disk yet: nobody may start them

    /* ---------------- the file ---------------- */

    let tail = Promise.resolve();
    /** One write at a time, each of what is true when its turn comes. -> written */
    function save() {
        tail = tail.then(async () => {
            if (!loaded) return false;                                    // the list on the disk is not known yet: it is never written over
            dirty = false;
            try { await IO.writeJson(main, Object.assign({ v: 1, spent, papers: jobs }, lost ? { lost } : {}), tmp); return true; } catch (e) {
                dirty = true;
                log.warn('tg_file', { name: 'papers.json', reason: e.code || 'error' });
                return false;
            }
        });
        return tail;
    }

    /** The list, once. -> false: it is there and the disk does not give it now (no broken one: it is left as it is, and read at the next look) */
    function load() {
        if (loaded) return Promise.resolve(true);
        if (!loading) loading = begin().then(() => loaded).finally(() => { loading = null; });
        return loading;
    }

    async function begin() {
        const got = await IO.readJsonEx(main, FILE_MAX), f = got.value, why = got.why || (f && Array.isArray(f.papers) ? null : 'broken');
        if (/^(E[A-Z0-9]+|error)$/.test(why || '')) { log.warn('tg_file', { name: 'papers.json', reason: why }); return; }
        loaded = true;
        if (why === 'missing' && !(await broken())) return;
        if (why) {
            // not taken for an empty one: the last broken list is kept beside, with its pages (tidy), he is told (loop), and the month's money is
            // in status.json too. Missing with a broken one there: it broke, and the new one could not be written
            log.warn('tg_file', { name: 'papers.json', reason: why });
            if (why !== 'missing') await IO.putAside(main).catch(() => {});
            const s = await IO.readJson(path.join(out, 'status.json')), p = s && s.papers;
            if (p && isNum(p.month_usd) && p.month_usd > 0 && isNum(s.at) && s.at > 0 && s.at <= now() + DAY) spent[month(s.at)] = p.month_usd;
            lost = true;
            await save();
            return;
        }
        lost = f.lost === true;
        if (f.spent && typeof f.spent === 'object') Object.keys(f.spent).forEach((k) => { if (/^\d{6}$/.test(k) && isNum(f.spent[k]) && f.spent[k] > 0) spent[k] = f.spent[k]; });
        jobs = f.papers.filter((j) => j && isInt(j.n) && Array.isArray(j.u) && Array.isArray(j.pages));
    }

    const byN = (n) => jobs.find((j) => j.n === n);
    /** The jobs of one paper: the photo's own and the corrections, by the photo's n. */
    const paperOf = (j) => j.of || j.n;
    /** Something of this paper was read. */
    const stands = (n) => jobs.some((x) => x.state === 'read' && !x.del && paperOf(x) === n);
    /** How many pages it has, with those on their way. */
    const pagesIn = (n) => jobs.filter((x) => paperOf(x) === n && (x.n === n || x.state !== 'failed')).reduce((a, x) => a + x.pages.length, 0);
    /** The jobs whose pages are read for this one, in the order of the pages: the first photo's, what was added to it since and read, its own. */
    const leavesOf = (j) => jobs.filter((x) => x.pages.length && (x === j || (!!j.of && (x.n === j.of || (x.of === j.of && x.n < j.n && x.state === 'read')))));
    /** He wrote «удали» after it, or deleted the paper on the site or in the app. */
    const dropped = (j) => (!j.del && gone.has(paperOf(j))) || jobs.some((x) => x.del && x.of === paperOf(j) && x.n > j.n);
    const month = (t) => new Date(t).toISOString().slice(0, 7).replace('-', '');
    /** Dollars of this month so far. */
    const used = () => { const m = month(now()); return Math.max(0, (spent[m] || 0) - (held && held.m === m ? held.usd : 0)); };
    /** Why nothing may be asked now, or null. */
    const resting = () => (!set.key ? 'no_key' : now() < rest.until ? rest.why : used() >= set.usd ? 'limit' : null);

    const free = (share) => Math.max(0, set.usd * share - used());
    async function buy(usd, ask) {
        if (!loaded) return null;                                         // what the month has cost is not known
        const m = month(now()), before = spent[m] || 0;
        const pay = (x) => { spent[m] = before + x; if (!spent[m]) delete spent[m]; };
        held = { m, usd };
        pay(usd);
        if (!(await save())) { pay(0); held = null; return null; }
        const r = await ask();
        if (o.closed()) return null;                                      // counted already
        held = null;
        pay(r.usd);
        await save();
        return r;
    }

    function status() {
        const m = month(now()), why = resting();
        return {
            on: !!set.key && loaded, why: why === 'account' ? 'money' : why,       // the receiver has words for money only
            month_usd: Math.round(used() * 10000) / 10000, limit_usd: set.usd,
            month_n: jobs.filter((j) => j.state === 'read' && !j.del && month(j.done) === m).length,
            say: true                                                     // this bridge takes what is said: the receiver hands it to no older one
        };
    }

    /* ---------------- taking them down ---------------- */

    /** The file of a message: { f, kind, mid, size } or null. Telegram gives a photo in several sizes. */
    function fileOf(m) {
        const d = m.document, mid = isInt(m.message_id) ? m.message_id : null;
        const p = Array.isArray(m.photo) ? m.photo.filter((x) => x && typeof x.file_id === 'string' && !(x.file_size > IMG_MAX))
            .sort((a, b) => (b.width * b.height || 0) - (a.width * a.height || 0))[0] : null;
        if (p) return { f: p.file_id, kind: 'photo', mid, name: null, size: null };
        return d && typeof d.file_id === 'string' ? { f: d.file_id, kind: 'doc', mid, name: null, size: isInt(d.file_size) ? d.file_size : null } : null;
    }

    /** The first job of the paper that a message replies to: our message about it, or his own photo; null: neither. del: also our message that it could not be read. */
    function paperAt(m, del) {
        const mid = m.reply_to_message && m.reply_to_message.message_id;
        if (!isInt(mid)) return null;
        const x = o.sent().filter((s) => s.mid === mid && o.here(s.w)).pop(), id = x && /^paper-(\d{1,15})$/.exec(x.id);
        const own = id ? null : jobs.find((j) => (o.here(j.w) && j.pages.some((p) => p.mid === mid)) || (del && j.mid === mid && o.here(j.mw)));
        if (!id && !own) return null;
        const j = own || byN(Number(id[1]));
        return j ? paperOf(j) : Number(id[1]);
    }
    const rootOf = (m) => (typeof m.text !== 'string' || /^\s*\//.test(m.text) ? null : paperAt(m, DEL_RE.test(m.text.trim())));

    /**
     * The paper that a photo or a file sent as a reply is added to. null: it begins one of its own, as any other; so does one whose paper he
     * deleted, or of which nothing could be read, or whose pages are gone here.
     */
    function homeOf(m) {
        const n = paperAt(m), root = n === null ? null : byN(n);
        return root && !dropped(root) && (root.state === 'new' || (stands(n) && root.pages.some((p) => p.name))) ? n : null;
    }

    /** Ours to deal with. With Claude off a reply is a correction no more, only «удали» still works. */
    const about = (m) => !!m && (!!fileOf(m) || (rootOf(m) !== null && (!!set.key || DEL_RE.test(m.text.trim()))));

    /** A new job on the disk. -> { say: null }, or null when it could not be written */
    async function add(m, u, fields, over) {
        const used = new Set(o.prices().map((p) => p.n));
        let n = Math.max(jobs.reduce((a, j) => Math.max(a, j.n), Math.max(seen, over || 0)) + 1, now());
        while (used.has(n)) n++;
        const j = Object.assign({
            n, u: [u], mg: null, at: isInt(m.date) && m.date > 0 ? Math.min(now(), m.date * 1000) : now(), note: null, re: null, of: null, pages: [],
            state: 'new', tries: 0, bills: 0, next: 0, why: null, told: null, result: null, model: null, usd: 0, done: null
        }, u === null ? {} : { w: o.where() }, fields);
        jobs.push(j);
        unsaved.add(j);
        const ok = await save();
        unsaved.delete(j);
        if (!ok) jobs = jobs.filter((x) => x !== j);
        return ok ? { say: null } : null;
    }

    /** Those that wait, and those that were read and are not among his papers yet. */
    /** One from the chat that could not be read, and the receiver has not said that it keeps it: his photo and his words are nowhere else. */
    const only = (j) => j.state === 'failed' && !j.up && !j.say && !j.del && !safe.has(j.n) && (!!j.note || j.pages.some((p) => p.name));
    const many = () => jobs.filter((j) => j.state === 'new' || (j.state === 'read' && j.n > seen) || only(j)).length >= KEEP_MAX;

    async function take(m, u) {
        if (!(await load())) return null;
        if (jobs.some((j) => o.here(j.w) && j.u.indexOf(u) >= 0)) return { say: null };                 // Telegram gives it again: we died before its offset was saved
        const file = fileOf(m), waiting = jobs.filter((j) => j.state === 'new');
        if (!file) {
            const of = rootOf(m), root = byN(of), words = Paper.line(m.text, 500);
            if (DEL_RE.test(m.text.trim())) return add(m, u, { of, del: true, state: 'read', done: now() });
            if (!root || dropped(root) || (root.state !== 'new' && !root.pages.some((p) => p.name))) return { say: TEXTS.gone };
            if (many()) return { say: TEXTS.full };
            return words ? add(m, u, { of, note: words }) : { say: null };
        }
        const mg = typeof m.media_group_id === 'string' && /^[A-Za-z0-9_-]{1,64}$/.test(m.media_group_id) ? m.media_group_id : null;
        /** Said once an album, not once a picture. */
        const once = (text) => { const k = mg && mg + text, r = { say: k && k === refused ? null : text }; refused = k; return r; };
        if (!set.key) return once(TEXTS.off);
        if (file.size > PDF_MAX) return once(TEXTS.size);
        const note = Paper.line(m.caption, 500), fwd = note !== null && ['forward_origin', 'forward_date', 'forward_from', 'forward_from_chat', 'forward_sender_name'].some((k) => !!m[k]);
        const j = mg && waiting.find((x) => x.mg === mg && o.here(x.w) && !x.tries && x !== busy && !unsaved.has(x));
        if (j) {
            if (pagesIn(paperOf(j)) >= PAGES) return once(j.of ? TEXTS.whole : TEXTS.many);
            const was = { u: j.u, pages: j.pages, note: j.note, next: j.next, fwd: j.fwd };
            Object.assign(j, { u: j.u.concat(u), pages: j.pages.concat(file), note: note && j.note ? Paper.line(j.note + ' ' + note, 500) : j.note || note, next: now() + ALBUM_MS }, fwd ? { fwd } : {});
            if (await save()) return { say: null };
            Object.assign(j, was);
            return null;
        }
        if (many()) return once(TEXTS.full);
        const re = o.repliedTo(m), of = homeOf(m);
        if (of !== null && pagesIn(of) >= PAGES) return once(TEXTS.whole);
        return add(m, u, Object.assign({ mg, note, of, re: of === null && re && re !== o.noRefuel ? re : null, pages: [file], next: mg ? now() + ALBUM_MS : 0 }, fwd ? { fwd } : {}));
    }

    /* ---------------- from the app ---------------- */

    /** The ids of the manifests in in/up, by name; null: it cannot be listed now, or is no plain folder (none at all: no manifests). */
    async function manifests() {
        try {
            if (!(await IO.realDir(inDir)) && await IO.has(o.dir, 'in')) return null;
            return (await IO.listFiles(upDir, UP_RE)).map((name) => name.slice(0, 32));
        } catch (e) { return null; }
    }

    /** What a manifest says, as a job's fields; null when it is not one of ours. */
    function fieldsOf(f, up) {
        if (!f || typeof f !== 'object' || f.v !== (f.said === true ? 2 : 1) || f.id !== up || !isNum(f.at) || !(f.at > 0) || !Array.isArray(f.pages) || f.pages.length > PAGES) return null;
        // words or pages for a paper that is there
        const of = f.of === undefined ? null : f.of, note = Paper.line(f.note, 500);
        // something said: the words are looked at when it is read, and are never copied from here
        if (f.say !== undefined) return of === null && !f.pages.length && f.say && typeof f.say === 'object' ? { u: [], up, at: Math.min(now(), f.at), note: null, say: true, pages: [] } : null;
        if (of !== null && !(Number.isSafeInteger(of) && of > 0 && of < N_MAX && isInt(f.k) && f.k >= 1 && f.k <= 99)) return null;
        if (!f.pages.length && (of === null || note === null)) return null;
        const fine = (p) => !!p && typeof p === 'object' && (p.ext === 'jpg' || p.ext === 'pdf') && isInt(p.size) && p.size >= 1 && p.size <= (p.ext === 'jpg' ? IMG_MAX : PDF_MAX);
        if (!f.pages.every(fine) || (f.pages.length > 1 && f.pages.some((p) => p.ext === 'pdf'))) return null;
        return Object.assign(of === null ? {} : { of, k: f.k }, of !== null && f.said === true ? { said: true } : {}, {
            u: [], up, at: Math.min(now(), f.at), note,
            pages: f.pages.map((p) => ({ f: null, kind: p.ext === 'jpg' ? 'photo' : 'doc', mid: null, name: null, size: p.size }))
        });
    }

    /**
     * A job for every manifest that has none yet. Not without a key (the receiver takes no upload then), not past what may wait: the manifest
     * stays where it is and is looked at in the next pass, as one that cannot be read now, or a job that could not be written.
     */
    async function intake() {
        if (!set.key) return;
        for (const up of await manifests() || []) {
            if (jobs.some((j) => j.up === up)) continue;
            const waiting = jobs.filter((j) => j.state === 'new');
            if (many() || waiting.filter((j) => j.up).length >= UP_MAX) return;
            const got = await IO.readJsonEx(path.join(upDir, up + '.json'), UP_FILE_MAX);
            if (got.why && got.why !== 'broken' && got.why !== 'too_big') continue;
            const fields = got.why ? null : fieldsOf(got.value, up);
            // (n only grows: never at or under the job that it corrects, should this side have forgotten that one)
            if (!(await add({}, null, fields || { u: [], up, state: 'failed', why: 'file', done: now() }, fields && fields.of))) return;
            if (!fields) logJob(jobs.find((j) => j.up === up), 'failed', 'file');
        }
    }

    /**
     * What was said, out of its manifest for this one try, every field looked at again: { text, at, tz, me, recent }; { fail } when it is not there or cannot
     * be used, { wait: true }: the disk's trouble. (at is held against the moment of the hand-over: the job may have waited for days since)
     */
    async function wordsOf(j) {
        if (!(await IO.realDir(inDir)) || !(await IO.realDir(upDir))) return { wait: true };
        const got = await IO.readJsonEx(path.join(upDir, j.up + '.json'), UP_FILE_MAX), f = got.value;
        if (got.why && ['missing', 'link', 'not_file', 'too_big', 'broken'].indexOf(got.why) < 0) return { wait: true };
        const x = !got.why && f && typeof f === 'object' && f.id === j.up && f.say && typeof f.say === 'object' ? f.say : null;
        const s = x && Me.sayOf({ id: j.up, text: x.text, at: x.at, tz: x.tz }, j.at).say;
        return s ? { text: s.text, at: s.at, tz: s.tz, me: Me.clean(x.me, now()), recent: x.recent, cars: carsOf(x.cars), mine: mineOf(x.mine) } : { fail: got.why ? 'gone' : 'file' };
    }

    /**
     * A page of the app's paper out of in/up into our tmp file, as a download leaves it. Not there, or not the one the manifest tells of: it
     * will not come back. Anything else is the disk's trouble. -> { bytes } | { fail } | { wait, why }
     */
    async function copyPage(j, i, file) {
        const p = j.pages[i], pic = p.kind === 'photo';
        if (!(await IO.realDir(inDir)) || !(await IO.realDir(upDir))) return { wait: 0, why: 'disk' };
        const r = await IO.readFileEx(path.join(upDir, j.up + '-' + (i + 1) + (pic ? '.jpg' : '.pdf')), pic ? IMG_MAX : PDF_MAX);
        if (['missing', 'link', 'not_file', 'too_big'].indexOf(r.why) >= 0 || (!r.why && r.buf.length !== p.size)) return { fail: 'gone' };
        if (r.why) return { wait: 0, why: 'disk' };
        let fh = null, ok = false;
        try {
            fh = await fsp.open(file, 'wx', 0o600);
            await fh.writeFile(r.buf);
            await fh.sync();
            ok = true;
        } catch (e) { ok = false; }
        if (fh) await fh.close().catch(() => {});
        if (!ok) await fsp.unlink(file).catch(() => {});
        return ok ? { bytes: r.buf.length } : { wait: 0, why: 'disk' };
    }

    /** What the receiver says was deleted, how far it has come, and which of the failed ones from the chat lie there until he deletes them. */
    async function heed() {
        const f = (await IO.realDir(inDir)) ? await IO.readJson(path.join(inDir, 'papers.json')) : null;
        if (f && isInt(f.seen) && f.seen > 0) seen = f.seen;
        if (f && Array.isArray(f.gone)) gone = new Set(f.gone);
        if (f) safe = new Set(Array.isArray(f.kept) ? f.kept : []);
    }

    /** How a paper stands at the receiver (in/now.json), every field looked at again: { last, pages, note, all: the k of each, ks, list, typed: of those that can be used } or null. */
    async function standing(n) {
        const f = (await IO.realDir(inDir)) ? await IO.readJson(path.join(inDir, 'now.json'), NOW_MAX) : null;
        const x = f && f.v === 1 && Array.isArray(f.papers) ? f.papers.find((y) => y && y.n === n && Array.isArray(y.list)) : null;
        if (!x) return null;
        const list = x.list.slice(0, Paper.MAX.papers).map((y) => ({ k: y && y.k, paper: Paper.again(y && y.paper, now()), typed: y && Array.isArray(y.typed) ? y.typed.filter((k) => Object.keys(Paper.FIELD).some((a) => Paper.FIELD[a] === k)) : [] }))
            .filter((y) => y.paper);
        return list.length ? { last: isNum(x.last) ? x.last : 0, pages: isInt(x.pages) && x.pages >= 0 && x.pages <= 99 ? x.pages : 0, note: Paper.line(x.note, 500), fwd: x.fwd === true, all: x.list.map((y) => y && y.k), ks: list.map((y) => y.k), list: list.map((y) => y.paper), typed: list.map((y) => y.typed) } : null;
    }

    /* ---------------- the pages ---------------- */

    /** The place where it was taken goes out of a picture before anybody has it: one that came as a file still holds it. */
    async function noPlace(file) {
        const b = await fsp.readFile(file);
        if (!Exif.scrub(b)) return;
        const fh = await fsp.open(file, 'r+');
        try { await fh.writeFile(b); await fh.sync(); } finally { await fh.close().catch(() => {}); }
    }

    /** One page into out/papers, the paper's page `no`. -> null, or { fail: code } | { wait: seconds, why? } (Telegram's trouble, or the disk's (why): again later) */
    async function fetchPage(j, i, no) {
        const p = j.pages[i];
        const file = path.join(tmp, process.pid + '.' + Date.now() + '.' + crypto.randomBytes(4).toString('hex') + '.tmp');       // clearTmp knows it
        let d;
        if (j.up) {
            d = await copyPage(j, i, file);
            if (!d.bytes) return d;
        } else {
            const r = await o.call('getFile', { file_id: p.f }, 30000);
            if (!r.ok) return r.status === 400 || r.status === 404 ? { fail: 'file' } : { wait: r.retryAfter || 0 };
            d = await o.bot.download(r.json && r.json.result && r.json.result.file_path, file, p.kind === 'photo' ? IMG_MAX : PDF_MAX, 2 * MIN);
            if (!d.ok) return d.net === 'too_big' ? { fail: 'size' } : d.net === 'bad_path' ? { fail: 'file' } : { wait: 0 };
        }
        try {
            const is = await looksLike(file);
            if (!is) return { fail: 'type' };
            if (is.ext !== 'pdf' && (d.bytes > IMG_MAX || is.side > SIDE_MAX)) return { fail: 'pixels' };
            if (is.ext !== 'pdf') await noPlace(file);
            const name = paperOf(j) + '-' + no + '.' + is.ext;
            await IO.ensureDir(folder);
            await fsp.rename(file, path.join(folder, name));
            await Files.fsyncDir(folder);
            Object.assign(p, { name, size: d.bytes });
            return null;
        } catch (e) {
            // a folder that takes nothing, a full disk: no fault of the page's, and no crash: again later, for as long as it takes
            if (!e || !/^(E[A-Z0-9]+|unsafe_dir)$/.test(e.code || '')) throw e;
            log.warn('tg_file', { name: 'papers', reason: e.code });
            return { wait: 0, why: 'disk' };
        } finally { await fsp.unlink(file).catch(() => {}); }            // renamed: there is none
    }

    /**
     * The pages of a job on the disk, downloaded when missing. here: standing() of the paper. -> { list: [{ file, size, ext, no }], lost } | { fail } | { wait }
     * lost: a correction from the app whose paper has earlier pages that are not here any more: it goes on without them.
     */
    async function pagesOf(j, here) {
        const list = [], fromApp = !!j.up && !!j.of, had = fromApp && here ? here.pages : 0, top = here ? here.pages : 0;       // top: the highest number that the receiver knows
        let lost = 0;
        for (const x of leavesOf(j)) {
            for (let i = 0; i < x.pages.length; i++) {
                const p = x.pages[i], size = () => (p.name ? fsp.lstat(path.join(folder, p.name)).then((s) => (s.isFile() ? s.size : 0), () => 0) : 0);
                if (!(await size())) {
                    if (fromApp && x !== j) { lost++; continue; }
                    const bad = await fetchPage(x, i, Math.max(list.length, list.reduce((a, y) => Math.max(a, y.no), top)) + 1);
                    if (bad) return bad;
                }
                list.push({ file: path.join(folder, p.name), size: await size(), ext: p.name.split('.').pop(), no: Number(/-(\d+)\./.exec(p.name)[1]), own: x === j });
            }
        }
        if (fromApp && list.filter((p) => !p.own).length < had) lost++;
        return list.reduce((a, p) => a + p.size, 0) > ALL_MAX ? { fail: 'long' } : { list, lost: lost > 0 };
    }

    /* ---------------- one job ---------------- */

    /** What the log says of a job: never its words, its result or its cost. r: the answer it is about. */
    function logJob(j, result, why, r) {
        const x = r || {};
        log.info('tg_paper', { kind: j.say ? 'say' : j.of ? (j.pages.length ? 'add' : 'fix') : j.up ? 'app' : 'photo', result, why, status: x.status, type: x.type, code: x.code || x.about || x.net, req: x.req, ms: x.ms, pages: j.pages.length, tries: j.tries });
    }

    async function end(j, fields, r) {
        Object.assign(j, { why: null, done: now() }, dropped(j) ? { state: 'failed', why: 'del' } : fields);
        if (j.why) j.told = j.why === 'del' ? 'del' : null;
        // his words about a record that was said are kept no longer than the job needs them
        if (j.said && j.note !== null) Object.assign(j, { note: null, words: true });
        logJob(j, j.state, j.why, r);
        await save();
    }
    /** Something said has no words of ours to choose from in the chat: they are in its job. */
    const fail = async (j, why, r) => end(j, Object.assign({ state: 'failed', why }, j.say ? { text: Say.failed(why, (await wordsOf(j)).me || Me.clean(null, now())).text } : {}), r);

    /**
     * Again after a while, longer each time and at least as long as we are asked to wait. paid: this try may be billed; the last of BILLS ends the
     * job. One that cost nothing never does: loop() ends the wait by its days.
     */
    async function later(j, why, r, seconds, paid) {
        if (j.bills >= BILLS) return fail(j, 'tries', r);
        j.tries = Math.min(j.tries, WAIT.length);                         // it came back: no crash
        const ms = Math.max(paid ? LOST[j.bills - 1] : WAIT[j.tries - 1], Math.min(DAY, (seconds || 0) * 1000));
        Object.assign(j, { why, next: now() + ms });
        logJob(j, 'again', why, r);
        await save();
        if (ms > MIN) await tellWaiting(j, why);
    }

    /** The API said no, or nothing. counted: it was count_tokens that said it. */
    async function trouble(j, r0, q, counted) {
        const good = (c) => c.status === 200 && c.json && isNum(c.json.input_tokens);
        let r = r0, v = Claude.verdict(r);
        if (v === 'body' && j.say) v = 'request';                        // (there is no file, and every request of this kind is alike)
        else if (v === 'body') {
            // the file, or something of ours around it that the API does not take (the schema, a beta)? Counting is free: it takes the same file
            // without the rest, then a few words alone. When even those are refused it is the account or the key
            if (!counted) r = await api.count(q);
            v = good(r) ? 'request' : Claude.verdict(r);
            if (v === 'body') {
                r = await api.probe();
                v = good(r) ? 'file' : Claude.verdict(r) === 'body' ? 'account' : Claude.verdict(r);
            }
            if (v === 'request' || v === 'account' || v === 'file') r = r0;          // the log says what the first one said
        }
        if (o.closed()) return null;
        if (v === 'file') return fail(j, 'file', r);
        if (v === 'other') return fail(j, 'answer', r);
        if (v === 'again') return later(j, 'busy', r, r.retryAfter, !counted && billed(r0));
        if (v === 'request') return later(j, v, r, HOUR / 1000);          // this one alone: the others may be fine
        rest = { why: v, until: now() + HOUR };                          // money, account, key, model: for every job, and no try of this one
        j.tries--;
        j.why = v;
        logJob(j, 'rest', v, r);
        await save();
        return tellWaiting(j, v);
    }

    /** The answer broke its form: once more, at once. */
    function again(j, r) {
        if (j.why === 'json' || j.bills >= BILLS) return fail(j, 'answer', r);
        Object.assign(j, { why: 'json', next: now() });
        logJob(j, 'again', 'json', r);
        return save();
    }
    const modelOf = (m) => (typeof m.model === 'string' && /^claude-[a-z0-9.-]{1,60}$/.test(m.model) ? m.model : set.model);

    async function answered(j, m, r, q) {
        if (m.stop_reason === 'schema_enforcement_failed') return again(j, r);
        if (m.stop_reason === 'refusal') return fail(j, 'refused', r);
        if (m.stop_reason === 'max_tokens' || m.stop_reason === 'model_context_window_exceeded') return fail(j, 'long', r);
        if (m.stop_reason !== 'end_turn') return fail(j, 'answer', r);
        const got = Claude.papersOf(m, now());
        if (!got) return again(j, r);
        if (!got.papers.length) return fail(j, 'nothing', r);
        return end(j, { state: 'read', result: j.said ? Say.corrected(got.papers, q.former, j.note, q.pages.length > 0) : got.papers, model: modelOf(m) }, r);
    }

    /** How the paper stands, for a correction: { former, typed, entry }: as the receiver has it with what he typed, or what was read here since. */
    function formerOf(j, here) {
        const x = jobs.filter((k) => k.n < j.n && (k.n === j.of || k.of === j.of) && k.state === 'read' && k.result).pop();
        if (here && (!x || here.last >= x.n)) return { former: here.list, typed: here.typed, entry: here.ks.indexOf(j.k) + 1 || null };
        // (the bridge's own list may be one of an older version)
        return { former: x ? x.result.map((p) => Paper.again(p, now())).filter(Boolean) : null, typed: null, entry: null };
    }

    /** Nothing was read of the paper that these pages were to be added to: they are one of their own, and what he wrote to them goes along. */
    function alone(j) {
        const was = j.of;
        jobs.forEach((x) => { if (x.of === was && x.n > j.n && x.state === 'new') x.of = j.n; });
        j.of = null;
    }

    /** He deleted the paper that these words or pages from the app are for, and others of its photo are left: they are about none of those. */
    const lonely = (j, here) => !!j.up && !!here && here.all.indexOf(j.k) < 0;

    /**
     * The request that is billed. From now on it counts as usd dollars (a full answer), in the month it is asked in; what comes back puts its own price
     * there, or none. -> the answer; null: it was not asked (the disk), or we are closing: counted already, it is asked again after the start.
     */
    async function asked(j, usd, ask) {
        const m = month(now()), before = spent[m] || 0, usd0 = j.usd;
        const pay = (x) => { j.usd = usd0 + x; spent[m] = before + x; if (!spent[m]) delete spent[m]; };
        held = { m, usd };
        j.bills++;
        pay(usd);
        if (!(await save())) { j.bills--; j.tries--; pay(0); held = null; await sleep(MIN); return null; }
        const r = await ask();
        if (o.closed()) return null;
        held = null;
        if (!billed(r)) { j.bills--; pay(0); } else {
            if (Claude.verdict(r) === 'answer') pay(Claude.cost(r.json));
            Object.keys(spent).sort().slice(0, -12).forEach((k) => { delete spent[k]; });
        }
        return r;
    }

    /** Something said: no pages, no earlier reading, and his words only here. */
    async function talk(j) {
        if (j.tries >= TRIES || j.bills >= BILLS) return fail(j, 'tries');
        j.tries++;
        if (!(await save())) { j.tries--; return sleep(MIN); }
        const w = await wordsOf(j);
        if (o.closed()) return null;
        if (w.fail) return fail(j, w.fail);
        if (w.wait) return later(j, 'disk');
        // (what he said just before may not be learnt over there yet: with it «Запомнил» is true here too)
        const me = jobs.reduce((a, x) => (x.say && x.heard ? Me.learn(a, x.heard, { now: now(), day: x.day, id: x.up }).state : a), w.me);
        const q = { text: w.text, at: w.at, tz: w.tz, me, currency: Say.usual(me, set.currency, w.recent), cars: w.cars, mine: w.mine };
        const r = await asked(j, Say.lost(set.model), () => Say.ask(api, q));
        if (!r) return null;
        if (Claude.verdict(r) !== 'answer') return trouble(j, r, null, false);
        const x = Say.answered(r.json, q, now()), day = Say.localOf(q.at, q.tz).day;
        if (x.again) return again(j, r);
        const more = Object.assign({ heard: x.heard, day }, x.intervals ? { intervals: x.intervals } : {});
        return end(j, Object.assign(x.state === 'read' ? { state: 'read', result: x.papers, notes: x.notes, line: x.line, model: modelOf(r.json) } : { state: 'failed', why: x.why, text: x.text }, more), r);
    }

    async function work(j) {
        await heed();
        if (dropped(j)) return fail(j, 'del');
        if (j.say) return talk(j);
        if (j.of && j.pages.length && !j.up && !stands(j.of)) alone(j);
        const root = j.of ? byN(j.of) : j, here = j.of ? await standing(j.of) : null;
        if (lonely(j, here)) return fail(j, 'del');
        const was = j.of ? formerOf(j, here) : { former: null, typed: null, entry: null };
        if (!root && !(j.up && here)) return fail(j, 'gone');
        if (j.up && j.of && !was.former) return fail(j, 'gone');
        if (j.tries >= TRIES || j.bills >= BILLS) return fail(j, 'tries');
        j.tries++;
        if (!(await save())) { j.tries--; return sleep(MIN); }
        const got = await pagesOf(j, here);
        if (o.closed()) return null;
        if (got.fail) return fail(j, got.fail);
        if (!got.list) return later(j, got.why || 'telegram', null, got.wait);
        const q = { pages: got.list, note: (root || here).note, fwd: (root || here).fwd === true, fix: j.of ? j.note : null, fixFwd: j.fwd === true, former: was.former, typed: was.typed, entry: was.entry, added: j.of ? j.pages.length : 0, lost: got.lost, said: j.said === true, today: new Date(j.at).toISOString().slice(0, 10) };
        if (!j.bills && q.pages.some((p) => p.ext === 'pdf')) {           // a PDF of a few hundred kB can have a hundred pages
            const c = await api.count(q);
            if (o.closed()) return null;
            if (c.status !== 200 || !c.json || !isNum(c.json.input_tokens)) return trouble(j, c, q, true);
            if (c.json.input_tokens > PDF_TOKENS) return fail(j, 'pages', c);
        }
        await heed();
        if (dropped(j) || (j.of && lonely(j, await standing(j.of)))) return fail(j, 'del');
        const r = await asked(j, Claude.lost(set.model), () => api.read(q));
        if (!r) return null;
        return Claude.verdict(r) === 'answer' ? answered(j, r.json, r, q) : trouble(j, r, q, false);
    }

    /* ---------------- telling him ---------------- */

    /** Why his photos wait: once for all that wait now, and again only for a reason he does not know. */
    const knows = (j, why) => (j.knows || []).indexOf(why) >= 0;
    async function tellWaiting(j, why) {
        if (knows(j, why)) return;
        // the app shows itself what its papers wait for. What stops them all is said when a photo from the chat waits too
        const all = ALL.indexOf(why) >= 0;
        if (all ? !jobs.some((x) => x.state === 'new' && !x.up && !knows(x, why)) : !!j.up) {
            jobs.forEach((x) => { if (x.state === 'new' && (all || x === j)) { x.told = why; x.knows = (x.knows || []).concat(knows(x, why) ? [] : why); } });
            await save();
            return;
        }
        if (now() < tellAt) return;
        if (!(await o.say(TEXTS[why]))) { tellAt = now() + MIN; return; }
        jobs.forEach((x) => { if (x.state === 'new') { x.told = why; if (!knows(x, why)) x.knows = (x.knows || []).concat(why); } });
        await save();
    }

    /**
     * The failures he was not told yet; a day later it is too late, as for the queue. A photo sent again for a correction of a paper that was
     * read would be a second paper; when nothing of that photo was read, only a better photo helps. A paper from the app was never in the chat:
     * it gets words of its own, and with no chat bound it is not waited for, whatever stands before it: the app shows its row. A correction from the
     * app that failed, and something said, are not said here at all: the app shows them.
     */
    async function tellFailed() {
        const untold = () => jobs.filter((x) => x.state === 'failed' && x.told !== x.why);
        const mute = untold().filter((x) => x.up && (x.of || x.say || !o.can()));
        mute.forEach((j) => { j.told = j.why; });
        if (mute.length) await save();
        for (const j of untold()) {
            if (now() - j.done <= DAY) {
                if (now() < tellAt) return;
                const text = j.up ? 'Документ из приложения не прочитан: ' + (Paper.WHY_RU[j.why] || Paper.WHY_RU.answer)
                    : !j.of || !stands(j.of) ? TEXTS[j.why] : (TEXTS[['tries', 'answer', 'file'].indexOf(j.why) < 0 ? j.why : j.pages.length ? 'add' : 'fix']) + (j.pages.length ? '. ' + TEXTS.again : '');
                const mw = o.where(), mid = await o.say(text);
                if (!mid) { tellAt = now() + MIN; return; }
                if (isInt(mid)) Object.assign(j, { mid, mw });
            }
            j.told = j.why;
            await save();
        }
    }

    /* ---------------- the loop ---------------- */

    /**
     * Out go: what the owner deleted, the oldest jobs the receiver has taken, old pages, files of no job. Not a job from the app whose manifest
     * still stands: without the job the paper would be taken, and paid for, a second time.
     */
    async function tidy() {
        if (!(await load())) return;                                      // (every page would be one of no job)
        const here = await manifests(), kept = (j) => !!j.up && (!here || here.indexOf(j.up) >= 0);
        await heed();
        const before = jobs.length;
        const idle = (j) => (j.state === 'read' || (j.state === 'failed' && j.told === j.why)) && !unsaved.has(j) && !kept(j)
            // (one of a paper that has a new job: that one is read with all the pages, and its own are numbered after them)
            && !jobs.some((x) => x.state === 'new' && paperOf(x) === paperOf(j));
        const cut = (max, may) => { for (const j of jobs.slice()) if (jobs.length > max && idle(j) && may(j)) jobs = jobs.filter((x) => x !== j); };
        jobs = jobs.filter((j) => (!gone.has(j.n) && !gone.has(j.of)) || (j.del && j.n > seen) || kept(j));       // «удали» itself until it is answered
        cut(KEEP, (j) => j.n <= seen && !only(j));
        cut(KEEP_MAX, (j) => (j.n <= seen || j.state === 'failed') && !only(j));               // (one that was read and that the receiver has not got yet is nowhere else: take() stops before there are too many)
        let changed = jobs.length !== before;
        jobs.forEach((j) => {
            if (j.n <= seen && now() - j.at > FILES_DAYS * DAY && idle(j) && !only(j)) j.pages.forEach((p) => { if (p.name) { p.name = null; changed = true; } });
        });
        // of something said: what the receiver has learnt goes with the manifest, the words for him once nobody shows them any more
        jobs.forEach((j) => {
            const over = !j.say || kept(j) ? [] : ['heard', 'intervals'].concat(j.n <= seen && now() - j.done > SHOWN_DAYS * DAY ? ['line', 'text'] : []);
            over.filter((k) => j[k]).forEach((k) => { delete j[k]; changed = true; });
        });
        if (changed && !(await save())) return;
        const names = new Set([].concat(...jobs.map((j) => j.pages.map((p) => p.name))));
        // after a broken list a page of no job may be all there is of a photo: it stays as long as that list does (he deletes it on «Данные»), or goes with its paper
        const broke = await broken(), away = broke ? Array.from(gone).filter((n) => !wiped.has(n)) : [];
        if (broke) {
            // what he deleted goes out of the broken list too
            try {
                for (const key of away.length ? ['n', 'root'] : []) await Bad.blank(out, 'papers.json', key, away);
                away.forEach((n) => wiped.add(n));
            } catch (e) { log.warn('tg_file', { name: 'papers.json.bad', reason: e.code || 'error' }); }
        }
        for (const name of await IO.listFiles(folder)) {
            if (!names.has(name) && !(broke && !gone.has(parseInt(name, 10)))) await IO.removeFile(folder, name);
        }
    }

    /** Everything goes, the pages too («Удалить всё» on the site); what the month has cost stays counted. -> written */
    async function forget() {
        if (!(await load())) return false;
        await heed();
        seen = jobs.reduce((a, j) => Math.max(a, j.n), seen);
        jobs = [];
        lost = false;
        await Bad.drop(out, 'papers.json').catch(() => 0);
        if (!(await save())) return false;
        await tidy();
        return true;
    }

    /** «печатает…» while it works. -> stop */
    function typing() {
        let on = true;
        (async () => { while (on && !o.closed() && await o.typing()) await sleep(5000); })().catch(() => {});
        return () => { on = false; };
    }

    async function loop() {
        let tidyAt = 0, was = JSON.stringify(status());
        while (!o.closed()) {
            await sleep(2000);
            if (o.closed()) break;
            try {
                if (!loaded) {
                    if (!(await load())) { await sleep(MIN); continue; }
                    await o.changed();
                }
                if (dirty && !(await save())) { await sleep(MIN); continue; }
                if (now() >= tidyAt) { tidyAt = now() + MIN; await tidy(); }
                await intake();                                           // after tidy, never beside it; before the gate: the job is there while Telegram connects
                if (!o.ready()) continue;
                if (lost && now() >= tellAt) { if (await o.say(TEXTS.lost)) { lost = false; await save(); } else tellAt = now() + MIN; }
                const waiting = jobs.filter((j) => j.state === 'new' && !unsaved.has(j));
                // (whatever waits, waits for as long as it takes, and what waits for nothing but time is not billed)
                for (const j of waiting) if (dropped(j)) await fail(j, 'tries');
                // a correction waits for the photo itself and for the corrections before it; one that was refused for money goes last: should
                // the refusal be its own after all, it must not keep the others waiting. Something said goes first: he is looking at the screen
                const due = waiting.filter((j) => j.state === 'new' && j.next <= now() && !jobs.some((x) => x.state === 'new' && x.n < j.n && paperOf(x) === paperOf(j)))
                    .sort((a, b) => (a.why === 'money') - (b.why === 'money') || !!b.say - !!a.say);
                const why = resting();
                if (due.length && why) { if (why !== 'no_key') await tellWaiting(due.find((j) => !knows(j, why)) || due[0], why); }
                else if (due.length) {
                    busy = due[0];
                    const stop = busy.up ? () => {} : typing();
                    try { await work(busy); } finally { busy = null; stop(); }
                } else if (o.idle) await o.idle();                         // no paper is due: one request to Claude at a time, his papers first
                await tellFailed();
                const is = JSON.stringify(status());
                if (is !== was) { was = is; await o.changed(); }
            } catch (e) { log.error('tg_paper', { msg: String(e && (e.code || e.message) || e).slice(0, 60) }); await sleep(MIN); }
        }
    }

    return { load, about, take, loop, tidy, forget, status, free, resting, buy, get jobs() { return jobs; } };
}

module.exports = { make, TEXTS, looksLike };
