import { describe, expect, it, vi } from 'vitest';
import { circleHitsWall, floodFill, generateArena, isWall, lineOfSight } from '../src/engine/arena';
import { DEFAULT_CONFIG, makeConfig } from '../src/engine/config';
import { Match, runMatch } from '../src/engine/match';
import { Rng } from '../src/engine/rng';
import { BRAINS } from '../src/brains';
import { CHASSIS } from '../src/engine/weapons';
import { Gunner, Idle, Rammer, scripted, WallScraper } from './helpers';

const all = () => BRAINS.slice(0, 6).map((factory) => ({ factory }));
const OPEN = { obstacleDensity: 0, zone: { enabled: false } };

describe('Rng', () => {
  it('is reproducible and forks independent streams', () => {
    const a = new Rng(42);
    const b = new Rng(42);
    const xs = Array.from({ length: 100 }, () => a.next());
    expect(xs).toEqual(Array.from({ length: 100 }, () => b.next()));
    expect(xs.every((x) => x >= 0 && x < 1)).toBe(true);
    expect(new Rng(42).fork('x').next()).not.toEqual(new Rng(42).fork('y').next());
    expect(new Rng(1).next()).not.toEqual(new Rng(2).next());
  });
});

describe('Arena generation', () => {
  it('is deterministic, 4-fold symmetric, walled in and fully connected', () => {
    const layouts = new Set<string>();
    for (let seed = 1; seed <= 40; seed++) {
      const m = generateArena(DEFAULT_CONFIG, seed);
      layouts.add(m.layout!);
      expect(generateArena(DEFAULT_CONFIG, seed).walls).toEqual(m.walls);
      for (let r = 0; r < m.rows; r++) {
        for (let c = 0; c < m.cols; c++) {
          const w = isWall(m, c, r);
          expect(isWall(m, m.cols - 1 - c, r)).toBe(w);
          expect(isWall(m, c, m.rows - 1 - r)).toBe(w);
          if (r === 0 || c === 0 || r === m.rows - 1 || c === m.cols - 1) expect(w).toBe(true);
        }
      }
      // Spawns reach each other WITHOUT breaking crates; every floor tile is reachable (possibly through crates).
      const seen = floodFill(m, Math.floor(m.spawns[0].x), Math.floor(m.spawns[0].y));
      for (const s of m.spawns) expect(seen[Math.floor(s.y) * m.cols + Math.floor(s.x)]).toBe(1);
      const reach = floodFill(m, Math.floor(m.spawns[0].x), Math.floor(m.spawns[0].y), true);
      for (let i = 0; i < m.walls.length; i++) expect(m.walls[i] !== 0 || reach[i] === 1).toBe(true);
      for (const s of m.spawns) expect(circleHitsWall(m, s.x, s.y, 0.46)).toBe(false);
      // The centre (King of the Hill) is open.
      expect(isWall(m, m.cols / 2, m.rows / 2)).toBe(false);
      expect(isWall(m, m.cols / 2 - 1, m.rows / 2 - 1)).toBe(false);
    }
    expect(layouts.size).toBe(5); // every procedural family shows up
    const distinct = new Set(Array.from({ length: 10 }, (_, i) => generateArena(DEFAULT_CONFIG, i + 1).walls.join('')));
    expect(distinct.size).toBeGreaterThan(5);
  });

  it('computes line of sight through the grid', () => {
    const m = generateArena(makeConfig({ obstacleDensity: 0 }), 1);
    expect(lineOfSight(m, 1.5, 1.5, 22.5, 14.5)).toBe(true);
    m.walls[8 * m.cols + 12] = 1;
    expect(lineOfSight(m, 10.5, 8.5, 14.5, 8.5)).toBe(false);
    expect(lineOfSight(m, 10.5, 6.5, 14.5, 6.5)).toBe(true);
  });
});

