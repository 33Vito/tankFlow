import { FACTORIES } from "../src/brains/registry";
import { DEFAULT_LOADOUT, createMatch, eventHash, fingerprint, runMatch } from "../src/engine/match";

const args = process.argv.slice(2);
const seed = Number(flag("--seed") || 42);
const mode = flag("--mode") || "shatter";
const loadout = (flag("--loadout") || DEFAULT_LOADOUT.join(",")).split(",");
const match = runMatch(createMatch({ seed, mode, loadout }, FACTORIES));
const winner = match.state.tanks.find((t) => t.id === match.state.winnerId);
console.log(
  JSON.stringify(
    {
      seed,
      mode,
      loadout,
      tick: match.state.tick,
      winner: winner?.name ?? null,
      fingerprint: fingerprint(match.state),
      eventHash: eventHash(match.events.filter((e) => e.type !== "intent")),
    },
    null,
    2,
  ),
);

function flag(name: string): string | undefined {
  const i = args.indexOf(name);
  return i >= 0 ? args[i + 1] : undefined;
}
