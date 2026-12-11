#!/usr/bin/env python3
"""FrontWar building and resource icons.

Each icon is a hand-authored SVG (written out to icons/svg/) in one shared style:
flat illustrated shapes, a thin dark ink outline of the same weight everywhere,
light from the top left (lighter faces up and left, shade down and right), the
shared FrontWar palette, and a soft ground shadow. PNGs are rendered with cairosvg.

Usage:  python3 icons.py [out_dir]
Writes icon-*.svg into out_dir/svg/, icon-*.png (256 px) into out_dir and _sheet.png.
"""
import io
import math
import os
import sys

import cairosvg
from PIL import Image

OUT = sys.argv[1] if len(sys.argv) > 1 else os.path.join(
    os.path.dirname(os.path.abspath(__file__)), '..', 'icons')

INK = '#2B2A26'
W = 6          # outline weight (px at 256)
HALO = '#E9DFC7'   # pale outer halo so icons keep their edge on dark panels
HW = 7             # halo reach beyond the outline (px at 256, about 1 px at 32)
HALO_OP = 0.5
WT = 3.5       # inner detail line weight

# palette: (light, base, shade)
STEEL = ('#8C96A0', '#6B747E', '#4E5660')
DSTEEL = ('#56606B', '#3E4650', '#2F353D')
RUST = ('#AD6646', '#8A4B2F', '#6A3823')
CONC = ('#D2CBB8', '#B3AC9A', '#8E8878')
PAPER = ('#F3EBD6', '#E9DFC7', '#CDBF9F')
OLIVE = ('#7E8B4F', '#5F6B3A', '#46502A')
BRASS = ('#DDB860', '#B8913A', '#8C6B24')
FGREY = ('#8E9386', '#6E7366', '#545A4E')
WOOD = ('#AC8E66', '#8A6E4A', '#6A5336')
COAL = ('#5E5C57', '#3A3936', '#262523')
SEA = ('#4C6577', '#2F4250', '#24333E')
GLASS = ('#B9C7CC', '#93A5AD', '#6F828B')
BLUEPRINT = ('#4D6F8C', '#36546F', '#29425A')


class Svg:
    def __init__(self, name):
        self.name = name
        self.defs = []
        self.body = []
        self.n = 0
        self.scale = 1.0
        self.halo = []
        self.dy = 0

    def raw(self, s):
        self.body.append(s)

    def shadow(self, cx=128, cy=222, rx=96, ry=11):
        self.raw(f'<ellipse cx="{cx}" cy="{cy}" rx="{rx}" ry="{ry}" fill="{INK}" opacity="0.18"/>')

    def part(self, d, fill, overlays=(), stroke=W, transform=None):
        """A filled shape with light/shade overlays clipped to it, then its outline."""
        self.n += 1
        cid = f'{self.name}-c{self.n}'
        tr = f' transform="{transform}"' if transform else ''
        if fill != 'none':
            self.halo.append(f'<path d="{d}"{tr} fill="{HALO}" stroke="{HALO}" '
                             f'stroke-width="{max(stroke, W) + 2 * HW}"/>')
        g = [f'<g{tr}>']
        g.append(f'<path d="{d}" fill="{fill}"/>')
        if overlays:
            self.defs.append(f'<clipPath id="{cid}"><path d="{d}"/></clipPath>')
            g.append(f'<g clip-path="url(#{cid})">')
            for od, of, *op in overlays:
                o = f' opacity="{op[0]}"' if op else ''
                g.append(f'<path d="{od}" fill="{of}"{o}/>')
            g.append('</g>')
        if stroke:
            g.append(f'<path d="{d}" fill="none" stroke="{INK}" stroke-width="{stroke}" '
                     f'stroke-linejoin="round" stroke-linecap="round"/>')
        g.append('</g>')
        self.raw(''.join(g))

    def line(self, d, color=INK, width=WT, extra=''):
        if 'dasharray' not in extra:
            self.halo.append(f'<path d="{d}" fill="none" stroke="{HALO}" stroke-width="{width + 2 * HW}"/>')
        self.raw(f'<path d="{d}" fill="none" stroke="{color}" stroke-width="{width}" '
                 f'stroke-linejoin="round" stroke-linecap="round"{extra}/>')

    def beam(self, d, color, width):
        """An outlined bar: ink line then a narrower coloured line on top."""
        self.line(d, INK, width + 2 * (W - 2.5))
        self.line(d, color, width)

    def svg(self):
        return ('<svg xmlns="http://www.w3.org/2000/svg" width="256" height="256" viewBox="0 0 256 256">\n'
                f'<defs>{"".join(self.defs)}</defs>\n'
                f'<g transform="translate({128 * (1 - self.scale):.2f} {128 * (1 - self.scale) + self.dy:.2f}) scale({self.scale})">\n'
                f'<g opacity="{HALO_OP}" stroke-linejoin="round" stroke-linecap="round">'
                + ''.join(self.halo) + '</g>\n'
                + '\n'.join(self.body) + '\n</g>\n</svg>\n')


