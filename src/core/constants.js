/**
 * Core simulation constants and JSDoc type definitions for tankFlow: Mindfield.
 * Zero DOM dependencies — runs identically in Node.js and browsers.
 */

/** @typedef {0 | 1 | 2} TileType */

/**
 * @typedef {object} Vec2
 * @property {number} x
 * @property {number} y
 */

/**
 * @typedef {object} DeterministicRng
 * @property {() => number} next - Uniform float in [0, 1)
 * @property {(min: number, max: number) => number} range - Uniform float in [min, max)
 * @property {(min: number, maxInclusive: number) => number} int - Uniform integer in [min, maxInclusive]
 * @property {(probability: number) => boolean} chance - Bernoulli trial
 * @property {<T>(items: readonly T[]) => T} pick - Uniform pick from non-empty array
 * @property {<T>(items: readonly T[]) => T[]} shuffle - Deterministic Fisher-Yates copy
 */

/**
 * @typedef {object} StrategyManifest
 * @property {string} id
 * @property {string} name
 * @property {string} paradigm
 * @property {string} tagline
 * @property {string} color
 * @property {string} version
 */

/**
 * @typedef {object} VisibleEnemy
 * @property {string} id
 * @property {number} x
 * @property {number} y
 * @property {number} vx
 * @property {number} vy
 * @property {number} heading
 * @property {number} turretAngle
 * @property {number} hp
 * @property {number} distance
 * @property {number} bearing
 */

/**
 * @typedef {object} VisibleProjectile
 * @property {number} id
 * @property {string} ownerId
 * @property {number} x
 * @property {number} y
 * @property {number} vx
 * @property {number} vy
 * @property {number} ttl
 */

/**
 * @typedef {object} VisiblePickup
 * @property {number} id
 * @property {'heal' | 'overcharge'} kind
 * @property {number} x
 * @property {number} y
 */

/**
 * @typedef {(
 *   | { type: 'shot_heard'; x: number; y: number; tick: number }
 *   | { type: 'wall_broken'; col: number; row: number; tick: number }
 *   | { type: 'hit_taken'; fromAngle: number; damage: number; tick: number }
 *   | { type: 'tank_destroyed'; tankId: string; x: number; y: number; tick: number }
 * )} TankRecentEvent
 */

/**
 * @typedef {object} TankObservation
 * @property {number} tick
 * @property {number} dt
 * @property {boolean} collectDebug
 * @property {{
 *   width: number,
 *   height: number,
 *   tileSize: number,
 *   cols: number,
 *   rows: number,
 *   tiles: Readonly<Uint8Array>,
 *   brickHp: Readonly<Uint8Array>,
 *   storm: { x: number, y: number, radius: number, shrinkRate: number }
 * }} arena
 * @property {{
 *   id: string,
 *   x: number, y: number,
 *   vx: number, vy: number,
 *   heading: number,
 *   turretAngle: number,
 *   hp: number, maxHp: number,
 *   ammo: number, maxAmmo: number,
 *   fireCooldown: number,
 *   radarRange: number
 * }} self
 * @property {readonly VisibleEnemy[]} visibleEnemies
 * @property {readonly VisibleProjectile[]} visibleProjectiles
 * @property {readonly VisiblePickup[]} pickups
 * @property {readonly TankRecentEvent[]} recentEvents
 */

/**
 * @typedef {object} MindRayOverlay
 * @property {string} [intentLabel]
 * @property {readonly { points: readonly Vec2[], style: 'planned' | 'ghost' | 'orbit', score?: number }[]} [paths]
 * @property {readonly { col: number, row: number, weight: number, kind: 'explored' | 'frontier' | 'belief' | 'danger' | 'safe' }[]} [tiles]
 * @property {readonly { x: number, y: number, dx: number, dy: number, kind: 'attract' | 'repel' | 'net' | 'aim' }[]} [vectors]
 * @property {readonly { x: number, y: number, radius?: number, label?: string, kind: 'target' | 'intercept' | 'trap' }[]} [markers]
 */

/**
 * @typedef {object} TankAction
 * @property {number} throttle - Clamped to [-1, 1]
 * @property {number} turn - Chassis turn rate fraction [-1, 1]
 * @property {number} [turretTurn] - Relative turret turn [-1, 1]
 * @property {number | null} [aimAngle] - Desired world angle in radians
 * @property {boolean} fire
 * @property {MindRayOverlay} [debug] - Pure spectator overlay; never read by physics
 */

/**
 * @typedef {object} TankStrategy
 * @property {Readonly<StrategyManifest>} manifest
 * @property {(config: { tankId: string, arenaCols: number, arenaRows: number, tileSize: number }) => void} [init]
 * @property {(obs: Readonly<TankObservation>, rng: DeterministicRng) => TankAction} decide
 */

/** @type {0} */
export const TILE_EMPTY = 0;
/** @type {1} */
export const TILE_STEEL = 1;
/** @type {2} */
export const TILE_BRICK = 2;

export const TICK_RATE = 30;
export const DT = 1 / TICK_RATE;
export const DEFAULT_MAX_TICKS = 1800; // 60 seconds at 30 Hz
export const DEFAULT_STORM_START_TICK = 600; // 20 seconds

export const ARENA_COLS = 24;
export const ARENA_ROWS = 16;
export const TILE_SIZE = 40;
export const ARENA_WIDTH = ARENA_COLS * TILE_SIZE; // 960
export const ARENA_HEIGHT = ARENA_ROWS * TILE_SIZE; // 640

// Identical tank chassis stats (strict hardware parity)
export const TANK_RADIUS = 14;
export const TANK_MAX_HP = 100;
export const TANK_MAX_SPEED = 145; // world units / sec
export const TANK_REVERSE_FACTOR = 0.65;
export const TANK_TURN_RATE = 3.6; // rad / sec
export const TANK_TURRET_RATE = 5.2; // rad / sec
export const TANK_MAX_AMMO = 5;
export const TANK_FIRE_COOLDOWN = 14; // ticks (~0.47s)
export const TANK_AMMO_REGEN_TICKS = 24; // ticks per shell (~0.8s)
export const TANK_MUZZLE_OFFSET = TANK_RADIUS + 5;

// Projectile parameters
export const BULLET_SPEED = 420; // world units / sec (14 px/tick)
export const BULLET_RADIUS = 4;
export const BULLET_DAMAGE = 25;
export const BULLET_OVERCHARGE_DAMAGE = 35;
export const BULLET_TTL = 75; // ticks (2.5s)

// Destructible brick walls
export const BRICK_MAX_HP = 50; // 2 standard hits to breach

// Pickups
export const PICKUP_RADIUS = 13;
export const PICKUP_HEAL_AMOUNT = 30;
export const PICKUP_OVERCHARGE_TICKS = 180; // 6s
export const PICKUP_SPAWN_INTERVAL = 180; // every 6s
export const MAX_ACTIVE_PICKUPS = 3;

// Storm ring
export const STORM_MIN_RADIUS = 24;
export const STORM_DAMAGE_PER_SEC = 18;
export const STORM_DAMAGE_PER_TICK = STORM_DAMAGE_PER_SEC * DT;

// Perception & acoustic events
export const SHOT_HEARING_RANGE = 680;
export const DEFAULT_FOG_RADIUS = 280;
export const RECENT_EVENT_WINDOW = 18; // ticks kept in tank observation buffer

export const SIM_VERSION = '0.1.0';
