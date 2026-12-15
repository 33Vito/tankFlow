import type { Brain } from '../brains/api.ts'
import { predictedHit, trace } from '../brains/helpers.ts'
import { distance } from '../engine/geometry.ts'

export interface Genome {
  aggression: number
  ricochet: number
  caution: number
  discipline: number
}
export interface Species {
  id: string
  base: string
  name: string
  color: string
  share: number
  born: number
  genome: Genome
}

export function founders(brains: Brain[]): Species[] {
  return brains.map(({ id, name, color }) => ({
    id,
    base: id,
    name,
    color,
    born: 0,
    share: 1 / brains.length,
    genome: { aggression: 1, ricochet: 0, caution: 0, discipline: 0 },
  }))
}

export function sample(pop: Species[], rand: () => number) {
  let x = rand()
  for (const s of pop) if ((x -= s.share) <= 0) return s
  return pop[pop.length - 1]
}

export const ENTRY = 0.035
export const TRIAL = 5
export const FLOOR = 0.005

export function introduce(pop: Species[], generation: number, rand: () => number) {
  if (generation % 7 || pop.length >= 8) return pop
  const parent = sample(pop, rand)
  const id = parent.base[0] + '-' + generation
  const genome = { ...parent.genome }
  const drift = () => (rand() - 0.5) * 0.6
  genome.aggression = Math.min(1.5, Math.max(0.45, genome.aggression + drift()))
  genome.ricochet = Math.floor(rand() * 4)
  genome.caution = Math.round(50 + rand() * 120)
  genome.discipline = Math.round(rand() * 8)
  const colors = ['#ff884d', '#53ecb6', '#f2df62', '#f680ff', '#88aeff', '#edb48c', '#82e6ee']
  const color = colors.find((c) => pop.every((s) => s.color !== c)) ?? '#ffffff'
  const mutant = {
    ...parent,
    genome,
    id,
    name: parent.name.replace(/ [a-z]-\d+$/, '') + ' ' + id,
    color,
    born: generation,
    share: ENTRY,
  }
  return [...pop.map((s) => ({ ...s, share: s.share * (1 - ENTRY) })), mutant]
}

// Express inherited traits on the base policy's action. Zero traits leave founders unchanged.
export function individual(s: Species, base: Brain, mirror = false): Brain {
  const g = s.genome
  return {
    ...base,
    id: s.id + (mirror ? '-mirror' : ''),
    think(o, memory) {
      const decision = base.think(o, memory)
      if (!s.born) return decision
      const action = { ...decision.action }
      action.throttle *= g.aggression
      if (distance(o.self, o.enemies[0]) < g.caution) action.throttle = -Math.abs(action.throttle)
      if (g.ricochet && !action.fire) {
        const hit = predictedHit(o, trace(o, o.self.heading, g.ricochet))
        action.fire = !!hit?.bounces && hit.target !== o.self
      }
      if (o.tick - Number(memory.lastFire ?? -Infinity) < 108 + g.discipline * 6) action.fire = false
      if (action.fire && !o.self.cooldown && o.self.ammo) memory.lastFire = o.tick
      return { ...decision, action }
    },
  }
}

const dot = (a: number[], b: number[]) => a.reduce((sum, x, i) => sum + x * b[i], 0)
export function replicator(shares: number[], matrix: number[][], mutation = 0) {
  const fitness = matrix.map((row) => dot(row, shares))
  const mean = dot(shares, fitness)
  const next = shares.map((x, i) => {
    const selected = mean ? (x * fitness[i]) / mean : x
    return (1 - mutation) * selected + mutation / shares.length
  })
  return { fitness, mean, next }
}

export function survivors(pop: Species[], generation: number) {
  const keep = pop.filter(
    (s) => s.share >= FLOOR && !(s.born && generation - s.born === TRIAL && s.share <= ENTRY),
  )
  const total = keep.reduce((sum, s) => sum + s.share, 0)
  return keep.map((s) => ({ ...s, share: s.share / total }))
}

export function growth(before: Species[], after: Species[]) {
  const delta = (s: Species) => (after.find((a) => a.id === s.id)?.share ?? 0) - s.share
  return before.reduce((a, b) => (delta(a) >= delta(b) ? a : b))
}

// Multiclass Brier score with the remaining probability spread across the other entries.
export function brier(n: number, confidence: number, correct: boolean) {
  const other = (1 - confidence) / (n - 1)
  return correct
    ? (1 - confidence) ** 2 + (n - 1) * other ** 2
    : confidence ** 2 + (1 - other) ** 2 + (n - 2) * other ** 2
}
