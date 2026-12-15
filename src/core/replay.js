/**
 * Compact MatchConfig <-> URL hash / query string codec.
 * Supports Round 1 parameters plus Round 2 Overdrive params (mode, mut, boss, parity)
 * with 100% backward compatibility.
 * Zero DOM dependencies — runs identically in Node and browsers.
 */

import { DEFAULT_MAX_TICKS, SIM_VERSION } from './constants.js';

/**
 * Extract raw parameter string from a bare query, ?query, #hash, #?query, or full URL.
 * @param {unknown} input
 * @returns {string}
 */
function extractParamString(input) {
  if (typeof input !== 'string') return '';
  let raw = input.trim();
  if (!raw) return '';

  if (/^[a-zA-Z][a-zA-Z0-9+.-]*:\/\//.test(raw)) {
    try {
      const parsed = new URL(raw);
      if (parsed.hash && parsed.hash.length > 1) {
        raw = parsed.hash;
      } else if (parsed.search && parsed.search.length > 1) {
        raw = parsed.search;
      } else {
        return '';
      }
    } catch {
      // Fall through to raw string stripping
    }
  }

  while (raw.startsWith('#') || raw.startsWith('?')) {
    raw = raw.slice(1);
  }
  return raw;
}

/**
 * Encode a MatchConfig into a deterministic URL parameter string (without leading '?' or '#').
 * @param {{
 *   seed?: string | number,
 *   mapId?: string,
 *   gameMode?: string,
 *   mutators?: readonly string[],
 *   bossStrategy?: string | null,
 *   parityMode?: boolean,
 *   entrants?: readonly (string | { id?: string, strategy?: any, manifest?: { id: string } })[],
 *   fogRadius?: number,
 *   maxTicks?: number,
 *   stormStartTick?: number,
 *   spawnRotation?: number,
 *   enablePickups?: boolean,
 * }} config
 * @returns {string}
 */
export function encodeMatchConfig(config) {
  const params = new URLSearchParams();
  params.set('v', SIM_VERSION);
  params.set('seed', String(config.seed ?? 'mindfield-1'));
  params.set('map', String(config.mapId ?? 'open-yard'));

  if (config.gameMode && config.gameMode !== 'ffa') {
    params.set('mode', String(config.gameMode));
  }

  if (Array.isArray(config.mutators) && config.mutators.length > 0) {
    params.set('mut', config.mutators.join(','));
  }

  if (config.bossStrategy) {
    params.set('boss', String(config.bossStrategy));
  }

  if (config.parityMode === true) {
    params.set('parity', '1');
  }

  if (config.fogRadius !== undefined) {
    params.set('fog', Number.isFinite(config.fogRadius) ? String(config.fogRadius) : '0');
  }
  if (config.spawnRotation) {
    params.set('rot', String(config.spawnRotation));
  }
  if (config.maxTicks !== undefined && config.maxTicks !== DEFAULT_MAX_TICKS) {
    params.set('maxTicks', String(config.maxTicks));
  }
  if (config.stormStartTick !== undefined && Number.isFinite(config.stormStartTick)) {
    params.set('stormStart', String(config.stormStartTick));
  }
  if (config.enablePickups === false) {
    params.set('pickups', '0');
  }

  if (Array.isArray(config.entrants) && config.entrants.length > 0) {
    const botIds = config.entrants.map((e) => {
      if (typeof e === 'string') return e;
      if (e && typeof e === 'object') {
        if (typeof e.strategy === 'string') return e.strategy;
        if (e.strategy && e.strategy.manifest && e.strategy.manifest.id) return e.strategy.manifest.id;
        if (e.manifest && e.manifest.id) return e.manifest.id;
        if (e.id) return e.id;
      }
      return 'unknown';
    });
    params.set('bots', botIds.join(','));
  }

  return params.toString();
}

/**
 * Encode a MatchConfig into a URL hash fragment (with leading '#').
 * @param {Parameters<typeof encodeMatchConfig>[0]} config
 * @returns {string}
 */
