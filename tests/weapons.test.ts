import { describe, expect, it } from 'vitest';
import { findBankShot } from '../src/brains/ariadne';
import { BRAINS, getBrain } from '../src/brains';
import { CRATE } from '../src/engine/arena';
import { angleDiff, angleTo } from '../src/engine/geometry';
import { Match } from '../src/engine/match';
import type { Chassis, Entrant, Observation, WeaponKind } from '../src/engine/types';
import { CHASSIS, WEAPONS } from '../src/engine/weapons';
import { LeagueTable, playFixture, schedule, seedsFrom } from '../src/modes/league';
import { getPreset } from '../src/modes/presets';
import { Gunner, Idle, scripted } from './helpers';

const OPEN = { obstacleDensity: 0, zone: { enabled: false }, pickup: { interval: 100000 } };
const armed = (weapon: WeaponKind, base: Chassis = CHASSIS.tesla): Chassis => ({ ...base, weapon });

/** Aims at a world angle (or the first enemy) and fires whenever aligned. */
function turret(id: string, opts: { angle?: (obs: Observation) => number; range?: number; once?: boolean } = {}) {
  let fired = false;
  return scripted(id, (obs) => {
    const e = obs.enemies[0];
    const want = opts.angle ? opts.angle(obs) : e ? angleTo(obs.self, e) : obs.self.turret;
    const diff = angleDiff(obs.self.turret, want);
    const aligned = Math.abs(diff) < 0.005;
    const fire = aligned && !(opts.once && fired);
    if (fire) fired = true;
    return { aim: Math.max(-1, Math.min(1, diff / (obs.self.spec.turretTurnRate * 3))), fire, range: opts.range };
  });
}

/** Put tank i at (x, y), facing `heading`. */
function place(m: Match, i: number, x: number, y: number, heading = 0) {
  Object.assign(m.tanks[i], { x, y, heading, turret: heading });
}

const shooterVsIdle = (weapon: WeaponKind, shooter = turret('shooter'), config = {}) =>
  new Match({ seed: 1, entrants: [{ factory: shooter, chassis: armed(weapon) }, { factory: Idle }], config: { ...OPEN, ...config } });

