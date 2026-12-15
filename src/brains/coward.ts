import { bearing, distance, raycast } from '../engine/geometry.ts'
import { cell, center } from '../engine/maze.ts'
import { SPEED } from '../engine/physics.ts'
import type { Brain } from './api.ts'
import { closest, hunt, steer } from './helpers.ts'

export const coward: Brain = {
  id: 'coward',
  name: 'Viper',
  color: '#ff3889',
  algorithm: 'Potential field',
  description:
    'Viper estimates danger from nearby opponents and projected bullet paths. Viper moves down the danger gradient and reverses to keep rivals in view. Local minima can trap it.',
  think(o) {
    const here = cell(o.self)
    const cells = o.maze.links.map((_, id) => {
      const p = center(id)
      const value = o.enemies.reduce((sum, e) => sum + 95 / (45 + distance(p, e)), 0)
      return { id, value }
    })
    for (const b of o.bullets) {
      const path = raycast(b, Math.atan2(b.v.y, b.v.x), o.maze.walls, 3, SPEED * 55)
      for (let i = 1; i < path.length; i++) {
        const a = path[i - 1],
          end = path[i]
        for (let t = 0; t < 1; t += 18 / distance(a, end)) {
          const c = cells[cell({ x: a.x + (end.x - a.x) * t, y: a.y + (end.y - a.y) * t })]
          if (c) c.value += 0.36
        }
      }
    }
    const safest = o.maze.links[here].reduce((a, b) => (cells[a].value < cells[b].value ? a : b))
    const threat = closest(o)
    const gap = distance(o.self, threat)
    if (gap > 200) {
      const { aim } = hunt(o)
      return steer(o, aim, 1, 'Seeding the lane', [], gap <= 235)
    }
    const escape = bearing(o.self, center(safest))
    const kite = Math.cos(escape - bearing(o.self, threat)) < -0.6
    const danger = cells.filter((c) => distance(center(c.id), o.self) < 205)
    return steer(
      o,
      kite ? bearing(o.self, threat) : escape,
      kite ? -1 : 1,
      cells[here].value > 1.2
        ? 'Dodging incoming fire'
        : kite
          ? 'Kiting ' + threat.id
          : 'Seeking safer ground',
      [
        { type: 'heat', cells: danger },
        { type: 'path', points: [o.self, center(safest)] },
      ],
      true,
    )
  },
}