def rect(x, y, w, h):
    return f'M{x},{y} h{w} v{h} h{-w} Z'


def poly(*pts):
    return 'M' + ' L'.join(f'{x:.1f},{y:.1f}' for x, y in pts) + ' Z'


def circle(cx, cy, r):
    return f'M{cx - r},{cy} A{r},{r} 0 1 0 {cx + r},{cy} A{r},{r} 0 1 0 {cx - r},{cy} Z'


# ------------------------------------------------------------------ icons
def workshop():
    s = Svg('workshop'); s.shadow(rx=104)
    # chimney behind the roof, with a puff of light smoke
    s.part(circle(206, 30, 12), '#DAD4C6', [(circle(200, 25, 8), '#EEE9DE')], stroke=WT + 0.5)
    s.part(circle(222, 20, 9), '#DAD4C6', [(circle(218, 16, 6), '#EEE9DE')], stroke=WT + 0.5)
    s.part(rect(178, 46, 26, 100), RUST[1],
           [(rect(178, 46, 8, 100), RUST[0]), (rect(197, 46, 8, 100), RUST[2])])
    s.part(rect(173, 40, 36, 12), DSTEEL[1], [(rect(173, 40, 36, 4), DSTEEL[0])])
    # walls
    s.part(rect(24, 124, 208, 88), PAPER[2],
           [(rect(24, 124, 208, 10), PAPER[1]), (rect(24, 124, 14, 88), PAPER[1]),
            (rect(214, 124, 18, 88), '#B9AA88')])
    # sawtooth roof: three teeth with glazed north lights
    for i in range(3):
        x0 = 24 + i * 69.3
        tooth = poly((x0, 126), (x0, 78), (x0 + 69.3, 126))
        s.part(tooth, FGREY[1], [(poly((x0, 126), (x0, 78), (x0 + 30, 100), (x0 + 30, 126)), FGREY[0]),
                                 (poly((x0 + 40, 126), (x0 + 69.3, 126), (x0 + 40, 104)), FGREY[2])])
        s.part(poly((x0 + 5, 122), (x0 + 5, 90), (x0 + 15, 97), (x0 + 15, 122)), GLASS[0], stroke=WT)
    # tall windows
    for x in (40, 76, 148, 184):
        s.part(f'M{x},202 V158 a11,11 0 0 1 22,0 V202 Z', GLASS[1],
               [(f'M{x},202 V158 a11,11 0 0 1 11,-11 V202 Z', GLASS[0])], stroke=WT + 0.5)
        s.line(f'M{x + 11},150 V202 M{x},176 H{x + 22}', INK, 2.5)
    # door
    s.part(rect(110, 160, 36, 52), WOOD[1], [(rect(110, 160, 10, 52), WOOD[0])], stroke=W)
    s.line('M128,160 V212', INK, 2.5)
    s.part(rect(24, 124, 208, 88), 'none', stroke=W)
    return s


def arsenal():
    s = Svg('arsenal'); s.scale = 0.95; s.shadow(rx=110)
    # dark barrel-vaulted roof over rust brick walls
    s.part(rect(40, 118, 168, 92), RUST[1],
           [(rect(40, 118, 18, 92), RUST[0]), (rect(188, 118, 20, 92), RUST[2])])
    for y in (140, 162, 184):
        s.line(f'M44,{y} H204', RUST[2], 2.5)
    s.part('M30,124 Q124,44 218,124 Z', DSTEEL[1],
           [('M30,124 Q70,82 124,78 L124,124 Z', DSTEEL[0]), ('M170,124 L170,86 Q200,100 218,124 Z', DSTEEL[2])])
    for x in (78, 124, 170):
        s.line(f'M{x},{124 - (0 if x == 124 else 0)} L{x},{86 if x == 124 else 98}', INK, 2.5)
    # heavy steel door with cross brace
    s.part(rect(100, 146, 48, 64), STEEL[2], [(rect(100, 146, 10, 64), STEEL[1])])
    s.line('M104,150 L144,206 M144,150 L104,206', INK, 3)
    # stacked shells (brass cases, steel noses)
    for i, (x, y) in enumerate([(8, 160), (34, 160), (60, 160), (21, 136), (43, 136)]):
        w = 24
        if y == 136:
            continue
        s.part(f'M{x},{y + 56} V{y + 14} Q{x},{y - 8} {x + w / 2},{y - 16} Q{x + w},{y - 8} {x + w},{y + 14} V{y + 50} Z',
               BRASS[1], [(rect(x, y - 20, 7, 72), BRASS[0]), (rect(x + w - 5, y - 20, 6, 72), BRASS[2]),
                          (f'M{x - 2},{y + 14} V{y - 30} H{x + w + 2} V{y + 14} Z', STEEL[1]),
                          (f'M{x - 2},{y + 14} V{y - 30} H{x + 7} V{y + 14} Z', STEEL[0])])
        s.line(f'M{x},{y + 14} H{x + w}', INK, 3)
        s.line(f'M{x},{y + 44} H{x + w}', BRASS[2], 2.5)
    # ammunition crate
    s.part(poly((166, 168), (226, 168), (240, 156), (180, 156)), OLIVE[0])
    s.part(poly((226, 168), (240, 156), (240, 204), (226, 216)), OLIVE[2])
    s.part(rect(166, 168, 60, 48), OLIVE[1], [(rect(166, 168, 8, 48), OLIVE[0])])
    s.line('M170,180 H222 M170,204 H222', OLIVE[2], 3)
    s.line('M172,210 L220,174', INK, 3)
    return s


