import assert from "node:assert/strict";
import { test } from "node:test";
import { instantiate, DEFAULT_LOADOUT } from "../src/bots/registry.js";
import { createMatch, runToEnd } from "../src/sim/engine.js";
import { MODE_IDS } from "../src/sim/modes.js";

function play(seed, mode) {
	const bots = instantiate(DEFAULT_LOADOUT, { seed });
	const match = createMatch({ seed, bots, mode });
	return runToEnd(match);
}

test("seed 42 shatter matches the committed sample log", () => {
	const result = play(42, "shatter");
	assert.equal(result.eventHash, GOLDEN.hash);
	assert.equal(result.winnerName, GOLDEN.winner);
	assert.equal(result.ticks, GOLDEN.ticks);
});

test("the same seed replays the same fingerprint and event hash", () => {
	const a = play(42, "shatter");
	const b = play(42, "shatter");
	assert.equal(a.fingerprint, b.fingerprint);
	assert.equal(a.eventHash, b.eventHash);
	assert.equal(a.winnerName, b.winnerName);
	assert.equal(a.ticks, b.ticks);
});

test("a different seed can change the fingerprint", () => {
	const a = play(42, "shatter");
	const b = play(43, "shatter");
	assert.notEqual(a.fingerprint, b.fingerprint);
});

test("stock matches end before the tick cap on every mode", () => {
	for (const mode of MODE_IDS) {
		for (const seed of [1, 7, 42, 99, 2026]) {
			const result = play(seed, mode);
			assert.ok(result.ticks <= 280, `${mode} seed ${seed} ran ${result.ticks} ticks`);
			assert.equal(result.phase, "over");
		}
	}
});

test("seeded matches produce a winner name", () => {
	let named = 0;
	const seeds = [1, 7, 42, 99, 2026, 11, 21, 33];
	for (const seed of seeds) {
		const result = play(seed, "shatter");
		if (result.winnerName) named += 1;
	}
	assert.ok(named >= 6, `only ${named} named winners`);
});

export const GOLDEN = { hash: "27e9b34e", winner: "MIRA", ticks: 20 };
