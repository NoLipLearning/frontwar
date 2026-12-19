# Makes AppIcon.icns (Mac) and AppIcon.ico (Windows) for the Tuning Lab from one of the game's medals.
import sys
from PIL import Image, ImageDraw
src, out = sys.argv[1], sys.argv[2]
S = 1024
bg = Image.new('RGBA', (S, S), (0, 0, 0, 0))
d = ImageDraw.Draw(bg)
d.rounded_rectangle((40, 40, S - 40, S - 40), radius=200, fill=(30, 34, 40, 255), outline=(201, 162, 74, 255), width=24)
m = Image.open(src).convert('RGBA')
m.thumbnail((700, 700))
bg.alpha_composite(m, ((S - m.width) // 2, (S - m.height) // 2))
bg.save(out + '.icns')
bg.save(out + '.ico', sizes=[(256, 256), (64, 64), (32, 32), (16, 16)])
