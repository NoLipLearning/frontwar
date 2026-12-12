import { locale } from './lang/language';
import type { ReactNode } from 'react';
import { MILLI, equipmentLedger, bestSeller, exportShareMilli, dealWorkshops, shipyardCount, yardEfficiency, baseHolder, fleetSize, resourceLedger, shipTotals, sortedIds, type Building, type Command, type CommandResult, type GameState, type LandData } from '../sim';
import { en as EN_KEYS, t, type TextKey } from './lang/en';
import { AirPanel } from './AirPanel';
import { ArtIcon, EquipmentPicture } from './Art';
import { IntelPanel } from './IntelPanel';
import { PeacePanel } from './PeacePanel';
import { DiplomacyPanel } from './DiplomacyPanel';
import { PoliticsPanel } from './PoliticsPanel';
import { ProductionScreen } from './ProductionScreen';
import { opinionWhy } from './tradeOpinion';
import { ConstructionScreen } from './ConstructionScreen';
import { FormationsPanel } from './FormationsPanel';
import { fleetStatus, shipList } from './NavyPanel';
import { Portrait } from './Portrait';
import { LAND_RULES, NAVY_RULES, RULES } from './useGame';

export type EconomyTab = 'construction' | 'production' | 'equipment' | 'resources' | 'army' | 'armies' | 'navy' | 'politics' | 'diplomacy' | 'air' | 'intel' | 'peace';

interface Props {
  state: GameState;
  player: string;
  /** Which screen to show; the app's row of screen buttons picks it. */
  tab: EconomyTab;
  /** The screen's title, close button and any tabs, drawn by the app. */
  head: ReactNode;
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
  /** The country owning the province picked on the map, for diplomacy. */
  diplomacyTarget: string;
  /** The Armies tab, built by the app, which holds what it needs. */
  armies: ReactNode;
  /** The province picked on the map, or 0: where new formations take the field. */
  selectedProvince: number;
  placeName: (province: number) => string;
  /** The building picked in Construction to place on the map, or ''. */
  buildTool: Building | '';
  onBuildTool: (building: Building | '') => void;
  colourOf: (id: string) => readonly [number, number, number] | undefined;
}

/** A raw material's name. */
const resourceName = (id: string) => (`resource.${id}` in EN_KEYS ? t(`resource.${id}` as TextKey) : id);

/** Tonnes shown as thousand tonnes. */
const kt = (tonnes: number) => (tonnes / 1000).toLocaleString(locale(), { maximumFractionDigits: 1 });

