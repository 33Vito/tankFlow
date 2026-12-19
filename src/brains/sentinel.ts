import { angleTo, dist, type Vec } from '../engine/geometry';
import type { BrainFactory, Observation, TankView } from '../engine/types';
import { CHASSIS } from '../engine/weapons';
import { aimToward, driveTo, followPath, fmt, hasLos, hillPoint, incomingThreat, leadPoint, nearest, onHill, onTarget, planPath, steerToward, zoneCenter, zonePressure } from './kit';
import { DMath } from '../engine/dmath';

type State = 'PATROL' | 'HUNT' | 'ENGAGE' | 'GRAB' | 'BRACE' | 'EVADE' | 'RETREAT';
const STATES: State[] = ['PATROL', 'HUNT', 'ENGAGE', 'GRAB', 'BRACE', 'EVADE', 'RETREAT'];
/** Scattergun pellets are useless past this. */
const SHOTGUN_RANGE = 4.6;

/**
 * Sentinel: a finite-state machine. Five explicit states, and every switch
 * between them comes with a human-readable reason. The FSM is easy to read
 * and predictable, which is its strength and its weakness.
 */
export const Sentinel: BrainFactory = {
  id: 'sentinel',
  name: 'Sentinel',
  algorithm: 'Finite-state machine',
  description: 'Patrol, hunt, engage, grab, brace, evade, retreat: seven hand-written states driving a slow armoured brick with a scattergun.',
  color: '#ffb800',
  chassis: CHASSIS.bulwark,
  lessons: {
    style: 'a finite-state machine: seven states, explicit rules for switching',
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
    let braceUntil = 0;
    let braceAt: { x: number; y: number } = { x: 0, y: 0 };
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
        const visible = obs.enemies.filter((e) => dist(self, e) < 12 && hasLos(obs, self, e));
        const target = nearest(self, visible);
        if (target) lastSeen = { id: target.id, x: target.x, y: target.y, tick: obs.tick, name: target.name };
        if (lastSeen && !obs.enemies.some((e) => e.id === lastSeen!.id)) lastSeen = null;
        const threat = incomingThreat(obs, 18);

        const shooter = threat ? obs.enemies.find((e) => e.id === threat.shooter) : undefined;
        const repairs = obs.pickups.filter((p) => p.kind === 'repair');
        // Rule: an EMP within 3.5 tiles that would catch at least one enemy is worth a detour.
        const emps = obs.pickups.filter((p) => p.kind === 'emp' && dist(self, p) < 3.5);
        const empNear = emps.find((p) => obs.enemies.some((e) => dist(e, p) < obs.config.emp.radius));
        const empVictims = empNear ? obs.enemies.filter((e) => dist(e, empNear) < obs.config.emp.radius).length : 0;

        // ---- Transition rules, in priority order --------------------------
        // Rule 1: a direct shot or beam arriving too fast to outrun → turn the armoured nose to it.
        if (threat && threat.kind !== 'mortar' && shooter && self.spec.armor > 0 && state !== 'BRACE' && state !== 'EVADE') {
          braceUntil = obs.tick + 15;
          braceAt = { x: shooter.x, y: shooter.y };
          go('BRACE', `${threat.kind === 'beam' ? 'laser charging' : 'shot inbound'} from ${shooter.name}, too slow to dodge: armour forward`);
        } else if (threat && (threat.kind === 'mortar' || threat.kind === 'meteor') && state !== 'EVADE') {
          evadeUntil = obs.tick + 18;
          evadeAngle = threat.dodgeAngle;
          go('EVADE', `${threat.kind} landing ${fmt(threat.miss)} tiles away in ${Math.round(threat.eta)} ticks`);
        } else if (state === 'BRACE' && obs.tick < braceUntil) {
          // keep bracing
        } else if (state === 'EVADE' && obs.tick < evadeUntil) {
          // keep dodging
        } else if (self.hp <= 50 && (repairs.length || (target && self.hp < target.hp))) {
          go('RETREAT', repairs.length ? `HP ${Math.round(self.hp)} ≤ 50 and a repair kit is available` : `HP ${Math.round(self.hp)} ≤ 50 and losing the trade`);
        } else if (empNear && state !== 'GRAB') {
          go('GRAB', `EMP charge ${fmt(dist(self, empNear))} tiles away with ${empVictims} enem${empVictims === 1 ? 'y' : 'ies'} near it`);
        } else if (state === 'GRAB' && empNear) {
          // keep grabbing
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
            const hill = hillPoint(obs);
            const wp = zonePressure(obs) > 0 ? zoneCenter(obs) : hill ?? pts[waypoint % pts.length];
            if (hill && onHill(obs)) {
              steer = { move: 0, turn: 0 };
              intent = 'Patrol rule for this mode: sit on the hill and hold it.';
              break;
            }
            const plan = planPath(obs, wp);
            path = plan?.path;
            steer = plan ? followPath(obs, plan.path, 0.8) : driveTo(obs, wp, 0.8);
            intent = hill ? 'Patrol rule for this mode: go hold the hill.' : `Patrolling to waypoint ${(waypoint % pts.length) + 1}/${pts.length}.`;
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
            if (d > SHOTGUN_RANGE - 1.2) {
              // Close the gap nose-first: the armour leads the way.
              steer = steerToward(obs, toT + strafeSign * 0.35, 1, false);
              intent = `Engaging ${t.name}: closing to scattergun range nose-first (${fmt(d)} tiles).`;
            } else {
              steer = d < 1.6 ? steerToward(obs, toT + Math.PI) : steerToward(obs, toT + strafeSign * (Math.PI / 2));
              intent = `Engaging ${t.name} at ${fmt(d)} tiles: scattergun range. Strafing ${strafeSign > 0 ? 'right' : 'left'}.`;
            }
            aimPt = engageAim;
            break;
          }
          case 'GRAB': {
            const p = empNear!;
            steer = driveTo(obs, p);
            aimPt = engageAim;
            intent = `Grabbing the EMP: ${empVictims} enem${empVictims === 1 ? 'y' : 'ies'} in its blast radius.`;
            break;
          }
          case 'BRACE': {
            // Point the hull (and its frontal armour) at the shooter; stay put and keep the gun on target.
            const ang = angleTo(self, braceAt);
            steer = { move: 0, turn: steerToward(obs, ang, 1, false).turn };
            aimPt = engageAim ?? braceAt;
            intent = `Bracing: nose toward the shooter so the ${Math.round(self.spec.armor * 100)}% frontal armour takes the hit.`;
            break;
          }
          case 'EVADE': {
            steer = steerToward(obs, evadeAngle);
            aimPt = engageAim;
            intent = 'Clearing the mortar landing zone.';
            break;
          }
          case 'RETREAT': {
            const kit = nearest(self, repairs);
            const goal = kit ?? safestCorner(obs);
            const plan = planPath(obs, goal);
            path = plan?.path;
            steer = plan ? followPath(obs, plan.path) : driveTo(obs, goal);
            aimPt = engageAim;
            intent = kit ? `Falling back to the repair kit (${fmt(dist(self, kit))} tiles).` : 'Falling back to the safest corner.';
            break;
          }
        }
        const fire = !!target && !!engageAim && dist(self, target) < SHOTGUN_RANGE && onTarget(obs, engageAim);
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
