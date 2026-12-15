import { createBaiter } from "./baiter.js";
import { createCartographer } from "./cartographer.js";
import { createHunter } from "./hunter.js";
import { createOracle } from "./oracle.js";
import { createPilot } from "./pilot.js";

/** @type {{ id: string, create: import('./types.js').BotFactory, playable?: boolean }[]} */
export const CATALOG = [
	{ id: "hunter", create: createHunter },
	{ id: "cartographer", create: createCartographer },
	{ id: "baiter", create: createBaiter },
	{ id: "oracle", create: createOracle },
	{ id: "pilot", create: createPilot, playable: true },
];

export const DEFAULT_LOADOUT = ["hunter", "cartographer", "baiter", "oracle"];

const byId = new Map(CATALOG.map((entry) => [entry.id, entry]));

export function getCatalogEntry(id) {
	const entry = byId.get(id);
	if (!entry) throw new Error(`unknown bot id: ${id}`);
	return entry;
}

/**
 * @param {string[]} loadout
 * @param {{ seed: number, getCommand?: () => { move: string, fire: boolean } }} ctx
 */
export function instantiate(loadout, ctx) {
	return loadout.map((id, slot) => {
		const entry = getCatalogEntry(id);
		return entry.create({
			seed: ctx.seed,
			slot,
			rng: () => 0,
			getCommand: ctx.getCommand,
		});
	});
}
