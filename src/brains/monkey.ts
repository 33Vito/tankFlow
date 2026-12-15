import type { Action, BrainFactory } from '../engine/types';
import { CHASSIS } from '../engine/weapons';

/**
 * Monkey: the random baseline. Every benchmark needs one. If a "clever"
 * algorithm can't reliably beat the Monkey, it isn't clever.
 */
export const Monkey: BrainFactory = {
  id: 'monkey',
  name: 'Monkey',
  algorithm: 'Random baseline',
  description: 'Mashes random buttons on a junk tank whose cannon fires a random weapon every time. It is here so every other brain has to prove it beats chance.',
  color: '#d4d4d4',
  chassis: CHASSIS.junker,
  lessons: {
    style: 'pure randomness: the baseline every algorithm must beat',
    onKill: 'Even a random policy lands hits sometimes. That is why one match proves nothing.',
    onDeath: 'No plan, no memory, no aim. This is what "chance level" looks like.',
    onStuck: 'Random walks bump into walls. A lot.',
  },
  create() {
    let current: Action = { move: 0, turn: 0, aim: 0, fire: false };
    let ticksLeft = 0;
    return {
      think(obs, { rng }) {
        ticksLeft -= obs.config.thinkEvery;
        if (ticksLeft <= 0) {
          current = {
            move: rng.range(-0.6, 1),
            turn: rng.range(-1, 1),
            aim: rng.range(-1, 1),
            fire: false,
          };
          ticksLeft = rng.int(15, 45);
        }
        const fire = rng.chance(0.25);
        return {
          action: { ...current, fire, range: rng.range(2.5, 10) },
          thought: {
            intent: `Rolling dice: throttle ${current.move.toFixed(1)}, turn ${current.turn.toFixed(1)}. New idea in ${Math.max(0, ticksLeft)} ticks.`,
            state: 'RANDOM',
          },
        };
      },
    };
  },
};
