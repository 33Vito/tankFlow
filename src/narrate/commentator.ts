import type { BrainMeta, MatchEvent, MatchState } from "../engine/types";

export interface Comment {
  tick: number;
  kind: "intro" | "kill" | "lesson" | "action" | "end";
  text: string;
  importance: 1 | 2 | 3;
}

const KILL_VERB: Record<string, string> = {
  path: "mortars",
  flow: "skewers",
  roll: "shreds",
  bayes: "lances",
  blitz: "rails",
  mini: "traps",
  pilot: "tags",
};

export function commentate(state: MatchState, events: MatchEvent[], metas: BrainMeta[]): Comment[] {
  const byId = new Map(state.tanks.map((t, i) => [t.id, metas[i]]));
  const out: Comment[] = [];
  out.push({
    tick: 0,
    kind: "intro",
    importance: 1,
    text: `Glass Box, seed ${state.seed}, ${state.mode}. Every overlay is a brain explaining itself.`,
  });
  for (const meta of metas) {
    out.push({
      tick: 0,
      kind: "intro",
      importance: 1,
      text: `${meta.name} runs ${meta.algorithm}: ${meta.lesson}`,
    });
  }
  for (const event of events) {
    if (event.type === "intent") continue;
    if (event.type === "kill" && event.tankId && event.targetId) {
      const killer = state.tanks.find((t) => t.id === event.tankId);
      const victim = state.tanks.find((t) => t.id === event.targetId);
      const meta = killer ? byId.get(killer.id) : undefined;
      const verb = meta ? KILL_VERB[meta.id] ?? "drops" : "drops";
      out.push({
        tick: event.tick,
        kind: "kill",
        importance: 3,
        text: `${killer?.name ?? event.tankId} ${verb} ${victim?.name ?? event.targetId}.`,
      });
      const victimMeta = victim ? byId.get(victim.id) : undefined;
      if (victimMeta) {
        out.push({
          tick: event.tick,
          kind: "lesson",
          importance: 2,
          text: `${victimMeta.name} fell: ${victimMeta.lesson}`,
        });
      }
      continue;
    }
    if (event.type === "win" || event.type === "draw" || event.type === "storm" || event.type === "jam") {
      out.push({
        tick: event.tick,
        kind: event.type === "win" || event.type === "draw" ? "end" : "action",
        importance: event.type === "win" ? 3 : 2,
        text: event.text,
      });
      continue;
    }
    if (event.type === "hit" || event.type === "score" || event.type === "emp" || event.type === "mine") {
      out.push({ tick: event.tick, kind: "action", importance: 1, text: event.text });
    }
  }
  return out;
}

export function commentsAt(comments: Comment[], tick: number): Comment[] {
  return comments.filter((c) => c.tick <= tick).slice(-16);
}
