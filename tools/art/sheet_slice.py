#!/usr/bin/env python3
"""Cut art brief 3's sheets into the game's pictures.

The brief (docs/art-brief-3.md) lists every sheet and, cell by cell, the ID of the picture in it.
Each sheet is one image: icon sheets are a 4 x 4 grid of square cells on paper, scene sheets a 2 x 2
grid of 16:9 scenes, portrait sheets a 4 x 2 grid of 4:5 faces on dark green. This tool cuts every
cell, takes the paper off icons (the ink outline stays), scales it to the size the game already uses
for that kind of picture and writes WebP into the folder its ID prefix belongs to (FAMILIES below).
Empty cells are skipped with a warning. It then rewrites public/art/brief3.json, the list of
pictures that exist, which the interface reads so a picture that has not been made never 404s.

Usage:
  python3 tools/art/sheet_slice.py SOURCE [SOURCE ...]      zips or folders holding sheet-*.png
      --only L,K-01     only these sets or sheets      --dry-run   say what would be written, write nothing
      --brief PATH      another brief                  --out DIR   another public folder (default: public/)
  python3 tools/art/sheet_slice.py --manifest-only          just rewrite brief3.json from what is on disk
  python3 tools/art/sheet_slice.py --selftest               cut a made-up sheet of each kind and check the results
"""
import argparse
import io
import json
import os
import re
import sys
import tempfile
import zipfile

import numpy as np
from PIL import Image

HERE = os.path.dirname(os.path.abspath(__file__))
ROOT = os.path.dirname(os.path.dirname(HERE))
DEFAULT_BRIEF = os.path.join(ROOT, 'docs', 'art-brief-3.md')
DEFAULT_OUT = os.path.join(ROOT, 'public')
EXT = ('.png', '.webp', '.jpg', '.jpeg')

# Sheet grids: columns, rows, and the shape of one cell (width / height).
GRIDS = {'icon': (4, 4, 1.0), 'scene': (2, 2, 16 / 9), 'portrait': (4, 2, 0.8)}

# By ID prefix (longest first): folder under public/, picture size, how to treat the cell.
#   icon     paper keyed out, trimmed, fitted into a square (or a wider canvas) with a margin
#   scene    painted picture, scaled to cover exactly
#   banner   painted picture, centre-cropped to a wide strip
#   portrait head and shoulders on card, centre-cropped to 4:5
FAMILIES = {
    'tech-': ('art/tech', (128, 128), 'icon'),
    'goal-': ('art/agenda', (128, 128), 'icon'),
    'cond-': ('art/conditions', (96, 96), 'icon'),
    'decision-': ('art/decisions', (128, 128), 'icon'),
    'law-': ('art/icons', (128, 128), 'icon'),
    'advisor-': ('art/icons', (128, 128), 'icon'),
    'trait-': ('art/icons', (128, 128), 'icon'),
    'mission-': ('art/icons', (128, 128), 'icon'),
    'airmission-': ('art/icons', (128, 128), 'icon'),
    'weather-': ('art/icons', (128, 128), 'icon'),
    'mapmode-': ('art/icons', (128, 128), 'icon'),
    'ideology-': ('art/icons', (128, 128), 'icon'),
    'unit-': ('art/units', (512, 320), 'icon'),  # the same canvas as the battalion pictures already there
    'event-': ('art/events', (1024, 576), 'scene'),
    'banner-': ('art/banners', (1500, 500), 'banner'),
    'end-': ('art/screens', (1280, 720), 'scene'),
    'loading-': ('art/screens', (1920, 1080), 'scene'),
    'politician-': ('portraits/generic', (200, 250), 'portrait'),
    'general-': ('portraits/generic', (200, 250), 'portrait'),
    'admiral-': ('portraits/generic', (200, 250), 'portrait'),
    'air-': ('portraits/generic', (200, 250), 'portrait'),
}
PREFIXES = sorted(FAMILIES, key=len, reverse=True)

