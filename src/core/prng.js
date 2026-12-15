/**
 * Deterministic seeded PRNG (xoshiro128**) with isolated per-tank per-tick sub-streams.
 * Never touches Math.random() or Date.now().
 */

/**
 * FNV-1a 32-bit string hash.
 * @param {string | number} input
 * @returns {number} unsigned 32-bit integer
 */
export function hashString32(input) {
  const str = String(input);
  let h = 0x811c9dc5;
  for (let i = 0; i < str.length; i++) {
    h ^= str.charCodeAt(i);
    h = Math.imul(h, 0x01000193);
  }
  return h >>> 0;
}

/**
 * Murmur3 32-bit avalanche finalizer.
 * @param {number} x
 * @returns {number}
 */
function fmix32(x) {
  let h = x >>> 0;
  h ^= h >>> 16;
  h = Math.imul(h, 0x85ebca6b);
  h ^= h >>> 13;
  h = Math.imul(h, 0xc2b2ae35);
  h ^= h >>> 16;
  return h >>> 0;
}

/**
 * cyrb128 hash: produces four well-mixed 32-bit unsigned integers from a seed string.
 * @param {string | number} seed
 * @returns {[number, number, number, number]}
 */
export function hashSeed128(seed) {
  const str = String(seed);
  let h1 = 1779033703;
  let h2 = 3144134277;
  let h3 = 1013904242;
  let h4 = 2773480762;
  for (let i = 0; i < str.length; i++) {
    const k = str.charCodeAt(i);
    h1 = h2 ^ Math.imul(h1 ^ k, 597399067);
    h2 = h3 ^ Math.imul(h2 ^ k, 2869860233);
    h3 = h4 ^ Math.imul(h3 ^ k, 951274213);
    h4 = h1 ^ Math.imul(h4 ^ k, 2716044179);
  }
  h1 = Math.imul(h3 ^ (h1 >>> 18), 597399067);
  h2 = Math.imul(h4 ^ (h2 >>> 22), 2869860233);
  h3 = Math.imul(h1 ^ (h3 >>> 17), 951274213);
  h4 = Math.imul(h2 ^ (h4 >>> 19), 2716044179);
  h1 ^= h2 ^ h3 ^ h4;
  h2 ^= h1;
  h3 ^= h1;
  h4 ^= h1;
  const s0 = h1 >>> 0;
  const s1 = h2 >>> 0;
  const s2 = h3 >>> 0;
  const s3 = h4 >>> 0;
  // xoshiro128** requires non-all-zero state
  if ((s0 | s1 | s2 | s3) === 0) {
    return [0x9e3779b9, 0x243f6a88, 0xb7e15162, 0xdeadbeef];
  }
  return [s0, s1, s2, s3];
}

/**
 * Create a xoshiro128** DeterministicRng directly from four uint32 state words.
 * @param {number} a
 * @param {number} b
 * @param {number} c
 * @param {number} d
 * @returns {import('./constants.js').DeterministicRng}
 */
function createXoshiro128ss(a, b, c, d) {
  let s0 = a >>> 0;
  let s1 = b >>> 0;
  let s2 = c >>> 0;
  let s3 = d >>> 0;
  if ((s0 | s1 | s2 | s3) === 0) {
    s0 = 0x9e3779b9;
    s1 = 0x243f6a88;
    s2 = 0xb7e15162;
    s3 = 0x85ebca6b;
  }

  function nextUint32() {
    const t1 = Math.imul(s1, 5);
    const result = Math.imul((t1 << 7) | (t1 >>> 25), 9);
    const t = s1 << 9;

    s2 ^= s0;
    s3 ^= s1;
    s1 ^= s2;
    s0 ^= s3;

    s2 ^= t;
    s3 = (s3 << 11) | (s3 >>> 21);

    return result >>> 0;
  }

  function next() {
    return nextUint32() / 4294967296;
  }

  function range(min, max) {
    return min + next() * (max - min);
  }

  function int(min, maxInclusive) {
    const lo = Math.ceil(min);
    const hi = Math.floor(maxInclusive);
    if (hi <= lo) return lo;
    const span = hi - lo + 1;
    return lo + Math.floor(next() * span);
  }

  function chance(probability) {
    return next() < probability;
  }

  function pick(items) {
    if (!items || items.length === 0) {
      throw new Error('Cannot pick from an empty array');
    }
    return items[Math.floor(next() * items.length)];
  }

  function shuffle(items) {
    const copy = Array.from(items);
    for (let i = copy.length - 1; i > 0; i--) {
      const j = Math.floor(next() * (i + 1));
      const tmp = copy[i];
      copy[i] = copy[j];
      copy[j] = tmp;
    }
    return copy;
  }

  return { next, range, int, chance, pick, shuffle };
}

/**
 * Create a deterministic PRNG from a string or number seed.
 * @param {string | number} seed
 * @returns {import('./constants.js').DeterministicRng}
 */
export function createRng(seed) {
  const [s0, s1, s2, s3] = hashSeed128(seed);
  return createXoshiro128ss(s0, s1, s2, s3);
}

/**
 * Fast, allocation-minimal state derivation from pre-hashed uint32 components.
 * @param {number} seedHash
 * @param {number} streamHash
 * @param {number} step
 * @returns {import('./constants.js').DeterministicRng}
 */
export function deriveRngFromHashes(seedHash, streamHash, step) {
  const stepU32 = step >>> 0;
  const s0 = fmix32(seedHash ^ Math.imul(streamHash, 0x9e3779b1) ^ Math.imul(stepU32, 0x85ebca77));
  const s1 = fmix32(streamHash ^ Math.imul(stepU32 + 1, 0xc2b2ae3d) ^ Math.imul(seedHash, 0x27d4eb2f));
  const s2 = fmix32(stepU32 ^ Math.imul(seedHash + 0x165667b1, 0x6c8e9cf5) ^ streamHash);
  const s3 = fmix32((s0 ^ s1 ^ s2) + 0x9e3779b9);
  return createXoshiro128ss(s0, s1, s2, s3);
}

/**
 * Derive an isolated per-tank, per-tick deterministic PRNG sub-stream.
 * Guarantees that any number of calls inside one tank's strategy never perturbs
 * the world stream or any other tank's stream.
 * @param {string | number} matchSeed
 * @param {string | number} tankId
 * @param {number} tick
 * @returns {import('./constants.js').DeterministicRng}
 */
export function deriveRng(matchSeed, tankId, tick) {
  return deriveRngFromHashes(hashString32(matchSeed), hashString32(tankId), tick);
}

/**
 * Create a pre-hashed deriver bound to a matchSeed for fast hot-loop usage.
 * Produces bit-identical streams to `deriveRng(matchSeed, streamId, step)`.
 * @param {string | number} matchSeed
 */
export function createStreamDeriver(matchSeed) {
  const seedHash = hashString32(matchSeed);
  /** @type {Map<string, number>} */
  const cache = new Map();

  /**
   * @param {string | number} streamId
   * @param {number} step
   * @returns {import('./constants.js').DeterministicRng}
   */
  function derive(streamId, step) {
    const key = String(streamId);
    let streamHash = cache.get(key);
    if (streamHash === undefined) {
      streamHash = hashString32(key);
      cache.set(key, streamHash);
    }
    return deriveRngFromHashes(seedHash, streamHash, step);
  }

  return { derive, seedHash };
}
