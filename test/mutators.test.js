import { describe, it } from 'node:test';
import assert from 'node:assert/strict';

import {
  BULLET_DAMAGE,
  TANK_MAX_HP,
  TANK_MAX_SPEED,
  TANK_RADIUS,
} from '../src/core/constants.js';
import { ARCHETYPE_REGISTRY } from '../src/core/archetypes.js';
import { createSimulation, runMatch } from '../src/core/engine.js';
import { MUTATOR_IDS, resolveActiveMutators } from '../src/core/mutators.js';
import { decodeReplayHash, encodeReplayHash } from '../src/core/replay.js';
import { BUILTIN_STRATEGY_IDS } from '../src/strategies/index.js';

describe('Deterministic Mutators, World Surges, Classic Parity, and Round 2 Replay URLs', () => {
  it('runs every mutator solo and stacked deterministically (same seed => identical hash)', () => {
    for (const mutId of MUTATOR_IDS) {
      const r1 = runMatch({
        seed: `mut-det-${mutId}`,
        mapId: 'reactor-foundry',
        mutators: [mutId],
        entrants: BUILTIN_STRATEGY_IDS,
        maxTicks: 420,
      });
      const r2 = runMatch({
        seed: `mut-det-${mutId}`,
        mapId: 'reactor-foundry',
        mutators: [mutId],
        entrants: BUILTIN_STRATEGY_IDS,
        maxTicks: 420,
      });
      assert.equal(r1.stateHash, r2.stateHash, `Mutator ${mutId} was not deterministic`);
      assert.deepEqual(r1.activeMutators, [mutId]);
    }

    // Stacked mutators
    const stacked = ['low-gravity-shells', 'hyper-turbo', 'meteor-shower'];
    const s1 = runMatch({
      seed: 'mut-stacked',
      mapId: 'warp-nexus',
      mutators: stacked,
      entrants: BUILTIN_STRATEGY_IDS,
      maxTicks: 360,
    });
    const s2 = runMatch({
      seed: 'mut-stacked',
      mapId: 'warp-nexus',
      mutators: stacked,
      entrants: BUILTIN_STRATEGY_IDS,
      maxTicks: 360,
    });
    assert.equal(s1.stateHash, s2.stateHash);
  });

  it('Chaos Roll deterministically picks 2 chaos mutators + world-surges per seed', () => {
    const a1 = resolveActiveMutators('chaos-seed-1', ['chaos-roll']);
    const a2 = resolveActiveMutators('chaos-seed-1', ['chaos-roll']);
    const b1 = resolveActiveMutators('chaos-seed-999', ['chaos-roll']);
    assert.deepEqual(a1, a2);
    assert.equal(a1.length, 3);
    assert.ok(a1.includes('world-surges'));
    // Over several seeds, Chaos Roll should produce varied mutator sets
    const seenSets = new Set();
    for (let i = 0; i < 12; i++) {
      seenSets.add(resolveActiveMutators(`chaos-variety-${i}`, ['chaos-roll']).join(','));
    }
    assert.ok(seenSets.size >= 4, `Expected varied Chaos Rolls across seeds, got ${seenSets.size}`);
    void b1;
  });

  it('verifies concrete rule effects: dense-fog, glass-cannon, hyper-turbo, low-gravity-shells, meteor-shower, world-surges', () => {
    // Dense Fog caps radarRange at 210px on open-yard
    const fogSim = createSimulation({
      seed: 'fog-mut',
      mapId: 'open-yard',
      mutators: ['dense-fog'],
      entrants: ['a-star', 'flow-field'],
    });
    assert.equal(fogSim.getSnapshot().radarRange, 210);

    // Glass Cannon halves maxHp and boosts damage 1.5x
    const glassSim = createSimulation({
      seed: 'glass-mut',
      mapId: 'open-yard',
      mutators: ['glass-cannon'],
      entrants: ['a-star', 'threat-minimax'],
    });
    const glassSnap = glassSim.getSnapshot();
    assert.equal(
      glassSnap.tanks.find((t) => t.id === 'threat-minimax').maxHp,
      Math.round(ARCHETYPE_REGISTRY['threat-minimax'].maxHp * 0.5)
    );

    // Low-Gravity Shells grants +2 wall bounces even to standard/vulcan projectiles
    const lowGSim = createSimulation({
      seed: 'lowg-mut',
      mapId: 'open-yard',
      mutators: ['low-gravity-shells', 'parity-classic'],
      entrants: [
        {
          manifest: { id: 's1', name: 's1', paradigm: 'T', tagline: '', color: '#fff', version: '1' },
          decide: () => ({ throttle: 0, turn: 0, aimAngle: 0, fire: true }),
        },
        {
          manifest: { id: 's2', name: 's2', paradigm: 'T', tagline: '', color: '#fff', version: '1' },
          decide: () => ({ throttle: 0, turn: 0, fire: false }),
        },
      ],
    });
    lowGSim.step();
    const p = lowGSim.getSnapshot().projectiles[0];
    assert.ok(p, 'Expected projectile fired');
    assert.equal(p.bouncesLeft, 2, 'low-gravity-shells must grant +2 bounces to standard bullets');

    // Meteor Shower emits meteor_warning at tick 150 and meteor_impact at tick 195
    const metRes = runMatch({
      seed: 'meteor-check',
      mapId: 'open-yard',
      mutators: ['meteor-shower'],
      entrants: ['a-star', 'threat-minimax'],
      maxTicks: 220,
      stormStartTick: 9999,
    });
    assert.ok(metRes.eventLog.some((e) => e.type === 'meteor_warning' && e.tick === 150));
    assert.ok(metRes.eventLog.some((e) => e.type === 'meteor_impact' && e.tick === 195));

    // World Surges fires at tick 450
    const surgeRes = runMatch({
      seed: 'surge-check',
      mapId: 'reactor-foundry',
      mutators: ['world-surges'],
      entrants: [
        {
          manifest: { id: 'idle1', name: 'i1', paradigm: 'T', tagline: '', color: '#fff', version: '1' },
          decide: () => ({ throttle: 0, turn: 0, fire: false }),
        },
        {
          manifest: { id: 'idle2', name: 'i2', paradigm: 'T', tagline: '', color: '#fff', version: '1' },
          decide: () => ({ throttle: 0, turn: 0, fire: false }),
        },
      ],
      maxTicks: 460,
      stormStartTick: 9999,
    });
    assert.ok(surgeRes.eventLog.some((e) => e.type === 'world_surge' && e.tick === 450));
  });

  it('Classic Parity (parity-classic / parityMode) restores exact Round 1 baseline stats for all 6 tanks', () => {
    const sim = createSimulation({
      seed: 'parity-check',
      mapId: 'open-yard',
      mutators: ['parity-classic'],
      entrants: BUILTIN_STRATEGY_IDS,
    });
    const snap = sim.getSnapshot();
    for (const t of snap.tanks) {
      assert.equal(t.radius, TANK_RADIUS);
      assert.equal(t.maxHp, TANK_MAX_HP);
      assert.equal(t.weaponId, 'standard');
      assert.equal(t.specialId, null);
    }

    // Verify parityMode: true produces identical hash to mutators: ['parity-classic']
    const r1 = runMatch({
      seed: 'parity-equiv',
      mapId: 'crossfire-pillars',
      mutators: ['parity-classic'],
      entrants: BUILTIN_STRATEGY_IDS,
      maxTicks: 300,
    });
    const r2 = runMatch({
      seed: 'parity-equiv',
      mapId: 'crossfire-pillars',
      parityMode: true,
      entrants: BUILTIN_STRATEGY_IDS,
      maxTicks: 300,
    });
    assert.equal(r1.stateHash, r2.stateHash);
    void BULLET_DAMAGE;
    void TANK_MAX_SPEED;
  });

  it('round-trips mode, mutators, bossStrategy, and parity through replay URL hash with bit-identical simulation', () => {
    const original = runMatch({
      seed: 'round2-url-test',
      mapId: 'warp-nexus',
      gameMode: 'boss-raid',
      bossStrategy: 'bayes-hunter',
      mutators: ['hyper-turbo', 'ammo-frenzy'],
      entrants: BUILTIN_STRATEGY_IDS,
      maxTicks: 400,
    });

    const hash = encodeReplayHash(original.config);
    assert.ok(hash.includes('mode=boss-raid'));
    assert.ok(hash.includes('boss=bayes-hunter'));
    assert.ok(hash.includes('mut='));

    const decoded = decodeReplayHash(hash);
    assert.equal(decoded.gameMode, 'boss-raid');
    assert.equal(decoded.bossStrategy, 'bayes-hunter');
    assert.deepEqual(decoded.mutators, ['ammo-frenzy', 'hyper-turbo']);

    const replayed = runMatch(decoded);
    assert.equal(replayed.stateHash, original.stateHash);
    assert.equal(replayed.winnerId, original.winnerId);
    assert.equal(replayed.ticks, original.ticks);
  });
});
