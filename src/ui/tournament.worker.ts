import { builtins, custom } from '../brains/registry.ts'
import { compile } from '../brains/user.ts'
import { roundRobin } from '../engine/tournament.ts'
import { evolve } from '../ecology/index.ts'

self.onmessage = ({ data }) => {
  if (data.job) {
    try {
      const brains = data.source ? [...builtins, { ...custom, think: compile(data.source) }] : builtins
      self.postMessage(evolve(data.job, brains))
    } catch (error) {
      self.postMessage({ error: String(error) })
    }
    return
  }
  for (const result of roundRobin(builtins, data.seed, data.count)) self.postMessage(result)
}
