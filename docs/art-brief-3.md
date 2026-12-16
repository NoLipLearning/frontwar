# FrontWar art brief 3: every picture still missing

Eric asked for an even larger list for ChatGPT to draw cheaply. The trick for "cheaply": **one generation = one sheet** with many pictures in a grid, so hundreds of pictures cost a few dozen images. Claude slices the sheets into files afterwards (a small slicer tool goes in `tools/art/`), so cell positions must be exact.

## How to use this file
1. Paste **the shared style** (below) once at the start of a ChatGPT chat, then paste one sheet block at a time.
2. Ask for **one image per sheet**, PNG, the grid exactly as stated. If the style drifts between sheets, say "same style as sheet 1" and attach sheet 1.
3. Name each sheet file as given (`sheet-<set>-<nn>.png`), one zip per set (`frontwar-art-H.zip` and so on), and send the zips to Claude.
4. Cells read left to right, top to bottom and match the numbered list exactly. Leave a cell empty rather than drawing something else.

## Shared style (paste first)
Original artwork for a grand strategy game set in 1936 to 1945. Look: a 1930s military staff map and print shop. Muted, slightly desaturated colours; warm paper, field grey, olive, dark steel, with brass as the only bright accent. Clean, bold shapes that read at small sizes, a thin dark ink outline, soft even light from the top left. **No text, no letters, no numbers, no logos, no flags, no national insignia, no swastikas, no real people's faces.** Not in the style of any existing video game. Palette: paper #E9DFC7, paper-dark #CDBF9F, ink #2B2A26, field-grey #6E7366, olive #5F6B3A, dark steel #3E4650, sea #2F4250, brass #B8913A (accent only), rust #8A4B2F.

**Icon sheet rules:** one image, a 4 x 4 grid of 16 equal square cells, thin invisible gutters, plain paper-coloured background, one subject centred in each cell filling about 75% of it, all cells drawn the same way (same line weight, same lighting). No grid lines, no captions. A sheet with fewer than 16 items leaves the last cells empty.

**Scene sheet rules:** one image, a 2 x 2 grid of four equal 16:9 scenes, thin paper-coloured gutters, no captions. Each scene is a painted illustration in the same print-shop style, wide shot, no readable text, nobody recognisable, no flags or insignia.

**Portrait sheet rules:** one image, a 4 x 2 grid of eight head-and-shoulders portraits of invented people (4:5 cells), 1930s clothes, plain dark-green card background, no text, no real person's likeness.


---

# Set H: Technology icons

## Sheet H-01 (`sheet-h-01.png`, icon sheet rules)

1. **Assembly lines** [tech-assembly_lines_1] (industry)
2. **Flow production** [tech-assembly_lines_2] (industry)
3. **Interchangeable parts** [tech-assembly_lines_3] (industry)
4. **Mass production** [tech-assembly_lines_4] (industry)
5. **Machine tools** [tech-machine_tools_1] (industry)
6. **Special-purpose machine tools** [tech-machine_tools_2] (industry)
7. **Modern construction** [tech-construction_1] (industry)
8. **Prefabricated building** [tech-construction_2] (industry)
9. **Heavy construction machinery** [tech-construction_3] (industry)
10. **Industrial building methods** [tech-construction_4] (industry)
11. **Concentrated industry** [tech-concentrated_industry_1] (industry)
12. **Industrial combines** [tech-concentrated_industry_2] (industry)
13. **Giant works** [tech-concentrated_industry_3] (industry)
14. **Dispersed industry** [tech-dispersed_industry_1] (industry)
15. **Shadow factories** [tech-dispersed_industry_2] (industry)
16. **Workshop networks** [tech-dispersed_industry_3] (industry)

## Sheet H-02 (`sheet-h-02.png`, icon sheet rules)

1. **Modern mining** [tech-mining_1] (industry)
2. **Mechanised mining** [tech-mining_2] (industry)
3. **Deep oil drilling** [tech-oil_drilling] (industry)
4. **Continuous production** [tech-assembly_lines_5] (industry)
5. **Postwar rebuilding methods** [tech-construction_5] (industry)
6. **Transfer machines** [tech-machine_tools_3] (industry)
7. **Industrial giants** [tech-concentrated_industry_4] (industry)
8. **Spread-out industrial base** [tech-dispersed_industry_4] (industry)
9. **Open-cast mining** [tech-mining_3] (industry)
10. **Catalytic cracking** [tech-oil_refining_2] (industry)
11. **Electrical engineering** [tech-electrical_engineering] (electronics)
12. **Field radio** [tech-field_radio] (electronics)
13. **Early-warning radar** [tech-radar_1] (electronics)
14. **Improved radar** [tech-radar_2] (electronics)
15. **Sonar** [tech-sonar] (electronics)
16. **Calculating machines** [tech-calculating_machines] (electronics)

## Sheet H-03 (`sheet-h-03.png`, icon sheet rules)

1. **Electro-mechanical computers** [tech-computing_machines] (electronics)
2. **Cipher machines** [tech-cipher_machines] (electronics)
3. **Codebreaking** [tech-codebreaking] (electronics)
4. **Nuclear physics** [tech-nuclear_physics] (electronics)
5. **Microwave radar** [tech-radar_3] (electronics)
6. **Radar jamming** [tech-electronic_warfare] (electronics)
7. **Electronic computers** [tech-electronic_computers] (electronics)
8. **Transistors** [tech-transistors] (electronics)
9. **Rocketry** [tech-rocketry] (electronics)
10. **Guided missiles** [tech-guided_missiles] (electronics)
11. **Atomic research** [tech-atomic_research] (electronics)
12. **Atomic bomb** [tech-atomic_bomb] (electronics)
13. **Interwar rifle kit** [tech-infantry_kit_1] (land)
14. **Improved rifle kit** [tech-infantry_kit_2] (land)
15. **Automatic weapons kit** [tech-infantry_kit_3] (land)
16. **Assault rifle kit** [tech-infantry_kit_4] (land)

## Sheet H-04 (`sheet-h-04.png`, icon sheet rules)

1. **Light mortars and machine guns** [tech-support_kit_1] (land)
2. **Heavy mortars and general-purpose machine guns** [tech-support_kit_2] (land)
3. **Field engineers** [tech-field_engineers] (land)
4. **Field hospitals** [tech-field_hospitals] (land)
5. **Interwar field guns** [tech-artillery_1] (land)
6. **Modern howitzers** [tech-artillery_2] (land)
7. **Heavy and self-propelled guns** [tech-artillery_3] (land)
8. **Anti-tank guns** [tech-anti_tank_guns] (land)
9. **Heavy anti-tank guns** [tech-heavy_anti_tank_guns] (land)
10. **Shaped-charge weapons** [tech-shaped_charge_weapons] (land)
11. **High-velocity anti-tank guns** [tech-high_velocity_guns] (land)
12. **Lorries** [tech-motor_transport_1] (land)
13. **Cross-country lorries** [tech-motor_transport_2] (land)
14. **Half-tracks** [tech-motor_transport_3] (land)
15. **Tankette and light tank** [tech-light_tank_1] (land)
16. **Improved light tank** [tech-light_tank_2] (land)

## Sheet H-05 (`sheet-h-05.png`, icon sheet rules)

1. **Fast light tank** [tech-light_tank_3] (land)
2. **Armoured scout tank** [tech-light_tank_4] (land)
3. **Interwar medium tank** [tech-medium_tank_1] (land)
4. **Early-war medium tank** [tech-medium_tank_2] (land)
5. **Long-gun medium tank** [tech-medium_tank_3] (land)
6. **Sloped-armour medium tank** [tech-medium_tank_4] (land)
7. **Late-war medium tank** [tech-medium_tank_5] (land)
8. **Multi-turret heavy tank** [tech-heavy_tank_1] (land)
9. **Breakthrough heavy tank** [tech-heavy_tank_2] (land)
10. **Heavy gun tank** [tech-heavy_tank_3] (land)
11. **Super-heavy tank** [tech-heavy_tank_4] (land)
12. **Tank destroyers** [tech-tank_destroyers] (land)
13. **Self-propelled guns** [tech-self_propelled_guns] (land)
14. **Late-war light tank** [tech-light_tank_5] (land)
15. **Postwar assault rifles** [tech-infantry_kit_5] (land)
16. **Recoilless rifles and rocket launchers** [tech-support_kit_3] (land)

## Sheet H-06 (`sheet-h-06.png`, icon sheet rules)

1. **Self-propelled guns and proximity fuzes** [tech-artillery_4] (land)
2. **Rocket artillery** [tech-rocket_artillery] (land)
3. **Armoured personnel carriers** [tech-motor_transport_4] (land)
4. **Postwar light tank** [tech-light_tank_6] (land)
5. **Air-portable light tank** [tech-light_tank_7] (land)
6. **Winter equipment** [tech-winter_equipment] (land)
7. **Night fighting** [tech-night_fighting] (land)
8. **Armoured cars** [tech-armoured_cars] (land)
9. **Mobile anti-aircraft guns** [tech-mobile_anti_air] (land)
10. **Assault engineers and mine warfare** [tech-field_engineers_2] (land)
11. **Fleet destroyers** [tech-destroyer_2] (naval)
12. **Escort destroyers** [tech-destroyer_3] (naval)
13. **Treaty cruisers** [tech-cruiser_2] (naval)
14. **War-built cruisers** [tech-cruiser_3] (naval)
15. **Fast battleships** [tech-battleship_2] (naval)
16. **Super battleships** [tech-battleship_3] (naval)

## Sheet H-07 (`sheet-h-07.png`, icon sheet rules)

1. **Fleet carriers** [tech-carrier_2] (naval)
2. **Armoured fleet carriers** [tech-carrier_3] (naval)
3. **Ocean-going submarines** [tech-submarine_2] (naval)
4. **Long-range submarines** [tech-submarine_3] (naval)
5. **Snorkel submarines** [tech-submarine_4] (naval)
6. **Improved torpedoes** [tech-improved_torpedoes] (naval)
7. **Naval fire control** [tech-fire_control] (naval)
8. **Postwar destroyers** [tech-destroyer_4] (naval)
9. **Rapid-fire cruisers** [tech-cruiser_4] (naval)
10. **The last battleships** [tech-battleship_4] (naval)
11. **Large armoured carriers** [tech-carrier_4] (naval)
12. **Jets at sea** [tech-carrier_jets] (naval)
13. **Fast-hull submarines** [tech-submarine_5] (naval)
14. **Ahead-throwing anti-submarine weapons** [tech-anti_submarine_weapons] (naval)
15. **Interwar fighter** [tech-fighter_1] (air)
16. **Monoplane fighter** [tech-fighter_2] (air)

