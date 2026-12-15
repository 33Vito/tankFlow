/**
 * Educational "How This Brain Thinks" + Round 2 OVERDRIVE Archetype & Weapon profiles.
 * Dynamically reads ALL chassis, weapon, and special stats from the core registries
 * (`ARCHETYPE_REGISTRY`, `WEAPON_REGISTRY`, `SPECIAL_REGISTRY`) — zero hard-coded
 * balance numbers in the UI layer.
 */

import { TICK_RATE } from '../core/constants.js';
import {
  ARCHETYPE_REGISTRY,
  STANDARD_ARCHETYPE,
  listOverdriveArchetypes,
} from '../core/archetypes.js';
import { getSpecialSpec, getWeaponSpec } from '../core/weapons.js';

/**
 * Format a numeric value cleanly (integers without decimals, halves with 1 decimal).
 * @param {number} n
 */
function fmtNum(n) {
  if (!Number.isFinite(n)) return '0';
  return Number.isInteger(n) ? String(n) : String(Number(n.toFixed(1)));
}

/**
 * Compute dynamic normalization ceilings across all 6 Overdrive archetypes
 * so stat bars always stay accurately scaled if balance numbers change.
 */
export function getArchetypeStatBounds() {
  const list = listOverdriveArchetypes();
  let minRadius = Infinity;
  let maxRadius = 1;
  let maxHp = 1;
  let maxSpeed = 1;
  let maxBurst = 1;

  for (const arch of list) {
    if (arch.radius < minRadius) minRadius = arch.radius;
    if (arch.radius > maxRadius) maxRadius = arch.radius;
    if (arch.maxHp > maxHp) maxHp = arch.maxHp;
    if (arch.maxSpeed > maxSpeed) maxSpeed = arch.maxSpeed;
    const w = getWeaponSpec(arch.weaponId);
    const b = estimateWeaponFirepower(w, arch);
    if (b > maxBurst) maxBurst = b;
  }

  return {
    minRadius: Number.isFinite(minRadius) ? minRadius : STANDARD_ARCHETYPE.radius,
    maxRadius,
    maxHp,
    maxSpeed,
    maxBurst,
  };
}

/**
 * Estimate a comparable relative firepower score purely from registry weapon + chassis fields.
 * @param {any} w
 * @param {any} arch
 */
function estimateWeaponFirepower(w, arch) {
  if (!w) return 20;
  const cdSec = Math.max(0.1, (arch.fireCooldown || 14) / TICK_RATE);
  let volleyDmg = w.damage || 20;
  if (w.id === 'ricochet') {
    volleyDmg = (w.damage || 20) + (w.bounceDamageBonus || 0) * Math.min(2, w.maxBounces || 1);
  } else if (w.id === 'homing') {
    volleyDmg = (w.damage || 13) * (w.projectilesPerShot || 2);
  } else if (w.id === 'spread') {
    volleyDmg = (w.damage || 9) * (w.projectilesPerShot || 5);
  } else if (w.id === 'mortar') {
    volleyDmg = w.bullseyeDamage || w.outerDamage || 30;
  } else if (w.id === 'laser') {
    volleyDmg = (w.damage || 36) * 1.15;
  }
  const dps = volleyDmg / cdSec;
  // Blend single-volley burst + sustained rate so rapid Vulcan and heavy Rail/Flak both read naturally
  return volleyDmg * 0.55 + Math.min(90, dps * 0.55);
}

/**
 * Build a live, registry-driven description for any weapon in WEAPON_REGISTRY.
 * @param {any} w
 * @param {any} arch
 * @returns {string}
 */
