import type { Brain, Overlay } from './api.ts'
import { hunt, predictedHit, steer, trace } from './helpers.ts'

export const banker: Brain = {
  id: 'banker',
  name: 'Rebound',
  color: '#ffdb32',
  algorithm: 'Ricochet search',
  description:
    'Rebound searches for shots through up to three reflections. Rebound only fires when the current heading predicts a bank hit. Great around corners, vulnerable to moving targets.',
  think(o, memory) {
    const now = trace(o, o.self.heading, 3)
    const hit = predictedHit(o, now)
    const ready = hit && hit.target !== o.self && hit.bounces > 0
    let best = Infinity,
      aim = o.self.heading,
      bounces = 0,
      chosen = now
    const overlays: Overlay[] = []
    const base = Number(memory.aim ?? o.self.heading)
    const samples = o.duel ? 24 : 96
    for (let i = 0; i < samples; i++) {
      const angle = base + (i * 2 * Math.PI) / samples
      const points = trace(o, angle, 3)
      const candidate = predictedHit(o, points)
      if (i === 6 || i === 87) overlays.push({ type: 'ray', points, faint: true })
      if (!candidate || candidate.target === o.self || !candidate.bounces) continue
      const score = 1 - Math.cos(angle - o.self.heading) + candidate.bounces * 0.35
      if (score < best) {
        best = score
        aim = angle
        bounces = candidate.bounces
        chosen = points
      }
    }
    memory.aim = aim % (2 * Math.PI)
    overlays.push({ type: 'ray', points: ready ? now : chosen })
    if (ready) overlays.push({ type: 'target', at: hit.target })
    return steer(
      o,
      bounces ? aim : hunt(o).aim,
      bounces ? 0 : 0.74,
      ready
        ? 'Bank locked on ' + hit.target.id
        : bounces
          ? 'Lining up bank ×' + bounces
          : 'Scanning ' + samples + ' angles',
      overlays,
      !!ready,
    )
  },
}
