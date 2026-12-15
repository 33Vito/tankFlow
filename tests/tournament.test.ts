import { expect, test } from 'vitest'
import { payoff, roundRobin } from '../src/engine/tournament.ts'
import { builtins } from '../src/brains/registry.ts'
import { Replay } from '../src/engine/replay.ts'

test('a round robin plays every pair per seed, conserves ratings and records watchable games', () => {
  const games = Array.from(roundRobin(builtins.slice(0, 3), 72, 2))
  expect(games).toHaveLength(6)
  expect(new Set(games.map(({ log }) => log.ids.join() + log.seed)).size).toBe(6)
  const table = games.at(-1)!.standings
  expect(table.reduce((sum, r) => sum + r.elo, 0)).toBeCloseTo(3600)
  expect(table.every((r) => r.played === 4)).toBe(true)
  for (const { winner, log } of games) {
    const end = new Replay(log).seek(log.frames.length)
    expect(end.done).toBe(true)
    expect(end.winner).toBe(winner)
  }
})

test('each founder scores 35–65% over twelve fixed Arena seeds', () => {
  let final
  for (const result of roundRobin(builtins, 1042, 12)) final = result.standings
  expect(final).toHaveLength(6)
  for (const row of final!) {
    expect(row.played).toBe(60)
    expect(payoff(row), row.id).toBeGreaterThanOrEqual(0.35)
    expect(payoff(row), row.id).toBeLessThanOrEqual(0.65)
  }
}, 20000)