function buildWeaponDescription(w, arch) {
  const dmgScale = arch.weaponDamageScale || 1;
  const scaleDmg = (v) => fmtNum((v || 0) * dmgScale);

  if (w.id === 'ricochet') {
    const base = (w.damage || 20) * dmgScale;
    const bonus = (w.bounceDamageBonus || 0) * dmgScale;
    const bounces = w.maxBounces || 0;
    const peak = base + bonus * bounces;
    const brickMult = w.brickMultiplier && w.brickMultiplier !== 1 ? ` and ${fmtNum(w.brickMultiplier)}x brick breach damage` : '';
    return `${fmtNum(w.speed)} px/s prism bolts banking up to ${bounces}x off steel walls (${fmtNum(base)} dmg, +${fmtNum(bonus)}/bounce up to ${fmtNum(peak)})${brickMult}.`;
  }
  if (w.id === 'homing') {
    const count = w.projectilesPerShot || 2;
    const per = scaleDmg(w.damage);
    const total = scaleDmg((w.damage || 0) * count);
    return `Fires ${count} curving homing seekers (${count}x${per} = ${total} dmg, ${fmtNum(w.speed)} px/s, ${fmtNum(w.seekRange || w.range)}px lock) that bend around steel cover.`;
  }
  if (w.id === 'spread') {
    const pellets = w.projectilesPerShot || 5;
    const per = scaleDmg(w.damage);
    const maxVolley = scaleDmg((w.damage || 0) * pellets);
    const jpPct = Math.round((w.jackpotChance || 0) * 100);
    const jpPellets = w.jackpotPellets || pellets;
    const jpMax = scaleDmg((w.damage || 0) * jpPellets);
    const jpNote =
      jpPct > 0
        ? ` ${jpPct}% Jackpot roll fires a gold ${jpPellets}-pellet volley (${jpMax} max + shrapnel).`
        : '';
    return `${pellets}-pellet scatter blast (${per}/pellet, ${maxVolley} max, ${fmtNum(w.range)}px range) via isolated weapon PRNG.${jpNote}`;
  }
  if (w.id === 'laser') {
    const chargeSec = ((w.chargeTicks || 10) / TICK_RATE).toFixed(2);
    const full = scaleDmg(w.damage);
    const pierced = scaleDmg(w.piercedDamage || w.damage);
    const brickPierce = w.maxBrickPierce || 1;
    return `${w.chargeTicks || 10}-tick (${chargeSec}s) lock-on into an instant ${fmtNum(w.range)}px hitscan beam (${full} dmg; pierces ${brickPierce} brick at ${pierced} dmg and lined-up tanks).`;
  }
  if (w.id === 'vulcan') {
    const rps = (TICK_RATE / Math.max(1, arch.fireCooldown || 5)).toFixed(1);
    const per = scaleDmg(w.damage);
    const splash = w.brickSplashDamage ? ` + ${scaleDmg(w.brickSplashDamage)} brick splash` : '';
    return `Rapid ${rps} shots/s alternating dual-barrel bolts (${per} dmg, ${arch.maxAmmo}-round clip, ${fmtNum(w.speed)} px/s${splash}).`;
  }
  if (w.id === 'mortar') {
    const direct = scaleDmg(w.bullseyeDamage);
    const outer = scaleDmg(w.outerDamage);
    return `High-arc shells lobbed OVER steel and brick walls (${fmtNum(w.minRange)}-${fmtNum(w.maxRange)}px range, ${fmtNum(w.blastRadius)}px blast: ${direct} direct / ${outer} outer dmg).`;
  }
  return `${scaleDmg(w.damage)} dmg ballistic cannon (${fmtNum(w.speed)} px/s, ${fmtNum(w.range)}px range, ${arch.maxAmmo}-round clip).`;
}

/**
 * Build a live, registry-driven description for any special ability in SPECIAL_REGISTRY.
 * @param {any} s
 * @param {any} arch
 * @returns {string}
 */
function buildSpecialDescription(s, arch) {
  if (!s) {
    return 'Standard parity chassis with no cooldown special ability.';
  }
  const dmgScale = arch.weaponDamageScale || 1;
  if (s.id === 'blink') {
    return `Teleports up to ${fmtNum(s.maxDist)}px forward along its planned A* path onto the farthest walkable node, skipping choke fire.`;
  }
  if (s.id === 'repulsor') {
    return `Emits a ${fmtNum(s.radius)}px shockwave that reverses and hijacks incoming hostile projectiles (converting ownership) and knocks foes back.`;
  }
  if (s.id === 'decoy') {
    const durSec = fmtNum((s.ttl || 90) / TICK_RATE);
    return `Deploys ${s.count || 2} holographic ghost tanks along runner-up EV rollout branches for ${durSec}s to bait enemy aim and seekers.`;
  }
  if (s.id === 'sonar-emp') {
    const empSec = ((s.empDuration || 24) / TICK_RATE).toFixed(1);
    return `${fmtNum(s.revealRadius)}px fog-piercing sonar reveal spikes belief peaks to 100%, while enemies inside ${fmtNum(s.empRadius)}px suffer ${empSec}s EMP slow and charge interrupt.`;
  }
  if (s.id === 'nitro-ram') {
    const durSec = fmtNum((s.duration || 30) / TICK_RATE);
    const ramSpeed = Math.round((arch.maxSpeed || 170) * (s.speedMultiplier || 1.75));
    const ramDmg = Math.round((s.ramDamage || 28) * dmgScale);
    return `${durSec}s plasma plow at ${fmtNum(s.speedMultiplier)}x speed (${ramSpeed} px/s): shatters brick walls on contact and slams foes for ${ramDmg} dmg + knockback.`;
  }
  if (s.id === 'mine-drop') {
    const dmg = Math.round((s.damage || 32) * dmgScale);
    return `Drops an armed proximity mine (${fmtNum(s.triggerRadius)}px trigger, ${fmtNum(s.blastRadius)}px blast, ${dmg} dmg, max ${s.maxActivePerTank || 3} active) to lock down flanks.`;
  }
  const cdSec = fmtNum((arch.specialCooldown || s.cooldown || 0) / TICK_RATE);
  return `Signature tactical cooldown ability (${cdSec}s cooldown).`;
}

