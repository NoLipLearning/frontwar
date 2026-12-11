"""FrontWar title screen: a general staff map table at night under a green-shaded lamp, rain on the window.

Run (Blender 5.2+):
  blender -b --factory-startup --python title.py -- --out <folder> --device auto --quality final
or with the bpy module:  python3 title.py -- --out <folder> --device cpu --quality draft
Options: --samples N (override), --map <png> (default: europe_map.png beside this script, baked by bake_map.py
from the game's own map data), --novolume.
Writes title.png, 1920x1080 (draft: half size).
"""
import os, sys, math, random
sys.path.insert(0, os.path.dirname(os.path.abspath(__file__)))
import numpy as np
import events_lib as L
from events_lib import *

ARGS = parse_args()
HERE = os.path.dirname(os.path.abspath(__file__))
MAP = ARGS['map'] or os.path.join(HERE, 'europe_map.png')
Q = (lambda d, f: f if ARGS['quality'] == 'final' else d)

reset()
setup_device(ARGS['device'])
setup_render(1920, 1080, samples=ARGS['samples'] or Q(32, 256), scale=Q(50, 100))
s = bpy.context.scene
s.view_settings.look = 'AgX - Medium High Contrast' if 'AgX - Medium High Contrast' in [i.identifier for i in s.view_settings.bl_rna.properties['look'].enum_items] else 'None'
world(color=(0.004, 0.005, 0.008), strength=1.0)
rnd = random.Random(1936)

# ---------------------------------------------------------------- map geometry helpers
MAP_W_PX, MAP_H_PX = 2252, 1780
SHEET_W = 2.4
SHEET_H = SHEET_W * MAP_H_PX / MAP_W_PX
TABLE_Z = 0.82
X0_PX = int((-14 + 180) / 360 * 6144)
def _my(lat):
    return 1.25 * math.log(math.tan(math.pi / 4 + 0.4 * math.radians(lat)))
_TOP = _my(84)
_SC = 6144 / (2 * math.pi)

def lonlat(lon, lat, z=0.0):
    u = ((lon + 180) / 360 * 6144 - X0_PX) * 2
    v = ((_TOP - _my(lat)) * _SC - 560) * 2
    return ((u / MAP_W_PX - 0.5) * SHEET_W, (0.5 - v / MAP_H_PX) * SHEET_H, TABLE_Z + 0.004 + z)

# ---------------------------------------------------------------- materials
oak = mat('oak', (0.09, 0.05, 0.028), 0.35, noise=0.5, noise_scale=6, bump=0.05)
oak_dark = mat('oakdark', (0.035, 0.022, 0.014), 0.4, noise=0.4, noise_scale=5)
brass = mat('brass', (0.78, 0.58, 0.26), 0.25, metal=1.0)
brass_dull = mat('brassdull', (0.6, 0.45, 0.22), 0.45, metal=1.0)
pine = mat('pine', (0.62, 0.46, 0.27), 0.55, noise=0.35, noise_scale=30)
walnut = mat('walnut', (0.16, 0.09, 0.05), 0.5, noise=0.35, noise_scale=30)
red_head = mat('pinred', (0.38, 0.06, 0.04), 0.3)
ivory = mat('ivory', (0.75, 0.7, 0.58), 0.35)
steel = mat('pinsteel', (0.6, 0.6, 0.6), 0.2, metal=1.0)
wall = mat('wall', (0.08, 0.075, 0.065), 0.85, noise=0.3, noise_scale=2)
green = mat('lampgreen', (0.03, 0.16, 0.07), 0.25, spec=0.8)
paper = mat('notepaper', (0.78, 0.74, 0.64), 0.8)
mapm = image_mat('map', MAP, rough=0.75)

# ---------------------------------------------------------------- room and table
plane((0, 0, 0), (14, 14), mat('floor', (0.05, 0.03, 0.02), 0.4, noise=0.5, noise_scale=3))
box((0, 0, TABLE_Z - 0.04), (2.9, 2.3, 0.07), oak, bevel=0.01)                         # table top
box((0, 0, TABLE_Z - 0.12), (2.7, 2.1, 0.1), oak_dark)                                 # apron
for sx in (-1, 1):
    for sy in (-1, 1):
        cyl((sx * 1.25, sy * 0.95, (TABLE_Z - 0.17) / 2), 0.06, TABLE_Z - 0.17, oak_dark, verts=12, r2=0.045)
