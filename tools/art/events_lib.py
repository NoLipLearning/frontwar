"""Shared helpers for the FrontWar event pictures and title screen (Blender 5.x, Cycles CPU).

Everything is built from code: primitives, procedural materials, no downloaded assets.
Post-processing (press-photo finish) is plain numpy; images are read and written through bpy,
so everything runs inside Blender's own Python (no Pillow needed).
"""
import bpy, bmesh, math, random, os, time
from mathutils import Vector, Euler, Matrix
import numpy as np
import sys, tempfile

SCRATCH = os.path.join(tempfile.gettempdir(), 'frontwar-art') + os.sep
os.makedirs(SCRATCH, exist_ok=True)

# --------------------------------------------------------------------------- scene

def reset():
    bpy.ops.wm.read_factory_settings(use_empty=True)
    _mats.clear()
    s = bpy.context.scene
    s.render.engine = 'CYCLES'
    s.cycles.device = 'CPU'
    s.render.threads_mode = 'FIXED'
    s.render.threads = 2
    s.cycles.use_denoising = True
    s.cycles.denoiser = 'OPENIMAGEDENOISE'
    s.cycles.max_bounces = 6
    s.cycles.volume_bounces = 0
    s.cycles.transparent_max_bounces = 8
    s.cycles.caustics_reflective = False
    s.cycles.caustics_refractive = False
    s.cycles.sample_clamp_indirect = 4.0
    s.view_settings.view_transform = 'AgX'
    s.view_settings.look = 'AgX - Base Contrast' if False else 'None'
    return s


def setup_render(w, h, samples=48, scale=100):
    s = bpy.context.scene
    s.render.resolution_x = w
    s.render.resolution_y = h
    s.render.resolution_percentage = scale
    s.cycles.samples = samples
    s.render.image_settings.file_format = 'PNG'
    s.render.image_settings.color_depth = '16'


def world(color=(0.5, 0.5, 0.55), strength=1.0, sky=None):
    """sky: optional function(nodes, links) -> output socket for a custom background."""
    w = bpy.data.worlds.new('W')
    bpy.context.scene.world = w
    try:
        w.use_nodes = True
    except Exception:
        pass
    nt = w.node_tree
    nt.nodes.clear()
    out = nt.nodes.new('ShaderNodeOutputWorld')
    bg = nt.nodes.new('ShaderNodeBackground')
    bg.inputs['Strength'].default_value = strength
    if sky is None:
        bg.inputs['Color'].default_value = (*color, 1)
    else:
        nt.links.new(sky(nt.nodes, nt.links), bg.inputs['Color'])
    nt.links.new(bg.outputs[0], out.inputs['Surface'])
    return w


def gradient_sky(nodes, links, horizon, zenith, ground=None, sun_dir=None, sun_col=None, sun_size=0.15, sun_power=3.0):
    """Sky that fades from horizon to zenith colour, optional glow around a direction."""
    tc = nodes.new('ShaderNodeTexCoord')
    sep = nodes.new('ShaderNodeSeparateXYZ')
    links.new(tc.outputs['Generated'], sep.inputs[0])
    ramp = nodes.new('ShaderNodeValToRGB')
    # z component of view direction: Generated for world = direction
    mr = nodes.new('ShaderNodeMapRange')
    mr.inputs['From Min'].default_value = -0.05
    mr.inputs['From Max'].default_value = 0.6
    links.new(sep.outputs['Z'], mr.inputs['Value'])
    links.new(mr.outputs[0], ramp.inputs[0])
    ramp.color_ramp.elements[0].color = (*horizon, 1)
    ramp.color_ramp.elements[1].color = (*zenith, 1)
    col = ramp.outputs[0]
    if sun_dir is not None:
        d = Vector(sun_dir).normalized()
        dot = nodes.new('ShaderNodeVectorMath'); dot.operation = 'DOT_PRODUCT'
        links.new(tc.outputs['Generated'], dot.inputs[0])
        dot.inputs[1].default_value = d
        mr2 = nodes.new('ShaderNodeMapRange')
        mr2.inputs['From Min'].default_value = 1 - sun_size
        mr2.inputs['From Max'].default_value = 1.0
        links.new(dot.outputs['Value'], mr2.inputs['Value'])
        pw = nodes.new('ShaderNodeMath'); pw.operation = 'POWER'
        links.new(mr2.outputs[0], pw.inputs[0]); pw.inputs[1].default_value = sun_power
        mix = nodes.new('ShaderNodeMix'); mix.data_type = 'RGBA'; mix.blend_type = 'ADD'
        links.new(pw.outputs[0], mix.inputs['Factor'])
        links.new(col, mix.inputs['A'])
        mix.inputs['B'].default_value = (*sun_col, 1)
        col = mix.outputs['Result']
    return col


def cloudy_sky(nodes, links, horizon, zenith, cloud_dark, scale=3.0, cover=0.5, stretch=(1, 1, 4)):
    """Overcast sky: gradient with broken dark cloud masses (noise on the view direction)."""
    base = gradient_sky(nodes, links, horizon, zenith)
    tc = nodes.new('ShaderNodeTexCoord')
    mp = nodes.new('ShaderNodeMapping'); mp.inputs['Scale'].default_value = stretch
    links.new(tc.outputs['Generated'], mp.inputs['Vector'])
    nz = nodes.new('ShaderNodeTexNoise'); nz.inputs['Scale'].default_value = scale; nz.inputs['Detail'].default_value = 8
    nz.inputs['Roughness'].default_value = 0.6
    links.new(mp.outputs[0], nz.inputs['Vector'])
    mr = nodes.new('ShaderNodeMapRange')
    mr.inputs['From Min'].default_value = 0.5 - cover * 0.2; mr.inputs['From Max'].default_value = 0.75 - cover * 0.2
    links.new(nz.outputs['Fac'], mr.inputs['Value'])
    # fade clouds out towards the horizon so it stays hazy
    sep = nodes.new('ShaderNodeSeparateXYZ'); links.new(tc.outputs['Generated'], sep.inputs[0])
    hz = nodes.new('ShaderNodeMapRange'); hz.inputs['From Min'].default_value = 0.0; hz.inputs['From Max'].default_value = 0.25
    links.new(sep.outputs['Z'], hz.inputs['Value'])
    ml = nodes.new('ShaderNodeMath'); ml.operation = 'MULTIPLY'
    links.new(mr.outputs[0], ml.inputs[0]); links.new(hz.outputs[0], ml.inputs[1])
    mix = nodes.new('ShaderNodeMix'); mix.data_type = 'RGBA'
    links.new(ml.outputs[0], mix.inputs['Factor'])
    links.new(base, mix.inputs['A'])
    mix.inputs['B'].default_value = (*cloud_dark, 1)
    return mix.outputs['Result']


