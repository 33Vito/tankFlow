/**
 * Data-driven Game Mode Registry for tankFlow: OVERDRIVE.
 * Implements all 5 modes:
 *   - 'ffa'           (Overdrive FFA)
 *   - 'koth'          (King of the Hill)
 *   - 'ctf'           (Capture the Core — 2-team Cyan vs Crimson)
 *   - 'battle-royale' (Battle Royale — 3-phase drifting storm, supply drops, kill siphon)
 *   - 'boss-raid'     (Boss Raid 1v5 — Apex Dreadnought, Phase 2 Enrage Nova, raider lives)
 * Zero DOM dependencies.
 */

import {
  DEFAULT_MAX_TICKS,
  DEFAULT_STORM_START_TICK,
  DT,
  OVERDRIVE_FFA_STORM_START_TICK,
  STORM_DAMAGE_PER_TICK,
  TILE_EMPTY,
  TILE_LAVA,
} from './constants.js';
import { clamp, normalizeAngle } from './action.js';
import { clearPocket, getTile, isSolidTile, tileToWorld } from './maps.js';
import { applyBossModifier } from './archetypes.js';

export const KOTH_RADIUS = 88;
export const KOTH_SHIFT_TICKS = 450;
export const KOTH_TARGET_SCORE = 600;
export const KOTH_RESPAWN_TICKS = 90;

export const CTF_CAPTURES_TO_WIN = 3;
export const CTF_RESPAWN_TICKS = 90;
export const CTF_DROP_RETURN_TICKS = 180;
export const CTF_CORE_PICKUP_RADIUS = 18;
export const CTF_BASE_SCORE_RADIUS = 36;

export const FFA_MAX_TICKS = 2400; // 80 seconds at 30 Hz
export const BR_MAX_TICKS = 2550; // 85 seconds at 30 Hz
export const BR_STORM_START_TICK = 420;
export const BR_SUPPLY_INTERVAL = 270;
export const BR_SUPPLY_TELEGRAPH_TICKS = 45;
export const BR_KILL_SIPHON_HP = 75;

export const BOSS_MAX_TICKS = 1800;
export const BOSS_RAIDER_LIVES = 2;
export const BOSS_RAIDER_RESPAWN_TICKS = 120;
export const BOSS_NOVA_INTERVAL = 72;
export const BOSS_NOVA_BOLTS = 16;
export const BOSS_NOVA_SPEED = 400;
export const BOSS_NOVA_DAMAGE = 72;
export const BOSS_NOVA_TTL = 78;

export const SPAWN_SHIELD_TICKS = 30;

/**
 * Find the nearest walkable non-lava tile to (targetCol, targetRow) in canonical spiral order.
 * @param {any} arena
 * @param {number} targetCol
 * @param {number} targetRow
 */
function findNearestSafeTile(arena, targetCol, targetRow) {
  const c0 = clamp(Math.round(targetCol), 2, arena.cols - 3);
  const r0 = clamp(Math.round(targetRow), 2, arena.rows - 3);

  for (let rad = 0; rad <= Math.max(arena.cols, arena.rows); rad++) {
    for (let dr = -rad; dr <= rad; dr++) {
      for (let dc = -rad; dc <= rad; dc++) {
        if (Math.abs(dc) !== rad && Math.abs(dr) !== rad) continue;
        const c = c0 + dc;
        const r = r0 + dr;
        if (c < 2 || c > arena.cols - 3 || r < 2 || r > arena.rows - 3) continue;
        const tile = getTile(arena.tiles, arena.cols, arena.rows, c, r);
        if (!isSolidTile(tile) && tile !== TILE_LAVA) {
          return { col: c, row: r, ...tileToWorld(c, r, arena.tileSize) };
        }
      }
    }
  }
  return { col: c0, row: r0, ...tileToWorld(c0, r0, arena.tileSize) };
}

/**
 * Pick the spawn point from `candidates` farthest from all currently alive hostile tanks.
 * @param {any} tank
 * @param {any[]} tanks
 * @param {readonly { x: number, y: number, heading?: number }[]} candidates
 * @param {any} arena
 */
function pickSafestRespawn(tank, tanks, candidates, arena) {
  let best = candidates[0] || { x: arena.width / 2, y: arena.height / 2, heading: 0 };
  let bestMinDist = -1;

  for (let i = 0; i < candidates.length; i++) {
    const sp = candidates[i];
    let minEnemyDist = Infinity;
    for (let j = 0; j < tanks.length; j++) {
      const other = tanks[j];
      if (!other.alive || other.id === tank.id) continue;
      if (tank.teamId && other.teamId && tank.teamId === other.teamId) continue;
      const d = Math.hypot(other.x - sp.x, other.y - sp.y);
      if (d < minEnemyDist) minEnemyDist = d;
    }
    if (minEnemyDist > bestMinDist) {
      bestMinDist = minEnemyDist;
      best = sp;
    }
  }
  return best;
}

/**
 * Respawn an eliminated tank cleanly with full HP, full ammo, and 30t spawn-shield.
 */
function respawnTank(tank, sp, arena, tick, tickEvents) {
  tank.alive = true;
  tank.hp = tank.maxHp;
  tank.shield = 0;
  tank.ammo = tank.maxAmmo;
  tank.ammoRegenCounter = 0;
  tank.fireCooldown = 0;
  tank.chargeTicksLeft = 0;
  tank.chargeTotalTicks = 0;
  tank.overchargeTicks = 0;
  tank.hasteTicks = 0;
  tank.empTicks = 0;
  tank.empFloorSlowTicks = 0;
  tank.ramTicks = 0;
  tank.stunTicks = 0;
  tank.portalCooldown = 0;
  tank.knockbackVx = 0;
  tank.knockbackVy = 0;
  tank.vx = 0;
  tank.vy = 0;
  tank.x = sp.x;
  tank.y = sp.y;
  const h =
    sp.heading !== undefined
      ? sp.heading
      : Math.atan2(arena.height / 2 - sp.y, arena.width / 2 - sp.x);
  tank.heading = normalizeAngle(h);
  tank.turretAngle = tank.heading;
  tank.spawnShieldTicks = SPAWN_SHIELD_TICKS;
  tank.respawnTicksLeft = 0;
  tank.eliminatedTick = null;
  tank.eliminationCause = null;
  tank.eliminatedBy = null;
  tank.carryingCore = null;

  tickEvents.push({
    type: 'tank_respawned',
    tick,
    tankId: tank.id,
    x: tank.x,
    y: tank.y,
    livesRemaining: tank.lives,
  });
}

