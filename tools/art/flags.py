#!/usr/bin/env python3
"""Real national flags as flown in 1936, for every country of the 1936 start.

Flags that look the same today are copied from the open flag set `flag-icons` (MIT licence,
https://github.com/lipis/flag-icons; `npm pack flag-icons` and unpack it). Flags that have changed since
1936 are drawn here from their official descriptions; coats of arms and seals are simplified, which the
table below notes. Colonies, protectorates and mandates fly their ruler's flag (or the British Blue
Ensign), as their governments did in 1936.

Writes public/flags/<name>.svg, public/flags/SOURCES.md and src/ui/flags1936.ts (country ID -> file).

Usage:  python3 tools/art/flags.py FLAG_ICONS_PACKAGE_DIR
"""
import os
import re
import sys

ROOT = os.path.dirname(os.path.dirname(os.path.dirname(os.path.abspath(__file__))))
OUT = os.path.join(ROOT, 'public', 'flags')

W, H = 600, 400  # drawn flags are 3:2, like the game's flag boxes


def svg(body, w=W, h=H):
    return f'<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 {w} {h}">{body}</svg>\n'


def rect(x, y, w, h, fill):
    return f'<rect x="{x}" y="{y}" width="{w}" height="{h}" fill="{fill}"/>'


def hstripes(*cols, ratios=None):
    ratios = ratios or [1] * len(cols)
    tot = sum(ratios)
    out, y = [], 0.0
    for c, r in zip(cols, ratios):
        h = H * r / tot
        out.append(rect(0, round(y, 2), W, round(h + 0.5, 2), c))
        y += h
    return ''.join(out)


def vstripes(*cols):
    w = W / len(cols)
    return ''.join(rect(round(i * w, 2), 0, round(w + 0.5, 2), H, c) for i, c in enumerate(cols))


STAR = [(0, -1), (0.2245, -0.309), (0.9511, -0.309), (0.3633, 0.118), (0.5878, 0.809), (0, 0.382),
        (-0.5878, 0.809), (-0.3633, 0.118), (-0.9511, -0.309), (-0.2245, -0.309)]


def star(cx, cy, r, fill):
    pts = ' '.join(f'{cx + x * r:.2f},{cy + y * r:.2f}' for x, y in STAR)
    return f'<polygon points="{pts}" fill="{fill}"/>'


def crescent(cx, cy, r, fill, bg, dx=0.28):
    return f'<circle cx="{cx}" cy="{cy}" r="{r}" fill="{fill}"/><circle cx="{cx + r * dx}" cy="{cy}" r="{r * 0.82}" fill="{bg}"/>'


# The Union Flag in a 640x480 box (flag-icons' drawing), to set into ensign cantons.
UNION = ('<path fill="#012169" d="M0 0h640v480H0z"/>'
         '<path fill="#fff" d="M0 0h80l560 420v60h-80L0 60Zm560 0h80v60L80 480H0v-60Z"/>'
         '<path fill="#c8102e" d="M373.3 240 640 440v40L320 240ZM320 280 53.3 480H0l320-240ZM0 0l320 240h-53.3L0 40Zm586.7 0H640L320 240v-40Z"/>'
         '<path fill="#fff" d="M240 0v480h160V0zM0 160v160h640V160z"/>'
         '<path fill="#c8102e" d="M272 0v480h96V0zM0 192v96h640v-96z"/>')


def union_canton():
    return f'<svg x="0" y="0" width="{W / 2}" height="{H / 2}" viewBox="0 0 640 480" preserveAspectRatio="none">{UNION}</svg>'


def hammer_sickle(cx, cy, s, fill, bg):
    """A hammer and sickle about s wide, centred at cx, cy, on a field of colour bg."""
    k = s / 100
    g = f'<g transform="translate({cx - 50 * k:.1f} {cy - 50 * k:.1f}) scale({k:.3f})">'
    # Sickle: a crescent open to the upper right, with a short handle at the lower left.
    g += f'<circle cx="48" cy="50" r="36" fill="{fill}"/><circle cx="58" cy="40" r="31" fill="{bg}"/>'
    g += f'<rect x="60" y="2" width="40" height="40" fill="{bg}" transform="rotate(10 80 22)"/>'
    g += f'<rect x="14" y="78" width="9" height="20" fill="{fill}" transform="rotate(45 18 88)"/>'
    # Hammer: a handle from the lower right up to a head at the upper left.
    g += f'<rect x="46" y="14" width="9" height="78" fill="{fill}" transform="rotate(-45 50 53)"/>'
    g += f'<rect x="16" y="12" width="34" height="14" fill="{fill}" transform="rotate(-45 33 19)"/>'
    return g + '</g>'


