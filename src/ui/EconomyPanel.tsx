import { locale } from './lang/language';
import { useEffect, useState, type ReactNode } from 'react';
import { MILLI, civilianNeedsFor, equipmentLedger, bestSeller, dealWorkshops, shipyardCount, yardEfficiency, economyLedger, productionLedger, baseHolder, fleetSize, resourceLedger, shipTotals, sortedIds, type Command, type CommandResult, type GameState, type LandData } from '../sim';
import { en as EN_KEYS, t, type TextKey } from './lang/en';
import { AirPanel } from './AirPanel';
import { ArtIcon, EquipmentPicture } from './Art';
import { IntelPanel } from './IntelPanel';
import { PeacePanel } from './PeacePanel';
import { DiplomacyPanel } from './DiplomacyPanel';
import { PoliticsPanel } from './PoliticsPanel';
import { FormationsPanel } from './FormationsPanel';
import { fleetStatus, shipList } from './NavyPanel';
import { LAND_RULES, NAVY_RULES, RULES } from './useGame';

interface Props {
  state: GameState;
  player: string;
  onPlayer: (id: string) => void;
  /** Watch mode: the computer plays the person's country too. Left out in multiplayer. */
  watching?: boolean;
  onWatch?: (on: boolean) => void;
  stateName: (id: string) => string;
  issue: (command: Command) => CommandResult;
  land: LandData | undefined;
  /** The name of the naval base in a province. */
  baseName: (province: number) => string;
  seaName: (id: number) => string;
  /** The selected fleet, if any. */
  fleetId: string;
  onPickFleet: (id: string) => void;
  /** Convoys tied up on sea supply routes. */
  convoysInUse: number;
  /** The state picked on the map, for air missions. */
  airTarget: string;
  /** The 1936 airfields on record in each state. */
  airfieldNames: Record<string, string[]>;
  /** The country whose land is picked on the map, or ''. */
  mapCountry: string;
  /** Changes whenever the War & peace tab should be brought to the front. */
  showPeace?: number;
  /** The country owning the province picked on the map, for diplomacy. */
  diplomacyTarget: string;
  /** The Armies tab, built by the app, which holds what it needs. */
  armies: ReactNode;
  /** The province picked on the map, or 0: where new formations take the field. */
  selectedProvince: number;
  placeName: (province: number) => string;
}

/** Tonnes shown as thousand tonnes. */
const kt = (tonnes: number) => (tonnes / 1000).toLocaleString(locale(), { maximumFractionDigits: 1 });
const number = (milli: number) => (milli / MILLI).toLocaleString(locale(), { maximumFractionDigits: 1 });