def shipyard():
    s = Svg('shipyard'); s.scale = 0.93; s.dy = -6
    # water at the foot of the slip
    s.part('M150,212 Q200,204 252,208 L252,240 L140,240 Z', SEA[1],
           [('M150,212 Q200,204 252,208 L252,216 L150,220 Z', SEA[0])], stroke=W)
    s.line('M170,226 q8,-5 16,0 t16,0 M206,232 q8,-5 16,0 t16,0', SEA[0], 2.5)
    # inclined concrete slipway
    s.part(poly((6, 176), (236, 214), (236, 226), (6, 192)), CONC[1],
           [(poly((6, 176), (236, 214), (236, 218), (6, 181)), CONC[0])])
    # gantry: two towers and a girder
    s.beam('M44,184 V36 M212,214 V36', STEEL[1], 9)
    s.beam('M34,38 H222', STEEL[1], 11)
    s.line('M50,40 L72,54 M206,40 L184,54', INK, 4)
    s.line('M150,42 V82', INK, 3)
    s.line('M146,82 q4,8 8,0', INK, 3)
    # hull on the slip (tilted with the ramp)
    tr = 'rotate(9.5 128 150)'
    hull = 'M30,112 L226,112 L212,150 Q130,168 50,160 Z'
    s.part(hull, STEEL[1],
           [(rect(20, 100, 220, 14), STEEL[0]),
            ('M20,138 L240,138 L240,180 L20,180 Z', RUST[1]),
            ('M20,138 L240,138 L240,143 L20,143 Z', PAPER[2]),
            ('M150,100 L240,100 L240,180 L150,180 Z', INK, 0.18)], transform=tr)
    s.part(rect(96, 92, 50, 20), PAPER[2], [(rect(96, 92, 50, 6), PAPER[1])], transform=tr)
    s.raw(f'<g transform="{tr}">' + ''.join(
        f'<circle cx="{x}" cy="124" r="4" fill="{DSTEEL[1]}" stroke="{INK}" stroke-width="2"/>'
        for x in (70, 92, 114, 136, 158, 180)) + '</g>')
    # cradle blocks under the hull
    for x, y in ((72, 166), (120, 174), (168, 182)):
        s.part(rect(x, y, 16, 14), WOOD[1], [(rect(x, y, 5, 14), WOOD[0])], stroke=WT + 0.5)
    return s


def fort():
    s = Svg('fort'); s.scale = 0.98; s.dy = -6; s.shadow(rx=110, cy=220)
    # earth bank
    s.part('M10,212 Q40,170 84,164 L172,164 Q216,170 246,212 Z', '#7A7350',
           [('M10,212 Q40,170 84,164 L100,164 Q60,184 40,212 Z', '#958C64')])
    # concrete casemate with a thick roof slab
    body = 'M50,204 L62,118 Q128,96 194,118 L206,204 Z'
    s.part(body, CONC[1], [(poly((40, 210), (58, 110), (86, 106), (76, 210)), CONC[0]),
                           (poly((176, 106), (210, 120), (220, 210), (182, 210)), CONC[2])])
    roof = 'M42,126 Q128,84 214,126 L208,142 Q128,108 48,142 Z'
    s.part(roof, CONC[1], [('M42,126 Q128,84 214,126 L214,112 L42,112 Z', CONC[0]),
                           ('M150,80 L220,80 L220,150 L170,150 Z', CONC[2], 0.6)])
    # firing slit with an inner shadow and a lit sill
    s.part('M82,148 Q128,136 174,148 L170,166 Q128,156 86,166 Z', '#1F1E1B')
    s.line('M88,170 Q128,160 168,170', CONC[0], 3)
    # shuttering seams
    s.line('M70,180 H118 M140,186 H192 M100,196 H160', CONC[2], 2.5)
    s.part(body, 'none')
    return s