plane((0, 0, TABLE_Z + 0.001), (SHEET_W, SHEET_H), mapm)
# a thin board edge/frame around the map sheet and drawing pins at the corners
for (cx, cy) in [(-1, -1), (1, -1), (-1, 1), (1, 1)]:
    cyl((cx * SHEET_W / 2 * 0.985, cy * SHEET_H / 2 * 0.98, TABLE_Z + 0.004), 0.008, 0.004, brass, verts=12)

# back wall with a tall window, rain-streaked glass, the night city beyond
WY = 3.2
for x0_, w_ in [(-4.5, 3.4), (4.5, 6.4)]:
    pass
box((-5.5, WY, 2.0), (9.0, 0.25, 4.0), wall)
box((5.5, WY, 2.0), (9.0, 0.25, 4.0), wall)
box((-4.0, 0, 2.0), (0.25, 7.0, 4.0), wall)
box((4.0, 0, 2.0), (0.25, 7.0, 4.0), wall)
box((0, WY, 0.45), (2.0, 0.25, 0.9), wall)
box((0, WY, 3.7), (2.0, 0.25, 0.6), wall)
frame = mat('frame', (0.03, 0.025, 0.02), 0.6)
for x in (-0.98, 0, 0.98):
    box((x, WY - 0.05, 2.15), (0.06, 0.12, 2.6), frame)
for z in (0.88, 1.75, 2.6, 3.42):
    box((0, WY - 0.05, z), (2.0, 0.12, 0.06), frame)
# rain glass: transmissive with droplet bumps (voronoi) and streaks
glass = bpy.data.materials.new('rainglass')
nt = glass.node_tree
p = nt.nodes.get('Principled BSDF')
p.inputs['Base Color'].default_value = (0.8, 0.85, 0.9, 1)
p.inputs['Roughness'].default_value = 0.02
p.inputs['Transmission Weight'].default_value = 1.0
p.inputs['IOR'].default_value = 1.05
tc = nt.nodes.new('ShaderNodeTexCoord')
v1 = nt.nodes.new('ShaderNodeTexVoronoi'); v1.inputs['Scale'].default_value = 30
v1.feature = 'DISTANCE_TO_EDGE' if False else 'F1'
mp = nt.nodes.new('ShaderNodeMapping'); mp.inputs['Scale'].default_value = (1, 1, 0.25)
nt.links.new(tc.outputs['Object'], mp.inputs['Vector']); nt.links.new(mp.outputs[0], v1.inputs['Vector'])
mr = nt.nodes.new('ShaderNodeMapRange'); mr.inputs['From Min'].default_value = 0.0; mr.inputs['From Max'].default_value = 0.35
mr.inputs['To Min'].default_value = 1.0; mr.inputs['To Max'].default_value = 0.0
nt.links.new(v1.outputs['Distance'], mr.inputs['Value'])
v2 = nt.nodes.new('ShaderNodeTexVoronoi'); v2.inputs['Scale'].default_value = 160
nt.links.new(tc.outputs['Object'], v2.inputs['Vector'])
mr2 = nt.nodes.new('ShaderNodeMapRange'); mr2.inputs['From Min'].default_value = 0.0; mr2.inputs['From Max'].default_value = 0.3
mr2.inputs['To Min'].default_value = 0.6; mr2.inputs['To Max'].default_value = 0.0
nt.links.new(v2.outputs['Distance'], mr2.inputs['Value'])
add = nt.nodes.new('ShaderNodeMath'); add.operation = 'MAXIMUM'
nt.links.new(mr.outputs[0], add.inputs[0]); nt.links.new(mr2.outputs[0], add.inputs[1])
bm_ = nt.nodes.new('ShaderNodeBump'); bm_.inputs['Strength'].default_value = 1.0; bm_.inputs['Distance'].default_value = 0.02
nt.links.new(add.outputs[0], bm_.inputs['Height']); nt.links.new(bm_.outputs['Normal'], p.inputs['Normal'])
plane((0, WY, 2.15), (1.96, 2.6), glass, rot=(math.pi / 2, 0, 0))
# the city at night beyond: dark sky, rooftops, scattered warm and cold lights (become bokeh)
plane((0, 40, 10), (120, 40), mat('nightsky', (0, 0, 0), 1.0, emit=(0.08, 0.12, 0.22), emit_strength=1.6), rot=(math.pi / 2, 0, 0))
roofs = mat('roofs', (0.005, 0.005, 0.007), 0.9)
for k in range(30):
    x = rnd.uniform(-30, 30); y = rnd.uniform(20, 36); h = rnd.uniform(3, 14)
    box((x, y, h / 2 - 9), (rnd.uniform(3, 9), 4, h), roofs)
