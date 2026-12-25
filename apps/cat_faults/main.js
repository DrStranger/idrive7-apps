'use strict';
/**
 * Faults («Ошибки»): reads what the car's control units have stored, says what we know about it, and clears it when the
 * driver has confirmed it. An app of its own on purpose: Cat Clusters cannot write anything to the car, and this app does
 * nothing in the background: it is not started with the car, and with its page closed it sends nothing.
 *
 *   uds.js      the head unit's diagnostic transport; a module sends only through a port with its own list
 *   link.js     the reads          clear.js   the clear, its gate and its token (the only thing that writes)
 *   car_state.js speed, engine, ignition      screen.js  is the page open and in front
 *   history.js  what is remembered            handoff.js the list for the owner's own server, its texts back
 *   model.js    what the buttons do           page.js    the page       demo.js  the example
 */
const mgu = require('./kit/mgu');
const { Uds } = require('./uds');
const { CarState } = require('./car_state');
const { Link } = require('./link');
const { Clear } = require('./clear');
const { History } = require('./history');
const { Handoff } = require('./handoff');
const { Screen } = require('./screen');
const { Model } = require('./model');
const { Page } = require('./page');

mgu.run({
    async start(ctx) {
        const { log, signals, settings, dataDir } = ctx;
        let model = null, page = null;
        const screen = new Screen(ctx.ui, (open) => { if (model) { if (open) model.opened(); else model.closed(); } });
        const uds = new Uds(signals, log), car = new CarState(signals, log);
        const history = new History(dataDir, log), handoff = new Handoff({ dataDir, log });
        const link = new Link({ uds, car, screen, log });
        const clear = new Clear({ uds, car, link, history, screen, log });
        let clock = null;
        try { clock = new (require('./car_clock'))({ hub: signals, settings, dataDir, log }); } catch (e) { log.warn('clock: ' + e); }
        // told to end in the middle of a clear: a unit in its extended session is told to leave it (the kit gives 200 ms)
        if (ctx.app && typeof ctx.app.on === 'function') ctx.app.on('shutdown', () => clear.leave());
        model = new Model({ link, clear, history, handoff, car, screen, settings, log, changed: () => { if (page) page.kick(); } });
        page = new Page(ctx, model, { clock, version: ctx.spec.version });
        page.start();
        await Promise.all([uds.init(), car.start()]);
        screen.start();
        page.kick();
    },
});
