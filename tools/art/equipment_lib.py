"""FrontWar equipment art: shared Blender helpers (scene, camera, light, materials,
outline, simple low-poly geometry). Used by equipment.py.

Coordinate convention for every model: X is the length (front of the item is +X),
Y is the width, Z is up, ground or waterline at z = 0. The camera looks from the -Y
side, turned a little towards the front, so items face right.
"""
import math
import os

import bpy
import bmesh
from mathutils import Vector, Matrix

# ---------------------------------------------------------------- palette
PAL = {
    'paper': '#E9DFC7', 'paper_dark': '#CDBF9F', 'ink': '#2B2A26',
    'field_grey': '#6E7366', 'olive': '#5F6B3A', 'steel': '#3E4650',
    'sea': '#2F4250', 'brass': '#B8913A', 'rust': '#8A4B2F',
    # derived, muted, for materials the palette does not cover
    'olive_dark': '#4C5530', 'olive_light': '#77804F', 'grey_light': '#8C9188',
    'khaki': '#8F8664', 'canvas': '#9A8F6C', 'leather': '#6A4A30', 'wood': '#6A4C33',
    'gunmetal': '#4A4E50', 'rubber': '#2E2D2A', 'glass': '#5E7178', 'ship': '#7B8285',
    'ship_dark': '#5A6064', 'deck': '#8C7A5A', 'deck_steel': '#5C6266', 'under': '#9BA39C',
    'tan': '#A89770', 'webbing': '#7D7A5C', 'blanket': '#6F6A58',
}


def lin(hexstr):
    h = hexstr.lstrip('#')
    out = []
    for i in (0, 2, 4):
        c = int(h[i:i + 2], 16) / 255.0
        out.append(c / 12.92 if c <= 0.04045 else ((c + 0.055) / 1.055) ** 2.4)
    return (out[0], out[1], out[2], 1.0)


# ---------------------------------------------------------------- scene
W, H = 512, 320
SS = 2  # supersampling factor, downscaled after render
NOFS = 'NoOutline'


CFG = {'samples': 32, 'device': 'cpu', 'threads': 2}


def configure(quality='draft', device='cpu', threads=2):
    """draft: 32 samples at 2x supersampling (this machine). final: 128 samples at 3x."""
    global SS
    if quality == 'final':
        CFG['samples'], SS = 128, 3
    else:
        CFG['samples'], SS = 32, 2
    CFG['device'] = device
    CFG['threads'] = threads


def _pick_device(s):
    """Use a GPU when asked for 'auto' and one is there, else the CPU."""
    want = CFG['device']
    if want == 'cpu':
        s.cycles.device = 'CPU'
        return 'CPU'
    order = ['CUDA', 'OPTIX', 'HIP', 'ONEAPI', 'METAL'] if want == 'auto' else [want.upper()]
    try:
        prefs = bpy.context.preferences.addons['cycles'].preferences
    except Exception:
        s.cycles.device = 'CPU'
        return 'CPU'
    for kind in order:
        try:
            prefs.compute_device_type = kind
            prefs.refresh_devices() if hasattr(prefs, 'refresh_devices') else prefs.get_devices()
            devs = [d for d in prefs.devices if d.type == kind]
        except Exception:
            continue
        if devs:
            for d in prefs.devices:
                d.use = d.type in (kind,)
            s.cycles.device = 'GPU'
            return kind
    try:
        prefs.compute_device_type = 'NONE'
    except Exception:
        pass
    s.cycles.device = 'CPU'
    return 'CPU'


def reset_scene(samples=None):
    bpy.ops.wm.read_factory_settings(use_empty=True)
    s = bpy.context.scene
    s.render.engine = 'CYCLES'
    CFG['used'] = _pick_device(s)
    s.cycles.samples = samples or CFG['samples']
    s.cycles.use_denoising = True
    s.cycles.max_bounces = 4
    s.cycles.diffuse_bounces = 2
    s.cycles.glossy_bounces = 2
    s.cycles.transmission_bounces = 2
    if CFG['threads'] > 0:
        s.render.threads_mode = 'FIXED'
        s.render.threads = CFG['threads']
    s.render.resolution_x = W * SS
    s.render.resolution_y = H * SS
    s.render.resolution_percentage = 100
    s.render.film_transparent = True
    s.render.image_settings.file_format = 'PNG'
    s.render.image_settings.color_mode = 'RGBA'
    s.view_settings.view_transform = 'Standard'
    s.view_settings.look = 'None'
    s.view_settings.exposure = -0.1
    s.view_settings.gamma = 1.0
    # ambient world (gives soft fill; background stays transparent)
    world = bpy.data.worlds.new('World')
    s.world = world
    world.use_nodes = True
    bg = world.node_tree.nodes.get('Background')
    bg.inputs[0].default_value = lin('#C9C4B4')
    bg.inputs[1].default_value = 0.42
    # outline collection exclusion
    nofs = bpy.data.collections.new(NOFS)
    s.collection.children.link(nofs)
    _setup_freestyle(s)
    MATS.clear()
    return s


