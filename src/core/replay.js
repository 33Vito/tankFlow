/**
 * Compact MatchConfig <-> URL query string / JSON codec.
 * Zero DOM dependencies — uses standard URLSearchParams.
 */

import { DEFAULT_MAX_TICKS, DEFAULT_STORM_START_TICK, SIM_VERSION } from './constants.js';

/**
 * Encode a MatchConfig into a deterministic URL query string (without leading '?').
 * @param {{
 *   seed?: string | number,
 *   mapId?: string,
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

  if (config.fogRadius !== undefined) {
    params.set('fog', Number.isFinite(config.fogRadius) ? String(config.fogRadius) : '0');
  }
  if (config.spawnRotation) {
    params.set('rot', String(config.spawnRotation));
  }
  if (config.maxTicks !== undefined && config.maxTicks !== DEFAULT_MAX_TICKS) {
    params.set('maxTicks', String(config.maxTicks));
  }
  if (config.stormStartTick !== undefined && config.stormStartTick !== DEFAULT_STORM_START_TICK) {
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
 * Decode a URL query string into a MatchConfig object.
 * @param {string} queryString
 */
export function decodeMatchConfig(queryString) {
  const raw = queryString.startsWith('?') ? queryString.slice(1) : queryString;
  const params = new URLSearchParams(raw);

  /** @type {Record<string, any>} */
  const config = {
    version: params.get('v') || SIM_VERSION,
    seed: params.get('seed') || 'mindfield-1',
    mapId: params.get('map') || 'open-yard',
  };

  const fogParam = params.get('fog');
  if (fogParam !== null) {
    const n = Number(fogParam);
    config.fogRadius = n > 0 ? n : Infinity;
  }

  const rotParam = params.get('rot');
  if (rotParam !== null && Number.isFinite(Number(rotParam))) {
    config.spawnRotation = Math.trunc(Number(rotParam));
  }

  const maxTicksParam = params.get('maxTicks');
  if (maxTicksParam !== null && Number(maxTicksParam) > 0) {
    config.maxTicks = Math.trunc(Number(maxTicksParam));
  }

  const stormStartParam = params.get('stormStart');
  if (stormStartParam !== null && Number(stormStartParam) >= 0) {
    config.stormStartTick = Math.trunc(Number(stormStartParam));
  }

  const pickupsParam = params.get('pickups');
  if (pickupsParam === '0' || pickupsParam === 'false') {
    config.enablePickups = false;
  }

  const botsParam = params.get('bots');
  if (botsParam) {
    config.entrants = botsParam
      .split(',')
      .map((s) => s.trim())
      .filter(Boolean);
  }

  return config;
}
