import { distance } from '../engine/geometry.ts'
import type { Brain } from './api.ts'
import { hunt, steer } from './helpers.ts'

export const prism: Brain = {
  id: 'prism',
  name: 'Helix',
  color: '#ff853c',
  algorithm: 'Range control',
  description:
    'Helix holds a firing lane at medium range. Its beam locks direction as the charge starts. A quick sidestep can dodge the entire pulse.',
  think(o) {
    const { aim, enemy, visible } = hunt(o)
    const gap = distance(o.self, enemy)
    const throttle = !visible || gap > 320 ? 1 : gap < 180 ? -1 : 0
    return steer(o, aim, throttle, 'Holding the lane', [{ type: 'target', at: enemy }])
  },
}
