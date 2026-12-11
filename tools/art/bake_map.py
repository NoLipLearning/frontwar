"""Bake the Europe map texture used on the title-screen map table.

Reads the game's own map data (provinces.png, relief.png, world.json from public/map/, made from
Natural Earth public-domain data) and draws a muted 1930s staff-map style picture with no writing.
Output: europe_map.png next to this script (already baked, so title.py does not need the game files).

Run with plain Python 3 + numpy + Pillow:
  python3 bake_map.py --map <frontwar>/public/map/ [--out europe_map.png]
"""
import json, math, os, sys, random
import numpy as np
from PIL import Image, ImageFilter

args = sys.argv[1:]
mapdir = args[args.index('--map') + 1] if '--map' in args else os.path.join('..', '..', 'public', 'map')
out = args[args.index('--out') + 1] if '--out' in args else os.path.join(os.path.dirname(os.path.abspath(__file__)), 'europe_map.png')

world = json.load(open(os.path.join(mapdir, 'world.json')))
W, H = world['width'], world['height']
prov = np.asarray(Image.open(os.path.join(mapdir, 'provinces.png')).convert('RGB')).astype(np.int64)

# crop: Europe, North Africa coast and the Near East (lon -14..52, lat ~29..69)
x0, x1 = int((-14 + 180) / 360 * W), int((52 + 180) / 360 * W)
y0, y1 = 560, 1450
crop = prov[y0:y1, x0:x1]
pid = crop[..., 0] + crop[..., 1] * 256
S = 2   # upscale
pid = np.kron(pid, np.ones((S, S), dtype=np.int64))
h, w = pid.shape

state_of = {p['id']: p['state'] for p in world['provinces']}
country_of_state = {s['id']: s['country'] for s in world['states']}
countries = sorted({c['id'] for c in world['countries']})
cidx = {c: i + 1 for i, c in enumerate(countries)}
sidx = {s['id']: i + 1 for i, s in enumerate(sorted(world['states'], key=lambda s: s['id']))}
maxid = int(pid.max()) + 1
lut_c = np.zeros(maxid, dtype=np.int64)
lut_s = np.zeros(maxid, dtype=np.int64)
for p, st in state_of.items():
    if p < maxid:
        lut_c[p] = cidx.get(country_of_state.get(st), 0)
        lut_s[p] = sidx.get(st, 0)
cmap = lut_c[pid]
smap = lut_s[pid]
land = cmap > 0

# muted paper palette for countries: neighbours differ, all low saturation
palette = np.array([
    [0.86, 0.80, 0.66], [0.80, 0.78, 0.64], [0.84, 0.74, 0.62], [0.76, 0.78, 0.68], [0.82, 0.76, 0.70],
    [0.78, 0.72, 0.60], [0.86, 0.82, 0.70], [0.74, 0.74, 0.64], [0.83, 0.77, 0.60], [0.79, 0.75, 0.68],
])
rng = random.Random(7)
col_of = np.zeros((len(countries) + 1, 3))
for c, i in cidx.items():
    col_of[i] = palette[rng.randrange(len(palette))]
img = col_of[cmap]
sea = np.array([0.66, 0.70, 0.68])
img[~land] = sea

# relief shading from the real elevation (drawing only)
rel = Image.open(os.path.join(mapdir, 'relief.png')).convert('L')
rw, rh = rel.size
rel = rel.crop((x0 * rw // W, y0 * rh // H, x1 * rw // W, y1 * rh // H)).resize((w, h), Image.BICUBIC)
r = np.asarray(rel.filter(ImageFilter.GaussianBlur(2)), dtype=np.float32) / 255
gx = np.zeros_like(r); gy = np.zeros_like(r)
gx[:, 1:-1] = r[:, 2:] - r[:, :-2]; gy[1:-1] = r[2:] - r[:-2]
shade = np.clip(1 - (gx * 0.7 + gy * 0.7) * 11, 0.7, 1.2)
img[land] *= shade[land][:, None] ** 0.8
img[land] *= (1 - 0.18 * np.clip(r[land] - 0.2, 0, 1))[:, None]

def edges(m):
    e = np.zeros(m.shape, bool)
    e[:, 1:] |= m[:, 1:] != m[:, :-1]
    e[1:, :] |= m[1:, :] != m[:-1, :]
    return e

ink = np.array([0.17, 0.15, 0.13])
# water lining: rings parallel to the coast
lm = Image.fromarray((land * 255).astype(np.uint8))
prev = land
for k in range(1, 6):
    cur = np.asarray(lm.filter(ImageFilter.GaussianBlur(k * 3.5)), dtype=np.float32) > 6
    ring = cur & ~prev
    ring_edge = edges(cur) & ~land
    a = 0.35 - 0.05 * k
    img[ring_edge] = img[ring_edge] * (1 - a) + np.array([0.3, 0.36, 0.36]) * a
    prev = cur

# state borders faint, country borders strong, coast medium
se = edges(smap) & land
img[se] = img[se] * 0.82 + ink * 0.18
coast = edges(land)
ce = edges(cmap) & land & ~coast
ce_im = Image.fromarray((ce * 255).astype(np.uint8)).filter(ImageFilter.MaxFilter(3))
ce = np.asarray(ce_im) > 0
img[ce] = img[ce] * 0.35 + ink * 0.65
coast_im = Image.fromarray((coast * 255).astype(np.uint8)).filter(ImageFilter.GaussianBlur(0.6))
cw = (np.asarray(coast_im, dtype=np.float32) / 255 * 1.6).clip(0, 1)[..., None]
img = img * (1 - cw * 0.8) + ink * cw * 0.8

# graticule every 5 degrees (Miller projection)
def my(lat):
    return 1.25 * math.log(math.tan(math.pi / 4 + 0.4 * math.radians(lat)))
top = my(world['projection']['latTop'])
sc = W / (2 * math.pi)
for lon in range(-10, 55, 5):
    x = int(((lon + 180) / 360 * W - x0) * S)
    if 0 <= x < w:
        img[:, x] = img[:, x] * 0.75 + ink * 0.25
for lat in range(30, 70, 5):
    y = int(((top - my(lat)) * sc - y0) * S)
    if 0 <= y < h:
        img[y, :] = img[y, :] * 0.75 + ink * 0.25

# paper grain and slight foxing
g = np.random.default_rng(3).normal(0, 1, (h, w)).astype(np.float32)
gi = Image.fromarray(((g * 0.5 + 0.5).clip(0, 1) * 255).astype(np.uint8)).filter(ImageFilter.GaussianBlur(1.0))
g = np.asarray(gi, dtype=np.float32) / 255 - 0.5
img = img * (1 + g[..., None] * 0.08)
blot = np.asarray(Image.fromarray((np.random.default_rng(4).random((h // 64, w // 64)) * 255).astype(np.uint8)).resize((w, h), Image.BICUBIC), dtype=np.float32) / 255
img = img * (0.93 + 0.07 * blot[..., None])
img = np.clip(img, 0, 1)
Image.fromarray((img * 255).astype(np.uint8)).save(out)
print('wrote', out, img.shape)
