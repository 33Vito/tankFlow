import { describe, it } from 'node:test';
import assert from 'node:assert/strict';

import { runMatch } from '../src/core/engine.js';
import { BUILTIN_STRATEGY_IDS } from '../src/strategies/index.js';
import {
  DEFAULT_INITIAL_ELO,
  runFfaTournament,
  runRoundRobinTournament,
} from '../src/tournament/index.js';

describe('Tournament runner: FFA circuit, 1v1 round-robin, Elo conservation, and replayability', () => {
  it('conserves exact Elo sum in multi-seed FFA tournaments and preserves replay hashes', () => {
    const tourney = runFfaTournament({
      entrants: BUILTIN_STRATEGY_IDS,
      seeds: 6,
      seedPrefix: 'test-ffa',
      maxTicks: 700,
    });

    assert.equal(tourney.format, 'ffa');
    assert.equal(tourney.totalMatches, 6);
    assert.equal(tourney.leaderboard.length, BUILTIN_STRATEGY_IDS.length);

    // Exact zero-sum Elo conservation
    const expectedSum = BUILTIN_STRATEGY_IDS.length * DEFAULT_INITIAL_ELO;
    assert.ok(
      Math.abs(tourney.eloSum - expectedSum) < 1e-6,
      `Expected Elo sum ${expectedSum}, got ${tourney.eloSum}`
    );

    const sumFromLeaderboard = tourney.leaderboard.reduce((acc, r) => acc + r.rawElo, 0);
    assert.ok(Math.abs(sumFromLeaderboard - expectedSum) < 1e-6);

    // Leaderboard sorted descending by Elo
    for (let i = 1; i < tourney.leaderboard.length; i++) {
      assert.ok(tourney.leaderboard[i - 1].rawElo >= tourney.leaderboard[i].rawElo - 1e-9);
    }

    // Total wins across participants equals totalMatches
    const totalWins = tourney.leaderboard.reduce((acc, r) => acc + r.wins, 0);
    assert.equal(totalWins, tourney.totalMatches);

    // Replaying any recorded match reproduces the exact stateHash
    const sample = tourney.biggestUpset || tourney.matches[0];
    const replayed = runMatch(sample.matchConfig);
    assert.equal(replayed.stateHash, sample.stateHash);
    assert.equal(replayed.winnerStrategyId, sample.winnerId);
  });

  it('conserves exact Elo sum and matrix symmetry in 1v1 round-robin tournaments', () => {
    const subset = BUILTIN_STRATEGY_IDS.slice(0, 4);
    const t1 = runRoundRobinTournament({
      entrants: subset,
      seedsPerPair: 1,
      mirrorSpawns: true,
      seedPrefix: 'test-duel',
      maxTicks: 700,
    });

    // 4 choose 2 = 6 pairs * 1 seed * 2 mirrored = 12 matches
    assert.equal(t1.format, '1v1-round-robin');
    assert.equal(t1.totalMatches, 12);

    // Exact zero-sum Elo conservation
    const expectedSum = subset.length * DEFAULT_INITIAL_ELO;
    assert.ok(
      Math.abs(t1.eloSum - expectedSum) < 1e-6,
      `Expected Elo sum ${expectedSum}, got ${t1.eloSum}`
    );

    // Pairwise matrix symmetry
    for (const a of subset) {
      for (const b of subset) {
        if (a === b) continue;
        assert.equal(t1.matrix[a][b].wins, t1.matrix[b][a].losses);
        assert.equal(t1.matrix[a][b].losses, t1.matrix[b][a].wins);
        assert.equal(t1.matrix[a][b].draws, t1.matrix[b][a].draws);
        assert.equal(t1.matrix[a][b].total, 2);
      }
    }

    // Determinism across repeated runs
    const t2 = runRoundRobinTournament({
      entrants: subset,
      seedsPerPair: 1,
      mirrorSpawns: true,
      seedPrefix: 'test-duel',
      maxTicks: 700,
    });
    assert.equal(t1.summaryHash, t2.summaryHash);
    assert.deepEqual(t1.leaderboard, t2.leaderboard);
  });
});
