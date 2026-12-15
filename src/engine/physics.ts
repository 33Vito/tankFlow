import type { Action, Bullet, Tank } from '../brains/api.ts'
import {
  bearing,
  cast,
  clamp,
  direction,
  distance,
  nearest,
  offset,
  resolveWalls,
  separate,
} from './geometry.ts'
import type { Point } from './geometry.ts'
import { center, maze } from './maze.ts'
import type { Maze } from './maze.ts'
import { random } from './rng.ts'
import { arenaReload, bodyFor, reload, type Body } from './traits.ts'
import {
  activate,
  automaticDrop,
  hub,
  poolActive,
  ring,
  tiles,
  travel,
  type Arena,
  type Drop,
} from './arena.ts'

export const HZ = 60,
  LIMIT = 90 * HZ,
  THINK = 6
export const SPEED = 5.6,
  LIFE = 220,
  AMMO = 3
export const CHARGE = 32,
  ARM = 36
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
  arena: Arena
  tiles: ReturnType<typeof tiles>
  meteors: (Point & { tick: number })[]
  lastDrop?: Drop & { recipient: string }
  beams: { a: Point; b: Point; owner: string; tick: number }[]
  tick: number
  seed: number
  tanks: Tank[]
  maze: Maze
  bullets: Bullet[]
  impacts: Impact[]
  done: boolean
  winner: string | null
}
export function initial(
  seed: number,
  ids: string[],
  rules?: Rules,
  bodies = ids.map(bodyFor),
  arena: Arena = { format: 'brawl', map: 'circuit', drops: [] },
): State {
  if (ids.length < 2 || ids.length > 7 || new Set(ids).size !== ids.length)
    throw Error('Choose two to seven distinct brains')
  const rand = random(seed ^ 0x5a0f)
  if (arena.sides && ids.length !== 4) throw Error('Team Ecology requires two pairs')
  const spots = arena.sides ? [27, 51, 32, 56] : rules ? [39, 44] : [13, 70, 61, 22, 29, 54, 40]
  const shift = arena.sides ? 2 * Math.floor(rand() * 2) : Math.floor(rand() * ids.length)
  const tanks = ids.map((id, i) => {
    const pos = center(spots[(shift + i) % ids.length])
    const body: Body = bodies[i]
    return {
      ...pos,
      ...body,
      id,
      team: arena.sides?.[Math.floor(i / 2)],
      hp: body.maxHp,
      ammo: rules?.ammo ?? AMMO,
      cooldown: 0,
      kills: 0,
      points: 0,
      boost: 0,
      shield: 0,
      warp: 0,
      charge: 0,
      aim: 0,
      fired: -100,
      heading: Math.atan2(280 - pos.y, 480 - pos.x) + rand() * 0.6 - 0.3,
    }
  })
  const openness = rules ? rules.openness / 100 : { circuit: 0.69, forge: 0.9, rift: 0.48 }[arena.map]
  return {
    seed,
    tick: 0,
    tanks,
    rules,
    arena,
    tiles: tiles(arena.map),
    maze: maze(seed, openness),
    bullets: [],
    impacts: [],
    beams: [],
    meteors: [],
    done: false,
    winner: null,
  }
}

function damage(s: State, t: Tank, amount: number, owner = 'terrain', bounces = 0) {
  if (!t.hp || t.shield) return
  t.hp = Math.max(0, t.hp - amount)
  const shooter = s.tanks.find((x) => x.id === owner)
  if (!t.hp && shooter && shooter !== t) shooter.kills++
  s.impacts.push({ x: t.x, y: t.y, tick: s.tick, victim: t.id, owner, killed: !t.hp, bounces })
}

export function beamEnd(s: State, t: Tank) {
  return cast(t, direction(t.aim), s.maze.walls, 1200).point
}

function fire(s: State, t: Tank) {
  const weapon = t.weapon
  t.aim = t.heading
  t.cooldown = (s.rules ? reload : arenaReload)[weapon]
  t.ammo--
  if (weapon === 'laser') {
    t.charge = CHARGE
    return
  }
  t.fired = s.tick
  for (const angle of weapon === 'scatter' ? [-0.44, -0.22, 0, 0.22, 0.44] : [0]) {
    s.bullets.push({
      x: t.x,
      y: t.y,
      v: direction(t.heading + angle),
      owner: t.id,
      age: 0,
      weapon,
      struck: [],
      volley: s.tick,
      bounces: 0,
    })
  }
}

export function rivals(a: Tank, b: Tank) {
  return (a.team ?? a.id) !== (b.team ?? b.id)
}