for k in range(140):
    x = rnd.uniform(-25, 25); y = rnd.uniform(18, 34); z = rnd.uniform(-6, 3)
    warm = rnd.random() < 0.7
    sphere((x, y, z), rnd.uniform(0.05, 0.12), emission_mat('city%d' % warm, (1, 0.7, 0.35) if warm else (0.6, 0.75, 1.0), 40 if warm else 25), seg=6)
# cold moonlight/streetlight from outside through the glass
al = area((0, WY + 1.5, 3.0), (0, 0, TABLE_Z), 2.0, 7, color=(0.45, 0.6, 1.0))
al.visible_camera = False
al.visible_glossy = False
al.visible_transmission = False
# rain falling outside: thin streaks (they blur)
rain = emission_mat('rain', (0.6, 0.7, 0.85), 0.4)
for k in range(90):
    x = rnd.uniform(-1.4, 1.4); y = WY + rnd.uniform(0.3, 3); z = rnd.uniform(0.7, 3.7)
    beam((x, y, z), (x + 0.015, y, z - 0.18), 0.0008, rain, square=False)
# curtains
cloth = mat('curtain', (0.13, 0.08, 0.05), 0.9, noise=0.4, noise_scale=8)
for sx in (-1, 1):
    for k in range(7):
        cyl((sx * (1.15 + k * 0.07), WY - 0.25, 2.1), 0.06, 4.2, cloth, verts=10)
# bookcase / map cabinet silhouettes at the sides of the window
box((-2.6, WY - 0.5, 1.1), (1.4, 0.6, 2.2), oak_dark)
box((2.7, WY - 0.5, 0.5), (1.8, 0.7, 1.0), oak_dark)

# ---------------------------------------------------------------- the lamp
LZ = TABLE_Z + 0.8
LX, LY = -0.3, -0.05
cyl((LX, LY, (LZ + 4) / 2 + 0.1), 0.004, 4 - LZ, brass_dull, verts=6)
lamp_parts = [cyl((LX, LY, LZ + 0.18), 0.025, 0.08, brass, verts=16)]
shade = cyl((LX, LY, LZ), 0.36, 0.3, green, r2=0.05, verts=48, cap=False)
md = shade.modifiers.new('sol', 'SOLIDIFY'); md.thickness = 0.006
lamp_parts.append(shade)
lamp_parts.append(cyl((LX, LY, LZ - 0.15), 0.362, 0.012, brass, verts=48, cap=False))                  # rim
lamp_parts.append(cyl((LX, LY, LZ + 0.001), 0.352, 0.298, mat('shadeinner', (0.85, 0.82, 0.72), 0.5), r2=0.048, verts=48, cap=False))
lamp_parts.append(sphere((LX, LY, LZ - 0.04), 0.05, emission_mat('bulb', (1.0, 0.8, 0.5), 60), seg=16))
lamp = join(lamp_parts, 'lamp')
# tip the shade a little towards the viewer so its lit inside shows
from mathutils import Matrix
TILT = math.radians(-8)
pivot = Matrix.Translation((LX, LY, LZ + 0.22))
lamp.matrix_world = pivot @ Matrix.Rotation(TILT, 4, 'X') @ pivot.inverted() @ lamp.matrix_world
tip = (LX, LY - math.sin(-TILT) * 1.0, LZ - 0.02 - math.cos(TILT) * 1.0)
spot((LX, LY + 0.01, LZ - 0.02), tip, 230, angle_deg=110, blend=0.7, color=(1.0, 0.78, 0.5), radius=0.05)
point((LX, LY, LZ + 0.05), 4, color=(1.0, 0.8, 0.5), radius=0.05)   # a little light escaping up

