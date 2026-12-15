/**
 * Data-driven Tank Archetype Registry for tankFlow: OVERDRIVE.
 * Maps each algorithmic paradigm to its asymmetric hull geometry, mobility,
 * signature weapon mode, special ability, and hyper-neon palette.
 * Zero DOM dependencies.
 */

import {
  TANK_AMMO_REGEN_TICKS,
  TANK_FIRE_COOLDOWN,
  TANK_MAX_AMMO,
  TANK_MAX_HP,
  TANK_MAX_SPEED,
  TANK_RADIUS,
  TANK_REVERSE_FACTOR,
  TANK_TURN_RATE,
  TANK_TURRET_RATE,
} from './constants.js';

/**
 * @typedef {object} ArchetypePalette
 * @property {string} primary
 * @property {string} core
 * @property {string} halo
 * @property {string} accent
 */

/**
 * @typedef {object} TankArchetype
 * @property {string} id
 * @property {string | null} strategyId
 * @property {string} codename
 * @property {string} hullShape
 * @property {number} radius
 * @property {number} maxHp
 * @property {number} maxSpeed
 * @property {number} reverseFactor
 * @property {number} turnRate
 * @property {number} turretRate
 * @property {number} maxAmmo
 * @property {number} fireCooldown
 * @property {number} ammoRegenTicks
 * @property {string} weaponId
 * @property {string | null} specialId
 * @property {number} specialCooldown
 * @property {number} armorReduction
 * @property {number} weaponDamageScale
 * @property {boolean} isBoss
 * @property {Readonly<ArchetypePalette>} palette
 */

/** @type {Readonly<TankArchetype>} */
export const STANDARD_ARCHETYPE = Object.freeze({
  id: 'standard',
  strategyId: null,
  codename: 'Standard',
  hullShape: 'classic',
  radius: TANK_RADIUS,
  maxHp: TANK_MAX_HP,
  maxSpeed: TANK_MAX_SPEED,
  reverseFactor: TANK_REVERSE_FACTOR,
  turnRate: TANK_TURN_RATE,
  turretRate: TANK_TURRET_RATE,
  maxAmmo: TANK_MAX_AMMO,
  fireCooldown: TANK_FIRE_COOLDOWN,
  ammoRegenTicks: TANK_AMMO_REGEN_TICKS,
  weaponId: 'standard',
  specialId: null,
  specialCooldown: 0,
  armorReduction: 0,
  weaponDamageScale: 1,
  isBoss: false,
  palette: Object.freeze({
    primary: '#38bdf8',
    core: '#e0f2fe',
    halo: '#0284c7',
    accent: '#7dd3fc',
  }),
});

