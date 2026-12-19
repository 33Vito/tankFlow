import type { MatchState, ModeId } from "./types";

export const MODE_IDS: ModeId[] = ["shatter", "vice", "beacon", "fog"];

export const MODES: Record<ModeId, { id: ModeId; title: string; blurb: string }> = {
  shatter: {
    id: "shatter",
    title: "Shatter maze",
    blurb: "Interior brick breaks. Carve a lane or lose the nest.",
  },
  vice: {
    id: "vice",
    title: "The vice",
    blurb: "A storm closes in. Standing still is a death sentence.",
  },
  beacon: {
    id: "beacon",
    title: "Beacon",
    blurb: "Hold the glowing core. Score 18 or be the last tank.",
  },
  fog: {
    id: "fog",
    title: "Fog raid",
    blurb: "Bots only see line of sight. Crates overcharge the next shot.",
  },
};

export const MAX_TICKS = 280;
export const FOG_MAX_TICKS = 160;
export const BEACON_WIN = 18;

export function parseMode(raw: string | undefined, seed = 1): ModeId {
  if (raw && raw in MODES) return raw as ModeId;
  return MODE_IDS[(seed >>> 0) % MODE_IDS.length];
}

export function tickCap(state: MatchState): number {
  return state.mode === "fog" ? FOG_MAX_TICKS : MAX_TICKS;
}

export function inStorm(state: MatchState, x: number, y: number): boolean {
  const inset = state.stormInset || 0;
  if (inset <= 0) return false;
  return x < inset || y < inset || x >= state.width - inset || y >= state.height - inset;
}

export function isBeaconCell(state: MatchState, x: number, y: number): boolean {
  if (state.mode !== "beacon") return false;
  const cx = Math.floor(state.width / 2);
  const cy = Math.floor(state.height / 2);
  return Math.abs(x - cx) <= 1 && Math.abs(y - cy) <= 1;
}
