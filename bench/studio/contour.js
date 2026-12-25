/**
 * contour.js - a hosted picture cut out by its host's contour, as a cluster-render with "host_contour" 2 draws it, for the
 * bench's two pages (page.html and compositor.js). Bench only: the car's cluster-render does this in its own shader.
 *
 *   lay(ctx, m, picture): the picture's part m.src_* stretched over m.x, m.y, m.w x m.h, laid on what ctx has there
 *   straight(ctx, W, H, m, picture, layers): the same and the app's own layers over it (layers(ctx) draws them), for a
 *     cluster that takes our whole picture and multiplies its colour by its alpha once more
 *
 * Inside the outline (d px, its corners rounded by m.contour_round) the picture has its colour, going to nothing on the
 * outline over m.contour_feather px and in the holes; it takes away of what lies under it as much, but over
 * m.contour_under px inside the outline less: m.contour_under_cover of it at the outline, rising to all; and the brightest
 * channel of a pixel is there m.contour_under_light at most, rising to 1.
 *
 * Nobody knows how the car lays our picture on BMW's: "premultiplied" (our colour added, BMW's times 1 - alpha; lay())
 * or "straight" (our colour times alpha, then the same; straight(), the engineer page's ?kombi=straight). A theme must
 * look right both ways.
 *
 * m: the scene's bmw.map (bench/server.js phoneMap). Points and holes are in the target's pixels, as in the "host" op.
 */
const list = (s) => String(s || '').trim().split(/\s+/).filter(Boolean).map((p) => p.split(',').map(Number));
const smooth = (t) => { const v = Math.max(0, Math.min(1, t)); return v * v * (3 - 2 * v); };
const canvas = (w, h) => { const c = document.createElement('canvas'); c.width = w; c.height = h; return c; };
const KEYS = ['x', 'y', 'w', 'h', 'src_x', 'src_y', 'src_w', 'src_h', 'contour', 'contour_round', 'contour_feather', 'contour_holes', 'contour_hole_feather',
  'contour_under', 'contour_under_cover', 'contour_under_light'];
const made = new Map();       // the last few: a warning's hole comes and goes

