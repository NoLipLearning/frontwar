import { fill, localise } from './language.ts';

/**
 * The words of the loading screen, the screens shown when the game cannot load, and the one shown when it
 * breaks off. The loading screen is on the page before any of the game's code has arrived, so
 * vite.config.ts writes these words into index.html (`{{boot.<key>}}`) when the game is built.
 */
export const bootText: Record<string, string> = {
  'boot.title': 'FRONTWAR',
  'boot.description': 'FrontWar: lead any nation of 1936 through peace, crisis and world war on the real map of the world. A real-time grand strategy game with pause, played in the browser.',
  'boot.start': 'Opening the game...',
  'boot.code': 'Reading the 1936 records...',
  'boot.scenario': 'Fetching the maps...',
  'boot.world': 'Fetching the maps...',
  'boot.map': 'Drawing the map of the world...',
  'boot.slow': 'This is taking longer than usual. On a slow connection it can need a minute or two; the game carries on loading.',
  'boot.failed': 'The game could not start',
  'boot.fail.file': 'A file the game needs did not arrive. Check your connection and try again.',
  'boot.fail.webgl': 'The map needs WebGL 2, which this browser does not offer or has switched off. Try an up-to-date Chrome, Edge, Firefox or Safari, and check that hardware acceleration is on in its settings.',
  'boot.fail.old': 'This browser is too old for the game. Try an up-to-date Chrome, Edge, Firefox or Safari.',
  'boot.fail.map': 'The map of the world could not be drawn.',
  'boot.fail.crash': 'Something went wrong while the game was opening. If a mod is on, it may not fit this version.',
  'boot.offline': 'Still no connection to the game. Check your internet connection, then try again.',
  'boot.retry': 'Try again',
  'boot.detail': 'Details',
  'boot.noscript': 'FrontWar needs JavaScript. Switch it on for this page, then reload.',

  'crash.title': 'The game has stopped',
  'crash.text': 'Something went wrong and the screen could not be drawn. Your game is still here: save it, then reload and carry on.',
  'crash.save': 'Save and reload',
  'crash.saveName': 'Rescued game',
  'crash.saveFailed': 'The game could not be saved in this browser. Download it instead: the start screen can open the file.',
  'crash.download': 'Download the game',
  'crash.downloadFailed': 'The game could not be written to a file. Your last autosave is on the start screen after a reload.',
  'crash.reload': 'Reload without saving',
  'crash.reloadPlain': 'Reload',
  'crash.noGame': 'Something went wrong and the screen could not be drawn. Reload to start again.',
  'crash.screen': 'This screen could not be shown.',
  'crash.screenWhy': 'The rest of the game is not affected. Try again, or close it and carry on.',
  'crash.retry': 'Try again',
  'screen.loading': 'Opening...',
  'screen.failed': 'This screen did not arrive. Check your connection and try again. If the game has been updated since you opened it, save and reload.',
};

export function bt(key: string, values: Record<string, string | number> = {}): string {
  return fill(localise(key, bootText[key] ?? key), values);
}
