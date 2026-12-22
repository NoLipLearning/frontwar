import { fill } from './language';

/** Text for the test console. Commands themselves stay in English on every language. */
export const consoleText = {
  title: 'Console',
  placeholder: 'Type a command, or help. Up and down arrows recall earlier lines.',
  hint: 'Press ` (the key left of 1) to open or close',
  off: 'The console is off in multiplayer games.',
  unknown: 'Unknown command "{cmd}". Type help for the list.',
  done: 'Done.',
  running: 'Running {days} {days:day|days}...',
  ran: 'Ran to {date}.',
  past: 'That date has already passed. The console can only go forward.',
  badDate: 'Write the date as year-month-day, for example 1939-09-01.',
  badNumber: '"{value}" is not a whole number.',
  noCountry: 'No country matches "{value}". Try: countries {value}',
  noState: 'No state matches "{value}". Click a province first, or give a state ID such as POL-003.',
  noProvince: 'Click a province on the map first.',
  nowPlaying: 'Now playing as {name}.',
  usage: 'Usage: {usage}',
  help: [
    'Anything a country gets defaults to the one you play; add a country ID or name at the end for another.',
    'Things in [brackets] can be left out. A state can be its ID (POL-003), its name, or "here" (the clicked province).',
    '',
    'equipment <kind> <amount> [country]   add or (negative) remove equipment, e.g. equipment artillery 500',
    'resource <coal|steel|oil> <tonnes> [country]',
    'mandate <amount> [country]',
    'convoys <amount> [country]',
    'build <workshop|arsenal> <amount> [state]   finished factories at once, default the clicked state',
    'spawn <infantry|motorised|armour> [count] [country]   new formations in the clicked province',
    'give [state] [country]   hand a state over at once',
    'annex <country> [to country]   hand over every state a country has',
    'war <country> [on country]   e.g. "war POL" or "war DEU FRA"',
    'peace <country> [with country]',
    'tag <country>   play as another country',
    'run <days>   let the game run that many days as fast as it can',
    'date <yyyy-mm-dd>   run forward to that date',
    'countries [text]   list country IDs',
    'equipment list | formations   show the kinds',
    'fingerprint   the state fingerprint (to compare two machines)',
    'clear   empty this window',
  ],
} as const;

export function ct(text: string, values: Record<string, string | number> = {}): string {
  return fill(text, values);
}