# ---------------------------------------------------------------- blocks, pins and instruments on the map
block_a = hide_template(box((0, 0, 0.011), (0.055, 0.034, 0.026), pine, bevel=0.003))
block_b = hide_template(box((0, 0, 0.011), (0.055, 0.034, 0.026), walnut, bevel=0.003))
flagless = None

def place_block(tmpl, lon, lat, rz=0.0, stack=0):
    x, y, z = lonlat(lon, lat)
    instance(tmpl, (x, y, z + stack * 0.026), rz=rz)

# a front through Poland and East Prussia: light blocks west, dark blocks east
front = [(18.8, 54.2), (19.5, 53.5), (19.8, 52.7), (19.6, 51.9), (19.9, 51.0), (20.6, 50.2), (21.6, 49.6)]
for i, (lon, lat) in enumerate(front):
    place_block(block_a, lon - 1.2, lat + rnd.uniform(-0.2, 0.2), rz=rnd.uniform(-0.25, 0.25) + 0.3)
    if i % 2 == 0:
        place_block(block_a, lon - 2.6, lat + rnd.uniform(-0.3, 0.3), rz=rnd.uniform(-0.3, 0.3))
    place_block(block_b, lon + 1.1, lat + rnd.uniform(-0.2, 0.2), rz=rnd.uniform(-0.25, 0.25) + 0.3)
    if i % 3 == 1:
        place_block(block_b, lon + 2.3, lat + rnd.uniform(-0.3, 0.3), rz=rnd.uniform(-0.3, 0.3))
place_block(block_a, 14.0, 52.0, 0.1); place_block(block_a, 14.0, 52.0, 0.15, stack=1)
place_block(block_a, 12.5, 50.5, -0.2)
place_block(block_b, 23.5, 52.2, 0.2); place_block(block_b, 25.5, 53.8, -0.1)
# the west: a few blocks along the French border, and in Britain
for (lon, lat) in [(6.5, 49.3), (7.2, 48.4), (5.5, 50.0)]:
    place_block(block_b, lon - 1.0, lat, 0.4)
    place_block(block_a, lon + 1.2, lat, 0.4)
place_block(block_b, -1.5, 52.5, 0.0)
# pins: brass, red and ivory heads stuck in cities and lines of advance
def pin(lon, lat, head, tilt=0.12):
    x, y, z = lonlat(lon, lat)
    a = rnd.uniform(0, 2 * math.pi)
    top = (x + math.cos(a) * 0.045 * math.sin(tilt), y + math.sin(a) * 0.045 * math.sin(tilt), z + 0.045)
    beam((x, y, z - 0.005), top, 0.0009, steel, square=False)
    sphere(top, 0.0085, head, seg=12)
for (lon, lat, h) in [(13.4, 52.5, red_head), (21.0, 52.2, ivory), (2.35, 48.86, ivory), (-0.1, 51.5, ivory), (16.4, 48.2, brass),
                      (14.4, 50.1, brass), (12.5, 41.9, brass), (37.6, 55.75, ivory), (18.6, 54.35, red_head), (19.9, 50.06, red_head),
                      (17.0, 51.1, red_head), (24.0, 49.8, ivory), (4.35, 50.85, ivory), (28.9, 41.0, brass), (23.7, 37.98, brass),
                      (20.5, 44.8, brass), (26.1, 44.4, brass), (19.0, 47.5, brass)]:
    pin(lon, lat, h)
# a string line of pins marking an advance
for k in range(6):
    pin(15.0 + k * 0.9, 52.3 - k * 0.05, red_head, tilt=0.05)
# brass dividers lying open on the map
def dividers(x, y, rz, spread=0.5):
    hinge = (x, y, TABLE_Z + 0.012)
    P = [cyl(hinge, 0.012, 0.014, brass, verts=16)]
    for sgn in (-1, 1):
        a = rz + sgn * spread / 2
        P.append(beam(hinge, (x + math.cos(a) * 0.2, y + math.sin(a) * 0.2, TABLE_Z + 0.004), 0.0045, brass))
    return join(P)
