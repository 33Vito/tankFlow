/**
 * Action clamping, angle utilities, and fault-isolated strategy execution.
 * Any strategy that throws or returns invalid/malicious data degrades safely to idle.
 */

import { ARENA_HEIGHT, ARENA_WIDTH } from './constants.js';

const TWO_PI = Math.PI * 2;

/**
 * Clamp a numeric value to [min, max].
 * @param {number} value
 * @param {number} min
 * @param {number} max
 * @returns {number}
 */
export function clamp(value, min, max) {
  if (!Number.isFinite(value)) return 0;
  if (value < min) return min;
  if (value > max) return max;
  return value;
}

/**
 * Wrap angle in radians to (-PI, PI].
 * @param {number} angle
 * @returns {number}
 */
export function normalizeAngle(angle) {
  if (!Number.isFinite(angle)) return 0;
  let a = angle % TWO_PI;
  if (a <= -Math.PI) a += TWO_PI;
  if (a > Math.PI) a -= TWO_PI;
  return a;
}

/**
 * Shortest signed angular difference (to - from) in (-PI, PI].
 * @param {number} from
 * @param {number} to
 * @returns {number}
 */
export function angleDiff(from, to) {
  return normalizeAngle(to - from);
}

/**
 * Create a clean idle TankAction.
 * @returns {import('./constants.js').TankAction}
 */
export function createIdleAction() {
  return {
    throttle: 0,
    turn: 0,
    turretTurn: 0,
    aimAngle: null,
    fire: false,
    useSpecial: false,
    targetPoint: null,
    debug: undefined,
  };
}

/**
 * Sanitize and clamp any raw return value from a strategy into a safe TankAction.
 * Non-objects or malformed fields safely degrade to zero/idle values.
 * @param {unknown} raw
 * @param {boolean} [collectDebug=false]
 * @param {{ width?: number, height?: number }} [arenaBounds]
 * @returns {import('./constants.js').TankAction}
 */
export function sanitizeAction(raw, collectDebug = false, arenaBounds = undefined) {
  if (raw === null || typeof raw !== 'object' || Array.isArray(raw)) {
    return createIdleAction();
  }
  const obj = /** @type {Record<string, unknown>} */ (raw);

  const throttle =
    typeof obj.throttle === 'number' && Number.isFinite(obj.throttle)
      ? clamp(obj.throttle, -1, 1)
      : 0;

  const turn =
    typeof obj.turn === 'number' && Number.isFinite(obj.turn)
      ? clamp(obj.turn, -1, 1)
      : 0;

  const turretTurn =
    typeof obj.turretTurn === 'number' && Number.isFinite(obj.turretTurn)
      ? clamp(obj.turretTurn, -1, 1)
      : 0;

  const aimAngle =
    typeof obj.aimAngle === 'number' && Number.isFinite(obj.aimAngle)
      ? normalizeAngle(obj.aimAngle)
      : null;

  const fire = obj.fire === true;
  const useSpecial = obj.useSpecial === true;

  /** @type {import('./constants.js').Vec2 | null} */
  let targetPoint = null;
  if (
    obj.targetPoint !== null &&
    obj.targetPoint !== undefined &&
    typeof obj.targetPoint === 'object' &&
    !Array.isArray(obj.targetPoint)
  ) {
    const pt = /** @type {Record<string, unknown>} */ (obj.targetPoint);
    if (
      typeof pt.x === 'number' &&
      Number.isFinite(pt.x) &&
      typeof pt.y === 'number' &&
      Number.isFinite(pt.y)
    ) {
      const maxW = arenaBounds?.width ?? ARENA_WIDTH;
      const maxH = arenaBounds?.height ?? ARENA_HEIGHT;
      targetPoint = {
        x: clamp(pt.x, 0, maxW),
        y: clamp(pt.y, 0, maxH),
      };
    }
  }

  /** @type {import('./constants.js').MindRayOverlay | undefined} */
  let debug;
  if (collectDebug && obj.debug && typeof obj.debug === 'object' && !Array.isArray(obj.debug)) {
    debug = /** @type {import('./constants.js').MindRayOverlay} */ (obj.debug);
  }

  return {
    throttle,
    turn,
    turretTurn,
    aimAngle,
    fire,
    useSpecial,
    targetPoint,
    debug,
  };
}

/**
 * Invoke strategy.init safely. Never throws.
 * @param {import('./constants.js').TankStrategy} strategy
 * @param {{ tankId: string, arenaCols: number, arenaRows: number, tileSize: number }} config
 * @returns {{ ok: boolean, error?: unknown }}
 */
export function safeInitStrategy(strategy, config) {
  if (!strategy || typeof strategy.init !== 'function') {
    return { ok: true };
  }
  try {
    strategy.init(config);
    return { ok: true };
  } catch (error) {
    return { ok: false, error };
  }
}

/**
 * Invoke strategy.decide safely with fault isolation and clamping. Never throws.
 * @param {import('./constants.js').TankStrategy} strategy
 * @param {Readonly<import('./constants.js').TankObservation>} obs
 * @param {import('./constants.js').DeterministicRng} rng
 * @returns {{ action: import('./constants.js').TankAction, faulted: boolean }}
 */
export function safeDecide(strategy, obs, rng) {
  if (!strategy || typeof strategy.decide !== 'function') {
    return { action: createIdleAction(), faulted: true };
  }
  try {
    const raw = strategy.decide(obs, rng);
    const isValidObj = raw !== null && typeof raw === 'object' && !Array.isArray(raw);
    return {
      action: sanitizeAction(raw, obs.collectDebug, obs.arena),
      faulted: !isValidObj,
    };
  } catch {
    return { action: createIdleAction(), faulted: true };
  }
}
