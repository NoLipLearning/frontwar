"""FrontWar event pictures: ten scenes built from primitives in Blender (Cycles), finished as 1930s press photos.

Run (Blender 5.2+):
  blender -b --factory-startup --python events.py -- --out <folder> --device auto --quality final
or with the bpy module:  python3 events.py -- --out <folder> --device cpu --quality draft
Options: --only war,peace   --samples N (override)   --novolume (skip volumetrics, faster)
Each picture is 1024x640 PNG (draft: half size). A contact sheet _sheet.png is written when all ten exist.
"""
import os, sys, math, random
import numpy as np
sys.path.insert(0, os.path.dirname(os.path.abspath(__file__)))
import importlib
import events_lib as L
importlib.reload(L)
from events_lib import *

W, H = 1024, 640
ARGS = None


def Q(draft, final):
    return final if ARGS['quality'] == 'final' else draft


def begin(samples_final=128):
    reset()
    setup_device(ARGS['device'])
    setup_render(W, H, samples=ARGS['samples'] or Q(24, samples_final), scale=Q(50, 100))


def vol(fn, *a, **kw):
    if ARGS['novolume']:
        return None
    return fn(*a, **kw)


def ground(size, m, loc=(0, 0, 0)):
    return plane(loc, (size, size), m, name='ground')


def finish(name, fog_rgb=None, fog_dist=None, fog_start=0.0, fog_max=1.0, **photo):
    out = ARGS['out']
    raw = os.path.join(SCRATCH, f'{name}_raw.png')
    gpu_fallback_render(raw)
    rgb = read_png(raw)
    if fog_rgb is not None:
        d = depth_for(rgb, render_depth(os.path.join(SCRATCH, f'{name}_depth.npy')))
        # The sky already has its haze (and volumes in front of it must stay), so only surfaces get fog.
        # Edge pixels mix surface and sky: estimate the surface depth from the nearest neighbour and the
        # sky share from how far the pixel's depth lies between that and the background.
        dp = np.pad(d, 2, mode='edge')
        dmin = np.min([dp[2 + i:2 + i + d.shape[0], 2 + j:2 + j + d.shape[1]] for i in range(-2, 3) for j in range(-2, 3)], axis=0)
        dmin = np.minimum(dmin, 999.0)
        sky_share = np.clip((d - dmin) / np.maximum(1000.0 - dmin, 1e-3), 0, 1)
        rgb = fog(rgb, dmin, fog_rgb, fog_dist, start=fog_start, max_amount=fog_max, mask=(1 - sky_share).astype(np.float32))
    path = os.path.join(out, f'event-{name}.png')
    press_photo(rgb, path, seed=sum(map(ord, name)), **photo)
    print('WROTE', path, flush=True)


# =========================================================================== shared bits
def bare_tree(x, y, h, seed, m, lean=0.0, z0=0.0):
    r = random.Random(seed)
    parts = [cyl((x, y, z0 + h / 2), 0.04 * h, h, m, r2=0.01 * h, rot=(r.uniform(-.06, .06) + lean, r.uniform(-.06, .06), 0), verts=8)]
    for k in range(r.randint(4, 8)):
        z = h * r.uniform(0.35, 0.92)
        a = r.uniform(0, 6.28); L_ = h * r.uniform(0.15, 0.35) * (1.2 - z / h)
        e = (x + math.cos(a) * L_, y + math.sin(a) * L_, z0 + z + L_ * r.uniform(0.6, 1.2))
        parts.append(beam((x, y, z0 + z), e, 0.012 * h * (1.1 - z / h), m, square=False))
        for q in range(2):
            a2 = a + r.uniform(-0.8, 0.8); l2 = L_ * 0.5
            parts.append(beam(e, (e[0] + math.cos(a2) * l2, e[1] + math.sin(a2) * l2, e[2] + l2 * r.uniform(0.3, 1.0)), 0.004 * h, m, square=False))
    return join(parts)


def leafy_tree(x, y, h, seed, m_bark, m_leaf, shape='round', z0=0.0):
    r = random.Random(seed)
    parts = [cyl((x, y, z0 + h * 0.3), 0.03 * h, h * 0.6, m_bark, r2=0.02 * h, verts=8)]
    if shape == 'poplar':
        bpy.data.objects.remove(parts[0])
        parts[0] = cyl((x, y, z0 + h * 0.3), 0.016 * h, h * 0.6, m_bark, r2=0.008 * h, verts=8)
        for k in range(4):
            parts.append(sphere((x + r.uniform(-.02, .02) * h, y + r.uniform(-.02, .02) * h, z0 + h * (0.45 + 0.12 * k)),
                                h * (0.085 - 0.012 * k), m_leaf, scale=(1, 1, 2.2), seg=12))
    else:
        for k in range(5):
            parts.append(sphere((x + r.uniform(-.12, .12) * h, y + r.uniform(-.12, .12) * h, z0 + h * r.uniform(0.6, 0.8)),
                                h * r.uniform(0.18, 0.26), m_leaf, seg=10))
    o = join(parts)
    return o


def road_mesh(pts, width, m, z=0.03, name='road'):
    import bmesh
    me = bpy.data.meshes.new(name); bm = bmesh.new()
    vs = []
    for i, (x, y) in enumerate(pts):
        if i < len(pts) - 1:
            dx, dy = pts[i + 1][0] - x, pts[i + 1][1] - y
        else:
            dx, dy = x - pts[i - 1][0], y - pts[i - 1][1]
        l = math.hypot(dx, dy); nx, ny = -dy / l, dx / l
        w = width(i / (len(pts) - 1)) if callable(width) else width
        vs.append((bm.verts.new((x - nx * w, y - ny * w, z)), bm.verts.new((x + nx * w, y + ny * w, z))))
    for i in range(len(vs) - 1):
        bm.faces.new((vs[i][0], vs[i][1], vs[i + 1][1], vs[i + 1][0]))
    bm.to_mesh(me); bm.free()
    o = bpy.data.objects.new(name, me); bpy.context.scene.collection.objects.link(o)
    o.data.materials.append(m)
    return o


def polyline(ctrl, n):
    """Smooth path through control points (Catmull-Rom), n samples."""
    out = []
    P = [ctrl[0]] + list(ctrl) + [ctrl[-1]]
    segs = len(ctrl) - 1
    for k in range(n):
        t = k / (n - 1) * segs
        i = min(int(t), segs - 1); u = t - i
        p0, p1, p2, p3 = P[i], P[i + 1], P[i + 2], P[i + 3]
        def cr(a, b, c, d):
            return 0.5 * ((2 * b) + (-a + c) * u + (2 * a - 5 * b + 4 * c - d) * u * u + (-a + 3 * b - 3 * c + d) * u ** 3)
        out.append((cr(p0[0], p1[0], p2[0], p3[0]), cr(p0[1], p1[1], p2[1], p3[1])))
    return out


def along(pts, d):
    """Point and heading at distance d along a polyline."""
    acc = 0
    for i in range(len(pts) - 1):
        (x0, y0), (x1, y1) = pts[i], pts[i + 1]
        l = math.hypot(x1 - x0, y1 - y0)
        if acc + l >= d:
            u = (d - acc) / l
            return x0 + (x1 - x0) * u, y0 + (y1 - y0) * u, math.atan2(x1 - x0, y1 - y0)
        acc += l
    return pts[-1][0], pts[-1][1], 0


def march_column(pts, start, count, spacing, tmpls, rnd, files=2, gap=0.9, z=0.03, away=True, jitter=0.12):
    """Soldiers in files along a path; they face along the path (away from the start)."""
    out = []
    for i in range(count):
        x, y, h = along(pts, start + i * spacing)
        for f in range(files):
            off = (f - (files - 1) / 2) * gap
            if rnd.random() < 0.06:
                continue
            xx = x + math.cos(h) * off + rnd.uniform(-jitter, jitter)
            yy = y - math.sin(h) * off + rnd.uniform(-jitter, jitter)
            rz = -h + (math.pi if away else 0) + rnd.uniform(-0.08, 0.08)
            out.append(instance(rnd.choice(tmpls), (xx, yy, z), rz=rz, scale=rnd.uniform(0.95, 1.05)))
    return out


# =========================================================================== ships
def hull(L, B, draft, free, m, bow_rise=1.5, n=28):
    """Simple warship hull along +X (bow at +X), waterline at z=0."""
    import bmesh
    me = bpy.data.meshes.new('hull'); bm = bmesh.new()
    rings = []
    for i in range(n + 1):
        t = i / n
        x = -L / 2 + t * L
        if t > 0.7:
            w = B / 2 * (1 - ((t - 0.7) / 0.3) ** 1.6)
        elif t < 0.15:
            w = B / 2 * (0.55 + 0.45 * (t / 0.15) ** 0.6)
        else:
            w = B / 2
        w = max(w, 0.05)
        dz = free + bow_rise * max(0, (t - 0.6) / 0.4) ** 2
        bot = -draft * (1 - max(0, (t - 0.85) / 0.15) * 0.8) * (0.7 + 0.3 * min(1, t / 0.1))
        sec = [(w, dz), (w * 0.97, 0), (w * 0.75, bot * 0.9), (0, bot)]
        ring = [bm.verts.new((x, y, z)) for (y, z) in sec] + [bm.verts.new((x, -y, z)) for (y, z) in sec[:3][::-1]]
        rings.append(ring)
    for i in range(n):
        a, b = rings[i], rings[i + 1]
        k = len(a)
        for j in range(k):
            jj = (j + 1) % k
            bm.faces.new((a[j], b[j], b[jj], a[jj]))
    bm.faces.new(rings[0]); bm.faces.new(rings[-1][::-1])
    bmesh.ops.recalc_face_normals(bm, faces=bm.faces)
    bm.to_mesh(me); bm.free()
    o = bpy.data.objects.new('hull', me); bpy.context.scene.collection.objects.link(o)
    o.data.materials.append(m)
    o.data.materials.append(mat('boot', (0.03, 0.03, 0.03), 0.5))
    for p_ in o.data.polygons:
        if p_.center.z < 0.6:
            p_.material_index = 1
    for p_ in o.data.polygons:
        p_.use_smooth = False
    return o


def turret(x, z, r, m, guns=2, length=None, facing=0.0, elev=0.05):
    length = length or r * 3.2
    parts = [cyl((x, 0, z + r * 0.35), r, r * 0.7, m, verts=20, r2=r * 0.9)]
    for g in range(guns):
        off = (g - (guns - 1) / 2) * r * 0.45
        dx, dy = math.cos(facing), math.sin(facing)
        sx = x + dx * r * 0.6 - dy * off; sy = dy * r * 0.6 + dx * off
        ex = sx + dx * length; ey = sy + dy * length
        parts.append(beam((sx, sy, z + r * 0.4), (ex, ey, z + r * 0.4 + length * elev), r * 0.09, m, square=False))
    return parts


