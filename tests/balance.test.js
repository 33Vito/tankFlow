import assert from "node:assert/strict";
import { test } from "node:test";
import { DEFAULT_LOADOUT, instantiate } from "../src/bots/registry.js";
import { createMatch, runToEnd } from "../src/sim/engine.js";
import { MODE_IDS } from "../src/sim/modes.js";

const NAMES = ["VEX", "MIRA", "ROOK", "NOX"];
const RUNS = 20;
const START = 1;
const STRIDE = 17;

function batch() {
	const table = {};
	for (const mode of MODE_IDS) {
		table[mode] = Object.fromEntries(NAMES.map((n) => [n, 0]));
		table[mode].ticks = 0;
	}
	const overall = Object.fromEntries(NAMES.map((n) => [n, 0]));
	let total = 0;
	for (const mode of MODE_IDS) {
		for (let i = 0; i < RUNS; i += 1) {
			const seed = START + i * STRIDE + MODE_IDS.indexOf(mode) * 1000;
			const bots = instantiate(DEFAULT_LOADOUT, { seed });
			const result = runToEnd(createMatch({ seed, bots, mode }));
			total += 1;
			table[mode].ticks += result.ticks;
			if (result.winnerName && overall[result.winnerName] !== undefined) {
				table[mode][result.winnerName] += 1;
				overall[result.winnerName] += 1;
			}
		}
	}
	return { table, overall, total };
}

test("seeded 80-match batch stays inside the published bands", () => {
	const { table, overall, total } = batch();
	for (const name of NAMES) {
		const share = overall[name] / total;
		assert.ok(share >= 0.18, `${name} overall ${(share * 100).toFixed(1)}% < 18%`);
		assert.ok(share <= 0.32, `${name} overall ${(share * 100).toFixed(1)}% > 32%`);
	}
	const fogMean = table.fog.ticks / RUNS;
	assert.ok(fogMean >= 30, `fog mean ${fogMean} too short`);
	assert.ok(fogMean <= 70, `fog mean ${fogMean} too long`);
	for (const name of NAMES) {
		const fogShare = table.fog[name] / RUNS;
		assert.ok(fogShare <= 0.4, `${name} fog ${(fogShare * 100).toFixed(0)}% > 40%`);
	}
	const viceMira = table.vice.MIRA / RUNS;
	assert.ok(viceMira >= 0.15, `vice MIRA ${(viceMira * 100).toFixed(0)}% < 15%`);
	assert.ok(viceMira <= 0.35, `vice MIRA ${(viceMira * 100).toFixed(0)}% > 35%`);
});
