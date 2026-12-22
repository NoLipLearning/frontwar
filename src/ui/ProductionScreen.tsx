import { MILLI, resourceLedger, armsMaker, canProduce, checkLicence, licenceFor, sortedIds, equipmentLedger, lineEfficiencyCap, productionLedger, switchedEfficiency, type Command, type CommandResult, type GameState, type LandData } from '../sim';
import { askConfirm } from './confirm';
import { ArtIcon, EquipmentPicture } from './Art';
import { en as EN_KEYS, t, type TextKey } from './lang/en';
import { locale } from './lang/language';
import { RULES } from './useGame';
import { opinionWhy } from './tradeOpinion';
import { wt } from './lang/war.en';
import { checkOrder, plainReason, tipFor } from './refusals';
import { countryName } from './names';

const number = (milli: number) => (milli / MILLI).toLocaleString(locale(), { maximumFractionDigits: 1 });
const whole = (n: number) => n.toLocaleString(locale());
const kt = (tonnes: number) => (tonnes / 1000).toLocaleString(locale(), { maximumFractionDigits: 1 });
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
  const noIdle = production.idle === 0 ? wt('why.noIdle') : '';
  const equipment = new Map(equipmentLedger(state, RULES, land, player).map((e) => [e.equipment, e]));
  const equipmentName = (id: string) => (`equipment.${id}` in EN_KEYS ? t(`equipment.${id}` as TextKey) : id);
  const cap = lineEfficiencyCap(state, RULES, player);
  const done = state.countries[player]?.research.done ?? [];
  const running = new Set(production.lines.map((l) => l.equipment));
  const materials = resourceLedger(state, RULES, player);
  return (
    <>
      <div className="prod-resources" data-testid="prod-resources">
        {materials.map((r) => (
          <span key={r.resource} className={`prod-res${r.balanceDaily < 0 ? (r.stock === 0 ? ' out' : ' short') : ''}`}
            title={t('production.resourceWhy', { name: resourceName(r.resource), made: kt(r.outputDaily), used: kt(r.needDaily), lines: kt(r.linesDaily), stock: kt(r.stock) })}>
            <ArtIcon id={r.resource} />
            <b>{kt(r.stock)}</b>
            <small className={r.balanceDaily < 0 ? 'bad' : 'good'}>{r.balanceDaily > 0 ? '+' : ''}{kt(r.balanceDaily)}</small>
          </span>
        ))}
      </div>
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
            <li key={i} className="line-card prod-line" data-testid="production-line">
              <div className="prod-line-top" title={t('production.lineWhy', {
                arsenals: line.arsenals,
                output: number(RULES.arsenalOutputDailyMilli),
                efficiency: pct,
                daily: number(line.dailyMilli),
                cost: number(line.costMilli),
                cap: cap / 10,
                start: RULES.lineEfficiencyStartMilli / 10,
              }) + lineMaterialsWhy(line.equipment, line.arsenals, line.materialMilli)}>
                <span className="prod-rank">{i + 1}</span>
                <strong className="prod-name">{equipmentName(line.equipment)}</strong>
                <span className="prod-eff" title={t('production.efficiency', { n: pct })}>
                  <span className="bar"><span style={{ width: `${Math.min(100, (line.efficiencyMilli * 100) / Math.max(1, cap))}%` }} /></span>
                  <small>{pct}%</small>
                </span>
                <button disabled={line.arsenals === 0} aria-label={t('production.fewer')} title={tipFor(line.arsenals === 0 && wt('why.noArsenalsHere'), t('production.fewer'))}
                  onClick={() => issue({ type: 'production.setArsenals', country: player, index: i, arsenals: line.arsenals - 1 })}>−</button>
                <b className="prod-count" title={`${line.arsenals} ${t('production.arsenals')}`}>{line.arsenals}</b>
                <button disabled={production.idle === 0} aria-label={t('production.more')} title={tipFor(noIdle, t('production.more'))}
                  onClick={() => issue({ type: 'production.setArsenals', country: player, index: i, arsenals: line.arsenals + 1 })}>+</button>
                <button disabled={i === 0} aria-label={t('production.up')} title={tipFor(i === 0 && wt('why.first'), t('production.up'))}
                  onClick={() => issue({ type: 'production.move', country: player, from: i, to: i - 1 })}>▲</button>
                <button disabled={i === production.lines.length - 1} aria-label={t('production.down')} title={tipFor(i === production.lines.length - 1 && wt('why.last'), t('production.down'))}
                  onClick={() => issue({ type: 'production.move', country: player, from: i, to: i + 1 })}>▼</button>
                <button aria-label={t('production.copy')} title={t('production.copyWhy')} data-testid="copy-line"
                  onClick={() => { const at = production.lines.length; if (issue({ type: 'production.addLine', country: player, equipment: line.equipment }).ok) issue({ type: 'production.setArsenals', country: player, index: at, arsenals: Math.min(line.arsenals, production.idle) }); }}>⧉</button>
                <button className="line-close danger" aria-label={t('production.remove')} title={t('production.remove')}
                  onClick={() => askConfirm(t('confirm.removeLine'), () => issue({ type: 'production.removeLine', country: player, index: i }))}>✕</button>
              </div>
              <div className="prod-line-body">
                <EquipmentPicture id={line.equipment} />
                <div className="prod-mid">
                  <span className="prod-rate" title={t('production.lineWhy', { arsenals: line.arsenals, output: number(RULES.arsenalOutputDailyMilli), efficiency: pct, daily: number(line.dailyMilli), cost: number(line.costMilli), cap: cap / 10, start: RULES.lineEfficiencyStartMilli / 10 })}>{t('production.perDay', { n: (line.itemsDailyMilli / MILLI).toFixed(2) })}</span>
                  <span className="muted" data-testid={`stock-${line.equipment}`}>{t('production.stock', { n: whole(line.stock) })}</span>
                  {e && e.missing > 0
                    ? <span className={e.shortfall > 0 ? 'bad' : 'muted'} title={t('equipment.note')}>{t('production.lack', { n: whole(e.missing) })}</span>
                    : <span className="good">{t('production.enough')}</span>}
                  <span className="prod-squares" aria-hidden="true">
                    {Array.from({ length: Math.min(line.arsenals, 30) }, (_, n) => <span key={n} />)}
                  </span>
                </div>
                <div className="prod-right">
                  <span className="prod-mats" title={lineMaterialsWhy(line.equipment, line.arsenals, line.materialMilli).trim()}>
                    {Object.keys(RULES.equipment[line.equipment]?.materialsMilli ?? {}).sort().map((m) => <span key={m} className={line.materialMilli !== undefined ? 'short' : ''}><ArtIcon id={m} /></span>)}
                  </span>
                  {line.materialMilli !== undefined && <small className="bad" data-testid={`short-${line.equipment}`}>{t('production.materialShort', { n: Math.round(line.materialMilli / 10) })}</small>}
                  <span className="prod-quick">
                    <button disabled={production.idle === 0} title={tipFor(noIdle, t('production.addFive'))} onClick={() => issue({ type: 'production.setArsenals', country: player, index: i, arsenals: line.arsenals + Math.min(5, production.idle) })}>+5</button>
                    <button disabled={production.idle === 0} title={tipFor(noIdle, t('production.addTen'))} onClick={() => issue({ type: 'production.setArsenals', country: player, index: i, arsenals: line.arsenals + Math.min(10, production.idle) })}>+10</button>
                  </span>
                  {RULES.lineSwitch && (
                    <select className="line-switch" value="" aria-label={t('production.switch')} title={t('production.switchWhy', { keep: RULES.lineSwitch.keepMilli / 10, family: RULES.lineSwitch.familyKeepMilli / 10 })}
                      data-testid={`switch-line-${i}`}
                      onChange={(ev) => { if (ev.target.value) issue({ type: 'production.switchLine', country: player, index: i, equipment: ev.target.value }); }}>
                      <option value="">{t('production.switch')}</option>
                      {Object.keys(RULES.equipment).filter((id) => id !== line.equipment && canProduce(state, RULES, player, id)).map((id) => (
                        <option key={id} value={id}>{t('production.switchTo', { name: equipmentName(id), n: Math.round(switchedEfficiency(RULES, { equipment: line.equipment, arsenals: line.arsenals, efficiencyMilli: line.efficiencyMilli, progressMilli: 0 }, id).efficiencyMilli / 10) })}</option>
                      ))}
                    </select>
                  )}
                </div>
              </div>
            </li>
          );
        })}
      </ol>
      <h2>{t('production.new')}</h2>
      <div className="palette" data-testid="add-line">
        {Object.keys(RULES.equipment).map((id) => {
          const locked = !canProduce(state, RULES, player, id);
          const licence = licenceFor(state, player, id);
          const add = checkOrder(state, { type: 'production.addLine', country: player, equipment: id }, RULES);
          const blocked = add.ok ? '' : add.reason;
          const e = equipment.get(id);
          const label = locked ? t('production.needsResearch', { name: equipmentName(id) }) : licence ? t('production.licensedWhy', { name: equipmentName(id), from: countryName(state, licence.from), n: (RULES.trade?.relations?.licence.costMilli ?? 0) / 10 }) : running.has(id) ? t('production.already', { name: equipmentName(id) }) : t('production.startWhy', { name: equipmentName(id), stock: whole(e?.stock ?? 0), missing: whole(e?.missing ?? 0) });
          return (
            <button key={id} disabled={locked || blocked !== ''} title={tipFor(locked ? '' : blocked, label)} data-testid={`add-line-${id}`} className={e && e.shortfall > 0 ? 'short' : ''}
              onClick={() => issue({ type: 'production.addLine', country: player, equipment: id })}>
              <EquipmentPicture id={id} />
              <span>{equipmentName(id)}</span>
              {e && e.shortfall > 0 && <small className="bad">{t('production.lack', { n: whole(e.missing) })}</small>}
              {licence && <small className="muted">{t('production.licensed')}</small>}
            </button>
          );
        })}
      </div>
      {RULES.trade?.relations && <LicenceSection state={state} player={player} issue={issue} equipmentName={equipmentName} done={done} />}
    </>
  );
}

