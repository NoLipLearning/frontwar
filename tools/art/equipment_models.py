"""Model functions for equipment.py. Each builds one item in the empty scene."""
import math
from equipment_lib import (box, cyl, sphere, loft, ell, prism, plan, mirror_y, wheel, wing,
                           track_loop, mat, tube_path, strap)


def rbox(x0, x1, w, z0, z1, m, p=6, n=16, taper=None, name='rbox'):
    """Rounded box lofted along X (turrets, cupolas). taper=(front_scale, back_scale)."""
    fy, by = taper or (1, 1)
    hz, zc = (z1 - z0) / 2, (z1 + z0) / 2
    return loft([ell(x0, w / 2 * by, hz, zc, n=n, p=p), ell(x1, w / 2 * fy, hz, zc, n=n, p=p)], m, name=name)


def both(ob):
    return [ob, mirror_y(ob)]


# ------------------------------------------------------------------ tanks
def running_gear(wheels, sprocket, idler, rollers, half_w, tw, thick, paint, gap=0.0):
    """wheels: list of (x, r); sprocket/idler: (x, z, r); rollers: list of (x, z, r)."""
    m_tr = mat('steel', rough=0.7, metal=0.3, noise=0.12)
    m_rub = mat('rubber', rough=0.85)
    m_hub = paint
    circles = [(x, thick + r, r) for x, r in wheels] + [sprocket, idler] + list(rollers)
    yc = half_w - tw / 2
    for side in (1, -1):
        y0, y1 = side * (half_w - tw), side * half_w
        track_loop(circles, min(y0, y1), max(y0, y1), thick, m_tr, n=120, ridge=thick * 0.45)
        for x, r in wheels:
            wheel(x, thick + r, r, side * yc, tw * 0.78, m_rub, m_hub, verts=22, hub=0.78)
        for (x, z, r) in (sprocket, idler):
            cyl(r * 0.92, tw * 0.7, (x, side * yc, z), 'Y', m_tr, 14)
            cyl(r * 0.45, tw * 0.9, (x, side * yc, z), 'Y', m_hub, 10)
        for (x, z, r) in rollers:
            cyl(r, tw * 0.6, (x, side * yc, z), 'Y', m_rub, 12)


def light_tank():
    P = mat('field_grey', noise=0.1)
    Pd = mat('#5B6055', noise=0.1)
    hw, tw, th = 0.98, 0.34, 0.06
    running_gear([(-1.25, 0.3), (-0.45, 0.3), (0.35, 0.3), (1.15, 0.3)],
                 (1.85, 0.62, 0.24), (-1.95, 0.56, 0.2), [(-0.85, 0.95, 0.07), (0.75, 0.95, 0.07)],
                 hw, tw, th, P)
    # lower hull between the tracks
    prism([(-2.05, 0.42), (1.75, 0.42), (2.05, 0.82), (2.05, 1.02), (-2.1, 1.02), (-2.15, 0.7)],
          -(hw - tw), hw - tw, Pd, bevel=0.02)
    # upper hull over the tracks
    prism([(-2.15, 1.0), (2.15, 1.0), (2.2, 1.06), (1.45, 1.42), (-1.7, 1.46), (-2.2, 1.3)],
          -hw - 0.02, hw + 0.02, P, bevel=0.025)
    # driver's box
    prism([(0.7, 1.38), (1.55, 1.38), (1.35, 1.66), (0.75, 1.66)], 0.15, 0.8, P, bevel=0.02)
    box((0.12, 0.3, 0.07), (1.38, 0.47, 1.54), Pd, rot=(0, -34, 0))  # vision slit
    # engine deck grille and muffler
    for i in range(4):
        box((0.06, 1.3, 0.03), (-1.55 + i * 0.22, 0, 1.47), Pd)
    cyl(0.1, 0.7, (-2.25, -0.55, 1.12), 'Y', mat('#6A4A36', rough=0.85), 12)
    # turret (offset to the left like many light tanks)
    rbox(-0.45, 0.65, 1.08, 1.6, 2.15, P, p=5, taper=(0.86, 1.0), name='turret')
    loft([ell(-0.42, 0.53, 0.06, 1.62, p=5), ell(0.62, 0.46, 0.05, 1.62, p=5)], Pd)
    cyl(0.26, 0.14, (-0.1, -0.02, 2.22), 'Z', P, 14, bevel=0.02)  # hatch
    box((0.18, 0.5, 0.34), (0.72, 0.0, 1.86), Pd, bevel=0.03)  # mantlet
    G = mat('gunmetal', rough=0.45, metal=0.5)
    cyl(0.06, 1.0, (1.25, 0.1, 1.88), 'X', G, 12)
    cyl(0.08, 0.12, (1.72, 0.1, 1.88), 'X', G, 12)
    cyl(0.035, 0.45, (0.98, -0.16, 1.82), 'X', G, 8)
    # headlights, tools, antenna
    for y in (0.55, -0.55):
        cyl(0.09, 0.14, (2.12, y, 1.12), 'X', mat('steel'), 12)
    box((0.9, 0.06, 0.06), (0.1, -hw - 0.04, 1.27), mat('#4A3E33'))
    cyl(0.012, 0.9, (-0.35, 0.4, 2.6), 'Z', G, 6, rot=(0, -12, 0))
    # rivets on the upper hull side
    for i in range(9):
        sphere(0.025, (-1.6 + i * 0.37, -hw - 0.03, 1.22), Pd, segs=6, rings=4, smooth=False)


def gun(x0, length, z, y, r, G, brake=True, sleeve=0.0):
    cyl(r, length, (x0 + length / 2, y, z), 'X', G, 14)
    if sleeve:
        cyl(r * 1.45, sleeve, (x0 + sleeve / 2, y, z), 'X', G, 14)
    if brake:
        cyl(r * 1.7, r * 4.2, (x0 + length - r * 1.8, y, z), 'X', G, 12, bevel=r * 0.15)


def medium_tank():
    P = mat('#606845', noise=0.1)
    Pd = mat('#4E5538', noise=0.1)
    G = mat('gunmetal', rough=0.45, metal=0.5)
    hw, tw, th = 1.4, 0.48, 0.07
    xs = [-1.95, -1.0, -0.05, 0.9, 1.85]
    running_gear([(x, 0.42) for x in xs], (2.65, 0.9, 0.3), (-2.75, 0.78, 0.28),
                 [(-1.5, 1.24, 0.08), (-0.5, 1.26, 0.08), (0.5, 1.26, 0.08), (1.45, 1.24, 0.08)],
                 hw, tw, th, P)
    prism([(-2.8, 0.5), (2.45, 0.5), (2.95, 0.95), (2.95, 1.3), (-2.95, 1.3), (-2.95, 0.85)],
          -(hw - tw), hw - tw, Pd, bevel=0.02)
    # upper hull with sloped glacis and sloped rear
    loft([[(-3.0, -hw - 0.05, 1.3), (-3.0, hw + 0.05, 1.3), (-2.8, hw - 0.15, 1.92), (-2.8, -hw + 0.15, 1.92)],
          [(2.95, -hw - 0.05, 1.3), (2.95, hw + 0.05, 1.3), (1.6, hw - 0.15, 1.95), (1.6, -hw + 0.15, 1.95)]],
         P, name='upperhull')
    box((5.0, 2.5, 0.06), (-0.55, 0, 1.94), P)
    # glacis hatches and MG ball
    for y in (0.5, -0.5):
        prism([(1.7, 1.86), (2.15, 1.65), (2.25, 1.7), (1.8, 1.95)], y - 0.28, y + 0.28, Pd)
    sphere(0.1, (2.5, -0.5, 1.55), Pd, segs=10, rings=6, smooth=False)
    cyl(0.03, 0.35, (2.7, -0.5, 1.53), 'X', G, 8)
    # engine deck louvres, exhausts
    for i in range(5):
        box((0.07, 1.8, 0.04), (-2.6 + i * 0.22, 0, 1.98), Pd)
    for y in (0.6, -0.6):
        cyl(0.11, 0.45, (-3.08, y, 1.45), 'Z', mat('#6A4A36', rough=0.85), 10)
    # turret: sloped rounded cast-and-plate shape
    loft([ell(-1.35, 0.92, 0.36, 2.35, p=3.2, n=20), ell(-0.6, 1.0, 0.42, 2.38, p=3.2, n=20),
          ell(0.55, 0.92, 0.38, 2.34, p=3.2, n=20), ell(0.95, 0.6, 0.26, 2.28, p=3.2, n=20)], P, name='turret')
    box((0.3, 0.72, 0.5), (1.02, 0, 2.28), Pd, bevel=0.05)  # mantlet
    gun(1.1, 2.6, 2.3, 0.0, 0.085, G, brake=True, sleeve=0.6)
    cyl(0.3, 0.32, (-0.65, -0.45, 2.88), 'Z', P, 16, bevel=0.03)  # cupola
    cyl(0.32, 0.05, (-0.65, -0.45, 3.06), 'Z', Pd, 16)
    cyl(0.24, 0.06, (-0.6, 0.5, 2.8), 'Z', Pd, 14)  # loader hatch
    
    cyl(0.012, 1.0, (-1.2, 0.6, 3.25), 'Z', G, 6, rot=(0, -10, 0))
    # tools and spare links along the side
    tube_path([(-2.2, -hw - 0.07, 1.55), (-1.0, -hw - 0.07, 1.6), (0.6, -hw - 0.07, 1.55)], 0.035, mat('steel'), n=6)
    for y in (0.95, -0.95):
        cyl(0.1, 0.12, (2.9, y, 1.42), 'X', mat('steel'), 12)


