import { useState } from 'react';
import { MILLI, bestSeller, buyersOf, checkDeal, dealWorkshops, exportShareMilli, resourceFlows, sortedIds, spareTable, tradeOpinion, tradeWorkshops, type Command, type CommandResult, type GameState, type LandData } from '../sim';
import { locale } from './lang/language';
import { en as EN_KEYS, t, type TextKey } from './lang/en';
import { ArtIcon } from './Art';
import { Flag } from './Flag';
import { opinionWhy } from './tradeOpinion';
import { RULES } from './useGame';
import { wt } from './lang/war.en';
import { plainReason } from './refusals';
import { countryName } from './names';
import { buyerText, resourceLines } from './flowText';

/** A raw material's name. */
const resourceName = (id: string) => (`resource.${id}` in EN_KEYS ? t(`resource.${id}` as TextKey) : id);

/** Tonnes shown as thousand tonnes; a small amount that is not nothing never shows as 0. */
export const kt = (tonnes: number) => {
  if (tonnes !== 0 && Math.abs(tonnes) < 50) return tonnes > 0 ? '<0.1' : '>-0.1';
  return (tonnes / 1000).toLocaleString(locale(), { maximumFractionDigits: 1 });
};

const signed = (tonnes: number) => `${tonnes >= 50 ? '+' : ''}${kt(tonnes)}`;

const sign = (mark: string, tonnes: number) => (tonnes < 50 ? kt(tonnes) : `${mark}${kt(tonnes)}`);

const ROWS = ['made', 'bought', 'sold', 'used', 'net', 'store'] as const;

/**
 * The Trade screen: a table of every raw material (made, bought, sold, used, the net and the store),
 * then the countries that have the picked material to spare, each with its opinion of you and a Buy
 * button, then the deals that run now and the embargoes.
 */
