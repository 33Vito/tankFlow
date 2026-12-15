import { direction, offset, type Point } from '../engine/geometry.ts'
import type { State } from '../engine/physics.ts'
import { ARM, beamEnd } from '../engine/physics.ts'
import type { Tank } from '../brains/api.ts'
import { hub, poolActive, ring } from '../engine/arena.ts'
import { random } from '../engine/rng.ts'

type Ctx = CanvasRenderingContext2D
const tau = 2 * Math.PI
export function disk(c: Ctx, x: number, y: number, r: number, color: string) {
  c.beginPath()
  c.arc(x, y, r, 0, tau)
  c.fillStyle = color
  c.fill()
}
function circle(c: Ctx, p: Point, r: number, color: string, w = 2) {
  c.beginPath()
  c.arc(p.x, p.y, r, 0, tau)
  c.strokeStyle = color
  c.lineWidth = w
  c.stroke()
}
function halo(c: Ctx, p: Point, r: number, color: string) {
  const g = c.createRadialGradient(p.x, p.y, 0, p.x, p.y, r)
  g.addColorStop(0, color + 'b0')
  g.addColorStop(1, color + '00')
  c.fillStyle = g
  c.fillRect(p.x - r, p.y - r, r * 2, r * 2)
}
function line(c: Ctx, a: Point, b: Point, w: number, color: string) {
  c.beginPath()
  c.moveTo(a.x, a.y)
  c.lineTo(b.x, b.y)
  c.strokeStyle = color
  c.lineWidth = w
  c.stroke()
}
function shape(c: Ctx, path: string, color: string, border = 0) {
  const p = new Path2D(path)
  if (border) {
    c.lineJoin = 'round'
    c.strokeStyle = '#0c0520'
    c.lineWidth = border
    c.stroke(p)
  }
  c.fillStyle = color
  c.fill(p)
}

// The grid and barriers are static for the entire recording.
export function track(s: State) {
  const canvas = document.createElement('canvas')
  canvas.width = 2004
  canvas.height = 1204
  const c = canvas.getContext('2d')!
  c.scale(2, 2)
  c.translate(21, 21)
  const accent = { circuit: '#8352ff', forge: '#ff3c80', rift: '#01dbff' }[s.arena.map]
  c.fillStyle = '#0e0924'
  c.fillRect(-21, -21, 1002, 602)
  const g = c.createLinearGradient(0, 0, 960, 560)
  g.addColorStop(0, '#12163b')
  g.addColorStop(0.5, '#200f42')
  g.addColorStop(1, '#100f2b')
  c.fillStyle = g
  c.fillRect(0, 0, 960, 560)
  for (let x = 0; x <= 960; x += 20) {
    c.fillStyle = x % 80 === 0 ? '#60459588' : '#694aa636'
    c.fillRect(x, 0, 1, 560)
    c.fillRect(0, x, 960, 1)
  }
  for (let x = 0; x <= 960; x += 80)
    for (let y = 0; y <= 560; y += 80) {
      c.fillStyle = '#9170d888'
      c.fillRect(x - 4, y, 9, 1)
      c.fillRect(x, y - 4, 1, 9)
    }
  c.save()
  c.translate(480, 280)
  c.rotate(-0.18)
  c.textAlign = 'center'
  c.fillStyle = '#dbb4ff12'
  c.font = 'italic 1000 65px sans-serif'
  c.fillText('TANKFLOW', 0, 20)
  c.restore()
  c.lineCap = 'round'
  for (const { a, b } of s.maze.walls) {
    line(c, a, b, 29, accent + '21')
    line(c, a, b, 20, accent + '42')
    line(c, a, b, 16, '#0a0620')
    line(c, a, b, 12, accent)
    line(c, a, b, 8, '#361770')
    line(c, a, b, 3, '#b49cff')
    c.setLineDash([11, 17])
    line(c, a, b, 3, '#fceaff')
    c.setLineDash([])
    for (const p of [a, b]) {
      disk(c, p.x, p.y, 7, '#120a28')
      disk(c, p.x, p.y, 5, accent)
      disk(c, p.x, p.y, 2.5, '#fff')
    }
  }
  return canvas
}