def anti_air():
    s = Svg('anti_air'); s.scale = 0.98; s.dy = -4; s.shadow(rx=104)
    # outrigger legs and foot pads
    s.beam('M28,206 L128,184 L228,206', OLIVE[1], 10)
    for x in (24, 232):
        s.part(rect(x - 14, 200, 28, 12), OLIVE[2], stroke=W)
    # turntable
    s.part('M70,196 L76,176 H180 L186,196 Z', OLIVE[1], [(rect(60, 170, 40, 30), OLIVE[0])])
    # barrel pointing high to the upper right
    br = 'rotate(-58 118 150)'
    s.part(rect(118, 142, 128, 14), DSTEEL[1], [(rect(118, 142, 128, 5), DSTEEL[0])], transform=br)
    s.part(rect(232, 137, 22, 24), DSTEEL[1], [(rect(232, 137, 22, 7), DSTEEL[0])], transform=br)
    s.part(rect(104, 136, 66, 26), OLIVE[1], [(rect(104, 136, 66, 8), OLIVE[0])], transform=br)
    # cradle and trunnion
    s.part('M88,178 L96,132 Q118,112 140,132 L148,178 Z', OLIVE[1],
           [('M88,178 L96,132 Q106,122 116,120 L108,178 Z', OLIVE[0]),
            ('M132,124 L150,132 L150,178 L134,178 Z', OLIVE[2])])
    s.part(circle(118, 146, 10), BRASS[1], [(circle(115, 143, 5), BRASS[0])], stroke=WT + 0.5)
    # gun shield
    s.part('M146,168 L150,118 L184,124 L178,172 Z', OLIVE[1],
           [('M146,168 L150,118 L160,120 L156,170 Z', OLIVE[0])])
    # sight seat
    s.part(rect(60, 150, 26, 10), DSTEEL[1], stroke=WT + 0.5)
    s.line('M73,160 V176', INK, 4)
    return s


def airfield():
    s = Svg('airfield'); s.shadow(cx=142, rx=104)
    # windsock pole and sock
    s.beam('M30,212 V34', STEEL[1], 5)
    s.part(circle(30, 32, 6), BRASS[1], stroke=WT)
    sock = 'M34,38 L124,58 L122,74 L34,70 Z'
    s.part(sock, PAPER[1], [(poly((56, 30), (78, 30), (78, 90), (56, 90)), RUST[1]),
                            (poly((100, 30), (124, 30), (124, 90), (100, 90)), RUST[1]),
                            (poly((30, 60), (130, 60), (130, 80), (30, 80)), INK, 0.12)])
    # hangar: arched front with ribs and a dark open door
    hangar = 'M56,212 L56,152 Q60,86 142,82 Q224,86 228,152 L228,212 Z'
    s.part(hangar, FGREY[1], [('M56,212 L56,152 Q60,86 142,82 L110,212 Z', FGREY[0]),
                              ('M190,90 Q228,110 228,152 L228,212 L196,212 Z', FGREY[2])])
    s.line('M78,212 V150 Q82,108 142,104 Q202,108 206,150 V212', FGREY[2], 3)
    door = 'M90,212 L90,156 Q96,128 142,126 Q188,128 194,156 L194,212 Z'
    s.part(door, '#2C2F2C', [('M90,212 L90,156 Q96,128 118,127 L118,212 Z', '#3C403B')], stroke=WT + 1)
    s.line('M118,128 V212 M166,128 V212', FGREY[1], 3)
    s.part(hangar, 'none')
    return s