def _setup_freestyle(s):
    s.render.use_freestyle = True
    s.render.line_thickness_mode = 'ABSOLUTE'
    s.render.line_thickness = 1.0
    vl = s.view_layers[0]
    vl.use_freestyle = True
    fs = vl.freestyle_settings
    fs.crease_angle = math.radians(128)
    fs.use_smoothness = False
    ls = fs.linesets[0] if len(fs.linesets) else fs.linesets.new('Outline')
    ls.select_by_visibility = True
    ls.visibility = 'VISIBLE'
    ls.select_by_edge_types = True
    ls.select_silhouette = True
    ls.select_border = True
    ls.select_crease = True
    ls.select_material_boundary = True
    ls.select_external_contour = True
    ls.select_by_collection = True
    ls.collection = bpy.data.collections[NOFS]
    ls.collection_negation = 'EXCLUSIVE'
    ls.linestyle = ls.linestyle or bpy.data.linestyles.new('Ink')
    st = ls.linestyle
    st.color = lin('#24231F')[:3]
    st.thickness = 1.25 * SS
    st.alpha = 0.92
    st.caps = 'ROUND'
    st.chaining = 'PLAIN'


# ---------------------------------------------------------------- materials
MATS = {}
HULL = {'band': 0.5}


def mat(key, rough=0.62, metal=0.0, noise=0.08, kind='paint', under=None, spec=0.35):
    """Flat low-poly paint with a faint noise so large panels are not dead flat.
    kind: paint | glass | twotone (top colour key, underside colour `under`)."""
    name = f'{key}_{kind}_{under}_{rough}_{metal}_{HULL["band"] if kind == "hull" else 0}'
    if name in MATS:
        return MATS[name]
    m = bpy.data.materials.new(name)
    m.use_nodes = True
    nt = m.node_tree
    nodes, links = nt.nodes, nt.links
    bsdf = nodes.get('Principled BSDF')
    col = lin(PAL.get(key, key))
    bsdf.inputs['Roughness'].default_value = rough
    bsdf.inputs['Metallic'].default_value = metal
    try:
        bsdf.inputs['Specular IOR Level'].default_value = spec
    except KeyError:
        pass
    if kind == 'glass':
        bsdf.inputs['Base Color'].default_value = col
        bsdf.inputs['Roughness'].default_value = 0.12
        try:
            bsdf.inputs['Specular IOR Level'].default_value = 0.9
        except KeyError:
            pass
        MATS[name] = m
        return m
    base = nodes.new('ShaderNodeRGB')
    base.outputs[0].default_value = col
    colsock = base.outputs[0]
    if kind == 'hull':
        # ship hull: boot-topping band below `band` (object z) and deck colour on top faces
        tc0 = nodes.new('ShaderNodeTexCoord')
        sz = nodes.new('ShaderNodeSeparateXYZ')
        links.new(tc0.outputs['Object'], sz.inputs[0])
        mrb = nodes.new('ShaderNodeMapRange')
        mrb.inputs['From Min'].default_value = HULL['band'] - 0.02
        mrb.inputs['From Max'].default_value = HULL['band'] + 0.02
        links.new(sz.outputs['Z'], mrb.inputs['Value'])
        bandc = nodes.new('ShaderNodeRGB')
        bandc.outputs[0].default_value = lin(PAL['ink'])
        mx1 = nodes.new('ShaderNodeMix')
        mx1.data_type = 'RGBA'
        links.new(mrb.outputs[0], mx1.inputs['Factor'])
        links.new(bandc.outputs[0], mx1.inputs['A'])
        links.new(base.outputs[0], mx1.inputs['B'])
        geo = nodes.new('ShaderNodeNewGeometry')
        sn = nodes.new('ShaderNodeSeparateXYZ')
        links.new(geo.outputs['Normal'], sn.inputs[0])
        mrd = nodes.new('ShaderNodeMapRange')
        mrd.inputs['From Min'].default_value = 0.8
        mrd.inputs['From Max'].default_value = 0.85
        links.new(sn.outputs['Z'], mrd.inputs['Value'])
        deckc = nodes.new('ShaderNodeRGB')
        deckc.outputs[0].default_value = lin(PAL.get(under, under))
        mx2 = nodes.new('ShaderNodeMix')
        mx2.data_type = 'RGBA'
        links.new(mrd.outputs[0], mx2.inputs['Factor'])
        links.new(mx1.outputs['Result'], mx2.inputs['A'])
        links.new(deckc.outputs[0], mx2.inputs['B'])
        # hull a touch lighter towards the deck edge
        mrg = nodes.new('ShaderNodeMapRange')
        mrg.inputs['From Min'].default_value = HULL['band']
        mrg.inputs['From Max'].default_value = HULL['band'] * 7
        mrg.inputs['To Min'].default_value = 0.78
        mrg.inputs['To Max'].default_value = 1.06
        links.new(sz.outputs['Z'], mrg.inputs['Value'])
        cg = nodes.new('ShaderNodeCombineXYZ')
        for i in range(3):
            links.new(mrg.outputs[0], cg.inputs[i])
        mg = nodes.new('ShaderNodeMix')
        mg.data_type = 'RGBA'
        mg.blend_type = 'MULTIPLY'
        mg.inputs['Factor'].default_value = 1.0
        links.new(mx1.outputs['Result'], mg.inputs['A'])
        links.new(cg.outputs[0], mg.inputs['B'])
        links.new(mg.outputs['Result'], mx2.inputs['A'])
        colsock = mx2.outputs['Result']
    if kind == 'twotone':
        geo = nodes.new('ShaderNodeNewGeometry')
        sep = nodes.new('ShaderNodeSeparateXYZ')
        links.new(geo.outputs['Normal'], sep.inputs[0])
        mr = nodes.new('ShaderNodeMapRange')
        mr.inputs['From Min'].default_value = -0.35
        mr.inputs['From Max'].default_value = -0.2
        links.new(sep.outputs['Z'], mr.inputs['Value'])
        und = nodes.new('ShaderNodeRGB')
        und.outputs[0].default_value = lin(PAL.get(under, under))
        mix = nodes.new('ShaderNodeMix')
        mix.data_type = 'RGBA'
        links.new(mr.outputs[0], mix.inputs['Factor'])
        links.new(und.outputs[0], mix.inputs['A'])
        links.new(base.outputs[0], mix.inputs['B'])
        colsock = mix.outputs['Result']
    if noise > 0:
        tc = nodes.new('ShaderNodeTexCoord')
        nz = nodes.new('ShaderNodeTexNoise')
        nz.inputs['Scale'].default_value = 2.2
        nz.inputs['Detail'].default_value = 3.0
        links.new(tc.outputs['Object'], nz.inputs['Vector'])
        mr2 = nodes.new('ShaderNodeMapRange')
        mr2.inputs['From Min'].default_value = 0.3
        mr2.inputs['From Max'].default_value = 0.7
        mr2.inputs['To Min'].default_value = 1.0 - noise
        mr2.inputs['To Max'].default_value = 1.0 + noise * 0.6
        links.new(nz.outputs['Fac'], mr2.inputs['Value'])
        mul = nodes.new('ShaderNodeMix')
        mul.data_type = 'RGBA'
        mul.blend_type = 'MULTIPLY'
        mul.inputs['Factor'].default_value = 1.0
        links.new(colsock, mul.inputs['A'])
        cr = nodes.new('ShaderNodeCombineXYZ')
        for i in range(3):
            links.new(mr2.outputs[0], cr.inputs[i])
        links.new(cr.outputs[0], mul.inputs['B'])
        colsock = mul.outputs['Result']
    links.new(colsock, bsdf.inputs['Base Color'])
    MATS[name] = m
    return m


