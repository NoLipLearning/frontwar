// Runs one of the TypeScript tools in this folder from the command line, with the same
// module loading the game and its tests use (Vite), so a tool can import the simulation and
// the rule files directly. Usage: node tools/run-ts.mjs tools/observe.ts [options]
import { createServer } from 'vite';

const [entry, ...args] = process.argv.slice(2);
if (!entry) {
  console.error('Usage: node tools/run-ts.mjs <tool.ts> [options]');
  process.exit(2);
}
const server = await createServer({
  configFile: false,
  logLevel: 'error',
  appType: 'custom',
  server: { middlewareMode: true, hmr: false, ws: false, watch: null },
  optimizeDeps: { noDiscovery: true, include: [] },
});
let code = 0;
try {
  const tool = await server.ssrLoadModule(`/${entry}`);
  code = (await tool.main(args)) ?? 0;
} catch (error) {
  // Point the stack at the TypeScript lines, not Vite's rewritten ones.
  if (error instanceof Error) server.ssrFixStacktrace(error);
  console.error(error);
  code = 1;
} finally {
  await server.close();
}
process.exit(code);
