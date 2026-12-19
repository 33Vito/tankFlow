import type { ArenaMap, BulletView, Frame, GameEvent, TankView, Thought } from '../engine/types';
import { glowSprite, hrand, Particles, PK, rgba, themeFor, tint, type Theme } from './fx';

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

/** Per-draw playback info from the view. Everything here is render-only. */
export interface DrawFx {
  /** Sim ticks advanced since the previous draw (fractional in slow-mo, 0 when paused). */
  dt: number;
  /** 0..1 interpolation toward the next frame (smooth slow-mo). */
  alpha: number;
  /** Screen shake, flashes, kill-cam zoom. Off for prefers-reduced-motion. */
  motion: boolean;
  /** Camera target: zoom > 1 punches in on (x, y) in tiles. */
  camera?: { x: number; y: number; zoom: number } | null;
}

const TAU = Math.PI * 2;
const NOFX: DrawFx = { dt: 0, alpha: 0, motion: false, camera: null };

interface Decal {
  tick: number;
  x: number;
  y: number;
  r: number;
  seed: number;
}

/**
 * Canvas renderer for a recorded Frame. The simulation never sees anything in
 * here: particles, decals, shake and camera are derived from the frame log
 * and a render-only hash RNG, so scrubbing and replays look identical.
 */
export class ArenaRenderer {
  private ctx: CanvasRenderingContext2D;
  private ts = 36; // CSS pixels per tile (fractional)
  private dpr = 1;
  private mapLayer: HTMLCanvasElement | null = null;
  private mapKey = '';
  private mapWalls: Uint8Array | null = null;
  private theme: Theme = themeFor(undefined);
  private particles = new Particles(700);
  private lastIndex = -1;
  private frames: Frame[] | null = null;
  private decals: Decal[] = [];
  private crateMax = 40;
  private shake = 0;
  private flash = 0;
  private flashColor = '#ffffff';
  private hitStop = 0;
  private cam = { x: 0, y: 0, zoom: 1 };
  private drawCount = 0;
  private mapCols = 0;
  private decalScan = 0;
  /** Particle budget multiplier (lower on small screens / reduced motion). */
  budget = 1;

  constructor(private canvas: HTMLCanvasElement) {
    this.ctx = canvas.getContext('2d')!;
  }

  /** Call once per match: resets particles, precomputes scorch decals. */
  setMatch(map: ArenaMap, frames: Frame[], crateMax = 40) {
    this.frames = frames;
    this.mapCols = map.cols;
    this.theme = themeFor(map.layout);
    this.crateMax = crateMax;
    this.particles.clear();
    this.lastIndex = -1;
    this.shake = this.flash = this.hitStop = 0;
    this.cam = { x: map.cols / 2, y: map.rows / 2, zoom: 1 };
    this.decals = [];
    this.decalScan = 0;
  }

  /** Scan newly recorded frames for scorch marks (works for live matches whose frame log grows). */
  private scanDecals(frames: Frame[]) {
    for (; this.decalScan < frames.length; this.decalScan++) {
      const f = frames[this.decalScan];
      for (const e of f.events) {
        if (e.type === 'kill') {
          const t = f.tanks[e.victim];
          this.decals.push({ tick: e.tick, x: t.x, y: t.y, r: t.spec.radius * 2.6, seed: e.tick * 31 + e.victim });
        } else if (e.type === 'blast') {
          this.decals.push({ tick: e.tick, x: e.x, y: e.y, r: e.radius * 0.9, seed: e.tick * 17 + e.owner });
        }
      }
    }
    // Keep the newest 80 (older scorch marks fade into the floor).
    if (this.decals.length > 120) this.decals = this.decals.slice(-80);
  }

  get themeName(): string {
    return this.theme.name;
  }

  /** Milliseconds of hit-stop requested by the last draw (the view freezes playback that long). */
  takeHitStop(): number {
    const h = this.hitStop;
    this.hitStop = 0;
    return h;
  }

  /**
   * Fit the canvas backing store to its CSS box at the device pixel ratio, so
   * drawing stays crisp on phones (DPR 2-3.5) and after fold/unfold resizes.
   * Returns tile size in CSS px.
   */
  fit(map: ArenaMap): number {
    const w = this.canvas.clientWidth || 864;
    const dpr = Math.min(3, window.devicePixelRatio || 1);
    this.dpr = dpr;
    this.ts = w / map.cols;
    const bw = Math.round(w * dpr);
    const bh = Math.round(this.ts * map.rows * dpr);
    if (this.canvas.width !== bw || this.canvas.height !== bh) {
      this.canvas.width = bw;
      this.canvas.height = bh;
    }
    this.ctx.setTransform(bw / w, 0, 0, bh / (this.ts * map.rows), 0, 0);
    return this.ts;
  }

  get tileSize(): number {
    return this.ts;
  }

  /** Convert a pointer event into world coordinates (accounts for the kill-cam zoom). */
  toWorld(ev: { clientX: number; clientY: number }, map: ArenaMap): { x: number; y: number } {
    const r = this.canvas.getBoundingClientRect();
    const sx = ((ev.clientX - r.left) / r.width) * map.cols;
    const sy = ((ev.clientY - r.top) / r.height) * map.rows;
    const z = this.cam.zoom;
    if (z <= 1.001) return { x: sx, y: sy };
    return { x: this.cam.x + (sx - map.cols / 2) / z, y: this.cam.y + (sy - map.rows / 2) / z };
  }

  draw(map: ArenaMap, frames: Frame[], index: number, meta: RenderMeta[], opts: RenderOptions, focus: number | null, fx: DrawFx = NOFX) {
    if (frames !== this.frames) this.setMatch(map, frames);
    const ctx = this.ctx;
    const ts = this.fit(map);
    const W = map.cols * ts;
    const H = map.rows * ts;
    this.scanDecals(frames);
    const frame = frames[index];
    const next = frames[Math.min(frames.length - 1, index + 1)];
    const a = fx.alpha;
    this.drawCount++;
    this.particles.budget = this.budget * (fx.motion ? 1 : 0.4);

    // ---- Advance render-only state ------------------------------------------
    const step = index - this.lastIndex;
    if (this.lastIndex < 0 || step < 0 || step > 45) {
      this.particles.clear();
      this.shake = this.flash = 0;
    } else {
      for (let i = this.lastIndex + 1; i <= index; i++) this.spawnFor(frames, i, meta);
    }
    this.lastIndex = index;
    const dt = fx.dt;
    this.particles.update(dt);
    this.shake *= Math.pow(0.82, dt);
    this.flash *= Math.pow(0.8, dt);

    // Camera (kill-cam punch-in), eased.
    const target = fx.motion && fx.camera ? fx.camera : { x: map.cols / 2, y: map.rows / 2, zoom: 1 };
    const k = 0.12;
    this.cam.zoom += (target.zoom - this.cam.zoom) * k;
    this.cam.x += (target.x - this.cam.x) * k;
    this.cam.y += (target.y - this.cam.y) * k;
    const z = this.cam.zoom;

    ctx.save();
    ctx.fillStyle = this.theme.bg1;
    ctx.fillRect(0, 0, W, H);
    if (z > 1.001) {
      const hw = map.cols / (2 * z);
      const hh = map.rows / (2 * z);
      const cx = Math.max(hw, Math.min(map.cols - hw, this.cam.x));
      const cy = Math.max(hh, Math.min(map.rows - hh, this.cam.y));
      ctx.translate(W / 2, H / 2);
      ctx.scale(z, z);
      ctx.translate(-cx * ts, -cy * ts);
    }
    if (fx.motion && this.shake > 0.3) {
      const s = Math.min(14, this.shake);
      ctx.translate((hrand(this.drawCount, 1) - 0.5) * s, (hrand(this.drawCount, 2) - 0.5) * s);
    }

    ctx.drawImage(this.mapImage(map, frame.walls), 0, 0, W, H);
    this.drawCrateDamage(map, frame);
    this.drawDecals(frame.tick);
    this.drawZone(map, frame);
    this.drawHill(frame, meta);
    this.drawPickups(frame);

    // Interpolated tanks for smooth slow-mo.
    const tanks = frame.tanks.map((t, i) => lerpTank(t, next.tanks[i], a));

    // Thought overlays go under the tanks.
    tanks.forEach((t, i) => {
      const th = frame.thoughts[i];
      if (!t.alive || !th) return;
      const dimmed = focus !== null && focus !== i;
      ctx.globalAlpha = dimmed ? 0.15 : 1;
      if (t.jammed > 0) this.drawJamNoise(t, meta[i].color, frame.tick);
      else this.drawThought(t, th, meta[i].color, opts, frame, focus === i);
      ctx.globalAlpha = 1;
    });

    this.drawLaserCharge(map, tanks, frame, meta);
    this.drawBullets(frame, next, a, meta);
    tanks.forEach((t, i) => this.drawTank(t, meta[i], frame.thoughts[i], focus === i, frame.tick));
    this.drawFog(map, frame, tanks, meta, focus);
    this.drawMeteors(frame);
    this.particles.draw(ctx, ts);
    this.drawEffects(frames, index, meta, map);

    tanks.forEach((t, i) => {
      const th = frame.thoughts[i];
      if (!t.alive || !th) return;
      if (opts.bubbles === 'all' || (opts.bubbles === 'focus' && focus === i)) this.drawBubble(t, th.intent, meta[i].color, map);
    });
    ctx.restore();

    // Screen-space: vignette + flash.
    if (fx.motion && this.flash > 0.02) {
      ctx.globalCompositeOperation = 'lighter';
      ctx.globalAlpha = Math.min(0.5, this.flash);
      ctx.fillStyle = this.flashColor;
      ctx.fillRect(0, 0, W, H);
      ctx.globalAlpha = 1;
      ctx.globalCompositeOperation = 'source-over';
    }
    if (z > 1.05) {
      // Kill-cam letterbox.
      const bar = Math.min(0.08, (z - 1) * 0.1) * H;
      ctx.fillStyle = '#000';
      ctx.fillRect(0, 0, W, bar);
      ctx.fillRect(0, H - bar, W, bar);
    }
  }