def warship(kind, m, m_dark, seed=0):
    r = random.Random(seed)
    P = []
    if kind == 'battleship':
        L, B, dr, fb = 200, 30, 9, 8
        P.append(hull(L, B, dr, fb, m, bow_rise=3))
        P.append(box((10, 0, fb + 3), (70, 18, 6), m))                 # citadel deck
        P.append(box((22, 0, fb + 9), (18, 12, 6), m))                 # bridge block
        P.append(box((26, 0, fb + 14), (10, 9, 5), m))
        P.append(box((27, 0, fb + 18), (6, 6, 3), m_dark))            # bridge windows band
        P.append(cyl((28, 0, fb + 28), 1.0, 22, m, verts=8))           # tower mast
        P.append(box((28, 0, fb + 34), (4, 5, 3), m))                  # director
        P.append(beam((28, 0, fb + 38), (28, 0, fb + 46), 0.35, m, square=False))
        P.append(cyl((-2, 0, fb + 13), 4.2, 14, m, verts=18, r2=3.8, rot=(0, -0.1, 0)))   # funnel
        P.append(cyl((-2.6, 0, fb + 20.2), 4.0, 0.6, m_dark, verts=18, rot=(0, -0.1, 0)))
        P.append(cyl((-22, 0, fb + 16), 0.7, 20, m, verts=8))          # main mast
        P.append(beam((-22, 0, fb + 22), (-22, 6, fb + 8), 0.35, m, square=False))
        P.append(beam((-22, 0, fb + 22), (-22, -6, fb + 8), 0.35, m, square=False))
        P.append(box((-18, 0, fb + 8), (14, 12, 4), m))
        P += turret(62, fb + 1.5, 6.5, m, guns=3, facing=0)
        P += turret(46, fb + 5.5, 6.5, m, guns=3, facing=0, length=19)
        P += turret(-46, fb + 5.5, 6.5, m, guns=3, facing=math.pi, length=19)
        P += turret(-64, fb + 0.5, 6.5, m, guns=3, facing=math.pi)
        for sx in (-1, 1):
            for k in range(4):
                P += [cyl((-8 + k * 9, sx * 11, fb + 7.5), 1.6, 1.4, m, verts=12)]
                P.append(beam((-8 + k * 9, sx * 11, fb + 8), (-8 + k * 9 + 5, sx * 13, fb + 8.6), 0.18, m, square=False))
            for k in range(3):
                P.append(sphere((-14 + k * 7, sx * 9.5, fb + 7.4), 1, m_dark, scale=(3.0, 0.9, 0.6), seg=10))
    elif kind == 'cruiser':
        L, B, dr, fb = 170, 19, 6, 7
        P.append(hull(L, B, dr, fb, m, bow_rise=3))
        P.append(box((15, 0, fb + 3), (40, 13, 6), m))
        P.append(box((28, 0, fb + 8), (12, 9, 5), m))
        P.append(box((30, 0, fb + 11.5), (6, 7, 2.5), m_dark))
        P.append(cyl((31, 0, fb + 22), 0.6, 22, m, verts=8))
        P.append(beam((31, 0, fb + 25), (31, 0, fb + 2), 0.3, m))
        for fx in (5, -10):
            P.append(cyl((fx, 0, fb + 11), 2.6, 12, m, verts=16, rot=(0, -0.12, 0)))
            P.append(cyl((fx - 0.75, 0, fb + 17), 2.5, 0.5, m_dark, verts=16, rot=(0, -0.12, 0)))
        P.append(cyl((-30, 0, fb + 12), 0.5, 18, m, verts=8))
        P += turret(55, fb + 1.0, 4.2, m, guns=2, facing=0)
        P += turret(42, fb + 4.0, 4.2, m, guns=2, facing=0, length=12)
        P += turret(-45, fb + 4.0, 4.2, m, guns=2, facing=math.pi, length=12)
        P += turret(-58, fb + 1.0, 4.2, m, guns=2, facing=math.pi)
        P.append(box((-30, 0, fb + 3), (16, 10, 6), m))
    else:  # destroyer
        L, B, dr, fb = 105, 10.5, 3.5, 4.5
        P.append(hull(L, B, dr, fb, m, bow_rise=2.5))
        P.append(box((24, 0, fb + 2.5), (12, 7, 5), m))
        P.append(box((25, 0, fb + 6), (7, 6, 2.5), m_dark))
        P.append(cyl((19, 0, fb + 15), 0.35, 20, m, verts=8))
        P.append(beam((19, 0, fb + 14), (18, 0, fb + 3), 0.2, m))
        for fx in (8, -4):
            P.append(cyl((fx, 0, fb + 6), 1.7, 9, m, verts=14, rot=(0, -0.12, 0)))
        P.append(box((2, 0, fb + 1.2), (30, 5, 2.4), m))
        P += turret(40, fb + 0.3, 1.8, m, guns=1, facing=0, length=6)
        P += turret(33, fb + 2.0, 1.8, m, guns=1, facing=0, length=6)
        P += turret(-30, fb + 2.0, 1.8, m, guns=1, facing=math.pi, length=6)
        P += turret(-40, fb + 0.3, 1.8, m, guns=1, facing=math.pi, length=6)
        for k in range(2):
            P.append(cyl((-12 - k * 9, 0, fb + 1.4), 1.6, 1.0, m, verts=12))
            for q in (-0.8, 0, 0.8):
                P.append(beam((-12 - k * 9 - 3, q, fb + 2), (-12 - k * 9 + 3, q, fb + 2), 0.3, m, square=False))
    return join(P, kind)


# =========================================================================== aircraft
def loft(sections, m, name='loft', cap=True):
    """sections: list of (x, cy, cz, ry, rz) ellipses along X."""
    import bmesh
    me = bpy.data.meshes.new(name); bm = bmesh.new(); seg = 16
    rings = []
    for (x, cy, cz, ry, rz) in sections:
        rings.append([bm.verts.new((x, cy + ry * math.cos(2 * math.pi * k / seg), cz + rz * math.sin(2 * math.pi * k / seg))) for k in range(seg)])
    for i in range(len(rings) - 1):
        for k in range(seg):
            kk = (k + 1) % seg
            bm.faces.new((rings[i][k], rings[i][kk], rings[i + 1][kk], rings[i + 1][k]))
    if cap:
        bm.faces.new(rings[0][::-1]); bm.faces.new(rings[-1])
    bmesh.ops.recalc_face_normals(bm, faces=bm.faces)
    bm.to_mesh(me); bm.free()
    o = bpy.data.objects.new(name, me); bpy.context.scene.collection.objects.link(o)
    o.data.materials.append(m)
    for p_ in o.data.polygons:
        p_.use_smooth = True
    return o


def wing_panel(root_x, root_c, tip_x, tip_c, span, z, dihedral, m, t=0.18):
    """Tapered wing from y=0 to y=span (right side). x = leading edge positions (nose at +X)."""
    import bmesh
    me = bpy.data.meshes.new('wing'); bm = bmesh.new()
    def sec(xle, c, y, zz):
        th = c * t * 0.5
        pts = [(xle, zz), (xle - c * 0.25, zz + th), (xle - c, zz), (xle - c * 0.25, zz - th * 0.4)]
        return [bm.verts.new((px, y, pz)) for px, pz in pts]
    a = sec(root_x, root_c, 0, z)
    b = sec(tip_x, tip_c, span, z + span * dihedral)
    for k in range(4):
        kk = (k + 1) % 4
        bm.faces.new((a[k], a[kk], b[kk], b[k]))
    bm.faces.new(a[::-1]); bm.faces.new(b)
    bmesh.ops.recalc_face_normals(bm, faces=bm.faces)
    bm.to_mesh(me); bm.free()
    o = bpy.data.objects.new('wing', me); bpy.context.scene.collection.objects.link(o)
    o.data.materials.append(m)
    return o


def mirror_y(o):
    c = o.copy(); c.data = o.data.copy(); bpy.context.scene.collection.objects.link(c)
    c.scale = (1, -1, 1)
    bpy.context.view_layer.objects.active = c
    bpy.ops.object.select_all(action='DESELECT'); c.select_set(True)
    bpy.ops.object.transform_apply(location=False, rotation=False, scale=True)
    # flip normals after negative scale
    import bmesh
    bm = bmesh.new(); bm.from_mesh(c.data); bmesh.ops.reverse_faces(bm, faces=bm.faces); bm.to_mesh(c.data); bm.free()
    return c


def fighter(m, m_dark, m_glass, m_tyre):
    """1930s low-wing monoplane, nose at +X, wheels on z=0 (tail-down attitude applied)."""
    P = []
    secs = [(4.4, 0, 0, 0.55, 0.6), (4.0, 0, 0, 0.62, 0.66), (3.0, 0, 0.02, 0.62, 0.68), (1.5, 0, 0.05, 0.58, 0.7),
            (0.0, 0, 0.08, 0.5, 0.65), (-2.0, 0, 0.1, 0.36, 0.48), (-3.8, 0, 0.14, 0.2, 0.3), (-4.6, 0, 0.18, 0.06, 0.1)]
    P.append(loft(secs, m))
    P.append(cyl((4.42, 0, 0), 0.5, 0.06, m_dark, rot=(0, math.pi / 2, 0), verts=20))
    P.append(cyl((4.6, 0, 0), 0.14, 0.4, m_dark, rot=(0, math.pi / 2, 0), verts=12, r2=0.02))
    for k in range(3):
        a = k * 2 * math.pi / 3 + 0.4
        P.append(box((4.55, math.cos(a) * 0.75, math.sin(a) * 0.75), (0.04, 0.2, 1.5), m_dark, rot=(-a + math.pi / 2, 0, 0)))
    # canopy
    P.append(sphere((0.6, 0, 0.62), 1, m_glass, scale=(1.1, 0.36, 0.34), seg=14))
    P.append(loft([(0.2, 0, 0.55, 0.3, 0.25), (-1.8, 0, 0.45, 0.12, 0.1)], m))
    # wings
    w = wing_panel(2.2, 2.6, 0.9, 1.1, 5.4, -0.35, 0.09, m)
    P += [w, mirror_y(w)]
    # tail
    tp = wing_panel(-3.6, 1.2, -4.0, 0.6, 1.8, 0.2, 0.0, m)
    P += [tp, mirror_y(tp)]
    fin = prism([(-3.5, 0.25), (-4.7, 0.25), (-4.75, 1.5), (-4.3, 1.55)], 0.08, m, axis='y')
    P.append(fin)
    # landing gear (struts + wheels), tail wheel
    for sy in (-1.6, 1.6):
        P.append(beam((1.6, sy, -0.4), (1.8, sy * 1.05, -1.85), 0.07, m_dark, square=False))
        P.append(torus((1.8, sy * 1.05, -1.95), 0.3, 0.13, m_tyre, rot=(math.pi / 2, 0, 0)))
    P.append(torus((-4.4, 0, -0.15), 0.12, 0.05, m_tyre, rot=(math.pi / 2, 0, 0)))
    o = join(P, 'fighter')
    # tail-down attitude: rotate about the main wheels so the tail wheel touches the ground
    pitch = math.atan2(-0.15 + 1.95 - 0.13 + 0.17, 6.2)
    o.rotation_euler = (0, -pitch, 0)
    bpy.ops.object.select_all(action='DESELECT'); o.select_set(True); bpy.context.view_layer.objects.active = o
    bpy.ops.object.transform_apply(location=False, rotation=True, scale=False)
    zmin = min((o.matrix_world @ v.co).z for v in o.data.vertices)
    o.location.z -= zmin
    bpy.ops.object.transform_apply(location=True, rotation=False, scale=False)
    return o


# =========================================================================== AIR
def scene_air():
    begin(128)
    sun_dir = (0.75, 0.62, 0.09)
    world(sky=lambda n, l: gradient_sky(n, l, (1.0, 0.8, 0.58), (0.32, 0.38, 0.5), sun_dir=sun_dir,
                                        sun_col=(20.0, 14.0, 7.0), sun_size=0.04, sun_power=5.0), strength=0.9)
    rnd = random.Random(21)
    grass = mat('airgrass', (0.1, 0.12, 0.06), 0.95, noise=0.5, noise_scale=0.6, bump=0.5)
    ground(4000, grass)
    m = mat('dope', (0.25, 0.26, 0.22), 0.45, noise=0.2, noise_scale=0.5)
    dk = mat('engine', (0.03, 0.03, 0.03), 0.4)
    gl = mat('glass', (0.02, 0.02, 0.025), 0.05, spec=1.0)
    ty = mat('tyre', (0.015, 0.015, 0.015), 0.8)
    f = hide_template(fighter(m, dk, gl, ty))
    # a line of aircraft angled to the camera, receding to the right
    for k in range(9):
        x = -6 + k * 13.5; y = 22 + k * 11
        instance(f, (x, y, 0), rz=math.radians(-150) + rnd.uniform(-0.03, 0.03))
    # hangars behind, arched roofs
    hang = mat('hangar', (0.14, 0.13, 0.12), 0.8)
    for k, (hx, hy) in enumerate([(-80, 260), (-20, 280), (40, 300)]):
        cyl((hx, hy, 0), 22, 50, hang, rot=(math.pi / 2, 0, 0), verts=32)
    box((150, 330, 6), (40, 25, 12), hang)
    # windsock mast and fuel bowser
    wood = mat('mast', (0.1, 0.09, 0.08), 0.8)
    cyl((-30, 120, 6), 0.12, 12, wood, verts=8)
    cyl((-29.2, 120, 11.6), 0.4, 1.8, mat('sock', (0.6, 0.58, 0.55), 0.9), r2=0.25, rot=(0, math.pi / 2 - 0.4, 0), verts=12)
    # ground crew near the first aircraft
    coat = mat('overall', (0.13, 0.12, 0.1), 0.9)
    t1 = hide_template(figure('crew', m_cloth=coat, hat='flatcap', rifle=False, pack=False, stride=0.0, arms='down'))
    t2 = hide_template(figure('pilot', m_cloth=mat('flightsuit', (0.2, 0.17, 0.12), 0.8), hat='bare', rifle=False, pack=False, stride=0.4))
    instance(t1, (-1.5, 15, 0), rz=math.radians(160))
    instance(t2, (2.5, 13.0, 0), rz=math.radians(200))
    instance(t1, (12, 30, 0), rz=math.radians(120))
    # distant tree line
    tl = mat('treeline', (0.05, 0.05, 0.04), 0.9)
    for k in range(120):
        a = rnd.uniform(-1.4, 1.4); dist = rnd.uniform(500, 700)
        sphere((math.sin(a) * dist, math.cos(a) * dist, 0), rnd.uniform(8, 16), tl, scale=(1.6, 1, 1.3), seg=10)
    vol(volume_box, (0, 300, 2.5), (1400, 1000, 5), density=0.004, anisotropy=0.7, color=(1, 0.95, 0.9))
    vol(volume_box, (0, 300, 26), (1400, 1000, 40), density=0.0003, anisotropy=0.7, color=(1, 0.95, 0.9))
    sun_towards((-sun_dir[0], -sun_dir[1], -sun_dir[2]), strength=4.0, color=(1, 0.78, 0.55), angle=1.5)
    camera((-16, -6, 1.7), (24, 60, 2.6), lens=36)
    finish('air', fog_rgb=(0.92, 0.82, 0.68), fog_dist=900, fog_start=40, fog_max=0.7, contrast=1.12, halation=0.3, sepia=0.6)


