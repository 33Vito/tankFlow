/**
 * Headless runner. Examples:
 *   npm run sim                                  # duel league, all brains, 4 seeds
 *   npm run sim -- --seeds 10 --format ffa       # free-for-all league
 *   npm run sim -- --brains oracle,ariadne --seeds 20 --verbose
 */
import { BRAINS, getBrain } from '../src/brains';
import { LeagueTable, playFixture, schedule, seedsFrom, type LeagueFormat } from '../src/modes/league';

const args = process.argv.slice(2);
const opt = (name: string, def: string) => {
  const i = args.indexOf(`--${name}`);
  return i >= 0 && args[i + 1] ? args[i + 1] : def;
};
const brainIds = opt('brains', BRAINS.map((b) => b.id).join(',')).split(',');
const seedCount = Number(opt('seeds', '4'));
const baseSeed = Number(opt('seed', '1'));
const format = opt('format', 'duel') as LeagueFormat;
const verbose = args.includes('--verbose');

const fixtures = schedule({ brainIds, seeds: seedsFrom(baseSeed, seedCount), format });
const table = new LeagueTable(brainIds, format);
const t0 = performance.now();
let ticks = 0;
for (const f of fixtures) {
  const r = playFixture(f, (id) => ({ factory: getBrain(id) }));
  ticks += r.ticks;
  table.add(f, r);
  if (verbose) {
    const w = r.winner === null ? 'draw' : r.tanks[r.winner].name;
    console.log(`#${String(f.index).padStart(3)} seed=${f.seed} ${f.lineup.join(' vs ').padEnd(40)} → ${w.padEnd(9)} (${r.reason}, ${r.ticks} ticks, hash ${r.hash})`);
  }
}
const ms = performance.now() - t0;

console.log(`\nTankFlow headless ${format} league: ${fixtures.length} matches, ${seedCount} seeds from base ${baseSeed}`);
console.log(`Simulated ${ticks} ticks in ${(ms / 1000).toFixed(2)}s (${Math.round(ticks / (ms / 1000))} ticks/s)\n`);
const pct = (x: number) => `${(x * 100).toFixed(0)}%`.padStart(4);
console.log('Rank Brain      Algorithm              P    W    D    L  Pts   Elo  WinRate [95% CI]   Acc  Dmg/match');
table.standings().forEach((s, i) => {
  const b = getBrain(s.id);
  console.log(
    `${String(i + 1).padStart(4)} ${b.name.padEnd(10)} ${b.algorithm.padEnd(20)} ${String(s.played).padStart(3)} ${String(s.wins).padStart(4)} ${String(s.draws).padStart(4)} ${String(s.losses).padStart(4)} ${String(s.points).padStart(4)} ${Math.round(s.elo).toString().padStart(5)}  ${pct(s.winRate)} [${pct(s.ciLow)}-${pct(s.ciHigh)}]  ${pct(s.accuracy)}  ${s.damageDealt.toFixed(0).padStart(5)}`,
  );
});
