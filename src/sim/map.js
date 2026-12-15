export const TILE = {
	EMPTY: 0,
	WALL: 1,
	STEEL: 2,
};

const SHATTER = `
#############
#S ++   ++ S#
#  ++   ++  #
#           #
#++  + +  ++#
#    + +    #
# +       + #
#    + +    #
#++  + +  ++#
#           #
#  ++   ++  #
#S ++   ++ S#
#############
`.trim();

const OPEN = `
#############
#S    #    S#
#     #     #
#           #
###       ###
#     +     #
# #       # #
#     +     #
###       ###
#           #
#     #     #
#S    #    S#
#############
`.trim();

/**
 * @param {string} [ascii]
 * @returns {{ grid: number[][], width: number, height: number, spawns: {x:number,y:number}[] }}
 */
export function parseMap(ascii = OPEN) {
	const rows = ascii
		.trim()
		.split("\n")
		.map((line) => line.trimEnd());
	const height = rows.length;
	const width = rows[0].length;
	/** @type {number[][]} */
	const grid = [];
	/** @type {{x:number,y:number}[]} */
	const spawns = [];
	for (let y = 0; y < height; y += 1) {
		if (rows[y].length !== width) {
			throw new Error(`map row ${y} width ${rows[y].length} != ${width}`);
		}
		const row = [];
		for (let x = 0; x < width; x += 1) {
			const ch = rows[y][x];
			if (ch === "#") row.push(TILE.STEEL);
			else if (ch === "+") row.push(TILE.WALL);
			else if (ch === "S") {
				row.push(TILE.EMPTY);
				spawns.push({ x, y });
			} else row.push(TILE.EMPTY);
		}
		grid.push(row);
	}
	return { grid, width, height, spawns };
}

export function mapForMode(modeId) {
	if (modeId === "shatter") return parseMap(SHATTER);
	return parseMap(OPEN);
}

export function defaultMap() {
	return parseMap(OPEN);
}