  // ---------------------------------------------------------------------------
  // Particles from events (stateful, render-only)
  // ---------------------------------------------------------------------------

  private spawnFor(frames: Frame[], i: number, meta: RenderMeta[]) {
    const f = frames[i];
    const P = this.particles;
    const th = this.theme;
    for (const e of f.events) {
      const seed = e.tick * 97 + eventSalt(e);
      switch (e.type) {
        case 'shot': {
          const t = f.tanks[e.tank];
          const r = t.spec.radius + 0.3;
          const mx = t.x + Math.cos(t.turret) * r;
          const my = t.y + Math.sin(t.turret) * r;
          const c = meta[e.tank]?.color ?? '#fff';
          if (e.weapon === 'flamer') {
            if (e.tick % 6 === 0) P.burst(PK.Glow, 1, mx, my, 0.02, 6, 0.4, '#ff6a00', seed, t.turret, 0.4);
            break;
          }
          const big = e.weapon === 'shotgun' || e.weapon === 'mortar' ? 1.5 : 1;
          P.spawn(PK.Glow, mx, my, 0, 0, 5, 0.55 * big, c);
          P.spawn(PK.Glow, mx, my, 0, 0, 3, 0.35 * big, '#ffffff');
          P.burst(PK.Spark, e.weapon === 'shotgun' ? 10 : 5, mx, my, 0.16, 6, 0.06, tint(c, 0.5), seed, t.turret, 0.7);
          P.burst(PK.Smoke, e.weapon === 'mortar' ? 4 : 2, mx, my, 0.015, 26, 0.15, '#9aa4b8', seed + 1, t.turret, 1.2);
          this.shake += e.weapon === 'mortar' ? 2 : 0.6;
          break;
        }
        case 'hit': {
          const v = f.tanks[e.victim];
          const s = f.tanks[e.shooter];
          const dir = s && e.weapon !== 'zone' ? Math.atan2(v.y - s.y, v.x - s.x) + Math.PI : undefined;
          const c = e.armored ? '#7df9ff' : meta[e.victim]?.color ?? '#fff';
          if (e.weapon === 'flamer' || e.weapon === 'zone') {
            if (e.tick % 4 === 0) P.burst(PK.Spark, 2, v.x, v.y, 0.08, 8, 0.05, e.weapon === 'zone' ? th.zone : '#ffb800', seed, dir, 1.6);
            break;
          }
          P.burst(PK.Spark, e.armored ? 14 : 9, v.x, v.y, 0.22, 9, 0.07, e.armored ? '#e0ffff' : '#fff3c4', seed, dir, 1.8);
          P.burst(PK.Debris, 3, v.x, v.y, 0.1, 18, 0.1, tint(c, -0.3), seed + 3, dir, 1.6);
          P.spawn(PK.Glow, v.x, v.y, 0, 0, 6, 0.6, c);
          this.shake += Math.min(5, e.damage * 0.18);
          break;
        }
        case 'kill': {
          const v = f.tanks[e.victim];
          const c = meta[e.victim]?.color ?? '#fff';
          const R = v.spec.radius;
          P.spawn(PK.Glow, v.x, v.y, 0, 0, 22, R * 5, '#ff9a3c');
          P.spawn(PK.Glow, v.x, v.y, 0, 0, 14, R * 3.2, '#ffffff');
          P.burst(PK.Glow, 8, v.x, v.y, 0.09, 20, R * 1.6, '#ff6a00', seed + 7);
          P.burst(PK.Spark, 30, v.x, v.y, 0.4, 16, 0.08, '#ffe9a8', seed);
          P.burst(PK.Debris, 18, v.x, v.y, 0.22, 50, 0.16, c, seed + 1);
          P.burst(PK.Debris, 8, v.x, v.y, 0.18, 50, 0.12, '#2a2a33', seed + 2);
          P.burst(PK.Smoke, 12, v.x, v.y, 0.04, 70, 0.45, '#3a3344', seed + 4);
          this.shake += 14;
          this.flash = 0.45;
          this.flashColor = c;
          this.hitStop = Math.max(this.hitStop, 110);
          break;
        }
        case 'beam': {
          P.burst(PK.Spark, 10, e.x1, e.y1, 0.25, 10, 0.07, '#ff5a5a', seed);
          P.spawn(PK.Glow, e.x1, e.y1, 0, 0, 10, 0.9, '#ff3131');
          P.spawn(PK.Glow, e.x0, e.y0, 0, 0, 8, 0.7, '#ffffff');
          this.shake += 5;
          this.flash = Math.max(this.flash, 0.12);
          this.flashColor = '#ff3131';
          break;
        }
        case 'blast': {
          const c = meta[e.owner]?.color ?? '#ff9a3c';
          P.spawn(PK.Glow, e.x, e.y, 0, 0, 16, e.radius * 2.2, '#ffb800');
          P.spawn(PK.Glow, e.x, e.y, 0, 0, 10, e.radius * 1.2, '#ffffff');
          P.burst(PK.Spark, 16, e.x, e.y, 0.3, 12, 0.07, tint(c, 0.4), seed);
          P.burst(PK.Smoke, 7, e.x, e.y, 0.035, 55, 0.35, '#4a4050', seed + 1);
          P.burst(PK.Debris, 6, e.x, e.y, 0.15, 30, 0.09, '#6b5a4a', seed + 2);
          this.shake += 3 + e.radius * 3;
          break;
        }
        case 'meteor': {
          P.spawn(PK.Glow, e.x, e.y, 0, 0, 20, e.radius * 2.6, '#ff3d00');
          P.spawn(PK.Glow, e.x, e.y, 0, 0, 12, e.radius * 1.4, '#ffffff');
          P.burst(PK.Spark, 22, e.x, e.y, 0.34, 14, 0.08, '#ffb36b', seed);
          P.burst(PK.Smoke, 9, e.x, e.y, 0.04, 60, 0.4, '#4a3030', seed + 1);
          P.burst(PK.Debris, 9, e.x, e.y, 0.18, 34, 0.1, '#5a3a2a', seed + 2);
          this.shake += 6;
          break;
        }
        case 'bounce':
          P.burst(PK.Spark, 7, e.x, e.y, 0.2, 8, 0.06, '#c8fbff', seed);
          P.spawn(PK.Glow, e.x, e.y, 0, 0, 5, 0.4, th.wallEdge);
          break;
        case 'crateHit': {
          const cols = this.mapCols || 1;
          const x = (e.tile % cols) + 0.5;
          const y = Math.floor(e.tile / cols) + 0.5;
          P.burst(PK.Debris, 3, x, y, 0.12, 22, 0.1, th.crateEdge, seed);
          break;
        }
        case 'crateBreak':
          P.burst(PK.Debris, 16, e.x, e.y, 0.22, 45, 0.14, th.crateEdge, seed);
          P.burst(PK.Debris, 8, e.x, e.y, 0.18, 45, 0.12, th.crate, seed + 1);
          P.burst(PK.Smoke, 6, e.x, e.y, 0.03, 50, 0.4, '#6b5a4a', seed + 2);
          P.spawn(PK.Glow, e.x, e.y, 0, 0, 10, 1.2, th.crateEdge);
          this.shake += 4;
          break;
        case 'emp':
          P.burst(PK.Spark, 36, e.x, e.y, 0.45, 14, 0.06, '#7df9ff', seed);
          P.spawn(PK.Glow, e.x, e.y, 0, 0, 14, e.radius, '#00e5ff');
          this.flash = Math.max(this.flash, 0.3);
          this.flashColor = '#00e5ff';
          this.shake += 6;
          break;
        case 'pickup': {
          const t = f.tanks[e.tank];
          P.burst(PK.Glow, 8, t.x, t.y, 0.06, 16, 0.35, e.kind === 'emp' ? '#00e5ff' : '#39ff14', seed);
          break;
        }
        default:
          break;
      }
    }
    // Continuous emitters (missile smoke, mortar trails, burning wrecks).
    for (const b of f.bullets) {
      if (b.kind === 'missile') P.spawn(PK.Smoke, b.x - b.vx * 2, b.y - b.vy * 2, 0, 0, 22, 0.1, '#b9a6d6');
      else if (b.kind === 'mortar' && i % 2 === 0) P.spawn(PK.Glow, b.x, b.y - mortarLift(b), 0, 0, 8, 0.25, '#ffb800');
    }
    if (i % 3 === 0) {
      for (const t of f.tanks) {
        const hurt = t.alive && t.hp / t.spec.maxHp < 0.35;
        if (!hurt && (t.alive || i % 9 !== 0)) continue;
        const s = hrand(i, t.id, 5);
        P.spawn(PK.Smoke, t.x + (s - 0.5) * 0.3, t.y, 0.004, -0.012, 45, 0.14, t.alive ? '#44404c' : '#2a2630');
        if (t.alive && s < 0.4) P.spawn(PK.Glow, t.x, t.y, 0, -0.01, 8, 0.25, '#ff6a00');
      }
    }
  }


