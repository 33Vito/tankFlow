import { isWall } from '../engine/arena';
import { angleOf, angleTo, dist, len, norm, type Vec } from '../engine/geometry';
import type { BrainFactory, ThoughtVector } from '../engine/types';
import { CHASSIS } from '../engine/weapons';
import { aimToward, hasLos, hillPoint, hillUrgency, hpFrac, incomingThreat, nearest, onHill, onTarget, steerToward } from './kit';
import { DMath } from '../engine/dmath';

/**
 * Magnet: artificial potential fields.
 * No planning at all: the tank simply slides "downhill" along the sum of
 * attractive and repulsive forces. Elegant and reactive, but it famously
 * gets trapped in local minima (e.g. an enemy right behind a wall).
 */
export const Magnet: BrainFactory = {
  id: 'magnet',
  name: 'Magnet',
  algorithm: 'Potential fields',
  description: 'Pulled toward its prey and pickups, pushed away from walls, shells and the zone. Fires homing missiles that follow a field of their own.',
  color: '#b026ff',
  chassis: CHASSIS.tesla,
  lessons: {
    style: 'potential fields: it follows the sum of attractive and repulsive forces',
    onKill: 'Potential fields react instantly: no planning delay, just physics-like flow.',
    onDeath: 'Forces only see the here and now. With no plan, it drifted into a bad spot.',
    onStuck: 'The pull toward the enemy and the push from the wall cancel out. That is a local minimum, the classic weakness of potential fields.',
  },
  create() {
    const history: Vec[] = [];
    let wanderUntil = 0;
    let wanderAngle = 0;
    let orbitSign = 1;

    return {
      think(obs, { rng }) {
        const self = obs.self;
        const forces: ThoughtVector[] = [];
        const addForce = (v: Vec, label: string, color: string) => {
          if (len(v) > 0.02) forces.push({ dx: v.x, dy: v.y, label, color });
        };

        const target = nearest(self, obs.enemies);
        const los = target ? hasLos(obs, self, target) : false;

        // 1. Attraction toward the target, settling on a preferred ring of radius 5.5 (missile range).
        const RING = 5.5;
        if (target) {
          const d = dist(self, target);
          const dir = norm({ x: target.x - self.x, y: target.y - self.y });
          const k = Math.max(-1, Math.min(1.2, (d - RING) / 3));
          addForce({ x: dir.x * k, y: dir.y * k }, d > RING ? `pull: ${target.name}` : `keep distance: ${target.name}`, '#ff2bd6');
          if (los && d < 8) addForce({ x: -dir.y * 0.5 * orbitSign, y: dir.x * 0.5 * orbitSign }, 'orbit', '#c084fc');
        }

        // 2. Repulsion from nearby walls.
        let wall = { x: 0, y: 0 };
        const c0 = Math.floor(self.x);
        const r0 = Math.floor(self.y);
        for (let r = r0 - 2; r <= r0 + 2; r++) {
          for (let c = c0 - 2; c <= c0 + 2; c++) {
            if (!isWall(obs.map, c, r)) continue;
            const nx = Math.max(c, Math.min(self.x, c + 1));
            const ny = Math.max(r, Math.min(self.y, r + 1));
            const d = Math.max(0.05, DMath.hypot(self.x - nx, self.y - ny) - self.spec.radius);
            if (d > 1.2) continue;
            const m = Math.min(1.5, 0.06 / (d * d));
            const dir = norm({ x: self.x - nx, y: self.y - ny });
            wall = { x: wall.x + dir.x * m, y: wall.y + dir.y * m };
          }
        }
        if (len(wall) > 2) wall = { x: (wall.x / len(wall)) * 2, y: (wall.y / len(wall)) * 2 };
        addForce(wall, 'push: walls', '#94a3b8');

        // 3. Shells: push sideways out of the firing line.
        const threat = incomingThreat(obs, 24);
        if (threat) {
          const m = 2 * (1 - Math.min(1, threat.eta / 24)) + 0.5;
          addForce({ x: DMath.cos(threat.dodgeAngle) * m, y: DMath.sin(threat.dodgeAngle) * m }, `dodge: ${threat.kind === 'beam' ? 'laser line' : threat.kind}`, '#ff3131');
        }

        // 4. Other tanks: personal space.
        let crowd = { x: 0, y: 0 };
        for (const e of obs.enemies) {
          const d = dist(self, e);
          if (d < 2) {
            const dir = norm({ x: self.x - e.x, y: self.y - e.y });
            crowd = { x: crowd.x + (dir.x * 0.6) / d, y: crowd.y + (dir.y * 0.6) / d };
          }
        }
        addForce(crowd, 'push: crowding', '#fb923c');

        // 5. Repair kits pull harder the more damaged we are.
        const kit = nearest(self, obs.pickups.filter((p) => p.kind === 'repair'));
        if (kit && hpFrac(self) < 0.75) {
          const k = (1 - hpFrac(self)) * 1.8;
          const dir = norm({ x: kit.x - self.x, y: kit.y - self.y });
          addForce({ x: dir.x * k, y: dir.y * k }, 'pull: repair kit', '#39ff14');
        }
        // 5b. EMP charges are attractive when enemies are close to them.
        const emp = nearest(self, obs.pickups.filter((p) => p.kind === 'emp'));
        if (emp && dist(self, emp) < 6) {
          const dir = norm({ x: emp.x - self.x, y: emp.y - self.y });
          addForce({ x: dir.x * 0.7, y: dir.y * 0.7 }, 'pull: EMP', '#7df9ff');
        }
        // 5c. King of the Hill: the hill is a well. Deeper when someone else is scoring.
        const hill = hillPoint(obs);
        if (hill && !onHill(obs)) {
          const u = hillUrgency(obs) * 1.6;
          const dir = norm({ x: hill.x - self.x, y: hill.y - self.y });
          addForce({ x: dir.x * u, y: dir.y * u }, 'pull: hill', '#ffe600');
        }

        // 6. The zone pushes inward near its edge.
        if (obs.zone.shrinking) {
          const dz = dist(self, { x: obs.zone.cx, y: obs.zone.cy });
          const over = dz - (obs.zone.radius - 2);
          if (over > 0) {
            const dir = norm({ x: obs.zone.cx - self.x, y: obs.zone.cy - self.y });
            addForce({ x: dir.x * over * 0.8, y: dir.y * over * 0.8 }, 'pull: safe zone', '#fde047');
          }
        }

        // Local-minimum detector: if we've barely moved for ~2s, add a random wander force.
        history.push({ x: self.x, y: self.y });
        if (history.length > 20) history.shift();
        const stuck = history.length === 20 && dist(history[0], self) < 0.35 && !los;
        if (stuck && obs.tick >= wanderUntil) {
          wanderAngle = rng.range(-Math.PI, Math.PI);
          wanderUntil = obs.tick + 45;
          orbitSign = -orbitSign;
        }
        if (obs.tick < wanderUntil) addForce({ x: DMath.cos(wanderAngle) * 1.2, y: DMath.sin(wanderAngle) * 1.2 }, 'wander (escape minimum)', '#22d3ee');

        const sum = forces.reduce((a, f) => ({ x: a.x + f.dx, y: a.y + f.dy }), { x: 0, y: 0 });
        const mag = len(sum);
        const steer = mag > 0.08 ? steerToward(obs, angleOf(sum), Math.min(1, mag)) : { move: 0, turn: 0 };
        forces.push({ dx: sum.x, dy: sum.y, label: 'resultant', color: '#ffffff' });

        // Missiles home in by themselves: aim straight at the target and let them steer.
        const aimPt = target ? { x: target.x, y: target.y } : undefined;
        const top = [...forces.slice(0, -1)].sort((a, b) => DMath.hypot(b.dx, b.dy) - DMath.hypot(a.dx, a.dy)).slice(0, 2);
        const intent = stuck
          ? 'Forces cancel out: stuck in a local minimum. Wandering to escape.'
          : top.length
            ? `Following the field: strongest forces are ${top.map((f) => f.label).join(' and ')}.`
            : 'Field is flat: drifting.';
        return {
          action: {
            ...steer,
            aim: aimPt ? aimToward(obs, angleTo(self, aimPt)) : 0,
            fire: !!target && los && dist(self, target) < 14 && onTarget(obs, aimPt!, 2.5),
          },
          thought: {
            intent,
            state: stuck || obs.tick < wanderUntil ? 'STUCK' : 'FLOW',
            targetId: target?.id,
            aimPoint: los ? aimPt : undefined,
            vectors: forces,
          },
        };
      },
    };
  },
};
