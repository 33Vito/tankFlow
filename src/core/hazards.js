/**
 * Deterministic Interactive Arena Hazards for tankFlow: OVERDRIVE.
 * Handles Molten Lava pits, Neon Turbo Conveyors, Voltaic EMP Pulse Floors,
 * and Paired Warp Portals (teleporting both tanks and projectiles with warp immunity).
 * Zero DOM dependencies.
 */

import {
  CONVEYOR_SPEED,
  DT,
  EMP_CYCLE_TICKS,
  EMP_DORMANT_TICKS,
  EMP_FLOOR_DAMAGE_PER_TICK,
  EMP_WARN_TICKS,
  LAVA_DAMAGE_PER_TICK,
  PORTAL_COOLDOWN_TICKS,
  TILE_CONVEYOR_E,
  TILE_CONVEYOR_N,
  TILE_CONVEYOR_S,
  TILE_CONVEYOR_W,
  TILE_EMP_FLOOR,
  TILE_LAVA,
  TILE_TELEPORT_A,
  TILE_TELEPORT_B,
} from './constants.js';
import { getTile, tileToWorld, worldToTile } from './maps.js';

/**
 * @typedef {object} PortalPair
 * @property {'A' | 'B'} kind
 * @property {number} aCol
 * @property {number} aRow
 * @property {number} ax
 * @property {number} ay
 * @property {number} bCol
 * @property {number} bRow
 * @property {number} bx
 * @property {number} by
 */

/**
 * Compute deterministic Voltaic EMP floor phase for a given tick.
 * Cycle (150t / 5s): [0..89] dormant -> [90..119] warning -> [120..149] active.
 * @param {number} tick
 * @returns {{ phase: 'dormant' | 'warning' | 'active', ticksLeft: number, progress: number }}
 */
export function getEmpFloorState(tick) {
  const phaseTick = ((tick % EMP_CYCLE_TICKS) + EMP_CYCLE_TICKS) % EMP_CYCLE_TICKS;
  if (phaseTick < EMP_DORMANT_TICKS) {
    return {
      phase: 'dormant',
      ticksLeft: EMP_DORMANT_TICKS - phaseTick,
      progress: phaseTick / EMP_DORMANT_TICKS,
    };
  }
  const warnEnd = EMP_DORMANT_TICKS + EMP_WARN_TICKS;
  if (phaseTick < warnEnd) {
    return {
      phase: 'warning',
      ticksLeft: warnEnd - phaseTick,
      progress: (phaseTick - EMP_DORMANT_TICKS) / EMP_WARN_TICKS,
    };
  }
  return {
    phase: 'active',
    ticksLeft: EMP_CYCLE_TICKS - phaseTick,
    progress: (phaseTick - warnEnd) / (EMP_CYCLE_TICKS - warnEnd),
  };
}

/**
 * Scan an arena grid for Warp Portal tiles and build canonical bidirectional pairs.
 * - Two TILE_TELEPORT_A tiles pair with each other (Cyan pair).
 * - Two TILE_TELEPORT_B tiles pair with each other (Magenta pair).
 * - Fallback: if a custom arena has exactly one A and one B, pairs A <-> B cleanly.
 * @param {Uint8Array} tiles
 * @param {number} cols
 * @param {number} rows
 * @param {number} tileSize
 * @returns {{ pairs: PortalPair[], exitByTileIdx: Map<number, { col: number, row: number, x: number, y: number, kind: 'A' | 'B' }> }}
 */