  // ---------------------------------------------------------------------------
  // Static layers
  // ---------------------------------------------------------------------------

  private mapImage(map: ArenaMap, walls: Uint8Array): HTMLCanvasElement {
    this.mapCols = map.cols;
    const key = `${this.ts}:${this.dpr}:${map.layout}`;
    if (this.mapLayer && key === this.mapKey && walls === this.mapWalls) return this.mapLayer;
    const th = this.theme;
    const c = this.mapLayer ?? document.createElement('canvas');
    const ts = this.ts;
    const W = map.cols * ts;
    const H = map.rows * ts;
    c.width = Math.round(W * this.dpr);
    c.height = Math.round(H * this.dpr);
    const g = c.getContext('2d')!;
    g.setTransform(c.width / W, 0, 0, c.height / H, 0, 0);
    const bg = g.createRadialGradient(W / 2, H / 2, 0, W / 2, H / 2, Math.hypot(W, H) / 2);
    bg.addColorStop(0, th.bg0);
    bg.addColorStop(1, th.bg1);
    g.fillStyle = bg;
    g.fillRect(0, 0, W, H);
    // Neon floor grid: faint every tile, brighter every 4.
    for (let pass = 0; pass < 2; pass++) {
      g.strokeStyle = rgba(th.grid, pass ? 0.22 : 0.07);
      g.lineWidth = pass ? 1.2 : 1;
      g.beginPath();
      for (let col = 0; col <= map.cols; col++) {
        if (pass && col % 4) continue;
        g.moveTo(col * ts + 0.5, 0);
        g.lineTo(col * ts + 0.5, H);
      }
      for (let r = 0; r <= map.rows; r++) {
        if (pass && r % 4) continue;
        g.moveTo(0, r * ts + 0.5);
        g.lineTo(W, r * ts + 0.5);
      }
      g.stroke();
    }
    const tile = (col: number, r: number) => (col < 0 || r < 0 || col >= map.cols || r >= map.rows ? 1 : walls[r * map.cols + col]);
    // Wall bodies with a drop shadow, then neon edges on exposed sides.
    g.fillStyle = 'rgba(0,0,0,0.45)';
    for (let r = 0; r < map.rows; r++) for (let col = 0; col < map.cols; col++) if (tile(col, r) === 1) g.fillRect(col * ts + ts * 0.12, r * ts + ts * 0.18, ts, ts);
    for (let r = 0; r < map.rows; r++) {
      for (let col = 0; col < map.cols; col++) {
        if (tile(col, r) !== 1) continue;
        g.fillStyle = th.wall;
        g.fillRect(col * ts, r * ts, ts + 0.5, ts + 0.5);
        g.fillStyle = th.wallTop;
        g.fillRect(col * ts + ts * 0.14, r * ts + ts * 0.14, ts * 0.72, ts * 0.72);
      }
    }
    g.save();
    g.strokeStyle = th.wallEdge;
    g.shadowColor = th.wallEdge;
    g.shadowBlur = ts * 0.4;
    g.lineWidth = Math.max(1.5, ts * 0.07);
    g.lineCap = 'round';
    g.beginPath();
    for (let r = 0; r < map.rows; r++) {
      for (let col = 0; col < map.cols; col++) {
        if (tile(col, r) !== 1) continue;
        const x = col * ts;
        const y = r * ts;
        if (tile(col, r - 1) !== 1) (g.moveTo(x, y), g.lineTo(x + ts, y));
        if (tile(col, r + 1) !== 1) (g.moveTo(x, y + ts), g.lineTo(x + ts, y + ts));
        if (tile(col - 1, r) !== 1) (g.moveTo(x, y), g.lineTo(x, y + ts));
        if (tile(col + 1, r) !== 1) (g.moveTo(x + ts, y), g.lineTo(x + ts, y + ts));
      }
    }
    g.stroke();
    g.restore();
    // Crates: hazard-striped boxes.
    for (let r = 0; r < map.rows; r++) {
      for (let col = 0; col < map.cols; col++) {
        if (tile(col, r) !== 2) continue;
        const x = col * ts + ts * 0.08;
        const y = r * ts + ts * 0.08;
        const s = ts * 0.84;
        g.fillStyle = 'rgba(0,0,0,0.4)';
        g.fillRect(x + ts * 0.1, y + ts * 0.14, s, s);
        g.fillStyle = th.crate;
        g.fillRect(x, y, s, s);
        g.strokeStyle = th.crateEdge;
        g.lineWidth = Math.max(1, ts * 0.06);
        g.strokeRect(x, y, s, s);
        g.beginPath();
        g.moveTo(x, y);
        g.lineTo(x + s, y + s);
        g.moveTo(x + s, y);
        g.lineTo(x, y + s);
        g.globalAlpha = 0.55;
        g.stroke();
        g.globalAlpha = 1;
      }
    }
    // Arena border glow.
    g.strokeStyle = th.accent;
    g.lineWidth = 2;
    g.shadowColor = th.accent;
    g.shadowBlur = 12;
    g.strokeRect(1, 1, W - 2, H - 2);
    g.shadowBlur = 0;
    this.mapLayer = c;
    this.mapKey = key;
    this.mapWalls = walls;
    return c;
  }

  private drawCrateDamage(map: ArenaMap, frame: Frame) {
    const ctx = this.ctx;
    const ts = this.ts;
    const max = this.crateMax;
    ctx.strokeStyle = '#000';
    ctx.lineWidth = Math.max(1, ts * 0.05);
    for (let i = 0; i < frame.walls.length; i++) {
      if (frame.walls[i] !== 2) continue;
      const hp = frame.crateHp[i];
      if (hp >= max) continue;
      const dmg = 1 - hp / max;
      const x = (i % map.cols) * ts;
      const y = Math.floor(i / map.cols) * ts;
      ctx.globalAlpha = 0.4 + dmg * 0.5;
      ctx.beginPath();
      const n = 1 + Math.floor(dmg * 4);
      for (let k = 0; k < n; k++) {
        const ax = x + ts * (0.2 + 0.6 * hrand(i, k, 1));
        const ay = y + ts * (0.2 + 0.6 * hrand(i, k, 2));
        ctx.moveTo(ax, ay);
        ctx.lineTo(ax + ts * (hrand(i, k, 3) - 0.5) * 0.6, ay + ts * (hrand(i, k, 4) - 0.5) * 0.6);
      }
      ctx.stroke();
      ctx.fillStyle = rgba(this.theme.crateEdge, 0.15 * dmg);
      ctx.fillRect(x, y, ts, ts);
    }
    ctx.globalAlpha = 1;
  }

  private drawDecals(tick: number) {
    const ctx = this.ctx;
    const ts = this.ts;
    for (const d of this.decals) {
      if (d.tick > tick) break;
      const r = d.r * ts;
      const g = ctx.createRadialGradient(d.x * ts, d.y * ts, 0, d.x * ts, d.y * ts, r);
      g.addColorStop(0, 'rgba(0,0,0,0.75)');
      g.addColorStop(0.55, 'rgba(10,4,0,0.45)');
      g.addColorStop(1, 'rgba(0,0,0,0)');
      ctx.fillStyle = g;
      ctx.beginPath();
      ctx.arc(d.x * ts, d.y * ts, r, 0, TAU);
      ctx.fill();
      // A few radial scorch streaks.
      ctx.strokeStyle = 'rgba(0,0,0,0.5)';
      ctx.lineWidth = Math.max(1, ts * 0.05);
      ctx.beginPath();
      for (let k = 0; k < 6; k++) {
        const a = hrand(d.seed, k) * TAU;
        const l = r * (0.7 + 0.5 * hrand(d.seed, k, 1));
        ctx.moveTo(d.x * ts + Math.cos(a) * r * 0.3, d.y * ts + Math.sin(a) * r * 0.3);
        ctx.lineTo(d.x * ts + Math.cos(a) * l, d.y * ts + Math.sin(a) * l);
      }
      ctx.stroke();
      // Fresh scorch glows for a second.
      const age = tick - d.tick;
      if (age < 45) {
        ctx.globalCompositeOperation = 'lighter';
        ctx.globalAlpha = (1 - age / 45) * 0.6;
        const s = r * 0.7;
        ctx.drawImage(glowSprite('#ff6a00', 0), d.x * ts - s, d.y * ts - s, s * 2, s * 2);
        ctx.globalAlpha = 1;
        ctx.globalCompositeOperation = 'source-over';
      }
    }
  }

