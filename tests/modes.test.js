import assert from "node:assert/strict";
import { test } from "node:test";
import { instantiate, DEFAULT_LOADOUT } from "../src/bots/registry.js";
import { createMatch, makeView, runToEnd, stepMatch } from "../src/sim/engine.js";
import { TILE, parseMap } from "../src/sim/map.js";
import { stillBot } from "./helpers.js";

test("shatter mode breaks interior brick", () => {
	const map = parseMap(`
#####
#S+S#
#####
`);
	const shooter = {
		id: "hunter",
		name: "VEX",
		title: "t",
		motto: "t",
		color: "#ff2d2d",
		step() {
			return {
				move: "stay",
				face: "E",
				fire: true,
				intent: { label: "break", reason: "fixture", aimId: null, path: [] },
			};
		},
	};
	const match = createMatch({ seed: 3, mode: "shatter", map, bots: [shooter, stillBot("T")] });
	assert.equal(match.state.grid[1][2], TILE.WALL);
	runToEnd(match, 12);
	assert.equal(match.state.grid[1][2], TILE.EMPTY);
	assert.ok(match.events.some((e) => e.type === "brick"));
});

test("vice storm injures a tank left on the rim", () => {
	const map = parseMap(`
#######
#S    #
#     #
#    S#
#######
`);
	const stay = {
		id: "still",
		name: "RIM",
		title: "t",
		motto: "t",
		color: "#fff",
		step() {
			return {
				move: "stay",
				fire: false,
				intent: { label: "hold", reason: "fixture", aimId: null, path: [] },
			};
		},
	};
	const match = createMatch({ seed: 1, mode: "vice", map, bots: [stay, stillBot("IN")] });
	match.state.tanks[0].x = 1;
	match.state.tanks[0].y = 1;
	match.state.stormInset = 2;
	const hp = match.state.tanks[0].hp;
	for (let i = 0; i < 6; i += 1) stepMatch(match);
	assert.ok(match.state.tanks[0].hp < hp || !match.state.tanks[0].alive);
});

test("beacon awards score on the core and can end by score", () => {
	const map = parseMap(`
#######
#S    #
#     #
#    S#
#######
`);
	const match = createMatch({ seed: 1, mode: "beacon", map, bots: [stillBot("A"), stillBot("B")] });
	const core = { x: Math.floor(match.state.width / 2), y: Math.floor(match.state.height / 2) };
	match.state.tanks[0].x = core.x;
	match.state.tanks[0].y = core.y;
	for (let i = 0; i < 6; i += 1) stepMatch(match);
	assert.ok(match.state.tanks[0].score >= 6);
});

test("fog hides enemies out of line of sight", () => {
	const map = parseMap(`
#########
#S  #  S#
#########
`);
	const match = createMatch({ seed: 1, mode: "fog", map, bots: [stillBot("A"), stillBot("B")] });
	const view = makeView(match.state, match.state.tanks[0].id, () => 0.2);
	assert.equal(view.mode, "fog");
	assert.equal(view.enemies.length, 0);
});

test("the same seed and mode replay the same fingerprint", () => {
	function play() {
		const bots = instantiate(DEFAULT_LOADOUT, { seed: 77 });
		const match = createMatch({ seed: 77, mode: "shatter", bots });
		return runToEnd(match);
	}
	const a = play();
	const b = play();
	assert.equal(a.fingerprint, b.fingerprint);
	assert.equal(a.eventHash, b.eventHash);
});

test("crates overcharge the next round", () => {
	const map = parseMap(`
#####
#S S#
#####
`);
	const grab = {
		id: "hunter",
		name: "VEX",
		title: "t",
		motto: "t",
		color: "#ff2d2d",
		step() {
			return {
				move: "stay",
				fire: false,
				intent: { label: "wait", reason: "fixture", aimId: null, path: [] },
			};
		},
	};
	const match = createMatch({ seed: 9, mode: "fog", map, bots: [grab, stillBot("T")] });
	match.state.crates = [{ x: match.state.tanks[0].x, y: match.state.tanks[0].y }];
	stepMatch(match);
	assert.equal(match.state.tanks[0].overcharge, 1);
	assert.ok(match.events.some((e) => e.type === "crate"));
});
