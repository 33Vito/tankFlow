import { isWall } from '../engine/arena';
import type { ArenaMap, Frame, TankView, Thought } from '../engine/types';

export interface RenderOptions {
  paths: boolean;
  aim: boolean;
  forces: boolean;
  ghosts: boolean;
  /** Speech bubbles with each tank's intent: only for the focused tank, or for all. */
  bubbles: 'focus' | 'all' | 'none';
}

export interface RenderMeta {
  name: string;
  color: string;
}

const BULLET_TRAIL = 3;

/**
 * Canvas renderer for a recorded Frame. Stateless with respect to the
 * simulation: it can draw any frame in any order (scrubbing, slow-mo).
 */
export class ArenaRenderer {
  private ctx: CanvasRenderingContext2D;
  private ts = 36; // CSS pixels per tile (fractional)
  private dpr = 1;
  private mapLayer: HTMLCanvasElement | null = null;
  private mapKey = '';

  constructor(private canvas: HTMLCanvasElement) {
    this.ctx = canvas.getContext('2d')!;
  }

  /**
   * Fit the canvas backing store to its CSS box at the device pixel ratio, so
   * drawing stays crisp on phones (DPR 2-3.5) and after fold/unfold resizes.
   * The tile size is fractional: the arena always fills the available width.
   * Returns tile size in CSS px.
   */
  fit(map: ArenaMap): number {
    const w = this.canvas.clientWidth || 864;
    const dpr = window.devicePixelRatio || 1;
    this.dpr = dpr;
    this.ts = w / map.cols;
    const bw = Math.round(w * dpr);
    const bh = Math.round(this.ts * map.rows * dpr);
    if (this.canvas.width !== bw || this.canvas.height !== bh) {
      this.canvas.width = bw;
      this.canvas.height = bh;
    }
    // Scale so 1 unit = 1 CSS px, exactly covering the backing store.
    this.ctx.setTransform(bw / w, 0, 0, bh / (this.ts * map.rows), 0, 0);
    return this.ts;
  }

  /** Current tile size in CSS px (after the last draw). */
  get tileSize(): number {
    return this.ts;
  }

  /** Convert a mouse/pointer/touch-tap event into world coordinates. */
  toWorld(ev: { clientX: number; clientY: number }, map: ArenaMap): { x: number; y: number } {
    const r = this.canvas.getBoundingClientRect();
    return { x: ((ev.clientX - r.left) / r.width) * map.cols, y: ((ev.clientY - r.top) / r.height) * map.rows };
  }

  draw(map: ArenaMap, frames: Frame[], index: number, meta: RenderMeta[], opts: RenderOptions, focus: number | null) {
    const ctx = this.ctx;
    const ts = this.fit(map);
    const frame = frames[index];
    ctx.drawImage(this.mapImage(map), 0, 0, map.cols * ts, map.rows * ts);

    this.drawZone(map, frame);
    // Repair kits.
    for (const p of frame.pickups) {
      const pulse = 0.8 + 0.2 * Math.sin(frame.tick / 6);
      ctx.save();
      ctx.translate(p.x * ts, p.y * ts);
      ctx.fillStyle = '#052e16';
      ctx.strokeStyle = '#4ade80';
      ctx.lineWidth = 2;
      roundRect(ctx, -0.3 * ts * pulse, -0.3 * ts * pulse, 0.6 * ts * pulse, 0.6 * ts * pulse, 5);
      ctx.fill();
      ctx.stroke();
      ctx.fillStyle = '#4ade80';
      ctx.fillRect(-0.18 * ts, -0.05 * ts, 0.36 * ts, 0.1 * ts);
      ctx.fillRect(-0.05 * ts, -0.18 * ts, 0.1 * ts, 0.36 * ts);
      ctx.restore();
    }

    // Thought overlays go under the tanks.
    frame.tanks.forEach((t, i) => {
      const th = frame.thoughts[i];
      if (!t.alive || !th) return;
      const dimmed = focus !== null && focus !== i;
      ctx.globalAlpha = dimmed ? 0.18 : 1;
      this.drawThought(t, th, meta[i].color, opts, frame, focus === i);
      ctx.globalAlpha = 1;
    });

    // Shells.
    for (const b of frame.bullets) {
      const c = meta[b.owner]?.color ?? '#fff';
      ctx.strokeStyle = c;
      ctx.globalAlpha = 0.5;
      ctx.lineWidth = 2;
      ctx.beginPath();
      ctx.moveTo(b.x * ts, b.y * ts);
      ctx.lineTo((b.x - b.vx * BULLET_TRAIL) * ts, (b.y - b.vy * BULLET_TRAIL) * ts);
      ctx.stroke();
      ctx.globalAlpha = 1;
      ctx.fillStyle = '#fff';
      ctx.shadowColor = c;
      ctx.shadowBlur = 8;
      ctx.beginPath();
      ctx.arc(b.x * ts, b.y * ts, 0.09 * ts, 0, Math.PI * 2);
      ctx.fill();
      ctx.shadowBlur = 0;
    }

    // Tanks.
    frame.tanks.forEach((t, i) => this.drawTank(t, meta[i], frame.thoughts[i], focus === i));
    this.drawEffects(frames, index);

    // Speech bubbles on top.
    frame.tanks.forEach((t, i) => {
      const th = frame.thoughts[i];
      if (!t.alive || !th) return;
      if (opts.bubbles === 'all' || (opts.bubbles === 'focus' && focus === i)) this.drawBubble(t, th.intent, meta[i].color, map);
    });
  }

