import { locale } from './lang/language';
import { useState } from 'react';
import { armyCapacity, collaborationCase, commandPower, enemiesOf, dateFromHour, formatDate, garrisonNeeds, hasAccess, occupationLawOf, fleetSize, poolMilli, sortedIds, supplyTable, volunteerLimits, type ArmyState, type BattleLog, type Command, type CommandResult, type EconomyRules, type GameState, type LandData } from '../sim';
import { ArtIcon } from './Art';
import { WarSummary } from './WarSummary';
import { Portrait } from './Portrait';
import { armyName, generalName } from './ArmiesPanel';
import { ACHIEVEMENTS, medalUrl, unlockedAchievements } from './achievements';
import type { Alert } from './alerts';
import { wt } from './lang/war.en';
import { en as EN_KEYS, t, type TextKey } from './lang/en';
import { checkOrder, tipFor } from './refusals';
import { countryName } from './names';

const pts = (milli: number) => Math.floor(milli / 1000);
const signed = (n: number) => (n > 0 ? `+${n}` : String(n));

/** Command power and what the selected army's general can be given for it. Shown in the war room and under the army's plan. */
const POOLS = ['army', 'navy', 'air'] as const;

/** The officer corps: experience in each service, then a portrait card for every general and admiral in post. */
function OfficerCorps({ state, land, player }: { state: GameState; land: LandData; player: string }) {
  const pools = land.rules.experiencePools;
  const generals = sortedIds(state.armies).map((id) => state.armies[id]!).filter((a) => a.owner === player);
  const admirals = sortedIds(state.fleets).map((id) => state.fleets[id]!).filter((f) => f.owner === player && f.admiral);
  return (
    <div className="officers" data-testid="officer-corps">
      <h3>{wt('officers.title')}</h3>
      {pools && (
        <div className="xp-dials">
          {POOLS.map((pool) => (
            <div key={pool} className="xp-dial" title={wt(`officers.xpWhy.${pool}`)}>
              <ArtIcon id={`experience${pool[0]!.toUpperCase()}${pool.slice(1)}`} big />
              <strong>{Math.floor(poolMilli(state, pools, player, pool) / 1000)}</strong>
              <small>{wt(`officers.xp.${pool}`)}</small>
            </div>
          ))}
        </div>
      )}
      <div className="officer-grid">
        {generals.map((a) => (
          <div key={a.id} className="officer-card" title={wt('officers.generalWhy', { army: armyName(a), n: a.units.length })}>
            <Portrait name={generalName(a)} small role={a.general.name ? undefined : 'general'} />
            <span className="officer-plate">{a.general.fieldMarshal && <span className="crown">♛</span>}{generalName(a)}</span>
            <small className="stars">{'★'.repeat(a.general.skill)}</small>
            <small className="muted">{armyName(a)}</small>
          </div>
        ))}
        {admirals.map((f) => (
          <div key={f.id} className="officer-card navy" title={wt('officers.admiralWhy', { n: fleetSize(f) })}>
            <Portrait name={f.admiral!.name} small />
            <span className="officer-plate">{f.admiral!.name}</span>
            <small className="stars">{'★'.repeat(f.admiral!.skill)}</small>
            <small className="muted">{wt('officers.fleet')}</small>
          </div>
        ))}
        {generals.length + admirals.length === 0 && <p className="muted">{wt('officers.none')}</p>}
      </div>
    </div>
  );
}

