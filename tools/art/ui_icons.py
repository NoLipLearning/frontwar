#!/usr/bin/env python3
"""FrontWar toolbar and map-mode icons, Claude's pack.

Hand-written SVG in one style: an engraved brass emblem (brass gradient lit from the top
left), ivory for secondary parts, and one dark outline weight everywhere so each reads at
24 px on the ui-iconbutton plates. Rendered at 256 px with cairosvg and scaled to 64.

Usage:  python3 tools/art/ui_icons.py OUT_DIR
Needs cairosvg and Pillow.
"""
import io
import json
import os
import sys

import cairosvg
from PIL import Image

HERE = os.path.dirname(os.path.abspath(__file__))
SPEC = json.load(open(os.path.join(HERE, 'ui-spec.json')))

INK = '#12161a'
SW = 2.6  # outline weight in the 64-unit box

DEFS = f'''<defs>
<linearGradient id="b" x1="0" y1="0" x2="0.7" y2="1">
  <stop offset="0" stop-color="#f6dc9a"/><stop offset="0.45" stop-color="#d6a548"/><stop offset="1" stop-color="#8c7136"/>
</linearGradient>
<linearGradient id="i" x1="0" y1="0" x2="0.6" y2="1">
  <stop offset="0" stop-color="#fbf6e8"/><stop offset="1" stop-color="#c9c1ac"/>
</linearGradient>
<linearGradient id="s" x1="0" y1="0" x2="0.6" y2="1">
  <stop offset="0" stop-color="#7d8894"/><stop offset="1" stop-color="#3a434d"/>
</linearGradient>
<linearGradient id="bu" gradientUnits="userSpaceOnUse" x1="8" y1="4" x2="40" y2="60">
  <stop offset="0" stop-color="#f6dc9a"/><stop offset="0.45" stop-color="#d6a548"/><stop offset="1" stop-color="#8c7136"/>
</linearGradient>
<linearGradient id="iu" gradientUnits="userSpaceOnUse" x1="8" y1="4" x2="40" y2="60">
  <stop offset="0" stop-color="#fbf6e8"/><stop offset="1" stop-color="#c9c1ac"/>
</linearGradient>
</defs>'''

B = f'fill="url(#b)" stroke="{INK}" stroke-width="{SW}" stroke-linejoin="round" stroke-linecap="round"'
I = f'fill="url(#i)" stroke="{INK}" stroke-width="{SW}" stroke-linejoin="round" stroke-linecap="round"'
ST = f'fill="url(#s)" stroke="{INK}" stroke-width="{SW}" stroke-linejoin="round" stroke-linecap="round"'
L = f'fill="none" stroke="{INK}" stroke-width="{SW}" stroke-linejoin="round" stroke-linecap="round"'
LB = f'fill="none" stroke="url(#bu)" stroke-width="{SW * 1.6}" stroke-linecap="round"'
LI = f'fill="none" stroke="{INK}" stroke-width="{SW * 0.7}" stroke-linecap="round"'


def thick_line(d, w=6):
    """A brass bar along a path: dark outline under a brass stroke."""
    return (f'<path d="{d}" fill="none" stroke="{INK}" stroke-width="{w + SW * 2}" stroke-linecap="round" stroke-linejoin="round"/>'
            f'<path d="{d}" fill="none" stroke="url(#bu)" stroke-width="{w}" stroke-linecap="round" stroke-linejoin="round"/>')


def ring(cx, cy, r, w=5):
    return (f'<circle cx="{cx}" cy="{cy}" r="{r}" fill="none" stroke="{INK}" stroke-width="{w + SW * 2}"/>'
            f'<circle cx="{cx}" cy="{cy}" r="{r}" fill="none" stroke="url(#bu)" stroke-width="{w}"/>')


