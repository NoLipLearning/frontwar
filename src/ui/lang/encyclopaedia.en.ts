/**
 * The encyclopaedia: a short page on every idea in the game, in plain words, linked from the
 * screens and found by the search box. Each page has a title, a body (paragraphs split by a blank
 * line) and the pages it leads on to. Also the opening briefings: for each country with its own
 * Agenda tree, its situation at the start and three sensible first moves.
 *
 * Original text written for FrontWar. Keep each page short: what it is, what decides it, what
 * the player can do about it.
 */

export interface Entry {
  title: string;
  body: string;
  see: string[];
}

export const ENCYCLOPAEDIA: Record<string, Entry> = {
  basics: {
    title: 'How the game runs',
    body: 'Time runs hour by hour while the clock is going. Press Space to pause and resume, 1 to 5 to pick a speed. Paused, you can still give every order.\n\nEverything you do is an order to your country: build, research, move an army, declare war. The computer plays every country nobody else plays, by the same rules.\n\nHow to win: hold 60% of the world (the worth of your land and industry, puppets included) and you win at once. Otherwise the largest country on the last day of the game leads, and you can play on. The War & peace screen shows the standings.',
    see: ['industry', 'armies', 'mandate', 'saves'],
  },
  mandate: {
    title: 'Mandate',
    body: 'Mandate is the political standing of your government. It builds up every day, faster with a stable government and the right advisors, and you spend it on laws, advisors, war goals and decisions.\n\nAgenda goals and Conditions can add to or take from the daily gain. Hover the Mandate figure to see every cause.',
    see: ['politics', 'agendas', 'conditions'],
  },
  industry: {
    title: 'Workshops, Arsenals and Shipyards',
    body: 'Workshops are civilian factories: they build everything that is built (new factories, roads, forts) and keep the country running. Arsenals are military factories: they make equipment on production lines. Shipyards build warships and convoys, up to three ships at once.\n\nEach state has room for a set number of factories. Bombing puts some out of work for a while.',
    see: ['construction', 'production', 'resources'],
  },
  construction: {
    title: 'Building',
    body: 'Pick a state and a building. Workshops are shared out over the queue from the top, at most twelve on any one project, so the order of the queue matters. Better roads and rail in a state make building there faster.\n\nWith no room left for new factories, a Workshop can be converted into an Arsenal, or an Arsenal back into a Workshop. It takes no building slot, costs less than a new Arsenal, and the factory works as before until the change is done. A country on a war economy converts more cheaply than one at peace.',
    see: ['industry', 'infrastructure'],
  },
  production: {
    title: 'Production lines',
    body: 'Each production line turns the work of its Arsenals into one kind of equipment. A line gets better at its work the longer it runs, so switching a line to something else costs its efficiency.\n\nFinished equipment goes into the stockpile, where new and damaged formations draw it.',
    see: ['industry', 'formations', 'resources'],
  },
  resources: {
    title: 'Raw materials',
    body: 'Coal, steel, oil, aluminium, chromium, rubber and tungsten come from the states that yield them, from the real figures of 1936. Every factory needs coal and steel; tanks, lorries, aircraft and ships burn oil. The rest go into certain equipment only: aircraft need aluminium and rubber, lorries rubber, tanks chromium, rubber and tungsten, guns tungsten, and warships chromium. A country short of what its industry needs makes less. Refineries make synthetic oil and a little rubber.\n\nWhat you lack you can buy from other countries for Workshops, or take.',
    see: ['trade', 'industry'],
  },
  trade: {
    title: 'Trade',
    body: 'A country with raw materials to spare can sell them; the buyer pays by lending Workshops to the seller. Trade stops with countries at war with you, and goods from overseas need convoys.',
    see: ['resources', 'convoys'],
  },
  infrastructure: {
    title: 'Roads and rail',
    body: 'Infrastructure, level 0 to 5 in each state, decides how much supply can reach formations there and how fast building goes. It can be built up like any building.',
    see: ['supply', 'construction'],
  },
  manpower: {
    title: 'People and manpower',
    body: 'Every state has its real 1936 population, which grows or shrinks each year by its own birth and death rates. Manpower is the share of your people you can call up, set by your conscription law. People in land you have annexed serve at a tenth of the rate.',
    see: ['formations', 'politics'],
  },
  formations: {
    title: 'Formations',
    body: 'A formation is a division. Its design (battalions and support companies) decides its attack, defence, width, speed and needs. Training a formation takes men and equipment; it stays short of strength until both arrive.\n\nYou can draw your own designs, and link formations on the map to a new design to refit them.',
    see: ['armies', 'combat', 'production'],
  },
  armies: {
    title: 'Armies and Operations',
    body: 'Group formations into armies under a general. Give an army an Operation: a front against an enemy, a defensive line, and an offensive arrow towards a target, broad or as a spearhead. The army then gives its formations their orders every few hours.\n\nPlanning builds up while an army waits on its front and is spent when the offensive runs.',
    see: ['generals', 'combat', 'supply'],
  },
  generals: {
    title: 'Generals and the high command',
    body: 'Generals gain skill from hours of battle. Skill adds to planning and to attack and defence. A field marshal leads an army twice the size, and fights better. Army orders, paid with command power, push an army for a while.',
    see: ['armies'],
  },
  combat: {
    title: 'Battles',
    body: 'A battle starts when a formation moves into a province held by an enemy. Each side fights with as many formations as the ground has width for; the rest wait in reserve. Terrain, rivers, weather, forts, supply, planning, air support and broken codes all change the outcome.\n\nA side loses organisation every hour. Defenders with none left fall back; attackers with none left stop.',
    see: ['terrain', 'weather', 'supply', 'air', 'armour'],
  },
  armour: {
    title: 'Tanks, soft and hard attack',
    body: 'Every battalion has a soft attack, its fire against men, and a hard attack, its fire against armour. How armoured a formation is (its hardness) decides which one counts: against infantry soft attack does the work, against tanks only hard attack bites. Infantry with no anti-tank guns fights an armoured division with about a fifth less strength, and armour it cannot pierce also cuts the tanks\' losses.\n\nLight tanks are fast and cheap but have little hard attack. Medium tanks hit men and armour alike. Heavy tanks are slow and costly but the hardest of all. Tank destroyers are all hard attack; self-propelled guns are artillery that keeps up with the tanks. Medium and heavy tanks, tank destroyers and self-propelled guns each need their research first.\n\nA city is hard to take: the streets are narrow and favour the defender. Tanks lose even more of their attack there than foot soldiers do, and engineers fight better. Bring engineers and guns, and attack from two sides at once.\n\nSupport companies add more: anti-aircraft guns cut the enemy\'s air support, signals dig in and recover faster, maintenance takes more of a beaten enemy\'s equipment, and a field hospital saves men. Whichever side wins a fight takes a share of the equipment the loser leaves behind.',
    see: ['formations', 'combat', 'research'],
  },
  terrain: {
    title: 'Terrain and rivers',
    body: 'Hills, mountains, forests, marshes and cities favour the defender and narrow the front. Attacking across a river costs the attacker, a great river most of all. Every kind of formation has its own good and bad ground.',
    see: ['combat', 'weather'],
  },
  weather: {
    title: 'Seasons',
    body: 'Mud in spring and autumn and snow in winter slow marching and weaken attacks. When they come depends on the month and how far north the ground lies.',
    see: ['terrain', 'combat'],
  },
  supply: {
    title: 'Supply',
    body: 'Formations need supply. Each state can feed so many, set by its roads and rail, and less on foreign ground. The state must be joined to your capital overland, or by sea between ports with convoys. Formations cut off from the capital are in a pocket and get nothing, unless transport aircraft fly supplies in. A foothold on a coast is fed over the beach.\n\nThe Supply map shows it, and the Supply tab of High command lists it state by state.',
    see: ['infrastructure', 'convoys', 'combat'],
  },
  navy: {
    title: 'Fleets',
    body: 'Fleets are counts of ships by class. They sail between sea zones, fight sea battles where enemies meet, guard convoy routes and raid the enemy\'s. Damaged ships repair in port. Split a fleet to send its submarines raiding on their own, and join fleets that lie in the same place.',
    see: ['naval-missions', 'admirals', 'mines', 'convoys', 'landings'],
  },
  'naval-missions': {
    title: 'Naval missions',
    body: 'Give a fleet a mission over up to six sea zones and it carries it out by itself each day. A patrol sails through its area and spots enemy fleets. A strike force waits in port and sails out at enemies spotted in its area that it can beat. Raiders go where enemy convoys pass and sink more of them; escorts go where yours pass and fend off more raiders. Mine-layers sow mines and sweepers clear them. Invasion support waits in port and guards the beach when your troops land by sea. A fleet on a mission that meets an enemy twice its strength runs for port and rests ten days.\n\nSubmarines alone are hard to find in battle; sonar, radar, escorts and patrols find them.',
    see: ['navy', 'admirals', 'mines', 'convoys'],
  },
  admirals: {
    title: 'Admirals',
    body: 'Real admirals of 1936 can be appointed to lead fleets. Each star of skill above the first adds attack, takes off damage and helps raiding and escort. Admirals gain skill with days at war at sea and earn traits from the work their fleets do: battle, raiding, escort, mines or patrol.',
    see: ['navy', 'naval-missions'],
  },
  mines: {
    title: 'Mines',
    body: 'Destroyers, light cruisers and submarines on a mine-laying mission sow mines in a sea zone, up to a thousand of each country\'s in any one zone. Enemy ships at sea there are damaged every day and enemy convoys on routes through it are sunk. Destroyers and light cruisers sweep them. Mines slowly drift away.',
    see: ['naval-missions', 'convoys'],
  },
  convoys: {
    title: 'Convoys',
    body: 'Merchant convoys carry supply and trade across the sea. Enemy ships at sea along a route sink them; your own escorts there fend off some of the raiding.',
    see: ['navy', 'supply', 'trade'],
  },
  landings: {
    title: 'Landings from the sea',
    body: 'Formations at a port can prepare a landing on a coast. They arrive disorganised, more so against coastal forts.\n\nAn army goes ashore on open beaches where it can. Where every beach is guarded it has to storm one: a battle fought from the boats, at half strength and less against coastal forts. Marines suffer far less. Warships offshore, aircraft overhead and good odds decide it. If the defenders break, the army is ashore; if your formations break first, they lose men getting off the beach and are back in port. The army\'s panel shows what is waiting on the beach and the odds.',
    see: ['navy', 'armies'],
  },
  air: {
    title: 'Air wings',
    body: 'Air wings fly from an airfield over states within range: to win the sky, to support land battles, or to bomb industry. Fighters shoot down enemy aircraft; heavy fighters trade punch for range, and jet fighters (from 1945) hit hardest but fly short distances. Anti-aircraft guns help the defender, and radar both strengthens the aircraft of the owning country over it and gives its interceptors warning of raids. Moving a wing to another airfield takes days, and it can fly no mission until it lands.\n\nNaval bombers strike ships at sea and in port, much harder than ordinary bombers. Transport aircraft fly an air supply mission: they carry supplies to your own formations in a state, which is how a pocket or a beachhead is kept alive. Wings gain experience from flying missions in wartime (green, regular, seasoned, veteran, elite) and may produce aces; new aircraft bring green crews and wear experience down.',
    see: ['combat', 'industry'],
  },
  intelligence: {
    title: 'Intelligence',
    body: 'What you see of foreign forces depends on your intelligence: your bureau, counter-intelligence on their side, shared borders and broken codes. With little known, figures show as ranges or question marks.',
    see: ['ledger'],
  },
  ledger: {
    title: 'The ledger',
    body: 'The ledger puts every country side by side in one table you can sort. Foreign figures pass through your intelligence.',
    see: ['intelligence'],
  },
  research: {
    title: 'Research',
    body: 'Research slots depend on the size of your industry. Technologies give new equipment generations, better industry and doctrines. Researching ahead of a technology\'s historical year is slower; catching up on one others already have is faster.',
    see: ['production'],
  },
  politics: {
    title: 'Government, stability and war support',
    body: 'Each country has a government of an ideology, laws and advisors. High stability brings more Mandate and low stability costs it, and a country that loses its hold can break into civil war; war support decides which laws and wars the people will accept.',
    see: ['mandate', 'alarm', 'civilwar'],
  },
  alarm: {
    title: 'Alarm',
    body: 'Alarm is how tense the world is. Aggression raises it. Democracies can do little while Alarm is low; as it rises, more of them may guarantee, arm and go to war.',
    see: ['politics', 'wargoals'],
  },
  wargoals: {
    title: 'War goals and declaring war',
    body: 'To declare war you first justify a war goal against a country, which takes time and Mandate and raises Alarm. Declaring war brings in those bound to either side, and calls the others to arms; they may refuse.',
    see: ['factions', 'peace'],
  },
  factions: {
    title: 'Factions and guarantees',
    body: 'A faction is an alliance under a leader: its members are called to each other\'s wars, and refusing costs them Mandate. A guarantee promises to defend a country if it is attacked.',
    see: ['wargoals'],
  },
  agendas: {
    title: 'Agendas',
    body: 'An Agenda is a tree of national goals. Pick a goal; it completes after some days and gives its reward: Mandate, buildings, Conditions, claims or changes of course. Some goals shut others off.',
    see: ['conditions', 'mandate'],
  },
  conditions: {
    title: 'Conditions',
    body: 'Conditions are traits of a country, good or bad, from Agendas, events and decisions, some lasting and some for a time: more factory output, less stability, a stronger defence. Hover them to see what each does.',
    see: ['agendas'],
  },
  events: {
    title: 'Events and decisions',
    body: 'Historical events put a choice in front of a country when their moment comes. Decisions are actions you can take when their conditions are met.',
    see: ['agendas'],
  },
  peace: {
    title: 'Surrender and peace',
    body: 'A country surrenders when enemies hold enough of what it is worth. At the peace conference, winners spend points on demands: take states, annex, set up a puppet or liberate a country. The most points go first.',
    see: ['occupation', 'wargoals'],
  },
  occupation: {
    title: 'Occupation and resistance',
    body: 'Land you hold but do not own works for you as compliance grows; resistance works against you and needs garrisons. Your occupation law sets how hard you rule: harsher laws take more and stir more resistance. Resistance heads for a level set by its causes, which the War & peace tab lists state by state: the law, a garrison short of men, your formations standing there, and whether their own country still fights. Above a third it turns to sabotage, which stops factories and kills garrison men; near the top the people rise and free a province. Land you take at a peace stays unsettled, and yields little, until its people fully comply. With enough compliance in a country you are still fighting you can set up a collaboration government there in the War room (High command): less resistance, a smaller garrison, and a cheap puppet at the peace.',
    see: ['peace'],
  },
  civilwar: {
    title: 'Civil wars',
    body: 'An unstable country where a rival ideology is strong can split in two. The rebels are a new country, always played by the computer. When one side would surrender, the country is made whole under the winner.',
    see: ['politics'],
  },
  saves: {
    title: 'Saving',
    body: 'Menu, Quick save (F5 or Ctrl+S) keeps the game in this browser; Menu, Saved games lists every save. Autosaves roll over, the newest three of each game kept. Save to file keeps a game outside the browser or sends it to a friend. A save made by another version or under other rules still loads, and the game says so.',
    see: ['basics'],
  },
  multiplayer: {
    title: 'Playing with friends',
    body: 'One player hosts and the others join with a room code. The game runs at the speed the host sets. Anyone may pause; whoever paused can play on, or more than half of the players can vote to.',
    see: ['saves'],
  },
  mapmodes: {
    title: 'Map modes',
    body: 'The map tools in the bottom right corner colour the map by what you need: countries, diplomacy, factions, ideology, terrain, weather, supply, roads, raw materials, industry, people, airfields, naval bases, occupation, your intelligence, states and provinces. Press M for the next map. Every map has a legend that names its colours in words.',
    see: ['supply', 'intelligence'],
  },
};

