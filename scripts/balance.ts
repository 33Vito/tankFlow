/**
 * Balance report: duel league + head-to-head matrix (row's score vs column).
 *   npm run balance -- --seeds 10
 *   npm run balance -- --seeds 6 --rules koth
 *   npm run balance -- --seeds 6 --mut fog,meteors
 */
import { BRAINS, getBrain } from '../src/brains';
import { LeagueTable, playFixture, schedule, seedsFrom } from '../src/modes/league';
import { getPreset } from '../src/modes/presets';
import { withMutators } from '../src/modes/mutators';

const args = process.argv.slice(2);
const opt = (name: string, def: string) => {
  const i = args.indexOf(`--${name}`);
  return i >= 0 && args[i + 1] ? args[i + 1] : def;
};
const ids = opt('brains', BRAINS.map((b) => b.id).join(',')).split(',');
const seeds = seedsFrom(Number(opt('seed', '1')), Number(opt('seeds', '6')));
const config = withMutators(getPreset(opt('rules', 'standard')).config, opt('mut', '').split(','));
const fixtures = schedule({ brainIds: ids, seeds, format: 'duel' });
const table = new LeagueTable(ids, 'duel');
let timeouts = 0;
for (const f of fixtures) {
  const r = playFixture(f, (id) => ({ factory: getBrain(id) }), config);
  if (r.reason !== 'elimination') timeouts++;
  table.add(f, r);
}
const short = (id: string) => getBrain(id).name.slice(0, 7).padStart(8);
console.log(`${fixtures.length} duels, ${seeds.length} seeds, rules ${opt('rules', 'standard')}${opt('mut', '') ? ` + ${opt('mut', '')}` : ''}, ${timeouts} not by elimination`);
console.log('         ' + ids.map(short).join('') + '    WIN%');
for (const a of ids) {
  const row = ids.map((b) => (a === b ? '       ·' : `${Math.round((100 * table.h2h[a][b].score) / Math.max(1, table.h2h[a][b].games))}`.padStart(8)));
  const st = table.standings().find((s) => s.id === a)!;
  console.log(short(a) + ' ' + row.join('') + `   ${(st.winRate * 100).toFixed(0).padStart(4)}%  acc ${(st.accuracy * 100).toFixed(0)}% dmg ${st.damageDealt.toFixed(0)}`);
}