/**
 * Standard FFA placement comparator (alive -> later elim -> HP -> kills -> damage -> id).
 */
function rankTanksFfa(tanks, currentTick) {
  const ranked = [...tanks].sort((a, b) => {
    if (a.alive !== b.alive) return a.alive ? -1 : 1;
    if (!a.alive && !b.alive) {
      if (a.eliminatedTick !== b.eliminatedTick) {
        return (b.eliminatedTick ?? 0) - (a.eliminatedTick ?? 0);
      }
    }
    if (a.hp !== b.hp) return b.hp - a.hp;
    if (a.kills !== b.kills) return b.kills - a.kills;
    if (Math.abs(a.damageDealt - b.damageDealt) > 1e-6) return b.damageDealt - a.damageDealt;
    return a.id < b.id ? -1 : a.id > b.id ? 1 : 0;
  });

  return ranked.map((t, idx) => formatPlacement(t, idx + 1, currentTick));
}

function formatPlacement(t, rank, currentTick) {
  return {
    rank,
    id: t.id,
    strategyId: t.strategyId,
    name: t.name,
    codename: t.codename || t.name,
    archetypeId: t.archetypeId || 'standard',
    weaponId: t.weaponId || 'standard',
    color: t.color,
    teamId: t.teamId ?? null,
    isBoss: Boolean(t.isBoss),
    alive: t.alive,
    hp: Number(t.hp.toFixed(2)),
    maxHp: t.maxHp,
    shield: Number((t.shield || 0).toFixed(2)),
    score: t.score || 0,
    captures: t.captures || 0,
    lives: t.lives ?? (t.alive ? 1 : 0),
    kills: t.kills,
    deaths: t.deaths || (t.alive ? 0 : 1),
    shotsFired: t.shotsFired,
    shotsHit: t.shotsHit,
    accuracy: t.shotsFired > 0 ? Math.min(1, t.shotsHit / t.shotsFired) : 0,
    damageDealt: Number(t.damageDealt.toFixed(2)),
    survivalTicks: t.eliminatedTick !== null ? t.eliminatedTick : currentTick,
    eliminationCause: t.eliminationCause,
    eliminatedBy: t.eliminatedBy,
    faultCount: t.faultCount,
  };
}

/**
 * 1. Overdrive FFA Mode
 */
const ffaMode = {
  meta: Object.freeze({
    id: 'ffa',
    name: 'Overdrive FFA',
    shortLabel: 'FFA',
    description: '2-6 asymmetric algorithmic fighters battle for survival as the late tiebreaker storm closes.',
    defaultMaxTicks: FFA_MAX_TICKS,
    useStandardStorm: true,
    teamBased: false,
  }),

  getDefaultStormStartTick(maxTicks, parityClassic) {
    if (parityClassic) return DEFAULT_STORM_START_TICK;
    return Math.min(OVERDRIVE_FFA_STORM_START_TICK, Math.floor(maxTicks * 0.6));
  },

  initState({ tanks }) {
    const scores = {};
    for (let i = 0; i < tanks.length; i++) {
      scores[tanks[i].id] = 0;
    }
    return { id: 'ffa', scores };
  },

  step({ modeState, tanks }) {
    for (let i = 0; i < tanks.length; i++) {
      modeState.scores[tanks[i].id] = tanks[i].kills;
      tanks[i].score = tanks[i].kills;
    }
  },

  onEliminate() {},
  onKill() {},

  buildObservation({ modeState, storm }) {
    return {
      id: 'ffa',
      phase: storm.active ? 'storm' : 'combat',
      scores: { ...modeState.scores },
    };
  },

  checkVictory({ tanks, tick, maxTicks }) {
    const alive = tanks.filter((t) => t.alive);
    const singleEntrantMode = tanks.length === 1;
    if ((!singleEntrantMode && alive.length <= 1) || (singleEntrantMode && alive.length === 0) || tick >= maxTicks) {
      if (!singleEntrantMode && alive.length === 1) {
        return { finished: true, endReason: 'last_standing', winnerId: alive[0].id, winnerTeam: null };
      }
      if (alive.length === 0) {
        const placements = rankTanksFfa(tanks, tick);
        return { finished: true, endReason: 'mutual_elimination', winnerId: placements[0]?.id ?? null, winnerTeam: null };
      }
      const placements = rankTanksFfa(tanks, tick);
      return { finished: true, endReason: 'time_limit', winnerId: placements[0]?.id ?? null, winnerTeam: null };
    }
    return { finished: false };
  },

  computePlacements({ tanks, tick }) {
    return rankTanksFfa(tanks, tick);
  },
};

/**
 * 2. King of the Hill Mode
 */
