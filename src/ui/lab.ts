import LabWorker from './lab.worker.ts?worker'
import { tryWorker } from './worker.ts'
import { compile } from '../brains/user.ts'
import { idle } from '../brains/api.ts'
import type { Decision, Observation } from '../brains/api.ts'

export const template = `// o.self, o.enemies and o.bullets are snapshots.
// Helpers: raycast(start, angle, walls, bounces, length)
// and pathfind(o.maze, start, goal). Angles in radians.
const me = o.self
const target = o.enemies[0]
const aim = Math.atan2(target.y - me.y, target.x - me.x)
const delta = aim - me.heading
const angle = Math.atan2(Math.sin(delta), Math.cos(delta))
memory.turns = (memory.turns || 0) + 1

return {
  action: {
    throttle: 0.7,
    turn: angle / (6 * me.turn),
    fire: Math.abs(angle) < 0.12
  },
  thought: {
    caption: "Tracking " + target.id,
    overlays: [
      { type: "target", at: target },
      { type: "ray", points: helpers.raycast(
        me, me.heading, o.maze.walls, 1, 320
      ) }
    ]
  }
}`

export class LabRunner {
  private worker = tryWorker(LabWorker)
  private think?: ReturnType<typeof compile>
  private memory = {}
  private failed = false
  stop() {
    this.failed = true
    this.worker?.terminate()
  }

  private request(data: string | Observation, timeout: number) {
    const worker = this.worker!
    return new Promise<{ decision: Decision; ready: boolean }>((resolve, reject) => {
      const fail = (error: string) => {
        clearTimeout(timer)
        this.stop()
        reject(Error(error))
      }
      const timer = setTimeout(() => fail('Worker timed out'), timeout)
      worker.onerror = () => fail('Worker error')
      worker.onmessage = ({ data }) => {
        clearTimeout(timer)
        if (data.error) fail(data.error)
        else resolve(data)
      }
      worker.postMessage(data)
    })
  }

  async load(source: string) {
    if (this.worker) await this.request(source, 3000)
    else this.think = compile(source)
  }
  async decide(o: Observation) {
    if (this.failed) return idle('Worker stopped')
    try {
      if (this.think) return this.think(o, this.memory)
      const { decision } = await this.request(o, 150)
      return decision ?? idle('Invalid reply')
    } catch {
      return idle('Worker stopped · time limit')
    }
  }
}
