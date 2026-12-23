# Decision checks: baseline before the war-planning rebuild

Old planner (PR 145 head 82b0af2 plus the scorecard). `npm run decisions -- --games 8 --seed 1 --until 1945-05-01`. Compare each build step against this. JPN border checks against USA and NLD were dropped after this run (across the sea).


| Check | Passed |
|---|---|
| borderDayOne DEU POL | 8 of 8 |
| borderDayOne DEU SUN | 0 of 6 |
| borderDayOne ITA FRA | 0 of 8 |
| borderDayOne JPN GBR | 0 of 8 |
| borderDayOne JPN NLD | 0 of 5 |
| borderDayOne JPN USA | 0 of 8 |
| borderDayOne SUN FIN | 0 of 8 |
| crossings GBR | 8 of 8 |
| crossings JPN | 8 of 8 |
| crossings USA | 8 of 8 |
| execution CHN | 0 of 8 |
| execution DEU | 0 of 8 |
| execution FRA | 0 of 8 |
| execution GBR | 0 of 8 |
| execution ITA | 0 of 8 |
| execution JPN | 0 of 8 |
| execution SUN | 0 of 8 |
| execution USA | 0 of 8 |
| idle CHN | 3 of 8 |
| idle DEU | 8 of 8 |
| idle FRA | 5 of 8 |
| idle GBR | 0 of 8 |
| idle ITA | 5 of 8 |
| idle JPN | 8 of 8 |
| idle SUN | 6 of 8 |
| idle USA | 0 of 8 |
| mainEffort DEU FRA.1940 | 8 of 8 |
| mainEffort DEU POL.1939 | 8 of 8 |
| mainEffort DEU SUN.1941 | 2 of 4 |
| mainEffort DEU SUN.1942 | 6 of 6 |
| mainEffort ITA GBR.1940 | 6 of 8 |
| mainEffort JPN CHN.1937 | 8 of 8 |
| mainEffort SUN DEU.1941 | 6 of 6 |
| objectives DEU FRA | 8 of 8 |
| objectives DEU POL | 8 of 8 |
| objectives DEU SUN | 0 of 8 |
| objectives SUN DEU | 0 of 8 |
| planStays CHN | 8 of 8 |
| planStays DEU | 7 of 8 |
| planStays FRA | 8 of 8 |
| planStays GBR | 8 of 8 |
| planStays ITA | 8 of 8 |
| planStays JPN | 8 of 8 |
| planStays SUN | 7 of 8 |
| planStays USA | 8 of 8 |
| timerPeace ALL | 5 of 8 |
| warOnTime DEU FRA | 8 of 8 |
| warOnTime DEU POL | 8 of 8 |
| warOnTime DEU SUN | 3 of 8 |
| warOnTime ITA FRA | 8 of 8 |
| warOnTime JPN GBR | 8 of 8 |
| warOnTime JPN NLD | 1 of 8 |
| warOnTime JPN USA | 0 of 8 |
| warOnTime SUN FIN | 0 of 8 |

Took 971 s. One scorecard per game: seed-N.md.
