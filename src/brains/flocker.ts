import { bearing, direction, distance, offset } from '../engine/geometry.ts'
import type { Brain } from './api.ts'
import { hunt, steer } from './helpers.ts'

export const flocker: Brain = {
  id: 'flocker',
  name: 'Flocker',
  color: '#ad89ff',
  algorithm: 'Boids steering',
  description:
    'The violet ring marks the separation zone. Steering blends attraction to the group, alignment with nearby headings and repulsion at close range. Good at circling a crowd, weaker in duels.',
  think(o) {
    const { self, enemies } = o
    let x = 0,
      y = 0
    for (const e of enemies) {
      const d = distance(self, e)
      const pull = d < 116 ? -2 : 0.8
      const toward = direction(bearing(self, e))
      const align = direction(e.heading)
      x += pull * toward.x + 0.36 * align.x
      y += pull * toward.y + 0.36 * align.y
    }
    const { aim, visible, enemy } = hunt(o)
    const crowded = distance(self, enemy) < 116
    const flow = Math.atan2(y, x)
    const heading = !visible ? aim : crowded || self.cooldown > 14 ? flow : aim
    return steer(
      o,
      heading,
      1,
      crowded
        ? 'Breaking away from the pack'
        : visible
          ? 'Matching group velocity'
          : 'Regrouping near ' + enemy.id,
      [
        { type: 'circle', at: self, radius: 116 },
        { type: 'path', points: [self, offset(self, direction(flow), 112)] },
      ],
    )
  },
}
