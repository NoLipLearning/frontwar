# Historical starting data, 1936: sources

Raw historical figures for FrontWar's 1936 start, one CSV per topic. These are
real-world numbers in real-world units. Conversion into game values (workshops,
arsenals, resource units, manpower) is done by the game's conversion rule, not here.

## Files

| File | One row per | Contents |
|---|---|---|
| `countries_1936.csv` | country | 1936 name, status (sovereign, colony, dominion, puppet...), overlord |
| `population_1936.csv` | country or country + region | population (thousands), date of the figure, area (thousand km²) |
| `industry_1936.csv` | country | GDP per head 1936 (Maddison), GDP and population 1938 within contemporary frontiers (Harrison) |
| `resources_1936.csv` | country or country + region | 1936 output of hard coal, lignite, crude oil, iron ore (and its iron content), pig iron, steel, bauxite, aluminium, chromite, natural rubber, copper, lead, zinc (thousand metric tons, `_kt`) and tungsten ore (metric tons of 60% WO3 concentrate, `_t`) |
| `armed_forces_1936.csv` | country + branch + measure | `measure` is personnel (peacetime regular), reserves, mobilisable (total available on mobilisation), aircraft, or a warship type. Several rows per value where sources disagree; all are estimates from period reporting |

Conventions:

- Every value column has its own `<column>_source_id` (or the row has `source_id`) pointing to the table below.
- Empty cell = no figure found yet. It does not mean zero.
- `is_estimate = yes` or a note saying "doubtful OCR" means the figure needs care. Notes keep the raw reading.
- `kt` = thousand metric tons. Figures published in long tons are converted (×1.016047) and the note keeps the original.
- `region` is blank for the country total. Region names are period names (e.g. "Federated Malay States").

## Country IDs

ISO 3166-1 alpha-3 where one fits, including modern codes used for the 1936 territory
(`KOR` = Korea under Japan, `TWN` = Formosa, `IDN` = Netherlands Indies, `COD` = Belgian Congo,
`ZWE` = Southern Rhodesia). Historic codes: `SUN` Soviet Union, `CSK` Czechoslovakia, `YUG` Yugoslavia.

Invented codes (all start with `X` so they can never collide with a real ISO code):

| Code | Meaning |
|---|---|
| `XDZ` | Free City of Danzig |
| `XMC` | Manchukuo (Manchuria and Jehol) |
| `XTB` | Tibet |
| `XML` | British Malaya |
| `XBN` | British Borneo (Sarawak, Brunei, North Borneo) |
| `XIC` | French Indochina |
| `XAR` | Arabia (League figure lumps Saudi Arabia, Oman, Kuwait, Yemen, Hadhramaut) |
| `XSM` | Spanish Morocco |

## Sources

