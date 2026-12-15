import type { Brain } from '../brains/api.ts'
import { THINK } from './physics.ts'
import { Match } from './match.ts'
import type { Recording } from './match.ts'

export interface Standing {
  id: string
  elo: number
  wins: number
  draws: number
  deaths: number
  kills: number
  played: number
}
export interface Result {
  winner: string | null
  log: Recording
  standings: Standing[]
}

export function* roundRobin(brains: Brain[], seed: number, count: number): Generator<Result> {
  const table = brains.map(({ id }) => ({ id, elo: 1200, wins: 0, draws: 0, deaths: 0, kills: 0, played: 0 }))
  for (let n = 0; n < count; n++) {
    for (let i = 0; i < brains.length; i++)
      for (let j = i + 1; j < brains.length; j++) {
        const map = (['circuit', 'forge', 'rift'] as const)[n % 3]
        const match = new Match((seed + n) >>> 0, [brains[i], brains[j]], undefined, {
          format: 'brawl',
          map,
          drops: [],
        })
        while (!match.state.done) match.step()
        const { winner, tanks } = match.state
        const a = table[i],
          b = table[j]
        const expected = 1 / (1 + 10 ** ((b.elo - a.elo) / 400))
        const change = 24 * ((winner ? Number(winner === a.id) : 0.5) - expected)
        a.elo += change
        b.elo -= change
        for (const [idx, row] of [a, b].entries()) {
          row.wins += Number(row.id === winner)
          row.draws += Number(!winner)
          row.played++
          row.kills += tanks[idx].kills
          row.deaths += Number(!tanks[idx].hp)
        }
        // League playback needs the inputs but never renders private thought overlays.
        // Drop sampled futures before retaining or posting dozens of full recordings.
        for (let tick = 0; tick < match.log.frames.length; tick += THINK) {
          const frame = match.log.frames[tick].map(({ action, thought }) => ({
            action,
            thought: { caption: thought.caption, overlays: [] },
          }))
          match.log.frames.fill(frame, tick, tick + THINK)
        }
        yield {
          winner,
          log: match.log,
          standings: table.map((r) => ({ ...r })).sort((x, y) => y.elo - x.elo),
        }
      }
  }
}

export function payoff(row: Pick<Standing, 'wins' | 'draws' | 'played'>) {
  return (row.wins + row.draws / 2) / row.played
}