describe('Determinism', () => {
  it('same seed + same brains => identical match, event log and frames', () => {
    const a = new Match({ seed: 1234, entrants: all(), record: true });
    const b = new Match({ seed: 1234, entrants: all(), record: true });
    const ra = a.run();
    const rb = b.run();
    expect(ra).toEqual(rb);
    expect(JSON.stringify(a.events)).toEqual(JSON.stringify(b.events));
    expect(a.frames.length).toBe(b.frames.length);
    const mid = Math.floor(a.frames.length / 2);
    expect(JSON.stringify(a.frames[mid].tanks)).toEqual(JSON.stringify(b.frames[mid].tanks));
    expect(JSON.stringify(a.frames[mid].thoughts)).toEqual(JSON.stringify(b.frames[mid].thoughts));
  });

  it('different seeds produce different matches', () => {
    const hashes = new Set([1, 2, 3, 4, 5].map((seed) => runMatch({ seed, entrants: all() }).hash));
    expect(hashes.size).toBe(5);
  });

  it('never touches Math.random (all randomness is seeded)', () => {
    const spy = vi.spyOn(Math, 'random').mockImplementation(() => {
      throw new Error('Math.random is banned inside the simulation');
    });
    try {
      for (const seed of [7, 8]) {
        const r = runMatch({ seed, entrants: BRAINS.slice(1).map((factory) => ({ factory })) });
        expect(r.ticks).toBeGreaterThan(0);
      }
    } finally {
      spy.mockRestore();
    }
  });

  it('recording frames does not change the outcome', () => {
    const plain = runMatch({ seed: 99, entrants: all() });
    const recorded = new Match({ seed: 99, entrants: all(), record: true }).run();
    expect(recorded.hash).toBe(plain.hash);
  });
});

describe('Collisions', () => {
  it('tanks never overlap walls, even when scraping along them at full speed', () => {
    for (const seed of [1, 2, 3]) {
      const m = new Match({ seed, entrants: [WallScraper, WallScraper, WallScraper, WallScraper].map((factory) => ({ factory })), config: { maxTicks: 900, zone: { enabled: false } } });
      while (m.step()) {
        for (const t of m.tanks) expect(circleHitsWall(m.map, t.x, t.y, t.spec.radius)).toBe(false);
      }
      // ...and they did actually move.
      expect(m.tanks.every((t) => t.stats.distance > 5)).toBe(true);
    }
  });

  it('tanks never drive through each other', () => {
    const m = new Match({ seed: 5, entrants: [{ factory: Rammer }, { factory: Rammer }], config: { ...OPEN, maxTicks: 900 } });
    let closest = Infinity;
    while (m.step()) {
      const [a, b] = m.tanks;
      closest = Math.min(closest, Math.hypot(a.x - b.x, a.y - b.y));
    }
    expect(closest).toBeGreaterThanOrEqual(2 * m.config.tank.radius - 1e-9);
    expect(closest).toBeLessThan(2 * m.config.tank.radius + 0.1); // they did meet
  });

  it('tanks of different sizes collide at the sum of their radii', () => {
    const big = { factory: Rammer, chassis: { ...CHASSIS.bulwark, weapon: 'cannon' as const } };
    const small = { factory: Rammer, chassis: { ...CHASSIS.pathfinder, weapon: 'cannon' as const } };
    const m = new Match({ seed: 5, entrants: [big, small], config: { ...OPEN, maxTicks: 900 } });
    let closest = Infinity;
    while (m.step()) closest = Math.min(closest, Math.hypot(m.tanks[0].x - m.tanks[1].x, m.tanks[0].y - m.tanks[1].y));
    const sum = CHASSIS.bulwark.radius + CHASSIS.pathfinder.radius;
    expect(closest).toBeGreaterThanOrEqual(sum - 1e-9);
    expect(closest).toBeLessThan(sum + 0.1);
  });

  it('shells stop at walls', () => {
    // Gunner fires across the map's centre column, which we wall off.
    const m = new Match({ seed: 3, entrants: [{ factory: Gunner }, { factory: Idle }], config: { ...OPEN, maxTicks: 400, bullet: { life: 200 } } });
    for (let r = 1; r < m.map.rows - 1; r++) m.map.walls[r * m.map.cols + 12] = 1;
    const res = m.run();
    expect(m.tanks[0].stats.shots).toBeGreaterThan(5);
    expect(m.tanks[0].stats.hits).toBe(0);
    expect(res.reason).toBe('draw');
  });
});

