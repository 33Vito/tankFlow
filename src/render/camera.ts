import { HEIGHT, WIDTH } from '../engine/maze.ts'
import type { Tank } from '../brains/api.ts'

export const PAD = 21
export const W = WIDTH + PAD * 2,
  H = HEIGHT + PAD * 2
export class Camera {
  x = WIDTH / 2
  y = HEIGHT / 2
  zoom = 1
  update(tanks: Tank[], follow: boolean, dt: number) {
    const living = tanks.filter((t) => t.hp)
    const xs = living.map((t) => t.x),
      ys = living.map((t) => t.y)
    const l = Math.min(...xs),
      r = Math.max(...xs),
      t = Math.min(...ys),
      b = Math.max(...ys)
    const z = follow && living.length ? Math.max(1, Math.min(1.85, W / (r - l + 220), H / (b - t + 180))) : 1
    const k = 1 - Math.exp(-dt * 3.2)
    this.zoom += (z - this.zoom) * k
    function bound(size: number, span: number, mid: number) {
      return Math.max(span / 2 - PAD, Math.min(size + PAD - span / 2, mid))
    }
    this.x += (bound(WIDTH, W / z, (l + r) / 2 || 0) - this.x) * k
    this.y += (bound(HEIGHT, H / z, (t + b) / 2 || 0) - this.y) * k
  }
}
