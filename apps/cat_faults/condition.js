'use strict';
/**
 * condition.js - what the car says about itself: its state (de.bmw.infrastructure.VehicleCondition) and the head
 * unit's power mode (Lifecycle). Used by the clear's gate (car_state.js) and by the sleep guard (uds.js).
 *
 * From the MGU App Kit (kit/runtime/condition.js, newer than this repository's kit), MIT, Copyright (c) 2026
 * cauliflowermossgrape (NOTICE). Changed here: only the car's own state field is read, never the partial networks
 * (what the kit calls strict), the two copies of the state are given one by one, and the watches start from uds.js and
 * car_state.js.
 *
 *   1-3   parked: PARKEN_BN_NIO, PARKEN_BN_IO, STANDFUNKTIONEN_KUNDE_NICHT_IM_FZG (locked and left, nobody in it)
 *   5     WOHNEN (someone in the car, the ignition off)      7  PRUEFEN_ANALYSE_DIAGNOSE (ignition on)
 *   8     FAHRBEREITSCHAFT_HERSTELLEN (starting)  10  FAHREN (ready to drive)  12  FAHRBEREITSCHAFT_BEENDEN (switching off)
 *   15    SIGNAL_UNBEFUELLT: not filled in, so unknown
 *
 * The car sends it twice, VehicleCondition and vehicleConditionNoCrc; some cars only the one without a CRC.
 */
const CONDITIONS = { PARKEN_BN_NIO: 1, PARKEN_BN_IO: 2, STANDFUNKTIONEN_KUNDE_NICHT_IM_FZG: 3, WOHNEN: 5,
    PRUEFEN_ANALYSE_DIAGNOSE: 7, FAHRBEREITSCHAFT_HERSTELLEN: 8, FAHREN: 10, FAHRBEREITSCHAFT_BEENDEN: 12 };
const IFACE = 'de.bmw.infrastructure.VehicleCondition';
const FIELDS = ['VehicleCondition', 'vehicleConditionNoCrc'];

/** A VehicleCondition value (either copy) -> 1..12, or null: not filled in, unknown, not there. */
function stateOf(v) {
    const x = v && v.statusConditionVehicle, n = typeof x === 'number' ? x : Object.prototype.hasOwnProperty.call(CONDITIONS, x) ? CONDITIONS[x] : null;
    return n !== null && n >= 1 && n <= 12 && Math.floor(n) === n ? n : null;
}
/** The customer is not in the car (locked and left). */
const isParked = (n) => n !== null && n <= 3;

const POWER_IFACE = 'de.bmw.infotainment.lifecycle.lifecycle.Lifecycle';
const POWER = { SLEEP_MODE_ALL_OFF: 0, POWERDOWN_MODE_USER_OFF: 7, FLASH_MODE_USER_OFF: 8, SLEEPDELAY_MODE_USER_OFF: 9,
    RESET_MODE_USER_OFF: 15, SHUTDOWN_MODE_USER_OFF: 34, TEMPSHUTDOWN_USER_OFF: 47, COMMUNICATION_MODE_USER_OFF: 50,
    ICONIC_EXPERIENCE_MODE: 60, FETRAWE_USER_OFF: 70, FOND_LOCK: 80, WELCOME_SCREEN: 90, GOODBYE_SCREEN: 92,
    FULL_ON_USER_ON: 99, ENTERTAINMENT_MODE_USER_ON: 100 };
const POWER_ON = [60, 80, 90, 92, 99, 100];
const SLEEP = [0, 7, 9, 34, 47];
/** A powerStateDetailed value (name or number) -> 'on' (in use), 'sleep' (going to sleep), 'off', or null (invalid). */
function powerOf(v) {
    const x = v && typeof v === 'object' ? (v.powerStateDetailed !== undefined ? v.powerStateDetailed : v.value) : v;
    const n = typeof x === 'number' ? x : Object.prototype.hasOwnProperty.call(POWER, x) ? POWER[x] : null;
    if (n === null || n === 255) return null;
    if (POWER_ON.indexOf(n) >= 0) return 'on';
    if (SLEEP.indexOf(n) >= 0) return 'sleep';
    return Object.keys(POWER).some((k) => POWER[k] === n) ? 'off' : null;
}

module.exports = { CONDITIONS, IFACE, FIELDS, stateOf, isParked, POWER_IFACE, POWER, powerOf };
