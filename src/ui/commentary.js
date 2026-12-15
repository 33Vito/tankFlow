/**
 * Deterministic auto-commentary narrator driven strictly by the simulation's eventLog.
 * Generates broadcast play-by-play entries (First Blood, Upsets, Wall Breaks, Storm KOs,
 * Pickups, Kill Streaks, Victory) and Timeline Highlight Pins.
 */

import { TICK_RATE } from '../core/constants.js';
import { getMapPreset } from '../core/maps.js';

/**
 * @typedef {'kickoff' | 'first_blood' | 'upset' | 'kill' | 'breach' | 'storm' | 'storm_ko' | 'pickup' | 'victory'} CommentaryKind
 */

/**
 * @typedef {object} CommentaryItem
 * @property {number} id
 * @property {number} tick
 * @property {string} timeLabel
 * @property {CommentaryKind} kind
 * @property {string} badge
 * @property {string} text
 * @property {string} accentColor
 * @property {number} priority - 1 (minor) to 4 (major highlight)
 */

/**
 * Format tick as mm:ss.t or ss.ts (e.g. "04.8s").
 * @param {number} tick
 * @returns {string}
 */
export function formatTickTime(tick) {
  const sec = tick / TICK_RATE;
  return `${sec.toFixed(1)}s`;
}

/**
 * Compute deterministic play-by-play commentary from a simulation's event log.
 * Pure function — calling it for any prefix of events produces identical output,
 * making timeline scrubbing backward/forward 100% consistent.
 *
 * @param {readonly any[]} eventLog
 * @param {readonly { id: string, strategyId?: string, name: string, color: string }[]} tankRoster
 * @param {{ eloByStrategy?: Record<string, number>, mapName?: string, radarRange?: number }} [context]
 * @returns {CommentaryItem[]}
 */
