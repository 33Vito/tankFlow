import type { ArenaConfig } from './config';
import type { Vec } from './geometry';
import type { Rng } from './rng';

// ---------------------------------------------------------------------------
// The brain contract. This is the whole API a new algorithm has to implement.
// ---------------------------------------------------------------------------

/** What a tank does for the next `thinkEvery` ticks. All values are clamped. */
export interface Action {
  /** -1 (full reverse) .. 1 (full forward) along the hull heading. */
  move: number;
  /** -1 (counter-clockwise) .. 1 (clockwise) hull rotation. */
  turn: number;
  /** -1 .. 1 turret rotation, relative to the world. */
  aim: number;
  /** Fire if the weapon is cooled down (lasers start charging). */
  fire: boolean;
  /**
   * Optional range in tiles for indirect-fire weapons (the mortar lands its
   * shell this far along the turret direction). Ignored by direct-fire weapons.
   */
  range?: number;
}

// ---------------------------------------------------------------------------
// v2: chassis and weapons. Every brain drives its own kind of tank.
// ---------------------------------------------------------------------------

export type WeaponKind = 'cannon' | 'ricochet' | 'shotgun' | 'homing' | 'laser' | 'mortar' | 'flamer' | 'chaos';
export type ProjectileKind = 'shell' | 'ricochet' | 'pellet' | 'missile' | 'mortar' | 'flame';
/** What dealt a hit: a weapon, an EMP pulse or the zone. */
export type DamageSource = WeaponKind | 'emp' | 'zone' | 'meteor';

/** The physical tank a brain drives. Distances in tiles, times in ticks. */
export interface Chassis {
  /** Display name, e.g. "Bulwark". */
  name: string;
  radius: number;
  /** Tiles per tick. */
  maxSpeed: number;
  /** Hull radians per tick. */
  turnRate: number;
  /** Turret radians per tick. */
  turretTurnRate: number;
  maxHp: number;
  /** Frontal armour: fraction of damage absorbed from hits within ±60° of the hull's nose (0..0.9). */
  armor: number;
  weapon: WeaponKind;
}

/** One alternative the brain considered, with its score. */
export interface ThoughtOption {
  label: string;
  score: number;
  chosen?: boolean;
  /** Optional extra detail, e.g. the opponent's worst-case reply in minimax. */
  note?: string;
}

/** A labelled force or direction, relative to the tank's position. */
export interface ThoughtVector {
  dx: number;
  dy: number;
  label: string;
  color?: string;
}

/**
 * The "glass box": a brain's self-explanation for its current decision.
 * Only `intent` is required, but the more a brain fills in, the more the
 * spectator layer can show (paths, alternatives, forces, moods, states).
 */
export interface Thought {
  /** One plain-language sentence: what am I doing and why. */
  intent: string;
  /** Short state label shown on the tank badge, e.g. "ENGAGE". */
  state?: string;
  /** Id of the tank this brain is focused on. */
  targetId?: number;
  /** Planned route (world coordinates). */
  path?: Vec[];
  /** Where the cannon is trying to put a shell. */
  aimPoint?: Vec;
  /** Forces or directions (potential fields, dodge vectors...). */
  vectors?: ThoughtVector[];
  /** Alternatives weighed, with scores (utility, minimax values, target ranking...). */
  options?: ThoughtOption[];
  /** 0..1 gauges: moods, personality traits, genome weights. */
  gauges?: Record<string, number>;
  /** Predicted future positions (e.g. minimax lookahead), drawn as ghosts. */
  ghosts?: { x: number; y: number; label: string; color?: string }[];
  /** For state machines: all states, plus why we last switched. */
  fsm?: { states: string[]; current: string; transition?: string };
  /** Predicted shot trajectory (ricochet bank shots, laser line, mortar landing). */
  shotPath?: Vec[];
  /** Small search tree to draw (minimax): root children with their own replies. */
  tree?: { label: string; score: number; chosen?: boolean; replies: { label: string; score: number; worst?: boolean }[] }[];
}

export interface Decision {
  action: Action;
  thought: Thought;
}

