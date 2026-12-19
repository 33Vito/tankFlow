import { describe, expect, it } from "vitest";
import { FACTORIES } from "../src/brains/registry";
import { createMatch, eventHash, fingerprint, runMatch, stepMatch } from "../src/engine/match";

describe("determinism", () => {
  it("replays the same seed, mode, and loadout to the same fingerprint", () => {
    const a = runMatch(createMatch({ seed: 42, mode: "shatter", loadout: ["path", "flow", "blitz", "mini"] }, FACTORIES));
    const b = runMatch(createMatch({ seed: 42, mode: "shatter", loadout: ["path", "flow", "blitz", "mini"] }, FACTORIES));
    expect(fingerprint(a.state)).toBe(fingerprint(b.state));
    expect(eventHash(a.events.filter((e) => e.type !== "intent"))).toBe(eventHash(b.events.filter((e) => e.type !== "intent")));
    expect(a.state.phase).toBe("over");
  });

  it("does not let thoughts change the world hash", () => {
    const match = createMatch({ seed: 7, mode: "vice", loadout: ["roll", "bayes"] }, FACTORIES);
    for (let i = 0; i < 12; i += 1) stepMatch(match);
    const before = fingerprint(match.state);
    match.state.tanks[0].thought.intent = "tampered overlay";
    match.state.tanks[0].thought.path = [{ x: 0, y: 0 }];
    expect(fingerprint(match.state)).toBe(before);
  });

  it("keeps a different seed on a different fingerprint", () => {
    const a = runMatch(createMatch({ seed: 1, mode: "beacon", loadout: ["path", "mini"] }, FACTORIES));
    const b = runMatch(createMatch({ seed: 2, mode: "beacon", loadout: ["path", "mini"] }, FACTORIES));
    expect(fingerprint(a.state)).not.toBe(fingerprint(b.state));
  });
});
