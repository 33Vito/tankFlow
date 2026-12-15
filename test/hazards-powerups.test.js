import { describe, it } from 'node:test';
import assert from 'node:assert/strict';

import {
  ARENA_COLS,
  ARENA_ROWS,
  TILE_CONVEYOR_E,
  TILE_EMP_FLOOR,
  TILE_LAVA,
  TILE_SIZE,
  TILE_STEEL,
  TILE_TELEPORT_A,
} from '../src/core/constants.js';
import { createSimulation, runMatch } from '../src/core/engine.js';
import { getEmpFloorState } from '../src/core/hazards.js';
import { generateArena, tileToWorld } from '../src/core/maps.js';
import { BUILTIN_STRATEGY_IDS } from '../src/strategies/index.js';

function makeHazardArena(placements = []) {
  const cols = ARENA_COLS;
  const rows = ARENA_ROWS;
  const tileSize = TILE_SIZE;
  const tiles = new Uint8Array(cols * rows);
  const brickHp = new Uint8Array(cols * rows);

  for (let c = 0; c < cols; c++) {
    tiles[c] = TILE_STEEL;
    tiles[(rows - 1) * cols + c] = TILE_STEEL;
  }
  for (let r = 0; r < rows; r++) {
    tiles[r * cols] = TILE_STEEL;
    tiles[r * cols + (cols - 1)] = TILE_STEEL;
  }
  for (const item of placements) {
    tiles[item.row * cols + item.col] = item.tile;
  }
  return {
    mapId: 'hazard-lab',
    mapName: 'Hazard Lab',
    width: cols * tileSize,
    height: rows * tileSize,
    tileSize,
    cols,
    rows,
    tiles,
    brickHp,
    spawnPoints: [
      { ...tileToWorld(5, 8, tileSize), heading: 0 },
      { ...tileToWorld(15, 8, tileSize), heading: Math.PI },
    ],
    defaultFogRadius: Infinity,
  };
}

function makeBot(id, decideFn) {
  return {
    manifest: {
      id,
      name: id,
      paradigm: 'Test',
      tagline: 'Hazard test harness',
      color: '#38bdf8',
      version: '2.0.0',
    },
    decide: decideFn,
  };
}

