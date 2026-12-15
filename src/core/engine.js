/**
 * Fixed-tick deterministic simulation engine for tankFlow: Mindfield.
 * - Canonical entity ordering
 * - Isolated per-tank per-tick PRNG streams
 * - Action validation/clamping & exception isolation
 * - Zero-side-effect MindRayOverlay collection
 * - Rolling state hash & structured event log
 * - Immutable per-tick snapshots for rendering and replay
 */

import {
  DEFAULT_MAX_TICKS,
  DEFAULT_STORM_START_TICK,
  DT,
  MAX_ACTIVE_PICKUPS,
  PICKUP_SPAWN_INTERVAL,
  RECENT_EVENT_WINDOW,
  SHOT_HEARING_RANGE,
  STORM_MIN_RADIUS,
  TANK_AMMO_REGEN_TICKS,
  TANK_MAX_AMMO,
  TANK_MAX_HP,
  TILE_EMPTY,
} from './constants.js';
import { createStreamDeriver } from './prng.js';
import { createStateHasher } from './hash.js';
import { generateArena, hasLineOfSight, tileToWorld } from './maps.js';
import { normalizeAngle, safeDecide, safeInitStrategy } from './action.js';
import {
  resolveTankToTankCollisions,
  stepPickups,
  stepProjectiles,
  stepStorm,
  stepTankKinematics,
  tryFireTank,
} from './physics.js';
import { createStrategyInstance } from '../strategies/index.js';

/**
 * Resolve an entrant entry into { tankId, strategyId, strategy, name, color }.
 * @param {any} entrant
 * @param {number} index
 * @param {Map<string, number>} usedIds
 * @param {(id: string) => import('./constants.js').TankStrategy} resolver
 */
function resolveEntrant(entrant, index, usedIds, resolver) {
  /** @type {import('./constants.js').TankStrategy} */
  let strategy;
  let explicitId = null;
  let explicitName = null;
  let explicitColor = null;

  if (typeof entrant === 'string') {
    strategy = resolver(entrant);
  } else if (entrant && typeof entrant === 'object' && typeof entrant.decide === 'function') {
    strategy = entrant;
  } else if (entrant && typeof entrant === 'object' && typeof entrant.create === 'function') {
    strategy = entrant.create();
  } else if (entrant && typeof entrant === 'object' && entrant.strategy !== undefined) {
    explicitId = entrant.id ?? null;
    explicitName = entrant.name ?? null;
    explicitColor = entrant.color ?? null;
    if (typeof entrant.strategy === 'string') {
      strategy = resolver(entrant.strategy);
    } else if (typeof entrant.strategy.create === 'function') {
      strategy = entrant.strategy.create();
    } else {
      strategy = entrant.strategy;
    }
  } else {
    throw new Error(`Invalid entrant at index ${index}`);
  }

  const manifest = strategy.manifest || {
    id: `bot-${index}`,
    name: `Bot ${index + 1}`,
    paradigm: 'Custom',
    tagline: '',
    color: '#94a3b8',
    version: '1.0.0',
  };

  const baseId = String(explicitId || manifest.id || `tank-${index}`);
  const count = usedIds.get(baseId) || 0;
  usedIds.set(baseId, count + 1);
  const tankId = count === 0 ? baseId : `${baseId}#${count + 1}`;

  return {
    tankId,
    strategyId: String(manifest.id || baseId),
    name: String(explicitName || (count === 0 ? manifest.name : `${manifest.name} #${count + 1}`)),
    color: String(explicitColor || manifest.color || '#94a3b8'),
    paradigm: String(manifest.paradigm || 'Custom'),
    strategy,
  };
}

/**
 * Clone an arena structure so simulations never share mutable TypedArrays.
 * @param {any} arena
 */
function cloneArena(arena) {
  return {
    mapId: arena.mapId,
    mapName: arena.mapName,
    width: arena.width,
    height: arena.height,
    tileSize: arena.tileSize,
    cols: arena.cols,
    rows: arena.rows,
    tiles: new Uint8Array(arena.tiles),
    brickHp: new Uint8Array(arena.brickHp),
    spawnPoints: arena.spawnPoints.map((s) => ({ ...s })),
    defaultFogRadius: arena.defaultFogRadius,
  };
}

