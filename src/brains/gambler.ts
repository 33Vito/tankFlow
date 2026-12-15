import { direction, distance, offset, resolveWalls } from '../engine/geometry.ts'
import { MOVE, RADIUS } from '../engine/physics.ts'
import { random } from '../engine/rng.ts'
import type { Brain, Overlay } from './api.ts'
import { hunt, predictedHit, steer, trace } from './helpers.ts'

export const gambler: Brain = {
  id: 'gambler',
  name: 'Gambler',
  color: '#abf65f',
  algorithm: 'Monte Carlo',
  description:
    'Green branches are short sampled futures scored for progress, clearance and firing opportunities. The bright branch wins. Sometimes discovers a shortcut, sometimes overlooks a long-term threat.',
  think(o) {
    const { aim, path, enemy, visible } = hunt(o)
    const rand = random(o.seed ^ (Math.floor(o.tick / 30) * 983))
    const overlays: Overlay[] = []
    const goal = visible ? enemy : (path[0] ?? enemy)
    let best = -Infinity,
      choice = aim,
      winner = 0
    for (let i = 0; i < 9; i++) {
      const angle = aim + (i ? (rand() - 0.5) * 3.8 : 0)
      let p = { ...o.self },
        score = 0
      const points = [p]
      for (let k = 0; k < 10; k++) {
        const next = offset(p, direction(angle + (rand() - 0.5) * 0.5), MOVE * 7)
        resolveWalls(next, o.maze.walls, RADIUS + 4)
        p = { ...p, ...next }
        points.push(p)
        score -= distance(goal, p) / 10
        for (const b of o.bullets) {
          if (distance(p, offset(b, b.v, 27.3 * (k + 1))) < 38) score -= 18
        }
      }
      const future = { ...o, self: p }
      const hit = predictedHit(future, trace(future, angle))
      if (hit && hit.target !== p) score += 16
      overlays.push({ type: 'ray', points, faint: true })
      if (score > best) {
        best = score
        choice = angle
        winner = i
      }
    }
    const picked = overlays[winner]
    if (picked.type === 'ray') picked.faint = false
    return steer(o, choice, 1, 'Taking line ' + (winner + 1) + ' of 9 futures', overlays)
  },
}