# ---------------------------------------------------------------- geometry
def _obj_from_bm(bm, name, material, smooth=False):
    me = bpy.data.meshes.new(name)
    bm.normal_update()
    bm.to_mesh(me)
    bm.free()
    ob = bpy.data.objects.new(name, me)
    bpy.context.scene.collection.objects.link(ob)
    if material is not None:
        me.materials.append(material)
    for p in me.polygons:
        p.use_smooth = smooth
    return ob


def _finish(ob, loc=(0, 0, 0), rot=None, bevel=0.0, segs=1):
    if rot is not None:
        ob.rotation_euler = [math.radians(a) for a in rot]
    ob.location = loc
    if bevel > 0:
        md = ob.modifiers.new('bev', 'BEVEL')
        md.width = bevel
        md.segments = segs
        md.limit_method = 'ANGLE'
        md.angle_limit = math.radians(40)
        md.harden_normals = False
    return ob


def box(size, loc=(0, 0, 0), m=None, bevel=0.0, rot=None, name='box'):
    bm = bmesh.new()
    bmesh.ops.create_cube(bm, size=1.0)
    for v in bm.verts:
        v.co.x *= size[0]
        v.co.y *= size[1]
        v.co.z *= size[2]
    return _finish(_obj_from_bm(bm, name, m), loc, rot, bevel)


