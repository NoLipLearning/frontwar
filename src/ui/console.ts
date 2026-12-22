import { hourFromDate, sortedIds, type Command, type EconomyRules, type GameState, type LandData } from '../sim';
import { consoleText as T, ct } from './lang/console.en';
import { countryName, livingCountries } from './names';

/** What the console needs to read to understand a line. It never changes anything itself. */
export interface ConsoleContext {
  state: GameState;
  land?: LandData;
  rules: EconomyRules;
  player: string;
  /** The province clicked on the map, or 0. */
  selectedProvince: number;
  /** State names by ID, for matching a state typed by name. */
  stateNames: Record<string, string>;
}

/** What a console line asks for. The caller issues the commands and runs the clock. */
export interface ConsoleAction {
  lines: string[];
  commands: Command[];
  /** Game hours to run forward. */
  runHours?: number;
  /** Country to play as. */
  tag?: string;
  clear?: boolean;
  fingerprint?: boolean;
}

const say = (...lines: string[]): ConsoleAction => ({ lines, commands: [] });

/** Finds a country by ID (any case), by exact name, or by the start of its name. */
export function findCountry(state: GameState, typed: string): string | undefined {
  const text = typed.replace(/_/g, ' ');
  const upper = text.toUpperCase();
  if (state.countries[upper]) return upper;
  const lower = text.toLowerCase();
  const ids = sortedIds(state.countries);
  // The name on the screen first, then the modern one ("thailand" finds Siam).
  const shown = (id: string) => countryName(state, id).toLowerCase(), stock = (id: string) => state.countries[id]!.name.toLowerCase();
  return ids.find((id) => shown(id) === lower) ?? ids.find((id) => shown(id).startsWith(lower)) ?? ids.find((id) => stock(id) === lower) ?? ids.find((id) => stock(id).startsWith(lower));
}

function findState(ctx: ConsoleContext, typed: string): string | undefined {
  const text = typed.replace(/_/g, ' ');
  if (text.toLowerCase() === 'here') return ctx.land?.state[ctx.selectedProvince] || undefined;
  const upper = text.toUpperCase();
  if (ctx.state.states[upper]) return upper;
  const lower = text.toLowerCase();
  const ids = sortedIds(ctx.stateNames);
  return ids.find((id) => ctx.stateNames[id]!.toLowerCase() === lower) ?? ids.find((id) => ctx.stateNames[id]!.toLowerCase().startsWith(lower));
}

const whole = (text: string | undefined): number | undefined => (text !== undefined && /^-?\d+$/.test(text) ? Number(text) : undefined);

/**
 * Reads one console line. Names with spaces can be typed with underscores or in quotes,
 * for example: give "East Prussia" or tag united_kingdom.
 */
