# FrontWar soundtrack: "The Atlas Room"

Twelve pieces made for FrontWar in December 2026 with ChatGPT. The scores were written by code
(`source/compose.py`) and performed by a synthesiser written in code (`source/players.cpp`,
`source/render.py`): no outside recordings, samples, instrument libraries or existing scores were
used. See `provenance.txt` for the full statement. These are AI-assisted works, not a legal
clearance: keep the service terms of the tool that made them.

| File | Title | Mood |
|---|---|---|
| menu-theme | The Atlas Room | menu |
| peace-1 | Shutters at First Light | peace |
| peace-2 | The Mill and the Orchard | peace |
| peace-3 | Dancing after Closing | peace |
| tension-1 | A Lamp Left Burning | tension |
| tension-2 | Unopened Telegrams | tension |
| tension-3 | Lowering Sky | tension |
| war-1 | Orders before Daybreak | war |
| war-2 | Across the Shale | war |
| war-3 | Frost on the Rails | war |
| war-4 | Names in the Margin | war |
| peace-conference | The Last Signature | end |

The game plays the MP3s in `public/audio/music/` (160 kbps, about -18 LUFS, listed with their mood
and licence in `tracks.json`) and chooses by the mood of the game (`src/ui/audio/playlist.ts`).
`measurements.csv` has the loudness of each file, `SHA256SUMS` their checksums, `midi/` the scores
for anyone who wants to perform them with other instruments. The WAV masters are kept outside Git.

To rebuild: copy `source/` into a scratch folder beside this one, then run `python3 compose.py`,
`c++ -std=c++17 -O3 -ffast-math players.cpp -o players`, `python3 render.py`, `python3 verify.py`
(needs Python 3, a C++17 compiler and FFmpeg with libmp3lame and ebur128).
