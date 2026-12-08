import type { TerrainRules, WorldProvince } from '../sim';
import { en, t, type TextKey } from './lang/en';

const signed = (milli: number) => (milli === 0 ? t('effects.normal') : `${milli > 0 ? '+' : '−'}${Math.abs(milli) / 10}%`);

/** What the ground of a province does to armies, read straight from the terrain rules. */
export function TerrainEffects({ rules, province }: { rules: TerrainRules; province: WorldProvince }) {
  const effect = rules.terrain[province.terrain];
  const rivers = province.rivers.filter(([, size]) => size === 1).length;
  const great = province.rivers.length - rivers;
  // Units that behave differently on this ground, for the tooltip.
  const special = Object.keys(rules.unitTypes)
    .filter((unit) => rules.unitTypes[unit]![province.terrain])
    .map((unit) => (`unit.${unit}` in en ? t(`unit.${unit}` as TextKey) : unit));
  const unitsNote = special.length > 0 ? ` ${t('effects.unitsWhy', { list: special.join(', ') })}` : '';
  const rows: [string, string, string][] = [
    [t('effects.movement'), effect.movementCostMilli === 1000 ? t('effects.normal') : t('effects.slower', { n: (effect.movementCostMilli - 1000) / 10 }), t('effects.movementWhy')],
    [t('effects.attack'), signed(effect.attackMilli), t('effects.attackWhy')],
    [t('effects.defence'), signed(effect.defenceMilli), t('effects.defenceWhy')],
    [t('effects.width'), String(effect.combatWidth), t('effects.widthWhy')],
    [t('effects.supply'), signed(effect.supplyMilli - 1000), t('effects.supplyWhy')],
    [t('effects.attrition'), effect.attritionMilli === 0 ? t('effects.none') : t('effects.perDay', { n: effect.attritionMilli / 1000 }), t('effects.attritionWhy')],
  ];
  return (
    <div className="effects" data-testid="terrain-effects">
      <h2 title={t('effects.notYet')}>{t('effects.title')}</h2>
      <dl>
        {rows.map(([label, value, why]) => (
          <div key={label} style={{ display: 'contents' }} title={why + unitsNote}>
            <dt>{label}</dt>
            <dd>{value}</dd>
          </div>
        ))}
        {province.rivers.length > 0 && (
          <div style={{ display: 'contents' }} title={t('effects.riversWhy', { river: Math.abs(rules.rivers.river.attackMilli) / 10, great: Math.abs(rules.rivers.greatRiver.attackMilli) / 10 })}>
            <dt>{t('effects.rivers')}</dt>
            <dd>{t('effects.riversValue', { rivers, great })}</dd>
          </div>
        )}
      </dl>
    </div>
  );
}
