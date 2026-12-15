#!/usr/bin/env node
import fs from "node:fs";
import { DEFAULT_LOADOUT, instantiate } from "../src/bots/registry.js";
import { createMatch, runToEnd } from "../src/sim/engine.js";
import { MODE_IDS } from "../src/sim/modes.js";

const RUNS = Number(process.argv.includes("--runs") ? process.argv[process.argv.indexOf("--runs") + 1] : 20);
const START = Number(process.argv.includes("--start") ? process.argv[process.argv.indexOf("--start") + 1] : 1);

const names = ["VEX", "MIRA", "ROOK", "NOX"];
const table = {};
for (const mode of MODE_IDS) {
	table[mode] = Object.fromEntries(names.map((n) => [n, 0]));
	table[mode].draw = 0;
	table[mode].ticks = 0;
}
const overall = Object.fromEntries(names.map((n) => [n, 0]));
overall.draw = 0;
let total = 0;
let tickSum = 0;

for (const mode of MODE_IDS) {
	for (let i = 0; i < RUNS; i += 1) {
		const seed = START + i * 17 + MODE_IDS.indexOf(mode) * 1000;
		const bots = instantiate(DEFAULT_LOADOUT, { seed });
		const match = createMatch({ seed, bots, mode });
		const result = runToEnd(match);
		total += 1;
		tickSum += result.ticks;
		table[mode].ticks += result.ticks;
		const name = result.winnerName;
		if (name && table[mode][name] !== undefined) {
			table[mode][name] += 1;
			overall[name] += 1;
		} else {
			table[mode].draw += 1;
			overall.draw += 1;
		}
	}
}

const lines = [];
lines.push(`# Glass Command win rates`);
lines.push("");
lines.push(`${RUNS} seeds × ${MODE_IDS.length} modes = ${total} matches. Start seed ${START}, stride 17.`);
lines.push(`Mean ticks ${((tickSum / total) | 0)}.`);
lines.push("");
lines.push("| Mode | VEX | MIRA | ROOK | NOX | Draw | Mean ticks |");
lines.push("| --- | ---: | ---: | ---: | ---: | ---: | ---: |");
for (const mode of MODE_IDS) {
	const n = RUNS;
	const row = table[mode];
	const pct = (c) => `${c} (${Math.round((c / n) * 100)}%)`;
	lines.push(
		`| ${mode} | ${pct(row.VEX)} | ${pct(row.MIRA)} | ${pct(row.ROOK)} | ${pct(row.NOX)} | ${row.draw} | ${((row.ticks / n) | 0)} |`,
	);
}
lines.push(
	`| **all** | ${overall.VEX} (${Math.round((overall.VEX / total) * 100)}%) | ${overall.MIRA} (${Math.round((overall.MIRA / total) * 100)}%) | ${overall.ROOK} (${Math.round((overall.ROOK / total) * 100)}%) | ${overall.NOX} (${Math.round((overall.NOX / total) * 100)}%) | ${overall.draw} | ${((tickSum / total) | 0)} |`,
);
lines.push("");
const shares = names.map((n) => overall[n] / total);
const maxShare = Math.max(...shares);
lines.push(
	maxShare <= 0.45
		? `No competitor exceeds 45% overall (top ${(maxShare * 100).toFixed(1)}%).`
		: `Top share ${(maxShare * 100).toFixed(1)}% — still no shutout, but the field is skewed.`,
);

const text = `${lines.join("\n")}\n`;
const out = process.argv.includes("--out") ? process.argv[process.argv.indexOf("--out") + 1] : "";
if (out) fs.writeFileSync(out, text);
process.stdout.write(text);