  private drawZone(map: ArenaMap, frame: Frame) {
    const z = frame.zone;
    if (!z.shrinking) return;
    const ctx = this.ctx;
    const ts = this.ts;
    const col = this.theme.zone;
    ctx.save();
    ctx.beginPath();
    ctx.rect(0, 0, map.cols * ts, map.rows * ts);
    ctx.arc(z.cx * ts, z.cy * ts, z.radius * ts, 0, TAU, true);
    ctx.fillStyle = rgba(col, 0.2 + 0.05 * Math.sin(frame.tick / 5));
    ctx.fill('evenodd');
    ctx.beginPath();
    ctx.arc(z.cx * ts, z.cy * ts, z.radius * ts, 0, TAU);
    ctx.strokeStyle = rgba(col, 0.25);
    ctx.lineWidth = 10;
    ctx.stroke();
    ctx.strokeStyle = col;
    ctx.lineWidth = 2.5;
    ctx.setLineDash([14, 8]);
    ctx.lineDashOffset = -frame.tick;
    ctx.stroke();
    ctx.restore();
  }

  /**
   * Fog of war. Spectators see everything, but the arena outside every tank's
   * sight is dimmed, and remembered contacts (where a brain THINKS a rival is)
   * are drawn as hollow ghosts with a line from the brain that is chasing them.
   */
  private drawFog(map: ArenaMap, frame: Frame, tanks: TankView[], meta: RenderMeta[], focus: number | null) {
    if (!frame.fog) return;
    const ctx = this.ctx;
    const ts = this.ts;
    const R = 5; // config.fog.radius (default); render-only
    ctx.save();
    ctx.beginPath();
    ctx.rect(0, 0, map.cols * ts, map.rows * ts);
    const viewers = tanks.filter((t, i) => t.alive && (focus === null || focus === i));
    for (const t of viewers) {
      ctx.moveTo((t.x + R) * ts, t.y * ts);
      ctx.arc(t.x * ts, t.y * ts, R * ts, 0, TAU, true);
    }
    ctx.fillStyle = 'rgba(8, 0, 20, 0.42)';
    ctx.fill('evenodd');
    for (const t of viewers) {
      ctx.beginPath();
      ctx.arc(t.x * ts, t.y * ts, R * ts, 0, TAU);
      ctx.strokeStyle = rgba(meta[t.id].color, focus === null ? 0.18 : 0.5);
      ctx.lineWidth = 1.5;
      ctx.setLineDash([4, 6]);
      ctx.stroke();
    }
    ctx.setLineDash([]);
    frame.fog.forEach((ghosts, i) => {
      if (!ghosts || !tanks[i]?.alive || (focus !== null && focus !== i)) return;
      const me = tanks[i];
      for (const g of ghosts) {
        const col = meta[g.id]?.color ?? '#fff';
        const age = Math.max(0, frame.tick - g.seen);
        const k = Math.max(0.25, 1 - age / 600);
        ctx.globalAlpha = (focus === null ? 0.35 : 0.85) * k;
        ctx.strokeStyle = col;
        ctx.lineWidth = 2;
        ctx.setLineDash([3, 4]);
        ctx.beginPath();
        ctx.arc(g.x * ts, g.y * ts, 0.38 * ts, 0, TAU);
        ctx.stroke();
        if (focus !== null) {
          ctx.strokeStyle = rgba(meta[i].color, 0.5);
          ctx.beginPath();
          ctx.moveTo(me.x * ts, me.y * ts);
          ctx.lineTo(g.x * ts, g.y * ts);
          ctx.stroke();
        }
        ctx.setLineDash([]);
        ctx.fillStyle = col;
        ctx.font = `700 ${Math.max(10, Math.round(ts * 0.36))}px system-ui`;
        ctx.textAlign = 'center';
        ctx.textBaseline = 'middle';
        ctx.fillText('?', g.x * ts, g.y * ts);
      }
    });
    ctx.globalAlpha = 1;
    ctx.restore();
  }

  /** Meteors: a red target circle that fills up as impact approaches. */
  private drawMeteors(frame: Frame) {
    if (!frame.meteors?.length) return;
    const ctx = this.ctx;
    const ts = this.ts;
    const T = 45;
    ctx.save();
    for (const m of frame.meteors) {
      const x = m.x * ts;
      const y = m.y * ts;
      const r = m.radius * ts;
      const k = 1 - Math.min(1, m.eta / T);
      ctx.globalAlpha = 0.18 + 0.25 * k;
      ctx.fillStyle = '#ff3d00';
      ctx.beginPath();
      ctx.arc(x, y, r * k, 0, TAU);
      ctx.fill();
      ctx.globalAlpha = 0.6 + 0.4 * Math.sin(frame.tick / 2);
      ctx.strokeStyle = '#ff3d00';
      ctx.lineWidth = 2.5;
      ctx.setLineDash([8, 5]);
      ctx.lineDashOffset = frame.tick;
      ctx.beginPath();
      ctx.arc(x, y, r, 0, TAU);
      ctx.stroke();
      ctx.setLineDash([]);
      // Incoming streak from the top-right corner.
      const len = (1 - k) * 6 * ts + 0.4 * ts;
      ctx.globalAlpha = 0.9;
      ctx.strokeStyle = '#ffd0a0';
      ctx.lineWidth = 3;
      ctx.beginPath();
      ctx.moveTo(x + len * 0.6, y - len);
      ctx.lineTo(x + len * 0.6 * 0.15, y - len * 0.15);
      ctx.stroke();
      ctx.globalAlpha = 1;
      pill(ctx, `☄ ${(m.eta / 30).toFixed(1)}s`, x, y - r - 9, '#ff3d00', 11);
    }
    ctx.restore();
  }

  private drawHill(frame: Frame, meta: RenderMeta[]) {
    const h = frame.hill;
    if (!h) return;
    const ctx = this.ctx;
    const ts = this.ts;
    const x = h.x * ts;
    const y = h.y * ts;
    const r = h.radius * ts;
    const col = h.contested ? (frame.tick % 10 < 5 ? '#ffffff' : '#ff3131') : h.holder !== null ? meta[h.holder].color : '#ffe600';
    const pulse = 0.85 + 0.15 * Math.sin(frame.tick / 6);
    ctx.save();
    ctx.globalCompositeOperation = 'lighter';
    ctx.globalAlpha = 0.35 * pulse;
    ctx.drawImage(glowSprite(col, 0), x - r * 1.4, y - r * 1.4, r * 2.8, r * 2.8);
    ctx.globalCompositeOperation = 'source-over';
    ctx.globalAlpha = 1;
    ctx.strokeStyle = col;
    ctx.lineWidth = 3;
    ctx.setLineDash([10, 6]);
    ctx.lineDashOffset = frame.tick / 2;
    ctx.beginPath();
    ctx.arc(x, y, r, 0, TAU);
    ctx.stroke();
    ctx.setLineDash([]);
    // Score rings: one arc per tank that has scored.
    let ring = 0;
    frame.tanks.forEach((t, i) => {
      if (t.score <= 0) return;
      const rr = r + 6 + ring++ * 5;
      ctx.strokeStyle = meta[i].color;
      ctx.lineWidth = 3.5;
      ctx.beginPath();
      ctx.arc(x, y, rr, -Math.PI / 2, -Math.PI / 2 + TAU * Math.min(1, t.score / h.goal));
      ctx.stroke();
    });
    ctx.font = `${Math.round(r * 0.7)}px system-ui`;
    ctx.textAlign = 'center';
    ctx.textBaseline = 'middle';
    ctx.globalAlpha = 0.85;
    ctx.fillText('👑', x, y);
    ctx.restore();
  }

