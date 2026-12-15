import { DIR_LIST, faceToward, lineOfSight, manhattan, stepToward } from "../sim/geo.js";

export function createHunter() {
	return {
		id: "hunter",
		name: "VEX",
		title: "Scatter hunter",
		motto: "Small hull. Close the gap. Empty the drum.",
		color: "#ff2d2d",
		step(view) {
			const me = view.self;
			if (view.enemies.length === 0) {
				return huntEmpty(view, me);
			}
			const target = [...view.enemies].sort(
				(a, b) => manhattan(me, a) - manhattan(me, b) || a.id.localeCompare(b.id),
			)[0];
			const dist = manhattan(me, target);
			const los = lineOfSight(view.grid, me.x, me.y, target.x, target.y);
			const occupied = occupiedSet(view);
			const face = faceToward(me, target) || me.dir;
			const aligned = me.x === target.x || me.y === target.y;

			if (view.mode === "vice" && dist > 3) {
				const core = { x: Math.floor(view.width / 2), y: Math.floor(view.height / 2) };
				return {
					move: stepToward(view.grid, me, core, occupied),
					face,
					fire: Boolean(los && aligned),
					intent: {
						label: "pocket",
						reason: "the vice is closing, take the core then spray",
						aimId: target.id,
						path: [me, core],
					},
				};
			}

			if (los && aligned) {
				const move = dist > 2 ? stepToward(view.grid, me, target, occupied) : "stay";
				return {
					move,
					face,
					fire: true,
					intent: {
						label: `spray ${target.name}`,
						reason: `scattergun lane, ${dist} cells`,
						aimId: target.id,
						path: [{ x: me.x, y: me.y }, { x: target.x, y: target.y }],
					},
				};
			}

			if (view.mode === "beacon" && dist > 3) {
				const core = { x: Math.floor(view.width / 2), y: Math.floor(view.height / 2) };
				return {
					move: stepToward(view.grid, me, core, occupied),
					face,
					fire: false,
					intent: {
						label: "contest",
						reason: "beacon is open, walk the core",
						aimId: target.id,
						path: [me, core],
					},
				};
			}

			const alignCell = alignPoint(me, target, view);
			const move = stepToward(view.grid, me, alignCell, occupied);
			return {
				move,
				face: move === "stay" ? face : undefined,
				fire: dist <= 2,
				intent: {
					label: `hunt ${target.name}`,
					reason: `close the ${DIR_LIST.includes(face) ? face : ""} gap for a scatter`,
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
	const rowClear =
		lineOfSight(view.grid, target.x, me.y, target.x, target.y) && !cellBlocked(view, target.x, me.y);
	if (rowClear) return { x: target.x, y: me.y };
	const colClear =
		lineOfSight(view.grid, me.x, target.y, target.x, target.y) && !cellBlocked(view, me.x, target.y);
	if (colClear) return { x: me.x, y: target.y };
	return { x: target.x, y: target.y };
}

function cellBlocked(view, x, y) {
	if (y < 0 || x < 0 || y >= view.height || x >= view.width) return true;
	return view.grid[y][x] !== 0;
}

function huntEmpty(view, me) {
	const crate = view.crates[0];
	const occupied = occupiedSet(view);
	if (crate) {
		return {
			move: stepToward(view.grid, me, crate, occupied),
			fire: false,
			intent: { label: "loot", reason: "no body in sight, grab a crate", aimId: null, path: [me, crate] },
		};
	}
	const core = { x: Math.floor(view.width / 2), y: Math.floor(view.height / 2) };
	return {
		move: stepToward(view.grid, me, core, occupied),
		fire: false,
		intent: { label: "search", reason: "fog or clear, walk the middle", aimId: null, path: [me, core] },
	};
}
