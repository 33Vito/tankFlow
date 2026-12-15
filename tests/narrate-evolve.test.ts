import { describe, expect, it } from 'vitest';
import { BRAINS, getBrain } from '../src/brains';
import { Match } from '../src/engine/match';
import { commentate, keyMoments } from '../src/narrate/commentator';
import { DEFAULT_EVOLUTION, Evolution } from '../src/modes/evolution';
import { Gunner, Idle } from './helpers';

const metaOf = (m: Match) =>
  m.tanks.map((t, i) => {
    const f = i === 0 ? Gunner : Idle;
    return { name: t.name, algorithm: f.algorithm, color: '#fff', lessons: { style: 'test', onDeath: 'it stood still' } };
  });

describe('Commentator', () => {
  it('calls first blood, explains the loss, and marks key moments', () => {
    const m = new Match({ seed: 11, entrants: [{ factory: Gunner }, { factory: Idle }], config: { obstacleDensity: 0, zone: { enabled: false }, bullet: { life: 200 } }, record: true });
    const res = m.run();
    const comments = commentate(m.frames, metaOf(m), m.map, m.seed, res);
    const text = comments.map((c) => c.text).join('\n');
    expect(text).toMatch(/FIRST BLOOD|First blood/);
    expect(text).toContain('Why idle lost: it stood still');
    expect(text).toMatch(/gunner WINS/);
    const moments = keyMoments(comments);
    expect(moments.length).toBeGreaterThanOrEqual(1);
    expect(moments.every((c) => c.importance === 3)).toBe(true);
    // Comments are in chronological order.
    for (let i = 1; i < comments.length; i++) expect(comments[i].tick).toBeGreaterThanOrEqual(comments[i - 1].tick);
  });

  it('is deterministic for real brains', () => {
    const run = () => {
      const m = new Match({ seed: 5, entrants: BRAINS.slice(0, 4).map((factory) => ({ factory })), record: true });
      const r = m.run();
      return commentate(m.frames, m.tanks.map((t) => ({ ...getBrain(t.brainId), name: t.name })), m.map, m.seed, r);
    };
    expect(run()).toEqual(run());
  });
});

describe('Evolution', () => {
  it('runs reproducible generations with elitism', () => {
    const spec = { ...DEFAULT_EVOLUTION, populationSize: 6, gauntlet: ['monkey'], trainSeedsPerGen: 1, validationSeeds: 1, fixedTrainingSeeds: true, config: { maxTicks: 600 } };
    const resolve = (id: string) => ({ factory: getBrain(id) });
    const a = new Evolution(spec, resolve);
    const b = new Evolution(spec, resolve);
    const ha = [a.runGeneration(), a.runGeneration()];
    const hb = [b.runGeneration(), b.runGeneration()];
    expect(ha).toEqual(hb);
    expect(a.population).toHaveLength(6);
    // With fixed seeds and elitism, the best fitness can never go down.
    expect(ha[1].bestFitness).toBeGreaterThanOrEqual(ha[0].bestFitness);
    expect(a.matchesPerGeneration()).toBe(6 * 1 * 1 + 1);
  });
});
