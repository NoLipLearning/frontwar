import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';
import { RULES, buildLand, type Scenario } from '../src/game/setup';
import { GameSession, HOURS_PER_DAY, loadGame, sortedIds, type WorldMap } from '../src/sim';
import { counting, setLedger, tally } from '../src/sim/ledger';
import { STORY_CAP_BYTES, Telemetry, describeTelemetryOutcome, storyDigest } from '../tools/lib/telemetry';

const read = (path: string) => JSON.parse(readFileSync(path, 'utf8'));
const land = buildLand(read('public/map/world.json') as WorldMap, read('public/scenario/1936.json') as Scenario);
const save = (read('public/scenario/1939.json') as { save: string }).save;
const DAYS = 20;
const WATCH = ['DEU', 'FRA', 'GBR', 'POL', 'SUN'];

function play(watch: boolean) {
  const session = new GameSession(loadGame(save), RULES, land);
  session.aiCountries = sortedIds(session.state.countries);
  let seen = 0;
  const counter = () => void seen++;
  session.onCommand = counter;
  const telemetry = watch ? new Telemetry(session, land, { countries: WATCH, vitalsEveryDays: 5 }) : null;
  for (let d = 0; d < DAYS; d++) {
    session.advance(HOURS_PER_DAY);
    telemetry?.day();
  }
  const result = telemetry?.finish();
  return { fingerprint: session.fingerprint(), result, seen, restored: session.onCommand === counter };
}

describe('sweep telemetry', () => {
  it('records a game without changing it', () => {
    const plain = play(false);
    const watched = play(true);
    expect(watched.fingerprint).toBe(plain.fingerprint);
    // It chained the handler that was already there, and handed it back.
    expect(watched.seen).toBe(plain.seen);
    expect(watched.seen).toBeGreaterThan(0);
    expect(watched.restored).toBe(true);

    const { outcomes, story } = watched.result!;
    expect(Object.keys(outcomes).length).toBeGreaterThan(10);
    expect(Object.keys(outcomes).length).toBeLessThanOrEqual(90);
    for (const [name, v] of Object.entries(outcomes)) {
      expect(v === null || Number.isFinite(v), name).toBe(true);
      expect(describeTelemetryOutcome(name).label.length).toBeGreaterThan(0);
    }
    // Air and sea: the new outcomes exist, are whole numbers, and the ledger was handed back.
    for (const k of ['planesLost', 'shipsSunk', 'convoysSunk', 'planesEnd', 'warshipsEnd']) expect(Number.isInteger(outcomes[`DEU.${k}`]), k).toBe(true);
    expect(outcomes['DEU.planesEnd']).toBeGreaterThan(0);
    expect(counting()).toBe(false);
    expect(Object.keys(watched.result!.story.seaAir).sort()).toEqual([...WATCH].sort());
    expect(watched.result!.story.vitals.DEU![0]!.planes).toBeGreaterThan(0);
    expect(outcomes['wars.count']).toBeGreaterThanOrEqual(1);

    const json = JSON.stringify(story);
    expect(JSON.parse(json)).toEqual(story);
    expect(json.length).toBeLessThan(STORY_CAP_BYTES);
    expect(story.vitals.DEU!.length).toBeGreaterThanOrEqual(DAYS / 5);
    expect(story.events.some((e) => e.kind === 'war.declared')).toBe(true);
    expect(Object.keys(story.decisions.orders).length).toBeGreaterThan(0);

    const digest = storyDigest(story);
    expect(digest).toContain('### Key events');
    expect(digest.split('\n').length).toBeLessThanOrEqual(90);
  }, 30000);

  it('counts air and sea losses from the ledger and lets go of it', () => {
    const session = new GameSession(loadGame(save), RULES, land);
    const telemetry = new Telemetry(session, land, { countries: ['DEU', 'GBR'] });
    expect(counting()).toBe(true);
    tally('planes.lost', 'DEU', 7);
    tally('ships.sunk.destroyer', 'GBR', 2);
    tally('ships.sunkBy.air', 'GBR', 2);
    tally('convoys.sunk', 'GBR', 3);
    tally('planes.lost', 'FRA', 99); // not watched
    const { outcomes, story } = telemetry.finish();
    expect(counting()).toBe(false);
    expect(outcomes['DEU.planesLost']).toBe(7);
    expect(outcomes['GBR.shipsSunk']).toBe(2);
    expect(outcomes['GBR.convoysSunk']).toBe(3);
    expect(story.seaAir.GBR!.sunkByClass).toEqual({ destroyer: 2 });
    expect(story.seaAir.GBR!.sunkByCause).toEqual({ air: 2 });
    expect(story.seaAir.FRA).toBeUndefined();
    const digest = storyDigest(story);
    expect(digest).toContain('### Air and sea');
    expect(digest).toContain('GBR: 0 planes lost, 2 warships sunk (2 destroyer; by air 2), 3 convoys sunk');
    expect(digest.split('\n').length).toBeLessThanOrEqual(60);
  });

  it('stays out of the way of a ledger somebody else set', () => {
    const session = new GameSession(loadGame(save), RULES, land);
    const mine = { add: () => {} };
    setLedger(mine);
    const telemetry = new Telemetry(session, land, { countries: ['DEU'] });
    const { outcomes } = telemetry.finish();
    expect(counting()).toBe(true); // still theirs
    setLedger(null);
    expect(outcomes['DEU.planesLost']).toBeNull();
  });
});
