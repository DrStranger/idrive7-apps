"""
previews.py - the pictures the settings page shows of each layout (shared/page.js, shared/previews.js).

The centre screen can't draw our layouts live (they are cluster-render layers, many of them GLSL), so each
one is shot on the bench with fixed demo values and shipped as a picture inside the app, per target (panel:
the cluster engine, hud: the HUD engine):
apps/cat_clusters/<target>/previews/<layout>.json = { big, small[, full]: {w, h, c, z} } (full: the HUD's whole
800x480), c = base64 of the picture's colours (r, g, b each), z = base64 of the zlib-deflated numbers of its pixels'
colours, a byte a pixel, or with more than 256 colours all high bytes, then all low ones. Nothing is lost by it, and it
is a sixth shorter than deflated RGBA (0.47.0). The build packs <target>/ into <target>.pack; preview_px.js reads them.

    # the bench must be running (node bench/server.js cat_clusters, BENCH_PORT=...); both engines draw on it
    uv run -q --with pillow python -I tools/previews.py panel 8078
    uv run -q --with pillow python -I tools/previews.py hud 8078
    uv run -q --with pillow python -I tools/previews.py hud@480x240 8078
    # only the layouts named (ids, comma-separated): only their pictures are shot and written, the rest stay as they are
    python3 -I tools/previews.py hud 8078 auto
    python3 -I tools/previews.py hud@480x240 8078 auto
    # ... with Russian words (0.46.0), what differs alone: <layout>.ru.json beside the picture, which stays as it is
    uv run -q --with pillow python -I tools/previews.py labels panel 8078 [layout,...]
    # the drawn pictures (DRAWN: nothing of ours to shoot): no bench, no Chrome
    uv run -q --with pillow python -I tools/previews.py drawn
    # the simple page's own pictures (0.47.0, SIMPLE), out of shots at the displays' own sizes: no bench, no Chrome
    uv run -q --with pillow python -I tools/previews.py simple <folder of shots>

hud@480x240 (docs/F_SERIES_HUD.md 13): the F-series HUD of an F40 (480x240): the same HUD engine and h_ settings, with
the bench's HUD at 480x240 (BENCH_HUD=480x240, or the tool switches it with POST /api/bench/hud and back afterwards).
Each theme's picture is what the engine draws at that size (its hand-made <name>@480x240.json, else the 800x480 one
fitted), saved as hud/previews/<name>@480x240.json: big and small cut round the visible window (approximate: 12,44
444x165, the window plus 10 px), full the whole 480x240 at 2x (the Position tab). page.js shows them on a 480x240 HUD.
The hud target checks the bench's HUD is 800x480 the same way.

The target picks the engine's settings (c_ for the cluster, h_ for the HUD: c_hudLayout, h_hudLayout, ...) and the
bench page's view (?view=<target>). The bench's settings are put back afterwards. A layout that shows next to nothing
with the common values gets its own (STATE): the HUD's Auto (0.34.0) shows its oil row at 45 C, else its card would be
an empty picture. Every picture is shot in km/h, °C and bar (0.36.0: UNITS, put back afterwards; till then they were in
whatever the bench was set to, mostly mph and °F), and its file says so ("units": "metric"). The raw shots are kept in
../design/previews-src/cat_clusters/<target>/ (PREVIEWS_RAW=<folder> puts them elsewhere).

Drawn (0.38.0): bmw_map, the picture of «BMW with the map» (the cluster's choice "off" while the phone's map is on it).
We draw nothing then, so there is nothing to shoot: bmw_map() below is our own sketch of any cluster with two dials and a
map between them (no BMW artwork, no photo), saved as the others are, with the same demo values and units.

Simple (0.47.0, shared/simple_pics.js): what the simple page shows of a theme where the picture above is not it: the themes' words in
Russian, Track with the phone's map in it (both languages), with mph, Sport and Minimal in the colour of SPORT and ECO PRO, Daily with the
one clock all of them have. Each is a shot of the same made-up values, and only what differs from the picture it stands over is kept, in a few
colours (<target>/simple/<name>.json: { over, take, big: { w, h, z, p } }; take = [the file, x, y, w, h], a part out of another one first; red: what
is blue there turned red first; z = the
deflated rows, half a byte for a pixel: 0 = the one under it stays, 1.. = the colour of p, "rrggbb" each). small only where it looks other than the
preview's small one: words cannot be read in it. Told by the package's limit (page_check PK6).
"""
import base64
import json
import math
import os
import re
import subprocess
import sys
import time
import urllib.request
import zlib

from PIL import Image, ImageChops, ImageDraw, ImageFilter, ImageFont

