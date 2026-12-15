/**
 * Headless deterministic tournament runner:
 * - Multi-seed FFA circuit with spawn-slot rotation across maps
 * - 1v1 round-robin duel matrix with mirrored spawn fairness
 * - Zero-sum Elo ratings, accuracy/K/D/survival telemetry, upset & highlight finder
 */

import { TICK_RATE } from '../core/constants.js';
import { runMatch } from '../core/engine.js';
import { MAP_IDS } from '../core/maps.js';
import { hashString32 } from '../core/prng.js';
import { BUILTIN_STRATEGY_IDS, getStrategy } from '../strategies/index.js';
import {
  createRatingTable,
  DEFAULT_INITIAL_ELO,
  DEFAULT_K_FACTOR,
  sumRatings,
  updateEloFfa,
  updateEloPair,
} from './elo.js';

/**
 * Compute a compact 16-char hex digest combining all match state hashes in order.
 * @param {readonly { stateHash: string }[]} matches
 * @returns {string}
 */
function computeTournamentHash(matches) {
  let h1 = 0x811c9dc5;
  let h2 = 0x9e3779b9;
  for (let i = 0; i < matches.length; i++) {
    const seg = hashString32(matches[i].stateHash);
    h1 ^= seg;
    h1 = Math.imul(h1, 0x01000193) >>> 0;
    h2 ^= seg ^ (i * 0x27d4eb2d);
    h2 = Math.imul(h2, 0x85ebca6b) >>> 0;
  }
  return (h1 >>> 0).toString(16).padStart(8, '0') + (h2 >>> 0).toString(16).padStart(8, '0');
}

/**
 * Initialize per-strategy stats accumulator.
 * @param {readonly string[]} entrants
 */
function createStatsAccumulator(entrants) {
  /** @type {Map<string, any>} */
  const stats = new Map();
  for (let i = 0; i < entrants.length; i++) {
    const id = entrants[i];
    const meta = getStrategy(id)?.manifest;
    stats.set(id, {
      id,
      name: meta?.name || id,
      paradigm: meta?.paradigm || 'Custom',
      color: meta?.color || '#94a3b8',
      matches: 0,
      wins: 0,
      draws: 0,
      losses: 0,
      totalRank: 0,
      kills: 0,
      deaths: 0,
      shotsFired: 0,
      shotsHit: 0,
      damageDealt: 0,
      totalSurvivalTicks: 0,
    });
  }
  return stats;
}

/**
 * Convert accumulated stats + ratings into a sorted leaderboard array.
 * @param {Map<string, any>} statsMap
 * @param {Map<string, number>} ratings
 */
function buildLeaderboard(statsMap, ratings) {
  const rows = [];
  for (const [id, s] of statsMap.entries()) {
    const elo = ratings.get(id) ?? DEFAULT_INITIAL_ELO;
    const matches = s.matches;
    rows.push({
      id: s.id,
      name: s.name,
      paradigm: s.paradigm,
      color: s.color,
      elo: Number(elo.toFixed(2)),
      rawElo: elo,
      matches,
      wins: s.wins,
      draws: s.draws,
      losses: s.losses,
      winRate: matches > 0 ? s.wins / matches : 0,
      avgRank: matches > 0 ? Number((s.totalRank / matches).toFixed(2)) : 0,
      kills: s.kills,
      deaths: s.deaths,
      kd: s.deaths > 0 ? Number((s.kills / s.deaths).toFixed(2)) : s.kills,
      shotsFired: s.shotsFired,
      shotsHit: s.shotsHit,
      accuracy: s.shotsFired > 0 ? s.shotsHit / s.shotsFired : 0,
      damageDealt: Number(s.damageDealt.toFixed(1)),
      avgSurvivalTicks: matches > 0 ? Math.round(s.totalSurvivalTicks / matches) : 0,
      avgSurvivalSec: matches > 0 ? Number((s.totalSurvivalTicks / matches / TICK_RATE).toFixed(1)) : 0,
    });
  }

  rows.sort((a, b) => {
    if (Math.abs(b.rawElo - a.rawElo) > 1e-6) return b.rawElo - a.rawElo;
    if (b.wins !== a.wins) return b.wins - a.wins;
    if (a.avgRank !== b.avgRank) return a.avgRank - b.avgRank;
    return a.id < b.id ? -1 : a.id > b.id ? 1 : 0;
  });

  return rows.map((row, idx) => ({ position: idx + 1, ...row }));
}

