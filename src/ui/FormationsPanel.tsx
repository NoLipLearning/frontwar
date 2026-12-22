import { locale } from './lang/language';
import { useEffect, useRef, useState } from 'react';
import { MILLI, canProduce, checkComposition, deriveFormation, designCost, poolMilli, recruitableMilli, lackingTechnology, designUse, equippedMilli, formationRule, sortedIds, type Command, type CommandResult, type Composition, type GameState, type LandData } from '../sim';
import { ArtIcon, CompanyIcon, designPicture, UnitPicture } from './Art';
import { en as EN_KEYS, t, type TextKey } from './lang/en';
import { rt } from './lang/research.en';
import { wt } from './lang/war.en';
import { RULES } from './useGame';
import { checkOrder, firstReason, plainReason, tipFor } from './refusals';

interface Props {
  state: GameState;
  player: string;
  issue: (command: Command) => CommandResult;
  land: LandData | undefined;
  /** The province picked on the map, or 0. New formations take the field there when it is the player's. */
  selectedProvince: number;
  placeName: (province: number) => string;
  /** The app's short notice at the bottom of the screen: seen wherever the list is scrolled to. */
  flash: (text: string) => void;
}

const known = (key: string, fallback: string) => (key in EN_KEYS ? t(key as TextKey) : fallback);

/** The name of a design: the country's own name for it, or the standard one. */
export function designName(state: GameState, id: string): string {
  return state.templates[id]?.name ?? known(`formation.${id}`, id);
}

const partName = (id: string) => known(`part.${id}`, id);
const equipmentName = (id: string) => known(`equipment.${id}`, id);

/** One line per part kind with a count, for the tooltip that explains a sum. */
function causes(land: LandData, c: Composition, field: 'men' | 'width' | 'attack' | 'hardAttack' | 'defence', total: number): string {
  const lines: string[] = [];
  for (const [table, counts] of [[land.rules.battalions, c.battalions], [land.rules.support, c.support]] as const) {
    for (const id of Object.keys(counts).sort()) {
      const n = counts[id]!;
      const part = table[id];
      if (!part || n <= 0) continue;
      lines.push(t('design.causeLine', { n, part: partName(id), each: String(part[field] ?? 0) }));
    }
  }
  return lines.join('\n') + '\n' + t('design.causeTotal', { total });
}

/** What a design's equipment costs the Arsenals, in production points, one line per kind for the tooltip. */
function designCostOf(equipment: Record<string, number>): { total: number; lines: string[] } {
  let total = 0;
  const lines: string[] = [];
  for (const k of Object.keys(equipment).sort()) {
    const each = RULES.equipment[k]?.costMilli ?? 0;
    const cost = Math.floor((equipment[k]! * each) / MILLI);
    total += cost;
    if (each > 0) lines.push(wt('preview.costLine', { n: equipment[k]!.toLocaleString(locale()), kind: equipmentName(k), each: (each / MILLI).toFixed(1), cost: cost.toLocaleString(locale()) }));
  }
  return { total, lines };
}

/**
 * What would leave formations of a design empty-handed: equipment the country has no right to make,
 * and equipment it has neither in store nor on a production line.
 */
function supplyWarnings(state: GameState, player: string, equipment: Record<string, number>): string[] {
  const country = state.countries[player]!;
  const short = Object.keys(equipment).sort().filter((k) => (country.stockpile[k] ?? 0) < equipment[k]!);
  const cannot = short.filter((k) => !canProduce(state, RULES, player, k));
  const none = short.filter((k) => !cannot.includes(k) && !country.production.some((l) => l.equipment === k && l.arsenals > 0));
  return [
    cannot.length > 0 ? t('design.cannotMake', { kinds: cannot.map(equipmentName).join(', ') }) : '',
    none.length > 0 ? t('design.noLine', { kinds: none.map(equipmentName).join(', ') }) : '',
  ].filter(Boolean);
}