| source_id | Citation | Where read | Terms | Notes |
|---|---|---|---|---|
| `LON_SYB_1937` | League of Nations, *Statistical Year-Book of the League of Nations 1937/38*, Geneva, 1938. Table 2, "Area and population", pp. 15-22. | Scan with OCR text: https://istmat.org/node/49914 (file `05_strany_mira_-_territoriya_i_naselenie.pdf`) | League of Nations publication (UN archive); factual statistics, cited | Population column is the official estimate at 31 Dec 1936. OCR is poor in places: every doubtful reading is flagged in the row note. |
| `LON_SYB_1939` | League of Nations, *Statistical Year-Book of the League of Nations 1939/40*, Geneva, 1940. Table 60 "Crude petroleum and shale oil" p.131, Table 63 "Lignite" p.136, Table 64 "Coal" p.137. | https://istmat.org/node/49916 (file `08_strany_mira_-_proizvodstvo_i_dobycha_poleznyh_iskopaemyh.pdf`) | as above | Thousand metric tons. Check against printed totals: coal rows sum to 1,247,750 vs printed world total 1,247,000 (asterisked estimate); lignite 205,006 vs 205,000; oil 247,793 vs 246,767 (see the Burma note). The 1938/39 edition (Table 67) agrees except Mexico (6,091). |
| `HANSARD_1937_STEEL` | House of Commons, written answer by Dr Burgin (Board of Trade), "Steel Industry", HC Deb 16 March 1937 vol 321 cc1880-1W. Tables I (pig iron) and II (steel ingots and castings). | https://api.parliament.uk/historic-hansard/written-answers/1937/mar/16/steel-industry | Open Parliament Licence | Used as a cross-check on steel and pig iron (noted in each row). 7 countries, long tons. |
| `MPD_2023` | Bolt, J. and J. L. van Zanden (2024), *Maddison style estimates of the evolution of the world economy: a new 2023 update*, Maddison Project Database 2023. Read via Our World in Data, "GDP per capita – Maddison Project Database" (processed by OWID). | https://ourworldindata.org/grapher/gdp-per-capita-maddison.csv?time=1936 | OWID: CC BY 4.0 (cite OWID and the Maddison Project). The Maddison Project's own licence page was not reachable from here; check before public release. | International dollars at 2011 prices. **Modern borders**: Germany, Poland, India, Korea etc. are today's territories, not 1936's. No USSR, Czechoslovakia or Yugoslavia row in this export. Four values carried from another year by OWID were left out, as were countries not yet in `countries_1936.csv` and the "Russia" (modern Russia only) row. |
| `HARRISON_1998` | Mark Harrison, "The economics of World War II: an overview", in M. Harrison (ed.), *The Economics of World War II: Six Great Powers in International Comparison*, Cambridge University Press, 1998, pp. 1-42. Table 1-1 (1938, contemporary frontiers) and Table 1-3 (USA, USSR 1938). | https://warwick.ac.uk/markharrison/public/ww2overview1998.pdf | No licence stated; figures cited from published research | International dollars at 1990 prices. Harrison notes that Table 1-3 corrects a spreadsheet error in the printed Soviet GDP figures; the web version is the corrected one. Values are for 1938, not 1936. |
| `SJDR_1938` | Statistisches Reichsamt, *Statistisches Jahrbuch für das Deutsche Reich* 1938, "Internationale Übersichten": Table 35 iron ore (p.64), Table 42 bauxite (p.67), Tables 43 chromite and 46 tungsten ore (p.68), Tables 72 pig iron and 73 crude steel (p.0779 of the scan), Table 98 natural rubber (p.0787 of the scan, itself citing the League of Nations Statistical Year-Book). | Page-by-page text, University of Mannheim: https://digi.bib.uni-mannheim.de/fileadmin/statjahrb/514401303_1938/txt/ | Official German statistics of 1938; public domain by age | 1,000 metric tons unless the column says `_t`. The text layer splits tables into blocks, so columns were matched by order and every column was summed against the printed world total (see cross-checks). |
| `SJDR_1937` | as above, 1937 edition: Table 83 aluminium (p.71), Table 84 pig iron (p.72). | https://digi.bib.uni-mannheim.de/fileadmin/statjahrb/514401303_1937/txt/ | as above | Used for aluminium (not reached in 1938 edition) and for Soviet pig iron, where the 1938 edition's column reads 11,316 (an apparent column shift: 14,500 fits Hansard and the world total). |
| `PRESS_AYB_1936` | "Military Power", *Evening Post* (Wellington), 30 Nov 1936, p.9, summarising the League of Nations *Armaments Year-Book* 1936 via the *Christian Science Monitor*. | https://paperspast.natlib.govt.nz/newspapers/EP19361130.2.81 | Papers Past (National Library of New Zealand); 1936 newspaper text, out of copyright | Second-hand report of the League's figures. Dates are often unstated, so they are given as 1936. |
| `PRESS_AYB_1936_DEC` | "Record Cost of Armaments", *Timaru Herald*, 28 Dec 1936, p.7 (Geneva report on the same Year-Book; "strength of the principal armies"). Also *New Zealand Herald* same day. | https://paperspast.natlib.govt.nz/newspapers/THD19361228.2.68 | as above | OCR doubtful for Germany and Britain. |
| `SPECTATOR_1936` | Bernhard Buckholz, "Germany's Armed Strength", *The Spectator*, 17 April 1936, p.11. | https://archive.spectator.co.uk/article/17th-april-1936/11/germanys-armed-strength | Spectator Archive; cited, not copied | A journalist's estimates, not official figures. |
| `FORWARD_MARCH_C1936` | "Europe an Armed Camp", in *Forward-March!* (a photographic history of the World War published by Disabled American Veterans), p.489, compiled about 1936 (cites 1936 defence budgets and Hitler's announcement of early 1935). | https://usgennet.org/usa/topic/preservation/dav2a/pg489.htm | Period publication, cited | Unattributed compilation; the only source found with Poland (325,456 regular army) and the smaller states. Used as an estimate. |
| `EVENING_STAR_1936` | "Comparative strengths of the military powers of Europe", *Evening Star* (Dunedin), 19 Sept 1936, p.15 (map caption). | https://dynamic-rsnz.natlib.govt.nz/newspapers/ESD19360919.2.101.1 | Papers Past | Trained reserves only. |
| `GEN` | General historical record (status of territories on 1 January 1936). | | | Statuses are simplified for the game and should be reviewed with the map work. |

## Cross-checks done

Every resource column was summed and compared with the world total printed in the same source:

| Column | Sum of rows | Printed world total | Ratio |
|---|---|---|---|
| coal_kt | 1,247,750 | 1,247,000 | 1.001 |
| lignite_kt | 205,006 | 205,000 | 1.000 |
| crude_oil_kt | 247,793 | 246,767 | 1.004 (see the Burma note) |
| iron_ore_kt | 170,259 | 173,611 | 0.981 |
| pig_iron_kt | 91,582 | 91,700 (1937 ed.) | 0.999 |
| steel_kt | 123,757 | 121,100 (1938 ed.) / 124,000 (1937 ed.) | 1.02 / 0.998 |
| bauxite_kt | 2,763 | 2,906 | 0.95 |
| aluminium_kt | 358 | 367 | 0.98 |
| chromite_kt | 1,014 | 1,069 | 0.95 |
| tungsten_ore_t | 24,173 | 24,746 | 0.98 |
| natural_rubber_kt | 845 | 869 | 0.97 (wild rubber from the Americas and Africa, 22 kt, is not assigned to countries) |
| lead_kt | 1,508 | 1,510 | 1.00 |
| zinc_kt | 1,486 | printed total garbled ("186,2") | n/a |
| copper_kt | 2,022 | printed 1,186 (looks misplaced) | n/a: refined copper counts metal smelted from imported ore too, so countries overlap |

The shortfalls are small producers the tables list only inside regional subtotals. Steel and pig iron also
agree with Hansard (1937) for the seven countries it covers: USSR steel 16,338 kt vs 16,341, Britain 12,210 vs 11,886
(the 1937 edition matches Hansard exactly; the 1938 edition revised it upward).

Population: the listed countries sum to 2.03 billion against the League's world total of 2.116 billion; the gap is
colonies not yet listed. Values the OCR made doubtful are kept with a note rather than corrected silently.

## Gaps (next pass)

- **Armed forces** are estimates from period reporting, and sources disagree (Germany's regular army: 530,000 to 600,000).
  Still nothing for Czechoslovakia, the Netherlands, the Baltic states, Finland or China, and little on navies outside the big powers. The League's *Armaments Year-Book* 1936
  (Twelfth Year) itself was not reachable. Treat this file as a first draft.
- **Manganese ore**: table found (SJDR 1938 p.65) but its columns could not be matched safely.
- **Copper and zinc world totals** need a look at the page image; country values are in.
- **Population**: Germany's 31 Dec 1936 estimate is not legible (1933 census used); Albania and Andorra blank;
  Netherlands Indies, China, Iran and Arabia are undated estimates.
- **GDP for 1936 within 1936 frontiers**: Maddison per head is modern borders; Harrison is 1938. The conversion step
  should decide how to combine them (for example Harrison's 1938 totals scaled back by each country's Maddison 1936-1938 growth).
