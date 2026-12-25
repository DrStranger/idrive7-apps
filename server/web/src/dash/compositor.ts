// The live picture's drawing: what the engine described (src/dash/car/client.cjs holds its layers) put on one WebGL
// canvas of the cluster's own 1920x720. Grown out of the bench studio's compositor (bench/studio/compositor.js, ours),
// which draws each effect on a canvas of its own and stacks them in 2D; here every layer is one quad drawn straight
// onto the picture, so a frame costs what the shaders cost and nothing is copied.
//
// As the car's renderer does it: the layers in the order of their class (ambient, content, overlay, alert), then z,
// then when they were made; an effect is the car's own fragment shader over its rectangle, v_uv from the top left,
// colours with straight (not premultiplied) alpha; an asset is a glyph atlas a shader reads. Black behind it all.
//
// The phone's map is not ours to show: where the engine opens a window for it, a made-up street plan moves by.
import client, { type Box, type Client, type Host, type Layer } from 'car:client';

export const W = 1920, H = 720;
const ORDER: Record<string, number> = { ambient: 0, content: 1, overlay: 2, alert: 3 };

const VS = `attribute vec2 a_pos; varying vec2 v_uv; uniform vec4 c_box;
void main() {
  v_uv = a_pos;                                    /* 0,0 is the top left, as the car's renderer has it */
  vec2 p = (c_box.xy + a_pos * c_box.zw) / vec2(${W}.0, ${H}.0);
  gl_Position = vec4(p.x * 2.0 - 1.0, 1.0 - p.y * 2.0, 0.0, 1.0);
}`;
const IMAGE = 'precision mediump float; varying vec2 v_uv; uniform sampler2D u_px; void main() { gl_FragColor = texture2D(u_px, v_uv); }';
const BLACK = 'precision mediump float; void main() { gl_FragColor = vec4(0.0, 0.0, 0.0, 1.0); }';
// the street plan: a square tile that repeats, slid down by the road driven; the route and the arrow stand still
const MAP = `precision highp float; varying vec2 v_uv; uniform sampler2D u_px; uniform vec4 u_src; uniform float u_way;
float seg(vec2 p, vec2 a, vec2 b) { vec2 d = b - a; return length(p - a - d * clamp(dot(p - a, d) / dot(d, d), 0.0, 1.0)); }
void main() {
  vec2 p = u_src.xy + v_uv * u_src.zw;             /* the phone's own pixels, 1088x480, the arrow at 535,350 */
  vec3 c = texture2D(u_px, (vec2(p.x - 535.0, p.y - u_way) * 1.5 + vec2(535.0, 0.0)) / 1024.0).rgb;
  float r = seg(p, vec2(535.0, 350.0), vec2(535.0, -20.0));
  c = mix(c, vec3(0.16, 0.42, 0.93), smoothstep(8.0, 6.5, r));
  vec2 q = p - vec2(535.0, 350.0);
  c = mix(c, vec3(1.0), smoothstep(25.0, 23.5, length(q)));
  float k = max(abs(q.x) * 1.9 - (q.y + 18.0) * 0.95, q.y - 14.0 + abs(q.x) * -0.45);
  c = mix(c, vec3(0.10, 0.45, 0.91), smoothstep(1.2, 0.0, k));
  gl_FragColor = vec4(c, 1.0);
}`;

interface Uniform { name: string; loc: WebGLUniformLocation; type: number; size: number; width: number; seen: number }
interface Program { prog: WebGLProgram; box: WebGLUniformLocation | null; uniforms: Uniform[]; samplers: { name: string; loc: WebGLUniformLocation }[]; last: Layer | null }
interface Tex { tex: WebGLTexture; stamp: number; age: number }

/** What the page's switches put round the engine's picture. */
export interface Around { night: boolean; way: number }

export class Compositor {
  readonly canvas: HTMLCanvasElement;
  /** WebGL's own words about a shader that does not compile, for the page's console; the layer is left out. */
  readonly notes: string[] = [];
  lost = false;
  private gl: WebGLRenderingContext;
  private quad: WebGLBuffer | null = null;
  private programs = new Map<string, Program | null>();
  private textures = new Map<Layer, Tex>();
  private tiles: { day?: WebGLTexture; night?: WebGLTexture } = {};
  private age = 0;
  private onLost = (e: Event) => { e.preventDefault(); this.lost = true; };
  private onBack = () => { this.lost = false; this.forget(); this.setup(); };

  /** Throws when the browser has no WebGL. */
  constructor(canvas: HTMLCanvasElement) {
    this.canvas = canvas;
    canvas.width = W; canvas.height = H;
    const gl = canvas.getContext('webgl', { alpha: false, antialias: false, depth: false, stencil: false, preserveDrawingBuffer: false, powerPreference: 'high-performance' });
    if (!gl) throw new Error('no-webgl');
    this.gl = gl;
    canvas.addEventListener('webglcontextlost', this.onLost);
    canvas.addEventListener('webglcontextrestored', this.onBack);
    this.setup();
  }