## Sheet H-08 (`sheet-h-08.png`, icon sheet rules)

1. **Fast monoplane fighter** [tech-fighter_3] (air)
2. **High-altitude fighter** [tech-fighter_4] (air)
3. **Jet fighter** [tech-jet_fighter] (air)
4. **Army co-operation aircraft** [tech-close_support_1] (air)
5. **Dive bomber** [tech-close_support_2] (air)
6. **Ground-attack aircraft** [tech-close_support_3] (air)
7. **Interwar bomber** [tech-bomber_1] (air)
8. **Fast monoplane bomber** [tech-bomber_2] (air)
9. **Medium bomber** [tech-bomber_3] (air)
10. **Four-engined bomber** [tech-bomber_4] (air)
11. **Swept-wing jet fighter** [tech-jet_fighter_2] (air)
12. **Heavy attack aircraft** [tech-close_support_4] (air)
13. **Very heavy bomber** [tech-bomber_5] (air)
14. **Jet bomber** [tech-jet_bomber] (air)
15. **Torpedo bomber** [tech-naval_bomber_1] (air)
16. **Long-range torpedo bomber** [tech-naval_bomber_2] (air)

## Sheet H-09 (`sheet-h-09.png`, icon sheet rules)

1. **Radar-equipped maritime strike aircraft** [tech-naval_bomber_3] (air)
2. **Rocket-armed maritime strike aircraft** [tech-naval_bomber_4] (air)
3. **Twin-engined long-range fighter** [tech-heavy_fighter_1] (air)
4. **Heavy fighter and night fighter** [tech-heavy_fighter_2] (air)
5. **Radar-equipped heavy fighter** [tech-heavy_fighter_3] (air)
6. **Trimotor transport** [tech-transport_1] (air)
7. **Twin-engined cargo transport** [tech-transport_2] (air)
8. **Heavy cargo transport** [tech-transport_3] (air)
9. **Helicopters** [tech-helicopters] (air)
10. **Shock manoeuvre** [tech-manoeuvre_1] (doctrine)
11. **Deep thrusts** [tech-manoeuvre_2] (doctrine)
12. **Armoured spearheads** [tech-manoeuvre_3] (doctrine)
13. **Firepower first** [tech-firepower_1] (doctrine)
14. **Massed fire plans** [tech-firepower_2] (doctrine)
15. **Combined fire control** [tech-firepower_3] (doctrine)
16. **Defence in depth** [tech-defence_in_depth_1] (doctrine)

## Sheet H-10 (`sheet-h-10.png`, icon sheet rules)

1. **Prepared lines** [tech-defence_in_depth_2] (doctrine)
2. **Elastic defence** [tech-defence_in_depth_3] (doctrine)
3. **Mass levy** [tech-mass_levy_1] (doctrine)
4. **Endless reserves** [tech-mass_levy_2] (doctrine)
5. **Wave assaults** [tech-mass_levy_3] (doctrine)
6. **Battle line** [tech-battle_line_1] (doctrine)
7. **Decisive battle** [tech-battle_line_2] (doctrine)
8. **Carrier strike** [tech-carrier_strike_1] (doctrine)
9. **Carrier task forces** [tech-carrier_strike_2] (doctrine)
10. **Commerce raiding** [tech-commerce_raiding_1] (doctrine)
11. **Pack tactics** [tech-commerce_raiding_2] (doctrine)
12. **Command of the air** [tech-air_superiority_1] (doctrine)
13. **Fighter sweeps** [tech-air_superiority_2] (doctrine)
14. **Army co-operation** [tech-ground_support_1] (doctrine)
15. **Cab-rank support** [tech-ground_support_2] (doctrine)
16. **Strategic air power** [tech-strategic_air_1] (doctrine)

## Sheet H-11 (`sheet-h-11.png`, icon sheet rules)

1. **Bomber streams** [tech-strategic_air_2] (doctrine)
2. **Mechanised manoeuvre** [tech-manoeuvre_4] (doctrine)
3. **Overwhelming firepower** [tech-firepower_4] (doctrine)
4. **Mobile defence** [tech-defence_in_depth_4] (doctrine)
5. **Total mobilisation** [tech-mass_levy_4] (doctrine)
6. **Surface action groups** [tech-battle_line_3] (doctrine)
7. **Fast carrier forces** [tech-carrier_strike_3] (doctrine)
8. **Ocean-wide wolfpacks** [tech-commerce_raiding_3] (doctrine)
9. **Jet interception** [tech-air_superiority_3] (doctrine)
10. **Air-land battle** [tech-ground_support_3] (doctrine)
11. **Strategic bombing offensive** [tech-strategic_air_3] (doctrine)


---

# Set I: Agenda goal badges

## Sheet I-01 (`sheet-i-01.png`, icon sheet rules)

1. **The tsar's government** [goal-bgr_tsar_rule] (BGR)
2. **Tobacco for marks** [goal-bgr_tobacco_trade] (BGR)
3. **Mountain railways** [goal-bgr_railways] (BGR)
4. **Free of the old treaty** [goal-bgr_salonika] (BGR)
5. **Eternal friendship** [goal-bgr_yugoslav_friendship] (BGR)
6. **Southern Dobruja** [goal-bgr_dobruja_claim] (BGR)
7. **Join the Three Power Pact** [goal-bgr_join_pact] (BGR)
8. **Stay out** [goal-bgr_neutrality] (BGR)
9. **An outlet to the Aegean** [goal-bgr_aegean] (BGR)
10. **A real army** [goal-bgr_army] (BGR)
11. **Border forts** [goal-bgr_border_forts] (BGR)
12. **Civic renewal movement** [goal-chn_new_life] (CHN)
13. **Unity before resistance** [goal-chn_pacify_first] (CHN)
14. **United front** [goal-chn_united_front] (CHN)
15. **Blockhouse campaign** [goal-chn_encirclement] (CHN)
16. **Bind the provincial armies** [goal-chn_provincial_armies] (CHN)

## Sheet I-02 (`sheet-i-02.png`, icon sheet rules)

1. **War behind the lines** [goal-chn_guerrilla_war] (CHN)
2. **Trade space for time** [goal-chn_protracted_war] (CHN)
3. **Legal tender reform** [goal-chn_currency_reform] (CHN)
4. **Three-year plan for heavy industry** [goal-chn_resources_commission] (CHN)
5. **Trunk railways** [goal-chn_trunk_railways] (CHN)
6. **Standard arsenals** [goal-chn_arsenals] (CHN)
7. **Ore for arms** [goal-chn_mineral_barter] (CHN)
8. **Move the factories upriver** [goal-chn_move_inland] (CHN)
9. **Wartime capital** [goal-chn_wartime_capital] (CHN)
10. **Mountain road to the south-west** [goal-chn_mountain_road] (CHN)
11. **Foreign military mission** [goal-chn_foreign_advisers] (CHN)
12. **Re-equip the core divisions** [goal-chn_model_divisions] (CHN)
13. **Delta defence lines** [goal-chn_river_defences] (CHN)
14. **Central military academy** [goal-chn_officer_academy] (CHN)
15. **Build an air force** [goal-chn_air_force] (CHN)
16. **Arms on credit from the north** [goal-chn_northern_credits] (CHN)

## Sheet I-03 (`sheet-i-03.png`, icon sheet rules)

1. **Volunteer airmen** [goal-chn_volunteer_airmen] (CHN)
2. **The red path: Mao leads China** [goal-chn_path_mao] (CHN)
3. **The liberal path: Hu Shih's government** [goal-chn_path_hu] (CHN)
4. **March into the Rhineland** [goal-deu_rhineland] (DEU)
5. **Rearm in the open** [goal-deu_open_rearmament] (DEU)
6. **Expand the army** [goal-deu_army_expansion] (DEU)
7. **Armoured divisions** [goal-deu_armoured_divisions] (DEU)
8. **Build up the air force** [goal-deu_air_expansion] (DEU)
9. **Rebuild the merchant fleet** [goal-deu_merchant_fleet] (DEU)
10. **Four-Year Plan** [goal-deu_four_year_plan] (DEU)
11. **Synthetic fuel works** [goal-deu_synthetic_fuel] (DEU)
12. **State steelworks** [goal-deu_state_steelworks] (DEU)
13. **Motorway network** [goal-deu_motorways] (DEU)
14. **Industrial build-up** [goal-deu_industrial_buildup] (DEU)
15. **Total war economy** [goal-deu_war_economy] (DEU)
16. **Overturn the treaty by force** [goal-deu_revise_by_force] (DEU)

## Sheet I-04 (`sheet-i-04.png`, icon sheet rules)

1. **Union with Austria** [goal-deu_union_with_austria] (DEU)
2. **Seize Bohemia and Moravia** [goal-deu_bohemia_moravia] (DEU)
3. **Demand Memel** [goal-deu_memel_return] (DEU)
4. **The generals take over** [goal-deu_generals_restoration] (DEU)
5. **Détente with the West** [goal-deu_western_detente] (DEU)
6. **Open markets** [goal-deu_open_markets] (DEU)
7. **Negotiated frontier changes** [goal-deu_restored_borders] (DEU)
8. **The red path: Thälmann out of prison** [goal-deu_path_thaelmann] (DEU)
9. **The conservative path: Papen's cabinet** [goal-deu_path_papen] (DEU)
10. **Defend Madrid** [goal-esp_defend_madrid] (ESP)
11. **Mixed brigades** [goal-esp_mixed_brigades] (ESP)
12. **Help from Moscow** [goal-esp_soviet_advisers] (ESP)
13. **Appeal to the democracies** [goal-esp_appeal_democracies] (ESP)
14. **Rebuild the Republic** [goal-esp_rebuild_republic] (ESP)
15. **A single command** [goal-esp_unified_command_goal] (ESP)
16. **Bring over the African army** [goal-esp_africa_airlift] (ESP)

## Sheet I-05 (`sheet-i-05.png`, icon sheet rules)

