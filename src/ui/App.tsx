import { useEffect, useState } from 'react';
import { MILLI, TERRAINS, dateFromHour, formatDate, freeSlots, sortedIds, validateCommand } from '../sim';
import terrainJson from '../../data/rules/terrain.json';
import type { TerrainRules } from '../sim';
import { EconomyPanel } from './EconomyPanel';
import { TerrainEffects } from './TerrainEffects';
import { t } from './lang/en';
import { MapCanvas } from './map/MapCanvas';
import type { LoadedWorld } from './map/loadWorld';
import { TERRAIN_COLOURS, industryColour, type MapMode } from './map/renderer';
import { RULES, SPEED_HOURS_PER_SECOND, useGame } from './useGame';

const TERRAIN_RULES = terrainJson as unknown as TerrainRules;

const MODES: MapMode[] = ['political', 'terrain', 'industry', 'states', 'provinces'];

export function App() {
  const game = useGame();
  const [notice, setNotice] = useState('');
  const [mode, setMode] = useState<MapMode>('political');
  const [selected, setSelected] = useState(0);
  const [loaded, setLoaded] = useState<LoadedWorld | null>(null);
  const [player, setPlayer] = useState('DEU');
  const [debugOpen, setDebugOpen] = useState(false);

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
  const region = state ? game.state.states[state.id] : undefined;
  const owner = region ? game.state.countries[region.owner] : undefined;
  const industry = loaded ? loaded.world.states.map((s) => (game.state.states[s.id]?.workshops ?? 0) + (game.state.states[s.id]?.arsenals ?? 0)) : [];
  const stateName = (id: string) => loaded?.world.states.find((s) => s.id === id)?.name ?? id;
  const canBuild = (building: 'workshop' | 'arsenal' | 'infrastructure') =>
    region ? validateCommand(game.state, { type: 'construction.add', country: player, state: region.id, building }, RULES) : { ok: false as const, reason: '' };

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
        <MapCanvas mode={mode} selected={selected} onSelect={setSelected} onLoaded={setLoaded} industry={industry} />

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

        {mode === 'industry' && (
          <div className="legend panel">
            {[0, 1, 5, 10, 15].map((n) => (
              <div key={n} className="legend-row">
                <span className="legend-swatch" style={{ background: `rgb(${industryColour(n).join(',')})` }} />
                {n === 0 ? t('industry.none') : n === 15 ? t('industry.many') : n}
              </div>
            ))}
          </div>
        )}

        {game.ready && game.state.countries[player] && (
          <aside className="side right">
            <EconomyPanel state={game.state} player={player} onPlayer={setPlayer} stateName={stateName} issue={game.issue} />
          </aside>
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
                  {region && owner && (
                    <>
                      <dt>{t('state.owner')}</dt>
                      <dd>{owner.name}</dd>
                      <dt>{t('state.workshops')}</dt>
                      <dd data-testid="state-workshops">{region.workshops}</dd>
                      <dt>{t('state.arsenals')}</dt>
                      <dd data-testid="state-arsenals">{region.arsenals}</dd>
                      <dt>{t('state.slots')}</dt>
                      <dd>{t('state.slotsValue', { used: region.slots - freeSlots(game.state, region.id), slots: region.slots })}</dd>
                      <dt>{t('state.infrastructure')}</dt>
                      <dd>{t('state.infrastructureValue', { n: region.infrastructure, max: RULES.buildings.infrastructure.maxLevel })}</dd>
                    </>
                  )}
                </dl>
                <TerrainEffects rules={TERRAIN_RULES} province={province} />
                {region && (
                  <div className="build">
                    {(['workshop', 'arsenal', 'infrastructure'] as const).map((building) => {
                      const check = canBuild(building);
                      return (
                        <button
                          key={building}
                          disabled={!check.ok}
                          title={check.ok ? '' : region.owner !== player ? t('build.notYours') : check.reason}
                          onClick={() => game.issue({ type: 'construction.add', country: player, state: region.id, building })}
                        >
                          {t(`build.${building}`)}
                        </button>
                      );
                    })}
                  </div>
                )}
              </>
            ) : (
              <>
                <p>{t('province.none')}</p>
                <p className="hint">{t('map.hint')}</p>
                <p className="hint">{t('map.placeholderBorders')}</p>
              </>
            )}
          </section>

          <details className="panel debug" onToggle={(e) => setDebugOpen(e.currentTarget.open)}>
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
              {t('debug.fingerprint')}: <code data-testid="fingerprint">{debugOpen ? game.fingerprint() : ''}</code>
            </p>
          </details>
        </aside>
      </main>
      {notice && <div className="notice" role="status">{notice}</div>}
    </div>
  );
}
