import { fireKit, hitTank, occupant, stepArcs, stepBullets, stepMines, visibleTo } from "./combat";
import { DIRS, DIR_LIST, blocked } from "./geo";
import { kitFor } from "./kits";
import { mapForMode } from "./map";
import { BEACON_WIN, inStorm, isBeaconCell, parseMode, tickCap } from "./modes";
import { fnv1a, mixSeed, mulberry32 } from "./rng";
import type {
  Action,
  Brain,
  Dir,
  Match,
  MatchConfig,
  MatchEvent,
  MatchState,
  Move,
  Observation,
  PublicTank,
  Thought,
} from "./types";

const IDLE: Thought = { intent: "Holding.", state: "IDLE", path: [], targetId: null };

export const DEFAULT_LOADOUT = ["path", "flow", "blitz", "mini"];

export function normalizeAction(raw: Partial<Action> | null | undefined): Action {
  const move: Move = raw && (raw.move === "stay" || DIR_LIST.includes(raw.move as Dir)) ? (raw.move as Move) : "stay";
  const face = raw && raw.face && DIR_LIST.includes(raw.face) ? raw.face : undefined;
  const fire = Boolean(raw && raw.fire);
  const thought = raw?.thought ?? IDLE;
  return {
    move,
    face,
    fire,
    thought: {
      intent: String(thought.intent || "Holding.").slice(0, 160),
      state: thought.state ? String(thought.state).slice(0, 24) : undefined,
      path: Array.isArray(thought.path)
        ? thought.path
            .filter((p) => p && Number.isFinite(p.x) && Number.isFinite(p.y))
            .slice(0, 40)
            .map((p) => ({ x: p.x | 0, y: p.y | 0 }))
        : [],
      aim: thought.aim && Number.isFinite(thought.aim.x) ? { x: thought.aim.x | 0, y: thought.aim.y | 0 } : null,
      targetId: thought.targetId ? String(thought.targetId) : null,
      vectors: Array.isArray(thought.vectors) ? thought.vectors.slice(0, 8) : [],
      heat: Array.isArray(thought.heat) ? thought.heat.slice(0, 48) : [],
      options: Array.isArray(thought.options) ? thought.options.slice(0, 8) : [],
      shotPath: Array.isArray(thought.shotPath)
        ? thought.shotPath.slice(0, 24).map((p) => ({ x: p.x | 0, y: p.y | 0 }))
        : [],
    },
  };
}

function publicTank(t: MatchState["tanks"][number]): PublicTank {
  return {
    id: t.id,
    name: t.name,
    color: t.color,
    x: t.x,
    y: t.y,
    dir: t.dir,
    hp: t.hp,
    maxHp: t.maxHp,
    cooldown: t.cooldown,
    score: t.score,
    scrambled: t.scrambled,
    overcharge: t.overcharge,
    ammo: t.ammo,
    scale: t.scale,
    weapon: t.weapon,
    kitId: t.kitId,
  };
}

export function makeObservation(state: MatchState, tankId: string, rng: () => number): Observation {
  const self = state.tanks.find((t) => t.id === tankId)!;
  const fogged = self.scrambled > 0;
  return {
    self: publicTank(self),
    enemies: state.tanks
      .filter((t) => t.alive && t.id !== tankId)
      .filter((t) => !fogged && visibleTo(state, self, t))
      .map(publicTank),
    bullets: state.bullets
      .filter((b) => b.alive)
      .filter((b) => state.mode !== "fog" || visibleTo(state, self, b))
      .map((b) => ({ ownerId: b.ownerId, x: b.x, y: b.y, dir: b.dir, kind: b.kind })),
    mines: state.mines.map((m) => ({ x: m.x, y: m.y, ownerId: m.ownerId })),
    crates: state.crates.map((c) => ({ x: c.x, y: c.y })),
    grid: state.grid.map((row) => row.slice()),
    width: state.width,
    height: state.height,
    tick: state.tick,
    mode: state.mode,
    stormInset: state.stormInset,
    rng,
  };
}