export function HighCommand({ state, land, player, army, issue, flash, onPlanLanding }: { state: GameState; land: LandData; player: string; army: ArmyState | undefined; issue: (c: Command) => CommandResult; flash: (text: string) => void; onPlanLanding?: () => void }) {
  const ops = land.rules.operations;
  const cmd = ops?.command;
  if (!ops || !cmd) return null;
  const have = commandPower(state, player);
  const run = (command: Command) => { const r = issue(command); if (!r.ok) flash(r.reason); };
  /** Why something costing this much command power is out of reach, or ''. */
  const short = (cost: number) => (have < cost ? wt('why.commandPower', { cost: pts(cost), have: pts(have) }) : '');
  const day = Math.floor(state.hour / 24);
  const landings = land.rules.landings;
  return (
    <div data-testid="high-command">
      <h3>{wt('command.title')}</h3>
      <p title={wt('command.powerWhy', { daily: (cmd.dailyMilli / 1000).toFixed(1) })} data-testid="command-power"><ArtIcon id="commandPower" />{wt('command.power', { n: pts(have), max: pts(cmd.maxMilli) })}</p>
      {!army && <p className="muted">{wt('command.pick')}</p>}
      {army && (
        <div className="build">
          {army.general.fieldMarshal ? (
            <span className="good" data-testid="is-marshal">{wt('command.marshal')}</span>
          ) : (
            <button data-testid="promote" disabled={have < cmd.promoteCostMilli} title={tipFor(short(cmd.promoteCostMilli), wt('command.promoteWhy', { units: armyCapacity(land, { general: { fieldMarshal: true } }), base: ops.maxUnitsPerArmy, atk: cmd.marshalAttackMilli / 10, def: cmd.marshalDefenceMilli / 10 }))} onClick={() => run({ type: 'army.promote', country: player, army: army.id })}>
              {wt('command.promote', { cost: pts(cmd.promoteCostMilli) })}
            </button>
          )}
          {army.order ? (
            <span data-testid="army-order">{wt('command.orderActive', { name: wt(`order.${army.order}`), days: Math.max(0, (army.orderUntilDay ?? day) - day) })}</span>
          ) : (
            Object.keys(cmd.orders).sort().map((id) => {
              const o = cmd.orders[id]!;
              return (
                <button key={id} data-testid={`order-${id}`} disabled={have < o.costMilli} title={tipFor(short(o.costMilli), wt(`order.${id}.why`, { n: (o.attackMilli ?? o.defenceMilli ?? o.planningSpeedMilli ?? 0) / 10, days: o.days }))} onClick={() => run({ type: 'army.order', country: player, army: army.id, order: id })}>
                  {wt('command.order', { name: wt(`order.${id}`), cost: pts(o.costMilli) })}
                </button>
              );
            })
          )}
          {ops.traits && (army.general.traits?.length ?? 0) < cmd.maxTraits && (
            <select value="" data-testid="teach-trait" disabled={have < cmd.traitCostMilli} title={short(cmd.traitCostMilli)} onChange={(e) => e.target.value && run({ type: 'army.trait', country: player, army: army.id, trait: e.target.value })}>
              <option value="">{wt('command.teach', { cost: pts(cmd.traitCostMilli) })}</option>
              {Object.keys(ops.traits).sort().filter((id) => !army.general.traits?.includes(id)).map((id) => <option key={id} value={id}>{wt(`trait.${id}`)}</option>)}
            </select>
          )}
          {onPlanLanding && landings && (
            <button data-testid="plan-landing" title={wt('landing.planWhy', { convoys: landings.convoysPerLanding, days: landings.seaPrepDays })} onClick={onPlanLanding}>{wt('landing.plan')}</button>
          )}
        </div>
      )}
    </div>
  );
}

interface Props {
  /** The screen's title and close button, drawn by the app. */
  head?: React.ReactNode;
  state: GameState;
  land: LandData;
  rules: EconomyRules;
  player: string;
  army: ArmyState | undefined;
  alerts: Alert[];
  battles: BattleLog;
  issue: (c: Command) => CommandResult;
  flash: (text: string) => void;
  placeName: (province: number) => string;
  onSelect: (province: number) => void;
  onPlanLanding: () => void;
}

/** Merchant convoys and the arms this country is sending abroad, with a way to stop each stream. */
function Shipping({ state, land, player, name, run }: { state: GameState; land: LandData; player: string; name: (id: string) => string; run: (command: Command, done?: string) => void }) {
  const me = state.countries[player]!;
  let armies = 0;
  for (const line of supplyTable(state, land, new Set([player])).values()) if (line.link === 'sea') armies += line.convoys;
  const equipment = (id: string) => (`equipment.${id}` in EN_KEYS ? t(`equipment.${id}` as TextKey) : id);
  const n = (x: number) => x.toLocaleString(locale());
  const way = (s: { link?: string; convoys?: number }) => (s.link === 'sea' ? wt('shipping.way.sea', { convoys: s.convoys ?? 0 }) : s.link === 'none' ? wt('shipping.way.none') : s.link === 'land' ? wt('shipping.way.land') : '');
  return (
    <div data-testid="shipping">
      <h3>{wt('shipping.title')}</h3>
      <p title={wt('shipping.convoysWhy', { sunk: n(me.convoysSunk) })}>{wt('shipping.convoys', { n: n(me.convoys), armies: n(Math.min(armies, me.convoys)), free: n(Math.max(0, me.convoys - armies)) })}</p>
      {(me.lendLease ?? []).length === 0 ? <p className="muted">{wt('shipping.none')}</p> : (
        <ul data-testid="shipments">
          {me.lendLease!.map((s, i) => (
            <li key={`${s.to}|${s.equipment}`}>
              {s.raw
                ? wt('shipping.shipmentRaw', { resource: `resource.${s.equipment}` in EN_KEYS ? t(`resource.${s.equipment}` as TextKey) : s.equipment, name: name(s.to), left: n(s.left), daily: n(s.daily), delivered: n(s.delivered), lost: n(s.lost) })
                : wt('shipping.shipment', { equipment: equipment(s.equipment), name: name(s.to), left: n(s.left), daily: n(s.daily), delivered: n(s.delivered), lost: n(s.lost) })}
              {s.link ? ` (${way(s)})` : ''}{' '}
              <button aria-label={wt('shipping.stop')} title={wt('shipping.stop')} onClick={() => run({ type: 'diplomacy.stopLendLease', country: player, index: i })}>✕</button>
            </li>
          ))}
        </ul>
      )}
    </div>
  );
}