/** Read-only view of a tank, as seen by brains and renderers. */
export interface TankView {
  id: number;
  name: string;
  brainId: string;
  x: number;
  y: number;
  heading: number;
  turret: number;
  vx: number;
  vy: number;
  hp: number;
  alive: boolean;
  cooldown: number;
  lastHitBy: number | null;
  /** v2: the tank's chassis (size, speed, armour, weapon). Shared, read-only. */
  spec: Readonly<Chassis>;
  /** Tanks on the same team never damage each other (FFA: everyone is their own team). */
  team: number;
  /** Laser charge: ticks until the beam fires (0 = not charging). Visible to everyone: it is a telegraph. */
  charge: number;
  /** Ticks left scrambled by an EMP (its brain is offline). */
  jammed: number;
  /** King of the Hill: ticks spent holding the hill alone. */
  score: number;
  /** Boss mode: this is the giant. */
  boss: boolean;
  /**
   * Fog of war only: set when this is a remembered contact, not a live one.
   * The tick it was last seen; x/y/hp are from then.
   */
  seen?: number;
}

/** Meteors mutator: a telegraphed strike. */
export interface MeteorView {
  id: number;
  x: number;
  y: number;
  radius: number;
  /** Ticks until impact. */
  eta: number;
}

export interface BulletView {
  id: number;
  owner: number;
  x: number;
  y: number;
  vx: number;
  vy: number;
  kind: ProjectileKind;
  damage: number;
  /** Mortar only: landing point and ticks until impact (flies over walls). */
  tx?: number;
  ty?: number;
  eta?: number;
  /** Mortar only: 0..1 progress of the flight (for drawing the arc). */
  t?: number;
  /** Ricochet only: wall bounces left. */
  bounces?: number;
}

export type PickupKind = 'repair' | 'emp';

export interface PickupView {
  id: number;
  x: number;
  y: number;
  kind: PickupKind;
}

export interface HillView {
  x: number;
  y: number;
  radius: number;
  /** Tank holding it alone this tick, or null (empty or contested). */
  holder: number | null;
  contested: boolean;
  /** Ticks needed to win. */
  goal: number;
}

export interface ZoneView {
  cx: number;
  cy: number;
  radius: number;
  shrinking: boolean;
}

/** Map knowledge. Tiles are unit squares; tile (c, r) spans [c, c+1) x [r, r+1). */
export interface ArenaMap {
  cols: number;
  rows: number;
  /** Row-major; 0 = floor, 1 = wall, 2 = crate (destructible: becomes floor when shot apart). */
  walls: Uint8Array;
  spawns: Vec[];
  /** Procedural layout family, e.g. "pillars" (render + commentary only). */
  layout?: string;
}

export interface Observation {
  tick: number;
  self: TankView;
  /** Living opponents (other teams). */
  enemies: TankView[];
  /** Living teammates (boss mode swarm). */
  allies: TankView[];
  bullets: BulletView[];
  pickups: PickupView[];
  zone: ZoneView;
  /** King of the Hill objective, if this mode has one. */
  hill: HillView | null;
  /** Incoming meteor strikes (Meteors mutator), so brains can get out of the way. */
  meteors: MeteorView[];
  map: ArenaMap;
  config: ArenaConfig;
  /** Events since this brain last thought (hits, kills, pickups...). */
  recentEvents: GameEvent[];
}

export interface BrainContext {
  /** The ONLY permitted source of randomness for a brain (Math.random is banned). */
  rng: Rng;
  tankId: number;
}

export interface Brain {
  think(obs: Observation, ctx: BrainContext): Decision;
}

/** Plain-language teaching hooks used by the commentator. */
export interface BrainLessons {
  /** One-liner shown in intros: how this algorithm thinks. */
  style: string;
  /** Said when this brain scores a kill. */
  onKill?: string;
  /** Said when this brain dies: the algorithm's characteristic weakness. */
  onDeath?: string;
  /** Said when this brain is stuck in place. */
  onStuck?: string;
}

export interface BrainFactory<P = unknown> {
  /** Stable id, used in URLs and leagues. */
  id: string;
  /** Character name shown to spectators. */
  name: string;
  /** Algorithm family, e.g. "A* pathfinding". */
  algorithm: string;
  /** Short plain-language description. */
  description: string;
  color: string;
  lessons: BrainLessons;
  /** v2: the tank this brain drives. Omit for the standard v1 tank + cannon. */
  chassis?: Chassis;
  create(params?: P): Brain;
}

