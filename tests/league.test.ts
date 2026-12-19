import { describe, expect, it } from "vitest";
import { leagueFingerprint, runLeague } from "../src/engine/league";

describe("league", () => {
  it("builds a deterministic payoff matrix", () => {
    const a = runLeague({ seeds: [7], mode: "shatter", ids: ["path", "blitz", "mini"] });
    const b = runLeague({ seeds: [7], mode: "shatter", ids: ["path", "blitz", "mini"] });
    expect(leagueFingerprint(a)).toBe(leagueFingerprint(b));
    expect(a.matrix).toHaveLength(9);
    const cell = a.matrix.find((c) => c.row === "path" && c.col === "blitz")!;
    expect(cell.games).toBe(2);
  });
});
