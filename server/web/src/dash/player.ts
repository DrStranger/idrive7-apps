// The live picture's player, without React: stage.tsx is this in a component. It fetches the engine when first asked,
// keeps one loop on the browser's frames while there is something to see, and gives everything back at the end.
//
// Cards. A list of dashboards wants a picture of each, and a browser gives a page some sixteen WebGL canvases, so the
// cards have none: picture() draws each once on one hidden canvas, one after another, and hands back an image.
import type { CarState } from 'car:rig';
import type { Camera, Dash, Engine, Warning } from './engine';

export type { Camera, Dash, Warning } from './engine';
export type { CarState } from 'car:rig';

type Mod = typeof import('./engine');
let mod: Promise<Mod> | null = null;
/** The engine's chunk, fetched once. */
export function engine(): Promise<Mod> {
  if (!mod) { mod = import('./engine'); mod.catch(() => { mod = null; }); }
  return mod;
}

export type Trouble = 'webgl' | 'fonts' | 'layout' | 'load';
/** What the page says about it. */
export const TROUBLE: Record<Trouble, string> = {
  webgl: 'Браузер не показывает живую картинку: в нём выключена графика WebGL.',
  fonts: 'Не удалось загрузить шрифты. Проверьте связь и откройте страницу ещё раз.',
  layout: 'Эти приборы нарисовать не получилось.',
  load: 'Не удалось загрузить картинку. Проверьте связь и откройте страницу ещё раз.',
};
export function troubleOf(e: unknown): { code: Trouble; text: string; detail: string } {
  const c = (e as { code?: string } | null)?.code;
  const code: Trouble = c === 'webgl' || c === 'fonts' || c === 'layout' ? c : 'load';
  return { code, text: TROUBLE[code], detail: String((e as Error | null)?.message ?? e) };
}

/** What stands round the dashboard while it is tried. */
export interface Around { map?: boolean; warning?: Warning | boolean; camera?: Camera; night?: boolean; state?: CarState; settings?: Record<string, unknown> }
const same = (a?: CarState, b?: CarState) => JSON.stringify(a || {}) === JSON.stringify(b || {});
const warn = (w: Around['warning']): Warning => (w === true ? 'amber' : w || '');

export interface PlayerEvents {
  /** The first picture is there; again after an error, once a picture is back. */
  ready?(): void;
  /** The drive's place, ms, some ten times a second while it plays. */
  time?(ms: number): void;
  error?(e: { code: Trouble; text: string; detail: string }): void;
}

export class Player {
  private e: Engine | null = null;
  private raf = 0;
  private last = 0;
  private told = 0;
  private playing = false;
  private gone = false;
  private next: Dash | null = null;
  private around: Around = {};
  private seen = true;
  private watch: IntersectionObserver | null = null;
  private canvas: HTMLCanvasElement;
  private events: PlayerEvents;
  /** Frames drawn and the ms they took, for whoever measures. */
  readonly stats = { frames: 0, drawMs: 0, shows: 0, showMs: 0 };

  constructor(canvas: HTMLCanvasElement, dash: Dash, around: Around, events: PlayerEvents) {
    this.canvas = canvas;
    this.events = events;
    this.around = around;
    void this.open(dash);
  }

  private async open(dash: Dash) {
    try {
      const m = await engine();
      if (this.gone) return;
      const settings = this.around.settings;
      const e = await m.Engine.open(this.canvas, dash, settings);
      if (this.gone) { e.destroy(); return; }
      this.e = e;
      const a = this.around;
      this.around = { settings };                     // the engine was opened with these
      this.set(a);
      e.play(this.playing);
      if (this.wantedAt !== null) this.seek(this.wantedAt);
      const next = this.next;
      this.next = null;
      if (next && next !== dash) this.show(next);
      e.draw(true);
      if (e.bad && !this.next) this.fail(e.bad); else { this.bad = false; this.events.ready?.(); }
      // out of the window it stands still: nothing to see, nothing to spend
      this.watch = new IntersectionObserver((l) => { this.seen = l.some((x) => x.isIntersecting); if (this.seen) this.loop(); });
      this.watch.observe(this.canvas);
      this.loop();
    } catch (e) { this.fail(e); this.failed = true; const next = this.next; this.next = null; if (next && next !== dash) this.show(next); }
  }
  /** open() came to nothing (no connection for the fonts, say): the next layout tries again. */
  private failed = false;
  private bad = false;
  private fail(e: unknown) { if (this.gone) return; this.bad = true; this.events.error?.(troubleOf(e)); }
  private fine() { if (this.bad && !this.gone) { this.bad = false; this.events.ready?.(); } }

