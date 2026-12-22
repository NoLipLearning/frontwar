import type { ReactNode } from 'react';
import { MILLI, supplyPortCapacity, techBonus, type Command, type CommandResult, type GameState, type LandData, type SupplyLine } from '../sim';
import { ArtIcon } from './Art';
import { sound } from './audio/sound';
import { t } from './lang/en';
import { locale } from './lang/language';
import { RULES } from './useGame';
import { checkOrder } from './refusals';

interface Props {
  state: GameState;
  land: LandData;
  player: string;
  /** Every country's supply lines; the screen shows the player's. */
  lines: Map<string, SupplyLine>;
  stateName: (id: string) => string;
  /** The name of the port in a province. */
  portName: (province: number) => string;
  /** Shows a state on the map. */
  onState: (id: string) => void;
  issue: (command: Command) => CommandResult;
  flash: (text: string) => void;
  head: ReactNode;
}

const one = (milli: number) => (milli / MILLI).toLocaleString(locale(), { maximumFractionDigits: 1 });
const pct = (milli: number) => Math.floor(milli / 10);

/** How a state is joined to the capital, in a word. */
const linkKey = (l: SupplyLine) => (l.pocket ? 'pocket' : l.beachhead ? 'beachhead' : l.link) as 'pocket' | 'beachhead' | 'land' | 'sea' | 'none';

/**
 * The supply screen: where the player's formations stand, what each state can feed, what they need
 * and what reaches them, worst first; then the sea routes that tie up convoys. Every figure lists
 * its causes on hover, and a card's button builds better roads there.
 */
