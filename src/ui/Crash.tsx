import { Component, useState, type ErrorInfo, type ReactNode } from 'react';
import { bootDone, bootFail } from './boot';
import { bt } from './lang/boot.en';
import { rescue } from './rescue';

const messageOf = (error: unknown) => (error instanceof Error ? error.message : String(error));

/** Shown in place of the game when it cannot be drawn: save the game or download it, then reload. */
function CrashScreen({ reason }: { reason: string }) {
  const [problem, setProblem] = useState('');
  const [busy, setBusy] = useState(false);
  const playing = rescue()?.playing() ?? false;
  const save = () => {
    if (busy) return;
    setBusy(true);
    const failed = () => { setBusy(false); setProblem(bt('crash.saveFailed')); };
    Promise.resolve().then(() => rescue()!.save(bt('crash.saveName'))).then((ok) => { if (ok) location.reload(); else failed(); }, failed);
  };
  const download = () => {
    try {
      const url = URL.createObjectURL(new Blob([rescue()!.file()], { type: 'application/json' }));
      const link = document.createElement('a');
      link.href = url;
      link.download = 'frontwar-rescued.json';
      link.click();
      setTimeout(() => URL.revokeObjectURL(url), 10_000);
    } catch {
      setProblem(bt('crash.downloadFailed'));
    }
  };
  return (
    <div className="crash" role="alertdialog" aria-label={bt('crash.title')} data-testid="crash">
      <section className="panel">
        <h1>{bt('crash.title')}</h1>
        <p>{bt(playing ? 'crash.text' : 'crash.noGame')}</p>
        {problem !== '' && <p className="bad" role="alert">{problem}</p>}
        <div className="build">
          {playing && <button className="primary" autoFocus aria-busy={busy} onClick={save} data-testid="crash-save">{bt('crash.save')}</button>}
          {playing && <button onClick={download} data-testid="crash-download">{bt('crash.download')}</button>}
          <button onClick={() => location.reload()} data-testid="crash-reload">{bt(playing ? 'crash.reload' : 'crash.reloadPlain')}</button>
        </div>
        <details><summary>{bt('boot.detail')}</summary><code>{reason}</code></details>
      </section>
    </div>
  );
}

/** Around the whole game: an error while drawing it shows the crash screen instead of a blank page. */
export class GameBoundary extends Component<{ children: ReactNode }, { reason: string | null }> {
  override state = { reason: null as string | null };
  static getDerivedStateFromError(error: unknown) { return { reason: messageOf(error) }; }
  override componentDidCatch(error: unknown, info: ErrorInfo) {
    console.error('The interface broke off:', error, info.componentStack);
    // Before a game is under way there is nothing to save: the loading screen says what happened.
    if (rescue()?.playing()) bootDone();
    else bootFail('crash', messageOf(error));
  }
  override render() {
    return this.state.reason === null ? this.props.children : <CrashScreen reason={this.state.reason} />;
  }
}

/**
 * Around one screen: an error in it leaves the map, the clock and every other screen working.
 * `name` is what is shown inside: another screen gets a fresh start. `quiet` shows nothing in its place.
 */
export class ScreenBoundary extends Component<{ children: ReactNode; name: string; head?: ReactNode; quiet?: boolean }, { reason: string | null; name: string }> {
  override state = { reason: null as string | null, name: this.props.name };
  static getDerivedStateFromError(error: unknown) { return { reason: messageOf(error) }; }
  static getDerivedStateFromProps(props: { name: string }, state: { reason: string | null; name: string }) {
    return props.name === state.name ? null : { reason: null, name: props.name };
  }
  override componentDidCatch(error: unknown, info: ErrorInfo) {
    console.error(`The ${this.props.name} screen broke off:`, error, info.componentStack);
  }
  override render() {
    if (this.state.reason === null) return this.props.children;
    if (this.props.quiet) return null;
    return (
      <>
        {this.props.head}
        <section className="panel" role="alert" data-testid="screen-broken">
          <p><strong>{bt('crash.screen')}</strong></p>
          <p>{bt('crash.screenWhy')}</p>
          <button onClick={() => this.setState({ reason: null })}>{bt('crash.retry')}</button>
          <details><summary>{bt('boot.detail')}</summary><code>{this.state.reason}</code></details>
        </section>
      </>
    );
  }
}
