import { defineConfig } from 'vitest/config';
import react from '@vitejs/plugin-react';
import { bootText } from './src/ui/lang/boot.en';

/** Writes the loading screen's words into index.html: it is on the page before the game's own code can say anything. */
export function bootWords(html: string): string {
  return html.replace(/\{\{([\w.]+)\}\}/g, (_, key: string) => {
    const words = bootText[key];
    if (words === undefined) throw new Error(`index.html asks for the text ${key}, which src/ui/lang/boot.en.ts does not have`);
    return words.replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/"/g, '&quot;');
  });
}

export default defineConfig({
  base: './',
  plugins: [react(), { name: 'frontwar-boot-words', transformIndexHtml: { order: 'pre', handler: bootWords } }],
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
            { name: 'simulation', test: /[\\/]src[\\/](sim|net|game)[\\/]/, priority: 2 },
            { name: 'words', test: /[\\/]src[\\/]ui[\\/]lang[\\/]/, priority: 1 },
          ],
        },
      },
    },
  },
  test: { include: ['tests/**/*.test.ts'] },
});