  private setup() {
    const gl = this.gl;
    this.quad = gl.createBuffer();
    gl.bindBuffer(gl.ARRAY_BUFFER, this.quad);
    gl.bufferData(gl.ARRAY_BUFFER, new Float32Array([0, 0, 1, 0, 0, 1, 1, 1]), gl.STATIC_DRAW);
    gl.enableVertexAttribArray(0);
    gl.vertexAttribPointer(0, 2, gl.FLOAT, false, 0, 0);
    gl.pixelStorei(gl.UNPACK_ALIGNMENT, 1);
    gl.disable(gl.DEPTH_TEST);
    gl.enable(gl.BLEND);
    // straight alpha over an opaque picture
    gl.blendFuncSeparate(gl.SRC_ALPHA, gl.ONE_MINUS_SRC_ALPHA, gl.ONE, gl.ONE_MINUS_SRC_ALPHA);
    gl.viewport(0, 0, W, H);
  }

  private forget() { this.programs.clear(); this.textures.clear(); this.tiles = {}; }

  private program(fs: string): Program | null {
    const had = this.programs.get(fs);
    if (had !== undefined) return had;
    const gl = this.gl;
    const mk = (type: number, src: string) => { const s = gl.createShader(type)!; gl.shaderSource(s, src); gl.compileShader(s); return s; };
    const v = mk(gl.VERTEX_SHADER, VS), f = mk(gl.FRAGMENT_SHADER, fs), prog = gl.createProgram()!;
    gl.attachShader(prog, v); gl.attachShader(prog, f);
    gl.bindAttribLocation(prog, 0, 'a_pos');
    gl.linkProgram(prog);
    let out: Program | null = null;
    if (gl.getProgramParameter(prog, gl.LINK_STATUS)) {
      const uniforms: Uniform[] = [], samplers: Program['samplers'] = [];
      const width: Record<number, number> = { [gl.FLOAT]: 1, [gl.FLOAT_VEC2]: 2, [gl.FLOAT_VEC3]: 3, [gl.FLOAT_VEC4]: 4, [gl.FLOAT_MAT4]: 16 };
      const n = gl.getProgramParameter(prog, gl.ACTIVE_UNIFORMS) as number;
      for (let i = 0; i < n; i++) {
        const info = gl.getActiveUniform(prog, i)!, name = info.name.replace(/\[0\]$/, ''), loc = gl.getUniformLocation(prog, info.name);
        if (!loc || name === 'c_box') continue;
        if (info.type === gl.SAMPLER_2D) samplers.push({ name, loc });
        else if (width[info.type]) uniforms.push({ name, loc, type: info.type, size: info.size, width: width[info.type]!, seen: -1 });
      }
      out = { prog, box: gl.getUniformLocation(prog, 'c_box'), uniforms, samplers, last: null };
    } else if (!gl.isContextLost()) {
      this.notes.push('shader: ' + (gl.getShaderInfoLog(f) || gl.getProgramInfoLog(prog) || '?').slice(0, 300));
    }
    gl.deleteShader(v); gl.deleteShader(f);
    this.programs.set(fs, out);
    return out;
  }

