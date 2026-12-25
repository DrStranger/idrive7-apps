#!/usr/bin/env python3
"""Cat Clusters' theme "BMW + map" (the cluster, target panel): BMW's own dials with the phone's map between them.

The source of the shipped apps/cat_clusters/panel/layouts/stockmap.json: edit this script and run it again, never the
JSON by hand (tools/stock_map_check.js checks that the two agree, byte for byte, and measures the outline again).

    python3 design/make_stockmap.py            # write apps/cat_clusters/panel/layouts/stockmap.json
    python3 design/make_stockmap.py --check    # make it in memory: exit 1 when the shipped file differs
    python3 design/make_stockmap.py --out F    # write F instead

The panel is 1920x720. BMW draws the dials; cluster-render cuts the map out along OUTLINE and we draw a few words on it
(shared/stock_map.js has the rules, the shader is shaders.js CONTOUR).

THE OUTLINE is our own, measured on photos of four cars' dials (G and F4x models, Dec 2026; the photos are not here), each
straightened to the panel by the dial's line and numbers; the four agree within some 4 px, and the whole picture may sit
10 to 15 px elsewhere on the panel: the setting "stockEdge" moves the outline. What must stay clear is in BMW: the boxes of
BMW's numbers, and the glow's crisp inner edge, about 48 px inside the white line at the top and 58 at the sides. The map
starts at nothing on the outline and is whole FEATHER px inside it, so it seems to run under the numbers and out into the
glow: close to them, with no wide dark band between (the owner's word). main() refuses an outline under which a number gets
more of the map than FAINT, or, with the picture ELSEWHERE, the glow any of it or ("far") a number more than a trace.

THE WORDS stand where BMW has its own, in their sizes: the digital speed (on the photos the digits are 60 to 70 px tall,
their right end at about x 480, "km/h" after them, a thin line under both from x 345 to 640 at y 430), the song at the
right (its middle at x 1470, the title at y 433, the artist at y 475). The next turn over the speed and a camera's limit
under it keep the same left edge. The car's arrow of the phone's picture (535,350 of it) stands at 946,525: nothing is there.
They are white and a phone's map by day is white too, so the map is a little darker round them (SHADE), only while they are
there, and goes out with no edge to see: 4.5 : 1 at least for the small ones on a white map (stock_map_check).
"""
import json
import math
import os
import sys

HERE = os.path.dirname(os.path.abspath(__file__))
DASH = os.path.dirname(HERE)
PANEL = os.path.join(DASH, 'apps', 'cat_clusters', 'panel')
BUILTIN = os.path.join(PANEL, 'layouts', 'stockmap.json')
W, H = 1920, 720

# the left half from the top middle down to the bottom middle; the right one is its mirror
OUTLINE = [[664, 156], [402, 186], [286, 267], [174, 369], [235, 478], [309, 538], [493, 580], [759, 634]]
ROUND, FEATHER = 70, 52
# the phone's 1088x480 picture enlarged 1.5 times stands at 144,0; of it goes only what the outline can show, wherever the
# setting puts it (a smaller picture to draw every frame)
SCALE, AT = 1.5, (144, 0)
PART = [4, 96, 1080, 332]
MAP = [round(AT[0] + PART[0] * SCALE), round(AT[1] + PART[1] * SCALE), round(PART[2] * SCALE), round(PART[3] * SCALE)]
# BMW's message plate at the bottom (x 700 to 1220, y 572 to 700, a little wider) and how softly the map ends at it
PLATE, PLATE_FEATHER = [690, 572, 540, 140], 36
MOVES = {'near': 5, 'as': 0, 'far': -18}       # shared/stock_map.js EDGE

# what BMW has inside its line: numbers (x0, y0, x1, y1; every car's of the four), and points of the glow's inner edge (left half)
BMW = {
    'speed': [(363, 582, 408, 625), (243, 560, 310, 603), (161, 467, 231, 509), (123, 358, 184, 388), (193, 242, 284, 281), (313, 158, 403, 201), (471, 124, 566, 167),
              (647, 112, 753, 167), (402, 596, 479, 623)],
    'revs to 6': [(1504, 575, 1559, 629), (1671, 495, 1722, 552), (1750, 335, 1798, 393), (1670, 220, 1725, 279), (1541, 144, 1589, 199), (1370, 120, 1421, 179), (1206, 105, 1246, 154),
                  (1423, 571, 1512, 633)],
    'revs to 7': [(1612, 542, 1662, 598), (1692, 444, 1748, 502), (1737, 334, 1798, 396), (1664, 220, 1718, 282), (1543, 150, 1597, 204), (1373, 114, 1425, 168), (1203, 103, 1247, 158)],
}
GLOW = [(705, 143), (610, 148), (515, 157), (450, 166), (392, 178), (318, 202), (268, 232), (232, 264), (184, 310), (146, 346), (137, 366), (140, 384), (158, 410), (180, 440), (208, 484),
        (246, 530), (288, 580)]
