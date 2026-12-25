'use strict';
/**
 * Own dashboards: the document "catdash", what may be in it, whether it is good, and what the engine draws of it
 * (docs/DASH_FORMAT.md). This folder is one set of files for the car, the server and the site's editor; it needs nothing
 * outside itself, reads no file and no clock, and is plain ES2017 (the car's Node 8).
 *
 *   check(doc) -> { ok, errors, warnings, cost }        compile(doc, { plan }) -> { layout, theme, notes, grounds }
 *   blank(id)  -> the smallest good document             parse(text) -> { doc, bad }
 *   needOf(elements) -> what "need" must say for them
 */
const S = require('./sources');
const F = require('./faces');
const E = require('./elements');
const P = require('./place');
const R = require('./rim');
const C = require('./cost');
const K = require('./compile');
const X = require('./check');

/** «С пустого поля»: the speed, and the warning's plate every dashboard has. */
function blank(id) {
    return {
        format: X.FORMAT, v: X.V, need: [], id: id || 'u_000000', rev: 1, name: 'Мои приборы', from: 'blank', for: 'panel', size: P.SIZE.slice(), strip: 'own',
        palette: { fg: E.PALETTE.fg.def, dim: E.PALETTE.dim.def, accent: E.PALETTE.accent.def, track: E.PALETTE.track.def },
        groups: [],
        elements: [
            { id: 'speed', type: 'text', x: 690, y: 200, w: 540, h: 200, text: '{speed}', font: { face: 'calm', px: 260 }, color: '@fg', align: 'center' },
        ],
    };
}

/** The features beyond the format's base these elements use, as the document's "need" (written by whoever saves it). */
function needOf(elements) {
    return E.NEEDS.filter((n) => elements.some((e) => e && Object.prototype.hasOwnProperty.call(E.ELEMENTS, e.type) && E.ELEMENTS[e.type].need === n));
}

module.exports = {
    FORMAT: X.FORMAT, V: X.V, SIZE: P.SIZE, NEEDS: E.NEEDS,
    SOURCES: S.SOURCES, FACES: F.FACES, SHAPES: E.SHAPES, ICONS: E.ICONS, ICON_NAMES: E.ICON_NAMES,
    CONDITIONS: { modes: S.MODES, is: S.IS },
    ELEMENTS: E.ELEMENTS, COMMON: E.COMMON, PALETTE: E.PALETTE, ROLES: E.ROLES, HOT: E.HOT, LIMITS: E.LIMITS,
    ALERT: K.ALERT, THUMB: X.THUMB_SIZE, PLACES: { field: P.FIELD_H, hood: P.HOOD, belt: P.BELT, gear: P.GEAR, camera: P.CAMERA },
    RIM: { frame: R.FRAME, numbers: R.numbers, line: R.rimLine, at: R.rimAt },
    ID: E.ID, DASH_ID: E.DASH_ID,
    check: X.check, parse: X.parse, compile: K.compile, blank, needOf,
};
