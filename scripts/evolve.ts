/**
 * Headless Evolution Lab. Evolves Darwin's 12 genes against a gauntlet.
 *   npm run evolve -- --gens 20
 *   npm run evolve -- --gens 15 --fixed      # fixed training maps: watch it overfit
 */
import { getBrain } from '../src/brains';
import { GENES } from '../src/brains/darwin';
import { DEFAULT_EVOLUTION, Evolution } from '../src/modes/evolution';

const args = process.argv.slice(2);
const opt = (name: string, def: string) => {
  const i = args.indexOf(`--${name}`);
  return i >= 0 && args[i + 1] ? args[i + 1] : def;
};
const gens = Number(opt('gens', '12'));
const evo = new Evolution(
  {
    ...DEFAULT_EVOLUTION,
    seed: Number(opt('seed', String(DEFAULT_EVOLUTION.seed))),
    populationSize: Number(opt('pop', String(DEFAULT_EVOLUTION.populationSize))),
    fixedTrainingSeeds: args.includes('--fixed'),
  },
  (id) => ({ factory: getBrain(id) }),
);

console.log(`Evolving Darwin: pop ${evo.spec.populationSize}, gauntlet [${evo.spec.gauntlet.join(', ')}], ${evo.spec.fixedTrainingSeeds ? 'FIXED' : 'fresh'} training maps\n`);
console.log(' Gen   best   mean  train-win  val-fitness  val-win  diversity');
const t0 = performance.now();
for (let g = 0; g < gens; g++) {
  const s = evo.runGeneration();
  console.log(
    `${String(s.generation).padStart(4)}  ${s.bestFitness.toFixed(2).padStart(5)}  ${s.meanFitness.toFixed(2).padStart(5)}  ${(s.trainWinRate * 100).toFixed(0).padStart(8)}%  ${s.validationFitness.toFixed(2).padStart(11)}  ${(s.validationWinRate * 100).toFixed(0).padStart(6)}%  ${s.diversity.toFixed(3).padStart(9)}`,
  );
}
const best = [...evo.history].sort((a, b) => b.validationFitness - a.validationFitness)[0];
console.log(`\nDone in ${((performance.now() - t0) / 1000).toFixed(1)}s. Best by validation: generation ${best.generation}`);
GENES.forEach((g, i) => console.log(`  ${g.label.padEnd(22)} ${best.champion[i].toFixed(2)}`));
console.log(`\nCHAMPION_GENOME = [${best.champion.map((x) => x.toFixed(2)).join(', ')}]`);
