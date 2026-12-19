import { DIRS, blocked, lineOfSight, manhattan } from "./geo";
import { TILE } from "./map";
import type { Dir, MatchEvent, MatchState, TankState } from "./types";

export function occupant(state: MatchState, x: number, y: number, exceptId?: string): TankState | undefined {
  return state.tanks.find((t) => t.alive && t.x === x && t.y === y && t.id !== exceptId);
}

export function smash(state: MatchState, x: number, y: number, events: MatchEvent[], tankId: string): "steel" | "brick" | "open" {
  if (y < 0 || x < 0 || y >= state.height || x >= state.width) return "steel";
  const tile = state.grid[y][x];
  if (tile === TILE.STEEL) return "steel";
  if (tile === TILE.WALL) {
    state.grid[y][x] = TILE.EMPTY;
    events.push({ tick: state.tick, type: "brick", tankId, x, y, text: "a wall shatters" });
    return "brick";
  }
  return "open";
}

export function hitTank(
  state: MatchState,
  victim: TankState,
  ownerId: string,
  events: MatchEvent[],
  dmg = 1,
  pierce = false,
): void {
  if (!victim.alive) return;
  const armor = victim.armor || 0;
  const applied = pierce || ownerId === "storm" ? dmg : dmg > 1 && armor ? Math.max(1, dmg - armor) : dmg;
  victim.hp -= applied;
  const attacker = state.tanks.find((t) => t.id === ownerId);
  events.push({
    tick: state.tick,
    type: "hit",
    tankId: ownerId,
    targetId: victim.id,
    x: victim.x,
    y: victim.y,
    text: `${attacker ? attacker.name : ownerId} hit ${victim.name} (${Math.max(0, victim.hp)} hp)`,
  });
  if (victim.hp <= 0) {
    victim.alive = false;
    victim.hp = 0;
    if (attacker) attacker.kills += 1;
    events.push({
      tick: state.tick,
      type: "kill",
      tankId: ownerId,
      targetId: victim.id,
      x: victim.x,
      y: victim.y,
      text: `${victim.name} is down`,
    });
  }
}

function spawnBullet(
  state: MatchState,
  tank: TankState,
  x: number,
  y: number,
  dir: Dir,
  extra: { kind?: string; bounces?: number; life?: number; targetId?: string | null } = {},
): void {
  state.bullets.push({
    id: `b${state.nextBulletId}`,
    ownerId: tank.id,
    x,
    y,
    dir,
    kind: extra.kind || "slug",
    bounces: extra.bounces || 0,
    life: extra.life || 12,
    targetId: extra.targetId || null,
    alive: true,
    fresh: true,
  });
  state.nextBulletId += 1;
}

function ahead(tank: TankState): { x: number; y: number } {
  const d = DIRS[tank.dir];
  return { x: tank.x + d.x, y: tank.y + d.y };
}

export function fireKit(state: MatchState, tank: TankState, events: MatchEvent[]): void {
  tank.cooldown = tank.kitCooldown;
  const over = tank.overcharge > 0;
  if (over) tank.overcharge = 0;
  const boost = over ? 1 : 0;
  const ammo = tank.ammo;
  if (ammo === "spread") fireSpread(state, tank, events, boost);
  else if (ammo === "arc") fireArc(state, tank, events, boost);
  else if (ammo === "trap") fireTrap(state, tank, events, boost);
  else if (ammo === "beam") fireBeam(state, tank, events, boost);
  else if (ammo === "homing") fireHoming(state, tank, events, boost);
  else fireSlug(state, tank, events, boost);
}

function fireSlug(state: MatchState, tank: TankState, events: MatchEvent[], boost: number): void {
  const n = ahead(tank);
  const wall = smash(state, n.x, n.y, events, tank.id);
  if (wall !== "open") {
    events.push({ tick: state.tick, type: "block", tankId: tank.id, text: `${tank.name} ate the wall` });
    return;
  }
  const victim = occupant(state, n.x, n.y, tank.id);
  if (victim) {
    hitTank(state, victim, tank.id, events, 1 + boost);
    return;
  }
  spawnBullet(state, tank, n.x, n.y, tank.dir, { kind: "slug" });
  events.push({ tick: state.tick, type: "shot", tankId: tank.id, text: `${tank.name} fired a slug` });
}

