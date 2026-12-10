# Art scripts

The game's own art, made in code so it can be redrawn in one go when the style changes.
The brief they follow (style, palette, file names) is the art brief linked from the design doc.

- `textures.py` map textures (tileable): `python3 textures.py --out <folder>` (numpy, Pillow)
- `icons.py` building and resource icons, from hand-written SVG (numpy, Pillow, cairosvg)
- `equipment.py` equipment pictures, low-poly models built in Blender (`equipment_lib.py` sets camera, light, outline; `equipment_models.py` has one function per item):
  `blender -b --factory-startup --python equipment.py -- --out <folder> --device auto --quality final`
  (`--device auto` uses a graphics card when there is one; also runs as `python3 equipment.py` with the `bpy` module)