  private mapImage(map: ArenaMap): HTMLCanvasElement {
    const key = `${this.ts}:${this.dpr}:${map.walls.join('')}`;
    if (this.mapLayer && key === this.mapKey) return this.mapLayer;
    // Rendered at device resolution, drawn back in CSS px (see fit()).
    const c = this.mapLayer ?? document.createElement('canvas');
    const ts = this.ts;
    const W = map.cols * ts;
    const H = map.rows * ts;
    c.width = Math.round(W * this.dpr);
    c.height = Math.round(H * this.dpr);
    const g = c.getContext('2d')!;
    g.setTransform(c.width / W, 0, 0, c.height / H, 0, 0);
    g.fillStyle = '#0a1020';
    g.fillRect(0, 0, W, H);
    for (let r = 0; r < map.rows; r++) {
      for (let col = 0; col < map.cols; col++) {
        if ((r + col) % 2 === 0) {
          g.fillStyle = '#0c1326';
          g.fillRect(col * ts, r * ts, ts, ts);
        }
      }
    }
    g.strokeStyle = '#ffffff08';
    g.lineWidth = 1;
    for (let col = 0; col <= map.cols; col++) {
      g.beginPath();
      g.moveTo(col * ts + 0.5, 0);
      g.lineTo(col * ts + 0.5, H);
      g.stroke();
    }
    for (let r = 0; r <= map.rows; r++) {
      g.beginPath();
      g.moveTo(0, r * ts + 0.5);
      g.lineTo(W, r * ts + 0.5);
      g.stroke();
    }
    for (let r = 0; r < map.rows; r++) {
      for (let col = 0; col < map.cols; col++) {
        if (!isWall(map, col, r)) continue;
        g.fillStyle = '#1b2640';
        g.fillRect(col * ts, r * ts, ts, ts);
        g.fillStyle = '#2a3a5e';
        if (!isWall(map, col, r - 1)) g.fillRect(col * ts, r * ts, ts, 3);
        if (!isWall(map, col - 1, r)) g.fillRect(col * ts, r * ts, 2, ts);
        g.fillStyle = '#0f172a';
        if (!isWall(map, col, r + 1)) g.fillRect(col * ts, (r + 1) * ts - 3, ts, 3);
      }
    }
    this.mapLayer = c;
    this.mapKey = key;
    return c;
  }

  private drawZone(map: ArenaMap, frame: Frame) {
    const z = frame.zone;
    if (!z.shrinking) return;
    const ctx = this.ctx;
    const ts = this.ts;
    ctx.save();
    ctx.beginPath();
    ctx.rect(0, 0, map.cols * ts, map.rows * ts);
    ctx.arc(z.cx * ts, z.cy * ts, z.radius * ts, 0, Math.PI * 2, true);
    ctx.fillStyle = 'rgba(239, 68, 68, 0.16)';
    ctx.fill('evenodd');
    ctx.beginPath();
    ctx.arc(z.cx * ts, z.cy * ts, z.radius * ts, 0, Math.PI * 2);
    ctx.strokeStyle = '#f87171';
    ctx.setLineDash([8, 6]);
    ctx.lineDashOffset = -frame.tick / 2;
    ctx.lineWidth = 2;
    ctx.stroke();
    ctx.restore();
  }

