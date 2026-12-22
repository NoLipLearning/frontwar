import { validateCommand, type Command, type CommandResult, type EconomyRules, type GameState, type LandData } from '../sim';
import { fill, locale, localise } from './lang/language';
import { REFUSED, orderText, refusalText } from './lang/refusals.en';
import { rt } from './lang/research.en';

/** The reasons with figures in them, as patterns that read the figures back out. */
const PATTERNS = Object.keys(refusalText)
  .filter((key) => key.includes('{'))
  .map((key) => ({ key, match: new RegExp(`^${key.replace(/[.*+?^$()|[\]\\]/g, '\\$&').replace(/\{\d\}/g, '(.+?)')}$`) }));

/** A figure or name taken out of a reason, as the player should read it. */
function value(key: string, raw: string): string {
  if (key === 'Needs the technology {1}') return rt(`tech.${raw}`);
  if (key === 'Needs {1} {2} experience' && ['army', 'navy', 'air'].includes(raw)) return rt(`research.xpPool.${raw}`);
  const date = /^(\d{4})-(\d\d)-(\d\d)$/.exec(raw);
  if (date) return new Date(Date.UTC(Number(date[1]), Number(date[2]) - 1, Number(date[3]))).toLocaleDateString(locale(), { day: 'numeric', month: 'long', year: 'numeric', timeZone: 'UTC' });
  return raw;
}

/** Whether a reason from the simulation has plain words of its own. */
export function hasRefusalText(reason: string): boolean {
  return reason in refusalText || PATTERNS.some((p) => p.match.test(reason));
}

/**
 * The simulation's reason for refusing something, in plain words for the player ('' for no reason, so it can go
 * straight into a tooltip). A reason without words of its own is told by the order it belongs to, never shown raw.
 */
export function plainReason(reason: string | null | undefined, order = ''): string {
  if (!reason) return '';
  if (reason in refusalText) return localise(`refusal.${reason}`, refusalText[reason]!);
  for (const { key, match } of PATTERNS) {
    const found = match.exec(reason);
    if (found) return fill(localise(`refusal.${key}`, refusalText[key]!), Object.fromEntries(found.slice(1).map((raw, i) => [String(i + 1), value(key, raw)])));
  }
  return order in orderText ? localise(`order.refused.${order}`, orderText[order]!) : localise('order.refused', REFUSED);
}

/** A command's result with its reason in plain words. */
export function plainResult(command: Command, result: CommandResult): CommandResult {
  return result.ok ? result : { ok: false, reason: plainReason(result.reason, command.type) };
}

/** Whether an order would be accepted now, with the reason in plain words: for a button's `disabled` and `title`. */
export function checkOrder(state: GameState, command: Command, rules: EconomyRules, land?: LandData): CommandResult {
  return plainResult(command, validateCommand(state, command, rules, land));
}

/** The tooltip of a button: first why it cannot be pressed (if it cannot), then what it does. */
export function tipFor(blocked: string | false | null | undefined, what = ''): string {
  return [blocked, what].filter(Boolean).join('\n');
}

/** The first reason that applies, from pairs of (is it in the way, how to say it). '' when nothing is. */
export function firstReason(...causes: [boolean, string][]): string {
  return causes.find(([inTheWay]) => inTheWay)?.[1] ?? '';
}

/** How long the same refusal stays quiet after it was last given, in milliseconds. */
export const REFUSAL_QUIET_MS = 1500;

/**
 * Keeps a burst of the same refusal (a key held down, an order given to twenty formations) to one notice and one
 * sound. Answers whether to sound the refusal; each repeat keeps it quiet a little longer.
 */
export function refusalGate(): (text: string, now: number) => boolean {
  let last = '', until = 0;
  return (text, now) => {
    const fresh = text !== last || now >= until;
    last = text;
    until = now + REFUSAL_QUIET_MS;
    return fresh;
  };
}

/** How long a notice stays up: longer for longer words, so a reason can be read to its end. */
export const noticeMs = (text: string): number => Math.min(8000, Math.max(2500, 1200 + text.length * 55));