/** The country's Workshops and what they are building, with the cause of every number on hover. */
export function EconomyPanel({ state, player, tab, head, stateName, issue, land, baseName, seaName, fleetId, onPickFleet, convoysInUse, airTarget, airfieldNames, mapCountry, diplomacyTarget, armies, selectedProvince, placeName, buildTool, onBuildTool, colourOf }: Props) {
  const equipmentName = (id: string) => (`equipment.${id}` in EN_KEYS ? t(`equipment.${id}` as TextKey) : id);
  return (
    <section className="panel economy" data-testid="economy-panel">
      {head}
      {tab === 'intel' && <IntelPanel state={state} player={player} issue={issue} land={land} mapCountry={mapCountry} />}
      {tab === 'peace' && <PeacePanel state={state} player={player} issue={issue} land={land} stateName={stateName} />}
      {tab === 'politics' && <PoliticsPanel state={state} player={player} issue={issue} />}
      {tab === 'diplomacy' && <DiplomacyPanel state={state} player={player} issue={issue} target={diplomacyTarget} colourOf={colourOf} land={land} stateName={stateName} />}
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
      {tab === 'navy' && <Navy state={state} player={player} issue={issue} land={land} baseName={baseName} seaName={seaName} fleetId={fleetId} onPickFleet={onPickFleet} convoysInUse={convoysInUse} />}
      {tab === 'navy' && RULES.trade && (
        <div data-testid="shipyards">
          <h2>{t('ships.title', { n: shipyardCount(state, player) })}</h2>
          <div className="palette">
            {Object.keys(RULES.trade.ships).map((kind) => (
              <button key={kind} disabled={shipyardCount(state, player) === 0} title={t('ships.costWhy', { days: shipyardCount(state, player) > 0 ? Math.ceil(RULES.trade!.ships[kind]!.costMilli / (shipyardCount(state, player) * RULES.trade!.shipyardOutputDailyMilli)) : 0 })}
                onClick={() => issue({ type: 'shipyard.queue', country: player, kind })}>
                <EquipmentPicture id={kind} />
                {`ship.${kind}` in EN_KEYS ? t(`ship.${kind}` as TextKey) : kind}
              </button>
            ))}
          </div>
          <ol className="lines">
            {(state.countries[player]?.shipQueue ?? []).map((item, i) => (
              <li key={i} className="line-card training-card">
                <EquipmentPicture id={item.kind} small />
                <div className="line-body">
                  <div className="line-head">
                    <strong>{item.kind === 'refit' ? t('ships.refitOf', { n: Number((item.fleet ?? 'F0').slice(1)) }) : `ship.${item.kind}` in EN_KEYS ? t(`ship.${item.kind}` as TextKey) : item.kind}</strong>
                    {RULES.trade!.yardEfficiency && item.kind !== 'refit' && (
                      <span className="muted" title={t('ships.efficiencyWhy', { start: RULES.trade!.yardEfficiency.startMilli / 10, cap: RULES.trade!.yardEfficiency.capMilli / 10 })}>
                        {t('ships.efficiency', { percent: Math.round((yardEfficiency(state, RULES.trade!, player, item.kind) * 100) / RULES.trade!.yardEfficiency.capMilli) })}
                      </span>
                    )}
                  </div>
                  <div className="bar"><div style={{ width: `${(item.progressMilli * 100) / (item.costMilli ?? RULES.trade!.ships[item.kind]?.costMilli ?? 1)}%` }} /></div>
                </div>
                <div className="line-buttons">
                  <button aria-label={t('ships.cancel')} title={t('ships.cancel')} onClick={() => issue({ type: 'shipyard.cancel', country: player, index: i })}>✕</button>
                </div>
              </li>
            ))}
          </ol>
        </div>
      )}
      {tab === 'navy' && <p className="hint">{t('navy.note')}</p>}
      {tab === 'resources' && (
        <>
          {state.countries[player]?.industryMilli !== undefined && <p className="bad shortage">{t('trade.shortage', { n: Math.floor(state.countries[player]!.industryMilli! / 10) })}</p>}
          <ul className="lines" data-testid="resources">
            {resourceLedger(state, RULES, player).map((r) => {
              const name = resourceName(r.resource);
              const per = RULES.trade?.tonnesPerWorkshop[r.resource];
              const best = per ? bestSeller(state, RULES, player, r.resource) : { seller: '', spare: 0 };
              const amount = Math.min(per ?? 0, best.spare);
              const days = r.balanceDaily < 0 ? Math.floor(r.stock / -r.balanceDaily) : -1;
              return (
                <li key={r.resource} className={`line-card resource-card${r.balanceDaily < 0 ? (r.stock === 0 ? ' out' : ' short') : ''}`} title={RULES.resources[r.resource]!.needPerFactoryDailyTonnes > 0
                  ? t('resources.why', { factories: r.factories, each: RULES.resources[r.resource]!.needPerFactoryDailyTonnes.toLocaleString(locale()), need: kt(r.needDaily - r.linesDaily) }) + (r.linesDaily > 0 ? ` ${t('resources.linesWhy', { need: kt(r.linesDaily) })}` : '')
                  : t('resources.linesOnlyWhy', { need: kt(r.linesDaily) })}>
                  <ArtIcon id={r.resource} big />
                  <div className="line-body">
                    <div className="line-head">
                      <strong>{name}</strong>
                      <strong className={r.balanceDaily < 0 ? 'bad' : 'good'}>{r.balanceDaily > 0 ? '+' : ''}{kt(r.balanceDaily)}</strong>
                    </div>
                    <small className="muted">{t('resources.line', { made: kt(r.outputDaily), used: kt(r.needDaily), stock: kt(r.stock) })}</small>
                    {days >= 0 && <small className="bad">{r.stock === 0 ? t('resources.out') : t('resources.days', { n: days })}</small>}
                  </div>
                  {per !== undefined && (
                    <button data-testid={`buy-${r.resource}`} disabled={best.seller === '' || amount <= 0}
                      title={best.seller ? `${t('trade.buyWhy', { seller: state.countries[best.seller]!.name, kt: kt(amount) })}${RULES.trade?.relations ? `\n${opinionWhy(state, best.seller, player)}` : ''}` : t('trade.noSeller')}
                      onClick={() => issue({ type: 'trade.buy', country: player, resource: r.resource, seller: best.seller, tonnesDaily: amount })}>
                      {t('trade.buyShort')}
                    </button>
                  )}
                </li>
              );
            })}
          </ul>
          <p className="hint">{t('resources.unit')}. {t('resources.note')}</p>
          {RULES.trade && (
            <>
              <h2>{t('trade.title')}</h2>
              {RULES.politics && <p className="hint" title={t('trade.exportWhy')} data-testid="export-share">{t('trade.exportShare', { n: Math.floor(exportShareMilli(state, RULES, player) / 10) })}</p>}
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
              <EmbargoSection state={state} player={player} issue={issue} />
            </>
          )}
        </>
      )}
      {tab === 'production' && <ProductionScreen state={state} player={player} land={land} issue={issue} />}
      {tab === 'construction' && <ConstructionScreen state={state} player={player} stateName={stateName} issue={issue} buildTool={buildTool} onBuildTool={onBuildTool} />}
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
      <h2>{t('navy.fleets')}</h2>
      <div className="palette planes">
        {CLASSES.map((id) => (
          <div key={id} className="figure plane" title={t(`navy.role.${NAVY_RULES.classes[id]!.role}`)}>
            <EquipmentPicture id={id} />
            <strong>{totals[id] ?? 0}</strong>
            <small>{className(id, 2)}</small>
          </div>
        ))}
      </div>
      <div className="figures">
        <div className="figure" title={t('navy.convoysWhy')}><strong data-testid="convoys">{state.countries[player]!.convoys.toLocaleString(locale())}</strong><small>{t('navy.convoys')}</small></div>
        <div className={`figure${convoysInUse > state.countries[player]!.convoys ? ' bad' : ''}`} title={t('navy.convoysInUseWhy', { per: LAND_RULES.supply.convoysPerFormation, km: LAND_RULES.supply.convoysPer1000Km })}><strong data-testid="convoys-used">{convoysInUse.toLocaleString(locale())}</strong><small>{t('navy.convoysInUse')}</small></div>
        <div className={`figure${state.countries[player]!.convoysSunk > 0 ? ' warn' : ''}`} title={t('navy.convoysSunkWhy')}><strong data-testid="convoys-sunk">{state.countries[player]!.convoysSunk.toLocaleString(locale())}</strong><small>{t('navy.convoysSunk')}</small></div>
      </div>
      {fleets.length === 0 && <p className="muted">{t('navy.none')}</p>}
      <ol className="lines">
        {fleets.map((fleet) => (
          <li key={fleet.id} className={`line-card fleet-card${fleet.id === fleetId ? ' active' : ''}`} data-testid="fleet">
            <Portrait name={fleet.admiral?.name ?? ''} small role="admiral" />
            <div className="line-body">
              <div className="line-head">
                <strong>{t('fleet.name', { n: Number(fleet.id.slice(1)) })}</strong>
                <span className="muted">{t('navy.ships', { n: fleetSize(fleet) })}</span>
              </div>
              <small>{fleet.admiral ? <>{fleet.admiral.name} <span className="stars">{'★'.repeat(fleet.admiral.skill)}</span></> : <span className="muted">{t('admiral.none')}</span>}</small>
              <small data-testid="fleet-where">{fleetStatus(fleet, land, seaName, baseName)}{NAVY_RULES.missions && fleet.mission && fleet.mission !== 'none' ? ` · ${t(`mission.${fleet.mission}` as TextKey)}` : ''}</small>
              <small className="muted">{shipList(fleet)}</small>
              <div className="build">
                <button className={fleet.id === fleetId ? 'active' : ''} onClick={() => onPickFleet(fleet.id)} data-testid="fleet-select">{fleet.id === fleetId ? t('fleet.deselect') : t('fleet.select')}</button>
                {bases.length > 1 && (
                  <select aria-label={t('navy.sendTo')} title={t('navy.sendTo')} value={fleet.dockAt || fleet.base} onChange={(e) => issue({ type: 'fleet.rebase', country: player, fleet: fleet.id, base: Number(e.target.value) })} data-testid="fleet-base">
                    {bases.map((p) => (
                      <option key={p} value={p}>{baseName(p)}</option>
                    ))}
                  </select>
                )}
              </div>
            </div>
          </li>
        ))}
      </ol>
    </div>
  );
}

