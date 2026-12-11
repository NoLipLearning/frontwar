#!/usr/bin/env python3
"""Bring an outside interface pack (for example ChatGPT's zips) to the exact spec.

For every piece in tools/art/ui-spec.json it finds the matching file (any image type, any
letter case, anywhere in the folder or zip), removes a flat magenta or white background
if the picture has no transparency, trims empty margins, scales it to the exact size and
saves it as <name>.png. Frames are stretched to fill their canvas edge to edge; icons keep
their shape and are centred. It prints what was missing or fixed.

Usage:  python3 tools/art/ui_import.py SOURCE_DIR_OR_ZIP [MORE ...] OUT_DIR
"""
import io
import json
import os
import sys
import zipfile

import numpy as np
from PIL import Image

HERE = os.path.dirname(os.path.abspath(__file__))
SPEC = json.load(open(os.path.join(HERE, 'ui-spec.json')))
EXT = ('.png', '.webp', '.jpg', '.jpeg')


def gather(sources):
    found = {}
    for src in sources:
        if zipfile.is_zipfile(src):
            z = zipfile.ZipFile(src)
            for n in z.namelist():
                base, ext = os.path.splitext(os.path.basename(n))
                if ext.lower() in EXT and not n.startswith('__MACOSX'):
                    found.setdefault(base.lower(), lambda n=n, z=z: Image.open(io.BytesIO(z.read(n))))
        else:
            for root, _, files in os.walk(src):
                for f in files:
                    base, ext = os.path.splitext(f)
                    if ext.lower() in EXT:
                        found.setdefault(base.lower(), lambda p=os.path.join(root, f): Image.open(p))
    return found


def key_out(img):
    """Give a picture without real transparency an alpha channel by removing its flat background."""
    arr = np.asarray(img.convert('RGBA')).astype(np.float32)
    if (arr[..., 3] < 250).mean() > 0.01:
        return img.convert('RGBA'), False
    rgb = arr[..., :3]
    corners = np.concatenate([rgb[:4, :4].reshape(-1, 3), rgb[:4, -4:].reshape(-1, 3), rgb[-4:, :4].reshape(-1, 3), rgb[-4:, -4:].reshape(-1, 3)])
    bg = np.median(corners, axis=0)
    keys = np.array([[255, 0, 255], [255, 255, 255], [0, 255, 0]], np.float32)
    if np.abs(keys - bg).max(axis=1).min() > 40 or corners.std(axis=0).max() > 12:
        return img.convert('RGBA'), False  # no flat key colour: the picture is meant to be opaque
    dist = np.sqrt(((rgb - bg) ** 2).sum(-1))
    a = np.clip((dist - 30) / 40, 0, 1)
    if np.abs(bg - [255, 0, 255]).max() < 60:  # despill magenta fringes
        spill = np.minimum(rgb[..., 0], rgb[..., 2]) - rgb[..., 1]
        rgb = rgb.copy()
        fix = (spill > 20) & (a < 1)
        rgb[fix, 0] -= spill[fix] * 0.5
        rgb[fix, 2] -= spill[fix] * 0.5
    out = np.dstack([np.clip(rgb, 0, 255), a * 255]).astype(np.uint8)
    return Image.fromarray(out, 'RGBA'), True


def trim(img):
    bbox = img.getchannel('A').point(lambda v: 255 if v > 8 else 0).getbbox()
    return img.crop(bbox) if bbox else img


def fit_icon(img, size):
    img = trim(img)
    inner = int(size * 0.875)
    s = inner / max(img.width, img.height)
    img = img.resize((max(1, round(img.width * s)), max(1, round(img.height * s))), Image.LANCZOS)
    out = Image.new('RGBA', (size, size), (0, 0, 0, 0))
    out.alpha_composite(img, ((size - img.width) // 2, (size - img.height) // 2))
    return out


def main(args):
    *sources, out = args
    os.makedirs(out, exist_ok=True)
    found = gather(sources)
    missing, keyed, resized = [], [], []
    for f in SPEC['frames']:
        name = f['file']
        if name not in found:
            missing.append(name)
            continue
        img, k = key_out(found[name]())
        if k:
            keyed.append(name)
        if img.size != (f['w'], f['h']):
            img = trim(img)
            resized.append(f'{name} {img.size[0]}x{img.size[1]}')
            if name in ('ui-logo', 'ui-map-corner', 'ui-heading-mark', 'ui-select-arrow') or not f.get('slice') and name.startswith(('ui-iconbutton', 'ui-close', 'ui-check')):
                img = fit_icon(img, f['w']) if f['w'] == f['h'] else img.resize((f['w'], f['h']), Image.LANCZOS)
            else:
                img = img.resize((f['w'], f['h']), Image.LANCZOS)
        img.save(os.path.join(out, name + '.png'))
    size = SPEC['icons']['size']
    for name, _ in SPEC['icons']['list']:
        if name not in found:
            missing.append(name)
            continue
        img, k = key_out(found[name]())
        if k:
            keyed.append(name)
        if img.size != (size, size):
            resized.append(f'{name} {img.size[0]}x{img.size[1]}')
            img = fit_icon(img, size)
        img.save(os.path.join(out, name + '.png'))
    print(f'missing ({len(missing)}):', ', '.join(missing) or 'none')
    print(f'background removed ({len(keyed)}):', ', '.join(keyed) or 'none')
    print(f'resized ({len(resized)}):', ', '.join(resized) or 'none')


if __name__ == '__main__':
    main(sys.argv[1:])