const kothMode = {
  meta: Object.freeze({
    id: 'koth',
    name: 'King of the Hill',
    shortLabel: 'KOTH',
    description: 'Control the shifting 88px Hill zone (+1 pt/tick uncontested, 90t respawns). First to 600 pts wins!',
    defaultMaxTicks: DEFAULT_MAX_TICKS,
    useStandardStorm: false,
    teamBased: false,
  }),

  getDefaultStormStartTick() {
    return Infinity;
  },

  initState({ arena, tanks, streamDeriver }) {
    const rng = streamDeriver.derive('__mode__', 0);
    const midC = Math.floor(arena.cols / 2);
    const midR = Math.floor(arena.rows / 2);
    const horizontalAxis = rng.chance(0.5);

    const anchor0 = findNearestSafeTile(arena, midC, midR);
    const anchor1 = horizontalAxis
      ? findNearestSafeTile(arena, 6, midR)
      : findNearestSafeTile(arena, midC, 4);
    const anchor2 = horizontalAxis
      ? findNearestSafeTile(arena, arena.cols - 7, midR)
      : findNearestSafeTile(arena, midC, arena.rows - 5);

    const anchors = [anchor0, anchor1, anchor2];
    const scores = {};
    for (let i = 0; i < tanks.length; i++) {
      scores[tanks[i].id] = 0;
      tanks[i].score = 0;
      tanks[i].lives = Infinity;
    }

    return {
      id: 'koth',
      anchors,
      hillIndex: 0,
      hill: {
        x: anchors[0].x,
        y: anchors[0].y,
        radius: KOTH_RADIUS,
        ownerId: null,
        contested: false,
        nextShiftTick: KOTH_SHIFT_TICKS,
        nextPos: { x: anchors[1].x, y: anchors[1].y },
      },
      scores,
      targetScore: KOTH_TARGET_SCORE,
    };
  },

  step({ modeState, tanks, arena, tick, tickEvents }) {
    // 1. Respawns
    for (let i = 0; i < tanks.length; i++) {
      const t = tanks[i];
      if (!t.alive && t.respawnTicksLeft > 0) {
        t.respawnTicksLeft -= 1;
        if (t.respawnTicksLeft <= 0) {
          const sp = pickSafestRespawn(t, tanks, arena.spawnPoints, arena);
          respawnTank(t, sp, arena, tick, tickEvents);
        }
      }
    }

    // 2. Hill shifts every 450t
    if (tick > 0 && tick % KOTH_SHIFT_TICKS === 0) {
      modeState.hillIndex = (modeState.hillIndex + 1) % modeState.anchors.length;
      const cur = modeState.anchors[modeState.hillIndex];
      const next = modeState.anchors[(modeState.hillIndex + 1) % modeState.anchors.length];
      modeState.hill.x = cur.x;
      modeState.hill.y = cur.y;
      modeState.hill.nextShiftTick = tick + KOTH_SHIFT_TICKS;
      modeState.hill.nextPos = { x: next.x, y: next.y };
      tickEvents.push({
        type: 'hill_shifted',
        tick,
        x: cur.x,
        y: cur.y,
        hillIndex: modeState.hillIndex,
      });
    }

    // 3. Hill control scoring
    const hill = modeState.hill;
    const rSq = hill.radius * hill.radius;
    const holders = [];
    for (let i = 0; i < tanks.length; i++) {
      const t = tanks[i];
      if (!t.alive) continue;
      const dx = t.x - hill.x;
      const dy = t.y - hill.y;
      if (dx * dx + dy * dy <= rSq) {
        holders.push(t);
      }
    }

    if (holders.length === 1) {
      const holder = holders[0];
      hill.ownerId = holder.id;
      hill.contested = false;
      modeState.scores[holder.id] = (modeState.scores[holder.id] || 0) + 1;
      holder.score = modeState.scores[holder.id];
    } else if (holders.length >= 2) {
      hill.ownerId = null;
      hill.contested = true;
    } else {
      hill.ownerId = null;
      hill.contested = false;
    }
  },

  onEliminate({ victim }) {
    victim.respawnTicksLeft = KOTH_RESPAWN_TICKS;
  },

  onKill() {},

  buildObservation({ modeState }) {
    return {
      id: 'koth',
      hill: {
        x: modeState.hill.x,
        y: modeState.hill.y,
        radius: modeState.hill.radius,
        ownerId: modeState.hill.ownerId,
        contested: modeState.hill.contested,
        nextShiftTick: modeState.hill.nextShiftTick,
        nextPos: { ...modeState.hill.nextPos },
      },
      scores: { ...modeState.scores },
      targetScore: modeState.targetScore,
    };
  },

  checkVictory({ modeState, tanks, tick, maxTicks }) {
    for (let i = 0; i < tanks.length; i++) {
      const t = tanks[i];
      if ((modeState.scores[t.id] || 0) >= modeState.targetScore) {
        return {
          finished: true,
          endReason: 'koth_score_limit',
          winnerId: t.id,
          winnerTeam: null,
        };
      }
    }
    if (tick >= maxTicks) {
      const placements = kothMode.computePlacements({ modeState, tanks, tick });
      return {
        finished: true,
        endReason: 'time_limit',
        winnerId: placements[0]?.id ?? null,
        winnerTeam: null,
      };
    }
    return { finished: false };
  },

  computePlacements({ modeState, tanks, tick }) {
    const ranked = [...tanks].sort((a, b) => {
      const sa = modeState.scores[a.id] || 0;
      const sb = modeState.scores[b.id] || 0;
      if (sa !== sb) return sb - sa;
      if (a.kills !== b.kills) return b.kills - a.kills;
      if (Math.abs(a.damageDealt - b.damageDealt) > 1e-6) return b.damageDealt - a.damageDealt;
      if (a.hp !== b.hp) return b.hp - a.hp;
      return a.id < b.id ? -1 : a.id > b.id ? 1 : 0;
    });
    return ranked.map((t, idx) => formatPlacement(t, idx + 1, tick));
  },
};

/**
 * 3. Capture the Core (CTF) Mode — Cyan vs Crimson
 */
