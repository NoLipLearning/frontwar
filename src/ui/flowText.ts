import { buyersOf, type GameState, type MandatePart, type ResourceFlow } from '../sim';
import { RULES, POLITICS_RULES } from './useGame';
import { at } from './lang/agendas.en';
import { en as EN_KEYS, t, type TextKey } from './lang/en';
import { locale } from './lang/language';
import { countryName } from './names';
import { kt } from './TradeScreen';

const resourceName = (id: string) => (`resource.${id}` in EN_KEYS ? t(`resource.${id}` as TextKey) : id);
const advisorName = (id: string) => (`advisor.${id}` in EN_KEYS ? t(`advisor.${id}` as TextKey) : POLITICS_RULES.advisors.find((a) => a.id === id)?.id ?? id);
const points = (milli: number) => `${milli > 0 ? '+' : ''}${(milli / 1000).toLocaleString(locale(), { maximumFractionDigits: 2 })}`;

/** The causes of a day's Mandate, one to a line. */
export function mandateText(state: GameState, parts: MandatePart[]): string {
  return parts
    .map((p) => {
      const name = p.key === 'advisor' ? t('cause.advisor', { name: advisorName(p.detail ?? '') })
        : p.key === 'condition' ? at(`condition.${p.detail}`)
        : p.key === 'improve' || p.key === 'rising' || p.key === 'tribute' || p.key === 'tributePaid' ? t(`cause.${p.key}` as TextKey, { name: countryName(state, p.detail ?? '') })
        : t(`cause.${p.key}` as TextKey);
      return `${name}: ${p.key === 'base' ? points(p.milli).replace(/^\+/, '') : points(p.milli)}`;
    })
    .join('\n');
}

/** Every part of a raw material's day, one to a line; what is nothing is left out. */
export function resourceLines(r: ResourceFlow): string {
  const rows: [TextKey, number, '+' | '−'][] = [
    ['flow.output', r.outputDaily, '+'],
    ['flow.bought', r.boughtDaily, '+'],
    ['flow.lendIn', r.lendInDaily, '+'],
    ['flow.used', r.needDaily - r.linesDaily, '−'],
    ['flow.lines', r.linesDaily, '−'],
    ['flow.fuel', r.fuelDaily, '−'],
    ['flow.sold', r.soldDaily, '−'],
    ['flow.lendOut', r.lendOutDaily, '−'],
  ];
  return rows.filter(([, n]) => n !== 0).map(([key, n, sign]) => `${t(key)}: ${sign}${kt(n)}`).join('\n');
}

/** A day's net change as the player reads it: never "-0". */
export const netText = (tonnes: number) => (Math.abs(tonnes) < 50 ? '0' : tonnes > 0 ? `+${kt(tonnes)}` : kt(tonnes));

/** Who buys from the player and what each pays, one deal to a line ('' when nobody does). */
export function buyerText(state: GameState, player: string): string {
  return buyersOf(state, RULES, player)
    .map((b) => t('flow.buyer', { buyer: countryName(state, b.buyer), kt: kt(b.tonnesDaily), resource: resourceName(b.resource), n: b.workshops }))
    .join('\n');
}
