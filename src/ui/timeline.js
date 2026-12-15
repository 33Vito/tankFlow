/**
 * Deterministic match playback session with instant frame cache & timeline scrubbing.
 * Strictly separates simulation execution from rendering: consumers only read
 * immutable tick snapshots, MindRay overlays, and event logs.
 * Supports all Round 2 Overdrive modes, mutators, Boss Raid selection, and Classic Parity.
 */

import { createSimulation } from '../core/engine.js';
import { getGameMode } from '../core/modes.js';
import { computeMutatorModifiers, resolveActiveMutators } from '../core/mutators.js';
import { BUILTIN_STRATEGY_IDS } from '../strategies/index.js';

/**
 * @typedef {object} RecordedFrame
 * @property {number} tick
 * @property {ReturnType<ReturnType<typeof createSimulation>['getSnapshot']>} snapshot
 * @property {Record<string, import('../core/constants.js').MindRayOverlay>} overlays
 * @property {readonly any[]} events - Events emitted on this exact tick
 * @property {string} stateHash
 */

/**
 * Create a replayable, scrubbable match session backed by the pure simulation core.
 * @param {{
 *   seed?: string | number,
 *   mapId?: string,
 *   gameMode?: string,
 *   mutators?: readonly string[] | string,
 *   bossStrategy?: string | null,
 *   parityMode?: boolean,
 *   chaosRoll?: boolean,
 *   entrants?: readonly string[],
 *   fogRadius?: number,
 *   maxTicks?: number,
 *   stormStartTick?: number,
 *   spawnRotation?: number,
 *   enablePickups?: boolean,
 * }} rawConfig
 */