ICONS = {
    'icon-save': f'''<path d="M12 10h32l8 8v36H12z" {I}/><path d="M20 10h20v12H20z" {ST}/>
        <path d="M32 27v17" {L}/><path d="M24 37l8 9 8-9z" {B}/>''',
    'icon-load': f'''<path d="M8 20h18l4 5h24v27H8z" {B}/><path d="M8 52l8-20h44l-6 20z" {I}/>
        <path d="M32 46V12" fill="none" stroke="{INK}" stroke-width="7" stroke-linecap="round"/><path d="M32 46V12" fill="none" stroke="url(#bu)" stroke-width="3" stroke-linecap="round"/><path d="M23 19l9-10 9 10z" {B}/>''',
    'icon-new-game': f'''<path d="M10 14l14-4 16 4 14-4v40l-14 4-16-4-14 4z" {I}/><path d="M24 10v40M40 14v40" {LI}/>
        <path d="M32 21l3.5 7.5 8 .8-6 5.4 1.8 8-7.3-4.2-7.3 4.2 1.8-8-6-5.4 8-.8z" {B}/>''',
    'icon-sound': f'''<path d="M8 25h9l14-12v38L17 39H8z" {B}/><path d="M38 24c4 4 4 12 0 16M44 18c8 7 8 21 0 28" {L} stroke-width="3.4"/>''',
    'icon-find': f'''{ring(27, 27, 14, 6)}<circle cx="27" cy="27" r="10.5" fill="url(#i)" opacity="0.35"/>
        <path d="M37 37l14 14" fill="none" stroke="{INK}" stroke-width="12" stroke-linecap="round"/><path d="M37 37l14 14" fill="none" stroke="url(#bu)" stroke-width="7" stroke-linecap="round"/>''',
    'icon-ledger': f'''<path d="M32 16C24 11 14 11 6 14v36c8-3 18-3 26 2z" {I}/><path d="M32 16c8-5 18-5 26-2v36c-8-3-18-3-26 2z" {I}/>
        <path d="M32 16v36" {L}/><path d="M12 22h14M12 28h14M12 34h14M38 22h14M38 28h14M38 34h14" {LI}/><path d="M44 18v24M20 18v24" stroke="#a3382e" stroke-width="1.4"/>
        <path d="M6 50c8-3 18-3 26 2 8-5 18-5 26-2v4c-8-3-18-3-26 2-8-5-18-5-26-2z" {B}/>''',
    'icon-outliner': f'''<path d="M13 12h38v44H13z" {B}/><path d="M18 17h28v34H18z" {I}/><path d="M24 8h16v8H24z" {ST}/>
        <path d="M23 25h3M30 25h12M23 33h3M30 33h12M23 41h3M30 41h12" {L} stroke-width="2.4"/>''',
    'icon-help': f'''<path d="M32 6l6 5 8-1 2 8 7 4-3 7 3 7-7 4-2 8-8-1-6 5-6-5-8 1-2-8-7-4 3-7-3-7 7-4 2-8 8 1z" {B}/>
        <circle cx="32" cy="32" r="16" fill="url(#i)" stroke="{INK}" stroke-width="{SW}"/>
        <path d="M26 27c0-4 3-6.5 6.5-6.5S39 23 39 27c0 5-6.5 5-6.5 9" fill="none" stroke="{INK}" stroke-width="4.4" stroke-linecap="round"/><circle cx="32.5" cy="42" r="2.6" fill="{INK}"/>''',
    'icon-war-room': f'''<path d="M6 44l26-10 26 10-26 12z" {I}/><path d="M14 44l10-4 8 6 10-3 8 3" {LI}/>
        <path d="M32 46V10" fill="none" stroke="{INK}" stroke-width="5" stroke-linecap="round"/><path d="M32 46V10" fill="none" stroke="url(#iu)" stroke-width="2" stroke-linecap="round"/>
        <path d="M33 10h18l-5 6 5 6H33z" fill="#a3382e" stroke="{INK}" stroke-width="{SW}" stroke-linejoin="round"/>''',
    'icon-settings': f'''<path d="M28 6h8l1.5 6.5 5 2.2 5.7-3.6 5.7 5.7-3.6 5.7 2.2 5 6.5 1.5v8l-6.5 1.5-2.2 5 3.6 5.7-5.7 5.7-5.7-3.6-5 2.2L36 58h-8l-1.5-6.5-5-2.2-5.7 3.6-5.7-5.7 3.6-5.7-2.2-5L6 36v-8l6.5-1.5 2.2-5-3.6-5.7 5.7-5.7 5.7 3.6 5-2.2z" {B}/>
        <circle cx="32" cy="32" r="9" fill="url(#s)" stroke="{INK}" stroke-width="{SW}"/>''',
    'icon-decisions': f'''<path d="M27 8h10v8c0 4 3 5 3 9v4H24v-4c0-4 3-5 3-9z" {ST}/><circle cx="32" cy="9" r="5" {ST}/>
        <path d="M14 29h36v10H14z" {B}/><path d="M10 46h44" {L}/><path d="M16 50h32l-2 6H18z" fill="#a3382e" stroke="{INK}" stroke-width="{SW}" stroke-linejoin="round"/>''',
    'icon-agenda': f'''<path d="M14 12h32c4 0 6 3 6 6v32c0 3-2 6-6 6H18c4 0 6-3 6-6V18c0-3-2-6-6-6z" {I}/>
        <path d="M14 12c-4 0-6 3-6 6s2 6 6 6h10" {I}/><path d="M30 26h16M30 32h16M30 38h10" {LI}/>
        <path d="M38 44l-3 12 5-3 5 3-3-12z" fill="#a3382e" stroke="{INK}" stroke-width="2" stroke-linejoin="round"/><circle cx="40" cy="44" r="6" {B}/>''',
    'icon-research': f'''<path d="M22 8h12M24 8v16L12 50c-1 3 1 6 4 6h24c3 0 5-3 4-6L32 24V8" {I}/>
        <path d="M17 42h22l4 8c1 3-1 5-3 5H16c-2 0-4-2-3-5z" {B}/><circle cx="25" cy="47" r="2" fill="{INK}"/><circle cx="32" cy="44" r="1.5" fill="{INK}"/>
        <path d="M44 10l10 3-8 44-10-3z" {B}/><path d="M46 20l4 1M45 26l4 1M44 32l4 1M43 38l4 1M42 44l4 1" {LI}/>''',
    'icon-charts': f'''<path d="M8 10h48v44H8z" {I}/><path d="M8 21h48M8 32h48M8 43h48M20 10v44M32 10v44M44 10v44" stroke="#a69c84" stroke-width="1"/>
        {thick_line("M12 46L24 34 32 39 44 21 52 25", 5)}''',
    'icon-console': f'''<path d="M6 46h52v8H6z" {ST}/><path d="M12 40h40l2 6H10z" {B}/>
        <path d="M18 36l26-10" fill="none" stroke="{INK}" stroke-width="8" stroke-linecap="round"/><path d="M18 36l26-10" fill="none" stroke="url(#bu)" stroke-width="4" stroke-linecap="round"/>
        <ellipse cx="47" cy="24" rx="8" ry="4.5" fill="url(#s)" stroke="{INK}" stroke-width="{SW}"/><circle cx="18" cy="37" r="4" {B}/>''',
    'icon-multiplayer': f'''<path d="M5 34h16v16H5z" {B}/><path d="M43 34h16v16H43z" {B}/>
        <path d="M4 30c0-6 18-6 18 0v3H4z" {ST}/><path d="M42 30c0-6 18-6 18 0v3H42z" {ST}/>
        <circle cx="13" cy="42" r="3.5" {I}/><circle cx="51" cy="42" r="3.5" {I}/>
        <path d="M21 46c6 8 16 8 22 0" fill="none" stroke="{INK}" stroke-width="3.6" stroke-linecap="round" stroke-dasharray="0.1 5"/><path d="M21 46c6 8 16 8 22 0" fill="none" stroke="{INK}" stroke-width="1.6"/>''',
    'icon-play': f'''<path d="M18 10l34 22-34 22z" {B}/>''',
    'icon-pause': f'''<path d="M14 10h13v44H14zM37 10h13v44H37z" {B}/>''',
    'icon-faster': f'''<path d="M6 14l26 18L6 50zM32 14l26 18-26 18z" {B}/>''',
    'icon-slower': f'''<path d="M50 12L20 32l30 20z" {B}/><path d="M10 12h8v40h-8z" {B}/>''',
    'icon-zoom-in': f'''{ring(32, 32, 22, 5)}<path d="M32 19v26M19 32h26" fill="none" stroke="{INK}" stroke-width="10" stroke-linecap="round"/><path d="M32 19v26M19 32h26" fill="none" stroke="url(#iu)" stroke-width="5" stroke-linecap="round"/>''',
    'icon-zoom-out': f'''{ring(32, 32, 22, 5)}<path d="M19 32h26" fill="none" stroke="{INK}" stroke-width="10" stroke-linecap="round"/><path d="M19 32h26" fill="none" stroke="url(#iu)" stroke-width="5" stroke-linecap="round"/>''',
    'icon-close': f'''<path d="M14 14l36 36M50 14L14 50" fill="none" stroke="{INK}" stroke-width="14" stroke-linecap="round"/><path d="M14 14l36 36M50 14L14 50" fill="none" stroke="url(#bu)" stroke-width="8" stroke-linecap="round"/>''',
    'icon-mode-political': f'''<circle cx="32" cy="32" r="24" fill="url(#i)" stroke="{INK}" stroke-width="{SW}"/>
        <path d="M14 22c6 2 8-2 14 0s6 8 12 6 8-6 10-4c1 6-4 8-2 14s-6 10-10 8-4-8-10-8-8 6-12 4-6-10-2-12" fill="url(#b)" stroke="{INK}" stroke-width="2" stroke-linejoin="round"/>
        <path d="M28 22l2 12 10-6M30 34l-6 10" {LI}/><path d="M8 32h48M32 8c-10 8-10 40 0 48M32 8c10 8 10 40 0 48" stroke="{INK}" stroke-width="1" fill="none" opacity="0.45"/>''',
    'icon-mode-diplomacy': f'''<path d="M4 26l12-8 10 4 6-2 8 4 8-4 12 8-6 14-10 8-10-2-8 2-14-8z" {B}/>
        <path d="M22 30c4-4 10-6 14-2l8 8c2 2-1 5-3 3l-6-5M38 40c2 2-1 5-3 3l-4-4M33 44c2 2-1 5-3 3l-3-3M28 47c1.5 2-1 4-3 2.5" {L}/>''',
    'icon-mode-factions': f'''{ring(20, 36, 12, 5)}{ring(44, 36, 12, 5)}{ring(32, 18, 12, 5)}''',
    'icon-mode-ideology': f'''<path d="M18 30h28l-4 26H22z" {B}/><path d="M14 24h36v6H14z" {ST}/><path d="M26 36h12" {LI}/>
        <path d="M36 24V12" {L}/><circle cx="36" cy="10" r="4" {ST}/><path d="M22 42h20M22 48h20" {LI}/>''',
    'icon-mode-terrain': f'''<path d="M2 54l20-34 9 14 9-18 22 38z" {B}/><path d="M22 20l-6 10 6-3 4 4zM40 16l-6 10 6-2 6 4z" fill="url(#i)" stroke="{INK}" stroke-width="1.8" stroke-linejoin="round"/>''',
    'icon-mode-weather': f'''<path d="M16 34a10 10 0 0 1 3-19 13 13 0 0 1 25 2 9 9 0 0 1 2 17z" {I}/>
        <path d="M18 44l-4 10M30 44l-4 10M42 44l-4 10" {LB}/><path d="M50 42v14M44 45.5l12 7M56 45.5l-12 7" {L}/>''',
    'icon-mode-supply': f'''<path d="M8 22l24-10 24 10v24L32 56 8 46z" {B}/><path d="M8 22l24 10 24-10M32 32v24" {L}/>
        <path d="M18 17l24 10v8" fill="none" stroke="{INK}" stroke-width="5"/><path d="M18 17l24 10v8" fill="none" stroke="url(#iu)" stroke-width="2.4"/>''',
    'icon-mode-infrastructure': f'''<path d="M4 40h56v6H4z" {B}/><path d="M10 46v10h6V46M48 46v10h6V46" {ST}/><path d="M16 46c4-10 28-10 32 0" {L}/>
        <path d="M22 40V30M32 40V27M42 40V30M8 40c8-16 40-16 48 0" {L}/>''',
    'icon-mode-resources': f'''<path d="M32 4L18 54h28z" fill="none" stroke="{INK}" stroke-width="7" stroke-linejoin="round"/><path d="M32 4L18 54h28z" fill="none" stroke="url(#bu)" stroke-width="3" stroke-linejoin="round"/>
        <path d="M24 32h16M21 43h22M27 20h10M24 32l16 11M40 32L24 43" {L} stroke-width="2.2"/><path d="M10 54h44v5H10z" {ST}/>
        <path d="M52 22c3 5 6 8 6 12a6 6 0 0 1-12 0c0-4 3-7 6-12z" fill="{INK}" stroke="{INK}" stroke-width="1"/>''',
    'icon-mode-industry': f'''<path d="M4 56V30l14 8v-8l14 8v-8l14 8V14h8v42z" {B}/><path d="M46 14h8v-4h-8z" {ST}/>
        <path d="M10 46h6M22 46h6M34 46h6" {L} stroke-width="3"/><path d="M50 8c-2-4 4-4 2-8" fill="none" stroke="#c9c1ac" stroke-width="2"/>''',
    'icon-mode-people': f'''<circle cx="16" cy="22" r="6" {I}/><circle cx="48" cy="22" r="6" {I}/>
        <path d="M6 50c0-12 4-18 10-18s10 6 10 18zM38 50c0-12 4-18 10-18s10 6 10 18z" {I}/>
        <circle cx="32" cy="18" r="8" {B}/><path d="M18 56c0-14 6-24 14-24s14 10 14 24z" {B}/>''',
    'icon-mode-air': f'''<path d="M29 6h6l2 12 22 6v6l-22 2-2 14 8 4v4H21v-4l8-4-2-14-22-2v-6l22-6z" {B}/>
        <path d="M24 8h16" {L} stroke-width="3.2"/><path d="M32 18v30" {LI}/>''',
    'icon-mode-naval': f'''<circle cx="32" cy="11" r="5" fill="none" stroke="{INK}" stroke-width="7"/><circle cx="32" cy="11" r="5" fill="none" stroke="url(#bu)" stroke-width="3"/>
        {thick_line("M32 16V54", 5)}{thick_line("M20 24H44", 5)}{thick_line("M10 38c2 10 12 16 22 16s20-6 22-16", 5)}
        <path d="M6 40l6-5 4 7zM58 40l-6-5-4 7z" {B}/>''',
    'icon-mode-occupation': f'''<path d="M28 6h8v50h-8z" {ST}/><path d="M24 54h16v4H24z" {ST}/>
        <path d="M4 18c10 4 18 4 28 0s18-4 28 0M4 34c10 4 18 4 28 0s18-4 28 0" fill="none" stroke="{INK}" stroke-width="5"/>
        <path d="M4 18c10 4 18 4 28 0s18-4 28 0M4 34c10 4 18 4 28 0s18-4 28 0" fill="none" stroke="url(#bu)" stroke-width="2"/>
        <path d="M14 17l-3-4M14 17l3-4M14 21l-3 4M14 21l3 4M48 17l-3-4M48 17l3-4M48 21l-3 4M48 21l3 4M14 33l-3-4M14 33l3-4M14 37l-3 4M14 37l3 4M48 33l-3-4M48 33l3-4M48 37l-3 4M48 37l3 4" {LI} stroke-width="1.6"/>''',
    'icon-mode-intel': f'''<path d="M4 32c8-12 18-18 28-18s20 6 28 18c-8 12-18 18-28 18S12 44 4 32z" {I}/>
        <circle cx="32" cy="32" r="11" {B}/><circle cx="32" cy="32" r="5" fill="{INK}"/><circle cx="29" cy="29" r="2" fill="#fbf6e8"/>''',
    'icon-mode-states': f'''<path d="M10 12l16-4 18 4 12 10-4 16 4 12-14 6-16-2-12-8-4-14z" {I}/>
        <path d="M26 8l2 16-18 6M28 24l16-2 12 0M28 24l4 18 20 2M32 42l-14 10M32 42l-20-8" {L} stroke-width="2"/>
        <path d="M28 24l16-2 8 16-20 4z" fill="url(#b)" stroke="{INK}" stroke-width="2" stroke-linejoin="round"/>''',
    'icon-mode-provinces': f'''<path d="M8 8h48v48H8z" {I}/>
        <path d="M8 18l10 2 8-4 10 4 10-2 10 2M8 30l8-2 12 4 8-4 10 4 10-2M8 42l12 2 8-4 10 4 8-2 10 2M18 8l2 12-4 8 4 12-2 16M30 8l-4 8 2 16-4 8 2 16M42 8l2 12-2 12 4 10-4 14" fill="none" stroke="{INK}" stroke-width="1.5"/>
        <path d="M26 16l10 4 0 12-8 0-2-16z" fill="url(#b)" stroke="{INK}" stroke-width="1.5" stroke-linejoin="round"/><path d="M8 8h48v48H8z" {L}/>''',
    'icon-screen-politics': f'''<path d="M8 22L32 8l24 14z" {B}/><path d="M10 22h44v5H10z" {B}/>
        <path d="M14 27h6v20h-6zM26 27h6v20h-6zM38 27h6v20h-6zM48 27h4v20h-4z" {I}/><path d="M8 47h48v8H8z" {B}/><circle cx="32" cy="16" r="2.4" fill="{INK}"/>''',
    'icon-screen-diplomacy': f'''<path d="M10 10h34l8 8v36H10z" {I}/><path d="M16 20h24M16 27h28M16 34h20" {LI}/>
        <path d="M30 44l-3 12 5-3 5 3-3-12z" fill="#a3382e" stroke="{INK}" stroke-width="2" stroke-linejoin="round"/><circle cx="32" cy="43" r="6.5" {B}/>
        <path d="M58 4L42 34l-2 6 5-4L60 8z" {B}/>''',
    'icon-screen-trade': f'''<path d="M4 38h56l-8 14H12z" {B}/><path d="M14 26h12v12H14zM28 22h12v16H28z" {I}/><path d="M44 18h6v20h-6z" {ST}/>
        <path d="M14 32h12M28 30h12" {LI}/><path d="M2 58c6-3 10-3 15 0s10 3 15 0 10-3 15 0 10 3 15 0" fill="none" stroke="{INK}" stroke-width="2.2" stroke-linecap="round"/>''',
    'icon-screen-construction': f'''<path d="M14 56V12h6v44z" {B}/><path d="M17 12L54 12" fill="none" stroke="{INK}" stroke-width="7" stroke-linecap="round"/><path d="M17 12L54 12" fill="none" stroke="url(#bu)" stroke-width="3" stroke-linecap="round"/>
        <path d="M17 22l10-10M17 12l-10 8" {L} stroke-width="2"/><path d="M48 12v16" {L} stroke-width="2"/>
        <path d="M32 28h30v7H32z" {ST}/><path d="M36 28v7M44 28v7M52 28v7" {LI}/><path d="M6 56h22v4H6z" {ST}/>''',
    'icon-screen-production': f'''<path d="M28 6h8l1.5 6.5 5 2.2 5.7-3.6 5.7 5.7-3.6 5.7 2.2 5 6.5 1.5v8l-6.5 1.5-2.2 5 3.6 5.7-5.7 5.7-5.7-3.6-5 2.2L36 58h-8l-1.5-6.5-5-2.2-5.7 3.6-5.7-5.7 3.6-5.7-2.2-5L6 36v-8l6.5-1.5 2.2-5-3.6-5.7 5.7-5.7 5.7 3.6 5-2.2z" {ST}/>
        <path d="M26 46V26c0-6 3-11 6-14 3 3 6 8 6 14v20z" {B}/><path d="M24 46h16v5H24z" {B}/><path d="M26 30h12" {LI}/>''',
    'icon-screen-recruit': f'''<path d="M8 40c0-16 10-26 24-26s24 10 24 26z" {ST}/><path d="M4 40h56v6H4z" {ST}/><path d="M20 22c4-3 8-4 12-4" fill="none" stroke="#c9c1ac" stroke-width="2" stroke-linecap="round"/>
        <circle cx="46" cy="46" r="12" {B}/><path d="M46 39v14M39 46h14" fill="none" stroke="{INK}" stroke-width="3.6" stroke-linecap="round"/>''',
    'icon-screen-command': f'''<path d="M6 16l16-6 20 6 16-6v38l-16 6-20-6-16 6z" {I}/><path d="M22 10v38M42 16v38" {LI}/>
        <path d="M14 30l8 6 8-8 10 4" fill="none" stroke="#a3382e" stroke-width="2.2" stroke-linecap="round"/>
        <path d="M10 54L54 12" fill="none" stroke="{INK}" stroke-width="10" stroke-linecap="round"/><path d="M10 54L54 12" fill="none" stroke="url(#bu)" stroke-width="5.5" stroke-linecap="round"/>
        <path d="M18 46l4 4M44 20l4 4" {L} stroke-width="2"/>''',
    'icon-screen-navy': f'''<path d="M2 38h60l-8 12H10z" {ST}/><path d="M14 30h28v8H14z" {ST}/><path d="M24 20h10v10H24z" {ST}/>
        <path d="M42 33h16M8 33h8" fill="none" stroke="{INK}" stroke-width="5" stroke-linecap="round"/><path d="M42 33h16M8 33h8" fill="none" stroke="url(#bu)" stroke-width="2" stroke-linecap="round"/>
        <path d="M29 20V8" {L}/><path d="M2 56c6-3 10-3 15 0s10 3 15 0 10-3 15 0 10 3 15 0" fill="none" stroke="{INK}" stroke-width="2.2" stroke-linecap="round"/>''',
    'icon-screen-air': f'''<path d="M32 24C22 20 10 20 2 24l6 6c8-2 14-1 20 2zM32 24c10-4 22-4 30 0l-6 6c-8-2-14-1-20 2z" {B}/>
        <path d="M6 32c6 0 12 1 18 3M58 32c-6 0-12 1-18 3" {LI}/><circle cx="32" cy="30" r="10" {ST}/><circle cx="32" cy="30" r="3" fill="{INK}"/>
        <path d="M32 21v18M23 30h18" fill="none" stroke="#c9c1ac" stroke-width="2.4" stroke-linecap="round"/>''',
    'icon-screen-intel': f'''<path d="M6 16h20l4 5h28v35H6z" {B}/><path d="M6 24h52v32H6z" {I}/>
        <path d="M14 40c5-7 11-10 18-10s13 3 18 10c-5 7-11 10-18 10s-13-3-18-10z" fill="none" stroke="#a3382e" stroke-width="2.6"/><circle cx="32" cy="40" r="5" fill="#a3382e"/>''',
    'icon-menu': f'''<path d="M10 14h44v8H10zM10 28h44v8H10zM10 42h44v8H10z" {B}/>''',
}


