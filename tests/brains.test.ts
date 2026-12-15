import { expect, test } from 'vitest'
import { builtins } from '../src/brains/registry.ts'
import { predictedHit, trace } from '../src/brains/helpers.ts'
import { Match } from '../src/engine/match.ts'
import { LIMIT, THINK } from '../src/engine/physics.ts'
import { Replay } from '../src/engine/replay.ts'

function hash(state: unknown) {
  let h = 2166136261
  for (const ch of JSON.stringify(state)) h = Math.imul(h ^ ch.charCodeAt(0), 16777619)
  return h >>> 0
}

test('built-ins reproduce winner, state hash and recorded thoughts after random seeks', () => {
  const a = new Match(42, builtins),
    b = new Match(42, builtins)
  while (!a.state.done && a.state.tick < LIMIT) a.step()
  while (!b.state.done && b.state.tick < LIMIT) b.step()
  expect(a.state.done).toBe(true)
  expect(a.state.winner).toBe(b.state.winner)
  expect(hash(a.state)).toBe(hash(b.state))
  expect(a.log.frames.length).toBe(a.state.tick)
  expect(a.log.frames.some((f) => f.some((d) => d.thought.caption.includes('error')))).toBe(false)
  const replay = new Replay(a.log)
  expect(replay.seek(500).tick).toBe(Math.min(500, a.state.tick))
  expect(replay.seek(15).tick).toBe(15)
  expect(replay.decisions).toEqual(a.log.frames[14])
  expect(replay.seek(LIMIT)).toEqual(a.state)
})

test('Banker only orders a shot when a reflection predicts an enemy hit', () => {
  const m = new Match(1042, builtins)
  let count = 0
  while (!m.state.done) {
    const o = m.observe(1)
    m.step()
    if (o.tick % THINK || !m.decisions[1].action.fire) continue
    const hit = predictedHit(o, trace(o, o.self.heading, 3))
    expect(hit?.bounces).toBeGreaterThan(0)
    expect(hit?.target.id).not.toBe('banker')
    count++
  }
  expect(count).toBeGreaterThan(0)
})
