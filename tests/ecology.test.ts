import { expect, test } from 'vitest'
import { builtins } from '../src/brains/registry.ts'
import { evolve, parseShocks, rulesAt } from '../src/ecology/index.ts'
import { detect } from '../src/ecology/events.ts'
import { brier, founders, introduce, replicator, survivors } from '../src/ecology/population.ts'
import { recording } from '../src/ecology/payoff.ts'
import { Replay } from '../src/engine/replay.ts'
import { random } from '../src/engine/rng.ts'

const sum = (xs: number[]) => xs.reduce((a, b) => a + b, 0)
const rps = [
  [0.5, 0.4, 0.6],
  [0.6, 0.5, 0.4],
  [0.4, 0.6, 0.5],
]

test('selection and mutation conserve total share even when all payoffs vanish', () => {
  for (const matrix of [rps, rps.map((row) => row.map(() => 0))]) {
    const { next } = replicator([0.2, 0.3, 0.5], matrix, 0.025)
    expect(sum(next)).toBeCloseTo(1, 12)
    expect(Math.min(...next)).toBeGreaterThan(0)
  }
})

test('dominated strategy declines in proportion to its relative fitness', () => {
  const { fitness, mean, next } = replicator(
    [0.5, 0.5],
    [
      [0.5, 0],
      [1, 0.5],
    ],
  )
  expect(fitness).toEqual([0.25, 0.75])
  expect(mean).toBe(0.5)
  expect(next).toEqual([0.25, 0.75])
})

test('weak rock-paper-scissors rotates the lead without fixation over 160 unmutated steps', () => {
  let shares = [0.4, 0.31, 0.29]
  const leaders: number[] = []
  for (let n = 0; n < 160; n++) {
    shares = replicator(shares, rps).next
    const leader = shares.indexOf(Math.max(...shares))
    if (leaders.at(-1) !== leader) leaders.push(leader)
    expect(shares[leader]).toBeLessThan(0.9)
  }
  expect(leaders.slice(0, 6)).toEqual([0, 1, 2, 0, 1, 2])
})

test('shocks persist, respect generation boundaries and reject out-of-range settings', () => {
  const shocks = parseShocks('selfHit:0@3,ammo:1@2,ammo:4@4,timer:0@2,life:1000@2,bad:9@9')
  expect(shocks).toHaveLength(3)
  expect(rulesAt(shocks, 1)).toMatchObject({ ammo: 2, selfHit: true })
  expect(rulesAt(shocks, 2)).toMatchObject({ ammo: 1, selfHit: true })
  expect(rulesAt(shocks, 4)).toMatchObject({ ammo: 4, selfHit: false })
})

test('same seed and shock schedule reproduce generations, payoffs, events and replay commands', () => {
  const shocks = parseShocks('ammo:1@2,openness:90@2,life:90@3,timer:6@3,selfHit:0@3')
  function run() {
    const brains = builtins.slice(0, 3)
    const history = [founders(brains)]
    return Array.from({ length: 7 }, (_, i) => {
      const r = evolve({ seed: 7, generation: i + 1, history, shocks }, brains)
      history.push(r.population)
      expect(sum(r.population.map((s) => s.share))).toBeCloseTo(1)
      expect(r.mean).toBeCloseTo(0.5)
      return { population: r.population, matrix: r.matrix, events: r.events, highlight: r.highlight }
    })
  }
  const results = run()
  expect(run()).toEqual(results)
  expect(results[1].events.filter((e) => e.type === 'shock')).toHaveLength(2)
  expect(results[6].events.some((e) => e.type === 'invasion')).toBe(true)
  expect(results[6].highlight.rules).toEqual(rulesAt(shocks, 7))
})

test('all cells have replayable samples including mirrors and retain the observed score under shocks', () => {
  const brains = builtins.slice(0, 3)
  const r = evolve(
    {
      seed: 11,
      generation: 1,
      history: [founders(brains)],
      shocks: parseShocks('timer:5@1,openness:100@1,ammo:1@1'),
    },
    brains,
  )
  expect(r.matches).toBe(14)
  r.representatives.forEach((row, i) =>
    row.forEach((d, j) => {
      expect(r.matrix[i][j] + r.matrix[j][i]).toBeCloseTo(1)
      const replay = new Replay(recording(structuredClone(d)))
      expect(replay.state.maze.walls).toHaveLength(4)
      const state = replay.seek(1000)
      expect(state.done).toBe(true)
      expect(state.tick).toBe(d.ticks)
      expect(state.impacts.length).toBe(d.hits)
      expect(
        0.5 + (state.tanks[0].hp / state.tanks[0].maxHp - state.tanks[1].hp / state.tanks[1].maxHp) / 2,
      ).toBe(d.score)
    }),
  )
})

test('a lost species is reported as extinct', () => {
  const before = founders(builtins)
  const after = survivors(
    before.map((s, i) => ({ ...s, share: i ? s.share : 0.001 })),
    2,
  )
  expect(detect([before], before, after, 2)).toContainEqual({
    type: 'extinction',
    generation: 2,
    message: 'Vector left the population',
  })
})

test('a failed invasion under sustained dominance triggers the ESS heuristic', () => {
  const [a, b] = founders(builtins)
  const incumbent = [
    { ...a, share: 0.95 },
    { ...b, share: 0.05 },
  ]
  const invaded = introduce(incumbent, 7, random(1))
  expect(sum(invaded.map((s) => s.share))).toBeCloseTo(1)
  expect(invaded[2].genome).not.toEqual(a.genome)
  const events = detect(Array(5).fill(invaded), invaded, survivors(invaded, 12), 12)
  expect(events.map((e) => e.type)).toEqual(['failure', 'extinction', 'ess'])
})

test('two rotations of three leaders trigger a cycle event', () => {
  const pop = founders(builtins.slice(0, 3))
  const state = (n: number) => pop.map((s, i) => ({ ...s, share: n === i ? 0.6 : 0.2 }))
  const events = detect([0, 1, 2, 0, 1, 2].map(state), state(2), state(0), 6)
  expect(events.some((e) => e.type === 'cycle')).toBe(true)
})

test('multiclass Brier score penalizes confident misses', () => {
  expect(brier(5, 1, true)).toBe(0)
  expect(brier(5, 1, false)).toBe(2)
  expect(brier(3, 0.6, false)).toBeCloseTo(1.04)
})

test('the example ammo shock changes the trajectory from the same starting population', () => {
  const history = [founders(builtins)]
  for (let generation = 1; generation < 10; generation++) {
    history.push(evolve({ history, seed: 7, generation, shocks: [] }).population)
  }
  function finish(schedule: string) {
    const branch = history.slice()
    for (const generation of [10, 11]) {
      branch.push(evolve({ history: branch, seed: 7, generation, shocks: parseShocks(schedule) }).population)
    }
    return branch.at(-1)!.map((s) => s.share)
  }
  expect(finish('ammo:3@10')).not.toEqual(finish(''))
})
