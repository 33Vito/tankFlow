import { describe, expect, it } from "vitest";
import { BRAIN_IDS, CATALOG, FACTORIES } from "../src/brains/registry";
import { createMatch, makeObservation, stepMatch } from "../src/engine/match";

describe("brains", () => {
  it("registers six algorithms plus a pilot", () => {
    expect(BRAIN_IDS).toHaveLength(6);
    expect(CATALOG.some((c) => c.id === "pilot")).toBe(true);
  });

  it("never needs Math.random and always returns a legal move", () => {
    const original = Math.random;
    Math.random = () => {
      throw new Error("Math.random is banned in the sim");
    };
    try {
      const match = createMatch({ seed: 21, mode: "shatter", loadout: BRAIN_IDS.slice(0, 4) }, FACTORIES);
      for (let i = 0; i < 20; i += 1) stepMatch(match);
      const obs = makeObservation(match.state, match.state.tanks[0].id, () => 0.3);
      const action = match.brains[0].think(obs);
      expect(["N", "E", "S", "W", "stay"]).toContain(action.move);
      expect(action.thought.intent.length).toBeGreaterThan(3);
    } finally {
      Math.random = original;
    }
  });
});
