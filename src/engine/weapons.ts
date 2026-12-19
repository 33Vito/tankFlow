import type { ArenaConfig } from './config';
import type { Chassis, ProjectileKind, WeaponKind } from './types';

/**
 * v2 arsenal. Every number that shapes a weapon lives here (tiles and ticks,
 * 30 ticks = 1 s). Weapons are part of the simulation, so they are fully
 * deterministic; the renderer only *reads* what they did.
 */
export interface WeaponSpec {
  kind: WeaponKind;
  name: string;
  /** One-line description for the Field Guide and mind cards. */
  blurb: string;
  /** Ticks between shots (for lasers: after the beam fires). */
  cooldown: number;
  projectile: ProjectileKind | 'beam' | 'random';
  /** Tiles per tick (mortar: horizontal speed). */
  speed: number;
  damage: number;
  /** Projectile lifetime in ticks. */
  life: number;
  radius: number;
  /** Shotgun: pellets per shot and total cone (radians). Flamer: random jitter per flame. */
  pellets?: number;
  spread?: number;
  /** Ricochet: wall bounces before the shell dies. */
  bounces?: number;
  /** Homing: max turn per tick (radians) and lock-on cone half-angle. */
  homingTurn?: number;
  lockCone?: number;
  /** Mortar / missile: blast radius (damage falls off to 50% at the edge). */
  splash?: number;
  /** Mortar: allowed range (tiles). */
  minRange?: number;
  maxRange?: number;
  /** Laser: charge-up ticks (telegraphed), max beam length, turret slow-down while charging. */
  charge?: number;
  range?: number;
  chargeTurretFactor?: number;
}

export const WEAPONS: Record<WeaponKind, WeaponSpec> = {
  cannon: {
    kind: 'cannon',
    name: 'Cannon',
    blurb: 'The v1 standard shell. Straight, reliable, honest.',
    cooldown: 24,
    projectile: 'shell',
    speed: 0.3,
    damage: 20,
    life: 60,
    radius: 0.08,
  },
  ricochet: {
    kind: 'ricochet',
    name: 'Ricochet rail',
    blurb: 'Fast slugs that bounce off walls twice. Geometry turns cover into a firing line: bank shots around corners.',
    cooldown: 21,
    projectile: 'ricochet',
    speed: 0.36,
    damage: 17,
    life: 80,
    radius: 0.07,
    bounces: 2,
  },
  shotgun: {
    kind: 'shotgun',
    name: 'Scattergun',
    blurb: 'Five pellets in a 20° cone. Devastating up close, harmless beyond five tiles.',
    cooldown: 40,
    projectile: 'pellet',
    speed: 0.32,
    damage: 8,
    life: 18,
    radius: 0.07,
    pellets: 5,
    spread: 0.36,
  },
  homing: {
    kind: 'homing',
    name: 'Swarm missiles',
    blurb: 'Slow missiles that steer toward the nearest enemy in front of them, like a little potential field of their own.',
    cooldown: 44,
    projectile: 'missile',
    speed: 0.17,
    damage: 17,
    life: 110,
    radius: 0.1,
    homingTurn: 0.04,
    lockCone: 1.2,
    splash: 0.5,
  },
  laser: {
    kind: 'laser',
    name: 'Charge lance',
    blurb: 'Charges for half a second (everyone can see the red line), then a hitscan beam. Predict, commit, fire.',
    cooldown: 56,
    projectile: 'beam',
    speed: 0,
    damage: 26,
    life: 0,
    radius: 0.06,
    charge: 15,
    range: 15,
    chargeTurretFactor: 0.3,
  },
  mortar: {
    kind: 'mortar',
    name: 'Mortar',
    blurb: 'Lobs shells over walls to a chosen range (2.5 to 10 tiles). Splash damage, but the landing point is telegraphed.',
    cooldown: 46,
    projectile: 'mortar',
    speed: 0.2,
    damage: 26,
    life: 0,
    radius: 0.12,
    splash: 1.25,
    minRange: 2.5,
    maxRange: 10,
  },
  flamer: {
    kind: 'flamer',
    name: 'Flamethrower',
    blurb: 'A roaring short-range stream. Two-and-a-half tiles of pure anger.',
    cooldown: 3,
    projectile: 'flame',
    speed: 0.17,
    damage: 3.6,
    life: 16,
    radius: 0.16,
    spread: 0.22,
  },
  chaos: {
    kind: 'chaos',
    name: 'Chaos cannon',
    blurb: 'Every shot is a random weapon. Sometimes a missile. Sometimes a flame. Mostly regret.',
    cooldown: 30,
    projectile: 'random',
    speed: 0,
    damage: 0,
    life: 0,
    radius: 0.08,
  },
};

