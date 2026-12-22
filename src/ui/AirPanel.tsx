import { Brief3Icon } from './Brief3Icon';
import { locale } from './lang/language';
import { airfieldCapacity, airfieldLoad, atomicInterceptMilli, checkAtomicStrike, checkWingForm, deployDaysLeft, checkMissileLaunch, currentAirBattles, rebaseHours, dateFromHour, formatDate, acesOf, planeTotals, sortedIds, wingSkill, withinKm, type Command, type CommandResult, type GameState, type LandData, type Mission, type WingState } from '../sim';
import { useState } from 'react';
import { t, type TextKey } from './lang/en';
import { AIR_RULES } from './useGame';
import { EquipmentPicture } from './Art';
import { wt } from './lang/war.en';
import { firstReason, plainReason, tipFor } from './refusals';
import { countryName as nameOf } from './names';

interface Props {
  state: GameState;
  player: string;
  issue: (command: Command) => CommandResult;
  land: LandData | undefined;
  stateName: (id: string) => string;
  /** The state picked on the map, or '' when none is. Missions are flown over it. */
  target: string;
  /** The 1936 airfields on record in each state. */
  airfieldNames: Record<string, string[]>;
}

export function wingStatus(wing: WingState, stateName: (id: string) => string, deploying = 0): string {
  if (deploying > 0 && wing.ferrying) return t('air.rebasing', { base: stateName(wing.base), days: deploying });
  if (deploying > 0) return t('air.deploying', { base: stateName(wing.base), days: deploying });
  return wing.mission === 'rest' ? t('air.resting', { base: stateName(wing.base) }) : t(`air.flying.${wing.mission}` as TextKey, { target: stateName(wing.target), base: stateName(wing.base) });
}