function resolveMoves(state: MatchState, desired: Map<string, { x: number; y: number }>): void {
  const living = state.tanks.filter((t) => t.alive);
  const dest = new Map<string, { x: number; y: number }>();
  for (const t of living) {
    const want = desired.get(t.id) || { x: t.x, y: t.y };
    dest.set(t.id, blocked(state.grid, want.x, want.y) ? { x: t.x, y: t.y } : want);
  }
  let changed = true;
  while (changed) {
    changed = false;
    const owners = new Map<string, string[]>();
    for (const t of living) {
      const d = dest.get(t.id)!;
      const k = `${d.x},${d.y}`;
      const list = owners.get(k) || [];
      list.push(t.id);
      owners.set(k, list);
    }
    for (const ids of owners.values()) {
      if (ids.length < 2) continue;
      for (const id of ids) {
        const t = living.find((x) => x.id === id)!;
        const d = dest.get(id)!;
        if (d.x !== t.x || d.y !== t.y) {
          dest.set(id, { x: t.x, y: t.y });
          changed = true;
        }
      }
    }
  }
  for (const t of living) {
    const d = dest.get(t.id)!;
    t.x = d.x;
    t.y = d.y;
  }
}

function pickEmpty(state: MatchState, rng: () => number, occupied: Set<string>) {
  const cells: { x: number; y: number }[] = [];
  for (let y = 1; y < state.height - 1; y += 1) {
    for (let x = 1; x < state.width - 1; x += 1) {
      if (state.grid[y][x] !== 0) continue;
      const key = `${x},${y}`;
      if (occupied.has(key)) continue;
      cells.push({ x, y });
    }
  }
  if (!cells.length) return null;
  return cells[Math.floor(rng() * cells.length)];
}

function placeCrates(state: MatchState, rng: () => number, count: number): void {
  const occupied = new Set(state.tanks.map((t) => `${t.x},${t.y}`));
  for (const c of state.crates) occupied.add(`${c.x},${c.y}`);
  for (let i = 0; i < count; i += 1) {
    const cell = pickEmpty(state, rng, occupied);
    if (!cell) break;
    state.crates.push(cell);
    occupied.add(`${cell.x},${cell.y}`);
  }
}

function applyMode(state: MatchState, events: MatchEvent[], worldRng: () => number): void {
  const stormEvery = state.mode === "vice" ? 24 : 20;
  const stormStart = state.mode === "vice" ? 1 : state.mode === "fog" ? 70 : 140;
  if ((state.mode === "vice" || state.mode === "shatter" || state.mode === "fog") && state.tick >= stormStart && state.tick % stormEvery === 0 && state.stormInset < 4) {
    state.stormInset += 1;
    events.push({ tick: state.tick, type: "storm", text: `the vice closes to ${state.stormInset}` });
  }
  if (state.tick === state.surgeTick) {
    for (const t of state.tanks) t.cooldown = 0;
    events.push({ tick: state.tick, type: "surge", text: "crowd surge: every barrel is hot" });
  }
  if (state.jamTick > 0 && state.tick === state.jamTick) {
    for (const t of state.tanks) t.scrambled = Math.max(t.scrambled, 4);
    events.push({ tick: state.tick, type: "jam", text: "spectator jam: overlays white out" });
  }
  if (state.dropTick > 0 && state.tick === state.dropTick) {
    placeCrates(state, worldRng, 1);
    events.push({ tick: state.tick, type: "drop", text: "a crate falls from the stands" });
  }
  for (const tank of state.tanks) {
    if (!tank.alive) continue;
    if (state.stormInset > 0 && inStorm(state, tank.x, tank.y) && state.tick % 3 === 0) {
      hitTank(state, tank, "storm", events, 1);
    }
    if (state.mode === "beacon" && isBeaconCell(state, tank.x, tank.y)) {
      tank.score += 1;
      if (tank.score % 3 === 0 || tank.score >= BEACON_WIN) {
        events.push({
          tick: state.tick,
          type: "score",
          tankId: tank.id,
          text: `${tank.name} holds the beacon (${tank.score})`,
        });
      }
    }
    const crateIdx = state.crates.findIndex((c) => c.x === tank.x && c.y === tank.y);
    if (crateIdx >= 0) {
      tank.overcharge = 1;
      state.crates.splice(crateIdx, 1);
      events.push({
        tick: state.tick,
        type: "crate",
        tankId: tank.id,
        text: `${tank.name} overcharges the next round`,
      });
    }
  }
}

