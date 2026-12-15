/**
 * Decoupled Canvas 2D Arena Renderer for tankFlow: Mindfield.
 * - Strictly separated from the simulation core: reads only immutable TickSnapshots,
 *   MindRayOverlays, and presentation-only FX buffers.
 * - Bold dark "neon" tactical arena identity with high-contrast tank hulls, clear labels,
 *   destructible brick fracture states, radar fog visualization, and crisp broadcast FX.
 */

import {
  ARENA_HEIGHT,
  ARENA_WIDTH,
  BRICK_MAX_HP,
  TANK_RADIUS,
  TICK_RATE,
  TILE_BRICK,
  TILE_STEEL,
} from '../core/constants.js';
import {
  hexToRgba,
  renderMindRayIntentLabels,
  renderMindRayUnderlay,
  roundedRectPath,
} from './mindRayRenderer.js';
import { getBrainExplainer } from './explainers.js';

/**
 * Lightweight deterministic cosmetic PRNG for particle scatter (keeps FX smooth & predictable).
 */
function createCosmeticRng(seed = 1337) {
  let s = seed >>> 0;
  return () => {
    s = (Math.imul(s, 1664525) + 1013904223) >>> 0;
    return s / 4294967296;
  };
}

/**
 * Create a Canvas 2D renderer bound to a target <canvas> element.
 * @param {HTMLCanvasElement} canvas
 */