export const BRIEFINGS: Record<string, { situation: string; moves: [string, string, string] }> = {
  DEU: {
    situation: 'Germany has a large industry short of oil and rubber, an army still growing and neighbours watching. Every move east or west raises Alarm.',
    moves: ['Put Workshops on more Arsenals and synthetic fuel early; the war will be decided by output.', 'Justify war goals one at a time so Alarm rises slowly.', 'Draw fronts before war comes, so planning is full on the first day.'],
  },
  FRA: {
    situation: 'France has a strong army and a long fortified border, but a divided government and low war support.',
    moves: ['Raise stability first: little works well while it is low.', 'Keep the forts on the eastern border at full strength and add a second line behind them.', 'Stay close to Britain; a faction makes every war shorter.'],
  },
  POL: {
    situation: 'Poland sits between Germany and the Soviet Union with a modest industry and a large, under-equipped army.',
    moves: ['Build Arsenals and equip the army you have before raising more.', 'Seek a guarantee or a faction: alone, Poland cannot win a war on two fronts.', 'Draw a defensive line on rivers and woods, not on the open border.'],
  },
  SUN: {
    situation: 'The Soviet Union has room, people and raw materials, but much of its industry is still being built.',
    moves: ['Build Workshops for the first years; they pay back many times over.', 'Keep a reserve of formations in the west and the far east.', 'Research industry and tanks early; numbers alone are not enough.'],
  },
  GBR: {
    situation: 'The United Kingdom rules the seas and an empire, but its army is small and its people want peace.',
    moves: ['Keep the fleet strong and the convoy routes guarded: everything comes by sea.', 'Build up fighters and radar before the bombers come.', 'Raise war support before you need it; Alarm helps.'],
  },
  USA: {
    situation: 'The United States has the world\'s biggest industry and almost no army, behind two oceans.',
    moves: ['Build Arsenals early: the Workshops to do it are there.', 'Build a navy and convoys: any war you fight is overseas.', 'Sell and lend to friends long before you fight.'],
  },
  JPN: {
    situation: 'Japan has a strong navy and an army on the mainland facing China, but little oil and steel of its own.',
    moves: ['Secure oil: without it the fleet and the air force stop.', 'If war with China comes, keep it from swallowing the whole army.', 'Guard the convoy routes home; an island fights only as long as ships arrive.'],
  },
  CHN: {
    situation: 'China is vast and poor, divided between rival governments, with Japan at its northern border.',
    moves: ['Hold the interior with lines on rivers and hills; trade space for time.', 'Build Workshops where the enemy cannot reach.', 'Look for friends abroad who can send arms.'],
  },
  ITA: {
    situation: 'Italy starts the game at war with Ethiopia. It has ambitions around the Mediterranean, a sizeable navy and a thin industry.',
    moves: ['Finish the war in Ethiopia: form an army, let it face Ethiopia and start an offensive. It sails to Eritrea or Somalia on its own.', 'Build industry before the next adventure; a long war will be fought with what you make.', 'Choose your friends early: Italy is strongest in a faction.'],
  },
  ESP: {
    situation: 'Spain is a divided republic on the edge of civil war, with old mines and little modern industry.',
    moves: ['Prepare for the rising: in July 1936 the army splits the country in two.', 'Win the civil war first; foreign help comes at a price.', 'After the war, rebuild before you choose a side abroad.'],
  },
  ESP_R: {
    situation: 'The Nationalists are the generals who rose against the Republic, holding the north-west, the south and the army of Africa.',
    moves: ['Unite the command: many generals rose, one must lead.', 'Bring the army of Africa across the Strait quickly.', 'Win, then rebuild; a starving country should think hard before another war.'],
  },
  TUR: {
    situation: 'Turkey is a young republic guarding the Straits, poor in industry but rich in coal, chrome and hard ground.',
    moves: ['Build industry through the five-year plans.', 'Arm the Straits and fortify the eastern passes.', 'Stay neutral as long as you can; every great power wants you.'],
  },
  YUG: {
    situation: 'Yugoslavia is a kingdom of quarrelling peoples, ringed by neighbours who want its land.',
    moves: ['Settle with the Croats to make the kingdom stand together.', 'Keep the Balkan Entente and make peace with Italy.', 'Prepare to hold the mountains if the plains fall.'],
  },
  ROU: {
    situation: "Romania has Europe's biggest oilfields west of the Soviet Union and borders that every neighbour disputes.",
    moves: ['Develop the oil: it pays for everything else.', 'Decide early between the king and the Legion.', 'Find a protector before your neighbours share you out.'],
  },
  BGR: {
    situation: 'Bulgaria lost two wars and much land in 1913 and 1919, and is held to a small army by treaty.',
    moves: ['Rebuild the army once the old treaty limits fall.', 'Ask for Southern Dobruja back from Romania.', 'Choose carefully whether to join the Axis or stay out.'],
  },
  GRC: {
    situation: 'Greece is a poor country with a great merchant fleet and a long border to guard in the north.',
    moves: ['Fortify the Bulgarian border.', 'Keep the merchant fleet working for Greece.', 'Ask Britain for a guarantee before Italy moves.'],
  },
  HUN: {
    situation: 'Hungary lost two thirds of its old kingdom in 1920, and every party wants it back.',
    moves: ['Rearm openly once the treaty limits are a dead letter.', 'Press your claims one at a time: Slovakia, Ruthenia, Transylvania.', 'Join the side that will redraw the map, but watch the price.'],
  },
  CAN: {
    situation: 'Canada is a huge, thinly peopled dominion with rich mines, a small army and close ties to Britain.',
    moves: ['Build industry and dig nickel and oil.', 'Train airmen for the whole Empire.', 'Stand with Britain, or chart your own course.'],
  },
  AUS: {
    situation: 'Australia is a continent with a small population, steel works on the coast and a long way to Britain.',
    moves: ['Expand the steel works and the shadow factories.', 'Guard the coasts and the harbours.', 'Look to America if Britain cannot help.'],
  },
  NZL: {
    situation: 'New Zealand is a small farming dominion far from everyone, feeding Britain with butter and meat.',
    moves: ['Sell food to Britain on long contracts.', 'Build a few factories and coast defences.', 'Send volunteers overseas if Britain goes to war.'],
  },
  ZAF: {
    situation: 'South Africa is a mining dominion split between those who would fight for Britain and those who would not.',
    moves: ['Build the Highveld steel works.', 'Decide whether to stand with Britain or stay neutral.', 'Raise an expeditionary force for Africa if war comes.'],
  },
};