export function field(c: Ctx, s: State, reduce: boolean) {
  const t = reduce ? 0 : s.tick
  if (s.arena.format === 'crown') {
    disk(c, hub.x, hub.y, 125, '#ffdb3229')
    circle(c, hub, 125, '#ffdf38', 4)
    circle(c, hub, 118, '#ffdf38')
    c.save()
    c.translate(480, 280)
    shape(c, 'M-23 -11L-10 0 0 -16 10 0 23 -11 16 10H-16ZM-16 13H16V18H-16Z', '#ffdf38')
    c.restore()
  }
  if (s.arena.format === 'collapse') {
    const r = ring(s.tick)
    c.beginPath()
    c.rect(0, 0, 960, 560)
    c.moveTo(hub.x + r, hub.y)
    c.arc(hub.x, hub.y, r, 0, tau, true)
    c.fillStyle = '#cd005949'
    c.fill('evenodd')
    circle(c, hub, r, '#ff336c', 5)
  }
  for (const p of s.tiles.pads) {
    c.save()
    c.translate(p.x, p.y)
    c.rotate(-Math.PI / 4)
    disk(c, 0, 0, 28, '#104350')
    circle(c, { x: 0, y: 0 }, 28, '#19f3c6')
    for (let i = 0; i < 3; i++) {
      c.globalAlpha = 0.35 + 0.65 * ((t / 40 + 1 - i / 3) % 1)
      shape(c, 'M-15 6L0 -3 15 6V13L0 4 -15 13Z', '#3dffd2')
      c.translate(0, -10)
    }
    c.restore()
  }
  for (const p of s.tiles.pools) {
    const hot = poolActive(s.tick)
    disk(c, p.x, p.y, 36, hot ? '#de2648' : '#421733')
    circle(c, p, 36, hot ? '#ffb62e' : '#ec5a40', 3)
    c.save()
    c.translate(p.x, p.y)
    for (let i = 0; i < 3; i++) {
      c.beginPath()
      for (let x = -23; x <= 23; x += 2) c.lineTo(x, (i - 1) * 12 + 3 * Math.sin(x * 0.26 + t * 0.1))
      c.lineWidth = 4
      c.strokeStyle = hot ? '#ffee68' : '#b74a43'
      c.stroke()
    }
    c.restore()
  }
  for (const [i, p] of s.tiles.gates.entries()) {
    disk(c, p.x, p.y, 28, '#1a023b')
    const color = i < 2 ? '#e175ff' : '#9f91ff'
    for (let j = 0; j < 3; j++) circle(c, p, 7 + ((j * 8 + t * 0.3) % 24), color, 3)
  }
  for (const m of s.meteors) {
    disk(c, m.x, m.y, 66, '#ff105428')
    circle(c, m, 66, '#ff395a', 3)
    circle(c, m, Math.min(66, m.tick - s.tick), '#ffba56', 3)
    line(c, { x: m.x - 12, y: m.y }, { x: m.x + 12, y: m.y }, 3, '#ff395a')
    line(c, { x: m.x, y: m.y - 12 }, { x: m.x, y: m.y + 12 }, 3, '#ff395a')
  }
}

const hulls: Record<string, string> = {
  Dart: 'M-17 -14L20 0 -17 14 -11 0Z',
  Fortress: 'M-15 -11H12L17 -6V6L12 11H-15Z',
  Skimmer: 'M-20 -16L15 -8 18 0 15 8 -20 16 -9 0Z',
  'Twin fin': 'M-17 -20L12 -11 17 -4V4L12 11 -17 20 -6 0Z',
  Bruiser: 'M-13 -10H18L14 0 18 10H-13L-17 0Z',
  Diamond: 'M-18 0L0 -17 18 0 0 17Z',
}
export function vehicle(c: Ctx, t: Tank, color: string, tick: number, reduce: boolean) {
  c.save()
  c.translate(t.x, t.y)
  c.rotate(t.heading)
  c.scale(t.radius / 16, t.radius / 16)
  const origin = { x: 0, y: 0 }
  halo(c, origin, 41, color)
  if (t.boost) shape(c, 'M-12 -10L-39 -7 -23 0 -39 7 -12 10Z', '#22ffccaa')
  if (t.shield) {
    disk(c, 0, 0, 27, '#2afcff44')
    circle(c, origin, 27, '#5affff')
  }
  const heavy = t.hull === 'Fortress' || t.hull === 'Bruiser'
  for (const side of [-1, 1]) {
    c.save()
    c.scale(1, side)
    c.translate(t.hull === 'Dart' ? -4 : 0, 12)
    if (t.hull === 'Skimmer' || t.hull === 'Twin fin') c.rotate(-0.25)
    const w = heavy ? 18 : t.hull === 'Diamond' ? 9 : 13
    c.fillStyle = '#09061d'
    c.fillRect(-w - 1, -6, 2 * w + 2, 12)
    c.fillStyle = color
    c.fillRect(-w, -4, w * 2, 8)
    c.fillStyle = '#140a33aa'
    for (let i = -w + 2; i < w; i += 5) c.fillRect(i, -4, 2, 8)
    c.fillStyle = 'white'
    c.fillRect(w - 2, -3, 2, 6)
    c.restore()
  }
  shape(c, hulls[t.hull], color, 4)
  shape(c, 'M-12 -6H0V6H-12Z', '#12062688')
  const barrel = {
    bank: 'M0 -4H22V-6H28V6H22V4H0Z',
    rail: 'M0 -3H34V3H0Z',
    mine: 'M0 -7H16L21 0 16 7H0Z',
    scatter: 'M0 -8H23V-4H0ZM0 -2H23V2H0ZM0 4H23V8H0Z',
    seeker: 'M0 -10H14L21 -6 14 -2H0ZM0 10H14L21 6 14 2H0Z',
    laser: 'M0 -7H27L22 -3H0ZM0 7H27L22 3H0Z',
  }
  shape(c, barrel[t.weapon], color, 4)
  disk(c, 0, 0, 10, '#0c0725')
  disk(c, 0, 0, 8, color)
  if (t.weapon === 'mine' || t.weapon === 'laser') shape(c, 'M-7 0L0 -7 7 0 0 7Z', '#331549')
  else disk(c, 0, 0, 5, '#0c072588')
  disk(c, 1, -1, 3, '#fff')
  if (!reduce && tick - t.fired < 6) {
    c.translate(t.weapon === 'rail' ? 34 : 23, 0)
    halo(c, origin, 32, color)
    shape(c, 'M-4 0L6 -12 6 -4 25 0 6 4 6 12Z -4 0', '#fffabe')
  }
  c.restore()
}

