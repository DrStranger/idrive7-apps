// The modules vite-car.js serves: the car's own code and what stands round it on the page (src/dash/car/*.cjs).
// Only what engine.ts, compositor.ts and the editor use is typed; the rest of the car's code stays plain JavaScript.

declare module 'car:world' {
  export interface Clock { now: number; start: number; advance(ms: number): void; clear(): void }
  const world: {
    Clock: new (now: number) => Clock;
    use<T>(clock: Clock, fn: () => T): T;
    setInterval: (fn: () => void, ms: number) => unknown;
    clearInterval: (h: unknown) => void;
  };
  export default world;
}

declare module 'car:client' {
  export interface Box { x: number; y: number; w: number; h: number }
  export interface Layer {
    ref: number; kind: 'image' | 'effect' | 'asset'; seq: number;
    o: Box & { klass?: string; z?: number; visible?: boolean; opacity?: number; exclusive?: boolean; fs?: string; time?: boolean; sampling?: string };
    pw: number; ph: number; depth: 1 | 4; buf: Uint8Array | null; patches: (Box & { px: Uint8Array })[] | null; filled: boolean;
    uniforms: Record<string, { v: number[]; n: number }>; binds: Record<string, number>; stamp: number; gl: unknown;
  }
  export interface Host extends Box { target: string; into: string; src_x: number; src_y: number; src_w: number; src_h: number }
  export interface Client { layers: Map<number, Layer>; hosts: Map<string, Host>; holes: (Box | null)[]; sent: number; changes: number }
  const mod: { ClusterRender: { taken(l: Layer): void; tap: ((no: number, name: string, args: unknown[]) => void) | null } };
  export default mod;
}

declare module 'car:rig' {
  import type { Clock } from 'car:world';
  import type { Client } from 'car:client';
  /** What the car is doing, for «Когда показывать»: mode is one of shared/dash's eight or '' (as the drive goes); left out: '', music, warm, no more. */
  export interface CarState { mode?: string; media?: boolean; cold?: boolean; full?: boolean; run?: boolean }
  export interface Rig {
    clock: Clock; hud: { clients: Client[]; widgets: Map<string, { w: { id: string } }> }; at: number; way: number; rate: number; lines: string[]; name: string;
    start(io: unknown): void; stop(): void; step(ms: number): void; play(on: boolean): void; seek(at: number): void;
    show(name: string, layout: object, theme: object | null): void; setting(k: string, v: unknown): void;
    setMap(on: boolean): void; setWarning(k: string): void; setCamera(k: string | boolean): void; setNight(on: boolean): void; setState(s: CarState): void; problem(): string;
  }
  const Rig: {
    new (o: { clock: Clock; name: string; layout: object; theme: object | null; settings?: Record<string, unknown>; dataDir?: string; put(name: string, text: string): void }): Rig;
    SHOW_MS: number;
  };
  export default Rig;
}

declare module 'car:pack' {
  const pack: { put(rel: string, v: unknown): void; has(rel: string): boolean; missed: Set<string> };
  export default pack;
}

declare module 'car:files' {
  const files: { put(file: string, text: string): void; drop(file: string): void };
  export default files;
}

/** shared/dash, the dashboard file's format: the same check() and compile() as in the car and on the server. */
declare module 'car:dash' {
  export interface Rect { x: number; y: number; w: number; h: number }
  export interface Source { id: string; name: string; unit: string; unitName: string; decimals: number; min: number; max: number; token: string; signal: string | null; unitText: string | null; wide: string | null; [k: string]: unknown }
  export interface Face { id: string; name: string; letters: string; sizes: number[]; max: number; [k: string]: unknown }
  export interface Shape { id: string; name: string; w: number; h: number; part: [number, number, number, number] }
  export interface Option { id: string | number; name: string }
  export interface Key {
    kind: 'int' | 'number' | 'text' | 'color' | 'enum' | 'bool' | 'source' | 'font' | 'zones' | 'pos';
    name: string; def?: unknown; required?: boolean; min?: number; max?: number; step?: number; options?: Option[];
  }
  export interface Condition { mode?: string[]; is?: string; not?: boolean }
  export interface Font { face: string; px: number }
  export interface Zone { from: number; color: string }
  /** Any element: its type says which of the other keys it has (ELEMENTS). A rim has no place, a map no size. */
  export interface Element { id: string; type: string; x?: number; y?: number; w?: number; h?: number; group?: string; when?: Condition[]; [k: string]: unknown }
  export interface Group { id: string; name: string; when?: Condition[] }
  export interface Doc {
    format: string; v: number; need: string[]; id: string; rev: number; name: string; from?: string; for: string; size: [number, number]; strip: string;
    palette: Record<string, string>; alert?: Partial<Rect>; groups?: Group[]; elements: Element[]; edit?: unknown; thumb?: string;
  }
  export interface Trouble { code: string; element: string | null; path: string; text: string }
  export interface Cost { layers: number; conns: number[]; area: number; shader: number; pixels: number; fonts: number; moving: number; flow: number; big: number; share: number; tight: string; blame: string | null }
  export interface Verdict { ok: boolean; errors: Trouble[]; warnings: Trouble[]; cost: Cost }
  const dash: {
    FORMAT: string; V: number; SIZE: [number, number]; NEEDS: string[];
    SOURCES: Source[]; FACES: Face[]; SHAPES: Shape[]; ICONS: string[]; ICON_NAMES: Record<string, string>;
    CONDITIONS: { modes: Option[]; is: { id: string; name: string; when: string; not: string }[] };
    ELEMENTS: Record<string, { name: string; need: string | null; keys: Record<string, Key> }>; COMMON: Record<string, string>;
    PALETTE: Record<string, { name: string; required: boolean; def: string }>; ROLES: { id: string; name: string }[]; HOT: string; LIMITS: Record<string, number>;
    ALERT: Rect; THUMB: [number, number];
    PLACES: { field: number; hood: [number, number][]; belt: Rect; gear: Rect; camera: Rect };
    RIM: Record<string, unknown>; ID: RegExp; DASH_ID: RegExp;
    check(doc: unknown): Verdict;
    parse(text: string): { doc: Doc | null; bad: Trouble | null };
    /** Only for a document check() passes. */
    compile(doc: unknown, o?: { plan?: unknown }): { layout: object; theme: object; notes: unknown[] };
    blank(id?: string): Doc;
    needOf(elements: Element[]): string[];
  };
  export default dash;
}

/** The dashboards one begins from (src/dash/templates/t_*.json), as they are written there. */
declare module 'car:templates' {
  const templates: import('car:dash').Doc[];
  export default templates;
}

declare module 'car:fonts' {
  const fonts: { sheets: Record<string, string>; kit: Record<string, string>; notice: string };
  export default fonts;
}
