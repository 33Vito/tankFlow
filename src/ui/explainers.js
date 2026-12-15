/**
 * Educational "How This Brain Thinks" profiles for each tankFlow algorithmic fighter.
 * Translates each strategy's internal CS paradigm & Mind-Ray overlay into plain English.
 */

/**
 * @typedef {object} BrainExplainer
 * @property {string} id
 * @property {string} name
 * @property {string} paradigm
 * @property {string} color
 * @property {string} badge
 * @property {string} formula
 * @property {string} summary
 * @property {string} strength
 * @property {string} blindSpot
 * @property {readonly string[]} concepts
 * @property {readonly { color: string, shape: string, label: string, desc: string }[]} mindRayLegend
 */

/** @type {Record<string, BrainExplainer>} */
export const BRAIN_EXPLAINERS = Object.freeze({
  'a-star': {
    id: 'a-star',
    name: 'A-Star',
    paradigm: 'Heuristic Search',
    color: '#06b6d4',
    badge: 'A*',
    formula: 'f(n) = g(n) + h(n)',
    summary:
      'Runs weighted A* graph search across the 24x16 arena grid every few ticks. Uniquely, it assigns destructible brick tiles a finite breach penalty instead of treating them as walls — so when blasting a shortcut beats taking a long detour, it deliberately aims and carves through cover.',
    strength:
      'Navigates complex mazes cleanly, flanks around obstacles, and opens tactical breaches through brick barricades.',
    blindSpot:
      'Replans on a discrete tile grid; sudden bullet crossfire or a rival shattering its planned cover mid-corridor can force awkward pivots.',
    concepts: ['A* Graph Search', 'Euclidean Heuristic', 'Weighted Traversability', 'Wall Breaching'],
    mindRayLegend: [
      { color: '#06b6d4', shape: 'line', label: 'Planned Path', desc: 'Lowest-cost tile route to flank, medkit, or storm safety' },
      { color: '#22d3ee', shape: 'tile', label: 'Explored & Frontier', desc: 'Closed search nodes (dim) and open-set frontier tiles (bright)' },
      { color: '#67e8f9', shape: 'marker', label: 'GOAL / BREACH', desc: 'Active waypoint or brick tile targeted for demolition' },
    ],
  },
  'flow-field': {
    id: 'flow-field',
    name: 'FlowField',
    paradigm: 'Potential Fields',
    color: '#22c55e',
    badge: '∇U',
    formula: 'F_net = F_goal + F_orbit - Σ F_repel',
    summary:
      'Zero grid search and zero path memory. Every tick it sums continuous virtual forces: strong tangential + radial repulsion from incoming shells, inverse-square wall pushback, storm pullback, pickup attraction, and a swirling orbital force around its nearest foe.',
    strength:
      'Silky bullet-surfing reflexes in open yards — effortlessly sidesteps volleys while circling enemies at optimal range.',
    blindSpot:
      'Classic Artificial Potential Field limitation: symmetric corners or U-shaped walls can create local saddle points where opposing forces cancel.',
    concepts: ['Artificial Potential Fields', 'Vector Summation', 'Tangential Surfing', 'Local Minima'],
    mindRayLegend: [
      { color: '#fb7185', shape: 'arrow', label: 'Repulsive Vectors', desc: 'Push forces away from incoming shells and nearby walls' },
      { color: '#4ade80', shape: 'arrow', label: 'Attractive Vectors', desc: 'Orbital combat pull, pickups, and storm-center restoration' },
      { color: '#ffffff', shape: 'arrow', label: 'Net Thrust + Orbit', desc: 'Combined resultant heading vector and predicted slipstream arc' },
    ],
  },
  'monte-carlo': {
    id: 'monte-carlo',
    name: 'MonteCarlo',
    paradigm: 'Stochastic Rollout',
    color: '#8b5cf6',
    badge: 'MC',
    formula: 'a* = argmax_a E[R(s_0..s_K | a)]',
    summary:
      'Uses its isolated deterministic PRNG stream to sample 14 candidate throttle-and-turn trajectories 0.9 seconds into the future. It forward-simulates wall hits, extrapolated enemy bullets, shrinking storm radius, and firing sightlines, then executes the highest expected-value branch.',
    strength:
      'Adapts smoothly to chaotic multi-tank fights and pulls off surprising jukes by foreseeing converging bullets.',
    blindSpot:
      'Fixed rollout budget and short 0.9s horizon — can gamble on a noisy branch or get stuck behind large walls outside its lookahead.',
    concepts: ['Monte Carlo Rollout', 'Forward Kinematics', 'Expected Value', 'Bounded Rationality'],
    mindRayLegend: [
      { color: '#22c55e', shape: 'line', label: 'High-EV Ghosts', desc: 'Green candidate futures with high survival & attack value' },
      { color: '#ef4444', shape: 'line', label: 'Fatal Ghosts', desc: 'Red sampled futures leading into bullets, walls, or storm' },
      { color: '#a78bfa', shape: 'marker', label: 'Selected EV Branch', desc: 'Winning trajectory endpoint with expected-value score' },
    ],
  },
  'bayes-hunter': {
    id: 'bayes-hunter',
    name: 'BayesHunter',
    paradigm: 'Bayesian Inference',
    color: '#e879f9',
    badge: 'P(x)',
    formula: 'P(x_t | z_1:t) ∝ P(z_t | x_t) Σ P(x_t | x_{t-1}) P(x_{t-1})',
    summary:
      'Maintains a live probability grid over where unseen enemies might be hiding. Every tick it diffuses probability (motion model), clears empty sightlines via 16-ray negative observation sweeps, and spikes Gaussian likelihoods on visual sightings, gunshot echoes, and broken walls — even firing blind snipes at high-confidence peaks!',
    strength:
      'Dominates Fog Labyrinth and cover-heavy arenas by hunting acoustic pings and predicting enemies around blind corners.',
    blindSpot:
      'In wide-open brawls with constant full visibility, its inference edge shrinks compared to pure bullet-dodgers.',
    concepts: ['Recursive Bayes Filter', 'Occupancy Belief Grid', 'Negative Observation', 'Acoustic Localization'],
    mindRayLegend: [
      { color: '#e879f9', shape: 'tile', label: 'Belief Heatmap', desc: 'Posterior probability mass of hidden enemy positions' },
      { color: '#f0abfc', shape: 'marker', label: 'INTERCEPT / P=%', desc: 'Lead-aim reticle or highest-confidence blind-snipe peak' },
      { color: '#f472b6', shape: 'arrow', label: 'Predictive Sightline', desc: 'Current turret solution aimed at target or posterior peak' },
    ],
  },
  'greedy-blitz': {
    id: 'greedy-blitz',
    name: 'GreedyBlitz',
    paradigm: 'Greedy Reflex',
    color: '#f59e0b',
    badge: 'MAX',
    formula: 'target* = argmax_i [ w_hp(115 - hp_i) + w_d(460 - d_i) ]',
    summary:
      'Zero lookahead, zero path planning, pure single-tick hill-climbing. Scores every visible enemy and pickup by immediate payoff (heavily favoring wounded targets and close brawls), locks on, and charges full throttle — blasting bricks directly in its way.',
    strength:
      'Relentless early-game tempo that punishes slow planners and finishes wounded rivals ruthlessly.',
    blindSpot:
      'Classic myopic trap: zero dodge lookahead and no maze pathing means it can slam straight into concave steel traps or eat crossfire.',
    concepts: ['Greedy Hill-Climbing', 'Myopic Utility', 'Reflex Agent', 'Concave Trap Failure'],
    mindRayLegend: [
      { color: '#f59e0b', shape: 'arrow', label: 'Lock-On Laser', desc: 'Direct sightline vector to highest immediate reward' },
      { color: '#fbbf24', shape: 'marker', label: 'Blitz Target', desc: 'Locked enemy HP callout, medkit, overcharge, or sound ping' },
    ],
  },
  'threat-minimax': {
    id: 'threat-minimax',
    name: 'ThreatMinimax',
    paradigm: 'Adversarial Minimax',
    color: '#ef4444',
    badge: 'MIN',
    formula: 'tile* = argmax_p [ U(p) - λ · max_threat Danger(p) ]',
    summary:
      'Evaluates a local 9x9 tactical neighborhood against every enemy turret cone, extrapolated bullet corridor, and storm edge. Plays disciplined peek-and-shoot geometry: steps out to a cover-adjacent firing tile when loaded, then ducks back into an emerald safe shadow during cooldown.',
    strength:
      'Deadly in 1v1 duels and late-game storm endgames where disciplined cover peeks out-trade aggressive chargers.',
    blindSpot:
      'In chaotic 6-tank crossfire with danger cones on all sides, minimax conservatism can trap it defensively while rivals rack up kills.',
    concepts: ['Adversarial Minimax', 'Worst-Case Risk', 'Firing Corridors', 'Peek-and-Shoot Cover'],
    mindRayLegend: [
      { color: '#ef4444', shape: 'tile', label: 'Danger Corridors', desc: 'Tiles exposed to enemy aim cones, bullets, or storm burn' },
      { color: '#10b981', shape: 'tile', label: 'Safe Pockets', desc: 'Cover-shadowed tiles with minimal worst-case exposure' },
      { color: '#fca5a5', shape: 'marker', label: 'PEEK / SAFE / DANGER', desc: 'Chosen minimax tile and highest-risk hazard cell' },
    ],
  },
});

