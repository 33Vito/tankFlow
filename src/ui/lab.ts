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
    turn: angle / 0.378,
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
  private worker = new Worker(new URL('./lab.worker.ts', import.meta.url), { type: 'module' })
  private failed = false
  stop() {
    this.failed = true
    this.worker.terminate()
  }

  private request(data: string | Observation, timeout: number) {
    return new Promise<{ decision: Decision; ready: boolean }>((resolve, reject) => {
      const fail = (error: string) => {
        clearTimeout(timer)
        this.stop()
        reject(Error(error))
      }
      const timer = setTimeout(() => fail('Worker timed out'), timeout)
      this.worker.onerror = () => fail('Worker error')
      this.worker.onmessage = ({ data }) => {
        clearTimeout(timer)
        if (data.error) fail(data.error)
        else resolve(data)
      }
      this.worker.postMessage(data)
    })
  }

  async load(source: string) {
    await this.request(source, 3000)
  }
  async decide(o: Observation) {
    if (this.failed) return idle('Worker stopped')
    try {
      const { decision } = await this.request(o, 150)
      return decision ?? idle('Invalid reply')
    } catch {
      return idle('Worker stopped · time limit')
    }
  }
}
