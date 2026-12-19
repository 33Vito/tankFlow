import { describe, expect, it } from "vitest";
import { FACTORIES } from "../src/brains/registry";
import { createMatch, fingerprint, stepMatch } from "../src/engine/match";

describe("pilot", () => {
  it("replays a logged human match bit-identically", () => {
    const log = [
      { move: "E" as const, fire: false },
      { move: "E" as const, fire: true },
      { move: "S" as const, fire: false },
      { move: "stay" as const, fire: true },
    ];
    const play = () => {
      const match = createMatch({ seed: 15, mode: "shatter", loadout: ["pilot", "blitz"] }, FACTORIES);
      for (const cmd of log) stepMatch(match, cmd);
      return fingerprint(match.state);
    };
    expect(play()).toBe(play());
  });
});