  private drawThought(t: TankView, th: Thought, color: string, opts: RenderOptions, frame: Frame, focused: boolean) {
    const ctx = this.ctx;
    const ts = this.ts;
    if (opts.paths && th.path && th.path.length > 1) {
      ctx.save();
      ctx.strokeStyle = color;
      ctx.globalAlpha *= 0.75;
      ctx.lineWidth = 2;
      ctx.setLineDash([6, 5]);
      ctx.lineDashOffset = -frame.tick;
      ctx.beginPath();
      ctx.moveTo(t.x * ts, t.y * ts);
      for (const p of th.path.slice(1)) ctx.lineTo(p.x * ts, p.y * ts);
      ctx.stroke();
      ctx.setLineDash([]);
      ctx.fillStyle = color;
      for (const p of th.path.slice(1)) {
        ctx.beginPath();
        ctx.arc(p.x * ts, p.y * ts, 3, 0, Math.PI * 2);
        ctx.fill();
      }
      ctx.restore();
    }
    if (opts.aim) {
      const target = th.targetId !== undefined ? frame.tanks[th.targetId] : null;
      if (th.aimPoint) {
        ctx.save();
        ctx.strokeStyle = color;
        ctx.globalAlpha *= 0.5;
        ctx.lineWidth = 1;
        ctx.beginPath();
        ctx.moveTo(t.x * ts, t.y * ts);
        ctx.lineTo(th.aimPoint.x * ts, th.aimPoint.y * ts);
        ctx.stroke();
        ctx.globalAlpha /= 0.5;
        crosshair(ctx, th.aimPoint.x * ts, th.aimPoint.y * ts, 0.3 * ts, color);
        ctx.restore();
      } else if (target && target.alive) {
        ctx.save();
        ctx.strokeStyle = color;
        ctx.globalAlpha *= 0.25;
        ctx.setLineDash([2, 6]);
        ctx.beginPath();
        ctx.moveTo(t.x * ts, t.y * ts);
        ctx.lineTo(target.x * ts, target.y * ts);
        ctx.stroke();
        ctx.restore();
      }
    }
    if (opts.forces && th.vectors) {
      for (const v of th.vectors) {
        const l = Math.hypot(v.dx, v.dy);
        if (l < 0.03) continue;
        const k = Math.min(2.4, l) / l;
        const res = v.label === 'resultant';
        arrow(ctx, t.x * ts, t.y * ts, (t.x + v.dx * k * 1.1) * ts, (t.y + v.dy * k * 1.1) * ts, v.color ?? color, res ? 3 : 2);
        if (focused) {
          ctx.fillStyle = v.color ?? color;
          ctx.font = '11px system-ui';
          ctx.textAlign = 'left';
          ctx.fillText(v.label, (t.x + v.dx * k * 1.15) * ts + 4, (t.y + v.dy * k * 1.15) * ts);
        }
      }
    }
    if (opts.ghosts && th.ghosts) {
      for (const g of th.ghosts) {
        ctx.save();
        ctx.strokeStyle = g.color ?? color;
        ctx.setLineDash([3, 3]);
        ctx.lineWidth = 1.5;
        ctx.beginPath();
        ctx.arc(g.x * ts, g.y * ts, 0.36 * ts, 0, Math.PI * 2);
        ctx.stroke();
        ctx.setLineDash([]);
        ctx.fillStyle = g.color ?? color;
        ctx.font = '10px system-ui';
        ctx.textAlign = 'center';
        ctx.fillText(g.label, g.x * ts, g.y * ts + 0.62 * ts);
        ctx.restore();
      }
    }
  }

