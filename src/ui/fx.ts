/**
 * Render-only visual effects: themes, glow sprites, particles.
 * NOTHING here feeds back into the simulation. Randomness comes from a
 * hash of (tick, id, salt), so the same replay looks the same every time.
 */

export interface Theme {
  name: string;
  bg0: string;
  bg1: string;
  grid: string;
  wall: string;
  wallTop: string;
  wallEdge: string;
  crate: string;
  crateEdge: string;
  zone: string;
  accent: string;
}

export const THEMES: Record<string, Theme> = {
  synthwave: { name: 'Synthwave', bg0: '#1a0640', bg1: '#06010f', grid: '#ff2bd6', wall: '#1d0b44', wallTop: '#3b1680', wallEdge: '#ff2bd6', crate: '#3a1d06', crateEdge: '#ffb800', zone: '#ff2bd6', accent: '#00e5ff' },
  glacier: { name: 'Glacier', bg0: '#00263f', bg1: '#00060d', grid: '#00e5ff', wall: '#06304f', wallTop: '#0d5a8a', wallEdge: '#7df9ff', crate: '#2a1a08', crateEdge: '#ffe600', zone: '#7df9ff', accent: '#7df9ff' },
  toxic: { name: 'Toxic', bg0: '#04260e', bg1: '#000603', grid: '#39ff14', wall: '#0a2e14', wallTop: '#14572a', wallEdge: '#39ff14', crate: '#2b2006', crateEdge: '#ffb800', zone: '#ccff00', accent: '#39ff14' },
  magma: { name: 'Magma', bg0: '#3a0b00', bg1: '#0a0200', grid: '#ff6a00', wall: '#2b0f05', wallTop: '#5c1d08', wallEdge: '#ff9a3c', crate: '#1f1208', crateEdge: '#ffd000', zone: '#ff3131', accent: '#ff9a3c' },
  acid: { name: 'Acid sunset', bg0: '#2b0a3d', bg1: '#08020d', grid: '#ffe600', wall: '#2e1440', wallTop: '#55237a', wallEdge: '#ffe600', crate: '#3d1c05', crateEdge: '#ff6a00', zone: '#ff2bd6', accent: '#ffe600' },
  gold: { name: 'Gold rush', bg0: '#211705', bg1: '#060401', grid: '#ffb800', wall: '#2a1e08', wallTop: '#4d3810', wallEdge: '#ffd35c', crate: '#1d1208', crateEdge: '#ff6a00', zone: '#ff3131', accent: '#ffd35c' },
};

export function themeFor(layout: string | undefined): Theme {
  switch (layout) {
    case 'pillars':
      return THEMES.glacier;
    case 'maze':
      return THEMES.toxic;
    case 'fortress':
      return THEMES.magma;
    case 'islands':
      return THEMES.acid;
    case 'open':
      return THEMES.gold;
    default:
      return THEMES.synthwave;
  }
}

/** Deterministic pseudo-random in [0, 1) from integers (render-only). */
export function hrand(a: number, b = 0, c = 0): number {
  let h = Math.imul(a ^ 0x9e3779b9, 0x85ebca6b) ^ Math.imul(b + 0x632be5ab, 0xc2b2ae35) ^ Math.imul(c + 0x5bd1e995, 0x27d4eb2f);
  h ^= h >>> 15;
  h = Math.imul(h, 0x2c1b3c6d);
  h ^= h >>> 12;
  h = Math.imul(h, 0x297a2d39);
  h ^= h >>> 15;
  return (h >>> 0) / 4294967296;
}

export function hexToRgb(hex: string): [number, number, number] {
  const n = parseInt(hex.slice(1, 7), 16);
  return [(n >> 16) & 255, (n >> 8) & 255, n & 255];
}

export const rgba = (hex: string, a: number) => {
  const [r, g, b] = hexToRgb(hex);
  return `rgba(${r},${g},${b},${a})`;
};

