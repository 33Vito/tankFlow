import { Darwin, GENES, type Genome } from '../brains/darwin';
import type { ConfigOverrides } from '../engine/config';
import { runMatch } from '../engine/match';
import { mixSeed, Rng } from '../engine/rng';
import type { Entrant, MatchResult } from '../engine/types';

export interface EvolutionSpec {
  seed: number;
  populationSize: number;
  /** Brain ids Darwin trains against. */
  gauntlet: string[];
  /** Training maps per opponent per generation. */
  trainSeedsPerGen: number;
  /**
   * If true, the training seeds never change, so evolution can overfit to
   * those exact maps. The held-out validation score will show it.
   */
  fixedTrainingSeeds: boolean;
  validationSeeds: number;
  mutationRate: number;
  mutationSigma: number;
  elite: number;
  config?: ConfigOverrides;
}

export const DEFAULT_EVOLUTION: EvolutionSpec = {
  seed: 2026,
  populationSize: 16,
  gauntlet: ['vendetta', 'sentinel', 'oracle', 'ariadne'],
  trainSeedsPerGen: 2,
  fixedTrainingSeeds: false,
  validationSeeds: 4,
  mutationRate: 0.3,
  mutationSigma: 0.15,
  elite: 2,
  config: { maxTicks: 2400, zone: { startTick: 900, endTick: 1800 } },
};

export interface GenerationStats {
  generation: number;
  bestFitness: number;
  meanFitness: number;
  trainWinRate: number;
  validationWinRate: number;
  validationFitness: number;
  champion: Genome;
  diversity: number;
}

export interface Scored {
  genome: Genome;
  fitness: number;
  wins: number;
  games: number;
}

/** Match fitness: winning matters most; damage trade breaks ties. */
export function matchFitness(r: MatchResult, darwinId: number): number {
  const me = r.tanks[darwinId];
  const win = r.winner === darwinId ? 1 : r.winner === null ? 0.3 : 0;
  return win + (0.4 * (me.stats.damageDealt - me.stats.damageTaken)) / 100;
}

export class Evolution {
  readonly rng: Rng;
  population: Genome[];
  generation = 0;
  readonly history: GenerationStats[] = [];
  lastScored: Scored[] = [];
  private readonly validation: number[];
  private readonly fixedSeeds: number[];

  constructor(
    readonly spec: EvolutionSpec,
    private readonly resolve: (id: string) => Entrant,
  ) {
    this.rng = new Rng(mixSeed(spec.seed, 'evolution'));
    this.population = Array.from({ length: spec.populationSize }, () => GENES.map(() => this.rng.next()));
    this.validation = Array.from({ length: spec.validationSeeds }, (_, i) => mixSeed(spec.seed, `validation:${i}`));
    this.fixedSeeds = Array.from({ length: spec.trainSeedsPerGen }, (_, i) => mixSeed(spec.seed, `train:${i}`));
  }

  trainingSeeds(gen: number): number[] {
    return this.spec.fixedTrainingSeeds
      ? this.fixedSeeds
      : Array.from({ length: this.spec.trainSeedsPerGen }, (_, i) => mixSeed(this.spec.seed, `train:${gen}:${i}`));
  }

  /** Play a genome against the whole gauntlet on the given maps. */
  evaluate(genome: Genome, seeds: number[]): Scored {
    const it = this.evaluateSteps(genome, seeds);
    for (;;) {
      const r = it.next();
      if (r.done) return r.value;
    }
  }

  /** Same as evaluate(), yielding after every match (for responsive UIs). */
  *evaluateSteps(genome: Genome, seeds: number[]): Generator<void, Scored, unknown> {
    let fitness = 0;
    let wins = 0;
    let games = 0;
    for (let si = 0; si < seeds.length; si++) {
      for (const opp of this.spec.gauntlet) {
        const darwin: Entrant = { factory: Darwin, params: { genome }, name: 'Darwin' };
        const side = (si + games) % 2; // alternate spawn sides
        const entrants = side === 0 ? [darwin, this.resolve(opp)] : [this.resolve(opp), darwin];
        const r = runMatch({ seed: seeds[si], entrants, config: this.spec.config });
        fitness += matchFitness(r, side);
        if (r.winner === side) wins++;
        games++;
        yield;
      }
    }
    return { genome, fitness: fitness / games, wins, games };
  }

  /** Matches played per generation (population x gauntlet x maps, plus validation). */
  matchesPerGeneration(): number {
    const g = this.spec.gauntlet.length;
    return this.spec.populationSize * g * this.spec.trainSeedsPerGen + g * this.spec.validationSeeds;
  }

  /**
   * One generation, as a generator so a UI can interleave rendering:
   * yields after every match, returns the generation stats.
   */
  *generationSteps(): Generator<void, GenerationStats, unknown> {
    const seeds = this.trainingSeeds(this.generation);
    const scored: Scored[] = [];
    for (let i = 0; i < this.population.length; i++) {
      scored.push(yield* this.evaluateSteps(this.population[i], seeds));
    }
    scored.sort((a, b) => b.fitness - a.fitness);
    this.lastScored = scored;
    const champ = scored[0];
    const val = yield* this.evaluateSteps(champ.genome, this.validation);
    const stats: GenerationStats = {
      generation: this.generation,
      bestFitness: champ.fitness,
      meanFitness: scored.reduce((a, s) => a + s.fitness, 0) / scored.length,
      trainWinRate: champ.wins / champ.games,
      validationWinRate: val.wins / val.games,
      validationFitness: val.fitness,
      champion: champ.genome.slice(),
      diversity: diversity(this.population),
    };
    this.history.push(stats);
    this.population = this.breed(scored);
    this.generation++;
    return stats;
  }

  runGeneration(): GenerationStats {
    const it = this.generationSteps();
    for (;;) {
      const r = it.next();
      if (r.done) return r.value;
    }
  }

  private breed(scored: Scored[]): Genome[] {
    const { elite, populationSize, mutationRate, mutationSigma } = this.spec;
    const next: Genome[] = scored.slice(0, elite).map((s) => s.genome.slice());
    const pick = () => {
      // Tournament selection (k = 3).
      let best = scored[this.rng.int(0, scored.length - 1)];
      for (let k = 0; k < 2; k++) {
        const c = scored[this.rng.int(0, scored.length - 1)];
        if (c.fitness > best.fitness) best = c;
      }
      return best.genome;
    };
    while (next.length < populationSize) {
      const a = pick();
      const b = pick();
      const child = a.map((g, i) => (this.rng.chance(0.5) ? g : b[i]));
      for (let i = 0; i < child.length; i++) {
        if (this.rng.chance(mutationRate)) child[i] = Math.min(1, Math.max(0, child[i] + this.rng.gaussian() * mutationSigma));
      }
      next.push(child);
    }
    return next;
  }
}

/** Mean per-gene standard deviation across the population. */
export function diversity(pop: Genome[]): number {
  if (!pop.length) return 0;
  let total = 0;
  for (let i = 0; i < pop[0].length; i++) {
    const mean = pop.reduce((a, g) => a + g[i], 0) / pop.length;
    total += Math.sqrt(pop.reduce((a, g) => a + (g[i] - mean) * (g[i] - mean), 0) / pop.length);
  }
  return total / pop[0].length;
}