def world_volume(density=0.01, color=(1, 1, 1), anisotropy=0.3):
    w = bpy.context.scene.world
    nt = w.node_tree
    out = [n for n in nt.nodes if n.type == 'OUTPUT_WORLD'][0]
    v = nt.nodes.new('ShaderNodeVolumePrincipled')
    v.inputs['Density'].default_value = density
    v.inputs['Color'].default_value = (*color, 1)
    v.inputs['Anisotropy'].default_value = anisotropy
    nt.links.new(v.outputs[0], out.inputs['Volume'])


def volume_box(loc, size, density=0.02, anisotropy=0.4, color=(1, 1, 1), noise=0.0, noise_scale=0.3, name='fog'):
    """Box of scattering haze; with noise>0 density is broken up (smoke)."""
    o = box(loc, size, None, name=name)
    m = bpy.data.materials.new(name + 'M')
    nt = m.node_tree
    nt.nodes.clear()
    out = nt.nodes.new('ShaderNodeOutputMaterial')
    v = nt.nodes.new('ShaderNodeVolumePrincipled')
    v.inputs['Color'].default_value = (*color, 1)
    v.inputs['Anisotropy'].default_value = anisotropy
    if noise > 0:
        tc = nt.nodes.new('ShaderNodeTexCoord')
        nz = nt.nodes.new('ShaderNodeTexNoise')
        nz.inputs['Scale'].default_value = noise_scale
        nz.inputs['Detail'].default_value = 4
        nt.links.new(tc.outputs['Object'], nz.inputs['Vector'])
        mr = nt.nodes.new('ShaderNodeMapRange')
        mr.inputs['From Min'].default_value = 0.45
        mr.inputs['From Max'].default_value = 0.75
        mr.inputs['To Min'].default_value = density * (1 - noise)
        mr.inputs['To Max'].default_value = density
        nt.links.new(nz.outputs['Fac'], mr.inputs['Value'])
        nt.links.new(mr.outputs[0], v.inputs['Density'])
    else:
        v.inputs['Density'].default_value = density
    nt.links.new(v.outputs[0], out.inputs['Volume'])
    o.data.materials.append(m)
    o['is_volume'] = True
    return o


def smoke_plume(base, height=30, radius=4, lean=(6, 0), density=0.6, color=(0.25, 0.24, 0.23), name='smoke'):
    """Rising smoke column: a tall volume whose density is shaped by a gradient and noise."""
    cx, cy, cz = base
    o = box((cx + lean[0] / 2, cy + lean[1] / 2, cz + height / 2), (radius * 2.6 + abs(lean[0]), radius * 2.6 + abs(lean[1]), height), None, name=name)
    m = bpy.data.materials.new(name + 'M')
    nt = m.node_tree; nt.nodes.clear(); L = nt.links.new
    out = nt.nodes.new('ShaderNodeOutputMaterial')
    v = nt.nodes.new('ShaderNodeVolumePrincipled')
    v.inputs['Color'].default_value = (*color, 1)
    v.inputs['Anisotropy'].default_value = 0.2
    tc = nt.nodes.new('ShaderNodeTexCoord')
    # generated coordinates (0..1 over the box) remapped to -1..1
    g2 = nt.nodes.new('ShaderNodeVectorMath'); g2.operation = 'MULTIPLY_ADD'
    L(tc.outputs['Generated'], g2.inputs[0]); g2.inputs[1].default_value = (2, 2, 2); g2.inputs[2].default_value = (-1, -1, -1)
    sep = nt.nodes.new('ShaderNodeSeparateXYZ'); L(g2.outputs[0], sep.inputs[0])
    # t = (z+1)/2
    t = nt.nodes.new('ShaderNodeMapRange'); L(sep.outputs['Z'], t.inputs['Value'])
    t.inputs['From Min'].default_value = -1; t.inputs['From Max'].default_value = 1
    hx = (radius * 2.6 + abs(lean[0])) / 2
    hy = (radius * 2.6 + abs(lean[1])) / 2
    # centre x(t) in object units: from -lean/2 to +lean/2 (normalised by hx)
    t2 = nt.nodes.new('ShaderNodeMath'); t2.operation = 'POWER'; L(t.outputs[0], t2.inputs[0]); t2.inputs[1].default_value = 1.7
    cxn = nt.nodes.new('ShaderNodeMapRange'); L(t2.outputs[0], cxn.inputs['Value'])
    cxn.inputs['To Min'].default_value = -lean[0] / 2 / hx; cxn.inputs['To Max'].default_value = lean[0] / 2 / hx
    cyn = nt.nodes.new('ShaderNodeMapRange'); L(t2.outputs[0], cyn.inputs['Value'])
    cyn.inputs['To Min'].default_value = -lean[1] / 2 / hy; cyn.inputs['To Max'].default_value = lean[1] / 2 / hy
    dx = nt.nodes.new('ShaderNodeMath'); dx.operation = 'SUBTRACT'; L(sep.outputs['X'], dx.inputs[0]); L(cxn.outputs[0], dx.inputs[1])
    dy = nt.nodes.new('ShaderNodeMath'); dy.operation = 'SUBTRACT'; L(sep.outputs['Y'], dy.inputs[0]); L(cyn.outputs[0], dy.inputs[1])
    sx = nt.nodes.new('ShaderNodeMath'); sx.operation = 'MULTIPLY'; L(dx.outputs[0], sx.inputs[0]); sx.inputs[1].default_value = hx
    sy = nt.nodes.new('ShaderNodeMath'); sy.operation = 'MULTIPLY'; L(dy.outputs[0], sy.inputs[0]); sy.inputs[1].default_value = hy
    comb = nt.nodes.new('ShaderNodeCombineXYZ'); L(sx.outputs[0], comb.inputs[0]); L(sy.outputs[0], comb.inputs[1])
    ln = nt.nodes.new('ShaderNodeVectorMath'); ln.operation = 'LENGTH'; L(comb.outputs[0], ln.inputs[0])
    # radius grows with t: r(t) = radius*(0.35+0.65t)
    rt = nt.nodes.new('ShaderNodeMapRange'); L(t.outputs[0], rt.inputs['Value'])
    rt.inputs['To Min'].default_value = radius * 0.2; rt.inputs['To Max'].default_value = radius
    q = nt.nodes.new('ShaderNodeMath'); q.operation = 'DIVIDE'; L(ln.outputs['Value'], q.inputs[0]); L(rt.outputs[0], q.inputs[1])
    # noise warp
    nz = nt.nodes.new('ShaderNodeTexNoise'); nz.inputs['Scale'].default_value = 1.6 / radius; nz.inputs['Detail'].default_value = 8; nz.inputs['Distortion'].default_value = 0.6
    L(tc.outputs['Object'], nz.inputs['Vector'])
    nzc = nt.nodes.new('ShaderNodeMath'); nzc.operation = 'SUBTRACT'; L(nz.outputs['Fac'], nzc.inputs[0]); nzc.inputs[1].default_value = 0.5
    qq = nt.nodes.new('ShaderNodeMath'); qq.operation = 'MULTIPLY_ADD'
    L(nzc.outputs[0], qq.inputs[0]); qq.inputs[1].default_value = 2.2; L(q.outputs[0], qq.inputs[2])
    fall = nt.nodes.new('ShaderNodeMapRange'); L(qq.outputs[0], fall.inputs['Value'])
    fall.inputs['From Min'].default_value = 0.2; fall.inputs['From Max'].default_value = 1.5
    fall.inputs['To Min'].default_value = 1; fall.inputs['To Max'].default_value = 0
    # fade at top
    top = nt.nodes.new('ShaderNodeMapRange'); L(t.outputs[0], top.inputs['Value'])
    top.inputs['From Min'].default_value = 0.6; top.inputs['From Max'].default_value = 1.0
    top.inputs['To Min'].default_value = 1; top.inputs['To Max'].default_value = 0.2
    mul = nt.nodes.new('ShaderNodeMath'); mul.operation = 'MULTIPLY'; L(fall.outputs[0], mul.inputs[0]); L(top.outputs[0], mul.inputs[1])
    mul2 = nt.nodes.new('ShaderNodeMath'); mul2.operation = 'MULTIPLY'; L(mul.outputs[0], mul2.inputs[0]); mul2.inputs[1].default_value = density
    L(mul2.outputs[0], v.inputs['Density'])
    L(v.outputs[0], out.inputs['Volume'])
    o.data.materials.append(m)
    o['is_volume'] = True
    return o


