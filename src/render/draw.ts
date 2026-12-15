import { brain } from '../brains/registry.ts'
import type { Tank } from '../brains/api.ts'
import type { Point, Wall } from '../engine/geometry.ts'
import { HEIGHT, WIDTH } from '../engine/maze.ts'
import type { State } from '../engine/physics.ts'
import { HP } from '../engine/physics.ts'
import { Camera, H, W } from './camera.ts'
import { heatmap } from './overlays.ts'

type Ctx = CanvasRenderingContext2D
function box(c: Ctx, x: number, y: number, w: number, h: number, radius: number, color: string) {
  c.fillStyle = color
  c.beginPath()
  c.roundRect(x, y, w, h, radius)
  c.fill()
}
function disk(c: Ctx, x: number, y: number, radius: number, color: string) {
  c.fillStyle = color
  c.beginPath()
  c.arc(x, y, radius, 0, Math.PI * 2)
  c.fill()
}

function floor(c: Ctx) {
  c.fillStyle = '#101928'
  c.fillRect(0, 0, WIDTH, HEIGHT)
  for (let i = 0; i <= WIDTH; i += 20) {
    c.fillStyle = i % 80 === 0 ? '#213148' : '#19263a'
    c.fillRect(i - 0.5, 0, 1, HEIGHT)
    c.fillRect(0, i - 0.5, WIDTH, 1)
  }
  for (let x = 40; x < WIDTH; x += 80)
    for (let y = 40; y < HEIGHT; y += 80) {
      c.fillStyle = '#38485c'
      c.fillRect(x - 3, y - 0.6, 6, 1.2)
      c.fillRect(x - 0.6, y - 3, 1.2, 6)
    }
}

function barriers(c: Ctx, walls: Wall[]) {
  c.lineCap = 'round'
  c.beginPath()
  for (const { a, b } of walls) {
    c.moveTo(a.x, a.y)
    c.lineTo(b.x, b.y)
  }
  for (const [width, y, color] of [
    [16, 4, '#060b14aa'],
    [14, 2, '#070d17'],
    [12, 2, '#2a394f'],
    [11, 0, '#60718a'],
    [9, 0.5, '#43546d'],
    [6, 0, '#4d5f79'],
  ] as const) {
    c.save()
    c.translate(0, y)
    c.strokeStyle = color
    c.lineWidth = width
    c.stroke()
    c.restore()
  }
  for (const { a, b } of walls) {
    for (const p of [a, b]) {
      disk(c, p.x, p.y, 2.4, '#384a64')
      disk(c, p.x, p.y - 0.45, 1.25, '#8291a7')
    }
  }
  // Broadcast registration marks around the perimeter.
  for (const x of [0, WIDTH])
    for (const y of [0, HEIGHT]) {
      c.save()
      c.translate(x, y)
      c.scale(x ? -1 : 1, y ? -1 : 1)
      box(c, -6, -6, 26, 4, 1, '#9fb3cd')
      box(c, -6, -6, 4, 26, 1, '#9fb3cd')
      c.restore()
    }
}

function vehicle(c: Ctx, t: Tank, color: string) {
  c.save()
  c.translate(t.x, t.y)
  c.rotate(t.heading)
  const halo = c.createRadialGradient(0, 0, 9, 0, 0, 43)
  halo.addColorStop(0, color + '50')
  halo.addColorStop(1, color + '00')
  c.fillStyle = halo
  c.fillRect(-43, -43, 86, 86)
  for (const y of [-13, 13]) {
    box(c, -18, y - 5.5, 36, 11, 4, '#060c15')
    box(c, -16, y - 3.6, 32, 7.2, 2, color)
    for (let x = -13; x <= 13; x += 5) box(c, x, y - 3.6, 2, 7.2, 0, '#10182899')
  }
  box(c, -16, -12, 32, 24, 5, '#09121c')
  box(c, -14, -10.5, 28, 21, 4, color)
  box(c, -13, -8, 7, 16, 2, '#0e17255a')
  box(c, 0, -5, 28, 10, 2, '#070e19')
  box(c, 0, -3, 27, 6, 1, color)
  box(c, 21, -4, 5, 8, 1, '#e4f3ff')
  disk(c, -1, 0, 11, '#071120')
  disk(c, -1, 0, 8.8, color)
  disk(c, -1, 0, 6, '#0b1a2c44')
  disk(c, -0.5, -0.7, 4.6, color)
  box(c, -3, -5, 6, 2, 1, '#ffffffaa')
  c.restore()
}