  private drawPickups(frame: Frame) {
    const ctx = this.ctx;
    const ts = this.ts;
    for (const p of frame.pickups) {
      const emp = p.kind === 'emp';
      const col = emp ? '#00e5ff' : '#39ff14';
      const bob = Math.sin(frame.tick / 7 + p.id) * 0.06;
      const x = p.x * ts;
      const y = (p.y + bob) * ts;
      const s = 0.9 * ts;
      ctx.globalCompositeOperation = 'lighter';
      ctx.globalAlpha = 0.7;
      ctx.drawImage(glowSprite(col, 0), x - s, y - s, s * 2, s * 2);
      ctx.globalCompositeOperation = 'source-over';
      ctx.globalAlpha = 1;
      ctx.save();
      ctx.translate(x, y);
      ctx.rotate(frame.tick / 30);
      ctx.strokeStyle = col;
      ctx.lineWidth = 2;
      ctx.strokeRect(-0.28 * ts, -0.28 * ts, 0.56 * ts, 0.56 * ts);
      ctx.restore();
      ctx.fillStyle = '#ffffff';
      if (emp) {
        const u = 0.1 * ts;
        ctx.beginPath();
        ctx.moveTo(x + u * 0.6, y - u * 2.2);
        ctx.lineTo(x - u * 1.2, y + u * 0.3);
        ctx.lineTo(x, y + u * 0.3);
        ctx.lineTo(x - u * 0.6, y + u * 2.2);
        ctx.lineTo(x + u * 1.2, y - u * 0.3);
        ctx.lineTo(x, y - u * 0.3);
        ctx.closePath();
        ctx.fill();
      } else {
        ctx.fillRect(x - 0.17 * ts, y - 0.05 * ts, 0.34 * ts, 0.1 * ts);
        ctx.fillRect(x - 0.05 * ts, y - 0.17 * ts, 0.1 * ts, 0.34 * ts);
      }
    }
  }

  // ---------------------------------------------------------------------------
  // Glass-box overlays
  // ---------------------------------------------------------------------------

  private drawThought(t: TankView, th: Thought, color: string, opts: RenderOptions, frame: Frame, focused: boolean) {
    const ctx = this.ctx;
    const ts = this.ts;
    const base = ctx.globalAlpha;
    if (opts.paths && th.path && th.path.length > 1) {
      ctx.save();
      ctx.lineJoin = 'round';
      ctx.strokeStyle = color;
      ctx.beginPath();
      ctx.moveTo(t.x * ts, t.y * ts);
      for (const p of th.path.slice(1)) ctx.lineTo(p.x * ts, p.y * ts);
      ctx.globalAlpha = base * 0.18;
      ctx.lineWidth = Math.max(5, ts * 0.28);
      ctx.stroke();
      ctx.globalAlpha = base * 0.9;
      ctx.lineWidth = 2;
      ctx.setLineDash([2, 7]);
      ctx.lineCap = 'round';
      ctx.lineDashOffset = -frame.tick * 0.8;
      ctx.stroke();
      ctx.setLineDash([]);
      const end = th.path[th.path.length - 1];
      diamond(ctx, end.x * ts, end.y * ts, 0.18 * ts, color);
      ctx.restore();
    }
    if (opts.aim) {
      if (th.shotPath && th.shotPath.length > 1) {
        ctx.save();
        ctx.strokeStyle = color;
        ctx.globalAlpha = base * 0.75;
        ctx.lineWidth = 1.5;
        ctx.setLineDash([6, 4]);
        ctx.lineDashOffset = -frame.tick;
        ctx.beginPath();
        th.shotPath.forEach((p, k) => (k ? ctx.lineTo(p.x * ts, p.y * ts) : ctx.moveTo(p.x * ts, p.y * ts)));
        ctx.stroke();
        ctx.setLineDash([]);
        ctx.fillStyle = '#ffffff';
        for (const p of th.shotPath.slice(1, -1)) {
          ctx.beginPath();
          ctx.arc(p.x * ts, p.y * ts, 3, 0, TAU);
          ctx.fill();
        }
        ctx.restore();
      }
      const target = th.targetId !== undefined ? frame.tanks[th.targetId] : null;
      if (th.aimPoint) {
        ctx.save();
        ctx.strokeStyle = color;
        ctx.globalAlpha = base * 0.35;
        ctx.lineWidth = 1;
        if (!th.shotPath) {
          ctx.beginPath();
          ctx.moveTo(t.x * ts, t.y * ts);
          ctx.lineTo(th.aimPoint.x * ts, th.aimPoint.y * ts);
          ctx.stroke();
        }
        ctx.globalAlpha = base;
        reticle(ctx, th.aimPoint.x * ts, th.aimPoint.y * ts, 0.34 * ts, color, frame.tick / 12);
        ctx.restore();
      } else if (target && target.alive) {
        ctx.save();
        ctx.strokeStyle = color;
        ctx.globalAlpha = base * 0.3;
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
        const x1 = (t.x + v.dx * k * 1.1) * ts;
        const y1 = (t.y + v.dy * k * 1.1) * ts;
        ctx.globalAlpha = base * 0.25;
        arrow(ctx, t.x * ts, t.y * ts, x1, y1, v.color ?? color, res ? 8 : 6);
        ctx.globalAlpha = base;
        arrow(ctx, t.x * ts, t.y * ts, x1, y1, v.color ?? color, res ? 3 : 2);
        if (focused) {
          ctx.fillStyle = v.color ?? color;
          ctx.font = '600 11px system-ui';
          ctx.textAlign = 'left';
          ctx.fillText(v.label, (t.x + v.dx * k * 1.15) * ts + 4, (t.y + v.dy * k * 1.15) * ts);
        }
      }
    }
    if (opts.ghosts && th.ghosts) {
      for (const g of th.ghosts) {
        const c = g.color ?? color;
        const gx = g.x * ts;
        const gy = g.y * ts;
        ctx.save();
        ctx.globalAlpha = base * 0.5;
        ctx.globalCompositeOperation = 'lighter';
        const s = 0.6 * ts;
        ctx.drawImage(glowSprite(c, 0), gx - s, gy - s, s * 2, s * 2);
        ctx.globalCompositeOperation = 'source-over';
        ctx.globalAlpha = base * 0.9;
        ctx.strokeStyle = c;
        ctx.setLineDash([3, 3]);
        ctx.lineWidth = 1.5;
        ctx.beginPath();
        ctx.arc(gx, gy, 0.36 * ts, 0, TAU);
        ctx.stroke();
        ctx.setLineDash([]);
        if (focused || ts >= 24) pill(ctx, g.label, gx, gy + 0.72 * ts, c, ts < 24 ? 9 : 10);
        ctx.restore();
      }
    }
  }

  /** EMP'd brains: their overlay is static noise. */
  private drawJamNoise(t: TankView, color: string, tick: number) {
    const ctx = this.ctx;
    const ts = this.ts;
    const base = ctx.globalAlpha;
    for (let k = 0; k < 14; k++) {
      const a = hrand(tick, t.id, k) * TAU;
      const d = (0.6 + hrand(tick, k, t.id) * 1.8) * ts;
      const w = (0.2 + hrand(k, tick, 3) * 0.8) * ts;
      ctx.globalAlpha = base * (0.3 + 0.5 * hrand(tick, k, 9));
      ctx.fillStyle = k % 3 ? color : '#ffffff';
      ctx.fillRect(t.x * ts + Math.cos(a) * d - w / 2, t.y * ts + Math.sin(a) * d, w, 2);
    }
    ctx.globalAlpha = base;
  }

  private drawLaserCharge(map: ArenaMap, tanks: TankView[], frame: Frame, meta: RenderMeta[]) {
    const ctx = this.ctx;
    const ts = this.ts;
    for (const t of tanks) {
      if (!t.alive || t.charge <= 0) continue;
      const total = 15;
      const p = 1 - Math.min(1, t.charge / total);
      const end = rayToWall(map, frame.walls, t.x, t.y, t.turret, 15);
      ctx.save();
      ctx.globalCompositeOperation = 'lighter';
      ctx.strokeStyle = '#ff3131';
      ctx.globalAlpha = 0.25 + 0.5 * p * (frame.tick % 4 < 2 ? 1 : 0.7);
      ctx.lineWidth = 1 + p * 3;
      ctx.setLineDash([8, 6]);
      ctx.lineDashOffset = -frame.tick * 2;
      ctx.beginPath();
      ctx.moveTo(t.x * ts, t.y * ts);
      ctx.lineTo(end.x * ts, end.y * ts);
      ctx.stroke();
      ctx.setLineDash([]);
      const r = t.spec.radius + 0.3;
      const mx = (t.x + Math.cos(t.turret) * r) * ts;
      const my = (t.y + Math.sin(t.turret) * r) * ts;
      const s = (0.3 + p * 0.6) * ts;
      ctx.globalAlpha = 0.9;
      ctx.drawImage(glowSprite(meta[t.id]?.color ?? '#ff3131'), mx - s, my - s, s * 2, s * 2);
      ctx.restore();
    }
  }

