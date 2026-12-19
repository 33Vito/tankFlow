/**
 * Shared toolkit for brains: steering, aiming, threat detection.
 * Brains are free to ignore it; it just keeps each brain file focused on
 * the algorithm it is meant to demonstrate.
 */
import { lineOfSight } from '../engine/arena';
import { angleDiff, angleTo, clamp, dist, pointSegmentDist, type Vec } from '../engine/geometry';
import type { Action, BulletView, Observation, TankView } from '../engine/types';
import { WEAPONS, weaponFor, type WeaponSpec } from '../engine/weapons';
import { astar, smoothPath } from './pathfinding';
import { DMath } from '../engine/dmath';

export type Steer = Pick<Action, 'move' | 'turn'>;

/**
 * Drive in world direction `angle`. Tanks can reverse, so we pick whichever
 * end of the hull is closer to the desired direction.
 */
export function steerToward(obs: Observation, angle: number, throttle = 1, allowReverse = true): Steer {
  const self = obs.self;
  const fwd = angleDiff(self.heading, angle);
  const back = angleDiff(self.heading, angle + Math.PI);
  const useBack = allowReverse && Math.abs(back) < Math.abs(fwd) - 0.2;
  const diff = useBack ? back : fwd;
  // The action is held for thinkEvery ticks: command the rate that closes the gap over that window (no overshoot).
  const turn = clamp(diff / (self.spec.turnRate * obs.config.thinkEvery), -1, 1);
  const align = DMath.cos(diff);
  const move = align > 0.3 ? throttle * align * align * (useBack ? -1 : 1) : 0;
  return { move, turn };
}

export function driveTo(obs: Observation, p: Vec, throttle = 1): Steer {
  return steerToward(obs, angleTo(obs.self, p), throttle);
}

/** Turret command to rotate toward a world angle without overshooting. */
export function aimToward(obs: Observation, angle: number): number {
  const s = obs.self;
  const rate = s.spec.turretTurnRate * (s.charge > 0 ? (WEAPONS.laser.chargeTurretFactor ?? 1) : 1);
  // Held for thinkEvery ticks: close the gap over that window instead of overshooting 3x and oscillating.
  return clamp(angleDiff(s.turret, angle) / (rate * obs.config.thinkEvery), -1, 1);
}

/** The weapon this tank fires (chaos cannons aim like a standard cannon). */
export function myWeapon(obs: Observation): WeaponSpec {
  const k = obs.self.spec.weapon;
  return weaponFor(k === 'chaos' ? 'cannon' : k, obs.config);
}

/** How far this tank's weapon reaches, in tiles. */
export function weaponReach(w: WeaponSpec): number {
  if (w.projectile === 'beam') return w.range ?? 15;
  if (w.projectile === 'mortar') return w.maxRange ?? 10;
  if (w.projectile === 'flame') return 2.3;
  return w.speed * w.life;
}

/** Ticks until my shot would arrive at distance d (lasers: the charge time). */
export function timeToTarget(obs: Observation, d: number): number {
  const w = myWeapon(obs);
  if (w.projectile === 'beam') return obs.self.charge > 0 ? obs.self.charge : (w.charge ?? 0);
  if (w.projectile === 'mortar') return Math.ceil(clamp(d, w.minRange ?? 0, w.maxRange ?? 10) / w.speed);
  return d / Math.max(0.01, w.speed);
}

/** Predict where to shoot to hit a target moving at constant velocity, for this tank's weapon. */
export function leadPoint(obs: Observation, target: TankView, factor = 1): Vec {
  let t = timeToTarget(obs, dist(obs.self, target));
  let p: Vec = target;
  for (let i = 0; i < 3; i++) {
    p = { x: target.x + target.vx * t * factor, y: target.y + target.vy * t * factor };
    t = timeToTarget(obs, dist(obs.self, p));
  }
  return p;
}

/**
 * Is a shot at `target` (aimed at `aim`) worth taking with my weapon right now?
 * Direct-fire weapons need line of sight and range; the mortar needs only range.
 */
