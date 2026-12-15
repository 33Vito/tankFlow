import { test, expect } from 'vitest'
import { builtins } from '../src/brains/registry.ts'
import { idle } from '../src/brains/api.ts'
import { advance, ARM, CHARGE, initial, LIMIT, type State } from '../src/engine/physics.ts'
import { Match } from '../src/engine/match.ts'
import { Replay } from '../src/engine/replay.ts'
import { bodyFor } from '../src/engine/traits.ts'
import { hub, type Arena } from '../src/engine/arena.ts'
import { founders, introduce } from '../src/ecology/population.ts'
import { random } from '../src/engine/rng.ts'
import { evolve } from '../src/ecology/index.ts'
import { recording } from '../src/ecology/payoff.ts'

function lane(id: string) {
  const s = initial(4, [id, 'target', 'far'])
  s.maze.walls.length = 4
  s.tanks.forEach((t, i) => Object.assign(t, { x: 100 + 140 * i, y: 80, heading: 0 }))
  return s
}
function step(s: State, ticks = 1, fire = false) {
  for (let i = 0; i < ticks; i++)
    advance(
      s,
      s.tanks.map((_, j) => ({ ...idle().action, fire: fire && !i && !j })),
    )
}

test('every founder has different mobility, armour, hitbox, silhouette and ammo', () => {
  const kits = builtins.map((b) => bodyFor(b.id))
  for (const k of Object.keys(kits[0]) as (keyof (typeof kits)[number])[])
    expect(new Set(kits.map((b) => b[k])).size).toBe(kits.length)
  const s = lane('cartographer')
  Object.assign(s.tanks[1], { radius: 13, y: 100 })
  Object.assign(s.tanks[2], { radius: 24, y: 100 })
  step(s, 22, true)
  expect(s.impacts.map((e) => e.victim)).toEqual(['far'])
})

test('a rail volley hits each of two aligned opponents exactly once', () => {
  const s = lane('cartographer')
  step(s, 24, true)
  expect(s.bullets[0].struck).toEqual(['target', 'far'])
  expect(s.impacts).toHaveLength(2)
})

test('ricochet reverses and can hit the owner', () => {
  const s = lane('banker')
  s.tanks[0].heading = Math.PI
  step(s, 19, true)
  expect(s.bullets[0].bounces).toBe(1)
  expect(s.bullets[0].v.x).toBeGreaterThan(0)
  step(s, 18)
  expect(s.impacts[0]).toMatchObject({ victim: 'banker', bounces: 1 })
})

test('scatter fans out into five pellets sharing one slot, restored after expiry', () => {
  const s = lane('gambler')
  step(s, 1, true)
  expect(new Set(s.bullets.map((b) => b.v.y)).size).toBe(5)
  expect(s.tanks[0].ammo).toBe(2)
  step(s, 35)
  expect(s.bullets).toHaveLength(0)
  expect(s.tanks[0].ammo).toBe(3)
})

test('homing steers gradually towards the closest target off the launch axis', () => {
  const s = lane('flocker')
  s.tanks[1].y = 160
  step(s, 1, true)
  const first = s.bullets[0].v.y
  expect(first).toBeGreaterThan(0)
  step(s, 4)
  expect(s.bullets[0].v.y).toBeGreaterThan(first)
})

test('beam telegraphs its locked aim for the full charge and stops at a wall', () => {
  const s = lane('prism')
  s.maze.walls.push({ a: { x: 300, y: 0 }, b: { x: 300, y: 160 } })
  step(s, CHARGE, true)
  expect(s.impacts).toHaveLength(0)
  expect(s.tanks[0].charge).toBe(1)
  s.tanks[0].heading = Math.PI
  step(s)
  expect(s.beams[0].b.x).toBe(300)
  expect(s.impacts.map((e) => e.victim)).toEqual(['target'])
})

test('mine passes through before arming, then triggers a proximity blast', () => {
  const s = lane('coward')
  s.tanks[1].x = 180
  s.tanks[2].x = 319
  step(s, ARM - 1, true)
  expect(s.impacts).toHaveLength(0)
  step(s)
  expect(s.impacts).toHaveLength(2)
  expect(s.bullets).toHaveLength(0)
})

