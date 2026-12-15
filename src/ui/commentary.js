/**
 * Deterministic auto-commentary narrator driven strictly by the simulation's eventLog.
 * Generates Overdrive broadcast play-by-play entries (Skill Kills, Bank Shots, Blind Snipes,
 * Deflects, Nitro Smashes, Boss Phase 2 Enrage, Core Captures, Hill Shifts, World Surges,
 * Power-Ups, Upsets, and Victory) and Timeline Highlight Pins.
 */

import { TICK_RATE } from '../core/constants.js';
import { getMapPreset } from '../core/maps.js';
import {
  BOSS_NOVA_BOLTS,
  CTF_CAPTURES_TO_WIN,
  KOTH_TARGET_SCORE,
  getGameMode,
} from '../core/modes.js';
import { MUTATOR_REGISTRY } from '../core/mutators.js';

/**
 * @typedef {'kickoff' | 'first_blood' | 'upset' | 'kill' | 'breach' | 'storm' | 'storm_ko' | 'pickup' | 'mode' | 'boss' | 'surge' | 'victory'} CommentaryKind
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
 * Format tick as ss.ts (e.g. "04.8s").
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
 * @param {readonly { id: string, strategyId?: string, name: string, color: string, maxHp?: number, isBoss?: boolean }[]} tankRoster
 * @param {{ eloByStrategy?: Record<string, number>, mapName?: string, radarRange?: number, gameMode?: string }} [context]
 * @returns {CommentaryItem[]}
 */