function fireSpread(state: MatchState, tank: TankState, events: MatchEvent[], boost: number): void {
  const d = DIRS[tank.dir];
  const perp: Dir[] = tank.dir === "N" || tank.dir === "S" ? ["E", "W"] : ["N", "S"];
  const cells = [
    { x: tank.x + d.x, y: tank.y + d.y },
    { x: tank.x + d.x + DIRS[perp[0]].x, y: tank.y + d.y + DIRS[perp[0]].y },
  ];
  events.push({ tick: state.tick, type: "shot", tankId: tank.id, text: `${tank.name} dumps a scattergun` });
  for (const c of cells) {
    const wall = smash(state, c.x, c.y, events, tank.id);
    if (wall !== "open") continue;
    const victim = occupant(state, c.x, c.y, tank.id);
    if (victim) {
      hitTank(state, victim, tank.id, events, 1 + boost);
      continue;
    }
    spawnBullet(state, tank, c.x, c.y, tank.dir, { kind: "spread", life: 4 });
  }
}

function fireArc(state: MatchState, tank: TankState, events: MatchEvent[], boost: number): void {
  const aim =
    state.tanks
      .filter((t) => t.alive && t.id !== tank.id)
      .sort((a, b) => manhattan(a, tank) - manhattan(b, tank) || a.slot - b.slot)[0] || null;
  const tx = aim ? aim.x : tank.x + DIRS[tank.dir].x * 4;
  const ty = aim ? aim.y : tank.y + DIRS[tank.dir].y * 4;
  state.arcs.push({
    id: `a${state.nextBulletId}`,
    ownerId: tank.id,
    x: tx,
    y: ty,
    delay: 3,
    dmg: 2 + boost,
  });
  state.nextBulletId += 1;
  events.push({
    tick: state.tick,
    type: "arc",
    tankId: tank.id,
    x: tx,
    y: ty,
    text: `${tank.name} hangs a mortar on ${tx},${ty}`,
  });
}

function fireTrap(state: MatchState, tank: TankState, events: MatchEvent[], boost: number): void {
  if (tank.lastMove === "stay") {
    state.mines.push({
      id: `m${state.nextBulletId}`,
      ownerId: tank.id,
      x: tank.x,
      y: tank.y,
      armed: false,
      dmg: 2 + boost,
    });
    state.nextBulletId += 1;
    events.push({ tick: state.tick, type: "mine", tankId: tank.id, text: `${tank.name} seeds a mine` });
    return;
  }
  const n = ahead(tank);
  const wall = smash(state, n.x, n.y, events, tank.id);
  if (wall !== "open") {
    events.push({ tick: state.tick, type: "block", tankId: tank.id, text: `${tank.name} ricochet jammed` });
    return;
  }
  const victim = occupant(state, n.x, n.y, tank.id);
  if (victim) {
    hitTank(state, victim, tank.id, events, 1 + boost);
    return;
  }
  spawnBullet(state, tank, n.x, n.y, tank.dir, { kind: "bounce", bounces: 3, life: 16 });
  events.push({ tick: state.tick, type: "shot", tankId: tank.id, text: `${tank.name} banks a ricochet` });
}

function fireBeam(state: MatchState, tank: TankState, events: MatchEvent[], boost: number): void {
  const d = DIRS[tank.dir];
  let x = tank.x + d.x;
  let y = tank.y + d.y;
  events.push({
    tick: state.tick,
    type: "beam",
    tankId: tank.id,
    dir: tank.dir,
    text: `${tank.name} cuts a laser`,
  });
  while (!blocked(state.grid, x, y)) {
    const victim = occupant(state, x, y, tank.id);
    if (victim) {
      hitTank(state, victim, tank.id, events, 1 + boost);
      victim.scrambled = Math.max(victim.scrambled, 6);
      events.push({
        tick: state.tick,
        type: "emp",
        tankId: tank.id,
        targetId: victim.id,
        text: `${victim.name}'s overlay whites out`,
      });
      return;
    }
    x += d.x;
    y += d.y;
  }
  smash(state, x, y, events, tank.id);
}

function fireHoming(state: MatchState, tank: TankState, events: MatchEvent[], boost: number): void {
  const n = ahead(tank);
  const wall = smash(state, n.x, n.y, events, tank.id);
  if (wall !== "open") {
    events.push({ tick: state.tick, type: "block", tankId: tank.id, text: `${tank.name} seeker hits stone` });
    return;
  }
  const victim = occupant(state, n.x, n.y, tank.id);
  if (victim) {
    hitTank(state, victim, tank.id, events, 1 + boost);
    return;
  }
  const target = state.tanks
    .filter((t) => t.alive && t.id !== tank.id)
    .sort((a, b) => manhattan(a, tank) - manhattan(b, tank) || a.slot - b.slot)[0];
  spawnBullet(state, tank, n.x, n.y, tank.dir, {
    kind: "homing",
    life: 10,
    targetId: target ? target.id : null,
  });
  events.push({ tick: state.tick, type: "shot", tankId: tank.id, text: `${tank.name} looses a seeker` });
}

