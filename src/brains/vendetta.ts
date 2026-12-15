import { angleTo, dist, type Vec } from '../engine/geometry';
import type { BrainFactory, Observation, TankView, ThoughtOption } from '../engine/types';
import { CHASSIS } from '../engine/weapons';
import { aimToward, driveTo, followPath, hasLos, hillPoint, hpFrac, incomingThreat, leadPoint, nearest, onHill, onTarget, planPath, steerToward, zoneCenter, zonePressure } from './kit';

/** The flamethrower reaches this far. */
const BURN_RANGE = 2.4;

export interface VendettaParams {
  /** How fast anger builds (0..1). */
  temper?: number;
  /** Resistance to fear (0..1). */
  nerve?: number;
  /** Picks on the strongest enemy when it has no grudge (0..1). */
  pride?: number;
}

type Mode = 'STALK' | 'RAMPAGE' | 'FLEE';

/**
 * Vendetta: a personality-driven agent with an emotion model.
 * Events (getting hit, near misses, kills) change three moods: anger, fear
 * and confidence. It also keeps a grudge ledger: whoever hurt it most
 * becomes its nemesis. Decisions come from moods, not from optimisation,
 * which makes it dramatic, readable and exploitable.
 */
export const Vendetta: BrainFactory<VendettaParams> = {
  id: 'vendetta',
  name: 'Vendetta',
  algorithm: 'Emotion model',
  description: 'Never forgets who shot it. Anger, fear and confidence decide whether it stalks, rampages or flees, in a heavy tank with a flamethrower.',
  color: '#ff3131',
  chassis: CHASSIS.berserker,
  lessons: {
    style: 'an emotion model: grudges, anger and fear drive every decision',
    onKill: 'Revenge served. Emotional agents are predictable, but they also commit.',
    onDeath: 'Anger narrowed its attention to one enemy, and it ignored the other threats on the field.',
    onStuck: 'Torn between fear and anger, it hesitates.',
  },
  create(params) {
    const temper = params?.temper ?? 0.8;
    const nerve = params?.nerve ?? 0.5;
    const pride = params?.pride ?? 0.6;
    let anger = 0.15;
    let fear = 0;
    let confidence = 0.5;
    const grudges = new Map<number, number>();
    const names = new Map<number, string>();
    let mood = '';
    let strafeSign = 1;

    return {
      think(obs, { rng }) {
        const self = obs.self;
        for (const e of obs.enemies) names.set(e.id, e.name);

        // ---- Feel: update emotions from what just happened ----------------
        for (const ev of obs.recentEvents) {
          if (ev.type === 'hit' && ev.victim === self.id) {
            grudges.set(ev.shooter, (grudges.get(ev.shooter) ?? 0) + ev.damage);
            anger = Math.min(1, anger + 0.25 * temper);
            fear = Math.min(1, fear + 0.12 * (1 - nerve));
            confidence = Math.max(0, confidence - 0.1);
            mood = rng.pick([`${names.get(ev.shooter)} hit me. Nobody hits me.`, `That's it, ${names.get(ev.shooter)}. It's personal now.`, `Noted, ${names.get(ev.shooter)}. Noted.`]);
          } else if (ev.type === 'hit' && ev.shooter === self.id) {
            confidence = Math.min(1, confidence + 0.1);
            anger = Math.max(0, anger - 0.05);
          } else if (ev.type === 'nearMiss' && ev.tank === self.id) {
            fear = Math.min(1, fear + 0.06 * (1 - nerve));
            anger = Math.min(1, anger + 0.05 * temper);
          } else if (ev.type === 'kill' && ev.killer === self.id) {
            const wasNemesis = (grudges.get(ev.victim) ?? 0) > 0;
            confidence = Math.min(1, confidence + 0.3);
            anger = Math.max(0, anger - (wasNemesis ? 0.5 : 0.15));
            grudges.delete(ev.victim);
            mood = wasNemesis ? 'Revenge. Finally.' : 'One down.';
          } else if (ev.type === 'kill' && ev.killer !== self.id && grudges.has(ev.victim)) {
            const owed = grudges.get(ev.victim)!;
            grudges.delete(ev.victim);
            if (ev.killer !== null) {
              grudges.set(ev.killer, (grudges.get(ev.killer) ?? 0) + owed / 2);
              mood = `${names.get(ev.killer)} stole my revenge! Now ${names.get(ev.killer)} pays.`;
            }
          } else if (ev.type === 'pickup' && ev.tank === self.id) {
            fear = Math.max(0, fear - 0.25);
            mood = ev.kind === 'emp' ? 'Lights out, everyone.' : 'Patched up. Feeling brave again.';
          } else if (ev.type === 'emp' && ev.jammed.includes(self.id)) {
            anger = Math.min(1, anger + 0.3 * temper);
            grudges.set(ev.tank, (grudges.get(ev.tank) ?? 0) + 15);
            mood = `${names.get(ev.tank)} fried my circuits. Unforgivable.`;
          }
        }
        // Moods drift: anger cools, fear tracks damage.
        anger *= 0.993;
        const hp = hpFrac(self);
        fear += ((1 - hp) * (1 - nerve * 0.6) - fear) * 0.05;
        confidence += (hp * 0.7 - confidence) * 0.02;
        for (const id of [...grudges.keys()]) if (!obs.enemies.some((e) => e.id === id)) grudges.delete(id);

        // ---- Choose: nemesis first, else the proudest target --------------
        let nemesis: TankView | null = null;
        let maxGrudge = 0;
        for (const e of obs.enemies) {
          const gr = grudges.get(e.id) ?? 0;
          if (gr > maxGrudge) {
            maxGrudge = gr;
            nemesis = e;
          }
        }
        const target =
          nemesis ??
          (pride > 0.5 ? [...obs.enemies].sort((a, b) => b.hp - a.hp || dist(self, a) - dist(self, b))[0] : nearest(self, obs.enemies)) ??
          null;

        let mode: Mode = 'STALK';
        if (fear > anger + 0.1 && fear > 0.35) mode = 'FLEE';
        else if (anger > 0.55) mode = 'RAMPAGE';

        let steer = { move: 0, turn: 0 };
        let path: Vec[] | undefined;
        let intent: string;
        const los = target ? hasLos(obs, self, target) : false;
        const threat = incomingThreat(obs, 18);
        let empGrab: Vec | null = null;

        if (zonePressure(obs) > 0.3) {
          const plan = planPath(obs, zoneCenter(obs));
          path = plan?.path;
          steer = plan ? followPath(obs, plan.path) : driveTo(obs, zoneCenter(obs));
          intent = 'Even grudges wait for the zone.';
        } else if (mode === 'FLEE') {
          const kit = nearest(self, obs.pickups.filter((p) => p.kind === 'repair'));
          const goal = kit ?? farthestSpawn(obs);
          const plan = planPath(obs, goal);
          path = plan?.path;
          steer = threat ? steerToward(obs, threat.dodgeAngle) : plan ? followPath(obs, plan.path) : driveTo(obs, goal);
          intent = kit ? 'Too hurt. Too scared. Need that repair kit.' : 'Too hurt. Too scared. Running.';
        } else if (target && (empGrab = obs.pickups.find((p) => p.kind === 'emp' && dist(self, p) < 4 && dist(target, p) < obs.config.emp.radius) ?? null)) {
          steer = driveTo(obs, empGrab);
          intent = `An EMP right next to ${target.name}. Spite is a strategy.`;
        } else if (target && mode === 'RAMPAGE') {
          const plan = planPath(obs, target);
          path = plan?.path;
          steer = los && dist(self, target) < 1.4 ? { move: 0, turn: 0 } : los && dist(self, target) < 4 ? driveTo(obs, target) : plan ? followPath(obs, plan.path) : driveTo(obs, target);
          intent = nemesis ? `RAMPAGE: charging ${target.name} to burn it. Ignoring everything else.` : `RAMPAGE: charging ${target.name}.`;
        } else if (!nemesis && pride > 0.5 && obs.hill && !onHill(obs) && obs.hill.holder !== null) {
          const hill = hillPoint(obs)!;
          const plan = planPath(obs, hill);
          path = plan?.path;
          steer = plan ? followPath(obs, plan.path) : driveTo(obs, hill);
          intent = 'Someone is sitting on MY hill. Pride says: burn them off it.';
        } else if (target) {
          const d = dist(self, target);
          if (threat && d > BURN_RANGE + 1) steer = steerToward(obs, threat.dodgeAngle);
          else if (!los || d > BURN_RANGE + 2.5) {
            const plan = planPath(obs, target);
            path = plan?.path;
            steer = plan ? followPath(obs, plan.path, 0.9) : driveTo(obs, target);
          } else if (d > BURN_RANGE - 0.6) {
            // Close in on a curve, so straight shots miss.
            if (rng.chance(0.04)) strafeSign = -strafeSign;
            steer = steerToward(obs, angleTo(self, target) + strafeSign * 0.5);
          } else {
            if (rng.chance(0.03)) strafeSign = -strafeSign;
            steer = steerToward(obs, angleTo(self, target) + (strafeSign * Math.PI) / 2);
          }
          intent = nemesis ? `Stalking my nemesis, ${target.name}. Getting within burning range.` : pride > 0.5 ? `Going after ${target.name}, the strongest one here. Pride.` : `Stalking ${target.name}.`;
        } else {
          intent = 'Nobody left to hate.';
        }

        const aimPt = target ? leadPoint(obs, target) : undefined;
        const slack = mode === 'RAMPAGE' ? 2.5 : 1;
        const options: ThoughtOption[] = [...grudges.entries()]
          .sort((a, b) => b[1] - a[1])
          .map(([id, v]) => ({ label: names.get(id) ?? `#${id}`, score: v, chosen: nemesis?.id === id, note: 'grudge (damage owed)' }));
        return {
          action: {
            ...steer,
            aim: aimPt ? aimToward(obs, angleTo(self, aimPt)) : 0,
            fire: !!target && los && dist(self, target) < BURN_RANGE + target.spec.radius && onTarget(obs, aimPt!, slack),
          },
          thought: {
            intent: mood ? `"${mood}" ${intent}` : intent,
            state: mode,
            targetId: target?.id,
            path: path ? [{ x: self.x, y: self.y }, ...path] : undefined,
            aimPoint: los ? aimPt : undefined,
            options,
            gauges: { anger, fear, confidence },
          },
        };
      },
    };
  },
};

function farthestSpawn(obs: Observation): Vec {
  let best = obs.map.spawns[0];
  let bd = -1;
  for (const s of obs.map.spawns) {
    const d = Math.min(...obs.enemies.map((e) => dist(s, e)), 99);
    if (d > bd) {
      bd = d;
      best = s;
    }
  }
  return best;
}
