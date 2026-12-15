import { center } from './maze.ts'
import { random } from './rng.ts'
import type { State } from './physics.ts'
import { distance } from './geometry.ts'

export const formats = { brawl: 'Brawl', crown: 'King of the hill', collapse: 'Battle royale' }
export const maps = { circuit: 'Neon Circuit', forge: 'Solar Forge', rift: 'Warp District' }
export const drops = { turbo: 'Overdrive', shield: 'Shield', meteor: 'Meteor shower' }
export type Drop = { kind: keyof typeof drops; tick: number }
export interface Arena {
  format: keyof typeof formats
  map: keyof typeof maps
  drops: Drop[]
  // Two adjacent slots per side in a Team Ecology match.
  sides?: [string, string]
}

export const hub = { x: 480, y: 280 }
export const ring = (tick: number) => Math.max(45, 565 - tick * 0.32)
export const terrain = {
  circuit: { pads: [16, 67, 50, 33], pools: [28, 55], gates: [] },
  forge: { pads: [37, 46], pools: [16, 19, 64, 67, 41, 42], gates: [] },
  rift: { pads: [19, 64], pools: [27, 56], gates: [25, 58, 9, 74] },
}
export function tiles(map: Arena['map']) {
  const t = terrain[map]
  return { pads: t.pads.map(center), pools: t.pools.map(center), gates: t.gates.map(center) }
}
export const poolActive = (tick: number) => tick % 240 >= 105
export function automaticDrop(seed: number, tick: number): Drop {
  const rand = random(seed ^ tick)
  const kind = (['turbo', 'shield', 'meteor'] as const)[Math.floor(rand() * 3)]
  return { kind, tick }
}

export function activate(s: State, drop: Drop) {
  const rand = random(s.seed ^ drop.tick)
  const live = s.tanks.filter((t) => t.hp)
  const recipient = live[Math.floor(rand() * live.length)]
  if (!recipient) return
  if (drop.kind === 'meteor') {
    for (let i = 0; i < 5; i++) {
      const { x, y } = live[Math.floor(rand() * live.length)]
      s.meteors.push({ x: x + rand() * 120 - 60, y: y + rand() * 120 - 60, tick: s.tick + 58 + i * 18 })
    }
  } else if (drop.kind === 'shield') recipient.shield = 180
  else recipient.boost = 240
  s.lastDrop = { ...drop, recipient: drop.kind === 'meteor' ? '' : recipient.id }
}

export function travel(s: State) {
  const { gates, pads } = s.tiles
  for (const t of s.tanks) {
    if (!t.hp) continue
    if (t.shield) t.shield--
    if (t.boost) t.boost--
    if (pads.some((p) => distance(p, t) < 29)) t.boost = Math.max(95, t.boost)
    if (t.warp) t.warp--
    else {
      const i = gates.findIndex((p) => distance(p, t) < 26)
      if (i !== -1) {
        Object.assign(t, gates[i ^ 1])
        t.warp = 125
      }
    }
  }
}