1. **Aircraft from abroad** [goal-esp_foreign_help] (ESP)
2. **Fold the parties into one** [goal-esp_single_party] (ESP)
3. **The New State** [goal-esp_new_state_goal] (ESP)
4. **Reconstruction** [goal-esp_reconstruction] (ESP)
5. **Asturian coal** [goal-esp_asturian_coal] (ESP)
6. **The southern mines** [goal-esp_southern_mines] (ESP)
7. **Name a price to Berlin** [goal-esp_axis_bargain] (ESP)
8. **Watchful neutrality** [goal-esp_watchful_neutrality] (ESP)
9. **With the democracies** [goal-esp_western_friends] (ESP)
10. **Arsenals at home** [goal-esp_new_arsenals] (ESP)
11. **Popular Front government** [goal-fra_popular_front] (FRA)
12. **Workplace accords** [goal-fra_workplace_accords] (FRA)
13. **Nationalise the arms makers** [goal-fra_nationalise_arms] (FRA)
14. **National aircraft industry** [goal-fra_aircraft_industry] (FRA)
15. **Government of national union** [goal-fra_national_union] (FRA)
16. **Rearmament by contract** [goal-fra_private_rearmament] (FRA)

## Sheet I-06 (`sheet-i-06.png`, icon sheet rules)

1. **Devalue the franc** [goal-fra_devaluation] (FRA)
2. **Great rearmament plan** [goal-fra_rearmament_plan] (FRA)
3. **Armoured reserve** [goal-fra_armoured_reserve] (FRA)
4. **Recovery decrees** [goal-fra_recovery_decrees] (FRA)
5. **War footing** [goal-fra_war_footing] (FRA)
6. **Extend the fortified line** [goal-fra_extend_fortified_line] (FRA)
7. **Fortify the northern border** [goal-fra_northern_border] (FRA)
8. **Raise colonial troops** [goal-fra_colonial_troops] (FRA)
9. **Develop the empire** [goal-fra_develop_empire] (FRA)
10. **Entente across the Channel** [goal-fra_channel_entente] (FRA)
11. **Revive the eastern pacts** [goal-fra_eastern_pacts] (FRA)
12. **The fascist path: Doriot** [goal-fra_path_doriot] (FRA)
13. **The red path: Thorez** [goal-fra_path_thorez] (FRA)
14. **Aid for the distressed areas** [goal-gbr_special_areas] (GBR)
15. **Shadow factories** [goal-gbr_shadow_factories] (GBR)
16. **Complete the national grid** [goal-gbr_national_grid] (GBR)

## Sheet I-07 (`sheet-i-07.png`, icon sheet rules)

1. **Ministry of Supply** [goal-gbr_ministry_supply] (GBR)
2. **Empire trade routes** [goal-gbr_imperial_resources] (GBR)
3. **Total war effort** [goal-gbr_war_economy] (GBR)
4. **Organise the home front** [goal-gbr_home_front] (GBR)
5. **Air force expansion scheme** [goal-gbr_air_expansion] (GBR)
6. **Coastal radar chain** [goal-gbr_radar_chain] (GBR)
7. **Monoplane fighters** [goal-gbr_fighter_command] (GBR)
8. **Air defence system** [goal-gbr_air_defence] (GBR)
9. **Heavy bomber programme** [goal-gbr_bomber_command] (GBR)
10. **Naval rearmament** [goal-gbr_naval_rearmament] (GBR)
11. **Prepare the convoy system** [goal-gbr_convoy_system] (GBR)
12. **Coast defences** [goal-gbr_coast_defences] (GBR)
13. **Mechanise the cavalry** [goal-gbr_mechanise_cavalry] (GBR)
14. **Double the Territorial Army** [goal-gbr_territorials] (GBR)
15. **Expeditionary force** [goal-gbr_expeditionary_force] (GBR)
16. **Local defence volunteers** [goal-gbr_home_guard] (GBR)

## Sheet I-08 (`sheet-i-08.png`, icon sheet rules)

1. **Seek a general settlement** [goal-gbr_appeasement] (GBR)
2. **Sound the alarm** [goal-gbr_stand_firm] (GBR)
3. **Rearm at full speed** [goal-gbr_rearm_at_speed] (GBR)
4. **Pledge to the continent** [goal-gbr_continental_pledge] (GBR)
5. **An end to concessions** [goal-gbr_guarantees] (GBR)
6. **Peacetime conscription** [goal-gbr_national_service] (GBR)
7. **Empire air training scheme** [goal-gbr_empire_air_training] (GBR)
8. **All-party war cabinet** [goal-gbr_war_cabinet] (GBR)
9. **Fight on, whatever the cost** [goal-gbr_fight_on] (GBR)
10. **The fascist path: Mosley** [goal-gbr_path_mosley] (GBR)
11. **The King's party: Edward rules** [goal-gbr_path_kings_party] (GBR)
12. **The Fourth of August regime** [goal-grc_regime] (GRC)
13. **The national youth** [goal-grc_youth] (GRC)
14. **Fortify the northern border** [goal-grc_border_line] (GRC)
15. **Re-arm the army** [goal-grc_army] (GRC)
16. **The merchant fleet** [goal-grc_merchant_fleet] (GRC)

## Sheet I-09 (`sheet-i-09.png`, icon sheet rules)

1. **Piraeus yards** [goal-grc_shipyards] (GRC)
2. **The Balkan Entente** [goal-grc_balkan_entente] (GRC)
3. **A British promise** [goal-grc_british_guarantee] (GRC)
4. **With the Allies** [goal-grc_allied_cause] (GRC)
5. **A modern air force** [goal-grc_air_force] (GRC)
6. **Rearm openly** [goal-hun_rearm] (HUN)
7. **The Csepel works** [goal-hun_csepel] (HUN)
8. **Oil in Zala** [goal-hun_zala_oil] (HUN)
9. **Bauxite and aluminium** [goal-hun_bauxite] (HUN)
10. **Justice for Hungary** [goal-hun_revision] (HUN)
11. **The southern Slovak lands** [goal-hun_upper_hungary] (HUN)
12. **Ruthenia** [goal-hun_ruthenia] (HUN)
13. **Northern Transylvania** [goal-hun_transylvania] (HUN)
14. **The Rome Protocols** [goal-hun_rome_protocols] (HUN)
15. **Join the Axis** [goal-hun_axis] (HUN)
16. **A careful balance** [goal-hun_balance] (HUN)

## Sheet I-10 (`sheet-i-10.png`, icon sheet rules)

1. **Expand the army** [goal-hun_honved] (HUN)
2. **A mobile corps** [goal-hun_mobile_corps] (HUN)
3. **Finish the war in East Africa** [goal-ita_ethiopia] (ITA)
4. **Proclaim the empire** [goal-ita_proclaim_empire] (ITA)
5. **Roads for East Africa** [goal-ita_east_africa_roads] (ITA)
6. **The fourth shore** [goal-ita_fourth_shore] (ITA)
7. **A war of our own** [goal-ita_our_sea] (ITA)
8. **Answer the sanctions** [goal-ita_autarky] (ITA)
9. **State industrial holding** [goal-ita_state_holding] (ITA)
10. **Drain the marshes** [goal-ita_land_reclamation] (ITA)
11. **Fuel from coal and lignite** [goal-ita_synthetic_fuel] (ITA)
12. **Expand the arms works** [goal-ita_arms_works] (ITA)
13. **War economy** [goal-ita_war_economy] (ITA)
14. **Axis with the north** [goal-ita_axis] (ITA)
15. **Keep faith with the west** [goal-ita_stresa] (ITA)
16. **Volunteers for Spain** [goal-ita_spanish_intervention] (ITA)

## Sheet I-11 (`sheet-i-11.png`, icon sheet rules)

1. **Pact of steel** [goal-ita_steel_pact] (ITA)
2. **Non-belligerence** [goal-ita_non_belligerence] (ITA)
3. **Guardian of the Danube** [goal-ita_danube_guardian] (ITA)
4. **Crown and council** [goal-ita_crown_and_council] (ITA)
5. **Alpine wall** [goal-ita_alpine_wall] (ITA)
6. **Two-regiment divisions** [goal-ita_army_reform] (ITA)
7. **Fast divisions** [goal-ita_fast_divisions] (ITA)
8. **New battleships** [goal-ita_big_ships] (ITA)
9. **Fortify the naval bases** [goal-ita_naval_bases] (ITA)
10. **Record-breaking air force** [goal-ita_air_arm] (ITA)
11. **Torpedo bombers** [goal-ita_torpedo_bombers] (ITA)
12. **Supreme command** [goal-ita_supreme_command] (ITA)
13. **The king's marshal: Badoglio** [goal-ita_path_badoglio] (ITA)
14. **The red path: Togliatti** [goal-ita_path_togliatti] (ITA)
15. **Discipline the army, on its terms** [goal-jpn_army_in_command] (JPN)
16. **Restore party government** [goal-jpn_civilian_cabinet] (JPN)

## Sheet I-12 (`sheet-i-12.png`, icon sheet rules)

1. **Trade, not conquest** [goal-jpn_trade_diplomacy] (JPN)
2. **Long-term supply contracts** [goal-jpn_supply_contracts] (JPN)
3. **National mobilisation law** [goal-jpn_national_mobilisation] (JPN)
4. **A new order in East Asia** [goal-jpn_new_order] (JPN)
5. **One national association** [goal-jpn_single_party] (JPN)
6. **Three-power pact** [goal-jpn_three_power_pact] (JPN)
7. **A hundred million as one** [goal-jpn_total_war] (JPN)
8. **Continental policy** [goal-jpn_continental_policy] (JPN)
9. **Northern road** [goal-jpn_strike_north] (JPN)
10. **Southern road** [goal-jpn_strike_south] (JPN)
11. **Motorise the northern army** [goal-jpn_motorised_north] (JPN)
12. **Southern resource area** [goal-jpn_southern_resources] (JPN)
13. **Lessons of the long campaign** [goal-jpn_veteran_army] (JPN)
14. **Army air service** [goal-jpn_army_aviation] (JPN)
15. **Five-year plan for key industries** [goal-jpn_heavy_industry_plan] (JPN)
16. **Harness the great combines** [goal-jpn_combines] (JPN)

## Sheet I-13 (`sheet-i-13.png`, icon sheet rules)

1. **Synthetic oil programme** [goal-jpn_synthetic_oil] (JPN)
2. **Scrap and build** [goal-jpn_merchant_marine] (JPN)
3. **Steel without imports** [goal-jpn_scrap_steel] (JPN)
4. **Munitions ministry** [goal-jpn_war_industry] (JPN)
5. **Leave the naval treaties** [goal-jpn_leave_treaties] (JPN)
6. **Fleet replenishment programme** [goal-jpn_fleet_replenishment] (JPN)
7. **Carrier air arm** [goal-jpn_carrier_aviation] (JPN)
8. **Decisive first blow** [goal-jpn_first_strike] (JPN)
9. **The radical path: the young officers rule** [goal-jpn_path_hashimoto] (JPN)
10. **The liberal path: Ozaki's cabinet** [goal-jpn_path_ozaki] (JPN)
11. **Central Industrial District** [goal-pol_central_district] (POL)
12. **Steelworks on the San** [goal-pol_san_steelworks] (POL)
13. **Power and gas for industry** [goal-pol_power_and_gas] (POL)
14. **Coal trunk line** [goal-pol_coal_trunk_line] (POL)
15. **Expand Gdynia** [goal-pol_port_of_gdynia] (POL)
16. **National Defence Fund** [goal-pol_defence_fund] (POL)