def cyl(r, length, loc=(0, 0, 0), axis='Z', m=None, verts=16, r2=None, bevel=0.0,
        rot=None, name='cyl', smooth=False):
    """Cylinder (or cone/frustum if r2 is given) centred on loc along an axis."""
    bm = bmesh.new()
    r2 = r if r2 is None else r2
    bmesh.ops.create_cone(bm, cap_ends=True, cap_tris=False, segments=verts,
                          radius1=r, radius2=r2, depth=length)
    if axis == 'X':
        bmesh.ops.rotate(bm, verts=bm.verts, cent=(0, 0, 0), matrix=Matrix.Rotation(math.radians(90), 3, 'Y'))
    elif axis == 'Y':
        bmesh.ops.rotate(bm, verts=bm.verts, cent=(0, 0, 0), matrix=Matrix.Rotation(math.radians(-90), 3, 'X'))
    ob = _obj_from_bm(bm, name, m, smooth)
    if smooth:
        _autosmooth(ob)
    return _finish(ob, loc, rot, bevel)


def sphere(r, loc=(0, 0, 0), m=None, scale=(1, 1, 1), segs=16, rings=8, name='sph', smooth=True,
           half=False):
    bm = bmesh.new()
    bmesh.ops.create_uvsphere(bm, u_segments=segs, v_segments=rings, radius=r)
    if half:
        bmesh.ops.delete(bm, geom=[v for v in bm.verts if v.co.z < -1e-4], context='VERTS')
        edges = [e for e in bm.edges if e.is_boundary]
        bmesh.ops.contextual_create(bm, geom=edges)
    for v in bm.verts:
        v.co.x *= scale[0]
        v.co.y *= scale[1]
        v.co.z *= scale[2]
    ob = _obj_from_bm(bm, name, m, smooth)
    if smooth:
        _autosmooth(ob)
    return _finish(ob, loc)


def _autosmooth(ob, angle=50):
    try:
        md = ob.modifiers.new('smooth', 'NODES')
        bpy.context.view_layer.objects.active = ob
        # Blender 4.1+: shade_auto_smooth operator adds a node group; keep it simple instead
        ob.modifiers.remove(md)
    except Exception:
        pass
    me = ob.data
    # mark sharp edges by angle so flat caps stay flat while sides are smooth
    bm = bmesh.new()
    bm.from_mesh(me)
    for e in bm.edges:
        if len(e.link_faces) == 2:
            a = e.link_faces[0].normal.angle(e.link_faces[1].normal)
            e.smooth = a < math.radians(angle)
    bm.to_mesh(me)
    bm.free()


