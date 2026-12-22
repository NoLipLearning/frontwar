import { useEffect, useState, type ComponentType } from 'react';
import { bt } from './lang/boot.en';

const waiting: (() => Promise<void>)[] = [];

/**
 * A screen whose code is not needed to start the game. It is fetched in the background once the game is on
 * the screen (`fetchScreens`), or at once if it is opened before that; after that it draws straight away.
 */
export function lazyScreen<P extends object>(load: () => Promise<ComponentType<P>>): ComponentType<P> {
  let screen: ComponentType<P> | null = null;
  let going: Promise<void> | null = null;
  const start = () => (going ??= load().then((found) => { screen = found; }, (error: unknown) => { going = null; throw error; }));
  waiting.push(start);
  return function LazyScreen(props: P) {
    const [attempt, setAttempt] = useState(0);
    const [failed, setFailed] = useState(false);
    const [, arrived] = useState(false);
    useEffect(() => {
      if (screen) return;
      let gone = false;
      setFailed(false);
      start().then(() => { if (!gone) arrived(true); }, () => { if (!gone) setFailed(true); });
      return () => { gone = true; };
    }, [attempt]);
    const Screen = screen;
    if (Screen) return <Screen {...props} />;
    if (!failed) return <section className="panel" role="status"><p className="muted">{bt('screen.loading')}</p></section>;
    return (
      <section className="panel" role="alert" data-testid="screen-missing">
        <p>{bt('screen.failed')}</p>
        <button onClick={() => setAttempt((n) => n + 1)}>{bt('crash.retry')}</button>
      </section>
    );
  };
}

/** Fetches every such screen, one after another, while the game has nothing better to do. */
export async function fetchScreens(): Promise<void> {
  for (const start of waiting) {
    await new Promise<void>((resolve) => { if (typeof requestIdleCallback === 'function') requestIdleCallback(() => resolve(), { timeout: 2000 }); else setTimeout(resolve, 100); });
    // One that fails now is asked for again when the player opens it.
    await start().catch(() => undefined);
  }
}
