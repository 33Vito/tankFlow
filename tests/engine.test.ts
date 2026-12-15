import { expect, test } from 'vitest'
import { cast, resolveWalls } from '../src/engine/geometry.ts'
import { maze } from '../src/engine/maze.ts'
import { idle } from '../src/brains/api.ts'
import { Match } from '../src/engine/match.ts'
import { advance, initial, LIMIT } from '../src/engine/physics.ts'

test('reflects the normal component, and both at a corner', () => {
  const walls = [{ a: { x: 4, y: 0 }, b: { x: 4, y: 3 } }]
  const p = { x: 0, y: 0 },
    v = { x: 0.8, y: 0.6 }
  expect(cast(p, v, walls, 10)).toMatchObject({ length: 5, velocity: { x: -0.8, y: 0.6 } })
  walls.push({ a: { x: 0, y: 3 }, b: { x: 4, y: 3 } })
  expect(cast(p, v, walls, 10).velocity).toEqual({ x: -0.8, y: -0.6 })
  const circle = { x: 3, y: 1 }
  resolveWalls(circle, walls, 2)
  expect(circle.x).toBe(2)
})

test('every maze cell is reachable', () => {
  for (let seed = 0; seed < 100; seed++) {
    const { links } = maze(seed)
    const seen = new Set([0])
    for (const i of seen) links[i].forEach((j) => seen.add(j))
    expect(seen.size).toBe(links.length)
  }
})

test('shots can return to the shooter and restore ammunition', () => {
  const s = initial(22, ['a', 'b'])
  Object.assign(s.tanks[0], { x: 28, y: 40, heading: Math.PI })
  for (let i = 0; i < 20; i++) advance(s, [{ ...idle().action, fire: true }, idle().action])
  expect(s.tanks[0]).toMatchObject({ hp: 3, ammo: 3 })
})

test('a broken brain safely idles and even a stalemate ends', () => {
  const brain = {
    id: 'bug',
    name: '',
    color: '',
    algorithm: '',
    description: '',
    think: () => {
      throw Error('oops')
    },
  }
  const match = new Match(1, [brain, { ...brain, id: 'still', think: () => idle() }], {
    ammo: 2,
    life: 240,
    openness: 65,
    timer: LIMIT / 60,
    selfHit: true,
  })
  for (let i = 0; i <= LIMIT; i++) match.step()
  expect(match.state).toMatchObject({ tick: LIMIT, done: true, winner: null })
  expect(match.log.frames[0][0].thought.caption).toContain('error')
})
