import { useEffect, useRef, useState } from 'react';
import { dateFromHour, formatDate, type AgendaBook, type GameState } from '../sim';
import { sound } from './audio/sound';
import { newsLine } from './DiplomacyPanel';
import { completionsSince, ownLook, type OwnSeen } from './completions';
import { wt } from './lang/war.en';
import { filterNews, look, messagesSince, type Message, type Seen } from './messageLog';
import { st } from './lang/setup.en';
import { NEWS_GROUPS, NEWS_MODES, settings, useSettings, type NewsMode } from './settings';

const LOG_CAP = 80;
const HEADLINE_MS = 9000;

/**
 * Headlines across the top of the map for the news that matters (with a sound), and the message
 * log in the corner with everything that happened lately. Kept beside the game, never in it.
 */
export function Messages({ state, player, ready, stateName, placeName, agendas, onGoto, onPlace, onState, onScreen }: { state: GameState; player: string; ready: boolean; stateName: (id: string) => string; placeName: (province: number) => string; agendas?: AgendaBook; onGoto?: (country: string) => void; onPlace?: (province: number) => void; onState?: (state: string) => void; onScreen?: (screen: NonNullable<Message['screen']>) => void }) {
  const show = (m: Message) => { if (m.province) onPlace?.(m.province); else if (m.state) onState?.(m.state); else if (m.screen) onScreen?.(m.screen); else if (m.country) onGoto?.(m.country); };
  const leads = (m: Message) => !!(m.country || m.province || m.state || m.screen);
  const own = useRef<OwnSeen | null>(null);
  const seen = useRef<Seen | null>(null);
  const seenHour = useRef(0);
  const [log, setLog] = useState<Message[]>([]);
  const [headlines, setHeadlines] = useState<Message[]>([]);
  const [open, setOpen] = useState(false);
  const [unread, setUnread] = useState(0);
  const day = Math.floor(state.hour / 24);
  const news = useSettings().news;

  useEffect(() => {
    if (!ready) { seen.current = null; return; }
    // A new game, a load or a new country in hand: start from here without replaying old news.
    // The clock went back or leapt: another game was loaded. Never replay its old news.
    const jumped = state.hour < seenHour.current || state.hour - seenHour.current > 24 * 31;
    seenHour.current = state.hour;
    if (!seen.current || jumped) { seen.current = look(state, player); own.current = ownLook(state, player); setLog([]); setHeadlines([]); setUnread(0); return; }
    const fresh = filterNews([...messagesSince(seen.current, state, player, newsLine, { state: stateName, province: placeName }), ...(own.current?.player === player ? completionsSince(own.current, state, { state: stateName, agendas }) : [])], settings.get().news);
    seen.current = look(state, player);
    own.current = ownLook(state, player);
    if (fresh.length === 0) return;
    setLog((old) => [...old, ...fresh].slice(-LOG_CAP));
    setUnread((n) => n + fresh.length);
    const big = fresh.filter((m) => m.big);
    if (big.length === 0) return;
    setHeadlines((old) => [...old, ...big].slice(-4));
    const loud = big.find((m) => m.mine) ?? big[0]!;
    sound.play(loud.tone === 'war' || loud.tone === 'bad' ? 'war' : loud.tone === 'peace' || loud.tone === 'good' ? 'peace' : 'confirm');
    const keys = new Set(big.map((m) => m.key));
    window.setTimeout(() => setHeadlines((old) => old.filter((m) => !keys.has(m.key))), HEADLINE_MS);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [day, state.conflicts.length, state.conferences.length, state.peaceLog.at(-1)?.hour, state.diplomacy.events.length, ready, player]);

  useEffect(() => { seen.current = null; }, [player]);

  const date = (hour: number) => formatDate(dateFromHour(hour));
  return (
    <>
      <div className="headlines" aria-live="polite" data-testid="headlines">
        {headlines.map((m) => (
          <button key={m.key} className={`headline tone-${m.tone}${m.mine ? ' mine' : ''}`} title={wt(m.screen ? 'msg.dismissOpen' : 'msg.dismiss')} onClick={() => { setHeadlines((old) => old.filter((x) => x.key !== m.key)); show(m); }}>
            <span className="headline-kind">{wt(`msg.tone.${m.tone}`)}</span>
            <span className="headline-text">{m.text}</span>
          </button>
        ))}
      </div>
      <div className={`messages${open ? ' open' : ''}`} data-testid="messages">
        <button className="messages-toggle" aria-expanded={open} title={wt('msg.logWhy')} onClick={() => { setOpen(!open); setUnread(0); }}>
          {wt('msg.log')}{!open && unread > 0 ? <span className="badge">{unread}</span> : null}
        </button>
        {open && (
          <div className="messages-body panel">
          <details className="news-settings" data-testid="news-settings">
            <summary title={st('news.why')}>{st('news.title')}</summary>
            {NEWS_GROUPS.map((group) => (
              <label key={group} className="play-as">
                {st(`news.group.${group}`)}
                <select value={news[group]} data-testid={`news-${group}`} onChange={(e) => settings.update({ news: { ...news, [group]: e.target.value as NewsMode } })}>
                  {NEWS_MODES.map((mode) => <option key={mode} value={mode}>{st(`news.mode.${mode}`)}</option>)}
                </select>
              </label>
            ))}
          </details>
          <ol className="messages-list">
            {log.length === 0 && <li className="muted">{wt('msg.none')}</li>}
            {[...log].reverse().map((m) => (
              <li key={m.key} className={`tone-${m.tone}${m.mine ? ' mine' : ''}`}>
                <small className="muted">{date(m.hour)}</small>{' '}
                {leads(m) ? <button className="link" title={wt(m.screen && !m.province && !m.state ? 'msg.open' : 'msg.show')} onClick={() => show(m)}>{m.text}</button> : m.text}
              </li>
            ))}
          </ol>
          </div>
        )}
      </div>
    </>
  );
}