export function ordnance(c: Ctx, s: State, color: (id: string) => string) {
  for (const t of s.tanks)
    if (t.hp && t.charge) {
      c.setLineDash([10, 8])
      line(c, t, beamEnd(s, t), 3, color(t.id))
      c.setLineDash([])
      circle(c, t, t.radius + t.charge, color(t.id))
    }
  for (const beam of s.beams) {
    line(c, beam.a, beam.b, 22, color(beam.owner) + '66')
    line(c, beam.a, beam.b, 10, color(beam.owner))
    line(c, beam.a, beam.b, 4, '#fff')
  }
  for (const b of s.bullets) {
    const tint = color(b.owner)
    if (b.weapon === 'mine') {
      if (b.age >= ARM) {
        disk(c, b.x, b.y, 66, tint + '1c')
        c.setLineDash([7, 6])
        circle(c, b, 66, tint + 'aa')
        c.setLineDash([])
      }
      disk(c, b.x, b.y, 11, tint)
      disk(c, b.x, b.y, 7, '#160828')
      disk(c, b.x, b.y, 4, tint)
      continue
    }
    const n = b.weapon === 'rail' ? 100 : b.weapon === 'seeker' ? 56 : 34
    const p = offset(b, b.v, -Math.min(n, b.age * 6))
    const g = c.createLinearGradient(p.x, p.y, b.x, b.y)
    g.addColorStop(0, tint + '00')
    g.addColorStop(1, tint)
    c.beginPath()
    c.moveTo(p.x, p.y)
    c.lineTo(b.x, b.y)
    c.strokeStyle = g
    c.lineWidth = 7
    c.stroke()
    halo(c, b, 19, tint)
    disk(c, b.x, b.y, 6, tint)
    disk(c, b.x, b.y, 3, '#fff')
    if (b.weapon === 'seeker') line(c, b, offset(b, b.v, -12), 6, '#fff')
  }
}

export function sparks(c: Ctx, s: State, color: (id: string) => string, age: number, reduce: boolean) {
  let budget = reduce ? 8 : 96
  for (let j = s.impacts.length - 1; j >= 0 && budget; j--) {
    const e = s.impacts[j]
    const life = (s.tick + age - e.tick) / (e.killed ? 43 : 19)
    if (life >= 1) continue
    const rand = random(s.seed ^ Math.imul(j + 1, 31337))
    const tint = color(e.victim)
    c.save()
    c.globalAlpha = 1 - life
    if (!reduce) {
      const r = e.killed ? 80 : 37
      halo(c, e, r, '#ff6821')
      disk(c, e.x, e.y, r * 0.45 * (1 - life), '#fff5ab')
      circle(c, e, 8 + life * r, tint, 4)
    }
    for (let i = 0; i < (e.killed ? 46 : 15) && budget; i++, budget--) {
      const v = direction(rand() * tau)
      const p = offset(e, v, (rand() * 0.8 + 0.2) * Math.sqrt(life) * (e.killed ? 110 : 50))
      line(c, p, offset(p, v, rand() * 13), rand() * 5 + 1, i % 3 ? tint : '#ffdb4d')
    }
    c.restore()
  }
}