export function createArenaRenderer(canvas) {
  const ctx = canvas.getContext('2d');
  if (!ctx) {
    throw new Error('Could not initialize 2D canvas context');
  }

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
  const fxRng = createCosmeticRng(42071);

  // Presentation-only visual FX state (zero impact on simulation)
  /** @type {Map<number, { x: number, y: number }[]>} */
  const bulletTrails = new Map();
  /** @type {{ x: number, y: number, vx: number, vy: number, life: number, maxLife: number, size: number, color: string, square?: boolean }[]} */
  let particles = [];
  /** @type {{ x: number, y: number, radius: number, maxRadius: number, life: number, maxLife: number, color: string, lineWidth: number }[]} */
  let shockwaves = [];
  /** @type {{ x: number, y: number, angle: number, life: number, maxLife: number, color: string }[]} */
  let muzzleFlashes = [];
  /** @type {{ x: number, y: number, text: string, color: string, life: number, maxLife: number }[]} */
  let floatingPops = [];
  /** @type {{ x: number, y: number, color: string, tick: number, name: string }[]} */
  let craters = [];
  /** @type {Map<string, number>} */
  const barrelRecoil = new Map();

  let shakeTime = 0;
  let shakeIntensity = 0;

  /**
   * Ensure internal canvas pixel buffer matches displayed CSS size * devicePixelRatio (capped at 3).
   * Keeps rendering in logical arena coordinates via a scale transform.
   * @param {number} [width]
   * @param {number} [height]
   * @returns {boolean} true if the backing store dimensions or DPR changed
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

  /**
   * Presentation-only label scale factor for narrow cover screens so tank/intent
   * labels stay legible when the 960px arena is scaled below ~520 CSS px.
   * Stays exactly 1.0 on unfolded screens and desktop.
   */
  function getCompactLabelScale() {
    if (displayCssWidth > 0 && displayCssWidth < 520) {
      return Math.min(1.48, Math.max(1, 520 / displayCssWidth));
    }
    return 1;
  }

  /**
   * Clear transient FX (called on match restart or timeline scrub).
   */
  function resetFx() {
    bulletTrails.clear();
    particles = [];
    shockwaves = [];
    muzzleFlashes = [];
    floatingPops = [];
    craters = [];
    barrelRecoil.clear();
    shakeTime = 0;
    shakeIntensity = 0;
  }

  /**
   * Rebuild static craters cleanly when scrubbing to an arbitrary tick.
   * @param {readonly any[]} eventsUpToTick
   * @param {any} snapshot
   */
  function syncCratersFromEvents(eventsUpToTick, snapshot) {
    craters = [];
    /** @type {Map<string, any>} */
    const tankMap = new Map();
    for (const t of snapshot.tanks) tankMap.set(t.id, t);
    for (let i = 0; i < eventsUpToTick.length; i++) {
      const ev = eventsUpToTick[i];
      if (ev.type === 'elimination') {
        const tank = tankMap.get(ev.tankId);
        craters.push({
          x: ev.x,
          y: ev.y,
          color: tank?.color || '#ef4444',
          tick: ev.tick,
          name: tank?.name || ev.tankId,
        });
      }
    }
  }

  /**
   * Spawn cosmetic particles, flashes, shockwaves, and damage pops from newly arrived tick events.
   * @param {readonly any[]} tickEvents
   * @param {any} snapshot
   */
  function ingestEvents(tickEvents, snapshot) {
    if (!tickEvents || tickEvents.length === 0) return;

    /** @type {Map<string, any>} */
    const tankMap = new Map();
    for (const t of snapshot.tanks) tankMap.set(t.id, t);

    for (let i = 0; i < tickEvents.length; i++) {
      const ev = tickEvents[i];

      if (ev.type === 'shot_fired') {
        const tank = tankMap.get(ev.tankId);
        const col = tank?.color || '#38bdf8';
        barrelRecoil.set(ev.tankId, 5.5);
        muzzleFlashes.push({
          x: ev.x + Math.cos(ev.angle) * (TANK_RADIUS + 7),
          y: ev.y + Math.sin(ev.angle) * (TANK_RADIUS + 7),
          angle: ev.angle,
          life: 0.11,
          maxLife: 0.11,
          color: col,
        });
      } else if (ev.type === 'hit') {
        const attacker = tankMap.get(ev.attackerId);
        const col = attacker?.color || '#fbbf24';
        for (let p = 0; p < 8; p++) {
          const ang = fxRng() * Math.PI * 2;
          const spd = 45 + fxRng() * 145;
          particles.push({
            x: ev.x,
            y: ev.y,
            vx: Math.cos(ang) * spd,
            vy: Math.sin(ang) * spd,
            life: 0.25 + fxRng() * 0.2,
            maxLife: 0.45,
            size: 1.8 + fxRng() * 2.2,
            color: p % 2 === 0 ? '#ffffff' : col,
          });
        }
        floatingPops.push({
          x: ev.x,
          y: ev.y - 12,
          text: `-${Math.round(ev.damage)}`,
          color: ev.damage >= 35 ? '#fbbf24' : '#f8fafc',
          life: 0.65,
          maxLife: 0.65,
        });
      } else if (ev.type === 'wall_broken') {
        shockwaves.push({
          x: ev.x,
          y: ev.y,
          radius: 6,
          maxRadius: 38,
          life: 0.34,
          maxLife: 0.34,
          color: '#f97316',
          lineWidth: 2.5,
        });
        for (let p = 0; p < 14; p++) {
          const ang = fxRng() * Math.PI * 2;
          const spd = 40 + fxRng() * 165;
          particles.push({
            x: ev.x + (fxRng() - 0.5) * 18,
            y: ev.y + (fxRng() - 0.5) * 18,
            vx: Math.cos(ang) * spd,
            vy: Math.sin(ang) * spd,
            life: 0.35 + fxRng() * 0.35,
            maxLife: 0.7,
            size: 3 + fxRng() * 3.5,
            color: p % 3 === 0 ? '#fdba74' : '#c2410c',
            square: true,
          });
        }
      } else if (ev.type === 'elimination') {
        const victim = tankMap.get(ev.tankId);
        const col = victim?.color || '#ef4444';
        craters.push({
          x: ev.x,
          y: ev.y,
          color: col,
          tick: ev.tick,
          name: victim?.name || ev.tankId,
        });
        shockwaves.push({
          x: ev.x,
          y: ev.y,
          radius: 8,
          maxRadius: 72,
          life: 0.52,
          maxLife: 0.52,
          color: col,
          lineWidth: 3.5,
        });
        shockwaves.push({
          x: ev.x,
          y: ev.y,
          radius: 4,
          maxRadius: 46,
          life: 0.36,
          maxLife: 0.36,
          color: '#ffffff',
          lineWidth: 2,
        });
        for (let p = 0; p < 26; p++) {
          const ang = fxRng() * Math.PI * 2;
          const spd = 55 + fxRng() * 230;
          particles.push({
            x: ev.x,
            y: ev.y,
            vx: Math.cos(ang) * spd,
            vy: Math.sin(ang) * spd,
            life: 0.4 + fxRng() * 0.48,
            maxLife: 0.88,
            size: 2.2 + fxRng() * 3.6,
            color: p % 4 === 0 ? '#ffffff' : p % 2 === 0 ? col : '#fb923c',
            square: p % 3 === 0,
          });
        }
        floatingPops.push({
          x: ev.x,
          y: ev.y - 16,
          text: ev.cause === 'storm' ? 'STORM KO' : 'ELIMINATED',
          color: ev.cause === 'storm' ? '#fb7185' : col,
          life: 1.05,
          maxLife: 1.05,
        });
        shakeTime = 0.24;
        shakeIntensity = 5.5;
      } else if (ev.type === 'pickup_collected') {
        const col = ev.kind === 'heal' ? '#10b981' : '#fbbf24';
        shockwaves.push({
          x: ev.x,
          y: ev.y,
          radius: 6,
          maxRadius: 40,
          life: 0.35,
          maxLife: 0.35,
          color: col,
          lineWidth: 2.4,
        });
        floatingPops.push({
          x: ev.x,
          y: ev.y - 12,
          text: ev.kind === 'heal' ? '+30 HP' : 'OVERCHARGE',
          color: col,
          life: 0.85,
          maxLife: 0.85,
        });
      }
    }
  }

  /**
   * Update bullet trail history from the current snapshot.
   * @param {any} snapshot
   */
  function updateBulletTrails(snapshot) {
    const activeIds = new Set();
    for (let i = 0; i < snapshot.projectiles.length; i++) {
      const p = snapshot.projectiles[i];
      activeIds.add(p.id);
      let arr = bulletTrails.get(p.id);
      if (!arr) {
        arr = [];
        bulletTrails.set(p.id, arr);
      }
      const last = arr[arr.length - 1];
      if (!last || Math.hypot(p.x - last.x, p.y - last.y) > 1.5) {
        arr.push({ x: p.x, y: p.y });
        if (arr.length > 7) arr.shift();
      }
    }
    for (const id of bulletTrails.keys()) {
      if (!activeIds.has(id)) bulletTrails.delete(id);
    }
  }

  /**
   * Advance smooth presentation timers & particle physics (called per requestAnimationFrame).
   * @param {number} dtSec
   */
  function tickFx(dtSec) {
    const dt = Math.min(0.05, Math.max(0.001, dtSec));
    animTime += dt;

    if (shakeTime > 0) {
      shakeTime = Math.max(0, shakeTime - dt);
    }

    for (const [id, rec] of barrelRecoil.entries()) {
      const next = rec - dt * 32;
      if (next <= 0.05) barrelRecoil.delete(id);
      else barrelRecoil.set(id, next);
    }

    for (let i = particles.length - 1; i >= 0; i--) {
      const p = particles[i];
      p.life -= dt;
      if (p.life <= 0) {
        particles.splice(i, 1);
      } else {
        p.x += p.vx * dt;
        p.y += p.vy * dt;
        p.vx *= 0.94;
        p.vy *= 0.94;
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

    for (let i = floatingPops.length - 1; i >= 0; i--) {
      const fp = floatingPops[i];
      fp.life -= dt;
      if (fp.life <= 0) {
        floatingPops.splice(i, 1);
      } else {
        fp.y -= 26 * dt;
      }
    }
  }

  /**
   * Render Layer 1: Dark neon floor grid, steel blocks, destructible bricks, and craters.
   * @param {any} snapshot
   */
  function drawArenaFloorAndWalls(snapshot) {
    const { width, height, cols, rows, tileSize, tiles, brickHp } = snapshot.arena;

    // Deep obsidian tactical arena base
    const bgGrad = ctx.createRadialGradient(
      width * 0.5,
      height * 0.5,
      60,
      width * 0.5,
      height * 0.5,
      Math.max(width, height) * 0.72
    );
    bgGrad.addColorStop(0, '#0a1224');
    bgGrad.addColorStop(0.65, '#070c18');
    bgGrad.addColorStop(1, '#04070f');
    ctx.fillStyle = bgGrad;
    ctx.fillRect(0, 0, width, height);

    // Subtle glowing tactical grid lines
    ctx.strokeStyle = 'rgba(56, 189, 248, 0.065)';
    ctx.lineWidth = 1;
    ctx.beginPath();
    for (let c = 1; c < cols; c++) {
      const x = c * tileSize + 0.5;
      ctx.moveTo(x, tileSize);
      ctx.lineTo(x, height - tileSize);
    }
    for (let r = 1; r < rows; r++) {
      const y = r * tileSize + 0.5;
      ctx.moveTo(tileSize, y);
      ctx.lineTo(width - tileSize, y);
    }
    ctx.stroke();

    // Subtle tactical crosshairs at every 2nd tile intersection
    ctx.strokeStyle = 'rgba(56, 189, 248, 0.14)';
    ctx.lineWidth = 1;
    ctx.beginPath();
    for (let r = 2; r < rows - 1; r += 2) {
      for (let c = 2; c < cols - 1; c += 2) {
        const ix = c * tileSize;
        const iy = r * tileSize;
        ctx.moveTo(ix - 3, iy);
        ctx.lineTo(ix + 3, iy);
        ctx.moveTo(ix, iy - 3);
        ctx.lineTo(ix, iy + 3);
      }
    }
    ctx.stroke();

    // Subtle center arena ring reticle
    ctx.save();
    ctx.strokeStyle = 'rgba(56, 189, 248, 0.1)';
    ctx.lineWidth = 1;
    ctx.setLineDash([6, 6]);
    ctx.beginPath();
    ctx.arc(width / 2, height / 2, 46, 0, Math.PI * 2);
    ctx.stroke();
    ctx.setLineDash([]);
    ctx.restore();

    // Scorched craters from eliminated tanks (only those <= current snapshot tick)
    for (let i = 0; i < craters.length; i++) {
      const cr = craters[i];
      if (cr.tick > snapshot.tick) continue;
      ctx.save();
      const g = ctx.createRadialGradient(cr.x, cr.y, 2, cr.x, cr.y, 22);
      g.addColorStop(0, 'rgba(0, 0, 0, 0.65)');
      g.addColorStop(0.6, hexToRgba(cr.color, 0.14));
      g.addColorStop(1, 'rgba(0, 0, 0, 0)');
      ctx.fillStyle = g;
      ctx.beginPath();
      ctx.arc(cr.x, cr.y, 22, 0, Math.PI * 2);
      ctx.fill();

      ctx.strokeStyle = hexToRgba(cr.color, 0.25);
      ctx.lineWidth = 1;
      ctx.setLineDash([3, 3]);
      ctx.beginPath();
      ctx.arc(cr.x, cr.y, 12, 0, Math.PI * 2);
      ctx.stroke();
      ctx.restore();
    }

    // Solid tiles: Steel & Destructible Brick
    for (let r = 0; r < rows; r++) {
      for (let c = 0; c < cols; c++) {
        const idx = r * cols + c;
        const tile = tiles[idx];
        if (tile === 0) continue;

        const x = c * tileSize;
        const y = r * tileSize;
        const isBorder = c === 0 || r === 0 || c === cols - 1 || r === rows - 1;

        if (tile === TILE_STEEL) {
          if (isBorder) {
            ctx.fillStyle = '#0c1322';
            ctx.fillRect(x, y, tileSize, tileSize);
            ctx.strokeStyle = 'rgba(56, 189, 248, 0.16)';
            ctx.lineWidth = 1;
            ctx.strokeRect(x + 0.5, y + 0.5, tileSize - 1, tileSize - 1);
          } else {
            // Interior indestructible armored monolith
            const grad = ctx.createLinearGradient(x, y, x + tileSize, y + tileSize);
            grad.addColorStop(0, '#1e2c44');
            grad.addColorStop(1, '#111b2e');
            ctx.fillStyle = grad;
            roundedRectPath(ctx, x + 2, y + 2, tileSize - 4, tileSize - 4, 4);
            ctx.fill();

            // Inner metallic recess
            ctx.fillStyle = '#0d1525';
            ctx.fillRect(x + 8, y + 8, tileSize - 16, tileSize - 16);

            // Neon steel rim
            ctx.strokeStyle = 'rgba(125, 211, 252, 0.42)';
            ctx.lineWidth = 1.4;
            roundedRectPath(ctx, x + 2.5, y + 2.5, tileSize - 5, tileSize - 5, 4);
            ctx.stroke();

            // Corner armor rivets
            ctx.fillStyle = 'rgba(186, 230, 253, 0.45)';
            ctx.fillRect(x + 5, y + 5, 2, 2);
            ctx.fillRect(x + tileSize - 7, y + 5, 2, 2);
            ctx.fillRect(x + 5, y + tileSize - 7, 2, 2);
            ctx.fillRect(x + tileSize - 7, y + tileSize - 7, 2, 2);
          }
        } else if (tile === TILE_BRICK) {
          const hp = brickHp[idx] || BRICK_MAX_HP;
          const hpFrac = Math.max(0.1, hp / BRICK_MAX_HP);
          const damaged = hp < BRICK_MAX_HP;

          // Warm cyber-copper destructible barricade
          ctx.fillStyle = damaged ? '#431914' : '#311a18';
          roundedRectPath(ctx, x + 2, y + 2, tileSize - 4, tileSize - 4, 3);
          ctx.fill();

          // Brick courses
          ctx.fillStyle = damaged ? '#7c2d12' : '#6b2b1a';
          const pad = 4;
          const rowH = (tileSize - pad * 2 - 4) / 3;
          ctx.fillRect(x + pad, y + pad, tileSize * 0.42, rowH);
          ctx.fillRect(x + pad + tileSize * 0.46, y + pad, tileSize * 0.34, rowH);
          ctx.fillRect(x + pad, y + pad + rowH + 2, tileSize * 0.28, rowH);
          ctx.fillRect(x + pad + tileSize * 0.32, y + pad + rowH + 2, tileSize * 0.48, rowH);
          ctx.fillRect(x + pad, y + pad + (rowH + 2) * 2, tileSize * 0.46, rowH);
          ctx.fillRect(x + pad + tileSize * 0.50, y + pad + (rowH + 2) * 2, tileSize * 0.30, rowH);

          // Glowing amber-orange rim
          ctx.strokeStyle = damaged
            ? 'rgba(251, 146, 60, 0.85)'
            : 'rgba(249, 115, 22, 0.45)';
          ctx.lineWidth = damaged ? 1.6 : 1.1;
          roundedRectPath(ctx, x + 2.5, y + 2.5, tileSize - 5, tileSize - 5, 3);
          ctx.stroke();

          // Luminous fracture fissure when brick is cracked (1 hit away from breaching!)
          if (damaged) {
            ctx.strokeStyle = `rgba(253, 224, 71, ${0.55 + (1 - hpFrac) * 0.4})`;
            ctx.lineWidth = 1.6;
            ctx.beginPath();
            ctx.moveTo(x + 7, y + 7);
            ctx.lineTo(x + 17, y + 18);
            ctx.lineTo(x + 13, y + 26);
            ctx.lineTo(x + 28, y + 33);
            ctx.moveTo(x + 17, y + 18);
            ctx.lineTo(x + 31, y + 12);
            ctx.stroke();
          }
        }
      }
    }

    // Crisp inner perimeter neon border around playable interior
    ctx.strokeStyle = 'rgba(56, 189, 248, 0.35)';
    ctx.lineWidth = 1.5;
    ctx.strokeRect(tileSize, tileSize, width - tileSize * 2, height - tileSize * 2);

    // Subtle perimeter coordinate ticks along top and left steel border
    ctx.fillStyle = 'rgba(148, 163, 184, 0.32)';
    ctx.font = '600 9px ui-monospace, SFMono-Regular, Menlo, Consolas, monospace';
    ctx.textAlign = 'center';
    ctx.textBaseline = 'middle';
    for (let c = 1; c < cols - 1; c += 2) {
      ctx.fillText(String(c), (c + 0.5) * tileSize, tileSize * 0.5);
    }
    for (let r = 1; r < rows - 1; r += 2) {
      ctx.fillText(String(r), tileSize * 0.5, (r + 0.5) * tileSize);
    }
  }

  /**
   * Render Fog-of-War radar ring cue when radarRange is finite (e.g. Fog Labyrinth).
   * @param {any} snapshot
   * @param {string | null} spotlightTankId
   * @param {ReadonlySet<string>} enabledTankIds
   */
  function drawFogRadarLayer(snapshot, spotlightTankId, enabledTankIds) {
    const radar = snapshot.radarRange;
    if (!Number.isFinite(radar)) return;

    const { width, height } = snapshot.arena;
    const spotTank = spotlightTankId
      ? snapshot.tanks.find((t) => t.id === spotlightTankId && t.alive)
      : null;

    if (spotTank) {
      // Darken fog exterior relative to the spotlighted tank's exact sensor radius
      ctx.save();
      ctx.beginPath();
      ctx.rect(0, 0, width, height);
      ctx.arc(spotTank.x, spotTank.y, radar, 0, Math.PI * 2, true);
      ctx.fillStyle = 'rgba(3, 6, 16, 0.56)';
      ctx.fill('evenodd');

      // Glowing radar circle + subtle sweep wedge
      ctx.strokeStyle = hexToRgba(spotTank.color, 0.55);
      ctx.lineWidth = 1.5;
      ctx.setLineDash([8, 6]);
      ctx.beginPath();
      ctx.arc(spotTank.x, spotTank.y, radar, 0, Math.PI * 2);
      ctx.stroke();
      ctx.setLineDash([]);

      const sweep = (animTime * 1.35) % (Math.PI * 2);
      ctx.beginPath();
      ctx.moveTo(spotTank.x, spotTank.y);
      ctx.arc(spotTank.x, spotTank.y, radar, sweep - 0.35, sweep);
      ctx.closePath();
      ctx.fillStyle = hexToRgba(spotTank.color, 0.08);
      ctx.fill();
      ctx.restore();
    } else {
      // Overview mode: subtle dashed sensor rings for enabled tanks so spectators see vision limits
      ctx.save();
      ctx.lineWidth = 1;
      ctx.setLineDash([4, 6]);
      for (const t of snapshot.tanks) {
        if (!t.alive || !enabledTankIds.has(t.id)) continue;
        ctx.strokeStyle = hexToRgba(t.color, 0.22);
        ctx.beginPath();
        ctx.arc(t.x, t.y, radar, 0, Math.PI * 2);
        ctx.stroke();
      }
      ctx.restore();
    }
  }

  /**
   * Render pickups (Medkit & Overcharge).
   * @param {any} snapshot
   */
  function drawPickups(snapshot) {
    for (let i = 0; i < snapshot.pickups.length; i++) {
      const pk = snapshot.pickups[i];
      const pulse = 1 + 0.12 * Math.sin(animTime * 5 + pk.id * 1.7);
      const isHeal = pk.kind === 'heal';
      const col = isHeal ? '#10b981' : '#fbbf24';

      ctx.save();
      ctx.translate(pk.x, pk.y);

      // Soft outer halo
      const halo = ctx.createRadialGradient(0, 0, 2, 0, 0, 22 * pulse);
      halo.addColorStop(0, hexToRgba(col, 0.38));
      halo.addColorStop(1, hexToRgba(col, 0));
      ctx.fillStyle = halo;
      ctx.beginPath();
      ctx.arc(0, 0, 22 * pulse, 0, Math.PI * 2);
      ctx.fill();

      // Rotating neon frame
      ctx.rotate(isHeal ? 0 : animTime * 1.2);
      ctx.fillStyle = 'rgba(7, 13, 25, 0.92)';
      ctx.strokeStyle = col;
      ctx.lineWidth = 2;

      if (isHeal) {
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

        // Crisp + cross
        ctx.fillStyle = '#d1fae5';
        ctx.fillRect(-6, -2, 12, 4);
        ctx.fillRect(-2, -6, 4, 12);
      } else {
        const r = 12 * pulse;
        ctx.beginPath();
        ctx.moveTo(0, -r);
        ctx.lineTo(r, 0);
        ctx.lineTo(0, r);
        ctx.lineTo(-r, 0);
        ctx.closePath();
        ctx.fill();
        ctx.stroke();

        // Crisp lightning bolt glyph
        ctx.rotate(-animTime * 1.2);
        ctx.fillStyle = '#fef3c7';
        ctx.beginPath();
        ctx.moveTo(1, -7);
        ctx.lineTo(-4, 1);
        ctx.lineTo(0, 1);
        ctx.lineTo(-1, 7);
        ctx.lineTo(4, -1);
        ctx.lineTo(0, -1);
        ctx.closePath();
        ctx.fill();
      }
      ctx.restore();
    }
  }

  /**
   * Render all alive tanks with clear geometric chassis, turret, HP/ammo indicators, and name labels.
   * @param {any} snapshot
   * @param {string | null} spotlightTankId
   * @param {string | null} hoveredTankId
   */
  function drawTanks(snapshot, spotlightTankId, hoveredTankId) {
    for (let i = 0; i < snapshot.tanks.length; i++) {
      const tank = snapshot.tanks[i];
      if (!tank.alive) continue;

      const isSpot = spotlightTankId === tank.id;
      const isHover = hoveredTankId === tank.id;
      const recoil = barrelRecoil.get(tank.id) || 0;
      const explainer = getBrainExplainer(tank.strategyId, tank);

      ctx.save();
      ctx.translate(tank.x, tank.y);

      // Ambient neon underglow
      const glowRadius = isSpot ? 30 : 23;
      const glow = ctx.createRadialGradient(0, 0, 4, 0, 0, glowRadius);
      glow.addColorStop(0, hexToRgba(tank.color, isSpot ? 0.42 : 0.24));
      glow.addColorStop(1, hexToRgba(tank.color, 0));
      ctx.fillStyle = glow;
      ctx.beginPath();
      ctx.arc(0, 0, glowRadius, 0, Math.PI * 2);
      ctx.fill();

      // Spotlight or hover selection ring
      if (isSpot || isHover) {
        ctx.strokeStyle = isSpot ? '#ffffff' : hexToRgba(tank.color, 0.85);
        ctx.lineWidth = isSpot ? 1.8 : 1.3;
        ctx.setLineDash([5, 4]);
        ctx.beginPath();
        ctx.arc(0, 0, TANK_RADIUS + 8, 0, Math.PI * 2);
        ctx.stroke();
        ctx.setLineDash([]);
      }

      // Overcharge golden aura
      if (tank.overchargeTicks > 0) {
        ctx.strokeStyle = `rgba(251, 191, 36, ${0.55 + 0.35 * Math.sin(animTime * 12)})`;
        ctx.lineWidth = 2.2;
        ctx.beginPath();
        ctx.arc(0, 0, TANK_RADIUS + 5, 0, Math.PI * 2);
        ctx.stroke();
      }

      // --- CHASSIS (rotated by tank.heading) ---
      ctx.save();
      ctx.rotate(tank.heading);

      // Left & right armored treads
      ctx.fillStyle = '#090f1c';
      ctx.strokeStyle = hexToRgba(tank.color, 0.55);
      ctx.lineWidth = 1.2;
      roundedRectPath(ctx, -15, -13.5, 30, 6.2, 2);
      ctx.fill();
      ctx.stroke();
      roundedRectPath(ctx, -15, 7.3, 30, 6.2, 2);
      ctx.fill();
      ctx.stroke();

      // Subtle animated tread ribs
      const speed = Math.hypot(tank.vx, tank.vy);
      const treadShift = speed > 5 ? ((animTime * 26) % 6) : 0;
      ctx.strokeStyle = hexToRgba(tank.color, 0.32);
      ctx.lineWidth = 1;
      for (let tx = -12 + treadShift; tx <= 12; tx += 6) {
        ctx.beginPath();
        ctx.moveTo(tx, -13);
        ctx.lineTo(tx, -8);
        ctx.moveTo(tx, 8);
        ctx.lineTo(tx, 13);
        ctx.stroke();
      }

      // Chamfered armored hull
      ctx.beginPath();
      ctx.moveTo(14.5, -5.5);
      ctx.lineTo(14.5, 5.5);
      ctx.lineTo(9.5, 9.5);
      ctx.lineTo(-12.5, 9.5);
      ctx.lineTo(-14.5, 6);
      ctx.lineTo(-14.5, -6);
      ctx.lineTo(-12.5, -9.5);
      ctx.lineTo(9.5, -9.5);
      ctx.closePath();

      const hullGrad = ctx.createLinearGradient(-14, -10, 14, 10);
      hullGrad.addColorStop(0, '#121c30');
      hullGrad.addColorStop(1, '#1d2d4a');
      ctx.fillStyle = hullGrad;
      ctx.fill();

      ctx.strokeStyle = tank.color;
      ctx.lineWidth = 2;
      ctx.stroke();

      // Bright forward nose chevron
      ctx.strokeStyle = '#ffffff';
      ctx.lineWidth = 1.6;
      ctx.beginPath();
      ctx.moveTo(8, -4.5);
      ctx.lineTo(12, 0);
      ctx.lineTo(8, 4.5);
      ctx.stroke();

      ctx.restore();

      // --- TURRET & CANNON (rotated by tank.turretAngle) ---
      ctx.save();
      ctx.rotate(tank.turretAngle);

      // Cannon barrel with recoil kickback
      const barrelX = 4 - recoil;
      ctx.fillStyle = '#0f172a';
      ctx.strokeStyle = tank.overchargeTicks > 0 ? '#fbbf24' : tank.color;
      ctx.lineWidth = 1.7;
      roundedRectPath(ctx, barrelX, -3, 17, 6, 2);
      ctx.fill();
      ctx.stroke();

      // Glowing muzzle accent
      ctx.fillStyle = tank.overchargeTicks > 0 ? '#fef08a' : '#e0f2fe';
      ctx.fillRect(barrelX + 13.5, -1.5, 3, 3);

      // Turret dome
      ctx.fillStyle = '#0d1526';
      ctx.strokeStyle = tank.color;
      ctx.lineWidth = 2;
      ctx.beginPath();
      ctx.arc(0, 0, 8.2, 0, Math.PI * 2);
      ctx.fill();
      ctx.stroke();

      // Inner turret neon core
      ctx.fillStyle = hexToRgba(tank.color, 0.25);
      ctx.beginPath();
      ctx.arc(0, 0, 5.6, 0, Math.PI * 2);
      ctx.fill();

      ctx.restore();

      // Short paradigm glyph inside turret center (kept upright for legibility)
      ctx.fillStyle = '#f8fafc';
      ctx.font = '700 7.5px ui-monospace, SFMono-Regular, Menlo, Consolas, monospace';
      ctx.textAlign = 'center';
      ctx.textBaseline = 'middle';
      ctx.fillText(explainer.badge.slice(0, 3), 0, 0.5);

      // --- COMPACT HP BAR + AMMO PIPS + BRAIN NAME LABEL ---
      const labelScale = getCompactLabelScale();
      const barW = 36 * Math.min(1.22, labelScale);
      const barH = 4 * Math.min(1.25, labelScale);
      const barY = TANK_RADIUS + 6;
      const hpFrac = Math.max(0, Math.min(1, tank.hp / tank.maxHp));

      ctx.fillStyle = 'rgba(4, 8, 18, 0.85)';
      ctx.fillRect(-barW / 2 - 1, barY - 1, barW + 2, barH + 2);

      const hpColor = hpFrac > 0.5 ? tank.color : hpFrac > 0.25 ? '#f59e0b' : '#ef4444';
      ctx.fillStyle = hpColor;
      ctx.fillRect(-barW / 2, barY, barW * hpFrac, barH);

      // Ammo micro-dots right beneath HP bar
      const pipGap = 6.5 * Math.min(1.18, labelScale);
      const pipStartX = -((tank.maxAmmo - 1) * pipGap) / 2;
      const pipY = barY + barH + 3.5;
      const pipR = 1.5 * Math.min(1.25, labelScale);
      for (let a = 0; a < tank.maxAmmo; a++) {
        ctx.fillStyle =
          a < tank.ammo
            ? tank.overchargeTicks > 0
              ? '#fbbf24'
              : 'rgba(226, 232, 240, 0.85)'
            : 'rgba(100, 116, 139, 0.35)';
        ctx.beginPath();
        ctx.arc(pipStartX + a * pipGap, pipY, pipR, 0, Math.PI * 2);
        ctx.fill();
      }

      // Crisp tank name pill below ammo pips (gently boosted on narrow cover screens)
      const nameFontPx = +(9.5 * labelScale).toFixed(2);
      const pillH = +(13.5 * labelScale).toFixed(2);
      ctx.font = `700 ${nameFontPx}px system-ui, -apple-system, Segoe UI, Roboto, sans-serif`;
      const labelText = tank.name;
      const labelW = ctx.measureText(labelText).width + 10 * labelScale;
      const labelY = pipY + 4;
      ctx.fillStyle = 'rgba(5, 9, 19, 0.88)';
      roundedRectPath(ctx, -labelW / 2, labelY, labelW, pillH, 3.5 * labelScale);
      ctx.fill();
      ctx.strokeStyle = hexToRgba(tank.color, 0.52);
      ctx.lineWidth = 0.9 * Math.min(1.25, labelScale);
      ctx.stroke();

      ctx.fillStyle = '#f8fafc';
      ctx.textAlign = 'center';
      ctx.textBaseline = 'middle';
      ctx.fillText(labelText, 0, labelY + pillH / 2 + 0.5);

      ctx.restore();
    }
  }

  /**
   * Render neon plasma projectiles + glowing comet tails.
   * @param {any} snapshot
   */
  function drawProjectiles(snapshot) {
    /** @type {Map<string, string>} */
    const colorByTank = new Map();
    for (const t of snapshot.tanks) colorByTank.set(t.id, t.color);

    for (let i = 0; i < snapshot.projectiles.length; i++) {
      const p = snapshot.projectiles[i];
      const baseColor = p.damage >= 35 ? '#fbbf24' : colorByTank.get(p.ownerId) || '#38bdf8';

      // Comet trail
      const trail = bulletTrails.get(p.id);
      if (trail && trail.length > 1) {
        for (let k = 1; k < trail.length; k++) {
          const frac = k / trail.length;
          ctx.strokeStyle = hexToRgba(baseColor, frac * 0.65);
          ctx.lineWidth = 1.5 + frac * 3.5;
          ctx.lineCap = 'round';
          ctx.beginPath();
          ctx.moveTo(trail[k - 1].x, trail[k - 1].y);
          ctx.lineTo(trail[k].x, trail[k].y);
          ctx.stroke();
        }
      }

      // Glowing bolt
      ctx.save();
      ctx.translate(p.x, p.y);
      ctx.rotate(p.angle);

      const halo = ctx.createRadialGradient(0, 0, 1, 0, 0, 11);
      halo.addColorStop(0, hexToRgba(baseColor, 0.75));
      halo.addColorStop(1, hexToRgba(baseColor, 0));
      ctx.fillStyle = halo;
      ctx.beginPath();
      ctx.arc(0, 0, 11, 0, Math.PI * 2);
      ctx.fill();

      ctx.fillStyle = baseColor;
      roundedRectPath(ctx, -6, -2.8, 11, 5.6, 2.8);
      ctx.fill();

      ctx.fillStyle = '#ffffff';
      roundedRectPath(ctx, -3, -1.5, 6.5, 3, 1.5);
      ctx.fill();
      ctx.restore();
    }
  }

  /**
   * Render Shrinking Neon Storm ring and hazard zone veil.
   * @param {any} snapshot
   * @param {number} stormStartTick
   */
  function drawStorm(snapshot, stormStartTick) {
    const { width, height } = snapshot.arena;
    const { x, y, radius, active } = snapshot.storm;

    // Outer hazard tint using even-odd fill outside safe radius
    ctx.save();
    ctx.beginPath();
    ctx.rect(0, 0, width, height);
    ctx.arc(x, y, Math.max(1, radius), 0, Math.PI * 2, true);
    ctx.fillStyle = active
      ? `rgba(225, 29, 72, ${0.18 + 0.04 * Math.sin(animTime * 5)})`
      : 'rgba(225, 29, 72, 0.06)';
    ctx.fill('evenodd');

    // Outer neon glow ring
    ctx.strokeStyle = active ? 'rgba(244, 63, 94, 0.35)' : 'rgba(244, 63, 94, 0.16)';
    ctx.lineWidth = active ? 8 : 3;
    ctx.beginPath();
    ctx.arc(x, y, Math.max(1, radius), 0, Math.PI * 2);
    ctx.stroke();

    // Sharp electric crimson perimeter
    ctx.strokeStyle = active ? '#fb7185' : 'rgba(251, 113, 133, 0.45)';
    ctx.lineWidth = active ? 2.2 : 1.2;
    ctx.setLineDash(active ? [12, 6] : [6, 10]);
    ctx.lineDashOffset = -animTime * 24;
    ctx.beginPath();
    ctx.arc(x, y, Math.max(1, radius), 0, Math.PI * 2);
    ctx.stroke();
    ctx.setLineDash([]);
    ctx.restore();

    // Subtle countdown warning badge right before storm activates
    if (!active && !snapshot.finished) {
      const ticksLeft = stormStartTick - snapshot.tick;
      if (ticksLeft > 0 && ticksLeft <= TICK_RATE * 5) {
        const secs = (ticksLeft / TICK_RATE).toFixed(1);
        const text = `STORM CLOSING IN ${secs}s`;
        ctx.save();
        ctx.font = '700 11px ui-monospace, SFMono-Regular, Menlo, Consolas, monospace';
        const tw = ctx.measureText(text).width + 20;
        const px = (width - tw) / 2;
        const py = 12;
        ctx.fillStyle = 'rgba(24, 7, 16, 0.88)';
        ctx.strokeStyle = 'rgba(244, 63, 94, 0.8)';
        ctx.lineWidth = 1.2;
        roundedRectPath(ctx, px, py, tw, 22, 6);
        ctx.fill();
        ctx.stroke();
        ctx.fillStyle = '#fda4af';
        ctx.textAlign = 'center';
        ctx.textBaseline = 'middle';
        ctx.fillText(text, width / 2, py + 11.5);
        ctx.restore();
      }
    }
  }

  /**
   * Render particles, muzzle flashes, shockwaves, and floating damage pops.
   */
  function drawEffects() {
    // Shockwaves
    for (let i = 0; i < shockwaves.length; i++) {
      const sw = shockwaves[i];
      const alpha = Math.max(0, sw.life / sw.maxLife);
      ctx.save();
      ctx.strokeStyle = hexToRgba(sw.color, alpha * 0.85);
      ctx.lineWidth = sw.lineWidth * alpha;
      ctx.beginPath();
      ctx.arc(sw.x, sw.y, sw.radius, 0, Math.PI * 2);
      ctx.stroke();
      ctx.restore();
    }

    // Muzzle flashes
    for (let i = 0; i < muzzleFlashes.length; i++) {
      const mf = muzzleFlashes[i];
      const alpha = Math.max(0, mf.life / mf.maxLife);
      ctx.save();
      ctx.translate(mf.x, mf.y);
      ctx.rotate(mf.angle);
      ctx.fillStyle = hexToRgba(mf.color, alpha * 0.7);
      ctx.beginPath();
      ctx.ellipse(4, 0, 10 * alpha, 5 * alpha, 0, 0, Math.PI * 2);
      ctx.fill();
      ctx.fillStyle = `rgba(255, 255, 255, ${alpha})`;
      ctx.beginPath();
      ctx.arc(2, 0, 4 * alpha, 0, Math.PI * 2);
      ctx.fill();
      ctx.restore();
    }

    // Particles
    for (let i = 0; i < particles.length; i++) {
      const p = particles[i];
      const alpha = Math.max(0, p.life / p.maxLife);
      ctx.fillStyle = hexToRgba(p.color, alpha);
      if (p.square) {
        ctx.fillRect(p.x - p.size * 0.5, p.y - p.size * 0.5, p.size, p.size);
      } else {
        ctx.beginPath();
        ctx.arc(p.x, p.y, p.size * 0.5, 0, Math.PI * 2);
        ctx.fill();
      }
    }

    // Floating damage / KO popups
    if (floatingPops.length > 0) {
      ctx.save();
      ctx.font = '800 11px ui-monospace, SFMono-Regular, Menlo, Consolas, monospace';
      ctx.textAlign = 'center';
      ctx.textBaseline = 'middle';
      for (let i = 0; i < floatingPops.length; i++) {
        const fp = floatingPops[i];
        const alpha = Math.min(1, (fp.life / fp.maxLife) * 1.4);
        ctx.fillStyle = `rgba(4, 8, 18, ${alpha * 0.8})`;
        ctx.fillText(fp.text, fp.x + 1, fp.y + 1);
        ctx.fillStyle = hexToRgba(fp.color, alpha);
        ctx.fillText(fp.text, fp.x, fp.y);
      }
      ctx.restore();
    }
  }

  /**
   * Draw subtle top-right Fog indicator and clean Victory Banner when match finishes.
   * @param {any} snapshot
   */
  function drawHudBadges(snapshot) {
    const { width, height } = snapshot.arena;

    if (Number.isFinite(snapshot.radarRange)) {
      const text = `FOG RADAR ${Math.round(snapshot.radarRange)}px`;
      ctx.save();
      ctx.font = '700 9.5px ui-monospace, SFMono-Regular, Menlo, Consolas, monospace';
      const tw = ctx.measureText(text).width + 16;
      const px = width - tw - 12;
      const py = 10;
      ctx.fillStyle = 'rgba(8, 14, 28, 0.82)';
      ctx.strokeStyle = 'rgba(232, 121, 249, 0.55)';
      ctx.lineWidth = 1;
      roundedRectPath(ctx, px, py, tw, 20, 5);
      ctx.fill();
      ctx.stroke();
      ctx.fillStyle = '#f0abfc';
      ctx.textAlign = 'center';
      ctx.textBaseline = 'middle';
      ctx.fillText(text, px + tw / 2, py + 10.5);
      ctx.restore();
    }

    if (snapshot.finished) {
      const winner = snapshot.winnerId
        ? snapshot.tanks.find((t) => t.id === snapshot.winnerId)
        : null;
      const accent = winner?.color || '#38bdf8';
      const title = winner ? `${winner.name.toUpperCase()} WINS` : 'MATCH COMPLETE';
      const subtitle =
        snapshot.endReason === 'last_standing'
          ? `LAST BRAIN STANDING • ${(snapshot.tick / TICK_RATE).toFixed(1)}s • ${winner ? `${winner.kills} KO • ${Math.round(winner.hp)} HP` : ''}`
          : snapshot.endReason === 'mutual_elimination'
            ? `MUTUAL ELIMINATION TIEBREAK • ${(snapshot.tick / TICK_RATE).toFixed(1)}s`
            : `TIME LIMIT TIEBREAK • ${(snapshot.tick / TICK_RATE).toFixed(1)}s`;

      ctx.save();
      const cardW = Math.min(440, width - 48);
      const cardH = 92;
      const cx = (width - cardW) / 2;
      const cy = height - cardH - 26;

      ctx.fillStyle = 'rgba(5, 9, 20, 0.9)';
      ctx.strokeStyle = hexToRgba(accent, 0.88);
      ctx.lineWidth = 2;
      roundedRectPath(ctx, cx, cy, cardW, cardH, 12);
      ctx.fill();
      ctx.stroke();

      // Top neon highlight bar
      ctx.fillStyle = accent;
      roundedRectPath(ctx, cx + 18, cy + 10, cardW - 36, 3, 2);
      ctx.fill();

      ctx.fillStyle = '#f8fafc';
      ctx.font = '800 22px system-ui, -apple-system, Segoe UI, Roboto, sans-serif';
      ctx.textAlign = 'center';
      ctx.textBaseline = 'middle';
      ctx.fillText(title, width / 2, cy + 40);

      ctx.fillStyle = hexToRgba(accent, 0.95);
      ctx.font = '600 11px ui-monospace, SFMono-Regular, Menlo, Consolas, monospace';
      ctx.fillText(subtitle, width / 2, cy + 64);

      ctx.fillStyle = 'rgba(148, 163, 184, 0.85)';
      ctx.font = '500 9.5px ui-monospace, SFMono-Regular, Menlo, Consolas, monospace';
      ctx.fillText(`HASH ${snapshot.stateHash}  •  SCRUB TIMELINE OR PRESS R TO REPLAY`, width / 2, cy + 80);
      ctx.restore();
    }
  }

  /**
   * Internal draw routine operating in logical arena coordinates via scaleX/scaleY transform.
   * @param {any} snapshot
   * @param {Record<string, import('../core/constants.js').MindRayOverlay>} overlays
   * @param {any} viewOptions
   * @param {boolean} advanceTrails
   */
  function drawFrame(snapshot, overlays, viewOptions, advanceTrails) {
    if (advanceTrails) {
      updateBulletTrails(snapshot);
    }

    const labelScale = getCompactLabelScale();

    ctx.save();
    ctx.setTransform(scaleX, 0, 0, scaleY, 0, 0);

    // Subtle camera shake on eliminations
    if (shakeTime > 0) {
      const mag = shakeIntensity * (shakeTime / 0.24);
      const ox = Math.sin(animTime * 68) * mag;
      const oy = Math.cos(animTime * 82) * mag;
      ctx.translate(ox, oy);
    }

    drawArenaFloorAndWalls(snapshot);

    // Mind-Ray Underlay (heatmaps, paths, vectors, markers)
    renderMindRayUnderlay(
      ctx,
      snapshot,
      overlays,
      viewOptions.enabledTankIds,
      viewOptions.spotlightTankId,
      animTime,
      labelScale
    );

    drawFogRadarLayer(snapshot, viewOptions.spotlightTankId, viewOptions.enabledTankIds);
    drawPickups(snapshot);
    drawTanks(snapshot, viewOptions.spotlightTankId, viewOptions.hoveredTankId ?? null);
    drawProjectiles(snapshot);
    drawEffects();
    drawStorm(snapshot, viewOptions.stormStartTick);

    if (viewOptions.showIntentLabels !== false) {
      renderMindRayIntentLabels(
        ctx,
        snapshot,
        overlays,
        viewOptions.enabledTankIds,
        viewOptions.spotlightTankId,
        labelScale
      );
    }

    drawHudBadges(snapshot);
    ctx.restore();
  }

  /**
   * Render a complete frame from immutable snapshot + Mind-Ray overlays.
   * @param {any} snapshot
   * @param {Record<string, import('../core/constants.js').MindRayOverlay>} overlays
   * @param {{
   *   enabledTankIds: ReadonlySet<string>,
   *   spotlightTankId: string | null,
   *   hoveredTankId?: string | null,
   *   stormStartTick: number,
   *   showIntentLabels?: boolean,
   * }} viewOptions
   */
  function render(snapshot, overlays, viewOptions) {
    lastRenderState = { snapshot, overlays, viewOptions };
    ensureBackingResolution(snapshot.arena.width, snapshot.arena.height);
    drawFrame(snapshot, overlays, viewOptions, true);
  }

  /**
   * Sync backing resolution to the live displayed CSS size & DPR, and immediately repaint
   * the cached frame so fold/unfold, orientation changes, and DPR switches never blur or flash blank.
   */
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

  /**
   * Convert a mouse/touch client coordinate to arena world coordinates and find a tank under it.
   * Expands world hit radius cleanly on compact screens so touch taps remain effortless (~44 CSS px).
   * @param {number} clientX
   * @param {number} clientY
   * @param {any} snapshot
   * @returns {string | null} tankId or null
   */
  function hitTestTank(clientX, clientY, snapshot) {
    const rect = canvas.getBoundingClientRect();
    if (rect.width <= 0 || rect.height <= 0) return null;
    const wx = ((clientX - rect.left) / rect.width) * logicalWidth;
    const wy = ((clientY - rect.top) / rect.height) * logicalHeight;

    const minCssTapRadius = 22;
    const touchWorldRadius = Math.min(54, (minCssTapRadius / rect.width) * logicalWidth);
    let closestId = null;
    let bestDist = Math.max(TANK_RADIUS + 14, touchWorldRadius);
    for (const t of snapshot.tanks) {
      if (!t.alive) continue;
      const d = Math.hypot(t.x - wx, t.y - wy);
      if (d < bestDist) {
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
  };
}