def heavy_tank():
    P = mat('#575C48', noise=0.1)
    Pd = mat('#474C3B', noise=0.1)
    G = mat('gunmetal', rough=0.45, metal=0.5)
    hw, tw, th = 1.75, 0.62, 0.08
    xs = [-2.8 + i * 0.77 for i in range(8)]
    running_gear([(x, 0.34) for x in xs], (3.35, 0.95, 0.32), (-3.5, 0.85, 0.3),
                 [(-2.3, 1.42, 0.09), (-0.6, 1.44, 0.09), (1.1, 1.44, 0.09), (2.6, 1.42, 0.09)],
                 hw, tw, th, P)
    prism([(-3.6, 0.55), (3.2, 0.55), (3.75, 1.0), (3.75, 1.55), (-3.7, 1.55), (-3.75, 0.9)],
          -(hw - tw), hw - tw, Pd, bevel=0.02)
    # boxy superstructure with steep front plate
    prism([(-3.75, 1.5), (3.8, 1.5), (3.8, 1.62), (3.35, 2.25), (-3.6, 2.28), (-3.8, 1.95)],
          -hw - 0.06, hw + 0.06, P, bevel=0.03)
    box((0.3, 0.9, 0.16), (3.45, -0.6, 2.12), Pd, rot=(0, -50, 0), bevel=0.02)  # driver visor
    sphere(0.12, (3.55, 0.7, 1.95), Pd, segs=10, rings=6, smooth=False)
    # spare track links on the nose
    for i in range(4):
        box((0.06, 0.62, 0.22), (3.83, 0.0 + (i - 1.5) * 0.66, 1.25), mat('steel', noise=0.15), bevel=0.01)
    # engine deck
    for i in range(6):
        box((0.08, 2.4, 0.05), (-3.35 + i * 0.24, 0, 2.3), Pd)
    for y in (0.75, -0.75):
        cyl(0.15, 0.7, (-3.95, y, 1.95), 'Y', mat('#6A4A36', rough=0.85), 12)
    # armour skirts over the upper run of the tracks, in hinged sections
    for side in (1, -1):
        for k in range(6):
            x0 = -3.3 + k * 1.12
            prism([(x0, 0.9), (x0 + 1.08, 0.9), (x0 + 1.08, 1.6), (x0, 1.6)] if 0 < k < 5 else
                  ([(x0 + 0.25, 1.0), (x0 + 1.08, 0.9), (x0 + 1.08, 1.6), (x0, 1.6)] if k == 0 else
                   [(x0, 0.9), (x0 + 0.85, 1.0), (x0 + 1.12, 1.6), (x0, 1.6)]),
                  side * (hw + 0.06), side * (hw + 0.12), Pd if k % 2 else P)
    # big boxy turret
    loft([ell(-2.1, 1.2, 0.46, 2.82, p=7, n=24), ell(-1.7, 1.38, 0.52, 2.84, p=7, n=24),
          ell(0.9, 1.38, 0.52, 2.84, p=7, n=24), ell(1.25, 1.22, 0.46, 2.8, p=7, n=24)], P, name='turret')
    box((0.4, 1.0, 0.7), (1.35, 0, 2.8), Pd, bevel=0.06)
    gun(1.45, 4.3, 2.82, 0.0, 0.11, G, brake=True, sleeve=1.0)
    cyl(0.34, 0.36, (-1.0, -0.6, 3.48), 'Z', P, 16, bevel=0.03)
    cyl(0.36, 0.06, (-1.0, -0.6, 3.68), 'Z', Pd, 16)
    cyl(0.28, 0.06, (-0.6, 0.6, 3.38), 'Z', Pd, 14)
    
    cyl(0.012, 1.0, (-1.9, 0.9, 3.9), 'Z', G, 6, rot=(0, -10, 0))


# ------------------------------------------------------------------ helpers
import bpy  # noqa: E402
from mathutils import Vector  # noqa: E402


class group:
    """Collect the objects made inside a `with` block and move/turn them together."""
    def __init__(self, loc=(0, 0, 0), rot=(0, 0, 0)):
        self.loc, self.rot = loc, rot

    def __enter__(self):
        self.before = set(bpy.context.scene.objects)
        return self

    def __exit__(self, *a):
        e = bpy.data.objects.new('grp', None)
        bpy.context.scene.collection.objects.link(e)
        for o in set(bpy.context.scene.objects) - self.before:
            if o.parent is None and o is not e:
                o.parent = e
        e.location = self.loc
        e.rotation_euler = [math.radians(v) for v in self.rot]
        bpy.context.view_layer.update()


def beam(p0, p1, w, h, m, name='beam'):
    """Rectangular bar from p0 to p1 (w across in the horizontal, h vertical)."""
    a, b = Vector(p0), Vector(p1)
    d = (b - a).normalized()
    up = Vector((0, 0, 1))
    side = d.cross(up)
    if side.length < 1e-4:
        side = Vector((0, 1, 0))
    side.normalize()
    vup = side.cross(d).normalized()
    def ring(c):
        return [tuple(c + side * sx * w / 2 + vup * sz * h / 2) for sx, sz in ((-1, -1), (1, -1), (1, 1), (-1, 1))]
    return loft([ring(a), ring(b)], m, name=name)


def arch(x, w, z0, h, n=14, p=3.0):
    """Ring for a canvas cover: flat bottom, rounded top."""
    pts = [(x, -w / 2, z0)]
    for i in range(n + 1):
        t = math.pi * i / n
        c, sn = math.cos(t), math.sin(t)
        y = -w / 2 * math.copysign(abs(c) ** (2 / p), c)
        z = z0 + h * abs(sn) ** (2 / p)
        pts.append((x, y, z))
    pts.append((x, w / 2, z0))
    return pts[1:-1] if False else pts


# ------------------------------------------------------------------ artillery
def artillery():
    with group((0, 0, 0), (0, 0, -22)):
        _artillery()


def _artillery():
    P = mat('field_grey', noise=0.1)
    Pd = mat('#585D52', noise=0.1)
    G = mat('gunmetal', rough=0.45, metal=0.5)
    R = mat('rubber', rough=0.85)
    r = 0.62
    for y in (0.86, -0.86):
        wheel(0.0, r, r, y, 0.16, R, Pd, verts=28, hub=0.8)
        for k in range(8):  # stamped steel wheel ribs
            a = math.radians(k * 45)
            beam((0, y - math.copysign(0.09, y), r), (0.42 * math.cos(a), y - math.copysign(0.09, y), r + 0.42 * math.sin(a)), 0.03, 0.05, Pd)
    cyl(0.05, 1.9, (0, 0, r), 'Y', G, 10)  # axle
    # cradle and recoil gear
    box((1.3, 0.34, 0.26), (0.15, 0, r + 0.32), Pd, bevel=0.03)
    cyl(0.075, 1.6, (0.55, 0, r + 0.42), 'X', P, 12)
    cyl(0.06, 1.4, (0.5, 0, r + 0.25), 'X', P, 12)
    # barrel with breech and muzzle brake
    box((0.42, 0.26, 0.28), (-0.6, 0, r + 0.52), G, bevel=0.03)
    cyl(0.07, 2.9, (0.98, 0, r + 0.55), 'X', G, 14)
    cyl(0.085, 0.9, (-0.05, 0, r + 0.55), 'X', G, 14)
    cyl(0.12, 0.3, (2.42, 0, r + 0.55), 'X', G, 12, bevel=0.015)
    # shield: two plates with a gap for the barrel, slight backward slope
    def plate(pts, x, t=0.035):
        return loft([[(x, y, z) for y, z in pts], [(x - t, y, z) for y, z in pts]], P, name='shield')
    with group((0.42, 0, 0), (0, -10, 0)):
        plate([(-0.95, 0.55), (-0.1, 0.55), (-0.1, 1.5), (-0.95, 1.38)], 0)
        plate([(0.1, 0.55), (0.95, 0.55), (0.95, 1.38), (0.1, 1.5)], 0)
        plate([(-0.1, 0.55), (0.1, 0.55), (0.1, 1.0), (-0.1, 1.0)], 0)
        plate([(-0.1, 1.3), (0.1, 1.3), (0.1, 1.5), (-0.1, 1.5)], 0)
        plate([(-0.95, 0.32), (0.95, 0.32), (0.95, 0.52), (-0.95, 0.52)], 0.02)
    box((0.22, 0.08, 0.14), (0.05, -0.32, r + 0.75), G, bevel=0.01)  # sight
    cyl(0.045, 0.22, (0.05, -0.32, r + 0.88), 'X', G, 8)
    # handwheels
    cyl(0.12, 0.03, (-0.3, -0.3, r + 0.2), 'Y', mat('steel'), 14)
    # split trail legs spread apart, spades at the ends
    for side in (1, -1):
        beam((-0.15, side * 0.2, r + 0.05), (-3.0, side * 1.15, 0.12), 0.13, 0.2, P)
        box((0.08, 0.36, 0.32), (-3.05, side * 1.17, 0.12), Pd, rot=(0, -15, side * 20))
        cyl(0.025, 0.4, (-2.75, side * 1.06, 0.3), 'Y', G, 8, rot=(0, 0, side * 20))


