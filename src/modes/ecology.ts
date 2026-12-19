import type { ConfigOverrides } from '../engine/config';
import { runMatch } from '../engine/match';
import { mixSeed } from '../engine/rng';
import type { Entrant } from '../engine/types';
import { getMutator, normalizeMutators, withMutators } from './mutators';
import { getPreset } from './presets';

/**
 * Strategy Ecology (from the Astra prototype): the brains are species in a
 * population. Every generation each pair duels on fresh seeded maps, the
 * results update a payoff matrix, and replicator dynamics turn the matrix
 * into population shares. Brains that beat whatever is common grow; brains
 * that only beat what is already rare shrink. Change the rules (a "shock")
 * and the whole food chain can flip.
 *
 * Pure and deterministic: (ids, seed, shocks) => the same season every time.
 */

export interface Ruleset {
  rules: string;
  mutators: string[];
}

export type EcoEventKind = 'lead' | 'extinct' | 'comeback' | 'shock' | 'cycle' | 'upset' | 'stable';

export interface EcoEvent {
  gen: number;
  kind: EcoEventKind;
  text: string;
  /** Species involved (brain ids). */
  ids: string[];
  /** For upsets: a duel worth watching. */
  duel?: Duel;
}

export interface Duel {
  seed: number;
  /** [a, b] in spawn order. */
  lineup: [string, string];
  /** Winning brain id, or null for a draw. */
  winner: string | null;
  ticks: number;
}

export interface Generation {
  gen: number;
  /** Shares BEFORE this generation's update. */
  before: number[];
  /** Shares AFTER the update (what the chart shows). */
  after: number[];
  /** Fitness of each species against the current population (expected score, 0..1). */
  fitness: number[];
  mean: number;
  duels: Duel[];
  events: EcoEvent[];
  ruleset: Ruleset;
}

export interface EcologyOptions {
  ids: string[];
  seed: number;
  ruleset?: Ruleset;
  /** Duels per pair per generation (sides alternate). */
  duelsPerPair?: number;
  /** Selection strength: how hard a fitness edge pushes shares. */
  selection?: number;
  /** Fraction of every generation spread evenly (keeps extinct species able to return). */
  mutation?: number;
  resolve: (id: string) => Entrant;
}

/** Below this share a species is functionally extinct. */
export const EXTINCT = 0.01;
/** Climbing back above this after extinction is a comeback. */
export const COMEBACK = 0.05;

const key = (r: Ruleset) => `${r.rules}|${normalizeMutators(r.mutators).join(',')}`;

export function rulesetName(r: Ruleset): string {
  const muts = normalizeMutators(r.mutators).map((m) => getMutator(m)!.name);
  return [getPreset(r.rules).name, ...muts].join(' + ');
}

export function rulesetConfig(r: Ruleset): ConfigOverrides {
  return withMutators(getPreset(r.rules).config, r.mutators);
}

export class Ecology {
  readonly ids: string[];
  readonly seed: number;
  shares: number[];
  gen = 0;
  ruleset: Ruleset;
  readonly history: Generation[] = [];
  /** Payoff tallies per ruleset: score[i][j] = points of i vs j (win 1, draw 0.5). */
  private tallies = new Map<string, { score: number[][]; games: number[][] }>();
  private readonly duelsPerPair: number;
  private readonly selection: number;
  private readonly mutation: number;
  private readonly resolve: (id: string) => Entrant;
  private extinct: boolean[];
  private leader: number;
  private leaders: number[] = [];

  constructor(opts: EcologyOptions) {
    this.ids = [...opts.ids];
    this.seed = opts.seed >>> 0;
    this.ruleset = opts.ruleset ? { rules: opts.ruleset.rules, mutators: normalizeMutators(opts.ruleset.mutators) } : { rules: 'standard', mutators: [] };
    this.duelsPerPair = opts.duelsPerPair ?? 1;
    this.selection = opts.selection ?? 3;
    this.mutation = opts.mutation ?? 0.004;
    this.resolve = opts.resolve;
    const n = this.ids.length;
    this.shares = this.ids.map(() => 1 / n);
    this.extinct = this.ids.map(() => false);
    this.leader = -1;
  }

