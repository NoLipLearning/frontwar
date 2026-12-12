# FrontWar art and music for Claude

This folder is a staged delivery. Nothing here changes the live game. Fetch branch `codex/frontwar-assets-20261212` in NoLipLearning/frontwar and use `handoff/frontwar-assets/` as the source for integration.

- **Graphics** · 278 WebPs under `public/`. Original PNGs and labeled contact sheets are in the ten archives in `batches/`. The PNG file hashes are in `manifest.json`. See `FrontWar-map-labels.png` for the four typography options.
- **Music** · 12 MP3s in `public/audio/music/`. The staged tracks.json uses the game's tracks array and licence key. The current player plays files in order. Mood tags are provided for future routing. The two-minute sampler is separate. MIDI, source, measurements and provenance are under `frontwar-audio/`. WAV masters stay outside Git.
- **Integration** · Start from the current game branch. Compare existing assets before copying, append credits to the existing SOURCES.txt, and preserve prior music entries. Check the skin importer and expected PNG paths before using WebP for the UI. The original PNG controls are in the two UI archives and the toolbar archive. Check the 22 new controls against the UI spec.
- **Review** · Wire the new equipment, formations, icons, badges, events, portraits and medals to their screens. Extend art coverage tests, run the repository checks and preview the skin and music in a browser. This delivery has passed file checks only.
