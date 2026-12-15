import { angleTo, dist, type Vec } from '../engine/geometry';
import type { BrainFactory, Observation, TankView } from '../engine/types';
import { aimToward, driveTo, followPath, fmt, hasLos, incomingThreat, leadPoint, nearest, onTarget, planPath, steerToward, zoneCenter, zonePressure } from './kit';
import { DMath } from '../engine/dmath';

type State = 'PATROL' | 'HUNT' | 'ENGAGE' | 'EVADE' | 'RETREAT';
const STATES: State[] = ['PATROL', 'HUNT', 'ENGAGE', 'EVADE', 'RETREAT'];

/**
 * Sentinel: a finite-state machine. Five explicit states, and every switch
 * between them comes with a human-readable reason. The FSM is easy to read
 * and predictable, which is its strength and its weakness.
 */
export const Sentinel: BrainFactory = {
  id: 'sentinel',
  name: 'Sentinel',
  algorithm: 'Finite-state machine',
  description: 'Patrol, hunt, engage, evade, retreat: five hand-written states with explicit switching rules.',
  color: '#f59e0b',
  lessons: {
    style: 'a finite-state machine: five states, explicit rules for switching',
    onKill: 'Simple rules, executed with discipline. FSMs still power most video-game AI.',
    onDeath: 'An FSM only handles situations its designer foresaw. Anything else falls between the states.',
    onStuck: 'The FSM keeps flipping between two states: classic "state thrashing".',
  },
  create() {
    let state: State = 'PATROL';
    let reason = 'Match start: begin patrol.';
    let lastSeen: { id: number; x: number; y: number; tick: number; name: string } | null = null;
    let waypoint = 0;
    let evadeUntil = 0;
    let evadeAngle = 0;
    let strafeSign = 1;
    let strafeFlip = 0;

    const go = (next: State, why: string) => {
      if (next !== state) {
        reason = `${state} → ${next}: ${why}`;
        state = next;
      }
    };

    return {
      think(obs, { rng }) {
        const self = obs.self;
        const visible = obs.enemies.filter((e) => dist(self, e) < 11 && hasLos(obs, self, e));
        const target = nearest(self, visible);
        if (target) lastSeen = { id: target.id, x: target.x, y: target.y, tick: obs.tick, name: target.name };
        if (lastSeen && !obs.enemies.some((e) => e.id === lastSeen!.id)) lastSeen = null;
        const threat = incomingThreat(obs, 18);

        // ---- Transition rules, in priority order --------------------------
        if (threat && state !== 'EVADE') {
          evadeUntil = obs.tick + 12;
          evadeAngle = threat.dodgeAngle;
          go('EVADE', `shell inbound, impact in ${Math.round(threat.eta)} ticks`);
        } else if (state === 'EVADE' && obs.tick < evadeUntil) {
          // keep dodging
        } else if (self.hp <= 40 && (obs.pickups.length || (target && self.hp < target.hp))) {
          go('RETREAT', obs.pickups.length ? `HP ${Math.round(self.hp)} ≤ 40 and a repair kit is available` : `HP ${Math.round(self.hp)} ≤ 40 and losing the trade`);
        } else if (target) {
          go('ENGAGE', `eyes on ${target.name} at ${fmt(dist(self, target))} tiles`);
        } else if (lastSeen && obs.tick - lastSeen.tick < 180) {
          go('HUNT', `lost sight of ${lastSeen.name}, checking last known position`);
        } else {
          go('PATROL', 'nothing in sight');
        }

        // ---- State behaviours -------------------------------------------
        let steer = { move: 0, turn: 0 };
        let path: Vec[] | undefined;
        let intent = '';
        let aimPt: Vec | undefined;
        const engageAim = target ? leadPoint(obs, target) : undefined;

        switch (state) {
          case 'PATROL': {
            const pts = patrolPoints(obs);
            if (dist(self, pts[waypoint % pts.length]) < 1.5) waypoint++;
            const wp = zonePressure(obs) > 0 ? zoneCenter(obs) : pts[waypoint % pts.length];
            const plan = planPath(obs, wp);
            path = plan?.path;
            steer = plan ? followPath(obs, plan.path, 0.8) : driveTo(obs, wp, 0.8);
            intent = `Patrolling to waypoint ${(waypoint % pts.length) + 1}/${pts.length}.`;
            break;
          }
          case 'HUNT': {
            const plan = planPath(obs, lastSeen!);
            path = plan?.path;
            steer = plan ? followPath(obs, plan.path) : driveTo(obs, lastSeen!);
            aimPt = lastSeen!;
            if (dist(self, lastSeen!) < 1.2) lastSeen = null;
            intent = `Searching where ${lastSeen?.name ?? 'the enemy'} was last seen.`;
            break;
          }
          case 'ENGAGE': {
            const t = target as TankView;
            const d = dist(self, t);
            if (obs.tick >= strafeFlip) {
              strafeSign = rng.chance(0.5) ? 1 : -1;
              strafeFlip = obs.tick + rng.int(45, 90);
            }
            const toT = angleTo(self, t);
            const radial = d > 7 ? 0.8 : d < 3.5 ? -0.8 : 0;
            const ang = toT + strafeSign * (Math.PI / 2) * (1 - Math.abs(radial) * 0.5);
            steer = radial < 0 ? steerToward(obs, toT + Math.PI + strafeSign * 0.6) : steerToward(obs, ang);
            aimPt = engageAim;
            intent = `Engaging ${t.name}: strafing ${strafeSign > 0 ? 'right' : 'left'} at ${fmt(d)} tiles.`;
            break;
          }
          case 'EVADE': {
            steer = steerToward(obs, evadeAngle);
            aimPt = engageAim;
            intent = 'Side-stepping an incoming shell.';
            break;
          }
          case 'RETREAT': {
            const kit = nearest(self, obs.pickups);
            const goal = kit ?? safestCorner(obs);
            const plan = planPath(obs, goal);
            path = plan?.path;
            steer = plan ? followPath(obs, plan.path) : driveTo(obs, goal);
            aimPt = engageAim;
            intent = kit ? `Falling back to the repair kit (${fmt(dist(self, kit))} tiles).` : 'Falling back to the safest corner.';
            break;
          }
        }
        const fire = !!target && !!engageAim && onTarget(obs, engageAim);
        return {
          action: { ...steer, aim: aimToward(obs, angleTo(self, aimPt ?? path?.[0] ?? { x: self.x + DMath.cos(self.heading), y: self.y + DMath.sin(self.heading) })), fire },
          thought: {
            intent,
            state,
            targetId: target?.id,
            path: path ? [{ x: self.x, y: self.y }, ...path] : undefined,
            aimPoint: target ? engageAim : undefined,
            fsm: { states: STATES, current: state, transition: reason },
          },
        };
      },
    };
  },
};

function patrolPoints(obs: Observation): Vec[] {
  const { cols, rows } = obs.map;
  return [
    { x: cols * 0.25, y: rows * 0.3 },
    { x: cols * 0.75, y: rows * 0.3 },
    { x: cols * 0.75, y: rows * 0.7 },
    { x: cols * 0.25, y: rows * 0.7 },
  ].map((p) => ({ x: Math.floor(p.x) + 0.5, y: Math.floor(p.y) + 0.5 }))
    .map((p) => (obs.map.walls[Math.floor(p.y) * cols + Math.floor(p.x)] ? { x: cols / 2, y: rows / 2 } : p));
}

function safestCorner(obs: Observation): Vec {
  let best = obs.map.spawns[0];
  let bestScore = -Infinity;
  for (const s of obs.map.spawns) {
    const score = Math.min(...obs.enemies.map((e) => dist(s, e)), 99) - (obs.zone.shrinking ? dist(s, { x: obs.zone.cx, y: obs.zone.cy }) : 0);
    if (score > bestScore) {
      bestScore = score;
      best = s;
    }
  }
  return best;
}
