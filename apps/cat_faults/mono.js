'use strict';
/** Milliseconds on a clock that only goes forward (the head unit's own time jumps when GPS sets it). */
module.exports = () => { const t = process.hrtime(); return t[0] * 1000 + t[1] / 1e6; };
