"""Draws the icons for aluminium, chromium, rubber and tungsten (public/art/icons/icon-<id>.webp).

Drawn in code by Claude to sit beside the ChatGPT resource icons: a shaded object, then the same
pale halo and dark outline those icons were given (frontwar-art/chatgpt/tools/outline.py).
Run: python3 tools/art/material_icons.py
"""
import os
from PIL import Image, ImageDraw, ImageFilter, ImageEnhance

HERE = os.path.dirname(os.path.abspath(__file__))
OUT = os.path.join(HERE, '..', '..', 'public', 'art', 'icons')
N = 512
INK = (43, 42, 38, 255)
PAPER = (233, 223, 199, 255)


def lerp(a, b, t):
    return tuple(int(a[i] + (b[i] - a[i]) * t) for i in range(len(a)))


def shaded_poly(d, pts, top, bottom, y0, y1, outline=(30, 30, 30, 255)):
    """A polygon filled with a vertical gradient (drawn line by line inside a mask)."""
    mask = Image.new('L', (N, N))
    ImageDraw.Draw(mask).polygon(pts, fill=255)
    grad = Image.new('RGBA', (N, N))
    gd = ImageDraw.Draw(grad)
    for y in range(N):
        t = 0 if y <= y0 else 1 if y >= y1 else (y - y0) / (y1 - y0)
        gd.line([(0, y), (N, y)], fill=lerp(top, bottom, t))
    d.paste(grad, (0, 0), mask)
    ImageDraw.Draw(d).polygon(pts, outline=outline, width=5)


def ingot(img, x, y, w, h, light, dark, edge):
    """A trapezoid ingot seen from the front and above, its top at (x, y)."""
    s = int(w * 0.14)
    top = [(x + s, y), (x + w - s, y), (x + w, y + h * 0.35), (x, y + h * 0.35)]
    front = [(x, y + h * 0.35), (x + w, y + h * 0.35), (x + w - s * 0.4, y + h), (x + s * 0.4, y + h)]
    shaded_poly(img, top, light, lerp(light, dark, 0.35), y, y + h * 0.35, edge)
    shaded_poly(img, front, lerp(light, dark, 0.45), dark, y + h * 0.35, y + h, edge)
    ImageDraw.Draw(img).line([(x + s + 8, y + 6), (x + w - s - 8, y + 6)], fill=(255, 255, 255, 170), width=5)


def aluminium():
    img = Image.new('RGBA', (N, N))
    light, dark, edge = (236, 240, 246, 255), (128, 138, 152, 255), (52, 58, 66, 255)
    for (x, y) in [(70, 300), (262, 300), (166, 190), (120, 80)][:3]:
        ingot(img, x, y, 180, 120, light, dark, edge)
    return img


def rubber():
    img = Image.new('RGBA', (N, N))
    d = ImageDraw.Draw(img)
    cx, cy, r = 256, 262, 196
    # Tyre: dark ring with tread blocks and a grey hub.
    d.ellipse([cx - r, cy - r, cx + r, cy + r], fill=(38, 38, 40, 255), outline=(12, 12, 14, 255), width=6)
    import math
    for k in range(28):
        a = 2 * math.pi * k / 28
        x1, y1 = cx + math.cos(a) * (r - 4), cy + math.sin(a) * (r - 4)
        x2, y2 = cx + math.cos(a) * (r - 34), cy + math.sin(a) * (r - 34)
        d.line([(x1, y1), (x2, y2)], fill=(18, 18, 20, 255), width=14)
    d.ellipse([cx - r + 46, cy - r + 46, cx + r - 46, cy + r - 46], fill=(58, 58, 62, 255), outline=(20, 20, 22, 255), width=5)
    hub = 92
    d.ellipse([cx - hub, cy - hub, cx + hub, cy + hub], fill=(150, 146, 136, 255), outline=(40, 40, 40, 255), width=6)
    d.ellipse([cx - 30, cy - 30, cx + 30, cy + 30], fill=(96, 92, 86, 255), outline=(40, 40, 40, 255), width=4)
    for k in range(5):
        a = 2 * math.pi * k / 5 - math.pi / 2
        bx, by = cx + math.cos(a) * 60, cy + math.sin(a) * 60
        d.ellipse([bx - 9, by - 9, bx + 9, by + 9], fill=(60, 58, 54, 255))
    # Sheen on the upper left of the tyre.
    sheen = Image.new('RGBA', (N, N))
    ImageDraw.Draw(sheen).arc([cx - r + 18, cy - r + 18, cx + r - 18, cy + r - 18], 200, 260, fill=(150, 150, 156, 150), width=12)
    img.alpha_composite(sheen.filter(ImageFilter.GaussianBlur(3)))
    # A drop of latex on the tyre: where the rubber comes from.
    drop = [(396, 70), (438, 140), (430, 170), (396, 186), (362, 170), (354, 140)]
    d.polygon(drop, fill=(246, 241, 226, 255), outline=(70, 66, 56, 255))
    d.ellipse([354, 120, 438, 188], fill=(246, 241, 226, 255), outline=(70, 66, 56, 255), width=5)
    d.polygon([(396, 66), (436, 142), (356, 142)], fill=(246, 241, 226, 255))
    d.line([(396, 66), (436, 142)], fill=(70, 66, 56, 255), width=5)
    d.line([(396, 66), (356, 142)], fill=(70, 66, 56, 255), width=5)
    d.ellipse([374, 136, 392, 158], fill=(255, 255, 255, 255))
    return img


