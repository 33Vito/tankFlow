import { describe, expect, it } from "vitest";
import { BRAIN_IDS, FACTORIES } from "../src/brains/registry";
import { createMatch, runMatch } from "../src/engine/match";

describe("balance gate", () => {
  it("keeps every algorithm on the board across a seeded batch", () => {
    const wins: Record<string, number> = Object.fromEntries(BRAIN_IDS.map((id) => [id, 0]));
    let games = 0;
    for (let seed = 1; seed <= 12; seed += 1) {
      const match = runMatch(createMatch({ seed, mode: "shatter", loadout: ["path", "flow", "blitz", "mini"] }, FACTORIES));
      const winner = match.state.tanks.find((t) => t.id === match.state.winnerId);
      games += 1;
      if (winner) wins[match.brains[winner.slot].meta.id] += 1;
    }
    for (let seed = 1; seed <= 8; seed += 1) {
      const match = runMatch(createMatch({ seed: seed + 40, mode: "vice", loadout: ["roll", "bayes", "path", "mini"] }, FACTORIES));
      const winner = match.state.tanks.find((t) => t.id === match.state.winnerId);
      games += 1;
      if (winner) wins[match.brains[winner.slot].meta.id] += 1;
    }
    const shares = BRAIN_IDS.map((id) => wins[id] / games);
    expect(Math.max(...shares)).toBeLessThan(0.7);
    expect(games).toBe(20);
  });
});