/**
 * Run a multi-seed Free-For-All (FFA) tournament circuit.
 * Rotates spawn slots across matches to eliminate spawn-corner bias.
 *
 * @param {{
 *   entrants?: readonly string[],
 *   seeds?: number | readonly (string | number)[],
 *   seedPrefix?: string,
 *   maps?: readonly string[],
 *   gameMode?: string,
 *   mutators?: readonly string[] | string,
 *   bossStrategy?: string | null,
 *   parityMode?: boolean,
 *   maxTicks?: number,
 *   stormStartTick?: number,
 *   fogRadius?: number,
 *   enablePickups?: boolean,
 *   initialElo?: number,
 *   kFactor?: number,
 *   onProgress?: (info: { completed: number, total: number, lastMatch: any }) => void,
 * }} [options]
 */
export function runFfaTournament(options = {}) {
  const entrants = Array.from(options.entrants || BUILTIN_STRATEGY_IDS);
  if (entrants.length < 2) {
    throw new Error('FFA tournament requires at least 2 entrants');
  }

  const maps = options.maps && options.maps.length > 0 ? Array.from(options.maps) : Array.from(MAP_IDS);
  const seedPrefix = options.seedPrefix ?? 'ffa';
  const seedList = Array.isArray(options.seeds)
    ? options.seeds.map(String)
    : Array.from({ length: Math.max(1, Math.trunc(options.seeds ?? 8)) }, (_, i) => `${seedPrefix}-${i + 1}`);

  const initialElo = options.initialElo ?? DEFAULT_INITIAL_ELO;
  const kFactor = options.kFactor ?? DEFAULT_K_FACTOR;

  const ratings = createRatingTable(entrants, initialElo);
  const stats = createStatsAccumulator(entrants);
  const matches = [];

  let biggestUpset = null;
  let fastestKillMatch = null;

  for (let m = 0; m < seedList.length; m++) {
    const seed = seedList[m];
    const mapId = maps[m % maps.length];
    const spawnRotation = m % entrants.length;

    const matchConfig = {
      seed,
      mapId,
      gameMode: options.gameMode,
      mutators: options.mutators,
      bossStrategy: options.bossStrategy,
      parityMode: options.parityMode,
      entrants,
      spawnRotation,
      maxTicks: options.maxTicks,
      stormStartTick: options.stormStartTick,
      fogRadius: options.fogRadius,
      enablePickups: options.enablePickups,
      collectDebug: false,
    };

    const result = runMatch(matchConfig);
    const { upsetScore } = updateEloFfa(ratings, result.placements, kFactor);

    for (let i = 0; i < result.placements.length; i++) {
      const p = result.placements[i];
      const s = stats.get(p.strategyId);
      if (!s) continue;
      s.matches += 1;
      if (p.rank === 1) s.wins += 1;
      else s.losses += 1;
      s.totalRank += p.rank;
      s.kills += p.kills;
      if (!p.alive) s.deaths += 1;
      s.shotsFired += p.shotsFired;
      s.shotsHit += p.shotsHit;
      s.damageDealt += p.damageDealt;
      s.totalSurvivalTicks += p.survivalTicks;
    }

    const record = {
      index: m,
      seed,
      mapId,
      mapName: result.mapName,
      spawnRotation,
      winnerId: result.winnerStrategyId,
      ticks: result.ticks,
      endReason: result.endReason,
      stateHash: result.stateHash,
      upsetScore,
      fastestKillTick: result.fastestKillTick,
      placements: result.placements.map((p) => ({
        rank: p.rank,
        strategyId: p.strategyId,
        kills: p.kills,
        hp: p.hp,
        alive: p.alive,
      })),
      matchConfig: result.config,
    };

    matches.push(record);

    if (!biggestUpset || record.upsetScore > biggestUpset.upsetScore) {
      biggestUpset = record;
    }
    if (
      record.fastestKillTick !== null &&
      (!fastestKillMatch || record.fastestKillTick < fastestKillMatch.fastestKillTick)
    ) {
      fastestKillMatch = record;
    }

    if (typeof options.onProgress === 'function') {
      options.onProgress({ completed: m + 1, total: seedList.length, lastMatch: record });
    }
  }

  const leaderboard = buildLeaderboard(stats, ratings);
  const eloSum = sumRatings(ratings);
  const expectedEloSum = entrants.length * initialElo;

  return {
    format: 'ffa',
    gameMode: options.gameMode || 'ffa',
    mutators: options.mutators || [],
    entrants,
    maps,
    totalMatches: matches.length,
    initialElo,
    eloSum,
    expectedEloSum,
    leaderboard,
    matches,
    biggestUpset,
    fastestKillMatch,
    summaryHash: computeTournamentHash(matches),
  };
}

