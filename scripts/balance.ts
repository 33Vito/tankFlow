import { BRAIN_IDS, FACTORIES } from "../src/brains/registry";
import { createMatch, runMatch } from "../src/engine/match";
import { MODE_IDS } from "../src/engine/modes";

const n = Number(process.argv.includes("--n") ? process.argv[process.argv.indexOf("--n") + 1] : 8);
for (const mode of MODE_IDS) {
  const wins: Record<string, number> = Object.fromEntries(BRAIN_IDS.map((id) => [id, 0]));
  let ticks = 0;
  for (let seed = 1; seed <= n; seed += 1) {
    const loadout = BRAIN_IDS.slice(0, 4);
    const match = runMatch(createMatch({ seed, mode, loadout }, FACTORIES));
    ticks += match.state.tick;
    const winner = match.state.tanks.find((t) => t.id === match.state.winnerId);
    if (winner) wins[match.brains[winner.slot].meta.id] += 1;
  }
  console.log(mode, "mean ticks", (ticks / n).toFixed(1), wins);
}
