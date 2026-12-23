import { useRef, useState, type CSSProperties, type ReactNode } from 'react';
import { ScrollArrows } from './ScrollArrows';
import { MILLI, POOLS, allyResearchMilli, checkDoctrineBoost, doctrinePool, poolMilli, type ExperiencePoolRules, dateFromHour, daysToFinish, modelGeneration, researchPace, researchSlots, techBonus, techIndex, techStatus, type Command, type CommandResult, type GameState, type ResearchRules, type TechRule } from '../sim';
import { effectText, researchText, rt } from './lang/research.en';
import { ArtIcon } from './Art';
import { brief3Or } from './brief3';
import { branchPicture, pictureFile, techPicture, type TechPicture } from './techPictures';
import { plainReason } from './refusals';

interface Props {
  state: GameState;
  player: string;
  rules: ResearchRules;
  /** Army, navy and air experience, spent here to hurry doctrines. */
  pools?: ExperiencePoolRules;
  issue: (command: Command) => CommandResult;
  /** The screen's banner (ScreenHead): name, key and close button. */
  head: ReactNode;
  equipmentName: (id: string) => string;
  flash: (text: string) => void;
}

const MODEL_FAMILIES = ['infantry_kit', 'support_kit', 'artillery', 'motor_transport', 'light_tank', 'medium_tank', 'heavy_tank', 'fighter', 'heavy_fighter', 'jet_fighter', 'close_support', 'bomber', 'naval_bomber', 'transport'];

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

const ART = `${import.meta.env.BASE_URL}art/`;

function TechArt({ picture, big = false, id }: { picture: TechPicture; big?: boolean; id?: string }) {
  return (
    <span className={`tech-pic ${picture.kind}${big ? ' big' : ''}`}>
      <img src={brief3Or(id ? [`tech-${id}`] : [], `${ART}${pictureFile(picture)}`)} alt="" aria-hidden="true" loading="lazy" />
    </span>
  );
}

/** Where the hover card sits: beside the technology, on whichever side has the room. */
interface Tip { tech: TechRule; style: CSSProperties }

/**
 * The research screen: fields of research down the left, the slots on top, and one field's tree
 * laid out with years running down the side and one line of development per column (Doctrines
 * instead as framed panels, one per doctrine group with its paths side by side). Hovering a technology shows
 * everything about it: every bonus and drawback, what it needs, what it leads to and how long it takes.
 */