/** @type {Readonly<Record<string, Readonly<TankArchetype>>>} */
export const ARCHETYPE_REGISTRY = Object.freeze({
  standard: STANDARD_ARCHETYPE,

  'a-star': Object.freeze({
    id: 'pathbreaker',
    strategyId: 'a-star',
    codename: 'Pathbreaker',
    hullShape: 'diamond-wedge',
    radius: 13.5,
    maxHp: 105,
    maxSpeed: 152,
    reverseFactor: 0.65,
    turnRate: 3.9,
    turretRate: 5.8,
    maxAmmo: 5,
    fireCooldown: 14,
    ammoRegenTicks: 22,
    weaponId: 'ricochet',
    specialId: 'blink',
    specialCooldown: 240,
    armorReduction: 0,
    weaponDamageScale: 1,
    isBoss: false,
    palette: Object.freeze({
      primary: '#00F5FF',
      core: '#E0FFFF',
      halo: '#0055FF',
      accent: '#66FFFF',
    }),
  }),

  'flow-field': Object.freeze({
    id: 'slipstream',
    strategyId: 'flow-field',
    codename: 'Slipstream',
    hullShape: 'delta-dart',
    radius: 10.5,
    maxHp: 78,
    maxSpeed: 198,
    reverseFactor: 0.72,
    turnRate: 5.6,
    turretRate: 6.8,
    maxAmmo: 6,
    fireCooldown: 13,
    ammoRegenTicks: 24,
    weaponId: 'homing',
    specialId: 'repulsor',
    specialCooldown: 210,
    armorReduction: 0,
    weaponDamageScale: 1,
    isBoss: false,
    palette: Object.freeze({
      primary: '#39FF14',
      core: '#EEFFDD',
      halo: '#00AA44',
      accent: '#CCFF00',
    }),
  }),

  'monte-carlo': Object.freeze({
    id: 'gambit',
    strategyId: 'monte-carlo',
    codename: 'Gambit',
    hullShape: 'hex-cruiser',
    radius: 15.0,
    maxHp: 112,
    maxSpeed: 142,
    reverseFactor: 0.65,
    turnRate: 3.7,
    turretRate: 5.2,
    maxAmmo: 4,
    fireCooldown: 18,
    ammoRegenTicks: 26,
    weaponId: 'spread',
    specialId: 'decoy',
    specialCooldown: 240,
    armorReduction: 0,
    weaponDamageScale: 1,
    isBoss: false,
    palette: Object.freeze({
      primary: '#BF00FF',
      core: '#F8DCFF',
      halo: '#6200EA',
      accent: '#FFD700',
    }),
  }),

  'bayes-hunter': Object.freeze({
    id: 'phantom-oracle',
    strategyId: 'bayes-hunter',
    codename: 'Phantom Oracle',
    hullShape: 'recon-strider',
    radius: 12.0,
    maxHp: 88,
    maxSpeed: 158,
    reverseFactor: 0.65,
    turnRate: 4.1,
    turretRate: 4.6,
    maxAmmo: 3,
    fireCooldown: 28,
    ammoRegenTicks: 34,
    weaponId: 'laser',
    specialId: 'sonar-emp',
    specialCooldown: 270,
    armorReduction: 0,
    weaponDamageScale: 1,
    isBoss: false,
    palette: Object.freeze({
      primary: '#FF0099',
      core: '#FFE0F2',
      halo: '#AA0066',
      accent: '#FF66CC',
    }),
  }),

  'greedy-blitz': Object.freeze({
    id: 'overclock',
    strategyId: 'greedy-blitz',
    codename: 'Overclock',
    hullShape: 'brawler-tusks',
    radius: 16.0,
    maxHp: 125,
    maxSpeed: 170,
    reverseFactor: 0.45,
    turnRate: 3.4,
    turretRate: 5.5,
    maxAmmo: 10,
    fireCooldown: 5,
    ammoRegenTicks: 11,
    weaponId: 'vulcan',
    specialId: 'nitro-ram',
    specialCooldown: 210,
    armorReduction: 0,
    weaponDamageScale: 1,
    isBoss: false,
    palette: Object.freeze({
      primary: '#FF6A00',
      core: '#FFF5CC',
      halo: '#CC2200',
      accent: '#FFE100',
    }),
  }),

  'threat-minimax': Object.freeze({
    id: 'aegis-bastion',
    strategyId: 'threat-minimax',
    codename: 'Aegis Bastion',
    hullShape: 'siege-octagon',
    radius: 19.0,
    maxHp: 160,
    maxSpeed: 112,
    reverseFactor: 0.60,
    turnRate: 2.7,
    turretRate: 4.4,
    maxAmmo: 4,
    fireCooldown: 26,
    ammoRegenTicks: 30,
    weaponId: 'mortar',
    specialId: 'mine-drop',
    specialCooldown: 240,
    armorReduction: 0,
    weaponDamageScale: 1,
    isBoss: false,
    palette: Object.freeze({
      primary: '#FF1744',
      core: '#FFE0E6',
      halo: '#990022',
      accent: '#00FFB3',
    }),
  }),
});

export const OVERDRIVE_ARCHETYPE_IDS = Object.freeze([
  'a-star',
  'flow-field',
  'monte-carlo',
  'bayes-hunter',
  'greedy-blitz',
  'threat-minimax',
]);

/**
 * Look up an immutable TankArchetype for a strategy ID.
 * Falls back cleanly to STANDARD_ARCHETYPE for custom bots or when parityClassic is true.
 * @param {string} strategyId
 * @param {{ parityClassic?: boolean }} [options]
 * @returns {Readonly<TankArchetype>}
 */
export function getArchetype(strategyId, options = {}) {
  if (options.parityClassic) {
    return STANDARD_ARCHETYPE;
  }
  return ARCHETYPE_REGISTRY[strategyId] || STANDARD_ARCHETYPE;
}

/**
 * Return a Boss Raid supercharged variant of a host archetype.
 * Scales radius to 28px dreadnought, HP to 120 * raiderCount, 15% armor,
 * 2x ammo capacity, 0.75x fire/regen cooldowns, and 1.3x weapon scale.
 * @param {Readonly<TankArchetype>} base
 * @param {number} raiderCount
 * @returns {Readonly<TankArchetype>}
 */
export function applyBossModifier(base, raiderCount) {
  const n = Math.max(1, Math.trunc(raiderCount));
  return Object.freeze({
    ...base,
    id: `boss-${base.id}`,
    codename: `Apex ${base.codename}`,
    hullShape: 'boss-dreadnought',
    radius: 28.0,
    maxHp: 120 * n,
    maxSpeed: 108,
    reverseFactor: 0.65,
    turnRate: 2.3,
    turretRate: 4.2,
    maxAmmo: Math.max(6, base.maxAmmo * 2),
    fireCooldown: Math.max(3, Math.round(base.fireCooldown * 0.75)),
    ammoRegenTicks: Math.max(4, Math.round(base.ammoRegenTicks * 0.75)),
    armorReduction: 0.15,
    weaponDamageScale: 1.3,
    isBoss: true,
    palette: base.palette,
  });
}

/**
 * List all 6 Overdrive built-in archetypes.
 * @returns {readonly Readonly<TankArchetype>[]}
 */
export function listOverdriveArchetypes() {
  return OVERDRIVE_ARCHETYPE_IDS.map((id) => ARCHETYPE_REGISTRY[id]);
}
