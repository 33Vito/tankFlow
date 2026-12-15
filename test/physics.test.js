import { describe, it } from 'node:test';
import assert from 'node:assert/strict';

import {
  ARENA_COLS,
  ARENA_ROWS,
  BRICK_MAX_HP,
  BULLET_DAMAGE,
  TANK_MAX_HP,
  TILE_BRICK,
  TILE_EMPTY,
  TILE_SIZE,
  TILE_STEEL,
} from '../src/core/constants.js';
import { createSimulation, runMatch } from '../src/core/engine.js';
import { tileToWorld } from '../src/core/maps.js';
import { BUILTIN_STRATEGY_IDS } from '../src/strategies/index.js';

/**
 * Create a clean open test arena with steel perimeter and optional interior tiles.
 * @param {readonly { col: number, row: number, tile: 0 | 1 | 2 }[]} placements
 */
function makeCustomArena(placements = []) {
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
    const idx = item.row * cols + item.col;
    tiles[idx] = item.tile;
    if (item.tile === TILE_BRICK) brickHp[idx] = BRICK_MAX_HP;
  }

  return {
    mapId: 'test-lab',
    mapName: 'Test Lab',
    width: cols * tileSize,
    height: rows * tileSize,
    tileSize,
    cols,
    rows,
    tiles,
    brickHp,
    spawnPoints: [
      { ...tileToWorld(4, 8, tileSize), heading: 0 },
      { ...tileToWorld(10, 8, tileSize), heading: Math.PI },
    ],
    defaultFogRadius: Infinity,
  };
}

function makeFixedBot(id, actionFn) {
  return {
    manifest: {
      id,
      name: id,
      paradigm: 'Test',
      tagline: 'Deterministic test harness bot',
      color: '#38bdf8',
      version: '1.0.0',
    },
    decide: actionFn,
  };
}