def loft(rings, m=None, cap0=True, cap1=True, name='loft', smooth=False, close=True):
    """Skin a list of rings (each a list of 3D points, same count; a ring of one point is
    a tip). Rings are closed loops unless close=False."""
    bm = bmesh.new()
    vr = []
    for ring in rings:
        vr.append([bm.verts.new(Vector(p)) for p in ring])
    for a, b in zip(vr[:-1], vr[1:]):
        if len(a) == 1 or len(b) == 1:
            tip, rr = (a[0], b) if len(a) == 1 else (b[0], a)
            n = len(rr)
            for i in range(n if close else n - 1):
                j = (i + 1) % n
                f = [tip, rr[i], rr[j]] if len(a) == 1 else [rr[i], rr[j], tip]
                bm.faces.new(f)
            continue
        n = len(a)
        for i in range(n if close else n - 1):
            j = (i + 1) % n
            try:
                bm.faces.new([a[i], a[j], b[j], b[i]])
            except ValueError:
                pass
    if cap0 and len(vr[0]) > 2 and close:
        bm.faces.new(list(reversed(vr[0])))
    if cap1 and len(vr[-1]) > 2 and close:
        bm.faces.new(vr[-1])
    bmesh.ops.remove_doubles(bm, verts=bm.verts, dist=1e-5)
    bmesh.ops.recalc_face_normals(bm, faces=bm.faces)
    ob = _obj_from_bm(bm, name, m, smooth)
    if smooth:
        _autosmooth(ob)
    return ob


def ell(x, ry, rz, zc=0.0, yc=0.0, n=16, p=2.0, zbot=None):
    """Ring at x: super-ellipse in YZ (p=2 ellipse, larger p boxier). zbot squashes
    the lower half to a different radius."""
    pts = []
    for i in range(n):
        t = 2 * math.pi * i / n
        c, s = math.cos(t), math.sin(t)
        y = ry * math.copysign(abs(c) ** (2 / p), c)
        rzz = rz if (s >= 0 or zbot is None) else zbot
        z = rzz * math.copysign(abs(s) ** (2 / p), s)
        pts.append((x, yc + y, zc + z))
    return pts


def prism(profile, y0, y1, m=None, name='prism', bevel=0.0):
    """Extrude a polygon drawn in the XZ plane (side view) between y0 and y1."""
    bm = bmesh.new()
    a = [bm.verts.new((x, y0, z)) for x, z in profile]
    b = [bm.verts.new((x, y1, z)) for x, z in profile]
    n = len(profile)
    bm.faces.new(a)
    bm.faces.new(list(reversed(b)))
    for i in range(n):
        j = (i + 1) % n
        bm.faces.new([a[i], a[j], b[j], b[i]])
    bmesh.ops.recalc_face_normals(bm, faces=bm.faces)
    return _finish(_obj_from_bm(bm, name, m), bevel=bevel)


def plan(profile, z0, z1, m=None, name='plan', bevel=0.0):
    """Extrude a polygon drawn in the XY plane (top view) between z0 and z1."""
    bm = bmesh.new()
    a = [bm.verts.new((x, y, z0)) for x, y in profile]
    b = [bm.verts.new((x, y, z1)) for x, y in profile]
    n = len(profile)
    bm.faces.new(a)
    bm.faces.new(list(reversed(b)))
    for i in range(n):
        j = (i + 1) % n
        bm.faces.new([a[i], a[j], b[j], b[i]])
    bmesh.ops.recalc_face_normals(bm, faces=bm.faces)
    return _finish(_obj_from_bm(bm, name, m), bevel=bevel)


def tube_path(points, r, m=None, n=8, name='tube'):
    """A round tube following a 3D polyline (straps, pipes, rails)."""
    rings = []
    pts = [Vector(p) for p in points]
    for i, p in enumerate(pts):
        if i == 0:
            d = (pts[1] - pts[0])
        elif i == len(pts) - 1:
            d = (pts[-1] - pts[-2])
        else:
            d = (pts[i + 1] - pts[i - 1])
        d.normalize()
        up = Vector((0, 0, 1)) if abs(d.z) < 0.9 else Vector((1, 0, 0))
        u = d.cross(up).normalized()
        v = d.cross(u).normalized()
        rings.append([tuple(p + (u * math.cos(2 * math.pi * k / n) + v * math.sin(2 * math.pi * k / n)) * r)
                      for k in range(n)])
    return loft(rings, m, name=name)


def strap(points, w, t, m=None, name='strap'):
    """A flat band (width w across, thickness t) following a polyline in a vertical plane."""
    rings = []
    pts = [Vector(p) for p in points]
    for i, p in enumerate(pts):
        d = (pts[min(i + 1, len(pts) - 1)] - pts[max(i - 1, 0)]).normalized()
        side = Vector((0, 1, 0))
        nrm = d.cross(side).normalized()
        rings.append([tuple(p + side * sy * w / 2 + nrm * sz * t / 2)
                      for sy, sz in ((-1, -1), (1, -1), (1, 1), (-1, 1))])
    return loft(rings, m, name=name)


