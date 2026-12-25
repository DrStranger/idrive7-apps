/**
 * contour.js - a hosted picture cut out by its host's contour, as a cluster-render with "host_contour" 1 draws it, for the
 * bench's two pages (page.html and compositor.js). Bench only: the car's cluster-render does this in its own shader.
 *
 *   cut(m, picture) -> a canvas m.w x m.h: the picture's part m.src_* stretched over it, its alpha 0 on the outline and
 *     outside, 1 from m.contour_feather px inside, the corners rounded by m.contour_round, 0 in the holes
 *
 * m: the scene's bmw.map (bench/server.js phoneMap). Points and holes are in the target's pixels, as in the "host" op.
 */
const list = (s) => String(s || '').trim().split(/\s+/).filter(Boolean).map((p) => p.split(',').map(Number));
const smooth = (t) => { const v = Math.max(0, Math.min(1, t)); return v * v * (3 - 2 * v); };
const masks = new Map();       // the last few masks: a warning's hole comes and goes

function mask(m) {
  const key = [m.x, m.y, m.w, m.h, m.contour, m.contour_round, m.contour_feather, m.contour_holes, m.contour_hole_feather].join('|');
  if (masks.has(key)) return masks.get(key);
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
  const c = document.createElement('canvas'); c.width = m.w; c.height = m.h;
  const g = c.getContext('2d'), im = g.createImageData(m.w, m.h);
  for (let j = 0, o = 3; j < m.h; j++) {
    for (let i = 0; i < m.w; i++, o += 4) {
      const x = m.x + i + 0.5, y = m.y + j + 0.5;
      let into = Infinity, away = Infinity;
      for (const e of edges) {
        const qx = x - e[0], qy = y - e[1], t = Math.max(0, Math.min(1, (qx * e[2] + qy * e[3]) / e[4])), rx = qx - t * e[2], ry = qy - t * e[3];
        into = Math.min(into, (e[2] * qy - e[3] * qx) / Math.sqrt(e[4]));
        away = Math.min(away, rx * rx + ry * ry);
      }
      const deep = round + (into > 0 ? into : -Math.sqrt(away));
      if (deep <= 0) continue;
      let a = smooth(deep / fe);
      for (const h of holes) {
        const dx = Math.max(h[0] - x, x - h[0] - h[2], 0), dy = Math.max(h[1] - y, y - h[1] - h[3], 0);
        a *= dx || dy ? smooth(Math.hypot(dx, dy) / hf) : 0;
      }
      im.data[o] = Math.round(a * 255);
    }
  }
  g.putImageData(im, 0, 0);
  if (masks.size > 7) masks.delete(masks.keys().next().value);
  masks.set(key, c);
  return c;
}

export function cut(m, picture) {
  const c = document.createElement('canvas'); c.width = m.w; c.height = m.h;
  const g = c.getContext('2d');
  g.drawImage(picture, m.src_x, m.src_y, m.src_w, m.src_h, 0, 0, m.w, m.h);
  g.globalCompositeOperation = 'destination-in';
  g.drawImage(mask(m), 0, 0);
  return c;
}