  private loop() {
    if (this.raf || !this.e || this.gone || !this.seen) return;
    this.last = performance.now();
    const step = (now: number) => {
      this.raf = 0;
      const e = this.e;
      if (!e || this.gone || !this.seen) return;
      const dash = this.next;
      if (dash) {
        this.next = null;
        const t = performance.now();
        if (e.ready(dash)) { try { e.showNow(dash); this.fine(); } catch (x) { this.fail(x); } } else e.show(dash).then(() => this.fine(), (x) => this.fail(x));
        this.stats.shows++; this.stats.showMs += performance.now() - t;
      }
      const t = performance.now();
      if (e.frame(now - this.last)) { this.stats.frames++; this.stats.drawMs += performance.now() - t; }
      this.last = now;
      if (this.playing && now - this.told >= 100) { this.told = now; this.events.time?.(e.at); }
      this.raf = requestAnimationFrame(step);
    };
    this.raf = requestAnimationFrame(step);
  }

  /** Another state of the dashboard: drawn on the next frame, and of many in one frame only the last. */
  show(dash: Dash) {
    if (this.failed && !this.gone) { this.failed = false; void this.open(dash); return; }
    this.next = dash;
    this.loop();
  }
  play(on: boolean) { this.playing = on; this.e?.play(on); }
  private wantedAt: number | null = null;
  seek(ms: number) { if (this.e) { this.wantedAt = null; this.e.seek(ms); this.loop(); } else this.wantedAt = ms; }
  get at() { return this.e ? this.e.at : this.wantedAt || 0; }
  /** The switches; one that is left out keeps its place. */
  set(a: Around) {
    const was = this.around, e = this.e;
    this.around = { ...was, ...a };
    if (!e) return;
    const n = this.around;
    if (n.settings && n.settings !== was.settings) for (const [k, v] of Object.entries(n.settings)) e.setting(k, v);
    if (!!n.night !== !!was.night) e.setNight(!!n.night);
    if (!!n.map !== !!was.map) e.setMap(!!n.map);
    if (warn(n.warning) !== warn(was.warning)) e.setWarning(warn(n.warning));
    if ((n.camera || false) !== (was.camera || false)) e.setCamera(n.camera || false);
    if (!same(n.state, was.state)) e.setState(n.state || {});
    this.loop();
  }
  /** How long the last change of the layout took to draw, ms: above some 50 an editor had better drag a ghost. */
  get showMs() { return this.e ? this.e.lastShow : 0; }
  get words() { return this.e ? this.e.words : []; }

  destroy() {
    this.gone = true;
    if (this.raf) cancelAnimationFrame(this.raf);
    this.raf = 0;
    this.watch?.disconnect();
    this.e?.destroy();
    this.e = null;
  }
}

/* ---------- pictures for cards ---------- */

let card: Engine | null = null, cardSet = '';
let line: Promise<unknown> = Promise.resolve();
let idle: ReturnType<typeof setTimeout> | undefined;

export interface PictureOptions extends Around { width?: number; at?: number; type?: 'image/webp' | 'image/png' }

/**
 * One still picture of a dashboard as a data: address, `width` pixels wide (640 by default), at `at` ms of the drive
 * (12 s by default: third gear, the needle on its way up). They are drawn in turn; the hidden canvas goes away ten
 * seconds after the last one. Rejects with the engine's error (troubleOf() has the words).
 */
export function picture(dash: Dash, o: PictureOptions = {}): Promise<string> {
  const job = line.then(async () => {
    clearTimeout(idle);
    const m = await engine(), at = o.at ?? 12000;
    // the settings stay with a car once told: another picture's own ones need another car
    const set = JSON.stringify(o.settings || {});
    if (card && set !== cardSet) { card.destroy(); card = null; }
    if (!card) { card = await m.Engine.open(document.createElement('canvas'), dash, o.settings); card.play(false); cardSet = set; if (card.bad) throw card.bad; } else await card.show(dash);
    card.setNight(!!o.night); card.setMap(!!o.map); card.setWarning(warn(o.warning)); card.setCamera(o.camera || false); card.setState(o.state || {});
    card.seek(at);
    return card.picture(o.width || 640, o.type);
  });
  line = job.catch(() => { card?.destroy(); card = null; }).then(() => {
    idle = setTimeout(() => { card?.destroy(); card = null; }, 10000);
  });
  return job;
}