const ctfMode = {
  meta: Object.freeze({
    id: 'ctf',
    name: 'Capture the Core',
    shortLabel: 'CTF',
    description: '2-team Cyan vs Crimson (no friendly fire). Steal the enemy Energy Core and return it home — first to 3 captures wins!',
    defaultMaxTicks: DEFAULT_MAX_TICKS,
    useStandardStorm: false,
    teamBased: true,
  }),

  getDefaultStormStartTick() {
    return Infinity;
  },

  initState({ arena, tanks }) {
    const midR = Math.floor(arena.rows / 2);
    const cyanBaseCol = 2;
    const crimsonBaseCol = arena.cols - 3;

    // Clear 3x3 pockets around West & East bases so cores and spawns are guaranteed reachable
    clearPocket(arena.tiles, arena.cols, arena.rows, cyanBaseCol, midR, 1);
    clearPocket(arena.tiles, arena.cols, arena.rows, crimsonBaseCol, midR, 1);
    for (let dr = -1; dr <= 1; dr++) {
      for (let dc = -1; dc <= 1; dc++) {
        arena.brickHp[(midR + dr) * arena.cols + (cyanBaseCol + dc)] = 0;
        arena.brickHp[(midR + dr) * arena.cols + (crimsonBaseCol + dc)] = 0;
      }
    }

    const cyanBase = tileToWorld(cyanBaseCol, midR, arena.tileSize);
    const crimsonBase = tileToWorld(crimsonBaseCol, midR, arena.tileSize);

    const cyanSpawns = [
      { ...tileToWorld(3, Math.max(2, midR - 3), arena.tileSize), heading: 0 },
      { ...tileToWorld(3, Math.min(arena.rows - 3, midR + 3), arena.tileSize), heading: 0 },
      { ...tileToWorld(4, midR, arena.tileSize), heading: 0 },
    ];
    const crimsonSpawns = [
      { ...tileToWorld(arena.cols - 4, Math.max(2, midR - 3), arena.tileSize), heading: Math.PI },
      { ...tileToWorld(arena.cols - 4, Math.min(arena.rows - 3, midR + 3), arena.tileSize), heading: Math.PI },
      { ...tileToWorld(arena.cols - 5, midR, arena.tileSize), heading: Math.PI },
    ];

    for (const sp of [...cyanSpawns, ...crimsonSpawns]) {
      const col = Math.floor(sp.x / arena.tileSize);
      const row = Math.floor(sp.y / arena.tileSize);
      clearPocket(arena.tiles, arena.cols, arena.rows, col, row, 1);
      for (let dr = -1; dr <= 1; dr++) {
        for (let dc = -1; dc <= 1; dc++) {
          const c = col + dc;
          const r = row + dr;
          if (c > 0 && c < arena.cols - 1 && r > 0 && r < arena.rows - 1) {
            arena.brickHp[r * arena.cols + c] = 0;
          }
        }
      }
    }

    // Assign alternating teams by entrant slot index for deterministic fair split
    let cyanIdx = 0;
    let crimsonIdx = 0;
    const bySlot = [...tanks].sort((a, b) => a.slotIndex - b.slotIndex);
    for (let i = 0; i < bySlot.length; i++) {
      const t = bySlot[i];
      const team = i % 2 === 0 ? 'cyan' : 'crimson';
      t.teamId = team;
      t.lives = Infinity;
      t.captures = 0;
      t.carryingCore = null;
      const sp =
        team === 'cyan'
          ? cyanSpawns[cyanIdx++ % cyanSpawns.length]
          : crimsonSpawns[crimsonIdx++ % crimsonSpawns.length];
      t.x = sp.x;
      t.y = sp.y;
      t.heading = sp.heading;
      t.turretAngle = sp.heading;
    }

    return {
      id: 'ctf',
      bases: {
        cyan: { x: cyanBase.x, y: cyanBase.y },
        crimson: { x: crimsonBase.x, y: crimsonBase.y },
      },
      teamSpawns: {
        cyan: cyanSpawns,
        crimson: crimsonSpawns,
      },
      cores: [
        {
          teamId: 'cyan',
          x: cyanBase.x,
          y: cyanBase.y,
          homeX: cyanBase.x,
          homeY: cyanBase.y,
          state: 'home',
          carrierId: null,
          dropTicksLeft: 0,
        },
        {
          teamId: 'crimson',
          x: crimsonBase.x,
          y: crimsonBase.y,
          homeX: crimsonBase.x,
          homeY: crimsonBase.y,
          state: 'home',
          carrierId: null,
          dropTicksLeft: 0,
        },
      ],
      teamScores: { cyan: 0, crimson: 0 },
      capturesToWin: CTF_CAPTURES_TO_WIN,
    };
  },

  step({ modeState, tanks, tankById, arena, tick, tickEvents }) {
    // 1. Respawns on team side
    for (let i = 0; i < tanks.length; i++) {
      const t = tanks[i];
      if (!t.alive && t.respawnTicksLeft > 0) {
        t.respawnTicksLeft -= 1;
        if (t.respawnTicksLeft <= 0) {
          const teamSpawns = modeState.teamSpawns[t.teamId] || arena.spawnPoints;
          const sp = pickSafestRespawn(t, tanks, teamSpawns, arena);
          respawnTank(t, sp, arena, tick, tickEvents);
        }
      }
    }

    // 2. Dropped core auto-return timers & carried core sync
    for (let c = 0; c < modeState.cores.length; c++) {
      const core = modeState.cores[c];
      if (core.state === 'dropped') {
        core.dropTicksLeft -= 1;
        if (core.dropTicksLeft <= 0) {
          core.state = 'home';
          core.x = core.homeX;
          core.y = core.homeY;
          core.carrierId = null;
          core.dropTicksLeft = 0;
          tickEvents.push({
            type: 'core_returned',
            tick,
            teamId: core.teamId,
            byTankId: null,
            x: core.homeX,
            y: core.homeY,
          });
        }
      } else if (core.state === 'carried') {
        const carrier = core.carrierId ? tankById.get(core.carrierId) : null;
        if (carrier && carrier.alive) {
          core.x = carrier.x;
          core.y = carrier.y;
        } else {
          core.state = 'dropped';
          core.carrierId = null;
          core.dropTicksLeft = CTF_DROP_RETURN_TICKS;
        }
      }
    }

    // 3. Touch interactions (steal enemy core, return own dropped core, capture at own base)
    for (let i = 0; i < tanks.length; i++) {
      const t = tanks[i];
      if (!t.alive || !t.teamId) continue;
      const myTeam = t.teamId;
      const enemyTeam = myTeam === 'cyan' ? 'crimson' : 'cyan';
      const myCore = modeState.cores.find((c) => c.teamId === myTeam);
      const enemyCore = modeState.cores.find((c) => c.teamId === enemyTeam);
      const myBase = modeState.bases[myTeam];

      // Return own dropped core on ally touch
      if (myCore && myCore.state === 'dropped') {
        if (Math.hypot(t.x - myCore.x, t.y - myCore.y) <= t.radius + CTF_CORE_PICKUP_RADIUS) {
          myCore.state = 'home';
          myCore.x = myCore.homeX;
          myCore.y = myCore.homeY;
          myCore.carrierId = null;
          myCore.dropTicksLeft = 0;
          tickEvents.push({
            type: 'core_returned',
            tick,
            teamId: myTeam,
            byTankId: t.id,
            x: myCore.homeX,
            y: myCore.homeY,
          });
        }
      }

      // Steal enemy core if home or dropped
      if (enemyCore && (enemyCore.state === 'home' || enemyCore.state === 'dropped') && !t.carryingCore) {
        if (Math.hypot(t.x - enemyCore.x, t.y - enemyCore.y) <= t.radius + CTF_CORE_PICKUP_RADIUS) {
          enemyCore.state = 'carried';
          enemyCore.carrierId = t.id;
          enemyCore.x = t.x;
          enemyCore.y = t.y;
          enemyCore.dropTicksLeft = 0;
          t.carryingCore = enemyTeam;
          tickEvents.push({
            type: 'core_taken',
            tick,
            tankId: t.id,
            teamId: myTeam,
            coreTeam: enemyTeam,
            x: t.x,
            y: t.y,
          });
        }
      }

      // Capture! Carrier reaches own base while own core is safely home
      if (
        t.carryingCore === enemyTeam &&
        enemyCore &&
        enemyCore.carrierId === t.id &&
        myCore &&
        myCore.state === 'home'
      ) {
        if (Math.hypot(t.x - myBase.x, t.y - myBase.y) <= CTF_BASE_SCORE_RADIUS + t.radius * 0.5) {
          modeState.teamScores[myTeam] += 1;
          t.captures = (t.captures || 0) + 1;
          t.score = t.captures;
          t.carryingCore = null;
          enemyCore.state = 'home';
          enemyCore.carrierId = null;
          enemyCore.x = enemyCore.homeX;
          enemyCore.y = enemyCore.homeY;
          enemyCore.dropTicksLeft = 0;
          tickEvents.push({
            type: 'core_captured',
            tick,
            tankId: t.id,
            teamId: myTeam,
            teamScores: { ...modeState.teamScores },
            x: myBase.x,
            y: myBase.y,
          });
        }
      }
    }
  },

  onEliminate({ modeState, victim, tick, tickEvents }) {
    victim.respawnTicksLeft = CTF_RESPAWN_TICKS;
    if (victim.carryingCore) {
      const core = modeState.cores.find((c) => c.carrierId === victim.id);
      if (core) {
        core.state = 'dropped';
        core.carrierId = null;
        core.x = victim.x;
        core.y = victim.y;
        core.dropTicksLeft = CTF_DROP_RETURN_TICKS;
        tickEvents.push({
          type: 'core_dropped',
          tick,
          tankId: victim.id,
          coreTeam: core.teamId,
          x: victim.x,
          y: victim.y,
        });
      }
      victim.carryingCore = null;
    }
  },

  onKill() {},

  buildObservation({ modeState, tank }) {
    const myTeam = tank.teamId || 'cyan';
    const enemyTeam = myTeam === 'cyan' ? 'crimson' : 'cyan';
    return {
      id: 'ctf',
      myTeam,
      enemyTeam,
      myBase: { ...modeState.bases[myTeam] },
      enemyBase: { ...modeState.bases[enemyTeam] },
      cores: modeState.cores.map((c) => ({
        teamId: c.teamId,
        x: c.x,
        y: c.y,
        homeX: c.homeX,
        homeY: c.homeY,
        state: c.state,
        carrierId: c.carrierId,
        dropTicksLeft: c.dropTicksLeft,
      })),
      teamScores: { ...modeState.teamScores },
      capturesToWin: modeState.capturesToWin,
    };
  },

  checkVictory({ modeState, tanks, tick, maxTicks }) {
    const { cyan, crimson } = modeState.teamScores;
    if (cyan >= modeState.capturesToWin || crimson >= modeState.capturesToWin) {
      const winnerTeam = cyan >= modeState.capturesToWin ? 'cyan' : 'crimson';
      const placements = ctfMode.computePlacements({ modeState, tanks, tick, winnerTeam });
      return {
        finished: true,
        endReason: 'ctf_capture_limit',
        winnerId: placements[0]?.id ?? null,
        winnerTeam,
      };
    }

    if (tick >= maxTicks) {
      let winnerTeam = null;
      if (cyan !== crimson) {
        winnerTeam = cyan > crimson ? 'cyan' : 'crimson';
      } else {
        // Tiebreak: carrier progress -> team kills -> team damage
        const teamProgress = (team) => {
          const enemyTeam = team === 'cyan' ? 'crimson' : 'cyan';
          const enemyCore = modeState.cores.find((c) => c.teamId === enemyTeam);
          const myBase = modeState.bases[team];
          const fullDist = Math.hypot(modeState.bases.cyan.x - modeState.bases.crimson.x, 0) || 1;
          if (!enemyCore || enemyCore.state === 'home') return 0;
          const distToHome = Math.hypot(enemyCore.x - myBase.x, enemyCore.y - myBase.y);
          return clamp(1 - distToHome / fullDist, 0, 1);
        };
        const progC = teamProgress('cyan');
        const progR = teamProgress('crimson');
        if (Math.abs(progC - progR) > 0.02) {
          winnerTeam = progC > progR ? 'cyan' : 'crimson';
        } else {
          const killsC = tanks.filter((t) => t.teamId === 'cyan').reduce((s, t) => s + t.kills, 0);
          const killsR = tanks.filter((t) => t.teamId === 'crimson').reduce((s, t) => s + t.kills, 0);
          if (killsC !== killsR) winnerTeam = killsC > killsR ? 'cyan' : 'crimson';
          else {
            const dmgC = tanks.filter((t) => t.teamId === 'cyan').reduce((s, t) => s + t.damageDealt, 0);
            const dmgR = tanks.filter((t) => t.teamId === 'crimson').reduce((s, t) => s + t.damageDealt, 0);
            if (Math.abs(dmgC - dmgR) > 1e-3) winnerTeam = dmgC > dmgR ? 'cyan' : 'crimson';
          }
        }
      }
      const placements = ctfMode.computePlacements({ modeState, tanks, tick, winnerTeam });
      return {
        finished: true,
        endReason: winnerTeam ? 'time_limit' : 'draw',
        winnerId: winnerTeam ? placements[0]?.id ?? null : null,
        winnerTeam,
      };
    }

    return { finished: false };
  },

  computePlacements({ modeState, tanks, tick, winnerTeam }) {
    const winTeam =
      winnerTeam !== undefined
        ? winnerTeam
        : modeState.teamScores.cyan > modeState.teamScores.crimson
          ? 'cyan'
          : modeState.teamScores.crimson > modeState.teamScores.cyan
            ? 'crimson'
            : null;

    const ranked = [...tanks].sort((a, b) => {
      if (winTeam) {
        const aw = a.teamId === winTeam;
        const bw = b.teamId === winTeam;
        if (aw !== bw) return aw ? -1 : 1;
      }
      const ca = a.captures || 0;
      const cb = b.captures || 0;
      if (ca !== cb) return cb - ca;
      if (a.kills !== b.kills) return b.kills - a.kills;
      if (Math.abs(a.damageDealt - b.damageDealt) > 1e-6) return b.damageDealt - a.damageDealt;
      return a.id < b.id ? -1 : a.id > b.id ? 1 : 0;
    });
    return ranked.map((t, idx) => formatPlacement(t, idx + 1, tick));
  },
};