/**
 * Create a deterministic fixed-tick tankFlow simulation instance.
 * @param {{
 *   seed?: string | number,
 *   mapId?: string,
 *   entrants: readonly any[],
 *   maxTicks?: number,
 *   stormStartTick?: number,
 *   fogRadius?: number,
 *   collectDebug?: boolean,
 *   enablePickups?: boolean,
 *   spawnRotation?: number,
 *   customArena?: any,
 *   customSpawns?: readonly { x: number, y: number, heading?: number }[],
 *   strategyResolver?: (id: string) => import('./constants.js').TankStrategy,
 * }} config
 */
export function createSimulation(config) {
  if (!config || !Array.isArray(config.entrants) || config.entrants.length === 0) {
    throw new Error('Simulation requires at least 1 entrant');
  }

  const seed = String(config.seed ?? 'mindfield-1');
  const mapId = config.mapId ?? 'open-yard';
  const maxTicks = Math.max(1, Math.trunc(config.maxTicks ?? DEFAULT_MAX_TICKS));
  const stormStartTick = Math.max(0, Math.trunc(config.stormStartTick ?? DEFAULT_STORM_START_TICK));
  const enablePickups = config.enablePickups !== false;
  const spawnRotation = Math.trunc(config.spawnRotation ?? 0);
  const resolver = config.strategyResolver ?? createStrategyInstance;

  let collectDebug = Boolean(config.collectDebug);

  const arena = config.customArena
    ? cloneArena(config.customArena)
    : generateArena(seed, mapId, { spawnRotation });

  const radarRange =
    config.fogRadius !== undefined ? config.fogRadius : arena.defaultFogRadius;

  const streamDeriver = createStreamDeriver(seed);
  const worldRng = streamDeriver.derive('__world__', 0);
  const hasher = createStateHasher();

  // Resolve entrants & assign spawn points according to entrant slot order
  /** @type {Map<string, number>} */
  const usedIds = new Map();
  const resolvedEntrants = config.entrants.map((entrant, idx) =>
    resolveEntrant(entrant, idx, usedIds, resolver)
  );

  const spawns = config.customSpawns || arena.spawnPoints;
  if (resolvedEntrants.length > spawns.length) {
    throw new Error(`Too many entrants (${resolvedEntrants.length}) for available spawns (${spawns.length})`);
  }

  /** @type {any[]} */
  const tanks = resolvedEntrants.map((ent, idx) => {
    const sp = spawns[idx];
    const heading = normalizeAngle(
      sp.heading !== undefined
        ? sp.heading
        : Math.atan2(arena.height / 2 - sp.y, arena.width / 2 - sp.x)
    );
    safeInitStrategy(ent.strategy, {
      tankId: ent.tankId,
      arenaCols: arena.cols,
      arenaRows: arena.rows,
      tileSize: arena.tileSize,
    });
    return {
      id: ent.tankId,
      strategyId: ent.strategyId,
      name: ent.name,
      color: ent.color,
      paradigm: ent.paradigm,
      slotIndex: idx,
      strategy: ent.strategy,
      alive: true,
      x: sp.x,
      y: sp.y,
      vx: 0,
      vy: 0,
      heading,
      turretAngle: heading,
      hp: TANK_MAX_HP,
      maxHp: TANK_MAX_HP,
      ammo: TANK_MAX_AMMO,
      maxAmmo: TANK_MAX_AMMO,
      fireCooldown: 0,
      ammoRegenCounter: 0,
      overchargeTicks: 0,
      kills: 0,
      shotsFired: 0,
      shotsHit: 0,
      damageDealt: 0,
      faultCount: 0,
      eliminatedTick: null,
      eliminationCause: null,
      eliminatedBy: null,
    };
  });

  // Sort tanks strictly by canonical ID for deterministic processing order
  tanks.sort((a, b) => (a.id < b.id ? -1 : a.id > b.id ? 1 : 0));

  /** @type {Map<string, any>} */
  const tankById = new Map();
  for (let i = 0; i < tanks.length; i++) {
    tankById.set(tanks[i].id, tanks[i]);
  }

  const initialStormRadius = Math.hypot(arena.width / 2, arena.height / 2) + 20;
  const shrinkTicks = Math.max(1, Math.floor((maxTicks - stormStartTick) * 0.8));
  const storm = {
    x: arena.width / 2,
    y: arena.height / 2,
    radius: initialStormRadius,
    shrinkRate: (initialStormRadius - STORM_MIN_RADIUS) / (shrinkTicks * DT),
    active: false,
  };

  /** @type {any[]} */
  let projectiles = [];
  /** @type {any[]} */
  let pickups = [];
  let nextProjectileId = 1;
  let nextPickupId = 1;
  let tick = 0;
  let finished = false;
  /** @type {'last_standing' | 'mutual_elimination' | 'time_limit' | null} */
  let endReason = null;
  /** @type {string | null} */
  let winnerId = null;

  /** @type {any[]} */
  const eventLog = [
    {
      type: 'match_start',
      tick: 0,
      seed,
      mapId: arena.mapId,
      entrants: tanks.map((t) => ({ id: t.id, strategyId: t.strategyId, name: t.name })),
    },
  ];

  /** Rolling buffer of recent perceptual events for TankObservation */
  /** @type {any[]} */
  let recentWorldEvents = [];

  /** @type {Record<string, import('./constants.js').MindRayOverlay>} */
  let lastOverlays = {};

  // Initial state hash at tick 0
  let stateHash = hasher.update({ tick, storm, tanks, projectiles, pickups, arena });

  function getAliveTanks() {
    const list = [];
    for (let i = 0; i < tanks.length; i++) {
      if (tanks[i].alive) list.push(tanks[i]);
    }
    return list;
  }

  function getAliveCount() {
    let n = 0;
    for (let i = 0; i < tanks.length; i++) {
      if (tanks[i].alive) n++;
    }
    return n;
  }

  /**
   * Build an isolated, non-corruptible TankObservation for a single tank.
   * @param {any} tank
   * @returns {import('./constants.js').TankObservation}
   */
  function buildObservation(tank) {
    const visibleEnemies = [];
    const radarSq = Number.isFinite(radarRange) ? radarRange * radarRange : Infinity;

    for (let i = 0; i < tanks.length; i++) {
      const other = tanks[i];
      if (!other.alive || other.id === tank.id) continue;
      const dx = other.x - tank.x;
      const dy = other.y - tank.y;
      const distSq = dx * dx + dy * dy;
      if (distSq > radarSq) continue;
      if (!hasLineOfSight(arena.tiles, arena.cols, arena.rows, arena.tileSize, tank.x, tank.y, other.x, other.y)) {
        continue;
      }
      visibleEnemies.push({
        id: other.id,
        x: other.x,
        y: other.y,
        vx: other.vx,
        vy: other.vy,
        heading: other.heading,
        turretAngle: other.turretAngle,
        hp: other.hp,
        distance: Math.sqrt(distSq),
        bearing: Math.atan2(dy, dx),
      });
    }

    const visibleProjectiles = [];
    for (let i = 0; i < projectiles.length; i++) {
      const p = projectiles[i];
      const dx = p.x - tank.x;
      const dy = p.y - tank.y;
      const distSq = dx * dx + dy * dy;
      if (distSq > radarSq) continue;
      if (
        distSq > 100 * 100 &&
        !hasLineOfSight(arena.tiles, arena.cols, arena.rows, arena.tileSize, tank.x, tank.y, p.x, p.y)
      ) {
        continue;
      }
      visibleProjectiles.push({
        id: p.id,
        ownerId: p.ownerId,
        x: p.x,
        y: p.y,
        vx: p.vx,
        vy: p.vy,
        ttl: p.ttl,
      });
    }

    const obsPickups = [];
    for (let i = 0; i < pickups.length; i++) {
      const pk = pickups[i];
      const dx = pk.x - tank.x;
      const dy = pk.y - tank.y;
      if (dx * dx + dy * dy > radarSq) continue;
      obsPickups.push({
        id: pk.id,
        kind: pk.kind,
        x: pk.x,
        y: pk.y,
      });
    }

    /** @type {import('./constants.js').TankRecentEvent[]} */
    const recentEvents = [];
    const hearSq = SHOT_HEARING_RANGE * SHOT_HEARING_RANGE;
    for (let i = 0; i < recentWorldEvents.length; i++) {
      const ev = recentWorldEvents[i];
      if (ev.type === 'shot_fired' && ev.tankId !== tank.id) {
        const dx = ev.x - tank.x;
        const dy = ev.y - tank.y;
        if (dx * dx + dy * dy <= hearSq) {
          recentEvents.push({ type: 'shot_heard', x: ev.x, y: ev.y, tick: ev.tick });
        }
      } else if (ev.type === 'wall_broken') {
        recentEvents.push({ type: 'wall_broken', col: ev.col, row: ev.row, tick: ev.tick });
      } else if (ev.type === 'hit' && ev.targetId === tank.id) {
        recentEvents.push({
          type: 'hit_taken',
          fromAngle: ev.fromAngle,
          damage: ev.damage,
          tick: ev.tick,
        });
      } else if (ev.type === 'tank_destroyed' && ev.tankId !== tank.id) {
        recentEvents.push({
          type: 'tank_destroyed',
          tankId: ev.tankId,
          x: ev.x,
          y: ev.y,
          tick: ev.tick,
        });
      }
    }

    // Defensive copies of typed arrays prevent a malicious strategy from mutating world state
    return {
      tick,
      dt: DT,
      collectDebug,
      arena: {
        width: arena.width,
        height: arena.height,
        tileSize: arena.tileSize,
        cols: arena.cols,
        rows: arena.rows,
        tiles: new Uint8Array(arena.tiles),
        brickHp: new Uint8Array(arena.brickHp),
        storm: {
          x: storm.x,
          y: storm.y,
          radius: storm.radius,
          shrinkRate: storm.shrinkRate,
        },
      },
      self: {
        id: tank.id,
        x: tank.x,
        y: tank.y,
        vx: tank.vx,
        vy: tank.vy,
        heading: tank.heading,
        turretAngle: tank.turretAngle,
        hp: tank.hp,
        maxHp: tank.maxHp,
        ammo: tank.ammo,
        maxAmmo: tank.maxAmmo,
        fireCooldown: tank.fireCooldown,
        radarRange,
      },
      visibleEnemies,
      visibleProjectiles,
      pickups: obsPickups,
      recentEvents,
    };
  }

  /**
   * Deterministically spawn a pickup inside the current safe storm ring on an empty tile.
   * @param {number} currentTick
   * @param {any[]} tickEvents
   */
  function maybeSpawnPickup(currentTick, tickEvents) {
    if (!enablePickups) return;
    if (currentTick === 0 || currentTick % PICKUP_SPAWN_INTERVAL !== 0) return;
    if (pickups.length >= MAX_ACTIVE_PICKUPS) return;

    const candidates = [];
    const safeRadius = Math.max(arena.tileSize * 1.5, storm.radius - arena.tileSize);
    const safeRadiusSq = safeRadius * safeRadius;

    for (let r = 2; r < arena.rows - 2; r++) {
      for (let c = 2; c < arena.cols - 2; c++) {
        if (arena.tiles[r * arena.cols + c] !== TILE_EMPTY) continue;
        const pos = tileToWorld(c, r, arena.tileSize);
        const dSq = (pos.x - storm.x) ** 2 + (pos.y - storm.y) ** 2;
        if (dSq > safeRadiusSq) continue;

        let occupied = false;
        for (let i = 0; i < pickups.length; i++) {
          if ((pickups[i].x - pos.x) ** 2 + (pickups[i].y - pos.y) ** 2 < (arena.tileSize * 2) ** 2) {
            occupied = true;
            break;
          }
        }
        if (occupied) continue;

        for (let i = 0; i < tanks.length; i++) {
          const t = tanks[i];
          if (!t.alive) continue;
          if ((t.x - pos.x) ** 2 + (t.y - pos.y) ** 2 < (arena.tileSize * 1.5) ** 2) {
            occupied = true;
            break;
          }
        }
        if (!occupied) candidates.push(pos);
      }
    }

    if (candidates.length === 0) return;
    const chosen = worldRng.pick(candidates);
    const kind = worldRng.chance(0.6) ? 'heal' : 'overcharge';
    const pk = {
      id: nextPickupId++,
      kind,
      x: chosen.x,
      y: chosen.y,
    };
    pickups.push(pk);
    tickEvents.push({
      type: 'pickup_spawned',
      tick: currentTick,
      id: pk.id,
      kind: pk.kind,
      x: pk.x,
      y: pk.y,
    });
  }

  /**
   * Compute canonical final rankings for all tanks.
   */
  function computePlacements() {
    const ranked = [...tanks].sort((a, b) => {
      // Alive tanks beat eliminated tanks
      if (a.alive !== b.alive) return a.alive ? -1 : 1;
      // If both eliminated, later elimination ranks higher
      if (!a.alive && !b.alive) {
        if (a.eliminatedTick !== b.eliminatedTick) {
          return (b.eliminatedTick ?? 0) - (a.eliminatedTick ?? 0);
        }
      }
      // If both alive (time limit), higher HP ranks higher
      if (a.hp !== b.hp) return b.hp - a.hp;
      // Tie-breakers: kills, damage dealt, canonical id
      if (a.kills !== b.kills) return b.kills - a.kills;
      if (Math.abs(a.damageDealt - b.damageDealt) > 1e-6) return b.damageDealt - a.damageDealt;
      return a.id < b.id ? -1 : a.id > b.id ? 1 : 0;
    });

    return ranked.map((t, idx) => ({
      rank: idx + 1,
      id: t.id,
      strategyId: t.strategyId,
      name: t.name,
      color: t.color,
      alive: t.alive,
      hp: Number(t.hp.toFixed(2)),
      kills: t.kills,
      shotsFired: t.shotsFired,
      shotsHit: t.shotsHit,
      accuracy: t.shotsFired > 0 ? t.shotsHit / t.shotsFired : 0,
      damageDealt: Number(t.damageDealt.toFixed(2)),
      survivalTicks: t.eliminatedTick !== null ? t.eliminatedTick : tick,
      eliminationCause: t.eliminationCause,
      eliminatedBy: t.eliminatedBy,
      faultCount: t.faultCount,
    }));
  }

  /**
   * Advance the simulation by exactly one deterministic tick.
   */
  function step() {
    if (finished) {
      return {
        tick,
        finished: true,
        events: [],
        stateHash,
        overlays: lastOverlays,
      };
    }

    const nextTick = tick + 1;
    /** @type {any[]} */
    const tickEvents = [];
    /** @type {Record<string, import('./constants.js').MindRayOverlay>} */
    const overlays = {};

    const onEliminate = (victim, cause, killer) => {
      if (!victim.alive) return;
      victim.alive = false;
      victim.hp = 0;
      victim.vx = 0;
      victim.vy = 0;
      victim.eliminatedTick = nextTick;
      victim.eliminationCause = cause;
      victim.eliminatedBy = killer ? killer.id : null;
      const aliveRemaining = getAliveCount();
      tickEvents.push({
        type: 'elimination',
        tick: nextTick,
        tankId: victim.id,
        cause,
        killerId: killer ? killer.id : null,
        placement: aliveRemaining + 1,
        survivalTicks: nextTick,
        x: victim.x,
        y: victim.y,
      });
      tickEvents.push({
        type: 'tank_destroyed',
        tick: nextTick,
        tankId: victim.id,
        x: victim.x,
        y: victim.y,
      });
    };

    // Phase 1: Observe & decide in canonical tank order with isolated per-tank RNG
    /** @type {Map<string, import('./constants.js').TankAction>} */
    const actions = new Map();
    for (let i = 0; i < tanks.length; i++) {
      const tank = tanks[i];
      if (!tank.alive) continue;
      const obs = buildObservation(tank);
      const tankRng = streamDeriver.derive(tank.id, tick);
      const { action, faulted } = safeDecide(tank.strategy, obs, tankRng);
      if (faulted) tank.faultCount += 1;
      actions.set(tank.id, action);
      // Store overlay separately; physics never reads overlays or action.debug
      if (collectDebug && action.debug) {
        overlays[tank.id] = action.debug;
      }
    }

    // Phase 2: Tank kinematics & collisions
    for (let i = 0; i < tanks.length; i++) {
      const tank = tanks[i];
      if (!tank.alive) continue;
      const action = actions.get(tank.id);
      if (action) stepTankKinematics(tank, action, arena, DT);
    }
    resolveTankToTankCollisions(tanks, arena);

    // Phase 3: Firing phase (canonical order)
    const allocProjectileId = () => nextProjectileId++;
    for (let i = 0; i < tanks.length; i++) {
      const tank = tanks[i];
      if (!tank.alive) continue;
      const action = actions.get(tank.id);
      if (action) {
        tryFireTank(
          tank,
          action,
          arena,
          tanks,
          projectiles,
          allocProjectileId,
          nextTick,
          tickEvents,
          getAliveCount,
          onEliminate
        );
      }
    }

    // Phase 4: Projectile step & swept collisions
    projectiles = stepProjectiles(
      projectiles,
      tanks,
      tankById,
      arena,
      nextTick,
      tickEvents,
      getAliveCount,
      onEliminate
    );

    // Phase 5: Pickups & overcharge
    pickups = stepPickups(tanks, pickups, nextTick, tickEvents);
    maybeSpawnPickup(nextTick, tickEvents);

    // Phase 6: Storm shrink & storm damage
    stepStorm(storm, tanks, nextTick, stormStartTick, tickEvents, onEliminate);

    // Phase 7: Cooldowns & ammo regeneration
    for (let i = 0; i < tanks.length; i++) {
      const t = tanks[i];
      if (!t.alive) continue;
      if (t.fireCooldown > 0) t.fireCooldown -= 1;
      if (t.ammo < t.maxAmmo) {
        t.ammoRegenCounter += 1;
        const regenPeriod = t.overchargeTicks > 0 ? Math.floor(TANK_AMMO_REGEN_TICKS * 0.6) : TANK_AMMO_REGEN_TICKS;
        if (t.ammoRegenCounter >= regenPeriod) {
          t.ammo += 1;
          t.ammoRegenCounter = 0;
        }
      } else {
        t.ammoRegenCounter = 0;
      }
    }

    // Advance tick clock
    tick = nextTick;
    lastOverlays = overlays;

    // Update rolling perceptual event buffer
    for (let i = 0; i < tickEvents.length; i++) {
      const ev = tickEvents[i];
      eventLog.push(ev);
      if (
        ev.type === 'shot_fired' ||
        ev.type === 'wall_broken' ||
        ev.type === 'hit' ||
        ev.type === 'tank_destroyed'
      ) {
        recentWorldEvents.push(ev);
      }
    }
    const cutoff = tick - RECENT_EVENT_WINDOW;
    if (recentWorldEvents.length > 0 && recentWorldEvents[0].tick < cutoff) {
      recentWorldEvents = recentWorldEvents.filter((e) => e.tick >= cutoff);
    }

    // Phase 8: Update rolling state hash (strictly world state, zero debug data)
    stateHash = hasher.update({ tick, storm, tanks, projectiles, pickups, arena });

    // Phase 9: Check match termination
    const alive = getAliveTanks();
    const singleEntrantMode = tanks.length === 1;
    if ((!singleEntrantMode && alive.length <= 1) || (singleEntrantMode && alive.length === 0) || tick >= maxTicks) {
      finished = true;
      if (!singleEntrantMode && alive.length === 1) {
        endReason = 'last_standing';
        winnerId = alive[0].id;
      } else if (alive.length === 0) {
        endReason = 'mutual_elimination';
        const placements = computePlacements();
        winnerId = placements[0]?.id ?? null;
      } else {
        endReason = 'time_limit';
        const placements = computePlacements();
        winnerId = placements[0]?.id ?? null;
      }

      const endEvent = {
        type: 'match_end',
        tick,
        reason: endReason,
        winnerId,
        stateHash,
      };
      tickEvents.push(endEvent);
      eventLog.push(endEvent);
    }

    return {
      tick,
      finished,
      events: tickEvents,
      stateHash,
      overlays: lastOverlays,
    };
  }

  /**
   * Return an immutable snapshot of the current world state for rendering or inspection.
   */
  function getSnapshot() {
    return {
      tick,
      finished,
      endReason,
      winnerId,
      stateHash,
      seed,
      mapId: arena.mapId,
      mapName: arena.mapName,
      radarRange,
      arena: {
        width: arena.width,
        height: arena.height,
        tileSize: arena.tileSize,
        cols: arena.cols,
        rows: arena.rows,
        tiles: new Uint8Array(arena.tiles),
        brickHp: new Uint8Array(arena.brickHp),
      },
      storm: { ...storm },
      tanks: tanks.map((t) => ({
        id: t.id,
        strategyId: t.strategyId,
        name: t.name,
        color: t.color,
        paradigm: t.paradigm,
        alive: t.alive,
        x: t.x,
        y: t.y,
        vx: t.vx,
        vy: t.vy,
        heading: t.heading,
        turretAngle: t.turretAngle,
        hp: t.hp,
        maxHp: t.maxHp,
        ammo: t.ammo,
        maxAmmo: t.maxAmmo,
        fireCooldown: t.fireCooldown,
        overchargeTicks: t.overchargeTicks,
        kills: t.kills,
        shotsFired: t.shotsFired,
        shotsHit: t.shotsHit,
        damageDealt: t.damageDealt,
      })),
      projectiles: projectiles.map((p) => ({ ...p })),
      pickups: pickups.map((pk) => ({ ...pk })),
    };
  }

  /**
   * Build the full MatchResult object (meaningful both mid-match and after completion).
   */
  function getResult() {
    const placements = computePlacements();
    let fastestKillTick = null;
    for (let i = 0; i < eventLog.length; i++) {
      if (eventLog[i].type === 'kill') {
        fastestKillTick = eventLog[i].tick;
        break;
      }
    }
    return {
      seed,
      mapId: arena.mapId,
      mapName: arena.mapName,
      ticks: tick,
      maxTicks,
      finished,
      endReason,
      winnerId,
      winnerStrategyId: winnerId ? tankById.get(winnerId)?.strategyId ?? null : null,
      stateHash,
      fastestKillTick,
      placements,
      eventLog: [...eventLog],
      config: {
        seed,
        mapId: arena.mapId,
        entrants: resolvedEntrants.map((e) => e.strategyId),
        maxTicks,
        stormStartTick,
        fogRadius: radarRange,
        spawnRotation,
        enablePickups,
      },
    };
  }

  /**
   * Run the simulation until termination and return MatchResult.
   */
  function runToCompletion() {
    while (!finished) {
      step();
    }
    return getResult();
  }

  /**
   * Toggle debug MindRayOverlay collection dynamically without affecting simulation determinism.
   * @param {boolean} enabled
   */
  function setCollectDebug(enabled) {
    collectDebug = Boolean(enabled);
  }

  return {
    step,
    runToCompletion,
    getSnapshot,
    getOverlays: () => lastOverlays,
    getEventLog: () => [...eventLog],
    getStateHash: () => stateHash,
    getTick: () => tick,
    isFinished: () => finished,
    getResult,
    setCollectDebug,
  };
}

/**
 * Convenience helper to run a complete deterministic match headlessly.
 * @param {Parameters<typeof createSimulation>[0]} config
 */
export function runMatch(config) {
  return createSimulation(config).runToCompletion();
}
