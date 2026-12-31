'use strict';
/**
 * steady.js - the kit's clock that is never set (kit/runtime/steady.js says what it is for), for the files of shared/ and the app. In the package the kit
 * lies beside them, in the repository at kit/runtime.
 */
let kit;
try { kit = require('./kit/steady'); } catch (e) { kit = require('../kit/runtime/steady'); }
module.exports = kit;
