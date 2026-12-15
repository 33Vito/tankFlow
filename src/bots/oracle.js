import { applyActions, normalizeAction } from "../sim/engine.js";
import { faceToward, lineOfSight, manhattan } from "../sim/geo.js";

const MOVES = /** @type {const} */ (["stay", "N", "E", "S", "W"]);

export function createOracle() {
	return {
		id: "oracle",
		name: "NOX",
		title: "Lookahead",
		motto: "One tick is enough if you score it.",
		color: "#c77dff",
		step(view) {
			const me = view.self;
			if (view.enemies.length === 0) {
				return {
					move: "stay",
					fire: false,
					intent: { label: "done", reason: "forecast is empty", aimId: null, path: [] },
				};
			}

			let best = null;
			for (const move of MOVES) {
				for (const fire of [false, true]) {
					const face = pickFace(me, view, move);
					const action = normalizeAction({
						move,
						face,
						fire,
						intent: { label: "try", reason: "", aimId: null, path: [] },
					});
					const scored = scoreCandidate(view, action);
					if (!best || scored.score > best.score) best = { action, ...scored };
				}
			}

			const aim = best.aim;
			best.action.intent = {
				label: best.label,
				reason: best.reason,
				aimId: aim ? aim.id : null,
				path: aim ? [{ x: me.x, y: me.y }, { x: aim.x, y: aim.y }] : [],
			};
			return best.action;
		},
	};
}

function pickFace(me, view, move) {
	const target = [...view.enemies].sort(
		(a, b) => manhattan(me, a) - manhattan(me, b) || a.id.localeCompare(b.id),
	)[0];
	if (move !== "stay") return move;
	if (
		target &&
		(me.x === target.x || me.y === target.y) &&
		lineOfSight(view.grid, me.x, me.y, target.x, target.y)
	) {
		return faceToward(me, target);
	}
	return faceToward(me, target) || me.dir;
}

function scoreCandidate(view, action) {
	const world = reconstruct(view);
	const actions = new Map();
	actions.set(view.self.id, action);
	for (const e of view.enemies) {
		actions.set(
			e.id,
			normalizeAction({
				move: "stay",
				face: e.dir,
				fire: false,
				intent: { label: "held", reason: "forecast", aimId: null, path: [] },
			}),
		);
	}
	applyActions(world, actions);
	const self = world.tanks.find((t) => t.id === view.self.id);
	const enemies = world.tanks.filter((t) => t.id !== view.self.id);
	const living = enemies.filter((t) => t.alive);
	let score = 0;
	if (!self.alive) score -= 80;
	score += (self.hp - view.self.hp) * 18;
	score += (view.enemies.length - living.length) * 40;
	for (const e of view.enemies) {
		const later = enemies.find((x) => x.id === e.id);
		if (later) score += (e.hp - later.hp) * 14;
	}
	const aim =
		[...view.enemies].sort(
			(a, b) => manhattan(view.self, a) - manhattan(view.self, b) || a.id.localeCompare(b.id),
		)[0] || null;
	if (self.alive && aim) {
		const after = enemies.find((x) => x.id === aim.id) || self;
		const dist = manhattan(self, after);
		score += dist <= 4 ? 3 - dist * 0.4 : -dist * 0.2;
		if (lineOfSight(world.grid, self.x, self.y, after.x, after.y) && (self.x === after.x || self.y === after.y)) {
			score += 6;
		}
	}
	if (action.fire && view.self.cooldown > 0) score -= 4;
	if (
		action.fire &&
		view.self.cooldown === 0 &&
		aim &&
		(view.self.x === aim.x || view.self.y === aim.y) &&
		lineOfSight(view.grid, view.self.x, view.self.y, aim.x, aim.y)
	) {
		score += 10;
	}
	if (view.tick > 140 && action.move !== "stay") score += 2;

	let label = action.move === "stay" ? "hold" : `step ${action.move}`;
	let reason = "best one-tick score";
	if (!self.alive) {
		label = "avoid";
		reason = "that line gets me killed";
	} else if (view.enemies.length - living.length > 0) {
		label = "finish";
		reason = "forecast kills on this tick";
	} else if (action.fire) {
		label = "commit shot";
		reason = "the lane scores higher with a round in it";
	}

	return { score, label, reason, aim };
}

function reconstruct(view) {
	const tanks = [
		tankFrom(view.self, 0),
		...view.enemies.map((e, i) => tankFrom(e, i + 1)),
	];
	return {
		seed: 0,
		tick: view.tick,
		phase: "running",
		winnerId: null,
		grid: view.grid,
		width: view.width,
		height: view.height,
		tanks,
		bullets: view.bullets.map((b, i) => ({
			id: `pb${i}`,
			ownerId: b.ownerId,
			x: b.x,
			y: b.y,
			dir: b.dir,
			alive: true,
			fresh: false,
		})),
		nextBulletId: 99,
	};
}

function tankFrom(t, slot) {
	return {
		id: t.id,
		slot,
		botId: "forecast",
		name: t.name,
		title: "",
		motto: "",
		color: t.color,
		x: t.x,
		y: t.y,
		dir: t.dir,
		hp: t.hp,
		cooldown: t.cooldown,
		alive: true,
		kills: 0,
		intent: { label: "", reason: "", aimId: null, path: [] },
	};
}
