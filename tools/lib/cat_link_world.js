'use strict';
/**
 * cat_link_world.js - the made-up drive of the Cat Link checks: everything the car says at each tenth of a second, the same in every process (cat_link_bench.js).
 * The place (10 N 10 E), the readings, the times and the cameras (cameras(): on the way, at CAMS metres) are invented.
 *   feed(say, k)     what is said at the tick k: say(interface, field, value)      END, OFF: seconds
 *   uds(id, t)       what an engine unit answers: it moves with the time, so that a late value shows
 */
const T0 = 20;                                        // the engine runs, the car stands
// [s, km/h], straight lines between: 0-100, a town, a motorway, home, the switch-off at OFF
const PTS = [[0, 0], [T0 + 5, 0], [T0 + 13, 106], [T0 + 25, 106], [T0 + 32, 50], [T0 + 60, 62], [T0 + 68, 90], [T0 + 90, 130], [T0 + 105, 48], [T0 + 120, 0], [T0 + 132, 0]];
const END = T0 + 132, OFF = T0 + 126;
const speedAt = (t) => { for (let i = 1; i < PTS.length; i++) if (t <= PTS[i][0]) { const a = PTS[i - 1], b = PTS[i]; return a[1] + (b[1] - a[1]) * Math.max(0, t - a[0]) / (b[0] - a[0]); } return 0; };
const dist = [0];
for (let k = 1; k <= END * 10 + 50; k++) dist.push(dist[k - 1] + speedAt((k - 1) / 10) / 36);
const at = (m) => ({ lat: 10 + m * 0.5 / 111195, lon: 10 + m * 0.866 / 109506 });
const gRaw = (g) => Math.round((g * 9.80665 + 65) / 0.002), canRaw = (d) => Math.round(d * 3600000 + 2147483648);

