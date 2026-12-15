import { describe, it } from 'node:test';
import assert from 'node:assert/strict';

import {
  ARENA_COLS,
  ARENA_ROWS,
  BRICK_MAX_HP,
  TILE_BRICK,
  TILE_EMPTY,
  TILE_SIZE,
  TILE_STEEL,
} from '../src/core/constants.js';
import { ARCHETYPE_REGISTRY, OVERDRIVE_ARCHETYPE_IDS, getArchetype } from '../src/core/archetypes.js';
import { createSimulation } from '../src/core/engine.js';
import { SPECIAL_REGISTRY, WEAPON_REGISTRY, isCircleWalkable } from '../src/core/weapons.js';
import { tileToWorld } from '../src/core/maps.js';

function makeTestArena(placements = []) {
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
    mapId: 'weapon-lab',
    mapName: 'Weapon Lab',
    width: cols * tileSize,
    height: rows * tileSize,
    tileSize,
    cols,
    rows,
    tiles,
    brickHp,
    spawnPoints: [
      { ...tileToWorld(4, 8, tileSize), heading: 0 },
      { ...tileToWorld(12, 8, tileSize), heading: Math.PI },
    ],
    defaultFogRadius: Infinity,
  };
}

function makeArchetypeBot(strategyId, decideFn) {
  return {
    manifest: {
      id: strategyId,
      name: strategyId,
      paradigm: 'Test',
      tagline: 'Deterministic weapon harness',
      color: '#ffffff',
      version: '2.0.0',
    },
    decide: decideFn,
  };
}

