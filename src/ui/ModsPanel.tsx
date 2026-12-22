import { useRef, useState } from 'react';
import { BASE_BOOKS, MODS_IN_USE } from '../game/setup';
import { checkMod, modWarnings, readModList, writeModList, type Mod, type ModList } from '../game/mods';
import { wt } from './lang/war.en';
import { st } from './lang/setup.en';
import guide from '../../docs/modding.md?raw';
import { tipFor } from './refusals';

/**
 * The Mods screen: add a mod file, turn mods on and off, put them in order, and see why one cannot
 * be used. The rules are put together when the game loads, so changes take effect on reload.
 */
export function ModsPanel({ onClose, online }: { onClose: () => void; online: boolean }) {
  const [list, setList] = useState<ModList>(readModList);
  const [problem, setProblem] = useState('');
  const file = useRef<HTMLInputElement>(null);
  const save = (next: ModList) => {
    setList(next);
    if (!writeModList(next)) setProblem(wt('mods.noStorage'));
  };
  const inUse = MODS_IN_USE.map((m) => m.id).join();
  const wanted = list.mods.filter((m) => list.on.includes(m.id) && checkMod(m, BASE_BOOKS).length === 0).map((m) => m.id).join();
  const changed = inUse !== wanted;
  const [dropping, setDropping] = useState(false);
  /** Adds mod files, one after another, each on top of the list the one before left. */
  const addFiles = async (files: File[]) => {
    let next = list;
    for (const picked of files) {
      let mod: Mod;
      try {
        mod = JSON.parse(await picked.text()) as Mod;
        if (!mod || typeof mod !== 'object' || Array.isArray(mod)) throw new Error('not a mod');
      } catch {
        setProblem(wt('mods.notJson'));
        continue;
      }
      const problems = checkMod(mod, BASE_BOOKS);
      setProblem(problems.length > 0 ? wt('mods.cannotUse', { n: problems.length }) : '');
      // Added even with problems, so the list can show what to fix; such a mod stays off.
      const id = typeof mod.id === 'string' ? mod.id : picked.name;
      next = { mods: [...next.mods.filter((m) => m.id !== id), { ...mod, id }], on: next.on };
    }
    if (next !== list) save(next);
  };
  const move = (i: number, by: number) => {
    const mods = [...list.mods];
    const [m] = mods.splice(i, 1);
    mods.splice(i + by, 0, m!);
    save({ ...list, mods });
  };
  return (
    <div className={`overlay over-start${dropping ? ' dropping' : ''}`} role="dialog" aria-label={wt('mods.title')} data-testid="mods"
      onDragOver={(e) => { e.preventDefault(); setDropping(true); }}
      onDragLeave={() => setDropping(false)}
      onDrop={(e) => { e.preventDefault(); setDropping(false); void addFiles([...e.dataTransfer.files]); }}>
      <section className="panel start-panel wide-panel">
        <h1>{wt('mods.title')}</h1>
        <p className="hint">{wt('mods.why')}</p>
        <p className="hint">{dropping ? st('mods.dropHere') : st('mods.drop')}</p>
        {problem && <p className="bad">{problem}</p>}
        {list.mods.length === 0 ? <p className="muted">{wt('mods.none')}</p> : (
          <table className="ledger plain" data-testid="mod-list">
            <thead><tr><th>{wt('mods.colOn')}</th><th>{wt('mods.colName')}</th><th>{wt('mods.colState')}</th><th /></tr></thead>
            <tbody>
              {list.mods.map((m, i) => {
                const problems = checkMod(m, BASE_BOOKS);
                const on = list.on.includes(m.id);
                const unknown = modWarnings(m, BASE_BOOKS);
                return (
                  <tr key={m.id}>
                    <td><input type="checkbox" aria-label={wt('mods.turnOn', { name: m.name })} checked={on} disabled={problems.length > 0} title={problems.length > 0 ? wt('why.modBroken') : ''} onChange={() => save({ ...list, on: on ? list.on.filter((x) => x !== m.id) : [...list.on, m.id] })} /></td>
                    <td><strong>{m.name}</strong> <small>{m.version}</small>{m.description && <div className="muted">{m.description}</div>}</td>
                    <td className={problems.length > 0 ? 'bad' : ''}>
                      {problems.length > 0 ? <ul>{problems.map((p) => <li key={p}>{p}</li>)}</ul> : MODS_IN_USE.some((u) => u.id === m.id) ? wt('mods.inUse') : on ? wt('mods.afterReload') : wt('mods.off')}
                      {unknown.length > 0 && <div className="hint" data-testid="mod-unknown">{wt('mods.unknown', { names: unknown.join(', ') })}</div>}
                    </td>
                    <td>
                      <button disabled={i === 0} title={tipFor(i === 0 && wt('why.first'), wt('mods.upWhy'))} aria-label={wt('mods.up')} onClick={() => move(i, -1)}>↑</button>
                      <button disabled={i === list.mods.length - 1} title={tipFor(i === list.mods.length - 1 && wt('why.last'), wt('mods.upWhy'))} aria-label={wt('mods.down')} onClick={() => move(i, 1)}>↓</button>
                      <button className="danger" onClick={() => save({ mods: list.mods.filter((x) => x.id !== m.id), on: list.on.filter((x) => x !== m.id) })}>{wt('mods.remove')}</button>
                    </td>
                  </tr>
                );
              })}
            </tbody>
          </table>
        )}
        <input ref={file} type="file" accept=".json,application/json" multiple hidden data-testid="mod-file" onChange={(e) => {
          const picked = [...(e.target.files ?? [])];
          e.target.value = '';
          void addFiles(picked);
        }} />
        <div className="build">
          <button data-testid="mod-add" onClick={() => file.current?.click()}>{wt('mods.add')}</button>
          <button className="primary" disabled={!changed || online} title={online ? wt('mods.notOnline') : !changed ? wt('why.noChange') : ''} data-testid="mod-reload" onClick={() => location.reload()}>{wt('mods.reload')}</button>
          <button data-testid="mod-guide" title={wt('mods.guideWhy')} onClick={() => {
            const link = document.createElement('a');
            link.href = URL.createObjectURL(new Blob([guide], { type: 'text/markdown' }));
            link.download = 'frontwar-modding.md';
            link.click();
            URL.revokeObjectURL(link.href);
          }}>{wt('mods.guide')}</button>
          <button onClick={onClose}>{wt('settings.close')}</button>
        </div>
        {changed && <p className="hint">{wt('mods.changedHint')}</p>}
      </section>
    </div>
  );
}