def port():
    s = Svg('port'); s.scale = 0.94; s.dy = -6
    # water and quay wall
    s.part('M6,206 H250 V240 H6 Z', SEA[1], [('M6,206 H250 V213 H6 Z', SEA[0])])
    s.line('M24,226 q8,-5 16,0 t16,0 M160,230 q8,-5 16,0 t16,0', SEA[0], 2.5)
    s.part(poly((10, 176), (246, 176), (246, 210), (10, 210)), CONC[1],
           [(rect(10, 176, 236, 8), CONC[0]), (rect(10, 202, 236, 8), CONC[2])])
    s.line('M60,184 V210 M120,184 V210 M180,184 V210', CONC[2], 2.5)
    # bollard
    s.part('M210,176 V160 Q218,152 226,160 V176 Z', DSTEEL[1], [(rect(208, 150, 6, 30), DSTEEL[0])], stroke=WT + 1)
    # crane: portal legs, tower, cab, jib and a hanging crate
    s.beam('M44,176 L76,120 L108,176', RUST[1], 9)
    s.beam('M56,150 H96', RUST[1], 6)
    s.part(rect(64, 64, 26, 62), RUST[1], [(rect(64, 64, 8, 62), RUST[0]), (rect(83, 64, 7, 62), RUST[2])])
    s.line('M64,78 L90,94 M90,94 L64,110', RUST[2], 3)
    s.beam('M74,60 L226,36', RUST[1], 9)
    s.beam('M74,32 L226,36 M74,32 L130,50', RUST[1], 4)
    s.line('M100,56 L110,40 L124,52 L136,38 L150,48 L162,35 L176,44 L188,33 L200,40', INK, 2.5)
    s.part(rect(54, 40, 40, 26), PAPER[2], [(rect(54, 40, 40, 7), PAPER[1])])
    s.part(rect(60, 48, 14, 10), GLASS[1], stroke=WT)
    s.line('M214,40 V112', INK, 3)
    s.line('M208,112 l6,8 l6,-8', INK, 3)
    s.line('M214,120 L190,130 M214,120 L238,130', INK, 2.5)
    s.part(poly((186, 130), (242, 130), (242, 164), (186, 164)), OLIVE[1], [(rect(186, 130, 9, 34), OLIVE[0])])
    s.line('M190,147 H238', OLIVE[2], 3)
    return s


def roads():
    s = Svg('roads'); s.scale = 0.95
    # road receding into the distance, crossed by a railway
    road = poly((104, 18), (152, 18), (236, 238), (20, 238))
    s.part(road, '#8E8B80', [(poly((104, 18), (114, 18), (50, 238), (20, 238)), '#A7A398'),
                             (poly((142, 18), (152, 18), (236, 238), (206, 238)), '#77746A')])
    for y0, y1, w0, w1 in [(26, 44, 2.5, 3.2), (60, 84, 3.4, 4.4), (176, 214, 6.2, 7.6)]:
        s.part(poly((128 - w0, y0), (128 + w0, y0), (128 + w1, y1), (128 - w1, y1)), PAPER[1], stroke=0)
    # ballast bed
    s.part(poly((10, 104), (246, 104), (246, 158), (10, 158)), '#9F9786',
           [(rect(10, 104, 236, 8), '#B8B09E'), (rect(10, 150, 236, 8), '#857E6F')])
    # sleepers
    for x in range(18, 236, 26):
        s.part(rect(x, 110, 14, 42), WOOD[1], [(rect(x, 110, 4, 42), WOOD[0])], stroke=WT)
    # rails
    for y in (118, 140):
        s.part(rect(10, y, 236, 7), STEEL[1], [(rect(10, y, 236, 3), '#B8C0C6')], stroke=WT + 0.5)
    s.part(road, 'none', stroke=0)
    s.line('M104,18 L20,238 M152,18 L236,238 M104,18 H152', INK, W)
    return s


def coal():
    s = Svg('coal'); s.scale = 0.96; s.shadow(cy=226, rx=110)
    # rail
    s.beam('M10,222 H246', STEEL[1], 5)
    # heaped coal (angular lumps with lit facets)
    lumps = [
        [(52, 116), (66, 82), (96, 74), (110, 98), (100, 118)],
        [(92, 116), (100, 78), (130, 56), (156, 72), (160, 116)],
        [(146, 116), (158, 80), (186, 76), (204, 116)],
        [(70, 118), (84, 96), (110, 100), (116, 118)],
        [(126, 118), (134, 94), (162, 92), (174, 118)],
    ]
    for pts in lumps:
        cx = sum(p[0] for p in pts) / len(pts); cy = sum(p[1] for p in pts) / len(pts)
        lit = [pts[0], pts[1], pts[2], (cx, cy)]
        s.part(poly(*pts), COAL[1], [(poly(*lit), COAL[0]), (poly(pts[2], pts[3], (cx, cy)), '#4A4844')],
               stroke=W - 1)
    # mine cart
    cart = poly((36, 114), (220, 114), (204, 192), (52, 192))
    s.part(cart, DSTEEL[1], [(poly((36, 114), (60, 114), (72, 192), (52, 192)), DSTEEL[0]),
                             (poly((196, 114), (220, 114), (204, 192), (184, 192)), DSTEEL[2])])
    s.part(poly((30, 108), (226, 108), (222, 122), (34, 122)), RUST[1], [(rect(30, 108, 196, 5), RUST[0])])
    s.part(poly((44, 156), (212, 156), (209, 168), (47, 168)), RUST[1], stroke=WT + 0.5)
    for x in (62, 92, 128, 164, 194):
        s.raw(f'<circle cx="{x}" cy="138" r="3.2" fill="{STEEL[0]}" stroke="{INK}" stroke-width="1.8"/>')
    # wheels
    for x in (84, 172):
        s.part(circle(x, 198, 20), DSTEEL[2], [(circle(x - 5, 193, 12), DSTEEL[1])])
        s.part(circle(x, 198, 6), BRASS[1], stroke=WT)
    return s