# ------------------------------------------------------------------ truck
def truck():
    P = mat('#5F6744', noise=0.1)
    Pd = mat('#4C5337', noise=0.1)
    C = mat('canvas', noise=0.14, rough=0.9)
    R = mat('rubber', rough=0.85)
    Gl = mat('glass', kind='glass')
    S = mat('steel')
    rr = 0.5
    for x in (2.05, -1.25, -2.3):
        for y in (0.98, -0.98):
            wheel(x, rr, rr, y, 0.32, R, Pd, verts=22, hub=0.55)
            # tread blocks
            for k in range(14):
                a = 2 * math.pi * k / 14
                box((0.08, 0.3, 0.06), (x + (rr + 0.01) * math.cos(a), y, rr + (rr + 0.01) * math.sin(a)), R,
                    rot=(0, -math.degrees(a) + 90, 0))
    # chassis rails
    for y in (0.5, -0.5):
        box((5.6, 0.12, 0.2), (-0.1, y, 0.82), mat('steel'))
    # bonnet, grille, fenders
    loft([ell(1.65, 0.62, 0.36, 1.32, p=6), ell(2.85, 0.56, 0.33, 1.3, p=6)], P, name='bonnet')
    box((0.08, 1.0, 0.62), (2.9, 0, 1.26), Pd, bevel=0.02)
    for k in range(7):
        box((0.04, 0.03, 0.5), (2.95, -0.36 + k * 0.12, 1.26), S)
    for y in (1.0, -1.0):
        prism([(1.45, 0.95), (1.55, 1.05), (1.75, 1.18), (2.35, 1.18), (2.62, 1.04), (2.78, 0.84), (2.95, 0.84), (2.95, 0.9), (2.68, 1.1), (2.4, 1.24), (1.7, 1.24), (1.45, 1.08)],
              y - 0.2, y + 0.2, P)
        cyl(0.11, 0.12, (2.6, y * 0.82, 1.38), 'X', S, 12)
        cyl(0.085, 0.02, (2.67, y * 0.82, 1.38), 'X', mat('#C9C2A6', rough=0.3), 12)
    box((1.9, 2.3, 0.08), (0.5, 0, 0.98), Pd)  # running boards / floor
    # cab with open-looking windscreen frame and canvas roof
    prism([(0.55, 1.0), (1.65, 1.0), (1.65, 1.62), (1.5, 2.35), (0.55, 2.35)], -0.95, 0.95, P, bevel=0.02)
    box((0.04, 1.6, 0.5), (1.6, 0, 2.0), Gl, rot=(0, -11, 0))
    for y in (0.96, -0.96):
        prism([(0.75, 1.72), (1.42, 1.72), (1.48, 2.2), (0.75, 2.2)], y - 0.01, y + 0.01, Gl)
    loft([arch(0.5, 1.96, 2.33, 0.18), arch(1.55, 1.96, 2.33, 0.18)], C, name='cabroof')
    # door line and handle
    box((0.02, 0.02, 0.6), (1.15, -0.96, 1.5), Pd)
    # spare wheel behind the cab
    cyl(0.44, 0.24, (0.3, -1.03, 1.45), 'Y', R, 20)
    cyl(0.25, 0.26, (0.3, -1.03, 1.45), 'Y', Pd, 14)
    # cargo bed
    box((3.4, 2.2, 0.08), (-1.45, 0, 1.06), Pd)
    for y in (1.08, -1.08):
        box((3.4, 0.06, 0.5), (-1.45, y, 1.33), mat('#6E6447', noise=0.15), bevel=0.01)
        for k in range(5):
            box((0.06, 0.08, 0.52), (-3.1 + k * 0.82, y * 1.01, 1.33), Pd)
    box((0.06, 2.2, 0.5), (-3.15, 0, 1.33), mat('#6E6447', noise=0.15))
    # canvas tilt with bows: slightly bulging between the bows
    rings = []
    xs = [-3.2 + i * 3.45 / 12 for i in range(13)]
    for i, x in enumerate(xs):
        bulge = 0.025 if i % 3 else -0.01
        rings.append(arch(x, 2.24 + bulge, 1.55, 1.05 + bulge))
    loft(rings, C, name='tilt')
    for y in (1.15, -1.15):
        for k in range(4):
            sphere(0.03, (-3.0 + k * 1.0, y, 1.62), Pd, segs=6, rings=4, smooth=False)
    # mudguards over the rear wheels and a tail light
    for y in (1.0, -1.0):
        prism([(-2.95, 1.06), (-0.6, 1.06), (-0.6, 1.14), (-2.95, 1.14)], y - 0.2, y + 0.2, Pd)
    box((0.3, 0.06, 0.2), (-3.0, -1.0, 0.7), Pd)


# ------------------------------------------------------------------ aircraft
def fuselage(stations, m, n=18, name='fus'):
    """stations: (x, ry, rz_top, zc, rz_bottom)."""
    rings = []
    for st in stations:
        x, ry, rz, zc = st[:4]
        zb = st[4] if len(st) > 4 else rz
        if ry <= 0:
            rings.append([(x, 0, zc)])
        else:
            rings.append(ell(x, ry, rz, zc, n=n, p=2.2, zbot=zb))
    return loft(rings, m, name=name, smooth=True)


def canopy(stations, n=14, frames=()):
    Gl = mat('glass', kind='glass')
    fuselage(stations, Gl, n=n, name='canopy')
    F = mat('steel')
    for x, ry, rz, zc in frames:
        loft([ell(x - 0.02, ry, rz, zc, n=n, zbot=0.01), ell(x + 0.02, ry, rz, zc, n=n, zbot=0.01)], F)


def prop_disc(x, y, z, r):
    """A faint disc that suggests a turning propeller (no outline)."""
    m = bpy.data.materials.new('disc')
    m.use_nodes = True
    nt = m.node_tree
    bsdf = nt.nodes.get('Principled BSDF')
    bsdf.inputs['Base Color'].default_value = (0.05, 0.05, 0.045, 1)
    bsdf.inputs['Alpha'].default_value = 0.16
    ob = cyl(r, 0.01, (x, y, z), 'X', m, 40, name='disc')
    bpy.context.scene.collection.objects.unlink(ob)
    bpy.data.collections['NoOutline'].objects.link(ob)
    return ob


def propeller(x, z, r, blades, m_spin, y=0.0, spinner=0.28, length=0.6, phase=15):
    B = mat('#2E2F2C', rough=0.6)
    prop_disc(x + 0.14, y, z, r + spinner * 0.4)
    cyl(spinner, length, (x + length / 2, y, z), 'X', m_spin, 16, r2=0.02, smooth=True)
    for k in range(blades):
        a = math.radians(phase + 360 * k / blades)
        c, sn = math.cos(a), math.sin(a)
        mid = r / 2 + spinner * 0.4
        box((0.06, 0.2, r), (x + 0.12, y + c * mid, z + sn * mid), B, rot=(math.degrees(a) - 90, 18 * 0, 0), bevel=0.02)
        box((0.07, 0.21, 0.12), (x + 0.12, y + c * (r + spinner * 0.4 - 0.06), z + sn * (r + spinner * 0.4 - 0.06)), mat('#8A7D55'),
            rot=(math.degrees(a) - 90, 0, 0))


def tailplane(x_le, z, span, chord, tip_chord, m):
    for sgn in (1, -1):
        wing((x_le, sgn * 0.15, z, chord, 0.1), (x_le - 0.25, sgn * span, z + 0.05, tip_chord, 0.08), m, name='tail')


def fin(x0, z0, h, chord, tip, m, y=0.0, t=0.07):
    xb = x0 - chord
    prism([(x0 + 0.5, z0 - 0.05), (xb - 0.2, z0 - 0.05), (xb - 0.25, z0 + h * 0.55), (xb - 0.15, z0 + h * 0.88),
           (xb + tip * 0.25, z0 + h), (xb + tip * 0.7, z0 + h * 0.97), (xb + tip, z0 + h * 0.85),
           (x0 - 0.25, z0 + h * 0.3), (x0 + 0.1, z0 + 0.12)], y - t, y + t, m, bevel=0.02)


