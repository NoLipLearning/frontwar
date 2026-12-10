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
    body: 'Time runs hour by hour while the clock is going. Press Space to pause and resume, 1 to 5 to pick a speed. Paused, you can still give every order.\n\nEverything you do is an order to your country: build, research, move an army, declare war. The computer plays every country nobody else plays, by the same rules.',
    see: ['industry', 'armies', 'mandate', 'saves'],
  },
  mandate: {
    title: 'Mandate',
    body: 'Mandate is the political standing of your government. It builds up every day, faster with a stable government and the right advisors, and you spend it on laws, advisors, war goals and decisions.\n\nAgenda goals and Conditions can add to or take from the daily gain. Hover the Mandate figure to see every cause.',
    see: ['politics', 'agendas', 'conditions'],
  },
  industry: {
    title: 'Workshops, Arsenals and Shipyards',
    body: 'Workshops are civilian factories: they build everything that is built (new factories, roads, forts) and keep the country running. Arsenals are military factories: they make equipment on production lines. Shipyards build warships and convoys.\n\nEach state has room for a set number of factories. Bombing puts some out of work for a while.',
    see: ['construction', 'production', 'resources'],
  },
  construction: {
    title: 'Building',
    body: 'Pick a state and a building. Workshops are shared out over the queue from the top, at most a few on any one project, so the order of the queue matters. Better roads and rail in a state make building there faster.',
    see: ['industry', 'infrastructure'],
  },
  production: {
    title: 'Production lines',
    body: 'Each production line turns the work of its Arsenals into one kind of equipment. A line gets better at its work the longer it runs, so switching a line to something else costs its efficiency.\n\nFinished equipment goes into the stockpile, where new and damaged formations draw it.',
    see: ['industry', 'formations', 'resources'],
  },
  resources: {
    title: 'Raw materials',
    body: 'Coal, steel and oil come from the states that yield them, as real deposits of 1936. Factories need coal and steel to work at full output; tanks, lorries, aircraft and ships burn oil. A country short of what its industry needs makes less.\n\nWhat you lack you can buy from other countries for Workshops, or take.',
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
    body: 'Every state has its real 1936 population, which grows or shrinks each year by its own birth and death rates. Manpower is the share of your people you can call up, set by your conscription law. People in land you have conquered serve at a tenth of the rate.',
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
    body: 'Generals gain skill from hours of battle. Skill adds to planning and to attack and defence. Field marshals lead several armies, and army orders, paid with command power, push an army for a while.',
    see: ['armies'],
  },
  combat: {
    title: 'Battles',
    body: 'A battle starts when a formation moves into a province held by an enemy. Each side fights with as many formations as the ground has width for; the rest wait in reserve. Terrain, rivers, weather, forts, supply, planning, air support and broken codes all change the outcome.\n\nA side loses organisation every hour. Defenders with none left fall back; attackers with none left stop.',
    see: ['terrain', 'weather', 'supply', 'air'],
  },
  terrain: {
    title: 'Terrain and rivers',
    body: 'Hills, mountains, forests, marshes and cities favour the defender and narrow the front. Attacking across a river costs the attacker, a great river most of all. Every unit type has its own good and bad ground.',
    see: ['combat', 'weather'],
  },
  weather: {
    title: 'Seasons',
    body: 'Mud in spring and autumn and snow in winter slow marching and weaken attacks. When they come depends on the month and how far north the ground lies.',
    see: ['terrain', 'combat'],
  },
  supply: {
    title: 'Supply',
    body: 'Formations need supply. Each state can feed so many, set by its roads and rail, and less on foreign ground. The state must be joined to your capital overland, or by sea between ports with convoys. Formations cut off from the capital are in a pocket and get only a little.\n\nThe Supply map shows it.',
    see: ['infrastructure', 'convoys', 'combat'],
  },
  navy: {
    title: 'Fleets',
    body: 'Fleets are counts of ships by class. They sail between sea zones, fight sea battles where enemies meet, guard convoy routes and raid the enemy\'s. Damaged ships repair in port.',
    see: ['convoys', 'landings'],
  },
  convoys: {
    title: 'Convoys',
    body: 'Merchant convoys carry supply and trade across the sea. Enemy ships at sea along a route sink them; your own escorts there fend off some of the raiding.',
    see: ['navy', 'supply', 'trade'],
  },
  landings: {
    title: 'Landings from the sea',
    body: 'Formations at a port can prepare a landing on a coast. They arrive disorganised, more so against coastal forts.',
    see: ['navy', 'armies'],
  },
  air: {
    title: 'Air wings',
    body: 'Air wings fly from an airfield over states within range: to win the sky, to support land battles, or to bomb industry. Fighters shoot down enemy aircraft; anti-aircraft guns and radar help the defender.',
    see: ['combat', 'industry'],
  },
  intelligence: {
    title: 'Intelligence',
    body: 'What you see of foreign forces depends on your intelligence: your bureau, counter-intelligence on their side, shared borders and broken codes. With little known, figures show as ranges or question marks. The game itself always knows; only your view is blurred.',
    see: ['ledger'],
  },
  ledger: {
    title: 'The ledger',
    body: 'The ledger (key L) puts every country side by side in one table you can sort. Foreign figures pass through your intelligence.',
    see: ['intelligence'],
  },
  research: {
    title: 'Research',
    body: 'Research slots depend on the size of your industry. Technologies give new equipment generations, better industry and doctrines. Researching ahead of a technology\'s historical year is slower; catching up on one others already have is faster.',
    see: ['production'],
  },
  politics: {
    title: 'Government, stability and war support',
    body: 'Each country has a government of an ideology, laws and advisors. Stability keeps factories working and Mandate coming; war support decides which laws and wars the people will accept.',
    see: ['mandate', 'alarm', 'civilwar'],
  },
  alarm: {
    title: 'Alarm',
    body: 'Alarm is how tense the world is. Aggression raises it. Democracies can do little while Alarm is low; as it rises, more of them may guarantee, arm and go to war.',
    see: ['politics', 'wargoals'],
  },
  wargoals: {
    title: 'War goals and declaring war',
    body: 'To declare war you first justify a war goal against a country, which takes time and Mandate and raises Alarm. Declaring war calls in your allies and theirs.',
    see: ['factions', 'peace'],
  },
  factions: {
    title: 'Factions and guarantees',
    body: 'A faction is an alliance under a leader: its members fight together. A guarantee promises to defend a country if it is attacked.',
    see: ['wargoals'],
  },
  agendas: {
    title: 'Agendas',
    body: 'An Agenda is a tree of national goals. Pick a goal; it completes after some days and gives its reward: Mandate, buildings, Conditions, claims or changes of course. Some goals shut others off.',
    see: ['conditions', 'mandate'],
  },
  conditions: {
    title: 'Conditions',
    body: 'Conditions are lasting traits of a country, good or bad, from Agendas, events and laws: more factory output, less stability, a stronger defence. Hover them to see what each does.',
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
    body: 'Land you hold but do not own works for you as compliance grows; resistance works against you and needs garrisons. Your occupation law sets how hard you rule: harsher laws take more and stir more resistance.',
    see: ['peace'],
  },
  civilwar: {
    title: 'Civil wars',
    body: 'An unstable country where a rival ideology is strong can split in two. The rebels are a new country, always played by the computer. When one side would surrender, the country is made whole under the winner.',
    see: ['politics'],
  },
  saves: {
    title: 'Saving',
    body: 'Save (or F5) keeps the game in this browser; Load lists every save. Autosaves roll over, the newest three kept. Save to file keeps a game outside the browser or sends it to a friend. A save made by another version or under other rules still loads, and the game says so.',
    see: ['basics'],
  },
  multiplayer: {
    title: 'Playing with friends',
    body: 'One player hosts and the others join with a room code. Every machine runs the same game and only orders travel, so the game is identical for everyone. The game runs at the speed the host sets.',
    see: ['saves'],
  },
  mapmodes: {
    title: 'Map modes',
    body: 'The buttons along the top, and More maps, colour the map by what you need: countries, diplomacy, factions, ideology, terrain, supply, roads, raw materials, industry, people, airfields, naval bases, occupation and your intelligence. Press M for the next map. Every map has a legend that names its colours in words.',
    see: ['supply', 'intelligence'],
  },
};