def oil():
    s = Svg('oil'); s.shadow(rx=100)
    # concrete pad
    s.part(poly((40, 204), (216, 204), (228, 220), (28, 220)), CONC[1], [(rect(28, 204, 200, 5), CONC[0])])
    # lattice derrick
    L0, R0, top_y, bot_y = (64, 204), (192, 204), 44, 204
    lt, rt = 110, 146
    def lx(y): return L0[0] + (lt - L0[0]) * (bot_y - y) / (bot_y - top_y)
    def rx(y): return R0[0] + (rt - R0[0]) * (bot_y - y) / (bot_y - top_y)
    girts = [204, 160, 122, 90, 64, 44]
    braces = []
    for a, b in zip(girts, girts[1:]):
        braces.append(f'M{lx(a):.1f},{a} L{rx(b):.1f},{b} M{rx(a):.1f},{a} L{lx(b):.1f},{b}')
    s.beam(' '.join(braces), WOOD[1], 3.5)
    s.beam(' '.join(f'M{lx(g):.1f},{g} H{rx(g):.1f}' for g in girts[1:]), WOOD[1], 5)
    s.beam(f'M{L0[0]},{L0[1]} L{lt},{top_y} M{R0[0]},{R0[1]} L{rt},{top_y}', WOOD[1], 9)
    s.line(f'M{L0[0] - 2},{L0[1] - 2} L{lt - 2},{top_y + 2}', WOOD[0], 3)
    # crown block, sheave and cable
    s.part(rect(98, 28, 60, 16), STEEL[1], [(rect(98, 28, 60, 5), STEEL[0])])
    s.part(circle(128, 22, 11), BRASS[1], [(circle(124, 18, 6), BRASS[0])], stroke=WT + 1)
    s.line('M128,44 V170', INK, 2.5)
    # wellhead and a small pump house
    s.part(rect(118, 170, 20, 34), DSTEEL[1], [(rect(118, 170, 6, 34), DSTEEL[0])], stroke=WT + 1)
    s.part(rect(186, 168, 46, 36), RUST[1], [(rect(186, 168, 9, 36), RUST[0])])
    s.part(poly((182, 170), (209, 150), (236, 170)), DSTEEL[1], [(poly((182, 170), (209, 150), (209, 170)), DSTEEL[0])])
    s.part(rect(198, 182, 14, 22), '#2C2F2C', stroke=WT)
    return s


def steel():
    s = Svg('steel'); s.shadow(cy=222, rx=108)
    ext = (64, -40)   # beam length as seen in oblique view
    def ibeam(x, y, w=74, h=58, t=13, web=16):
        c = x + w / 2
        return [(x, y), (x + w, y), (x + w, y + t), (c + web / 2, y + t), (c + web / 2, y + h - t),
                (x + w, y + h - t), (x + w, y + h), (x, y + h), (x, y + h - t), (c - web / 2, y + h - t),
                (c - web / 2, y + t), (x, y + t)]
    def draw(x, y):
        P = ibeam(x, y)
        dx, dy = ext
        Q = [(px + dx, py + dy) for px, py in P]
        s.part(poly(P[1], Q[1], Q[6], P[6]), STEEL[2])                 # far side, shaded
        s.part(poly(P[0], P[1], Q[1], Q[0]), STEEL[0])                 # top of upper flange
        s.part(poly(P[1], Q[1], Q[2], P[2]), STEEL[2])                 # flange edge
        s.part(poly(P[4], Q[4], Q[5], P[5]), STEEL[1])                 # lower flange, inner top
        s.part(poly(P[3], Q[3], Q[4], P[4]), STEEL[2])                 # web side
        s.part(poly(P[5], Q[5], Q[6], P[6]), STEEL[2])                 # lower flange edge
        s.part(poly(*P), STEEL[1], [(poly(P[0], P[1], P[2], P[11]), STEEL[0]),
                                    (rect(x, y, 7, 58), STEEL[0])])
    for (x, y) in [(22, 150), (96, 150)]:
        draw(x, y)
    draw(59, 92)
    return s