  /** A layer's pixels as a texture, only what changed since the last time sent again. */
  private texture(l: Layer, unit: number): boolean {
    const gl = this.gl;
    let t = this.textures.get(l);
    gl.activeTexture(gl.TEXTURE0 + unit);
    const format = l.depth === 1 ? gl.LUMINANCE : gl.RGBA;
    if (!t) {
      t = { tex: gl.createTexture()!, stamp: -1, age: 0 };
      this.textures.set(l, t);
      gl.bindTexture(gl.TEXTURE_2D, t.tex);
      const f = l.o.sampling === 'nearest' ? gl.NEAREST : gl.LINEAR;
      gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MIN_FILTER, f);
      gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MAG_FILTER, f);
      gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_S, gl.CLAMP_TO_EDGE);
      gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_T, gl.CLAMP_TO_EDGE);
    } else gl.bindTexture(gl.TEXTURE_2D, t.tex);
    t.age = this.age;
    if (t.stamp !== l.stamp) {
      if (t.stamp < 0) gl.texImage2D(gl.TEXTURE_2D, 0, format, l.pw, l.ph, 0, format, gl.UNSIGNED_BYTE, l.buf);
      else if (!l.patches) gl.texSubImage2D(gl.TEXTURE_2D, 0, 0, 0, l.pw, l.ph, format, gl.UNSIGNED_BYTE, l.buf);
      else for (const p of l.patches) gl.texSubImage2D(gl.TEXTURE_2D, 0, p.x, p.y, p.w, p.h, format, gl.UNSIGNED_BYTE, p.px);
      t.stamp = l.stamp;
      client.ClusterRender.taken(l);
    }
    return true;
  }

  private box(p: Program, b: Box) { this.gl.uniform4f(p.box, b.x, b.y, b.w, b.h); }

  private set(u: Uniform, v: Float32Array) {
    const gl = this.gl;
    if (u.type === gl.FLOAT) gl.uniform1fv(u.loc, v);
    else if (u.type === gl.FLOAT_VEC2) gl.uniform2fv(u.loc, v);
    else if (u.type === gl.FLOAT_VEC3) gl.uniform3fv(u.loc, v);
    else if (u.type === gl.FLOAT_VEC4) gl.uniform4fv(u.loc, v);
    else gl.uniformMatrix4fv(u.loc, false, v);
  }

  private effect(l: Layer, layers: Map<number, Layer>, seconds: number) {
    const p = this.program(l.o.fs || '');
    if (!p) return;
    const gl = this.gl;
    gl.useProgram(p.prog);
    this.box(p, l.o);
    // one program serves every layer with the same shader: on a change of layer all of its values go up again, and a
    // value this layer never got is 0, as in the car
    const fresh = p.last !== l;
    p.last = l;
    for (const u of p.uniforms) {
      if (u.name === 'u_time' && l.o.time) { gl.uniform1f(u.loc, seconds); continue; }
      const e = l.uniforms[u.name];
      if (!fresh && u.seen === (e ? e.n : 0)) continue;
      u.seen = e ? e.n : 0;
      const v = new Float32Array(u.size * u.width);
      if (e) for (let i = 0; i < v.length && i < e.v.length; i++) v[i] = e.v[i]!;
      this.set(u, v);
    }
    let unit = 0;
    for (const s of p.samplers) {
      const a = layers.get(l.binds[s.name] ?? -1);
      if (!a || !a.buf) continue;
      this.texture(a, unit);
      gl.uniform1i(s.loc, unit++);
    }
    gl.drawArrays(gl.TRIANGLE_STRIP, 0, 4);
  }

  /** Something on it moves by itself (a shader with time), so it is drawn anew every frame. */
  static moves(clients: Client[]): boolean {
    for (const c of clients) { if (c.hosts.has('map')) return true; for (const l of c.layers.values()) if (l.kind === 'effect' && l.o.time && l.o.visible !== false) return true; }
    return false;
  }

  /** Draws the picture as the engine has it now. seconds: the shaders' time. */
  draw(clients: Client[], seconds: number, around: Around) {
    const gl = this.gl;
    if (this.lost || gl.isContextLost()) return;
    this.age++;
    gl.clearColor(0, 0, 0, 1);
    gl.clear(gl.COLOR_BUFFER_BIT);
    for (const c of clients) for (const h of c.hosts.values()) if (h.target === 'map' && h.into === 'panel') this.map(h, around);
    const list: { l: Layer; c: Client }[] = [];
    for (const c of clients) for (const l of c.layers.values()) if (l.kind !== 'asset' && l.o.visible !== false && (l.kind === 'effect' || l.filled)) list.push({ l, c });
    list.sort((a, b) => (ORDER[a.l.o.klass || 'content']! - ORDER[b.l.o.klass || 'content']!) || ((a.l.o.z || 0) - (b.l.o.z || 0)) || (a.l.seq - b.l.seq));
    for (const { l, c } of list) {
      if (l.kind === 'effect') { this.effect(l, c.layers, seconds); continue; }
      const p = this.program(IMAGE);
      if (!p) continue;
      gl.useProgram(p.prog);
      this.box(p, l.o);
      this.texture(l, 0);
      if (p.samplers[0]) gl.uniform1i(p.samplers[0].loc, 0);
      gl.drawArrays(gl.TRIANGLE_STRIP, 0, 4);
    }
    // the holes for BMW's own lamps: nothing of ours in them, and on this page nothing of BMW's either
    const black = this.program(BLACK);
    for (const c of clients) for (const r of c.holes) if (r && black) { gl.useProgram(black.prog); this.box(black, r); gl.drawArrays(gl.TRIANGLE_STRIP, 0, 4); }
    // the textures of layers that are gone (a rebuild makes them all anew); an atlas nobody read this time stays while its layer does
    if (this.textures.size) {
      const alive = new Set<Layer>();
      for (const c of clients) for (const l of c.layers.values()) alive.add(l);
      for (const [l, t] of this.textures) if (!alive.has(l)) { gl.deleteTexture(t.tex); this.textures.delete(l); for (const p of this.programs.values()) if (p && p.last === l) p.last = null; }
    }
  }

  private map(h: Host, around: Around) {
    const gl = this.gl, p = this.program(MAP);
    if (!p) return;
    gl.useProgram(p.prog);
    this.box(p, h);
    gl.activeTexture(gl.TEXTURE0);
    const when = around.night ? 'night' : 'day', had = this.tiles[when], tile = had || gl.createTexture()!;
    gl.bindTexture(gl.TEXTURE_2D, tile);
    if (!had) {
      this.tiles[when] = tile;
      gl.texImage2D(gl.TEXTURE_2D, 0, gl.RGBA, gl.RGBA, gl.UNSIGNED_BYTE, streets(TOWN[when]));
      gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_S, gl.REPEAT);
      gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_T, gl.REPEAT);
      gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MAG_FILTER, gl.LINEAR);
      gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MIN_FILTER, gl.LINEAR_MIPMAP_LINEAR);
      gl.generateMipmap(gl.TEXTURE_2D);
    }
    const v: Record<string, number[]> = { u_src: [h.src_x, h.src_y, h.src_w, h.src_h], u_way: [around.way % (1024 / 1.5)] };
    for (const u of p.uniforms) this.set(u, new Float32Array(v[u.name] || [0]));
    if (p.samplers[0]) gl.uniform1i(p.samplers[0].loc, 0);
    gl.drawArrays(gl.TRIANGLE_STRIP, 0, 4);
  }

  /** Gives everything back to the browser, its context too (a page may have some sixteen of them). */
  destroy() {
    this.canvas.removeEventListener('webglcontextlost', this.onLost);
    this.canvas.removeEventListener('webglcontextrestored', this.onBack);
    const gl = this.gl;
    for (const t of this.textures.values()) gl.deleteTexture(t.tex);
    for (const p of this.programs.values()) if (p) gl.deleteProgram(p.prog);
    for (const t of Object.values(this.tiles)) gl.deleteTexture(t);
    gl.deleteBuffer(this.quad);
    this.forget();
    gl.getExtension('WEBGL_lose_context')?.loseContext();
  }
}