describe('Interactive Arena Hazards (Lava, Conveyors, EMP, Portals) and 5 Power-Ups', () => {
  it('Lava deals deterministic 15 dmg/sec (0.5/tick) burn to tanks inside', () => {
    const arena = makeHazardArena([{ col: 5, row: 8, tile: TILE_LAVA }]);
    const sim = createSimulation({
      seed: 'lava-burn',
      customArena: arena,
      entrants: [
        makeBot('burner', () => ({ throttle: 0, turn: 0, fire: false })),
        makeBot('safe', () => ({ throttle: 0, turn: 0, fire: false })),
      ],
      stormStartTick: 9999,
      enablePickups: false,
    });

    for (let i = 0; i < 30; i++) sim.step();
    const snap = sim.getSnapshot();
    const burner = snap.tanks.find((t) => t.id === 'burner');
    assert.ok(Math.abs(burner.hp - 85) < 0.01, `Expected 15 dmg after 1s on lava, got HP=${burner.hp}`);
  });

  it('Conveyors apply deterministic +75 px/s velocity push to stationary tanks', () => {
    const arena = makeHazardArena([
      { col: 5, row: 8, tile: TILE_CONVEYOR_E },
      { col: 6, row: 8, tile: TILE_CONVEYOR_E },
      { col: 7, row: 8, tile: TILE_CONVEYOR_E },
    ]);
    const sim = createSimulation({
      seed: 'conveyor-push',
      customArena: arena,
      entrants: [
        makeBot('rider', () => ({ throttle: 0, turn: 0, fire: false })),
        makeBot('safe', () => ({ throttle: 0, turn: 0, fire: false })),
      ],
      stormStartTick: 9999,
      enablePickups: false,
    });

    const startX = sim.getSnapshot().tanks.find((t) => t.id === 'rider').x;
    for (let i = 0; i < 30; i++) sim.step();
    const endX = sim.getSnapshot().tanks.find((t) => t.id === 'rider').x;
    assert.ok(Math.abs(endX - startX - 75) < 0.5, `Expected +75px East push over 1s, moved ${(endX - startX).toFixed(2)}px`);
  });

  it('Voltaic EMP Floor cycles dormant (90t) -> warning (30t) -> active (30t) with damage & slow', () => {
    assert.equal(getEmpFloorState(0).phase, 'dormant');
    assert.equal(getEmpFloorState(89).phase, 'dormant');
    assert.equal(getEmpFloorState(90).phase, 'warning');
    assert.equal(getEmpFloorState(119).phase, 'warning');
    assert.equal(getEmpFloorState(120).phase, 'active');
    assert.equal(getEmpFloorState(149).phase, 'active');
    assert.equal(getEmpFloorState(150).phase, 'dormant');

    const arena = makeHazardArena([{ col: 5, row: 8, tile: TILE_EMP_FLOOR }]);
    const sim = createSimulation({
      seed: 'emp-floor-test',
      customArena: arena,
      entrants: [
        makeBot('victim', () => ({ throttle: 0, turn: 0, fire: false })),
        makeBot('safe', () => ({ throttle: 0, turn: 0, fire: false })),
      ],
      stormStartTick: 9999,
      enablePickups: false,
    });

    for (let i = 0; i < 119; i++) sim.step();
    const hpBeforeActive = sim.getSnapshot().tanks.find((t) => t.id === 'victim').hp;
    assert.equal(hpBeforeActive, 100, 'EMP floor should deal 0 damage during dormant & warning');

    for (let i = 0; i < 30; i++) sim.step();
    const hpAfterActive = sim.getSnapshot().tanks.find((t) => t.id === 'victim').hp;
    assert.ok(Math.abs(hpAfterActive - 88) < 0.01, `Expected 12 dmg during 30t active discharge, got HP=${hpAfterActive}`);
  });

  it('Paired Warp Portals teleport BOTH tanks and projectiles and enforce 45t warp immunity', () => {
    const portalA1 = tileToWorld(5, 8, TILE_SIZE);
    const portalA2 = tileToWorld(15, 4, TILE_SIZE);
    const arena = makeHazardArena([
      { col: 5, row: 8, tile: TILE_TELEPORT_A },
      { col: 15, row: 4, tile: TILE_TELEPORT_A },
    ]);

    // 1. Tank teleportation + 45t immunity (does not ping-pong!)
    const simTank = createSimulation({
      seed: 'portal-tank',
      customArena: arena,
      customSpawns: [
        { ...portalA1, heading: 0.4 },
        { ...tileToWorld(18, 12, TILE_SIZE), heading: Math.PI },
      ],
      entrants: [
        makeBot('warper', () => ({ throttle: 0, turn: 0, fire: false })),
        makeBot('idle', () => ({ throttle: 0, turn: 0, fire: false })),
      ],
      stormStartTick: 9999,
      enablePickups: false,
    });

    const step1 = simTank.step();
    const warpEv = step1.events.find((e) => e.type === 'portal_warp' && e.entityType === 'tank');
    assert.ok(warpEv, 'Expected tank portal_warp event');
    const warpedTank = simTank.getSnapshot().tanks.find((t) => t.id === 'warper');
    assert.ok(Math.hypot(warpedTank.x - portalA2.x, warpedTank.y - portalA2.y) < 1);
    assert.ok(Math.abs(warpedTank.heading - 0.4) < 1e-6, 'Portal warp must preserve heading');

    // Step 40 more ticks stationary on exit portal: 45t immunity prevents re-warping!
    let extraWarps = 0;
    for (let i = 0; i < 40; i++) {
      const r = simTank.step();
      extraWarps += r.events.filter((e) => e.type === 'portal_warp').length;
    }
    assert.equal(extraWarps, 0, '45-tick portal immunity must prevent infinite ping-pong loop');

    // 2. Projectile teleportation preserving velocity!
    let fired = false;
    const simProj = createSimulation({
      seed: 'portal-proj',
      customArena: arena,
      customSpawns: [
        { ...tileToWorld(3, 8, TILE_SIZE), heading: 0 },
        { ...tileToWorld(18, 4, TILE_SIZE), heading: Math.PI },
      ],
      entrants: [
        makeBot('shooter', () => {
          const f = !fired;
          fired = true;
          return { throttle: 0, turn: 0, aimAngle: 0, fire: f };
        }),
        makeBot('target', () => ({ throttle: 0, turn: 0, fire: false })),
      ],
      stormStartTick: 9999,
      enablePickups: false,
    });

    let projWarped = false;
    let targetHitAfterWarp = false;
    for (let i = 0; i < 40; i++) {
      const r = simProj.step();
      if (r.events.some((e) => e.type === 'portal_warp' && e.entityType === 'projectile')) {
        projWarped = true;
      }
      if (r.events.some((e) => e.type === 'hit' && e.targetId === 'target')) {
        targetHitAfterWarp = true;
        break;
      }
    }
    assert.ok(projWarped, 'Projectile must warp through paired portal');
    assert.ok(targetHitAfterWarp, 'Warped projectile must preserve velocity and strike target beyond exit portal');
  });

  it('applies all 5 Overdrive power-ups (heal, overcharge, shield, haste, mega-ammo)', () => {
    // Shield absorbs damage before hull HP
    {
      const arena = makeHazardArena();
      let fired = false;
      const sim = createSimulation({
        seed: 'pu-shield',
        customArena: arena,
        customSpawns: [
          { x: 200, y: 320, heading: 0 },
          { x: 340, y: 320, heading: Math.PI },
        ],
        initialPickups: [{ kind: 'shield', x: 340, y: 320 }],
        entrants: [
          makeBot('shooter', (obs) => {
            const f = obs.tick >= 2 && !fired;
            if (f) fired = true;
            return { throttle: 0, turn: 0, aimAngle: 0, fire: f };
          }),
          makeBot('tanker', () => ({ throttle: 0, turn: 0, fire: false })),
        ],
        stormStartTick: 9999,
        enablePickups: false,
      });

      sim.step();
      assert.equal(sim.getSnapshot().tanks.find((t) => t.id === 'tanker').shield, 40);

      for (let i = 0; i < 20; i++) sim.step();
      const t = sim.getSnapshot().tanks.find((x) => x.id === 'tanker');
      assert.equal(t.hp, 100, 'Shield should absorb full 25-dmg shot without touching hull HP');
      assert.equal(t.shield, 15, 'Shield should drop from 40 -> 15 after 25-dmg shot');
    }

    // Haste boosts speed & halves special cooldown
    {
      const arena = makeHazardArena();
      let usedSpecial = false;
      const sim = createSimulation({
        seed: 'pu-haste',
        customArena: arena,
        customSpawns: [
          { x: 200, y: 320, heading: 0 },
          { x: 700, y: 320, heading: Math.PI },
        ],
        initialPickups: [{ kind: 'haste', x: 225, y: 320 }],
        entrants: [
          makeBot('a-star', () => {
            const u = !usedSpecial;
            usedSpecial = true;
            return { throttle: 1, turn: 0, fire: false, useSpecial: u, targetPoint: { x: 225, y: 320 } };
          }),
          makeBot('idle', () => ({ throttle: 0, turn: 0, fire: false })),
        ],
        stormStartTick: 9999,
        enablePickups: false,
      });

      sim.step();
      const a = sim.getSnapshot().tanks.find((t) => t.id === 'a-star');
      assert.ok(a.hasteTicks > 140, 'Haste pickup should grant ~150 haste ticks');
      assert.ok(a.specialCooldown <= 120, `Haste should halve 240t special CD to <=120, got ${a.specialCooldown}`);
    }

    // Mega-Ammo refills ammo, resets special CD, and empowers next shot (+50% dmg)
    {
      const arena = makeHazardArena();
      let shotCount = 0;
      const sim = createSimulation({
        seed: 'pu-mega',
        customArena: arena,
        customSpawns: [
          { x: 200, y: 320, heading: 0 },
          { x: 350, y: 320, heading: Math.PI },
        ],
        initialPickups: [{ kind: 'mega-ammo', x: 200, y: 320 }],
        entrants: [
          makeBot('shooter', (obs) => {
            const f = obs.tick >= 2 && shotCount === 0;
            if (f) shotCount++;
            return { throttle: 0, turn: 0, aimAngle: 0, fire: f };
          }),
          makeBot('target', () => ({ throttle: 0, turn: 0, fire: false })),
        ],
        stormStartTick: 9999,
        enablePickups: false,
      });

      let hitEv = null;
      for (let i = 0; i < 25; i++) {
        const res = sim.step();
        if (!hitEv) hitEv = res.events.find((e) => e.type === 'hit' && e.targetId === 'target') || null;
      }
      assert.ok(hitEv, 'Expected empowered shot hit');
      assert.ok(hitEv.damage >= 37, `Expected 25 * 1.5 = 37.5 empowered hit damage, got ${hitEv.damage}`);
    }

    // Heal (+35 HP in Overdrive) and Overcharge (+35% dmg)
    {
      const arena = makeHazardArena([
        { col: 5, row: 8, tile: TILE_LAVA },
      ]);
      const sim = createSimulation({
        seed: 'pu-heal-oc',
        customArena: arena,
        customSpawns: [
          { ...tileToWorld(5, 8, TILE_SIZE), heading: 0 },
          { ...tileToWorld(15, 8, TILE_SIZE), heading: Math.PI },
        ],
        initialPickups: [
          { kind: 'heal', x: tileToWorld(7, 8, TILE_SIZE).x, y: tileToWorld(7, 8, TILE_SIZE).y },
          { kind: 'overcharge', x: tileToWorld(9, 8, TILE_SIZE).x, y: tileToWorld(9, 8, TILE_SIZE).y },
        ],
        entrants: [
          makeBot('runner', (obs) => ({
            throttle: obs.tick >= 80 ? 1 : 0, // burn 40 HP on lava first, then drive through heal & overcharge
            turn: 0,
            fire: false,
          })),
          makeBot('idle', () => ({ throttle: 0, turn: 0, fire: false })),
        ],
        stormStartTick: 9999,
        enablePickups: false,
      });
      let collectedHeal = false;
      let collectedOc = false;
      for (let i = 0; i < 160; i++) {
        const res = sim.step();
        for (const ev of res.events) {
          if (ev.type === 'pickup_collected' && ev.kind === 'heal') collectedHeal = true;
          if (ev.type === 'pickup_collected' && ev.kind === 'overcharge') collectedOc = true;
        }
      }
      assert.ok(collectedHeal, 'Expected heal pickup collection');
      assert.ok(collectedOc, 'Expected overcharge pickup collection');
      const runner = sim.getSnapshot().tanks.find((t) => t.id === 'runner');
      assert.ok(runner.hp > 85, `Expected +35 HP heal restoration, got HP=${runner.hp}`);
      assert.ok(runner.overchargeTicks > 100);
    }
  });

  it('generates Reactor Foundry and Warp Nexus hazard maps deterministically and runs full matches', () => {
    const foundry = generateArena('haz-seed-1', 'reactor-foundry');
    assert.ok(foundry.tiles.includes(TILE_LAVA), 'Reactor Foundry must include Lava moat');
    assert.ok(
      foundry.tiles.some((t) => t >= 4 && t <= 7),
      'Reactor Foundry must include Conveyor belts'
    );

    const nexus = generateArena('haz-seed-1', 'warp-nexus');
    assert.ok(nexus.tiles.includes(TILE_EMP_FLOOR), 'Warp Nexus must include Voltaic EMP floor');
    assert.ok(nexus.tiles.includes(TILE_TELEPORT_A), 'Warp Nexus must include Warp Portals');

    for (const mapId of ['reactor-foundry', 'warp-nexus']) {
      const r1 = runMatch({ seed: 'haz-full', mapId, entrants: BUILTIN_STRATEGY_IDS, maxTicks: 600 });
      const r2 = runMatch({ seed: 'haz-full', mapId, entrants: BUILTIN_STRATEGY_IDS, maxTicks: 600 });
      assert.equal(r1.stateHash, r2.stateHash);
      assert.equal(r1.finished, true);
    }
  });
});