export function TradeScreen({ state, player, land, issue, colourOf, embargoes }: {
  state: GameState;
  land?: LandData;
  player: string;
  issue: (command: Command) => CommandResult;
  colourOf: (id: string) => readonly [number, number, number] | undefined;
  embargoes: React.ReactNode;
}) {
  const ledger = resourceFlows(state, RULES, player, land);
  const deals = state.countries[player]?.trades ?? [];
  const ids = sortedIds(state.countries);
  const bought: Record<string, number> = {};
  const sold: Record<string, number> = {};
  for (const r of ledger) { bought[r.resource] = r.boughtDaily + r.lendInDaily; sold[r.resource] = r.soldDaily + r.lendOutDaily; }
  const tradable = ledger.filter((r) => RULES.trade?.tonnesPerWorkshop[r.resource] !== undefined);
  const firstShort = tradable.find((r) => r.netDaily < 0)?.resource ?? tradable[0]?.resource ?? '';
  const [picked, setPicked] = useState('');
  const pick = tradable.some((r) => r.resource === picked) ? picked : firstShort;
  const table = RULES.trade ? spareTable(state, RULES) : {};
  const per = RULES.trade?.tonnesPerWorkshop[pick] ?? 0;
  const sellers = pick ? ids
    .filter((id) => id !== player && (table[id]?.[pick] ?? 0) > 0)
    .sort((a, b) => (table[b]![pick]! - table[a]![pick]!) || (a < b ? -1 : 1))
    .slice(0, 14) : [];
  const used = RULES.trade ? tradeWorkshops(state, RULES)[player] ?? 0 : 0;
  const net = (r: (typeof ledger)[number]) => r.netDaily;
  const cell = (r: (typeof ledger)[number], row: (typeof ROWS)[number]) => {
    switch (row) {
      case 'made': return kt(r.outputDaily);
      case 'bought': return bought[r.resource] ? sign('+', bought[r.resource]!) : '–';
      case 'sold': return sold[r.resource] ? sign('−', sold[r.resource]!) : '–';
      case 'used': return r.needDaily + r.fuelDaily ? sign('−', r.needDaily + r.fuelDaily) : '–';
      case 'net': return signed(net(r));
      case 'store': return kt(r.stock);
    }
  };
  return (
    <>
      {state.countries[player]?.industryMilli !== undefined && <p className="bad shortage">{t('trade.shortage', { n: Math.floor(state.countries[player]!.industryMilli! / 10) })}</p>}
      <div className="trade-strip">
        <span title={t('tradeScreen.workshopsWhy')} data-testid="trade-workshops"><ArtIcon id="workshop" /> {t('tradeScreen.workshops', { n: used })}</span>
        {RULES.politics && <span title={t('trade.exportWhy')} data-testid="export-share">{t('trade.exportShare', { n: Math.floor(exportShareMilli(state, RULES, player) / 10) })}</span>}
      </div>
      <div className="trade-table-wrap">
        <table className="trade-table" data-testid="resources">
          <thead>
            <tr>
              <th />
              {ledger.map((r) => (
                <th key={r.resource} className={`${r.resource === pick ? 'picked' : ''}${net(r) < 0 ? (r.stock === 0 ? ' out' : ' short') : ''}`}>
                  <button className="res-head" title={`${resourceName(r.resource)}\n${t('tradeScreen.pickWhy')}`} onClick={() => setPicked(r.resource)} data-testid={`pick-${r.resource}`}>
                    <ArtIcon id={r.resource} />
                  </button>
                </th>
              ))}
            </tr>
          </thead>
          <tbody>
            {ROWS.map((row) => (
              <tr key={row} className={`row-${row}`}>
                <th title={t(`tradeScreen.${row}Why` as TextKey)}>{t(`tradeScreen.${row}` as TextKey)}</th>
                {ledger.map((r) => {
                  const days = r.netDaily < 0 ? Math.floor(r.stock / -r.netDaily) : -1;
                  const buyers = row === 'sold' ? buyersOf(state, RULES, player).filter((x) => x.resource === r.resource) : [];
                  const sellersNow = row === 'bought' ? deals.filter((d) => d.resource === r.resource) : [];
                  let why = `${resourceName(r.resource)}: ${t(`tradeScreen.${row}Why` as TextKey)}`;
                  if (row === 'used') {
                    why = RULES.resources[r.resource]!.needPerFactoryDailyTonnes > 0
                      ? t(RULES.resourceUsers === 'military' ? 'resources.whyMilitary' : 'resources.why', { factories: r.factories, each: RULES.resources[r.resource]!.needPerFactoryDailyTonnes.toLocaleString(locale()), need: kt(r.needDaily - r.linesDaily) }) + (r.linesDaily > 0 ? ` ${t('resources.linesWhy', { need: kt(r.linesDaily) })}` : '')
                      : t('resources.linesOnlyWhy', { need: kt(r.linesDaily) });
                    if (r.fuelDaily > 0) why += `\n${t('flow.fuel')}: ${kt(r.fuelDaily)}`;
                  } else if (row === 'sold') {
                    why += buyers.map((x) => `\n${countryName(state, x.buyer)}: ${kt(x.tonnesDaily)}`).join('');
                    if (r.lendOutDaily > 0) why += `\n${t('flow.lendOut')}: ${kt(r.lendOutDaily)}`;
                  } else if (row === 'bought') {
                    why += sellersNow.map((d) => `\n${countryName(state, d.seller)}: ${kt(d.tonnesDaily)}${(d.arrivedMilli ?? MILLI) < MILLI ? ` (${t('flow.arrived', { n: Math.round(d.arrivedMilli! / 10) })})` : ''}`).join('');
                    if (r.lendInDaily > 0) why += `\n${t('flow.lendIn')}: ${kt(r.lendInDaily)}`;
                  } else if (row === 'net') {
                    why = `${resourceName(r.resource)}\n${resourceLines(r)}`;
                  } else if (row === 'store' && days >= 0) {
                    why = r.stock === 0 ? t('resources.out') : t('resources.days', { n: days });
                  }
                  const tone = row === 'net' ? (net(r) < 0 ? 'bad' : net(r) > 0 ? 'good' : '') : row === 'store' && days >= 0 ? 'bad' : '';
                  return <td key={r.resource} className={`num ${tone}${r.resource === pick ? ' picked' : ''}`} title={why}>{cell(r, row)}</td>;
                })}
              </tr>
            ))}
            {RULES.trade && (
              <tr className="row-buy">
                <th />
                {ledger.map((r) => {
                  const each = RULES.trade?.tonnesPerWorkshop[r.resource];
                  if (each === undefined) return <td key={r.resource} />;
                  const best = bestSeller(state, RULES, player, r.resource, table);
                  const amount = Math.min(each, best.spare);
                  const buyWhy = best.seller !== '' && amount > 0 ? plainReason(checkDeal(state, RULES, player, { resource: r.resource, seller: best.seller, tonnesDaily: amount }), 'trade.buy') : '';
                  return (
                    <td key={r.resource}>
                      <button data-testid={`buy-${r.resource}`} disabled={best.seller === '' || amount <= 0 || buyWhy !== ''}
                        title={buyWhy !== '' ? buyWhy : best.seller && amount > 0 ? `${t('trade.buyWhy', { seller: countryName(state, best.seller), kt: kt(amount) })}${RULES.trade?.relations ? `\n${opinionWhy(state, best.seller, player)}` : ''}` : t('trade.noSeller')}
                        onClick={() => issue({ type: 'trade.buy', country: player, resource: r.resource, seller: best.seller, tonnesDaily: amount })}>
                        {t('trade.buyShort')}
                      </button>
                    </td>
                  );
                })}
              </tr>
            )}
          </tbody>
        </table>
      </div>
      <p className="hint">{t('resources.unit')}. {t('resources.note')}</p>
      {buyerText(state, player) !== '' && (
        <>
          <h2 title={t('flow.buyersWhy')}>{t('flow.buyers')}</h2>
          <ul className="trade-buyers" data-testid="buyers">
            {buyerText(state, player).split('\n').map((line, i) => <li key={i}>{line}</li>)}
          </ul>
        </>
      )}
      {RULES.trade && pick && (
        <>
          <h2><ArtIcon id={pick} /> {t('tradeScreen.sellers', { resource: resourceName(pick) })}</h2>
          {sellers.length === 0 && <p className="hint">{t('trade.noSeller')}</p>}
          <ul className="trade-sellers" data-testid="sellers">
            {sellers.map((id) => {
              const spare = table[id]![pick]!;
              const amount = Math.min(per, spare);
              const deal = { resource: pick, seller: id, tonnesDaily: amount };
              const refusal = amount <= 0 ? wt('why.nothingSpare') : plainReason(checkDeal(state, RULES, player, deal), 'trade.buy');
              const opinion = RULES.trade?.relations ? tradeOpinion(state, RULES, id, player).totalMilli : undefined;
              return (
                <li key={id} className={refusal ? 'refuses' : ''} data-testid={`seller-${id}`}>
                  <Flag id={id} colour={colourOf(id)} className="country-flag" />
                  <span className="seller-name">{countryName(state, id)}</span>
                  <span className="num" title={t('tradeScreen.spareWhy')}>{t('tradeScreen.spare', { kt: kt(spare) })}</span>
                  {opinion !== undefined && (
                    <span className={`num ${opinion < 0 ? 'bad' : 'good'}`} title={opinionWhy(state, id, player)}>
                      {opinion > 0 ? '+' : ''}{Math.round(opinion / 10)}
                    </span>
                  )}
                  <button disabled={refusal !== ''}
                    title={refusal || t('tradeScreen.buyFromWhy', { kt: kt(amount), seller: countryName(state, id), n: dealWorkshops(RULES.trade!, deal) })}
                    onClick={() => issue({ type: 'trade.buy', country: player, resource: pick, seller: id, tonnesDaily: amount })}>
                    {t('trade.buyShort')}
                  </button>
                </li>
              );
            })}
          </ul>
        </>
      )}
      {RULES.trade && (
        <>
          <h2>{t('trade.title')}</h2>
          {deals.length === 0 && <p className="hint">{t('trade.none')}</p>}
          <ol className="queue trade-deals">
            {deals.map((d, i) => (
              <li key={i}>
                <div className="queue-head">
                  <Flag id={d.seller} colour={colourOf(d.seller)} className="country-flag" />
                  <ArtIcon id={d.resource} />
                  <span>{t('trade.deal', { kt: kt(d.tonnesDaily), resource: resourceName(d.resource), seller: countryName(state, d.seller) })}</span>
                  <span className="muted">{dealWorkshops(RULES.trade!, d) === 1 ? t('trade.costOne') : t('trade.cost', { n: dealWorkshops(RULES.trade!, d) })}</span>
                  <button aria-label={t('trade.cancel')} title={t('trade.cancel')} onClick={() => issue({ type: 'trade.cancel', country: player, index: i })}>✕</button>
                </div>
                {d.link && (
                  <div className={d.link === 'none' || (d.link === 'sea' && (d.arrivedMilli ?? MILLI) < MILLI) ? 'bad' : 'muted'} title={t('trade.wayWhy')} data-testid="trade-way">
                    {d.link === 'land' ? t('trade.way.land') : d.link === 'none' ? t('trade.way.none') : t('trade.way.sea', { convoys: d.convoys ?? 0, arrived: Math.floor((d.arrivedMilli ?? MILLI) / 10) })}
                  </div>
                )}
              </li>
            ))}
          </ol>
          {embargoes}
        </>
      )}
    </>
  );
}
