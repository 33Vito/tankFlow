import { describe, it } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs/promises';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

import { createSimulation, runMatch } from '../src/core/engine.js';
import { MODE_IDS } from '../src/core/modes.js';
import { decodeMatchConfig, encodeMatchConfig } from '../src/core/replay.js';
import { BUILTIN_STRATEGY_IDS } from '../src/strategies/index.js';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const SRC_DIR = path.resolve(__dirname, '../src');

async function collectJsFiles(dir) {
  const entries = await fs.readdir(dir, { withFileTypes: true });
  const files = [];
  for (const e of entries) {
    const full = path.join(dir, e.name);
    if (e.isDirectory()) {
      files.push(...(await collectJsFiles(full)));
    } else if (e.name.endsWith('.js')) {
      files.push(full);
    }
  }
  return files;
}

describe('Determinism, overlay parity, and pure core guarantees', () => {
  it('produces identical state hash, ticks, winner, and events for the same seed', () => {
    const cfg = {
      seed: 'det-alpha-42',
      mapId: 'crossfire-pillars',
      entrants: BUILTIN_STRATEGY_IDS,
      maxTicks: 900,
    };
    const r1 = runMatch(cfg);
    const r2 = runMatch(cfg);

    assert.equal(r1.stateHash, r2.stateHash);
    assert.equal(r1.ticks, r2.ticks);
    assert.equal(r1.winnerId, r2.winnerId);
    assert.equal(r1.endReason, r2.endReason);
    assert.deepEqual(r1.placements, r2.placements);
    assert.equal(r1.eventLog.length, r2.eventLog.length);
  });

  it('produces different state hashes for different seeds', () => {
    const r1 = runMatch({
      seed: 'seed-one',
      mapId: 'open-yard',
      entrants: BUILTIN_STRATEGY_IDS,
      maxTicks: 600,
    });
    const r2 = runMatch({
      seed: 'seed-two',
      mapId: 'open-yard',
      entrants: BUILTIN_STRATEGY_IDS,
      maxTicks: 600,
    });

    assert.notEqual(r1.stateHash, r2.stateHash);
  });

  it('preserves bit-identical state hashes with collectDebug true vs false (overlay parity)', () => {
    const baseCfg = {
      seed: 'overlay-parity-7',
      mapId: 'destructible-maze',
      entrants: BUILTIN_STRATEGY_IDS,
      maxTicks: 500,
    };

    const simOff = createSimulation({ ...baseCfg, collectDebug: false });
    const simOn = createSimulation({ ...baseCfg, collectDebug: true });

    let observedOverlays = 0;
    while (!simOff.isFinished() && !simOn.isFinished()) {
      const sOff = simOff.step();
      const sOn = simOn.step();
      assert.equal(
        sOn.stateHash,
        sOff.stateHash,
        `State hash diverged at tick ${sOn.tick} when collectDebug was toggled`
      );
      if (Object.keys(sOn.overlays).length > 0) observedOverlays++;
      assert.equal(Object.keys(sOff.overlays).length, 0);
    }

    assert.ok(observedOverlays > 0, 'Expected MindRay overlays to be emitted when collectDebug=true');
    assert.equal(simOn.getStateHash(), simOff.getStateHash());
  });

  it('reproduces identical state hash after MatchConfig URL query round-trip', () => {
    const original = runMatch({
      seed: 'url-replay-99',
      mapId: 'fog-labyrinth',
      entrants: BUILTIN_STRATEGY_IDS,
      spawnRotation: 2,
      maxTicks: 400,
    });

    const query = encodeMatchConfig(original.config);
    const decoded = decodeMatchConfig(query);
    const replayed = runMatch(decoded);

    assert.equal(replayed.stateHash, original.stateHash);
    assert.equal(replayed.winnerId, original.winnerId);
    assert.equal(replayed.ticks, original.ticks);
  });

  it('guarantees per-mode determinism (same seed == hash, different seed != hash) and overlay hash parity across all 5 modes', () => {
    for (const gameMode of MODE_IDS) {
      const cfgA = {
        seed: `mode-det-A-${gameMode}`,
        mapId: gameMode === 'ctf' ? 'open-yard' : 'warp-nexus',
        gameMode,
        mutators: ['meteor-shower'],
        entrants: BUILTIN_STRATEGY_IDS,
        maxTicks: 320,
      };
      const r1 = runMatch({ ...cfgA, collectDebug: false });
      const r2 = runMatch({ ...cfgA, collectDebug: true });
      const rDiff = runMatch({ ...cfgA, seed: `mode-det-B-${gameMode}`, collectDebug: false });

      assert.equal(r1.stateHash, r2.stateHash, `Overlay parity broke in mode ${gameMode}`);
      assert.notEqual(r1.stateHash, rDiff.stateHash, `Different seeds collided in mode ${gameMode}`);
    }
  });

  it('isolates MonteCarlo weapon PRNG stream from opponent strategy RNG streams', () => {
    const seqWithFlak = [];
    const seqWithoutFlak = [];

    const makeObserverBot = (bucket) => ({
      manifest: { id: 'rng-probe', name: 'Probe', paradigm: 'Test', tagline: '', color: '#fff', version: '1' },
      decide(_obs, rng) {
        bucket.push(rng.next());
        return { throttle: 0, turn: 0, fire: false };
      },
    });

    const mcFire = {
      manifest: { id: 'monte-carlo', name: 'MC', paradigm: 'Test', tagline: '', color: '#bf00ff', version: '2' },
      decide() {
        return { throttle: 0, turn: 0, aimAngle: 0, fire: true };
      },
    };
    const mcIdle = {
      manifest: { id: 'monte-carlo', name: 'MC', paradigm: 'Test', tagline: '', color: '#bf00ff', version: '2' },
      decide() {
        return { throttle: 0, turn: 0, fire: false };
      },
    };

    runMatch({
      seed: 'weapon-rng-iso',
      mapId: 'open-yard',
      entrants: [mcFire, makeObserverBot(seqWithFlak)],
      maxTicks: 90,
      enablePickups: false,
    });
    runMatch({
      seed: 'weapon-rng-iso',
      mapId: 'open-yard',
      entrants: [mcIdle, makeObserverBot(seqWithoutFlak)],
      maxTicks: 90,
      enablePickups: false,
    });

    assert.equal(seqWithFlak.length, 90);
    assert.deepEqual(seqWithFlak, seqWithoutFlak, 'Weapon PRNG draws must never perturb opponent RNG');
  });

  it('contains zero DOM, window, Date.now, or Math.random references in pure simulation dirs (core, strategies, tournament)', async () => {
    const pureDirs = ['core', 'strategies', 'tournament'].map((d) => path.join(SRC_DIR, d));
    const files = [];
    for (const dir of pureDirs) {
      files.push(...(await collectJsFiles(dir)));
    }
    assert.ok(files.length >= 10, 'Expected pure source files under src/core, src/strategies, src/tournament');

    const forbidden = [
      /\bMath\.random\s*\(/,
      /\bDate\.now\s*\(/,
      /\bwindow\./,
      /\bdocument\./,
      /\bHTMLCanvasElement\b/,
    ];

    for (const file of files) {
      const raw = await fs.readFile(file, 'utf8');
      // Strip block and line comments so only executable code is scanned
      const code = raw.replace(/\/\*[\s\S]*?\*\//g, '').replace(/\/\/.*$/gm, '');
      for (const pattern of forbidden) {
        assert.ok(
          !pattern.test(code),
          `Forbidden non-deterministic or DOM token ${pattern} found in ${file}`
        );
      }
    }
  });
});