# --------------------------------------------------------------------------- materials

_mats = {}

def mat(name, color=(0.5, 0.5, 0.5), rough=0.6, metal=0.0, emit=None, emit_strength=0.0, spec=0.5,
        noise=0.0, noise_scale=8.0, bump=0.0, transmission=0.0, alpha=1.0):
    """Principled material; noise>0 adds value variation (grime), bump>0 adds surface relief."""
    key = name
    if key in _mats:
        return _mats[key]
    m = bpy.data.materials.new(name)
    nt = m.node_tree
    p = nt.nodes.get('Principled BSDF')
    p.inputs['Base Color'].default_value = (*color, 1)
    p.inputs['Roughness'].default_value = rough
    p.inputs['Metallic'].default_value = metal
    try:
        p.inputs['Specular IOR Level'].default_value = spec
    except Exception:
        pass
    if transmission:
        p.inputs['Transmission Weight'].default_value = transmission
    if alpha < 1:
        p.inputs['Alpha'].default_value = alpha
    if emit is not None:
        p.inputs['Emission Color'].default_value = (*emit, 1)
        p.inputs['Emission Strength'].default_value = emit_strength
    if noise > 0 or bump > 0:
        tc = nt.nodes.new('ShaderNodeTexCoord')
        nz = nt.nodes.new('ShaderNodeTexNoise')
        nz.inputs['Scale'].default_value = noise_scale
        nz.inputs['Detail'].default_value = 8
        nt.links.new(tc.outputs['Object'], nz.inputs['Vector'])
        if noise > 0:
            mix = nt.nodes.new('ShaderNodeMix'); mix.data_type = 'RGBA'; mix.blend_type = 'MULTIPLY'
            mix.inputs['Factor'].default_value = noise
            nt.links.new(nz.outputs['Fac'], mix.inputs['B'])
            mix.inputs['A'].default_value = (*color, 1)
            # bring noise around 1.0: use map range on fac
            mr = nt.nodes.new('ShaderNodeMapRange')
            mr.inputs['From Min'].default_value = 0.3; mr.inputs['From Max'].default_value = 0.7
            mr.inputs['To Min'].default_value = 0.4; mr.inputs['To Max'].default_value = 1.3
            nt.links.new(nz.outputs['Fac'], mr.inputs['Value'])
            cmb = nt.nodes.new('ShaderNodeCombineColor')
            for i in range(3):
                nt.links.new(mr.outputs[0], cmb.inputs[i])
            nt.links.new(cmb.outputs[0], mix.inputs['B'])
            nt.links.new(mix.outputs['Result'], p.inputs['Base Color'])
        if bump > 0:
            b = nt.nodes.new('ShaderNodeBump')
            b.inputs['Strength'].default_value = bump
            nt.links.new(nz.outputs['Fac'], b.inputs['Height'])
            nt.links.new(b.outputs['Normal'], p.inputs['Normal'])
    _mats[key] = m
    return m


def emission_mat(name, color, strength):
    if name in _mats:
        return _mats[name]
    m = bpy.data.materials.new(name)
    nt = m.node_tree
    nt.nodes.clear()
    out = nt.nodes.new('ShaderNodeOutputMaterial')
    e = nt.nodes.new('ShaderNodeEmission')
    e.inputs['Color'].default_value = (*color, 1)
    e.inputs['Strength'].default_value = strength
    nt.links.new(e.outputs[0], out.inputs['Surface'])
    _mats[name] = m
    return m


def image_mat(name, path, rough=0.7, emit_strength=0.0, bump=0.0, interp='Linear'):
    m = bpy.data.materials.new(name)
    nt = m.node_tree
    p = nt.nodes.get('Principled BSDF')
    tex = nt.nodes.new('ShaderNodeTexImage')
    tex.image = bpy.data.images.load(path)
    tex.interpolation = interp
    tex.extension = 'EXTEND'
    nt.links.new(tex.outputs['Color'], p.inputs['Base Color'])
    p.inputs['Roughness'].default_value = rough
    if emit_strength:
        nt.links.new(tex.outputs['Color'], p.inputs['Emission Color'])
        p.inputs['Emission Strength'].default_value = emit_strength
    if bump:
        b = nt.nodes.new('ShaderNodeBump'); b.inputs['Strength'].default_value = bump
        nt.links.new(tex.outputs['Color'], b.inputs['Height'])
        nt.links.new(b.outputs['Normal'], p.inputs['Normal'])
    return m


# --------------------------------------------------------------------------- primitives

