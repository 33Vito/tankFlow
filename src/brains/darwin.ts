import { angleTo, dist, type Vec } from '../engine/geometry';
import type { BrainFactory, Observation, TankView, ThoughtOption } from '../engine/types';
import { aimToward, driveTo, followPath, hasLos, incomingThreat, leadPoint, nearest, planPath, steerToward, zoneCenter, zonePressure } from './kit';
import { DMath } from '../engine/dmath';

/** Every gene lives in [0, 1] and is decoded into a behaviour weight. */
export const GENES = [
  { key: 'aggression', label: 'Aggression' },
  { key: 'range', label: 'Preferred range' },
  { key: 'kite', label: 'Kite when hurt' },
  { key: 'strafe', label: 'Strafe love' },
  { key: 'dodge', label: 'Dodge reflex' },
  { key: 'heal', label: 'Repair hunger' },
  { key: 'zone', label: 'Zone caution' },
  { key: 'trigger', label: 'Trigger looseness' },
  { key: 'lead', label: 'Aim lead' },
  { key: 'bully', label: 'Prefers weak targets' },
  { key: 'courage', label: 'HP-lead courage' },
  { key: 'jink', label: 'Strafe switching' },
] as const;

export type GeneKey = (typeof GENES)[number]['key'];
export type Genome = number[];

/**
 * Champion genome produced offline with `npm run evolve -- --gens 20`
 * (seed 2026; gauntlet: Vendetta, Sentinel, Oracle, Ariadne; generation 18,
 * best fitness on held-out maps). What evolution found: zero aggression yet
 * point-blank range, near-maximal strafing and dodge reflex, and little
 * interest in repair kits. It wins by circling, not by chasing.
 */
export const CHAMPION_GENOME: Genome = [0.0, 0.01, 0.65, 0.96, 0.88, 0.1, 0.49, 0.64, 0.4, 0.38, 0.84, 0.9];

export function decode(genome: Genome): Record<GeneKey, number> {
  const g = Object.fromEntries(GENES.map((gene, i) => [gene.key, Math.min(1, Math.max(0, genome[i] ?? 0.5))])) as Record<GeneKey, number>;
  return g;
}

type Behaviour = 'CHASE' | 'KITE' | 'STRAFE' | 'DODGE' | 'HEAL' | 'ZONE';

export interface DarwinParams {
  genome?: Genome;
}

/**
 * Darwin: a utility AI whose weights were evolved, not hand-tuned.
 * Each think it scores six behaviours with its genes and does the best one.
 * The genes are shown as gauges, so you can see "who" evolution made.
 */
