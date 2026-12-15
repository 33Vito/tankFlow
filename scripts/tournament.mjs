import { roundRobin, payoff } from '../src/engine/tournament.ts'
import { builtins, brain } from '../src/brains/registry.ts'

const args = process.argv.slice(2)
const balance = args.includes('--balance')
const [count = balance ? 201 : 1, seed = 1042, ...extra] = args
  .filter((arg) => arg !== '--balance')
  .map(Number)
const starts = [seed, ...extra]
if (
  !Number.isSafeInteger(count) ||
  count < 1 ||
  !starts.every(Number.isSafeInteger) ||
  (!balance && extra.length)
) {
  throw Error(
    'Usage: npm run tournament -- [--balance] <positive seed count> <starting seed> [more balance starts...]',
  )
}

function run(start) {
  let final
  for (const { winner, log, standings } of roundRobin(builtins, start, count)) {
    if (!balance) console.log('#%d %s vs %s → %s', log.seed, ...log.ids, winner ?? 'draw')
    final = standings
  }
  return final
}

if (balance) {
  const totals = new Map()
  for (const start of starts) {
    for (const { id, wins, draws, played } of run(start)) {
      const row = totals.get(id) ?? { species: brain(id).name, wins: 0, draws: 0, losses: 0, played: 0 }
      row.wins += wins
      row.draws += draws
      row.losses += played - wins - draws
      row.played += played
      totals.set(id, row)
    }
  }
  console.log(
    '%d seeds per block starting at %s · %d matches per pair · draws count half',
    count,
    starts.join(', '),
    count * starts.length,
  )
  console.table(
    [...totals.values()]
      .sort((a, b) => payoff(b) - payoff(a))
      .map((row) => ({
        ...row,
        payoff: (100 * payoff(row)).toFixed(2) + '%',
      })),
  )
} else {
  console.table(
    run(seed).map((row) => ({
      ...row,
      elo: Math.round(row.elo),
      payoff: (100 * payoff(row)).toFixed(2) + '%',
    })),
  )
}
