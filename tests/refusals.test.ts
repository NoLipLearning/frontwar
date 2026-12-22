import { readFileSync, readdirSync } from 'node:fs';
import { describe, expect, it } from 'vitest';
import { GameSession, fingerprint, type Command } from '../src/sim';
import { NetClient } from '../src/net/client';
import { RULES, newGameState, type Scenario } from '../src/game/setup';
import { REFUSED, orderText, refusalText } from '../src/ui/lang/refusals.en';
import { REFUSAL_QUIET_MS, checkOrder, firstReason, hasRefusalText, noticeMs, plainReason, plainResult, refusalGate, tipFor } from '../src/ui/refusals';

/**
 * No order of the player's may fail without a word: every reason the simulation can give has plain words, every
 * order has a fallback, and every button that can be dead says why.
 */

const SIM = 'src/sim/', UI = 'src/ui/';
const uiFiles = readdirSync(UI).filter((f) => /\.tsx?$/.test(f));

/** Every sentence the simulation can give as a reason, with '7' where it puts a figure or a name. */
function simReasons(): Map<string, string> {
  const found = new Map<string, string>();
  for (const f of readdirSync(SIM)) {
    // These speak to the developer, to the save screen or to the computer (its orders and plans), never through a refused order.
    if (!f.endsWith('.ts') || ['ledger.ts', 'invariants.ts', 'save.ts', 'calendar.ts', 'session.ts', 'strategy.ts', 'ai.ts'].includes(f)) continue;
    for (const line of readFileSync(SIM + f, 'utf8').split('\n')) {
      if (/^\s*(\*|\/\/|\/\*)/.test(line) || /throw |console/.test(line)) continue;
      if (!/reason|\bno\(|return |unknown: |done: |queued: |requires: |exclusive: |unavailable: /.test(line)) continue;
      for (const m of line.replace(/\/\/ .*$/, '').matchAll(/'((?:[^'\\]|\\.)*)'|`((?:[^`\\]|\\.)*)`/g)) {
        const text = (m[1] ?? m[2]!).replace(/\\'/g, "'");
        if (/^(?:[A-Z]|\$\{)[^|]*\s/.test(text)) found.set(text.replace(/\$\{(?:[^{}]|\{[^}]*\})*\}/g, '7'), f);
      }
    }
  }
  return found;
}

