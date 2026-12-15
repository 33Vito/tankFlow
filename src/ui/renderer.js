/**
 * Decoupled Hyper-Neon Canvas 2D Arena Renderer for tankFlow: OVERDRIVE.
 * - Strictly presentation-only: reads immutable TickSnapshots, MindRayOverlays, and tick events;
 *   NEVER feeds back into simulation state or determinism.
 * - ZERO `ctx.shadowBlur` in the hot render loop: uses pre-baked offscreen additive glow sprites
 *   (`glowAtlas.js`), dual-pass additive laser tubes, and an offscreen dirty-patched static arena cache.
 * - Renders all 6 asymmetric Overdrive archetypes + Apex Boss Dreadnought, all 7 weapon types,
 *   all 6 specials, 5 power-ups, 4 animated arena hazards, all 5 game mode objects, mutator FX,
 *   ring-buffered particles & debris, render-only Kill-Cam slow-mo zoom, and Hype Announcer banners.
 */

import {
  ARENA_HEIGHT,
  ARENA_WIDTH,
  BRICK_MAX_HP,
  TANK_RADIUS,
  TICK_RATE,
  TILE_BRICK,
  TILE_CONVEYOR_E,
  TILE_CONVEYOR_N,
  TILE_CONVEYOR_S,
  TILE_CONVEYOR_W,
  TILE_EMP_FLOOR,
  TILE_LAVA,
  TILE_STEEL,
  TILE_TELEPORT_A,
  TILE_TELEPORT_B,
} from '../core/constants.js';
import { ARCHETYPE_REGISTRY } from '../core/archetypes.js';
import {
  hexToRgba,
  collectMindRayIntentLabels,
  renderMindRayUnderlay,
  roundedRectPath,
} from './mindRayRenderer.js';
import { createGlowAtlas } from './glowAtlas.js';
import { getBrainExplainer } from './explainers.js';
import { drawCanvasIcon } from './icons.js';
import { createOverlayFocusContext, layoutAndRenderLabels } from './labelLayout.js';

/**
 * Lightweight cosmetic PRNG strictly for presentation particles/debris (never touches sim).
 */
function createCosmeticRng(seed = 42071) {
  let s = seed >>> 0;
  return () => {
    s = (Math.imul(s, 1664525) + 1013904223) >>> 0;
    return s / 4294967296;
  };
}

/**
 * Resolve saturated 3-stop neon palette for any tank snapshot.
 */
function resolveTankPalette(tank) {
  const arch = ARCHETYPE_REGISTRY[tank.strategyId];
  if (arch && tank.archetypeId !== 'standard') {
    return arch.palette;
  }
  const c = tank.color || '#00F5FF';
  return { primary: c, core: '#FFFFFF', halo: c, accent: c };
}

/**
 * Create the OVERDRIVE Canvas 2D renderer bound to a target <canvas> element.
 * @param {HTMLCanvasElement} canvas
 */
