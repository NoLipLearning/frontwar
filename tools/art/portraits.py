"""Leader and general portraits: one crop, tone and frame for every photo.

Reads data/portraits/sources.csv and the photos in data/portraits/raw/, and writes
public/portraits/<slug>.png (200 x 250, framed) and public/portraits/small/<slug>.png (64 x 80)
plus public/portraits/index.json (person -> file, with the photo's licence and author for the credits).

    python3 tools/art/portraits.py [--sheet reports/portraits-sheet.png]

Needs numpy and Pillow; uses OpenCV's face finder when it is installed (pip install
"opencv-python-headless<5") to centre the crop on the face, else assumes a head-and-shoulders photo.
"""
import argparse
import csv
import json
import os
import re
import sys

import numpy as np
from PIL import Image, ImageDraw, ImageFilter, ImageOps

ROOT = os.path.abspath(os.path.join(os.path.dirname(__file__), '..', '..'))
SRC = os.path.join(ROOT, 'data', 'portraits')
OUT = os.path.join(ROOT, 'public', 'portraits')

W, H = 200, 250            # framed portrait
SW, SH = 64, 80            # small, for lists
INK = np.array([0x2B, 0x2A, 0x26], dtype=np.float32)
PAPER = np.array([0xE9, 0xDF, 0xC7], dtype=np.float32)
CARD = (0x2E, 0x3A, 0x30)  # dark green card
BRASS = (0xB8, 0x91, 0x3A)


def slug(name):
    s = name.lower()
    s = re.sub(r'[^a-z0-9]+', '-', s).strip('-')
    return s


