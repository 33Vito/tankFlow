import { lineOfSight } from '../engine/arena';
import { mixSeed, Rng } from '../engine/rng';
import type { ArenaMap, BrainLessons, DamageSource, Frame, MatchResult, Thought } from '../engine/types';
import { WEAPONS } from '../engine/weapons';
import { DMath } from '../engine/dmath';

/** How each weapon kills, for play-by-play ("Oracle LANCES Magnet"). */
const KILL_VERB: Record<DamageSource, string[]> = {
  cannon: ['takes out', 'eliminates'],
  ricochet: ['rails', 'pings a ricochet into'],
  shotgun: ['blasts apart', 'shreds'],
  homing: ['missiles', 'sends a missile into'],
  laser: ['LANCES', 'burns a hole through'],
  mortar: ['shells', 'drops a mortar on'],
  flamer: ['TORCHES', 'incinerates'],
  chaos: ['somehow kills', 'randomly deletes'],
  emp: ['fries', 'short-circuits'],
  zone: ['…', '…'],
  meteor: ['…', '…'],
};

export interface TankMeta {
  name: string;
  algorithm: string;
  color: string;
  lessons: BrainLessons;
}

export type CommentKind = 'intro' | 'kill' | 'lesson' | 'action' | 'mind' | 'zone' | 'end';

export interface Comment {
  tick: number;
  text: string;
  kind: CommentKind;
  /** 1 = colour, 2 = notable, 3 = key moment (gets a timeline marker + highlight replay). */
  importance: 1 | 2 | 3;
  tanks: number[];
}

const secs = (tick: number) => `${Math.floor(tick / 30 / 60)}:${String(Math.floor(tick / 30) % 60).padStart(2, '0')}`;
export const clock = secs;

/**
 * A deterministic, rule-based "caster". It never sees hidden information:
 * it reads the public event log plus each brain's published Thoughts, and
 * turns them into play-by-play AND teaching moments (each brain's lessons).
 */
