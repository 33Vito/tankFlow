import { circleHitsWall, isSolid, isWall } from '../engine/arena';
import { angleDiff, angleTo, dist, type Vec } from '../engine/geometry';
import type { BrainFactory, Observation, ThoughtOption, TankView } from '../engine/types';
import { CHASSIS, WEAPONS } from '../engine/weapons';
import { aimToward, driveTo, followPath, fmt, hasLos, hillPoint, hillUrgency, idle, leadPoint, onHill, onTarget, planPath, zoneCenter, zonePressure } from './kit';
import { DMath } from '../engine/dmath';

const BANK_ANGLES = 72;

/**
 * Ariadne: A* pathfinding hunter in a fast scout with a ricochet rail.
 * Ranks every enemy by (path length + remaining HP), follows the shortest
 * route to the best one, and when there is no line of sight it searches
 * 72 ricochet trajectories for a bank shot around the corner.
 * Deliberately ignores incoming fire: the shortest path is not the safest.
 */
export const Ariadne: BrainFactory = {
  id: 'ariadne',
  name: 'Ariadne',
  algorithm: 'A* pathfinding',
  description: 'Plans the shortest route to the weakest reachable enemy, and ray-traces ricochet bank shots around walls.',
  color: '#00e5ff',
  chassis: CHASSIS.pathfinder,
  lessons: {
    style: 'A* search: always knows the shortest way to its prey, and the shortest bounce too',
    onKill: 'A* guarantees the shortest route, so Ariadne usually arrives first. Geometry is a weapon.',
    onDeath: 'A* optimises distance, not danger. The shortest path walked straight through the crossfire.',
    onStuck: 'Even A* stalls when the goal keeps moving and every route is blocked by another tank.',
  },
  create() {
    let spot: Vec | null = null;
    let spotUntil = 0;
    return {
      think(obs) {
        const self = obs.self;
        if (!obs.enemies.length) return { action: idle(), thought: { intent: 'No one left to hunt.', state: 'IDLE' } };

        // Zone first: path to the centre if the wall of fire is close.
        if (zonePressure(obs) > 0.2) {
          const plan = planPath(obs, zoneCenter(obs));
          const steer = plan ? followPath(obs, plan.path) : driveTo(obs, zoneCenter(obs));
          const tgt = closestVisible(obs);
          const aimPt = tgt ? leadPoint(obs, tgt) : zoneCenter(obs);
          return {
            action: { ...steer, aim: aimToward(obs, angleTo(self, aimPt)), fire: !!tgt && onTarget(obs, aimPt) },
            thought: { intent: 'Zone closing: routing to the safe centre with A*.', state: 'ZONE', path: plan?.path, aimPoint: aimPt },
          };
        }

        // Rank targets: score = 100 / (path cost + hp/10). Higher is better.
        const ranked: { e: TankView; cost: number; path: Vec[]; expanded: number; score: number }[] = [];
        for (const e of obs.enemies) {
          const plan = planPath(obs, e);
          if (!plan) continue;
          ranked.push({ e, cost: plan.cost, path: plan.path, expanded: plan.expanded, score: 100 / (plan.cost + e.hp / 10 + 1) });
        }
        if (!ranked.length) return { action: idle(), thought: { intent: 'No route to any enemy.', state: 'LOST' } };
        ranked.sort((a, b) => b.score - a.score);
        const best = ranked[0];
        const target = best.e;
        const options: ThoughtOption[] = ranked.map((r, i) => ({
          label: r.e.name,
          score: r.score,
          chosen: i === 0,
          note: `${fmt(r.cost)} tiles + ${Math.round(r.e.hp)} hp`,
        }));

        const d = dist(self, target);
        const los = hasLos(obs, self, target);
        const aimPt = leadPoint(obs, target);
        let steer;
        let intent: string;
        let state: string;
        let aimAngle = angleTo(self, los ? aimPt : best.path[0] ?? target);
        let fire = false;
        let shotPath: Vec[] | undefined;
        let path: Vec[] | undefined = [{ x: self.x, y: self.y }, ...best.path];

        // King of the Hill: when nobody is in sight, A* goes to the hill instead.
        const hill = hillPoint(obs);
        const wantHill = hill && !los && hillUrgency(obs) > 0.45;

        if (los && d < 7.5) {
          // A* to a fresh firing position every 1.5 s: never a sitting duck, never a dodge either.
          if (!spot || obs.tick >= spotUntil || !hasLos(obs, spot, target)) {
            spot = firingSpot(obs, target);
            spotUntil = obs.tick + 45;
          }
          const plan = spot ? planPath(obs, spot) : null;
          if (plan && dist(self, spot!) > 0.4) {
            steer = followPath(obs, plan.path, 0.8);
            path = [{ x: self.x, y: self.y }, ...plan.path];
            intent = `${target.name} in range (${fmt(d)} tiles): firing while A* relocates to a new firing spot (${fmt(plan.cost)} tiles).`;
          } else {
            steer = { move: 0, turn: 0 };
            path = undefined;
            intent = `${target.name} in range (${fmt(d)} tiles): in position, firing.`;
          }
          state = 'SHOOT';
          fire = onTarget(obs, aimPt);
        } else {
          if (wantHill && !onHill(obs)) {
            const plan = planPath(obs, hill);
            path = plan ? [{ x: self.x, y: self.y }, ...plan.path] : path;
            steer = plan ? followPath(obs, plan.path) : driveTo(obs, hill);
            intent = `Nobody in sight: A* route to the hill (${fmt(plan?.cost ?? dist(self, hill))} tiles).`;
            state = 'HILL';
          } else if (wantHill) {
            steer = { move: 0, turn: 0 };
            intent = 'Holding the hill. Every tick here is a point.';
            state = 'HILL';
          } else {
            steer = followPath(obs, best.path);
            intent = `Hunting ${target.name}: shortest route is ${fmt(best.cost)} tiles (A* expanded ${best.expanded} tiles).`;
            state = 'HUNT';
          }
          if (los) {
            fire = onTarget(obs, aimPt);
          } else {
            // No line of sight: search ricochet trajectories for a bank shot.
            const bank = findBankShot(obs, target);
            if (bank) {
              aimAngle = bank.angle;
              shotPath = bank.path;
              fire = Math.abs(angleDiff(self.turret, bank.angle)) < 0.03;
              intent = `No line of sight to ${target.name}, but a ${bank.bounces}-bounce bank shot works (searched ${BANK_ANGLES} angles). ${state === 'HUNT' ? 'Firing on the move.' : ''}`.trim();
              state = 'BANK';
            }
          }
        }
        if (los && !shotPath) shotPath = [{ x: self.x, y: self.y }, aimPt];
        return {
          action: { ...steer, aim: aimToward(obs, aimAngle), fire },
          thought: { intent, state, targetId: target.id, path, aimPoint: los ? aimPt : undefined, options, shotPath },
        };
      },
    };
  },
};