export function canHit(obs: Observation, target: TankView, aim: Vec): boolean {
  const w = myWeapon(obs);
  const d = dist(obs.self, aim);
  if (w.projectile === 'mortar') return d >= (w.minRange ?? 0) - 0.5 && d <= (w.maxRange ?? 10) + 0.5;
  if (d > weaponReach(w) + target.spec.radius) return false;
  return hasLos(obs, obs.self, target);
}

/** Range argument for indirect fire (ignored by other weapons). */
export function mortarRange(obs: Observation, aim: Vec): number | undefined {
  return obs.self.spec.weapon === 'mortar' ? dist(obs.self, aim) : undefined;
}

export function hasLos(obs: Observation, a: Vec, b: Vec): boolean {
  return lineOfSight(obs.map, a.x, a.y, b.x, b.y);
}

/** Is the turret pointing at `p` closely enough to hit a tank-sized target? */
export function onTarget(obs: Observation, p: Vec, slack = 1): boolean {
  const d = Math.max(0.5, dist(obs.self, p));
  const w = obs.self.spec.weapon;
  const spreadBonus = w === 'shotgun' ? 1.8 : w === 'flamer' ? 2.5 : w === 'mortar' ? 2 : 1;
  const tol = DMath.atan2(0.3 * slack * spreadBonus, d);
  return Math.abs(angleDiff(obs.self.turret, angleTo(obs.self, p))) < tol;
}

export interface Threat {
  /** The shell (absent for a charging laser). */
  bullet?: BulletView;
  kind: 'shell' | 'mortar' | 'beam' | 'meteor';
  /** Ticks until impact / closest approach. */
  eta: number;
  /** Predicted closest distance if we stand still. */
  miss: number;
  /** World angle that moves us out of harm's way. */
  dodgeAngle: number;
  /** Who is shooting (-1: the sky, for meteors). */
  shooter: number;
}

/**
 * The most urgent danger: an enemy shell on a collision course, a mortar
 * about to land on us, or an enemy laser charging with us in its line.
 */
export function incomingThreat(obs: Observation, horizon = 24, at: Vec = obs.self): Threat | null {
  let best: Threat | null = null;
  const self = obs.self;
  const consider = (t: Threat) => {
    if (!best || t.eta < best.eta) best = t;
  };
  const friendly = new Set([self.id, ...obs.allies.map((a) => a.id)]);
  for (const b of obs.bullets) {
    if (friendly.has(b.owner)) continue;
    if (b.kind === 'mortar') {
      const splash = (WEAPONS.mortar.splash ?? 1) + self.spec.radius + 0.25;
      const d = DMath.hypot(at.x - (b.tx ?? 0), at.y - (b.ty ?? 0));
      if (d > splash || (b.eta ?? 0) > horizon * 2) continue;
      consider({ bullet: b, kind: 'mortar', eta: b.eta ?? 0, miss: d, dodgeAngle: d > 0.01 ? DMath.atan2(at.y - (b.ty ?? 0), at.x - (b.tx ?? 0)) : self.heading + Math.PI / 2, shooter: b.owner });
      continue;
    }
    const danger = self.spec.radius + 0.1 + (b.kind === 'flame' ? 0.15 : 0.15);
    const rx = at.x - b.x;
    const ry = at.y - b.y;
    const v2 = b.vx * b.vx + b.vy * b.vy;
    if (v2 < 1e-9) continue;
    const t = (rx * b.vx + ry * b.vy) / v2;
    if (t < 0 || t > horizon) continue;
    const cx = b.x + b.vx * t;
    const cy = b.y + b.vy * t;
    const miss = DMath.hypot(at.x - cx, at.y - cy);
    if (miss > danger) continue;
    if (!hasLos(obs, b, { x: cx, y: cy })) continue; // wall in the way
    // Step sideways, away from the line the shell travels on.
    const side = rx * b.vy - ry * b.vx >= 0 ? 1 : -1;
    consider({ bullet: b, kind: 'shell', eta: t, miss, dodgeAngle: DMath.atan2(b.vy, b.vx) - (side * Math.PI) / 2, shooter: b.owner });
  }
  // Meteors are telegraphed too: a red circle is a mortar nobody fired.
  for (const m of obs.meteors ?? []) {
    const d = DMath.hypot(at.x - m.x, at.y - m.y);
    if (d > m.radius + self.spec.radius + 0.25 || m.eta > horizon * 2) continue;
    consider({ kind: 'meteor', eta: m.eta, miss: d, dodgeAngle: d > 0.01 ? DMath.atan2(at.y - m.y, at.x - m.x) : self.heading + Math.PI / 2, shooter: -1 });
  }
  // Charging lasers are telegraphed: if I'm on the line, get off it.
  for (const e of obs.enemies) {
    if (e.charge <= 0) continue;
    const range = WEAPONS.laser.range ?? 15;
    const end = { x: e.x + DMath.cos(e.turret) * range, y: e.y + DMath.sin(e.turret) * range };
    const miss = pointSegmentDist(at, e, end);
    if (miss > self.spec.radius + 0.35 || !hasLos(obs, e, at)) continue;
    const rx = at.x - e.x;
    const ry = at.y - e.y;
    const side = rx * DMath.sin(e.turret) - ry * DMath.cos(e.turret) >= 0 ? 1 : -1;
    consider({ kind: 'beam', eta: e.charge, miss, dodgeAngle: e.turret - (side * Math.PI) / 2, shooter: e.id });
  }
  return best;
}

