import { describe, it } from 'node:test';
import assert from 'node:assert/strict';

import { createSimulation, runMatch } from '../src/core/engine.js';
import { MAP_IDS } from '../src/core/maps.js';
import { MODE_IDS } from '../src/core/modes.js';
import {
  BUILTIN_STRATEGY_IDS,
  createStrategyInstance,
  getStrategyIds,
  listStrategies,
} from '../src/strategies/index.js';

describe('Registered strategies: contracts, Mind-Ray overlays, diversity, and performance', () => {
  it('registers all 6 Mind-Ray strategies with complete manifests', () => {
    const ids = getStrategyIds();
    for (const expectedId of BUILTIN_STRATEGY_IDS) {
      assert.ok(ids.includes(expectedId), `Missing built-in strategy: ${expectedId}`);
    }
    const manifests = listStrategies();
    assert.ok(manifests.length >= 6);
    for (const m of manifests) {
      assert.ok(typeof m.id === 'string' && m.id.length > 0);
      assert.ok(typeof m.name === 'string' && m.name.length > 0);
      assert.ok(typeof m.paradigm === 'string' && m.paradigm.length > 0);
      assert.ok(typeof m.tagline === 'string' && m.tagline.length > 0);
      assert.ok(typeof m.color === 'string' && m.color.startsWith('#'));
      assert.ok(typeof m.version === 'string' && m.version.length > 0);
    }
  });

  it('runs every registered strategy through a full match without throwing or faulting', () => {
    for (const id of getStrategyIds()) {
      const result = runMatch({
        seed: `solo-verify-${id}`,
        mapId: 'destructible-maze',
        entrants: [id, 'greedy-blitz'],
        maxTicks: 900,
        collectDebug: true,
      });

      assert.equal(result.finished, true);
      assert.ok(result.ticks <= 900);
      for (const p of result.placements) {
        assert.equal(p.faultCount, 0, `Strategy ${p.id} faulted ${p.faultCount} times`);
      }
    }
  });

  it('emits meaningful, paradigm-specific MindRayOverlay data for each of the 6 brains', () => {
    const sim = createSimulation({
      seed: 'mindray-overlay-inspect',
      mapId: 'crossfire-pillars',
      entrants: BUILTIN_STRATEGY_IDS,
      maxTicks: 240,
      collectDebug: true,
    });

    /** @type {Record<string, { labels: Set<string>, paths: number, ghostPaths: number, tiles: Set<string>, vectors: number, markers: number }>} */
    const seen = {};
    for (const id of BUILTIN_STRATEGY_IDS) {
      seen[id] = {
        labels: new Set(),
        paths: 0,
        ghostPaths: 0,
        tiles: new Set(),
        vectors: 0,
        markers: 0,
      };
    }

    for (let t = 0; t < 120 && !sim.isFinished(); t++) {
      const stepRes = sim.step();
      for (const [tankId, ov] of Object.entries(stepRes.overlays)) {
        const rec = seen[tankId];
        if (!rec || !ov) continue;
        if (ov.intentLabel) rec.labels.add(ov.intentLabel);
        if (Array.isArray(ov.paths)) {
          rec.paths += ov.paths.length;
          for (const p of ov.paths) {
            if (p.style === 'ghost') rec.ghostPaths++;
          }
        }
        if (Array.isArray(ov.tiles)) {
          for (const tile of ov.tiles) rec.tiles.add(tile.kind);
        }
        if (Array.isArray(ov.vectors)) rec.vectors += ov.vectors.length;
        if (Array.isArray(ov.markers)) rec.markers += ov.markers.length;
      }
    }

    // Verify each brain's signature Mind-Ray visuals
    assert.ok(seen['a-star'].paths > 0, 'A-Star should emit planned paths');
    assert.ok(seen['a-star'].tiles.has('explored'), 'A-Star should emit explored tiles');

    assert.ok(seen['flow-field'].vectors > 0, 'FlowField should emit force vectors');

    assert.ok(seen['monte-carlo'].ghostPaths > 10, 'MonteCarlo should emit fanning ghost rollouts');

    assert.ok(seen['bayes-hunter'].tiles.has('belief'), 'BayesHunter should emit belief heatmap tiles');
    assert.ok(seen['bayes-hunter'].markers > 0, 'BayesHunter should emit intercept markers');

    assert.ok(seen['greedy-blitz'].vectors > 0, 'GreedyBlitz should emit target-lock vectors');
    assert.ok(seen['greedy-blitz'].markers > 0, 'GreedyBlitz should emit target markers');

    assert.ok(
      seen['threat-minimax'].tiles.has('safe') || seen['threat-minimax'].tiles.has('danger'),
      'ThreatMinimax should emit danger/safe cover tiles'
    );
    assert.ok(seen['threat-minimax'].markers > 0, 'ThreatMinimax should emit peek/safe markers');

    for (const id of BUILTIN_STRATEGY_IDS) {
      assert.ok(seen[id].labels.size > 0, `${id} should emit intentLabel strings`);
    }
  });

  it('produces genuinely distinct trajectories across all 6 strategies on the same map & seed', () => {
    const finalPositions = new Set();

    for (const id of BUILTIN_STRATEGY_IDS) {
      const sim = createSimulation({
        seed: 'behavior-diff-seed',
        mapId: 'destructible-maze',
        entrants: [id, 'greedy-blitz'],
        maxTicks: 80,
      });
      for (let t = 0; t < 60 && !sim.isFinished(); t++) sim.step();
      const snap = sim.getSnapshot();
      const firstTank = snap.tanks.find((tk) => tk.strategyId === id && tk.id === id) || snap.tanks[0];
      const key = `${Math.round(firstTank.x / 4)},${Math.round(firstTank.y / 4)}`;
      finalPositions.add(key);
    }

    // At least 4 distinct positions after 60 ticks starting from identical spawn slot 0
    assert.ok(
      finalPositions.size >= 4,
      `Expected distinct trajectories across strategies, only got ${finalPositions.size} unique positions`
    );
  });

  it('runs 6-tank FFA comfortably under the 30 Hz browser tick budget (< 10 ms/tick)', () => {
    const start = performance.now();
    let totalTicks = 0;
    for (const mapId of MAP_IDS) {
      const res = runMatch({
        seed: `perf-${mapId}`,
        mapId,
        entrants: BUILTIN_STRATEGY_IDS,
        maxTicks: 400,
        collectDebug: true,
      });
      totalTicks += res.ticks;
    }
    const elapsedMs = performance.now() - start;
    const msPerTick = elapsedMs / Math.max(1, totalTicks);
    assert.ok(
      msPerTick < 10,
      `Simulation with 6 brains + overlays took ${msPerTick.toFixed(2)} ms/tick (budget < 33ms, target < 10ms)`
    );
  });

  it('creates isolated per-tank instances for mirror matches', () => {
    const a = createStrategyInstance('bayes-hunter');
    const b = createStrategyInstance('bayes-hunter');
    assert.notEqual(a, b);
    const res = runMatch({
      seed: 'mirror-match',
      mapId: 'fog-labyrinth',
      entrants: ['bayes-hunter', 'bayes-hunter'],
      maxTicks: 300,
    });
    assert.equal(res.finished, true);
    assert.equal(res.placements.length, 2);
  });

  it('runs every built-in strategy across all 5 game modes without throwing or faulting', () => {
    for (const gameMode of MODE_IDS) {
      const res = runMatch({
        seed: `all-brains-${gameMode}`,
        mapId: gameMode === 'boss-raid' ? 'open-yard' : 'reactor-foundry',
        gameMode,
        entrants: BUILTIN_STRATEGY_IDS,
        maxTicks: 420,
        collectDebug: true,
      });
      assert.equal(res.finished, true);
      for (const p of res.placements) {
        assert.equal(p.faultCount, 0, `Strategy ${p.id} faulted in ${gameMode}`);
      }
    }
  });

  it('emits Round 2 Weapon Mind-Ray overlays (ricochet, cones, beam, arc, rings) and uses specials intelligently', () => {
    const sim = createSimulation({
      seed: 'weapon-mindray-inspect',
      mapId: 'crossfire-pillars',
      entrants: BUILTIN_STRATEGY_IDS,
      maxTicks: 320,
      collectDebug: true,
    });

    const stylesSeen = new Set();
    let conesSeen = 0;
    let ringsSeen = 0;
    const specialsUsed = new Set();

    for (let t = 0; t < 280 && !sim.isFinished(); t++) {
      const stepRes = sim.step();
      for (const ev of stepRes.events) {
        if (ev.type === 'special_used') specialsUsed.add(ev.specialId);
      }
      for (const ov of Object.values(stepRes.overlays)) {
        if (!ov) continue;
        if (Array.isArray(ov.paths)) {
          for (const p of ov.paths) stylesSeen.add(p.style);
        }
        if (Array.isArray(ov.cones)) conesSeen += ov.cones.length;
        if (Array.isArray(ov.rings)) ringsSeen += ov.rings.length;
      }
    }

    assert.ok(stylesSeen.has('ricochet'), 'A-Star should emit ricochet Mind-Ray paths');
    assert.ok(stylesSeen.has('beam'), 'BayesHunter should emit beam Mind-Ray sightlines');
    assert.ok(conesSeen > 0, 'MonteCarlo / GreedyBlitz should emit cone Mind-Rays');
    assert.ok(ringsSeen > 0, 'FlowField / BayesHunter / ThreatMinimax should emit ring Mind-Rays');
    assert.ok(specialsUsed.size >= 3, `Expected strategies to actively trigger specials, saw: ${[...specialsUsed].join(', ')}`);
  });

  it('keeps legacy Round 1 strategies (without useSpecial/targetPoint) running with 0 faults in all 5 modes', () => {
    const legacyBot = {
      manifest: {
        id: 'legacy-r1-bot',
        name: 'LegacyR1',
        paradigm: 'Legacy',
        tagline: 'Round 1 action shape only',
        color: '#94a3b8',
        version: '1.0.0',
      },
      decide(obs) {
        const foe = obs.visibleEnemies[0];
        return {
          throttle: 0.5,
          turn: 0.2,
          aimAngle: foe ? foe.bearing : obs.self.heading,
          fire: Boolean(foe),
        };
      },
    };

    for (const gameMode of MODE_IDS) {
      const res = runMatch({
        seed: `legacy-compat-${gameMode}`,
        mapId: 'open-yard',
        gameMode,
        entrants: [legacyBot, 'a-star', 'greedy-blitz', 'threat-minimax'],
        maxTicks: 260,
      });
      const legacyRow = res.placements.find((p) => p.id === 'legacy-r1-bot');
      assert.ok(legacyRow);
      assert.equal(legacyRow.faultCount, 0, `Legacy bot faulted in ${gameMode}`);
    }
  });

  it('keeps 6-brain Overdrive + Meteor Shower + overlays under the 10 ms/tick performance budget', () => {
    const start = performance.now();
    const res = runMatch({
      seed: 'perf-overdrive-meteors',
      mapId: 'warp-nexus',
      mutators: ['meteor-shower', 'ammo-frenzy'],
      entrants: BUILTIN_STRATEGY_IDS,
      maxTicks: 500,
      collectDebug: true,
    });
    const elapsedMs = performance.now() - start;
    const msPerTick = elapsedMs / Math.max(1, res.ticks);
    assert.ok(
      msPerTick < 10,
      `Overdrive 6-brain + Meteor Shower took ${msPerTick.toFixed(2)} ms/tick (budget < 10ms)`
    );
  });
});