## Sheet I-14 (`sheet-i-14.png`, icon sheet rules)

1. **Army modernisation plan** [goal-pol_six_year_plan] (POL)
2. **Fighter programme** [goal-pol_fighter_programme] (POL)
3. **Bomber brigade** [goal-pol_bomber_brigade] (POL)
4. **Western field works** [goal-pol_western_works] (POL)
5. **General mobilisation** [goal-pol_mobilisation] (POL)
6. **Colonels' government** [goal-pol_colonels_government] (POL)
7. **Return to parliamentary rule** [goal-pol_parliamentary_rule] (POL)
8. **Policy of balance** [goal-pol_policy_of_balance] (POL)
9. **Bloc from sea to sea** [goal-pol_sea_to_sea_bloc] (POL)
10. **Seek western guarantees** [goal-pol_western_guarantees] (POL)
11. **Develop the oilfields** [goal-rou_oilfields] (ROU)
12. **More refineries** [goal-rou_refineries] (ROU)
13. **The Reșița works** [goal-rou_resita] (ROU)
14. **Railways to the new provinces** [goal-rou_railways] (ROU)
15. **The king's rule** [goal-rou_kings_rule] (ROU)
16. **Crush the Legion** [goal-rou_crush_legion] (ROU)

## Sheet I-15 (`sheet-i-15.png`, icon sheet rules)

1. **The Legionary state** [goal-rou_legionary_state] (ROU)
2. **The Little Entente** [goal-rou_little_entente] (ROU)
3. **The Polish alliance** [goal-rou_polish_alliance] (ROU)
4. **Ask for guarantees** [goal-rou_western_guarantees] (ROU)
5. **Oil for arms** [goal-rou_oil_for_arms] (ROU)
6. **Under German protection** [goal-rou_join_axis] (ROU)
7. **Fortify the Dniester** [goal-rou_eastern_line] (ROU)
8. **Re-equip the army** [goal-rou_army] (ROU)
9. **Finish the second five-year plan** [goal-sun_second_plan] (SUN)
10. **Steel city in the Urals** [goal-sun_magnitka] (SUN)
11. **Expand the Caspian oilfields** [goal-sun_caspian_oil] (SUN)
12. **Double-track the main lines** [goal-sun_double_track] (SUN)
13. **Industrial base in the east** [goal-sun_eastern_base] (SUN)
14. **Shock-worker movement** [goal-sun_shock_workers] (SUN)
15. **Third five-year plan** [goal-sun_third_plan] (SUN)
16. **Evacuate industry eastward** [goal-sun_evacuation_plans] (SUN)

## Sheet I-16 (`sheet-i-16.png`, icon sheet rules)

1. **Deep operations** [goal-sun_deep_operations] (SUN)
2. **Purge the command** [goal-sun_purge] (SUN)
3. **Spare the officer corps** [goal-sun_spare_officers] (SUN)
4. **Rebuild the command** [goal-sun_rebuild_command] (SUN)
5. **Mass tank production** [goal-sun_mass_tanks] (SUN)
6. **Modernise the air force** [goal-sun_air_modernisation] (SUN)
7. **Fortified districts** [goal-sun_fortified_districts] (SUN)
8. **Reserve armies** [goal-sun_reserve_armies] (SUN)
9. **Northern Sea Route** [goal-sun_northern_sea_route] (SUN)
10. **The marshal's path: Tukhachevsky** [goal-sun_path_tukhachevsky] (SUN)
11. **The permanent revolution: Trotsky returns** [goal-sun_path_trotsky] (SUN)
12. **Carry the reforms on** [goal-tur_reforms] (TUR)
13. **The first five-year plan** [goal-tur_first_plan] (TUR)
14. **Steel at Karabük** [goal-tur_karabuk] (TUR)
15. **Zonguldak coal** [goal-tur_zonguldak] (TUR)
16. **Railways to the east** [goal-tur_eastern_rail] (TUR)

## Sheet I-17 (`sheet-i-17.png`, icon sheet rules)

1. **The second plan** [goal-tur_second_plan] (TUR)
2. **Guns on the Straits** [goal-tur_straits_forts] (TUR)
3. **The Sanjak question** [goal-tur_sanjak] (TUR)
4. **The Balkan Pact** [goal-tur_balkan_pact] (TUR)
5. **Friends to the east** [goal-tur_eastern_pact] (TUR)
6. **Alliance with Britain and France** [goal-tur_with_allies] (TUR)
7. **Friendship with Germany** [goal-tur_german_friendship] (TUR)
8. **Active neutrality** [goal-tur_neutrality] (TUR)
9. **Reform the army** [goal-tur_army_reform] (TUR)
10. **Fortify the Caucasus border** [goal-tur_caucasus_forts] (TUR)
11. **The air league** [goal-tur_air_league] (TUR)
12. **Call up the reserves** [goal-tur_reserves] (TUR)
13. **Public works programme** [goal-usa_public_works] (USA)
14. **Prime the pump** [goal-usa_recovery] (USA)
15. **River valley dams** [goal-usa_valley_dams] (USA)
16. **Industrial mobilisation plan** [goal-usa_industrial_mobilisation] (USA)

## Sheet I-18 (`sheet-i-18.png`, icon sheet rules)

1. **Synthetic rubber and fuel** [goal-usa_synthetic_rubber] (USA)
2. **War production board** [goal-usa_production_board] (USA)
3. **Emergency shipbuilding** [goal-usa_emergency_shipbuilding] (USA)
4. **Strict neutrality** [goal-usa_neutrality_acts] (USA)
5. **Quarantine the aggressors** [goal-usa_quarantine] (USA)
6. **Preparedness now** [goal-usa_early_preparedness] (USA)
7. **Good neighbour policy** [goal-usa_good_neighbour] (USA)
8. **Cash and carry** [goal-usa_cash_and_carry] (USA)
9. **Peacetime draft** [goal-usa_peacetime_draft] (USA)
10. **Arsenal of democracy** [goal-usa_arsenal] (USA)
11. **Lend and lease** [goal-usa_lend_lease] (USA)
12. **A nation united** [goal-usa_nation_at_war] (USA)
13. **Naval expansion act** [goal-usa_naval_expansion] (USA)
14. **Two-ocean navy** [goal-usa_two_ocean_navy] (USA)
15. **Pacific coast defences** [goal-usa_pacific_defences] (USA)
16. **Expand the air corps** [goal-usa_air_corps] (USA)

## Sheet I-19 (`sheet-i-19.png`, icon sheet rules)

1. **Long-range bombers** [goal-usa_heavy_bombers] (USA)
2. **Fifty thousand aircraft** [goal-usa_air_armada] (USA)
3. **Protective mobilisation plan** [goal-usa_army_plan] (USA)
4. **Armoured force** [goal-usa_armoured_force] (USA)
5. **Great field manoeuvres** [goal-usa_field_manoeuvres] (USA)
6. **The populist path: Father Coughlin** [goal-usa_path_coughlin] (USA)
7. **The red path: Browder** [goal-usa_path_browder] (USA)
8. **Steady the regency** [goal-yug_regency] (YUG)
9. **An agreement with the Croats** [goal-yug_agreement_goal] (YUG)
10. **The Bor mines** [goal-yug_bor_mines] (YUG)
11. **Join the railways** [goal-yug_railways] (YUG)
12. **The Kragujevac arsenal** [goal-yug_arsenal] (YUG)
13. **The Balkan Entente** [goal-yug_balkan_entente] (YUG)
14. **Settle with Italy** [goal-yug_italian_accord] (YUG)
15. **Sign the Three Power Pact** [goal-yug_join_pact] (YUG)
16. **Defy the Axis** [goal-yug_defiance_goal] (YUG)

## Sheet I-20 (`sheet-i-20.png`, icon sheet rules)

1. **Rearm the army** [goal-yug_rearm] (YUG)
2. **The mountain redoubt** [goal-yug_mountain_redoubt] (YUG)
3. **Mobilisation plans** [goal-yug_mobilise] (YUG)
4. **Recovery works** [goal-dom_recovery] (dominion)
5. **Roads and railways** [goal-dom_public_works] (dominion)
6. **Shadow factories** [goal-dom_war_industry] (dominion)
7. **A ministry of munitions** [goal-dom_munitions_goal] (dominion)
8. **Northern nickel** [goal-dom_northern_nickel] (dominion)
9. **Prairie oil** [goal-dom_prairie_oil] (dominion)
10. **Newcastle steel** [goal-dom_newcastle_steel] (dominion)
11. **Steel on the Highveld** [goal-dom_highveld_steel] (dominion)
12. **Butter and meat for Britain** [goal-dom_dairy] (dominion)
13. **The imperial conference** [goal-dom_imperial_conference] (dominion)
14. **Train the Empire's airmen** [goal-dom_air_training] (dominion)
15. **Stand with Britain** [goal-dom_stand_with_britain] (dominion)
16. **Our own course** [goal-dom_own_course_goal] (dominion)

## Sheet I-21 (`sheet-i-21.png`, icon sheet rules)

1. **An expeditionary force** [goal-dom_expeditionary_force] (dominion)
2. **Coast defence** [goal-dom_coast_defence] (dominion)
3. **Turn to America** [goal-dom_american_ties] (dominion)
4. **Industrial investment** [goal-gen_industrial_investment] (generic)
5. **Construction effort** [goal-gen_construction_effort] (generic)
6. **Roads and railways** [goal-gen_roads_and_rails] (generic)
7. **Mineral surveys** [goal-gen_mineral_surveys] (generic)
8. **Arms factories** [goal-gen_arms_factories] (generic)
9. **Production drive** [goal-gen_production_drive] (generic)
10. **Army reform** [goal-gen_army_reform] (generic)
11. **Field artillery** [goal-gen_field_artillery] (generic)
12. **Offensive doctrine** [goal-gen_offensive_doctrine] (generic)
13. **Defensive doctrine** [goal-gen_defensive_doctrine] (generic)
14. **Armour and motor trials** [goal-gen_armour_trials] (generic)
15. **Air arm** [goal-gen_air_arm] (generic)
16. **Bomber arm** [goal-gen_bomber_arm] (generic)