describe('Weapons', () => {
  it('ricochet: Ariadne\'s bank-shot search agrees with the engine physics', () => {
    let bank: ReturnType<typeof findBankShot> = null;
    const Banker = scripted('banker', (obs) => {
      bank ??= findBankShot(obs, obs.enemies[0]);
      if (!bank) return {};
      const diff = angleDiff(obs.self.turret, bank.angle);
      return { aim: Math.max(-1, Math.min(1, diff / (obs.self.spec.turretTurnRate * 3))), fire: Math.abs(diff) < 0.003 };
    });
    const m = new Match({ seed: 1, entrants: [{ factory: Banker, chassis: CHASSIS.pathfinder }, { factory: Idle }], config: { ...OPEN, maxTicks: 240 } });
    // A wall column blocks the direct line; a horizontal wall below is the mirror.
    for (let r = 1; r <= 3; r++) m.setTile(4, r, 1);
    for (let c = 1; c <= 9; c++) m.setTile(c, 7, 1);
    place(m, 0, 1.5, 1.5);
    place(m, 1, 6.5, 2);
    m.run();
    expect(bank).not.toBeNull();
    expect(bank!.bounces).toBeGreaterThanOrEqual(1);
    expect(m.events.some((e) => e.type === 'bounce')).toBe(true);
    expect(m.events.some((e) => e.type === 'hit' && e.weapon === 'ricochet')).toBe(true);
  });

  it('ricochet: bounces at most twice, then dies on the next wall', () => {
    const m = shooterVsIdle('ricochet', turret('up', { angle: () => -Math.PI / 2, once: true }), { maxTicks: 200 });
    place(m, 1, 20.5, 12.5);
    m.run();
    expect(m.events.filter((e) => e.type === 'bounce')).toHaveLength(WEAPONS.ricochet.bounces!);
    expect(m.bullets).toHaveLength(0);
  });

  it('shotgun: one trigger pull, five pellets in a cone, short range', () => {
    const m = shooterVsIdle('shotgun', turret('sg', { once: true }), { maxTicks: 60 });
    place(m, 1, 4.5, 1.5);
    let pellets = 0;
    while (m.step()) pellets = Math.max(pellets, m.bullets.filter((b) => b.kind === 'pellet').length);
    expect(pellets).toBe(5);
    expect(m.tanks[0].stats.shots).toBe(5);
    expect(m.tanks[0].stats.hits).toBeGreaterThanOrEqual(3);
    // Out of range: nothing lands.
    const far = shooterVsIdle('shotgun', turret('sg2', { once: true }), { maxTicks: 90 });
    place(far, 1, 12.5, 1.5);
    far.run();
    expect(far.tanks[0].stats.hits).toBe(0);
  });

  it('homing: a missile fired 25° off target curves in and hits; a cannon shell does not', () => {
    const off = (obs: Observation) => angleTo(obs.self, obs.enemies[0]) + 0.45;
    const run = (weapon: WeaponKind) => {
      const m = shooterVsIdle(weapon, turret('off', { angle: off, once: true }), { maxTicks: 150 });
      place(m, 1, 9.5, 1.5);
      return m.run() && m.tanks[0].stats.hits;
    };
    expect(run('homing')).toBe(1);
    expect(run('cannon')).toBe(0);
  });

  it('laser: telegraphed charge, then an instant beam that stops at the first tank', () => {
    const m = shooterVsIdle('laser', turret('lz', { once: true }), { maxTicks: 60 });
    place(m, 1, 14.5, 1.5);
    let sawCharge = false;
    while (m.step()) if (m.tanks[0].charge > 0) sawCharge = true;
    const charge = m.events.find((e) => e.type === 'charge')!;
    const beam = m.events.find((e) => e.type === 'beam')!;
    expect(sawCharge).toBe(true);
    expect(beam.tick - charge.tick).toBe(WEAPONS.laser.charge);
    expect(beam).toMatchObject({ victim: 1 });
    expect(m.tanks[1].hp).toBeCloseTo(100 - WEAPONS.laser.damage, 6);
  });

  it('mortar: lobs over a wall, lands at the requested range, splash damage', () => {
    const m = shooterVsIdle('mortar', turret('mo', { range: 6, once: true }), { maxTicks: 90 });
    for (let r = 0; r < m.map.rows; r++) m.setTile(4, r, 1); // a full wall: no line of sight at all
    place(m, 0, 1.5, 3.5);
    place(m, 1, 7.5, 3.5);
    m.run();
    const blast = m.events.find((e) => e.type === 'blast')!;
    expect(blast.x).toBeCloseTo(7.5, 1);
    expect(m.events.some((e) => e.type === 'hit' && e.weapon === 'mortar' && e.victim === 1)).toBe(true);
  });

  it('flamethrower: burns at 1.5 tiles, cannot reach 4 tiles', () => {
    const run = (x: number) => {
      const m = shooterVsIdle('flamer', turret('fl'), { maxTicks: 60 });
      place(m, 1, x, 1.5);
      m.run();
      return m.tanks[0].stats.damageDealt;
    };
    expect(run(3.2)).toBeGreaterThan(10);
    expect(run(5.8)).toBe(0);
  });

  it('chaos cannon: rolls many different weapons', () => {
    const m = new Match({ seed: 3, entrants: [{ factory: turret('chaos'), chassis: CHASSIS.junker }, { factory: Idle }], config: { ...OPEN, maxTicks: 900 } });
    m.run();
    const kinds = new Set(m.events.flatMap((e) => (e.type === 'shot' ? [e.weapon] : [])));
    expect(kinds.size).toBeGreaterThanOrEqual(4);
  });

  it('frontal armour soaks hits on the nose, not on the tail', () => {
    const run = (turnAround: boolean) => {
      const m = new Match({ seed: 1, entrants: [{ factory: turret('g', { once: true }) }, { factory: Idle, chassis: CHASSIS.bulwark }], config: { ...OPEN, maxTicks: 120, bullet: { life: 200 } } });
      place(m, 1, 9.5, 1.5, turnAround ? 0 : Math.PI); // facing the shooter (PI) or away (0)
      m.run();
      return m.events.find((e) => e.type === 'hit')!;
    };
    const nose = run(false);
    const tail = run(true);
    expect(nose).toMatchObject({ armored: true });
    expect(nose.type === 'hit' && nose.damage).toBeCloseTo(20 * (1 - CHASSIS.bulwark.armor), 6);
    expect(tail).toMatchObject({ armored: false, damage: 20 });
  });
});

