export const MODE_IDS = ["shatter", "vice", "beacon", "fog"];

export const MODES = {
	shatter: {
		id: "shatter",
		title: "Shatter maze",
		blurb: "Interior walls break. Carve a lane or lose your nest.",
	},
	vice: {
		id: "vice",
		title: "The vice",
		blurb: "A storm closes in. Standing still is a death sentence.",
	},
	beacon: {
		id: "beacon",
		title: "Beacon",
		blurb: "Hold the glowing core. Score 18 or be the last tank.",
	},
	fog: {
		id: "fog",
		title: "Fog raid",
		blurb: "Bots only see line of sight. Crates overcharge the next round.",
	},
};

export function parseMode(raw, seed = 1) {
	if (raw && MODES[raw]) return MODES[raw];
	return MODES[MODE_IDS[(seed >>> 0) % MODE_IDS.length]];
}

export function beaconCells(width, height) {
	const cx = Math.floor(width / 2);
	const cy = Math.floor(height / 2);
	const cells = [];
	for (let y = cy - 1; y <= cy + 1; y += 1) {
		for (let x = cx - 1; x <= cx + 1; x += 1) {
			cells.push({ x, y });
		}
	}
	return cells;
}

export function inStorm(state, x, y) {
	const inset = state.stormInset || 0;
	if (inset <= 0) return false;
	return x < inset || y < inset || x >= state.width - inset || y >= state.height - inset;
}

export function isBeaconCell(state, x, y) {
	if (state.mode !== "beacon") return false;
	const cx = Math.floor(state.width / 2);
	const cy = Math.floor(state.height / 2);
	return Math.abs(x - cx) <= 1 && Math.abs(y - cy) <= 1;
}
