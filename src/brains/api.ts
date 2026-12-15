import type { Body, Ammo } from '../engine/traits.ts'
import type { Point } from '../engine/geometry.ts'
import type { Maze } from '../engine/maze.ts'

export interface Tank extends Point, Body {
  team?: string
  charge: number
  aim: number
  boost: number
  warp: number
  shield: number
  points: number
  fired: number
  id: string
  heading: number
  hp: number
  ammo: number
  cooldown: number
  kills: number
}
export interface Bullet extends Point {
  weapon: Ammo
  struck: string[]
  volley: number
  owner: string
  v: Point
  age: number
  bounces: number
}
export interface Observation {
  duel?: boolean
  tick: number
  seed: number
  maze: Maze
  self: Tank
  enemies: Tank[]
  bullets: Bullet[]
}
export type Overlay =
  | { type: 'path' | 'ray'; points: Point[]; faint?: boolean }
  | { type: 'heat'; cells: { id: number; value: number }[] }
  | { type: 'target'; at: Point }
  | { type: 'circle'; at: Point; radius: number }
export interface Action {
  throttle: number
  turn: number
  fire: boolean
}
export interface Decision {
  action: Action
  thought: { caption: string; overlays: Overlay[] }
}
export interface Brain {
  body?: Body
  id: string
  name: string
  color: string
  algorithm: string
  description: string
  think: (o: Observation, memory: Record<string, unknown>) => Decision
}
export const idle = (caption = 'Scanning…'): Decision => ({
  action: { throttle: 0, turn: 0, fire: false },
  thought: { caption, overlays: [] },
})
