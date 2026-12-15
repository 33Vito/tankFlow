/**
 * Fixed-tick deterministic simulation engine for tankFlow: Mindfield (OVERDRIVE).
 * - 11-phase fixed-tick pipeline in canonical entity order
 * - Isolated per-tank, per-weapon, world, mode, and mutator PRNG sub-streams
 * - Asymmetric archetypes, 7 weapon types, 6 signature specials
 * - 5 game modes (FFA, KOTH, CTF, Battle Royale, Boss Raid)
 * - 7 stackable mutators + World Surges + Classic Parity mode
 * - Interactive arena hazards (Lava, Conveyors, Voltaic EMP, Paired Warp Portals)
 * - 5 power-ups (Heal, Overcharge, Shield, Haste, Mega-Ammo)
 * - Zero-side-effect MindRayOverlay collection with bit-identical hash parity
 * Zero DOM dependencies — runs identically in Node.js and browsers.
 */

import {
  DT,
  MAX_ACTIVE_PICKUPS,
  PICKUP_SHIELD_AMOUNT,
  PICKUP_SPAWN_INTERVAL,
  RECENT_EVENT_WINDOW,
  SHOT_HEARING_RANGE,
  STORM_MIN_RADIUS,
  TILE_EMPTY,
  TILE_LAVA,
} from './constants.js';
import { createStreamDeriver } from './prng.js';
import { createStateHasher } from './hash.js';
import { generateArena, hasLineOfSight, isSolidTile, tileToWorld } from './maps.js';
import { normalizeAngle, safeDecide, safeInitStrategy } from './action.js';
import { getArchetype } from './archetypes.js';
import {
  getWeaponSpec,
  isHostileTarget,
  stepBeams,
  stepDecoys,
  stepMines,
  stepMortars,
  triggerSpecial,
} from './weapons.js';
import { pickPowerupKind } from './powerups.js';
import { extractPortalPairs, getEmpFloorState, stepTileHazards } from './hazards.js';
import {
  applyChassisMutators,
  computeMutatorModifiers,
  resolveActiveMutators,
  stepMutatorEvents,
} from './mutators.js';
import { getGameMode } from './modes.js';
import {
  applyTankDamage,
  damageBrickTile,
  resolveCircleWallCollision,
  resolveTankToTankCollisions,
  stepPickups,
  stepProjectiles,
  stepStorm,
  stepTankKinematics,
  stepWeaponCharges,
  tryFireTankWeapon,
} from './physics.js';
import { createStrategyInstance } from '../strategies/index.js';

/**
 * Resolve an entrant entry into { tankId, strategyId, strategy, name, color, paradigm }.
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
    explicitColor,
    manifestColor: String(manifest.color || '#94a3b8'),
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
 *   gameMode?: string,
 *   mutators?: readonly string[] | string,
 *   parityMode?: boolean,
 *   chaosRoll?: boolean,
 *   bossStrategy?: string | null,
 *   entrants: readonly any[],
 *   maxTicks?: number,
 *   stormStartTick?: number,
 *   fogRadius?: number,
 *   collectDebug?: boolean,
 *   enablePickups?: boolean,
 *   spawnRotation?: number,
 *   customArena?: any,
 *   customSpawns?: readonly { x: number, y: number, heading?: number }[],
 *   initialPickups?: readonly { kind: string, x: number, y: number }[],
 *   strategyResolver?: (id: string) => import('./constants.js').TankStrategy,
 * }} config
 */
