# Historical starting data, 1936: sources

Raw historical figures for FrontWar's 1936 start, one CSV per topic. These are
real-world numbers in real-world units. Conversion into game values (workshops,
arsenals, resource units, manpower) is done by the game's conversion rule, not here.

## Files

| File | One row per | Contents |
|---|---|---|
| `countries_1936.csv` | country | 1936 name, status (sovereign, colony, dominion, puppet...), overlord |
| `population_1936.csv` | country or country + region | population (thousands), date of the figure, area (thousand km²) |
| `arsenals_1936.csv` | country | Arsenals (military factories) at the start for the great powers; everyone else starts with a tenth of its industry as Arsenals |
| `industry_1936.csv` | country | GDP per head 1936 (Maddison), GDP and population 1938 within contemporary frontiers (Harrison) |
| `resources_1936.csv` | country or country + region | 1936 output of hard coal, lignite, crude oil, iron ore (and its iron content), pig iron, steel, bauxite, aluminium, chromite, natural rubber, copper, lead, zinc (thousand metric tons, `_kt`) and tungsten ore (metric tons of 60% WO3 concentrate, `_t`) |
| `armed_forces_1936.csv` | country + branch + measure | `measure` is personnel (peacetime regular), reserves, mobilisable (total available on mobilisation), or aircraft (warship counts moved to `navy_1936.csv`). Several rows per value where sources disagree; all are estimates from period reporting |
| `navy_1936.csv` | country + ship class | warships built and building by class (battleship, carrier, heavy/light cruiser or cruiser, destroyer, submarine), with standard displacement in long tons where the source gives it. The British, French and Japanese cruiser, destroyer and submarine rows count only ships under the treaty age limit (`age_limit_years`) |
| `merchant_fleet_1936.csv` | country + fleet area | merchant ships of 100 GRT and over on 1 July 1936 (Lloyd's Register) by propulsion: count and gross register tons; plus 1936 launches (shipbuilding output) |
| `air_forces_1936.csv` | country + role + basis | aircraft and/or squadrons by role (fighter, bomber, transport_bomber, dive_bomber, torpedo_bomber, attack, reconnaissance, army_cooperation, naval, overseas, all). `basis` says what is counted: `first_line` (in combat units), `total` (whole inventory), `built`, `deployed` (sent to one theatre), or `programme_target` (planned strength at `date`). Dates outside 1936 are kept where nothing closer was found; read the note |
| `fortifications_1936.csv` | fortified place | permanent fortifications standing or under way in 1936, as a point and a fort level (1 to 5) for the state around it. The level is a game judgement of how complete and strong the works were |
| `airfields_1936.csv` | airfield | main military airfields and air headquarters with role; `coord_basis` says whether the point is the airfield itself (approximate) or the nearest town |
| `capitals_1936.csv` | country | capital in 1936 (period name) with coordinates |
| `commercial_ports_1936.csv` | port | main commercial ports of 1936 (168), period name and coordinates; military bases are in `naval_bases_1936.csv` |
| `politics_1936.csv` | country | government type on 1 January 1936 (democratic, fascist, communist, authoritarian), head of state, head of government, ruling party, support for each ideology (%), stability and war support (%), the three starting laws, next general election. See "Politics and treaties" below |
| `treaties_1936.csv` | treaty or war | factions, defence pacts and wars in force on 1 January 1936, with date signed |
| `naval_bases_1936.csv` | naval base | main dockyards, naval bases and fleet anchorages with coordinates (approximate, for placing on the map) |
| `intelligence_1936.csv` | country | intelligence bureau and counter-intelligence ratings (0 to 5) at the start, and codes already being read with the date they change. These are game ratings judged from the record, not measured figures; countries not listed start with none |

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
| `XMC` | Manchukuo (Manchuria and Jehol). On the map from 10 December 2026 as Liaoning, Jilin and Heilongjiang; Jehol lies inside modern Hebei and Inner Mongolia and stays Chinese |
| `XCC` | Communist China: the Chinese Communist Party's base in northern Shaanxi after the Long March. On the map as the whole of Shaanxi, which overstates it. The Nationalist campaigns against it had stalled by 1936, so the game starts with no war between them: refusing the Xi'an Incident (12 December 1936) starts one |
| `XTB` | Tibet |
| `XML` | British Malaya |
| `XBN` | British Borneo (Sarawak, Brunei, North Borneo) |
| `XIC` | French Indochina |
| `XAR` | Arabia (League figure lumps Saudi Arabia, Oman, Kuwait, Yemen, Hadhramaut) |
| `XSM` | Spanish Morocco |
| `XBE` | All British dominions and colonies together (only in `merchant_fleet_1936.csv`; not a country) |
| `XOT` | All other countries together (only in `merchant_fleet_1936.csv`; not a country) |

## Politics and treaties

Leaders in office on 1 January 1936 were read from the Wikipedia list "List of state leaders in 1936"
(https://en.wikipedia.org/wiki/List_of_state_leaders_in_1936, read via a mirror in December 2026) and
checked against general histories; January changes are noted in the row (Laval resigned 22 January;
George V died 20 January). Government type is FrontWar's own classification: "authoritarian" covers
monarchies, military regimes and one-party states without a mass ideology (Poland's Sanation, Turkey,
Portugal's Estado Novo, Japan's military-led cabinets). Support figures, stability and war support are
FrontWar's own estimates from the last elections before 1936 and the known strength of each movement
(e.g. Rex 11.5% in Belgium in May 1936, the Sudeten German Party's 1935 vote, the Popular Front's 1936
wins): they are game values, not polls, and are marked as such. Starting laws follow each country's
1936 service law (universal male conscription on the Continent, volunteers in Britain, the dominions
and the United States; armies limited by treaty in Austria, Hungary and Bulgaria) and trade regime
(Germany's 1934 New Plan, Italy's autarky after the 1935 sanctions, the Soviet foreign-trade monopoly).

Treaties: Franco-Polish alliance (1921), Franco-Czechoslovak alliance (1924), Franco-Soviet and
Czechoslovak-Soviet mutual assistance treaties (1935), Little Entente (1920-21), Balkan Pact (1934),
Polish-Romanian alliance (1921), Estonian-Latvian alliance (1923), Anglo-Portuguese alliance (1386).
Left out on purpose: the Locarno guarantees (renounced by Germany in March 1936 and never acted on),
the Italo-Albanian Tirana treaties (Italy invaded Albania in 1939 regardless), non-aggression pacts
(no game effect yet), the Baltic Entente of 1934 (consultation only). The British Commonwealth is
started as a faction because all four dominions declared war beside Britain in 1939; Ireland is not in it.

## Sources

| source_id | Citation | Where read | Terms | Notes |
|---|---|---|---|---|
| `JM77` | Japanese Monograph No. 77, "Japanese Preparations for Operations in Manchuria (prior to 1943)", US Army Far East Command, 1953: the Kwantung Army held about five divisions in Manchuria in 1936. Used for garrisons_1936.csv. | https://www.ibiblio.org/hyperwar/Japan/Monos/pdfs/JM-77_Preparations4Manchuria<1943/JM-77.htm | US government work, public domain | Primary-based postwar staff study; division count rounded. |
| `WIKI_MIA` | Wikipedia, "Manchukuo Imperial Army": strength 72,329 after the August 1934 reorganisation; 111,044 at foundation (1932). | https://en.wikipedia.org/wiki/Manchukuo_Imperial_Army (read 10 Dec 2026) | CC BY-SA; facts only taken | Secondary source. No 1936 figure on the page; the 1934 one is used. |
| `WIKI_LONGMARCH` | Wikipedia, "Long March": the First Front Army reached northern Shaanxi on 19 October 1935 with about 8,000 survivors; the Second Red Army reached Bao'an on 22 October 1936. | https://en.wikipedia.org/wiki/Long_March (read 10 Dec 2026) | CC BY-SA; facts only taken | No troop total for 1936 on the page; FrontWar's 15,000 is an estimate. |
| `WIKI_MANCHUKUO` | Wikipedia, "Manchukuo": capital Hsinking. | https://en.wikipedia.org/wiki/Manchukuo (read 10 Dec 2026) | CC BY-SA; facts only taken | Population comes from the League row (`LON_SYB_1937`, 35,340 thousand). |
| `LON_SYB_1937` | League of Nations, *Statistical Year-Book of the League of Nations 1937/38*, Geneva, 1938. Table 2, "Area and population", pp. 15-22. | Scan with OCR text: https://istmat.org/node/49914 (file `05_strany_mira_-_territoriya_i_naselenie.pdf`) | League of Nations publication (UN archive); factual statistics, cited | Population column is the official estimate at 31 Dec 1936. OCR is poor in places: every doubtful reading is flagged in the row note. |
| `LON_SYB_1939` | League of Nations, *Statistical Year-Book of the League of Nations 1939/40*, Geneva, 1940. Table 60 "Crude petroleum and shale oil" p.131, Table 63 "Lignite" p.136, Table 64 "Coal" p.137. | https://istmat.org/node/49916 (file `08_strany_mira_-_proizvodstvo_i_dobycha_poleznyh_iskopaemyh.pdf`) | as above | Thousand metric tons. Check against printed totals: coal rows sum to 1,247,750 vs printed world total 1,247,000 (asterisked estimate); lignite 205,006 vs 205,000; oil 247,793 vs 246,767 (see the Burma note). The 1938/39 edition (Table 67) agrees except Mexico (6,091). |
| `HANSARD_1937_STEEL` | House of Commons, written answer by Dr Burgin (Board of Trade), "Steel Industry", HC Deb 16 March 1937 vol 321 cc1880-1W. Tables I (pig iron) and II (steel ingots and castings). | https://api.parliament.uk/historic-hansard/written-answers/1937/mar/16/steel-industry | Open Parliament Licence | Used as a cross-check on steel and pig iron (noted in each row). 7 countries, long tons. |
| `MPD_2023` | Bolt, J. and J. L. van Zanden (2024), *Maddison style estimates of the evolution of the world economy: a new 2023 update*, Maddison Project Database 2023. Read via Our World in Data, "GDP per capita – Maddison Project Database" (processed by OWID). | https://ourworldindata.org/grapher/gdp-per-capita-maddison.csv?time=1936 | OWID: CC BY 4.0 (cite OWID and the Maddison Project). The Maddison Project's own licence page was not reachable from here; check before public release. | International dollars at 2011 prices. **Modern borders**: Germany, Poland, India, Korea etc. are today's territories, not 1936's. No USSR, Czechoslovakia or Yugoslavia row in this export. Four values carried from another year by OWID were left out, as were countries not yet in `countries_1936.csv` and the "Russia" (modern Russia only) row. |
| `HARRISON_1998` | Mark Harrison, "The economics of World War II: an overview", in M. Harrison (ed.), *The Economics of World War II: Six Great Powers in International Comparison*, Cambridge University Press, 1998, pp. 1-42. Table 1-1 (1938, contemporary frontiers) and Table 1-3 (USA, USSR 1938). | https://warwick.ac.uk/markharrison/public/ww2overview1998.pdf | No licence stated; figures cited from published research | International dollars at 1990 prices. Harrison notes that Table 1-3 corrects a spreadsheet error in the printed Soviet GDP figures; the web version is the corrected one. Values are for 1938, not 1936. |
| `SJDR_1938` | Statistisches Reichsamt, *Statistisches Jahrbuch für das Deutsche Reich* 1938, "Internationale Übersichten": Table 35 iron ore (p.64), Table 42 bauxite (p.67), Tables 43 chromite and 46 tungsten ore (p.68), Tables 72 pig iron and 73 crude steel (p.0779 of the scan), Table 98 natural rubber (p.0787 of the scan, itself citing the League of Nations Statistical Year-Book). | Page-by-page text, University of Mannheim: https://digi.bib.uni-mannheim.de/fileadmin/statjahrb/514401303_1938/txt/ | Official German statistics of 1938; public domain by age | 1,000 metric tons unless the column says `_t`. The text layer splits tables into blocks, so columns were matched by order and every column was summed against the printed world total (see cross-checks). |
| `SJDR_1937` | as above, 1937 edition: Table 83 aluminium (p.71), Table 84 pig iron (p.72); Tables 14-16 merchant fleets, launches and losses (scan pages 0782-0783). | https://digi.bib.uni-mannheim.de/fileadmin/statjahrb/514401303_1937/txt/ | as above | Used for aluminium (not reached in 1938 edition) and for Soviet pig iron, where the 1938 edition's column reads 11,316 (an apparent column shift: 14,500 fits Hansard and the world total). |
| `PRESS_AYB_1936` | "Military Power", *Evening Post* (Wellington), 30 Nov 1936, p.9, summarising the League of Nations *Armaments Year-Book* 1936 via the *Christian Science Monitor*. | https://paperspast.natlib.govt.nz/newspapers/EP19361130.2.81 | Papers Past (National Library of New Zealand); 1936 newspaper text, out of copyright | Second-hand report of the League's figures. Dates are often unstated, so they are given as 1936. |
| `PRESS_AYB_1936_DEC` | "Record Cost of Armaments", *Timaru Herald*, 28 Dec 1936, p.7 (Geneva report on the same Year-Book; "strength of the principal armies"). Also *New Zealand Herald* same day. | https://paperspast.natlib.govt.nz/newspapers/THD19361228.2.68 | as above | OCR doubtful for Germany and Britain. |
| `SPECTATOR_1936` | Bernhard Buckholz, "Germany's Armed Strength", *The Spectator*, 17 April 1936, p.11. | https://archive.spectator.co.uk/article/17th-april-1936/11/germanys-armed-strength | Spectator Archive; cited, not copied | A journalist's estimates, not official figures. |
| `FORWARD_MARCH_C1936` | "Europe an Armed Camp", in *Forward-March!* (a photographic history of the World War published by Disabled American Veterans), p.489, compiled about 1936 (cites 1936 defence budgets and Hitler's announcement of early 1935). | https://usgennet.org/usa/topic/preservation/dav2a/pg489.htm | Period publication, cited | Unattributed compilation; the only source found with Poland (325,456 regular army) and the smaller states. Used as an estimate. |
| `EVENING_STAR_1936` | "Comparative strengths of the military powers of Europe", *Evening Star* (Dunedin), 19 Sept 1936, p.15 (map caption). | https://dynamic-rsnz.natlib.govt.nz/newspapers/ESD19360919.2.101.1 | Papers Past | Trained reserves only. |
| `HANSARD_1935_FLEETS` | House of Commons, written answers, "Great Britain, France and Japan", HC Deb 26 June 1935 vol 303 cc1118-20W. Two tables: cruisers under 16 years; destroyers under 12 and submarines under 13 years, built and building, with tonnage. | https://api.parliament.uk/historic-hansard/written-answers/1935/jun/26/great-britain-france-and-japan | Open Parliament Licence | The capital-ship table in the same answer was lost in the web copy, so capital ships and carriers for these three are `GEN` estimates |
| `HANSARD_1937_CRUISERS` | HC Deb 17 February 1937 vol 320 cc1161-2, "Cruisers": 8-inch-gun cruisers completed or building. | https://api.parliament.uk/historic-hansard/commons/1937/feb/17/cruisers | Open Parliament Licence | Used as a cross-check note on cruiser rows |
| `HANSARD_1937_MERCHANT` | HC Deb 25 February 1937 vol 320 cc2205-8W, "Mercantile Marine (Tonnage)": UK-registered steam and motor ships of 400 GRT and over on 31 Dec 1935, by type and trade. | https://api.parliament.uk/historic-hansard/written-answers/1937/feb/25/mercantile-marine-tonnage | Open Parliament Licence | Cross-check note on the British merchant row (tankers, laid-up ships) |
| `NE_POP_PLACES` | Natural Earth, *Populated Places* 1:10m (ne_10m_populated_places_simple), v5. Coordinates of the modern city at the 1936 site. | https://github.com/nvkelso/natural-earth-vector | Public domain | Names in the files are 1936 names (`GEN`); the note gives the modern name where it changed |
| `WARHISTORY_LW_1936` | "Luftwaffe Early Years and the Rhineland I", WarHistory.org, 2017. Luftwaffe first-line strength by type on 1 August 1936 (1,833 aircraft); early bases. | https://warhistory.org/article/luftwaffe-early-years-and-the-rhineland-i | Website, facts only taken | Secondary compilation; the role split adds up to its total |
| `HANSARD_1935_DEC_AIR` | HC Deb 18 December 1935 vol 307 cc1743-4, "First-Line Aircraft" (Sir P. Sassoon). | https://api.parliament.uk/historic-hansard/commons/1935/dec/18/first-line-aircraft | Open Parliament Licence | RAF only; ministers gave no official foreign figures |
| `HANSARD_1935_HOME_SQN` | HC Deb 11 December 1935 vol 307 cc900-1, "Home Defence Section". | https://api.parliament.uk/historic-hansard/commons/1935/dec/11/home-defence-section | Open Parliament Licence | |
| `HANSARD_1934_AIR` | HC Deb 20 February 1934 vol 286 c188W, "Air Forces (Comparative Strengths)". | https://api.parliament.uk/historic-hansard/written-answers/1934/feb/20/air-forces-comparative-strengths | Open Parliament Licence | Last official British comparison found; later answers (Nov 1936, Dec 1938) refused figures |
| `RAFWEB_EXPANSION` | "Expansion Schemes", Air of Authority: A History of RAF Organisation (rafweb.org). Scheme F (approved Feb 1936) squadrons and aircraft by role. | https://www.rafweb.org/Members%20Pages/Misc/Expansion1.htm | Website, facts only taken | |
| `RAFM_1936` | RAF Museum, "British Military Aviation in 1936" timeline. | https://www.rafmuseum.org.uk/research/research-enquiries/history-of-aviation-timeline/british-military-aviation/1936-2/ | Website, facts only taken | Station and command HQ names |
| `AFHISTORY_GHQAF` | Air Force Historical Support Division, "1935: The General Headquarters Air Force". | https://www.afhistory.af.mil/FAQs/Fact-Sheets/Article/459008/1935-the-general-headquarters-air-force | US government work, public domain | Wing bases |
| `WIKI_USAAC` | Wikipedia, "United States Army Air Corps" (read December 2026). | https://en.wikipedia.org/wiki/United_States_Army_Air_Corps | CC BY-SA 4.0 (facts only taken) | 855 aircraft in 1936; 1933 squadron split; group stations |
| `WIKI_POLISH_AF` | Wikipedia, "History of the Polish Air Force" (table after W. Stachiewicz's memoirs). | https://en.wikipedia.org/wiki/History_of_the_Polish_Air_Force | CC BY-SA 4.0 (facts only taken) | 1939 figures plus production runs |
| `STURMVOGEL_MUNICH` | "Airpower during Munich" (Sturmvogel), citing Titz and others. | https://www.oocities.org/sturmvogel_66/Munich.html | Website, facts only taken | Czechoslovak strength, September 1938 |
| `WIKI_IJNAS` | Wikipedia, "Imperial Japanese Navy Air Service" (after Evans and Peattie, *Kaigun*, 1997, p.334). | https://en.wikipedia.org/wiki/Imperial_Japanese_Navy_Air_Service | CC BY-SA 4.0 (facts only taken) | End-1937 Navy totals |
| `WIKI_REGIA` | Wikipedia, "Regia Aeronautica" (after Neulen 2000). | https://en.wikipedia.org/wiki/Regia_Aeronautica | CC BY-SA 4.0 (facts only taken) | East Africa deployment 1935-36 |
| `GEN` | General historical record (status of territories on 1 January 1936; naval base locations; capital and port choices, airfields marked GEN and their approximate coordinates, and a few coordinates Natural Earth lacks (Tetuan, Dunkirk, La Guaira); British, French and Japanese capital ships and carriers). | | | Statuses are simplified for the game and should be reviewed with the map work. |
| `WIKI_BIURO` | Wikipedia, "Cipher Bureau (Poland)". | https://en.wikipedia.org/wiki/Cipher_Bureau_(Poland) | CC BY-SA; facts only, cited | Enigma broken December 1932; two extra rotors 15 December 1938. |
| `WIKI_WW2_CRYPTO` | Wikipedia, "World War II cryptography". | https://en.wikipedia.org/wiki/World_War_II_cryptography | CC BY-SA; facts only, cited | Overview of each country's code-breaking services. |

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

Merchant fleets: the country rows of `merchant_fleet_1936.csv` add up exactly to the printed world total
(30,923 ships, 65,063,643 GRT, Great Lakes included) and 1936 launches to 999 ships, 2,117,924 GRT.

## Gaps (next pass)

- **Armed forces** are estimates from period reporting, and sources disagree (Germany's regular army: 530,000 to 600,000).
  Still nothing for Czechoslovakia, the Netherlands, the Baltic states, Finland or China, and little on navies outside the big powers. The League's *Armaments Year-Book* 1936
  (Twelfth Year) itself was not reachable. Treat this file as a first draft.
- **Navies**: the authoritative list is the Admiralty's Command Paper "Fleets" (Cmd 5038, December 1935; a 1937 edition
  followed). It was not reachable online, nor was the capital-ship table of the 1935 Hansard answer. Old (over-age) British,
  French and Japanese cruisers, destroyers and submarines are not in the file yet. Navies of smaller states (Spain, Netherlands,
  Sweden, Greece, Turkey, Argentina, Brazil and others) are missing. Merchant fleets are given only for the 14 largest
  maritime countries; the rest sit in the `XOT` total.
- **Air forces**: `air_forces_1936.csv` has a 1936 role split only for Germany. Britain has 1935 strength plus the 1936
  expansion plan by role; the USA has its 1936 inventory and a 1933 squadron split; Poland and Czechoslovakia have 1938-39
  figures. Japan's Navy has end-1937 land-based and carrier totals. France, Italy, the USSR and the Japanese Army have only totals (here and in `armed_forces_1936.csv`); smaller air forces
  have nothing. British ministers refused official foreign figures in 1936, so the League's Armaments Year-Book 1936 is
  still the source to find. Airfields outside the sourced ones are general-knowledge picks (`GEN`).
- **Manganese ore**: table found (SJDR 1938 p.65) but its columns could not be matched safely.
- **Copper and zinc world totals** need a look at the page image; country values are in.
- **Population**: Germany's 31 Dec 1936 estimate is not legible (1933 census used); Albania and Andorra blank;
  Netherlands Indies, China, Iran and Arabia are undated estimates.
- **GDP for 1936 within 1936 frontiers**: Maddison per head is modern borders; Harrison is 1938. The conversion step
  should decide how to combine them (for example Harrison's 1938 totals scaled back by each country's Maddison 1936-1938 growth).
- **Commanders** (`commanders_1936.csv`): names and 1936 posts from the English Wikipedia biography of each general
  (`WIKI_BIO`). Germany, France, Poland, the USSR, Italy, Britain, the United States, Japan, China (and the Communists), both sides
  in Spain, and a few each for the smaller armies and dominions. Where the biography names no post for 1936, the row gives the rank
  or a dated post instead. Countries with no row get a made-up name in the interface. The skill rating (1 to 5) is a game estimate, not a
  historical figure: it reflects how each did as a field commander in 1939-41 where they got the chance. Armies take
  generals in the order of the file; once a country's list runs out its armies get commanders of skill 1 with made-up names
  (`src/ui/generalNames.ts`).
- **Admirals** (`admirals_1936.csv`): names, 1936 posts and wartime commands from the English Wikipedia biography of
  each officer (`WIKI_BIO`), for Germany, the United Kingdom, the United States, Japan, Italy, France, the USSR, the
  Netherlands and Nationalist Spain. Where a 1936 post could not be confirmed the file says so. The skill rating (1 to 5)
  is a game estimate of each one's record as a fleet commander in 1939-45. Fleets get them by order (`fleet.admiral`).
- **Fortifications** (`fortifications_1936.csv`): places and building dates from J. E. Kaufmann and H. W. Kaufmann,
  *Fortress Europe: European Fortifications of World War II* (1999), and the English Wikipedia articles on each line.
  Levels (1 to 5) are game estimates: 4 for the finished Maginot works around Metz, 1 for lines only begun by 1936.
  The West Wall is left out: work on it started in 1936 after the Rhineland was reoccupied and mostly from 1938.

### Added for population and resource sites (2026-12-09)

| File | One row per | Contents |
|---|---|---|
| `population_regions.csv` | census region | population of a region at its census, with a point (`lon`, `lat`) or a list of map states (`states`, names separated by `;`) it falls in. A country's 1936 total from `population_1936.csv` is shared out in the proportions these give. A `(rest of country)` row means the regions listed do not cover the whole country: the rest of the total goes to the states no region reaches. Rows sharing a `group` are scaled to that group's `(total)` row (used to bring the 1937 Soviet regions to the 1939 republic totals). |
| `vital_rates_1936.csv` | country | live births and deaths per 1,000 people in 1936 (1935 where 1936 is not printed) |
| `resource_sites_1936.csv` | mining or oil district | where a country's coal, lignite or oil comes from: a share of its national output (`share_pct`) or an amount (`amount_kt`), with a point. Output not placed this way is spread over the country's states by industry, as before. |

| source_id | Citation | Where read | Terms | Notes |
|---|---|---|---|---|
| `SJDR_1934_POP` | Statistisches Reichsamt, *Statistisches Jahrbuch für das Deutsche Reich* 1934, section I table 1, "Gebietseinteilung, Fläche und Bevölkerung des Deutschen Reichs und der Länder 1933, 1925 und 1910" (final results of the census of 16 June 1933). | https://digi.bib.uni-mannheim.de/fileadmin/statjahrb/514401303_1934/pdf/514401303_0053.pdf | Public domain (official statistics, 1934) | OCR text; provinces checked to sum to the Prussian total 39,934,011 and Länder to the Reich total 65,218,461. |
| `SJDR_1935_POP` | as above, 1935 edition: Saar census of 25 June 1935 (812,030 persons present). | https://digi.bib.uni-mannheim.de/fileadmin/statjahrb/514401303_1935/pdf/514401303_0056.pdf | Public domain | |
| `SJDR_1937_VITAL` | as above, 1937 edition, "Internationale Übersichten", table 7 "Eheschließungen, Geburten und Sterbefälle" (pp. 19-20). | https://digi.bib.uni-mannheim.de/fileadmin/statjahrb/514401303_1937/pdf/514401303_0690.pdf and `_0691.pdf` | Public domain | OCR text checked row by row (births less deaths equals the printed natural increase). No 1935-36 rates for the USSR, Yugoslavia, China or Albania. |
| `MRS_1939` | Główny Urząd Statystyczny, *Mały rocznik statystyczny 1939*, Warsaw 1939: population of the voivodeships at the census of 9 December 1931, in thousands. | Read via Wikipedia, "Subdivisions of the Second Polish Republic" (table "Polish voivodeships in the interbellum"), December 2026 | Facts only | Rounded to hundreds of people. |
| `US_CENSUS_1940` | US Bureau of the Census, Sixteenth Census of the United States, 1940: population of the states. | Read via Wikipedia, "1940 United States census", December 2026 | Public domain (US government) | 1940 figures used only for each state's share of the 1936 total. |
| `USSR_CENSUS_1937` | All-Union census of 6 January 1937 (results suppressed at the time, published 1990s): population of the RSFSR regions and the Ukrainian SSR. | https://www.marxists.org/history/ussr/government/1937/census/distribution.htm | Facts only | Only the RSFSR regions and the Ukrainian SSR total, Vinnitsa and Kiev oblasts are on the page. 1937 regions are larger than today's oblasts, so each is spread over the map states listed. |
| `USSBS_COAL` | United States Strategic Bombing Survey coal tables, German hard coal and lignite output by district, year March 1938 to March 1939. | Read via https://panzerworld.com/german-coal-statistics | Facts only | Used only for each district's share; no 1936 split by district was found. |
| `ZAVOICO_1937` / `ZAVOICO_1938` | B. B. Zavoico, "Russian Oil Industry in 1936" and "... in 1937", AIME *Transactions* (Petroleum Development and Technology), 1937 and 1938. | Abstracts at https://onemine.org/documents/production-foreign-russian-oil-industry-in-1936 and https://onemine.org/documents/papers-production-foregin-russian-oil-industry-in-1937 | Facts only | |
| `ZAVOICO_ROU_1937` | "Oil Development in Rumania during 1936", AIME *Transactions*, 1937. | Abstract at https://onemine.org/documents/production-foreign-oil-development-in-rumania-during-1936 | Facts only | |
| `WIKI_SIBERIA` | Wikipedia, "Siberian natural resources" (read December 2026). | https://en.wikipedia.org/wiki/Siberian_natural_resources | CC BY-SA 4.0 (facts only) | Weak, partly unsourced article; replace with a primary source when one is found. |
| `SITE_REF` | Where the bauxite, chromite, tungsten and rubber of 1936 were mined: the main district of each producer, from general reference knowledge of the mining fields of the 1930s (for example Encyclopaedia Britannica's articles on bauxite, chromite and tungsten). | none single | Facts only | Placement only: every amount is the country's total from `SJDR_1938` (`SJDR_1937` for aluminium). Not checked against one page, and shares between two districts of one country are FrontWar estimates; replace with a primary source when one is found. |
| `BRIT_ALUMINIUM` | Encyclopaedia Britannica, "aluminum processing: ores": about four tonnes of bauxite give two tonnes of alumina and one of aluminium. | https://www.britannica.com/technology/aluminum-processing/Ores | Facts only | Used to turn mined bauxite into the game's aluminium (a quarter of its weight). |
| `FRUS_1939_CENSUS` | US Embassy Moscow (Grummon) to the Secretary of State, 7 June 1939, No. 2383, table "Population of Constituent Republics of the U.S.S.R." (census of 17 January 1939), in *Foreign Relations of the United States: The Soviet Union, 1933-1939*, doc. 587. | https://history.state.gov/historicaldocuments/frus1933-39/d587 | Public domain (US government) | USSR total 170,467,186, as also in *Nature* 144, 67 (1939). |
| `HARRISON_1998` | M. Harrison, "The economics of World War II: an overview", in M. Harrison (ed.), *The Economics of World War II*, Cambridge University Press, 1998, table 1.8, military outlays as a share of national income, 1939. | https://warwick.ac.uk/markharrison/public/ww2overview1998.pdf | Facts only | 1939 figures: USA 1%, UK 15%, Germany 23%, Italy 8%, Japan 22%. No 1936 table was found. |
| `ARMS_1936` | Game estimate: each great power's 1936 Arsenals, ranked by how far it had rearmed by 1936 and its 1939 military burden (HARRISON_1998). Whole country totals stay as industry_1936.csv gives them; only the split between Workshops and Arsenals is set here. | | Own estimate | Replace with 1936 armaments output by country when compiled. |