PAPER = (233, 223, 199)  # #E9DFC7, the icon sheets' background
SHEET_RE = re.compile(r'^##\s+Sheet\s+([A-Z])-(\d+)\s+\(`([^`]+)`,\s*(icon|scene|portrait) sheet rules\)')
CELL_RE = re.compile(r'^(\d+)\.\s+\*\*(.+?)\*\*\s+\[([A-Za-z0-9_-]+)\]')


def family(pid):
    for p in PREFIXES:
        if pid.startswith(p):
            return FAMILIES[p]
    raise ValueError(f'no folder for picture ID {pid}')


def target_path(out, pid):
    return os.path.join(out, family(pid)[0], pid + '.webp')


def parse_brief(path):
    """Sheets in the brief: {name: {'set', 'kind', 'cells': {number: id}}}, in the brief's order."""
    sheets = {}
    current = None
    for line in open(path, encoding='utf8'):
        m = SHEET_RE.match(line)
        if m:
            name = m.group(3).rsplit('.', 1)[0].lower()
            current = sheets[name] = {'set': m.group(1), 'num': int(m.group(2)), 'kind': m.group(4), 'cells': {}}
            continue
        if line.startswith('#'):
            current = None
            continue
        m = CELL_RE.match(line)
        if m and current is not None:
            current['cells'][int(m.group(1))] = m.group(3)
    return sheets


def all_ids(sheets):
    return [pid for s in sheets.values() for _, pid in sorted(s['cells'].items())]


def gather(sources):
    """Every picture file in the zips and folders by lowercase base name, as a function that opens it."""
    found = {}
    for src in sources:
        if os.path.isfile(src) and zipfile.is_zipfile(src):
            z = zipfile.ZipFile(src)
            for n in z.namelist():
                base, ext = os.path.splitext(os.path.basename(n))
                if ext.lower() in EXT and not n.startswith('__MACOSX'):
                    found.setdefault(base.lower(), lambda n=n, z=z: Image.open(io.BytesIO(z.read(n))))
        else:
            for root, _, files in os.walk(src):
                for f in sorted(files):
                    base, ext = os.path.splitext(f)
                    if ext.lower() in EXT:
                        found.setdefault(base.lower(), lambda p=os.path.join(root, f): Image.open(p))
    return found


def cut_cells(img, kind):
    """The sheet cut into its grid by equal division, row by row; each is a PIL image.

    A small inset keeps the neighbours' gutter and any drawn edge out of the cell."""
    cols, rows, _ = GRIDS[kind]
    w, h = img.size
    cw, ch = w / cols, h / rows
    inset = 0.012 if kind != 'icon' else 0.01
    out = []
    for r in range(rows):
        for c in range(cols):
            box = (round(c * cw + cw * inset), round(r * ch + ch * inset), round((c + 1) * cw - cw * inset), round((r + 1) * ch - ch * inset))
            out.append(img.crop(box))
    return out


def border_connected(mask):
    """Which True pixels of mask can be reached from the picture's edge through True pixels."""
    reach = np.zeros_like(mask)
    reach[0, :], reach[-1, :], reach[:, 0], reach[:, -1] = mask[0, :], mask[-1, :], mask[:, 0], mask[:, -1]
    while True:
        grown = reach.copy()
        grown[1:, :] |= reach[:-1, :]
        grown[:-1, :] |= reach[1:, :]
        grown[:, 1:] |= reach[:, :-1]
        grown[:, :-1] |= reach[:, 1:]
        grown &= mask
        if (grown == reach).all():
            return reach
        reach = grown


