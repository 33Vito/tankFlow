import { readdirSync, readFileSync } from 'node:fs';
import { join } from 'node:path';
import { describe, expect, it } from 'vitest';
import { BRAINS } from '../src/brains';
import { atan, atan2, cos, hypot, sin } from '../src/engine/dmath';
import { runMatch } from '../src/engine/match';
import { Rng } from '../src/engine/rng';

const close = (a: number, b: number) => Math.abs(a - b) <= 4e-16 * Math.max(1, Math.abs(b));

describe('DMath (engine-independent math)', () => {
  it('matches Math.* to within a few ulps', () => {
    const rng = new Rng(1);
    for (let i = 0; i < 20000; i++) {
      const x = rng.range(-60, 60);
      expect(close(sin(x), Math.sin(x)), `sin(${x})`).toBe(true);
      expect(close(cos(x), Math.cos(x)), `cos(${x})`).toBe(true);
      const y = rng.range(-30, 30);
      const z = rng.range(-30, 30);
      expect(close(atan2(y, z), Math.atan2(y, z)), `atan2(${y},${z})`).toBe(true);
      expect(close(atan(y), Math.atan(y)), `atan(${y})`).toBe(true);
      expect(close(hypot(y, z), Math.hypot(y, z))).toBe(true);
    }
  });

  it('handles atan2 edge cases like Math.atan2', () => {
    const cases: [number, number][] = [[0, 1], [-0, 1], [0, -1], [-0, -1], [1, 0], [-1, 0], [0, 0], [1, -1e-300], [5, Infinity], [Infinity, Infinity], [-Infinity, -Infinity]];
    for (const [y, x] of cases) expect(Object.is(atan2(y, x), Math.atan2(y, x)) || close(atan2(y, x), Math.atan2(y, x)), `atan2(${y},${x})`).toBe(true);
  });
});

describe('Cross-engine determinism guard', () => {
  it('simulation code never calls engine-approximated Math functions or Math.random', () => {
    const dirs = ['src/engine', 'src/brains', 'src/narrate', 'src/modes'];
    const banned = /(?<![\w.])Math\.(sin|cos|tan|asin|acos|atan|atan2|sinh|cosh|tanh|hypot|exp|expm1|log|log1p|log2|log10|pow|cbrt|random)\s*\(/;
    const offenders: string[] = [];
    for (const d of dirs) {
      for (const f of readdirSync(d)) {
        if (!f.endsWith('.ts') || f === 'dmath.ts') continue;
        readFileSync(join(d, f), 'utf8')
          .split('\n')
          .forEach((line, i) => {
            if (banned.test(line) && !line.trim().startsWith('*') && !line.trim().startsWith('//')) offenders.push(`${d}/${f}:${i + 1}: ${line.trim()}`);
          });
      }
    }
    expect(offenders).toEqual([]);
  });

  it('golden match: seed 7, six brains, standard rules', () => {
    // v2 rules (chassis, weapons, crates, EMP). Verified identical in Node (V8 13.6)
    // and Chromium 160, together with 7 modes x 3 seeds x 8 tanks and a 168-match league.
    // If you intentionally change rules or brains, update this fingerprint (and mention it in the commit).
    const r = runMatch({ seed: 7, entrants: BRAINS.slice(0, 6).map((factory) => ({ factory })) });
    expect({ hash: r.hash, ticks: r.ticks }).toEqual({ hash: '80e7cd30', ticks: 637 });
  });
});
