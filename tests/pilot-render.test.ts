import { readdirSync, readFileSync } from 'node:fs';
import { join } from 'node:path';
import { describe, expect, it } from 'vitest';
import { getBrain } from '../src/brains';
import { livePilot, replayPilot, type PilotInput, type PilotLog } from '../src/brains/human';
import { Match } from '../src/engine/match';
import type { Chassis } from '../src/engine/types';
import { CHASSIS } from '../src/engine/weapons';
import { getPreset } from '../src/modes/presets';
import { hrand, Particles, PK } from '../src/ui/fx';

/** A 2D context that accepts every call (enough to execute the renderer headlessly). */
function fakeCtx(): CanvasRenderingContext2D {
  const grad = { addColorStop: () => undefined };
  const target: Record<string, unknown> = {
    createRadialGradient: () => grad,
    createLinearGradient: () => grad,
    measureText: (s: string) => ({ width: s.length * 6 }),
  };
  return new Proxy(target, {
    get: (t, k: string) => (k in t ? t[k] : () => undefined),
    set: (t, k: string, v) => ((t[k] = v), true),
  }) as unknown as CanvasRenderingContext2D;
}
function fakeCanvas() {
  const ctx = fakeCtx();
  return { width: 0, height: 0, clientWidth: 384, style: { setProperty: () => undefined }, getContext: () => ctx, getBoundingClientRect: () => ({ left: 0, top: 0, width: 384, height: 256 }) };
}

describe('Pilot (human vs algorithm)', () => {
  /** A scripted "human": drives toward the enemy, aims at it, holds the trigger. */
  function playLive(seed: number, chassis: Chassis = CHASSIS.bulwark) {
    const input: PilotInput = { dx: 0, dy: 0, aim: null, fire: false };
    const log: PilotLog = [];
    const m = new Match({ seed, entrants: [{ factory: livePilot(input, log, chassis), chassis }, { factory: getBrain('sentinel') }] });
    while (!m.over) {
      const me = m.tanks[0];
      const foe = m.tanks[1];
      const dx = foe.x - me.x;
      const dy = foe.y - me.y;
      const l = Math.sqrt(dx * dx + dy * dy) || 1;
      // The "hand" changes every 7 ticks, out of phase with the 10 Hz think rate, like a real thumb.
      if (m.tick % 7 === 0) Object.assign(input, { dx: dx / l, dy: dy / l, aim: { x: foe.x, y: foe.y }, fire: m.tick % 14 === 0 || l < 6 });
      m.step();
    }
    return { m, log };
  }

  it('drives, aims and fires a chosen chassis from sampled input', () => {
    const { m, log } = playLive(3);
    const me = m.tanks[0];
    expect(me.spec.name).toBe('Bulwark');
    expect(me.spec.weapon).toBe('shotgun');
    expect(me.stats.distance).toBeGreaterThan(3);
    expect(me.stats.shots).toBeGreaterThan(0);
    expect(log.length).toBeGreaterThan(10);
    expect(m.frames.length).toBe(0);
  });

  it('a logged human match replays bit-identically from (seed, opponents, input log)', () => {
    for (const seed of [3, 77]) {
      const { m, log } = playLive(seed, CHASSIS.mutant);
      const r = new Match({ seed, entrants: [{ factory: replayPilot(log, CHASSIS.mutant), chassis: CHASSIS.mutant }, { factory: getBrain('sentinel') }] }).run();
      expect(r.hash).toBe(m.result!.hash);
      expect(r.ticks).toBe(m.result!.ticks);
    }
  });
});

describe('Render-only effects', () => {
  it('hrand is deterministic and in [0, 1)', () => {
    const a = Array.from({ length: 2000 }, (_, i) => hrand(i, 7, 3));
    const b = Array.from({ length: 2000 }, (_, i) => hrand(i, 7, 3));
    expect(a).toEqual(b);
    expect(Math.min(...a)).toBeGreaterThanOrEqual(0);
    expect(Math.max(...a)).toBeLessThan(1);
    const mean = a.reduce((s, x) => s + x, 0) / a.length;
    expect(mean).toBeGreaterThan(0.45);
    expect(mean).toBeLessThan(0.55);
  });

  it('the particle pool is capped and particles expire', () => {
    const p = new Particles(100);
    for (let k = 0; k < 20; k++) p.burst(PK.Spark, 30, 5, 5, 0.2, 10, 0.1, '#fff', k);
    expect(p.n).toBe(100);
    p.update(5);
    expect(p.n).toBeLessThanOrEqual(100);
    p.update(30);
    expect(p.n).toBe(0);
    p.budget = 0.25;
    p.burst(PK.Glow, 40, 0, 0, 0.1, 10, 0.2, '#f0f', 1);
    expect(p.n).toBe(10);
  });

  it('simulation code never imports the UI / effects layer', () => {
    const offenders: string[] = [];
    for (const d of ['src/engine', 'src/brains', 'src/modes', 'src/narrate']) {
      for (const f of readdirSync(d)) {
        if (!f.endsWith('.ts')) continue;
        const src = readFileSync(join(d, f), 'utf8');
        if (/from '\.\.\/ui\//.test(src) || /document\.|window\.|requestAnimationFrame|performance\.now/.test(src)) offenders.push(`${d}/${f}`);
      }
    }
    expect(offenders).toEqual([]);
  });

  it('rendering every frame of a match (all effects, scrubbing, kill-cam) leaves the recording untouched', async () => {
    const g = globalThis as Record<string, unknown>;
    g.window ??= { devicePixelRatio: 2.5 };
    g.document ??= { createElement: () => fakeCanvas() };
    const { ArenaRenderer } = await import('../src/ui/render');
    for (const rules of ['standard', 'koth', 'boss']) {
      const entrants = ['vendetta', 'oracle', 'magnet', 'darwin', 'ariadne', 'sentinel', 'monkey'].map((id) => ({ factory: getBrain(id) }));
      const m = new Match({ seed: 99, entrants, config: getPreset(rules).config, record: true });
      const res = m.run();
      const before = JSON.stringify(m.frames);
      const r = new ArenaRenderer(fakeCanvas() as unknown as HTMLCanvasElement);
      const meta = m.tanks.map((t) => ({ name: t.name, color: getBrain(t.brainId).color }));
      const opts = { paths: true, aim: true, forces: true, ghosts: true, bubbles: 'all' as const };
      for (let i = 0; i < m.frames.length; i++) r.draw(m.map, m.frames, i, meta, opts, i % 50 === 0 ? 1 : null, { dt: 1, alpha: 0.5, motion: true, camera: i > m.frames.length - 40 ? { x: 5, y: 5, zoom: 1.9 } : null });
      // Scrub backwards and jump around.
      for (const i of [10, 400, 3, m.frames.length - 1]) r.draw(m.map, m.frames, Math.min(i, m.frames.length - 1), meta, opts, null);
      expect(JSON.stringify(m.frames)).toBe(before);
      // And the simulation result does not depend on having been rendered.
      expect(new Match({ seed: 99, entrants, config: getPreset(rules).config }).run().hash).toBe(res.hash);
    }
  });
});
