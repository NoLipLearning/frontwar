/**
 * The title face: Oswald (SIL Open Font License, public/fonts/oswald/OFL.txt), a condensed grotesque in the
 * manner of 1930s posters. It names countries on the map and titles panels and sections. Loaded through
 * FontFace from the public folder so it works under any base path (GitHub Pages serves the game under
 * /frontwar/). Until it arrives the browser's own sans-serif stands in.
 */
const WEIGHTS: [string, string][] = [['500', 'latin-500'], ['600', 'latin-600'], ['700', 'latin-700'], ['600', 'latin-ext-600']];

/** Resolves once the title face can be drawn on a canvas (or straight away where fonts cannot load). */
export const titleFontReady: Promise<void> = (async () => {
  if (typeof document === 'undefined' || typeof FontFace === 'undefined') return;
  const folder = new URL(`${import.meta.env.BASE_URL}fonts/oswald/`, document.baseURI).href;
  await Promise.all(WEIGHTS.map(async ([weight, file]) => {
    try {
      const face = new FontFace('Oswald', `url(${folder}oswald-${file}-normal.woff2) format('woff2')`, { weight, style: 'normal', display: 'swap' });
      document.fonts.add(await face.load());
    } catch {
      // No font: the fallback sans-serif in --font-title is used instead.
    }
  }));
})();