def manpower():
    s = Svg('manpower'); s.shadow(cy=214, rx=104)
    # chin strap
    s.line('M70,160 Q128,236 186,160', INK, 13)
    s.line('M70,160 Q128,236 186,160', WOOD[1], 7)
    s.part(rect(122, 190, 12, 12), BRASS[1], stroke=WT)
    # dome
    dome = 'M42,154 Q40,62 128,58 Q216,62 214,154 Z'
    s.part(dome, OLIVE[1], [('M42,154 Q40,62 128,58 Q96,80 86,154 Z', OLIVE[0]),
                            ('M172,70 Q214,90 214,154 L178,154 Z', OLIVE[2]),
                            ('M70,110 Q78,78 112,70 Q90,90 84,118 Z', '#9AA66A')])
    # brim
    brim = 'M14,156 Q128,132 242,156 Q248,170 230,174 Q128,154 26,174 Q8,170 14,156 Z'
    s.part(brim, OLIVE[1], [('M14,156 Q128,132 242,156 L242,160 Q128,140 14,160 Z', OLIVE[0]),
                            ('M14,166 Q128,150 242,166 L242,180 L14,180 Z', OLIVE[2])])
    # a rivet at the side
    s.part(circle(196, 136, 5), OLIVE[0], stroke=WT - 1)
    return s


def mandate():
    s = Svg('mandate')
    s.raw(f'<path d="{poly((58, 40), (208, 32), (218, 222), (68, 230))}" fill="{INK}" opacity="0.18" '
          'transform="translate(6 6)"/>')
    doc = 'M50,40 L178,32 L208,58 L218,222 L60,230 Z'
    s.part(doc, PAPER[1], [(poly((178, 32), (208, 58), (218, 222), (196, 224)), PAPER[2]),
                           (poly((50, 40), (60, 40), (70, 230), (60, 230)), PAPER[0])])
    s.part('M178,32 L182,60 L208,58 Z', PAPER[2], stroke=WT + 1)
    # ornamental frame (no writing)
    s.line('M66,56 L168,50 M68,72 L196,66 M70,214 L200,206', PAPER[2], 3)
    # ribbon tails
    s.part(poly((132, 178), (152, 182), (134, 240), (124, 226), (110, 236)), BRASS[1],
           [(poly((132, 178), (140, 180), (122, 230), (110, 236)), BRASS[0])])
    s.part(poly((160, 182), (180, 176), (206, 230), (190, 228), (184, 242)), BRASS[1],
           [(poly((176, 176), (180, 176), (206, 230), (196, 229)), BRASS[2])])
    # wax seal: scalloped blob, raised rim, embossed rings
    pts = []
    for i in range(72):
        a = 2 * math.pi * i / 72
        r = 46 + 3.5 * math.sin(9 * a) + 2 * math.sin(4 * a + 1)
        pts.append((154 + r * math.cos(a), 164 + r * math.sin(a)))
    seal = poly(*pts)
    s.part(seal, RUST[1], [(circle(146, 156, 40), RUST[0], 0.7), (circle(166, 178, 40), RUST[2], 0.9)])
    s.part(circle(154, 164, 30), RUST[1], [(circle(150, 160, 28), RUST[2]), (circle(158, 168, 28), RUST[0])],
           stroke=WT)
    s.part(circle(154, 164, 18), RUST[1], [(circle(150, 160, 14), RUST[0], 0.6)], stroke=WT)
    s.line('M128,150 A30,30 0 0 1 150,134', '#C98563', 3)
    return s