def find_face(gray):
    """(x, y, w, h) of the largest face, or None."""
    try:
        import cv2
    except ImportError:
        return None
    if not hasattr(cv2, 'CascadeClassifier'):  # some OpenCV builds leave the face finder out
        return None
    casc = cv2.CascadeClassifier(os.path.join(cv2.data.haarcascades, 'haarcascade_frontalface_default.xml'))
    faces = casc.detectMultiScale(gray, scaleFactor=1.1, minNeighbors=5, minSize=(40, 40))
    if len(faces) == 0:
        prof = cv2.CascadeClassifier(os.path.join(cv2.data.haarcascades, 'haarcascade_profileface.xml'))
        faces = prof.detectMultiScale(gray, scaleFactor=1.1, minNeighbors=5, minSize=(40, 40))
    h, w = gray.shape[:2]
    # A real portrait's face is big and in the upper part; small hits are buttons, medals or noise.
    faces = [f for f in faces if f[2] >= 0.14 * min(w, h) and f[1] + f[3] / 2 < 0.7 * h]
    eyes = cv2.CascadeClassifier(os.path.join(cv2.data.haarcascades, 'haarcascade_eye_tree_eyeglasses.xml'))

    def has_eyes(f):
        x, y, fw, fh = (int(v) for v in f)
        return len(eyes.detectMultiScale(gray[y:y + fh // 2 + fh // 8, x:x + fw], 1.1, 4)) > 0

    sure = [f for f in faces if has_eyes(f)]
    faces = sure or faces
    if len(faces) == 0:
        return None
    return max(faces, key=lambda f: (f[2] * f[3], -f[0], -f[1]))


# Faces the finder misses (busy wallpaper, turned heads, glasses): x, y, width, height as
# shares of the photo, measured by eye.
FACE_BY_HAND = {
    'kurt-schuschnigg': (0.44, 0.10, 0.27, 0.27),
}


def crop_box(img, who=''):
    """A 4:5 box with the face about a third from the top, the head filling ~45% of the width."""
    w, h = img.size
    if who in FACE_BY_HAND:
        a, b, c, d = FACE_BY_HAND[who]
        face = (a * w, b * h, c * w, d * h)
    else:
        face = find_face(np.array(img.convert('L')))
    if face is not None:
        fx, fy, fw, fh = (int(v) for v in face)
        bw = min(w, int(fw / 0.45))
        bh = int(bw * 5 / 4)
        if bh > h:
            bh = h
            bw = int(bh * 4 / 5)
        cx = fx + fw / 2
        top = fy + fh * 0.45 - bh * 0.36
    else:  # assume head and shoulders: centred, from near the top
        bw = min(w, int(h * 4 / 5))
        bh = int(bw * 5 / 4)
        cx = w / 2
        top = h * 0.02
    left = int(round(min(max(cx - bw / 2, 0), w - bw)))
    top = int(round(min(max(top, 0), h - bh)))
    return (left, top, left + bw, top + bh), face is not None


def tone(img):
    """Black and white photo turned into the game's two-colour print: ink to paper, gentle contrast."""
    g = ImageOps.autocontrast(img.convert('L'), cutoff=1)
    a = np.asarray(g, dtype=np.float32) / 255.0
    a = a * a * (3 - 2 * a) * 0.6 + a * 0.4  # soft S-curve
    rgb = INK + (PAPER - INK) * a[..., None]
    rng = np.random.default_rng(7)  # fixed grain: same output every run
    rgb += rng.normal(0, 4, a.shape)[..., None]
    return Image.fromarray(rgb.clip(0, 255).astype(np.uint8), 'RGB')


def frame(photo):
    """The photo on a dark green card behind a thin brass line."""
    card = Image.new('RGBA', (W, H), CARD + (255,))
    m = 10
    inner = photo.resize((W - 2 * m, H - 2 * m), Image.LANCZOS)
    card.paste(inner, (m, m))
    d = ImageDraw.Draw(card)
    d.rectangle([m - 3, m - 3, W - m + 2, H - m + 2], outline=BRASS, width=2)
    d.rectangle([0, 0, W - 1, H - 1], outline=(0x1A, 0x20, 0x1B), width=2)
    return card


def main():
    ap = argparse.ArgumentParser()
    ap.add_argument('--sheet', default='')
    args = ap.parse_args(sys.argv[1:])
    rows = list(csv.DictReader(open(os.path.join(SRC, 'sources.csv'), encoding='utf-8')))
    os.makedirs(os.path.join(OUT, 'small'), exist_ok=True)
    index, made = {}, []
    for r in sorted(rows, key=lambda r: r['person']):
        f = (r.get('file') or '').strip()
        if not f:
            continue
        path = os.path.join(SRC, f) if not os.path.isabs(f) else f
        if not os.path.exists(path):
            path = os.path.join(SRC, 'raw', os.path.basename(f))
        if not os.path.exists(path):
            print('missing photo:', r['person'], f)
            continue
        img = ImageOps.exif_transpose(Image.open(path)).convert('RGB')
        s = slug(r['person'])
        box, found = crop_box(img, s)
        photo = tone(img.crop(box).resize((360, 450), Image.LANCZOS).filter(ImageFilter.UnsharpMask(1.2, 60, 2)))
        frame(photo).save(os.path.join(OUT, s + '.png'), optimize=True)
        photo.resize((SW, SH), Image.LANCZOS).save(os.path.join(OUT, 'small', s + '.png'), optimize=True)
        index[r['person']] = {
            'file': s + '.png', 'country': r['country_id'], 'role': r['role'],
            'source': r.get('commons_page', ''), 'licence': r.get('licence', ''),
            'author': r.get('author', ''), 'year': r.get('year', ''),
            'faceFound': found,
        }
        made.append(s)
    with open(os.path.join(OUT, 'index.json'), 'w', encoding='utf-8') as fh:
        json.dump(index, fh, indent=1, ensure_ascii=False, sort_keys=True)
    print(f'{len(made)} portraits written to {OUT}')
    if args.sheet and made:
        cols = 10
        rws = (len(made) + cols - 1) // cols
        sheet = Image.new('RGB', (cols * (W + 8) + 8, rws * (H + 8) + 8), (0x1D, 0x21, 0x26))
        for i, s in enumerate(made):
            im = Image.open(os.path.join(OUT, s + '.png'))
            x, y = 8 + (i % cols) * (W + 8), 8 + (i // cols) * (H + 8)
            sheet.paste(im, (x, y), im)
            ImageDraw.Draw(sheet).text((x + 12, y + H - 24), s[:28], fill=(255, 230, 120))  # checking sheet only
        os.makedirs(os.path.dirname(os.path.abspath(args.sheet)), exist_ok=True)
        sheet.save(args.sheet, optimize=True)


if __name__ == '__main__':
    main()
