import type { Species } from './population.ts'
import { TRIAL } from './population.ts'
import type { Duel } from './payoff.ts'

export interface Moment {
  generation: number
  type:
    | 'extinction'
    | 'invasion'
    | 'success'
    | 'failure'
    | 'dominance'
    | 'cycle'
    | 'ess'
    | 'upset'
    | 'shock'
    | 'draft'
    | 'start'
  message: string
}

const leader = (pop: Species[]) => pop.reduce((a, b) => (a.share >= b.share ? a : b))
const K = 5

export function detect(
  history: Species[][],
  entrants: Species[],
  after: Species[],
  generation: number,
  upset?: Duel,
) {
  const events: Moment[] = []
  function add(type: Moment['type'], message: string) {
    events.push({ generation, type, message })
  }
  if (upset && upset.upset > 0)
    add('upset', upset.headline + ' · ' + (upset.upset * 100).toFixed(1) + ' pp gap')
  for (const s of entrants) {
    const survived = after.some((t) => t.id === s.id)
    if (s.born === generation) add('invasion', s.name + ' enters at 3.5%')
    if (s.born && (generation - s.born === TRIAL || (!survived && generation - s.born < TRIAL)))
      add(
        survived ? 'success' : 'failure',
        s.name + (survived ? ' grew beyond its entry share' : ' failed to establish'),
      )
    if (!survived) add('extinction', s.name + ' left the population')
  }
  const last = history.at(-1)!
  const top = leader(after)
  if (top.id !== leader(last).id || generation === 1)
    add('dominance', top.name + ' takes the lead at ' + (top.share * 100).toFixed(1) + '%')
  // Require two full rotations of three distinct leaders, suppress duplicate alerts between changes.
  const order = [...history, after].map((p) => leader(p).id)
  const changes = order.filter((id, i) => id !== order[i - 1]).slice(-7)
  if (
    order.at(-1) !== order.at(-2) &&
    changes.length === 7 &&
    new Set(changes).size === 3 &&
    changes.slice(3).every((id, i) => id === changes[i])
  )
    add('cycle', 'Two rotations of the lead · ' + changes.slice(0, 3).join(' → '))
  // A failed challenge after five consecutive generations above the threshold.
  if (
    events.some((e) => e.type === 'failure') &&
    history.length >= K &&
    [...history.slice(-K), after].every((p) => p.some((s) => s.id === top.id && s.share > 0.8))
  )
    add('ess', top.name + ' held over 80% through an invasion · possible ESS')
  return events
}