## Sheet I-22 (`sheet-i-22.png`, icon sheet rules)

1. **National unity** [goal-gen_national_unity] (generic)
2. **Merchant fleet** [goal-gen_merchant_fleet] (generic)
3. **War footing** [goal-gen_war_footing] (generic)


---

# Set J: Condition badges

## Sheet J-01 (`sheet-j-01.png`, icon sheet rules)

1. **Open rearmament** [cond-deu_rearming]
2. **Drive for self-sufficiency** [cond-deu_autarky]
3. **Garrisons on the Rhine** [cond-deu_rhine_garrisons]
4. **Armoured spearheads** [cond-deu_armoured_doctrine]
5. **Total war economy** [cond-deu_total_war]
6. **Rule of the officer corps** [cond-deu_officer_state]
7. **Open markets** [cond-deu_open_markets]
8. **Popular Front** [cond-fra_popular_front]
9. **National union** [cond-fra_national_union]
10. **Cheaper franc** [cond-fra_cheap_franc]
11. **Fortified frontier** [cond-fra_fortified_frontier]
12. **National arsenals** [cond-fra_rearmament]
13. **Armoured reserve** [cond-fra_armoured_reserve]
14. **Recovery decrees** [cond-fra_recovery_decrees]
15. **War footing** [cond-fra_war_footing]
16. **Building the central district** [cond-pol_central_district]

## Sheet J-02 (`sheet-j-02.png`, icon sheet rules)

1. **Army modernisation** [cond-pol_modernisation]
2. **Western field works** [cond-pol_western_works]
3. **Colonels' government** [cond-pol_colonels]
4. **Parliamentary government** [cond-pol_parliament]
5. **General mobilisation** [cond-pol_mobilised]
6. **Plan targets** [cond-sun_plan_targets]
7. **Shock-worker movement** [cond-sun_shock_workers]
8. **Deep operations** [cond-sun_deep_operations]
9. **A purged high command** [cond-sun_purged_command]
10. **Officer corps spared** [cond-sun_spared_command]
11. **Fortified districts** [cond-sun_fortified_districts]
12. **Third plan** [cond-sun_third_plan]
13. **Everything for the front** [cond-sun_great_patriotic]
14. **Construction effort** [cond-gen_construction_effort]
15. **Production drive** [cond-gen_production_drive]
16. **Offensive doctrine** [cond-gen_offensive_doctrine]

## Sheet J-03 (`sheet-j-03.png`, icon sheet rules)

1. **Defensive doctrine** [cond-gen_defensive_doctrine]
2. **National unity** [cond-gen_national_unity]
3. **War footing** [cond-gen_war_footing]
4. **Shadow factories** [cond-gbr_shadow_scheme]
5. **National grid** [cond-gbr_national_grid]
6. **Total war effort** [cond-gbr_total_effort]
7. **Home front** [cond-gbr_home_front]
8. **Air defence system** [cond-gbr_air_defence]
9. **Field force** [cond-gbr_field_force]
10. **Local defence volunteers** [cond-gbr_home_guard]
11. **Peace dividend** [cond-gbr_peace_dividend]
12. **Early rearmament** [cond-gbr_early_rearmament]
13. **All-party coalition** [cond-gbr_coalition]
14. **Island defiance** [cond-gbr_defiance]
15. **Cheap public power** [cond-usa_cheap_power]
16. **War production** [cond-usa_war_production]

## Sheet J-04 (`sheet-j-04.png`, icon sheet rules)

1. **Strict neutrality** [cond-usa_neutrality]
2. **Arsenal of the free world** [cond-usa_arsenal]
3. **A nation united** [cond-usa_united]
4. **Mobile army** [cond-usa_mobile_army]
5. **Army veto over the cabinet** [cond-jpn_military_cabinet]
6. **Party government** [cond-jpn_party_government]
7. **National mobilisation** [cond-jpn_mobilised_economy]
8. **One national association** [cond-jpn_national_association]
9. **A hundred million as one** [cond-jpn_total_war]
10. **Northern doctrine** [cond-jpn_northern_doctrine]
11. **Southern doctrine** [cond-jpn_southern_doctrine]
12. **Veteran army** [cond-jpn_veteran_army]
13. **Combines at the state's service** [cond-jpn_combines]
14. **First strike** [cond-jpn_first_strike]
15. **Central authority** [cond-chn_central_authority]
16. **United front** [cond-chn_united_front]

## Sheet J-05 (`sheet-j-05.png`, icon sheet rules)

1. **Unified command** [cond-chn_unified_command]
2. **War behind the lines** [cond-chn_guerrillas]
3. **Protracted war** [cond-chn_protracted_war]
4. **Sound currency** [cond-chn_sound_currency]
5. **Wartime capital** [cond-chn_wartime_capital]
6. **Foreign-trained divisions** [cond-chn_trained_divisions]
7. **Academy officers** [cond-chn_academy_officers]
8. **Volunteer airmen** [cond-chn_volunteer_airmen]
9. **A war of our own** [cond-ita_parallel_war]
10. **Self-sufficiency drive** [cond-ita_autarky]
11. **Home-grown grain** [cond-ita_grain]
12. **War economy** [cond-ita_war_economy]
13. **Trade with the west** [cond-ita_western_trade]
14. **Lessons from Spain** [cond-ita_combat_experience]
15. **Selling to both sides** [cond-ita_neutral_trade]
16. **Crown and council** [cond-ita_constitutional]

## Sheet J-06 (`sheet-j-06.png`, icon sheet rules)

1. **Alpine wall** [cond-ita_alpine_wall]
2. **Supreme command** [cond-ita_supreme_command]
3. **The Popular Army** [cond-esp_popular_army]
4. **One command, one front** [cond-esp_unified_command]
5. **The Republic rebuilt** [cond-esp_rebuilt_republic]
6. **The New State** [cond-esp_new_state]
7. **Trade with both camps** [cond-esp_neutral_trade]
8. **State-led industry** [cond-tur_etatism]
9. **A modern army** [cond-tur_modern_army]
10. **Active neutrality** [cond-tur_active_neutrality]
11. **The Agreement** [cond-yug_agreement]
12. **Better war than the pact** [cond-yug_defiance]
13. **The royal dictatorship** [cond-rou_royal_dictatorship]
14. **The Legion in power** [cond-rou_legion]
15. **Tobacco for marks** [cond-bgr_tobacco]
16. **Neutral tsardom** [cond-bgr_neutral_tsardom]

## Sheet J-07 (`sheet-j-07.png`, icon sheet rules)

1. **The Fourth of August** [cond-grc_fourth_august]
2. **Open rearmament** [cond-hun_rearmament]
3. **Ministry of Munitions** [cond-dom_munitions]
4. **Food for the Empire** [cond-dom_food_exports]
5. **Air training scheme** [cond-dom_training_scheme]
6. **Our own course** [cond-dom_own_course]
7. **The young officers** [cond-jpn_young_officers]
8. **Space for time** [cond-chn_space_for_time]
9. **The forty-hour week** [cond-fra_forty_hours]
10. **Four-year plan** [cond-deu_four_year_plan]
11. **Lessons from Spain** [cond-deu_spanish_lessons]
12. **Burden of the Spanish venture** [cond-ita_spanish_burden]
13. **Advisers back from Spain** [cond-sun_spanish_advisers]
14. **Government in the interior** [cond-chn_inland_capital]
15. **They shall not pass** [cond-esp_no_pasaran]
16. **Rearmament in earnest** [cond-gbr_rearmament]

## Sheet J-08 (`sheet-j-08.png`, icon sheet rules)

1. **Hopes of peace** [cond-gbr_peace_hopes]
2. **Győr programme** [cond-hun_gyor_programme]
3. **Shaken by the northern border** [cond-jpn_border_lessons]
4. **Oil embargo** [cond-jpn_embargo]
5. **Neutrality acts** [cond-usa_neutrality_acts]
6. **The mountain redoubt** [cond-che_redoubt]
7. **War behind the lines** [cond-chn_guerrilla]
8. **Masters of the Straits** [cond-tur_straits]
9. **Shock workers** [cond-sun_stakhanov]
10. **The army brought home** [cond-gbr_little_ships]
11. **A cheaper franc** [cond-fra_devaluation]
12. **Rationing** [cond-rationing]
13. **War bonds** [cond-war_bonds]
14. **Industry mobilised** [cond-mobilised_industry]
15. **Austerity** [cond-austerity]
16. **Foreign military advisers** [cond-foreign_advisers]

## Sheet J-09 (`sheet-j-09.png`, icon sheet rules)

1. **Martial law** [cond-martial_law]
2. **The western wall** [cond-deu_westwall]
3. **Southern resource drive** [cond-jpn_southern_resources]
4. **Our sea** [cond-ita_mare_nostrum]
5. **Industry moving east** [cond-sun_industry_east]
6. **Central industrial region** [cond-pol_central_region]
7. **Armed neutrality** [cond-tur_neutral]
8. **Rebuilding after the war** [cond-esp_reconstruction]
9. **Volunteer divisions** [cond-dominion_volunteers]
10. **The Army of Africa** [cond-esp_army_of_africa]
11. **Militia columns** [cond-esp_militia_columns]
12. **¡No pasarán!** [cond-esp_republic_resolve]


---

# Set K: Decision icons

## Sheet K-01 (`sheet-k-01.png`, icon sheet rules)

1. **Sell war bonds** [decision-war_bonds]
2. **Propaganda campaign** [decision-propaganda_campaign]
3. **Call for national unity** [decision-national_unity]
4. **Rally the party** [decision-rally_the_party]
5. **Introduce rationing** [decision-rationing]
6. **Mobilise industry** [decision-mobilise_industry]
7. **Austerity budget** [decision-austerity]
8. **Import machine tools** [decision-import_machine_tools]
9. **Expand the shipyards** [decision-expand_shipyards]
10. **Air-raid defences for the capital** [decision-air_raid_defences]
11. **Coastal batteries** [decision-coastal_batteries]
12. **Build a radar station** [decision-radar_station]
13. **Synthetic fuel plant** [decision-synthetic_fuel]
14. **Prospect for oil** [decision-prospect_for_oil]
15. **Invite foreign military advisers** [decision-foreign_advisers]
16. **Declare martial law** [decision-martial_law]

## Sheet K-02 (`sheet-k-02.png`, icon sheet rules)