/** Lighten (k > 0) or darken (k < 0) a hex colour. */
export function tint(hex: string, k: number): string {
  const [r, g, b] = hexToRgb(hex);
  const f = (v: number) => Math.round(k >= 0 ? v + (255 - v) * k : v * (1 + k));
  return `rgb(${f(r)},${f(g)},${f(b)})`;
}

const glowCache = new Map<string, HTMLCanvasElement>();

/**
 * A soft radial glow (white-hot core fading to `color`), pre-rendered once.
 * Drawn with 'lighter' compositing it gives cheap bloom on any device.
 */
export function glowSprite(color: string, core = 0.15): HTMLCanvasElement {
  const key = `${color}:${core}`;
  let c = glowCache.get(key);
  if (c) return c;
  c = document.createElement('canvas');
  c.width = c.height = 64;
  const g = c.getContext('2d')!;
  const grad = g.createRadialGradient(32, 32, 0, 32, 32, 32);
  grad.addColorStop(0, `rgba(255,255,255,${core > 0 ? 0.95 : 0})`);
  grad.addColorStop(Math.max(0.01, core), rgba(color, 0.9));
  grad.addColorStop(0.45, rgba(color, 0.35));
  grad.addColorStop(1, rgba(color, 0));
  g.fillStyle = grad;
  g.fillRect(0, 0, 64, 64);
  glowCache.set(key, c);
  return c;
}

// ---------------------------------------------------------------------------
// Particles: a fixed-size pool (struct of arrays), time measured in sim ticks
// so slow-mo slows them and pausing freezes them.
// ---------------------------------------------------------------------------

export const enum PK {
  Spark = 0,
  Glow = 1,
  Smoke = 2,
  Debris = 3,
}

export class Particles {
  n = 0;
  private x: Float32Array;
  private y: Float32Array;
  private vx: Float32Array;
  private vy: Float32Array;
  private life: Float32Array;
  private max: Float32Array;
  private size: Float32Array;
  private rot: Float32Array;
  private kind: Uint8Array;
  private col: string[];

  constructor(readonly capacity: number) {
    this.x = new Float32Array(capacity);
    this.y = new Float32Array(capacity);
    this.vx = new Float32Array(capacity);
    this.vy = new Float32Array(capacity);
    this.life = new Float32Array(capacity);
    this.max = new Float32Array(capacity);
    this.size = new Float32Array(capacity);
    this.rot = new Float32Array(capacity);
    this.kind = new Uint8Array(capacity);
    this.col = new Array(capacity).fill('#fff');
  }

  /** Budget scale (reduced motion / small screens spawn fewer). */
  budget = 1;

  clear() {
    this.n = 0;
  }

  /** Positions/velocities in tiles and tiles per tick. */
  spawn(kind: PK, x: number, y: number, vx: number, vy: number, life: number, size: number, color: string) {
    if (this.n >= this.capacity) {
      // Recycle the oldest-looking slot: overwrite a random-ish early index.
      const i = (this.n * 7) % this.capacity;
      this.set(i, kind, x, y, vx, vy, life, size, color);
      return;
    }
    this.set(this.n++, kind, x, y, vx, vy, life, size, color);
  }

  private set(i: number, kind: PK, x: number, y: number, vx: number, vy: number, life: number, size: number, color: string) {
    this.x[i] = x;
    this.y[i] = y;
    this.vx[i] = vx;
    this.vy[i] = vy;
    this.life[i] = life;
    this.max[i] = life;
    this.size[i] = size;
    this.rot[i] = (x * 13 + y * 7) % 6.28;
    this.kind[i] = kind;
    this.col[i] = color;
  }

