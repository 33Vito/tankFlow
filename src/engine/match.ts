import type { Brain, Decision, Observation } from '../brains/api.ts'
import { idle } from '../brains/api.ts'
import { advance, initial, THINK } from './physics.ts'
import type { State, Rules } from './physics.ts'

export interface Recording {
  rules?: Rules
  seed: number
  ids: string[]
  frames: Decision[][]
}

export class Match {
  state: State
  log: Recording
  decisions: Decision[]
  private brains: Brain[]
  private memory: Record<string, unknown>[]
  constructor(seed: number, brains: Brain[], rules?: Rules) {
    const ids = brains.map((b) => b.id)
    this.brains = brains
    this.state = initial(seed, ids, rules)
    this.memory = ids.map(() => ({}))
    this.decisions = ids.map(() => idle())
    this.log = { seed, ids, rules, frames: [] }
    // The shared layout is constant. All dynamic observation data is copied.
    const { walls, links } = this.state.maze
    for (const w of walls) {
      Object.freeze(w.a)
      Object.freeze(w.b)
      Object.freeze(w)
    }
    links.forEach((row) => Object.freeze(row))
    Object.freeze(walls)
    Object.freeze(links)
    Object.freeze(this.state.maze)
  }

  observe(i: number): Observation {
    const { tanks, bullets, seed, tick, maze } = this.state
    return {
      duel: !!this.state.rules,
      seed,
      tick,
      maze,
      self: { ...tanks[i] },
      enemies: tanks.filter((t, j) => t.hp && i !== j).map((t) => ({ ...t })),
      bullets: bullets.map((b) => ({ ...b, v: { ...b.v } })),
    }
  }

  step(external?: Decision) {
    if (this.state.done) return
    if (this.state.tick % THINK === 0) {
      this.decisions = this.brains.map((b, i) => {
        if (!this.state.tanks[i].hp) return idle('Eliminated')
        if (external && b.id === 'custom') return external
        try {
          return b.think(this.observe(i), this.memory[i])
        } catch {
          return idle('Brain error · idle')
        }
      })
    }
    this.log.frames.push(this.decisions)
    advance(
      this.state,
      this.decisions.map((d) => d.action),
    )
  }
}