1. **Recall the veterans** [decision-veterans_recall]
2. **Requisition lorries** [decision-requisition_trucks]
3. **Shadow factories** [decision-shadow_factories]
4. **Build the western wall** [decision-westwall]
5. **Extend the forts to the sea** [decision-maginot_extension]
6. **Southern resource drive** [decision-southern_resource_drive]
7. **Our sea** [decision-mare_nostrum]
8. **Campaign for self-sufficiency** [decision-autarky_campaign]
9. **Move industry east** [decision-move_industry_east]
10. **Central Industrial Region** [decision-central_industrial_region]
11. **Fortify the Straits** [decision-straits_forts]
12. **Rebuild Spain** [decision-spanish_reconstruction]
13. **Empire air training scheme** [decision-dominion_training]
14. **Renew the Balkan Entente** [decision-balkan_entente]
15. **Requisition merchant ships** [decision-requisition_ships]
16. **Emergency call-up** [decision-emergency_conscription]

## Sheet K-03 (`sheet-k-03.png`, icon sheet rules)

1. **Expand the staff college** [decision-staff_college]
2. **Fortify the capital** [decision-fortify_capital]
3. **Call up the reserves** [decision-call_up_reserves]
4. **Convert civilian factories** [decision-war_industry]
5. **Raise paratroopers** [decision-raise_paratroopers]
6. **Public works** [decision-public_works]


---

# Set L: Interface odds and ends (laws, advisors, traits, missions, weather, map modes, battalions, ideologies)

## Sheet L-01 (`sheet-l-01.png`, icon sheet rules)

1. **Conscription law: volunteer** [law-conscription-volunteer]
2. **Conscription law: selective** [law-conscription-selective]
3. **Conscription law: universal** [law-conscription-universal]
4. **Conscription law: extended** [law-conscription-extended]
5. **Conscription law: total levy** [law-conscription-total_levy]
6. **Economy law: civilian** [law-economy-civilian]
7. **Economy law: partial mobilisation** [law-economy-partial_mobilisation]
8. **Economy law: war economy** [law-economy-war_economy]
9. **Economy law: total war** [law-economy-total_war]
10. **Trade law: open trade** [law-trade-open_trade]
11. **Trade law: export drive** [law-trade-export_drive]
12. **Trade law: controlled exports** [law-trade-controlled_exports]
13. **Trade law: autarky** [law-trade-autarky]
14. **Advisor: party organiser** [advisor-party_organiser]
15. **Advisor: interior minister** [advisor-interior_minister]
16. **Advisor: war minister** [advisor-war_minister]

## Sheet L-02 (`sheet-l-02.png`, icon sheet rules)

1. **Advisor: planning minister** [advisor-planning_minister]
2. **Advisor: foreign minister** [advisor-foreign_minister]
3. **Advisor: democratic campaigner** [advisor-democratic_campaigner]
4. **Advisor: fascist agitator** [advisor-fascist_agitator]
5. **Advisor: communist organiser** [advisor-communist_organiser]
6. **Advisor: conservative patron** [advisor-conservative_patron]
7. **General trait: attacker** [trait-attacker]
8. **General trait: defender** [trait-defender]
9. **General trait: breakthrough** [trait-breakthrough]
10. **General trait: last ditch** [trait-last_ditch]
11. **General trait: mountaineer** [trait-mountaineer]
12. **General trait: street fighter** [trait-street_fighter]
13. **General trait: desert hand** [trait-desert_hand]
14. **General trait: marsh hand** [trait-marsh_hand]
15. **General trait: winter soldier** [trait-winter_soldier]
16. **General trait: armour leader** [trait-armour_leader]

## Sheet L-03 (`sheet-l-03.png`, icon sheet rules)

1. **Admiral trait: gunnery master** [trait-gunnery_master]
2. **Admiral trait: damage control** [trait-damage_control]
3. **Admiral trait: wolf pack** [trait-wolf_pack]
4. **Admiral trait: convoy shepherd** [trait-convoy_shepherd]
5. **Admiral trait: mine warfare** [trait-mine_warfare]
6. **Admiral trait: keen lookout** [trait-keen_lookout]
7. **Naval mission: patrol** [mission-patrol]
8. **Naval mission: strike force** [mission-strike]
9. **Naval mission: raid on shipping** [mission-raid]
10. **Naval mission: escort** [mission-escort]
11. **Naval mission: mine-laying** [mission-mines]
12. **Naval mission: mine sweeping** [mission-sweep]
13. **Air mission: air superiority** [airmission-superiority]
14. **Air mission: ground support** [airmission-support]
15. **Air mission: strategic bombing** [airmission-bombing]
16. **Air mission: naval strike** [airmission-naval_strike]

## Sheet L-04 (`sheet-l-04.png`, icon sheet rules)

1. **Air mission: air supply** [airmission-air_supply]
2. **Air mission: interception** [airmission-interception]
3. **Air mission: rest and refit** [airmission-rest]
4. **Weather: clear** [weather-clear]
5. **Weather: rain** [weather-rain]
6. **Weather: mud** [weather-mud]
7. **Weather: snow** [weather-snow]
8. **Weather: blizzard** [weather-blizzard]
9. **Weather: fog** [weather-fog]
10. **Weather: storm at sea** [weather-storm]
11. **Weather: monsoon** [weather-monsoon]
12. **Weather: heat** [weather-heat]
13. **Weather: frost** [weather-frost]
14. **Map mode: political** [mapmode-political]
15. **Map mode: diplomacy** [mapmode-diplomacy]
16. **Map mode: factions** [mapmode-factions]

## Sheet L-05 (`sheet-l-05.png`, icon sheet rules)

1. **Map mode: ideology** [mapmode-ideology]
2. **Map mode: terrain** [mapmode-terrain]
3. **Map mode: weather** [mapmode-weather]
4. **Map mode: supply** [mapmode-supply]
5. **Map mode: infrastructure** [mapmode-infrastructure]
6. **Map mode: resources** [mapmode-resources]
7. **Map mode: industry** [mapmode-industry]
8. **Map mode: people** [mapmode-people]
9. **Map mode: air** [mapmode-air]
10. **Map mode: naval** [mapmode-naval]
11. **Map mode: occupation** [mapmode-occupation]
12. **Map mode: intel** [mapmode-intel]
13. **Map mode: states** [mapmode-states]
14. **Map mode: provinces** [mapmode-provinces]
15. **Formation battalion: infantry** [unit-infantry]
16. **Formation battalion: motorised infantry** [unit-motorised]

## Sheet L-06 (`sheet-l-06.png`, icon sheet rules)

1. **Formation battalion: artillery** [unit-artillery]
2. **Formation battalion: light armour** [unit-light-armour]
3. **Formation battalion: medium armour** [unit-medium-armour]
4. **Formation battalion: heavy armour** [unit-heavy-armour]
5. **Ideology, an abstract emblem of the idea (no insignia): democratic** [ideology-democratic]
6. **Ideology, an abstract emblem of the idea (no insignia): fascist** [ideology-fascist]
7. **Ideology, an abstract emblem of the idea (no insignia): communist** [ideology-communist]
8. **Ideology, an abstract emblem of the idea (no insignia): authoritarian** [ideology-authoritarian]


---

# Set M: Event pictures (one scene per event)

Every event today shares one of 22 pictures. These give each of the 133 events its own. Scene sheet rules. Describe the situation, never a recognisable person, flag or insignia.

## Sheet M-01 (`sheet-m-01.png`, scene sheet rules)

1. **Troops on the Rhine** [event-rhineland]: German soldiers have marched into the Rhineland, the strip along our border that the peace treaty kept free of troops.
2. **Shots at the bridge** [event-china_incident]: Japanese and Chinese troops have fired on each other at a bridge outside Beiping.
3. **German troops at the border** [event-anschluss]: Germany demands that Austria join it, and its army stands ready to cross the border.
4. **The border regions** [event-munich]: Germany demands our border regions and the great powers have agreed to hand them over without asking us.

## Sheet M-02 (`sheet-m-02.png`, scene sheet rules)

1. **Summoned to Berlin** [event-prague]: With the border regions and their forts gone, Germany now demands the rest of the country as a protectorate.
2. **An ultimatum over the port** [event-memel]: Germany demands the port of Klaipėda and the land around it, which was German before the last war.
3. **A promise to Poland** [event-polish_guarantee]: Germany has torn up the agreement made at Munich and taken Prague.
4. **An ultimatum from Rome** [event-albania]: Italy demands that we become part of its empire.

## Sheet M-03 (`sheet-m-03.png`, scene sheet rules)

1. **An offer from Berlin** [event-pact]: Germany proposes that we promise not to attack each other, and share out the lands between us in a secret clause.
2. **The last demand** [event-danzig]: Germany demands the corridor to the sea and has massed its army on our border.
3. **Poland is falling** [event-eastern_poland]: Germany's armies are deep in Poland.
4. **Demands on Karelia** [event-karelia]: The Soviet Union wants the Karelian Isthmus, with our line of forts, to push the border back from Leningrad.

## Sheet M-04 (`sheet-m-04.png`, scene sheet rules)

1. **Germans in the harbour** [event-denmark]: German troops have landed at dawn and crossed the border.
2. **The hour of decision** [event-italy_enters]: France is breaking under the German attack.
3. **Soviet ultimatum** [event-baltic_ltu]: Moscow accuses us of plotting against it and demands a new government and Soviet troops on our soil.
4. **Soviet ultimatum** [event-baltic_est]: Moscow accuses us of plotting against it and demands a new government and Soviet troops on our soil.

## Sheet M-05 (`sheet-m-05.png`, scene sheet rules)

1. **Soviet ultimatum** [event-baltic_lva]: Moscow accuses us of plotting against it and demands a new government and Soviet troops on our soil.
2. **Bessarabia and Bukovina** [event-bessarabia]: The Soviet Union demands Bessarabia and northern Bukovina within days.
3. **Judgement in Vienna** [event-vienna_award]: Germany and Italy have ruled that the north-west of our country must go to Hungary.
4. **The plan for the East** [event-barbarossa]: The general staff has finished its plan for the invasion of the Soviet Union.

## Sheet M-06 (`sheet-m-06.png`, scene sheet rules)

1. **The fleet is in position** [event-pearl_harbor]: The United States has cut off our oil.
2. **Japan has struck** [event-germany_usa]: Japan is at war with the United States, which already arms our enemies.
3. **Snow in Tokyo, blood in the ministries** [event-february_26]: Before dawn, junior officers led some fourteen hundred soldiers out of their barracks and shot down ministers in their homes.
4. **The Popular Front takes office** [event-popular_front]: The left has won the election, and two million workers are on strike in the factories they occupy, waiting to see what the new government will give them.

## Sheet M-07 (`sheet-m-07.png`, scene sheet rules)

