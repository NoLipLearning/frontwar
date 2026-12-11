import { MILLI, equipmentLedger, lineEfficiencyCap, productionLedger, switchedEfficiency, type Command, type CommandResult, type GameState, type LandData } from '../sim';
import { ArtIcon, EquipmentPicture } from './Art';
import { en as EN_KEYS, t, type TextKey } from './lang/en';
import { locale } from './lang/language';
import { RULES } from './useGame';

const number = (milli: number) => (milli / MILLI).toLocaleString(locale(), { maximumFractionDigits: 1 });
const whole = (n: number) => n.toLocaleString(locale());
/** A raw material's name. */
const resourceName = (id: string) => (`resource.${id}` in EN_KEYS ? t(`resource.${id}` as TextKey) : id);

/** What a line uses of its own raw materials a day, and how short it runs, for its tooltip. */
export function lineMaterialsWhy(equipment: string, arsenals: number, materialMilli: number | undefined): string {
  const per = RULES.equipment[equipment]?.materialsMilli;
  if (!per) return '';
  const list = Object.keys(per).sort().map((r) => t('production.materialUse', { tonnes: ((per[r]! * arsenals) / 1000).toLocaleString(locale(), { maximumFractionDigits: 1 }), name: resourceName(r).toLowerCase() })).join(', ');
  return ` ${t('production.materials', { list })}${materialMilli !== undefined ? ` ${t('production.materialShortWhy', { n: Math.round(materialMilli / 10) })}` : ''}`;
}

/**
 * Production: the Arsenals at the top, then one card per line with the picture of what it makes,
 * a pip for every Arsenal on it, its efficiency and what the forces still lack, then everything
 * a new line can be started for.
 */
