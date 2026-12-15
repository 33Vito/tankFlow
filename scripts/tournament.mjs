import { roundRobin } from '../src/engine/tournament.ts'
import { builtins } from '../src/brains/registry.ts'

const count = Number(process.argv[2] ?? 1)
const seed = Number(process.argv[3] ?? 1042)
if (!Number.isSafeInteger(count) || count < 1 || !Number.isSafeInteger(seed)) {
  throw Error('Usage: npm run tournament -- <positive seed count> <integer starting seed>')
}
let final
for (const { winner, log, standings } of roundRobin(builtins, seed, count)) {
  console.log('#%d %s vs %s → %s', log.seed, ...log.ids, winner ?? 'draw')
  final = standings
}
console.table(final.map((row) => ({ ...row, elo: Math.round(row.elo) })))
