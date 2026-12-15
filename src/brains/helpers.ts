import { bearing, clamp, distance, nearest, raycast } from '../engine/geometry.ts'
import type { Point } from '../engine/geometry.ts'
import { cell, center, COLS } from '../engine/maze.ts'
import type { Maze } from '../engine/maze.ts'
import { LIFE, SPEED, THINK } from '../engine/physics.ts'
import type { Decision, Observation, Overlay, Tank } from './api.ts'

export function pathfind(maze: Maze, start: Point, goal: Point) {
  const from = cell(start),
    to = cell(goal)
  if (!maze.links[from] || !maze.links[to]) return []
  const open = new Set([from])
  const cost = maze.links.map(() => Infinity)
  const prev: number[] = []
  cost[from] = 0
  const score = (i: number) =>
    cost[i] + Math.abs((i % COLS) - (to % COLS)) + Math.abs(Math.floor(i / COLS) - Math.floor(to / COLS))
  while (open.size) {
    let at = -1
    for (const i of open) if (at === -1 || score(i) < score(at)) at = i
    if (at === to) break
    open.delete(at)
    for (const n of maze.links[at]) {
      if (cost[n] <= cost[at] + 1) continue
      cost[n] = cost[at] + 1
      prev[n] = at
      open.add(n)
    }
  }
  if (!Number.isFinite(cost[to])) return []
  const path = []
  for (let i = to; i !== from; i = prev[i]) path.unshift(center(i))
  return path
}

export function closest(o: Observation) {
  return o.enemies.reduce((a, b) => (distance(a, o.self) <= distance(b, o.self) ? a : b))
}

export function trace(o: Observation, angle = o.self.heading, bounces = 2) {
  return raycast(o.self, angle, o.maze.walls, bounces, LIFE * SPEED)
}

export function predictedHit(o: Observation, points: Point[]) {
  for (let i = 1; i < points.length; i++) {
    const a = points[i - 1],
      b = points[i]
    let target: Tank | undefined
    for (const t of [o.self, ...o.enemies]) {
      if (i === 1 && t === o.self) continue
      if (distance(t, nearest(t, a, b)) <= t.radius + 1 && (!target || distance(a, t) < distance(a, target)))
        target = t
    }
    if (target) return { target, bounces: i - 1 }
  }
}

export function steer(
  o: Observation,
  aim: number,
  throttle: number,
  caption: string,
  overlays: Overlay[],
  fire?: boolean,
): Decision {
  const delta = aim - o.self.heading
  const turn = clamp(Math.atan2(Math.sin(delta), Math.cos(delta)) / (THINK * o.self.turn))
  const hit = fire === undefined ? predictedHit(o, trace(o, o.self.heading, 0)) : undefined
  const weapon = o.self.weapon
  const wide = weapon === 'mine' || weapon === 'seeker' || weapon === 'scatter'
  const near =
    wide &&
    o.enemies.some(
      (e) =>
        distance(e, o.self) < (weapon === 'mine' ? 260 : 460) &&
        Math.cos(bearing(o.self, e) - o.self.heading) > (weapon === 'seeker' ? 0.6 : 0.97),
    )
  return {
    action: {
      throttle: throttle * Math.max(0.1, Math.cos(delta)),
      turn,
      fire: fire ?? (near || (!!hit && hit.target !== o.self)),
    },
    thought: { caption, overlays },
  }
}

export function hunt(o: Observation) {
  const enemy = closest(o)
  const path = pathfind(o.maze, o.self, enemy)
  const direct = bearing(o.self, enemy)
  const visible = predictedHit(o, trace(o, direct, 0))
  return { enemy, path, visible, aim: visible ? direct : bearing(o.self, path[0] ?? enemy) }
}
