import type { Brain, Action } from '../brains/api.ts'
import { idle } from '../brains/api.ts'
import { Match } from '../engine/match.ts'
import type { Recording } from '../engine/match.ts'
import type { Rules } from '../engine/physics.ts'
import { THINK } from '../engine/physics.ts'
import { individual, sample } from './population.ts'
import type { Species } from './population.ts'

export interface Duel {
  seed: number
  pair: [Species, Species]
  rules: Rules
  actions: Action[][]
  ticks: number
  score: number
  upset: number
  knockout: boolean
  bank: boolean
  hits: number
  headline: string
}

// Transmit one command per decision, without the diagnostic payloads.
export function recording(d: Duel): Recording {
  const frames = d.actions.flatMap((actions) => {
    const decisions = actions.map((action) => ({ ...idle(), action }))
    return Array(THINK).fill(decisions)
  })
  frames.length = d.ticks
  const [a, b] = d.pair
  return {
    seed: d.seed,
    rules: d.rules,
    bodies: [a.body, b.body],
    arena: { format: 'brawl', map: 'circuit', drops: [] },
    ids: [a.id, a.id === b.id ? b.id + '-mirror' : b.id],
    frames,
  }
}

function duel(a: Species, b: Species, brains: Brain[], seed: number, rules: Rules): Duel {
  const base = (s: Species) => brains.find((b) => b.id === s.base)!
  const match = new Match(seed, [individual(a, base(a)), individual(b, base(b), a === b)], rules)
  const { state } = match
  const actions: Action[][] = []
  while (!state.done) {
    match.step()
    if ((state.tick - 1) % THINK === 0) actions.push(match.decisions.map((d) => d.action))
  }
  const { winner, tanks, tick, impacts } = state
  const score = 0.5 + (tanks[0].hp / tanks[0].maxHp - tanks[1].hp / tanks[1].maxHp) / 2
  const [first, second] = score >= 0.5 ? [a, b] : [b, a]
  const upset = winner ? Math.max(0, second.share - first.share) : 0
  const bank = impacts.some((i) => i.killed && i.bounces && i.owner === winner)
  const result = bank
    ? 'wins by ricochet against'
    : winner
      ? upset > 0.05
        ? 'upsets'
        : 'defeats'
      : score === 0.5
        ? 'draws with'
        : 'edges out'
  const headline = a === b ? a.name + ' mirror duel' : first.name + ' ' + result + ' ' + second.name
  return {
    seed,
    rules,
    pair: [a, b],
    actions,
    score,
    ticks: tick,
    knockout: !!winner,
    bank,
    upset,
    hits: impacts.length,
    headline,
  }
}

export function highlight(duels: Duel[]) {
  const rank = (d: Duel) =>
    d.upset * 10 +
    Number(d.knockout) * 2 +
    Number(d.bank) +
    Math.abs(d.score - 0.5) +
    d.hits * 0.05 +
    d.ticks / 100000 +
    4 * Number(d.pair[0].id !== d.pair[1].id)
  return duels.reduce((a, b) => (rank(a) >= rank(b) ? a : b))
}

export function estimate(pop: Species[], brains: Brain[], rules: Rules, rand: () => number) {
  const samples = pop.map(() => pop.map((): Duel[] => []))
  const games: Duel[] = []
  function play(i: number, j: number) {
    const game = duel(pop[i], pop[j], brains, Math.floor(rand() * 2 ** 32), rules)
    games.push(game)
    samples[i][j].push(game)
    if (i !== j) samples[j][i].push(game)
  }
  // Stratify to cover every cell, then oversample common encounters.
  for (let i = 0; i < pop.length; i++)
    for (let j = i; j < pop.length; j++) {
      play(i, j)
      if (i !== j) play(j, i)
    }
  for (let k = 0; k < 5; k++) play(pop.indexOf(sample(pop, rand)), pop.indexOf(sample(pop, rand)))
  const matrix = samples.map((row, i) =>
    row.map((cell, j) =>
      i === j
        ? 0.5
        : cell.reduce((sum, d) => sum + (d.pair[0] === pop[i] ? d.score : 1 - d.score), 0) / cell.length,
    ),
  )
  return {
    matrix,
    counts: samples.map((row) => row.map((c) => c.length)),
    representatives: samples.map((row) => row.map(highlight)),
    highlight: highlight(games),
    upset: games.reduce((a, b) => (a.upset >= b.upset ? a : b)),
    matches: games.length,
  }
}
