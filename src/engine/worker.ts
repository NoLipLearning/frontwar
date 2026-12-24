/** The background thread: nothing but the host and its two pipes. The rule books come from the page, so mods apply here too. */
import { EngineHost } from './host';
import type { FromHost, ToHost } from './protocol';

const scope = self as unknown as { postMessage(message: FromHost): void; onmessage: ((event: { data: ToHost }) => void) | null };
const host = new EngineHost((message) => scope.postMessage(message));
scope.onmessage = (event) => host.receive(event.data);
scope.postMessage({ type: 'hello' });