export function createMatchSession(rawConfig = {}) {
  const entrants =
    Array.isArray(rawConfig.entrants) && rawConfig.entrants.length > 0
      ? Array.from(rawConfig.entrants)
      : Array.from(BUILTIN_STRATEGY_IDS);

  const seed = String(rawConfig.seed ?? 'overdrive-42');
  const modeHandler = getGameMode(rawConfig.gameMode);
  const resolvedMutators = resolveActiveMutators(seed, rawConfig.mutators, {
    parityMode: rawConfig.parityMode,
    chaosRoll: rawConfig.chaosRoll,
  });
  const mutMods = computeMutatorModifiers(resolvedMutators);

  const config = {
    seed,
    mapId: rawConfig.mapId || 'open-yard',
    gameMode: modeHandler.meta.id,
    mutators: resolvedMutators.length > 0 ? resolvedMutators : undefined,
    bossStrategy: rawConfig.bossStrategy || undefined,
    parityMode: rawConfig.parityMode === true ? true : undefined,
    entrants,
    fogRadius: rawConfig.fogRadius,
    maxTicks: rawConfig.maxTicks,
    stormStartTick: rawConfig.stormStartTick,
    spawnRotation: rawConfig.spawnRotation ?? 0,
    enablePickups: rawConfig.enablePickups !== false,
    collectDebug: true,
  };

  const sim = createSimulation(config);
  const initialRes = sim.getResult();
  const resolvedMaxTicks = initialRes.maxTicks;
  const resolvedStormStartTick =
    rawConfig.stormStartTick !== undefined
      ? Math.max(0, Math.trunc(rawConfig.stormStartTick))
      : modeHandler.getDefaultStormStartTick(resolvedMaxTicks, mutMods.parityClassic);

  /** @type {RecordedFrame[]} */
  const frames = [];
  /** @type {any[]} */
  const allEvents = [];
  /** @type {number[]} */
  const eventCountAtTick = [];

  const initialEvents = sim.getEventLog();
  for (let i = 0; i < initialEvents.length; i++) {
    allEvents.push(initialEvents[i]);
  }
  frames.push({
    tick: 0,
    snapshot: sim.getSnapshot(),
    overlays: {},
    events: initialEvents,
    stateHash: sim.getStateHash(),
  });
  eventCountAtTick.push(allEvents.length);

  let viewTick = 0;

  /**
   * Advance the underlying simulation by 1 tick and cache the resulting immutable frame.
   * @returns {RecordedFrame | null}
   */
  function recordNextSimTick() {
    if (sim.isFinished()) return null;
    const stepRes = sim.step();
    for (let i = 0; i < stepRes.events.length; i++) {
      allEvents.push(stepRes.events[i]);
    }
    const frame = {
      tick: stepRes.tick,
      snapshot: sim.getSnapshot(),
      overlays: stepRes.overlays,
      events: stepRes.events,
      stateHash: stepRes.stateHash,
    };
    frames.push(frame);
    eventCountAtTick.push(allEvents.length);
    return frame;
  }

  /**
   * Advance playback by `count` ticks (replaying cached frames or stepping live sim).
   * @param {number} [count=1]
   * @returns {RecordedFrame[]} newly entered frames
   */
  function stepForward(count = 1) {
    /** @type {RecordedFrame[]} */
    const entered = [];
    const steps = Math.max(1, Math.trunc(count));
    for (let i = 0; i < steps; i++) {
      if (viewTick < frames.length - 1) {
        viewTick += 1;
        entered.push(frames[viewTick]);
      } else if (!sim.isFinished()) {
        const next = recordNextSimTick();
        if (next) {
          viewTick = frames.length - 1;
          entered.push(next);
        }
      } else {
        break;
      }
    }
    return entered;
  }

  /**
   * Step backward by `count` ticks using the cached frame buffer.
   * @param {number} [count=1]
   * @returns {RecordedFrame}
   */
  function stepBackward(count = 1) {
    viewTick = Math.max(0, viewTick - Math.max(1, Math.trunc(count)));
    return frames[viewTick];
  }

  /**
   * Seek immediately to any tick (backward = O(1) cache lookup; forward = steps sim cleanly).
   * @param {number} targetTick
   * @returns {RecordedFrame}
   */
  function seekToTick(targetTick) {
    const clamped = Math.max(0, Math.min(resolvedMaxTicks, Math.trunc(targetTick)));
    while (frames.length - 1 < clamped && !sim.isFinished()) {
      recordNextSimTick();
    }
    viewTick = Math.min(clamped, frames.length - 1);
    return frames[viewTick];
  }

  /**
   * Pre-simulate the remainder of the match into the timeline cache (optional fast-finish).
   */
  function simulateToEnd() {
    while (!sim.isFinished()) {
      recordNextSimTick();
    }
    return frames[frames.length - 1];
  }

  /**
   * Return all simulation events with tick <= targetTick.
   * @param {number} [tick=viewTick]
   */
  function getEventsUpTo(tick = viewTick) {
    const idx = Math.max(0, Math.min(eventCountAtTick.length - 1, Math.trunc(tick)));
    return allEvents.slice(0, eventCountAtTick[idx]);
  }

  /**
   * Return the canonical Replay MatchConfig (usable with encodeReplayHash / buildReplayUrl).
   */
  function getReplayConfig() {
    return sim.getResult().config;
  }

  return {
    config,
    stepForward,
    stepBackward,
    seekToTick,
    simulateToEnd,
    getCurrentFrame: () => frames[viewTick],
    getFrame: (t) => frames[Math.max(0, Math.min(frames.length - 1, t))],
    getViewTick: () => viewTick,
    getMaxRecordedTick: () => frames.length - 1,
    getMaxTicks: () => resolvedMaxTicks,
    getStormStartTick: () => resolvedStormStartTick,
    isMatchFinished: () => sim.isFinished(),
    isAtEnd: () => sim.isFinished() && viewTick >= frames.length - 1,
    getEventsUpTo,
    getAllRecordedEvents: () => allEvents,
    getResult: () => sim.getResult(),
    getReplayConfig,
  };
}
