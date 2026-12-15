import { angleTo } from '../src/engine/geometry';
import type { BrainFactory, Decision, Observation } from '../src/engine/types';
import { aimToward, driveTo } from '../src/brains/kit';

/** Build a tiny scripted brain for tests. */
export function scripted(id: string, fn: (obs: Observation) => Partial<Decision['action']>): BrainFactory {
  return {
    id,
    name: id,
    algorithm: 'test script',
    description: 'test',
    color: '#fff',
    lessons: { style: 'test' },
    create: () => ({
      think: (obs) => ({ action: { move: 0, turn: 0, aim: 0, fire: false, ...fn(obs) }, thought: { intent: id } }),
    }),
  };
}

export const Idle = scripted('idle', () => ({}));

/** Turns its turret to the first enemy and fires whenever possible. */
export const Gunner = scripted('gunner', (obs) => {
  const e = obs.enemies[0];
  if (!e) return {};
  return { aim: aimToward(obs, angleTo(obs.self, e)), fire: true };
});

/** Drives straight at the first enemy (for collision tests). */
export const Rammer = scripted('rammer', (obs) => {
  const e = obs.enemies[0];
  return e ? driveTo(obs, e) : {};
});

/** Full throttle with a slowly changing turn: scrapes along every wall. */
export const WallScraper = scripted('scraper', (obs) => ({ move: 1, turn: Math.sin(obs.tick / 37) }));