def fighter():
    M = mat('#5E6646', kind='twotone', under='under', noise=0.07)
    S = mat('#6E7366')
    fuselage([(4.5, 0.27, 0.3, 0.0), (4.1, 0.42, 0.46, 0.02), (3.0, 0.5, 0.56, 0.04), (1.2, 0.52, 0.6, 0.06),
              (-0.2, 0.47, 0.56, 0.08), (-1.8, 0.34, 0.44, 0.13), (-3.3, 0.2, 0.3, 0.2), (-4.4, 0.08, 0.18, 0.28), (-4.55, 0, 0, 0.3)], M)
    canopy([(1.9, 0, 0, 0.5), (1.55, 0.24, 0.2, 0.5), (0.9, 0.3, 0.34, 0.5), (0.2, 0.28, 0.32, 0.5), (-0.6, 0.16, 0.16, 0.5), (-1.2, 0, 0, 0.52)],
           frames=[(0.95, 0.31, 0.35, 0.5), (0.15, 0.29, 0.33, 0.5)])
    for sgn in (1, -1):
        wing((1.75, sgn * 0.4, -0.38, 2.3, 0.15), (0.95, sgn * 5.0, -0.02, 1.05, 0.1), M, name='wing')
        wing((0.95, sgn * 5.0, -0.02, 1.05, 0.1), (0.75, sgn * 5.25, 0.0, 0.6, 0.08), M, name='wingtip')
        cyl(0.03, 0.5, (1.9, sgn * 2.2, -0.2), 'X', mat('gunmetal'), 8)  # wing gun
    tailplane(-3.4, 0.25, 1.9, 1.0, 0.55, M)
    fin(-3.6, 0.25, 1.55, 0.7, 0.55, M)
    # radiator under the belly and exhaust stubs
    loft([ell(0.6, 0.28, 0.08, -0.62, p=4), ell(-0.6, 0.3, 0.22, -0.64, p=4), ell(-1.4, 0.2, 0.05, -0.5, p=4)], M)
    propeller(4.5, 0.0, 1.35, 3, S)
    cyl(0.015, 0.6, (-1.6, 0, 0.82), 'Z', mat('steel'), 6, rot=(0, -20, 0))  # aerial mast


def close_support():
    with group((0, 0, 0), (0, 10, 0)):
        _close_support()


def _close_support():
    M = mat('#6B6F5E', kind='twotone', under='under', noise=0.07)
    S = mat('#55594C')
    fuselage([(3.9, 0.55, 0.55, 0.0), (3.5, 0.68, 0.68, 0.0), (2.6, 0.66, 0.7, 0.02), (1.2, 0.6, 0.7, 0.05),
              (-0.6, 0.5, 0.62, 0.08), (-2.4, 0.34, 0.44, 0.15), (-4.0, 0.16, 0.26, 0.25), (-4.6, 0, 0, 0.3)], M)
    # radial-engine cowling ring with dark intake
    cyl(0.72, 0.5, (3.75, 0, 0.0), 'X', S, 24, r2=0.68)
    cyl(0.6, 0.05, (4.02, 0, 0.0), 'X', mat('#2B2A26'), 24)
    # long two-seat glasshouse with gunner's gun
    canopy([(2.35, 0, 0, 0.6), (2.0, 0.28, 0.18, 0.6), (1.3, 0.36, 0.38, 0.6), (-0.6, 0.34, 0.36, 0.6), (-1.4, 0.22, 0.2, 0.6), (-1.65, 0, 0, 0.62)],
           frames=[(1.3, 0.37, 0.39, 0.6), (0.65, 0.37, 0.39, 0.6), (0.0, 0.36, 0.38, 0.6), (-0.7, 0.35, 0.36, 0.6)])
    cyl(0.03, 0.8, (-1.75, 0.0, 0.78), 'X', mat('gunmetal'), 8, rot=(0, -14, 0))
    for sgn in (1, -1):
        wing((2.1, sgn * 0.5, -0.45, 2.6, 0.16), (1.3, sgn * 5.6, 0.18, 1.3, 0.1), M, name='wing')
        wing((1.3, sgn * 5.6, 0.18, 1.3, 0.1), (1.05, sgn * 5.9, 0.22, 0.7, 0.08), M, name='wingtip')
        # fixed gear: strut and spatted wheel
        y = sgn * 1.55
        beam((1.3, y, -0.35), (1.15, y, -1.45), 0.16, 0.3, M)
        fuselage([(1.85, 0.0, 0.0, -1.6), (1.65, 0.16, 0.22, -1.6), (1.3, 0.22, 0.32, -1.6), (0.8, 0.2, 0.3, -1.58), (0.2, 0.06, 0.08, -1.5), (0.05, 0, 0, -1.48)], M, n=14, name='spat')
        cyl(0.26, 0.12, (1.15, y, -1.68), 'Y', mat('rubber'), 14)
        # dive brake slats under the wing
        box((0.12, 1.6, 0.04), (0.2, sgn * 3.3, -0.42), S)
    for o in [o for o in bpy.context.scene.objects if o.name.startswith('spat')]:
        pass
    # move the spats onto the struts
    spats = [o for o in bpy.context.scene.objects if o.name.startswith('spat')]
    for o, sgn in zip(spats, (1, -1)):
        o.location.y = sgn * 1.55
    tailplane(-3.7, 0.3, 2.1, 1.15, 0.65, M)
    fin(-3.9, 0.3, 1.6, 0.85, 0.65, M)
    # bomb on a crutch under the belly
    Bm = mat('#3F4235')
    fuselage([(1.6, 0, 0, -0.95), (1.3, 0.18, 0.18, -0.95), (0.0, 0.2, 0.2, -0.95), (-0.5, 0.1, 0.1, -0.95), (-0.7, 0, 0, -0.95)], Bm, n=12, name='bomb')
    for a in (0, 90):
        box((0.35, 0.5, 0.02), (-0.6, 0, -0.95), Bm, rot=(a, 0, 0))
    beam((0.6, 0, -0.55), (0.6, 0, -0.78), 0.1, 0.1, S)
    propeller(4.05, 0.0, 1.5, 3, S, spinner=0.25, length=0.45)


def bomber():
    M = mat('#4E5640', kind='twotone', under='under', noise=0.07)
    S = mat('#5A5F52')
    fuselage([(7.4, 0.0, 0.0, 0.05), (7.1, 0.55, 0.55, 0.0), (6.2, 0.92, 0.95, 0.05), (4.2, 1.0, 1.05, 0.1),
              (0.5, 0.95, 1.0, 0.1), (-3.0, 0.7, 0.8, 0.2), (-6.0, 0.35, 0.45, 0.4), (-7.6, 0.12, 0.2, 0.6), (-7.8, 0, 0, 0.62)], M, n=20)
    # glazed nose and cockpit
    canopy([(7.5, 0, 0, 0.02), (7.2, 0.5, 0.52, 0.0), (6.5, 0.8, 0.85, 0.02), (6.2, 0.86, 0.9, 0.03)], n=20,
           frames=[(6.9, 0.7, 0.72, 0.01), (6.5, 0.82, 0.86, 0.02)])
    canopy([(5.6, 0, 0, 0.95), (5.2, 0.45, 0.3, 0.92), (4.4, 0.55, 0.42, 0.95), (3.6, 0.45, 0.32, 0.98), (3.2, 0, 0, 1.0)],
           frames=[(4.4, 0.56, 0.43, 0.95)])
    # dorsal turret
    sphere(0.48, (0.0, 0, 1.05), mat('glass', kind='glass'), scale=(1.1, 1, 0.8), half=True)
    for y in (0.1, -0.1):
        cyl(0.03, 0.9, (-0.6, y, 1.3), 'X', mat('gunmetal'), 8, rot=(0, -8, 0))
    for sgn in (1, -1):
        wing((3.0, sgn * 0.8, 0.0, 3.8, 0.16), (1.4, sgn * 11.5, 0.5, 1.6, 0.1), M, name='wing')
        wing((1.4, sgn * 11.5, 0.5, 1.6, 0.1), (1.0, sgn * 11.9, 0.52, 0.8, 0.08), M, name='wingtip')
        y = sgn * 3.6
        fuselage([(4.3, 0.55, 0.55, 0.05), (3.6, 0.72, 0.72, 0.0), (1.5, 0.68, 0.75, -0.05), (-0.8, 0.45, 0.5, -0.05), (-2.0, 0, 0, 0.0)], M, n=16, name='nacelle')
        nac = [o for o in bpy.context.scene.objects if o.name.startswith('nacelle')][-1]
        nac.location.y = y
        cyl(0.62, 0.08, (4.32, y, 0.05), 'X', mat('#2B2A26'), 20)
        propeller(4.3, 0.05, 1.65, 3, S, y=y, spinner=0.26, length=0.5, phase=30 if sgn > 0 else 75)
    # tailplane with twin end-plate fins
    tailplane(-6.0, 0.6, 3.6, 1.6, 1.0, M)
    for y in (3.45, -3.45):
        prism([(-6.0, 0.2), (-7.6, 0.2), (-7.8, 1.6), (-7.2, 2.0), (-6.5, 1.8), (-6.1, 0.6)], y - 0.08, y + 0.08, M, bevel=0.03)
    cyl(0.03, 1.2, (-8.2, 0.0, 0.62), 'X', mat('gunmetal'), 8)