# =========================================================================== INDUSTRY
def scene_industry():
    begin(160)
    world(color=(0.55, 0.57, 0.6), strength=0.6)
    rnd = random.Random(8)
    Wd, Ln, Hh = 32, 160, 20
    steel = mat('steel', (0.06, 0.06, 0.06), 0.5, metal=0.6, noise=0.3, noise_scale=0.5)
    wall = mat('brick', (0.16, 0.13, 0.11), 0.9, noise=0.6, noise_scale=0.8, bump=0.2)
    floor = mat('floor', (0.12, 0.11, 0.1), 0.55, noise=0.7, noise_scale=0.3, bump=0.2)
    plane((0, Ln / 2, 0), (Wd + 20, Ln + 40), floor)
    # side walls with tall window bays (holes let daylight in)
    for sx in (-1, 1):
        x = sx * Wd / 2
        for k in range(16):
            y = k * 10
            box((x + sx * 0.4, y, Hh / 2), (0.8, 2.5, Hh), wall)                  # piers
            box((x + sx * 0.4, y + 5, 2), (0.8, 7.6, 4), wall)                    # sill wall
            box((x + sx * 0.4, y + 5, Hh - 1.5), (0.8, 7.6, 3), wall)             # head wall
            # window mullions
            for q in (-2, 0, 2):
                box((x + sx * 0.4, y + 5 + q, 10), (0.3, 0.12, 12), steel)
            for zq in (7, 10, 13):
                box((x + sx * 0.4, y + 5, zq), (0.3, 7.6, 0.12), steel)
    box((0, Ln + 2, Hh / 2), (Wd + 2, 1, Hh), wall)
    box((0, -12, Hh / 2), (Wd + 2, 1, Hh), wall)
    # roof: two slopes with a long open skylight ridge, trusses every 10 m
    for sx in (-1, 1):
        box((sx * (Wd / 4 + 1.5), Ln / 2 - 5, Hh + 3), (Wd / 2 - 3, Ln + 20, 0.3), steel, rot=(0, sx * -0.3, 0))
        # skylight glazing bars
    for k in range(17):
        y = k * 10
        for sx in (-1, 1):
            beam((sx * Wd / 2, y, Hh), (0, y, Hh + 5.5), 0.25, steel)
            for q in range(1, 5):
                xq = sx * Wd / 2 * (1 - q / 5)
                beam((xq, y, Hh), (xq, y, Hh + 5.5 * q / 5), 0.08, steel)
                beam((xq, y, Hh), (sx * Wd / 2 * (1 - (q + 1) / 5), y, Hh + 5.5 * (q + 1) / 5), 0.06, steel)
        beam((-Wd / 2, y, Hh), (Wd / 2, y, Hh), 0.2, steel)
        for sx in (-1, 1):
            box((sx * (Wd / 2 - 1), y, Hh / 2), (0.6, 0.6, Hh), steel)       # columns
    for k in range(40):
        beam((-1.2, k * 4 - 10, Hh + 5.2), (1.2, k * 4 - 10, Hh + 5.2), 0.05, steel)
    # crane rails and two gantry cranes
    for sx in (-1, 1):
        box((sx * (Wd / 2 - 1.8), Ln / 2, Hh - 4), (0.8, Ln + 10, 1.2), steel)
    for cy in (40, 95):
        box((0, cy, Hh - 3), (Wd - 3, 1.4, 1.8), steel)
        box((0, cy + 3, Hh - 3), (Wd - 3, 1.4, 1.8), steel)
        box((3, cy + 1.5, Hh - 1.6), (4, 5, 2), steel)
        beam((3, cy + 1.5, Hh - 3), (3, cy + 1.5, 8), 0.04, steel, square=False)
    # load hanging from the near crane: a big boiler shell
    shell = mat('shell', (0.18, 0.17, 0.16), 0.4, metal=0.7, noise=0.4)
    cyl((3, 41.5, 6.5), 2.6, 9, shell, rot=(0, math.pi / 2, 0), verts=32)
    # rows of shells and machine tools on the floor
    for k in range(14):
        y = 15 + k * 9
        for sx in (-1, 1):
            if rnd.random() < 0.8:
                cyl((sx * 9, y, 1.6), 1.6, 6, shell, rot=(math.pi / 2, 0, 0), verts=24)
            box((sx * 12.5, y + 4, 1.0), (2.5, 3.5, 2), steel)
            box((sx * 12.5, y + 4, 2.4), (1.2, 1.2, 0.8), steel)
    # artillery barrels on trestles along the left aisle
    for k in range(5):
        cyl((-4.5 + k * 1.1, 14, 1.4), 0.32, 11, shell, rot=(math.pi / 2, 0, 0), verts=20, r2=0.24)
    box((-2.3, 10, 0.6), (6.5, 0.4, 1.2), steel); box((-2.3, 18, 0.6), (6.5, 0.4, 1.2), steel)
    # welding at the shell under the crane: glow + sparks
    weld = (1.6, 36.5, 3.0)
    point(weld, 4000, color=(1.0, 0.75, 0.45), radius=0.05)
    spark = emission_mat('spark', (1.0, 0.8, 0.5), 60)
    for k in range(140):
        a = rnd.uniform(0, 2 * math.pi); el = rnd.uniform(-0.2, 1.2); L_ = rnd.uniform(0.15, 1.8)
        d = (math.cos(a) * math.cos(el), math.sin(a) * math.cos(el) * 0.6 - 0.4, math.sin(el) - 0.3 * L_)
        st = (weld[0] + d[0] * rnd.uniform(0, 1.5), weld[1] + d[1] * rnd.uniform(0, 1.5), max(0.05, weld[2] + d[2] * rnd.uniform(0, 1.5)))
        en = (st[0] + d[0] * L_ * 0.25, st[1] + d[1] * L_ * 0.25, max(0.02, st[2] + d[2] * L_ * 0.25 - 0.05))
        beam(st, en, 0.006, spark, square=False)
    for k in range(60):
        sphere((weld[0] + rnd.uniform(-2.5, 2.5), weld[1] + rnd.uniform(-2, 1), 0.02), 0.025, spark, seg=6)
    # second welding spot further down
    weld2 = (-8, 78, 2.2)
    point(weld2, 2500, color=(1.0, 0.75, 0.45), radius=0.05)
    for k in range(60):
        a = rnd.uniform(0, 2 * math.pi); L_ = rnd.uniform(0.2, 1.2)
        st = (weld2[0] + math.cos(a) * rnd.uniform(0, 1), weld2[1] + math.sin(a) * rnd.uniform(0, 1), weld2[2] + rnd.uniform(-1, 0.6))
        beam(st, (st[0] + math.cos(a) * L_ * 0.3, st[1] + math.sin(a) * L_ * 0.3, st[2] - L_ * 0.2), 0.006, spark, square=False)
    # workers: welder crouched at the shell, others walking, all small and dark
    coat = mat('workcoat', (0.05, 0.05, 0.05), 0.9)
    t1 = hide_template(figure('w', m_cloth=coat, hat='flatcap', rifle=False, pack=False, stride=0.0, arms='forward'))
    t2 = hide_template(figure('w2', m_cloth=coat, hat='flatcap', rifle=False, pack=False, stride=0.45))
    t3 = hide_template(figure('w3', m_cloth=coat, hat='cap', rifle=False, pack=False, stride=0.0, arms='hips'))
    instance(t1, (2.4, 35.3, 0), rz=math.radians(200), scale=0.95)
    instance(t3, (-2.0, 30, 0), rz=math.radians(160))
    instance(t2, (5.5, 24, 0), rz=math.radians(185))
    instance(t2, (-4, 58, 0), rz=math.radians(10))
    instance(t1, (-7.2, 77, 0), rz=math.radians(120))
    instance(t3, (6, 70, 0), rz=math.radians(170))
    # haze inside the hall to catch the light shafts
    vol(volume_box, (0, Ln / 2, Hh / 2 + 2), (Wd + 2, Ln + 20, Hh + 6), density=0.018, anisotropy=0.6, color=(1, 0.97, 0.92))
    sun_towards((-0.55, 0.25, -0.8), strength=7.0, color=(1, 0.93, 0.82), angle=1.0)
    camera((1.5, -9, 6.5), (0, 80, 7.0), lens=30)
    finish('industry', contrast=1.2, halation=0.35, sepia=0.55, vignette=0.5)


# =========================================================================== DIPLOMACY
def wall_with_windows(axis, at, lo, hi, height, wins, m, thick=0.6, sill=1.0, top=None):
    """Wall along one axis with rectangular openings. wins: list of (centre, width, sill, head)."""
    parts = []
    edges = [lo]
    for c, w, s_, h_ in sorted(wins):
        edges += [c - w / 2, c + w / 2]
    edges.append(hi)
    for i in range(0, len(edges), 2):
        a, b = edges[i], edges[i + 1]
        if b - a > 0.01:
            c = (a + b) / 2
            parts.append(box((at, c, height / 2) if axis == 'x' else (c, at, height / 2),
                             (thick, b - a, height) if axis == 'x' else (b - a, thick, height), m))
    for c, w, s_, h_ in wins:
        for z0, z1 in ((0, s_), (h_, height)):
            if z1 - z0 > 0.01:
                parts.append(box((at, c, (z0 + z1) / 2) if axis == 'x' else (c, at, (z0 + z1) / 2),
                                 (thick, w, z1 - z0) if axis == 'x' else (w, thick, z1 - z0), m))
    return parts


