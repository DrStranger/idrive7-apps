'use strict';
/**
 * pack.cjs - the car's data folder (kit/runtime/pack.js) on the page: the font sheets that were fetched before the
 * engine started. The engine asks for them in the middle of drawing and cannot wait, so engine.ts reads which fonts a
 * layout names and fetches those first; put() hands them over. A sheet that is not here is noted in `missed`, and the
 * engine says so as it does in the car: the layout is not drawn.
 */
const table = new Map();             // 'fonts/big.json' -> the parsed sheet
const missed = new Set();

const folder = {
    packed: false,
    has: (rel) => table.has(rel),
    json(rel) {
        const v = table.get(rel);
        if (v) return v;
        if (/^fonts\/[^@]+$/.test(rel)) missed.add(rel);       // "ru_title@32" is cut from ru_title when there is no such file
        return {};
    },
    get: (rel, key) => folder.json(rel)[String(key)],
};

module.exports = { open: () => folder, put: (rel, v) => { table.set(rel, v); }, has: folder.has, missed };
