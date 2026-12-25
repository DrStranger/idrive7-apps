// The car's own engine on the page: a layout goes in, the picture the car would show comes out. This file and all it
// imports (the engine, its shaders, the compositor: some 900 KB of the car's source) are one chunk, asked for only when
// a picture is wanted: player.ts and stage.tsx import it with import('./engine').
//
// What is real: everything the car runs to turn signals into a picture (shared/hud.js and what it requires). What is
// not: the signals (the minute of shared/demo_script.js, the drive the car's own «Показать» plays), the renderer
// (compositor.ts) and the phone's map. car/rig.cjs puts them together; tools/dash_stage_check.js plays the same drive
// in Node and in the built bundle and compares every message.
import world, { type Clock } from 'car:world';
import Rig, { type CarState } from 'car:rig';
import pack from 'car:pack';
import files from 'car:files';
import fonts from 'car:fonts';
import dash from 'car:dash';
import { Compositor, H, W } from './compositor';

/** One dashboard, as compile() gives it (shared/dash) or as the app's own layouts are (then no theme). */
export interface Dash {
  /** Its name for the engine: letters, digits, "-" and "_" (else the layout's own `name`). A built-in one's keeps its habits. */
  name?: string;
  layout: object;
  theme?: object | null;
}
export type Warning = '' | 'amber' | 'red';
/** true: a camera ahead under the limit; or one of the car's own five cases. */
export type Camera = boolean | 'point' | 'amber' | 'red' | 'avg' | 'redLight';

/** Why there is no picture: a code for the caller, the engine's own words for the console. */
export class StageError extends Error {
  readonly code: 'webgl' | 'fonts' | 'layout';
  constructor(code: 'webgl' | 'fonts' | 'layout', detail: string) { super(detail); this.code = code; }
}

export const SHOW_MS = Rig.SHOW_MS;
export const FONT_NOTICE = fonts.notice;
/** What the car itself puts over the cluster: the hood's line [x, y], the seat-belt lamp's box and BMW's own gear letter's. */
export const CAR_VIEW = { hood: dash.PLACES.hood, belt: dash.PLACES.belt, gear: dash.PLACES.gear };

/** Any noon will do: 15 June 2026, 12:08 on the picture's clock (the car's own time is not this page's business). */
const NOON = Date.UTC(2026, 5, 15, 12, 8, 0);
/** At most this much is played in one step, so a tab that comes back from the background does not run for a minute. */
const STEP_MAX = 250;

/* ---------- the font sheets ---------- */

const loading = new Map<string, Promise<void>>();
function fetchSheet(key: string, url: string, take: (text: string) => void): Promise<void> {
  let p = loading.get(key);
  if (!p) {
    p = fetch(url).then((r) => { if (!r.ok) throw new Error(key + ': ' + r.status); return r.text(); }).then(take);
    p.catch(() => loading.delete(key));      // tried again the next time it is asked for
    loading.set(key, p);
  }
  return p;
}

