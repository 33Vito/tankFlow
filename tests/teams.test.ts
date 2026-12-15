import { expect, test } from 'vitest'
import { draft } from '../src/ecology/alliances.ts'
import { builtins } from '../src/brains/registry.ts'
import { idle } from '../src/brains/api.ts'
import { defaults, evolve, parseShocks } from '../src/ecology/index.ts'
import { founders, replicator } from '../src/ecology/population.ts'
import { recording } from '../src/ecology/payoff.ts'
import { Match } from '../src/engine/match.ts'
import { Replay } from '../src/engine/replay.ts'
import { LIMIT } from '../src/engine/physics.ts'

const shocks = parseShocks('timer:5@1,ammo:4@4,openness:90@6')

test('a seeded team season completes and reproduces through a redraft and shocks', () => {
  function season() {
    const history = [founders(builtins)]
    return Array.from({ length: 7 }, (_, i) => {
      const r = evolve({ teams: true, seed: 42, generation: i + 1, history, shocks })
      const teams = r.alliances!
      expect(teams).toHaveLength(3)
      expect(r.matches).toBe(14)
      expect(r.population.reduce((n, s) => n + s.share, 0)).toBeCloseTo(1, 12)
      expect(r.population.every((s) => s.share > 0)).toBe(true)
      const shares = teams.map((a) => a.share)
      expect(shares.reduce((n, x) => n + x, 0)).toBeCloseTo(1, 12)
      const expected = replicator(shares, r.matrix, 0.025)
      expect(r.fitness).toEqual(expected.fitness)
      expect(r.mean).toBeCloseTo(0.5, 12)
      const pairs = teams.map((a, j) => {
        const ids = a.members.map((s) => s.id)
        const after = r.population.filter((s) => ids.includes(s.id))
        expect(after).toHaveLength(2)
        expect(after[0].share + after[1].share).toBeCloseTo(expected.next[j], 12)
        r.matrix[j].forEach((score, k) => expect(score + r.matrix[k][j]).toBeCloseTo(1, 12))
        return ids.sort().join('+')
      })
      history.push(r.population)
      return { pairs, population: r.population, matrix: r.matrix, events: r.events, highlight: r.highlight }
    })
  }
  const first = season()
  expect(first[4].pairs).toEqual(first[0].pairs)
  expect(first[5].pairs).not.toEqual(first[0].pairs)
  expect(first[5].events.some((e) => e.type === 'draft')).toBe(true)
  expect(first[6].highlight.rules.ammo).toBe(4)
  expect(season()).toEqual(first)
}, 15000)

test('each team cell replays four individuals to the measured score, including mirrors', () => {
  const r = evolve({ teams: true, seed: 1042, generation: 1, history: [founders(builtins)], shocks })
  for (const game of r.representatives.flat()) {
    const replay = new Replay(recording(structuredClone(game)))
    expect(new Set(replay.log.ids).size).toBe(4)
    const end = replay.seek(LIMIT)
    expect(end.done).toBe(true)
    expect(end.tick).toBe(game.ticks)
    expect(end.impacts).toHaveLength(game.hits)
    const [a, b, c, d] = end.tanks.map((t) => t.hp / t.maxHp)
    expect(0.5 + (a + b - c - d) / 4).toBeCloseTo(game.score, 12)
    replay.seek(0)
    expect(replay.seek(LIMIT)).toEqual(end)
  }
})

test('partners are excluded from observations and hits, and two allies can win together', () => {
  const match = new Match(
    4,
    builtins.slice(0, 4).map((b) => ({ ...b, think: () => idle() })),
    { ...defaults, openness: 100 },
    {
      format: 'brawl',
      map: 'circuit',
      drops: [],
      sides: ['nova', 'echo'],
    },
  )
  const { tanks } = match.state
  expect(match.observe(0).enemies.map((t) => t.id)).toEqual(tanks.slice(2).map((t) => t.id))
  tanks.forEach((t, i) => Object.assign(t, { x: 100 + 100 * i, y: 40, heading: 0 }))
  match.state.bullets.push({
    x: 100,
    y: 40,
    v: { x: 1, y: 0 },
    owner: tanks[0].id,
    age: 0,
    weapon: 'rail',
    struck: [],
    volley: 0,
    bounces: 0,
  })
  for (let i = 0; i < 24; i++) match.step()
  expect(match.state.impacts.map((e) => e.victim)).toEqual(tanks.slice(2).map((t) => t.id))
  tanks[2].hp = tanks[3].hp = 0
  match.step()
  expect(match.state).toMatchObject({ done: true, winner: 'nova' })
})

test('a new draft pairs opposite share ranks even with a rolling history', () => {
  const current = founders(builtins).map((s, i) => ({ ...s, share: [0.3, 0.23, 0.19, 0.12, 0.1, 0.06][i] }))
  const opening = draft([current], 36, 123)
  const pairs = (teams: typeof opening) => teams.map((a) => a.members.map((s) => s.name))
  expect(pairs(opening)).toEqual([
    ['Vector', 'Helix'],
    ['Rebound', 'Riot'],
    ['Viper', 'Orbit'],
  ])
  const changed = current.map((s, i) => ({ ...s, share: current[(i + 1) % current.length].share }))
  const later = draft([current, changed], 37, 123)
  expect(pairs(later)).toEqual(pairs(opening))
  expect(later[0].share).toBeCloseTo(0.53)
  expect(pairs(draft([changed], 41, 123))).not.toEqual(pairs(opening))
})