describe('Combat and win conditions', () => {
  it('shells deal damage, kill, and the last tank standing wins', () => {
    const m = new Match({ seed: 11, entrants: [{ factory: Gunner }, { factory: Idle }], config: { ...OPEN, bullet: { life: 200 } } });
    const res = m.run();
    expect(res.reason).toBe('elimination');
    expect(res.winner).toBe(0);
    expect(res.tanks[1].alive).toBe(false);
    expect(res.tanks[1].killedBy).toBe(0);
    expect(res.tanks[0].stats.hits).toBe(Math.ceil(100 / DEFAULT_CONFIG.bullet.damage));
    expect(res.tanks[0].stats.damageDealt).toBe(100);
    expect(res.tanks[0].placement).toBe(1);
    expect(res.tanks[1].placement).toBe(2);
    const kills = m.events.filter((e) => e.type === 'kill');
    expect(kills).toHaveLength(1);
    expect(m.events.at(-1)).toMatchObject({ type: 'end', winner: 0, reason: 'elimination' });
  });

  it('timeout: the healthier tank wins on HP', () => {
    let fired = false;
    const OneShot = scripted('oneshot', (obs) => {
      const e = obs.enemies[0];
      const aimed = Math.abs(Math.atan2(e.y - obs.self.y, e.x - obs.self.x) - obs.self.turret) < 0.01;
      const fire = aimed && !fired;
      if (fire) fired = true;
      return { aim: Math.max(-1, Math.min(1, (Math.atan2(e.y - obs.self.y, e.x - obs.self.x) - obs.self.turret) / 0.14)), fire };
    });
    const res = runMatch({ seed: 2, entrants: [{ factory: OneShot }, { factory: Idle }], config: { ...OPEN, maxTicks: 300, bullet: { life: 200 } } });
    expect(res.reason).toBe('timeout');
    expect(res.winner).toBe(0);
    expect(res.tanks[1].hp).toBe(80);
  });

  it('timeout with equal HP is a draw', () => {
    const res = runMatch({ seed: 2, entrants: [{ factory: Idle }, { factory: Idle }], config: { ...OPEN, maxTicks: 120 } });
    expect(res).toMatchObject({ reason: 'draw', winner: null, ticks: 120 });
  });

  it('the shrinking zone damages tanks outside it; simultaneous deaths are a draw', () => {
    const res = runMatch({
      seed: 4,
      entrants: [{ factory: Idle }, { factory: Idle }],
      config: { obstacleDensity: 0, zone: { enabled: true, startTick: 0, endTick: 10, minRadius: 1, damagePerTick: 1 } },
    });
    expect(res.reason).toBe('draw');
    expect(res.winner).toBeNull();
    expect(res.tanks.every((t) => !t.alive && t.deathTick === res.tanks[0].deathTick)).toBe(true);
  });
});

describe('Brain sandboxing', () => {
  it('a crashing brain idles instead of crashing the match', () => {
    const Crash = scripted('crash', () => {
      throw new Error('boom');
    });
    const m = new Match({ seed: 1, entrants: [{ factory: Crash }, { factory: Idle }], config: { maxTicks: 60 } });
    const res = m.run();
    expect(res.ticks).toBe(60);
    expect(m.events.some((e) => e.type === 'brainError' && e.message === 'boom')).toBe(true);
  });

  it('out-of-range or NaN actions are clamped', () => {
    const Wild = scripted('wild', () => ({ move: 50, turn: NaN, aim: -Infinity }));
    const m = new Match({ seed: 1, entrants: [{ factory: Wild }, { factory: Idle }], config: { maxTicks: 30 } });
    m.step();
    expect(m.tanks[0].action).toEqual({ move: 1, turn: 0, aim: 0, fire: false });
  });

  it('brains cannot corrupt the shared map', () => {
    const Vandal = scripted('vandal', (obs) => {
      obs.map.walls.fill(0);
      return {};
    });
    const m = new Match({ seed: 1, entrants: [{ factory: Vandal }, { factory: Idle }], config: { maxTicks: 10 } });
    const before = m.map.walls.slice();
    m.run();
    expect(m.map.walls).toEqual(before);
  });
});