/** Recruiting and the Formation designer. */
export function FormationsPanel({ state, player, issue, land, selectedProvince, placeName, flash }: Props) {
  const [editing, setEditing] = useState<{ id: string; name: string; c: Composition } | null>(null);
  const [count, setCount] = useState(1);
  /** A design whose name is being changed on its card. */
  const [renaming, setRenaming] = useState<{ id: string; name: string } | null>(null);
  const designer = useRef<HTMLDivElement>(null);
  // The designer opens below the lists: bring it into view each time it is opened.
  const [opened, setOpened] = useState(0);
  useEffect(() => { if (opened > 0) designer.current?.scrollIntoView({ block: 'start' }); }, [opened]);
  const country = state.countries[player];
  if (!land || !country) return <p className="muted">{t('map.loading')}</p>;
  const rules = land.rules;
  const standard = Object.keys(rules.standardFormations).sort();
  const own = sortedIds(state.templates).filter((id) => state.templates[id]!.owner === player);
  const designs = [...standard, ...own];
  const report = (result: CommandResult) => { if (!result.ok) flash(result.reason); };

  // Where new formations take the field.
  const pickedIsMine = selectedProvince > 0 && state.states[land.state[selectedProvince] ?? '']?.owner === player && (state.control[selectedProvince] ?? player) === player;
  const where = pickedIsMine ? selectedProvince : country.capital;

  // The designer's numbers, worked out as the player edits.
  const problem = editing ? plainReason(checkComposition(land, editing.name, editing.c), 'template.create') : '';
  const preview = editing ? deriveFormation(rules, editing.c) : null;
  const lacking = editing ? lackingTechnology(state, land, player, editing.c) : null;
  const setCount_ = (kind: 'battalions' | 'support', id: string, n: number) =>
    editing && setEditing({ ...editing, c: { ...editing.c, [kind]: { ...editing.c[kind], [id]: Math.max(0, n) } } });
  const battalionTotal = editing ? Object.values(editing.c.battalions).reduce((a, b) => a + b, 0) : 0;
  const supportTotal = editing ? Object.values(editing.c.support).reduce((a, b) => a + b, 0) : 0;
  const open = (id: string) => {
    const template = state.templates[id];
    const c = template ?? rules.standardFormations[id]!;
    setEditing({ id: template ? id : '', name: template ? template.name : t('design.copyName', { name: designName(state, id) }), c: { battalions: { ...c.battalions }, support: { ...c.support } } });
    setOpened((n) => n + 1);
  };
  // The design as saved, to show what the edit changes.
  const saved = editing?.id ? deriveFormation(rules, state.templates[editing.id]?.battalions ? state.templates[editing.id]! : editing.c) : null;
  const previewCost = preview ? designCostOf(preview.equipment) : null;
  const savedCost = saved ? designCostOf(saved.equipment) : null;
  const delta = (now: number, was: number | undefined, digits = 0) => (was === undefined || now === was ? '' : ` (${now > was ? '+' : ''}${(Math.round((now - was) * 10 ** digits) / 10 ** digits).toLocaleString(locale())})`);
  const pools = rules.experiencePools;
  const xpCost = (asNew: boolean) => (editing ? designCost(pools, asNew || editing.id === '' ? undefined : state.templates[editing.id], editing.c) : 0);
  const xpHeld = Math.floor(poolMilli(state, pools, player, 'army') / MILLI);
  const save = (asNew: boolean) => {
    if (!editing) return;
    const result = asNew || editing.id === ''
      ? issue({ type: 'template.create', country: player, name: editing.name, battalions: editing.c.battalions, support: editing.c.support })
      : issue({ type: 'template.edit', country: player, template: editing.id, name: editing.name, battalions: editing.c.battalions, support: editing.c.support });
    report(result);
    if (result.ok) setEditing(null);
  };

  const inField = Object.values(state.units).filter((u) => u.owner === player).length;
  /** The picture that stands for a design: its heaviest equipment. */
  const pictureOf = (id: string) => designPicture((state.templates[id] ?? rules.standardFormations[id])?.battalions ?? {});
  return (
    <div data-testid="formations">
      <div className="figures">
        <div className="figure manpower" title={t('recruit.manpowerWhy', { recruitable: country.recruitable.toLocaleString(locale()), share: ((RULES.politics && recruitableMilli(state, RULES.politics, player)) || (RULES.population?.recruitableMilli ?? 0)) / 10, growth: rules.manpower.growthYearlyMilli / 10 })}>
          <ArtIcon id="manpower" big />
          <strong data-testid="manpower">{country.manpower.toLocaleString(locale())}</strong>
          <small>{t('recruit.manpower')}</small>
        </div>
        <div className="figure" title={t('recruit.inFieldWhy')}><strong>{inField}</strong><small>{t('recruit.inField')}</small></div>
        <div className="figure" title={t('recruit.inTrainingWhy')}><strong>{country.training.length}</strong><small>{t('recruit.inTraining')}</small></div>
      </div>

      <h2>{t('recruit.title')}</h2>
      <p className="hint">{where === 0 ? t('recruit.noPlace') : t('recruit.where', { place: placeName(where) })}</p>
      <ul className="lines" data-testid="designs">
        {designs.map((id) => {
          const rule = formationRule(state, land, id)!;
          const use = designUse(state, id);
          const train = where === 0 ? { ok: false as const, reason: t('recruit.noPlace') } : checkOrder(state, { type: 'training.add', country: player, template: id, province: where, count }, RULES, land);
          const mine = Object.values(state.units).filter((u) => u.owner === player && u.formation === id).length;
          return (
            <li key={id} className="line-card design-card" data-testid="design">
              <UnitPicture id={pictureOf(id)} />
              <div className="line-body">
                <div className="line-head">
                  {renaming?.id === id ? (
                    <input autoFocus value={renaming.name} maxLength={rules.designs.maxNameLength} aria-label={t('design.rename')} data-testid="design-rename"
                      onChange={(e) => setRenaming({ id, name: e.target.value })}
                      onBlur={() => setRenaming(null)}
                      onKeyDown={(e) => {
                        if (e.key === 'Escape') setRenaming(null);
                        else if (e.key === 'Enter') {
                          const tpl = state.templates[id]!;
                          report(issue({ type: 'template.edit', country: player, template: id, name: renaming.name, battalions: tpl.battalions, support: tpl.support }));
                          setRenaming(null);
                        }
                      }} />
                  ) : <strong>{designName(state, id)}</strong>}
                  <small className="muted">{state.templates[id] ? t('design.own') : t('design.standard')}</small>
                </div>
                <div className="chips" title={t('design.summary', { width: rule.width, men: rule.men.toLocaleString(locale()), attack: rule.attack, hard: rule.hardAttack ?? 0, defence: rule.defence, speed: rule.speedKmPerDay })}>
                  <span className="chip">⚔ {rule.attack}</span>
                  <span className="chip">⛭ {rule.hardAttack ?? 0}</span>
                  <span className="chip">⛨ {rule.defence}</span>
                  <span className="chip">↔ {rule.width}</span>
                  <span className="chip">{rule.men.toLocaleString(locale())}</span>
                </div>
                <small className="muted">{t('design.inUse', { field: mine, training: use.training })}</small>
                {supplyWarnings(state, player, rule.equipment).map((line) => <small key={line} className="bad" data-testid={`design-warning-${id}`}>{line}</small>)}
                <div className="build">
                  <button className="primary" disabled={!train.ok}
                    title={tipFor(train.ok ? '' : train.reason, t('recruit.trainWhy', { men: (rule.men * count).toLocaleString(locale()), days: rule.trainingDays }))}
                    onClick={() => report(issue({ type: 'training.add', country: player, template: id, province: where, count }))} data-testid={`train-${id}`}>
                    {t('recruit.train')} {t('recruit.times', { n: count })}
                  </button>
                  <button onClick={() => open(id)} data-testid="design-open">{state.templates[id] ? t('design.edit') : t('design.copy')}</button>
                  {state.templates[id] && <button title={t('design.rename')} data-testid="design-rename-open" onClick={() => setRenaming({ id, name: state.templates[id]!.name })}>✎</button>}
                  {state.templates[id] && (
                    <button disabled={use.field + use.training > 0} title={tipFor(use.field + use.training > 0 && wt('why.designInUse'), t('design.deleteWhy'))} onClick={() => report(issue({ type: 'template.delete', country: player, template: id }))}>✕</button>
                  )}
                </div>
              </div>
            </li>
          );
        })}
      </ul>
      <div className="build">
        <label className="play-as">
          {t('recruit.atOnce')}
          <select value={count} onChange={(e) => setCount(Number(e.target.value))} data-testid="train-count">
            {Array.from({ length: rules.training.maxPerOrder }, (_, i) => i + 1).map((n) => <option key={n} value={n}>{t('recruit.times', { n })}</option>)}
          </select>
        </label>
        <button onClick={() => { setEditing({ id: '', name: t('design.newName'), c: { battalions: { infantry: 6 }, support: {} } }); setOpened((n) => n + 1); }} data-testid="design-new">{t('design.new')}</button>
      </div>

      <h2>{t('recruit.queue')}</h2>
      {country.training.length === 0 ? (
        <p className="muted">{t('recruit.none')}</p>
      ) : (
        <ul className="lines" data-testid="training-queue">
          {country.training.map((order, index) => {
            const rule = formationRule(state, land, order.template);
            const equipped = rule ? equippedMilli(rule, order) : 0;
            const missing = rule ? Object.keys(rule.equipment).filter((k) => (order.equipment[k] ?? 0) < rule.equipment[k]!) : [];
            const trained = rule && rule.trainingDays > 0 ? Math.max(0, Math.min(100, Math.round(((rule.trainingDays - order.daysLeft) * 100) / rule.trainingDays))) : 100;
            return (
              <li key={index} className="line-card training-card" data-testid="training-order">
                <UnitPicture id={pictureOf(order.template)} small />
                <div className="line-body">
                  <div className="line-head">
                    <strong>{designName(state, order.template)}</strong>
                    <span className="muted">{order.daysLeft > 0 ? t('recruit.daysLeft', { d: order.daysLeft }) : t('recruit.trained')}</span>
                  </div>
                  <div className="bar" title={t('recruit.trainedShare', { percent: trained })}><div style={{ width: `${trained}%` }} /></div>
                  <div className={`bar equip${equipped < MILLI ? ' short' : ''}`}
                    title={rule ? Object.keys(rule.equipment).sort().map((k) => t('recruit.equipmentLine', { kind: equipmentName(k), have: (order.equipment[k] ?? 0).toLocaleString(locale()), need: rule.equipment[k]!.toLocaleString(locale()) })).join('\n') : ''}>
                    <div style={{ width: `${Math.min(100, equipped / 10)}%` }} />
                  </div>
                  <small className={equipped < MILLI ? 'bad' : 'muted'}>
                    {t('recruit.equipped', { percent: Math.floor(equipped / 10) })}
                    {missing.length > 0 && ` ${t('recruit.short', { kinds: missing.map(equipmentName).join(', ') })}`}
                  </small>
                </div>
                <div className="line-buttons">
                  <button disabled={order.daysLeft > 0 || equipped < rules.training.minDeployMilli} title={tipFor(firstReason([order.daysLeft > 0, wt('why.stillTraining', { days: order.daysLeft })], [equipped < rules.training.minDeployMilli, wt('why.underEquipped')]), t('recruit.deployWhy', { min: rules.training.minDeployMilli / 10 }))} onClick={() => report(issue({ type: 'training.deploy', country: player, index }))} data-testid="deploy">
                    {t('recruit.deploy')}
                  </button>
                  <button title={t('recruit.cancel')} onClick={() => report(issue({ type: 'training.cancel', country: player, index }))}>✕</button>
                </div>
              </li>
            );
          })}
        </ul>
      )}

      {editing && <h2>{t('design.title')}</h2>}
      {editing && preview && (
        <div className="designer" data-testid="designer" ref={designer}>
          <h2>{editing.id ? t('design.editing', { name: designName(state, editing.id) }) : t('design.creating')}</h2>
          <label className="play-as">
            {t('design.name')}
            <input value={editing.name} maxLength={rules.designs.maxNameLength} onChange={(e) => setEditing({ ...editing, name: e.target.value })} data-testid="design-name" />
          </label>
          <h3 title={t('design.battalionsWhy', { max: rules.designs.maxBattalions })}>{t('design.battalions', { n: battalionTotal, max: rules.designs.maxBattalions })}</h3>
          <table className="ledger plain">
            <tbody>
              {Object.keys(rules.battalions).map((id) => {
                const part = rules.battalions[id]!;
                const n = editing.c.battalions[id] ?? 0;
                return (
                  <tr key={id} title={known(`part.${id}.why`, '') + '\n' + t('design.partWhy', { men: part.men, width: part.width, attack: part.attack, hard: part.hardAttack ?? 0, defence: part.defence, hardness: Math.floor((part.hardnessMilli ?? 0) / 10), piercing: Math.floor((part.piercingMilli ?? 0) / 10), org: part.organisation, speed: part.speedKmPerDay, days: part.trainingDays, equipment: Object.keys(part.equipment).map((k) => `${part.equipment[k]} ${equipmentName(k)}`).join(', ') })}>
                    <th><UnitPicture id={id} small /> {partName(id)}</th>
                    <td>
                      <button onClick={() => setCount_('battalions', id, n - 1)} disabled={n === 0} title={n === 0 ? wt('why.noneOfThese') : ''} data-testid={`less-${id}`}>−</button>
                      <span data-testid={`count-${id}`}> {n} </span>
                      <button onClick={() => setCount_('battalions', id, n + 1)} disabled={battalionTotal >= rules.designs.maxBattalions} title={battalionTotal >= rules.designs.maxBattalions ? wt('why.battalionsFull', { max: rules.designs.maxBattalions }) : ''} data-testid={`more-${id}`}>+</button>
                    </td>
                  </tr>
                );
              })}
            </tbody>
          </table>
          <h3 title={t('design.supportWhy', { max: rules.designs.maxSupport })}>{t('design.support', { n: supportTotal, max: rules.designs.maxSupport })}</h3>
          <table className="ledger plain">
            <tbody>
              {Object.keys(rules.support).map((id) => {
                const part = rules.support[id]!;
                const on = (editing.c.support[id] ?? 0) > 0;
                return (
                  <tr key={id} title={known(`part.${id}.why`, '') + '\n' + t('design.supportPartWhy', { men: part.men, attack: part.attack, hard: part.hardAttack ?? 0, defence: part.defence, org: part.organisation, supply: part.supplyMilli / 10, equipment: Object.keys(part.equipment).map((k) => `${part.equipment[k]} ${equipmentName(k)}`).join(', ') })}>
                    <th><CompanyIcon id={id} /> {partName(id)}</th>
                    <td>
                      <input type="checkbox" checked={on} disabled={!on && supportTotal >= rules.designs.maxSupport} title={!on && supportTotal >= rules.designs.maxSupport ? wt('why.supportFull', { max: rules.designs.maxSupport }) : ''} onChange={(e) => setCount_('support', id, e.target.checked ? 1 : 0)} data-testid={`support-${id}`} />
                    </td>
                  </tr>
                );
              })}
            </tbody>
          </table>
          <h3>{t('design.stats')}</h3>
          {preview && previewCost && (
            <div className="chips design-preview" data-testid="design-preview">
              <span className="chip" title={wt('preview.attackWhy', { soft: preview.attack, hard: preview.hardAttack ?? 0 })}>⚔ {preview.attack}{delta(preview.attack, saved?.attack)}</span>
              <span className="chip" title={wt('preview.defenceWhy')}>⛨ {preview.defence}{delta(preview.defence, saved?.defence)}</span>
              <span className="chip" title={t('design.breakthroughWhy', { per: (rules.combat.breakthrough?.perPointMilli ?? 0) / 10, max: (rules.combat.breakthrough?.maxCutMilli ?? 0) / 10 })}>{wt('preview.breakthrough')} {preview.breakthrough ?? 0}{delta(preview.breakthrough ?? 0, saved ? saved.breakthrough ?? 0 : undefined)}</span>
              <span className="chip" title={t('design.speedWhy')}>{wt('preview.speed')} {preview.speedKmPerDay}{delta(preview.speedKmPerDay, saved?.speedKmPerDay)}</span>
              <span className="chip" title={t('design.orgWhy', { ref: rules.designs.referenceOrganisation })}>{wt('preview.org')} {preview.organisation}{delta(preview.organisation, saved?.organisation)}</span>
              <span className="chip" title={causes(land, editing.c, 'men', preview.men)}>{wt('preview.men')} {preview.men.toLocaleString(locale())}{delta(preview.men, saved?.men)}</span>
              <span className="chip" data-testid="preview-cost" title={wt('preview.costWhy', { lines: previewCost.lines.join('\n') || wt('preview.costNone'), days: Math.ceil(previewCost.total / Math.max(1, RULES.arsenalOutputDailyMilli / MILLI)).toLocaleString(locale()), output: RULES.arsenalOutputDailyMilli / MILLI })}>{wt('preview.cost')} {previewCost.total.toLocaleString(locale())}{delta(previewCost.total, savedCost?.total)}</span>
            </div>
          )}
          <table className="ledger" data-testid="design-stats">
            <tbody>
              <tr title={causes(land, editing.c, 'width', preview.width) + '\n' + t('design.widthWhy')}><th>{t('design.width')}</th><td data-testid="stat-width">{preview.width}</td></tr>
              <tr title={causes(land, editing.c, 'men', preview.men)}><th>{t('design.men')}</th><td>{preview.men.toLocaleString(locale())}</td></tr>
              <tr title={causes(land, editing.c, 'attack', preview.attack)}><th>{t('design.attack')}</th><td data-testid="stat-attack">{preview.attack}</td></tr>
              <tr title={causes(land, editing.c, 'hardAttack', preview.hardAttack ?? 0) + '\n' + t('design.hardAttackWhy')}><th>{t('design.hardAttack')}</th><td data-testid="stat-hard-attack">{preview.hardAttack ?? 0}</td></tr>
              <tr title={t('design.breakthroughWhy', { per: (rules.combat.breakthrough?.perPointMilli ?? 0) / 10, max: (rules.combat.breakthrough?.maxCutMilli ?? 0) / 10 })}><th>{t('design.breakthrough')}</th><td data-testid="stat-breakthrough">{preview.breakthrough ?? 0}</td></tr>
              <tr title={t('design.reliabilityWhy', { ref: (rules.combat.reliability?.referenceMilli ?? 0) / 10 })}><th>{t('design.reliability')}</th><td data-testid="stat-reliability">{Math.floor((preview.reliabilityMilli ?? MILLI) / 10)}%</td></tr>
              <tr title={t('design.armourWhy', { cut: Math.floor((rules.combat.armourCutMilli ?? 0) / 10) })}><th>{t('design.armour')}</th><td>{t('army.armourValue', { hard: Math.floor((preview.hardnessMilli ?? 0) / 10), pierce: Math.floor((preview.piercingMilli ?? 0) / 10) })}</td></tr>
              {preview.effects && Object.keys(preview.effects).length > 0 && (
                <tr title={t('design.companiesWhy')}><th>{t('design.companies')}</th><td>{Object.keys(preview.effects).sort().map((k) => t(`effect.${k}` as TextKey, { n: Math.floor((preview.effects![k as keyof typeof preview.effects] ?? 0) / 10) })).join(', ')}</td></tr>
              )}
              <tr title={causes(land, editing.c, 'defence', preview.defence)}><th>{t('design.defence')}</th><td>{preview.defence}</td></tr>
              <tr title={t('design.orgWhy', { ref: rules.designs.referenceOrganisation })}><th>{t('design.organisation')}</th><td>{preview.organisation}</td></tr>
              <tr title={t('design.speedWhy')}><th>{t('design.speed')}</th><td>{t('army.speedValue', { km: preview.speedKmPerDay })}</td></tr>
              <tr title={t('design.supplyWhy')}><th>{t('design.supply')}</th><td>{(preview.supplyMilli / MILLI).toFixed(2)}</td></tr>
              <tr title={t('design.trainingWhy')}><th>{t('design.training')}</th><td>{t('recruit.daysLeft', { d: preview.trainingDays })}</td></tr>
              <tr title={t('design.groundWhy')}><th>{t('design.ground')}</th><td>{known(`unitType.${preview.unitType}`, preview.unitType)}</td></tr>
              {Object.keys(preview.equipment).sort().map((k) => (
                <tr key={k} title={t('design.equipmentWhy')}>
                  <th>{equipmentName(k)}</th>
                  <td>{t('design.equipmentNeed', { need: preview.equipment[k]!.toLocaleString(locale()), stock: (country.stockpile[k] ?? 0).toLocaleString(locale()) })}</td>
                </tr>
              ))}
            </tbody>
          </table>
          {editing.id && designUse(state, editing.id).field > 0 && <p className="hint">{t('design.refitWarning', { org: rules.designs.relinkOrganisationMilli / 10 })}</p>}
          {problem && <p className="bad">{problem}</p>}
          {supplyWarnings(state, player, preview.equipment).map((line) => <p key={line} className="bad">{line}</p>)}
          {!problem && lacking && <p className="hint" data-testid="design-lacking">{t('design.lacking', { tech: rt(`tech.${lacking}`) })}</p>}
          {pools && <p className="hint" data-testid="design-xp" title={t('design.xpWhy', { create: pools.designCreate, part: pools.designPerPart, min: pools.designMinEdit })}>{t('design.xpCost', { cost: xpCost(false), held: xpHeld })}</p>}
          <div className="build">
            <button disabled={!!problem} title={problem} onClick={() => save(false)} data-testid="design-save">{editing.id ? t('design.save') : t('design.create')}</button>
            {editing.id && <button disabled={!!problem} title={problem} onClick={() => save(true)}>{t('design.saveAsNew')}</button>}
            <button onClick={() => setEditing(null)}>{t('design.close')}</button>
          </div>
        </div>
      )}
      <p className="hint">{t('design.note')}</p>
    </div>
  );
}