def star_outline(cx, cy, r, colour, width):
    pts = ' '.join(f'{cx + x * r:.2f},{cy + y * r:.2f}' for x, y in STAR)
    return f'<polygon points="{pts}" fill="none" stroke="{colour}" stroke-width="{width}" stroke-linejoin="miter"/>'


def ensign(colour):
    return svg(rect(0, 0, W, H, colour) + union_canton())


DRAWN = {}
NOTES = {}


def drawn(name, body, note=''):
    DRAWN[name] = body
    if note:
        NOTES[name] = note


# --- Europe ---
def swastika(cx, cy, a, fill):
    """The 1935 national emblem: arms of width a/5 in a square of side a, turned 45 degrees."""
    u = a / 5
    h = a / 2
    arms = [(-u / 2, -h, u, a), (-h, -u / 2, a, u),  # the cross
            (-u / 2 + 0, -h, h + u / 2, u),           # top arm to the right
            (h - u, -u / 2, u, h + u / 2),             # right arm down
            (-h, h - u, h + u / 2, u),                 # bottom arm to the left
            (-h, -h, u, h + u / 2)]                    # left arm up
    body = ''.join(f'<rect x="{x:.1f}" y="{y:.1f}" width="{w:.1f}" height="{hh:.1f}"/>' for x, y, w, hh in arms)
    return f'<g fill="{fill}" transform="translate({cx} {cy}) rotate(45)">{body}</g>'


drawn('germany-1935', svg(rect(0, 0, W, H, '#dd0000') + '<circle cx="270" cy="200" r="120" fill="#ffffff"/>' + swastika(270, 200, 150, '#000000')),
      'German national flag of 1935-45 (disc set towards the hoist, as on the national flag)')
drawn('spain-republic', svg(hstripes('#c60b1e', '#ffc400', '#6c2c7a')), 'Second Republic tricolour, without the arms')
drawn('spain-nationalist', svg(hstripes('#c60b1e', '#ffc400', '#c60b1e', ratios=[1, 2, 1])), 'Red-yellow-red flag adopted by the Nationalists in August 1936')
drawn('italy-kingdom', svg(vstripes('#009246', '#ffffff', '#ce2b37')
      + f'<path d="M250,120 h100 v95 q0,45 -50,62 q-50,-17 -50,-62 Z" fill="#2c4f9e"/>'
      + f'<path d="M260,130 h80 v85 q0,36 -40,50 q-40,-14 -40,-50 Z" fill="#ce2b37"/>'
      + rect(290, 136, 20, 122, '#ffffff') + rect(266, 180, 68, 20, '#ffffff')),
      'Kingdom of Italy: tricolour with the Savoy shield (crown left out)')
drawn('soviet-union', svg(rect(0, 0, W, H, '#cc0000') + hammer_sickle(92, 108, 84, '#ffd700', '#cc0000') + star_outline(92, 38, 22, '#ffd700', 5)),
      'Soviet flag of 1936: hammer and sickle under an outlined star, simplified drawing')
drawn('greece-land', svg(rect(0, 0, W, H, '#0d5eaf') + rect(250, 0, 100, H, '#ffffff') + rect(0, 150, W, 100, '#ffffff')),
      'Kingdom of Greece land flag: white cross on blue (crown left out)')
drawn('yugoslavia', svg(hstripes('#0c4076', '#ffffff', '#c6363c')), 'Kingdom of Yugoslavia civil flag')
drawn('liechtenstein-1936', svg(hstripes('#002b7f', '#ce1126')), 'Blue over red; the crown was added in 1937')
drawn('danzig', svg(rect(0, 0, W, H, '#d21034')
      + ''.join(rect(x, y, w, h, '#ffffff') for x, y, w, h in [(145, 165, 30, 105), (115, 195, 90, 26), (145, 285, 30, 105), (115, 315, 90, 26)][:4])
      + '<path d="M125,100 l10,-30 l15,20 l10,-28 l10,28 l15,-20 l10,30 Z" fill="#ffd700"/>' + rect(125, 100, 70, 16, '#ffd700')),
      'Free City of Danzig: two white crosses under a gold crown, simplified')
