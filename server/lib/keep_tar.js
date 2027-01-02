'use strict';
/**
 * keep_tar.js - a tar written and read as a stream (server/KEEP.md), with nothing but plain files in it: POSIX ustar, which every
 * computer opens. Both ways hold one piece of a file in memory, never the archive.
 *
 *   header(rel, size, mtimeMs)       -> 512 bytes; throws .code 'name' for a path that ustar cannot hold (100 bytes, or 155 '/' 100)
 *   pad(size)                        -> the zeros after a file of that size
 *   END                              two blocks of zeros: the end
 *   new Reader(chunks)               chunks: an async iterator of Buffers
 *     await r.next()                 -> { rel, size } | null at the end (and nothing but zeros after it)
 *     for await (const b of r.body)  the bytes of that file, all of them, before the next next()
 * The reader refuses (Error .code 'archive', .why a word for the owner) whatever is not a plain file with a plain name: a link, a folder, a
 * device, an extended header, a wrong sum, a size that is no number, an archive that is cut off or goes on after its end.
 */
const BLOCK = 512, END = Buffer.alloc(2 * BLOCK), SIZE_MAX = 0o77777777777;
const refuse = (why, more) => Object.assign(new Error('archive: ' + why), { code: 'archive', why }, more);
const pad = (size) => Buffer.alloc((BLOCK - (size % BLOCK)) % BLOCK);

function sumOf(b) {
    let s = 0;
    for (let i = 0; i < BLOCK; i++) s += i >= 148 && i < 156 ? 32 : b[i];
    return s;
}

function header(rel, size, mtimeMs) {
    let name = rel, prefix = '';
    if (Buffer.byteLength(name) > 100) {
        // the shortest beginning that leaves at most 100 bytes
        const cut = Array.from(rel.matchAll(/\//g), (m) => m.index).find((i) => Buffer.byteLength(rel.slice(i + 1)) <= 100);
        if (cut === undefined || Buffer.byteLength(rel.slice(0, cut)) > 155) throw Object.assign(new Error('name'), { code: 'name' });
        prefix = rel.slice(0, cut);
        name = rel.slice(cut + 1);
    }
    if (!(Number.isSafeInteger(size) && size >= 0 && size <= SIZE_MAX)) throw Object.assign(new Error('size'), { code: 'size' });
    const b = Buffer.alloc(BLOCK), oct = (v, at, n) => b.write(Math.max(0, Math.floor(v)).toString(8).padStart(n - 1, '0') + '\0', at, 'latin1');
    b.write(name, 0, 'utf8');
    oct(0o600, 100, 8); oct(0, 108, 8); oct(0, 116, 8);
    oct(size, 124, 12); oct(Math.min(mtimeMs / 1000 || 0, SIZE_MAX), 136, 12);
    b.write('0', 156, 'latin1');
    b.write('ustar\0' + '00', 257, 'latin1');
    b.write(prefix, 345, 'utf8');
    b.write(sumOf(b).toString(8).padStart(6, '0') + '\0 ', 148, 'latin1');
    return b;
}

class Reader {
    constructor(chunks) {
        this.it = chunks[Symbol.asyncIterator]();
        this.buf = Buffer.alloc(0);
        this.left = 0;                  // bytes of the file at hand not given out yet, and its padding
        this.padding = 0;
        this.n = 0;                     // bytes read in all
    }

    async more() {
        const r = await this.it.next();
        if (r.done) return false;
        this.n += r.value.length;
        this.buf = this.buf.length ? Buffer.concat([this.buf, r.value]) : r.value;
        return true;
    }

    async block() {
        while (this.buf.length < BLOCK) if (!(await this.more())) throw refuse('cut');
        const b = this.buf.subarray(0, BLOCK);
        this.buf = this.buf.subarray(BLOCK);
        return b;
    }

    async next() {
        if (this.left) throw new Error('the file before was not read');
        while (this.padding) {
            if (!this.buf.length && !(await this.more())) throw refuse('cut');
            const k = Math.min(this.padding, this.buf.length);
            this.buf = this.buf.subarray(k);
            this.padding -= k;
        }
        const b = await this.block();
        if (b.every((x) => x === 0)) {
            if (!(await this.block()).every((x) => x === 0)) throw refuse('format');
            let rest = 0;
            // (tar pads its end with zeros up to 10 kB, some with more)
            for (;;) {
                if (!this.buf.every((x) => x === 0) || (rest += this.buf.length) > 1048576) throw refuse('format');
                this.buf = Buffer.alloc(0);
                if (!(await this.more())) return null;
            }
        }
        const text = (at, n) => { const s = b.subarray(at, at + n), z = s.indexOf(0); return (z < 0 ? s : s.subarray(0, z)).toString('utf8'); };
        const oct = (at, n) => { const s = text(at, n).trim(); if (!/^[0-7]{1,12}$/.test(s)) throw refuse('format'); return parseInt(s, 8); };
        if (oct(148, 8) !== sumOf(b) || text(257, 6).trim() !== 'ustar') throw refuse('format');
        const name = text(0, 100), prefix = text(345, 155);
        if (b[156] !== 48 && b[156] !== 0) throw refuse('kind', { file: prefix ? prefix + '/' + name : name });
        this.left = oct(124, 12);
        this.padding = (BLOCK - (this.left % BLOCK)) % BLOCK;
        return { rel: prefix ? prefix + '/' + name : name, size: this.left };
    }

    get body() {
        const me = this;
        return (async function* () {
            while (me.left) {
                if (!me.buf.length && !(await me.more())) throw refuse('cut');
                const k = Math.min(me.left, me.buf.length), part = me.buf.subarray(0, k);
                me.buf = me.buf.subarray(k);
                me.left -= k;
                if (k) yield part;
            }
        })();
    }
}

module.exports = { header, pad, END, Reader, refuse, BLOCK };