/**
 * Retrieve the educational explainer for any strategy ID, with a clean fallback for custom bots.
 * @param {string} strategyId
 * @param {Partial<import('../core/constants.js').StrategyManifest>} [manifest]
 * @returns {BrainExplainer}
 */
export function getBrainExplainer(strategyId, manifest) {
  if (BRAIN_EXPLAINERS[strategyId]) {
    return BRAIN_EXPLAINERS[strategyId];
  }
  return {
    id: strategyId,
    name: manifest?.name || strategyId,
    paradigm: manifest?.paradigm || 'Custom Strategy',
    color: manifest?.color || '#38bdf8',
    badge: 'BOT',
    formula: 'decide(obs, rng) -> TankAction',
    summary:
      manifest?.tagline ||
      'A custom pluggable strategy running inside the deterministic tankFlow sandbox.',
    strength: 'Executes under identical chassis stats and isolated per-tank PRNG streams.',
    blindSpot: 'Depends on custom implementation; faults safely degrade to idle ticks.',
    concepts: ['Pluggable Strategy', 'Deterministic PRNG', 'Sandbox Isolation'],
    mindRayLegend: [
      { color: manifest?.color || '#38bdf8', shape: 'line', label: 'Mind-Ray Overlay', desc: 'Optional debug paths, tiles, vectors, and markers emitted by decide()' },
    ],
  };
}