drawn('south-africa-1928', svg(hstripes('#ff7f00', '#ffffff', '#00247d')
      + f'<svg x="215" y="150" width="60" height="100" viewBox="0 0 640 480" preserveAspectRatio="none">{UNION}</svg>'
      + rect(280, 150, 50, 100, '#ff7f00') + rect(280, 183, 50, 34, '#ffffff') + rect(340, 150, 50, 100, '#ff7f00')
      + rect(340, 150, 50, 50, '#007a3d') + rect(340, 200, 50, 50, '#000000')),
      'Union of South Africa 1928-94 flag; the three small flags in the centre are simplified')
drawn('canada-red-ensign', svg(rect(0, 0, W, H, '#c8102e') + union_canton()
      + f'<path d="M420,120 h80 v80 q0,50 -40,70 q-40,-20 -40,-70 Z" fill="#f2e3b3" stroke="#5a3d1a" stroke-width="4"/>'
      + rect(430, 135, 60, 25, '#c8102e') + rect(430, 168, 60, 25, '#1d5c2e')), 'Canadian Red Ensign with a simplified shield of arms')
drawn('blue-ensign', ensign('#012169'), 'British Blue Ensign; each colony\'s badge in the fly is left out')
drawn('usa-48', svg(hstripes(*(['#b22234', '#ffffff'] * 6 + ['#b22234']))
      + rect(0, 0, 240, H * 7 / 13, '#3c3b6e')
      + ''.join(star(20 + c * 28.6, 14 + r * 26.5, 8, '#ffffff') for r in range(6) for c in range(8))),
      'United States, 48 stars (1912-59)')
drawn('venezuela-1930', svg(hstripes('#ffcc00', '#00247d', '#cf142b')
      + ''.join(star(300 + 70 * _c, 230 - 70 * _s, 12, '#ffffff') for _c, _s in
                [(-0.8, 0.1), (-0.6, 0.55), (-0.2, 0.85), (0.2, 0.85), (0.6, 0.55), (0.8, 0.1), (0, 0.98)][:7])),
      'Venezuela with seven stars (the eighth was added in 2006); arms left out')

# --- Asia, Africa, Middle East ---
drawn('manchukuo', svg(rect(0, 0, W, H, '#ffd700') + rect(0, 0, 200, 50, '#e01b1b') + rect(0, 50, 200, 50, '#1f4aa8')
      + rect(0, 100, 200, 50, '#ffffff') + rect(0, 150, 200, 50, '#000000')), 'Manchukuo')
drawn('mongolia-1924', svg(rect(0, 0, W, H, '#c4272f') + f'<circle cx="300" cy="200" r="70" fill="#015197"/>'
      + f'<circle cx="300" cy="200" r="40" fill="#ffd700"/>'), 'Mongolian People\'s Republic 1924-40; the central emblem is simplified')
drawn('tibet', svg(rect(0, 0, W, H, '#c4272f')
      + ''.join(f'<polygon points="300,250 {300 + 700 * c:.0f},{250 - 700 * s:.0f} {300 + 700 * c2:.0f},{250 - 700 * s2:.0f}" fill="#1c3f94"/>'
                for c, s, c2, s2 in [(-1, 0, -0.97, 0.26), (-0.87, 0.5, -0.71, 0.71), (-0.5, 0.87, -0.26, 0.97), (0, 1, 0.26, 0.97), (0.5, 0.87, 0.71, 0.71), (0.87, 0.5, 0.97, 0.26)])
      + f'<polygon points="140,400 300,230 460,400" fill="#ffffff"/>' + f'<circle cx="300" cy="200" r="45" fill="#ffd700"/>'
      + rect(0, 380, W, 20, '#ffd700')), 'Tibet: snow mountain and sun with rays; the snow lions are left out')
drawn('iran-pahlavi', svg(hstripes('#239f40', '#ffffff', '#da0000') + f'<circle cx="300" cy="200" r="42" fill="#d4a017"/>'),
      'Imperial Iran: tricolour with the lion and sun, shown as a simple gold emblem')