  private drawTank(t: TankView, m: RenderMeta, th: Thought | null, focused: boolean) {
    const ctx = this.ctx;
    const ts = this.ts;
    ctx.save();
    ctx.translate(t.x * ts, t.y * ts);
    if (!t.alive) {
      ctx.rotate(t.heading);
      ctx.fillStyle = '#1f2937';
      ctx.strokeStyle = '#4b5563';
      roundRect(ctx, -0.4 * ts, -0.3 * ts, 0.8 * ts, 0.6 * ts, 4);
      ctx.fill();
      ctx.stroke();
      ctx.strokeStyle = m.color;
      ctx.globalAlpha = 0.6;
      ctx.lineWidth = 2;
      ctx.beginPath();
      ctx.moveTo(-0.2 * ts, -0.2 * ts);
      ctx.lineTo(0.2 * ts, 0.2 * ts);
      ctx.moveTo(0.2 * ts, -0.2 * ts);
      ctx.lineTo(-0.2 * ts, 0.2 * ts);
      ctx.stroke();
      ctx.restore();
      return;
    }
    if (focused) {
      ctx.strokeStyle = m.color;
      ctx.globalAlpha = 0.5;
      ctx.lineWidth = 2;
      ctx.beginPath();
      ctx.arc(0, 0, 0.62 * ts, 0, Math.PI * 2);
      ctx.stroke();
      ctx.globalAlpha = 1;
    }
    ctx.save();
    ctx.rotate(t.heading);
    ctx.fillStyle = '#0b0f19';
    roundRect(ctx, -0.44 * ts, -0.36 * ts, 0.88 * ts, 0.16 * ts, 3);
    ctx.fill();
    roundRect(ctx, -0.44 * ts, 0.2 * ts, 0.88 * ts, 0.16 * ts, 3);
    ctx.fill();
    ctx.fillStyle = m.color;
    ctx.shadowColor = m.color;
    ctx.shadowBlur = 10;
    roundRect(ctx, -0.36 * ts, -0.26 * ts, 0.72 * ts, 0.52 * ts, 5);
    ctx.fill();
    ctx.shadowBlur = 0;
    ctx.fillStyle = '#00000040';
    ctx.fillRect(0.18 * ts, -0.2 * ts, 0.1 * ts, 0.4 * ts);
    ctx.restore();
    ctx.rotate(t.turret);
    ctx.fillStyle = '#e2e8f0';
    ctx.fillRect(0, -0.05 * ts, 0.56 * ts, 0.1 * ts);
    ctx.fillStyle = shade(m.color);
    ctx.beginPath();
    ctx.arc(0, 0, 0.19 * ts, 0, Math.PI * 2);
    ctx.fill();
    ctx.strokeStyle = '#e2e8f0';
    ctx.lineWidth = 1.5;
    ctx.stroke();
    ctx.restore();

    // HP bar + name tag.
    const x = t.x * ts;
    const y = t.y * ts - 0.62 * ts;
    const w = 0.9 * ts;
    ctx.fillStyle = '#00000099';
    ctx.fillRect(x - w / 2, y, w, 4);
    ctx.fillStyle = t.hp > 50 ? '#4ade80' : t.hp > 25 ? '#fbbf24' : '#f87171';
    ctx.fillRect(x - w / 2, y, (w * Math.max(0, t.hp)) / 100, 4);
    // Small arenas (folded phone): smaller tags, and only the focused tank shows its state, so tags don't collide.
    const small = ts < 24;
    const fs = small ? 10 : 11;
    ctx.font = `600 ${fs}px system-ui`;
    ctx.textAlign = 'center';
    const label = th?.state && (!small || focused) ? `${m.name} · ${th.state}` : m.name;
    ctx.fillStyle = '#000000aa';
    const tw = ctx.measureText(label).width + 8;
    ctx.fillRect(x - tw / 2, y - fs - 4, tw, fs + 2);
    ctx.fillStyle = m.color;
    ctx.fillText(label, x, y - 5);
    ctx.textAlign = 'left';
  }

  private drawEffects(frames: Frame[], index: number) {
    const ctx = this.ctx;
    const ts = this.ts;
    for (let i = Math.max(0, index - 30); i <= index; i++) {
      const age = index - i;
      for (const e of frames[i].events) {
        if (e.type === 'kill') {
          const t = frames[i].tanks[e.victim];
          const r = (0.3 + age * 0.06) * ts;
          ctx.save();
          ctx.globalAlpha = Math.max(0, 1 - age / 30);
          const grad = ctx.createRadialGradient(t.x * ts, t.y * ts, 0, t.x * ts, t.y * ts, r);
          grad.addColorStop(0, '#fff7ed');
          grad.addColorStop(0.4, '#fb923c');
          grad.addColorStop(1, '#ef444400');
          ctx.fillStyle = grad;
          ctx.beginPath();
          ctx.arc(t.x * ts, t.y * ts, r, 0, Math.PI * 2);
          ctx.fill();
          ctx.restore();
        } else if (e.type === 'hit' && age < 8) {
          const t = frames[i].tanks[e.victim];
          ctx.save();
          ctx.globalAlpha = 1 - age / 8;
          ctx.strokeStyle = '#fff';
          ctx.lineWidth = 3;
          ctx.beginPath();
          ctx.arc(t.x * ts, t.y * ts, (0.45 + age * 0.04) * ts, 0, Math.PI * 2);
          ctx.stroke();
          ctx.restore();
        } else if (e.type === 'shot' && age < 4) {
          const t = frames[i].tanks[e.tank];
          const mx = (t.x + Math.cos(t.turret) * 0.6) * ts;
          const my = (t.y + Math.sin(t.turret) * 0.6) * ts;
          ctx.save();
          ctx.globalAlpha = 1 - age / 4;
          ctx.fillStyle = '#fde68a';
          ctx.beginPath();
          ctx.arc(mx, my, 0.16 * ts, 0, Math.PI * 2);
          ctx.fill();
          ctx.restore();
        } else if (e.type === 'pickup' && age < 20) {
          const t = frames[i].tanks[e.tank];
          ctx.save();
          ctx.globalAlpha = 1 - age / 20;
          ctx.fillStyle = '#4ade80';
          ctx.font = '700 13px system-ui';
          ctx.textAlign = 'center';
          ctx.fillText(`+${Math.round(e.healed)}`, t.x * ts, (t.y - 0.9 - age * 0.03) * ts);
          ctx.restore();
        }
      }
    }
  }

