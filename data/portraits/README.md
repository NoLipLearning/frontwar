# Leader and general portraits

Real 1936 leaders and generals, from photographs whose licence allows use in a game
(public domain, CC0, CC BY, CC BY-SA). Never AI-made likenesses of real people.

- `people.csv` who needs a portrait (from `data/history/politics_1936.csv` and `commanders_1936.csv`).
- `sources.csv` for each portrait: the photo it comes from, its licence, author and year. Every
  portrait in the game must have a row here; CC BY and CC BY-SA photos are credited in the game's credits.
- `raw/` the source photos, at most 800 px on the long side.
- `tools/art/portraits.py` turns them into the game's portraits: the same head-and-shoulders crop,
  tone and frame for everyone.

Photos with a swastika in view are marked in `sources.csv` (`notes`) so a German store build can
use a variant.