/**
 * 4. Battle Royale Mode
 */
const battleRoyaleMode = {
  meta: Object.freeze({
    id: 'battle-royale',
    name: 'Battle Royale',
    shortLabel: 'BR',
    description: '1 life, starts at 2 ammo, 3-phase off-center collapsing storm to 0px, Supply Drops & +75 HP Kill Siphon!',
    defaultMaxTicks: BR_MAX_TICKS,
    useStandardStorm: false,
    teamBased: false,
  }),

  getDefaultStormStartTick() {
    return BR_STORM_START_TICK;
  },

  initState({ arena, tanks, storm, streamDeriver }) {
    // Every tank starts with 2 ammo in Battle Royale
    for (let i = 0; i < tanks.length; i++) {
      tanks[i].ammo = Math.min(2, tanks[i].maxAmmo);
      tanks[i].lives = 1;
    }

    const rng = streamDeriver.derive('__mode__', 0);
    const centerX = arena.width / 2;
    const centerY = arena.height / 2;
    const offX = rng.range(-210, 210);
    const offY = rng.range(-120, 120);
    const finalTile = findNearestSafeTile(
      arena,
      (centerX + offX) / arena.tileSize,
      (centerY + offY) / arena.tileSize
    );

    const initialR = storm.radius;
    const phases = [
      {
        phase: 1,
        startTick: 420,
        endTick: 1020,
        fromX: centerX,
        fromY: centerY,
        fromR: initialR,
        toX: centerX + (finalTile.x - centerX) * 0.45,
        toY: centerY + (finalTile.y - centerY) * 0.45,
        toR: 300,
      },
      {
        phase: 2,
        startTick: 1020,
        endTick: 1620,
        fromX: centerX + (finalTile.x - centerX) * 0.45,
        fromY: centerY + (finalTile.y - centerY) * 0.45,
        fromR: 300,
        toX: centerX + (finalTile.x - centerX) * 0.85,
        toY: centerY + (finalTile.y - centerY) * 0.85,
        toR: 145,
      },
      {
        phase: 3,
        startTick: 1620,
        endTick: 2220,
        fromX: centerX + (finalTile.x - centerX) * 0.85,
        fromY: centerY + (finalTile.y - centerY) * 0.85,
        fromR: 145,
        toX: finalTile.x,
        toY: finalTile.y,
        toR: 0,
      },
    ];

    return {
      id: 'battle-royale',
      stormPhase: 0,
      finalCenter: { x: finalTile.x, y: finalTile.y },
      phases,
      supplyDrops: [],
    };
  },

  step({
    modeState,
    tanks,
    pickups,
    storm,
    arena,
    streamDeriver,
    allocEntityId,
    allocPickupId,
    tick,
    tickEvents,
    onEliminate,
  }) {
    // 1. Multi-phase drifting storm
    const phases = modeState.phases;
    if (tick === BR_STORM_START_TICK && !storm.active) {
      storm.active = true;
      tickEvents.push({ type: 'storm_shrink_start', tick, radius: storm.radius });
    }

    let activePhase = null;
    for (let i = 0; i < phases.length; i++) {
      if (tick >= phases[i].startTick && tick <= phases[i].endTick) {
        activePhase = phases[i];
        break;
      }
    }

    if (activePhase) {
      modeState.stormPhase = activePhase.phase;
      const span = Math.max(1, activePhase.endTick - activePhase.startTick);
      const t = clamp((tick - activePhase.startTick) / span, 0, 1);
      storm.x = activePhase.fromX + (activePhase.toX - activePhase.fromX) * t;
      storm.y = activePhase.fromY + (activePhase.toY - activePhase.fromY) * t;
      storm.radius = activePhase.fromR + (activePhase.toR - activePhase.fromR) * t;
      storm.shrinkRate = (activePhase.fromR - activePhase.toR) / (span * DT);
    } else if (tick > phases[phases.length - 1].endTick) {
      modeState.stormPhase = 3;
      storm.x = modeState.finalCenter.x;
      storm.y = modeState.finalCenter.y;
      storm.radius = 0;
      storm.shrinkRate = 0;
    }

    // Apply storm damage outside safe circle
    const rSq = storm.radius * storm.radius;
    for (let i = 0; i < tanks.length; i++) {
      const tk = tanks[i];
      if (!tk.alive) continue;
      const dx = tk.x - storm.x;
      const dy = tk.y - storm.y;
      if (storm.radius <= 0 || dx * dx + dy * dy > rSq) {
        tk.hp = Math.max(0, tk.hp - STORM_DAMAGE_PER_TICK);
        if (tk.hp <= 0) {
          onEliminate(tk, 'storm', null);
        }
      }
    }

    // 2. Supply Drop Crate telegraphs & landing (every 240t)
    const remainingDrops = [];
    for (let i = 0; i < modeState.supplyDrops.length; i++) {
      const drop = modeState.supplyDrops[i];
      drop.ticksLeft -= 1;
      if (drop.ticksLeft > 0) {
        remainingDrops.push(drop);
        continue;
      }
      // Drop lands: spawn shield + mega-ammo pickups!
      const p1 = { id: allocPickupId(), kind: 'shield', x: drop.x - 16, y: drop.y };
      const p2 = { id: allocPickupId(), kind: 'mega-ammo', x: drop.x + 16, y: drop.y };
      pickups.push(p1, p2);
      tickEvents.push({
        type: 'supply_drop_landed',
        tick,
        dropId: drop.id,
        x: drop.x,
        y: drop.y,
      });
      tickEvents.push({ type: 'pickup_spawned', tick, ...p1 });
      tickEvents.push({ type: 'pickup_spawned', tick, ...p2 });
    }
    modeState.supplyDrops = remainingDrops;

    if (tick > 0 && tick % BR_SUPPLY_INTERVAL === 0 && storm.radius > 60) {
      const rng = streamDeriver.derive('__mode__', tick);
      const ang = rng.range(0, Math.PI * 2);
      const dist = rng.range(0, Math.max(20, storm.radius * 0.55));
      const target = findNearestSafeTile(
        arena,
        (storm.x + Math.cos(ang) * dist) / arena.tileSize,
        (storm.y + Math.sin(ang) * dist) / arena.tileSize
      );
      const drop = {
        id: allocEntityId(),
        x: target.x,
        y: target.y,
        radius: 32,
        ticksLeft: BR_SUPPLY_TELEGRAPH_TICKS,
        totalTicks: BR_SUPPLY_TELEGRAPH_TICKS,
      };
      modeState.supplyDrops.push(drop);
      tickEvents.push({
        type: 'supply_drop_incoming',
        tick,
        dropId: drop.id,
        x: drop.x,
        y: drop.y,
      });
    }
  },

  onEliminate() {},

  onKill({ killer, tick, tickEvents }) {
    if (!killer || !killer.alive) return;
    const beforeHp = killer.hp;
    killer.hp = Math.min(killer.maxHp, killer.hp + BR_KILL_SIPHON_HP);
    killer.ammo = killer.maxAmmo;
    killer.ammoRegenCounter = 0;
    tickEvents.push({
      type: 'kill_siphon',
      tick,
      tankId: killer.id,
      healed: killer.hp - beforeHp,
      ammo: killer.ammo,
    });
  },

  buildObservation({ modeState, tick }) {
    const phases = modeState.phases;
    let nextPhase = phases[phases.length - 1];
    let nextShrinkTick = phases[phases.length - 1].endTick;
    for (let i = 0; i < phases.length; i++) {
      if (tick < phases[i].startTick) {
        nextPhase = phases[i];
        nextShrinkTick = phases[i].startTick;
        break;
      }
      if (tick <= phases[i].endTick) {
        nextPhase = phases[i];
        nextShrinkTick = phases[i].endTick;
        break;
      }
    }
    return {
      id: 'battle-royale',
      stormPhase: modeState.stormPhase,
      nextCenter: { x: nextPhase.toX, y: nextPhase.toY },
      nextRadius: nextPhase.toR,
      nextShrinkTick,
      supplyDrops: modeState.supplyDrops.map((d) => ({
        id: d.id,
        x: d.x,
        y: d.y,
        ticksLeft: d.ticksLeft,
      })),
    };
  },

  checkVictory({ tanks, tick, maxTicks }) {
    return ffaMode.checkVictory({ tanks, tick, maxTicks });
  },

  computePlacements({ tanks, tick }) {
    return rankTanksFfa(tanks, tick);
  },
};

