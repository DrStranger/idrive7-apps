// The Map theme (0.45.0) in one cluster-render "effect" layer (GLSL ES 1.00), after BMW's own cluster with the map in
// it: the phone's map lies under everything right up to a bold line with cut corners (u_path, its left half from the middle of
// the bottom to the middle of the top; the right half is its mirror), and beyond that line all is black. The line stands where a
// scale does, the speed's on the left and the revs' on the right, and ends in the middle of the top and of the bottom; there the
// map goes out softly. Along the line, over the map: a glow no wider than u_scale.w that is lit up to the value, in the sporty
// modes a band of that colour (u_rim.y), the marks, the red part of the revs, and at the value a pointer with a wedge of light
// behind it. No ground anywhere: the texts over it have shadows of their own. Without a map the inside is black ("mapLive": only
// u_hole changes). v_uv (0,0) is the top-left.
#ifdef GL_FRAGMENT_PRECISION_HIGH
precision highp float;
#else
precision mediump float;
#endif
varying vec2 v_uv;
uniform vec2 u_size;
uniform vec2 u_path[8];    // the left half's line, layer px: the points where its straight pieces and arcs meet
uniform vec4 u_arc[8];     // piece i (point i to i + 1): arc centre x, y, radius, sweep (radians); radius 0 = straight
uniform float u_cum[8];    // arc length at each point
uniform vec4 u_scale;      // arc length at 0, at the top mark, where the line begins at the bottom; px the glow takes to go out
uniform vec4 u_tickL;      // speed marks: numbered spans, steps a span, steps a span from span w on, w
uniform vec4 u_tickR;      // rev marks: the same
uniform vec4 u_tickM;      // speed marks: steps a span from span y on, y
uniform vec4 u_val;        // 0..1: speed, revs, fuel, oil temperature; below 0: not known (no pointer, nothing lit)
uniform vec4 u_red;        // 0..1 of the rev scale: red from, amber from; the shift flash 0 / 1; the glow's strength (night)
uniform vec4 u_side;       // the small gauges: arc length from, to; px out from the line; the red (fuel) part 0..1
uniform vec4 u_hole;       // the map window x, y, w, h (w 0 = none)
uniform vec4 u_rim;        // half the line's width, the band's width (0: none), the glow's strength, how far in the pointer goes, px
uniform vec4 u_prog;       // the line under the gear: left end x, y, width; the song's 0..1 (below 0: the whole line plain)
uniform vec4 u_rule;       // the line under the speed: left end x, y, width
uniform vec4 u_lamps;      // the shift lights while one is lit: x, y, w, h (w 0 = none): a soft shadow under them
uniform vec3 u_rimC;       // the line
uniform vec3 u_line;       // the marks, the two lines under the speed and the gear
uniform vec3 u_glow;       // the glow, the band, the pointers
uniform vec3 u_tip;        // the pointer where it crosses the scale
uniform vec3 u_hot;        // the red strip, the shift flash
uniform vec3 u_cold;       // the cold end of the oil gauge

vec4 o;                    // what is drawn so far, its colour already times its alpha
float cov(float d) { return clamp(0.5 - d, 0.0, 1.0); }
void lay(vec3 c, float k) { o = vec4(mix(o.rgb, c, k), o.a + (1.0 - o.a) * k); }

