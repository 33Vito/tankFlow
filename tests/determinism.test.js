import assert from "node:assert/strict";
import { test } from "node:test";
import { instantiate, DEFAULT_LOADOUT } from "../src/bots/registry.js";
import { createMatch, runToEnd } from "../src/sim/engine.js";

function play(seed) {
	const bots = instantiate(DEFAULT_LOADOUT, { seed });
	const match = createMatch({ seed, bots });
	return runToEnd(match);
}

test("seed 42 matches the committed sample log", () => {
	const result = play(42);
	assert.equal(result.eventHash, "20ff69f8");
	assert.equal(result.winnerName, "ROOK");
	assert.equal(result.ticks, 31);
});

test("the same seed replays the same fingerprint and event hash", () => {
	const a = play(42);
	const b = play(42);
	assert.equal(a.fingerprint, b.fingerprint);
	assert.equal(a.eventHash, b.eventHash);
	assert.equal(a.winnerName, b.winnerName);
	assert.equal(a.ticks, b.ticks);
});

test("a different seed can change the fingerprint", () => {
	const a = play(42);
	const b = play(43);
	assert.notEqual(a.fingerprint, b.fingerprint);
});

test("stock matches end before the tick cap", () => {
	for (const seed of [1, 7, 42, 99, 2026]) {
		const result = play(seed);
		assert.ok(result.ticks <= 420, `seed ${seed} ran ${result.ticks} ticks`);
		assert.equal(result.phase, "over");
	}
});

test("several seeded matches end with a single tank standing", () => {
	let sole = 0;
	let sum = 0;
	const seeds = [1, 7, 42, 99, 2026, 11, 21, 33];
	for (const seed of seeds) {
		const result = play(seed);
		sum += result.ticks;
		if (result.tanks.filter((t) => t.alive).length === 1) sole += 1;
	}
	assert.ok(sole >= 4, `only ${sole} sole survivors`);
	assert.ok(sum / seeds.length < 320, `mean ticks ${sum / seeds.length}`);
});
