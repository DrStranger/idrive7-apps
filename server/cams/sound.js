'use strict';
/**
 * sound.js - is this in/settings.json, in/manual.json, in/marks.json as lib/cams_web.js writes them? Asked by lib/keep_fit.js before one goes into an archive or comes out of one.
 * (Beside settings.js and not in it: that one is also used alone.)
 */
const C = require('./settings');
const S = require('../lib/shape');

/** The presses of «Обновить сейчас» no further up than an archive may bring them (shape.js COUNT). */
const settings = S.obj({}, { countries: S.dict(S.isObj, 300), sources: S.dict(S.yes, 300), accept: S.list(S.isObj, 50), refresh_n: S.whole(0, S.COUNT.start), at: S.time });
const ITEMS = S.obj({ items: S.list(S.isObj, 5000) });
const manual = (v) => ITEMS(v) && C.cleanManual(v).items.length === v.items.length;
/** Where a camera that he hid stands (settings.js cleanPlace). */
const PLACE = S.obj({ lat: S.num, lon: S.num, type: S.is(...C.TYPES) }, { brg: S.opt(S.whole(0, 359)) });
const marks = S.obj({ marks: S.list(S.obj({}, { hide_at: PLACE, t: S.time, recv: S.time, decided: S.time, lat: S.num, lon: S.num }), 20000) });

module.exports = { settings, manual, marks };
