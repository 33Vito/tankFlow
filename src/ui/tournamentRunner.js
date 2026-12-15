/**
 * Chunked asynchronous tournament runner for the browser UI.
 * Executes headless matches via the pure core engine one match at a time so
 * the UI stays 100% fluid, streaming live Elo leaderboard & clickable match records
 * with bit-identical math to src/tournament/runner.js.
 * Supports Overdrive game modes, mutators, Boss Raid, and Classic Parity.
 */

import { TICK_RATE } from '../core/constants.js';
import { ARCHETYPE_REGISTRY } from '../core/archetypes.js';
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
} from '../tournament/elo.js';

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

function createStatsAccumulator(entrants, parityMode = false) {
  /** @type {Map<string, any>} */
  const stats = new Map();
  for (const id of entrants) {
    const meta = getStrategy(id)?.manifest;
    const arch = !parityMode ? ARCHETYPE_REGISTRY[id] : null;
    stats.set(id, {
      id,
      name: meta?.name || id,
      codename: arch?.codename || meta?.paradigm || 'Custom',
      paradigm: meta?.paradigm || 'Custom',
      color: arch?.palette?.primary || meta?.color || '#94a3b8',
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

function buildLeaderboard(statsMap, ratings) {
  const rows = [];
  for (const [id, s] of statsMap.entries()) {
    const elo = ratings.get(id) ?? DEFAULT_INITIAL_ELO;
    const matches = s.matches;
    rows.push({
      id: s.id,
      name: s.name,
      codename: s.codename,
      paradigm: s.paradigm,
      color: s.color,
      elo: Number(elo.toFixed(1)),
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
      damageDealt: Number(s.damageDealt.toFixed(0)),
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

function yieldToBrowser() {
  return new Promise((resolve) => {
    setTimeout(resolve, 0);
  });
}

/**
 * Start a chunked headless tournament (Multi-Seed Circuit or 1v1 Round-Robin).
 * @param {{
 *   format?: 'ffa' | 'duel',
 *   gameMode?: string,
 *   mutators?: readonly string[],
 *   parityMode?: boolean,
 *   bossStrategy?: string | null,
 *   entrants?: readonly string[],
 *   seeds?: number,
 *   seedPrefix?: string,
 *   maps?: readonly string[],
 *   fogRadius?: number,
 *   maxTicks?: number,
 *   onUpdate?: (state: any) => void,
 * }} options
 */
export function startChunkedTournament(options = {}) {
  const format = options.format === 'duel' ? 'duel' : 'ffa';
  const gameMode = format === 'duel' ? 'ffa' : options.gameMode || 'ffa';
  const mutators = Array.isArray(options.mutators) ? [...options.mutators] : [];
  const parityMode = Boolean(options.parityMode) || mutators.includes('parity-classic');
  const entrants = Array.from(
    options.entrants && options.entrants.length >= 2 ? options.entrants : BUILTIN_STRATEGY_IDS
  );
  const maps = options.maps && options.maps.length > 0 ? Array.from(options.maps) : Array.from(MAP_IDS);
  const seedPrefix = (
    options.seedPrefix || (format === 'ffa' ? `overdrive-${gameMode}` : 'overdrive-duel')
  ).trim();
  const initialElo = DEFAULT_INITIAL_ELO;
  const kFactor = DEFAULT_K_FACTOR;

  const ratings = createRatingTable(entrants, initialElo);
  const stats = createStatsAccumulator(entrants, parityMode);

  /** @type {any[]} */
  const schedule = [];
  if (format === 'ffa') {
    const count = Math.max(1, Math.min(120, Math.trunc(options.seeds ?? 16)));
    for (let m = 0; m < count; m++) {
      schedule.push({
        index: m,
        seed: `${seedPrefix}-${m + 1}`,
        mapId: maps[m % maps.length],
        spawnRotation: m % entrants.length,
        entrants,
      });
    }
  } else {
    const seedsPerPair = Math.max(1, Math.min(6, Math.trunc(options.seeds ?? 1)));
    let pairCounter = 0;
    for (let i = 0; i < entrants.length; i++) {
      for (let j = i + 1; j < entrants.length; j++) {
        const a = entrants[i];
        const b = entrants[j];
        for (let s = 0; s < seedsPerPair; s++) {
          const seed = `${seedPrefix}-${pairCounter + 1}-${s + 1}`;
          const mapId = maps[(pairCounter + s) % maps.length];
          schedule.push({ a, b, seed, mapId, spawnOrder: [a, b], mirrored: false });
          schedule.push({ a, b, seed, mapId, spawnOrder: [b, a], mirrored: true });
        }
        pairCounter++;
      }
    }
  }

  /** @type {Record<string, Record<string, { wins: number, losses: number, draws: number, total: number, winRate: number, sampleMatch: any }>> | null} */
  let matrix = null;
  if (format === 'duel') {
    matrix = {};
    for (const a of entrants) {
      matrix[a] = {};
      for (const b of entrants) {
        matrix[a][b] = { wins: 0, losses: 0, draws: 0, total: 0, winRate: 0, sampleMatch: null };
      }
    }
  }

  let cancelled = false;
  /** @type {any[]} */
  const matches = [];
  let biggestUpset = null;
  let fastestKillMatch = null;
  let totalTicksSimulated = 0;

  function makeState(completed, done) {
    /** @type {Record<string, number>} */
    const eloByStrategy = {};
    for (const [id, r] of ratings.entries()) eloByStrategy[id] = Number(r.toFixed(1));
    return {
      format,
      gameMode,
      mutators,
      parityMode,
      entrants,
      maps,
      completed,
      total: schedule.length,
      done,
      cancelled,
      totalTicksSimulated,
      eloSum: sumRatings(ratings),
      expectedEloSum: entrants.length * initialElo,
      eloByStrategy,
      leaderboard: buildLeaderboard(stats, ratings),
      matrix,
      matches: [...matches],
      biggestUpset,
      fastestKillMatch,
      summaryHash: computeTournamentHash(matches),
    };
  }

  const promise = (async () => {
    if (typeof options.onUpdate === 'function') {
      options.onUpdate(makeState(0, false));
    }

    for (let idx = 0; idx < schedule.length; idx++) {
      if (cancelled) break;

      const item = schedule[idx];
      if (format === 'ffa') {
        const result = runMatch({
          seed: item.seed,
          mapId: item.mapId,
          gameMode,
          mutators: mutators.length > 0 ? mutators : undefined,
          parityMode: parityMode ? true : undefined,
          bossStrategy: options.bossStrategy || undefined,
          entrants: item.entrants,
          spawnRotation: item.spawnRotation,
          fogRadius: options.fogRadius,
          maxTicks: options.maxTicks,
          collectDebug: false,
        });
        totalTicksSimulated += result.ticks;

        const { upsetScore } = updateEloFfa(ratings, result.placements, kFactor);

        for (const p of result.placements) {
          const s = stats.get(p.strategyId);
          if (!s) continue;
          s.matches += 1;
          if (p.rank === 1) s.wins += 1;
          else s.losses += 1;
          s.totalRank += p.rank;
          s.kills += p.kills;
          s.deaths += p.deaths ?? (!p.alive ? 1 : 0);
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
          gameMode: result.gameMode,
          modeName: result.modeName,
          spawnRotation: item.spawnRotation,
          winnerId: result.winnerStrategyId,
          winnerTeam: result.winnerTeam,
          ticks: result.ticks,
          endReason: result.endReason,
          stateHash: result.stateHash,
          upsetScore,
          fastestKillTick: result.fastestKillTick,
          placements: result.placements.map((p) => ({
            rank: p.rank,
            strategyId: p.strategyId,
            name: p.name,
            color: p.color,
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
      } else {
        const result = runMatch({
          seed: item.seed,
          mapId: item.mapId,
          gameMode: 'ffa',
          mutators: mutators.length > 0 ? mutators : undefined,
          parityMode: parityMode ? true : undefined,
          entrants: item.spawnOrder,
          fogRadius: options.fogRadius,
          maxTicks: options.maxTicks,
          collectDebug: false,
        });
        totalTicksSimulated += result.ticks;

        const p0 = result.placements[0];
        const p1 = result.placements[1];
        const isDraw =
          result.endReason === 'mutual_elimination' &&
          p0.kills === p1.kills &&
          Math.abs(p0.damageDealt - p1.damageDealt) < 1e-6;
        const winnerStrat = isDraw ? null : result.winnerStrategyId;
        const scoreA = isDraw ? 0.5 : winnerStrat === item.a ? 1 : 0;
        const { upsetScore } = updateEloPair(ratings, item.a, item.b, scoreA, kFactor);

        const record = {
          index: idx,
          seed: item.seed,
          mapId: item.mapId,
          mapName: result.mapName,
          gameMode: result.gameMode,
          modeName: result.modeName,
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

        if (matrix) {
          const cellAB = matrix[item.a][item.b];
          const cellBA = matrix[item.b][item.a];
          cellAB.total += 1;
          cellBA.total += 1;
          if (!cellAB.sampleMatch || record.upsetScore >= cellAB.sampleMatch.upsetScore) {
            cellAB.sampleMatch = record;
            cellBA.sampleMatch = record;
          }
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
        }

        for (const p of result.placements) {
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
      }

      if (typeof options.onUpdate === 'function') {
        options.onUpdate(makeState(idx + 1, false));
      }

      await yieldToBrowser();
    }

    const finalState = makeState(matches.length, true);
    if (typeof options.onUpdate === 'function') {
      options.onUpdate(finalState);
    }
    return finalState;
  })();

  return {
    promise,
    cancel() {
      cancelled = true;
    },
  };
}