export function encodeReplayHash(config) {
  return `#${encodeMatchConfig(config)}`;
}

/**
 * Build a full shareable replay URL from a base URL and MatchConfig using the URL hash.
 * @param {string} baseUrl
 * @param {Parameters<typeof encodeMatchConfig>[0]} config
 * @returns {string}
 */
export function buildReplayUrl(baseUrl, config) {
  const hash = encodeReplayHash(config);
  try {
    const parsed = new URL(baseUrl);
    parsed.search = '';
    parsed.hash = hash;
    return parsed.toString();
  } catch {
    const clean = String(baseUrl || '').split('#')[0].split('?')[0];
    return `${clean}${hash}`;
  }
}

/**
 * Return true if the input hash/query/URL contains explicit replay parameters.
 * @param {unknown} input
 * @returns {boolean}
 */
export function hasReplayParams(input) {
  const raw = extractParamString(input);
  if (!raw) return false;
  const params = new URLSearchParams(raw);
  return (
    params.has('seed') ||
    params.has('map') ||
    params.has('bots') ||
    params.has('mode') ||
    params.has('mut') ||
    params.has('boss') ||
    params.has('parity')
  );
}

/**
 * Decode a URL query string, hash fragment, or full URL into a MatchConfig object.
 * @param {string} queryOrHash
 */
export function decodeMatchConfig(queryOrHash) {
  const raw = extractParamString(queryOrHash);
  const params = new URLSearchParams(raw);

  /** @type {Record<string, any>} */
  const config = {
    version: params.get('v') || SIM_VERSION,
    seed: params.get('seed') || 'mindfield-1',
    mapId: params.get('map') || 'open-yard',
  };

  const modeParam = params.get('mode');
  if (modeParam && modeParam.trim()) {
    config.gameMode = modeParam.trim().toLowerCase();
  }

  const mutParam = params.get('mut');
  if (mutParam && mutParam.trim()) {
    const list = mutParam
      .split(',')
      .map((s) => s.trim())
      .filter(Boolean);
    if (list.length > 0) {
      config.mutators = list;
    }
  }

  const bossParam = params.get('boss');
  if (bossParam && bossParam.trim()) {
    config.bossStrategy = bossParam.trim();
  }

  const parityParam = params.get('parity');
  if (parityParam === '1' || parityParam === 'true') {
    config.parityMode = true;
  }

  const fogParam = params.get('fog');
  if (fogParam !== null && fogParam !== '') {
    const n = Number(fogParam);
    if (Number.isFinite(n)) {
      config.fogRadius = n > 0 ? n : Infinity;
    }
  }

  const rotParam = params.get('rot');
  if (rotParam !== null && rotParam !== '' && Number.isFinite(Number(rotParam))) {
    config.spawnRotation = Math.trunc(Number(rotParam));
  }

  const maxTicksParam = params.get('maxTicks');
  if (maxTicksParam !== null && Number.isFinite(Number(maxTicksParam)) && Number(maxTicksParam) > 0) {
    config.maxTicks = Math.trunc(Number(maxTicksParam));
  }

  const stormStartParam = params.get('stormStart');
  if (
    stormStartParam !== null &&
    stormStartParam !== '' &&
    Number.isFinite(Number(stormStartParam)) &&
    Number(stormStartParam) >= 0
  ) {
    config.stormStartTick = Math.trunc(Number(stormStartParam));
  }

  const pickupsParam = params.get('pickups');
  if (pickupsParam === '0' || pickupsParam === 'false') {
    config.enablePickups = false;
  }

  const botsParam = params.get('bots');
  if (botsParam) {
    const list = botsParam
      .split(',')
      .map((s) => s.trim())
      .filter(Boolean);
    if (list.length > 0) {
      config.entrants = list;
    }
  }

  return config;
}

/**
 * Alias for decodeMatchConfig tailored for URL hash fragments (#seed=...&map=...&bots=...).
 * @param {string} hashOrUrl
 */
export function decodeReplayHash(hashOrUrl) {
  return decodeMatchConfig(hashOrUrl);
}
