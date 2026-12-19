import { makeConfig, type ConfigOverrides } from '../engine/config';
import { mixSeed, Rng } from '../engine/rng';

/**
 * Mutators: stackable rule twists on top of any mode (from the Mindfield
 * "Overdrive" prototype, plus Glass Command's fog of war). A mode says what
 * you are trying to do; mutators change the physics you do it with.
 * Every mutator compiles to plain config, so (config, seed, entrants) still
 * fully determines a match and replay links stay exact.
 */
export type MutatorId = 'turbo' | 'frenzy' | 'lowg' | 'glass' | 'fog' | 'meteors';

export interface Mutator {
  id: MutatorId;
  name: string;
  /** Short badge text. */
  tag: string;
  icon: string;
  color: string;
  blurb: string;
}

export const MUTATORS: Mutator[] = [
  { id: 'turbo', name: 'Turbo', tag: 'TURBO', icon: '🏎', color: '#39ff14', blurb: 'Tanks drive 1.4× faster and turn 1.3× faster; shells fly 1.25× faster. Dodging gets easier, aiming gets harder.' },
  { id: 'frenzy', name: 'Ammo frenzy', tag: 'FRENZY', icon: '🔥', color: '#ffd700', blurb: 'Every weapon reloads twice as fast. Volume of fire beats precision.' },
  { id: 'lowg', name: 'Low-G shells', tag: 'LOW-G', icon: '🪐', color: '#00f5ff', blurb: 'Shells float: 0.7× speed, 1.6× range, and cannon shells and ricochet slugs gain 2 extra wall bounces. Corners become dangerous.' },
  { id: 'glass', name: 'Glass armour', tag: 'GLASS', icon: '🔪', color: '#ff0099', blurb: 'Every tank starts at 60% HP and every hit does 1.5× damage. One mistake and you are out.' },
  { id: 'fog', name: 'Fog of war', tag: 'FOG', icon: '🌫', color: '#bf00ff', blurb: 'Brains only see rivals within 5 tiles, or for a moment after a rival fires. Otherwise they chase a ghost: the last place they saw it.' },
  { id: 'meteors', name: 'Meteors', tag: 'METEORS', icon: '☄', color: '#ff3d00', blurb: 'Every 5 s, three telegraphed meteors hit the arena: 1.5 s warning, heavy damage to anyone inside, crates smashed.' },
];

export const MUTATOR_IDS = MUTATORS.map((m) => m.id);
export const getMutator = (id: string) => MUTATORS.find((m) => m.id === id);

/** Keep only known ids, deduplicated, in catalogue order (so links are canonical). */
export function normalizeMutators(ids: readonly string[] | string | null | undefined): MutatorId[] {
  const list = typeof ids === 'string' ? ids.split(',') : (ids ?? []);
  const set = new Set(list.map((s) => s.trim().toLowerCase()));
  return MUTATOR_IDS.filter((id) => set.has(id));
}

/** Chaos roll: two mutators picked from the seed (same seed, same chaos). */
export function chaosRoll(seed: number): MutatorId[] {
  const rng = new Rng(mixSeed(seed >>> 0, 'chaos-roll'));
  const pool = [...MUTATOR_IDS];
  const a = pool.splice(rng.int(0, pool.length - 1), 1)[0];
  const b = pool.splice(rng.int(0, pool.length - 1), 1)[0];
  return normalizeMutators([a, b]);
}

/** Layer mutators on top of a mode's config overrides. Stacked mutators multiply. */
export function withMutators(base: ConfigOverrides, ids: readonly string[]): ConfigOverrides {
  const list = normalizeMutators(ids);
  if (!list.length) return base;
  const full = makeConfig(base);
  const tune = { ...full.tune };
  let damageScale = full.damageScale;
  const out: ConfigOverrides = { ...base, mutators: list };
  for (const id of list) {
    switch (id) {
      case 'turbo':
        tune.speed *= 1.4;
        tune.turn *= 1.3;
        tune.bulletSpeed *= 1.25;
        break;
      case 'frenzy':
        tune.cooldown *= 0.5;
        break;
      case 'lowg':
        tune.bulletSpeed *= 0.7;
        tune.bulletLife *= 1.6;
        tune.extraBounces += 2;
        break;
      case 'glass':
        tune.hp *= 0.6;
        damageScale *= 1.5;
        break;
      case 'fog':
        out.fog = { ...full.fog, enabled: true };
        break;
      case 'meteors':
        out.meteors = { ...full.meteors, enabled: true };
        break;
    }
  }
  out.tune = tune;
  out.damageScale = damageScale;
  return out;
}
