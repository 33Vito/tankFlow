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
  /** Fire if the cannon is cooled down. */
  fire: boolean;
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
}

export interface BulletView {
  id: number;
  owner: number;
  x: number;
  y: number;
  vx: number;
  vy: number;
}

export interface PickupView {
  id: number;
  x: number;
  y: number;
}

export interface ZoneView {
  cx: number;
  cy: number;
  radius: number;
  shrinking: boolean;
}

/** Static map knowledge. Tiles are unit squares; tile (c, r) spans [c, c+1) x [r, r+1). */
export interface ArenaMap {
  cols: number;
  rows: number;
  /** Row-major; 1 = wall. */
  walls: Uint8Array;
  spawns: Vec[];
}

export interface Observation {
  tick: number;
  self: TankView;
  /** Living opponents. */
  enemies: TankView[];
  bullets: BulletView[];
  pickups: PickupView[];
  zone: ZoneView;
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
  create(params?: P): Brain;
}

/** One participant in a match. */
export interface Entrant {
  factory: BrainFactory<any>;
  params?: unknown;
  /** Override display name (e.g. "Darwin (gen 12)"). */
  name?: string;
}

// ---------------------------------------------------------------------------
// Events, frames, results
// ---------------------------------------------------------------------------

export type GameEvent =
  | { type: 'shot'; tick: number; tank: number; bullet: number }
  | { type: 'hit'; tick: number; shooter: number; victim: number; damage: number; hpLeft: number }
  | { type: 'kill'; tick: number; killer: number | null; victim: number; cause: 'shell' | 'zone' }
  | { type: 'nearMiss'; tick: number; shooter: number; tank: number; distance: number }
  | { type: 'pickup'; tick: number; tank: number; healed: number; hp: number }
  | { type: 'pickupSpawn'; tick: number; pickup: number; x: number; y: number }
  | { type: 'zoneStart'; tick: number }
  | { type: 'brainError'; tick: number; tank: number; message: string }
  | { type: 'end'; tick: number; winner: number | null; reason: MatchEndReason };

export type MatchEndReason = 'elimination' | 'timeout' | 'draw';

export interface TankStats {
  shots: number;
  hits: number;
  damageDealt: number;
  damageTaken: number;
  kills: number;
  pickups: number;
  distance: number;
}

/** Snapshot of one tick, enough to render and narrate it. */
export interface Frame {
  tick: number;
  tanks: TankView[];
  bullets: BulletView[];
  pickups: PickupView[];
  zone: ZoneView;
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
  stats: TankStats;
}

export interface MatchResult {
  seed: number;
  winner: number | null;
  reason: MatchEndReason;
  ticks: number;
  tanks: TankSummary[];
  /** Fingerprint of the final state, for determinism checks. */
  hash: string;
}
