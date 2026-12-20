/**
 * Optional counting of what the game makes and loses, for the test tools (`npm run metrics`).
 *
 * The game state holds stocks (equipment in store, formations on the map), and a stock alone
 * cannot say how much was made and how much was lost in between. A test tool may hand the
 * simulation a ledger, which is told each time something is made, used up or destroyed and adds
 * it up itself. With no ledger set, each entry is one comparison. Like the profiler
 * (`profile.ts`), the ledger never sees or changes the game, so a counted game plays out exactly
 * as an uncounted one, and nothing counted may ever be read back by the rules.
 */
export interface Ledger {
  add(key: string, country: string, amount: number): void;
}

let active: Ledger | null = null;

/** Hands the simulation a ledger, or takes it away with null. */
export function setLedger(ledger: Ledger | null): void {
  active = ledger;
}

/** Whether anyone is counting: lets a caller skip working out an amount nobody wants. */
export function counting(): boolean {
  return active !== null;
}

/** Counts `amount` of `key` for a country. Keys are listed in `LEDGER_KEYS`; kinds of equipment and ship follow the dot. */
export function tally(key: string, country: string, amount: number): void {
  if (active && amount !== 0) active.add(key, country, amount);
}

/** What is counted, and what each count means. A key ending in a dot is followed by a kind (of equipment or ship). */
export const LEDGER_KEYS: Record<string, string> = {
  'made.': 'Equipment finished by the Arsenals, by kind',
  'replaced.': 'Equipment taken from store to rebuild formations, by kind',
  'replaced.men': 'Men taken from the manpower pool to rebuild formations',
  'battle.strength': 'Formation strength lost in land battles, in thousandths of a formation',
  'battle.hours': 'Hours formations spent fighting',
  'attrition.weather': 'Formation strength lost to winter, mud and breakdowns on campaign, in thousandths of a formation',
  'formations.raised': 'Formations put on the map',
  'pocket.starved': 'Formation strength lost starving in small pockets, in thousandths of a formation',
  'pocket.surrendered': 'Formations that surrendered in a pocket with nothing coming in',
  'sail.voyages': 'Formations carried by ship to a port of their own',
  'sail.sunk': 'Formation strength lost when transports were caught at sea, in thousandths of a formation',
  'formations.lost': 'Formations taken off the map (destroyed, disbanded or merged)',
  'provinces.taken': 'Provinces a formation took hold of',
  'planes.lost': 'Aircraft lost',
  'ships.sunk.': 'Warships sunk, by class',
  'ships.sunkBy.': 'Warships sunk, by cause: battle (at sea), air (strikes at sea), port (strikes in port), mines',
  'convoys.sunk': 'Convoys sunk',
  'captured.': 'Equipment taken from beaten enemy formations, by kind',
};