def _finish(o, m, name=None, smooth=False):
    if name:
        o.name = name
    if m is not None:
        o.data.materials.clear()
        o.data.materials.append(m)
    if smooth:
        for poly in o.data.polygons:
            poly.use_smooth = True
    return o


def box(loc, size, m=None, rot=(0, 0, 0), name=None, bevel=0.0):
    bpy.ops.mesh.primitive_cube_add(size=1, location=loc, rotation=rot)
    o = bpy.context.object
    o.scale = size
    bpy.ops.object.transform_apply(location=False, rotation=False, scale=True)
    if bevel > 0:
        md = o.modifiers.new('b', 'BEVEL'); md.width = bevel; md.segments = 2
    return _finish(o, m, name)


def cyl(loc, r, depth, m=None, rot=(0, 0, 0), verts=16, name=None, r2=None, smooth=True, cap=True):
    if r2 is None:
        bpy.ops.mesh.primitive_cylinder_add(vertices=verts, radius=r, depth=depth, location=loc, rotation=rot,
                                            end_fill_type='NGON' if cap else 'NOTHING')
    else:
        bpy.ops.mesh.primitive_cone_add(vertices=verts, radius1=r, radius2=r2, depth=depth, location=loc, rotation=rot,
                                        end_fill_type='NGON' if cap else 'NOTHING')
    o = bpy.context.object
    return _finish(o, m, name, smooth)


