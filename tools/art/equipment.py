"""FrontWar equipment pictures: low-poly 3D models rendered to 512x320 transparent PNGs.

Run on this Linux box (Blender as a Python module):
    python3 equipment.py --out <folder> [--only light-tank,truck] [--quality draft]
Run with Blender itself (Windows or Linux):
    blender -b --factory-startup --python equipment.py -- --out <folder> --device auto --quality final

Options:
    --out <folder>      where the PNGs and _sheet.png go (default: ./equipment next to this script)
    --only a,b          render only these items (names without the eq- prefix)
    --device auto|cpu|cuda|optix|hip|oneapi   auto tries CUDA, OptiX, HIP, oneAPI, Metal, then CPU
    --quality draft|final   draft: 32 samples, 2x supersampling; final: 128 samples, 3x
    --threads N         CPU threads (0 = all; default 2)
    --sheet-only        only rebuild _sheet.png from the PNGs already in --out
"""
import argparse
import math
import os
import sys
import time

HERE = os.path.dirname(os.path.abspath(__file__))
if HERE not in sys.path:
    sys.path.insert(0, HERE)

import bpy  # noqa: E402
import equipment_lib as L  # noqa: E402
from equipment_lib import box, cyl, sphere, loft, ell, prism, plan, mirror_y, wheel, wing, track_loop, mat, tube_path, strap  # noqa: E402,F401

MODELS = {}


def model(name, **view):
    def deco(fn):
        MODELS[name] = (fn, view)
        return fn
    return deco


from equipment_models import register  # noqa: E402

register(model)

SHEET_ORDER = ['infantry-kit-1', 'infantry-kit-2', 'infantry-kit-3', 'artillery', 'truck',
               'light-tank', 'medium-tank', 'heavy-tank', 'fighter', 'close-support',
               'bomber', 'destroyer', 'cruiser', 'battleship', 'carrier', 'submarine']


def build_sheet(out):
    names = [n for n in SHEET_ORDER if os.path.exists(os.path.join(out, f'eq-{n}.png'))]
    cols = 4
    rows = (len(names) + cols - 1) // cols
    pad = 16
    size = (cols * (L.W + pad) + pad, rows * (L.H + pad) + pad)
    paper = (0xE9, 0xDF, 0xC7)
    try:
        from PIL import Image
    except ImportError:  # Blender's own Python has no Pillow
        import numpy as np
        sheet = np.ones((size[1], size[0], 4), dtype=np.float32)
        sheet[..., :3] = np.array(paper, dtype=np.float32) / 255
        for i, n in enumerate(names):
            im = L.load_rgba(os.path.join(out, f'eq-{n}.png'))
            x = pad + (i % cols) * (L.W + pad)
            y = pad + (i // cols) * (L.H + pad)
            h, w = im.shape[:2]
            al = im[..., 3:4]
            cell = sheet[y:y + h, x:x + w, :3]
            sheet[y:y + h, x:x + w, :3] = im[..., :3] * al + cell * (1 - al)
        L.save_rgba(sheet, os.path.join(out, '_sheet.png'))
        return
    sheet = Image.new('RGBA', size, paper + (255,))
    for i, n in enumerate(names):
        im = Image.open(os.path.join(out, f'eq-{n}.png')).convert('RGBA')
        x = pad + (i % cols) * (L.W + pad)
        y = pad + (i // cols) * (L.H + pad)
        sheet.alpha_composite(im, (x, y))
    sheet.convert('RGB').save(os.path.join(out, '_sheet.png'), optimize=True)


def main():
    argv = sys.argv[sys.argv.index('--') + 1:] if '--' in sys.argv else sys.argv[1:]
    ap = argparse.ArgumentParser()
    ap.add_argument('--out', default=os.path.join(HERE, 'equipment'))
    ap.add_argument('--only', default='')
    ap.add_argument('--device', default='cpu')
    ap.add_argument('--quality', default='draft', choices=['draft', 'final'])
    ap.add_argument('--threads', type=int, default=2)
    ap.add_argument('--raw', default='')
    ap.add_argument('--sheet-only', action='store_true')
    a = ap.parse_args(argv)
    out = os.path.abspath(a.out)
    os.makedirs(out, exist_ok=True)
    if a.sheet_only:
        build_sheet(out)
        return
    import tempfile
    raw = a.raw or os.path.join(tempfile.gettempdir(), 'frontwar-eq-raw')
    os.makedirs(raw, exist_ok=True)
    L.configure(a.quality, a.device, a.threads)
    names = [n.strip() for n in a.only.split(',') if n.strip()] or list(MODELS)
    total = time.time()
    for n in names:
        fn, view = MODELS[n]
        t = time.time()
        L.reset_scene()
        fn()
        if view.get('zscale'):
            L.stretch_z(view['zscale'])
        if view.get('ground'):
            L.ground_shadow()
        cam, _ = L.setup_camera(**{k: v for k, v in view.items() if k not in ('ground', 'zscale')})
        L.setup_lights(cam)
        L.render(os.path.join(raw, f'eq-{n}.png'), os.path.join(out, f'eq-{n}.png'))
        print(f'[equipment] {n}: {time.time() - t:.1f}s on {L.CFG.get("used")}', flush=True)
    build_sheet(out)
    print(f'[equipment] total {time.time() - total:.1f}s', flush=True)


main()
