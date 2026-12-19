// One game of the Tuning Lab, in its own worker thread (started by server.mjs, never by hand).
// A game changes the shared rule books, so every game gets a fresh thread: the thread loads the
// engine, plays the one game it was given, posts the result and is ended.
import { parentPort, workerData } from 'node:worker_threads';
import { pathToFileURL } from 'node:url';

const { engine, plan, game, worldsDir } = workerData;
const t0 = performance.now();
try {
  const E = await import(pathToFileURL(engine).href);
  const loaded = performance.now();
  const played = E.playGame(plan, game, worldsDir);
  parentPort.postMessage({ ok: true, played, loadSeconds: (loaded - t0) / 1000 });
} catch (error) {
  parentPort.postMessage({ ok: false, error: String((error && error.stack) || error) });
}
