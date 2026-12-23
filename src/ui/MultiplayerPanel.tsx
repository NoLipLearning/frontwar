import { useState } from 'react';
import { dateFromHour, formatDate, sortedIds, type Command, type CommandResult, type GameState } from '../sim';
import { LobbyRules } from './GameRules';
import { st } from './lang/setup.en';
import type { NetClient } from '../net/client';
import { t } from './lang/en';
import { defaultServerUrl } from './useGame';
import { staticHost } from './shell';
import { wt } from './lang/war.en';
import { byCountryName, playableCountries, countryName as nameOf } from './names';

const NAME_KEY = 'frontwar.playerName';
const SERVER_KEY = 'frontwar.server';

interface Props {
  /** The screen's title and close button, drawn by the app. */
  head?: React.ReactNode;
  net: NetClient | null;
  /** The game on this screen: the one a host starts from, or the running multiplayer game. */
  state: GameState;
  connect: (url: string, name: string, room?: string, password?: string) => void;
  disconnect: () => void;
  startGame: () => void;
  /** Host, in the lobby: puts a new game of this start (1936 or 1939) on the screen, to begin from. False when it could not be fetched. */
  startFrom: (year: number) => Promise<boolean>;
  /** Gives an order to the game on this machine (the host's choice of rules before the game starts). */
  issue: (command: Command) => CommandResult;
}