function bounceDir(state: MatchState, x: number, y: number, dir: Dir): Dir | null {
  const tryDir = (d: Dir) => {
    const n = { x: x + DIRS[d].x, y: y + DIRS[d].y };
    return !blocked(state.grid, n.x, n.y) ? d : null;
  };
  if (dir === "N" || dir === "S") return tryDir("E") || tryDir("W");
  return tryDir("N") || tryDir("S");
}

export function stepBullets(state: MatchState, events: MatchEvent[]): void {
  for (const b of state.bullets) {
    if (!b.alive) continue;
    if (b.fresh) {
      b.fresh = false;
      const here = occupant(state, b.x, b.y, b.ownerId);
      if (here) {
        b.alive = false;
        hitTank(state, here, b.ownerId, events, 1);
      }
      continue;
    }
    b.life -= 1;
    if (b.life <= 0) {
      b.alive = false;
      continue;
    }
    if (b.kind === "homing" && b.targetId) {
      const target = state.tanks.find((t) => t.id === b.targetId && t.alive);
      if (target) {
        const dx = target.x - b.x;
        const dy = target.y - b.y;
        if (Math.abs(dx) > Math.abs(dy)) b.dir = dx > 0 ? "E" : "W";
        else if (dy !== 0) b.dir = dy > 0 ? "S" : "N";
      }
    }
    const step = DIRS[b.dir];
    const nx = b.x + step.x;
    const ny = b.y + step.y;
    if (blocked(state.grid, nx, ny)) {
      const kind = smash(state, nx, ny, events, b.ownerId);
      if (b.kind === "bounce" && b.bounces > 0 && kind === "steel") {
        const next = bounceDir(state, b.x, b.y, b.dir);
        if (next) {
          b.dir = next;
          b.bounces -= 1;
          continue;
        }
      }
      b.alive = false;
      continue;
    }
    b.x = nx;
    b.y = ny;
    const victim = occupant(state, b.x, b.y, b.ownerId);
    if (victim) {
      b.alive = false;
      hitTank(state, victim, b.ownerId, events, 1);
    }
  }
}

export function stepArcs(state: MatchState, events: MatchEvent[]): void {
  for (const arc of state.arcs) {
    arc.delay -= 1;
    if (arc.delay > 0) continue;
    events.push({
      tick: state.tick,
      type: "boom",
      tankId: arc.ownerId,
      x: arc.x,
      y: arc.y,
      text: "mortar lands",
    });
    for (const tank of state.tanks) {
      if (!tank.alive) continue;
      if (Math.abs(tank.x - arc.x) + Math.abs(tank.y - arc.y) <= 1) {
        hitTank(state, tank, arc.ownerId, events, arc.dmg);
      }
    }
    smash(state, arc.x, arc.y, events, arc.ownerId);
  }
  state.arcs = state.arcs.filter((a) => a.delay > 0);
}

export function stepMines(state: MatchState, events: MatchEvent[]): void {
  for (const mine of state.mines) {
    const owner = state.tanks.find((t) => t.id === mine.ownerId);
    if (!mine.armed && owner && (owner.x !== mine.x || owner.y !== mine.y || !owner.alive)) {
      mine.armed = true;
    }
    if (!mine.armed) continue;
    const victim = occupant(state, mine.x, mine.y, mine.ownerId);
    if (victim) {
      hitTank(state, victim, mine.ownerId, events, mine.dmg);
      mine.armed = false;
      mine.dmg = 0;
      events.push({
        tick: state.tick,
        type: "boom",
        tankId: mine.ownerId,
        x: mine.x,
        y: mine.y,
        text: "a mine detonates",
      });
    }
  }
  state.mines = state.mines.filter((m) => m.dmg > 0);
}

export function visibleTo(state: MatchState, tank: TankState, other: { x: number; y: number }): boolean {
  if (state.mode !== "fog") return true;
  if (manhattan(tank, other) <= 2) return true;
  if (state.tick > 0 && state.tick % 10 === 0) return true;
  return lineOfSight(state.grid, tank.x, tank.y, other.x, other.y);
}