drawn('iraq-kingdom', svg(hstripes('#000000', '#ffffff', '#007a3d') + '<polygon points="0,0 150,100 150,300 0,400" fill="#ce1126"/>'
      + star(55, 155, 24, '#ffffff') + star(55, 245, 24, '#ffffff')), 'Kingdom of Iraq 1924-58')
drawn('egypt-kingdom', svg(rect(0, 0, W, H, '#007a3d') + crescent(270, 200, 110, '#ffffff', '#007a3d', dx=0.3)
      + star(330, 140, 24, '#ffffff') + star(355, 200, 24, '#ffffff') + star(330, 260, 24, '#ffffff')), 'Kingdom of Egypt 1922-53')
drawn('ethiopia-tricolour', svg(hstripes('#078930', '#fcdd09', '#da121a')), 'Ethiopian tricolour (the Lion of Judah left out)')
drawn('spanish-morocco', svg(rect(0, 0, W, H, '#c1272d') + rect(0, 0, 200, 133, '#ffffff')
      + '<g fill="none" stroke="#006233" stroke-width="10"><polygon points="100,30 140,100 60,100"/><polygon points="100,110 140,40 60,40"/></g>'),
      'Spanish Protectorate in Morocco: green seal of Solomon in a white canton')
drawn('belgian-congo', svg(rect(0, 0, W, H, '#1f4aa8') + star(300, 200, 90, '#f7d618')), 'Belgian Congo: gold star on blue')
drawn('chinese-soviet', svg(rect(0, 0, W, H, '#cc0000') + '<circle cx="300" cy="200" r="100" fill="none" stroke="#ffd700" stroke-width="10"/>'
      + hammer_sickle(300, 200, 150, '#ffd700', '#cc0000')), 'Chinese Soviet Republic: hammer and sickle over a globe, simplified')
drawn('trucial', svg(rect(0, 0, W, H, '#c8102e') + rect(0, 0, W, 90, '#ffffff') + rect(0, 310, W, 90, '#ffffff')),
      'Trucial States: red band between white (the plain treaty flag)')
drawn('plain-red', svg(rect(0, 0, W, H, '#c8102e')), 'Plain red, as flown by Kuwait, Muscat and Oman in the 1930s')
drawn('yemen-kingdom', svg(rect(0, 0, W, H, '#c8102e') + rect(170, 230, 260, 22, '#ffffff') + rect(150, 222, 30, 38, '#ffffff')
      + ''.join(star(220 + 40 * i, 140 - (12 if i in (1, 3) else 0) - (20 if i == 2 else 0), 16, '#ffffff') for i in range(5))),
      'Mutawakkilite Kingdom of Yemen: white sword and five stars on red, simplified')
drawn('bahrain-1933', svg(rect(0, 0, W, H, '#ce1126') + '<path d="M0,0 H150 L120,40 150,80 120,120 150,160 120,200 150,240 120,280 150,320 120,360 150,400 H0 Z" fill="#ffffff"/>'),
      'Bahrain: red with a white serrated hoist')
drawn('brunei-1906', svg(rect(0, 0, W, H, '#f7e017') + '<polygon points="0,90 0,170 600,330 600,250" fill="#ffffff"/>'
      + '<polygon points="0,170 0,250 600,410 600,330" fill="#000000"/>'), 'Brunei before 1959: diagonal white and black on yellow')
drawn('syria-1932', svg(hstripes('#007a3d', '#ffffff', '#000000') + star(200, 200, 30, '#ce1126') + star(300, 200, 30, '#ce1126') + star(400, 200, 30, '#ce1126')),
      'Syrian Republic under the French Mandate, 1932')
drawn('lebanon-mandate', svg(vstripes('#002395', '#ffffff', '#ed2939') + '<polygon points="300,130 345,250 255,250" fill="#00a651"/>' + rect(292, 250, 16, 30, '#7a4b1c')),
      'Lebanon under the French Mandate: tricolour with the cedar, simplified')
drawn('tuva-1933', svg(rect(0, 0, W, H, '#c8102e') + rect(0, 0, 160, H, '#1f4aa8') + rect(160, 0, 30, H, '#ffd700')),
      'Tuvan People\'s Republic 1933-39, simplified (the text is left out)')
