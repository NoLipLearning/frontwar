import type { Command, CommandResult, EventsData, GameState, LandData } from '../sim';
import { decisionCheck } from '../sim';
import { t, type TextKey } from './lang/en';

/** Events put to the player, as cards with a button per answer, and the menu of decisions. */
export function EventsPanel({ state, land, player, issue, decisionsOpen }: { state: GameState; land?: LandData; player: string; issue: (c: Command) => CommandResult; decisionsOpen: boolean }) {
  const data: EventsData | undefined = land?.events;
  if (!data) return null;
  const waiting = (state.events?.pending ?? []).filter((p) => p.country === player);
  if (waiting.length === 0 && !decisionsOpen) return null;
  const key = (k: string) => k as TextKey;
  return (
    <div className="events" data-testid="events">
      {waiting.map((w) => {
        const rule = data.events.find((e) => e.id === w.event);
        if (!rule) return null;
        return (
          <section key={w.event} className="panel event-card" data-testid={`event-${w.event}`}>
            <h2>{t(key(`event.${w.event}.title`))}</h2>
            <p>{t(key(`event.${w.event}.text`))}</p>
            {rule.options.map((o, i) => (
              <button key={o.id} title={i === rule.historical ? t('events.historical') : ''} onClick={() => issue({ type: 'event.answer', country: player, event: w.event, option: i })}>
                {t(key(`event.${w.event}.${o.id}`))}
              </button>
            ))}
            <p className="muted">{t('events.answerBy', { days: data.answerDays })}</p>
          </section>
        );
      })}
      {decisionsOpen && (
        <section className="panel" data-testid="decisions">
          <h2>{t('decisions.title')}</h2>
          <p className="muted">{t('decisions.mandate', { n: Math.floor((state.countries[player]?.mandateMilli ?? 0) / 1000) })}</p>
          {data.decisions.map((d) => {
            const check = decisionCheck(state, land, player, d.id);
            return (
              <div key={d.id} className="decision">
                <button disabled={!check.ok} title={check.ok ? '' : check.reason} onClick={() => issue({ type: 'decision.take', country: player, decision: d.id })}>
                  {t(key(`decision.${d.id}.title`))} ({t('decisions.cost', { n: d.costMilli / 1000 })})
                </button>
                <span className="muted"> {t(key(`decision.${d.id}.text`))}</span>
              </div>
            );
          })}
        </section>
      )}
    </div>
  );
}
