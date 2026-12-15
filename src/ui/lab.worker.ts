import { compile } from '../brains/user.ts'
import type { Brain } from '../brains/api.ts'

let think: Brain['think']
const memory = {}
self.onmessage = ({ data }) => {
  if (typeof data === 'string') {
    try {
      think = compile(data)
      self.postMessage({ ready: true })
    } catch (e) {
      self.postMessage({ error: String(e) })
    }
  } else self.postMessage({ decision: think(data, memory) })
}