ROOT = os.path.dirname(os.path.dirname(os.path.abspath(__file__)))
APP = 'cat_clusters'
# each engine's settings carry its prefix in the app's one store (shared/settings_view.js)
PREFIX = {'panel': 'c_', 'hud': 'h_', 'hud@480x240': 'h_'}
# the engine (its data folder and the bench page's view) and the HUD size the bench must say in its hello
ENGINE = {'panel': 'panel', 'hud': 'hud', 'hud@480x240': 'hud'}
HUD_SIZE = {'hud': '800x480', 'hud@480x240': '480x240'}
# a picture's name in the engine's previews/ folder: <layout> at the design size, <layout>@WxH at another
SUFFIX = {'hud@480x240': '@480x240'}
ELSE_WAIT = 28      # s: hud.js ELSE_AFTER_MS (25) and a little: then the readouts the bench's car never sends show another sensor
CHROME = '/Applications/Google Chrome.app/Contents/MacOS/Google Chrome'
SKIP = {'off', 'grid', 'mapcal', 'wincal', 'bmwdials'}           # calibration layouts get no picture
# the units every picture shows (the app's shared settings, no engine prefix): km/h, °C and bar, as the car is set
UNITS = {'units': 'metric', 'tempUnits': 'speed', 'pressureUnits': 'speed', 'powerUnits': 'speed'}
# ... and the language of the themes' own words (0.45.0: they follow the page's): one picture for both languages, in English
LANG = {'uiLanguage': 'en', 'labelLang': 'en'}
# the values every picture shows: 3rd gear at 4200 rpm, 98 km/h, warm engine, a little boost, braking into a left turn
SIGNALS = {'rpm': 4200, 'speed': 98, 'gear': 3, 'oil': 95, 'coolant': 90, 'boost': 1.1, 'torque': 290,
           'fuelL': 38, 'range': 310, 'ambient': 18, 'tyreP': 2.4, 'tyreT': 30, 'gLat': 0.42, 'gLong': -0.3,
           # a made-up song for the Vector layouts' music panel (the bench feeds it as the head unit's now playing)
           'mediaTitle': 'Demo Song', 'mediaArtist': 'Artist Name', 'mediaElapsed': 83, 'mediaTotal': 250}
# a layout's own values over SIGNALS, where the common ones show nothing of it: Auto (0.34.0) draws its cold-oil row (the
# oil can, the bar, the figure) only under 80 C; one light row, so its picture stays small (the package's size)
# Map without a song: its texts would lie on the made-up map's route
STATE = {'auto': {'oil': 45, 'coolant': 60}, 'bigmap': {'mediaTitle': '', 'mediaArtist': ''}, 'stockmap': {'mediaTitle': '', 'mediaArtist': ''}}
# a theme that is mostly the phone's map: shot with the bench's made-up street map (page.html ?phone=), its picture's
# colours in steps of 16 (a map packs badly: a quarter of the size, and the steps are not seen at the gallery's size)
PHONE = {'bigmap': 'night', 'stockmap': 'night'}
# "BMW + map" (0.41.0) draws no dials: BMW's own stay. In its picture our own scales stand for them: the theme Map without
# a phone, the texts in its middle painted out (left, top, right, bottom), and what is above the first number drawn that much taller:
# BMW's dials reach further up than ours (0.44.0)
UNDER = {'stockmap': ('bigmap', ((350, 420, 520, 550), (1410, 440, 1540, 582), (780, 330, 1140, 385)), (343, 1.14))}
# picture sizes in device px (the page is drawn at logical px and scaled about 1.165 on the car's screen)
SIZES = {
    'panel': {'src': (1920, 720), 'crop': (0, 0, 1920, 720), 'big': (888, 333), 'small': (280, 105)},
    # the HUD: the part seen through the windshield (shared/visible.js HUD_WINDOW 120,100 560x280) with room around it,
    # cut at the pictures' 1.6 : 1
    'hud': {'src': (800, 480), 'crop': (90, 47, 710, 433), 'big': (560, 349), 'small': (300, 187), 'full': (840, 504)},
    # the F40's 480x240 HUD: its estimated window (22,54 424x145) plus 10 px, at the crop's own 2.69 : 1
    'hud@480x240': {'src': (480, 240), 'crop': (12, 44, 456, 209), 'big': (560, 208), 'small': (300, 112), 'full': (960, 480)},
}


def post(port, path, body):
    req = urllib.request.Request('http://127.0.0.1:%d%s' % (port, path), data=json.dumps(body).encode(),
                                 headers={'Content-Type': 'application/json'}, method='POST')
    urllib.request.urlopen(req, timeout=5).read()


def get(port, path):
    return json.loads(urllib.request.urlopen('http://127.0.0.1:%d%s' % (port, path), timeout=5).read())


def hud_size(port, want):
    """Make the bench's HUD say `want` ('800x480' / '480x240') in its hello: POST /api/bench/hud when it says another,
    then wait for the HUD engine's report at that size. Returns the size it said before (to put back), or None."""
    st = get(port, '/api/state')
    now = (st.get('hud') or {}).get('key') or '800x480'
    if now == want:
        return None
    post(port, '/api/bench/hud', {'size': want})
    for _ in range(60):
        time.sleep(0.5)
        rep = (get(port, '/api/state').get('reports') or {}).get('hud') or {}
        if 'x'.join(str(v) for v in (rep.get('size') or [])) == want:
            return now
    raise SystemExit('the bench\'s HUD did not come back at ' + want)