export function parseConsole(line: string, ctx: ConsoleContext): ConsoleAction {
  const words = [...line.matchAll(/"([^"]*)"|(\S+)/g)].map((m) => m[1] ?? m[2]!);
  const [cmd = '', ...args] = words;
  const name = cmd.toLowerCase();

  // The country something is for: the last word if it names a country, otherwise the player.
  const target = (rest: string[], from: number): { country?: string; error?: ConsoleAction } => {
    if (rest.length <= from) return ctx.state.countries[ctx.player] ? { country: ctx.player } : { error: say(ct(T.noCountry, { value: '' })) };
    const text = rest.slice(from).join(' ');
    const country = findCountry(ctx.state, text);
    return country ? { country } : { error: say(ct(T.noCountry, { value: text })) };
  };
  const amountThen = (usage: string, make: (amount: number, country: string) => Command): ConsoleAction => {
    const amount = whole(args[0]);
    if (amount === undefined) return say(args[0] === undefined ? ct(T.usage, { usage }) : ct(T.badNumber, { value: args[0] }));
    const { country, error } = target(args, 1);
    return error ?? { lines: [], commands: [make(amount, country!)] };
  };

  switch (name) {
    case '':
      return say();
    case 'help':
    case '?':
      return say(...T.help);
    case 'clear':
      return { ...say(), clear: true };
    case 'fingerprint':
    case 'fp':
      return { ...say(), fingerprint: true };
    case 'countries': {
      const filter = args.join(' ').toLowerCase();
      const alive = livingCountries(ctx.state);
      const ids = sortedIds(ctx.state.countries).filter((id) => alive.has(id)).filter((id) => !filter || id.toLowerCase().includes(filter) || countryName(ctx.state, id).toLowerCase().includes(filter));
      return say(ids.map((id) => `${id} ${countryName(ctx.state, id)}`).join(' · ') || ct(T.noCountry, { value: filter }));
    }
    case 'formations':
      return say(Object.keys(ctx.land?.rules.formations ?? {}).join(', '));
    case 'equipment':
      if (args[0] === 'list' || args.length === 0) return say(Object.keys(ctx.rules.equipment).join(', '));
      return amountThenFor('equipment <kind> <amount> [country]', (amount, country) => ({ type: 'cheat.equipment', country, equipment: args[0]!, amount }));
    case 'resource':
      if (args.length === 0) return say(Object.keys(ctx.rules.resources).join(', '));
      return amountThenFor('resource <coal|steel|oil|aluminium|chromium|rubber|tungsten> <tonnes> [country]', (amount, country) => ({ type: 'cheat.resource', country, resource: args[0]!, amount }));
    case 'mandate':
      return amountThen('mandate <amount> [country]', (amount, country) => ({ type: 'cheat.mandate', country, amount }));
    case 'convoys':
      return amountThen('convoys <amount> [country]', (amount, country) => ({ type: 'cheat.convoys', country, amount }));
    case 'build': {
      const building = args[0]?.toLowerCase().replace(/s$/, '');
      const amount = whole(args[1]);
      if ((building !== 'workshop' && building !== 'arsenal') || amount === undefined) return say(ct(T.usage, { usage: 'build <workshop|arsenal> <amount> [state]' }));
      const stateId = findState(ctx, args.slice(2).join(' ') || 'here');
      if (!stateId) return say(args.length > 2 ? ct(T.noState, { value: args.slice(2).join(' ') }) : T.noProvince);
      return { lines: [], commands: [{ type: 'cheat.build', country: ctx.state.states[stateId]!.owner, state: stateId, building, amount }] };
    }
    case 'spawn': {
      const formation = args[0]?.toLowerCase();
      if (!formation) return say(ct(T.usage, { usage: 'spawn <infantry|motorised|armour> [count] [country]' }));
      if (!ctx.selectedProvince || !ctx.land?.state[ctx.selectedProvince]) return say(T.noProvince);
      const count = whole(args[1]);
      const { country, error } = target(args, count === undefined ? 1 : 2);
      if (error) return error;
      const n = Math.max(1, Math.min(50, count ?? 1));
      return { lines: [], commands: Array.from({ length: n }, () => ({ type: 'cheat.spawn' as const, country: country!, formation, province: ctx.selectedProvince })) };
    }
    case 'give': {
      // give [state] [country]: try the longest start of the words that names a state.
      let stateId: string | undefined;
      let used = 0;
      for (let k = args.length; k >= 1 && !stateId; k--) {
        stateId = findState(ctx, args.slice(0, k).join(' '));
        if (stateId) used = k;
      }
      if (!stateId) stateId = findState(ctx, 'here');
      if (!stateId) return say(args.length > 0 ? ct(T.noState, { value: args.join(' ') }) : T.noProvince);
      const { country, error } = target(args, used);
      return error ?? { lines: [], commands: [{ type: 'cheat.giveState', country: country!, state: stateId }] };
    }
    case 'annex': {
      if (args.length === 0) return say(ct(T.usage, { usage: 'annex <country> [to country]' }));
      const toAt = args.findIndex((a) => a.toLowerCase() === 'to');
      const victimText = (toAt < 0 ? args : args.slice(0, toAt)).join(' ');
      const victim = findCountry(ctx.state, victimText);
      if (!victim) return say(ct(T.noCountry, { value: victimText }));
      const { country, error } = target(args, toAt < 0 ? args.length : toAt + 1);
      if (error) return error;
      const states = sortedIds(ctx.state.states).filter((id) => ctx.state.states[id]!.owner === victim);
      return { lines: [], commands: states.map((id) => ({ type: 'cheat.giveState' as const, country: country!, state: id })) };
    }
    case 'war':
    case 'peace': {
      const usage = name === 'war' ? 'war <country> [on country]' : 'peace <country> [with country]';
      const joinAt = args.findIndex((a) => ['on', 'with', 'and'].includes(a.toLowerCase()));
      let a: string | undefined;
      let b: string | undefined;
      if (joinAt >= 0) {
        a = findCountry(ctx.state, args.slice(0, joinAt).join(' '));
        b = findCountry(ctx.state, args.slice(joinAt + 1).join(' '));
      } else if (args.length === 2 && ctx.state.countries[args[0]!.toUpperCase()] && ctx.state.countries[args[1]!.toUpperCase()]) {
        a = args[0]!.toUpperCase();
        b = args[1]!.toUpperCase();
      } else if (args.length > 0) {
        a = ctx.player;
        b = findCountry(ctx.state, args.join(' '));
      }
      if (!a || !b) return say(ct(T.usage, { usage }));
      return { lines: [], commands: [name === 'war' ? { type: 'diplomacy.declareWar', country: a, target: b } : { type: 'diplomacy.makePeace', country: a, target: b }] };
    }
    case 'tag':
    case 'play': {
      const country = findCountry(ctx.state, args.join(' '));
      if (!country) return say(ct(T.noCountry, { value: args.join(' ') }));
      return { lines: [ct(T.nowPlaying, { name: countryName(ctx.state, country) })], commands: [], tag: country };
    }
    case 'run': {
      const days = whole(args[0]);
      if (days === undefined || days <= 0) return say(ct(T.usage, { usage: 'run <days>' }));
      const capped = Math.min(days, 366 * 200);
      return { lines: [ct(T.running, { days: capped })], commands: [], runHours: capped * 24 };
    }
    case 'date': {
      const m = /^(\d{4})-(\d{1,2})-(\d{1,2})$/.exec(args[0] ?? '');
      if (!m) return say(T.badDate);
      const hour = hourFromDate(Number(m[1]), Number(m[2]), Number(m[3]));
      if (hour <= ctx.state.hour) return say(T.past);
      return { lines: [ct(T.running, { days: Math.ceil((hour - ctx.state.hour) / 24) })], commands: [], runHours: hour - ctx.state.hour };
    }
    default:
      return say(ct(T.unknown, { cmd }));
  }

  function amountThenFor(usage: string, make: (amount: number, country: string) => Command): ConsoleAction {
    const amount = whole(args[1]);
    if (amount === undefined) return say(args[1] === undefined ? ct(T.usage, { usage }) : ct(T.badNumber, { value: args[1] }));
    const { country, error } = target(args, 2);
    return error ?? { lines: [], commands: [make(amount, country!)] };
  }
}
