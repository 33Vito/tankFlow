import { expect, test, vi } from 'vitest'
import { compile } from '../src/brains/user.ts'
import { builtins } from '../src/brains/registry.ts'
import { Match } from '../src/engine/match.ts'
import { LabRunner, template } from '../src/ui/lab.ts'

test('the Lab accepts the documented template and idles on runtime errors', () => {
  const o = new Match(33, builtins).observe(0)
  expect(compile(template)(o, {}).thought.overlays).toHaveLength(2)
  expect(compile('throw Error("bad")')(o, {}).thought.caption).toContain('error')
  expect(() => compile('return }')).toThrow()
  const broken = compile(`return {
    action: {turn: 0, throttle: 0, fire: true},
    thought: {caption: "broken", overlays: [{type:"circle", radius:-1, at:o.self}]}
  }`)
  expect(broken(o, {}).action.fire).toBe(false)
})

test('observations keep mutable state private', () => {
  const m = new Match(42, builtins)
  const obs = m.observe(0)
  obs.enemies[0].hp = 0
  obs.self.ammo = 0
  expect(m.state.tanks[1].hp).toBeGreaterThan(0)
  expect(m.state.tanks[0].ammo).toBeGreaterThan(0)
  expect(() => obs.maze.links[0].pop()).toThrow()
})

test('Lab keeps strategy memory when worker construction is blocked', async () => {
  vi.stubGlobal('Worker', class {
    constructor() {
      throw new Error('Workers unavailable')
    }
  })
  try {
    const runner = new LabRunner()
    const o = new Match(33, builtins).observe(0)
    await runner.load(`
      memory.steps = (memory.steps ?? 0) + 1
      return {
        action: { throttle: 0, turn: 0, fire: false },
        thought: { caption: String(memory.steps), overlays: [] }
      }
    `)
    expect((await runner.decide(o)).thought.caption).toBe('1')
    expect((await runner.decide(o)).thought.caption).toBe('2')
    runner.stop()
    expect((await runner.decide(o)).thought.caption).toBe('Worker stopped')
  } finally {
    vi.unstubAllGlobals()
  }
})
