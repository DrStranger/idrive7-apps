#!/usr/bin/env python3
"""Cat Clusters' Map theme (the cluster, target panel): the phone's map across the whole cluster.

The source of the shipped apps/cat_clusters/panel/layouts/bigmap.json: edit this script and run it again, never the
JSON by hand (tools/nav_check.js checks that the two agree, byte for byte).

    python3 design/make_bigmap.py            # write apps/cat_clusters/panel/layouts/bigmap.json
    python3 design/make_bigmap.py --check    # make it in memory: exit 1 when the shipped file differs
    python3 design/make_bigmap.py --out F    # write F instead

The panel is 1920x720 (coordinates in the cluster's pixels). It is BMW's own cluster with the map in it, made again (0.45.0):
one bold line with cut corners (LINE, its left half; the right one is the mirror), the phone's map under everything right up to
it, the speed scale on the line from the bottom left up to the top, the rev scale mirrored on the right. Nothing black lies on
the map: every text has a soft shadow of its own (SHADOW), so it reads on a white map as on a dark one. The shader "rimmap"
(shared/shaders.js) draws the line, the marks, the glow, the pointers, the lines under the speed and the gear and the two small
gauges outside; the drive mode's colours, the band and the line's width are roles of the theme (shared/hud_themes.js bigmap).
The map's window is MAP, the box round the line, PART of the phone's 1088x480 picture enlarged 1.6 times, no more than the
line's width asks for: the car's arrow (about 535,350 of the picture) stands at about 946,516, over nothing of ours.
"""
import json
import math
import os
import sys

HERE = os.path.dirname(os.path.abspath(__file__))
DASH = os.path.dirname(HERE)
BUILTIN = os.path.join(DASH, 'apps', 'cat_clusters', 'panel', 'layouts', 'bigmap.json')
W = 1920

# the left half of the line: from the middle of the bottom to the middle of the top; a corner is rounded with its radius
LINE = [[960, 648], [262, 648, 140], [30, 364, 140], [330, 104, 320], [960, 52]]
ZERO, TOP = 384, 688                # x of the scales' 0 (on the bottom piece) and of their top mark (on the top piece)
GLOW = 40                           # the glow at the line is gone within so many px
GAP = 31                            # from the line to a number's near edge
FOOT = 320                          # the line begins so far from the middle of the bottom: the warnings' plate stands between its ends
REACH = 158                         # how far in the pointers go: out behind the widest number, and just short of the line under the speed
MAP = [84, 52, 1752, 599]
PART = [0, 62, 1088, 372]
SHADOW = {'r': 7, 'a': 0.86, 'rgb': [6, 8, 12]}      # under every text on the map
WIDE = dict(SHADOW, r=10)           # ... under the scales' numbers: wider, for their thick strokes
BIG = dict(SHADOW, r=10, a=0.9, fill=True)      # ... under the speed, the middle of its 0 too; no wider, or it lies on the line under it
GEAR = dict(SHADOW, r=9, a=0.95, fill=True)     # ... under the gear: its red at the shift point reads on it as well
RULE = [300, 484, 360]              # the line under the speed; the one under the gear is its mirror
RPM_MAX = 7000
# evenly spaced numbers: the town's speeds get most of the scale. steps: marks between two numbers, then twice (marks,
# from span n on): every 2 km/h (1 mph) in town, every 10 km/h (5 mph) over it, so 90, 110 and 130 have a mark of their own
KMH = {'marks': [0, 20, 40, 60, 100, 140, 200, 260], 'steps': [10, 4, 3, 6, 5]}
MPH = {'marks': [0, 10, 20, 30, 40, 60, 80, 120, 160], 'steps': [10, 4, 4, 8, 6]}
NUM_FONT, NUM_CELL, NUM_ADV = 's_speed@38', 35, 41      # the numbers' font, wide as BMW's: its cell height and a digit's advance
AMBER = [255, 176, 0, 255]          # Check Control: a literal, so it never dims at night
WHITE = [255, 255, 255, 255]        # ... and its title
FUEL_LOW = 0.125                    # the last eighth of the tank: the gauge's red part, the pump and the range amber


