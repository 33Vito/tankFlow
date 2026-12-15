import { bodyFor, type Body } from './traits.ts'
import { hub, ring, type Arena } from './arena.ts'
import { distance, bearing } from './geometry.ts'
import { pathfind, steer } from '../brains/helpers.ts'
import type { Brain, Decision, Observation } from '../brains/api.ts'
import { idle } from '../brains/api.ts'
import { advance, initial, rivals, THINK } from './physics.ts'
import type { State, Rules } from './physics.ts'

export interface Recording {
  bodies: Body[]
  arena: Arena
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
  constructor(seed: number, brains: Brain[], rules?: Rules, arena?: Arena) {
    const ids = brains.map((b) => b.id)
    this.brains = brains
    const bodies = brains.map((b) => b.body ?? bodyFor(b.id))
    this.state = initial(seed, ids, rules, bodies, arena)
    this.memory = ids.map(() => ({}))
    this.decisions = ids.map(() => idle())
    this.log = { seed, ids, rules, bodies, arena: this.state.arena, frames: [] }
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
      enemies: tanks.filter((t) => t.hp && rivals(t, tanks[i])).map((t) => ({ ...t })),
      bullets: bullets.map((b) => ({ ...b, struck: [...b.struck], v: { ...b.v } })),
    }
  }

  step(external?: Decision) {
    if (this.state.done) return
    if (this.state.tick % THINK === 0) {
      this.decisions = this.brains.map((b, i) => {
        if (!this.state.tanks[i].hp) return idle('Eliminated')
        if (external && b.id === 'custom') return external
        try {
          const o = this.observe(i)
          const format = this.state.arena.format
          const radius = format === 'crown' ? 90 : ring(o.tick) - 30
          if (format !== 'brawl' && distance(o.self, hub) > radius) {
            const target = pathfind(o.maze, o.self, hub)[0] ?? hub
            return steer(o, bearing(o.self, target), 1, 'Rush the center', [])
          }
          return b.think(o, this.memory[i])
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