export function ProductionScreen({ state, player, land, issue }: { state: GameState; player: string; land: LandData | undefined; issue: (command: Command) => CommandResult }) {
  const production = productionLedger(state, RULES, player);
  const equipment = new Map(equipmentLedger(state, RULES, land, player).map((e) => [e.equipment, e]));
  const equipmentName = (id: string) => (`equipment.${id}` in EN_KEYS ? t(`equipment.${id}` as TextKey) : id);
  const cap = lineEfficiencyCap(state, RULES, player);
  const done = state.countries[player]?.research.done ?? [];
  const running = new Set(production.lines.map((l) => l.equipment));
  return (
    <>
      <div className="figures">
        <div className="figure" title={t('production.arsenalsWhy')}><ArtIcon id="arsenal" big /><strong>{production.arsenals}</strong><small>{t('production.arsenals')}</small></div>
        <div className="figure" title={t('production.assignedWhy')}><strong>{production.assigned}</strong><small>{t('production.assigned')}</small></div>
        <div className={`figure${production.idle > 0 ? ' warn' : ''}`} title={t('production.idleWhy')}><strong data-testid="idle-arsenals">{production.idle}</strong><small>{t('production.idle')}</small></div>
        {production.bonusMilli !== 0 && (
          <div className={`figure ${production.bonusMilli > 0 ? 'good' : 'bad'}`} title={`${t('production.bonusWhy')}${production.stabilityMilli !== 0 ? `\n${t('production.stabilityWhy', { n: `${production.stabilityMilli > 0 ? '+' : ''}${production.stabilityMilli / 10}` })}` : ''}`}><strong>{production.bonusMilli > 0 ? '+' : ''}{production.bonusMilli / 10}%</strong><small>{t('production.output')}</small></div>
        )}
      </div>
      <h2>{t('production.lines')}</h2>
      {production.lines.length === 0 && <p className="hint">{t('production.none')}</p>}
      <ol className="lines">
        {production.lines.map((line, i) => {
          const e = equipment.get(line.equipment);
          const pct = Math.round(line.efficiencyMilli / 10);
          return (
            <li key={i} className="line-card" data-testid="production-line" title={t('production.lineWhy', {
              arsenals: line.arsenals,
              output: number(RULES.arsenalOutputDailyMilli),
              efficiency: pct,
              daily: number(line.dailyMilli),
              cost: number(line.costMilli),
              cap: cap / 10,
              start: RULES.lineEfficiencyStartMilli / 10,
            }) + lineMaterialsWhy(line.equipment, line.arsenals, line.materialMilli)}>
              <EquipmentPicture id={line.equipment} />
              <div className="line-body">
                <div className="queue-head">
                  <strong>{equipmentName(line.equipment)}</strong>
                  <span className="line-rate">{t('production.perDay', { n: (line.itemsDailyMilli / MILLI).toFixed(2) })}</span>
                </div>
                <div className="line-arsenals">
                  <button disabled={line.arsenals === 0} aria-label={t('production.fewer')} title={t('production.fewer')}
                    onClick={() => issue({ type: 'production.setArsenals', country: player, index: i, arsenals: line.arsenals - 1 })}>−</button>
                  <span className="pips" aria-label={`${line.arsenals} ${t('production.arsenals')}`}>
                    {Array.from({ length: Math.min(line.arsenals, 15) }, (_, n) => <span key={n} className="pip" />)}
                    <span className="pips-n">{line.arsenals}</span>
                  </span>
                  <button disabled={production.idle === 0} aria-label={t('production.more')} title={t('production.more')}
                    onClick={() => issue({ type: 'production.setArsenals', country: player, index: i, arsenals: line.arsenals + 1 })}>+</button>
                  <button className="line-close" aria-label={t('production.remove')} title={t('production.remove')}
                    onClick={() => issue({ type: 'production.removeLine', country: player, index: i })}>✕</button>
                </div>
                {RULES.lineSwitch && (
                  <select className="line-switch" value="" aria-label={t('production.switch')} title={t('production.switchWhy', { keep: RULES.lineSwitch.keepMilli / 10, family: RULES.lineSwitch.familyKeepMilli / 10 })}
                    data-testid={`switch-line-${i}`}
                    onChange={(ev) => { if (ev.target.value) issue({ type: 'production.switchLine', country: player, index: i, equipment: ev.target.value }); }}>
                    <option value="">{t('production.switch')}</option>
                    {Object.keys(RULES.equipment).filter((id) => id !== line.equipment && (!RULES.equipment[id]!.requires || done.includes(RULES.equipment[id]!.requires!))).map((id) => (
                      <option key={id} value={id}>{t('production.switchTo', { name: equipmentName(id), n: Math.round(switchedEfficiency(RULES, { equipment: line.equipment, arsenals: line.arsenals, efficiencyMilli: line.efficiencyMilli, progressMilli: 0 }, id).efficiencyMilli / 10) })}</option>
                    ))}
                  </select>
                )}
                <div className="line-eff">
                  <div className="bar"><div style={{ width: `${Math.min(100, (line.efficiencyMilli * 100) / Math.max(1, cap))}%` }} /></div>
                  <small className="muted">{t('production.efficiency', { n: pct })}</small>
                </div>
                <div className="queue-head small">
                  <span className="muted" data-testid={`stock-${line.equipment}`}>{t('production.stock', { n: whole(line.stock) })}</span>
                  {e && e.missing > 0
                    ? <span className={e.shortfall > 0 ? 'bad' : 'muted'} title={t('equipment.note')}>{t('production.lack', { n: whole(e.missing) })}</span>
                    : <span className="good">{t('production.enough')}</span>}
                </div>
                {line.materialMilli !== undefined && <div className="bad small" data-testid={`short-${line.equipment}`}>{t('production.materialShort', { n: Math.round(line.materialMilli / 10) })}</div>}
              </div>
            </li>
          );
        })}
      </ol>
      <h2>{t('production.new')}</h2>
      <div className="palette" data-testid="add-line">
        {Object.keys(RULES.equipment).map((id) => {
          const needs = RULES.equipment[id]!.requires;
          const locked = !!needs && !done.includes(needs);
          const e = equipment.get(id);
          const label = locked ? t('production.needsResearch', { name: equipmentName(id) }) : running.has(id) ? t('production.already', { name: equipmentName(id) }) : t('production.startWhy', { name: equipmentName(id), stock: whole(e?.stock ?? 0), missing: whole(e?.missing ?? 0) });
          return (
            <button key={id} disabled={locked} title={label} data-testid={`add-line-${id}`} className={e && e.shortfall > 0 ? 'short' : ''}
              onClick={() => issue({ type: 'production.addLine', country: player, equipment: id })}>
              <EquipmentPicture id={id} />
              <span>{equipmentName(id)}</span>
              {e && e.shortfall > 0 && <small className="bad">{t('production.lack', { n: whole(e.missing) })}</small>}
            </button>
          );
        })}
      </div>
    </>
  );
}
