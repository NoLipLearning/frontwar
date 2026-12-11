import { useState } from 'react';
import { MILLI, allyResearchMilli, daysToFinish, modelGeneration, researchPace, researchSlots, techBonus, techIndex, techStatus, type Command, type CommandResult, type GameState, type ResearchRules, type TechRule } from '../sim';
import { effectText, researchText, rt } from './lang/research.en';

interface Props {
  state: GameState;
  player: string;
  rules: ResearchRules;
  issue: (command: Command) => CommandResult;
  onClose: () => void;
  equipmentName: (id: string) => string;
  flash: (text: string) => void;
}

const MODEL_FAMILIES = ['infantry_kit', 'support_kit', 'artillery', 'motor_transport', 'light_tank', 'fighter', 'close_support', 'bomber'];

/**
 * Lays a branch out as columns, one per line of development: a technology carries on in the
 * column of what it builds on when it is the natural next step (same equipment type or path,
 * else the earliest follower), and starts a new column otherwise. Rows are years.
 */
export function branchColumns(rules: ResearchRules, branch: string): TechRule[][] {
  const techs = rules.techs.filter((t) => t.branch === branch).sort((a, b) => a.year - b.year || (a.id < b.id ? -1 : 1));
  const index = techIndex(rules);
  const parent = (t: TechRule) => t.requires.map((r) => index.get(r)!).find((r) => r && r.branch === branch);
  const heir = new Map<string, string>();
  for (const t of techs) {
    const p = parent(t);
    if (!p) continue;
    const same = (t.model && p.model && t.model.family === p.model.family) || (t.path && p.path && t.path.name === p.path.name);
    const current = heir.get(p.id);
    const currentSame = current ? (() => { const c = index.get(current)!; return (c.model && p.model && c.model.family === p.model.family) || (c.path && p.path && c.path.name === p.path.name); })() : false;
    if (!current || (same && !currentSame)) heir.set(p.id, t.id);
  }
  const column = new Map<string, number>();
  const columns: TechRule[][] = [];
  for (const t of techs) {
    const p = parent(t);
    const at = p && heir.get(p.id) === t.id ? column.get(p.id) : undefined;
    if (at === undefined) {
      column.set(t.id, columns.length);
      columns.push([t]);
    } else {
      column.set(t.id, at);
      columns[at]!.push(t);
    }
  }
  // Lines that begin in the same year sit together by doctrine group or equipment type.
  const key = (col: TechRule[]) => col[0]!.path?.group ?? col[0]!.model?.family ?? col[0]!.id;
  return columns.sort((x, y) => x[0]!.year - y[0]!.year || (key(x) < key(y) ? -1 : key(x) > key(y) ? 1 : 0) || (x[0]!.id < y[0]!.id ? -1 : 1));
}