  private drawBullets(frame: Frame, next: Frame, a: number, meta: RenderMeta[]) {
    const ctx = this.ctx;
    const ts = this.ts;
    const nextById = a > 0 ? new Map(next.bullets.map((b) => [b.id, b])) : null;
    // Ground shadows + landing reticles for mortars first.
    for (const b of frame.bullets) {
      if (b.kind !== 'mortar' || b.tx === undefined || b.ty === undefined) continue;
      const c = meta[b.owner]?.color ?? '#fff';
      const eta = b.eta ?? 0;
      ctx.save();
      ctx.strokeStyle = c;
      ctx.globalAlpha = 0.5 + 0.5 * (eta % 6 < 3 ? 1 : 0);
      ctx.lineWidth = 2;
      ctx.beginPath();
      ctx.arc(b.tx * ts, b.ty * ts, 1.25 * ts * (0.6 + 0.4 * (1 - (b.t ?? 0))), 0, TAU);
      ctx.stroke();
      reticle(ctx, b.tx * ts, b.ty * ts, 0.3 * ts, c, 0);
      ctx.restore();
    }
    ctx.globalCompositeOperation = 'lighter';
    for (const b0 of frame.bullets) {
      const n = nextById?.get(b0.id);
      const b = n ? { ...b0, x: b0.x + (n.x - b0.x) * a, y: b0.y + (n.y - b0.y) * a } : b0;
      const c = meta[b.owner]?.color ?? '#fff';
      const x = b.x * ts;
      const y = b.y * ts;
      switch (b.kind) {
        case 'flame': {
          const age = hrand(b.id, 3);
          const s = (0.35 + age * 0.3) * ts;
          ctx.globalAlpha = 0.65;
          ctx.drawImage(glowSprite(age < 0.5 ? '#ff6a00' : '#ffb800', 0.05), x - s, y - s, s * 2, s * 2);
          break;
        }
        case 'mortar': {
          const lift = mortarLift(b) * ts;
          ctx.globalAlpha = 0.35;
          ctx.globalCompositeOperation = 'source-over';
          ctx.fillStyle = '#000';
          ctx.beginPath();
          ctx.ellipse(x, y, 0.16 * ts, 0.08 * ts, 0, 0, TAU);
          ctx.fill();
          ctx.globalCompositeOperation = 'lighter';
          ctx.globalAlpha = 1;
          const s = (0.3 + lift / ts / 6) * ts;
          ctx.drawImage(glowSprite(c), x - s, y - lift - s, s * 2, s * 2);
          break;
        }
        case 'missile': {
          const ang = Math.atan2(b.vy, b.vx);
          ctx.globalAlpha = 0.8;
          const s = 0.35 * ts;
          ctx.drawImage(glowSprite('#ff6a00'), x - Math.cos(ang) * 0.2 * ts - s, y - Math.sin(ang) * 0.2 * ts - s, s * 2, s * 2);
          ctx.globalCompositeOperation = 'source-over';
          ctx.globalAlpha = 1;
          ctx.save();
          ctx.translate(x, y);
          ctx.rotate(ang);
          ctx.fillStyle = '#f5f0ff';
          ctx.fillRect(-0.16 * ts, -0.05 * ts, 0.26 * ts, 0.1 * ts);
          ctx.fillStyle = c;
          ctx.beginPath();
          ctx.moveTo(0.1 * ts, -0.05 * ts);
          ctx.lineTo(0.2 * ts, 0);
          ctx.lineTo(0.1 * ts, 0.05 * ts);
          ctx.fill();
          ctx.restore();
          ctx.globalCompositeOperation = 'lighter';
          break;
        }
        default: {
          // Shells, ricochet slugs, pellets: tracer + hot core.
          const trail = b.kind === 'ricochet' ? 5 : b.kind === 'pellet' ? 2 : 3.5;
          ctx.globalAlpha = 0.7;
          ctx.strokeStyle = c;
          ctx.lineWidth = b.kind === 'pellet' ? 2 : 3;
          ctx.lineCap = 'round';
          ctx.beginPath();
          ctx.moveTo(x, y);
          ctx.lineTo(x - b.vx * trail * ts, y - b.vy * trail * ts);
          ctx.stroke();
          const s = (b.kind === 'pellet' ? 0.22 : 0.32) * ts;
          ctx.globalAlpha = 1;
          ctx.drawImage(glowSprite(c), x - s, y - s, s * 2, s * 2);
        }
      }
    }
    ctx.globalCompositeOperation = 'source-over';
    ctx.globalAlpha = 1;
  }

  // ---------------------------------------------------------------------------
  // Tanks: a silhouette per chassis, scaled to the real hitbox
  // ---------------------------------------------------------------------------

  private drawTank(t: TankView, m: RenderMeta, th: Thought | null, focused: boolean, tick: number) {
    const ctx = this.ctx;
    const ts = this.ts;
    const R = t.spec.radius * ts;
    const color = m.color;
    const x = t.x * ts;
    const y = t.y * ts;
    ctx.save();
    ctx.translate(x, y);
    if (!t.alive) {
      ctx.rotate(t.heading);
      ctx.globalAlpha = 0.9;
      hull(ctx, t.spec.weapon, R, '#16121c', '#2b2433');
      ctx.strokeStyle = rgba(color, 0.5);
      ctx.lineWidth = 1.5;
      ctx.stroke();
      ctx.globalCompositeOperation = 'lighter';
      ctx.globalAlpha = 0.3 + 0.25 * hrand(tick >> 2, t.id);
      ctx.drawImage(glowSprite('#ff3d00', 0), -R * 0.6, -R * 0.6, R * 1.2, R * 1.2);
      ctx.restore();
      return;
    }
    // Neon under-glow (bigger for the boss).
    ctx.globalCompositeOperation = 'lighter';
    ctx.globalAlpha = t.boss ? 0.65 + 0.2 * Math.sin(tick / 5) : 0.45;
    const gs = R * (t.boss ? 3.6 : 2.8);
    ctx.drawImage(glowSprite(t.boss ? '#ff3131' : color, 0), -gs, -gs, gs * 2, gs * 2);
    ctx.globalCompositeOperation = 'source-over';
    ctx.globalAlpha = 1;
    if (focused) {
      ctx.strokeStyle = color;
      ctx.lineWidth = 2;
      ctx.setLineDash([4, 4]);
      ctx.lineDashOffset = tick / 2;
      ctx.beginPath();
      ctx.arc(0, 0, R + 0.28 * ts, 0, TAU);
      ctx.stroke();
      ctx.setLineDash([]);
    }
    // Hull.
    ctx.save();
    ctx.rotate(t.heading);
    // Treads.
    ctx.fillStyle = '#07060b';
    const tw = R * 0.32;
    ctx.fillRect(-R * 1.05, -R - tw * 0.2, R * 2.1, tw);
    ctx.fillRect(-R * 1.05, R - tw * 0.8, R * 2.1, tw);
    ctx.fillStyle = rgba(color, 0.35);
    const off = ((t.x + t.y) * 6) % 1;
    for (let k = -3; k <= 3; k++) {
      const tx = (k + off) * R * 0.3;
      ctx.fillRect(tx, -R - tw * 0.2, 1.2, tw);
      ctx.fillRect(tx, R - tw * 0.8, 1.2, tw);
    }
    hull(ctx, t.spec.weapon, R, tint(color, -0.45), color);
    ctx.strokeStyle = tint(color, 0.55);
    ctx.lineWidth = Math.max(1.2, R * 0.09);
    ctx.stroke();
    if (t.spec.armor > 0) {
      // Frontal armour plate.
      ctx.strokeStyle = '#e0ffff';
      ctx.lineWidth = Math.max(2, R * 0.18 * (t.spec.armor / 0.3));
      ctx.beginPath();
      ctx.arc(0, 0, R * 0.95, -0.9, 0.9);
      ctx.stroke();
    }
    ctx.restore();
    // Turret.
    ctx.save();
    ctx.rotate(t.turret);
    turret(ctx, t.spec.weapon, R, color, t.charge > 0);
    ctx.restore();
    if (t.boss) {
      ctx.font = `${Math.round(R * 0.9)}px system-ui`;
      ctx.textAlign = 'center';
      ctx.textBaseline = 'middle';
      ctx.fillText('👑', 0, -R * 1.5);
    }
    if (t.jammed > 0) {
      ctx.globalCompositeOperation = 'lighter';
      ctx.strokeStyle = '#7df9ff';
      ctx.lineWidth = 1.5;
      ctx.beginPath();
      for (let k = 0; k < 5; k++) {
        const a0 = hrand(tick, t.id, k) * TAU;
        ctx.moveTo(Math.cos(a0) * R * 0.3, Math.sin(a0) * R * 0.3);
        ctx.lineTo(Math.cos(a0 + 0.5) * R * 1.3, Math.sin(a0 + 0.5) * R * 1.3);
      }
      ctx.stroke();
      ctx.globalCompositeOperation = 'source-over';
    }
    ctx.restore();

    // HP bar + name tag.
    const by = y - R - 0.36 * ts;
    const w = Math.max(0.9 * ts, R * 2.2);
    const frac = Math.max(0, t.hp / t.spec.maxHp);
    ctx.fillStyle = '#000000b0';
    ctx.fillRect(x - w / 2 - 1, by - 1, w + 2, 6);
    ctx.fillStyle = frac > 0.5 ? '#39ff14' : frac > 0.25 ? '#ffe600' : '#ff3131';
    ctx.fillRect(x - w / 2, by, w * frac, 4);
    ctx.fillStyle = '#000';
    for (let k = 1; k < 5; k++) ctx.fillRect(x - w / 2 + (w * k) / 5, by, 1, 4);
    const small = ts < 24;
    const fs = small ? 10 : 11;
    const label = t.jammed > 0 ? `${m.name} · ▓JAMMED▓` : th?.state && (!small || focused) ? `${m.name} · ${th.state}` : m.name;
    pill(ctx, label, x, Math.max(fs + 2, by - fs / 2 - 4), t.jammed > 0 ? '#7df9ff' : color, fs);
  }