def shot(port, size, target, out, phone=None, under=None):
    # headless Chrome sometimes hangs on a cluster page (Nov 7 2026: twice in one run), and once shot GT3 before
    # anything had drawn (a black 1 KB picture); three tries, 60 s each, and a picture with almost nothing lit is a miss
    for attempt in range(3):
        if os.path.exists(out):
            os.remove(out)           # a stale file would look like success
        try:
            subprocess.run([CHROME, '--headless=new', '--use-angle=swiftshader', '--enable-unsafe-swiftshader',
                            '--virtual-time-budget=20000', '--hide-scrollbars', '--window-size=%d,%d' % size,
                            '--screenshot=' + out, 'http://localhost:%d/?only=1&backdrop=0&clean=1&car=0&view=%s%s' % (port, target, ('&phone=' + phone if phone else '') + ('&under=' + under if under else ''))],
                           check=True, stdout=subprocess.DEVNULL, stderr=subprocess.DEVNULL, timeout=60)
            lit = sum(Image.open(out).convert('L').point(lambda v: 255 if v > 40 else 0).histogram()[255:])
            if lit >= 400:
                return
            print('  (picture came out blank, try %d of 3)' % (attempt + 1), flush=True)
        except subprocess.TimeoutExpired:
            subprocess.run(['pkill', '-f', '--screenshot=' + out], stdout=subprocess.DEVNULL, stderr=subprocess.DEVNULL)
            print('  (Chrome hung, try %d of 3)' % (attempt + 1), flush=True)
    raise SystemExit('no good picture in three tries: ' + out)