drawn('afghanistan-1931', svg(vstripes('#000000', '#d32011', '#007a36') + '<circle cx="300" cy="200" r="62" fill="none" stroke="#ffffff" stroke-width="9"/>'
      + '<path d="M265,230 v-25 q35,-45 70,0 v25 Z" fill="#ffffff"/>'), 'Kingdom of Afghanistan 1931-73: tricolour with the mosque emblem, simplified')

# Unchanged since 1936: copied from flag-icons (code).
FI = {
    'albania': ('al', 'Kingdom of Albania; the helmet over the eagle is left out'), 'andorra': ('ad', ''), 'austria': ('at', ''),
    'belgium': ('be', ''), 'bulgaria': ('bg', 'civil tricolour'), 'switzerland': ('ch', ''), 'czechoslovakia': ('cz', ''),
    'denmark': ('dk', ''), 'estonia': ('ee', ''), 'finland': ('fi', ''), 'france': ('fr', ''), 'united-kingdom': ('gb', ''),
    'hungary': ('hu', 'civil tricolour'), 'ireland': ('ie', ''), 'iceland': ('is', ''), 'lithuania': ('lt', ''),
    'luxembourg': ('lu', ''), 'latvia': ('lv', ''), 'monaco': ('mc', ''), 'netherlands': ('nl', ''), 'norway': ('no', ''),
    'poland': ('pl', ''), 'portugal': ('pt', ''), 'romania': ('ro', 'civil tricolour'), 'sweden': ('se', ''), 'turkey': ('tr', ''),
    'faroe': ('fo', 'in use since 1919, official from 1940'), 'mexico': ('mx', 'the eagle is today\'s drawing'), 'cuba': ('cu', ''),
    'guatemala': ('gt', ''), 'honduras': ('hn', ''), 'el-salvador': ('sv', ''), 'nicaragua': ('ni', ''), 'costa-rica': ('cr', ''),
    'panama': ('pa', ''), 'haiti': ('ht', ''), 'dominican-republic': ('do', ''), 'brazil': ('br', 'today\'s drawing has more stars'),
    'argentina': ('ar', ''), 'chile': ('cl', ''), 'colombia': ('co', ''), 'peru': ('pe', ''), 'uruguay': ('uy', ''),
    'bolivia': ('bo', ''), 'paraguay': ('py', ''), 'ecuador': ('ec', ''), 'japan': ('jp', ''), 'china-roc': ('tw', 'flag of the Republic of China since 1928'),
    'philippines': ('ph', 'Commonwealth of the Philippines'), 'siam': ('th', ''), 'nepal': ('np', ''), 'saudi-arabia': ('sa', ''),
    'morocco': ('ma', ''), 'tunisia': ('tn', ''), 'australia': ('au', ''), 'new-zealand': ('nz', ''), 'liberia': ('lr', ''),
    'tonga': ('to', ''), 'bhutan': ('bt', 'Bhutan had no fixed national flag in 1936; today\'s is shown'), 'qatar': ('qa', ''),
    'transjordan': ('jo', 'Emirate of Transjordan flag of 1928'),
}