/** The country's aircraft by type, its airfields, and its wings with the mission each is flying. */
export function AirPanel({ state, player, issue, land, stateName, target, airfieldNames }: Props) {
  const wings = sortedIds(state.wings).map((id) => state.wings[id]!).filter((w) => w.owner === player);
  const totals = planeTotals(state, player);
  const fields = sortedIds(state.airfields).filter((id) => state.states[id]?.owner === player);
  const battles = currentAirBattles(state, AIR_RULES).filter((b) => b.sides.some((s) => s.country === player));
  const inRange = (wing: WingState) => !!land && target !== '' && withinKm(land, wing.base, target, AIR_RULES.planes[wing.type]?.rangeKm ?? 0);
  const fly = (wing: WingState, mission: Mission) => issue({ type: 'wing.mission', country: player, wing: wing.id, mission, target: mission === 'rest' ? '' : target });
  const [only, setOnly] = useState('');
  const types = [...new Set(wings.map((w) => w.type))].sort();
  const ofType = (w: WingState) => !types.includes(only) || w.type === only;
  const reach = wings.filter((w) => w.planes > 0 && ofType(w) && inRange(w) && deployDaysLeft(state, w) === 0);
  const atomic = AIR_RULES.atomic;
  const missileRules = AIR_RULES.missiles;
  const missiles = missileRules ? state.countries[player]?.stockpile[missileRules.equipment] ?? 0 : 0;
  const salvo = missileRules ? Math.min(missiles, missileRules.maxSalvo) : 0;
  const missileWhy = missileRules && land && target !== '' && salvo > 0 ? plainReason(checkMissileLaunch(state, land, player, target, salvo), 'missile.launch') : '';
  const bombs = atomic ? state.countries[player]?.stockpile[atomic.equipment] ?? 0 : 0;
  const strikes = (state.atomicStrikes ?? []).filter((s) => s.country === player || s.victim === player).slice(-5).reverse();
  const xp = AIR_RULES.experience;
  const acesText = () => ({ attack: (xp?.aces.attackMilli ?? 0) / 10, perWing: xp?.aces.maxPerWing ?? 0, perCountry: xp?.aces.maxPerCountry ?? 0, below: (xp?.aces.atRiskBelowMilli ?? 0) / 10 });
  const countryName = (id: string) => nameOf(state, id);
  return (
    <div data-testid="air">
      <div className="palette planes">
        {Object.keys(AIR_RULES.planes).map((id) => (
          <div key={id} className="figure plane" title={t(`plane.${id}.why` as TextKey, { range: AIR_RULES.planes[id]!.rangeKm, naval: AIR_RULES.planes[id]!.naval ?? 0 })}>
            <EquipmentPicture id={id} />
            <strong data-testid={`planes-${id}`}>{(totals[id] ?? 0).toLocaleString(locale())}</strong>
            <small>{t(`plane.${id}.many` as TextKey)}</small>
          </div>
        ))}
      </div>
      <table className="ledger">
        <tbody>
          <tr title={t('air.inStoreWhy', { percent: AIR_RULES.reinforceDailyMilli / 10, wing: AIR_RULES.wingSize, days: AIR_RULES.deployDays ?? 0 })}>
            <th>{t('air.inStore')}</th>
            <td>{Object.keys(AIR_RULES.planes).reduce((n, id) => n + (state.countries[player]?.stockpile[id] ?? 0), 0).toLocaleString(locale())}</td>
          </tr>
          {AIR_RULES.experience && (
            <tr title={t('air.acesWhy', acesText())}>
              <th>{t('air.acesTotal')}</th>
              <td data-testid="aces-total">{acesOf(state, player)}</td>
            </tr>
          )}
          {atomic && (bombs > 0 || strikes.length > 0) && (
            <tr title={t('air.atomicStockWhy')}>
              <th>{t('air.atomicStock')}</th>
              <td data-testid="atomic-stock">{bombs.toLocaleString(locale())}</td>
            </tr>
          )}
          {missileRules && missiles > 0 && (
            <tr title={t('air.missileStockWhy', { range: missileRules.rangeKm })}>
              <th>{t('air.missileStock')}</th>
              <td data-testid="missile-stock">{missiles.toLocaleString(locale())}</td>
            </tr>
          )}
        </tbody>
      </table>
      {missileRules && salvo > 0 && target !== '' && (
        <div className="build">
          <button
            disabled={missileWhy !== ''}
            title={missileWhy !== '' ? missileWhy : t('air.missileWhy', { damage: missileRules.damageMilliPerMissile / 10, max: (AIR_RULES.bombing?.maxDamageMilli ?? 0) / 10 })}
            onClick={() => issue({ type: 'missile.launch', country: player, target, count: salvo })}
            data-testid="missile-launch"
          >
            {t('air.missileLaunch', { n: salvo })}
          </button>
        </div>
      )}
      {strikes.length > 0 && (
        <>
          <h2>{t('air.atomicRecord')}</h2>
          {strikes.map((s) => {
            const values = { when: formatDate(dateFromHour(s.hour)), who: countryName(s.country), victim: countryName(s.victim), place: stateName(s.state) };
            return <p key={`${s.hour}-${s.state}`} className={s.victim === player ? 'bad' : ''} data-testid="atomic-strike">{t(s.hit ? 'air.atomicHit' : 'air.atomicStopped', values)}</p>;
          })}
        </>
      )}
      {battles.map((b) => (
        <p key={b.state} className="bad" data-testid="air-battle" title={t('air.battleWhy', { per: AIR_RULES.combat.planesLostPer1000Attack, men: AIR_RULES.combat.manpowerPerPlaneLost ?? 0, guns: (AIR_RULES.combat.antiAirLossPer10000 ?? 0) / 100, cap: (AIR_RULES.combat.maxDailyLossMilli ?? 1000) / 10 })}>
          {t('air.battle', { place: stateName(b.state), lost: b.sides.find((s) => s.country === player)?.losses ?? 0, downed: b.sides.filter((s) => s.country !== player).reduce((n, s) => n + s.losses, 0) })}
        </p>
      ))}
      <details className="fold">
      <summary><h2>{t('air.airfields')} <small className="muted">{fields.length}</small></h2></summary>
      <ul className="queue">
        {fields.map((id) => (
          <li key={id} className="queue-head" title={t('air.airfieldWhy', { per: AIR_RULES.planesPerAirfieldLevel })}>
            <span>
              {stateName(id)}
              <small className="muted" data-testid="airfield-names"> {airfieldNames[id] ? airfieldNames[id]!.join(', ') : t('air.airfieldAssumed')}</small>
            </span>
            <span className="muted">{t('air.airfieldLoad', { level: state.airfields[id]!, load: airfieldLoad(state, id), room: airfieldCapacity(state, AIR_RULES, id) })}</span>
          </li>
        ))}
      </ul>
      </details>
      <h2>{t('air.wings')}</h2>
      {land && Object.keys(AIR_RULES.planes).sort().map((plane) => {
        const base = sortedIds(state.airfields).find((id) => checkWingForm(state, land, player, plane, id) === '');
        const type = t(`plane.${plane}` as TextKey);
        // Nothing in store: no button. Something in store but no wing to be had from it: the button says what is in the way.
        if (!base && (state.countries[player]?.stockpile[plane] ?? 0) <= 0) return null;
        const why = base ? '' : fields[0] === undefined ? wt('why.noAirfield') : plainReason(checkWingForm(state, land, player, plane, fields[0]), 'wing.form');
        return (
          <div className="build" key={plane}>
            <button className="with-picture" disabled={!base} title={base ? t('air.formWingWhy', { wing: AIR_RULES.wingSize, type, base: stateName(base), days: AIR_RULES.deployDays ?? 0 }) : why} onClick={() => base && issue({ type: 'wing.form', country: player, plane, base })} data-testid={`wing-form-${plane}`}>
              <EquipmentPicture id={plane} small />
              {t('air.formWing', { type })}
            </button>
          </div>
        );
      })}
      {wings.length === 0 && <p className="muted">{t('air.none')}</p>}
      {wings.length > 0 && (
        <div className="build">
          <p className="muted" data-testid="air-target">{target === '' ? t('air.pickState') : t('air.target', { place: stateName(target), n: reach.length })}</p>
          {types.length > 1 && (
            <select value={types.includes(only) ? only : ''} aria-label={wt('air.typeFilter')} title={wt('air.typeFilter')} onChange={(e) => setOnly(e.target.value)} data-testid="air-type">
              <option value="">{wt('air.typeAll')}</option>
              {types.map((id) => <option key={id} value={id}>{t(`plane.${id}.many` as TextKey)}</option>)}
            </select>
          )}
          <button
            disabled={reach.length === 0}
            title={reach.length > 0 ? '' : target === '' ? t('air.pickState') : wt('why.noWingReach')}
            onClick={() => { for (const w of reach) fly(w, AIR_RULES.planes[w.type]!.missions[0]!); }}
            data-testid="air-send-all"
          >
            {t('air.sendAll')}
          </button>
          <button onClick={() => { for (const w of wings) if (ofType(w) && w.mission !== 'rest') fly(w, 'rest'); }} data-testid="air-rest-all">{t('air.restAll')}</button>
        </div>
      )}
      <ul className="queue">
        {wings.filter(ofType).map((wing) => (
          <li key={wing.id} data-testid="wing">
            <div className="queue-head">
              <EquipmentPicture id={wing.type} small />
              <strong>{t('air.wingName', { type: t(`plane.${wing.type}` as TextKey), n: Number(wing.id.slice(1)) })}</strong>
              <span className={wing.planes < wing.size ? 'bad' : 'muted'}>{t('air.strength', { planes: wing.planes, size: wing.size })}</span>
            </div>
            <div className="bar"><div style={{ width: `${wing.size > 0 ? Math.min(100, (wing.planes * 100) / wing.size) : 0}%` }} /></div>
            <p data-testid="wing-status">{wingStatus(wing, stateName, deployDaysLeft(state, wing))}</p>
            {xp && (() => {
              const skill = wingSkill(AIR_RULES, wing);
              return (
                <p className="muted" data-testid="wing-experience">
                  <span title={t('air.experienceWhy', { gain: xp.gainPerDayMilli / 10, levels: xp.levels.map((_, i) => t(`air.level.${i}` as TextKey)).join(', '), bonus: skill.levelMilli / 10 })}>
                    {t('air.experience', { level: t(`air.level.${skill.level}` as TextKey), percent: Math.floor((wing.experienceMilli ?? 0) / 10) })}
                  </span>
                  {(wing.aces ?? 0) > 0 && <span title={t('air.acesWhy', acesText())} data-testid="wing-aces"> · {t('air.aces', { n: wing.aces ?? 0 })}</span>}
                </p>
              );
            })()}
            <div className="build">
              {AIR_RULES.planes[wing.type]!.missions.map((mission) => (
                <button key={mission} disabled={!inRange(wing) || deployDaysLeft(state, wing) > 0} title={tipFor(firstReason([target === '', t('air.pickState')], [deployDaysLeft(state, wing) > 0, wt('why.deploying', { days: deployDaysLeft(state, wing) })], [!inRange(wing), t('air.outOfRange', { range: AIR_RULES.planes[wing.type]!.rangeKm })]), t(`air.missionWhy.${mission}` as TextKey))} onClick={() => fly(wing, mission)} data-testid="wing-fly">
                  <Brief3Icon id={`airmission-${mission.replace(/[A-Z]/g, (c) => `_${c.toLowerCase()}`)}`} />{t(`air.mission.${mission}` as TextKey)}
                </button>
              ))}
              <button disabled={wing.mission === 'rest'} title={wing.mission === 'rest' ? wt('why.resting') : ''} onClick={() => fly(wing, 'rest')}><Brief3Icon id="airmission-rest" />{t('air.rest')}</button>
              {atomic && land && bombs > 0 && atomic.carriers.includes(wing.type) && (() => {
                const why = target === '' ? t('air.pickState') : plainReason(checkAtomicStrike(state, land, player, wing.id, target), 'wing.atomicStrike');
                const chance = why === '' ? atomicInterceptMilli(state, land, player, wing, target) / 10 : 0;
                return (
                  <button
                    className="danger"
                    disabled={why !== ''}
                    title={why !== '' ? why : t('air.atomicWhy', { destroy: atomic.destroyMilli / 10, infra: atomic.infrastructureLost, field: atomic.airfieldLost, strength: atomic.strengthLossMilli / 10, chance })}
                    onClick={() => issue({ type: 'wing.atomicStrike', country: player, wing: wing.id, target })}
                    data-testid="wing-atomic"
                  >
                    {t('air.atomicDrop')}
                  </button>
                );
              })()}
              <label className="play-as" title={t('air.moveToWhy', { base: AIR_RULES.rebase?.baseHours ?? 0, perDay: AIR_RULES.rebase?.kmPerDay ?? 0 })}>
                {t('air.moveTo')}
                <select value={wing.base} onChange={(e) => issue({ type: 'wing.rebase', country: player, wing: wing.id, base: e.target.value })} data-testid="wing-base">
                  {fields.map((id) => (
                    <option key={id} value={id} disabled={id !== wing.base && airfieldLoad(state, id) + wing.size > airfieldCapacity(state, AIR_RULES, id)} title={id !== wing.base && airfieldLoad(state, id) + wing.size > airfieldCapacity(state, AIR_RULES, id) ? wt('why.fieldFull') : ''}>{id === wing.base || !land ? stateName(id) : t('air.rebaseOption', { name: stateName(id), days: Math.max(1, Math.ceil(rebaseHours(land, AIR_RULES, wing.base, id) / 24)) })}{id !== wing.base && airfieldLoad(state, id) + wing.size > airfieldCapacity(state, AIR_RULES, id) ? ` (${wt('why.full')})` : ''}</option>
                  ))}
                </select>
              </label>
            </div>
          </li>
        ))}
      </ul>
      <p className="hint">{t('air.note')}</p>
    </div>
  );
}