/** The weapons the chaos cannon draws from. */
export const CHAOS_POOL: WeaponKind[] = ['cannon', 'ricochet', 'shotgun', 'homing', 'mortar', 'flamer'];

/** Effective weapon spec under the given rules (the cannon follows config.bullet so v1 presets keep working). */
export function weaponFor(kind: WeaponKind, config: ArenaConfig): WeaponSpec {
  const base = WEAPONS[kind];
  const w = kind !== 'cannon' ? base : { ...base, speed: config.bullet.speed, damage: config.bullet.damage, life: config.bullet.life, radius: config.bullet.radius, cooldown: config.tank.fireCooldown };
  const t = config.tune;
  if (!t || (t.cooldown === 1 && t.bulletSpeed === 1 && t.bulletLife === 1 && t.extraBounces === 0)) return w;
  // Mutators: same weapon, retuned. Brains read this too, so their aim stays honest.
  const bounces = w.projectile === 'shell' || w.projectile === 'ricochet' ? (w.bounces ?? 0) + t.extraBounces : w.bounces;
  return {
    ...w,
    cooldown: Math.max(4, Math.round(w.cooldown * t.cooldown)),
    speed: w.speed * t.bulletSpeed,
    life: Math.round(w.life * t.bulletLife),
    bounces,
  };
}

/** The v1 tank, built from the rulebook (so presets that change config.tank still apply). */
export function standardChassis(config: ArenaConfig): Chassis {
  const t = config.tank;
  return { name: 'Standard', radius: t.radius, maxSpeed: t.maxSpeed, turnRate: t.turnRate, turretTurnRate: t.turretTurnRate, maxHp: t.maxHp, armor: 0, weapon: 'cannon' };
}

// ---------------------------------------------------------------------------
// The garage: one chassis per brain. Sizes are hitboxes (radius in tiles).
// ---------------------------------------------------------------------------

export const CHASSIS = {
  /** Ariadne: light, fast scout. Small hitbox, thin armour. */
  pathfinder: { name: 'Pathfinder', radius: 0.3, maxSpeed: 0.09, turnRate: 0.12, turretTurnRate: 0.17, maxHp: 95, armor: 0, weapon: 'ricochet' },
  /** Sentinel: a slow, wide brick with a reinforced nose. */
  bulwark: { name: 'Bulwark', radius: 0.46, maxSpeed: 0.066, turnRate: 0.075, turretTurnRate: 0.13, maxHp: 125, armor: 0.3, weapon: 'shotgun' },
  /** Magnet: medium hover tank. */
  tesla: { name: 'Tesla', radius: 0.36, maxSpeed: 0.078, turnRate: 0.1, turretTurnRate: 0.14, maxHp: 100, armor: 0, weapon: 'homing' },
  /** Oracle: a sniper platform. */
  seer: { name: 'Seer', radius: 0.34, maxSpeed: 0.072, turnRate: 0.09, turretTurnRate: 0.15, maxHp: 90, armor: 0.1, weapon: 'laser' },
  /** Darwin: artillery. Light armour, no direct fire at all. */
  mutant: { name: 'Mutant', radius: 0.36, maxSpeed: 0.074, turnRate: 0.095, turretTurnRate: 0.14, maxHp: 90, armor: 0, weapon: 'mortar' },
  /** Vendetta: a heavy brawler that has to get close. */
  berserker: { name: 'Berserker', radius: 0.4, maxSpeed: 0.09, turnRate: 0.1, turretTurnRate: 0.16, maxHp: 130, armor: 0.3, weapon: 'flamer' },
  /** Monkey: scrap metal. */
  junker: { name: 'Junker', radius: 0.38, maxSpeed: 0.07, turnRate: 0.09, turretTurnRate: 0.14, maxHp: 90, armor: 0, weapon: 'chaos' },
} satisfies Record<string, Chassis>;

/** Projectile speed a brain should lead its shots with (0 for hitscan / indirect). */
export function leadSpeed(kind: WeaponKind, config: ArenaConfig): number {
  const w = weaponFor(kind, config);
  return w.projectile === 'beam' ? 0 : w.speed;
}