export const BRIEFINGS: Record<string, { situation: string; moves: [string, string, string] }> = {
  DEU: {
    situation: 'Germany leaves the 1920s with a large industry short of oil and rubber, an army still growing, and neighbours watching. Every move east or west raises Alarm.',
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
    moves: ['Turn Workshops to Arsenals only as war support allows; the industry is there.', 'Build a navy and convoys: any war you fight is overseas.', 'Sell and lend to friends long before you fight.'],
  },
  JPN: {
    situation: 'Japan has a strong navy and an army at war in China, but little oil and steel of its own.',
    moves: ['Secure oil: without it the fleet and the air force stop.', 'Keep the war in China from swallowing the whole army.', 'Guard the convoy routes home; an island fights only as long as ships arrive.'],
  },
  CHN: {
    situation: 'China is vast and poor, divided between rival governments and under attack.',
    moves: ['Hold the interior with lines on rivers and hills; trade space for time.', 'Build Workshops where the enemy cannot reach.', 'Look for friends abroad who can send arms.'],
  },
  ITA: {
    situation: 'Italy has ambitions around the Mediterranean, a sizeable navy and a thin industry.',
    moves: ['Build industry before adventures; a long war will be fought with what you make.', 'Keep the sea lanes to Africa open.', 'Choose your friends early: Italy is strongest in a faction.'],
  },
  ESP: {
    situation: 'Spain is a republic split down the middle: a Popular Front government won the February elections, and army officers are plotting against it. A civil war can break out within months.',
    moves: ['Watch stability and war support: they decide how much of the army stays loyal if a rising comes.', 'Keep Formations near Madrid and the big cities, where a rising would be decided.', 'Look abroad for help early: volunteers and supplies matter more to a small industry than to a great power.'],
  },
  TUR: {
    situation: 'Turkey is a young republic that has just won back control of the Straits by treaty. Its industry is small and its army old-fashioned, but it holds the door between the Black Sea and the Mediterranean.',
    moves: ['Build Workshops first: everything else waits on industry.', 'Fortify the Straits and the eastern border; neutrality is easier to keep when an attack looks expensive.', 'Let the great powers court you before you choose a side.'],
  },
  YUG: {
    situation: 'Yugoslavia is a kingdom under a regent, held together with difficulty between Serbs, Croats and others, and allied to Czechoslovakia and Romania against Hungary.',
    moves: ['Raise stability before anything else: a divided country breaks first in war.', 'Use your mines: raw materials sell for the Workshops you lack.', 'Keep your treaty partners close; alone you are surrounded by neighbours with claims.'],
  },
  ROU: {
    situation: 'Romania is a kingdom with the richest oil fields in Europe outside the Soviet Union, and neighbours who want back the land it gained in 1919.',
    moves: ['Protect the oil around Ploiești: everyone at war will want it.', 'Fortify the borders that have claims on them, east and west.', 'Trade oil for industry and equipment while peace lasts.'],
  },
  BGR: {
    situation: 'Bulgaria lost land and coast after the last war and is still bound by the treaty that limits its army. Its king steers carefully between larger powers.',
    moves: ['Rebuild the army quietly; treaties weaken as Alarm rises.', 'Build industry and roads: the country is poor and mountainous.', 'Pick the winning side late, and ask a price for it.'],
  },
  GRC: {
    situation: 'Greece has a large merchant fleet, a long coast and islands to defend, and a government that is turning to rule by decree.',
    moves: ['Keep the fleet and ports ready: your strength is at sea.', 'Fortify the northern mountains, where an attack by land would come.', 'Stay close to Britain, the power that rules the Mediterranean.'],
  },
  HUN: {
    situation: 'Hungary is a kingdom without a king, run by a regent, and it wants back the land and people it lost in 1920. Its army is small and limited by treaty.',
    moves: ['Build the army step by step; your neighbours watch for it.', 'Your claims need a strong friend: a faction can win you what you cannot take alone.', 'Keep stability high while you push for change abroad.'],
  },
  CAN: {
    situation: 'Canada is a self-governing dominion with a small army and a large, mostly idle industry close to the United States.',
    moves: ['Turn idle Workshops to building: your factories are your contribution.', 'Build convoys and escorts: anything you make has to cross the Atlantic.', 'Stay close to Britain and keep the United States friendly.'],
  },
  AUS: {
    situation: 'Australia is a dominion with a small army and navy, far from Europe and nearer to Japan than to Britain.',
    moves: ['Watch Japan: your war may come from the north, not from Europe.', 'Build a navy and air force to guard the sea around you.', 'Grow industry: help from Britain is a long way off.'],
  },
  NZL: {
    situation: 'New Zealand is a small dominion at the far end of the world, with a farming economy and few forces of its own.',
    moves: ['Build what you can: a few Workshops matter a lot here.', 'Send volunteers and convoys to your friends rather than build a large army.', 'Keep close to Australia and Britain.'],
  },
  ZAF: {
    situation: 'South Africa is a dominion rich in gold and minerals, with a government divided over how far to follow Britain.',
    moves: ['Use your mines: raw materials buy the industry you lack.', 'Keep stability up: the country is divided on war.', 'Guard the sea route round the Cape, which every convoy to the East uses.'],
  },
};
