import { getBrain } from '../brains';
import { Match } from '../engine/match';
import { mixSeed } from '../engine/rng';
import { getPreset } from './presets';

export const FOUNDERS = ['ariadne', 'sentinel', 'magnet', 'oracle', 'darwin', 'vendetta'];
export interface EcologyFixture { seed: number; lineup: [string, string]; row: number; col: number }
export interface EcologyRound { matrix: number[][]; fitness: number[]; shares: number[] }
export const equalShares = (n: number) => Array.from({ length: n }, () => 1 / n);

/** One shared map per pair, both spawn orders; diagonal self-play is complementary. */
export function ecologyFixtures(seed: number, generation: number, ids = FOUNDERS): EcologyFixture[] {
  const fixtures: EcologyFixture[] = [];
  for (let i = 0; i < ids.length; i++) for (let j = i + 1; j < ids.length; j++) {
    const map = mixSeed(seed, `ecology:${generation}:${i}:${j}`);
    fixtures.push({ seed: map, lineup: [ids[i], ids[j]], row: i, col: j },
      { seed: map, lineup: [ids[j], ids[i]], row: j, col: i });
  }
  return fixtures;
}
export function ecologyScore(f: EcologyFixture, rules: string): number {
  const match = new Match({ seed: f.seed, entrants: f.lineup.map(id => ({ factory: getBrain(id) })), config: getPreset(rules).config });
  match.run();
  const [a, b] = match.tanks.map(t => Math.max(0, t.hp) / t.spec.maxHp);
  return 0.5 + (a - b) / 2;
}
export function payoffMatrix(n: number, scored: { fixture: EcologyFixture; score: number }[]): number[][] {
  const matrix = Array.from({ length: n }, () => Array(n).fill(0.5) as number[]);
  const sums = Array.from({ length: n }, () => Array(n).fill(0) as number[]);
  const counts = Array.from({ length: n }, () => Array(n).fill(0) as number[]);
  for (const { fixture: { row, col }, score } of scored) {
    sums[row][col] += score; counts[row][col]++;
    sums[col][row] += 1 - score; counts[col][row]++;
  }
  for (let i = 0; i < n; i++) for (let j = 0; j < n; j++)
    if (counts[i][j]) matrix[i][j] = sums[i][j] / counts[i][j];
  return matrix;
}
/** Astra-style discrete replicator dynamics with uniform mutation. */
export function replicate(shares: number[], matrix: number[][], mutation = 0.025): EcologyRound {
  const fitness = matrix.map(row => row.reduce((sum, p, i) => sum + p * shares[i], 0));
  const mean = fitness.reduce((sum, f, i) => sum + f * shares[i], 0);
  const next = shares.map((x, i) => (1 - mutation) * (mean > 0 ? x * fitness[i] / mean : x) + mutation / shares.length);
  const total = next.reduce((sum, x) => sum + x, 0);
  return { matrix, fitness, shares: next.map(x => x / total) };
}
