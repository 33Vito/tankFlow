import { builtins } from '../brains/registry.ts'
import { roundRobin } from '../engine/tournament.ts'

self.onmessage = ({ data }) => {
  for (const result of roundRobin(builtins, data.seed, data.count)) self.postMessage(result)
}
