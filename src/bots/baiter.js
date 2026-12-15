import { DIRS, DIR_LIST, faceToward, lineOfSight, manhattan, stepToward } from "../sim/geo.js";

export function createBaiter() {
	return {
		id: "baiter",
		name: "ROOK",
		title: "Kite",
		motto: "Range is a weapon.",
		color: "#ffd23c",
		step(view) {
			const me = view.self;
			if (view.enemies.length === 0) {
				return {
					move: "stay",
					fire: false,
					intent: { label: "quiet", reason: "no one to kite", aimId: null, path: [] },
				};
			}
			const target = [...view.enemies].sort(
				(a, b) => manhattan(me, a) - manhattan(me, b) || a.id.localeCompare(b.id),
			)[0];
			const dist = manhattan(me, target);
			const occupied = new Set(view.enemies.map((e) => `${e.x},${e.y}`));
			const incoming = incomingLane(view, me);
			const los = lineOfSight(view.grid, me.x, me.y, target.x, target.y) && (me.x === target.x || me.y === target.y);
			const face = los ? faceOrtho(me, target) : faceToward(me, target) || me.dir;

			let move = "stay";
			let label = `range ${dist}`;
			let reason = `hold mid-range on ${target.name}`;

			if (incoming) {
				move = sidestep(view, me, incoming, occupied);
				label = "break lane";
				reason = `bullet on the ${incoming} line, step off`;
			} else if (dist <= 2) {
				move = retreat(view, me, target, occupied);
				label = "back off";
				reason = `${target.name} is inside two cells`;
			} else if (dist >= (view.tick > 140 ? 3 : 6)) {
				move = stepToward(view.grid, me, target, occupied);
				label = `close ${target.name}`;
				reason = view.tick > 140 ? "clock is on, walk in" : "too far to trade, walk in";
			} else {
				move = strafe(view, me, target, occupied);
				label = "strafe";
				reason = `keep ${dist} on ${target.name} and stay mobile`;
			}

			return {
				move,
				face,
				fire: Boolean(los),
				intent: {
					label,
					reason,
					aimId: target.id,
					path: [{ x: me.x, y: me.y }, { x: target.x, y: target.y }],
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

function retreat(view, me, target, occupied) {
	const dx = Math.sign(me.x - target.x) || 0;
	const dy = Math.sign(me.y - target.y) || 0;
	const order = [];
	if (dx) order.push(dx > 0 ? "E" : "W");
	if (dy) order.push(dy > 0 ? "S" : "N");
	for (const dir of DIR_LIST) if (!order.includes(dir)) order.push(dir);
	return firstOpen(view, me, order, occupied);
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
