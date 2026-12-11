# Art scripts

The game's own art, made in code so it can be redrawn in one go when the style changes.
The brief they follow (style, palette, file names) is the art brief linked from the design doc.

- `textures.py` map textures (tileable): `python3 textures.py <folder>` (numpy, Pillow)
- `icons.py` building and resource icons, from hand-written SVG (numpy, Pillow, cairosvg)
- `equipment.py` equipment pictures, low-poly models built in Blender (`equipment_lib.py` sets camera, light, outline; `equipment_models.py` has one function per item):
  `blender -b --factory-startup --python equipment.py -- --out <folder> --device auto --quality final`
  (`--device auto` uses a graphics card when there is one; also runs as `python3 equipment.py` with the `bpy` module)
- `events.py` event pictures and `title.py` the title screen: scenes built in Blender, finished as 1930s press photos in numpy (`events_lib.py` shared). Same flags as equipment (`--out`, `--device auto`, `--quality final`, `--only war,peace`). The title's table map is `europe_map.png`, baked from the game's own map by `bake_map.py`.
- `portraits.py` leader and general portraits from the archive photos in `data/portraits/` (see its README).