  // ---------------------------------------------------------------------------
  // Stateless, scrub-safe effects (derived from the last ~30 frames of events)
  // ---------------------------------------------------------------------------

  private drawEffects(frames: Frame[], index: number, meta: RenderMeta[], map: ArenaMap) {
    const ctx = this.ctx;
    const ts = this.ts;
    for (let i = Math.max(0, index - 30); i <= index; i++) {
      const age = index - i;
      for (const e of frames[i].events) {
        if (e.type === 'kill') {
          const t = frames[i].tanks[e.victim];
          const r = (t.spec.radius + age * 0.12) * ts;
          ctx.globalAlpha = Math.max(0, 1 - age / 30);
          ctx.strokeStyle = meta[e.victim]?.color ?? '#fff';
          ctx.lineWidth = 4 * (1 - age / 30) + 1;
          ctx.beginPath();
          ctx.arc(t.x * ts, t.y * ts, r, 0, TAU);
          ctx.stroke();
          if (age < 26) pill(ctx, e.cause === 'zone' ? 'ZONED' : e.cause === 'meteor' ? 'METEOR' : 'K.O.', t.x * ts, (t.y - 1.1 - age * 0.02) * ts, '#ff3131', 13);
          ctx.globalAlpha = 1;
        } else if (e.type === 'beam' && age < 10) {
          const k = 1 - age / 10;
          ctx.save();
          ctx.globalCompositeOperation = 'lighter';
          ctx.lineCap = 'round';
          ctx.strokeStyle = '#ff3131';
          ctx.globalAlpha = 0.35 * k;
          ctx.lineWidth = 0.5 * ts * k + 2;
          ctx.beginPath();
          ctx.moveTo(e.x0 * ts, e.y0 * ts);
          ctx.lineTo(e.x1 * ts, e.y1 * ts);
          ctx.stroke();
          ctx.strokeStyle = '#ffffff';
          ctx.globalAlpha = k;
          ctx.lineWidth = 0.12 * ts * k + 1;
          ctx.stroke();
          ctx.restore();
        } else if (e.type === 'blast' && age < 14) {
          ctx.globalAlpha = 1 - age / 14;
          ctx.strokeStyle = '#ffb800';
          ctx.lineWidth = 3;
          ctx.beginPath();
          ctx.arc(e.x * ts, e.y * ts, e.radius * ts * (0.4 + age / 14), 0, TAU);
          ctx.stroke();
          ctx.globalAlpha = 1;
        } else if (e.type === 'emp' && age < 24) {
          const k = age / 24;
          ctx.save();
          ctx.globalCompositeOperation = 'lighter';
          ctx.strokeStyle = '#00e5ff';
          ctx.globalAlpha = 1 - k;
          ctx.lineWidth = 6 * (1 - k) + 1;
          ctx.beginPath();
          // Jagged electric ring.
          for (let s = 0; s <= 40; s++) {
            const a = (s / 40) * TAU;
            const rr = e.radius * ts * k * (0.92 + 0.16 * hrand(e.tick + age, s));
            const px = e.x * ts + Math.cos(a) * rr;
            const py = e.y * ts + Math.sin(a) * rr;
            if (s) ctx.lineTo(px, py);
            else ctx.moveTo(px, py);
          }
          ctx.stroke();
          ctx.restore();
          if (age < 20) pill(ctx, 'EMP!', e.x * ts, (e.y - 1.2) * ts, '#00e5ff', 13);
        } else if (e.type === 'hit' && e.weapon !== 'flamer' && e.weapon !== 'zone' && age < 22) {
          const t = frames[i].tanks[e.victim];
          ctx.globalAlpha = 1 - age / 22;
          ctx.font = `800 ${e.damage >= 20 ? 15 : 12}px system-ui`;
          ctx.textAlign = 'center';
          ctx.lineWidth = 3;
          ctx.strokeStyle = '#000';
          const txt = e.armored ? `-${Math.round(e.damage)} ⛨` : `-${Math.round(e.damage)}`;
          const px = (t.x + (hrand(e.tick, e.victim) - 0.5) * 0.6) * ts;
          const py = (t.y - 0.6 - age * 0.04) * ts;
          ctx.strokeText(txt, px, py);
          ctx.fillStyle = e.armored ? '#7df9ff' : '#ffe600';
          ctx.fillText(txt, px, py);
          ctx.globalAlpha = 1;
        } else if (e.type === 'pickup' && age < 24) {
          const t = frames[i].tanks[e.tank];
          ctx.globalAlpha = 1 - age / 24;
          pill(ctx, e.kind === 'emp' ? '⚡ EMP' : `+${Math.round(e.healed)} HP`, t.x * ts, (t.y - 1 - age * 0.03) * ts, e.kind === 'emp' ? '#00e5ff' : '#39ff14', 12);
          ctx.globalAlpha = 1;
        } else if (e.type === 'charge' && age < 15) {
          const t = frames[i].tanks[e.tank];
          if (t.alive) pill(ctx, 'CHARGING', t.x * ts, (t.y + t.spec.radius + 0.55) * ts, '#ff3131', 10);
        }
      }
    }
    void map;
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
    ctx.fillStyle = '#07040fee';
    ctx.strokeStyle = color;
    ctx.shadowColor = color;
    ctx.shadowBlur = 10;
    ctx.lineWidth = 1.5;
    roundRect(ctx, x, y, w, h, 8);
    ctx.fill();
    ctx.stroke();
    ctx.shadowBlur = 0;
    ctx.fillStyle = '#f1eaff';
    lines.forEach((l, i) => ctx.fillText(l, x + 8, y + 18 + i * 15));
    ctx.restore();
  }
}

// ---------------------------------------------------------------------------
// Helpers
// ---------------------------------------------------------------------------

function eventSalt(e: GameEvent): number {
  switch (e.type) {
    case 'shot':
      return e.bullet * 7 + e.tank;
    case 'hit':
      return e.victim * 13 + e.shooter;
    case 'kill':
      return e.victim * 101;
    case 'bounce':
      return e.bullet * 3;
    case 'crateHit':
    case 'crateBreak':
      return e.tile;
    default:
      return 1;
  }
}

/** Mortar shells fly in an arc: height in tiles at flight progress t. */
function mortarLift(b: BulletView): number {
  return Math.sin(Math.PI * (b.t ?? 0)) * 1.6;
}

function lerpAngle(a: number, b: number, k: number): number {
  let d = b - a;
  while (d > Math.PI) d -= TAU;
  while (d < -Math.PI) d += TAU;
  return a + d * k;
}

function lerpTank(t: TankView, n: TankView | undefined, a: number): TankView {
  if (!n || a <= 0 || !t.alive || !n.alive) return t;
  return { ...t, x: t.x + (n.x - t.x) * a, y: t.y + (n.y - t.y) * a, heading: lerpAngle(t.heading, n.heading, a), turret: lerpAngle(t.turret, n.turret, a) };
}

function rayToWall(map: ArenaMap, walls: Uint8Array, x: number, y: number, ang: number, max: number) {
  const dx = Math.cos(ang) * 0.2;
  const dy = Math.sin(ang) * 0.2;
  let px = x;
  let py = y;
  for (let d = 0; d < max; d += 0.2) {
    const c = Math.floor(px + dx);
    const r = Math.floor(py + dy);
    if (c < 0 || r < 0 || c >= map.cols || r >= map.rows || walls[r * map.cols + c]) break;
    px += dx;
    py += dy;
  }
  return { x: px, y: py };
}

