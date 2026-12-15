import type { Action, Bullet, Tank } from '../brains/api.ts'
import { cast, clamp, direction, distance, nearest, offset, resolveWalls, separate } from './geometry.ts'
import type { Point } from './geometry.ts'
import { center, maze } from './maze.ts'
import type { Maze } from './maze.ts'
import { random } from './rng.ts'

export const HZ = 60,
  LIMIT = 90 * HZ,
  THINK = 6
export const TURN = 0.063,
  MOVE = 1.08,
  RADIUS = 16,
  HP = 5
export const SPEED = 3.9,
  LIFE = 200,
  AMMO = 3
export interface Rules {
  ammo: number
  life: number
  openness: number
  timer: number
  selfHit: boolean
}
export interface Impact extends Point {
  tick: number
  owner: string
  victim: string
  killed: boolean
  bounces: number
}
export interface State {
  rules?: Rules
  tick: number
  seed: number
  tanks: Tank[]
  maze: Maze
  bullets: Bullet[]
  impacts: Impact[]
  done: boolean
  winner: string | null
}
export function initial(seed: number, ids: string[], rules?: Rules): State {
  if (ids.length < 2 || ids.length > 5 || new Set(ids).size !== ids.length) {
    throw Error('Choose two to five distinct brains')
  }
  const rand = random(seed ^ 0x5a0f)
  const spots = rules ? [39, 44] : [13, 70, 61, 22, 41]
  const shift = Math.floor(rand() * ids.length)
  const tanks = ids.map((id, i) => {
    const pos = center(spots[(shift + i) % ids.length])
    return {
      ...pos,
      id,
      hp: rules ? 2 : HP,
      ammo: rules?.ammo ?? AMMO,
      cooldown: 0,
      kills: 0,
      heading: Math.atan2(280 - pos.y, 480 - pos.x) + rand() * 0.6 - 0.3,
    }
  })
  return {
    seed,
    tick: 0,
    tanks,
    rules,
    maze: maze(seed, rules && rules.openness / 100),
    bullets: [],
    impacts: [],
    done: false,
    winner: null,
  }
}

function advanceBullet(s: State, b: Bullet) {
  let left = SPEED
  b.age++
  while (left > 1e-6) {
    const hit = cast(b, b.v, s.maze.walls, left)
    for (const t of s.tanks) {
      if (!t.hp || (t.id === b.owner && (!b.bounces || s.rules?.selfHit === false))) continue
      if (distance(nearest(t, b, hit.point), t) > RADIUS + 2) continue
      t.hp--
      if (!t.hp && b.owner !== t.id) s.tanks.find((x) => x.id === b.owner)!.kills++
      s.impacts.push({
        x: t.x,
        y: t.y,
        tick: s.tick,
        victim: t.id,
        owner: b.owner,
        killed: !t.hp,
        bounces: b.bounces,
      })
      return false
    }
    Object.assign(b, hit.point)
    if (hit.hit) b.bounces++
    b.v = hit.velocity
    left -= hit.length
  }
  return b.age < (s.rules?.life ?? LIFE)
}

export function advance(s: State, actions: Action[]) {
  if (s.done) return
  s.tick++
  s.tanks.forEach((t, i) => {
    if (!t.hp) return
    const a = actions[i]
    if (t.cooldown) t.cooldown--
    // A shot follows the observed heading, before this tick's steering.
    if (a.fire && t.ammo && !t.cooldown) {
      s.bullets.push({ x: t.x, y: t.y, v: direction(t.heading), owner: t.id, age: 0, bounces: 0 })
      t.cooldown = 108
      t.ammo--
    }
    t.heading = (t.heading + TURN * clamp(a.turn)) % (Math.PI * 2)
    Object.assign(t, offset(t, direction(t.heading), MOVE * clamp(a.throttle)))
    for (const other of s.tanks) if (other.hp && other !== t) separate(t, other, RADIUS * 2)
    resolveWalls(t, s.maze.walls, RADIUS + 4)
  })
  s.bullets = s.bullets.filter((b) => {
    const flying = advanceBullet(s, b)
    if (!flying) s.tanks.find((t) => t.id === b.owner)!.ammo++
    return flying
  })
  const alive = s.tanks.filter((t) => t.hp)
  s.done = alive.length <= 1 || s.tick >= (s.rules ? s.rules.timer * HZ : LIMIT)
  s.winner = alive.length === 1 ? alive[0].id : null
}