export function SupplyScreen({ state, land, player, lines, stateName, portName, onState, issue, flash, head }: Props) {
  const rules = land.rules.supply;
  const mine = [...lines.values()].filter((l) => l.country === player).sort((a, b) => a.supplyMilli - b.supplyMilli || b.formations - a.formations || (a.state < b.state ? -1 : 1));
  const formations = mine.reduce((n, l) => n + l.formations, 0);
  const fed = mine.filter((l) => l.supplyMilli >= MILLI).reduce((n, l) => n + l.formations, 0);
  const starving = mine.filter((l) => l.supplyMilli < rules.lowSupplyMilli).reduce((n, l) => n + l.formations, 0);
  const short = formations - fed - starving;
  const convoys = mine.reduce((n, l) => n + l.convoys, 0);
  const owned = state.countries[player]?.convoys ?? 0;
  const bonus = techBonus(state, player, 'supply.capacity');
  const atWarNow = state.wars.some((w) => w.split('|').includes(player));

  /** What a state can feed, cause by cause. */
  const roomWhy = (l: SupplyLine) => {
    const region = state.states[l.state];
    const bombed = region?.bombedMilli ?? 0;
    const roads = Math.floor((l.infrastructure * rules.capacityPerInfrastructure * (MILLI - Math.floor(bombed / 2))) / MILLI);
    const port = supplyPortCapacity(state, land, player, l.state);
    const rows = [t('supplyScreen.roomWhy', { place: stateName(l.state) }), t('supplyScreen.cause.base', { n: rules.baseCapacity }), t('supplyScreen.cause.roads', { level: l.infrastructure, n: roads })];
    if (bombed > 0) rows.push(t('supplyScreen.cause.bombed', { n: Math.round(bombed / 20) }));
    if (port > 0) rows.push(t('supplyScreen.cause.port', { n: port }));
    if (bonus !== 0) rows.push(t('supplyScreen.cause.research', { n: `${bonus > 0 ? '+' : '−'}${Math.abs(bonus) / 10}` }));
    if (l.foreign) rows.push(t('supplyScreen.cause.foreign', { n: rules.foreignGroundMilli / 10 }));
    rows.push(t('supplyScreen.cause.total', { n: one(l.capacityMilli) }));
    return rows.join('\n');
  };
  /** What reaches the formations, cause by cause. */
  const metWhy = (l: SupplyLine) => {
    const rows = [
      t('supplyScreen.metWhy'),
      t('supplyScreen.cause.total', { n: one(l.capacityMilli) }),
      t(`supplyScreen.link.${linkKey(l)}`, { share: pct(l.linkMilli), home: l.homePort ? portName(l.homePort) : '', far: l.farPort ? portName(l.farPort) : t('army.supplyBeach'), convoys: l.convoys }),
    ];
    if (l.airMilli) rows.push(t('supplyScreen.cause.air', { n: one(l.airMilli) }));
    rows.push(t('supplyScreen.cause.need', { formations: l.formations, n: one(l.demandMilli) }), t('supplyScreen.cause.met', { n: pct(l.supplyMilli) }));
    if (l.supplyMilli < rules.lowSupplyMilli) rows.push(atWarNow ? t('supplyScreen.starvingWhy', { low: rules.lowSupplyMilli / 10, daily: rules.attritionDailyMilli / 10, floor: (rules.attritionFloorMilli ?? 0) / 10 }) : t('supplyScreen.peaceWhy'));
    else if (l.supplyMilli < MILLI) rows.push(t('supplyScreen.shortWhy', { attack: rules.minCombatMilli / 10, defence: (rules.minDefenceMilli ?? rules.minCombatMilli) / 10 }));
    return rows.join('\n');
  };
  const figure = (id: string, value: ReactNode, label: string, why: string, tone = '') => (
    <div key={id} className={`figure ${id} ${tone}`} title={why} data-testid={`supply-${id}`}><strong>{value}</strong><small>{label}</small></div>
  );
  const routes = mine.filter((l) => l.link === 'sea' && l.route.length > 0);

  return (
    <section className="panel supply-screen" data-testid="supply-screen">
      {head}
      <div className="figures">
        {figure('formations', formations, t('supplyScreen.formations'), t('supplyScreen.formationsWhy', { states: mine.length }))}
        {figure('fed', fed, t('supply.full'), t('supplyScreen.fedWhy'), 'good')}
        {figure('short', short, t('supply.short'), t('supplyScreen.shortWhy', { attack: rules.minCombatMilli / 10, defence: (rules.minDefenceMilli ?? rules.minCombatMilli) / 10 }), short > 0 ? 'warn' : '')}
        {figure('starving', starving, t('supply.starving'), t('supplyScreen.starvingWhy', { low: rules.lowSupplyMilli / 10, daily: rules.attritionDailyMilli / 10, floor: (rules.attritionFloorMilli ?? 0) / 10 }), starving > 0 ? 'bad' : '')}
        {figure('convoys', t('supplyScreen.convoysValue', { used: convoys, owned }), t('supplyScreen.convoys'), t('supplyScreen.convoysWhy', { per: rules.convoysPerFormation, far: rules.convoysPer1000Km, used: convoys, owned }), convoys > owned ? 'bad' : '')}
      </div>
      <details className="fold">
        <summary>{t('supplyScreen.how')}</summary>
        <p>{t('supplyScreen.howText', { base: rules.baseCapacity, per: rules.capacityPerInfrastructure, port: rules.portCapacity ?? 0, foreign: rules.foreignGroundMilli / 10, beach: rules.noPortMilli / 10, low: rules.lowSupplyMilli / 10 })}</p>
      </details>
      <h2>{t('supplyScreen.states')}</h2>
      {mine.length === 0 && <p className="muted">{t('supplyScreen.none')}</p>}
      <div className="lines">
        {mine.map((l) => {
          const tone = l.supplyMilli >= MILLI ? 'good' : l.supplyMilli < rules.lowSupplyMilli ? 'bad' : 'warn';
          const build: Command = { type: 'construction.add', country: player, state: l.state, building: 'infrastructure' };
          const check = checkOrder(state, build, RULES, land);
          return (
            <div key={l.state} className={`line-card supply-card ${tone}`} data-testid="supply-state">
              <button className="supply-name link" title={t('supplyScreen.showWhy')} onClick={() => onState(l.state)}>
                <strong>{stateName(l.state)}</strong>
                <small className="muted">{t(`supplyScreen.linkShort.${linkKey(l)}`)}{l.foreign ? ` · ${t('supplyScreen.foreign')}` : ''}</small>
              </button>
              <div className="supply-figures">
                <span title={roomWhy(l)}><ArtIcon id="infrastructure" />{t('supplyScreen.room', { need: one(l.demandMilli), room: one(Math.floor((l.capacityMilli * l.linkMilli) / MILLI) + (l.airMilli ?? 0)) })}</span>
                <span className={`supply-met ${tone}`} title={metWhy(l)} data-testid="supply-met">{pct(l.supplyMilli)}%</span>
              </div>
              <div className={`bar supply-bar ${tone}`} title={metWhy(l)}><div style={{ width: `${Math.min(100, pct(l.supplyMilli))}%` }} /></div>
              <div className="supply-foot">
                <small className="muted">{t('supplyScreen.formationsHere', { n: l.formations })}</small>
                <button disabled={!check.ok} title={check.ok ? t('supplyScreen.roadsWhy', { per: rules.capacityPerInfrastructure }) : l.foreign ? t('build.notYours') : check.reason}
                  onClick={() => { const r = issue(build); sound.play(r.ok ? 'build' : 'error'); flash(r.ok ? t('construct.queued', { building: t('building.infrastructure'), state: stateName(l.state) }) : r.reason); }}>
                  {t('supplyScreen.roads')}
                </button>
              </div>
            </div>
          );
        })}
      </div>
      {routes.length > 0 && (
        <>
          <h2>{t('supplyScreen.routes')}</h2>
          <table className="ledger">
            <thead><tr><th>{t('supplyScreen.routeTo')}</th><th>{t('supplyScreen.routeBy')}</th><th className="num">{t('supplyScreen.convoys')}</th><th className="num">{t('supplyScreen.through')}</th></tr></thead>
            <tbody>
              {routes.map((l) => (
                <tr key={l.state}>
                  <td><button className="link" onClick={() => onState(l.state)}>{stateName(l.state)}</button></td>
                  <td>{t('supplyScreen.routeValue', { home: portName(l.homePort), far: l.farPort ? portName(l.farPort) : t('army.supplyBeach'), zones: l.route.length })}</td>
                  <td className="num" title={t('supplyScreen.convoysWhy', { per: rules.convoysPerFormation, far: rules.convoysPer1000Km, used: convoys, owned })}>{l.convoys}</td>
                  <td className="num" title={metWhy(l)}>{pct(l.linkMilli)}%</td>
                </tr>
              ))}
            </tbody>
          </table>
        </>
      )}
    </section>
  );
}
