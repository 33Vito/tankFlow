import { circleHitsWall, lineOfSight } from '../engine/arena';
import { angleTo, dist, norm, pointSegmentDist, type Vec } from '../engine/geometry';
import type { BrainFactory, Observation, TankView, Thought, ThoughtOption } from '../engine/types';
import { DMath } from '../engine/dmath';
import { CHASSIS, WEAPONS } from '../engine/weapons';
import { aimToward, followPath, fmt, hasLos, hillPoint, hillUrgency, incomingThreat, leadPoint, nearest, onTarget, planPath, steerToward, zonePressure } from './kit';

const MOVES = ['advance', 'retreat', 'strafe L', 'strafe R', 'hold'] as const;
type Move = (typeof MOVES)[number];
/** Ticks of lookahead: exactly the laser's charge time, so it plans where you'll be when the beam fires. */
const HORIZON = WEAPONS.laser.charge ?? 15;

/**
 * Oracle: 2-ply minimax over discrete manoeuvres.
 * For each of its 5 moves it imagines all 5 replies of its opponent half a
 * second into the future, scores the resulting positions, and picks the move
 * whose WORST outcome is best. Paranoid by design: it assumes you play perfectly.
 */
export const Oracle: BrainFactory = {
  id: 'oracle',
  name: 'Oracle',
  algorithm: 'Minimax lookahead',
  description: 'Imagines every move and counter-move half a second ahead (the charge time of its laser), then picks the move whose worst case is best.',
  color: '#39ff14',
  chassis: CHASSIS.seer,
  lessons: {
    style: 'minimax: it assumes you will make the best reply and plans for the worst case',
    onKill: 'Minimax picks positions where the opponent has no good reply. Patience pays.',
    onDeath: 'Minimax only looks half a second ahead, and its model of the world is simplified. Beyond the horizon it is blind.',
    onStuck: 'When every option looks equally bad, minimax freezes in place. Paranoia has a cost.',
  },
  create() {
    return {
      think(obs) {
        const self = obs.self;
        const visible = obs.enemies.filter((e) => hasLos(obs, self, e));
        const foe = nearest(self, visible);

        if (!foe) {
          // No line of sight: approach the nearest enemy along an A* route, dodging if needed.
          const near = nearest(self, obs.enemies);
          if (!near) return { action: { move: 0, turn: 0, aim: 0, fire: false }, thought: { intent: 'Board is clear.', state: 'IDLE' } };
          const hill = hillPoint(obs);
          const goal = zonePressure(obs) > 0.2 ? { x: obs.zone.cx, y: obs.zone.cy } : hill && hillUrgency(obs) > 0.4 ? hill : near;
          const plan = planPath(obs, goal);
          const threat = incomingThreat(obs, 18);
          const steer = threat ? steerToward(obs, threat.dodgeAngle) : plan ? followPath(obs, plan.path) : { move: 0, turn: 0 };
          return {
            action: { ...steer, aim: aimToward(obs, angleTo(self, near)), fire: false },
            thought: {
              intent: goal === near ? `No line of sight; nothing to search yet. Closing in on ${near.name} until minimax has a position to evaluate.` : 'No line of sight: taking the hill until minimax has a duel to evaluate.',
              state: 'SEEK',
              targetId: near.id,
              path: plan ? [{ x: self.x, y: self.y }, ...plan.path] : undefined,
            },
          };
        }

        // ---- Minimax: max over my moves of min over their replies ---------
        const myPositions = new Map<Move, Vec>();
        const theirPositions = new Map<Move, Vec>();
        for (const m of MOVES) {
          myPositions.set(m, project(obs, self, foe, m));
          theirPositions.set(m, project(obs, foe, self, m));
        }
        const options: ThoughtOption[] = [];
        const tree: NonNullable<Thought['tree']> = [];
        let bestMove: Move = 'hold';
        let bestVal = -Infinity;
        let bestReply: Move = 'hold';
        let leaves = 0;
        for (const m of MOVES) {
          let worst = Infinity;
          let worstReply: Move = 'hold';
          const replies: { label: string; score: number; worst?: boolean }[] = [];
          for (const r of MOVES) {
            const v = evaluate(obs, foe, myPositions.get(m)!, theirPositions.get(r)!);
            leaves++;
            replies.push({ label: r, score: v });
            if (v < worst) {
              worst = v;
              worstReply = r;
            }
          }
          for (const r of replies) r.worst = r.label === worstReply;
          tree.push({ label: m, score: worst, replies });
          options.push({ label: m, score: worst, note: `worst reply: ${worstReply}` });
          if (worst > bestVal + 1e-9) {
            bestVal = worst;
            bestMove = m;
            bestReply = worstReply;
          }
        }
        for (const o of options) o.chosen = o.label === bestMove;
        for (const n of tree) n.chosen = n.label === bestMove;

        const dest = myPositions.get(bestMove)!;
        const steer = bestMove === 'hold' ? { move: 0, turn: 0 } : steerToward(obs, angleTo(self, dest));
        // The lance fires HORIZON ticks after the trigger: aim where the foe will be then.
        const aimPt = leadPoint(obs, foe);
        const charging = self.charge > 0;
        const fire = !charging && self.cooldown === 0 && onTarget(obs, aimPt, 1.2);
        const end = { x: self.x + DMath.cos(self.turret) * 15, y: self.y + DMath.sin(self.turret) * 15 };
        return {
          action: { ...steer, aim: aimToward(obs, angleTo(self, aimPt)), fire },
          thought: {
            intent: charging
              ? `Lance charging (${self.charge} ticks): tracking where ${foe.name} will be when it fires. Then "${bestMove}".`
              : `Searched ${leaves} futures vs ${foe.name}: "${bestMove}" is safest even if they "${bestReply}" (value ${fmt(bestVal, 2)}).`,
            state: charging ? 'CHARGE' : 'MINIMAX',
            tree,
            shotPath: charging ? [{ x: self.x, y: self.y }, end] : undefined,
            targetId: foe.id,
            aimPoint: aimPt,
            options,
            ghosts: [
              { x: dest.x, y: dest.y, label: `me: ${bestMove}`, color: '#34d399' },
              { ...theirPositions.get(bestReply)!, label: `${foe.name}: ${bestReply}`, color: '#f87171' },
            ],
          },
        };
      },
    };
  },
};

