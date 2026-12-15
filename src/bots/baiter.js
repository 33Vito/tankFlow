import { DIRS, DIR_LIST, faceToward, lineOfSight, manhattan, stepToward } from "../sim/geo.js";

export function createBaiter() {
	return {
		id: "baiter",
		name: "ROOK",
		title: "Trap kite",
		motto: "Ricochet on the move. Mine on the pause.",
		color: "#ffc400",
		step(view) {
			const me = view.self;
			if (view.enemies.length === 0) {
				const core = { x: Math.floor(view.width / 2), y: Math.floor(view.height / 2) };
				const occupied = new Set();
				const atCore = me.x === core.x && me.y === core.y;
				const move = atCore ? "stay" : stepToward(view.grid, me, core, occupied);
				return {
					move,
					fire: true,
					intent: {
						label: atCore ? "seed" : view.mode === "fog" ? "probe" : "mine path",
						reason: atCore
							? "empty field, plant a mine"
							: view.mode === "fog"
								? "no contact, ricochet while searching"
								: "walk the middle and seed the trail",
						aimId: null,
						path: [me, core],
					},
				};
			}
			const target = [...view.enemies].sort(
				(a, b) => manhattan(me, a) - manhattan(me, b) || a.id.localeCompare(b.id),
			)[0];
			const dist = manhattan(me, target);
			const occupied = new Set(view.enemies.map((e) => `${e.x},${e.y}`));
			const incoming = incomingLane(view, me);
			const los =
				lineOfSight(view.grid, me.x, me.y, target.x, target.y) &&
				(me.x === target.x || me.y === target.y);
			const face = los ? faceOrtho(me, target) : faceToward(me, target) || me.dir;

			let move = "stay";
			let label = `range ${dist}`;
			let reason = `hold mid-range on ${target.name}`;
			let fire = Boolean(los);

			if (incoming) {
				move = sidestep(view, me, incoming, occupied);
				label = "break lane";
				reason = `bullet on the ${incoming} line, bank a ricochet`;
				fire = true;
			} else if (dist <= 3 && view.mode !== "vice") {
				move = "stay";
				fire = true;
				label = "mine";
				reason = `${target.name} is inside two cells, plant and dare`;
			} else if (view.mode === "beacon" && dist > 4) {
				const core = { x: Math.floor(view.width / 2), y: Math.floor(view.height / 2) };
				move = stepToward(view.grid, me, core, occupied);
				label = "contest";
				reason = "beacon is open, kite through the core";
				fire = los;
			} else if (view.mode === "vice") {
				const core = { x: Math.floor(view.width / 2), y: Math.floor(view.height / 2) };
				move = stepToward(view.grid, me, core, occupied);
				label = "flee storm";
				reason = "the vice is moving, bank shots toward the core";
				fire = true;
			} else if (dist >= (view.tick > 120 ? 3 : 6)) {
				move = stepToward(view.grid, me, target, occupied);
				label = `close ${target.name}`;
				reason = "too far, walk in and bounce";
				fire = los;
			} else {
				move = strafe(view, me, target, occupied);
				label = "strafe";
				reason = `keep ${dist} on ${target.name}, ricochet while moving`;
				fire = true;
			}

			return {
				move,
				face,
				fire,
				intent: {
					label,
					reason,
					aimId: target.id,
					path: [
						{ x: me.x, y: me.y },
						{ x: target.x, y: target.y },
					],
				},
			};
		},
	};
}

function incomingLane(view, me) {
	for (const b of view.bullets) {
		if (b.ownerId === me.id) continue;
		if (b.x === me.x || b.y === me.y) {
			const d = DIRS[b.dir];
			const toward =
				(b.x === me.x && Math.sign(me.y - b.y) === d.y) ||
				(b.y === me.y && Math.sign(me.x - b.x) === d.x);
			if (toward && lineOfSight(view.grid, b.x, b.y, me.x, me.y)) return b.dir;
		}
	}
	return null;
}

function strafe(view, me, target, occupied) {
	const along = me.x === target.x ? ["E", "W"] : me.y === target.y ? ["N", "S"] : ["E", "W", "N", "S"];
	return firstOpen(view, me, along, occupied);
}

function sidestep(view, me, bulletDir, occupied) {
	const perp = bulletDir === "N" || bulletDir === "S" ? ["E", "W"] : ["N", "S"];
	return firstOpen(view, me, perp, occupied);
}

function firstOpen(view, me, dirs, occupied) {
	for (const dir of dirs) {
		const n = { x: me.x + DIRS[dir].x, y: me.y + DIRS[dir].y };
		if (view.grid[n.y] && view.grid[n.y][n.x] === 0 && !occupied.has(`${n.x},${n.y}`)) return dir;
	}
	return "stay";
}

function faceOrtho(me, target) {
	if (me.y === target.y) return target.x > me.x ? "E" : "W";
	if (me.x === target.x) return target.y > me.y ? "S" : "N";
	return undefined;
}

void DIR_LIST;