/**
 * Narrative CS paradigm & Mind-Ray explanations (strictly stat-free prose;
 * all numeric specs are injected live from the core registries).
 */
const ARCHETYPE_PROFILES = Object.freeze({
  'a-star': {
    name: 'A-Star',
    paradigm: 'Heuristic Search',
    badge: 'A*',
    formula: 'f(n) = g(n) + h(n)  |  r = d - 2(d.n)n',
    summary:
      'Runs weighted A* graph search across the arena grid while solving specular 1- and 2-bounce steel wall reflections around cover. It assigns destructible bricks a finite breach cost so it carves shortcuts whenever detouring takes longer, and fires Waypoint Blink along its optimal path to cross choke points cleanly. Its Mind-Ray overlay draws the searched open/closed frontier, the planned waypoint ribbon, and electric ricochet reflection traces with B1/B2 bounce diamonds.',
    strength:
      'Punishes pillar campers and fortified bastions with geometric bank shots while rotating cleanly through mazes, portals, and shifting hills.',
    blindSpot:
      'Pressured in wide-open arenas by fast curving seeker swarms where few steel faces exist for multi-bounce angles.',
    concepts: ['A* Graph Search', 'Specular Reflection', 'Weighted Breaching', 'Waypoint Teleport'],
    mindRayLegend: (pal) => [
      {
        color: pal.primary,
        shape: 'line',
        label: 'Planned Route & Prism Bank',
        desc: 'Lowest-cost path plus multi-bounce ricochet trace with B1/B2 reflection nodes',
      },
      {
        color: pal.accent,
        shape: 'tile',
        label: 'Explored & Frontier',
        desc: 'Closed search cells (dim) and open-set frontier brackets (bright)',
      },
      {
        color: pal.core,
        shape: 'marker',
        label: 'BANK KILL / BREACH',
        desc: 'Solved reflection kill angle or brick cell marked for demolition',
      },
    ],
  },

  'flow-field': {
    name: 'FlowField',
    paradigm: 'Potential Fields',
    badge: '∇U',
    formula: 'F_net = F_goal + F_orbit - Sum grad(U_repel)',
    summary:
      'Skips discrete grid planning entirely and sums continuous virtual attraction, tangential orbit, and threat-repulsion vectors every tick on the smallest, quickest chassis in the arena. It fires twin Vector Seekers that run mini potential-field steering to curve around steel blocks, and fires Repulsor Pulse to hijack incoming volleys back at attackers. Its Mind-Ray overlay projects live red repulsion arrows, green slipstream orbit curves, dual predicted seeker splines, and the Repulsor deflect dome.',
    strength:
      'Evades telegraphed artillery and charged beams with ease, hijacks rapid-fire salvos with Repulsor Pulse, and excels at objective runs.',
    blindSpot:
      'Lightest armor pool on the roster; point-blank flak spreads and unexpected bank shots punish cornered saddle points.',
    concepts: ['Potential Fields', 'Curved Homing', 'Projectile Hijack', 'Vector Surfing'],
    mindRayLegend: (pal) => [
      {
        color: pal.primary,
        shape: 'line',
        label: 'Seeker Splines & Orbit',
        desc: 'Dual predicted homing missile curves plus slipstream orbit vector',
      },
      {
        color: '#FF1744',
        shape: 'arrow',
        label: 'Repulsive Forces',
        desc: 'Live push vectors away from incoming shells, mines, and lava pits',
      },
      {
        color: pal.accent,
        shape: 'marker',
        label: 'Repulsor Deflect Dome',
        desc: 'Pulse hijack perimeter shown when hostile projectiles enter range',
      },
    ],
  },

  'monte-carlo': {
    name: 'MonteCarlo',
    paradigm: 'Stochastic Rollout',
    badge: 'MC',
    formula: 'a* = argmax_a E[R(s_0..s_K | a)]',
    summary:
      'Simulates seeded kinematic rollouts ahead in time on its isolated PRNG stream, scoring wall clearance, dodging, hazards, and firing angles to pick the highest expected-value maneuver. Rather than discarding its runner-up futures, it materializes holographic Quantum Decoys along those branches while closing into devastating Stochastic Flak range. Its Mind-Ray overlay fans red-to-green EV rollout branches, dashed gold decoy trajectories, and a translucent Flak E[DMG] scatter cone.',
    strength:
      'Melts agile darts and brawlers at close quarters, baits sniper lock-ons with decoys, and thrives in chaotic multi-bot firefights.',
    blindSpot:
      'Short scatter range and finite rollout horizon leave it exposed to long-range indirect artillery and wall-piercing beams.',
    concepts: ['Monte Carlo Rollout', 'Expected Value', 'Isolated Weapon PRNG', 'Holographic Bait'],
    mindRayLegend: (pal) => [
      {
        color: '#39FF14',
        shape: 'line',
        label: 'EV Rollout Fan',
        desc: 'Scarlet (lethal) to neon-lime (optimal) sampled kinematic futures',
      },
      {
        color: pal.accent,
        shape: 'line',
        label: 'Decoy Branches',
        desc: 'Dashed electric gold trajectories where Quantum Decoys deploy',
      },
      {
        color: pal.primary,
        shape: 'tile',
        label: 'Flak E[DMG] Cone',
        desc: 'Translucent scatter wedge showing expected burst damage on target',
      },
    ],
  },

  'bayes-hunter': {
    name: 'BayesHunter',
    paradigm: 'Bayesian Inference',
    badge: 'P(x)',
    formula: 'P(x_t | z_1:t) ~ P(z_t | x_t) Sum P(x_t | x_{t-1}) P(x_{t-1})',
    summary:
      'Maintains a recursive Bayesian posterior grid over unseen enemies using motion diffusion, negative line-of-sight ray clearing, and acoustic or sonar updates. Once belief density spikes behind cover, it locks on and fires wall-piercing Phase Rail-Beams directly through brick barriers, backed up by a fog-piercing Sonar EMP Ping. Its Mind-Ray overlay illuminates the glowing probability heatmap, the piercing rail sightline with posterior confidence, and the Sonar EMP ring.',
    strength:
      'Rules fog-of-war and Blackout Radar matches while dismantling slow fortified hulls hiding behind destructible bricks.',
    blindSpot:
      'Delicate chassis with a visible beam charge telegraph; fast flankers and full-throttle rams punish missed rail locks.',
    concepts: ['Recursive Bayes Filter', 'Negative Observation', 'Wall-Piercing Hitscan', 'EMP Disruption'],
    mindRayLegend: (pal) => [
      {
        color: pal.primary,
        shape: 'tile',
        label: 'Posterior Belief Heatmap',
        desc: 'Live probability density over occluded and fog-hidden enemy cells',
      },
      {
        color: pal.core,
        shape: 'line',
        label: 'Phase Rail Sightline',
        desc: 'Wall-piercing laser lock aimed at direct targets or belief peaks',
      },
      {
        color: pal.accent,
        shape: 'marker',
        label: 'Sonar EMP Ring',
        desc: 'Reveal and EMP disruption perimeter when the ping is primed',
      },
    ],
  },

  'greedy-blitz': {
    name: 'GreedyBlitz',
    paradigm: 'Greedy Reflex',
    badge: 'MAX',
    formula: 'target* = argmax_i [ w_hp(max - hp_i) + w_d(D - d_i) ]',
    summary:
      'Executes pure zero-lookahead single-tick hill-climbing on a heavy street-brawler hull, locking onto whichever wounded foe, pickup, or objective offers the largest instant payoff. It ignites Nitro Siege-Ram to plow straight through brick barricades and overwhelms targets with full-auto Twin Plasma Vulcan fire. Its Mind-Ray overlay flashes a direct target-lock vector with live MELT time-to-kill estimates and a pulsing forward Nitro Ram bulldoze corridor.',
    strength:
      'Finishes wounded fighters at relentless tempo, collapses snipers quickly, and pours top sustained DPS into Boss health bars.',
    blindSpot:
      'Myopic tunnel vision leads it directly into armed proximity mines, flak ambushes, and steel-pillar bonk stuns.',
    concepts: ['Greedy Hill-Climbing', 'Myopic Utility', 'Sustained DPS', 'Brick Bulldozing'],
    mindRayLegend: (pal) => [
      {
        color: pal.primary,
        shape: 'arrow',
        label: 'Target Lock & MELT Tag',
        desc: 'Direct pursuit sightline plus estimated Vulcan time-to-kill readout',
      },
      {
        color: pal.accent,
        shape: 'tile',
        label: 'Nitro Ram Corridor',
        desc: 'Forward bulldoze lane highlighting breachable bricks and prey',
      },
      {
        color: pal.core,
        shape: 'marker',
        label: 'Blitz Payoff Marker',
        desc: 'Highest immediate-reward enemy, core carrier, or supply crate',
      },
    ],
  },

  'threat-minimax': {
    name: 'ThreatMinimax',
    paradigm: 'Adversarial Minimax',
    badge: 'MIN',
    formula: 'tile* = argmax_p [ U(p) - lambda * max_threat Danger(p) ]',
    summary:
      'Commands the largest, heaviest armored bastion on the field by scoring a local adversarial minimax grid that minimizes worst-case exposure to enemy firing lines, bullets, and hazards. From emerald cover pockets, it lobs Siege Mortar shells directly over solid steel walls and seeds Proximity Mines across flanking routes. Its Mind-Ray overlay contrasts scarlet danger corridors against emerald safe pockets alongside parabolic mortar arcs, blast target rings, and mine trigger zones.',
    strength:
      'Anchors King of the Hill zones, CTF bases, and shrinking storm endgames by projecting lethal fire without exposing its hull.',
    blindSpot:
      'Slowest top speed and widest hitbox make it vulnerable to wall-piercing rail beams and multi-bounce bank shots.',
    concepts: ['Adversarial Minimax', 'Indirect Artillery', 'Area Denial Mines', 'Safe-Pocket Geometry'],
    mindRayLegend: (pal) => [
      {
        color: pal.primary,
        shape: 'tile',
        label: 'Danger Corridors',
        desc: 'Grid tiles exposed to enemy sightlines, shells, lava, or meteors',
      },
      {
        color: pal.accent,
        shape: 'tile',
        label: 'Safe Pockets',
        desc: 'Cover-shadowed cells with minimal worst-case incoming threat',
      },
      {
        color: '#FFD700',
        shape: 'line',
        label: 'Mortar Arc & Mine Rings',
        desc: 'Parabolic over-wall shell path, blast target ring, and mine triggers',
      },
    ],
  },
});