function checkEnd(state: MatchState, events: MatchEvent[]): void {
  const living = state.tanks.filter((t) => t.alive);
  if (state.mode === "beacon") {
    const byScore = [...state.tanks].sort((a, b) => b.score - a.score || b.kills - a.kills || a.slot - b.slot);
    if (byScore[0] && byScore[0].score >= BEACON_WIN) {
      state.phase = "over";
      state.winnerId = byScore[0].id;
      events.push({ tick: state.tick, type: "win", tankId: byScore[0].id, text: `${byScore[0].name} owns the beacon` });
      return;
    }
  }
  if (living.length === 1) {
    state.phase = "over";
    state.winnerId = living[0].id;
    events.push({ tick: state.tick, type: "win", tankId: living[0].id, text: `${living[0].name} holds the arena` });
    return;
  }
  if (living.length === 0 || state.tick >= tickCap(state)) {
    state.phase = "over";
    const ranked = [...state.tanks].sort(
      (a, b) => Number(b.alive) - Number(a.alive) || b.score - a.score || b.kills - a.kills || b.hp - a.hp || a.slot - b.slot,
    );
    state.winnerId = ranked[0] ? ranked[0].id : null;
    events.push({
      tick: state.tick,
      type: state.winnerId ? "win" : "draw",
      tankId: state.winnerId ?? undefined,
      text: ranked[0] ? `${ranked[0].name} wins the clock` : "draw, no one stands",
    });
  }
}

export function applyActions(state: MatchState, actions: Map<string, Action>, worldRng: () => number = () => 0.5): MatchEvent[] {
  const events: MatchEvent[] = [];
  if (state.phase !== "running") return events;
  state.tick += 1;
  const desired = new Map<string, { x: number; y: number }>();

  for (const tank of state.tanks) {
    if (!tank.alive) continue;
    const action = actions.get(tank.id) || normalizeAction(null);
    if (action.face) tank.dir = action.face;
    else if (action.move !== "stay") tank.dir = action.move;
    tank.thought = action.thought;
    if (tank.scrambled > 0) tank.scrambled -= 1;
    let move = action.move;
    const stride = state.mode === "vice" ? 1 : tank.moveEvery;
    if (stride > 1) {
      tank.moveWait += 1;
      if (tank.moveWait % stride !== 0) move = "stay";
    }
    tank.lastMove = move;
    if (action.fire && tank.cooldown === 0) fireKit(state, tank, events);
    if (move !== "stay") {
      const d = DIRS[move];
      desired.set(tank.id, { x: tank.x + d.x, y: tank.y + d.y });
    } else {
      desired.set(tank.id, { x: tank.x, y: tank.y });
    }
  }

  stepBullets(state, events);
  stepArcs(state, events);
  resolveMoves(state, desired);
  stepMines(state, events);

  for (const b of state.bullets) {
    if (!b.alive) continue;
    const here = occupant(state, b.x, b.y, b.ownerId);
    if (here) {
      b.alive = false;
      hitTank(state, here, b.ownerId, events, 1);
    }
  }
  state.bullets = state.bullets.filter((b) => b.alive);

  for (const tank of state.tanks) {
    if (tank.cooldown > 0) tank.cooldown -= 1;
  }

  applyMode(state, events, worldRng);
  checkEnd(state, events);
  return events;
}

export function fingerprint(state: MatchState): string {
  const tanks = state.tanks
    .map((t) => `${t.id}:${t.x},${t.y},${t.dir},${t.hp},${t.alive ? 1 : 0},${t.kills},${t.score},${t.scrambled}`)
    .join("|");
  const bullets = state.bullets
    .filter((b) => b.alive)
    .map((b) => `${b.x},${b.y},${b.dir},${b.kind},${b.ownerId}`)
    .join("|");
  const mines = state.mines.map((m) => `${m.x},${m.y},${m.ownerId}`).join("|");
  const crates = state.crates.map((c) => `${c.x},${c.y}`).join("|");
  const bricks = state.grid.flat().join("");
  return `${state.tick};${state.mode};${state.stormInset};${state.phase};${state.winnerId || "-"};${tanks};${bullets};${mines};${crates};${bricks}`;
}

export function eventHash(events: MatchEvent[]): string {
  return fnv1a(events.map((e) => `${e.tick}:${e.type}:${e.text}`).join("\n"));
}

export function cloneState(state: MatchState): MatchState {
  return structuredClone(state);
}

