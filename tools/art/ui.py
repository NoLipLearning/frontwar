#!/usr/bin/env python3
"""FrontWar interface skin, Claude's pack: frames, buttons, bars and the logo.

Every piece is drawn in code at four times its size and scaled down, in one style:
1930s command-post equipment, dark gunmetal steel with a brushed grain, domed rivets,
stamped brass trim with stepped Art Deco corners, light from the top left. Sizes and
9-slice margins come from tools/art/ui-spec.json, the same list the ChatGPT prompt uses.

Usage:  python3 tools/art/ui.py OUT_DIR
Writes OUT_DIR/<name>.png for every frame in the spec, and OUT_DIR/_sheet.png.
Needs Pillow and numpy.
"""
import json
import os
import sys

import numpy as np
from PIL import Image, ImageDraw, ImageFilter, ImageFont

HERE = os.path.dirname(os.path.abspath(__file__))
SPEC = json.load(open(os.path.join(HERE, 'ui-spec.json')))
S = 4  # supersampling

def hexrgb(h):
    h = h.lstrip('#')
    return np.array([int(h[i:i + 2], 16) for i in (0, 2, 4)], dtype=np.float32) / 255.0

P = {k: hexrgb(v) for k, v in SPEC['palette'].items()}
GLASS_OFF = hexrgb('#2a2016')
AMBER = hexrgb('#ffb43c')


class Canvas:
    """A premultiplied-free RGBA float canvas at S x the final size."""

    def __init__(self, w, h):
        self.w, self.h = w, h
        self.W, self.H = w * S, h * S
        self.rgb = np.zeros((self.H, self.W, 3), np.float32)
        self.a = np.zeros((self.H, self.W), np.float32)

    def paint(self, mask, colour, alpha=1.0):
        """Paint colour (3-vector or HxWx3 array) through mask (0..1) with source-over."""
        m = np.clip(mask, 0, 1) * alpha
        col = colour if np.ndim(colour) == 3 else np.broadcast_to(colour, self.rgb.shape)
        out_a = m + self.a * (1 - m)
        safe = np.where(out_a > 1e-6, out_a, 1)
        self.rgb = (col * m[..., None] + self.rgb * (self.a * (1 - m))[..., None]) / safe[..., None]
        self.a = out_a

    def shade(self, mask, amount):
        """Lighten (amount > 0) or darken (< 0) what is already there, inside mask."""
        m = np.clip(mask, 0, 1)[..., None]
        if amount > 0:
            self.rgb = self.rgb + (1 - self.rgb) * m * amount
        else:
            self.rgb = self.rgb * (1 + m * amount)

    def image(self):
        rgba = np.dstack([np.clip(self.rgb, 0, 1), np.clip(self.a, 0, 1)])
        img = Image.fromarray((rgba * 255 + 0.5).astype(np.uint8), 'RGBA')
        # Scale colour weighted by alpha so edges do not pick up black fringes.
        pm = img.copy()
        arr = np.asarray(pm).astype(np.float32)
        arr[..., :3] *= arr[..., 3:4] / 255.0
        pm = Image.fromarray(arr.astype(np.uint8), 'RGBA').resize((self.w, self.h), Image.LANCZOS)
        arr = np.asarray(pm).astype(np.float32)
        a = arr[..., 3:4]
        arr[..., :3] = np.where(a > 0, arr[..., :3] * 255.0 / np.maximum(a, 1), 0)
        return Image.fromarray(np.clip(arr, 0, 255).astype(np.uint8), 'RGBA')


def poly_mask(W, H, polys, blur=0.6):
    img = Image.new('L', (W, H), 0)
    d = ImageDraw.Draw(img)
    for p in polys:
        d.polygon([(x * S, y * S) for x, y in p], fill=255)
    if blur:
        img = img.filter(ImageFilter.GaussianBlur(blur))
    return np.asarray(img).astype(np.float32) / 255.0


def ellipse_mask(W, H, boxes, blur=0.6):
    img = Image.new('L', (W, H), 0)
    d = ImageDraw.Draw(img)
    for x0, y0, x1, y1 in boxes:
        d.ellipse([x0 * S, y0 * S, x1 * S, y1 * S], fill=255)
    if blur:
        img = img.filter(ImageFilter.GaussianBlur(blur))
    return np.asarray(img).astype(np.float32) / 255.0


def chamfer(x0, y0, x1, y1, c):
    """Rectangle with 45-degree clipped corners."""
    return [(x0 + c, y0), (x1 - c, y0), (x1, y0 + c), (x1, y1 - c), (x1 - c, y1), (x0 + c, y1), (x0, y1 - c), (x0, y0 + c)]


def shift(m, dy, dx):
    out = np.zeros_like(m)
    H, W = m.shape
    ys, yd = (slice(0, H - dy), slice(dy, H)) if dy >= 0 else (slice(-dy, H), slice(0, H + dy))
    xs, xd = (slice(0, W - dx), slice(dx, W)) if dx >= 0 else (slice(-dx, W), slice(0, W + dx))
    out[yd, xd] = m[ys, xs]
    return out


def bevel(cv, mask, width=1.5, light=0.35, dark=-0.45):
    """Highlight on top/left edges and shade on bottom/right edges of mask (width in 1x px)."""
    d = max(1, int(round(width * S)))
    hl = np.clip(mask - shift(mask, d, d), 0, 1)
    sh = np.clip(mask - shift(mask, -d, -d), 0, 1)
    cv.shade(hl, light)
    cv.shade(sh, dark)


