import { builtins } from '../brains/registry.ts'
import type { Brain } from '../brains/api.ts'
import { random } from '../engine/rng.ts'
import type { Rules } from '../engine/physics.ts'
import { draft, distribute, DRAFT_INTERVAL } from './alliances.ts'
import { detect } from './events.ts'
import { estimate } from './payoff.ts'
import { introduce, replicator, survivors } from './population.ts'
import type { Species } from './population.ts'

export const defaults: Rules = { ammo: 2, life: 240, openness: 65, timer: 10, selfHit: true }
export const levers = {
  ammo: ['Ammo capacity', 1, 4],
  life: ['Bullet lifetime (ticks)', 45, 360],
  openness: ['Maze openness (%)', 0, 100],
  timer: ['Match limit (seconds)', 5, 18],
  selfHit: ['Reflected self-hits', 0, 1],
} as const
export type Shock = { key: keyof Rules; value: number; generation: number }
export function parseShocks(value: string): Shock[] {
  return value
    .split(',')
    .flatMap((item) => {
      const parts = /^(ammo|life|openness|timer|selfHit):(\d+)@(\d+)$/.exec(item)
      if (!parts) return []
      const key = parts[1] as keyof Rules
      const [, min, max] = levers[key]
      const n = Number(parts[2]),
        generation = Number(parts[3])
      return n >= min && n <= max && generation >= 1 && generation <= 500
        ? [{ key, value: n, generation }]
        : []
    })
    .sort((a, b) => a.generation - b.generation)
}

export function rulesAt(shocks: Shock[], generation: number) {
  const rules = { ...defaults }
  for (const s of shocks)
    if (s.generation <= generation) {
      if (s.key === 'selfHit') rules.selfHit = !!s.value
      else rules[s.key] = s.value
    }
  return rules
}

export interface Job {
  seed: number
  generation: number
  history: Species[][]
  shocks: Shock[]
  upsetRecord?: number
  teams?: boolean
}

export function evolve(
  { seed, generation, history, shocks, teams, upsetRecord = 0 }: Job,
  brains: Brain[] = builtins,
) {
  const rand = random(seed ^ Math.imul(generation, 0x9e3779b9))
  const entrants = teams ? history.at(-1)! : introduce(history.at(-1)!, generation, rand)
  const alliances = teams ? draft(history, generation, seed) : undefined
  const competitors = alliances ?? entrants
  const rules = rulesAt(shocks, generation)
  const results = estimate(competitors, brains, rules, rand)
  const { fitness, mean, next } = replicator(
    competitors.map((s) => s.share),
    results.matrix,
    alliances ? 0 : 0.025,
  )
  const population = alliances
    ? distribute(entrants, alliances, next, 0.025)
    : survivors(
        entrants.map((s, i) => ({ ...s, share: next[i] })),
        generation,
      )
  const events = detect(
    history,
    entrants,
    population,
    generation,
    results.upset.upset > upsetRecord ? results.upset : undefined,
  )
  if (alliances && (generation - 1) % DRAFT_INTERVAL === 0) {
    events.push({
      generation,
      type: 'draft',
      message: alliances.map((a) => a.name + ' · ' + a.members.map((s) => s.name).join(' + ')).join(' / '),
    })
  }
  for (const s of shocks)
    if (s.generation === generation)
      events.push({ generation, type: 'shock', message: levers[s.key][0] + ' → ' + rules[s.key] })
  return { generation, alliances, entrants, population, fitness, mean, events, ...results }
}
export type Generation = ReturnType<typeof evolve>
