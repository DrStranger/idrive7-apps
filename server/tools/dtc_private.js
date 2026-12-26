'use strict';
/**
 * dtc_private.js - puts the owner's own files with BMW's words for fault codes where his receiver looks for them (server/CARDATA.md «The owner's own texts»).
 * They are BMW's texts: they never go into a repository, an image or a backup that others see. This tool only copies: no network, and it prints numbers, never a text.
 *
 *   node server/tools/dtc_private.js <folder> [<data>]          <folder>: a clone of idrive7-apps, or any folder with the two files; <data>: the receiver's, server/data
 *   node server/tools/dtc_private.js --check [<data>]           is what lies there whole, and how many texts
 *
 * To <data>/dtc/in: dtc_db.pack and, when it is there, diagnostic-full.ru.json; 0600, the folders 0700. Both are read through first, and a file that is not whole changes nothing.
 * The receiver sees them within a minute and makes its index by itself. Run by root it gives them to the owner of <data>. Exit: 0, 1 refused, 2 not understood.
 */
const fs = require('fs');
const path = require('path');
const os = require('os');
const Dtc = require('../lib/dtc_texts');

const PLACES = { [Dtc.PACK]: ['', 'apps/dtc_scanner'], [Dtc.RU]: ['', 'kit/localization'] };
const say = (s) => process.stdout.write(s + '\n');
const WHY = {
    missing: 'is not there', link: 'is a link, give the file itself', not_file: 'is not a file', too_big: 'is too big', shape: 'is not such a file', cut: 'is cut off, copy it again', EACCES: 'cannot be read by this user'
};

/** What the receiver itself makes of the two; indexDir: where its index may go. */
async function look(dir) {
    const why = {}, log = { info() {}, warn(ev, f) { why[f.name] = f.why; }, error() {} }, d = Dtc.make({ dir, log });
    await d.refresh();
    return { on: d.state().on, n: d.state().n, pack: d.state().why, ru: why.ru || null };
}
const fail = (name, why) => { say(name + ' ' + (WHY[why] || 'cannot be used: ' + why)); return 1; };

async function main(argv) {
    const check = argv[0] === '--check', rest = check ? argv.slice(1) : argv, from = check ? null : rest[0];
    if (rest.some((a) => a.startsWith('-')) || rest.length > (check ? 1 : 2) || (!check && !from)) {
        say('node server/tools/dtc_private.js <folder with dtc_db.pack and diagnostic-full.ru.json> [<data folder>]\nnode server/tools/dtc_private.js --check [<data folder>]');
        return 2;
    }
    const data = path.resolve(rest[check ? 0 : 1] || path.join(__dirname, '..', 'data')), dir = path.join(data, 'dtc'), into = path.join(dir, 'in');
    let own = null;
    try { own = fs.statSync(data); } catch (e) { return fail(data, 'missing'); }
    if (!own.isDirectory()) return fail(data, 'missing');
    if (check) {
        const r = await look(dir);
        if (!r.on) return fail(Dtc.PACK, r.pack);
        say(Dtc.PACK + ' is whole; ' + (r.ru ? Dtc.RU + ' ' + (WHY[r.ru] || r.ru) : r.n + ' texts in Russian'));
        return r.ru ? 1 : 0;
    }
    const found = {};
    for (const name of Object.keys(PLACES)) found[name] = PLACES[name].map((p) => path.join(from, p, name)).find((f) => fs.existsSync(f)) || null;
    if (!found[Dtc.PACK]) return fail(Dtc.PACK, 'missing');
    // tried in a folder of its own first
    const tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'dtc-'));
    try {
        fs.mkdirSync(path.join(tmp, 'in'), { mode: 0o700 });
        for (const name of Object.keys(found)) if (found[name]) fs.copyFileSync(found[name], path.join(tmp, 'in', name));
        const r = await look(tmp);
        if (!r.on) return fail(Dtc.PACK, r.pack);
        if (r.ru) return fail(Dtc.RU, r.ru);
        const mine = typeof process.getuid === 'function' && process.getuid() === 0 ? (f) => fs.chownSync(f, own.uid, own.gid) : () => {};
        for (const d of [dir, into]) if (!fs.existsSync(d)) { fs.mkdirSync(d, { mode: 0o700 }); mine(d); }
        for (const name of Object.keys(found)) {
            if (!found[name]) continue;
            const to = path.join(into, name), part = path.join(into, '.' + name + '.part');
            try {
                fs.rmSync(part, { force: true });
                fs.copyFileSync(path.join(tmp, 'in', name), part, fs.constants.COPYFILE_EXCL);
                fs.chmodSync(part, 0o600);
                mine(part);
                fs.renameSync(part, to);
            } catch (e) { fs.rmSync(part, { force: true }); throw e; }
        }
        say('Put into ' + into + ': ' + Object.keys(found).filter((n) => found[n]).join(', ') + '. Texts in Russian: ' + r.n + (found[Dtc.RU] ? '' : ' (no ' + Dtc.RU + ': the texts stay English)'));
        return 0;
    } finally { fs.rmSync(tmp, { recursive: true, force: true }); }
}

main(process.argv.slice(2)).then((c) => { process.exitCode = c; }, (e) => { say('It did not work: ' + (e.code || 'error')); process.exitCode = 1; });
