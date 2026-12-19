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
  /**
   * Mutators (stackable rule twists, see src/modes/mutators.ts) compile down
   * to these knobs. 1 / 0 / false everywhere means "no mutator".
   */
  mutators: string[];
  tune: {
    /** Multiplies every chassis' top speed. */
    speed: number;
    /** Multiplies hull and turret turn rates. */
    turn: number;
    /** Multiplies every weapon's cooldown (0.5 = twice the fire rate). */
    cooldown: number;
    /** Multiplies projectile speed. */
    bulletSpeed: number;
    /** Multiplies projectile lifetime. */
    bulletLife: number;
    /** Extra wall bounces for shells and ricochet slugs. */
    extraBounces: number;
    /** Multiplies every chassis' max HP. */
    hp: number;
  };
  /**
   * Fog of war. Brains see rivals only inside `radius` tiles, or for
   * `revealTicks` after the rival fires (muzzle flash). Otherwise they get
   * the rival's last known position (TankView.seen says how old it is).
   */
  fog: {
    enabled: boolean;
    radius: number;
    revealTicks: number;
  };
  /** Orbital meteors: telegraphed area strikes that hurt everyone and smash crates. */
  meteors: {
    enabled: boolean;
    /** Ticks between salvos (first salvo at this tick). */
    interval: number;
    /** Ticks of warning before impact. */
    telegraph: number;
    /** Strikes per salvo. */
    count: number;
    radius: number;
    damage: number;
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
  mutators: [],
  tune: {
    speed: 1,
    turn: 1,
    cooldown: 1,
    bulletSpeed: 1,
    bulletLife: 1,
    extraBounces: 0,
    hp: 1,
  },
  fog: {
    enabled: false,
    radius: 5,
    revealTicks: 18,
  },
  meteors: {
    enabled: false,
    interval: 150,
    telegraph: 45,
    count: 3,
    radius: 1.3,
    damage: 32,
  },
  zone: {
    enabled: true,
    startTick: 30 * 60,
    endTick: 30 * 95,
    minRadius: 2.5,
    damagePerTick: 0.25,
  },
};

type DeepPartial<T> = { [K in keyof T]?: T[K] extends readonly unknown[] ? T[K] : T[K] extends object ? DeepPartial<T[K]> : T[K] };
export type ConfigOverrides = DeepPartial<ArenaConfig>;

export function makeConfig(overrides: ConfigOverrides = {}): ArenaConfig {
  const base = structuredClone(DEFAULT_CONFIG) as unknown as Record<string, unknown>;
  for (const [k, v] of Object.entries(overrides)) {
    if (Array.isArray(v)) {
      base[k] = [...v];
    } else if (v && typeof v === 'object') {
      base[k] = { ...(base[k] as object), ...v };
    } else if (v !== undefined) {
      base[k] = v;
    }
  }
  return base as unknown as ArenaConfig;
}