/** Licences: those held, with a button to give one up, and a way to ask for one for equipment not yet researched. */
function LicenceSection({ state, player, issue, equipmentName, done }: { state: GameState; player: string; issue: (command: Command) => CommandResult; equipmentName: (id: string) => string; done: string[] }) {
  const held = state.countries[player]?.licences ?? [];
  const relations = RULES.trade!.relations!;
  const price = relations.licence.mandateMilli ?? 0;
  const poor = state.countries[player]!.mandateMilli < price;
  const locked = Object.keys(RULES.equipment).filter((id) => { const needs = RULES.equipment[id]!.requires; return !!needs && !done.includes(needs) && !licenceFor(state, player, id); });
  const makers = sortedIds(state.countries).filter((from) => from !== player && armsMaker(state, RULES, from));
  const asked = locked.map((id) => ({ id, offers: makers.filter((from) => checkLicence(state, RULES, player, from, id) === '') })).filter((a) => a.offers.length > 0);
  const name = (id: string) => countryName(state, id);
  return (
    <>
      <h2 title={t('licence.why', { price: price / MILLI, n: relations.licence.costMilli / 10, max: relations.licence.maxPerCountry })}>{t('licence.title', { n: held.length, max: relations.licence.maxPerCountry })}</h2>
      <ol className="queue" data-testid="licences">
        {held.map((l) => (
          <li key={l.equipment}><div className="queue-head">
            <span>{t('licence.held', { name: equipmentName(l.equipment), from: name(l.from) })}</span>
            <button title={t('licence.cancel')} aria-label={t('licence.cancel')} onClick={() => issue({ type: 'production.licence', country: player, from: l.from, equipment: l.equipment, cancel: true })}>✕</button>
          </div></li>
        ))}
      </ol>
      {asked.length === 0 && held.length === 0 && <p className="muted">{t('licence.none')}</p>}
      {asked.map(({ id, offers }) => {
        return (
          <select key={id} value="" disabled={poor} title={tipFor(poor && plainReason('Not enough Mandate'), t('licence.askWhy', { price: price / MILLI, n: relations.licence.costMilli / 10 }))} aria-label={t('licence.ask', { name: equipmentName(id) })} data-testid={`licence-${id}`}
            onChange={(ev) => { if (ev.target.value) issue({ type: 'production.licence', country: player, from: ev.target.value, equipment: id }); }}>
            <option value="">{t('licence.ask', { name: equipmentName(id) })}</option>
            {offers.map((from) => <option key={from} value={from} title={opinionWhy(state, from, player)}>{name(from)}</option>)}
          </select>
        );
      })}
    </>
  );
}
