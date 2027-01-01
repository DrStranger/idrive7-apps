'use strict';
/**
 * link_stub.js - a stand-in for the app Cat Link, for the checks only (link_check.js, link_life_check.js; never packed, no app): its half of the grant as
 * docs/DEVELOPING.md «Cat Link» has it, and nothing of its work. The real app must keep these rules.
 *
 *   const l = new LinkStub({ dataDir, base, mono, uptime, boot });   l.asks.rec = true;   l.step() -> { rec: a row was written now, holds }
 *
 * step(): Cat Clusters' last word of this start of the head unit is read, however old it is:
 *   'given'            taken up: granted.json on the flash first, then holds in state.json
 *   'mine' | 'back'    let go of: the trip ends, granted.json, holds
 *   'off'              nobody there records: what is held stays
 *   no word            what granted.json says, but not in the first WAIT_MS of this process
 * A handover that lies there is taken at once (his press «Взять»; l.take = false: he has not pressed) and named in took.hand from then on.
 * then state.json is written, the word is read once more, and only then a row is written: the two apps' words cross in that order on either side.
 */
const fs = require('fs');
const path = require('path');
const { BoxOut, BoxIn } = require(path.join(process.env.LINK_SHARED || path.join(__dirname, '..', 'shared'), 'shm_box.js'));
const ROLES = ['rec', 'cams', 'faults'], WAIT_MS = 10000;

class LinkStub {
    constructor(o) {
        const c = { mono: o.mono, uptime: o.uptime, boot: o.boot };
        this.file = path.join(o.dataDir, 'granted.json');
        this.out = new BoxOut(Object.assign({ app: 'cat_link', dir: path.join(o.base, 'cat-link'), name: 'state' }, c));
        this.camsOut = new BoxOut(Object.assign({ app: 'cat_link', dir: path.join(o.base, 'cat-link'), name: 'cams' }, c));
        this.in = new BoxIn(Object.assign({ app: 'cat_clusters', dir: path.join(o.base, 'cat-clusters'), name: 'state', ttl: Infinity }, c));
        this.hand = new BoxIn(Object.assign({ app: 'cat_clusters', dir: path.join(o.base, 'cat-clusters'), name: 'handover', ttl: 125000 }, c));
        this.take = true;
        this.mono = o.mono;
        this.asks = { rec: false, cams: false, faults: false };
        this.more = { ready: true, paired: true };           // further members of state.json
        this.holds = {}; this.granted = {};
        try { this.granted = JSON.parse(fs.readFileSync(this.file, 'utf8')); } catch (e) { this.granted = {}; }
        this.from = this.mono();
        this.cams = { cam: null, sec: null, why: null, n: null };
        this.trip = false; this.trips = 0;
        this.driving = false;
        this.on = { rec: true, cams: true };                 // its own two switches
        this.tell = false;                                   // it says that they are off (state.json off): the contract since round 6. Cat Link of before says it of the cameras alone (cams.json why)
        this.seen = false;                                   // its word of the cameras lies there
        this.always = true;                                  // ... also while nobody has asked for it (link_rule_check.js: not)
    }
    /** He records there without Cat Clusters. */
    grant(r) { return this._keep({ [r]: true }); }
    /** -> true when it lies on its flash: what does not is not so. */
    _keep(change) {
        const now = Object.assign({}, this.granted, change);
        try { fs.writeFileSync(this.file + '.tmp', JSON.stringify(now)); fs.renameSync(this.file + '.tmp', this.file); } catch (e) { return false; }
        this.granted = now;
        return true;
    }
    word() { const r = this.in.read(); return r.obj && r.obj.has && typeof r.obj.has === 'object' ? r.obj.has : null; }
    _roles(w) {
        ROLES.forEach((r) => {
            const said = w ? w[r] : null;
            if (said === 'given') this.holds[r] = !!this.granted[r] || this._keep({ [r]: true }); else if (said === 'mine' || said === 'back') {
                if (r === 'rec') this.trip = false;
                if (this.granted[r]) this._keep({ [r]: false });
                this.holds[r] = false;
            } else if (!w) this.holds[r] = !!this.granted[r] && this.mono() - this.from >= WAIT_MS;
            else this.holds[r] = !!this.granted[r];
        });
    }
    step() {
        const h0 = this.take ? this.hand.read() : null;
        if (h0 && h0.state === 'ok' && h0.obj.n !== this.granted.hand) this._keep({ hand: h0.obj.n });
        this._roles(this.word());
        const h = { rec: !!this.holds.rec, cams: !!this.holds.cams, faults: !!this.holds.faults };
        this.out.put(Object.assign({ asks: this.asks, holds: h, trip: this.trip }, this.tell ? { off: { rec: !this.on.rec, cams: !this.on.cams } } : {}, this.more, { took: Object.assign({ hand: this.granted.hand || null }, this.more.took) }));
        // (its camera service runs while it has the cameras, or to be compared once he has taken the offer there)
        if (this.holds.cams || this.always || (this.asks.cams && this.on.cams && !!this.granted.hand)) this.seen = this.camsOut.put(Object.assign({}, this.cams, this.holds.cams && !this.on.cams ? { why: 'off' } : {}));
        else { this.seen = false; try { this.camsOut.remove(); } catch (e) { /* as it lies */ } }
        this._roles(this.word());
        const row = !!this.holds.rec && this.on.rec && this.driving;
        if (row && !this.trip) { this.trip = true; this.trips++; }
        if (!row) this.trip = false;
        return { rec: row, holds: this.holds };
    }
}

module.exports = LinkStub;
