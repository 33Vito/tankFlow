import { describe, expect, it } from "vitest";
import { FACTORIES } from "../src/brains/registry";
import { kitFor } from "../src/engine/kits";
import { createMatch, runMatch, stepMatch } from "../src/engine/match";
import { MODE_IDS } from "../src/engine/modes";

describe("engine", () => {
  it("applies asymmetric kits at deploy", () => {
    const match = createMatch({ seed: 3, mode: "shatter", loadout: ["path", "blitz"] }, FACTORIES);
    expect(match.state.tanks[0].maxHp).toBe(kitFor("path").hp);
    expect(match.state.tanks[1].ammo).toBe("slug");
    expect(match.state.tanks[0].scale).toBeGreaterThan(match.state.tanks[1].scale);
  });

  it("ends every arena mode", () => {
    for (const mode of MODE_IDS) {
      const match = runMatch(createMatch({ seed: 11, mode, loadout: ["path", "flow", "roll", "bayes"] }, FACTORIES));
      expect(match.state.phase).toBe("over");
      expect(match.state.tick).toBeGreaterThan(0);
    }
  });

  it("isolates a throwing brain as a stay", () => {
    const factories = {
      ...FACTORIES,
      boom: () => ({
        meta: FACTORIES.blitz({ seed: 1, slot: 0, rng: () => 0 }).meta,
        think() {
          throw new Error("nope");
        },
      }),
    };
    const match = createMatch({ seed: 5, mode: "shatter", loadout: ["boom", "path"] }, factories);
    stepMatch(match);
    expect(match.state.tanks[0].thought.intent).toMatch(/Fault/);
    expect(match.state.phase).toBe("running");
  });

  it("publishes a thought every living tick", () => {
    const match = createMatch({ seed: 9, mode: "fog", loadout: ["bayes", "mini"] }, FACTORIES);
    stepMatch(match);
    for (const tank of match.state.tanks) {
      expect(tank.thought.intent.length).toBeGreaterThan(0);
    }
  });
});