/** One place for what a war leader watches: alerts, the high command, occupied land, volunteers, access, battles, achievements. */
export function WarRoomPanel({ head, state, land, rules, player, army, alerts, battles, issue, flash, placeName, onSelect, onPlanLanding }: Props) {
  const [target, setTarget] = useState('');
  const me = state.countries[player]!;
  const name = (id: string) => countryName(state, id);
  const run = (command: Command, done?: string) => { const r = issue(command); flash(r.ok ? done ?? '' : r.reason); };
  const peace = land.peace;
  const laws = peace?.occupation.laws;
  const law = peace ? occupationLawOf(peace, me) : '';
  const need = peace ? garrisonNeeds(state, peace, player) : { total: 0, states: {} };
  const vol = volunteerLimits(state, land, player);
  const today = Math.floor(state.hour / 24);
  // Foreign land the player rules: held from an enemy, or taken at a peace and not yet settled.
  const ruled = sortedIds(state.occupation).filter((id) => state.occupation[id]!.occupier === player && state.states[id]!.core !== player);
  const avg = (key: 'resistanceMilli' | 'complianceMilli') => (ruled.length === 0 ? 0 : Math.floor(ruled.reduce((n, id) => n + state.occupation[id]![key], 0) / ruled.length));
  const collab = peace?.occupation.collaboration;
  const all = state.diplomacy.collaboration ?? {};
  const mine = Object.keys(all).filter((id) => all[id] === player).sort();
  const theirs = all[player];
  const cases = collab && peace
    ? enemiesOf(state, player).sort()
        .filter((id) => all[id] === undefined)
        .map((id) => ({ id, held: collaborationCase(state, land, peace, player, id), check: checkOrder(state, { type: 'occupation.collaborate', country: player, target: id }, rules, land) }))
        .filter((c) => c.held.states > 0)
    : [];
  const hosts: Record<string, number> = {};
  const exiles: Record<string, number> = {};
  const loose: string[] = [];
  const inArmy = new Set<string>();
  for (const id in state.armies) for (const u of state.armies[id]!.units) inArmy.add(u);
  for (const id of sortedIds(state.units)) {
    const u = state.units[id]!;
    if (u.volunteerOf === player) hosts[u.owner] = (hosts[u.owner] ?? 0) + 1;
    if (u.owner === player && u.exileOf) exiles[u.exileOf] = (exiles[u.exileOf] ?? 0) + 1;
    if (u.owner === player && !u.volunteerOf && !u.exileOf && !inArmy.has(id)) loose.push(id);
  }
  const fighting = new Set<string>();
  for (const war of state.wars) for (const side of war.split('|')) fighting.add(side);
  const others = sortedIds(state.countries).filter((id) => id !== player && sortedIds(state.states).some((s) => state.states[s]!.owner === id)).sort((a, b) => name(a).localeCompare(name(b), 'en'));
  const canSend = Math.max(0, Math.min(vol.limit - vol.abroad, loose.length));
  const iMayCross = others.filter((id) => hasAccess(state, player, id) && (state.diplomacy.accessGrants ?? []).includes(`${player}>${id}`));
  const have = new Set(unlockedAchievements());
  const date = (hour: number) => formatDate(dateFromHour(hour)).split(', ')[1];
  return (
    <section className="panel war-room" data-testid="war-room">
      {head ?? <h2>{wt('war.title')}</h2>}
      <div className="figures">
        <div className="figure" title={wt('war.fig.armiesWhy')}><strong>{Object.values(state.armies).filter((a) => a.owner === player).length}</strong><small>{wt('war.fig.armies')}</small></div>
        <div className="figure" title={wt('war.fig.formationsWhy')}><strong>{Object.values(state.units).filter((u) => u.owner === player).length}</strong><small>{wt('war.fig.formations')}</small></div>
        <div className={`figure${battles.records.some((b) => b.endHour < 0 && (b.attacker === player || b.defender === player)) ? ' warn' : ''}`} title={wt('war.fig.battlesWhy')}><strong>{battles.records.filter((b) => b.endHour < 0 && (b.attacker === player || b.defender === player)).length}</strong><small>{wt('war.fig.battles')}</small></div>
      </div>
      <h3>{wt('alerts.title')}</h3>
      {alerts.length === 0 ? <p className="muted">{wt('alerts.none')}</p> : <ul className="alerts" data-testid="alerts">{alerts.map((a, i) => <li key={`${a.id}${i}`}>{a.text}</li>)}</ul>}
      <WarSummary state={state} land={land} battles={battles} player={player} />
      <OfficerCorps state={state} land={land} player={player} />
      <HighCommand state={state} land={land} player={player} army={army} issue={issue} flash={flash} onPlanLanding={army ? onPlanLanding : undefined} />
      <Shipping state={state} land={land} player={player} name={name} run={run} />
      {laws && (
        <div data-testid="occupation">
          <h3>{wt('occupation.title')}</h3>
          <label className="play-as">
            {wt('occupation.law')}
            <select value={law} data-testid="occupation-law" onChange={(e) => run({ type: 'occupation.setLaw', country: player, law: e.target.value })}>
              {Object.keys(laws).map((id) => <option key={id} value={id}>{wt(`occupation.law.${id}`)}</option>)}
            </select>
          </label>
          {laws[law] && <p className="hint">{wt('occupation.lawWhy', { res: `${signed(laws[law]!.targetMilli / 10)}%`, comp: signed((peace!.occupation.complianceDailyMilli + laws[law]!.complianceDailyMilli) / 10), yield: laws[law]!.yieldMilli / 10, men: laws[law]!.garrisonPerMillion })}</p>}
          {need.total === 0 && ruled.length === 0 ? <p className="muted">{wt('occupation.none')}</p> : (
            <>
              <p title={wt('occupation.garrisonWhy')} data-testid="garrison" className={(me.garrison ?? 0) * 10 < need.total * 9 ? 'bad' : ''}>
                {wt('occupation.garrison', { have: (me.garrison ?? 0).toLocaleString(locale()), need: need.total.toLocaleString(locale()), states: Object.keys(need.states).length })}
              </p>
              <p data-testid="occupation-summary" style={{ cursor: 'help' }} title={wt('occupation.summaryWhy', { sabotage: (peace!.occupation.sabotage?.fromMilli ?? 1000) / 10, uprising: peace!.occupation.uprisingMilli / 10 })}>
                {wt('occupation.summary', { states: ruled.length, res: Math.round(avg('resistanceMilli') / 10), comp: Math.round(avg('complianceMilli') / 10), hit: ruled.filter((id) => { const d = state.occupation[id]!.sabotageDay; return d !== undefined && today - d <= 30; }).length })}
              </p>
            </>
          )}
          {collab && (cases.length > 0 || mine.length > 0 || theirs !== undefined) && (
            <div data-testid="collaboration">
              <h3 style={{ cursor: 'help' }} title={wt('occupation.collab.why', { share: collab.minShareMilli / 10, comp: collab.minComplianceMilli / 10, cost: pts(collab.costMandateMilli), res: `${signed(collab.targetMilli / 10)}%`, garrison: collab.garrisonMilli / 10, surrender: collab.surrenderMilli / 10, puppet: collab.puppetCostMilli / 10 })}>{wt('occupation.collab.title')}</h3>
              {mine.map((id) => <p key={id} className="good">{wt('occupation.collab.have', { name: name(id) })}</p>)}
              {theirs !== undefined && <p className="bad">{wt('occupation.collab.theirs', { by: name(theirs) })}</p>}
              {cases.map(({ id, held, check }) => (
                <div key={id} className="build">
                  <span>{wt('occupation.collab.case', { name: name(id), share: Math.floor(held.shareMilli / 10), comp: Math.floor(held.complianceMilli / 10) })}</span>
                  <button data-testid="collaborate" disabled={!check.ok} title={check.ok ? '' : check.reason} onClick={() => run({ type: 'occupation.collaborate', country: player, target: id }, wt('occupation.collab.done', { name: name(id) }))}>{wt('occupation.collab.set', { name: name(id), cost: pts(collab.costMandateMilli) })}</button>
                </div>
              ))}
            </div>
          )}
        </div>
      )}
      {land.rules.wartime && (
        <div data-testid="volunteers">
          <h3>{wt('volunteers.title')}</h3>
          <p title={wt('volunteers.limitWhy', { per: land.rules.wartime.volunteers.ownPerVolunteer, max: land.rules.wartime.volunteers.maxFormations })}>{wt('volunteers.limit', vol)}</p>
          <label className="play-as">
            <select value={target} data-testid="diplomacy-target" onChange={(e) => setTarget(e.target.value)}>
              <option value="">—</option>
              {others.map((id) => <option key={id} value={id}>{name(id)}{fighting.has(id) ? ' ⚔' : ''}</option>)}
            </select>
          </label>
          {target !== '' && (
            <div className="build">
              {(() => {
                const units = loose.slice(0, Math.max(1, canSend));
                const check = checkOrder(state, { type: 'volunteers.send', country: player, target, units }, rules, land);
                return <button data-testid="send-volunteers" disabled={!check.ok} title={check.ok ? '' : check.reason} onClick={() => run({ type: 'volunteers.send', country: player, target, units }, wt('volunteers.sent', { name: name(target) }))}>{wt('volunteers.send', { n: units.length, name: name(target) })}</button>;
              })()}
              {(() => {
                const check = checkOrder(state, { type: 'access.ask', country: player, target }, rules, land);
                return <button data-testid="ask-access" disabled={!check.ok} title={check.ok ? '' : check.reason} onClick={() => run({ type: 'access.ask', country: player, target }, wt('access.granted'))}>{wt('access.ask', { name: name(target) })}</button>;
              })()}
              {(state.diplomacy.accessGrants ?? []).includes(`${target}>${player}`) ? (
                <button data-testid="revoke-access" onClick={() => run({ type: 'access.grant', country: player, target, on: false })}>{wt('access.revoke', { name: name(target) })}</button>
              ) : (
                <button data-testid="grant-access" onClick={() => run({ type: 'access.grant', country: player, target, on: true }, wt('access.granted'))}>{wt('access.give', { name: name(target) })}</button>
              )}
            </div>
          )}
          {Object.keys(hosts).sort().map((id) => (
            <button key={id} onClick={() => run({ type: 'volunteers.recall', country: player, target: id })}>{wt('volunteers.recall', { name: name(id), n: hosts[id]! })}</button>
          ))}
          <p className="muted">{wt('access.have', { names: iMayCross.length > 0 ? iMayCross.map(name).join(', ') : wt('access.none') })}</p>
          {Object.keys(exiles).length > 0 && <p data-testid="exiles">{wt('exile.hosting', { list: Object.keys(exiles).sort().map((id) => wt('exile.entry', { name: name(id), n: exiles[id]! })).join(', ') })}</p>}
        </div>
      )}
      <h3>{wt('battles.title')}</h3>
      {battles.records.length === 0 ? <p className="muted">{wt('battles.none')}</p> : (
        <ul className="battle-log" data-testid="battle-log">
          {[...battles.records].reverse().filter((b) => b.attacker === player || b.defender === player).slice(0, 12).map((b) => {
            const values = { attacker: name(b.attacker), defender: name(b.defender), place: placeName(b.province) };
            const won = b.endHour >= 0 && b.holder === b.attacker;
            const mine = (b.attacker === player) === won;
            return (
              <li key={`${b.province}|${b.startHour}|${b.attacker}`} className={b.endHour < 0 ? '' : mine ? 'good' : 'bad'} title={wt('battles.sizes', { a: b.attackers, d: b.defenders })} onClick={() => onSelect(b.province)}>
                <span className="muted">{date(b.endHour >= 0 ? b.endHour : b.startHour)}</span> {wt(b.endHour < 0 ? 'battles.on' : won ? 'battles.won' : 'battles.held', values)}
              </li>
            );
          })}
        </ul>
      )}
      <h3>{wt('achievements.title')} <span className="muted">{wt('achievements.count', { n: ACHIEVEMENTS.filter((a) => have.has(a.id)).length, all: ACHIEVEMENTS.length })}</span></h3>
      <ul className="achievements" data-testid="achievements">
        {ACHIEVEMENTS.map((a) => <li key={a.id} className={have.has(a.id) ? 'good' : 'muted locked'} title={wt(`achievement.${a.id}.text`)}><img className="medal" src={medalUrl(a.id)} alt="" aria-hidden="true" loading="lazy" /> {wt(`achievement.${a.id}`)}</li>)}
      </ul>
    </section>
  );
}