  label(id: string): string {
    const e = this.resolve(id);
    return e.name ?? e.factory.name;
  }

  /** Change the rules from the next generation on. */
  shock(ruleset: Ruleset) {
    const next = { rules: ruleset.rules, mutators: normalizeMutators(ruleset.mutators) };
    if (key(next) === key(this.ruleset)) return false;
    this.ruleset = next;
    this.pendingShock = true;
    return true;
  }
  private pendingShock = false;

  /** Current payoff estimate: row's expected score vs column, smoothed toward 0.5. */
  matrix(ruleset: Ruleset = this.ruleset): { value: number[][]; games: number[][] } {
    const t = this.tally(ruleset);
    const n = this.ids.length;
    const value = Array.from({ length: n }, (_, i) => Array.from({ length: n }, (_, j) => (i === j ? 0.5 : (t.score[i][j] + 2) / (t.games[i][j] + 4))));
    return { value, games: t.games.map((r) => [...r]) };
  }

  private tally(r: Ruleset) {
    const k = key(r);
    let t = this.tallies.get(k);
    if (!t) {
      const n = this.ids.length;
      const z = () => Array.from({ length: n }, () => new Array<number>(n).fill(0));
      t = { score: z(), games: z() };
      this.tallies.set(k, t);
    }
    return t;
  }

  /** Every duel this generation will play (so a UI can run them in slices). */
  fixtures(): { seed: number; lineup: [string, string]; i: number; j: number }[] {
    const out: { seed: number; lineup: [string, string]; i: number; j: number }[] = [];
    const n = this.ids.length;
    for (let i = 0; i < n; i++) {
      for (let j = i + 1; j < n; j++) {
        for (let k = 0; k < this.duelsPerPair; k++) {
          const seed = mixSeed(this.seed, `eco:${this.gen}:${i}:${j}:${k}`) % 1000000;
          const swap = (this.gen + k) % 2 === 1;
          out.push(swap ? { seed, lineup: [this.ids[j], this.ids[i]], i: j, j: i } : { seed, lineup: [this.ids[i], this.ids[j]], i, j });
        }
      }
    }
    return out;
  }

  playFixture(f: { seed: number; lineup: [string, string] }): Duel {
    const r = runMatch({ seed: f.seed, entrants: f.lineup.map((id) => this.resolve(id)), config: rulesetConfig(this.ruleset) });
    return { seed: f.seed, lineup: f.lineup, winner: r.winner === null ? null : f.lineup[r.winner], ticks: r.ticks };
  }

  /** Play a whole generation at once (headless). */
  step(): Generation {
    return this.commit(this.fixtures().map((f) => this.playFixture(f)));
  }

