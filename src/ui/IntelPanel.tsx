import { locale } from './lang/language';
import { useState } from 'react';
import {
  INTEL_FIELDS, MILLI, atWar, decryptionDays, decryptionPaceMilli, estimate, intelContext, intelCostMilli, intelReport, nationFigures, sortedIds,
  type Command, type CommandResult, type Estimate, type GameState, type IntelField, type IntelReport, type LandData,
} from '../sim';
import { en as EN_KEYS, t, type TextKey } from './lang/en';
import { INTEL_RULES } from './useGame';
import { wt } from './lang/war.en';
import { countryName } from './names';

interface Props {
  state: GameState;
  player: string;
  issue: (command: Command) => CommandResult;
  land: LandData | undefined;
  /** The country whose land is picked on the map, or ''. */
  mapCountry: string;
}

const GREAT_POWERS = ['DEU', 'FRA', 'GBR', 'ITA', 'JPN', 'POL', 'SUN', 'USA'];

export function showEstimate(e: Estimate): string {
  if (e.kind === 'unknown') return t('intel.unknown');
  if (e.kind === 'exact') return e.value.toLocaleString(locale());
  return t('intel.range', { low: e.low.toLocaleString(locale()), high: e.high.toLocaleString(locale()) });
}

/** The tooltip for one field of intel: every cause and what it adds. */
export function levelWhy(report: IntelReport, field: IntelField, name: string): string {
  const lines = report.causes.filter((c) => c.points[field] !== 0).map((c) => `${t(`intel.cause.${c.cause}` as TextKey)}: ${c.points[field] > 0 ? '+' : ''}${c.points[field]}`);
  return t('intel.levelWhy', {
    field: t(`intel.field.${field}` as TextKey), name, level: report.levels[field],
    lines: lines.length > 0 ? lines.join('\n') : t('intel.noCauses'),
    unknown: INTEL_RULES.estimates.unknownBelow, exact: INTEL_RULES.estimates.exactFrom,
  });
}

const kindName = (prefix: string, id: string) => (`${prefix}.${id}` in EN_KEYS ? t(`${prefix}.${id}` as TextKey) : id);