export function extractPortalPairs(tiles, cols, rows, tileSize) {
  /** @type {{ col: number, row: number, idx: number, x: number, y: number }[]} */
  const listA = [];
  /** @type {{ col: number, row: number, idx: number, x: number, y: number }[]} */
  const listB = [];

  for (let r = 0; r < rows; r++) {
    for (let c = 0; c < cols; c++) {
      const idx = r * cols + c;
      const t = tiles[idx];
      if (t === TILE_TELEPORT_A) {
        const w = tileToWorld(c, r, tileSize);
        listA.push({ col: c, row: r, idx, x: w.x, y: w.y });
      } else if (t === TILE_TELEPORT_B) {
        const w = tileToWorld(c, r, tileSize);
        listB.push({ col: c, row: r, idx, x: w.x, y: w.y });
      }
    }
  }

  /** @type {PortalPair[]} */
  const pairs = [];
  /** @type {Map<number, { col: number, row: number, x: number, y: number, kind: 'A' | 'B' }>} */
  const exitByTileIdx = new Map();

  const registerPair = (p1, p2, kind) => {
    pairs.push({
      kind,
      aCol: p1.col,
      aRow: p1.row,
      ax: p1.x,
      ay: p1.y,
      bCol: p2.col,
      bRow: p2.row,
      bx: p2.x,
      by: p2.y,
    });
    exitByTileIdx.set(p1.idx, { col: p2.col, row: p2.row, x: p2.x, y: p2.y, kind });
    exitByTileIdx.set(p2.idx, { col: p1.col, row: p1.row, x: p1.x, y: p1.y, kind });
  };

  for (let i = 0; i + 1 < listA.length; i += 2) {
    registerPair(listA[i], listA[i + 1], 'A');
  }
  for (let i = 0; i + 1 < listB.length; i += 2) {
    registerPair(listB[i], listB[i + 1], 'B');
  }

  // Fallback for custom arenas placing 1 TILE_TELEPORT_A and 1 TILE_TELEPORT_B
  if (listA.length % 2 === 1 && listB.length % 2 === 1) {
    registerPair(listA[listA.length - 1], listB[listB.length - 1], 'A');
  }

  return { pairs, exitByTileIdx };
}

/**
 * Return conveyor drift velocity (vx, vy) in px/s for a tile, or null if not a conveyor.
 * @param {number} tile
 * @param {boolean} [reversed=false]
 * @returns {{ vx: number, vy: number } | null}
 */
export function getConveyorVelocity(tile, reversed = false) {
  const s = reversed ? -CONVEYOR_SPEED : CONVEYOR_SPEED;
  if (tile === TILE_CONVEYOR_N) return { vx: 0, vy: -s };
  if (tile === TILE_CONVEYOR_E) return { vx: s, vy: 0 };
  if (tile === TILE_CONVEYOR_S) return { vx: 0, vy: s };
  if (tile === TILE_CONVEYOR_W) return { vx: -s, vy: 0 };
  return null;
}

/**
 * Step all tile-based hazards (Lava, Conveyors, EMP floor, Warp Portals) for one fixed tick.
 * @param {object} ctx
 * @param {any[]} ctx.tanks
 * @param {any[]} ctx.projectiles
 * @param {any[]} ctx.decoys
 * @param {any} ctx.arena
 * @param {{ pairs: PortalPair[], exitByTileIdx: Map<number, any> }} ctx.portalIndex
 * @param {boolean} ctx.conveyorReversed
 * @param {number} ctx.tick
 * @param {any[]} ctx.tickEvents
 * @param {(body: any, radius: number, arena: any) => void} ctx.resolveWallCollision
 * @param {(attacker: any | null, victim: any, damage: number, cause: string, meta: any) => void} ctx.applyDamage
 */
