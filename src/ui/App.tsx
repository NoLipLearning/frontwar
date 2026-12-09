import { EventsPanel } from './EventsPanel';
import { useEffect, useState } from 'react';
import { MILLI, TERRAINS, armyOfUnits, contactsOf, holders, operationPicture, reachOf, targetHopsOf, atWar, baseHolder, currentSeaBattles, findSeaPath, fleetSea, fleetSize, hoursToPort, currentBattles, dateFromHour, findPath, formatDate, freeSlots, hoursToArrive, sortedIds, supplyCapacityMilli, supplyKey, supplyLineOf, supplyTable, validateCommand } from '../sim';
import { ArmyPanel, duration } from './ArmyPanel';
import { ArmiesPanel, armyName, type DrawMode } from './ArmiesPanel';
import { EconomyPanel } from './EconomyPanel';
import { NavyPanel } from './NavyPanel';
import { TerrainEffects } from './TerrainEffects';
import { t } from './lang/en';
import { MapCanvas, type MapBase, type MapFleet, type MapPlan, type MapUnit } from './map/MapCanvas';
import type { LoadedWorld } from './map/loadWorld';
import { SUPPLY_COLOURS, TERRAIN_COLOURS, industryColour, supplyColour, type MapMode } from './map/renderer';
import { RULES, SPEED_HOURS_PER_SECOND, TERRAIN_RULES, useGame } from './useGame';

const MODES: MapMode[] = ['political', 'terrain', 'industry', 'supply', 'states', 'provinces'];

