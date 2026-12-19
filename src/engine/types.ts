export type Dir = "N" | "E" | "S" | "W";
export type Move = Dir | "stay";
export type ModeId = "shatter" | "vice" | "beacon" | "fog";
export type AmmoKind = "slug" | "spread" | "arc" | "trap" | "beam" | "homing";
export type Tile = 0 | 1 | 2;

export interface Point {
  x: number;
  y: number;
}

export interface Kit {
  id: string;
  hp: number;
  armor: number;
  moveEvery: number;
  cooldown: number;
  scale: number;
  ammo: AmmoKind;
  weapon: string;
  color: string;
}

export interface ThoughtOption {
  label: string;
  score: number;
  chosen?: boolean;
}

export interface ThoughtVector {
  dx: number;
  dy: number;
  label: string;
}

export interface ThoughtHeat {
  x: number;
  y: number;
  value: number;
}

/** Glass-box self-explanation. Only `intent` is required. Never read by physics. */
export interface Thought {
  intent: string;
  state?: string;
  path?: Point[];
  aim?: Point | null;
  targetId?: string | null;
  vectors?: ThoughtVector[];
  heat?: ThoughtHeat[];
  options?: ThoughtOption[];
  shotPath?: Point[];
}

export interface Action {
  move: Move;
  face?: Dir;
  fire: boolean;
  thought: Thought;
}

export interface PublicTank {
  id: string;
  name: string;
  color: string;
  x: number;
  y: number;
  dir: Dir;
  hp: number;
  maxHp: number;
  cooldown: number;
  score: number;
  scrambled: number;
  overcharge: number;
  ammo: AmmoKind;
  scale: number;
  weapon: string;
  kitId: string;
}

export interface PublicBullet {
  ownerId: string;
  x: number;
  y: number;
  dir: Dir;
  kind: string;
}

export interface Observation {
  self: PublicTank;
  enemies: PublicTank[];
  bullets: PublicBullet[];
  mines: { x: number; y: number; ownerId: string }[];
  crates: Point[];
  grid: number[][];
  width: number;
  height: number;
  tick: number;
  mode: ModeId;
  stormInset: number;
  rng: () => number;
}

export interface BrainMeta {
  id: string;
  name: string;
  title: string;
  algorithm: string;
  motto: string;
  color: string;
  kitId: string;
  lesson: string;
}

export interface Brain {
  meta: BrainMeta;
  think: (obs: Observation) => Action;
}

export type BrainFactory = (opts: { seed: number; slot: number; rng: () => number }) => Brain;

export interface TankState extends PublicTank {
  slot: number;
  alive: boolean;
  kills: number;
  armor: number;
  moveEvery: number;
  kitCooldown: number;
  moveWait: number;
  lastMove: Move;
  thought: Thought;
}

export interface BulletState {
  id: string;
  ownerId: string;
  x: number;
  y: number;
  dir: Dir;
  kind: string;
  bounces: number;
  life: number;
  targetId: string | null;
  alive: boolean;
  fresh: boolean;
}

export interface MineState {
  id: string;
  ownerId: string;
  x: number;
  y: number;
  armed: boolean;
  dmg: number;
}

export interface ArcState {
  id: string;
  ownerId: string;
  x: number;
  y: number;
  delay: number;
  dmg: number;
}

export interface MatchEvent {
  tick: number;
  type: string;
  text: string;
  tankId?: string;
  targetId?: string;
  x?: number;
  y?: number;
  dir?: Dir;
}

export interface MatchState {
  seed: number;
  mode: ModeId;
  tick: number;
  phase: "running" | "over";
  winnerId: string | null;
  width: number;
  height: number;
  grid: number[][];
  tanks: TankState[];
  bullets: BulletState[];
  mines: MineState[];
  arcs: ArcState[];
  crates: Point[];
  stormInset: number;
  jamTick: number;
  surgeTick: number;
  dropTick: number;
  nextBulletId: number;
}

export interface Match {
  state: MatchState;
  brains: Brain[];
  events: MatchEvent[];
  worldRng: () => number;
  brainRngs: Array<() => number>;
  pilotLog: Array<{ tick: number; move: Move; face?: Dir; fire: boolean }>;
}

export interface MatchConfig {
  seed?: number;
  mode?: string;
  loadout?: string[];
  jamTick?: number;
}
