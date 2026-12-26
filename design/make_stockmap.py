#!/usr/bin/env python3
"""Cat Clusters' theme "BMW + map" (the cluster, target panel): BMW's own dials with the phone's map between them.

The source of the shipped apps/cat_clusters/panel/layouts/stockmap.json: edit this script and run it again, never the
JSON by hand (tools/stock_map_check.js checks that the two agree, byte for byte, and measures the outline again).

    python3 design/make_stockmap.py            # write apps/cat_clusters/panel/layouts/stockmap.json
    python3 design/make_stockmap.py --check    # make it in memory: exit 1 when the shipped file differs
    python3 design/make_stockmap.py --out F    # write F instead

The panel is 1920x720. BMW draws the dials; cluster-render cuts the map out along OUTLINE and we draw a few words on it
(shared/stock_map.js has the rules, the shader is shaders.js CONTOUR).

THE OUTLINE is our own, measured on photos of seven cars' dials (G and F4x models, Dec 2026; the photos are not here), in every drive
mode. The ruler is a grid of the panel's own pixels that we drew on a car's panel and that was photographed with BMW's dials round it
(0.44.0): each other photo was straightened until BMW's line and numbers lay where they do beside that grid. Up to 0.43.0 the ruler was the
dial's line alone, and all of it stood too low: 47 px at the top, 33 in the middle, 7 to 11 at the bottom. The dials' line, glow and free space
are the same in every mode; what changes is colour, and BMW draws that. The cars agree within some 5 px (the right half's glow lies up to
8 px further in at the bottom than the left one's), and a picture may sit 10 px or so elsewhere: the setting "stockEdge" moves the outline.

NOTHING IS BLACK between the map and BMW's glow: the map runs up to the glow's crisp inner edge (GLOW) and BMW's numbers stand on
it, a car's lettering at the top between the two scales too (LETTERS: an "M135i"; others have an "M" there, many nothing). Our picture lies over BMW's, so in
a band inside the outline, UNDER px wide, it is laid as if it were under BMW's: its colour is there, but it takes away only COVER
of what BMW draws (cluster-render's contour_under), and no colour of it is brighter there than LIGHT, or white numbers would be
lost on a white map. COVER is [by day, by night]: a dark map needs less of it, and BMW's numbers stay whiter.

WHAT BMW DRAWS UNDER IT is not its numbers alone: BMW's own map is there too, whenever the cluster shows it, with an arrow of its own at the place of the
phone's. The band lets it through as well. So the band does not run along the bottom, where BMW has no number between the two scales: the outline goes on
below the end of the map, out of sight, and a hole (FOOT) ends the map there, about y 604, where BMW's own ends, above the digits of BMW's road sign. In the
middle of the bottom the map is then as deep inside its outline as it has to be to hide BMW's arrow and most of its streets.

Nobody knows yet how the cluster lays our picture on its own, so everything here is worked out both ways
("premultiplied": our colour is added; "straight": it is multiplied by its alpha once more). main() refuses numbers with which
  - the glow loses more than a trace of its light, or more than half of it with the picture ELSEWHERE;
  - a gap is left: NEAR px inside the glow's edge the map must be there with all its colour, and no darker than GREY on a white map;
  - a number of BMW's can't be read: its digit nearest to the middle at least 3 : 1 on a white map, 4.5 : 1 on a dark one;
  - the digits of BMW's road sign are under the map (their first row under more than a trace of it);
  - the lettering at the top can't be read;
  - BMW's own map is seen in ours: of its arrow more than ARROW, of its streets under the arrow more than STREETS.
CLEAR is the other shape, the setting's "up to the numbers": the map ends in front of them and fades to nothing, all of it ours.
It is there for a car on which the first one looks wrong; there a number gets no more of the map than FAINT and the glow none, and it has no FOOT.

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

# the left half from the top middle down to the bottom middle; the right one is its mirror. Its bottom is not the map's: FOOT is
OUTLINE = [[760, 79], [430, 107], [309, 150], [162, 284], [142, 371], [217, 512], [301, 605], [760, 666]]
ROUND, FEATHER = 44, 15
# the hole that ends the map at the bottom, all the way across: it goes up and down with the outline's setting (HOLE_FEATHER, below, is how softly)
FOOT = [260, 610, 1400, 110]
UNDER, COVER, LIGHT = 155, [0.42, 0.36], 0.46
CLEAR = {'outline': [[664, 112], [470, 140], [330, 225], [218, 341], [248, 459], [309, 524], [493, 569], [759, 627]], 'round': 70, 'feather': 52}
# the phone's 1088x480 picture enlarged SCALE times; of it goes only what the outline can show, wherever the setting puts it (a
# smaller picture to draw every frame). The phone's own arrow (535,350 of it) stands at 946,525
SCALE = 1.5625
PART = [0, 62, 1088, 352]
MAP = [110, 75, round(PART[2] * SCALE), round(PART[3] * SCALE)]
# BMW's message plate at the bottom (x 702 to 1212, y 597 to 700 on a straightened photo) and the triangle at its right (x 1234 to 1276, y 588 to 624), a
# little wider, and how softly the map ends at it and at FOOT (a host has one softness for all its holes): on the photo BMW's own map ends at y 588
# there; more of either is a black slab over the message
PLATE, HOLE_FEATHER = [690, 588, 610, 132], 14
MOVES = {'as': 0, 'near': 8, 'far': -12, 'clear': 0}      # shared/stock_map.js EDGE

# what BMW has inside its line: numbers (x0, y0, x1, y1; every car's), and points of the glow's inner edge (left half)
BMW = {
    'speed': [(363, 571, 408, 618), (243, 548, 310, 594), (161, 447, 231, 492), (123, 329, 184, 362), (193, 204, 284, 246), (313, 113, 403, 160), (471, 77, 566, 123),
              (647, 64, 753, 123), (402, 586, 479, 616)],
    'revs to 6': [(1504, 564, 1559, 622), (1671, 477, 1722, 539), (1750, 305, 1798, 367), (1670, 180, 1725, 244), (1541, 98, 1589, 158), (1370, 72, 1421, 136), (1206, 56, 1246, 109),
                  (1423, 559, 1512, 626)],
    'revs to 7': [(1612, 528, 1662, 589), (1692, 422, 1748, 485), (1737, 303, 1798, 370), (1664, 180, 1718, 247), (1543, 105, 1597, 163), (1373, 66, 1425, 124), (1203, 54, 1247, 113)],
    # ECO PRO's right scale: the consumption, with the average inside it (the left one is the speed's)
    'ECO PRO': [(1287, 87, 1340, 115), (1437, 106, 1481, 133), (1493, 150, 1615, 178), (1690, 228, 1715, 254), (1757, 333, 1782, 360), (1429, 591, 1552, 615), (1688, 529, 1721, 553)],
    # the right scale of a car that shows its power in per cent, and the left one to 330 with it
    'power, 330': [(645, 74, 740, 106), (478, 86, 570, 118), (325, 122, 412, 154), (212, 212, 296, 244), (122, 326, 212, 358), (170, 440, 238, 472), (1182, 73, 1270, 105),
                   (1334, 80, 1396, 112), (1468, 102, 1534, 134), (1576, 151, 1642, 183), (1674, 227, 1740, 259), (1745, 324, 1790, 362), (1470, 586, 1606, 612)],
}
GLOW = [(705, 94), (610, 99), (546, 104), (482, 113), (420, 124), (390, 130), (332, 152), (293, 177), (257, 206), (208, 253), (184, 278), (166, 306), (156, 338), (154, 358),
        (161, 384), (177, 419), (203, 468), (222, 494), (240, 519), (262, 546), (287, 570), (302, 587), (322, 599), (345, 602), (400, 604), (470, 605)]
LETTERS = (838, 88, 1086, 120)      # an F40's "M135i"
SIGN = (541, 605)                   # the first row of the digits in BMW's road sign (a round one, 82 px, its middle at 541,623)
FAINT, NONE = 0.14, 0.02            # CLEAR: how much of the map may lie on the nearest corner of a number's box, on the glow's edge
ELSEWHERE = 12                      # a car's picture of the dials may sit so many px elsewhere
TUBE = 10                           # the glow's body begins so far outside its crisp inner edge
NEAR, GREY = 8, 50                  # ... and so far inside of it the map is all there, no darker than this on a white map (of 255)
OWN = [[(x, y) for x in (916, 946, 976) for y in (497, 515, 537)], [(x, 575) for x in (760, 960, 1160)]]      # BMW's own map: its arrow, its streets below
ARROW, STREETS = 0.08, 0.3          # ... and how much of them may be seen in ours, of 1. No other number here keeps the band from growing over them
DIGIT, WHITE, DARK = 30, 240, (31, 42, 56)      # a digit's width, BMW's white, a phone's map by night

SLATE = [28, 36, 48]                # a phone's map by night, about: what is dark round our words is this, never black (the shader has it too)
SHADOW = {'r': 10, 'a': 0.54, 'rgb': SLATE}      # under every word: a soft halo, no ground
SHADE = [0.54, 0.68]                # how much of that veil lies on the map in the middle of the words, white and by night (their white is greyer then)
# with the sun up a phone's map is white: the words are dark on it, as its own names are, with no veil but a camera's (CAM); their halo is light, seen on a dark map alone
DAY = {'color': SLATE + [255], 'shadow': {'r': SHADOW['r'], 'a': 0.76, 'rgb': [246, 248, 252]}}
PAD = 2 * SHADOW['r']
# a speed camera, large under the line: the sign (its middle, how wide), the words beside it (their left edge, the room they have; the lines they
# stand on, by what they say), the bar between them, all of it over BMW's own number at y 571: FOOT is where the veil on the map begins to go and is gone,
# SOFT how wide it goes out elsewhere, SHADE how much of the map it takes (white, by night, and by day in white: a little more than round the other words
# by night, the map is brighter here: BMW's numbers are far, there is no band). The words' halo is a narrow one: a wide one is a pale plate where the map ends at the bottom
CAM = {'sign': [391, 499, 100], 'text': [460, 340], 'bar': [461, 508, 216, 5], 'foot': [526, 571], 'soft': 84, 'shade': [0.54, 0.69, 0.5],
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


def left(x, y, out=0):
    """How much of the map FOOT leaves there."""
    x0, y0, w, h = FOOT
    return smooth(math.hypot(max(x0 - x, 0, x - x0 - w), max(y0 + out - y, 0, y - y0 - out - h)) / HOLE_FEATHER)


def on(d, grey, bmw, straight, cover=COVER[0], show=1):
    """What the driver sees there, 0 to 255: a map of this grey over BMW's own picture; show: how much of the map a hole leaves."""
    w, a, most = laid(d, cover)
    w, a = w * show, a * show
    ours = min(grey, 255 * most) * w
    return min(255, ours * (a if straight else 1) + bmw * (1 - a))