def line_of(corners):
    """The points, arcs and arc lengths of the line (as shared/hud.js rimLine)."""
    pts, arcs = [corners[0][:2]], []
    for i in range(1, len(corners) - 1):
        P, A, B = corners[i], corners[i - 1], corners[i + 1]
        la, lb = math.hypot(P[0] - A[0], P[1] - A[1]), math.hypot(B[0] - P[0], B[1] - P[1])
        a, b = ((P[0] - A[0]) / la, (P[1] - A[1]) / la), ((B[0] - P[0]) / lb, (B[1] - P[1]) / lb)
        turn = math.atan2(a[0] * b[1] - a[1] * b[0], a[0] * b[0] + a[1] * b[1])
        r, side = P[2], -1 if turn < 0 else 1
        cut = r * math.tan(abs(turn) / 2)
        f = [P[0] - a[0] * cut, P[1] - a[1] * cut]
        pts += [f, [P[0] + b[0] * cut, P[1] + b[1] * cut]]
        arcs += [None, [f[0] - a[1] * r * side, f[1] + a[0] * r * side, r, turn]]
    pts.append(corners[-1][:2])
    arcs.append(None)
    cum = [0.0]
    for i in range(1, len(pts)):
        g = arcs[i - 1]
        cum.append(cum[-1] + (abs(g[2] * g[3]) if g else math.hypot(pts[i][0] - pts[i - 1][0], pts[i][1] - pts[i - 1][1])))
    return pts, arcs, cum


def at(L, s, inset):
    """The point at arc length s, inset px to the inner side, and the inner normal there."""
    pts, arcs, cum = L
    i = 0
    while i < len(arcs) - 1 and s > cum[i + 1]:
        i += 1
    a, b, g, n = pts[i], pts[i + 1], arcs[i], cum[i + 1] - cum[i]
    h = (s - cum[i]) / n
    if g:
        ang = math.atan2(a[1] - g[1], a[0] - g[0]) + g[3] * h
        u, k = (math.cos(ang), math.sin(ang)), -1 if g[3] > 0 else 1
        return g[0] + u[0] * (g[2] + k * inset), g[1] + u[1] * (g[2] + k * inset), k * u[0], k * u[1]
    t = ((b[0] - a[0]) / n, (b[1] - a[1]) / n)
    return a[0] + (b[0] - a[0]) * h - t[1] * inset, a[1] + (b[1] - a[1]) * h + t[0] * inset, -t[1], t[0]


L = line_of(LINE)
S0 = LINE[0][0] - ZERO
S1 = L[2][-2] + (TOP - L[0][-2][0]) / (L[0][-1][0] - L[0][-2][0]) * (L[2][-1] - L[2][-2])


def T(id, x, y, w, h, text, font, color, align='left', **kw):
    return dict({'id': id, 'type': 'text', 'z': 5, 'x': x, 'y': y, 'w': w, 'h': h, 'text': text, 'font': font, 'color': color, 'align': align}, **kw)


def M(id, x, y, w, h, text, font, color, align='left', **kw):
    """A text on the map: its own box is x, y, w, h, the widget is two shadows wider on every side, for the shadow."""
    kw = dict({'shadow': SHADOW}, **kw)
    p = 2 * kw['shadow']['r']
    return T(id, x - p, y - p, w + 2 * p, h + 2 * p, text, font, color, align, **kw)


def numbers(prefix, texts, right=False, **kw):
    """The scale's numbers: evenly spaced along the line, each GAP px inside it whatever its direction and width."""
    out = []
    for i, s in enumerate(texts):
        S = S0 + (S1 - S0) * i / (len(texts) - 1)
        _, _, nx, ny = at(L, S, 0)
        hw, hh = len(s) * NUM_ADV / 2, 16
        x, y, _, _ = at(L, S, GAP + abs(nx) * hw + abs(ny) * hh)
        if right:
            x = W - x
        w = len(s) * NUM_ADV + 2
        out.append(M('%s%d' % (prefix, i), round(x - w / 2), round(y - NUM_CELL / 2), w, NUM_CELL, s, NUM_FONT, 'fg', 'center', conn=3, shadow=WIDE, **kw))
    return out