def scene_diplomacy():
    begin(160)
    world(color=(0.9, 0.92, 0.95), strength=2.5)
    rnd = random.Random(4)
    Wd, Ln, Hh = 18, 44, 13
    plaster = mat('plaster', (0.55, 0.52, 0.47), 0.8, noise=0.2, noise_scale=0.3)
    parquet = mat('parquet', (0.16, 0.1, 0.06), 0.25, noise=0.5, noise_scale=3, bump=0.05)
    wood = mat('table', (0.08, 0.05, 0.03), 0.3)
    cloth = mat('baize', (0.12, 0.13, 0.1), 0.9)
    gilt = mat('gilt', (0.6, 0.45, 0.2), 0.35, metal=0.9)
    plane((0, Ln / 2, 0), (Wd, Ln + 4), parquet)
    plane((0, Ln / 2, Hh), (Wd, Ln + 4), plaster, rot=(math.pi, 0, 0))
    # far wall with three tall windows; left wall with windows; right wall plain with pilasters
    wins = [(-5, 2.6, 1.2, 9.5), (0, 2.6, 1.2, 9.5), (5, 2.6, 1.2, 9.5)]
    wall_with_windows('y', Ln, -Wd / 2, Wd / 2, Hh, wins, plaster)
    wall_with_windows('x', -Wd / 2, -2, Ln, Hh, [(6 + k * 9, 2.4, 1.2, 9) for k in range(4)], plaster)
    box((Wd / 2, Ln / 2, Hh / 2), (0.6, Ln + 4, Hh), plaster)
    box((0, -2, Hh / 2), (Wd, 0.6, Hh), plaster)
    # window glazing bars
    for c, w, s_, h_ in wins:
        for q in (-0.45, 0.45):
            box((c + q, Ln, (s_ + h_) / 2), (0.08, 0.2, h_ - s_), wood)
        for zq in (3.5, 6, 8):
            box((c, Ln, zq), (w, 0.2, 0.08), wood)
    # pilasters and cornice
    for k in range(6):
        y = 1.5 + k * 8.5
        box((Wd / 2 - 0.5, y, Hh / 2), (0.6, 1.0, Hh), plaster)
        box((-Wd / 2 + 0.5, y + 4, Hh / 2), (0.6, 1.0, Hh), plaster)
    box((0, Ln / 2, Hh - 0.4), (Wd - 0.4, Ln, 0.6), plaster)
    # long table with cloth, papers, ink stands
    T0, T1 = 4, 34
    box((0, (T0 + T1) / 2, 0.76), (2.6, T1 - T0, 0.06), cloth)
    box((0, (T0 + T1) / 2, 0.4), (2.4, T1 - T0 - 0.2, 0.7), wood)
    paper = mat('paper', (0.85, 0.83, 0.78), 0.8)
    ink = mat('ink', (0.02, 0.02, 0.02), 0.2)
    # seated delegates along both sides
    suit = mat('suit', (0.03, 0.03, 0.035), 0.7)
    sitter = hide_template(figure('sit', m_cloth=suit, pose='sit', arms='forward', hat='bare', rifle=False, pack=False, lean=0.25))
    sitter2 = hide_template(figure('sit2', m_cloth=suit, pose='sit', arms='down', hat='bare', rifle=False, pack=False, lean=0.05))
    chair = hide_template(join([box((0, 0.25, 0.47), (0.55, 0.55, 0.08), wood), box((0, 0.5, 0.95), (0.55, 0.08, 1.0), wood),
                                cyl((0, 0.5, 1.5), 0.3, 0.08, gilt, rot=(math.pi / 2, 0, 0), verts=12)] +
                               [box((sx * 0.24, 0.25 + sy * 0.22, 0.22), (0.05, 0.05, 0.45), wood) for sx in (-1, 1) for sy in (-1, 1)]))
    for k in range(10):
        y = T0 + 1.6 + k * 2.9
        for side in (-1, 1):
            x = side * 1.75
            rz = -side * math.pi / 2  # face the table
            instance(chair, (x, y, 0), rz=rz)
            instance(sitter if rnd.random() < 0.6 else sitter2, (x - side * 0.12, y, 0), rz=rz, scale=rnd.uniform(0.95, 1.05))
            plane((side * 0.75, y + rnd.uniform(-.2, .2), 0.795), (0.42, 0.6), paper, rot=(0, 0, rnd.uniform(-0.2, 0.2)))
            if rnd.random() < 0.5:
                cyl((side * 0.95, y + 0.5, 0.83), 0.05, 0.08, ink, verts=10)
    # head of the table at the far end: an empty grand chair silhouetted against the windows
    instance(chair, (0, T1 + 0.8, 0), rz=0, scale=1.25)
    # near end: two standing delegates seen from behind, one bending to sign
    stand = figure('stand', m_cloth=suit, stride=0.0, hat='bare', arms='forward', rifle=False, pack=False, lean=0.45, coat_len=0.15)
    stand.location = (0.35, T0 - 0.45, 0); stand.rotation_euler = (0, 0, math.pi)
    stand2 = figure('stand2', m_cloth=suit, stride=0.0, hat='bare', arms='down', rifle=False, pack=False, coat_len=0.15)
    stand2.location = (-1.2, T0 - 1.2, 0); stand2.rotation_euler = (0, 0, math.pi + 0.25)
    plane((0.3, T0 + 0.35, 0.795), (0.5, 0.65), paper)
    cyl((0.55, T0 + 0.45, 0.8), 0.006, 0.16, ink, rot=(0.6, 0.6, 0), verts=6)
    # chandeliers
    for y in (12, 26):
        cyl((0, y, Hh - 1.5), 0.03, 3, gilt, verts=6)
        torus((0, y, Hh - 3.2), 1.1, 0.05, gilt)
        torus((0, y, Hh - 2.7), 0.7, 0.04, gilt)
        for k in range(12):
            a = k * math.pi / 6
            sphere((math.cos(a) * 1.1, y + math.sin(a) * 1.1, Hh - 3.0), 0.07, emission_mat('bulb', (1, 0.85, 0.6), 8), seg=8)
        point((0, y, Hh - 3.1), 200, color=(1, 0.8, 0.55), radius=0.8)
    # portraits frames on the right wall (blank, dark canvases)
    for k in range(3):
        box((Wd / 2 - 0.35, 9 + k * 10, 5.5), (0.08, 2.4, 3.0), gilt)
        box((Wd / 2 - 0.4, 9 + k * 10, 5.5), (0.06, 2.1, 2.7), mat('canvasdark', (0.06, 0.05, 0.04), 0.6))
    vol(volume_box, (0, Ln / 2, Hh / 2), (Wd - 0.2, Ln + 3, Hh - 0.2), density=0.025, anisotropy=0.65, color=(1, 0.97, 0.92))
    sun_towards((0.3, -0.9, -0.33), strength=12.0, color=(1, 0.93, 0.82), angle=1.0)
    camera((0.7, -0.6, 1.75), (0, 30, 1.6), lens=32, focus=4.6, fstop=2.8)
    finish('diplomacy', contrast=1.15, halation=0.35, sepia=0.55, vignette=0.5)


# =========================================================================== CRISIS
def civic_building(cx, cy, m, m_dark, m_win, width=90, depth=24, height=20, cols=8, rnd=None):
    """Neoclassical front facing -Y: block, rows of lit windows, portico with columns, pediment, steps."""
    rnd = rnd or random.Random(0)
    fy = cy - depth / 2
    box((cx, cy, height / 2), (width, depth, height), m)
    box((cx, cy, height + 0.8), (width + 1.2, depth + 1.2, 1.6), m)          # cornice
    box((cx, cy, height + 2.4), (width - 2, depth - 2, 1.6), m)              # attic
    box((cx, cy, 1.5), (width + 0.8, depth + 0.8, 3), m)                     # plinth
    # windows: recessed dark panes, some lit
    for row, z in enumerate((6.5, 12.5, 17.0)):
        for k in range(22):
            x = cx - width / 2 + 4 + k * (width - 8) / 21
            if abs(x - cx) < 15:
                continue
            h = 3.6 if row < 2 else 2.2
            lit = rnd.random() < 0.55
            plane((x, fy - 0.02, z), (1.6, h), m_win if lit else m_dark, rot=(math.pi / 2, 0, 0))
            box((x, fy - 0.15, z + h / 2 + 0.3), (2.2, 0.3, 0.3), m)                 # lintel
            box((x, fy - 0.15, z - h / 2 - 0.15), (2.0, 0.35, 0.2), m)               # sill
    # portico
    pw = 28
    box((cx, fy - 4, 3.4), (pw + 2, 8, 0.8), m)
    for k in range(cols):
        x = cx - pw / 2 + 1 + k * (pw - 2) / (cols - 1)
        cyl((x, fy - 6.5, 3.8 + 7.5), 0.85, 15, m, r2=0.72, verts=20)
        box((x, fy - 6.5, 3.9), (2.0, 2.0, 0.4), m)
        box((x, fy - 6.5, 19.0), (2.1, 2.1, 0.6), m)
    box((cx, fy - 4, 19.8), (pw + 2, 8.5, 1.4), m)
    prism([(fy - 8.3, 20.5), (fy + 0.2, 20.5), (fy - 4, 20.5)], 1, m, axis='x', at=cx)  # dummy (kept tiny)
    pd = prism([(cx - pw / 2 - 1, 20.5), (cx + pw / 2 + 1, 20.5), (cx, 26.5)], 8.5, m, axis='y', at=fy - 4)
    # doors lit behind the columns
    for k in (-1, 0, 1):
        plane((cx + k * 6, fy - 0.03, 7), (2.6, 6), m_win, rot=(math.pi / 2, 0, 0))
    for k in (-1, 0, 1):
        point((cx + k * 9, fy - 2.5, 9), 2500, color=(1, 0.8, 0.55), radius=1.0)
    # steps
    for k in range(8):
        box((cx, fy - 8.5 - k * 0.55, 3.0 - k * 0.4), (pw + 6 + k * 0.8, 1.2, 0.4), m)
    # flagless poles: none. dome on top
    cyl((cx, cy, height + 5), 8, 4, m, verts=32)
    sphere((cx, cy, height + 7), 7.6, m_dark, scale=(1, 1, 0.75), seg=24)


def scene_crisis():
    begin(160)
    world(sky=lambda n, l: gradient_sky(n, l, (0.95, 0.62, 0.38), (0.06, 0.08, 0.15)), strength=0.7)
    rnd = random.Random(12)
    stone = mat('civicstone', (0.32, 0.3, 0.27), 0.75, noise=0.35, noise_scale=0.15, bump=0.1)
    darkwin = mat('darkwin', (0.01, 0.01, 0.012), 0.2)
    litwin = emission_mat('litwin', (1.0, 0.78, 0.48), 6)
    civic_building(0, 60, stone, darkwin, litwin, rnd=rnd)
    cob = mat('cobbles', (0.07, 0.065, 0.06), 0.42, noise=0.6, noise_scale=4, bump=0.3)
    ground(800, cob)
    # flanking buildings
    for sx in (-1, 1):
        box((sx * 75, 40, 14), (50, 30, 28), mat('flank', (0.2, 0.19, 0.17), 0.8, noise=0.3))
        for k in range(8):
            for z in (6, 12, 18, 24):
                if rnd.random() < 0.4:
                    plane((sx * 75 - 20 * sx + rnd.uniform(-3, 3) + sx * k * 2, 25 - 0.05, z), (1.3, 2.4), litwin, rot=(math.pi / 2, 0, 0))
    # street lamps with glowing globes
    iron = mat('lampiron', (0.02, 0.02, 0.02), 0.5)
    glow = emission_mat('globe', (1.0, 0.85, 0.6), 25)
    for (x, y) in [(-24, 22), (24, 22), (-24, -2), (24, -2), (-40, 40), (40, 40), (-8, -14), (30, -20)]:
        cyl((x, y, 2.5), 0.12, 5, iron, verts=8)
        sphere((x, y, 5.3), 0.35, glow, seg=10)
        point((x, y, 5.3), 900, color=(1, 0.8, 0.55), radius=0.35)
    # the crowd: men in coats and hats, many holding newspapers, facing the building
    coats = [mat('c1', (0.04, 0.04, 0.04), 0.9), mat('c2', (0.08, 0.075, 0.07), 0.9), mat('c3', (0.12, 0.11, 0.1), 0.9)]
    tm = []
    for i in range(9):
        hat = ['fedora', 'flatcap', 'fedora', 'bare', 'fedora', 'flatcap', 'cap', 'fedora', 'bare'][i]
        arms = 'paper' if i % 2 == 0 else ['down', 'hips', 'down', 'swing'][i % 4]
        tm.append(hide_template(figure('crowd', m_cloth=coats[i % 3], hat=hat, rifle=False, pack=False, stride=0.0,
                                       coat_len=0.5 if i % 3 else 0.3, arms=arms, seed=i)))
    n = 0
    while n < 420:
        x = rnd.gauss(0, 18); y = rnd.uniform(-8, 38)
        if abs(x) > 40:
            continue
        # denser towards the steps
        if rnd.random() < (y + 8) / 60:
            continue
        rz = math.pi + math.atan2(-x, 60 - y) * 0.7 + rnd.uniform(-0.5, 0.5)
        instance(rnd.choice(tm), (x, y, 0), rz=rz, scale=rnd.uniform(0.93, 1.06))
        n += 1
    # a few on the steps and a car at the kerb
    for k in range(14):
        instance(rnd.choice(tm), (rnd.uniform(-13, 13), 38.5 + rnd.uniform(0, 3), 3.0 - 0.4 * rnd.randint(0, 4)), rz=rnd.uniform(0, 6.28))
    car = join([box((0, 0, 0.8), (1.8, 4.6, 0.9), iron), box((0, 0.3, 1.55), (1.6, 2.4, 0.8), iron)] +
               [torus((sx * 0.9, sy * 1.5, 0.38), 0.3, 0.12, iron, rot=(0, math.pi / 2, 0)) for sx in (-1, 1) for sy in (-1, 1)])
    car.location = (-34, 12, 0); car.rotation_euler = (0, 0, 0.1)
    vol(volume_box, (0, 40, 12), (200, 140, 24), density=0.006, anisotropy=0.5, color=(1, 0.95, 0.9))
    sun_towards((0.6, 0.5, -0.12), strength=0.6, color=(1, 0.6, 0.35), angle=3)
    camera((8, -32, 3.2), (0, 40, 11), lens=32)
    finish('crisis', fog_rgb=(0.3, 0.28, 0.3), fog_dist=500, fog_start=30, fog_max=0.6, contrast=1.15, halation=0.4, sepia=0.55)


