import { distance } from '../engine/geometry.ts'
import type { Brain } from './api.ts'
import { hunt, steer } from './helpers.ts'

export const cartographer: Brain = {
  id: 'cartographer',
  name: 'Cartographer',
  color: '#36e6ff',
  algorithm: 'A* pathfinding',
  description:
    'The dotted route connects grid cells on a shortest path to the nearest rival. A* prioritizes distance travelled plus an estimate of distance left. Fast in corridors, predictable at corners.',
  think(o) {
    const { enemy, path, visible, aim } = hunt(o)
    return steer(
      o,
      aim,
      visible && distance(o.self, enemy) < 130 ? -0.5 : 1,
      visible ? 'Clear shot on ' + enemy.id : 'Routing to ' + enemy.id + ' · ' + path.length + ' cells',
      [
        { type: 'path', points: [o.self, ...path, enemy] },
        { type: 'target', at: enemy },
      ],
    )
  },
}