def build():
    rim = {
        'id': 'rim', 'type': 'rim', 'z': 1, 'x': 0, 'y': 0, 'w': W, 'h': 660,
        'look': 'map', 'line': LINE, 'zero': ZERO, 'top': TOP, 'foot': FOOT, 'glow': GLOW, 'reach': REACH,
        'speed': {'metric': KMH, 'us': MPH}, 'rpmMax': RPM_MAX, 'rpmSteps': [10, 10, 0],
        # the small gauges: from and to (arc length), px outside the line, the fuel's red part
        'gauges': [752, 968, 44, FUEL_LOW],
        'hole': MAP, 'holeWhen': 'mapUp', 'holeInset': 0, 'holePart': PART,
        'rule': RULE, 'progress': [W - RULE[0] - RULE[2], RULE[1], RULE[2]],
    }
    w = [rim]
    # the shift lights: from both ends in towards the middle, white, orange, red; none is seen until the first is lit
    w.append({'id': 'lights', 'type': 'lights', 'conn': 1, 'z': 4, 'x': 780, 'y': 74, 'w': 360, 'h': 22, 'count': 12, 'split': [173, 187], 'tail': 0,
              'round': True, 'colors': ['fg', 'arc', 'hot'], 'off': 0.12, 'idle': False, 'from': 5800, 'cameraY': 118})
    w += numbers('spd_km', [str(v) for v in KMH['marks']], toggle='!units=us')
    w += numbers('spd_us', [str(v) for v in MPH['marks']], toggle='units=us')
    w += numbers('rpm', [str(i) for i in range(RPM_MAX // 1000 + 1)], right=True)
    w += [
        M('speed', 294, 386, 304, 85, '{{speed}}', 's_speed@92', 'fg', 'right', conn=1, shadow=BIG, camTone=True),
        M('speed_unit', 608, 443, 80, 36, '{{u:speedLc}}', 'k_label', 'fg', conn=1),
        # a speed camera's limit, under the speed: the sign and how far (the plate says the rest: only at first, or over it)
        {'id': 'cam_limit', 'type': 'limit', 'z': 5, 'x': 430, 'y': 498, 'w': 80, 'h': 80, 'conn': 1},
        M('cam_dist', 520, 520, 90, 36, '{{camDist}}', 'k_label', 'fg', conn=1, showWhen=['camSign', '!alertUp']),
        M('gear', 1430, 410, 190, 61, '{{gear}}', 's_gear@66', 'fg', 'right', conn=1, shadow=GEAR, hotWhen='now', coldWhen='cold'),
        M('song', 1240, 500, 370, 44, '{{mediaTitle}}', 'ru_title@32', 'fg', 'right', ellipsis=True, showWhen=['media', 'mapUp'], conn=1),
        M('artist', 1240, 540, 370, 35, '{{mediaArtist}}', 'ru_artist', 'dim', 'right', ellipsis=True, showWhen=['media', 'mapUp'], conn=1),
        M('rpm_unit', 1400, 584, 100, 36, 'x1000', 'k_label', 'dim', 'right', conn=1),
        # no map: the car, three figures and the song in its place, and why (one of the two)
        T('no_map_badge', 760, 132, 400, 34, '{{badge}}', 'badge', 'dim', 'center', showWhen='mapWait', conn=2, cameraY=146),
        T('fuel_full', 34, 408, 22, 29, '1', 'r_label', 'dim', 'center', conn=2),
        T('fuel_empty', 200, 626, 22, 29, '0', 'r_label', 'dim', 'center', conn=2),
        T('oil_value', 1822, 596, 80, 36, '{{oil}}°', 'k_label', 'fg', 'left', conn=2),
        {'id': 'oil_icon', 'type': 'icon', 'icon': 'oilcan', 'z': 5, 'conn': 2, 'x': 1776, 'y': 601, 'w': 38, 'h': 26, 'color': 'dim'},
    ]
    wait = {'showWhen': 'mapWait', 'conn': 2}
    for i, (head, value) in enumerate((('BOOST {{u:boost}}', '{{boost}}'), ('AVG {{u:speed}}', '{{avgSpeed}}'), ('COOLANT {{u:temp}}', '{{coolant}}'))):
        w.append(T('no_map_h%d' % i, 656 + 208 * i, 214, 192, 29, head, 'r_label', 'dim', 'center', **wait))
        w.append(T('no_map_v%d' % i, 656 + 208 * i, 246, 192, 55, value, 'c_val', 'fg', 'center', **wait))
    w += [
        T('no_map_song', 680, 354, 560, 48, '{{mediaTitle}}', 'ru_title', 'fg', 'center', ellipsis=True, showWhen=['media', 'mapWait'], conn=2),
        T('no_map_artist', 680, 408, 560, 35, '{{mediaArtist}}', 'ru_artist', 'dim', 'center', ellipsis=True, showWhen=['media', 'mapWait'], conn=2),
        T('no_map', 660, 580, 600, 35, 'Карта ждёт телефон', 'ru_artist', 'faint', 'center', toggle='mapInTheme', showWhen=['mapWait', '!alertUp'], conn=3),
        T('map_off', 660, 570, 600, 35, 'Карта в темах выключена', 'ru_artist', 'faint', 'center', toggle='!mapInTheme', showWhen='!alertUp', conn=3),
        T('map_off2', 660, 604, 600, 35, 'Включить: Cat Clusters, плитка «Карта»', 'ru_artist', 'faint', 'center', toggle='!mapInTheme', showWhen='!alertUp', conn=3),
    ]
    # the bottom row, BMW's gear window (x 1380..1460) left open; the drive mode stays beside a warning's plate
    strip = {'z': 3}
    w += [
        {'id': 'strip_cover_l', 'type': 'fill', 'class': 'content', 'z': 0, 'x': 0, 'y': 660, 'w': 1380, 'h': 60, 'color': 'bg', 'stripRow': 'l'},
        {'id': 'strip_cover_r', 'type': 'fill', 'class': 'content', 'z': 0, 'x': 1460, 'y': 660, 'w': 460, 'h': 60, 'color': 'bg', 'stripRow': 'r'},
        dict({'id': 'strip_fuel', 'type': 'icon', 'icon': 'fuel', 'x': 104, 'y': 672, 'w': 30, 'h': 34, 'color': 'dim', 'fuelLow': FUEL_LOW, 'stripRow': 'l'}, **strip),
        T('strip_range', 138, 669, 106, 41, '{{range}}', 'c_val@46', 'fg', 'right', stripRow='l', fuelLow=FUEL_LOW, **strip),
        T('strip_range_u', 252, 675, 50, 36, '{{u:distLc}}', 'k_label', 'dim', stripRow='l', **strip),
        T('strip_time', 326, 669, 132, 41, '{{time}}', 'c_val@46', 'fg', 'center', stripRow='l', **strip),
        T('strip_ampm', 462, 675, 50, 36, '{{ampmLc}}', 'k_label', 'dim', stripRow='l', **strip),
        T('strip_mode', 1242, 675, 130, 36, '{{modeS}}', 'k_label', 'mode', 'right', stripRow='l', fit=['r_label'], **strip),
        T('strip_out', 1494, 669, 96, 41, '{{ambient}}', 'c_val@46', 'fg', 'right', stripRow='r', **strip),
        T('strip_out_u', 1598, 675, 50, 36, '{{u:temp}}', 'k_label', 'dim', stripRow='r', **strip),
    ]
    # BMW's warnings: a plate rising from the bottom middle, its shoulders cut on a slant as the line's corners, over
    # everything, clear of the car's arrow, of BMW's belt light and of the drive mode. The title is white at night too
    ax, ay, aw, ah = 680, 594, 560, 118
    box = {'type': 'box', 'class': 'overlay', 'z': 7, 'conn': 2, 'x': ax, 'y': ay, 'w': aw, 'h': ah, 'head': 30, 'radius': 6, 'cut': [38, 30], 'border': 2, 'fill': [6, 7, 9, 255]}
    over = {'class': 'overlay', 'z': 8, 'conn': 2, 'showWhen': 'alertUp'}
    w += [
        dict(box, id='alert_amber', headColor=AMBER, line=AMBER, showWhen='alertAmber'),
        dict(box, id='alert_red', headColor='hot', line='hot', showWhen='alertRed'),
        T('alert_head', ax + 44, ay, aw - 88, 31, '{{alertHead}}', 'ru_artist@22', 'ink', 'center', **over),
        T('alert_title', ax + 14, ay + 31, aw - 28, 46, '{{alertTitle}}', 'ru_title', WHITE, 'center', ellipsis=True, fit=['ru_title@32'], **over),
        T('alert_sub', ax + 14, ay + 74, aw - 28, 34, '{{alertSub}}', 'ru_artist', 'dim', 'center', ellipsis=True, **over),
    ]
    # the next turn right over the speed, its left edge the speed's: the arrow and the distance
    w.append({'id': 'nav', 'type': 'nav', 'conn': 1, 'class': 'overlay', 'z': 20, 'x': 330 - 14, 'y': 290 - 14, 'w': 200 + 28, 'h': 76 + 28, 'showWhen': 'mapUp', 'align': 'left', 'brief': True, 'unitPx': 26, 'shadow': SHADOW})
    ids = [x['id'] for x in w]
    assert len(ids) == len(set(ids)), 'widget ids repeat'
    out = {
        'schemaVersion': 2, 'name': 'Карта', 'theme': 'bigmap', 'mapLive': True, 'mapStrict': True, 'packWaste': 3,
        '_about': ABOUT, 'widgets': w,
    }
    return json.dumps(out, ensure_ascii=False, indent=2) + '\n', len(w)


ABOUT = 'The phone\'s map across the cluster. Made by design/make_bigmap.py: edit the script, not this file.'


def main():
    text, n = build()
    if '--check' in sys.argv:
        try:
            with open(BUILTIN, encoding='utf-8') as f:
                have = f.read()
        except OSError as e:
            sys.exit('not readable: %s %s' % (BUILTIN, e))
        if have != text:
            sys.exit('differs: %s is not what design/make_bigmap.py makes (run it, or bring the script in step)' % BUILTIN)
        print('same:', BUILTIN, '-', n, 'widgets')
        return
    out = sys.argv[sys.argv.index('--out') + 1] if '--out' in sys.argv else BUILTIN
    with open(out, 'w', encoding='utf-8') as f:
        f.write(text)
    print('wrote', out, '-', n, 'widgets')


if __name__ == '__main__':
    main()
