"""The icon of apps/cat_faults: the dark panel of Cat Clusters' icon with an engine warning lamp on it.

    python3 tools/icons/cat_faults_icon.py [out.png]      (Pillow; 140 x 140, drawn 8 times as large)
"""
import sys
from PIL import Image, ImageChops, ImageDraw, ImageFilter

K, N = 8, 140
S = N * K


def poly(points, grow=0):
    """A mask of the polygon, its corners rounded, grown by grow px."""
    m = Image.new('L', (S, S), 0)
    d = ImageDraw.Draw(m)
    p = [(x * K, y * K) for x, y in points]
    d.polygon(p, fill=255)
    if grow:
        d.line(p + [p[0], p[1]], fill=255, width=int(grow * 2 * K), joint='curve')
    return m


def fall(colours, y0, y1):
    """A vertical gradient: [(0..1, (r, g, b)), ...] from y0 to y1."""
    im = Image.new('RGB', (1, S))
    for y in range(S):
        t = min(1, max(0, (y / K - y0) / (y1 - y0)))
        for (a, ca), (b, cb) in zip(colours, colours[1:]):
            if t <= b:
                u = (t - a) / (b - a)
                im.putpixel((0, y), tuple(round(ca[i] + (cb[i] - ca[i]) * u) for i in range(3)))
                break
    return im.resize((S, S))


out = Image.new('RGBA', (S, S), (0, 0, 0, 0))


def put(colour, mask, strength=1.0):
    if strength < 1:
        mask = mask.point(lambda v: round(v * strength))
    layer = colour.convert('RGBA') if isinstance(colour, Image.Image) else Image.new('RGBA', (S, S), colour + (255,))
    layer.putalpha(mask)
    out.alpha_composite(layer)


STEEL = [(0, (150, 162, 180)), (0.5, (92, 102, 120)), (1, (52, 60, 74))]


def plate(points, face, y0, y1):
    shadow = ImageChops.offset(poly(points, 3), 0, 3 * K).filter(ImageFilter.GaussianBlur(3 * K))
    put((0, 0, 0), shadow, 0.45)
    put(fall(STEEL, y0 - 3, y1 + 3), poly(points, 3))
    put((10, 12, 16), poly(points, 0.8))
    put(fall(face, y0, y1), poly(points))


# the card behind: an amber sheet, as Cat Clusters' cards
plate([(22, 32), (108, 11), (119, 27), (116, 60), (22, 60)], [(0, (255, 176, 84)), (1, (255, 92, 40))], 11, 60)
line = Image.new('L', (S, S), 0)
ImageDraw.Draw(line).line([(38 * K, 37 * K), (97 * K, 22.5 * K)], fill=255, width=7 * K)
for x, y in ((38, 37), (97, 22.5)):
    ImageDraw.Draw(line).ellipse([(x - 3.5) * K, (y - 3.5) * K, (x + 3.5) * K, (y + 3.5) * K], fill=255)
put((255, 255, 255), line, 0.62)

# the panel
body = [(20, 44), (120, 44), (130, 78), (114, 125), (26, 125), (10, 78)]
plate(body, [(0, (74, 84, 104)), (0.42, (32, 40, 58)), (0.44, (19, 26, 42)), (1, (9, 11, 20))], 44, 125)

# the lamp: the engine's outline, its fan on top, glowing
E = [(-22, -10), (-14, -10), (-14, -16), (10, -16), (16, -8), (24, -8), (24, 0), (30, 0), (30, -7), (36, -7), (36, 18), (30, 18), (30, 10),
     (24, 10), (24, 18), (-8, 18), (-16, 10), (-22, 10), (-22, 2), (-30, 2), (-30, 12), (-36, 12), (-36, -10), (-30, -10), (-30, -2), (-22, -2)]
k, cx, cy = 1.12, 70, 87
lamp = Image.new('L', (S, S), 0)
d = ImageDraw.Draw(lamp)
p = [((cx + x * k) * K, (cy + y * k) * K) for x, y in E]
d.polygon(p, fill=255)
d.line(p + [p[0], p[1]], fill=255, width=2 * K, joint='curve')
d.rectangle([(cx - 4.4 * k) * K, (cy - 22 * k) * K, (cx + 0.4 * k) * K, (cy - 14 * k) * K], fill=255)
d.rounded_rectangle([(cx - 12 * k) * K, (cy - 26 * k) * K, (cx + 8 * k) * K, (cy - 21 * k) * K], radius=2 * K, fill=255)
put((255, 150, 20), lamp.filter(ImageFilter.GaussianBlur(6 * K)), 0.75)
put(fall([(0, (255, 214, 92)), (1, (255, 150, 26))], 58, 108), lamp)

out.resize((N, N), Image.LANCZOS).save(sys.argv[1] if len(sys.argv) > 1 else 'apps/cat_faults/icon.png', optimize=True)
