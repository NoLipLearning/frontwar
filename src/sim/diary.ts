/**
 * The computer's diary: why it did what it did, for the test tools (`npm run why`).
 *
 * The computer weighs its reasons (which front matters, where to strike, whether the odds are good
 * enough) and acts on them, but a game state only shows what it did. A test tool may hand the
 * simulation a diary, which is told the reason at each decision. Like the ledger (`ledger.ts`), the
 * diary never sees or changes the game: a game with a diary plays out exactly as one without, and
 * nothing written in it may ever be read back by the rules. With no diary set, each note is one
 * comparison, and callers check `noting()` before working out anything only the diary wants.
 *
 * A note is a country, a subject (an army's ID, a theatre, an equipment), a code from `DIARY_CODES`
 * and a few figures. The tools join runs of the same note into spans and word them.
 */
export type DiaryData = Record<string, number | string>;

export interface Diary {
  note(hour: number, country: string, subject: string, code: string, data: DiaryData): void;
}

let active: Diary | null = null;

/** Hands the simulation a diary, or takes it away with null. */
export function setDiary(diary: Diary | null): void {
  active = diary;
}

/** Whether anyone is listening: lets a caller skip working out a reason nobody wants. */
export function noting(): boolean {
  return active !== null;
}

/** Writes down a reason. `code` is a key of `DIARY_CODES`. */
export function note(hour: number, country: string, subject: string, code: string, data: DiaryData = {}): void {
  if (active) active.note(hour, country, subject, code, data);
}

/**
 * What can be written down, and what each note means. `{name}` is filled from the note's figures.
 * Figures ending in `Milli` are thousandths.
 */
export const DIARY_CODES: Record<string, string> = {
  // The country's posture and rival (planStrategyOrders, monthly; only when they change).
  'plan.aims': 'Posture {posture} against {rival}, was {was} ({why})',
  // Declaring war (planPoliticsOrders, monthly), and an ambition it is not yet strong enough for.
  'plan.war': 'Declares war on {target} ({why}; {ours} formations against {theirs}, needs {needMilli})',
  'plan.warWait': 'Holds off a war on {target}: {why} ({ours} formations against {theirs}, needs {needMilli})',
  // Landings from the sea (planLandingOrders, weekly at war).
  'plan.landing': 'Sends formation {unit} to land at province {target} ({state}, held by {enemy})',
  'plan.crossing': 'No landing this week: {why}',
  // A whole army lands together (planInvasionOrders).
  'plan.invasion': 'Sends army {army} ({units} formations) to land at province {target} ({state}, held by {enemy}): {why}',
  'plan.invasionOff': 'Calls off the landing of army {army}: {why}',
  // Peace by the stalemate rule (planPeaceOrders, monthly).
  'plan.peace': 'Offers peace to {target} after {days} days: {why}',
  // The main effort moved to another theatre (planOperations), and why.
  'plan.change': 'Main effort moves from {from} to {to}: {why}',
  // The country's war plan (planOperations, daily at war).
  'plan.theatres': 'Theatres: {list}. Main effort: {main} ({why})',
  // An army's plan (planOperations, daily at war).
  'army.theatre': 'Faces {theatre}{role}',
  // A new front drawn for an army: its formations take new places along it (and walk there).
  'army.home': 'Its front against {enemy} is over: {how}',
  'army.redraw': 'Front redrawn ({why}): {sector}',
  'army.sail': '{units} formations put to sea from province {from} for province {to} ({days} days): the line cannot be reached on foot',
  // An army's offensive (planOffensive, daily at war). Exactly one of these per army per day.
  'off.target': 'Aims at {target} ({why})',
  'off.noTarget': 'No target left in {enemy}',
  'off.halt.worn': 'Halts: worn out (organisation {orgMilli}), leaves {state} alone {days} days',
  'off.halt.short': 'Halts: short of men (pool {manpower} below {needed})',
  'off.halt.holding': 'Halts: its front only holds',
  'off.running': 'Attacking (organisation {orgMilli})',
  'off.hold.short': 'Holds: short of men (pool {manpower} below {needed})',
  'off.hold.holding': 'Holds: not the main effort and fewer than the enemy here ({own} against {facing})',
  'off.hold.doctrine': 'Holds: its strategy waits before striking into {enemy} (holdUntil)',
  'off.hold.org': 'Holds: resting (organisation {orgMilli}, needs 700)',
  'off.wait.war': 'Waits on the border: not at war with {enemy} yet',
  'off.wait.contact': 'Waits: none of its formations touches the enemy toward {target}',
  'off.wait.plan': 'Waits: plan {planMilli} of {needMilli} built (odds {attack} against {defence}, needs {oddsMilli})',
  'off.wait.odds': 'Waits: odds too poor ({attack} against {defence}, needs {oddsMilli})',
  'off.go': 'Goes: {attack} against {defence} (needs {oddsMilli}){rush}',
  'off.rolling': 'Goes straight on to its next target, {target}',
  'pincer.start': 'Sent out with {with} to close a ring at {target}: {caught} formations inside, {guards} on its {provinces} provinces',
  'pincer.end': 'Its pincer with {with} ends after {day} days: {why}',
  'off.counter': 'Counter-attacks: the enemy next to it is worn out; aims at its own {target}',
  'air.rebase': 'Air wing moves from {from} to {to} to reach the busiest front, {front}',
  // An army carrying out its offensive (runOperations, every round of orders).
  'exec.round': 'Of {units}: {attacked} attacked, {fighting} still attacking, {refused} held back by odds, {crowded} crowded out, {moving} marching on own ground, {notReady} not rested, {behind} behind the spearhead, {noWay} had no enemy between them and {target}',
  // A defender broken in battle (land.ts, hourly): it falls back to its own ground nearby, or with none within reach it surrenders.
  'battle.fellBack': 'Broken at province {province}, fell back to {to}',
  'battle.routed': 'Broken again at province {province} before it could rally: routed and surrendered',
  'battle.overrun': 'Run down falling back from province {province} and too weak to go on: surrendered',
  'battle.cutOff': 'Broken at province {province} with no way out: surrendered',
  'pocket.surrendered': 'Starved in a pocket at province {province} with nothing coming in: surrendered',
  // Rebuilding formations (dailyArmies in land.ts): what held it back, by country, daily.
  'refill.limit': '{units} formations could not rebuild: {byKind}',
  // Production lines short of their raw materials (daily).
  'line.short': '{equipment} line ({arsenals} Arsenals) works at {shareMilli}: short of {resource} (store {store})',
};