# ------------------------------------------------------------------ ships
import equipment_lib as _L  # noqa: E402


def hull(L, B, deck, rake=0.12, flare=0.86, band=1.0, stern_min=0.55, n=40, col='ship', deckcol='deck_steel',
         cruiser_stern=True, extra=None):
    """Above-water hull. deck(x) gives the deck height; rake tilts the stem forward."""
    _L.HULL['band'] = band
    m = mat(col, kind='hull', under=deckcol, noise=0.06)
    xs = [-L / 2 + L * i / n for i in range(n + 1)]
    # extra stations for deck steps
    if extra:
        xs = sorted(set(xs + extra))
    rings = []
    for x in xs:
        t = 2 * x / L
        if t >= 0:
            b = (1 - t ** 2.0) ** 0.6
        else:
            b = (1 - abs(t) ** 4) ** 0.5
            b = max(b, stern_min if not cruiser_stern else b)
            if cruiser_stern and t < -0.9:
                b = max(b, 0.0)
        b = max(b, 0.006) * B / 2
        zd = deck(x)
        tb = max(0.0, (t - 0.75) / 0.25)
        fl = flare + (1 - flare) * (1 - tb) if t > 0 else flare + 0.06
        stern_tuck = max(0.0, (-t - 0.9) / 0.1) * 0.03 * L
        def X(z):
            return x + rake * z * tb * 3 + (stern_tuck * (1 - z / zd) if t < 0 else 0)
        rings.append([(X(0), -b * fl, 0), (X(zd * 0.55), -b * 0.98, zd * 0.55), (X(zd), -b, zd),
                      (X(zd), b, zd), (X(zd * 0.55), b * 0.98, zd * 0.55), (X(0), b * fl, 0)])
    return loft(rings, m, name='hull')


def sbox(x, y, z0, lx, ly, h, m, bevel=0.0):
    return box((lx, ly, h), (x, y, z0 + h / 2), m, bevel=bevel)


def funnel(x, z0, h, rx, ry, m, rake=0.15, cap=True):
    rings = [[(px + rake * (z - z0), py, z) for px, py, _ in ell(0, rx, ry, 0, n=18)]
             for z in (z0, z0 + h)]
    rings = [[(x + rake * (z - z0) + py, pz, z) for (px, py, pz) in ell(0, rx, ry, n=18)] for z in (z0, z0 + h)]
    loft(rings, m, name='funnel')
    if cap:
        top = z0 + h
        loft([[(x + rake * h + py * 1.04, pz * 1.04, top - 0.05) for (px, py, pz) in ell(0, rx, ry, n=18)],
              [(x + rake * h + py * 1.04, pz * 1.04, top + h * 0.06) for (px, py, pz) in ell(0, rx, ry, n=18)]],
             mat('ink', rough=0.8), name='cap')


def turret(x, z0, w, l, h, nb, blen, br, m, facing=1, barbette=True, elev=4):
    f = facing
    pts = [(-l / 2, 0), (l / 2, 0), (l / 2, h * 0.62), (l / 2 - h * 0.55, h), (-l / 2 + h * 0.2, h), (-l / 2, h * 0.8)]
    prism([(x + f * px, z0 + pz) for px, pz in pts], -w / 2, w / 2, m, bevel=min(w, h) * 0.04)
    if barbette:
        cyl(w * 0.46, z0 - (z0 - h * 0.6), (x, 0, z0 - h * 0.3 + 0.01), 'Z', m, 20)
    G = mat('ship_dark')
    for i in range(nb):
        y = -w / 2 + w * (i + 1) / (nb + 1)
        cx = x + f * (l / 2 + blen / 2 - 0.3)
        cyl(br, blen, (cx, y, z0 + h * 0.45), 'X', G, 10, rot=(0, -f * elev, 0))
        cyl(br * 1.6, blen * 0.18, (x + f * (l / 2 + blen * 0.06), y, z0 + h * 0.45), 'X', G, 10, rot=(0, -f * elev, 0))


def mast(x, z0, h, m, yard=0.0, tripod=0.0):
    cyl(h * 0.012 + 0.08, h, (x, 0, z0 + h / 2), 'Z', m, 8)
    if tripod:
        for y in (tripod, -tripod):
            tube_path([(x - tripod * 0.6, y, z0), (x, 0, z0 + h * 0.62)], h * 0.01 + 0.06, m, n=6)
    if yard:
        cyl(0.07, yard, (x, 0, z0 + h * 0.78), 'Y', m, 6)


def destroyer():
    S = mat('ship', noise=0.06)
    Sd = mat('ship_dark', noise=0.06)
    D = mat('deck_steel')
    def deck(x):
        return 6.6 + max(0, x - 15) * 0.03 if x > 15 else 4.6 + max(0, -x - 40) * 0.02
    hull(100, 10, deck, rake=0.3, band=0.9, extra=[14.6, 15.0])
    # forecastle bulwark step
    # bridge
    sbox(25, 0, 6.6, 9, 6.5, 2.6, S, 0.1)
    sbox(26, 0, 9.2, 6, 5.5, 2.2, S, 0.1)
    sbox(26.8, 0, 11.4, 4.2, 6.2, 0.4, Sd)
    box((0.15, 4.6, 0.9), (29.0, 0, 10.6), mat('glass', kind='glass'))
    mast(22.5, 11.4, 12, Sd, yard=4.5, tripod=1.4)
    # funnels
    funnel(10, 6.6, 6.5, 2.2, 1.6, S, rake=0.15)
    funnel(-3, 4.6, 7.5, 2.2, 1.6, S, rake=0.15)
    sbox(10, 0, 6.6, 6, 3.5, 1.0, S)
    sbox(-3, 0, 4.6, 6, 3.5, 1.3, S)
    # guns: two forward, two aft, single mounts with shields
    for gx, gz, f in ((40, 6.9, 1), (33, 8.4, 1), (-30, 6.0, -1), (-40, 4.9, -1)):
        if gz > 7.5 or (f < 0 and gz > 5.5):
            sbox(gx, 0, gz - 1.5 if f > 0 else gz - 1.4, 4, 3.6, 1.5 if f > 0 else 1.4, S)
        turret(gx, gz, 2.6, 3.6, 2.2, 1, 4.2, 0.14, S, facing=f, barbette=False)
    # torpedo tubes on turntables
    for tx in (-12, -20):
        cyl(1.3, 0.4, (tx, 0, 4.8), 'Z', Sd, 16)
        for k in range(3):
            cyl(0.28, 6.0, (tx, -0.6 + k * 0.6, 5.4), 'X', Sd, 10, rot=(0, 0, 12))
    # aft deckhouse, searchlight, depth-charge racks
    sbox(-22, 0, 4.6, 5, 3.6, 2.0, S, 0.1)
    cyl(0.6, 0.8, (-22, 0, 7.0), 'Z', Sd, 12)
    for y in (2.8, -2.8):
        box((4.0, 0.9, 0.9), (-47, y, 5.0), Sd, rot=(0, 0, 0))


def cruiser():
    S = mat('ship', noise=0.06)
    Sd = mat('ship_dark', noise=0.06)
    def deck(x):
        return 10.0 + max(0, x - 40) * 0.035 if x > -10 else 8.0 + (x + 10) * 0 if x < -14 else 10.0
    hull(180, 18, lambda x: (10.2 + max(0, x - 40) * 0.035) if x > -12 else 8.2, rake=0.45, band=1.4, extra=[-12.4, -12.0],
         deckcol='deck')
    # turrets: A, B (raised), X (raised), Y
    turret(64, 10.4, 6.5, 8.5, 3.6, 2, 13, 0.28, S, facing=1)
    sbox(50, 0, 10.2, 8, 7, 2.6, S)
    turret(50, 12.8, 6.5, 8.5, 3.6, 2, 13, 0.28, S, facing=1)
    sbox(-52, 0, 8.2, 8, 7, 1.6, S)
    turret(-52, 9.8, 6.5, 8.5, 3.6, 2, 13, 0.28, S, facing=-1)
    # bridge tower
    sbox(32, 0, 10.2, 14, 10, 4, S, 0.15)
    sbox(33, 0, 14.2, 10, 8, 4, S, 0.15)
    sbox(34, 0, 18.2, 7, 7, 3.4, S, 0.15)
    box((0.2, 5.5, 1.2), (37.6, 0, 20.4), mat('glass', kind='glass'))
    sbox(33, 0, 21.6, 4, 4, 2.6, Sd, 0.1)
    cyl(1.1, 1.0, (33, 0, 24.7), 'Z', Sd, 12)  # director
    mast(29, 21.6, 18, Sd, yard=8, tripod=2.4)
    # funnels and midships deckhouse
    sbox(0, 0, 10.2, 40, 11, 3.2, S, 0.15)
    funnel(12, 13.4, 9, 3.4, 2.4, S, rake=0.18)
    funnel(-4, 13.4, 9, 3.4, 2.4, S, rake=0.18)
    # catapult, crane and secondary mounts
    box((14, 1.2, 0.8), (-14, 0, 13.8), Sd, rot=(0, 0, 20))
    beam((-22, 2, 13.4), (-18, 2, 20), 0.6, 0.6, Sd)
    beam((-18, 2, 20), (-12, 2, 17), 0.4, 0.4, Sd)
    for x in (18, 4, -10):
        turret(x, 13.4, 2.6, 3.4, 1.8, 2, 4.5, 0.12, S, facing=1 if x > 0 else -1, barbette=False)
    mast(-28, 13.4, 16, Sd, yard=6, tripod=2.0)
    sbox(-28, 0, 8.2, 10, 8, 5.2, S, 0.15)