/** Candidate tiles 4-7 tiles from the target with a clear shot; cheapest A* route wins (ties: farther from here). */
function firingSpot(obs: Observation, target: TankView): Vec | null {
  const self = obs.self;
  let best: Vec | null = null;
  let bestScore = Infinity;
  const c0 = Math.floor(target.x);
  const r0 = Math.floor(target.y);
  for (let r = r0 - 7; r <= r0 + 7; r++) {
    for (let c = c0 - 7; c <= c0 + 7; c++) {
      if (isWall(obs.map, c, r)) continue;
      const p = { x: c + 0.5, y: r + 0.5 };
      const d = dist(p, target);
      if (d < 4 || d > 7) continue;
      const here = dist(p, self);
      if (here < 1.5 || here > 5) continue;
      if (circleHitsWall(obs.map, p.x, p.y, self.spec.radius + 0.05) || !hasLos(obs, p, target)) continue;
      const score = here + Math.abs(d - 5.5) * 0.5;
      if (score < bestScore) {
        bestScore = score;
        best = p;
      }
    }
  }
  return best;
}

function closestVisible(obs: Observation): TankView | null {
  let best: TankView | null = null;
  for (const e of obs.enemies) {
    if (hasLos(obs, obs.self, e) && (!best || dist(obs.self, e) < dist(obs.self, best))) best = e;
  }
  return best;
}

/**
 * Ray-trace ricochet shells (same reflection rule as the engine) over a fan of
 * angles and return the one that needs the least turret rotation to hit `target`
 * after at least one bounce.
 */
export function findBankShot(obs: Observation, target: TankView): { angle: number; path: Vec[]; bounces: number } | null {
  const self = obs.self;
  const w = WEAPONS.ricochet;
  const maxLen = w.speed * w.life * 0.8;
  const step = 0.12;
  let best: { angle: number; path: Vec[]; bounces: number; cost: number } | null = null;
  for (let i = 0; i < BANK_ANGLES; i++) {
    const a = (i / BANK_ANGLES) * Math.PI * 2 - Math.PI;
    const cost = Math.abs(angleDiff(self.turret, a));
    if (best && cost >= best.cost) continue;
    let x = self.x + DMath.cos(a) * (self.spec.radius + 0.12);
    let y = self.y + DMath.sin(a) * (self.spec.radius + 0.12);
    let vx = DMath.cos(a) * step;
    let vy = DMath.sin(a) * step;
    let bounces = 0;
    const path: Vec[] = [{ x: self.x, y: self.y }];
    for (let travelled = 0; travelled < maxLen; travelled += step) {
      const px = x;
      const py = y;
      x += vx;
      y += vy;
      const c = Math.floor(x);
      const r = Math.floor(y);
      if (isWall(obs.map, c, r)) {
        if (bounces >= (w.bounces ?? 0) || !isSolid(obs.map, c, r)) break;
        const xWall = isWall(obs.map, c, Math.floor(py));
        const yWall = isWall(obs.map, Math.floor(px), r);
        if (xWall || !yWall) vx = -vx;
        if (yWall || !xWall) vy = -vy;
        x = px;
        y = py;
        bounces++;
        path.push({ x, y });
        continue;
      }
      if (bounces === 0) continue;
      // Where will the target be when the slug gets here?
      const t = travelled / (w.speed);
      const tx = target.x + target.vx * t;
      const ty = target.y + target.vy * t;
      if (DMath.hypot(x - tx, y - ty) < target.spec.radius * 0.8) {
        path.push({ x, y });
        best = { angle: a, path, bounces, cost };
        break;
      }
      // Never bank a shot back through ourselves.
      if (DMath.hypot(x - self.x, y - self.y) < self.spec.radius) break;
    }
  }
  return best ? { angle: best.angle, path: best.path, bounces: best.bounces } : null;
}