export function App() {
  const game = useGame();
  const [notice, setNotice] = useState('');
  const [mode, setMode] = useState<MapMode>('political');
  const [decisionsOpen, setDecisionsOpen] = useState(false);
  const [selected, setSelected] = useState(0);
  const [loaded, setLoaded] = useState<LoadedWorld | null>(null);
  const [player, setPlayer] = useState('DEU');
  const [debugOpen, setDebugOpen] = useState(false);
  const [unitId, setUnitId] = useState('');
  const [fleetId, setFleetId] = useState('');
  const [armyId, setArmyId] = useState('');
  const [draw, setDraw] = useState<DrawMode>('none');
  const [draft, setDraft] = useState<(string | number)[]>([]);
  game.setPlayer(player);

  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if (e.code === 'Space') {
        e.preventDefault();
        game.setSpeed(game.speed === 0 ? 3 : 0);
      } else if (/^Digit[1-5]$/.test(e.code)) {
        game.setSpeed(Number(e.code.slice(5)));
      } else if (e.code === 'Escape') {
        setSelected(0);
        setUnitId('');
        setFleetId('');
        setDraw('none');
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
  // Supply: worked out only while it is on screen.
  const supplyLines = game.land ? supplyTable(game.state, game.land) : undefined;
  const seaLines = supplyLines ? [...supplyLines.values()].filter((l) => l.country === player && l.link === 'sea') : [];
  const supplyColours =
    loaded && game.land && supplyLines && mode === 'supply'
      ? loaded.world.states.map((s) =>
          supplyColour(supplyLines.get(supplyKey(player, s.id))?.supplyMilli, game.land!.rules.supply.lowSupplyMilli, supplyCapacityMilli(game.state, game.land!, player, s.id) / MILLI),
        )
      : [];
  const stateName = (id: string) => loaded?.world.states.find((s) => s.id === id)?.name ?? id;
  const canBuild = (building: 'workshop' | 'arsenal' | 'infrastructure' | 'fort' | 'antiAir' | 'shipyard') =>
    region ? validateCommand(game.state, { type: 'construction.add', country: player, state: region.id, building }, RULES, game.land) : { ok: false as const, reason: '' };

  // Armies: what stands where, the selected formation and its orders.
  const unit = game.state.units[unitId];
  const here = selected > 0 ? sortedIds(game.state.units).map((id) => game.state.units[id]!).filter((u) => u.province === selected) : [];
  const placeName = (id: number) => (loaded ? loaded.world.states[loaded.stateIndexOf[id]!]?.name ?? '' : '');
  const stacks = new Map<number, MapUnit>();
  if (loaded) {
    for (const id of sortedIds(game.state.units)) {
      const u = game.state.units[id]!;
      const stack = stacks.get(u.province);
      if (stack) {
        stack.count += 1;
        stack.selected ||= u.id === unitId;
        stack.marching ||= u.path.length > 0;
      } else {
        const colour = loaded.world.countries.find((c) => c.id === u.owner)?.colour ?? [128, 128, 128];
        // Counters are a shade darker than the country, so they stand out on its own ground.
        stacks.set(u.province, { province: u.province, count: 1, colour: [colour[0] * 0.62, colour[1] * 0.62, colour[2] * 0.62].map(Math.round) as [number, number, number], formation: u.formation, selected: u.id === unitId, marching: u.path.length > 0 });
      }
    }
  }
  const mapUnits = [...stacks.values()];
  const route = unit && unit.path.length > 0 ? [unit.province, ...unit.path] : [];
  // Fleets: the selected one, those at sea by zone, and sea battles.
  const fleet = game.state.fleets[fleetId];
  const seaSelected = selected < 0 ? -selected : 0;
  const seaName = (id: number) => loaded?.world.seas[id - 1]?.name ?? '';
  const fleetsHere = seaSelected > 0 ? sortedIds(game.state.fleets).map((id) => game.state.fleets[id]!).filter((f) => f.sea === seaSelected) : [];
  const atSea = new Map<string, MapFleet>();
  if (loaded) {
    for (const id of sortedIds(game.state.fleets)) {
      const f = game.state.fleets[id]!;
      if (f.sea === 0) continue;
      const key = `${f.sea}|${f.owner}`;
      const entry = atSea.get(key);
      if (entry) {
        entry.ships += fleetSize(f);
        entry.selected ||= f.id === fleetId;
        entry.sailing ||= f.path.length > 0;
      } else {
        atSea.set(key, { sea: f.sea, ships: fleetSize(f), colour: loaded.world.countries.find((c) => c.id === f.owner)?.colour ?? [128, 128, 128], selected: f.id === fleetId, sailing: f.path.length > 0 });
      }
    }
  }
  const seaBattles = game.land ? currentSeaBattles(game.state, game.land) : [];
  const seaBattle = seaBattles.find((b) => (fleet && fleet.sea === b.sea) || b.sea === seaSelected);
  const seaRoute = fleet && fleet.sea > 0 && fleet.path.length > 0 ? [fleet.sea, ...fleet.path] : [];
  const sail = (sea: number) => {
    if (!fleet || !game.land) return;
    if (fleet.owner !== player) return flash(t('fleet.notYours'));
    const path = findSeaPath(game.land, fleetSea(game.land, fleet), sea);
    if (!path) return flash(t('fleet.noRoute'));
    const result = game.issue({ type: 'fleet.sail', country: player, fleet: fleet.id, path });
    flash(result.ok ? t('army.ordered', { time: duration(hoursToPort(game.land, fleet)) }) : result.reason);
  };
  const pickFleet = (id: string) => {
    setFleetId(id === fleetId ? '' : id);
    setUnitId('');
  };
  const march = (target: number) => {
    // A right-click on the sea is an order for the selected fleet; on a naval base of its country, to enter port there.
    if (target < 0) return sail(-target);
    if (fleet && !unit && game.land && game.state.navalBases[target] !== undefined) {
      const result = game.issue({ type: 'fleet.rebase', country: player, fleet: fleet.id, base: target });
      return flash(result.ok ? t('army.ordered', { time: duration(hoursToPort(game.land, fleet)) }) : result.reason);
    }
    if (!unit || !game.land || target === unit.province) return;
    if (unit.owner !== player) return flash(t('army.notYours'));
    const path = findPath(game.state, game.land, unit.owner, unit.formation, unit.province, target);
    if (!path) return flash(t('army.noRoute'));
    const result = game.issue({ type: 'unit.move', country: unit.owner, unit: unit.id, path });
    flash(result.ok ? t('army.ordered', { time: duration(hoursToArrive(game.land, unit)) }) : result.reason);
  };
  // Naval bases, each in the colour of whoever holds it, with the ships in port.
  const shipsAt = new Map<number, number>();
  for (const id of sortedIds(game.state.fleets)) {
    const fleet = game.state.fleets[id]!;
    shipsAt.set(fleet.base, (shipsAt.get(fleet.base) ?? 0) + fleetSize(fleet));
  }
  const mapBases: MapBase[] = [];
  if (loaded && game.land) {
    for (const key of Object.keys(game.state.navalBases)) {
      const p = Number(key);
      const holder = baseHolder(game.state, game.land.state, p);
      mapBases.push({ province: p, ships: shipsAt.get(p) ?? 0, colour: loaded.world.countries.find((c) => c.id === holder)?.colour ?? [90, 110, 130] });
    }
    // Airfields, each on the largest province of its state, with the aircraft based there.
    const planesAt = new Map<string, number>();
    for (const id of sortedIds(game.state.wings)) {
      const wing = game.state.wings[id]!;
      planesAt.set(wing.base, (planesAt.get(wing.base) ?? 0) + wing.planes);
    }
    for (const id of sortedIds(game.state.airfields)) {
      const provinces = game.land.provincesOfState[id] ?? [];
      if (provinces.length === 0) continue;
      const heart = provinces.reduce((best, p) => (loaded.world.provinces[p - 1]!.area > loaded.world.provinces[best - 1]!.area ? p : best));
      const owner = game.state.states[id]?.owner;
      mapBases.push({ province: heart, ships: planesAt.get(id) ?? 0, air: true, colour: loaded.world.countries.find((c) => c.id === owner)?.colour ?? [90, 110, 130] });
    }
  }
  const baseName = (p: number) => game.baseNames.find((b) => b.province === p)?.name ?? placeName(p);
  const battles = game.land ? currentBattles(game.state, game.land) : [];
  const battle = battles.find((b) => unit && (b.attackers.engaged.includes(unit.id) || b.attackers.reserve.includes(unit.id) || b.province === unit.province))
    ?? battles.find((b) => b.province === selected);
  const occupier = selected > 0 ? game.state.countries[game.state.control[selected] ?? ''] : undefined;
  // Armies and Operations: drawing plans on the map, and the plans to show.
  const army = game.state.armies[armyId]?.owner === player ? game.state.armies[armyId] : undefined;
  const startDraw = (next: DrawMode) => {
    setDraw(next);
    setDraft(next === 'sector' && army ? [...army.sector] : next === 'line' && army ? [...army.line] : []);
  };
  const finishDraw = () => {
    if (army && draw === 'sector') {
      const r = game.issue({ type: 'army.front', country: player, army: army.id, enemy: army.enemy, sector: draft as string[] });
      flash(r.ok ? t('ops.frontSet') : r.reason);
    } else if (army && draw === 'line') {
      const r = game.issue({ type: 'army.line', country: player, army: army.id, provinces: draft as number[] });
      flash(r.ok ? t('ops.frontSet') : r.reason);
    }
    setDraw('none');
  };
  const toggle = (item: string | number) => setDraft((list) => (list.includes(item) ? list.filter((x) => x !== item) : [...list, item]));
  const pick = (id: number) => {
    if (draw !== 'none' && army && game.land && id > 0) {
      if (draw === 'sector') toggle(game.land.state[id]!);
      else if (draw === 'line') toggle(id);
      else {
        const r = game.issue({ type: 'army.arrow', country: player, army: army.id, target: id, style: army.style });
        flash(r.ok ? t('ops.arrowSet') : r.reason);
        setDraw('none');
      }
      return;
    }
    setSelected(id);
  };
  const mapPlans: MapPlan[] = [];
  let marks: number[] = [];
  const ops = game.land?.rules.operations;
  const shownArmies = game.land && ops ? sortedIds(game.state.armies).map((id) => game.state.armies[id]!).filter((a) => a.owner === player && (a.plan !== 'none' || (a.id === armyId && draw === 'line'))) : [];
  if (game.land && ops && shownArmies.length > 0) {
    const land = game.land;
    const held = holders(game.state, land);
    const contacts = contactsOf(land, held, player);
    for (const a of shownArmies) {
      const drafting = a.id === armyId && draw !== 'none' && draw !== 'arrow';
      const shown = drafting && draw === 'sector' ? { ...a, sector: draft as string[] } : drafting && draw === 'line' ? { ...a, plan: 'line' as const, line: draft as number[], target: 0 } : a;
      const hops = shown.target ? targetHopsOf(land, shown.target, ops.targetSearchDepth) : undefined;
      // Only the parts of the line the army can get to, as it will carry the plan out.
      const picture = operationPicture(game.state, land, shown, held, contacts, hops, shown.plan === 'line' ? undefined : reachOf(game.state, land, shown, held));
      const far = (p: number) => (hops && hops[p]! >= 0 ? hops[p]! : 1 << 20);
      const from = !hops ? [] : picture.spearhead.length > 0 ? picture.spearhead : [...picture.front].sort((x, y) => far(x) - far(y) || x - y).slice(0, 3);
      mapPlans.push({ pairs: picture.contacts.map((c) => [c.own, c.foe]), line: shown.plan === 'line' ? shown.line : [], from, to: shown.target, selected: a.id === armyId, executing: a.executing });
    }
    if (draw === 'sector') marks = (draft as string[]).map((s) => land.provincesOfState[s]?.[0] ?? 0).filter((p) => p > 0);
  }
  const unitArmy = unit ? armyOfUnits(game.state).get(unit.id) : undefined;
  const onLoaded = (data: LoadedWorld) => {
    setLoaded(data);
    game.setWorld(data.world);
  };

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
          <button className={decisionsOpen ? 'active' : ''} data-testid="decisions-open" onClick={() => setDecisionsOpen(!decisionsOpen)}>{t('decisions.open')}</button>
          <button onClick={() => { game.save(); flash(t('app.saved')); }}>{t('app.save')}</button>
          <button onClick={() => flash(game.load() ? t('app.loaded') : t('app.noSave'))}>{t('app.load')}</button>
          <button onClick={() => { game.restart(); flash(t('app.restarted')); }}>{t('app.newGame')}</button>
        </div>
      </header>

      <main className="content">
        <EventsPanel state={game.state} land={game.land} player={player} issue={game.issue} decisionsOpen={decisionsOpen} />
        <MapCanvas plans={mapPlans} marks={marks} mode={mode} selected={selected} onSelect={pick} onLoaded={onLoaded} industry={industry} supply={supplyColours} units={mapUnits} route={route} onOrder={march} battles={battles.map((b) => b.province)} control={game.state.control} bases={mapBases} fleets={[...atSea.values()]} seaRoute={seaRoute} seaBattles={seaBattles.map((b) => b.sea)} convoyRoutes={mode === 'supply' ? seaLines.map((l) => l.route) : []} />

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

        {mode === 'supply' && (
          <div className="legend panel">
            {(['full', 'short', 'starving'] as const).map((k) => (
              <div key={k} className="legend-row">
                <span className="legend-swatch" style={{ background: `rgb(${SUPPLY_COLOURS[k].join(',')})` }} />
                {t(`supply.${k}`)}
              </div>
            ))}
            <div className="legend-row">{t('supply.routes')}</div>
            <div className="legend-row">
              <span className="legend-swatch" style={{ background: `rgb(${supplyColour(undefined, 0, 24).join(',')})` }} />
              {t('supply.room')}
            </div>
          </div>
        )}

        {game.ready && game.state.countries[player] && (
          <aside className="side right">
            <EconomyPanel state={game.state} player={player} onPlayer={setPlayer} stateName={stateName} issue={game.issue} land={game.land} baseName={baseName} seaName={seaName} fleetId={fleetId} onPickFleet={pickFleet} convoysInUse={seaLines.reduce((n, l) => n + l.convoys, 0)} airTarget={province?.state ?? ''} airfieldNames={game.airfieldNames}
              armies={game.land && (
                <ArmiesPanel
                  state={game.state}
                  land={game.land}
                  player={player}
                  issue={game.issue}
                  flash={flash}
                  armyId={armyId}
                  onPickArmy={(id) => { setArmyId(id); setDraw('none'); }}
                  here={here}
                  unit={unit}
                  draw={draw}
                  draft={draft}
                  onDraw={startDraw}
                  onFinishDraw={finishDraw}
                  placeName={placeName}
                />
              )}
            />
          </aside>
        )}

        <aside className="side">
          {game.land && (seaSelected > 0 || fleet) && (
            <NavyPanel
              state={game.state}
              land={game.land}
              player={player}
              sea={seaSelected}
              here={fleetsHere}
              fleet={fleet}
              seaName={seaName}
              baseName={baseName}
              onPick={pickFleet}
              onSail={sail}
              onHalt={() => fleet && game.issue({ type: 'fleet.sail', country: fleet.owner, fleet: fleet.id, path: [] })}
              battle={seaBattle}
            />
          )}
          {game.land && (selected > 0 || unit) && (
            <ArmyPanel
              portName={baseName}
              armyLabel={unitArmy ? armyName(unitArmy) : ''}
              supply={unit && game.land && supplyLines ? supplyLineOf(supplyLines, game.land, unit) : undefined}
              state={game.state}
              land={game.land}
              player={player}
              here={here}
              unit={unit}
              selectedProvince={selected}
              placeName={placeName}
              onPick={(id) => { setUnitId(id === unitId ? '' : id); setFleetId(''); }}
              onMarch={march}
              onStop={() => unit && game.issue({ type: 'unit.stop', country: unit.owner, unit: unit.id })}
              onLand={(by) => {
                if (!unit) return;
                const result = game.issue({ type: 'unit.land', country: unit.owner, unit: unit.id, target: selected, by });
                flash(result.ok ? t('landing.ordered') : result.reason);
              }}
              onCancelLanding={() => unit && game.issue({ type: 'unit.cancelLanding', country: unit.owner, unit: unit.id })}
              battle={battle}
            />
          )}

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
                      {occupier && (
                        <>
                          <dt>{t('province.occupied')}</dt>
                          <dd data-testid="province-occupier">{occupier.name}</dd>
                        </>
                      )}
                      <dt>{t('state.workshops')}</dt>
                      <dd data-testid="state-workshops">{region.workshops}</dd>
                      <dt>{t('state.arsenals')}</dt>
                      <dd data-testid="state-arsenals">{region.arsenals}</dd>
                      <dt>{t('state.slots')}</dt>
                      <dd>{t('state.slotsValue', { used: region.slots - freeSlots(game.state, region.id), slots: region.slots })}</dd>
                      <dt>{t('state.infrastructure')}</dt>
                      <dd>{t('state.infrastructureValue', { n: region.infrastructure, max: RULES.buildings.infrastructure.maxLevel })}</dd>
                      <dt>{t('state.shipyards')}</dt>
                      <dd>{region.shipyards ?? 0}</dd>
                      <dt>{t('state.forts')}</dt>
                      <dd data-testid="state-forts">{t('state.infrastructureValue', { n: region.forts ?? 0, max: RULES.buildings.fort.maxLevel })}</dd>
                      <dt>{t('state.antiAir')}</dt>
                      <dd>{t('state.infrastructureValue', { n: region.antiAir ?? 0, max: RULES.buildings.antiAir.maxLevel })}</dd>
                    </>
                  )}
                </dl>
                <TerrainEffects rules={TERRAIN_RULES} province={province} />
                {region && (
                  <div className="build">
                    {(['workshop', 'arsenal', 'shipyard', 'infrastructure', 'fort', 'antiAir'] as const).map((building) => {
                      const check = canBuild(building);
                      const why =
                        building === 'fort'
                          ? t('build.fortWhy', { n: (game.land?.rules.combat.fortDefencePerLevelMilli ?? 0) / 10, level: region.forts ?? 0, max: RULES.buildings.fort.maxLevel })
                          : building === 'antiAir'
                            ? t('build.antiAirWhy', { n: (game.land?.rules.combat.antiAirPerLevelMilli ?? 0) / 10, level: region.antiAir ?? 0, max: RULES.buildings.antiAir.maxLevel })
                            : '';
                      return (
                        <button
                          key={building}
                          disabled={!check.ok}
                          title={check.ok ? why : region.owner !== player ? t('build.notYours') : `${check.reason}${why ? `\n${why}` : ''}`}
                          onClick={() => game.issue({ type: 'construction.add', country: player, state: region.id, building })}
                        >
                          {t(`build.${building}`)}
                        </button>
                      );
                    })}
                  </div>
                )}
                {region && owner && region.owner !== player && game.state.countries[player] && (
                  <div className="build" title={t('war.why')}>
                    {atWar(game.state, player, region.owner) ? (
                      <button data-testid="make-peace" onClick={() => { game.issue({ type: 'diplomacy.makePeace', country: player, target: region.owner }); flash(t('war.peaceMade', { name: owner.name })); }}>
                        {t('war.peace', { name: owner.name })}
                      </button>
                    ) : (
                      <button className="danger" data-testid="declare-war" onClick={() => { game.issue({ type: 'diplomacy.declareWar', country: player, target: region.owner }); flash(t('war.declared', { name: owner.name })); }}>
                        {t('war.declare', { name: owner.name })}
                      </button>
                    )}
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
      {draw !== 'none' && <div className="notice draw-hint" data-testid="draw-hint">{t(draw === 'sector' ? 'ops.drawSectorHint' : draw === 'line' ? 'ops.drawLineHint' : 'ops.drawArrowHint')}</div>}
      {notice && <div className="notice" role="status">{notice}</div>}
    </div>
  );
}
