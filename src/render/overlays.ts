import type { State } from '../engine/physics.ts'
import { CELL, center } from '../engine/maze.ts'
import { distance } from '../engine/geometry.ts'

// A single public danger field, independent of private decisions.
export function heatmap(c: CanvasRenderingContext2D, s: State) {
  const hazards = [...s.bullets, ...s.tanks.filter((t) => t.hp)]
  c.save()
  c.fillStyle = '#ff5572'
  s.maze.links.forEach((_, id) => {
    const p = center(id)
    c.globalAlpha = Math.min(
      0.5,
      hazards.reduce((sum, h) => sum + Math.max(0, 1 - distance(h, p) / 165) * 0.32, 0),
    )
    c.fillRect(p.x - 39, p.y - 39, CELL - 2, CELL - 2)
  })
  c.restore()
}
