import { describe, it } from 'node:test';
import assert from 'node:assert/strict';

import { runMatch } from '../src/core/engine.js';
import {
  buildReplayUrl,
  decodeMatchConfig,
  decodeReplayHash,
  encodeMatchConfig,
  encodeReplayHash,
  hasReplayParams,
} from '../src/core/replay.js';
import { BUILTIN_STRATEGY_IDS } from '../src/strategies/index.js';

describe('URL hash replay-link codec', () => {
  it('encodes and decodes seed, map, roster, and rule overrides via URL hash', () => {
    const cfg = {
      seed: 'neon-arena #42 / demo',
      mapId: 'destructible-maze',
      entrants: ['a-star', 'flow-field', 'bayes-hunter', 'greedy-blitz'],
      fogRadius: 260,
      spawnRotation: 3,
      maxTicks: 900,
      stormStartTick: 300,
      enablePickups: false,
    };

    const hash = encodeReplayHash(cfg);
    assert.ok(hash.startsWith('#'), `Expected leading '#', got: ${hash}`);
    assert.equal(hasReplayParams(hash), true);

    const decoded = decodeReplayHash(hash);
    assert.equal(decoded.seed, cfg.seed);
    assert.equal(decoded.mapId, cfg.mapId);
    assert.deepEqual(decoded.entrants, cfg.entrants);
    assert.equal(decoded.fogRadius, 260);
    assert.equal(decoded.spawnRotation, 3);
    assert.equal(decoded.maxTicks, 900);
    assert.equal(decoded.stormStartTick, 300);
    assert.equal(decoded.enablePickups, false);
  });

  it('builds and parses full shareable replay URLs and strips stale query strings', () => {
    const cfg = {
      seed: 'share-me-77',
      mapId: 'crossfire-pillars',
      entrants: BUILTIN_STRATEGY_IDS,
      fogRadius: Infinity,
    };

    const fullUrl = buildReplayUrl('http://127.0.0.1:8080/index.html?stale=1#old', cfg);
    assert.ok(fullUrl.startsWith('http://127.0.0.1:8080/index.html#'));
    assert.equal(fullUrl.includes('stale=1'), false);

    const decoded = decodeReplayHash(fullUrl);
    assert.equal(decoded.seed, 'share-me-77');
    assert.equal(decoded.mapId, 'crossfire-pillars');
    assert.deepEqual(decoded.entrants, Array.from(BUILTIN_STRATEGY_IDS));
    assert.equal(decoded.fogRadius, Infinity);
  });

  it('accepts bare query, ?query, #hash, and #?hash formats identically', () => {
    const cfg = {
      seed: 'compat-123',
      mapId: 'fog-labyrinth',
      entrants: ['monte-carlo', 'threat-minimax'],
    };
    const raw = encodeMatchConfig(cfg);

    const variants = [raw, `?${raw}`, `#${raw}`, `#?${raw}`];
    for (const v of variants) {
      const dec = decodeMatchConfig(v);
      assert.equal(dec.seed, cfg.seed);
      assert.equal(dec.mapId, cfg.mapId);
      assert.deepEqual(dec.entrants, cfg.entrants);
    }
  });

  it('reproduces bit-identical simulation results after URL hash round-trip', () => {
    const original = runMatch({
      seed: 'hash-determinism-2026',
      mapId: 'open-yard',
      entrants: ['a-star', 'flow-field', 'monte-carlo', 'threat-minimax'],
      spawnRotation: 1,
      maxTicks: 420,
    });

    const url = buildReplayUrl('http://127.0.0.1:8080/', original.config);
    const decoded = decodeReplayHash(url);
    const replayed = runMatch(decoded);

    assert.equal(replayed.stateHash, original.stateHash);
    assert.equal(replayed.winnerId, original.winnerId);
    assert.equal(replayed.ticks, original.ticks);
    assert.deepEqual(replayed.placements, original.placements);
  });

  it('handles empty or non-replay hash strings safely', () => {
    assert.equal(hasReplayParams(''), false);
    assert.equal(hasReplayParams('#'), false);
    assert.equal(hasReplayParams('#section-top'), false);

    const fallback = decodeReplayHash('');
    assert.equal(fallback.seed, 'mindfield-1');
    assert.equal(fallback.mapId, 'open-yard');
    assert.equal(fallback.entrants, undefined);
  });
});