/** What the player knows of every other country, how much its service costs, and the codes it breaks. */
export function IntelPanel({ state, player, issue, land, mapCountry }: Props) {
  const [picked, setPicked] = useState('');
  const me = state.countries[player];
  if (!me || !land) return null;
  const rules = INTEL_RULES;
  const context = intelContext(state, land, player);
  const target = picked !== '' && picked !== player ? picked : mapCountry !== player ? mapCountry : '';
  const name = (id: string) => countryName(state, id);
  const setBudget = (bureau: number, counter: number) => issue({ type: 'intel.budget', country: player, bureau, counter });
  const watch = new Set<string>([...context.neighbours, ...GREAT_POWERS, ...Object.keys(me.codesBroken)]);
  for (const id of sortedIds(state.countries)) if (atWar(state, player, id)) watch.add(id);
  if (me.intelFocus) watch.add(me.intelFocus);
  if (me.decryptTarget) watch.add(me.decryptTarget);
  if (target) watch.add(target);
  watch.delete(player);
  const rows = [...watch].filter((id) => state.countries[id]).sort((a, b) => Number(atWar(state, player, b)) - Number(atWar(state, player, a)) || name(a).localeCompare(name(b), 'en') || (a < b ? -1 : 1));
  const cost = intelCostMilli(rules, me.intelBureau, me.intelCounter);
  const level = (label: string, why: string, value: number, set: (n: number) => void, testid: string) => (
    <tr title={why}>
      <th>{label}</th>
      <td>
        <span className="stepper">
          <button disabled={value <= 0} title={value <= 0 ? wt('why.levelMin') : ''} onClick={() => set(value - 1)} data-testid={`${testid}-down`}>−</button>
          <span className="pips" data-testid={testid} aria-label={t('intel.level', { n: value, max: rules.maxLevel })}>
            {Array.from({ length: rules.maxLevel }, (_, i) => <i key={i} className={`pip${i < value ? '' : ' off'}`} />)}
            <span className="pips-n">{value}</span>
          </span>
          <button disabled={value >= rules.maxLevel} title={value >= rules.maxLevel ? wt('why.levelMax') : ''} onClick={() => set(value + 1)} data-testid={`${testid}-up`}>+</button>
        </span>
      </td>
    </tr>
  );
  const working = me.decryptTarget !== '' ? state.countries[me.decryptTarget] : undefined;
  return (
    <div data-testid="intel">
      <h2>{t('intel.service')}</h2>
      <table className="ledger plain">
        <tbody>
          {level(t('intel.bureau'), t('intel.bureauWhy', { per: rules.points.perBureauLevel, cost: rules.bureauCostDailyMilli / MILLI }), me.intelBureau, (n) => setBudget(n, me.intelCounter), 'intel-bureau')}
          {level(t('intel.counter'), t('intel.counterWhy', { per: rules.counterCutPerLevel, cost: rules.counterCostDailyMilli / MILLI }), me.intelCounter, (n) => setBudget(me.intelBureau, n), 'intel-counter')}
          <tr title={t('intel.costWhy', { bureau: me.intelBureau, b: rules.bureauCostDailyMilli / MILLI, counter: me.intelCounter, c: rules.counterCostDailyMilli / MILLI, have: (me.mandateMilli / MILLI).toFixed(1) })}>
            <th>{t('intel.cost')}</th>
            <td data-testid="intel-cost">{(cost / MILLI).toFixed(1)}</td>
          </tr>
        </tbody>
      </table>
      <h2>{t('intel.codes')}</h2>
      <ul className="queue">
        {working ? (
          <li title={t('intel.workingWhy', { need: rules.decryption.workNeededMilli / MILLI, bureau: me.intelBureau, pace: (decryptionPaceMilli(rules, me.intelBureau, working.intelCounter) / MILLI).toFixed(2), counter: working.intelCounter })} data-testid="intel-working">
            {t('intel.working', { name: working.name, done: Math.floor((me.decryptMilli * 100) / rules.decryption.workNeededMilli), days: decryptionDays(state, rules, player, working.id) })}
            <div className="bar"><div style={{ width: `${Math.min(100, (me.decryptMilli * 100) / rules.decryption.workNeededMilli)}%` }} /></div>
          </li>
        ) : (
          <li className="muted">{t('intel.idle')}</li>
        )}
        {Object.keys(me.codesBroken).sort().map((id) => (
          <li key={id} className="good" title={t('intel.readingWhy')} data-testid="intel-reading">{t('intel.reading', { name: name(id), days: me.codesBroken[id]! })}</li>
        ))}
      </ul>
      {target !== '' && <Target state={state} player={player} target={target} context={context} issue={issue} />}
      <h2 title={t('intel.watchWhy')}>{t('intel.watch')}</h2>
      <table className="resources intel-table" data-testid="intel-watch">
        <thead>
          <tr>
            <th>{t('intel.country')}</th>
            {INTEL_FIELDS.map((f) => <th key={f} className="num" title={t(`intel.field.${f}` as TextKey)}>{t(`intel.short.${f}` as TextKey)}</th>)}
          </tr>
        </thead>
        <tbody>
          {rows.map((id) => {
            const report = intelReport(state, rules, context, player, id);
            return (
              <tr key={id} className={id === target ? 'picked' : ''} onClick={() => setPicked(id)} data-testid="intel-row">
                <td className={atWar(state, player, id) ? 'bad' : ''}>{name(id)}</td>
                {INTEL_FIELDS.map((f) => (
                  <td key={f} className={`num ${levelClass(report.levels[f])}`} title={levelWhy(report, f, name(id))}><span className="meter"><i style={{ width: `${report.levels[f]}%` }} /><b>{report.levels[f]}</b></span></td>
                ))}
              </tr>
            );
          })}
        </tbody>
      </table>
      {target === '' && <p className="hint">{t('intel.pick')}</p>}
      <p className="hint">{t('intel.note')}</p>
    </div>
  );
}

const levelClass = (n: number) => (n >= 70 ? 'good' : n < INTEL_RULES.estimates.unknownBelow ? 'muted' : '');

