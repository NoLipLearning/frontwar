import { defineConfig } from 'vitest/config';
import react from '@vitejs/plugin-react';
import { bootText } from './src/ui/lang/boot.en.ts';

/** Writes the loading screen's words into index.html: it is on the page before the game's own code can say anything. */
export function bootWords(html: string): string {
  return html.replace(/\{\{([\w.]+)\}\}/g, (_, key: string) => {
    const words = bootText[key];
    if (words === undefined) throw new Error(`index.html asks for the text ${key}, which src/ui/lang/boot.en.ts does not have`);
    return words.replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/"/g, '&quot;');
  });
}

/**
 * A style sheet in the head keeps the page blank until it has arrived. The loading screen carries its own look,
 * so the game's style sheet goes below it: still asked for at once, but no longer in the way of the first paint.
 */
export function stylesBelowBoot(html: string): string {
  const sheets = html.match(/<link rel="stylesheet"[^>]*>/g) ?? [];
  if (sheets.length === 0 || !html.includes('<div id="root">')) return html;
  for (const sheet of sheets) html = html.replace(sheet, sheet.replace('rel="stylesheet"', 'rel="preload" as="style"'));
  return html.replace('<div id="root">', () => `${sheets.join('\n    ')}\n    <div id="root">`);
}

export default defineConfig({
  base: './',
  plugins: [react(), { name: 'frontwar-boot-words', transformIndexHtml: { order: 'pre', handler: bootWords } }, { name: 'frontwar-styles-below', apply: 'build', transformIndexHtml: { order: 'post', handler: stylesBelowBoot } }],
  // In development the game runs on Vite's server; multiplayer messages go on to the relay (npm run server).
  server: { proxy: { '/net': { target: 'ws://localhost:8080', ws: true } } },
  build: {
    chunkSizeWarningLimit: 700,
    rolldownOptions: {
      output: {
        // The parts of the game that change at different times are separate files: they arrive side by side, and
        // after an update a returning player fetches again only what changed.
        codeSplitting: {
          groups: [
            { name: 'react', test: /node_modules[\\/](react|react-dom|scheduler)[\\/]/, priority: 4 },
            { name: 'rules', test: /[\\/]data[\\/](rules|ai|agendas)[\\/]/, priority: 3 },
            { name: 'simulation', test: /[\\/]src[\\/](sim|net|game|engine)[\\/]/, priority: 2 },
            { name: 'words', test: /[\\/]src[\\/]ui[\\/]lang[\\/]/, priority: 1 },
          ],
        },
      },
    },
  },
  // The thread the game runs on (src/engine/worker.ts).
  worker: { format: 'es' },
  // Many tests play the whole world for weeks: 3 to 5 seconds normally, twice that on a busy GitHub machine.
  // Tests that guard speed set limits of their own.
  test: { include: ['tests/**/*.test.ts'], testTimeout: 30_000 },
});