/** Hull outline per weapon family (path left open for the caller to fill/stroke). */
function hull(ctx: CanvasRenderingContext2D, weapon: string, R: number, fill: string, top: string) {
  ctx.beginPath();
  switch (weapon) {
    case 'ricochet': // Pathfinder: sleek arrowhead
      ctx.moveTo(R * 1.15, 0);
      ctx.lineTo(-R * 0.8, -R * 0.85);
      ctx.lineTo(-R * 0.45, 0);
      ctx.lineTo(-R * 0.8, R * 0.85);
      break;
    case 'shotgun': // Bulwark: a wide brick
      ctx.rect(-R * 0.9, -R * 0.8, R * 1.8, R * 1.6);
      break;
    case 'homing': // Tesla: disc with coil nubs
      ctx.arc(0, 0, R * 0.82, 0, TAU);
      break;
    case 'laser': // Seer: diamond
      ctx.moveTo(R * 1.05, 0);
      ctx.lineTo(0, -R * 0.8);
      ctx.lineTo(-R * 0.9, 0);
      ctx.lineTo(0, R * 0.8);
      break;
    case 'mortar': // Mutant: hexagon
      for (let k = 0; k < 6; k++) {
        const a = (k / 6) * TAU;
        if (k) ctx.lineTo(Math.cos(a) * R * 0.88, Math.sin(a) * R * 0.88);
        else ctx.moveTo(Math.cos(a) * R * 0.88, Math.sin(a) * R * 0.88);
      }
      break;
    case 'flamer': // Berserker: spiked octagon
      for (let k = 0; k < 16; k++) {
        const a = (k / 16) * TAU;
        const r = k % 2 ? R * 0.72 : R * (Math.abs(Math.cos(a)) > 0.7 && Math.cos(a) > 0 ? 1.12 : 0.92);
        if (k) ctx.lineTo(Math.cos(a) * r, Math.sin(a) * r);
        else ctx.moveTo(Math.cos(a) * r, Math.sin(a) * r);
      }
      break;
    case 'chaos': // Junker: lumpy scrap
      for (let k = 0; k < 9; k++) {
        const a = (k / 9) * TAU;
        const r = R * (0.7 + 0.25 * hrand(k, 77));
        if (k) ctx.lineTo(Math.cos(a) * r, Math.sin(a) * r);
        else ctx.moveTo(Math.cos(a) * r, Math.sin(a) * r);
      }
      break;
    default: // Standard v1 tank
      roundRectPath(ctx, -R * 0.9, -R * 0.68, R * 1.8, R * 1.36, R * 0.2);
  }
  ctx.closePath();
  const g = ctx.createLinearGradient(0, -R, 0, R);
  g.addColorStop(0, top);
  g.addColorStop(1, fill);
  ctx.fillStyle = g;
  ctx.fill();
  if (weapon === 'homing') {
    ctx.save();
    ctx.fillStyle = top;
    for (let k = 0; k < 4; k++) {
      const a = (k / 4) * TAU + Math.PI / 4;
      ctx.beginPath();
      ctx.arc(Math.cos(a) * R * 0.85, Math.sin(a) * R * 0.85, R * 0.18, 0, TAU);
      ctx.fill();
    }
    ctx.restore();
    ctx.beginPath();
    ctx.arc(0, 0, R * 0.82, 0, TAU);
  }
}

function turret(ctx: CanvasRenderingContext2D, weapon: string, R: number, color: string, charging: boolean) {
  const light = '#f4f0ff';
  ctx.fillStyle = light;
  switch (weapon) {
    case 'ricochet':
      ctx.fillRect(0, -R * 0.09, R * 1.5, R * 0.18);
      ctx.fillStyle = color;
      ctx.fillRect(R * 1.2, -R * 0.16, R * 0.3, R * 0.32);
      break;
    case 'shotgun':
      ctx.fillRect(0, -R * 0.3, R * 1.1, R * 0.6);
      ctx.fillStyle = '#000';
      for (let k = -2; k <= 2; k++) ctx.fillRect(R * 0.95, k * R * 0.11 - R * 0.04, R * 0.15, R * 0.08);
      break;
    case 'homing':
      ctx.fillRect(R * 0.1, -R * 0.38, R * 0.9, R * 0.26);
      ctx.fillRect(R * 0.1, R * 0.12, R * 0.9, R * 0.26);
      break;
    case 'laser':
      ctx.fillRect(0, -R * 0.07, R * 1.9, R * 0.14);
      ctx.fillStyle = charging ? '#ff3131' : color;
      ctx.fillRect(R * 0.5, -R * 0.14, R * 0.25, R * 0.28);
      ctx.fillRect(R * 1.1, -R * 0.14, R * 0.25, R * 0.28);
      break;
    case 'mortar':
      ctx.fillRect(0, -R * 0.26, R * 0.85, R * 0.52);
      ctx.fillStyle = '#000';
      ctx.beginPath();
      ctx.arc(R * 0.85, 0, R * 0.2, 0, TAU);
      ctx.fill();
      break;
    case 'flamer':
      ctx.beginPath();
      ctx.moveTo(0, -R * 0.15);
      ctx.lineTo(R * 1.1, -R * 0.28);
      ctx.lineTo(R * 1.1, R * 0.28);
      ctx.lineTo(0, R * 0.15);
      ctx.fill();
      ctx.fillStyle = '#ff6a00';
      ctx.fillRect(R * 1.0, -R * 0.2, R * 0.12, R * 0.4);
      break;
    case 'chaos':
      ctx.fillRect(0, -R * 0.12, R * 1.2, R * 0.24);
      ctx.fillStyle = color;
      ctx.fillRect(R * 0.4, -R * 0.22, R * 0.2, R * 0.44);
      break;
    default:
      ctx.fillRect(0, -R * 0.12, R * 1.4, R * 0.24);
  }
  ctx.fillStyle = tint(color, -0.25);
  ctx.beginPath();
  ctx.arc(0, 0, R * 0.42, 0, TAU);
  ctx.fill();
  ctx.strokeStyle = light;
  ctx.lineWidth = Math.max(1, R * 0.08);
  ctx.stroke();
  ctx.fillStyle = color;
  ctx.beginPath();
  ctx.arc(0, 0, R * 0.16, 0, TAU);
  ctx.fill();
}

function pill(ctx: CanvasRenderingContext2D, text: string, x: number, y: number, color: string, fs: number) {
  ctx.font = `700 ${fs}px system-ui`;
  ctx.textAlign = 'center';
  ctx.textBaseline = 'alphabetic';
  const w = ctx.measureText(text).width + 10;
  ctx.fillStyle = '#05020acc';
  roundRect(ctx, x - w / 2, y - fs + 1, w, fs + 4, 4);
  ctx.fill();
  ctx.strokeStyle = rgba(color, 0.7);
  ctx.lineWidth = 1;
  ctx.stroke();
  ctx.fillStyle = color;
  ctx.fillText(text, x, y + 1);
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

function roundRectPath(ctx: CanvasRenderingContext2D, x: number, y: number, w: number, h: number, r: number) {
  ctx.moveTo(x + r, y);
  ctx.arcTo(x + w, y, x + w, y + h, r);
  ctx.arcTo(x + w, y + h, x, y + h, r);
  ctx.arcTo(x, y + h, x, y, r);
  ctx.arcTo(x, y, x + w, y, r);
}

function roundRect(ctx: CanvasRenderingContext2D, x: number, y: number, w: number, h: number, r: number) {
  ctx.beginPath();
  roundRectPath(ctx, x, y, w, h, r);
  ctx.closePath();
}

function diamond(ctx: CanvasRenderingContext2D, x: number, y: number, r: number, color: string) {
  ctx.fillStyle = color;
  ctx.beginPath();
  ctx.moveTo(x, y - r);
  ctx.lineTo(x + r, y);
  ctx.lineTo(x, y + r);
  ctx.lineTo(x - r, y);
  ctx.closePath();
  ctx.fill();
}

function arrow(ctx: CanvasRenderingContext2D, x0: number, y0: number, x1: number, y1: number, color: string, width: number) {
  const a = Math.atan2(y1 - y0, x1 - x0);
  ctx.strokeStyle = color;
  ctx.fillStyle = color;
  ctx.lineWidth = width;
  ctx.lineCap = 'round';
  ctx.beginPath();
  ctx.moveTo(x0, y0);
  ctx.lineTo(x1, y1);
  ctx.stroke();
  ctx.beginPath();
  ctx.moveTo(x1 + Math.cos(a) * 2, y1 + Math.sin(a) * 2);
  ctx.lineTo(x1 - Math.cos(a - 0.45) * 9, y1 - Math.sin(a - 0.45) * 9);
  ctx.lineTo(x1 - Math.cos(a + 0.45) * 9, y1 - Math.sin(a + 0.45) * 9);
  ctx.closePath();
  ctx.fill();
}

/** Rotating bracket reticle. */
function reticle(ctx: CanvasRenderingContext2D, x: number, y: number, r: number, color: string, spin: number) {
  ctx.strokeStyle = color;
  ctx.lineWidth = 1.8;
  ctx.beginPath();
  for (let k = 0; k < 4; k++) {
    const a = spin + (k * Math.PI) / 2;
    ctx.moveTo(x + Math.cos(a - 0.45) * r, y + Math.sin(a - 0.45) * r);
    ctx.arc(x, y, r, a - 0.45, a + 0.45);
  }
  ctx.stroke();
  ctx.fillStyle = color;
  ctx.beginPath();
  ctx.arc(x, y, 2, 0, TAU);
  ctx.fill();
}
