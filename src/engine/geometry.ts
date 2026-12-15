export interface Point {
  x: number
  y: number
}
export interface Wall {
  a: Point
  b: Point
}
export const distance = (a: Point, b: Point) => Math.hypot(b.x - a.x, b.y - a.y)
export const bearing = (a: Point, b: Point) => Math.atan2(b.y - a.y, b.x - a.x)
export const direction = (angle: number) => ({ x: Math.cos(angle), y: Math.sin(angle) })
export const clamp = (n: number, max = 1) => Math.max(-max, Math.min(max, n))
export const offset = (p: Point, d: Point, r: number) => ({ x: p.x + d.x * r, y: p.y + d.y * r })

export function nearest(p: Point, a: Point, b: Point) {
  const x = b.x - a.x,
    y = b.y - a.y
  const t = ((p.x - a.x) * x + (p.y - a.y) * y) / (x * x + y * y || 1)
  return { x: a.x + x * Math.max(0, clamp(t)), y: a.y + y * Math.max(0, clamp(t)) }
}

export function separate(p: Point, center: Point, radius: number) {
  const d = distance(center, p)
  if (d < radius) {
    p.x = center.x + (d ? (p.x - center.x) / d : 1) * radius
    p.y = center.y + (d ? (p.y - center.y) / d : 0) * radius
  }
}

export function resolveWalls(p: Point, walls: readonly Wall[], radius: number) {
  for (const { a, b } of walls) {
    if (p.x < a.x - radius || p.x > b.x + radius || p.y < a.y - radius || p.y > b.y + radius) continue
    separate(p, nearest(p, a, b), radius)
  }
}

// Axis-aligned walls are ordered left to right / top to bottom. At a shared
// corner flip both components. Ignore the surface we are travelling away from.
export function cast(p: Point, v: Point, walls: readonly Wall[], limit: number) {
  let length = limit,
    flipX = false,
    flipY = false
  const eps = 1e-7
  for (const { a, b } of walls) {
    const vertical = a.x === b.x
    const t = vertical ? (a.x - p.x) / v.x : (a.y - p.y) / v.y
    if (!(t > eps && t <= length + eps)) continue
    const along = vertical ? p.y + t * v.y : p.x + t * v.x
    if (along < (vertical ? a.y : a.x) - eps || along > (vertical ? b.y : b.x) + eps) continue
    if (t < length - eps) flipX = flipY = false
    if (vertical) flipX = true
    else flipY = true
    length = t
  }
  return {
    point: offset(p, v, length),
    length,
    hit: flipX || flipY,
    velocity: { x: flipX ? -v.x : v.x, y: flipY ? -v.y : v.y },
  }
}

export function raycast(start: Point, angle: number, walls: readonly Wall[], bounces = 2, length = 800) {
  let v = direction(angle),
    p = { x: start.x, y: start.y }
  const path = [p]
  for (let i = 0; i <= bounces && length > 0; i++) {
    const hit = cast(p, v, walls, length)
    path.push(hit.point)
    p = hit.point
    length -= hit.length
    v = hit.velocity
    if (!hit.hit) break
  }
  return path
}
