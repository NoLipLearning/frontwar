import { useEffect, useState } from 'react';
import { MILLI, TERRAINS, dateFromHour, formatDate, sortedIds } from '../sim';
import { t } from './lang/en';
import { MapCanvas } from './map/MapCanvas';
import type { LoadedWorld } from './map/loadWorld';
import { TERRAIN_COLOURS, type MapMode } from './map/renderer';
import { SPEED_HOURS_PER_SECOND, useGame } from './useGame';

const MODES: MapMode[] = ['political', 'terrain', 'states', 'provinces'];

export function App() {
  const game = useGame();
  const [notice, setNotice] = useState('');
  const [mode, setMode] = useState<MapMode>('political');
  const [selected, setSelected] = useState(0);
  const [loaded, setLoaded] = useState<LoadedWorld | null>(null);

  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if (e.code === 'Space') {
        e.preventDefault();
        game.setSpeed(game.speed === 0 ? 3 : 0);
      } else if (/^Digit[1-5]$/.test(e.code)) {
        game.setSpeed(Number(e.code.slice(5)));
      } else if (e.code === 'Escape') {
        setSelected(0);
      }
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [game]);

  const flash = (text: string) => {
    setNotice(text);
    setTimeout(() => setNotice(''), 2500);
  };

  const province = loaded && selected > 0 ? loaded.world.provinces[selected - 1] : undefined;
  const state = province && loaded ? loaded.world.states[loaded.stateIndexOf[province.id]!] : undefined;
  const country = province && loaded ? loaded.world.countries[loaded.countryIndexOf[province.id]!] : undefined;

  return (
    <div className="app">
      <header className="topbar">
        <div className="brand">FRONTWAR</div>
        <div className="date" data-testid="date">{formatDate(dateFromHour(game.state.hour))}</div>
        <div className="speed" role="group" aria-label="Game speed">
          <button className={game.speed === 0 ? 'active' : ''} onClick={() => game.setSpeed(0)} title={t('app.pauseHint')}>
            {t('app.pause')}
          </button>
          {SPEED_HOURS_PER_SECOND.slice(1).map((_, i) => (
            <button
              key={i + 1}
              className={game.speed === i + 1 ? 'active' : ''}
              onClick={() => game.setSpeed(i + 1)}
              title={t('app.speedHint', { n: i + 1 })}
            >
              {i + 1}
            </button>
          ))}
        </div>
        <div className="modes" role="group" aria-label={t('map.mode')}>
          {MODES.map((m) => (
            <button key={m} className={mode === m ? 'active' : ''} onClick={() => setMode(m)}>
              {t(`map.mode.${m}`)}
            </button>
          ))}
        </div>
        <div className="actions">
          <button onClick={() => { game.save(); flash(t('app.saved')); }}>{t('app.save')}</button>
          <button onClick={() => flash(game.load() ? t('app.loaded') : t('app.noSave'))}>{t('app.load')}</button>
          <button onClick={() => { game.restart(); flash(t('app.restarted')); }}>{t('app.newGame')}</button>
        </div>
      </header>

      <main className="content">
        <MapCanvas mode={mode} selected={selected} onSelect={setSelected} onLoaded={setLoaded} />

        {mode === 'terrain' && (
          <div className="legend panel">
            {TERRAINS.map((terrain) => (
              <div key={terrain} className="legend-row">
                <span className="legend-swatch" style={{ background: `rgb(${TERRAIN_COLOURS[terrain].join(',')})` }} />
                {t(`terrain.${terrain}`)}
              </div>
            ))}
          </div>
        )}

        <aside className="side">
          <section className="panel" data-testid="province-panel">
            {province && state && country ? (
              <>
                <div className="swatch" style={{ background: `rgb(${country.colour.join(',')})` }} />
                <h1>{state.name}</h1>
                <p className="sub">{t('province.title', { id: province.id })}</p>
                <dl>
                  <dt>{t('province.country')}</dt>
                  <dd data-testid="province-country">{country.name}</dd>
                  <dt>{t('province.state')}</dt>
                  <dd>{state.name} <span className="muted">({state.id})</span></dd>
                  <dt>{t('province.stateSize')}</dt>
                  <dd>{t('province.stateProvinces', { n: state.provinces.length })}</dd>
                  <dt>{t('province.terrain')}</dt>
                  <dd data-testid="province-terrain">{t(`terrain.${province.terrain}`)}</dd>
                  <dt>{t('province.coast')}</dt>
                  <dd>{province.coastal ? t('province.coastal') : t('province.inland')}</dd>
                  <dt>{t('province.neighbours')}</dt>
                  <dd>{t('province.neighbourCount', { n: province.neighbours.length })}</dd>
                </dl>
              </>
            ) : (
              <>
                <p>{t('province.none')}</p>
                <p className="hint">{t('map.hint')}</p>
                <p className="hint">{t('map.placeholderBorders')}</p>
              </>
            )}
          </section>

          <details className="panel debug">
            <summary>{t('debug.title')}</summary>
            <table>
              <thead>
                <tr>
                  <th>{t('debug.country')}</th>
                  <th className="num">{t('debug.mandate')}</th>
                  <th></th>
                </tr>
              </thead>
              <tbody>
                {sortedIds(game.state.countries).map((id) => {
                  const c = game.state.countries[id]!;
                  return (
                    <tr key={id}>
                      <td>{c.name}</td>
                      <td className="num">{(c.mandateMilli / MILLI).toFixed(1)}</td>
                      <td>
                        <button
                          disabled={c.mandateMilli < 10 * MILLI}
                          onClick={() =>
                            game.issue({ type: 'country.spendMandate', country: id, amountMilli: 10 * MILLI, reason: t('debug.spendReason') })
                          }
                        >
                          {t('debug.spend')}
                        </button>
                      </td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
            <p className="fingerprint">
              {t('debug.fingerprint')}: <code data-testid="fingerprint">{game.fingerprint}</code>
            </p>
          </details>
        </aside>
      </main>
      {notice && <div className="notice" role="status">{notice}</div>}
    </div>
  );
}