/** Where `who` ends up after HORIZON ticks of manoeuvre `m` relative to `other`. */
function project(obs: Observation, who: TankView, other: TankView, m: Move): Vec {
  if (m === 'hold') return { x: who.x, y: who.y };
  const to = norm({ x: other.x - who.x, y: other.y - who.y });
  const dir =
    m === 'advance' ? to : m === 'retreat' ? { x: -to.x, y: -to.y } : m === 'strafe L' ? { x: to.y, y: -to.x } : { x: -to.y, y: to.x };
  const step = who.spec.maxSpeed * 0.85;
  let p = { x: who.x, y: who.y };
  for (let i = 0; i < HORIZON; i += 3) {
    const q = { x: p.x + dir.x * step * 3, y: p.y + dir.y * step * 3 };
    if (circleHitsWall(obs.map, q.x, q.y, who.spec.radius)) break;
    p = q;
  }
  return p;
}

/** Static evaluation of a future position pair, from my point of view. */
function evaluate(obs: Observation, foe: TankView, me: Vec, them: Vec): number {
  const self = obs.self;
  const d = Math.max(0.5, dist(me, them));
  const los = lineOfSight(obs.map, me.x, me.y, them.x, them.y);
  // My lance is hitscan: distance barely matters to me. Their weapon might care a lot.
  const myHit = 0.9;
  const theirReach = foe.spec.weapon === 'flamer' ? 2.4 : foe.spec.weapon === 'shotgun' ? 4.6 : 14;
  const theirHit = d > theirReach ? 0.05 : Math.min(1, 2.4 / d);
  const myReady = self.cooldown <= HORIZON ? 1 : 0.4;
  const theirReady = foe.cooldown <= HORIZON ? 1 : 0.4;
  const fragility = 1 + (1 - self.hp / self.spec.maxHp);
  let v = 0;
  if (los) {
    v += myHit * myReady * (1 + (1 - foe.hp / foe.spec.maxHp) / 2);
    v -= theirHit * theirReady * fragility;
  } else if (foe.spec.weapon !== 'mortar') {
    v -= 0.15; // no shot for either side: mildly worse than a favourable duel
  } else {
    v -= 0.5; // a mortar does not need line of sight
  }
  // Shells already in flight that would cross my projected path; mortars landing on it.
  for (const b of obs.bullets) {
    if (b.owner === self.id) continue;
    if (b.kind === 'mortar') {
      if (dist(me, { x: b.tx ?? 0, y: b.ty ?? 0 }) < (WEAPONS.mortar.splash ?? 1) + self.spec.radius) v -= 1.5;
      continue;
    }
    const end = { x: b.x + b.vx * HORIZON, y: b.y + b.vy * HORIZON };
    if (pointSegmentDist(me, b, end) < self.spec.radius + 0.2) v -= 1.5;
  }
  v -= Math.abs(d - Math.max(6.5, theirReach + 1)) * 0.04;
  if (obs.zone.shrinking && dist(me, { x: obs.zone.cx, y: obs.zone.cy }) > obs.zone.radius - 1) v -= 1;
  const hill = hillPoint(obs);
  if (hill && obs.hill) v += dist(me, hill) < obs.hill.radius - 0.2 ? hillUrgency(obs) * 0.8 : -dist(me, hill) * 0.03 * hillUrgency(obs);
  return v;
}
