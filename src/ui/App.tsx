import { useEffect, useState } from 'react';
import { MILLI, dateFromHour, formatDate, sortedIds } from '../sim';
import { SPEED_HOURS_PER_SECOND, useGame } from './useGame';

export function App() {
  const game = useGame();
  const [notice, setNotice] = useState('');

  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if (e.code === 'Space') {
        e.preventDefault();
        game.setSpeed(game.speed === 0 ? 3 : 0);
      } else if (/^Digit[1-5]$/.test(e.code)) {
        game.setSpeed(Number(e.code.slice(5)));
      }
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [game]);

  const flash = (text: string) => {
    setNotice(text);
    setTimeout(() => setNotice(''), 2500);
  };

  return (
    <div className="app">
      <header className="topbar">
        <div className="brand">FRONTWAR</div>
        <div className="date" data-testid="date">{formatDate(dateFromHour(game.state.hour))}</div>
        <div className="speed" role="group" aria-label="Game speed">
          <button className={game.speed === 0 ? 'active' : ''} onClick={() => game.setSpeed(0)} title="Pause (Space)">
            Pause
          </button>
          {SPEED_HOURS_PER_SECOND.slice(1).map((_, i) => (
            <button
              key={i + 1}
              className={game.speed === i + 1 ? 'active' : ''}
              onClick={() => game.setSpeed(i + 1)}
              title={`Speed ${i + 1} (key ${i + 1})`}
            >
              {i + 1}
            </button>
          ))}
        </div>
        <div className="actions">
          <button onClick={() => { game.save(); flash('Game saved'); }}>Save</button>
          <button onClick={() => flash(game.load() ? 'Game loaded' : 'No save found')}>Load</button>
          <button onClick={() => { game.restart(); flash('New game started'); }}>New game</button>
        </div>
      </header>

      <main className="content">
        <section className="panel">
          <h1>Milestone 0: foundations</h1>
          <p>
            The map arrives in milestone 1. This screen shows the foundations working: the game clock, daily rules,
            commands, saving and loading, and the state fingerprint that will keep multiplayer in sync.
          </p>
          <table>
            <thead>
              <tr>
                <th>Country</th>
                <th className="num">Mandate</th>
                <th></th>
              </tr>
            </thead>
            <tbody>
              {sortedIds(game.state.countries).map((id) => {
                const country = game.state.countries[id]!;
                return (
                  <tr key={id}>
                    <td>{country.name}</td>
                    <td className="num">{(country.mandateMilli / MILLI).toFixed(1)}</td>
                    <td>
                      <button
                        disabled={country.mandateMilli < 10 * MILLI}
                        onClick={() =>
                          game.issue({ type: 'country.spendMandate', country: id, amountMilli: 10 * MILLI, reason: 'Test spend' })
                        }
                      >
                        Spend 10
                      </button>
                    </td>
                  </tr>
                );
              })}
            </tbody>
          </table>
          <p className="fingerprint">
            State fingerprint: <code data-testid="fingerprint">{game.fingerprint}</code>
          </p>
          <p className="hint">Space pauses and resumes. Keys 1 to 5 set the speed.</p>
        </section>
      </main>
      {notice && <div className="notice" role="status">{notice}</div>}
    </div>
  );
}