/** { cover, colour }: two canvases m.w x m.h. cover: black with the alpha the picture takes away; colour: what it adds. */
function layers(m, picture) {
  const key = KEYS.map((k) => m[k]).join('|');
  if (made.has(key) && made.get(key).picture === picture) return made.get(key);
  const pts = list(m.contour), holes = list(m.contour_holes);
  const area = (l) => l.reduce((a, p, i) => { const q = l[(i + 1) % l.length]; return a + p[0] * q[1] - q[0] * p[1]; }, 0);
  if (area(pts) < 0) pts.reverse();
  // the outline moved in by the corners' radius: rounded, the outline is all within that radius of it
  const inner = (r) => pts.reduce((shape, p, i) => {
    const q = pts[(i + 1) % pts.length], len = Math.hypot(q[0] - p[0], q[1] - p[1]);
    const into = (s) => ((q[0] - p[0]) * (s[1] - p[1]) - (q[1] - p[1]) * (s[0] - p[0])) / len - r;
    return shape.flatMap((a, k) => {
      const b = shape[(k + 1) % shape.length], da = into(a), db = into(b), t = da / (da - db);
      return (da >= 0 ? [a] : []).concat((da >= 0) !== (db >= 0) ? [[a[0] + t * (b[0] - a[0]), a[1] + t * (b[1] - a[1])]] : []);
    });
  }, pts);
  // at most 99 % of the largest circle inside
  let lo = 0, hi = 2000;
  while (hi - lo > 0.5) { const r = (lo + hi) / 2; if (Math.abs(area(inner(r))) > 0.01) lo = r; else hi = r; }
  const round = Math.min(m.contour_round || 0, lo * 0.99), core = inner(round);
  const edges = core.map((p, i) => { const q = core[(i + 1) % core.length], x = q[0] - p[0], y = q[1] - p[1]; return [p[0], p[1], x, y, x * x + y * y]; }).filter((e) => e[4] > 1e-6);
  const fe = Math.max(m.contour_feather || 0, 1), hf = Math.max(m.contour_hole_feather || 0, 1);
  const band = m.contour_under || 0, thin = m.contour_under_cover || 0, light = m.contour_under_light === undefined ? 1 : m.contour_under_light;
  const colour = canvas(m.w, m.h), cover = canvas(m.w, m.h), g = colour.getContext('2d', { willReadFrequently: true }), k = cover.getContext('2d');
  g.drawImage(picture, m.src_x, m.src_y, m.src_w, m.src_h, 0, 0, m.w, m.h);
  const im = g.getImageData(0, 0, m.w, m.h), px = im.data, dark = k.createImageData(m.w, m.h);
  for (let j = 0, o = 0; j < m.h; j++) {
    for (let i = 0; i < m.w; i++, o += 4) {
      const x = m.x + i + 0.5, y = m.y + j + 0.5;
      let into = Infinity, away = Infinity;
      for (const e of edges) {
        const qx = x - e[0], qy = y - e[1], t = Math.max(0, Math.min(1, (qx * e[2] + qy * e[3]) / e[4])), rx = qx - t * e[2], ry = qy - t * e[3];
        into = Math.min(into, (e[2] * qy - e[3] * qx) / Math.sqrt(e[4]));
        away = Math.min(away, rx * rx + ry * ry);
      }
      const deep = round + (into > 0 ? into : -Math.sqrt(away));
      if (deep <= 0) { px[o + 3] = 0; continue; }
      let w = smooth(deep / fe);
      for (const h of holes) {
        const dx = Math.max(h[0] - x, x - h[0] - h[2], 0), dy = Math.max(h[1] - y, y - h[1] - h[3], 0);
        w *= dx || dy ? smooth(Math.hypot(dx, dy) / hf) : 0;
      }
      const t = band ? smooth(deep / band) : 1;
      const f = w * Math.min(1, (light + (1 - light) * t) * 255 / Math.max(px[o], px[o + 1], px[o + 2], 1));
      px[o] = Math.round(px[o] * f); px[o + 1] = Math.round(px[o + 1] * f); px[o + 2] = Math.round(px[o + 2] * f);
      dark.data[o + 3] = Math.round(255 * w * (band ? thin + (1 - thin) * t : 1));
    }
  }
  g.putImageData(im, 0, 0);
  k.putImageData(dark, 0, 0);
  const r = { picture, colour, cover };
  if (made.size > 7) made.delete(made.keys().next().value);
  made.set(key, r);
  return r;
}

export function lay(ctx, m, picture) {
  const l = layers(m, picture);
  ctx.save();
  ctx.drawImage(l.cover, m.x, m.y);
  ctx.globalCompositeOperation = 'lighter';
  ctx.drawImage(l.colour, m.x, m.y);
  ctx.restore();
}

export function straight(ctx, W, H, m, picture, ours) {
  const colour = canvas(W, H), cover = canvas(W, H), c = colour.getContext('2d', { willReadFrequently: true }), a = cover.getContext('2d', { willReadFrequently: true });
  c.fillStyle = '#000'; c.fillRect(0, 0, W, H);
  if (m) { lay(c, m, picture); a.drawImage(layers(m, picture).cover, m.x, m.y); }
  ours(c); ours(a);
  const top = c.getImageData(0, 0, W, H).data, al = a.getImageData(0, 0, W, H).data, under = ctx.getImageData(0, 0, W, H), o = under.data;
  for (let i = 0; i < o.length; i += 4) {
    const k = al[i + 3] / 255;
    for (let j = 0; j < 3; j++) o[i + j] = top[i + j] * k + o[i + j] * (1 - k);
    o[i + 3] = Math.max(o[i + 3], al[i + 3]);
  }
  ctx.putImageData(under, 0, 0);
}