export function createSimulation(config) {
  if (!config || !Array.isArray(config.entrants) || config.entrants.length === 0) {
    throw new Error('Simulation requires at least 1 entrant');
  }

  const seed = String(config.seed ?? 'mindfield-1');
  const mapId = config.mapId ?? 'open-yard';
  const modeHandler = getGameMode(config.gameMode);
  const gameMode = modeHandler.meta.id;

  const activeMutators = resolveActiveMutators(seed, config.mutators, {
    parityMode: config.parityMode,
    chaosRoll: config.chaosRoll,
  });
  const mutatorMods = computeMutatorModifiers(activeMutators);

  const maxTicks = Math.max(
    1,
    Math.trunc(config.maxTicks ?? modeHandler.meta.defaultMaxTicks)
  );
  const explicitStormStart = config.stormStartTick !== undefined;
  const stormStartTick = explicitStormStart
    ? Math.max(0, Math.trunc(config.stormStartTick))
    : modeHandler.getDefaultStormStartTick(maxTicks, mutatorMods.parityClassic);

  const enablePickups = config.enablePickups !== false;
  const spawnRotation = Math.trunc(config.spawnRotation ?? 0);
  const resolver = config.strategyResolver ?? createStrategyInstance;
  let collectDebug = Boolean(config.collectDebug);

  const arena = config.customArena
    ? cloneArena(config.customArena)
    : generateArena(seed, mapId, { spawnRotation });

  const baseRadar =
    config.fogRadius !== undefined ? config.fogRadius : arena.defaultFogRadius;
  const radarRange = Math.min(baseRadar, mutatorMods.forcedFogRadius);

  const streamDeriver = createStreamDeriver(seed);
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
    const baseArchetype = getArchetype(ent.strategyId, {
      parityClassic: mutatorMods.parityClassic,
    });
    const chassis = applyChassisMutators(baseArchetype, mutatorMods);

    safeInitStrategy(ent.strategy, {
      tankId: ent.tankId,
      arenaCols: arena.cols,
      arenaRows: arena.rows,
      tileSize: arena.tileSize,
    });

    const color =
      ent.explicitColor ||
      (!mutatorMods.parityClassic && baseArchetype.id !== 'standard'
        ? baseArchetype.palette.primary
        : ent.manifestColor);

    return {
      id: ent.tankId,
      strategyId: ent.strategyId,
      name: ent.name,
      codename: chassis.codename,
      archetypeId: chassis.id,
      hullShape: chassis.hullShape,
      baseArchetype,
      color,
      paradigm: ent.paradigm,
      slotIndex: idx,
      strategy: ent.strategy,
      alive: true,
      x: sp.x,
      y: sp.y,
      vx: 0,
      vy: 0,
      knockbackVx: 0,
      knockbackVy: 0,
      heading,
      turretAngle: heading,
      radius: chassis.radius,
      maxSpeed: chassis.maxSpeed,
      reverseFactor: chassis.reverseFactor,
      turnRate: chassis.turnRate,
      turretRate: chassis.turretRate,
      hp: chassis.maxHp,
      maxHp: chassis.maxHp,
      shield: 0,
      maxShield: PICKUP_SHIELD_AMOUNT,
      armorReduction: chassis.armorReduction || 0,
      weaponId: chassis.weaponId,
      weaponDamageScale: chassis.weaponDamageScale || 1,
      weaponFireCooldown: chassis.fireCooldown,
      ammo: chassis.maxAmmo,
      maxAmmo: chassis.maxAmmo,
      fireCooldown: 0,
      ammoRegenCounter: 0,
      ammoRegenTicks: chassis.ammoRegenTicks,
      empoweredShots: 0,
      chargeTicksLeft: 0,
      chargeTotalTicks: 0,
      chargeAngle: heading,
      specialId: chassis.specialId,
      specialCooldown: 0,
      specialMaxCooldown: chassis.specialCooldown,
      overchargeTicks: 0,
      hasteTicks: 0,
      empTicks: 0,
      empFloorSlowTicks: 0,
      ramTicks: 0,
      ramHitIds: new Set(),
      stunTicks: 0,
      spawnShieldTicks: 0,
      portalCooldown: 0,
      respawnTicksLeft: 0,
      teamId: null,
      isBoss: false,
      bossPhase: 1,
      lives: 1,
      score: 0,
      captures: 0,
      carryingCore: null,
      kills: 0,
      deaths: 0,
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
  const shrinkTicks = Number.isFinite(stormStartTick)
    ? Math.max(1, Math.floor((maxTicks - stormStartTick) * 0.8))
    : 1;
  const storm = {
    x: arena.width / 2,
    y: arena.height / 2,
    radius: initialStormRadius,
    shrinkRate: Number.isFinite(stormStartTick)
      ? (initialStormRadius - STORM_MIN_RADIUS) / (shrinkTicks * DT)
      : 0,
    active: false,
  };

  // Initialize game mode state (may set teams, boss stats, bases, cores, hill, BR ammo, etc.)
  const modeState = modeHandler.initState({
    arena,
    tanks,
    storm,
    config,
    streamDeriver,
    mutatorMods,
  });

  // Extract portal pairs AFTER mode init (in case mode cleared base pockets)
  const portalIndex = extractPortalPairs(arena.tiles, arena.cols, arena.rows, arena.tileSize);

  const mutatorState = {
    meteors: /** @type {any[]} */ ([]),
    tempLavaTiles: /** @type {any[]} */ ([]),
    conveyorReversed: false,
  };

  /** @type {any[]} */
  let projectiles = [];
  /** @type {any[]} */
  let mortars = [];
  /** @type {any[]} */
  let mines = [];
  /** @type {any[]} */
  let decoys = [];
  /** @type {any[]} */
  let beams = [];
  /** @type {any[]} */
  let pickups = [];
  let nextProjectileId = 1;
  let nextPickupId = 1;
  let nextEntityId = 1;

  if (Array.isArray(config.initialPickups)) {
    for (let i = 0; i < config.initialPickups.length; i++) {
      const ip = config.initialPickups[i];
      pickups.push({
        id: nextPickupId++,
        kind: ip.kind || 'heal',
        x: ip.x,
        y: ip.y,
      });
    }
  }

  let tick = 0;
  let finished = false;
  /** @type {string | null} */
  let endReason = null;
  /** @type {string | null} */
  let winnerId = null;
  /** @type {string | null} */
  let winnerTeam = null;

  /** @type {any[]} */
  const eventLog = [
    {
      type: 'match_start',
      tick: 0,
      seed,
      mapId: arena.mapId,
      gameMode,
      activeMutators: [...activeMutators],
      entrants: tanks.map((t) => ({
        id: t.id,
        strategyId: t.strategyId,
        name: t.name,
        archetypeId: t.archetypeId,
        weaponId: t.weaponId,
        teamId: t.teamId,
        isBoss: t.isBoss,
      })),
    },
  ];

  /** Rolling buffer of recent perceptual events for TankObservation */
  /** @type {any[]} */
  let recentWorldEvents = [];
  /** Per-tank directed perceptual events (e.g., sonar_ping) */
  /** @type {Map<string, any[]>} */
  const tankPrivateEvents = new Map();

  /** @type {Record<string, import('./constants.js').MindRayOverlay>} */
  let lastOverlays = {};

  function pushTankEvent(tankId, ev) {
    let list = tankPrivateEvents.get(tankId);
    if (!list) {
      list = [];
      tankPrivateEvents.set(tankId, list);
    }
    list.push(ev);
  }

  function getAliveCount() {
    let n = 0;
    for (let i = 0; i < tanks.length; i++) {
      if (tanks[i].alive) n++;
    }
    return n;
  }

  /**
   * Collect all active arena telegraphs (in-flight mortars, falling meteors, charging rail-beams, BR supply drops).
   * @returns {import('./constants.js').ArenaTelegraph[]}
   */
  function buildTelegraphs() {
    /** @type {import('./constants.js').ArenaTelegraph[]} */
    const list = [];
    for (let i = 0; i < mortars.length; i++) {
      const m = mortars[i];
      list.push({
        kind: 'mortar',
        x: m.targetX,
        y: m.targetY,
        radius: m.blastRadius,
        ticksLeft: m.ticksLeft,
        totalTicks: m.totalTicks,
        ownerId: m.ownerId,
      });
    }
    for (let i = 0; i < mutatorState.meteors.length; i++) {
      const mt = mutatorState.meteors[i];
      list.push({
        kind: 'meteor',
        x: mt.x,
        y: mt.y,
        radius: mt.radius,
        ticksLeft: mt.ticksLeft,
        totalTicks: mt.totalTicks,
        ownerId: null,
      });
    }
    for (let i = 0; i < tanks.length; i++) {
      const t = tanks[i];
      if (!t.alive || (t.chargeTicksLeft || 0) <= 0) continue;
      const spec = getWeaponSpec(t.weaponId);
      list.push({
        kind: 'beam',
        x: t.x,
        y: t.y,
        radius: spec.beamWidth || 7,
        ticksLeft: t.chargeTicksLeft,
        totalTicks: t.chargeTotalTicks || 10,
        ownerId: t.id,
        angle: t.chargeAngle,
        range: spec.range || 560,
      });
    }
    if (modeState.id === 'battle-royale' && Array.isArray(modeState.supplyDrops)) {
      for (let i = 0; i < modeState.supplyDrops.length; i++) {
        const d = modeState.supplyDrops[i];
        list.push({
          kind: 'supply_drop',
          x: d.x,
          y: d.y,
          radius: d.radius,
          ticksLeft: d.ticksLeft,
          totalTicks: d.totalTicks,
          ownerId: null,
        });
      }
    }
    return list;
  }

  // Initial state hash at tick 0
  let stateHash = hasher.update({
    tick,
    storm,
    tanks,
    projectiles,
    mortars,
    mines,
    decoys,
    beams,
    pickups,
    meteors: mutatorState.meteors,
    conveyorReversed: mutatorState.conveyorReversed,
    modeState,
    arena,
  });

  /**
   * Build an isolated, non-corruptible TankObservation for a single tank.
   * @param {any} tank
   * @param {readonly import('./constants.js').ArenaTelegraph[]} telegraphs
   * @param {{ phase: 'dormant' | 'warning' | 'active', ticksLeft: number }} empState
   * @returns {import('./constants.js').TankObservation}
   */
  function buildObservation(tank, telegraphs, empState) {
    const visibleEnemies = [];
    const visibleAllies = [];
    const radarSq = Number.isFinite(radarRange) ? radarRange * radarRange : Infinity;

    for (let i = 0; i < tanks.length; i++) {
      const other = tanks[i];
      if (!other.alive || other.id === tank.id) continue;
      const dx = other.x - tank.x;
      const dy = other.y - tank.y;
      const distSq = dx * dx + dy * dy;

      // Allies (same teamId) appear in visibleAllies (always visible to teammates for coordination!)
      if (tank.teamId && other.teamId && tank.teamId === other.teamId) {
        visibleAllies.push({
          id: other.id,
          x: other.x,
          y: other.y,
          vx: other.vx,
          vy: other.vy,
          heading: other.heading,
          hp: other.hp,
          maxHp: other.maxHp,
          carryingCore: other.carryingCore,
          distance: Math.sqrt(distSq),
          bearing: Math.atan2(dy, dx),
        });
        continue;
      }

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
        maxHp: other.maxHp,
        shield: other.shield,
        radius: other.radius,
        archetypeId: other.archetypeId,
        weaponId: other.weaponId,
        teamId: other.teamId,
        isBoss: other.isBoss,
        carryingCore: other.carryingCore,
        distance: Math.sqrt(distSq),
        bearing: Math.atan2(dy, dx),
      });
    }

    // Enemy Quantum Decoys appear seamlessly inside visibleEnemies (fooling bots!)
    for (let i = 0; i < decoys.length; i++) {
      const d = decoys[i];
      if (!isHostileTarget(tank.id, tank.teamId, { id: d.ownerId, teamId: d.teamId })) continue;
      const dx = d.x - tank.x;
      const dy = d.y - tank.y;
      const distSq = dx * dx + dy * dy;
      if (distSq > radarSq) continue;
      if (!hasLineOfSight(arena.tiles, arena.cols, arena.rows, arena.tileSize, tank.x, tank.y, d.x, d.y)) {
        continue;
      }
      visibleEnemies.push({
        id: d.decoyId,
        x: d.x,
        y: d.y,
        vx: d.vx,
        vy: d.vy,
        heading: d.heading,
        turretAngle: d.turretAngle,
        hp: d.displayHp,
        maxHp: d.maxHp,
        shield: 0,
        radius: d.radius,
        archetypeId: d.archetypeId,
        weaponId: d.weaponId,
        teamId: d.teamId,
        isBoss: false,
        carryingCore: null,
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
        kind: p.kind,
        x: p.x,
        y: p.y,
        vx: p.vx,
        vy: p.vy,
        ttl: p.ttl,
        bouncesLeft: p.bouncesLeft,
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

    const obsMines = [];
    for (let i = 0; i < mines.length; i++) {
      const mn = mines[i];
      const friendly = !isHostileTarget(tank.id, tank.teamId, { id: mn.ownerId, teamId: mn.teamId });
      if (!friendly) {
        const dx = mn.x - tank.x;
        const dy = mn.y - tank.y;
        if (dx * dx + dy * dy > radarSq) continue;
        if (!hasLineOfSight(arena.tiles, arena.cols, arena.rows, arena.tileSize, tank.x, tank.y, mn.x, mn.y)) {
          continue;
        }
      }
      obsMines.push({
        id: mn.id,
        ownerId: mn.ownerId,
        teamId: mn.teamId,
        x: mn.x,
        y: mn.y,
        triggerRadius: mn.triggerRadius,
        blastRadius: mn.blastRadius,
        armed: mn.armTicksLeft <= 0,
        isFriendly: friendly,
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

    // Append private perceptual events (e.g., Sonar EMP pings piercing fog!)
    const priv = tankPrivateEvents.get(tank.id);
    if (priv && priv.length > 0) {
      for (let i = 0; i < priv.length; i++) {
        recentEvents.push({ ...priv[i] });
      }
    }

    const weaponSpec = getWeaponSpec(tank.weaponId);
    const chargeProgress =
      tank.chargeTotalTicks > 0
        ? Math.max(0, Math.min(1, 1 - tank.chargeTicksLeft / tank.chargeTotalTicks))
        : 0;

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
        hazards: {
          portals: portalIndex.pairs.map((p) => ({
            kind: p.kind,
            ax: p.ax,
            ay: p.ay,
            bx: p.bx,
            by: p.by,
          })),
          empPhase: empState.phase,
          empTicksLeft: empState.ticksLeft,
          conveyorReversed: mutatorState.conveyorReversed,
        },
        telegraphs: telegraphs.map((tg) => ({ ...tg })),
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
        shield: tank.shield,
        maxShield: tank.maxShield,
        ammo: tank.ammo,
        maxAmmo: tank.maxAmmo,
        fireCooldown: tank.fireCooldown,
        radarRange,
        radius: tank.radius,
        maxSpeed: tank.maxSpeed,
        turnRate: tank.turnRate,
        turretRate: tank.turretRate,
        archetypeId: tank.archetypeId,
        weaponId: tank.weaponId,
        weaponSpec,
        chargeProgress,
        specialId: tank.specialId,
        specialCooldown: tank.specialCooldown,
        specialMaxCooldown: tank.specialMaxCooldown,
        empTicks: tank.empTicks,
        hasteTicks: tank.hasteTicks,
        ramTicks: tank.ramTicks,
        teamId: tank.teamId,
        isBoss: tank.isBoss,
        lives: tank.lives,
        carryingCore: tank.carryingCore,
      },
      visibleEnemies,
      visibleAllies,
      visibleProjectiles,
      pickups: obsPickups,
      mines: obsMines,
      recentEvents,
      mode: modeHandler.buildObservation({ modeState, tank, tanks, tankById, storm, tick }),
      activeMutators: [...activeMutators],
    };
  }

  /**
   * Deterministically spawn a pickup inside the current safe storm ring on an empty tile.
   * Uses isolated per-tick '__world__' stream.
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
        const tile = arena.tiles[r * arena.cols + c];
        if (tile !== TILE_EMPTY && (isSolidTile(tile) || tile === TILE_LAVA)) continue;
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
    const worldRng = streamDeriver.derive('__world__', currentTick);
    const chosen = worldRng.pick(candidates);
    const kind = pickPowerupKind(worldRng, { parityClassic: mutatorMods.parityClassic });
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
   * Advance the simulation by exactly one deterministic tick (11-phase pipeline).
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

    const allocProjectileId = () => nextProjectileId++;
    const allocPickupId = () => nextPickupId++;
    const allocEntityId = () => nextEntityId++;

    const onEliminate = (victim, cause, killer) => {
      if (!victim.alive) return;
      victim.alive = false;
      victim.hp = 0;
      victim.shield = 0;
      victim.vx = 0;
      victim.vy = 0;
      victim.chargeTicksLeft = 0;
      victim.chargeTotalTicks = 0;
      victim.ramTicks = 0;
      victim.eliminatedTick = nextTick;
      victim.eliminationCause = cause;
      victim.eliminatedBy = killer ? killer.id : null;

      modeHandler.onEliminate({
        modeState,
        victim,
        killer,
        cause,
        tick: nextTick,
        tickEvents,
      });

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

    const onKill = (killer, victim) => {
      modeHandler.onKill({
        modeState,
        killer,
        victim,
        tick: nextTick,
        tickEvents,
      });
    };

    const applyDamage = (attacker, victim, dmg, cause, meta = {}) =>
      applyTankDamage(
        attacker,
        victim,
        dmg,
        cause,
        meta,
        nextTick,
        tickEvents,
        getAliveCount,
        onEliminate,
        onKill
      );

    // Phase 1: Observe & decide in canonical tank order with isolated per-tank RNG
    const currentTelegraphs = buildTelegraphs();
    const currentEmpState = getEmpFloorState(tick);
    /** @type {Map<string, import('./constants.js').TankAction>} */
    const actions = new Map();

    for (let i = 0; i < tanks.length; i++) {
      const tank = tanks[i];
      if (!tank.alive) continue;
      const obs = buildObservation(tank, currentTelegraphs, currentEmpState);
      const tankRng = streamDeriver.derive(tank.id, tick);
      const { action, faulted } = safeDecide(tank.strategy, obs, tankRng);
      if (faulted) tank.faultCount += 1;
      actions.set(tank.id, action);
      if (collectDebug && action.debug) {
        overlays[tank.id] = action.debug;
      }
    }

    // Phase 2: Special Abilities (canonical order)
    for (let i = 0; i < tanks.length; i++) {
      const tank = tanks[i];
      if (!tank.alive) continue;
      const action = actions.get(tank.id);
      if (action && action.useSpecial) {
        triggerSpecial({
          tank,
          action,
          tanks,
          projectiles,
          mines,
          decoys,
          arena,
          mutatorMods,
          allocEntityId,
          tick: nextTick,
          tickEvents,
          pushTankEvent,
        });
      }
    }

    // Phase 3: Tank kinematics, Nitro-Ram, variable-radius collisions, and Decoys
    for (let i = 0; i < tanks.length; i++) {
      const tank = tanks[i];
      if (!tank.alive) continue;
      const action = actions.get(tank.id);
      if (action) stepTankKinematics(tank, action, arena, DT, nextTick, tickEvents);
    }
    resolveTankToTankCollisions(tanks, arena, {
      tick: nextTick,
      tickEvents,
      mutatorMods,
      applyDamage,
    });
    decoys = stepDecoys(decoys, arena, resolveCircleWallCollision);

    // Phase 4: Rail-beam charges & weapon firing (canonical order, isolated weapon RNG)
    stepWeaponCharges({
      tanks,
      actions,
      decoys,
      mines,
      beams,
      arena,
      mutatorMods,
      allocEntityId,
      tick: nextTick,
      tickEvents,
      applyDamage,
    });
    for (let i = 0; i < tanks.length; i++) {
      const tank = tanks[i];
      if (!tank.alive) continue;
      const action = actions.get(tank.id);
      if (action) {
        tryFireTankWeapon({
          tank,
          action,
          arena,
          tanks,
          decoys,
          mines,
          projectiles,
          mortars,
          mutatorMods,
          streamDeriver,
          allocProjectileId,
          allocEntityId,
          tick: nextTick,
          tickEvents,
          applyDamage,
        });
      }
    }

    // Phase 5: Projectiles, Mortars, Beams & Mines
    beams = stepBeams(beams);
    projectiles = stepProjectiles({
      projectiles,
      tanks,
      tankById,
      decoys,
      mines,
      arena,
      mutatorMods,
      tick: nextTick,
      tickEvents,
      applyDamage,
    });
    mortars = stepMortars({
      mortars,
      tanks,
      tankById,
      decoys,
      mines,
      arena,
      tick: nextTick,
      tickEvents,
      damageBrick: damageBrickTile,
      applyDamage,
    });
    mines = stepMines({
      mines,
      tanks,
      tankById,
      decoys,
      arena,
      tick: nextTick,
      tickEvents,
      damageBrick: damageBrickTile,
      applyDamage,
    });

    // Phase 6: Dynamic Tile Hazards & Paired Warp Portals
    stepTileHazards({
      tanks,
      projectiles,
      decoys,
      arena,
      portalIndex,
      conveyorReversed: mutatorState.conveyorReversed,
      tick: nextTick,
      tickEvents,
      resolveWallCollision: resolveCircleWallCollision,
      applyDamage,
    });

    // Phase 7: Pickups & Buff Countdowns
    pickups = stepPickups(tanks, pickups, nextTick, tickEvents, {
      parityClassic: mutatorMods.parityClassic,
    });
    maybeSpawnPickup(nextTick, tickEvents);

    // Phase 8: Mutator World Events (Orbital Meteors & World Surges)
    stepMutatorEvents({
      mutatorMods,
      mutatorState,
      arena,
      storm,
      tanks,
      decoys,
      mines,
      pickups,
      streamDeriver,
      allocEntityId,
      allocPickupId,
      tick: nextTick,
      tickEvents,
      damageBrick: damageBrickTile,
      applyDamage,
    });

    // Phase 9: Game Mode Step & Standard Storm
    modeHandler.step({
      modeState,
      tanks,
      tankById,
      projectiles,
      pickups,
      storm,
      arena,
      mutatorMods,
      streamDeriver,
      allocProjectileId,
      allocPickupId,
      allocEntityId,
      tick: nextTick,
      tickEvents,
      onEliminate,
    });
    if (modeHandler.meta.useStandardStorm) {
      stepStorm(storm, tanks, nextTick, stormStartTick, tickEvents, onEliminate);
    }

    // Phase 10: Cooldowns & Ammo Regeneration
    for (let i = 0; i < tanks.length; i++) {
      const t = tanks[i];
      if (!t.alive) continue;
      if (t.fireCooldown > 0) t.fireCooldown -= 1;
      if (t.specialCooldown > 0) t.specialCooldown -= 1;

      if (t.ammo < t.maxAmmo) {
        t.ammoRegenCounter += 1;
        const baseRegen = t.ammoRegenTicks || 24;
        const regenPeriod =
          t.overchargeTicks > 0 ? Math.max(3, Math.floor(baseRegen / 1.6)) : baseRegen;
        if (t.ammoRegenCounter >= regenPeriod) {
          t.ammo += 1;
          t.ammoRegenCounter = 0;
        }
      } else {
        t.ammoRegenCounter = 0;
      }
    }

    // Advance tick clock & maintain rolling perceptual event buffers
    tick = nextTick;
    lastOverlays = overlays;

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
    for (const [tid, list] of tankPrivateEvents.entries()) {
      if (list.length > 0 && list[0].tick < cutoff) {
        const filtered = list.filter((e) => e.tick >= cutoff);
        if (filtered.length > 0) tankPrivateEvents.set(tid, filtered);
        else tankPrivateEvents.delete(tid);
      }
    }

    // Phase 11: Update Rolling State Hash & Check Mode Victory
    stateHash = hasher.update({
      tick,
      storm,
      tanks,
      projectiles,
      mortars,
      mines,
      decoys,
      beams,
      pickups,
      meteors: mutatorState.meteors,
      conveyorReversed: mutatorState.conveyorReversed,
      modeState,
      arena,
    });

    const victory = modeHandler.checkVictory({
      modeState,
      tanks,
      tankById,
      tick,
      maxTicks,
    });

    if (victory.finished) {
      finished = true;
      endReason = victory.endReason;
      winnerId = victory.winnerId ?? null;
      winnerTeam = victory.winnerTeam ?? null;

      const endEvent = {
        type: 'match_end',
        tick,
        gameMode,
        reason: endReason,
        winnerId,
        winnerTeam,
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
   * Preserves all Round 1 fields so existing UI never crashes.
   */
  function getSnapshot() {
    const empState = getEmpFloorState(tick);
    const telegraphs = buildTelegraphs();
    return {
      tick,
      finished,
      endReason,
      winnerId,
      winnerTeam,
      stateHash,
      seed,
      mapId: arena.mapId,
      mapName: arena.mapName,
      gameMode,
      activeMutators: [...activeMutators],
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
      hazards: {
        portals: portalIndex.pairs.map((p) => ({ ...p })),
        empPhase: empState.phase,
        empTicksLeft: empState.ticksLeft,
        empProgress: empState.progress,
        conveyorReversed: mutatorState.conveyorReversed,
      },
      storm: { ...storm },
      modeState: modeHandler.buildObservation({
        modeState,
        tank: tanks[0] || { teamId: null, isBoss: false },
        tanks,
        tankById,
        storm,
        tick,
      }),
      tanks: tanks.map((t) => ({
        id: t.id,
        strategyId: t.strategyId,
        name: t.name,
        codename: t.codename,
        archetypeId: t.archetypeId,
        hullShape: t.hullShape,
        color: t.color,
        paradigm: t.paradigm,
        alive: t.alive,
        x: t.x,
        y: t.y,
        vx: t.vx,
        vy: t.vy,
        heading: t.heading,
        turretAngle: t.turretAngle,
        radius: t.radius,
        hp: t.hp,
        maxHp: t.maxHp,
        shield: t.shield,
        maxShield: t.maxShield,
        ammo: t.ammo,
        maxAmmo: t.maxAmmo,
        fireCooldown: t.fireCooldown,
        weaponId: t.weaponId,
        specialId: t.specialId,
        specialCooldown: t.specialCooldown,
        specialMaxCooldown: t.specialMaxCooldown,
        chargeTicksLeft: t.chargeTicksLeft,
        chargeTotalTicks: t.chargeTotalTicks,
        chargeAngle: t.chargeAngle,
        overchargeTicks: t.overchargeTicks,
        hasteTicks: t.hasteTicks,
        empTicks: t.empTicks,
        ramTicks: t.ramTicks,
        spawnShieldTicks: t.spawnShieldTicks,
        teamId: t.teamId,
        isBoss: t.isBoss,
        bossPhase: t.bossPhase,
        lives: t.lives,
        score: t.score,
        captures: t.captures,
        carryingCore: t.carryingCore,
        kills: t.kills,
        deaths: t.deaths,
        shotsFired: t.shotsFired,
        shotsHit: t.shotsHit,
        damageDealt: t.damageDealt,
      })),
      projectiles: projectiles.map((p) => ({ ...p })),
      mortars: mortars.map((m) => ({ ...m })),
      mines: mines.map((mn) => ({ ...mn })),
      decoys: decoys.map((d) => ({ ...d })),
      beams: beams.map((b) => ({ ...b })),
      pickups: pickups.map((pk) => ({ ...pk })),
      telegraphs,
    };
  }

  /**
   * Build the full MatchResult object (meaningful both mid-match and after completion).
   */
  function getResult() {
    const placements = modeHandler.computePlacements({
      modeState,
      tanks,
      tick,
      winnerTeam,
    });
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
      gameMode,
      modeName: modeHandler.meta.name,
      activeMutators: [...activeMutators],
      ticks: tick,
      maxTicks,
      finished,
      endReason,
      winnerId,
      winnerTeam,
      winnerStrategyId: winnerId ? tankById.get(winnerId)?.strategyId ?? null : null,
      stateHash,
      fastestKillTick,
      placements,
      modeSummary: modeHandler.buildObservation({
        modeState,
        tank: tanks[0] || { teamId: null, isBoss: false },
        tanks,
        tankById,
        storm,
        tick,
      }),
      eventLog: [...eventLog],
      config: {
        seed,
        mapId: arena.mapId,
        gameMode,
        mutators: activeMutators.length > 0 ? [...activeMutators] : undefined,
        bossStrategy:
          gameMode === 'boss-raid' && config.bossStrategy ? config.bossStrategy : undefined,
        parityMode: config.parityMode ? true : undefined,
        entrants: resolvedEntrants.map((e) => e.strategyId),
        maxTicks,
        stormStartTick: explicitStormStart ? stormStartTick : undefined,
        fogRadius: config.fogRadius !== undefined ? config.fogRadius : undefined,
        spawnRotation,
        enablePickups,
      },
    };
  }

  function runToCompletion() {
    while (!finished) {
      step();
    }
    return getResult();
  }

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
