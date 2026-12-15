import { describe, it } from 'node:test';
import assert from 'node:assert/strict';

import { sanitizeAction } from '../src/core/action.js';
import { createSimulation, runMatch } from '../src/core/engine.js';
import { generateArena } from '../src/core/maps.js';

describe('Action clamping and fault isolation for throwing/malicious strategies', () => {
  it('clamps numeric bounds and neutralizes NaN, Infinity, and malformed values', () => {
    const clamped = sanitizeAction({
      throttle: 999,
      turn: -50,
      turretTurn: 3.5,
      aimAngle: Math.PI * 5,
      fire: true,
      useSpecial: true,
      targetPoint: { x: 99999, y: -50 },
    });
    assert.equal(clamped.throttle, 1);
    assert.equal(clamped.turn, -1);
    assert.equal(clamped.turretTurn, 1);
    assert.ok(clamped.aimAngle !== null && clamped.aimAngle > -Math.PI && clamped.aimAngle <= Math.PI);
    assert.equal(clamped.fire, true);
    assert.equal(clamped.useSpecial, true);
    assert.deepEqual(clamped.targetPoint, { x: 960, y: 0 });
    assert.equal(clamped.debug, undefined);

    const garbage = sanitizeAction({
      throttle: NaN,
      turn: Infinity,
      turretTurn: 'left',
      aimAngle: -Infinity,
      fire: 'yes',
      useSpecial: 'always',
      targetPoint: { x: NaN, y: Infinity },
      debug: { intentLabel: 'sneaky' },
    });
    assert.equal(garbage.throttle, 0);
    assert.equal(garbage.turn, 0);
    assert.equal(garbage.turretTurn, 0);
    assert.equal(garbage.aimAngle, null);
    assert.equal(garbage.fire, false);
    assert.equal(garbage.useSpecial, false);
    assert.equal(garbage.targetPoint, null);
    assert.equal(garbage.debug, undefined);

    for (const bad of [null, undefined, 42, 'shoot', true, [1, 2]]) {
      const res = sanitizeAction(bad);
      assert.deepEqual(res, {
        throttle: 0,
        turn: 0,
        turretTurn: 0,
        aimAngle: null,
        fire: false,
        useSpecial: false,
        targetPoint: null,
        debug: undefined,
      });
    }
  });

  it('safely idles a strategy that throws in init() and decide()', () => {
    const throwingBot = {
      manifest: {
        id: 'crash-bot',
        name: 'CrashBot',
        paradigm: 'FaultTest',
        tagline: 'Throws every tick',
        color: '#ffffff',
        version: '1.0.0',
      },
      init() {
        throw new Error('init kaboom');
      },
      decide() {
        throw new Error('decide kaboom');
      },
    };

    const idleBot = {
      manifest: {
        id: 'calm-bot',
        name: 'CalmBot',
        paradigm: 'Idle',
        tagline: 'Always idle',
        color: '#888888',
        version: '1.0.0',
      },
      decide() {
        return { throttle: 0, turn: 0, fire: false };
      },
    };

    const sim = createSimulation({
      seed: 'fault-test',
      mapId: 'open-yard',
      entrants: [throwingBot, idleBot],
      maxTicks: 40,
      enablePickups: false,
    });

    const startSnap = sim.getSnapshot();
    const startCrash = startSnap.tanks.find((t) => t.id === 'crash-bot');

    for (let i = 0; i < 40; i++) {
      sim.step();
    }

    const endSnap = sim.getSnapshot();
    const endCrash = endSnap.tanks.find((t) => t.id === 'crash-bot');
    assert.equal(endCrash.x, startCrash.x);
    assert.equal(endCrash.y, startCrash.y);
    assert.equal(endCrash.heading, startCrash.heading);
    assert.equal(endCrash.shotsFired, 0);

    const res = sim.getResult();
    const crashPlacement = res.placements.find((p) => p.id === 'crash-bot');
    assert.equal(crashPlacement.faultCount, 40);
  });

  it('safely handles garbage return payloads without NaN corruption', () => {
    const payloads = [
      null,
      undefined,
      'invalid',
      123,
      [1, 1, true],
      { throttle: NaN, turn: Infinity, turretTurn: -Infinity, aimAngle: NaN, fire: 1 },
      { throttle: 1e9, turn: -1e9, fire: 'true' },
    ];
    let idx = 0;
    const garbageBot = {
      manifest: {
        id: 'garbage-bot',
        name: 'GarbageBot',
        paradigm: 'Fuzz',
        tagline: 'Returns nonsense',
        color: '#cccccc',
        version: '1.0.0',
      },
      decide() {
        return /** @type {any} */ (payloads[idx++ % payloads.length]);
      },
    };

    const result = runMatch({
      seed: 'garbage-seed',
      mapId: 'open-yard',
      entrants: [garbageBot, 'greedy-blitz'],
      maxTicks: 150,
    });

    assert.ok(result.stateHash.length === 16);
    for (const p of result.placements) {
      assert.ok(Number.isFinite(p.hp));
      assert.ok(Number.isFinite(p.damageDealt));
    }
  });

  it('prevents a malicious strategy from corrupting arena or state by mutating obs', () => {
    const arena = generateArena('tamper-seed', 'destructible-maze');

    const makeBot = (tamper) => ({
      manifest: {
        id: 'probe-bot',
        name: 'ProbeBot',
        paradigm: 'Security',
        tagline: 'Tests immutability',
        color: '#ff00ff',
        version: '1.0.0',
      },
      decide(obs) {
        if (tamper) {
          /** @type {any} */ (obs.arena.tiles).fill(0);
          /** @type {any} */ (obs.arena.brickHp).fill(0);
          /** @type {any} */ (obs.self).hp = 99999;
          /** @type {any} */ (obs.self).ammo = 999;
        }
        return { throttle: 0.4, turn: 0.1, fire: true };
      },
    });

    const cleanResult = runMatch({
      seed: 'tamper-seed',
      customArena: arena,
      entrants: [makeBot(false), 'a-star'],
      maxTicks: 120,
    });
    const tamperedResult = runMatch({
      seed: 'tamper-seed',
      customArena: arena,
      entrants: [makeBot(true), 'a-star'],
      maxTicks: 120,
    });

    assert.equal(tamperedResult.stateHash, cleanResult.stateHash);
    assert.deepEqual(tamperedResult.placements, cleanResult.placements);
  });
});