# Country ID -> flag name. Colonies fly their ruler's flag.
BRIT = 'blue-ensign'
COUNTRY = {
    'ALB': 'albania', 'AND': 'andorra', 'AUT': 'austria', 'BEL': 'belgium', 'BGR': 'bulgaria', 'CHE': 'switzerland', 'CSK': 'czechoslovakia',
    'DEU': 'germany-1935', 'DNK': 'denmark', 'ESP': 'spain-republic', 'ESP_R': 'spain-nationalist', 'EST': 'estonia', 'FIN': 'finland',
    'FRA': 'france', 'GBR': 'united-kingdom', 'GRC': 'greece-land', 'HUN': 'hungary', 'IRL': 'ireland', 'ISL': 'iceland', 'ITA': 'italy-kingdom',
    'LIE': 'liechtenstein-1936', 'LTU': 'lithuania', 'LUX': 'luxembourg', 'LVA': 'latvia', 'MCO': 'monaco', 'NLD': 'netherlands', 'NOR': 'norway',
    'POL': 'poland', 'PRT': 'portugal', 'ROU': 'romania', 'SUN': 'soviet-union', 'SWE': 'sweden', 'TUR': 'turkey', 'YUG': 'yugoslavia',
    'XDZ': 'danzig', 'MLT': BRIT, 'GIB': BRIT, 'FRO': 'faroe', 'USA': 'usa-48', 'CAN': 'canada-red-ensign', 'MEX': 'mexico', 'CUB': 'cuba',
    'GTM': 'guatemala', 'HND': 'honduras', 'SLV': 'el-salvador', 'NIC': 'nicaragua', 'CRI': 'costa-rica', 'PAN': 'panama', 'HTI': 'haiti',
    'DOM': 'dominican-republic', 'TTO': BRIT, 'BRA': 'brazil', 'ARG': 'argentina', 'CHL': 'chile', 'COL': 'colombia', 'PER': 'peru',
    'URY': 'uruguay', 'VEN': 'venezuela-1930', 'BOL': 'bolivia', 'PRY': 'paraguay', 'ECU': 'ecuador', 'JPN': 'japan', 'KOR': 'japan',
    'TWN': 'japan', 'XMC': 'manchukuo', 'CHN': 'china-roc', 'MNG': 'mongolia-1924', 'XTB': 'tibet', 'IND': BRIT, 'MMR': BRIT, 'XML': BRIT,
    'XBN': BRIT, 'IDN': 'netherlands', 'XIC': 'france', 'PHL': 'philippines', 'THA': 'siam', 'NPL': 'nepal', 'AFG': 'afghanistan-1931',
    'IRN': 'iran-pahlavi', 'IRQ': 'iraq-kingdom', 'XAR': 'saudi-arabia', 'SAU': 'saudi-arabia', 'BHR': 'bahrain-1933', 'EGY': 'egypt-kingdom',
    'ETH': 'ethiopia-tricolour', 'LBY': 'italy-kingdom', 'DZA': 'france', 'MAR': 'morocco', 'XSM': 'spanish-morocco', 'ZAF': 'south-africa-1928',
    'ZWE': BRIT, 'NGA': BRIT, 'COD': 'belgian-congo', 'MOZ': 'portugal', 'AUS': 'australia', 'SLE': BRIT, 'TUN': 'tunisia', 'XNF': 'united-kingdom',
    'CYP': BRIT, 'NCL': 'france', 'GUY': BRIT, 'SUR': 'netherlands', 'LKA': BRIT, 'HKG': BRIT, 'ZMB': BRIT, 'NAM': 'south-africa-1928',
    'NZL': 'new-zealand', 'XCC': 'chinese-soviet',
    # Present-day map countries that were colonies, mandates or protectorates in 1936.
    'ABW': 'netherlands', 'CUW': 'netherlands', 'AGO': 'portugal', 'CPV': 'portugal', 'GNB': 'portugal', 'STP': 'portugal', 'TLS': 'portugal',
    'ARE': 'trucial', 'ASM': 'usa-48', 'GUM': 'usa-48', 'PRI': 'usa-48', 'VIR': 'usa-48', 'ATF': 'france', 'MAF': 'france', 'SPM': 'france',
    'PYF': 'france', 'WLF': 'france', 'BEN': 'france', 'BFA': 'france', 'CAF': 'france', 'CIV': 'france', 'CMR': 'france', 'COG': 'france',
    'COM': 'france', 'DJI': 'france', 'GAB': 'france', 'GIN': 'france', 'MLI': 'france', 'MRT': 'france', 'NER': 'france', 'SEN': 'france',
    'TCD': 'france', 'TGO': 'france', 'MDG': 'france', 'KHM': 'france', 'LAO': 'france', 'VNM': 'france', 'SYR': 'syria-1932',
    'LBN': 'lebanon-mandate', 'BDI': 'belgium', 'RWA': 'belgium', 'ATG': BRIT, 'BGD': BRIT, 'PAK': BRIT, 'KAS': BRIT, 'BHS': BRIT, 'BLZ': BRIT,
    'BRB': BRIT, 'BWA': BRIT, 'CYM': BRIT, 'DMA': BRIT, 'FJI': BRIT, 'FLK': BRIT, 'GHA': BRIT, 'GMB': BRIT, 'GRD': BRIT, 'JAM': BRIT,
    'KEN': BRIT, 'KNA': BRIT, 'LCA': BRIT, 'LSO': BRIT, 'MUS': BRIT, 'MWI': BRIT, 'MYS': BRIT, 'SGP': BRIT, 'SHN': BRIT, 'SLB': BRIT,
    'SOL': BRIT, 'SWZ': BRIT, 'SYC': BRIT, 'TCA': BRIT, 'TZA': BRIT, 'UGA': BRIT, 'VCT': BRIT, 'KIR': BRIT, 'VUT': BRIT, 'SGS': BRIT,
    'IOA': BRIT, 'ESB': BRIT, 'ISR': BRIT, 'PSX': BRIT, 'SDN': 'united-kingdom', 'SDS': 'united-kingdom', 'GGY': 'united-kingdom',
    'JEY': 'united-kingdom', 'IMN': 'united-kingdom', 'PNG': 'australia', 'HMD': 'australia', 'COK': 'new-zealand', 'NIU': 'new-zealand',
    'WSM': 'new-zealand', 'FSM': 'japan', 'MNP': 'japan', 'PLW': 'japan', 'PRK': 'japan', 'ERI': 'italy-kingdom', 'SOM': 'italy-kingdom',
    'GNQ': 'spain-republic', 'SAH': 'spain-republic', 'GRL': 'denmark', 'KAB': 'soviet-union', 'TAN': 'tuva-1933', 'BRN': 'brunei-1906',
    'BTN': 'bhutan', 'TON': 'tonga', 'KWT': 'plain-red', 'OMN': 'plain-red', 'QAT': 'qatar', 'YEM': 'yemen-kingdom', 'LBR': 'liberia',
    'JOR': 'transjordan',
}


