#!/usr/bin/env python3
"""Contact sheet for an interface skin pack, and side-by-side comparison of two packs.

Each piece is shown at 2x with its name, and every 9-slice piece is also shown stretched
to a larger size the way the game will stretch it, so a bad slice shows at once.

Usage:
  python3 tools/art/ui_sheet.py sheet PACK_DIR OUT.png [TITLE]
  python3 tools/art/ui_sheet.py compare LEFT_DIR RIGHT_DIR OUT_PREFIX LEFT_NAME RIGHT_NAME
"""
import json
import os
import sys

from PIL import Image, ImageDraw, ImageFont

HERE = os.path.dirname(os.path.abspath(__file__))
SPEC = json.load(open(os.path.join(HERE, 'ui-spec.json')))
BG = (52, 56, 60)
DARK = (27, 32, 38)
INK = (227, 225, 217)


def font(size, bold=False):
    import subprocess
    f = subprocess.run(['fc-match', '-f', '%{file}', 'Inter:style=' + ('SemiBold' if bold else 'Regular')], capture_output=True, text=True).stdout
    return ImageFont.truetype(f, size)


def nine(img, w, h, sl):
    """Stretch img to w x h keeping the 9-slice margins (top, right, bottom, left)."""
    t, r, b, l = sl
    W, H = img.size
    out = Image.new('RGBA', (w, h), (0, 0, 0, 0))
    xs = [(0, l, 0, l), (l, W - r, l, w - r), (W - r, W, w - r, w)]
    ys = [(0, t, 0, t), (t, H - b, t, h - b), (H - b, H, h - b, h)]
    for sx0, sx1, dx0, dx1 in xs:
        for sy0, sy1, dy0, dy1 in ys:
            if sx1 <= sx0 or sy1 <= sy0 or dx1 <= dx0 or dy1 <= dy0:
                continue
            part = img.crop((sx0, sy0, sx1, sy1)).resize((dx1 - dx0, dy1 - dy0), Image.LANCZOS)
            out.alpha_composite(part, (dx0, dy0))
    return out


def stretched_size(f):
    w, h = f['w'], f['h']
    t, r, b, l = f['slice']
    sw = w * 2 if r + l > 0 or w < 100 else w
    sh = h * 2 if t + b > 0 else h
    if f['file'] in ('ui-topbar',):
        return 900, h
    if f['file'] in ('ui-divider', 'ui-bar-track', 'ui-bar-fill'):
        return 380 if w > 200 else 300, h
    if f['file'] in ('ui-panel-header', 'ui-nation-plate') or f['file'].startswith('ui-menu-button'):
        return (380 if w < 300 else 600), h
    if f['file'] == 'ui-scroll-track' or f['file'] == 'ui-scroll-thumb':
        return w, 160
    if f['file'].startswith('ui-button') or f['file'].startswith('ui-tab'):
        return 180, h
    if f['file'] == 'ui-window':
        return 420, 300
    if f['file'] == 'ui-panel':
        return 300, 360
    return sw, sh


def load(pack, name):
    p = os.path.join(pack, name + '.png')
    if not os.path.exists(p):
        return None
    return Image.open(p).convert('RGBA')


def tile(pack, f, title_font, scale=2):
    """One cell: the piece at 2x, and stretched if it is a 9-slice piece."""
    img = load(pack, f['file'])
    label = f['file']
    if img is None:
        cell = Image.new('RGBA', (200, 80), BG + (255,))
        ImageDraw.Draw(cell).text((8, 30), label + ' (missing)', font=title_font, fill=(224, 138, 122))
        return cell
    big = img.resize((img.width * scale, img.height * scale), Image.NEAREST if img.width <= 32 else Image.LANCZOS)
    if f['file'] == 'ui-logo':
        big = img.resize((600, 150), Image.LANCZOS)
    parts = [big]
    if f.get('slice'):
        sw, sh = stretched_size(f)
        parts.append(nine(img, sw, sh, f['slice']))
    pad = 10
    w = sum(p.width for p in parts) + pad * (len(parts) + 1)
    h = max(p.height for p in parts) + 34
    cell = Image.new('RGBA', (max(w, 160), h), BG + (255,))
    x = pad
    for p in parts:
        cell.alpha_composite(p, (x, 6))
        x += p.width + pad
    ImageDraw.Draw(cell).text((pad, h - 24), label + (f"   9-slice {f['slice']}" if f.get('slice') else ''), font=title_font, fill=INK)
    return cell