def dedupe(svg):
    """An attribute written twice in one tag keeps its last value (lets an icon override SW)."""
    import re

    def fix(m):
        tag = m.group(0)
        for attr in ('stroke-width', 'fill', 'stroke'):
            hits = list(re.finditer(r'\s' + attr + r'="[^"]*"', tag))
            for h in hits[:-1][::-1]:
                tag = tag[:h.start()] + tag[h.end():]
        return tag
    return re.sub(r'<[^>]+>', fix, svg)


def render(svg_body, size=64):
    svg_body = dedupe(svg_body)
    svg = f'<svg xmlns="http://www.w3.org/2000/svg" width="256" height="256" viewBox="0 0 64 64">{DEFS}{svg_body}</svg>'
    png = cairosvg.svg2png(bytestring=svg.encode(), output_width=256, output_height=256)
    img = Image.open(io.BytesIO(png)).convert('RGBA')
    return img.resize((size, size), Image.LANCZOS)


def build(out):
    os.makedirs(out, exist_ok=True)
    names = [n for n, _ in SPEC['icons']['list']]
    missing = [n for n in names if n not in ICONS]
    assert not missing, missing
    for n in names:
        render(ICONS[n]).save(os.path.join(out, n + '.png'))
    return names


if __name__ == '__main__':
    out = sys.argv[1] if len(sys.argv) > 1 else os.path.join(HERE, 'out-ui')
    print('wrote', len(build(out)), 'icons to', out)