/** The sheets a layout names: every "font" and "fit" in it; a turn's picture has the kit's own two. */
export function sheetsOf(layout: object): { sheets: string[]; kit: string[] } {
  const sheets = new Set<string>(['head']);          // the engine keeps a place for its DEMO tag, in this one (demo_script.js)
  let nav = false;
  const walk = (o: unknown, key: string) => {
    if (typeof o === 'string') {
      const base = o.split('@')[0]!;                 // "ru_title@32" is cut from ru_title
      if (/font|fit/i.test(key) && fonts.sheets[base]) sheets.add(base);
      if (key === 'type' && o === 'nav') nav = true;
    } else if (Array.isArray(o)) o.forEach((x) => walk(x, key));
    else if (o && typeof o === 'object') for (const [k, v] of Object.entries(o)) walk(v, k);
  };
  walk(layout, '');
  return { sheets: [...sheets], kit: nav ? Object.keys(fonts.kit) : [] };
}
const relOf = (n: string) => 'fonts/' + n + '.json', kitOf = (n: string) => '/kit/fonts/' + n + '.json';
const kitHere = new Set<string>();
function ready(layout: object): boolean {
  const n = sheetsOf(layout);
  return n.sheets.every((x) => pack.has(relOf(x))) && n.kit.every((x) => kitHere.has(x));
}
/** Fetches what `layout` needs and is not here yet. */
async function fetchFor(layout: object) {
  const n = sheetsOf(layout);
  try {
    await Promise.all([
      ...n.sheets.map((x) => (pack.has(relOf(x)) ? null : fetchSheet(x, fonts.sheets[x]!, (t) => pack.put(relOf(x), JSON.parse(t))))),
      ...n.kit.map((x) => (kitHere.has(x) ? null : fetchSheet('kit ' + x, fonts.kit[x]!, (t) => { files.put(kitOf(x), t); kitHere.add(x); }))),
    ]);
  } catch (e) { throw new StageError('fonts', String(e)); }
}

/* ---------- one picture ---------- */

let engines = 0;

export class Engine {
  readonly canvas: HTMLCanvasElement;
  /** ms the last show() took on this machine. */
  lastShow = 0;
  private clock: Clock;
  private rig: InstanceType<typeof Rig>;
  private comp: Compositor;
  private no = ++engines;
  private wanted = 0;
  private drawn = '';
  private night = false;
  private gone = false;
  /** What is wrong with the layout now up, or null. open() leaves it here: the engine lives on, and the next layout may be good. */
  bad: StageError | null = null;

  /** Fetches the fonts, starts the car's engine on `canvas` and draws the first picture. Throws a StageError, but for a bad layout (`bad`). */
  static async open(canvas: HTMLCanvasElement, dash: Dash, settings?: Record<string, unknown>): Promise<Engine> {
    await fetchFor(dash.layout);
    return new Engine(canvas, dash, settings);
  }

  private constructor(canvas: HTMLCanvasElement, dash: Dash, settings?: Record<string, unknown>) {
    this.canvas = canvas;
    try { this.comp = new Compositor(canvas); } catch (e) { throw new StageError('webgl', String(e)); }
    this.clock = new world.Clock(NOON);
    const d = this.own(dash), dir = '/data' + this.no;
    try {
      this.rig = this.on(() => {
        const r = new Rig({ clock: this.clock, name: d.name, layout: d.layout, theme: d.theme, settings, dataDir: dir, put: (n, text) => files.put(dir + '/layouts/' + n + '.json', text) });
        r.start(world);
        return r;
      });
    } catch (e) { this.comp.destroy(); throw new StageError('layout', String(e)); }
    this.look();
    this.draw(true);
  }

  /** Every call into the car's code goes on this picture's own clock. */
  private on<T>(fn: () => T): T { return world.use(this.clock, fn); }

  /**
   * The name the engine knows it by, and its colours. compile()'s layouts bring their colours along; where a layout only
   * names them, they get a name of this picture's own: two pictures on a page may draw one dashboard in two states.
   */
  private own(dash: Dash): { name: string; layout: object; theme: object | null } {
    const l = dash.layout as { name?: unknown; theme?: unknown };
    const name = [dash.name, l.name].find((n): n is string => typeof n === 'string' && /^[a-z0-9_-]+$/i.test(n)) || 'page';
    if (!dash.theme || typeof l.theme !== 'string') return { name, layout: dash.layout, theme: null };
    return { name, layout: { ...dash.layout, theme: 'page_' + this.no }, theme: dash.theme };
  }

  /** The engine could not draw this layout and says why (in the car another one would show instead). */
  private look() {
    const why = this.rig.problem();
    this.bad = why ? new StageError('layout', why) : null;
  }

  /** Whether show() can draw this one at once (its fonts are here), without waiting. */
  ready(dash: Dash) { return ready(dash.layout); }