def main():
    if len(sys.argv) != 2:
        sys.exit(__doc__)
    fi_dir = os.path.join(sys.argv[1], 'flags', '4x3') if os.path.isdir(os.path.join(sys.argv[1], 'flags')) else sys.argv[1]
    os.makedirs(OUT, exist_ok=True)
    used = sorted(set(COUNTRY.values()))
    for name in used:
        if name in DRAWN:
            text = DRAWN[name]
        elif name in FI:
            raw = open(os.path.join(fi_dir, FI[name][0] + '.svg'), encoding='utf8').read()
            # Fill the game's 3:2 box; keep ids unique if two flags are ever on one page as inline SVG.
            text = raw.replace('<svg ', '<svg preserveAspectRatio="xMidYMid slice" ', 1)
            text = re.sub(r'id="flag-icons-[a-z-]+"', '', text)
        else:
            sys.exit(f'no drawing for {name}')
        open(os.path.join(OUT, name + '.svg'), 'w', encoding='utf8').write(text)
    lines = ['# Flags (1936)', '', 'Real flags as flown in 1936. Made by `tools/art/flags.py`.', '',
             'Flags marked flag-icons are from https://github.com/lipis/flag-icons (MIT licence, (c) 2013 Panayiotis Lipiridis);',
             'the rest are drawn by that tool from the flags\' official descriptions. National flags themselves are public designs.', '',
             '| File | Source | Note |', '| --- | --- | --- |']
    for name in used:
        src = f'flag-icons `{FI[name][0]}`' if name in FI and name not in DRAWN else 'drawn'
        note = NOTES.get(name) or (FI[name][1] if name in FI else '')
        lines.append(f'| {name}.svg | {src} | {note} |')
    lines += ['', 'Colonies, protectorates and mandates fly their ruler\'s flag; British colonies the Blue Ensign.']
    open(os.path.join(OUT, 'SOURCES.md'), 'w', encoding='utf8').write('\n'.join(lines) + '\n')
    ts = ['// Made by tools/art/flags.py. Each country\'s 1936 flag (public/flags/<file>.svg). Do not edit by hand.',
          'export const FLAG_FILES: Record<string, string> = {']
    ts += [f"  {k}: '{v}'," for k, v in sorted(COUNTRY.items())]
    ts.append('};')
    open(os.path.join(ROOT, 'src', 'ui', 'flags1936.ts'), 'w', encoding='utf8').write('\n'.join(ts) + '\n')
    print(f'{len(used)} flags for {len(COUNTRY)} countries')


if __name__ == '__main__':
    main()
