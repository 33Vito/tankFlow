import type { Overlay } from '../brains/api.ts'
import { CELL, center } from '../engine/maze.ts'
import { distance } from '../engine/geometry.ts'

export function overlay(c: CanvasRenderingContext2D, o: Overlay, color: string) {
  c.save()
  c.lineWidth = 1.7
  c.strokeStyle = c.fillStyle = color
  c.lineCap = c.lineJoin = 'round'
  if (o.type === 'heat') {
    for (const { id, value } of o.cells) {
      const { x, y } = center(id)
      c.globalAlpha = Math.min(0.36, Math.max(0.06, value * 0.19))
      c.fillRect(x - 39, y - 39, CELL - 2, CELL - 2)
      c.globalAlpha *= 1.4
      c.lineWidth = 1
      c.strokeRect(x - 38, y - 38, CELL - 4, CELL - 4)
    }
  } else if (o.type === 'target') {
    c.translate(o.at.x, o.at.y)
    for (let i = 0; i < 4; i++) {
      c.beginPath()
      c.moveTo(-22, -14)
      c.lineTo(-22, -22)
      c.lineTo(-14, -22)
      c.stroke()
      c.rotate(Math.PI / 2)
    }
  } else if (o.type === 'circle') {
    c.beginPath()
    c.arc(o.at.x, o.at.y, o.radius, 0, 2 * Math.PI)
    c.globalAlpha = 0.07
    c.fill()
    c.globalAlpha = 0.7
    c.setLineDash([6, 5])
    c.stroke()
  } else {
    c.globalAlpha = o.faint ? 0.32 : 0.94
    c.lineWidth = o.faint ? 1.35 : 2.1
    if (o.type === 'path') c.setLineDash([6, 6])
    else if (o.faint) c.setLineDash([4, 4])
    c.beginPath()
    for (const p of o.points) c.lineTo(p.x, p.y)
    c.stroke()
    if (!o.faint)
      o.points.slice(1).forEach((p, i) => {
        if (distance(p, o.points[i]) < 20) return
        c.beginPath()
        c.arc(p.x, p.y, 4, 0, 2 * Math.PI)
        c.fill()
        c.fillStyle = '#17232d'
        c.beginPath()
        c.arc(p.x, p.y, 1.9, 0, 2 * Math.PI)
        c.fill()
        c.fillStyle = color
      })
  }
  c.restore()
}
