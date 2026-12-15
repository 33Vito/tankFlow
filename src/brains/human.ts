import { angleTo, type Vec } from '../engine/geometry';
import type { BrainFactory, Chassis, Decision, Observation } from '../engine/types';
import { aimToward, steerToward } from './kit';

/** What a human pilot is doing right now (written by the UI, sampled at the 10 Hz think rate). */
export interface PilotInput {
  /** Desired drive direction in world space (length 0..1; 0 = stop). */
  dx: number;
  dy: number;
  /** World point the turret should look at (null = keep the turret still). */
  aim: Vec | null;
  fire: boolean;
}

/** One sampled input per think tick: enough to replay a human match exactly. */
export type PilotLog = PilotInput[];

export const PILOT_COLOR = '#ffffff';

function decide(obs: Observation, inp: PilotInput): Decision {
  const self = obs.self;
  const mag = Math.min(1, Math.sqrt(inp.dx * inp.dx + inp.dy * inp.dy));
  const steer = mag > 0.15 ? steerToward(obs, angleTo({ x: 0, y: 0 }, { x: inp.dx, y: inp.dy }), mag) : { move: 0, turn: 0 };
  const aim = inp.aim ? aimToward(obs, angleTo(self, inp.aim)) : 0;
  const ax = inp.aim ? inp.aim.x - self.x : 0;
  const ay = inp.aim ? inp.aim.y - self.y : 0;
  const range = inp.aim ? Math.sqrt(ax * ax + ay * ay) : undefined;
  return {
    action: { ...steer, aim, fire: inp.fire, range },
    thought: {
      intent: inp.fire ? 'Human pilot: firing. No algorithm here, just reflexes.' : 'Human pilot: no algorithm, no overlay. The only black box in the arena.',
      state: 'HUMAN',
      aimPoint: inp.aim ?? undefined,
    },
  };
}

/**
 * A brain driven by a live human. Every sampled input is appended to `log`,
 * so the match can be replayed bit-identically with `replayPilot(log)`.
 */
export function livePilot(input: PilotInput, log: PilotLog, chassis?: Chassis): BrainFactory {
  return {
    id: 'human',
    name: 'You',
    algorithm: 'Human pilot',
    description: 'You. Joystick + tap to aim and fire.',
    color: PILOT_COLOR,
    lessons: { style: 'a biological neural network with ~200 ms latency', onDeath: 'Humans get tunnel vision too.' },
    chassis,
    create: () => ({
      think(obs) {
        const snap: PilotInput = { dx: input.dx, dy: input.dy, aim: input.aim ? { x: input.aim.x, y: input.aim.y } : null, fire: input.fire };
        log.push(snap);
        return decide(obs, snap);
      },
    }),
  };
}

/** Replays a recorded human match: same seed + same log = same match. */
export function replayPilot(log: PilotLog, chassis?: Chassis): BrainFactory {
  return {
    ...livePilot({ dx: 0, dy: 0, aim: null, fire: false }, [], chassis),
    create: () => {
      let i = 0;
      return {
        think(obs) {
          const inp = log[i++] ?? { dx: 0, dy: 0, aim: null, fire: false };
          return decide(obs, inp);
        },
      };
    },
  };
}