/**
 * Run a 1v1 Round-Robin duel tournament with mirrored spawn corners and pairwise matchup matrix.
 *
 * @param {{
 *   entrants?: readonly string[],
 *   seedsPerPair?: number,
 *   mirrorSpawns?: boolean,
 *   seedPrefix?: string,
 *   maps?: readonly string[],
 *   gameMode?: string,
 *   mutators?: readonly string[] | string,
 *   bossStrategy?: string | null,
 *   parityMode?: boolean,
 *   maxTicks?: number,
 *   stormStartTick?: number,
 *   fogRadius?: number,
 *   enablePickups?: boolean,
 *   initialElo?: number,
 *   kFactor?: number,
 *   onProgress?: (info: { completed: number, total: number, lastMatch: any }) => void,
 * }} [options]
 */
export function runRoundRobinTournament(options = {}) {
  const entrants = Array.from(options.entrants || BUILTIN_STRATEGY_IDS);
  if (entrants.length < 2) {
    throw new Error('Round-robin tournament requires at least 2 entrants');
  }

  const maps = options.maps && options.maps.length > 0 ? Array.from(options.maps) : Array.from(MAP_IDS);
  const seedsPerPair = Math.max(1, Math.trunc(options.seedsPerPair ?? 1));
  const mirrorSpawns = options.mirrorSpawns !== false;
  const seedPrefix = options.seedPrefix ?? 'duel';
  const initialElo = options.initialElo ?? DEFAULT_INITIAL_ELO;
  const kFactor = options.kFactor ?? DEFAULT_K_FACTOR;

  const ratings = createRatingTable(entrants, initialElo);
  const stats = createStatsAccumulator(entrants);

  /** @type {Record<string, Record<string, { wins: number, losses: number, draws: number, total: number, winRate: number }>>} */
  const matrix = {};
  for (let i = 0; i < entrants.length; i++) {
    matrix[entrants[i]] = {};
    for (let j = 0; j < entrants.length; j++) {
      matrix[entrants[i]][entrants[j]] = { wins: 0, losses: 0, draws: 0, total: 0, winRate: 0 };
    }
  }

  // Build schedule of all pairwise duels
  const schedule = [];
  let pairCounter = 0;
  for (let i = 0; i < entrants.length; i++) {
    for (let j = i + 1; j < entrants.length; j++) {
      const a = entrants[i];
      const b = entrants[j];
      for (let s = 0; s < seedsPerPair; s++) {
        const seed = `${seedPrefix}-${pairCounter + 1}-${s + 1}`;
        const mapId = maps[(pairCounter + s) % maps.length];
        schedule.push({ a, b, seed, mapId, spawnOrder: [a, b], mirrored: false });
        if (mirrorSpawns) {
          schedule.push({ a, b, seed, mapId, spawnOrder: [b, a], mirrored: true });
        }
      }
      pairCounter++;
    }
  }

  const matches = [];
  let biggestUpset = null;
  let fastestKillMatch = null;

  for (let idx = 0; idx < schedule.length; idx++) {
    const item = schedule[idx];
    const result = runMatch({
      seed: item.seed,
      mapId: item.mapId,
      gameMode: options.gameMode,
      mutators: options.mutators,
      parityMode: options.parityMode,
      entrants: item.spawnOrder,
      maxTicks: options.maxTicks,
      stormStartTick: options.stormStartTick,
      fogRadius: options.fogRadius,
      enablePickups: options.enablePickups,
      collectDebug: false,
    });

    const p0 = result.placements[0];
    const p1 = result.placements[1];
    // True draw only on simultaneous mutual elimination with equal kills and damage
    const isDraw =
      result.endReason === 'mutual_elimination' &&
      p0.kills === p1.kills &&
      Math.abs(p0.damageDealt - p1.damageDealt) < 1e-6;

    const winnerStrat = isDraw ? null : result.winnerStrategyId;
    const scoreA = isDraw ? 0.5 : winnerStrat === item.a ? 1 : 0;
    const { upsetScore } = updateEloPair(ratings, item.a, item.b, scoreA, kFactor);

    // Update pairwise matrix symmetrically
    const cellAB = matrix[item.a][item.b];
    const cellBA = matrix[item.b][item.a];
    cellAB.total += 1;
    cellBA.total += 1;
    if (isDraw) {
      cellAB.draws += 1;
      cellBA.draws += 1;
    } else if (winnerStrat === item.a) {
      cellAB.wins += 1;
      cellBA.losses += 1;
    } else {
      cellAB.losses += 1;
      cellBA.wins += 1;
    }
    cellAB.winRate = (cellAB.wins + cellAB.draws * 0.5) / cellAB.total;
    cellBA.winRate = (cellBA.wins + cellBA.draws * 0.5) / cellBA.total;

    // Accumulate individual stats
    for (let k = 0; k < result.placements.length; k++) {
      const p = result.placements[k];
      const s = stats.get(p.strategyId);
      if (!s) continue;
      s.matches += 1;
      if (isDraw) {
        s.draws += 1;
        s.totalRank += 1.5;
      } else if (p.strategyId === winnerStrat) {
        s.wins += 1;
        s.totalRank += 1;
      } else {
        s.losses += 1;
        s.totalRank += 2;
      }
      s.kills += p.kills;
      if (!p.alive) s.deaths += 1;
      s.shotsFired += p.shotsFired;
      s.shotsHit += p.shotsHit;
      s.damageDealt += p.damageDealt;
      s.totalSurvivalTicks += p.survivalTicks;
    }

    const record = {
      index: idx,
      seed: item.seed,
      mapId: item.mapId,
      mapName: result.mapName,
      duel: [item.a, item.b],
      spawnOrder: item.spawnOrder,
      mirrored: item.mirrored,
      winnerId: winnerStrat,
      isDraw,
      ticks: result.ticks,
      endReason: result.endReason,
      stateHash: result.stateHash,
      upsetScore,
      fastestKillTick: result.fastestKillTick,
      matchConfig: result.config,
    };

    matches.push(record);

    if (!isDraw && (!biggestUpset || record.upsetScore > biggestUpset.upsetScore)) {
      biggestUpset = record;
    }
    if (
      record.fastestKillTick !== null &&
      (!fastestKillMatch || record.fastestKillTick < fastestKillMatch.fastestKillTick)
    ) {
      fastestKillMatch = record;
    }

    if (typeof options.onProgress === 'function') {
      options.onProgress({ completed: idx + 1, total: schedule.length, lastMatch: record });
    }
  }

  const leaderboard = buildLeaderboard(stats, ratings);
  const eloSum = sumRatings(ratings);
  const expectedEloSum = entrants.length * initialElo;

  return {
    format: '1v1-round-robin',
    entrants,
    maps,
    totalMatches: matches.length,
    initialElo,
    eloSum,
    expectedEloSum,
    leaderboard,
    matrix,
    matches,
    biggestUpset,
    fastestKillMatch,
    summaryHash: computeTournamentHash(matches),
  };
}

