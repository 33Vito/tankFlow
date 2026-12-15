import { random } from '../engine/rng.ts'
import type { Species } from './population.ts'

export interface Alliance {
  id: string
  name: string
  color: string
  share: number
  members: Species[]
}

const clubs = [
  { id: 'nova', name: 'Nova', color: '#28eaff' },
  { id: 'pulse', name: 'Pulse', color: '#ff609e' },
  { id: 'echo', name: 'Echo', color: '#c3ff54' },
]
export const DRAFT_INTERVAL = 5

// Reconstruct the draft from its opening snapshot, even with a rolling history.
// A separate stream breaks share ties without changing the match seeds.
export function draft(history: Species[][], generation: number, seed: number): Alliance[] {
  const age = (generation - 1) % DRAFT_INTERVAL
  const rand = random(seed ^ Math.imul(generation - age, 0x85ebca6b))
  const current = history.at(-1)!
  const opening = history.at(-1 - age)
  if (!opening) throw Error('Team Ecology needs the population at the start of this draft')
  if (current.length !== 6) throw Error('Team Ecology needs six species')
  const ranked = opening
    .map((s, i) => ({ share: s.share, tie: rand(), species: current[i] }))
    .sort((a, b) => b.share - a.share || a.tie - b.tie)
  return clubs.map((club, i) => {
    const members = [ranked[i].species, ranked[5 - i].species]
    return { ...club, members, share: members[0].share + members[1].share }
  })
}

// Apply the team's selection multiplier to both members, then mix uniformly
// across founders. Each pair thus receives exactly one third of the influx.
export function distribute(pop: Species[], alliances: Alliance[], selected: number[], mutation: number) {
  return pop.map((s) => {
    const i = alliances.findIndex((a) => a.members.includes(s))
    const share = selected[i] * (s.share / alliances[i].share)
    return { ...s, share: (1 - mutation) * share + mutation / pop.length }
  })
}

export function teamShare(a: Alliance, pop: Species[]) {
  return a.members.reduce((sum, member) => sum + pop.find((s) => s.id === member.id)!.share, 0)
}
