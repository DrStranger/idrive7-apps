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
10 to 15 px elsewhere on the panel: the setting "stockEdge" moves the outline.

NOTHING IS BLACK between the map and BMW's glow: the map runs up to the glow's crisp inner edge (about 48 px inside the white line at
the top, 58 at the sides) and BMW's numbers stand on it. At the bottom it ends where BMW's own map does, at y 631 in the middle, and higher at
the sides: above the digits of BMW's road sign. Our picture lies over BMW's, so in
a band inside the outline, UNDER px wide, it is laid as if it were under BMW's: its colour is there, but it takes away only COVER
of what BMW draws (cluster-render's contour_under), and no colour of it is brighter there than LIGHT, or white numbers would be
lost on a white map. COVER is [by day, by night]: a dark map needs less of it, and BMW's numbers stay whiter. Nobody knows yet how the cluster lays our picture on its own, so everything here is worked out both ways
("premultiplied": our colour is added; "straight": it is multiplied by its alpha once more). main() refuses numbers with which
  - the glow loses more than a trace of its light, or more than half of it with the picture ELSEWHERE;
  - a gap is left: NEAR px inside the glow's edge the map must be there with all its colour, and no darker than GREY on a white map;
  - a number of BMW's can't be read: its digit nearest to the middle at least 3 : 1 on a white map, 4.5 : 1 on a dark one;
  - the digits of BMW's road sign are under the map (their first row under more than a trace of it).
CLEAR is the other shape, the setting's "up to the numbers": the map ends in front of them and fades to nothing, all of it ours.
It is there for a car on which the first one looks wrong; there a number gets no more of the map than FAINT and the glow none.

THE WORDS stand where BMW has its own, in their sizes: the digital speed (on the photos the digits are 60 to 70 px tall,
their right end at about x 480, "km/h" after them, a thin line under both from x 345 to 640 at y 430), the song at the
right (its middle at x 1470, the title at y 433, the artist at y 475). The next turn over the speed and a speed camera
under it (CAM, shared/cam_block.js) keep the same left edge. The car's arrow of the phone's picture stands at 946,525: nothing is there.
By day they are dark on the phone's white map (DAY). By night, and while the time is not known, they are white, each with a soft halo (SHADOW)
and the map with a thin veil round them (SHADE), both of the colour of a map by night and never black, only while the words are there and with no
edge to see. Which map the phone shows nobody tells, so both kinds read on a white and on a dark one: 4.5 : 1 at least for the small ones (stock_map_check).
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
OUTLINE = [[760, 129], [443, 156], [318, 191], [251, 233], [118, 363], [202, 491], [301, 607], [760, 631]]
ROUND, FEATHER = 30, 15
UNDER, COVER, LIGHT = 120, [0.42, 0.36], 0.44
CLEAR = {'outline': [[664, 156], [402, 186], [286, 267], [174, 369], [235, 478], [309, 538], [493, 580], [759, 634]], 'round': 70, 'feather': 52}
# the phone's 1088x480 picture enlarged SCALE times; of it goes only what the outline can show, wherever the setting puts it (a
# smaller picture to draw every frame). The phone's own arrow (535,350 of it) stands at 946,525
SCALE = 1.5625
PART = [0, 94, 1088, 336]
MAP = [110, 125, round(PART[2] * SCALE), round(PART[3] * SCALE)]
# BMW's message plate at the bottom (x 705 to 1220, y 604 to 700 on a straightened photo) and the triangle at its right (x 1243 to 1288, y 593 to 628), a
# little wider, and how softly the map ends at it: on the photo BMW's own map ends at y 590 there; more of either is a black slab over the message
PLATE, PLATE_FEATHER = [690, 599, 610, 121], 14
MOVES = {'as': 0, 'near': 8, 'far': -10, 'clear': 0}      # shared/stock_map.js EDGE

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
SIGN = (541, 613)                   # the first row of the digits in BMW's road sign (a round one, 82 px, its middle at 541,630)
FAINT, NONE = 0.14, 0.02            # CLEAR: how much of the map may lie on the nearest corner of a number's box, on the glow's edge
ELSEWHERE = 12                      # a car's picture of the dials may sit so many px elsewhere
TUBE = 10                           # the glow's body begins so far outside its crisp inner edge
NEAR, GREY = 8, 50                  # ... and so far inside of it the map is all there, no darker than this on a white map (of 255)
DIGIT, WHITE, DARK = 30, 240, (31, 42, 56)      # a digit's width, BMW's white, a phone's map by night

SLATE = [28, 36, 48]                # a phone's map by night, about: what is dark round our words is this, never black (the shader has it too)
SHADOW = {'r': 10, 'a': 0.54, 'rgb': SLATE}      # under every word: a soft halo, no ground
SHADE = [0.54, 0.68]                # how much of that veil lies on the map in the middle of the words, white and by night (their white is greyer then)
# with the sun up a phone's map is white: the words are dark on it, as its own names are, with no veil but a camera's (CAM); their halo is light, seen on a dark map alone
DAY = {'color': SLATE + [255], 'shadow': {'r': SHADOW['r'], 'a': 0.76, 'rgb': [246, 248, 252]}}
PAD = 2 * SHADOW['r']
# a speed camera, large under the line: the sign (its middle, how wide), the words beside it (their left edge, the room they have; the lines they
# stand on, by what they say), the bar between them, all of it over BMW's own number at y 582: FOOT is where the veil on the map begins to go and is gone,
# SOFT how wide it goes out elsewhere. The words' halo is a narrow one: a wide one is a pale plate where the map ends at the bottom
CAM = {'sign': [391, 499, 100], 'text': [460, 340], 'bar': [461, 508, 216, 5], 'foot': [532, 577], 'soft': 84, 'shade': SHADE + [0.5],
       'lines': {'dist': [494, 543], 'avg': [494, 543], 'words': [497, 534], 'fault': [483, 514, 543], 'lone': 512},
       'fonts': {'sign': ['k_speed', 'ru_title'], 'big': ['k_cam'], 'unit': 'ru_title@30', 'words': ['ru_title@40', 'ru_title@34', 'ru_title@30'],
                 'fault': ['ru_title@34', 'ru_title@30'], 'line': ['ru_title@25', 'ru_artist@22'], 'sub': ['ru_artist@22', 'ru_artist@20']}}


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


def depth(sd, rnd, x, y):
    """How far inside the outline x, y lies (shared/stock_map.js depth()): the corners are arcs of rnd."""
    m = min(a * x + b * y + c for a, b, c in sd)
    if m >= rnd:
        return m
    q = []
    for i, b in enumerate(sd):
        a = sd[i - 1]
        det, p, r = a[0] * b[1] - b[0] * a[1], a[2] - rnd, b[2] - rnd
        q.append(((a[1] * r - b[1] * p) / det, (b[0] * p - a[0] * r) / det))
    away = []
    for i, a in enumerate(q):
        b = q[(i + 1) % len(q)]
        ex, ey = b[0] - a[0], b[1] - a[1]
        k = max(0, min(1, ((x - a[0]) * ex + (y - a[1]) * ey) / (ex * ex + ey * ey)))
        away.append(math.hypot(x - a[0] - k * ex, y - a[1] - k * ey))
    return rnd - min(away)


def smooth(t):
    t = max(0, min(1, t))
    return t * t * (3 - 2 * t)


def lum(c):
    c = max(0, min(255, c)) / 255
    return c / 12.92 if c <= 0.04045 else ((c + 0.055) / 1.055) ** 2.4


def laid(d, cover=COVER[0]):
    """The map d px inside OUTLINE: how much of its colour, how much it takes from BMW's picture, the most a colour may have."""
    w, t = smooth(d / FEATHER), smooth(d / UNDER)
    return w, w * (cover + (1 - cover) * t), LIGHT + (1 - LIGHT) * t


def on(d, grey, bmw, straight, cover=COVER[0]):
    """What the driver sees there, 0 to 255: a map of this grey over BMW's own picture."""
    w, a, most = laid(d, cover)
    ours = min(grey, 255 * most) * w
    return min(255, ours * (a if straight else 1) + bmw * (1 - a))


def reads(d, grey, straight):
    """The contrast of a white digit of BMW's with the map round it, by day or by night: the lower one."""
    return min((lum(on(d, grey, WHITE, straight, c)) + 0.05) / (lum(on(d, grey, 0, straight, c)) + 0.05) for c in COVER)


def inner(b):
    """The middle of the digit of a number that is nearest to the panel's middle."""
    x0, y0, x1, y1 = b
    half = min(DIGIT, x1 - x0) / 2
    return (x1 - half if x0 < W / 2 else x0 + half), (y0 + y1) / 2


def check(move, px):
    """What is wrong with OUTLINE moved out by px: a list of words; and its numbers."""
    sd = sides(full(OUTLINE), px)
    at = lambda x, y: depth(sd, ROUND, x, y)
    both = [(q[0], q[1]) for q in GLOW] + [(W - q[0], q[1]) for q in GLOW]
    glow = [at(x, y) for x, y in both]
    worst = max(at(*inner(b)) for g in BMW.values() for b in g)
    n = {'digit': worst, 'white': min(reads(worst, 255, c) for c in (0, 1)), 'dark': min(reads(worst, max(DARK), c) for c in (0, 1)),
         'edge': laid(max(glow))[1], 'tube': laid(max(glow) - TUBE)[1], 'near': laid(min(glow) + NEAR)[0], 'grey': on(min(glow) + NEAR, 255, 0, 1),
         'elsewhere': laid(max(glow) + ELSEWHERE)[1], 'sign': laid(at(*SIGN))[1]}
    bad = []
    if move == 'as':
        bad += ['a gap at the glow'] if n['near'] < 0.95 or n['grey'] < GREY else []
        bad += ['the road sign covered'] if n['sign'] > 0.25 else []
        bad += ['the glow covered'] if n['tube'] > 0.05 or n['edge'] > COVER[0] else []
    bad += ['the glow covered with the picture elsewhere'] if move != 'near' and n['elsewhere'] > 0.5 else []
    bad += ['a number can\'t be read'] if n['white'] < (3 if move != 'near' else 2.6) or n['dark'] < (4.5 if move != 'near' else 4) else []
    return bad, n


def check_clear():
    sd = sides(full(CLEAR['outline']))
    m = lambda x, y, out=0: smooth((depth(sides(full(CLEAR['outline']), out) if out else sd, CLEAR['round'], x, y)) / CLEAR['feather'])
    numbers = max(m(x, y) for g in BMW.values() for b in g for x in (b[0], b[2]) for y in (b[1], b[3]))
    glow = max(m(x, y, ELSEWHERE) for p in GLOW for x, y in (p, (W - p[0], p[1])))
    return (['"clear" runs into BMW\'s own'] if numbers > FAINT or glow > NONE else []), numbers, glow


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
         'outline': full(OUTLINE), 'round': ROUND, 'feather': FEATHER, 'under': UNDER, 'cover': COVER, 'light': LIGHT,
         'clear': dict(CLEAR, outline=full(CLEAR['outline'])), 'plate': PLATE, 'holeFeather': PLATE_FEATHER, 'rule': rule,
         'shade': SHADE, 'day': DAY, 'shades': [
             # the speed, with the turn; the song
             [{'at': [336, 364, 224, 70]}, {'at': [346, 268, 150, 56], 'showWhen': 'navUp'}],
             [{'at': [1300, 418, 340, 70], 'hug': ['song', 'artist']}]]},
        T('speed', right - 3 * big['digit'], y, 3 * big['digit'], big['cell'], '{{speed}}', 'k_speed', 'fg', 'right', camTone=True),
        T('speed_unit', right + 14, base - small['base'], 74, small['cell'], '{{u:speedLc}}', 'k_label', 'fg'),
        # a speed camera, under the line: what lies under it, then its sign and its words
        {'id': 'cam_glow', 'type': 'camglow', 'z': 4, 'x': 270, 'y': 380, 'w': 630, 'h': 198, 'sign': CAM['sign'], 'bar': CAM['bar'], 'foot': CAM['foot'], 'soft': CAM['soft'], 'shade': CAM['shade']},
        {'id': 'cam', 'type': 'camblock', 'own': True, 'z': 5, 'x': 334, 'y': 440, 'w': 486, 'h': 136, 'sign': CAM['sign'], 'text': CAM['text'], 'lines': CAM['lines'],
         'fonts': CAM['fonts'], 'shadow': dict(SHADOW, r=6)},
        # the song, where BMW has its own; off with the setting
        T('song', 1300, 414, 340, font('ru_title@30')['cell'], '{{mediaTitle}}', 'ru_title@30', 'fg', 'center', ellipsis=True, showWhen='media', toggle='stockMusic', hugged=True),
        T('artist', 1300, 458, 340, font('ru_artist@24')['cell'], '{{mediaArtist}}', 'ru_artist@24', 'fg', 'center', ellipsis=True, showWhen='media', toggle='stockMusic', hugged=True),
        # the next turn: the arrow and the distance, over the speed
        {'id': 'nav', 'type': 'nav', 'z': 6, 'x': 338 - PAD, 'y': 258 - PAD, 'w': 200 + 2 * PAD, 'h': 76 + 2 * PAD, 'showWhen': 'mapUp', 'align': 'left', 'brief': True, 'unitPx': 26, 'shadow': SHADOW},
        # the tag of the demo drive: on the map as well, never on BMW's own
        {'id': 'demo_tag', 'type': 'badge', 'tone': 'demo', 'z': 5, 'x': 904, 'y': 214, 'w': 112, 'h': 36, 'text': 'DEMO', 'font': 'head', 'spacing': 2},
    ]
    ids = [x['id'] for x in w]
    assert len(ids) == len(set(ids)), 'widget ids repeat'
    out = {'schemaVersion': 2, 'name': 'BMW + карта', 'theme': 'stockmap', 'mapLive': True, 'mapStrict': True, 'packWaste': 6, '_about': ABOUT, 'widgets': w}
    return json.dumps(out, ensure_ascii=False, indent=2) + '\n', len(w)


ABOUT = 'BMW\'s own dials with the phone\'s map between them. Made by design/make_stockmap.py: edit the script, not this file.'


def main():
    wrong = []
    for move in ('as', 'near', 'far'):
        bad, n = check(move, MOVES[move])
        print('%-5s BMW\'s numbers on a white map %.1f : 1, on a dark one %.1f : 1 (the deepest digit %.0f px inside); of the glow\'s light taken %.2f at its edge, %.2f in it, '
              '%.2f with the picture %d px elsewhere; %d px inside the glow the map %.2f there, %.0f of 255 on a white one; of the road sign\'s digits %.2f'
              % (move, n['white'], n['dark'], n['digit'], n['edge'], n['tube'], n['elsewhere'], ELSEWHERE, NEAR, n['near'], n['grey'], n['sign']))
        wrong += ['%s: %s' % (move, q) for q in bad]
    bad, numbers, glow = check_clear()
    print('clear the map on BMW\'s numbers %.3f, on the glow\'s edge %.3f with the picture %d px elsewhere' % (numbers, glow, ELSEWHERE))
    if wrong + bad:
        sys.exit('\n'.join(wrong + bad))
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
