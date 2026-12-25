// Saving by itself. Every change goes at once into this browser's own copy and two seconds later to the server; the copy goes away
// when the server has said «saved». So whatever happens (no connection, the session over, the window closed), nothing drawn is lost.
//
//   saved    the server has it              dirty    changed, will be saved in a moment
//   saving   on its way                     offline  no connection: tried again by itself, the copy is here
//   login    the session is over            newer    another window saved after this one: he chooses
//   gone     deleted elsewhere: only a copy can be saved
//   bad      the server refused; `text` says why. The next change tries again
//
// A save that ended without an answer may have been made all the same. So the very same drawing is sent once more before anything newer: the
// server answers «saved» to one it has (server/DASH.md), where a newer one would look to it like another window's. And the first save of
// a new dashboard carries an id of our own, made from its copy's name, or a second try would make a second dashboard.
//
// No React and no page here: what it needs comes in, tools/dash_edit_check.js gives it a false server and a false clock.
import type { Doc } from 'car:dash';

export type SaveState = 'saved' | 'dirty' | 'saving' | 'offline' | 'login' | 'newer' | 'gone' | 'bad';
export type Answer = { ok: true; id: string; n: number; car: string } | { ok: false; error: string; text: string; n?: number };
export interface SaverIo {
  save(id: string, base: number, car: string, doc: Doc): Promise<Answer>;
  /** The file as it is now, with its little picture when there is one. */
  file(): Promise<Doc> | Doc;
  /** The same without waiting, for this browser's copy. */
  draft(): Doc;
  keep(name: string, copy: { id: string; n: number; doc: Doc }): boolean;
  drop(name: string): void;
  /** name: where its copy lies while there is no id. */
  tell(s: { state: SaveState; text: string; id: string; n: number; kept: boolean; name: string }): void;
  timer(fn: () => void, ms: number): () => void;
}
export const WAIT = 2000, AGAIN = [3000, 6000, 12000, 30000];

export class Saver {
  id: string;
  n: number;
  car: string;
  /** The copy's name while there is no id: «new-…». */
  name: string;
  state: SaveState = 'saved';
  text = '';
  /** Whether this browser could keep its copy (a private window may refuse). */
  kept = true;
  private io: SaverIo;
  private seq = 0;             // changes made
  private done = 0;            // changes the server has
  private stop: (() => void) | null = null;
  private run: Promise<void> | null = null;
  private fails = 0;
  private lost: { doc: Doc; seq: number } | null = null;     // sent, and no answer came
  private dead = false;

  constructor(io: SaverIo, at: { id: string; n: number; car: string; name: string }) { this.io = io; this.id = at.id; this.n = at.n; this.car = at.car; this.name = at.id || at.name; }

  private say(state: SaveState, text = '') { this.state = state; this.text = text; this.io.tell({ state, text, id: this.id, n: this.n, kept: this.kept, name: this.name }); }
  private later(ms: number) { this.stop?.(); this.stop = this.dead ? null : this.io.timer(() => { this.stop = null; void this.go(); }, ms); }
  private keep() { this.kept = this.io.keep(this.name, { id: this.id, n: this.n, doc: this.io.draft() }); }
  get pending() { return this.seq !== this.done; }
  /** The id a new one asks for: the same as long as its copy has this name, after F5 too. */
  private get wanted() { return this.id || 'u_' + (this.name.replace(/^new-/, '').replace(/[^a-z0-9]/g, '') + '000000').slice(0, 6); }

  /** Something was drawn. */
  changed() {
    this.seq++;
    this.keep();
    if (this.state === 'newer' || this.state === 'gone') { this.say(this.state, this.text); return; }
    if (this.state !== 'offline' && this.state !== 'login') { this.say(this.run ? 'saving' : 'dirty'); this.later(WAIT); } else this.say(this.state);
  }