def pack(img, size, step=1):
    # step: the colours in steps of it (a drawn picture's smooth edges: 8 is not seen and halves the file)
    # a street map is made smaller by plain averages: they leave no fine waves beside its lines, which pack badly
    im = img.resize(size, Image.BOX if step >= 16 else Image.LANCZOS)
    if step > 1:
        im = im.point(lambda v: min(255, (v + step // 2) // step * step))
    return written(im.convert('RGB'))


def shortest(rows):
    return min((c.compress(rows) + c.flush() for c in (zlib.compressobj(9, zlib.DEFLATED, 15, 9, how) for how in (zlib.Z_DEFAULT_STRATEGY, zlib.Z_FILTERED, zlib.Z_RLE))), key=len)


def written(im):
    """An RGB image as its file has it, every pixel kept (shared/preview_px.js reads it)."""
    px = im.tobytes()
    px = [px[i] << 16 | px[i + 1] << 8 | px[i + 2] for i in range(0, len(px), 3)]
    have = sorted(set(px))
    at = {c: i for i, c in enumerate(have)}
    rows = bytes(at[c] & 255 for c in px)
    if len(have) > 256:
        rows = bytes(at[c] >> 8 for c in px) + rows
    return {'w': im.width, 'h': im.height, 'c': base64.b64encode(b''.join(c.to_bytes(3, 'big') for c in have)).decode(), 'z': base64.b64encode(shortest(rows)).decode()}


def seen(j):
    """written(), read back."""
    c, q, n = base64.b64decode(j['c']), zlib.decompress(base64.b64decode(j['z'])), j['w'] * j['h']
    at = [a << 8 | b for a, b in zip(q[:n], q[n:])] if len(c) > 768 else q
    have = [c[i:i + 3] for i in range(0, len(c), 3)]
    return Image.frombytes('RGB', (j['w'], j['h']), b''.join(have[i] for i in at))


def russian(engine, name, en, ru):
    """The picture of `name` in Russian, as what differs from the packed English one: where the two fresh shots differ (the words) the Russian
    shot's pixels, where they do not the picture as it is. { big, small[, full]: { w, h, m, c } } (shared/previews.js), m: a bit a pixel, lowest
    first, set where a pixel is other; c: those pixels' RGB in turn, on the HUD in steps of 16 (black is black; the cluster's are in 8 already).
    None when there is no word of ours in the picture."""
    kept = json.load(open(os.path.join(ROOT, 'apps', APP, engine, 'previews', name + '.json')))
    deflated = lambda b: base64.b64encode(zlib.compress(bytes(b), 9)).decode()
    out, words = {}, 0
    for k in en:
        old, a, b = seen(kept[k]), seen(en[k]), seen(ru[k])
        near = ImageChops.difference(a, b).convert('L').point(lambda v: 255 if v > 12 else 0).filter(ImageFilter.MaxFilter(5)).tobytes()
        if engine == 'hud':
            b = b.point(lambda v: min(255, (v + 8) // 16 * 16))
        was, now = old.tobytes(), b.tobytes()
        bits, colours = bytearray((len(near) + 7) // 8), bytearray()
        for i, n in enumerate(near):
            if n and was[i * 3:i * 3 + 3] != now[i * 3:i * 3 + 3]:
                bits[i >> 3] |= 1 << (i & 7)
                colours += now[i * 3:i * 3 + 3]
        words += len(colours)
        drift = ImageChops.difference(old, a).convert('L').point(lambda v: 255 if v > 60 else 0).histogram()[255]
        out[k] = {'w': kept[k]['w'], 'h': kept[k]['h'], 'm': deflated(bits), 'c': deflated(colours)}
        print('    %s %s: %d of %d px are other words; %d px of the English shot are not as in the kept picture' % (name, k, len(colours) // 3, len(near), drift))
    return out if words else None


def write(engine, out):
    """{ picture: { units, big, small[, full] } } into the engine's previews/ folder, a file each."""
    dst = os.path.join(ROOT, 'apps', APP, engine, 'previews')
    os.makedirs(dst, exist_ok=True)
    for name, v in out.items():
        with open(os.path.join(dst, name + '.json'), 'w') as f:
            json.dump(v, f, separators=(',', ':'))
    print('%d previews -> %s' % (len(out), os.path.relpath(dst, ROOT)))


def bmw_map():
    """«BMW with the map»: two round dials (the speed, the revs and the gear of SIGNALS) and a night map with a route
    between them, on black, 1920x720. Few flat colours and thick lines: it is seen at 280x105 too."""
    k = 3                            # drawn at three times the size, then made smaller (smooth edges)
    w, h = SIZES['panel']['src']
    fonts = os.path.join(ROOT, 'tools', 'fonts-src')

    def at(v):
        return int(round(v * k))

    def face(name, px):
        return ImageFont.truetype(os.path.join(fonts, name + '.ttf'), at(px))

    def text(d, x, y, s, name, px, fill):
        d.text((at(x), at(y)), s, font=face(name, px), fill=fill, anchor='mm')

    def path(d, pts, width, fill):
        pts = [(at(x), at(y)) for x, y in pts]
        d.line(pts, fill=fill, width=at(width), joint='curve')
        r = at(width) / 2
        for x, y in (pts[0], pts[-1]):                      # round ends
            d.ellipse((x - r, y - r, x + r, y + r), fill=fill)

    def bend(pts, r=70, n=10):
        """A line with its corners rounded (each corner a curve that starts and ends r before and after it)."""
        out = [pts[0]]
        for a, b, c in zip(pts, pts[1:], pts[2:]):
            la, lc = math.hypot(a[0] - b[0], a[1] - b[1]), math.hypot(c[0] - b[0], c[1] - b[1])
            p = [b[i] + (a[i] - b[i]) * min(r, la / 2) / la for i in (0, 1)]
            q = [b[i] + (c[i] - b[i]) * min(r, lc / 2) / lc for i in (0, 1)]
            for j in range(n + 1):
                t = j / n
                out.append(tuple((1 - t) ** 2 * p[i] + 2 * t * (1 - t) * b[i] + t * t * q[i] for i in (0, 1)))
        return out + [pts[-1]]

    dials = ((310, 356), (1610, 356))
    radius = 262
    img = Image.new('RGB', (at(w), at(h)), '#000000')

    # the map: land, water, a park, streets, the route and where the car is; cut round the dials
    m = Image.new('RGB', img.size, '#17212d')
    d = ImageDraw.Draw(m)
    d.polygon([(at(x), at(y)) for x, y in ((1500, 470), (1370, 520), (1290, 600), (1250, 720), (1500, 720))], fill='#173a55')
    d.polygon([(at(x), at(y)) for x, y in ((560, 60), (790, 60), (760, 236), (560, 200))], fill='#1a3a2c')
    for pts in (((420, 330), (760, 236), (1080, 190), (1230, 130), (1340, 20)), ((420, 560), (700, 470), (900, 420)),
                ((620, 720), (560, 400), (520, 60)), ((760, 720), (700, 470), (620, 60)), ((420, 660), (890, 580), (1300, 590)),
                ((1190, 720), (1150, 448), (1080, 190), (1040, 40)), ((1350, 600), (1290, 330), (1230, 130), (1200, 20)), ((860, 270), (1120, 320), (1500, 330))):
        path(d, pts, 12, '#334354')
    for pts in (((850, 720), (900, 420), (820, 60)), ((420, 470), (900, 420), (1150, 448), (1500, 440))):
        path(d, pts, 26, '#4a5b6e')
    route = bend([(868, 612), (900, 420), (1150, 448), (1080, 190), (1230, 130), (1340, 20)])
    path(d, route, 40, '#0f3f8a')
    path(d, route, 26, '#4a9bff')
    mask = Image.new('L', img.size, 0)
    ImageDraw.Draw(mask).rounded_rectangle((at(480), at(64), at(1440), at(648)), radius=at(36), fill=255)
    for x, y in dials:
        r = radius + 26
        ImageDraw.Draw(mask).ellipse((at(x - r), at(y - r), at(x + r), at(y + r)), fill=0)
    img.paste(m, (0, 0), mask)
    d = ImageDraw.Draw(img)

    # the dials: a ring with marks and numbers, the part up to the value lit, the value in the middle
    def dial(cx, cy, top, step, small, value, label, unit, red=None):
        r0, r1 = 135, 405            # degrees, clockwise from three o'clock: open at the bottom

        def ring(r, width, a, b, fill):
            d.arc((at(cx - r), at(cy - r), at(cx + r), at(cy + r)), a, b, fill=fill, width=at(width))

        def ang(v):
            return r0 + (r1 - r0) * v / top

        ring(radius, 26, r0, r1, '#2a323d')
        if red is not None:
            ring(radius, 26, ang(red), r1, '#8f2320')
        ring(radius, 26, r0, ang(value), '#e9eef6')
        n = int(round(top / small))
        for i in range(n + 1):
            v = i * small
            a = math.radians(ang(v))
            main = i % int(round(step / small)) == 0
            ra, rb = radius - 40, radius - (62 if main else 52)
            d.line([(at(cx + math.cos(a) * r), at(cy + math.sin(a) * r)) for r in (ra, rb)], fill='#c3cad6' if main else '#5b6675', width=at(6 if main else 4))
            if main:
                text(d, cx + math.cos(a) * (radius - 102), cy + math.sin(a) * (radius - 92), '%g' % v, 'BarlowSemiCondensed-Medium', 38, '#aab4c2')
        a = math.radians(ang(value))
        d.line([(at(cx + math.cos(a) * r), at(cy + math.sin(a) * r)) for r in (radius + 8, radius - 66)], fill='#ff8a2a', width=at(14))
        text(d, cx, cy, label, 'BarlowSemiCondensed-SemiBold', 168, '#ffffff')
        text(d, cx, cy + 104, unit, 'BarlowSemiCondensed-Medium', 44, '#8a96a8')

    dial(dials[0][0], dials[0][1], 240, 40, 20, SIGNALS['speed'], str(SIGNALS['speed']), 'km/h')
    dial(dials[1][0], dials[1][1], 7, 1, 0.5, SIGNALS['rpm'] / 1000, 'D%d' % SIGNALS['gear'], 'x 1000', red=6.5)

    # the car on the route: an arrow in a disc
    x, y = 868, 612 - 24
    d.ellipse((at(x - 44), at(y - 44), at(x + 44), at(y + 44)), fill='#ffffff')
    d.polygon([(at(x + a), at(y + b)) for a, b in ((0, -30), (24, 26), (0, 13), (-24, 26))], fill='#1f6fe0')
    return img


# picture -> (its target, the function that draws it)
DRAWN = {'bmw_map': ('panel', bmw_map)}


def drawn():
    """The drawn pictures, written beside the shot ones."""
    for name, (target, draw) in DRAWN.items():
        img, sz = draw(), SIZES[target]
        write(target, {name: {'units': UNITS['units'], 'big': pack(img, sz['big'], 8), 'small': pack(img, sz['small'], 8)}})


# the simple page's: name -> (target, the shot's file, the picture it stands over)
SIMPLE = {t + '.ru': ('panel', 'p_' + t, 'previews/' + t) for t in ('track', 'gt3', 'm', 'mview', 'vector', 'minimal', 'drag', 'rally', 'retro80s', 'cruise', 'dyno', 'ribbon', 'sport')}
SIMPLE.update({'track+map.ru': ('panel', 'map_track', 'simple/track.ru'), 'track+map': ('panel', 'en_map_track', 'previews/track'), 'track+us.ru': ('panel', 'x_us', 'simple/track.ru'),
               'sport+sport': ('panel', 'm_sport', 'previews/sport'), 'minimal+eco.ru': ('panel', 'm_eco', 'simple/minimal.ru'), 'daily@480x240': ('hud@480x240', 'h_daily', 'previews/daily@480x240'),
               'bigmap.ru': ('panel', 'map_bigmap', 'previews/bigmap'), 'stockmap.ru': ('panel', 'map_stockmap', 'previews/stockmap')})
# of the shots for BMW + map and Map only the names and the clock (x, y, w, h in the big picture): the rest stays the preview's
PARTS = {'sport+sport': [(440, 170, 66, 24), (60, 308, 70, 22), (84, 40, 72, 150), (190, 286, 504, 18), (676, 240, 20, 20), (722, 40, 62, 46)],
         'stockmap.ru': [(248, 83, 52, 18), (534, 72, 46, 18), (228, 129, 80, 24), (630, 116, 84, 20), (632, 160, 50, 18), (516, 198, 64, 18), (284, 219, 56, 18), (156, 311, 52, 18)],
         'bigmap.ru': [(242, 74, 54, 18), (532, 62, 54, 18), (222, 121, 82, 26), (634, 108, 88, 18), (638, 153, 50, 18), (514, 192, 66, 20), (280, 214, 56, 18), (608, 273, 40, 18), (154, 311, 54, 18)]}


# a part out of another picture first: the English one has the map of the Russian one
TAKE = {'track+map': ('simple/track+map.ru', 324, 86, 320, 136)}
SMALL = {'track+map.ru': 1, 'track+map': 'simple/track+map.ru', 'sport+sport': 1, 'minimal+eco.ru': 1, 'daily@480x240': 1}
# parts of a shot left out, the picture under it stays: the song, and the clock of the English shot
LEAVE = {'track+us.ru': (58, 189, 258, 116), 'track+map': (58, 189, 258, 144)}
RED = {'sport+sport'}   # the blue of the picture under it turned red first (simple_pics.js does the same)
COLOURS, MOST = 6, {'drag.ru': 7, 'track+us.ru': 7, 'track+map.ru': 12, 'track+map': 8, 'sport+sport': 7, 'minimal+eco.ru': 9, 'retro80s.ru': 8, 'bigmap.ru': 7, 'stockmap.ru': 7}


def red(im):
    px = im.tobytes()
    return Image.frombytes('RGB', im.size, b''.join(bytes((b, min(r, g), r)) if b > r + 24 else bytes((r, g, b)) for r, g, b in zip(px[::3], px[1::3], px[2::3])))


def colours(px, n):
    """The n colours out of px ([(r, g, b)]) that leave the least error: {colour of px: its place in the list}, the list, dark to bright."""
    seen = {}
    for c in px:
        k = (0, 0, 0) if max(c) < 20 else tuple(v >> 4 for v in c)
        q = seen.setdefault(k, [0, 0, 0, 0])
        for i in range(3):
            q[i] += c[i] if any(k) else 0
        q[3] += 1
    bins = [((q[0] // q[3], q[1] // q[3], q[2] // q[3]), q[3]) for q in seen.values()]
    far = lambda a, b: (a[0] - b[0]) ** 2 + (a[1] - b[1]) ** 2 + (a[2] - b[2]) ** 2
    # black first: what was there must go
    take = [(0, 0, 0)] if (0, 0, 0) in seen else []
    err = [min([195075] + [far(t, d) for t in take]) for d, _ in bins]
    while len(take) < min(n, len(bins)):
        best = min((c for c, _ in bins if c not in take), key=lambda c: sum(m * min(e, far(c, d)) for (d, m), e in zip(bins, err)))
        take.append(best)
        err = [min(e, far(best, d)) for (d, _), e in zip(bins, err)]
    take.sort(key=sum)
    near = {}
    for c in set(px):
        dark = max(c) < 20 and (0, 0, 0) in take
        near[c] = take.index((0, 0, 0)) if dark else min(range(len(take)), key=lambda i: far(take[i], c))
    return near, take


def few(new, mask, n):
    """The masked pixels of new in n colours: (the picture's part { w, h, z, p }, the same as an image)."""
    al, px = mask.tobytes(), new.tobytes()
    on = [i for i, m in enumerate(al) if m]
    near, take = colours([tuple(px[i * 3:i * 3 + 3]) for i in on], n)
    rows, im = bytearray(len(al) + len(al) % 2), bytearray(len(al) * 3)
    for i in on:
        k = near[tuple(px[i * 3:i * 3 + 3])]
        rows[i] = k + 1
        im[i * 3:i * 3 + 3] = bytes(take[k])
    half = bytes(rows[i] << 4 | rows[i + 1] for i in range(0, len(rows), 2))
    z = shortest(half)
    return {'w': new.width, 'h': new.height, 'z': base64.b64encode(z).decode(), 'p': ''.join('%02x%02x%02x' % c for c in take)}, Image.frombytes('RGB', new.size, bytes(im))


def grown(mask, px):
    """A mask ('L', 0 | 255) with px more on every side."""
    return mask.filter(ImageFilter.MaxFilter(2 * px + 1))


def simple(folder):
    """SIMPLE out of the shots in folder (<file>.png, whole displays)."""
    done, shots = {}, {}

    def picture(engine, name, size):
        if name in done:
            return done[name][size].copy()
        j = json.load(open(os.path.join(ROOT, 'apps', APP, engine, name + '.json'), encoding='utf-8'))[size]
        return seen(j)

    for name, (target, file, over) in SIMPLE.items():
        engine, sz, out, ims = ENGINE[target], SIZES[target], {'over': over}, {}
        src = Image.open(os.path.join(folder, file + '.png')).convert('RGB')
        for size in ('big', 'small'):
            if size == 'small' and name not in SMALL:
                continue
            if size == 'small' and SMALL[name] != 1:
                out['small'] = SMALL[name]
                continue
            under = over if size == 'big' or over in done and 'small' in done[over] else re.sub(r'^simple/(.*)\.ru$', r'previews/\1', over)
            was, new = picture(engine, under, size), src.crop(sz['crop']).resize(sz[size], Image.LANCZOS)
            if name in RED:
                was, out['red'] = red(was), 1
            if size == 'big' and name in TAKE:
                other, x, y, w, h = TAKE[name]
                was.paste(picture(engine, other, size).crop((x, y, x + w, y + h)), (x, y))
                out['take'] = TAKE[name]
            shots['simple/' + name, size] = new
            diff = ImageChops.difference(shots.get((over, size), was), new).split()    # shot against shot where there are two
            diff = ImageChops.lighter(ImageChops.lighter(diff[0], diff[1]), diff[2])
            # what truly differs, with all of its soft edge; the shots' own noise (a colour or two) stays as it was
            mask = ImageChops.multiply(grown(diff.point(lambda v: 255 if v > 44 else 0), 3), diff.point(lambda v: 255 if v > 9 else 0))
            if name in PARTS:
                keep, k = Image.new('L', new.size, 0), new.width / SIZES['panel']['big'][0]
                for x, y, w, h in PARTS[name]:
                    keep.paste(255, (int(x * k), int(y * k), int((x + w) * k), int((y + h) * k)))
                mask = ImageChops.multiply(mask, keep)
            if size == 'big' and name in LEAVE:
                x, y, w, h = LEAVE[name]
                mask.paste(0, (x, y, x + w, y + h))
            out[size], im = few(new, mask, (MOST.get(name, COLOURS) if size == 'big' else COLOURS + 1) - 1)
            ims[size] = Image.composite(im, was, mask)
        done['simple/' + name] = ims
        dst = os.path.join(ROOT, 'apps', APP, engine, 'simple')
        os.makedirs(dst, exist_ok=True)
        with open(os.path.join(dst, name + '.json'), 'w') as f:
            json.dump(out, f, separators=(',', ':'))
        if os.environ.get('SIMPLE_PNG'):
            ims['big'].save(os.path.join(os.environ['SIMPLE_PNG'], name + '.png'))
        print('%-18s over %-24s %6d + %5d bytes' % (name, over, *(len(out[k]['z']) * 3 // 4 if isinstance(out.get(k), dict) else 0 for k in ('big', 'small'))))


def has_else(engine, name):
    """Whether a readout of the layout gives its place to another sensor when its own never comes (slots[].else)."""
    try:
        slots = json.load(open(os.path.join(ROOT, 'apps', APP, engine, 'layouts', name + '.json'), encoding='utf-8')).get('slots') or []
    except OSError:
        return False
    return any(s.get('else') for s in slots)


def main():
    if sys.argv[1:] == ['drawn']:
        return drawn()
    if len(sys.argv) == 3 and sys.argv[1] == 'simple':
        return simple(sys.argv[2])
    labels = sys.argv[1:2] == ['labels']
    if labels:
        del sys.argv[1]
    if len(sys.argv) not in (3, 4) or sys.argv[1] not in PREFIX:
        raise SystemExit('usage: previews.py <%s> <bench port> [layout,layout,...], previews.py drawn, or previews.py simple <folder>' % '|'.join(sorted(PREFIX)))
    target, port = sys.argv[1], int(sys.argv[2])
    p, engine, suffix = PREFIX[target], ENGINE[target], SUFFIX.get(target, '')
    spec = json.load(open(os.path.join(ROOT, 'apps', APP, 'app.json')))
    sz = SIZES[target]
    layouts = [o[0] for o in next(s for s in spec['settings'] if s['key'] == p + 'hudLayout')['options'] if o[0] not in SKIP]
    if len(sys.argv) == 4:           # only these (the others' pictures are not shot and not rewritten)
        only = [x for x in sys.argv[3].split(',') if x]
        unknown = [x for x in only if x not in layouts]
        if not only or unknown:
            raise SystemExit('not a layout of %s: %s' % (target, ', '.join(unknown) or '(none named)'))
        layouts = [x for x in layouts if x in only]
    data = os.path.join(ROOT, 'bench', '.data', APP, 'settings.json')
    saved = json.load(open(data)) if os.path.exists(data) else {}
    defaults = {s['key']: s.get('default') for s in spec['settings']}
    raw = os.path.join(os.environ.get('PREVIEWS_RAW') or os.path.join(ROOT, '..', 'design', 'previews-src', APP), target)
    os.makedirs(raw, exist_ok=True)
    out = {}
    # a short lap of g first (brake, both turns, accelerate), so a G-meter shows a grip outline, not one wedge
    lap = [(0, -0.9), (0.5, -0.6), (0.85, -0.15), (0.6, 0.2), (0, 0.35), (-0.6, 0.2), (-0.8, -0.1), (-0.45, -0.55), (0, -0.9)]
    for (a, b), (c, d) in zip(lap, lap[1:]):
        for i in range(6):
            t = i / 6
            post(port, '/signals', {'mode': 'manual', 'values': dict(SIGNALS, gLat=a + (c - a) * t, gLong=b + (d - b) * t)})
            time.sleep(0.12)
    post(port, '/signals', {'mode': 'manual', 'values': SIGNALS})
    post(port, '/nav', {'scenario': 'off'})             # no fake route: the pictures show the themes without directions
    post(port, '/setting', {'key': p + 'byMode', 'value': False})
    for k, v in dict(UNITS, **LANG).items():
        post(port, '/setting', {'key': k, 'value': v})
    if 'c_nightDim' in defaults and target == 'panel':   # the pictures show the day colours, whatever the time
        post(port, '/setting', {'key': 'c_nightDim', 'value': 'off'})
    if 'h_hudTheme' in defaults and engine == 'hud':     # the HUD's day colours too (Auto shot after sunset came out Night)
        post(port, '/setting', {'key': 'h_hudTheme', 'value': defaults.get('h_dayTheme') or 'classic'})
    # a bench with a fresh data folder is on demo data, whose invented sensors the pictures must not wait for (0.45.0)
    post(port, '/setting', {'key': 'demo', 'value': 'off'})
    waited = False
    was = hud_size(port, HUD_SIZE[target]) if target in HUD_SIZE else None
    try:
        for name in layouts:
            post(port, '/signals', {'mode': 'manual', 'values': dict(SIGNALS, **STATE.get(name, {}))})
            post(port, '/setting', {'key': p + 'hudLayout', 'value': name})
            phone, under = PHONE.get(name), None
            if name in UNDER:            # what it lies on, first: a picture for the bench page (?under=)
                scales, blank, (row, tall) = UNDER[name]
                under = 'under_' + name
                file = os.path.join(ROOT, 'bench', '.data', under + '.png')
                post(port, '/api/toggles', {'map': False})
                post(port, '/setting', {'key': p + 'hudLayout', 'value': scales})
                time.sleep(4)
                shot(port, sz['src'], engine, file)
                pic = Image.open(file).convert('RGB')
                for box in blank:
                    ImageDraw.Draw(pic).rectangle(box, fill='#000000')
                pic.paste(pic.resize((pic.width, row), Image.LANCZOS, (0, row - row / tall, pic.width, row)), (0, 0))
                pic.save(file)
                post(port, '/setting', {'key': p + 'hudLayout', 'value': name})
            if phone:                    # the phone's map up for this one only
                post(port, '/setting', {'key': 'c_mapInTheme', 'value': True})
                post(port, '/api/toggles', {'map': True, 'night': phone == 'night'})      # our words on it as at that hour
            time.sleep(6 if under else 4)
            if not waited and has_else(engine, name):
                time.sleep(ELSE_WAIT)
                waited = True
            png = os.path.join(raw, name + '.png')
            shot(port, sz['src'], engine, png, phone, under)
            if labels:
                post(port, '/setting', {'key': 'labelLang', 'value': 'ru'})
                time.sleep(3)
                shot(port, sz['src'], engine, png[:-4] + '.ru.png', phone, under)
                post(port, '/setting', {'key': 'labelLang', 'value': 'en'})
            if phone:
                post(port, '/api/toggles', {'map': False, 'night': False})
            whole = Image.open(png).convert('RGB')
            img = whole.crop(sz['crop'])
            step = 16 if phone else 8 if target == 'panel' else 1     # 8: the cluster's lines and figures on black, half the file (0.45.0)
            out[name + suffix] = {'units': UNITS['units'], 'big': pack(img, sz['big'], step), 'small': pack(img, sz['small'], step)}
            if 'full' in sz:         # the whole HUD, the layout unmoved (the page's Position tab)
                out[name + suffix]['full'] = pack(whole, sz['full'])
            if labels:
                fresh = out.pop(name + suffix)
                there = Image.open(png[:-4] + '.ru.png').convert('RGB')
                other = {'big': pack(there.crop(sz['crop']), sz['big'], step), 'small': pack(there.crop(sz['crop']), sz['small'], step)}
                if 'full' in sz:
                    other['full'] = pack(there, sz['full'])
                words = russian(engine, name + suffix, {k: fresh[k] for k in other}, other)
                if words:
                    out[name + suffix + '.ru'] = words          # a picture with no word of ours in it (figures alone) needs none
                continue
            print('  %s: %s' % (name + suffix, ', '.join('%s %d KB' % (k, len(v['z']) // 1024) for k, v in out[name + suffix].items() if k != 'units')))
    finally:
        if was:
            hud_size(port, was)
        for k in (p + 'hudLayout', p + 'byMode', 'c_nightDim' if target == 'panel' else 'h_hudTheme') + (('c_mapInTheme',) if target == 'panel' else ()) + tuple(UNITS) + tuple(LANG) + ('demo',):
            if k not in defaults:
                continue
            post(port, '/setting', {'key': k, 'value': saved.get(k, defaults.get(k))})
        post(port, '/signals', {'mode': 'demo', 'values': {}})
    write(engine, out)


if __name__ == '__main__':
    main()
