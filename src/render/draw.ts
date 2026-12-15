import { brain } from '../brains/registry.ts'
import type { Tank } from '../brains/api.ts'
import { track, vehicle, field, sparks, ordnance } from './circuit.ts'
import type { Point } from '../engine/geometry.ts'
import { HEIGHT, WIDTH } from '../engine/maze.ts'
import type { State } from '../engine/physics.ts'
import { Camera, H, W } from './camera.ts'
import { heatmap } from './overlays.ts'

type Ctx = CanvasRenderingContext2D
function box(c: Ctx, x: number, y: number, w: number, h: number, radius: number, color: string) {
  c.fillStyle = color
  c.beginPath()
  c.roundRect(x, y, w, h, radius)
  c.fill()
}
function label(
  c: Ctx,
  t: Tank,
  color: string,
  title: string,
  hp: number,
  positions: (Point & { half: number })[],
  tanks: Tank[],
  scale: number,
) {
  c.save()
  c.font = 'bold 14px Arial, sans-serif'
  c.textAlign = 'center'
  const w = Math.max(c.measureText(title).width + 14, hp * 7 + 8)
  const half = (w * scale) / 2
  const gap = t.radius * 1.28 + 13 * scale
  // Search progressively wider lanes in a cluster. Keep the tank itself visible.
  const spots = [0, half, -half, half * 2, -half * 2].flatMap((dx) =>
    [-gap, gap, -gap - 25 * scale, gap + 25 * scale].map((dy) => ({
      x: Math.max(half, Math.min(WIDTH - half, t.x + dx)),
      y: t.y + dy,
      half,
    })),
  )
  const pos = spots.find(
    ({ x, y }) =>
      y > 12 * scale &&
      y < HEIGHT - 12 * scale &&
      positions.every((p) => Math.abs(p.x - x) > p.half + half || Math.abs(p.y - y) > 25 * scale) &&
      tanks.every((o) => Math.abs(o.x - x) > half + o.radius || Math.abs(o.y - y) > o.radius + 12 * scale),
  )
  if (!pos) {
    c.restore()
    return
  }
  positions.push(pos)
  const { x, y } = pos
  c.translate(x, y)
  c.scale(scale, scale)
  box(c, -w / 2, -12, w, 23, 5, '#080f1cef')
  c.fillStyle = color
  c.fillText(title, 0, 3)
  for (let i = 0; i < hp; i++) box(c, -3.5 * hp + i * 7, 6, 6, 3, 0.7, i < t.hp ? color : '#394355')
  c.restore()
}

export class Broadcast {
  board?: HTMLCanvasElement
  tail = 0
  camera = new Camera()
  canvas: HTMLCanvasElement
  teams: (id: string) => { name: string; color: string }
  constructor(canvas: HTMLCanvasElement, teams = brain as Broadcast['teams']) {
    this.teams = teams
    this.canvas = canvas
  }
  draw(s: State, xray: boolean, follow: boolean, dt: number) {
    const canvas = this.canvas
    const rect = canvas.getBoundingClientRect()
    if (!rect.width || !rect.height) return
    const dpr = Math.min(2, window.devicePixelRatio)
    const width = Math.round(rect.width * dpr)
    const height = Math.round(rect.height * dpr)
    if (canvas.width !== width) canvas.width = width
    if (canvas.height !== height) canvas.height = height
    // The reel can have a different aspect ratio from the arena.
    const scale = Math.min(width / W, height / H)
    const c = canvas.getContext('2d')!
    const camera = this.camera
    const reduce = matchMedia('(prefers-reduced-motion: reduce)').matches
    this.tail = s.done ? Math.min(50, this.tail + dt * 60) : 0
    camera.update(s.tanks, follow && !reduce && !s.done, dt)
    c.resetTransform()
    c.fillStyle = '#0e0924'
    c.fillRect(0, 0, width, height)
    c.translate(width / 2, height / 2)
    c.scale(scale * camera.zoom, scale * camera.zoom)
    c.translate(-camera.x, -camera.y)
    const last = s.impacts.at(-1)
    if (!reduce && last) {
      const shake = Math.max(0, 1 - (s.tick + this.tail - last.tick) / 13) * (last.killed ? 7 : 3)
      c.translate(shake * Math.sin(7 * (s.tick + this.tail)), shake * Math.cos(4 * (s.tick + this.tail)))
    }
    this.board ??= track(s)
    c.drawImage(this.board, -21, -21, W, H)
    field(c, s, reduce)
    if (xray) heatmap(c, s)
    const alive = s.tanks.filter((t) => t.hp)
    const color = (id: string) => this.teams(id).color
    for (const t of alive) vehicle(c, t, color(t.id), s.tick, reduce)
    ordnance(c, s, color)
    sparks(c, s, color, this.tail, reduce)
    const positions: (Point & { half: number })[] = []
    const textScale = Math.min(2.35, Math.max(1, (0.86 * dpr) / (scale * camera.zoom)))
    for (const t of alive)
      label(c, t, this.teams(t.id).color, this.teams(t.id).name, t.maxHp, positions, alive, textScale)
  }
}
