/**
 * Educational "How This Brain Thinks" + Round 2 OVERDRIVE Archetype & Weapon profiles.
 * Translates each CS paradigm, asymmetric chassis, signature weapon, special ability,
 * and Weaponized Mind-Ray overlay into crisp visual specs for the Sidebar & Brain Lab.
 */

import { ARCHETYPE_REGISTRY, STANDARD_ARCHETYPE } from '../core/archetypes.js';
import { getSpecialSpec, getWeaponSpec } from '../core/weapons.js';

/**
 * @typedef {object} BrainExplainer
 * @property {string} id
 * @property {string} name
 * @property {string} codename
 * @property {string} paradigm
 * @property {string} color
 * @property {string} badge
 * @property {string} formula
 * @property {string} summary
 * @property {string} strength
 * @property {string} blindSpot
 * @property {string} hullShape
 * @property {number} radius
 * @property {{ hp: number, speed: number, sizePct: number, burstPct: number }} stats
 * @property {{ id: string, name: string, badge: string, desc: string }} weapon
 * @property {{ id: string | null, name: string, shortLabel: string, cooldownSec: number, desc: string }} special
 * @property {readonly string[]} concepts
 * @property {readonly { color: string, shape: string, label: string, desc: string }[]} mindRayLegend
 */

/** @type {Record<string, BrainExplainer>} */
export const BRAIN_EXPLAINERS = Object.freeze({
  'a-star': {
    id: 'a-star',
    name: 'A-Star',
    codename: 'Pathbreaker',
    paradigm: 'Heuristic Search',
    color: '#00F5FF',
    badge: 'A*',
    formula: 'f(n) = g(n) + h(n)  |  r = d − 2(d·n)n',
    hullShape: 'diamond-wedge',
    radius: 13.5,
    stats: { hp: 105, speed: 152, sizePct: 54, burstPct: 78 },
    weapon: {
      id: 'ricochet',
      name: 'Prism Ricochet',
      badge: 'RICOCHET',
      desc: '500 px/s faceted prism bolts that bank up to 3× off steel walls (+6 bonus dmg per bounce: 20→26→32→38) and deal 1.5× breach damage to bricks.',
    },
    special: {
      id: 'blink',
      name: 'Waypoint Blink',
      shortLabel: 'BLINK',
      cooldownSec: 8,
      desc: 'Teleports up to 105px forward along its A* planned path onto the farthest walkable node — skipping brick corners and crossfire.',
    },
    summary:
      'Runs weighted A* graph search across the 24×16 grid while solving live 1- and 2-bounce steel wall reflections. Assigns destructible bricks a finite breach penalty so it carves shortcuts when detouring costs too much.',
    strength:
      'Crushes pillar campers & ThreatMinimax cover with geometric bank-shots; navigates mazes, portals, and KOTH rotations cleanly.',
    blindSpot:
      'Pressured in wide open fields by FlowField seeker swarms where there are fewer steel reflectors for bank shots.',
    concepts: ['A* Graph Search', 'Specular Reflection', 'Weighted Breaching', 'Waypoint Teleport'],
    mindRayLegend: [
      { color: '#00F5FF', shape: 'line', label: 'Planned Route & Prism Bank', desc: 'Lowest-cost path plus multi-bounce ricochet trace with B1/B2 diamonds' },
      { color: '#66FFFF', shape: 'tile', label: 'Explored & Frontier', desc: 'Closed search nodes (dim) and open-set frontier brackets (bright)' },
      { color: '#E0FFFF', shape: 'marker', label: 'BANK KILL! / BREACH', desc: 'Solved reflection kill angle or brick targeted for demolition' },
    ],
  },

  'flow-field': {
    id: 'flow-field',
    name: 'FlowField',
    codename: 'Slipstream',
    paradigm: 'Potential Fields',
    color: '#39FF14',
    badge: '∇U',
    formula: 'F_net = F_goal + F_orbit − Σ ∇U_repel',
    hullShape: 'delta-dart',
    radius: 10.5,
    stats: { hp: 78, speed: 198, sizePct: 30, burstPct: 68 },
    weapon: {
      id: 'homing',
      name: 'Vector Seekers',
      badge: 'SEEKERS',
      desc: 'Twin ±18° homing micro-missiles (2×13 dmg) running deterministic mini potential-field steering to curve dramatically around steel cover.',
    },
    special: {
      id: 'repulsor',
      name: 'Repulsor Pulse',
      shortLabel: 'PULSE',
      cooldownSec: 7,
      desc: 'Emits a 115px −∇U shockwave that reverses & hijacks incoming enemy projectiles (converting ownership!) and shoves nearby tanks back.',
    },
    summary:
      'Pilots the smallest, fastest hover-dart chassis (r=10.5, 198 px/s). Zero grid search — every tick it sums continuous virtual forces from threats, hazards, pickups, and objectives while firing curving seeker salvos.',
    strength:
      'Dodges mortars & rail-beams effortlessly, hijacks Vulcan volleys with Repulsor Pulse, and excels as a CTF Core runner.',
    blindSpot:
      'Glassiest hull (78 HP) — MonteCarlo point-blank Flak cones and A* bank shots can delete it if cornered in a local saddle point.',
    concepts: ['Potential Fields', 'Curved Homing', 'Projectile Hijack', 'Vector Surfing'],
    mindRayLegend: [
      { color: '#39FF14', shape: 'line', label: 'Seeker Splines & Orbit', desc: 'Dual predicted homing missile curves plus slipstream orbit arc' },
      { color: '#FF1744', shape: 'arrow', label: 'Repulsive Forces', desc: 'Real-time push vectors away from incoming shells, mines, and lava' },
      { color: '#CCFF00', shape: 'marker', label: 'Repulsor Deflect Dome', desc: '115px lime pulse ring when enemy shots enter hijack range' },
    ],
  },

  'monte-carlo': {
    id: 'monte-carlo',
    name: 'MonteCarlo',
    codename: 'Gambit',
    paradigm: 'Stochastic Rollout',
    color: '#BF00FF',
    badge: 'MC',
    formula: 'a* = argmax_a E[R(s_0..s_K | a)]',
    hullShape: 'hex-cruiser',
    radius: 15.0,
    stats: { hp: 112, speed: 142, sizePct: 66, burstPct: 92 },
    weapon: {
      id: 'spread',
      name: 'Stochastic Flak',
      badge: 'FLAK',
      desc: '5-pellet ±19° scatter blast (45 dmg point-blank) using an isolated weapon PRNG stream — 15% Jackpot Roll fires a blazing GOLD 7-pellet crit cluster (63 dmg + shrapnel)!',
    },
    special: {
      id: 'decoy',
      name: 'Quantum Decoys',
      shortLabel: 'DECOY',
      cooldownSec: 8,
      desc: 'Materializes 2 holographic Ghost Tanks along its #2 and #3 highest-EV rollout branches that bait enemy fire and homing missiles for 3s.',
    },
    summary:
      'Samples 14 seeded kinematic futures 0.9s ahead using its isolated PRNG stream, scoring wall hits, bullets, hazards, and objectives. Turns its runner-up branches into holographic decoys while closing into devastating Flak range.',
    strength:
      'Shreds FlowField & GreedyBlitz up close, baits BayesHunter rail shots with decoys, and thrives in chaotic 6-bot brawls.',
    blindSpot:
      'Short shotgun range (~250px) and 0.9s rollout horizon leave it exposed to long-range Mortars and Phase Rail-Beams.',
    concepts: ['Monte Carlo Rollout', 'Expected Value', 'Isolated Weapon PRNG', 'Holographic Bait'],
    mindRayLegend: [
      { color: '#39FF14', shape: 'line', label: 'EV Rollout Fan', desc: 'Red (fatal) to green (optimal) sampled kinematic futures' },
      { color: '#FFD700', shape: 'line', label: 'Decoy Branches', desc: 'Dashed electric gold trajectories where Quantum Decoys will deploy' },
      { color: '#BF00FF', shape: 'tile', label: 'Flak E[DMG] Cone', desc: 'Translucent violet scatter wedge displaying expected burst damage' },
    ],
  },

  'bayes-hunter': {
    id: 'bayes-hunter',
    name: 'BayesHunter',
    codename: 'Phantom Oracle',
    paradigm: 'Bayesian Inference',
    color: '#FF0099',
    badge: 'P(x)',
    formula: 'P(x_t | z_1:t) ∝ P(z_t | x_t) Σ P(x_t | x_{t-1}) P(x_{t-1})',
    hullShape: 'recon-strider',
    radius: 12.0,
    stats: { hp: 88, speed: 158, sizePct: 44, burstPct: 86 },
    weapon: {
      id: 'laser',
      name: 'Phase Rail-Beam',
      badge: 'RAIL',
      desc: '10-tick scorching telegraph lock → instant 560px hitscan laser (36 dmg). Pierces 1 brick tile (27 dmg blind snipe!) and multiple lined-up tanks; stops on steel.',
    },
    special: {
      id: 'sonar-emp',
      name: 'Sonar EMP Ping',
      shortLabel: 'SONAR',
      cooldownSec: 9,
      desc: '420px sonar wave pierces fog-of-war to spike belief peaks to 100%, while hitting enemies within 180px with 24 ticks of EMP slow & charge interrupt.',
    },
    summary:
      'Maintains a recursive Bayesian probability heatmap over hidden enemy locations via motion diffusion, 16-ray negative LOS clears, and acoustic/sonar updates — then fires wall-piercing Phase Rail-Beams right through brick cover at posterior peaks!',
    strength:
      'Dominates Fog / Blackout Radar and punishes slow ThreatMinimax fortresses hiding behind destructible bricks.',
    blindSpot:
      'Fragile (88 HP) with a 10-tick rail lock-on window — agile FlowField jukes and GreedyBlitz Nitro Rams punish missed shots.',
    concepts: ['Recursive Bayes Filter', 'Negative Observation', 'Wall-Piercing Hitscan', 'EMP Disruption'],
    mindRayLegend: [
      { color: '#FF0099', shape: 'tile', label: 'Posterior Belief Heatmap', desc: 'Live probability density of hidden enemy positions' },
      { color: '#FFE0F2', shape: 'line', label: 'Phase Sightline', desc: 'Wall-piercing rail preview aimed at target or posterior peak (P=%)' },
      { color: '#FF66CC', shape: 'marker', label: 'Sonar EMP Ring', desc: 'Expanding reveal/EMP shockwave radius when ping is primed' },
    ],
  },

  'greedy-blitz': {
    id: 'greedy-blitz',
    name: 'GreedyBlitz',
    codename: 'Overclock',
    paradigm: 'Greedy Reflex',
    color: '#FF6A00',
    badge: 'MAX',
    formula: 'target* = argmax_i [ w_hp(max − hp_i) + w_d(460 − d_i) ]',
    hullShape: 'brawler-tusks',
    radius: 16.0,
    stats: { hp: 125, speed: 170, sizePct: 74, burstPct: 88 },
    weapon: {
      id: 'vulcan',
      name: 'Twin Plasma Vulcan',
      badge: 'VULCAN',
      desc: 'Blistering 6-shots/sec alternating dual-barrel bolts (11 dmg, 10-round clip, rapid 11t regen, brick thermal splash). Unmatched close-range melt.',
    },
    special: {
      id: 'nitro-ram',
      name: 'Nitro Siege-Ram',
      shortLabel: 'RAM',
      cooldownSec: 7,
      desc: '1.0s blazing plasma plow at 1.75× speed (297 px/s): instantly pulverizes brick walls on chassis contact and slams enemies for 28 dmg + knockback!',
    },
    summary:
      'Pure zero-lookahead single-tick hill-climbing wrapped in a heavy turbo street-brawler. Scores wounded foes, Supply Drops, and Boss raids by immediate payoff, activates Nitro Siege-Ram to plow through bricks, and unleashes full-auto Vulcan fire.',
    strength:
      'Deletes fragile snipers and finishes wounded brawlers at insane tempo; shreds Boss HP bars with sustained Vulcan DPS.',
    blindSpot:
      'Myopic tunnel vision means it walks straight into Minimax Proximity Mines, MonteCarlo Flak, or steel pillars (classic slapstick BONK stun!).',
    concepts: ['Greedy Hill-Climbing', 'Myopic Utility', 'Sustained DPS', 'Brick Bulldozing'],
    mindRayLegend: [
      { color: '#FF6A00', shape: 'arrow', label: 'Target Lock Laser', desc: 'Direct sightline vector + live MELT X.Xs time-to-kill tag' },
      { color: '#FFE100', shape: 'tile', label: 'Nitro Ram Corridor', desc: 'Pulsing forward bulldoze lane highlighting bricks & prey when Ram is ready' },
      { color: '#FFF5CC', shape: 'marker', label: 'Blitz Target', desc: 'Highest immediate payoff enemy, core carrier, or power-up' },
    ],
  },

  'threat-minimax': {
    id: 'threat-minimax',
    name: 'ThreatMinimax',
    codename: 'Aegis Bastion',
    paradigm: 'Adversarial Minimax',
    color: '#FF1744',
    badge: 'MIN',
    formula: 'tile* = argmax_p [ U(p) − λ · max_threat Danger(p) ]',
    hullShape: 'siege-octagon',
    radius: 19.0,
    stats: { hp: 160, speed: 112, sizePct: 100, burstPct: 84 },
    weapon: {
      id: 'mortar',
      name: 'Siege Mortar Arc',
      badge: 'MORTAR',
      desc: 'High-arc ballistic shells lobbed directly OVER steel and brick walls (110–420px range, 46px blast, 34 bullseye / 18 splash dmg).',
    },
    special: {
      id: 'mine-drop',
      name: 'Proximity Mine',
      shortLabel: 'MINE',
      cooldownSec: 8,
      desc: 'Drops an armed area-denial mine (28px trigger, 52px blast, 32 dmg, up to 3 active) to seal flanking corners, KOTH hills, and CTF bases.',
    },
    summary:
      'A colossal octagonal fortress (r=19, 160 HP — nearly 2× FlowField’s width!) evaluating a 9×9 tactical minimax grid. Hugs emerald cover shadows while bombarding chokepoints over steel walls and mining flanking approaches.',
    strength:
      'Dominates KOTH hills, CTF base defense, and late-game storm circles by controlling space without ever exposing its hull.',
    blindSpot:
      'Slowest chassis (112 px/s) and giant hitbox make it prime prey for BayesHunter wall-piercing Rail-Beams and A* bank shots.',
    concepts: ['Adversarial Minimax', 'Indirect Artillery', 'Area Denial Mines', 'Safe-Pocket Geometry'],
    mindRayLegend: [
      { color: '#FF1744', shape: 'tile', label: 'Danger Corridors', desc: 'Tiles exposed to enemy aim cones, bullets, lava, or meteors' },
      { color: '#00FFB3', shape: 'tile', label: 'Safe Pockets', desc: 'Cover-shadowed tiles with minimal worst-case exposure' },
      { color: '#FFD700', shape: 'line', label: 'Mortar Arc & Mine Rings', desc: 'Parabolic over-wall shell arc, MINIMAX TRAP blast ring & mine triggers' },
    ],
  },
});