# =========================================================================== UPRISING
def row_house_front(x_face, y0, y1, floors, m, m_dark, m_shut, side, rnd, fh=3.4):
    """A street front along Y at x=x_face; side=-1 for the left side of the street (faces +X)."""
    H = floors * fh + 1.2
    depth = 10
    box((x_face - side * depth / 2, (y0 + y1) / 2, H / 2), (depth, y1 - y0, H), m)
    box((x_face + side * 0.3, (y0 + y1) / 2, H + 0.2), (0.8, y1 - y0, 0.5), m)            # cornice
    n = int((y1 - y0) / 3.2)
    for f in range(floors):
        z = 1.5 + f * fh + (0.6 if f else 0.3)
        for k in range(n):
            y = y0 + 1.6 + k * (y1 - y0 - 3.2) / max(1, n - 1)
            if f == 0 and k % 3 == 1:
                plane((x_face + side * 0.02, y, 1.3), (1.4, 2.6), m_dark, rot=(math.pi / 2, 0, math.pi / 2))
                continue
            plane((x_face + side * 0.02, y, z + 0.9), (1.1, 1.9), m_dark, rot=(math.pi / 2, 0, math.pi / 2))
            box((x_face + side * 0.12, y, z + 2.0), (0.25, 1.6, 0.18), m)
            box((x_face + side * 0.12, y, z - 0.1), (0.3, 1.5, 0.12), m)
            if rnd.random() < 0.45:   # open shutters
                for q in (-1, 1):
                    box((x_face + side * 0.08, y + q * 0.85, z + 0.9), (0.06, 0.55, 1.95), m_shut)
            if f == 1 and rnd.random() < 0.3:   # small balcony
                box((x_face + side * 0.5, y, z - 0.15), (1.0, 1.8, 0.12), m_shut)
                for q in range(5):
                    box((x_face + side * 0.95, y - 0.8 + q * 0.4, z + 0.4), (0.04, 0.04, 1.0), m_shut)
                box((x_face + side * 0.95, y, z + 0.9), (0.05, 1.8, 0.05), m_shut)


def cart(x, y, rz, m, m_dark, tilt=0.0, rnd=None):
    P = [box((0, 0, 1.1), (1.5, 3.2, 0.12), m), box((0.75, 0, 1.4), (0.08, 3.2, 0.6), m), box((-0.75, 0, 1.4), (0.08, 3.2, 0.6), m),
         box((0, 1.6, 1.4), (1.5, 0.08, 0.6), m)]
    for sx in (-1, 1):
        P.append(torus((sx * 0.95, 0.3, 0.7), 0.65, 0.05, m_dark, rot=(0, math.pi / 2, 0), maj=24, mnr=6))
        for k in range(6):
            a = k * math.pi / 6
            P.append(beam((sx * 0.95, 0.3 + math.cos(a) * 0.65, 0.7 + math.sin(a) * 0.65), (sx * 0.95, 0.3 - math.cos(a) * 0.65, 0.7 - math.sin(a) * 0.65), 0.025, m))
        P.append(beam((sx * 0.4, -1.6, 1.05), (sx * 0.35, -3.6, 0.3 + 2.5 * (tilt > 0)), 0.05, m))
    o = join(P)
    o.location = (x, y, 0); o.rotation_euler = (tilt * 0.3, tilt, rz)
    return o