/** The research tree: slots at the top, one branch at a time below, laid out by year. */
export function ResearchScreen({ state, player, rules, issue, onClose, equipmentName, flash }: Props) {
  const [branch, setBranch] = useState(rules.branches[0]!);
  const country = state.countries[player];
  if (!country) return null;
  const research = country.research;
  const index = techIndex(rules);
  const slots = researchSlots(state, rules, player);
  const ally = allyResearchMilli(state, rules, player);
  const speed = techBonus(state, player, 'research.speed') + ally;
  const name = (id: string) => rt(`tech.${id}`);
  const columns = branchColumns(rules, branch);
  const years = [...new Set(columns.flat().map((t) => t.year))].sort((a, b) => a - b);

  const start = (tech: TechRule) => {
    const result = issue({ type: 'research.start', country: player, tech: tech.id });
    flash(result.ok ? rt('research.started', { name: name(tech.id) }) : result.reason);
  };

  const paceWhy = (tech: TechRule) => {
    const pace = researchPace(state, rules, player, tech);
    let why = pace.aheadMilli > 0 ? rt('research.paceAhead', { pct: pace.aheadMilli / 10, year: tech.year }) : pace.behindMilli > 0 ? rt('research.paceBehind', { pct: pace.behindMilli / 10, year: tech.year }) : rt('research.paceNormal');
    if (pace.speedMilli > 0) why += rt('research.paceSpeed', { pct: pace.speedMilli / 10 });
    if (pace.allyMilli > 0) why += rt('research.paceAlly', { pct: pace.allyMilli / 10 });
    return { pace, why };
  };

  const card = (tech: TechRule) => {
    const status = techStatus(state, rules, player, tech.id);
    const needs = tech.requires.filter((r) => !research.done.includes(r)).map(name).join(', ');
    const statusText =
      status === 'locked' ? rt('research.status.locked', { needs })
      : status === 'closed' ? rt('research.status.closed', { path: rt(`path.${chosen(tech)}`) })
      : rt(`research.status.${status}`);
    const days = daysToFinish(state, rules, player, tech, research.active.find((p) => p.tech === tech.id)?.progressMilli ?? research.partial[tech.id] ?? 0);
    const kept = research.partial[tech.id];
    return (
      <button
        key={tech.id}
        className={`tech tech-${status}`}
        data-testid={`tech-${tech.id}`}
        disabled={status !== 'available'}
        onClick={() => start(tech)}
        title={statusText}
      >
        <span className="tech-name">{name(tech.id)}</span>
        {tech.path && <span className="tech-path">{rt('research.path', { path: rt(`path.${tech.path.name}`) })}</span>}
        <span className="tech-effects">
          {Object.keys(tech.effects)
            .sort()
            .map((key) => ({ key, ...effectText(key, tech.effects[key]!, equipmentName) }))
            .sort((a, b) => Number(b.good) - Number(a.good))
            .map((e) => <span key={e.key} className={e.good ? 'good' : 'bad'}>{e.text}</span>)}
          {`techNote.${tech.id}` in researchText && <span className="muted" data-testid={`tech-note-${tech.id}`}>{rt(`techNote.${tech.id}`)}</span>}
        </span>
        <span className="tech-foot">
          <span>{statusText}</span>
          {status !== 'done' && (
            <span title={rt('research.daysWhy', { n: days, base: tech.days })}>
              {kept ? rt('research.kept', { pct: Math.floor((kept * 100) / (tech.days * MILLI)) }) + ' · ' : ''}
              {rt('research.days', { n: days })}
            </span>
          )}
        </span>
      </button>
    );
  };

  const chosen = (tech: TechRule) => {
    for (const id of [...research.done, ...research.active.map((p) => p.tech)]) {
      const p = index.get(id)?.path;
      if (p && tech.path && p.group === tech.path.group) return p.name;
    }
    return '';
  };

  const bonuses = Object.keys(research.bonus).sort().filter((k) => research.bonus[k] !== 0);

  return (
    <div className="research-overlay" data-testid="research-screen" onClick={onClose}>
      <section className="panel research" onClick={(e) => e.stopPropagation()}>
        <div className="research-head">
          <h1>{rt('research.title')}</h1>
          <span
            className="muted"
            title={rt('research.slotsWhy', { base: slots.base, industry: slots.fromIndustry, factories: slots.factories, next: slots.nextAt > 0 ? rt('research.slotsNext', { n: slots.nextAt }) : rt('research.slotsTop'), fromResearch: slots.fromResearch })}
            data-testid="research-slot-count"
          >
            {rt('research.slots')}: {research.active.length} / {slots.total}
          </span>
          <span className="muted" title={rt('research.speedWhy', { bonus: (speed - ally) / 10, ally: ally / 10, per: (rules.ally?.perMemberMilli ?? 0) / 10, max: (rules.ally?.maxMilli ?? 0) / 10 })}>{rt('research.speed', { pct: 100 + speed / 10 })}</span>
          <button onClick={onClose} data-testid="research-close">{rt('research.close')}</button>
        </div>
        <div className="research-slots">
          {Array.from({ length: slots.total }, (_, i) => {
            const project = research.active[i];
            const tech = project ? index.get(project.tech) : undefined;
            if (!project || !tech) return <div key={i} className="slot slot-empty" data-testid="research-slot">{rt('research.emptySlot')}</div>;
            const { pace, why } = paceWhy(tech);
            const pct = Math.min(100, Math.floor((project.progressMilli * 100) / pace.costMilli));
            return (
              <div key={i} className="slot" data-testid="research-slot" title={rt('research.progressWhy', { done: (project.progressMilli / MILLI).toFixed(0), cost: tech.days, daily: (pace.dailyMilli / MILLI).toFixed(2), why })}>
                <div className="queue-head">
                  <strong>{name(tech.id)}</strong>
                  <button onClick={() => issue({ type: 'research.stop', country: player, tech: tech.id })} title={rt('research.stopWhy')}>{rt('research.stop')}</button>
                </div>
                <div className="bar"><div style={{ width: `${pct}%` }} /></div>
                <small className="muted">{rt('research.daysLeft', { n: daysToFinish(state, rules, player, tech, project.progressMilli) })}</small>
              </div>
            );
          })}
        </div>
        <div className="tabs" role="tablist">
          {rules.branches.map((b) => (
            <button key={b} role="tab" aria-selected={branch === b} className={branch === b ? 'active' : ''} onClick={() => setBranch(b)} data-testid={`research-branch-${b}`}>
              {rt(`research.branch.${b}`)}
            </button>
          ))}
        </div>
        <div className="research-tree" style={{ gridTemplateColumns: `3.5em repeat(${columns.length}, minmax(170px, 1fr))` }}>
          {years.map((year, row) => (
            <div key={year} className="tree-year" style={{ gridRow: row + 1, gridColumn: 1 }}>{year}</div>
          ))}
          {columns.map((col, c) =>
            years.map((year, row) => {
              const here = col.filter((t) => t.year === year);
              if (here.length === 0) return null;
              return (
                <div key={`${c}-${year}`} className="tree-cell" style={{ gridRow: row + 1, gridColumn: c + 2 }}>
                  {here.map(card)}
                </div>
              );
            }),
          )}
        </div>
        <div className="research-summary">
          <div title={rt('research.modelsWhy')}>
            <h2>{rt('research.models')}</h2>
            <ul>
              {MODEL_FAMILIES.map((f) => {
                const g = modelGeneration(state, rules, player, f);
                const tech = rules.techs.find((t) => t.model?.family === f && t.model.generation === g);
                return <li key={f}>{rt(`model.${f}`)}: {tech ? name(tech.id) : '-'} <small className="muted">({rt('model.generation', { n: g })})</small></li>;
              })}
            </ul>
          </div>
          <div>
            <h2>{rt('research.bonuses')}</h2>
            {bonuses.length === 0 ? <p className="muted">{rt('research.noBonuses')}</p> : (
              <ul data-testid="research-bonuses">
                {bonuses.map((k) => {
                  const e = effectText(k, techBonus(state, player, k), equipmentName);
                  return <li key={k} className={e.good ? 'good' : 'bad'}>{e.text}</li>;
                })}
              </ul>
            )}
          </div>
        </div>
        {(research.phase?.length ?? 0) > 0 && <p className="hint" data-testid="research-phasing">{rt('research.phasing', { days: rules.phaseInDays ?? 0 })}</p>}
        <p className="hint">{rt('research.hint')}</p>
      </section>
    </div>
  );
}