export const Darwin: BrainFactory<DarwinParams> = {
  id: 'darwin',
  name: 'Darwin',
  algorithm: 'Evolved utility AI',
  description: 'Scores six behaviours with 12 weights that a genetic algorithm evolved. Nobody hand-tuned it.',
  color: '#f472b6',
  lessons: {
    style: 'utility AI with weights found by a genetic algorithm, not by a human',
    onKill: 'Evolution found this behaviour by trial and error over hundreds of matches. No human designed it.',
    onDeath: 'Evolved behaviour is only as good as its training opponents. Novel situations expose overfitting.',
    onStuck: 'The evolved weights never learned what to do here: no training match looked like this.',
  },
  create(params) {
    const genome = params?.genome ?? CHAMPION_GENOME;
    const g = decode(genome);
    const preferredRange = 2.5 + g.range * 6;
    const fireTolerance = 0.6 + g.trigger * 1.6;
    let strafeSign = 1;
    let nextJink = 0;
    const gauges = Object.fromEntries(GENES.map((gene) => [gene.label, g[gene.key]]));

    return {
      think(obs, { rng }) {
        const self = obs.self;
        const target = pickTarget(obs, g.bully);
        const hp = self.hp / obs.config.tank.maxHp;
        const threat = incomingThreat(obs, 20);
        const kit = nearest(self, obs.pickups);
        const zp = zonePressure(obs);

        const utilities: Record<Behaviour, number> = { CHASE: 0, KITE: 0, STRAFE: 0, DODGE: 0, HEAL: 0, ZONE: 0 };
        let los = false;
        let d = 99;
        if (target) {
          d = dist(self, target);
          los = hasLos(obs, self, target);
          const hpLead = (self.hp - target.hp) / 100;
          utilities.CHASE = g.aggression * (d > preferredRange || !los ? 1 : 0.2) + g.courage * hpLead;
          utilities.KITE = g.kite * (1 - hp) * 1.5 + (los && d < preferredRange - 1 ? 0.3 : 0);
          utilities.STRAFE = g.strafe * (los ? 1 : 0.1);
        }
        utilities.DODGE = threat ? g.dodge * 1.6 * (1 - threat.eta / 20) + 0.2 : 0;
        utilities.HEAL = kit && hp < 1 ? g.heal * (1 - hp) * 2 * (6 / (6 + dist(self, kit))) : 0;
        utilities.ZONE = zp * g.zone * 3;

        let choice: Behaviour = 'CHASE';
        for (const b of Object.keys(utilities) as Behaviour[]) if (utilities[b] > utilities[choice]) choice = b;

        let steer = { move: 0, turn: 0 };
        let path: Vec[] | undefined;
        let intent = '';
        switch (choice) {
          case 'CHASE': {
            if (target) {
              const plan = planPath(obs, target);
              path = plan?.path;
              steer = plan ? followPath(obs, plan.path) : driveTo(obs, target);
              intent = `Chasing ${target.name} (aggression ${g.aggression.toFixed(2)} beat the alternatives).`;
            }
            break;
          }
          case 'KITE':
            steer = steerToward(obs, angleTo(target!, self) + strafeSign * 0.5);
            intent = `Backing away from ${target!.name} to fight at range ${preferredRange.toFixed(1)}.`;
            break;
          case 'STRAFE':
            if (obs.tick >= nextJink) {
              strafeSign = rng.chance(0.3 + g.jink * 0.6) ? -strafeSign : strafeSign;
              nextJink = obs.tick + 30 + Math.round((1 - g.jink) * 90);
            }
            steer = steerToward(obs, angleTo(self, target!) + (strafeSign * Math.PI) / 2 + (d > preferredRange ? -0.4 * strafeSign : 0.4 * strafeSign));
            intent = `Circling ${target!.name} at ${d.toFixed(1)} tiles.`;
            break;
          case 'DODGE':
            steer = steerToward(obs, threat!.dodgeAngle);
            intent = 'Reflex dodge: a shell is coming.';
            break;
          case 'HEAL': {
            const plan = planPath(obs, kit!);
            path = plan?.path;
            steer = plan ? followPath(obs, plan.path) : driveTo(obs, kit!);
            intent = `Repair kit looks worth ${utilities.HEAL.toFixed(2)}: going for it.`;
            break;
          }
          case 'ZONE': {
            const plan = planPath(obs, zoneCenter(obs));
            path = plan?.path;
            steer = plan ? followPath(obs, plan.path) : driveTo(obs, zoneCenter(obs));
            intent = 'Zone caution kicks in: moving to the centre.';
            break;
          }
        }

        const aimPt = target ? leadPoint(obs, target, g.lead * 1.2) : undefined;
        const fire = !!target && los && Math.abs(angleDiffTo(self, aimPt!)) < DMath.atan2(obs.config.tank.radius * fireTolerance, Math.max(0.5, d));
        const options: ThoughtOption[] = (Object.keys(utilities) as Behaviour[]).map((b) => ({ label: b, score: utilities[b], chosen: b === choice }));
        return {
          action: { ...steer, aim: aimPt ? aimToward(obs, angleTo(self, aimPt)) : 0, fire },
          thought: {
            intent,
            state: choice,
            targetId: target?.id,
            path: path ? [{ x: self.x, y: self.y }, ...path] : undefined,
            aimPoint: los ? aimPt : undefined,
            options,
            gauges,
          },
        };
      },
    };
  },
};

function angleDiffTo(self: TankView, p: Vec): number {
  let a = angleTo(self, p) - self.turret;
  while (a > Math.PI) a -= 2 * Math.PI;
  while (a < -Math.PI) a += 2 * Math.PI;
  return a;
}

function pickTarget(obs: Observation, bully: number): TankView | null {
  let best: TankView | null = null;
  let bestScore = Infinity;
  for (const e of obs.enemies) {
    const s = dist(obs.self, e) * (1 - bully * 0.5) + (e.hp / 10) * bully;
    if (s < bestScore) {
      bestScore = s;
      best = e;
    }
  }
  return best;
}
