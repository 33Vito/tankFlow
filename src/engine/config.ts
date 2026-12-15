/**
 * The rulebook. Every number that shapes a match lives here so that
 * rule variants ("fast bullets", "no zone") are just config overrides,
 * and a (config, seed, entrants) triple fully determines a match.
 * Distances are in tiles, times in ticks (30 ticks = 1 second).
 */
export interface ArenaConfig {
  cols: number;
  rows: number;
  ticksPerSecond: number;
  maxTicks: number;
  /** Brains are consulted every N ticks (same decision rate for everyone). */
  thinkEvery: number;
  /** Number of mirrored obstacle blocks per quadrant. */
  obstacleDensity: number;
  tank: {
    radius: number;
    maxSpeed: number; // tiles per tick
    turnRate: number; // radians per tick
    turretTurnRate: number; // radians per tick
    maxHp: number;
    fireCooldown: number; // ticks
  };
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
    interval: 240,
    max: 2,
    heal: 30,
    radius: 0.35,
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

export function makeConfig(overrides: ConfigOverrides = {}): ArenaConfig {
  const base = structuredClone(DEFAULT_CONFIG) as unknown as Record<string, unknown>;
  for (const [k, v] of Object.entries(overrides)) {
    if (v && typeof v === 'object') {
      base[k] = { ...(base[k] as object), ...v };
    } else if (v !== undefined) {
      base[k] = v;
    }
  }
  return base as unknown as ArenaConfig;
}