function label(
  c: Ctx,
  t: Tank,
  color: string,
  title: string,
  hp: number,
  positions: Point[],
  tanks: Tank[],
  scale: number,
) {
  c.save()
  c.font = 'bold 14px Arial, sans-serif'
  c.textAlign = 'center'
  const w = c.measureText(title).width + 14
  const x = Math.max((w * scale) / 2, Math.min(t.x, WIDTH - (w * scale) / 2))
  // Prefer the space above a tank. Avoid hiding another vehicle when clustered.
  const gap = 27 + 12 * scale
  const y =
    [t.y - gap, t.y + gap, t.y - gap - 25 * scale, t.y + gap + 25 * scale].find(
      (y) =>
        y > 12 * scale &&
        y < HEIGHT - 12 * scale &&
        !positions.some((p) => Math.abs(p.x - x) < 86 * scale && Math.abs(p.y - y) < 25 * scale) &&
        !tanks.some(
          (other) => Math.abs(other.x - x) < (w * scale) / 2 + 20 && Math.abs(other.y - y) < 22 + 12 * scale,
        ),
    ) ?? (t.y < gap + 12 * scale ? t.y + gap : t.y - gap)
  positions.push({ x, y })
  c.translate(x, y)
  c.scale(scale, scale)
  box(c, -w / 2, -12, w, 23, 5, '#080f1cef')
  c.fillStyle = color
  c.fillText(title, 0, 3)
  for (let i = 0; i < hp; i++) box(c, -4.5 * hp + i * 9, 6, 8, 3, 0.7, i < t.hp ? color : '#394355')
  c.restore()
}

export class Broadcast {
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
    const dpr = Math.min(3, window.devicePixelRatio)
    const width = Math.round(rect.width * dpr)
    const height = Math.round(rect.height * dpr)
    if (canvas.width !== width) canvas.width = width
    if (canvas.height !== height) canvas.height = height
    // The reel can have a different aspect ratio from the arena.
    const scale = Math.min(width / W, height / H)
    const c = canvas.getContext('2d')!
    const camera = this.camera
    camera.update(s.tanks, follow, dt)
    c.resetTransform()
    c.fillStyle = '#0c1320'
    c.fillRect(0, 0, width, height)
    c.translate(width / 2, height / 2)
    c.scale(scale * camera.zoom, scale * camera.zoom)
    c.translate(-camera.x, -camera.y)
    floor(c)
    if (xray) heatmap(c, s)
    barriers(c, s.maze.walls)
    const alive = s.tanks.filter((t) => t.hp)
    for (const t of alive) vehicle(c, t, this.teams(t.id).color)
    for (const { x, y, owner, v } of s.bullets) {
      const color = this.teams(owner).color
      for (let i = 7; i > 0; i--) {
        disk(c, x - i * v.x * 3, y - i * v.y * 3, 3.6 - 0.35 * i, color + '77')
      }
      c.shadowColor = color
      c.shadowBlur = 13
      disk(c, x, y, 5, color)
      disk(c, x, y, 2.4, '#fff')
      c.shadowBlur = 0
    }
    for (const e of s.impacts) {
      const life = (s.tick - e.tick) / (e.killed ? 48 : 20)
      if (life >= 1) continue
      c.globalAlpha = 1 - life
      const color = this.teams(e.victim).color
      disk(c, e.x, e.y, (1 - life) * 17, '#ffffffaa')
      for (let i = 0; i < 18; i++) {
        const r = life * (e.killed ? 95 : 42) * (0.4 + (i % 5) * 0.16)
        disk(c, e.x + Math.sin(i * 8) * r, e.y + Math.cos(i * 8) * r, 3 - life * 2, i % 2 ? color : '#fff')
      }
      c.globalAlpha = 1
    }
    const positions: Point[] = []
    const textScale = Math.min(2.35, Math.max(1, (0.86 * dpr) / (scale * camera.zoom)))
    for (const t of alive)
      label(
        c,
        t,
        this.teams(t.id).color,
        this.teams(t.id).name,
        s.rules ? 2 : HP,
        positions,
        alive,
        textScale,
      )
  }
}