FAINT = {'near': 0.26, 'as': 0.14, 'far': 0.0}      # how much of the map may lie on the nearest corner of a number's box (the digits are within)
ELSEWHERE, TRACE, NONE = 12, 0.05, 0.02             # a car's picture so many px elsewhere: this much of the map on a number ("far"), on the glow's edge

SHADOW = {'r': 4, 'a': 0.4}         # under every word: soft, no ground
SHADE = [0.6, 0.7]                  # how much darker the map is in the middle of the words by day, by night (their white is greyer then)
PAD = 2 * SHADOW['r']


def font(name):
    base, _, px = name.partition('@')
    with open(os.path.join(PANEL, 'fonts', base + '.json'), encoding='utf-8') as f:
        m = json.load(f)
    k = int(px) / m['size'] if px else 1
    return {'cell': round(m['cellHeight'] * k), 'base': round(m['baseline'] * k), 'digit': round(m['glyphs']['0']['advance'] * k)}


def full(left):
    return left + [[W - x, y] for x, y in reversed(left)]


def sides(pts, out=0):
    """[nx, ny, d]: a point is nx * x + ny * y + d px inside; the corners run against the clock on the screen."""
    s = []
    for i, p in enumerate(pts):
        q = pts[(i + 1) % len(pts)]
        n = math.hypot(q[0] - p[0], q[1] - p[1])
        nx, ny = (q[1] - p[1]) / n, -(q[0] - p[0]) / n
        s.append((nx, ny, -(nx * p[0] + ny * p[1]) + out))
    return s


def shows(sd, x, y):
    """How much of the map shows at x, y (shared/stock_map.js shows()): the corners are arcs of ROUND."""
    m = min(a * x + b * y + c for a, b, c in sd)
    if m < ROUND:
        q = []
        for i, b in enumerate(sd):
            a = sd[i - 1]
            det, p, r = a[0] * b[1] - b[0] * a[1], a[2] - ROUND, b[2] - ROUND
            q.append(((a[1] * r - b[1] * p) / det, (b[0] * p - a[0] * r) / det))
        away = []
        for i, a in enumerate(q):
            b = q[(i + 1) % len(q)]
            ex, ey = b[0] - a[0], b[1] - a[1]
            k = max(0, min(1, ((x - a[0]) * ex + (y - a[1]) * ey) / (ex * ex + ey * ey)))
            away.append(math.hypot(x - a[0] - k * ex, y - a[1] - k * ey))
        m = ROUND - min(away)
    t = max(0, min(1, m / FEATHER))
    return t * t * (3 - 2 * t)


def measure(px):
    """The most of the map on a number (its worst corner) and on the glow's edge, with the outline px further out."""
    sd = sides(full(OUTLINE), px)
    numbers = max(shows(sd, x, y) for g in BMW.values() for b in g for x in (b[0], b[2]) for y in (b[1], b[3]))
    glow = max(shows(sd, x, y) for p in GLOW for x, y in (p, (W - p[0], p[1])))
    return numbers, glow


def T(id, x, y, w, h, text, fnt, color, align='left', **kw):
    """A text whose own box is x, y, w, h: the widget is PAD wider on every side, for the shadow."""
    return dict({'id': id, 'type': 'text', 'z': 5, 'x': x - PAD, 'y': y - PAD, 'w': w + 2 * PAD, 'h': h + 2 * PAD, 'text': text, 'font': fnt, 'color': color, 'align': align,
                 'shadow': SHADOW}, **kw)