/**
 * Retrieve a fully registry-driven Overdrive Archetype & CS explainer for any strategy ID.
 * Reads live chassis, weapon, and special numbers from the core registries on every call
 * so simulation balance updates are reflected immediately without any UI edits.
 *
 * @param {string} strategyId
 * @param {Partial<import('../core/constants.js').StrategyManifest>} [manifest]
 * @param {{ parityClassic?: boolean, liveTank?: any }} [options]
 */
export function getBrainExplainer(strategyId, manifest, options = {}) {
  const parityClassic = Boolean(options.parityClassic);
  const liveTank = options.liveTank || null;
  const baseArch = ARCHETYPE_REGISTRY[strategyId] || STANDARD_ARCHETYPE;
  const activeArch = parityClassic ? STANDARD_ARCHETYPE : baseArch;
  const profile = ARCHETYPE_PROFILES[strategyId] || null;
  const bounds = getArchetypeStatBounds();

  const radius = liveTank?.radius ?? activeArch.radius;
  const maxHp = liveTank?.maxHp ?? activeArch.maxHp;
  const maxSpeed = liveTank?.maxSpeed ?? activeArch.maxSpeed;
  const maxAmmo = liveTank?.maxAmmo ?? activeArch.maxAmmo;
  const fireCooldown = activeArch.fireCooldown;
  const weaponId = liveTank?.weaponId ?? activeArch.weaponId;
  const specialId = liveTank ? liveTank.specialId : activeArch.specialId;
  const specialCooldown = liveTank?.specialMaxCooldown ?? activeArch.specialCooldown;
  const hullShape = liveTank?.hullShape ?? activeArch.hullShape;
  const isBoss = Boolean(liveTank?.isBoss);

  const wSpec = getWeaponSpec(weaponId);
  const sSpec = getSpecialSpec(specialId);
  const pal =
    parityClassic && liveTank?.color
      ? { primary: liveTank.color, core: '#FFFFFF', halo: liveTank.color, accent: liveTank.color }
      : activeArch.palette || STANDARD_ARCHETYPE.palette;

  const effectiveArchForDesc = {
    ...activeArch,
    radius,
    maxHp,
    maxSpeed,
    maxAmmo,
    fireCooldown,
    specialCooldown,
    weaponDamageScale: liveTank?.weaponDamageScale ?? activeArch.weaponDamageScale ?? 1,
  };

  const rawBurst = estimateWeaponFirepower(wSpec, effectiveArchForDesc);
  const burstPct = Math.max(12, Math.min(100, Math.round((rawBurst / Math.max(1, bounds.maxBurst)) * 100)));
  const sizePct = Math.max(12, Math.min(100, Math.round((radius / Math.max(1, bounds.maxRadius)) * 100)));
  const hpPct = Math.max(12, Math.min(100, Math.round((maxHp / Math.max(1, bounds.maxHp)) * 100)));
  const speedPct = Math.max(12, Math.min(100, Math.round((maxSpeed / Math.max(1, bounds.maxSpeed)) * 100)));

  const color = manifest?.color && parityClassic ? manifest.color : pal.primary || '#00F5FF';
  const cdTicks = specialCooldown || sSpec?.cooldown || 0;
  const cooldownSec = sSpec && cdTicks > 0 ? Number((cdTicks / TICK_RATE).toFixed(1)) : 0;

  return {
    id: strategyId,
    name: profile?.name || manifest?.name || strategyId,
    codename: isBoss
      ? `Apex ${baseArch.codename}`
      : parityClassic
        ? `${baseArch.codename} (Classic Parity)`
        : activeArch.codename || 'Custom',
    paradigm: profile?.paradigm || manifest?.paradigm || 'Custom Strategy',
    color,
    palette: pal,
    badge: profile?.badge || 'BOT',
    formula: profile?.formula || 'decide(obs, rng) -> TankAction',
    hullShape,
    radius,
    isBoss,
    parityClassic,
    stats: {
      hp: Math.round(maxHp),
      armorPct: Math.round(((liveTank?.armorReduction ?? activeArch.armorReduction ?? 0)) * 100),
      speed: Math.round(maxSpeed),
      radius,
      maxAmmo,
      fireCooldown,
      sizePct,
      hpPct,
      speedPct,
      burstPct,
    },
    weapon: {
      id: wSpec.id,
      name: wSpec.name,
      badge: wSpec.badge || 'CANNON',
      desc: buildWeaponDescription(wSpec, effectiveArchForDesc),
    },
    special: {
      id: sSpec?.id || null,
      name: sSpec?.name || 'None',
      shortLabel: sSpec?.shortLabel || 'NONE',
      cooldownSec,
      desc: buildSpecialDescription(sSpec, effectiveArchForDesc),
    },
    summary:
      profile?.summary ||
      manifest?.tagline ||
      'A custom pluggable strategy running inside the deterministic tankFlow sandbox with full Mind-Ray instrumentation.',
    strength:
      profile?.strength ||
      'Executes under isolated per-tank PRNG streams with zero DOM coupling.',
    blindSpot:
      profile?.blindSpot ||
      'Depends on custom implementation; faults safely degrade to idle ticks.',
    concepts: profile?.concepts || ['Pluggable Strategy', 'Deterministic PRNG', 'Sandbox Isolation'],
    mindRayLegend: profile
      ? profile.mindRayLegend(pal)
      : [
          {
            color,
            shape: 'line',
            label: 'Mind-Ray Overlay',
            desc: 'Optional debug paths, tiles, cones, rings, vectors, and markers emitted by decide()',
          },
        ],
  };
}
