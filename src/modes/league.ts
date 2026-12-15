import type { ConfigOverrides } from '../engine/config';
import { runMatch } from '../engine/match';
import type { Entrant, MatchResult } from '../engine/types';

export type LeagueFormat = 'duel' | 'ffa';

export interface LeagueSpec {
  brainIds: string[];
  seeds: number[];
  format: LeagueFormat;
  config?: ConfigOverrides;
}

export interface Fixture {
  index: number;
  seed: number;
  /** Brain ids in spawn order. */
  lineup: string[];
}

/**
 * Duel: every pair meets on every seed, twice (sides swapped), so neither
 * spawn corner nor map luck can decide the table.
 * FFA: everyone on every seed, with the lineup rotated so spawns are shared out.
 */
export function schedule(spec: LeagueSpec): Fixture[] {
  const out: Fixture[] = [];
  const ids = spec.brainIds;
  if (spec.format === 'duel') {
    for (const seed of spec.seeds) {
      for (let i = 0; i < ids.length; i++) {
        for (let j = i + 1; j < ids.length; j++) {
          out.push({ index: out.length, seed, lineup: [ids[i], ids[j]] });
          out.push({ index: out.length, seed, lineup: [ids[j], ids[i]] });
        }
      }
    }
  } else {
    const n = Math.min(6, ids.length);
    spec.seeds.forEach((seed, k) => {
      const rot = ids.map((_, i) => ids[(i + k) % ids.length]).slice(0, n);
      out.push({ index: out.length, seed, lineup: rot });
    });
  }
  return out;
}

export function playFixture(f: Fixture, resolve: (id: string) => Entrant, config?: ConfigOverrides): MatchResult {
  return runMatch({ seed: f.seed, entrants: f.lineup.map(resolve), config });
}

export interface Standing {
  id: string;
  played: number;
  wins: number;
  draws: number;
  losses: number;
  points: number;
  elo: number;
  /** Wilson 95% interval on the win rate (draws count half). */
  winRate: number;
  ciLow: number;
  ciHigh: number;
  damageDealt: number;
  accuracy: number;
  kills: number;
}

/** Accumulates results into a table, an Elo ladder and a head-to-head matrix. */
export class LeagueTable {
  private rows = new Map<string, Standing & { shots: number; hits: number; score: number }>();
  /** h2h[a][b] = { score (wins + draws/2) of a vs b, games } */
  readonly h2h: Record<string, Record<string, { score: number; games: number; fixtures: number[] }>> = {};
  readonly results: { fixture: Fixture; result: MatchResult }[] = [];

  constructor(readonly ids: string[], readonly format: LeagueFormat) {
    for (const id of ids) {
      this.rows.set(id, { id, played: 0, wins: 0, draws: 0, losses: 0, points: 0, elo: 1000, winRate: 0, ciLow: 0, ciHigh: 0, damageDealt: 0, accuracy: 0, kills: 0, shots: 0, hits: 0, score: 0 });
      this.h2h[id] = {};
      for (const o of ids) this.h2h[id][o] = { score: 0, games: 0, fixtures: [] };
    }
  }

  add(fixture: Fixture, result: MatchResult) {
    this.results.push({ fixture, result });
    const n = result.tanks.length;
    const ids = fixture.lineup;
    // Per-tank outcome: 1 win, 0.5 draw, 0 loss (FFA: scaled by placement).
    const outcome = result.tanks.map((t) => {
      if (this.format === 'duel') return result.winner === null ? 0.5 : result.winner === t.id ? 1 : 0;
      return (n - t.placement) / (n - 1);
    });
    result.tanks.forEach((t, i) => {
      const row = this.rows.get(ids[i])!;
      row.played++;
      row.shots += t.stats.shots;
      row.hits += t.stats.hits;
      row.damageDealt += t.stats.damageDealt;
      row.kills += t.stats.kills;
      row.score += outcome[i];
      if (result.winner === t.id) row.wins++;
      else if (result.winner === null && (this.format === 'duel' || t.placement === 1)) row.draws++;
      else row.losses++;
      row.points += this.format === 'duel' ? (result.winner === t.id ? 3 : result.winner === null ? 1 : 0) : n - t.placement;
    });
    // Elo: every pair of tanks in the match is a "game" between them.
    const K = 24 / Math.max(1, n - 1);
    const before = ids.map((id) => this.rows.get(id)!.elo);
    for (let i = 0; i < n; i++) {
      for (let j = i + 1; j < n; j++) {
        const si = result.tanks[i].placement < result.tanks[j].placement ? 1 : result.tanks[i].placement > result.tanks[j].placement ? 0 : 0.5;
        const ei = 1 / (1 + 10 ** ((before[j] - before[i]) / 400));
        this.rows.get(ids[i])!.elo += K * (si - ei);
        this.rows.get(ids[j])!.elo -= K * (si - ei);
        const a = this.h2h[ids[i]][ids[j]];
        const b = this.h2h[ids[j]][ids[i]];
        a.score += si;
        b.score += 1 - si;
        a.games++;
        b.games++;
        a.fixtures.push(fixture.index);
        b.fixtures.push(fixture.index);
      }
    }
  }

  standings(): Standing[] {
    return [...this.rows.values()]
      .map(({ shots, hits, score, ...r }) => {
        const [lo, hi] = wilson(score, r.played);
        return { ...r, winRate: r.played ? score / r.played : 0, ciLow: lo, ciHigh: hi, accuracy: shots ? hits / shots : 0, damageDealt: r.played ? r.damageDealt / r.played : 0 };
      })
      .sort((a, b) => b.points - a.points || b.elo - a.elo);
  }
}

/** Wilson score interval (95%) for a proportion. */
export function wilson(successes: number, n: number, z = 1.96): [number, number] {
  if (n === 0) return [0, 1];
  const p = successes / n;
  const denom = 1 + (z * z) / n;
  const centre = (p + (z * z) / (2 * n)) / denom;
  const half = (z * Math.sqrt((p * (1 - p)) / n + (z * z) / (4 * n * n))) / denom;
  return [Math.max(0, centre - half), Math.min(1, centre + half)];
}

export const seedsFrom = (base: number, count: number): number[] => Array.from({ length: count }, (_, i) => (base + i * 7919) >>> 0);
