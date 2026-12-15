#!/usr/bin/env node
import { DEFAULT_LOADOUT, instantiate } from "../src/bots/registry.js";
import { createMatch, runToEnd } from "../src/sim/engine.js";

function arg(name, fallback) {
	const idx = process.argv.indexOf(name);
	if (idx === -1 || idx === process.argv.length - 1) return fallback;
	return process.argv[idx + 1];
}

const seed = Number(arg("--seed", "42"));
const mode = arg("--mode", "shatter");
const loadout = String(arg("--loadout", DEFAULT_LOADOUT.join(",")))
	.split(",")
	.map((s) => s.trim())
	.filter(Boolean);

const bots = instantiate(loadout, { seed });
const match = createMatch({ seed, bots, mode });
const result = runToEnd(match);

const lines = [];
lines.push(`seed ${result.seed}`);
lines.push(`mode ${result.mode}`);
lines.push(`ticks ${result.ticks}`);
lines.push(`winner ${result.winnerName || "none"}`);
lines.push(`fingerprint ${result.fingerprint}`);
lines.push(`eventHash ${result.eventHash}`);
lines.push("tanks");
for (const t of result.tanks) {
	lines.push(
		`  ${t.name} bot=${t.botId} hp=${t.hp} kills=${t.kills} alive=${t.alive} @${t.x},${t.y}`,
	);
}
lines.push("events");
const feed = result.events.filter((e) => e.type !== "intent" || e.tick % 8 === 0);
for (const e of feed.slice(0, 80)) {
	lines.push(`  ${String(e.tick).padStart(4, " ")} ${e.type.padEnd(6, " ")} ${e.text}`);
}
if (feed.length > 80) lines.push(`  … ${feed.length - 80} more`);

const text = lines.join("\n");
if (process.argv.includes("--json")) {
	process.stdout.write(
		`${JSON.stringify({ ...result, events: result.events.slice(-20) }, null, 2)}\n`,
	);
} else {
	process.stdout.write(`${text}\n`);
}