export function buildCommentaryLog(eventLog, tankRoster, context = {}) {
  /** @type {Map<string, { id: string, strategyId: string, name: string, color: string, maxHp: number, isBoss: boolean }>} */
  const metaById = new Map();
  for (const t of tankRoster) {
    metaById.set(t.id, {
      id: t.id,
      strategyId: t.strategyId || t.id,
      name: t.name || t.id,
      color: t.color || '#00F5FF',
      maxHp: t.maxHp || 100,
      isBoss: Boolean(t.isBoss),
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
    hpTrack.set(t.id, t.maxHp || 100);
    killTrack.set(t.id, 0);
  }

  /** @type {CommentaryItem[]} */
  const items = [];
  let nextId = 1;
  let firstBloodClaimed = false;

  const getName = (id) => (id ? metaById.get(id)?.name || id : 'Unknown');
  const getColor = (id) => (id ? metaById.get(id)?.color || '#00F5FF' : '#94a3b8');
  const getStrat = (id) => (id ? metaById.get(id)?.strategyId || id : '');
  const getMaxHp = (id) => (id ? metaById.get(id)?.maxHp || 100 : 100);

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
      const modeMeta = getGameMode(ev.gameMode || context.gameMode).meta;
      const mutLabels = Array.isArray(ev.activeMutators) && ev.activeMutators.length > 0
        ? ` • Mutators: ${ev.activeMutators.map((m) => MUTATOR_REGISTRY[m]?.shortLabel || m).join(', ')}`
        : '';
      const bossEnt = Array.isArray(ev.entrants) ? ev.entrants.find((e) => e.isBoss) : null;
      const bossNote = bossEnt ? ` APEX BOSS: ${bossEnt.name}!` : '';
      const fogNote =
        context.radarRange !== undefined && Number.isFinite(context.radarRange)
          ? ` Radar ${Math.round(context.radarRange)}px.`
          : '';
      items.push({
        id: nextId++,
        tick: ev.tick,
        timeLabel,
        kind: 'kickoff',
        badge: modeMeta.shortLabel,
        text: `${modeMeta.name} kicks off on ${mapLabel} [${ev.seed}].${bossNote}${mutLabels}${fogNote}`,
        accentColor: '#00F5FF',
        priority: 2,
      });
    } else if (ev.type === 'hit') {
      if (ev.targetId) {
        hpTrack.set(ev.targetId, ev.remainingHp);
      }
    } else if (ev.type === 'pickup_collected') {
      const name = getName(ev.tankId);
      const prevHp = hpTrack.get(ev.tankId) ?? 100;
      const maxHp = getMaxHp(ev.tankId);
      if (ev.kind === 'heal') {
        hpTrack.set(ev.tankId, Math.min(maxHp, prevHp + 35));
        if (prevHp <= maxHp * 0.7) {
          items.push({
            id: nextId++,
            tick: ev.tick,
            timeLabel,
            kind: 'pickup',
            badge: 'REPAIR',
            text: `${name} grabs Nano-Repair at ${Math.round(prevHp)} HP!`,
            accentColor: '#10b981',
            priority: 1,
          });
        }
      } else if (ev.kind === 'overcharge') {
        items.push({
          id: nextId++,
          tick: ev.tick,
          timeLabel,
          kind: 'pickup',
          badge: 'OVERDRIVE',
          text: `${name} activates OVERDRIVE (+35% dmg & 1.6× ammo regen)!`,
          accentColor: '#FFD700',
          priority: 2,
        });
      } else if (ev.kind === 'shield') {
        items.push({
          id: nextId++,
          tick: ev.tick,
          timeLabel,
          kind: 'pickup',
          badge: 'AEGIS',
          text: `${name} deploys a +40 HP Aegis Overshield dome!`,
          accentColor: '#00E5FF',
          priority: 2,
        });
      } else if (ev.kind === 'haste') {
        items.push({
          id: nextId++,
          tick: ev.tick,
          timeLabel,
          kind: 'pickup',
          badge: 'HASTE',
          text: `${name} surges with Turbo Core (+35% speed & 50% special cooldown cut)!`,
          accentColor: '#39FF14',
          priority: 2,
        });
      } else if (ev.kind === 'mega-ammo') {
        items.push({
          id: nextId++,
          tick: ev.tick,
          timeLabel,
          kind: 'pickup',
          badge: 'APEX STAR',
          text: `${name} claims an APEX STAR — full clip, Special reset & +50% shockwave shot!`,
          accentColor: '#FF00E5',
          priority: 3,
        });
      }
    } else if (ev.type === 'wall_broken') {
      const tankId = ev.byTankId;
      if (tankId === 'meteor') continue;
      const prev = lastBreachTick.get(tankId) ?? -999;
      if (ev.tick - prev >= 60) {
        lastBreachTick.set(tankId, ev.tick);
        const name = getName(tankId);
        const strat = getStrat(tankId);
        const flavor =
          strat === 'a-star'
            ? `${name} carves a calculated A* breach through brick (${ev.col},${ev.row})!`
            : strat === 'greedy-blitz'
              ? `${name} bulldozes straight through brick cover at (${ev.col},${ev.row})!`
              : `${name} shatters brick cover at (${ev.col},${ev.row}), opening a new firing lane.`;
        items.push({
          id: nextId++,
          tick: ev.tick,
          timeLabel,
          kind: 'breach',
          badge: 'BREACH',
          text: flavor,
          accentColor: '#FF6A00',
          priority: 1,
        });
      }
    } else if (ev.type === 'boss_enrage') {
      const bossName = getName(ev.bossId);
      items.push({
        id: nextId++,
        tick: ev.tick,
        timeLabel,
        kind: 'boss',
        badge: 'ENRAGE P2',
        text: `${bossName} drops below 50% HP — PHASE 2 ENRAGE! ${BOSS_NOVA_BOLTS}-bolt Radial Bullet-Hell Nova unlocked!`,
        accentColor: '#FF1744',
        priority: 4,
      });
    } else if (ev.type === 'core_taken') {
      const name = getName(ev.tankId);
      const col = ev.teamId === 'cyan' ? '#00F5FF' : '#FF1744';
      items.push({
        id: nextId++,
        tick: ev.tick,
        timeLabel,
        kind: 'mode',
        badge: 'CORE STEAL',
        text: `${name} steals the ${String(ev.coreTeam).toUpperCase()} Energy Core!`,
        accentColor: col,
        priority: 3,
      });
    } else if (ev.type === 'core_captured') {
      const name = getName(ev.tankId);
      const col = ev.teamId === 'cyan' ? '#00F5FF' : '#FF1744';
      const sc = ev.teamScores || { cyan: 0, crimson: 0 };
      items.push({
        id: nextId++,
        tick: ev.tick,
        timeLabel,
        kind: 'mode',
        badge: 'CAPTURE!',
        text: `${name} captures for ${String(ev.teamId).toUpperCase()}! Score: CYAN ${sc.cyan} — ${sc.crimson} CRIMSON.`,
        accentColor: col,
        priority: 4,
      });
    } else if (ev.type === 'core_dropped') {
      const name = getName(ev.tankId);
      items.push({
        id: nextId++,
        tick: ev.tick,
        timeLabel,
        kind: 'mode',
        badge: 'DROPPED',
        text: `${name} eliminated — ${String(ev.coreTeam).toUpperCase()} Core dropped in the field!`,
        accentColor: '#FFD700',
        priority: 2,
      });
    } else if (ev.type === 'hill_shifted') {
      items.push({
        id: nextId++,
        tick: ev.tick,
        timeLabel,
        kind: 'mode',
        badge: 'HILL SHIFT',
        text: `King of the Hill zone jumps to Anchor #${(ev.hillIndex ?? 0) + 1} — all fighters rotate!`,
        accentColor: '#00F5FF',
        priority: 3,
      });
    } else if (ev.type === 'supply_drop_landed') {
      items.push({
        id: nextId++,
        tick: ev.tick,
        timeLabel,
        kind: 'mode',
        badge: 'SUPPLY DROP',
        text: `Battle Royale Supply Crate touches down with Aegis Shield + Apex Star!`,
        accentColor: '#FFD700',
        priority: 2,
      });
    } else if (ev.type === 'world_surge') {
      items.push({
        id: nextId++,
        tick: ev.tick,
        timeLabel,
        kind: 'surge',
        badge: 'SURGE',
        text: `WORLD SURGE triggered: ${ev.label || ev.surgeKind}!`,
        accentColor: '#FF6A00',
        priority: 4,
      });
    } else if (ev.type === 'storm_shrink_start') {
      items.push({
        id: nextId++,
        tick: ev.tick,
        timeLabel,
        kind: 'storm',
        badge: 'STORM',
        text: `Neon Storm closing in! Outer sectors turn lethal — all brains converge.`,
        accentColor: '#FF1744',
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
      const clutchUpset = killerHp <= 25;
      const leaderUpset = victimKills >= 2 && victimKills >= topKillsBefore && killerKillsBefore === 0;
      const isUpset = eloUpset || clutchUpset || leaderUpset;

      const skillFlavor = ev.blindSnipe
        ? ' with a BLIND WALL-PIERCE RAIL SNIPE'
        : (ev.bounces || 0) >= 1
          ? ` with a ${ev.bounces}-BOUNCE PRISM BANK SHOT`
          : ev.deflected
            ? ' with a HIJACKED REPULSOR DEFLECT'
            : ev.weapon === 'nitro-ram'
              ? ' via NITRO SIEGE-RAM SMASH'
              : ev.weapon === 'mine'
                ? ' via PROXIMITY MINE TRAP'
                : ev.weapon === 'mortar'
                  ? ' with an OVER-WALL SIEGE MORTAR'
                  : '';

      if (!firstBloodClaimed) {
        firstBloodClaimed = true;
        items.push({
          id: nextId++,
          tick: ev.tick,
          timeLabel,
          kind: 'first_blood',
          badge: 'FIRST BLOOD',
          text: `${killerName} deletes ${victimName}${skillFlavor} at ${timeLabel}! (${ev.aliveRemaining} left)`,
          accentColor: '#FFD700',
          priority: 4,
        });
      } else if (isUpset) {
        const reason = eloUpset
          ? `underdog beats higher-Elo ${victimName}`
          : clutchUpset
            ? `clutches on ${Math.max(1, Math.round(killerHp))} HP vs ${victimName}`
            : `shuts down kill-leader ${victimName} (${victimKills} KOs)`;
        items.push({
          id: nextId++,
          tick: ev.tick,
          timeLabel,
          kind: 'upset',
          badge: 'UPSET',
          text: `UPSET! ${killerName} ${reason}${skillFlavor}!`,
          accentColor: '#FF0099',
          priority: 4,
        });
      } else {
        const streakTag =
          killerKillsNow >= 3
            ? ` — RAMPAGE (${killerKillsNow} KOs)!`
            : killerKillsNow === 2
              ? ` — DOUBLE KILL!`
              : `!`;
        const badge = ev.blindSnipe
          ? 'BLIND SNIPE'
          : (ev.bounces || 0) >= 1
            ? `BANK ×${ev.bounces}`
            : ev.deflected
              ? 'DEFLECT KO'
              : ev.weapon === 'nitro-ram'
                ? 'RAM KO'
                : killerKillsNow >= 2
                  ? `${killerKillsNow}× KO`
                  : 'ELIMINATED';
        items.push({
          id: nextId++,
          tick: ev.tick,
          timeLabel,
          kind: 'kill',
          badge,
          text: `${killerName} knocks out ${victimName}${skillFlavor}${streakTag}`,
          accentColor: killerColor,
          priority: 3,
        });
      }
    } else if (
      ev.type === 'elimination' &&
      (ev.cause === 'storm' || ev.cause === 'lava' || ev.cause === 'meteor' || ev.cause === 'emp_floor')
    ) {
      const victimName = getName(ev.tankId);
      hpTrack.set(ev.tankId, 0);
      const causeMap = {
        storm: { badge: 'STORM KO', col: '#FF1744', msg: `${victimName} consumed by the collapsing Neon Storm!` },
        lava: { badge: 'LAVA MELT', col: '#FF3D00', msg: `${victimName} melted in the molten plasma moat!` },
        meteor: { badge: 'METEOR KO', col: '#FF3D00', msg: `${victimName} obliterated by an Orbital Meteor strike!` },
        emp_floor: { badge: 'VOLTAIC KO', col: '#00E5FF', msg: `${victimName} fried on the active Voltaic EMP floor!` },
      };
      const info = causeMap[ev.cause];
      items.push({
        id: nextId++,
        tick: ev.tick,
        timeLabel,
        kind: 'storm_ko',
        badge: info.badge,
        text: info.msg,
        accentColor: info.col,
        priority: 3,
      });
    } else if (ev.type === 'match_end') {
      const winnerName = ev.winnerId ? getName(ev.winnerId) : null;
      const winnerColor = ev.winnerId ? getColor(ev.winnerId) : '#00F5FF';
      const winnerHp = ev.winnerId ? Math.round(hpTrack.get(ev.winnerId) ?? 0) : 0;
      const winnerKills = ev.winnerId ? killTrack.get(ev.winnerId) ?? 0 : 0;

      let text = '';
      let badge = 'VICTORY';
      let col = winnerColor;

      if (ev.reason === 'boss_defeated') {
        badge = 'BOSS SLAIN';
        col = '#39FF14';
        text = `RAIDERS WIN at ${timeLabel}! The Apex Boss falls — MVP: ${winnerName || 'Raiders'}.`;
      } else if (ev.reason === 'raiders_wiped' || ev.reason === 'boss_survived') {
        badge = 'BOSS WINS';
        col = '#FF1744';
        text = `${winnerName || 'Apex Boss'} dominates the Raid at ${timeLabel} (${ev.reason === 'raiders_wiped' ? 'all raiders wiped' : 'survived the timer'})!`;
      } else if (ev.reason === 'ctf_capture_limit') {
        badge = 'CTF WIN';
        col = ev.winnerTeam === 'cyan' ? '#00F5FF' : '#FF1744';
        text = `${String(ev.winnerTeam || '').toUpperCase()} TEAM captures ${CTF_CAPTURES_TO_WIN} Energy Cores in ${timeLabel}!`;
      } else if (ev.reason === 'koth_score_limit') {
        badge = 'HILL KING';
        text = `${winnerName} reaches ${KOTH_TARGET_SCORE} Hill Points at ${timeLabel} to claim the Crown!`;
      } else if (ev.reason === 'last_standing' && winnerName) {
        const clutchNote =
          winnerHp > 0 && winnerHp <= 25
            ? ` on a razor-thin ${winnerHp} HP!`
            : ` with ${winnerKills} KO${winnerKills === 1 ? '' : 's'}!`;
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
          ? `Clock expires at ${timeLabel} — ${winnerName} wins on tiebreak (${winnerHp} HP, ${winnerKills} KOs).`
          : `Clock expires at ${timeLabel}.`;
      }

      items.push({
        id: nextId++,
        tick: ev.tick,
        timeLabel,
        kind: 'victory',
        badge,
        text,
        accentColor: col,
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
        c.kind === 'boss' ||
        c.kind === 'surge' ||
        (c.kind === 'mode' && c.priority >= 3) ||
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