export function buildCommentaryLog(eventLog, tankRoster, context = {}) {
  /** @type {Map<string, { id: string, strategyId: string, name: string, color: string }>} */
  const metaById = new Map();
  for (const t of tankRoster) {
    metaById.set(t.id, {
      id: t.id,
      strategyId: t.strategyId || t.id,
      name: t.name || t.id,
      color: t.color || '#38bdf8',
    });
  }

  const eloMap = context.eloByStrategy || {};

  /** @type {Map<string, number>} */
  const hpTrack = new Map();
  /** @type {Map<string, number>} */
  const killTrack = new Map();
  /** @type {Map<string, number>} */
  const lastBreachTick = new Map();
  for (const t of tankRoster) {
    hpTrack.set(t.id, 100);
    killTrack.set(t.id, 0);
  }

  /** @type {CommentaryItem[]} */
  const items = [];
  let nextId = 1;
  let firstBloodClaimed = false;

  const getName = (id) => (id ? metaById.get(id)?.name || id : 'Unknown');
  const getColor = (id) => (id ? metaById.get(id)?.color || '#38bdf8' : '#94a3b8');
  const getStrat = (id) => (id ? metaById.get(id)?.strategyId || id : '');

  /**
   * Find the highest kill count among all tanks prior to current kill.
   */
  const getMaxKills = () => {
    let m = 0;
    for (const k of killTrack.values()) {
      if (k > m) m = k;
    }
    return m;
  };

  for (let i = 0; i < eventLog.length; i++) {
    const ev = eventLog[i];
    const timeLabel = formatTickTime(ev.tick);

    if (ev.type === 'match_start') {
      const preset = getMapPreset(ev.mapId);
      const mapLabel = context.mapName || preset.name;
      const fogNote =
        context.radarRange !== undefined && Number.isFinite(context.radarRange)
          ? ` Fog-of-war active (${Math.round(context.radarRange)}px radar).`
          : '';
      items.push({
        id: nextId++,
        tick: ev.tick,
        timeLabel,
        kind: 'kickoff',
        badge: 'LIVE',
        text: `${tankRoster.length} brains deploy on ${mapLabel} [seed: ${ev.seed}].${fogNote}`,
        accentColor: '#38bdf8',
        priority: 2,
      });
    } else if (ev.type === 'hit') {
      if (ev.targetId) {
        hpTrack.set(ev.targetId, ev.remainingHp);
      }
    } else if (ev.type === 'pickup_collected') {
      const name = getName(ev.tankId);
      const color = getColor(ev.tankId);
      const prevHp = hpTrack.get(ev.tankId) ?? 100;
      if (ev.kind === 'heal') {
        hpTrack.set(ev.tankId, Math.min(100, prevHp + 30));
        if (prevHp <= 65) {
          items.push({
            id: nextId++,
            tick: ev.tick,
            timeLabel,
            kind: 'pickup',
            badge: 'MEDKIT',
            text: `${name} snatches a clutch Medkit at ${Math.round(prevHp)} HP!`,
            accentColor: '#10b981',
            priority: 1,
          });
        }
      } else {
        items.push({
          id: nextId++,
          tick: ev.tick,
          timeLabel,
          kind: 'pickup',
          badge: 'OVERCHARGE',
          text: `${name} grabs OVERCHARGE — boosted 35-dmg shells & rapid reload!`,
          accentColor: '#fbbf24',
          priority: 2,
        });
      }
      void color;
    } else if (ev.type === 'wall_broken') {
      const tankId = ev.byTankId;
      const prev = lastBreachTick.get(tankId) ?? -999;
      // Throttle noisy back-to-back rubble events while keeping every tactical breach visible
      if (ev.tick - prev >= 54) {
        lastBreachTick.set(tankId, ev.tick);
        const name = getName(tankId);
        const strat = getStrat(tankId);
        const flavor =
          strat === 'a-star'
            ? `${name} carves a calculated A* breach through brick (${ev.col},${ev.row})!`
            : strat === 'greedy-blitz'
              ? `${name} refuses to detour — blasts straight through brick (${ev.col},${ev.row})!`
              : `${name} shatters brick cover at (${ev.col},${ev.row}), opening a new firing lane.`;
        items.push({
          id: nextId++,
          tick: ev.tick,
          timeLabel,
          kind: 'breach',
          badge: 'BREACH',
          text: flavor,
          accentColor: '#fb923c',
          priority: 1,
        });
      }
    } else if (ev.type === 'storm_shrink_start') {
      items.push({
        id: nextId++,
        tick: ev.tick,
        timeLabel,
        kind: 'storm',
        badge: 'STORM',
        text: `Neon Storm closing in! Outer sectors turn lethal — all brains converge on center.`,
        accentColor: '#f43f5e',
        priority: 3,
      });
    } else if (ev.type === 'kill') {
      const killerName = getName(ev.killerId);
      const victimName = getName(ev.victimId);
      const killerColor = getColor(ev.killerId);
      const killerHp = hpTrack.get(ev.killerId) ?? 100;
      const killerKillsBefore = killTrack.get(ev.killerId) ?? 0;
      const victimKills = killTrack.get(ev.victimId) ?? 0;
      const topKillsBefore = getMaxKills();

      if (ev.killerId) {
        killTrack.set(ev.killerId, killerKillsBefore + 1);
      }
      const killerKillsNow = killerKillsBefore + 1;

      const killerElo = eloMap[getStrat(ev.killerId)];
      const victimElo = eloMap[getStrat(ev.victimId)];
      const eloUpset =
        typeof killerElo === 'number' && typeof victimElo === 'number' && killerElo + 18 < victimElo;
      const clutchUpset = killerHp <= 30;
      const leaderUpset = victimKills >= 2 && victimKills >= topKillsBefore && killerKillsBefore === 0;
      const isUpset = eloUpset || clutchUpset || leaderUpset;

      if (!firstBloodClaimed) {
        firstBloodClaimed = true;
        const speedQuip = ev.tick < 240 ? ` in just ${timeLabel}` : ` at ${timeLabel}`;
        items.push({
          id: nextId++,
          tick: ev.tick,
          timeLabel,
          kind: 'first_blood',
          badge: 'FIRST BLOOD',
          text: `${killerName} deletes ${victimName}${speedQuip}! (${ev.aliveRemaining} left)`,
          accentColor: '#fbbf24',
          priority: 4,
        });
      } else if (isUpset) {
        const reason = eloUpset
          ? `underdog beats higher-Elo ${victimName}`
          : clutchUpset
            ? `clutches on ${Math.max(1, Math.round(killerHp))} HP against ${victimName}`
            : `shuts down kill-leader ${victimName} (${victimKills} KOs)`;
        items.push({
          id: nextId++,
          tick: ev.tick,
          timeLabel,
          kind: 'upset',
          badge: 'UPSET',
          text: `UPSET! ${killerName} ${reason}! (${ev.aliveRemaining} remaining)`,
          accentColor: '#ec4899',
          priority: 4,
        });
      } else {
        const streakTag =
          killerKillsNow >= 3
            ? ` — RAMPAGE (${killerKillsNow} KOs)!`
            : killerKillsNow === 2
              ? ` — DOUBLE KILL!`
              : `!`;
        items.push({
          id: nextId++,
          tick: ev.tick,
          timeLabel,
          kind: 'kill',
          badge: killerKillsNow >= 2 ? `${killerKillsNow}x KO` : 'ELIMINATED',
          text: `${killerName} knocks out ${victimName}${streakTag} (${ev.aliveRemaining} left)`,
          accentColor: killerColor,
          priority: 3,
        });
      }
    } else if (ev.type === 'elimination' && ev.cause === 'storm') {
      const victimName = getName(ev.tankId);
      hpTrack.set(ev.tankId, 0);
      items.push({
        id: nextId++,
        tick: ev.tick,
        timeLabel,
        kind: 'storm_ko',
        badge: 'STORM KO',
        text: `${victimName} consumed by the collapsing Neon Storm (#${ev.placement} place)!`,
        accentColor: '#e11d48',
        priority: 3,
      });
    } else if (ev.type === 'match_end') {
      const winnerName = ev.winnerId ? getName(ev.winnerId) : null;
      const winnerColor = ev.winnerId ? getColor(ev.winnerId) : '#38bdf8';
      const winnerHp = ev.winnerId ? Math.round(hpTrack.get(ev.winnerId) ?? 0) : 0;
      const winnerKills = ev.winnerId ? killTrack.get(ev.winnerId) ?? 0 : 0;

      let text = '';
      let badge = 'VICTORY';
      if (ev.reason === 'last_standing' && winnerName) {
        const clutchNote = winnerHp > 0 && winnerHp <= 25 ? ` on a razor-thin ${winnerHp} HP!` : ` with ${winnerKills} KO${winnerKills === 1 ? '' : 's'}!`;
        if (winnerHp > 0 && winnerHp <= 25) badge = 'CLUTCH WIN';
        text = `${winnerName} claims the Mindfield at ${timeLabel}${clutchNote}`;
      } else if (ev.reason === 'mutual_elimination') {
        badge = 'MUTUAL KO';
        text = winnerName
          ? `Mutual destruction at ${timeLabel}! ${winnerName} takes the tiebreak crown.`
          : `Mutual elimination at ${timeLabel}!`;
      } else {
        badge = 'TIME LIMIT';
        text = winnerName
          ? `Clock expires at ${timeLabel} — ${winnerName} wins on HP/tiebreak (${winnerHp} HP, ${winnerKills} KOs).`
          : `Clock expires at ${timeLabel}.`;
      }

      items.push({
        id: nextId++,
        tick: ev.tick,
        timeLabel,
        kind: 'victory',
        badge,
        text,
        accentColor: winnerColor,
        priority: 4,
      });
    }
  }

  return items;
}

/**
 * Extract major timeline highlight pins for rendering on the timeline scrubber.
 * @param {readonly CommentaryItem[]} commentary
 */
export function extractHighlightPins(commentary) {
  return commentary
    .filter(
      (c) =>
        c.kind === 'first_blood' ||
        c.kind === 'upset' ||
        c.kind === 'kill' ||
        c.kind === 'storm' ||
        c.kind === 'storm_ko' ||
        c.kind === 'victory'
    )
    .map((c) => ({
      tick: c.tick,
      kind: c.kind,
      badge: c.badge,
      text: c.text,
      color: c.accentColor,
      timeLabel: c.timeLabel,
    }));
}