def build():
    big, small = font('k_speed'), font('k_label')
    right, base, rule = 484, 420, [340, 640, 433, 3]        # the digits' right end, what they stand on, the line under them
    y = base - big['base']
    w = [
        {'id': 'under', 'type': 'contour', 'z': 1, 'x': MAP[0], 'y': MAP[1], 'w': MAP[2], 'h': MAP[3],
         'hole': MAP, 'holeWhen': 'mapUp', 'holeInset': 0, 'holePart': PART,
         'outline': full(OUTLINE), 'round': ROUND, 'feather': FEATHER, 'plate': PLATE, 'holeFeather': PLATE_FEATHER, 'rule': rule,
         'shade': SHADE, 'shades': [
             # the speed, with the turn and the camera; the song
             [{'at': [336, 364, 224, 70]}, {'at': [346, 268, 150, 56], 'showWhen': 'navUp'}, {'at': [350, 462, 156, 42], 'showWhen': 'camSign'}],
             [{'at': [1300, 418, 340, 70], 'hug': ['song', 'artist']}]]},
        T('speed', right - 3 * big['digit'], y, 3 * big['digit'], big['cell'], '{{speed}}', 'k_speed', 'fg', 'right'),
        T('speed_unit', right + 14, base - small['base'], 74, small['cell'], '{{u:speedLc}}', 'k_label', 'fg'),
        # a camera's limit and how far it is, under the line
        {'id': 'cam_limit', 'type': 'limit', 'z': 5, 'x': 346, 'y': 454, 'w': 58, 'h': 58},
        T('cam_dist', 418, 483 - round(small['cell'] / 2), 110, small['cell'], '{{camDist}}', 'k_label', 'fg', showWhen='camSign'),
        # the song, where BMW has its own; off with the setting
        T('song', 1300, 414, 340, font('ru_title@30')['cell'], '{{mediaTitle}}', 'ru_title@30', 'fg', 'center', ellipsis=True, showWhen='media', toggle='stockMusic', hugged=True),
        T('artist', 1300, 458, 340, font('ru_artist@24')['cell'], '{{mediaArtist}}', 'ru_artist@24', 'fg', 'center', ellipsis=True, showWhen='media', toggle='stockMusic', hugged=True),
        # the next turn: the arrow and the distance, over the speed
        {'id': 'nav', 'type': 'nav', 'z': 6, 'x': 338, 'y': 258, 'w': 200, 'h': 76, 'showWhen': 'mapUp', 'align': 'left', 'brief': True, 'unitPx': 26, 'shadow': SHADOW},
        # the tag of the demo drive: on the map as well, never on BMW's own
        {'id': 'demo_tag', 'type': 'badge', 'tone': 'demo', 'z': 5, 'x': 904, 'y': 214, 'w': 112, 'h': 36, 'text': 'DEMO', 'font': 'head', 'spacing': 2},
    ]
    ids = [x['id'] for x in w]
    assert len(ids) == len(set(ids)), 'widget ids repeat'
    out = {'schemaVersion': 2, 'name': 'BMW + карта', 'theme': 'stockmap', 'mapLive': True, 'mapStrict': True, 'packWaste': 6, '_about': ABOUT, 'widgets': w}
    return json.dumps(out, ensure_ascii=False, indent=2) + '\n', len(w)


ABOUT = 'BMW\'s own dials with the phone\'s map between them. Made by design/make_stockmap.py: edit the script, not this file.'


def main():
    for move in MOVES:
        numbers, glow = measure(MOVES[move])
        far_numbers, far_glow = measure(MOVES[move] + ELSEWHERE)
        print('%-4s the map on BMW\'s numbers %.3f, on the glow\'s edge %.3f; the picture %d px elsewhere: %.3f, %.3f' % (move, numbers, glow, ELSEWHERE, far_numbers, far_glow))
        if numbers > FAINT[move] or far_glow > NONE or (move == 'far' and far_numbers > TRACE):
            sys.exit('the outline ("%s") runs into BMW\'s own' % move)
    text, n = build()
    if '--check' in sys.argv:
        try:
            with open(BUILTIN, encoding='utf-8') as f:
                have = f.read()
        except OSError as e:
            sys.exit('not readable: %s %s' % (BUILTIN, e))
        if have != text:
            sys.exit('differs: %s is not what design/make_stockmap.py makes (run it, or bring the script in step)' % BUILTIN)
        print('same:', BUILTIN, '-', n, 'widgets')
        return
    out = sys.argv[sys.argv.index('--out') + 1] if '--out' in sys.argv else BUILTIN
    with open(out, 'w', encoding='utf-8') as f:
        f.write(text)
    print('wrote', out, '-', n, 'widgets')


if __name__ == '__main__':
    main()
