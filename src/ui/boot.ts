/**
 * The game's side of the loading screen in index.html, which is on the page from the first moment and
 * stays until the world map is drawn. It also shows why the game cannot start, with a button to try again.
 * Outside the page (tests) every call does nothing.
 */
export type BootStep = 'code' | 'scenario' | 'world' | 'map';
/** Why the game cannot start: the texts are `boot.fail.<why>`. */
export type BootFailure = 'file' | 'webgl' | 'old' | 'map' | 'crash';

interface Boot {
  /** Files the page asked for before the game's code arrived, by path. */
  files: Record<string, Promise<Response>>;
  readonly failed: boolean;
  step(id: string, share: number, next: number): void;
  tip(text: string): void;
  done(): void;
  fail(why: string, detail?: string): void;
}

const page = (): Boot | undefined => (typeof window === 'undefined' ? undefined : (window as unknown as { frontwarBoot?: Boot }).frontwarBoot);

/** How far the bar stands when each step begins, and how far it may creep before the next. */
const SHARES: Record<BootStep, [number, number]> = { code: [0.45, 0.55], scenario: [0.55, 0.75], world: [0.75, 0.85], map: [0.85, 0.98] };

/** The answer to a file the page has already asked for, once: whoever takes it reads it. */
export function bootFile(path: string): Promise<Response> | undefined {
  const files = page()?.files;
  const answer = files?.[path];
  if (files) delete files[path];
  return answer;
}

export const bootFailed = () => page()?.failed ?? false;
export const bootStep = (step: BootStep) => page()?.step(step, ...SHARES[step]);
export const bootTip = (text: string) => page()?.tip(text);
export const bootDone = () => page()?.done();
export const bootFail = (why: BootFailure, detail = '') => page()?.fail(why, detail);
