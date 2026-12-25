'use strict';
/**
 * none.cjs - the car's parts that have nothing to do on a page: the other apps' claims on the HUD (kit hud_claim) and
 * the engine unit's diagnostics (kit readonly-diag, dids), which the rig turns off before the engine starts.
 */
module.exports = { HudClaim: { others: () => [], standing() {} }, DIR: '' };