function advanceBullet(s: State, b: Bullet) {
  const owner = s.tanks.find((t) => t.id === b.owner)!

  const life = s.rules?.life ?? LIFE
  b.age++
  if (b.weapon === 'mine' && b.age >= ARM) {
    if (s.tanks.some((t) => t.hp && rivals(t, owner) && distance(t, b) < 66 + t.radius)) {
      for (const t of s.tanks)
        if (rivals(t, owner) && distance(t, b) < 78 + t.radius) damage(s, t, 3, b.owner)
      return false
    }
    return b.age < life
  }
  if (b.weapon === 'seeker') {
    let closest: Tank | undefined
    for (const t of s.tanks)
      if (t.hp && rivals(t, owner) && (!closest || distance(t, b) < distance(closest, b))) closest = t
    if (closest) {
      const angle = Math.atan2(b.v.y, b.v.x)
      const delta = bearing(b, closest) - angle
      b.v = direction(angle + clamp(Math.atan2(Math.sin(delta), Math.cos(delta)), 0.038))
    }
  }
  let left = { rail: 15, bank: SPEED, mine: 4, scatter: 6.8, seeker: 3.6, laser: 0 }[b.weapon]
  while (left > 1e-6) {
    const hit = cast(b, b.v, s.maze.walls, left)
    for (const t of s.tanks) {
      if (!t.hp || b.weapon === 'mine' || b.struck.includes(t.id)) continue
      if (!rivals(t, owner) && (t !== owner || !b.bounces || s.rules?.selfHit === false)) continue
      if (distance(nearest(t, b, hit.point), t) > t.radius + 2) continue
      damage(s, t, b.weapon === 'seeker' || (b.weapon === 'bank' && b.bounces) ? 2 : 1, b.owner, b.bounces)
      if (b.weapon !== 'rail') return false
      b.struck.push(t.id)
    }
    Object.assign(b, hit.point)
    if (hit.hit) {
      if (b.weapon === 'mine') {
        b.v = { x: 0, y: 0 }
        break
      }
      if (b.weapon !== 'bank') return false
      b.bounces++
    }
    b.v = hit.velocity
    left -= hit.length
  }
  return b.age < (b.weapon === 'scatter' ? Math.min(life, 33) : life)
}

function arenaTick(s: State) {
  const { tick, arena } = s
  if (!s.rules && tick % 480 === 240) activate(s, automaticDrop(s.seed, tick))
  for (const d of arena.drops) if (d.tick === tick) activate(s, d)
  travel(s)
  for (const t of s.tanks) {
    if (!t.hp) continue
    if (poolActive(tick) && tick % 60 === 0 && s.tiles.pools.some((p) => distance(p, t) < 36)) damage(s, t, 1)
    if (arena.format === 'collapse' && tick % 45 === 0 && distance(t, hub) > ring(tick)) damage(s, t, 1)
    for (const m of s.meteors) if (m.tick === tick && distance(t, m) < 66 + t.radius) damage(s, t, 2)
  }
  s.meteors = s.meteors.filter((m) => m.tick > tick)
}

export function advance(s: State, actions: Action[]) {
  if (s.done) return
  s.tick++
  arenaTick(s)
  s.beams = s.beams.filter((b) => s.tick - b.tick < 14)
  s.tanks.forEach((t, i) => {
    if (!t.hp) return
    const a = actions[i]
    t.cooldown = Math.max(0, t.cooldown - (t.boost ? 2 : 1))
    if (t.charge && !--t.charge) {
      const end = beamEnd(s, t)
      s.beams.push({ a: { x: t.x, y: t.y }, b: end, owner: t.id, tick: s.tick })
      for (const other of s.tanks)
        if (rivals(t, other) && distance(nearest(other, t, end), other) <= other.radius + 5)
          damage(s, other, 2, t.id)
      t.fired = s.tick
      t.ammo++
    }
    if (a.fire && t.ammo && !t.cooldown) fire(s, t)
    t.heading = (t.heading + t.turn * clamp(a.turn)) % (Math.PI * 2)
    Object.assign(t, offset(t, direction(t.heading), t.speed * clamp(a.throttle) * (t.boost ? 1.5 : 1)))
    for (const other of s.tanks) if (other.hp && other !== t) separate(t, other, t.radius + other.radius)
    resolveWalls(t, s.maze.walls, t.radius + 4)
  })
  // One ammo slot per volley, including when individual pellets expire early.
  s.bullets = s.bullets.filter((b) => advanceBullet(s, b))
  for (const t of s.tanks) {
    const volleys = new Set(s.bullets.filter((b) => b.owner === t.id).map((b) => b.volley))
    t.ammo = (s.rules?.ammo ?? AMMO) - volleys.size - Number(t.charge > 0)
  }
  const alive = s.tanks.filter((t) => t.hp)
  const survivor = alive[0]
  const decided = alive.every((t) => !rivals(t, survivor))
  s.done = decided || s.tick >= (s.rules ? s.rules.timer * HZ : LIMIT)
  s.winner = decided && survivor ? (survivor.team ?? survivor.id) : null
  if (s.arena.format === 'crown') {
    for (const t of alive) if (distance(t, hub) < 125) t.points++
    const [top, next] = alive.sort((a, b) => b.points - a.points)
    if (next && (top.points >= 600 || s.done) && top.points > next.points) {
      s.done = true
      s.winner = top.id
    }
  }
}
