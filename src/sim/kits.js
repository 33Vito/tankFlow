export const KITS = {
	slug: {
		hp: 3,
		armor: 0,
		moveEvery: 1,
		cooldown: 4,
		scale: 1,
		ammo: "slug",
		weapon: "slug",
		color: "#ff8a5b",
	},
	hunter: {
		hp: 3,
		armor: 0,
		moveEvery: 1,
		cooldown: 3,
		scale: 0.82,
		ammo: "spread",
		weapon: "scattergun",
		color: "#ff2d2d",
	},
	cartographer: {
		hp: 4,
		armor: 1,
		moveEvery: 2,
		cooldown: 8,
		scale: 1.28,
		ammo: "arc",
		weapon: "mortar",
		color: "#00f5c8",
	},
	baiter: {
		hp: 4,
		armor: 0,
		moveEvery: 1,
		cooldown: 4,
		scale: 1,
		ammo: "trap",
		weapon: "ricochet / mine",
		color: "#ffc400",
	},
	oracle: {
		hp: 3,
		armor: 0,
		moveEvery: 1,
		cooldown: 7,
		scale: 0.9,
		ammo: "beam",
		weapon: "laser EMP",
		color: "#d24bff",
	},
	pilot: {
		hp: 4,
		armor: 0,
		moveEvery: 1,
		cooldown: 5,
		scale: 1.06,
		ammo: "homing",
		weapon: "seeker",
		color: "#3db9ff",
	},
};

export function kitFor(bot) {
	if (bot && bot.kit) return { ...bot.kit };
	if (bot && KITS[bot.id]) return { ...KITS[bot.id] };
	return { ...KITS.slug };
}