def battleship():
    S = mat('#737A7C', noise=0.06)
    Sd = mat('ship_dark', noise=0.06)
    hull(250, 34, lambda x: (11.5 + max(0, x - 50) * 0.05) if x > -60 else 9.5, rake=0.5, band=1.8,
         flare=0.9, extra=[-60.5, -60.0], deckcol='deck')
    # armour belt
    loft([[(x, -16.9 * (1 - (2 * x / 250) ** 2) ** 0.6, z) for x, z in ((-50, 2.2), (60, 2.2), (60, 6.2), (-50, 6.2))]] * 1 +
         [[(x, -17.3 * (1 - (2 * x / 250) ** 2) ** 0.6, z) for x, z in ((-50, 2.2), (60, 2.2), (60, 6.2), (-50, 6.2))]],
         Sd, name='belt') if False else None
    # four big triple turrets, superfiring pairs fore and aft
    for x, z, f, raised in ((92, 12.2, 1, 0), (70, 12.2, 1, 4.2), (-68, 9.5, -1, 4.2), (-90, 9.5, -1, 0)):
        if raised:
            sbox(x, 0, z, 15, 14, raised, S)
        turret(x, z + raised, 14, 17, 6.4, 3, 24, 0.7, S, facing=f, elev=4)
    # massive tower superstructure
    sbox(30, 0, 12, 40, 22, 6, S, 0.2)
    sbox(36, 0, 18, 24, 16, 6, S, 0.2)
    loft([[(36 + py, pz, 24) for (px, py, pz) in ell(0, 7, 6, n=16, p=4)],
          [(38 + py, pz, 44) for (px, py, pz) in ell(0, 4.4, 4.0, n=16, p=4)]], S, name='tower')
    for zz in (29, 34, 39.5):
        sbox(37.5 + (zz - 29) * 0.1, 0, zz, 14 - (zz - 29) * 0.5, 13 - (zz - 29) * 0.4, 0.8, Sd)
    box((0.25, 7, 1.6), (44.0, 0, 36.2), mat('glass', kind='glass'))
    sbox(38.5, 0, 44, 9, 9, 3.4, Sd, 0.15)
    cyl(2.0, 1.6, (38.5, 0, 48.2), 'Z', Sd, 14)
    mast(34, 46, 14, Sd, yard=12)
    # one big raked funnel
    sbox(6, 0, 12, 24, 18, 6, S, 0.2)
    funnel(4, 18, 15, 7.5, 5.2, S, rake=0.22)
    # secondary twin turrets on the deckhouse edge
    for x in (26, 10, -6):
        y = -10.5
        prism([(x - 3, 18.0), (x + 3, 18.0), (x + 3, 19.6), (x + 2, 20.6), (x - 3, 20.6)], y - 2.2, y + 2.2, S, bevel=0.1)
        for yy in (y - 0.9, y + 0.9):
            cyl(0.22, 7, (x + 6, yy, 19.5), 'X', Sd, 8)
    sbox(-12, 0, 12, 22, 16.4, 5.4, S, 0.2)
    # aft superstructure, mainmast, catapult, crane
    sbox(-38, 0, 12, 20, 14, 7, S, 0.2)
    sbox(-37, 0, 19, 10, 9, 4, S, 0.15)
    cyl(1.6, 1.4, (-37, 0, 23.7), 'Z', Sd, 14)
    mast(-28, 18, 22, Sd, yard=9, tripod=2.6)
    box((18, 1.4, 0.9), (-56, 0, 15.2), Sd, rot=(0, 0, 25))
    beam((-50, -7, 12), (-48, -7, 24), 0.9, 0.9, Sd)
    beam((-48, -7, 24), (-40, -7, 21), 0.6, 0.6, Sd)
    # anti-aircraft guns along the deck edge
    for x in range(-24, 40, 8):
        cyl(0.8, 1.0, (x, -13.5, 18.5 if -23 < x < 18 else 12.5), 'Z', Sd, 10)


def carrier():
    S = mat('ship', noise=0.06)
    Sd = mat('ship_dark', noise=0.06)
    hull(220, 26, lambda x: 10.0 + max(0, x - 50) * 0.04, rake=0.45, band=1.5)
    # hangar sides between hull and flight deck, with openings
    sbox(-5, 0, 10, 180, 24, 9, S)
    for k in range(9):
        x = -80 + k * 18
        box((10, 0.4, 4.2), (x, -12.05, 14.6), mat('#3A3F42'))
    # flight deck overhanging bow and stern, wooden top
    _L.HULL['band'] = -99
    D = mat('#6E7173', kind='hull', under='deck', noise=0.08)
    plan([(-112, -15), (98, -15), (112, -8), (114, 0), (112, 8), (98, 15), (-112, 15), (-114, 0)], 19, 20.4, D, name='flightdeck')
    for x in (-108, -96, 96, 106):
        beam((x, -10, 10.5 if abs(x) < 100 else 9.0), (x, -10, 19), 0.8, 0.8, Sd)
        beam((x, 10, 10.5 if abs(x) < 100 else 9.0), (x, 10, 19), 0.8, 0.8, Sd)
    # deck markings omitted (no text); a few parked aircraft at the stern
    A = mat('#5E6646', noise=0.05)
    for i, (x, y) in enumerate([(-70, -6), (-70, 6), (-82, 0), (-94, -6), (-94, 6)]):
        box((7, 1.1, 1.1), (x, y, 21.2), A, bevel=0.3)
        box((2.4, 11, 0.3), (x + 1.2, y, 21.0), A)
        box((1.2, 4, 0.2), (x - 3.0, y, 21.4), A)
        box((1.4, 0.2, 1.6), (x - 3.2, y, 22.0), A)
    # island on the starboard side with funnel and mast
    sbox(18, 11.5, 20.4, 26, 5, 6, S, 0.15)
    sbox(20, 11.5, 26.4, 14, 4.5, 5, S, 0.15)
    box((0.2, 4.0, 1.2), (27.1, 11.5, 29.6), mat('glass', kind='glass'))
    funnel(8, 26.4, 10, 5.5, 3.0, S, rake=0.12)
    [o for o in bpy.context.scene.objects if o.name.startswith('funnel')][-1].location.y = 11.5
    [o for o in bpy.context.scene.objects if o.name.startswith('cap')][-1].location.y = 11.5
    mast(22, 31.4, 16, Sd, yard=7, tripod=1.8)
    for o in bpy.context.scene.objects:
        if o.name.startswith(('cyl', 'tube')) and o.location.x == 22:
            o.location.y = 11.5
    # anti-aircraft gun tubs along the side
    for x in (-60, -30, 0, 40, 70):
        cyl(1.8, 1.6, (x, -13.5, 18.0), 'Z', Sd, 12)
        cyl(0.15, 4, (x + 1.5, -13.5, 19.2), 'X', Sd, 6, rot=(0, -30, 0))