dx, dy, _ = lonlat(4.0, 44.0)
dividers(dx, dy, math.radians(-20), 0.45)
# a pencil and a ruler
px, py, _ = lonlat(28, 44)
cyl((px, py, TABLE_Z + 0.006), 0.0045, 0.18, mat('pencil', (0.12, 0.09, 0.05), 0.5), rot=(0, math.pi / 2, 0.6), verts=6)
rx, ry, _ = lonlat(-8, 38)
box((rx, ry, TABLE_Z + 0.004), (0.45, 0.035, 0.004), mat('ruler', (0.55, 0.45, 0.3), 0.5), rot=(0, 0, 0.25))
# a magnifying glass
mx, my_, _ = lonlat(33, 60)
torus((mx, my_, TABLE_Z + 0.012), 0.06, 0.006, brass, maj=32, mnr=8)
cyl((mx, my_, TABLE_Z + 0.012), 0.058, 0.006, mat('lens', (1, 1, 1), 0.0, transmission=1.0), verts=32)
beam((mx + 0.06 * 0.8, my_ - 0.06 * 0.6, TABLE_Z + 0.012), (mx + 0.17, my_ - 0.14, TABLE_Z + 0.012), 0.008, walnut, square=False)
# papers and a cup at the near edge, off the map
for k in range(3):
    plane((1.18 + k * 0.01, -0.95 + k * 0.012, TABLE_Z + 0.002 + k * 0.001), (0.3, 0.42), paper, rot=(0, 0, 0.3 + k * 0.08))
cup = cyl((-1.25, -0.9, TABLE_Z + 0.045), 0.045, 0.09, mat('cup', (0.75, 0.72, 0.65), 0.2), verts=24)
torus((-1.25, -0.9, TABLE_Z + 0.002), 0.08, 0.006, mat('saucer', (0.75, 0.72, 0.65), 0.2), maj=32, mnr=8)
# chair backs at the far side (silhouettes against the window)
for x in (-0.7, 0.7):
    box((x, 1.45, 0.9), (0.5, 0.06, 0.6), oak_dark)
    box((x, 1.3, 0.47), (0.5, 0.45, 0.05), oak_dark)
    for sx in (-0.22, 0.22):
        box((x + sx, 1.45, 0.45), (0.04, 0.04, 0.9), oak_dark)

# faint haze so the lamp cone and the window glow read
if not ARGS['novolume']:
    volume_box((0, 0.3, 2.0), (7, 4.8, 4.0), density=0.012, anisotropy=0.5, color=(1, 1, 1))

# ---------------------------------------------------------------- camera
fx, fy, fz = lonlat(17.5, 52.0)
CAM = (0.78, -1.62, 1.27)
camera(CAM, (-0.12, 0.6, 1.08), lens=26, focus=math.dist(CAM, (fx, fy, fz)), fstop=2.8)
# warm bounce so the room is not pitch black
point((-1.8, -1.5, 2.2), 25, color=(1.0, 0.7, 0.45), radius=1.0)

raw = os.path.join(SCRATCH, 'title_raw.png')
gpu_fallback_render(raw)

# ---------------------------------------------------------------- finish: gentle grade, bloom, vignette, fine grain
rgb = read_png(raw)
H_, W_ = rgb.shape[:2]
lum = rgb.mean(-1)
bloom = blur_np(np.clip(rgb - 0.6, 0, None), W_ / 70)
rgb = rgb + bloom * 0.35
# muted: pull saturation down a touch, keep greens and brass
grey = rgb.mean(-1, keepdims=True)
rgb = grey + (rgb - grey) * 0.85
yy, xx = np.mgrid[0:H_, 0:W_].astype(np.float32)
r = np.sqrt(((xx - W_ / 2) / (W_ / 2)) ** 2 + ((yy - H_ * 0.55) / (H_ / 2)) ** 2) / math.sqrt(2)
rgb = rgb * (1 - 0.45 * np.clip(r, 0, 1) ** 2.0)[..., None]
g = np.random.default_rng(5).normal(0, 1, (H_, W_)).astype(np.float32)
g = blur_np(g, 0.6 * W_ / 1920 + 0.2); g /= g.std() + 1e-6
rgb = rgb + g[..., None] * 0.012
out = os.path.join(ARGS['out'], 'title.png')
write_png(np.clip(rgb, 0, 1), out)
print('WROTE', out, flush=True)