export function ResearchScreen({ state, player, rules, pools, issue, head, equipmentName, flash }: Props) {
  const treeBox = useRef<HTMLDivElement>(null);
  const [branch, setBranch] = useState(rules.branches[0]!);
  const [tip, setTip] = useState<Tip | null>(null);
  const country = state.countries[player];
  if (!country) return null;
  const research = country.research;
  const index = techIndex(rules);
  const slots = researchSlots(state, rules, player);
  const ally = allyResearchMilli(state, rules, player);
  const speed = techBonus(state, player, 'research.speed') + ally;
  const name = (id: string) => rt(`tech.${id}`);
  const lines = branchColumns(rules, branch);
  const years = [...new Set(lines.flat().map((t) => t.year))].sort((a, b) => a - b);
  const yearRow = (year: number) => years.indexOf(year) + 2;

  const start = (tech: TechRule) => {
    const result = issue({ type: 'research.start', country: player, tech: tech.id });
    flash(result.ok ? rt('research.started', { name: name(tech.id) }) : result.reason);
  };

  // A technology not yet started would take the biggest waiting Agenda bonus of its branch.
  const waitingBoost = (tech: TechRule) => research.boosts?.find((b) => b.branch === tech.branch)?.milli ?? 0;
  const paceWhy = (tech: TechRule, boostMilli = waitingBoost(tech)) => {
    const pace = researchPace(state, rules, player, tech, state.hour, undefined, boostMilli);
    let why = pace.aheadMilli > 0 ? rt('research.paceAhead', { pct: pace.aheadMilli / 10, year: tech.year }) : pace.behindMilli > 0 ? rt('research.paceBehind', { pct: pace.behindMilli / 10, year: tech.year }) : rt('research.paceNormal');
    if (pace.speedMilli > 0) why += rt('research.paceSpeed', { pct: pace.speedMilli / 10 });
    if (pace.allyMilli > 0) why += rt('research.paceAlly', { pct: pace.allyMilli / 10 });
    if (pace.conditionMilli !== 0) why += rt('research.paceConditions', { pct: pace.conditionMilli / 10 });
    if (pace.boostMilli > 0) why += rt('research.paceBoost', { pct: pace.boostMilli / 10 });
    return { pace, why };
  };

  const chosen = (tech: TechRule) => {
    for (const id of [...research.done, ...research.active.map((p) => p.tech)]) {
      const p = index.get(id)?.path;
      if (p && tech.path && p.group === tech.path.group) return p.name;
    }
    return '';
  };

  const statusText = (tech: TechRule) => {
    const status = techStatus(state, rules, player, tech.id);
    const needs = tech.requires.filter((r) => !research.done.includes(r)).map(name).join(', ');
    return status === 'locked' ? rt('research.status.locked', { needs })
      : status === 'closed' ? rt('research.status.closed', { path: rt(`path.${chosen(tech)}`) })
      : rt(`research.status.${status}`);
  };

  const progressOf = (tech: TechRule) => research.active.find((p) => p.tech === tech.id)?.progressMilli ?? research.partial[tech.id] ?? 0;

  const showTip = (tech: TechRule, el: HTMLElement) => {
    const r = el.getBoundingClientRect();
    // The interface may be scaled as a whole: places measured on screen are divided back.
    const scale = Number(getComputedStyle(document.documentElement).getPropertyValue('--ui-scale')) || 1;
    const width = el.ownerDocument.documentElement.clientWidth;
    const card = 22 * parseFloat(getComputedStyle(document.documentElement).fontSize) * scale;
    const style: CSSProperties = r.right + card + 12 < width ? { left: (r.right + 8) / scale } : { left: Math.max(8, r.left - card - 8) / scale };
    if (r.top > window.innerHeight / 2) style.bottom = Math.max(8, window.innerHeight - r.bottom) / scale;
    else style.top = Math.max(8, r.top) / scale;
    setTip({ tech, style });
  };

  const card = (tech: TechRule) => {
    const status = techStatus(state, rules, player, tech.id);
    const progress = progressOf(tech);
    const days = daysToFinish(state, rules, player, tech, progress);
    const pct = status === 'done' ? 100 : Math.min(100, Math.floor((progress * 100) / Math.max(1, researchPace(state, rules, player, tech).costMilli)));
    const good = Object.values(tech.effects).length;
    return (
      <button
        key={tech.id}
        className={`tech tech-${status}`}
        data-testid={`tech-${tech.id}`}
        aria-disabled={status !== 'available'}
        aria-describedby={tip?.tech.id === tech.id ? 'tech-tip' : undefined}
        onClick={() => start(tech)}
        onMouseEnter={(e) => showTip(tech, e.currentTarget)}
        onFocus={(e) => showTip(tech, e.currentTarget)}
        onMouseLeave={() => setTip(null)}
        onBlur={() => setTip(null)}
      >
        <TechArt picture={techPicture(tech)} id={tech.id} />
        <span className="tech-body">
          <span className="tech-name">{name(tech.id)}</span>
          <span className="tech-foot">
            <span className="tech-state">{rt(`research.short.${status}`)}</span>
            {status !== 'done' && status !== 'closed' && <span>{rt('research.days', { n: days })}</span>}
            {status === 'done' && good > 0 && <span aria-hidden="true">✓</span>}
          </span>
        </span>
        {(status === 'active' || (status !== 'done' && pct > 0)) && <span className="tech-progress"><span style={{ width: `${pct}%` }} /></span>}
      </button>
    );
  };

  /** A tall card hung from the bottom of a low technology must not run off the top. */
  const keepOnScreen = (el: HTMLDivElement | null) => {
    if (!el || el.getBoundingClientRect().top >= 8) return;
    const scale = Number(getComputedStyle(document.documentElement).getPropertyValue('--ui-scale')) || 1;
    el.style.bottom = 'auto';
    el.style.top = `${8 / scale}px`;
  };

  /** The hover card: everything a technology does, needs and leads to. */
  const tipCard = (tech: TechRule) => {
    const status = techStatus(state, rules, player, tech.id);
    const effects = Object.keys(tech.effects).sort().map((key) => ({ key, ...effectText(key, tech.effects[key]!, equipmentName) }));
    const gives = effects.filter((e) => e.good);
    const costs = effects.filter((e) => !e.good);
    const { why } = paceWhy(tech);
    const days = daysToFinish(state, rules, player, tech, progressOf(tech));
    const leads = rules.techs.filter((t) => t.requires.includes(tech.id));
    const others = tech.path ? [...new Set(rules.techs.filter((t) => t.path && t.path.group === tech.path!.group && t.path.name !== tech.path!.name).map((t) => rt(`path.${t.path!.name}`)))] : [];
    return (
      <div id="tech-tip" className="tech-tip panel" role="tooltip" style={tip!.style} ref={keepOnScreen} data-testid="tech-tip">
        <div className="tech-tip-head">
          <TechArt picture={techPicture(tech)} id={tech.id} big />
          <div>
            <strong>{name(tech.id)}</strong>
            <div className="muted">{rt('research.tip.year', { year: tech.year })} · {rt(`research.branch.${tech.branch}`)}</div>
            <div className={`tech-tip-status tech-tip-${status}`}>{statusText(tech)}</div>
          </div>
        </div>
        {tech.model && <p>{rt('research.tip.model', { family: rt(`model.${tech.model.family}`), generation: rt('model.generation', { n: tech.model.generation }) })}</p>}
        {gives.length > 0 && (
          <>
            <h3>{rt('research.tip.gives')}</h3>
            <ul className="tech-tip-effects">{gives.map((e) => <li key={e.key} className="good">{e.text}</li>)}</ul>
          </>
        )}
        {costs.length > 0 && (
          <>
            <h3>{rt('research.tip.costs')}</h3>
            <ul className="tech-tip-effects">{costs.map((e) => <li key={e.key} className="bad">{e.text}</li>)}</ul>
          </>
        )}
        {effects.length === 0 && !tech.model && <p className="muted">{rt('research.tip.none')}</p>}
        {`techNote.${tech.id}` in researchText && <p data-testid={`tech-note-${tech.id}`}>{rt(`techNote.${tech.id}`)}</p>}
        {others.length > 0 && <p className="bad">{rt('research.tip.choice', { others: others.join(', ') })}</p>}
        {tech.requires.length > 0 && (
          <>
            <h3>{rt('research.tip.needs')}</h3>
            <ul className="tech-tip-list">
              {tech.requires.map((r) => {
                const have = research.done.includes(r);
                return <li key={r} className={have ? 'good' : 'bad'}>{have ? '✓' : '✗'} {name(r)} <small className="muted">({rt(have ? 'research.tip.have' : 'research.tip.missing')})</small></li>;
              })}
            </ul>
          </>
        )}
        {leads.length > 0 && (
          <>
            <h3>{rt('research.tip.leads')}</h3>
            <p className="muted">{leads.map((t) => name(t.id)).join(', ')}</p>
          </>
        )}
        {status !== 'done' && <p className="muted">{rt('research.tip.time', { n: days, base: tech.days, why })}</p>}
        {effects.length > 0 && (rules.phaseInDays ?? 0) > 0 && status !== 'done' && <p className="muted">{rt('research.tip.phase', { days: rules.phaseInDays ?? 0 })}</p>}
      </div>
    );
  };

  const lineName = (line: TechRule[]) => {
    const first = line[0]!;
    if (first.model && `model.${first.model.family}` in researchText) return rt(`model.${first.model.family}`);
    if (first.path) return rt(`path.${first.path.name}`);
    return '';
  };

  const bonuses = Object.keys(research.bonus).sort().filter((k) => research.bonus[k] !== 0);

  return (
    <>
      <section className="panel research" data-testid="research-screen">
        {head}
        <div className="research-head">
          <span
            className="muted"
            title={`${rt('research.slotsWhy', { base: slots.base, industry: slots.fromIndustry, factories: slots.factories, next: slots.nextAt > 0 ? rt('research.slotsNext', { n: slots.nextAt }) : rt('research.slotsTop'), fromResearch: slots.fromResearch })}${slots.fromAgenda > 0 ? rt('research.slotsAgenda', { n: slots.fromAgenda }) : ''}${research.boosts?.length ? rt('research.boostsWaiting', { list: research.boosts.map((b) => rt('research.boostItem', { branch: rt(`research.branch.${b.branch}`), pct: b.milli / 10, n: b.uses })).join(', ') }) : ''}`}
            data-testid="research-slot-count"
          >
            {rt('research.slots')}: {research.active.length} / {slots.total}
          </span>
          <span className="muted" title={rt('research.speedWhy', { bonus: (speed - ally) / 10, ally: ally / 10, per: (rules.ally?.perMemberMilli ?? 0) / 10, max: (rules.ally?.maxMilli ?? 0) / 10 })}>{rt('research.speed', { pct: 100 + speed / 10 })}</span>
          {pools && (
            <span className="muted" data-testid="research-experience" title={rt('research.xpWhy', { cost: pools.doctrine.cost, share: pools.doctrine.shareMilli / 10, max: pools.max })}>
              {POOLS.map((pool, i) => <span key={pool} className="xp-pool">{i > 0 ? ' · ' : ''}<ArtIcon id={`experience${pool[0]!.toUpperCase()}${pool.slice(1)}`} />{rt(`research.xp.${pool}`, { n: Math.floor(poolMilli(state, pools, player, pool) / MILLI) })}</span>)}
            </span>
          )}
        </div>
        <div className="research-slots">
          {Array.from({ length: slots.total }, (_, i) => {
            const project = research.active[i];
            const tech = project ? index.get(project.tech) : undefined;
            if (!project || !tech) return <div key={i} className="slot slot-empty" data-testid="research-slot">{rt('research.emptySlot')}</div>;
            const { pace, why } = paceWhy(tech, project.boost?.milli ?? 0);
            const pct = Math.min(100, Math.floor((project.progressMilli * 100) / pace.costMilli));
            return (
              <div key={i} className="slot" data-testid="research-slot" title={rt('research.progressWhy', { done: (project.progressMilli / MILLI).toFixed(0), cost: tech.days, daily: (pace.dailyMilli / MILLI).toFixed(2), why })}>
                <TechArt picture={techPicture(tech)} id={tech.id} />
                <div className="slot-body">
                  <div className="queue-head">
                    <strong>{name(tech.id)}</strong>
                    {pools && doctrinePool(pools, rules, tech.id) && (() => {
                      const why = plainReason(checkDoctrineBoost(state, pools, rules, player, tech.id), 'experience.doctrine');
                      return (
                        <button disabled={why !== ''} data-testid="research-xp-boost" title={why || rt('research.boostWhy', { cost: pools.doctrine.cost, pool: rt(`research.xpPool.${doctrinePool(pools, rules, tech.id)}`), share: pools.doctrine.shareMilli / 10 })}
                          onClick={() => { const r = issue({ type: 'experience.doctrine', country: player, tech: tech.id }); if (!r.ok) flash(r.reason); }}>
                          {rt('research.boost', { cost: pools.doctrine.cost })}
                        </button>
                      );
                    })()}
                    <button onClick={() => issue({ type: 'research.stop', country: player, tech: tech.id })} title={rt('research.stopWhy')}>{rt('research.stop')}</button>
                  </div>
                  <div className="bar"><div style={{ width: `${pct}%` }} /></div>
                  <small className="muted">{rt('research.daysLeft', { n: daysToFinish(state, rules, player, tech, project.progressMilli) })}</small>
                </div>
              </div>
            );
          })}
        </div>
        <div className="research-main">
          <div className="research-branches" role="tablist" aria-label={rt('research.branches')} aria-orientation="vertical">
            {rules.branches.map((b) => {
              const techs = rules.techs.filter((t) => t.branch === b);
              const done = techs.filter((t) => research.done.includes(t.id)).length;
              const active = techs.filter((t) => research.active.some((p) => p.tech === t.id)).length;
              return (
                <button key={b} role="tab" aria-selected={branch === b} className={branch === b ? 'active' : ''} onClick={() => { setBranch(b); setTip(null); }} data-testid={`research-branch-${b}`} title={rt('research.branchWhy', { name: rt(`research.branch.${b}`), done, total: techs.length, active })}>
                  <TechArt picture={branchPicture(b)} />
                  <span className="branch-name">{rt(`research.branch.${b}`)}</span>
                  <small>{rt('research.branchCount', { done, total: techs.length })}{active > 0 ? ' ●' : ''}</small>
                </button>
              );
            })}
          </div>
          {branch === 'doctrine' ? (
            <div className="research-tree doctrine-page" data-testid="doctrine-page" onScroll={() => setTip(null)}>
              {[...new Set(rules.techs.filter((t) => t.branch === branch && t.path).map((t) => t.path!.group))].map((group) => {
                const techs = rules.techs.filter((t) => t.branch === branch && t.path?.group === group);
                const paths = [...new Set(techs.map((t) => t.path!.name))];
                const pool = pools ? doctrinePool(pools, rules, techs[0]!.id) : undefined;
                const picked = paths.find((p) => techs.some((t) => t.path!.name === p && (research.done.includes(t.id) || research.active.some((a) => a.tech === t.id))));
                return (
                  <section key={group} className="doctrine-group" data-testid={`doctrine-${group}`}>
                    <header>
                      <strong>{rt(`research.group.${group}`)}</strong>
                      {pool && pools && <span className="muted" title={rt('research.xpWhy', { cost: pools.doctrine.cost, share: pools.doctrine.shareMilli / 10, max: pools.max })}><ArtIcon id={`experience${pool[0]!.toUpperCase()}${pool.slice(1)}`} /> {Math.floor(poolMilli(state, pools, player, pool) / MILLI)}</span>}
                      <small className="muted">{picked ? rt('research.pathChosen', { name: rt(`path.${picked}`) }) : rt('research.pathOpen')}</small>
                    </header>
                    <div className="doctrine-paths" style={{ gridTemplateColumns: `repeat(${paths.length}, minmax(0, 1fr))` }}>
                      {paths.map((path) => (
                        <div key={path} className={`doctrine-path${picked === path ? ' chosen' : picked ? ' closed' : ''}`}>
                          <div className="doctrine-path-name">{rt(`path.${path}`)}</div>
                          {techs.filter((t) => t.path!.name === path).sort((a, b) => a.year - b.year || (a.id < b.id ? -1 : 1)).map((t, i) => (
                            <div key={t.id} className="doctrine-step">{i > 0 && <span className="doctrine-link" aria-hidden="true" />}{card(t)}</div>
                          ))}
                        </div>
                      ))}
                    </div>
                  </section>
                );
              })}
            </div>
          ) : (
          <div ref={treeBox} className="research-tree vertical" style={{ gridTemplateColumns: `4.2rem repeat(${lines.length}, minmax(10.5rem, 1fr))` }} onScroll={() => setTip(null)}>
            <div className="tree-corner" style={{ gridRow: 1, gridColumn: 1 }} />
            {years.map((year) => (
              <div key={year} className={`tree-year${year <= dateFromHour(state.hour).year ? ' past' : ''}`} style={{ gridRow: yearRow(year), gridColumn: 1 }}>{year}</div>
            ))}
            {lines.map((line, c) => {
              const from = yearRow(line[0]!.year);
              const to = yearRow(line[line.length - 1]!.year);
              const label = lineName(line);
              return [
                <div key={`label-${c}`} className="tree-line-name" style={{ gridRow: 1, gridColumn: c + 2 }}>{label}</div>,
                to > from ? <div key={`link-${c}`} className="tree-link" style={{ gridColumn: c + 2, gridRow: `${from} / ${to + 1}` }} aria-hidden="true" /> : null,
                ...years.map((year) => {
                  const here = line.filter((t) => t.year === year);
                  if (here.length === 0) return null;
                  return (
                    <div key={`${c}-${year}`} className="tree-cell" style={{ gridRow: yearRow(year), gridColumn: c + 2 }}>
                      {here.map(card)}
                    </div>
                  );
                }),
              ];
            })}
          </div>
          )}
          <ScrollArrows box={treeBox} />
          <div className="research-summary">
            <div title={rt('research.modelsWhy')}>
              <h2>{rt('research.models')}</h2>
              <ul className="research-models">
                {MODEL_FAMILIES.map((f) => {
                  const g = modelGeneration(state, rules, player, f);
                  const tech = rules.techs.find((t) => t.model?.family === f && t.model.generation === g);
                  return (
                    <li key={f}>
                      {tech && <TechArt picture={techPicture(tech)} id={tech.id} />}
                      <span>{rt(`model.${f}`)}<br /><small className="muted">{tech ? name(tech.id) : '-'} ({rt('model.generation', { n: g })})</small></span>
                    </li>
                  );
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
        </div>
        {(research.phase?.length ?? 0) > 0 && <p className="hint" data-testid="research-phasing">{rt('research.phasing', { days: rules.phaseInDays ?? 0 })}</p>}
        <p className="hint">{rt('research.hint')}</p>
      </section>
      {tip && tipCard(tip.tech)}
    </>
  );
}
