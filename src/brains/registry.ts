import { prism } from './prism.ts'
import { idle } from './api.ts'
import type { Brain } from './api.ts'
import { cartographer } from './cartographer.ts'
import { banker } from './banker.ts'
import { coward } from './coward.ts'
import { flocker } from './flocker.ts'
import { gambler } from './gambler.ts'

export const builtins = [cartographer, banker, coward, flocker, gambler, prism]
export const custom: Brain = {
  id: 'custom',
  name: 'My Brain',
  color: '#5f9cff',
  algorithm: 'JavaScript',
  description: 'A local strategy from the Lab.',
  think: () => idle('Waiting for Lab'),
}
export const registry = [...builtins, custom]
export const brain = (id: string) => registry.find((b) => b.id === id)!
