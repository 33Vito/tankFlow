import { mixSeed, Rng } from './rng';
/**
 * The rulebook. Every number that shapes a match lives here so that
 * rule variants ("fast bullets", "no zone") are just config overrides,
 * and a (config, seed, entrants) triple fully determines a match.
 * Distances are in tiles, times in ticks (30 ticks = 1 second).
 */
export type GameMode = 'deathmatch' | 'koth' | 'boss';
export type MapLayout = 'auto' | 'blocks' | 'pillars' | 'maze' | 'fortress' | 'islands' | 'open';

export interface ArenaConfig {
  /**
   * deathmatch: last tank (or team) standing.
   * koth: King of the Hill: hold the centre alone to score; first to `hill.goal` wins.
   * boss: the first entrant becomes a giant; everyone else is one team.
   */
  mode: GameMode;
  /** Map family. "auto" picks one from the seed. */
  layout: MapLayout;
  /** Destructible crates per quadrant (mirrored 4 ways). */
  crateDensity: number;
  /** v1 rules: every brain drives the same standard tank with the standard cannon. */
  classic: boolean;
  /** Multiplies every weapon's damage (e.g. "glass cannon" rules). */
  damageScale: number;
  /** Seeded rule combination; resolved once at match construction. */
  chaos: boolean;
  /** One global spectator jam, in ticks (zero disables). */
  crowdJamTick: number;
  cols: number;
  rows: number;
  ticksPerSecond: number;
  maxTicks: number;
  /** Brains are consulted every N ticks (same decision rate for everyone). */
  thinkEvery: number;
  /** Number of mirrored obstacle blocks per quadrant. */
  obstacleDensity: number;
  /** The standard (v1) tank: used by brains without a chassis and in classic rules. */
  tank: {
    radius: number;
    maxSpeed: number; // tiles per tick
    turnRate: number; // radians per tick
    turretTurnRate: number; // radians per tick
    maxHp: number;
    fireCooldown: number; // ticks
  };
  /** The standard cannon shell (weapon "cannon"). */
  bullet: {
    speed: number; // tiles per tick
    radius: number;
    damage: number;
    life: number; // ticks
  };
  pickup: {
    interval: number; // ticks between spawn attempts
    max: number;
    heal: number;
    radius: number;
    /** Chance that a new pickup is an EMP instead of a repair kit. */
    empChance: number;
  };
  emp: {
    radius: number;
    /** Ticks an enemy's brain is offline. */
    jamTicks: number;
    damage: number;
  };
  crate: {
    hp: number;
  };
  hill: {
    radius: number;
    /** Ticks of sole control needed to win. */
    goal: number;
  };
  boss: {
    /** Boss HP = base HP x (hpPerEnemy x number of enemies). */
    hpPerEnemy: number;
    radius: number;
    damage: number;
    speed: number;
  };
  zone: {
    enabled: boolean;
    startTick: number;
    endTick: number;
    minRadius: number;
    damagePerTick: number;
  };
}

export const DEFAULT_CONFIG: ArenaConfig = {
  mode: 'deathmatch',
  layout: 'auto',
  crateDensity: 3,
  classic: false,
  damageScale: 1,
  chaos: false,
  crowdJamTick: 0,
  cols: 24,
  rows: 16,
  ticksPerSecond: 30,
  maxTicks: 30 * 120,
  thinkEvery: 3,
  obstacleDensity: 4,
  tank: {
    radius: 0.36,
    maxSpeed: 0.075,
    turnRate: 0.09,
    turretTurnRate: 0.14,
    maxHp: 100,
    fireCooldown: 24,
  },
  bullet: {
    speed: 0.3,
    radius: 0.08,
    damage: 20,
    life: 60,
  },
  pickup: {
    interval: 180,
    max: 2,
    heal: 30,
    radius: 0.35,
    empChance: 0.35,
  },
  emp: {
    radius: 4,
    jamTicks: 54,
    damage: 6,
  },
  crate: {
    hp: 40,
  },
  hill: {
    radius: 1.8,
    goal: 30 * 12,
  },
  boss: {
    hpPerEnemy: 2.2,
    radius: 0.62,
    damage: 2.2,
    speed: 0.85,
  },
  zone: {
    enabled: true,
    startTick: 30 * 60,
    endTick: 30 * 95,
    minRadius: 2.5,
    damagePerTick: 0.25,
  },
};

type DeepPartial<T> = { [K in keyof T]?: T[K] extends object ? DeepPartial<T[K]> : T[K] };
export type ConfigOverrides = DeepPartial<ArenaConfig>;

export function makeConfig(overrides: ConfigOverrides = {}, seed = 0): ArenaConfig {
  const base = structuredClone(DEFAULT_CONFIG) as unknown as Record<string, unknown>;
  for (const [k, v] of Object.entries(overrides)) {
    if (v && typeof v === 'object') {
      base[k] = { ...(base[k] as object), ...v };
    } else if (v !== undefined) {
      base[k] = v;
    }
  }
  const cfg = base as unknown as ArenaConfig;
  if (cfg.chaos) {
    const rng = new Rng(mixSeed(seed, 'chaos'));
    const effects = [
      () => { cfg.damageScale *= 1.6; },
      () => { cfg.pickup.interval = 90; cfg.pickup.max = 4; },
      () => { cfg.zone.startTick = 300; cfg.zone.endTick = 1500; },
      () => { cfg.crateDensity = 7; },
    ];
    const first = rng.int(0, effects.length - 1);
    effects[first]();
    effects.splice(first, 1);
    rng.pick(effects)();
    cfg.crowdJamTick = 30 * 20;
  }
  return cfg;
}