/**
 * Retrieve the educational + Overdrive archetype explainer for any strategy ID,
 * with a clean dynamic fallback for custom user-added strategies.
 * @param {string} strategyId
 * @param {Partial<import('../core/constants.js').StrategyManifest>} [manifest]
 * @returns {BrainExplainer}
 */
export function getBrainExplainer(strategyId, manifest) {
  if (BRAIN_EXPLAINERS[strategyId]) {
    return BRAIN_EXPLAINERS[strategyId];
  }
  const arch = ARCHETYPE_REGISTRY[strategyId] || STANDARD_ARCHETYPE;
  const wSpec = getWeaponSpec(arch.weaponId);
  const sSpec = getSpecialSpec(arch.specialId);

  return {
    id: strategyId,
    name: manifest?.name || strategyId,
    codename: arch.codename || 'Custom',
    paradigm: manifest?.paradigm || 'Custom Strategy',
    color: manifest?.color || arch.palette.primary || '#00F5FF',
    badge: 'BOT',
    formula: 'decide(obs, rng) -> TankAction',
    hullShape: arch.hullShape || 'classic',
    radius: arch.radius || 14,
    stats: {
      hp: arch.maxHp || 100,
      speed: arch.maxSpeed || 145,
      sizePct: Math.round(((arch.radius || 14) / 19) * 100),
      burstPct: 55,
    },
    weapon: {
      id: wSpec.id,
      name: wSpec.name,
      badge: wSpec.badge || 'CANNON',
      desc: `${wSpec.damage} dmg ballistic cannon (${wSpec.speed} px/s).`,
    },
    special: {
      id: sSpec?.id || null,
      name: sSpec?.name || 'None',
      shortLabel: sSpec?.shortLabel || '—',
      cooldownSec: sSpec ? Math.round(sSpec.cooldown / 30) : 0,
      desc: sSpec ? `Cooldown: ${Math.round(sSpec.cooldown / 30)}s.` : 'Standard parity chassis with no special ability.',
    },
    summary:
      manifest?.tagline ||
      'A custom pluggable strategy running inside the deterministic tankFlow sandbox.',
    strength: 'Executes under isolated per-tank PRNG streams with zero DOM coupling.',
    blindSpot: 'Depends on custom implementation; faults safely degrade to idle ticks.',
    concepts: ['Pluggable Strategy', 'Deterministic PRNG', 'Sandbox Isolation'],
    mindRayLegend: [
      {
        color: manifest?.color || '#00F5FF',
        shape: 'line',
        label: 'Mind-Ray Overlay',
        desc: 'Optional debug paths, tiles, cones, rings, vectors, and markers emitted by decide()',
      },
    ],
  };
}