test('hybrids retain the parent chassis, acquire different ammo and inherit bounded traits', () => {
  const rand = random(18)
  let parent = founders(builtins)[0]
  for (let i = 1; i < 100; i++) {
    const child = introduce([{ ...parent, share: 1 }], 7 * i, rand)[1]
    expect(child.body.hull).toBe(parent.body.hull)
    expect(child.body.weapon).not.toBe(parent.body.weapon)
    for (const [v, min, max] of [
      [child.body.radius, 12, 25],
      [child.body.speed, 0.85, 2],
      [child.body.turn, 0.045, 0.1],
      [child.body.maxHp, 4, 10],
    ]) {
      expect(v).toBeGreaterThanOrEqual(min)
      expect(v).toBeLessThanOrEqual(max)
    }
    parent = child
  }
  const brains = builtins.slice(0, 2)
  const r = evolve({ seed: 3, generation: 7, history: [founders(brains)], shocks: [] }, brains)
  const d = r.representatives[2][0]
  const replay = new Replay(recording(d))
  const end = replay.seek(LIMIT)
  expect(end.tanks.find((t) => t.id === r.entrants[2].id)).toMatchObject(r.entrants[2].body)
  expect(end.impacts).toHaveLength(d.hits)
})

for (const [format, map] of [
  ['brawl', 'circuit'],
  ['crown', 'rift'],
  ['collapse', 'forge'],
] as const)
  test(format + ' and timed interventions reproduce through reverse seeks on ' + map, () => {
    const config: Arena = {
      format,
      map,
      drops: [
        { kind: 'meteor', tick: 30 },
        { kind: 'turbo', tick: 70 },
        { kind: 'shield', tick: 131 },
      ],
    }
    const run = () => {
      const m = new Match(61, builtins, undefined, config)
      while (!m.state.done) m.step()
      return m
    }
    const first = run()
    expect(run().state).toEqual(first.state)
    const replay = new Replay(first.log)
    replay.seek(400)
    expect(replay.seek(35).meteors).toHaveLength(5)
    expect(replay.seek(135).tanks.some((t) => t.shield)).toBe(true)
    expect(replay.seek(LIMIT)).toEqual(first.state)
  })

test('a ten-second hill occupation wins and the closing zone damages outsiders', () => {
  const s = lane('prism')
  s.arena.format = 'crown'
  Object.assign(s.tanks[0], hub, { points: 599 })
  step(s)
  expect(s.winner).toBe('prism')
  const z = lane('prism')
  z.arena.format = 'collapse'
  z.tick = 1799
  Object.assign(z.tanks[0], hub)
  step(z)
  expect(z.impacts.map((e) => e.victim)).toEqual(['target', 'far'])
})

test('gates warp once, pads boost, and hot pools damage tanks', () => {
  const s = initial(1, ['a', 'b', 'c'], undefined, undefined, { format: 'brawl', map: 'rift', drops: [] })
  Object.assign(s.tanks[0], s.tiles.gates[0])
  Object.assign(s.tanks[1], s.tiles.pads[0])
  Object.assign(s.tanks[2], s.tiles.pools[0])
  s.tick = 119
  step(s, 2)
  expect(s.tanks[0]).toMatchObject(s.tiles.gates[1])
  expect(s.tanks[1].boost).toBeGreaterThan(0)
  expect(s.impacts[0].victim).toBe('c')
})

test('a thrown mine sticks to the first wall until the arming delay ends', () => {
  const s = lane('coward')
  s.maze.walls.push({ a: { x: 125, y: 0 }, b: { x: 125, y: 160 } })
  step(s, ARM + 5, true)
  expect(s.bullets[0]).toMatchObject({ x: 125, y: 80, v: { x: 0, y: 0 } })
})

test('siblings drawing the same tint still have distinct broadcast colours', () => {
  const first = introduce(founders(builtins), 7, () => 0.01)
  const second = introduce(first, 14, () => 0.01)
  expect(new Set(second.map((s) => s.color)).size).toBe(8)
})