describe('Arena objects', () => {
  it('crates absorb shells, break, become floor, and brains see the new map', () => {
    let sawOpen = false;
    const Watcher = scripted('watcher', (obs) => {
      if (obs.map.walls[1 * obs.map.cols + 6] === 0 && obs.tick > 0) sawOpen = true;
      return {};
    });
    const m = new Match({ seed: 1, entrants: [{ factory: Gunner }, { factory: Watcher }], config: { ...OPEN, maxTicks: 600, bullet: { life: 200 } } });
    m.setTile(6, 1, CRATE);
    place(m, 1, 12.5, 1.5);
    m.run();
    const hits = m.events.filter((e) => e.type === 'crateHit');
    const brk = m.events.find((e) => e.type === 'crateBreak');
    expect(hits.length).toBe(1); // 40 HP crate, 20-damage shells: hit, then break
    expect(brk).toMatchObject({ tile: 1 * m.map.cols + 6 });
    expect(m.map.walls[1 * m.map.cols + 6]).toBe(0);
    expect(sawOpen).toBe(true);
    expect(m.tanks[1].alive).toBe(false); // ...and then the shells got through
  });

  it('EMP pickup jams nearby enemies: no thoughts, no shots, charge cancelled', () => {
    const m = new Match({ seed: 1, entrants: [{ factory: Idle }, { factory: Gunner }, { factory: Gunner }], config: { ...OPEN, maxTicks: 120 } });
    place(m, 1, 4.5, 1.5);
    m.pickups.push({ id: 99, x: 1.5, y: 1.5, kind: 'emp' });
    m.step();
    const emp = m.events.find((e) => e.type === 'emp')!;
    expect(emp).toMatchObject({ tank: 0 });
    expect(emp.type === 'emp' && emp.jammed).toEqual([1]); // tank 2 is far away
    const shotsDuringJam = () => m.events.filter((e) => e.type === 'shot' && e.tank === 1 && e.tick > 0 && e.tick < m.config.emp.jamTicks).length;
    while (m.tick < m.config.emp.jamTicks) m.step();
    expect(shotsDuringJam()).toBe(0);
    expect(m.tanks[1].thought?.state).toBe('JAMMED');
    m.step();
    m.step();
    m.step();
    expect(m.tanks[1].thought?.state).not.toBe('JAMMED');
  });
});