void main() {
    vec2 p = v_uv * u_size;
    bool right = p.x > u_size.x * 0.5;
    vec2 q = right ? vec2(u_size.x - p.x, p.y) : p;
    o = vec4(0.0);
    // the nearest point of the line: its arc length s and the distance sd (+ inside)
    float best = 1e6, s = 0.0, sd = 0.0;
    vec2 dir = vec2(1.0, 0.0);
    for (int i = 0; i < 7; i++) {
        vec2 a = u_path[i], b = u_path[i + 1];
        vec4 ar = u_arc[i];
        vec2 n, t;
        float along;
        if (ar.z > 0.5) {
            vec2 ca = a - ar.xy, cq = q - ar.xy;
            float h = clamp(atan(ca.x * cq.y - ca.y * cq.x, dot(ca, cq)) / ar.w, 0.0, 1.0);
            float ang = atan(ca.y, ca.x) + ar.w * h;
            vec2 u = vec2(cos(ang), sin(ang));
            n = ar.xy + u * ar.z;
            t = vec2(-u.y, u.x) * sign(ar.w);
            along = abs(ar.w) * ar.z * h;
        } else {
            vec2 ba = b - a;
            float L = max(length(ba), 0.001);
            float h = clamp(dot(q - a, ba) / (L * L), 0.0, 1.0);
            n = a + ba * h; t = ba / L; along = h * L;
        }
        vec2 d = q - n;
        float dist = length(d);
        if (dist < best) { best = dist; s = u_cum[i] + along; dir = t; sd = t.x * d.y - t.y * d.x < 0.0 ? -dist : dist; }
    }

    float s0 = u_scale.x, s1 = u_scale.y, B = u_rim.y;
    float v = right ? u_val.y : u_val.x, z = right ? u_red.z : 0.0;
    float sv = mix(s0, s1, v), f = (s - s0) / (s1 - s0), back = sv - s;
    float ln = step(u_scale.z, s) * step(s, s1 + 2.3);           // where the line stands
    float on = smoothstep(u_scale.z - 20.0, s0, s) * step(s, s1 + 2.3);

    // the map up to the line; between the line's ends it goes out along a level edge, from the top mark's end and from the hook's
    vec2 te = mix(u_path[6], u_path[7], (s1 - u_cum[6]) / (u_cum[7] - u_cum[6])), bo = u_path[0];
    float map = smoothstep(0.0, 1.0, sd);
    if (q.x > te.x + 1.0 && p.y < u_size.y * 0.5) map *= smoothstep(te.y + 2.0, te.y + 28.0, p.y);
    if (p.y > u_size.y * 0.5 && q.x > bo.x - u_scale.z + (bo.y - p.y) * 1.08) map *= 1.0 - smoothstep(bo.y - 27.0, bo.y - 2.0, p.y);
    lay(vec3(0.0), u_hole.z > 0.0 ? 1.0 - map : 1.0);

    if (u_lamps.z > 0.0) {
        vec2 e = abs(p - u_lamps.xy - u_lamps.zw * 0.5) - u_lamps.zw * 0.5;
        lay(vec3(0.0), 0.64 * (1.0 - smoothstep(0.0, 16.0, length(max(e, 0.0)))));
    }

    vec3 G = mix(u_glow, u_hot, z), deep = G * G;
    if (sd > -40.0 && sd < 170.0) {
        // the glow over the map: a deep colour at the line that is gone within u_scale.w px, bright from 0 up to the value
        float past = max(smoothstep(-1.0, 1.0, back), z), toward = max(exp(-max(back, 0.0) / 230.0), z);
        float d = max(sd - B, 0.0), k = u_rim.z * u_red.w, fall = (1.0 - smoothstep(0.0, u_scale.w, d)) * step(0.0, sd) * on;
        lay(deep * 0.12, 0.82 * fall);
        lay(mix(deep * 0.62, mix(deep, G, 0.35 + 0.4 * toward), past), min(1.0, fall * fall * mix(0.62, 0.98, past) * k));
        // outside the line a breath of it on the black
        lay(mix(deep, G, 0.4), exp(min(sd, 0.0) / 8.0) * 0.5 * k * ln * (1.0 - step(0.0, sd)));
        // the band
        if (B > 0.0) {
            float x = clamp((sd - u_rim.x) / (B - u_rim.x), 0.0, 1.0), b = cov(abs(sd - B * 0.5) - B * 0.5) * on;
            vec3 c = mix(deep * 0.5, G, 0.3 + 0.7 * x * x) * mix(0.42, 1.0, past);
            lay(c, b * 0.96);
            lay(mix(G, vec3(1.0), 0.25) * mix(0.55, 1.0, past), cov(abs(sd - B) - 1.3) * on);
        }
        // the wedge of light behind the pointer; at the shift point it fills the whole rev side
        float fan = max(exp(-max(back, 0.0) / 66.0) * step(0.0, back), z) * step(0.0, sd) * (1.0 - smoothstep(B, 140.0, sd)) * on * (1.0 - z * smoothstep(s1 - 70.0, s1, s));
        lay(mix(G, u_tip, 0.25 * toward * (1.0 - z)), fan * mix(0.8, 0.6, z) * min(1.0, k));

        // the marks: long at a number, a middle one between two, short ones between
        vec4 tk = right ? u_tickR : u_tickL;
        float t = f * tk.x, i = floor(t);
        float n = i < tk.w - 0.5 ? tk.y : !right && i > u_tickM.y - 0.5 ? u_tickM.x : tk.z, u = (t - i) * n, m = floor(u + 0.5);
        float off = abs(u - m) * (s1 - s0) / (tk.x * n);
        bool major = m < 0.5 || m > n - 0.5;
        if (f > -0.003 && f < 1.003) {
            // the revs from the shift zone on: amber, then red blocks on black under the marks, the same over any band
            bool mid = abs(m * 2.0 - n) < 0.5, red = right && f >= u_red.x;
            if (right && f >= u_red.y) {
                lay(vec3(0.0), (0.9 - 0.9 * smoothstep(red ? 17.0 : 9.0, red ? 24.0 : 16.0, sd)) * step(0.0, sd));
                lay(red ? u_hot : vec3(1.0, 0.66, 0.1), cov(abs(sd - (red ? 11.0 : 7.0)) - (red ? 7.0 : 2.5)) * (red && (major || mid) ? smoothstep(1.4, 2.6, off) : 1.0));
            }
            float len = major ? 26.0 : mid ? 18.0 : 13.0;
            if (major || !red) lay(u_line * (major || s < sv ? 1.0 : 0.82), cov(off - (major ? 2.5 : 1.2)) * cov(sd - len) * step(0.0, sd));
        }
        // the pointer: a straight blade square to the line at the value, wide there and still 6 px at its tip, which comes out behind
        // the widest number, on a dark edge so that it stands on any map. Its own foot (A, inwards N): the nearest point of the line
        // says nothing past the middle of a rounding
        vec2 a = u_path[0], b = u_path[1], A = vec2(0.0), N = vec2(0.0);
        vec4 ar = u_arc[0];
        float h = sv;
        for (int i = 1; i < 7; i++) if (sv >= u_cum[i]) { a = u_path[i]; b = u_path[i + 1]; ar = u_arc[i]; h = sv - u_cum[i]; }
        if (v >= 0.0 && ar.z > 0.5) {
            float g = h / ar.z * sign(ar.w);
            vec2 e = (a - ar.xy) / ar.z;
            e = vec2(e.x * cos(g) - e.y * sin(g), e.x * sin(g) + e.y * cos(g));
            A = ar.xy + e * ar.z; N = -e * sign(ar.w);
        } else if (v >= 0.0) { vec2 t = normalize(b - a); A = a + t * h; N = vec2(-t.y, t.x); }
        float in1 = dot(q - A, N), along = abs(N.x * (q.y - A.y) - N.y * (q.x - A.x));
        float w = mix(6.0, 3.0, clamp(in1 / u_rim.w, 0.0, 1.0)), reach = dot(N, N) * smoothstep(0.0, 2.0, in1) * (1.0 - smoothstep(u_rim.w - 4.0, u_rim.w, in1));
        lay(vec3(0.0), (1.0 - smoothstep(w, w + 6.0, along)) * reach * mix(0.5, 0.3, step(B + 6.0, in1)));
        lay(mix(u_tip, u_glow, smoothstep(B, B + 16.0, in1)), cov(along - w) * reach);
    }

    // the line; at the bottom it ends with a short stroke up, as BMW's does
    vec2 h0 = q - u_path[0] + vec2(u_scale.z, 0.0), h1 = vec2(27.0, -25.0);
    float hook = length(h0 - h1 * clamp(dot(h0, h1) / dot(h1, h1), 0.0, 1.0));
    lay(vec3(0.0), 0.5 * (1.0 - smoothstep(u_rim.x, u_rim.x + 7.0, hook)));
    lay(u_rimC, max(cov(abs(sd) - u_rim.x) * ln, cov(hook - u_rim.x)));

    // the lines under the speed and under the gear, this one the song's progress
    vec4 r = right ? u_prog : u_rule;
    if (r.z > 0.0) {
        vec2 e = vec2(max(r.x - p.x, p.x - r.x - r.z), abs(p.y - r.y));
        lay(vec3(0.0), 0.5 * (1.0 - smoothstep(1.0, 8.0, length(max(e, 0.0)))));
        vec3 c = !right || r.w < 0.0 ? u_line : p.x < r.x + r.z * r.w ? G : u_line * 0.5;
        lay(c, cov(e.x) * cov(e.y - 1.8));
    }

    vec3 c = o.rgb;
    // the small gauges outside the line: a thin rail, the part in use lit, a pointer
    float gf = (s - u_side.x) / (u_side.y - u_side.x), gl = u_side.y - u_side.x;
    if (sd < -14.0 && gf > -0.1 && gf < 1.1) {
        float o = -sd - u_side.z, gv = right ? u_val.w : u_val.z;
        float in1 = smoothstep(-0.012, 0.0, gf) * (1.0 - smoothstep(1.0, 1.012, gf));
        vec3 rail = u_line * 0.8, bar = u_line * mix(0.2, 0.62, clamp(gf / max(gv, 0.01), 0.0, 1.0));
        if (right) { if (gf < u_side.w * 1.6) { rail = u_cold; bar = u_cold * 0.6; } else if (gf > 0.84) rail = u_hot; }
        else if (gf < u_side.w) { rail = u_hot; bar = u_hot * 0.7; }
        c = mix(c, rail, cov(abs(o - 13.0) - 2.1) * in1);
        c = mix(c, bar, cov(abs(o) - 9.0) * in1 * step(gf, gv));
        c = mix(c, u_line * 0.16, cov(abs(o) - 9.0) * in1 * step(gv, gf));
        float g2 = min(abs(gf), min(abs(gf - 0.5), abs(gf - 1.0))) * gl;
        c = mix(c, rail, cov(g2 - 2.0) * cov(abs(o - 2.0) - 11.0));
        c = mix(c, u_glow, cov(abs(gf - gv) * gl - 3.1) * cov(abs(o + 1.0) - 15.0));
    }

    gl_FragColor = vec4(min(c / max(o.a, 0.004), vec3(1.0)), o.a);
}