  /** Burst of n particles; seed makes the burst look the same on every replay. */
  burst(kind: PK, n: number, x: number, y: number, speed: number, life: number, size: number, color: string, seed: number, dir?: number, spread = Math.PI * 2) {
    const count = Math.max(1, Math.round(n * this.budget));
    for (let k = 0; k < count; k++) {
      const a = dir === undefined ? hrand(seed, k, 1) * Math.PI * 2 : dir + (hrand(seed, k, 1) - 0.5) * spread;
      const s = speed * (0.35 + 0.65 * hrand(seed, k, 2));
      this.spawn(kind, x, y, Math.cos(a) * s, Math.sin(a) * s, life * (0.6 + 0.6 * hrand(seed, k, 3)), size * (0.6 + 0.8 * hrand(seed, k, 4)), color);
    }
  }

  update(dt: number) {
    if (dt <= 0) return;
    let j = 0;
    for (let i = 0; i < this.n; i++) {
      const life = this.life[i] - dt;
      if (life <= 0) continue;
      const k = this.kind[i];
      const drag = k === PK.Smoke ? 0.94 : k === PK.Debris ? 0.9 : 0.86;
      const f = Math.pow(drag, dt);
      if (j !== i) {
        this.x[j] = this.x[i];
        this.y[j] = this.y[i];
        this.vx[j] = this.vx[i];
        this.vy[j] = this.vy[i];
        this.max[j] = this.max[i];
        this.size[j] = this.size[i];
        this.rot[j] = this.rot[i];
        this.kind[j] = k;
        this.col[j] = this.col[i];
      }
      this.life[j] = life;
      this.x[j] += this.vx[j] * dt;
      this.y[j] += this.vy[j] * dt;
      this.vx[j] *= f;
      this.vy[j] *= f;
      if (k === PK.Smoke) this.size[j] += 0.012 * dt;
      if (k === PK.Debris) this.rot[j] += 0.25 * dt;
      j++;
    }
    this.n = j;
  }

  draw(ctx: CanvasRenderingContext2D, ts: number) {
    if (!this.n) return;
    // Smoke and debris: normal blending.
    for (let i = 0; i < this.n; i++) {
      const k = this.kind[i];
      if (k !== PK.Smoke && k !== PK.Debris) continue;
      const t = this.life[i] / this.max[i];
      const px = this.x[i] * ts;
      const py = this.y[i] * ts;
      const s = this.size[i] * ts;
      if (k === PK.Smoke) {
        ctx.globalAlpha = 0.35 * t;
        ctx.fillStyle = this.col[i];
        ctx.beginPath();
        ctx.arc(px, py, s, 0, Math.PI * 2);
        ctx.fill();
      } else {
        ctx.globalAlpha = Math.min(1, t * 2);
        ctx.fillStyle = this.col[i];
        ctx.save();
        ctx.translate(px, py);
        ctx.rotate(this.rot[i]);
        ctx.fillRect(-s / 2, -s / 3, s, (s * 2) / 3);
        ctx.restore();
      }
    }
    // Sparks and glows: additive.
    ctx.globalCompositeOperation = 'lighter';
    for (let i = 0; i < this.n; i++) {
      const k = this.kind[i];
      const t = this.life[i] / this.max[i];
      const px = this.x[i] * ts;
      const py = this.y[i] * ts;
      if (k === PK.Spark) {
        ctx.globalAlpha = t;
        ctx.strokeStyle = this.col[i];
        ctx.lineWidth = Math.max(1, this.size[i] * ts * t);
        ctx.beginPath();
        ctx.moveTo(px, py);
        ctx.lineTo(px - this.vx[i] * ts * 2.5, py - this.vy[i] * ts * 2.5);
        ctx.stroke();
      } else if (k === PK.Glow) {
        const s = this.size[i] * ts * (0.5 + t * 0.5);
        ctx.globalAlpha = t;
        ctx.drawImage(glowSprite(this.col[i]), px - s, py - s, s * 2, s * 2);
      }
    }
    ctx.globalCompositeOperation = 'source-over';
    ctx.globalAlpha = 1;
  }
}