def reads(d, grey, straight, show=1):
    """The contrast of a white digit of BMW's with the map round it, by day or by night: the lower one."""
    return min((lum(on(d, grey, WHITE, straight, c, show)) + 0.05) / (lum(on(d, grey, 0, straight, c, show)) + 0.05) for c in COVER)


def inner(b):
    """The middle of the digit of a number that is nearest to the panel's middle."""
    x0, y0, x1, y1 = b
    half = min(DIGIT, x1 - x0) / 2
    return (x1 - half if x0 < W / 2 else x0 + half), (y0 + y1) / 2


def beside(px):
    """The points of the glow's edge, both halves, so many px further in (out: less than 0)."""
    p = []
    for i, (x, y) in enumerate(GLOW):
        a, b = GLOW[max(0, i - 1)], GLOW[min(len(GLOW) - 1, i + 1)]
        n = math.hypot(b[0] - a[0], b[1] - a[1])
        q = (x + (b[1] - a[1]) / n * px, y - (b[0] - a[0]) / n * px)
        p += [q, (W - q[0], q[1])]
    return p


def check(move, px):
    """What is wrong with OUTLINE moved out by px: a list of words; and its numbers."""
    sd = sides(full(OUTLINE), px)
    at = lambda q: (depth(sd, ROUND, q[0], q[1]), left(q[0], q[1], px))
    lies = lambda pts, i, cover=COVER[0]: [laid(d, cover)[i] * show for d, show in map(at, pts)]
    digits = [at(inner(b)) for g in BMW.values() for b in g]
    read = lambda grey, pts: min(reads(d, grey, c, show) for d, show in pts for c in (0, 1))
    near = [at(q) for q in beside(NEAR)]
    x0, y0, x1, y1 = LETTERS
    n = {'white': read(255, digits), 'dark': read(max(DARK), digits), 'letters': read(255, [at((x, (y0 + y1) / 2)) for x in (x0, (x0 + x1) / 2, x1)]),
         'digit': max(d for d, _ in digits), 'edge': max(lies(beside(0), 1)), 'tube': max(lies(beside(-TUBE), 1)), 'elsewhere': max(lies(beside(ELSEWHERE), 1)),
         'near': min(laid(d)[0] * show for d, show in near), 'grey': min(on(d, 255, 0, 1, show=show) for d, show in near), 'sign': lies([SIGN], 1)[0],
         'arrow': 1 - min(lies(OWN[0], 1, min(COVER))), 'streets': 1 - min(lies(OWN[1], 1, min(COVER)))}
    bad = []
    if move == 'as':
        bad += ['a gap at the glow'] if n['near'] < 0.95 or n['grey'] < GREY else []
        bad += ['the road sign covered'] if n['sign'] > 0.25 else []
        bad += ['the glow covered'] if n['tube'] > 0.05 or n['edge'] > COVER[0] else []
        bad += ['BMW\'s own map is seen in ours'] if n['arrow'] > ARROW or n['streets'] > STREETS else []
    bad += ['the glow covered with the picture elsewhere'] if move != 'near' and n['elsewhere'] > 0.5 else []
    bad += ['a number can\'t be read'] if n['white'] < (3 if move != 'near' else 2.6) or n['dark'] < (4.5 if move != 'near' else 4) else []
    bad += ['the lettering at the top can\'t be read'] if n['letters'] < 3 else []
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
         'clear': dict(CLEAR, outline=full(CLEAR['outline'])), 'foot': FOOT, 'plate': PLATE, 'holeFeather': HOLE_FEATHER, 'rule': rule,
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
        print('%-5s BMW\'s numbers on a white map %.1f : 1, on a dark one %.1f : 1 (the deepest digit %.0f px inside), the lettering %.1f : 1; of the glow\'s light taken %.2f at its edge, '
              '%.2f in it, %.2f with the picture %d px elsewhere; %d px inside the glow the map %.2f there, %.0f of 255 on a white one; of the road sign\'s digits %.2f; of BMW\'s own arrow seen %.2f, of its streets %.2f'
              % (move, n['white'], n['dark'], n['digit'], n['letters'], n['edge'], n['tube'], n['elsewhere'], ELSEWHERE, NEAR, n['near'], n['grey'], n['sign'], n['arrow'], n['streets']))
        wrong += ['%s: %s' % (move, q) for q in bad]
    bad, numbers, glow = check_clear()
    print('clear the map on BMW\'s numbers %.3f, on the glow\'s edge %.3f with the picture %d px elsewhere' % (numbers, glow, ELSEWHERE))
    wrong += bad
    if wrong:
        sys.exit('\n'.join(wrong))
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
