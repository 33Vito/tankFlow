import { angleTo, dist, type Vec } from '../engine/geometry';
import type { BrainFactory, ThoughtOption, TankView } from '../engine/types';
import { aimToward, driveTo, followPath, fmt, hasLos, idle, leadPoint, onTarget, planPath, zoneCenter, zonePressure } from './kit';

/**
 * Ariadne: A* pathfinding hunter.
 * Ranks every enemy by (path length + remaining HP), follows the shortest
 * route to the best one, and opens fire on a clean line of sight.
 * Deliberately ignores incoming fire: the shortest path is not the safest.
 */
export const Ariadne: BrainFactory = {
  id: 'ariadne',
  name: 'Ariadne',
  algorithm: 'A* pathfinding',
  description: 'Plans the shortest route through the maze to the weakest reachable enemy, then shoots on sight.',
  color: '#38bdf8',
  lessons: {
    style: 'A* search: always knows the shortest way to its prey',
    onKill: 'A* guarantees the shortest route, so Ariadne usually arrives first.',
    onDeath: 'A* optimises distance, not danger. The shortest path walked straight through the crossfire.',
    onStuck: 'Even A* stalls when the goal keeps moving and every route is blocked by another tank.',
  },
  create() {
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
        const aimPt = los ? leadPoint(obs, target) : best.path[0] ?? target;
        let steer;
        let intent: string;
        let state: string;
        if (los && d < 4.5) {
          steer = d < 3 ? driveTo(obs, { x: 2 * self.x - target.x, y: 2 * self.y - target.y }, 0.6) : { move: 0, turn: 0 };
          intent = `${target.name} in range (${fmt(d)} tiles): holding position and firing.`;
          state = 'SHOOT';
        } else {
          steer = followPath(obs, best.path);
          intent = `Hunting ${target.name}: shortest route is ${fmt(best.cost)} tiles (A* expanded ${best.expanded} tiles).`;
          state = 'HUNT';
        }
        const aimAt = los ? aimPt : target;
        return {
          action: { ...steer, aim: aimToward(obs, angleTo(self, aimAt)), fire: los && onTarget(obs, aimPt) },
          thought: { intent, state, targetId: target.id, path: [{ x: self.x, y: self.y }, ...best.path], aimPoint: los ? aimPt : undefined, options },
        };
      },
    };
  },
};

function closestVisible(obs: Parameters<typeof hasLos>[0]): TankView | null {
  let best: TankView | null = null;
  for (const e of obs.enemies) {
    if (hasLos(obs, obs.self, e) && (!best || dist(obs.self, e) < dist(obs.self, best))) best = e;
  }
  return best;
}