1. **The Straits are ours again** [event-montreux]: The powers have met at Montreux and offer to hand the Bosporus and the Dardanelles back to Turkish guns, with rules on whose warships may pass in war.
2. **The Army of Africa crosses** [event-army_of_africa]: German and Italian transport aircraft are flying our Legionnaires and Moroccan Regulars across the Strait.
3. **The people in arms** [event-militia_columns]: The officers have gone over to the rising, so the unions and parties have armed their members and sent them out in columns.
4. **A plea from the Spanish generals** [event-spain_aid_deu]: The army in Spanish Morocco has risen, but its best troops are stuck across the water.

## Sheet M-08 (`sheet-m-08.png`, scene sheet rules)

1. **Rome and the Spanish rising** [event-spain_aid_ita]: The Spanish rebels promise a friendly Mediterranean if they win.
2. **The Spanish Republic asks for arms** [event-spain_aid_sun]: The Republic is fighting for its life and the western democracies will not sell it a rifle.
3. **The war in Spain** [event-non_intervention]: Spain is tearing itself apart and Germany, Italy and the Soviet Union are all taking sides.
4. **Volunteers from every country** [event-international_brigades]: Workers, students and old soldiers from fifty countries are crossing the Pyrenees to fight for the Republic.

## Sheet M-09 (`sheet-m-09.png`, scene sheet rules)

1. **The gold of the Bank of Spain** [event-spanish_gold]: Madrid may fall within weeks.
2. **The rebels at the gates of Madrid** [event-no_pasaran]: Four columns are closing on the capital and a fifth, the rebels boast, is already inside it.
3. **One party, one leader** [event-franco_unity]: Monarchists, fascists and Catholic conservatives fight on our side but squabble behind the lines.
4. **A treaty with Britain** [event-egypt_treaty]: London offers to withdraw its troops from our cities and keep them only along the canal, in return for an alliance.

## Sheet M-10 (`sheet-m-10.png`, scene sheet rules)

1. **The Fourth of August** [event-metaxas]: Strikes paralyse Salonika and the general named prime minister by the king says only emergency rule can stop a communist revolution.
2. **An axis through Rome and Berlin** [event-rome_berlin]: Germany alone stood by us over Ethiopia.
3. **A pact against communism** [event-anti_comintern]: Berlin proposes that we agree to work together against the Communist International, with a secret promise not to help the Soviet Union if either of us is at war with it.
4. **Belgium alone** [event-belgian_neutrality]: The king tells his ministers that our alliance with France could drag us into a war that is not ours.

## Sheet M-11 (`sheet-m-11.png`, scene sheet rules)

1. **Ready for war in four years** [event-four_year_plan]: Our leader has written a memorandum: the army must be ready for action in four years and the economy fit for war.
2. **The franc under pressure** [event-fra_devaluation]: Gold is leaving the country by the trainload.
3. **The Generalissimo held at Xi'an** [event-xian_incident]: Our own generals in the north-west have arrested the Generalissimo and will free him only if he stops fighting the communists and turns every gun against Japan.
4. **The king gives up his throne** [event-abdication]: The king will marry a twice-divorced American or give up the crown.

## Sheet M-12 (`sheet-m-12.png`, scene sheet rules)

1. **A new constitution** [event-stalin_constitution]: The Congress of Soviets is to adopt a constitution promising every freedom on paper: of speech, of the press, of assembly.
2. **Treason in the high command** [event-great_purge]: The secret police have produced proof, real or not, that a marshal and seven generals plotted with Germany.
3. **An offer from Rome** [event-stojadinovic_italy]: Italy has armed the separatists who killed our king.
4. **The shock workers** [event-stakhanov]: A coal miner has cut fourteen times his quota in one shift, and the newspapers want every factory to have its own record-breaker.

## Sheet M-13 (`sheet-m-13.png`, scene sheet rules)

1. **China asks for help** [event-sino_soviet]: Japan's war on China keeps its best divisions far from our border.
2. **A speech in Chicago** [event-quarantine]: The President is to open a bridge in Chicago.
3. **A gunboat sunk on the Yangtze** [event-panay]: Japanese aircraft have sunk the gunboat Panay near Nanjing, though the flag was painted on her awnings.
4. **Farewell to Geneva** [event-italy_league]: The League punished us over Ethiopia and still will not recognise the empire.

## Sheet M-14 (`sheet-m-14.png`, scene sheet rules)

1. **Trading space for time** [event-chinese_capital]: Shanghai is lost and the capital will be next.
2. **Oil at Dammam** [event-saudi_oil]: After years of dry holes the American drillers have struck oil in commercial quantities at well number seven.
3. **The oil belongs to Mexico** [event-mexican_oil]: The foreign oil companies refuse to obey the Supreme Court's ruling on their workers' wages.
4. **A programme at Győr** [event-gyor_programme]: The prime minister announces in Győr a five-year plan to rebuild the army the peace treaty took from us, paid for by a levy on wealth.

## Sheet M-15 (`sheet-m-15.png`, scene sheet rules)

1. **An ultimatum from Warsaw** [event-polish_ultimatum]: Poland demands that we open diplomatic relations within forty-eight hours: in effect, that we give up our claim to Vilnius.
2. **Keeping Italy apart from Germany** [event-easter_agreement]: Rome offers to pull its volunteers out of Spain in time and to respect the balance in the Mediterranean, if we recognise its empire in Ethiopia.
3. **A hill above Lake Khasan** [event-khasan]: Soviet border guards have dug in on a hill the Korea Army says is ours.
4. **A paper from Munich** [event-peace_for_our_time]: The Prime Minister has returned from Munich waving a paper signed by the German leader: the two peoples will never go to war again.

## Sheet M-16 (`sheet-m-16.png`, scene sheet rules)

1. **A declaration with Germany** [event-franco_german]: After Munich, Berlin offers a joint declaration: the border between us is final, and both will consult if problems arise.
2. **Arbitration at Vienna** [event-first_vienna_award]: Germany and Italy have arbitrated our border with Hungary without us.
3. **The death of the founder** [event-ataturk]: The man who made the republic has died in Dolmabahçe Palace.
4. **The king takes power** [event-carol_dictatorship]: The Iron Guard is growing and the elections have produced no majority.

## Sheet M-17 (`sheet-m-17.png`, scene sheet rules)

1. **Hungary asks for Ruthenia** [event-ruthenia]: With Bohemia ours, Hungary asks for the far eastern tip of the old republic, which joins it to Poland.
2. **The Pact of Steel** [event-pact_of_steel]: Germany proposes a full military alliance: each will stand by the other in war, whoever starts it.
3. **The river at Nomonhan** [event-nomonhan]: Mongolian horsemen are grazing across the Khalkha river, which our army says is the border.
4. **The Hatay question** [event-hatay]: Turkey wants the district of Alexandretta, with its Turkish-speaking towns.

## Sheet M-18 (`sheet-m-18.png`, scene sheet rules)

1. **The Emergency** [event-ireland_neutral]: Britain is going to war.
2. **Neutral or at war?** [event-south_africa_war]: The prime minister wants South Africa to stay out of Britain's war.
3. **Canada decides for itself** [event-canada_war]: This time Britain's declaration does not bind us: our own parliament must vote.
4. **A melancholy duty** [event-australia_war]: The prime minister tells the nation by wireless that Britain has declared war and that, as a result, Australia is also at war.

## Sheet M-19 (`sheet-m-19.png`, scene sheet rules)

1. **Where she stands, we stand** [event-new_zealand_war]: The government in Wellington backs Britain without reserve: where she goes, we go.
2. **War declared without asking** [event-india_war]: The Viceroy has announced that India is at war, without a word to its elected leaders.
3. **Iron ore for Germany** [event-swedish_ore]: German steel depends on our ore from Kiruna.
4. **Peace at a price** [event-moscow_peace]: The line has held for three months, but the army is exhausted and help from the West will come too late.

## Sheet M-20 (`sheet-m-20.png`, scene sheet rules)

1. **The way to the ore** [event-norway]: Britain is mining Norwegian waters to stop our ore ships.
2. **Around the forts** [event-low_countries]: The French forts cannot be taken head-on.
3. **The little ships** [event-little_ships]: The army is trapped on the beaches around Dunkirk.
4. **Into the mountains** [event-swiss_redoubt]: Germany and Italy surround us.

## Sheet M-21 (`sheet-m-21.png`, scene sheet rules)

1. **The road to China** [event-burma_road]: Japan demands that we close the road from Burma by which China gets its arms, or face war in Asia while we fight alone in Europe.
2. **Destroyers for bases** [event-destroyers_bases]: Britain is losing ships faster than it can build them.
3. **Selective service** [event-us_draft]: France has fallen.
4. **Three powers** [event-tripartite]: Berlin and Rome propose a pact: Japan leads in Asia, they lead in Europe, and all three stand together if America joins the war against any of them.

## Sheet M-22 (`sheet-m-22.png`, scene sheet rules)

1. **The back door to China** [event-indochina_bases]: Arms reach China by railway from Haiphong.
2. **The lost provinces** [event-franco_thai]: France took the lands across the Mekong from us forty years ago.
3. **A meeting at the border** [event-hendaye]: The German leader is coming by train to Hendaye to ask us to enter the war and take Gibraltar.
4. **Southern Dobruja** [event-dobruja]: Bulgaria asks for the land it lost to us in 1913, and Berlin backs the claim.

## Sheet M-23 (`sheet-m-23.png`, scene sheet rules)

1. **An ultimatum at three in the morning** [event-greek_no]: The Italian minister has woken our prime minister to demand that Italian troops be let into Greece to occupy strategic points.
2. **A hundred regiments** [event-hundred_regiments]: The communist Eighth Route Army proposes to attack every railway, bridge and blockhouse across the north at once.
3. **The arsenal of democracy** [event-lend_lease_act]: Britain has run out of money to pay for American arms.
4. **German troops at the Danube** [event-bulgaria_axis]: German divisions stand on the Romanian bank waiting to cross to Greece.

## Sheet M-24 (`sheet-m-24.png`, scene sheet rules)

1. **Better war than the pact** [event-yugoslav_coup]: The regent signed the pact with Germany two days ago.
2. **A coup in Belgrade** [event-punish_belgrade]: Belgrade has torn up the pact.
3. **Four colonels** [event-iraq_coup]: Four colonels have put Rashid Ali back in power.
4. **The bases in Iraq** [event-anglo_iraqi]: Iraqi guns surround our air base at Habbaniya.

## Sheet M-25 (`sheet-m-25.png`, scene sheet rules)

