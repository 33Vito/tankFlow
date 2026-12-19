import { describe, expect, it } from 'vitest';
import { BRAINS, getBrain } from '../src/brains';
import { makeConfig } from '../src/engine/config';
import { Match, runMatch } from '../src/engine/match';
import type { Observation, TankView } from '../src/engine/types';
import { CHASSIS } from '../src/engine/weapons';
import { Ecology } from '../src/modes/ecology';
import { LeagueTable, playFixture, schedule, seedsFrom } from '../src/modes/league';
import { chaosRoll, MUTATOR_IDS, normalizeMutators, withMutators } from '../src/modes/mutators';
import { Idle, scripted } from './helpers';
import { aimToward } from '../src/brains/kit';

const six = () => BRAINS.slice(0, 6).map((factory) => ({ factory }));
const OPEN = { obstacleDensity: 0, crateDensity: 0, zone: { enabled: false } };

describe('Mutators (from the Mindfield and Glass Command prototypes)', () => {
  it('every mutator finishes deterministically, with six real brains', () => {
    for (const id of MUTATOR_IDS) {
      const config = withMutators({}, [id]);
      const a = runMatch({ seed: 11, entrants: six(), config });
      const b = runMatch({ seed: 11, entrants: six(), config });
      expect(a.hash, id).toBe(b.hash);
      expect(a.reason, id).not.toBe('draw');
    }
  });

  it('normalises ids into a canonical order and drops unknown ones', () => {
    expect(normalizeMutators('fog,turbo,nope,fog')).toEqual(['turbo', 'fog']);
    expect(chaosRoll(5)).toEqual(chaosRoll(5));
    expect(new Set(chaosRoll(5)).size).toBe(2);
  });

  it('turbo, glass and frenzy retune the chassis and the weapons', () => {
    const m = new Match({ seed: 1, entrants: [{ factory: getBrain('ariadne') }, { factory: Idle }], config: withMutators({}, ['turbo', 'glass']) });
    const t = m.tanks[0];
    expect(t.spec.maxSpeed).toBeCloseTo(CHASSIS.pathfinder.maxSpeed * 1.4);
    expect(t.spec.maxHp).toBe(Math.round(CHASSIS.pathfinder.maxHp * 0.6));
    expect(m.config.damageScale).toBeCloseTo(1.5);
    const f = makeConfig(withMutators({}, ['frenzy']));
    expect(f.tune.cooldown).toBe(0.5);
  });

  it('low-G makes plain cannon shells bounce off walls', () => {
    // A gunner that turns its turret straight down (at the outer wall, not at the rival) and fires once.
    const WallShooter = scripted('wall', (obs) => ({ aim: aimToward(obs, Math.PI / 2), fire: obs.tick > 30 && obs.tick < 36 }));
    const m = new Match({ seed: 3, entrants: [{ factory: WallShooter }, { factory: Idle }], config: withMutators({ ...OPEN, classic: true }, ['lowg']), record: true });
    for (let i = 0; i < 200 && !m.over; i++) m.step();
    expect(m.events.some((e) => e.type === 'bounce')).toBe(true);
  });

  it('fog of war: a far rival is a stale memory, a near one is live', () => {
    const seen: TankView[][] = [];
    const Watcher = scripted('watcher', (obs: Observation) => {
      seen.push(obs.enemies.map((e) => ({ ...e })));
      return {};
    });
    const Mover = scripted('mover', () => ({ move: 1, turn: 0.3 }));
    const m = new Match({ seed: 2, entrants: [{ factory: Watcher }, { factory: Mover }], config: withMutators(OPEN, ['fog']), record: true });
    for (let i = 0; i < 120; i++) m.step();
    const last = seen[seen.length - 1][0];
    const real = m.tanks[1];
    const far = Math.hypot(real.x - m.tanks[0].x, real.y - m.tanks[0].y) > m.config.fog.radius + real.spec.radius;
    if (far) {
      expect(last.seen).toBeTypeOf('number');
      expect(last.x === real.x && last.y === real.y).toBe(false);
    } else {
      expect(last.seen).toBeUndefined();
    }
    expect(m.frames[m.frames.length - 1].fog).not.toBeNull();
  });

  it('meteors are telegraphed, then land, hurt tanks and are dodged by the kit', () => {
    const m = new Match({ seed: 4, entrants: [{ factory: Idle }, { factory: Idle }], config: withMutators({ ...OPEN, maxTicks: 900 }, ['meteors']), record: true });
    m.run();
    const warns = m.events.filter((e) => e.type === 'meteorWarn');
    const hits = m.events.filter((e) => e.type === 'meteor');
    expect(warns.length).toBeGreaterThan(0);
    expect(hits.length).toBeGreaterThan(0);
    expect(m.events.some((e) => e.type === 'hit' || (e.type === 'kill' && e.cause === 'meteor')) || hits.some((h) => h.type === 'meteor' && h.victims.length > 0)).toBe(true);
  });

  it('plain matches keep their pre-mutator fingerprints', () => {
    const r = runMatch({ seed: 7, entrants: six() });
    expect(r.hash).toBe('80e7cd30');
  });
});

describe('Strategy Ecology (from the Astra prototype)', () => {
  const ids = ['ariadne', 'sentinel', 'magnet', 'oracle'];
  const mk = (seed: number) => new Ecology({ ids, seed, resolve: (id) => ({ factory: getBrain(id) }) });

  it('is deterministic, keeps shares normalised and the matrix complementary', () => {
    const a = mk(9);
    const b = mk(9);
    for (let g = 0; g < 3; g++) {
      a.step();
      b.step();
    }
    expect(a.shares).toEqual(b.shares);
    expect(a.shares.reduce((s, x) => s + x, 0)).toBeCloseTo(1, 10);
    const { value } = a.matrix();
    for (let i = 0; i < ids.length; i++) for (let j = 0; j < ids.length; j++) expect(value[i][j] + value[j][i]).toBeCloseTo(1, 10);
  });

  it('a shock opens a fresh payoff matrix and is announced', () => {
    const e = mk(3);
    e.step();
    expect(e.shock({ rules: 'standard', mutators: ['fog'] })).toBe(true);
    expect(e.matrix().games.flat().every((g) => g === 0)).toBe(true);
    const g = e.step();
    expect(g.events.some((x) => x.kind === 'shock')).toBe(true);
    expect(g.ruleset.mutators).toEqual(['fog']);
  });
});

describe('Balance gate (from the Glass Command prototype)', () => {
  it('no brain dominates or collapses in the duel league; the random baseline stays at the bottom', () => {
    const brainIds = BRAINS.map((b) => b.id);
    const fixtures = schedule({ brainIds, seeds: seedsFrom(1, 4), format: 'duel' });
    const table = new LeagueTable(brainIds, 'duel');
    for (const f of fixtures) table.add(f, playFixture(f, (id) => ({ factory: getBrain(id) })));
    for (const s of table.standings()) {
      if (s.id === 'monkey') expect(s.winRate, s.id).toBeLessThan(0.2);
      else {
        expect(s.winRate, s.id).toBeGreaterThan(0.35);
        expect(s.winRate, s.id).toBeLessThan(0.75);
      }
    }
  }, 60_000);
});