def grain(H, W, seed, strength=0.05, horizontal=True):
    """Brushed metal: noise smeared along one direction, as a lightness offset map."""
    rng = np.random.default_rng(seed)
    n = rng.standard_normal((H, W)).astype(np.float32)
    img = Image.fromarray(((n * 0.18 + 0.5).clip(0, 1) * 255).astype(np.uint8), 'L')
    img = img.filter(ImageFilter.BoxBlur(0)).resize((W // 8 if horizontal else W, H if horizontal else H // 8))
    img = img.resize((W, H), Image.BILINEAR)
    g = np.asarray(img).astype(np.float32) / 255.0 - 0.5
    fine = rng.standard_normal((H, W)).astype(np.float32) * 0.25
    return (g * 2 + fine) * strength


def steel(cv, base, seed, strength=0.05, vgrad=0.06):
    """A steel colour field with brushed grain and a soft top-to-bottom light falloff."""
    g = grain(cv.H, cv.W, seed, strength)
    y = np.linspace(1, -1, cv.H, dtype=np.float32)[:, None]
    lum = 1 + g + y * vgrad
    return np.clip(base[None, None, :] * lum[..., None], 0, 1)


def brass_field(cv, seed, top=None, mid=None, bot=None, strength=0.04):
    top = P['brass-light'] if top is None else top
    mid = P['brass'] if mid is None else mid
    bot = P['brass-dark'] if bot is None else bot
    t = np.linspace(0, 1, cv.H, dtype=np.float32)[:, None, None]
    col = np.where(t < 0.45, top + (mid - top) * (t / 0.45), mid + (bot - mid) * ((t - 0.45) / 0.55))
    col = np.broadcast_to(col, (cv.H, cv.W, 3)).copy()
    g = grain(cv.H, cv.W, seed, strength)
    return np.clip(col * (1 + g[..., None]), 0, 1)


def rivet(cv, x, y, r=2.2, colour=None):
    colour = P['steel-line'] if colour is None else colour
    m = ellipse_mask(cv.W, cv.H, [(x - r, y - r, x + r, y + r)], blur=0.8)
    cv.paint(ellipse_mask(cv.W, cv.H, [(x - r + 0.4, y - r + 0.8, x + r + 0.4, y + r + 0.8)], blur=2.0), np.zeros(3), 0.5)
    cv.paint(m, colour * 1.5)
    hl = ellipse_mask(cv.W, cv.H, [(x - r * 0.6, y - r * 0.7, x + r * 0.1, y)], blur=1.2)
    cv.shade(hl * m, 0.55)
    sh = np.clip(m - ellipse_mask(cv.W, cv.H, [(x - r - 0.6, y - r - 0.6, x + r - 0.6, y + r - 0.6)], blur=0.8), 0, 1)
    cv.shade(sh, -0.5)


def hairline(cv, poly_outer, poly_inner, colour, alpha=1.0):
    m = np.clip(poly_mask(cv.W, cv.H, [poly_outer]) - poly_mask(cv.W, cv.H, [poly_inner]), 0, 1)
    cv.paint(m, colour, alpha)
    return m


def stepped_corner(size, thick, steps=3):
    """Polygons for an Art Deco stepped corner bracket in the top-left corner (1x units)."""
    polys = []
    for i in range(steps):
        o = i * (thick + 1.5)
        L = size - i * size * 0.28
        polys.append([(o, o), (o + L, o), (o + L, o + thick), (o + thick, o + thick), (o + thick, o + L), (o, o + L)])
    return polys


def mirror_polys(polys, w, h, fx, fy):
    return [[((w - x) if fx else x, (h - y) if fy else y) for x, y in p] for p in polys]


def four_corners(polys, w, h):
    out = []
    for fx in (False, True):
        for fy in (False, True):
            out += mirror_polys(polys, w, h, fx, fy)
    return out


def drop_inner_shadow(cv, mask, d=2.0, amount=-0.5, blur=2.5):
    """Darken the inside of mask near its top/left edge, as if sunken."""
    k = int(d * S)
    edge = np.clip(mask - shift(mask, k, k), 0, 1)
    img = Image.fromarray((edge * 255).astype(np.uint8), 'L').filter(ImageFilter.GaussianBlur(blur * S))
    e = np.asarray(img).astype(np.float32) / 255.0
    cv.shade(np.clip(e * 2.2, 0, 1) * mask, amount)


# ---------------------------------------------------------------- pieces

def frame(w, h, rim, chamfer_c, seed, ornate=False, rivets=True, centre=None, centre_alpha=0.96, brass_line=True):
    cv = Canvas(w, h)
    outer = chamfer(0, 0, w, h, chamfer_c)
    mo = poly_mask(cv.W, cv.H, [outer])
    # Rim of raised steel.
    cv.paint(mo, steel(cv, P['steel-raised'] * 1.15, seed, 0.06))
    bevel(cv, mo, 1.2, 0.45, -0.55)
    # Thin dark outer outline.
    hairline(cv, outer, chamfer(1, 1, w - 1, h - 1, chamfer_c - 0.4), P['steel-dark'] * 0.6, 0.9)
    inner = chamfer(rim, rim, w - rim, h - rim, max(1, chamfer_c - rim * 0.6))
    mi = poly_mask(cv.W, cv.H, [inner])
    # Groove between rim and centre.
    groove = chamfer(rim - 2, rim - 2, w - rim + 2, h - rim + 2, max(1, chamfer_c - rim * 0.6 + 1))
    mg = poly_mask(cv.W, cv.H, [groove])
    cv.paint(mg, P['steel-dark'])
    bevel(cv, mg, 1.0, -0.4, 0.25)
    # Centre: calm dark steel.
    c = P['steel'] if centre is None else centre
    cv.paint(mi, steel(cv, c, seed + 1, 0.025, 0.04))
    cv.a = np.where(mi > 0.5, np.minimum(cv.a, centre_alpha), cv.a)
    drop_inner_shadow(cv, mi, 1.5, -0.35, 2.0)
    if brass_line:
        b = rim + 3
        hairline(cv, chamfer(b, b, w - b, h - b, max(1, chamfer_c - b * 0.6)),
                 chamfer(b + 1, b + 1, w - b - 1, h - b - 1, max(1, chamfer_c - b * 0.6)), P['brass-dark'], 0.9)
    if ornate:
        size = rim * 1.9
        polys = four_corners(stepped_corner(size, 3.2, 3), w, h)
        # offset brackets so they sit on the rim corners
        polys = [[(x + (2.5 if x < w / 2 else -2.5), y + (2.5 if y < h / 2 else -2.5)) for x, y in p] for p in polys]
        mb = poly_mask(cv.W, cv.H, polys)
        cv.paint(poly_mask(cv.W, cv.H, [[(x + 0.8, y + 1.2) for x, y in p] for p in polys], blur=3), np.zeros(3), 0.55)
        cv.paint(mb, brass_field(cv, seed + 2))
        bevel(cv, mb, 0.7, 0.5, -0.5)
        # Small chevrons in the middle of the brass bracket diagonal.
        for fx in (False, True):
            for fy in (False, True):
                cx = rim * 0.95 if not fx else w - rim * 0.95
                cy = rim * 0.95 if not fy else h - rim * 0.95
                d = 3.2
                diamond = [(cx, cy - d), (cx + d, cy), (cx, cy + d), (cx - d, cy)]
                md = poly_mask(cv.W, cv.H, [diamond])
                cv.paint(md, P['brass-light'])
                bevel(cv, md, 0.6, 0.4, -0.5)
    if rivets:
        r = rim * 0.5
        pts = [(r + 1, r + 1), (w - r - 1, r + 1), (r + 1, h - r - 1), (w - r - 1, h - r - 1)]
        if ornate:
            pts = [(rim * 0.55, rim * 1.65), (rim * 1.65, rim * 0.55)]
            pts = [(x, y) for x0, y0 in pts for (x, y) in ((x0, y0), (w - x0, y0), (x0, h - y0), (w - x0, h - y0))]
        for x, y in pts:
            rivet(cv, x, y, max(1.6, rim * 0.13))
    return cv.image()


def button(w, h, state, kind, seed):
    cv = Canvas(w, h)
    c = 4
    outer = chamfer(0, 0, w, h, c)
    mo = poly_mask(cv.W, cv.H, [outer])
    # Outer dark frame.
    cv.paint(mo, P['steel-dark'] * 0.7)
    rim_col = P['brass-dark'] if kind != 'plain' else P['steel-line'] * 1.25
    if state == 'hover':
        rim_col = P['brass'] if kind == 'plain' else P['brass-light']
    if state == 'disabled':
        rim_col = P['steel-line']
    rim = chamfer(1, 1, w - 1, h - 1, c - 0.4)
    mr = poly_mask(cv.W, cv.H, [rim])
    cv.paint(mr, rim_col)
    body = chamfer(2.5, 2.5, w - 2.5, h - 2.5, c - 1)
    mb = poly_mask(cv.W, cv.H, [body])
    if kind == 'primary':
        top, mid, bot = P['brass-light'], P['brass'], P['brass-dark']
        if state == 'hover':
            top, mid, bot = top * 1.08, mid * 1.12, bot * 1.15
        fill = brass_field(cv, seed, top, mid, bot, 0.03)
    elif kind == 'danger':
        base = P['oxblood'] * (0.95 if state == 'hover' else 0.78)
        fill = steel(cv, base, seed, 0.04, 0.12)
    else:
        base = {'normal': P['steel-raised'] * 1.12, 'hover': P['steel-raised'] * 1.35,
                'pressed': P['steel'] * 0.95, 'disabled': P['steel'] * 1.05}[state]
        fill = steel(cv, base, seed, 0.05 if state != 'disabled' else 0.02, 0.12 if state != 'pressed' else -0.08)
    if state == 'pressed' and kind == 'primary':
        fill = fill * 0.82
    cv.paint(mb, np.clip(fill, 0, 1))
    if state == 'pressed':
        bevel(cv, mb, 1.2, -0.45, 0.2)
        drop_inner_shadow(cv, mb, 1.5, -0.4, 1.5)
    elif state == 'disabled':
        bevel(cv, mb, 0.8, 0.08, -0.15)
    else:
        bevel(cv, mb, 1.1, 0.4 if kind != 'primary' else 0.35, -0.45)
    if state == 'hover':
        glow = np.clip(mb - poly_mask(cv.W, cv.H, [chamfer(4.5, 4.5, w - 4.5, h - 4.5, c - 1.5)], blur=6), 0, 1)
        cv.shade(glow, 0.18)
    if state == 'disabled':
        cv.a *= 0.85
    return cv.image()


def tab(w, h, state, seed):
    cv = Canvas(w, h)
    c = 5
    shape = [(c, 0), (w - c, 0), (w, c), (w, h), (0, h), (0, c)]
    m = poly_mask(cv.W, cv.H, [shape])
    cv.paint(m, P['steel-dark'] * 0.7)
    body = [(c, 1.2), (w - c, 1.2), (w - 1.2, c), (w - 1.2, h), (1.2, h), (1.2, c)]
    mb = poly_mask(cv.W, cv.H, [body])
    base = {'normal': P['steel'] * 1.05, 'hover': P['steel-raised'] * 1.25, 'active': P['steel-raised'] * 1.45}[state]
    cv.paint(mb, steel(cv, base, seed, 0.04, 0.12))
    bevel(cv, mb, 1.0, 0.3, -0.25)
    if state == 'active':
        cap = [(c, 1.2), (w - c, 1.2), (w - 1.2 - 0.6, c - 0.6), (w - 1.2 - 2.5, c + 0.5), (1.2 + 2.5, c + 0.5), (1.2 + 0.6, c - 0.6)]
        mc = poly_mask(cv.W, cv.H, [[(x, y + 0.2) for x, y in [(c, 1.2), (w - c, 1.2), (w - 3.2, 3.6), (3.2, 3.6)]]])
        cv.paint(mc, brass_field(cv, seed + 3))
    else:
        # A dark line along the bottom: inactive tabs sit behind the panel.
        line = poly_mask(cv.W, cv.H, [[(0, h - 1.5), (w, h - 1.5), (w, h), (0, h)]], blur=0)
        cv.paint(line, P['steel-line'] * (1.4 if state == 'hover' else 1.0))
    return cv.image()


def icon_plate(state, seed, size=48):
    cv = Canvas(size, size)
    c = size / 2
    oct_pts = []
    import math
    for i in range(8):
        ang = math.pi / 8 + i * math.pi / 4
        oct_pts.append((c + math.cos(ang) * (size / 2) / math.cos(math.pi / 8) * 0.985, c + math.sin(ang) * (size / 2) / math.cos(math.pi / 8) * 0.985))
    oct_pts = [(min(size, max(0, x)), min(size, max(0, y))) for x, y in oct_pts]
    mo = poly_mask(cv.W, cv.H, [oct_pts])
    cv.paint(mo, steel(cv, P['steel-raised'] * 1.1, seed, 0.06, 0.15))
    bevel(cv, mo, 1.2, 0.4, -0.55)
    hairline(cv, oct_pts, [(c + (x - c) * 0.95, c + (y - c) * 0.95) for x, y in oct_pts], P['steel-dark'] * 0.6, 0.9)
    ring_o = (c - 17, c - 17, c + 17, c + 17)
    ring_i = (c - 14.2, c - 14.2, c + 14.2, c + 14.2)
    mr = np.clip(ellipse_mask(cv.W, cv.H, [ring_o]) - ellipse_mask(cv.W, cv.H, [ring_i]), 0, 1)
    ring_col = {'normal': None, 'hover': None, 'active': None}
    mfill = ellipse_mask(cv.W, cv.H, [ring_i])
    if state == 'active':
        cv.paint(mfill, brass_field(cv, seed + 4, P['brass'] * 0.75, P['brass-dark'] * 0.8, P['brass-dark'] * 0.6, 0.03))
        drop_inner_shadow(cv, mfill, 1.5, -0.45, 1.5)
    else:
        cv.paint(mfill, steel(cv, P['steel'] * (1.15 if state == 'hover' else 0.95), seed + 5, 0.03, 0.1))
        drop_inner_shadow(cv, mfill, 1.5, -0.45, 1.5)
    top, mid, bot = P['brass-light'], P['brass'], P['brass-dark']
    if state == 'normal':
        top, mid, bot = top * 0.8, mid * 0.8, bot * 0.85
    if state == 'hover':
        top, mid, bot = top * 1.1, mid * 1.15, bot * 1.2
    cv.paint(mr, brass_field(cv, seed + 6, top, mid, bot))
    bevel(cv, mr, 0.7, 0.45, -0.45)
    for ang in (45, 135, 225, 315):
        import math
        r = 20.3
        rivet(cv, c + math.cos(math.radians(ang)) * r, c + math.sin(math.radians(ang)) * r, 1.5)
    return cv.image()


def pip(state, seed):
    w, h = 12, 28
    cv = Canvas(w, h)
    outer = chamfer(0, 0, w, h, 2.5)
    mo = poly_mask(cv.W, cv.H, [outer])
    cv.paint(mo, steel(cv, P['steel-raised'], seed, 0.05))
    bevel(cv, mo, 0.8, 0.35, -0.5)
    glass = chamfer(2.5, 2.5, w - 2.5, h - 2.5, 1.5)
    mg = poly_mask(cv.W, cv.H, [glass])
    col = {'off': GLASS_OFF, 'on': AMBER * 0.62, 'active': AMBER}[state]
    t = np.linspace(0, 1, cv.H, dtype=np.float32)[:, None, None]
    field = np.broadcast_to(col * (1.15 - 0.35 * t), (cv.H, cv.W, 3))
    cv.paint(mg, field)
    drop_inner_shadow(cv, mg, 1.0, -0.4, 1.0)
    if state == 'active':
        core = poly_mask(cv.W, cv.H, [chamfer(4, 5, w - 4, h - 5, 1)], blur=8)
        cv.shade(core * mg, 0.55)
    # Glass glint.
    glint = poly_mask(cv.W, cv.H, [[(3.4, 4), (5.2, 4), (5.2, 12), (3.4, 12)]], blur=2)
    cv.shade(glint * mg, 0.25 if state != 'off' else 0.12)
    return cv.image()


def close_btn(state, seed):
    w = h = 28
    cv = Canvas(w, h)
    outer = chamfer(0, 0, w, h, 5)
    mo = poly_mask(cv.W, cv.H, [outer])
    cv.paint(mo, steel(cv, P['steel-raised'] * (1.3 if state == 'hover' else 1.1), seed, 0.05, 0.15))
    bevel(cv, mo, 1.0, 0.4, -0.55)
    hairline(cv, outer, chamfer(1, 1, w - 1, h - 1, 4.6), P['steel-dark'] * 0.6, 0.9)
    a, b, t = 8.5, w - 8.5, 1.9
    x1 = [(a - t, a + t), (a + t, a - t), (b + t, b - t), (b - t, b + t)]
    x2 = [(b - t, a - t), (b + t, a + t), (a + t, b + t), (a - t, b - t)]
    # Engraved: a light line below, dark cut above.
    cv.paint(poly_mask(cv.W, cv.H, [[(x + 0.6, y + 0.6) for x, y in p] for p in (x1, x2)]), np.ones(3) * 0.6, 0.35)
    mx = poly_mask(cv.W, cv.H, [x1, x2])
    cv.paint(mx, P['oxblood'] * 1.25 if state == 'hover' else P['steel-dark'] * 0.8)
    return cv.image()


def groove(w, h, vertical, seed, fill=None):
    cv = Canvas(w, h)
    c = min(w, h) / 2 - 0.5
    outer = chamfer(0, 0, w, h, min(c, 3))
    mo = poly_mask(cv.W, cv.H, [outer])
    if fill is None:
        cv.paint(mo, P['steel-dark'] * 0.85)
        bevel(cv, mo, 1.0, -0.35, 0.35)
        drop_inner_shadow(cv, mo, 1.2, -0.5, 1.2)
    else:
        cv.paint(mo, fill(cv))
        bevel(cv, mo, 1.0, 0.4, -0.5)
    return cv, mo


def scroll_thumb(seed):
    w, h = 16, 64
    cv = Canvas(w, h)
    outer = chamfer(1, 0, w - 1, h, 3)
    mo = poly_mask(cv.W, cv.H, [outer])
    cv.paint(mo, steel(cv, P['steel-raised'] * 1.35, seed, 0.05, 0.1))
    bevel(cv, mo, 1.0, 0.4, -0.55)
    hairline(cv, outer, chamfer(2, 1, w - 2, h - 1, 2.6), P['steel-dark'] * 0.6, 0.8)
    for i in range(4):
        y = h / 2 - 6 + i * 4
        m = poly_mask(cv.W, cv.H, [[(4.5, y), (w - 4.5, y), (w - 4.5, y + 1.4), (4.5, y + 1.4)]])
        cv.paint(m, P['brass'])
        cv.paint(poly_mask(cv.W, cv.H, [[(4.5, y + 1.4), (w - 4.5, y + 1.4), (w - 4.5, y + 2.1), (4.5, y + 2.1)]]), np.zeros(3), 0.5)
    return cv.image()


def bar_fill(seed):
    w, h = 128, 14
    cv = Canvas(w, h)
    outer = chamfer(0, 0, w, h, 3)
    mo = poly_mask(cv.W, cv.H, [outer])
    cv.paint(mo, brass_field(cv, seed, P['brass-light'], P['brass'], P['brass-dark']))
    bevel(cv, mo, 1.0, 0.35, -0.45)
    hl = poly_mask(cv.W, cv.H, [[(3, 2.2), (w - 3, 2.2), (w - 3, 4), (3, 4)]], blur=2)
    cv.shade(hl, 0.35)
    return cv.image()


def field(seed):
    w, h = 64, 32
    cv = Canvas(w, h)
    outer = chamfer(0, 0, w, h, 3)
    mo = poly_mask(cv.W, cv.H, [outer])
    cv.paint(mo, P['brass-dark'] * 0.85)
    inner = chamfer(1.4, 1.4, w - 1.4, h - 1.4, 2.4)
    mi = poly_mask(cv.W, cv.H, [inner])
    cv.paint(mi, steel(cv, P['steel-dark'] * 1.15, seed, 0.03, 0.05))
    drop_inner_shadow(cv, mi, 2.0, -0.55, 1.5)
    return cv.image()


def select_arrow():
    cv = Canvas(16, 16)
    pts = [(2.5, 5), (5, 5), (8, 8.6), (11, 5), (13.5, 5), (8, 11.5)]
    m = poly_mask(cv.W, cv.H, [pts])
    cv.paint(poly_mask(cv.W, cv.H, [[(x + 0.5, y + 0.8) for x, y in pts]], blur=2), np.zeros(3), 0.6)
    cv.paint(m, brass_field(cv, 9))
    bevel(cv, m, 0.5, 0.4, -0.4)
    return cv.image()


def check(on):
    cv = Canvas(24, 24)
    outer = chamfer(1, 1, 23, 23, 3)
    mo = poly_mask(cv.W, cv.H, [outer])
    cv.paint(mo, P['brass-dark'] * 0.9)
    inner = chamfer(2.5, 2.5, 21.5, 21.5, 2)
    mi = poly_mask(cv.W, cv.H, [inner])
    cv.paint(mi, steel(cv, P['steel-dark'] * 1.2, 3, 0.03))
    drop_inner_shadow(cv, mi, 1.5, -0.5, 1.2)
    if on:
        tick = [(5.5, 12), (8.5, 9.5), (11, 13), (17.5, 5), (20, 7.5), (11, 18.5)]
        cv.paint(poly_mask(cv.W, cv.H, [[(x + 0.6, y + 0.9) for x, y in tick]], blur=2.5), np.zeros(3), 0.6)
        mt = poly_mask(cv.W, cv.H, [tick])
        cv.paint(mt, brass_field(cv, 4))
        bevel(cv, mt, 0.6, 0.45, -0.45)
    return cv.image()


def heading_mark():
    cv = Canvas(24, 24)
    outer = [(12, 3), (21, 12), (12, 21), (3, 12)]
    inner = [(12, 7.5), (16.5, 12), (12, 16.5), (7.5, 12)]
    m = poly_mask(cv.W, cv.H, [outer]) - poly_mask(cv.W, cv.H, [inner])
    m = np.clip(m, 0, 1)
    cv.paint(poly_mask(cv.W, cv.H, [[(x + 0.6, y + 1) for x, y in outer]], blur=3) * 0.8, np.zeros(3), 0.5)
    cv.paint(m, brass_field(cv, 5))
    bevel(cv, m, 0.6, 0.45, -0.45)
    core = [(12, 9.8), (14.2, 12), (12, 14.2), (9.8, 12)]
    mc = poly_mask(cv.W, cv.H, [core])
    cv.paint(mc, P['brass-light'])
    return cv.image()


def divider(seed):
    w, h = 512, 16
    cv = Canvas(w, h)
    y = h / 2
    line = [(40, y - 0.7), (w - 40, y - 0.7), (w - 40, y + 0.7), (40, y + 0.7)]
    cv.paint(poly_mask(cv.W, cv.H, [[(x, yy + 1) for x, yy in line]]), np.zeros(3), 0.6)
    cv.paint(poly_mask(cv.W, cv.H, [line]), P['brass'])
    for fx in (False, True):
        def X(x):
            return w - x if fx else x
        polys = [
            [(X(2), y), (X(10), y - 5.5), (X(18), y), (X(10), y + 5.5)],          # diamond
            [(X(20), y - 2.5), (X(40), y - 0.7), (X(40), y + 0.7), (X(20), y + 2.5)],  # tapering bar
            [(X(22), y - 6), (X(25), y - 6), (X(30), y), (X(25), y + 6), (X(22), y + 6), (X(27), y)],  # chevron
        ]
        cv.paint(poly_mask(cv.W, cv.H, [[(x + 0.5, yy + 1) for x, yy in p] for p in polys], blur=2), np.zeros(3), 0.6)
        m = poly_mask(cv.W, cv.H, polys)
        cv.paint(m, brass_field(cv, seed))
        bevel(cv, m, 0.5, 0.45, -0.45)
        dot = poly_mask(cv.W, cv.H, [[(X(8), y), (X(10), y - 2), (X(12), y), (X(10), y + 2)]])
        cv.paint(dot, P['steel-dark'])
    return cv.image()


def map_corner(seed):
    size = 128
    cv = Canvas(size, size)
    polys = []
    # Two stepped L brackets and a quarter fan, all opening to the bottom right.
    for i, (L, t) in enumerate(((118, 7), (86, 4), (60, 2.5))):
        o = 4 + i * 11
        polys.append([(o, o), (o + L, o), (o + L - t, o + t), (o + t, o + t), (o + t, o + L - t), (o, o + L)])
    fan = []
    import math
    for k in range(5):
        a0 = math.radians(8 + k * 16)
        a1 = a0 + math.radians(9)
        r0, r1 = 50, 64
        ox, oy = 16, 16
        fan.append([(ox + math.cos(a0) * r0, oy + math.sin(a0) * r0), (ox + math.cos(a0) * r1, oy + math.sin(a0) * r1),
                    (ox + math.cos(a1) * r1, oy + math.sin(a1) * r1), (ox + math.cos(a1) * r0, oy + math.sin(a1) * r0)])
    shadow = poly_mask(cv.W, cv.H, [[(x + 1.2, y + 1.8) for x, y in p] for p in polys + fan], blur=5)
    cv.paint(shadow, np.zeros(3), 0.6)
    ms = poly_mask(cv.W, cv.H, polys[:1])
    cv.paint(ms, steel(cv, P['steel-raised'] * 1.3, seed, 0.06))
    bevel(cv, ms, 1.2, 0.45, -0.55)
    mb = poly_mask(cv.W, cv.H, polys[1:] + fan)
    cv.paint(mb, brass_field(cv, seed + 1))
    bevel(cv, mb, 0.7, 0.45, -0.5)
    rivet(cv, 9, 9, 2.6)
    rivet(cv, 100, 7.5, 1.8)
    rivet(cv, 7.5, 100, 1.8)
    return cv.image()


def logo(seed):
    w, h = 1200, 300
    S2 = 2  # the logo is already large; draw at 2x
    W, H = w * S2, h * S2
    font = ImageFont.truetype(_font('Inter Display', 'Black'), 230 * S2)
    text = 'FRONTWAR'
    # Measure, then squeeze horizontally into a condensed face with wide tracking.
    tmp = Image.new('L', (W * 2, H), 0)
    d = ImageDraw.Draw(tmp)
    x = 0
    boxes = []
    for ch in text:
        bb = d.textbbox((0, 0), ch, font=font)
        boxes.append(bb)
    track = 34 * S2
    squeeze = 0.66
    glyph_imgs = []
    for ch, bb in zip(text, boxes):
        gw, gh = bb[2] - bb[0], bb[3] - bb[1]
        g = Image.new('L', (gw + 8, gh + 8), 0)
        ImageDraw.Draw(g).text((4 - bb[0], 4 - bb[1]), ch, font=font, fill=255)
        g = g.resize((max(1, int(g.width * squeeze)), g.height), Image.LANCZOS)
        glyph_imgs.append(g)
    total = sum(g.width for g in glyph_imgs) + track * (len(text) - 1)
    gh = max(g.height for g in glyph_imgs)
    mask = Image.new('L', (W, H), 0)
    x = (W - total) // 2
    y0 = (H - gh) // 2
    for g in glyph_imgs:
        mask.paste(g, (x, y0 + gh - g.height), g)
        x += g.width + track
    m = np.asarray(mask).astype(np.float32) / 255.0
    # Deco horizontal cut through the letters (a thin steel band), and rules above and below.
    rgb = np.zeros((H, W, 3), np.float32)
    a = np.zeros((H, W), np.float32)
    class C:  # tiny adaptor so helpers can work at this scale
        pass
    cv = Canvas(w // 2, h // 2)  # S=4 at half size equals 2x full size
    assert cv.W == W and cv.H == H
    # Shadow: steel offset.
    sh = shift(m, 10, 10)
    cv.paint(np.asarray(Image.fromarray((sh * 255).astype(np.uint8)).filter(ImageFilter.GaussianBlur(6))).astype(np.float32) / 255, np.zeros(3), 0.7)
    cv.paint(shift(m, 7, 7), P['steel-raised'] * 1.2)
    cv.paint(m, brass_field(cv, seed, P['brass-light'] * 1.05, P['brass'], P['brass-dark'] * 0.9, 0.05))
    bevel(cv, m, 1.0, 0.45, -0.5)
    band_y = y0 + int(gh * 0.52)
    band = np.zeros((H, W), np.float32)
    band[band_y:band_y + 7, :] = 1
    cv.shade(band * m, -0.55)
    # Rules.
    left = (W - total) // 2 / (S)
    right = (W + total) // 2 / (S)
    top = y0 / S - 9
    bot = (y0 + gh) / S + 9
    polys = []
    for yy in (top, bot):
        polys.append([(left, yy - 1.2), (right, yy - 1.2), (right, yy + 1.2), (left, yy + 1.2)])
        for xx, sgn in ((left - 4, -1), (right + 4, 1)):
            polys.append([(xx, yy - 4), (xx + sgn * 4, yy), (xx, yy + 4), (xx - sgn * 4, yy)])
    mr = poly_mask(cv.W, cv.H, polys)
    cv.paint(poly_mask(cv.W, cv.H, [[(x + 0.8, y + 1) for x, y in p] for p in polys], blur=3), np.zeros(3), 0.6)
    cv.paint(mr, brass_field(cv, seed + 1))
    img = cv.image()  # (w/2, h/2)
    # Re-render at full size: scale the 2x canvas straight to w x h instead.
    rgba = np.dstack([np.clip(cv.rgb, 0, 1), np.clip(cv.a, 0, 1)])
    big = Image.fromarray((rgba * 255 + 0.5).astype(np.uint8), 'RGBA')
    return premult_resize(big, (w, h))


def premult_resize(img, size):
    arr = np.asarray(img).astype(np.float32)
    arr[..., :3] *= arr[..., 3:4] / 255.0
    pm = Image.fromarray(arr.astype(np.uint8), 'RGBA').resize(size, Image.LANCZOS)
    arr = np.asarray(pm).astype(np.float32)
    a = arr[..., 3:4]
    arr[..., :3] = np.where(a > 0, arr[..., :3] * 255.0 / np.maximum(a, 1), 0)
    return Image.fromarray(np.clip(arr, 0, 255).astype(np.uint8), 'RGBA')


def _font(family, style):
    import subprocess
    out = subprocess.run(['fc-match', '-f', '%{file}', f'{family}:style={style}'], capture_output=True, text=True).stdout
    return out


def topbar(seed):
    w, h = 512, 72
    cv = Canvas(w, h)
    # Full-width rail: no chamfer at the left/right ends (it runs across the screen).
    mo = np.ones((cv.H, cv.W), np.float32)
    cv.paint(mo, steel(cv, P['steel-raised'] * 0.95, seed, 0.06, 0.2))
    # Upper bevel and bottom lip.
    top_hl = np.zeros_like(mo); top_hl[: int(1.5 * S), :] = 1
    cv.shade(top_hl, 0.35)
    lip = poly_mask(cv.W, cv.H, [[(0, h - 9), (w, h - 9), (w, h), (0, h)]], blur=0)
    cv.paint(lip, steel(cv, P['steel-dark'] * 1.1, seed + 1, 0.04))
    cv.paint(poly_mask(cv.W, cv.H, [[(0, h - 6.5), (w, h - 6.5), (w, h - 5), (0, h - 5)]], blur=0.5), P['brass'])
    cv.paint(poly_mask(cv.W, cv.H, [[(0, h - 5), (w, h - 5), (w, h - 4.2), (0, h - 4.2)]], blur=0.5), P['brass-dark'] * 0.6)
    # Recessed channel through the middle (where buttons sit).
    ch = poly_mask(cv.W, cv.H, [[(0, 8), (w, 8), (w, h - 13), (0, h - 13)]], blur=0)
    cv.shade(ch, -0.22)
    edge = np.clip(ch - shift(ch, int(1.2 * S), 0), 0, 1)
    cv.shade(edge, -0.5)
    edge2 = np.clip(ch - shift(ch, -int(1.2 * S), 0), 0, 1)
    cv.shade(edge2, 0.3)
    # Rivets in the top band only at the two ends (inside the 96 px margins).
    for x in (14, 40, 66, w - 66, w - 40, w - 14):
        rivet(cv, x, 4.2, 1.6)
    for x in (24, w - 24):
        rivet(cv, x, h - 13 + 0.0 + 1.5 if False else h - 2.2, 1.2)
    return cv.image()


def panel_header(seed):
    w, h = 256, 40
    cv = Canvas(w, h)
    body = [(14, 2), (w - 14, 2), (w - 2, h / 2), (w - 14, h - 2), (14, h - 2), (2, h / 2)]
    mb = poly_mask(cv.W, cv.H, [body])
    cv.paint(poly_mask(cv.W, cv.H, [[(x + 0.8, y + 1.5) for x, y in body]], blur=3), np.zeros(3), 0.5)
    cv.paint(mb, steel(cv, P['steel-raised'] * 1.25, seed, 0.05, 0.18))
    bevel(cv, mb, 1.0, 0.4, -0.5)
    for fx in (False, True):
        def X(x):
            return w - x if fx else x
        cap = [(X(2), h / 2), (X(14), 2), (X(30), 2), (X(30), h - 2), (X(14), h - 2)]
        mc = poly_mask(cv.W, cv.H, [cap])
        cv.paint(mc, brass_field(cv, seed + 1))
        bevel(cv, mc, 0.8, 0.45, -0.5)
        step = [(X(34), 6), (X(38), 6), (X(38), h - 6), (X(34), h - 6)]
        ms = poly_mask(cv.W, cv.H, [step])
        cv.paint(ms, brass_field(cv, seed + 2))
        rivet(cv, X(16), h / 2, 2.0, P['brass-dark'] * 0.9)
    line = [(42, h - 6), (w - 42, h - 6), (w - 42, h - 5), (42, h - 5)]
    cv.paint(poly_mask(cv.W, cv.H, [line]), P['brass-dark'], 0.8)
    return cv.image()


def nation_plate(seed):
    w, h = 256, 48
    cv = Canvas(w, h)
    body = [(18, 3), (w - 18, 3), (w - 3, h / 2), (w - 18, h - 3), (18, h - 3), (3, h / 2)]
    mb = poly_mask(cv.W, cv.H, [body])
    cv.paint(poly_mask(cv.W, cv.H, [[(x + 1, y + 1.5) for x, y in body]], blur=3), np.zeros(3), 0.5)
    cv.paint(mb, brass_field(cv, seed))
    bevel(cv, mb, 1.0, 0.45, -0.5)
    inner = [(20, 6.5), (w - 20, 6.5), (w - 7.5, h / 2), (w - 20, h - 6.5), (20, h - 6.5), (7.5, h / 2)]
    mi = poly_mask(cv.W, cv.H, [inner])
    cv.paint(mi, steel(cv, P['steel'] * 1.1, seed + 1, 0.04, 0.08))
    drop_inner_shadow(cv, mi, 1.5, -0.45, 1.5)
    for fx in (False, True):
        def X(x):
            return w - x if fx else x
        ch = [(X(12), h / 2), (X(20), h / 2 - 7), (X(23), h / 2 - 7), (X(16), h / 2), (X(23), h / 2 + 7), (X(20), h / 2 + 7)]
        m = poly_mask(cv.W, cv.H, [ch])
        cv.paint(m, P['brass-light'])
    return cv.image()


def tooltip(seed):
    w = h = 64
    cv = Canvas(w, h)
    outer = chamfer(0, 0, w, h, 4)
    mo = poly_mask(cv.W, cv.H, [outer])
    cv.paint(mo, P['steel-dark'] * 0.6)
    inner = chamfer(1.5, 1.5, w - 1.5, h - 1.5, 3.2)
    mi = poly_mask(cv.W, cv.H, [inner])
    # Aged paper: warm noise with soft blotches.
    rng = np.random.default_rng(seed)
    blot = Image.fromarray((rng.random((8, 8)) * 255).astype(np.uint8)).resize((cv.W, cv.H), Image.BICUBIC)
    b = np.asarray(blot).astype(np.float32) / 255.0 - 0.5
    fine = rng.standard_normal((cv.H, cv.W)).astype(np.float32) * 0.02
    paper = P['paper'][None, None, :] * (1 + b[..., None] * 0.05 + fine[..., None])
    cv.paint(mi, np.clip(paper, 0, 1))
    # Thin ink rule inside.
    hairline(cv, chamfer(4, 4, w - 4, h - 4, 2.5), chamfer(4.8, 4.8, w - 4.8, h - 4.8, 2.2), hexrgb('#5a4a32'), 0.7)
    return cv.image()


def inset(seed):
    w = h = 64
    cv = Canvas(w, h)
    outer = chamfer(0, 0, w, h, 4)
    mo = poly_mask(cv.W, cv.H, [outer])
    cv.paint(mo, steel(cv, P['steel-dark'] * 0.95, seed, 0.03, 0.04))
    bevel(cv, mo, 1.0, -0.35, 0.35)
    drop_inner_shadow(cv, mo, 3.0, -0.55, 2.5)
    hairline(cv, outer, chamfer(0.8, 0.8, w - 0.8, h - 0.8, 3.6), P['steel-line'], 0.7)
    return cv.image()


def menu_button(state, seed):
    w, h = 384, 64
    cv = Canvas(w, h)
    body = [(22, 2), (w - 22, 2), (w - 2, h / 2), (w - 22, h - 2), (22, h - 2), (2, h / 2)]
    mb = poly_mask(cv.W, cv.H, [body])
    cv.paint(poly_mask(cv.W, cv.H, [[(x + 1, y + 2) for x, y in body]], blur=4), np.zeros(3), 0.55)
    k = 1.14 if state == 'hover' else 1.0
    cv.paint(mb, brass_field(cv, seed, P['brass-light'] * k, P['brass'] * k, P['brass-dark'] * k))
    bevel(cv, mb, 1.2, 0.45, -0.5)
    inner = [(24, 6), (w - 24, 6), (w - 7, h / 2), (w - 24, h - 6), (24, h - 6), (7, h / 2)]
    mi = poly_mask(cv.W, cv.H, [inner])
    cv.paint(mi, steel(cv, P['steel-raised'] * (1.35 if state == 'hover' else 1.1), seed + 1, 0.05, 0.2))
    bevel(cv, mi, 1.0, 0.35, -0.45)
    if state == 'hover':
        glow = np.clip(mi - poly_mask(cv.W, cv.H, [[(26, 9), (w - 26, 9), (w - 11, h / 2), (w - 26, h - 9), (26, h - 9), (11, h / 2)]], blur=10), 0, 1)
        cv.shade(glow, 0.3)
    for fx in (False, True):
        def X(x):
            return w - x if fx else x
        for k in range(3):
            xx = 13 + k * 4.5
            ch = [(X(xx), h / 2 - 7 + k * 0), (X(xx + 2.2), h / 2 - 7), (X(xx + 2.2 + 5), h / 2), (X(xx + 2.2), h / 2 + 7), (X(xx), h / 2 + 7), (X(xx + 5), h / 2)]
        rivet(cv, X(30), h / 2, 2.2)
    return cv.image()


# ------------------------------------------------- the map screen layout (prompt UI-4)

def well(cv, x0, y0, x1, y1, c=2, rim=None):
    """A small sunken square well (portrait well, icon well), with an optional rim colour."""
    m = poly_mask(cv.W, cv.H, [chamfer(x0, y0, x1, y1, c)])
    cv.paint(m, steel(cv, P['steel-dark'] * 0.8, 91, 0.02, 0.03))
    bevel(cv, m, 0.9, -0.35, 0.3)
    drop_inner_shadow(cv, m, 1.5, -0.5, 1.4)
    if rim is not None:
        hairline(cv, chamfer(x0 - 1, y0 - 1, x1 + 1, y1 + 1, c + 0.5), chamfer(x0, y0, x1, y1, c), rim, 0.95)
    return m


def slot(state, seed):
    w = h = 48
    cv = Canvas(w, h)
    outer = chamfer(0, 0, w, h, 4)
    mo = poly_mask(cv.W, cv.H, [outer])
    cv.paint(mo, steel(cv, P['steel-raised'], seed, 0.05, 0.1))
    bevel(cv, mo, 1.0, 0.35, -0.5)
    rim = P['brass'] * 1.1 if state == 'hover' else P['brass-dark'] * 0.85
    well(cv, 4, 4, w - 4, h - 4, 3, rim)
    if state == 'empty':
        for box in ([(22.6, 14), (25.4, 14), (25.4, 34), (22.6, 34)], [(14, 22.6), (34, 22.6), (34, 25.4), (14, 25.4)]):
            m = poly_mask(cv.W, cv.H, [box])
            cv.paint(m, P['steel-line'] * 1.3, 0.8)
            cv.paint(poly_mask(cv.W, cv.H, [[(x + 0.6, y + 0.8) for x, y in box]]), np.zeros(3), 0.35)
    return cv.image()


def section_bar(seed):
    w, h = 320, 32
    cv = Canvas(w, h)
    body = [(0, 2), (w - 10, 2), (w, h / 2), (w - 10, h - 2), (0, h - 2)]
    mb = poly_mask(cv.W, cv.H, [body])
    cv.paint(mb, steel(cv, P['steel-raised'] * 1.1, seed, 0.05, 0.16))
    bevel(cv, mb, 1.0, 0.35, -0.5)
    well(cv, 4, 4, 28, 28, 2, P['brass-dark'])
    cv.paint(poly_mask(cv.W, cv.H, [[(34, h - 5), (w - 14, h - 5), (w - 14, h - 4), (34, h - 4)]]), P['brass-dark'], 0.85)
    cap = [(w - 10, 2), (w, h / 2), (w - 10, h - 2), (w - 14, h - 2), (w - 14, 2)]
    cv.paint(poly_mask(cv.W, cv.H, [cap]), brass_field(cv, seed + 1))
    return cv.image()


def resource_cell(seed):
    w, h = 112, 32
    cv = Canvas(w, h)
    outer = chamfer(0, 0, w, h, 3)
    mo = poly_mask(cv.W, cv.H, [outer])
    cv.paint(mo, steel(cv, P['steel-dark'] * 1.05, seed, 0.03, 0.05))
    bevel(cv, mo, 0.8, -0.25, 0.25)
    hairline(cv, outer, chamfer(1, 1, w - 1, h - 1, 2.4), P['steel-line'] * 1.2, 0.9)
    well(cv, 4, 4, 28, 28, 2, P['brass-dark'] * 0.9)
    return cv.image()


def clock_plate(seed):
    w, h = 320, 56
    cv = Canvas(w, h)
    body = [(16, 2), (w - 16, 2), (w - 2, 16), (w - 2, h - 2), (2, h - 2), (2, 16)]
    mb = poly_mask(cv.W, cv.H, [body])
    cv.paint(poly_mask(cv.W, cv.H, [[(x + 0.8, y + 1.5) for x, y in body]], blur=3), np.zeros(3), 0.5)
    cv.paint(mb, steel(cv, P['steel-raised'] * 1.1, seed, 0.05, 0.14))
    bevel(cv, mb, 1.0, 0.4, -0.5)
    inner = [(18, 6), (w - 18, 6), (w - 6, 18), (w - 6, h - 6), (6, h - 6), (6, 18)]
    hairline(cv, inner, [(18.5, 7), (w - 18.5, 7), (w - 7, 18.5), (w - 7, h - 7), (7, h - 7), (7, 18.5)], P['brass-dark'], 0.95)
    for x in (12, w - 12):
        rivet(cv, x, h - 12, 1.8)
    return cv.image()


def clock_dial(seed):
    import math
    w = h = 64
    cv = Canvas(w, h)
    c = 32
    cv.paint(ellipse_mask(cv.W, cv.H, [(2, 3, 63, 64)], blur=3), np.zeros(3), 0.5)
    ring = ellipse_mask(cv.W, cv.H, [(1, 1, 63, 63)])
    cv.paint(ring, brass_field(cv, seed))
    bevel(cv, ring, 1.0, 0.45, -0.5)
    face = ellipse_mask(cv.W, cv.H, [(6, 6, 58, 58)])
    cv.paint(face, steel(cv, hexrgb('#14202c'), seed + 1, 0.02, 0.2))
    drop_inner_shadow(cv, face, 2.0, -0.55, 2.0)
    # Compass rose: four long points and four short ones, half lit, half shaded.
    for i in range(8):
        a = math.radians(i * 45 - 90)
        L = 22 if i % 2 == 0 else 13
        wdt = 4.2 if i % 2 == 0 else 3.0
        tip = (c + math.cos(a) * L, c + math.sin(a) * L)
        left = (c + math.cos(a - math.pi / 2) * wdt, c + math.sin(a - math.pi / 2) * wdt)
        right = (c + math.cos(a + math.pi / 2) * wdt, c + math.sin(a + math.pi / 2) * wdt)
        col = P['brass-light'] if i % 2 == 0 else P['brass']
        cv.paint(poly_mask(cv.W, cv.H, [[(c, c), left, tip]]), col)
        cv.paint(poly_mask(cv.W, cv.H, [[(c, c), tip, right]]), col * 0.55)
    for r in (24.5,):
        cv.paint(np.clip(ellipse_mask(cv.W, cv.H, [(c - r, c - r, c + r, c + r)]) - ellipse_mask(cv.W, cv.H, [(c - r + 0.8, c - r + 0.8, c + r - 0.8, c + r - 0.8)]), 0, 1), P['brass-dark'], 0.9)
    rivet(cv, c, c, 2.2, P['brass-dark'])
    # Glass: a soft highlight in the top left.
    glare = ellipse_mask(cv.W, cv.H, [(12, 9, 40, 28)], blur=8)
    cv.shade(glare * face, 0.22)
    return cv.image()


def general_card(state, seed):
    w, h = 72, 100
    cv = Canvas(w, h)
    outer = chamfer(0, 0, w, h, 4)
    mo = poly_mask(cv.W, cv.H, [outer])
    cv.paint(mo, steel(cv, P['steel-raised'] * (1.15 if state == 'selected' else 1.0), seed, 0.05, 0.12))
    bevel(cv, mo, 1.0, 0.4, -0.55)
    rim = P['brass-light'] if state == 'selected' else P['brass-dark']
    hairline(cv, outer, chamfer(1.5, 1.5, w - 1.5, h - 1.5, 3.4), rim, 0.95)
    well(cv, 8, 6, 64, 70, 2, P['brass-dark'] * 0.9)
    plate = chamfer(10, 76, 62, 94, 3)
    mp = poly_mask(cv.W, cv.H, [plate])
    cv.paint(mp, steel(cv, P['steel-dark'], seed + 1, 0.02, 0.03))
    drop_inner_shadow(cv, mp, 1.2, -0.45, 1.0)
    hairline(cv, chamfer(9, 75, 63, 95, 3.4), plate, P['brass-dark'] * 0.9, 0.9)
    if state == 'add':
        for box in ([(34.5, 26), (37.5, 26), (37.5, 50), (34.5, 50)], [(24, 36.5), (48, 36.5), (48, 39.5), (24, 39.5)]):
            cv.paint(poly_mask(cv.W, cv.H, [box]), P['brass-dark'] * 1.1, 0.9)
    if state == 'selected':
        glow = np.clip(mo - poly_mask(cv.W, cv.H, [chamfer(4, 4, w - 4, h - 4, 3)], blur=6), 0, 1)
        cv.shade(glow, 0.25)
    return cv.image()


def army_strip(seed):
    w, h = 512, 112
    cv = Canvas(w, h)
    body = [(28, 0), (w - 28, 0), (w, 28), (w, h), (0, h), (0, 28)]
    mb = poly_mask(cv.W, cv.H, [body])
    cv.paint(mb, steel(cv, P['steel'] * 1.05, seed, 0.05, 0.1))
    cv.a = np.where(mb > 0.5, np.minimum(cv.a, 0.94), cv.a)
    bevel(cv, mb, 1.2, 0.35, -0.4)
    top = [(28, 0), (w - 28, 0), (w, 28), (w - 2, 28), (w - 28.8, 2), (28.8, 2), (2, 28), (0, 28)]
    cv.paint(poly_mask(cv.W, cv.H, [top]), brass_field(cv, seed + 1), 0.95)
    inner = [(30, 8), (w - 30, 8), (w - 8, 30), (w - 8, h), (8, h), (8, 30)]
    mi = poly_mask(cv.W, cv.H, [inner])
    cv.paint(mi, steel(cv, P['steel-dark'] * 0.9, seed + 2, 0.02, 0.05))
    drop_inner_shadow(cv, mi, 2.0, -0.5, 2.0)
    for x in (16, w - 16):
        rivet(cv, x, 44, 2.0)
        rivet(cv, x, h - 14, 2.0)
    return cv.image()


def counter_plate(selected, seed):
    w, h = 44, 18
    cv = Canvas(w, h)
    outer = chamfer(0, 0, w, h, 1.5)
    mo = poly_mask(cv.W, cv.H, [outer])
    cv.paint(mo, P['steel-dark'] * 0.5)
    inner = chamfer(1, 1, w - 1, h - 1, 1)
    mi = poly_mask(cv.W, cv.H, [inner])
    cv.paint(mi, steel(cv, hexrgb('#c8ccd0'), seed, 0.02, 0.12))
    bevel(cv, mi, 0.8, 0.3, -0.3)
    if selected:
        hairline(cv, outer, chamfer(1.6, 1.6, w - 1.6, h - 1.6, 1), np.ones(3), 1.0)
    return cv.image()


def sym(kind):
    """White military map symbols, drawn with Pillow strokes at 4x."""
    w, h = 24, 14
    img = Image.new('L', (w * S, h * S), 0)
    d = ImageDraw.Draw(img)
    lw = int(1.4 * S)
    x0, y0, x1, y1 = 1.5 * S, 1.5 * S, (w - 1.5) * S, (h - 1.5) * S
    d.rectangle([x0, y0, x1, y1], outline=255, width=lw)
    def line(a, b):
        d.line([a, b], fill=255, width=lw)
    if kind in ('infantry', 'motorised', 'marine', 'mountain-infantry'):
        line((x0, y0), (x1, y1))
        line((x1, y0), (x0, y1))
    if kind == 'cavalry':
        line((x0, y1), (x1, y0))
    if kind == 'mountain-infantry':
        cx = (x0 + x1) / 2
        d.polygon([(cx - 3 * S, y1), (cx, y1 - 3.5 * S), (cx + 3 * S, y1)], fill=255)
    if kind == 'motorised':
        cx = (x0 + x1) / 2
        d.ellipse([cx - 1.6 * S, y1 - 3.4 * S, cx + 1.6 * S, y1 - 0.2 * S], fill=255)
        line(((x0 + x1) / 2, y0), ((x0 + x1) / 2, y1))
    if kind == 'armour':
        d.rounded_rectangle([x0 + 3.5 * S, y0 + 2.5 * S, x1 - 3.5 * S, y1 - 2.5 * S], radius=2.5 * S, outline=255, width=lw)
    if kind == 'engineers':
        bx0, bx1, by = x0 + 4 * S, x1 - 4 * S, (y0 + y1) / 2 + 2 * S
        d.line([(bx0, by), (bx0, by - 4 * S), (bx1, by - 4 * S), (bx1, by)], fill=255, width=lw)
        line(((x0 + x1) / 2, by - 4 * S), ((x0 + x1) / 2, by))
    if kind == 'marine':
        cx = (x0 + x1) / 2
        d.arc([cx - 3 * S, y1 - 5 * S, cx + 3 * S, y1 - 0.5 * S], 20, 160, fill=255, width=lw)
    a = img.resize((w, h), Image.LANCZOS)
    out = Image.new('RGBA', (w, h), (255, 255, 255, 0))
    out.putalpha(a)
    return out


def build(out):
    os.makedirs(out, exist_ok=True)
    made = {}
    made['ui-window'] = frame(192, 192, 16, 10, 11, ornate=True)
    made['ui-panel'] = frame(128, 128, 10, 6, 12, ornate=False)
    made['ui-panel-header'] = panel_header(13)
    made['ui-inset'] = inset(14)
    made['ui-tooltip'] = tooltip(15)
    made['ui-topbar'] = topbar(16)
    made['ui-nation-plate'] = nation_plate(17)
    made['ui-divider'] = divider(18)
    made['ui-heading-mark'] = heading_mark()
    for st in ('normal', 'hover', 'pressed', 'disabled'):
        made[f'ui-button-{st}'] = button(96, 36, st, 'plain', 20)
    for st in ('normal', 'hover', 'pressed'):
        made[f'ui-button-primary-{st}'] = button(96, 36, st, 'primary', 21)
    for st in ('normal', 'hover'):
        made[f'ui-button-danger-{st}'] = button(96, 36, st, 'danger', 22)
    for st in ('normal', 'hover', 'active'):
        made[f'ui-tab-{st}'] = tab(96, 32, st, 23)
    for st in ('normal', 'hover', 'active'):
        made[f'ui-iconbutton-{st}'] = icon_plate(st, 24)
    for st in ('off', 'on', 'active'):
        made[f'ui-pip-{st}'] = pip(st, 25)
    for st in ('normal', 'hover'):
        made[f'ui-close-{st}'] = close_btn(st, 26)
    cv, _ = groove(16, 64, True, 27)
    made['ui-scroll-track'] = cv.image()
    made['ui-scroll-thumb'] = scroll_thumb(28)
    cv, _ = groove(128, 14, False, 29)
    made['ui-bar-track'] = cv.image()
    made['ui-bar-fill'] = bar_fill(30)
    made['ui-field'] = field(31)
    made['ui-select-arrow'] = select_arrow()
    made['ui-check-off'] = check(False)
    made['ui-check-on'] = check(True)
    made['ui-map-corner'] = map_corner(32)
    made['ui-logo'] = logo(33)
    for st in ('normal', 'hover'):
        made[f'ui-menu-button-{st}'] = menu_button(st, 34)
    made['ui-portrait-frame'] = frame(128, 160, 9, 5, 35, ornate=False, centre=P['steel-dark'], centre_alpha=0.0)
    for st in ('normal', 'hover', 'empty'):
        made[f'ui-slot-{st}'] = slot(st, 36)
    made['ui-section-bar'] = section_bar(37)
    made['ui-resource-cell'] = resource_cell(38)
    made['ui-clock-plate'] = clock_plate(39)
    made['ui-clock-dial'] = clock_dial(40)
    for st in ('normal', 'selected', 'add'):
        made[f'ui-general-card-{st}'] = general_card(st, 41)
    made['ui-army-strip'] = army_strip(42)
    made['ui-counter-plate'] = counter_plate(False, 43)
    made['ui-counter-plate-selected'] = counter_plate(True, 43)
    for k in ('infantry', 'mountain-infantry', 'cavalry', 'motorised', 'armour', 'engineers', 'marine'):
        made[f'ui-sym-{k}'] = sym(k)
    made['ui-minimap-frame'] = frame(256, 160, 12, 7, 44, ornate=True, centre_alpha=0.0)
    for f in SPEC['frames']:
        img = made[f['file']]
        assert img.size == (f['w'], f['h']), (f['file'], img.size)
        img.save(os.path.join(out, f['file'] + '.png'))
    return made


if __name__ == '__main__':
    out = sys.argv[1] if len(sys.argv) > 1 else os.path.join(HERE, 'out-ui')
    build(out)
    print('wrote', len(SPEC['frames']), 'pieces to', out)
