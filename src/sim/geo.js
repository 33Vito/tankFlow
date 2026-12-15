export const DIRS = {
	N: { x: 0, y: -1 },
	E: { x: 1, y: 0 },
	S: { x: 0, y: 1 },
	W: { x: -1, y: 0 },
};

export const DIR_LIST = /** @type {const} */ (["N", "E", "S", "W"]);

/** @param {number[][]} grid @param {number} x @param {number} y */
export function blocked(grid, x, y) {
	if (y < 0 || x < 0 || y >= grid.length || x >= grid[0].length) return true;
	return grid[y][x] !== 0;
}

/** @param {{x:number,y:number}} a @param {{x:number,y:number}} b */
export function manhattan(a, b) {
	return Math.abs(a.x - b.x) + Math.abs(a.y - b.y);
}

/**
 * @param {{x:number,y:number}} from
 * @param {{x:number,y:number}} to
 */
export function faceToward(from, to) {
	const dx = to.x - from.x;
	const dy = to.y - from.y;
	if (dx === 0 && dy === 0) return null;
	if (Math.abs(dx) >= Math.abs(dy)) return dx > 0 ? "E" : "W";
	return dy > 0 ? "S" : "N";
}

/**
 * Orthogonal line of sight. Endpoints may be occupied. Cells between must be empty.
 * @param {number[][]} grid
 * @param {number} x0
 * @param {number} y0
 * @param {number} x1
 * @param {number} y1
 */
export function lineOfSight(grid, x0, y0, x1, y1) {
	if (x0 !== x1 && y0 !== y1) return false;
	if (x0 === x1 && y0 === y1) return true;
	const dx = Math.sign(x1 - x0);
	const dy = Math.sign(y1 - y0);
	let x = x0 + dx;
	let y = y0 + dy;
	while (x !== x1 || y !== y1) {
		if (blocked(grid, x, y)) return false;
		x += dx;
		y += dy;
	}
	return true;
}

/**
 * @param {number[][]} grid
 * @param {number} x0
 * @param {number} y0
 * @param {number} x1
 * @param {number} y1
 * @param {Set<string>} [occupied]
 * @returns {{x:number,y:number}[]}
 */
export function bfsPath(grid, x0, y0, x1, y1, occupied = new Set()) {
	const start = `${x0},${y0}`;
	const goal = `${x1},${y1}`;
	if (start === goal) return [{ x: x0, y: y0 }];
	const q = [{ x: x0, y: y0 }];
	const prev = new Map();
	prev.set(start, null);
	for (let i = 0; i < q.length; i += 1) {
		const cur = q[i];
		for (const dir of DIR_LIST) {
			const n = { x: cur.x + DIRS[dir].x, y: cur.y + DIRS[dir].y };
			const key = `${n.x},${n.y}`;
			if (prev.has(key)) continue;
			const isGoal = key === goal;
			if (blocked(grid, n.x, n.y)) continue;
			if (!isGoal && occupied.has(key)) continue;
			prev.set(key, `${cur.x},${cur.y}`);
			if (isGoal) {
				const path = [n];
				let p = key;
				while (prev.get(p)) {
					p = prev.get(p);
					const [px, py] = p.split(",").map(Number);
					path.push({ x: px, y: py });
				}
				path.reverse();
				return path;
			}
			q.push(n);
		}
	}
	return [];
}

/**
 * First legal step toward a target, or stay.
 * @param {number[][]} grid
 * @param {{x:number,y:number}} from
 * @param {{x:number,y:number}} to
 * @param {Set<string>} occupied
 */
export function stepToward(grid, from, to, occupied) {
	const path = bfsPath(grid, from.x, from.y, to.x, to.y, occupied);
	if (path.length < 2) return "stay";
	const n = path[1];
	const dx = n.x - from.x;
	const dy = n.y - from.y;
	if (dy === -1) return "N";
	if (dx === 1) return "E";
	if (dy === 1) return "S";
	if (dx === -1) return "W";
	return "stay";
}