def research():
    s = Svg('research')
    # blueprint sheet, slightly turned, with a curled corner
    s.raw(f'<path d="{poly((20, 92), (226, 78), (238, 214), (32, 228))}" fill="{INK}" opacity="0.18" '
          'transform="translate(6 6)"/>')
    sheet = 'M18,92 L226,76 L238,212 L60,226 Q40,214 30,226 Z'
    grid = []
    for i in range(1, 9):
        t = i / 9
        x0 = 18 + (30 - 18) * t; y0 = 92 + (226 - 92) * t
        x1 = 226 + (238 - 226) * t; y1 = 76 + (212 - 76) * t
        grid.append(f'M{x0:.1f},{y0:.1f} L{x1:.1f},{y1:.1f}')
    for i in range(1, 12):
        t = i / 12
        x0 = 18 + (226 - 18) * t; y0 = 92 + (76 - 92) * t
        x1 = 30 + (238 - 30) * t; y1 = 226 + (212 - 226) * t
        grid.append(f'M{x0:.1f},{y0:.1f} L{x1:.1f},{y1:.1f}')
    s.part(sheet, BLUEPRINT[1], [(poly((18, 92), (226, 76), (226, 90), (18, 106)), BLUEPRINT[0]),
                                 ('M200,60 L250,60 L250,230 L210,230 Z', BLUEPRINT[2], 0.6)])
    s.line(' '.join(grid), '#6F8DA8', 1.5)
    s.part('M30,226 Q40,214 60,226 Q46,232 30,226 Z', BLUEPRINT[0], stroke=WT)
    # a drawn part: circle, centre lines and an outline
    s.line('M72,200 A52,52 0 0 1 176,186', '#DCE5EB', 3)
    s.line('M150,118 L204,114 L208,168 L156,172 Z', '#DCE5EB', 2.5)
    s.line('M60,150 L118,146 M180,110 L184,178', '#DCE5EB', 1.8, ' stroke-dasharray="8 5"')
    # drawing compass (steel legs, brass head)
    s.part(poly((118, 52), (132, 52), (88, 192), (80, 190)), STEEL[1], [(poly((118, 52), (124, 52), (82, 191), (80, 190)), STEEL[0])])
    s.part(poly((126, 52), (140, 52), (172, 170), (162, 172)), STEEL[1], [(poly((126, 52), (132, 52), (164, 171), (162, 172)), STEEL[0])])
    s.part(poly((160, 166), (174, 162), (182, 184), (172, 188)), PAPER[2], stroke=WT + 1)
    s.part(poly((172, 188), (182, 184), (180, 196)), COAL[1], stroke=WT)
    s.line('M84,192 L80,206', INK, 4)
    s.part(circle(129, 50, 15), BRASS[1], [(circle(125, 46, 9), BRASS[0])])
    s.part(rect(124, 18, 10, 20), BRASS[1], [(rect(124, 18, 4, 20), BRASS[0])], stroke=WT + 1)
    s.part(circle(129, 50, 5), BRASS[2], stroke=WT - 1)
    return s


ICONS = [('icon-workshop', workshop), ('icon-arsenal', arsenal), ('icon-shipyard', shipyard),
         ('icon-fort', fort), ('icon-anti-air', anti_air), ('icon-airfield', airfield),
         ('icon-port', port), ('icon-roads', roads), ('icon-coal', coal), ('icon-oil', oil),
         ('icon-steel', steel), ('icon-manpower', manpower), ('icon-mandate', mandate),
         ('icon-research', research)]


def render(svg, size):
    png = cairosvg.svg2png(bytestring=svg.encode(), output_width=size, output_height=size)
    return Image.open(io.BytesIO(png)).convert('RGBA')


def main(only=None):
    os.makedirs(os.path.join(OUT, 'svg'), exist_ok=True)
    svgs = {}
    for name, fn in ICONS:
        svg = fn().svg()
        svgs[name] = svg
        if only and name not in only:
            continue
        with open(os.path.join(OUT, 'svg', name + '.svg'), 'w') as f:
            f.write(svg)
        render(svg, 256).save(os.path.join(OUT, name + '.png'), optimize=True)
        print('wrote', name)
    # contact sheet: each background shows the 14 icons at 256 (7 x 2), then at 32 and
    # at 32 enlarged x3 (nearest) so the small size can be judged
    cols, cell, pad = 7, 256, 16
    pw = cols * (cell + pad) + pad
    small_h = 32 + 96 + 3 * pad
    ph = 2 * (cell + pad) + pad + small_h
    sheet = Image.new('RGBA', (pw, 2 * ph), (0, 0, 0, 255))
    for bi, bg in enumerate([(233, 223, 199, 255), (29, 33, 38, 255)]):
        panel = Image.new('RGBA', (pw, ph), bg)
        for i, (name, _) in enumerate(ICONS):
            im = render(svgs[name], 256)
            panel.alpha_composite(im, (pad + (i % cols) * (cell + pad), pad + (i // cols) * (cell + pad)))
            sm = render(svgs[name], 32)
            y0 = 2 * (cell + pad) + pad
            x = pad + i * ((pw - 2 * pad) // 14)
            panel.alpha_composite(sm, (x + 32, y0))
            z = Image.new('RGBA', (32, 32), bg); z.alpha_composite(sm)
            panel.paste(z.resize((96, 96), Image.NEAREST), (x, y0 + 32 + pad))
        sheet.paste(panel, (0, bi * ph))
    sheet.convert('RGB').save(os.path.join(OUT, '_sheet.png'), optimize=True)


if __name__ == '__main__':
    main(sys.argv[2:] or None)