def submarine():
    _L.HULL['band'] = 0.35
    H = mat('#5B6268', noise=0.07)
    Hs = mat('#5B6268', kind='hull', under='#4A5056', noise=0.07)
    Hd = mat('#454B50', noise=0.07)
    L_, R = 76, 3.4
    rings = []
    for i in range(31):
        x = -L_ / 2 + L_ * i / 30
        t = 2 * x / L_
        k = max(0.02, (1 - abs(t) ** 2.4)) ** 0.5
        zc = -1.1 + max(0, t - 0.6) * 4.0 - max(0, -t - 0.7) * 1.0
        ry, rz = R * k, R * k * 0.95
        pts = []
        for j in range(17):
            a = math.pi * j / 16
            pts.append((x, -ry * math.cos(a), max(0.0, zc + rz * math.sin(a))))
        rings.append(pts)
    loft(rings, Hs, name='subhull')
    # flat deck casing with a raised bow
    prism([(-27, 1.2), (-22, 2.45), (22, 2.45), (29, 2.75), (30.5, 2.5), (26, 1.3)], -1.3, 1.3, Hd, bevel=0.05)
    # conning tower (sail): bridge at the front, gun platform stepped down at the back
    prism([(-2.6, 1.5), (8.4, 1.5), (8.2, 4.4), (7.4, 6.1), (1.6, 6.1), (1.2, 4.9), (-2.0, 4.9), (-2.8, 3.2)], -1.15, 1.15, H, bevel=0.12)
    box((5.6, 2.4, 0.35), (4.6, 0, 6.25), Hd, bevel=0.05)
    for x, h in ((4.6, 4.6), (3.4, 3.8), (2.3, 2.8)):
        cyl(0.17 if h > 3 else 0.24, h, (x, 0, 6.3 + h / 2), 'Z', Hd, 8)
    cyl(0.5, 0.5, (-0.6, 0, 5.15), 'Z', Hd, 10)
    cyl(0.07, 2.2, (0.2, 0, 5.7), 'X', Hd, 6, rot=(0, -25, 0))
    # free-flooding holes along the casing
    for k in range(15):
        box((0.7, 0.05, 0.14), (-20 + k * 2.9, -1.31, 2.25), mat('#24262A'))
    # deck gun forward of the sail and an anti-aircraft gun aft
    cyl(0.5, 1.0, (12, 0, 3.0), "Z", Hd, 10)
    box((1.3, 0.9, 1.0), (12.2, 0, 3.9), Hd, bevel=0.08)
    cyl(0.15, 4.6, (14.7, 0, 4.05), "X", Hd, 8, rot=(0, -6, 0))

# ------------------------------------------------------------------ infantry kit
def flatband(points, w, t, m, z=0.0, name='band'):
    """A strap lying on the ground along a 2D polyline (x, y)."""
    pts = [Vector((x, y, 0)) for x, y in points]
    left, right = [], []
    for i, p in enumerate(pts):
        d = (pts[min(i + 1, len(pts) - 1)] - pts[max(i - 1, 0)]).normalized()
        nrm = Vector((-d.y, d.x, 0))
        left.append(p + nrm * w / 2)
        right.append(p - nrm * w / 2)
    rings = [[(l.x, l.y, z), (r.x, r.y, z), (r.x, r.y, z + t), (l.x, l.y, z + t)] for l, r in zip(left, right)]
    return loft(rings, m, name=name)


def lying(profile, t, m, z0=0.0, bevel=0.004, name='part'):
    """A flat part lying on its side: profile drawn as the side view in (x, y)."""
    return plan(profile, z0, z0 + t, m, name=name, bevel=bevel)


def rifle_bolt():
    W, S = mat('wood', rough=0.55), mat('gunmetal', rough=0.4, metal=0.6)
    lying([(0.0, -0.075), (0.05, -0.08), (0.34, -0.03), (0.44, -0.024), (0.6, -0.028), (1.07, -0.012), (1.1, 0.008),
           (0.6, 0.014), (0.44, 0.014), (0.38, 0.004), (0.3, 0.016), (0.0, 0.062)], 0.042, W)
    lying([(0.0, -0.075), (0.012, -0.077), (0.012, 0.062), (0.0, 0.062)], 0.044, S)  # butt plate
    cyl(0.017, 0.2, (0.53, 0.024, 0.022), 'X', S, 12)
    cyl(0.009, 0.62, (0.93, 0.024, 0.022), 'X', S, 10)
    for x in (0.8, 1.02):
        cyl(0.024, 0.018, (x, 0.0, 0.022), 'X', S, 12)
    box((0.012, 0.016, 0.008), (1.2, 0.036, 0.022), S)
    cyl(0.005, 0.04, (0.47, 0.012, 0.05), 'Z', S, 6, rot=(35, 0, 0))
    sphere(0.011, (0.47, 0.0, 0.066), S, segs=8, rings=5)
    lying([(0.4, -0.025), (0.52, -0.025), (0.5, -0.05), (0.42, -0.05)], 0.012, S, z0=0.016)
    flatband([(0.18, -0.04), (0.35, -0.11), (0.6, -0.12), (0.85, -0.08), (0.98, -0.02)], 0.022, 0.006, mat('leather'))


def rifle_semi():
    W, S = mat('#6E5034', rough=0.55), mat('gunmetal', rough=0.4, metal=0.6)
    lying([(0.0, -0.075), (0.05, -0.078), (0.3, -0.036), (0.36, -0.05), (0.42, -0.03), (0.6, -0.03), (0.86, -0.018),
           (0.88, 0.004), (0.6, 0.012), (0.42, 0.014), (0.33, 0.006), (0.28, 0.018), (0.0, 0.058)], 0.044, W)
    lying([(0.62, 0.012), (0.84, 0.01), (0.84, 0.03), (0.62, 0.034)], 0.036, W, z0=0.004)  # upper handguard
    cyl(0.019, 0.24, (0.52, 0.024, 0.022), 'X', S, 12)
    cyl(0.009, 0.4, (1.0, 0.024, 0.022), 'X', S, 10)
    cyl(0.006, 0.32, (0.98, 0.044, 0.022), 'X', S, 6)  # gas tube
    cyl(0.014, 0.03, (1.19, 0.024, 0.022), 'X', S, 10)
    lying([(0.44, -0.03), (0.54, -0.03), (0.53, -0.085), (0.45, -0.085)], 0.032, S, z0=0.006)  # box magazine
    lying([(0.38, -0.03), (0.44, -0.03), (0.43, -0.055), (0.39, -0.055)], 0.01, S, z0=0.017)
    box((0.03, 0.012, 0.02), (0.45, 0.03, 0.05), S)
    flatband([(0.12, -0.04), (0.3, -0.12), (0.6, -0.13), (0.8, -0.06), (0.86, -0.02)], 0.026, 0.005, mat('webbing'))


def rifle_assault():
    W, S = mat('#6A4C33', rough=0.55), mat('gunmetal', rough=0.4, metal=0.6)
    Sd = mat('#3B3F41', rough=0.45, metal=0.5)
    lying([(0.0, -0.06), (0.04, -0.064), (0.22, -0.018), (0.24, 0.022), (0.0, 0.05)], 0.04, W)  # butt
    lying([(0.22, -0.02), (0.52, -0.02), (0.52, 0.03), (0.24, 0.03)], 0.04, Sd)  # stamped receiver
    lying([(0.3, -0.02), (0.35, -0.02), (0.33, -0.09), (0.28, -0.09)], 0.034, W)  # pistol grip
    # curved magazine
    mag = []
    for i in range(7):
        a = i / 6
        mag.append((0.4 + a * 0.06, -0.02 - a * 0.14 + a * a * 0.02))
    for i in reversed(range(7)):
        a = i / 6
        mag.append((0.44 + a * 0.07, -0.02 - a * 0.14 + a * a * 0.02))
    lying(mag, 0.03, Sd, z0=0.005)
    lying([(0.52, -0.015), (0.72, -0.01), (0.72, 0.022), (0.52, 0.026)], 0.04, W)  # handguard
    for k in range(3):
        box((0.03, 0.006, 0.004), (0.57 + k * 0.05, 0.005, 0.042), Sd)
    cyl(0.009, 0.26, (0.83, 0.01, 0.02), 'X', S, 10)
    cyl(0.014, 0.04, (0.96, 0.01, 0.02), 'X', S, 10)
    box((0.02, 0.018, 0.01), (0.9, 0.028, 0.02), S)
    lying([(0.27, -0.02), (0.33, -0.02), (0.33, -0.04), (0.27, -0.04)], 0.01, S, z0=0.015)
    box((0.03, 0.012, 0.02), (0.4, 0.035, 0.05), S)
    flatband([(0.06, -0.03), (0.2, -0.1), (0.45, -0.16), (0.68, -0.08), (0.72, -0.01)], 0.026, 0.005, mat('#6B6E4E'))


def helmet(style, m):
    strap_m = mat('leather' if style == 1 else 'webbing')
    if style == 1:
        sphere(0.14, (0, 0, 0.03), m, scale=(1.08, 0.95, 0.78), segs=20, rings=10, half=True)
        cyl(0.18, 0.025, (0, 0, 0.03), 'Z', m, 24, r2=0.15, smooth=True)
        cyl(0.012, 0.012, (0, 0, 0.142), 'Z', m, 8)
    elif style == 2:
        rings = []
        for z, r, back in ((0.0, 0.168, 0.03), (0.02, 0.155, 0.025), (0.05, 0.142, 0.015), (0.09, 0.145, 0.0),
                           (0.15, 0.13, 0.0), (0.2, 0.098, 0.0), (0.235, 0.05, 0.0), (0.245, 0.0, 0.0)):
            if r == 0:
                rings.append([(0, 0, z)])
            else:
                rings.append([(r * math.cos(t) * (1.08 if math.cos(t) < 0 else 1.0) - back * (1 if math.cos(t) < 0 else 0),
                               r * math.sin(t) * 0.92, z + (0.012 * (math.cos(t) < 0) if z < 0.03 else 0))
                              for t in [2 * math.pi * i / 24 for i in range(24)]])
        loft(rings, m, name='helmet', smooth=True, cap0=True)
        for y in (0.12, -0.12):
            sphere(0.008, (0.03, y * 1.08, 0.12), m, segs=6, rings=4)
    else:
        sphere(0.145, (0, 0, 0.02), m, scale=(1.05, 0.93, 1.0), segs=22, rings=11, half=True)
        cyl(0.158, 0.02, (0, 0, 0.02), 'Z', m, 24, r2=0.15, smooth=True)
    flatband([(-0.06, -0.15), (-0.02, -0.21), (0.06, -0.23), (0.13, -0.2), (0.15, -0.12)], 0.016, 0.004, strap_m)