export function commentate(frames: Frame[], meta: TankMeta[], map: ArenaMap, seed: number, result: MatchResult | null): Comment[] {
  const out: Comment[] = [];
  const rng = new Rng(mixSeed(seed, 'commentator'));
  const say = (tick: number, kind: CommentKind, importance: 1 | 2 | 3, tanks: number[], text: string) => out.push({ tick, kind, importance, tanks, text });
  const name = (id: number | null) => (id === null ? 'the zone' : meta[id]?.name ?? `#${id}`);

  // ---- Intro -------------------------------------------------------------
  const f0 = frames[0];
  const layout = map.layout ? ` A ${map.layout} map.` : '';
  say(0, 'intro', 1, [], `Welcome to the Glass Box Arena. ${meta.length} algorithms, map seed ${seed}.${layout} Every overlay you see is a brain explaining itself.`);
  meta.forEach((m, i) => {
    const spec = f0?.tanks[i]?.spec;
    const ride = spec ? ` Drives the ${spec.name} with the ${WEAPONS[spec.weapon].name.toLowerCase()}.` : '';
    say(0, 'intro', 1, [i], `${m.name} runs ${m.algorithm}: ${m.lessons.style}.${ride}`);
  });
  const boss = f0?.tanks.find((t) => t.boss);
  if (boss) say(0, 'intro', 2, [boss.id], `BOSS RUSH: ${meta[boss.id].name} is the Titan: ${Math.round(boss.spec.maxHp)} HP, hits harder, and everyone else is on one team. Can the swarm coordinate without ever talking?`);
  if (f0?.hill) say(0, 'intro', 1, [], `King of the Hill: hold the centre alone for ${Math.round(f0.hill.goal / 30)} seconds. Nobody told the brains what a hill is; watch which algorithms adapt.`);
  let crateSaid = false;
  let lastHillSay = -999;
  let hillWarned = false;
  const lastBraceSay: number[] = meta.map(() => -999);

  let firstBlood = false;
  const lastState: (string | undefined)[] = meta.map(() => undefined);
  const lastStateSay: number[] = meta.map(() => -999);
  const lastNearMissSay = { tick: -999 };
  const lastStuckSay: number[] = meta.map(() => -999);
  const lowHpSaid: boolean[] = meta.map(() => false);
  const minHp: number[] = meta.map(() => 100);
  const streak = new Map<string, { n: number; last: number }>();
  const thoughtAt = (f: Frame, id: number): Thought | null => f.thoughts[id] ?? null;

  let meteorSaid = false;
  let fogSaid = false;
  for (let fi = 1; fi < frames.length; fi++) {
    const f = frames[fi];
    for (const t of f.tanks) if (t.alive) minHp[t.id] = Math.min(minHp[t.id], t.hp);

    if (fi === 1 && f.fog && !fogSaid) {
      fogSaid = true;
      say(f.tick, 'zone', 2, [], 'FOG OF WAR: each brain only sees rivals within five tiles, or for a moment after they fire. The rest of the time it is chasing ghosts: the last place it saw them.');
    }
    for (const e of f.events) {
      switch (e.type) {
        case 'kill': {
          const killerThought = e.killer !== null ? thoughtAt(frames[fi - 1], e.killer) : null;
          const verb = rng.pick(KILL_VERB[e.weapon ?? 'cannon'] ?? KILL_VERB.cannon);
          if (e.cause === 'meteor') {
            say(e.tick, 'kill', 3, [e.victim], `${name(e.victim)} is FLATTENED by a meteor! The warning circle was up for a second and a half.`);
          } else if (e.cause === 'zone') {
            say(e.tick, 'kill', 3, [e.victim], `${name(e.victim)} is swallowed by the zone. Ignoring the rules of the arena is also a strategy… a losing one.`);
          } else if (!firstBlood) {
            say(e.tick, 'kill', 3, [e.killer!, e.victim], rng.pick([`FIRST BLOOD! ${name(e.killer)} ${verb} ${name(e.victim)}!`, `First blood goes to ${name(e.killer)}: ${name(e.victim)} is out!`]));
          } else {
            say(e.tick, 'kill', 3, [e.killer!, e.victim], rng.pick([`${name(e.killer)} ${verb} ${name(e.victim)}!`, `${name(e.victim)} goes down. Credit: ${name(e.killer)}.`, `And ${name(e.victim)} is done, courtesy of ${name(e.killer)}.`]));
          }
          firstBlood = true;
          if (e.killer !== null && e.weapon === 'mortar') {
            const k = f.tanks[e.killer];
            const v = f.tanks[e.victim];
            if (!lineOfSight(map, k.x, k.y, v.x, v.y)) say(e.tick, 'action', 2, [e.killer], `OVER THE WALL! ${name(e.killer)} never had line of sight: the mortar only needed the range.`);
          }
          if (killerThought?.state === 'BANK') say(e.tick, 'mind', 2, [e.killer!], `A BANK SHOT! ${name(e.killer)} ray-traced the ricochet around the wall. Geometry, not luck.`);
          if (killerThought && e.killer !== null) say(e.tick, 'mind', 2, [e.killer], `Inside ${name(e.killer)}'s head at that moment: "${killerThought.intent}"`);
          const lesson = meta[e.victim]?.lessons.onDeath;
          if (lesson) say(e.tick, 'lesson', 2, [e.victim], `Why ${name(e.victim)} lost: ${lesson}`);
          if (e.killer !== null && meta[e.killer]?.lessons.onKill && rng.chance(0.5)) say(e.tick, 'lesson', 1, [e.killer], meta[e.killer].lessons.onKill!);
          break;
        }
        case 'hit': {
          const key = `${e.shooter}>${e.victim}`;
          const s = streak.get(key);
          const n = s && e.tick - s.last < 120 ? s.n + 1 : 1;
          streak.set(key, { n, last: e.tick });
          if (n === 3 && e.hpLeft > 0) say(e.tick, 'action', 2, [e.shooter, e.victim], `${name(e.shooter)} lands three in a row on ${name(e.victim)}!`);
          if (!lowHpSaid[e.victim] && e.hpLeft > 0 && e.hpLeft <= 20) {
            lowHpSaid[e.victim] = true;
            say(e.tick, 'action', 2, [e.victim], `${name(e.victim)} is hanging by a thread: ${Math.round(e.hpLeft)} HP left.`);
          }
          if (e.armored && e.tick - lastBraceSay[e.victim] > 450) {
            const th = thoughtAt(f, e.victim);
            lastBraceSay[e.victim] = e.tick;
            if (th?.state === 'BRACE') say(e.tick, 'mind', 2, [e.victim], `${name(e.victim)} BRACED: its state machine turned the armoured nose into the shot. ${name(e.shooter)}'s hit glances off for only ${Math.round(e.damage)}.`);
            else say(e.tick, 'action', 1, [e.victim], `Frontal armour! ${name(e.victim)} takes that one on the nose.`);
          }
          break;
        }
        case 'emp': {
          if (e.jammed.length) say(e.tick, 'action', 3, [e.tank, ...e.jammed], `ZAP! ${name(e.tank)} sets off an EMP: ${e.jammed.map((j) => name(j)).join(' and ')} go${e.jammed.length === 1 ? 'es' : ''} dark. No brain, no Thought, no shots for almost two seconds.`);
          else say(e.tick, 'action', 1, [e.tank], `${name(e.tank)} pops an EMP… with nobody in range. Wasted.`);
          break;
        }
        case 'crateBreak': {
          if (!crateSaid) {
            crateSaid = true;
            say(e.tick, 'action', 1, [], 'First crate blown apart! Cover in this arena is temporary, and every brain\'s map just changed.');
          }
          break;
        }
        case 'hill': {
          if (e.holder !== null && e.tick - lastHillSay > 150) {
            lastHillSay = e.tick;
            say(e.tick, 'action', 2, [e.holder], `${name(e.holder)} takes the hill!`);
          } else if (e.contested && e.tick - lastHillSay > 300) {
            lastHillSay = e.tick;
            say(e.tick, 'action', 1, [], 'The hill is contested: nobody scores while two teams stand on it.');
          }
          break;
        }
        case 'nearMiss': {
          if (e.tick - lastNearMissSay.tick < 150) break;
          const th = thoughtAt(f, e.tank);
          const deliberate = th && (/EVADE|DODGE/.test(th.state ?? '') || th.vectors?.some((v) => v.label.startsWith('dodge')) || /dodg|side-step/i.test(th.intent));
          lastNearMissSay.tick = e.tick;
          if (deliberate) say(e.tick, 'action', 2, [e.tank, e.shooter], `${name(e.tank)} SAW that shell coming and side-stepped it: ${e.distance.toFixed(2)} tiles to spare. That's ${meta[e.tank].algorithm} at work.`);
          else say(e.tick, 'action', 1, [e.tank, e.shooter], `Close call! ${name(e.shooter)}'s shell misses ${name(e.tank)} by ${e.distance.toFixed(2)} tiles.`);
          break;
        }
        case 'pickup': {
          if (e.kind === 'emp') break; // narrated by the 'emp' event
          const before = e.hp - e.healed;
          if (before <= 40) say(e.tick, 'action', 3, [e.tank], `Clutch repair! ${name(e.tank)} was on ${Math.round(before)} HP and patches up to ${Math.round(e.hp)}.`);
          else say(e.tick, 'action', 1, [e.tank], `${name(e.tank)} grabs a repair kit (+${Math.round(e.healed)}).`);
          break;
        }
        case 'meteorWarn': {
          if (!meteorSaid) {
            meteorSaid = true;
            say(e.tick, 'zone', 2, [], 'METEORS INBOUND! Red circles mark where they land. Watch which brains read the sky and which keep fighting inside the circle.');
          }
          break;
        }
        case 'meteor': {
          const hurt = e.victims.filter((v) => f.tanks[v]?.alive);
          if (hurt.length >= 2) say(e.tick, 'action', 2, hurt, `A meteor lands on ${hurt.map((v) => name(v)).join(' and ')}! Nobody planned for that.`);
          break;
        }
        case 'zoneStart':
          say(e.tick, 'zone', 2, [], 'The zone starts closing in! Brains that model it will move; the rest will learn the hard way.');
          break;
        case 'brainError':
          say(e.tick, 'action', 2, [e.tank], `${name(e.tank)}'s brain crashed ("${e.message}") and its tank is idling. Robust code matters.`);
          break;
        case 'end': {
          if (e.winner === null) {
            say(e.tick, 'end', 3, [], e.reason === 'draw' ? 'It ends in a DRAW. Nobody gets the crown tonight.' : 'Time! No winner.');
          } else {
            const w = f.tanks[e.winner];
            const how = e.reason === 'hill' ? 'by holding the hill' : e.reason === 'timeout' ? (w.boss ? 'by surviving the clock as the Titan' : 'on remaining HP at the final whistle') : w.boss ? 'as the last one standing: the Titan crushes the swarm' : boss ? 'for the swarm: the Titan is down' : 'as the last tank standing';
            say(e.tick, 'end', 3, [e.winner], `${name(e.winner)} WINS ${how}, with ${Math.round(w.hp)} HP left!`);
            if (minHp[e.winner] <= 30) say(e.tick, 'end', 2, [e.winner], `What a comeback: ${name(e.winner)} was down to ${Math.round(minHp[e.winner])} HP at one point.`);
          }
          if (result) {
            const acc = result.tanks.filter((t) => t.stats.shots > 0).sort((a, b) => b.stats.hits / b.stats.shots - a.stats.hits / a.stats.shots)[0];
            if (acc) say(e.tick, 'end', 1, [acc.id], `Sharpest shooter: ${acc.name}, ${Math.round((100 * acc.stats.hits) / acc.stats.shots)}% accuracy (${acc.stats.hits}/${acc.stats.shots}).`);
          }
          break;
        }
        default:
          break;
      }
    }

    if (f.hill && !hillWarned) {
      const lead = f.tanks.filter((t) => t.alive).sort((a, b) => b.score - a.score)[0];
      if (lead && lead.score >= f.hill.goal * 0.75) {
        hillWarned = true;
        say(f.tick, 'action', 3, [lead.id], `${name(lead.id)} is ${Math.ceil((f.hill.goal - lead.score) / 30)} s of hill time from winning! Somebody contest it!`);
      }
    }

    // ---- Mind-reading: narrate state changes from the published Thoughts --
    for (const t of f.tanks) {
      if (!t.alive) continue;
      const th = thoughtAt(f, t.id);
      if (!th) continue;
      const st = th.state;
      if (st && st !== lastState[t.id]) {
        const prev = lastState[t.id];
        lastState[t.id] = st;
        if (prev !== undefined && f.tick - lastStateSay[t.id] >= 120) {
          const line = stateLine(name(t.id), prev, st, th);
          if (line) {
            lastStateSay[t.id] = f.tick;
            say(f.tick, 'mind', line.importance, [t.id], line.text);
          }
        }
      }
    }

    // ---- Stuck detector (algorithm-agnostic) ------------------------------
    if (fi >= 90 && fi % 15 === 0) {
      const past = frames[fi - 90];
      for (const t of f.tanks) {
        const p = past.tanks[t.id];
        if (!t.alive || !p.alive || f.tick - lastStuckSay[t.id] < 450) continue;
        if (DMath.hypot(t.x - p.x, t.y - p.y) > 0.4) continue;
        const enemyVisible = f.tanks.some((o) => o.alive && o.id !== t.id && lineOfSight(map, t.x, t.y, o.x, o.y));
        if (enemyVisible) continue; // holding a firing position is not "stuck"
        lastStuckSay[t.id] = f.tick;
        const lesson = meta[t.id].lessons.onStuck;
        say(f.tick, 'lesson', 2, [t.id], `${name(t.id)} hasn't moved for 3 seconds with no one in sight. ${lesson ?? ''}`.trim());
      }
    }
  }
  return out;
}