  /** The same picture with another layout, at once (the fonts are here: ready()); the drive goes on where it was. Throws `bad`. */
  showNow(dash: Dash) {
    if (this.gone) return;
    const t = performance.now(), d = this.own(dash);
    this.on(() => this.rig.show(d.name, d.layout, d.theme));
    this.drawn = '';
    this.lastShow = performance.now() - t;
    this.look();
    if (this.bad) throw this.bad;
  }
  /** showNow() after the fonts have come; a later call wins over an earlier one still waiting. */
  async show(dash: Dash) {
    const n = ++this.wanted;
    if (!ready(dash.layout)) { await fetchFor(dash.layout); if (n !== this.wanted || this.gone) return; }
    this.showNow(dash);
  }

  /** The place in the minute of the drive, ms from 0 to SHOW_MS. */
  get at() { return this.rig.at; }
  play(on: boolean) { this.on(() => this.rig.play(on)); }
  seek(ms: number) { this.on(() => this.rig.seek(ms)); this.drawn = ''; }
  setMap(on: boolean) { this.on(() => this.rig.setMap(on)); this.drawn = ''; }
  setWarning(k: Warning) { this.on(() => this.rig.setWarning(k)); this.drawn = ''; }
  setCamera(k: Camera) { this.on(() => this.rig.setCamera(k)); this.drawn = ''; }
  setState(s: CarState) { this.on(() => this.rig.setState(s)); this.drawn = ''; }
  setNight(on: boolean) { this.night = on; this.on(() => this.rig.setNight(on)); this.drawn = ''; }
  /** One of the app's own settings (units, redline, warnOil, tempUnits, clock, …) by its name in the app. */
  setting(k: string, v: unknown) { this.on(() => this.rig.setting(k, v)); this.drawn = ''; }

  /** Lets `ms` of real time go by and draws when anything changed. false: nothing was drawn. */
  frame(ms: number): boolean {
    if (this.gone) return false;
    this.on(() => this.rig.step(Math.min(STEP_MAX, Math.max(0, ms))));
    return this.draw(false);
  }

  /** Draws the picture as it is now; without `force` only when it differs from the last one. */
  draw(force: boolean): boolean {
    const clients = this.rig.hud.clients;
    let key = '';
    for (const c of clients) key += c.changes + ',';
    if (!force && key === this.drawn && !Compositor.moves(clients)) return false;
    this.drawn = key;
    this.comp.draw(clients, (this.clock.now - this.clock.start) / 1000, { night: this.night, way: this.rig.way * 3 });
    return true;
  }

  /** What the engine and WebGL said against this layout (for the console, never for the page). */
  get words(): string[] { return [...this.comp.notes, ...this.rig.lines]; }

  /** The picture now, made `w` pixels wide, as a data: address (the page's policy has no blob:). */
  picture(w: number, type: 'image/webp' | 'image/png' = 'image/webp'): string {
    this.draw(true);
    const h = Math.round(w * H / W);
    // halved step by step: one jump from 1920 to 320 leaves out most of the thin lines
    let from: HTMLCanvasElement = this.canvas, fw = W, fh = H;
    while (fw / 2 > w) {
      const c = document.createElement('canvas');
      fw = Math.round(fw / 2); fh = Math.round(fh / 2);
      c.width = fw; c.height = fh;
      c.getContext('2d')!.drawImage(from, 0, 0, fw, fh);
      from = c;
    }
    const out = document.createElement('canvas');
    out.width = w; out.height = h;
    const g = out.getContext('2d')!;
    g.imageSmoothingQuality = 'high';
    g.drawImage(from, 0, 0, w, h);
    return out.toDataURL(type, 0.9);
  }

  destroy() {
    if (this.gone) return;
    this.gone = true;
    this.wanted++;
    this.on(() => this.rig.stop());
    this.comp.destroy();
  }
}