def pack(style):
    if style == 1:
        P, B = mat('leather', noise=0.15), mat('blanket', rough=0.95, noise=0.15)
        sbox(0, 0, 0, 0.34, 0.15, 0.3, P, 0.015)
        box((0.35, 0.02, 0.17), (0, -0.08, 0.2), mat('#5B3F29'), bevel=0.006)  # flap
        rings = []
        for i in range(17):
            a = math.pi * i / 16
            rings.append(ell(0, 0.04, 0.04, 0, n=10))
        tube_path([(-0.2, 0.0, 0.12), (-0.19, 0.0, 0.3), (-0.12, 0.0, 0.345), (0.12, 0.0, 0.345), (0.19, 0.0, 0.3), (0.2, 0.0, 0.12)],
                  0.034, B, n=12)
        for x in (-0.09, 0.09):
            box((0.025, 0.012, 0.2), (x, -0.095, 0.16), mat('#4F3624'))
            box((0.03, 0.01, 0.02), (x, -0.1, 0.13), mat('brass', rough=0.35, metal=0.7))
    elif style == 2:
        P = mat('canvas', noise=0.15, rough=0.9)
        sbox(0, 0, 0, 0.32, 0.13, 0.27, P, 0.02)
        loft([ell(-0.16, 0.0001, 0.0001)], P) if False else None
        box((0.33, 0.02, 0.16), (0, -0.075, 0.19), mat('#857B5C', noise=0.12), bevel=0.008)
        for x in (-0.08, 0.08):
            box((0.022, 0.012, 0.16), (x, -0.087, 0.14), mat('webbing'))
            box((0.026, 0.008, 0.016), (x, -0.09, 0.08), mat('brass', rough=0.35, metal=0.7))
        # entrenching tool strapped to the side
        cyl(0.012, 0.3, (0.2, -0.01, 0.28), 'Z', mat('wood'), 8)
        box((0.11, 0.015, 0.14), (0.2, -0.01, 0.08), mat('gunmetal', metal=0.5, rough=0.45), bevel=0.01)
    else:
        P = mat('#6B6E4E', noise=0.14, rough=0.9)
        sbox(0, 0, 0, 0.3, 0.13, 0.24, P, 0.022)
        box((0.31, 0.02, 0.14), (0, -0.075, 0.17), mat('#5D6044', noise=0.12), bevel=0.008)
        cyl(0.055, 0.42, (0, 0.0, 0.3), 'X', mat('#6F6A55', rough=0.95, noise=0.18), 16, smooth=True)  # bedroll
        for x in (-0.12, 0.12):
            cyl(0.058, 0.018, (x, 0, 0.3), 'X', mat('webbing'), 16)
        box((0.022, 0.012, 0.18), (0.0, -0.087, 0.12), mat('webbing'))
        box((0.024, 0.008, 0.014), (0.0, -0.09, 0.06), mat('#6B6A60', metal=0.6, rough=0.4))


def belt(style):
    if style == 1:
        Bm, Pm = mat('leather'), mat('#5E4129')
        flatband([(-0.35, -0.05), (-0.1, 0.0), (0.15, 0.0), (0.35, -0.05)], 0.045, 0.008, Bm)
        for x in (-0.14, 0.12):
            box((0.11, 0.06, 0.05), (x, 0.0, 0.035), Pm, bevel=0.008)
            box((0.115, 0.064, 0.012), (x, -0.004, 0.064), mat('#4F3624'), bevel=0.004)
        box((0.04, 0.05, 0.012), (0.36, -0.055, 0.012), mat('brass', rough=0.35, metal=0.7), bevel=0.003)
        # bayonet in its scabbard
        lying([(-0.3, 0.07), (0.05, 0.075), (0.08, 0.085), (0.05, 0.095), (-0.3, 0.09)], 0.016, mat('#3A3A36'))
        lying([(0.05, 0.075), (0.16, 0.078), (0.16, 0.092), (0.05, 0.095)], 0.02, mat('wood'))
    elif style == 2:
        Bm = mat('webbing', noise=0.12)
        flatband([(-0.35, -0.04), (-0.1, 0.0), (0.15, 0.0), (0.35, -0.04)], 0.05, 0.008, Bm)
        for x in (-0.18, -0.06, 0.06):
            box((0.1, 0.06, 0.055), (x, 0.0, 0.036), mat('#837956', noise=0.12), bevel=0.01)
        box((0.04, 0.054, 0.012), (0.36, -0.045, 0.012), mat('#6B6A60', metal=0.6, rough=0.4))
        cyl(0.075, 0.05, (0.2, -0.1, 0.025), 'Z', mat('#7E7655', noise=0.12), 18, smooth=True)  # canteen
        cyl(0.018, 0.03, (0.29, -0.1, 0.025), 'X', mat('ink'), 8)
    else:
        Bm = mat('#6B6E4E', noise=0.12)
        flatband([(-0.35, -0.04), (-0.1, 0.0), (0.15, 0.0), (0.35, -0.04)], 0.05, 0.008, Bm)
        for x in (-0.2, -0.12, -0.04):
            box((0.07, 0.11, 0.045), (x, 0.02, 0.032), mat('#62654A', noise=0.12), bevel=0.008)
        cyl(0.07, 0.05, (0.15, 0.06, 0.026), 'Z', mat('#5D6044', noise=0.12), 18, smooth=True)
        sphere(0.035, (0.3, 0.06, 0.035), mat('#555B45'), scale=(1.3, 1, 1), segs=12, rings=8)  # grenade
        cyl(0.01, 0.03, (0.35, 0.06, 0.035), 'X', mat('#6B6A60', metal=0.6), 8)


def kit(style):
    with group((-0.56, -0.27, 0), (0, 0, -5)):
        {1: rifle_bolt, 2: rifle_semi, 3: rifle_assault}[style]()
    with group((0.33, 0.16, 0), (0, 0, 25)):
        helmet(style, {1: mat('field_grey', rough=0.55), 2: mat('#5F6450', rough=0.55), 3: mat('#5A6340', rough=0.6)}[style])
    with group((-0.24, 0.3, 0), (0, 0, -8)):
        pack(style)
    with group((-0.05, 0.02, 0), (0, 0, 4)):
        belt(style)


def kit1():
    kit(1)


def kit2():
    kit(2)


def kit3():
    kit(3)


def register(model):
    model('infantry-kit-1', azim=12, elev=36, fill=(0.9, 0.86), ground=True)(kit1)
    model('infantry-kit-2', azim=12, elev=36, fill=(0.9, 0.86), ground=True)(kit2)
    model('infantry-kit-3', azim=12, elev=36, fill=(0.9, 0.86), ground=True)(kit3)
    model('artillery', azim=26, elev=14, fill=(0.88, 0.84), ground=True)(artillery)
    model('truck', azim=24, elev=12, fill=(0.88, 0.84), ground=True)(truck)
    model('fighter', azim=30, elev=17, fill=(0.92, 0.86))(fighter)
    model('close-support', azim=30, elev=17, fill=(0.92, 0.86))(close_support)
    model('bomber', azim=32, elev=20, fill=(0.94, 0.9))(bomber)
    model('destroyer', zscale=1.6, azim=20, elev=12, fill=(0.95, 0.8))(destroyer)
    model('cruiser', zscale=1.6, azim=20, elev=12, fill=(0.95, 0.8))(cruiser)
    model('battleship', zscale=1.45, azim=20, elev=12, fill=(0.95, 0.8))(battleship)
    model('carrier', zscale=1.45, azim=20, elev=12, fill=(0.95, 0.8))(carrier)
    model('submarine', zscale=2.0, azim=20, elev=12, fill=(0.95, 0.8))(submarine)
    model('light-tank', azim=24, elev=13, fill=(0.72, 0.8), ground=True)(light_tank)
    model('medium-tank', azim=24, elev=13, fill=(0.84, 0.82), ground=True)(medium_tank)
    model('heavy-tank', azim=24, elev=13, fill=(0.95, 0.86), ground=True)(heavy_tank)
