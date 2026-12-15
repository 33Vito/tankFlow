import { idle } from '../brains/api.ts'
import type { Recording } from './match.ts'
import { advance, initial } from './physics.ts'
import type { State } from './physics.ts'

export class Replay {
  log: Recording
  state: State
  private checkpoints = new Map<number, State>()
  constructor(log: Recording) {
    this.log = log
    this.state = initial(log.seed, log.ids, log.rules, log.bodies, log.arena)
    this.checkpoints.set(0, structuredClone(this.state))
  }
  get decisions() {
    return this.log.frames[this.state.tick - 1] ?? this.log.ids.map(() => idle())
  }
  seek(tick: number) {
    const end = Math.min(this.log.frames.length, Math.max(0, Math.floor(tick)))
    for (let i = end - (end % 300); i >= 0; i -= 300) {
      if (this.state.tick <= end && this.state.tick >= i) break
      const saved = this.checkpoints.get(i)
      if (saved) {
        this.state = structuredClone(saved)
        break
      }
    }
    while (this.state.tick < end && !this.state.done) {
      advance(
        this.state,
        this.log.frames[this.state.tick].map((d) => d.action),
      )
      if (this.state.tick % 300 === 0) this.checkpoints.set(this.state.tick, structuredClone(this.state))
    }
    return this.state
  }
}
