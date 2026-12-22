import { useState, type ReactNode } from 'react';
import { SET_UP, type FirstMove, type FirstMoveId } from './firstMoves';
import { t } from './lang/en';
import { st } from './lang/setup.en';
import { countryAbout } from './StartScreen';
import { BRIEFINGS, ENCYCLOPAEDIA } from './lang/encyclopaedia.en';

/** Every encyclopaedia page, by ID, in the order of the contents list. */
export const ENTRIES = Object.keys(ENCYCLOPAEDIA);
export const entryTitle = (id: string) => ENCYCLOPAEDIA[id]?.title ?? id;

interface Props {
  /** The page to open on, or '' for the contents. */
  page: string;
  /** The screen's banner (ScreenHead). */
  head: ReactNode;
}

/** The in-game encyclopaedia: a short page on every idea in the game, with links between them. */
export function Encyclopaedia({ page, head }: Props) {
  const [at, setAt] = useState(page || 'basics');
  const entry = ENCYCLOPAEDIA[at] ?? ENCYCLOPAEDIA.basics!;
  return (
      <section className="panel wiki-screen" aria-label={t('wiki.title')} data-testid="encyclopaedia">
        {head}
        <div className="wiki">
        <nav className="wiki-contents" aria-label={t('wiki.contents')}>
          <h2>{t('wiki.contents')}</h2>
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
        </article>
        </div>
      </section>
  );
}

/** The opening briefing: the country's situation, the first moves as buttons that open their screens (ticked once done), and advice for the long run. */
export function Briefing({ country, name, year, moves, onMove, onClose, onDismiss, onMore }: { country: string; name: string; year: number; moves: FirstMove[]; onMove: (id: FirstMoveId) => void; onClose: () => void; onDismiss: () => void; onMore: () => void }) {
  // The countries' own briefings tell of 1936; a later start has moved on from them.
  const b = year === 1936 ? BRIEFINGS[country] : undefined;
  return (
    <section className="panel briefing" aria-label={t('briefing.title', { name, year })} data-testid="briefing">
        <h1>{t('briefing.title', { name, year })}</h1>
        <p>{b?.situation ?? (year === 1936 ? countryAbout(country, name) : st('country.note1939'))}</p>
        {moves.length > 0 && (
          <>
            <h2>{t('briefing.first')}</h2>
            <ol className="first-moves" data-testid="first-moves">
              {moves.map((m, i) => (
                <li key={m.id}>
                  <button className={m.done ? 'done' : ''} title={t(`briefing.do.${m.id}Why`)} onClick={() => onMove(m.id)} data-testid={`move-${m.id}`}>
                    <span className="move-mark" aria-label={m.done ? t('briefing.done') : undefined}>{m.done ? '✓' : i + 1}</span>
                    <span>{t(`briefing.do.${m.id}`)}{SET_UP.includes(m.id) && <small className="muted">{t('briefing.setUp')}</small>}</span>
                  </button>
                </li>
              ))}
            </ol>
            <p className="hint">{t('briefing.back')}</p>
          </>
        )}
        {b && <><h2>{t('briefing.moves')}</h2><ul>{b.moves.map((m) => <li key={m}>{m}</li>)}</ul></>}
        <div className="build">
          <button className="primary" onClick={onClose} data-testid="briefing-close">{t('briefing.go')}</button>
          {moves.length > 0 && <button onClick={onDismiss} title={t('briefing.dismissWhy')} data-testid="briefing-dismiss">{t('briefing.dismiss')}</button>}
          <button onClick={onMore}>{t('briefing.more')}</button>
        </div>
    </section>
  );
}
