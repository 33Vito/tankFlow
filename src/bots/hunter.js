import { DIR_LIST, faceToward, lineOfSight, manhattan, stepToward } from "../sim/geo.js";

export function createHunter() {
	return {
		id: "hunter",
		name: "VEX",
		title: "Greedy hunter",
		motto: "Nearest body. Straight line.",
		color: "#ff5a3c",
		step(view) {
			const me = view.self;
			if (view.enemies.length === 0) {
				return {
					move: "stay",
					fire: false,
					intent: { label: "clear", reason: "no one left to chase", aimId: null, path: [] },
				};
			}
			const target = [...view.enemies].sort(
				(a, b) => manhattan(me, a) - manhattan(me, b) || a.id.localeCompare(b.id),
			)[0];
			const dist = manhattan(me, target);
			const los = lineOfSight(view.grid, me.x, me.y, target.x, target.y);
			const occupied = occupiedSet(view);
			const face = faceToward(me, target) || me.dir;
			const aligned = me.x === target.x || me.y === target.y;

			if (los && aligned) {
				const move = dist > 2 ? stepToward(view.grid, me, target, occupied) : "stay";
				return {
					move,
					face,
					fire: true,
					intent: {
						label: `on ${target.name}`,
						reason: `clear lane, ${dist} cells, take the shot`,
						aimId: target.id,
						path: [{ x: me.x, y: me.y }, { x: target.x, y: target.y }],
					},
				};
			}

			const alignCell = alignPoint(me, target, view);
			const move = stepToward(view.grid, me, alignCell, occupied);
			return {
				move,
				face: move === "stay" ? face : undefined,
				fire: false,
				intent: {
					label: `hunt ${target.name}`,
					reason: `close the ${DIR_LIST.includes(face) ? face : ""} gap, no lane yet`,
					aimId: target.id,
					path: [me, alignCell, target],
				},
			};
		},
	};
}

function occupiedSet(view) {
	const s = new Set();
	for (const e of view.enemies) s.add(`${e.x},${e.y}`);
	return s;
}

function alignPoint(me, target, view) {
	const rowClear = lineOfSight(view.grid, target.x, me.y, target.x, target.y) && !cellBlocked(view, target.x, me.y);
	if (rowClear) return { x: target.x, y: me.y };
	const colClear = lineOfSight(view.grid, me.x, target.y, target.x, target.y) && !cellBlocked(view, me.x, target.y);
	if (colClear) return { x: me.x, y: target.y };
	return { x: target.x, y: target.y };
}

function cellBlocked(view, x, y) {
	if (y < 0 || x < 0 || y >= view.height || x >= view.width) return true;
	return view.grid[y][x] !== 0;
}