describe('Game modes', () => {
  it('King of the Hill: holding the centre alone wins', () => {
    const Camper = scripted('camper', (obs) => {
      const dx = obs.hill!.x - obs.self.x;
      const dy = obs.hill!.y - obs.self.y;
      const want = Math.atan2(dy, dx);
      const diff = angleDiff(obs.self.heading, want);
      return Math.hypot(dx, dy) < 0.5 ? {} : { turn: Math.max(-1, Math.min(1, diff / 0.3)), move: Math.abs(diff) < 0.4 ? 1 : 0 };
    });
    const m = new Match({ seed: 1, entrants: [{ factory: Camper }, { factory: Idle }], config: { ...OPEN, mode: 'koth', hill: { goal: 90 } } });
    const r = m.run();
    expect(r).toMatchObject({ reason: 'hill', winner: 0 });
    expect(r.tanks[0].score).toBe(90);
    expect(m.events.some((e) => e.type === 'hill' && e.holder === 0)).toBe(true);
  });

  it('Boss: a scaled-up Titan at the centre vs one team with no friendly fire', () => {
    const m = new Match({ seed: 1, entrants: [{ factory: Idle }, { factory: Gunner }, { factory: Gunner }, { factory: Gunner }], config: { ...OPEN, mode: 'boss' } });
    const boss = m.tanks[0];
    expect(boss.boss).toBe(true);
    expect(boss.spec.maxHp).toBe(Math.round(100 * m.config.boss.hpPerEnemy * 3));
    expect(boss.spec.radius).toBe(m.config.boss.radius);
    expect([boss.x, boss.y]).toEqual([12, 8]);
    expect(new Set(m.tanks.slice(1).map((t) => t.team)).size).toBe(1);
    const r = m.run();
    expect(m.events.filter((e) => e.type === 'hit').every((e) => e.type === 'hit' && e.victim === 0)).toBe(true);
    expect(r.winnerTeam).toBe(1);
  });

  it('every preset runs a full 7-brain match without errors', () => {
    for (const id of ['standard', 'koth', 'boss', 'royale', 'maze', 'crates', 'classic']) {
      const m = new Match({ seed: 3, entrants: BRAINS.map((factory) => ({ factory })), config: getPreset(id).config });
      const r = m.run();
      expect(m.events.filter((e) => e.type === 'brainError'), id).toEqual([]);
      expect(r.ticks, id).toBeGreaterThan(30);
    }
  });

  it('classic rules put every brain in the same v1 tank with the cannon', () => {
    const m = new Match({ seed: 1, entrants: BRAINS.map((factory) => ({ factory })), config: getPreset('classic').config });
    expect(new Set(m.tanks.map((t) => JSON.stringify(t.spec))).size).toBe(1);
    expect(m.tanks[0].spec.weapon).toBe('cannon');
  });
});

describe('Determinism with the v2 arsenal', () => {
  const eight = (): Entrant[] => [...BRAINS, getBrain('oracle')].map((factory) => ({ factory }));
  for (const rules of ['standard', 'koth', 'boss', 'crates']) {
    it(`8-tank ${rules}: identical events, frames and thoughts on replay`, () => {
      const play = () => {
        const m = new Match({ seed: 4242, entrants: eight(), config: getPreset(rules).config, record: true });
        const r = m.run();
        return { r, events: JSON.stringify(m.events), mid: JSON.stringify(m.frames[Math.floor(m.frames.length / 2)]) };
      };
      const a = play();
      const b = play();
      expect(a.r).toEqual(b.r);
      expect(a.events).toEqual(b.events);
      expect(a.mid).toEqual(b.mid);
      // Every weapon family actually fired in the standard match.
      if (rules === 'standard') for (const w of ['ricochet', 'shotgun', 'homing', 'mortar', 'flamer']) expect(a.events, w).toContain(`"weapon":"${w}"`);
    });
  }
});

describe('Balance smoke test', () => {
  it('no real brain dominates or collapses; Monkey stays at the bottom', () => {
    const ids = BRAINS.map((b) => b.id);
    const fixtures = schedule({ brainIds: ids, seeds: seedsFrom(1, 3), format: 'duel' });
    const table = new LeagueTable(ids, 'duel');
    for (const f of fixtures) table.add(f, playFixture(f, (id) => ({ factory: getBrain(id) })));
    for (const s of table.standings()) {
      if (s.id === 'monkey') expect(s.winRate).toBeLessThan(0.1);
      else {
        expect(s.winRate, s.id).toBeGreaterThan(0.3);
        expect(s.winRate, s.id).toBeLessThan(0.8);
      }
    }
  });
});

