import { bfsPath, lineOfSight, manhattan } from "../sim/geo.js";

export function createCartographer() {
	/** @type {{x:number,y:number}|null} */
	let nest = null;
	return {
		id: "cartographer",
		name: "MIRA",
		title: "Siege mortar",
		motto: "Heavy hull. Take the nest. Hang the arc.",
		color: "#00f5c8",
		step(view) {
			const me = view.self;
			if (view.enemies.length === 0 && view.mode !== "beacon") {
				return {
					move: "stay",
					fire: false,
					intent: { label: "mapped", reason: "arena is empty", aimId: null, path: [] },
				};
			}

			const occupied = new Set(view.enemies.map((e) => `${e.x},${e.y}`));
			const preferred = preferredNest(view, me);
			let best = preferred;
			let bestScore = preferred ? 999 : -Infinity;
			if (!preferred) {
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
			}

			if (!nest || (preferred && (nest.x !== preferred.x || nest.y !== preferred.y))) {
				nest = best || me;
			} else if (!preferred && nestScore(view, nest.x, nest.y, me) < bestScore - 4) {
				nest = best || me;
			}
			const path = bfsPath(view.grid, me.x, me.y, nest.x, nest.y, occupied);
			const target = [...view.enemies].sort(
				(a, b) => manhattan(me, a) - manhattan(me, b) || a.id.localeCompare(b.id),
			)[0];
			const atNest = me.x === nest.x && me.y === nest.y;
			const move = !atNest && path.length >= 2 ? dirFromTo(me, path[1]) : "stay";
			const face = target ? faceOrtho(me, target) : undefined;

			return {
				move,
				face,
				fire: Boolean(target && atNest),
				intent: {
					label: atNest ? `mortar ${target ? target.name : ""}` : "path to nest",
					reason: atNest
						? `holding ${me.x},${me.y}, hanging an arc`
						: `walking ${path.length} cells in the heavy hull`,
					aimId: target ? target.id : null,
					path,
				},
			};
		},
	};
}

function preferredNest(view, me) {
	if (view.mode === "beacon") {
		const cx = Math.floor(view.width / 2);
		const cy = Math.floor(view.height / 2);
		if (view.grid[cy][cx] === 0) return { x: cx, y: cy };
	}
	if (view.mode === "vice" || view.mode === "fog") {
		const cx = Math.floor(view.width / 2);
		const cy = Math.floor(view.height / 2);
		return { x: cx, y: cy };
	}
	void me;
	return null;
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
	const storm = view.stormInset || 0;
	const inVice = x < storm || y < storm || x >= view.width - storm || y >= view.height - storm;
	return lanes * 12 + cover * 3 - travel * 0.4 - Math.abs(range / Math.max(1, lanes) - 4) - (inVice ? 20 : 0);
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
	if (Math.abs(target.x - me.x) >= Math.abs(target.y - me.y)) return target.x > me.x ? "E" : "W";
	return target.y > me.y ? "S" : "N";
}