export function createMatch(config: MatchConfig, factories: Record<string, (opts: { seed: number; slot: number; rng: () => number }) => Brain>): Match {
  const seed = (config.seed ?? 42) >>> 0;
  const mode = parseMode(config.mode, seed);
  const loadout = (config.loadout && config.loadout.length >= 2 ? config.loadout : DEFAULT_LOADOUT).slice(0, 6);
  const board = mapForMode(mode);
  const n = Math.min(loadout.length, board.spawns.length);
  const worldRng = mulberry32(mixSeed(seed, "world"));
  const spawns = board.spawns.slice();
  for (let i = spawns.length - 1; i > 0; i -= 1) {
    const j = Math.floor(worldRng() * (i + 1));
    const tmp = spawns[i];
    spawns[i] = spawns[j];
    spawns[j] = tmp;
  }

  const brains: Brain[] = [];
  const brainRngs: Array<() => number> = [];
  const tanks: MatchState["tanks"] = [];
  for (let i = 0; i < n; i += 1) {
    const id = loadout[i];
    const factory = factories[id];
    if (!factory) throw new Error(`unknown brain ${id}`);
    const rng = mulberry32(mixSeed(seed, `brain:${i}:${id}`));
    brainRngs.push(rng);
    const brain = factory({ seed, slot: i, rng });
    brains.push(brain);
    const kit = kitFor(brain.meta.kitId);
    const spawn = spawns[i];
    tanks.push({
      id: `t${i + 1}`,
      slot: i,
      name: brain.meta.name,
      color: brain.meta.color || kit.color,
      x: spawn.x,
      y: spawn.y,
      dir: spawn.x < board.width / 2 ? "E" : "W",
      hp: kit.hp,
      maxHp: kit.hp,
      cooldown: 0,
      score: 0,
      scrambled: 0,
      overcharge: 0,
      ammo: kit.ammo,
      scale: kit.scale,
      weapon: kit.weapon,
      kitId: kit.id,
      alive: true,
      kills: 0,
      armor: kit.armor,
      moveEvery: kit.moveEvery,
      kitCooldown: kit.cooldown,
      moveWait: 0,
      lastMove: "stay",
      thought: { ...IDLE },
    });
  }

  const jamTick = Number(config.jamTick) | 0;
  const state: MatchState = {
    seed,
    mode,
    tick: 0,
    phase: "running",
    winnerId: null,
    width: board.width,
    height: board.height,
    grid: board.grid.map((row) => row.slice()),
    tanks,
    bullets: [],
    mines: [],
    arcs: [],
    crates: [],
    stormInset: 0,
    jamTick,
    surgeTick: 18 + Math.floor(worldRng() * 20),
    dropTick: mode === "fog" ? 12 + Math.floor(worldRng() * 16) : 0,
    nextBulletId: 1,
  };
  if (mode === "fog") placeCrates(state, worldRng, 2);

  return { state, brains, events: [], worldRng, brainRngs, pilotLog: [] };
}

export type PilotCommand = { move: Move; face?: Dir; fire: boolean } | null;

export function thinkAll(match: Match, pilot: PilotCommand = null): Map<string, Action> {
  const actions = new Map<string, Action>();
  match.state.tanks.forEach((tank, i) => {
    if (!tank.alive) return;
    const brain = match.brains[i];
    if (brain.meta.id === "pilot") {
      const cmd = pilot ?? { move: "stay" as Move, fire: false };
      match.pilotLog.push({ tick: match.state.tick + 1, move: cmd.move, face: cmd.face, fire: cmd.fire });
      actions.set(
        tank.id,
        normalizeAction({
          move: cmd.move,
          face: cmd.face,
          fire: cmd.fire,
          thought: {
            intent: "Human pilot. Stick or WASD.",
            state: "PILOT",
            path: [],
            targetId: null,
          },
        }),
      );
      return;
    }
    try {
      const obs = makeObservation(match.state, tank.id, match.brainRngs[i]);
      actions.set(tank.id, normalizeAction(brain.think(obs)));
    } catch (err) {
      const message = err instanceof Error ? err.message : "fault";
      actions.set(
        tank.id,
        normalizeAction({
          move: "stay",
          fire: false,
          thought: { intent: `Fault: ${message}`, state: "FAULT" },
        }),
      );
    }
  });
  return actions;
}

export function stepMatch(match: Match, pilot: PilotCommand = null): MatchEvent[] {
  if (match.state.phase !== "running") return [];
  const actions = thinkAll(match, pilot);
  const produced = applyActions(match.state, actions, match.worldRng);
  match.events.push(...produced);
  for (const tank of match.state.tanks) {
    if (!tank.alive) continue;
    match.events.push({
      tick: match.state.tick,
      type: "intent",
      tankId: tank.id,
      text: `${tank.name}: ${tank.thought.intent}`,
    });
  }
  return produced;
}

export function runMatch(match: Match, maxTicks = 400): Match {
  while (match.state.phase === "running" && match.state.tick < maxTicks) {
    stepMatch(match);
  }
  return match;
}
