/**
 * Data-driven Power-Up Registry & deterministic picker/applicator for tankFlow: OVERDRIVE.
 * Zero DOM dependencies.
 */

import {
  PICKUP_HASTE_TICKS,
  PICKUP_HEAL_AMOUNT,
  PICKUP_OVERCHARGE_TICKS,
  PICKUP_OVERDRIVE_HEAL_AMOUNT,
  PICKUP_SHIELD_AMOUNT,
} from './constants.js';

/**
 * @typedef {'heal' | 'overcharge' | 'shield' | 'haste' | 'mega-ammo'} PowerupKind
 */

/**
 * @typedef {object} PowerupSpec
 * @property {PowerupKind} id
 * @property {string} name
 * @property {string} shortLabel
 * @property {string} color
 * @property {number} weight
 * @property {string} description
 */

/** @type {Readonly<Record<PowerupKind, Readonly<PowerupSpec>>>} */
export const POWERUP_REGISTRY = Object.freeze({
  heal: Object.freeze({
    id: 'heal',
    name: 'Nano-Repair',
    shortLabel: `+${PICKUP_OVERDRIVE_HEAL_AMOUNT} HP`,
    color: '#10b981',
    weight: 30,
    description: `Instantly restores +${PICKUP_OVERDRIVE_HEAL_AMOUNT} hull HP.`,
  }),
  overcharge: Object.freeze({
    id: 'overcharge',
    name: 'Overdrive',
    shortLabel: 'OVERDRIVE',
    color: '#fbbf24',
    weight: 24,
    description: '6s of +35% weapon damage and 1.6x ammo regen.',
  }),
  shield: Object.freeze({
    id: 'shield',
    name: 'Aegis Dome',
    shortLabel: '+40 SHIELD',
    color: '#38bdf8',
    weight: 20,
    description: 'Grants +40 overshield HP that absorbs damage before hull HP.',
  }),
  haste: Object.freeze({
    id: 'haste',
    name: 'Turbo Core',
    shortLabel: 'HASTE',
    color: '#39FF14',
    weight: 16,
    description: '5s of +35% move/turn speed and halves remaining Special cooldown.',
  }),
  'mega-ammo': Object.freeze({
    id: 'mega-ammo',
    name: 'Apex Star',
    shortLabel: 'APEX STAR',
    color: '#FF00E5',
    weight: 10,
    description: 'Refills ammo, resets Special cooldown, and empowers next shot (+50% dmg + shockwave).',
  }),
});

/** @type {readonly PowerupKind[]} */
export const POWERUP_IDS = Object.freeze([
  'heal',
  'overcharge',
  'shield',
  'haste',
  'mega-ammo',
]);

/**
 * Look up a power-up specification by ID.
 * @param {string} kind
 * @returns {Readonly<PowerupSpec>}
 */
export function getPowerupSpec(kind) {
  return POWERUP_REGISTRY[/** @type {PowerupKind} */ (kind)] || POWERUP_REGISTRY.heal;
}

/**
 * Deterministically pick a power-up kind using weighted selection.
 * In parityClassic mode, restricts strictly to Round 1 heal (60%) / overcharge (40%).
 * @param {import('./constants.js').DeterministicRng} rng
 * @param {{ parityClassic?: boolean }} [options]
 * @returns {PowerupKind}
 */
export function pickPowerupKind(rng, options = {}) {
  if (options.parityClassic) {
    return rng.chance(0.6) ? 'heal' : 'overcharge';
  }
  let totalWeight = 0;
  for (let i = 0; i < POWERUP_IDS.length; i++) {
    totalWeight += POWERUP_REGISTRY[POWERUP_IDS[i]].weight;
  }
  let roll = rng.next() * totalWeight;
  for (let i = 0; i < POWERUP_IDS.length; i++) {
    const id = POWERUP_IDS[i];
    roll -= POWERUP_REGISTRY[id].weight;
    if (roll <= 0) return id;
  }
  return 'heal';
}

/**
 * Apply a collected power-up effect directly to a tank state object.
 * @param {any} tank
 * @param {PowerupKind} kind
 * @param {{ parityClassic?: boolean }} [options]
 * @returns {{ label: string, detail: Record<string, any> }}
 */
export function applyPowerupToTank(tank, kind, options = {}) {
  if (kind === 'heal') {
    const amount = options.parityClassic ? PICKUP_HEAL_AMOUNT : PICKUP_OVERDRIVE_HEAL_AMOUNT;
    const before = tank.hp;
    tank.hp = Math.min(tank.maxHp, tank.hp + amount);
    return {
      label: `+${Math.round(amount)} HP`,
      detail: { healed: tank.hp - before, amount },
    };
  }

  if (kind === 'overcharge') {
    tank.overchargeTicks = Math.max(tank.overchargeTicks || 0, PICKUP_OVERCHARGE_TICKS);
    return {
      label: 'OVERDRIVE',
      detail: { ticks: PICKUP_OVERCHARGE_TICKS },
    };
  }

  if (kind === 'shield') {
    const maxShield = Math.max(tank.maxShield || PICKUP_SHIELD_AMOUNT, PICKUP_SHIELD_AMOUNT);
    tank.maxShield = maxShield;
    tank.shield = Math.min(maxShield, (tank.shield || 0) + PICKUP_SHIELD_AMOUNT);
    return {
      label: '+40 SHIELD',
      detail: { shield: tank.shield, maxShield },
    };
  }

  if (kind === 'haste') {
    tank.hasteTicks = Math.max(tank.hasteTicks || 0, PICKUP_HASTE_TICKS);
    if (tank.specialCooldown > 0) {
      tank.specialCooldown = Math.floor(tank.specialCooldown * 0.5);
    }
    return {
      label: 'HASTE',
      detail: { ticks: PICKUP_HASTE_TICKS, specialCooldown: tank.specialCooldown },
    };
  }

  if (kind === 'mega-ammo') {
    tank.ammo = tank.maxAmmo;
    tank.ammoRegenCounter = 0;
    tank.specialCooldown = 0;
    tank.empoweredShots = Math.max(tank.empoweredShots || 0, 1);
    return {
      label: 'APEX STAR',
      detail: { ammo: tank.ammo, empoweredShots: tank.empoweredShots },
    };
  }

  return { label: kind, detail: {} };
}
