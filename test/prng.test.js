import { describe, it } from 'node:test';
import assert from 'node:assert/strict';
import { createRng, createStreamDeriver, deriveRng } from '../src/core/prng.js';

describe('Seeded PRNG & isolated per-tank streams', () => {
  it('produces bit-identical sequences for identical seeds', () => {
    const a = createRng('mindfield-seed-123');
    const b = createRng('mindfield-seed-123');
    for (let i = 0; i < 200; i++) {
      assert.equal(a.next(), b.next());
    }
  });

  it('diverges cleanly for different seeds', () => {
    const a = createRng('seed-alpha');
    const b = createRng('seed-beta');
    let diffs = 0;
    for (let i = 0; i < 50; i++) {
      if (a.next() !== b.next()) diffs++;
    }
    assert.ok(diffs >= 48, `Expected almost all values to differ, got ${diffs}/50`);
  });

  it('respects bounds on next(), range(), and int()', () => {
    const rng = createRng('bounds-check');
    const seen = new Set();
    for (let i = 0; i < 500; i++) {
      const u = rng.next();
      assert.ok(u >= 0 && u < 1, `next() out of [0,1): ${u}`);

      const r = rng.range(-10, 25);
      assert.ok(r >= -10 && r < 25, `range() out of bounds: ${r}`);

      const n = rng.int(3, 7);
      assert.ok(Number.isInteger(n) && n >= 3 && n <= 7, `int() out of [3,7]: ${n}`);
      seen.add(n);
    }
    assert.deepEqual([...seen].sort((x, y) => x - y), [3, 4, 5, 6, 7]);
  });

  it('derives identical per-tank streams via deriveRng and createStreamDeriver', () => {
    const deriver = createStreamDeriver('match-99');
    for (const tankId of ['a-star', 'monte-carlo', 'bayes-hunter']) {
      for (const tick of [0, 1, 42, 999]) {
        const r1 = deriveRng('match-99', tankId, tick);
        const r2 = deriver.derive(tankId, tick);
        for (let i = 0; i < 20; i++) {
          assert.equal(r1.next(), r2.next());
        }
      }
    }
  });

  it('isolates per-tank streams so heavy sampling in one tank never perturbs another', () => {
    const deriver = createStreamDeriver('iso-seed');

    const tankA1 = deriver.derive('monte-carlo', 15);
    const tankB1 = deriver.derive('a-star', 15);
    // Tank A consumes 1,000 random numbers
    for (let i = 0; i < 1000; i++) tankA1.next();
    const seqB1 = Array.from({ length: 30 }, () => tankB1.next());

    // Without Tank A sampling anything
    const tankB2 = deriver.derive('a-star', 15);
    const seqB2 = Array.from({ length: 30 }, () => tankB2.next());

    assert.deepEqual(seqB1, seqB2);

    // Distinct tanks on the same tick produce distinct streams
    const freshA = deriver.derive('monte-carlo', 15);
    const freshB = deriver.derive('a-star', 15);
    assert.notEqual(freshA.next(), freshB.next());

    // Same tank on different ticks produces distinct streams
    const tick15 = deriver.derive('monte-carlo', 15);
    const tick16 = deriver.derive('monte-carlo', 16);
    assert.notEqual(tick15.next(), tick16.next());
  });
});
