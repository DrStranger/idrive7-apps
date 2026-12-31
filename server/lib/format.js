'use strict';
/**
 * format.js - the segment format the car writes: shared/rec_format.js, the very file the car runs (one contract, never
 * written twice). In the repo it is ../../shared/rec_format.js from here; the image keeps the same layout
 * (/app/server/lib, /app/shared/rec_format.js: server/Dockerfile copies both from the repo root).
 *
 * One thing is the server's own: a trip's report is reports/<car>/<trip>.json, and beside it lie the car's own files. TRIP_RE takes any word of 6
 * characters, so also the names of four of them. The recorder never makes such an id (rec_format.js tripId: 13 characters at the shortest).
 *   isTrip(id)       a trip's id that is not one of those names, in capitals neither (a disk may not tell them apart): what may come in, and have a report
 *   CAR_FILES        the names
 */
const path = require('path');

let F;
try {
    F = require(path.join(__dirname, '..', '..', 'shared', 'rec_format.js'));
} catch (e) {
    const err = new Error('shared/rec_format.js is missing next to server/: build from the repo root (docker compose -f server/compose.yaml up -d --build)');
    err.code = 'config';
    throw err;
}

const CAR_FILES = ['prices', 'wheels', 'health', 'records'];
const isTrip = (id) => typeof id === 'string' && F.TRIP_RE.test(id) && CAR_FILES.indexOf(id.toLowerCase()) < 0;

module.exports = Object.assign({}, F, { CAR_FILES, isTrip });
