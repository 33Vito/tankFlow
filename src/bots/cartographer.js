import { bfsPath, lineOfSight, manhattan } from "../sim/geo.js";

export function createCartographer() {
	/** @type {{x:number,y:number}|null} */
	let nest = null;
	return {
		id: "cartographer",
		name: "MIRA",
		title: "Cartographer",
		motto: "Take the nest. Hold the lane.",
		color: "#3cffd0",
		step(view) {
			const me = view.self;
			if (view.enemies.length === 0) {
				return {
					move: "stay",
					fire: false,
					intent: { label: "mapped", reason: "arena is empty", aimId: null, path: [] },
				};
			}

			const occupied = new Set(view.enemies.map((e) => `${e.x},${e.y}`));
			let best = null;
			let bestScore = -Infinity;
			for (let y = 1; y < view.height - 1; y += 1) {
				for (let x = 1; x < view.width - 1; x += 1) {
					if (view.grid[y][x] !== 0) continue;
					if (occupied.has(`${x},${y}`) && !(x === me.x && y === me.y)) continue;
					const score = nestScore(view, x, y, me);
					if (score > bestScore) {
						bestScore = score;
						best = { x, y };
					}
				}
			}

			if (!nest || nestScore(view, nest.x, nest.y, me) < bestScore - 4) nest = best || me;
			const path = bfsPath(view.grid, me.x, me.y, nest.x, nest.y, occupied);
			const visible = view.enemies
				.filter((e) => lineOfSight(view.grid, me.x, me.y, e.x, e.y))
				.sort((a, b) => manhattan(me, a) - manhattan(me, b) || a.id.localeCompare(b.id));
			const target = visible[0] || view.enemies[0];
			const atNest = me.x === nest.x && me.y === nest.y;
			const move = !atNest && path.length >= 2 ? dirFromTo(me, path[1]) : "stay";
			const canShoot =
				target &&
				lineOfSight(view.grid, me.x, me.y, target.x, target.y) &&
				(me.x === target.x || me.y === target.y);

			return {
				move,
				face: canShoot ? faceOrtho(me, target) : undefined,
				fire: Boolean(canShoot),
				intent: {
					label: atNest ? `nest vs ${target.name}` : `path to nest`,
					reason: atNest
						? `holding ${me.x},${me.y} with a lane on ${target.name}`
						: `walking ${path.length} cells to a covered lane`,
					aimId: canShoot ? target.id : null,
					path,
				},
			};
		},
	};
}

function nestScore(view, x, y, me) {
	let cover = 0;
	if (view.grid[y - 1][x] !== 0) cover += 1;
	if (view.grid[y + 1][x] !== 0) cover += 1;
	if (view.grid[y][x - 1] !== 0) cover += 1;
	if (view.grid[y][x + 1] !== 0) cover += 1;
	let lanes = 0;
	let range = 0;
	for (const e of view.enemies) {
		if (lineOfSight(view.grid, x, y, e.x, e.y) && (x === e.x || y === e.y)) {
			lanes += 1;
			range += manhattan({ x, y }, e);
		}
	}
	const travel = manhattan(me, { x, y });
	return lanes * 12 + cover * 3 - travel * 0.4 - Math.abs(range / Math.max(1, lanes) - 4);
}

function dirFromTo(from, to) {
	if (to.y < from.y) return "N";
	if (to.x > from.x) return "E";
	if (to.y > from.y) return "S";
	if (to.x < from.x) return "W";
	return "stay";
}

function faceOrtho(me, target) {
	if (me.y === target.y) return target.x > me.x ? "E" : "W";
	if (me.x === target.x) return target.y > me.y ? "S" : "N";
	return undefined;
}