/** The orders the screens can send (the test console's cheats answer in the console itself). */
function uiOrders(): Set<string> {
  const known = new Set<string>();
  for (const f of readdirSync(SIM).filter((n) => n.endsWith('.ts'))) for (const m of readFileSync(SIM + f, 'utf8').matchAll(/\{ type: '([a-zA-Z]+\.[a-zA-Z]+)'/g)) known.add(m[1]!);
  const sent = new Set<string>();
  for (const f of uiFiles) for (const m of readFileSync(UI + f, 'utf8').matchAll(/'([a-zA-Z]+\.[a-zA-Z]+)'/g)) if (known.has(m[1]!) && !/^(cheat|ai)\./.test(m[1]!)) sent.add(m[1]!);
  return sent;
}

/** The opening tags in a file that have a `disabled` that can change, read with braces and strings in mind. */
function deadControls(source: string): string[] {
  const tags: string[] = [];
  for (const m of source.matchAll(/<(button|select|input|option|textarea)\b/g)) {
    let depth = 0, end = m.index;
    for (; end < source.length; end++) {
      const c = source[end];
      if (c === '{') depth++;
      else if (c === '}') depth--;
      else if (c === '>' && depth === 0) break;
    }
    const tag = source.slice(m.index, end + 1);
    if (/\sdisabled=\{/.test(tag)) tags.push(tag);
  }
  return tags;
}

describe('refusals in plain words', () => {
  it('has words for every reason the simulation can give', () => {
    const reasons = simReasons();
    expect(reasons.size).toBeGreaterThan(200);
    expect([...reasons].filter(([r]) => !hasRefusalText(r)).map(([r, f]) => `${f}: ${r}`)).toEqual([]);
  });

  it('keeps the figures of a reason and never shows a placeholder', () => {
    for (const [reason, text] of Object.entries(refusalText)) {
      for (const hole of text.matchAll(/\{(\d)(?::[^}]*)?\}/g)) expect(reason, `${reason} -> ${text}`).toContain(`{${hole[1]}}`);
      expect(plainReason(reason.replace(/\{\d\}/g, '7')), reason).not.toMatch(/[{}]|\b[a-z]+\.[a-z]+[A-Z]/);
    }
  });

  it('has a fallback for every order the screens can send', () => {
    const orders = uiOrders();
    expect(orders.size).toBeGreaterThan(80);
    expect([...orders].filter((o) => !(o in orderText))).toEqual([]);
  });

  it('never shows a reason it has no words for', () => {
    expect(plainReason('ERR_42 unit.path[3]', 'unit.move')).toBe(orderText['unit.move']);
    expect(plainReason('ERR_42 unit.path[3]', 'no.such')).toBe(REFUSED);
    expect(plainReason('')).toBe('');
    expect(plainReason(null)).toBe('');
    expect(plainResult({ type: 'unit.stop', country: 'DEU', unit: 'u1' }, { ok: true })).toEqual({ ok: true });
  });

  it('says a burst once, and speaks again after a pause or for another reason', () => {
    const gate = refusalGate();
    const heard = [0, 100, 200, 1000, 2000].map((at) => gate('No room', at));
    expect(heard).toEqual([true, false, false, false, false]);
    expect(gate('No Mandate', 2100)).toBe(true);
    expect(gate('No Mandate', 2100 + REFUSAL_QUIET_MS)).toBe(true);
  });

  it('gives longer words longer, within bounds', () => {
    expect(noticeMs('No')).toBe(2500);
    expect(noticeMs('x'.repeat(80))).toBeGreaterThan(5000);
    expect(noticeMs('x'.repeat(999))).toBe(8000);
  });

  it('puts the reason before what a button does', () => {
    expect(tipFor('Not enough Mandate.', 'Hires the advisor.')).toBe('Not enough Mandate.\nHires the advisor.');
    expect(tipFor('', 'Hires the advisor.')).toBe('Hires the advisor.');
    expect(firstReason([false, 'a'], [true, 'b'], [true, 'c'])).toBe('b');
    expect(firstReason([false, 'a'])).toBe('');
  });
});

describe('every refusal reaches the player', () => {
  const bad: Command = { type: 'country.spendMandate', country: 'DEU', amountMilli: 999_999_999, reason: 'test' };

  it('checks an order without touching the game', () => {
    const state = newGameState(null);
    const before = fingerprint(state);
    const check = checkOrder(state, bad, RULES);
    expect(check.ok).toBe(false);
    if (!check.ok) expect(Object.values(orderText)).not.toContain(check.reason);
    expect(fingerprint(state)).toBe(before);
  });

  it('tells about a scheduled order refused at its hour, and the game goes on the same', () => {
    const play = (listen: boolean) => {
      const session = new GameSession(newGameState(null), RULES);
      const told: string[] = [];
      if (listen) session.onRefused = (c, why) => told.push(`${c.type}: ${why}`);
      session.schedule({ hour: session.state.hour + 1, seq: 1, command: bad });
      session.advance(48);
      return { told, print: fingerprint(session.state) };
    };
    const heard = play(true);
    expect(heard.told).toHaveLength(1);
    expect(heard.print).toBe(play(false).print);
  });

  it('says so when the line to the server is down', () => {
    const state = newGameState(JSON.parse(readFileSync('public/scenario/1936.json', 'utf8')) as Scenario);
    const session = new GameSession(state, RULES);
    const net = Object.create(NetClient.prototype) as NetClient;
    Object.assign(net, { session, you: 1, players: [{ id: 1, country: 'DEU', name: 'A' }], socket: { readyState: 3, send: () => { throw new Error('sent on a closed line'); } } });
    const fine = net.submit({ type: 'country.rename', country: 'DEU', name: 'Germania' });
    expect(fine).toEqual({ ok: false, reason: 'The connection is down' });
    expect(hasRefusalText('The connection is down')).toBe(true);
  });
});

describe('buttons that cannot be pressed', () => {
  it('all say why', () => {
    const silent: string[] = [];
    let count = 0;
    for (const f of uiFiles.filter((n) => n.endsWith('.tsx'))) {
      for (const tag of deadControls(readFileSync(UI + f, 'utf8'))) {
        count++;
        const title = /\stitle=\{([\s\S]*)/.exec(tag)?.[1] ?? '';
        // A title that is one fixed text says what the button does, not why it is dead.
        if (!/^(tipFor|whyTip|firstReason|short|plainReason|noPlace|problem)\b|^\[|^[^}]*(\?|\|\|)/.test(title)) silent.push(`${f}: ${tag.slice(0, 140)}`);
      }
    }
    expect(count).toBeGreaterThan(70);
    expect(silent).toEqual([]);
  });

  it('take their reasons from the plain words, not from the simulation', () => {
    const raw = uiFiles.filter((f) => !['refusals.ts', 'alerts.ts'].includes(f) && /\bvalidateCommand\b/.test(readFileSync(UI + f, 'utf8')));
    expect(raw).toEqual([]);
  });
});