/**
 * 5. Boss Raid (1v5) Mode
 */
const bossRaidMode = {
  meta: Object.freeze({
    id: 'boss-raid',
    name: 'Boss Raid',
    shortLabel: 'BOSS',
    description: '1v5 Apex Overlord Boss (r=28, 375xN HP, 26% armor, Phase 2 Bullet-Hell Nova) vs 5 Raiders with 2 lives each!',
    defaultMaxTicks: BOSS_MAX_TICKS,
    useStandardStorm: false,
    teamBased: true,
  }),

  getDefaultStormStartTick() {
    return Infinity;
  },

  initState({ arena, tanks, config, streamDeriver, mutatorMods }) {
    // Select Boss entrant deterministically (or via explicit bossStrategy)
    const bySlot = [...tanks].sort((a, b) => a.slotIndex - b.slotIndex);
    let bossTank = null;
    if (config.bossStrategy) {
      const target = String(config.bossStrategy).trim().toLowerCase();
      bossTank =
        bySlot.find(
          (t) => t.strategyId.toLowerCase() === target || t.id.toLowerCase() === target
        ) || null;
    }
    if (!bossTank) {
      const rng = streamDeriver.derive('__mode__', 0);
      bossTank = rng.pick(bySlot);
    }

    const raiderCount = Math.max(1, tanks.length - 1);

    // Clear generous 3x3 center chamber for the giant r=28 Boss Dreadnought
    const midC = Math.floor(arena.cols / 2);
    const midR = Math.floor(arena.rows / 2);
    clearPocket(arena.tiles, arena.cols, arena.rows, midC, midR, 2);
    for (let dr = -2; dr <= 2; dr++) {
      for (let dc = -2; dc <= 2; dc++) {
        const c = midC + dc;
        const r = midR + dr;
        if (c > 0 && c < arena.cols - 1 && r > 0 && r < arena.rows - 1) {
          arena.brickHp[r * arena.cols + c] = 0;
        }
      }
    }

    const bossSpec = applyBossModifier(bossTank.baseArchetype, raiderCount);
    bossTank.teamId = 'boss';
    bossTank.isBoss = true;
    bossTank.bossPhase = 1;
    bossTank.lives = 1;
    bossTank.archetypeId = bossSpec.id;
    bossTank.codename = bossSpec.codename;
    bossTank.hullShape = bossSpec.hullShape;
    bossTank.radius = bossSpec.radius;
    bossTank.maxHp = Math.max(60, Math.round(bossSpec.maxHp * (mutatorMods?.hpScale ?? 1)));
    bossTank.hp = bossTank.maxHp;
    bossTank.maxSpeed = bossSpec.maxSpeed * (mutatorMods?.speedScale ?? 1);
    bossTank.turnRate = bossSpec.turnRate * (mutatorMods?.turnScale ?? 1);
    bossTank.turretRate = bossSpec.turretRate * (mutatorMods?.turretScale ?? 1);
    bossTank.maxAmmo = bossSpec.maxAmmo;
    bossTank.ammo = bossSpec.maxAmmo;
    bossTank.weaponFireCooldown = Math.max(
      2,
      Math.round(bossSpec.fireCooldown * (mutatorMods?.cooldownScale ?? 1))
    );
    bossTank.ammoRegenTicks = Math.max(
      3,
      Math.round(bossSpec.ammoRegenTicks / (mutatorMods?.ammoRegenScale ?? 1))
    );
    bossTank.armorReduction = bossSpec.armorReduction;
    bossTank.weaponDamageScale = bossSpec.weaponDamageScale;
    const bossPos = tileToWorld(midC, midR, arena.tileSize);
    bossTank.x = bossPos.x;
    bossTank.y = bossPos.y;
    bossTank.heading = 0;
    bossTank.turretAngle = 0;

    // Raiders spawn around outer spawn ring with 2 lives each & shared 'raiders' team
    let spIdx = 0;
    for (let i = 0; i < bySlot.length; i++) {
      const t = bySlot[i];
      if (t.id === bossTank.id) continue;
      t.teamId = 'raiders';
      t.isBoss = false;
      t.lives = BOSS_RAIDER_LIVES;
      const sp = arena.spawnPoints[spIdx++ % arena.spawnPoints.length];
      t.x = sp.x;
      t.y = sp.y;
      t.heading = normalizeAngle(Math.atan2(bossPos.y - sp.y, bossPos.x - sp.x));
      t.turretAngle = t.heading;
    }

    return {
      id: 'boss-raid',
      bossId: bossTank.id,
      bossPhase: 1,
      novaCooldown: BOSS_NOVA_INTERVAL,
      novaCount: 0,
    };
  },

  step({ modeState, tanks, tankById, projectiles, arena, mutatorMods, allocProjectileId, tick, tickEvents }) {
    const boss = tankById.get(modeState.bossId);

    // 1. Raider respawns (while lives > 0)
    for (let i = 0; i < tanks.length; i++) {
      const t = tanks[i];
      if (t.isBoss) continue;
      if (!t.alive && t.lives > 0 && t.respawnTicksLeft > 0) {
        t.respawnTicksLeft -= 1;
        if (t.respawnTicksLeft <= 0) {
          const sp = pickSafestRespawn(t, tanks, arena.spawnPoints, arena);
          respawnTank(t, sp, arena, tick, tickEvents);
        }
      }
    }

    // 2. Boss Phase 2 ENRAGE (<50% HP) & Radial Bullet-Hell Nova
    if (boss && boss.alive) {
      if (modeState.bossPhase === 1 && boss.hp < boss.maxHp * 0.5) {
        modeState.bossPhase = 2;
        boss.bossPhase = 2;
        modeState.novaCooldown = 25; // trigger first enrage nova quickly!
        tickEvents.push({
          type: 'boss_enrage',
          tick,
          bossId: boss.id,
          hp: boss.hp,
          maxHp: boss.maxHp,
        });
      }

      if (modeState.bossPhase === 2) {
        if (modeState.novaCooldown > 0) {
          modeState.novaCooldown -= 1;
        }
        if (modeState.novaCooldown <= 0) {
          const phaseOffset = (modeState.novaCount % 2) * (Math.PI / BOSS_NOVA_BOLTS);
          const speed = BOSS_NOVA_SPEED * (mutatorMods?.projSpeedScale ?? 1);
          const dmg = BOSS_NOVA_DAMAGE * (mutatorMods?.damageScale ?? 1);
          const ttl = Math.round(BOSS_NOVA_TTL * (mutatorMods?.projTtlScale ?? 1));
          for (let k = 0; k < BOSS_NOVA_BOLTS; k++) {
            const ang = normalizeAngle(phaseOffset + (k * Math.PI * 2) / BOSS_NOVA_BOLTS);
            const cos = Math.cos(ang);
            const sin = Math.sin(ang);
            projectiles.push({
              id: allocProjectileId(),
              ownerId: boss.id,
              teamId: boss.teamId,
              kind: 'nova',
              x: boss.x + cos * (boss.radius + 6),
              y: boss.y + sin * (boss.radius + 6),
              vx: cos * speed,
              vy: sin * speed,
              angle: ang,
              radius: 4.5,
              ttl,
              age: 0,
              damage: dmg,
              bounceDamageBonus: 0,
              bouncesLeft: mutatorMods?.extraBounces ?? 0,
              bounceCount: 0,
              brickMultiplier: 1.0,
              portalCooldown: 0,
              isJackpot: false,
              deflected: false,
              empowered: false,
            });
          }
          modeState.novaCount += 1;
          modeState.novaCooldown = BOSS_NOVA_INTERVAL;
          tickEvents.push({
            type: 'boss_nova',
            tick,
            bossId: boss.id,
            x: boss.x,
            y: boss.y,
            bolts: BOSS_NOVA_BOLTS,
          });
        }
      }
    }
  },

  onEliminate({ victim }) {
    if (victim.isBoss) {
      victim.lives = 0;
      return;
    }
    victim.lives = Math.max(0, (victim.lives || 1) - 1);
    if (victim.lives > 0) {
      victim.respawnTicksLeft = BOSS_RAIDER_RESPAWN_TICKS;
    }
  },

  onKill() {},

  buildObservation({ modeState, tank, tanks, tankById }) {
    const boss = tankById.get(modeState.bossId);
    let raiderLivesRemaining = 0;
    for (let i = 0; i < tanks.length; i++) {
      if (!tanks[i].isBoss) {
        raiderLivesRemaining += tanks[i].lives || 0;
      }
    }
    return {
      id: 'boss-raid',
      role: tank.isBoss ? 'boss' : 'raider',
      bossId: modeState.bossId,
      bossHp: boss ? boss.hp : 0,
      bossMaxHp: boss ? boss.maxHp : 1,
      bossPhase: modeState.bossPhase,
      raiderLivesRemaining,
      novaCooldown: modeState.novaCooldown,
    };
  },

  checkVictory({ modeState, tanks, tankById, tick, maxTicks }) {
    const boss = tankById.get(modeState.bossId);
    if (!boss || !boss.alive) {
      const placements = bossRaidMode.computePlacements({ modeState, tanks, tick, winnerTeam: 'raiders' });
      return {
        finished: true,
        endReason: 'boss_defeated',
        winnerId: placements[0]?.id ?? null,
        winnerTeam: 'raiders',
      };
    }

    const anyRaiderLeft = tanks.some((t) => !t.isBoss && (t.alive || (t.lives || 0) > 0));
    if (!anyRaiderLeft) {
      return {
        finished: true,
        endReason: 'raiders_wiped',
        winnerId: boss.id,
        winnerTeam: 'boss',
      };
    }

    if (tick >= maxTicks) {
      return {
        finished: true,
        endReason: 'boss_survived',
        winnerId: boss.id,
        winnerTeam: 'boss',
      };
    }

    return { finished: false };
  },

  computePlacements({ tanks, tick, winnerTeam }) {
    const boss = tanks.find((t) => t.isBoss);
    const winTeam = winnerTeam || (boss && !boss.alive ? 'raiders' : 'boss');

    const ranked = [...tanks].sort((a, b) => {
      const aw = a.teamId === winTeam;
      const bw = b.teamId === winTeam;
      if (aw !== bw) return aw ? -1 : 1;
      if (Math.abs(a.damageDealt - b.damageDealt) > 1e-6) return b.damageDealt - a.damageDealt;
      if (a.kills !== b.kills) return b.kills - a.kills;
      if (a.alive !== b.alive) return a.alive ? -1 : 1;
      return a.id < b.id ? -1 : a.id > b.id ? 1 : 0;
    });
    return ranked.map((t, idx) => formatPlacement(t, idx + 1, tick));
  },
};

/** @type {Readonly<Record<string, typeof ffaMode>>} */
export const MODE_REGISTRY = Object.freeze({
  ffa: ffaMode,
  koth: kothMode,
  ctf: ctfMode,
  'battle-royale': battleRoyaleMode,
  'boss-raid': bossRaidMode,
});

export const MODE_IDS = Object.freeze(Object.keys(MODE_REGISTRY));

/**
 * Look up a mode handler by ID (falls back cleanly to 'ffa').
 * @param {string | undefined} modeId
 */
export function getGameMode(modeId) {
  const key = String(modeId || 'ffa').trim().toLowerCase();
  return MODE_REGISTRY[key] || MODE_REGISTRY.ffa;
}

/**
 * List metadata of all 5 game modes.
 */
export function listGameModes() {
  return MODE_IDS.map((id) => MODE_REGISTRY[id].meta);
}