  /** Saves now what is not saved. -> whether the server has everything. */
  async flush(): Promise<boolean> {
    for (let i = 0; i < 3 && (this.run || this.pending); i++) {
      if (this.run) await this.run; else if (this.state === 'newer' || this.state === 'gone') return false; else await this.go();
      if (this.state === 'offline' || this.state === 'login' || this.state === 'bad') return !this.pending;
    }
    return !this.pending;
  }

  private go(): Promise<void> {
    if (this.run) return this.run;
    if (!this.pending) return Promise.resolve();
    this.stop?.(); this.stop = null;
    this.run = this.once().finally(() => { this.run = null; if (this.pending && this.state === 'dirty') this.later(WAIT); });
    return this.run;
  }
  private async once(): Promise<void> {
    const again = this.lost, seq = again ? again.seq : this.seq, id = this.wanted;
    if (this.state !== 'offline' && this.state !== 'login') this.say('saving');
    let a: Answer, doc = again && again.doc;
    try { a = await this.io.save(id, this.n, this.car, doc || (doc = await this.io.file())); } catch { a = { ok: false, error: 'offline', text: '' }; }
    if (a.ok || a.error !== 'login') this.lost = !a.ok && a.error === 'offline' && doc ? { doc, seq } : null;
    if (a.ok) {
      this.fails = 0;
      const was = this.name;
      this.id = a.id; this.n = a.n; this.car = a.car; this.name = a.id;
      this.done = seq;
      if (was !== this.name || !this.pending) this.io.drop(was);
      if (this.pending) { this.keep(); this.say('dirty'); } else this.say('saved');
      return again && this.pending ? this.once() : undefined;
    }
    if (a.error === 'offline' || a.error === 'login') { this.say(a.error, a.text); this.later(AGAIN[Math.min(this.fails++, AGAIN.length - 1)]!); return; }
    // a new one that is there already: a try before F5 made it, or another window with the same copy
    if (a.error === 'newer' && !this.id) { const was = this.name; this.id = this.name = id; this.keep(); this.io.drop(was); }
    if (a.error === 'newer' || a.error === 'gone') { this.say(a.error, a.text); return; }
    this.say('bad', a.text);
    if (a.error === 'storage' || a.error === 'server') this.later(30000);
  }

  /** The connection is back, or he logged in again elsewhere: no need to wait for the next try. */
  wake() { if ((this.state === 'offline' || this.state === 'login') && this.pending) void this.go(); }

  /** «Взять её»: the server's version was put into the window; what was drawn here is given up. */
  taken(n: number) { this.stop?.(); this.n = n; this.done = this.seq; this.lost = null; this.io.drop(this.name); this.say('saved'); }
  /** «Сохранить копией»: the same drawing as a new dashboard. */
  async asCopy(name: string): Promise<boolean> {
    this.stop?.(); this.stop = null;
    if (this.run) await this.run;
    const was = { id: this.id, n: this.n, name: this.name, state: this.state, text: this.text };
    this.id = ''; this.n = 0; this.name = name; this.lost = null;
    this.done = this.seq - 1;
    this.state = 'dirty';
    this.keep();
    await this.go();
    if (this.id) { this.io.drop(was.name); return true; }
    const refused = (this.state as SaveState) === 'bad' ? this.text : '';
    // no connection: it stays a copy to be saved; the server said no: back to the question
    if (refused) { this.io.drop(name); Object.assign(this, was); this.keep(); this.say(was.state, refused); }
    return !refused;
  }

  /** The window is here (again: a component may be mounted twice). */
  open() { this.dead = false; if (this.pending && !this.run) this.later(WAIT); }
  /** The window goes away. What is not saved is sent off without waiting; its copy stays until an answer. -> that save, or null. */
  close(): Promise<unknown> | null { const last = this.pending && this.state !== 'newer' && this.state !== 'gone' ? this.flush() : null; this.stop?.(); this.stop = null; this.dead = true; return last; }
}