describe('Archetypes, variable hitboxes, 6 signature weapons, and 6 special abilities', () => {
  it('assigns distinct archetype radii, HP, speeds, weapons, and specials across all 6 paradigms', () => {
    const radii = new Set();
    const weapons = new Set();
    const specials = new Set();

    for (const id of OVERDRIVE_ARCHETYPE_IDS) {
      const arch = getArchetype(id);
      assert.equal(arch.strategyId, id);
      radii.add(arch.radius);
      weapons.add(arch.weaponId);
      specials.add(arch.specialId);
    }

    assert.equal(radii.size, 6, 'All 6 archetypes should have unique hitbox radii');
    assert.equal(weapons.size, 6, 'All 6 archetypes should have unique signature weapons');
    assert.equal(specials.size, 6, 'All 6 archetypes should have unique special abilities');
    assert.equal(ARCHETYPE_REGISTRY['flow-field'].radius, 10.5);
    assert.equal(ARCHETYPE_REGISTRY['threat-minimax'].radius, 19.0);
    assert.ok(
      ARCHETYPE_REGISTRY['threat-minimax'].radius / ARCHETYPE_REGISTRY['flow-field'].radius > 1.8
    );

    // Variable radius tank-to-tank separation check (10.5px + 19.0px = 29.5px min center distance)
    const arena = makeTestArena();
    const sim = createSimulation({
      seed: 'radius-sep',
      customArena: arena,
      customSpawns: [
        { x: 300, y: 300, heading: 0 },
        { x: 310, y: 300, heading: Math.PI },
      ],
      entrants: [
        makeArchetypeBot('flow-field', () => ({ throttle: 0, turn: 0, fire: false })),
        makeArchetypeBot('threat-minimax', () => ({ throttle: 0, turn: 0, fire: false })),
      ],
      enablePickups: false,
    });
    sim.step();
    const snap = sim.getSnapshot();
    const slip = snap.tanks.find((t) => t.id === 'flow-field');
    const aegis = snap.tanks.find((t) => t.id === 'threat-minimax');
    const sep = Math.hypot(aegis.x - slip.x, aegis.y - slip.y);
    assert.ok(sep >= 29.4, `Expected variable-radius separation >= 29.5px, got ${sep.toFixed(2)}`);
  });

  it('Prism Ricochet (A-Star) bounces off steel walls and scales bounce damage (+6 per bounce)', () => {
    const arena = makeTestArena();
    // Place A-Star at (200, 120) firing upward-right at -45 deg into top steel border (y=40),
    // bouncing downward-right toward target at (360, 120)!
    let fired = false;
    const shooter = makeArchetypeBot('a-star', () => {
      const fire = !fired;
      fired = true;
      return { throttle: 0, turn: 0, aimAngle: -Math.PI / 4, fire };
    });
    const dummy = makeArchetypeBot('dummy', () => ({ throttle: 0, turn: 0, fire: false }));

    const sim = createSimulation({
      seed: 'ricochet-test',
      customArena: arena,
      customSpawns: [
        { x: 200, y: 120, heading: -Math.PI / 4 },
        { x: 360, y: 120, heading: Math.PI },
      ],
      entrants: [shooter, dummy],
      maxTicks: 80,
      enablePickups: false,
    });

    let bounceEvent = null;
    let hitEvent = null;
    for (let i = 0; i < 60; i++) {
      const res = sim.step();
      if (!bounceEvent) bounceEvent = res.events.find((e) => e.type === 'ricochet') || null;
      if (!hitEvent) hitEvent = res.events.find((e) => e.type === 'hit' && e.targetId === 'dummy') || null;
      if (bounceEvent && hitEvent) break;
    }

    assert.ok(bounceEvent, 'Expected Prism Ricochet bolt to bounce off steel border');
    assert.equal(bounceEvent.bounceCount, 1);
    assert.ok(hitEvent, 'Expected bounced Prism Ricochet bolt to hit target around angle');
    assert.equal(hitEvent.bounces, 1);
    assert.equal(hitEvent.damage, 26, 'Expected 20 base + 6 bounce bonus = 26 damage after 1 bounce');
  });

  it('Vector Seekers (FlowField) launch twin salvo and curve angularly toward an off-axis target', () => {
    const arena = makeTestArena();
    let fired = false;
    const shooter = makeArchetypeBot('flow-field', () => {
      const fire = !fired;
      fired = true;
      return { throttle: 0, turn: 0, aimAngle: 0, fire };
    });
    const dummy = makeArchetypeBot('dummy', () => ({ throttle: 0, turn: 0, fire: false }));

    const sim = createSimulation({
      seed: 'homing-test',
      customArena: arena,
      customSpawns: [
        { x: 180, y: 320, heading: 0 },
        { x: 420, y: 320, heading: Math.PI },
      ],
      entrants: [shooter, dummy],
      maxTicks: 80,
      enablePickups: false,
    });

    sim.step();
    const snap1 = sim.getSnapshot();
    assert.equal(snap1.projectiles.length, 2, 'Expected twin Vector Seekers salvo');
    const initialAngles = snap1.projectiles.map((p) => p.angle);
    const spread1 = Math.abs(initialAngles[0] - initialAngles[1]);
    assert.ok(spread1 > 0.58 && spread1 < 0.66, `Expected +/-18 deg initial launch spread (~0.628 rad), got ${spread1.toFixed(3)}`);

    // Step 40 ticks and confirm missiles curve inward after booster flare toward target on y=320
    let hitCount = 0;
    let turnedInward = false;
    for (let i = 0; i < 40; i++) {
      const res = sim.step();
      hitCount += res.events.filter((e) => e.type === 'hit' && e.targetId === 'dummy').length;
      if (i === 10) {
        const s = sim.getSnapshot();
        if (s.projectiles.length === 2) {
          const curSpread = Math.abs(s.projectiles[0].angle - s.projectiles[1].angle);
          if (curSpread < spread1 - 0.15) {
            turnedInward = true;
          }
        }
      }
    }

    assert.ok(turnedInward, 'Expected Vector Seekers to curve inward toward target');
    assert.ok(hitCount >= 1, 'Expected curving Vector Seekers to strike target');
  });

  it('Stochastic Flak (MonteCarlo) blasts 5-pellet cones and deterministically rolls 7-pellet Gold Jackpots', () => {
    const arena = makeTestArena();
    const shooter = makeArchetypeBot('monte-carlo', () => ({
      throttle: 0,
      turn: 0,
      aimAngle: 0,
      fire: true,
    }));
    const farDummy = makeArchetypeBot('dummy', () => ({ throttle: 0, turn: 0, fire: false }));

    const sim = createSimulation({
      seed: 'flak-jackpot-probe',
      customArena: arena,
      customSpawns: [
        { x: 120, y: 320, heading: 0 },
        { x: 820, y: 320, heading: Math.PI },
      ],
      entrants: [shooter, farDummy],
      mutators: ['ammo-frenzy'],
      maxTicks: 400,
      stormStartTick: 9999,
      enablePickups: false,
    });

    let normalShots = 0;
    let jackpotShots = 0;
    for (let i = 0; i < 360; i++) {
      const res = sim.step();
      for (const ev of res.events) {
        if (ev.type === 'shot_fired' && ev.weaponId === 'spread') {
          if (ev.jackpot) {
            assert.equal(ev.pellets, 7);
            jackpotShots++;
          } else {
            assert.equal(ev.pellets, 5);
            normalShots++;
          }
        }
      }
    }

    assert.ok(normalShots > 5, `Expected normal 5-pellet flak bursts, got ${normalShots}`);
    assert.ok(jackpotShots >= 1, `Expected at least one 7-pellet Gold Jackpot roll across ~40 bursts`);
  });

  it('Phase Rail-Beam (BayesHunter) charges 10 ticks, pierces 1 brick at 27 dmg, and halts on steel', () => {
    const brickCol = 8;
    const brickRow = 8;
    const arena = makeTestArena([{ col: brickCol, row: brickRow, tile: TILE_BRICK }]);

    let triggered = false;
    const sniper = makeArchetypeBot('bayes-hunter', () => {
      const fire = !triggered;
      triggered = true;
      return { throttle: 0, turn: 0, aimAngle: 0, fire };
    });
    const victim = makeArchetypeBot('dummy', () => ({ throttle: 0, turn: 0, fire: false }));

    const sim = createSimulation({
      seed: 'rail-pierce',
      customArena: arena,
      customSpawns: [
        { ...tileToWorld(5, 8, TILE_SIZE), heading: 0 },
        { ...tileToWorld(11, 8, TILE_SIZE), heading: Math.PI },
      ],
      entrants: [sniper, victim],
      maxTicks: 40,
      enablePickups: false,
    });

    // Tick 1 starts 10-tick charge; beam should not fire before tick 11
    let chargeStart = null;
    let beamFired = null;
    let hitEvent = null;
    for (let i = 0; i < 15; i++) {
      const res = sim.step();
      if (!chargeStart) chargeStart = res.events.find((e) => e.type === 'beam_charge_start') || null;
      if (!beamFired) beamFired = res.events.find((e) => e.type === 'beam_fired') || null;
      if (!hitEvent) hitEvent = res.events.find((e) => e.type === 'hit' && e.targetId === 'dummy') || null;
    }

    assert.ok(chargeStart, 'Expected 10-tick beam_charge_start telegraph');
    assert.ok(beamFired, 'Expected beam_fired after 10-tick charge');
    assert.equal(beamFired.tick - chargeStart.tick, 10);
    assert.equal(beamFired.piercedBrick, true);
    assert.ok(hitEvent, 'Expected rail-beam to pierce 1 brick tile and hit target behind it');
    assert.equal(hitEvent.damage, 27, 'Expected 27 damage after piercing 1 brick');
    assert.equal(hitEvent.blindSnipe, true);

    // Brick took 35 damage (50 -> 15 HP)
    const snap = sim.getSnapshot();
    assert.equal(snap.arena.brickHp[brickRow * ARENA_COLS + brickCol], 15);

    // Now test steel halts beam completely
    const steelArena = makeTestArena([{ col: 8, row: 8, tile: TILE_STEEL }]);
    let fired2 = false;
    const simSteel = createSimulation({
      seed: 'rail-steel',
      customArena: steelArena,
      customSpawns: [
        { ...tileToWorld(5, 8, TILE_SIZE), heading: 0 },
        { ...tileToWorld(11, 8, TILE_SIZE), heading: Math.PI },
      ],
      entrants: [
        makeArchetypeBot('bayes-hunter', () => {
          const f = !fired2;
          fired2 = true;
          return { throttle: 0, turn: 0, aimAngle: 0, fire: f };
        }),
        makeArchetypeBot('dummy', () => ({ throttle: 0, turn: 0, fire: false })),
      ],
      maxTicks: 20,
      enablePickups: false,
    });
    const resSteel = simSteel.runToCompletion();
    assert.equal(resSteel.eventLog.some((e) => e.type === 'hit'), false, 'Steel must block Phase Rail-Beam');
  });

  it('Twin Plasma Vulcan (GreedyBlitz) fires rapid 5-tick cadence bolts', () => {
    const arena = makeTestArena();
    const sim = createSimulation({
      seed: 'vulcan-cadence',
      customArena: arena,
      customSpawns: [
        { x: 180, y: 320, heading: 0 },
        { x: 760, y: 320, heading: Math.PI },
      ],
      entrants: [
        makeArchetypeBot('greedy-blitz', () => ({ throttle: 0, turn: 0, aimAngle: 0, fire: true })),
        makeArchetypeBot('dummy', () => ({ throttle: 0, turn: 0, fire: false })),
      ],
      maxTicks: 25,
      enablePickups: false,
    });
    const res = sim.runToCompletion();
    const shotTicks = res.eventLog
      .filter((e) => e.type === 'shot_fired' && e.tankId === 'greedy-blitz')
      .map((e) => e.tick);
    assert.ok(shotTicks.length >= 4, `Expected rapid Vulcan shots, got ${shotTicks.length}`);
    assert.equal(shotTicks[1] - shotTicks[0], 5, 'Expected exact 5-tick Vulcan fire cadence');
  });

  it('Siege Mortar Arc (ThreatMinimax) lobs directly OVER steel walls to hit hidden targets', () => {
    // Full vertical steel wall separating shooter (col 4) and target (col 11)
    const wall = [];
    for (let r = 1; r < ARENA_ROWS - 1; r++) {
      wall.push({ col: 8, row: r, tile: TILE_STEEL });
    }
    const arena = makeTestArena(wall);
    const targetPos = tileToWorld(11, 8, TILE_SIZE);

    let fired = false;
    const sim = createSimulation({
      seed: 'mortar-over-wall',
      customArena: arena,
      customSpawns: [
        { ...tileToWorld(4, 8, TILE_SIZE), heading: 0 },
        { ...targetPos, heading: Math.PI },
      ],
      entrants: [
        makeArchetypeBot('threat-minimax', () => {
          const f = !fired;
          fired = true;
          return { throttle: 0, turn: 0, aimAngle: 0, fire: f, targetPoint: targetPos };
        }),
        makeArchetypeBot('dummy', () => ({ throttle: 0, turn: 0, fire: false })),
      ],
      maxTicks: 60,
      enablePickups: false,
    });

    const res = sim.runToCompletion();
    const impact = res.eventLog.find((e) => e.type === 'mortar_impact');
    const hit = res.eventLog.find((e) => e.type === 'hit' && e.targetId === 'dummy');
    assert.ok(impact, 'Expected mortar_impact over steel wall');
    assert.ok(hit, 'Expected Siege Mortar to damage target behind solid steel wall');
    assert.equal(
      hit.damage,
      WEAPON_REGISTRY.mortar.bullseyeDamage,
      `Expected ${WEAPON_REGISTRY.mortar.bullseyeDamage} bullseye damage on direct targetPoint hit`
    );
  });

  it('verifies all 6 Special Abilities (blink, repulsor, decoy, sonar-emp, nitro-ram, mine-drop)', () => {
    // 1. Waypoint Blink: blinks across brick, never lands in steel/OOB
    {
      const arena = makeTestArena([{ col: 6, row: 8, tile: TILE_BRICK }]);
      let used = false;
      const sim = createSimulation({
        seed: 'spec-blink',
        customArena: arena,
        customSpawns: [
          { ...tileToWorld(5, 8, TILE_SIZE), heading: 0 },
          { ...tileToWorld(18, 8, TILE_SIZE), heading: Math.PI },
        ],
        entrants: [
          makeArchetypeBot('a-star', () => {
            const u = !used;
            used = true;
            return { throttle: 0, turn: 0, fire: false, useSpecial: u, targetPoint: tileToWorld(8, 8, TILE_SIZE) };
          }),
          makeArchetypeBot('dummy', () => ({ throttle: 0, turn: 0, fire: false })),
        ],
        enablePickups: false,
      });
      const stepRes = sim.step();
      const ev = stepRes.events.find((e) => e.type === 'special_used' && e.specialId === 'blink');
      assert.ok(ev, 'Expected blink special_used event');
      const snap = sim.getSnapshot();
      const t = snap.tanks.find((x) => x.id === 'a-star');
      assert.ok(t.x > tileToWorld(6, 8, TILE_SIZE).x, 'Expected Blink to cross over brick tile');
      assert.equal(isCircleWalkable(t.x, t.y, t.radius, snap.arena), true, 'Blink destination must be walkable');
    }

    // 2. Repulsor Pulse: hijacks projectile ownerId and reverses velocity
    {
      const arena = makeTestArena();
      let dummyFired = false;
      const sim = createSimulation({
        seed: 'spec-repulsor',
        customArena: arena,
        customSpawns: [
          { x: 240, y: 320, heading: 0 },
          { x: 350, y: 320, heading: Math.PI },
        ],
        entrants: [
          makeArchetypeBot('flow-field', (obs) => ({
            throttle: 0,
            turn: 0,
            fire: false,
            useSpecial: obs.visibleProjectiles.some((p) => p.ownerId === 'dummy'),
          })),
          makeArchetypeBot('dummy', () => {
            const f = !dummyFired;
            dummyFired = true;
            return { throttle: 0, turn: 0, aimAngle: Math.PI, fire: f };
          }),
        ],
        enablePickups: false,
      });
      let deflected = false;
      for (let i = 0; i < 12; i++) {
        const res = sim.step();
        const sp = res.events.find((e) => e.type === 'special_used' && e.specialId === 'repulsor');
        if (sp && sp.deflectedCount >= 1) {
          deflected = true;
          const p = sim.getSnapshot().projectiles[0];
          if (p) {
            assert.equal(p.ownerId, 'flow-field', 'Repulsor must convert projectile ownerId');
            assert.ok(p.vx > 0, 'Repulsor must reverse projectile velocity away from caster');
          }
          break;
        }
      }
      assert.ok(deflected, 'Expected Repulsor Pulse to hijack incoming enemy projectile');
    }

    // 3. Quantum Decoys: spawns 2 ghosts visible to enemy and shattering on 1 hit
    {
      const arena = makeTestArena();
      let spawned = false;
      let enemySawDecoy = false;
      const sim = createSimulation({
        seed: 'spec-decoy',
        customArena: arena,
        customSpawns: [
          { x: 240, y: 320, heading: 0 },
          { x: 400, y: 320, heading: Math.PI },
        ],
        entrants: [
          makeArchetypeBot('monte-carlo', () => {
            const u = !spawned;
            spawned = true;
            return { throttle: 0, turn: 0, fire: false, useSpecial: u };
          }),
          makeArchetypeBot('dummy', (obs) => {
            const dec = obs.visibleEnemies.find((e) => e.id.startsWith('decoy-'));
            if (dec) {
              enemySawDecoy = true;
              // Simple lead aim at moving decoy
              const t = dec.distance / 420;
              const aim = Math.atan2(dec.y + dec.vy * t - obs.self.y, dec.x + dec.vx * t - obs.self.x);
              return { throttle: 0, turn: 0, aimAngle: aim, fire: true };
            }
            return { throttle: 0, turn: 0, fire: false };
          }),
        ],
        enablePickups: false,
      });
      sim.step();
      assert.equal(sim.getSnapshot().decoys.length, 2, 'Expected 2 Quantum Decoys spawned');
      let shattered = false;
      for (let i = 0; i < 40; i++) {
        const res = sim.step();
        if (res.events.some((e) => e.type === 'decoy_shattered')) {
          shattered = true;
          break;
        }
      }
      assert.ok(enemySawDecoy, 'Enemy should see Quantum Decoys inside visibleEnemies');
      assert.ok(shattered, 'Quantum Decoy should shatter in 1 hit');
    }

    // 4. Sonar EMP Ping: reveals through fog via sonar_ping & applies EMP slow + interrupts beam charge
    {
      const arena = makeTestArena([{ col: 8, row: 8, tile: TILE_STEEL }]);
      let sawPing = false;
      let usedSonar = false;
      const sim = createSimulation({
        seed: 'spec-sonar',
        customArena: arena,
        fogRadius: 120,
        customSpawns: [
          { ...tileToWorld(6, 8, TILE_SIZE), heading: 0 },
          { ...tileToWorld(9, 8, TILE_SIZE), heading: Math.PI },
        ],
        entrants: [
          makeArchetypeBot('bayes-hunter', (obs) => {
            if (obs.recentEvents.some((e) => e.type === 'sonar_ping')) sawPing = true;
            const u = !usedSonar && obs.tick === 1;
            if (u) usedSonar = true;
            return { throttle: 0, turn: 0, fire: false, useSpecial: u };
          }),
          makeArchetypeBot('bayes-hunter', () => ({ throttle: 0, turn: 0, fire: true })),
        ],
        enablePickups: false,
      });
      sim.step(); // tick 1: second bayes starts rail charge
      const res2 = sim.step(); // tick 2: first bayes triggers Sonar EMP
      sim.step(); // tick 3: first bayes observes sonar_ping event
      const empEv = res2.events.find((e) => e.type === 'special_used' && e.specialId === 'sonar-emp');
      assert.ok(empEv && empEv.revealedCount >= 1 && empEv.empCount >= 1);
      assert.ok(sawPing, 'Caster should receive sonar_ping through fog & steel');
      const target = sim.getSnapshot().tanks.find((t) => t.id === 'bayes-hunter#2');
      assert.ok(target.empTicks > 0, 'Target within 180px should receive EMP ticks');
      assert.equal(target.chargeTicksLeft, 0, 'Sonar EMP must interrupt active rail-beam charge');
    }

    // 5. Nitro Siege-Ram: pulverizes bricks on chassis contact & deals 28 ram dmg to enemy
    {
      const arena = makeTestArena([{ col: 6, row: 8, tile: TILE_BRICK }]);
      let usedRam = false;
      const sim = createSimulation({
        seed: 'spec-ram',
        customArena: arena,
        customSpawns: [
          { ...tileToWorld(5, 8, TILE_SIZE), heading: 0 },
          { ...tileToWorld(8, 8, TILE_SIZE), heading: Math.PI },
        ],
        entrants: [
          makeArchetypeBot('greedy-blitz', () => {
            const u = !usedRam;
            usedRam = true;
            return { throttle: 1, turn: 0, fire: false, useSpecial: u };
          }),
          makeArchetypeBot('dummy', () => ({ throttle: 0, turn: 0, fire: false })),
        ],
        enablePickups: false,
      });
      let brickBroken = false;
      let ramHit = null;
      for (let i = 0; i < 35; i++) {
        const res = sim.step();
        if (res.events.some((e) => e.type === 'wall_broken')) brickBroken = true;
        if (!ramHit) ramHit = res.events.find((e) => e.type === 'ram_impact') || null;
      }
      assert.ok(brickBroken, 'Nitro Siege-Ram must smash bricks on contact');
      assert.ok(ramHit, 'Nitro Siege-Ram must slam enemy tank');
      assert.equal(ramHit.damage, SPECIAL_REGISTRY['nitro-ram'].ramDamage);
    }

    // 6. Proximity Mine Drop: arms after 18t, detonates on proximity, enforces max-3 cap
    {
      const arena = makeTestArena();
      const sim = createSimulation({
        seed: 'spec-mine',
        customArena: arena,
        mutators: ['ammo-frenzy'],
        customSpawns: [
          { x: 240, y: 320, heading: 0 },
          { x: 350, y: 320, heading: Math.PI },
        ],
        entrants: [
          makeArchetypeBot('threat-minimax', (obs) => ({
            throttle: 0,
            turn: 0,
            fire: false,
            useSpecial: obs.tick < 20,
          })),
          makeArchetypeBot('dummy', (obs) => ({
            // Wait 20 ticks so mine arms (18t), then drive straight onto it
            throttle: obs.tick >= 20 ? 1 : 0,
            turn: 0,
            fire: false,
          })),
        ],
        enablePickups: false,
      });

      sim.step();
      assert.equal(sim.getSnapshot().mines.length, 1);
      assert.equal(sim.getSnapshot().mines[0].armTicksLeft, 17);

      let detonated = null;
      for (let i = 0; i < 65; i++) {
        const res = sim.step();
        if (!detonated) detonated = res.events.find((e) => e.type === 'mine_detonated') || null;
        if (detonated) break;
      }
      assert.ok(detonated, 'Armed mine must detonate on hostile proximity');
      assert.ok(detonated.hitCount >= 1);

      // Verify max-3 active mines cap
      const simCap = createSimulation({
        seed: 'spec-mine-cap',
        customArena: makeTestArena(),
        customSpawns: [
          { x: 200, y: 320, heading: 0 },
          { x: 800, y: 320, heading: Math.PI },
        ],
        entrants: [
          makeArchetypeBot('threat-minimax', () => ({ throttle: 0.2, turn: 0, fire: false, useSpecial: true })),
          makeArchetypeBot('dummy', () => ({ throttle: 0, turn: 0, fire: false })),
        ],
        mutators: ['ammo-frenzy'],
        stormStartTick: 9999,
        maxTicks: 600,
        enablePickups: false,
      });
      let maxObservedMines = 0;
      let totalDrops = 0;
      for (let i = 0; i < 550; i++) {
        const res = simCap.step();
        totalDrops += res.events.filter((e) => e.type === 'special_used' && e.specialId === 'mine-drop').length;
        maxObservedMines = Math.max(maxObservedMines, simCap.getSnapshot().mines.length);
      }
      assert.ok(totalDrops >= 4, `Expected >=4 mine drops over 550 ticks, got ${totalDrops}`);
      assert.equal(maxObservedMines, 3, 'Max active mines per tank must be capped at 3');
    }
  });
});
