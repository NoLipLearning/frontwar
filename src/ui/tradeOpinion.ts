import { tradeOpinion, type GameState } from '../sim';
import { t, type TextKey } from './lang/en';
import { RULES } from './useGame';
import { countryName } from './names';

/** A seller's trade opinion of a buyer and its causes, for tooltips. */
export function opinionWhy(state: GameState, seller: string, buyer: string): string {
  const o = tradeOpinion(state, RULES, seller, buyer);
  const sign = (m: number) => `${m > 0 ? '+' : ''}${Math.round(m / 10)}`;
  const parts = o.parts.map((p) => `${t(`trade.opinion.${p.key}` as TextKey)} ${sign(p.milli)}`).join(', ');
  return t('trade.opinion', { name: countryName(state, seller), n: sign(o.totalMilli), parts: parts || t('trade.opinion.none') });
}
