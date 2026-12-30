'use strict';
/**
 * woc_turn.js - the next turn in Maps on cluster's status file (/run/waze-on-cluster/status.json), read out of its JSON and nothing else: no
 * file is opened here, nothing is sent. Until 0.45.2 inside waze.js, which can command the map; what only wants the turn (the cameras' route
 * gate, the trip's turn columns) needs none of that. nav.js routeOf and fromWoc make a route of what comes out.
 * Plain Node 8 (the car's 8.16.2).
 */

/**
 * turnOf(j, at): the fields "turn", "turn_exit_deg", "turn_dist", "turn_src", "turn_age_ms" (0.28.0; no street names) with at, when the file
 * was written (its mtime, ms); null when the line has no turn.
 * Since Maps on cluster 0.20 (turn format 2) also turn_v, turn_kind, turn_m, turn_m_exact, turn_m_age_ms,
 * turn_angle, turn_side, route_state, turn2, turn2_gap_m (nav.js routeOf reads them; NaN, null or '' without).
 */
function turnOf(j, at) {
    if (!j || typeof j.turn !== 'string') return null;
    const num = (v) => (typeof v === 'number' ? v : NaN);
    const s = (v, n) => (typeof v === 'string' ? v.slice(0, n) : '');
    return { turn: j.turn.slice(0, 32), turn_exit_deg: num(j.turn_exit_deg), turn_dist: typeof j.turn_dist === 'string' ? j.turn_dist.slice(0, 24) : '',
        turn_src: typeof j.turn_src === 'string' ? j.turn_src.slice(0, 12) : '', turn_age_ms: num(j.turn_age_ms), at: at,
        turn_v: num(j.turn_v), turn_kind: s(j.turn_kind, 32), turn_m: num(j.turn_m), turn_m_exact: num(j.turn_m_exact), turn_m_age_ms: num(j.turn_m_age_ms),
        turn_angle: typeof j.turn_angle === 'number' && isFinite(j.turn_angle) ? j.turn_angle : null, turn_side: s(j.turn_side, 16),
        route_state: s(j.route_state, 16), turn2: s(j.turn2, 16), turn2_gap_m: num(j.turn2_gap_m) };
}

module.exports = { turnOf };