/** The country's Workshops and what they are building, with the cause of every number on hover. */
export function EconomyPanel({ state, player, onPlayer, stateName, issue, land, baseName, seaName, fleetId, onPickFleet, convoysInUse, airTarget, airfieldNames, mapCountry, showPeace = 0, diplomacyTarget, armies, selectedProvince, placeName, watching = false, onWatch }: Props) {
  const [tab, setTab] = useState<'construction' | 'production' | 'equipment' | 'resources' | 'army' | 'armies' | 'navy' | 'politics' | 'diplomacy' | 'air' | 'intel' | 'peace'>('construction');
  useEffect(() => { if (showPeace > 0) setTab('peace'); }, [showPeace]);
  const ledger = economyLedger(state, RULES, player);
  const production = productionLedger(state, RULES, player);
  const equipmentName = (id: string) => (`equipment.${id}` in EN_KEYS ? t(`equipment.${id}` as TextKey) : id);
  const rows: [string, number, string][] = [
    [t('economy.workshops'), ledger.workshops, t('economy.workshopsWhy')],
    [t('economy.civilianNeeds'), -ledger.civilianNeeds, t('economy.civilianNeedsWhy', { share: ((RULES.politics && civilianNeedsFor(state, RULES.politics, player)) ?? RULES.civilianNeedsMilli) / 10 })],
    ...(ledger.traded !== 0 ? [[t('economy.traded'), ledger.traded, t('economy.tradedWhy')] as [string, number, string]] : []),
    [t('economy.available'), ledger.available, t('economy.availableWhy')],
    [t('economy.assigned'), ledger.assigned, t('economy.assignedWhy', { max: RULES.maxWorkshopsPerProject })],
    [t('economy.idle'), ledger.idle, t('economy.idleWhy')],
  ];
  return (
    <section className="panel economy" data-testid="economy-panel">
      <h1>{t('economy.title')}</h1>
      <label className="play-as">
        {t('economy.playAs')}
        <select value={player} onChange={(e) => onPlayer(e.target.value)} data-testid="player">
          {sortedIds(state.countries)
            .sort((x, y) => state.countries[x]!.name.localeCompare(state.countries[y]!.name, 'en') || (x < y ? -1 : 1))
            .map((id) => (
              <option key={id} value={id}>{state.countries[id]!.name}</option>
            ))}
        </select>
      </label>
      {onWatch && (
        <label className="play-as" title={t('economy.watchWhy')}>
          {t('economy.watch')}
          <input type="checkbox" checked={watching} onChange={(e) => onWatch(e.target.checked)} data-testid="watch" />
        </label>
      )}
      <div className="tabs" role="tablist">
        {(['politics', 'diplomacy', 'construction', 'production', 'equipment', 'resources', 'army', 'armies', 'navy', 'air', 'intel', 'peace'] as const).map((id) => (
          <button key={id} role="tab" aria-selected={tab === id} className={tab === id ? 'active' : ''} onClick={() => setTab(id)}>
            {t(`tab.${id}`)}
          </button>
        ))}
      </div>
      {tab === 'intel' && <IntelPanel state={state} player={player} issue={issue} land={land} mapCountry={mapCountry} />}
      {tab === 'peace' && <PeacePanel state={state} player={player} issue={issue} land={land} stateName={stateName} />}
      {tab === 'politics' && <PoliticsPanel state={state} player={player} issue={issue} />}
      {tab === 'diplomacy' && <DiplomacyPanel state={state} player={player} issue={issue} target={diplomacyTarget} />}
      {tab === 'armies' && armies}
      {tab === 'equipment' && (
        <>
          <table className="resources" data-testid="equipment">
            <thead>
              <tr><th>{t('equipment.kind')}</th><th className="num">{t('equipment.stock')}</th><th className="num">{t('equipment.made')}</th><th className="num">{t('equipment.inUse')}</th><th className="num">{t('equipment.missing')}</th></tr>
            </thead>
            <tbody>
              {equipmentLedger(state, RULES, land, player).map((e) => (
                <tr key={e.equipment} data-testid={`equipment-${e.equipment}`} title={t('equipment.why', { arsenals: e.arsenals, shortfall: e.shortfall.toLocaleString(locale()) })}>
                  <td><EquipmentPicture id={e.equipment} small />{equipmentName(e.equipment)}</td>
                  <td className="num">{e.stock.toLocaleString(locale())}</td>
                  <td className="num">{(e.madeDailyMilli / MILLI).toFixed(2)}</td>
                  <td className="num">{e.inUse.toLocaleString(locale())}</td>
                  <td className={`num ${e.shortfall > 0 ? 'bad' : e.missing > 0 ? '' : 'good'}`}>{e.missing.toLocaleString(locale())}</td>
                </tr>
              ))}
            </tbody>
          </table>
          <p className="hint">{t('equipment.note')}</p>
        </>
      )}
      {tab === 'army' && <FormationsPanel state={state} player={player} issue={issue} land={land} selectedProvince={selectedProvince} placeName={placeName} />}
      {tab === 'air' && <AirPanel state={state} player={player} issue={issue} land={land} stateName={stateName} target={airTarget} airfieldNames={airfieldNames} />}
      {tab === 'navy' && RULES.trade && (
        <div data-testid="shipyards">
          <h2>{t('ships.title', { n: shipyardCount(state, player) })}</h2>
          <div className="build">
            {Object.keys(RULES.trade.ships).map((kind) => (
              <button key={kind} disabled={shipyardCount(state, player) === 0} title={t('ships.costWhy', { days: shipyardCount(state, player) > 0 ? Math.ceil(RULES.trade!.ships[kind]!.costMilli / (shipyardCount(state, player) * RULES.trade!.shipyardOutputDailyMilli)) : 0 })}
                onClick={() => issue({ type: 'shipyard.queue', country: player, kind })}>
                <EquipmentPicture id={kind} />
                {`ship.${kind}` in EN_KEYS ? t(`ship.${kind}` as TextKey) : kind}
              </button>
            ))}
          </div>
          <ol className="queue">
            {(state.countries[player]?.shipQueue ?? []).map((item, i) => (
              <li key={i}>
                <div className="queue-head">
                  <span>{`ship.${item.kind}` in EN_KEYS ? t(`ship.${item.kind}` as TextKey) : item.kind}</span>
                  {RULES.trade!.yardEfficiency && (
                    <span className="num" title={t('ships.efficiencyWhy', { start: RULES.trade!.yardEfficiency.startMilli / 10, cap: RULES.trade!.yardEfficiency.capMilli / 10 })}>
                      {t('ships.efficiency', { percent: Math.round((yardEfficiency(state, RULES.trade!, player, item.kind) * 100) / RULES.trade!.yardEfficiency.capMilli) })}
                    </span>
                  )}
                  <button aria-label={t('ships.cancel')} title={t('ships.cancel')} onClick={() => issue({ type: 'shipyard.cancel', country: player, index: i })}>✕</button>
                </div>
                <div className="bar"><div style={{ width: `${(item.progressMilli * 100) / (RULES.trade!.ships[item.kind]?.costMilli ?? 1)}%` }} /></div>
              </li>
            ))}
          </ol>
        </div>
      )}
      {tab === 'navy' && <Navy state={state} player={player} issue={issue} land={land} baseName={baseName} seaName={seaName} fleetId={fleetId} onPickFleet={onPickFleet} convoysInUse={convoysInUse} />}
      {tab === 'resources' && (
        <>
          <table className="resources" data-testid="resources">
            <thead>
              <tr><th>{t('resources.unit')}</th><th className="num">{t('resources.output')}</th><th className="num">{t('resources.need')}</th><th className="num">{t('resources.balance')}</th><th className="num">{t('resources.stock')}</th></tr>
            </thead>
            <tbody>
              {resourceLedger(state, RULES, player).map((r) => (
                <tr key={r.resource} title={t('resources.why', { factories: r.factories, each: RULES.resources[r.resource]!.needPerFactoryDailyTonnes.toLocaleString(locale()), need: kt(r.needDaily) })}>
                  <td><ArtIcon id={r.resource} />{`resource.${r.resource}` in EN_KEYS ? t(`resource.${r.resource}` as TextKey) : r.resource}</td>
                  <td className="num">{kt(r.outputDaily)}</td>
                  <td className="num">{kt(r.needDaily)}</td>
                  <td className={`num ${r.balanceDaily < 0 ? 'bad' : 'good'}`}>{r.balanceDaily > 0 ? '+' : ''}{kt(r.balanceDaily)}</td>
                  <td className="num">{kt(r.stock)}</td>
                </tr>
              ))}
            </tbody>
          </table>
          <p className="hint">{t('resources.note')}</p>
          {RULES.trade && (
            <>
              <h2>{t('trade.title')}</h2>
              <div className="build">
                {Object.keys(RULES.trade.tonnesPerWorkshop).sort().map((resource) => {
                  const per = RULES.trade!.tonnesPerWorkshop[resource]!;
                  const { seller, spare } = bestSeller(state, RULES, player, resource);
                  const amount = Math.min(per, spare);
                  const deal = { type: 'trade.buy' as const, country: player, resource, seller, tonnesDaily: amount };
                  return (
                    <button key={resource} data-testid={`buy-${resource}`} disabled={seller === '' || amount <= 0}
                      title={seller ? t('trade.buyWhy', { seller: state.countries[seller]!.name, kt: kt(amount) }) : t('trade.noSeller')}
                      onClick={() => issue(deal)}>
                      {t('trade.buy', { resource: `resource.${resource}` in EN_KEYS ? t(`resource.${resource}` as TextKey) : resource })}
                    </button>
                  );
                })}
              </div>
              {(state.countries[player]?.trades ?? []).length === 0 && <p className="hint">{t('trade.none')}</p>}
              <ol className="queue">
                {(state.countries[player]?.trades ?? []).map((d, i) => (
                  <li key={i}>
                    <div className="queue-head">
                      <span>{t('trade.deal', { kt: kt(d.tonnesDaily), resource: `resource.${d.resource}` in EN_KEYS ? t(`resource.${d.resource}` as TextKey) : d.resource, seller: state.countries[d.seller]?.name ?? d.seller })}</span>
                      <span className="muted">{t('trade.cost', { n: dealWorkshops(RULES.trade!, d) })}</span>
                      <button aria-label={t('trade.cancel')} title={t('trade.cancel')} onClick={() => issue({ type: 'trade.cancel', country: player, index: i })}>✕</button>
                    </div>
                    {d.link && (
                      <div className={d.link === 'none' || (d.link === 'sea' && (d.arrivedMilli ?? MILLI) < MILLI) ? 'bad' : 'muted'} title={t('trade.wayWhy')} data-testid="trade-way">
                        {d.link === 'land' ? t('trade.way.land') : d.link === 'none' ? t('trade.way.none') : t('trade.way.sea', { convoys: d.convoys ?? 0, arrived: Math.floor((d.arrivedMilli ?? MILLI) / 10) })}
                      </div>
                    )}
                  </li>
                ))}
              </ol>
              {state.countries[player]?.industryMilli !== undefined && <p className="bad">{t('trade.shortage', { n: Math.floor(state.countries[player]!.industryMilli! / 10) })}</p>}
            </>
          )}
        </>
      )}
      {tab === 'production' && (
        <>
          <table className="ledger plain">
            <tbody>
              <tr title={t('production.arsenalsWhy')}><td>{t('production.arsenals')}</td><td className="num">{production.arsenals}</td></tr>
              <tr><td>{t('production.assigned')}</td><td className="num">{production.assigned}</td></tr>
              <tr title={t('production.idleWhy')}><td>{t('production.idle')}</td><td className="num" data-testid="idle-arsenals">{production.idle}</td></tr>
            </tbody>
          </table>
          {production.bonusMilli !== 0 && <p className="hint" title={t('production.bonusWhy')}>{t('production.bonus', { percent: `${production.bonusMilli > 0 ? '+' : ''}${production.bonusMilli / 10}` })}</p>}
          <h2>{t('production.lines')}</h2>
          {production.lines.length === 0 && <p className="hint">{t('production.none')}</p>}
          <ol className="queue">
            {production.lines.map((line, i) => (
              <li key={i} title={t('production.lineWhy', {
                arsenals: line.arsenals,
                output: number(RULES.arsenalOutputDailyMilli),
                efficiency: Math.round(line.efficiencyMilli / 10),
                daily: number(line.dailyMilli),
                cost: number(line.costMilli),
                cap: RULES.lineEfficiencyCapMilli / 10,
                start: RULES.lineEfficiencyStartMilli / 10,
              })}>
                <div className="queue-head">
                  <span><EquipmentPicture id={line.equipment} small />{equipmentName(line.equipment)}</span>
                  <span className="muted">{t('production.perDay', { n: (line.itemsDailyMilli / MILLI).toFixed(2) })}</span>
                </div>
                <div className="bar"><div style={{ width: `${(line.efficiencyMilli * 100) / RULES.lineEfficiencyCapMilli}%` }} /></div>
                <div className="queue-head small">
                  <span className="muted">{t('production.efficiency', { n: Math.round(line.efficiencyMilli / 10) })}</span>
                  <span className="muted" data-testid={`stock-${line.equipment}`}>{t('production.stock', { n: line.stock.toLocaleString(locale()) })}</span>
                </div>
                <div className="queue-actions">
                  <span className="muted">{line.arsenals} {t('production.arsenals')}</span>
                  <button disabled={line.arsenals === 0} aria-label={t('production.fewer')} title={t('production.fewer')}
                    onClick={() => issue({ type: 'production.setArsenals', country: player, index: i, arsenals: line.arsenals - 1 })}>−</button>
                  <button disabled={production.idle === 0} aria-label={t('production.more')} title={t('production.more')}
                    onClick={() => issue({ type: 'production.setArsenals', country: player, index: i, arsenals: line.arsenals + 1 })}>+</button>
                  <button aria-label={t('production.remove')} title={t('production.remove')}
                    onClick={() => issue({ type: 'production.removeLine', country: player, index: i })}>✕</button>
                </div>
              </li>
            ))}
          </ol>
          <select className="add-line" value="" data-testid="add-line" aria-label={t('production.add')}
            onChange={(e) => e.target.value && issue({ type: 'production.addLine', country: player, equipment: e.target.value })}>
            <option value="">{t('production.add')}</option>
            {Object.keys(RULES.equipment).map((id) => {
              const needs = RULES.equipment[id]!.requires;
              const locked = !!needs && !(state.countries[player]?.research.done.includes(needs) ?? false);
              return <option key={id} value={id} disabled={locked}>{locked ? t('production.needsResearch', { name: equipmentName(id) }) : equipmentName(id)}</option>;
            })}
          </select>
        </>
      )}
      {tab === 'construction' && (<>
      <table className="ledger">
        <tbody>
          {rows.map(([label, value, why]) => (
            <tr key={label} title={why}>
              <td>{label}</td>
              <td className="num">{value}</td>
            </tr>
          ))}
        </tbody>
      </table>
      {ledger.peaceSlowMilli < 0 && <p className="hint" title={t(ledger.peaceSlowReason ? (`economy.peaceSlowWhy.${ledger.peaceSlowReason}` as TextKey) : 'economy.peaceSlowWhy')}>{t('economy.peaceSlow', { percent: Math.round(-ledger.peaceSlowMilli / 10) })}</p>}
      <h2>{t('economy.queue')}</h2>
      {ledger.projects.length === 0 && <p className="hint">{t('economy.queueEmpty')}</p>}
      <ol className="queue">
        {ledger.projects.map((p, i) => {
          const level = state.states[p.state]?.infrastructure ?? 0;
          const why = t('economy.projectWhy', {
            workshops: p.workshops,
            output: number(RULES.workshopOutputDailyMilli),
            speed: 100 + (level * RULES.infrastructureSpeedBonusMilli) / 10,
            level,
            daily: number(p.dailyMilli),
            done: number(p.progressMilli),
            cost: number(p.costMilli),
          });
          return (
            <li key={i} title={why}>
              <div className="queue-head">
                <span><ArtIcon id={p.building} />{t(`building.${p.building}`)} · {stateName(p.state)}</span>
                <span className="muted">{p.daysLeft >= 0 ? t('economy.days', { n: p.daysLeft }) : t('economy.waiting')}</span>
              </div>
              <div className="bar"><div style={{ width: `${Math.min(100, (p.progressMilli * 100) / p.costMilli)}%` }} /></div>
              <div className="queue-actions">
                <span className="muted">{p.workshops} {t('economy.workshops')}</span>
                <button disabled={i === 0} aria-label={t('economy.moveUp')} title={t('economy.moveUp')}
                  onClick={() => issue({ type: 'construction.move', country: player, from: i, to: i - 1 })}>▲</button>
                <button disabled={i === ledger.projects.length - 1} aria-label={t('economy.moveDown')} title={t('economy.moveDown')}
                  onClick={() => issue({ type: 'construction.move', country: player, from: i, to: i + 1 })}>▼</button>
                <button aria-label={t('economy.cancel')} title={t('economy.cancel')}
                  onClick={() => issue({ type: 'construction.cancel', country: player, index: i })}>✕</button>
              </div>
            </li>
          );
        })}
      </ol>
      </>)}
    </section>
  );
}

