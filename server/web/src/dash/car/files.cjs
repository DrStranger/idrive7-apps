'use strict';
/**
 * files.cjs - Node's fs and path for the car's code on the page: a small table of files in memory. The engine asks for
 * its data folder (memories it keeps: none here), for a layout of the driver's own (put() puts the one being drawn
 * there, so it goes through the very same loading and checking as a file in the car) and for the kit's three glyph
 * sheets. A file that is not in the table is missing, as on a car that has never saved one.
 */
const table = new Map();             // path -> text

function missing(file) {
    const e = new Error('ENOENT: no such file, ' + file);
    e.code = 'ENOENT';
    return e;
}
const quiet = () => {};
const fs = {
    existsSync: (f) => table.has(String(f)),
    readFileSync(f) { const t = table.get(String(f)); if (t === undefined) throw missing(f); return t; },
    writeFileSync(f, text) { table.set(String(f), String(text)); },
    renameSync(a, b) { const t = table.get(String(a)); if (t === undefined) throw missing(a); table.delete(String(a)); table.set(String(b), t); },
    unlinkSync(f) { if (!table.delete(String(f))) throw missing(f); },
    statSync(f) { throw missing(f); },
    readdirSync() { return []; },
    mkdirSync: quiet, chmodSync: quiet, watchFile: quiet, unwatchFile: quiet,
    // a folder's watcher: the layout is changed by calling the engine, never by a file's date
    watch() { return { close: quiet, on: quiet, unref: quiet }; },
    writeFile(f, text, a, b) { fs.writeFileSync(f, text); const cb = b || a; if (typeof cb === 'function') cb(null); },
    readFile(f, a, b) { const cb = b || a, t = table.get(String(f)); if (t === undefined) cb(missing(f)); else cb(null, t); },
    stat(f, cb) { cb(missing(f)); },
};

/** join and friends for paths with "/" only. */
const tidy = (p) => {
    const out = [];
    p.split('/').forEach((x) => { if (x === '..') out.pop(); else if (x && x !== '.') out.push(x); });
    return (p[0] === '/' ? '/' : '') + out.join('/');
};
const path = {
    sep: '/',
    join: (...a) => tidy(a.filter(Boolean).join('/')) || '.',
    resolve: (...a) => tidy('/' + a.join('/')),
    basename(p, ext) { const b = String(p).split('/').pop(); return ext && b.endsWith(ext) ? b.slice(0, -ext.length) : b; },
    dirname(p) { const i = String(p).lastIndexOf('/'); return i > 0 ? p.slice(0, i) : i === 0 ? '/' : '.'; },
    extname(p) { const b = path.basename(p), i = b.lastIndexOf('.'); return i > 0 ? b.slice(i) : ''; },
};

module.exports = { fs, path, put: (f, text) => { table.set(f, text); }, drop: (f) => { table.delete(f); } };