/**
 * Format a leaderboard into a clean fixed-width ASCII table for CLI display.
 * @param {readonly any[]} leaderboard
 * @returns {string}
 */
export function formatLeaderboardTable(leaderboard) {
  const header =
    '#  Strategy        Elo     W-D-L    Win%   AvgRk  Kills  K/D   Acc%   Surv(s)';
  const divider = '-'.repeat(header.length);
  const lines = [header, divider];

  for (let i = 0; i < leaderboard.length; i++) {
    const r = leaderboard[i];
    const pos = String(r.position).padEnd(2);
    const name = String(r.name).slice(0, 14).padEnd(15);
    const elo = r.elo.toFixed(1).padStart(6);
    const record = `${r.wins}-${r.draws}-${r.losses}`.padStart(8);
    const winPct = `${(r.winRate * 100).toFixed(1)}%`.padStart(6);
    const avgRk = r.avgRank.toFixed(2).padStart(6);
    const kills = String(r.kills).padStart(6);
    const kd = Number(r.kd).toFixed(2).padStart(5);
    const acc = `${(r.accuracy * 100).toFixed(0)}%`.padStart(5);
    const surv = `${r.avgSurvivalSec.toFixed(1)}s`.padStart(8);
    lines.push(`${pos} ${name} ${elo} ${record} ${winPct} ${avgRk} ${kills} ${kd} ${acc} ${surv}`);
  }

  return lines.join('\n');
}

/**
 * Format a 1v1 pairwise win-loss matrix as ASCII table.
 * @param {readonly string[]} entrants
 * @param {Record<string, Record<string, { wins: number, losses: number, draws: number }>>} matrix
 * @returns {string}
 */
export function formatMatchupMatrix(entrants, matrix) {
  const short = (id) => id.slice(0, 8).padEnd(9);
  const header = 'vs'.padEnd(11) + entrants.map((id) => id.slice(0, 8).padStart(9)).join('');
  const lines = [header, '-'.repeat(header.length)];

  for (const rowId of entrants) {
    let line = short(rowId).padEnd(11);
    for (const colId of entrants) {
      if (rowId === colId) {
        line += '--'.padStart(9);
      } else {
        const c = matrix[rowId][colId];
        const cell = c.draws > 0 ? `${c.wins}-${c.draws}-${c.losses}` : `${c.wins}-${c.losses}`;
        line += cell.padStart(9);
      }
    }
    lines.push(line);
  }

  return lines.join('\n');
}