def scene_uprising():
    begin(160)
    world(color=(0.85, 0.82, 0.78), strength=1.5)
    rnd = random.Random(31)
    plaster = mat('oldplaster', (0.42, 0.39, 0.34), 0.85, noise=0.7, noise_scale=0.4, bump=0.3)
    plaster2 = mat('oldplaster2', (0.3, 0.28, 0.25), 0.85, noise=0.7, noise_scale=0.35, bump=0.3)
    dark = mat('winblack', (0.01, 0.01, 0.01), 0.3)
    shut = mat('shutter', (0.1, 0.09, 0.07), 0.8)
    cob = mat('cobbles2', (0.12, 0.11, 0.1), 0.5, noise=0.8, noise_scale=6, bump=0.6)
    ground(400, cob)
    Sw = 4.5
    seg = [(-10, 8, 5), (8, 22, 4), (22, 36, 5), (36, 50, 4), (50, 70, 5), (70, 95, 4)]
    for i, (a, b, fl) in enumerate(seg):
        row_house_front(-Sw, a, b, fl, plaster if i % 2 else plaster2, dark, shut, 1, rnd)
        row_house_front(Sw, a + 3, b + 3, fl + (i % 2), plaster2 if i % 2 else plaster, dark, shut, -1, rnd)
    # pavements
    for sx in (-1, 1):
        box((sx * (Sw - 0.8), 40, 0.08), (1.6, 120, 0.16), mat('kerb', (0.2, 0.19, 0.17), 0.7, noise=0.4))
    # the barricade across the street at y=26
    wood = mat('oldwood', (0.14, 0.11, 0.08), 0.85, noise=0.5, noise_scale=3)
    iron = mat('iron2', (0.03, 0.03, 0.03), 0.6)
    by = 17
    cart(-2.4, by, 1.35, wood, iron, tilt=0.5)
    cart(2.6, by + 0.5, -1.6, wood, iron, tilt=-0.2)
    box((0.3, by - 0.2, 1.0), (1.2, 0.7, 2.1), wood, rot=(0.0, 1.2, 0.3))             # wardrobe on its side
    box((-0.6, by + 0.6, 0.5), (2.2, 1.2, 1.0), wood, rot=(0, 0, 0.2))                 # chest
    for k in range(3):                                                                  # tables legs-up
        tx = rnd.uniform(-3, 3); ty = by + rnd.uniform(-0.8, 0.8)
        box((tx, ty, 1.9 + k * 0.4), (1.6, 0.9, 0.08), wood, rot=(rnd.uniform(-.3, .3), rnd.uniform(-.3, .3), rnd.uniform(0, 3)))
        for q in range(4):
            beam((tx + (q % 2 - 0.5) * 1.3, ty + (q // 2 - 0.5) * 0.7, 1.95 + k * 0.4), (tx + (q % 2 - 0.5) * 1.4, ty + (q // 2 - 0.5) * 0.8, 2.6 + k * 0.4), 0.04, wood)
    for k in range(6):                                                                  # second layer: planks, bedframe
        beam((rnd.uniform(-4, -1), by + rnd.uniform(-1, 1), rnd.uniform(0.5, 1.5)), (rnd.uniform(1, 4), by + rnd.uniform(-1, 1), rnd.uniform(2, 3.6)), 0.08, wood)
    for k in range(10):                                                                 # chairs, crates, barrels
        cx_ = rnd.uniform(-4, 4); cy_ = by + rnd.uniform(-1.2, 1.2); cz = rnd.uniform(0.3, 2.2)
        if k % 3 == 0:
            cyl((cx_, cy_, cz), 0.35, 0.9, wood, rot=(rnd.uniform(0, 1.5), 0, rnd.uniform(0, 3)), verts=14)
        else:
            box((cx_, cy_, cz), (rnd.uniform(.5, 1), rnd.uniform(.5, 1), rnd.uniform(.4, .9)), wood, rot=(rnd.random(), rnd.random(), rnd.random()))
    for k in range(40):                                                                 # paving stones heaped
        box((rnd.uniform(-4.2, 4.2), by - 1.5 + rnd.uniform(-0.6, 0.6), rnd.uniform(0.1, 0.6)), (0.3, 0.2, 0.18), cob, rot=(rnd.random(), rnd.random(), rnd.random()))
    box((-1.5, by - 0.9, 1.5), (2.0, 0.08, 3.4), wood, rot=(0.35, 0, 0.1))           # a door leaning
    box((1.6, by - 0.7, 1.2), (1.8, 0.3, 0.9), mat('mattress', (0.45, 0.42, 0.37), 0.9), rot=(0.5, 0.2, -0.1))
    # pulled-up paving: dark patch in front
    # figures: two carrying things towards the barricade, backs to us; two silhouettes on top
    coat = mat('rebelcoat', (0.05, 0.05, 0.05), 0.9)
    t1 = hide_template(figure('r1', m_cloth=coat, hat='flatcap', rifle=False, pack=False, stride=0.5, arms='forward'))
    t2 = hide_template(figure('r2', m_cloth=coat, hat='bare', rifle=True, pack=False, stride=0.0, arms='down'))
    instance(t1, (0.8, 11.0, 0), rz=math.pi + 0.1)
    box((0.85, 11.8, 1.1), (0.9, 0.5, 0.5), wood)
    instance(t2, (-2.8, 14.0, 0), rz=math.pi - 0.2)
    instance(t2, (1.9, by + 1.6, 1.2), rz=math.pi + 0.3)
    # overhead: lines across the street, hanging laundry gone; a lamp bracket
    for y in (12, 40):
        beam((-Sw, y, 7.5), (Sw, y + 1, 7.0), 0.01, iron, square=False)
    beam((Sw, 30, 5), (Sw - 1.2, 30, 5.2), 0.04, iron)
    cyl((Sw - 1.2, 30, 4.8), 0.18, 0.5, iron, r2=0.05, verts=8)
    # smoke drifting through the street, brighter beyond the barricade
    vol(volume_box, (0, 45, 9), (2 * Sw - 0.4, 90, 18), density=0.06, anisotropy=0.6, color=(0.95, 0.93, 0.9), noise=0.85, noise_scale=0.25)
    sun_towards((0.25, -0.85, -0.45), strength=6.0, color=(1, 0.95, 0.88), angle=2.0)
    camera((1.0, 1, 1.4), (-0.2, 40, 3.6), lens=30, focus=16, fstop=5.6)
    finish('uprising', contrast=1.18, halation=0.3, sepia=0.55, vignette=0.5)


# =========================================================================== RESEARCH
def drawing_texture(path, W=1024, H=720, seed=0, kind='plan'):
    """A technical drawing without any writing: aircraft plan and side views, circles, dimension lines."""
    rnd = random.Random(seed)
    img = np.ones((H, W), dtype=np.float32) * 0.92
    yy, xx = np.mgrid[0:H, 0:W]
    img -= (np.sin(xx * 0.05) * 0 + 0)  # plain paper

    def stamp(x, y, r=1.2, v=0.25):
        r = r * 2.6
        x0, x1 = int(max(0, x - r - 1)), int(min(W, x + r + 2)); y0, y1 = int(max(0, y - r - 1)), int(min(H, y + r + 2))
        if x0 >= x1 or y0 >= y1:
            return
        sub = img[y0:y1, x0:x1]
        d = np.sqrt((xx[y0:y1, x0:x1] - x) ** 2 + (yy[y0:y1, x0:x1] - y) ** 2)
        np.minimum(sub, np.where(d < r, v, 1.0), out=sub)

    def line(a, b, w=1.0, v=0.25, dash=0):
        n = int(max(abs(b[0] - a[0]), abs(b[1] - a[1])) * 0.7) + 1
        for i in range(n):
            if dash and (i // max(1, dash // 2)) % 2:
                continue
            t = i / max(1, n - 1)
            stamp(a[0] + (b[0] - a[0]) * t, a[1] + (b[1] - a[1]) * t, w, v)

    def ellipse(c, rx, ry, w=1.0, v=0.25, n=400):
        pts = [(c[0] + rx * math.cos(2 * math.pi * i / n), c[1] + ry * math.sin(2 * math.pi * i / n)) for i in range(n + 1)]
        for i in range(n):
            line(pts[i], pts[i + 1], w, v)

    # border
    for (a, b) in [((20, 20), (W - 20, 20)), ((W - 20, 20), (W - 20, H - 20)), ((W - 20, H - 20), (20, H - 20)), ((20, H - 20), (20, 20))]:
        line(a, b, 1.6, 0.2)
    line((W - 260, H - 20), (W - 260, H - 110), 1.2); line((W - 260, H - 110), (W - 20, H - 110), 1.2)
    # plan view of an aircraft
    cx, cy = W * 0.38, H * 0.42
    ellipse((cx, cy), 260, 28, 1.6)
    wing = [(cx + 60, cy), (cx + 30, cy - 250), (cx - 15, cy - 250), (cx - 60, cy), (cx - 15, cy + 250), (cx + 30, cy + 250), (cx + 60, cy)]
    for i in range(len(wing) - 1):
        line(wing[i], wing[i + 1], 1.4)
    tail = [(cx - 200, cy), (cx - 215, cy - 80), (cx - 245, cy - 80), (cx - 255, cy), (cx - 245, cy + 80), (cx - 215, cy + 80), (cx - 200, cy)]
    for i in range(len(tail) - 1):
        line(tail[i], tail[i + 1], 1.4)
    line((cx - 320, cy), (cx + 320, cy), 0.8, 0.4, dash=8)
    line((cx + 262, cy - 70), (cx + 262, cy + 70), 1.4)
    # dimension lines with arrow ticks
    for (a, b) in [((cx - 260, cy + 300), (cx + 260, cy + 300)), ((cx + 330, cy - 250), (cx + 330, cy + 250))]:
        line(a, b, 0.9, 0.35)
        for p_ in (a, b):
            line((p_[0] - 8, p_[1] - 8), (p_[0] + 8, p_[1] + 8), 0.9, 0.35)
    # side view / sections on the right
    sx, sy = W * 0.8, H * 0.3
    for r in (70, 52, 30, 12):
        ellipse((sx, sy), r, r, 1.0)
    for k in range(8):
        a = k * math.pi / 4
        line((sx, sy), (sx + math.cos(a) * 70, sy + math.sin(a) * 70), 0.7, 0.4)
    ellipse((sx, sy + 200), 90, 40, 1.2)
    line((sx - 120, sy + 200), (sx + 120, sy + 200), 0.7, 0.4, dash=6)
    # fine hatch blocks standing in for notes (no letters)
    for k in range(4):
        y = H - 95 + k * 18
        line((W - 245, y), (W - 40 - rnd.randint(0, 90), y), 0.6, 0.6)
    img = np.clip(img, 0, 1)
    rgb = np.stack([img * 0.93, img * 0.9, img * 0.82], -1)
    write_png(rgb, path)
    return path


def scene_research():
    begin(160)
    world(color=(0.75, 0.78, 0.82), strength=1.5)
    rnd = random.Random(17)
    floorm = mat('boards', (0.12, 0.09, 0.06), 0.6, noise=0.6, noise_scale=2, bump=0.1)
    wallm = mat('wallgrey', (0.35, 0.34, 0.31), 0.85, noise=0.25, noise_scale=0.5)
    wood = mat('bench', (0.18, 0.12, 0.07), 0.55, noise=0.4, noise_scale=4)
    iron = mat('iron3', (0.04, 0.04, 0.04), 0.5, metal=0.5)
    plane((0, 5, 0), (20, 20), floorm)
    # back wall with a big multi-pane window, left wall plain with shelves
    wall_with_windows('y', 9, -8, 8, 6, [(-2.0, 5.0, 1.1, 4.6)], wallm, thick=0.3)
    for k in range(1, 8):
        box((-2.0 - 2.5 + k * 5 / 8, 9, 2.85), (0.05, 0.32, 3.5), iron)
    for z in (2.0, 2.9, 3.8):
        box((-2.0, 9, z), (5.0, 0.32, 0.05), iron)
    box((-6, 5, 3), (0.3, 12, 6), wallm)
    box((6, 5, 3), (0.3, 12, 6), wallm)
    plane((0, 5, 6), (20, 20), wallm, rot=(math.pi, 0, 0))
    # shelves with rolled drawings and models on the left wall
    for z in (1.4, 2.2, 3.0):
        box((-5.6, 4.5, z), (0.5, 4, 0.05), wood)
        for k in range(6):
            cyl((-5.6, 3 + k * 0.5, z + 0.07), 0.05, 0.45, mat('roll', (0.75, 0.72, 0.65), 0.8), rot=(0, math.pi / 2, rnd.uniform(-.2, .2)), verts=10)
    # drawing table (tilted board) with the drawing on it
    tex = drawing_texture(os.path.join(SCRATCH, 'drawing.png'), seed=1)
    dm = image_mat('drawing', tex, rough=0.85)
    board = plane((0.6, 4.3, 1.08), (1.6, 1.12), dm, rot=(math.radians(18), 0, 0))
    box((0.6, 4.33, 1.06), (1.7, 1.2, 0.03), wood, rot=(math.radians(18), 0, 0))
    for sx in (-0.7, 1.9):
        beam((sx, 4.0, 0), (sx, 4.0, 0.9), 0.04, iron); beam((sx, 4.7, 0), (sx, 4.6, 1.2), 0.04, iron)
    # T-square and set square on the board
    box((0.5, 4.05, 1.02), (1.5, 0.05, 0.01), wood, rot=(math.radians(18), 0, 0))
    # workbench with the scale model of an aircraft
    box((-2.6, 5.0, 0.9), (2.4, 1.1, 0.08), wood)
    for sx in (-1, 1):
        for sy in (-1, 1):
            box((-2.6 + sx * 1.1, 5.0 + sy * 0.45, 0.45), (0.08, 0.08, 0.9), wood)
    mm = mat('modelwood', (0.55, 0.47, 0.36), 0.5)
    model = fighter(mm, mat('modeldark', (0.1, 0.08, 0.06), 0.5), mat('modelglass', (0.05, 0.05, 0.06), 0.1), mat('modelty', (0.05, 0.05, 0.05), 0.6))
    model.scale = (0.06, 0.06, 0.06); model.location = (1.55, 4.0, 1.12); model.rotation_euler = (0, 0, math.radians(150))
    box((1.6, 4.05, 0.86), (0.6, 0.5, 0.04), wood)
    cyl((1.55, 4.0, 0.95), 0.01, 0.18, iron, verts=6)
    # tools, paper sheets, a slide rule shape, a desk lamp
    paper = mat('paper2', (0.85, 0.83, 0.78), 0.8)
    for k in range(5):
        plane((-2.6 + rnd.uniform(-1, 1), 5.0 + rnd.uniform(-0.4, 0.4), 0.945 + k * 0.001), (0.3, 0.42), paper, rot=(0, 0, rnd.uniform(-1, 1)))
    box((-1.9, 4.7, 0.955), (0.5, 0.05, 0.01), wood)
    # hanging enamel lamps
    shade = mat('enamel', (0.2, 0.25, 0.2), 0.4)
    for (lx, ly) in [(0.5, 4.2), (-2.6, 5.0)]:
        beam((lx, ly, 6), (lx, ly, 2.4), 0.008, iron, square=False)
        cyl((lx, ly, 2.25), 0.35, 0.3, shade, r2=0.06, verts=24, cap=False)
        sphere((lx, ly, 2.15), 0.06, emission_mat('lampbulb', (1, 0.85, 0.6), 30), seg=8)
        spot((lx, ly, 2.2), (lx, ly, 0), 250, angle_deg=80, blend=0.6, color=(1, 0.82, 0.6), radius=0.08)
    # engineers bent over, backs to the camera
    shirt = mat('shirt', (0.5, 0.48, 0.44), 0.8)
    waist = mat('waistcoat', (0.06, 0.06, 0.06), 0.8)
    e1 = figure('eng1', m_cloth=shirt, stride=0.25, hat='bare', arms='forward', rifle=False, pack=False, lean=0.55)
    e1.location = (0.75, 3.4, 0); e1.rotation_euler = (0, 0, math.pi + 0.1)
    e2 = figure('eng2', m_cloth=waist, stride=0.0, hat='bare', arms='forward', rifle=False, pack=False, lean=0.35)
    e2.location = (-0.45, 3.5, 0); e2.rotation_euler = (0, 0, math.pi - 0.3)
    e3 = figure('eng3', m_cloth=mat('labcoat', (0.62, 0.6, 0.56), 0.85), stride=0.0, hat='bare', arms='forward', rifle=False, pack=False, lean=0.6, coat_len=0.45)
    e3.location = (-2.7, 4.25, 0); e3.rotation_euler = (0, 0, math.pi + 0.05)
    vol(volume_box, (0, 5, 3), (11.6, 8, 5.9), density=0.03, anisotropy=0.6)
    sun_towards((0.35, -0.8, -0.55), strength=5.0, color=(1, 0.95, 0.88), angle=2.0)
    camera((3.3, 1.2, 1.85), (0.3, 4.4, 1.0), lens=35, focus=3.9, fstop=3.2)
    finish('research', contrast=1.15, halation=0.3, sepia=0.55, vignette=0.5)


# =========================================================================== ELECTION
def ballot_box(x, y, z, rz, m, m_brass, m_dark, s=1.0):
    P = [box((0, 0, 0.2 * s), (0.5 * s, 0.38 * s, 0.4 * s), m, bevel=0.01),
         box((0, 0, 0.415 * s), (0.54 * s, 0.42 * s, 0.03 * s), m, bevel=0.005),
         box((0, 0, 0.432 * s), (0.2 * s, 0.025 * s, 0.01 * s), m_dark),                  # slot
         box((0, -0.192 * s, 0.33 * s), (0.06 * s, 0.01 * s, 0.07 * s), m_brass),         # lock plate
         box((0, -0.19 * s, 0.05 * s), (0.5 * s, 0.012 * s, 0.03 * s), m_brass),
         box((-0.15 * s, 0.2 * s, 0.4 * s), (0.08 * s, 0.01 * s, 0.03 * s), m_brass),
         box((0.15 * s, 0.2 * s, 0.4 * s), (0.08 * s, 0.01 * s, 0.03 * s), m_brass)]
    for sx in (-1, 1):
        P.append(torus((sx * 0.27 * s, 0, 0.3 * s), 0.04 * s, 0.008 * s, m_brass, rot=(0, math.pi / 2, 0), maj=12, mnr=6))
    o = join(P)
    o.location = (x, y, z); o.rotation_euler = (0, 0, rz)
    return o


def scene_election():
    begin(160)
    world(sky=lambda n, l: cloudy_sky(n, l, (0.82, 0.82, 0.8), (0.6, 0.62, 0.65), (0.5, 0.5, 0.5), scale=2.5, cover=0.3), strength=1.2)
    rnd = random.Random(41)
    cob = mat('cobbles3', (0.14, 0.13, 0.12), 0.6, noise=0.9, noise_scale=9, bump=0.8)
    ground(600, cob)
    stone = mat('townstone', (0.5, 0.47, 0.42), 0.85, noise=0.4, noise_scale=0.3, bump=0.1)
    dark = mat('twin', (0.03, 0.03, 0.03), 0.3)
    # town hall with a clock tower (clock face left blank)
    hx, hy = -6, 46
    box((hx, hy, 7), (30, 12, 14), stone)
    prism([(hx - 16, 14), (hx + 16, 14), (hx, 19)], 12, mat('roof', (0.1, 0.09, 0.08), 0.7), axis='y', at=hy)
    box((hx, hy - 2, 14), (6, 6, 28), stone)
    cyl((hx, hy - 2, 30.5), 4.3, 5, mat('roof', (0.1, 0.09, 0.08), 0.7), r2=0.1, verts=4, rot=(0, 0, math.pi / 4))
    cyl((hx, hy - 5.05, 22), 1.4, 0.1, mat('clockface', (0.8, 0.78, 0.72), 0.7), rot=(math.pi / 2, 0, 0), verts=32)
    for f, z in enumerate((3.0, 8.5)):
        for k in range(8):
            x = hx - 13 + k * 26 / 7
            if abs(x - hx) < 3:
                continue
            plane((x, hy - 6.02, z + 1.2), (1.4, 2.6 if f else 3.2), dark, rot=(math.pi / 2, 0, 0))
    plane((hx, hy - 6.02, 2.2), (2.4, 4.0), dark, rot=(math.pi / 2, 0, 0))          # doorway
    box((hx, hy - 6.8, 0.2), (5, 1.6, 0.4), stone)
    # houses around the square
    for k in range(7):
        x = 15 + (k % 2) * 0.5; y = 8 + k * 7
        h = rnd.uniform(9, 13)
        box((x + 5, y, h / 2), (10, 6.8, h), mat('house%d' % (k % 3), (0.35 + 0.08 * (k % 3), 0.33 + 0.07 * (k % 3), 0.3 + 0.06 * (k % 3)), 0.85, noise=0.3))
        prism([(y - 3.4, h), (y + 3.4, h), (y, h + 3)], 10, mat('roof', (0.1, 0.09, 0.08), 0.7), axis='x', at=x + 5)
        for f in range(int(h // 3.5)):
            for q in (-1.6, 1.6):
                plane((x - 0.02, y + q, 2.0 + f * 3.4), (1.0, 1.6), dark, rot=(math.pi / 2, 0, math.pi / 2))
    for k in range(6):
        x = -18 - (k % 2) * 0.5; y = 10 + k * 9
        h = rnd.uniform(9, 14)
        box((x - 5, y, h / 2), (10, 8.6, h), mat('lhouse%d' % (k % 3), (0.3 + 0.07 * (k % 3), 0.29 + 0.06 * (k % 3), 0.27 + 0.05 * (k % 3)), 0.85, noise=0.3))
        prism([(y - 4.3, h), (y + 4.3, h), (y, h + 3.5)], 10, mat('roof', (0.1, 0.09, 0.08), 0.7), axis='x', at=x - 5)
        for f in range(int(h // 3.5)):
            for q in (-2, 0, 2):
                plane((x + 0.02, y + q, 2.0 + f * 3.4), (1.0, 1.6), dark, rot=(math.pi / 2, 0, math.pi / 2))
    # advertising column and a hoarding covered in blank posters
    paper_tones = [mat('poster%d' % i, (0.62 + 0.08 * (i % 3), 0.6 + 0.07 * (i % 3), 0.54 + 0.05 * (i % 3)), 0.85, noise=0.25, noise_scale=6) for i in range(4)]
    cx_, cy_ = 5.5, 13
    cyl((cx_, cy_, 1.9), 0.75, 3.8, mat('colgreen', (0.12, 0.13, 0.11), 0.6), verts=32)
    for k in range(9):
        a = k * 2 * math.pi / 9
        box((cx_ + math.cos(a) * 0.77, cy_ + math.sin(a) * 0.77, 2.1 + rnd.uniform(-0.3, 0.3)), (0.02, 0.48, rnd.uniform(0.7, 1.2)),
            rnd.choice(paper_tones), rot=(0, 0, a))
    cyl((cx_, cy_, 4.0), 0.95, 0.25, mat('colgreen', (0.12, 0.13, 0.11), 0.6), verts=32)
    cyl((cx_, cy_, 4.4), 0.6, 0.6, mat('colgreen', (0.12, 0.13, 0.11), 0.6), r2=0.05, verts=32)
    hoard = mat('hoard', (0.15, 0.12, 0.09), 0.8)
    box((-9, 19, 1.5), (7, 0.15, 3), hoard)
    for k in range(10):
        box((-11.8 + (k % 5) * 1.35, 18.9, 0.9 + (k // 5) * 1.25), (1.15 + rnd.uniform(-.1, .1), 0.02, 1.05), rnd.choice(paper_tones),
            rot=(0, rnd.uniform(-0.05, 0.05), 0))
    # people queueing at the town hall door, backs to us
    coats = [mat('ec1', (0.05, 0.05, 0.05), 0.9), mat('ec2', (0.12, 0.11, 0.1), 0.9), mat('ec3', (0.22, 0.2, 0.18), 0.9)]
    tm = [hide_template(figure('voter', m_cloth=coats[i % 3], hat=['fedora', 'flatcap', 'bare', 'fedora', 'cap'][i], rifle=False, pack=False,
                               stride=[0.0, 0.3, 0.0, 0.2, 0.0][i], coat_len=0.5 if i % 2 else 0.3, arms='down', seed=i)) for i in range(5)]
    for k in range(14):
        instance(tm[k % 5], (hx + 0.6 * math.sin(k) + k * 0.25, hy - 8.5 - k * 0.9, 0), rz=math.pi + rnd.uniform(-0.3, 0.3))
    for (x, y) in [(5, 24), (6, 25), (-14, 30), (14, 34)]:
        instance(rnd.choice(tm), (x, y, 0), rz=rnd.uniform(0, 6.28))
    # foreground: a trestle table with ballot boxes, sealed and waiting
    wood = mat('ballotwood', (0.22, 0.14, 0.08), 0.45, noise=0.4, noise_scale=6)
    brass = mat('brass', (0.72, 0.55, 0.25), 0.3, metal=1.0)
    tablecloth = mat('tcloth', (0.18, 0.18, 0.16), 0.9)
    box((0.3, 2.0, 0.78), (2.6, 0.9, 0.04), tablecloth)
    for sx in (-1.1, 1.1):
        for sy in (1.65, 2.35):
            box((0.3 + sx, sy, 0.38), (0.06, 0.06, 0.76), wood)
    ballot_box(-0.35, 2.0, 0.8, 0.12, wood, brass, dark)
    ballot_box(0.45, 2.1, 0.8, -0.2, wood, brass, dark)
    ballot_box(1.35, 1.9, 0.8, 0.35, wood, brass, dark, s=0.85)
    paper = mat('ballots', (0.85, 0.83, 0.78), 0.8)
    for k in range(6):
        plane((-0.9 + rnd.uniform(-.2, .2), 1.75 + rnd.uniform(-.1, .1), 0.802 + k * 0.002), (0.14, 0.2), paper, rot=(0, 0, rnd.uniform(-.5, .5)))
    sun_towards((0.55, -0.35, -0.5), strength=2.6, color=(1, 0.97, 0.92), angle=6)
    camera((1.6, -0.4, 1.65), (-2.4, 30, 1.65), lens=36, focus=2.7, fstop=1.6, shift=(0, -0.1))
    finish('election', fog_rgb=(0.78, 0.78, 0.76), fog_dist=400, fog_start=20, fog_max=0.6, contrast=1.1, sepia=0.5)


# =========================================================================== WAR
def scene_war():
    begin(128)
    world(sky=lambda n, l: gradient_sky(n, l, (0.75, 0.74, 0.72), (0.42, 0.43, 0.46)), strength=1.0)
    rnd = random.Random(3)
    mud = mat('mud', (0.1, 0.085, 0.07), 0.55, noise=0.8, noise_scale=1.5, bump=0.6)
    field = mat('field', (0.2, 0.19, 0.13), 0.95, noise=0.6, noise_scale=0.4, bump=0.3)
    ground(1600, field)
    pts = polyline([(0, -20), (1, 20), (-3, 60), (-14, 110), (-40, 170), (-90, 240), (-160, 300)], 200)
    road_mesh(pts, lambda t: 3.4, mud)
    puddle = mat('puddle', (0.02, 0.02, 0.02), 0.03, spec=0.9)
    # water-filled ruts: two long strips with gaps
    for k in range(14, 130):
        x, y, h = along(pts, k * 2.2 + rnd.uniform(0, 1))
        for side in (-1.25, 1.25):
            if rnd.random() < 0.5:
                sphere((x + math.cos(h) * side, y - math.sin(h) * side, 0.01), 1, puddle,
                       scale=(0.3, rnd.uniform(1.0, 2.6), 0.03), rot=(0, 0, -h), seg=10)
    # column marching away
    m_coat = mat('fieldcoat', (0.08, 0.08, 0.065), 0.95)
    tmpls = [hide_template(figure('soldier', m_cloth=m_coat, stride=s, seed=i, coat_len=0.5, hat='helmet'))
             for i, s in enumerate((0.55, 0.25, -0.35, -0.55))]
    march_column(pts, 24, 110, 2.0, tmpls, rnd, files=2, gap=1.0)
    # shell craters in the fields, half full of water
    rim = mat('craterrim', (0.07, 0.06, 0.05), 0.9, noise=0.6, bump=0.5)
    for k in range(45):
        cx_ = rnd.uniform(-60, 60); cy_ = rnd.uniform(5, 160)
        x_, y_, _ = along(pts, max(0, cy_ + 20))
        if abs(cx_ - x_) < 7:
            continue
        r_ = rnd.uniform(1.2, 3.5)
        torus((cx_, cy_, 0.0), r_, r_ * 0.35, rim, maj=20, mnr=6).scale = (1, 1, 0.35)
        sphere((cx_, cy_, 0.02), r_ * 0.9, puddle, scale=(1, 1, 0.01), seg=16)
    # an abandoned cart tipped into the ditch, foreground left
    cart(-7.5, 4, 0.5, mat('cartwood', (0.06, 0.05, 0.04), 0.9), mat('cartiron', (0.02, 0.02, 0.02), 0.6), tilt=0.35)
    # burned farmhouse on the right of the road
    stone = mat('stone', (0.36, 0.34, 0.31), 0.9, noise=0.8, noise_scale=1.2, bump=0.4)
    char = mat('char', (0.02, 0.018, 0.016), 0.8, noise=0.5)
    hx, hy = 15, 46
    walls = [box((hx, hy - 4.5, 2.6), (13, 0.6, 5.2), stone), box((hx, hy + 4.5, 2.6), (13, 0.6, 5.2), stone),
             box((hx - 6.5, hy, 2.6), (0.6, 9.6, 5.2), stone), box((hx + 6.5, hy, 2.6), (0.6, 9.6, 5.2), stone),
             prism([(hy - 4.8, 5.2), (hy + 4.8, 5.2), (hy, 9.2)], 0.6, stone, at=hx - 6.5),
             prism([(hy - 4.8, 5.2), (hy + 4.8, 5.2), (hy, 9.2)], 0.6, stone, at=hx + 6.5)]
    cutters = [(hx - 6.5, hy - 2.3, 2.4, 2, 1.1, 1.5), (hx - 6.5, hy + 2.4, 2.4, 2, 1.1, 1.5), (hx - 6.5, hy + 0.1, 1.0, 2, 1.1, 2.2),
               (hx - 3, hy - 4.5, 2.4, 1.2, 2, 1.5), (hx + 1, hy - 4.5, 2.4, 1.2, 2, 1.5), (hx + 4, hy - 4.5, 1.0, 1.2, 2, 2.2),
               (hx - 6.5, hy + 3.0, 8.0, 2, 5, 4), (hx + 2, hy - 4.5, 6.5, 6, 2, 4), (hx + 6.5, hy - 3, 7.5, 2, 6, 5)]
    cut_objs = []
    for (cx, cy, cz, sx, sy, sz) in cutters:
        c = box((cx, cy, cz), (sx, sy, sz), None, rot=(0.35, 0.25, 0.2) if cz > 5 else (0, 0, 0))
        c.hide_render = True; c.hide_viewport = True
        cut_objs.append(c)
    for wobj in walls:
        for c in cut_objs:
            md = wobj.modifiers.new('cut', 'BOOLEAN'); md.object = c; md.operation = 'DIFFERENCE'
    # interior blackened, charred roof timbers
    box((hx, hy, 0.1), (12, 8.4, 0.2), char)
    for i in range(9):
        yy = hy - 4 + i
        if i in (3, 6, 7):
            continue
        beam((hx - 6.3, yy, 5.3), (hx - 1 + rnd.uniform(-2, 2), yy + rnd.uniform(-1, 1) * 0.3, 8.8 - rnd.uniform(0, 4) * (i % 2)), 0.13, char)
    beam((hx - 6.5, hy, 9.1), (hx + 1, hy + 0.3, 8.3), 0.16, char)
    beam((hx + 1, hy, 8.3), (hx + 4, hy - 1.5, 3.0), 0.16, char)
    box((hx + 3, hy + 2, 6), (1.1, 1.1, 12), stone)
    for i in range(60):
        box((hx + rnd.uniform(-9, 9), hy + rnd.uniform(-8, 8), 0.15), (rnd.uniform(.3, 1.2), rnd.uniform(.3, 1), rnd.uniform(.2, .5)),
            stone if rnd.random() < .6 else char, rot=(rnd.random(), rnd.random(), rnd.random()))
    # barn ruin behind
    box((hx + 14, hy + 16, 1.6), (9, 7, 3.2), stone)
    for i in range(5):
        beam((hx + 10 + i * 2, hy + 12.5, 3.2), (hx + 10 + i * 2 + rnd.uniform(-1, 1), hy + 16, 5.5 - rnd.uniform(0, 2.5)), 0.12, char)
    # bare shattered trees and telegraph poles
    bark = mat('bark', (0.035, 0.03, 0.027), 0.9)
    for (x, y, h) in [(-11, 14, 10), (-9, 34, 7), (8, 70, 11), (-22, 60, 9), (26, 26, 8), (-30, 110, 12), (30, 90, 9),
                      (-55, 140, 10), (6, 120, 8), (40, 60, 7), (-70, 90, 11)]:
        bare_tree(x, y, h, x * 7 + y, bark)
    wood = mat('wood', (0.09, 0.075, 0.06), 0.9)
    for k in range(14):
        x, y, h = along(pts, 8 + k * 24)
        ox = x - math.cos(h) * 6.5; oy = y + math.sin(h) * 6.5
        tilt = rnd.uniform(-0.08, 0.08)
        cyl((ox, oy, 3.5), 0.12, 7, wood, verts=8, rot=(tilt, rnd.uniform(-.05, .05), 0))
        box((ox, oy, 6.6), (1.6, 0.12, 0.12), wood, rot=(0, 0, -h))
    # sagging wire between poles
    # smoke from the house: tall plume leaning left across the sky
    vol(smoke_plume, (hx - 1, hy, 1), height=73, radius=13, lean=(-70, 40), density=0.6, color=(0.2, 0.19, 0.18))
    # hedgerows and copses on the horizon
    hedge = mat('hedge', (0.06, 0.06, 0.05), 0.9)
    for k in range(70):
        a = rnd.uniform(-1.2, 1.0); dist = rnd.uniform(250, 600)
        x = math.sin(a) * dist; y = math.cos(a) * dist
        sphere((x, y, 0), rnd.uniform(6, 16), hedge, scale=(rnd.uniform(1.5, 4), 1, rnd.uniform(0.5, 0.9)), seg=10)
    for k in range(40):
        x = rnd.uniform(-60, 80); y = rnd.uniform(140, 260)
        if abs(x + (y - 60) * 0.5) < 12:
            continue
        bare_tree(x, y, rnd.uniform(7, 13), k, bark)
    vol(volume_box, (0, 100, 15), (500, 400, 30), density=0.004, anisotropy=0.3)
    sun_towards((0.5, -0.3, -0.5), strength=1.0, color=(1, 0.97, 0.92), angle=15)
    camera((5.5, -10, 2.3), (-2, 40, 3.2), lens=42)
    finish('war', fog_rgb=(0.68, 0.67, 0.65), fog_dist=340, fog_start=25,
           contrast=1.25, sepia=0.5)


# =========================================================================== PEACE
def scene_peace():
    begin(128)
    sun_dir = (0.03, 1.0, 0.1)
    world(sky=lambda n, l: gradient_sky(n, l, (1.0, 0.82, 0.6), (0.35, 0.42, 0.55), sun_dir=sun_dir,
                                        sun_col=(30.0, 22.0, 12.0), sun_size=0.03, sun_power=6.0), strength=0.8)
    rnd = random.Random(11)
    dirt = mat('dirt', (0.3, 0.26, 0.2), 0.8, noise=0.6, noise_scale=1.2, bump=0.4)
    field = mat('stubble', (0.17, 0.15, 0.1), 0.95, noise=0.6, noise_scale=0.25, bump=0.5)
    ground(3000, field)
    pts = polyline([(0, -20), (0.5, 40), (-2, 120), (2, 220), (12, 330), (20, 450)], 200)
    road_mesh(pts, lambda t: 2.6, dirt)
    grass = mat('verge', (0.12, 0.13, 0.07), 0.95, noise=0.5, noise_scale=2, bump=0.6)
    road_mesh(pts, lambda t: 4.2, grass, z=0.015, name='verge')
    # poplars along both sides
    bark = mat('bark2', (0.05, 0.045, 0.04), 0.9)
    leaf = mat('leaf', (0.07, 0.09, 0.05), 0.9, noise=0.4)
    tp = hide_template(leafy_tree(0, 0, 20, 1, bark, leaf, 'poplar'))
    for k in range(40):
        x, y, h = along(pts, 14 + k * 11)
        for side in (-6.5, 6.5):
            if rnd.random() < 0.12:
                continue
            instance(tp, (x + math.cos(h) * side, y - math.sin(h) * side, 0), rz=rnd.uniform(0, 6), scale=rnd.uniform(0.75, 1.1))
    # soldiers walking home, loose groups, away from the camera
    coat = mat('coat2', (0.17, 0.16, 0.13), 0.95)
    tmpls = [hide_template(figure('man', m_cloth=coat, stride=sv, seed=i, coat_len=cl, hat=hat, rifle=rf, pack=pk))
             for i, (sv, cl, hat, rf, pk) in enumerate([(0.5, 0.5, 'sidecap', True, True), (0.3, 0.0, 'cap', False, True),
                                                       (-0.45, 0.5, 'bare', True, True), (0.55, 0.0, 'sidecap', False, True),
                                                       (-0.3, 0.5, 'cap', False, False), (0.4, 0.0, 'helmet', True, True)])]
    groups = [(22, [(-0.7, 0), (0.6, 0.6)]), (27, [(0.2, 0)]), (33, [(-0.9, 0), (0.0, 0.8), (0.9, 0.2)]), (36, [(0.5, 0)]),
              (44, [(-0.5, 0), (0.6, 0.4)]), (60, [(-0.2, 0), (0.8, 0.5), (-1.0, 1.0)]), (78, [(0.3, 0)]), (95, [(-0.4, 0), (0.6, 0.3)]),
              (120, [(0, 0), (1, 0.5)]), (150, [(-0.5, 0), (0.6, 0)]), (185, [(0.1, 0)])]
    for d0, members in groups:
        for off, dd in members:
            x, y, h = along(pts, d0 + dd)
            instance(rnd.choice(tmpls), (x + math.cos(h) * off, y - math.sin(h) * off, 0.03), rz=-h + math.pi + rnd.uniform(-.15, .15),
                     scale=rnd.uniform(0.95, 1.05))
    # distant village: church tower and roofs on a low rise
    vill = mat('village', (0.12, 0.11, 0.1), 0.9)
    vx, vy = 30, 520
    box((vx, vy, 12), (6, 6, 24), vill)
    cyl((vx, vy, 30), 4.2, 12, vill, r2=0.2, verts=4, rot=(0, 0, math.pi / 4))
    for k in range(14):
        bx = vx + rnd.uniform(-60, 50); by = vy + rnd.uniform(-20, 30)
        box((bx, by, 3), (rnd.uniform(6, 12), rnd.uniform(6, 10), 6), vill)
        prism([(by - 5, 6), (by + 5, 6), (by, 10)], rnd.uniform(6, 12), vill, at=bx)
    for k in range(60):
        a = rnd.uniform(-0.9, 0.9); dist = rnd.uniform(400, 900)
        sphere((math.sin(a) * dist, math.cos(a) * dist, 0), rnd.uniform(8, 20), vill, scale=(rnd.uniform(1.5, 3), 1, rnd.uniform(0.6, 1.0)), seg=10)
    # fence posts on the right, a field gate
    wood = mat('wood2', (0.08, 0.07, 0.055), 0.9)
    for k in range(30):
        x, y, h = along(pts, 2 + k * 4)
        cyl((x + 9, y, 0.6), 0.06, 1.2, wood, verts=6, rot=(rnd.uniform(-.1, .1), rnd.uniform(-.1, .1), 0))
        if k < 29:
            x2, y2, _ = along(pts, 2 + (k + 1) * 4)
            beam((x + 9, y, 1.0), (x2 + 9, y2, 1.0), 0.03, wood)
    # morning mist lying low over the fields
    vol(volume_box, (0, 300, 4), (900, 800, 8), density=0.006, anisotropy=0.75, color=(1, 0.95, 0.9))
    vol(volume_box, (0, 300, 30), (900, 800, 44), density=0.0007, anisotropy=0.75, color=(1, 0.95, 0.9))
    sun_towards((-sun_dir[0], -sun_dir[1], -sun_dir[2]), strength=4.5, color=(1, 0.75, 0.5), angle=1.5)
    camera((1.5, -12, 1.6), (0.3, 80, 4.0), lens=45)
    finish('peace', fog_rgb=(0.95, 0.85, 0.72), fog_dist=700, fog_start=40, fog_max=0.7,
           contrast=1.05, halation=0.3, sepia=0.6)


# =========================================================================== NAVY
def scene_navy():
    begin(128)
    world(sky=lambda n, l: cloudy_sky(n, l, (0.7, 0.71, 0.72), (0.45, 0.47, 0.5), (0.22, 0.23, 0.25), scale=4, cover=0.6), strength=1.0)
    rnd = random.Random(5)
    water = bpy.data.materials.new('water')
    nt = water.node_tree; p = nt.nodes.get('Principled BSDF')
    p.inputs['Base Color'].default_value = (0.02, 0.025, 0.028, 1); p.inputs['Roughness'].default_value = 0.04
    tc = nt.nodes.new('ShaderNodeTexCoord'); mp = nt.nodes.new('ShaderNodeMapping'); mp.inputs['Scale'].default_value = (0.25, 1.0, 1.0)
    nz = nt.nodes.new('ShaderNodeTexNoise'); nz.inputs['Scale'].default_value = 1.2; nz.inputs['Detail'].default_value = 10
    nt.links.new(tc.outputs['Object'], mp.inputs['Vector']); nt.links.new(mp.outputs[0], nz.inputs['Vector'])
    bmp = nt.nodes.new('ShaderNodeBump'); bmp.inputs['Strength'].default_value = 0.12; bmp.inputs['Distance'].default_value = 0.2
    nt.links.new(nz.outputs['Fac'], bmp.inputs['Height']); nt.links.new(bmp.outputs['Normal'], p.inputs['Normal'])
    plane((0, 0, 0), (6000, 6000), water)
    grey = mat('navygrey', (0.2, 0.21, 0.22), 0.6, noise=0.25, noise_scale=0.08)
    dark = mat('navydark', (0.05, 0.05, 0.055), 0.6)
    bb = warship('battleship', grey, dark)
    bb.location = (30, 240, 0); bb.rotation_euler = (0, 0, math.radians(238))
    vol(smoke_plume, (30 + 2 * math.cos(math.radians(238)), 240 + 2 * math.sin(math.radians(238)), 28), height=45, radius=9, lean=(70, 30), density=0.12, color=(0.32, 0.32, 0.32))
    cr = warship('cruiser', grey, dark, 1)
    cr.location = (250, 520, 0); cr.rotation_euler = (0, 0, math.radians(160))
    dd = hide_template(warship('destroyer', grey, dark, 2))
    for (x, y, a) in [(-150, 200, 200), (-140, 222, 200), (160, 330, 170), (-300, 600, 190), (420, 760, 170)]:
        instance(dd, (x, y, 0), rz=math.radians(a))
    # far shore: hills and a town
    land = mat('shore', (0.16, 0.16, 0.15), 0.9)
    for k in range(40):
        x = rnd.uniform(-1600, 1600); y = rnd.uniform(1500, 1900)
        sphere((x, y, 0), rnd.uniform(80, 200), land, scale=(rnd.uniform(1.5, 3), 1, rnd.uniform(0.35, 0.6)), seg=14)
    # quay in the foreground: stone edge, bollards, crane, sheds
    stone = mat('quay', (0.3, 0.29, 0.27), 0.85, noise=0.6, noise_scale=0.5, bump=0.3)
    box((-60, -12, 0.5), (220, 40, 3), stone)
    iron = mat('iron', (0.04, 0.04, 0.04), 0.5)
    for k in range(6):
        cyl((-40 + k * 14, 7.2, 2.4), 0.35, 0.8, iron, verts=12)
        sphere((-40 + k * 14, 7.2, 2.85), 0.4, iron, scale=(1, 1, 0.5))
    # rope from bollard into the water (to a moored launch)
    # dockside crane (lattice silhouette) at left
    def crane(x, y, h, jib, ang, m_):
        parts = []
        for dx in (-3, 3):
            for dy in (-3, 3):
                parts.append(beam((x + dx, y + dy, 2), (x + dx * 0.4, y + dy * 0.4, h), 0.25, m_))
        for z in range(4, int(h), 5):
            parts.append(beam((x - 2.5, y - 2.5, z), (x + 2.5, y + 2.5, z + 4), 0.12, m_))
            parts.append(beam((x + 2.5, y - 2.5, z), (x - 2.5, y + 2.5, z + 4), 0.12, m_))
        parts.append(box((x, y, h + 2), (6, 5, 4), m_))
        ex = x + math.cos(ang) * jib; ey = y + math.sin(ang) * jib
        parts.append(beam((x, y, h + 2), (ex, ey, h + 14), 0.5, m_))
        parts.append(beam((x - math.cos(ang) * 10, y - math.sin(ang) * 10, h + 3), (x, y, h + 2), 0.6, m_))
        parts.append(beam((ex, ey, h + 14), (ex, ey, h - 6), 0.05, m_))
        return join(parts)
    crane(-34, 8, 26, 34, math.radians(50), iron)
    crane(75, 0, 24, 36, math.radians(110), iron)
    shed = mat('shed', (0.12, 0.12, 0.12), 0.8)
    box((-75, -8, 7), (30, 16, 12), shed)
    prism([(-16, 13), (0, 13), (-8, 18)], 30, shed, at=-75)
    # a few dockers on the quay, backs to us
    coat = mat('dockcoat', (0.1, 0.1, 0.1), 0.9)
    t1 = hide_template(figure('d', m_cloth=coat, hat='flatcap', rifle=False, pack=False, stride=0, arms='down'))
    t2 = hide_template(figure('d2', m_cloth=coat, hat='cap', rifle=False, pack=False, stride=0.3, coat_len=0.5))
    for (x, y, t) in [(-30, 5, t1), (-28.9, 5.6, t2), (24, 5.5, t1)]:
        instance(t, (x, y, 2.0), rz=math.pi + rnd.uniform(-.3, .3))
    # a small launch at the quay
    launch = hull(12, 3.2, 1, 1.2, mat('launch', (0.08, 0.08, 0.08), 0.6), bow_rise=0.4, n=12)
    launch.location = (2, 10, 0); launch.rotation_euler = (0, 0, 0.05)
    # low cloud: a dark broken layer above, lighter haze below it
    vol(volume_box, (0, 900, 30), (5000, 3000, 60), density=0.0006, anisotropy=0.4)
    sun_towards((0.3, 0.4, -0.4), strength=0.8, color=(1, 0.98, 0.95), angle=20)
    camera((-6, -8, 4.5), (14, 230, 16), lens=40)
    finish('navy', fog_rgb=(0.6, 0.61, 0.62), fog_dist=1500, fog_start=60, fog_max=0.9, contrast=1.15, sepia=0.45)


SCENES = {
    'war': scene_war,
    'peace': scene_peace,
    'navy': scene_navy,
    'air': scene_air,
    'industry': scene_industry,
    'diplomacy': scene_diplomacy,
    'crisis': scene_crisis,
    'uprising': scene_uprising,
    'research': scene_research,
    'election': scene_election,
}

if __name__ == '__main__':
    ARGS = parse_args()
    names = ARGS['only'] or list(SCENES)
    for n in names:
        SCENES[n]()
    allp = [os.path.join(ARGS['out'], f'event-{n}.png') for n in SCENES]
    if len(SCENES) == 10 and all(os.path.exists(p) for p in allp):
        make_sheet(allp, os.path.join(ARGS['out'], '_sheet.png'))