export function stepTileHazards(ctx) {
  const {
    tanks,
    projectiles,
    decoys,
    arena,
    portalIndex,
    conveyorReversed,
    tick,
    tickEvents,
    resolveWallCollision,
    applyDamage,
  } = ctx;

  const empState = getEmpFloorState(tick);

  // Step tanks on dynamic hazard tiles
  for (let i = 0; i < tanks.length; i++) {
    const t = tanks[i];
    if (t.portalCooldown > 0) t.portalCooldown -= 1;
    if (!t.alive) continue;

    const tc = worldToTile(t.x, t.y, arena.tileSize);
    const tile = getTile(arena.tiles, arena.cols, arena.rows, tc.col, tc.row);

    // 1. Lava burn (15 dmg/sec = 0.5/tick)
    if (tile === TILE_LAVA) {
      applyDamage(null, t, LAVA_DAMAGE_PER_TICK, 'lava', {
        x: t.x,
        y: t.y,
        weapon: 'lava',
        silentHit: true,
      });
      if (!t.alive) continue;
    }

    // 2. Neon Turbo Conveyor drift (+75 px/s)
    const conv = getConveyorVelocity(tile, conveyorReversed);
    if (conv) {
      const oldX = t.x;
      const oldY = t.y;
      t.x += conv.vx * DT;
      t.y += conv.vy * DT;
      resolveWallCollision(t, t.radius, arena);
      t.vx += (t.x - oldX) / DT;
      t.vy += (t.y - oldY) / DT;
    }

    // 3. Voltaic EMP Pulse Floor
    if (tile === TILE_EMP_FLOOR && empState.phase === 'active') {
      t.empFloorSlowTicks = Math.max(t.empFloorSlowTicks || 0, 3);
      applyDamage(null, t, EMP_FLOOR_DAMAGE_PER_TICK, 'emp_floor', {
        x: t.x,
        y: t.y,
        weapon: 'emp_floor',
        silentHit: true,
      });
      if (!t.alive) continue;
    }

    // 4. Paired Warp Portals (tank warp with 45t immunity)
    if (
      (tile === TILE_TELEPORT_A || tile === TILE_TELEPORT_B) &&
      t.portalCooldown <= 0
    ) {
      const idx = tc.row * arena.cols + tc.col;
      const exit = portalIndex.exitByTileIdx.get(idx);
      if (exit) {
        const fromX = t.x;
        const fromY = t.y;
        t.x = exit.x;
        t.y = exit.y;
        t.portalCooldown = PORTAL_COOLDOWN_TICKS;
        resolveWallCollision(t, t.radius, arena);
        tickEvents.push({
          type: 'portal_warp',
          tick,
          entityType: 'tank',
          entityId: t.id,
          kind: exit.kind,
          fromX,
          fromY,
          toX: t.x,
          toY: t.y,
        });
      }
    }
  }

  // Step decoys on conveyors & portals
  for (let i = 0; i < decoys.length; i++) {
    const d = decoys[i];
    if (d.portalCooldown > 0) d.portalCooldown -= 1;
    const tc = worldToTile(d.x, d.y, arena.tileSize);
    const tile = getTile(arena.tiles, arena.cols, arena.rows, tc.col, tc.row);
    const conv = getConveyorVelocity(tile, conveyorReversed);
    if (conv) {
      d.x += conv.vx * DT;
      d.y += conv.vy * DT;
      resolveWallCollision(d, d.radius, arena);
    }
    if ((tile === TILE_TELEPORT_A || tile === TILE_TELEPORT_B) && d.portalCooldown <= 0) {
      const exit = portalIndex.exitByTileIdx.get(tc.row * arena.cols + tc.col);
      if (exit) {
        d.x = exit.x;
        d.y = exit.y;
        d.portalCooldown = PORTAL_COOLDOWN_TICKS;
      }
    }
  }

  // Step projectiles through Paired Warp Portals (preserving velocity & heading!)
  for (let i = 0; i < projectiles.length; i++) {
    const p = projectiles[i];
    if (p.portalCooldown > 0) {
      p.portalCooldown -= 1;
      continue;
    }
    const tc = worldToTile(p.x, p.y, arena.tileSize);
    const tile = getTile(arena.tiles, arena.cols, arena.rows, tc.col, tc.row);
    if (tile === TILE_TELEPORT_A || tile === TILE_TELEPORT_B) {
      const idx = tc.row * arena.cols + tc.col;
      const exit = portalIndex.exitByTileIdx.get(idx);
      if (exit) {
        const fromX = p.x;
        const fromY = p.y;
        const spd = Math.hypot(p.vx, p.vy) || 1;
        const dirX = p.vx / spd;
        const dirY = p.vy / spd;
        p.x = exit.x + dirX * 10;
        p.y = exit.y + dirY * 10;
        p.portalCooldown = PORTAL_COOLDOWN_TICKS;
        tickEvents.push({
          type: 'portal_warp',
          tick,
          entityType: 'projectile',
          entityId: p.id,
          ownerId: p.ownerId,
          kind: exit.kind,
          fromX,
          fromY,
          toX: p.x,
          toY: p.y,
        });
      }
    }
  }

  return empState;
}