function stateLine(who: string, prev: string, next: string, th: Thought): { text: string; importance: 1 | 2 } | null {
  if (th.fsm?.transition) return { text: `${who} switches state: ${th.fsm.transition}.`, importance: 1 };
  switch (next) {
    case 'RAMPAGE':
      return { text: `${who} sees red and goes into RAMPAGE mode (anger ${(th.gauges?.anger ?? 0).toFixed(2)}). Emotions now drive the controls.`, importance: 2 };
    case 'FLEE':
      return { text: `${who} panics and runs (fear ${(th.gauges?.fear ?? 0).toFixed(2)}).`, importance: 2 };
    case 'MINIMAX':
      return { text: `${who} has line of sight and starts searching futures: ${th.intent}`, importance: 1 };
    case 'STUCK':
      return { text: `${who} is stuck: ${th.intent}`, importance: 1 };
    case 'HEAL':
    case 'DODGE':
    case 'KITE':
    case 'CHASE':
    case 'STRAFE': {
      const best = th.options?.find((o) => o.chosen);
      const runner = th.options?.filter((o) => !o.chosen).sort((a, b) => b.score - a.score)[0];
      if (!best || !runner) return null;
      return { text: `${who}'s utility scores flip: ${next} (${best.score.toFixed(2)}) now beats ${runner.label} (${runner.score.toFixed(2)}).`, importance: 1 };
    }
    case 'ZONE':
      return { text: `${who} reroutes for the zone.`, importance: 1 };
    case 'BANK':
      return { text: `${who} has no line of sight, so it ray-traces ricochets: ${th.intent}`, importance: 1 };
    case 'CHARGE':
      return { text: `${who}'s lance is charging: the red line is a telegraph. Everyone can see it; who will dodge?`, importance: 1 };
    case 'HILL':
      return { text: `${who} switches objective: ${th.intent}`, importance: 1 };
    case 'JAMMED':
      return { text: `${who}'s brain is offline (EMP). The glass box is empty.`, importance: 1 };
    default:
      return prev === 'HUNT' && next === 'SHOOT' ? { text: `${who}'s A* route is complete: target in range.`, importance: 1 } : null;
  }
}

/** Key moments: the importance-3 comments, merged when they're close together. */
export function keyMoments(comments: Comment[]): Comment[] {
  const out: Comment[] = [];
  for (const c of comments) {
    if (c.importance < 3) continue;
    const last = out[out.length - 1];
    if (last && c.tick - last.tick < 30) continue;
    out.push(c);
  }
  return out;
}
