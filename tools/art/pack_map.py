#!/usr/bin/env python3
"""Packs pictures the first load needs into smaller files that look, or read, the same.

  python3 tools/art/pack_map.py

- public/map/provinces.png and seas.png (made by tools/build-map.mjs) to lossless WebP: every pixel is the
  same number, which this script checks. Run it after build-map.mjs; tests/first-load.test.ts fails when the
  WebP was made from another PNG (the PNGs' fingerprints are kept in data/map/packed.json).
- The logo of each interface skin (public/art/ui/<skin>/ui-logo.png) to high-quality WebP.
Needs Pillow and numpy.
"""
import hashlib
import json
import os

import numpy as np
from PIL import Image

ROOT = os.path.join(os.path.dirname(os.path.abspath(__file__)), '..', '..')
Image.MAX_IMAGE_PIXELS = None
made = {}

for name in ('provinces', 'seas'):
    path = os.path.join(ROOT, 'public', 'map', name)
    image = Image.open(path + '.png')
    image.save(path + '.webp', 'WEBP', lossless=True, quality=100, method=6, exact=True)
    back = np.asarray(Image.open(path + '.webp').convert('RGB'))
    if not np.array_equal(back, np.asarray(image.convert('RGB'))):
        raise SystemExit(f'{name}.webp does not read back as {name}.png')
    made[f'map/{name}.png'] = hashlib.sha256(open(path + '.png', 'rb').read()).hexdigest()

skins = os.path.join(ROOT, 'public', 'art', 'ui')
for skin in sorted(os.listdir(skins)):
    path = os.path.join(skins, skin, 'ui-logo')
    if os.path.exists(path + '.png'):
        Image.open(path + '.png').save(path + '.webp', 'WEBP', quality=93, alpha_quality=100, method=6)
        made[f'art/ui/{skin}/ui-logo.png'] = hashlib.sha256(open(path + '.png', 'rb').read()).hexdigest()

with open(os.path.join(ROOT, 'data', 'map', 'packed.json'), 'w') as out:
    json.dump(made, out, indent=1)
    out.write('\n')
