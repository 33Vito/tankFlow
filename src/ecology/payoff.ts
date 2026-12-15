import type { Brain, Action, Tank } from '../brains/api.ts'
import { idle } from '../brains/api.ts'
import { Match } from '../engine/match.ts'
import type { Recording } from '../engine/match.ts'
import type { Rules } from '../engine/physics.ts'
import { THINK } from '../engine/physics.ts'
import { individual, sample } from './population.ts'
import type { Species } from './population.ts'
import type { Alliance } from './alliances.ts'
import type { Arena } from '../engine/arena.ts'

export type Side = Species | Alliance
export const members = (side: Side) => ('members' in side ? side.members : [side])

export function armour(tanks: Tank[]) {
  return tanks.reduce((total, t) => total + t.hp / t.maxHp, 0) / tanks.length
}

// Use the same slot order, mirror suffixes and team IDs in simulation and replay.
export function lineup([a, b]: [Side, Side]) {
  const arena: Arena = { format: 'brawl', map: 'circuit', drops: [] }
  if ('members' in a) arena.sides = [a.id, b.id + (a.id === b.id ? '-mirror' : '')]
  const slots = [a, b].flatMap((side, i) =>
    members(side).map((s) => {
      const mirror = i === 1 && a.id === b.id
      return { s, mirror, id: s.id + (mirror ? '-mirror' : ''), side }
    }),
  )
  return { slots, arena }
}

export interface Duel {
  seed: number
  pair: [Side, Side]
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
  const { slots, arena } = lineup(d.pair)
  return {
    seed: d.seed,
    rules: d.rules,
    bodies: slots.map(({ s }) => s.body),
    arena,
    ids: slots.map(({ id }) => id),
    frames,
  }
}

function duel(a: Side, b: Side, brains: Brain[], seed: number, rules: Rules): Duel {
  const base = (s: Species) => brains.find((b) => b.id === s.base)!
  const { slots, arena } = lineup([a, b])
  const match = new Match(
    seed,
    slots.map(({ s, mirror }) => individual(s, base(s), mirror)),
    rules,
    arena,
  )
  const { state } = match
  const actions: Action[][] = []
  while (!state.done) {
    match.step()
    if ((state.tick - 1) % THINK === 0) actions.push(match.decisions.map((d) => d.action))
  }
  const { winner, tanks, tick, impacts } = state
  const half = tanks.length / 2
  const score = 0.5 + (armour(tanks.slice(0, half)) - armour(tanks.slice(half))) / 2
  const [first, second] = score >= 0.5 ? [a, b] : [b, a]
  const upset = winner ? Math.max(0, second.share - first.share) : 0
  const bank = impacts.some(
    (i) => i.killed && i.bounces && tanks.some((t) => t.id === i.owner && (t.team ?? t.id) === winner),
  )
  const result = bank
    ? 'wins by ricochet against'
    : winner
      ? upset > 0.05
        ? 'upsets'
        : 'defeats'
      : score === 0.5
        ? 'draws with'
        : 'edges out'
  const headline = a === b ? a.name + ' mirror match' : first.name + ' ' + result + ' ' + second.name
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

export function estimate(pop: Side[], brains: Brain[], rules: Rules, rand: () => number) {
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
