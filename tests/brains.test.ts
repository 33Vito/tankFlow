import { describe, expect, it } from 'vitest';
import { BRAINS, Monkey } from '../src/brains';
import { Match, runMatch } from '../src/engine/match';

describe('Brain contract', () => {
  it('every brain explains every decision with a valid Thought', () => {
    for (const seed of [21, 22]) {
      const m = new Match({ seed, entrants: BRAINS.slice(0, 6).map((factory) => ({ factory })), record: true });
      m.run();
      expect(m.events.filter((e) => e.type === 'brainError')).toEqual([]);
      for (const f of m.frames.slice(1)) {
        f.thoughts.forEach((t, i) => {
          if (!f.tanks[i].alive && !t) return;
          expect(t, `tank ${i} at tick ${f.tick}`).toBeTruthy();
          expect(t!.intent.length).toBeGreaterThan(3);
          for (const o of t!.options ?? []) expect(Number.isFinite(o.score)).toBe(true);
          for (const v of t!.vectors ?? []) expect(Number.isFinite(v.dx + v.dy)).toBe(true);
        });
      }
    }
  });

  it('brain metadata is complete and ids are unique', () => {
    expect(new Set(BRAINS.map((b) => b.id)).size).toBe(BRAINS.length);
    for (const b of BRAINS) {
      expect(b.name && b.algorithm && b.description && b.lessons.style && b.color).toBeTruthy();
    }
  });
});

describe('Baseline sanity', () => {
  // Every real algorithm must beat the random baseline most of the time.
  for (const brain of BRAINS.filter((b) => b.id !== 'monkey')) {
    it(`${brain.name} (${brain.algorithm}) beats Monkey in >= 80% of duels`, () => {
      let wins = 0;
      let games = 0;
      for (const seed of [101, 102, 103, 104, 105]) {
        for (const lineup of [
          [brain, Monkey],
          [Monkey, brain],
        ]) {
          const r = runMatch({ seed, entrants: lineup.map((factory) => ({ factory })) });
          games++;
          if (r.winner !== null && r.tanks[r.winner].brainId === brain.id) wins++;
        }
      }
      expect(wins / games).toBeGreaterThanOrEqual(0.8);
    });
  }
});
