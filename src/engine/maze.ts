import type { Point, Wall } from './geometry.ts'
import { random } from './rng.ts'

export const COLS = 12,
  ROWS = 7,
  CELL = 80
export const WIDTH = COLS * CELL,
  HEIGHT = ROWS * CELL
export interface Maze {
  walls: Wall[]
  links: number[][]
}
export const center = (id: number) => ({
  x: ((id % COLS) + 0.5) * CELL,
  y: (Math.floor(id / COLS) + 0.5) * CELL,
})
export const cell = (p: Point) => Math.floor(p.y / CELL) * COLS + Math.floor(p.x / CELL)

export function maze(seed: number, openness = 0.36): Maze {
  const rand = random(seed)
  const links: number[][] = Array.from({ length: COLS * ROWS }, () => [])
  const walls: Wall[] = []
  function wall(x: number, y: number, dx: number, dy: number) {
    return { a: { x, y }, b: { x: x + dx, y: y + dy } }
  }
  walls.push(
    wall(0, 0, WIDTH, 0),
    wall(0, HEIGHT, WIDTH, 0),
    wall(0, 0, 0, HEIGHT),
    wall(WIDTH, 0, 0, HEIGHT),
  )
  const edges = []
  for (let i = 0; i < links.length; i++) {
    const x = (i % COLS) * CELL,
      y = Math.floor(i / COLS) * CELL
    if (x + CELL < WIDTH) edges.push({ i, j: i + 1, w: wall(x + CELL, y, 0, CELL) })
    if (y + CELL < HEIGHT) edges.push({ i, j: i + COLS, w: wall(x, y + CELL, CELL, 0) })
  }
  // Randomized Kruskal, opening some redundant edges as passing lanes.
  const group = links.map((_, i) => i)
  while (edges.length) {
    const { i, j, w } = edges.splice(Math.floor(rand() * edges.length), 1)[0]
    if (group[i] === group[j] && rand() > openness) walls.push(w)
    else {
      const old = group[j]
      group.forEach((g, k) => {
        if (g === old) group[k] = group[i]
      })
      links[i].push(j)
      links[j].push(i)
    }
  }
  return { walls, links }
}
