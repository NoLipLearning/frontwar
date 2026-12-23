# Starting Conditions (1 January 1936)

Each great power except Germany starts with Conditions for weaknesses of its day that the
historical figures in `data/history/` do not already carry. They are political and social
causes, so they are temporary and an Agenda goal can end them; facts (people, factories,
armies) stay in the data. Names and numbers are our own. They are listed under `start` in
`data/agendas/index.json` and given by `applyStartingConditions` (`src/sim/agenda.ts`) when
a new game is made. `npm run sense -- --only start1936` checks that each one is felt.

| Country | Condition | Effect | Ended by |
|---|---|---|---|
| France | A divided republic | stability -10%, surrender line -15 points, Mandate -0.3 a day | National union, War footing, or a political path |
| France | Ageing factories | Arsenal output -15% | Nationalise arms or Private rearmament |
| France | The hollow classes (small cohorts born 1915-19) | call-up -15%, war support -5% | Colonial troops |
| United States | The long slump | call-up -40%, civilian needs +10%, Mandate -0.3 a day | Recovery (then A slow recovery for 2 years), or 5 years |
| Soviet Union | Suspicion at the top | stability -15%, Mandate -0.2 a day | The purge or Spare the officers |
| Soviet Union | A raw, politicised army | attack -5%, research -5% | Deep operations or Rebuild the command |
| United Kingdom | The lost generation | call-up -20%, war support -10% | National service |
| Japan | Imperial creed | war support +15%, surrender line +10 points | never |
| Japan | A young industry | research -8% | Heavy industry plan |
| China | Warlord armies | attack -15%, defence -10%, call-up -30% | Model divisions |
| China | A poor, rural country | research -15%, construction -10% | Resources commission |
| Italy | The drain of Abyssinia | Arsenal output -10% | Proclaim the empire, or 150 days |

Why these: the comparison with the 2018-2020 genre reference and the historical causes are in
https://claude.ai/artifact/R4amVSXaKYbpXtws1gseBT. France's real call-up share in 1939-40 was
high, so its weakness is a Condition for the small cohorts of 1935-39, not a lower share in the
population data.