/** Hosting, joining, the lobby with its country choice, and the players and chat during a game. */
export function MultiplayerPanel({ head, net, state, connect, disconnect, startGame, startFrom, issue }: Props) {
  const [name, setName] = useState(() => localStorage.getItem(NAME_KEY) ?? '');
  const [code, setCode] = useState('');
  const [server, setServer] = useState(() => localStorage.getItem(SERVER_KEY) ?? defaultServerUrl());
  const [message, setMessage] = useState('');
  const [password, setPassword] = useState('');
  const [fetching, setFetching] = useState(false);

  // A host of plain files (the public web page) has no server of its own, so the panel says so up front.
  const noServerHere = staticHost(location.hostname);
  const [refused, setRefused] = useState(false);
  const go = (room?: string) => {
    localStorage.setItem(NAME_KEY, name);
    localStorage.setItem(SERVER_KEY, server);
    try {
      connect(server, name || 'Player', room, password);
      setRefused(false);
    } catch {
      // The browser refuses some addresses outright (an insecure one from a secure page).
      setRefused(true);
    }
  };

  if (!net) {
    return (
      <section className="panel mp" data-testid="multiplayer">
        {head ?? <h2>{t('mp.title')}</h2>}
        <p className="muted">{t('mp.intro')}</p>
        {noServerHere && <p className="hint" data-testid="mp-hosting">{t('mp.hosting')}</p>}
        {refused && <p className="warn" role="status">{t('mp.badAddress')}</p>}
        <label>
          {t('mp.name')} <input value={name} maxLength={24} onChange={(e) => setName(e.target.value)} data-testid="mp-name" />
        </label>
        <div className="row">
          <button onClick={() => go()} data-testid="mp-host">{t('mp.host')}</button>
        </div>
        <label title={t('mp.passwordWhy')}>
          {t('mp.password')} <input type="password" value={password} maxLength={60} autoComplete="off" onChange={(e) => setPassword(e.target.value)} data-testid="mp-password" />
        </label>
        <label>
          {t('mp.code')} <input value={code} maxLength={4} onChange={(e) => setCode(e.target.value.toUpperCase())} data-testid="mp-code" />
        </label>
        <div className="row">
          <button disabled={code.length !== 4} title={code.length !== 4 ? wt('why.roomCode') : ''} onClick={() => go(code)} data-testid="mp-join">{t('mp.join')}</button>
        </div>
        <details open={noServerHere || undefined}>
          <summary>{t('mp.serverSettings')}</summary>
          <label>
            {t('mp.server')} <input value={server} onChange={(e) => setServer(e.target.value)} />
          </label>
          <p className="muted">{t('mp.serverHint')}</p>
        </details>
      </section>
    );
  }

  // The country of someone who is away can be taken over.
  const taken = new Map(net.players.filter((p) => p.country !== '' && p.connected).map((p) => [p.country, p.name]));
  // The countries worth playing, and any already taken or picked (a game under way may have outgrown the list).
  const listed = playableCountries(state);
  const countries = byCountryName(state, [...new Set([...listed, ...[...taken.keys(), net.country].filter((id) => state.countries[id])])]).map((id) => ({ id, name: nameOf(state, id) }));
  const countryName = (id: string) => (id ? nameOf(state, id) : t('mp.watching'));

  return (
    <section className="panel mp" data-testid="multiplayer">
      {head ?? <h2>{t('mp.title')}</h2>}
      {net.status === 'connecting' && <p>{t('mp.connecting')}</p>}
      {net.status === 'closed' && <p className="warn">{net.error || t('mp.closed')}</p>}
      {/* Never got in at all: there is probably no server at that address. */}
      {net.status === 'closed' && net.you < 0 && <p className="hint" data-testid="mp-hosting">{t('mp.hosting')}</p>}
      {net.status === 'reconnecting' && <p className="warn" role="status" data-testid="mp-reconnecting">{t('mp.reconnecting')}</p>}
      {net.waitingFor.length > 0 && net.speed > 0 && (
        <p className="warn" role="status" data-testid="mp-waiting">{t('mp.waitingFor', { who: net.waitingFor.map((id) => net.playerName(id)).join(', ') })}</p>
      )}
      {net.room && net.you >= 0 && net.status !== 'closed' && (
        <p>
          {t('mp.roomCode')} <strong className="room-code" data-testid="mp-room">{net.room}</strong>
          <br />
          <span className="muted">{t('mp.shareCode')}{net.locked ? ` ${t('mp.locked')}` : ''}</span>
        </p>
      )}
      {net.error && net.status !== 'closed' && <p className="warn">{net.error}</p>}
      {net.lastDesync && (
        <p className="warn" data-testid="mp-desync">
          {t('mp.desync', {
            date: formatDate(dateFromHour(net.lastDesync.hour)),
            who: net.lastDesync.players.map((id) => net.playerName(id)).join(', '),
            parts: net.lastDesync.parts.join(', '),
          })}
          {net.desyncBundle && (
            <>
              {' '}
              <button className="link" title={t('mp.desyncReportWhy')} data-testid="mp-desync-report" onClick={() => {
                const link = document.createElement('a');
                link.href = URL.createObjectURL(new Blob([net.desyncBundle!], { type: 'application/json' }));
                link.download = `frontwar-out-of-step-${net.room}-${net.lastDesync!.hour}.json`;
                link.click();
                URL.revokeObjectURL(link.href);
              }}>{t('mp.desyncReport')}</button>
            </>
          )}
        </p>
      )}

      <table className="mp-players">
        <tbody>
          {net.players.map((p) => (
            <tr key={p.id} className={p.connected ? '' : 'muted'}>
              <td>
                {p.name}
                {p.id === net.host ? ` (${t('mp.hostTag')})` : ''}
                {p.id === net.you ? ` (${t('mp.youTag')})` : ''}
              </td>
              <td>{p.connected ? countryName(p.country) : t('mp.away')}</td>
            </tr>
          ))}
        </tbody>
      </table>

      {net.status !== 'closed' && net.you > 0 && (
        <label>
          {t('mp.yourCountry')}{' '}
          <select value={net.country} onChange={(e) => net.pick(e.target.value)} data-testid="mp-country">
            <option value="">{t('mp.watching')}</option>
            {countries.map((c) => (
              <option key={c.id} value={c.id} disabled={taken.has(c.id) && c.id !== net.country} title={taken.has(c.id) && c.id !== net.country ? wt('why.taken', { name: taken.get(c.id) ?? '' }) : ''}>
                {c.name}
                {taken.has(c.id) && c.id !== net.country ? ` (${taken.get(c.id)})` : ''}
              </option>
            ))}
          </select>
        </label>
      )}

      {!net.started && net.status === 'lobby' &&
        (net.isHost ? (
          <>
            <LobbyRules state={state} country={net.country || countries[0]?.id || ''} issue={issue} host />
            <div className="row" role="group" aria-label={t('mp.startFrom')}>
              <span>{t('mp.startFrom')}</span>
              {([1936, 1939] as const).map((year) => (
                <button key={year} disabled={fetching} title={fetching ? wt('why.fetching') : ''} data-testid={`mp-from-${year}`} onClick={() => {
                  setFetching(true);
                  void startFrom(year).finally(() => setFetching(false));
                }}>{t(`mp.from${year}`)}</button>
              ))}
            </div>
            <p className="muted">{t('mp.hostStartHint', { date: formatDate(dateFromHour(state.hour)) })}</p>
            <button className="primary" disabled={fetching} title={fetching ? wt('why.fetching') : ''} onClick={startGame} data-testid="mp-start">{t('mp.start')}</button>
          </>
        ) : (
          <p className="muted">{t('mp.waitForHost')}</p>
        ))}

      {net.started && <p className="muted">{t(net.isHost ? 'mp.speedHost' : 'mp.speedGuest')}</p>}
      {net.started && net.speed === 0 && net.pause && (
        <div className="pause-vote" role="status" data-testid="pause-vote" title={st('pause.why')}>
          <strong>{net.pause.by > 0 ? st('pause.by', { name: net.playerName(net.pause.by) }) : st('pause.nobody')}</strong>{' '}
          <span>{st('pause.votes', { n: net.pause.votes.length, needed: net.pause.needed })}</span>
          {net.pause.votes.includes(net.you)
            ? <span className="muted"> {st('pause.voted')}</span>
            : <button data-testid="pause-vote-yes" onClick={() => net.setSpeed(net.lastSpeed)}>{st('pause.vote')}</button>}
        </div>
      )}

      {net.started && (
        <div className="mp-chat">
          <div className="mp-chat-lines">
            {net.chat.map((line, i) => (
              <div key={i}>
                <strong>{net.playerName(line.from)}:</strong> {line.text}
              </div>
            ))}
          </div>
          <form
            onSubmit={(e) => {
              e.preventDefault();
              if (message.trim()) net.say(message.trim());
              setMessage('');
            }}
          >
            <input value={message} maxLength={300} placeholder={t('mp.chatHint')} onChange={(e) => setMessage(e.target.value)} onKeyDown={(e) => e.stopPropagation()} />
          </form>
        </div>
      )}

      <button onClick={disconnect} data-testid="mp-leave">{t('mp.leave')}</button>
    </section>
  );
}
