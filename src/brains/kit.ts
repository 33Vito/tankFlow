/**
 * Shared toolkit for brains: steering, aiming, threat detection.
 * Brains are free to ignore it; it just keeps each brain file focused on
 * the algorithm it is meant to demonstrate.
 */
import { lineOfSight } from '../engine/arena';
import { angleDiff, angleTo, clamp, dist, type Vec } from '../engine/geometry';
import type { Action, BulletView, Observation, TankView } from '../engine/types';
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
  const turn = clamp(diff / obs.config.tank.turnRate, -1, 1);
  const align = DMath.cos(diff);
  const move = align > 0.3 ? throttle * align * align * (useBack ? -1 : 1) : 0;
  return { move, turn };
}

export function driveTo(obs: Observation, p: Vec, throttle = 1): Steer {
  return steerToward(obs, angleTo(obs.self, p), throttle);
}

/** Turret command to rotate toward a world angle without overshooting. */
export function aimToward(obs: Observation, angle: number): number {
  return clamp(angleDiff(obs.self.turret, angle) / obs.config.tank.turretTurnRate, -1, 1);
}

/** Predict where to shoot to hit a target moving at constant velocity. */
export function leadPoint(obs: Observation, target: TankView, factor = 1): Vec {
  const speed = obs.config.bullet.speed;
  let t = dist(obs.self, target) / speed;
  let p: Vec = target;
  for (let i = 0; i < 3; i++) {
    p = { x: target.x + target.vx * t * factor, y: target.y + target.vy * t * factor };
    t = dist(obs.self, p) / speed;
  }
  return p;
}

export function hasLos(obs: Observation, a: Vec, b: Vec): boolean {
  return lineOfSight(obs.map, a.x, a.y, b.x, b.y);
}

/** Is the turret pointing at `p` closely enough to hit a tank-sized target? */
export function onTarget(obs: Observation, p: Vec, slack = 1): boolean {
  const d = Math.max(0.5, dist(obs.self, p));
  const tol = DMath.atan2(obs.config.tank.radius * 0.8 * slack, d);
  return Math.abs(angleDiff(obs.self.turret, angleTo(obs.self, p))) < tol;
}

export interface Threat {
  bullet: BulletView;
  /** Ticks until closest approach. */
  eta: number;
  /** Predicted closest distance if we stand still. */
  miss: number;
  /** World angle that moves us out of the bullet's line. */
  dodgeAngle: number;
}

/** The most urgent enemy shell that would pass within a tank radius of us. */
export function incomingThreat(obs: Observation, horizon = 24, at: Vec = obs.self): Threat | null {
  let best: Threat | null = null;
  const danger = obs.config.tank.radius + obs.config.bullet.radius + 0.2;
  for (const b of obs.bullets) {
    if (b.owner === obs.self.id) continue;
    const rx = at.x - b.x;
    const ry = at.y - b.y;
    const v2 = b.vx * b.vx + b.vy * b.vy;
    const t = (rx * b.vx + ry * b.vy) / v2;
    if (t < 0 || t > horizon) continue;
    const cx = b.x + b.vx * t;
    const cy = b.y + b.vy * t;
    const miss = DMath.hypot(at.x - cx, at.y - cy);
    if (miss > danger) continue;
    if (!hasLos(obs, b, { x: cx, y: cy })) continue; // wall in the way
    if (!best || t < best.eta) {
      // Step sideways, away from the line the shell travels on.
      const side = (rx * b.vy - ry * b.vx) >= 0 ? 1 : -1;
      const dodgeAngle = DMath.atan2(b.vy, b.vx) - (side * Math.PI) / 2;
      best = { bullet: b, eta: t, miss, dodgeAngle };
    }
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
  return { path: smoothPath(obs.map, obs.self, res.path, obs.config.tank.radius + 0.05), cost: res.cost, expanded: res.expanded };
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

export const fmt = (n: number, d = 1) => n.toFixed(d);
export const idle = (): Action => ({ move: 0, turn: 0, aim: 0, fire: false });