def key_paper(cell, near=16.0, far=46.0):
    """Give an icon cell an alpha channel: paper that touches the cell's edge goes, softly; ink and anything inside stays."""
    rgb = np.asarray(cell.convert('RGB')).astype(np.float32)
    edge = np.concatenate([rgb[:3, :].reshape(-1, 3), rgb[-3:, :].reshape(-1, 3), rgb[:, :3].reshape(-1, 3), rgb[:, -3:].reshape(-1, 3)])
    bg = np.median(edge, axis=0)  # this sheet's own paper (the drawn paper is never exactly #E9DFC7)
    dist = np.sqrt(((rgb - bg) ** 2).sum(-1))
    reach = border_connected(dist < far)
    alpha = np.ones(dist.shape, np.float32)
    alpha[reach] = np.clip((dist[reach] - near) / (far - near), 0, 1)
    out = np.dstack([rgb, alpha * 255]).astype(np.uint8)
    return Image.fromarray(out, 'RGBA'), float((alpha > 0.5).mean())


def fit_icon(img, size, margin=0.06):
    """Trim to the picture, then centre it on a transparent canvas with a margin."""
    bbox = img.getchannel('A').point(lambda v: 255 if v > 24 else 0).getbbox()
    if bbox:
        img = img.crop(bbox)
    cw, ch = size
    room = min(cw, ch) * (1 - 2 * margin)
    s = room / max(img.width, img.height)
    img = img.resize((max(1, round(img.width * s)), max(1, round(img.height * s))), Image.LANCZOS)
    out = Image.new('RGBA', size, (0, 0, 0, 0))
    out.alpha_composite(img, ((cw - img.width) // 2, (ch - img.height) // 2))
    return out


def trim_gutter(img, threshold=14.0):
    """Cut off rows and columns at the edge that are still the sheet's paper (the gutters around a scene)."""
    rgb = np.asarray(img.convert('RGB')).astype(np.float32)
    bg = np.median(np.concatenate([rgb[0, :].reshape(-1, 3), rgb[-1, :].reshape(-1, 3), rgb[:, 0].reshape(-1, 3), rgb[:, -1].reshape(-1, 3)]), axis=0)
    if np.abs(bg - PAPER).max() > 40:
        return img  # the edge is painted, not paper
    paper = np.sqrt(((rgb - bg) ** 2).sum(-1)) < threshold
    rows = np.where(paper.mean(axis=1) < 0.9)[0]
    cols = np.where(paper.mean(axis=0) < 0.9)[0]
    if len(rows) == 0 or len(cols) == 0:
        return img
    return img.crop((int(cols[0]), int(rows[0]), int(cols[-1]) + 1, int(rows[-1]) + 1))


def cover(img, size):
    """Scale and centre-crop to exactly size."""
    tw, th = size
    s = max(tw / img.width, th / img.height)
    img = img.resize((max(tw, round(img.width * s)), max(th, round(img.height * s))), Image.LANCZOS)
    x, y = (img.width - tw) // 2, (img.height - th) // 2
    return img.crop((x, y, x + tw, y + th))


def is_blank(cell):
    """A cell the artist left empty: one flat colour all over."""
    return float(np.asarray(cell.convert('RGB')).astype(np.float32).std(axis=(0, 1)).max()) < 5.0


def make_picture(cell, pid):
    """The finished picture for one cell, as (image, save options), or None when the cell is empty."""
    folder, size, how = family(pid)
    if is_blank(cell):
        return None
    if how == 'icon':
        keyed, cover_share = key_paper(cell)
        if cover_share < 0.015:
            return None
        return fit_icon(keyed, size), {'lossless': True, 'quality': 100, 'method': 6}
    cell = trim_gutter(cell.convert('RGB')) if how != 'portrait' else cell.convert('RGB')
    return cover(cell, size), {'quality': 90, 'method': 6}


def write_manifest(out, ids):
    """public/art/brief3.json: for every picture of the brief that exists, where it is (relative to public/)."""
    files = {}
    for pid in sorted(set(ids)):
        if os.path.isfile(target_path(out, pid)):
            files[pid] = os.path.relpath(target_path(out, pid), out).replace(os.sep, '/')
    path = os.path.join(out, 'art', 'brief3.json')
    os.makedirs(os.path.dirname(path), exist_ok=True)
    with open(path, 'w', encoding='utf8') as f:
        json.dump({'note': 'Written by tools/art/sheet_slice.py: the art brief 3 pictures that exist. Do not edit by hand.', 'files': files}, f, indent=1)
        f.write('\n')
    return len(files)


def wanted(name, sheet, only):
    if not only:
        return True
    return any(o == sheet['set'] or o == f"{sheet['set']}-{sheet['num']:02d}" for o in only)


def run(sources, brief, out, only=None, dry=False):
    sheets = parse_brief(brief)
    found = gather(sources)
    written, skipped, problems = [], [], []
    for name, sheet in sheets.items():
        if not wanted(name, sheet, only):
            continue
        if name not in found:
            problems.append(f'{name}: sheet not found')
            continue
        img = found[name]().convert('RGB')
        cols, rows, shape = GRIDS[sheet['kind']]
        if abs((img.width / cols) / (img.height / rows) - shape) > 0.35 * shape:
            problems.append(f'{name}: cells come out {img.width / cols:.0f}x{img.height / rows:.0f}, not the {sheet["kind"]} shape')
        cells = cut_cells(img, sheet['kind'])
        for number, pid in sorted(sheet['cells'].items()):
            made = make_picture(cells[number - 1], pid)
            if made is None:
                skipped.append(pid)
                problems.append(f'{name} cell {number} ({pid}): empty, skipped')
                continue
            picture, options = made
            path = target_path(out, pid)
            if not dry:
                os.makedirs(os.path.dirname(path), exist_ok=True)
                picture.save(path, 'WEBP', **options)
            written.append(pid)
    count = None if dry else write_manifest(out, all_ids(sheets))
    for p in problems:
        print('warning:', p)
    print(f'{"would write" if dry else "written"} {len(written)}, skipped {len(skipped)}' + ('' if count is None else f'; brief3.json lists {count}'))
    return written, skipped


def selftest():
    """Make one sheet of each kind, cut them and check the results."""
    brief = (
        '## Sheet L-01 (`sheet-l-01.png`, icon sheet rules)\n\n'
        + ''.join(f'{i}. **Icon {i}** [law-conscription-t{i}]\n' for i in range(1, 17))
        + '\n## Sheet M-01 (`sheet-m-01.png`, scene sheet rules)\n\n'
        + ''.join(f'{i}. **Scene {i}** [event-test_{i}]: text.\n' for i in range(1, 5))
        + '\n## Sheet P-01 (`sheet-p-01.png`, portrait sheet rules)\n\n'
        + ''.join(f'{i}. **Face {i}** [politician-{i + 40}]\n' for i in range(1, 9))
        + '\n## Sheet N-01 (`sheet-n-01.png`, scene sheet rules)\n\n'
        + ''.join(f'{i}. **Banner {i}** [banner-t{i}]\n' for i in range(1, 5))
    )
    with tempfile.TemporaryDirectory() as tmp:
        briefp, src, out = os.path.join(tmp, 'brief.md'), os.path.join(tmp, 'src'), os.path.join(tmp, 'public')
        os.makedirs(src)
        open(briefp, 'w', encoding='utf8').write(brief)
        rng = np.random.default_rng(1)
        # icons: paper with a dark ring (hollow, so the inside must stay opaque) and one empty cell
        sheet = np.zeros((1024, 1024, 3), np.uint8)
        sheet[:] = PAPER
        yy, xx = np.mgrid[0:256, 0:256]
        ring = ((xx - 128) ** 2 + (yy - 128) ** 2 < 90 ** 2) & ((xx - 128) ** 2 + (yy - 128) ** 2 > 70 ** 2)
        for n in range(15):
            r, c = divmod(n, 4)
            tile = sheet[r * 256:(r + 1) * 256, c * 256:(c + 1) * 256]
            tile[ring] = (43, 42, 38)
            tile[(xx - 128) ** 2 + (yy - 128) ** 2 <= 70 ** 2] = (95, 107, 58)
        sheet = (sheet.astype(np.int16) + rng.integers(-2, 3, sheet.shape)).clip(0, 255).astype(np.uint8)
        Image.fromarray(sheet).save(os.path.join(src, 'sheet-l-01.png'))
        # scenes: paper gutters around painted scenes
        scenes = np.zeros((900, 1600, 3), np.uint8)
        scenes[:] = PAPER
        for n in range(4):
            r, c = divmod(n, 2)
            x0, y0 = 20 + c * 790, 20 + r * 440
            scenes[y0:y0 + 420, x0:x0 + 770] = rng.integers(40, 200, (420, 770, 3))
        Image.fromarray(scenes).save(os.path.join(src, 'sheet-m-01.png'))
        Image.fromarray(scenes).save(os.path.join(src, 'sheet-n-01.png'))
        # portraits: dark green card, the last two cells empty
        green = np.zeros((1000, 1600, 3), np.uint8)
        green[:] = (30, 52, 40)
        for n in range(6):
            r, c = divmod(n, 4)
            green[r * 500 + 100:r * 500 + 400, c * 400 + 100:c * 400 + 300] = rng.integers(60, 220, (300, 200, 3))
        Image.fromarray(green).save(os.path.join(src, 'sheet-p-01.png'))
        zpath = os.path.join(tmp, 'sheets.zip')
        with zipfile.ZipFile(zpath, 'w') as z:
            for f in os.listdir(src):
                z.write(os.path.join(src, f), f)
        written, skipped = run([zpath], briefp, out)
        assert len(written) == 15 + 4 + 6 + 4, written
        assert sorted(skipped) == ['law-conscription-t16', 'politician-47', 'politician-48'], skipped
        icon = Image.open(os.path.join(out, 'art/icons/law-conscription-t1.webp'))
        assert icon.size == (128, 128) and icon.mode == 'RGBA', (icon.size, icon.mode)
        a = np.asarray(icon)[..., 3]
        assert a[0, 0] == 0 and a[64, 64] == 255, 'paper outside goes, the inside stays'
        assert Image.open(os.path.join(out, 'art/events/event-test_1.webp')).size == (1024, 576)
        assert Image.open(os.path.join(out, 'art/banners/banner-t1.webp')).size == (1500, 500)
        assert Image.open(os.path.join(out, 'portraits/generic/politician-41.webp')).size == (200, 250)
        manifest = json.load(open(os.path.join(out, 'art/brief3.json')))['files']
        assert manifest['event-test_1'] == 'art/events/event-test_1.webp' and 'politician-47' not in manifest, manifest
        dry_written, _ = run([zpath], briefp, os.path.join(tmp, 'nowhere'), dry=True)
        assert len(dry_written) == len(written) and not os.path.exists(os.path.join(tmp, 'nowhere'))
    print('selftest ok')


def main():
    ap = argparse.ArgumentParser(description=__doc__, formatter_class=argparse.RawDescriptionHelpFormatter)
    ap.add_argument('sources', nargs='*', help='zips or folders holding the sheet files')
    ap.add_argument('--brief', default=DEFAULT_BRIEF)
    ap.add_argument('--out', default=DEFAULT_OUT, help='the public folder to write into')
    ap.add_argument('--only', default='', help='comma list of sets (L) or sheets (L-03)')
    ap.add_argument('--dry-run', action='store_true')
    ap.add_argument('--manifest-only', action='store_true')
    ap.add_argument('--selftest', action='store_true')
    args = ap.parse_args()
    if args.selftest:
        return selftest()
    if args.manifest_only:
        print(f'brief3.json lists {write_manifest(args.out, all_ids(parse_brief(args.brief)))}')
        return
    if not args.sources:
        ap.error('give the zips or folders with the sheets')
    only = [o.strip().upper() for o in args.only.split(',') if o.strip()]
    run(args.sources, args.brief, args.out, only or None, args.dry_run)


if __name__ == '__main__':
    sys.exit(main())