function maker(IF) {
    return function feed(d, k, wall) {
        const t = k / 10, kmh = speedAt(t), on = t < OFF;
        if (k === 0) {
            d(IF.VEH, 'statusNewCurrentUnitsStatusExt', { unitOfMeasurementAirPressure: 1, unitOfMeasurementTemperature: 1 });
            d(IF.ENV, 'ExteriorTemperature', { temperatureExterior: 90 });
            d(IF.VC, 'VehicleCondition', { statusConditionVehicle: 'FAHRBEREITSCHAFT_HERSTELLEN' });
            d(IF.FES, 'statusFESVehicleDynamicSwitchHMI', { actualValueModeDrivingExperience: 'SPORT' });
            d(IF.MDRIVE, 'dataDisplayGearbox', { displayProgramGearbox: 'S_MINUS_PROGRAMM' });
            d(IF.VI, 'DataPowerTrain2CRC', { rPMEngineMaximumAllowed: 140 });
        }
        // said again now and then: a process that starts on the way hears it, as from the real bus
        if (k === T0 * 10 || (k > T0 * 10 && k < OFF * 10 && k % 50 === 0)) d(IF.VC, 'VehicleCondition', { statusConditionVehicle: 'FAHREN' });
        if (k === OFF * 10) d(IF.VC, 'VehicleCondition', { statusConditionVehicle: 12 });
        d(IF.V2, 'statusCarSpeed2', { speedVehicleCentreOfGravity: Math.round(kmh * 64) });
        d(IF.CDS, 'statusEngineSpeed2', { actualValueRPMEngineCrankshaft: Math.round((on ? Math.min(6500, 800 + kmh * 30) : 0) * 4) });
        d(IF.CDS2, 'statusLongitudinalAccelerationMassCenter', { longitudinalAccelerationCentreOfGravity: gRaw((speedAt(t + 0.1) - kmh) / 3.6 / 0.1 / 9.80665) });
        d(IF.CDS2, 'statusLateralAccelerationMassCenter', { lateralAccelerationCentreOfGravity: gRaw(0.2 * Math.sin(t / 7)) });
        if (k % 2 === 0) {
            if (t < T0 + 70) d(IF.FES, 'statusSwitchDriveDynamicSport2', { displayBoostPressure: Math.round(20 + kmh) });
            d(IF.FES, 'statusActualValueTorque2', { actualValueTorqueCrankshaft: Math.round((on ? 80 + kmh * 3 : 0) / 0.5 + 2047) });
            d(IF.FES, 'statusVehicleDynamicEngine', { displaySportEnginePower: Math.round(kmh / 2), displaySportEngineTorque: Math.round(kmh / 1.5) });
        }
        if (k % 10 === 0) {
            const p = at(dist[k]);
            d(IF.VI, 'statusGearboxDrive', { statusActualGearDrive: kmh < 1 ? 'N_OR_P' : 'G' + Math.min(8, 1 + Math.floor(kmh / 15)), statusActualStageDrive: kmh < 1 && (t < T0 + 3 || t > OFF - 4) ? 'P' : 'D' });
            d(IF.BDS, 'basicDataSet', { valueTemperatureTransmissionOil: 108 + Math.floor(t / 30), valueDistributionLongitudinalTorqueRearAxisFrontAxis: 3500, qualifierValueDistributionLongitudinalTorqueRearAxisFrontAxis: 2 });
            d(IF.GPS, 'GPSPositionCAN', { statusGPSLatitudeCAN: canRaw(p.lat), statusGPSLongitudeCAN: canRaw(p.lon) });
            d(IF.GPS, 'GPSPositionExtendedCAN', { statusQualityPositionGPSCAN: 256, statusHeadingGPSCAN: 450, speedGPSCAN: Math.round(kmh * 10), statusHeightGPSCAN: 1500 });
        }
        if (k % 3 === 0) { const p = at(dist[k]); d(IF.POS, 'currentLocation', { latitude: p.lat, longitude: p.lon, coordinatesValid: true, height: { rawLengthMeter: 150 }, heightValid: true, heading: 60, status: 'MATCHED', city: 'x', street: 'x', country: 'RS' }); }
        if (k % 50 === 0) d(IF.CDS, 'statusEngineTemperature', { temperatureEngineDrive: 136 + Math.floor(t / 60), temperatureEngineOilDrive: 143 + Math.floor(t / 45) });
        if (k % 100 === 0) {
            d(IF.TPMS, 'statusTyrePressure', { actualValuePressureTyreFLH: 25, actualValuePressureTyreFRH: 25, actualValuePressureTyreRLH: 27, actualValuePressureTyreRRH: 27 });
            d(IF.TPMS, 'statusTyreTemperature', { actualValueTemperatureTyreFLH: 60, actualValueTemperatureTyreFRH: 61, actualValueTemperatureTyreRLH: 59, actualValueTemperatureTyreRRH: 59 });
            d(IF.KOMBI, 'statusRangeTankStatus', { fluidLevelFuelTank: 41, range: 520, mileageKilometre: 12345 });
            const s = new Date(wall + 180 * 60000 - 4000);
            d(IF.KOMBI, 'statusShowTimeDate', { displayHour: s.getUTCHours(), displayMinute: s.getUTCMinutes(), displaySecond: s.getUTCSeconds(), displayDateDay: s.getUTCDate(), displayDateWeekDay: 'MONTAG', displayDateMonth: s.getUTCMonth() + 1, displayDateYear: s.getUTCFullYear(), statusDisplayClockTimeDate: 1 });
        }
    };
}
const BASE = { boost: 0.4, baro: 99.5, intake: 25, fuelPct: 60, oilPressure: 3.4, boostTarget: 0.6, chargeAirTemp: 35, exhaustTemp: 610, gearboxOil: 72, batteryVoltage: 14.2, radiatorOutTemp: 80, rearAxleTemp: 45, oilLevel: 5.2 };
const uds = (id, t) => Math.round(BASE[id] * (1 + 0.05 * Math.sin(t / 3)) * 1000) / 1000;

// [m on the way, its limit]: far enough apart that each is warned of by itself
const CAMS = [[700, 50], [1150, 60], [1600, 70], [2050, 80], [2500, 90]];
const cameras = () => CAMS.map((c, i) => Object.assign(at(c[0]), { id: 'made-up:' + i, type: 'fixed', maxspeed: c[1], bearing: 60, bidir: false, country: 'RS', q: 3 }));

module.exports = { cameras, CAMS, length: dist[END * 10], maker, uds, UDS: Object.keys(BASE), END, OFF, T0, speedAt };
