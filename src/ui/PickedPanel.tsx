import { useState } from 'react';
import { armyOfUnits, sortedIds, type Battle, type Command, type CommandResult, type GameState, type LandData, type UnitState } from '../sim';
import { sound } from './audio/sound';
import { armyName } from './ArmiesPanel';
import { BattleReport, unitName } from './ArmyPanel';
import { designName } from './FormationsPanel';
import { CloseButton } from './Hud';
import { t } from './lang/en';
import { wt } from './lang/war.en';
import { fitIntoArmy, newArmyFrom, nextArmy } from './selection';

interface Props {
  state: GameState;
  land: LandData | undefined;
  player: string;
  /** The picked formations, all the player's and alive. */
  group: UnitState[];
  unitId: string;
  placeName: (province: number) => string;
  /** The battle the picked formations are in, if any. */
  battle: Battle | undefined;
  issue: (command: Command) => CommandResult;
  flash: (text: string) => void;
  /** Picks these formations instead (none lets go of all). */
  onPick: (ids: string[]) => void;
  onPutIn: (army: string, ids: string[]) => void;
  /** A new army was raised from the pick. */
  onRaised: (army: string) => void;
}

/** Several formations picked at once: narrowing the pick down (ticks, half, one kind), halting them, and putting them into armies. */
export function PickedPanel({ state, land, player, group, unitId, placeName, battle, issue, flash, onPick, onPutIn, onRaised }: Props) {
  const [ticked, setTicked] = useState<string[]>([]);
  const ids = group.map((u) => u.id);
  const marked = ids.filter((id) => ticked.includes(id));
  const ops = land?.rules.operations;
  const kinds = [...new Set(group.map((u) => u.formation))].sort().map((kind) => ({ kind, ids: group.filter((u) => u.formation === kind).map((u) => u.id) }));
  const inArmy = armyOfUnits(state);
  const armies = sortedIds(state.armies).map((id) => state.armies[id]!).filter((a) => a.owner === player);
  const keep = (next: string[]) => { setTicked([]); sound.play('select'); onPick(next); };
  return (
    <section className="panel army picked" data-testid="picked-panel">
      <div className="screen-head">
        <h1>{t('select.count', { n: group.length })}</h1>
        <CloseButton onClose={() => onPick([])} />
      </div>
      {battle && land && <BattleReport state={state} land={land} player={player} battle={battle} placeName={placeName} />}
      <p className="muted">{t('select.hint')}</p>
      <ul className="units picked-list">
        {group.map((u) => (
          <li key={u.id}>
            <input type="checkbox" checked={marked.includes(u.id)} aria-label={wt('select.tick', { name: unitName(state, u) })} data-testid="picked-tick" onChange={() => setTicked(marked.includes(u.id) ? marked.filter((id) => id !== u.id) : [...marked, u.id])} />
            <button className={u.id === unitId ? 'active' : ''} title={wt('select.onlyThis')} onClick={() => keep([u.id])}>
              <span>{unitName(state, u)}</span>
              <span className="muted">{placeName(u.province)}{inArmy.has(u.id) ? ` · ${armyName(inArmy.get(u.id)!)}` : ''}</span>
            </button>
          </li>
        ))}
      </ul>
      <div className="build">
        <button disabled={marked.length === 0} title={marked.length === 0 ? wt('why.tickFirst') : wt('select.keepWhy')} data-testid="picked-keep" onClick={() => keep(marked)}>{wt('select.keep', { n: marked.length })}</button>
        <button disabled={marked.length === 0 || marked.length === ids.length} title={marked.length === 0 ? wt('why.tickFirst') : marked.length === ids.length ? wt('why.otherLeft') : ''} data-testid="picked-drop" onClick={() => keep(ids.filter((id) => !marked.includes(id)))}>{wt('select.drop', { n: marked.length })}</button>
        <button title={wt('select.halfWhy')} data-testid="picked-half" onClick={() => keep(ids.slice(0, Math.ceil(ids.length / 2)))}>{wt('select.half')}</button>
      </div>
      {kinds.length > 1 && (
        <div className="build" data-testid="picked-kinds">
          {kinds.map((k) => <button key={k.kind} title={wt('select.kindWhy')} onClick={() => keep(k.ids)}>{wt('select.kind', { kind: designName(state, k.kind), n: k.ids.length })}</button>)}
        </div>
      )}
      <div className="build">
        <button title={t('select.stopWhy')} onClick={() => { for (const id of ids) issue({ type: 'unit.stop', country: player, unit: id }); sound.play('order'); }}>{t('select.stop')}</button>
        {ops && (
          <button title={wt('select.armyLooseWhy', { max: ops.maxUnitsPerArmy })} data-testid="picked-army" onClick={() => {
            const { units, left } = newArmyFrom(state, ids, ops.maxUnitsPerArmy);
            const next = nextArmy(state);
            const r = issue({ type: 'army.create', country: player, units });
            sound.play(r.ok ? 'confirm' : 'error');
            if (!r.ok) return flash(r.reason);
            setTicked([]);
            // Those left without an army stay picked, so the next press raises the next army from them.
            onPick(left.length > 0 ? left : units);
            onRaised(next);
            flash(left.length > 0 ? wt('ops.raisedLeft', { n: units.length, left: left.length }) : t('ops.raised'));
          }}>{t('select.army')}</button>
        )}
        {ids.some((id) => inArmy.has(id)) && (
          <button title={wt('select.releaseWhy')} data-testid="picked-release" onClick={() => {
            const r = issue({ type: 'army.release', country: player, units: ids });
            sound.play(r.ok ? 'order' : 'error');
            flash(r.ok ? t('ops.removed') : r.reason);
          }}>{wt('select.release')}</button>
        )}
      </div>
      {land && armies.length > 0 && (
        <>
          <p className="muted">{wt('select.putIn')}</p>
          <div className="build" data-testid="picked-armies">
            {armies.map((a) => {
              const fit = fitIntoArmy(state, land, a.id, ids);
              return (
                <button key={a.id} disabled={fit.units.length === 0} title={fit.units.length === 0 ? wt(ids.every((id) => a.units.includes(id)) ? 'why.allInArmy' : 'why.armyFull') : fit.left > 0 ? wt('select.putInWhy', { army: armyName(a), n: fit.units.length, left: fit.left }) : wt('select.putInAllWhy', { army: armyName(a), n: fit.units.length })} data-testid="picked-put" onClick={() => onPutIn(a.id, ids)}>
                  {wt('select.putInArmy', { army: armyName(a), n: a.units.length })}
                </button>
              );
            })}
          </div>
        </>
      )}
    </section>
  );
}