const CLASSES = Object.keys(NAVY_RULES.classes);
const className = (id: string, n: number) => t(`ship.${id}${n === 1 ? '' : '.many'}` as TextKey);

/** The country's ships by class, its convoys, and its fleets with the base each lies at. */
function Navy({ state, player, issue, land, baseName, seaName, fleetId, onPickFleet, convoysInUse }: Pick<Props, 'state' | 'player' | 'issue' | 'land' | 'baseName' | 'seaName' | 'fleetId' | 'onPickFleet' | 'convoysInUse'>) {
  const totals = shipTotals(state, player);
  const fleets = sortedIds(state.fleets).map((id) => state.fleets[id]!).filter((f) => f.owner === player);
  const bases = land ? Object.keys(state.navalBases).map(Number).filter((p) => baseHolder(state, land.state, p) === player).sort((a, b) => a - b) : [];
  return (
    <div data-testid="navy">
      <table className="ledger">
        <tbody>
          <tr title={t('navy.convoysWhy')}>
            <th>{t('navy.convoys')}</th>
            <td data-testid="convoys">{state.countries[player]!.convoys.toLocaleString(locale())}</td>
          </tr>
          <tr title={t('navy.convoysInUseWhy', { per: LAND_RULES.supply.convoysPerFormation, km: LAND_RULES.supply.convoysPer1000Km })}>
            <th>{t('navy.convoysInUse')}</th>
            <td data-testid="convoys-used" className={convoysInUse > state.countries[player]!.convoys ? 'bad' : ''}>{convoysInUse.toLocaleString(locale())}</td>
          </tr>
          <tr>
            <th>{t('navy.convoysSunk')}</th>
            <td data-testid="convoys-sunk">{state.countries[player]!.convoysSunk.toLocaleString(locale())}</td>
          </tr>
          {CLASSES.map((id) => (
            <tr key={id} title={t(`navy.role.${NAVY_RULES.classes[id]!.role}`)}>
              <th>{className(id, 2)}</th>
              <td>{totals[id] ?? 0}</td>
            </tr>
          ))}
        </tbody>
      </table>
      <h2>{t('navy.fleets')}</h2>
      {fleets.length === 0 && <p className="muted">{t('navy.none')}</p>}
      <ol className="queue">
        {fleets.map((fleet) => (
          <li key={fleet.id} data-testid="fleet">
            <div className="queue-head">
              <strong>{t('fleet.name', { n: Number(fleet.id.slice(1)) })}</strong>
              <span className="muted">{t('navy.ships', { n: fleetSize(fleet) })}</span>
            </div>
            <p data-testid="fleet-where">{fleetStatus(fleet, land, seaName, baseName)}</p>
            <p className="muted">{shipList(fleet)}</p>
            <div className="build">
              <button className={fleet.id === fleetId ? 'active' : ''} onClick={() => onPickFleet(fleet.id)} data-testid="fleet-select">{fleet.id === fleetId ? t('fleet.deselect') : t('fleet.select')}</button>
            </div>
            {bases.length > 1 && (
              <label className="play-as">
                {t('navy.sendTo')}
                <select value={fleet.dockAt || fleet.base} onChange={(e) => issue({ type: 'fleet.rebase', country: player, fleet: fleet.id, base: Number(e.target.value) })} data-testid="fleet-base">
                  {bases.map((p) => (
                    <option key={p} value={p}>{baseName(p)}</option>
                  ))}
                </select>
              </label>
            )}
          </li>
        ))}
      </ol>
      <p className="hint">{t('navy.note')}</p>
    </div>
  );
}
