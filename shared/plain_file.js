'use strict';
/**
 * plain_file.js - the kit's reading and writing in folders that every app of the car can write to (kit/runtime/plain_file.js says what it does),
 * for the files of shared/. In the package the kit lies beside them, in the repository at kit/runtime.
 */
let kit;
try { kit = require('./kit/plain_file'); } catch (e) { kit = require('../kit/runtime/plain_file'); }
module.exports = kit;