/** The street plan's colours, as a phone's map has them by day and at night. */
const TOWN = {
  day: { ground: '#e9e7e2', park: '#c5e3bf', water: '#a9d3ea', edge: '#d3d0ca', street: '#ffffff', mainEdge: '#e0c98f', main: '#fbe7ad' },
  night: { ground: '#1b2430', park: '#1f3a33', water: '#152f4d', edge: '#151c26', street: '#3a4657', mainEdge: '#151c26', main: '#5a6473' },
};

/** A made-up town, 1024x1024, whose edges meet: blocks, a park, a river, streets. No place on earth. */
function streets(t: (typeof TOWN)['day']): HTMLCanvasElement {
  const c = document.createElement('canvas'), N = 1024;
  c.width = N; c.height = N;
  const g = c.getContext('2d')!;
  g.fillStyle = t.ground; g.fillRect(0, 0, N, N);
  // each thing nine times, so what leaves at one side comes in at the other
  const path = (pts: number[][]) => { g.beginPath(); pts.forEach(([x, y], i) => (i ? g.lineTo(x!, y!) : g.moveTo(x!, y!))); };
  const everywhere = (draw: () => void) => { for (let i = -1; i < 2; i++) for (let j = -1; j < 2; j++) { g.save(); g.translate(i * N, j * N); draw(); g.restore(); } };
  const lines = (list: number[][][], w: number, color: string) => list.forEach((pts) => everywhere(() => {
    g.strokeStyle = color; g.lineWidth = w; g.lineCap = 'butt'; g.lineJoin = 'round';
    path(pts); g.stroke();
  }));
  const block = (pts: number[][]) => everywhere(() => { g.fillStyle = t.park; path(pts); g.closePath(); g.fill(); });
  block([[640, 120], [900, 80], [960, 300], [700, 360]]);
  block([[60, 640], [300, 600], [330, 860], [90, 900]]);
  // across and down: each ends at the height (the place) it began at, a little past the edge, so the tiles join
  const across = (y: number, ...mid: number[][]) => [[-8, y], ...mid, [N + 8, y]];
  const down = (x: number, ...mid: number[][]) => [[x, -8], ...mid, [x, N + 8]];
  lines([across(330, [220, 400], [430, 360], [760, 470])], 46, t.water);
  const side = [across(90, [500, 70]), across(230, [400, 200], [820, 215]), across(560, [300, 540], [700, 575]), across(700, [600, 730]), across(930, [350, 950]),
    down(110, [80, 520]), down(270, [300, 480]), down(410, [395, 700]), down(690, [665, 400]), down(820, [850, 640]), down(950, [935, 300])];
  lines(side, 13, t.edge);
  lines(side, 10, t.street);
  const main = [across(460, [480, 435]), across(820, [700, 845]), down(535)];
  lines(main, 24, t.mainEdge);
  lines(main, 19, t.main);
  return c;
}