/** Embargoes: who the player refuses to sell to, who refuses to sell to the player, and a way to add one. */
function EmbargoSection({ state, player, issue }: { state: GameState; player: string; issue: (command: Command) => CommandResult }) {
  if (!RULES.trade?.relations) return null;
  const list = state.diplomacy.embargoes ?? [];
  const mine = list.filter((k) => k.startsWith(`${player}>`)).map((k) => k.slice(player.length + 1));
  const onMe = list.filter((k) => k.endsWith(`>${player}`)).map((k) => k.slice(0, k.length - player.length - 1));
  const name = (id: string) => state.countries[id]?.name ?? id;
  return (
    <>
      <h2 title={t('trade.embargoWhy')}>{t('trade.embargoes')}</h2>
      {mine.length === 0 && onMe.length === 0 && <p className="hint">{t('trade.embargoNone')}</p>}
      <ol className="queue" data-testid="embargoes">
        {mine.map((id) => (
          <li key={id}><div className="queue-head">
            <span>{t('trade.embargoOn', { name: name(id) })}</span>
            <button title={t('trade.embargoLift')} aria-label={t('trade.embargoLift')} onClick={() => issue({ type: 'trade.embargo', country: player, target: id, on: false })}>✕</button>
          </div></li>
        ))}
        {onMe.map((id) => <li key={`on-${id}`}><div className="queue-head bad"><span>{t('trade.embargoBy', { name: name(id) })}</span></div></li>)}
      </ol>
      <select value="" aria-label={t('trade.embargoAdd')} title={t('trade.embargoWhy')} data-testid="embargo-add"
        onChange={(ev) => { if (ev.target.value) issue({ type: 'trade.embargo', country: player, target: ev.target.value, on: true }); }}>
        <option value="">{t('trade.embargoAdd')}</option>
        {sortedIds(state.countries).filter((id) => id !== player && !mine.includes(id)).map((id) => <option key={id} value={id}>{name(id)}</option>)}
      </select>
    </>
  );
}
