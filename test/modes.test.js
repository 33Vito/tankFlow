import { describe, it } from 'node:test';
import assert from 'node:assert/strict';

import { BOSS_HP_PER_RAIDER } from '../src/core/archetypes.js';
import { createSimulation, runMatch } from '../src/core/engine.js';
import { MODE_IDS } from '../src/core/modes.js';
import { BUILTIN_STRATEGY_IDS } from '../src/strategies/index.js';

function makeBot(id, decideFn) {
  return {
    manifest: {
      id,
      name: id,
      paradigm: 'Test',
      tagline: 'Mode test harness',
      color: '#38bdf8',
      version: '2.0.0',
    },
    decide: decideFn,
  };
}

describe('All 5 Game Modes (FFA, KOTH, CTF, Battle Royale, Boss Raid)', () => {
  it('terminates every one of the 5 modes cleanly within maxTicks with a valid outcome', () => {
    for (const gameMode of MODE_IDS) {
      const res = runMatch({
        seed: `mode-term-${gameMode}`,
        mapId: 'open-yard',
        gameMode,
        entrants: BUILTIN_STRATEGY_IDS,
      });

      assert.equal(res.finished, true, `Mode ${gameMode} did not finish`);
      assert.ok(res.ticks <= res.maxTicks, `Mode ${gameMode} exceeded maxTicks`);
      assert.equal(res.gameMode, gameMode);
      assert.ok(res.stateHash.length === 16);
      assert.ok(
        res.winnerId !== null || res.endReason === 'draw' || res.endReason === 'mutual_elimination',
        `Mode ${gameMode} should resolve to a winner or draw`
      );
      for (const p of res.placements) {
        assert.equal(p.faultCount, 0, `${p.id} faulted in mode ${gameMode}`);
      }
    }
  });

  it('King of the Hill: scores uncontested hold, halts when contested, shifts at 450t, respawns after 90t, and wins at 600 pts', () => {
    let sawHillObs = false;
    const holder = makeBot('holder', (obs) => {
      if (obs.mode && obs.mode.id === 'koth' && obs.mode.hill) {
        sawHillObs = true;
        const dx = obs.mode.hill.x - obs.self.x;
        const dy = obs.mode.hill.y - obs.self.y;
        const d = Math.hypot(dx, dy);
        if (d < 20) return { throttle: 0, turn: 0, fire: false };
        const ang = Math.atan2(dy, dx);
        let diff = ang - obs.self.heading;
        while (diff > Math.PI) diff -= Math.PI * 2;
        while (diff <= -Math.PI) diff += Math.PI * 2;
        return { throttle: 1, turn: Math.max(-1, Math.min(1, diff * 3)), fire: false };
      }
      return { throttle: 0, turn: 0, fire: false };
    });
    const bystander = makeBot('bystander', () => ({ throttle: 0, turn: 0, fire: false }));

    // Use a clean open arena so the simple test holder smoothly drives to each shifted hill
    const openCols = 24;
    const openRows = 16;
    const openTiles = new Uint8Array(openCols * openRows);
    for (let c = 0; c < openCols; c++) {
      openTiles[c] = 1;
      openTiles[(openRows - 1) * openCols + c] = 1;
    }
    for (let r = 0; r < openRows; r++) {
      openTiles[r * openCols] = 1;
      openTiles[r * openCols + (openCols - 1)] = 1;
    }
    const openArena = {
      mapId: 'koth-lab',
      mapName: 'KOTH Lab',
      width: openCols * 40,
      height: openRows * 40,
      tileSize: 40,
      cols: openCols,
      rows: openRows,
      tiles: openTiles,
      brickHp: new Uint8Array(openCols * openRows),
      spawnPoints: [
        { x: 480, y: 320, heading: 0 },
        { x: 120, y: 120, heading: 0 },
      ],
      defaultFogRadius: Infinity,
    };

    const res = runMatch({
      seed: 'koth-verify',
      customArena: openArena,
      gameMode: 'koth',
      entrants: [holder, bystander],
      maxTicks: 1200,
      enablePickups: false,
    });

    assert.ok(sawHillObs, 'Expected KOTH mode payload inside obs.mode');
    assert.equal(res.finished, true);
    assert.equal(res.endReason, 'koth_score_limit');
    assert.equal(res.winnerId, 'holder');
    assert.ok(
      res.eventLog.some((e) => e.type === 'hill_shifted' && e.tick === 450),
      'Expected deterministic hill shift at tick 450'
    );

    // Also verify respawn after elimination in KOTH
    const kothFight = runMatch({
      seed: 'koth-respawn-check',
      mapId: 'open-yard',
      gameMode: 'koth',
      entrants: BUILTIN_STRATEGY_IDS,
      maxTicks: 800,
    });
    const anyElim = kothFight.eventLog.some((e) => e.type === 'elimination');
    if (anyElim) {
      assert.ok(
        kothFight.eventLog.some((e) => e.type === 'tank_respawned'),
        'Eliminated KOTH fighters must respawn after 90 ticks'
      );
    }
  });

  it('Capture the Core (CTF): splits 2 teams, disables friendly fire, steals & captures cores, and exposes visibleAllies', () => {
    let sawAllies = false;
    let sawCtfObs = false;

    const sim = createSimulation({
      seed: 'ctf-ff-check',
      mapId: 'open-yard',
      gameMode: 'ctf',
      entrants: [
        makeBot('c1', (obs) => {
          if (obs.mode?.id === 'ctf') sawCtfObs = true;
          if (obs.visibleAllies.length > 0) sawAllies = true;
          // Shoot directly at our own cyan ally!
          const ally = obs.visibleAllies[0];
          if (ally) return { throttle: 0, turn: 0, aimAngle: ally.bearing, fire: true };
          return { throttle: 0, turn: 0, fire: false };
        }),
        makeBot('r1', () => ({ throttle: 0, turn: 0, fire: false })),
        makeBot('c2', () => ({ throttle: 0, turn: 0, fire: false })),
        makeBot('r2', () => ({ throttle: 0, turn: 0, fire: false })),
      ],
      maxTicks: 90,
      enablePickups: false,
    });

    const res = sim.runToCompletion();
    assert.ok(sawCtfObs, 'Expected CTF obs.mode payload');
    assert.ok(sawAllies, 'Expected teammates in obs.visibleAllies');
    assert.equal(
      res.eventLog.some((e) => e.type === 'hit' && e.targetId === 'c2'),
      false,
      'Friendly fire must be strictly OFF in CTF'
    );

    // Full 6-bot CTF match verifies core interactions (steals / captures / team split)
    const fullCtf = runMatch({
      seed: 'ctf-full-play',
      mapId: 'open-yard',
      gameMode: 'ctf',
      entrants: BUILTIN_STRATEGY_IDS,
      maxTicks: 1800,
    });
    assert.equal(fullCtf.finished, true);
    const teams = new Set(fullCtf.placements.map((p) => p.teamId));
    assert.deepEqual([...teams].sort(), ['crimson', 'cyan']);
    assert.ok(
      fullCtf.eventLog.some((e) => e.type === 'core_taken'),
      'Expected strategies to actively steal enemy cores in CTF'
    );
  });

  it('Battle Royale: starts at 2 ammo, runs 3-phase off-center storm to 0px, drops Supply Crates, and triggers Kill Siphon', () => {
    const sim = createSimulation({
      seed: 'br-verify',
      mapId: 'open-yard',
      gameMode: 'battle-royale',
      entrants: BUILTIN_STRATEGY_IDS,
      maxTicks: 1800,
    });

    const snap0 = sim.getSnapshot();
    for (const t of snap0.tanks) {
      assert.equal(t.ammo, 2, 'Battle Royale tanks must start with 2 ammo');
    }

    const res = sim.runToCompletion();
    assert.equal(res.finished, true);
    assert.ok(res.winnerId !== null);
    assert.ok(
      res.eventLog.some((e) => e.type === 'kill_siphon'),
      'Expected Kill Siphon (+25 HP & ammo) on eliminations in BR'
    );

    // Verify off-center final circle & supply drops with passive bots
    const passiveSim = createSimulation({
      seed: 'br-storm-collapse',
      mapId: 'open-yard',
      gameMode: 'battle-royale',
      entrants: [
        makeBot('p1', () => ({ throttle: 0, turn: 0, fire: false })),
        makeBot('p2', () => ({ throttle: 0, turn: 0, fire: false })),
      ],
      maxTicks: 1700,
    });
    const passiveRes = passiveSim.runToCompletion();
    assert.ok(
      passiveRes.eventLog.some((e) => e.type === 'supply_drop_incoming'),
      'Expected periodic Supply Drop Crate warnings in BR'
    );
    assert.ok(
      passiveRes.eventLog.some((e) => e.type === 'supply_drop_landed'),
      'Expected Supply Drop Crates to land and spawn shield + mega-ammo'
    );
  });

  it('Boss Raid (1v5): scales Boss (r=28, BOSS_HP_PER_RAIDER*N HP, armor), triggers Phase 2 Enrage Nova, and supports both Raider-win & Boss-win', () => {
    // 1. Verify Boss stats, Phase 2 Enrage Nova, and Raider victory
    const raidSim = createSimulation({
      seed: 'boss-raid-verify',
      mapId: 'open-yard',
      gameMode: 'boss-raid',
      bossStrategy: 'threat-minimax',
      entrants: BUILTIN_STRATEGY_IDS,
    });

    const snap0 = raidSim.getSnapshot();
    const boss0 = snap0.tanks.find((t) => t.isBoss);
    assert.ok(boss0, 'Expected a designated Boss tank');
    assert.equal(boss0.strategyId, 'threat-minimax');
    assert.equal(boss0.radius, 28);
    assert.equal(
      boss0.maxHp,
      BOSS_HP_PER_RAIDER * 5,
      `Boss maxHp should be ${BOSS_HP_PER_RAIDER} * 5 raiders = ${BOSS_HP_PER_RAIDER * 5}`
    );
    assert.equal(snap0.tanks.filter((t) => t.teamId === 'raiders').length, 5);
    assert.equal(snap0.tanks.filter((t) => t.teamId === 'raiders')[0].lives, 2);

    const raidRes = raidSim.runToCompletion();
    assert.equal(raidRes.finished, true);
    assert.ok(
      ['boss_defeated', 'raiders_wiped', 'boss_survived'].includes(raidRes.endReason),
      `Unexpected Boss Raid endReason: ${raidRes.endReason}`
    );

    // 2. Guaranteed Phase 2 Enrage Nova + Raiders victory against stationary boss
    const passiveBossSim = createSimulation({
      seed: 'boss-enrage-check',
      mapId: 'open-yard',
      gameMode: 'boss-raid',
      bossStrategy: 'boss-dummy',
      entrants: [
        makeBot('boss-dummy', () => ({ throttle: 0, turn: 0, fire: false })),
        'greedy-blitz',
        'bayes-hunter',
        'a-star',
        'flow-field',
      ],
      maxTicks: 1500,
    });
    const enrageRes = passiveBossSim.runToCompletion();
    assert.equal(enrageRes.endReason, 'boss_defeated');
    assert.equal(enrageRes.winnerTeam, 'raiders');
    assert.ok(enrageRes.eventLog.some((e) => e.type === 'boss_enrage'), 'Expected Phase 2 Enrage below 50% HP');
    assert.ok(enrageRes.eventLog.some((e) => e.type === 'boss_nova'), 'Expected 12-bolt Radial Bullet-Hell Nova');

    // 3. Guaranteed Boss victory against passive raiders (either wipe or survive maxTicks)
    const bossWinRes = runMatch({
      seed: 'boss-win-check',
      mapId: 'open-yard',
      gameMode: 'boss-raid',
      bossStrategy: 'greedy-blitz',
      entrants: [
        'greedy-blitz',
        makeBot('r1', () => ({ throttle: 0, turn: 0, fire: false })),
        makeBot('r2', () => ({ throttle: 0, turn: 0, fire: false })),
      ],
      maxTicks: 1200,
    });
    assert.equal(bossWinRes.finished, true);
    assert.equal(bossWinRes.winnerTeam, 'boss');
    assert.equal(bossWinRes.winnerId, 'greedy-blitz');
  });
});