export function nearest<T extends Vec>(from: Vec, items: T[]): T | null {
  let best: T | null = null;
  let bd = Infinity;
  for (const it of items) {
    const d = dist(from, it);
    if (d < bd) {
      bd = d;
      best = it;
    }
  }
  return best;
}

/** A* + string pulling, returned in world coordinates. */
export function planPath(obs: Observation, goal: Vec): { path: Vec[]; cost: number; expanded: number } | null {
  const res = astar(obs.map, obs.self, goal);
  if (!res) return null;
  return { path: smoothPath(obs.map, obs.self, res.path, obs.self.spec.radius + 0.05), cost: res.cost, expanded: res.expanded };
}

/** Steer along a planned path (first waypoint we haven't reached yet). */
export function followPath(obs: Observation, path: Vec[], throttle = 1): Steer {
  const next = path.find((p) => dist(obs.self, p) > 0.35) ?? path[path.length - 1];
  if (!next) return { move: 0, turn: 0 };
  return driveTo(obs, next, throttle);
}

/** Is the tank outside (or about to be outside) the safe zone? Returns 0..1+. */
export function zonePressure(obs: Observation, margin = 1.5): number {
  const z = obs.zone;
  if (!z.shrinking) return 0;
  const d = DMath.hypot(obs.self.x - z.cx, obs.self.y - z.cy);
  return Math.max(0, (d - (z.radius - margin)) / margin);
}

export const zoneCenter = (obs: Observation): Vec => ({ x: obs.zone.cx, y: obs.zone.cy });

/** HP as a fraction of this chassis' maximum. */
export const hpFrac = (t: TankView): number => t.hp / t.spec.maxHp;

/** King of the Hill: am I standing on it? */
export function onHill(obs: Observation, p: Vec = obs.self): boolean {
  return !!obs.hill && DMath.hypot(p.x - obs.hill.x, p.y - obs.hill.y) < obs.hill.radius - 0.2;
}

/**
 * King of the Hill urgency, 0..1: how badly I need to be on the hill.
 * Grows when someone else is scoring and when they are close to winning.
 */
export function hillUrgency(obs: Observation): number {
  const h = obs.hill;
  if (!h) return 0;
  const leader = Math.max(0, ...obs.enemies.map((e) => e.score));
  const theirs = h.holder !== null && h.holder !== obs.self.id && !obs.allies.some((a) => a.id === h.holder) ? 0.35 : 0;
  return clamp(0.35 + theirs + (leader / h.goal) * 0.6 - (obs.self.score / h.goal) * 0.2, 0, 1);
}

export const hillPoint = (obs: Observation): Vec | null => (obs.hill ? { x: obs.hill.x, y: obs.hill.y } : null);

export const fmt = (n: number, d = 1) => n.toFixed(d);
export const idle = (): Action => ({ move: 0, turn: 0, aim: 0, fire: false });