1. **Neutrality with Moscow** [event-japan_soviet]: Our foreign minister has stopped in Moscow on his way home from Berlin.
2. **Friendship with Germany** [event-turkish_german]: German armies stand in Bulgaria and Greece, at our border.
3. **Soldiers, cross the Prut** [event-romania_east]: Germany has attacked the Soviet Union.
4. **Bombs on Kassa** [event-hungary_east]: Unknown aircraft have bombed Kassa.

## Sheet M-26 (`sheet-m-26.png`, scene sheet rules)

1. **The war continues** [event-finland_continuation]: Soviet bombers have struck our cities after Germany's attack.
2. **Volunteers against communism** [event-blue_division]: The Soviet Union, which armed the Republic, is now at war with Germany.
3. **A road to Russia** [event-iran_invasion]: Iran has hundreds of German technicians and the shortest overland route to the Soviet Union.
4. **Into northern Iran** [event-iran_north]: The British are moving on the oil fields from the south.

## Sheet M-27 (`sheet-m-27.png`, scene sheet rules)

1. **Japan moves south** [event-oil_embargo]: Japanese troops have marched into southern Indochina.
2. **A meeting at sea** [event-atlantic_charter]: The Prime Minister and the President have met on warships in a bay off Newfoundland.
3. **We look to America** [event-australia_america]: Japan is racing south.
4. **Tankers sunk** [event-mexico_war]: German submarines have sunk two of our tankers in the Gulf.

## Sheet M-28 (`sheet-m-28.png`, scene sheet rules)

1. **Ships sunk off our coast** [event-brazil_war]: Five ships full of passengers have been sunk off Bahia in a week.
2. **Quit India** [event-quit_india]: Congress has called on the British to quit India now, and on Indians to do or die.
3. **The conscription crisis** [event-canada_conscription]: The army in Europe is short of infantry.
4. **A seat at the peace** [event-turkey_declares]: Only countries at war with Germany by the first of March will be invited to found the new United Nations.

## Sheet M-29 (`sheet-m-29.png`, scene sheet rules)

1. **Last to join** [event-argentina_declares]: Argentina has stayed neutral for five years.
2. **A new king: Edward VIII** [event-edward_viii]: King George V is dead.
3. **The abdication** [event-george_vi]: Edward VIII has given up the throne to marry a twice-divorced American.
4. **Chamberlain takes office** [event-chamberlain]: Baldwin retires after the coronation.

## Sheet M-30 (`sheet-m-30.png`, scene sheet rules)

1. **Churchill becomes Prime Minister** [event-churchill]: With the war going badly, Chamberlain has lost the House.
2. **The Popular Front government** [event-blum]: The Popular Front has won the election.
3. **Chautemps replaces Blum** [event-chautemps]: The Senate has brought down Blum.
4. **Daladier takes the helm** [event-daladier]: Another cabinet falls.

## Sheet M-31 (`sheet-m-31.png`, scene sheet rules)

1. **Reynaud succeeds Daladier** [event-reynaud]: The government has fallen over the war's slow start.
2. **Hirota forms a cabinet** [event-jpn_hirota]: After the February coup attempt, the Okada cabinet has resigned.
3. **Hayashi's short cabinet** [event-jpn_hayashi]: The army-backed Hayashi cabinet replaces Hirota's after a fight over the Diet.
4. **Prince Konoe takes office** [event-jpn_konoe]: The young, popular Prince Fumimaro Konoe becomes Prime Minister, hoping to calm the army and the parties alike.

## Sheet M-32 (`sheet-m-32.png`, scene sheet rules)

1. **Hiranuma takes office** [event-jpn_hiranuma]: Konoe resigns, tired of the army's wars.
2. **General Abe takes office** [event-jpn_abe]: Hiranuma resigns after the German-Soviet pact surprised Tokyo.
3. **Admiral Yonai takes office** [event-jpn_yonai]: The navy's Admiral Yonai becomes Prime Minister and tries to keep Japan out of a German alliance.
4. **Konoe returns** [event-jpn_konoe_again]: The army has brought down Yonai.

## Sheet M-33 (`sheet-m-33.png`, scene sheet rules)

1. **General Tōjō takes office** [event-jpn_tojo]: Konoe could not find a way out of the deadlock with America.
2. **Roosevelt is dead** [event-usa_truman]: President Roosevelt has died at Warm Springs.
3. **A government of generals** [event-csk_syrovy]: Under German pressure, Hodža's government has fallen.
4. **Call-up of the reserves** [event-deu_reserves_called]: With the war against France under way, Germany weighs calling up another million reserve soldiers from home.


## Sheet M-34 (`sheet-m-34.png`, scene sheet rules)

1. **The phoney war** [event-fra_phoney_war]: France is at war with Germany but the front is quiet; soldiers wait behind their forts while the government decides whether to sit tight or rearm.


---

# Set N: Screen banners, game-over and loading pictures

Scene sheet rules. Banners: ask for wide strips (3:1) if possible, otherwise 16:9 and Claude crops.

## Sheet N-01 (`sheet-n-01.png`, scene sheet rules)

1. **Screen header banner: government** [banner-government]
2. **Screen header banner: research** [banner-research]
3. **Screen header banner: diplomacy** [banner-diplomacy]
4. **Screen header banner: trade** [banner-trade]

## Sheet N-02 (`sheet-n-02.png`, scene sheet rules)

1. **Screen header banner: construction** [banner-construction]
2. **Screen header banner: production** [banner-production]
3. **Screen header banner: recruit** [banner-recruit]
4. **Screen header banner: high command** [banner-high-command]

## Sheet N-03 (`sheet-n-03.png`, scene sheet rules)

1. **Screen header banner: agenda** [banner-agenda]
2. **Screen header banner: navy** [banner-navy]
3. **Screen header banner: air** [banner-air]
4. **Screen header banner: intelligence** [banner-intelligence]

## Sheet N-04 (`sheet-n-04.png`, scene sheet rules)

1. **Screen header banner: decisions** [banner-decisions]
2. **Screen header banner: war room** [banner-war-room]
3. **Screen header banner: ledger** [banner-ledger]
4. **Screen header banner: charts** [banner-charts]

## Sheet N-05 (`sheet-n-05.png`, scene sheet rules)

1. **Screen header banner: encyclopaedia** [banner-encyclopaedia]
2. **Screen header banner: settings** [banner-settings]
3. **Screen header banner: saves** [banner-saves]
4. **Game-over picture: victory** [end-victory]

## Sheet N-06 (`sheet-n-06.png`, scene sheet rules)

1. **Game-over picture: defeat** [end-defeat]
2. **Game-over picture: draw** [end-draw]
3. **Game-over picture: peace conference** [end-peace-conference]
4. **Game-over picture: capital falls** [end-capital-falls]

## Sheet N-07 (`sheet-n-07.png`, scene sheet rules)

1. **Game-over picture: the long game ends in 2100** [end-the-long-game-ends-in-2100]
2. **Loading and start picture: Germany 1936** [loading-germany-1936]
3. **Loading and start picture: United Kingdom 1936** [loading-united-kingdom-1936]
4. **Loading and start picture: France 1936** [loading-france-1936]

## Sheet N-08 (`sheet-n-08.png`, scene sheet rules)

1. **Loading and start picture: Soviet Union 1936** [loading-soviet-union-1936]
2. **Loading and start picture: United States 1936** [loading-united-states-1936]
3. **Loading and start picture: Italy 1936** [loading-italy-1936]
4. **Loading and start picture: Japan 1936** [loading-japan-1936]

## Sheet N-09 (`sheet-n-09.png`, scene sheet rules)

1. **Loading and start picture: the 1939 start** [loading-the-1939-start]
2. **Loading and start picture: the 1941 start** [loading-the-1941-start]
3. **Loading and start picture: multiplayer lobby** [loading-multiplayer-lobby]


---

# Set P: More made-up portraits

The game has only 12 stand-in faces for people without a photo, so many leaders and generals share one. Portrait sheet rules; vary age, face, hair and uniform in every cell.

## Sheet P-01 (`sheet-p-01.png`, portrait sheet rules)

1. **politician no. 5** [politician-5]
2. **politician no. 6** [politician-6]
3. **politician no. 7** [politician-7]
4. **politician no. 8** [politician-8]
5. **politician no. 9** [politician-9]
6. **politician no. 10** [politician-10]
7. **politician no. 11** [politician-11]
8. **politician no. 12** [politician-12]

## Sheet P-02 (`sheet-p-02.png`, portrait sheet rules)

1. **politician no. 13** [politician-13]
2. **politician no. 14** [politician-14]
3. **politician no. 15** [politician-15]
4. **politician no. 16** [politician-16]
5. **general no. 5** [general-5]
6. **general no. 6** [general-6]
7. **general no. 7** [general-7]
8. **general no. 8** [general-8]

## Sheet P-03 (`sheet-p-03.png`, portrait sheet rules)

1. **general no. 9** [general-9]
2. **general no. 10** [general-10]
3. **general no. 11** [general-11]
4. **general no. 12** [general-12]
5. **general no. 13** [general-13]
6. **general no. 14** [general-14]
7. **general no. 15** [general-15]
8. **general no. 16** [general-16]

## Sheet P-04 (`sheet-p-04.png`, portrait sheet rules)

1. **admiral no. 3** [admiral-3]
2. **admiral no. 4** [admiral-4]
3. **admiral no. 5** [admiral-5]
4. **admiral no. 6** [admiral-6]
5. **admiral no. 7** [admiral-7]
6. **admiral no. 8** [admiral-8]
7. **air-commander no. 3** [air-3]
8. **air-commander no. 4** [air-4]

## Sheet P-05 (`sheet-p-05.png`, portrait sheet rules)

1. **air-commander no. 5** [air-5]
2. **air-commander no. 6** [air-6]
3. **air-commander no. 7** [air-7]
4. **air-commander no. 8** [air-8]


---

# Totals

| Set | Pictures | Sheets |
|---|---|---|
| H Technology icons | 171 | 11 |
| I Agenda goal badges | 339 | 22 |
| J Condition badges | 140 | 9 |
| K Decision icons | 38 | 3 |
| L Interface odds and ends | 88 | 6 |
| M Event pictures | 133 | 34 |
| N Banners, game-over, loading | 35 | 9 |
| P Stand-in portraits | 36 | 5 |
| **All** | **980** | **99** |

**If you want it cheaper still**, do the sets in this order: L, K, J (small, used everywhere), then H (techs), M (events), I (goals), then N and P. Every set works alone; the game keeps the pictures it has now for anything missing.