def pack_sheet(pack, title, width=1900):
    tf = font(15)
    cells = [tile(pack, f, tf) for f in SPEC['frames']]
    icons = icon_strip(pack, width)
    rows, row, rw = [], [], 0
    for c in cells:
        if rw + c.width > width and row:
            rows.append(row)
            row, rw = [], 0
        row.append(c)
        rw += c.width + 8
    if row:
        rows.append(row)
    H = 70 + sum(max(c.height for c in r) + 8 for r in rows) + (icons.height + 10 if icons else 0)
    sheet = Image.new('RGBA', (width, H), BG + (255,))
    d = ImageDraw.Draw(sheet)
    d.text((14, 16), title, font=font(30, True), fill=INK)
    y = 70
    for r in rows:
        x = 10
        for c in r:
            sheet.alpha_composite(c, (x, y))
            x += c.width + 8
        y += max(c.height for c in r) + 8
    if icons:
        sheet.alpha_composite(icons, (0, y))
    return sheet


def icon_strip(pack, width):
    names = [n for n, _ in SPEC['icons']['list']]
    plate = load(pack, 'ui-iconbutton-normal')
    imgs = [(n, load(pack, n)) for n in names]
    if not any(i for _, i in imgs):
        return None
    tf = font(12)
    cw, ch = 92, 104
    per = max(1, (width - 20) // cw)
    rows = (len(imgs) + per - 1) // per
    strip = Image.new('RGBA', (width, rows * ch + 10), DARK + (255,))
    d = ImageDraw.Draw(strip)
    for i, (n, im) in enumerate(imgs):
        x = 10 + (i % per) * cw
        y = 10 + (i // per) * ch
        if plate is not None:
            strip.alpha_composite(plate.resize((64, 64), Image.LANCZOS), (x + 14, y))
        if im is not None:
            strip.alpha_composite(im.resize((36, 36), Image.LANCZOS), (x + 28, y + 14))
        else:
            d.text((x + 20, y + 24), 'missing', font=tf, fill=(224, 138, 122))
        d.text((x + 2, y + 70), n.replace('icon-', '').replace('mode-', 'map: ')[:16], font=tf, fill=INK)
    return strip


def compare(left, right, prefix, lname, rname):
    """One sheet per category: left pack above, right pack below, same pieces."""
    cats = {
        'frames': ['ui-window', 'ui-panel', 'ui-panel-header', 'ui-inset', 'ui-tooltip', 'ui-topbar', 'ui-nation-plate', 'ui-divider', 'ui-heading-mark', 'ui-map-corner'],
        'buttons': [f['file'] for f in SPEC['frames'] if f['file'].startswith(('ui-button', 'ui-tab', 'ui-iconbutton', 'ui-close'))],
        'controls': ['ui-pip-off', 'ui-pip-on', 'ui-pip-active', 'ui-scroll-track', 'ui-scroll-thumb', 'ui-bar-track', 'ui-bar-fill', 'ui-field', 'ui-select-arrow', 'ui-check-off', 'ui-check-on'],
        'menu': ['ui-logo', 'ui-menu-button-normal', 'ui-menu-button-hover'],
    }
    byname = {f['file']: f for f in SPEC['frames']}
    tf = font(15)
    out = []
    for cat, names in cats.items():
        halves = []
        for pack, name in ((left, lname), (right, rname)):
            cells = [tile(pack, byname[n], tf) for n in names]
            width = 1900
            rows, row, rw = [], [], 0
            for c in cells:
                if rw + c.width > width and row:
                    rows.append(row); row, rw = [], 0
                row.append(c); rw += c.width + 8
            if row:
                rows.append(row)
            H = 54 + sum(max(c.height for c in r) + 8 for r in rows)
            half = Image.new('RGBA', (width, H), BG + (255,))
            ImageDraw.Draw(half).text((14, 12), name, font=font(26, True), fill=INK)
            y = 54
            for r in rows:
                x = 10
                for c in r:
                    half.alpha_composite(c, (x, y)); x += c.width + 8
                y += max(c.height for c in r) + 8
            halves.append(half)
        sheet = Image.new('RGBA', (1900, sum(h.height for h in halves) + 6), (20, 20, 20, 255))
        sheet.alpha_composite(halves[0], (0, 0))
        sheet.alpha_composite(halves[1], (0, halves[0].height + 6))
        p = f'{prefix}-{cat}.png'
        sheet.convert('RGB').save(p)
        out.append(p)
    # Icons.
    ic = [icon_strip(left, 1900), icon_strip(right, 1900)]
    if all(ic):
        tfb = font(26, True)
        H = sum(i.height + 50 for i in ic)
        sheet = Image.new('RGBA', (1900, H), BG + (255,))
        y = 0
        for name, i in zip((lname, rname), ic):
            ImageDraw.Draw(sheet).text((14, y + 10), name, font=tfb, fill=INK)
            sheet.alpha_composite(i, (0, y + 50))
            y += i.height + 50
        p = f'{prefix}-icons.png'
        sheet.convert('RGB').save(p)
        out.append(p)
    return out


if __name__ == '__main__':
    cmd = sys.argv[1]
    if cmd == 'sheet':
        pack_sheet(sys.argv[2], sys.argv[4] if len(sys.argv) > 4 else 'FrontWar interface pack').convert('RGB').save(sys.argv[3])
    elif cmd == 'compare':
        print('\n'.join(compare(*sys.argv[2:7])))
