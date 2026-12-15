import { builtins } from '../brains/registry.ts'
import { roundRobin } from '../engine/tournament.ts'
import { runGeneration } from './generation.ts'

self.onmessage = ({ data }) => {
  if (data.job) {
    try {
      self.postMessage(runGeneration(data))
    } catch (error) {
      self.postMessage({ error: String(error) })
    }
    return
  }
  for (const result of roundRobin(builtins, data.seed, data.count)) self.postMessage(result)
}
