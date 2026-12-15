/**
 * Strategy Registry for tankFlow: Mindfield.
 * Registers all 6 built-in Mind-Ray algorithmic fighters and allows registering custom strategies.
 * Always instantiates fresh per-tank strategy instances so mirror matches & tournaments never leak state.
 */

import { createAStarStrategy, MANIFEST as A_STAR_MANIFEST } from './aStar.js';
import { createFlowFieldStrategy, MANIFEST as FLOW_FIELD_MANIFEST } from './flowField.js';
import { createMonteCarloStrategy, MANIFEST as MONTE_CARLO_MANIFEST } from './monteCarlo.js';
import { createBayesHunterStrategy, MANIFEST as BAYES_HUNTER_MANIFEST } from './bayesHunter.js';
import { createGreedyBlitzStrategy, MANIFEST as GREEDY_BLITZ_MANIFEST } from './greedyBlitz.js';
import { createThreatMinimaxStrategy, MANIFEST as THREAT_MINIMAX_MANIFEST } from './threatMinimax.js';

export { sanitizeAction, safeDecide, safeInitStrategy, createIdleAction } from '../core/action.js';

/**
 * @typedef {object} StrategyRegistryEntry
 * @property {Readonly<import('../core/constants.js').StrategyManifest>} manifest
 * @property {() => import('../core/constants.js').TankStrategy} create
 */

/** @type {Map<string, StrategyRegistryEntry>} */
const registry = new Map();

/**
 * Register a strategy factory or direct TankStrategy object under its manifest.id.
 * @param {StrategyRegistryEntry | import('../core/constants.js').TankStrategy} entry
 */
export function registerStrategy(entry) {
  if (!entry || !entry.manifest || !entry.manifest.id) {
    throw new Error('Strategy registration requires a manifest with an id');
  }
  const id = entry.manifest.id;
  if ('create' in entry && typeof entry.create === 'function') {
    registry.set(id, {
      manifest: Object.freeze({ ...entry.manifest }),
      create: entry.create,
    });
  } else if ('decide' in entry && typeof entry.decide === 'function') {
    const strat = /** @type {import('../core/constants.js').TankStrategy} */ (entry);
    registry.set(id, {
      manifest: Object.freeze({ ...strat.manifest }),
      create: () => ({
        manifest: strat.manifest,
        init: strat.init ? (cfg) => strat.init(cfg) : undefined,
        decide: (obs, rng) => strat.decide(obs, rng),
      }),
    });
  } else {
    throw new Error(`Invalid strategy entry for "${id}": must provide create() or decide()`);
  }
}

/**
 * Remove a strategy from the registry (mainly useful in tests).
 * @param {string} id
 * @returns {boolean}
 */
export function unregisterStrategy(id) {
  return registry.delete(id);
}

/**
 * Look up a registered strategy entry by id.
 * @param {string} id
 * @returns {StrategyRegistryEntry | undefined}
 */
export function getStrategy(id) {
  return registry.get(id);
}

/**
 * Create a fresh TankStrategy instance for a registered id.
 * @param {string} id
 * @returns {import('../core/constants.js').TankStrategy}
 */
export function createStrategyInstance(id) {
  const entry = registry.get(id);
  if (!entry) {
    throw new Error(`Unknown strategy id: "${id}". Registered: ${getStrategyIds().join(', ')}`);
  }
  return entry.create();
}

/**
 * Return manifests of all registered strategies in registration order.
 * @returns {Readonly<import('../core/constants.js').StrategyManifest>[]}
 */
export function listStrategies() {
  return Array.from(registry.values(), (entry) => entry.manifest);
}

/**
 * Return all registered strategy IDs.
 * @returns {string[]}
 */
export function getStrategyIds() {
  return Array.from(registry.keys());
}

/** Built-in canonical 6 Mind-Ray strategy IDs. */
export const BUILTIN_STRATEGY_IDS = Object.freeze([
  A_STAR_MANIFEST.id,
  FLOW_FIELD_MANIFEST.id,
  MONTE_CARLO_MANIFEST.id,
  BAYES_HUNTER_MANIFEST.id,
  GREEDY_BLITZ_MANIFEST.id,
  THREAT_MINIMAX_MANIFEST.id,
]);

// Register the 6 iconic MVP fighters
registerStrategy({ manifest: A_STAR_MANIFEST, create: createAStarStrategy });
registerStrategy({ manifest: FLOW_FIELD_MANIFEST, create: createFlowFieldStrategy });
registerStrategy({ manifest: MONTE_CARLO_MANIFEST, create: createMonteCarloStrategy });
registerStrategy({ manifest: BAYES_HUNTER_MANIFEST, create: createBayesHunterStrategy });
registerStrategy({ manifest: GREEDY_BLITZ_MANIFEST, create: createGreedyBlitzStrategy });
registerStrategy({ manifest: THREAT_MINIMAX_MANIFEST, create: createThreatMinimaxStrategy });
