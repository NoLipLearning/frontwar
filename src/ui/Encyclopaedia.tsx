import { useState } from 'react';
import { t } from './lang/en';
import { BRIEFINGS, ENCYCLOPAEDIA } from './lang/encyclopaedia.en';

/** Every encyclopaedia page, by ID, in the order of the contents list. */
export const ENTRIES = Object.keys(ENCYCLOPAEDIA);
export const entryTitle = (id: string) => ENCYCLOPAEDIA[id]?.title ?? id;

interface Props {
  /** The page to open on, or '' for the contents. */
  page: string;
  onClose: () => void;
}

/** The in-game encyclopaedia: a short page on every idea in the game, with links between them. */
export function Encyclopaedia({ page, onClose }: Props) {
  const [at, setAt] = useState(page || 'basics');
  const entry = ENCYCLOPAEDIA[at] ?? ENCYCLOPAEDIA.basics!;
  return (
    <div className="overlay" role="dialog" aria-label={t('wiki.title')} data-testid="encyclopaedia">
      <section className="panel wide-panel wiki">
        <nav className="wiki-contents" aria-label={t('wiki.contents')}>
          <h2>{t('wiki.title')}</h2>
          <ul>
            {ENTRIES.map((id) => (
              <li key={id}><button className={`link${id === at ? ' active' : ''}`} aria-current={id === at ? 'page' : undefined} onClick={() => setAt(id)}>{entryTitle(id)}</button></li>
            ))}
          </ul>
        </nav>
        <article>
          <h1>{entry.title}</h1>
          {entry.body.split('\n\n').map((p, i) => <p key={i}>{p}</p>)}
          {entry.see.length > 0 && (
            <p className="muted">{t('wiki.see')} {entry.see.map((id, i) => (
              <span key={id}>{i > 0 ? ', ' : ''}<button className="link" onClick={() => setAt(id)}>{entryTitle(id)}</button></span>
            ))}</p>
          )}
          <div className="build"><button onClick={onClose}>{t('wiki.close')}</button></div>
        </article>
      </section>
    </div>
  );
}

/** The opening briefing for a country with its own Agenda tree: its situation and three sensible first moves. */
export function Briefing({ country, name, onClose, onMore }: { country: string; name: string; onClose: () => void; onMore: () => void }) {
  const b = BRIEFINGS[country];
  if (!b) return null;
  return (
    <div className="overlay" role="dialog" aria-label={t('briefing.title', { name })} data-testid="briefing">
      <section className="panel start-panel">
        <h1>{t('briefing.title', { name })}</h1>
        <p>{b.situation}</p>
        <h2>{t('briefing.moves')}</h2>
        <ol>{b.moves.map((m) => <li key={m}>{m}</li>)}</ol>
        <div className="build">
          <button className="primary" onClick={onClose} data-testid="briefing-close">{t('briefing.go')}</button>
          <button onClick={onMore}>{t('briefing.more')}</button>
        </div>
      </section>
    </div>
  );
}