def mirror_y(ob, name=None):
    """Duplicate an object mirrored across the XZ plane (y -> -y)."""
    me = ob.data.copy()
    for v in me.vertices:
        v.co.y = -v.co.y
    me.flip_normals()
    nob = bpy.data.objects.new(name or ob.name + '_m', me)
    bpy.context.scene.collection.objects.link(nob)
    nob.location = (ob.location.x, -ob.location.y, ob.location.z)
    nob.rotation_euler = (-ob.rotation_euler.x, ob.rotation_euler.y, -ob.rotation_euler.z)
    nob.scale = ob.scale
    for md in ob.modifiers:
        if md.type == 'BEVEL':
            nm = nob.modifiers.new(md.name, 'BEVEL')
            nm.width, nm.segments, nm.limit_method, nm.angle_limit = md.width, md.segments, md.limit_method, md.angle_limit
    return nob


def convex_hull(points):
    pts = sorted(set(points))
    if len(pts) <= 2:
        return pts

    def cross(o, a, b):
        return (a[0] - o[0]) * (b[1] - o[1]) - (a[1] - o[1]) * (b[0] - o[0])
    lower, upper = [], []
    for p in pts:
        while len(lower) >= 2 and cross(lower[-2], lower[-1], p) <= 0:
            lower.pop()
        lower.append(p)
    for p in reversed(pts):
        while len(upper) >= 2 and cross(upper[-2], upper[-1], p) <= 0:
            upper.pop()
        upper.append(p)
    return lower[:-1] + upper[:-1]


def resample_loop(poly, n):
    """Evenly resample a closed 2D polygon to n points."""
    segs = []
    total = 0.0
    for i in range(len(poly)):
        a, b = poly[i], poly[(i + 1) % len(poly)]
        d = math.hypot(b[0] - a[0], b[1] - a[1])
        segs.append((a, b, d))
        total += d
    out = []
    step = total / n
    k = 0
    acc = 0.0
    for i in range(n):
        target = i * step
        while k < len(segs) - 1 and acc + segs[k][2] < target:
            acc += segs[k][2]
            k += 1
        a, b, d = segs[k]
        t = 0 if d == 0 else (target - acc) / d
        out.append((a[0] + (b[0] - a[0]) * t, a[1] + (b[1] - a[1]) * t))
    return out


def track_loop(circles, y0, y1, thick, m=None, n=96, ridge=0.035, name='track'):
    """Tank track: a closed band wrapped around circles [(x, z, r)], seen from the side,
    with grousers (ridges) on the outside. Extruded between y0 and y1."""
    pts = []
    for cx, cz, r in circles:
        for i in range(40):
            t = 2 * math.pi * i / 40
            pts.append((cx + r * math.cos(t), cz + r * math.sin(t)))
    hull = convex_hull(pts)
    inner = resample_loop(hull, n)
    outer = []
    for i in range(n):
        a, b = inner[i - 1], inner[(i + 1) % n]
        tx, tz = b[0] - a[0], b[1] - a[1]
        L = math.hypot(tx, tz) or 1
        nx, nz = tz / L, -tx / L  # outward for a CCW loop
        o = thick + (ridge if i % 2 == 0 else 0)
        outer.append((inner[i][0] + nx * o, inner[i][1] + nz * o))
    bm = bmesh.new()
    oi0 = [bm.verts.new((x, y0, z)) for x, z in outer]
    ii0 = [bm.verts.new((x, y0, z)) for x, z in inner]
    oi1 = [bm.verts.new((x, y1, z)) for x, z in outer]
    ii1 = [bm.verts.new((x, y1, z)) for x, z in inner]
    for i in range(n):
        j = (i + 1) % n
        bm.faces.new([oi0[i], oi0[j], ii0[j], ii0[i]])
        bm.faces.new([oi1[i], ii1[i], ii1[j], oi1[j]])
        bm.faces.new([oi0[i], oi1[i], oi1[j], oi0[j]])
        bm.faces.new([ii0[i], ii0[j], ii1[j], ii1[i]])
    bmesh.ops.recalc_face_normals(bm, faces=bm.faces)
    return _obj_from_bm(bm, name, m)


