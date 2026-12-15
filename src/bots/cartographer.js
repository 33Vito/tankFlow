import { bfsPath, lineOfSight, manhattan } from "../sim/geo.js";

export function createCartographer() {
	/** @type {{x:number,y:number}|null} */
	let nest = null;
	/** @type {{x:number,y:number,id:string,name:string}|null} */
	let lastSeen = null;
	return {
		id: "cartographer",
		name: "MIRA",
		title: "Siege mortar",
		motto: "Heavy hull. Take the nest. Hang the arc.",
		color: "#00f5c8",
		step(view) {
			const me = view.self;
			const occupied = new Set(view.enemies.map((e) => `${e.x},${e.y}`));
			const visible = [...view.enemies].sort(
				(a, b) => manhattan(me, a) - manhattan(me, b) || a.id.localeCompare(b.id),
			);
			if (visible[0]) lastSeen = { x: visible[0].x, y: visible[0].y, id: visible[0].id, name: visible[0].name };
			const target = visible[0] || null;
			const hunt = target || lastSeen;
			const core = { x: Math.floor(view.width / 2), y: Math.floor(view.height / 2) };

			const preferred = preferredNest(view);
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
				nest = best || core;
			} else if (!preferred && nestScore(view, nest.x, nest.y, me) < bestScore - 4) {
				nest = best || core;
			}

			const dest =
				view.mode === "fog" && hunt && !target
					? { x: hunt.x, y: hunt.y }
					: nest;
			const path = bfsPath(view.grid, me.x, me.y, dest.x, dest.y, occupied);
			const atNest = me.x === nest.x && me.y === nest.y;
			const move = path.length >= 2 && (me.x !== dest.x || me.y !== dest.y) ? dirFromTo(me, path[1]) : "stay";
			const face = hunt ? faceOrtho(me, hunt) : undefined;
			const close = target && manhattan(me, target) <= 3;
			const canVolley = Boolean(target) && (atNest || view.mode === "vice" || close);

			return {
				move,
				face,
				fire: canVolley,
				intent: {
					label: canVolley
						? `mortar ${target.name}`
						: view.mode === "vice"
							? "stride"
							: target
								? "path to nest"
								: "search",
					reason: canVolley
						? view.mode === "vice"
							? `storm stride, hanging an arc on ${target.name}`
							: close && !atNest
								? `contact mortar on ${target.name}`
								: `holding ${me.x},${me.y}, hanging an arc`
						: hunt
							? `walking ${path.length} cells in the heavy hull`
							: "no contact, walk the middle",
					aimId: target ? target.id : hunt ? hunt.id : null,
					path,
				},
			};
		},
	};
}

function preferredNest(view) {
	if (view.mode === "beacon" || view.mode === "vice" || view.mode === "fog") {
		const cx = Math.floor(view.width / 2);
		const cy = Math.floor(view.height / 2);
		if (view.grid[cy] && view.grid[cy][cx] === 0) return { x: cx, y: cy };
	}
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
