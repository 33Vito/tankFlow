import assert from "node:assert/strict";
import { test } from "node:test";
import { createMatch, runToEnd, stepMatch } from "../src/sim/engine.js";
import { parseMap } from "../src/sim/map.js";
import { laneShooter, stillBot } from "./helpers.js";

const corridor = parseMap(`
#####
#S S#
#####
`);

test("a facing shooter kills a still tank on the same row", () => {
	const match = createMatch({
		seed: 1,
		map: corridor,
		bots: [laneShooter("GUN"), stillBot("STILL")],
	});
	const gun = match.state.tanks[0];
	const still = match.state.tanks[1];
	assert.equal(gun.y, still.y);
	assert.ok(gun.x < still.x);

	const result = runToEnd(match, 80);
	assert.equal(result.winnerName, "GUN");
	assert.equal(still.alive, false);
	assert.ok(match.events.some((e) => e.type === "hit"));
	assert.ok(match.events.some((e) => e.type === "kill"));
});

test("a still tank does not invent motion", () => {
	const match = createMatch({
		seed: 1,
		map: corridor,
		bots: [stillBot("A"), stillBot("B")],
	});
	const ax = match.state.tanks[0].x;
	const bx = match.state.tanks[1].x;
	for (let i = 0; i < 10; i += 1) stepMatch(match);
	assert.equal(match.state.tanks[0].x, ax);
	assert.equal(match.state.tanks[1].x, bx);
	assert.equal(match.state.tanks[0].hp, 3);
	assert.equal(match.state.tanks[1].hp, 3);
});