/** One participant in a match. */
export interface Entrant {
  factory: BrainFactory<any>;
  params?: unknown;
  /** Override display name (e.g. "Darwin (gen 12)"). */
  name?: string;
  /** Override the brain's chassis (human pilots pick one; "classic" rules use the v1 tank). */
  chassis?: Chassis;
}

// ---------------------------------------------------------------------------
// Events, frames, results
// ---------------------------------------------------------------------------

export type GameEvent =
  | { type: 'shot'; tick: number; tank: number; bullet: number; weapon: WeaponKind }
  | { type: 'hit'; tick: number; shooter: number; victim: number; damage: number; hpLeft: number; weapon: DamageSource; armored: boolean }
  | { type: 'kill'; tick: number; killer: number | null; victim: number; cause: 'weapon' | 'zone' | 'meteor'; weapon?: DamageSource }
  | { type: 'nearMiss'; tick: number; shooter: number; tank: number; distance: number }
  | { type: 'pickup'; tick: number; tank: number; kind: PickupKind; healed: number; hp: number }
  | { type: 'pickupSpawn'; tick: number; pickup: number; x: number; y: number; kind: PickupKind }
  | { type: 'zoneStart'; tick: number }
  | { type: 'brainError'; tick: number; tank: number; message: string }
  | { type: 'charge'; tick: number; tank: number }
  | { type: 'beam'; tick: number; tank: number; x0: number; y0: number; x1: number; y1: number; victim: number | null }
  | { type: 'blast'; tick: number; owner: number; x: number; y: number; radius: number }
  | { type: 'bounce'; tick: number; bullet: number; x: number; y: number }
  | { type: 'crateHit'; tick: number; tile: number; hp: number }
  | { type: 'crateBreak'; tick: number; tile: number; x: number; y: number }
  | { type: 'emp'; tick: number; tank: number; x: number; y: number; radius: number; jammed: number[] }
  | { type: 'hill'; tick: number; holder: number | null; contested: boolean }
  | { type: 'meteorWarn'; tick: number; meteor: number; x: number; y: number; eta: number }
  | { type: 'meteor'; tick: number; meteor: number; x: number; y: number; radius: number; victims: number[] }
  | { type: 'end'; tick: number; winner: number | null; reason: MatchEndReason; team?: number };

export type MatchEndReason = 'elimination' | 'timeout' | 'draw' | 'hill';

export interface TankStats {
  shots: number;
  hits: number;
  damageDealt: number;
  damageTaken: number;
  kills: number;
  pickups: number;
  distance: number;
  /** Damage soaked by frontal armour. */
  armored: number;
}

/** Snapshot of one tick, enough to render and narrate it. */
export interface Frame {
  tick: number;
  tanks: TankView[];
  bullets: BulletView[];
  pickups: PickupView[];
  zone: ZoneView;
  hill: HillView | null;
  /** Incoming meteor strikes (empty unless the Meteors mutator is on). */
  meteors: MeteorView[];
  /** Fog of war only: per tank id, the stale contacts its brain is chasing (null when fog is off). */
  fog: ({ id: number; x: number; y: number; seen: number }[] | null)[] | null;
  /** Map tiles at this tick (shared between frames until a crate breaks). */
  walls: Uint8Array;
  /** Crate HP per tile (shared between frames until a crate is hit). */
  crateHp: Uint8Array;
  /** Latest thought per tank id (may be shared between frames). */
  thoughts: (Thought | null)[];
  events: GameEvent[];
}

export interface TankSummary {
  id: number;
  name: string;
  brainId: string;
  hp: number;
  alive: boolean;
  deathTick: number | null;
  killedBy: number | null;
  placement: number;
  team: number;
  score: number;
  stats: TankStats;
}

export interface MatchResult {
  seed: number;
  /** Winning tank (in team modes: the best-placed survivor of the winning team). */
  winner: number | null;
  /** Winning team (equals the winner's team), or null for a draw. */
  winnerTeam: number | null;
  reason: MatchEndReason;
  ticks: number;
  tanks: TankSummary[];
  /** Fingerprint of the final state, for determinism checks. */
  hash: string;
}
