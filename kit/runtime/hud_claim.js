'use strict';
/**
 * hud_claim.js - which app shows on the head-up display when more than one can.
 *
 * A standing app (Cluster functions) shows on the HUD whenever it is on. Another app the driver turns on
 * for the HUD (Redline) takes it over until the car is switched off, then the standing app has it again.
 *
 *   - An app holding the HUD keeps a claim, /dev/shm/mgu-hud/<id>, touched every 2 s. It is on tmpfs, so a
 *     head-unit start clears it; a claim whose file's time is 6 s or more from now counts for nothing: its app stopped,
 *     or the clock was set back since.
 *   - The standing app gives way while another app's claim is fresh (HudClaim.others).
 *   - The standing app says it is there and on in /dev/shm/mgu-hud/<id>.standing ({"on": true}); an app that
 *     takes the HUD over turns its own HUD off again at the car's switch-off or the head unit's next start,
 *     only while such an app is there (HudClaim.standingOn).
 *   - Where /dev/shm/mgu-hud cannot be written, nothing counts as a new start (thisBoot() is true): nothing is
 *     handed back for want of a claim file.
 *
 *   - Every app can write there, so plain_file.js reads and writes: a pipe, a link, a folder in a file's place is no claim.
 *     A folder of more than DIR_MAX bytes (hundreds of names) is not listed, for that would take as long as somebody likes: then
 *     only the names in KNOWN are looked at, and those that held the HUD here before (NAMES_MAX of them), each by itself.
 *
 *   const claim = new HudClaim(id, log)
 *   claim.hold(on)                    take the HUD (true) or give it back
 *   claim.thisBoot()                  this app held the HUD since the head unit started (or that cannot be told)
 *   HudClaim.others(id)               ids of the other apps holding the HUD now
 *   HudClaim.standing(id, on)         (the standing app) there, and on or off
 *   HudClaim.standingOn(id)           another app stands on the HUD (id: this app's own)
 */
const fs = require('fs');
const path = require('path');
const Plain = require('./plain_file');

/** Write a file whole or not at all: a temp file renamed over it (a reader or a power cut never sees half). -> null or the code */
const writeWhole = (file, text) => folder() || Plain.write(file, file + '.' + process.pid + '.tmp', text, 0o644);

const DIR = process.env.MGU_HUD_CLAIMS || '/dev/shm/mgu-hud';
const TOUCH_MS = 2000, FRESH_MS = 6000, FILE_MAX = 4096, DIR_MAX = 8192, NAMES_MAX = 16;
const STANDING = '.standing';
/** The ids that use this folder: Redline, and the HUD of Cat Clusters under the name it has had since it was an app of its own. */
const KNOWN = ['redline', 'idrive_hud_widgets'];

/*
 * The claims' folder, made if it is not there. Every app writes in it, each as its own user, so it is opened as /tmp is
 * (1777, sticky: anyone writes, only a file's owner removes it); only the app that made the folder can open it. A link
 * in its place is no folder. -> null or the code
 */
const folder = () => Plain.folder(DIR, 0o1777, { any: true });
const met = [];                      // other ids that held the HUD while this process ran
/** The names in it (end: each known id with it); none when it is a link; full of hundreds: the ones known by name. */
function namesIn(end) {
    try {
        const st = fs.lstatSync(DIR);
        if (!st.isDirectory()) return [];
        return st.size <= DIR_MAX ? fs.readdirSync(DIR) : KNOWN.concat(met).map((n) => n + (end || ''));
    } catch (e) { return []; }
}
const readIn = (name) => Plain.parse(Plain.read(path.join(DIR, name), FILE_MAX, { folder: true }).buf) || {};

class HudClaim {
    constructor(id, log) {
        this.id = id;
        this.log = log;
        this.file = path.join(DIR, id);
        this.timer = null;
        this.skips = new Plain.Skips((code, n) => { if (log) log.warn('HUD claim: ' + (code ? 'not written: ' + code : 'written again, ' + n + ' left out')); });
    }

    hold(on) {
        if (!!on === !!this.timer) return;
        if (on) {
            this._touch();
            this.timer = setInterval(() => this._touch(), TOUCH_MS);
            if (this.timer.unref) this.timer.unref();
        } else {
            clearInterval(this.timer);
            this.timer = null;
            this.skips.did(writeWhole(this.file, JSON.stringify({ held: false, at: Date.now() }) + '\n'));
        }
    }

    // the file stays when given back (held false): the head unit has not restarted since. A folder that cannot be
    // written tells nothing: as the same start
    thisBoot() {
        if (fs.existsSync(this.file)) return true;
        try { if (folder()) return true; fs.accessSync(DIR, fs.constants.W_OK); return false; } catch (e) { return true; }
    }

    _touch() { this.skips.did(writeWhole(this.file, JSON.stringify({ held: true, at: Date.now() }) + '\n')); }

    static others(id) {
        const now = Date.now();
        return namesIn().filter((n) => {
            if (n === id || n.endsWith(STANDING) || n.endsWith('.tmp')) return false;     // .tmp: a claim being written
            try {
                if (!(Math.abs(now - fs.lstatSync(path.join(DIR, n)).mtimeMs) < FRESH_MS) || readIn(n).held !== true) return false;
                if (KNOWN.indexOf(n) < 0 && met.indexOf(n) < 0 && met.length < NAMES_MAX) met.push(n);
                return true;
            } catch (e) { return false; }
        });
    }

    /** -> null, or the code when it had to be written and was not */
    static standing(id, on) {
        return readIn(id + STANDING).on === !!on ? null : writeWhole(path.join(DIR, id + STANDING), JSON.stringify({ on: !!on }) + '\n');
    }

    static standingOn(id) {
        return namesIn(STANDING).some((n) => n.endsWith(STANDING) && n !== id + STANDING && readIn(n).on === true);
    }
}

module.exports = { HudClaim, DIR };