export function createArenaRenderer(canvas) {
  const ctx = canvas.getContext('2d', { alpha: false });
  if (!ctx) {
    throw new Error('Could not initialize 2D canvas context');
  }

  const glowAtlas = createGlowAtlas();
  const isCoarsePointer =
    typeof window !== 'undefined' &&
    typeof window.matchMedia === 'function' &&
    window.matchMedia('(pointer: coarse)').matches;
  const prefersReducedMotion = () =>
    typeof window !== 'undefined' &&
    typeof window.matchMedia === 'function' &&
    window.matchMedia('(prefers-reduced-motion: reduce)').matches;

  let logicalWidth = ARENA_WIDTH;
  let logicalHeight = ARENA_HEIGHT;
  let currentDpr = 1;
  let displayCssWidth = ARENA_WIDTH;
  let displayCssHeight = ARENA_HEIGHT;
  let scaleX = 1;
  let scaleY = 1;
  let animTime = 0;

  /** @type {{ snapshot: any, overlays: any, viewOptions: any } | null} */
  let lastRenderState = null;
  const fxRng = createCosmeticRng(918273);

  // Adaptive performance governor (degrades cosmetic FX smoothly if mobile frame time spikes)
  let emaFrameMs = 16.6;
  let perfTier = 0; // 0 = full, 1 = reduced, 2 = minimal

  // --- Offscreen Static Arena Cache (floor + grid + steel + bricks with dirty-tile patching) ---
  /** @type {HTMLCanvasElement | null} */
  let staticCanvas = null;
  /** @type {CanvasRenderingContext2D | null} */
  let staticCtx = null;
  let cachedArenaKey = '';
  /** @type {Uint8Array | null} */
  let cachedTiles = null;
  /** @type {Uint8Array | null} */
  let cachedBrickHp = null;

  // --- Ring-Buffered Particle Pool (zero per-frame GC allocations) ---
  const MAX_PARTICLES = isCoarsePointer ? 200 : 420;
  /** @type {{ active: boolean, kind: 'spark' | 'debris' | 'puff' | 'plate', x: number, y: number, vx: number, vy: number, life: number, maxLife: number, size: number, color: string, rot: number, vrot: number, drag: number }[]} */
  const particlePool = Array.from({ length: MAX_PARTICLES }, () => ({
    active: false,
    kind: 'spark',
    x: 0,
    y: 0,
    vx: 0,
    vy: 0,
    life: 0,
    maxLife: 1,
    size: 2,
    color: '#00F5FF',
    rot: 0,
    vrot: 0,
    drag: 0.94,
  }));
  let particleCursor = 0;

  function spawnParticle(opts) {
    if (perfTier >= 2 && opts.kind === 'puff') return;
    const p = particlePool[particleCursor];
    particleCursor = (particleCursor + 1) % MAX_PARTICLES;
    p.active = true;
    p.kind = opts.kind || 'spark';
    p.x = opts.x;
    p.y = opts.y;
    p.vx = opts.vx;
    p.vy = opts.vy;
    p.life = opts.life;
    p.maxLife = opts.life;
    p.size = opts.size;
    p.color = opts.color;
    p.rot = opts.rot ?? fxRng() * Math.PI * 2;
    p.vrot = opts.vrot ?? (fxRng() - 0.5) * 10;
    p.drag = opts.drag ?? 0.93;
  }

  // --- Secondary Transient FX Buffers (strictly capped) ---
  /** @type {Map<number, { x: number, y: number }[]>} */
  const bulletTrails = new Map();
  /** @type {Map<string, { x: number, y: number, ram: boolean }[]>} */
  const tankTrails = new Map();
  /** @type {{ x: number, y: number, radius: number, maxRadius: number, life: number, maxLife: number, color: string, lineWidth: number, kind?: string }[]} */
  let shockwaves = [];
  /** @type {{ x: number, y: number, angle: number, life: number, maxLife: number, color: string, scale: number }[]} */
  let muzzleFlashes = [];
  /** @type {{ x: number, y: number, text: string, color: string, life: number, maxLife: number, scale: number, vy: number }[]} */
  let floatingPops = [];
  /** @type {{ x: number, y: number, color: string, tick: number, name: string, radius: number }[]} */
  let craters = [];
  /** @type {{ fromX: number, fromY: number, toX: number, toY: number, color: string, life: number, maxLife: number, kind: 'blink' | 'portal' }[]} */
  let warpArcs = [];
  /** @type {Map<string, { main: number, left: number, right: number }>} */
  const barrelRecoil = new Map();

  // Screen shake & rim flash
  let shakeTime = 0;
  let shakeMaxTime = 0.25;
  let shakeIntensity = 0;
  let shakeDirX = 0;
  let shakeDirY = 0;
  let rimFlashLife = 0;
  let rimFlashColor = '#FF1744';
  let gridPulse = 0;

  // Render-only Kill-Cam Slow-Mo + Camera Zoom state
  let killCamEnabled = true;
  let killCamLife = 0;
  const KILLCAM_DURATION = 0.85;
  let killCamTargetX = ARENA_WIDTH / 2;
  let killCamTargetY = ARENA_HEIGHT / 2;
  let killCamAccent = '#00F5FF';
  let camZoom = 1;
  let camFocusX = ARENA_WIDTH / 2;
  let camFocusY = ARENA_HEIGHT / 2;

  // Hype Announcer Broadcast Banner state
  /** @type {{ headline: string, subline: string, color: string, icon: string | null, life: number, maxLife: number } | null} */
  let activeBanner = null;
  let firstBloodSeen = false;
  /** @type {Map<string, { count: number, lastTick: number }>} */
  const recentMultiKills = new Map();

  function triggerBanner(headline, subline, color, duration = 2.0, icon = null) {
    activeBanner = {
      headline,
      subline,
      color,
      icon,
      life: duration,
      maxLife: duration,
    };
  }

  function triggerKillCam(x, y, accentColor, headline, subline, icon = null) {
    triggerBanner(headline, subline, accentColor, 2.15, icon);
    if (!killCamEnabled || prefersReducedMotion()) return;
    killCamLife = KILLCAM_DURATION;
    killCamTargetX = x;
    killCamTargetY = y;
    killCamAccent = accentColor;
  }

  function triggerShake(intensity, duration = 0.24, dirX = 0, dirY = 0) {
    if (prefersReducedMotion()) return;
    if (intensity >= shakeIntensity || shakeTime <= 0.05) {
      shakeIntensity = Math.min(11, intensity);
      shakeTime = duration;
      shakeMaxTime = duration;
      shakeDirX = dirX;
      shakeDirY = dirY;
    }
    gridPulse = Math.min(1, gridPulse + intensity * 0.08);
  }

  function triggerRimFlash(color, life = 0.26) {
    if (prefersReducedMotion()) return;
    rimFlashColor = color;
    rimFlashLife = Math.max(rimFlashLife, life);
  }

  /**
   * Ensure internal canvas pixel buffer matches displayed CSS size * devicePixelRatio (capped at 3).
   */
  function ensureBackingResolution(width = logicalWidth, height = logicalHeight) {
    logicalWidth = width;
    logicalHeight = height;

    const rawDpr = Number(globalThis.devicePixelRatio) || 1;
    const dpr = Math.min(3, Math.max(1, rawDpr));

    const rect = canvas.getBoundingClientRect();
    const hasDisplaySize = rect.width > 0 && rect.height > 0;
    const cssW = hasDisplaySize ? rect.width : displayCssWidth || logicalWidth;
    const cssH = hasDisplaySize ? rect.height : displayCssHeight || logicalHeight;

    if (hasDisplaySize) {
      displayCssWidth = cssW;
      displayCssHeight = cssH;
    }

    const targetW = Math.max(1, Math.round(cssW * dpr));
    const targetH = Math.max(1, Math.round(cssH * dpr));

    let changed = false;
    if (canvas.width !== targetW || canvas.height !== targetH || currentDpr !== dpr) {
      canvas.width = targetW;
      canvas.height = targetH;
      currentDpr = dpr;
      changed = true;
    }

    scaleX = canvas.width / logicalWidth;
    scaleY = canvas.height / logicalHeight;
    return changed;
  }

  function getCompactLabelScale() {
    if (displayCssWidth > 0 && displayCssWidth < 500) {
      return Math.min(1.38, Math.max(1, 475 / displayCssWidth));
    }
    return 1;
  }

  function resetFx() {
    for (let i = 0; i < MAX_PARTICLES; i++) particlePool[i].active = false;
    bulletTrails.clear();
    tankTrails.clear();
    shockwaves = [];
    muzzleFlashes = [];
    floatingPops = [];
    craters = [];
    warpArcs = [];
    barrelRecoil.clear();
    shakeTime = 0;
    shakeIntensity = 0;
    rimFlashLife = 0;
    gridPulse = 0;
    killCamLife = 0;
    camZoom = 1;
    camFocusX = logicalWidth / 2;
    camFocusY = logicalHeight / 2;
    activeBanner = null;
    firstBloodSeen = false;
    recentMultiKills.clear();
    cachedArenaKey = '';
  }

  function syncCratersFromEvents(eventsUpToTick, snapshot) {
    craters = [];
    firstBloodSeen = false;
    recentMultiKills.clear();
    /** @type {Map<string, any>} */
    const tankMap = new Map();
    for (const t of snapshot.tanks) tankMap.set(t.id, t);
    for (let i = 0; i < eventsUpToTick.length; i++) {
      const ev = eventsUpToTick[i];
      if (ev.type === 'kill') firstBloodSeen = true;
      if (ev.type === 'elimination') {
        const tank = tankMap.get(ev.tankId);
        craters.push({
          x: ev.x,
          y: ev.y,
          color: tank?.color || '#FF1744',
          tick: ev.tick,
          name: tank?.name || ev.tankId,
          radius: tank?.radius || TANK_RADIUS,
        });
      }
    }
  }

  function pushPop(x, y, text, color, scale = 1, maxLife = 0.72) {
    if (floatingPops.length > 48) floatingPops.shift();
    floatingPops.push({
      x,
      y,
      text,
      color,
      life: maxLife,
      maxLife,
      scale,
      vy: -32 - fxRng() * 14,
    });
  }

  function pushShockwave(x, y, maxRadius, color, lineWidth = 2.8, maxLife = 0.38, kind = 'ring') {
    if (shockwaves.length > 36) shockwaves.shift();
    shockwaves.push({
      x,
      y,
      radius: 5,
      maxRadius,
      life: maxLife,
      maxLife,
      color,
      lineWidth,
      kind,
    });
  }

  /**
   * Ingest newly arrived simulation tick events to spawn particles, flashes, shockwaves,
   * damage pops, Hype Announcer banners, and Kill-Cam slow-mo cues.
   * @param {readonly any[]} tickEvents
   * @param {any} snapshot
   * @param {{ allowKillCam?: boolean }} [opts]
   */
  function ingestEvents(tickEvents, snapshot, opts = {}) {
    if (!tickEvents || tickEvents.length === 0) return;

    /** @type {Map<string, any>} */
    const tankMap = new Map();
    for (const t of snapshot.tanks) tankMap.set(t.id, t);
    const fxScale = perfTier === 0 ? 1 : perfTier === 1 ? 0.55 : 0.3;
    const allowKillCam = opts.allowKillCam !== false;

    for (let i = 0; i < tickEvents.length; i++) {
      const ev = tickEvents[i];

      if (ev.type === 'shot_fired') {
        const tank = tankMap.get(ev.tankId);
        const col = ev.jackpot ? '#FFD700' : tank?.color || '#00F5FF';
        const r = tank?.radius || TANK_RADIUS;
        const rec = barrelRecoil.get(ev.tankId) || { main: 0, left: 0, right: 0 };
        if (ev.weaponId === 'vulcan') {
          if (ev.barrelSide < 0) rec.left = 5.5;
          else rec.right = 5.5;
        } else {
          rec.main = ev.weaponId === 'mortar' ? 7.5 : 5.5;
        }
        barrelRecoil.set(ev.tankId, rec);

        const perp = ev.weaponId === 'vulcan' ? (ev.barrelSide || 1) * 5.5 : 0;
        const mx = ev.x + Math.cos(ev.angle) * (r + 7) - Math.sin(ev.angle) * perp;
        const my = ev.y + Math.sin(ev.angle) * (r + 7) + Math.cos(ev.angle) * perp;
        muzzleFlashes.push({
          x: mx,
          y: my,
          angle: ev.angle,
          life: ev.jackpot ? 0.16 : 0.11,
          maxLife: ev.jackpot ? 0.16 : 0.11,
          color: col,
          scale: ev.jackpot ? 1.55 : ev.weaponId === 'mortar' ? 1.35 : 1.0,
        });
        if (ev.jackpot) {
          pushPop(ev.x, ev.y - r - 12, 'JACKPOT 7×!', '#FFD700', 1.15, 0.85);
          pushShockwave(ev.x, ev.y, 44, '#FFD700', 2.6, 0.3);
        }
      } else if (ev.type === 'beam_fired') {
        const tank = tankMap.get(ev.tankId);
        const col = tank?.color || '#FF0099';
        triggerShake(3.2, 0.16);
        const count = Math.max(4, Math.round(12 * fxScale));
        for (let p = 0; p < count; p++) {
          const ang = fxRng() * Math.PI * 2;
          const spd = 60 + fxRng() * 180;
          spawnParticle({
            kind: 'spark',
            x: ev.x1,
            y: ev.y1,
            vx: Math.cos(ang) * spd,
            vy: Math.sin(ang) * spd,
            life: 0.28 + fxRng() * 0.2,
            size: 2.4,
            color: p % 2 === 0 ? '#FFE0F2' : col,
          });
        }
        pushShockwave(ev.x1, ev.y1, 34, col, 2.5, 0.26);
      } else if (ev.type === 'ricochet') {
        const tank = tankMap.get(ev.ownerId);
        const col = tank?.color || '#00F5FF';
        const count = Math.max(3, Math.round(7 * fxScale));
        for (let p = 0; p < count; p++) {
          const ang = fxRng() * Math.PI * 2;
          const spd = 65 + fxRng() * 150;
          spawnParticle({
            kind: 'spark',
            x: ev.x,
            y: ev.y,
            vx: Math.cos(ang) * spd,
            vy: Math.sin(ang) * spd,
            life: 0.22 + fxRng() * 0.14,
            size: 2.2,
            color: p % 2 === 0 ? '#E0FFFF' : col,
          });
        }
        pushShockwave(ev.x, ev.y, 18 + (ev.bounceCount || 1) * 5, col, 2.0, 0.2);
      } else if (ev.type === 'hit') {
        const attacker = tankMap.get(ev.attackerId);
        const col = ev.isJackpot
          ? '#FFD700'
          : ev.shieldAbsorbed > 0 && ev.shieldAbsorbed >= ev.damage * 0.5
            ? '#00E5FF'
            : attacker?.color || '#FFD700';
        const count = Math.max(3, Math.round((ev.damage >= 30 ? 12 : 7) * fxScale));
        for (let p = 0; p < count; p++) {
          const ang = fxRng() * Math.PI * 2;
          const spd = 55 + fxRng() * 175;
          spawnParticle({
            kind: 'spark',
            x: ev.x,
            y: ev.y,
            vx: Math.cos(ang) * spd,
            vy: Math.sin(ang) * spd,
            life: 0.22 + fxRng() * 0.22,
            size: 2 + fxRng() * 2,
            color: p % 3 === 0 ? '#ffffff' : col,
          });
        }
        const dmgInt = Math.max(1, Math.round(ev.damage));
        let label = `-${dmgInt}`;
        let popColor = ev.damage >= 32 ? '#FFD700' : '#FFFFFF';
        let popScale = ev.damage >= 32 ? 1.18 : 1.0;

        if (ev.blindSnipe) {
          label = `BLIND SNIPE -${dmgInt}!`;
          popColor = '#FF0099';
          popScale = 1.28;
        } else if ((ev.bounces || 0) >= 1) {
          label = `BANK ×${ev.bounces} -${dmgInt}!`;
          popColor = '#00F5FF';
          popScale = 1.24;
        } else if (ev.deflected) {
          label = `DEFLECT -${dmgInt}!`;
          popColor = '#39FF14';
          popScale = 1.22;
        } else if (ev.bullseye) {
          label = `DIRECT -${dmgInt}!`;
          popColor = '#FF1744';
          popScale = 1.22;
        } else if (ev.weapon === 'nitro-ram') {
          label = `RAM -${dmgInt}!`;
          popColor = '#FF6A00';
          popScale = 1.24;
        } else if (ev.shieldAbsorbed > 0 && ev.remainingShield > 0) {
          label = `SHIELD -${dmgInt}`;
          popColor = '#00E5FF';
        }
        pushPop(ev.x + (fxRng() - 0.5) * 14, ev.y - 14, label, popColor, popScale, 0.78);
      } else if (ev.type === 'wall_broken') {
        pushShockwave(ev.x, ev.y, 40, '#FF6A00', 2.6, 0.3);
        const count = Math.max(4, Math.round(14 * fxScale));
        for (let p = 0; p < count; p++) {
          const ang = fxRng() * Math.PI * 2;
          const spd = 45 + fxRng() * 185;
          spawnParticle({
            kind: 'debris',
            x: ev.x + (fxRng() - 0.5) * 20,
            y: ev.y + (fxRng() - 0.5) * 20,
            vx: Math.cos(ang) * spd,
            vy: Math.sin(ang) * spd,
            life: 0.4 + fxRng() * 0.42,
            size: 3.5 + fxRng() * 4.5,
            color: p % 3 === 0 ? '#FFD700' : p % 2 === 0 ? '#FF6A00' : '#9a3412',
            drag: 0.9,
          });
        }
      } else if (ev.type === 'mortar_impact' || ev.type === 'mine_detonated' || ev.type === 'meteor_impact') {
        const isMeteor = ev.type === 'meteor_impact';
        const rad = ev.blastRadius || ev.radius || 52;
        const primary = isMeteor ? '#FF3D00' : ev.type === 'mine_detonated' ? '#FF6A00' : '#FF1744';
        pushShockwave(ev.x, ev.y, rad * 1.25, primary, 3.8, 0.44);
        pushShockwave(ev.x, ev.y, rad * 0.72, '#FFD700', 2.4, 0.3);
        triggerShake(isMeteor ? 7.5 : 5.2, isMeteor ? 0.32 : 0.22);
        if (isMeteor) triggerRimFlash('#FF3D00', 0.2);

        const puffs = Math.max(3, Math.round(7 * fxScale));
        for (let p = 0; p < puffs; p++) {
          const ang = fxRng() * Math.PI * 2;
          const spd = 20 + fxRng() * 85;
          spawnParticle({
            kind: 'puff',
            x: ev.x + (fxRng() - 0.5) * 14,
            y: ev.y + (fxRng() - 0.5) * 14,
            vx: Math.cos(ang) * spd,
            vy: Math.sin(ang) * spd,
            life: 0.35 + fxRng() * 0.25,
            size: 18 + fxRng() * 18,
            color: p % 2 === 0 ? primary : '#FFD700',
            drag: 0.92,
          });
        }
        const sparks = Math.max(6, Math.round(18 * fxScale));
        for (let p = 0; p < sparks; p++) {
          const ang = fxRng() * Math.PI * 2;
          const spd = 70 + fxRng() * 220;
          spawnParticle({
            kind: p % 4 === 0 ? 'debris' : 'spark',
            x: ev.x,
            y: ev.y,
            vx: Math.cos(ang) * spd,
            vy: Math.sin(ang) * spd,
            life: 0.3 + fxRng() * 0.35,
            size: 2.5 + fxRng() * 3.5,
            color: p % 3 === 0 ? '#FFFFFF' : primary,
          });
        }
        if (ev.type === 'mine_detonated') {
          pushPop(ev.x, ev.y - 16, 'MINE BOOM!', '#FF6A00', 1.15, 0.85);
        } else if (isMeteor) {
          pushPop(ev.x, ev.y - 16, 'METEOR!', '#FF3D00', 1.2, 0.85);
        }
      } else if (ev.type === 'decoy_shattered') {
        pushShockwave(ev.x, ev.y, 40, '#BF00FF', 2.4, 0.32);
        pushPop(ev.x, ev.y - 14, 'FAKE!', '#FFD700', 1.18, 0.82);
        const count = Math.max(5, Math.round(14 * fxScale));
        for (let p = 0; p < count; p++) {
          const ang = fxRng() * Math.PI * 2;
          const spd = 50 + fxRng() * 170;
          spawnParticle({
            kind: 'spark',
            x: ev.x,
            y: ev.y,
            vx: Math.cos(ang) * spd,
            vy: Math.sin(ang) * spd,
            life: 0.28 + fxRng() * 0.24,
            size: 2.4,
            color: p % 2 === 0 ? '#BF00FF' : '#00F5FF',
          });
        }
      } else if (ev.type === 'ram_wall_bonk') {
        pushShockwave(ev.x, ev.y, 38, '#FFE100', 3.0, 0.3);
        pushPop(ev.x, ev.y - 18, 'STEEL BONK!', '#FFE100', 1.18, 0.9);
        triggerShake(4.2, 0.18);
        const count = Math.max(6, Math.round(16 * fxScale));
        for (let p = 0; p < count; p++) {
          const ang = fxRng() * Math.PI * 2;
          const spd = 80 + fxRng() * 210;
          spawnParticle({
            kind: 'spark',
            x: ev.x,
            y: ev.y,
            vx: Math.cos(ang) * spd,
            vy: Math.sin(ang) * spd,
            life: 0.25 + fxRng() * 0.25,
            size: 2.5,
            color: p % 2 === 0 ? '#FFFFFF' : '#FFE100',
          });
        }
      } else if (ev.type === 'special_used') {
        const tank = tankMap.get(ev.tankId);
        const col = tank?.color || '#00F5FF';
        if (ev.specialId === 'blink') {
          warpArcs.push({
            fromX: ev.fromX,
            fromY: ev.fromY,
            toX: ev.toX,
            toY: ev.toY,
            color: '#00F5FF',
            life: 0.42,
            maxLife: 0.42,
            kind: 'blink',
          });
          pushShockwave(ev.fromX, ev.fromY, 34, '#00F5FF', 2.4, 0.28);
          pushShockwave(ev.toX, ev.toY, 44, '#E0FFFF', 2.8, 0.34);
          pushPop(ev.toX, ev.toY - 18, 'BLINK!', '#00F5FF', 1.05, 0.65);
        } else if (ev.specialId === 'repulsor') {
          pushShockwave(ev.x, ev.y, ev.radius || 115, '#39FF14', 4.0, 0.42, 'repulsor');
          pushShockwave(ev.x, ev.y, (ev.radius || 115) * 0.65, '#EEFFDD', 2.2, 0.3);
          if ((ev.deflectedCount || 0) > 0) {
            pushPop(ev.x, ev.y - 20, `DEFLECT ×${ev.deflectedCount}!`, '#39FF14', 1.24, 0.9);
          } else {
            pushPop(ev.x, ev.y - 18, 'REPULSOR!', '#39FF14', 1.05, 0.65);
          }
        } else if (ev.specialId === 'sonar-emp') {
          pushShockwave(ev.x, ev.y, ev.revealRadius || 420, '#FF0099', 2.2, 0.65, 'sonar');
          pushShockwave(ev.x, ev.y, ev.empRadius || 180, '#00E5FF', 3.4, 0.44);
          pushPop(
            ev.x,
            ev.y - 20,
            (ev.empCount || 0) > 0 ? `EMP ×${ev.empCount}!` : 'SONAR PING!',
            '#FF0099',
            1.15,
            0.85
          );
        } else if (ev.specialId === 'nitro-ram') {
          pushShockwave(ev.x, ev.y, 48, '#FF6A00', 3.2, 0.3);
          pushPop(ev.x, ev.y - 20, 'NITRO RAM!', '#FFE100', 1.15, 0.75);
        } else if (ev.specialId === 'decoy') {
          pushShockwave(ev.x, ev.y, 50, '#BF00FF', 2.5, 0.32);
          pushPop(ev.x, ev.y - 18, 'DECOYS!', '#BF00FF', 1.08, 0.72);
        } else if (ev.specialId === 'mine-drop') {
          pushShockwave(ev.x, ev.y, 26, col, 2.0, 0.26);
        }
      } else if (ev.type === 'portal_warp') {
        const col = ev.kind === 'B' ? '#FF00E5' : '#00F5FF';
        warpArcs.push({
          fromX: ev.fromX,
          fromY: ev.fromY,
          toX: ev.toX,
          toY: ev.toY,
          color: col,
          life: 0.36,
          maxLife: 0.36,
          kind: 'portal',
        });
        pushShockwave(ev.fromX, ev.fromY, 34, col, 2.5, 0.28);
        pushShockwave(ev.toX, ev.toY, 38, '#FFFFFF', 2.6, 0.32);
        if (ev.entityType === 'tank') {
          pushPop(ev.toX, ev.toY - 18, 'WARP!', col, 1.08, 0.65);
        }
      } else if (ev.type === 'pickup_collected') {
        const colMap = {
          heal: '#10b981',
          overcharge: '#FFD700',
          shield: '#00E5FF',
          haste: '#39FF14',
          'mega-ammo': '#FF00E5',
        };
        const col = colMap[ev.kind] || '#00F5FF';
        pushShockwave(ev.x, ev.y, 46, col, 2.8, 0.36);
        pushPop(ev.x, ev.y - 14, ev.label || String(ev.kind).toUpperCase(), col, 1.12, 0.88);
      } else if (ev.type === 'kill_siphon') {
        const tk = tankMap.get(ev.tankId);
        if (tk) {
          pushShockwave(tk.x, tk.y, 44, '#39FF14', 2.6, 0.35);
          pushPop(tk.x, tk.y - 22, `SIPHON +${Math.round(ev.healed || 25)} HP`, '#39FF14', 1.12, 0.9);
        }
      } else if (ev.type === 'boss_enrage') {
        const boss = tankMap.get(ev.bossId);
        if (boss) {
          pushShockwave(boss.x, boss.y, 160, '#FF1744', 5.0, 0.62);
          pushShockwave(boss.x, boss.y, 110, '#FFD700', 3.4, 0.45);
        }
        triggerShake(8.5, 0.42);
        triggerRimFlash('#FF1744', 0.4);
        triggerBanner('BOSS PHASE 2 — ENRAGE!', `${boss?.name || 'APEX BOSS'} UNLEASHES BULLET-HELL NOVA`, '#FF1744', 2.5, 'hazard');
      } else if (ev.type === 'boss_nova') {
        pushShockwave(ev.x, ev.y, 92, '#FF0099', 3.5, 0.4);
        triggerShake(4.0, 0.18);
      } else if (ev.type === 'core_taken') {
        const tk = tankMap.get(ev.tankId);
        const col = ev.teamId === 'cyan' ? '#00F5FF' : '#FF1744';
        pushShockwave(ev.x, ev.y, 56, col, 3.2, 0.4);
        triggerBanner('CORE STOLEN!', `${tk?.name || ev.tankId} GRABS THE ${String(ev.coreTeam).toUpperCase()} CORE`, col, 1.85, 'bolt');
      } else if (ev.type === 'core_captured') {
        const tk = tankMap.get(ev.tankId);
        const col = ev.teamId === 'cyan' ? '#00F5FF' : '#FF1744';
        pushShockwave(ev.x, ev.y, 115, col, 4.4, 0.55);
        triggerShake(6.5, 0.32);
        triggerRimFlash(col, 0.32);
        const sc = ev.teamScores || { cyan: 0, crimson: 0 };
        triggerBanner(
          `${String(ev.teamId).toUpperCase()} CAPTURES!`,
          `${tk?.name || ev.tankId} SCORES • CYAN ${sc.cyan} — ${sc.crimson} CRIMSON`,
          col,
          2.4,
          'flag'
        );
      } else if (ev.type === 'hill_shifted') {
        pushShockwave(ev.x, ev.y, 96, '#00F5FF', 3.0, 0.46);
        triggerBanner('HILL SHIFTED!', 'NEW KING OF THE HILL ZONE ACTIVE', '#00F5FF', 1.8, 'crown');
      } else if (ev.type === 'supply_drop_landed') {
        pushShockwave(ev.x, ev.y, 64, '#FFD700', 3.2, 0.42);
        pushPop(ev.x, ev.y - 16, 'SUPPLY DROP!', '#FFD700', 1.2, 0.95);
      } else if (ev.type === 'world_surge') {
        triggerShake(5.0, 0.28);
        triggerRimFlash('#FF6A00', 0.3);
        triggerBanner(`WORLD SURGE: ${ev.label || 'OVERDRIVE'}!`, 'DETERMINISTIC ARENA ANOMALY', '#FF6A00', 2.2, 'bolt');
      } else if (ev.type === 'tank_respawned') {
        const tk = tankMap.get(ev.tankId);
        pushShockwave(ev.x, ev.y, 44, tk?.color || '#00F5FF', 2.6, 0.36);
        pushPop(ev.x, ev.y - 18, 'DEPLOYED', tk?.color || '#00F5FF', 1.0, 0.7);
      } else if (ev.type === 'elimination') {
        const victim = tankMap.get(ev.tankId);
        const killer = ev.killerId ? tankMap.get(ev.killerId) : null;
        const col = victim?.color || '#FF1744';
        const vRad = victim?.radius || TANK_RADIUS;
        const isBossDeath = Boolean(victim?.isBoss);

        craters.push({
          x: ev.x,
          y: ev.y,
          color: col,
          tick: ev.tick,
          name: victim?.name || ev.tankId,
          radius: vRad,
        });

        // Dual concentric shockwaves + white core flash
        pushShockwave(ev.x, ev.y, isBossDeath ? 150 : 78, col, isBossDeath ? 5 : 3.6, isBossDeath ? 0.65 : 0.5);
        pushShockwave(ev.x, ev.y, isBossDeath ? 96 : 48, '#FFFFFF', 2.4, 0.36);
        triggerShake(isBossDeath ? 10 : 6.4, isBossDeath ? 0.48 : 0.28);
        triggerRimFlash(col, isBossDeath ? 0.38 : 0.22);

        // 6 spinning glowing shattered hull plates
        const plates = isBossDeath ? 12 : 6;
        for (let p = 0; p < plates; p++) {
          const ang = (p * Math.PI * 2) / plates + (fxRng() - 0.5) * 0.4;
          const spd = 75 + fxRng() * 180;
          spawnParticle({
            kind: 'plate',
            x: ev.x,
            y: ev.y,
            vx: Math.cos(ang) * spd,
            vy: Math.sin(ang) * spd,
            life: 0.6 + fxRng() * 0.45,
            size: isBossDeath ? 9 + fxRng() * 5 : 6 + fxRng() * 3.5,
            color: p % 2 === 0 ? col : '#FFFFFF',
            vrot: (fxRng() - 0.5) * 16,
            drag: 0.92,
          });
        }
        // Additive plasma puffs + sparks
        const sparks = Math.max(8, Math.round((isBossDeath ? 38 : 22) * fxScale));
        for (let p = 0; p < sparks; p++) {
          const ang = fxRng() * Math.PI * 2;
          const spd = 60 + fxRng() * 255;
          spawnParticle({
            kind: p % 5 === 0 ? 'puff' : 'spark',
            x: ev.x,
            y: ev.y,
            vx: Math.cos(ang) * spd,
            vy: Math.sin(ang) * spd,
            life: 0.38 + fxRng() * 0.45,
            size: p % 5 === 0 ? 18 + fxRng() * 16 : 2.5 + fxRng() * 3,
            color: p % 4 === 0 ? '#FFFFFF' : p % 2 === 0 ? col : '#FF6A00',
          });
        }

        const causeTag =
          ev.cause === 'storm'
            ? 'STORM KO'
            : ev.cause === 'lava'
              ? 'MELTED!'
              : ev.cause === 'meteor'
                ? 'METEOR KO!'
                : isBossDeath
                  ? 'BOSS SLAIN!'
                  : 'ELIMINATED';
        pushPop(ev.x, ev.y - vRad - 6, causeTag, col, isBossDeath ? 1.45 : 1.15, 1.05);

        if (isBossDeath && allowKillCam) {
          triggerKillCam(
            ev.x,
            ev.y,
            '#FFD700',
            'APEX BOSS DEFEATED!',
            `${killer ? `${killer.name.toUpperCase()} DELIVERS THE FINISHING BLOW` : 'RAIDERS TRIUMPH'}`,
            'trophy'
          );
        }
      } else if (ev.type === 'kill') {
        const killer = ev.killerId ? tankMap.get(ev.killerId) : null;
        const victim = ev.victimId ? tankMap.get(ev.victimId) : null;
        const accent = killer?.color || '#FFD700';

        // Multi-kill tracker (presentation-only)
        let multiCount = 1;
        if (ev.killerId) {
          const prev = recentMultiKills.get(ev.killerId);
          if (prev && ev.tick - prev.lastTick <= 95) {
            multiCount = prev.count + 1;
          }
          recentMultiKills.set(ev.killerId, { count: multiCount, lastTick: ev.tick });
        }

        const isFirstBlood = !firstBloodSeen;
        firstBloodSeen = true;
        const isFinalKill = ev.aliveRemaining <= 1 && snapshot.gameMode !== 'koth' && snapshot.gameMode !== 'ctf';
        const isBankSkill = (ev.bounces || 0) >= 1;
        const isBlindSnipe = Boolean(ev.blindSnipe);
        const isDeflect = Boolean(ev.deflected);
        const isRamKill = ev.weapon === 'nitro-ram';
        const isMulti = multiCount >= 2;
        const isBossVictim = Boolean(victim?.isBoss);

        const skillSuffix = isBlindSnipe
          ? ' • BLIND SNIPE!'
          : isBankSkill
            ? ` • BANK ×${ev.bounces}!`
            : isDeflect
              ? ' • DEFLECT KO!'
              : isRamKill
                ? ' • NITRO SMASH!'
                : '';

        if (!isBossVictim && (isFirstBlood || isFinalKill || isMulti || isBankSkill || isBlindSnipe || isDeflect)) {
          let headline = '';
          let bannerIcon = 'bolt';
          if (isFinalKill) {
            headline = `FINAL KILL${skillSuffix}`;
            bannerIcon = 'trophy';
          } else if (isMulti) {
            const word = multiCount === 2 ? 'DOUBLE KILL' : multiCount === 3 ? 'TRIPLE KILL' : `${multiCount}× RAMPAGE`;
            headline = `${word}!${skillSuffix}`;
            bannerIcon = 'flame';
          } else if (isFirstBlood) {
            headline = `FIRST BLOOD${skillSuffix}`;
            bannerIcon = 'bolt';
          } else if (isBlindSnipe) {
            headline = 'BLIND WALL-PIERCE SNIPE!';
            bannerIcon = 'eye';
          } else if (isBankSkill) {
            headline = `GEOMETRIC BANK SHOT ×${ev.bounces}!`;
            bannerIcon = 'prism';
          } else {
            headline = 'REPULSOR DEFLECT KILL!';
            bannerIcon = 'shield-reflect';
          }
          const subline = `${(killer?.name || ev.killerId || 'BOT').toUpperCase()} KO ${(victim?.name || ev.victimId || 'BOT').toUpperCase()}`;

          if (allowKillCam) {
            triggerKillCam(ev.x, ev.y, accent, headline, subline, bannerIcon);
          } else {
            triggerBanner(headline, subline, accent, 1.85, bannerIcon);
          }
        }
      }
    }
  }

  function updateTrails(snapshot) {
    // Projectile trails
    const activeProjIds = new Set();
    for (let i = 0; i < snapshot.projectiles.length; i++) {
      const p = snapshot.projectiles[i];
      activeProjIds.add(p.id);
      let arr = bulletTrails.get(p.id);
      if (!arr) {
        arr = [];
        bulletTrails.set(p.id, arr);
      }
      const last = arr[arr.length - 1];
      const jumpDist = last ? Math.hypot(p.x - last.x, p.y - last.y) : 0;
      if (jumpDist > 75) {
        // Warped through portal — break ribbon cleanly so it doesn't streak across arena!
        arr.length = 0;
      }
      if (!last || jumpDist > 1.5) {
        arr.push({ x: p.x, y: p.y });
        const maxLen = p.kind === 'homing' || p.kind === 'ricochet' ? 9 : 6;
        if (arr.length > maxLen) arr.shift();
      }
    }
    for (const id of bulletTrails.keys()) {
      if (!activeProjIds.has(id)) bulletTrails.delete(id);
    }

    // Tank plasma/exhaust trails
    const activeTankIds = new Set();
    for (let i = 0; i < snapshot.tanks.length; i++) {
      const t = snapshot.tanks[i];
      if (!t.alive) continue;
      activeTankIds.add(t.id);
      let arr = tankTrails.get(t.id);
      if (!arr) {
        arr = [];
        tankTrails.set(t.id, arr);
      }
      const last = arr[arr.length - 1];
      const d = last ? Math.hypot(t.x - last.x, t.y - last.y) : 0;
      if (d > 75) {
        arr.length = 0; // Blink or Portal teleport!
      }
      if (!last || d > 4) {
        arr.push({ x: t.x, y: t.y, ram: (t.ramTicks || 0) > 0 });
        if (arr.length > 10) arr.shift();
      }
    }
    for (const id of tankTrails.keys()) {
      if (!activeTankIds.has(id)) tankTrails.delete(id);
    }
  }

  /**
   * Advance smooth 60fps presentation timers, particle physics, Kill-Cam camera ease, and perf monitor.
   * @param {number} dtSec
   */
  function tickFx(dtSec) {
    const rawMs = dtSec * 1000;
    if (rawMs > 1 && rawMs < 120) {
      emaFrameMs = emaFrameMs * 0.92 + rawMs * 0.08;
      if (emaFrameMs > 34) perfTier = 2;
      else if (emaFrameMs > 23) perfTier = 1;
      else if (emaFrameMs < 18.5) perfTier = 0;
    }

    const dt = Math.min(0.05, Math.max(0.001, dtSec));
    animTime += dt;

    if (shakeTime > 0) shakeTime = Math.max(0, shakeTime - dt);
    if (rimFlashLife > 0) rimFlashLife = Math.max(0, rimFlashLife - dt);
    if (gridPulse > 0) gridPulse = Math.max(0, gridPulse - dt * 2.4);

    // Smooth Kill-Cam camera zoom & ease back
    if (killCamLife > 0) {
      killCamLife = Math.max(0, killCamLife - dt);
      const targetZoom = 1.36;
      const lerp = 1 - Math.exp(-dt * 12);
      camZoom += (targetZoom - camZoom) * lerp;
      camFocusX += (killCamTargetX - camFocusX) * lerp;
      camFocusY += (killCamTargetY - camFocusY) * lerp;
    } else if (Math.abs(camZoom - 1) > 0.002) {
      const lerp = 1 - Math.exp(-dt * 9);
      camZoom += (1 - camZoom) * lerp;
      camFocusX += (logicalWidth / 2 - camFocusX) * lerp;
      camFocusY += (logicalHeight / 2 - camFocusY) * lerp;
      if (Math.abs(camZoom - 1) <= 0.003) {
        camZoom = 1;
        camFocusX = logicalWidth / 2;
        camFocusY = logicalHeight / 2;
      }
    }

    if (activeBanner) {
      activeBanner.life -= dt;
      if (activeBanner.life <= 0) activeBanner = null;
    }

    for (const [id, rec] of barrelRecoil.entries()) {
      rec.main = Math.max(0, rec.main - dt * 36);
      rec.left = Math.max(0, rec.left - dt * 44);
      rec.right = Math.max(0, rec.right - dt * 44);
      if (rec.main <= 0.05 && rec.left <= 0.05 && rec.right <= 0.05) {
        barrelRecoil.delete(id);
      }
    }

    // Ring-buffer particles
    for (let i = 0; i < MAX_PARTICLES; i++) {
      const p = particlePool[i];
      if (!p.active) continue;
      p.life -= dt;
      if (p.life <= 0) {
        p.active = false;
      } else {
        p.x += p.vx * dt;
        p.y += p.vy * dt;
        p.vx *= p.drag;
        p.vy *= p.drag;
        p.rot += p.vrot * dt;
      }
    }

    for (let i = shockwaves.length - 1; i >= 0; i--) {
      const sw = shockwaves[i];
      sw.life -= dt;
      if (sw.life <= 0) {
        shockwaves.splice(i, 1);
      } else {
        const prog = 1 - sw.life / sw.maxLife;
        sw.radius = 6 + (sw.maxRadius - 6) * (1 - (1 - prog) * (1 - prog));
      }
    }

    for (let i = muzzleFlashes.length - 1; i >= 0; i--) {
      muzzleFlashes[i].life -= dt;
      if (muzzleFlashes[i].life <= 0) muzzleFlashes.splice(i, 1);
    }

    for (let i = warpArcs.length - 1; i >= 0; i--) {
      warpArcs[i].life -= dt;
      if (warpArcs[i].life <= 0) warpArcs.splice(i, 1);
    }

    for (let i = floatingPops.length - 1; i >= 0; i--) {
      const fp = floatingPops[i];
      fp.life -= dt;
      if (fp.life <= 0) {
        floatingPops.splice(i, 1);
      } else {
        fp.y += fp.vy * dt;
        fp.vy *= 0.94;
      }
    }
  }

  // =========================================================================
  // STATIC ARENA OFFSCREEN CACHE (OLED Cyber-Void + Dirty Tile Patching)
  // =========================================================================

  function drawStaticTile(sCtx, c, r, tile, bHp, cols, rows, tileSize) {
    const x = c * tileSize;
    const y = r * tileSize;
    const isBorder = c === 0 || r === 0 || c === cols - 1 || r === rows - 1;

    // 1. Repaint OLED obsidian floor cell + ultraviolet grid edges
    sCtx.fillStyle = '#03030B';
    sCtx.fillRect(x, y, tileSize, tileSize);

    if (!isBorder) {
      sCtx.strokeStyle = 'rgba(110, 60, 255, 0.17)';
      sCtx.lineWidth = 1;
      sCtx.strokeRect(x + 0.5, y + 0.5, tileSize - 1, tileSize - 1);

      if (c % 2 === 0 && r % 2 === 0) {
        sCtx.fillStyle = 'rgba(0, 245, 255, 0.28)';
        sCtx.fillRect(x - 1, y - 1, 2, 2);
      }
    }

    if (tile === TILE_STEEL) {
      if (isBorder) {
        sCtx.fillStyle = '#070716';
        sCtx.fillRect(x, y, tileSize, tileSize);
        sCtx.strokeStyle = 'rgba(110, 60, 255, 0.28)';
        sCtx.lineWidth = 1;
        sCtx.strokeRect(x + 0.5, y + 0.5, tileSize - 1, tileSize - 1);
      } else {
        // Armored cyber-obsidian monolith with bright cyan-violet edge rim
        const grad = sCtx.createLinearGradient(x, y, x + tileSize, y + tileSize);
        grad.addColorStop(0, '#1B1940');
        grad.addColorStop(1, '#0C0D24');
        sCtx.fillStyle = grad;
        roundedRectPath(sCtx, x + 2, y + 2, tileSize - 4, tileSize - 4, 4);
        sCtx.fill();

        sCtx.fillStyle = '#070818';
        sCtx.fillRect(x + 8, y + 8, tileSize - 16, tileSize - 16);

        // Diagonal specular armor bevel
        sCtx.strokeStyle = 'rgba(124, 77, 255, 0.35)';
        sCtx.lineWidth = 1.2;
        sCtx.beginPath();
        sCtx.moveTo(x + 9, y + tileSize - 9);
        sCtx.lineTo(x + tileSize - 9, y + 9);
        sCtx.stroke();

        // High-contrast electric cyan/indigo rim (pops for A* ricochets!)
        sCtx.strokeStyle = 'rgba(0, 245, 255, 0.62)';
        sCtx.lineWidth = 1.5;
        roundedRectPath(sCtx, x + 2.5, y + 2.5, tileSize - 5, tileSize - 5, 4);
        sCtx.stroke();

        // Corner LED rivets
        sCtx.fillStyle = '#66FFFF';
        sCtx.fillRect(x + 5, y + 5, 2.2, 2.2);
        sCtx.fillRect(x + tileSize - 7.2, y + 5, 2.2, 2.2);
        sCtx.fillRect(x + 5, y + tileSize - 7.2, 2.2, 2.2);
        sCtx.fillRect(x + tileSize - 7.2, y + tileSize - 7.2, 2.2, 2.2);
      }
    } else if (tile === TILE_BRICK) {
      const hp = bHp || BRICK_MAX_HP;
      const hpFrac = Math.max(0.1, hp / BRICK_MAX_HP);
      const damaged = hp < BRICK_MAX_HP;

      sCtx.fillStyle = damaged ? '#47120D' : '#2E1118';
      roundedRectPath(sCtx, x + 2, y + 2, tileSize - 4, tileSize - 4, 3);
      sCtx.fill();

      sCtx.fillStyle = damaged ? '#9A3412' : '#7C2D12';
      const pad = 4;
      const rowH = (tileSize - pad * 2 - 4) / 3;
      sCtx.fillRect(x + pad, y + pad, tileSize * 0.42, rowH);
      sCtx.fillRect(x + pad + tileSize * 0.46, y + pad, tileSize * 0.34, rowH);
      sCtx.fillRect(x + pad, y + pad + rowH + 2, tileSize * 0.28, rowH);
      sCtx.fillRect(x + pad + tileSize * 0.32, y + pad + rowH + 2, tileSize * 0.48, rowH);
      sCtx.fillRect(x + pad, y + pad + (rowH + 2) * 2, tileSize * 0.46, rowH);
      sCtx.fillRect(x + pad + tileSize * 0.50, y + pad + (rowH + 2) * 2, tileSize * 0.30, rowH);

      sCtx.strokeStyle = damaged ? 'rgba(255, 225, 0, 0.92)' : 'rgba(255, 106, 0, 0.68)';
      sCtx.lineWidth = damaged ? 1.8 : 1.25;
      roundedRectPath(sCtx, x + 2.5, y + 2.5, tileSize - 5, tileSize - 5, 3);
      sCtx.stroke();

      if (damaged) {
        sCtx.strokeStyle = `rgba(255, 245, 157, ${0.65 + (1 - hpFrac) * 0.35})`;
        sCtx.lineWidth = 1.8;
        sCtx.beginPath();
        sCtx.moveTo(x + 7, y + 7);
        sCtx.lineTo(x + 17, y + 18);
        sCtx.lineTo(x + 13, y + 26);
        sCtx.lineTo(x + 28, y + 33);
        sCtx.moveTo(x + 17, y + 18);
        sCtx.lineTo(x + 31, y + 12);
        sCtx.stroke();
      }
    }
  }

  function syncStaticArenaCache(snapshot) {
    const { width, height, cols, rows, tileSize, tiles, brickHp } = snapshot.arena;
    const key = `${snapshot.seed}:${snapshot.mapId}:${snapshot.gameMode}:${cols}x${rows}`;

    if (!staticCanvas && typeof document !== 'undefined') {
      staticCanvas = document.createElement('canvas');
      staticCtx = staticCanvas.getContext('2d', { alpha: false });
    }
    if (!staticCanvas || !staticCtx) return;

    const fullRebuild =
      cachedArenaKey !== key ||
      staticCanvas.width !== width ||
      staticCanvas.height !== height ||
      !cachedTiles ||
      !cachedBrickHp ||
      cachedTiles.length !== tiles.length;

    if (fullRebuild) {
      staticCanvas.width = width;
      staticCanvas.height = height;
      cachedArenaKey = key;
      cachedTiles = new Uint8Array(tiles);
      cachedBrickHp = new Uint8Array(brickHp);

      for (let r = 0; r < rows; r++) {
        for (let c = 0; c < cols; c++) {
          const idx = r * cols + c;
          drawStaticTile(staticCtx, c, r, tiles[idx], brickHp[idx], cols, rows, tileSize);
        }
      }

      // Subtle ultraviolet radial vignette baked on top of grid
      const rad = staticCtx.createRadialGradient(
        width * 0.5,
        height * 0.5,
        40,
        width * 0.5,
        height * 0.5,
        Math.max(width, height) * 0.65
      );
      rad.addColorStop(0, 'rgba(110, 60, 255, 0.08)');
      rad.addColorStop(1, 'rgba(3, 3, 11, 0)');
      staticCtx.fillStyle = rad;
      staticCtx.fillRect(tileSize, tileSize, width - tileSize * 2, height - tileSize * 2);

      // Luminous inner perimeter border + coordinate ticks
      staticCtx.strokeStyle = 'rgba(0, 245, 255, 0.52)';
      staticCtx.lineWidth = 1.6;
      staticCtx.strokeRect(tileSize, tileSize, width - tileSize * 2, height - tileSize * 2);

      staticCtx.fillStyle = 'rgba(148, 163, 224, 0.42)';
      staticCtx.font = '700 9px ui-monospace, SFMono-Regular, Menlo, Consolas, monospace';
      staticCtx.textAlign = 'center';
      staticCtx.textBaseline = 'middle';
      for (let c = 1; c < cols - 1; c += 2) {
        staticCtx.fillText(String(c), (c + 0.5) * tileSize, tileSize * 0.5);
      }
      for (let r = 1; r < rows - 1; r += 2) {
        staticCtx.fillText(String(r), tileSize * 0.5, (r + 0.5) * tileSize);
      }
      return;
    }

    // Fast dirty-tile patch for damaged/broken bricks & temporary lava scorch changes
    let patchedAny = false;
    for (let i = 0; i < tiles.length; i++) {
      if (tiles[i] !== cachedTiles[i] || brickHp[i] !== cachedBrickHp[i]) {
        cachedTiles[i] = tiles[i];
        cachedBrickHp[i] = brickHp[i];
        const r = Math.floor(i / cols);
        const c = i % cols;
        drawStaticTile(staticCtx, c, r, tiles[i], brickHp[i], cols, rows, tileSize);
        patchedAny = true;
      }
    }
    if (patchedAny) {
      staticCtx.strokeStyle = 'rgba(0, 245, 255, 0.52)';
      staticCtx.lineWidth = 1.6;
      staticCtx.strokeRect(tileSize, tileSize, width - tileSize * 2, height - tileSize * 2);
    }
  }

  function drawArenaBaseAndHazards(snapshot) {
    syncStaticArenaCache(snapshot);
    const { width, height, cols, rows, tileSize, tiles } = snapshot.arena;

    if (staticCanvas) {
      ctx.drawImage(staticCanvas, 0, 0);
    } else {
      ctx.fillStyle = '#03030B';
      ctx.fillRect(0, 0, width, height);
    }

    // Subtle reactive ultraviolet grid pulse on big explosions
    if (gridPulse > 0.02 && perfTier < 2) {
      ctx.save();
      ctx.strokeStyle = `rgba(124, 77, 255, ${(gridPulse * 0.22).toFixed(3)})`;
      ctx.lineWidth = 1.2;
      ctx.beginPath();
      for (let c = 2; c < cols - 1; c += 2) {
        const x = c * tileSize + 0.5;
        ctx.moveTo(x, tileSize);
        ctx.lineTo(x, height - tileSize);
      }
      for (let r = 2; r < rows - 1; r += 2) {
        const y = r * tileSize + 0.5;
        ctx.moveTo(tileSize, y);
        ctx.lineTo(width - tileSize, y);
      }
      ctx.stroke();
      ctx.restore();
    }

    // Animated Dynamic Terrain Tiles (Lava, Conveyors, Voltaic EMP, Warp Portals)
    const hz = snapshot.hazards || { empPhase: 'dormant', empProgress: 0, conveyorReversed: false, portals: [] };
    const convRev = Boolean(hz.conveyorReversed);

    for (let r = 1; r < rows - 1; r++) {
      for (let c = 1; c < cols - 1; c++) {
        const tile = tiles[r * cols + c];
        if (tile < TILE_LAVA) continue;

        const x = c * tileSize;
        const y = r * tileSize;
        const cx = x + tileSize * 0.5;
        const cy = y + tileSize * 0.5;

        if (tile === TILE_LAVA) {
          // Animated molten magma plasma pit
          const wave = Math.sin(animTime * 4.2 + c * 0.9 + r * 1.1);
          ctx.fillStyle = '#3B0800';
          ctx.fillRect(x + 1, y + 1, tileSize - 2, tileSize - 2);

          const magAlpha = 0.72 + 0.2 * wave;
          ctx.fillStyle = `rgba(255, 61, 0, ${magAlpha.toFixed(2)})`;
          roundedRectPath(ctx, x + 3, y + 3, tileSize - 6, tileSize - 6, 5);
          ctx.fill();

          // Glowing golden magma veins
          ctx.strokeStyle = `rgba(255, 196, 0, ${(0.72 + 0.25 * Math.cos(animTime * 5 + c - r)).toFixed(2)})`;
          ctx.lineWidth = 2.2;
          ctx.beginPath();
          const shift = Math.sin(animTime * 2.8 + c + r) * 5;
          ctx.moveTo(x + 6, cy + shift * 0.6);
          ctx.quadraticCurveTo(cx, cy - 8 + shift, x + tileSize - 6, cy - shift * 0.5);
          ctx.stroke();

          ctx.strokeStyle = 'rgba(255, 225, 100, 0.75)';
          ctx.lineWidth = 1.2;
          ctx.strokeRect(x + 2, y + 2, tileSize - 4, tileSize - 4);

          if (perfTier === 0) {
            glowAtlas.drawGlow(ctx, '#FF3D00', cx, cy, 24, 0.26 + 0.08 * wave);
          }
        } else if (
          tile === TILE_CONVEYOR_N ||
          tile === TILE_CONVEYOR_E ||
          tile === TILE_CONVEYOR_S ||
          tile === TILE_CONVEYOR_W
        ) {
          // Animated scrolling neon turbo belt (flips cleanly on Conveyor Reversal!)
          let angle = 0;
          if (tile === TILE_CONVEYOR_N) angle = -Math.PI / 2;
          else if (tile === TILE_CONVEYOR_E) angle = 0;
          else if (tile === TILE_CONVEYOR_S) angle = Math.PI / 2;
          else if (tile === TILE_CONVEYOR_W) angle = Math.PI;
          if (convRev) angle += Math.PI;

          ctx.save();
          ctx.translate(cx, cy);
          ctx.rotate(angle);

          ctx.fillStyle = 'rgba(20, 12, 52, 0.92)';
          ctx.fillRect(-tileSize / 2 + 1, -tileSize / 2 + 1, tileSize - 2, tileSize - 2);

          // Side turbo rails
          ctx.fillStyle = convRev ? 'rgba(255, 0, 229, 0.55)' : 'rgba(124, 77, 255, 0.65)';
          ctx.fillRect(-tileSize / 2 + 1, -tileSize / 2 + 2, tileSize - 2, 2.5);
          ctx.fillRect(-tileSize / 2 + 1, tileSize / 2 - 4.5, tileSize - 2, 2.5);

          // 3 scrolling glowing chevrons
          const scroll = ((animTime * 42) % 14) - 7;
          ctx.strokeStyle = convRev ? '#FF00E5' : '#00F5FF';
          ctx.lineWidth = 2.1;
          ctx.lineCap = 'round';
          ctx.lineJoin = 'round';
          for (let k = -1; k <= 1; k++) {
            const ox = k * 14 + scroll;
            if (ox < -15 || ox > 15) continue;
            ctx.beginPath();
            ctx.moveTo(ox - 5, -8);
            ctx.lineTo(ox + 3, 0);
            ctx.lineTo(ox - 5, 8);
            ctx.stroke();
          }
          ctx.restore();
        } else if (tile === TILE_EMP_FLOOR) {
          // Voltaic EMP Pulse Floor (dormant -> warning -> active discharge!)
          const phase = hz.empPhase || 'dormant';
          const prog = hz.empProgress || 0;

          ctx.fillStyle =
            phase === 'active'
              ? 'rgba(0, 180, 255, 0.28)'
              : phase === 'warning'
                ? 'rgba(255, 196, 0, 0.2)'
                : 'rgba(12, 16, 44, 0.88)';
          ctx.fillRect(x + 2, y + 2, tileSize - 4, tileSize - 4);

          if (phase === 'dormant') {
            ctx.strokeStyle = 'rgba(0, 229, 255, 0.25)';
            ctx.lineWidth = 1;
            ctx.strokeRect(x + 4, y + 4, tileSize - 8, tileSize - 8);
            // Filling capacitor ring
            ctx.strokeStyle = 'rgba(0, 229, 255, 0.45)';
            ctx.lineWidth = 1.6;
            ctx.beginPath();
            ctx.arc(cx, cy, 10, -Math.PI / 2, -Math.PI / 2 + prog * Math.PI * 2);
            ctx.stroke();
          } else if (phase === 'warning') {
            const flash = 0.55 + 0.45 * Math.sin(animTime * 24);
            ctx.strokeStyle = `rgba(255, 225, 0, ${flash.toFixed(2)})`;
            ctx.lineWidth = 2.0;
            ctx.strokeRect(x + 3, y + 3, tileSize - 6, tileSize - 6);
            ctx.beginPath();
            ctx.arc(cx, cy, 11 * (0.75 + 0.25 * prog), 0, Math.PI * 2);
            ctx.stroke();
            glowAtlas.drawGlow(ctx, '#FFC400', cx, cy, 20, 0.25 * flash);
          } else {
            // ACTIVE VOLTAIC DISCHARGE!
            const flick = 0.75 + 0.25 * Math.sin(animTime * 42 + c * 3 + r * 5);
            ctx.strokeStyle = '#00E5FF';
            ctx.lineWidth = 2.2;
            ctx.strokeRect(x + 2.5, y + 2.5, tileSize - 5, tileSize - 5);

            // Crackling lightning bolt across tile
            ctx.strokeStyle = '#FFFF66';
            ctx.lineWidth = 2;
            const j1 = Math.sin(animTime * 40 + c * 2.1) * 7;
            const j2 = Math.cos(animTime * 35 + r * 3.3) * 7;
            ctx.beginPath();
            ctx.moveTo(x + 6, y + 8);
            ctx.lineTo(cx + j1, cy - 3);
            ctx.lineTo(cx - j2, cy + 4);
            ctx.lineTo(x + tileSize - 6, y + tileSize - 8);
            ctx.stroke();
            glowAtlas.drawGlow(ctx, '#00E5FF', cx, cy, 28, 0.45 * flick);
          }
        } else if (tile === TILE_TELEPORT_A || tile === TILE_TELEPORT_B) {
          const isB = tile === TILE_TELEPORT_B;
          const pCol = isB ? '#FF00E5' : '#00F5FF';
          const pCore = isB ? '#FFE0FB' : '#E0FFFF';

          glowAtlas.drawGlow(ctx, pCol, cx, cy, 26, 0.52);

          ctx.save();
          ctx.translate(cx, cy);
          // Outer rotating vortex ring
          ctx.rotate(animTime * (isB ? -2.8 : 2.8));
          ctx.strokeStyle = pCol;
          ctx.lineWidth = 2.4;
          ctx.setLineDash([8, 5]);
          ctx.beginPath();
          ctx.arc(0, 0, 15, 0, Math.PI * 2);
          ctx.stroke();

          // Counter-rotating inner spiral
          ctx.rotate(animTime * (isB ? 5.6 : -5.6));
          ctx.strokeStyle = pCore;
          ctx.lineWidth = 1.8;
          ctx.setLineDash([5, 4]);
          ctx.beginPath();
          ctx.arc(0, 0, 9, 0, Math.PI * 2);
          ctx.stroke();
          ctx.setLineDash([]);

          ctx.fillStyle = pCore;
          ctx.beginPath();
          ctx.arc(0, 0, 3.6 + Math.sin(animTime * 8) * 1.0, 0, Math.PI * 2);
          ctx.fill();
          ctx.restore();
        }
      }
    }

    // Faint portal pair link tether lines so spectators immediately grasp warp geometry
    if (Array.isArray(hz.portals) && hz.portals.length > 0) {
      ctx.save();
      ctx.lineWidth = 1.1;
      ctx.setLineDash([5, 10]);
      ctx.lineDashOffset = -animTime * 22;
      for (let i = 0; i < hz.portals.length; i++) {
        const pr = hz.portals[i];
        ctx.strokeStyle = pr.kind === 'B' ? 'rgba(255, 0, 229, 0.16)' : 'rgba(0, 245, 255, 0.16)';
        ctx.beginPath();
        ctx.moveTo(pr.ax, pr.ay);
        ctx.lineTo(pr.bx, pr.by);
        ctx.stroke();
      }
      ctx.setLineDash([]);
      ctx.restore();
    }

    // Scorched neon craters from eliminated tanks
    for (let i = 0; i < craters.length; i++) {
      const cr = craters[i];
      if (cr.tick > snapshot.tick) continue;
      const crRad = Math.max(20, (cr.radius || 14) * 1.45);
      ctx.save();
      const g = ctx.createRadialGradient(cr.x, cr.y, 2, cr.x, cr.y, crRad);
      g.addColorStop(0, 'rgba(0, 0, 0, 0.78)');
      g.addColorStop(0.6, hexToRgba(cr.color, 0.22));
      g.addColorStop(1, 'rgba(0, 0, 0, 0)');
      ctx.fillStyle = g;
      ctx.beginPath();
      ctx.arc(cr.x, cr.y, crRad, 0, Math.PI * 2);
      ctx.fill();

      ctx.strokeStyle = hexToRgba(cr.color, 0.34);
      ctx.lineWidth = 1.2;
      ctx.setLineDash([3, 3]);
      ctx.beginPath();
      ctx.arc(cr.x, cr.y, crRad * 0.55, 0, Math.PI * 2);
      ctx.stroke();
      ctx.setLineDash([]);
      ctx.restore();
    }
  }

  // =========================================================================
  // GAME MODE WORLD OBJECTS (KOTH Hill, CTF Bases & Cores, BR Next Circle)
  // =========================================================================

  function drawModeWorldObjects(snapshot) {
    const ms = snapshot.modeState;
    if (!ms) return;

    // 1. King of the Hill
    if (ms.id === 'koth' && ms.hill) {
      const hill = ms.hill;
      const owner = hill.ownerId ? snapshot.tanks.find((t) => t.id === hill.ownerId) : null;
      const col = hill.contested ? '#FFD700' : owner ? owner.color : '#00F5FF';
      const pulse = 1 + 0.04 * Math.sin(animTime * 6);

      // Next Hill holographic preview marker
      if (hill.nextPos) {
        ctx.save();
        ctx.strokeStyle = 'rgba(0, 245, 255, 0.24)';
        ctx.lineWidth = 1.4;
        ctx.setLineDash([6, 8]);
        ctx.beginPath();
        ctx.arc(hill.nextPos.x, hill.nextPos.y, hill.radius * 0.55, 0, Math.PI * 2);
        ctx.stroke();
        ctx.setLineDash([]);
        ctx.fillStyle = 'rgba(0, 245, 255, 0.45)';
        ctx.font = '700 9px ui-monospace, SFMono-Regular, Menlo, Consolas, monospace';
        ctx.textAlign = 'center';
        ctx.textBaseline = 'middle';
        ctx.fillText('NEXT HILL', hill.nextPos.x, hill.nextPos.y);
        ctx.restore();
      }

      // Active Hill Zone
      glowAtlas.drawGlow(ctx, col, hill.x, hill.y, hill.radius * 1.15, hill.contested ? 0.34 : 0.26);

      ctx.save();
      ctx.fillStyle = hexToRgba(col, hill.contested ? 0.14 : 0.11);
      ctx.beginPath();
      ctx.arc(hill.x, hill.y, hill.radius, 0, Math.PI * 2);
      ctx.fill();

      // Rotating outer neon ring
      ctx.strokeStyle = hexToRgba(col, 0.92);
      ctx.lineWidth = 2.8;
      ctx.setLineDash([14, 8]);
      ctx.lineDashOffset = -animTime * 34;
      ctx.beginPath();
      ctx.arc(hill.x, hill.y, hill.radius * pulse, 0, Math.PI * 2);
      ctx.stroke();
      ctx.setLineDash([]);

      // Shift countdown arc
      const shiftRem = Math.max(0, (hill.nextShiftTick || 450) - snapshot.tick);
      const shiftFrac = Math.min(1, shiftRem / 450);
      ctx.strokeStyle = 'rgba(255, 255, 255, 0.72)';
      ctx.lineWidth = 2.2;
      ctx.beginPath();
      ctx.arc(hill.x, hill.y, hill.radius - 7, -Math.PI / 2, -Math.PI / 2 + shiftFrac * Math.PI * 2);
      ctx.stroke();

      // Hill center readout with crisp vector icon (no emoji)
      const hillIcon = hill.contested ? 'crossed' : owner ? 'crown' : null;
      const label = hill.contested
        ? 'CONTESTED'
        : owner
          ? owner.name.toUpperCase()
          : `HILL • ${(shiftRem / TICK_RATE).toFixed(0)}s`;
      ctx.font = '800 10.5px ui-monospace, SFMono-Regular, Menlo, Consolas, monospace';
      ctx.textAlign = 'center';
      ctx.textBaseline = 'middle';
      ctx.fillStyle = 'rgba(3, 4, 14, 0.85)';
      const iconW = hillIcon ? 14 : 0;
      const tw = ctx.measureText(label).width + 14 + iconW;
      roundedRectPath(ctx, hill.x - tw / 2, hill.y - 9, tw, 18, 5);
      ctx.fill();
      ctx.strokeStyle = hexToRgba(col, 0.85);
      ctx.lineWidth = 1.2;
      ctx.stroke();
      if (hillIcon) {
        drawCanvasIcon(ctx, hillIcon, hill.x - tw / 2 + 12, hill.y, 10, col);
      }
      ctx.fillStyle = col;
      ctx.fillText(label, hill.x + iconW * 0.42, hill.y + 0.5);
      ctx.restore();
    }

    // 2. Capture the Core (CTF Bases & Home/Dropped Energy Cores)
    if (ms.id === 'ctf' && Array.isArray(ms.cores)) {
      for (let i = 0; i < ms.cores.length; i++) {
        const core = ms.cores[i];
        const col = core.teamId === 'cyan' ? '#00F5FF' : '#FF1744';
        const label = core.teamId === 'cyan' ? 'CYAN BASE' : 'CRIMSON BASE';

        // Base pedestal at homeX, homeY
        glowAtlas.drawGlow(ctx, col, core.homeX, core.homeY, 46, 0.28);
        ctx.save();
        ctx.translate(core.homeX, core.homeY);
        ctx.strokeStyle = hexToRgba(col, 0.72);
        ctx.lineWidth = 2;
        ctx.beginPath();
        for (let s = 0; s < 6; s++) {
          const a = (s * Math.PI) / 3 + animTime * 0.4;
          const px = Math.cos(a) * 32;
          const py = Math.sin(a) * 32;
          if (s === 0) ctx.moveTo(px, py);
          else ctx.lineTo(px, py);
        }
        ctx.closePath();
        ctx.fillStyle = hexToRgba(col, 0.1);
        ctx.fill();
        ctx.stroke();

        ctx.font = '800 8.5px ui-monospace, SFMono-Regular, Menlo, Consolas, monospace';
        ctx.textAlign = 'center';
        ctx.fillStyle = hexToRgba(col, 0.9);
        ctx.fillText(label, 0, 44);
        ctx.restore();

        // Render Energy Core if home or dropped (carried core renders above tank in drawTanks)
        if (core.state !== 'carried') {
          drawEnergyCore(core.x, core.y, col, core.state === 'dropped', core.dropTicksLeft);
        }
      }
    }

    // 3. Battle Royale Next Safe Circle Preview
    if (ms.id === 'battle-royale' && ms.nextCenter && ms.nextRadius > 0) {
      ctx.save();
      ctx.strokeStyle = 'rgba(0, 245, 255, 0.38)';
      ctx.lineWidth = 1.6;
      ctx.setLineDash([8, 8]);
      ctx.beginPath();
      ctx.arc(ms.nextCenter.x, ms.nextCenter.y, ms.nextRadius, 0, Math.PI * 2);
      ctx.stroke();
      ctx.setLineDash([]);

      // Small center reticle
      ctx.strokeStyle = 'rgba(0, 245, 255, 0.55)';
      ctx.lineWidth = 1.2;
      ctx.beginPath();
      ctx.moveTo(ms.nextCenter.x - 6, ms.nextCenter.y);
      ctx.lineTo(ms.nextCenter.x + 6, ms.nextCenter.y);
      ctx.moveTo(ms.nextCenter.x, ms.nextCenter.y - 6);
      ctx.lineTo(ms.nextCenter.x, ms.nextCenter.y + 6);
      ctx.stroke();
      ctx.restore();
    }
  }

  function drawEnergyCore(x, y, color, isDropped, dropTicksLeft = 0) {
    const bob = Math.sin(animTime * 6) * 2.5;
    glowAtlas.drawGlow(ctx, color, x, y + bob, 26, 0.72);
    ctx.save();
    ctx.translate(x, y + bob);

    if (isDropped && dropTicksLeft > 0) {
      const frac = Math.min(1, dropTicksLeft / 180);
      ctx.strokeStyle = '#FFD700';
      ctx.lineWidth = 2;
      ctx.beginPath();
      ctx.arc(0, 0, 19, -Math.PI / 2, -Math.PI / 2 + frac * Math.PI * 2);
      ctx.stroke();
    }

    ctx.rotate(animTime * 2.4);
    ctx.fillStyle = color;
    ctx.strokeStyle = '#FFFFFF';
    ctx.lineWidth = 1.8;
    ctx.beginPath();
    ctx.moveTo(0, -12);
    ctx.lineTo(10, 0);
    ctx.lineTo(0, 12);
    ctx.lineTo(-10, 0);
    ctx.closePath();
    ctx.fill();
    ctx.stroke();

    ctx.fillStyle = '#FFFFFF';
    ctx.beginPath();
    ctx.arc(0, 0, 4, 0, Math.PI * 2);
    ctx.fill();
    ctx.restore();
  }

  // =========================================================================
  // TELEGRAPHS (Mortar Landing, Orbital Meteors, Rail Charge, Supply Drops)
  // =========================================================================

  function drawTelegraphs(snapshot) {
    const telegraphs = snapshot.telegraphs;
    if (!Array.isArray(telegraphs) || telegraphs.length === 0) return;

    for (let i = 0; i < telegraphs.length; i++) {
      const tg = telegraphs[i];
      const total = Math.max(1, tg.totalTicks || 30);
      const prog = Math.max(0, Math.min(1, 1 - tg.ticksLeft / total));

      if (tg.kind === 'mortar') {
        const col = '#FF1744';
        ctx.save();
        ctx.fillStyle = hexToRgba(col, 0.08 + prog * 0.14);
        ctx.beginPath();
        ctx.arc(tg.x, tg.y, tg.radius, 0, Math.PI * 2);
        ctx.fill();

        // Outer blast ring
        ctx.strokeStyle = hexToRgba(col, 0.85);
        ctx.lineWidth = 1.8;
        ctx.setLineDash([6, 4]);
        ctx.beginPath();
        ctx.arc(tg.x, tg.y, tg.radius, 0, Math.PI * 2);
        ctx.stroke();
        ctx.setLineDash([]);

        // Shrinking arrival ring
        const innerR = Math.max(3, tg.radius * (1 - prog));
        ctx.strokeStyle = '#FFD700';
        ctx.lineWidth = 2.0;
        ctx.beginPath();
        ctx.arc(tg.x, tg.y, innerR, 0, Math.PI * 2);
        ctx.stroke();

        // Bullseye cross
        ctx.strokeStyle = 'rgba(255, 215, 0, 0.7)';
        ctx.lineWidth = 1.2;
        ctx.beginPath();
        ctx.moveTo(tg.x - 6, tg.y);
        ctx.lineTo(tg.x + 6, tg.y);
        ctx.moveTo(tg.x, tg.y - 6);
        ctx.lineTo(tg.x, tg.y + 6);
        ctx.stroke();
        ctx.restore();
      } else if (tg.kind === 'meteor') {
        // Blazing orbital meteor telegraph + diagonal streaking fireball!
        const col = '#FF3D00';
        ctx.save();
        ctx.fillStyle = hexToRgba(col, 0.12 + prog * 0.22);
        ctx.beginPath();
        ctx.arc(tg.x, tg.y, tg.radius, 0, Math.PI * 2);
        ctx.fill();

        ctx.strokeStyle = prog > 0.7 ? '#FFE100' : '#FF3D00';
        ctx.lineWidth = 2.4;
        ctx.setLineDash([8, 5]);
        ctx.lineDashOffset = -animTime * 45;
        ctx.beginPath();
        ctx.arc(tg.x, tg.y, tg.radius, 0, Math.PI * 2);
        ctx.stroke();
        ctx.setLineDash([]);

        // Shrinking impact lock ring
        ctx.strokeStyle = '#FFFFFF';
        ctx.lineWidth = 2;
        ctx.beginPath();
        ctx.arc(tg.x, tg.y, Math.max(4, tg.radius * (1 - prog)), 0, Math.PI * 2);
        ctx.stroke();

        // Falling diagonal fireball streaking in from top-right sky!
        const skyOffset = (1 - prog) * 260;
        const mx = tg.x + skyOffset * 0.55;
        const my = tg.y - skyOffset;
        ctx.globalCompositeOperation = 'lighter';
        ctx.strokeStyle = 'rgba(255, 106, 0, 0.75)';
        ctx.lineWidth = 7;
        ctx.lineCap = 'round';
        ctx.beginPath();
        ctx.moveTo(mx + 22, my - 40);
        ctx.lineTo(mx, my);
        ctx.stroke();

        ctx.strokeStyle = '#FFF5CC';
        ctx.lineWidth = 2.8;
        ctx.beginPath();
        ctx.moveTo(mx + 12, my - 22);
        ctx.lineTo(mx, my);
        ctx.stroke();
        ctx.restore();

        glowAtlas.drawGlow(ctx, '#FF3D00', mx, my, 24, 0.85);
        ctx.fillStyle = '#FFFFFF';
        ctx.beginPath();
        ctx.arc(mx, my, 5.5 + prog * 3, 0, Math.PI * 2);
        ctx.fill();
      } else if (tg.kind === 'supply_drop') {
        // Battle Royale Supply Drop Beacon + Descending Crate
        const col = '#FFD700';
        ctx.save();
        ctx.fillStyle = 'rgba(255, 215, 0, 0.12)';
        ctx.beginPath();
        ctx.arc(tg.x, tg.y, tg.radius, 0, Math.PI * 2);
        ctx.fill();
        ctx.strokeStyle = col;
        ctx.lineWidth = 2;
        ctx.setLineDash([6, 4]);
        ctx.beginPath();
        ctx.arc(tg.x, tg.y, tg.radius, 0, Math.PI * 2);
        ctx.stroke();
        ctx.setLineDash([]);

        // Vertical drop beacon laser
        const dropY = tg.y - (1 - prog) * 190;
        ctx.strokeStyle = 'rgba(255, 215, 0, 0.45)';
        ctx.lineWidth = 2;
        ctx.beginPath();
        ctx.moveTo(tg.x, dropY);
        ctx.lineTo(tg.x, tg.y);
        ctx.stroke();

        // Falling glowing crate
        ctx.fillStyle = '#181430';
        ctx.strokeStyle = '#FF00E5';
        ctx.lineWidth = 2;
        roundedRectPath(ctx, tg.x - 10, dropY - 10, 20, 20, 4);
        ctx.fill();
        ctx.stroke();
        ctx.fillStyle = '#FFD700';
        ctx.fillRect(tg.x - 4, dropY - 4, 8, 8);
        ctx.restore();
        glowAtlas.drawGlow(ctx, '#FFD700', tg.x, dropY, 22, 0.65);
      } else if (tg.kind === 'beam') {
        // Scorching Phase Rail-Beam 10-tick charge telegraph!
        const endX = tg.x + Math.cos(tg.angle) * (tg.range || 560);
        const endY = tg.y + Math.sin(tg.angle) * (tg.range || 560);
        const locked = tg.ticksLeft <= 4;

        ctx.save();
        ctx.globalCompositeOperation = 'lighter';
        ctx.strokeStyle = locked ? 'rgba(255, 0, 153, 0.55)' : 'rgba(255, 0, 153, 0.28)';
        ctx.lineWidth = locked ? 8 : 5;
        ctx.beginPath();
        ctx.moveTo(tg.x, tg.y);
        ctx.lineTo(endX, endY);
        ctx.stroke();

        ctx.strokeStyle = locked ? '#FFFFFF' : '#FF66CC';
        ctx.lineWidth = locked ? 2.2 : 1.3;
        ctx.setLineDash(locked ? [] : [8, 6]);
        ctx.beginPath();
        ctx.moveTo(tg.x, tg.y);
        ctx.lineTo(endX, endY);
        ctx.stroke();
        ctx.setLineDash([]);
        ctx.restore();

        // Charging arc around sniper hull
        ctx.save();
        ctx.strokeStyle = locked ? '#FFFFFF' : '#FF0099';
        ctx.lineWidth = 2.4;
        ctx.beginPath();
        ctx.arc(tg.x, tg.y, 20, -Math.PI / 2, -Math.PI / 2 + prog * Math.PI * 2);
        ctx.stroke();
        ctx.restore();
      }
    }
  }

  // =========================================================================
  // ALL 5 POWER-UP PICKUPS
  // =========================================================================

  function drawPickups(snapshot) {
    for (let i = 0; i < snapshot.pickups.length; i++) {
      const pk = snapshot.pickups[i];
      const pulse = 1 + 0.12 * Math.sin(animTime * 5.5 + pk.id * 1.7);

      let col = '#10b981';
      if (pk.kind === 'overcharge') col = '#FFD700';
      else if (pk.kind === 'shield') col = '#00E5FF';
      else if (pk.kind === 'haste') col = '#39FF14';
      else if (pk.kind === 'mega-ammo') col = '#FF00E5';

      glowAtlas.drawGlow(ctx, col, pk.x, pk.y, 24 * pulse, 0.65);

      ctx.save();
      ctx.translate(pk.x, pk.y);
      ctx.fillStyle = 'rgba(5, 6, 18, 0.94)';
      ctx.strokeStyle = col;
      ctx.lineWidth = 2.1;

      if (pk.kind === 'heal') {
        // Emerald hex + crisp cross
        ctx.beginPath();
        for (let s = 0; s < 6; s++) {
          const a = (s * Math.PI) / 3 - Math.PI / 6;
          const rx = Math.cos(a) * 12.5 * pulse;
          const ry = Math.sin(a) * 12.5 * pulse;
          if (s === 0) ctx.moveTo(rx, ry);
          else ctx.lineTo(rx, ry);
        }
        ctx.closePath();
        ctx.fill();
        ctx.stroke();
        ctx.fillStyle = '#D1FAE5';
        ctx.fillRect(-6, -2, 12, 4);
        ctx.fillRect(-2, -6, 4, 12);
      } else if (pk.kind === 'overcharge') {
        // Rotating gold diamond + bolt
        ctx.rotate(animTime * 1.4);
        const r = 12.5 * pulse;
        ctx.beginPath();
        ctx.moveTo(0, -r);
        ctx.lineTo(r, 0);
        ctx.lineTo(0, r);
        ctx.lineTo(-r, 0);
        ctx.closePath();
        ctx.fill();
        ctx.stroke();
        ctx.rotate(-animTime * 1.4);
        ctx.fillStyle = '#FFF9C4';
        ctx.beginPath();
        ctx.moveTo(1.5, -7);
        ctx.lineTo(-4.5, 1);
        ctx.lineTo(0, 1);
        ctx.lineTo(-1.5, 7);
        ctx.lineTo(4.5, -1);
        ctx.lineTo(0, -1);
        ctx.closePath();
        ctx.fill();
      } else if (pk.kind === 'shield') {
        // Electric blue octagon + inner shield hex
        ctx.beginPath();
        for (let s = 0; s < 8; s++) {
          const a = (s * Math.PI) / 4 + Math.PI / 8;
          const rx = Math.cos(a) * 12.5 * pulse;
          const ry = Math.sin(a) * 12.5 * pulse;
          if (s === 0) ctx.moveTo(rx, ry);
          else ctx.lineTo(rx, ry);
        }
        ctx.closePath();
        ctx.fill();
        ctx.stroke();
        ctx.strokeStyle = '#E0FFFF';
        ctx.lineWidth = 1.6;
        ctx.beginPath();
        ctx.moveTo(0, -6.5);
        ctx.lineTo(6, -3);
        ctx.lineTo(5, 3);
        ctx.lineTo(0, 7);
        ctx.lineTo(-5, 3);
        ctx.lineTo(-6, -3);
        ctx.closePath();
        ctx.stroke();
      } else if (pk.kind === 'haste') {
        // Neon lime speed circle + double forward chevrons
        ctx.beginPath();
        ctx.arc(0, 0, 12 * pulse, 0, Math.PI * 2);
        ctx.fill();
        ctx.stroke();
        ctx.strokeStyle = '#EEFFDD';
        ctx.lineWidth = 2.2;
        ctx.lineCap = 'round';
        ctx.lineJoin = 'round';
        ctx.beginPath();
        ctx.moveTo(-5, -4.5);
        ctx.lineTo(-0.5, 0);
        ctx.lineTo(-5, 4.5);
        ctx.moveTo(0.5, -4.5);
        ctx.lineTo(5, 0);
        ctx.lineTo(0.5, 4.5);
        ctx.stroke();
      } else {
        // Apex Star ('mega-ammo'): spinning 8-point prismatic magenta-gold star!
        ctx.rotate(animTime * 2.1);
        ctx.beginPath();
        for (let s = 0; s < 16; s++) {
          const a = (s * Math.PI) / 8;
          const rr = (s % 2 === 0 ? 14 : 6.5) * pulse;
          if (s === 0) ctx.moveTo(Math.cos(a) * rr, Math.sin(a) * rr);
          else ctx.lineTo(Math.cos(a) * rr, Math.sin(a) * rr);
        }
        ctx.closePath();
        ctx.fillStyle = '#240529';
        ctx.fill();
        ctx.strokeStyle = '#FF00E5';
        ctx.stroke();
        ctx.fillStyle = '#FFD700';
        ctx.beginPath();
        ctx.arc(0, 0, 4.2, 0, Math.PI * 2);
        ctx.fill();
      }

      ctx.restore();
    }
  }

  // =========================================================================
  // PROXIMITY MINES & QUANTUM DECOYS
  // =========================================================================

  function drawMines(snapshot) {
    const mines = snapshot.mines;
    if (!Array.isArray(mines) || mines.length === 0) return;

    for (let i = 0; i < mines.length; i++) {
      const m = mines[i];
      const armed = (m.armTicksLeft || 0) <= 0;
      const col = armed ? m.color || '#FF1744' : '#FFC400';
      const blink = 0.5 + 0.5 * Math.sin(animTime * (armed ? 12 : 6) + m.id);

      ctx.save();
      ctx.translate(m.x, m.y);

      // Proximity trigger radius preview
      ctx.strokeStyle = hexToRgba(col, armed ? 0.24 + 0.14 * blink : 0.18);
      ctx.lineWidth = 1.2;
      ctx.setLineDash([4, 4]);
      ctx.beginPath();
      ctx.arc(0, 0, m.triggerRadius || 28, 0, Math.PI * 2);
      ctx.stroke();
      ctx.setLineDash([]);

      // Spiky mine casing
      ctx.fillStyle = '#180814';
      ctx.strokeStyle = col;
      ctx.lineWidth = 1.6;
      ctx.beginPath();
      for (let s = 0; s < 12; s++) {
        const a = (s * Math.PI) / 6;
        const r = s % 2 === 0 ? 9 : 6;
        if (s === 0) ctx.moveTo(Math.cos(a) * r, Math.sin(a) * r);
        else ctx.lineTo(Math.cos(a) * r, Math.sin(a) * r);
      }
      ctx.closePath();
      ctx.fill();
      ctx.stroke();

      // Blinking core LED
      ctx.fillStyle = armed ? (blink > 0.5 ? '#FFFFFF' : '#FF1744') : '#FFC400';
      ctx.beginPath();
      ctx.arc(0, 0, 3, 0, Math.PI * 2);
      ctx.fill();
      ctx.restore();

      if (armed && blink > 0.45) {
        glowAtlas.drawGlow(ctx, col, m.x, m.y, 16, 0.45 * blink);
      }
    }
  }

  function drawDecoys(snapshot) {
    const decoys = snapshot.decoys;
    if (!Array.isArray(decoys) || decoys.length === 0) return;

    for (let i = 0; i < decoys.length; i++) {
      const d = decoys[i];
      const flicker = 0.5 + 0.18 * Math.sin(animTime * 28 + d.id * 3);
      const r = d.radius || 15;
      const col = d.color || '#BF00FF';

      glowAtlas.drawGlow(ctx, col, d.x, d.y, r * 1.6, 0.34);

      ctx.save();
      ctx.translate(d.x, d.y);
      ctx.globalAlpha = flicker;

      // Chromatic cyan-violet ghost jitter
      const jx = Math.sin(animTime * 42 + d.id) * 1.4;
      ctx.save();
      ctx.translate(jx, 0);
      ctx.rotate(d.heading);
      ctx.strokeStyle = '#00F5FF';
      ctx.lineWidth = 1.4;
      ctx.setLineDash([4, 3]);
      ctx.beginPath();
      for (let s = 0; s < 6; s++) {
        const a = (s * Math.PI) / 3;
        const px = Math.cos(a) * r;
        const py = Math.sin(a) * r * 0.88;
        if (s === 0) ctx.moveTo(px, py);
        else ctx.lineTo(px, py);
      }
      ctx.closePath();
      ctx.fillStyle = hexToRgba(col, 0.22);
      ctx.fill();
      ctx.stroke();
      ctx.restore();

      ctx.rotate(d.turretAngle);
      ctx.strokeStyle = '#FFD700';
      ctx.lineWidth = 1.5;
      ctx.strokeRect(2, -4, r * 0.9, 3);
      ctx.strokeRect(2, 1, r * 0.9, 3);
      ctx.restore();

      // Tiny HOLO badge
      ctx.save();
      ctx.font = '700 8px ui-monospace, SFMono-Regular, Menlo, Consolas, monospace';
      ctx.textAlign = 'center';
      ctx.fillStyle = 'rgba(248, 220, 255, 0.85)';
      ctx.fillText('HOLO', d.x, d.y - r - 6);
      ctx.restore();
    }
  }

  // =========================================================================
  // ARCHETYPE HULL SILHOUETTES + TURRETS + BUFFS + ON-TANK HUD
  // =========================================================================

  function drawTankTrails(snapshot) {
    if (perfTier >= 2) return;
    /** @type {Map<string, any>} */
    const tankById = new Map();
    for (const t of snapshot.tanks) tankById.set(t.id, t);

    ctx.save();
    ctx.globalCompositeOperation = 'lighter';
    ctx.lineCap = 'round';
    for (const [id, pts] of tankTrails.entries()) {
      if (pts.length < 2) continue;
      const tank = tankById.get(id);
      if (!tank || !tank.alive) continue;
      const col = tank.ramTicks > 0 ? '#FFE100' : tank.color;
      for (let k = 1; k < pts.length; k++) {
        const frac = k / pts.length;
        ctx.strokeStyle = hexToRgba(col, frac * (pts[k].ram ? 0.55 : 0.24));
        ctx.lineWidth = (pts[k].ram ? 14 : Math.max(4, (tank.radius || 14) * 0.45)) * frac;
        ctx.beginPath();
        ctx.moveTo(pts[k - 1].x, pts[k - 1].y);
        ctx.lineTo(pts[k].x, pts[k].y);
        ctx.stroke();
      }
    }
    ctx.restore();
  }

  function drawArchetypeChassisAndTurret(tank, pal, recoil) {
    const r = tank.radius || TANK_RADIUS;
    const shape = tank.hullShape || 'classic';
    const speed = Math.hypot(tank.vx, tank.vy);
    const overcharged = (tank.overchargeTicks || 0) > 0;
    const barrelAccent = overcharged ? '#FFD700' : pal.primary;

    // --- CHASSIS (heading) ---
    ctx.save();
    ctx.rotate(tank.heading);

    if (shape === 'diamond-wedge') {
      // A-Star PATHBREAKER (r=13.5): Angular diamond-wedge + split front prongs + 4 animated vertex pips
      ctx.fillStyle = '#071426';
      ctx.strokeStyle = pal.primary;
      ctx.lineWidth = 2.1;
      ctx.beginPath();
      ctx.moveTo(r * 0.72, -r * 0.88);
      ctx.lineTo(r * 1.38, -r * 0.52);
      ctx.lineTo(r * 1.0, -r * 0.26);
      ctx.lineTo(r * 1.0, r * 0.26);
      ctx.lineTo(r * 1.38, r * 0.52);
      ctx.lineTo(r * 0.72, r * 0.88);
      ctx.lineTo(-r * 0.96, r * 0.82);
      ctx.lineTo(-r * 1.24, 0);
      ctx.lineTo(-r * 0.96, -r * 0.82);
      ctx.closePath();
      ctx.fill();
      ctx.stroke();

      // Inner prism core plate
      ctx.fillStyle = hexToRgba(pal.primary, 0.2);
      ctx.beginPath();
      ctx.moveTo(r * 0.55, -r * 0.5);
      ctx.lineTo(r * 0.92, 0);
      ctx.lineTo(r * 0.55, r * 0.5);
      ctx.lineTo(-r * 0.65, r * 0.45);
      ctx.lineTo(-r * 0.82, 0);
      ctx.lineTo(-r * 0.65, -r * 0.45);
      ctx.closePath();
      ctx.fill();

      // 4 animated vertex pips
      const pipPulse = 1.6 + 0.6 * Math.sin(animTime * 9);
      ctx.fillStyle = pal.core;
      const verts = [
        [r * 0.68, -r * 0.78],
        [r * 0.68, r * 0.78],
        [-r * 0.86, -r * 0.72],
        [-r * 0.86, r * 0.72],
      ];
      for (let v = 0; v < verts.length; v++) {
        ctx.beginPath();
        ctx.arc(verts[v][0], verts[v][1], pipPulse, 0, Math.PI * 2);
        ctx.fill();
      }
    } else if (shape === 'delta-dart') {
      // FlowField SLIPSTREAM (r=10.5): Featherweight tri-wing hover-dart + neon-lime rear thruster jets!
      const thrustLen = 7 + (speed / 198) * 9 + Math.sin(animTime * 34) * 2.5;
      ctx.fillStyle = pal.accent;
      ctx.beginPath();
      ctx.moveTo(-r * 0.85, -r * 0.45);
      ctx.lineTo(-r * 0.85 - thrustLen, -r * 0.65);
      ctx.lineTo(-r * 0.6, -r * 0.15);
      ctx.closePath();
      ctx.fill();
      ctx.beginPath();
      ctx.moveTo(-r * 0.85, r * 0.45);
      ctx.lineTo(-r * 0.85 - thrustLen, r * 0.65);
      ctx.lineTo(-r * 0.6, r * 0.15);
      ctx.closePath();
      ctx.fill();

      // Tri-wing delta fuselage
      ctx.fillStyle = '#071B10';
      ctx.strokeStyle = pal.primary;
      ctx.lineWidth = 2.0;
      ctx.beginPath();
      ctx.moveTo(r * 1.48, 0);
      ctx.lineTo(-r * 0.55, -r * 1.12);
      ctx.lineTo(-r * 1.15, -r * 0.75);
      ctx.lineTo(-r * 0.72, 0);
      ctx.lineTo(-r * 1.15, r * 0.75);
      ctx.lineTo(-r * 0.55, r * 1.12);
      ctx.closePath();
      ctx.fill();
      ctx.stroke();

      // Twin swept seeker pods
      ctx.fillStyle = '#0A2916';
      ctx.strokeStyle = pal.accent;
      ctx.lineWidth = 1.3;
      roundedRectPath(ctx, -r * 0.42, -r * 1.05, r * 0.82, r * 0.34, 1.5);
      ctx.fill();
      ctx.stroke();
      roundedRectPath(ctx, -r * 0.42, r * 0.71, r * 0.82, r * 0.34, 1.5);
      ctx.fill();
      ctx.stroke();
    } else if (shape === 'hex-cruiser') {
      // MonteCarlo GAMBIT (r=15): Broad hexagonal casino-tech cruiser + probability exhaust vents
      ctx.fillStyle = '#16072B';
      ctx.strokeStyle = pal.primary;
      ctx.lineWidth = 2.2;
      ctx.beginPath();
      ctx.moveTo(r * 0.82, -r * 0.72);
      ctx.lineTo(r * 1.18, 0);
      ctx.lineTo(r * 0.82, r * 0.72);
      ctx.lineTo(-r * 0.72, r * 0.88);
      ctx.lineTo(-r * 1.12, r * 0.36);
      ctx.lineTo(-r * 1.12, -r * 0.36);
      ctx.lineTo(-r * 0.72, -r * 0.88);
      ctx.closePath();
      ctx.fill();
      ctx.stroke();

      // Violet/gold rear exhaust vents
      ctx.fillStyle = pal.accent;
      ctx.fillRect(-r * 1.18, -r * 0.55, 4, 4);
      ctx.fillRect(-r * 1.18, r * 0.55 - 4, 4, 4);
    } else if (shape === 'recon-strider') {
      // BayesHunter PHANTOM ORACLE (r=12): Long razor-slim strider + twin rear radar fins
      ctx.fillStyle = hexToRgba(pal.primary, 0.45);
      ctx.strokeStyle = pal.primary;
      ctx.lineWidth = 1.4;
      ctx.beginPath();
      ctx.moveTo(-r * 0.75, -r * 0.55);
      ctx.lineTo(-r * 1.42, -r * 1.08);
      ctx.lineTo(-r * 0.52, -r * 0.96);
      ctx.closePath();
      ctx.fill();
      ctx.stroke();
      ctx.beginPath();
      ctx.moveTo(-r * 0.75, r * 0.55);
      ctx.lineTo(-r * 1.42, r * 1.08);
      ctx.lineTo(-r * 0.52, r * 0.96);
      ctx.closePath();
      ctx.fill();
      ctx.stroke();

      // Razor hull
      ctx.fillStyle = '#200519';
      ctx.strokeStyle = pal.primary;
      ctx.lineWidth = 2.0;
      ctx.beginPath();
      ctx.moveTo(r * 1.32, 0);
      ctx.lineTo(r * 0.92, -r * 0.5);
      ctx.lineTo(-r * 1.0, -r * 0.68);
      ctx.lineTo(-r * 1.24, 0);
      ctx.lineTo(-r * 1.0, r * 0.68);
      ctx.lineTo(r * 0.92, r * 0.5);
      ctx.closePath();
      ctx.fill();
      ctx.stroke();
    } else if (shape === 'brawler-tusks') {
      // GreedyBlitz OVERCLOCK (r=16): Wide armored street-brawler + jagged front ramming tusks + turbo vents
      // Heavy treads
      ctx.fillStyle = '#190A04';
      ctx.strokeStyle = hexToRgba(pal.primary, 0.72);
      ctx.lineWidth = 1.4;
      roundedRectPath(ctx, -r * 0.96, -r * 0.94, r * 1.84, r * 0.36, 2.5);
      ctx.fill();
      ctx.stroke();
      roundedRectPath(ctx, -r * 0.96, r * 0.58, r * 1.84, r * 0.36, 2.5);
      ctx.fill();
      ctx.stroke();

      // Rear roaring turbo flames (huge during Nitro Ram!)
      const isRam = (tank.ramTicks || 0) > 0;
      const fLen = isRam ? 22 + Math.sin(animTime * 45) * 6 : 6 + (speed / 170) * 6;
      ctx.fillStyle = isRam ? '#FFE100' : '#FF6A00';
      ctx.beginPath();
      ctx.moveTo(-r * 0.95, -r * 0.44);
      ctx.lineTo(-r * 0.95 - fLen, -r * 0.24);
      ctx.lineTo(-r * 0.95, -r * 0.08);
      ctx.moveTo(-r * 0.95, r * 0.08);
      ctx.lineTo(-r * 0.95 - fLen, r * 0.24);
      ctx.lineTo(-r * 0.95, r * 0.44);
      ctx.fill();

      // Jagged front ramming tusks
      ctx.fillStyle = isRam ? '#FFFFFF' : pal.accent;
      ctx.strokeStyle = pal.primary;
      ctx.lineWidth = 1.2;
      ctx.beginPath();
      ctx.moveTo(r * 0.72, -r * 0.8);
      ctx.lineTo(r * 1.42, -r * 0.46);
      ctx.lineTo(r * 0.86, -r * 0.26);
      ctx.closePath();
      ctx.fill();
      ctx.stroke();
      ctx.beginPath();
      ctx.moveTo(r * 0.72, r * 0.8);
      ctx.lineTo(r * 1.42, r * 0.46);
      ctx.lineTo(r * 0.86, r * 0.26);
      ctx.closePath();
      ctx.fill();
      ctx.stroke();

      // Brawler core hull
      ctx.fillStyle = '#240C04';
      ctx.strokeStyle = pal.primary;
      ctx.lineWidth = 2.2;
      roundedRectPath(ctx, -r * 0.92, -r * 0.68, r * 1.84, r * 1.36, 4);
      ctx.fill();
      ctx.stroke();

      // Blazing Plasma Plow cone during active Nitro Siege-Ram!
      if (isRam) {
        ctx.save();
        ctx.globalCompositeOperation = 'lighter';
        ctx.fillStyle = 'rgba(255, 106, 0, 0.45)';
        ctx.strokeStyle = '#FFE100';
        ctx.lineWidth = 2.6;
        ctx.beginPath();
        ctx.moveTo(r * 0.8, -r * 1.25);
        ctx.quadraticCurveTo(r * 1.95, 0, r * 0.8, r * 1.25);
        ctx.lineTo(r * 1.25, 0);
        ctx.closePath();
        ctx.fill();
        ctx.stroke();
        ctx.restore();
      }
    } else if (shape === 'siege-octagon' || shape === 'boss-dreadnought') {
      // ThreatMinimax AEGIS BASTION (r=19) & APEX BOSS DREADNOUGHT (r=28)!
      const isBoss = shape === 'boss-dreadnought' || tank.isBoss;
      const enraged = isBoss && (tank.bossPhase || 1) >= 2;

      if (isBoss) {
        // Rotating outer dreadnought threat halo
        ctx.save();
        ctx.rotate(animTime * (enraged ? 2.4 : 0.9));
        ctx.strokeStyle = enraged ? '#FF1744' : pal.primary;
        ctx.lineWidth = enraged ? 2.6 : 1.8;
        ctx.setLineDash([12, 7]);
        ctx.beginPath();
        ctx.arc(0, 0, r + 6, 0, Math.PI * 2);
        ctx.stroke();
        ctx.setLineDash([]);
        ctx.restore();
      }

      // Chamfered octagonal heavy hull
      ctx.fillStyle = enraged ? '#300410' : '#1E050D';
      ctx.strokeStyle = enraged ? '#FFD700' : pal.primary;
      ctx.lineWidth = isBoss ? 2.8 : 2.3;
      ctx.beginPath();
      const k1 = r * 0.62;
      const k2 = r * 1.02;
      ctx.moveTo(k1, -k2);
      ctx.lineTo(k2, -k1);
      ctx.lineTo(k2, k1);
      ctx.lineTo(k1, k2);
      ctx.lineTo(-k1, k2);
      ctx.lineTo(-k2, k1);
      ctx.lineTo(-k2, -k1);
      ctx.lineTo(-k1, -k2);
      ctx.closePath();
      ctx.fill();
      ctx.stroke();

      // Reactive armor inner octagon
      ctx.fillStyle = hexToRgba(pal.primary, isBoss ? 0.24 : 0.16);
      ctx.strokeStyle = isBoss ? '#FFD700' : hexToRgba(pal.primary, 0.6);
      ctx.lineWidth = 1.2;
      ctx.beginPath();
      const s1 = k1 * 0.68;
      const s2 = k2 * 0.68;
      ctx.moveTo(s1, -s2);
      ctx.lineTo(s2, -s1);
      ctx.lineTo(s2, s1);
      ctx.lineTo(s1, s2);
      ctx.lineTo(-s1, s2);
      ctx.lineTo(-s2, s1);
      ctx.lineTo(-s2, -s1);
      ctx.lineTo(-s1, -s2);
      ctx.closePath();
      ctx.fill();
      ctx.stroke();

      // Rear glowing mine-drop hatch (emerald/gold accent)
      ctx.fillStyle = isBoss ? '#FFD700' : pal.accent;
      roundedRectPath(ctx, -r * 0.92, -r * 0.28, r * 0.24, r * 0.56, 2);
      ctx.fill();
    } else {
      // Classic Parity standard tank
      ctx.fillStyle = '#090F1E';
      ctx.strokeStyle = hexToRgba(pal.primary, 0.65);
      ctx.lineWidth = 1.3;
      roundedRectPath(ctx, -r * 1.05, -r * 0.96, r * 2.1, r * 0.44, 2);
      ctx.fill();
      ctx.stroke();
      roundedRectPath(ctx, -r * 1.05, r * 0.52, r * 2.1, r * 0.44, 2);
      ctx.fill();
      ctx.stroke();

      ctx.fillStyle = '#111E38';
      ctx.strokeStyle = pal.primary;
      ctx.lineWidth = 2.0;
      roundedRectPath(ctx, -r * 0.96, -r * 0.68, r * 1.92, r * 1.36, 3.5);
      ctx.fill();
      ctx.stroke();
    }
    ctx.restore();

    // --- TURRET & SIGNATURE WEAPON (turretAngle) ---
    ctx.save();
    ctx.rotate(tank.turretAngle);
    const wId = tank.weaponId || 'standard';
    const bScale = tank.isBoss ? 1.42 : 1.0;

    if (wId === 'ricochet') {
      // Prism capacitor rail barrel
      const bx = 3 - recoil.main;
      ctx.fillStyle = '#051020';
      ctx.strokeStyle = barrelAccent;
      ctx.lineWidth = 1.8;
      roundedRectPath(ctx, bx, -3.5 * bScale, 19 * bScale, 7 * bScale, 2);
      ctx.fill();
      ctx.stroke();
      ctx.strokeStyle = pal.core;
      ctx.lineWidth = 1.8;
      ctx.beginPath();
      ctx.moveTo(bx + 3, 0);
      ctx.lineTo(bx + 17 * bScale, 0);
      ctx.stroke();
      // Diamond turret cap
      ctx.fillStyle = '#071428';
      ctx.strokeStyle = pal.primary;
      ctx.lineWidth = 2;
      const td = 7.8 * bScale;
      ctx.beginPath();
      ctx.moveTo(td, 0);
      ctx.lineTo(0, td);
      ctx.lineTo(-td, 0);
      ctx.lineTo(0, -td);
      ctx.closePath();
      ctx.fill();
      ctx.stroke();
    } else if (wId === 'homing') {
      // Needle nose + twin side seeker rails
      const bx = 2 - recoil.main * 0.7;
      ctx.fillStyle = '#061A0E';
      ctx.strokeStyle = barrelAccent;
      ctx.lineWidth = 1.6;
      roundedRectPath(ctx, bx, -2 * bScale, 15 * bScale, 4 * bScale, 1.5);
      ctx.fill();
      ctx.stroke();
      ctx.fillStyle = pal.accent;
      ctx.fillRect(bx + 4, -6.5 * bScale, 7 * bScale, 2.2 * bScale);
      ctx.fillRect(bx + 4, 4.3 * bScale, 7 * bScale, 2.2 * bScale);
      ctx.fillStyle = '#061C10';
      ctx.strokeStyle = pal.primary;
      ctx.lineWidth = 1.9;
      ctx.beginPath();
      ctx.arc(0, 0, 5.8 * bScale, 0, Math.PI * 2);
      ctx.fill();
      ctx.stroke();
    } else if (wId === 'spread') {
      // Twin wide-bore Flak scatter barrels + spinning holographic octahedron core!
      const bx = 3 - recoil.main;
      ctx.fillStyle = '#120524';
      ctx.strokeStyle = barrelAccent;
      ctx.lineWidth = 1.6;
      roundedRectPath(ctx, bx, -6.4 * bScale, 15 * bScale, 4.6 * bScale, 1.5);
      ctx.fill();
      ctx.stroke();
      roundedRectPath(ctx, bx, 1.8 * bScale, 15 * bScale, 4.6 * bScale, 1.5);
      ctx.fill();
      ctx.stroke();

      // Spinning octahedron core
      ctx.save();
      ctx.rotate(animTime * 2.6);
      const td = 8.4 * bScale;
      ctx.fillStyle = '#1D0838';
      ctx.strokeStyle = pal.accent;
      ctx.lineWidth = 1.8;
      ctx.beginPath();
      ctx.moveTo(td, 0);
      ctx.lineTo(0, td);
      ctx.lineTo(-td, 0);
      ctx.lineTo(0, -td);
      ctx.closePath();
      ctx.fill();
      ctx.stroke();
      ctx.restore();
    } else if (wId === 'laser') {
      // Oversized split electromagnetic Phase Rail barrel!
      const bx = 2 - recoil.main;
      const len = 23 * bScale;
      const charging = (tank.chargeTicksLeft || 0) > 0;
      ctx.fillStyle = '#1E0418';
      ctx.strokeStyle = charging ? '#FFFFFF' : barrelAccent;
      ctx.lineWidth = 1.6;
      roundedRectPath(ctx, bx, -4.6 * bScale, len, 2.6 * bScale, 1);
      ctx.fill();
      ctx.stroke();
      roundedRectPath(ctx, bx, 2.0 * bScale, len, 2.6 * bScale, 1);
      ctx.fill();
      ctx.stroke();
      // Glowing rail channel
      ctx.strokeStyle = charging ? '#FFFFFF' : pal.accent;
      ctx.lineWidth = charging ? 2.4 : 1.3;
      ctx.beginPath();
      ctx.moveTo(bx + 2, 0);
      ctx.lineTo(bx + len + 2, 0);
      ctx.stroke();

      ctx.fillStyle = '#190514';
      ctx.strokeStyle = pal.primary;
      ctx.lineWidth = 2;
      ctx.beginPath();
      ctx.arc(0, 0, 6.8 * bScale, 0, Math.PI * 2);
      ctx.fill();
      ctx.stroke();
    } else if (wId === 'vulcan') {
      // Dual alternating rotary Plasma Vulcan barrels!
      const lx = 3 - recoil.left;
      const rx = 3 - recoil.right;
      ctx.fillStyle = '#1C0A02';
      ctx.strokeStyle = barrelAccent;
      ctx.lineWidth = 1.6;
      roundedRectPath(ctx, lx, -6.8 * bScale, 17 * bScale, 3.8 * bScale, 1.4);
      ctx.fill();
      ctx.stroke();
      roundedRectPath(ctx, rx, 3.0 * bScale, 17 * bScale, 3.8 * bScale, 1.4);
      ctx.fill();
      ctx.stroke();
      // Glowing tips
      ctx.fillStyle = '#FFE100';
      ctx.fillRect(lx + 14 * bScale, -5.8 * bScale, 3 * bScale, 1.8 * bScale);
      ctx.fillRect(rx + 14 * bScale, 4.0 * bScale, 3 * bScale, 1.8 * bScale);

      ctx.fillStyle = '#200A03';
      ctx.strokeStyle = pal.primary;
      ctx.lineWidth = 2.1;
      ctx.beginPath();
      ctx.arc(0, 0, 8.2 * bScale, 0, Math.PI * 2);
      ctx.fill();
      ctx.stroke();
    } else if (wId === 'mortar') {
      // Heavy wide Siege Mortar drum turret with hydraulic recoil struts
      const bx = 2 - recoil.main;
      ctx.fillStyle = '#180408';
      ctx.strokeStyle = barrelAccent;
      ctx.lineWidth = 2.1;
      roundedRectPath(ctx, bx, -6.2 * bScale, 16 * bScale, 12.4 * bScale, 3);
      ctx.fill();
      ctx.stroke();
      // Muzzle ring
      ctx.fillStyle = '#FFD700';
      ctx.fillRect(bx + 12.5 * bScale, -4.6 * bScale, 3 * bScale, 9.2 * bScale);

      ctx.fillStyle = '#1B040A';
      ctx.strokeStyle = pal.primary;
      ctx.lineWidth = 2.3;
      ctx.beginPath();
      ctx.arc(0, 0, 10.2 * bScale, 0, Math.PI * 2);
      ctx.fill();
      ctx.stroke();
    } else {
      // Standard Cannon
      const bx = 4 - recoil.main;
      ctx.fillStyle = '#0F172A';
      ctx.strokeStyle = barrelAccent;
      ctx.lineWidth = 1.8;
      roundedRectPath(ctx, bx, -3 * bScale, 17 * bScale, 6 * bScale, 2);
      ctx.fill();
      ctx.stroke();
      ctx.fillStyle = pal.core;
      ctx.fillRect(bx + 13.5 * bScale, -1.5 * bScale, 3 * bScale, 3 * bScale);

      ctx.fillStyle = '#0C1426';
      ctx.strokeStyle = pal.primary;
      ctx.lineWidth = 2.0;
      ctx.beginPath();
      ctx.arc(0, 0, 8.0 * bScale, 0, Math.PI * 2);
      ctx.fill();
      ctx.stroke();
    }

    ctx.restore();
  }

  function drawTanks(snapshot, spotlightTankId, hoveredTankId, focusCtx, labelCollector, labelObstacles) {
    const labelScale = getCompactLabelScale();
    const isBossMode = snapshot.gameMode === 'boss-raid';
    const isCtf = snapshot.gameMode === 'ctf';
    const bossNovaSoon =
      isBossMode &&
      snapshot.modeState?.bossPhase >= 2 &&
      (snapshot.modeState?.novaCooldown ?? 999) <= 42;

    for (let i = 0; i < snapshot.tanks.length; i++) {
      const tank = snapshot.tanks[i];
      if (!tank.alive) continue;

      const pal = resolveTankPalette(tank);
      const r = tank.radius || TANK_RADIUS;
      const isSpot = spotlightTankId === tank.id;
      const isHover = hoveredTankId === tank.id;
      const recoil = barrelRecoil.get(tank.id) || { main: 0, left: 0, right: 0 };
      const explainer = getBrainExplainer(tank.strategyId, tank);

      // Cheap pre-baked additive neon underglow (zero shadowBlur!)
      glowAtlas.drawGlow(
        ctx,
        tank.isBoss && tank.bossPhase >= 2 ? '#FF1744' : pal.primary,
        tank.x,
        tank.y,
        r * (isSpot ? 2.5 : tank.isBoss ? 2.3 : 1.9),
        isSpot ? 0.62 : tank.isBoss ? 0.58 : 0.36
      );

      ctx.save();
      ctx.translate(tank.x, tank.y);

      // Team ring indicator in CTF / Boss Raid
      if (isCtf && tank.teamId) {
        const teamCol = tank.teamId === 'cyan' ? '#00F5FF' : '#FF1744';
        ctx.strokeStyle = hexToRgba(teamCol, 0.72);
        ctx.lineWidth = 2.2;
        ctx.beginPath();
        ctx.arc(0, 0, r + 4.5, 0, Math.PI * 2);
        ctx.stroke();
      } else if (isBossMode && !tank.isBoss) {
        ctx.strokeStyle = 'rgba(0, 245, 255, 0.42)';
        ctx.lineWidth = 1.4;
        ctx.beginPath();
        ctx.arc(0, 0, r + 3.5, 0, Math.PI * 2);
        ctx.stroke();
      }

      // Boss Phase 2 Nova charge warning ring!
      if (tank.isBoss && bossNovaSoon) {
        const prog = 1 - Math.max(0, snapshot.modeState.novaCooldown) / 42;
        ctx.strokeStyle = `rgba(255, 0, 153, ${(0.5 + 0.5 * Math.sin(animTime * 28)).toFixed(2)})`;
        ctx.lineWidth = 3.2;
        ctx.beginPath();
        ctx.arc(0, 0, r + 12 + prog * 18, 0, Math.PI * 2);
        ctx.stroke();
      }

      // Spotlight or hover selection reticle
      if (isSpot || isHover) {
        ctx.strokeStyle = isSpot ? '#FFFFFF' : hexToRgba(pal.primary, 0.9);
        ctx.lineWidth = isSpot ? 2.0 : 1.4;
        ctx.setLineDash([6, 4]);
        ctx.beginPath();
        ctx.arc(0, 0, r + 9, 0, Math.PI * 2);
        ctx.stroke();
        ctx.setLineDash([]);
      }

      // Active Buff Auras
      if ((tank.overchargeTicks || 0) > 0) {
        ctx.strokeStyle = `rgba(255, 215, 0, ${(0.6 + 0.35 * Math.sin(animTime * 14)).toFixed(2)})`;
        ctx.lineWidth = 2.4;
        ctx.beginPath();
        ctx.arc(0, 0, r + 5.5, 0, Math.PI * 2);
        ctx.stroke();
      }
      if ((tank.hasteTicks || 0) > 0) {
        ctx.strokeStyle = `rgba(57, 255, 20, ${(0.55 + 0.35 * Math.sin(animTime * 18)).toFixed(2)})`;
        ctx.lineWidth = 2.0;
        ctx.setLineDash([4, 4]);
        ctx.lineDashOffset = -animTime * 36;
        ctx.beginPath();
        ctx.arc(0, 0, r + 7.5, 0, Math.PI * 2);
        ctx.stroke();
        ctx.setLineDash([]);
      }
      if ((tank.spawnShieldTicks || 0) > 0) {
        ctx.strokeStyle = `rgba(224, 255, 255, ${(0.55 + 0.4 * Math.sin(animTime * 20)).toFixed(2)})`;
        ctx.lineWidth = 2.6;
        ctx.beginPath();
        ctx.arc(0, 0, r + 6.5, 0, Math.PI * 2);
        ctx.stroke();
      }

      // Draw bespoke archetype hull + turret!
      drawArchetypeChassisAndTurret(tank, pal, recoil);

      // Aegis Dome Overshield (translucent glowing hexagon shell!)
      if ((tank.shield || 0) > 0.5) {
        const shFrac = Math.min(1, tank.shield / (tank.maxShield || 40));
        const shR = r + 5.5;
        ctx.save();
        ctx.rotate(animTime * 0.7);
        ctx.fillStyle = `rgba(0, 229, 255, ${(0.08 + shFrac * 0.14).toFixed(2)})`;
        ctx.strokeStyle = `rgba(0, 229, 255, ${(0.55 + shFrac * 0.4).toFixed(2)})`;
        ctx.lineWidth = 2.0;
        ctx.beginPath();
        for (let s = 0; s < 6; s++) {
          const a = (s * Math.PI) / 3;
          if (s === 0) ctx.moveTo(Math.cos(a) * shR, Math.sin(a) * shR);
          else ctx.lineTo(Math.cos(a) * shR, Math.sin(a) * shR);
        }
        ctx.closePath();
        ctx.fill();
        ctx.stroke();
        ctx.restore();
      }

      // EMP Static Disruption Crackles
      if ((tank.empTicks || 0) > 0) {
        ctx.strokeStyle = '#FFFF44';
        ctx.lineWidth = 1.6;
        ctx.beginPath();
        for (let k = 0; k < 3; k++) {
          const a = animTime * 14 + k * 2.1;
          ctx.moveTo(Math.cos(a) * (r * 0.4), Math.sin(a) * (r * 0.4));
          ctx.lineTo(Math.cos(a + 0.4) * (r + 5), Math.sin(a + 0.4) * (r + 5));
        }
        ctx.stroke();
      }

      // Upright paradigm glyph (or golden Boss crown!) in turret center
      if (tank.isBoss) {
        ctx.fillStyle = '#FFD700';
        ctx.beginPath();
        ctx.moveTo(-6, 4);
        ctx.lineTo(-6, -5);
        ctx.lineTo(-2, 0);
        ctx.lineTo(0, -6);
        ctx.lineTo(2, 0);
        ctx.lineTo(6, -5);
        ctx.lineTo(6, 4);
        ctx.closePath();
        ctx.fill();
      } else {
        ctx.fillStyle = '#FFFFFF';
        ctx.font = `800 ${r < 12 ? 6.8 : 7.8}px ui-monospace, SFMono-Regular, Menlo, Consolas, monospace`;
        ctx.textAlign = 'center';
        ctx.textBaseline = 'middle';
        ctx.fillText(explainer.badge.slice(0, 3), 0, 0.5);
      }

      // --- ON-TANK COMPACT HP + SHIELD + AMMO + NAME ---
      const barW = (tank.isBoss ? 64 : 38) * Math.min(1.22, labelScale);
      const barH = (tank.isBoss ? 5.5 : 4.2) * Math.min(1.25, labelScale);
      const barY = r + 7;
      const hpFrac = Math.max(0, Math.min(1, tank.hp / Math.max(1, tank.maxHp)));

      ctx.fillStyle = 'rgba(3, 4, 14, 0.9)';
      ctx.fillRect(-barW / 2 - 1, barY - 1, barW + 2, barH + 2);

      const hpColor = hpFrac > 0.5 ? pal.primary : hpFrac > 0.25 ? '#FFD700' : '#FF1744';
      ctx.fillStyle = hpColor;
      ctx.fillRect(-barW / 2, barY, barW * hpFrac, barH);

      // Shield overlay sliver right above HP bar when shielded
      if ((tank.shield || 0) > 0.5) {
        const shFrac = Math.max(0, Math.min(1, tank.shield / Math.max(1, tank.maxShield || 40)));
        ctx.fillStyle = '#00E5FF';
        ctx.fillRect(-barW / 2, barY - 2.6, barW * shFrac, 2);
      }

      // Compact ammo pips (condensed nicely for 10-round Vulcan or Boss 20-round clips)
      const showPips = Math.min(10, tank.maxAmmo || 5);
      const pipGap = (showPips > 6 ? 4.4 : 6.4) * Math.min(1.16, labelScale);
      const pipStartX = -((showPips - 1) * pipGap) / 2;
      const pipY = barY + barH + 3.8;
      const pipR = (showPips > 6 ? 1.25 : 1.55) * Math.min(1.22, labelScale);
      const filledPips = Math.round((tank.ammo / Math.max(1, tank.maxAmmo)) * showPips);
      for (let a = 0; a < showPips; a++) {
        ctx.fillStyle =
          a < filledPips
            ? (tank.overchargeTicks || 0) > 0
              ? '#FFD700'
              : pal.core
            : 'rgba(110, 120, 160, 0.35)';
        ctx.beginPath();
        ctx.arc(pipStartX + a * pipGap, pipY, pipR, 0, Math.PI * 2);
        ctx.fill();
      }

      // Queue name pill for unified collision-avoiding placement + register tank body obstacle
      const nameStyle = focusCtx
        ? focusCtx.getLabelStyle(tank.id, 'name')
        : { alpha: 0.96, scale: 1, keep: true, isKey: isSpot };
      const isFocused = focusCtx?.focusTankId === tank.id;
      const isLeader = focusCtx?.leaderTankId === tank.id;
      const pillH = +(13.8 * labelScale * nameStyle.scale).toFixed(2);
      const idealLabelY = tank.y + pipY + 4 + pillH * 0.5;

      if (labelObstacles) {
        labelObstacles.push({
          x: tank.x,
          y: tank.y + 4,
          w: Math.max(barW + 4, r * 2.15),
          h: r * 2.15 + barH + 12,
          hard: false,
        });
      }

      if (labelCollector && nameStyle.keep) {
        labelCollector.push({
          id: `name:${tank.id}`,
          kind: 'name',
          tankId: tank.id,
          text: tank.name,
          anchorX: tank.x,
          anchorY: tank.y + pipY + 2,
          idealX: tank.x,
          idealY: idealLabelY,
          priority: isFocused ? 100 : isLeader ? 92 : 78,
          alpha: nameStyle.alpha,
          scale: labelScale * nameStyle.scale,
          color: tank.isBoss ? '#FFD700' : pal.primary,
          textColor: tank.isBoss ? '#FFD700' : '#FFFFFF',
          bgAlpha: isFocused || isLeader ? 0.94 : 0.86,
          borderWidth: (isFocused ? 1.45 : 1.0) * Math.min(1.2, labelScale),
          icon: tank.isBoss ? 'star' : null,
          isKey: isFocused || isLeader,
        });
      }

      ctx.restore();

      // Carried CTF Energy Core levitating visibly above carrier!
      if (tank.carryingCore) {
        const coreCol = tank.carryingCore === 'cyan' ? '#00F5FF' : '#FF1744';
        drawEnergyCore(tank.x, tank.y - r - 18, coreCol, false, 0);
      }
    }
  }

  // =========================================================================
  // ALL PROJECTILES, PHASE RAIL-BEAMS & IN-FLIGHT PARABOLIC MORTARS
  // =========================================================================

  function drawProjectilesBeamsAndMortars(snapshot) {
    /** @type {Map<string, string>} */
    const colorByTank = new Map();
    for (const t of snapshot.tanks) colorByTank.set(t.id, t.color);

    // 1. Projectiles (Ricochet Prisms, Homing Seekers, Flak / Gold Jackpot, Vulcan, Nova, Standard)
    for (let i = 0; i < snapshot.projectiles.length; i++) {
      const p = snapshot.projectiles[i];
      const ownerCol = colorByTank.get(p.ownerId) || '#00F5FF';
      const baseColor = p.isJackpot
        ? '#FFD700'
        : p.kind === 'nova'
          ? '#FF0099'
          : p.deflected
            ? '#39FF14'
            : p.empowered
              ? '#FF00E5'
              : ownerCol;

      // Additive neon trail
      const trail = bulletTrails.get(p.id);
      if (trail && trail.length > 1) {
        ctx.save();
        ctx.globalCompositeOperation = 'lighter';
        ctx.lineCap = 'round';
        for (let k = 1; k < trail.length; k++) {
          const frac = k / trail.length;
          ctx.strokeStyle = hexToRgba(baseColor, frac * 0.72);
          ctx.lineWidth = (p.kind === 'vulcan' ? 2.2 : p.kind === 'homing' ? 3.2 : 3.6) * frac;
          ctx.beginPath();
          ctx.moveTo(trail[k - 1].x, trail[k - 1].y);
          ctx.lineTo(trail[k].x, trail[k].y);
          ctx.stroke();
        }
        ctx.restore();
      }

      // Cheap pre-baked additive glow halo
      const glowR = p.isJackpot ? 15 : p.kind === 'nova' ? 16 : p.kind === 'ricochet' ? 14 + (p.bounceCount || 0) * 3 : 11;
      glowAtlas.drawGlow(ctx, baseColor, p.x, p.y, glowR, 0.78);

      ctx.save();
      ctx.translate(p.x, p.y);
      ctx.rotate(p.angle);

      if (p.kind === 'ricochet') {
        // Faceted glowing prism crystal bolt!
        ctx.fillStyle = baseColor;
        ctx.beginPath();
        ctx.moveTo(8, 0);
        ctx.lineTo(1, -4.2);
        ctx.lineTo(-7, 0);
        ctx.lineTo(1, 4.2);
        ctx.closePath();
        ctx.fill();
        ctx.fillStyle = '#FFFFFF';
        ctx.beginPath();
        ctx.moveTo(4.5, 0);
        ctx.lineTo(0.5, -2);
        ctx.lineTo(-3.5, 0);
        ctx.lineTo(0.5, 2);
        ctx.closePath();
        ctx.fill();
      } else if (p.kind === 'homing') {
        // Swept-fin micro-missile + lime thruster flare
        ctx.fillStyle = '#CCFF00';
        ctx.beginPath();
        ctx.moveTo(-6, 0);
        ctx.lineTo(-11 - (animTime * 40) % 4, -2.2);
        ctx.lineTo(-11 - (animTime * 40) % 4, 2.2);
        ctx.closePath();
        ctx.fill();

        ctx.fillStyle = baseColor;
        ctx.beginPath();
        ctx.moveTo(7.5, 0);
        ctx.lineTo(-3, -4.2);
        ctx.lineTo(-5.5, -4.2);
        ctx.lineTo(-3.5, 0);
        ctx.lineTo(-5.5, 4.2);
        ctx.lineTo(-3, 4.2);
        ctx.closePath();
        ctx.fill();
        ctx.fillStyle = '#FFFFFF';
        ctx.fillRect(-1, -1.2, 5.5, 2.4);
      } else if (p.kind === 'spread') {
        // Flak pellets (or blazing gold Jackpot stars!)
        const rad = p.isJackpot ? 4.2 : 3.2;
        ctx.fillStyle = baseColor;
        ctx.beginPath();
        ctx.arc(0, 0, rad, 0, Math.PI * 2);
        ctx.fill();
        ctx.fillStyle = '#FFFFFF';
        ctx.beginPath();
        ctx.arc(0, 0, rad * 0.5, 0, Math.PI * 2);
        ctx.fill();
      } else if (p.kind === 'vulcan') {
        // Elongated rapid plasma needle
        ctx.fillStyle = '#FF6A00';
        roundedRectPath(ctx, -7.5, -2.2, 14, 4.4, 2);
        ctx.fill();
        ctx.fillStyle = '#FFF5CC';
        roundedRectPath(ctx, -4, -1.1, 8.5, 2.2, 1);
        ctx.fill();
      } else if (p.kind === 'nova') {
        // Boss Phase 2 bullet-hell energy orb!
        ctx.fillStyle = '#FF0099';
        ctx.beginPath();
        ctx.arc(0, 0, 5.2, 0, Math.PI * 2);
        ctx.fill();
        ctx.strokeStyle = '#FFD700';
        ctx.lineWidth = 1.4;
        ctx.stroke();
        ctx.fillStyle = '#FFFFFF';
        ctx.beginPath();
        ctx.arc(0, 0, 2.5, 0, Math.PI * 2);
        ctx.fill();
      } else {
        // Standard neon bolt
        ctx.fillStyle = baseColor;
        roundedRectPath(ctx, -6, -2.8, 11.5, 5.6, 2.8);
        ctx.fill();
        ctx.fillStyle = '#FFFFFF';
        roundedRectPath(ctx, -3, -1.4, 6.5, 2.8, 1.4);
        ctx.fill();
      }

      if (p.deflected || p.empowered) {
        ctx.strokeStyle = p.empowered ? '#FFD700' : '#39FF14';
        ctx.lineWidth = 1.4;
        ctx.beginPath();
        ctx.arc(0, 0, 7.5, 0, Math.PI * 2);
        ctx.stroke();
      }
      ctx.restore();
    }

    // 2. Fired Phase Rail-Beams (dual-pass additive laser tubes — zero shadowBlur!)
    if (Array.isArray(snapshot.beams)) {
      for (let i = 0; i < snapshot.beams.length; i++) {
        const b = snapshot.beams[i];
        const alpha = Math.max(0.15, Math.min(1, b.ttl / 6));
        const col = b.color || '#FF0099';

        ctx.save();
        ctx.globalCompositeOperation = 'lighter';
        ctx.lineCap = 'round';

        // Outer additive bloom
        ctx.strokeStyle = hexToRgba(col, 0.42 * alpha);
        ctx.lineWidth = (b.width || 7) * 2.8 * alpha;
        ctx.beginPath();
        ctx.moveTo(b.x0, b.y0);
        ctx.lineTo(b.x1, b.y1);
        ctx.stroke();

        // Mid saturated laser tube
        ctx.strokeStyle = hexToRgba(col, 0.9 * alpha);
        ctx.lineWidth = (b.width || 7) * 1.15 * alpha;
        ctx.beginPath();
        ctx.moveTo(b.x0, b.y0);
        ctx.lineTo(b.x1, b.y1);
        ctx.stroke();

        // White-hot inner core
        ctx.strokeStyle = `rgba(255, 255, 255, ${alpha.toFixed(2)})`;
        ctx.lineWidth = Math.max(1.8, (b.width || 7) * 0.42 * alpha);
        ctx.beginPath();
        ctx.moveTo(b.x0, b.y0);
        ctx.lineTo(b.x1, b.y1);
        ctx.stroke();
        ctx.restore();

        glowAtlas.drawGlow(ctx, col, b.x0, b.y0, 22 * alpha, 0.9);
        glowAtlas.drawGlow(ctx, col, b.x1, b.y1, 26 * alpha, 0.95);
        if (b.piercedBrick && b.pierceX != null && b.pierceY != null) {
          glowAtlas.drawGlow(ctx, '#FFD700', b.pierceX, b.pierceY, 24 * alpha, 0.95);
        }
      }
    }

    // 3. In-flight Parabolic Siege Mortar Shells (flying OVER walls!)
    if (Array.isArray(snapshot.mortars)) {
      for (let i = 0; i < snapshot.mortars.length; i++) {
        const m = snapshot.mortars[i];
        const alt = m.altitude || 0;
        const liftY = alt * 76;
        const shellScale = 1 + alt * 0.85;
        const col = m.color || '#FF1744';

        // Parabolic dashed flight arc guide
        ctx.save();
        ctx.strokeStyle = hexToRgba(col, 0.34);
        ctx.lineWidth = 1.4;
        ctx.setLineDash([4, 5]);
        ctx.beginPath();
        ctx.moveTo(m.startX, m.startY);
        const ctrlX = (m.startX + m.targetX) * 0.5;
        const ctrlY = (m.startY + m.targetY) * 0.5 - 110;
        ctx.quadraticCurveTo(ctrlX, ctrlY, m.targetX, m.targetY);
        ctx.stroke();
        ctx.setLineDash([]);

        // Ground shadow along flat projection
        ctx.fillStyle = 'rgba(0, 0, 0, 0.48)';
        ctx.beginPath();
        ctx.ellipse(m.x, m.y, 7 * (1 - alt * 0.35), 4 * (1 - alt * 0.35), 0, 0, Math.PI * 2);
        ctx.fill();
        ctx.restore();

        // Lifted blazing mortar warhead
        const sx = m.x;
        const sy = m.y - liftY;
        glowAtlas.drawGlow(ctx, col, sx, sy, 18 * shellScale, 0.82);

        ctx.save();
        ctx.translate(sx, sy);
        ctx.scale(shellScale, shellScale);
        ctx.fillStyle = col;
        ctx.strokeStyle = '#FFD700';
        ctx.lineWidth = 1.6;
        ctx.beginPath();
        ctx.arc(0, 0, 5.5, 0, Math.PI * 2);
        ctx.fill();
        ctx.stroke();
        ctx.fillStyle = '#FFFFFF';
        ctx.beginPath();
        ctx.arc(-1, -1, 2.2, 0, Math.PI * 2);
        ctx.fill();
        ctx.restore();
      }
    }
  }

  // =========================================================================
  // FOG OF WAR & SHRINKING NEON STORM
  // =========================================================================

  function drawFogRadarLayer(snapshot, spotlightTankId, enabledTankIds) {
    const radar = snapshot.radarRange;
    if (!Number.isFinite(radar)) return;

    const { width, height } = snapshot.arena;
    const spotTank = spotlightTankId
      ? snapshot.tanks.find((t) => t.id === spotlightTankId && t.alive)
      : null;

    if (spotTank) {
      ctx.save();
      ctx.beginPath();
      ctx.rect(0, 0, width, height);
      ctx.arc(spotTank.x, spotTank.y, radar, 0, Math.PI * 2, true);
      ctx.fillStyle = 'rgba(2, 2, 10, 0.68)';
      ctx.fill('evenodd');

      ctx.strokeStyle = hexToRgba(spotTank.color, 0.72);
      ctx.lineWidth = 1.8;
      ctx.setLineDash([8, 6]);
      ctx.beginPath();
      ctx.arc(spotTank.x, spotTank.y, radar, 0, Math.PI * 2);
      ctx.stroke();
      ctx.setLineDash([]);

      const sweep = (animTime * 1.55) % (Math.PI * 2);
      ctx.beginPath();
      ctx.moveTo(spotTank.x, spotTank.y);
      ctx.arc(spotTank.x, spotTank.y, radar, sweep - 0.38, sweep);
      ctx.closePath();
      ctx.fillStyle = hexToRgba(spotTank.color, 0.12);
      ctx.fill();
      ctx.restore();
    } else {
      // Overview mode: subtle darkness veil outside union-ish feel + clear sensor rings
      ctx.save();
      ctx.lineWidth = 1.2;
      ctx.setLineDash([5, 6]);
      for (const t of snapshot.tanks) {
        if (!t.alive || !enabledTankIds.has(t.id)) continue;
        ctx.strokeStyle = hexToRgba(t.color, 0.28);
        ctx.beginPath();
        ctx.arc(t.x, t.y, radar, 0, Math.PI * 2);
        ctx.stroke();
      }
      ctx.restore();
    }
  }

  function drawStorm(snapshot, stormStartTick) {
    const { width, height } = snapshot.arena;
    const { x, y, radius, active } = snapshot.storm;
    if (!Number.isFinite(stormStartTick) && !active) return;

    ctx.save();
    ctx.beginPath();
    ctx.rect(0, 0, width, height);
    if (radius > 1) {
      ctx.arc(x, y, radius, 0, Math.PI * 2, true);
    }
    ctx.fillStyle = active
      ? `rgba(255, 16, 88, ${(0.22 + 0.05 * Math.sin(animTime * 6)).toFixed(2)})`
      : 'rgba(255, 16, 88, 0.06)';
    ctx.fill('evenodd');

    if (radius > 1) {
      // Outer additive glow ring
      ctx.globalCompositeOperation = 'lighter';
      ctx.strokeStyle = active ? 'rgba(255, 23, 68, 0.45)' : 'rgba(255, 23, 68, 0.18)';
      ctx.lineWidth = active ? 10 : 3.5;
      ctx.beginPath();
      ctx.arc(x, y, radius, 0, Math.PI * 2);
      ctx.stroke();

      // Razor neon crimson-magenta perimeter
      ctx.globalCompositeOperation = 'source-over';
      ctx.strokeStyle = active ? '#FF1744' : 'rgba(255, 23, 68, 0.48)';
      ctx.lineWidth = active ? 2.4 : 1.3;
      ctx.setLineDash(active ? [14, 6] : [6, 10]);
      ctx.lineDashOffset = -animTime * 32;
      ctx.beginPath();
      ctx.arc(x, y, radius, 0, Math.PI * 2);
      ctx.stroke();
      ctx.setLineDash([]);
    }
    ctx.restore();

    // Countdown warning badge right before storm activates (vector bolt icon, no emoji)
    if (!active && !snapshot.finished && Number.isFinite(stormStartTick)) {
      const ticksLeft = stormStartTick - snapshot.tick;
      if (ticksLeft > 0 && ticksLeft <= TICK_RATE * 5) {
        const secs = (ticksLeft / TICK_RATE).toFixed(1);
        const text = `STORM CLOSING IN ${secs}s`;
        ctx.save();
        ctx.font = '800 11px ui-monospace, SFMono-Regular, Menlo, Consolas, monospace';
        const iconW = 14;
        const tw = ctx.measureText(text).width + 22 + iconW;
        const px = (width - tw) / 2;
        const py = 12;
        ctx.fillStyle = 'rgba(24, 4, 16, 0.92)';
        ctx.strokeStyle = '#FF1744';
        ctx.lineWidth = 1.5;
        roundedRectPath(ctx, px, py, tw, 22, 6);
        ctx.fill();
        ctx.stroke();
        drawCanvasIcon(ctx, 'bolt', px + 14, py + 11, 11, '#FF6A00');
        ctx.fillStyle = '#FFE0E6';
        ctx.textAlign = 'center';
        ctx.textBaseline = 'middle';
        ctx.fillText(text, width / 2 + iconW * 0.35, py + 11.5);
        ctx.restore();
      }
    }
  }

  // =========================================================================
  // COMBAT FX (Shockwaves, Warp Arcs, Muzzle Stars, Ring-Buffer Particles, Pops)
  // =========================================================================

  function drawEffects(labelCollector) {
    // 1. Warp & Blink Electric Tethers + Cyan Wireframe Ghosts
    for (let i = 0; i < warpArcs.length; i++) {
      const w = warpArcs[i];
      const alpha = Math.max(0, w.life / w.maxLife);
      ctx.save();
      ctx.globalCompositeOperation = 'lighter';
      ctx.strokeStyle = hexToRgba(w.color, alpha * 0.45);
      ctx.lineWidth = 9 * alpha;
      ctx.beginPath();
      ctx.moveTo(w.fromX, w.fromY);
      ctx.lineTo(w.toX, w.toY);
      ctx.stroke();

      ctx.strokeStyle = `rgba(255, 255, 255, ${alpha.toFixed(2)})`;
      ctx.lineWidth = 2.2 * alpha;
      ctx.setLineDash([7, 4]);
      ctx.beginPath();
      ctx.moveTo(w.fromX, w.fromY);
      ctx.lineTo(w.toX, w.toY);
      ctx.stroke();
      ctx.setLineDash([]);

      if (w.kind === 'blink') {
        // Glowing cyan wireframe afterimage at departure point
        ctx.strokeStyle = hexToRgba('#00F5FF', alpha * 0.9);
        ctx.lineWidth = 1.8;
        ctx.beginPath();
        ctx.moveTo(w.fromX + 12, w.fromY);
        ctx.lineTo(w.fromX, w.fromY - 12);
        ctx.lineTo(w.fromX - 12, w.fromY);
        ctx.lineTo(w.fromX, w.fromY + 12);
        ctx.closePath();
        ctx.stroke();
      }
      ctx.restore();
    }

    // 2. Shockwaves (additive neon rings)
    ctx.save();
    ctx.globalCompositeOperation = 'lighter';
    for (let i = 0; i < shockwaves.length; i++) {
      const sw = shockwaves[i];
      const alpha = Math.max(0, sw.life / sw.maxLife);
      ctx.strokeStyle = hexToRgba(sw.color, alpha * 0.9);
      ctx.lineWidth = Math.max(1, sw.lineWidth * alpha);
      ctx.beginPath();
      ctx.arc(sw.x, sw.y, sw.radius, 0, Math.PI * 2);
      ctx.stroke();
    }
    ctx.restore();

    // 3. Muzzle Starburst Flashes
    for (let i = 0; i < muzzleFlashes.length; i++) {
      const mf = muzzleFlashes[i];
      const alpha = Math.max(0, mf.life / mf.maxLife);
      glowAtlas.drawGlow(ctx, mf.color, mf.x, mf.y, 16 * mf.scale * alpha, 0.9 * alpha);
      ctx.save();
      ctx.translate(mf.x, mf.y);
      ctx.rotate(mf.angle);
      ctx.fillStyle = `rgba(255, 255, 255, ${alpha.toFixed(2)})`;
      ctx.beginPath();
      ctx.moveTo(13 * mf.scale * alpha, 0);
      ctx.lineTo(2, -3.5 * mf.scale * alpha);
      ctx.lineTo(-2, 0);
      ctx.lineTo(2, 3.5 * mf.scale * alpha);
      ctx.closePath();
      ctx.fill();
      ctx.restore();
    }

    // 4. Ring-Buffer Particles (Sparks, Spinning Brick Debris, Additive Plasma Puffs, Shattered Hull Plates)
    // Pass A: Additive puffs (batched in 'lighter')
    ctx.save();
    ctx.globalCompositeOperation = 'lighter';
    for (let i = 0; i < MAX_PARTICLES; i++) {
      const p = particlePool[i];
      if (!p.active || p.kind !== 'puff') continue;
      const alpha = Math.max(0, p.life / p.maxLife);
      glowAtlas.stampAdditive(ctx, p.color, p.x, p.y, p.size * (1.25 - alpha * 0.35), alpha * 0.72);
    }
    ctx.restore();

    // Pass B: Directional spark needles, spinning debris shards, shattered tank plates
    for (let i = 0; i < MAX_PARTICLES; i++) {
      const p = particlePool[i];
      if (!p.active || p.kind === 'puff') continue;
      const alpha = Math.max(0, p.life / p.maxLife);

      if (p.kind === 'spark') {
        ctx.strokeStyle = hexToRgba(p.color, alpha);
        ctx.lineWidth = Math.max(1.2, p.size * 0.75);
        ctx.lineCap = 'round';
        ctx.beginPath();
        ctx.moveTo(p.x, p.y);
        ctx.lineTo(p.x - p.vx * 0.036, p.y - p.vy * 0.036);
        ctx.stroke();
      } else if (p.kind === 'debris') {
        ctx.save();
        ctx.translate(p.x, p.y);
        ctx.rotate(p.rot);
        ctx.fillStyle = hexToRgba(p.color, alpha);
        const h = p.size * 0.5;
        ctx.fillRect(-h, -h * 0.75, p.size, p.size * 0.75);
        ctx.restore();
      } else if (p.kind === 'plate') {
        ctx.save();
        ctx.translate(p.x, p.y);
        ctx.rotate(p.rot);
        ctx.fillStyle = `rgba(10, 14, 30, ${alpha.toFixed(2)})`;
        ctx.strokeStyle = hexToRgba(p.color, alpha);
        ctx.lineWidth = 1.6;
        const h = p.size * 0.5;
        ctx.beginPath();
        ctx.moveTo(-h, -h * 0.6);
        ctx.lineTo(h, -h * 0.3);
        ctx.lineTo(h * 0.7, h * 0.7);
        ctx.lineTo(-h * 0.8, h * 0.5);
        ctx.closePath();
        ctx.fill();
        ctx.stroke();
        ctx.restore();
      }
    }

    // 5. Queue Spring-Pop Damage & Callout Numbers into unified declutter engine
    if (floatingPops.length > 0 && labelCollector) {
      for (let i = 0; i < floatingPops.length; i++) {
        const fp = floatingPops[i];
        const age = 1 - fp.life / fp.maxLife;
        const spring = age < 0.16 ? 0.72 + (age / 0.16) * 0.44 : 1.0;
        const alpha = Math.min(1, (fp.life / fp.maxLife) * 1.45);
        const isHighImpact = fp.scale >= 1.15;
        // Prefer freshest pops + skill/KO callouts
        const freshnessBonus = (fp.life / Math.max(0.1, fp.maxLife)) * 8;
        labelCollector.push({
          id: `pop:${i}:${fp.text}`,
          kind: 'damage',
          tankId: null,
          text: fp.text,
          anchorX: fp.x,
          anchorY: fp.y + 8,
          idealX: fp.x,
          idealY: fp.y,
          priority: (isHighImpact ? 84 : 60) + freshnessBonus,
          alpha,
          scale: fp.scale * spring,
          color: fp.color,
          isKey: false,
        });
      }
    }
  }

  // =========================================================================
  // SCREEN-SPACE OVERLAYS (Rim Flash, Hype Announcer Banner, Fog/Victory HUD)
  // =========================================================================

  function drawScreenSpaceHud(snapshot) {
    const { width, height } = snapshot.arena;

    // 1. Subtle impact rim flash
    if (rimFlashLife > 0.01) {
      const a = Math.min(0.45, rimFlashLife * 1.1);
      ctx.save();
      ctx.strokeStyle = hexToRgba(rimFlashColor, a);
      ctx.lineWidth = 14;
      ctx.strokeRect(0, 0, width, height);
      ctx.restore();
    }

    // 2. Kill-Cam letterbox cinema bars & indicator
    if (killCamLife > 0.01) {
      const barH = 22 * Math.min(1, killCamLife / 0.2);
      ctx.save();
      ctx.fillStyle = 'rgba(3, 3, 11, 0.82)';
      ctx.fillRect(0, 0, width, barH);
      ctx.fillRect(0, height - barH, width, barH);
      ctx.fillStyle = killCamAccent;
      ctx.fillRect(0, barH - 2, width, 2);
      ctx.fillRect(0, height - barH, width, 2);

      ctx.fillStyle = killCamAccent;
      ctx.beginPath();
      ctx.arc(16, barH * 0.5, 3.2, 0, Math.PI * 2);
      ctx.fill();

      ctx.font = '800 10px ui-monospace, SFMono-Regular, Menlo, Consolas, monospace';
      ctx.fillStyle = '#FFFFFF';
      ctx.textAlign = 'left';
      ctx.textBaseline = 'middle';
      ctx.fillText('KILL-CAM SLOW-MO 0.22×', 25, barH * 0.5);
      ctx.restore();
    }

    // 3. Hype Broadcast Announcer Banner (kinetic neon ribbon + vector icon, zero emoji)
    if (activeBanner && !snapshot.finished) {
      const b = activeBanner;
      const elapsed = b.maxLife - b.life;
      const slideIn = Math.min(1, elapsed / 0.14);
      const fadeOut = Math.min(1, b.life / 0.28);
      const alpha = slideIn * fadeOut;

      ctx.save();
      ctx.globalAlpha = alpha;
      const offsetY = (1 - slideIn) * -18;
      const py = (killCamLife > 0 ? 34 : 18) + offsetY;
      ctx.font = '900 15px system-ui, -apple-system, Segoe UI, Roboto, sans-serif';
      const hw = ctx.measureText(b.headline).width;
      const iconGap = b.icon ? 22 : 0;
      ctx.font = '700 10px ui-monospace, SFMono-Regular, Menlo, Consolas, monospace';
      const sw = ctx.measureText(b.subline).width;
      const bw = Math.min(width - 44, Math.max(220, Math.max(hw + iconGap, sw) + 54));
      const bh = b.subline ? 46 : 32;
      const bx = (width - bw) / 2;

      // Skewed cyber-broadcast trapezoid
      ctx.beginPath();
      ctx.moveTo(bx + 12, py);
      ctx.lineTo(bx + bw, py);
      ctx.lineTo(bx + bw - 12, py + bh);
      ctx.lineTo(bx, py + bh);
      ctx.closePath();
      ctx.fillStyle = 'rgba(5, 5, 18, 0.92)';
      ctx.fill();
      ctx.strokeStyle = b.color;
      ctx.lineWidth = 2.2;
      ctx.stroke();

      // Left neon accent stripe
      ctx.fillStyle = b.color;
      ctx.beginPath();
      ctx.moveTo(bx + 12, py);
      ctx.lineTo(bx + 19, py);
      ctx.lineTo(bx + 7, py + bh);
      ctx.lineTo(bx, py + bh);
      ctx.closePath();
      ctx.fill();

      const headY = py + (b.subline ? 17 : bh / 2);
      ctx.font = '900 15px system-ui, -apple-system, Segoe UI, Roboto, sans-serif';
      const totalHeadW = hw + iconGap;
      const headStartX = width / 2 - totalHeadW / 2;

      if (b.icon) {
        drawCanvasIcon(ctx, b.icon, headStartX + 8, headY, 14, b.color);
      }

      ctx.textAlign = 'left';
      ctx.textBaseline = 'middle';
      ctx.fillStyle = '#FFFFFF';
      ctx.fillText(b.headline, headStartX + iconGap, headY);

      if (b.subline) {
        ctx.textAlign = 'center';
        ctx.font = '700 10px ui-monospace, SFMono-Regular, Menlo, Consolas, monospace';
        ctx.fillStyle = b.color;
        ctx.fillText(b.subline, width / 2, py + 34);
      }
      ctx.restore();
    }

    // 4. Fog / Blackout Radar indicator pill
    if (Number.isFinite(snapshot.radarRange)) {
      const isBlackout = snapshot.activeMutators?.includes('dense-fog');
      const text = isBlackout
        ? `BLACKOUT ${Math.round(snapshot.radarRange)}px`
        : `FOG RADAR ${Math.round(snapshot.radarRange)}px`;
      ctx.save();
      ctx.font = '700 9.5px ui-monospace, SFMono-Regular, Menlo, Consolas, monospace';
      const tw = ctx.measureText(text).width + 16;
      const px = width - tw - 12;
      const py = 10;
      ctx.fillStyle = 'rgba(8, 6, 24, 0.88)';
      ctx.strokeStyle = isBlackout ? '#BF00FF' : '#FF0099';
      ctx.lineWidth = 1.2;
      roundedRectPath(ctx, px, py, tw, 20, 5);
      ctx.fill();
      ctx.stroke();
      ctx.fillStyle = '#F8DCFF';
      ctx.textAlign = 'center';
      ctx.textBaseline = 'middle';
      ctx.fillText(text, px + tw / 2, py + 10.5);
      ctx.restore();
    }

    // 5. Victory / Match Complete Broadcast Card
    if (snapshot.finished) {
      const winner = snapshot.winnerId
        ? snapshot.tanks.find((t) => t.id === snapshot.winnerId)
        : null;
      let accent = winner?.color || '#00F5FF';
      let title = winner ? `${winner.name.toUpperCase()} WINS` : 'MATCH COMPLETE';
      let subtitle = `${(snapshot.tick / TICK_RATE).toFixed(1)}s`;

      if (snapshot.gameMode === 'ctf' && snapshot.winnerTeam) {
        accent = snapshot.winnerTeam === 'cyan' ? '#00F5FF' : '#FF1744';
        title = `${snapshot.winnerTeam.toUpperCase()} TEAM WINS`;
        const sc = snapshot.modeState?.teamScores || { cyan: 0, crimson: 0 };
        subtitle = `CAPTURE THE CORE • CYAN ${sc.cyan} — ${sc.crimson} CRIMSON • ${(snapshot.tick / TICK_RATE).toFixed(1)}s`;
      } else if (snapshot.gameMode === 'boss-raid') {
        if (snapshot.winnerTeam === 'raiders') {
          accent = '#39FF14';
          title = 'RAIDERS DEFEAT THE BOSS';
          subtitle = `APEX OVERLORD SLAIN IN ${(snapshot.tick / TICK_RATE).toFixed(1)}s • MVP: ${winner?.name || 'RAIDERS'}`;
        } else {
          accent = '#FF1744';
          title = `${(winner?.name || 'APEX BOSS').toUpperCase()} REIGNS`;
          subtitle = `BOSS RAID VICTORY • ${(snapshot.tick / TICK_RATE).toFixed(1)}s • ${winner ? `${Math.round(winner.hp)} HP LEFT` : ''}`;
        }
      } else if (snapshot.gameMode === 'koth') {
        subtitle = `KING OF THE HILL • ${winner ? `${winner.score || 0} PTS • ${winner.kills} KO` : ''} • ${(snapshot.tick / TICK_RATE).toFixed(1)}s`;
      } else if (snapshot.endReason === 'last_standing') {
        subtitle = `LAST BRAIN STANDING • ${(snapshot.tick / TICK_RATE).toFixed(1)}s • ${winner ? `${winner.kills} KO • ${Math.round(winner.hp)} HP` : ''}`;
      } else if (snapshot.endReason === 'mutual_elimination') {
        subtitle = `MUTUAL ELIMINATION TIEBREAK • ${(snapshot.tick / TICK_RATE).toFixed(1)}s`;
      } else {
        subtitle = `TIME LIMIT TIEBREAK • ${(snapshot.tick / TICK_RATE).toFixed(1)}s`;
      }

      ctx.save();
      const cardW = Math.min(470, width - 40);
      const cardH = 96;
      const cx = (width - cardW) / 2;
      const cy = height - cardH - 24;

      ctx.fillStyle = 'rgba(4, 4, 16, 0.93)';
      ctx.strokeStyle = hexToRgba(accent, 0.94);
      ctx.lineWidth = 2.2;
      roundedRectPath(ctx, cx, cy, cardW, cardH, 12);
      ctx.fill();
      ctx.stroke();

      ctx.fillStyle = accent;
      roundedRectPath(ctx, cx + 20, cy + 10, cardW - 40, 3.5, 2);
      ctx.fill();

      ctx.fillStyle = '#FFFFFF';
      ctx.font = '900 22px system-ui, -apple-system, Segoe UI, Roboto, sans-serif';
      ctx.textAlign = 'center';
      ctx.textBaseline = 'middle';
      ctx.fillText(title, width / 2, cy + 41);

      ctx.fillStyle = accent;
      ctx.font = '700 11px ui-monospace, SFMono-Regular, Menlo, Consolas, monospace';
      ctx.fillText(subtitle, width / 2, cy + 65);

      ctx.fillStyle = 'rgba(165, 180, 218, 0.85)';
      ctx.font = '600 9.5px ui-monospace, SFMono-Regular, Menlo, Consolas, monospace';
      ctx.fillText(`HASH ${snapshot.stateHash}  •  SCRUB TIMELINE OR PRESS R TO REPLAY`, width / 2, cy + 82);
      ctx.restore();
    }
  }

  // =========================================================================
  // MAIN FRAME COMPOSITOR
  // =========================================================================

  function drawFrame(snapshot, overlays, viewOptions, advanceTrails) {
    if (advanceTrails) {
      updateTrails(snapshot);
    }

    const labelScale = getCompactLabelScale();
    const { width, height } = snapshot.arena;

    ctx.save();
    ctx.setTransform(scaleX, 0, 0, scaleY, 0, 0);

    // Apply Kill-Cam smooth camera zoom (clamped cleanly inside arena bounds!) + directional shake
    ctx.save();
    let camClampedX = width / 2;
    let camClampedY = height / 2;
    if (camZoom > 1.001) {
      const viewW = width / camZoom;
      const viewH = height / camZoom;
      camClampedX = Math.max(viewW / 2, Math.min(width - viewW / 2, camFocusX));
      camClampedY = Math.max(viewH / 2, Math.min(height - viewH / 2, camFocusY));
      ctx.translate(width / 2, height / 2);
      ctx.scale(camZoom, camZoom);
      ctx.translate(-camClampedX, -camClampedY);
    }

    if (shakeTime > 0) {
      const mag = shakeIntensity * (shakeTime / Math.max(0.05, shakeMaxTime));
      const ox = Math.sin(animTime * 72) * mag + shakeDirX * mag * 0.3;
      const oy = Math.cos(animTime * 88) * mag + shakeDirY * mag * 0.3;
      ctx.translate(ox, oy);
    }

    const focusCtx = createOverlayFocusContext(
      snapshot,
      viewOptions.enabledTankIds,
      viewOptions.spotlightTankId,
      viewOptions.hoveredTankId ?? null
    );
    /** @type {any[]} */
    const labelCollector = [];
    /** @type {Array<{ x: number, y: number, w: number, h: number, hard?: boolean }>} */
    const labelObstacles = [];

    if (activeBanner && !snapshot.finished) {
      const banScreenY = killCamLife > 0.01 ? 57 : 41;
      const z = camZoom > 1.001 ? camZoom : 1;
      const banWorldX = camZoom > 1.001 ? camClampedX : width * 0.5;
      const banWorldY = camZoom > 1.001 ? camClampedY - (height * 0.5 - banScreenY) / z : banScreenY;
      labelObstacles.push({ x: banWorldX, y: banWorldY, w: 320 / z, h: 52 / z, hard: true });
    }

    drawArenaBaseAndHazards(snapshot);
    drawModeWorldObjects(snapshot);

    // Mind-Ray Underlay (tiles, cones, rings, weapon paths, force vectors, tactical markers)
    renderMindRayUnderlay(
      ctx,
      snapshot,
      overlays,
      viewOptions.enabledTankIds,
      viewOptions.spotlightTankId,
      animTime,
      labelScale,
      { focusCtx, labelCollector }
    );

    drawFogRadarLayer(snapshot, viewOptions.spotlightTankId, viewOptions.enabledTankIds);
    drawTelegraphs(snapshot);
    drawPickups(snapshot);
    drawMines(snapshot);
    drawTankTrails(snapshot);
    drawDecoys(snapshot);
    drawTanks(
      snapshot,
      viewOptions.spotlightTankId,
      viewOptions.hoveredTankId ?? null,
      focusCtx,
      labelCollector,
      labelObstacles
    );
    drawProjectilesBeamsAndMortars(snapshot);
    drawEffects(labelCollector);
    drawStorm(snapshot, viewOptions.stormStartTick);

    if (viewOptions.showIntentLabels !== false) {
      collectMindRayIntentLabels(
        snapshot,
        overlays,
        viewOptions.enabledTankIds,
        focusCtx,
        labelScale,
        labelCollector
      );
    }

    // Unified collision-avoiding label pass (name pills, intent pills, damage pops, Mind-Ray tags)
    const camSafePad = killCamLife > 0.01 ? 26 : 8;
    layoutAndRenderLabels(ctx, labelCollector, {
      arenaWidth: width,
      arenaHeight: height,
      topSafeY: camSafePad,
      bottomSafeY: height - camSafePad,
      obstacles: labelObstacles,
      compact: displayCssWidth > 0 && displayCssWidth < 500,
      focusActive: Boolean(focusCtx.focusTankId),
      isCrowded: focusCtx.isCrowded,
    });

    ctx.restore();

    // Screen-space broadcast HUD (rim flash, Kill-Cam cinema bars, Hype Announcer Banner, Victory Card)
    drawScreenSpaceHud(snapshot);
    ctx.restore();
  }

  function render(snapshot, overlays, viewOptions) {
    lastRenderState = { snapshot, overlays, viewOptions };
    ensureBackingResolution(snapshot.arena.width, snapshot.arena.height);
    drawFrame(snapshot, overlays, viewOptions, true);
  }

  function handleSurfaceResize() {
    const changed = ensureBackingResolution(logicalWidth, logicalHeight);
    if (changed && lastRenderState) {
      drawFrame(lastRenderState.snapshot, lastRenderState.overlays, lastRenderState.viewOptions, false);
    }
  }

  // Live size + DPR observers for smooth foldable resize / orientation transitions
  /** @type {ResizeObserver | null} */
  let resizeObserver = null;
  if (typeof ResizeObserver === 'function') {
    resizeObserver = new ResizeObserver(() => {
      handleSurfaceResize();
    });
    resizeObserver.observe(canvas);
    if (canvas.parentElement) {
      resizeObserver.observe(canvas.parentElement);
    }
  }

  /** @type {MediaQueryList | null} */
  let dprMediaQuery = null;
  function onDprChange() {
    watchDprChange();
    handleSurfaceResize();
  }
  function watchDprChange() {
    if (typeof window === 'undefined' || typeof window.matchMedia !== 'function') return;
    if (dprMediaQuery) {
      dprMediaQuery.removeEventListener?.('change', onDprChange);
    }
    const cur = Number(globalThis.devicePixelRatio) || 1;
    dprMediaQuery = window.matchMedia(`(resolution: ${cur}dppx)`);
    dprMediaQuery.addEventListener?.('change', onDprChange, { once: true });
  }

  if (typeof window !== 'undefined') {
    window.addEventListener('resize', handleSurfaceResize, { passive: true });
    window.addEventListener('orientationchange', handleSurfaceResize, { passive: true });
    window.visualViewport?.addEventListener('resize', handleSurfaceResize, { passive: true });
    watchDprChange();
  }

  function destroy() {
    resizeObserver?.disconnect();
    resizeObserver = null;
    if (dprMediaQuery) {
      dprMediaQuery.removeEventListener?.('change', onDprChange);
      dprMediaQuery = null;
    }
    if (typeof window !== 'undefined') {
      window.removeEventListener('resize', handleSurfaceResize);
      window.removeEventListener('orientationchange', handleSurfaceResize);
      window.visualViewport?.removeEventListener('resize', handleSurfaceResize);
    }
  }

  function hitTestTank(clientX, clientY, snapshot) {
    const rect = canvas.getBoundingClientRect();
    if (rect.width <= 0 || rect.height <= 0) return null;
    const wx = ((clientX - rect.left) / rect.width) * logicalWidth;
    const wy = ((clientY - rect.top) / rect.height) * logicalHeight;

    const minCssTapRadius = 22;
    const touchWorldRadius = Math.min(54, (minCssTapRadius / rect.width) * logicalWidth);
    let closestId = null;
    let bestDist = Infinity;
    for (const t of snapshot.tanks) {
      if (!t.alive) continue;
      const maxR = Math.max((t.radius || TANK_RADIUS) + 14, touchWorldRadius);
      const d = Math.hypot(t.x - wx, t.y - wy);
      if (d < maxR && d < bestDist) {
        bestDist = d;
        closestId = t.id;
      }
    }
    return closestId;
  }

  return {
    render,
    resize: handleSurfaceResize,
    destroy,
    tickFx,
    ingestEvents,
    resetFx,
    syncCratersFromEvents,
    hitTestTank,
    setKillCamEnabled(enabled) {
      killCamEnabled = Boolean(enabled);
      if (!killCamEnabled) killCamLife = 0;
    },
    isKillCamActive: () => killCamLife > 0,
    getTimeScale: () => (killCamLife > 0 ? 0.22 : 1.0),
    getPerfStats: () => ({ emaFrameMs: Number(emaFrameMs.toFixed(1)), perfTier }),
  };
}
