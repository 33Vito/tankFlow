import { builtins, custom } from '../brains/registry.ts'
import { compile } from '../brains/user.ts'
import { evolve, type Job } from '../ecology/index.ts'

export function runGeneration({ job, source }: { job: Job; source: string }) {
  const brains = source ? [...builtins, { ...custom, think: compile(source) }] : builtins
  return evolve(job, brains)
}