  /** Fold a generation's duels into the matrix and move the population. */
  commit(duels: Duel[]): Generation {
    const t = this.tally(this.ruleset);
    const idx = (id: string) => this.ids.indexOf(id);
    const before = [...this.shares];
    const prior = this.matrix();
    const events: EcoEvent[] = [];
    if (this.pendingShock) {
      this.pendingShock = false;
      events.push({ gen: this.gen, kind: 'shock', text: `Shock: the rules are now ${rulesetName(this.ruleset)}.`, ids: [] });
    }
    let upset: { duel: Duel; odds: number } | null = null;
    for (const d of duels) {
      const a = idx(d.lineup[0]);
      const b = idx(d.lineup[1]);
      const sa = d.winner === null ? 0.5 : d.winner === d.lineup[0] ? 1 : 0;
      t.score[a][b] += sa;
      t.score[b][a] += 1 - sa;
      t.games[a][b]++;
      t.games[b][a]++;
      if (d.winner !== null) {
        const w = idx(d.winner);
        const l = w === a ? b : a;
        const odds = prior.value[w][l];
        // Only the brains that are actually common matter for the story.
        if (t.games[a][b] > 8 && odds < 0.2 && (!upset || odds < upset.odds)) upset = { duel: d, odds };
      }
    }
    const lastUpset = [...this.history].reverse().find((g) => g.events.some((e) => e.kind === 'upset'));
    if (upset && (!lastUpset || this.gen - lastUpset.gen >= 4)) {
      const w = upset.duel.winner!;
      const l = upset.duel.lineup.find((x) => x !== w)!;
      events.push({ gen: this.gen, kind: 'upset', text: `Upset: ${this.label(w)} beat ${this.label(l)} (expected only ${Math.round(upset.odds * 100)}%). Worth watching.`, ids: [w, l], duel: upset.duel });
    }

    // Replicator dynamics with selection strength β: x_i' ∝ x_i · (1 + β (f_i − f̄)), plus a trickle of
    // mutation. Plain arithmetic only (no exp), so a season is bit-identical in every JS engine.
    const A = this.matrix().value;
    const n = this.ids.length;
    const fitness = A.map((row) => row.reduce((s, v, j) => s + v * before[j], 0));
    const mean = fitness.reduce((s, f, i) => s + f * before[i], 0);
    let next = before.map((x, i) => x * Math.max(0.05, 1 + this.selection * (fitness[i] - mean)));
    const total = next.reduce((s, v) => s + v, 0);
    next = next.map((v) => (1 - this.mutation) * (v / total) + this.mutation / n);
    this.shares = next;

    // Narrate.
    const name = (i: number) => this.label(this.ids[i]);
    for (let i = 0; i < n; i++) {
      if (!this.extinct[i] && next[i] < EXTINCT) {
        this.extinct[i] = true;
        events.push({ gen: this.gen, kind: 'extinct', text: `${name(i)} is functionally extinct (${(next[i] * 100).toFixed(1)}%).`, ids: [this.ids[i]] });
      } else if (this.extinct[i] && next[i] > COMEBACK) {
        this.extinct[i] = false;
        events.push({ gen: this.gen, kind: 'comeback', text: `${name(i)} comes back from extinction: what ate it has gone rare.`, ids: [this.ids[i]] });
      }
    }
    const lead = next.indexOf(Math.max(...next));
    if (lead !== this.leader) {
      if (this.leader >= 0) events.push({ gen: this.gen, kind: 'lead', text: `${name(lead)} overtakes ${name(this.leader)} as the most common species.`, ids: [this.ids[lead], this.ids[this.leader]] });
      this.leader = lead;
      this.leaders.push(lead);
      const L = this.leaders;
      // A → B → C → A: nobody is "best", it depends on who is common. Rock, paper, scissors.
      if (L.length >= 4 && L[L.length - 1] === L[L.length - 4] && new Set(L.slice(-4, -1)).size === 3) {
        events.push({ gen: this.gen, kind: 'cycle', text: `Cycle! ${[L[L.length - 4], L[L.length - 3], L[L.length - 2], L[L.length - 1]].map(name).join(' → ')}. Each leader feeds the species that beats it.`, ids: L.slice(-4, -1).map((i) => this.ids[i]) });
      }
    }
    const moved = next.reduce((s, v, i) => s + Math.abs(v - before[i]), 0);
    const prev = this.history[this.history.length - 1];
    if (moved < 0.004 && prev && !prev.events.some((e) => e.kind === 'stable') && this.gen > 10) {
      events.push({ gen: this.gen, kind: 'stable', text: 'The population has almost stopped moving: a possible equilibrium under these rules.', ids: [] });
    }

    const g: Generation = { gen: this.gen, before, after: [...next], fitness, mean, duels, events, ruleset: { ...this.ruleset, mutators: [...this.ruleset.mutators] } };
    this.history.push(g);
    this.gen++;
    return g;
  }
}