def wheel(x, z, r, y, width, m_tyre, m_hub, verts=20, hub=0.55, name='wheel', spokes=0, m_spoke=None):
    """A road wheel / tyre with a hub disc, axis along Y, centred at y."""
    parts = [cyl(r, width, (x, y, z), 'Y', m_tyre, verts, name=name + '_t', bevel=min(r, width) * 0.12)]
    sgn = -1 if y <= 0 else 1
    parts.append(cyl(r * hub, width * 0.3, (x, y + sgn * width * 0.42, z), 'Y', m_hub, verts, name=name + '_h'))
    parts.append(cyl(r * hub * 0.35, width * 0.3, (x, y + sgn * width * 0.6, z), 'Y', m_hub, 10, name=name + '_c'))
    return parts


def wing(root, tip, m=None, name='wing', n=10, thick=0.12):
    """A wing panel lofted from a root section to a tip section. Each section is
    (x_le, y, z, chord, thickness_ratio)."""
    def sect(x, y, z, c, tr):
        pts = []
        for i in range(n):
            t = 2 * math.pi * i / n
            u = (1 - math.cos(t)) / 2  # 0 at LE .. 1 at TE .. 0
            # thickness distribution, thickest at 30 % chord
            th = c * tr * (1.4 * math.sqrt(max(u, 0)) * (1 - u)) * 1.1
            zz = z + (th * 0.62 if i < n / 2 else -th * 0.38) if 0 < i < n else z
            if i == 0:
                zz = z
            pts.append((x - u * c, y, zz))
        return pts
    return loft([sect(*root), sect(*tip)], m, name=name)


# ---------------------------------------------------------------- camera, light, render
def all_render_meshes():
    nofs = bpy.data.collections[NOFS]
    return [o for o in bpy.context.scene.objects if o.type == 'MESH' and o.name not in nofs.objects]


def camera_dirs(azim, elev):
    a, e = math.radians(azim), math.radians(elev)
    d = Vector((math.sin(a) * math.cos(e), -math.cos(a) * math.cos(e), math.sin(e)))
    return d


def setup_camera(azim=24, elev=12, fill=(0.9, 0.8), scale=None, offset=(0, 0)):
    s = bpy.context.scene
    cd = bpy.data.cameras.new('Cam')
    cd.type = 'ORTHO'
    cd.clip_start = 0.1
    cd.clip_end = 1000
    cam = bpy.data.objects.new('Cam', cd)
    s.collection.objects.link(cam)
    s.camera = cam
    d = camera_dirs(azim, elev)
    cam.rotation_euler = (-d).to_track_quat('-Z', 'Y').to_euler()
    cam.location = d * 100
    bpy.context.view_layer.update()
    # bounds in camera space
    inv = cam.matrix_world.inverted()
    dg = bpy.context.evaluated_depsgraph_get()
    xs, ys = [], []
    for o in all_render_meshes():
        oe = o.evaluated_get(dg)
        me = oe.to_mesh()
        mw = o.matrix_world
        for v in me.vertices:
            p = inv @ (mw @ v.co)
            xs.append(p.x)
            ys.append(p.y)
        oe.to_mesh_clear()
    cx, cy = (min(xs) + max(xs)) / 2, (min(ys) + max(ys)) / 2
    w, h = max(xs) - min(xs), max(ys) - min(ys)
    aspect = W / H
    sc = max(w / fill[0], aspect * h / fill[1])
    if scale is not None:
        sc = scale
    cd.ortho_scale = sc
    rot = cam.matrix_world.to_3x3()
    cam.location = cam.location + rot @ Vector((cx + offset[0] * sc, cy + offset[1] * sc, 0))
    return cam, sc