def crystals(img, specs, light, dark, edge, glint):
    """Prism crystals: (x, y, width, height, lean) each; light face left, dark face right."""
    d = ImageDraw.Draw(img)
    for x, y, w, h, lean in specs:
        tip = (x + w / 2 + lean, y)
        left = [(x, y + h * 0.28), tip, (x + w / 2 + lean * 0.6, y + h * 0.2), (x + w / 2, y + h), (x, y + h)]
        right = [tip, (x + w, y + h * 0.28), (x + w, y + h), (x + w / 2, y + h), (x + w / 2 + lean * 0.6, y + h * 0.2)]
        shaded_poly(img, left, light, lerp(light, dark, 0.5), y, y + h, edge)
        shaded_poly(img, right, lerp(light, dark, 0.55), dark, y, y + h, edge)
        d.line([(x + 10, y + h * 0.32), (x + 10, y + h - 14)], fill=glint, width=5)


def tungsten():
    img = Image.new('RGBA', (N, N))
    # Wolframite: heavy, dark, bladed crystals with a steely sheen, on a lump of rock.
    d = ImageDraw.Draw(img)
    d.ellipse([60, 330, 452, 460], fill=(112, 98, 82, 255), outline=(40, 34, 28, 255), width=6)
    crystals(img, [(110, 150, 96, 230, -10), (200, 70, 120, 300, 6), (310, 140, 96, 240, 14), (160, 230, 80, 150, -6), (300, 250, 90, 130, 8)],
             (128, 132, 140, 255), (30, 32, 36, 255), (14, 14, 16, 255), (205, 212, 225, 200))
    return img


def chromium():
    img = Image.new('RGBA', (N, N))
    d = ImageDraw.Draw(img)
    # Chromite ore below, a bright chromed bar above: the ore that makes armour steel hard.
    d.polygon([(70, 340), (150, 280), (270, 300), (380, 270), (450, 350), (400, 440), (230, 460), (100, 430)], fill=(52, 58, 54, 255), outline=(16, 18, 16, 255))
    for (x, y) in [(140, 330), (230, 380), (330, 330), (300, 410), (170, 400)]:
        d.ellipse([x - 16, y - 12, x + 16, y + 12], fill=(118, 130, 122, 255))
    bar = Image.new('RGBA', (N, N))
    ingot(bar, 96, 100, 320, 170, (250, 252, 255, 255), (70, 84, 104, 255), (30, 36, 46, 255))
    bd = ImageDraw.Draw(bar)
    # Mirror bands that make it read as chrome.
    for y, a in [(196, 200), (220, 120), (244, 160)]:
        bd.line([(130, y), (382, y)], fill=(255, 255, 255, a), width=6)
    img.alpha_composite(bar)
    return img


def outline(im):
    w, h = im.size
    k = 0.86
    im = im.resize((int(w * k), int(h * k)), Image.LANCZOS)
    pad = Image.new('RGBA', (w, h))
    pad.paste(im, ((w - im.width) // 2, (h - im.height) // 2))
    im = pad
    rgb = ImageEnhance.Contrast(im).enhance(1.1)
    rgb.putalpha(im.getchannel('A'))
    a = im.getchannel('A').point(lambda v: 255 if v > 40 else 0)
    halo = a.filter(ImageFilter.MaxFilter(13))
    ring = halo.filter(ImageFilter.MaxFilter(7))
    out = Image.new('RGBA', (w, h))
    out.paste(Image.new('RGBA', (w, h), INK), (0, 0), ring.filter(ImageFilter.GaussianBlur(1)))
    out.paste(Image.new('RGBA', (w, h), PAPER), (0, 0), halo.filter(ImageFilter.GaussianBlur(1)))
    out.alpha_composite(rgb)
    return out


if __name__ == '__main__':
    for name, draw in [('aluminium', aluminium), ('rubber', rubber), ('tungsten', tungsten), ('chromium', chromium)]:
        big = draw()
        small = outline(big.resize((128, 128), Image.LANCZOS))
        small.save(os.path.join(OUT, f'icon-{name}.webp'), quality=92)
        print('wrote', name)