def sphere(loc, r, m=None, scale=(1, 1, 1), seg=16, name=None, rot=(0, 0, 0)):
    bpy.ops.mesh.primitive_uv_sphere_add(segments=seg, ring_count=max(6, seg // 2), radius=r, location=loc, rotation=rot)
    o = bpy.context.object
    o.scale = scale
    bpy.ops.object.transform_apply(location=False, rotation=False, scale=True)
    return _finish(o, m, name, True)


def plane(loc, size, m=None, rot=(0, 0, 0), name=None):
    bpy.ops.mesh.primitive_plane_add(size=1, location=loc, rotation=rot)
    o = bpy.context.object
    o.scale = (size[0], size[1], 1)
    bpy.ops.object.transform_apply(location=False, rotation=False, scale=True)
    return _finish(o, m, name)


def torus(loc, R, r, m=None, rot=(0, 0, 0), name=None, maj=24, mnr=8):
    bpy.ops.mesh.primitive_torus_add(major_radius=R, minor_radius=r, location=loc, rotation=rot,
                                     major_segments=maj, minor_segments=mnr)
    o = bpy.context.object
    return _finish(o, m, name, True)


def beam(p1, p2, r, m=None, square=True, name=None):
    """Bar between two points (square or round section)."""
    a = Vector(p1); b = Vector(p2)
    d = b - a
    L = d.length
    mid = (a + b) / 2
    rot = d.to_track_quat('Z', 'Y').to_euler()
    if square:
        o = box(mid, (r * 2, r * 2, L), m, rot=rot, name=name)
    else:
        o = cyl(mid, r, L, m, rot=rot, verts=8, name=name)
    return o


def prism(pts2d, depth, m=None, axis='x', at=0.0, name=None):
    """Extrude a 2D outline (u, v) by depth. axis='x': outline in the YZ plane (u=y, v=z), centred at x=at."""
    me = bpy.data.meshes.new(name or 'prism')
    bm = bmesh.new()
    def P(u, v, w):
        if axis == 'x':
            return (w, u, v)
        return (u, w, v)
    a = [bm.verts.new(P(u, v, at - depth / 2)) for u, v in pts2d]
    b = [bm.verts.new(P(u, v, at + depth / 2)) for u, v in pts2d]
    bm.faces.new(a); bm.faces.new(b[::-1])
    n = len(pts2d)
    for i in range(n):
        j = (i + 1) % n
        bm.faces.new((a[i], a[j], b[j], b[i]))
    bmesh.ops.recalc_face_normals(bm, faces=bm.faces)
    bm.to_mesh(me); bm.free()
    o = bpy.data.objects.new(name or 'prism', me)
    bpy.context.scene.collection.objects.link(o)
    bpy.context.view_layer.objects.active = o
    if m is not None:
        o.data.materials.append(m)
    return o


def join(objs, name=None):
    objs = [o for o in objs if o is not None]
    bpy.ops.object.select_all(action='DESELECT')
    for o in objs:
        o.select_set(True)
    bpy.context.view_layer.objects.active = objs[0]
    # apply modifiers so they survive the join
    for o in objs:
        bpy.context.view_layer.objects.active = o
        for md in list(o.modifiers):
            try:
                bpy.ops.object.modifier_apply(modifier=md.name)
            except Exception:
                pass
    bpy.context.view_layer.objects.active = objs[0]
    bpy.ops.object.join()
    o = bpy.context.object
    bpy.ops.object.select_all(action='DESELECT')
    o.select_set(True)
    bpy.context.view_layer.objects.active = o
    bpy.ops.object.transform_apply(location=True, rotation=True, scale=True)
    if name:
        o.name = name
    return o


def instance(src, loc, rz=0.0, scale=1.0, rot=None):
    o = src.copy()  # shares mesh data
    bpy.context.scene.collection.objects.link(o)
    o.location = loc
    if rot is not None:
        o.rotation_euler = rot
    else:
        o.rotation_euler = (0, 0, rz)
    o.scale = (scale, scale, scale) if not isinstance(scale, tuple) else scale
    o.hide_render = False
    o.hide_viewport = False
    return o


def hide_template(o):
    o.hide_render = True
    o.hide_viewport = True
    o.location = (0, 0, -1000)
    return o


def subdiv(o, levels=1):
    md = o.modifiers.new('s', 'SUBSURF'); md.levels = levels; md.render_levels = levels
    return o


# --------------------------------------------------------------------------- people
# Figures are built facing -Y (back to +Y), standing on z=0, 1.75 m tall.

def _limb(p1, p2, r, m, r2=None):
    a = Vector(p1); b = Vector(p2)
    d = b - a
    rot = d.to_track_quat('Z', 'Y').to_euler()
    return cyl((a + b) / 2, r, d.length, m, rot=rot, verts=10, r2=r2)


def figure(kind='soldier', m_cloth=None, m_skin=None, m_dark=None, stride=0.0, pose='walk', seed=0, height=1.75,
           coat_len=0.0, hat='helmet', rifle=True, pack=True, arms='swing', lean=0.0, extra=None):
    """Build a figure from primitives and return one joined object.

    kind: label only. hat: 'helmet', 'cap', 'fedora', 'flatcap', 'bare', 'sidecap'.
    pose: 'walk' (legs apart by stride), 'stand', 'sit' (seated: thighs forward), 'bend' (lean over table).
    arms: 'swing', 'down', 'forward' (reaching onto a table), 'paper' (holding paper in front), 'hips'.
    coat_len: 0 = jacket, 0.5 = greatcoat to the knees.
    """
    rnd = random.Random(seed)
    m_cloth = m_cloth or mat('cloth', (0.18, 0.18, 0.16), 0.9)
    m_skin = m_skin or mat('skin', (0.45, 0.33, 0.27), 0.6)
    m_dark = m_dark or mat('darkleather', (0.06, 0.05, 0.045), 0.6)
    k = height / 1.75
    parts = []
    hip = 0.92 * k
    sh = 1.45 * k
    if pose == 'sit':
        seat = 0.47 * k
        for sx in (-0.1, 0.1):
            parts.append(_limb((sx * k, 0, seat), (sx * k, -0.45 * k, seat), 0.075 * k, m_cloth))
            parts.append(_limb((sx * k, -0.45 * k, seat), (sx * k, -0.48 * k, 0.05), 0.065 * k, m_cloth))
            parts.append(box((sx * k, -0.53 * k, 0.04), (0.1 * k, 0.24 * k, 0.08 * k), m_dark))
        hip = seat
        sh = seat + 0.55 * k
    else:
        for i, sx in enumerate((-0.1, 0.1)):
            sgn = 1 if i == 0 else -1
            fy = sgn * stride * 0.5 * k
            parts.append(_limb((sx * k, 0, hip), (sx * k, fy, 0.08 * k), 0.08 * k, m_cloth, r2=0.06 * k))
            parts.append(box((sx * k, fy - 0.05 * k, 0.045 * k), (0.1 * k, 0.26 * k, 0.09 * k), m_dark))
    # torso (slightly tapered, flattened front-back)
    tl = sh - hip
    lean_off = Vector((0, -lean * tl, 0))
    torso = cyl((0, 0, 0), 0.2 * k, tl, m_cloth, r2=0.22 * k, verts=14)
    torso.scale = (1.0, 0.62, 1.0)
    bpy.ops.object.transform_apply(location=False, rotation=False, scale=True)
    torso.rotation_euler = (lean, 0, 0)
    torso.location = (0, -math.sin(lean) * tl / 2, hip + math.cos(lean) * tl / 2)
    parts.append(torso)
    top = Vector((0, -math.sin(lean) * tl, hip + math.cos(lean) * tl))
    # shoulders
    sb = sphere(top + Vector((0, 0, -0.02 * k)), 0.22 * k, m_cloth, scale=(1.05, 0.62, 0.45), seg=12)
    parts.append(sb)
    if coat_len > 0 and pose != 'sit':
        skirt = cyl((0, 0, hip - coat_len * k / 2 + 0.05 * k), 0.23 * k, coat_len * k + 0.1 * k, m_cloth, r2=0.2 * k, verts=14)
        skirt.scale = (1.0, 0.75, 1.0)
        parts.append(skirt)
    if pose == 'sit' and coat_len == 0:
        pass
    # neck + head
    neck = top + Vector((0, -0.02 * k - math.sin(lean) * 0.05, 0.06 * k))
    parts.append(cyl(neck, 0.055 * k, 0.12 * k, m_skin, verts=8))
    head_c = top + Vector((0, -0.03 * k - math.sin(lean) * 0.12 * k, 0.2 * k))
    parts.append(sphere(head_c, 0.105 * k, m_skin, scale=(0.9, 1.0, 1.1), seg=14))
    hair = mat('hair', (0.05, 0.04, 0.035), 0.7)
    if hat == 'helmet':
        hm = mat('helmet', (0.16, 0.17, 0.14), 0.55, noise=0.3)
        h = sphere(head_c + Vector((0, 0.01, 0.04 * k)), 0.15 * k, hm, scale=(1.0, 1.1, 0.75), seg=16)
        parts.append(h)
        parts.append(cyl(head_c + Vector((0, 0.01, 0.0)), 0.175 * k, 0.012, hm, verts=18, r2=0.16 * k))
    elif hat == 'cap':
        hm = mat('capcloth', (0.12, 0.12, 0.1), 0.8)
        parts.append(cyl(head_c + Vector((0, 0, 0.09 * k)), 0.11 * k, 0.07 * k, hm, verts=14, r2=0.13 * k))
        parts.append(box(head_c + Vector((0, -0.11 * k, 0.065 * k)), (0.15 * k, 0.07 * k, 0.012), m_dark))
    elif hat == 'sidecap':
        hm = mat('capcloth', (0.12, 0.12, 0.1), 0.8)
        parts.append(box(head_c + Vector((0, 0, 0.1 * k)), (0.07 * k, 0.22 * k, 0.07 * k), hm, rot=(0, 0.2, 0)))
    elif hat == 'fedora':
        hm = mat('felt', (0.07, 0.065, 0.06), 0.8)
        parts.append(cyl(head_c + Vector((0, 0, 0.09 * k)), 0.1 * k, 0.12 * k, hm, verts=14, r2=0.09 * k))
        parts.append(cyl(head_c + Vector((0, 0, 0.04 * k)), 0.19 * k, 0.015, hm, verts=18))
    elif hat == 'flatcap':
        hm = mat('tweed', (0.14, 0.13, 0.11), 0.9)
        parts.append(sphere(head_c + Vector((0, -0.03 * k, 0.07 * k)), 0.125 * k, hm, scale=(1.0, 1.2, 0.45), seg=12))
    elif hat == 'bare':
        parts.append(sphere(head_c + Vector((0, 0.01, 0.03 * k)), 0.11 * k, hair, scale=(0.95, 1.05, 0.95), seg=12))
    # arms
    for i, sx in enumerate((-0.24, 0.24)):
        sgn = 1 if i == 0 else -1
        s = top + Vector((sx * k, 0.0, -0.05 * k))
        if arms == 'swing' and pose != 'sit':
            sw = -sgn * stride * 0.35
            e = s + Vector((0.02 * sgn * -1 * k, sw * k, -0.3 * k))
            w = e + Vector((0, sw * 1.2 * k - 0.05 * k, -0.27 * k))
        elif arms == 'forward':
            e = s + Vector((-0.02 * (1 if sx > 0 else -1) * k, -0.22 * k, -0.22 * k))
            w = e + Vector((-0.05 * (1 if sx > 0 else -1) * k, -0.3 * k, -0.03 * k))
        elif arms == 'paper':
            e = s + Vector((0.0, -0.08 * k, -0.27 * k))
            w = e + Vector((-0.08 * (1 if sx > 0 else -1) * k, -0.25 * k, 0.05 * k))
        elif arms == 'hips':
            e = s + Vector((0.12 * (1 if sx > 0 else -1) * k, 0.02, -0.25 * k))
            w = e + Vector((-0.1 * (1 if sx > 0 else -1) * k, -0.04, -0.17 * k))
        else:
            e = s + Vector((0.03 * (1 if sx > 0 else -1) * k, 0.0, -0.3 * k))
            w = e + Vector((0.0, -0.03 * k, -0.27 * k))
        parts.append(_limb(s, e, 0.06 * k, m_cloth, r2=0.055 * k))
        parts.append(_limb(e, w, 0.055 * k, m_cloth, r2=0.045 * k))
        parts.append(sphere(w + (w - e).normalized() * 0.05 * k, 0.045 * k, m_skin, seg=8))
    if arms == 'paper':
        pm = mat('newspaper', (0.75, 0.73, 0.68), 0.8)
        parts.append(box(top + Vector((0, -0.42 * k, -0.42 * k)), (0.36 * k, 0.01, 0.26 * k), pm, rot=(0.35, 0, 0)))
    if pack:
        pm = mat('canvas', (0.2, 0.19, 0.15), 0.9, noise=0.3)
        parts.append(box(top + Vector((0, 0.16 * k, -0.22 * k)), (0.32 * k, 0.16 * k, 0.36 * k), pm, bevel=0.03))
        parts.append(cyl(top + Vector((0, 0.17 * k, 0.0)), 0.06 * k, 0.4 * k, mat('blanket', (0.15, 0.14, 0.12), 0.9), rot=(0, math.pi / 2, 0), verts=10))
    if rifle:
        rm = mat('rifle', (0.08, 0.06, 0.045), 0.5)
        s = top + Vector((0.18 * k, 0.05 * k, -0.0 * k))
        a = s + Vector((0.02, 0.35 * k, 0.45 * k))
        b = s + Vector((-0.02, -0.25 * k, -0.6 * k))
        parts.append(_limb(a, b, 0.018 * k, rm))
        parts.append(_limb(b + (a - b) * 0.05, b + (a - b) * 0.32, 0.035 * k, rm))
    if extra:
        parts.extend(extra(top, k))
    o = join(parts, name=kind)
    return o


# --------------------------------------------------------------------------- camera & lights

def camera(loc, target, lens=35, focus=None, fstop=None, sensor=36, shift=(0, 0)):
    cd = bpy.data.cameras.new('Cam')
    cd.lens = lens
    cd.sensor_width = sensor
    cd.shift_x, cd.shift_y = shift
    cd.clip_end = 5000
    o = bpy.data.objects.new('Cam', cd)
    bpy.context.scene.collection.objects.link(o)
    o.location = loc
    d = Vector(target) - Vector(loc)
    o.rotation_euler = d.to_track_quat('-Z', 'Y').to_euler()
    bpy.context.scene.camera = o
    if focus is not None and fstop is not None:
        cd.dof.use_dof = True
        cd.dof.focus_distance = focus
        cd.dof.aperture_fstop = fstop
    return o


def sun(direction_rot, strength=3.0, color=(1, 0.95, 0.88), angle=2.0):
    ld = bpy.data.lights.new('Sun', 'SUN')
    ld.energy = strength
    ld.color = color
    ld.angle = math.radians(angle)
    o = bpy.data.objects.new('Sun', ld)
    bpy.context.scene.collection.objects.link(o)
    o.rotation_euler = direction_rot
    return o


def sun_towards(vec_from_sun, **kw):
    """Sun whose light travels along vec (from sun to scene)."""
    d = Vector(vec_from_sun).normalized()
    rot = d.to_track_quat('-Z', 'Y').to_euler()
    return sun(rot, **kw)


def area(loc, target, size, energy, color=(1, 1, 1), shape='RECTANGLE', size_y=None, spread=180):
    ld = bpy.data.lights.new('Area', 'AREA')
    ld.energy = energy
    ld.color = color
    ld.shape = shape
    ld.size = size
    ld.size_y = size_y if size_y else size
    ld.spread = math.radians(spread)
    o = bpy.data.objects.new('Area', ld)
    bpy.context.scene.collection.objects.link(o)
    o.location = loc
    d = Vector(target) - Vector(loc)
    o.rotation_euler = d.to_track_quat('-Z', 'Y').to_euler()
    return o


def point(loc, energy, color=(1, 0.9, 0.7), radius=0.1):
    ld = bpy.data.lights.new('Pt', 'POINT')
    ld.energy = energy
    ld.color = color
    ld.shadow_soft_size = radius
    o = bpy.data.objects.new('Pt', ld)
    bpy.context.scene.collection.objects.link(o)
    o.location = loc
    return o


def spot(loc, target, energy, angle_deg=40, blend=0.5, color=(1, 0.9, 0.7), radius=0.05):
    ld = bpy.data.lights.new('Spot', 'SPOT')
    ld.energy = energy
    ld.color = color
    ld.spot_size = math.radians(angle_deg)
    ld.spot_blend = blend
    ld.shadow_soft_size = radius
    o = bpy.data.objects.new('Spot', ld)
    bpy.context.scene.collection.objects.link(o)
    o.location = loc
    d = Vector(target) - Vector(loc)
    o.rotation_euler = d.to_track_quat('-Z', 'Y').to_euler()
    return o


# --------------------------------------------------------------------------- rendering

def render(path):
    s = bpy.context.scene
    s.render.filepath = path
    t = time.time()
    bpy.ops.render.render(write_still=True)
    dt = time.time() - t
    print(f'RENDER {path} {dt:.1f}s', flush=True)
    return dt


def render_depth(path_npy, max_dist=1000.0):
    """Second, cheap render: every surface emits its distance from the camera. Saved as .npy (metres)."""
    s = bpy.context.scene
    vols = [o for o in s.objects if o.get('is_volume')]
    for o in vols:
        o.hide_render = True
    w = s.world
    vlink = None
    if w:
        out = [n for n in w.node_tree.nodes if n.type == 'OUTPUT_WORLD'][0]
        for l in list(w.node_tree.links):
            if l.to_socket == out.inputs['Volume']:
                vlink = (l.from_socket, l.to_socket)
                w.node_tree.links.remove(l)
    m = bpy.data.materials.new('DEPTH')
    nt = m.node_tree; nt.nodes.clear()
    o = nt.nodes.new('ShaderNodeOutputMaterial')
    e = nt.nodes.new('ShaderNodeEmission')
    lp = nt.nodes.new('ShaderNodeLightPath')
    dv = nt.nodes.new('ShaderNodeMath'); dv.operation = 'DIVIDE'; dv.inputs[1].default_value = max_dist
    nt.links.new(lp.outputs['Ray Length'], dv.inputs[0])
    nt.links.new(dv.outputs[0], e.inputs['Strength'])
    e.inputs['Color'].default_value = (1, 1, 1, 1)
    nt.links.new(e.outputs[0], o.inputs['Surface'])
    vl = s.view_layers[0]
    vl.material_override = m
    # world background must read as "far"
    wb = None
    if w:
        bg = [n for n in w.node_tree.nodes if n.type == 'BACKGROUND'][0]
        wb = (bg.inputs['Strength'].default_value, [l for l in w.node_tree.links if l.to_socket == bg.inputs['Color']])
        saved_links = [(l.from_socket, l.to_socket) for l in wb[1]]
        for l in wb[1]:
            w.node_tree.links.remove(l)
        saved_col = tuple(bg.inputs['Color'].default_value)
        bg.inputs['Color'].default_value = (1, 1, 1, 1)
        bg.inputs['Strength'].default_value = 1.0
    samples = s.cycles.samples; den = s.cycles.use_denoising; vt = s.view_settings.view_transform; look = s.view_settings.look
    dof = s.camera.data.dof.use_dof
    s.camera.data.dof.use_dof = False
    s.cycles.samples = 8; s.cycles.use_denoising = False
    s.view_settings.view_transform = 'Raw'; s.view_settings.look = 'None'
    fmt = s.render.image_settings.file_format
    s.render.image_settings.file_format = 'OPEN_EXR'
    s.render.image_settings.color_depth = '32'
    tmp = SCRATCH + '_depth.exr'
    s.render.filepath = tmp
    bpy.ops.render.render(write_still=True)
    img = bpy.data.images.load(tmp, check_existing=False)
    W, H = img.size
    px = np.empty(W * H * 4, dtype=np.float32)
    img.pixels.foreach_get(px)
    d = px.reshape(H, W, 4)[::-1, :, 0] * max_dist
    np.save(path_npy, d)
    # restore
    vl.material_override = None
    s.cycles.samples = samples; s.cycles.use_denoising = den
    s.view_settings.view_transform = vt; s.view_settings.look = look
    s.camera.data.dof.use_dof = dof
    s.render.image_settings.file_format = fmt
    s.render.image_settings.color_depth = '16'
    for o in vols:
        o.hide_render = False
    if w:
        for a, b in saved_links:
            w.node_tree.links.new(a, b)
        bg.inputs['Color'].default_value = saved_col
        bg.inputs['Strength'].default_value = wb[0]
        if vlink:
            w.node_tree.links.new(*vlink)
    return d


# --------------------------------------------------------------------------- command line

def parse_args(defaults=None):
    """Arguments after `--`: --out DIR, --device auto|cpu, --quality draft|final, --only a,b,
    --samples N (override), --map PATH (title only)."""
    argv = sys.argv[sys.argv.index('--') + 1:] if '--' in sys.argv else []
    a = {'out': None, 'device': 'auto', 'quality': 'draft', 'only': None, 'samples': None, 'map': None, 'novolume': False}
    if defaults:
        a.update(defaults)
    i = 0
    while i < len(argv):
        k = argv[i].lstrip('-')
        if k == 'novolume':
            a['novolume'] = True; i += 1; continue
        if i + 1 < len(argv):
            a[k] = argv[i + 1]
        i += 2
    if a['samples'] is not None:
        a['samples'] = int(a['samples'])
    if a['only']:
        a['only'] = a['only'].split(',')
    if not a['out']:
        a['out'] = os.path.join(os.path.dirname(os.path.abspath(__file__)), 'out')
    os.makedirs(a['out'], exist_ok=True)
    return a


def setup_device(device='auto'):
    """auto: first GPU backend that has a device (OPTIX, CUDA, HIP, ONEAPI, METAL), else CPU."""
    s = bpy.context.scene
    s.cycles.device = 'CPU'
    if device != 'auto':
        print('DEVICE CPU', flush=True)
        return 'CPU'
    try:
        prefs = bpy.context.preferences.addons['cycles'].preferences
    except Exception:
        print('DEVICE CPU (no cycles prefs)', flush=True)
        return 'CPU'
    for kind in ('OPTIX', 'CUDA', 'HIP', 'ONEAPI', 'METAL'):
        try:
            prefs.compute_device_type = kind
            prefs.refresh_devices()
            devs = [d for d in prefs.devices if d.type == kind]
        except Exception:
            continue
        if devs:
            for d in prefs.devices:
                d.use = (d.type == kind)
            s.cycles.device = 'GPU'
            print('DEVICE', kind, [d.name for d in devs], flush=True)
            return kind
    print('DEVICE CPU', flush=True)
    return 'CPU'


def gpu_fallback_render(path):
    """Render; if a GPU render fails (e.g. OptiX kernel problems), retry on CUDA, then CPU."""
    s = bpy.context.scene
    try:
        return render(path)
    except Exception as e:
        print('render failed on', s.cycles.device, e, flush=True)
    try:
        prefs = bpy.context.preferences.addons['cycles'].preferences
        if prefs.compute_device_type == 'OPTIX':
            prefs.compute_device_type = 'CUDA'; prefs.refresh_devices()
            for d in prefs.devices:
                d.use = (d.type == 'CUDA')
            return render(path)
    except Exception as e:
        print('CUDA retry failed', e, flush=True)
    s.cycles.device = 'CPU'
    return render(path)


# --------------------------------------------------------------------------- image I/O (bpy only)

def read_png(path):
    """Float RGB array (H, W, 3), display-referred values 0..1, top row first."""
    img = bpy.data.images.load(path, check_existing=False)
    img.colorspace_settings.name = 'Non-Color'
    W, H = img.size
    px = np.empty(W * H * img.channels, dtype=np.float32)
    img.pixels.foreach_get(px)
    a = px.reshape(H, W, img.channels)[::-1, :, :3].copy()
    bpy.data.images.remove(img)
    return a


def write_png(arr, path):
    """Save a float RGB array (0..1, top row first) as an 8-bit PNG."""
    H, W = arr.shape[:2]
    img = bpy.data.images.new('out', W, H, alpha=False, float_buffer=False)
    img.colorspace_settings.name = 'Non-Color'
    rgba = np.ones((H, W, 4), dtype=np.float32)
    rgba[..., :3] = np.clip(arr[::-1], 0, 1)
    # quantise ourselves so the saved bytes are exactly what we computed
    rgba = np.round(rgba * 255) / 255
    img.pixels.foreach_set(rgba.ravel())
    img.filepath_raw = path
    img.file_format = 'PNG'
    img.save()
    bpy.data.images.remove(img)
    return path


# --------------------------------------------------------------------------- numpy image helpers

def blur_np(a, sigma):
    """Gaussian blur via FFT with reflected padding. Works on (H, W) or (H, W, C)."""
    if sigma <= 0.05:
        return a
    if a.ndim == 3:
        return np.stack([blur_np(a[..., i], sigma) for i in range(a.shape[2])], -1)
    p = int(min(3 * sigma + 2, min(a.shape) - 1))
    b = np.pad(a, p, mode='reflect')
    H, W = b.shape
    fy = np.fft.fftfreq(H)[:, None]
    fx = np.fft.rfftfreq(W)[None, :]
    g = np.exp(-2 * (math.pi ** 2) * (sigma ** 2) * (fx ** 2 + fy ** 2))
    r = np.fft.irfft2(np.fft.rfft2(b) * g, s=b.shape)
    return r[p:p + a.shape[0], p:p + a.shape[1]].astype(np.float32)


def resize_np(a, w, h):
    """Resize with prefiltering (for downscaling thumbnails) and bilinear sampling."""
    H, W = a.shape[:2]
    sx, sy = W / w, H / h
    if sx > 1 or sy > 1:
        a = blur_np(a, max(sx, sy) * 0.45)
    ys = (np.arange(h) + 0.5) * sy - 0.5
    xs = (np.arange(w) + 0.5) * sx - 0.5
    y0 = np.clip(np.floor(ys).astype(int), 0, H - 1); y1 = np.clip(y0 + 1, 0, H - 1)
    x0 = np.clip(np.floor(xs).astype(int), 0, W - 1); x1 = np.clip(x0 + 1, 0, W - 1)
    fy = np.clip(ys - y0, 0, 1)[:, None, None]; fx = np.clip(xs - x0, 0, 1)[None, :, None]
    sq = a if a.ndim == 3 else a[..., None]
    top = sq[y0][:, x0] * (1 - fx) + sq[y0][:, x1] * fx
    bot = sq[y1][:, x0] * (1 - fx) + sq[y1][:, x1] * fx
    r = top * (1 - fy) + bot * fy
    return r if a.ndim == 3 else r[..., 0]


def fog(rgb, depth, fog_rgb, dist, start=0.0, max_amount=1.0, mask=None):
    """Aerial perspective: mix toward fog colour with distance (exponential)."""
    d = np.clip(depth - start, 0, None)
    f = (1.0 - np.exp(-d / dist)) * max_amount
    if mask is not None:
        f = f * mask
    f = f[..., None]
    return rgb * (1 - f) + np.array(fog_rgb, dtype=np.float32) * f


def depth_for(rgb, depth):
    """Depth map resized to the render (they match unless percentages differ)."""
    if depth.shape[:2] != rgb.shape[:2]:
        depth = resize_np(depth, rgb.shape[1], rgb.shape[0])
    return depth


# --------------------------------------------------------------------------- photo finish

def press_photo(rgb, out_path, seed=1, sepia=0.55, contrast=1.15, gamma=1.0, vignette=0.45, grain=0.022,
                soft=0.6, black=0.03, white=0.97, halation=0.15, lift=0.0, size=None):
    """1930s press-photograph finish: monochrome, slight sepia, contrast curve, vignette, grain, softness."""
    rng = np.random.default_rng(seed)
    if size is not None and (rgb.shape[1], rgb.shape[0]) != tuple(size):
        rgb = resize_np(rgb, size[0], size[1])
    H, W = rgb.shape[:2]
    k = W / 1024.0  # effects scale with resolution so drafts look like finals
    # orthochromatic-ish film: reds render darker
    lum = rgb[..., 0] * 0.22 + rgb[..., 1] * 0.55 + rgb[..., 2] * 0.23
    lum = np.clip(lum, 0, 1)
    if halation > 0:
        hi = np.clip(lum - 0.65, 0, None)
        lum = lum + blur_np(hi, W / 90) * halation * 2.0
    x = np.clip(lum, 0, 1) ** gamma
    s = 1 / (1 + np.exp(-(x - 0.5) * 6 * contrast))
    s0 = 1 / (1 + np.exp(3 * contrast)); s1 = 1 / (1 + np.exp(-3 * contrast))
    x = (s - s0) / (s1 - s0) * 0.5 + x * 0.5
    x = x * (1 - lift) + lift
    yy, xx = np.mgrid[0:H, 0:W].astype(np.float32)
    r = np.sqrt(((xx - W / 2) / (W / 2)) ** 2 + ((yy - H / 2) / (H / 2)) ** 2) / math.sqrt(2)
    x = x * (1 - vignette * np.clip(r, 0, 1) ** 2.2)
    if soft > 0:
        x = blur_np(x, soft * k)
    g = rng.normal(0, 1, (H, W)).astype(np.float32)
    g = blur_np(g, 0.7 * max(k, 0.7))
    g = g / (g.std() + 1e-6)
    xc = np.clip(x, 0, 1)
    x = x + g * grain * (0.35 + 0.65 * np.sqrt(xc * (1 - xc)) * 2)
    x = black + np.clip(x, 0, 1) * (white - black)
    shadow = np.array([0.16, 0.12, 0.085]); mid = np.array([0.62, 0.55, 0.45]); high = np.array([0.97, 0.94, 0.87])
    xs = x[..., None]
    tone = np.where(xs < 0.5, shadow + (mid - shadow) * (xs / 0.5), mid + (high - mid) * ((xs - 0.5) / 0.5))
    out = np.repeat(xs, 3, axis=2) * (1 - sepia) + tone * sepia
    write_png(np.clip(out, 0, 1), out_path)
    return out_path


def make_sheet(paths, out_path, cols=5, tw=320, th=200, pad=12, bg=(40, 38, 34)):
    rows = (len(paths) + cols - 1) // cols
    Ws = cols * tw + (cols + 1) * pad; Hs = rows * th + (rows + 1) * pad
    sheet = np.ones((Hs, Ws, 3), dtype=np.float32) * (np.array(bg, dtype=np.float32) / 255)
    for i, p in enumerate(paths):
        t = resize_np(read_png(p), tw, th)
        r, c = divmod(i, cols)
        y = pad + r * (th + pad); x = pad + c * (tw + pad)
        sheet[y:y + th, x:x + tw] = t
    write_png(sheet, out_path)
