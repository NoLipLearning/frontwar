import { locale } from './lang/language';
import { recruitableFrom, landWorth, yearlyGrowth, type RegionState } from '../sim';
import { en as EN_KEYS, t, type TextKey } from './lang/en';
import { RULES } from './useGame';

const per1000 = (perTenK: number) => (perTenK / 10).toFixed(1);
const people = (n: number) => (n >= 1_000_000 ? t('people.inMillions', { n: (n / 1_000_000).toFixed(2) }) : n.toLocaleString(locale()));

/** The people of a state, what they give its owner, and what the state is worth. Every figure has its causes in a tooltip. */
export function StatePeople({ region }: { region: RegionState }) {
  const rules = RULES.population;
  if (!rules) return null;
  const growth = yearlyGrowth(region);
  const call = recruitableFrom(region, rules);
  const share = call.foreign ? (rules.recruitableMilli * rules.foreignRecruitableMilli) / 1_000_000 : rules.recruitableMilli / 1000;
  const raw = Object.keys(region.resources).sort().filter((r) => region.resources[r]! > 0);
  return (
    <>
      <dt>{t('people.label')}</dt>
      <dd data-testid="state-population" title={t('people.why')}>{people(region.population)}</dd>
      <dt>{t('people.rates')}</dt>
      <dd data-testid="state-rates" title={t('people.ratesWhy', { births: per1000(region.births), deaths: per1000(region.deaths), longBirths: per1000(rules.longRunBirths), longDeaths: per1000(rules.longRunDeaths) })}>
        {t('people.ratesValue', { births: per1000(region.births), deaths: per1000(region.deaths), growth: `${growth >= 0 ? '+' : '−'}${Math.abs(growth).toLocaleString(locale())}` })}
      </dd>
      <dt>{t('people.manpower')}</dt>
      <dd data-testid="state-manpower" title={call.foreign ? t('people.manpowerForeignWhy', { share: (share * 100).toFixed(1) }) : t('people.manpowerWhy', { share: (share * 100).toFixed(1) })}>
        {call.men.toLocaleString(locale())}{call.foreign ? ` ${t('people.foreign')}` : ''}
      </dd>
      {raw.length > 0 && (
        <>
          <dt>{t('people.resources')}</dt>
          <dd data-testid="state-resources" title={t('people.resourcesWhy')}>{raw.map((r) => t((RULES.resources[r]?.tonnesPerUnit ?? 1000) === 1 ? 'people.resourceTonnes' : 'people.resource', { name: `resource.${r}` in EN_KEYS ? t(`resource.${r}` as TextKey) : r, n: region.resources[r]!.toLocaleString(locale()) })).join(', ')}</dd>
        </>
      )}
      <dt>{t('people.worth')}</dt>
      <dd data-testid="state-worth" title={t('people.worthWhy')}>{landWorth(region, rules)}</dd>
    </>
  );
}