  private drawBubble(t: TankView, text: string, color: string, map: ArenaMap) {
    const ctx = this.ctx;
    const ts = this.ts;
    ctx.save();
    ctx.font = '12px system-ui';
    ctx.textAlign = 'left';
    const lines = wrap(ctx, text, Math.min(230, map.cols * ts * 0.5));
    const w = Math.max(...lines.map((l) => ctx.measureText(l).width)) + 16;
    const h = lines.length * 15 + 10;
    let x = t.x * ts + 0.6 * ts;
    let y = t.y * ts - 0.9 * ts - h;
    if (x + w > map.cols * ts) x = t.x * ts - 0.6 * ts - w;
    if (y < 2) y = t.y * ts + 0.9 * ts;
    ctx.fillStyle = '#0b1222ee';
    ctx.strokeStyle = color;
    ctx.lineWidth = 1.5;
    roundRect(ctx, x, y, w, h, 8);
    ctx.fill();
    ctx.stroke();
    ctx.fillStyle = '#e2e8f0';
    lines.forEach((l, i) => ctx.fillText(l, x + 8, y + 18 + i * 15));
    ctx.restore();
  }
}

function wrap(ctx: CanvasRenderingContext2D, text: string, max: number): string[] {
  const words = text.split(' ');
  const lines: string[] = [];
  let cur = '';
  for (const w of words) {
    const next = cur ? `${cur} ${w}` : w;
    if (ctx.measureText(next).width > max && cur) {
      lines.push(cur);
      cur = w;
    } else cur = next;
  }
  if (cur) lines.push(cur);
  return lines.slice(0, 5);
}

function roundRect(ctx: CanvasRenderingContext2D, x: number, y: number, w: number, h: number, r: number) {
  ctx.beginPath();
  ctx.moveTo(x + r, y);
  ctx.arcTo(x + w, y, x + w, y + h, r);
  ctx.arcTo(x + w, y + h, x, y + h, r);
  ctx.arcTo(x, y + h, x, y, r);
  ctx.arcTo(x, y, x + w, y, r);
  ctx.closePath();
}

function arrow(ctx: CanvasRenderingContext2D, x0: number, y0: number, x1: number, y1: number, color: string, width: number) {
  const a = Math.atan2(y1 - y0, x1 - x0);
  ctx.save();
  ctx.strokeStyle = color;
  ctx.fillStyle = color;
  ctx.lineWidth = width;
  ctx.beginPath();
  ctx.moveTo(x0, y0);
  ctx.lineTo(x1, y1);
  ctx.stroke();
  ctx.beginPath();
  ctx.moveTo(x1, y1);
  ctx.lineTo(x1 - Math.cos(a - 0.45) * 8, y1 - Math.sin(a - 0.45) * 8);
  ctx.lineTo(x1 - Math.cos(a + 0.45) * 8, y1 - Math.sin(a + 0.45) * 8);
  ctx.closePath();
  ctx.fill();
  ctx.restore();
}

function crosshair(ctx: CanvasRenderingContext2D, x: number, y: number, r: number, color: string) {
  ctx.strokeStyle = color;
  ctx.lineWidth = 1.5;
  ctx.beginPath();
  ctx.arc(x, y, r * 0.6, 0, Math.PI * 2);
  ctx.moveTo(x - r, y);
  ctx.lineTo(x - r * 0.3, y);
  ctx.moveTo(x + r * 0.3, y);
  ctx.lineTo(x + r, y);
  ctx.moveTo(x, y - r);
  ctx.lineTo(x, y - r * 0.3);
  ctx.moveTo(x, y + r * 0.3);
  ctx.lineTo(x, y + r);
  ctx.stroke();
}

function shade(hex: string): string {
  const n = parseInt(hex.slice(1), 16);
  const f = (v: number) => Math.round(v * 0.55);
  return `rgb(${f((n >> 16) & 255)}, ${f((n >> 8) & 255)}, ${f(n & 255)})`;
}
