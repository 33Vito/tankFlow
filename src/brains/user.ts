import { idle } from './api.ts'
import type { Brain, Decision, Overlay } from './api.ts'
import { clamp, raycast } from '../engine/geometry.ts'
import type { Point } from '../engine/geometry.ts'
import { pathfind } from './helpers.ts'

function validPoint(p: Point) {
  return p && Number.isFinite(p.x) && Number.isFinite(p.y) && Math.abs(p.x) < 5000 && Math.abs(p.y) < 5000
}
function valid(o: Overlay) {
  switch (o.type) {
    case 'circle':
      return validPoint(o.at) && Number.isFinite(o.radius) && o.radius > 0 && o.radius < 2000
    case 'target':
      return validPoint(o.at)
    case 'path':
    case 'ray':
      return Array.isArray(o.points) && o.points.length <= 128 && o.points.every(validPoint)
    case 'heat':
      return (
        Array.isArray(o.cells) &&
        o.cells.length <= 128 &&
        o.cells.every(
          (c) => Number.isInteger(c.id) && c.id >= 0 && c.id < 84 && Number.isFinite(c.value) && c.value >= 0,
        )
      )
    default:
      return false
  }
}

export function compile(source: string): Brain['think'] {
  const run = new Function('o', 'memory', 'helpers', '"use strict";\n' + source)
  return (o, memory) => {
    try {
      const start = performance.now()
      const { action, thought }: Decision = structuredClone(run(o, memory, { raycast, pathfind }))
      if (performance.now() - start > 12) return idle('Time budget exceeded')
      if (
        !Number.isFinite(action.throttle) ||
        !Number.isFinite(action.turn) ||
        typeof action.fire !== 'boolean' ||
        typeof thought.caption !== 'string' ||
        !Array.isArray(thought.overlays) ||
        thought.overlays.length > 32 ||
        !thought.overlays.every(valid)
      )
        return idle('Invalid decision')
      return {
        action: { throttle: clamp(action.throttle), turn: clamp(action.turn), fire: action.fire },
        thought: { caption: thought.caption.slice(0, 80), overlays: thought.overlays },
      }
    } catch {
      return idle('Brain error · idle')
    }
  }
}