def setup_lights(cam, key=2.6, fill=0.55, rim=1.3, sun_angle=8):
    s = bpy.context.scene
    rot = cam.matrix_world.to_3x3()

    def sun(name, dcam, strength, angle, color='#FFF6E6'):
        ld = bpy.data.lights.new(name, 'SUN')
        ld.energy = strength
        ld.angle = math.radians(angle)
        ld.color = lin(color)[:3]
        ob = bpy.data.objects.new(name, ld)
        s.collection.objects.link(ob)
        dw = (rot @ Vector(dcam)).normalized()
        ob.rotation_euler = dw.to_track_quat('-Z', 'Y').to_euler()
        return ob
    lights = [sun('Key', (0.5, -0.78, -0.38), key, sun_angle),
              sun('Fill', (-0.75, -0.15, -0.6), fill, 20, '#DDE4EA'),
              sun('Rim', (0.15, -0.45, 0.88), rim, 10, '#FFF2DA')]
    g = bpy.data.objects.get('Ground')
    if g is not None:
        ex = bpy.data.collections.new('GroundOnly')
        ex.objects.link(g)
        for lo in lights:
            lo.light_linking.receiver_collection = ex
        for lo in lights:
            pass
        # every collection entry is excluded -> the lights reach everything but the ground
        for i in range(len(ex.collection_objects)):
            ex.collection_objects[i].light_linking.link_state = 'EXCLUDE'
        # world-space top light, slightly from the left, only for the ground shadow
        ld = bpy.data.lights.new('Contact', 'SUN')
        ld.energy = key * 1.6
        ld.angle = math.radians(50)
        ob = bpy.data.objects.new('Contact', ld)
        s.collection.objects.link(ob)
        ob.rotation_euler = Vector((-0.08, 0.3, -1)).normalized().to_track_quat('-Z', 'Y').to_euler()
        inc = bpy.data.collections.new('GroundIncl')
        inc.objects.link(g)
        ob.light_linking.receiver_collection = inc


def ground_shadow(z=0.0, size=200):
    """Invisible ground that only catches the shadow, so vehicles sit on something."""
    bm = bmesh.new()
    bmesh.ops.create_grid(bm, x_segments=1, y_segments=1, size=size / 2)
    ob = _obj_from_bm(bm, 'Ground', None)
    ob.location.z = z
    ob.is_shadow_catcher = True
    bpy.context.scene.collection.objects.unlink(ob)
    bpy.data.collections[NOFS].objects.link(ob)
    return ob


def load_rgba(path):
    """Read a PNG through Blender as a float array (rows top to bottom, RGBA 0..1)."""
    import numpy as np
    img = bpy.data.images.load(path, check_existing=False)
    w, h = img.size
    a = np.empty(w * h * 4, dtype=np.float32)
    img.pixels.foreach_get(a)
    bpy.data.images.remove(img)
    return a.reshape(h, w, 4)[::-1]


def save_rgba(arr, path):
    """Write a float RGBA array (rows top to bottom) as a PNG through Blender."""
    import numpy as np
    h, w = arr.shape[:2]
    img = bpy.data.images.new('out', w, h, alpha=True)
    img.pixels.foreach_set(np.ascontiguousarray(arr[::-1], dtype=np.float32).ravel())
    img.filepath_raw = path
    img.file_format = 'PNG'
    img.save()
    bpy.data.images.remove(img)


def render(path_raw, path_out=None):
    s = bpy.context.scene
    s.render.filepath = path_raw
    bpy.ops.render.render(write_still=True)
    if not path_out:
        return
    os.makedirs(os.path.dirname(path_out), exist_ok=True)
    try:
        from PIL import Image
    except ImportError:  # Blender's own Python has no Pillow: box-average in numpy
        a = load_rgba(path_raw)
        h, w = a.shape[:2]
        k = max(1, w // W)
        a = a[:H * k, :W * k]
        rgb = a[..., :3] * a[..., 3:4]
        rgb = rgb.reshape(H, k, W, k, 3).mean(axis=(1, 3))
        al = a[..., 3].reshape(H, k, W, k).mean(axis=(1, 3))
        out = rgb / (al[..., None] + 1e-6)
        import numpy as np
        save_rgba(np.concatenate([out.clip(0, 1), al[..., None]], axis=2), path_out)
        return
    im = Image.open(path_raw).convert('RGBa')
    im = im.resize((W, H), Image.LANCZOS).convert('RGBA')
    im.save(path_out, optimize=True)


def stretch_z(f):
    """Exaggerate height (ships read better a little taller than life at icon size)."""
    e = bpy.data.objects.new('stretch', None)
    bpy.context.scene.collection.objects.link(e)
    for o in list(bpy.context.scene.objects):
        if o.parent is None and o is not e and o.type in ('MESH', 'EMPTY'):
            o.parent = e
    e.scale = (1, 1, f)
    bpy.context.view_layer.update()
