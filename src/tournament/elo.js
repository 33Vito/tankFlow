/**
 * Zero-sum Elo rating system for 1v1 duels and multi-player FFA matches.
 * Guarantees sum(ratings) === N * initialRating after any sequence of matches.
 */

export const DEFAULT_INITIAL_ELO = 1200;
export const DEFAULT_K_FACTOR = 32;

/**
 * Expected score of player A against player B in (0, 1).
 * @param {number} ratingA
 * @param {number} ratingB
 * @returns {number}
 */
export function expectedScore(ratingA, ratingB) {
  return 1 / (1 + 10 ** ((ratingB - ratingA) / 400));
}

/**
 * Initialize a Map of Elo ratings for the given strategy IDs.
 * @param {readonly string[]} ids
 * @param {number} [initialElo=DEFAULT_INITIAL_ELO]
 * @returns {Map<string, number>}
 */
export function createRatingTable(ids, initialElo = DEFAULT_INITIAL_ELO) {
  /** @type {Map<string, number>} */
  const ratings = new Map();
  for (let i = 0; i < ids.length; i++) {
    ratings.set(ids[i], initialElo);
  }
  return ratings;
}

/**
 * Exact zero-sum Elo update for a single 1v1 match.
 * @param {Map<string, number>} ratings
 * @param {string} idA
 * @param {string} idB
 * @param {number} scoreA - 1 (A wins), 0.5 (draw), 0 (B wins)
 * @param {number} [kFactor=DEFAULT_K_FACTOR]
 * @returns {{ deltaA: number, deltaB: number, upsetScore: number }}
 */
export function updateEloPair(ratings, idA, idB, scoreA, kFactor = DEFAULT_K_FACTOR) {
  const rA = ratings.get(idA) ?? DEFAULT_INITIAL_ELO;
  const rB = ratings.get(idB) ?? DEFAULT_INITIAL_ELO;

  if (idA === idB) {
    return { deltaA: 0, deltaB: 0, upsetScore: 0 };
  }

  const expA = expectedScore(rA, rB);
  const deltaA = kFactor * (scoreA - expA);
  const deltaB = -deltaA;

  ratings.set(idA, rA + deltaA);
  ratings.set(idB, rB + deltaB);

  const winnerExp = scoreA > 0.5 ? expA : scoreA < 0.5 ? 1 - expA : 0.5;
  const upsetScore = Number((1 - winnerExp).toFixed(4));

  return { deltaA, deltaB, upsetScore };
}

/**
 * Exact zero-sum multi-player FFA Elo update via simultaneous pairwise decomposition.
 * Every unordered pair (i, j) exchanges K / (M - 1) * (actual - expected) symmetrically,
 * conserving total rating mass identically across all participants.
 *
 * @param {Map<string, number>} ratings
 * @param {readonly { strategyId: string, rank: number }[]} placements
 * @param {number} [kFactor=DEFAULT_K_FACTOR]
 * @returns {{ deltas: Record<string, number>, upsetScore: number }}
 */
export function updateEloFfa(ratings, placements, kFactor = DEFAULT_K_FACTOR) {
  const m = placements.length;
  /** @type {Record<string, number>} */
  const deltas = {};
  if (m < 2) {
    return { deltas, upsetScore: 0 };
  }

  const preRatings = placements.map((p) => ratings.get(p.strategyId) ?? DEFAULT_INITIAL_ELO);
  const deltaArr = new Float64Array(m);
  const kPair = kFactor / (m - 1);

  for (let i = 0; i < m; i++) {
    for (let j = i + 1; j < m; j++) {
      if (placements[i].strategyId === placements[j].strategyId) continue;
      const actualI =
        placements[i].rank < placements[j].rank
          ? 1
          : placements[i].rank > placements[j].rank
            ? 0
            : 0.5;
      const expI = expectedScore(preRatings[i], preRatings[j]);
      const d = kPair * (actualI - expI);
      deltaArr[i] += d;
      deltaArr[j] -= d;
    }
  }

  for (let i = 0; i < m; i++) {
    const id = placements[i].strategyId;
    const prev = ratings.get(id) ?? DEFAULT_INITIAL_ELO;
    ratings.set(id, prev + deltaArr[i]);
    deltas[id] = (deltas[id] || 0) + deltaArr[i];
  }

  // Upset score of the match winner: 1 - average pairwise expected win probability of rank #1
  let winnerIdx = 0;
  for (let i = 1; i < m; i++) {
    if (placements[i].rank < placements[winnerIdx].rank) winnerIdx = i;
  }
  let expSum = 0;
  let oppCount = 0;
  for (let j = 0; j < m; j++) {
    if (j === winnerIdx) continue;
    expSum += expectedScore(preRatings[winnerIdx], preRatings[j]);
    oppCount++;
  }
  const avgExp = oppCount > 0 ? expSum / oppCount : 0.5;
  const upsetScore = Number((1 - avgExp).toFixed(4));

  return { deltas, upsetScore };
}

/**
 * Sum all ratings in a rating table.
 * @param {Map<string, number>} ratings
 * @returns {number}
 */
export function sumRatings(ratings) {
  let sum = 0;
  for (const val of ratings.values()) sum += val;
  return sum;
}
