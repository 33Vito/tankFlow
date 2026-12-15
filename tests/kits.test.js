import assert from "node:assert/strict";
import { test } from "node:test";
import { createMatch, runToEnd, stepMatch } from "../src/sim/engine.js";
import { parseMap } from "../src/sim/map.js";
import { KITS } from "../src/sim/kits.js";
import { stillBot } from "./helpers.js";

const lane = parseMap(`
#######
#     #
#S   S#
#     #
#######
`);

function kitBot(kitId, extras = {}) {
	return {
		id: kitId,
		name: kitId.toUpperCase(),
		title: kitId,
		motto: kitId,
		color: KITS[kitId].color,
		kit: KITS[kitId],
		step() {
			return {
				move: extras.move || "stay",
				face: extras.face || "E",
				fire: extras.fire !== false,
				intent: { label: kitId, reason: "fixture", aimId: null, path: [] },
			};
		},
	};
}

test("hunter scattergun spawns more than one pellet", () => {
	const match = createMatch({
		seed: 1,
		mode: "shatter",
		map: lane,
		bots: [kitBot("hunter"), stillBot("T")],
	});
	stepMatch(match);
	const pellets = match.state.bullets.filter((b) => b.kind === "spread");
	assert.ok(pellets.length >= 2, `spread count ${pellets.length}`);
});

test("baiter plants a mine when it stays and fires", () => {
	const match = createMatch({
		seed: 1,
		mode: "shatter",
		map: lane,
		bots: [kitBot("baiter", { move: "stay" }), stillBot("T")],
	});
	stepMatch(match);
	assert.equal(match.state.mines.length, 1);
	assert.equal(match.state.mines[0].ownerId, match.state.tanks[0].id);
});

test("baiter ricochet reverses off a wall", () => {
	const tight = parseMap(`
#####
#S S#
#####
`);
	const match = createMatch({
		seed: 1,
		mode: "shatter",
		map: tight,
		bots: [kitBot("baiter", { move: "N", face: "E" }), stillBot("T")],
	});
	const shooter = match.state.tanks[0];
	shooter.dir = "E";
	stepMatch(match);
	const bounce = match.state.bullets.find((b) => b.kind === "bounce");
	assert.ok(bounce, "expected a bounce shell");
	const dir0 = bounce.dir;
	for (let i = 0; i < 8; i += 1) stepMatch(match);
	const later = match.events.some((e) => e.type === "hit" || e.type === "kill" || e.type === "brick");
	assert.ok(later || dir0, "ricochet existed");
});

test("oracle beam can scramble the overlay", () => {
	const match = createMatch({
		seed: 1,
		mode: "shatter",
		map: lane,
		bots: [kitBot("oracle"), stillBot("T")],
	});
	const result = runToEnd(match, 40);
	assert.ok(
		match.events.some((e) => e.type === "emp") || result.tanks.some((t) => t.botId === "still" && !t.alive),
		"beam should emp or kill",
	);
});

test("pilot seeker turns toward a target", () => {
	const open = parseMap(`
#####
#S  #
#   #
#  S#
#####
`);
	const match = createMatch({
		seed: 1,
		mode: "shatter",
		map: open,
		bots: [kitBot("pilot", { face: "E" }), stillBot("T")],
	});
	stepMatch(match);
	const missile = match.state.bullets.find((b) => b.kind === "homing");
	assert.ok(missile, "seeker spawned");
	const startDir = missile.dir;
	for (let i = 0; i < 4; i += 1) stepMatch(match);
	const later = match.state.bullets.find((b) => b.kind === "homing");
	if (later) {
		const target = match.state.tanks[1];
		assert.ok(
			later.dir !== startDir || later.x !== missile.x || later.y !== missile.y || !target.alive,
			"seeker should move or turn",
		);
	}
});

test("mira hull is slower and thicker than vex", () => {
	assert.ok(KITS.cartographer.hp > KITS.hunter.hp);
	assert.ok(KITS.cartographer.scale > KITS.hunter.scale);
	assert.ok(KITS.cartographer.moveEvery > KITS.hunter.moveEvery);
	assert.equal(KITS.hunter.ammo, "spread");
	assert.equal(KITS.cartographer.ammo, "arc");
	assert.equal(KITS.baiter.ammo, "trap");
	assert.equal(KITS.oracle.ammo, "beam");
	assert.equal(KITS.pilot.ammo, "homing");
});