describe('Core physics: bullets, damage, destructible walls, storm, and termination', () => {
  it('fires bullets that travel, hit enemy tanks, deal exact damage, and log kill/elimination', () => {
    const arena = makeCustomArena();
    const shooter = makeFixedBot('shooter', () => ({
      throttle: 0,
      turn: 0,
      aimAngle: 0,
      fire: true,
    }));
    const target = makeFixedBot('target', () => ({
      throttle: 0,
      turn: 0,
      fire: false,
    }));

    const sim = createSimulation({
      seed: 'bullet-test',
      customArena: arena,
      customSpawns: [
        { x: 200, y: 320, heading: 0 },
        { x: 380, y: 320, heading: Math.PI },
      ],
      entrants: [shooter, target],
      maxTicks: 240,
      enablePickups: false,
    });

    // Step until first hit occurs
    let firstHitEvent = null;
    for (let i = 0; i < 40 && !firstHitEvent; i++) {
      const stepRes = sim.step();
      firstHitEvent = stepRes.events.find((e) => e.type === 'hit') || null;
    }

    assert.ok(firstHitEvent, 'Expected bullet to hit target tank');
    assert.equal(firstHitEvent.attackerId, 'shooter');
    assert.equal(firstHitEvent.targetId, 'target');
    assert.equal(firstHitEvent.damage, BULLET_DAMAGE);
    assert.equal(firstHitEvent.remainingHp, TANK_MAX_HP - BULLET_DAMAGE);

    // Run until target is eliminated (4 hits of 25 damage = 100 HP)
    const result = sim.runToCompletion();
    assert.equal(result.finished, true);
    assert.equal(result.endReason, 'last_standing');
    assert.equal(result.winnerId, 'shooter');
    assert.ok(result.ticks < 200, `Expected quick elimination, took ${result.ticks} ticks`);

    const killEvent = result.eventLog.find((e) => e.type === 'kill');
    const elimEvent = result.eventLog.find((e) => e.type === 'elimination');
    assert.ok(killEvent, 'Expected kill event in log');
    assert.equal(killEvent.killerId, 'shooter');
    assert.equal(killEvent.victimId, 'target');
    assert.ok(elimEvent, 'Expected elimination event in log');
    assert.equal(elimEvent.cause, 'projectile');
  });

  it('damages and destroys brick walls after sufficient hits and emits wall_broken', () => {
    const brickCol = 7;
    const brickRow = 8;
    const arena = makeCustomArena([{ col: brickCol, row: brickRow, tile: TILE_BRICK }]);

    const breacher = makeFixedBot('breacher', () => ({
      throttle: 0,
      turn: 0,
      aimAngle: 0,
      fire: true,
    }));
    const bystander = makeFixedBot('bystander', () => ({
      throttle: 0,
      turn: 0,
      fire: false,
    }));

    const sim = createSimulation({
      seed: 'brick-test',
      customArena: arena,
      customSpawns: [
        { x: tileToWorld(4, 8, TILE_SIZE).x, y: tileToWorld(4, 8, TILE_SIZE).y, heading: 0 },
        { x: tileToWorld(15, 8, TILE_SIZE).x, y: tileToWorld(15, 8, TILE_SIZE).y, heading: Math.PI },
      ],
      entrants: [breacher, bystander],
      maxTicks: 120,
      enablePickups: false,
    });

    const brickIdx = brickRow * ARENA_COLS + brickCol;
    let sawDamagedBrick = false;
    let brokenEvent = null;

    for (let i = 0; i < 60; i++) {
      const stepRes = sim.step();
      const snap = sim.getSnapshot();
      const hp = snap.arena.brickHp[brickIdx];
      const tile = snap.arena.tiles[brickIdx];
      if (tile === TILE_BRICK && hp > 0 && hp < BRICK_MAX_HP) {
        sawDamagedBrick = true;
      }
      const ev = stepRes.events.find((e) => e.type === 'wall_broken' && e.col === brickCol && e.row === brickRow);
      if (ev) {
        brokenEvent = ev;
        assert.equal(tile, TILE_EMPTY);
        assert.equal(hp, 0);
        break;
      }
    }

    assert.ok(sawDamagedBrick, 'Expected brick tile to take intermediate damage before breaking');
    assert.ok(brokenEvent, 'Expected wall_broken event when brick HP hits 0');
    assert.equal(brokenEvent.byTankId, 'breacher');
  });

  it('keeps steel walls indestructible and protects targets behind steel cover', () => {
    const steelCol = 7;
    const steelRow = 8;
    const arena = makeCustomArena([{ col: steelCol, row: steelRow, tile: TILE_STEEL }]);

    const shooter = makeFixedBot('shooter', () => ({
      throttle: 0,
      turn: 0,
      aimAngle: 0,
      fire: true,
    }));
    const shielded = makeFixedBot('shielded', () => ({
      throttle: 0,
      turn: 0,
      fire: false,
    }));

    const result = runMatch({
      seed: 'steel-test',
      customArena: arena,
      customSpawns: [
        { x: tileToWorld(4, 8, TILE_SIZE).x, y: tileToWorld(4, 8, TILE_SIZE).y, heading: 0 },
        { x: tileToWorld(10, 8, TILE_SIZE).x, y: tileToWorld(10, 8, TILE_SIZE).y, heading: Math.PI },
      ],
      entrants: [shooter, shielded],
      maxTicks: 90,
      stormStartTick: 500,
      enablePickups: false,
    });

    const shieldedStat = result.placements.find((p) => p.id === 'shielded');
    assert.equal(shieldedStat.hp, TANK_MAX_HP);
    assert.equal(result.eventLog.some((e) => e.type === 'wall_broken'), false);
    assert.equal(result.eventLog.some((e) => e.type === 'hit'), false);
  });

  it('terminates every match within maxTicks and shrinking storm eliminates passive bots', () => {
    // 1. Passive bots parked in opposite corners get eliminated by the shrinking storm
    const idleA = makeFixedBot('idle-a', () => ({ throttle: 0, turn: 0, fire: false }));
    const idleB = makeFixedBot('idle-b', () => ({ throttle: 0, turn: 0, fire: false }));

    const stormRes = runMatch({
      seed: 'storm-termination',
      mapId: 'open-yard',
      entrants: [idleA, idleB],
      maxTicks: 400,
      stormStartTick: 20,
      enablePickups: false,
    });

    assert.equal(stormRes.finished, true);
    assert.ok(stormRes.ticks <= 400);
    assert.ok(
      stormRes.eventLog.some((e) => e.type === 'storm_shrink_start'),
      'Expected storm_shrink_start event'
    );
    assert.ok(
      stormRes.eventLog.some((e) => e.type === 'elimination' && e.cause === 'storm'),
      'Expected storm elimination of passive corner bots'
    );

    // 2. Full 6-bot FFA terminates within maxTicks bound
    const fullRes = runMatch({
      seed: 'bound-check-ffa',
      mapId: 'fog-labyrinth',
      entrants: BUILTIN_STRATEGY_IDS,
      maxTicks: 1800,
    });
    assert.equal(fullRes.finished, true);
    assert.ok(fullRes.ticks <= 1800);
    assert.ok(fullRes.winnerId !== null);
  });
});