function Target({ state, player, target, context, issue }: { state: GameState; player: string; target: string; context: ReturnType<typeof intelContext>; issue: Props['issue'] }) {
  const rules = INTEL_RULES;
  const me = state.countries[player]!;
  const them = state.countries[target]!;
  const report = intelReport(state, rules, context, player, target);
  const f = nationFigures(state, target);
  const see = (field: IntelField, what: string, value: number) => showEstimate(estimate(rules, value, report.levels[field], `${player}|${target}|${what}`, state.hour));
  const detail = (field: IntelField, prefix: string, record: Record<string, number>) =>
    report.levels[field] < rules.estimates.detailFrom
      ? <small className="muted">{t('intel.detailHidden', { n: rules.estimates.detailFrom })}</small>
      : <small className="muted">{Object.keys(record).sort().map((k) => `${kindName(prefix, k)} ${see(field, k, record[k]!)}`).join(' · ')}</small>;
  const rows: [IntelField, string, string, React.ReactNode][] = [
    ['army', t('intel.formations'), see('army', 'formations', f.formations), detail('army', 'formation', f.formationsByKind)],
    ['navy', t('intel.ships'), see('navy', 'ships', f.ships), detail('navy', 'ship', f.shipsByClass)],
    ['air', t('intel.aircraft'), see('air', 'aircraft', f.aircraft), detail('air', 'plane', f.aircraftByType)],
    ['industry', t('intel.workshops'), see('industry', 'workshops', f.workshops), null],
    ['industry', t('intel.arsenals'), see('industry', 'arsenals', f.arsenals), report.levels.industry < rules.estimates.detailFrom
      ? <small className="muted">{t('intel.detailHidden', { n: rules.estimates.detailFrom })}</small>
      : <small className="muted">{t('intel.producing')}: {f.producing.length === 0 ? t('intel.nothing') : f.producing.map((e) => kindName('equipment', e)).join(', ')}</small>],
  ];
  const reading = (me.codesBroken[target] ?? 0) > 0;
  const days = decryptionDays(state, rules, player, target);
  return (
    <div className="unit" data-testid="intel-target">
      <h2>{t('intel.target', { name: them.name })}</h2>
      <table className="resources">
        <thead>
          <tr><th></th><th className="num">{t('intel.intel')}</th><th>{t('intel.seen')}</th></tr>
        </thead>
        <tbody>
          {rows.map(([field, label, value, more]) => (
            <tr key={label} title={levelWhy(report, field, them.name)}>
              <td>{label}</td>
              <td className={`num ${levelClass(report.levels[field])}`}>{report.levels[field]}</td>
              <td data-testid={`intel-seen-${label}`}>{value}{more && <><br />{more}</>}</td>
            </tr>
          ))}
        </tbody>
      </table>
      <div className="build">
        <button title={t('intel.focusWhy', { n: rules.points.focus })} onClick={() => issue({ type: 'intel.focus', country: player, target: me.intelFocus === target ? '' : target })} data-testid="intel-focus">
          {me.intelFocus === target ? t('intel.focusOff', { name: them.name }) : t('intel.focusOn', { name: them.name })}
        </button>
        {me.decryptTarget === target ? (
          <button onClick={() => issue({ type: 'intel.decrypt', country: player, target: '' })} data-testid="intel-decrypt">{t('intel.decryptStop')}</button>
        ) : (
          <button
            disabled={reading || me.intelBureau <= 0}
            title={reading ? t('intel.alreadyReading') : me.intelBureau <= 0 ? t('intel.decryptNeedBureau') : `${t('intel.decryptWhy')}\n${wt('intelOdds.why', { need: rules.decryption.workNeededMilli / MILLI, pace: (decryptionPaceMilli(rules, me.intelBureau, them.intelCounter) / MILLI).toFixed(2), bureau: me.intelBureau, counter: them.intelCounter, days })}`}
            onClick={() => issue({ type: 'intel.decrypt', country: player, target })}
            data-testid="intel-decrypt"
          >
            {reading ? t('intel.alreadyReading') : t('intel.decrypt', { days })}
          </button>
        )}
      </div>
    </div>
  );
}
